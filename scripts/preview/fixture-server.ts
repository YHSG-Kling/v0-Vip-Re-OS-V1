/**
 * scripts/preview/fixture-server.ts — the LOCAL FIXTURE BACKEND a real `next dev` renders against (wave 159, round Z,
 * lane ZP). Run: `npx tsx scripts/preview/fixture-server.ts [--port 54399] [--log <file>]`.
 *
 * It listens on 127.0.0.1 only and speaks just enough of three Supabase surfaces for pages to render:
 *   /auth/v1/*      user, token (password + refresh), logout, admin/users — sessions minted by ./session.ts
 *   /rest/v1/*      PostgREST GET/HEAD/POST/PATCH/DELETE and /rpc/<fn> — evaluated by ./postgrest.ts over ./fixtures.ts
 *   /storage/v1/*   signed-url answers and a neutral placeholder image (no file is stored)
 *   /realtime/v1/websocket — a Phoenix-protocol stub that acknowledges joins (no events are ever pushed)
 * plus /__preview/* control endpoints (reset, log, stats) for the capture driver.
 *
 * Writes (POST/PATCH/DELETE) land in memory only and are discarded by /__preview/reset (the driver resets before every
 * page) — nothing persists, nothing leaves the box. There is no live database, no real Supabase host, no provider.
 *
 * TENANT RLS EMULATION (the one policy emulated, stated so nobody mistakes it for more): a request carrying a USER token
 * sees only rows whose `brokerage_id` is that user's tenant (or null), and of `brokerages` only its own row; platform
 * staff and the service key see everything. Finer live policies (agent-own contacts, office scope, portal contact
 * rules) are NOT emulated — every narrowing visible in a screenshot therefore comes from the APP'S OWN query filters.
 *
 * NEVER imported by app/ or lib/ (scripts/preview-harness-guard.ts proves it).
 */

import http from "node:http"
import { randomUUID } from "node:crypto"
import { appendFileSync, writeFileSync } from "node:fs"
import { WebSocketServer } from "ws"
import { SCHEMA_SNAPSHOT } from "../schema-snapshot"
import { buildFixtures, EXTRA_TABLES, PERSONAS, type Persona } from "./fixtures"
import { authUserJson, mintSession, verifyJwt, STUB_SERVICE_KEY, type AuthUserShape } from "./session"
import { checkWriteColumns, matchRows, parseQuery, QueryError, runSelect, type Db, type EvalContext, type Row } from "./postgrest"
import { rpcAnswer } from "./rpc"

export interface ServerStats { requests: number; byTable: Record<string, number>; errors: Array<{ path: string; code: string; message: string }>; unknownGrammar: string[]; rpc: Record<string, number>; writes: Record<string, number>; strippedFixtureColumns: string[] }

function cleanFixtures(db: Db, stripped: string[]): Db {
  for (const [table, rows] of Object.entries(db)) {
    const cols = SCHEMA_SNAPSHOT[table]
    if (!cols) continue
    const known = new Set(cols)
    for (const r of rows) for (const k of Object.keys(r)) if (!known.has(k)) { delete r[k]; const tag = `${table}.${k}`; if (!stripped.includes(tag)) stripped.push(tag) }
  }
  return db
}

function personaByUserId(id: string): Persona | undefined {
  return Object.values(PERSONAS).find((p) => p.userId === id)
}

function authShape(db: Db, userId: string): AuthUserShape | null {
  const u = (db.users ?? []).find((r) => r.id === userId)
  const p = personaByUserId(userId)
  if (!u && !p) return null
  return {
    id: userId,
    email: (u?.email as string) ?? p?.email ?? `${userId}@fixture.example`,
    user_metadata: { first_name: u?.first_name ?? p?.firstName, last_name: u?.last_name ?? p?.lastName, user_type: u?.user_type ?? p?.userType, brokerage_id: u?.brokerage_id ?? p?.brokerageId },
  }
}

