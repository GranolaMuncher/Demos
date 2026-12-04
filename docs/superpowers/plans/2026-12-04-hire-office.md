# hire.nick.day Recruiter Office Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build hire.nick.day, a multiplayer 3D office where recruiters check in, answer Nick's criteria at stations, get a fuzzy verdict, and pin notes to a rivals board. Nick gets ranked results on a private page and email alerts.

**Architecture:** One Cloudflare Worker serves the static three.js game from `hire/public/` and a JSON API under `/api/*`. A Durable Object (`Room`) runs each live room over WebSockets with hibernation. D1 stores recruiters, submissions, notes, codes, rate limits and an email outbox. An hourly cron sends the day-2 leaderboard emails and the evening digest. Resend sends the emails. Cloudflare Access protects `/admin` and `/api/admin/*`. Criteria, station fields, weights and copy live in one shared config module that the client and the worker both import.

**Tech Stack:** Cloudflare Workers + Durable Objects + D1 + Cron Triggers + Turnstile + Access, wrangler 4, vitest 3 with `@cloudflare/vitest-pool-workers`, `jose` (Access JWT), three.js r170 from jsDelivr (same as the demo office, no build step), Playwright for the end-to-end check, Resend HTTP API.

**Spec:** `docs/superpowers/specs/2026-12-04-hire-office-design.md`

## Global Constraints

- **Domain and paths.** The domain is `hire.nick.day`. The admin is at `/admin`, and its API at `/api/admin/*`. Both sit behind Cloudflare Access with a one-time PIN to `me@nick.day`.
- **Copy and tone.**
  - The tone is playful and self-aware, and never rude or mocking. No security-guard or escort jokes.
  - The final screen is called **"The Verdict"**, never "Exit Interview".
  - Tier copy is the exact text from the spec table, kept in `public/shared/criteria.js`.
- **What recruiters may see about others:**
  - **On the leaderboard and board notes:** rank, hiring company (or "Stealth company" for a confidential client), tier emoji, and first name (notes only).
  - **Never shown:** another recruiter's scores, comp, email, last name or message.
- **Numbers.** No numeric score is ever shown to recruiters. Score and breakdown appear only in admin and in Nick's emails.
- **Pages are `noindex`.** Every HTML page has `<meta name="robots" content="noindex, nofollow, noarchive">`. The Worker adds `X-Robots-Tag: noindex` to every response.
- **No link from elsewhere.** Nothing in `d/` or the root site links to hire.nick.day. It isn't a desk in the demo office.
- **Code location.** All code lives in `hire/`. Assets are copied from `d/office-7c41e2/`, never imported across folders.
- **Text limits.** The Mailroom message is at most 1,000 characters. A board note is at most 140 characters.
- **Codes and identity.**
  - The email code is 6 digits and expires after 15 minutes.
  - Nothing is sent to an unconfirmed address except the code itself.
  - A confirmed email is the recruiter's identity: one board note per email, many submissions per email.
- **Rooms.** A room holds at most 30 players. Overflow goes to the next room (`room-1`, `room-2`, …, max 5).
- **Leaderboard pool.** Submissions from the last 30 days, excluding `not_this_time` and deleted ones. Ordered by score descending, then by `created_at` ascending. The day-2 email shows the top 5 plus the recruiter's own rank.
- **When Nick is emailed.**
  - `front_runner` and `contender` email Nick instantly.
  - `long_shot` and `not_this_time` go into one digest at 18:00 in `DIGEST_TZ`, sent only on days that have any.
  - `DIGEST_TZ` defaults to `America/Los_Angeles`. Confirm with Nick before deploy.
- **Day-2 email.** Sent once per submission, about 24 hours after submit. Never sent for `not_this_time`.
- **Email sender.** `reception@hire.nick.day`, through Resend.
- **Secrets.**
  - Worker secrets: `RESEND_API_KEY`, `TURNSTILE_SECRET`, `SESSION_SECRET`.
  - Worker vars: `TURNSTILE_SITEKEY`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `NICK_EMAIL=me@nick.day`, `DIGEST_TZ`, `EMAIL_MODE` (`resend` or `log`).
- **Test and dev email mode.** With `EMAIL_MODE=log`, emails are written to the D1 `outbox` table instead of being sent. With `DEV=1`, `/api/dev/outbox` exposes the outbox. Neither is ever enabled in production.

## Review Focus

1. **A recruiter on a phone opening the link inside the LinkedIn in-app browser.** No keyboard, a narrow viewport, and possibly no WebGL2. Tap-to-walk and tap-a-station must complete the whole flow. If WebGL fails, a plain form version of the same flow appears. Tests are in Task 10 and Task 11.
2. **A recruiter who closes the tab halfway through, then comes back on another device.** Station answers are kept server-side as a draft keyed to the confirmed email, so a fresh code on any device restores progress and their note. Tests are in Task 4.
3. **Submitting twice or double-tapping Submit.** One logical submission must produce one row and one set of emails. Submissions are keyed by a client-generated `draftId`. Tests are in Task 4.
4. **Hostile or junk text in names, company, notes and the message.** For example HTML, `<script>`, 10KB strings, emoji or RTL characters. Everything is length-capped server-side, rendered as text (never `innerHTML`) in the client, admin and emails, and HTML-escaped in email bodies. Tests are in Task 4, Task 6 and Task 7.
5. **Resend or Turnstile failing or slow.**
   - A failed email must not lose a submission. The row is stored first, and the email is retried by cron from the `outbox` with `status='failed'`.
   - A Turnstile outage shows a friendly retry message rather than a dead end.
   - Tests are in Task 3 and Task 5.

---

## File Structure

