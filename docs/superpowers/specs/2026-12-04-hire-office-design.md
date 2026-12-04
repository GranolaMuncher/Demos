# hire.nick.day — the recruiter office

A reverse job application, built as a cozy 3D office game. Recruiters walk in, a receptionist checks them in, and they visit stations around the office to tell Nick about the role. Nick gets a ranked view of every submission, and the recruiters get to see they have competition.

## Why

Nick is job hunting and gets a lot of recruiter outreach that doesn't fit. Most of it misses on comp, remote work, quota, or what the role really is. He wants recruiters to qualify themselves against his criteria before he spends time on a call. It should also work as a fun piece of proof-of-work that shows how he builds. The link goes in his LinkedIn bio and stays public until spam shows up.

Success looks like this:
- Recruiters with good-fit roles finish the route and Nick hears about them right away.
- Poor-fit roles find out politely and without wasting anyone's time.
- Nick can compare everything on one private page.

## Goals

- A playful 3D office at **hire.nick.day**, in the same style as the demo office (`d/office-7c41e2/`).
- **Reception**: the receptionist collects who they are and checks them in.
- **Stations** around the office. Each station collects one area of Nick's criteria as structured answers, so the answers can be scored.
- **Mailroom**: an optional free-text message to Nick, "Is there anything else you'd like Nick to know?"
- **The Verdict**: an instant fuzzy tier with a friendly, gentle line.
- **Rivals board**: after the verdict, a recruiter can pin a short note that everyone in the office sees.
- **Multiplayer**: recruiters see each other's avatars and name tags walking around live. A live "N recruiters in the office" count.
- **Email**:
  - To Nick (me@nick.day) when a submission is completed.
  - To the recruiter, the same day, confirming their submission and showing their tier.
  - To the recruiter, the next day, with the leaderboard and their rank.
- **Private ranking page** for Nick only: every submission ranked, with filters, score breakdown and the full message. Nick can delete board notes from here.

## Non-goals (for now)

- **Fighting between recruiters.** It comes later. Build the multiplayer room so player-to-player actions can be added without a rewrite: the server owns room state and relays typed messages.
- Selling this as a customisable product for other job seekers. Reminder set for 2026-12-18. Still, keep Nick's criteria, copy and stations in one config file rather than scattered through code, because that will make the product version easier.
- A Google Sheet. Nick chose the private page instead. A CSV export button on that page is cheap and welcome.
- A listing in the demo office. This is not a demo, so it doesn't get a desk.

## Anti-goals: failure even if it works

- **Rude or mocking tone.** Recruiters are the audience, and Nick is being judged too. Playful and self-aware, never insulting. Early drafts with a "security escorts you out" joke were rejected as too rude.
- **Leaking one recruiter's details to another.** The leaderboard and board never show comp, scores, emails or anything a recruiter entered except what's listed below as public.
- **Broken on phones.** Recruiters will often open the LinkedIn link on mobile. The existing office is keyboard-only. This one must work with touch.
- **Nick's inbox flooded by spam submissions.**

## Nick's criteria (the scoring source)

**Compensation**
- Target $175K–$250K+, ideally a $175K+ base.
- Full-time, with equity and solid health benefits.
- A clean base with a modest bonus or equity. Not a bloated OTE with a 30% variable split, and not an hourly staffing-agency contract.

**Role and scope**
- Core lanes:
  - Senior RevOps
  - Strategy & Operations (GTM or Post-Sales/CS)
  - AI Deployment / Enablement Manager
  - AI Strategist
  - Head of RevOps / Business Systems
  - Any role where he creates, heads or leads a department
- The technical boundary:
  - **Nick owns:** discovery, systems architecture, executive governance, change management and rapid prototyping (Claude Code, MCP, Python, CRM/workflow automation).
  - **Engineering owns:** production code and infrastructure.
- Autonomy: 0-to-1 or transformation-level ownership, not maintaining someone else's queue.

**Location and logistics**
- Fully remote.
- Light travel, under about 20–25%.
- Standard weekday hours.

**Culture**
- Proof-of-work over pedigree.
- High-trust and low-bureaucracy.
- An AI-native or genuinely modernising Series A–C startup, or a high-growth enterprise team.

**Instant disqualifiers.** Any one of these means the tier is "Not this time":
- **SWE in disguise:** production JS/TS, live coding or LeetCode screens, or reviewing engineers' production PRs.
- **Reactive queue work:** deal desk policing, support escalations, or a BPO or contingent contractor seat.
- **A direct sales quota.**
- **Lifestyle drains:** 5 days a week onsite, weekend coverage, or 50%+ travel.
- **A hard bachelor's or MBA requirement** with no equivalent-experience flexibility.

## The flow

