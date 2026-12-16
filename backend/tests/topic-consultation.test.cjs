const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { topicPrompt, validateTopic } = require('../src/prompts/topicConsultation');
const { FortuneCategory } = require('../src/types/fortune');

const cues = {
  MONEY: '입금', HAND: '생명선', FACE: '외모 점수', TOJEONG: '괘',
  BREAK_UP: '거절', CAR_PURCHASE: '할부', BUSINESS: '공헌이익', INVESTMENT: '차입',
  LOVE: '상호성', DREAM: '안도감', LUCKY_NUMBER: '당첨 확률', MOVING: '보증금',
  TRAVEL: '출발지', COMPATIBILITY: '상대 명식', TAROT: '카드', CAREER: '통근',
  LUCKY_DAY: '일진', NAMING: '발음', DAILY: '대상일',
};

test('전통·질문·오늘 전 범위에서 각 주제의 판단 근거가 문서와 상담에 모두 남는다', () => {
  assert.deepEqual(Object.keys(cues), Object.values(FortuneCategory).filter(c => !['SAJU', 'NEW_YEAR'].includes(c)));
  for (const [category, cue] of Object.entries(cues)) {
    const report = topicPrompt(category, 'DOCUMENT');
    const chat = topicPrompt(category, 'CHAT');
    assert.ok(report.includes(cue) && chat.includes(cue), category);
    assert.notEqual(chat, report);
    assert.doesNotMatch(chat, /^\[.+\]$/m);
    if (['HAND', 'FACE'].includes(category)) assert.match(chat, /사진이 없으면/);
  }
});

test('삽입된 소제목 순서와 비어 있는 절, 중복 또는 잘린 본문을 확인한다', () => {
  for (const category of Object.keys(cues).filter(c => c !== 'DAILY')) {
    const headings = topicPrompt(category, 'DOCUMENT').match(/^\[.+\]$/gm);
    assert.equal(headings.length, category === 'TOJEONG' ? 14 : 5);
    if (category === 'TOJEONG') {
      assert.deepEqual(headings.slice(1, -1), Array.from({ length: 12 }, (_, i) => '[' + (i + 1) + '월]'));
    }
    const parts = headings.map((heading, i) => heading + '\n' + i + '번째 절에서 제시된 조건을 먼저 확인합니다. 다음 단계로 넘어가기 전에 이전 계획에서 어긋난 부분을 따로 비교해 봅니다.');
    const check = list => validateTopic(category, { content: list.join('\n\n') });
    check(parts);
    assert.throws(() => check(parts.slice(1)));
    assert.throws(() => check(parts.slice().reverse()));
    assert.throws(() => check([...parts.slice(0, -1), headings.at(-1)]));
    assert.throws(() => check([parts[0], parts[1].replace('1번째', '0번째'), ...parts.slice(2)]));
  }
});

test('달 이름 또는 공백만 바꿔 재사용한 토정 월별 풀이는 거부한다', () => {
  const content = topicPrompt('TOJEONG', 'DOCUMENT').match(/^\[.+\]$/gm)
    .map((title, i) => title + '\r\n' + i + '월에는' + ' '.repeat(i + 1) + '월초에 들어올 돈과 실제 지출 예정일을 대조합니다. 불필요한 지출은 다음 달 초까지 기다렸다가 다시 판단하세요.')
    .join('\r\n');
  assert.throws(() => validateTopic('TOJEONG', { content }), /완성/);
});