```
hire/
  package.json            scripts: dev, test, e2e, deploy
  wrangler.jsonc          worker, assets, D1, DO, cron, vars
  vitest.config.js        workers pool for worker tests; node env for public/shared
  README.md               setup, config, deploy, how to edit criteria
  migrations/0001_init.sql
  worker/
    index.js              fetch router + scheduled(); exports Room
    http.js               json(), error(), readJson(limitBytes), noindex headers
    store.js              all D1 reads/writes
    ratelimit.js          hit(env, key, limit, windowSec)
    session.js            signSession / verifySession (HMAC, SESSION_SECRET)
    turnstile.js          verifyTurnstile(env, token, ip)
    checkin.js            /api/checkin/start, /api/checkin/verify
    drafts.js             /api/draft GET/PUT
    submit.js             /api/submit
    notes.js              /api/notes GET/PUT/DELETE(own)
    leaderboard.js        rankedPool(env, now), rankOf(env, id, now)
    email.js              sendEmail(env, msg) → Resend or outbox
    templates.js          code, recruiterConfirm, nickInstant, nickDigest, day2
    cron.js               runScheduled(env, now)
    rooms.js              pickRoom(env), broadcastAll(env, msg)
    room.js               class Room (Durable Object)
    admin.js              Access JWT check + /api/admin/* + CSV
    profanity.js          clean(text) → {ok, text}
  public/
    index.html            importmap (three r170), noindex, Turnstile script
    ui.css
    shared/criteria.js    THE config: stations, fields, criteria, weights, tiers, copy
    shared/score.js       scoreAnswers(answers) → {score, breakdown, tier, disqualifiers}
    shared/protocol.js    room message types + encode/decode/validate
    world/main.js         renderer, camera, lights, loop, collisions, input
    world/layout.js       office layout: lobby + station rooms + positions
    world/avatar.js       copy of office avatar.js + randomLook()
    world/props.js        copy of needed office props + station props, corkboard, reception desk
    world/touch.js        tap-to-walk: screenToFloor(), walkTarget logic
    world/remote.js       remote avatars: add/update/remove + smoothing + name tags
    app/api.js            fetch wrappers with session token
    app/net.js            WebSocket room client, reconnect
    app/state.js          flow state: checkin → stations → mailroom → verdict
    app/reception.js      check-in dialog + code entry
    app/station.js        renders a station form from criteria.js
    app/verdict.js        The Verdict screen
    app/board.js          corkboard reader + pin-a-note dialog
    app/hud.js            checklist, headcount, prompts
    app/fallback.js       no-WebGL plain-form flow
    admin/index.html
    admin/admin.js
  test/
    score.test.js  criteria.test.js  protocol.test.js  touch.test.js
    store.test.js  checkin.test.js  drafts-submit.test.js  notes.test.js
    leaderboard-cron.test.js  room.test.js  admin.test.js
    e2e/flow.spec.js
```

---

### Task 1: Scaffold, criteria config and scoring

**Files:**
- Create: `hire/package.json`, `hire/vitest.config.js`, `hire/public/shared/criteria.js`, `hire/public/shared/score.js`, `hire/README.md` (stub: what it is, `npm test`)
- Test: `hire/test/score.test.js`, `hire/test/criteria.test.js`

**Interfaces:**
- Produces: `criteria.js` exports:
  - `STATIONS`, `TIERS`, `WEIGHTS`, `THRESHOLDS`, `DISQUALIFIER_LABELS`, `CORE_LANES`, `LIMITS`
  - `validateAnswers(answers) → {ok, errors: {[fieldId]: string}, clean}`
- Produces: `score.js` exports `scoreAnswers(answers) → {score: number, breakdown: {comp, role, scope, logistics, culture}, tier: 'front_runner'|'contender'|'long_shot'|'not_this_time', disqualifiers: string[]}`.

`answers` is a flat object keyed by field id. The ids below are fixed. Every later task uses them.

| Station `id` · name · host | Fields (`id`: type and values) |
|---|---|
| `payroll` · Payroll · "Penny from Payroll" | `base_min`: int USD · `base_max`: int USD · `bonus_pct`: int 0–100 (variable share of OTE) · `equity`: `none`\|`options`\|`rsu`\|`other` · `health`: bool · `employment`: `fte`\|`contract`\|`c2h` |
| `architecture` · Architecture desk | `lane`: `senior_revops`\|`strategy_ops`\|`ai_deployment`\|`ai_strategist`\|`head_revops`\|`dept_lead`\|`other` · `lane_other`: text ≤80 (required when `lane=other`) · `prod_code`: bool · `live_coding`: bool · `systems`: text ≤200 |
| `corner` · Corner office | `scope`: `zero_to_one`\|`transformation`\|`maintain` · `leads_team`: bool · `reports_to`: text ≤80 |
| `travel` · Travel agency | `remote`: `remote`\|`hybrid`\|`onsite` · `onsite_days`: int 0–5 (required when hybrid) · `travel_pct`: `none`\|`lt10`\|`10_25`\|`25_50`\|`gt50` · `weekend`: bool · `quota`: bool |
| `culture` · Culture lounge | `stage`: `seed`\|`a_c`\|`growth`\|`public`\|`enterprise` · `degree`: `required`\|`preferred`\|`none` · `ai_posture`: `native`\|`modernizing`\|`early`\|`none` · `rounds`: int 1–15 · `timeline_weeks`: int 1–26 · `queue_work`: bool |
| `mailroom` · Mailroom (optional, never scored) | `message`: text ≤1000 |

Each field also gets a `label`, a playful `prompt` line from the host, and option labels. The implementer writes this copy, keeping it friendly and passive.

**Disqualifiers.** Each id below maps to a label in `DISQUALIFIER_LABELS`. Check them in this order:

| Id | Trips when | Label |
|---|---|---|
| `prod_code` | `prod_code` | "production coding" |
| `live_coding` | `live_coding` | "a live-coding screen" |
| `quota` | `quota` | "a sales quota" |
| `queue_work` | `queue_work` | "reactive queue work" |
| `contract` | `employment=contract` | "a contract seat" |
| `onsite` | `remote=onsite`, or hybrid with `onsite_days=5` | "5 days a week onsite" |
| `weekend` | `weekend` | "weekend coverage" |
| `travel` | `travel_pct=gt50` | "50%+ travel" |
| `degree` | `degree=required` | "a hard degree requirement" |

**Scoring.** The max is 100.

| Area | Max | Points |
|---|---|---|
| **comp** | 30 | `base_min ≥ 175000` → 15, or `≥ 150000` → 7<br>equity ≠ `none` → 5<br>health → 4<br>`fte` → 3, or `c2h` → 1<br>`bonus_pct ≤ 20` → 3, or `≤ 30` → 1 |
| **role** | 25 | lane in `CORE_LANES` (every value except `other`) → 15, or `other` → 5<br>`!prod_code && !live_coding` → 10 |
| **scope** | 15 | `zero_to_one` or `transformation` → 10, or `maintain` → 2<br>`leads_team` → 5 |
| **logistics** | 20 | `remote` → 12, or `hybrid` → 4<br>travel `none` or `lt10` → 5, or `10_25` → 3<br>`!weekend` → 3 |
| **culture** | 10 | stage `a_c` or `growth` → 5, any other stage → 3<br>`degree` ≠ `required` → 3<br>`ai_posture` `native` or `modernizing` → 2 |

**Tiers:**
- Any disqualifier → `not_this_time`.
- Otherwise: `≥80` → `front_runner`, `≥60` → `contender`, anything lower → `long_shot`.

