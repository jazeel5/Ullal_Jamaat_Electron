const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequestOfflineStore, normalizeCacheRoute, normalizeDecisionRoute, normalizeScope, fingerprint } = require('../server/requestOfflineStore');

const scope = { accountId: 'committee-qa', baseUrl: 'http://127.0.0.1:5003/api' };
const route = '/user/process-update-request/0123456789abcdef01234567';
const request = (extra = {}) => ({ route, body: { approvedFields: { totalYearsOfResidence: true }, clientDecisionId: 'decision-1' }, guard: { expectedStatus: 'Pending', expectedUpdatedAt: '2026-11-17T01:00:00.000Z' }, ...extra });

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ullal-outbox-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return { directory, store: createRequestOfflineStore({ directory, now: () => new Date('2026-11-17T02:00:00Z'), ...options }) };
}

test('cache and outbox survive a process restart with scoped timestamps and cloned values', async t => {
  const { directory, store } = await fixture(t);
  const payload = { success: true, requests: [{ _id: 'request-1', status: 'Pending' }] };
  await store.cacheSet(scope, '/user/update-requests', payload);
  const queued = await store.enqueue(scope, request());
  payload.requests[0].status = 'Approved';
  queued.body.approvedFields.totalYearsOfResidence = false;
  const restarted = createRequestOfflineStore({ directory });
  assert.deepEqual(await restarted.cacheGet(scope, '/user/update-requests'), { route: '/user/update-requests', payload: { success: true, requests: [{ _id: 'request-1', status: 'Pending' }] }, cachedAt: '2026-11-17T02:00:00.000Z' });
  assert.equal((await restarted.list(scope))[0].body.approvedFields.totalYearsOfResidence, true);
  assert.equal((await restarted.list(scope))[0].status, 'queued');
});

test('account and backend isolation prevents cache reads, outbox changes and deletions crossing sessions', async t => {
  const { store } = await fixture(t);
  await store.cacheSet(scope, '/marriage-aid/all-requests', { success: true, requests: [] });
  const entry = await store.enqueue(scope, request());
  for (const other of [{ ...scope, accountId: 'other-admin' }, { ...scope, baseUrl: 'https://another.example/api' }]) {
    assert.equal(await store.cacheGet(other, '/marriage-aid/all-requests'), null);
    assert.deepEqual(await store.list(other), []);
    assert.equal(await store.remove(other, entry.id), false);
    assert.equal(await store.update(other, entry.id, { status: 'failed' }), null);
  }
  assert.equal((await store.list(scope)).length, 1);
});

test('equivalent API URLs and sorted query parameters share the same scope and cache entry', async t => {
  const { store } = await fixture(t);
  const s = { accountId: 'committee-qa', baseUrl: 'http://LOCALHOST:5003/api/' };
  await store.cacheSet(s, '/announcement/get-all?status=active&includeExpired=true', { success: true, notices: [] });
  assert.ok(await store.cacheGet({ ...s, baseUrl: 'http://localhost:5003/api' }, '/announcement/get-all?includeExpired=true&status=active'));
  assert.deepEqual(normalizeScope(s), { accountId: 'committee-qa', baseUrl: 'http://localhost:5003/api' });
});

test('simultaneous identical retries persist one decision and preserve its original client reference', async t => {
  const { directory, store } = await fixture(t);
  const otherInstance = createRequestOfflineStore({ directory });
  const entries = await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 ? store : otherInstance).enqueue(scope, request({ body: { clientDecisionId: `retry-${index}`, approvedFields: { totalYearsOfResidence: true } } }))));
  assert.equal(new Set(entries.map(entry => entry.id)).size, 1);
  assert.equal(entries[0].id, 'retry-0');
  assert.equal((await store.list(scope)).length, 1);
});

test('contradictory queued decisions cannot replace each other or get silently released by a conflict', async t => {
  const { store } = await fixture(t);
  const original = await store.enqueue(scope, request());
  await store.update(scope, original.id, { status: 'conflict', error: 'The server record changed.' });
  await assert.rejects(store.enqueue(scope, request({ body: { clientDecisionId: 'decision-2', approvedFields: { totalYearsOfResidence: false } } })), { code: 'OFFLINE_DECISION_CONFLICT' });
  const same = await store.enqueue(scope, request());
  assert.equal(same.id, original.id);
  assert.equal(same.status, 'conflict');
  assert.equal(await store.remove(scope, original.id), true);
  assert.equal((await store.enqueue(scope, request({ body: { clientDecisionId: 'decision-2', approvedFields: { totalYearsOfResidence: false } } }))).id, 'decision-2');
});

test('delivery state can change without mutating the durable original decision or its stale-data guard', async t => {
  const { store } = await fixture(t);
  const original = await store.enqueue(scope, request());
  const updated = await store.update(scope, original.id, { status: 'failed', error: 'Session expired.', attempts: 2, lastAttemptAt: '2026-11-17T03:00:00Z' });
  assert.equal(updated.attempts, 2);
  assert.equal(updated.lastAttemptAt, '2026-11-17T03:00:00.000Z');
  assert.deepEqual(updated.body, original.body);
  assert.deepEqual(updated.guard, original.guard);
  assert.throws(() => store.update(scope, original.id, { body: {} }), { code: 'OFFLINE_STORE_INPUT' });
  assert.throws(() => store.update(scope, original.id, { status: 'Approved' }), { code: 'OFFLINE_STORE_INPUT' });
  assert.throws(() => store.update(scope, original.id, { attempts: NaN }), { code: 'OFFLINE_STORE_INPUT' });
});

