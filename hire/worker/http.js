export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code || 'error';
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function error(status, code, message) {
  return json({ error: { code, message } }, status);
}

export async function readJson(request, maxBytes = 16384) {
  const declared = Number(request.headers.get('content-length'));
  if (declared > maxBytes) throw new HttpError(413, 'too_large', 'Request body too large');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new HttpError(413, 'too_large', 'Request body too large');
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new HttpError(400, 'bad_json', 'Invalid JSON');
  }
}

export function withNoindex(response) {
  // A WebSocket upgrade (101) cannot be re-wrapped; it is not a page anyway.
  if (response.webSocket) return response;
  const r = new Response(response.body, response);
  r.headers.set('X-Robots-Tag', 'noindex');
  return r;
}

// "Now" for a request: X-Test-Now is honoured only when DEV=1, so tests can time-travel.
export function requestNow(request, env) {
  if (env.DEV === '1') {
    const v = Number(request.headers.get('X-Test-Now'));
    if (Number.isFinite(v) && v > 0) return v;
  }
  return Date.now();
}

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || '0.0.0.0';
