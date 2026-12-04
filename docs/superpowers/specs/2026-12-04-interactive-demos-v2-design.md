# Interactive demos (version 2) and the version 2 office

## Why

Each demo is a pitch to one company: a link sent to that company's hiring
manager or recruiter, showing what Nick would build in the role. Today every
demo is a dashboard. It informs, but it isn't interesting: the reader looks at
it rather than doing anything with it.

Version 2 turns each demo into something the reader works through: they step
into the role for a few minutes, make the calls the job makes, and see the
result. It is not a game. These are not game-developer roles, so the
interaction should feel like a well-built work tool, the kind of thing a
RevOps, GTM, forward-deployed, enablement or ops person actually ships.

## Who it's for

- One hiring manager or recruiter per company. They open their own demo and
  almost certainly nothing else.
- Each version 2 demo stands alone and is complete. No time budget: it can
  take a few minutes and go deep, but must be obvious what to do at every point.

## Goals

- A reusable **starter** that a new version 2 demo is copied from.
- A **version 2 office**: a copy of the current 3D office whose desks open
  version 2 demos.
- A **script** that creates a version 2 demo and adds its desk to the new
  office.
- Later, one at a time as needed: version 2 demos for existing companies.

## Non-goals

- Changing the original demos or the original office in any way.
- Interacting with objects in the 3D rooms (picking things up, physics). The
  office stays a place to walk; the interaction lives in the demo panel.
- Game mechanics: scores, lives, timers, levels, leaderboards.
- A backend, live AI calls, logins or saved progress. All data is fictional and
  baked into the page.
- Converting all 23 existing demos now.

## Anti-goals (a failure even if it works)

- It reads as a game, not as work. A hiring manager should think "this person
  understands my team's job," not "cute minigame."
- The reader can't tell what to do next.
- A company name appears in what the office shows: desk labels and blurbs.
  Folder names (slugs) in the office's `data.js` may carry the company name,
  as the original office already does; the URL's random suffix keeps it
  unguessable.
- A link already sent changes or breaks.

## Constraints (from the repo)

- Static site on GitHub Pages, deployed by fast-forwarding
  `claude/charming-heisenberg-72i0f5`.
- Demos stay unlisted: noindex/nofollow/noarchive and no-referrer meta tags,
  never linked from the site, folder names carry a random suffix.
- Every demo page carries the "A demo built by Nicholas Day" bar
  (`class="nickbar"`), as `new-demo.sh` adds today.
- Demos run inside the office's iframe viewer and also standalone in a tab.
  The office closes the viewer on Escape (it listens inside the iframe), so a
  demo must not rely on Escape for its own controls.
- Office labels and blurbs are anonymised.

## Layout (decided)

```
/office-<random>/                 the version 2 office (new)
/d/office-7c41e2/                 the original office, untouched
/d/<company>-<random>/index.html  original demo, untouched
/d/<company>-<random>/v2/index.html  version 2 demo
```

- The new office sits at the site root, outside the demo folders, with a random
  suffix so it stays unguessable.
- A version 2 demo for an existing company lives in that company's folder, in
  `v2/`. A company with no original gets a new `d/<company>-<random>/` folder
  holding only `v2/`.

## Approaches considered

1. **Copy-and-edit starter file (chosen).** One self-contained HTML file with
   the shell and ready-made blocks for each interaction style. A version 2 demo
   starts as a copy and is rewritten for the company. Every demo is frozen once
   sent and free to go off-script. Cost: improvements to the starter don't
   reach older demos.
2. Shared engine plus a short per-demo script. Fastest to author and most
   consistent, but an engine change alters every demo already sent, and
   anything new means changing the engine.
3. Shared engine copied into each demo. Frozen like 1, quick like 2, but two
   layers to understand, and customising means editing the copied engine anyway.

Nick picked 1: the demos are one-off pitches where content matters most, each
should stay as it was when sent, and the originals already work as single files.

## The starter

One self-contained `index.html` (inline CSS and JS, no build step, no external
requests other than Google Fonts, matching the originals).

### Shell: the arc every demo follows

1. **Setup screen.** Puts the reader in the seat: who they are, the moment
   ("You're the new RevOps lead. It's Monday, 6am."), what they'll do, roughly
   how long it takes. One clear start button.
