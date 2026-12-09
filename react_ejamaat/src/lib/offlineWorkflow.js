const pendingStates = new Set(['queued', 'pending', 'syncing', 'blocked', 'conflict', 'failed']);
const attentionStates = new Set(['blocked', 'conflict', 'failed']);

export function workflowMetadata(data, response) {
  const value = data?.offline || response?.offline;
  return value && typeof value === 'object' ? value : null;
}

export const isQueuedResponse = data => data?.offline?.source === 'queue';

export function workflowTasks(metadata, routePrefix = '', recordIds) {
  const pending = metadata?.pending;
  const items = Array.isArray(pending) ? pending : pending && typeof pending === 'object' ? [pending] : [];
  return items.filter(item => item && typeof item === 'object' &&
    pendingStates.has(item.state || item.status || 'queued') &&
    (!recordIds || recordIds.has(resourceId(item))) &&
    (!routePrefix || !item.route || item.route.replace(/^\/?api\//, '/').startsWith(routePrefix)));
}

const resourceId = item => String(item.resourceId || item.entityId || item.targetId || (item.route && /\/(?:process|update|delete|process-update-request)\/([^/?]+)(?:\?|$)/.exec(item.route)?.[1]) || '');

export const needsWorkflowReview = task => attentionStates.has(task?.state || task?.status);

export const isOutdatedHouseholdReview = task => task?.code === 'HOUSEHOLD_REVIEW_OUTDATED' ||
  /based on an older household record|household details changed after this request/i.test(task?.message || '');
export const isDuplicateMarriageReview = task => task?.code === 'DUPLICATE_MARRIAGE_REGISTRATION';

export function recordWorkflow(record, metadata, routePrefix = '') {
  const own = record?._offline;
  const task = workflowTasks(metadata, routePrefix).find(item => resourceId(item) === String(record?._id || ''));
  const value = task || (own && typeof own === 'object' ? own : null);
  if (!value || !pendingStates.has(value.state || value.status || 'queued')) return null;
  const state = value.state || value.status || 'queued';
  const label = isDuplicateMarriageReview(value) ? 'Duplicate registration' : isOutdatedHouseholdReview(value) ? 'Household changed' : needsWorkflowReview(value) ? 'Sync needs attention' : 'Awaiting sync';
  return { ...value, state, label };
}

export const canChangeWorkflowRecord = (record, metadata, prefix) => !recordWorkflow(record, metadata, prefix);

export function addQueuedWorkflow(metadata, result, fallback) {
  if (!isQueuedResponse(result)) return metadata;
  const queued = workflowTasks(result.offline);
  const items = queued.length ? queued : [{ ...fallback, state: 'queued' }];
  const previous = workflowTasks(metadata);
  const routeKey = item => `${item.route || ''}|${resourceId(item)}`;
  const routes = new Set(items.map(routeKey));
  const ids = new Set(items.map(item => item.id).filter(Boolean));
  return { ...result.offline, ...metadata, pending: [...previous.filter(item => !ids.has(item.id) && !routes.has(routeKey(item))), ...items] };
}

export function workflowCacheLabel(metadata) {
  if (metadata?.source !== 'cache') return '';
  const date = new Date(metadata.cachedAt);
  const saved = metadata.cachedAt && Number.isFinite(date.getTime()) ? ` Last saved ${date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : '';
  return `Showing saved data from this desktop.${saved} Reconnect and sync to check the latest records.`;
}

export const workflowEvent = 'offline-data-changed';
