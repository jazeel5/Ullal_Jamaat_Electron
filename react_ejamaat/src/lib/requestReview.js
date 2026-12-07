import { matchesSearchTerms, normalizeSearch, searchTerms } from './recordSearch.js';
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

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
export function requestSpouses(member) {
  const spouses = member?.spouseDetails;
  return Array.isArray(spouses) ? spouses.filter(isRecord) : isRecord(spouses) ? [spouses] : [];
}

export function compareRequestMembers(request) {
  const submitted = request?.newData?.members;
  if (!Array.isArray(submitted)) return [];
  const baseline = request.oldData?.members;
  const previousMembers = Array.isArray(baseline) ? baseline.filter(isRecord) : [];
  const remaining = new Set(previousMembers);
  const submittedIds = new Set(submitted.map(memberId).filter(Boolean));
  const legacyCandidates = previousMembers.map(member => submittedIds.has(memberId(member)) ? null : member);
  const comparisons = [];

  for (const [index, member] of submitted.entries()) {
    if (!isRecord(member)) continue;
    const matches = memberId(member) ? previousMembers : legacyCandidates;
    const match = previousRequestMember(matches, member, index);
    const previous = remaining.has(match) ? match : undefined;
    remaining.delete(previous);
    const olderSpouses = requestSpouses(previous);
    const spouses = requestSpouses(member).filter(spouse => {
      const matchIndex = olderSpouses.findIndex(old => !changed(old, spouse));
      if (matchIndex === -1) return true;
      olderSpouses.splice(matchIndex, 1);
      return false;
    });
    const marriage = spouses.length > 0 ||
      (Boolean(previous) && previous.maritalStatus !== 'Married' && member.maritalStatus === 'Married') ||
      Boolean(member.marriageCertificateDoc && changed(previous?.marriageCertificateDoc, member.marriageCertificateDoc));
    const demise = (member.status === 'Deceased' && previous?.status !== 'Deceased') ||
      (member.deathCertificateDoc && changed(previous?.deathCertificateDoc, member.deathCertificateDoc)) ||
      (member.dateOfDeath && changed(previous?.dateOfDeath, member.dateOfDeath));
    const type = !previous && baseline !== undefined ? 'added' : marriage ? 'marriage' : demise ? 'demise'
      : changed(previous, member) ? 'updated' : 'unchanged';
    comparisons.push({ index, member, previous, type, spouses, marriage, demise });
  }

  for (const previous of remaining) {
    comparisons.push({ index: null, previous, type: 'removed', spouses: [] });
  }
  return comparisons;
}

export const requestMemberName = ({ member, previous }) => member?.fullName || previous?.fullName || 'Unnamed member';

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
export function requestReviewKind(request, comparisons) {
  const explicit = request?.requestType || request?.newData?.requestType;
  if (['DEMISE_REPORT', 'DEATH_NOTIFICATION'].includes(explicit)) return 'DEATH_CERTIFICATE';
  if (explicit === 'MARRIAGE_REGISTRATION') return 'MARRIAGE_REGISTRATION';
  if (explicit === 'PROFILE_UPDATE') return 'PROFILE_UPDATES';
  const members = comparisons ?? compareRequestMembers(request);
  if (members.some(member => member.marriage)) return 'MARRIAGE_REGISTRATION';
  return members.some(member => member.demise) ? 'DEATH_CERTIFICATE' : 'PROFILE_UPDATES';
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
  for (const entry of indexReviewRequests(requests)) {
    const { request } = entry;
    const comparisons = compareRequestMembers(request);
    const kind = requestReviewKind(request, comparisons);
    // A registration can use a full roster snapshot with the registrant anywhere in it.
    const affected = comparisons.filter(member => member.type !== 'unchanged');
    const members = kind === 'MARRIAGE_REGISTRATION'
      ? [...affected.filter(member => member.marriage), ...affected.filter(member => !member.marriage)]
      : affected;
    const fields = profileReviewFields(request).filter(field => field !== 'members' && changed(request.oldData?.[field], request.newData[field]));
    const names = members.flatMap(member => [requestMemberName(member), ...member.spouses.map(spouse => spouse.fullName)]);
    groups[kind].push({ ...entry, fields, members, comparisons, searchValues: [...entry.searchValues, ...names.map(normalizeSearch)] });
  }
  return groups;
}

export function filterReviewIndex(entries, query = '', status = 'ALL') {
  const terms = searchTerms(query);
  return entries.filter(entry => (status === 'ALL' || entry.status === status) &&
    matchesSearchTerms(terms, entry.searchValues)).map(entry => entry.request);
}
