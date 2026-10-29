#!/usr/bin/env bash
# Kill orphan Cursor agent sandboxes and report MCP / Grokbot health.
# Safe: only PPID=1 cursorsandbox older than MIN_AGE_SEC (default 300).
# Does not kill the current shell's sandbox (our PPID chain).
set -euo pipefail

MIN_AGE_SEC="${CURSOR_ORPHAN_MIN_AGE_SEC:-300}"
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --min-age=*) MIN_AGE_SEC="${arg#*=}" ;;
    -h|--help)
      sed -n '2,6p' "$0"
      exit 0
      ;;
  esac
done

# etime is [[dd-]hh:]mm:ss — convert to seconds
etime_to_sec() {
  local e="$1" days=0 rest h m s
  if [[ "$e" == *-* ]]; then
    days="${e%%-*}"
    rest="${e#*-}"
  else
    rest="$e"
  fi
  IFS=: read -r a b c <<<"$rest"
  if [[ -n "${c:-}" ]]; then
    h=$a; m=$b; s=$c
  else
    h=0; m=$a; s=$b
  fi
  echo $(( days * 86400 + 10#$h * 3600 + 10#$m * 60 + 10#$s ))
}

# Never kill our own process tree
MY_PID=$$
KEEP_PIDS=("$MY_PID")
p=$MY_PID
for _ in 1 2 3 4 5 6 7 8; do
  pp=$(awk '{print $4}' "/proc/$p/stat" 2>/dev/null || echo 0)
  [[ -z "$pp" || "$pp" == 0 || "$pp" == 1 ]] && break
  KEEP_PIDS+=("$pp")
  p=$pp
done

killed=0
skipped_young=0
skipped_self=0
echo "=== orphan cursorsandbox (PPID=1, age>=${MIN_AGE_SEC}s) ==="
while read -r pid ppid etime cmd; do
  [[ "$ppid" != "1" ]] && continue
  [[ "$cmd" != *cursorsandbox* ]] && continue
  age=$(etime_to_sec "$etime")
  keep=0
  for k in "${KEEP_PIDS[@]}"; do
    if [[ "$pid" == "$k" ]]; then keep=1; break; fi
    # also skip if this sandbox is an ancestor of us
    if grep -q " $pid " <<<" ${KEEP_PIDS[*]} " 2>/dev/null; then keep=1; break; fi
  done
  # Skip if our PID is a descendant of this sandbox
  if tr '\0' '\n' <"/proc/$MY_PID/cmdline" 2>/dev/null | head -1 | grep -q .; then
    cur=$MY_PID
    for _ in $(seq 1 20); do
      [[ "$cur" == "$pid" ]] && keep=1 && break
      cur=$(awk '{print $4}' "/proc/$cur/stat" 2>/dev/null || echo 0)
      [[ "$cur" == 0 || "$cur" == 1 ]] && break
    done
  fi
  if [[ $keep -eq 1 ]]; then
    skipped_self=$((skipped_self + 1))
    echo "KEEP (self tree) pid=$pid age=${age}s"
    continue
  fi
  if [[ "$age" -lt "$MIN_AGE_SEC" ]]; then
    skipped_young=$((skipped_young + 1))
    echo "SKIP young pid=$pid age=${age}s"
    continue
  fi
  # Prefer killing hung bash children of --run-proxy pairs: kill the policy sandbox (non-proxy)
  preview=$(ps -p "$pid" -o args= 2>/dev/null | head -c 120)
  echo "KILL pid=$pid age=${age}s :: ${preview}…"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    kill "$pid" 2>/dev/null || true
    sleep 0.2
    kill -9 "$pid" 2>/dev/null || true
  fi
  killed=$((killed + 1))
done < <(ps -eo pid,ppid,etime,cmd --no-headers)

echo "killed=$killed skipped_young=$skipped_young skipped_self=$skipped_self dry_run=$DRY_RUN"

echo "=== MCP process counts ==="
echo -n "chrome-devtools-mcp: "; pgrep -af 'chrome-devtools-mcp' 2>/dev/null | grep -v pgrep | wc -l
echo -n "sessionmem run: "; pgrep -af 'sessionmem run' 2>/dev/null | grep -v pgrep | wc -l
echo -n "grokbot-mcp: "; pgrep -af 'grokbot-mcp|grokbot-mcp/server' 2>/dev/null | grep -v pgrep | wc -l
echo -n "blender-mcp: "; pgrep -af 'blender-mcp' 2>/dev/null | grep -v pgrep | wc -l
echo -n "playwright/mcp: "; pgrep -af 'playwright/mcp|@playwright/mcp' 2>/dev/null | grep -v pgrep | wc -l

echo "=== Grokbot gateway ==="
if [[ -x "$HOME/.local/bin/grokbot-ensure-gateway" ]]; then
  "$HOME/.local/bin/grokbot-ensure-gateway" --check 2>&1 | head -5 || true
else
  echo "(no grokbot-ensure-gateway)"
fi

echo "=== orphan cursorsandbox remaining (PPID=1) ==="
ps -eo pid,ppid,etime,cmd --no-headers | awk '$2==1 && /cursorsandbox/ {c++} END{print "count", c+0}'
