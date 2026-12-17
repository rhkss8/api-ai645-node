// Offline regression tests execute current TypeScript with network and DB boundaries replaced.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
function load(file, deps) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => {
    if (name === '../utils/categoryDetection') return load('utils/categoryDetection.ts', { '../types/fortune': load('types/fortune.ts', {}) });
    if (name === '../utils/chatSuggestions') return load('utils/chatSuggestions.ts', {});
    if (name === './sajuResponse' || name === '../utils/sajuResponse') return load('utils/sajuResponse.ts', { './sajuCalendar': load('utils/sajuCalendar.ts', { manseryeok: require('manseryeok') }) });
    if (name === '../utils/paymentRecovery') return recovery;
    if (name === '../utils/paymentHistoryClassification') return classification;
    if (!(name in deps)) throw Error(`Unmocked dependency ${name}`);
    return deps[name];
  }, console: { log() {}, warn() {}, error() {} }, Date, process: { env: { NODE_ENV: 'production' } } });
  return module.exports;
}
const recovery = load('utils/paymentRecovery.ts', { '../types/fortune': load('types/fortune.ts', {}) });
const classification = load('utils/paymentHistoryClassification.ts', { '../types/fortune': load('types/fortune.ts', {}) });
function fixture() {
  const order = { id: 'o1', userId: 'u1', merchantUid: 'FORTUNE1', amount: 9900, currency: 'KRW', status: 'PENDING', metadata: { productType: 'DOCUMENT_REPORT', category: 'SAJU' } };
  const payment = { id: 'p1', orderId: 'o1', impUid: 'IMP1', amount: 9900, currency: 'KRW', status: 'PENDING', order };
  const evidence = { id: 'FORTUNE1', status: 'PAID', currency: 'KRW', amount: { total: 9900 }, customData: JSON.stringify({ orderId: 'o1', paymentId: 'p1' }), channel: { type: 'LIVE' } };
  const sessions = [], details = [];
  let queue = Promise.resolve();
  const db = {
    $queryRaw: jest.fn(async () => []),
    payment: { findUnique: jest.fn(async () => payment), update: jest.fn(async ({data}) => Object.assign(payment, data)) },
    order: { findUnique: jest.fn(async () => ({ ...order, payment })), update: jest.fn(async ({data}) => Object.assign(order, data)) },
    user: { findUnique: jest.fn(async () => ({ role: 'USER', chatUsableUntil: null })) },
    fortuneSession: {
      update: jest.fn(async ({where, data}) => Object.assign(sessions.find(s => s.id === where.id), data)),
      create: jest.fn(async ({data}) => { const row = { createdAt: new Date(), ...data }; sessions.push(row); return row; }),
      findUnique: jest.fn(async ({where}) => sessions.find(s => s.id === where.id) || null),
      findFirst: jest.fn(async ({where}) => sessions.find(s => s.id === where.id && s.userId === where.userId) || null),
    },
    documentResult: { findUnique: jest.fn(async () => null) },
    paymentDetail: {
      findUnique: jest.fn(async () => details[0] || null),
      findFirst: jest.fn(async () => details[0] || null),
      create: jest.fn(async ({data}) => { const detail = { id: 'd1', ...data }; details.push(detail); return detail; }),
      update: jest.fn(async ({data}) => Object.assign(details[0], data)),
    },
  };
  // Serialized fake transactions model row-lock scheduling; live PostgreSQL is verified separately.
  db.$transaction = fn => {
    const next = queue.then(async () => {
      const before = JSON.parse(JSON.stringify({ payment: { ...payment, order: undefined }, order, sessions, details }));
      try { return await fn(db); } catch (e) {
        Object.assign(payment, before.payment); Object.assign(order, before.order);
        sessions.splice(0, sessions.length, ...before.sessions); details.splice(0, details.length, ...before.details);
        throw e;
      }
    });
    queue = next.catch(() => {}); return next;
  };
  const extend = jest.fn(async () => {}), getPayment = jest.fn(async () => evidence);
  const { PaymentService } = load('services/PaymentService.ts', {
    '@prisma/client': { PrismaClient: class { constructor() { return db; } }, PaymentStatus: { PENDING: 'PENDING', COMPLETED: 'COMPLETED', FAILED: 'FAILED' }, OrderStatus: { PAID: 'PAID', CANCELLED: 'CANCELLED' } },
    '../utils/idGenerator': {}, './PortOneService': { PortOneService: class { getPayment = getPayment; } },
    '../utils/userChatEntitlement': { applyUserChatExtensionFromOrderTx: extend },
  });
  const types = { FortuneCategory: { DAILY: 'DAILY', HAND: 'HAND' }, FormType: { DAILY: 'DAILY', TRADITIONAL: 'TRADITIONAL' }, SessionMode: { DOCUMENT: 'DOCUMENT', CHAT: 'CHAT' }, FortuneProductType: { DOCUMENT_REPORT: 'DOCUMENT_REPORT', CHAT_SESSION: 'CHAT_SESSION' } };
  const { FortuneSession } = load('entities/FortuneSession.ts', { '../types/fortune': types });
  const { PrismaFortuneSessionRepository } = load('repositories/impl/PrismaFortuneSessionRepository.ts', { '../../entities/FortuneSession': { FortuneSession } });
  let sequence = 0;
  const dailyModule = load('services/DailyFortuneSessionService.ts', {
    crypto: require('crypto'), '../entities/FortuneSession': { FortuneSession },
    '../repositories/impl/PrismaFortuneSessionRepository': { PrismaFortuneSessionRepository },
    '../middlewares/errorHandler': { CustomError: class extends Error { constructor(message, statusCode, code) { super(message); this.statusCode = statusCode; this.code = code; } } },
    '../types/fortune': types,
  });
  const { CreateFortuneSessionUseCase } = load('usecases/CreateFortuneSessionUseCase.ts', {
    '../services/DailyFortuneSessionService': dailyModule,
    '../repositories/impl/PrismaFortuneSessionRepository': { PrismaFortuneSessionRepository },
    '../utils/idGenerator': { IdGenerator: { generateFortuneSessionId: () => `s${++sequence}` } },
    '../entities/FortuneSession': { FortuneSession }, '../types/fortune': types,
    '../middlewares/errorHandler': { CustomError: Error }, '../utils/adminPaymentBypass': { isAdminRole: role => role === 'ADMIN', getAdminPaymentBypassUntil: () => new Date(Date.now() + 86400000) },
  });
  const service = new PaymentService();
  const generate = jest.fn(async () => ({ documentId: null }));
  const useCase = new CreateFortuneSessionUseCase({}, {}, db, {}, service, { execute: generate });
  const request = { userId: 'u1', category: 'SAJU', formType: 'TRADITIONAL', mode: 'DOCUMENT', userInput: 'synthetic', paymentId: 'p1' };
  const { RegenerateDocumentUseCase } = load('usecases/RegenerateDocumentUseCase.ts', {
    '../types/fortune': types, '../middlewares/errorHandler': { CustomError: Error },
  });
  const regenerate = new RegenerateDocumentUseCase(db, { execute: generate }, { sign: () => 'token' });
  return { db, order, payment, evidence, service, extend, getPayment, useCase, request, sessions, details, generate, regenerate, dailyModule, repository: new PrismaFortuneSessionRepository(db) };
}

