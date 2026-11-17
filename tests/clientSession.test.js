const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/clientSession.js');

test('browser logout removes credentials and household cache while preserving appearance and unrelated drafts', async () => {
  const { clearClientSession } = await helpers();
  const stored = new Map(['Token', 'admin', 'familyDetail', 'kariyaDetail', 'mohallaDetail', 'Population', 'theme', 'draft'].map(key => [key, 'saved']));
  let cleared = 0;
  assert.deepEqual(await clearClientSession({ storage: { removeItem: key => stored.delete(key) }, clearState: () => { cleared++; } }), { success: true });
  assert.deepEqual([...stored.keys()], ['theme', 'draft']);
  assert.equal(cleared, 1);
});

test('desktop logout also clears the persisted token and cached session even if IPC fails', async () => {
  const { clearClientSession } = await helpers();
  for (const fails of [false, true]) {
    const operations = [];
    const result = await clearClientSession({
      ipcRenderer: { invoke: async name => { operations.push(name); if (fails) throw Error('IPC unavailable'); return true; } },
      storage: { removeItem: key => operations.push(key) }, clearState: () => operations.push('clear-state'),
    });
    assert.equal(operations[0], 'clear-token');
    assert.equal(operations.at(-1), 'clear-state');
    assert.equal(operations.includes('Token'), true);
    assert.equal(result.success, !fails);
  }
});
