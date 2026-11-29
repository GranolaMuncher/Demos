# Demos

Company-specific demos by [Nick Day](https://nick.day), served at **demos.nick.day**.

Each demo lives at `d/<company>-<random>/index.html` and is shared only by direct link. Every page carries a `noindex` tag, and nothing on the site links to the demos, so search engines don't list them.

## Add a demo

```bash
./new-demo.sh "Acme" path/to/demo.html
```

The script makes the unlisted folder, adds the noindex tags and the "nick.day" bar at the top if they're missing and prints the link to send. Commit and push to the branch GitHub Pages deploys from (currently `claude/charming-heisenberg-72i0f5`); it goes live in about a minute.

## One-time setup

1. **GitHub Pages:** repo Settings → Pages → Source: *Deploy from a branch*, branch `claude/charming-heisenberg-72i0f5`, folder `/ (root)`. Custom domain: `demos.nick.day` (already set by the `CNAME` file). Tick *Enforce HTTPS* once the certificate is issued.
2. **DNS (Cloudflare):** `CNAME` record, name `demos`, value `granolamuncher.github.io`, proxied. Cloudflare provides HTTPS, so GitHub's "Enforce HTTPS" stays unavailable; that's expected.

## Taking a demo down

Delete its folder and push. The link then shows the 404 page.
