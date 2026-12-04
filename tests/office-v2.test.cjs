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
  execFileSync('git', ['diff', '--quiet', '62591b5', 'HEAD', '--', 'd/office-7c41e2'], { cwd: ROOT });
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

test('new office starts with no desks', async () => {
  const d = await importFresh(path.join(OFFICE, 'data.js'));
  assert.equal(d.DEMOS.length, 0);
});

test('desk urls point at v2 demos', async () => {
  const tmp = path.join(OFFICE, '_tmp-data-test.js');
  const src = fs.readFileSync(path.join(OFFICE, 'data.js'), 'utf8');
  const end = src.lastIndexOf('];');
  fs.writeFileSync(tmp, src.slice(0, end) + '  d("example-abc123", "revops", "Label", "Blurb"),\n' + src.slice(end));
  try {
    const d = await importFresh(tmp);
    assert.equal(d.DEMOS[0].url, '../d/example-abc123/v2/');
  } finally {
    fs.unlinkSync(tmp);
  }
});

test('new office loads with zero desks and says desks are being set up', () => withPage('/office-818bc1/', async (page) => {
  await page.waitForSelector('#world');
  await page.waitForSelector('.ui-welcome-body', { timeout: 15000 });
  assert.match(await page.textContent('.ui-welcome-body'), /being set up/);
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow, noarchive');
}));
