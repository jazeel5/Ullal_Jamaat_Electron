const WebSocket = require('ws');

function createRequestActivitySocket({ baseUrl, getToken, monitor, connect = (url, options) => new WebSocket(url, options), now = Date.now }) {
  const url = new URL(`${baseUrl}/user/update-requests/socket`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  let current;
  let activeToken;
  let reconnectAt = 0;
  let reconnectDelay = 5000;
  let stopped = false;

  function retire() {
    const connection = current;
    current = undefined;
    connection?.socket.terminate();
  }

  function scheduleRetry() {
    reconnectAt = now() + reconnectDelay;
    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  }

  function update() {
    if (stopped) return;
    const token = getToken();
    if (token !== activeToken) {
      activeToken = token;
      retire();
      reconnectAt = 0;
      reconnectDelay = 5000;
    }
    if (!token) return monitor.check();
    if (current?.live && now() - current.lastContact > 45000) retire();
    if (current?.live) return monitor.needsRetry() ? monitor.check() : undefined;
    const snapshot = monitor.check();
    if (current || now() < reconnectAt) return snapshot;

    let socket;
    try {
      socket = connect(url, { headers: { 'auth-token': token }, handshakeTimeout: 4500, followRedirects: false, maxPayload: 1024 });
    } catch {
      scheduleRetry();
      return snapshot;
    }
    const connection = { socket, live: false };
    current = connection;
    const isCurrent = () => current === connection && getToken() === token;
    socket.on('error', () => {}); // Close handles reconnect and fallback after network errors.
    socket.on('open', () => {
      if (!isCurrent()) return socket.terminate();
      connection.live = true;
      connection.lastContact = now();
      reconnectDelay = 5000;
      monitor.check({ invalidate: true });
    });
    socket.on('ping', () => { connection.lastContact = now(); });
    socket.on('message', data => {
      if (!isCurrent()) return;
      connection.lastContact = now();
      try {
        if (JSON.parse(data.toString()).type === 'requests-changed') monitor.check({ invalidate: true });
      } catch { /* A malformed event cannot update request state. */ }
    });
    socket.on('close', () => {
      if (!isCurrent()) return;
      current = undefined;
      scheduleRetry();
      if (connection.live) monitor.check({ invalidate: true });
    });
    return snapshot;
  }

  function stop() {
    stopped = true;
    retire();
  }

  return { update, stop };
}

module.exports = { createRequestActivitySocket };
