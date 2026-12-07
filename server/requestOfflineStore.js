const crypto = require('node:crypto');
const path = require('node:path');
const defaultFs = require('node:fs/promises');

const VERSION = 1;
const locks = new Map();
const SEGMENT = '[A-Za-z0-9_-]{1,128}';
const cacheRoutes = [
  /^\/user\/(?:update-requests|pending-update-requests|update-requests\/count|preload|view)$/,
  new RegExp(`^/user/(?:single-user|view|my-update-requests)/${SEGMENT}$`),
  /^\/marriage-aid\/(?:all-requests|pending-count)$/,
  new RegExp(`^/marriage-aid/my-requests/${SEGMENT}$`),
  /^\/demise-report\/all$/,
  /^\/announcement\/(?:all|get-all)$/,
  /^\/member\/(?:profile|view|jamaats|jamaat-info)$/,
  /^\/(?:kariya|mohalla)\/(?:view|all|public-list)$/,
];
const decisionRoutes = [
  new RegExp(`^/user/process-update-request/${SEGMENT}$`),
  new RegExp(`^/marriage-aid/process/${SEGMENT}$`),
  new RegExp(`^/demise-report/process/${SEGMENT}$`),
];
const secretKey = /^(?:token|auth[-_]?token|authorization|password|passwordHash|accessToken|refreshToken|jwtSecret|secret|otp)$/i;
const statuses = new Set(['queued', 'conflict', 'failed']);
const reviewInboxKeys = {
  '/user/update-requests': 'requests',
  '/marriage-aid/all-requests': 'requests',
  '/demise-report/all': 'reports',
};

