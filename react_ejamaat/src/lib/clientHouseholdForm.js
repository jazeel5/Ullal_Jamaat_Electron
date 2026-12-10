const clean = value => String(value ?? '').trim();
const localDay = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
};
export function cloneHouseholdDraft(value) {
  if (Array.isArray(value)) return value.map(cloneHouseholdDraft);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,cloneHouseholdDraft(item)]));
  return value;
}
export function emptyHouseholdMember(relationToOwner = '') {
  return {fullName:'',gender:'',relationToOwner,religiousEducationLevel:'',academicEducationLevel:'',educationSpecialization:'',dateOfBirth:'',sayyedOrMalabari:'',religiousPrinciple:'',occupation:'',annualIncome:'',voterId:'',voterListName:'',aadhaarCard:'',maritalStatus:'',disablity:'',disablityStatus:'',aadhaarCardDoc:''};
}
export function validateHouseholdDraft(draft, {step = 'all', today = localDay()} = {}) {
  const fail = (message,field,memberIndex) => ({message,field,step:memberIndex == null ? 0 : 1,...(memberIndex == null ? {} : {memberIndex})});
  if (!draft || typeof draft !== 'object') return fail('Enter household details.','houseOwnerName');
  if (step === 'all' || step === 0) {
    for (const [field,label] of [['kariya_id','kariya'],['mohalla_id','mohalla'],['doorNumber','door number'],['houseOwnerName','household head name'],['houseAddress','house address']]) {
      if (!clean(draft[field])) return fail(`Enter the ${label}.`,field);
    }
    if (!/^\d{10}$/.test(clean(draft.mobileNumber))) return fail('Enter a valid 10-digit mobile number.','mobileNumber');
    // Saved households may predate these fields, so only new ones must fill them.
    if (!draft._id) {
      for (const [field,message] of [['relationType','Choose the relation type.'],['fatherOrHusbandName','Enter the father or husband name.'],['houseOwnership','Choose the house ownership.'],['rationCard','Choose the ration card type.']]) {
        if (!clean(draft[field])) return fail(message,field);
      }
    }
    if (clean(draft.totalYearsOfResidence) && (!Number.isFinite(Number(draft.totalYearsOfResidence)) || Number(draft.totalYearsOfResidence) < 0)) return fail('Years of residence must be a valid non-negative number.','totalYearsOfResidence');
  }
  if (step === 'all' || step === 1) {
    if (!Array.isArray(draft.members) || !draft.members.length) return fail('Add at least one household member.','members',0);
    for (const [index,member] of draft.members.entries()) {
      if (!clean(member?.fullName)) return fail(`Enter the name for member ${index+1}.`,'fullName',index);
      if (!['Male','Female'].includes(member.gender)) return fail(`Choose Male or Female for member ${index+1}.`,'gender',index);
      if (!clean(member.relationToOwner)) return fail(`Choose the relation for member ${index+1}.`,'relationToOwner',index);
      if (!member._id) {
        for (const [field,label] of [['sayyedOrMalabari','Sayyed or Malabari (Education & work)'],['voterId','Voter ID (Documents & needs)'],['voterListName','Voter List Name (Documents & needs)'],['aadhaarCard','Aadhaar Card (Documents & needs)']]) {
          if (!clean(member[field])) return fail(`Choose ${label} for member ${index+1}.`,field,index);
        }
      }
      if (clean(member.dateOfBirth)) {
        const key=clean(member.dateOfBirth).slice(0,10), date=new Date(`${key}T00:00:00Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==key || key<'1900-01-01' || key>today) return fail(`Choose a valid birth date for member ${index+1}.`,'dateOfBirth',index);
      }
      if (clean(member.annualIncome) && (!Number.isFinite(Number(member.annualIncome)) || Number(member.annualIncome)<0)) return fail(`Enter a valid non-negative annual income for member ${index+1}.`,'annualIncome',index);
    }
  }
  return null;
}
export function householdDocumentError(file) {
  if (!file || typeof file === 'string') return '';
  if (!['image/jpeg','image/png','application/pdf'].includes(file.type)) return 'Choose a JPG, PNG or PDF document.';
  if (!Number.isFinite(file.size) || file.size<=0 || file.size>5*1024*1024) return 'Choose a document smaller than 5 MB.';
  return '';
}
export function savedHouseholdRecord(result, expectedId) {
  if (result?.success !== true || !Array.isArray(result.updatedData)) throw new Error(result?.message || result?.error || 'The household could not be saved offline.');
  const found = result.updatedData.find(item => String(item?._id) === String(expectedId));
  if (!found) throw new Error('The offline save did not return this household. Please retry.');
  return found;
}
export function assertHouseholdSaved(result) {
  if (result?.success !== true) throw new Error(result?.message || result?.error || 'The household could not be saved. Please retry.');
  return result;
}
export function createOfflineHouseholdId(random = globalThis.crypto) {
  if (!random?.getRandomValues) throw new Error('Could not create a household reference. Please restart the app.');
  return Array.from(random.getRandomValues(new Uint8Array(12)),value => value.toString(16).padStart(2,'0')).join('');
}
export function householdApiRequest(draft, familyId) {
  const body=cloneHouseholdDraft(draft);
  delete body.rationCardPublicIdOld;
  body.members=(body.members || []).map(member => {
    const copy={...member}; delete copy.aadhaarCardPublicIdOld; delete copy.deathCertificatePublicIdOld; return copy;
  });
  if (familyId) {
    if (typeof body.rationCardDoc === 'string' && body.rationCardDoc) body.rationCardDoc={url:body.rationCardDoc,...(body.rationCardPublicId ? {publicId:body.rationCardPublicId} : {})};
    return {route:`/user/edit/${encodeURIComponent(familyId)}`,method:'PUT',body};
  }
  body.uploadedFiles=[];
  if (typeof body.rationCardDoc === 'string' && body.rationCardDoc) body.uploadedFiles.push({identifier:'rationCardDoc',url:body.rationCardDoc,publicId:body.rationCardPublicId});
  body.members.forEach((member,index) => {
    for (const [field,identifier,publicId] of [['aadhaarCardDoc',`member_${index}`,'aadhaarCardPublicId'],['deathCertificateDoc',`death_member_${index}`,'deathCertificatePublicId']]) {
      if (typeof member[field] === 'string' && member[field]) body.uploadedFiles.push({identifier,url:member[field],publicId:member[publicId]});
    }
  });
  return {route:'/user/insert',method:'POST',body};
}
export async function saveHouseholdCacheFiles(invoke, fileNames, records) {
  for (const [index,fileName] of fileNames.entries()) {
    const result=await invoke('save-json',{fileName,data:records[index]});
    if (typeof result !== 'string' || !result) throw new Error('The cached household summaries could not be saved.');
  }
  return true;
}
export function prepareHouseholdSubmission(draft) {
  const result=cloneHouseholdDraft(draft);
  // The server rejects a blank choice, but accepts one that is left out.
  for (const field of ['waterSupply','electricity','washroom']) {
    if (result[field] === '') delete result[field];
  }
  for (const field of ['houseOwnerName','doorNumber','houseAddress','mobileNumber','fatherOrHusbandName']) {
    if (typeof result[field] === 'string') result[field]=result[field].trim();
  }
  if (clean(result.totalYearsOfResidence)) result.totalYearsOfResidence=Number(result.totalYearsOfResidence);
  result.members=(result.members || []).map(member => ({...member,...(typeof member.fullName === 'string' ? {fullName:member.fullName.trim()} : {}),...(clean(member.annualIncome) ? {annualIncome:Number(member.annualIncome)} : {})}));
  return result;
}

export function householdPopulationRows(familyData, members) {
  return members.map(member => ({ _id: familyData._id, member, familyData }));
}

export function replaceCachedHouseholdRows(records, householdId, replacement) {
  const rows = Array.isArray(records) ? records : records ? [records] : [];
  const matches = row => String(row?._id ?? row?.familyData?._id) === String(householdId);
  const index = rows.findIndex(matches);
  if (index === -1) return rows.concat(replacement);
  return rows.slice(0, index).concat(replacement, rows.slice(index + 1).filter(row => !matches(row)));
}

export function cachedHouseholdMemberId(member, index) {
  return Array.isArray(member._id) ? member._id[index] : member._id;
}
export function emptyHouseholdDraft() {
  return {form_no:'',kariya_id:'',mohalla_id:'',doorNumber:'',houseOwnerName:'',relationType:'',fatherOrHusbandName:'',houseAddress:'',mobileNumber:'',houseOwnership:'',agreementExpDate:'',totalYearsOfResidence:'',rationCard:'',waterSupply:'',electricity:'',washroom:'',rationCardDoc:'',members:[emptyHouseholdMember('Family Head')]};
}
