const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers = () => import('../react_ejamaat/src/lib/requestReview.js');
test('unchanged marriages do not hide ordinary profile requests in the marriage tab', async () => {
  const { requestReviewKind } = await helpers();
  const married={_id:'member-a',fullName:'Test Member',maritalStatus:'Married',spouseDetails:[{fullName:'Spouse',marriageDate:'2020-01-01',idDocUrl:'saved.pdf'}]};
  assert.equal(requestReviewKind({oldData:{members:[married]},newData:{houseAddress:'New address',members:[{...married,occupation:'Teacher'}]}}),'PROFILE_UPDATES');
  const second={_id:'member-b',fullName:'Other Member'};
  assert.equal(requestReviewKind({oldData:{members:[married,second]},newData:{members:[second,married]}}),'PROFILE_UPDATES');
});
test('actual spouse and demise deltas select their appropriate review lists', async () => {
  const { requestReviewKind } = await helpers();
  const member={_id:'member-a',fullName:'Test Member',maritalStatus:'Unmarried'};
  assert.equal(requestReviewKind({oldData:{members:[member]},newData:{members:[{...member,maritalStatus:'Married',spouseDetails:[{fullName:'Spouse',marriageDate:'2026-11-20'}]}]}}),'MARRIAGE_REGISTRATION');
  const deceased={...member,status:'Deceased',dateOfDeath:'2026-11-10'};
  assert.equal(requestReviewKind({oldData:{members:[member]},newData:{members:[deceased]}}),'DEATH_CERTIFICATE');
  assert.equal(requestReviewKind({oldData:{members:[deceased]},newData:{members:[{...deceased,occupation:'Teacher'}]}}),'PROFILE_UPDATES');
  assert.equal(requestReviewKind({newData:{requestType:'DEMISE_REPORT'}}),'DEATH_CERTIFICATE');
  assert.equal(requestReviewKind({newData:{members:[null,{...member,maritalStatus:'Married',spouseDetails:[{fullName:'Spouse'}]}]}}),'MARRIAGE_REGISTRATION');
});
test('changed fields ignore metadata and compare structured values accurately', async () => {
  const { changedRequestFields,previousRequestMember } = await helpers();
  assert.deepEqual(changedRequestFields({oldData:{members:[{_id:'id',fullName:'Test',updatedAt:'old'}],houseAddress:' Street '},newData:{members:[{_id:'id',fullName:'Test',updatedAt:'new'}],houseAddress:'Street',waterSupply:{tap:true},requestType:'PROFILE_UPDATE'}}),['waterSupply']);
  assert.equal(previousRequestMember([{_id:'one',fullName:'A'},{_id:'two',fullName:'B'}],{_id:'two'},0)._id,'two');
  assert.equal(previousRequestMember([{_id:'one',fullName:'A'}],{_id:'foreign'},0),undefined);
});
test('legacy full snapshots explicitly reject unchanged stored fields without overwriting chosen decisions', async () => {
  const { profileReviewPayload, profileReviewFields } = await helpers();
  const original = { houseAddress:'Old street',mobileNumber:'9999999999',rationCard:'APL',members:[{_id:'member',fullName:'Member',annualIncome:0}],form_no:'Protected',_id:'household' };
  const request = {oldData:original,newData:{...original,houseAddress:'New street',requestType:'PROFILE_UPDATE'}};
  const initial = profileReviewPayload(request);
  assert.deepEqual(initial.approvedFields,{houseAddress:true,mobileNumber:false,rationCard:false,members:false});
  assert.deepEqual(profileReviewFields(request),['houseAddress','mobileNumber','rationCard','members']);
  assert.equal(Object.hasOwn(initial.editedData,'form_no'),false);
  assert.equal(Object.hasOwn(initial.editedData,'_id'),false);
  assert.equal(Object.hasOwn(initial.editedData,'requestType'),false);
  const rejected = profileReviewPayload(request,{houseAddress:false},initial.editedData);
  assert.deepEqual(rejected.approvedFields,{houseAddress:false,mobileNumber:false,rationCard:false,members:false});
  assert.equal(rejected.editedData.members[0]._id,'member');
  assert.equal(rejected.editedData.members[0].annualIncome,0);
  rejected.editedData.members[0].fullName='Edited';
  assert.equal(request.newData.members[0].fullName,'Member');
});
test('indexed searches preserve category/status matches without reading member snapshots again', async () => {
  const { indexUpdateRequests,indexReviewRequests,filterReviewIndex } = await helpers();
  let snapshotReads=0, searchReads=0;
  const oldMembers=[{_id:'member',fullName:'Member',occupation:'Previous'}];
  const newMembers=[{...oldMembers[0],occupation:'Teacher'}];
  const profile={_id:'profile',status:'Pending',get houseOwnerName(){searchReads++;return 'Preview Household';},get newData(){snapshotReads++;return {members:newMembers};},oldData:{members:oldMembers},applicantAadhaarDoc:'private-document'};
  const marriage={_id:'marriage',memberName:'Preview Bride',status:'Pending',oldData:{members:oldMembers},newData:{members:[{...oldMembers[0],maritalStatus:'Married',spouseDetails:[{fullName:'Groom'}]}]}};
  const demise={_id:'demise',deceasedName:'Preview Member',status:'Approved',newData:{requestType:'DEMISE_REPORT'}};
  const index=indexUpdateRequests([profile,marriage,demise]);
  assert.deepEqual(Object.fromEntries(Object.entries(index).map(([key,entries])=>[key,entries.map(entry=>entry.request._id)])),{PROFILE_UPDATES:['profile'],MARRIAGE_REGISTRATION:['marriage'],DEATH_CERTIFICATE:['demise']});
  const readsAfterIndex={snapshotReads,searchReads};
  for(const query of [' preview ','HOUSEHOLD','']) assert.deepEqual(filterReviewIndex(index.PROFILE_UPDATES,query,'Pending'),[profile]);
  assert.deepEqual(filterReviewIndex(index.PROFILE_UPDATES,'private-document'),[]);
  assert.deepEqual(filterReviewIndex(index.PROFILE_UPDATES,'','Approved'),[]);
  assert.deepEqual(filterReviewIndex(index.MARRIAGE_REGISTRATION,'bride'),[marriage]);
  assert.deepEqual(filterReviewIndex(index.DEATH_CERTIFICATE,'','Approved'),[demise]);
  assert.deepEqual({snapshotReads,searchReads},readsAfterIndex);
  const refreshed={...profile,status:'Approved',houseOwnerName:'Updated household'};
  assert.deepEqual(filterReviewIndex(indexReviewRequests([refreshed]),'updated','Approved'),[refreshed]);
  assert.deepEqual(filterReviewIndex(indexReviewRequests([]),'anything'),[]);
});

