# Demos repo

- Every new original (dashboard) demo goes into the original 3D demo office (`d/office-7c41e2/`). Create them with `./new-demo.sh <company> <source.html> <wing> "<label>" "<blurb>"`. It adds the desk to `d/office-7c41e2/data.js` automatically. If you add a demo some other way, add its `d(...)` line to `DEMOS` in that file by hand.
- Version 2 (interactive) demos: `./new-demo-v2.sh <company or slug> [source.html] <wing> "<label>" "<blurb>"` copies `templates/demo-v2/` into `d/<slug>/v2/` and adds the desk to the version 2 office `office-818bc1/`. Given just an existing slug, it takes wing, label and blurb from the original office. Originals and the original office are never edited. See `templates/demo-v2/README.md` for adapting the starter.
- Tests: `node --test tests/*.test.cjs` and `bash tests/new-demo-v2.test.sh`.
- Wings: `revops`, `sales` (Sales & GTM), `fde` (Forward Deployed), `enable` (AI Enablement), `ops` (Ops & Strategy). Pick the wing that matches the role the demo pitches for.
- Office labels and blurbs are anonymised: never put a company name in them. The real name appears only inside the demo itself.
- Demos stay unlisted: keep the noindex tags, and don't link to them from the site.
- GitHub Pages deploys from `claude/charming-heisenberg-72i0f5`. Work on a branch, then fast-forward that branch to publish.
