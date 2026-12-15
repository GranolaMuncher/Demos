# Interactive Demos v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A copy-and-edit starter for interactive version 2 demos, a version 2 office whose desks open them, and a script that creates one and adds its desk.

**Architecture:** The starter is one self-contained HTML file (inline CSS/JS): a `DEMO` data object at the top drives a shell (setup → steps → closing) and five block renderers. The version 2 office is a copy of `d/office-7c41e2/` at `/office-818bc1/` with its own `data.js`. `new-demo-v2.sh` copies the starter into `d/<slug>/v2/` and appends a desk line.

**Tech Stack:** Plain HTML/CSS/JS, no build. Bash + Python 3 for the script (like `new-demo.sh`). Tests: Node 22 `node:test` + the pre-installed Playwright (`require('playwright')`, CommonJS `.cjs` files), and bash.

**Spec:** `docs/superpowers/specs/2026-12-04-interactive-demos-v2-design.md`

## Global Constraints

- Never modify `d/office-7c41e2/` or any existing `d/<slug>/index.html`. `new-demo.sh` stays unchanged.
- Every demo page and the template: `<meta name="robots" content="noindex, nofollow, noarchive">` and `<meta name="referrer" content="no-referrer">`, plus the nickbar exactly as `new-demo.sh` writes it.
- Office desk labels and blurbs never name a company. Slugs in `data.js` may.
- New office folder: `office-818bc1/` at repo root. Starter: `templates/demo-v2/index.html`.
- Version 2 demo path: `d/<slug>/v2/index.html`; office URL for it: `../d/<slug>/v2/`.
- No external requests except Google Fonts (and three.js from jsDelivr in the office, as today). No storage, no timers that pressure the reader, no scores.
- Look: Inter Tight + IBM Plex Mono, light and dark via `prefers-color-scheme`, accent in one CSS variable `--accent`. Buttons ≥ 44px tall, visible focus, `prefers-reduced-motion` respected.
- The demo must never call `preventDefault()` on Escape (the office closes its viewer on Escape inside the iframe).
- Commits end with the session's Co-Authored-By/Claude-Session lines. Work on `claude/elegant-goodall-ago3m3`; do not touch the Pages branch.

## Review Focus

1. Going back to a finished step: the block shows the reader's earlier result, with no duplicated content or listeners → test in Task 1 (shell) and each block task.
2. Leaving "watch it run" mid-playback (rail jump, back, restart): playback stops; no log lines land in another step → test in Task 3.
3. Running `new-demo-v2.sh` twice for the same company: refuses, writes nothing, adds no second desk → test in Task 6.
4. Phone width (375px): no horizontal scroll on any screen → test in Task 5.
5. Escape pressed inside the demo: the event is not default-prevented → test in Task 5.

---

## Test harness (used by every Playwright test)

`tests/helpers.cjs` (created in Task 1):
- `serve(): Promise<{ base: string, close(): void }>`: starts `python3 -m http.server <free port> --bind 127.0.0.1` with cwd = repo root, waits until it answers, returns `base` like `http://127.0.0.1:PORT`.
- `withPage(path, fn, { width = 1280, height = 900 } = {})`: launches chromium, opens `base + path`, collects `pageerror`/console errors into `page.errors`, runs `fn(page)`, closes everything. Fails the test if `page.errors` is non-empty after `fn`.

Run all tests: `node --test tests/`

Test hooks in the starter (stable selectors every task uses):
- Screens: `[data-screen="setup"]`, `[data-screen="step"]`, `[data-screen="closing"]`; exactly one is visible.
- Rail: `[data-rail] button[data-step-index="N"]`, with `aria-current="step"` on the current one and `data-done="true"` once finished.
- Block root: `[data-block="call"|"levers"|"run"|"queue"|"break"]`.
- After-note: `[data-after]` inside the step screen, hidden until the block reports done.

---

### Task 1: Starter shell

**Files:**
- Create: `templates/demo-v2/index.html`
- Create: `tests/helpers.cjs`, `tests/starter-shell.test.cjs`

**Interfaces:**
- Produces, inside the starter's `<script>`:
  - `const DEMO = { accent, hasOriginal, setup: { kicker, title, body, duration, cta }, steps: [{ title, frame, block, data, after }], closing: { title, body, points: string[], cta } }`
  - `const BLOCKS = { [name]: (root: HTMLElement, data: object, done: (result) => void, prev?: result) => (() => void) | void }`. A renderer builds into `root`, calls `done(result)` when the reader has finished the interaction, receives the earlier `result` as `prev` when revisited (and must show it), and may return a cleanup function the shell calls on leaving the step.
  - Shell functions: `showSetup()`, `goToStep(i: number)`, `showClosing()`. State: `const state = { results: [] }`.