**Tier copy.** `TIERS[tier] = {emoji, name, stamp, line}`. Copy it exactly from the spec's tier table. The `not_this_time` line has a `{disqualifier}` placeholder, filled with the first label. When there are more, append " and a couple of other things".

- [ ] **Step 1: Scaffold.** In `package.json`:
  - devDependencies: `wrangler@^4`, `vitest@^3`, `@cloudflare/vitest-pool-workers` (latest compatible with vitest 3), `@playwright/test`, `jose`.
  - scripts: `"test": "vitest run"`, `"dev": "wrangler dev"`, `"e2e": "playwright test --trace off"`.
  - Run `npm install` in `hire/`, and add `hire/node_modules` to the repo's `.gitignore`.
  - In `vitest.config.js`, use `defineWorkersProject` for `test/**` except `score`, `criteria`, `protocol` and `touch`, which run in a plain node project.
- [ ] **Step 2: Write the failing tests** in `test/score.test.js`:
  - `IDEAL` is remote, 200k base, rsu, health, fte, bonus 10, lane `head_revops`, no prod code or live coding, `zero_to_one`, `leads_team`, travel `lt10`, no weekend, stage `a_c`, degree `none`, `native`. It returns `{score: 100, tier: 'front_runner', disqualifiers: []}`.
  - `IDEAL` with `quota: true` returns `tier: 'not_this_time'` and `disqualifiers: ['quota']`, with score still computed.
  - `IDEAL` with `remote: 'hybrid', onsite_days: 5` disqualifies as `onsite`. With `onsite_days: 2` it is not disqualified, and logistics = 4+5+3 = 12, so the score is 92.
  - `IDEAL` with `base_min: 160000, equity: 'none', remote: 'hybrid', onsite_days: 2, scope: 'maintain'` scores 7+0+4+3+3=17 (comp) + 25 + (2+5) + 12 + 10 = 71, which is `contender`.
  - A long-shot fixture scores below 60 and is `long_shot`.
  - The breakdown keys sum to the score.
  - `TIERS.not_this_time.line` formatted with `['quota','weekend']` contains "a sales quota and a couple of other things".
- [ ] **Step 3: Write the failing tests** in `test/criteria.test.js`:
  - Every field id in the table above exists exactly once across `STATIONS`.
  - `validateAnswers` rejects:
    - `base_min > base_max`
    - a missing required field
    - `lane: 'other'` without `lane_other`
    - hybrid without `onsite_days`
    - `message` of 1,001 characters
    - an unknown option value
  - `validateAnswers` trims strings and drops unknown keys, both in `clean`.
- [ ] **Step 4: Run** `cd hire && npx vitest run test/score.test.js test/criteria.test.js`. Expected: FAIL (modules missing).
- [ ] **Step 5: Implement** `criteria.js` and `score.js` as specified. `score.js` imports only from `criteria.js`, with no DOM or worker APIs, so both sides can load it.
- [ ] **Step 6: Run** the same command. Expected: PASS.
- [ ] **Step 7: Commit:** `git add hire .gitignore && git commit -m "hire: criteria config and scoring"`

---

### Task 2: Worker skeleton, D1 schema and store

**Files:**
- Create:
  - `hire/wrangler.jsonc`, `hire/migrations/0001_init.sql`
  - `hire/worker/index.js`, `hire/worker/http.js`, `hire/worker/store.js`, `hire/worker/ratelimit.js`
  - `hire/public/index.html` (placeholder page with noindex)
- Test: `hire/test/store.test.js`

**Interfaces:**
- Produces from `http.js`:
  - `json(data, status=200)`
  - `error(status, code, message)` → `{error: {code, message}}`
  - `readJson(request, maxBytes=16384)`, which throws `HttpError(413)` or `HttpError(400)`
  - `withNoindex(response)`
- Produces from `store.js` (every function takes `env.DB`):
  - `upsertRecruiter(db, {email, first_name, last_name, linkedin, recruiter_type, agency})`
  - `getRecruiter(db, email)`
  - `saveCode(db, email, codeHash, expiresAt)`
  - `takeCode(db, email)` → `{code_hash, expires_at, attempts}|null`
  - `bumpCodeAttempts(db, email)`
  - `deleteCode(db, email)`
  - `getDraft(db, email, draftId)`
  - `putDraft(db, {email, draft_id, meta_json, answers_json, updated_at})`
  - `latestDraft(db, email)`
  - `insertSubmission(db, row)`, which returns `{inserted: boolean}` and is idempotent on `draft_id`
  - `getSubmission(db, id)`
  - `listSubmissions(db, {includeDeleted=false})`
  - `markSubmission(db, id, {nick_notified_at?, day2_sent_at?, deleted_at?})`
  - `getNote(db, email)`
  - `upsertNote(db, row)`
  - `deleteNote(db, email)`
  - `listNotes(db, limit=50)`
  - `insertOutbox(db, {to, subject, html, text, kind, ref, status})` → id
  - `updateOutbox(db, id, {status, error?, sent_at?})`
  - `listOutbox(db, {status?})`
- Produces from `ratelimit.js`: `hit(env, key, limit, windowSec) → {allowed: boolean, retryAfter: number}`.

**Schema** (`0001_init.sql`). Times are epoch ms integers.
- `recruiters(email TEXT PRIMARY KEY, first_name, last_name, linkedin, recruiter_type, agency, created_at, updated_at)`
- `codes(email TEXT PRIMARY KEY, code_hash, expires_at, attempts INTEGER DEFAULT 0)`
- `drafts(draft_id TEXT PRIMARY KEY, email, meta_json, answers_json, updated_at)`
  - `meta_json` holds `{hiring_company, confidential, role_title, posting_url}`.
  - Index on `(email, updated_at)`.
- `submissions(id TEXT PRIMARY KEY, draft_id TEXT UNIQUE, email, first_name, hiring_company, confidential INTEGER, role_title, posting_url, answers_json, message, score INTEGER, breakdown_json, tier, disqualifiers_json, created_at, nick_notified_at, day2_sent_at, deleted_at)`
  - Index on `(created_at)`.
- `notes(email TEXT PRIMARY KEY, first_name, company, text, show_tier INTEGER, tier, created_at, updated_at)`
- `rate_limits(key TEXT PRIMARY KEY, window_start, count)`
- `outbox(id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr, subject, html, text, kind, ref, status, error, attempts INTEGER DEFAULT 0, created_at, sent_at)`

