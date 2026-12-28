#!/usr/bin/env bash
# story: e86s03
# A commit that adds a secret is blocked in every harness; the value is never printed; the allowlist is
# honoured; and a scan that cannot run blocks the commit instead of letting it through unread.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOK="$REPO_ROOT/hooks/pre-tool-use.sh"
PI_HOOK="$REPO_ROOT/hooks/pre/bash.sh"
unset GIT_BIGPOWERS_LAND GIT_GUARDRAILS_MODE GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE

TMP="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_NOSYSTEM=1 HOME="$TMP/home"; mkdir -p "$HOME"

# Made at run time: this file holds no value that looks like a key.
BODY="$(node -e 'const c=[..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"];for(let i=c.length-1;i>0;i--){const j=require("crypto").randomInt(i+1);[c[i],c[j]]=[c[j],c[i]]}console.log(c.slice(0,36).join(""))')"
SECRET="ghp""_$BODY"

pass_count=0
fail_count=0
LEAKS=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 (exit $CODE: ${OUT//$SECRET/<secret>})"; fail_count=$((fail_count + 1)); }

NUM=0
# new_repo: a fresh repository on a feature branch with one commit; sets REPO
new_repo() {
  NUM=$((NUM + 1)); REPO="$TMP/repo$NUM"
  git init -q -b feat/x "$REPO"
  git -C "$REPO" config user.email t@example.com; git -C "$REPO" config user.name t
  echo "hello" > "$REPO/README.md"; mkdir -p "$REPO/sub"; echo x > "$REPO/sub/s.txt"
  git -C "$REPO" add -A; git -C "$REPO" commit -qm "chore: init"
}
leak_in() { printf 'const t = "%s";\n' "$SECRET" >> "$REPO/$1"; }

COMMIT='git commit -m "feat: x"'
# run <command> [env...]: the Claude hook with the session in REPO; sets OUT and CODE
run() {
  local cmd="$1"; shift
  CODE=0
  OUT="$(jq -nc --arg c "$cmd" --arg d "$REPO" '{tool_name:"Bash", cwd:$d, tool_input:{command:$c}}' | (cd "$TMP" && env "$@" bash "${USE_HOOK:-$HOOK}") 2>&1)" || CODE=$?
  case "$OUT" in *"$SECRET"*|*"$BODY"*) LEAKS=$((LEAKS + 1)) ;; esac
}
blocks() { # <label> <text wanted in the reason>
  if [ "$CODE" -eq 2 ]; then case "$OUT" in *"$2"*) ok "$1"; return ;; esac; fi
  bad "$1"
}
allows() { if [ "$CODE" -eq 0 ] && [ -z "$OUT" ]; then ok "$1"; else bad "$1"; fi; }
# scan <command>: the secret gate alone, for commands the protected-branch guard in front of it already
# blocks (it cannot read their folder). CODE is 2 on a block, as from the hook.
scan() {
  CODE=0; OUT="$(printf '%s' "$1" | HOOK_CWD="$REPO" node "$SCRIPT_DIR/lib/secret-scan.js" 2>&1)" || CODE=$?
  case "$OUT" in *"$SECRET"*|*"$BODY"*) LEAKS=$((LEAKS + 1)) ;; esac
  case "$OUT" in allow) OUT="" ;; block:*) CODE=2 ;; esac
}

echo "=== secrets are blocked before commit (e86s03) ==="
if node "$SCRIPT_DIR/test-secret-scan.js"; then ok "pattern table"; else CODE=1 OUT=""; bad "pattern table"; fi

