const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { FortuneCategory } = require('../src/types/fortune');
const { ChatFortuneUseCase } = require('../src/usecases/ChatFortuneUseCase');
const { StartChatFromDocumentUseCase } = require('../src/usecases/StartChatFromDocumentUseCase');
const { DocumentChatBridgeBuilder } = require('../src/services/DocumentChatBridgeBuilder');
const { sajuExcerpt } = require('../src/utils/sajuConsultation');
const report = {
  title: '2027년 신년운세', summary: '6월에 거래 조건 점검',
  content: ['[2027년 총평]\n현금 흐름', '[직업운]\n영업 일정', '[금전운]\n매출 대금 회수',
    ...Array.from({ length: 12 }, (_, i) => '[' + (i + 1) + '월]\n' + ('계약 검토 ' + (i + 1) + '번 ').repeat(44))].join('\n\n'),
  warnings: ['약정 검토'], advice: ['우선 입금일을 확인하세요.'], chatPrompt: '판매유도',
};
const content = JSON.stringify(report);
const builder = new DocumentChatBridgeBuilder();

test('1월·11월 구분, 멀리 떨어진 월 비교, 직업·금전 연결 및 후속 조건', () => {
  const result = sajuExcerpt(content, '11월 매출은?');
  assert.match(result, /\[11월\]/);
  assert.match(result, /2027년 총평/);
  assert.match(result, /매출 대금 회수/);
  assert.doesNotMatch(result, /\[1월\]|판매유도/);
  assert.match(sajuExcerpt(content, '채용한다면?', 'Q: 11월에 계약해도 되나요?'), /\[11월\]/);
  assert.match(sajuExcerpt(content, '1월과 12월 비교해 주세요'), /\[1월\][\s\S]*\[12월\]/);
  assert.match(sajuExcerpt(content, '6·7월에 계약한다면?'), /\[6월\][\s\S]*\[7월\]/);
  assert.equal(sajuExcerpt(content, '직업운과 금전운은 어느 달이 좋나요?').match(/\[\d+월\]/g).length, 12);
  assert.equal(sajuExcerpt('기존 평문', '질문'), '기존 평문');
});

test('등록된 카테고리 전체에 고유한 실행 질문과 본문 관련 추천 제공', () => {
  const questions = new Set();
  for (const category of Object.values(FortuneCategory)) {
    const context = builder.build({ category, userInput: '개인질문', document: report });
    const starters = context.topicCards[0].recommendedQuestions;
    assert.doesNotMatch(context.anchorSummary, /개인질문/);
    assert.doesNotMatch(starters.join(' '), /판매유도/);
    assert.match(starters.join(' '), /입금일/);
    questions.add(starters[0]);
    if (['NEW_YEAR', 'TOJEONG'].includes(category)) {
      assert.equal(context.topicCards[12].topic, '12월');
      assert.equal(context.followupMap.at(-1).topic, '12월');
    }
  }
  assert.equal(questions.size, 21);
});

test('신년 상담의 재진입, 질문 변경, 만료 및 응답 중 문서 전환', async t => {
  t.mock.method(console, 'log', () => {});
  let session = { id: 's', category: 'NEW_YEAR', userId: 'u', mode: 'CHAT', isActive: true,
    userData: { documentBridge: { sourceDocumentId: 'a', attachedAt: '2026-01-01' } } };
  const sessions = { findById: async () => session, findActiveByUserIdAndCategory: async () => session,
    updateSessionData: async (_, fields) => session = { ...session, ...fields } };
  const start = new StartChatFromDocumentUseCase({ findById: async id => ({
    id, category: session.category, userId: 'u', isExpired: () => false, title: report.title,
    chatContext: builder.build({ category: session.category, document: report }), content,
  }) }, sessions, { assertChatAccess: async () => {} }, { sign: () => 'mock' }, builder);
  const attach = documentId => start.execute({ userId: 'u', documentId });
  const logs = [{ userInput: '이전문서정보', createdAt: new Date('2025-09-01') }];
  let expired = false, switchDuring = false, call;
  const chat = new ChatFortuneUseCase(sessions,
    { findBySessionId: async () => logs, create: async (log, createdAt) => logs.push({ ...log, createdAt }) },
    { generateChatResponse: async (category, query, history, data) => {
      call = { history, data };
      if (switchDuring) await attach('b');
      return { message: '예시', nextQuestions: [] };
    } },
    { user: { findUnique: async () => ({ role: 'ADMIN' }) },
      documentResult: { findFirst: async ({ where }) => {
        assert.equal(where.id, 'a');
        assert.equal(where.userId, 'u');
        assert.equal(where.category, 'NEW_YEAR');
        assert.ok(where.expiresAt.gt instanceof Date);
        return expired ? null : report;
      } } });
  await attach('a');
  await chat.execute('s', '11월 매출은?', 'u');
  assert.match(call.data.documentBridge.excerpt, /\[11월\]/);
  await attach('a');
  assert.equal(session.userData.documentBridge.attachedAt, '2026-01-01');
  await chat.execute('s', '입금이 더 늦어져요', 'u');
  assert.match(call.history, /11월 매출/);
  assert.match(call.data.documentBridge.excerpt, /\[11월\]/);
  assert.doesNotMatch(call.history, /이전문서정보/);
  expired = true;
  await chat.execute('s', '본문을 다시 알려줘요', 'u');
  assert.ok(!call.history && !call.data.documentBridge.excerpt);
  expired = false;
  switchDuring = true;
  await assert.rejects(chat.execute('s', '계약 검토', 'u'), /문서가 바뀌었습니다/);
  assert.equal(logs.length, 4);
});

