/* Client for the Google Apps Script Web App.
   Requests are sent as text/plain so the browser never issues a CORS
   preflight (Apps Script web apps cannot answer OPTIONS). */

const LS_ENDPOINT = 'tt.endpoint';
const LS_KEY = 'tt.key';

export function getEndpoint() {
  return (localStorage.getItem(LS_ENDPOINT) || '').trim();
}

export function setEndpoint(url) {
  const clean = normalizeEndpoint(url);
  if (clean) localStorage.setItem(LS_ENDPOINT, clean);
  else localStorage.removeItem(LS_ENDPOINT);
  return clean;
}

export function getAccessKey() {
  return (localStorage.getItem(LS_KEY) || '').trim();
}

export function setAccessKey(key) {
  const k = (key || '').trim();
  if (k) localStorage.setItem(LS_KEY, k);
  else localStorage.removeItem(LS_KEY);
}

export function normalizeEndpoint(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  // Accept a pasted deployment URL with extra query/hash.
  u = u.replace(/#.*$/, '');
  const execIdx = u.indexOf('/exec');
  if (execIdx > 0) u = u.slice(0, execIdx + 5);
  const devIdx = u.indexOf('/dev');
  if (devIdx > 0) u = u.slice(0, devIdx + 4);
  return u;
}

export function looksLikeSheetUrl(url) {
  return /docs\.google\.com\/spreadsheets/.test(url || '');
}

export function looksLikeValidEndpoint(url) {
  return /^https:\/\/script\.google(usercontent)?\.com\/.+\/(exec|dev)$/.test(normalizeEndpoint(url));
}

let inflight = 0;
const listeners = new Set();
export function onBusy(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setBusy(delta) {
  inflight = Math.max(0, inflight + delta);
  listeners.forEach((fn) => { try { fn(inflight > 0); } catch { /* noop */ } });
}

export class ApiError extends Error {
  constructor(message, code) { super(message); this.name = 'ApiError'; this.code = code; }
}

export async function call(action, payload = {}, { timeout = 25000 } = {}) {
  const url = getEndpoint();
  if (!url) throw new ApiError('No Apps Script URL configured. Open Settings → Connection.', 'NO_ENDPOINT');

  const body = { action, ...payload };
  const key = getAccessKey();
  if (key) body.key = key;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  setBusy(1);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    setBusy(-1);
    if (err && err.name === 'AbortError') throw new ApiError('The server took too long to respond. Check your connection.', 'TIMEOUT');
    throw new ApiError('Could not reach Google Apps Script. Check your internet connection and the deployment URL.', 'NETWORK');
  }
  clearTimeout(timer);
  setBusy(-1);

  const text = await res.text();
  if (!res.ok) {
    throw new ApiError(`Server responded with HTTP ${res.status}. Make sure the Web App is deployed with access "Anyone".`, 'HTTP');
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const snippet = text.replace(/<[^>]+>/g, ' ').trim().slice(0, 140);
    throw new ApiError(
      snippet
        ? `Unexpected response from Apps Script: "${snippet}". Re-deploy as a Web App with access "Anyone".`
        : 'Unexpected empty response from Apps Script. Re-deploy as a Web App.',
      'BAD_RESPONSE'
    );
  }
  if (!json || json.ok !== true) {
    throw new ApiError((json && (json.error || json.message)) || 'The server rejected the request.', (json && json.code) || 'SERVER');
  }
  return json;
}

export async function ping() {
  return call('ping', {}, { timeout: 20000 });
}