- Task 1 registers one placeholder block `BLOCKS.note` (a paragraph and a "Continue" button that calls `done(true)`) so the shell is testable; later tasks add the real five.

- [ ] **Step 1: Write the failing tests** in `tests/starter-shell.test.cjs` (path `/templates/demo-v2/`):
  - `setup shows first`: only `[data-screen="setup"]` visible; its start button moves to step 0 with rail item 0 `aria-current="step"`.
  - `finishing a block reveals the after-note and marks the rail done`.
  - `rail jumps to any step`, including ones not done yet (nothing gated).
  - `going back keeps the earlier result`: finish step 0, go to 1, click rail 0 → `[data-after]` visible, block rendered once (`querySelectorAll('[data-block]').length === 1`).
  - `last step's next goes to closing`; closing has a restart button returning to setup with `state.results` cleared, and a link `href="../"` only when `DEMO.hasOriginal` is true (default `false` → no link; then `page.evaluate(() => { DEMO.hasOriginal = true; showClosing(); })` → link present).
  - `head has noindex and no-referrer meta`, and `.nickbar` exists with the nick.day link.
- [ ] **Step 2: Run** `node --test tests/starter-shell.test.cjs` → FAIL (404 / selectors missing).
- [ ] **Step 3: Implement the shell** in `templates/demo-v2/index.html`: the CSS base from the spec's look (variables for light/dark, `--accent`), the nickbar, setup/step/closing screens, rail (an `<ol>` of buttons; on narrow screens it scrolls horizontally inside itself, not the page), Back/Next buttons, and the placeholder `note` block. Sample `DEMO` for now: three `note` steps.
- [ ] **Step 4: Run** `node --test tests/starter-shell.test.cjs` → PASS.
- [ ] **Step 5: Commit** `git add templates tests && git commit -m "Version 2 demo starter: shell with setup, steps and closing"`

### Task 2: Blocks "make the call" and "pull the levers"

**Files:**
- Modify: `templates/demo-v2/index.html` (add `BLOCKS.call`, `BLOCKS.levers` and their CSS)
- Create: `tests/starter-blocks-a.test.cjs`

