/**
 * scripts/wave160-f7-guard.ts — wave 160 lane F7. SIMULATED: the REAL functions run against an in-memory PostgREST and a
 * fake SendGrid (both at fetch); no network, no database, no send. Red at 7bdd21065, green at head.
 */
export {}
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://db.fake"
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-key"
process.env.SENDGRID_API_KEY = "fake-sendgrid-key"
process.env.SENDGRID_FROM_EMAIL = "mail@platformsender.net"
process.env.NEXT_PUBLIC_APP_URL = "https://app.fake"
delete process.env.OUTBOUND_EMAIL_FROM

let pass = 0, fail = 0
function ok(label: string, cond: boolean, detail?: unknown) {
  if (cond) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`) }
}

// ── the fake world ───────────────────────────────────────────────────────────
type Row = Record<string, any>
const refused = new Set<string>()
const db: Record<string, Row[]> = {}
let authDomains: string[] = []
const sent: any[] = []
const calls: Array<{ method: string; table: string }> = []

function matches(row: Row, key: string, expr: string): boolean {
  const i = expr.indexOf("."), op = expr.slice(0, i), raw = expr.slice(i + 1)
  const v = row[key]
  const like = (pat: string) => new RegExp("^" + pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*") + "$", "i").test(String(v ?? ""))
  if (op === "eq") return String(v) === raw
  if (op === "neq") return String(v) !== raw
  if (op === "is") return raw === "null" ? v == null : String(v) === raw
  if (op === "ilike" || op === "like") return like(raw)
  if (op === "in") return raw.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).includes(String(v))
  if (op === "not") return !matches(row, key, raw)
  const t = (x: unknown) => { const n = Number(x); return Number.isNaN(n) ? Date.parse(String(x)) : n }
  if (op === "gte") return t(v) >= t(raw)
  if (op === "gt") return t(v) > t(raw)
  if (op === "lte") return t(v) <= t(raw)
  if (op === "lt") return t(v) < t(raw)
  return true
}
function filtered(table: string, params: URLSearchParams): Row[] {
  let rows = db[table] ?? []
  for (const [k, v] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue
    if (k === "or") {
      const parts = v.slice(1, -1).split(",")
      rows = rows.filter((r) => parts.some((p) => { const j = p.indexOf("."); return matches(r, p.slice(0, j), p.slice(j + 1)) }))
    } else rows = rows.filter((r) => matches(r, k, v))
  }
  const limit = params.get("limit")
  return limit ? rows.slice(0, Number(limit)) : rows
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

globalThis.fetch = (async (input: any, init?: any) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input))
  const method = (init?.method ?? input?.method ?? "GET").toUpperCase()
  if (url.host === "api.sendgrid.com") {
    if (url.pathname === "/v3/whitelabel/domains") return json(authDomains.map((domain) => ({ domain, valid: true })))
    if (url.pathname === "/v3/mail/send") { sent.push(JSON.parse(String(init.body))); return new Response(null, { status: 202, headers: { "x-message-id": "sg-1" } }) }
    return json({}, 404)
  }
  if (url.host !== "db.fake") return json({ error: "offline" }, 503)
  if (url.pathname.startsWith("/rest/v1/rpc/")) return json(null)
  const table = url.pathname.replace("/rest/v1/", "")
  calls.push({ method, table })
  const headers = new Headers(init?.headers)
  const single = (headers.get("accept") ?? "").includes("vnd.pgrst.object")
  if (method === "GET" || method === "HEAD") {
    if (refused.has(table)) return json({ code: "57014", message: "timeout" }, 500)
    const rows = filtered(table, url.searchParams)
    if (single) return rows.length === 1 ? json(rows[0]) : json({ code: "PGRST116", message: "rows", details: "0 rows" }, 406)
    return json(rows, 200, { "content-range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` })
  }
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  if (method === "POST") {
    const rows = (Array.isArray(body) ? body : [body]).map((r, n) => ({ id: `${table}-${(db[table]?.length ?? 0) + n + 1}`, ...(table === "agent_action_ledger" ? { attempts: 1 } : {}), ...r })) // the column default
    if (rows.some((r) => (db[table] ?? []).some((e) => e.id === r.id || (table === "agent_action_ledger" && r.idempotency_key && e.idempotency_key === r.idempotency_key)))) return json({ code: "23505", message: "duplicate key" }, 409)
    ;(db[table] ??= []).push(...rows)
    return single ? json(rows[0], 201) : json(rows, 201)
  }
  const hit = filtered(table, url.searchParams)
  if (method === "PATCH") for (const r of hit) Object.assign(r, body)
  if (method === "DELETE") db[table] = (db[table] ?? []).filter((r) => !hit.includes(r))
  return single ? json(hit[0] ?? null) : json(hit)
}) as typeof fetch

