const {test}=require('node:test');
const assert=require('node:assert/strict');
const startup=()=>import('../react_ejamaat/src/lib/clientStartup.js');
test('restores the desktop token without using browser storage',async()=>{
 const {restoreClientSession}=await startup();
 assert.equal(await restoreClientSession({invoke:async channel=>{assert.equal(channel,'get-token');return 'test-session';}},{getItem:()=>{throw Error('Unexpected browser storage');}}),'test-session');
});
test('startup rejects a missing IPC handler instead of hanging',async()=>{
 const {restoreClientSession}=await startup();
 await assert.rejects(restoreClientSession({invoke:async()=>{throw Error('Handler unavailable');}},null),/Handler unavailable/);
});
test('an unresponsive desktop session times out',async()=>{
 const {restoreClientSession}=await startup();
 await assert.rejects(restoreClientSession({invoke:()=>new Promise(()=>{})},null,5),/timed out/);
});
test('independent datasets start together and one failure does not discard successful data',async()=>{
 const {loadStartupData}=await startup();
 const started=[];let release;
 const blocked=new Promise(resolve=>{release=resolve;});
 const loading=loadStartupData(['families','mohallas','population'],async key=>{started.push(key);if(key==='families')await blocked;if(key==='mohallas')throw Error('Unavailable');return key;});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(started,['families','mohallas','population']);release();
 const result=await loading;
 assert.deepEqual(result.map(item=>item.status),['fulfilled','rejected','fulfilled']);
 assert.equal(result[2].value,'population');
});
test('post-save refresh reports partial failure while still loading successful datasets',async()=>{
 const {refreshRequiredData}=await startup(); const loaded=[];
 await assert.rejects(refreshRequiredData(['families','members'],async key=>{
  if(key==='members') throw new Error('Read timed out');
  loaded.push(key); return [{_id:'saved-family'}];
 }),error=>error instanceof AggregateError && error.errors[0].message==='Read timed out');
 assert.deepEqual(loaded,['families']);
});
test('a fully successful post-save refresh resolves every required dataset',async()=>{
 const {refreshRequiredData}=await startup();
 assert.deepEqual(await refreshRequiredData(['families','members'],async key=>[key]),[['families'],['members']]);
});
