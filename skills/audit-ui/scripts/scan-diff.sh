#!/usr/bin/env bash
# FORK-014: audit-ui code checks. Only the ADDED lines of the story diff are read,
# so a finding always points at code the story wrote, never at older debt
# (the diff-scoped idea of anti-slop-frontend T1; see references/SOURCES.md).
#
# Output: one TSV row per candidate: rule, priority, path:line, message, snippet.
# A candidate is a lead, not a verdict: audit-ui confirms each one before reporting.
set -euo pipefail

SCAN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FIXTURES="$SCAN_DIR/../fixtures"
EXT_RE='\.(css|scss|less|tsx|jsx|vue|svelte|html|astro)$'
# Tests, fixtures and stories pin or imitate UI on purpose; they are not shipped UI.
SKIP_RE='\.(test|spec|stories)\.|/__tests__/|/fixtures/|\.svg$'
BASE_REF="origin/main"
DIFF_FILE=""
RULES_FILE=""
EXCLUDE_RE=""
INCLUDE_RE=""

scan_usage() {
  cat >&2 <<'EOF'
usage: scan-diff.sh [--base <ref>] [--diff-file <patch>] [--rules <tsv>]
                    [--ext <a|b|c>] [--include <ERE>] [--exclude <ERE>]... | --self-test
  --base       compare the working tree with the merge-base of <ref> and HEAD (default origin/main)
  --diff-file  read a unified diff instead of running git (fixtures, CI)
  --rules      extra rules, same TSV columns as the built-in table (id prio match unless message)
  --ext        file extensions to scan (default css|scss|less|tsx|jsx|vue|svelte|html|astro)
  --include    only scan paths matching this ERE (the config's ui_globs, as a regex)
  --exclude    skip paths matching this ERE (token definition files); repeatable
EOF
  exit 2
}

scan_die() {
  echo "scan-diff: $1" >&2
  echo "  remediation: $2" >&2
  exit 2
}

# Columns: id, priority, match ERE, unless ERE ("-" = none), message. Rule IDs and
# priorities are defined in references/RULES-UNIVERSAL.md; keep the two in step.
builtin_rules() {
  local t=$'\t'
  cat <<EOF
U-CLR-3${t}P1${t}(#[0-9a-fA-F]{3,8}([^0-9a-zA-Z_-]|\$)|rgba?\(|hsla?\(|oklch\()${t}-${t}raw colour literal; use a design token
U-CLR-4${t}P1${t}\b(bg|text|border|ring|fill|stroke|from|via|to|outline|divide|placeholder|shadow|accent|caret|decoration)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b${t}-${t}framework stock palette class; use a design token
U-STR-3${t}P1${t}(z-index:[[:space:]]*-?[0-9]+|\bz-\[[^]]+\]|\bz-[0-9]+\b)${t}-${t}z-index outside the layer scale; use the named layer token
U-MOT-1${t}P2${t}(transition:[[:space:]]*all\b|\btransition-all\b|transition(-property)?:[^;]*\b(width|height|top|left)\b)${t}-${t}transition on all or on layout properties; animate transform and opacity
U-FOC-2${t}P1${t}(outline:[[:space:]]*(none|0)\b|\boutline-none\b|\bfocus:ring)${t}focus-visible${t}focus outline removed or drawn as a shadow ring; use an outline on :focus-visible
U-FOC-6${t}P1${t}(tabindex=["'{]?[1-9]|tabIndex=\{?[1-9])${t}-${t}positive tabindex breaks the tab order
U-CTL-12${t}P2${t}type=["']number["']${t}-${t}type=number on a field; use inputmode for amounts and identifiers
U-TXT-5${t}P2${t}(font-size:[[:space:]]*[0-9.]+px|\btext-\[[0-9.]+px\])${t}-${t}font size in px ignores the user's text size; use rem
U-VIS-5${t}P1${t}(\b100vw\b|\bw-screen\b)${t}-${t}100vw overflows beside a scrollbar; use 100%
U-HON-2${t}P1${t}(\b(John|Jane) Doe\b|\bAcme\b|[Ll]orem ipsum|\b99\.99%)${t}-${t}placeholder sample data in shipped UI
EOF
}

scan_parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --base) BASE_REF="${2:?--base needs a ref}"; shift 2 ;;
      --diff-file) DIFF_FILE="${2:?--diff-file needs a path}"; shift 2 ;;
      --rules) RULES_FILE="${2:?--rules needs a path}"; shift 2 ;;
      --ext) EXT_RE="\\.(${2:?--ext needs a list})\$"; shift 2 ;;
      --include) INCLUDE_RE="${2:?--include needs an ERE}"; shift 2 ;;
      --exclude) EXCLUDE_RE="${EXCLUDE_RE:+$EXCLUDE_RE|}${2:?--exclude needs an ERE}"; shift 2 ;;
      -h|--help) scan_usage ;;
      *) scan_die "unknown argument '$1'" "run scan-diff.sh --help for the accepted flags" ;;
    esac
  done
}