describe('provider payment validation', () => {
  test('valid SDK response confirms order and grants once across concurrent polling/webhook', async () => {
    const f = fixture();
    const results = await Promise.all([
      f.service.verifyAndUpdatePaymentStatus('p1', 'FORTUNE1'),
      f.service.confirmPaymentByWebhook({ orderId: 'o1', paymentId: 'FORTUNE1', amount: 9900, status: 'PAID' }),
      f.service.verifyAndUpdatePaymentStatus('p1'),
    ]);
    expect(results.every(r => r.success)).toBe(true);
    expect(f.payment.impUid).toBe('FORTUNE1'); expect(f.order.status).toBe('PAID');
    expect(f.extend).toHaveBeenCalledTimes(1);
    expect(f.db.$queryRaw).toHaveBeenCalled();
  });
  test.each([
    ['amount', f => f.evidence.amount.total = 1],
    ['currency', f => f.evidence.currency = 'USD'],
    ['provider identity', f => f.evidence.id = 'other'],
    ['order identity', f => f.evidence.customData = JSON.stringify({ orderId: 'other', paymentId: 'p1' })],
    ['local payment identity', f => f.evidence.customData = JSON.stringify({ orderId: 'o1', paymentId: 'other' })],
    ['missing customData', f => delete f.evidence.customData],
    ['malformed customData', f => f.evidence.customData = '{'],
    ['test channel in production', f => f.evidence.channel.type = 'TEST'],
    ['local order amount', f => f.order.amount = 100],
  ])('rejects %s without writes', async (_, mutate) => {
    const f = fixture(); mutate(f);
    expect((await f.service.verifyAndUpdatePaymentStatus('p1', 'FORTUNE1')).success).toBe(false);
    expect(f.db.payment.update).not.toHaveBeenCalled(); expect(f.extend).not.toHaveBeenCalled();
  });
  test('rejects a supplied external ID belonging to another order before fetching', async () => {
    const f = fixture(); expect((await f.service.verifyAndUpdatePaymentStatus('p1', 'other')).success).toBe(false);
    expect(f.getPayment).not.toHaveBeenCalled();
  });
  test('impUid unique/write failure cannot complete or grant', async () => {
    const f = fixture(); f.db.payment.update.mockRejectedValue(Error('unique constraint'));
    expect((await f.service.verifyAndUpdatePaymentStatus('p1')).success).toBe(false);
    expect(f.payment.status).toBe('PENDING'); expect(f.order.status).toBe('PENDING'); expect(f.extend).not.toHaveBeenCalled();
  });
  test('webhook cannot claim paid when provider lookup fails or says pending', async () => {
    const f = fixture(); const params = { orderId: 'o1', paymentId: 'FORTUNE1', amount: 9900, status: 'PAID' };
    f.getPayment.mockRejectedValueOnce(Error('offline'));
    expect((await f.service.confirmPaymentByWebhook(params)).success).toBe(false);
    f.evidence.status = 'READY';
    expect((await f.service.confirmPaymentByWebhook(params)).success).toBe(false);
    expect(f.extend).not.toHaveBeenCalled();
  });
  test('provider failure marks failed and does not grant', async () => {
    const f = fixture(); f.evidence.status = 'FAILED';
    expect(await f.service.verifyAndUpdatePaymentStatus('p1')).toEqual({ success: false, status: 'FAILED' });
    expect(f.order.status).toBe('CANCELLED'); expect(f.extend).not.toHaveBeenCalled();
  });
  test('concurrent free confirmation grants once', async () => {
    const f = fixture(); f.order.amount = f.payment.amount = 0;
    await Promise.all([f.service.completeFreePayment('p1'), f.service.completeFreePayment('p1')]);
    expect(f.extend).toHaveBeenCalledTimes(1);
  });
});
describe('document purchase reservation', () => {
  function paid() { const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID'; return f; }
  test.each([
    ['chat purchase', f => f.order.metadata.productType = 'CHAT_SESSION'],
    ['different category', f => f.request.category = 'LOVE'],
    ['different buyer', f => f.request.userId = 'u2'],
  ])('rejects %s', async (_, mutate) => {
    const f = paid(); mutate(f); await expect(f.useCase.execute(f.request)).rejects.toThrow();
    expect(f.sessions).toHaveLength(0); expect(f.generate).not.toHaveBeenCalled();
  });
  test('hand reports require observations before first reservation without losing a completed payment', async () => {
    const f = paid();
    f.order.metadata.category = f.request.category = 'HAND';
    for (const userInput of ['손금 관찰:   ', '재물운 궁금', '손금 관찰: 감정선이 궁금해요', '감정선 길이가 궁금해요', '사업 시작하면 성공할지 손금을 봐주세요 선생님']) {
      await expect(f.useCase.execute({ ...f.request, userInput })).rejects.toThrow(/손바닥/);
    }
    expect(f.details).toHaveLength(0);
    expect(f.generate).not.toHaveBeenCalled();
    const session = await f.useCase.execute({ ...f.request, userInput: '손금 관찰: 감정선이 길고 위로 휘어져요.\n기타 정보' });
    expect((await f.useCase.execute(f.request)).id).toBe(session.id);
    expect(f.details).toHaveLength(1);
    expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('concurrent requests and retries return same session, one AI call', async () => {
    const f = paid(); const results = await Promise.all([f.useCase.execute(f.request), f.useCase.execute(f.request)]);
    expect(results[0].id).toBe(results[1].id); expect(f.sessions).toHaveLength(1); expect(f.details).toHaveLength(1);
    expect(f.generate).toHaveBeenCalledTimes(1);
    for (const generationStatus of ['COMPLETED', 'FAILED', 'PENDING']) {
      f.details[0].result = { generationStatus };
      expect((await f.useCase.execute(f.request)).id).toBe(results[0].id);
    }
    expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('link persistence failure rolls back session and does not launch AI', async () => {
    const f = paid(); f.db.order.update.mockRejectedValue(Error('write failed'));
    await expect(f.useCase.execute(f.request)).rejects.toThrow();
    expect(f.sessions).toHaveLength(0); expect(f.details).toHaveLength(0); expect(f.generate).not.toHaveBeenCalled();
  });
  test('legacy used payment with missing session fails closed', async () => {
    const f = paid(); f.order.metadata.documentId = 'legacy-document';
    await expect(f.useCase.execute(f.request)).rejects.toThrow(); expect(f.generate).not.toHaveBeenCalled();
  });
});

describe('explicit document recovery', () => {
  function failed() {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID';
    f.sessions.push({ id: 's1', userId: 'u1', category: 'SAJU', mode: 'DOCUMENT', userInput: 'synthetic' });
    f.details.push({ id: 'd1', paymentId: 'p1', sessionId: 's1', result: { generationStatus: 'FAILED' } });
    f.db.documentResult.findUnique.mockResolvedValue({ id: 'doc1', userId: 'u1', category: 'SAJU', title: 'report', content: '{"summary":"summary"}' });
    f.generate.mockResolvedValue({ documentId: 'doc1' });
    return f;
  }
  test('failed generation recovers once, concurrent and later retries cannot create another report', async () => {
    const f = failed();
    const results = await Promise.allSettled([f.regenerate.execute('u1', 's1'), f.regenerate.execute('u1', 's1')]);
    expect(results.some(r => r.status === 'fulfilled')).toBe(true);
    expect(f.generate).toHaveBeenCalledTimes(1);
    expect((await f.regenerate.execute('u1', 's1')).documentId).toBe('doc1');
    expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('pending first generation cannot be stolen by explicit regeneration', async () => {
    const f = failed(); f.details[0].result.generationStatus = 'PENDING';
    await expect(f.regenerate.execute('u1', 's1')).rejects.toThrow(); expect(f.generate).not.toHaveBeenCalled();
  });
  test('chat purchase cannot use regeneration', async () => {
    const f = failed(); f.order.metadata.productType = 'CHAT_SESSION';
    await expect(f.regenerate.execute('u1', 's1')).rejects.toThrow(); expect(f.generate).not.toHaveBeenCalled();
  });
  test('provider failure releases claim for an explicit later retry', async () => {
    const f = failed(); f.generate.mockRejectedValueOnce(Error('AI unavailable'));
    await expect(f.regenerate.execute('u1', 's1')).rejects.toThrow();
    expect(f.details[0].result.generationStatus).toBe('FAILED');
    expect((await f.regenerate.execute('u1', 's1')).documentId).toBe('doc1');
  });
  test('saved document link failure stays pending to prevent duplicate paid generation', async () => {
    const f = failed(); f.db.order.update.mockRejectedValue(Error('storage unavailable'));
    await expect(f.regenerate.execute('u1', 's1')).rejects.toThrow();
    expect(f.details[0].result.generationStatus).toBe('PENDING');
    await expect(f.regenerate.execute('u1', 's1')).rejects.toThrow(); expect(f.generate).toHaveBeenCalledTimes(1);
  });
});

describe('document controller boundaries', () => {
  function controllerFixture() {
    const f = fixture();
    f.sessions.push({ id: 's1', userId: 'u1', category: 'SAJU', mode: 'DOCUMENT', userInput: 'synthetic', createdAt: new Date(Date.now() - 600000), remainingTime: 0 });
    f.details.push({ id: 'd1', paymentId: 'p1', sessionId: 's1', result: { generationStatus: 'PENDING' } });
    f.db.conversationLog = { findMany: async () => [] };
    f.db.order.findFirst = async () => f.order;
    f.db.documentResult.findFirst = async () => null;
    const { FortuneController } = load('controllers/FortuneController.ts', {
      '../middlewares/errorHandler': { asyncHandler: fn => fn, CustomError: class extends Error { constructor(message, status, code) { super(message); this.status = this.statusCode = status; this.code = code; } } },
      '../services/DailyFortuneSessionService': f.dailyModule,
      '../types/fortune': { SessionMode: { DOCUMENT: 'DOCUMENT' }, FortuneCategory: {}, FormType: {} },
      '../data/fortuneProducts': {}, '../utils/idGenerator': {}, '../utils/adminPaymentBypass': { isAdminRole: role => role === 'ADMIN', getAdminPaymentBypassUntil: () => new Date(Date.now() + 86400000) },
      '@prisma/client': { PrismaClient: class { constructor() { return f.db; } } },
    });
    const controller = new FortuneController();
    controller.documentUseCase = { execute: f.generate };
    controller.resultTokenService = { verify: () => ({ sessionId: 's1', userId: 'u1', category: 'SAJU', formType: 'TRADITIONAL' }) };
    const response = { status: jest.fn(function() { return this; }), json: jest.fn() };
    return { ...f, controller, response };
  }
  test('legacy direct document API cannot grant paid content without payment identity', async () => {
    const f = controllerFixture();
    await expect(f.controller.createDocument({ user: { sub: 'u1' }, body: { category: 'SAJU', userInput: 'synthetic' } }, f.response)).rejects.toMatchObject({ status: 403 });
    expect(f.generate).not.toHaveBeenCalled();
  });
  test('old pending result GET remains read-only and reports pending', async () => {
    const f = controllerFixture();
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: expect.objectContaining({ pending: true, documentStatus: 'PENDING' }) }));
    expect(f.generate).not.toHaveBeenCalled();
  });
  test('old failed result GET reports failure without generating', async () => {
    const f = controllerFixture(); f.details[0].result = { generationStatus: 'FAILED', errorCode: 'AI_GENERATION_FAILED' };
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, error: 'AI_GENERATION_FAILED' }));
    expect(f.generate).not.toHaveBeenCalled();
  });
  test('paid pending never borrows a nearby document from another order', async () => {
    const f = controllerFixture(); f.db.documentResult.findFirst = jest.fn(async () => ({ id: 'wrong', content: 'wrong' }));
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ document: null, pending: true }) }));
    expect(f.db.documentResult.findFirst).not.toHaveBeenCalled();
  });
  test('admin document uses its explicit saved link even after slow generation', async () => {
    const f = controllerFixture(); f.db.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    f.sessions[0].userData = { adminDocumentId: 'admin-doc' };
    f.db.documentResult.findUnique.mockResolvedValue({ id: 'admin-doc', userId: 'u1', category: 'SAJU', content: '{"title":"admin"}' });
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ document: expect.objectContaining({ id: 'admin-doc' }), documentStatus: 'COMPLETED' }) }));
  });
  test('daily result reads only its server link and does not count as paid', async () => {
    const f = controllerFixture(), date = f.dailyModule.kstDate();
    const id = f.dailyModule.dailySessionId('u1', date);
    Object.assign(f.sessions[0], { id, category: 'DAILY', formType: 'DAILY', userData: { dailyGrant: { targetDate: date, startedAt: new Date().toISOString(), status: 'COMPLETED', documentId: 'daily-doc' } } });
    f.controller.resultTokenService.verify = () => ({ sessionId: id, userId: 'u1', category: 'DAILY', formType: 'DAILY' });
    f.db.documentResult.findUnique.mockResolvedValue({ id: 'daily-doc', userId: 'u1', category: 'DAILY', content: '{"title":"daily"}' });
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sessionMeta: expect.objectContaining({ isPaid: false }), document: expect.objectContaining({ id: 'daily-doc' }) }) }));
    expect(f.generate).not.toHaveBeenCalled(); expect(f.db.paymentDetail.findFirst).not.toHaveBeenCalled();
    f.controller.resultTokenService.verify = () => ({ sessionId: id, userId: 'other', category: 'DAILY', formType: 'DAILY' });
    f.response.json.mockClear();
    await f.controller.getResultByToken({ params: { token: 'synthetic' } }, f.response);
    expect(f.response.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'SESSION_ACCESS_DENIED' }));
  });

});

