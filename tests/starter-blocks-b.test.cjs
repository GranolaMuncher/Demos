const test = require('node:test');
const assert = require('node:assert/strict');
const { withPage, addNoteBlock } = require('./helpers.cjs');

const URL = '/templates/demo-v2/';

async function setStep(page, which) {
  await addNoteBlock(page);
  await page.evaluate((which) => {
    const blocks = {
      queue: {
        title: 'Queue', frame: 'f', block: 'queue', after: 'After queue',
        data: {
          aiMinutes: 2,
          items: [
            { id: 'a', title: 'Lead A', detail: '200 seats', suggestion: 'Route to enterprise', manualMinutes: 12 },
            { id: 'b', title: 'Lead B', detail: 'Student', suggestion: 'Send to nurture', manualMinutes: 20, overrideNote: 'You call them yourself.' },
          ],
        },
      },
      break: {
        title: 'Break', frame: 'f', block: 'break', after: 'After break',
        data: {
          cleanRun: 'Clean record routes in 4 seconds.',
          inputs: [
            { id: 'dupe', label: 'Duplicate lead', input: 'jo@x.com twice', caughtBy: 'Dedupe check', whatTheySee: 'Merged into the open record' },
            { id: 'blank', label: 'No company', input: 'company: ""', caughtBy: 'Enrichment fallback', whatTheySee: 'Flagged for a human' },
          ],
        },
      },
    };
    DEMO.steps = [blocks[which], { title: 'Other', frame: 'o', block: 'note', data: { text: 'x' }, after: 'a' }];
    goToStep(0);
  }, which);
}
const tally = (page) => page.textContent('[data-block="queue"] [data-tally]');

test('queue: tally counts cleared items and minutes saved', () => withPage(URL, async (page) => {
  await setStep(page, 'queue');
  assert.match(await tally(page), /0 \/ 2/);
  await page.click('[data-item="a"] button:has-text("Accept")');
  assert.match(await tally(page), /1 \/ 2/);
  assert.match(await tally(page), /10 min/);
  assert.equal(await page.isVisible('[data-after]'), false);
  await page.click('[data-item="b"] button:has-text("Override")');
  assert.match(await tally(page), /2 \/ 2/);
  assert.match(await tally(page), /10 min/);
  assert.match(await page.textContent('[data-item="b"]'), /You call them yourself/);
  assert.equal(await page.isVisible('[data-after]'), true);
}));

test('queue: revisit keeps decisions', () => withPage(URL, async (page) => {
  await setStep(page, 'queue');
  await page.click('[data-item="a"] button:has-text("Override")');
  await page.click('[data-item="b"] button:has-text("Accept")');
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.match(await tally(page), /2 \/ 2/);
  assert.match(await tally(page), /18 min/);
  assert.equal(await page.getAttribute('[data-item="a"]', 'data-decision'), 'override');
  assert.equal(await page.isVisible('[data-after]'), true);
}));

test('break: running a bad input shows the safeguard and what the person sees; others can be tried; revisit lists them', () => withPage(URL, async (page) => {
  await setStep(page, 'break');
  await page.click('[data-block="break"] [data-input="dupe"]');
  await page.click('[data-block="break"] [data-run]');
  let text = await page.textContent('[data-block="break"] [data-result]');
  assert.match(text, /Dedupe check/); assert.match(text, /Merged into the open record/);
  assert.equal(await page.isVisible('[data-after]'), true);
  await page.click('[data-block="break"] [data-input="blank"]');
  await page.click('[data-block="break"] [data-run]');
  text = await page.textContent('[data-block="break"] [data-result]');
  assert.match(text, /Enrichment fallback/);
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.getAttribute('[data-input="dupe"]', 'data-tried'), 'true');
  assert.equal(await page.getAttribute('[data-input="blank"]', 'data-tried'), 'true');
}));

test('queue: half-finished decisions survive leaving and coming back', () => withPage(URL, async (page) => {
  await setStep(page, 'queue');
  await page.click('[data-item="a"] button:has-text("Accept")');
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.getAttribute('[data-item="a"]', 'data-decision'), 'accept');
  assert.match(await page.textContent('[data-tally]'), /1 \/ 2/);
  assert.equal(await page.isVisible('[data-after]'), false);
}));
