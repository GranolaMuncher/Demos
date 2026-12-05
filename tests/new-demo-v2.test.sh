#!/usr/bin/env bash
# Tests for new-demo-v2.sh. Runs each case in a throwaway copy of the repo.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
fails=0; passes=0

fresh() {
  rm -rf "$T/repo"; mkdir -p "$T/repo"
  (cd "$ROOT" && tar --exclude=.git --exclude=.superpowers -cf - .) | (cd "$T/repo" && tar -xf -)
  cd "$T/repo"
}
ok()   { passes=$((passes+1)); echo "ok - $1"; }
fail() { fails=$((fails+1)); echo "not ok - $1"; }
check() { local name="$1"; shift; if "$@"; then ok "$name"; else fail "$name"; fi; }
desks() { grep -c '^  d(' office-818bc1/data.js; }
# Undo a published v2 in the throwaway copy, so a case can use a real slug that already has one.
unv2() { rm -rf "d/$1/v2"; sed -i "/^  d(\"$1\"/d" office-818bc1/data.js; }

# 1. A new company gets its own folder holding only v2, and a desk in the new office.
fresh
before=$(desks)
./new-demo-v2.sh "Acme Widgets" revops "Lead routing desk" "Every lead to the right owner" >/dev/null 2>&1
f=$(ls -d d/acme-widgets-*/v2/index.html 2>/dev/null | head -1)
check "new company: v2 page created" test -n "$f"
check "new company: no original page" test ! -e "$(dirname "$(dirname "$f")")/index.html"
check "new company: hasOriginal false" grep -q "hasOriginal: false" "$f"
check "new company: noindex meta" grep -q 'name="robots" content="noindex, nofollow, noarchive"' "$f"
check "new company: nickbar" grep -q 'class="nickbar"' "$f"
check "new company: one desk added" test "$(desks)" -eq $((before+1))
check "new company: desk line" grep -q 'd("acme-widgets-[0-9a-f]\{6\}", "revops", "Lead routing desk", "Every lead to the right owner"),' office-818bc1/data.js
check "new company: old office unchanged" cmp -s d/office-7c41e2/data.js "$ROOT/d/office-7c41e2/data.js"

# 2. An existing slug with no label or blurb takes them from the original office.
fresh
unv2 retell-ai-2c746c
./new-demo-v2.sh retell-ai-2c746c >/dev/null 2>&1
check "existing slug: v2 page created" test -f d/retell-ai-2c746c/v2/index.html
check "existing slug: hasOriginal true" grep -q "hasOriginal: true" d/retell-ai-2c746c/v2/index.html
check "existing slug: original untouched" cmp -s d/retell-ai-2c746c/index.html "$ROOT/d/retell-ai-2c746c/index.html"
check "existing slug: desk copies wing, label, blurb" grep -q 'd("retell-ai-2c746c", "revops", "Deal desk", "A deal desk that answers in minutes, not days"),' office-818bc1/data.js

# 3. Running it again for the same company refuses and changes nothing.
before=$(desks); cp d/retell-ai-2c746c/v2/index.html "$T/v2-before.html"
./new-demo-v2.sh retell-ai-2c746c >/dev/null 2>&1; code=$?
check "again: exits 1" test "$code" -eq 1
check "again: no second desk" test "$(desks)" -eq "$before"
check "again: page unchanged" cmp -s d/retell-ai-2c746c/v2/index.html "$T/v2-before.html"

# 4. A label naming the company is refused.
fresh
before=$(desks)
./new-demo-v2.sh "Globex" sales "Globex pipeline" "Blurb" >/dev/null 2>&1; code=$?
check "named label: exits 1" test "$code" -eq 1
check "named label: nothing written" test -z "$(ls -d d/globex-* 2>/dev/null)"
check "named label: no desk" test "$(desks)" -eq "$before"

# 5. An unknown wing is refused.
fresh
./new-demo-v2.sh "Initech" marketing "Label" "Blurb" >/dev/null 2>&1; code=$?
check "unknown wing: exits 1" test "$code" -eq 1
check "unknown wing: nothing written" test -z "$(ls -d d/initech-* 2>/dev/null)"

# 6. A custom source file is used and gets noindex and the nickbar.
fresh
printf '<!DOCTYPE html>\n<html>\n<head>\n<title>Custom</title>\n</head>\n<body>\n<p>custom-marker</p>\n</body>\n</html>\n' > "$T/custom.html"
./new-demo-v2.sh "Hooli" "$T/custom.html" fde "Custom label" "Custom blurb" >/dev/null 2>&1
f=$(ls -d d/hooli-*/v2/index.html 2>/dev/null | head -1)
check "custom source: created" test -n "$f"
check "custom source: content used" grep -q custom-marker "$f"
check "custom source: noindex added" grep -q 'name="robots"' "$f"
check "custom source: nickbar added" grep -q 'class="nickbar"' "$f"

# 7. A bare company name that matches an existing folder is refused with a pointer to the slug.
fresh
before=$(desks)
out=$(./new-demo-v2.sh "Retell AI" revops "Some label" "Some blurb" 2>&1 >/dev/null); code=$?
check "prefix match: exits 1" test "$code" -eq 1
check "prefix match: points at the slug" grep -q "d/retell-ai-2c746c/" <<<"$out"
check "prefix match: no desk" test "$(desks)" -eq "$before"

# 8. The shorthand works even when the original label shares a word with the slug.
fresh
unv2 edi-staffing-187a72
./new-demo-v2.sh edi-staffing-187a72 >/dev/null 2>&1; code=$?
check "shorthand, shared word: exits 0" test "$code" -eq 0
check "shorthand, shared word: v2 created" test -f d/edi-staffing-187a72/v2/index.html

# 9. A path-shaped slug (tab completion) resolves to the existing folder.
fresh
unv2 athena-c4585f
before=$(desks)
./new-demo-v2.sh d/athena-c4585f/ >/dev/null 2>&1
check "path slug: v2 in existing folder" test -f d/athena-c4585f/v2/index.html
check "path slug: no junk folder" test -z "$(ls -d d/dathena-* 2>/dev/null)"
check "path slug: one desk" test "$(desks)" -eq $((before+1))

# 10. The same new company name twice: the second run refuses.
fresh
./new-demo-v2.sh "Acme Corp" fde "Claims desk" "Claims triage" >/dev/null 2>&1
before=$(desks)
./new-demo-v2.sh "Acme Corp" fde "Claims desk" "Claims triage" >/dev/null 2>&1; code=$?
check "same name twice: exits 1" test "$code" -eq 1
check "same name twice: one folder" test "$(ls -d d/acme-corp-* | wc -l)" -eq 1
check "same name twice: no second desk" test "$(desks)" -eq "$before"

# 11. A company name with no letters or digits is refused.
fresh
before=$(desks)
./new-demo-v2.sh '!!!' ops "Label" "Blurb" >/dev/null 2>&1; code=$?
check "empty name: exits 1" test "$code" -eq 1
check "empty name: no junk folder" test -z "$(ls -d d/-* 2>/dev/null)"
check "empty name: no desk" test "$(desks)" -eq "$before"

echo "# pass $passes"
echo "# fail $fails"
test "$fails" -eq 0
