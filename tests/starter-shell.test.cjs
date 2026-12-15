const test = require('node:test');
const assert = require('node:assert/strict');
const { withPage, addNoteBlock } = require('./helpers.cjs');

const URL = '/templates/demo-v2/';
const visibleScreens = (page) => page.$$eval('[data-screen]', (els) => els.filter((e) => !e.hidden && e.offsetParent !== null).map((e) => e.dataset.screen));
// Replace the sample with three placeholder steps so the shell is tested on its own.
const useNoteSteps = async (page) => { await addNoteBlock(page); return page.evaluate(() => {
  DEMO.steps = [0, 1, 2].map((i) => ({ title: 'Step ' + i, frame: 'Frame ' + i, block: 'note', data: { text: 'Note ' + i }, after: 'After ' + i }));
  showSetup();
}); };
const finishNote = (page) => page.click('[data-screen="step"] [data-block] button');

test('setup shows first and start goes to step 0', () => withPage(URL, async (page) => {
  await useNoteSteps(page);
  assert.deepEqual(await visibleScreens(page), ['setup']);
  await page.click('[data-screen="setup"] [data-start]');
  assert.deepEqual(await visibleScreens(page), ['step']);
  assert.equal(await page.getAttribute('[data-rail] button[data-step-index="0"]', 'aria-current'), 'step');
}));

test('finishing a block reveals the after-note and marks the rail done', () => withPage(URL, async (page) => {
  await useNoteSteps(page);
  await page.click('[data-start]');
  assert.equal(await page.isVisible('[data-after]'), false);
  await finishNote(page);
  assert.equal(await page.isVisible('[data-after]'), true);
  assert.match(await page.textContent('[data-after]'), /After 0/);
  assert.equal(await page.getAttribute('[data-rail] button[data-step-index="0"]', 'data-done'), 'true');
}));

test('rail jumps to any step, including ones not done yet', () => withPage(URL, async (page) => {
  await useNoteSteps(page);
  await page.click('[data-start]');
  await page.click('[data-rail] button[data-step-index="2"]');
  assert.equal(await page.getAttribute('[data-rail] button[data-step-index="2"]', 'aria-current'), 'step');
  assert.match(await page.textContent('[data-screen="step"]'), /Frame 2/);
}));

test('going back keeps the earlier result', () => withPage(URL, async (page) => {
  await useNoteSteps(page);
  await page.click('[data-start]');
  await finishNote(page);
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.isVisible('[data-after]'), true);
  assert.equal(await page.$$eval('[data-block]', (els) => els.length), 1);
}));

test("last step's next goes to closing; restart clears results; original link only when hasOriginal", () => withPage(URL, async (page) => {
  await useNoteSteps(page);
  await page.click('[data-start]');
  await page.click('[data-rail] button[data-step-index="2"]');
  await finishNote(page);
  await page.click('[data-screen="step"] [data-next]');
  assert.deepEqual(await visibleScreens(page), ['closing']);
  assert.equal(await page.$('[data-screen="closing"] a[href="../"]'), null);
  await page.evaluate(() => { DEMO.hasOriginal = true; showClosing(); });
  assert.notEqual(await page.$('[data-screen="closing"] a[href="../"]'), null);
  await page.click('[data-screen="closing"] [data-restart]');
  assert.deepEqual(await visibleScreens(page), ['setup']);
  assert.equal(await page.evaluate(() => state.results.filter((r) => r !== undefined).length), 0);
}));

test('head has noindex and no-referrer meta, and the nickbar', () => withPage(URL, async (page) => {
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow, noarchive');
  assert.equal(await page.getAttribute('meta[name="referrer"]', 'content'), 'no-referrer');
  assert.notEqual(await page.$('.nickbar a[href="https://nick.day"]'), null);
}));
