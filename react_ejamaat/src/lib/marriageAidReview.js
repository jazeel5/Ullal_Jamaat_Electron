import { apiFetch } from './apiClient.js';
import { readReviewResponse } from './requestLifecycle.js';
import { recordWorkflow } from './offlineWorkflow.js';

export const FIXED_MARRIAGE_AID_AMOUNT = 12000;
const normalizeName = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
const documentUrl = value => typeof value === 'string' && /^(https?:\/\/|data:(image\/|application\/pdf;))/i.test(value) ? value : '';
export const isPdfDocument = value => typeof value === 'string' && (/^data:application\/pdf[;,]/i.test(value) || /\.pdf(?:[?#]|$)/i.test(value));
export const formatAidMoney = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }) : 'Not provided';

export function marriageAidDocuments(request) {
  const members = Array.isArray(request.user_id?.members) ? request.user_id.members : [];
  const applicants = members.filter(member => normalizeName(member.fullName) === normalizeName(request.applicantName));
  const brides = members.filter(member => request.memberId ? String(member._id) === String(request.memberId) : normalizeName(member.fullName) === normalizeName(request.memberName));
  const saved = {
    applicantAadhaarDoc: applicants.length === 1 ? documentUrl(applicants[0].aadhaarCardDoc) : '',
    brideAadhaarDoc: brides.length === 1 ? documentUrl(brides[0].aadhaarCardDoc) : '',
  };
  return [
    ['applicantAadhaarDoc', 'Applicant Aadhaar', true],
    ['groomAadhaarDoc', 'Groom Aadhaar', true],
    ['brideAadhaarDoc', 'Bride Aadhaar', true],
    ['invitationCardDoc', 'Marriage invitation', false],
  ].map(([field, label, required]) => {
    const attached = documentUrl(request[field]);
    const url = attached || saved[field] || '';
    return { field, label, required, url, pdf: isPdfDocument(url), fromHousehold: !!url && url === saved[field] };
  });
}

export function aidDecisionPayload(request, status, rejectionReason = '') {
  if (!request?._id || request.status !== 'Pending' || recordWorkflow(request)) throw new Error('Only a pending application without a queued decision can be reviewed. Refresh the requests and try again.');
  if (status === 'Approved') {
    return { status, approvedAmount: FIXED_MARRIAGE_AID_AMOUNT };
  }
  if (status !== 'Rejected' || !rejectionReason.trim()) throw new Error('Enter a rejection reason.');
  return { status, rejectionReason: rejectionReason.trim() };
}

export async function fetchMarriageAidRequests(fetchImpl = apiFetch, onOffline = () => {}) {
  const response = await fetchImpl('/marriage-aid/all-requests');
  const data = await readReviewResponse(response, 'Could not load marriage aid requests. Please retry.');
  if (!Array.isArray(data.requests)) throw new Error('The server returned an incomplete assistance list. Please retry.');
  onOffline(data.offline || null);
  return data.requests;
}

export async function submitAidDecision(request, status, rejectionReason = '', fetchImpl = apiFetch) {
  const payload = aidDecisionPayload(request, status, rejectionReason);
  const response = await fetchImpl(`/marriage-aid/process/${encodeURIComponent(request._id)}`, { method: 'POST', body: JSON.stringify(payload) });
  return readReviewResponse(response, 'Could not process this application.');
}

export const refreshedAidSelection = (requests, selectedId) => requests.find(request => request._id === selectedId) || requests[0] || null;
