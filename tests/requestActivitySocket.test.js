const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRequestActivitySocket } = require('../server/requestActivitySocket');

test('steady sockets suppress polling, reconnect catches up, and old sessions are ignored', () => {
  let time = 0;
  let token = 'staff-a';
  const sockets = [];
  const checks = [];
  const transport = createRequestActivitySocket({
    baseUrl: 'https://committee.example/api',
    getToken: () => token,
    now: () => time,
    monitor: { check: options => checks.push(options), needsRetry: () => false },
    connect: (url, options) => {
      assert.equal(url.href, 'wss://committee.example/api/user/update-requests/socket');
      assert.equal(options.headers['auth-token'], token);
      assert.equal(options.followRedirects, false);
      const socket = new EventEmitter();
      socket.terminate = () => socket.emit('close');
      sockets.push(socket);
      return socket;
    },
  });

  transport.update();
  sockets[0].emit('open');
  time += 5000;
  transport.update();
  assert.deepEqual(checks, [undefined, { invalidate: true }]);
  sockets[0].emit('message', Buffer.from('{"type":"requests-changed"}'));
  assert.deepEqual(checks.at(-1), { invalidate: true });

  sockets[0].emit('close');
  transport.update();
  assert.equal(sockets.length, 1);
  assert.equal(checks.at(-1), undefined);
  time += 5000;
  transport.update();
  sockets[1].emit('open');
  assert.deepEqual(checks.at(-1), { invalidate: true });

  token = 'staff-b';
  transport.update();
  assert.equal(sockets.length, 3);
  const checkCount = checks.length;
  sockets[1].emit('message', Buffer.from('{"type":"requests-changed"}'));
  assert.equal(checks.length, checkCount);
  transport.stop();
});