describe('free daily reservation and output', () => {
  const birth = { name: '테스트', birthDate: '1990-01-01', birthTime: 'unknown', gender: 'male', birthDateType: 'solar' };
  const dailyRequest = { userId: 'u1', category: 'DAILY', formType: 'DAILY', mode: 'DOCUMENT', userInput: 'ignored client input', userData: birth };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  test('KST date changes exactly at 15:00 UTC', () => {
    const { kstDate } = fixture().dailyModule;
    expect(kstDate(new Date('2026-10-30T14:59:59Z'))).toBe('2026-10-30');
    expect(kstDate(new Date('2026-10-30T15:00:00Z'))).toBe('2026-10-31');
  });
  test('concurrent daily requests reserve once, fix first input and never grant chat time', async () => {
    const f = fixture(); let resolve;
    f.generate.mockImplementation(() => new Promise(r => { resolve = r; }));
    const results = await Promise.all([f.useCase.execute(dailyRequest), f.useCase.execute({ ...dailyRequest, userData: { ...birth, birthDate: '2000-01-01' } })]);
    expect(results[0].id).toBe(results[1].id); expect(f.sessions).toHaveLength(1); expect(f.generate).toHaveBeenCalledTimes(1);
    expect(f.sessions[0].userData.birthDate).toBe('1990-01-01');
    expect(f.sessions[0].userInput).not.toContain('ignored client input');
    expect(f.extend).not.toHaveBeenCalled(); expect(f.db.payment.update).not.toHaveBeenCalled();
    const date = f.dailyModule.kstDate();
    expect(f.generate.mock.calls[0][3].dailyTargetDate).toBe(date);
    resolve({ documentId: 'daily-doc' }); await flush();
    expect(f.sessions[0].userData.dailyGrant).toEqual(expect.objectContaining({ status: 'COMPLETED', documentId: 'daily-doc', targetDate: date }));
    expect((await f.useCase.execute(dailyRequest)).id).toBe(results[0].id); expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('client date/result/entitlement metadata is discarded', async () => {
    const f = fixture(); f.generate.mockImplementation(() => new Promise(() => {}));
    await f.useCase.execute({ ...dailyRequest, userData: { ...birth, dailyTargetDate: '1900-01-01', dailyGrant: { status: 'COMPLETED' }, documentId: 'other', adminDocumentId: 'other', chatEntitlementExpiresAt: '2099-01-01' } });
    expect(Object.keys(f.sessions[0].userData).sort()).toEqual([...Object.keys(birth), 'dailyGrant'].sort());
    expect(f.sessions[0].userData.dailyGrant.targetDate).toBe(f.dailyModule.kstDate());
    expect(f.sessions[0].userData.dailyGrant.status).toBe('PENDING');
  });
  test.each([{ paymentId: 'p1' }, { portOnePaymentId: 'FORTUNE1' }, { useFreeHongsi: true }, { formType: 'TRADITIONAL' }])('mixed free/paid request is rejected %p', async patch => {
    const f = fixture(); await expect(f.useCase.execute({ ...dailyRequest, ...patch })).rejects.toThrow();
    expect(f.generate).not.toHaveBeenCalled(); expect(f.sessions).toHaveLength(0);
  });
  test('invalid birth date cannot reserve the day', async () => {
    const f = fixture(); await expect(f.useCase.execute({ ...dailyRequest, userData: { ...birth, birthDate: '2000-02-30' } })).rejects.toThrow();
    expect(f.sessions).toHaveLength(0); expect(f.generate).not.toHaveBeenCalled();
  });
  test('different users get separate reservations', async () => {
    const f = fixture(); f.generate.mockImplementation(() => new Promise(() => {}));
    const a = await f.useCase.execute(dailyRequest);
    const b = await f.useCase.execute({ ...dailyRequest, userId: 'u2' });
    expect(a.id).not.toBe(b.id); expect(f.generate).toHaveBeenCalledTimes(2);
  });
  test('failed daily generation is not retried that day', async () => {
    const f = fixture(); f.generate.mockRejectedValue(Error('AI unavailable'));
    await f.useCase.execute(dailyRequest); await flush();
    await expect(f.useCase.execute(dailyRequest)).rejects.toMatchObject({ code: 'DAILY_GENERATION_FAILED', statusCode: 503 });
    expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('saved result link failure stays pending and later surfaces support error', async () => {
    const f = fixture(); f.generate.mockResolvedValue({ documentId: 'saved' }); f.db.fortuneSession.update.mockRejectedValue(Error('offline'));
    await f.useCase.execute(dailyRequest); await flush();
    expect(f.sessions[0].userData.dailyGrant.status).toBe('PENDING');
    f.sessions[0].userData.dailyGrant.startedAt = new Date(Date.now() - 301000).toISOString();
    await expect(f.useCase.execute(dailyRequest)).rejects.toMatchObject({ code: 'DAILY_GENERATION_STALLED', statusCode: 503 });
    expect(f.generate).toHaveBeenCalledTimes(1);
  });
  test('daily prompt and output fixtures require five fields, lucky guide and server date', () => {
    const { validateDailyDocument } = load('utils/dailyDocumentValidation.ts', {});
    const { DAILYDocumentPrompt } = load('prompts/document/daily.prompt.ts', {});
    const headings = ['전체운', '애정운', '금전운', '건강운', '학업/업무운', '행운 아이템', '행운 색', '행운 번호'];
    const valid = { title: 'title', date: '2026-10-31', summary: 'summary', content: headings.map(h => `## ${h}\n구체적인 설명`).join('\n'), advice: ['휴식'], warnings: ['과로 주의'], chatPrompt: '질문' };
    expect(validateDailyDocument(valid, '2026-10-31').title).toBe('2026-10-31 오늘의 운세');
    for (const heading of headings) {
      expect(DAILYDocumentPrompt).toContain(heading);
      expect(() => validateDailyDocument({ ...valid, content: valid.content.replace(heading, '') }, '2026-10-31')).toThrow();
    }
    expect(() => validateDailyDocument({ ...valid, date: '2026-11-01' }, '2026-10-31')).toThrow();
    expect(() => validateDailyDocument({ ...valid, content: valid.content + ' 2026-11-01' }, '2026-10-31')).toThrow();
    expect(DAILYDocumentPrompt).toContain('{dailyTargetDate}');
  });
});

describe('active chat payment verification', () => {
  test('existing active session cannot bypass supplied payment verification', async () => {
    const f = fixture();
    f.useCase.sessionRepository = { findActiveByUserIdAndCategory: jest.fn(async () => ({ id: 'active', isActive: true })) };
    await expect(f.useCase.execute({ ...f.request, mode: 'CHAT', portOnePaymentId: 'other' })).rejects.toThrow();
    expect(f.useCase.sessionRepository.findActiveByUserIdAndCategory).not.toHaveBeenCalled();
  });
  test('verified chat purchase reuses active session after refreshing entitlement', async () => {
    const f = fixture(); f.order.metadata = { productType: 'CHAT_SESSION', chatEntitlementDays: 1 };
    f.extend.mockImplementation(async () => f.db.user.findUnique.mockResolvedValue({ role: 'USER', chatUsableUntil: new Date(Date.now() + 86400000) }));
    f.useCase.sessionRepository = { findActiveByUserIdAndCategory: jest.fn(async () => ({ id: 'active', isActive: true })) };
    expect((await f.useCase.execute({ ...f.request, mode: 'CHAT', portOnePaymentId: 'FORTUNE1' })).id).toBe('active');
    expect((await f.useCase.execute({ ...f.request, mode: 'CHAT', portOnePaymentId: 'FORTUNE1' })).id).toBe('active');
    expect(f.extend).toHaveBeenCalledTimes(1);
  });
  test('completed document purchase cannot be used for existing chat session', async () => {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID';
    f.useCase.sessionRepository = { findActiveByUserIdAndCategory: jest.fn(async () => ({ id: 'active', isActive: true })) };
    await expect(f.useCase.execute({ ...f.request, mode: 'CHAT' })).rejects.toThrow();
  });
});

describe('related purchase and daily entry contracts', () => {
  test.each(['PENDING', 'COMPLETED', 'FAILED'])('purchase list/detail regeneration flag matches %s', async generationStatus => {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID'; f.order.metadata.sessionId = 's1';
    f.sessions.push({ id: 's1', userId: 'u1', category: 'SAJU', formType: 'TRADITIONAL', mode: 'DOCUMENT', userInput: 'test' });
    f.details.push({ id: 'd1', paymentId: 'p1', sessionId: 's1', result: { generationStatus } });
    f.db.paymentDetail.findMany = async () => f.details;
    f.db.order.count = async () => 1;
    f.db.order.findMany = async () => [{ ...f.order, payment: f.payment }];
    f.db.order.findFirst = async () => ({ ...f.order, payment: f.payment });
    const history = load('usecases/GetFortunePaymentsUseCase.ts', {
      '@prisma/client': { PaymentStatus: { FAILED: 'FAILED', CANCELLED: 'CANCELLED', REFUNDED: 'REFUNDED', COMPLETED: 'COMPLETED', PENDING: 'PENDING' } },
      '../types/fortune': load('types/fortune.ts', {}),
    });
    const { GetFortunePaymentDetailUseCase } = load('usecases/GetFortunePaymentDetailUseCase.ts', { './GetFortunePaymentsUseCase': history });
    const token = { sign: () => 'token' };
    const list = await new history.GetFortunePaymentsUseCase(f.db, token).execute({ userId: 'u1' });
    const detail = await new GetFortunePaymentDetailUseCase(f.db, token).execute('u1', 'o1');
    expect(list.items[0].result.canRegenerate).toBe(generationStatus === 'FAILED');
    expect(detail.result.canRegenerate).toBe(generationStatus === 'FAILED');
  });
  test('all existing birth time dropdown values remain accepted', () => {
    const f = fixture();
    for (const birthTime of ['unknown', '23-01', '01-03', '03-05', '05-07', '07-09', '09-11', '11-13', '13-15', '15-17', '17-19', '19-21', '21-23', '12:30']) {
      expect(f.dailyModule.sanitizeDailyBirthData({ birthDate: '1990-01-01', gender: 'male', birthTime }).birthTime).toBe(birthTime);
    }
  });
  test('generic session edit cannot replace server daily grant', async () => {
    const f = fixture(); await expect(f.repository.updateSessionData('daily_reserved', { userData: { dailyGrant: { status: 'COMPLETED' } } })).rejects.toThrow();
    expect(f.db.fortuneSession.update).not.toHaveBeenCalled();
  });
  test('admin document generation persists an exact result link', async () => {
    const f = fixture(); f.db.user.findUnique.mockResolvedValue({ role: 'ADMIN' }); f.generate.mockResolvedValue({ documentId: 'slow-admin-document' });
    f.useCase.sessionRepository = f.repository;
    const session = await f.useCase.execute({ ...f.request, paymentId: undefined });
    expect(f.sessions.find(s => s.id === session.id).userData.adminDocumentId).toBe('slow-admin-document');
  });
});


describe('document chat handoff', () => {
  function bridgeFixture(role = 'USER', expired = false) {
    const f = fixture();
    f.db.user.findUnique.mockResolvedValue({ role, chatUsableUntil: new Date(expired ? 0 : Date.now() + 86400000) });
    f.useCase.productService = { getChatEntitlementProduct: () => ({ finalAmount: 900 }) };
    const original = { id: 'original', userId: 'u1', category: 'SAJU', mode: 'CHAT', formType: 'TRADITIONAL', isActive: true,
      userInput: 'A question', userData: { documentBridge: { sourceDocumentId: 'doc-A' } } };
    const rows = [original];
    const repo = { findActiveByUserIdAndCategory: jest.fn(async () => original),
      create: jest.fn(async session => { rows.push(session); return session; }),
      updateSessionData: jest.fn(async (id, data) => Object.assign(rows.find(row => row.id === id), data)) };
    f.useCase.sessionRepository = repo;
    const document = { id: 'doc-B', userId: 'u1', category: 'SAJU', title: 'Report B', content: JSON.stringify({ summary: 'B' }),
      isExpired: () => false, chatContext: { anchorSummary: 'B' }, chatContextVersion: 1 };
    const documents = { findById: jest.fn(async () => document), updateChatContext: jest.fn() };
    const { StartChatFromDocumentUseCase } = load('usecases/StartChatFromDocumentUseCase.ts', {
      '../types/fortune': load('types/fortune.ts', {}),
      '../middlewares/errorHandler': { CustomError: Error } });
    const start = new StartChatFromDocumentUseCase(documents, repo, f.useCase, { sign: () => 'signed' }, {});
    return { ...f, start, original, repo, documents };
  }
  test('explicit new chat preserves A and creates B without a new charge', async () => {
    const f = bridgeFixture(); const before = JSON.stringify(f.original);
    const result = await f.start.execute({ userId: 'u1', documentId: 'doc-B', forceNewSession: true });
    expect(result.sessionId).not.toBe('original'); expect(result.reusedSession).toBe(false);
    expect(JSON.stringify(f.original)).toBe(before); expect(f.repo.create).toHaveBeenCalledTimes(1);
    expect(f.repo.create.mock.calls[0][0].userData.documentBridge.sourceDocumentId).toBe('doc-B');
    expect(f.extend).not.toHaveBeenCalled(); expect(f.generate).not.toHaveBeenCalled();
  });
  test('continuation preserves existing session identity', async () => {
    const f = bridgeFixture(); const result = await f.start.execute({ userId: 'u1', documentId: 'doc-B' });
    expect(result.sessionId).toBe('original'); expect(result.reusedSession).toBe(true); expect(f.repo.create).not.toHaveBeenCalled();
  });
  test.each([false, true])('expired account cannot attach or create (new=%s)', async forceNewSession => {
    const f = bridgeFixture('USER', true); const before = JSON.stringify(f.original);
    await expect(f.start.execute({ userId: 'u1', documentId: 'doc-B', forceNewSession })).rejects.toThrow('이용 가능 시간이 없습니다');
    expect(JSON.stringify(f.original)).toBe(before); expect(f.repo.create).not.toHaveBeenCalled();
    expect(f.repo.updateSessionData).not.toHaveBeenCalled(); expect(f.documents.updateChatContext).not.toHaveBeenCalled();
  });
  test('admin exception remains', async () => {
    const f = bridgeFixture('ADMIN', true);
    expect((await f.start.execute({ userId: 'u1', documentId: 'doc-B', forceNewSession: true })).sessionId).not.toBe('original');
  });
  test('foreign report is denied before mutation', async () => {
    const f = bridgeFixture();
    await expect(f.start.execute({ userId: 'other', documentId: 'doc-B', forceNewSession: true })).rejects.toThrow('접근할 수 없습니다');
    expect(f.repo.create).not.toHaveBeenCalled(); expect(f.repo.updateSessionData).not.toHaveBeenCalled();
  });
});

describe('checkout close never refunds or revokes paid access', () => {
  function cancellation(f) {
    const statuses = Object.fromEntries(['PENDING', 'COMPLETED', 'CANCELLED', 'USER_CANCELLED', 'FAILED', 'REFUNDED', 'PAID'].map(s => [s, s]));
    const { CancelFortunePaymentUseCase } = load('usecases/CancelFortunePaymentUseCase.ts', {
      '@prisma/client': { PaymentStatus: statuses, OrderStatus: statuses },
    });
    return () => new CancelFortunePaymentUseCase(f.db).execute({ paymentId: 'p1', userId: 'u1' });
  }
  test.each(['COMPLETED', 'FAILED', 'REFUNDED', 'CANCELLED', 'USER_CANCELLED'])('preserves %s without writes', async status => {
    const f = fixture(); f.payment.status = status; f.order.status = 'PAID';
    const result = await cancellation(f)();
    expect(result.success).toBe(false); expect(f.payment.status).toBe(status); expect(f.order.status).toBe('PAID');
    expect(f.db.payment.update).not.toHaveBeenCalled(); expect(f.db.order.update).not.toHaveBeenCalled();
    expect(f.db.$queryRaw).toHaveBeenCalled(); expect(f.extend).not.toHaveBeenCalled();
  });
  test('records pending checkout closure, without touching sessions or granting rights', async () => {
    const f = fixture(); f.sessions.push({ id: 'original', isActive: true });
    expect((await cancellation(f)()).success).toBe(true);
    expect(f.payment.status).toBe('USER_CANCELLED'); expect(f.order.status).toBe('USER_CANCELLED');
    expect(f.sessions[0].isActive).toBe(true); expect(f.extend).not.toHaveBeenCalled();
  });
  test.each(['missing', 'foreign', 'paid-order'])('does not mutate %s payment', async kind => {
    const f = fixture();
    if (kind === 'missing') f.db.payment.findUnique.mockResolvedValue(null);
    if (kind === 'foreign') f.order.userId = 'other';
    if (kind === 'paid-order') f.order.status = 'PAID';
    expect((await cancellation(f)()).success).toBe(false);
    expect(f.db.payment.update).not.toHaveBeenCalled(); expect(f.db.order.update).not.toHaveBeenCalled();
  });
  test.each(['cancel-first', 'confirm-first'])('late PAID reconciles once (%s)', async order => {
    const f = fixture(); f.order.metadata = { productType: 'CHAT_SESSION', chatEntitlementDays: 1 };
    const cancel = cancellation(f);
    if (order === 'cancel-first') {
      await cancel(); await f.service.verifyAndUpdatePaymentStatus('p1', 'FORTUNE1');
    } else {
      await f.service.verifyAndUpdatePaymentStatus('p1', 'FORTUNE1'); await cancel();
    }
    await f.service.verifyAndUpdatePaymentStatus('p1', 'FORTUNE1'); await cancel();
    expect(f.payment.status).toBe('COMPLETED'); expect(f.order.status).toBe('PAID'); expect(f.extend).toHaveBeenCalledTimes(1);
  });
  test('confirmation committed before cancellation lock is read as completed', async () => {
    const f = fixture(); const transaction = f.db.$transaction;
    f.db.$transaction = async fn => { f.payment.status = 'COMPLETED'; f.order.status = 'PAID'; return transaction(fn); };
    expect((await cancellation(f)()).success).toBe(false);
    expect(f.payment.status).toBe('COMPLETED'); expect(f.db.payment.update).not.toHaveBeenCalled();
  });
});

describe('strict delayed checkout reconciliation', () => {
  const statuses = Object.fromEntries(['PENDING', 'COMPLETED', 'CANCELLED', 'USER_CANCELLED', 'FAILED', 'REFUNDED', 'PAID'].map(s => [s, s]));
  function cancel(f, userId = 'u1') {
    const { CancelFortunePaymentUseCase } = load('usecases/CancelFortunePaymentUseCase.ts', { '@prisma/client': { PaymentStatus: statuses, OrderStatus: statuses } });
    return new CancelFortunePaymentUseCase(f.db).execute({ paymentId: 'p1', userId });
  }
  test.each([
    ['legacy CANCELLED', f => { f.payment.status = 'CANCELLED'; f.order.status = 'CANCELLED'; }],
    ['FAILED', f => { f.payment.status = 'FAILED'; f.order.status = 'CANCELLED'; }],
    ['REFUNDED', f => { f.payment.status = 'REFUNDED'; f.order.status = 'REFUNDED'; }],
    ['unmarked USER_CANCELLED', f => { f.payment.status = f.order.status = 'USER_CANCELLED'; }],
    ['string marker', f => { f.payment.status = f.order.status = 'USER_CANCELLED'; f.order.metadata.checkoutClosedBeforeConfirmation = 'true'; }],
    ['false marker', f => { f.payment.status = f.order.status = 'USER_CANCELLED'; f.order.metadata.checkoutClosedBeforeConfirmation = false; }],
    ['mismatched order', f => { f.order.status = 'USER_CANCELLED'; f.order.metadata.checkoutClosedBeforeConfirmation = true; }],
    ['marked UC with pending order', f => { f.payment.status = 'USER_CANCELLED'; f.order.metadata.checkoutClosedBeforeConfirmation = true; }],
    ['pending with paidAt', f => { f.payment.paidAt = new Date(); }],
    ['marked UC with paidAt', f => { f.payment.status = f.order.status = 'USER_CANCELLED'; f.order.metadata.checkoutClosedBeforeConfirmation = true; f.payment.paidAt = new Date(); }],
  ])('never queries PG or mutates %s', async (_, mutate) => {
    const f = fixture(); mutate(f); const snapshot = JSON.stringify({ status: f.payment.status, order: f.order });
    expect(recovery.canRecheckPayment(f.payment)).toBe(false);
    expect((await f.service.verifyAndUpdatePaymentStatus('p1')).success).toBe(false);
    expect(f.getPayment).not.toHaveBeenCalled(); expect(f.db.payment.update).not.toHaveBeenCalled(); expect(f.extend).not.toHaveBeenCalled();
    expect(JSON.stringify({ status: f.payment.status, order: f.order })).toBe(snapshot);
  });
  test('checkout closure merges marker atomically without erasing product identity', async () => {
    const f = fixture(); f.order.metadata.extra = { retained: true };
    expect((await cancel(f)).success).toBe(true);
    expect(f.order.metadata).toEqual({ productType: 'DOCUMENT_REPORT', category: 'SAJU', extra: { retained: true }, checkoutClosedBeforeConfirmation: true });
    expect(recovery.canRecheckPayment(f.payment)).toBe(true);
    await Promise.all([f.service.verifyAndUpdatePaymentStatus('p1'), f.service.verifyAndUpdatePaymentStatus('p1')]);
    expect(f.payment.status).toBe('COMPLETED'); expect(f.extend).toHaveBeenCalledTimes(1); expect(f.generate).not.toHaveBeenCalled(); expect(f.sessions).toHaveLength(0);
  });
  test('cancel does not retrofit markers or touch already-paid pending data', async () => {
    for (const kind of ['legacy', 'paidAt']) {
      const f = fixture(); if (kind === 'legacy') f.payment.status = f.order.status = 'USER_CANCELLED'; else f.payment.paidAt = new Date();
      expect((await cancel(f)).success).toBe(false); expect(f.order.metadata.checkoutClosedBeforeConfirmation).toBeUndefined();
      expect(f.db.order.update).not.toHaveBeenCalled(); expect(f.db.payment.update).not.toHaveBeenCalled();
    }
  });
  test('marker and statuses roll back together when order update fails', async () => {
    const f = fixture(); f.db.order.update.mockRejectedValue(Error('storage unavailable'));
    expect((await cancel(f)).success).toBe(false); expect(f.payment.status).toBe('PENDING'); expect(f.order.status).toBe('PENDING'); expect(f.order.metadata.checkoutClosedBeforeConfirmation).toBeUndefined();
  });
  test.each(['refunded', 'paidAt', 'order-mismatch', 'marker-removed', 'amount-changed'])('rechecks eligibility and identity after row lock: %s', async kind => {
    const f = fixture(); await cancel(f); f.db.payment.update.mockClear(); f.db.order.update.mockClear();
    f.getPayment.mockImplementation(async () => {
      if (kind === 'refunded') f.payment.status = 'REFUNDED';
      if (kind === 'paidAt') f.payment.paidAt = new Date();
      if (kind === 'order-mismatch') f.order.status = 'PAID';
      if (kind === 'marker-removed') delete f.order.metadata.checkoutClosedBeforeConfirmation;
      if (kind === 'amount-changed') f.order.amount = 1;
      return f.evidence;
    });
    expect((await f.service.verifyAndUpdatePaymentStatus('p1')).success).toBe(false);
    expect(f.db.payment.update).not.toHaveBeenCalled(); expect(f.db.order.update).not.toHaveBeenCalled(); expect(f.extend).not.toHaveBeenCalled();
  });
  test('cancel during provider lookup then confirmation uses marked same order and grants once', async () => {
    const f = fixture(); f.getPayment.mockImplementation(async () => { await cancel(f); return f.evidence; });
    await f.service.verifyAndUpdatePaymentStatus('p1');
    expect(f.payment.status).toBe('COMPLETED'); expect(f.order.status).toBe('PAID'); expect(f.extend).toHaveBeenCalledTimes(1);
  });
  test('completed remains idempotent without PG, AI or additional entitlement writes', async () => {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID'; f.payment.paidAt = new Date();
    expect((await f.service.verifyAndUpdatePaymentStatus('p1')).success).toBe(true);
    expect(f.getPayment).not.toHaveBeenCalled(); expect(f.extend).not.toHaveBeenCalled(); expect(f.generate).not.toHaveBeenCalled();
  });
  async function history(f) {
    f.db.paymentDetail.findMany = async () => f.details;
    f.db.order.count = jest.fn(async () => 1);
    f.db.order.findMany = jest.fn(async () => [{ ...f.order, payment: f.payment }]);
    f.db.order.findFirst = async () => ({ ...f.order, payment: f.payment });
    const listModule = load('usecases/GetFortunePaymentsUseCase.ts', { '@prisma/client': { PaymentStatus: statuses }, '../types/fortune': load('types/fortune.ts', {}) });
    const detailModule = load('usecases/GetFortunePaymentDetailUseCase.ts', { './GetFortunePaymentsUseCase': listModule });
    const tokens = { sign: () => 'synthetic' };
    return { list: await new listModule.GetFortunePaymentsUseCase(f.db, tokens).execute({ userId: 'u1' }), detail: await new detailModule.GetFortunePaymentDetailUseCase(f.db, tokens).execute('u1','o1') };
  }
  test.each(['PENDING', 'USER_CANCELLED'])('default list/count expose %s and exact same eligibility as detail', async status => {
    const f = fixture(); if (status === 'USER_CANCELLED') await cancel(f);
    const { list, detail } = await history(f);
    expect(list.total).toBe(list.items.length); expect(f.db.order.findMany.mock.calls[0][0].where).toEqual(f.db.order.count.mock.calls[0][0].where);
    expect(f.db.order.count.mock.calls[0][0].where.status).toBeUndefined();
    for (const item of [list.items[0],detail]) { expect(item.payment.id).toBe('p1'); expect(item.payment.canRecheck).toBe(true); expect(item.result.canStartDocument).toBe(false); }
  });
  test('unused paid document exposes explicit start only, with no AI or session creation', async () => {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID';
    const { list, detail } = await history(f);
    for (const item of [list.items[0], detail]) { expect(item.result.canStartDocument).toBe(true); expect(item.payment.canRecheck).toBe(false); }
    expect(f.generate).not.toHaveBeenCalled(); expect(f.sessions).toHaveLength(0);
  });
  test.each([
    ['missing legacy session', f => f.order.metadata.sessionId = 'missing'],
    ['empty legacy session marker', f => f.order.metadata.sessionId = ''],
    ['missing legacy document', f => f.order.metadata.documentId = 'missing'],
    ['legacy hasDocument', f => f.order.metadata.hasDocument = true],
    ['orphan detail', f => f.details.push({ id: 'old', paymentId: 'p1' })],
    ['chat entitlement', f => f.order.metadata.productType = 'CHAT_SESSION'],
    ['invalid category', f => f.order.metadata.category = 'INVALID'],
    ['not paid order', f => f.order.status = 'PENDING'],
  ])('list/detail first-start fail closed for %s', async (_, mutate) => {
    const f = fixture(); f.payment.status = 'COMPLETED'; f.order.status = 'PAID'; mutate(f);
    const { list, detail } = await history(f); expect(list.items[0].result.canStartDocument).toBe(false); expect(detail.result.canStartDocument).toBe(false); expect(f.generate).not.toHaveBeenCalled();
  });
});

describe('confirmation endpoint delayed recovery boundary', () => {
  function endpoint() {
    const f = fixture();
    const { FortuneController } = load('controllers/FortuneController.ts', {
      '../middlewares/errorHandler': { asyncHandler: fn => fn, CustomError: Error },
      '../services/DailyFortuneSessionService': f.dailyModule,
      '../types/fortune': { SessionMode: { DOCUMENT: 'DOCUMENT' }, FortuneCategory: {}, FormType: {} },
      '../data/fortuneProducts': {}, '../utils/idGenerator': {}, '../utils/adminPaymentBypass': {},
      '@prisma/client': { PrismaClient: class { constructor() { return f.db; } } },
    });
    const controller = new FortuneController();
    const verify = jest.fn((...args) => f.service.verifyAndUpdatePaymentStatus(...args));
    controller.paymentService = { getPaymentById: async () => f.payment, verifyAndUpdatePaymentStatus: verify };
    const response = { status: jest.fn(function() { return this; }), json: jest.fn(), set: jest.fn() };
    return { ...f, controller, response, verify };
  }
  test.each([true,false])('USER_CANCELLED endpoint calls provider only with trusted boolean marker=%s', async marked => {
    const f = endpoint(); f.payment.status = f.order.status = 'USER_CANCELLED';
    if (marked) f.order.metadata.checkoutClosedBeforeConfirmation = true;
    await f.controller.confirmPayment({ user:{sub:'u1'},params:{paymentId:'p1'},body:{} },f.response);
    expect(f.verify).toHaveBeenCalledTimes(marked ? 1 : 0);
    expect(f.payment.status).toBe(marked ? 'COMPLETED' : 'USER_CANCELLED');
    expect(f.generate).not.toHaveBeenCalled();
  });
  test('foreign owner is rejected before eligibility/provider lookup', async () => {
    const f = endpoint();
    await f.controller.confirmPayment({ user:{sub:'other'},params:{paymentId:'p1'},body:{} },f.response);
    expect(f.response.status).toHaveBeenCalledWith(403); expect(f.verify).not.toHaveBeenCalled(); expect(f.getPayment).not.toHaveBeenCalled();
  });
});
