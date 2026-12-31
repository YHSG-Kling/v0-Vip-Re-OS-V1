#!/usr/bin/env bash
# scripts/preview/start-dev.sh — start ONE `next dev` for the preview captures (wave 159, round Z, lane ZP).
#   usage: scripts/preview/start-dev.sh <app-tree-dir> <log-dir> [port=3111] [backend-port=54399]
# The app talks to the LOCAL fixture backend only. The environment is built from nothing (`env -i`): no key, token or
# provider credential of this shell reaches the dev server — only stub values, which are not keys to anything, passed on
# the command line. No .env.local is written. The egress tripwire refuses every non-loopback connection from Node.
set -euo pipefail
TREE="$1"; LOGDIR="$2"; PORT="${3:-3111}"; BACKEND="${4:-54399}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Anchored to the START of the command line (the server's own argv), so a shell whose command TEXT merely mentions the words
# is not taken for a server: an unanchored "[n]ext dev" matched the integrator's own wrapper shell, which refused every start
# and let the memory guard's pkill kill that shell (2026-12-25, capture p9j).
if pgrep -f "^node .*[n]ext dev" >/dev/null || pgrep -f "^[n]ext-server" >/dev/null; then echo "a next dev is already running — exactly one at a time" >&2; exit 2; fi
if pgrep -f "[o]rphan-export" >/dev/null; then echo "the integrator's orphan-export job is running — wait" >&2; exit 3; fi
AVAIL=$(free -g | awk '/^Mem:/ {print $7}')
if [ "${AVAIL:-0}" -lt 11 ]; then echo "only ${AVAIL} GB available (< 11)" >&2; exit 4; fi
for f in "$TREE/.env.local" "$TREE/.env"; do if [ -e "$f" ]; then echo "refusing: $f exists in the app tree" >&2; exit 5; fi; done
mkdir -p "$LOGDIR"
# Clear Turbopack's persistent dev cache before every start (wave 159 round QZ, integrator, measured twice): when capture.ts's
# memory guard killed and restarted next dev, the kill left .next/dev/cache (3.5 GB) half-written, and the restarted server
# answered EVERY GET /login with 404 ("Compiling /_not-found/page") until the cache was removed. A cold compile is slower;
# a poisoned cache is wrong. Held by test:wave159-fc.
rm -rf "$TREE/.next/dev"
# the log is APPENDED across restarts (a restart must not erase the stack of the error that preceded it)
echo "──── next dev start $(date -u +%FT%TZ) in $TREE ────" >> "$LOGDIR/next-dev.log"
PROXY_PORT="$(printf '%s' "${HTTPS_PROXY:-}" | sed -nE 's#.*:([0-9]+)/?$#\1#p')"
cd "$TREE"
# HTTPS_PROXY/SSL_CERT_FILE are passed ONLY so Turbopack (Rust, not Node) can download the OFL Google fonts next/font
# self-hosts; Node ignores HTTPS_PROXY, and the tripwire refuses Node connections to the proxy port as well.
# WORKFLOW_NEXT_PRIVATE_BUILT=1 tells @workflow/next (node_modules/@workflow/next/dist/index.js, "only run this in the main
# process so it only runs once") that its bundles are already built, so it does not start its esbuild watch service — measured
# at 1.3–1.9 GB RSS beside a next-server that peaks near 10.5 GB compiling one dashboard route, on a 14.3 GB cgroup that
# OOM-killed next-server twice with it running. No screenshot calls a workflow route; the app's code is unchanged.
# setsid: its own process group, so the capture can stop exactly this server (own-dev-server.ts reads the pidfile)
setsid nohup env -i PATH="$PATH" HOME="$HOME" TERM=dumb \
  HTTPS_PROXY="${HTTPS_PROXY:-}" https_proxy="${HTTPS_PROXY:-}" NO_PROXY="localhost,127.0.0.1,::1" no_proxy="localhost,127.0.0.1,::1" \
  SSL_CERT_FILE="${SSL_CERT_FILE:-}" \
  NODE_OPTIONS="--max-old-space-size=6144 --require $HERE/egress-tripwire.cjs" \
  PREVIEW_EGRESS_LOG="$LOGDIR/egress.log" PREVIEW_BLOCK_LOCAL_PORT="${PROXY_PORT:-0}" \
  NEXT_TELEMETRY_DISABLED=1 NODE_ENV=development WORKFLOW_NEXT_PRIVATE_BUILT=1 \
  NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:${BACKEND}" \
  NEXT_PUBLIC_SUPABASE_ANON_KEY="preview-anon-stub" \
  SUPABASE_SERVICE_ROLE_KEY="preview-service-stub" \
  NEXT_PUBLIC_APP_URL="http://127.0.0.1:${PORT}" \
  ./node_modules/.bin/next dev "$(cd "$TREE" && pwd -P)" -p "$PORT" -H 127.0.0.1 >> "$LOGDIR/next-dev.log" 2>&1 &
echo $! > "$LOGDIR/next-dev.pid"
echo "next dev starting in $TREE on 127.0.0.1:$PORT (log: $LOGDIR/next-dev.log)"
