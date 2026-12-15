const test = require('node:test');
const assert = require('node:assert/strict');
const { withPage } = require('./helpers.cjs');

const URL = '/templates/demo-v2/';

// Complete whatever block the current step shows, using the UI only.
async function completeCurrent(page) {
  const block = await page.getAttribute('[data-screen="step"] [data-block]', 'data-block');
  if (block === 'run') {
    await page.click('[data-play]');
    if (await page.isVisible('[data-skip]')) await page.click('[data-skip]');
    await page.click('[data-checkpoint] [data-option] >> nth=0');
    if (await page.isVisible('[data-skip]')) await page.click('[data-skip]');
  } else if (block === 'call') {
    await page.click('[data-choice] >> nth=0');
  } else if (block === 'queue') {
    for (const b of await page.$$('[data-item] [data-kind="accept"]')) await b.click();
  } else if (block === 'levers') {
    await page.click('[data-block="levers"] button:has-text("Use these numbers")');
  } else if (block === 'break') {
    await page.click('[data-input] >> nth=0');
    await page.click('[data-run]');
  }
  await page.waitForSelector('[data-after]:not([hidden])');
  return block;
}

// Visit every screen of the sample, calling fn on each.
async function eachScreen(page, fn) {
  await fn('setup');
  await page.click('[data-start]');
  const n = await page.evaluate(() => DEMO.steps.length);
  for (let i = 0; i < n; i++) {
    const block = await completeCurrent(page);
    await fn('step ' + i + ' ' + block);
    await page.click('[data-next]');
  }
  await fn('closing');
}

test('sample runs end to end through all five blocks', () => withPage(URL, async (page) => {
  const seen = [];
  await eachScreen(page, async (name) => seen.push(name));
  assert.deepEqual(seen.map((s) => s.split(' ').pop()), ['setup', 'run', 'call', 'queue', 'levers', 'break', 'closing']);
  assert.equal(await page.isVisible('[data-screen="closing"]'), true);
}));

test('no horizontal scroll at 375px on any screen', () => withPage(URL, async (page) => {
  await eachScreen(page, async (name) => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 375, `${name}: scrollWidth ${w}`);
  });
}, { width: 375, height: 760 }));

test('escape is never default-prevented', () => withPage(URL, async (page) => {
  await page.evaluate(() => {
    window.__esc = [];
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__esc.push(e.defaultPrevented); });
  });
  await eachScreen(page, async () => { await page.keyboard.press('Escape'); });
  const r = await page.evaluate(() => window.__esc);
  assert.equal(r.length, 7);
  assert.ok(r.every((x) => x === false));
}));

test('dark mode renders a dark background', () => withPage(URL, async (page) => {
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(bg, 'rgb(18, 19, 22)');
}, { colorScheme: 'dark' }));

test('reduced motion: play shows events up to the checkpoint at once', () => withPage(URL, async (page) => {
  await page.click('[data-start]');
  assert.equal(await page.getAttribute('[data-screen="step"] [data-block]', 'data-block'), 'run');
  await page.click('[data-play]');
  assert.equal(await page.isVisible('[data-checkpoint]'), true);
}, { reducedMotion: 'reduce' }));

test('every visible button is at least 44px tall', () => withPage(URL, async (page) => {
  await eachScreen(page, async (name) => {
    const small = await page.$$eval('button, a.btn', (els) => els
      .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height < 44)
      .map((e) => e.textContent.trim()));
    assert.deepEqual(small, [], name);
  });
}));

test('template ships with no placeholder block and hasOriginal false', () => withPage(URL, async (page) => {
  assert.equal(await page.evaluate(() => 'note' in BLOCKS), false);
  assert.equal(await page.evaluate(() => DEMO.hasOriginal), false);
  assert.equal(await page.evaluate(() => DEMO.steps.every((s) => s.block !== 'note')), true);
}));