test('a member addition exposes the submitted person even after an unchanged or reordered roster', async () => {
  const { indexUpdateRequests, filterReviewIndex, requestMemberName } = await helpers();
  const head = { _id: 'head', fullName: 'Unchanged Head' };
  const sibling = { _id: 'sibling', fullName: 'Sibling' };
  const child = { fullName: 'New Member', relationToOwner: 'Daughter' };
  const request = {
    _id: 'request', status: 'Pending', oldData: { houseAddress: 'Old', members: [head, sibling] },
    newData: { houseAddress: 'New', members: [sibling, head, child] },
  };
  const { PROFILE_UPDATES: entries } = indexUpdateRequests([request]);
  assert.deepEqual(entries[0].fields, ['houseAddress']);
  assert.deepEqual(entries[0].members.map(member => [member.type, member.index, requestMemberName(member)]), [
    ['added', 2, 'New Member'],
  ]);
  assert.deepEqual(filterReviewIndex(entries, 'new member', 'Pending'), [request]);
  assert.deepEqual(filterReviewIndex(entries, 'unchanged head'), []);
});

test('marriage details identify the registrant and the submitted spouse in a legacy full roster', async () => {
  const { indexUpdateRequests, filterReviewIndex, requestMemberName } = await helpers();
  const existingSpouse = { fullName: 'Prior spouse', marriageDate: '2015-03-04', idDocUrl: 'previous.pdf' };
  const head = { _id: 'head', fullName: 'Household head', spouseDetails: [existingSpouse] };
  const registrant = { _id: 'person', fullName: 'Marriage Registrant', maritalStatus: 'Married', spouseDetails: existingSpouse };
  const newSpouse = { fullName: 'Submitted Spouse', marriageDate: '2026-11-16', idDocUrl: 'private-document.pdf' };
  const request = {
    _id: 'registration', status: 'Approved', oldData: { members: [head, registrant] },
    newData: { members: [head, { ...registrant, spouseDetails: [existingSpouse, newSpouse] }] },
  };
  const { MARRIAGE_REGISTRATION: entries } = indexUpdateRequests([request]);
  const [subject] = entries[0].members;
  assert.equal(subject.type, 'marriage');
  assert.equal(subject.index, 1);
  assert.equal(requestMemberName(subject), 'Marriage Registrant');
  assert.deepEqual(subject.spouses, [newSpouse]);
  assert.deepEqual(filterReviewIndex(entries, 'registrant submitted spouse', 'Approved'), [request]);
  assert.deepEqual(filterReviewIndex(entries, 'prior spouse'), []);
  assert.deepEqual(filterReviewIndex(entries, 'private-document'), []);
});

