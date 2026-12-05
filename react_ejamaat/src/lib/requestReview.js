import { matchesSearchTerms, searchTerms } from './recordSearch.js';
import { requestSearchValues } from './requestPagination.js';
import { recordWorkflow } from './offlineWorkflow.js';

const internalKeys = new Set(['_id', '__v', 'createdAt', 'updatedAt']);
// Matches the profile-review API's allowed top-level fields. Protected record
// metadata from older full snapshots is never sent back as an editable change.
export const PROFILE_REVIEW_FIELDS = [
  'doorNumber', 'houseOwnerName', 'relationType', 'fatherOrHusbandName',
  'mobileNumber', 'houseAddress', 'houseOwnership', 'agreementExpDate',
  'totalYearsOfResidence', 'rationCard', 'rationCardDoc', 'waterSupply',
  'electricity', 'washroom', 'members',
];
const memberId = member => String(member?._id || member?.memberId || '');
const memberIdentity = member => [member?.fullName, member?.dateOfBirth].map(value => String(value || '').trim().toLocaleLowerCase()).join('|');
export function previousRequestMember(oldMembers, member, index) {
  const records = Array.isArray(oldMembers) ? oldMembers : [];
  const id = memberId(member);
  if (id) return records.find(record => memberId(record) === id);
  const identity = memberIdentity(member);
  const matches = identity !== '|' ? records.filter(record => memberIdentity(record) === identity) : [];
  if (matches.length === 1) return matches[0];
  const previous = records[index];
  return previous && !memberId(previous) && identity === '|' ? previous : undefined;
}
function normalized(value) {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).filter(key => !internalKeys.has(key)).sort().map(key => [key, normalized(value[key])]));
  return typeof value === 'string' ? value.trim() : value ?? '';
}
const changed = (left, right) => JSON.stringify(normalized(left)) !== JSON.stringify(normalized(right));
export function changedRequestFields(request) {
  return Object.keys(request?.newData || {}).filter(field => field !== 'requestType' && changed(request?.oldData?.[field], request.newData[field]));
}
export function profileReviewFields(request) {
  return Object.keys(request?.newData || {}).filter(field => PROFILE_REVIEW_FIELDS.includes(field));
}
export function profileReviewPayload(request, decisions = {}, editedData = request?.newData || {}) {
  const changedFields = new Set(changedRequestFields(request));
  const requestedFields = profileReviewFields(request);
  const approvedFields = Object.fromEntries(requestedFields.map(field => [field,
    typeof decisions[field] === 'boolean' ? decisions[field] : changedFields.has(field),
  ]));
  const editable = [...PROFILE_REVIEW_FIELDS, 'rationCardPublicId'];
  return {
    approvedFields,
    editedData: JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(editedData).filter(([field]) => editable.includes(field))))),
  };
}
export const canReviewRequest = request => request?.status === 'Pending' && !recordWorkflow(request);

export function profileReviewDraft(request) {
  const draft = profileReviewPayload(request);
  if (canReviewRequest(request)) return draft;
  const choices = request?.approvedFields || {};
  draft.approvedFields = Object.fromEntries(profileReviewFields(request).flatMap(field => {
    if (typeof choices[field] === 'boolean') return [[field, choices[field]]];
    if (request?.status === 'Approved') return [[field, true]];
    if (request?.status === 'Rejected') return [[field, false]];
    return [];
  }));
  return draft;
}

export function profileDecisionLabel(request, field) {
  const choice = request?.approvedFields?.[field];
  if (choice === true || (choice === undefined && request?.status === 'Approved')) return 'Approved';
  if (choice === false || (choice === undefined && request?.status === 'Rejected')) return 'Rejected';
  return 'Reviewed';
}
export function requestReviewKind(request) {
  const explicit = request?.requestType || request?.newData?.requestType;
  if (['DEMISE_REPORT', 'DEATH_NOTIFICATION'].includes(explicit)) return 'DEATH_CERTIFICATE';
  if (explicit === 'MARRIAGE_REGISTRATION') return 'MARRIAGE_REGISTRATION';
  if (explicit === 'PROFILE_UPDATE') return 'PROFILE_UPDATES';
  const newMembers = Array.isArray(request?.newData?.members) ? request.newData.members : [];
  const oldMembers = Array.isArray(request?.oldData?.members) ? request.oldData.members : [];
  let demise = false;
  for (const [index, member] of newMembers.entries()) {
    const previous = previousRequestMember(oldMembers, member, index);
    const spouses = Array.isArray(member.spouseDetails) ? member.spouseDetails : [];
    if ((spouses.length > 0 && changed(previous?.spouseDetails || [], spouses)) ||
      (previous && previous.maritalStatus !== 'Married' && member.maritalStatus === 'Married') ||
      (member.marriageCertificateDoc && changed(previous?.marriageCertificateDoc, member.marriageCertificateDoc))) return 'MARRIAGE_REGISTRATION';
    if ((member.status === 'Deceased' && previous?.status !== 'Deceased') ||
      (member.deathCertificateDoc && changed(previous?.deathCertificateDoc, member.deathCertificateDoc)) ||
      (member.dateOfDeath && changed(previous?.dateOfDeath, member.dateOfDeath))) demise = true;
  }
  return demise ? 'DEATH_CERTIFICATE' : 'PROFILE_UPDATES';
}

export function requestsForReviewTab(tab, updates = [], aid = []) {
  if (tab === 'MARRIAGE_AID') return Array.isArray(aid) ? aid : [];
  const kind = ['PROFILE_UPDATES','MARRIAGE_REGISTRATION','DEATH_CERTIFICATE'].includes(tab) ? tab : 'PROFILE_UPDATES';
  return (Array.isArray(updates) ? updates : []).filter(request => requestReviewKind(request) === kind);
}

export function indexReviewRequests(requests = []) {
  return (Array.isArray(requests) ? requests : []).map(request => ({
    request,
    status: request.status || 'Pending',
    searchValues: requestSearchValues(request),
  }));
}

// Build this index when fetched records change, rather than diffing full member
// snapshots again for each search, page change, or dialog input update.
export function indexUpdateRequests(requests = []) {
  const groups = { PROFILE_UPDATES: [], MARRIAGE_REGISTRATION: [], DEATH_CERTIFICATE: [] };
  for (const entry of indexReviewRequests(requests)) groups[requestReviewKind(entry.request)].push(entry);
  return groups;
}

export function filterReviewIndex(entries, query = '', status = 'ALL') {
  const terms = searchTerms(query);
  return entries.filter(entry => (status === 'ALL' || entry.status === status) &&
    matchesSearchTerms(terms, entry.searchValues)).map(entry => entry.request);
}
