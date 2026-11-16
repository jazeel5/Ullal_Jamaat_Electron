const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {waitForDatabase}=require('../server/dbReady');
test('already connected database returns immediately',async()=>{await waitForDatabase({readyState:1});});
test('database connection completion cleans up both listeners',async()=>{const c=new EventEmitter();const waiting=waitForDatabase(c);c.emit('connected');await waiting;assert.equal(c.listenerCount('error'),0);assert.equal(c.listenerCount('connected'),0);});
test('connection errors clean up the pending connected listener',async()=>{const c=new EventEmitter();const waiting=waitForDatabase(c);c.emit('error',new Error('Unavailable'));await assert.rejects(waiting,/Unavailable/);assert.equal(c.listenerCount('connected'),0);});
test('database wait times out and removes pending listeners',async()=>{const c=new EventEmitter();await assert.rejects(waitForDatabase(c,5),/timed out/);assert.equal(c.listenerCount('connected'),0);assert.equal(c.listenerCount('error'),0);});
