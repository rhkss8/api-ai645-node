const {test}=require('node:test');
const assert=require('node:assert/strict');
require('ts-node/register/transpile-only');
const {normalizeChatResponseCopy: normalize}=require('../src/utils/normalizeFortuneCopy');
const {routeTopic}=require('../src/utils/categoryDetection');
const answer=(category,input,message,history='',image=false)=>normalize({
  message,nextQuestions:['더 자세한 예시를 들어 주세요.']},category,{},input,history,image);
test('손금, 관상에 새 이미지가 없으면 전송 주장과 허위 관찰을 차단하고 실제 첨부와 일반 질문은 유지',()=>{
  for(const c of ['HAND','FACE']){
    const msg='보내주신 사진에서는 손목 하단이 그림자에 가려 흐리게 촬영되었습니다.';
    const r=answer(c,'사진 올렸잖아 ㅡㅡ',msg);
    assert.match(r.message,/이번 메시지에는 사진이 첨부되지/);
    assert.deepEqual(r.nextQuestions,[]);
    assert.equal(answer(c,'사진 올렸잖아',msg,'',true).message,msg);
    assert.equal(answer(c,'사진 찍는 법만','자연광을 이용하세요.').message,'자연광을 이용하세요.');
  }
});
test('자동차 구매운 단독 전환과 부정',()=>{
  for(const q of ['자동차 구매운 좀','차량 구입운 상담','차 구매 상담하고 싶어요'])assert.equal(routeTopic(q,'BUSINESS','BUSINESS').category,'CAR_PURCHASE');
  assert.equal(routeTopic('자동차 구매운 말고 사업운','BUSINESS','BUSINESS').category,'BUSINESS');
});
test('누가 거절했는지와 재약속 금지 조건',()=>{
  assert.doesNotMatch(answer('LOVE','내가 약속 거절하려고. 다시 보자는 말 절대 빼고 한 줄만','다음에 연락할게요.').message,/다음|연락/);
  assert.match(answer('LOVE','상대가 두 번 거절했어. 내가 보낼 답장 한 줄만','다음에 연락해요.').message,/알려줘서/);
});
test('약속 없음과 짧은 후속에 취소 가정 금지',()=>{
  const q='오늘 아무 약속도 없어. 근데 약속 취소하래?';
  assert.match(answer('DAILY',q,'약속이 취소된 상황이라면').message,/잡힌 약속이 없/);
  assert.doesNotMatch(answer('DAILY','하나만. 10글자 이내로','약속은 그대로 두세요.','Q: '+q).message,/약속/);
});
test('정보 없는 공항 출발시간 역전 방지',()=>{
  const a=answer('TRAVEL','셋째 날 아침 6시 비행기인데 둘째 날 밤 야시장 가도 돼?','4시 공항 이동, 3시 도착입니다.');
  assert.doesNotMatch(a.message,/4시|3시/);assert.match(a.message,/이동 시간/);
});
test('실제 대화의 정정과 날짜 교환을 사용자 입력만으로 계산',()=>{
  const h='Q: 월 300 벌고 고정비 180 저축 150. 매주 얼마 써도 돼?\nA: 월급 500만원';
  assert.match(answer('MONEY','저축 150 아니고 15만원ㅋㅋ 다시','주 243000원',h).message,/242,307원/);
  assert.match(answer('MOVING','반대야 날짜 바꼈어. 이제 며칠 여유야?','다시 알려주세요.','Q: 잔금 4/15 보증금 받는날 4/20.').message,/5일 여유/);
});
test('이전 상대의 연락 금지 요청과 이전 사진을 실제로 봤다는 주장을 차단한다',()=>{
  const r=answer('LOVE','상대가 두 번 거절했어. 내가 보낼 답장 한 줄만','추가 연락하지 마세요.','Q: 상대가 연락하지 말라고 했어요.\nA: 보내지 마세요.\nQ: 그러면?\nA: 보내지 마세요.');
  assert.doesNotMatch(r.message,/고마워요/);
  assert.match(answer('HAND','아까 올린 사진에서 생명선 보여?','사진 속 손바닥에 생명선이 선명하게 보여요.').message,/첨부되지/);
  assert.doesNotMatch(answer('TRAVEL','아침 6시 비행기인데 공항 출발 언제가 좋아?','새벽 4시 공항 이동, 3시 도착입니다.').message,/4시|3시/);
});
test('Gemini 예시 본문의 따옴표 오류만 복구한다',async()=>{
  const {GeminiService}=require('../src/services/ai/GeminiService');
  const g=new GeminiService('offline');
  let raw='{"message":"예시입니다.\\n\\n"시작하겠습니다."","nextQuestions":[]}';
  g.genAI={getGenerativeModel:()=>({generateContent:async()=>({response:{text:()=>raw}})})};
  const send=()=>g.generateChatResponse({category:'SAJU',userInput:'한 문장 예시'});
  assert.match((await send()).message,/"시작하겠습니다\."/);
  raw='{"message":"잘린 답변';
  await assert.rejects(send);
});
test('이사 첫 질문은 계약 위반을 가정한 모델 출력보다 실제 날짜 간격을 우선한다',()=>{
  const q='잔금 4/15 보증금 받는날 4/20. 며칠 비어?';
  const gap=input=>answer('MOVING',input,'계약 위반으로 내용증명을 보내세요.').message;
  assert.match(gap(q),/반환은 4월 20일.*지급은 4월 15일.*5일 동안 자금 공백/);
  assert.match(gap('보증금 4/15 잔금 4/20 며칠 여유야?'),/5일 여유/);
  assert.match(gap('잔금 4/15 보증금 4/15 며칠 차이?'),/0일.*입금 시각/);
  for (const extra of ['고소 가능해?', '소송 가능해?', '이거 불법이야?', '민사 책임 있어?']) {
    assert.match(gap(q+extra),/단정할 수 없습니다/);
  }
  assert.doesNotMatch(gap('잔금 2/30 보증금 2/20 며칠 비어?'),/10일 동안/);
});
