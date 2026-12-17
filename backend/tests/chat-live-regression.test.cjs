const {test} = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const {normalizeChatResponseCopy: normalize} = require('../src/utils/normalizeFortuneCopy');
const {routeTopic} = require('../src/utils/categoryDetection');
const {isUserRequest} = require('../src/utils/chatSuggestions');

test('신년 후속 앞선 연도 유지, 오류 문장만 제거', () => {
  const result = normalize({message:'경자년에서 신축년으로 바뀝니다. 고정비를 확인하세요.',nextQuestions:[]},'NEW_YEAR',{},'상반기는요?', 'Q: 2027년 신년운세');
  assert.match(result.message,/2027년.*병오년.*정미년/);
  assert.match(result.message,/고정비/);
  assert.doesNotMatch(result.message,/경자년/);
  assert.match(normalize({message:'음력 절기를 따릅니다.',nextQuestions:[]},'TOJEONG',{},'음력 월은?').message,/초하루/);
});
test('5월 주말 날짜와 일수 일치', () => {
  const r=normalize({message:'2027년 5월 주말은 총 9일입니다. 먼 하객의 귀가편을 확인하세요.',nextQuestions:[]},'LUCKY_DAY',{},'2027년 5월 주말 예식');
  assert.match(r.message,/총 10일\(1, 2, 8, 9, 15, 16, 22, 23, 29, 30일\)/);
  assert.match(r.message,/귀가편/);
  assert.doesNotMatch(r.message,/총 9일/);
});
test('사용자가 알 수 있는 경험, 실시간 예약, 연결되지 않은 문서 추천 제외',()=>{
  for(const q of ['상대방과 나눈 대화 내용을 알려주세요.', '예식장 잔여 타임을 비교해 주세요.', '도움을 준 사람이 있었는지 비교해 주세요.']) assert.equal(isUserRequest(q),false);
  const reply={message:'현재 조건을 비교하세요.',nextQuestions:['리포트에 나온 용어를 쉽게 설명해 주세요.']};
  assert.deepEqual(normalize(reply,'SAJU',{}).nextQuestions,[]);
  assert.deepEqual(normalize(reply,'SAJU',{documentBridge:{excerpt:'원문'}}).nextQuestions,reply.nextQuestions);
});
test('타로의 질문 분야 유지와 명시 전환',()=>{
  assert.equal(routeTopic('이직하려고 해요','TAROT','TAROT').category,'TAROT');
  assert.equal(routeTopic('직장운으로 바꿔줘','TAROT','TAROT').category,'CAREER');
});
test('실제 Gemini의 잘못된 작은따옴표 이스케이프 복구',async()=>{
  const {GeminiService}=require('../src/services/ai/GeminiService');
  const gpt=new GeminiService('test');
  gpt.genAI={getGenerativeModel:()=>({generateContent:async()=>({response:{text:()=>"{\"message\":\"\\'글숲\\'을 추천합니다.\",\"nextQuestions\":[]}"}})})};
  const result=await gpt.generateChatResponse({category:'NAMING',userInput:'동네 책방 이름 추천'});
  assert.equal(result.message,"'글숲'을 추천합니다.");
});
test('미입력 시간과 과거 경험 역질문, 위반 추정, 답장 누락',()=>{
  const r=(category,input,message,nextQuestions=[])=>normalize({message,nextQuestions},category,{},input);
  assert.deepEqual(r('DAILY','마감과 약속이 겹쳐요','시간을 조정하세요.',['마감과 약속 시간의 간격을 비교해 주세요.']).nextQuestions,[]);
  assert.equal(isUserRequest('최근 부담을 느꼈던 일이 무엇인지 정리해 주세요.'),false);
  assert.match(r('LOVE','약속을 거절했어요. 답장은요?','재촉하지 마세요.').message,/“.*”/);
  assert.doesNotMatch(r('LOVE','약속 거절 후 연락하지 말라고 해요. 답장은요?','“다음에 봐요”').message,/다음에/);
  assert.match(r('MOVING','잔금일과 보증금 반환일이 달라요','손해배상 요구하세요.').message,/협의/);
  assert.match(r('TOJEONG','2026년 음력 3월과 양력 3월 차이','5월 초입니다.').message,/4월 17일.*5월 16일/);
  assert.match(r('NEW_YEAR','2027년 상반기 하반기 계획','입춘으로 나누세요.').message,/7~12월/);
});
test('제공되지 않은 월별 예산과 개인 사정은 추천하지 않는다',()=>{
  const reply={message:'계획을 세우세요.',nextQuestions:['2027년 월별 지출 예산과 고정비를 비교해 주세요.', '최근 겪고 있는 현실의 부담을 정리해 주세요.']};
  assert.deepEqual(normalize(reply,'NEW_YEAR',{},'반기별 계획').nextQuestions,[]);
  const a=normalize({message:'음력 월은 절입일을 기준으로 봅니다.',nextQuestions:[]},'TOJEONG',{},'월별 흐름을 알려주세요.');
  assert.doesNotMatch(a.message,/절입일/);
});
test('다른 질문에서 금액이 나와도 미제공 명세와 비용은 대신 비교하지 않는다',()=>{
  const {chatSuggestions}=require('../src/utils/chatSuggestions');
  const valid='추가 통근 비용을 계산하는 방법을 알려주세요.';
  assert.deepEqual(chatSuggestions('인상액을 확인하세요.', ['서면 제안서의 수습 조건과 복리후생을 비교해 주세요.', '현재 대중교통 이용 비용과 비교해 주세요.',valid],'CAREER','300만원 인상'),[valid]);
});
test('차량 월 부담과 추가 통근 시간당 인상분을 사용자 수치로 검산한다',()=>{
  const {costAdvice}=require('../src/utils/chatCosts');
  for(const q of ['매달 할부 40만원, 주차비 8만원, 보험 1년에 96만원이면 월 얼마죠?', '할부 40만원, 주차 8만원, 연 보험료 96만원이면 월 부담은 얼마인가요?']){
    assert.match(costAdvice('CAR_PURCHASE',q),/560,000원/);
  }
  assert.match(costAdvice('CAR_PURCHASE','매달 할부 20만원, 주차비 5만원, 보험 연 120만원이면 월 얼마죠?'),/350,000원/);
  assert.equal(costAdvice('CAR_PURCHASE','할부 20만원, 보험 96만원이면 월 얼마죠?'),undefined);
  assert.match(costAdvice('CAREER','연봉이 300만원 오르고 통근은 하루 1시간 늘어요. 연 200일 출근해요.'),/15,000원/);
});
test('거절하는 주체가 나인 질문과 음력 특정일 변환',()=>{
  const reply={message:'“이번에는 어렵겠습니다.”라고 답하세요.',nextQuestions:[]};
  assert.equal(normalize(reply,'LOVE',{},'제가 약속을 거절하려는데 답장 써줘').message,reply.message);
  assert.match(normalize(reply,'TOJEONG',{},'2026년 음력 3월 10일은 양력 언제?').message,/4월 26일입니다/);
});
test('약속을 거절할 짧은 답장은 관련 없는 위협 상황을 만들지 않는다',()=>{
  const result=normalize({message:'“참석하기 어렵겠습니다.” 위협이 느껴지면 거리를 두는 선택을 보류하십시오.',nextQuestions:[]},'LOVE',{},'제가 약속을 거절하려는데 답장 써줘');
  assert.equal(result.message,'“참석하기 어렵겠습니다.”');
});
