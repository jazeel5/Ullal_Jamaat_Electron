const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/requestLifecycle.js');

test('one unavailable review module does not hide the other submitted requests', async () => {
  const { loadReviewInbox } = await helpers();
  const profile = [{ _id: 'profile', status: 'Pending' }], demise = [{ _id: 'demise', status: 'Pending' }];
  const loaded = await loadReviewInbox({
    Profile: async () => profile,
    Assistance: async () => { throw new Error('Temporarily unavailable'); },
    Demise: async () => demise,
  });
  assert.equal(loaded.lists.Profile, profile);
  assert.equal(loaded.lists.Demise, demise);
  assert.equal(Object.hasOwn(loaded.lists, 'Assistance'), false);
  assert.deepEqual(loaded.errors, ['Assistance: Temporarily unavailable']);
});

test('household requests are ready to render before a slow unrelated module finishes', async () => {
  const { loadReviewInbox } = await helpers();
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const profile = [{ _id: 'profile', status: 'Pending' }];
  const events = [];
  const loading = loadReviewInbox({ Updates: () => profile, Assistance: () => delayed },
    (name, result) => events.push([name, result]));
  await new Promise(resolve => setImmediate(resolve));
  try {
    assert.deepEqual(events, [['Updates', { records: profile }]]);
  } finally {
    release([]);
  }
  await loading;
  assert.deepEqual(events[1], ['Assistance', { records: [] }]);
});

test('a stale review conflict refreshes before returning and retains the server explanation', async () => {
  const { readReviewResponse, refreshReviewConflict } = await helpers();
  let error, refreshed = 0;
  try { await readReviewResponse({ ok: false, status: 409, json: async () => ({ success: false, message: 'Already reviewed by another administrator.' }) }, 'Could not review'); } catch (failure) { error = failure; }
  assert.equal(error.status, 409);
  assert.match(error.message, /another administrator/);
  assert.equal(await refreshReviewConflict(error, async () => { refreshed++; }), true);
  assert.equal(refreshed, 1);
  assert.equal(await refreshReviewConflict({ status: 500 }, async () => { refreshed++; }), false);
  assert.equal(refreshed, 1);
  assert.equal(await refreshReviewConflict(error, async () => { throw Error('Offline'); }), true);
  assert.match(error.message, /another administrator/);
});

test('malformed or unsuccessful review responses cannot report a committed decision', async () => {
  const { readReviewResponse } = await helpers();
  for (const response of [
    { ok: true, status: 200, json: async () => ({ success: false }) },
    { ok: true, status: 200, json: async () => ({ success: 'true' }) },
    { ok: false, status: 502, json: async () => { throw Error('HTML'); } },
  ]) await assert.rejects(readReviewResponse(response, 'Could not save decision'), /Could not save decision/);
  const saved = { success: true, report: { status: 'Approved' } };
  assert.equal(await readReviewResponse({ ok: true, json: async () => saved }, 'Failed'), saved);
});

test('canonical demise traces are distinguished from editable certificate requests', async () => {
  const { isDemiseReportTrace } = await helpers();
  assert.equal(isDemiseReportTrace({ newData: { requestType: 'DEMISE_REPORT', demiseReportId: 'report' } }), true);
  assert.equal(isDemiseReportTrace({ newData: { members: [{ deathCertificateDoc: 'saved.pdf' }] } }), false);
});
test('demise review sends the optional bounded rejection note to the canonical endpoint only for rejection', async () => {
  const { demiseDecisionPayload, submitDemiseDecision } = await helpers();
  assert.deepEqual(demiseDecisionPayload('REJECT','  Please correct the demise date.  '),{action:'REJECT',rejectionReason:'Please correct the demise date.'});
  assert.deepEqual(demiseDecisionPayload('REJECT',' '),{action:'REJECT'});
  assert.deepEqual(demiseDecisionPayload('APPROVE','Old rejection note'),{action:'APPROVE'});
  assert.throws(()=>demiseDecisionPayload('REJECT','x'.repeat(2001)),/2,000/);
  assert.throws(()=>demiseDecisionPayload('ARCHIVE',''),/Approve or Reject/);
  let sent;
  const record={success:true,report:{status:'Rejected',rejectionReason:'Correct date'}};
  assert.equal(await submitDemiseDecision('report','REJECT','Correct date',async(route,options)=>{
    sent={route,options};return{ok:true,status:200,json:async()=>record};
  }),record);
  assert.equal(sent.route,'/demise-report/process/report');
  assert.deepEqual(JSON.parse(sent.options.body),{action:'REJECT',rejectionReason:'Correct date'});
});
test('admin profile history loads all statuses and retains legacy snapshots through status filtering', async () => {
  const { fetchProfileRequests } = await helpers();
  const { indexUpdateRequests,filterReviewIndex } = await import('../react_ejamaat/src/lib/requestReview.js');
  const snapshots=['Pending','Approved','Rejected','Partially Approved','Processed'].map((status,index)=>({_id:String(index),status,oldData:{houseAddress:'Previous',mobileNumber:'9999999999'},newData:{houseAddress:'Requested',mobileNumber:'9999999999'}}));
  let route;
  const records=await fetchProfileRequests(async path=>{route=path;return{ok:true,status:200,json:async()=>({success:true,requests:[...snapshots,{_id:'trace',newData:{requestType:'DEMISE_REPORT'}}]})};});
  assert.equal(route,'/user/update-requests');
  assert.deepEqual(records,snapshots);
  const index=indexUpdateRequests(records);
  assert.equal(filterReviewIndex(index.PROFILE_UPDATES,'','ALL').length,5);
  for(const record of snapshots) assert.deepEqual(filterReviewIndex(index.PROFILE_UPDATES,'',record.status),[record]);
});