2. **Steps.** Two to four hands-on steps, shown with a step rail
   (step names, current step, done steps). Each step is one block (below) plus
   a short framing line and a short "what just happened" note after the reader
   acts. The reader can go back to an earlier step and jump to any step from
   the rail; nothing is locked.
3. **Closing screen.** Ties what they did back to the role: what this would
   look like at their company, what Nick would build first, and links to
   restart and, when one exists, to the original dashboard (`../`).

### Blocks: the five interaction styles

Each block is a self-contained section of markup + a small JS function fed by a
plain data object at the top of the file, so a demo is mostly edited by
changing data and copy.

- **Make the call.** A situation card (e.g. a discount request, an inbound lead)
  with two to four choices. After choosing, show what the system recommends
  and why, side by side with the reader's choice. Not right/wrong scoring:
  "here's what the rules and data say."
- **Pull the levers.** Two to five sliders or toggles driving a live output
  (a number, a small chart, a table). Output updates as they drag.
- **Watch it run.** A play button steps through a timeline of automated
  actions with a short log line each. It pauses at a human sign-off where the
  reader approves, edits or rejects, and the run continues according to
  that choice.
- **Clear the queue.** A list of items (contracts, tickets, claims), each with
  an AI suggestion. Reader accepts or overrides each; a running tally shows
  items cleared and time saved versus doing it by hand.
- **Break it.** Pick a bad input from a short list (messy data, an edge case, a
  drifted model output) and run it; show which safeguard catches it and what
  the person sees.

### Sample content

The starter ships filled with a fictional, unnamed example company so it runs
and can be judged on its own. It uses every block once so each can be seen
working; a real demo deletes the blocks it doesn't use.

### Look and quality bar

- Same visual family as the originals (Inter Tight / IBM Plex Mono, light
  panels, soft borders, light and dark mode), with an accent colour set in one
  CSS variable so each demo can take on the company's feel.
- Works in the office iframe and at full width, down to phone width.
- Keyboard usable, visible focus, buttons at least 44px tall, respects
  reduced motion.
- No timers that pressure the reader; animations are short and skippable.

## The version 2 office

- Copy `d/office-7c41e2/` to `/office-<random>/`. The rooms, avatar, wings and
  viewer stay the same.
- Its `data.js` lists only version 2 demos, with URLs pointing at
  `../d/<slug>/v2/`. It starts with no desks (or just the ones made so far).
- The lobby job-hunt tally: the new office imports `TALLY` from the old office's
  `data.js`, so there is one place to update both. *(Builder's call; see below.)*

## The script

A new script, `new-demo-v2.sh`, alongside the unchanged `new-demo.sh`:

```
./new-demo-v2.sh <company or existing slug> [source.html] <wing> "<label>" "<blurb>"
```

- If the first argument matches an existing `d/<slug>/`, it writes
  `d/<slug>/v2/index.html`; otherwise it creates `d/<company>-<random>/v2/`.
- With no source file, it copies the starter. It adds the noindex/referrer tags
  and nickbar if missing, as `new-demo.sh` does.
- It runs the same anonymisation check on label and blurb, and adds the desk to
  the new office's `data.js`. For an existing slug, label and blurb default to
  that demo's entry in the old office if not given.
- It prints the demo link and the new office link.

- Folder matching takes the exact slug only (`athena-c4585f`); a bare company
  name that matches an existing folder's prefix gets a warning, not a guess.

`CLAUDE.md` gets a short section describing the version 2 workflow, and its
"every new demo goes into the office" rule is reworded: originals go in the
original office, version 2 demos go in the new one.

## Calls made by Claude (correct any)

- Starter location: `templates/demo-v2/index.html`, with noindex tags.
- Reader can jump between steps freely; nothing is gated.
- The closing screen links to the original dashboard when one exists.
- The new office shares `TALLY` with the old one rather than keeping a copy.
- Separate `new-demo-v2.sh` rather than a flag on `new-demo.sh`, so the original
  workflow can't be affected.

## Left to the builder

- Exact markup, JS structure and CSS of the shell and blocks.
- The fictional sample company and its content.
- The random suffix for the new office folder.
- Small visual details within the look described above.
- Handling the new office with zero desks gracefully.
