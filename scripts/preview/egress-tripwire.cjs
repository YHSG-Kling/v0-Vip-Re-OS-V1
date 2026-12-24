/**
 * scripts/preview/egress-tripwire.cjs — preloaded into the `next dev` process tree (NODE_OPTIONS=--require) while the
 * preview captures run (wave 159, round Z, lane ZP). It REFUSES every outbound TCP connection from Node that is not to
 * loopback, and refuses loopback connections to the sandbox egress proxy port, so no page render can reach a provider,
 * a real Supabase host or anything else off the box. Every refusal is appended to PREVIEW_EGRESS_LOG (host, port, the
 * first app frame) so the report can count them. Turbopack's own Rust-side font download is not Node and is not seen.
 * NEVER imported by app/ or lib/.
 */
"use strict"
const net = require("node:net")
const fs = require("node:fs")

const LOG = process.env.PREVIEW_EGRESS_LOG || ""
const PROXY_PORT = Number(process.env.PREVIEW_BLOCK_LOCAL_PORT || 0)
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "::ffff:127.0.0.1"])

function note(host, port) {
  if (!LOG) return
  const frame = (new Error().stack || "").split("\n").slice(2).find((l) => /\/(app|lib|components)\//.test(l) && !/node_modules/.test(l)) || ""
  try { fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), pid: process.pid, host, port, frame: frame.trim() }) + "\n") } catch { /* ignore */ }
}

function target(args) {
  const a = args[0]
  if (a && typeof a === "object") return { host: a.host || a.hostname || "localhost", port: Number(a.port || 0), path: a.path }
  if (typeof a === "number") return { host: typeof args[1] === "string" ? args[1] : "localhost", port: a }
  return { host: "localhost", port: 0, path: typeof a === "string" ? a : undefined }
}

const origConnect = net.Socket.prototype.connect
net.Socket.prototype.connect = function patchedConnect(...args) {
  const t = target(args)
  if (!t.path) {
    const blocked = !LOOPBACK.has(String(t.host)) || (PROXY_PORT && t.port === PROXY_PORT)
    if (blocked) {
      note(t.host, t.port)
      const err = Object.assign(new Error(`preview egress tripwire: outbound connection to ${t.host}:${t.port} refused (no provider calls in preview)`), { code: "ECONNREFUSED" })
      process.nextTick(() => this.destroy(err))
      return this
    }
  }
  return origConnect.apply(this, args)
}
