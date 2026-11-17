const config = require('./api.config.json');

function createAuthApi({ baseUrl = process.env.API_BASE_URL || config.baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  async function request(route, { token, body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['auth-token'] = token;
      const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${route}`, { method: body ? 'POST' : 'GET', headers, signal: controller.signal, ...(body ? { body: JSON.stringify(body) } : {}) });
      const data = await response.json();
      if (!response.ok || data.success === false || data.status === false) return { success: false, unauthorized: response.status === 401 || response.status === 403, message: data.message || 'Sign-in failed. Please try again.' };
      return data;
    } catch (_) {
      return { success: false, message: 'Could not connect to the server. Check the connection and try again.' };
    } finally { clearTimeout(timer); }
  }
  return {
    async login({ contact, password } = {}) {
      if (!/^\d{10}$/.test(String(contact || '').trim()) || !password) return { success: false, message: 'Enter your contact number and password.' };
      const result = await request('/member/login', { body: { phone: String(contact).trim(), password } });
      if (!(result.status === true || result.success === true) || typeof result.token !== 'string' || !result.token) return { success: false, message: result.message || 'Incorrect contact or password.' };
      return { success: true, token: result.token, message: result.message || 'Login successful' };
    },
    async profile(token) {
      if (!token) return { success: false, unauthorized: true, message: 'Please sign in.' };
      const result = await request('/member/profile', { token });
      if (!result.success || !result.member) return { ...result, success: false };
      const { password, resetOtp, resetOtpExpires, ...admin } = result.member;
      return { success: true, admin };
    },
  };
}
module.exports = { createAuthApi };