echo "-- what the commit adds"
new_repo; echo ok >> "$REPO/README.md"; git -C "$REPO" add -A
run "$COMMIT"; allows "a clean commit passes"
leak_in app.js; run "$COMMIT"; allows "an unstaged, uncommitted secret does not block"
git -C "$REPO" add app.js; run "$COMMIT"; blocks "a staged secret blocks, with file, line and rule" "app.js:1 github-token"
run "git  -c core.editor=true  com\"mit\" -m 'feat: x'"; blocks "quotes and global options do not hide the commit" "app.js:1"
run "npm test && $COMMIT"; blocks "a chained commit is found" "app.js:1"
run "bash -c 'git commit -m \"feat: x\"'"; blocks "a commit in bash -c is found" "app.js:1"
run "git status"; allows "other git commands are not scanned"
git -C "$REPO" commit -qm "chore: leak"; echo more >> "$REPO/app.js"; git -C "$REPO" add -A
run "$COMMIT"; allows "only added lines are read: an old secret does not block"
printf 'clean\n' > "$REPO/app.js"; git -C "$REPO" add -A
run "$COMMIT"; allows "removing a secret is not blocked"

echo "-- commit -a, paths and git add in the same command"
new_repo; leak_in README.md
run 'git commit -am "feat: x"'; blocks "commit -a reads the working tree" "README.md:2"
run 'git commit --all -m "feat: x"'; blocks "commit --all too" "README.md:2"
run 'git commit -m "feat: x" README.md'; blocks "a committed path is read from the working tree" "README.md:2"
run 'git commit -m "feat: x" -- sub/s.txt'; allows "a path without the secret passes"
run 'git commit -m "feat: add -a flag"'; allows "a flag inside the message is not a flag"
run "git add README.md && $COMMIT"; blocks "git add before the commit is read" "README.md:2"
run "git add -u; $COMMIT"; blocks "git add -u is read" "README.md:2"
run "git add sub && $COMMIT"; allows "git add of another folder passes"
new_repo; leak_in new.js
run "git add -A && $COMMIT"; blocks "an untracked file added in the command is read" "new.js:1"
run "cd sub && git add . && $COMMIT"; allows "git add . covers its own folder only"
echo new.js > "$REPO/.gitignore"
run "git add . && $COMMIT"; allows "an ignored file is not added"
run "git add -f new.js && $COMMIT"; blocks "git add -f of an ignored file is read" "new.js:1"
new_repo; leak_in app.js; git -C "$REPO" add -A; echo clean > "$REPO/app.js"
run "git add app.js && $COMMIT"; allows "adding the cleaned file replaces the staged secret"
run "git commit -am 'fix: x'"; allows "commit -a takes the cleaned file too"
new_repo
run "printf 'T=$SECRET' > .env && git add .env && $COMMIT"; blocks "a secret written by the command itself blocks" "github-token"
run "git commit -m 'feat: use $SECRET'"; blocks "a secret in the commit message blocks" "github-token"

HEREDOC_COMMIT="$(printf "git commit -F - <<'EOF'\nfeat: x\n\nkeep --git-dir, then\ngit add .\ncd \$X && git commit\nEOF")"
run "$HEREDOC_COMMIT"; allows "commands quoted in a heredoc message run nothing"
leak_in app.js; git -C "$REPO" add app.js; run "$HEREDOC_COMMIT"; blocks "a heredoc message does not hide the commit" "app.js:1"
scan "$(printf 'cat > notes.md <<EOF\ncd "$X" && git commit\nEOF')"; allows "a document that mentions a commit is not one"
run "$(printf "bash <<'EOF'\ngit commit -m 'feat: x'\nEOF")"; blocks "a commit in a shell's heredoc is one" "app.js:1"
run "git commit -m 'fix: read --git-dir=x'"; blocks "an option named in the message changes nothing" "app.js:1"

