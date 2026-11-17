import config from '../../../server/api.config.json' with { type: 'json' };

export function apiUrl(route) {
  const base = config.baseUrl.replace(/\/$/, '');
  if (/^https?:\/\//i.test(route)) {
    const url = new URL(route);
    if (url.origin === new URL(base).origin || ['localhost', '127.0.0.1'].includes(url.hostname)) return base + url.pathname.replace(/^\/api/, '') + url.search;
    throw new Error('Unexpected API destination.');
  }
  return `${base}/${route.replace(/^\/?api\//, '').replace(/^\//, '')}`;
}
export async function getApiHeaders() {
  const token = window.ipcRenderer ? await window.ipcRenderer.invoke('get-token') : localStorage.getItem('Token');
  return token ? { 'Content-Type': 'application/json', 'auth-token': token } : { 'Content-Type': 'application/json' };
}
export async function apiFetch(route, options = {}) {
  return globalThis.fetch(apiUrl(route), { ...options, headers: { ...(options.headers || {}), ...await getApiHeaders() } });
}
