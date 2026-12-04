const config = require('./api.config.json');

function resolveApiBaseUrl({ packaged = false, override = process.env.API_BASE_URL } = {}) {
  const raw = override || (packaged ? config.packagedBaseUrl : config.baseUrl);
  if (!raw) throw new Error('Configure the Jamaat API address before starting the app.');
  const url = new URL(raw);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || !['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !loopback)) throw new Error('Use an HTTPS API address, or localhost for development.');
  return url.href.replace(/\/$/, '');
}

module.exports = { resolveApiBaseUrl };
