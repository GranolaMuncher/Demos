// End-to-end: the whole recruiter flow on a phone (iPhone 13 preset), against `wrangler dev --env test`.
// The 3D tests open `/?debug`, which exposes window.__world (teleport + screen projection of spots),
// so taps land on real screen points. The server accepts the Turnstile token "dev-pass" only when DEV=1.
import { test, expect, devices } from '@playwright/test';
import { STATIONS } from '../../public/shared/criteria.js';
import { IDEAL } from '../fixtures.js';

const SCORED = STATIONS.filter((s) => !s.optional);
const uniqEmail = (tag) => `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

const PERSON = {
  first: 'Rita', last: 'Recruiter', linkedin: 'https://www.linkedin.com/in/rita-e2e',
  company: 'Acme Robotics', role: 'Head of Revenue Operations',
};

// Fills one station's form inside `scope` (a dialog, or a fallback card) with the IDEAL answers.
async function fillStation(scope, station, answers = IDEAL) {
  for (const f of station.fields) {
    if (!(f.id in answers)) continue;
    const box = scope.locator(`[data-field="${f.id}"]`);
    const v = answers[f.id];
    if (f.type === 'int' || f.type === 'text') {
      await box.locator('input, textarea').first().fill(String(v));
    } else {
      const opt = f.options.find((o) => o.value === v);
      await box.getByText(opt.label, { exact: true }).click();
    }
  }
}

async function readCode(request, email) {
  let code = null;
  await expect.poll(async () => {
    const r = await request.get(`/api/dev/outbox?to=${encodeURIComponent(email)}`);
    const { messages } = await r.json();
    const m = messages.filter((x) => x.kind === 'code').pop();
    code = m ? /\b\d{6}\b/.exec(m.text)[0] : null;
    return code;
  }).not.toBeNull();
  return code;
}

// Fills the check-in form (in a dialog or the fallback card) and confirms the emailed code.
async function checkIn(page, scope, email, { role = PERSON.role, welcome = true, person = PERSON } = {}) {
  await scope.getByLabel('First name').fill(person.first);
  await scope.getByLabel('Last name').fill(PERSON.last);
  await scope.getByLabel('Work email').fill(email);
  await scope.getByLabel('LinkedIn profile').fill(PERSON.linkedin);
  await scope.getByText('In-house', { exact: true }).click();
  await scope.getByLabel('Hiring company').fill(person.company);
  await scope.getByLabel('Role title').fill(role);
  await scope.getByRole('button', { name: /New outfit/ }).click();
  // The Turnstile widget may not load offline: the dev server accepts this token.
  await page.locator('input[name="turnstile"]').evaluate((el) => { el.value = 'dev-pass'; });
  await scope.getByRole('button', { name: 'Send my code' }).click();
  const code = await readCode(page.request, email);
  await scope.getByLabel('Your 6-digit code').fill(code);
  await scope.getByRole('button', { name: 'Check me in' }).click();
  if (welcome) await expect(scope.getByText(`You're all checked in, ${person.first}!`)).toBeVisible();
}

// --- 3D helpers -------------------------------------------------------------------------------
const OFFSET = { mailroom: { dx: -2.2, dz: 0 } };

async function bootWorld(page) {
  await page.goto('/?debug');
  await page.waitForFunction(() => window.__world && window.__app && window.__app.ready);
}

// Stands a couple of steps from the spot, then taps it on screen: the avatar walks over and the
// host's dialog opens on arrival.
async function tapSpot(page, spot, { teleport = true } = {}) {
  if (teleport) {
    const o = OFFSET[spot] || { dx: 0, dz: 2 };
    await page.evaluate(([s, o]) => { const p = window.__world.SPOTS[s]; window.__world.teleport(p.x + o.dx, p.z + o.dz); }, [spot, o]);
  }
  const pt = await page.evaluate((s) => window.__world.screenOf(s), spot);
  await page.touchscreen.tap(pt.x, pt.y);
}

const dialog = (page) => page.getByRole('dialog');

async function doStation3d(page, station) {
  await tapSpot(page, station.id);
  const d = dialog(page);
  await expect(d.getByRole('heading', { name: station.name })).toBeVisible();
  await fillStation(d, station);
  await d.getByRole('button', { name: 'Save answers' }).click();
  await expect(d).toBeHidden();
  await expect(page.locator(`[data-check="${station.id}"]`)).toHaveAttribute('data-done', 'true');
}