**wrangler.jsonc:**
- `name: "hire-nick-day"`, `main: "worker/index.js"`, `compatibility_date: "2026-12-01"`
- `assets: {directory: "./public", binding: "ASSETS", run_worker_first: ["/api/*", "/admin", "/admin/*"]}`
- `d1_databases: [{binding: "DB", database_name: "hire", database_id: "<filled at deploy>", migrations_dir: "migrations"}]`
- `durable_objects.bindings: [{name: "ROOM", class_name: "Room"}]`
- migrations: `[{tag: "v1", new_sqlite_classes: ["Room"]}]`
- `triggers.crons: ["0 * * * *"]`
- `vars` as listed in Global Constraints, with `EMAIL_MODE: "log"` for local.
- `env.test` sets `DEV: "1"`.

`index.js` routes `/api/health` to `{ok: true}` and every other unknown `/api/*` to a 404 JSON. It exports an empty `Room` class for now, plus `scheduled` as a no-op.

- [ ] **Step 1: Write the failing tests** in `test/store.test.js`. They use `applyD1Migrations` in the setup.
  - `insertSubmission` twice with the same `draft_id` returns `{inserted: true}` then `{inserted: false}`, and leaves one row.
  - `upsertNote` replaces the earlier note for the same email.
  - `listNotes` is newest first.
  - `hit` with limit 2 allows, allows, then denies with `retryAfter > 0`. It allows again once the window has passed (pass a fake `now` through an optional 5th param, `now=Date.now()`).
  - `SELF.fetch('/api/health')` returns 200 with header `X-Robots-Tag: noindex`.
  - `SELF.fetch('/api/nope')` returns 404 JSON.
- [ ] **Step 2: Run** `npx vitest run test/store.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, the store, `http.js`, `ratelimit.js` and the router skeleton.
- [ ] **Step 4: Run** the tests. Expected: PASS. Then run `npx wrangler dev --local` and `curl localhost:8787/api/health`. Expected: `{"ok":true}`.
- [ ] **Step 5: Commit:** `git commit -m "hire: worker skeleton, D1 schema, store"`

---

### Task 3: Check-in, email codes, sessions, Turnstile and email sending

**Files:**
- Create: `hire/worker/session.js`, `hire/worker/turnstile.js`, `hire/worker/checkin.js`, `hire/worker/email.js`, `hire/worker/templates.js` (only `codeEmail` for now)
- Modify: `hire/worker/index.js` (routes)
- Test: `hire/test/checkin.test.js`

**Interfaces:**
- Consumes: `store.js` and `ratelimit.js` from Task 2.
- Produces:
  - `signSession(env, email, ttlDays=30) → token`
  - `verifySession(env, token) → email|null`
    - The token format is `base64url(email).expMs.base64url(HMAC-SHA256)`.
    - Comparison is constant-time.
  - `requireSession(request, env) → email`, which throws `HttpError(401)`. It reads `Authorization: Bearer`.
  - `verifyTurnstile(env, token, ip) → boolean`
    - With `env.DEV === '1'`, the token `"dev-pass"` returns true.
  - `sendEmail(env, {to, subject, html, text, kind, ref}) → {ok, outboxId}`
    - It always inserts an outbox row first.
    - With `EMAIL_MODE=resend`, it POSTs to `https://api.resend.com/emails` with `from: "Nick's Reception <reception@hire.nick.day>"`.
    - It sets the status to `sent` or `failed`. It never throws.
  - `escapeHtml(s)`, exported from `templates.js`. Every template uses it.

**Routes:**
- `POST /api/checkin/start`
  - Body: `{first_name, last_name, email, linkedin, recruiter_type: 'agency'|'in_house'|'founder', agency?, turnstile}`
  - Validation:
    - The email is RFC-ish.
    - `linkedin` must contain `linkedin.com/`.
    - Names are at most 60 characters, agency at most 80.
  - Rate limits: `code:email:<email>` 3 per 15 min, and `code:ip:<ip>` 10 per hour.
  - It upserts the recruiter and stores the SHA-256 of the 6-digit code (from `crypto.getRandomValues`), expiring in 15 minutes.
  - It sends `codeEmail`.
  - Responses:
    - `200 {sent: true}`
    - `400 {error.code: 'invalid', fields}`
    - `403 'turnstile'`
    - `429 'slow_down'`
- `POST /api/checkin/verify`
  - Body: `{email, code}`.
  - After 5 wrong attempts the code is burned, and the response is `410 'expired'`.
  - On success it deletes the code and returns `200 {token, recruiter: {first_name, ...}}`.
  - Otherwise: `401 'wrong_code'` or `410 'expired'`.

- [ ] **Step 1: Write the failing tests:**
  - Start + verify (read the code from the outbox `text` with `/\b\d{6}\b/`) returns a token, and `verifySession` maps it back to the email.
  - A wrong code returns 401. Five wrong codes give 410 on the next try, even with the correct code.
  - Verifying after 15 minutes returns 410. Inject time through the `X-Test-Now` header, honoured only when `DEV=1`.
  - The 4th start for the same email within 15 minutes returns 429.
  - A bad Turnstile token returns 403. When Turnstile's fetch throws, the response is `503 'turnstile_unavailable'` (Review Focus 5).
  - A first name of `<script>alert(1)</script>` is stored as typed, and the outbox `html` contains `&lt;script&gt;` (Review Focus 4).
  - With `EMAIL_MODE=resend` and a mocked Resend fetch returning 500, the outbox row is `failed` and the route still returns 200.
  - A tampered token (one byte flipped) makes `verifySession` return null.
- [ ] **Step 2: Run** `npx vitest run test/checkin.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the modules above.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: check-in with email code, sessions, turnstile, email outbox"`

---

### Task 4: Drafts and submit (scoring, storage, instant emails)

**Files:**
- Create: `hire/worker/drafts.js`, `hire/worker/submit.js`
- Modify: `hire/worker/templates.js` (add `recruiterConfirm`, `nickInstant`), `hire/worker/index.js`
- Test: `hire/test/drafts-submit.test.js`

**Interfaces:**
- Consumes:
  - `requireSession` (Task 3)
  - `validateAnswers`, `scoreAnswers`, `TIERS` (Task 1)
  - `insertSubmission`, `putDraft`, `latestDraft` (Task 2)
  - `sendEmail` (Task 3)
