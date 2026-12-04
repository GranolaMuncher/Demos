# hire.nick.day

A reverse job application for recruiters, built as a multiplayer 3D office (Cloudflare Worker + three.js). Recruiters walk the office, answer each station's questions about a role, and get a friendly tier at The Verdict. Nick sees the ranked detail on a private page.

Work in progress. This folder currently holds the shared criteria config and scoring.

## Tests

```
npm install   # .npmrc sets legacy-peer-deps (plain resolution hits an npm peer-set bug)
npm test
```

## Editing the criteria

Everything Nick-specific (stations, field copy, weights, thresholds, tier lines, disqualifier labels) lives in `public/shared/criteria.js`. Scoring is in `public/shared/score.js`.