// The domain list is cached briefly; the guard moves the clock to lapse it.
const realNow = Date.now.bind(Date)
let skew = 0
Date.now = () => realNow() + skew

const A = "11111111-1111-4111-8111-111111111111"
const B = "22222222-2222-4222-8222-222222222222"

async function item1() {
  console.log("\n═══ 1. Sender fallback: the most specific VERIFIED sender ═══")
  const { sendEmail } = await import("../lib/providers/messaging")
  Object.assign(db, {
    brokerages: [
      { id: A, name: "Harbour Realty", dba: null, email: "office@harbourrealty.com", website: "https://www.janedoehomes.com" },
      { id: B, name: "Other Co", dba: null, email: "office@othercoestates.com", website: null },
    ],
    users: [
      { id: "u-jane", brokerage_id: A, platform_role: null, team_id: null, first_name: "Jane", last_name: "Doe", email: "jane@janedoehomes.com" },
      { id: "u-other", brokerage_id: B, platform_role: null, team_id: null, first_name: "Sam", last_name: "Else", email: "sam@othercoestates.com" },
    ],
    teams: [], tenant_custom_domains: [], global_settings: [],
    platform_credentials: [{ owner_type: "brokerage", owner_id: A, brokerage_id: A, platform: "sendgrid", is_active: true, config: { from_email: "hello@harbourrealty.com" } }],
  })
  const send = async (extra: Record<string, unknown> = {}) => {
    skew += 120_000
    sent.length = 0
    const r = await sendEmail({ to: "client@buyer-mail.net", subject: "s", html: "<p>h</p>", brokerageId: A, senderUserId: "u-jane", from: "jane@janedoehomes.com", ...extra } as any)
    return { r, from: sent[0]?.from, reply: sent[0]?.reply_to?.email }
  }

  authDomains = ["janedoehomes.com", "harbourrealty.com"]
  let s = await send()
  ok("agent verified → the agent's own address", s.from?.email === "jane@janedoehomes.com", s)
  ok("...named for the agent, reply to the agent", s.from?.name === "Jane Doe" && s.reply === "jane@janedoehomes.com", s)

  authDomains = ["harbourrealty.com"]
  s = await send()
  ok("only brokerage verified → the brokerage's address, never the agent's unverified domain", s.from?.email === "hello@harbourrealty.com", s)
  ok("...From says who it is for, reply to the agent", s.from?.name === "Jane Doe via Harbour Realty" && s.reply === "jane@janedoehomes.com", s)

  authDomains = []
  s = await send()
  ok("nothing verified → the platform's address", s.from?.email === "mail@platformsender.net", s)
  ok("...still says who, reply to the agent", s.from?.name === "Jane Doe, Harbour Realty" && s.reply === "jane@janedoehomes.com", s)

  authDomains = ["janedoehomes.com"]
  const first = await send()
  authDomains = []
  const second = await send()
  ok("verification revoked mid-campaign → the next send leaves from the platform (control: the first left from the agent)",
    first.from?.email === "jane@janedoehomes.com" && second.from?.email === "mail@platformsender.net", { first: first.from, second: second.from })

  authDomains = ["othercoestates.com"]
  s = await send({ from: "ceo@othercoestates.com" })
  ok("another brokerage's authenticated domain is not borrowed", s.from?.email === "mail@platformsender.net", s)
  s = await send({ senderUserId: "u-other" })
  ok("a sender id from another brokerage is refused and nothing is sent", s.r.success === false && /sender_refused/.test(s.r.error ?? "") && !s.from, s)
}

