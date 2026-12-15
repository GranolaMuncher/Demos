const test = require('node:test');
const assert = require('node:assert/strict');
const { withPage, addNoteBlock } = require('./helpers.cjs');

const URL = '/templates/demo-v2/';

// Two steps: the block under test, then a placeholder to navigate away to.
async function setStep(page, which) {
  await addNoteBlock(page);
  await page.evaluate((which) => {
    const blocks = {
      call: {
        title: 'Call', frame: 'f', block: 'call', after: 'After call',
        data: {
          situation: { title: 'Discount request', facts: [['Deal', '$48k'], ['Ask', '22% off']] },
          choices: [{ id: 'approve', label: 'Approve as asked' }, { id: 'counter', label: 'Counter at 12%' }, { id: 'escalate', label: 'Send to finance' }],
          recommended: 'counter',
          why: 'Deals this size close at 10 to 14 percent.',
          outcomes: { approve: 'Margin drops below floor.', counter: 'Inside policy.', escalate: 'Adds two days.' },
        },
      },
      levers: {
        title: 'Levers', frame: 'f', block: 'levers', after: 'After levers',
        data: {
          levers: [
            { id: 'reps', label: 'Ramped reps', min: 5, max: 30, step: 1, value: 10, unit: '' },
            { id: 'win', label: 'Win rate', min: 10, max: 40, step: 1, value: 20, unit: '%' },
          ],
          compute: (v) => [{ label: 'Bookings', value: '$' + (v.reps * v.win * 10) + 'k' }],
          note: 'Drag to see.',
        },
      },
    };
    DEMO.steps = [blocks[which], { title: 'Other', frame: 'o', block: 'note', data: { text: 'x' }, after: 'a' }];
    goToStep(0);
  }, which);
}

test('call: choosing shows the reader choice beside the recommendation and why, with no score', () => withPage(URL, async (page) => {
  await setStep(page, 'call');
  assert.match(await page.textContent('[data-block="call"]'), /Discount request[\s\S]*\$48k/);
  await page.click('[data-block="call"] button:has-text("Approve as asked")');
  const text = await page.textContent('[data-block="call"]');
  assert.match(text, /Approve as asked/);
  assert.match(text, /Counter at 12%/);
  assert.match(text, /Deals this size close at 10 to 14 percent/);
  assert.match(text, /Margin drops below floor/);
  assert.doesNotMatch(text, /wrong|score|points/i);
  assert.equal(await page.isVisible('[data-after]'), true);
  assert.equal(await page.$$eval('[data-block="call"] [data-choice]', (bs) => bs.every((b) => b.disabled)), true);
}));

test('call: revisit shows the earlier choice', () => withPage(URL, async (page) => {
  await setStep(page, 'call');
  await page.click('[data-block="call"] button:has-text("Send to finance")');
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.match(await page.textContent('[data-block="call"]'), /Adds two days/);
  assert.equal(await page.getAttribute('[data-block="call"] [data-choice="escalate"]', 'aria-pressed'), 'true');
  assert.equal(await page.$$eval('[data-block]', (e) => e.length), 1);
}));

test('levers: output updates while dragging', () => withPage(URL, async (page) => {
  await setStep(page, 'levers');
  assert.match(await page.textContent('[data-block="levers"] [data-output]'), /\$2000k/);
  await page.$eval('[data-block="levers"] input[data-lever="reps"]', (i) => { i.value = '20'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.match(await page.textContent('[data-block="levers"] [data-output]'), /\$4000k/);
}));

test('levers: done fires on the confirm button and revisiting restores sliders', () => withPage(URL, async (page) => {
  await setStep(page, 'levers');
  await page.$eval('input[data-lever="win"]', (i) => { i.value = '30'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.equal(await page.isVisible('[data-after]'), false);
  await page.click('[data-block="levers"] button:has-text("Use these numbers")');
  assert.equal(await page.isVisible('[data-after]'), true);
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.inputValue('input[data-lever="win"]'), '30');
  assert.match(await page.textContent('[data-output]'), /\$3000k/);
}));

test('levers: each slider has a visible label and current value', () => withPage(URL, async (page) => {
  await setStep(page, 'levers');
  for (const id of ['reps', 'win']) {
    const labelled = await page.$eval(`input[data-lever="${id}"]`, (i) => !!(i.labels && i.labels[0] && i.labels[0].textContent.trim()));
    assert.equal(labelled, true);
  }
  assert.match(await page.textContent('[data-block="levers"]'), /Win rate[\s\S]*20%/);
}));

test('levers: unconfirmed slider positions survive leaving and coming back', () => withPage(URL, async (page) => {
  await setStep(page, 'levers');
  await page.$eval('input[data-lever="reps"]', (i) => { i.value = '25'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('[data-rail] button[data-step-index="1"]');
  await page.click('[data-rail] button[data-step-index="0"]');
  assert.equal(await page.inputValue('input[data-lever="reps"]'), '25');
  assert.equal(await page.isVisible('[data-after]'), false);
}));
