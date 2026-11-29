# Demos

Company-specific demos by [Nick Day](https://nick.day), served at **demos.nick.day**.

Each demo lives at `d/<company>-<random>/index.html` and is shared only by direct link. Every page carries a `noindex` tag, and nothing on the site links to the demos, so search engines don't list them.

## Add a demo

```bash
./new-demo.sh "Acme" path/to/demo.html
```

The script makes the unlisted folder, adds the noindex tags if they're missing and prints the link to send. Commit and push to `main`; GitHub Pages publishes it in about a minute.

## One-time setup

1. **GitHub Pages:** repo Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`. Custom domain: `demos.nick.day` (already set by the `CNAME` file). Tick *Enforce HTTPS* once the certificate is issued.
2. **DNS:** at your domain registrar for nick.day, add a `CNAME` record: name `demos`, value `granolamuncher.github.io`.

## Taking a demo down

Delete its folder and push. The link then shows the 404 page.
