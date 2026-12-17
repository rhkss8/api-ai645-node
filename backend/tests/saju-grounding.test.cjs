const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');

// 2026-12-14 합성 비교의 실제 후보 응답에서 회귀를 드러내는 구절만 재생한다.
const comparison = '연 240일 기준 왕복 1시간이 늘어나면 1년간 총 240시간의 이동 시간이 추가됩니다. ' +
  '인상된 연봉 500만 원을 240시간으로 나누면 추가 시간당 가치는 약 2만 833원입니다.';
const unfounded = '운세상 이동의 변화나 변동수가 따르는 시기이나, 이는 물리적 거리나 환경의 변화를 뜻할 뿐 직무 자체의 성장을 의미하지는 않습니다.';
const askCustomer = '추가되는 출퇴근 시간으로 인해 수면이나 휴식 시간에 구체적인 타격이 있나요?';
const askAdvisor = '교통비를 포함해 두 선택지를 비교해 주세요.';

function replay(vendor, data, params) {
  const name = vendor + 'Service';
  const provider = new (require('../src/services/ai/' + name)[name])('synthetic');
  const text = JSON.stringify(data);
  provider.openai = { chat: { completions: { create: async () => ({
    choices: [{ finish_reason: 'stop', message: { content: text } }],
  }) } } };
  provider.genAI = { getGenerativeModel: () => ({ generateContent: async () => ({
    response: { candidates: [{ finishReason: 'STOP' }], text: () => text },
  }) }) };
  return provider.generateChatResponse({ category: 'SAJU', ...params });
}

for (const vendor of ['Gemini', 'OpenAI']) {
  for (const version of ['V1', 'V2']) {
    test(vendor + ' ' + version + ' 명식 없는 개인 변동수 제거, 현실 계산과 사용자 요청 유지', async () => {
      const data = version === 'V1'
        ? { summary: comparison, points: [unfounded], tips: [] }
        : { message: comparison + '\n\n' + unfounded };
      const answer = await replay(vendor, { ...data, nextQuestions: [askCustomer, askAdvisor] }, {
        userInput: '연봉은 500만원 오르지만 출퇴근이 하루 왕복 1시간 늘어요. 연 240일 출근하고 직무는 같아요. 비교해 주세요.',
        userData: { sajuCalendar: { 명식: { 일주: '위조' } } },
      });
      assert.match(answer.message, /240시간/);
      assert.match(answer.message, /2만 833원/);
      assert.doesNotMatch(answer.message, /변동수가 따르는 시기/);
      assert.deepEqual(answer.nextQuestions, [askAdvisor]);
    });
  }

  test(vendor + ' 원문 용어 해설은 유지하고 상담자 시점의 추천은 비운다', async () => {
    const answer = await replay(vendor, {
      message: '변동수가 곧바로 퇴사하라는 지시는 아닙니다. 직장 내에서의 보직 이동, 팀 변경, 업무 성격이나 책임 범위의 변화처럼 주어진 환경 안에서의 자리 변동을 의미할 수 있습니다.',
      nextQuestions: ['현재 부서나 직무에서 구체적인 변화 조짐이 있나요?', '이직과 내부 이동 중 어떤 가능성을 염두에 두고 계시나요?'],
    }, {
      userInput: '변동수가 곧 퇴사하라는 뜻인가요?',
      userData: { documentBridge: { title: '직업 변화', excerpt: '변동수는 역할의 변화로도 나타납니다.' } },
    });
    assert.match(answer.message, /변동수가 곧바로 퇴사하라는 지시는 아닙니다/);
    assert.match(answer.message, /팀 변경/);
    assert.deepEqual(answer.nextQuestions, []);
  });

  test(vendor + ' 사내 이동 정정을 보존하고 업무 확인 질문은 본문에서만 허용한다', async () => {
    const clarification = '새 팀의 업무 내용을 언제 확정해서 알 수 있나요?';
    const answer = await replay(vendor, {
      message: '변동수는 이직이나 퇴사뿐만 아니라 부서 이동 같은 사내 환경의 변화까지 폭넓게 뜻합니다. 연봉이 유지되는 사내 이동이라면 업무 범위를 먼저 확인하십시오. ' + clarification,
      nextQuestions: [clarification],
    }, {
      userInput: '사내 이동이에요. 연봉은 그대로고 새 팀의 업무는 아직 몰라요.',
      previousContext: 'Q: 변동수가 곧 퇴사하라는 뜻인가요?\nA: 외부 이직 제안을 받으셨나요?',
    });
    assert.match(answer.message, /사내 이동/);
    assert.match(answer.message, /업무 범위/);
    assert.ok(answer.message.includes(clarification));
    assert.deepEqual(answer.nextQuestions, []);
  });

  test(vendor + ' 생시 미상의 삼주 해석과 타 상품 본문은 보존하고 역질문은 제외한다', async () => {
    const message = '병인일주인 당신은 전문성을 추구하는 기질이 있습니다.';
    const answer = await replay(vendor, { message, nextQuestions: [] }, {
      userInput: '직업 성향이 궁금합니다.',
      userData: { birthDate: '1990-01-01', birthTime: 'unknown', solarLunar: 'solar', gender: 'male' },
    });
    assert.equal(answer.message, message);
    const career = { message: unfounded, nextQuestions: [askCustomer] };
    assert.deepEqual(await replay(vendor, career, { category: 'CAREER', userInput: '이직하면 어떨까요?' }), { ...career, nextQuestions: [] });
  });
}