- Produces these routes:
  - `GET /api/draft` returns `{draft_id, meta, answers, done_stations: string[]}`, or `{draft: null}`.
  - `PUT /api/draft` takes `{draft_id, meta?, station, answers}`. It validates only that station's fields and merges them, then returns `{done_stations}`.
    - `draft_id` is a UUID generated by the client.
    - `meta` is `{hiring_company ≤80, confidential: bool, role_title ≤100, posting_url?}`.
  - `POST /api/submit` takes `{draft_id}`.
    - It requires every station except `mailroom` to be done, plus `meta`. Otherwise it returns `409 'incomplete'` with the missing stations.
    - It validates all answers, scores them, and inserts the submission (idempotent on `draft_id`).
    - It returns `{submission_id, tier, stamp, line}`, the same on a repeat call.
    - Only on the first insert it sends:
      - `recruiterConfirm` to the recruiter (tier name, emoji, line, "the leaderboard drops tomorrow")
      - `nickInstant` to `NICK_EMAIL` when the tier is `front_runner` or `contender`, and then sets `nick_notified_at`.
    - Rate limit: `submit:ip` 10 per day.
- The `nickInstant` subject is `${emoji} ${tierName} · ${hiring_company} · ${role_title}`. The body has every answer as a labelled table, the score breakdown, the message, the recruiter's contact details and a link to `https://hire.nick.day/admin`.

- [ ] **Step 1: Write the failing tests:**
  - PUT several stations, then GET returns the merged answers and `done_stations`. A second session for the same email (a second verify) sees the same draft (Review Focus 2).
  - A submit missing `travel` returns 409 with `missing: ['travel']`.
  - The IDEAL answers from Task 1 submit as `front_runner`. The outbox holds one `recruiter_confirm` to the recruiter and one `nick_instant` to `me@nick.day`.
  - Calling submit 3 times concurrently (`Promise.all`) gives one submissions row and one of each email, with identical responses (Review Focus 3).
  - A `long_shot` submission sends no `nick_instant`, and `nick_notified_at` stays null.
  - A `not_this_time` submission's `line` contains "a sales quota".
  - A 1,001-character message gives 400. A 20KB body gives 413 (Review Focus 4).
  - No session gives 401.
- [ ] **Step 2: Run** `npx vitest run test/drafts-submit.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** For idempotent emails, send only when `insertSubmission` returns `inserted: true`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: drafts, submit, scoring, instant emails"`

---

### Task 5: Leaderboard, day-2 emails, evening digest and email retries

**Files:**
- Create: `hire/worker/leaderboard.js`, `hire/worker/cron.js`
- Modify: `hire/worker/templates.js` (add `day2`, `nickDigest`), `hire/worker/index.js` (`scheduled → runScheduled(env, Date.now())`)
- Test: `hire/test/leaderboard-cron.test.js`

**Interfaces:**
- Produces:
  - `rankedPool(env, now)` → `[{id, company_display, tier, emoji, score, created_at}]`
    - It uses the pool rule from Global Constraints.
    - `company_display` is `"Stealth company"` when the submission is confidential.
  - `rankOf(env, id, now) → {rank, of}|null`
  - `runScheduled(env, now) → {day2: n, digest: n, retried: n}`, which does three things:
    1. **Day-2:** finds submissions with `tier ≠ not_this_time`, `day2_sent_at IS NULL`, `deleted_at IS NULL` and `created_at ≤ now − 24h`. For each it sends `day2` and sets `day2_sent_at`.
    2. **Digest:** when the local hour in `DIGEST_TZ` is 18 (`Intl.DateTimeFormat` with `hour: 'numeric', hourCycle: 'h23'`), it collects `long_shot`/`not_this_time` rows with `nick_notified_at IS NULL`. If there are any, it sends one `nickDigest` and marks them all.
    3. **Retry:** resends outbox rows with `status='failed' AND attempts < 5`.
- `day2` content:
  - "You're #3 of 11 recruiters competing for Nick right now."
  - A top-5 list of rank, emoji and `company_display` only. Their own row is highlighted, even when it's outside the top 5.
  - A gentle line for each tier.
  - No numbers except the ranks.

- [ ] **Step 1: Write the failing tests:**
  - `rankedPool` excludes `not_this_time`, deleted and 31-day-old rows. It orders by score descending, with a tie going to the earlier row.
  - A confidential row shows "Stealth company".
  - `rankOf` matches the position in the pool.
  - `runScheduled` at submit + 23h sends nothing. At submit + 25h it sends one `day2`. A second run sends nothing more. A `not_this_time` row never gets a `day2`.
  - The `day2` html does not contain any other submission's score, base, email or first name (Review Focus 4 and the privacy constraint).
  - The digest sends at 18:00 America/Los_Angeles with 2 long shots in one email, marks both, and sends nothing at 18:00 the next day. At 17:00 it sends nothing.
  - A failed outbox row is retried and marked `sent` when the mocked Resend fetch returns 200 (Review Focus 5).
- [ ] **Step 2: Run** `npx vitest run test/leaderboard-cron.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: leaderboard, day-2 emails, digest, email retries"`

---

### Task 6: Room Durable Object and protocol

**Files:**
- Create: `hire/public/shared/protocol.js`, `hire/worker/room.js`, `hire/worker/rooms.js`
- Modify: `hire/worker/index.js` (routes `GET /api/room` and `GET /api/room/:name/ws` with WebSocket upgrade; re-export `Room`)
- Test: `hire/test/protocol.test.js` (node), `hire/test/room.test.js` (workers)

**Interfaces:**
- **Produces `protocol.js`:**
  - **Client → server:**
    - `{t:'hello', token?: string, look: {shirt, pants, hair, skin, hairStyle}}`
    - `{t:'move', x, z, ry, moving: bool}`
  - **Server → client:**
    - `{t:'welcome', you: id, players: Player[], count}`
    - `{t:'join', player: Player}`
    - `{t:'move', id, x, z, ry, moving}`
    - `{t:'leave', id}`
    - `{t:'count', n}`
    - `{t:'note', note: PublicNote}`
    - `{t:'note_removed', noteId}`
  - **Types:**
    - `Player = {id, name, company, look}`
    - `PublicNote = {noteId, first_name, company, text, emoji|null, updated_at}`
    - `noteId` is the first 12 hex characters of SHA-256 of the email. It is never the email.
  - **Functions:** `encode(msg)`, and `decodeClient(raw) → msg|null`, which validates types and clamps `x`/`z` to ±40.
  - New types (a future `punch`) are added here.
- **Produces `room.js` (`class Room`):**
  - It uses `this.ctx.acceptWebSocket` (hibernation) and keeps per-socket attachment `{id, shown, player}`.
  - On `hello` it calls `verifySession`.
    - **Valid token:** the socket is shown, as `name` = first name and `company` = hiring company of the latest draft or submission, else agency.
    - **No valid token:** the socket is a spectator. Spectators count toward `count` and receive everything, but are never in `players` and never broadcast `join`/`move`.
  - It throttles `move` to at most 12/s per socket and drops the rest.
  - It broadcasts `count` on every connect and disconnect.
  - `fetch('/count')` returns `{n}`. `fetch('/broadcast', POST msg)` sends `msg` to every socket.
