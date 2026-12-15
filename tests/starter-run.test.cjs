const test = require('node:test');
const assert = require('node:assert/strict');
const { withPage, addNoteBlock } = require('./helpers.cjs');

const URL = '/templates/demo-v2/';

async function setRun(page, tickMs = 10) {
  await addNoteBlock(page);
  await page.evaluate((tickMs) => {
    DEMO.steps = [
      {
        title: 'Run', frame: 'f', block: 'run', after: 'After run',
        data: {
          tickMs,
          events: [{ at: '6:00am', text: 'Pull CRM' }, { at: '6:01am', text: 'Score deals' }, { at: '6:02am', text: 'Flag risks' }],
          checkpoint: {
            afterEvent: 3,
            question: 'Send the summary?',
            options: [
              { id: 'send', label: 'Send it', continueWith: [{ at: '6:04am', text: 'Summary sent' }] },
              { id: 'hold', label: 'Hold for review', continueWith: [{ at: '6:04am', text: 'Held for you' }, { at: '6:05am', text: 'Reminder set' }] },
            ],
          },
        },
      },
      { title: 'Other', frame: 'o', block: 'note', data: { text: 'x' }, after: 'a' },
    ];
    goToStep(0);
  }, tickMs);
}
const logTexts = (page) => page.$$eval('[data-block="run"] .log li', (els) => els.map((e) => e.textContent));

test('run: play reveals events in order and pauses at the checkpoint', () => withPage(URL, async (page) => {
  await setRun(page);
  assert.equal((await logTexts(page)).length, 0);
  await page.click('[data-block="run"] [data-play]');
  await page.waitForSelector('[data-block="run"] [data-checkpoint]:not([hidden])');
  const t = await logTexts(page);
  assert.equal(t.length, 3);
  assert.match(t[0], /Pull CRM/); assert.match(t[2], /Flag risks/);
  assert.match(await page.textContent('[data-checkpoint]'), /Send the summary\?/);
  await page.waitForTimeout(100);
  assert.equal((await logTexts(page)).length, 3, 'paused at checkpoint');
}));

test('run: skip reveals everything up to the checkpoint at once', () => withPage(URL, async (page) => {
  await setRun(page, 5000);
  await page.click('[data-block="run"] [data-play]');
  await page.click('[data-block="run"] [data-skip]');
  assert.equal((await logTexts(page)).length, 3);
  assert.equal(await page.isVisible('[data-checkpoint]'), true);
}));

test("run: the chosen option's events follow, then the after-note shows", () => withPage(URL, async (page) => {
  await setRun(page);
  await page.click('[data-play]');
  await page.click('[data-checkpoint] button:has-text("Hold for review")');
  await page.waitForSelector('[data-after]:not([hidden])');
  const t = await logTexts(page);
  assert.equal(t.length, 5);
  assert.match(t[3], /Held for you/); assert.match(t[4], /Reminder set/);
}));

test('run: leaving mid-playback stops it', () => withPage(URL, async (page) => {
  await setRun(page, 60);
  await page.click('[data-play]');
  await page.waitForFunction(() => document.querySelectorAll('[data-block="run"] .log li').length >= 1);
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.waitForTimeout(300);
  assert.equal(await page.$$eval('.log li', (e) => e.length), 0, 'no log lines in the other step');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal((await logTexts(page)).length, 0, 'unfinished run starts fresh');
  await page.waitForTimeout(200);
  assert.equal((await logTexts(page)).length, 0, 'nothing plays on its own');
}));

test('run: revisit after done shows the full log and the choice', () => withPage(URL, async (page) => {
  await setRun(page);
  await page.click('[data-play]');
  await page.click('[data-checkpoint] button:has-text("Send it")');
  await page.waitForSelector('[data-after]:not([hidden])');
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  const t = await logTexts(page);
  assert.equal(t.length, 4);
  assert.match(t[3], /Summary sent/);
  assert.equal(await page.getAttribute('[data-checkpoint] button[data-option="send"]', 'aria-pressed'), 'true');
}));

test('run: play and skip buttons are gone once playback has started and finished', () => withPage(URL, async (page) => {
  await setRun(page);
  await page.click('[data-play]');
  assert.equal(await page.isVisible('[data-play]'), false);
  await page.click('[data-checkpoint] button:has-text("Send it")');
  await page.waitForSelector('[data-after]:not([hidden])');
  assert.equal(await page.isVisible('[data-skip]'), false);
}));

test('run: a sign-off made before leaving mid-playback is kept', () => withPage(URL, async (page) => {
  await setRun(page, 5000);
  await page.click('[data-play]');
  await page.click('[data-skip]');
  await page.click('[data-checkpoint] button:has-text("Hold for review")');
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.getAttribute('[data-checkpoint] button[data-option="hold"]', 'aria-pressed'), 'true');
  assert.equal((await logTexts(page)).length, 5);
  assert.equal(await page.isVisible('[data-after]'), true);
}));
