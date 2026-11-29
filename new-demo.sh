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
echo "Created $dir/index.html"
echo "Link: https://demos.nick.day/$dir/"
