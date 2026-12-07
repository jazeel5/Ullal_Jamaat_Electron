import { canReviewRequest, profileReviewPayload } from './requestReview.js';
import { workflowMetadata } from './offlineWorkflow.js';

export async function readReviewResponse(response, fallback) {
  let data;
  try { data = await response.json(); } catch {
    throw Object.assign(new Error(fallback), { status: response.status });
  }
  const offline = workflowMetadata(data, response);
  if (!response.ok || data?.success !== true) {
    throw Object.assign(new Error(data?.message || fallback), { status: response.status, code: data?.code, offline });
  }
  return offline ? { ...data, offline } : data;
}

export function applyReviewRecord(records, confirmed) {
  return records.map(record => {
    if (String(record._id) !== String(confirmed._id)) return record;
    const next = { ...record, ...confirmed };
    for (const field of ['user_id', 'kariya_id', 'mohalla_id']) {
      if (record[field]?._id && String(record[field]._id) === confirmed[field]) next[field] = record[field];
    }
    return next;
  });
}

// Each module can remain usable when another module is unavailable.
export async function loadReviewInbox(loaders, onSettled = () => {}) {
  const names = Object.keys(loaders);
  const results = await Promise.allSettled(names.map(name => Promise.resolve().then(loaders[name]).then(
    records => { onSettled(name, { records }); return records; },
    error => { onSettled(name, { error }); throw error; },
  )));
  const lists = {}, errors = [];
  results.forEach((result, index) => {
    const name = names[index];
    if (result.status === 'fulfilled') lists[name] = result.value;
    else errors.push(`${name}: ${result.reason?.message || 'Could not load requests.'}`);
  });
  return { lists, errors };
}

export async function refreshReviewConflict(error, refresh) {
  if (error?.status !== 409) return false;
  try { await refresh(); } catch { /* Keep the original decision error visible. */ }
  return true;
}

export function isDemiseReportTrace(request) {
  return request?.newData?.requestType === 'DEMISE_REPORT';
}

export async function fetchProfileRequests(request, onWarning = () => {}, onOffline = () => {}) {
  let response = await request('/user/update-requests');
  const pendingOnly = response.status === 404;
  if (pendingOnly) response = await request('/user/pending-update-requests');
  const data = await readReviewResponse(response, 'Could not load household requests. Please retry.');
  if (!Array.isArray(data.requests)) throw new Error('The server returned an incomplete request list. Please retry.');
  if (pendingOnly) onWarning('Full request history requires a server update. Pending requests are shown.');
  onOffline(data.offline || null);
  return data.requests.filter(item => !isDemiseReportTrace(item));
}

export async function submitProfileDecision(record, decisions, editedData, request) {
  if (!record?._id || !canReviewRequest(record)) throw new Error('Only a pending request can be reviewed. Refresh the list before continuing.');
  const response = await request(`/user/process-update-request/${encodeURIComponent(record._id)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profileReviewPayload(record, decisions, editedData)),
  });
  return readReviewResponse(response, 'Could not process this request.');
}

export function demiseDecisionPayload(action, rejectionReason = '') {
  if (!['APPROVE', 'REJECT'].includes(action)) throw new Error('Choose Approve or Reject.');
  if (typeof rejectionReason !== 'string' || rejectionReason.trim().length > 2000) throw new Error('Keep the rejection note within 2,000 characters.');
  const reason = rejectionReason.trim();
  return { action, ...(action === 'REJECT' && reason ? { rejectionReason: reason } : {}) };
}

export async function submitDemiseDecision(reportId, action, rejectionReason, request) {
  if (!reportId) throw new Error('Choose a demise report to review.');
  const response = await request(`/demise-report/process/${encodeURIComponent(reportId)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(demiseDecisionPayload(action, rejectionReason)),
  });
  return readReviewResponse(response, 'Could not process this report.');
}
