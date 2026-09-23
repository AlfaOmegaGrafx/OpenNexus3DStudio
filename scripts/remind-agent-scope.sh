#!/usr/bin/env bash
# Agent scope reminder — print before any OpenNexus / Host edit turn.
# Usage (agents): bash scripts/remind-agent-scope.sh
#                  bash scripts/remind-agent-scope.sh --claim "fabric-url-fix"
#
# HARD: only touch files required for the user's *current* ask.
# Do not "while I'm here" edit MSF defaults, icons, presence, Host gradle,
# Studio chrome, or other claims unless the user named them this turn.

set -euo pipefail

CLAIM="${1:-}"
if [[ "${1:-}" == "--claim" ]]; then
  CLAIM="${2:-}"
fi

cat <<'EOF'
══════════════════════════════════════════════════════════════
 AGENT SCOPE (read every turn before editing)
══════════════════════════════════════════════════════════════
 1. Restate the user's ask in one line. That is the ONLY scope.
 2. DECLARE allowlist BEFORE edits:
      bash scripts/guard-edit-scope.sh --declare --ask "…" --allow <paths>
 3. List the files you will touch — if a file is not on the
    allowlist, do not open it for edit.
 4. Prefer config (.env.local) over drive-by code when possible.
 5. Never "harden" unrelated systems while fixing a bug.
 6. Before finishing: bash scripts/guard-edit-scope.sh --check
    (exit 1 → drop out-of-scope hunks). Also git diff --stat.
 7. Protected / user-locked paths: do not touch without Unlock.
 8. After src/ edits: sync-changes-to-pc.sh --include-src;
    hard-refresh existing tab — no new Studio browser tab.
══════════════════════════════════════════════════════════════
EOF

if [[ -n "$CLAIM" ]]; then
  echo " Active claim / scope tag: $CLAIM"
  echo
fi

exit 0