export function createFixtureServer(opts: { port: number; logFile?: string }) {
  const stats: ServerStats = { requests: 0, byTable: {}, errors: [], unknownGrammar: [], rpc: {}, writes: {}, strippedFixtureColumns: [] }
  let db: Db = cleanFixtures(buildFixtures(), stats.strippedFixtureColumns)
  // THE ERROR STATE (wave 159 round QZ, lane QU0): /__preview/fail?tables=a,b makes every READ of those tables answer the
  // way a refused PostgREST read does (403, code 42501) — so a page's error state is captured from the running app, not
  // imagined. "*" refuses every table. /__preview/reset clears it; nothing else does.
  let failing = new Set<string>()
  const log = (o: Record<string, unknown>) => { if (opts.logFile) appendFileSync(opts.logFile, JSON.stringify({ t: Date.now(), ...o }) + "\n") }

  const send = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body)
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range, x-total-count", ...headers })
    res.end(text)
  }

  /** who is asking: service key, a user token, or anon. */
  const caller = (req: http.IncomingMessage): { role: "service" | "user" | "anon"; userId?: string } => {
    const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "")
    const apikey = String(req.headers.apikey ?? "")
    if (auth === STUB_SERVICE_KEY || (apikey === STUB_SERVICE_KEY && (!auth || auth === STUB_SERVICE_KEY))) return { role: "service" }
    const claims = auth ? verifyJwt(auth) : null
    if (claims?.sub) return { role: "user", userId: String(claims.sub) }
    return { role: "anon" }
  }

  const evalCtx = (who: ReturnType<typeof caller>): EvalContext => {
    if (who.role === "service") return { db, visible: () => true, extraTables: EXTRA_TABLES }
    const u = who.userId ? (db.users ?? []).find((r) => r.id === who.userId) : undefined
    if (u?.platform_role) return { db, visible: () => true, extraTables: EXTRA_TABLES }
    const tenant = (u?.brokerage_id as string | null) ?? null
    return {
      db, extraTables: EXTRA_TABLES,
      visible: (table, row) => {
        if (table === "brokerages") return tenant !== null && row.id === tenant
        if (Object.prototype.hasOwnProperty.call(row, "brokerage_id") && row.brokerage_id !== null && row.brokerage_id !== undefined) return row.brokerage_id === tenant
        return true
      },
    }
  }

  const readBody = (req: http.IncomingMessage) => new Promise<string>((resolve) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => resolve(b)) })

  const handleAuth = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const p = url.pathname.replace(/^\/auth\/v1/, "")
    if (p === "/user" && req.method === "GET") {
      const who = caller(req)
      if (who.role !== "user" || !who.userId) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" })
      const shape = authShape(db, who.userId)
      return shape ? send(res, 200, authUserJson(shape)) : send(res, 404, { code: 404, error_code: "user_not_found", msg: "User not found" })
    }
    if (p === "/token" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      const grant = url.searchParams.get("grant_type")
      let userId: string | undefined
      if (grant === "refresh_token") userId = String(body.refresh_token ?? "").replace(/^preview-refresh-/, "")
      if (grant === "password") userId = Object.values(PERSONAS).find((x) => x.email === body.email)?.userId
      const shape = userId ? authShape(db, userId) : null
      if (!shape) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" })
      return send(res, 200, mintSession(shape))
    }
    if (p === "/logout") return send(res, 204, undefined)
    if (p === "/settings") return send(res, 200, { external: { email: true, google: true }, disable_signup: false, mailer_autoconfirm: false })
    const adminUser = /^\/admin\/users\/([0-9a-f-]{36})$/.exec(p)
    if (adminUser) { const shape = authShape(db, adminUser[1]); return shape ? send(res, 200, authUserJson(shape)) : send(res, 404, { msg: "User not found" }) }
    if (p === "/admin/users") return send(res, 200, { users: (db.users ?? []).map((u) => authUserJson(authShape(db, u.id)!)), aud: "authenticated" })
    return send(res, 404, { code: 404, msg: `fixture backend: auth path ${p} not served` })
  }

  const handleRest = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const who = caller(req)
    const ctx = evalCtx(who)
    const accept = String(req.headers.accept ?? "")
    const prefer = String(req.headers.prefer ?? "")
    const single = accept.includes("vnd.pgrst.object")
    const rpc = /^\/rest\/v1\/rpc\/([\w]+)$/.exec(url.pathname)
    if (rpc) {
      const args = req.method === "GET" ? Object.fromEntries(url.searchParams.entries()) : JSON.parse((await readBody(req)) || "{}")
      stats.rpc[rpc[1]] = (stats.rpc[rpc[1]] ?? 0) + 1
      const out = rpcAnswer(rpc[1], args, { db, userId: who.userId ?? null, role: who.role })
      log({ kind: "rpc", fn: rpc[1], role: who.role, status: out.status })
      return send(res, out.status, out.body)
    }
    const table = decodeURIComponent(url.pathname.replace(/^\/rest\/v1\//, "").split("/")[0])
    if (!table) return send(res, 200, { swagger: "2.0", info: { title: "preview fixture backend" } })
    stats.byTable[table] = (stats.byTable[table] ?? 0) + 1
    if ((req.method === "GET" || req.method === "HEAD") && (failing.has(table) || failing.has("*"))) {
      log({ kind: "rest", method: req.method, table, role: who.role, user: who.userId, refused: "42501 (preview error state)" })
      return send(res, 403, { code: "42501", details: null, hint: null, message: `permission denied for table ${table}` })
    }
    const q = parseQuery(url.searchParams)
    for (const u of q.unknown) if (!stats.unknownGrammar.includes(`${table}: ${u}`)) stats.unknownGrammar.push(`${table}: ${u}`)
    try {
      if (req.method === "GET" || req.method === "HEAD") {
        const { rows, total } = runSelect(ctx, table, q)
        const off = q.offset[""] ?? 0
        const counted = /count=(exact|planned|estimated)/.test(prefer)
        const range = rows.length ? `${off}-${off + rows.length - 1}/${counted ? total : "*"}` : `*/${counted ? total : "*"}`
        log({ kind: "rest", method: req.method, table, role: who.role, user: who.userId, rows: rows.length, total, q: url.search.slice(0, 400) })
        if (single) {
          if (rows.length !== 1) return send(res, 406, { code: "PGRST116", details: `The result contains ${rows.length} rows`, hint: null, message: "JSON object requested, multiple (or no) rows returned" })
          return send(res, 200, req.method === "HEAD" ? undefined : rows[0], { "content-range": range })
        }
        return send(res, 200, req.method === "HEAD" ? undefined : rows, { "content-range": range })
      }
      const body = (await readBody(req)) || "null"
      const payload = JSON.parse(body)
      const wantRows = /return=representation/.test(prefer)
      stats.writes[`${req.method} ${table}`] = (stats.writes[`${req.method} ${table}`] ?? 0) + 1
      let out: Row[] = []
      if (req.method === "POST") {
        const list: Row[] = Array.isArray(payload) ? payload : [payload]
        checkWriteColumns(table, list)
        const rows = (db[table] ??= [])
        const merge = /resolution=merge-duplicates/.test(prefer)
        const ignore = /resolution=ignore-duplicates/.test(prefer)
        const conflict = q.onConflict ?? ["id"]
        for (const r of list) {
          const hit = (merge || ignore) ? rows.find((x) => conflict.every((c) => r[c] !== undefined && String(x[c]) === String(r[c]))) : undefined
          if (hit) { if (merge) Object.assign(hit, r); out.push(hit); continue }
          const known = SCHEMA_SNAPSHOT[table]
          const row: Row = { ...r }
          if ((!known || known.includes("id")) && row.id === undefined) row.id = randomUUID()
          if (known?.includes("created_at") && row.created_at === undefined) row.created_at = new Date().toISOString()
          rows.push(row); out.push(row)
        }
      } else if (req.method === "PATCH") {
        checkWriteColumns(table, [payload ?? {}])
        out = matchRows(ctx, table, q)
        for (const r of out) Object.assign(r, payload)
      } else if (req.method === "DELETE") {
        out = matchRows(ctx, table, q)
        db[table] = (db[table] ?? []).filter((r) => !out.includes(r))
      }
      log({ kind: "write", method: req.method, table, role: who.role, matched: out.length, q: url.search.slice(0, 300) })
      if (!wantRows) return send(res, req.method === "POST" ? 201 : 204, undefined)
      const proj = runSelect({ ...ctx, db: { ...db, [table]: out } }, table, { ...q, filters: {} })
      if (single) return proj.rows.length === 1 ? send(res, 200, proj.rows[0]) : send(res, 406, { code: "PGRST116", details: `The result contains ${proj.rows.length} rows`, hint: null, message: "JSON object requested, multiple (or no) rows returned" })
      return send(res, req.method === "POST" ? 201 : 200, proj.rows)
    } catch (e) {
      if (e instanceof QueryError) {
        stats.errors.push({ path: `${req.method} ${table}${url.search.slice(0, 200)}`, code: e.code, message: e.message })
        log({ kind: "error", method: req.method, table, code: e.code, message: e.message, q: url.search.slice(0, 400) })
        return send(res, e.status, { code: e.code, details: null, hint: e.hint, message: e.message })
      }
      stats.errors.push({ path: `${req.method} ${table}`, code: "fixture_exception", message: (e as Error).message })
      log({ kind: "error", method: req.method, table, code: "fixture_exception", message: (e as Error).message, q: url.search.slice(0, 400) })
      return send(res, 500, { code: "XX000", details: null, hint: null, message: `fixture backend exception: ${(e as Error).message}` })
    }
  }

  const PLACEHOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfd8d6"/><stop offset="1" stop-color="#9fb2b0"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><path d="M360 520 L600 340 L840 520 V640 H360 Z" fill="#f4f1ea" opacity=".85"/><rect x="560" y="540" width="80" height="100" fill="#8a9a98"/><text x="600" y="730" font-family="sans-serif" font-size="28" fill="#4f5f5d" text-anchor="middle">fixture image (no photo stored)</text></svg>`

  const handleStorage = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const p = url.pathname.replace(/^\/storage\/v1/, "")
    const sign = /^\/object\/sign\/([^/]+)\/(.+)$/.exec(p)
    if (sign && req.method === "POST") return send(res, 200, { signedURL: `/object/sign/${sign[1]}/${sign[2]}?token=preview-fixture` })
    if (/^\/object\/sign\/[^/]+$/.test(p) && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}")
      return send(res, 200, (body.paths ?? []).map((path: string) => ({ path, signedURL: `/object/sign/${p.split("/")[3]}/${path}?token=preview-fixture`, error: null })))
    }
    if (req.method === "GET" && /^\/(object|render\/image)\/(public|sign|authenticated)\//.test(p)) {
      res.writeHead(200, { "content-type": "image/svg+xml", "access-control-allow-origin": "*" })
      return res.end(PLACEHOLDER_SVG)
    }
    if (p.startsWith("/object/list")) return send(res, 200, [])
    if (p.startsWith("/bucket")) return send(res, 200, [])
    return send(res, 400, { statusCode: "400", error: "fixture backend", message: "storage writes are not served by the preview fixture backend" })
  }

  const server = http.createServer(async (req, res) => {
    stats.requests++
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${opts.port}`)
    try {
      if (req.method === "OPTIONS") return send(res, 204, undefined)
      if (url.pathname.startsWith("/auth/v1")) return await handleAuth(req, res, url)
      if (url.pathname.startsWith("/rest/v1")) return await handleRest(req, res, url)
      if (url.pathname.startsWith("/storage/v1")) return await handleStorage(req, res, url)
      if (url.pathname.startsWith("/functions/v1")) return send(res, 503, { error: "fixture backend: edge functions are not served (no provider calls in preview)" })
      if (url.pathname === "/__preview/reset") { db = cleanFixtures(buildFixtures(), stats.strippedFixtureColumns); failing = new Set(); return send(res, 200, { ok: true }) }
      if (url.pathname === "/__preview/fail") {
        failing = new Set(String(url.searchParams.get("tables") ?? "").split(",").map((t) => t.trim()).filter(Boolean))
        return send(res, 200, { ok: true, failing: [...failing] })
      }
      if (url.pathname === "/__preview/stats") return send(res, 200, stats)
      if (url.pathname === "/__preview/clear-stats") { stats.requests = 0; stats.byTable = {}; stats.errors = []; stats.unknownGrammar = []; stats.rpc = {}; stats.writes = {}; return send(res, 200, { ok: true }) }
      if (url.pathname === "/__preview/session") {
        const p = PERSONAS[url.searchParams.get("persona") ?? ""]
        if (!p) return send(res, 404, { error: "no such persona" })
        return send(res, 200, mintSession(authShape(db, p.userId)!))
      }
      if (url.pathname === "/__preview/mutate" && req.method === "POST") {
        // the driver's race injector: { table, id, patch } — e.g. a second save landing while the editor is open
        const body = JSON.parse((await readBody(req)) || "{}")
        const row = (db[body.table] ?? []).find((r) => r.id === body.id)
        if (!row) return send(res, 404, { error: "no such row" })
        Object.assign(row, body.patch)
        return send(res, 200, row)
      }
      if (url.pathname === "/__preview/rows") return send(res, 200, db[url.searchParams.get("table") ?? ""] ?? [])
      return send(res, 404, { error: `fixture backend: ${url.pathname} not served` })
    } catch (e) {
      log({ kind: "crash", path: url.pathname, message: (e as Error).message })
      return send(res, 500, { message: `fixture backend crash: ${(e as Error).message}` })
    }
  })

  // realtime: acknowledge Phoenix joins and heartbeats; never push an event
  const wss = new WebSocketServer({ noServer: true })
  server.on("upgrade", (req, socket, head) => {
    if (!String(req.url).startsWith("/realtime/v1/websocket")) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on("message", (raw) => {
        try {
          const m = JSON.parse(String(raw))
          // v1 serializer: {topic,event,payload,ref}; v2: [join_ref, ref, topic, event, payload]
          if (Array.isArray(m)) ws.send(JSON.stringify([m[0], m[1], m[2], "phx_reply", { status: "ok", response: { postgres_changes: [] } }]))
          else ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok", response: { postgres_changes: [] } }, ref: m.ref }))
        } catch { /* ignore */ }
      })
    })
  })

  return { server, stats, getDb: () => db }
}

if (process.argv[1] && /fixture-server\.ts$/.test(process.argv[1])) {
  const argv = process.argv.slice(2)
  const port = Number(argv[argv.indexOf("--port") + 1] || 54399) || 54399
  const logFile = argv.includes("--log") ? argv[argv.indexOf("--log") + 1] : undefined
  if (logFile) writeFileSync(logFile, "")
  const { server, stats } = createFixtureServer({ port, logFile })
  server.listen(port, "127.0.0.1", () => {
    console.log(`[preview] fixture backend on http://127.0.0.1:${port} — invented tenants only, no live database`)
    if (stats.strippedFixtureColumns.length) console.log(`[preview] fixture columns not in the live schema cache (stripped): ${stats.strippedFixtureColumns.join(", ")}`)
  })
}