read_story_diff() {
  if [[ -n "$DIFF_FILE" ]]; then
    [[ -f "$DIFF_FILE" ]] || scan_die "diff file '$DIFF_FILE' not found" "pass an existing unified diff"
    cat "$DIFF_FILE"
    return
  fi
  local base
  base="$(git merge-base "$BASE_REF" HEAD 2>/dev/null)" \
    || scan_die "no merge-base between '$BASE_REF' and HEAD" "fetch the base branch or pass --base <ref>"
  git diff -U0 --no-color --no-ext-diff "$base"
}

# Emits path<TAB>line<TAB>content for every added line of an in-scope file.
# Header state ends at the first hunk, so an added line that starts with "++"
# is never taken for a "+++ b/path" header.
list_added_lines() {
  awk -v ext="$EXT_RE" -v skip="$SKIP_RE" -v inc="$INCLUDE_RE" -v exc="$EXCLUDE_RE" '
    function in_scope(p) { return p ~ ext && p !~ skip && (inc == "" || p ~ inc) && (exc == "" || p !~ exc) }
    /^diff --git / { hdr = 1; file = ""; next }
    hdr && /^\+\+\+ / { file = substr($0, 5); sub(/^b\//, "", file); if (file == "/dev/null") file = ""; next }
    /^@@ / { hdr = 0; split($0, f, "+"); split(f[2], g, /[ ,]/); ln = g[1] + 0; next }
    hdr { next }
    /^\+/ { if (file != "" && in_scope(file)) printf "%s\t%d\t%s\n", file, ln, substr($0, 2); ln++; next }
    /^ / { ln++ }'
}

# Prints one TSV row per added line that matches the rule and not its "unless".
scan_rule() {
  local id="$1" prio="$2" match="$3" unless="$4" message="$5" hits
  hits="$(grep -nE -- "$match" "$SCAN_TXT" || true)"
  if [[ "$unless" != "-" && -n "$hits" ]]; then
    hits="$(printf '%s\n' "$hits" | grep -vE -- "$unless" || true)"
  fi
  [[ -n "$hits" ]] || return 0
  printf '%s\n' "$hits" | awk -v id="$id" -v p="$prio" -v msg="$message" -v locfile="$SCAN_LOC" '
    BEGIN { while ((getline l < locfile) > 0) loc[++n] = l }
    { i = $0; sub(/:.*/, "", i); s = $0; sub(/^[0-9]+:/, "", s)
      gsub(/^[ \t]+/, "", s); printf "%s\t%s\t%s\t%s\t%s\n", id, p, loc[i + 0], msg, substr(s, 1, 120) }'
}

all_rules() {
  builtin_rules
  if [[ -n "$RULES_FILE" ]]; then
    [[ -f "$RULES_FILE" ]] || scan_die "rules file '$RULES_FILE' not found" "point --rules at the TSV the config names"
    grep -vE '^(#|[[:space:]]*$)' "$RULES_FILE" || true
  fi
}

# A subshell body: the EXIT trap then removes the temp dir on every path out,
# where a RETURN trap would stay installed for every later function return.
run_scan() (
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  read_story_diff | list_added_lines > "$work/added.tsv"
  SCAN_LOC="$work/loc" SCAN_TXT="$work/txt"
  awk -F'\t' '{ print $1 ":" $2 }' "$work/added.tsv" > "$SCAN_LOC"
  cut -f3- "$work/added.tsv" > "$SCAN_TXT"
  added="$(wc -l < "$work/added.tsv" | tr -d ' ')"
  all_rules > "$work/rules.tsv"
  while IFS=$'\t' read -r id prio match unless message; do
    scan_rule "$id" "$prio" "$match" "$unless" "$message"
  done < "$work/rules.tsv" | tee "$work/hits.tsv"
  echo "scan-diff: $(wc -l < "$work/hits.tsv" | tr -d ' ') candidate(s) in $added added line(s)" >&2
)

# Every built-in rule fires on the positive fixture; nothing fires on the
# negative one or on the test file inside the positive diff.
scan_self_test() {
  local out fails=0 id
  out="$(DIFF_FILE="$FIXTURES/scan-positive.diff" run_scan 2>/dev/null)"
  for id in $(builtin_rules | cut -f1); do
    printf '%s\n' "$out" | cut -f1 | grep -qx "$id" || { echo "FAIL: $id did not fire on scan-positive.diff" >&2; fails=$((fails + 1)); }
  done
  if printf '%s\n' "$out" | grep -q 'page.test.tsx'; then
    echo "FAIL: a test file was scanned" >&2; fails=$((fails + 1))
  fi
  out="$(DIFF_FILE="$FIXTURES/scan-negative.diff" run_scan 2>/dev/null)"
  [[ -z "$out" ]] || { echo "FAIL: scan-negative.diff produced: $out" >&2; fails=$((fails + 1)); }
  [[ "$fails" -eq 0 ]] || { echo "scan-diff self-test: $fails failure(s)" >&2; return 1; }
  echo "scan-diff self-test: PASS"
}

if [[ "${1:-}" == "--self-test" ]]; then
  scan_self_test
  exit $?
fi
scan_parse_args "$@"
run_scan