test('removed members retain their earlier identity and have no editable roster index', async () => {
  const { compareRequestMembers, requestMemberName } = await helpers();
  const first = { _id: 'first', fullName: 'Removed Person' };
  const second = { _id: 'second', fullName: 'Remaining Person', occupation: 'Student' };
  const comparisons = compareRequestMembers({
    oldData: { members: [first, second] },
    newData: { members: [{ ...second, occupation: 'Teacher' }] },
  });
  assert.deepEqual(comparisons.map(member => [member.type, member.index, requestMemberName(member)]), [
    ['updated', 0, 'Remaining Person'], ['removed', null, 'Removed Person'],
  ]);
});

test('an added member cannot take the identity of a later roster entry with the same name', async () => {
  const { compareRequestMembers } = await helpers();
  const existing = { _id: 'member', fullName: 'Shared Name' };
  const added = { fullName: 'Shared Name', relationToOwner: 'Child' };
  const members = compareRequestMembers({ oldData: { members: [existing] }, newData: { members: [added, existing] } });
  assert.deepEqual(members.map(member => member.type), ['added', 'unchanged']);
});
test('processed drafts display recorded outcomes without granting edit permission or inventing approvals', async () => {
  const { canReviewRequest,profileReviewDraft,profileDecisionLabel } = await helpers();
  const request={_id:'request',status:'Partially Approved',oldData:{houseAddress:'Old',mobileNumber:'9999999999'},newData:{houseAddress:'New',mobileNumber:'8888888888'},approvedFields:{houseAddress:true,mobileNumber:false}};
  assert.equal(canReviewRequest(request),false);
  assert.deepEqual(profileReviewDraft(request).approvedFields,{houseAddress:true,mobileNumber:false});
  assert.equal(profileDecisionLabel(request,'houseAddress'),'Approved');
  assert.equal(profileDecisionLabel(request,'mobileNumber'),'Rejected');
  const legacy={...request,status:'Processed',approvedFields:{}};
  assert.deepEqual(profileReviewDraft(legacy).approvedFields,{});
  assert.equal(profileDecisionLabel(legacy,'houseAddress'),'Reviewed');
  assert.equal(canReviewRequest({...request,status:'Pending'}),true);
  assert.equal(profileDecisionLabel({...legacy,status:'Rejected'},'houseAddress'),'Rejected');
  assert.equal(profileDecisionLabel({...legacy,status:'Approved'},'houseAddress'),'Approved');
  assert.equal(profileReviewDraft(request).editedData.houseAddress,'New');
});
test('a queued or conflicted pending request is read-only until synchronization resolves',async()=>{
  const {canReviewRequest}=await helpers();
  assert.equal(canReviewRequest({_id:'request',status:'Pending',_offline:{status:'queued'}}),false);
  assert.equal(canReviewRequest({_id:'request',status:'Pending',_offline:{status:'conflict',message:'Changed on server'}}),false);
  assert.equal(canReviewRequest({_id:'request',status:'Pending',_offline:{status:'complete'}}),true);
});
