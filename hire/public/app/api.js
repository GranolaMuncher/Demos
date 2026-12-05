// Fetch wrappers for the Worker API. The session token lives in localStorage['hire.token'].
// Every failure becomes an ApiError {status, code, message, fields?}; a dropped connection is
// status 0, code 'network'.

const TOKEN_KEY = 'hire.token';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const safeStorage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

export function createApi({ fetch = (...a) => globalThis.fetch(...a), storage = safeStorage(), base = '' } = {}) {
  const getToken = () => { try { return storage?.getItem(TOKEN_KEY) || null; } catch { return null; } };
  const setToken = (t) => { try { storage?.setItem(TOKEN_KEY, t); } catch { /* private mode */ } };
  const clearToken = () => { try { storage?.removeItem(TOKEN_KEY); } catch { /* private mode */ } };

  async function call(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new ApiError(0, 'network', "We couldn't reach the office. Check your connection and try again?");
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new ApiError(res.status, e.code || 'error', e.message || 'Something went wrong', {
        fields: e.fields || null, missing: e.missing || null,
        retryAfter: Number(res.headers?.get?.('retry-after')) || null,
      });
    }
    return data;
  }

  return {
    hasToken: () => !!getToken(),
    clearToken,
    checkinStart: (body) => call('POST', '/api/checkin/start', body),
    async checkinVerify(email, code) {
      const r = await call('POST', '/api/checkin/verify', { email, code });
      if (r && r.token) setToken(r.token);
      return r;
    },
    getDraft: () => call('GET', '/api/draft'),
    putDraft: (body) => call('PUT', '/api/draft', body),
    submit: (draftId) => call('POST', '/api/submit', { draft_id: draftId }),
    lateNote: (submissionId, message) => call('POST', `/api/submissions/${encodeURIComponent(submissionId)}/message`, { message }),
    getNotes: () => call('GET', '/api/notes'),
    putNote: (body) => call('PUT', '/api/notes', body),
    deleteNote: () => call('DELETE', '/api/notes'),
    room: () => call('GET', '/api/room'),
    me: () => call('GET', '/api/me'),
    config: () => call('GET', '/api/config'),
    token: getToken,
  };
}

export const api = createApi();