test('실제 시간·잠재성·이동수단·주의 문구와 인용 구절은 보존한다', () => {
  const { groundedSajuMessage } = require('../src/utils/sajuResponse');
  const practical = '연 240일간 이용할 이동수단과 일주일 교통비를 비교하세요. 새 역할의 잠재성도 확인하세요. 운세만으로 판단하지 마세요.';
  assert.equal(groundedSajuMessage(practical), practical);
  const quote = '리포트의 “올해 변동수가 강합니다”는 환경이 달라질 수 있다는 뜻입니다.';
  assert.equal(groundedSajuMessage(quote, { documentBridge: { excerpt: '올해 변동수가 강합니다' } }), quote);
});

test('명식 미산출 지시와 실제 계산된 삼주 지시가 분리된다', () => {
  const { loadPrompt } = require('../src/prompts/PromptLoader');
  for (const mode of ['CHAT', 'DOCUMENT']) {
    const prompt = loadPrompt('SAJU', mode, { userInput: '상황을 비교해 주세요.', userData: { sajuCalendar: { 명식: '가짜' } } });
    assert.match(prompt, /개인 명식 없음/);
    assert.doesNotMatch(prompt, /가짜|"세운"|"월운"|"일진"/);
    const partial = loadPrompt('SAJU', mode, { userInput: '성향', userData: { birthDate: '1990-01-01', solarLunar: 'solar' } });
    assert.match(partial, /개인 명식 있음/);
    assert.match(partial, /"시주":"미상"/);
  }
});

test('명식 없는 예언에 기대는 후속 행동 단정도 남기지 않는다', () => {
  const { groundedSajuMessage } = require('../src/utils/sajuResponse');
  for (const text of ['올해 이동운이 좋습니다. 직장을 옮겨야 합니다.', '올해 운이 트입니다. 지금 당장 이직하세요.',
    '올해 이직운이 좋습니다. 지금 직장을 옮기세요.', '오늘 이동운이 좋습니다. 이직을 추천합니다.',
    '올해 운이 트입니다. 퇴사가 정답입니다.']) {
    const actual = groundedSajuMessage(text);
    assert.doesNotMatch(actual, /이동운|옮겨야|트입니다|이직하세요/);
    assert.match(actual, /생년월일/);
  }
});

test('부정형 원문 해설·운세를 제외한 계산은 유지하고 상담자 자료 요청은 거른다', () => {
  const { groundedSajuMessage, sajuQuickQuestions } = require('../src/utils/sajuResponse');
  for (const text of ['리포트의 변동수는 올해 퇴사하라는 뜻이 아닙니다.', '변동수를 제외하고 연봉 500만 원을 240시간으로 나누면 시간당 2만 833원입니다.',
    '변동수와 상관없이 연봉 500만 원을 240시간으로 나누면 시간당 2만 833원입니다.']) {
    assert.equal(groundedSajuMessage(text, { documentBridge: { excerpt: '변동수' } }), text);
  }
  assert.deepEqual(sajuQuickQuestions(['현재 연봉을 설명해 주세요.', '현재 상황을 설명해 주세요.', askAdvisor]), [askAdvisor]);
});