function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function jsonClone(value) {
  let count = 0;
  function check(item, depth) {
    if (++count > 500000 || depth > 64) throw failure('OFFLINE_STORE_INPUT', 'Offline records are too complex.');
    if (item === null || typeof item === 'boolean' || typeof item === 'string') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (Array.isArray(item)) { item.forEach(child => check(child, depth + 1)); return; }
    if (!plain(item)) throw failure('OFFLINE_STORE_INPUT', 'Offline records must contain JSON data only.');
    for (const [key, child] of Object.entries(item)) {
      if (secretKey.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        throw failure('OFFLINE_STORE_SECRET', 'Credentials cannot be saved in offline request records.');
      }
      check(child, depth + 1);
    }
  }
  check(value, 0);
  return JSON.parse(JSON.stringify(value));
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (plain(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function fingerprint(value) {
  return crypto.createHash('sha256').update(stableJson(jsonClone(value))).digest('hex');
}

function normalizeScope(scope) {
  if (!plain(scope) || typeof scope.accountId !== 'string' || !/^[A-Za-z0-9_:@.-]{1,128}$/.test(scope.accountId)) {
    throw failure('OFFLINE_STORE_SCOPE', 'A verified account is required for offline records.');
  }
  let url;
  try { url = new URL(scope.baseUrl); } catch { throw failure('OFFLINE_STORE_SCOPE', 'A valid API address is required for offline records.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw failure('OFFLINE_STORE_SCOPE', 'The offline API address must not contain credentials or query values.');
  }
  return { accountId: scope.accountId, baseUrl: `${url.origin}${url.pathname.replace(/\/+$/, '')}` };
}

function normalizeRoute(route, patterns, queryAllowed) {
  if (typeof route !== 'string' || route.length > 2048 || !route.startsWith('/') || route.startsWith('//') || /[\\#\u0000-\u0020]/.test(route)) {
    throw failure('OFFLINE_ROUTE_UNSUPPORTED', 'This route cannot use offline request storage.');
  }
  const [pathname, query = ''] = route.split('?');
  // Reject traversal before URL normalization and reject escaped path segments.
  if (route.split('?').length > 2 || pathname.includes('%') || pathname.split('/').some(part => part === '.' || part === '..') || !patterns.some(pattern => pattern.test(pathname))) {
    throw failure('OFFLINE_ROUTE_UNSUPPORTED', 'This route cannot use offline request storage.');
  }
  if (query && !queryAllowed) throw failure('OFFLINE_ROUTE_UNSUPPORTED', 'Queued decisions cannot contain query values.');
  const params = new URLSearchParams(query);
  for (const key of params.keys()) if (secretKey.test(key)) throw failure('OFFLINE_STORE_SECRET', 'Credentials cannot be saved in offline request routes.');
  params.sort();
  return pathname + (params.size ? `?${params.toString()}` : '');
}

const normalizeCacheRoute = route => normalizeRoute(route, cacheRoutes, true);
const normalizeDecisionRoute = route => normalizeRoute(route, decisionRoutes, false);

function identifier(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw failure('OFFLINE_STORE_INPUT', 'The offline request identifier is invalid.');
  return value;
}

function timestamp(value) {
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) throw failure('OFFLINE_STORE_INPUT', 'The offline timestamp is invalid.');
  return time.toISOString();
}

function intentFingerprint(body) {
  const intent = { ...body };
  delete intent.clientDecisionId;
  return fingerprint(intent);
}

function createRequestOfflineStore({ directory, fsPromises = defaultFs, now = () => new Date(), uuid = crypto.randomUUID, maxBytes = 50 * 1024 * 1024, maxEntries = 500 } = {}) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw failure('OFFLINE_STORE_INPUT', 'An absolute offline storage directory is required.');
  const folder = path.resolve(directory);

  function scoped(scope) {
    const normalized = normalizeScope(scope);
    const filename = path.join(folder, `${fingerprint(normalized)}.json`);
    return { normalized, filename };
  }

  function serialize(operation) {
    const before = locks.get(folder) || Promise.resolve();
    const running = before.catch(() => {}).then(operation);
    const settled = running.then(() => {}, () => {});
    locks.set(folder, settled);
    settled.then(() => { if (locks.get(folder) === settled) locks.delete(folder); });
    return running;
  }

  async function read(scope, filename) {
    let content;
    try { content = await fsPromises.readFile(filename, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return { version: VERSION, scope, cache: {}, outbox: [] };
      throw failure('OFFLINE_STORE_READ', 'Offline records could not be read. Please retry.');
    }
    try {
      if (Buffer.byteLength(content) > maxBytes) throw new Error('size');
      const data = JSON.parse(content);
      if (data.version !== VERSION || stableJson(data.scope) !== stableJson(scope) || !plain(data.cache) || !Array.isArray(data.outbox)) throw new Error('shape');
      for (const [route, entry] of Object.entries(data.cache)) {
        if (normalizeCacheRoute(route) !== route || entry.route !== route || timestamp(entry.cachedAt) !== entry.cachedAt) throw new Error('cache');
        jsonClone(entry.payload);
      }
      if (data.outbox.length > maxEntries) throw new Error('count');
      const ids = new Set(), routes = new Set();
      for (const entry of data.outbox) {
        if (!plain(entry) || entry.id !== identifier(entry.id) || entry.clientDecisionId !== entry.id || entry.method !== 'POST' || normalizeDecisionRoute(entry.route) !== entry.route || !statuses.has(entry.status) || !plain(entry.body) || entry.body.clientDecisionId !== entry.id || entry.intentFingerprint !== intentFingerprint(entry.body) || ids.has(entry.id) || routes.has(entry.route)) throw new Error('entry');
        jsonClone(entry.guard);
        timestamp(entry.createdAt); timestamp(entry.updatedAt);
        if (!Number.isSafeInteger(entry.attempts) || entry.attempts < 0) throw new Error('attempts');
        ids.add(entry.id); routes.add(entry.route);
      }
      return data;
    } catch {
      // Never silently replace a corrupt outbox and lose an unsubmitted decision.
      throw failure('OFFLINE_STORE_CORRUPT', 'Offline request records are damaged. Keep the local data and contact support before syncing.');
    }
  }

  async function write(filename, data) {
    const content = JSON.stringify(data);
    if (Buffer.byteLength(content) > maxBytes) throw failure('OFFLINE_STORE_FULL', 'Offline request storage is full. Connect and sync before saving more.');
    const temporary = `${filename}.${crypto.randomUUID()}.tmp`;
    let handle;
    try {
      await fsPromises.mkdir(folder, { recursive: true, mode: 0o700 });
      handle = await fsPromises.open(temporary, 'wx', 0o600);
      await handle.writeFile(content, 'utf8');
      await handle.sync();
      await handle.close(); handle = null;
      await fsPromises.rename(temporary, filename);
      // Directory sync makes the atomic rename durable where supported.
      let parent;
      try { parent = await fsPromises.open(folder, 'r'); await parent.sync(); }
      catch (error) { if (!['EINVAL', 'ENOTSUP', 'EPERM', 'EISDIR', 'EACCES'].includes(error.code)) throw error; }
      finally { await parent?.close(); }
    } catch {
      await handle?.close().catch(() => {});
      await fsPromises.unlink(temporary).catch(() => {});
      throw failure('OFFLINE_STORE_WRITE', 'The offline change could not be saved on this computer. Please retry before closing.');
    }
  }

  function operate(scope, mutate, persist = false) {
    const { normalized, filename } = scoped(scope);
    return serialize(async () => {
      const data = await read(normalized, filename);
      const result = await mutate(data);
      if (persist) await write(filename, data);
      return jsonClone(result);
    });
  }

  return {
    cacheGet(scope, route) {
      const key = normalizeCacheRoute(route);
      return operate(scope, data => data.cache[key] || null);
    },
    cacheSet(scope, route, payload) {
      const key = normalizeCacheRoute(route), cloned = jsonClone(payload);
      return operate(scope, data => {
        const listKey = reviewInboxKeys[key];
        const previous = data.cache[key]?.payload?.[listKey];
        if (listKey && Array.isArray(previous) && Array.isArray(cloned[listKey])) {
          const reviewed = new Map(previous.filter(record => record?.status && record.status !== 'Pending')
            .map(record => [String(record._id), record]));
          cloned[listKey] = cloned[listKey].map(record => {
            const latest = reviewed.get(String(record?._id));
            // A read started before a decision can return after that decision.
            return latest && record.status === 'Pending' && Date.parse(latest.updatedAt) >= Date.parse(record.updatedAt)
              ? latest : record;
          });
        }
        const entry = { route: key, payload: cloned, cachedAt: timestamp(now()) };
        data.cache[key] = entry;
        return entry;
      }, true);
    },
    clearCache(scope) {
      return operate(scope, data => { data.cache = {}; return true; }, true);
    },
    enqueue(scope, { method = 'POST', route, body, guard = {} } = {}) {
      if (String(method).toUpperCase() !== 'POST') throw failure('OFFLINE_ROUTE_UNSUPPORTED', 'Only request review decisions can be queued.');
      const key = normalizeDecisionRoute(route), payload = jsonClone(body), snapshot = jsonClone(guard);
      if (!plain(payload) || !plain(snapshot)) throw failure('OFFLINE_STORE_INPUT', 'The queued decision and its guard must be JSON objects.');
      return operate(scope, data => {
        const existing = data.outbox.find(entry => entry.route === key);
        const intent = intentFingerprint(payload);
        if (existing) {
          if (existing.intentFingerprint === intent) return existing;
          throw failure('OFFLINE_DECISION_CONFLICT', 'A different decision for this request is already awaiting sync. Resolve or remove it before changing the decision.');
        }
        if (data.outbox.length >= maxEntries) throw failure('OFFLINE_STORE_FULL', 'Too many offline decisions are waiting. Connect and sync before saving more.');
        const id = identifier(payload.clientDecisionId || uuid());
        if (data.outbox.some(entry => entry.id === id)) throw failure('OFFLINE_STORE_INPUT', 'This decision identifier is already used by another request.');
        payload.clientDecisionId = id;
        const time = timestamp(now());
        const entry = { id, clientDecisionId: id, method: 'POST', route: key, body: payload, guard: snapshot, intentFingerprint: intent, status: 'queued', createdAt: time, updatedAt: time, attempts: 0, error: '', lastAttemptAt: null };
        data.outbox.push(entry);
        return entry;
      }, true);
    },
    list(scope) { return operate(scope, data => data.outbox); },
    update(scope, id, patch) {
      identifier(id);
      if (!plain(patch) || Object.keys(patch).some(key => !['status', 'error', 'errorCode', 'attempts', 'lastAttemptAt'].includes(key))) throw failure('OFFLINE_STORE_INPUT', 'Only offline delivery state can be updated.');
      if (patch.status !== undefined && !statuses.has(patch.status)) throw failure('OFFLINE_STORE_INPUT', 'The offline delivery state is invalid.');
      if (patch.error !== undefined && (typeof patch.error !== 'string' || patch.error.length > 2000)) throw failure('OFFLINE_STORE_INPUT', 'The offline error message is invalid.');
      if (patch.errorCode !== undefined && (typeof patch.errorCode !== 'string' || !/^[A-Z][A-Z0-9_]{0,79}$/.test(patch.errorCode))) throw failure('OFFLINE_STORE_INPUT', 'The offline error code is invalid.');
      if (patch.attempts !== undefined && (!Number.isSafeInteger(patch.attempts) || patch.attempts < 0)) throw failure('OFFLINE_STORE_INPUT', 'The offline attempt count is invalid.');
      const updated = { ...patch };
      if (patch.lastAttemptAt !== undefined && patch.lastAttemptAt !== null) updated.lastAttemptAt = timestamp(patch.lastAttemptAt);
      return operate(scope, data => {
        const entry = data.outbox.find(item => item.id === id);
        if (!entry) return null;
        Object.assign(entry, updated, { updatedAt: timestamp(now()) });
        return entry;
      }, true);
    },
    completeDecision(scope, id, inbox, listKey, record) {
      identifier(id);
      const key = normalizeCacheRoute(inbox);
      const confirmed = jsonClone(record);
      return operate(scope, data => {
        const records = data.cache[key]?.payload?.[listKey];
        const saved = Array.isArray(records) && records.find(item => String(item?._id) === String(confirmed._id));
        if (saved) {
          for (const field of ['user_id', 'kariya_id', 'mohalla_id']) {
            if (plain(saved[field]) && String(saved[field]._id) === confirmed[field]) delete confirmed[field];
          }
          Object.assign(saved, confirmed);
        }
        data.outbox = data.outbox.filter(entry => entry.id !== id);
        return true;
      }, true);
    },
    remove(scope, id) {
      identifier(id);
      return operate(scope, data => {
        const index = data.outbox.findIndex(entry => entry.id === id);
        if (index < 0) return false;
        data.outbox.splice(index, 1);
        return true;
      }, true);
    },
  };
}

module.exports = { createRequestOfflineStore, normalizeScope, normalizeCacheRoute, normalizeDecisionRoute, fingerprint };