echo "-- the repository the commit runs in"
new_repo; DIRTY="$REPO"; leak_in app.js; git -C "$REPO" add -A; git -C "$REPO" worktree add -q "$TMP/wt" -b feat/wt
new_repo
run "git -C $DIRTY commit -m 'feat: x'"; blocks "git -C is followed" "app.js:1"
run "cd ../$(basename "$DIRTY") && $COMMIT"; blocks "cd is followed" "app.js:1"
run "cd '$DIRTY/sub' && $COMMIT"; blocks "a commit from a sub-folder commits the whole index" "app.js:1"
run "cd $TMP/wt && $COMMIT"; allows "a worktree has its own index"
REPO="$DIRTY/sub"; run "cd \"\$(git rev-parse --show-toplevel)\" && $COMMIT"; blocks "cd to the top level is understood" "app.js:1"
REPO="$TMP/empty"; git init -q -b feat/x "$REPO"; leak_in first.js; git -C "$REPO" add -A
run "$COMMIT"; blocks "the first commit of a repository is scanned" "first.js:1"

echo "-- odd files and settings"
new_repo; git -C "$REPO" config diff.noprefix true; git -C "$REPO" config color.ui always; git -C "$REPO" config diff.external /bin/true
printf '*.env -diff\n' > "$REPO/.gitattributes"; leak_in "my café \"x\".env"; git -C "$REPO" add -A
run "$COMMIT"; blocks "user diff settings, attributes and odd names do not hide it" "café"
new_repo; printf '++ b/fake.js\n@@ -0,0 +1 @@\n' > "$REPO/real.js"; leak_in real.js; git -C "$REPO" add -A
run "$COMMIT"; blocks "content that looks like a diff header does not move the location" "real.js:3"
new_repo; printf 'token=%s\n' "$SECRET" | iconv -t UTF-16LE > "$REPO/win.txt"; git -C "$REPO" add -A
run "$COMMIT"; blocks "UTF-16 text is read" "win.txt"

echo "-- allowlist"
new_repo; leak_in fixture.js; git -C "$REPO" add -A; run "$COMMIT"
ENTRY="$(printf '%s' "$OUT" | grep -oE 'sha256:[0-9a-f]{32}' | head -n 1)"
if [ -n "$ENTRY" ]; then ok "the reason gives the allowlist entry"; else bad "the reason gives the allowlist entry"; fi
mkdir -p "$REPO/.bigpowers"; ALLOW="$REPO/.bigpowers/secret-allowlist"
printf '# reviewed\n%s  # a fake\n' "$ENTRY" > "$ALLOW"; run "$COMMIT"; allows "an allowlisted fingerprint passes"
echo 'path:*.js' > "$ALLOW"; run "$COMMIT"; allows "an allowlisted path passes"
echo 'path:fixture.js github-token' > "$ALLOW"; run "$COMMIT"; allows "a path with its rule passes"
echo 'path:fixture.js stripe-key' > "$ALLOW"; run "$COMMIT"; blocks "a path with another rule does not" "fixture.js:1"
echo 'path:docs/**' > "$ALLOW"; run "$COMMIT"; blocks "another path does not" "fixture.js:1"
printf 'path:**\nsha256:12\n*\n' > "$ALLOW"; run "$COMMIT"; blocks "entries that allow everything are ignored, and named" "ignored allowlist lines: 1, 2, 3"

echo "-- the scan cannot run: the commit is blocked, and the reason says why"
new_repo; git -C "$REPO" add -A
scan "cd \"\$SOMEWHERE\" && $COMMIT"; blocks "a folder known only at run time" "secret scan could not run"
scan "cd ../not-there && $COMMIT"; blocks "a folder that does not exist yet" "secret scan could not run"
scan "git --git-dir=/elsewhere/.git commit -m 'feat: x'"; blocks "another git dir" "secret scan could not run"
cp "$REPO/.git/index" "$TMP/index"; echo garbage > "$REPO/.git/index"
run "$COMMIT"; blocks "a git diff that fails" "secret scan could not run"
cp "$TMP/index" "$REPO/.git/index"
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp cut; do p="$(command -v "$t" || true)"; [ -n "$p" ] && ln -s "$p" "$NONODE/$t"; done
run "$COMMIT" PATH="$NONODE"; blocks "node is missing" "secret scan could not run"
run "git status" PATH="$NONODE"; allows "node is missing, no commit"
mkdir -p "$TMP/copy/hooks"; cp "$HOOK" "$TMP/copy/hooks/"
USE_HOOK="$TMP/copy/hooks/pre-tool-use.sh" run "$COMMIT"; blocks "a hook copied without its package" "secret scan could not run"
ln -s "$HOOK" "$TMP/linked.sh"; USE_HOOK="$TMP/linked.sh" run "$COMMIT"; allows "a linked hook finds the scan"
REPO="$TMP/plain"; mkdir -p "$REPO"
run "$COMMIT"; allows "outside a repository there is nothing to commit"
run "git init . && git add . && $COMMIT"; blocks "a repository made by the same command" "secret scan could not run"

