// Shared test helpers: a static server at the repo root and a Playwright page.
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

async function serve() {
  const port = await freePort();
  const proc = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  proc.unref();
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  return { base, close: () => proc.kill() };
}

let server = null;
async function getServer() { if (!server) server = await serve(); return server; }
process.on('exit', () => server?.close());

async function withPage(urlPath, fn, { width = 1280, height = 900, colorScheme = 'light', reducedMotion = 'no-preference' } = {}) {
  const { base } = await getServer();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.goto(base + urlPath);
    await fn(page);
    const errs = page.errors.filter((e) => !/fonts\.(googleapis|gstatic)/.test(e));
    if (errs.length) throw new Error('Page errors: ' + errs.join(' | '));
  } finally {
    await browser.close();
  }
}

// A placeholder block used only by tests, to have somewhere to navigate to.
const addNoteBlock = (page) => page.evaluate(() => {
  BLOCKS.note = (root, data, done) => {
    const p = document.createElement('p'); p.textContent = data.text;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Continue';
    b.addEventListener('click', () => done(true));
    root.append(p, b);
  };
});

module.exports = { ROOT, serve, getServer, withPage, addNoteBlock };
