# Deploy — Reference

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `ARTIFACT_DIR` | `dist` | Build output directory |
| `DEPLOY_URL` | *(required)* | Live URL for smoke test |
| `DEPLOY_TIMEOUT` | `300` | Max wait for deploy completion (seconds) |
| `DEPLOY_POLL_INTERVAL` | `30` | Polling interval (seconds) |
| `RETRY_MAX` | `3` | Max deploy retry attempts |
| `BUILD_COMMAND` | *(auto-detect)* | Override build command |


---

## Production approval

`hooks/pre-tool-use.sh` finds a production deploy in the command (`scripts/lib/deploy-gate.js`), also behind
`&&`, `bash -c`, `npx` or `sudo`.

| Harness | What happens |
|---------|--------------|
| Claude Code | The hook returns `ask`, and you get a permission prompt. In `bypassPermissions` mode it denies, because only a deny is sure to hold there. |
| pi / OMP extension | A confirm dialog. Without a UI, the command is blocked. |
| Cursor, Gemini, pi shell hook | The command is denied, and the reason names the two approval routes. |

**Approval routes after a deny.** The user runs the command in their own terminal, or starts the agent with
`BIGPOWERS_DEPLOY_APPROVED=1` in its environment. That variable approves every deploy of the session. Written
inside the command it does nothing, so an agent cannot approve itself.

**What counts.** Tools that go live by default (`fly deploy`, `wrangler deploy`, `firebase deploy`,
`gcloud run deploy`, ...), `--prod` on Vercel and Netlify, scripts named `deploy` (`npm run deploy`,
`make deploy`, `./deploy.sh`), the `DEPLOY_COMMAND` and `DEPLOY_SSH_*` routes of this skill, and `kubectl`,
`helm`, `terraform`, `pulumi`, `serverless`, `rsync` when an argument names `prod` or `production`.
Previews, staging targets, `--dry-run` and `--help` run without a question.

**What does not.** A deploy inside a script with another name, an MCP deploy tool, and package publishing
(`npm publish`) are not seen. Name deploy scripts `deploy`, and ask the user before an MCP deploy.

**Log.** Each decision is one line in `~/.bigpowers/deploy-decisions.jsonl`: time, harness, decision (`ask`,
`deny`, `approved`, `declined`), rule and folder. The command itself is left out, because it can hold a token.
For `ask` the log records the question, not your answer.

---

## Verification

→ verify: `test -f deploy/SKILL.md && grep -q 'name: deploy' deploy/SKILL.md && echo OK`
→ verify: `grep -qi 'build\|artifact\|deploy\|smoke' deploy/SKILL.md && echo OK`
→ verify: `grep -ci 'package.json\|Cargo.toml\|Makefile\|manifest' deploy/SKILL.md | awk '{if($1>=1) print "OK"; else print "FAIL"}'`
→ verify: `grep -ci 'timeout\|poll\|status\|retry\|backoff' deploy/SKILL.md | awk '{if($1>=2) print "OK"; else print "FAIL"}'`
→ verify: `grep -q 'curl.*DEPLOY_URL\|smoke\|health' deploy/SKILL.md && echo OK`

---

## Reference block 1

```bash
DEPLOY_TIMEOUT="${DEPLOY_TIMEOUT:-300}"   # seconds (default 5 minutes)
DEPLOY_POLL_INTERVAL="${DEPLOY_POLL_INTERVAL:-30}"  # seconds

start_time=$(date +%s)
while true; do
  elapsed=$(( $(date +%s) - start_time ))
  if [ "$elapsed" -ge "$DEPLOY_TIMEOUT" ]; then
    echo "FAIL: deploy status polling timed out after ${DEPLOY_TIMEOUT}s"
    exit 1
  fi
  
  status=$(get_deploy_status)  # platform-specific status check
  if [ "$status" = "ready" ] || [ "$status" = "done" ]; then
    echo "Deploy completed in ${elapsed}s"
    break
  fi
  
  sleep "$DEPLOY_POLL_INTERVAL"
done
```

---

## Reference block 2

```bash
RETRY_MAX="${RETRY_MAX:-3}"
base_delay=2
for attempt in $(seq 1 "$RETRY_MAX"); do
  if deploy_command; then
    break
  fi
  if [ "$attempt" -eq "$RETRY_MAX" ]; then
    echo "FAIL: deploy failed after ${RETRY_MAX} attempts"
    exit 1
  fi
  sleep $(( base_delay * 2 ** (attempt - 1) ))
done
```

---

## Reference block 3

```bash
DEPLOY_URL="${DEPLOY_URL:?DEPLOY_URL must be set}"
if curl -sSf "$DEPLOY_URL" > /dev/null 2>&1; then
  echo "OK: $DEPLOY_URL responds with HTTP 200"
else
  echo "FAIL: $DEPLOY_URL is not responding with HTTP 200"
  exit 1
fi
```