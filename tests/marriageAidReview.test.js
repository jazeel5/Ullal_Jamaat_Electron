const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/marriageAidReview.js');

test('current aid documents match the mobile form and recognise PDF links with query strings', async () => {
  const { marriageAidDocuments } = await helpers();
  const docs = marriageAidDocuments({ applicantAadhaarDoc: 'https://storage.test/applicant.pdf?download=1', groomAadhaarDoc: 'https://storage.test/groom.jpg', brideAadhaarDoc: 'https://storage.test/bride.pdf#page=1', reason: 'Removed', bankDetails: {}, incomeProofDoc: 'old.jpg' });
  assert.deepEqual(docs.map(doc => doc.field), ['applicantAadhaarDoc', 'groomAadhaarDoc', 'brideAadhaarDoc', 'invitationCardDoc']);
  assert.deepEqual(docs.map(doc => doc.required), [true, true, true, false]);
  assert.equal(docs[0].pdf, true); assert.equal(docs[2].pdf, true); assert.equal(docs[1].pdf, false);
});

test('review reuses saved applicant and bride Aadhaar without guessing ambiguous identities', async () => {
  const { marriageAidDocuments } = await helpers();
  const members = [{ _id: 'applicant', fullName: 'Test Applicant', aadhaarCardDoc: 'https://storage.test/applicant.pdf' }, { _id: 'bride', fullName: 'Test Bride', aadhaarCardDoc: 'https://storage.test/bride.jpg' }];
  const request = { applicantName: ' Test  Applicant ', memberId: 'bride', user_id: { members } };
  let docs = marriageAidDocuments(request);
  assert.equal(docs[0].fromHousehold, true); assert.equal(docs[2].fromHousehold, true); assert.equal(docs[1].url, '');
  docs = marriageAidDocuments({ ...request, user_id: { members: [...members, { ...members[0], _id: 'duplicate' }] } });
  assert.equal(docs[0].url, '');
  docs = marriageAidDocuments({ ...request, memberId: 'foreign-id', memberName: 'Test Bride' });
  assert.equal(docs[2].url, '');
});

test('approval uses the fixed read-only assistance amount and rejected decisions require a reason', async () => {
  const { aidDecisionPayload, formatAidMoney } = await helpers();
  const request = { _id: 'request', status: 'Pending', requestedAmount: 12000 };
  assert.deepEqual(aidDecisionPayload(request, 'Approved'), { status: 'Approved', approvedAmount: 12000 });
  assert.deepEqual(aidDecisionPayload(request, 'Rejected', ' Needs correction '), { status: 'Rejected', rejectionReason: 'Needs correction' });
  assert.throws(() => aidDecisionPayload(request, 'Rejected', ' '));
  assert.throws(() => aidDecisionPayload({ ...request, status: 'Approved' }, 'Approved'));
  assert.deepEqual(aidDecisionPayload({ ...request, requestedAmount: 25000 }, 'Approved'), { status: 'Approved', approvedAmount: 12000 });
  assert.equal(formatAidMoney(12000), '₹12,000'); assert.equal(formatAidMoney(undefined), 'Not provided');
});

test('failed list fetches are errors rather than a misleading empty successful inbox', async () => {
  const { fetchMarriageAidRequests } = await helpers();
  await assert.rejects(fetchMarriageAidRequests(async () => ({ ok: false, json: async () => ({ success: false, message: 'Sign in again' }) })), /Sign in again/);
  assert.deepEqual(await fetchMarriageAidRequests(async () => ({ ok: true, json: async () => ({ success: true, requests: [] }) })), []);
});

test('review submissions preserve server conflict messages and use the shared API route', async () => {
  const { submitAidDecision } = await helpers();
  let sent;
  await assert.rejects(submitAidDecision({ _id: 'request', status: 'Pending', requestedAmount: 12000 }, 'Approved', '', async (route, options) => {
    sent = { route, options }; return { ok: false, json: async () => ({ success: false, code: 'DUPLICATE_MARRIAGE_AID', message: 'Assistance already exists for this bride.' }) };
  }), /Assistance already exists/);
  assert.equal(sent.route, '/marriage-aid/process/request');
  assert.deepEqual(JSON.parse(sent.options.body), { status: 'Approved', approvedAmount: 12000 });
});

test('refresh replaces the selected request with its current server record', async () => {
  const { refreshedAidSelection } = await helpers();
  const current = { _id: 'selected', status: 'Approved', approvedAmount: 12000 };
  assert.equal(refreshedAidSelection([current], 'selected'), current);
  assert.equal(refreshedAidSelection([], 'selected'), null);
  assert.equal(refreshedAidSelection([current], 'removed'), current);
});
test('cached aid lists retain queue metadata and queued decisions do not become approved locally', async()=>{
  const {fetchMarriageAidRequests,submitAidDecision,aidDecisionPayload}=await helpers();
  const offline={source:'cache',pending:[{resourceId:'aid',route:'/marriage-aid/process/aid',status:'queued'}]};
  const record={_id:'aid',status:'Pending',requestedAmount:12000};
  let metadata;
  const records=await fetchMarriageAidRequests(async()=>({ok:true,status:200,json:async()=>({success:true,requests:[record],offline})}),value=>{metadata=value;});
  assert.equal(metadata,offline);assert.equal(records[0].status,'Pending');
  const result=await submitAidDecision(record,'Approved','',async()=>({ok:true,status:202,json:async()=>({success:true,offline:{source:'queue',pending:offline.pending}})}));
  assert.equal(result.offline.source,'queue');
  assert.equal(Object.hasOwn(result,'aidRequest'),false);
  assert.equal(record.status,'Pending');
  assert.throws(()=>aidDecisionPayload({...record,_offline:{status:'queued'}},'Approved'),/queued decision/);
});
