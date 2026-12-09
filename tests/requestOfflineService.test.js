const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createRequestOfflineStore}=require('../server/requestOfflineStore');
const {createRequestOfflineService,relativeRoute}=require('../server/requestOfflineService');
const {resolveApiBaseUrl}=require('../server/apiEndpoint');
const id='100000000000000000000001',baseUrl='http://127.0.0.1:5003/api';
const initial=()=>({_id:id,status:'Pending',updatedAt:'2026-11-17T05:00:00.000Z',newData:{totalYearsOfResidence:3}});
async function fixture(t){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'ullal-offline-service-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const state={token:'fixture-token',verified:null,offline:false,record:initial(),posts:[],requests:[],failAfterAccept:false,unauthorized:false,serverError:false};
 const storage=createRequestOfflineStore({directory});
 const fetchImpl=async(url,options)=>{
  const route=url.slice(baseUrl.length);state.requests.push(route);
  if(state.offline) throw Error('Connection refused');
  if(state.unauthorized)return {status:401,json:async()=>({success:false,message:'Expired session'})};
  if(state.serverError)return {status:503,json:async()=>({success:false,message:'Maintenance'})};
  if(route==='/member/profile')return {status:200,json:async()=>({success:true,member:{_id:'fixture-admin',role:'super_admin',passwordHash:'never-cache'}})};
  if(options.method==='GET'){
   const record=state.record;
   if(state.inboxReadStarted && route==='/user/update-requests') await state.inboxReadStarted();
   return {status:200,json:async()=>({success:true,requests:[record],reports:[],announcements:[]})};
  }
  if(state.postServerError)return {status:503,json:async()=>({success:false,message:'Temporary write failure'})};
  const body=JSON.parse(options.body);state.posts.push(body);
  if(state.record.clientDecisionId===body.clientDecisionId)return {status:200,json:async()=>({success:true,replayed:true})};
  if(state.record.status!=='Pending'||state.record.updatedAt!==body.expectedUpdatedAt)return {status:409,json:async()=>({success:false,message:'Another administrator reviewed this request.'})};
  if(state.reviewConflict)return {status:409,json:async()=>({success:false,code:state.reviewConflict,message:'This request cannot be approved.'})};
  state.record={...state.record,status:'Approved',updatedAt:'2026-11-17T06:00:00.000Z',clientDecisionId:body.clientDecisionId};
  if(state.failAfterAccept){state.failAfterAccept=false;throw Error('Response lost');}
  return {status:200,json:async()=>({success:true,updateRequest:state.record})};
 };
 const options={baseUrl,store:storage,getToken:()=>state.token,getVerifiedSession:()=>state.verified,saveVerifiedSession:v=>{state.verified=v;},fetchImpl,uuid:()=> 'decision_1'};
 return {state,storage,options,service:createRequestOfflineService(options)};
}
const decide=service=>service.request({route:`/user/process-update-request/${id}`,method:'POST',body:JSON.stringify({approvedFields:{totalYearsOfResidence:true}})});
test('desktop routing uses configured HTTPS for packaged builds and never forwards auth to another origin',()=>{
 assert.equal(resolveApiBaseUrl({packaged:true,override:''}),'https://ullal.ejamaath.in/api');
 assert.equal(relativeRoute('/user/update-requests',baseUrl),'/user/update-requests');
 assert.throws(()=>relativeRoute('https://unrelated.test/api/collect',baseUrl));
 assert.throws(()=>resolveApiBaseUrl({override:'http://remote.test/api'}));
});
test('network inbox reads persist and reopen from disk offline without changing server status',async t=>{
 const {state,service,options}=await fixture(t);
 assert.equal((await service.request({route:'/user/update-requests'})).data.offline.source,'network');
 state.offline=true;
 const reopened=createRequestOfflineService(options);
 const cached=await reopened.request({route:'/user/update-requests'});
 assert.equal(cached.data.offline.source,'cache');assert.equal(cached.data.requests[0].status,'Pending');
});
test('Refresh retrieves new requests after a drop and falls back to the saved inbox while disconnected', async t => {
 const { state, service } = await fixture(t);
 const route = '/user/update-requests';
 await service.request({ route });
 state.offline = true;
 assert.equal((await service.request({ route, forceNetwork: true })).data.offline.source, 'cache');
 assert.equal((await service.status()).online, false);
 state.record = { ...initial(), _id: '100000000000000000000002' };
 state.offline = false;
 const cachedRead = service.request({ route });
 const liveRead = service.request({ route, forceNetwork: true });
 assert.equal((await cachedRead).data.requests[0]._id, id);
 const live = await liveRead;
 assert.equal(live.data.offline.source, 'network');
 assert.equal(live.data.requests[0]._id, state.record._id);
 assert.equal((await service.status()).online, true);
});
test('offline decisions survive a service restart then synchronize exactly once with the stable ID',async t=>{
 const {state,service,options,storage}=await fixture(t);
 await service.request({route:'/user/update-requests'});state.offline=true;
 const result=await decide(service);assert.equal(result.status,202);assert.equal(result.data.offline.source,'queue');assert.equal(state.record.status,'Pending');
 assert.equal((await decide(service)).status,409);
 const reopened=createRequestOfflineService(options);assert.equal((await reopened.status()).pending.length,1);
 state.offline=false;await Promise.all([reopened.sync(),reopened.sync()]);
 assert.equal(state.record.status,'Approved');assert.equal(state.posts.length,1);assert.equal(state.posts[0].clientDecisionId,'decision_1');
 assert.equal((await storage.list({accountId:'fixture-admin',baseUrl})).length,0);
 assert.equal((await reopened.request({route:'/user/update-requests'})).data.requests[0].status,'Approved');
});
test('an accepted decision with a lost response replays the same ID rather than a second operation',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.failAfterAccept=true;
 assert.equal((await decide(service)).status,202);assert.equal(state.record.status,'Approved');
 await service.sync();assert.equal(state.posts.length,2);assert.equal(state.posts[0].clientDecisionId,state.posts[1].clientDecisionId);assert.equal((await service.status()).pending.length,0);
});
test('a confirmed decision updates the offline inbox without waiting on another network read', async t => {
 const { state, service } = await fixture(t);
 await service.request({ route: '/user/update-requests' });
 const reads = state.requests.filter(route => route === '/user/update-requests').length;
 assert.equal((await decide(service)).status, 200);
 assert.equal(state.requests.filter(route => route === '/user/update-requests').length, reads);
 assert.deepEqual((await service.status()).pending, []);
 state.offline = true;
 const cached = await service.request({ route: '/user/update-requests' });
 assert.equal(cached.data.offline.source, 'cache');
 assert.equal(cached.data.requests[0].status, 'Approved');
});
test('an inbox response started before approval cannot restore its pending status', async t => {
 const { state, service } = await fixture(t);
 const route = '/user/update-requests';
 await service.request({ route });
 let entered, release;
 const reading = new Promise(resolve => { entered = resolve; });
 const delay = new Promise(resolve => { release = resolve; });
 state.inboxReadStarted = () => { entered(); return delay; };
 const stale = service.request({ route });
 await reading;
 try {
  assert.equal((await decide(service)).status, 200);
 } finally {
  release();
 }
 assert.equal((await stale).data.requests[0].status, 'Approved');
 assert.equal((await service.status()).pending.length, 0);
});
test('changed request timestamps produce a preserved conflict and no remote write',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.offline=true;await decide(service);
 state.record={...state.record,updatedAt:'2026-11-17T05:30:00.000Z'};state.offline=false;
 await service.sync();assert.equal(state.posts.length,0);assert.equal((await service.status()).pending[0].status,'conflict');
});
for (const code of ['HOUSEHOLD_REVIEW_OUTDATED', 'DUPLICATE_MARRIAGE_REGISTRATION']) {
 test(`replay keeps ${code} on disk and leaves the decision for staff to resolve`, async t => {
  const { state, service, options } = await fixture(t);
  await service.request({ route: '/user/update-requests' });
  state.offline = true;
  assert.equal((await decide(service)).status, 202);
  state.offline = false;
  state.reviewConflict = code;
  await service.sync();
  const reopened = createRequestOfflineService(options);
  const [decision] = (await reopened.status()).pending;
  assert.equal(decision.status, 'conflict');
  assert.equal(decision.code, code);
  await reopened.sync();
  assert.equal(state.posts.length, 1);
  assert.equal(state.record.status, 'Pending');
 });
}
test('another administrator decision is never overwritten by a queued action',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.offline=true;await decide(service);
 state.record={...state.record,status:'Rejected'};state.offline=false;await service.sync();
 assert.equal(state.record.status,'Rejected');assert.equal((await service.status()).pending[0].status,'conflict');
 assert.equal(state.posts.length,0);
});
test('a temporary server outage serves saved reads but does not accept the outage as a new snapshot',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.serverError=true;
 const result=await service.request({route:'/user/update-requests'});assert.equal(result.status,200);assert.equal(result.data.offline.source,'cache');assert.equal(result.data.requests[0].status,'Pending');
});
test('first sign-in cannot use offline records until the account is verified against this API',async t=>{
 const {state,service}=await fixture(t);state.offline=true;
 const result=await service.request({route:'/user/update-requests'});assert.equal(result.status,503);assert.equal(result.data.code,'OFFLINE_SESSION_UNVERIFIED');
});
test('authentication failure never falls back to private cache or removes the queued operation',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.offline=true;await decide(service);state.offline=false;state.unauthorized=true;
 await service.sync();assert.equal((await service.status()).pending.length,1);
 const read=await service.request({route:'/user/update-requests'});assert.equal(read.status,401);assert.equal(read.data.offline,undefined);
});
test('account switches cannot open another account cache or submit its outbox',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.offline=true;await decide(service);state.token='different-token';
 assert.equal((await service.status()).pending.length,0);await service.sync();assert.equal(state.posts.length,0);
 assert.notEqual((await service.request({route:'/user/update-requests'})).status,200);
});
test('announcements have cached reads but failed publishes are not presented as sent or queued',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/announcement/get-all?includeExpired=true'});state.offline=true;
 const read=await service.request({route:'/announcement/get-all?includeExpired=true'});assert.equal(read.data.offline.source,'cache');
 const write=await service.request({route:'/announcement/add',method:'POST',body:'{"title":"draft"}'});assert.equal(write.status,503);assert.equal((await service.status()).pending.length,0);
});
test('a first-time offline inbox gives a clear cache miss instead of a generic fetch failure',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/marriage-aid/all-requests'});state.offline=true;
 const result=await service.request({route:'/demise-report/all'});assert.equal(result.status,503);assert.equal(result.data.code,'OFFLINE_CACHE_MISS');
});
test('manual sync probes the API again after a failed read even with an empty outbox',async t=>{
 const {state,service}=await fixture(t);await service.request({route:'/user/update-requests'});state.offline=true;await service.request({route:'/user/update-requests'});
 state.offline=false;state.record={...state.record,status:'Rejected'};await service.sync();
 assert.equal((await service.request({route:'/user/update-requests'})).data.requests[0].status,'Rejected');
});
test('a successful inbox refresh cannot mask a queued write failure',async t=>{
 const {state,service}=await fixture(t);
 await service.request({route:'/user/update-requests'});
 state.offline=true;
 assert.equal((await decide(service)).status,202);
 state.offline=false;
 state.postServerError=true;
 const failed=await service.sync();
 assert.equal(failed.pending.length,1);
 assert.match(failed.lastError,/remains queued/);
 state.postServerError=false;
 const synced=await service.sync();
 assert.equal(synced.pending.length,0);
 assert.equal(synced.lastError,'');
});
test('a decision still being sent cannot be discarded or sent again by automatic sync',async t=>{
 const {state,service,options}=await fixture(t);await service.request({route:'/user/update-requests'});
 let started,release;
 const begin=new Promise(resolve=>{started=resolve;});const gate=new Promise(resolve=>{release=resolve;});
 const guarded=createRequestOfflineService({...options,fetchImpl:async(url,input)=>{
  if(input.method==='POST'){started();await gate;}
  return options.fetchImpl(url,input);
 }});
 const sending=decide(guarded);await begin;
 const entry=(await guarded.status()).pending[0];assert.ok(entry);
 assert.equal((await guarded.discard(entry.id)).status,409);
 await guarded.sync();assert.equal(state.posts.length,0);
 release();assert.equal((await sending).status,200);assert.equal(state.posts.length,1);assert.equal((await guarded.status()).pending.length,0);
});