- **Produces `rooms.js`:**
  - `pickRoom(env)` returns the first of `room-1..room-5` with `n < 30`, else `room-5`.
  - `broadcastAll(env, msg)` POSTs to `/broadcast` on `room-1..room-5`.
  - `GET /api/room` returns `{room}`.

- [ ] **Step 1: Write the failing tests:**
  - **`protocol.test.js`:** `decodeClient` rejects bad JSON, unknown `t` and non-number coordinates. It clamps `x: 999` to 40.
  - **`room.test.js`** (using `runInDurableObject` / WebSocket pairs from the pool):
    - Two clients with valid tokens each get `welcome`. The second's `players` includes the first, and the first receives `join` then `move`.
    - A spectator raises `count` but sends no `join`.
    - A forged `hello` with a tampered token is treated as a spectator.
    - 30 sockets in `room-1` make `pickRoom` return `room-2`.
    - `broadcastAll` delivers a `note` message to a connected client.
- [ ] **Step 2: Run** `npx vitest run test/protocol.test.js test/room.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: multiplayer room durable object and protocol"`

---

### Task 7: Board notes API

**Files:**
- Create: `hire/worker/notes.js`, `hire/worker/profanity.js`
- Modify: `hire/worker/index.js`
- Test: `hire/test/notes.test.js`

**Interfaces:**
- Consumes: `requireSession`, store note functions, `broadcastAll`, `TIERS`.
- Produces these routes:
  - `GET /api/notes` → `{notes: PublicNote[]}`, the newest 50. Public, no session.
  - `PUT /api/notes` with `{text, show_tier: bool}`.
    - Requires a session, and the email must have at least one non-deleted submission. Otherwise it returns `403 'submit_first'`.
    - The text is trimmed, 1–140 characters, and must pass `profanity.clean`. Otherwise it returns `400 'not_allowed'`, with a friendly message.
    - `company` is taken from the latest submission (Stealth when confidential), and `tier` and emoji from it as well.
    - It upserts the note, then `broadcastAll({t:'note', note})`.
    - Rate limit: `note:email` 10 per hour.
  - `DELETE /api/notes` deletes your own note and broadcasts `note_removed`.
- Produces `profanity.clean(text) → {ok: boolean}`.
  - It works from a small built-in word list.
  - It normalises case, leetspeak (`0→o, 1→i, 3→e, 4→a, 5→s, @→a, $→s`) and repeated letters.
  - It also rejects URLs (`http`, `www.`, `.com/`), to stop board spam.

- [ ] **Step 1: Write the failing tests:**
  - Without a submission, the response is 403 `submit_first`.
  - After submitting, PUT returns 200, and GET shows the note with `first_name` and company but no email or last name. `noteId` is 12 hex characters.
  - A second PUT replaces the note, leaving one note.
  - With `show_tier: false`, `emoji` is null.
  - 141 characters gives 400. A profane word gives 400. `sh1t` gives 400. A URL gives 400.
  - `<img src=x onerror=alert(1)>` is stored as typed and returned as a plain string. It is rendered with `textContent` in the client (Review Focus 4).
  - A note on a confidential submission shows "Stealth company".
- [ ] **Step 2: Run** `npx vitest run test/notes.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: rivals board notes API"`

---

### Task 8: Admin API (Access JWT, ranked list, deletes, CSV)

**Files:**
- Create: `hire/worker/admin.js`
- Modify: `hire/worker/index.js`
- Test: `hire/test/admin.test.js`

**Interfaces:**
- Produces `requireAccess(request, env) → email`.
  - It verifies the `Cf-Access-Jwt-Assertion` header with `jose.jwtVerify`:
    - JWKS from `https://${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`
    - `audience: env.ACCESS_AUD`
    - `issuer: https://${ACCESS_TEAM_DOMAIN}`
  - The `email` claim must equal `NICK_EMAIL`. Otherwise it returns 403.
  - The JWKS getter can be injected (an optional 3rd param) for tests.
  - Every `/admin` HTML request passes the same check before it is served from `ASSETS`. This is defence in depth on top of the Access app.
- Produces these routes:
  - `GET /api/admin/submissions` → `{submissions: [...]}`
    - Every field, plus `rank` (from `rankOf`, null for `not_this_time`), plus `day2_sent: bool`.
    - Sorted by rank, then by `created_at` descending.
  - `DELETE /api/admin/submissions/:id` sets `deleted_at`.
  - `GET /api/admin/notes` lists notes with email.
  - `DELETE /api/admin/notes/:noteId` deletes the note and broadcasts `note_removed`.
  - `GET /api/admin/export.csv` returns `text/csv` with one row per submission and one column per field id plus the meta.
    - Cells starting with `=`, `+`, `-` or `@` are prefixed with `'`, to stop CSV injection.

- [ ] **Step 1: Write the failing tests.** Sign the JWTs with a local key pair through `jose`, and inject its JWKS.
  - No header gives 403. A wrong `aud` gives 403. The wrong email gives 403. A valid token gives 200.
  - The list includes the score breakdown and message.
  - DELETE removes the submission from `rankedPool`.
  - Deleting a note broadcasts `note_removed`.
  - The CSV has a header row, and the cell `=HYPERLINK(...)` comes out as `'=HYPERLINK(...)`.
  - `GET /admin` without a JWT gives 403.