test('cache purge after authorization failure retains pending decisions in their own scope', async t => {
  const { store } = await fixture(t);
  await store.cacheSet(scope, '/user/update-requests', { success: true, requests: [] });
  await store.enqueue(scope, request());
  await store.clearCache(scope);
  assert.equal(await store.cacheGet(scope, '/user/update-requests'), null);
  assert.equal((await store.list(scope)).length, 1);
});

test('route allowlists reject arbitrary writes, traversal, credentials and embedded destinations', async t => {
  const { store } = await fixture(t);
  for (const candidate of ['https://evil.example/user/update-requests', '//evil.example/user/update-requests', '/user/../user/update-requests', '/user/%2e%2e/update-requests', '/user/update-requests#fragment', '/ledger/pay', '/member/login']) {
    assert.throws(() => normalizeCacheRoute(candidate), { code: 'OFFLINE_ROUTE_UNSUPPORTED' });
  }
  for (const candidate of ['/announcement/add', '/announcement/delete/id', '/user/insert', `${route}?force=true`]) assert.throws(() => normalizeDecisionRoute(candidate), { code: 'OFFLINE_ROUTE_UNSUPPORTED' });
  assert.throws(() => store.enqueue(scope, request({ method: 'DELETE' })), { code: 'OFFLINE_ROUTE_UNSUPPORTED' });
  assert.throws(() => normalizeCacheRoute('/user/update-requests?token=secret'), { code: 'OFFLINE_STORE_SECRET' });
  assert.throws(() => normalizeScope({ ...scope, baseUrl: 'https://name:secret@example.com/api' }), { code: 'OFFLINE_STORE_SCOPE' });
  assert.throws(() => normalizeScope({ ...scope, accountId: '../admin' }), { code: 'OFFLINE_STORE_SCOPE' });
});

test('tokens and passwords cannot be persisted in queue bodies, guards or cache payloads', async t => {
  const { directory, store } = await fixture(t);
  for (const body of [{ token: 'private-token' }, { approvedFields: { password: true } }, { deep: [{ Authorization: 'Bearer secret' }] }]) assert.throws(() => store.enqueue(scope, request({ body })), { code: 'OFFLINE_STORE_SECRET' });
  assert.throws(() => store.enqueue(scope, request({ guard: { authToken: 'secret' } })), { code: 'OFFLINE_STORE_SECRET' });
  assert.throws(() => store.cacheSet(scope, '/member/profile', { success: true, profile: { passwordHash: 'secret' } }), { code: 'OFFLINE_STORE_SECRET' });
  assert.deepEqual(await fs.readdir(directory), []);
});

test('corrupt persisted records fail closed without deleting or overwriting a pending decision', async t => {
  const { directory, store } = await fixture(t);
  await store.enqueue(scope, request());
  const [filename] = await fs.readdir(directory);
  const file = path.join(directory, filename), content = '{invalid-json';
  await fs.writeFile(file, content);
  await assert.rejects(store.list(scope), { code: 'OFFLINE_STORE_CORRUPT' });
  await assert.rejects(store.enqueue(scope, request()), { code: 'OFFLINE_STORE_CORRUPT' });
  assert.equal(await fs.readFile(file, 'utf8'), content);
});

test('failed atomic save leaves the previous durable queue untouched and a later retry can proceed', async t => {
  const { directory, store } = await fixture(t);
  await store.enqueue(scope, request());
  const broken = createRequestOfflineStore({ directory, fsPromises: { ...fs, rename: async () => { throw Object.assign(new Error('disk failure'), { code: 'EIO' }); } } });
  await assert.rejects(broken.enqueue(scope, request({ route: '/demise-report/process/request-2', body: { clientDecisionId: 'decision-2', action: 'REJECT' } })), { code: 'OFFLINE_STORE_WRITE' });
  assert.equal((await store.list(scope)).length, 1);
  assert.ok((await fs.readdir(directory)).every(name => name.endsWith('.json')));
  await store.enqueue(scope, request({ route: '/demise-report/process/request-2', body: { clientDecisionId: 'decision-2', action: 'REJECT' } }));
  assert.equal((await store.list(scope)).length, 2);
});

test('durable files use owner-only permissions and opaque account/backend filenames', async t => {
  const { directory, store } = await fixture(t);
  await store.enqueue(scope, request());
  const [filename] = await fs.readdir(directory);
  assert.match(filename, /^[a-f0-9]{64}\.json$/);
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(directory, filename))).mode & 0o777, 0o600);
});

test('queue and file size bounds fail safely rather than dropping pending records', async t => {
  const { directory, store } = await fixture(t, { maxEntries: 1 });
  await store.enqueue(scope, request());
  await assert.rejects(store.enqueue(scope, request({ route: '/demise-report/process/request-2', body: { clientDecisionId: 'decision-2', action: 'REJECT' } })), { code: 'OFFLINE_STORE_FULL' });
  const small = createRequestOfflineStore({ directory, maxBytes: 4096 });
  await assert.rejects(small.cacheSet(scope, '/user/update-requests', { success: true, requests: [{ note: 'x'.repeat(5000) }] }), { code: 'OFFLINE_STORE_FULL' });
  assert.equal((await store.list(scope)).length, 1);
  assert.equal(fingerprint({ b: 2, a: 1 }), fingerprint({ a: 1, b: 2 }));
});
