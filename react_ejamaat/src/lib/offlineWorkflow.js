const pendingStates = new Set(['queued', 'pending', 'syncing', 'blocked', 'conflict', 'failed']);
const attentionStates = new Set(['blocked', 'conflict', 'failed']);

export function workflowMetadata(data, response) {
  const value = data?.offline || response?.offline;
  return value && typeof value === 'object' ? value : null;
}

export const isQueuedResponse = data => data?.offline?.source === 'queue';

export function workflowTasks(metadata, routePrefix = '') {
  const pending = metadata?.pending;
  const items = Array.isArray(pending) ? pending : pending && typeof pending === 'object' ? [pending] : [];
  return items.filter(item => item && typeof item === 'object' &&
    pendingStates.has(item.state || item.status || 'queued') &&
    (!routePrefix || !item.route || item.route.replace(/^\/?api\//, '/').startsWith(routePrefix)));
}

const resourceId = item => String(item.resourceId || item.entityId || item.targetId || (item.route && /\/(?:process|update|delete|process-update-request)\/([^/?]+)(?:\?|$)/.exec(item.route)?.[1]) || '');

export function recordWorkflow(record, metadata, routePrefix = '') {
  const own = record?._offline;
  const task = workflowTasks(metadata, routePrefix).find(item => resourceId(item) === String(record?._id || ''));
  const value = task || (own && typeof own === 'object' ? own : null);
  if (!value || !pendingStates.has(value.state || value.status || 'queued')) return null;
  const state = value.state || value.status || 'queued';
  return { ...value, state, label: attentionStates.has(state) ? 'Sync needs attention' : 'Awaiting sync' };
}

export const canChangeWorkflowRecord = (record, metadata, prefix) => !recordWorkflow(record, metadata, prefix);

export function addQueuedWorkflow(metadata, result, fallback) {
  if (!isQueuedResponse(result)) return metadata;
  const queued = workflowTasks(result.offline);
  const items = queued.length ? queued : [{ ...fallback, state: 'queued' }];
  const previous = workflowTasks(metadata);
  const replace = new Set(items.map(item => item.id || `${item.route || ''}|${resourceId(item)}`));
  return { ...metadata, ...result.offline, pending: [...previous.filter(item => !replace.has(item.id || `${item.route || ''}|${resourceId(item)}`)), ...items] };
}

export function workflowCacheLabel(metadata) {
  if (metadata?.source !== 'cache') return '';
  const date = new Date(metadata.cachedAt);
  const saved = metadata.cachedAt && Number.isFinite(date.getTime()) ? ` Last saved ${date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : '';
  return `Showing saved data from this desktop.${saved} Reconnect and sync to check the latest records.`;
}

export const workflowEvent = 'offline-data-changed';
