# hire.nick.day

A reverse job application for recruiters, built as a multiplayer 3D office (Cloudflare Worker + three.js). Recruiters walk the office, answer each station's questions about a role, and get a friendly tier at The Verdict. Nick sees the ranked detail on a private page.

Work in progress. This folder currently holds the shared criteria config and scoring.

## Tests

```
npm install   # .npmrc sets legacy-peer-deps (plain resolution hits an npm peer-set bug)
npm test       # vitest: worker (workers pool) + shared/app modules (node)
npm run e2e    # Playwright (iPhone 13 preset) against `wrangler dev --env test` on :8799
```

The e2e run starts its own `wrangler dev` with a fresh local D1 in `.wrangler/e2e-state` (migrations applied first), so rate limits never carry over. It needs the preinstalled Playwright 1.63 Chromium; there is no `playwright install` step.

Dev-only helpers (only when `DEV=1`, as in `env.test`): the Turnstile token `dev-pass` is accepted, and `GET /api/dev/outbox?to=<email>` lists logged emails so tests can read the check-in code. Open `/?debug` to expose `window.__world` (teleport, spot screen positions) and `window.__app`. `/?flat` forces the plain no-WebGL version.

## Editing the criteria

Everything Nick-specific (stations, field copy, weights, thresholds, tier lines, disqualifier labels) lives in `public/shared/criteria.js`. Scoring is in `public/shared/score.js`.