1. **Reception (lobby).**
   - The receptionist greets them and collects:
     - first and last name
     - work email
     - LinkedIn URL
     - recruiter type: agency, in-house or founder
     - agency name, if any
     - hiring company
     - a "the client is confidential" checkbox
     - role title
     - job posting link (optional)
   - They get an avatar with a random outfit and a "reroll" button.
   - A Cloudflare Turnstile check runs here.
   - **Email code (Nick's decision):** reception emails a 6-digit code to the work email, and the recruiter enters it before the stations unlock. Nothing else is ever sent to an unconfirmed address.
     - A confirmed email is the recruiter's identity. One recruiter can submit several roles and has one board note.
     - Coming back on another device means entering a fresh code, which restores edit rights to their note.
     - Codes expire after 15 minutes. Code requests are rate-limited per email and per IP.
   - The receptionist then hands them a checklist of stations.
2. **Stations**, in any order. A checklist in the HUD shows progress. Each station is a desk with a themed prop; walking up and pressing E (or tapping) opens a short form styled as a conversation with whoever runs that desk.
   - **Payroll:**
     - base range
     - target bonus % or OTE split
     - equity (yes/no, plus type)
     - health benefits (yes/no)
     - employment type: FTE, contract or contract-to-hire
   - **Architecture desk:**
     - lane: pick the closest core lane, or "other" with a text box
     - is production coding or PR review expected?
     - is there a live-coding or LeetCode screen?
     - which systems they'd own
   - **Corner office:**
     - scope: 0-to-1 build, transformation, or maintain existing
     - does the role build or lead a team or department?
     - who it reports to
   - **Travel agency:**
     - remote policy: fully remote, hybrid with N days onsite, or onsite
     - travel %
     - weekend or on-call coverage?
     - quota-carrying?
   - **Culture lounge:**
     - company stage: seed, Series A–C, later-stage, public or enterprise
     - is a degree required (hard requirement, preferred, or not needed)?
     - how they'd describe the AI posture
     - interview process: number of rounds, timeline
     - is the work reactive queue work (deal desk, escalations, BPO)?
3. **Mailroom** (last, optional). "Is there anything else you'd like Nick to know?" Free text, up to 1,000 characters. It's shown in full to Nick and doesn't affect the score.
4. **The Verdict.** The receptionist reads the folder, a rubber stamp comes down, and the tier is revealed. The current rank is held back: "you'll find out tomorrow 😈". Buttons: **Leave the building** and **Pin a note to the board**.
5. **Rivals board** (a corkboard in the lobby). It shows the latest notes, newest first.
   - **Who can post:** only recruiters who've submitted, one note each, editable.
   - **Length:** up to 140 characters.
   - **Signed with:** first name and company, plus their tier emoji if they opt in.
   - **Moderation:** a basic profanity filter, and the note goes live right away. Nick can delete any note from the private page.
   - Anyone in the office can walk up and read the board.

### Verdict tiers and copy

These are friendly and passive. The exact lines live in config so Nick can tweak them.

| Tier | Stamp | Line |
|---|---|---|
| 🔥 Front-runner | FAST-TRACKED | "This one's going straight to the top of Nick's pile. Thanks for coming in!" |
| 👀 Contender | UNDER REVIEW | "Lots here Nick will like. He'll take a look and may have a question or two." |
| 😬 Long shot | FILED | "Thanks for stopping by! This might not be the closest fit, but Nick appreciates the visit." |
| 🌙 Not this time | NOT A MATCH | "Thanks for coming in! This one includes {disqualifier}, which isn't something Nick's looking for right now." |

For "Not this time", the disqualifier is named in plain words, for example "a sales quota", "a live-coding screen" or "5 days a week onsite". If several are tripped, name the first and add "and a couple of other things".

### Scoring (builder's call, tunable in config)

The score runs 0–100, but **no number is ever shown to recruiters**. It is visible only on Nick's private page.

| Area | Weight |
|---|---|
| Comp: base ≥ $175K, equity, benefits, FTE, clean structure | 30 |
| Role: core lane, Nick-owns/engineering-owns boundary respected | 25 |
| Scope: 0-to-1 or transformation, leads a team | 15 |
| Logistics: fully remote, travel < 20%, weekday hours | 20 |
| Culture: Series A–C or high-growth, degree flexible | 10 |

- Any disqualifier means "Not this time", whatever the score.
- Otherwise: 80+ is Front-runner, 60–79 is Contender, under 60 is Long shot.
- The breakdown by area is stored, so the private page can explain each score.

## Emails

All emails are sent through Resend from a nick.day sender address, for example `reception@hire.nick.day`. The DNS records Resend needs (SPF/DKIM) get added to the nick.day zone on Cloudflare.

- **When Nick hears about a submission (Nick's decision):**
  - **Front-runner and Contender:** an instant email to Nick.
  - **Long shot and Not this time:** one evening digest, sent only on days that have any.
  - Every submission appears on the private page either way.
- **Email code:** sent at reception, see the flow above.
- **To Nick**, per the rule above. The subject shows the tier, the company and the role. The body has every answer, the score breakdown, the Mailroom message and a link to the private page.
- **To the recruiter**, on submit. A warm thank-you, their tier with the same friendly line, and the promise that "the leaderboard drops tomorrow".
- **To the recruiter**, about 24 hours later, sent by an hourly scheduled job.
  - Their current rank: "You're #3 of 11".
  - The top of the leaderboard: rank, hiring company and tier emoji only.
  - A confidential client shows as "Stealth company".
  - No scores, no comp and no names.
  - It goes out once per submission.
  - "Not this time" submissions don't get it (Nick's decision).

## Multiplayer

- One Durable Object per room. It uses WebSocket hibernation so an idle room costs nothing.
- **Position sync:** each client sends its position and facing about 10 times a second while moving, and the room broadcasts them.
- **Shown to others:** an avatar with a name tag ("First name · Company", or "First name · Stealth" for a confidential client), the live headcount, and new board notes as they're pinned.
- **Room size:** up to about 30 people. When a room is full, new arrivals open a second room.
- Visitors who haven't checked in at reception are not shown to others. The headcount still includes them.
- Messages are typed (`join`, `move`, `leave`, `note`, …) so a future `punch` type slots in.

## Private ranking page

- **Location:** `hire.nick.day/admin`, behind Cloudflare Access with a one-time PIN sent to me@nick.day.
- **The table:**
  - **Columns:** rank, tier, score, company, role, base range, remote, submitted at, and whether the day-2 email went out.
  - **Interaction:** sorting, plus filters by tier and by disqualifier.
- **Row detail:** every answer, the score breakdown, the Mailroom message, and the recruiter's contact details.
- **Actions:**
  - delete a submission
  - delete a board note
  - export everything as CSV

## Architecture (approach A, chosen)

| Piece | Cloudflare part |
|---|---|
| Static game + API | One Worker on the custom domain `hire.nick.day`, serving static assets |
| Live room | Durable Object |
| Submissions, notes, email log | D1 |
| Day-2 emails | Cron trigger, hourly |
| Bot check at reception | Turnstile |
| Admin auth | Cloudflare Access |
| Email | Resend API |

- **Rate limits:** submissions and notes are limited per IP.
- **Resend:** Nick already has an account; it needs the `hire.nick.day` sending domain added.
- **Secrets:** the Resend API key and the Turnstile secret are stored as Worker secrets. Deploying needs a Cloudflare API token. Nick gives it through the secure credential form, never in chat.
- **Code:** in this repo under `hire/`, with its own README, and deployed with `wrangler`. Reuse the demo office's three.js setup, avatar, props, palette and UI patterns. Copy them into `hire/` rather than importing across folders, so the two can change independently.
- **Indexing:** the demo office stays `noindex`. hire.nick.day *is* meant to be found from LinkedIn, but there's no need for search indexing. Keep `noindex`.

## Approaches considered

- **A. All on Cloudflare: Worker, Durable Object, D1, Cron, Access, plus Resend.** *Chosen.*
  - DNS is already on Cloudflare, and it's free at this traffic.
  - The Durable Object is built for live rooms, so fighting is easy to add later.
  - The cost: one extra account (Resend) and an API token for deploys.
- **B. GitHub Pages plus Supabase.** Rejected.
  - It splits the project across two platforms.
  - A free Supabase project pauses after a week without traffic, which is bad for a bio link.
- **C. Firebase.** Rejected.
  - Scheduled jobs and outbound email need a paid plan.
  - It ties the project into Google's tooling for little gain.

## Calls made after the builder review (Claude's calls, Nick can override)

- **Several roles per recruiter.** A recruiter can submit more than one role. Each role is its own submission, ranked separately. The board allows one note per recruiter email.
- **Who the leaderboard ranks.** It ranks submissions from the last 30 days and leaves out "Not this time" submissions. The day-2 email shows the top 5 plus the recruiter's own rank. The pool total ("#3 of 11") counts only ranked submissions.
- **Email sender.** Emails go out from the `hire.nick.day` subdomain, so the DNS records for sending don't touch the existing mail setup on nick.day, including whatever SPF record serves me@nick.day.
- **Setup work.** Claude does the DNS, Worker, D1, Durable Object and Access setup through the Cloudflare API, using a token Nick provides through the secure form. If Access can't be set up through the API, Nick follows short dashboard steps instead.
- **demos.nick.day serves `hire/` too.** The repo has `.nojekyll`, so GitHub Pages also serves `hire/` at demos.nick.day/hire/. That's harmless: every piece of data and every admin action goes through the Worker and Access, never static files. The Worker code and admin page hold no secrets.

## Left to the builder

- Exact station layout and furniture, as long as reception and the board are in the lobby and each station is a clearly themed spot.
- Touch controls: tap-to-walk is the expected approach, and tapping a station opens it.
- Form styling within each station.
- How remote avatars are smoothed between updates.
- Profanity filter list.
- Scoring details within the weights above.
- How the day-2 email looks.
