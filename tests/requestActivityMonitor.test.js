const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequestActivityMonitor } = require('../server/requestActivityMonitor');

const group = (revision = '', ...pendingIds) => ({ revision, pendingIds });
const snapshot = (Updates = group(), Assistance = group(), Demise = group()) => ({ success: true, activity: { Updates, Assistance, Demise } });

function setup(beforeResponse = async () => {}) {
  const input = { token: 'staff-a', data: snapshot(), offline: false };
  const updates = [];
  const alerts = [];
  const monitor = createRequestActivityMonitor({
    baseUrl: 'http://127.0.0.1:5003/api',
    getToken: () => input.token,
    publish: state => updates.push(state),
    notify: (count, token) => alerts.push({ count, token }),
    fetchImpl: async (url, options) => {
      assert.equal(url, 'http://127.0.0.1:5003/api/user/update-requests/activity');
      assert.equal(options.headers['auth-token'], input.token);
      if (input.offline) throw new Error('network down');
      const payload = JSON.stringify(input.data);
      await beforeResponse();
      return new Response(payload);
    },
  });
  return { monitor, input, updates, alerts };
}

test('existing requests establish a silent baseline and arrivals in all inboxes generate one alert', async () => {
  const { monitor, input, updates, alerts } = setup();
  input.data = snapshot(group('1', 'existing'));
  await monitor.check();
  assert.equal(alerts.length, 0);
  input.data = snapshot(group('2', 'profile', 'marriage'), group('1', 'aid'), group('1', 'demise'));
  await monitor.check();
  await monitor.check();
  assert.deepEqual(updates.at(-1), { counts: { Updates: 2, Assistance: 1, Demise: 1 }, changed: ['Updates', 'Assistance', 'Demise'] });
  assert.deepEqual(alerts, [{ count: 4, token: 'staff-a' }]);
  assert.equal(updates.length, 2);
});

test('a socket event during an in-flight snapshot schedules one follow-up read', async () => {
  let release;
  let reads = 0;
  const { monitor, input, updates, alerts } = setup(async () => {
    reads++;
    if (reads === 2) await new Promise(resolve => { release = resolve; });
  });
  await monitor.check();
  const pending = monitor.check();
  input.data = snapshot(group('arrival', 'profile'));
  monitor.check({ invalidate: true });
  monitor.check({ invalidate: true });
  release();
  await pending;
  assert.equal(reads, 3);
  assert.deepEqual(updates.at(-1).counts, { Updates: 1, Assistance: 0, Demise: 0 });
  assert.deepEqual(alerts, [{ count: 1, token: 'staff-a' }]);
});

test('a request arriving as another is resolved still alerts when the badge count stays the same', async () => {
  const { monitor, input, updates, alerts } = setup();
  input.data = snapshot(group('1', 'first'));
  await monitor.check();
  input.data = snapshot(group('2', 'second'));
  await monitor.check();
  assert.deepEqual(updates.at(-1).changed, ['Updates']);
  assert.equal(updates.at(-1).counts.Updates, 1);
  assert.equal(alerts.at(-1).count, 1);
  input.data = snapshot(group('3'));
  await monitor.check();
  assert.equal(updates.at(-1).counts.Updates, 0);
  assert.equal(alerts.length, 1);
});

test('reconnect keeps the previous baseline and a new account receives its own silent baseline', async () => {
  const { monitor, input, updates, alerts } = setup();
  await monitor.check();
  input.offline = true;
  await monitor.check();
  assert.equal(updates.length, 1);
  input.offline = false;
  input.data = snapshot(group(), group('1', 'new-aid'));
  await monitor.check();
  assert.deepEqual(alerts, [{ count: 1, token: 'staff-a' }]);
  input.token = 'staff-b';
  assert.equal(monitor.getState(), null);
  await monitor.check();
  input.token = null;
  await monitor.check();
  assert.deepEqual(alerts, [{ count: 1, token: 'staff-a' }]);
  assert.equal(monitor.getState(), null);
});