test('결과 조회는 연결 이후 상담만 시간순으로 재현하고 만료 문서의 요약은 숨김', async t => {
  t.mock.method(console, 'log', () => {});
  const { FortuneController } = require('../src/controllers/FortuneController');
  const client = require('@prisma/client');
  const saved = Object.getOwnPropertyDescriptor(client, 'PrismaClient');
  t.after(() => Object.defineProperty(client, 'PrismaClient', saved));
  let valid = true;
  const bridge = { sourceDocumentId: 'a', attachedAt: '2026-01-01', anchorSummary: '요약' };
  const db = {
    fortuneSession: { findUnique: async () => ({ userId: 'u', category: 'NEW_YEAR', mode: 'CHAT', userData: { documentBridge: bridge } }) },
    user: { findUnique: async () => ({ role: 'USER' }) },
    documentResult: { findFirst: async ({ where }) => {
      assert.equal(where.id, 'a');
      assert.equal(where.userId, 'u');
      assert.equal(where.category, 'NEW_YEAR');
      assert.ok(where.expiresAt.gt instanceof Date);
      return valid ? { id: 'a' } : null;
    } },
    conversationLog: { findMany: async ({ where, orderBy }) => {
      assert.equal(orderBy.createdAt, 'desc');
      assert.equal(where.createdAt.gte.getTime(), Date.parse(bridge.attachedAt));
      return [{ id: 'new', aiOutput: { message: '끝', nextQuestions: [] } },
        { id: 'old', aiOutput: JSON.stringify({ message: '첫 답변', nextQuestions: ['이전 추천'] }) }];
    } },
  };
  Object.defineProperty(client, 'PrismaClient', { value: class { constructor() { return db; } } });
  const controller = new FortuneController();
  controller.resultTokenService = { verify: () => ({ userId: 'u', sessionId: 's', formType: 'ASK' }) };
  const get = () => new Promise((resolve, reject) => controller.getResultByToken({ params: { token: 'mock' } },
    { status(code) { assert.equal(code, 200); return this; }, json(body) { resolve(body.data); } }, reject));
  const result = await get();
  assert.equal(result.sessionMeta.documentBridge.anchorSummary, '요약');
  assert.deepEqual(result.lastChats.map(row => row.id), ['old', 'new']);
  assert.deepEqual(result.lastChats.at(-1).aiOutput.nextQuestions, []);
  valid = false;
  assert.equal((await get()).sessionMeta.documentBridge, undefined);
});

test('본문 끝의 구체적인 고객 질문은 바로 선택 가능하고 이전 결제 초대는 제외', () => {
  const starters = chatPrompt => builder.build({category:'BUSINESS',userInput:'사업 확장',
    document:{...report,chatPrompt}}).topicCards[0].recommendedQuestions;
  const question = '납품 후 입금이 두 달 늦어진다면 채용을 보류해야 할까요?';
  assert.equal(starters(question)[0],question);
  assert.doesNotMatch(starters('홍시를 사용해 상담을 원하시나요?').join(' '),/홍시/);
});
