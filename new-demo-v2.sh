#!/usr/bin/env bash
# Usage: ./new-demo-v2.sh <company or existing slug> [source.html] <wing> "<anonymised label>" "<one-line blurb>"
#        ./new-demo-v2.sh <existing slug>        (wing, label and blurb come from the original office)
#   wing: revops | sales | fde | enable | ops
# Creates an interactive version 2 demo at d/<slug>/v2/index.html, from the
# starter in templates/demo-v2/ unless a source file is given, and adds its desk
# to the version 2 office (office-818bc1/data.js). Originals, new-demo.sh and the
# original office are never touched. Label and blurb must not name the company.
set -euo pipefail
cd "$(dirname "$0")"
OFFICE_DATA="office-818bc1/data.js"
OLD_OFFICE_DATA="d/office-7c41e2/data.js"
STARTER="templates/demo-v2/index.html"
WINGS="revops sales fde enable ops"

first=${1:?company name or existing slug required}
shift
# Accept a path to the folder too (tab completion): ./d/<slug>/ -> <slug>
first=${first#./}; first=${first#d/}; first=${first%/}
src=""
if [[ $# -gt 0 && " $WINGS " != *" $1 "* ]]; then src=$1; shift; fi
[[ "$src" == "-" ]] && src=""
wing=${1:-}; label=${2:-}; blurb=${3:-}

if [[ -n "$src" && ! -f "$src" ]]; then
  echo "Source file '$src' not found." >&2; exit 1
fi

# Existing folder? Use it; fill in anything missing from the original office's desk.
if [[ "$first" =~ ^[a-z0-9-]+$ && -d "d/$first" && "$first" != office-* ]]; then
  slug=$first
  company=${slug%-*}
  has_original=false; [[ -f "d/$slug/index.html" ]] && has_original=true
  from_original=false
  if [[ -z "$wing" || -z "$label" || -z "$blurb" ]]; then
    [[ -z "$label" && -z "$blurb" ]] && from_original=true
    IFS=$'\t' read -r o_wing o_label o_blurb < <(python3 - "$OLD_OFFICE_DATA" "$slug" <<'PY'
import re, sys
path, slug = sys.argv[1:]
for m in re.finditer(r"""^\s*d\(\s*(['"])(.+?)\1\s*,\s*(['"])(.+?)\3\s*,\s*(['"])(.+?)\5\s*,\s*(['"])(.+?)\7\s*\)""", open(path).read(), re.M):
    if m.group(2) == slug:
        print("\t".join([m.group(4), m.group(6), m.group(8)])); break
PY
    ) || true
    wing=${wing:-${o_wing:-}}; label=${label:-${o_label:-}}; blurb=${blurb:-${o_blurb:-}}
  fi
  name_words=$(tr '-' ' ' <<<"$company")
else
  company=$(echo "$first" | tr '[:upper:] ' '[:lower:]-' | tr -cd 'a-z0-9-')
  if [[ -z "${company//-/}" ]]; then
    echo "'$first' has no letters or digits to make a folder name from." >&2; exit 1
  fi
  slug=""
  has_original=false
  from_original=false
  name_words=$first
  for match in d/"$company"-*/; do
    if [[ -d "$match" ]]; then
      echo "${match%/}/ already exists for this company. To add a v2 to it, run: ./new-demo-v2.sh ${match#d/}" | sed 's|/$||' >&2
      exit 1
    fi
  done
fi

if [[ -z "$wing" || -z "$label" || -z "$blurb" ]]; then
  echo "Every v2 demo gets a desk in the version 2 office, so give a wing, label and blurb:" >&2
  echo "  ./new-demo-v2.sh \"$first\" [source.html] <$(echo $WINGS | tr ' ' '|')> \"Anonymised label\" \"One-line blurb\"" >&2
  exit 1
fi
if [[ " $WINGS " != *" $wing "* ]]; then
  echo "Unknown wing '$wing'. Use one of: $WINGS" >&2; exit 1
fi
# Labels copied from the original office were already checked when that desk was made.
$from_original || for word in $name_words; do
  if [[ ${#word} -ge 3 ]] && grep -qiw -- "$word" <<<"$label $blurb"; then
    echo "The label or blurb mentions '$word'. Office labels must stay anonymised." >&2; exit 1
  fi
done

[[ -z "$slug" ]] && slug="$company-$(od -An -N6 -tx1 /dev/urandom | tr -d " \n" | cut -c1-6)"
dir="d/$slug/v2"
if [[ -e "$dir/index.html" ]]; then
  echo "$dir/index.html already exists. Edit it directly; nothing was changed." >&2; exit 1
fi
if grep -q "d(\"$slug\"\|d('$slug'" "$OFFICE_DATA"; then
  echo "The version 2 office already has a desk for $slug; nothing was changed." >&2; exit 1
fi

mkdir -p "$dir"
if [[ -n "$src" ]]; then
  cp "$src" "$dir/index.html"
else
  sed "s/hasOriginal: false,/hasOriginal: $has_original,/" "$STARTER" > "$dir/index.html"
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

python3 - "$OFFICE_DATA" "$slug" "$wing" "$label" "$blurb" <<'PY'
import json, re, sys
path, slug, wing, label, blurb = sys.argv[1:]
s = open(path).read()
start = s.index("export const DEMOS = [")
end = s.index("];", start)
count = len(re.findall(r"^\s*d\(['\"][^'\"]+['\"],\s*['\"]%s['\"]" % re.escape(wing), s[start:end], re.M))
if count >= 8:
    print(f"Warning: the '{wing}' wing already has {count} desks; it is designed for up to 8.")
line = f"  d({json.dumps(slug)}, {json.dumps(wing)}, {json.dumps(label)}, {json.dumps(blurb)}),\n"
open(path, "w").write(s[:end] + line + s[end:])
PY

echo "Created $dir/index.html"
echo "Link:   https://demos.nick.day/$dir/"
echo "Office: added a desk in the '$wing' wing of https://demos.nick.day/office-818bc1/"