- [ ] **Step 2: Run** `npx vitest run test/admin.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS. Then run the full suite with `npx vitest run`. Expected: all PASS.
- [ ] **Step 5: Commit:** `git commit -m "hire: admin API behind Cloudflare Access"`

---

### Task 9: The 3D office (layout, props, avatars, touch)

**Files:**
- Create:
  - `hire/public/index.html`, which replaces the placeholder. It copies the office's importmap, fonts and noindex tags, adds `<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer>`, and loads `world/main.js`.
  - `hire/public/world/main.js`, `hire/public/world/layout.js`, `hire/public/world/avatar.js`, `hire/public/world/props.js`, `hire/public/world/touch.js`, `hire/public/ui.css`
- Test: `hire/test/touch.test.js` (node)

**Interfaces:**
- Consumes: `STATIONS` (Task 1).
- Produces:
  - `layout.js` exports:
    - `ROOMS` (cells)
    - `LINKS`
    - `SPOTS: {reception: {x,z}, board: {x,z}, [stationId]: {x,z}}`
    - `SPAWN: {x,z}`
  - `main.js` exports `startWorld({onInteract(spotId), onMove(x,z,ry,moving)}) → {scene, camera, player, colliders, setLook(look), addObject(obj), walkTo(x,z), spotNear(): spotId|null}`. The world calls `onInteract` when the player presses E, Enter or Space, or taps within 1.7 of a spot.
  - `avatar.js`: the office avatar copied as-is, plus `randomLook(rand=Math.random) → look`, using a curated palette of 8 shirts, 5 skins and 4 hair styles. Never "Nick's" exact defaults, and never `mug: true`, which is Nick's signature.
  - `touch.js` exports:
    - `screenToFloor(ndcX, ndcY, camera) → {x,z}|null`, which casts a ray against the y=0 plane.
    - `stepToward(pos, target, speed, dt, collide) → {pos, arrived}`
    - `nearestSpot(pos, spots, maxDist) → id|null`

**Layout.** This reuses the office's 3×2 grid and wall and door builder (copy them from `d/office-7c41e2/main.js`).
- The **lobby** (col 1, row 0) has the reception desk with the receptionist NPC (an avatar with a fixed look and a headset prop), the corkboard and the spawn point.
- Each of the five scored stations gets one cell: Payroll, Architecture desk, Corner office, Travel agency and Culture lounge. Each has a themed prop and an NPC host.
- The Mailroom is a small corner of the lobby with a mail-slot prop.
- Floating labels come from `makeLabel`. Take only the props you need from `props.js`.

- [ ] **Step 1: Write the failing tests** in `test/touch.test.js`:
  - `screenToFloor(0, 0, camera)`, with the office's orthographic camera at offset (16,18,16) looking at the origin, returns a point within 0.01 of (0,0).
  - `stepToward` moves exactly `speed*dt` toward the target, arrives without overshoot, and stops (`arrived: true`) when `collide` reports a wall.
  - `nearestSpot` returns null beyond `maxDist`.
- [ ] **Step 2: Run** `npx vitest run test/touch.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `touch.js`, then the world.
  - Pointer input: `pointerdown` on the canvas calls `walkTo`. A tap within 1.7 of a spot also calls `onInteract` on arrival.
  - Keyboard: WASD and arrow keys as in the office.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Visual check.**
  - Run `npx wrangler dev`.
  - Use a Playwright script in the scratchpad to take screenshots at 1280×800 and as an iPhone 13 (emulated by name).
  - Expected: all rooms visible with labels, the avatar walks on tap, and there are no console errors.
- [ ] **Step 6: Commit:** `git commit -m "hire: 3D office layout, stations, tap-to-walk"`

---

### Task 10: The flow UI (reception, stations, mailroom, The Verdict, HUD, fallback)

**Files:**
- Create:
  - `hire/public/app/api.js`, `hire/public/app/state.js`, `hire/public/app/reception.js`, `hire/public/app/station.js`, `hire/public/app/verdict.js`, `hire/public/app/hud.js`, `hire/public/app/fallback.js`
- Modify: `hire/public/world/main.js` (boot: if WebGL fails, `fallback.start()`), `hire/public/ui.css`
- Test: `hire/test/e2e/flow.spec.js` (Playwright against `wrangler dev --env test`)

**Interfaces:**
- Consumes:
  - the API routes from Tasks 3, 4 and 7
  - `STATIONS`, `TIERS`, `validateAnswers` (Task 1)
  - `startWorld` (Task 9)
- Produces:
  - `api.js`: `api.checkinStart(body)`, `api.checkinVerify(email, code)`, `api.getDraft()`, `api.putDraft(body)`, `api.submit(draftId)`, `api.getNotes()`, `api.putNote(body)`, `api.room()`. The token is stored in `localStorage['hire.token']`.
  - `state.js`: `createFlow(api) → {phase: 'visitor'|'checked_in'|'submitted', doneStations: Set, draftId, open(spotId)}`. It emits `change`.
- Behaviour:
  - **Before check-in:**
    - Walking to any station shows the line "Pop by reception first! 👋". The receptionist opens the check-in dialog.
    - The dialog has the recruiter fields, the hiring company, the confidential checkbox, the role title, the optional posting URL and the Turnstile widget.
    - Then comes the code entry step.
    - The dialog also previews the avatar from `randomLook()`, with a "🎲 New outfit" reroll button. The chosen look is kept in `localStorage['hire.look']` and sent in `hello`.
  - **After check-in:**
    - The HUD checklist shows the 5 stations plus the optional Mailroom.
    - Each station dialog is rendered from `STATIONS[i].fields`. Invalid inputs show inline messages from `validateAnswers`.
    - Saving calls `PUT /api/draft`.
  - **Submit:** when all 5 are done, the receptionist offers "Ready for The Verdict?", and submit plays the stamp animation. It respects `prefers-reduced-motion`.
  - **The Verdict buttons:**
    - "Leave the building" closes the dialog. The avatar stays and they can still roam.
    - "Pin a note to the board" opens the Task 11 dialog.
  - **On load:** with a token present, the flow resumes from `GET /api/draft`. A user with an existing submission can start a new role ("Submit another role"), which creates a new `draftId`.
  - **Rendering:** all user text goes through `textContent`.
  - **Fallback:** the same steps as stacked cards, with no 3D.

- [ ] **Step 1: Write the failing e2e test** in `flow.spec.js`. It runs at the iPhone 13 device preset, which checks the phone flow (Review Focus 1).
  1. Go to `/`.
  2. Tap the receptionist to open check-in.
  3. Fill in the form. Turnstile renders with the test sitekey `1x00000000000000000000AA`, and the server accepts `dev-pass`.
  4. Read the code from `/api/dev/outbox` and enter it.
  5. For each of the 5 stations: tap its spot and fill in the IDEAL answers.
  6. Fill in the Mailroom.
  7. Submit, and expect the text "FAST-TRACKED" and "🔥 Front-runner" on The Verdict.
  - A second test reloads mid-flow after 2 stations and expects 2 stations ticked (Review Focus 2).
  - A third test launches with `--disable-webgl` and completes the flow in the fallback (Review Focus 1).
- [ ] **Step 2: Run** `npm run e2e`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `wrangler.jsonc` `env.test`, set `TURNSTILE_SITEKEY` to the Cloudflare always-pass test key, `TURNSTILE_SECRET` to the always-pass test secret, `EMAIL_MODE: log` and `DEV: "1"`.
- [ ] **Step 4: Run** `npm run e2e`. Expected: 3 passed.
- [ ] **Step 5: Commit:** `git commit -m "hire: reception, stations, mailroom, The Verdict"`

---

### Task 11: Multiplayer in the client and the rivals board

**Files:**
- Create: `hire/public/world/remote.js`, `hire/public/app/net.js`, `hire/public/app/board.js`
- Modify: `hire/public/world/main.js`, `hire/public/app/hud.js`
- Test: extend `hire/test/e2e/flow.spec.js`

