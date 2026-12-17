const {test} = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { routeTopic, savedTopic } = require('../src/utils/categoryDetection');
const { CATEGORY_NAMES, INITIAL_CHAT_QUESTIONS } = require('../src/data/fortuneProducts');
const { ChatFortuneUseCase } = require('../src/usecases/ChatFortuneUseCase');
const { loadPrompt } = require('../src/prompts/PromptLoader');

test('21개 시작 주제에서 모든 명시적 목적지와 시작 추천 42개 판정', () => {
  for (const from of Object.keys(CATEGORY_NAMES)) {
    for (const [to, name] of Object.entries(CATEGORY_NAMES)) {
      for (const input of [name+' 좀 봐주세요', '이제 '+name+'으로 전환해줘',name+' 상담하고 싶어요',name+' 상담을 받고 싶습니다',name+'도 상담 가능할까요?',name+' 좀 보고 싶어',name+'이 궁금해요',name+' 상담해줄래?',name+' 상담으로 넘어갈래']) {
        assert.equal(routeTopic(input,from,from).category,to,from+' → '+input);
      }
    }
    for (const input of INITIAL_CHAT_QUESTIONS[from]) assert.equal(routeTopic(input,from,from).category,from,input);
    for (const input of ['네','아니요','다음 달이요','오늘 집에서 차 한잔할 시간이 있어요','일단 두 번째요']) {
      assert.equal(routeTopic(input,from,from).category,from,input);
    }
  }
});

test('꿈의 장면·방법·연관 질문과 명시적 새 주제 구분', () => {
  for (const [source, input, expected] of [
    ['TRAVEL','여행 말고 손금 보고 싶어요','HAND'],['TRAVEL','관상 보고싶어','FACE'],
    ['TRAVEL','얼굴 사진 올릴게요','FACE'],['TRAVEL','손바닥 사진 첨부하려고요','HAND'],
    ['DREAM','얼굴 사진을 봐줘','FACE'],['TRAVEL','손바닥 사진 분석','HAND'],
    ['TRAVEL','이제 연애운 볼게요','LOVE'],['DREAM','꿈해몽은 됐고 다시 여행운 봐줘','TRAVEL'],
    ['TRAVEL','꿈해몽좀','DREAM'],['TRAVEL','물에 빠지는 꿈을 꿨어요','DREAM'],
    ['DREAM','꿈에서 회사에 갔다가 차를 탔어','DREAM'],['TRAVEL','여행 중 차로 이동할 시간은?','TRAVEL'],
    ['HAND','손금 사진을 보고 연애운을 알려주세요.','HAND'],['LOVE','타로로 연애운 봐줘','TAROT'],
    ['SAJU','사주에서 재물운을 봐주세요','SAJU'],['DREAM','꿈해몽 말고 여행으로 돌아가자','TRAVEL'],
    ['TRAVEL','이직하려고 해요','CAREER'],['LOVE','내년 운세 좀','NEW_YEAR'],
    ['DREAM','다시 여행운','TRAVEL'],['HAND','원래 리포트로 돌아가자','TRAVEL'],
  ]) assert.equal(routeTopic(input,source,'TRAVEL').category,expected,input);
  assert.equal(savedTopic('broken','LOVE'),'LOVE');
  assert.equal(savedTopic('{"activeCategory":"OTHER"}','LOVE'),'LOVE');
});

function fixture(t, bridge) {
  t.mock.method(console,'log',()=>{});
  t.mock.method(console,'error',()=>{});
  const session={id:'s',mode:'CHAT',category:'TRAVEL',userId:'u',isActive:true,userInput:'여행초기조건',
    userData:{...(bridge?{documentBridge:bridge}:{}),birthDate:'1990-01-01',solarLunar:'solar',gender:'male'}};
  const logs=[], calls=[];
  let valid=true;
  const chat=()=>new ChatFortuneUseCase({findById:async()=>session},
    {findBySessionId:async()=>logs,create:async log=>logs.push(log)},
    {generateChatResponse:async(category,userInput,previousContext,userData,image)=>{
      if(userInput.includes('모델실패')) throw Error('failed');
      calls.push({category,prompt:loadPrompt(category,'CHAT',{userInput,previousContext,userData,hasImageInput:!!image})});
      return {message:'상담 답변',activeCategory:'TAROT',nextQuestions:[]};
    }},{user:{findUnique:async()=>({role:'ADMIN'})},documentResult:{findFirst:async({where})=>{
      assert.equal(where.userId,'u');assert.equal(where.category,'TRAVEL');assert.equal(where.id,'doc');
      return valid?{content:'비공개리포트본문',title:'여행운'}:null;
    }}});
  const send=async(input,image)=>(await chat().execute('s',input,'u',image)).response;
  return {send,logs,calls,session,expire:()=>{valid=false;}};
}