test.describe('3D office on a phone', () => {
  test('check in, visit all five stations and the Mailroom, get The Verdict', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await bootWorld(page);

    // Before check-in, a station sends you to reception.
    await tapSpot(page, 'payroll');
    await expect(page.getByText('Pop by reception first! 👋')).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    // The receptionist, tapped from the spawn point.
    await page.evaluate(() => window.__world.teleport(0, 3.2));
    await tapSpot(page, 'reception', { teleport: false });
    const d = dialog(page);
    await expect(d.getByRole('heading', { name: 'Welcome to the office!' })).toBeVisible();
    await checkIn(page, d, uniqEmail('3d'));
    await d.getByRole('button', { name: "Let's go" }).click();
    await expect(d).toBeHidden();

    for (const s of SCORED) await doStation3d(page, s);

    // The optional Mailroom.
    await tapSpot(page, 'mailroom');
    await expect(dialog(page).getByRole('heading', { name: 'Mailroom' })).toBeVisible();
    await dialog(page).locator('[data-field="message"] textarea').fill('Thanks for the tour! <b>not bold</b>');
    await dialog(page).getByRole('button', { name: 'Save answers' }).click();
    await expect(page.locator('[data-check="mailroom"]')).toHaveAttribute('data-done', 'true');

    // Back to reception for The Verdict.
    await tapSpot(page, 'reception');
    await expect(dialog(page).getByText('Ready for The Verdict?')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Stamp it!' }).click();
    const v = dialog(page);
    await expect(v.getByRole('heading', { name: 'The Verdict' })).toBeVisible();
    await expect(v.getByText('FAST-TRACKED')).toBeVisible();
    await expect(v.getByText('🔥 Front-runner')).toBeVisible();
    await expect(v.getByText("Current rank: you'll find out tomorrow 😈")).toBeVisible();
    await expect(v.getByRole('button', { name: 'Pin a note to the board' })).toBeVisible();
    await v.getByRole('button', { name: 'Leave the building' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Coming back later shows The Verdict again.
    await page.reload();
    await page.waitForFunction(() => window.__app && window.__app.ready);
    await expect(dialog(page).getByText('FAST-TRACKED')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reloading mid-flow keeps the stations already done', async ({ page }) => {
    await bootWorld(page);
    await tapSpot(page, 'reception');
    await checkIn(page, dialog(page), uniqEmail('reload'));
    await dialog(page).getByRole('button', { name: "Let's go" }).click();
    await doStation3d(page, SCORED[0]);
    await doStation3d(page, SCORED[1]);

    await page.reload();
    await page.waitForFunction(() => window.__app && window.__app.ready);
    for (const s of SCORED.slice(0, 2)) await expect(page.locator(`[data-check="${s.id}"]`)).toHaveAttribute('data-done', 'true');
    for (const s of SCORED.slice(2)) await expect(page.locator(`[data-check="${s.id}"]`)).toHaveAttribute('data-done', 'false');
    // A saved station reopens with its answers filled in.
    await tapSpot(page, SCORED[0].id);
    await expect(dialog(page).locator('[data-field="base_min"] input')).toHaveValue(IDEAL.base_min.toLocaleString('en-US')); // shown with separators
  });
});

test.describe('without WebGL', () => {
  test('the plain-form fallback completes the same flow', async ({ playwright, baseURL }) => {
    // launchOptions can't change per describe, so this test launches its own browser.
    const browser = await playwright.chromium.launch({ args: ['--disable-webgl', '--disable-3d-apis'] });
    test.info().attach('browser', { body: 'chromium --disable-webgl --disable-3d-apis' });
    const context = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    const page = await context.newPage();
    try {
      await flatFlow(page);
    } finally {
      await browser.close();
    }
  });
});

async function flatFlow(page, person = PERSON, url = '/') {
  {
    await page.goto(url);
    const fb = page.locator('.fb');
    await expect(fb).toBeVisible();
    await expect(page.locator('#world')).toBeHidden();

    // Stations wait for check-in.
    await expect(fb.locator('[data-station="payroll"]').getByText('Pop by reception first! 👋')).toBeVisible();

    const reception = fb.locator('[data-card="reception"]');
    await checkIn(page, reception, uniqEmail('flat'), { person });
    await reception.getByRole('button', { name: "Let's go" }).click();

    for (const s of SCORED) {
      const card = fb.locator(`[data-station="${s.id}"]`);
      await fillStation(card, s);
      await card.getByRole('button', { name: 'Save answers' }).click();
      await expect(page.locator(`[data-check="${s.id}"]`)).toHaveAttribute('data-done', 'true');
    }
    const mail = fb.locator('[data-station="mailroom"]');
    await mail.locator('[data-field="message"] textarea').fill('Hello from a browser without WebGL');
    await mail.getByRole('button', { name: 'Save answers' }).click();
    await expect(page.locator('[data-check="mailroom"]')).toHaveAttribute('data-done', 'true');

    await fb.getByRole('button', { name: 'Stamp it!' }).click();
    await expect(fb.getByRole('heading', { name: 'The Verdict' })).toBeVisible();
    await expect(fb.getByText('FAST-TRACKED')).toBeVisible();
    await expect(fb.getByText('🔥 Front-runner')).toBeVisible();
    // The note left on the way in: Milo's card says it's already in the tray.
    await expect(mail.getByText(/already in Nick's tray/)).toBeVisible();

    // The plain version has the headcount and the rivals board too.
    await expect(page.locator('[data-count]')).toHaveText(/Just you so far 👀|👥 \d+ recruiters in the office/);
    await fb.getByRole('button', { name: 'Pin a note to the board' }).click();
    const boardCard = fb.locator('[data-card="board"]');
    await expect(boardCard.getByRole('heading', { name: 'Pin a note' })).toBeVisible();
    await boardCard.getByLabel('Your note').fill('Hello from the plain version');
    await boardCard.getByRole('button', { name: /Pin it/ }).click();
    await expect(boardCard.getByRole('heading', { name: 'The rivals board' })).toBeVisible();
    await expect(boardCard.locator('.sticky-text').first()).toHaveText('Hello from the plain version');
  }
}

test.describe('another device', () => {
  test('a code email that fails to send says so, and Send my code works again', async ({ page }) => {
    await page.goto('/?flat');
    const r = page.locator('[data-card="reception"]');
    const email = uniqEmail('mailfail');
    await r.getByLabel('First name').fill(PERSON.first);
    await r.getByLabel('Last name').fill(PERSON.last);
    await r.getByLabel('Work email').fill(email);
    await r.getByLabel('LinkedIn profile').fill(PERSON.linkedin);
    await r.getByText('In-house', { exact: true }).click();
    await r.getByLabel('Hiring company').fill(PERSON.company);
    await r.getByLabel('Role title').fill(PERSON.role);
    // Resend is down: the server answers 503 email_unavailable (as worker/checkin.js does).
    await page.route('**/api/checkin/start', (route) => route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'email_unavailable', message: "The code email didn't make it out just now, please try again in a minute" } }) }));
    const devPass = () => page.locator('input[name="turnstile"]').evaluate((el) => { el.value = 'dev-pass'; });
    await devPass();
    await r.getByRole('button', { name: 'Send my code' }).click();
    await expect(r.getByText(/mail cart got stuck/)).toBeVisible();
    await expect(r.getByLabel('Your 6-digit code')).toHaveCount(0);
    // Resend is back: the same button now sends the code.
    await page.unroute('**/api/checkin/start');
    await devPass();
    await r.getByRole('button', { name: 'Send my code' }).click();
    await expect(r.getByLabel('Your 6-digit code')).toBeVisible();
    expect(await readCode(page.request, email)).toMatch(/^\d{6}$/);
  });

  test('checking in with a different role asks before touching the open folder', async ({ browser, baseURL }) => {
    const email = uniqEmail('device');
    const payroll = SCORED[0];
    // Device 1: start role A and visit Payroll.
    const one = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    const p1 = await one.newPage();
    await p1.goto('/?flat');
    const r1 = p1.locator('[data-card="reception"]');
    await checkIn(p1, r1, email);
    await r1.getByRole('button', { name: "Let's go" }).click();
    const card1 = p1.locator(`[data-station="${payroll.id}"]`);
    await fillStation(card1, payroll);
    await card1.getByRole('button', { name: 'Save answers' }).click();
    await expect(p1.locator(`[data-check="${payroll.id}"]`)).toHaveAttribute('data-done', 'true');
    await one.close();

    // Device 2: types role B, gets the choice, carries on with A.
    const two = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    const p2 = await two.newPage();
    await p2.goto('/?flat');
    const r2 = p2.locator('[data-card="reception"]');
    await checkIn(p2, r2, email, { role: 'Chief of Staff', welcome: false });
    await expect(r2.getByRole('heading', { name: 'Which role today?' })).toBeVisible();
    await r2.getByRole('button', { name: `Carry on with ${PERSON.role}` }).click();
    await expect(r2.getByText(`You're all checked in, ${PERSON.first}!`)).toBeVisible();
    await expect(p2.locator(`[data-check="${payroll.id}"]`)).toHaveAttribute('data-done', 'true');
    await r2.getByRole('button', { name: "Let's go" }).click();
    await expect(r2.getByText(PERSON.role, { exact: true })).toBeVisible();
    await two.close();
  });
});

