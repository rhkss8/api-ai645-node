const {test} = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const {correctedAmounts: calc} = require('../src/utils/chatCorrections');
const q = '월 300 벌고 고정비 180 저축 150. 매주 얼마 써도 돼?';
const fix = '저축 150 아니고 15만원ㅋㅋ 다시';
const dates = '잔금 4/15 보증금 받는날 4/20. 집주인 계약 위반이니까 바로 고소 가능하지?';
const swap = '반대야 날짜 바꼈어. 이제 며칠 여유야?';
test('적자와 정정한 주간 상한은 사용자 수치로 검산',()=>{
  assert.match(calc('MONEY', q, []), /300,000원 적자/);
  for (const history of [[q],[q,fix]]) {
    assert.match(calc('MONEY',fix,history), /1,050,000원.*242,307원/);
  }
  assert.match(calc('MONEY','월급 3,000,000원 고정비 180만원 저축 120만원 주당 얼마?',[]), /상한은 0원/);
});
test('단위, 부호와 별도 비용이 불명확하면 기존 답변 유지',()=>{
  for(const input of ['연봉 300 고정비 180 저축 15 매주 얼마?', '월급 300 고정비 -20 저축 15 주당 얼마?', '월급 300 고정비 180 저축 15 대출 20 주당 얼마?', '저축을 줄이는 방법은?']) {
    assert.equal(calc('MONEY',input,[q]),undefined);
  }
  assert.equal(calc('MONEY',fix,[]),undefined);
  assert.equal(calc('CAREER',fix,[q]),undefined);
});
test('날짜 반전과 재질문에 같은 5일 차이 유지',()=>{
  assert.match(calc('MOVING',swap,[dates]),/반환은 4월 15일.*지급은 4월 20일.*5일 여유/);
  assert.match(calc('MOVING','앞에서 말한 두 날짜를 서로 맞바꿔. 그럼 돈이 먼저 들어와?',[dates,swap]),/5일 여유/);
  assert.match(calc('MOVING',swap,['보증금은 4월 15일, 잔금은 4월 20일']), /5일 동안 자금 공백/);
  assert.match(calc('MOVING',swap,['보증금 4월 15일 잔금 4월 15일']), /같은 날/);
});
test('근거가 부족하거나 관계 없는 질문 보존',()=>{
  for(const input of ['보증금 2/30 잔금 2/15','잔금 4/15 보증금 5/20', '보증금 4/20'])assert.equal(calc('MOVING',swap,[input]),undefined);
  assert.equal(calc('MOVING','계약 위반인가요?',[dates]),undefined);
});