**Interfaces:**
- Consumes: `protocol.js` (Task 6), `/api/room`, `/api/notes` (Task 7), `startWorld` (Task 9), `createAvatar`.
- Produces:
  - `net.js`: `connectRoom({token, look, onMessage}) → {sendMove(x,z,ry,moving), close()}`
    - It reconnects with backoff (1s, 2s, 5s, then 10s).
    - It re-sends `hello` after check-in, so the user switches from spectator to shown.
    - It sends `move` only while moving, plus one final `moving: false`.
  - `remote.js`: `createRemotes(scene) → {upsert(player), move(id,x,z,ry,moving), remove(id), update(dt)}`
    - It interpolates toward the last position over about 100ms.
    - Name tags come from `makeLabel(`${name} · ${company}`)`.
  - `board.js`:
    - Walking to the corkboard opens the reader (the newest 50 notes), shown as sticky notes.
    - "Pin a note" opens only after a submission. The dialog has a 140-character counter and a "show my tier" checkbox.
    - It handles live `note` and `note_removed` messages.
  - The HUD shows "👥 N recruiters in the office", and "Just you so far 👀" when N is 1.

- [ ] **Step 1: Write the failing e2e tests:**
  - Two browser contexts both check in. Each sees the other's name tag ("First · Company"), and the HUD shows 2.
  - When context A pins a note, context B sees it on the board without reloading.
  - A spectator context (not checked in) bumps the count to 3 but adds no avatar to the others.
  - A note text of `<b>hi</b>` renders as the literal text `<b>hi</b>`.
- [ ] **Step 2: Run** `npm run e2e`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run e2e`. Expected: all pass.
- [ ] **Step 5: Commit:** `git commit -m "hire: live avatars, headcount, rivals board"`

---

### Task 12: Admin page

**Files:**
- Create: `hire/public/admin/index.html`, `hire/public/admin/admin.js`
- Test: extend `hire/test/e2e/flow.spec.js`

**Interfaces:**
- Consumes: `/api/admin/*` (Task 8), `TIERS`, `STATIONS` (labels).
- Produces: one page, plain HTML and CSS in the office palette.
  - **Ranked table** with these columns:
    - rank, tier emoji and name
    - score
    - company (plus "(confidential)")
    - role
    - base range
    - remote
    - submitted (relative time)
    - day-2 sent ✓
  - **Sorting:** click a column header.
  - **Filters:** tier chips, and a disqualifier dropdown.
  - **Row detail:** clicking a row expands it to show every answer with labels, the breakdown bars per area, the message, and the email and LinkedIn as links.
  - **Actions:** Delete (with a confirm), "Export CSV", and a Notes tab with a delete per note.
  - **Rendering:** all text goes through `textContent`.
- In `env.test`, `requireAccess` accepts the header `X-Test-Admin: 1` only when `DEV=1`. Add a test that this bypass is off without `DEV` to `admin.test.js`.

- [ ] **Step 1: Write the failing e2e test.** After the Task 10 flow, open `/admin` with the test header. Expect one row with 🔥, score 100 and the company. Filter `not_this_time` and expect zero rows. Export, and expect the downloaded CSV to contain the company.
- [ ] **Step 2: Run** `npm run e2e`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run e2e && npx vitest run`. Expected: all pass.
- [ ] **Step 5: Commit:** `git commit -m "hire: private ranking page"`

---

### Task 13: Deploy to hire.nick.day

This task needs Nick. Confirm `DIGEST_TZ` with him first.

**Files:**
- Modify: `hire/wrangler.jsonc` (real `database_id`, vars), `hire/README.md` (full setup, deploy, editing `criteria.js`, rotating secrets)

- [ ] **Step 1: Cloudflare API token.**
  - Call `request_credential` for host `api.cloudflare.com`.
  - Token permissions: Workers Scripts edit, D1 edit, Workers Routes / Custom Domains edit, DNS edit on `nick.day`, Access Apps edit, Turnstile edit.
  - Run wrangler with `CLOUDFLARE_API_TOKEN=dummy`, since the proxy injects the real one.
  - Verify: `npx wrangler whoami` lists Nick's account.
- [ ] **Step 2: Create the D1 database.**
  - Run `npx wrangler d1 create hire` and put the id in `wrangler.jsonc`.
  - Run `npx wrangler d1 migrations apply hire --remote`.
  - Expected: `0001_init.sql` applied.
- [ ] **Step 3: Turnstile widget.** Create it for `hire.nick.day` through the API. Put the sitekey in vars and the secret through `wrangler secret put TURNSTILE_SECRET`, piped, never echoed.
- [ ] **Step 4: Session secret.** `openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET`.
- [ ] **Step 5: Resend.**
  - Nick adds the domain `hire.nick.day` in Resend, or Claude does it through the Resend API with a `request_credential` for `api.resend.com`.
  - Add the DNS records Resend lists to the `nick.day` zone through the Cloudflare API.
  - Nick sets the Worker secret `RESEND_API_KEY` in the Cloudflare dashboard (Workers → hire-nick-day → Settings → Variables and Secrets), because Claude never sees key values.
  - Verify: the Resend domain status is `verified`.
- [ ] **Step 6: Deploy.**
  - Run `npx wrangler deploy` with the custom domain `hire.nick.day` (`routes: [{pattern: "hire.nick.day", custom_domain: true}]`) and `EMAIL_MODE: "resend"` in the production vars.
  - Expected: `curl -sI https://hire.nick.day` gives 200 with `x-robots-tag: noindex`.
- [ ] **Step 7: Cloudflare Access.**
  - Create a self-hosted app for `hire.nick.day/admin*` and `hire.nick.day/api/admin*`, with policy email = `me@nick.day` and One-time PIN login.
  - Put `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` into vars and redeploy. If the token lacks Access permissions, give Nick the 5 dashboard steps instead.
  - Verify: `curl -sI https://hire.nick.day/admin` redirects to the Access login.
- [ ] **Step 8: Live smoke test.**
  - Run the Task 10 flow by hand against production with Nick's own second email, or have Nick do it.
  - Expected:
    - The code email arrives.
    - The Verdict shows.
    - The confirm email arrives.
    - For front-runner or contender, `me@nick.day` gets the instant email.
    - The admin shows the row.
  - Then delete the test row in admin.
- [ ] **Step 9: Commit and push** the `hire/` changes to the working branch. Don't fast-forward `claude/charming-heisenberg-72i0f5`. Pages publishing isn't involved: hire.nick.day is served by the Worker. Tell Nick it's live.
