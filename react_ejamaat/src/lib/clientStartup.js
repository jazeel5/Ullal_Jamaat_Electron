export function withStartupTimeout(operation, timeoutMs = 10000) {
  let timer;
  return Promise.race([
    Promise.resolve().then(operation),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Client startup timed out. Please try again.')), timeoutMs); }),
  ]).finally(() => clearTimeout(timer));
}

export function restoreClientSession(ipcRenderer, storage, timeoutMs) {
  return withStartupTimeout(() => ipcRenderer ? ipcRenderer.invoke('get-token') : storage.getItem('Token'), timeoutMs);
}

export function loadStartupData(entries, load) {
  return Promise.allSettled(entries.map(entry => Promise.resolve().then(() => load(entry))));
}
