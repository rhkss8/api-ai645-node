const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const now = Date.parse('2026-12-11T00:00:00Z');
class Clock extends Date { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
function load(file, imports = {}) {
  const module = { exports: {} };
  const output = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(output, { module, exports: module.exports, Date: Clock, process: { env: { NODE_ENV: 'production' } }, console: { error() {} }, require(name) { if (!(name in imports)) throw new Error(`Unexpected dependency: ${name}`); return imports[name]; } });
  return module.exports;
}
const types = load('src/types/fortune.ts');
const entity = load('src/entities/FortuneSession.ts', { '../types/fortune': types });
const admin = load('src/utils/adminPaymentBypass.ts');
const errors = load('src/middlewares/errorHandler.ts', { '../utils/oauthTokenCrypto': { OauthEncryptionConfigError: class extends Error {} } });
const { GetSessionUseCase } = load('src/usecases/GetSessionUseCase.ts', { '../entities/FortuneSession': entity, '../types/fortune': types, '../utils/adminPaymentBypass': admin, '../middlewares/errorHandler': errors });
function harness({ missing = false, owner = 'owner', mode = types.SessionMode.CHAT, active = true, until = now + 60000, role = 'USER', failure } = {}) {
  const session = new entity.FortuneSession('session', owner, types.FortuneCategory.LOVE, mode, 27, active, new Date(now - 1000), new Date(now + 60000), undefined, 'private input', { private: 'secret' });
  const calls = { users: 0, updates: 0 };
  const repo = { async findById() { if (failure) throw failure; return missing ? null : session; }, async update(value) { calls.updates++; calls.updated = value; } };
  const prisma = { user: { async findUnique() { calls.users++; return { role, chatUsableUntil: until === null ? null : new Date(until) }; } } };
  return { calls, execute: () => new GetSessionUseCase(repo, prisma).execute('session', 'owner') };
}
async function response(h) {
  try { return { status: 200, body: await h.execute() }; } catch (error) {
    const res = { status(status) { this.statusCode = status; return this; }, json(body) { this.body = body; } };
    errors.globalErrorHandler(error, { url: '/session/session', method: 'GET' }, res, () => {});
    return { status: res.statusCode, body: res.body };
  }
}
for (const [name, options, status, code] of [['missing', { missing: true }, 404, 'SESSION_NOT_FOUND'], ['other owner', { owner: 'other' }, 403, 'AUTH_REQUIRED']]) {
  test(`${name}: correct error without user lookup, writes or session payload`, async () => {
    const h = harness(options); const result = await response(h);
    assert.equal(result.status, status); assert.equal(result.body.error, code); assert.equal(result.body.success, false); assert.equal(result.body.data, undefined);
    assert.equal(JSON.stringify(result.body).includes('private'), false); assert.equal(h.calls.users, 0); assert.equal(h.calls.updates, 0);
  });
}
test('valid owner retains remaining time and active state', async () => { const h = harness(); const r = await h.execute(); assert.equal(r.remainingTime, 60); assert.equal(r.isActive, true); assert.equal(h.calls.updates, 0); });
test('valid inactive owner retains existing activation', async () => { const h = harness({ active: false }); const r = await h.execute(); assert.equal(r.remainingTime, 60); assert.equal(r.isActive, true); assert.equal(h.calls.updates, 1); });
test('expired owner stays expired without writes', async () => { const h = harness({ until: now - 1, active: false }); const r = await h.execute(); assert.equal(r.remainingTime, 0); assert.equal(r.isActive, false); assert.equal(h.calls.updates, 0); });
test('ADMIN existing bypass preserved', async () => { const h = harness({ role: 'ADMIN', until: null }); assert.equal((await h.execute()).remainingTime, admin.ADMIN_PAYMENT_BYPASS_REMAINING_SECONDS); });
test('non-chat mode does not lookup user or change time', async () => { const h = harness({ mode: types.SessionMode.DOCUMENT }); assert.equal((await h.execute()).remainingTime, 27); assert.equal(h.calls.users, 0); assert.equal(h.calls.updates, 0); });
test('repository failure remains 500', async () => { const h = harness({ failure: new Error('repository unavailable') }); const r = await response(h); assert.equal(r.status, 500); assert.equal(r.body.error, 'INTERNAL_ERROR'); assert.equal(r.body.data, undefined); assert.equal(h.calls.users, 0); assert.equal(h.calls.updates, 0); });
