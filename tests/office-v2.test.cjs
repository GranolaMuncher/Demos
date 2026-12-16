const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { ROOT, withPage } = require('./helpers.cjs');

const OFFICE = path.join(ROOT, 'office-818bc1');
const importFresh = (file) => import(pathToFileURL(file).href + '?t=' + Date.now() + Math.random());

test('old office untouched', () => {
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--', 'd/office-7c41e2'], { cwd: ROOT });
  // Compared with before this work began, only the job-hunt tally line may differ.
  const changed = execFileSync('git', ['diff', '-U0', '62591b5', 'HEAD', '--', 'd/office-7c41e2'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter((l) => /^[+-](?![+-])/.test(l));
  assert.ok(changed.every((l) => /^[+-]export const TALLY = /.test(l)), changed.join('\n'));
});

test('new office has every file of the old one', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'd/office-7c41e2'))) {
    assert.ok(fs.existsSync(path.join(OFFICE, f)), f);
  }
});

test('new office shares the tally with the old one', async () => {
  const oldD = await importFresh(path.join(ROOT, 'd/office-7c41e2/data.js'));
  const newD = await importFresh(path.join(OFFICE, 'data.js'));
  assert.deepEqual(newD.TALLY, oldD.TALLY);
  assert.doesNotMatch(fs.readFileSync(path.join(OFFICE, 'data.js'), 'utf8'), /TALLY\s*=/);
});

test('every desk in the new office opens a v2 demo that exists', async () => {
  const d = await importFresh(path.join(OFFICE, 'data.js'));
  for (const demo of d.DEMOS) {
    assert.equal(demo.url, `../d/${demo.slug}/v2/`);
    assert.ok(fs.existsSync(path.join(ROOT, 'd', demo.slug, 'v2', 'index.html')), demo.slug);
  }
});

test('desk urls point at v2 demos', async () => {
  const tmp = path.join(OFFICE, '_tmp-data-test.js');
  const src = fs.readFileSync(path.join(OFFICE, 'data.js'), 'utf8');
  const end = src.lastIndexOf('];');
  fs.writeFileSync(tmp, src.slice(0, end) + '  d("example-abc123", "revops", "Label", "Blurb"),\n' + src.slice(end));
  try {
    const d = await importFresh(tmp);
    assert.equal(d.DEMOS[d.DEMOS.length - 1].url, '../d/example-abc123/v2/');
  } finally {
    fs.unlinkSync(tmp);
  }
});

// Serve the office with a chosen list of desks, whatever data.js holds today.
async function withDesks(page, lines) {
  const src = fs.readFileSync(path.join(OFFICE, 'data.js'), 'utf8');
  const start = src.indexOf('export const DEMOS = [');
  const body = src.slice(0, start) + 'export const DEMOS = [\n' + lines.join('\n') + '\n];\n';
  await page.route('**/office-818bc1/data.js', (r) => r.fulfill({ contentType: 'text/javascript', body }));
  await page.reload();
  await page.waitForSelector('.ui-welcome-body', { timeout: 15000 });
}

test('new office loads with zero desks and says desks are being set up', () => withPage('/office-818bc1/', async (page) => {
  await withDesks(page, []);
  assert.match(await page.textContent('.ui-welcome-body'), /being set up/);
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow, noarchive');
}));

test('one desk reads as singular', () => withPage('/office-818bc1/', async (page) => {
  await withDesks(page, ['  d("distyl-40dbdf", "fde", "Label", "Blurb"),']);
  assert.match(await page.textContent('.ui-welcome-body'), /^1 interactive demo across/);
  assert.doesNotMatch(await page.textContent('.ui-root'), /\b1 demos\b/);
}));
