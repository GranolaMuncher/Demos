#!/usr/bin/env bash
# Usage: ./new-demo.sh <company> <source.html> <wing> "<anonymised label>" "<one-line blurb>"
#   wing: revops | sales | fde | enable | ops
# Creates d/<company>-<random>/index.html with noindex tags, adds a desk for it
# in the 3D demo office (d/office-7c41e2/data.js) and prints both links.
# Label and blurb are shown in the office, so they must not name the company.
set -euo pipefail
OFFICE_DATA="d/office-7c41e2/data.js"
WINGS="revops sales fde enable ops"

company=$(echo "${1:?company name required}" | tr '[:upper:] ' '[:lower:]-' | tr -cd 'a-z0-9-')
src=${2:-}
wing=${3:-}
label=${4:-}
blurb=${5:-}

if [[ -z "$wing" || -z "$label" || -z "$blurb" ]]; then
  echo "Every demo also gets a desk in the 3D office, so give a wing, label and blurb:" >&2
  echo "  ./new-demo.sh \"$1\" ${src:-path/to/demo.html} <$(echo $WINGS | tr ' ' '|')> \"Anonymised label\" \"One-line blurb\"" >&2
  exit 1
fi
if [[ " $WINGS " != *" $wing "* ]]; then
  echo "Unknown wing '$wing'. Use one of: $WINGS" >&2
  exit 1
fi
for word in $1; do
  if [[ ${#word} -ge 3 ]] && grep -qiw -- "$word" <<<"$label $blurb"; then
    echo "The label or blurb mentions '$word' from '$1'. Office labels must stay anonymised." >&2
    exit 1
  fi
done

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

# Add a desk for it in the 3D office.
python3 - "$OFFICE_DATA" "$slug" "$wing" "$label" "$blurb" <<'PY'
import json, re, sys
path, slug, wing, label, blurb = sys.argv[1:]
s = open(path).read()
start = s.index("export const DEMOS = [")
end = s.index("];", start)
block = s[start:end]
count = len(re.findall(r"^\s*d\('[^']+',\s*'%s'" % re.escape(wing), block, re.M))
if count >= 8:
    print(f"Warning: the '{wing}' wing already has {count} desks; it is designed for up to 8.")
line = f"  d({json.dumps(slug)}, {json.dumps(wing)}, {json.dumps(label)}, {json.dumps(blurb)}),\n"
open(path, "w").write(s[:end] + line + s[end:])
PY

echo "Created $dir/index.html"
echo "Link:   https://demos.nick.day/$dir/"
echo "Office: added a desk in the '$wing' wing of https://demos.nick.day/d/office-7c41e2/"