**Interfaces:**
- Consumes: `BLOCKS` renderer contract from Task 1.
- `call` data: `{ situation: { title, facts: [label, value][] }, choices: [{ id, label }], recommended: id, why: string, outcomes: { [id]: string } }`. Result: `{ choice: id }`.
- `levers` data: `{ levers: [{ id, label, min, max, step, value, unit }], compute: (values) => [{ label, value: string }] , note }`. Result: the final `values` object. `compute` is a function in the data (it's a JS file, not JSON).

- [ ] **Step 1: Write failing tests** (load the starter, then replace `DEMO.steps` via `page.evaluate` with one step of the block under test and call `goToStep(0)`):
  - `call: choosing shows the reader's choice beside the recommendation and why`: click a non-recommended choice → both labels and `why` visible, `[data-after]` visible; choices are then disabled; no text says "wrong" or shows a score.
  - `call: revisit shows the earlier choice` (Review Focus 1).
  - `levers: output updates while dragging`: set a range input with `fill`/`evaluate` + `input` event → output text changes immediately.
  - `levers: done fires on "Use these numbers" button`; revisiting restores slider positions.
  - `levers: each slider has a visible label and current value`.
- [ ] **Step 2: Run** `node --test tests/starter-blocks-a.test.cjs` → FAIL.
- [ ] **Step 3: Implement** `BLOCKS.call` (situation card, choice buttons, side-by-side reveal) and `BLOCKS.levers` (labelled `<input type="range">`s, output tiles recomputed on `input`, confirm button).
- [ ] **Step 4: Run** → PASS; also re-run `tests/starter-shell.test.cjs` → PASS.
- [ ] **Step 5: Commit** `"Version 2 starter: make-the-call and pull-the-levers blocks"`

### Task 3: Block "watch it run"

**Files:**
- Modify: `templates/demo-v2/index.html` (`BLOCKS.run`)
- Create: `tests/starter-run.test.cjs`

**Interfaces:**
- `run` data: `{ events: [{ at: string /* e.g. "6:02am" */, text }], checkpoint: { afterEvent: number, question, options: [{ id, label, continueWith: [{ at, text }] }] }, tickMs: 700 }`. Result: `{ option: id }`.
- Playback: Play button reveals events one per `tickMs` (instant when `prefers-reduced-motion`), plus a "Skip to the end" button that reveals all remaining up to the checkpoint. At `checkpoint.afterEvent` playback pauses and shows the question; the chosen option's `continueWith` events then play out and `done` fires after the last.
- The renderer returns a cleanup that clears its timer.

- [ ] **Step 1: Write failing tests:**
  - `run: play reveals events in order and pauses at the checkpoint` (use `tickMs: 10` in the test data).
  - `run: skip reveals everything up to the checkpoint at once`.
  - `run: the chosen option's events follow, then the after-note shows`.
  - `run: leaving mid-playback stops it` (Review Focus 2): play, click rail to another step after one tick, wait 200ms, return → no events were added while away; and no `.log` lines exist inside the other step.
  - `run: revisit after done shows the full log and the choice`.
- [ ] **Step 2: Run** `node --test tests/starter-run.test.cjs` → FAIL.
- [ ] **Step 3: Implement** `BLOCKS.run` (log list with `aria-live="polite"`, checkpoint card, cleanup).
- [ ] **Step 4: Run** → PASS, plus earlier test files.
- [ ] **Step 5: Commit** `"Version 2 starter: watch-it-run block"`

### Task 4: Blocks "clear the queue" and "break it"

**Files:**
- Modify: `templates/demo-v2/index.html` (`BLOCKS.queue`, `BLOCKS.break`)
- Create: `tests/starter-blocks-b.test.cjs`

**Interfaces:**
- `queue` data: `{ items: [{ id, title, detail, suggestion, manualMinutes }], aiMinutes: number }`. Each item has Accept / Override; Override reveals a short note (`overrideNote` optional per item, default "You'd handle this one yourself."). A tally shows `cleared / items.length` and minutes saved = Σ(manualMinutes − aiMinutes) over accepted items. `done` fires when every item is decided. Result: `{ [id]: 'accept'|'override' }`.
- `break` data: `{ inputs: [{ id, label, input, caughtBy, whatTheySee }], cleanRun: string }`. Picking an input and pressing Run shows `caughtBy` and `whatTheySee`; `done` fires after the first run; the reader can keep trying others. Result: ids tried.

- [ ] **Step 1: Write failing tests:**
  - `queue: tally counts cleared items and minutes saved` with two items (manual 12 and 20, aiMinutes 2): accept first → "1 / 2" and "10 min"; override second → "2 / 2", still "10 min", after-note visible.
  - `queue: revisit keeps decisions`.
  - `break: running a bad input shows the safeguard and what the person sees`; trying a second input also works; revisit lists both as tried.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** both blocks.
- [ ] **Step 4: Run** → PASS, plus earlier test files.
- [ ] **Step 5: Commit** `"Version 2 starter: clear-the-queue and break-it blocks"`

### Task 5: Sample content and quality pass

**Files:**
- Modify: `templates/demo-v2/index.html` (replace the placeholder `DEMO` with sample content; remove `BLOCKS.note`)
- Create: `tests/starter-quality.test.cjs`
- Create: `templates/demo-v2/README.md` (how to adapt a copy: edit `DEMO`, delete unused blocks' steps, set `--accent`; keep 2–4 steps)

**Interfaces:**
- Sample company: fictional and unnamed ("a 300-person B2B software company"). Setup: "You're the new RevOps lead. It's Monday, 6am." Five steps, one per block, in this order: watch it run (Monday pipeline prep), make the call (a discount request), clear the queue (inbound leads to route), pull the levers (next quarter's forecast), break it (a malformed lead record). Closing: what this looks like at their company, what Nick would build first.

- [ ] **Step 1: Write failing tests:**
  - `sample runs end to end`: click through setup → all five steps completing each block → closing, with no page errors.
  - `no horizontal scroll at 375px` on setup, every step and closing (Review Focus 4): `document.documentElement.scrollWidth <= 375`.
  - `escape is never default-prevented` (Review Focus 5): add a capturing-phase listener on `window` recording `defaultPrevented` in a bubbling listener, press Escape on setup, in each block and on closing → always `false`.
  - `dark mode renders` with `colorScheme: 'dark'`: body background differs from light.
  - `reduced motion`: with `reducedMotion: 'reduce'`, Play in the run step shows all events up to the checkpoint without waiting.
  - `every button is at least 44px tall` on each screen.
  - `no "note" block remains` and `DEMO.hasOriginal === false` in the template.
- [ ] **Step 2: Run** `node --test tests/starter-quality.test.cjs` → FAIL.
- [ ] **Step 3: Write the sample content and fix whatever the quality tests surface.** Then take screenshots of setup, each step and closing at 1280 and 375 (dark and light) into the scratchpad and look at them.
- [ ] **Step 4: Run** `node --test tests/` → all PASS.
- [ ] **Step 5: Commit** `"Version 2 starter: sample content, README, mobile/dark/a11y checks"`

### Task 6: Version 2 office

**Files:**
- Create: `office-818bc1/` (copy of every file in `d/office-7c41e2/`)
- Modify: `office-818bc1/data.js`, `office-818bc1/ui.js`, `office-818bc1/index.html` (title only)
- Create: `tests/office-v2.test.cjs`

**Interfaces:**
- `office-818bc1/data.js`: `export { TALLY } from '../d/office-7c41e2/data.js';` replaces the local `TALLY`; `d()` builds `url: \`../d/${slug}/v2/\``; `export const DEMOS = [\n];` (empty; the script appends lines before `];` exactly as in the old file).
- `office-818bc1/ui.js`: when `DEMOS.length === 0`, the welcome body reads "New interactive demos are being set up. Have a wander." and the directory/stat counts show "0" without errors. Otherwise "working demos" becomes "interactive demos".
- Title: `Demo Office`, unchanged otherwise.

- [ ] **Step 1: Write failing tests:**
  - `old office untouched`: `git diff --quiet HEAD -- d/office-7c41e2` (via `child_process`) succeeds.
  - `new office loads with zero desks`: `/office-818bc1/` renders the canvas, no page errors, welcome text contains "being set up".
  - `new office shares the tally`: importing both `data.js` files in Node gives the same `TALLY` object values.
  - `urls point at v2`: in Node, copy `office-818bc1/data.js` to a temp file beside it with one appended entry `d("example-abc123", "revops", "Label", "Blurb"),`, import it, assert `DEMOS[0].url === '../d/example-abc123/v2/'`, delete the temp file.
  - `has noindex meta`.
- [ ] **Step 2: Run** `node --test tests/office-v2.test.cjs` → FAIL.
- [ ] **Step 3: Copy and edit** per Interfaces.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `"Version 2 office at office-818bc1: same rooms, desks open v2 demos"`

### Task 7: `new-demo-v2.sh` and CLAUDE.md

**Files:**
- Create: `new-demo-v2.sh` (executable)
- Modify: `CLAUDE.md`
- Create: `tests/new-demo-v2.test.sh`

**Interfaces:**
- Usage: `./new-demo-v2.sh <company or existing slug> [source.html] <wing> "<label>" "<blurb>"`, same argument order as `new-demo.sh`. Source may be `-` or empty to mean the starter.
- Slug resolution: if `d/$1/` exists → use it (`hasOriginal` true when `d/$1/index.html` exists). Else normalise as `new-demo.sh` does and create `<company>-<6 hex>`; if any `d/<company>-*` exists, print `Note: d/<match>/ exists; pass that slug to add a v2 to it.` to stderr and continue.
- For an existing slug, label/blurb default to its entry in `d/office-7c41e2/data.js` when omitted (wing too).
- Refuses (exit 1, nothing written) if `d/<slug>/v2/index.html` already exists or the slug is already in `office-818bc1/data.js`.
- Copies source or `templates/demo-v2/index.html`; with the starter, sets `hasOriginal: true|false` in `DEMO`. Adds noindex/referrer meta and nickbar if missing (reuse `new-demo.sh`'s exact snippets). Same anonymisation check and wing validation as `new-demo.sh`. Appends `  d("<slug>", "<wing>", "<label>", "<blurb>"),` to `office-818bc1/data.js` before `];`.
- Prints `Created d/<slug>/v2/index.html`, `Link:   https://demos.nick.day/d/<slug>/v2/`, `Office: https://demos.nick.day/office-818bc1/`.

- [ ] **Step 1: Write `tests/new-demo-v2.test.sh`**: copies the repo (minus `.git`) into a temp dir and runs cases there, asserting with exit codes and `grep`:
  - new company → `d/acme-*/v2/index.html` exists with `hasOriginal: false`, noindex meta, nickbar; one new desk line in `office-818bc1/data.js`; `d/office-7c41e2/data.js` unchanged (`cmp` with the original).
  - existing slug `retell-ai-2c746c` with no label/blurb → v2 created with `hasOriginal: true`; desk line carries the old office's label and blurb.
  - same slug again → exit 1, no second desk line (Review Focus 3).
  - label containing the company name → exit 1, nothing written.
  - unknown wing → exit 1.
  - custom source file → its content is used and gets noindex + nickbar.
- [ ] **Step 2: Run** `bash tests/new-demo-v2.test.sh` → FAIL (script missing).
- [ ] **Step 3: Implement** `new-demo-v2.sh` per Interfaces.
- [ ] **Step 4: Run** `bash tests/new-demo-v2.test.sh` → PASS; `node --test tests/` → PASS.
- [ ] **Step 5: Update `CLAUDE.md`**: reword the first bullet so originals go in `d/office-7c41e2/` via `new-demo.sh`, and add: "Version 2 (interactive) demos: `./new-demo-v2.sh <company or slug> [source.html] <wing> "<label>" "<blurb>"` copies `templates/demo-v2/` into `d/<slug>/v2/` and adds the desk to the version 2 office `office-818bc1/`. Originals and the original office are never edited."
- [ ] **Step 6: Commit** `"new-demo-v2.sh: create version 2 demos and their desks; document the workflow"` and push the branch.