test('여행→꿈→단답→사진→복귀, 매번 재진입해도 주제와 기록이 분리된다',async t=>{
  const {send,calls,logs,session}=fixture(t);
  await send('부산에서 이틀 쉬고 싶어요.');
  const first=await send('꿈해몽좀');
  assert.match(first.message,/장면/);assert.doesNotMatch(first.message,/여행|세션|간지|이동/);
  assert.deepEqual(first.nextQuestions,[]);assert.equal(first.activeCategory,'DREAM');
  assert.equal((await send('???')).activeCategory,'DREAM');
  assert.equal((await send('물에 빠졌다가 헤엄쳤어요')).activeCategory,'DREAM');
  assert.doesNotMatch(calls.at(-1).prompt,/부산|여행초기조건|1990-01-01/);
  await send('안도했어요');assert.match(calls.at(-1).prompt,/헤엄쳤어요/);
  await assert.rejects(send('직장운 좀 봐줘 모델실패'));assert.equal(savedTopic(logs.at(-1).aiOutput,'TRAVEL'),'DREAM');
  const image={mimeType:'image/jpeg',base64Data:'synthetic'};
  await assert.rejects(send('',image));
  for(const [question,category] of [['손금좀','HAND'],['관상좀','FACE']]){
    assert.equal((await send(question)).activeCategory,category);
    assert.equal((await send('',image)).activeCategory,category);
    assert.equal((await send('연애운도 봐줘',image)).activeCategory,category);
    assert.doesNotMatch(calls.at(-1).prompt,/부산|안도했어요/);
  }
  const clarify = await send('다른 주제로 바꿔줘');
  assert.match(clarify.message,/어떤 주제/);
  assert.deepEqual(clarify.nextQuestions,[]);
  assert.equal((await send('다시 여행운')).activeCategory,'TRAVEL');
  assert.match(calls.at(-1).prompt,/부산/);assert.doesNotMatch(calls.at(-1).prompt,/손바닥|헤엄쳤어요|안도했어요/);
  await assert.rejects(send('',image));assert.equal(session.category,'TRAVEL');
});

test('연결 문서 이탈·복귀 시 소유권과 만료 재검증, 타 주제에 원문 노출 금지',async t=>{
  const {send,calls,expire}=fixture(t,{sourceDocumentId:'doc',attachedAt:'2026-01-01'});
  await send('꿈해몽좀');await send('산에서 뛰어내렸어요');
  assert.doesNotMatch(calls.at(-1).prompt,/리포트본문|여행초기조건|1990-01-01/);
  await send('원래 리포트로 돌아가자');
  assert.match(calls.at(-1).prompt,/비공개리포트본문/);
  assert.doesNotMatch(calls.at(-1).prompt,/뛰어내렸어요/);
  await send('다시 꿈해몽');expire();await send('원래 리포트로 돌아가자');
  assert.doesNotMatch(calls.at(-1).prompt,/비공개리포트본문/);
  assert.match(calls.at(-1).prompt,/원문 확인 불가/);
});

test('상담 예시 속 물음표와 실제 확인 질문을 구분한다',()=>{
  const {chatSuggestions}=require('../src/utils/chatSuggestions');
  const requests=['첫 고객에게 보낼 유료 제안문 예시를 써 주세요.', '직무를 구별하는 법을 알려주세요.'];
  assert.deepEqual(chatSuggestions('‘어떤 부분이 기억에 남으셨어요?’처럼 물어보세요.', requests),requests);
  assert.deepEqual(chatSuggestions('예를 들어\n• 무엇을 살펴야 할까?\n이렇게 물어보세요.',requests),requests);
  assert.deepEqual(chatSuggestions('‘왜?’라고 묻는 상황입니다. 최근 대화가 언제였나요?',requests),[]);
});