// --- multiplayer + the rivals board ------------------------------------------------------------
// Two recruiters (A and B) in their own browser contexts share the office. The tests run in order
// and reuse the two contexts, so only two check-ins are spent (codes are rate limited per IP).
test.describe.serial('multiplayer and the rivals board', () => {
  const ADA = { ...PERSON, first: 'Ada', company: 'Acme Robotics' };
  const BEA = { ...PERSON, first: 'Bea', company: 'Bolt Labs' };
  const TAG_A = 'Ada · Acme Robotics';
  const TAG_B = 'Bea · Bolt Labs';
  let A, B;
  const tags = (page) => page.evaluate(() => window.__app.remotes().map((r) => r.tag).sort());
  const count = (page) => page.locator('[data-count]');

  async function enter(browser, baseURL, person) {
    const context = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await bootWorld(page);
    return { context, page, errors, person };
  }
  async function checkInAt(r) {
    await tapSpot(r.page, 'reception');
    r.email = uniqEmail(r.person.first.toLowerCase());
    await checkIn(r.page, dialog(r.page), r.email, { person: r.person });
    await dialog(r.page).getByRole('button', { name: "Let's go" }).click();
    await expect(dialog(r.page)).toBeHidden();
  }

  test.afterAll(async () => {
    await A?.context.close();
    await B?.context.close();
  });

  test('two recruiters see each other walking around, with name tags and a headcount', async ({ browser, baseURL }) => {
    A = await enter(browser, baseURL, ADA);
    await expect(count(A.page)).toHaveText('Just you so far 👀');
    await checkInAt(A);

    B = await enter(browser, baseURL, BEA);
    await expect(count(B.page)).toHaveText('👥 2 recruiters in the office');
    // B is still a visitor: A doesn't see an avatar yet, but B sees A.
    await expect.poll(() => tags(B.page)).toEqual([TAG_A]);
    expect(await tags(A.page)).toEqual([]);
    await checkInAt(B);

    await expect.poll(() => tags(A.page)).toEqual([TAG_B]);
    await expect.poll(() => tags(B.page)).toEqual([TAG_A]);
    await expect(count(A.page)).toHaveText('👥 2 recruiters in the office');
    await expect(count(B.page)).toHaveText('👥 2 recruiters in the office');

    // A walks somewhere; B's copy of A follows.
    await A.page.evaluate(() => window.__world.teleport(2, 2));
    await A.page.evaluate(() => window.__world.walkTo(-3, 2));
    await expect.poll(async () => {
      const [r] = await B.page.evaluate(() => window.__app.remotes());
      return Math.round(r.x);
    }, { timeout: 10_000 }).toBe(-3);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
  });

  test('a visitor who has not checked in counts, but has no avatar', async ({ browser, baseURL }) => {
    const C = await enter(browser, baseURL, null);
    try {
      await expect(count(A.page)).toHaveText('👥 3 recruiters in the office');
      await expect(count(B.page)).toHaveText('👥 3 recruiters in the office');
      await expect(count(C.page)).toHaveText('👥 3 recruiters in the office');
      // The visitor sees both recruiters; they see only each other.
      await expect.poll(() => tags(C.page)).toEqual([TAG_A, TAG_B]);
      expect(await tags(A.page)).toEqual([TAG_B]);
      expect(await tags(B.page)).toEqual([TAG_A]);
    } finally {
      await C.context.close();
    }
    await expect(count(A.page)).toHaveText('👥 2 recruiters in the office');
  });

  test('a pinned note shows up live on the other recruiter\'s board, as plain text', async () => {
    // B reads the board first: nothing to pin yet, B hasn't submitted.
    await tapSpot(B.page, 'board');
    const bd = dialog(B.page);
    await expect(bd.getByRole('heading', { name: 'The rivals board' })).toBeVisible();
    await expect(bd.getByRole('button', { name: /Pin a note/ })).toHaveCount(0);
    await expect(bd.getByText(/once your folder/)).toBeVisible();

    // A finishes the visit (answers saved through the real flow), gets The Verdict and pins a note.
    await A.page.evaluate(async (answers) => {
      const { STATIONS } = await import('/shared/criteria.js');
      const flow = window.__app.flow;
      for (const s of STATIONS.filter((x) => !x.optional)) {
        const mine = Object.fromEntries(s.fields.filter((f) => f.id in answers).map((f) => [f.id, answers[f.id]]));
        await flow.saveStation(s.id, mine);
      }
    }, IDEAL);
    await tapSpot(A.page, 'reception');
    await dialog(A.page).getByRole('button', { name: 'Stamp it!' }).click();
    await expect(dialog(A.page).getByText('🔥 Front-runner')).toBeVisible();
    await dialog(A.page).getByRole('button', { name: 'Pin a note to the board' }).click();

    const pin = dialog(A.page);
    await expect(pin.getByRole('heading', { name: 'Pin a note' })).toBeVisible();
    const box = pin.getByLabel('Your note');
    await box.fill('<b>hi</b>');
    await expect(pin.getByText('9 / 140')).toBeVisible();
    await pin.getByLabel(/Show my tier/).check();
    await pin.getByRole('button', { name: /Pin it/ }).click();
    await expect(dialog(A.page).getByRole('heading', { name: 'The rivals board' })).toBeVisible();
    await expect(dialog(A.page).locator('.sticky').first()).toContainText('<b>hi</b>');

    // B never reloaded: the note arrives over the room socket, as literal text.
    const sticky = bd.locator('.sticky').first();
    await expect(sticky.locator('.sticky-text')).toHaveText('<b>hi</b>');
    await expect(sticky.locator('.sticky-sign')).toHaveText('Ada · Acme Robotics 🔥');
    await expect(bd.locator('.sticky b')).toHaveCount(0);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
  });

  // A's visit went in without a Mailroom note (answers saved straight through the flow above).
  // Reusing A keeps the run inside the per-IP code limit.
  test('after The Verdict, Milo still takes a note, once', async () => {
    const page = A.page;
    await dialog(page).getByRole('button', { name: 'Back to the office' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Other stations are wrapped up; Milo invites a note.
    await tapSpot(page, 'payroll');
    await expect(page.getByText(/You're all wrapped up here/)).toBeVisible();
    await tapSpot(page, 'mailroom');
    const d = dialog(page);
    await expect(d.getByRole('heading', { name: 'Mailroom' })).toBeVisible();
    await expect(d.getByText(/Didn't catch you on the way in!/)).toBeVisible();
    await d.getByLabel('A note for Nick').fill('Sorry I rushed past! <b>Happy</b> to share the full JD.');
    await d.getByRole('button', { name: /Send to Nick/ }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText("Got it, it's in Nick's tray ✓")).toBeVisible();

    // Talking to Milo again: the note is already in the tray, no second one.
    await tapSpot(page, 'mailroom');
    await expect(dialog(page).getByText(/already in Nick's tray/)).toBeVisible();
    await expect(dialog(page).getByLabel('A note for Nick')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Thanks, Milo' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Still so after a reload (from /api/me).
    await page.reload();
    await page.waitForFunction(() => window.__app && window.__app.ready);
    await dialog(page).getByRole('button', { name: 'Leave the building' }).click();
    await tapSpot(page, 'mailroom');
    await expect(dialog(page).getByText(/already in Nick's tray/)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Thanks, Milo' }).click();
    expect(A.errors).toEqual([]);
  });

  test('on a new device, the same recruiter finds their note marked as theirs and can take it down', async ({ browser, baseURL }) => {
    // A fresh browser (nothing in storage) checks in again with Ada's email: the plain version, for speed.
    const ctx = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    try {
      const page = await ctx.newPage();
      await page.goto('/?flat');
      const reception = page.locator('[data-card="reception"]');
      await checkIn(page, reception, A.email, { person: ADA });
      const card = page.locator('[data-card="board"]');
      const mine = card.locator('.sticky.is-mine');
      await expect(mine).toHaveCount(1);
      await expect(mine.locator('.sticky-text')).toHaveText('<b>hi</b>');
      await expect(mine.getByText('yours')).toBeVisible();
      await card.getByRole('button', { name: /Edit my note/ }).click();
      await expect(card.getByRole('heading', { name: 'Edit your note' })).toBeVisible();
      await expect(card.getByLabel('Your note')).toHaveValue('<b>hi</b>');
      await expect(card.getByLabel(/Show my tier/)).toBeChecked();
      await card.getByRole('button', { name: 'Take my note down' }).click();
      await expect(card.getByRole('heading', { name: 'The rivals board' })).toBeVisible();
      await expect(card.locator('.sticky', { hasText: '<b>hi</b>' })).toHaveCount(0);
      // Bea's open reader loses it live too.
      await expect(dialog(B.page).locator('.sticky', { hasText: '<b>hi</b>' })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});

// --- admin ---------------------------------------------------------------------------------------
// Behind Cloudflare Access in production; here the DEV-only X-Test-Admin header stands in for the JWT.
test.describe('admin ranking page', () => {
  const COMPANY = `Zed <i>Corp</i> ${Date.now()}`;

  test('a finished visit shows up ranked; filters and CSV export work; no JWT, no entry', async ({ browser, baseURL }) => {
    // A recruiter finishes the plain flow with a hostile-looking company name.
    const rec = await browser.newContext({ ...devices['iPhone 13'], baseURL });
    try {
      await flatFlow(await rec.newPage(), { ...PERSON, company: COMPANY }, '/?flat');
    } finally {
      await rec.close();
    }

    // Without the header the page is closed.
    const anon = await browser.newContext({ baseURL });
    expect((await anon.request.get('/admin')).status()).toBe(403);
    expect((await anon.request.get('/api/admin/submissions')).status()).toBe(403);
    await anon.close();

    const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, acceptDownloads: true, extraHTTPHeaders: { 'X-Test-Admin': '1' } });
    try {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto('/admin');
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      const row = page.locator('tr.row', { hasText: COMPANY });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('🔥');
      await expect(row.locator('td').nth(2)).toHaveText('100');
      await expect(row.locator('td').nth(3)).toHaveText(COMPANY); // literal text, not markup
      await expect(row.locator('i')).toHaveCount(0);

      // Expanding a row shows labelled answers, the breakdown, and the recruiter as links.
      await row.click();
      const detail = page.locator('tr.detail');
      await expect(detail.getByText('Base salary, low end (USD)')).toBeVisible();
      await expect(detail.locator('.bar')).toHaveCount(5);
      await expect(detail.locator('a[href^="mailto:"]')).toHaveCount(1);
      await expect(detail.locator(`a[href="${PERSON.linkedin}"]`)).toHaveCount(1);
      await row.click();
      await expect(detail).toHaveCount(0);

      // The not_this_time filter leaves nothing for this visit.
      await page.getByRole('button', { name: /Not this time/ }).click();
      await expect(page.locator('tr.row')).toHaveCount(0);
      await expect(page.getByText('No submissions match these filters.')).toBeVisible();
      await page.getByRole('button', { name: /Not this time/ }).click();
      await expect(row).toHaveCount(1);

      // Export CSV.
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
      expect(download.suggestedFilename()).toMatch(/^hire-submissions-\d{4}-\d{2}-\d{2}\.csv$/);
      const { readFile } = await import('node:fs/promises');
      expect(await readFile(await download.path(), 'utf8')).toContain(COMPANY);

      // Delete asks first; cancelling keeps the row, accepting removes it.
      await row.click();
      page.once('dialog', (d) => d.dismiss());
      await page.locator('tr.detail').getByRole('button', { name: 'Delete' }).click();
      await expect(row).toHaveCount(1);
      page.once('dialog', (d) => d.accept());
      await page.locator('tr.detail').getByRole('button', { name: 'Delete' }).click();
      await expect(row).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
