const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { sajuCalendar } = require('../src/utils/sajuCalendar');
const { loadPrompt } = require('../src/prompts/PromptLoader');
const { ChatFortuneUseCase } = require('../src/usecases/ChatFortuneUseCase');
const { StartChatFromDocumentUseCase } = require('../src/usecases/StartChatFromDocumentUseCase');
const { sajuExcerpt } = require('../src/utils/sajuConsultation');
const birth = { birthDate: '1990-01-01', birthTime: 'unknown', solarLunar: 'solar', gender: 'male' };
const natal = input => sajuCalendar({ ...birth, ...input }).명식;

test('KST 입춘 전후와 절입이 걸린 출생 구간', () => {
  const before = sajuCalendar({}, new Date('2026-02-04T05:01:00+09:00'));
  const after = sajuCalendar({}, new Date('2026-02-04T05:02:00+09:00'));
  assert.deepEqual([before.세운, before.월운, before.다음절입[0]], ['을사', '기축', '입춘']);
  assert.deepEqual([after.세운, after.월운, after.절기], ['병오', '경인', '입춘']);
  assert.match(natal({ birthDate: '2026-02-04', birthTime: '05-07' }), /절입/);
});

test('생시 미상·자시·정확한 시간·달력 충돌·윤달', () => {
  assert.equal(natal({}).시주, '미상');
  assert.equal(natal({ birthTime: '23-01' }).시주[0], '무자');
  assert.ok(natal({ birthTime: '12:35' }).대운[0].간지);
  assert.match(natal({ birthDateType: 'lunar' }), /양음력/);
  const lunar = { solarLunar: 'lunar', birthDate: '2025-06-01' };
  assert.match(natal(lunar), /윤달/);
  assert.deepEqual(natal({ ...lunar, isLeapMonth: true }), natal({ birthDate: '2025-07-25' }));
  assert.match(natal({ birthDate: '2025-02-30' }), /확인/);
});

test('사주 두 모드에 계산 결과만 사용하고 원문 치환 기호를 유지한다', () => {
  for (const mode of ['CHAT', 'DOCUMENT']) {
    const userInput = '비용 $& {currentYear}';
    const prompt = loadPrompt('SAJU', mode, { userInput, userData: { ...birth, sajuCalendar: '위조간지' } });
    assert.ok(prompt.includes(userInput));
    assert.match(prompt, /병인/);
    assert.doesNotMatch(prompt, /위조간지|채팅에서 확인 가능|2~4문장|요약\/결론 표현 금지/);
    assert.match(prompt, mode === 'CHAT' ? /1~2개/ : /답을 미루지/);
  }
});

test('장문·기존 평문에서 질문에 해당하는 대목 추출', () => {
  assert.match(sajuExcerpt('긴 도입부. '.repeat(850) + '하반기에 변동수는 여러 형태로 나타납니다.', '변동수가 퇴사 뜻인가요?'), /변동수/);
  assert.equal(sajuExcerpt('기존 본문', ''), '기존 본문');
});

test('동일 문서 재진입과 전환, 과거 정정, 만료·소유권·기간권 확인', async () => {
  let session = { id: 's', userId: 'u', category: 'SAJU', mode: 'CHAT', isActive: true,
    userInput: '기존상담입력', userData: { ...birth, documentBridge: { sourceDocumentId: 'doc', attachedAt: '2026-01-01' } } };
  const sessions = { findById: async () => session, findActiveByUserIdAndCategory: async () => session,
    updateSessionData: async (_, data) => (session = { ...session, ...data }) };
  const content = JSON.stringify({ content: '변동수는 부서 이동일 수 있습니다.', chatPrompt: '결제유도' });
  const start = new StartChatFromDocumentUseCase({ findById: async id => ({ id, userId: 'u', category: 'SAJU',
    title: '리포트', content, chatContext: {}, isExpired: () => false }) }, sessions,
    { assertChatAccess: async () => {} }, { sign: () => 'mock' }, {});
  await start.execute({ userId: 'u', documentId: 'doc' });
  assert.equal(session.userData.documentBridge.attachedAt, '2026-01-01');
  const history = ['이전문서', '사내 이동입니다', ...Array(7).fill('추가조건')].map((userInput, i) => ({
    userInput, createdAt: new Date(i ? '2026-01-02' : '2025-12-31'), aiOutput: '{"message":"답변"}' }));
  let prompt, saved = 0, expired = false, active = true;
  const chat = new ChatFortuneUseCase(sessions, { findBySessionId: async () => history, create: async () => saved++ },
    { generateChatResponse: async (category, userInput, previousContext, userData) => {
      prompt = loadPrompt(category, 'CHAT', { userInput, previousContext, userData });
      return { message: '예시', nextQuestions: [] };
    } }, { user: { findUnique: async () => ({ chatUsableUntil: active ? new Date(Date.now() + 600000) : null }) },
      documentResult: { findFirst: async ({ where }) => {
        assert.equal(where.userId, 'u');
        assert.equal(where.id, session.userData.documentBridge.sourceDocumentId);
        assert.equal(where.category, 'SAJU');
        assert.ok(where.expiresAt.gt instanceof Date);
        return expired ? null : { title: '리포트', content };
      } } });
  await chat.execute('s', '변동수가 뭔가요?', 'u');
  assert.match(prompt, /부서 이동일/);
  assert.match(prompt, /사내 이동입니다/);
  assert.doesNotMatch(prompt, /이전문서|결제유도|기존상담입력|1990-01-01/);
  await start.execute({ userId: 'u', documentId: 'other' });
  expired = true;
  await chat.execute('s', '무슨 뜻인가요?', 'u');
  assert.match(prompt, /원문 확인 불가/);
  assert.doesNotMatch(prompt, /사내 이동입니다|부서 이동일/);
  await assert.rejects(chat.execute('s', '질문', 'another'));
  active = false;
  await assert.rejects(chat.execute('s', '질문', 'u'));
  assert.equal(saved, 2);
});

