const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {patchReviewedHouseholdCache}=require('../server/reviewedHouseholdCache');
const helpers=()=>import('../react_ejamaat/src/lib/startupRefresh.js');

test('a reviewed household replaces only its own cached directory rows', async t => {
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'ullal-reviewed-household-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const filename=path.join(directory,'Population.json');
 const neighbor={_id:'other',member:{fullName:'Other member'}};
 await fs.writeFile(filename,JSON.stringify([neighbor,{_id:'reviewed',member:{fullName:'Old member'}}]));
 const updated={_id:'reviewed',member:{fullName:'Updated member'}};
 await patchReviewedHouseholdCache({filename,householdId:'reviewed',rows:[updated]});
 assert.deepEqual(JSON.parse(await fs.readFile(filename,'utf8')),[neighbor,updated]);
 await fs.writeFile(filename,'invalid JSON');
 await assert.rejects(patchReviewedHouseholdCache({filename,householdId:'reviewed',rows:[updated]}));
 assert.equal(await fs.readFile(filename,'utf8'),'invalid JSON');
});

test('failed and malformed IPC refreshes preserve the loaded cache and do not overwrite its file',async()=>{
 const {refreshDesktopDataset}=await helpers();
 const cached=[{_id:'cached'}]; let state=cached, writes=0;
 for(const response of [{success:false,message:'Database unavailable'},{success:true},{success:true,allFamily:null},{success:true,allFamily:[null]},{success:true,allFamily:{}}]) {
  await assert.rejects(refreshDesktopDataset('getallfamily',async()=>response,value=>{state=value;},async()=>{writes++;}));
  assert.equal(state,cached); assert.equal(writes,0);
 }
});
test('explicit dataset fields ignore response key order and accept genuine empty results',async()=>{
 const {refreshDesktopDataset,desktopDataset}=await helpers();
 let state=[{_id:'old'}], file;
 await refreshDesktopDataset('getallfamily',async()=>({allFamily:[],extra:'metadata',success:true,message:'Loaded'}),value=>{state=value;},async value=>{file=value;});
 assert.deepEqual(state,[]); assert.equal(file,state);
 assert.deepEqual(desktopDataset({success:true,allkariya:[]},'getkariyas'),[]);
 assert.deepEqual(desktopDataset({success:true,allpopulation:[]},'getallmember'),[]);
 assert.deepEqual(desktopDataset({success:true,allmohalla:null},'getmohallas'),{mohallaData:[]});
 assert.throws(()=>desktopDataset({success:true,allmohalla:{mohallaData:'invalid'}},'getmohallas'));
});
test('two consecutive online saves always request two refreshes and acknowledgements do not request another',async()=>{
 const {createDataRefreshSignal}=await helpers(); const seen=[];
 const signal=createDataRefreshSignal(revision=>seen.push(revision));
 signal.mark(true); assert.deepEqual(signal.snapshot(),{revision:1,pending:true});
 signal.acknowledge(1); assert.equal(signal.snapshot().pending,false);
 signal.mark(true); assert.deepEqual(signal.snapshot(),{revision:2,pending:true});
 signal.acknowledge(2); assert.deepEqual(seen,[1,2]);
});
test('an older in-flight refresh cannot clear a newer save signal',async()=>{
 const {createDataRefreshSignal}=await helpers(); const signal=createDataRefreshSignal();
 signal.mark(true); signal.mark(true);
 assert.equal(signal.acknowledge(1),false); assert.equal(signal.snapshot().pending,true);
 assert.equal(signal.acknowledge(2),true); assert.equal(signal.snapshot().pending,false);
});
test('queued local writes take priority over a simultaneous new-data refresh and flags always settle',async()=>{
 const {runPendingRefresh}=await helpers(); const calls=[];
 const handled=await runPendingRefresh({hasQueuedChanges:true,signal:{pending:true,revision:2},syncQueued:async()=>calls.push('queue'),refresh:async()=>calls.push('refresh'),acknowledge:revision=>calls.push(`ack:${revision}`),setSyncing:value=>calls.push(value)});
 assert.equal(handled,true); assert.deepEqual(calls,[true,'queue','ack:2',false]);
});
test('failed refreshes retain their signal so reconnect can retry without losing the change',async()=>{
 const {runPendingRefresh,createDataRefreshSignal}=await helpers(); const revisions=[], flags=[];
 const signal=createDataRefreshSignal(revision=>revisions.push(revision)); signal.mark(true);
 await assert.rejects(runPendingRefresh({hasQueuedChanges:false,signal:signal.snapshot(),syncQueued:async()=>{},refresh:async()=>{throw new Error('offline');},acknowledge:revision=>signal.acknowledge(revision),setSyncing:value=>flags.push(value)}),/offline/);
 assert.equal(signal.snapshot().pending,true); assert.deepEqual(flags,[true,false]);
 signal.mark(true); assert.deepEqual(revisions,[1,2]);
});
test('an unacknowledged household upload cannot clear a pending refresh',async()=>{
 const {runPendingRefresh}=await helpers(); let acknowledged=false;
 await assert.rejects(runPendingRefresh({hasQueuedChanges:true,signal:{pending:true,revision:1},syncQueued:async()=>false,refresh:async()=>{},acknowledge:()=>{acknowledged=true;},setSyncing:()=>{}}),/still queued/);
 assert.equal(acknowledged,false);
});
test('ordinary cached startup is not intercepted when nothing needs synchronization',async()=>{
 const {runPendingRefresh}=await helpers(); let calls=0;
 assert.equal(await runPendingRefresh({hasQueuedChanges:false,signal:{pending:false,revision:0},syncQueued:async()=>calls++,refresh:async()=>calls++,acknowledge:()=>calls++,setSyncing:()=>calls++}),false);
 assert.equal(calls,0);
});