async function item2() {
  console.log("\n═══ 2. The CDA goes to title only with a readable document ═══")
  const m: any = await import("../lib/transactions/cda-title-link")
  const store = (exists: boolean) => ({ storage: { from: () => ({ createSignedUrl: async () => exists ? { data: { signedUrl: "https://x" }, error: null } : { data: null, error: { message: "Object not found" } } }) } })
  const at = { bucket: "documents", path: "a/cda.pdf" }
  ok("a stored object reads (control)", (await m.cdaObjectReadable?.(store(true), at)) === true)
  ok("a missing object does not", (await m.cdaObjectReadable?.(store(false), at)) === false)
  ok("storage that cannot answer does not", (await m.cdaObjectReadable?.({ storage: { from: () => { throw new Error("down") } } }, at)) === false)
  const { stripComments } = await import("./strip-comments")
  const { readFileSync } = await import("node:fs")
  const code = stripComments(readFileSync("app/actions/cda-portal.ts", "utf8"))
  const gate = code.match(/const holdCda = [\s\S]{0,800}?return \{ success: false/)?.[0] ?? ""
  ok("the send refuses on it, and files the exception before refusing", /recordSelfHeal\(/.test(gate) && /outcome: "escalated"/.test(gate) && /if \(!\(await cdaObjectReadable\([^\n]*\)\)\) return holdCda\(/.test(code))
  ok("...ahead of the dispatch", code.indexOf("cdaObjectReadable(createServiceClient()") >= 0 && code.indexOf("cdaObjectReadable(createServiceClient()") < code.indexOf("const sendResult = await dispatchEmail("))
}

async function item4() {
  console.log("\n═══ 4. The buyer journey forms' answers reach what the portal reads ═══")
  const m: any = await import("../lib/portal/persona-config")
  const read = (t: string, f: Record<string, unknown>) => m.statedBuyerAnswersFromForm?.(t, f) ?? {}
  const answers = { ...read("pre_approval", { loan_amount: "450000" }), ...read("budget_setup", { max_budget: "480000" }), ...read("criteria_setup", { preferred_areas: "Navarre" }) }
  const widgetKeys = new Set(m.getPersonaConfig("first_time_buyer").widgets.map((w: any) => w.dataKey))
  ok("three forms write keys the first-time buyer's widgets read", Object.keys(answers).length === 3 && Object.keys(answers).every((k) => widgetKeys.has(k)), answers)
  ok("a blank or zero figure writes nothing", Object.keys(read("pre_approval", { loan_amount: "" })).length === 0 && Object.keys(read("budget_setup", { max_budget: "0" })).length === 0 && !!m.statedBuyerAnswersFromForm)
  const { stripComments } = await import("./strip-comments")
  const { readFileSync } = await import("node:fs")
  const code = stripComments(readFileSync("app/actions/journey-tasks.ts", "utf8"))
  ok("completeTask merges them through the counted contacts.metadata write", /statedBuyerAnswersFromForm\(data\.taskType/.test(code))
  ok("must-haves and deal breakers go to the one preferences writer, and its refusal is read", /saveClientJourneyPreferences\(/.test(code) && /if \(!prefs\.success\) return/.test(code))
}

async function item5() {
  console.log("\n═══ 5. One coaching receipt per page view ═══")
  const m: any = await import("../lib/intelligence/coaching-view").catch(() => null)
  const items = Array.from({ length: 10 }, (_, i) => `contact:c${i}`)
  db.agent_action_ledger = []
  let inside = false, otherUser = true, unnamed = true
  const out = await m?.withCoachingViewReceipt({ brokerageId: A, userId: "u-jane" }, [...items, items[0]], async () => {
    inside = m.coveredByCoachingView(A, "u-jane", "contact:c3")
    otherUser = m.coveredByCoachingView(A, "u-other", "contact:c3")
    unnamed = m.coveredByCoachingView(A, "u-jane", "contact:zz")
    return "cards"
  })
  const rows = (db.agent_action_ledger ?? []).filter((r) => r.action === "coaching.page.view")
  ok("ten cards, one receipt, each item named once", out?.ok === true && rows.length === 1 && rows[0].detail?.items?.length === 10, { out, rows: rows.length })
  ok("inside the view the card's own receipt is skipped (control: not for another seat, an unnamed card, or outside)",
    inside && !otherUser && !unnamed && !!m && !m.coveredByCoachingView(A, "u-jane", "contact:c3"))
  const { stripComments } = await import("./strip-comments")
  const { readFileSync } = await import("node:fs")
  const src = (p: string) => stripComments(readFileSync(p, "utf8"))
  ok("the page loads its cards inside the one receipt, and the door honours it",
    /withCoachingViewReceipt\(/.test(src("app/dashboard/coaching/page.tsx")) && /if \(coveredByCoachingView\([^\n]*\)\) return load\(\)/.test(src("app/actions/buyer-coaching.ts")))
}

async function item6() {
  console.log("\n═══ 6. IDX behaviour is synced on the one schedule ═══")
  const m: any = await import("../lib/intent/external-activity")
  const svc = (await import("../lib/supabase/service")).createServiceClient()
  db.contacts = [{ id: "c1", brokerage_id: A, email: "c1@buyer-mail.net", deleted_at: null, opted_out_at: null }, { id: "c2", brokerage_id: A, email: "c2@buyer-mail.net", deleted_at: null, opted_out_at: null }]
  db.self_heal_events = []; db.agent_action_ledger = []; db.signal_reactivations = []
  let fetched = 0
  const down = { idxFor: async () => ({ fetchLeadActivity: async () => { fetched++; return { status: "unavailable" as const, error: "timeout" } } }) }
  const off = await m.sweepConnectedIdxActivity?.(svc, [A], { ...down, integrationStatus: async () => ({ status: "not_connected" }) })
  ok("no connected account → 'not connected', nothing fetched, nothing filed", off?.notConnected === 1 && fetched === 0 && db.self_heal_events.length === 0, off)
  const on = { integrationStatus: async () => ({ status: (await import("../lib/connections/connection-truth")).CREDENTIAL_FOUND, ownerType: "brokerage" }) }
  const out = await m.sweepConnectedIdxActivity?.(svc, [A], { ...down, ...on })
  ok("provider unreachable → one exception, the tenant's run stops", out?.escalated === 1 && fetched === 1 && db.self_heal_events.length === 1 && db.self_heal_events[0].outcome === "escalated", { out, fetched })
  const { readFileSync } = await import("node:fs")
  const { stripComments } = await import("./strip-comments")
  ok("scheduled through cron-dispatch, handled by the existing job",
    /intent-campaign\?phase=idx-activity/.test(stripComments(readFileSync("lib/kernel/cron-dispatch.ts", "utf8"))) && /sweepConnectedIdxActivity\(/.test(stripComments(readFileSync("app/api/cron/intent-campaign/route.ts", "utf8"))))
}

async function item8() {
  console.log("\n═══ 8. AI usage: one derivation for meter and invoice ═══")
  const { getAIOverageStatus } = await import("../lib/billing/ai-overage")
  const { runUsageMeteringRollup } = await import("../lib/finance/usage-metering")
  const svc = (await import("../lib/supabase/service")).createServiceClient()
  const now = new Date("2026-12-15T12:00:00Z")
  // FIXTURE MOVED (round 2, independent review): rows carry context_json.request_id as cost-tracking writes it, the duplicate
  // event shares one, and the tie-out counts it once (was 1740 with both copies billed). Control: M2 and the check below.
  const row = (id: string, tokens: number, at: string, brokerage = A, request_id = `ai-${id}`) => ({ id, brokerage_id: brokerage, agent_id: null, team_id: null, tokens_used: tokens, cost_cents: 1, created_at: at, context_json: JSON.stringify({ request_id }) }) // FIXTURE MOVED (integration): context_json is TEXT live
  // The duplicate event: the same call booked twice is two ledger rows; both sides must say the same about it.
  const usage = [row("1", 700, "2026-12-02T00:00:00Z"), row("2", 500, "2026-12-03T00:00:00Z"), row("3", 500, "2026-12-03T00:00:00Z", A, "ai-2"), row("4", 999, "2026-11-30T23:59:59Z"), row("5", 123, "2026-12-04T00:00:00Z", B), row("6", 40, "2026-12-31T23:59:59.500Z")]
  Object.assign(db, {
    brokerages: [{ id: A, name: "Harbour Realty", plan_tier: "agent" }], ai_tool_usage: usage, usage_events: [], usage_logs: [], meter_readings: [], cost_allocation: [], ai_quota_overrides: [], tenant_policies: [],
    plan_limits: [{ plan_tier: "agent", metric: "ai_tokens_monthly", limit_value: 1000, overage_allowed: true, overage_rate_cents_per_1k: 10, updated_at: null }],
    // The second rail, one concurrent increment short.
    usage_counters: [{ id: "u", brokerage_id: A, metric: "ai_tokens_monthly", period_start: "2026-12-01T00:00:00.000Z", value: 999 }],
  })
  const meter = () => (db.meter_readings ?? []).filter((r) => r.brokerage_id === A && r.meter_type === "ai_tokens")
  await runUsageMeteringRollup(svc, now)
  const status: any = await getAIOverageStatus(A, now, "ai_tokens_monthly", svc)
  ok("usage in = metered out = billed usage (one tenant, one period, a duplicate event)", Number(meter()[0]?.total_units) === 1240 && status.usedTokens === 1240, { meter: meter()[0]?.total_units, billed: status.usedTokens })
  const id = meter()[0]?.id
  calls.length = 0
  await runUsageMeteringRollup(svc, now)
  ok("a second run rewrites the same row (one meter, never deleted mid-rebuild)", meter().length === 1 && meter()[0].id === id && !!id && !calls.some((c) => c.table === "meter_readings" && c.method === "DELETE"), { rows: meter().length, calls: calls.filter((c) => c.table === "meter_readings") })
}

// ── the recovered F7 scope (R1..R8) ──────────────────────────────────────────
async function recovered() {
  console.log("\n═══ R. The recovered F7 scope ═══")
  const { readFileSync, readdirSync } = await import("node:fs")
  const { stripComments } = await import("./strip-comments")
  const src = (p: string) => stripComments(readFileSync(p, "utf8"))

  process.env.SECRETS_ENCRYPTION_KEY = "a".repeat(64)
  const { encryptSecret, decryptSecret } = await import("../lib/security/secret-crypto")
  const stack = src("app/actions/onboarding/tech-stack.ts")
  const seals = /config: Object\.fromEntries\([^\n]*type === "password"[^\n]*encryptSecret\(v\)/
  // FIXTURE MOVED (wave 160, arbitration ruling): both readers open through THE ONE credentials reader, not their own decrypt.
  ok("R1 password fields (SendGrid, dotloop, GoHighLevel, Lob) are sealed at the save and both readers open them", seals.test(stack) && /readOwnerConfig\([^\n]*credentialFields\.map/.test(stack) && /readOwnerConfig\([^\n]*"\*"\)/.test(src("app/api/integrations/test/[provider]/route.ts")) && /decryptSecret\(config\[k\]\)/.test(src("lib/connections/resolve-scoped.ts")))
  ok("R1 an older plaintext row still reads (control: a sealed one is not its plaintext)", decryptSecret("SG.plain") === "SG.plain" && encryptSecret("SG.plain") !== "SG.plain" && decryptSecret(encryptSecret("SG.plain")) === "SG.plain")

  const integ = src("app/actions/settings/integrations.ts")
  ok("R1 the partner key is sealed at both writers and opened before it is masked", /f\.type === "password" \|\| k === "partner_key"/.test(stack) && /partner_key: encryptSecret\(/.test(integ) && /readOwnerConfig\([^\n]*\["partner_key"\]\)/.test(integ))

  // R2 — every link either resolver builds opens a page.
  const pages = (readdirSync("app", { recursive: true }) as string[]).filter((f) => /(^|\/)page\.tsx?$/.test(f)).map((f) => f.split("/").slice(0, -1).filter((x) => !/^\(.*\)$/.test(x)))
  const exists = (url: string) => { const parts = url.split("?")[0].split("/").filter(Boolean); return pages.some((p) => p.length === parts.length && p.every((x, i) => (parts[i] === "X" ? x.startsWith("[") : x === parts[i]))) }
  const links = ["lib/notifications/route-resolver.ts", "app/components/notifications/notification-bell.tsx"].flatMap((f) =>
    [...src(f).matchAll(/return [^\n]*?[`"](\/[^`"]*)[`"]/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, "X")))
  const dead = links.filter((u) => !exists(u))
  ok("R2 every notification link opens a route that exists (control: a made-up route is caught)", links.length > 10 && dead.length === 0 && !exists("/dashboard/showings/X") && !exists("/dashboard/nowhere"), { checked: links.length, dead })

  const { sendEmail } = await import("../lib/providers/messaging")
  const { resolveOutboundSender } = await import("../lib/providers/outbound-sender")
  const svc = (await import("../lib/supabase/service")).createServiceClient()
  const world = () => Object.assign(db, {
    brokerages: [{ id: A, name: "Harbour Realty", dba: null, email: "office@harbourrealty.com", website: null, state: "TX" }, { id: B, name: "Other Co", email: "o@othercoestates.com", website: null, state: "NY" }],
    users: [{ id: "u-jane", brokerage_id: A, platform_role: null, team_id: null, first_name: "Jane", last_name: "Doe", email: "jane@harbourrealty.com" }, { id: "u-desk", brokerage_id: A, user_type: "broker_owner", status: "active", email: "owner@harbourrealty.com" }],
    teams: [], tenant_custom_domains: [], global_settings: [], notifications: [], showings: [], contacts: [], contact_suppression_list: [],
    subscriptions: [{ id: "sub-a", brokerage_id: A, status: "active", tier: "brokerage", plan_tier: "brokerage", created_at: "2026-01-01T00:00:00Z" }],
    listings: [{ id: "l1", brokerage_id: A, address: "1 Bay St", city: "Austin", state: "TX", zip: "78701", listing_agent_email: "lister@their-firm.net" }, { id: "l-other", brokerage_id: B, address: "9 Far Rd", state: "NY", listing_agent_email: "x@their-firm.net" }],
    platform_credentials: [{ owner_type: null, agent_user_id: "u-jane", owner_id: "u-jane", brokerage_id: A, platform: "sendgrid", is_active: true, config: { from_email: "jane@harbourrealty.com" } }],
  })
  world(); authDomains = ["harbourrealty.com"]; skew += 120_000
  const firm = await resolveOutboundSender(svc, A)
  ok("R4 an agent's account never becomes the brokerage's sender", firm?.email === "mail@platformsender.net", firm)
  ok("R4 the dispatcher asks for an agent's sender only with sendAsAgentUserId", /senderUserId: params\.sendAsAgentUserId \?\? null/.test(src("lib/providers/dispatch.ts")))

  for (const table of ["global_settings", "platform_credentials"]) {
    refused.add(table); sent.length = 0; skew += 120_000
    const r = await sendEmail({ to: "client@buyer-mail.net", subject: "s", html: "<p>h</p>", brokerageId: A })
    ok(`R5 unreadable ${table} → nothing sent, with the reason (never the platform fallback)`, r.success === false && /sender_unreadable/.test(r.error ?? "") && sent.length === 0, r)
    refused.clear()
  }

  const { scheduleShowingAdapter, stepShowingId } = await import("../lib/workflow/adapters/schedule-showing")
  const ctx = (over: Row = {}) => ({
    enrollmentId: "e1", brokerageId: A, agentUserId: "u-jane", agentId: "ag-1", resolvedVars: {}, previousOutputs: {}, supabase: svc,
    contact: { id: "c1", first_name: "Pat", last_name: "Buyer", email: "pat@buyer-mail.net", email_unsubscribed: true, dnc_status: true },
    step: { id: "s1", sequence_id: "q1", showing_property_id: "l1", showing_duration_minutes: 30, tour_date_offset_days: 1 }, ...over,
  }) as any
  world(); db.contacts = [{ id: "c1", brokerage_id: A, email_unsubscribed: true, dnc_status: true }]; sent.length = 0; skew += 120_000
  const one: any = await scheduleShowingAdapter.execute(ctx())
  const wire = sent[0]
  ok("R3 the buyer's unsubscribe / do-not-call do not block the request to the listing agent", one.status === "sent" && wire?.personalizations?.[0]?.to?.[0]?.email === "lister@their-firm.net", { one, sent: sent.length })
  const body = JSON.stringify(wire?.content ?? "")
  ok("R7 names the requesting agent, replies to them, and states the listing's time zone", wire?.reply_to?.email === "jane@harbourrealty.com" && body.includes("Jane Doe") && /C[SD]T/.test(body), { reply: wire?.reply_to, body: body.slice(0, 400) })
  const bell = (db.notifications ?? []).find((n) => n.user_id === "u-jane")
  ok("R2 the alert is addressed to the assigned agent (so the bell and its count hold it) and links to the listing", !!bell && bell.entity_type === "listing" && bell.entity_id === "l1", db.notifications)
  await scheduleShowingAdapter.execute(ctx())
  ok("R6 a re-run books once and emails once", db.showings.length === 1 && db.showings[0].id === stepShowingId(A, "e1", "s1") && sent.length === 1, { showings: db.showings.length, sent: sent.length })
  sent.length = 0
  const foreign: any = await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e2", step: { id: "s1", sequence_id: "q1", showing_property_id: "l-other", showing_duration_minutes: 30 } }))
  ok("R7 another brokerage's listing is not found", foreign.status === "error" && sent.length === 0, foreign)
  world(); db.listings[0].listing_agent_email = null; sent.length = 0
  await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e3", agentUserId: null, agentId: null }))
  ok("R8 no agent and no listing-agent email → the lead desk is told", (db.notifications ?? []).some((n) => n.user_id === "u-desk" && n.type === "showing_manual_contact_required"), db.notifications)
  // Round 2: P2 — the time, the ShowingTime replay, the unreadable reason at the dispatcher.
  const { zonedWallTimeToInstant } = await import("../lib/compliance/trid-disclosure-clock")
  world(); db.contacts = []; sent.length = 0; skew += 120_000
  await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e4" }))
  const at = new Date(db.showings[0]?.scheduled_at)
  const local = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", hourCycle: "h23" }).format(at)
  ok("T6 the request is a weekday 10-to-4 window in the listing's zone, not now-plus-N", /^(Mon|Tue|Wed|Thu|Fri)\D+10$/.test(local) && JSON.stringify(sent[0]?.content).includes("between 10:00 AM and 4:00 PM C") && !!zonedWallTimeToInstant, { local })

  const inner = globalThis.fetch
  let stDown = true, mailDown = true, stCalls = 0
  globalThis.fetch = (async (input: any, init?: any) => {
    const u = String(typeof input === "string" ? input : input.url ?? input)
    if (u.includes("showingtime.com")) { stCalls++; if (stDown) return json({ error: "down" }, 400) ; return json({ id: "st-1" }) }
    if (u.includes("/v3/mail/send") && mailDown) return json({ errors: [{ message: "down" }] }, 400)
    return inner(input, init)
  }) as typeof fetch
  world(); db.contacts = []; sent.length = 0; skew += 120_000
  db.brokerage_integrations = [{ brokerage_id: A, provider_type: "showingtime", status: "connected", metadata: { api_key: "st-fake" } }]
  const failed: any = await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e5" }))
  mailDown = false
  const retried: any = await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e5" }))
  ok("T5 ShowingTime and email both failed → the re-run emails, never 'already booked'", failed.status === "error" && retried.status === "sent" && !retried.output?.already_booked && sent.length === 1 && stCalls === 1, { failed, retried, sent: sent.length, stCalls })
  world(); db.contacts = []; db.listings[0].listing_agent_email = null
  db.brokerage_integrations = [{ brokerage_id: A, provider_type: "showingtime", status: "connected", metadata: { api_key: "st-fake" } }]
  await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e6" }))
  const nobody: any = await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e6" }))
  ok("T5 ...and with nobody to email the re-run raises", nobody.status === "error" && /nobody has been asked/.test(nobody.error ?? ""), nobody)
  stDown = false
  world(); db.contacts = []; db.brokerage_integrations = [{ brokerage_id: A, provider_type: "showingtime", status: "connected", metadata: { api_key: "st-fake" } }]
  await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e7" }))
  stCalls = 0
  const done: any = await scheduleShowingAdapter.execute(ctx({ enrollmentId: "e7" }))
  ok("T5 control: a showing ShowingTime did take is not asked for again", done.status === "sent" && done.output?.already_booked === true && stCalls === 0, { done, stCalls })
  globalThis.fetch = inner

  ok("T7 the showing dispatcher reports the unreadable reason", !/resolveOutboundSender\([^\n]*\.catch\(\(\) => null\)/.test(src("lib/showings/dispatchers.ts")) && /\{ reason \}/.test(src("lib/showings/dispatchers.ts")))
  ok("R3 the sequence runner does not apply the contact's gate to a showing step", /const toContact = step\.channel !== "schedule_showing"\s*if \(contactId && toContact\)/.test(src("lib/campaign-sequences/step-executor.ts")))
  ok("R8 the portal and public request doors tell the lead desk when nobody holds it", (src("app/actions/showings.ts").match(/notifyLeadDesk\(createServiceClient\(\)/g)?.length ?? 0) === 2 && /!listing\.agent_id\) \{[\s\S]{0,200}notifyLeadDesk\(/.test(src("app/actions/listing-landing.ts")))
}

// ── Round 2 money: one rail, one event once ─────────────────────────────────
async function money() {
  console.log("\n═══ M. Screen = cap = report = invoice ═══")
  const now = new Date()
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 1)).toISOString()
  const ev = (id: string, tokens: number, request_id?: string) => ({ id, brokerage_id: A, tokens_used: tokens, cost_cents: 1, created_at: at, context_json: JSON.stringify(request_id ? { request_id } : {}) }) // FIXTURE MOVED (integration): context_json is TEXT live
  Object.assign(db, {
    brokerages: [{ id: A, name: "Harbour Realty", plan_tier: "brokerage", status: "active", created_at: at, deleted_at: null }],
    plan_limits: [{ plan_tier: "brokerage", metric: "ai_tokens_monthly", limit_value: 1000, soft_limit_threshold: 0.8, overage_allowed: true, overage_rate_cents_per_1k: 10 }],
    ai_tool_usage: [ev("1", 700, "ai-a"), ev("2", 500, "ai-b"), ev("3", 500, "ai-b"), ev("4", 40), ev("5", 40), { ...ev("6", 3), context_json: "not json" }],
    usage_counters: [{ brokerage_id: A, metric: "ai_tokens_monthly", value: 9, period_start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString() }],
    ai_quota_overrides: [], contacts: [], listings: [], transactions: [], users: [],
  })
  const { getAIOverageStatus } = await import("../lib/billing/ai-overage")
  const { checkUsageCap } = await import("../lib/usage/check-cap")
  const { loadUsageReportRows } = await import("../app/dashboard/superadmin/usage-reports/usage-report-data")
  const svc = (await import("../lib/supabase/service")).createServiceClient()
  const invoice: any = await getAIOverageStatus(A, now, "ai_tokens_monthly", svc)
  const cap = await checkUsageCap({ brokerageId: A, metric: "ai_tokens_monthly" })
  const report: any = await loadUsageReportRows(svc)
  const screen = report.rows?.[0]?.usage.ai_tokens_monthly
  ok("M1 cap = report = invoice for one tenant and period (the counter says 9)", invoice.usedTokens === 1283 && cap.used === 1283 && screen === 1283, { invoice: invoice.usedTokens, cap: cap.used, report: screen })
  ok("M2 a duplicate event (same request_id) is billed once; rows with no request_id each count, and an unreadable one counts once (control)", invoice.usedTokens === 700 + 500 + 40 + 40 + 3, invoice.usedTokens)
  const { readFileSync, readdirSync } = await import("node:fs")
  const read = (p: string) => readFileSync(p, "utf8")
  // stricter assertion (integration): context_json is TEXT live and text has no -> / ->> operator (42883), so no PostgREST
  // string and no SQL may apply one to the bare column. Comments are stripped from TypeScript (the string literals stay, and
  // are what is scanned); SQL is scanned whole because a migration's readback queries are run too.
  const bare = /context_json\s*->/
  const { stripComments } = await import("./strip-comments")
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`])
  const ts = [...walk("lib"), ...walk("app")].filter((f) => /\.tsx?$/.test(f) && bare.test(stripComments(read(f))))
  const sql = walk("supabase/migrations").filter((f) => f.endsWith(".sql") && bare.test(read(f)))
  ok("[control] the finder catches the old select and the old view line", bare.test(stripComments('q.select("tokens_used, request_id:context_json->>request_id")')) && bare.test("u.context_json->>'request_id'") && !bare.test("(context_json::jsonb) ->> 'idempotency_key'"))
  ok("M2 no query string and no migration applies -> or ->> to the TEXT column context_json", ts.length === 0 && sql.length === 0, [...ts, ...sql])
  ok("M1 the tenant usage screen, the quota card and the entitlements panel take the same number", /usedByMetric\.set\("ai_tokens_monthly", ai\.used\)/.test(read("app/actions/usage-overview.ts")) && /ledgerQuota\(data, ai\.used\)/.test(read("lib/ai/fair-use.ts")) && /tokens_used: ai\.used/.test(read("app/actions/superadmin/tenant-entitlements.ts")))
}

async function main() {
  for (const step of [item1, item2, item4, item5, item6, item8, recovered, money]) {
    try { await step() } catch (e) { fail++; console.log(`  ✗ ${step.name} threw — ${e instanceof Error ? e.message : e}`) }
  }
  console.log(`\nWAVE160 F7 — ${pass} passed, ${fail} failed`)
  process.exit(fail > 0 ? 1 : 0)
}
void main()
