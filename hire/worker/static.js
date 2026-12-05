// Serves the site's static files from a map bundled into the Worker itself (production).
// Why: the cloud deploy path cannot use Cloudflare's separate asset upload, so the files
// ship inside the script. Tests and `npm run dev` keep the real ASSETS binding (env.test).
// The worker wraps every response with the noindex header, so _headers is not needed here.

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
};

export function contentType(path) {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return TYPES[ext] || 'application/octet-stream';
}

// Map a request path to a key in files ("index.html", "admin/index.html", "app/app.js").
export function resolvePath(files, pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.includes('\0') || p.split('/').includes('..')) return null;
  p = p.replace(/^\/+/, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  if (p.startsWith('_')) return null; // _headers and the like are config, not content
  if (Object.hasOwn(files, p)) return p;
  if (!p.includes('.') && Object.hasOwn(files, `${p}/index.html`)) return `${p}/index.html`;
  return null;
}

function etagFor(body) {
  // FNV-1a over the string: cheap, stable per deploy, good enough for revalidation.
  let h = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) { h ^= body.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `"${(h >>> 0).toString(16)}-${body.length.toString(16)}"`;
}

// files: { "index.html": "<!doctype html>...", ... }. Returns an object shaped like the ASSETS binding.
export function makeStaticAssets(files) {
  const etags = new Map();
  const bodies = new Map();
  return {
    async fetch(request) {
      const method = request.method;
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
      }
      const key = resolvePath(files, new URL(request.url).pathname);
      if (!key) return new Response('Not found', { status: 404, headers: { 'Content-Type': TYPES.txt } });
      const entry = files[key];
      if (!bodies.has(key)) {
        // Binary files arrive base64-encoded; decode once per isolate.
        const body = typeof entry === 'string' ? entry : Uint8Array.from(atob(entry.b64), (c) => c.charCodeAt(0));
        bodies.set(key, body);
        etags.set(key, etagFor(typeof entry === 'string' ? entry : entry.b64));
      }
      const body = bodies.get(key);
      const etag = etags.get(key);
      const headers = {
        'Content-Type': contentType(key),
        'Cache-Control': 'public, max-age=0, must-revalidate',
        ETag: etag,
      };
      if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
      return new Response(method === 'HEAD' ? null : body, { status: 200, headers });
    },
  };
}