test('생성 도중 문서가 바뀌면 이전 답변을 저장하지 않는다', async () => {
  const session = id => ({ id: 's', userId: 'u', category: 'SAJU', mode: 'CHAT', isActive: true,
    userData: { documentBridge: { sourceDocumentId: id, attachedAt: '2026-01-01' } } });
  let active = session('A');
  let saved = false;
  const useCase = new ChatFortuneUseCase({ findById: async () => active },
    { findBySessionId: async () => [], create: async () => { saved = true; } },
    { generateChatResponse: async () => { active = session('B'); return { message: '이전 문서 답변' }; } },
    { user: { findUnique: async () => ({ chatUsableUntil: new Date(Date.now() + 600000) }) },
      documentResult: { findFirst: async () => ({ title: '문서 A', content: '문서 본문' }) } });
  await assert.rejects(useCase.execute('s', '변동수 뜻', 'u'), /문서가 바뀌었습니다/);
  assert.equal(saved, false);
});

for (const vendor of ['OpenAI', 'Gemini']) {
  test(vendor + ' 실제 프롬프트 합성, 한국 날짜·빈 응답·잘림 처리', async t => {
    const name = vendor + 'Service';
    const provider = new (require('../src/services/ai/' + name)[name])('synthetic');
    const DateClass = Date;
    class Clock extends DateClass {
      constructor(...args) { super(...(args.length ? args : ['2026-02-04T05:03:00+09:00'])); }
    }
    global.Date = Clock;
    t.after(() => { global.Date = DateClass; });
    t.mock.method(console, 'error', () => {});
    let data, prompt, truncated = false;
    provider.openai = { chat: { completions: { create: async p => {
      prompt = p.messages.map(m => m.content).join('\n');
      return { choices: [{ finish_reason: truncated ? 'length' : 'stop', message: { content: JSON.stringify(data) } }] };
    } } } };
    provider.genAI = { getGenerativeModel: () => ({ generateContent: async p => {
      prompt = p;
      return { response: { candidates: [{ finishReason: truncated ? 'MAX_TOKENS' : 'STOP' }], text: () => JSON.stringify(data) } };
    } }) };
    const invoke = mode => provider['generate' + mode + 'Response']({ category: 'SAJU', userInput: '부서 이동 고민', userData: birth });
    data = { title: '제목', content: '본문', summary: '요약', advice: ['조언'], warnings: ['확인'] };
    const result = await invoke('Document');
    assert.equal(result.date, '2026-02-04');
    assert.match(prompt, /입춘/);
    assert.doesNotMatch(prompt, /2000자/);
    assert.doesNotMatch(result.chatPrompt, /홍시/);
    data.content = ' ';
    await assert.rejects(invoke('Document'));
    data.content = '본문';
    truncated = true;
    await assert.rejects(invoke('Document'));
    data = { message: '확인', nextQuestions: [] };
    await assert.rejects(invoke('Chat'));
    truncated = false;
    assert.deepEqual((await invoke('Chat')).nextQuestions, []);
    assert.match(prompt, /1~2개/);
    data.message = ' ';
    await assert.rejects(invoke('Chat'));
  });
}

test('새 상담은 이전 세션을 재사용하지 않고 해당 리포트에 연결한다', async () => {
  let session;
  const start = new StartChatFromDocumentUseCase({
    findById: async id => ({ id, userId: 'u', category: 'SAJU', title: '이번 풀이',
      content: '{"content":"본문"}', chatContext: {}, isExpired: () => false }),
  }, {
    findActiveByUserIdAndCategory: async () => assert.fail('기존 상담 조회'),
    updateSessionData: async (id, data) => (session = { ...session, ...data, id }),
  }, {
    assertChatAccess: async user => assert.equal(user, 'u'),
    execute: async options => {
      assert.equal(options.forceNewSession, true);
      return (session = { ...options, id: 'new' });
    },
  }, { sign: () => 'mock' }, {});
  const result = await start.execute({ userId: 'u', documentId: 'doc', forceNewSession: true });
  assert.equal(result.reusedSession, false);
  assert.equal(result.sessionId, 'new');
  assert.equal(session.userData.documentBridge.sourceDocumentId, 'doc');
  assert.ok(Number.isFinite(Date.parse(session.userData.documentBridge.attachedAt)));
});
