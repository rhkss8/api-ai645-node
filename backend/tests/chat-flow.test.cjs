const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { FortuneCategory } = require('../src/types/fortune');
const { INITIAL_CHAT_GUIDES, INITIAL_CHAT_QUESTIONS } = require('../src/data/fortuneProducts');
const { FortuneController } = require('../src/controllers/FortuneController');
const { ChatFortuneUseCase } = require('../src/usecases/ChatFortuneUseCase');
const { GetChatSessionsUseCase } = require('../src/usecases/GetChatSessionsUseCase');
const { normalizeChatResponseCopy } = require('../src/utils/normalizeFortuneCopy');
const { isUserRequest } = require('../src/utils/chatSuggestions');
const { loadPrompt } = require('../src/prompts/PromptLoader');
const { sajuHistory } = require('../src/utils/sajuConsultation');
const { DocumentChatBridgeBuilder } = require('../src/services/DocumentChatBridgeBuilder');
const categories = Object.values(FortuneCategory);
const wrong = ['꿈 내용을 더 자세히 알려주실 수 있을까요?', '다시 찍어 주실 수 있을까요?',
  '계약 만료일은 언제예요?', '현재 직장에서 가장 힘든 점이 뭘까요?', '손바닥 사진 업로드했어요. 이제 봐주세요.', '꿈속에서 어떤 장소에 있었고 무슨 행동을 했나요?',
  '깬 직후의 감정은 두려움이었나요?', '현재 예산은 무엇인가요?', '두뇌선과 업무 집중도 관련 습관 더 자세히 보기', '현재 연봉을 설명해 주세요.'];
const good = '두 선택지의 장단점을 비교해 주세요.';

test('21종 신규 안내는 GET만으로 생성, 실제 대화 재진입은 과거 추천만 정제', async t => {
  t.mock.method(console, 'log', () => {});
  const client = require('@prisma/client');
  const saved = Object.getOwnPropertyDescriptor(client, 'PrismaClient');
  t.after(() => Object.defineProperty(client, 'PrismaClient', saved));
  const session = { id:'s', userId:'u', mode:'CHAT' };
  let rows = [];
  const db = {
    fortuneSession: { findUnique: async () => session },
    user: { findUnique: async () => ({role:'USER'}) },
    conversationLog: { findMany: async ({where}) => {
      assert.deepEqual(where.userInput, {not:''});
      return rows;
    } },
  };
  Object.defineProperty(client, 'PrismaClient', { value: class { constructor() { return db; } } });
  const controller = new FortuneController();
  controller.resultTokenService = { verify: () => ({ userId:'u', sessionId:'s', formType:'ASK' }) };
  const get = () => new Promise((resolve, reject) => controller.getResultByToken({params:{token:'mock'}},
    {status(code){assert.equal(code,200);return this;},json(body){resolve(body.data.lastChats);}},reject));
  assert.equal(new Set(Object.values(INITIAL_CHAT_GUIDES)).size, 21);
  for (const category of categories) {
    session.category = category;
    rows = [];
    const initial = await get();
    assert.equal(initial.length,1);
    assert.deepEqual(initial[0].aiOutput, {message:INITIAL_CHAT_GUIDES[category],nextQuestions:INITIAL_CHAT_QUESTIONS[category]});
    assert.equal(initial[0].aiOutput.nextQuestions.length, 2);
    assert.ok(initial[0].aiOutput.nextQuestions.every(isUserRequest));
    rows = [{userInput:'질문',aiOutput:JSON.stringify({ message:'본문',nextQuestions:[...wrong,good] })}];
    const result = await get();
    assert.equal(result.length,1);
    assert.deepEqual(result[0].aiOutput.nextQuestions,[good]);
  }
  assert.doesNotMatch(INITIAL_CHAT_GUIDES.LUCKY_NUMBER,/사진|이미지/);
  assert.doesNotMatch(INITIAL_CHAT_GUIDES.NAMING,/생년/);
});

test('21종 상담과 문서 추천은 사용자 시점, 확인·재촬영·빈 목록·동일 질문은 추천 없음', () => {
  const builder = new DocumentChatBridgeBuilder();
  for (const category of categories) {
    const ask = (message, nextQuestions, input) => normalizeChatResponseCopy({message,nextQuestions},category,{},input).nextQuestions;
    for (const message of ['사진을 다시 촬영해 주세요.','무슨 일이 있었나요?','꿈의 장면을 알려주시면 판단하겠습니다. 참고용입니다.', '흐리게 촬영되어 판단은 보류합니다.']) {
      assert.deepEqual(ask(message,[good]),[]);
    }
    assert.deepEqual(ask('본문',[]),[]);
    assert.deepEqual(ask('본문',[good],good),[]);
    assert.deepEqual(ask('본문',[...wrong,good,good,null]),[good]);
    const prompt = loadPrompt(category,'CHAT',{userInput:'추가 조건',previousContext:'이전 선택'});
    for (const part of ['이전 선택','추가 조건','1~2개','확인 대기','사용자 입장']) assert.ok(prompt.includes(part));
    const report = builder.build({category, document:{summary:'요약',content:'내용',advice:[],warnings:[],chatPrompt:wrong[1]}});
    const starter = report.topicCards[0].recommendedQuestions[0];
    assert.ok(isUserRequest(starter),category + ' ' + starter);
    assert.doesNotMatch(starter,/사진에서|했나요/);
  }
});

test('실제 사진만 전송해도 로그 유지, 재질문 시 원본 미전달, 무의미한 입력에 추천 없음', async t => {
  t.mock.method(console,'log',()=>{});
  const image = { mimeType:'image/jpeg',base64Data:'synthetic' };
  for (const category of ['HAND','FACE']) {
    const logs = [], calls = [];
    const chat = new ChatFortuneUseCase({findById:async()=>({category,userId:'u',mode:'CHAT',isActive:true})},
      {findBySessionId:async()=>logs,create:async log=>logs.push(log)},
      {generateChatResponse:async(...args)=>{calls.push(args);return {message:'관찰 내용',nextQuestions:[]};}},
      {user:{findUnique:async()=>({role:'ADMIN'})}});
    await chat.execute('s','','u',image);
    assert.ok(logs[0].userInput);
    assert.equal(calls[0][4],image);
    await chat.execute('s','예시로 설명해 주세요.','u');
    assert.match(calls[1][2],/관찰 내용/);
    assert.equal(calls[1][4],undefined);
    assert.deepEqual((await chat.execute('s','???','u')).response.nextQuestions,[]);
    assert.equal(calls.length,2);
  }
  const history = sajuHistory([{userInput:'선택',createdAt:new Date(),aiOutput:JSON.stringify({message:'내용'.repeat(550)+'만기일은 언제인가요?'})}]);
  assert.match(history,/만기일은 언제인가요/);
});

test('시작 안내를 실제 상담 건수에 포함하거나 프로필을 내역 미리보기로 노출하지 않는다', async () => {
  const useCase = new GetChatSessionsUseCase({fortuneSession:{count:async()=>1,findMany:async({include})=>{
    assert.deepEqual(include.conversationLogs.where,{userInput:{not:''}});
    assert.deepEqual(include._count.select.conversationLogs.where,include.conversationLogs.where);
    return [{id:'s',category:'DREAM',conversationLogs:[],_count:{conversationLogs:0},userInput:'개인 프로필'}];
  }}},{sign:()=> 'mock'});
  assert.equal((await useCase.execute({userId:'u'})).items[0].lastMessagePreview,null);
});
