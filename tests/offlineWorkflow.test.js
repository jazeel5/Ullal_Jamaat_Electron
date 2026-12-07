const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/offlineWorkflow.js');

test('queued review metadata blocks duplicate edits without changing a server Pending status', async () => {
  const { recordWorkflow,canChangeWorkflowRecord,workflowTasks } = await helpers();
  const record={_id:'request',status:'Pending'};
  const metadata={source:'cache',cachedAt:'2026-11-17T07:00:00.000Z',pending:[{id:'queue',route:'/user/process-update-request/request',state:'queued'},{id:'other',route:'/announcement/update/notice',state:'queued'}]};
  assert.equal(recordWorkflow(record,metadata,'/user/').label,'Awaiting sync');
  assert.equal(record.status,'Pending');
  assert.equal(canChangeWorkflowRecord(record,metadata,'/user/'),false);
  assert.equal(canChangeWorkflowRecord({_id:'other',status:'Pending'},metadata,'/user/'),true);
  assert.equal(workflowTasks(metadata,'/user/').length,1);
  assert.equal(recordWorkflow(record,{pending:[{resourceId:'request',state:'conflict',message:'Already reviewed'}]}).label,'Sync needs attention');
});

test('queued responses and cache responses remain distinct from server confirmation', async () => {
  const { workflowMetadata,isQueuedResponse,addQueuedWorkflow,workflowCacheLabel }=await helpers();
  const response={offline:{source:'cache',cachedAt:'invalid'}};
  assert.equal(workflowMetadata({},response),response.offline);
  assert.equal(isQueuedResponse({success:true,offline:{source:'queue'}}),true);
  assert.equal(isQueuedResponse({success:true,offline:{source:'cache'}}),false);
  assert.equal(isQueuedResponse({success:true,aidRequest:{status:'Approved'}}),false);
  const pending=addQueuedWorkflow(null,{success:true,offline:{source:'queue',pending:{id:'queue',route:'/marriage-aid/process/request',resourceId:'request',state:'queued'}}});
  assert.equal(pending.pending.length,1);
  assert.equal(addQueuedWorkflow(pending,{offline:{source:'queue',pending:{...pending.pending[0]}}}).pending.length,1);
  assert.equal(addQueuedWorkflow(response.offline,{offline:{source:'queue',pending:pending.pending}}).source,'cache');
  assert.match(workflowCacheLabel(response.offline),/Showing saved data/);
  assert.doesNotMatch(workflowCacheLabel(response.offline),/Invalid Date/);
});

test('failed replay keeps records blocked and queue metadata does not expose unrelated module tasks', async()=>{
  const {recordWorkflow,workflowTasks,addQueuedWorkflow}=await helpers();
  assert.equal(recordWorkflow({_id:'record',status:'Pending',_offline:{state:'failed',message:'Server rejected'}},null).label,'Sync needs attention');
  const meta=addQueuedWorkflow(null,{offline:{source:'queue'}},{route:'/announcement/create',state:'queued'});
  assert.equal(workflowTasks(meta,'/announcement/').length,1);
  assert.equal(workflowTasks(meta,'/marriage-aid/').length,0);
  assert.equal(recordWorkflow({_id:'record'},{pending:[{resourceId:'record',state:'complete'}]}),null);
});

test('new and previously saved outdated decisions are recognized and scoped to their request tab', async () => {
  const { recordWorkflow, workflowTasks, needsWorkflowReview } = await helpers();
  const route = '/user/process-update-request/';
  const pending = [
    { route: route + 'marriage', status: 'conflict', code: 'HOUSEHOLD_REVIEW_OUTDATED' },
    { route: route + 'legacy', status: 'conflict', message: 'This request is based on an older household record.' },
    { route: route + 'profile', status: 'queued' },
  ];
  const tasks = workflowTasks({ pending }, '/user/', new Set(['marriage', 'legacy']));
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every(needsWorkflowReview));
  for (const _id of ['marriage', 'legacy']) {
    assert.equal(recordWorkflow({ _id }, { pending }).label, 'Household changed');
  }
  assert.equal(recordWorkflow({ _id: 'profile' }, { pending }).label, 'Awaiting sync');
});
