const modules = ['Updates', 'Assistance', 'Demise'];

function createRequestActivityMonitor({ baseUrl, getToken, publish, notify, fetchImpl = globalThis.fetch }) {
  let active;

  async function refresh(session) {
    const { token, previous, interrupted } = session;
    const response = await fetchImpl(`${baseUrl}/user/update-requests/activity`, {
      headers: { 'auth-token': token },
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw new Error('Request activity unavailable');
    const data = await response.json();
    if (active !== session || getToken() !== token) return;

    const snapshot = data.activity;
    if (data.success !== true || !modules.every(module => typeof snapshot?.[module]?.revision === 'string' && Array.isArray(snapshot[module].pendingIds))) {
      throw new Error('Invalid request activity response');
    }
    const changed = [];
    const counts = {};
    const next = {};
    let incoming = 0;
    for (const module of modules) {
      const { pendingIds, revision } = snapshot[module];
      const currentIds = new Set(pendingIds);
      const prior = previous?.[module];
      counts[module] = currentIds.size;
      if (interrupted || !prior || revision !== prior.revision || currentIds.size !== prior.ids.size || pendingIds.some(id => !prior.ids.has(id))) {
        changed.push(module);
      }
      if (prior) incoming += [...currentIds].filter(id => !prior.ids.has(id)).length;
      next[module] = { revision, ids: currentIds };
    }
    session.previous = next;
    session.interrupted = false;
    if (!changed.length) return;
    session.state = { counts, changed };
    publish(session.state);
    if (incoming) notify(incoming, token);
  }

  function check({ invalidate = false } = {}) {
    const token = getToken();
    if (!token) {
      active = undefined;
      return;
    }
    if (token !== active?.token) active = { token };
    const session = active;
    if (session.inFlight) {
      if (invalidate) session.refreshAgain = true;
      return session.inFlight;
    }
    // A failed check keeps the last live baseline for catch-up after reconnect.
    session.inFlight = refresh(session).catch(() => { session.interrupted = true; }).finally(() => {
      session.inFlight = null;
      if (session.refreshAgain && active === session && getToken() === token) {
        session.refreshAgain = false;
        return check();
      }
    });
    return session.inFlight;
  }

  return {
    check,
    getState: () => active && getToken() === active.token ? active.state ?? null : null,
    needsRetry: () => Boolean(active?.interrupted),
  };
}

module.exports = { createRequestActivityMonitor };
