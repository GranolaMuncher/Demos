# Demos repo

- Every new demo goes into the 3D demo office (`d/office-7c41e2/`). Create demos with `./new-demo.sh <company> <source.html> <wing> "<label>" "<blurb>"`. It adds the desk to `d/office-7c41e2/data.js` automatically. If you add a demo some other way, add its `d(...)` line to `DEMOS` in that file by hand.
- Wings: `revops`, `sales` (Sales & GTM), `fde` (Forward Deployed), `enable` (AI Enablement), `ops` (Ops & Strategy). Pick the wing that matches the role the demo pitches for.
- Office labels and blurbs are anonymised: never put a company name in them. The real name appears only inside the demo itself.
- Demos stay unlisted: keep the noindex tags, and don't link to them from the site.
- GitHub Pages deploys from `claude/charming-heisenberg-72i0f5`. Work on a branch, then fast-forward that branch to publish.
