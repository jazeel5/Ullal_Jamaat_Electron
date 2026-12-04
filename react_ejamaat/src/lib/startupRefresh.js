const datasetFields = {
  getallfamily: 'allFamily',
  getkariyas: 'allkariya',
  getmohallas: 'allmohalla',
  getallmember: 'allpopulation',
};
const records = value => Array.isArray(value) && value.every(item => item && typeof item === 'object' && !Array.isArray(item));

export function desktopDataset(response, method) {
  const field=datasetFields[method];
  if (!field) throw new Error('This desktop dataset is unavailable.');
  if (response?.success !== true) throw new Error(response?.message || 'Could not refresh the desktop records. Please retry.');
  if (!Object.hasOwn(response,field)) throw new Error('The desktop returned incomplete records. Please retry.');
  const value=response[field];
  if (method === 'getmohallas') {
    // The desktop aggregation returns null when no mohallas exist.
    if (value === null) return {mohallaData:[]};
    if (!value || typeof value !== 'object' || Array.isArray(value) || !records(value.mohallaData)) throw new Error('The desktop returned invalid mohalla records. Please retry.');
  } else if (!records(value)) throw new Error('The desktop returned invalid records. Please retry.');
  return value;
}

export async function refreshDesktopDataset(method, read, commit, cache = async () => {}) {
  // Never replace a usable cached dataset or its file with a failed/malformed read.
  const value=desktopDataset(await read(method),method);
  commit(value);
  await cache(value);
  return value;
}

export function createDataRefreshSignal(onRevision = () => {}) {
  let revision=0, pending=false;
  return {
    mark(change) {
      const requested=typeof change === 'function' ? change(pending) : change;
      pending=Boolean(requested);
      if (pending) { revision++; onRevision(revision); }
    },
    snapshot() { return {revision,pending}; },
    acknowledge(completedRevision) {
      if (completedRevision !== revision) return false;
      pending=false; return true;
    },
  };
}

export async function runPendingRefresh({hasQueuedChanges, signal, syncQueued, refresh, acknowledge, setSyncing}) {
  if (!hasQueuedChanges && !signal.pending) return false;
  setSyncing(true);
  try {
    // A pending local write must reach the server before fetching newer server data.
    if (hasQueuedChanges) {
      if (await syncQueued() === false) throw new Error('Some local changes are still queued. Reconnect and retry synchronization.');
    }
    else await refresh();
    if (signal.pending) acknowledge(signal.revision);
    return true;
  } finally {
    setSyncing(false);
  }
}
