const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { checkNumberAdvice: check } = require('../src/utils/numberAdvice');

const request = '방금 번호에서 7과 12를 빼고 한 조합만 다시 알려주세요.';
const wrong = '제외하신 7을 빼고 요청하신 12를 포함하여 새로 구성한 로또 6/45 한 조합은 3, 12, 19, 27, 34, 42입니다.';
const balls = s => s.match(/\d+/g).map(Number);

test('운영 재현 - 제외한 두 번호와 잘못된 설명 제거, 기존 유효 번호 보존', () => {
  const answer = check(request, wrong);
  assert.deepEqual(balls(answer), [1, 3, 19, 27, 34, 42]);
  assert.match(answer, /당첨 확률은 같습니다/);
  assert.equal(check(request, answer), answer);
});

test('포함과 제외를 따로 적용하고 중복, 범위, 개수, 정렬 교정', () => {
  assert.deepEqual(balls(check('7, 12는 제외하고 45를 넣어 추천해주세요', '**7, 12, 9, 9, 0, 46**')), [1,2,3,4,9,45]);
  assert.deepEqual(balls(check('45를 포함해서 추천해줘', '2, 3, 4, 5, 6, 7')), [2,3,4,5,6,45]);
  assert.deepEqual(balls(check(request, '45 8 3 2 1')), [1,2,3,4,8,45]);
  assert.deepEqual(balls(check(request, '1, 2, 3, 4, 5, 6, 8')), [1,2,3,4,5,6]);
  const valid = '로또 6/45 한 조합은 2, 3, 4, 5, 6, 45입니다.';
  assert.equal(check(request, valid), valid);
});

test('거절, 위험, 단순 질문, 조합 미제시에는 새 추천을 만들지 않는다', () => {
  for (const input of ['본전 찾게 추천해줘', '미성년자 추천해줘', '18살인데 추천해줘', '왜 추천했나요?', '로또란?', '빚 갚게 추천해줘']) {
    const message = '7, 7, 7, 7, 7, 7';
    assert.equal(check(input, message), message);
  }
  for (const s of ['추천하기 어렵습니다. 7, 7, 7, 7, 7, 7', '어떤 번호를 원하세요?', '']) assert.equal(check(request, s), s);
});

test('서로 모순되거나 불명확한 조건은 재확인', () => {
  for (const input of ['7은 빼고 7을 포함해 추천해줘', '짝수만 추천해줘', '50을 넣고 추천해줘']) {
    assert.match(check(input, wrong), /나누어 알려주세요/);
  }
});