new_repo; git -C "$REPO" add -A
run "cd sub && git status && cd - && $COMMIT"; allows "cd - goes back to the folder before"
leak_in app.js; git -C "$REPO" add app.js
run "cd sub && cd - && $COMMIT"; blocks "the commit after cd - is scanned" "app.js:1"

echo "-- the other harnesses"
new_repo; leak_in app.js; git -C "$REPO" add -A
run "$COMMIT" GIT_GUARDRAILS_MODE=cursor; blocks "cursor" "app.js:1 github-token"
run "$COMMIT" GIT_GUARDRAILS_MODE=gemini
if [ "$CODE" -eq 0 ] && [ "$(printf '%s' "$OUT" | jq -r .decision)" = deny ]; then ok "gemini gets one deny verdict"; else bad "gemini gets one deny verdict"; fi
USE_HOOK="$PI_HOOK" run "$COMMIT"
if [ "$(printf '%s' "$OUT" | jq -r .decision)" = block ]; then ok "the pi shell hook blocks"; else bad "the pi shell hook blocks"; fi
omp() {
  CODE=0; OUT="$(cd "$REPO" && CMD="$1" EXT="$REPO_ROOT/extensions/omp-hooks.ts" node --no-warnings --input-type=module -e '
    const events = new Map();
    const pi = new Proxy({ on: (e, h) => events.set(e, h) }, { get: (t, k) => t[k] ?? (() => {}) });
    (await import(process.env.EXT)).default(pi);
    const v = await events.get("tool_call")({ toolName: "bash", input: { command: process.env.CMD } }, { hasUI: false });
    if (v?.block) { console.log(v.reason); process.exit(2); }' 2>&1)" || CODE=$?
  case "$OUT" in *"$BODY"*) LEAKS=$((LEAKS + 1)) ;; esac
}
omp "$COMMIT"; blocks "the pi / OMP extension blocks" "app.js:1 github-token"
omp "git status"; allows "the extension leaves other commands alone"
cp "$REPO/.git/index" "$TMP/index"; echo garbage > "$REPO/.git/index"
omp "$COMMIT"; blocks "the extension blocks when the scan cannot run" "secret scan could not run"
cp "$TMP/index" "$REPO/.git/index"

echo "-- as a git pre-commit step (skills/wire-ci/REFERENCE-hooks.md)"
CODE=0; OUT="$(cd "$REPO/sub" && node "$SCRIPT_DIR/lib/secret-scan.js" --staged 2>&1)" || CODE=$?
if [ "$CODE" -eq 1 ]; then case "$OUT" in *"app.js:1 github-token"*) ok "--staged exits 1 on a staged secret" ;; *) bad "--staged exits 1 on a staged secret" ;; esac; else bad "--staged exits 1 on a staged secret"; fi
case "$OUT" in *"$BODY"*) LEAKS=$((LEAKS + 1)) ;; esac
git -C "$REPO" rm -q --cached app.js
CODE=0; OUT="$(cd "$REPO" && node "$SCRIPT_DIR/lib/secret-scan.js" --staged 2>&1)" || CODE=$?
allows "--staged exits 0 on a clean index"

CODE="-"; OUT="$LEAKS outputs held the value"
if [ "$LEAKS" -eq 0 ]; then ok "no output ever held the secret"; else bad "no output ever held the secret"; fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
