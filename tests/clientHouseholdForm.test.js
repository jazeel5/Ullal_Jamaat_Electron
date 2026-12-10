const { test } = require('node:test');
const assert = require('node:assert/strict');
const helpers=()=>import('../react_ejamaat/src/lib/clientHouseholdForm.js');
const valid=()=>({_id:'household',kariya_id:'kariya',mohalla_id:'mohalla',doorNumber:'QA-20',houseOwnerName:'Test household',houseAddress:'Test address',mobileNumber:'7000000000',totalYearsOfResidence:0,members:[{_id:'member-a',fullName:'Test member',gender:'Female',relationToOwner:'Family Head',dateOfBirth:'2000-01-01',annualIncome:0}]});
test('household wizard validates the current section without blocking optional legacy details',async()=>{
  const {validateHouseholdDraft}=await helpers();
  assert.equal(validateHouseholdDraft(valid()),null);
  assert.equal(validateHouseholdDraft({...valid(),members:[]},{step:0}),null);
  assert.equal(validateHouseholdDraft({...valid(),houseAddress:''},{step:1}),null);
  assert.equal(validateHouseholdDraft({...valid(),mobileNumber:'123'},{step:0}).field,'mobileNumber');
  assert.equal(validateHouseholdDraft({...valid(),totalYearsOfResidence:'Infinity'}).field,'totalYearsOfResidence');
});
test('member validation returns the exact member page for invalid data',async()=>{
  const {validateHouseholdDraft}=await helpers();
  const draft=valid(); draft.members.push({...draft.members[0],_id:'member-b',gender:'Other'});
  assert.deepEqual(validateHouseholdDraft(draft),{message:'Choose Male or Female for member 2.',field:'gender',step:1,memberIndex:1});
  draft.members[1].gender='Male'; draft.members[1].dateOfBirth='2026-02-30';
  assert.equal(validateHouseholdDraft(draft,{today:'2026-11-16'}).field,'dateOfBirth');
  draft.members[1].dateOfBirth='2026-11-17';
  assert.equal(validateHouseholdDraft(draft,{today:'2026-11-16'}).field,'dateOfBirth');
  draft.members[1].dateOfBirth='1000-01-01';
  assert.equal(validateHouseholdDraft(draft).field,'dateOfBirth');
  draft.members[1].dateOfBirth='2000-01-01'; draft.members[1].annualIncome='NaN';
  assert.equal(validateHouseholdDraft(draft).field,'annualIncome');
});
test('upload preparation cannot mutate the editable household or member document state',async()=>{
  const {cloneHouseholdDraft}=await helpers();
  class TestFile { constructor(){this.type='application/pdf';this.size=100;} }
  const file=new TestFile(), draft=valid(); draft.members[0].aadhaarCardDoc=file;
  const payload=cloneHouseholdDraft(draft);
  assert.equal(payload.members[0].aadhaarCardDoc,file);
  payload.members[0].aadhaarCardDoc='saved-document.pdf'; payload.members[0].fullName='Changed';
  assert.equal(draft.members[0].aadhaarCardDoc,file); assert.equal(draft.members[0].fullName,'Test member');
});
test('offline saves resolve this household rather than the first unrelated pending record',async()=>{
  const {savedHouseholdRecord,assertHouseholdSaved,createOfflineHouseholdId}=await helpers();
  const right={_id:'current'};
  assert.equal(savedHouseholdRecord({success:true,updatedData:[{_id:'unrelated'},right]},'current'),right);
  assert.throws(()=>savedHouseholdRecord({success:false,error:'disk failed'},'current'),/disk failed/);
  assert.throws(()=>savedHouseholdRecord({success:true,updatedData:[{_id:'other'}]},'current'),/this household/);
  assert.throws(()=>assertHouseholdSaved({success:false,message:'Duplicate mobile'}),/Duplicate mobile/);
  assert.throws(()=>assertHouseholdSaved({message:'Missing success'}),/Missing success/);
  assert.match(createOfflineHouseholdId({getRandomValues:bytes=>bytes.fill(15)}),/^[a-f0-9]{24}$/);
});
test('retrying an offline household save replaces its cached rows and keeps neighbouring households',async()=>{
  const { replaceCachedHouseholdRows } = await helpers();
  const old = [{_id:'other'}, {_id:'current'}, {familyData:{_id:'current'}}];
  const draft = {_id:'current',houseOwnerName:'Updated'};
  const merged = replaceCachedHouseholdRows(old, draft._id, [draft]);
  assert.deepEqual(merged, [{_id:'other'},draft]);
  assert.deepEqual(replaceCachedHouseholdRows(merged, draft._id, [draft]), merged);
});
test('documents are checked before uploads or IPC writes',async()=>{
  const {householdDocumentError}=await helpers();
  assert.equal(householdDocumentError('saved-document.pdf'),'');
  assert.equal(householdDocumentError({type:'application/pdf',size:100}), '');
  assert.match(householdDocumentError({type:'text/html',size:100}),/JPG/);
  assert.match(householdDocumentError({type:'image/png',size:6*1024*1024}),/5 MB/);
});
test('browser requests use full authenticated API payloads and preserve document mappings without old deletion hints',async()=>{
  const {householdApiRequest}=await helpers();
  const draft=valid(); draft.rationCardDoc='https://files.test/ration.pdf'; draft.rationCardPublicIdOld='old-ration'; draft.members[0].aadhaarCardDoc='https://files.test/id.pdf'; draft.members[0].aadhaarCardPublicIdOld='old-id';
  const insert=householdApiRequest(draft);
  assert.equal(insert.route,'/user/insert'); assert.equal(insert.method,'POST');
  assert.deepEqual(insert.body.uploadedFiles.map(file=>file.identifier),['rationCardDoc','member_0']);
  const edit=householdApiRequest(draft,'household');
  assert.equal(edit.route,'/user/edit/household'); assert.equal(edit.method,'PUT');
  assert.equal(edit.body.rationCardDoc.url,draft.rationCardDoc);
  assert.equal('rationCardPublicIdOld' in edit.body,false);
  assert.equal('aadhaarCardPublicIdOld' in edit.body.members[0],false);
  assert.equal(draft.rationCardPublicIdOld,'old-ration');
});
test('cached summary writes finish before success and failures are not accepted as truthy results',async()=>{
  const {saveHouseholdCacheFiles}=await helpers();
  const seen=[];
  assert.equal(await saveHouseholdCacheFiles(async(channel,args)=>{seen.push([channel,args.fileName]);return '/cache/file.json';},['familyDetail','Population'],[[1],[2]]),true);
  assert.deepEqual(seen,[['save-json','familyDetail'],['save-json','Population']]);
  await assert.rejects(saveHouseholdCacheFiles(async()=>({success:false}),['familyDetail'],[[]]),/could not be saved/);
  await assert.rejects(saveHouseholdCacheFiles(async()=>{throw new Error('disk full');},['familyDetail'],[[]]),/disk full/);
});
test('valid typed numeric values and zero reach the native database as numbers without mutating the draft',async()=>{
  const {prepareHouseholdSubmission}=await helpers();
  const draft=valid(); draft.totalYearsOfResidence='0'; draft.members[0].annualIncome='25000'; draft.mobileNumber=' 7000000000 ';
  const payload=prepareHouseholdSubmission(draft);
  assert.equal(payload.totalYearsOfResidence,0); assert.equal(payload.members[0].annualIncome,25000); assert.equal(payload.mobileNumber,'7000000000');
  assert.equal(draft.totalYearsOfResidence,'0'); assert.equal(draft.members[0].annualIncome,'25000');
});
test('new households and missing optional edit values use independent blank defaults',async()=>{
  const {emptyHouseholdDraft}=await helpers();
  const first=emptyHouseholdDraft(),second=emptyHouseholdDraft();
  first.members[0].fullName='Changed';
  assert.equal(second.members[0].fullName,''); assert.equal(second.members[0].relationToOwner,'Family Head'); assert.equal(second.rationCardDoc,'');
});
test('a new household must fill every field the server requires, on the tab that holds it',async()=>{
  const {validateHouseholdDraft,prepareHouseholdSubmission}=await helpers();
  const draft=valid(); delete draft._id; delete draft.members[0]._id;
  Object.assign(draft,{relationType:'',fatherOrHusbandName:'Parent',houseOwnership:'Owned',rationCard:'APL',waterSupply:'',electricity:'Yes'});
  assert.equal(validateHouseholdDraft(draft).field,'relationType');
  draft.relationType='Self';
  assert.equal(validateHouseholdDraft(draft).field,'sayyedOrMalabari');
  Object.assign(draft.members[0],{sayyedOrMalabari:'Malabari',voterId:'No',voterListName:'No'});
  assert.equal(validateHouseholdDraft(draft).field,'aadhaarCard');
  draft.members[0].aadhaarCard='Yes';
  assert.equal(validateHouseholdDraft(draft),null);
  const payload=prepareHouseholdSubmission(draft);
  assert.equal('waterSupply' in payload,false); assert.equal(payload.electricity,'Yes');
});