test('old servers fall back to pending requests only on404 and show a history-update warning', async () => {
  const { fetchProfileRequests } = await helpers();
  const calls=[],warnings=[],pending=[{_id:'pending',status:'Pending'}];
  const records=await fetchProfileRequests(async route=>{
    calls.push(route);
    return route==='/user/update-requests'
      ? {ok:false,status:404,json:async()=>{throw Error('Old server HTML404');}}
      : {ok:true,status:200,json:async()=>({success:true,requests:pending})};
  },notice=>warnings.push(notice));
  assert.deepEqual(calls,['/user/update-requests','/user/pending-update-requests']);
  assert.deepEqual(records,pending);
  assert.match(warnings[0],/history requires a server update/);
  for(const status of [401,403,500]) {
    const routes=[];
    await assert.rejects(fetchProfileRequests(async route=>{
      routes.push(route);return{ok:false,status,json:async()=>({success:false,message:'Access or server failure'})};
    }),/Access or server failure/);
    assert.deepEqual(routes,['/user/update-requests']);
  }
});

test('processed profile and marriage requests cannot issue another mutation; pending snapshots retain safe decisions', async () => {
  const { submitProfileDecision } = await helpers();
  for(const status of ['Approved','Rejected','Partially Approved','Processed',undefined]) {
    await assert.rejects(submitProfileDecision({_id:'record',status},{houseAddress:true},{houseAddress:'Changed'},()=>assert.fail('Processed history must never send a mutation')),/Only a pending request/);
  }
  let sent;
  const request={_id:'pending',status:'Pending',oldData:{houseAddress:'Old',mobileNumber:'9999999999'},newData:{houseAddress:'New',mobileNumber:'9999999999',form_no:'Protected'}};
  await submitProfileDecision(request,{houseAddress:true},request.newData,async(route,options)=>{
    sent={route,body:JSON.parse(options.body)};return{ok:true,status:200,json:async()=>({success:true})};
  });
  assert.equal(sent.route,'/user/process-update-request/pending');
  assert.deepEqual(sent.body.approvedFields,{houseAddress:true,mobileNumber:false});
  assert.equal(Object.hasOwn(sent.body.editedData,'form_no'),false);
});
test('cached request reads preserve offline metadata and queued profile/demise decisions never invent terminal records', async () => {
  const {fetchProfileRequests,submitProfileDecision,submitDemiseDecision}=await helpers();
  const cached={source:'cache',cachedAt:'2026-11-17T07:00:00Z',pending:[{id:'outbox',resourceId:'request',route:'/user/process-update-request/request',status:'queued'}]};
  let metadata;
  const records=await fetchProfileRequests(async()=>({ok:true,status:200,json:async()=>({success:true,requests:[{_id:'request',status:'Pending'}],offline:cached})}),()=>{},value=>{metadata=value;});
  assert.equal(metadata,cached);
  assert.equal(records[0].status,'Pending');
  const queued={success:true,offline:{source:'queue',pending:[{id:'outbox',resourceId:'request',status:'queued'}]}};
  const respond=async()=>({ok:true,status:202,json:async()=>queued});
  const profile=await submitProfileDecision({_id:'request',status:'Pending',oldData:{houseAddress:'Old'},newData:{houseAddress:'New'}},{houseAddress:true},{houseAddress:'New'},respond);
  const demise=await submitDemiseDecision('report','APPROVE','',respond);
  for(const result of [profile,demise]) {
    assert.equal(result.offline.source,'queue');
    assert.equal(Object.hasOwn(result,'updateRequest'),false);
    assert.equal(Object.hasOwn(result,'user'),false);
    assert.equal(Object.hasOwn(result,'report'),false);
  }
});
