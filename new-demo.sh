#!/usr/bin/env bash
# Usage: ./new-demo.sh <company> [source.html]
# Creates d/<company>-<random>/index.html with noindex tags and prints its link.
set -euo pipefail
company=$(echo "${1:?company name required}" | tr '[:upper:] ' '[:lower:]-' | tr -cd 'a-z0-9-')
src=${2:-}
slug="$company-$(od -An -N6 -tx1 /dev/urandom | tr -d " \n" | cut -c1-6)"
dir="d/$slug"
mkdir -p "$dir"
if [[ -n "$src" ]]; then
  cp "$src" "$dir/index.html"
else
  sed "s|Demos by Nick Day|Demo for $1|" index.html > "$dir/index.html"
fi
if ! grep -q 'name="robots"' "$dir/index.html"; then
  sed -i.bak 's|<head>|<head>\n<meta name="robots" content="noindex, nofollow, noarchive">\n<meta name="referrer" content="no-referrer">|' "$dir/index.html" && rm -f "$dir/index.html.bak"
fi
if ! grep -q 'class="nickbar"' "$dir/index.html"; then
  python3 - "$dir/index.html" <<'PY'
import sys
p = sys.argv[1]
bar = ('<div class="nickbar" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;'
       'padding:10px max(5vw,16px);font-size:14px;border-bottom:1px solid rgba(127,127,127,.25)">'
       '<span style="opacity:.75">A demo built by Nicholas Day</span>'
       '<a href="https://nick.day" style="color:inherit;font-weight:700">See more of my work at nick.day →</a></div>')
s = open(p).read()
if "<body>" in s:
    open(p, "w").write(s.replace("<body>", "<body>\n" + bar, 1))
else:
    print("Warning: no <body> tag; add the nick.day bar by hand")
PY
fi
echo "Created $dir/index.html"
echo "Link: https://demos.nick.day/$dir/"
