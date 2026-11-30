#!/usr/bin/env tsx
/**
 * scripts/wave157-c-guard.ts — test:wave157-c (wave 157, lane 157C: optional "Post to All" — a governed fan-out of one approved
 * marketing item to other agents of the SAME tenant; owner ruling D17; acceptance tests W157-04, W157-05, W157-06).
 *
 * DRIVEN, on the in-memory supabase (scripts/in-memory-supabase.ts) with the ledger's UNIQUE(idempotency_key) modelled, through
 * the REAL product entrypoints:
 *   · the session doors app/actions/coordinated-posting.ts (setCoordinatedPostingSwitch, setMyDestinationOptIn,
 *     getCoordinatedPostingState, previewCoordinatedPost, launchCoordinatedPost) — session stubbed at @/lib/supabase/server;
 *   · the REAL publish cron app/api/cron/publish-social-posts/route.ts GET, with the REAL publisher (lib/social/publisher.ts →
 *     withActionLedger) and the REAL disclosure assembly; the PROVIDER is counted at its seams (@/lib/providers/meta/client
 *     graphPost / graphGet, @/lib/agentic-os/connector-gateway callConnector) — every token is "tok-<account row id>" so each
 *     provider call names the destination it would have reached;
 *   · the reconciler lib/social/coordinated-posting.ts reconcileCoordinatedUnknownPublishes (the cron runs it; driven here too).
 * Stubbed (not under test): cron auth/context, brand-compliance (counted, passes), YouTube/topic-media sweeps, kernel emit,
 * write-sentinel, the content-catalog door (counted), resolveViewerHierarchy.
 *
 * RED AT BASE: W157C_ROOT=<pre-wave checkout> loads that tree's modules. The coordinated door did not exist there (absent at base);
 * the base cron's `platform === "all"` fan-out posted to OTHER agents' accounts (red at base, counted).
 *
 * BLIND SPOTS (published at the end): Meta / LinkedIn are counted stubs — nothing here proves the Graph API accepts the call or
 * that a tenant connection carries a real Page id (the tenant connect flow stores a placeholder; see the report). The Facebook
 * feed probe is the only provider status query; other platforms reconcile as "held for a person".
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157C_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── counted seams ───────────────────────────────────────────────────────────────────────────────────────────────────────
interface ProviderCall { kind: "graphPost" | "graphGet" | "connector"; token: string; path: string; body: any }
const G = globalThis as any
G.__W157C = {
  svc: null as MemClient | null, user: null as string | null,
  calls: [] as ProviderCall[], mode: "ok" as "ok" | "timeout", timeoutToken: null as string | null, feed: null as null | { ok: boolean; data: any },
  brand: 0, catalog: [] as any[], events: [] as any[], seq: 0,
}
const S = "globalThis.__W157C"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": `export const createServiceClient = () => { const s = ${S}.svc; if (!s) throw new Error('no client'); return s }`,
  "@/lib/supabase/server": `export async function createClient(){ const s = ${S}; return { auth: { getUser: async () => ({ data: { user: s.user ? { id: s.user } : null }, error: null }) }, from: (t) => s.svc.from(t) } }`,
  "next/server": "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, body: b, json: async () => b }) }",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'ctx-157c' } } }; export async function recordCronStartAction(){ return { success: true } }; export async function recordCronSuccessAction(){ return { success: true } }; export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, p){ return await p }",
  "@/lib/kernel/emit": `export async function emitKernelEvent(i){ ${S}.events.push(i); return { inserted: true, lifecycleEventId: 'ev', fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/kernel/brand-compliance": `export async function checkBrandCompliance(){ ${S}.brand++; return { passed: true, violations: [] } }`,
  "@/lib/video/youtube-publish": "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } }; export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private' } }; export async function recordYouTubePublishOnAsset(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }",
  "@/lib/kernel/tenant-scope": "export function platformScope(){ return {} }",
  "@/lib/marketing/humanize-final": `export async function recordDoorPublication(_s, i){ ${S}.catalog.push(i); return { ok: true } }`,
  "@/lib/kernel/resolve-user-office": "export async function resolveViewerHierarchy(){ return { ok: true, scope: { kind: 'brokerage' }, tier: null } }",
  "@/lib/providers/meta/client": `export async function graphPost(token, path, body){ const s = ${S}; s.calls.push({ kind: 'graphPost', token, path: path.join('/'), body }); if (s.mode === 'timeout' && (!s.timeoutToken || s.timeoutToken === token)) return { ok: false, status: null, data: null, error: 'ETIMEDOUT: Graph did not answer' }; s.seq++; return { ok: true, status: 200, data: { id: 'fbpost-' + s.seq }, error: null } }
export async function graphGet(token, path, params){ const s = ${S}; s.calls.push({ kind: 'graphGet', token, path: path.join('/'), body: params }); return s.feed && s.feed.ok ? { ok: true, status: 200, data: s.feed.data, error: null } : { ok: false, status: 500, data: null, error: 'Graph error' } }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(r){ const s = ${S}; s.calls.push({ kind: 'connector', token: (r.auth && r.auth.token) || '', path: r.path, body: r.body }); s.seq++; return { ok: true, status: 200, data: { id: 'conn-' + s.seq }, headers: {} } }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- node:module ResolveHookSync shape (the repo's idiom)
  resolve(spec: string, ctx: any, next: any) {
    const stub = STUBS[spec]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (rel: string): Promise<any | null> => { const p = join(ROOT, rel); if (!existsSync(p)) return null; try { return await import(pathToFileURL(p).href) } catch (e) { console.log(`  (import of ${rel} failed: ${(e as Error).message.slice(0, 200)})`); return null } }

// ── the world ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const B = randomUUID(), X = randomUUID(), T = randomUUID(), CAMP = randomUUID()
const U = { admin: randomUUID(), co: randomUUID(), tl: randomUUID(), a1: randomUUID(), a2: randomUUID(), a3: randomUUID(), a4: randomUUID(), x1: randomUUID(), xadmin: randomUUID() }
const AG = { a1: randomUUID(), a2: randomUUID(), a3: randomUUID(), a4: randomUUID(), x1: randomUUID() }
const ACC = { p1: randomUUID(), p2: randomUUID(), p3: randomUUID(), p4: randomUUID(), pers2: randomUUID(), li3: randomUUID(), px: randomUUID() }
const SRC = randomUUID(), SRC_FH = randomUUID(), SRC_X = randomUUID()
const future = () => new Date(Date.now() + 30 * 86_400_000).toISOString()
const past = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const CONTENT = "Spring market update from Harbor Realty: inventory across the county is up this month and buyers have more choice. Ask us what it means for your plans."
const PAGE_SCOPE = "pages_show_list,pages_manage_posts,pages_read_engagement"
const acct = (id: string, user: string, agent: string | null, extra: Row = {}): Row => ({ id, brokerage_id: B, user_id: user, agent_id: agent, platform: "facebook", account_id: `page-${id.slice(0, 6)}`, account_name: `Page ${id.slice(0, 4)}`, scope: PAGE_SCOPE, token_expires_at: future(), is_active: true, access_token: `tok-${id}`, refresh_token: null, ...extra })
const userRow = (id: string, brokerage: string, type: string, extra: Row = {}): Row => ({ id, brokerage_id: brokerage, user_type: type, platform_role: null, team_id: null, location_id: null, status: "active", deleted_at: null, first_name: type, last_name: id.slice(0, 4), ...extra })
function world(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: B, name: "Harbor Realty", status: "active", license_number: "BRK-100", license_state: "FL", plan_tier: "brokerage" }, { id: X, name: "Other Realty", status: "active", license_number: "BRK-900", license_state: "FL", plan_tier: "brokerage" }],
    users: [
      userRow(U.admin, B, "broker"), userRow(U.co, B, "compliance_officer"), userRow(U.tl, B, "team_lead", { team_id: T }),
      userRow(U.a1, B, "agent", { team_id: T }), userRow(U.a2, B, "agent"), userRow(U.a3, B, "agent"), userRow(U.a4, B, "agent"),
      userRow(U.x1, X, "agent"), userRow(U.xadmin, X, "broker"),
    ],
    agents: [
      { id: AG.a1, brokerage_id: B, user_id: U.a1, license_number: "LIC-A1", license_state: "FL" }, { id: AG.a2, brokerage_id: B, user_id: U.a2, license_number: "LIC-A2", license_state: "FL" },
      { id: AG.a3, brokerage_id: B, user_id: U.a3, license_number: "LIC-A3", license_state: "FL" }, { id: AG.a4, brokerage_id: B, user_id: U.a4, license_number: "LIC-A4", license_state: "FL" },
      { id: AG.x1, brokerage_id: X, user_id: U.x1, license_number: "LIC-X1", license_state: "FL" },
    ],
    teams: [{ id: T, brokerage_id: B, name: "Coastal", team_lead_id: U.tl, deleted_at: null }],
    locations: [],
    user_role_assignments: [],
    social_media_accounts: [
      acct(ACC.p1, U.a1, AG.a1), acct(ACC.p2, U.a2, AG.a2), acct(ACC.p3, U.a3, AG.a3), acct(ACC.p4, U.a4, AG.a4),
      // A2's PERSONAL Facebook profile — the tenant connect's placeholder account id (= the user's own id), no Page permission.
      acct(ACC.pers2, U.a2, AG.a2, { account_id: U.a2, scope: null, account_name: "A2 personal profile" }),
      acct(ACC.li3, U.a3, AG.a3, { platform: "linkedin", account_id: "li-a3", scope: "w_member_social r_liteprofile", token_expires_at: past(60) }),
      { ...acct(ACC.px, U.x1, AG.x1), brokerage_id: X },
    ],
    social_posts: [
      { id: SRC, brokerage_id: B, user_id: U.admin, agent_id: null, platform: "facebook", content: CONTENT, media_urls: [], hashtags: [], approval_status: "approved", approved_by: U.admin, approved_at: past(30), status: "published", marketing_campaign_id: CAMP, post_type: "market_update", post_brief: null, created_at: past(40) },
      { id: SRC_FH, brokerage_id: B, user_id: U.admin, agent_id: null, platform: "facebook", content: "Harbor Realty: this quiet street is perfect for young families.", media_urls: [], hashtags: [], approval_status: "approved", approved_by: U.admin, approved_at: past(30), status: "published", marketing_campaign_id: CAMP, post_type: "custom", post_brief: null, created_at: past(40) },
      { id: SRC_X, brokerage_id: X, user_id: U.xadmin, agent_id: null, platform: "facebook", content: "Other Realty open house this weekend.", media_urls: [], hashtags: [], approval_status: "approved", approved_by: U.xadmin, approved_at: past(30), status: "published", marketing_campaign_id: null, post_type: "custom", post_brief: null, created_at: past(40) },
    ],
    // Tenant X has coordinated posting ON with its own destination opted in — nothing of it may ever reach tenant B, or B reach it.
    brokerage_settings: [{ id: randomUUID(), brokerage_id: X, settings: { coordinated_posting: { enabled: true, office_ids: [], team_ids: [], destinations: { [ACC.px]: { account_ref: `facebook:page-${ACC.px.slice(0, 6)}`, owner_user_id: U.x1, granted_by: U.x1, granted_at: past(100), authority: "owner_opt_in", accept_reach: ["agents", "team", "office", "tenant"], auto_approve: true } } } }, updated_at: past(100) }],
    agent_action_ledger: [], social_publish_log: [], social_engagement_tracking: [], tenant_policy_versions: [], lifecycle_events: [],
    ...extra,
  }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]], brokerage_settings: [["brokerage_id"]] } })
}
const reset = (svc: MemClient) => { G.__W157C.svc = svc; G.__W157C.calls = []; G.__W157C.mode = "ok"; G.__W157C.timeoutToken = null; G.__W157C.feed = null; G.__W157C.catalog = []; G.__W157C.brand = 0 }
const as = (user: string | null) => { G.__W157C.user = user }
const posts = () => G.__W157C.calls.filter((c: ProviderCall) => c.kind === "graphPost" || c.kind === "connector") as ProviderCall[]
const postsTo = (acc: string) => posts().filter((c) => c.token === `tok-${acc}`).length
const children = (svc: MemClient) => svc.tables.social_posts.filter((p) => p.post_brief && p.post_brief.source === "coordinated_posting")

async function main() {
  const actions = await load("app/actions/coordinated-posting.ts")
  const lib = await load("lib/social/coordinated-posting.ts")
  const cron = await load("app/api/cron/publish-social-posts/route.ts")
  const tick = async () => { as(null); return cron!.GET(new Request("http://x/api/cron/publish-social-posts")) }
  if (!cron) { check("the publish cron loads", false, "app/api/cron/publish-social-posts/route.ts did not import"); return }
  const present = !!actions && !!lib
  if (!present) console.log("  (the coordinated-posting door is ABSENT in this tree — every check that drives it fails as absent-at-base)")

  // ═══ W157-04 ═══
  section("W157-04 · OFF by default; OFF (or an unsigned destination) sends nothing to other seats; ON + chosen authorized Pages")
  {
    // NEGATIVE (red at base): the cron's "platform = all" post by agent A1 — every OTHER agent's account in the tenant.
    const svc = world({ social_posts: [{ id: randomUUID(), brokerage_id: B, user_id: U.a1, agent_id: AG.a1, platform: "all", content: "A1's own note from Harbor Realty.", media_urls: [], hashtags: [], approval_status: "approved", approved_by: U.a1, status: "scheduled", scheduled_for: past(5), post_brief: null }] })
    reset(svc); await tick()
    const others = posts().filter((c) => c.token !== `tok-${ACC.p1}`).length
    check(`W157-04 NEGATIVE — a 'post to every platform' by agent A1 reaches NO other agent's account (other-agent provider calls: ${others})`, others === 0, posts().map((c) => c.token))
    check("W157-04 POSITIVE CONTROL — the same post DOES reach A1's own connected Page (the seam sees a call)", postsTo(ACC.p1) === 1, posts().map((c) => c.token))
  }
  if (!present) { check("W157-04/05/06 — the coordinated-posting door exists (lib/social/coordinated-posting.ts + app/actions/coordinated-posting.ts)", false, "absent at base"); return }

  const svc = world()
  reset(svc)
  // OFF BY DEFAULT: an admin's launch is refused, nothing staged, nothing sent.
  as(U.admin)
  const off = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  check("W157-04 NEGATIVE — OFF by default: an administrator's launch is refused in plain words, 0 rows staged", !off.ok && /turned off/i.test(off.error) && children(svc).length === 0, off)
  const offPrev = await actions.previewCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  check("W157-04 — OFF: preview also refuses (no destinations listed while the switch is off)", !offPrev.ok, offPrev)

  // THE SWITCH — administrators only.
  as(U.a1); const sw1 = await actions.setCoordinatedPostingSwitch({ enabled: true })
  as(U.co); const sw2 = await actions.setCoordinatedPostingSwitch({ enabled: true })
  as(U.tl); const sw3 = await actions.setCoordinatedPostingSwitch({ enabled: true })
  check("W157-04 NEGATIVE — an agent, a compliance officer and a team lead cannot turn coordinated posting on", !sw1.ok && !sw2.ok && !sw3.ok, [sw1, sw2, sw3])
  as(U.admin); const sw = await actions.setCoordinatedPostingSwitch({ enabled: true })
  const bset = svc.tables.brokerage_settings.find((r) => r.brokerage_id === B)
  check("W157-04 POSITIVE — the administrator turns it on; the value lands under the ONE policy key and is VERSIONED", sw.ok && bset?.settings?.coordinated_posting?.enabled === true && svc.tables.tenant_policy_versions.some((v) => v.brokerage_id === B && v.policy_key === "coordinated_posting"), { sw, versions: svc.tables.tenant_policy_versions.length })

  // ON but NOBODY opted in → zero destinations publishable.
  const none = await actions.previewCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  check("W157-04 NEGATIVE — ON alone grants nothing: with no owner opt-in every Page is 'Won't post' (reach ≠ authority)", none.ok && none.destinations.filter((d: any) => d.route === "publish").length === 0 && none.destinations.some((d: any) => /not opted this account in/.test(d.why)), none)

  // PER-DESTINATION OPT-IN — only the connection's owner.
  as(U.admin); const usurp = await actions.setMyDestinationOptIn({ accountId: ACC.p4, optIn: true, autoApprove: true })
  check("W157-04 NEGATIVE — an administrator cannot opt in an agent's own connected Page for them (never usurped)", !usurp.ok && /Only the person who connected/.test(usurp.error), usurp)
  as(U.a2); const persIn = await actions.setMyDestinationOptIn({ accountId: ACC.pers2, optIn: true, autoApprove: true })
  check("W157-05 NEGATIVE — a personal Facebook profile cannot be opted in for automatic posting (truthful reason)", !persIn.ok && /personal/i.test(persIn.error), persIn)
  for (const [u, a] of [[U.a1, ACC.p1], [U.a2, ACC.p2], [U.a3, ACC.p3]] as const) { as(u); const r = await actions.setMyDestinationOptIn({ accountId: a, optIn: true, autoApprove: true }); if (!r.ok) console.log(`    opt-in ${a} refused: ${r.error}`) }
  as(U.a3); const expired = await actions.setMyDestinationOptIn({ accountId: ACC.li3, optIn: true })
  check("W157-05 NEGATIVE — an expired connection cannot be opted in; the reason says reconnect", !expired.ok && /expired/i.test(expired.error), expired)

  // MY accounts view — the owner sees only their own.
  as(U.a2); const st = await actions.getCoordinatedPostingState()
  const mine = st.ok ? st.myAccounts.map((a: any) => a.id).sort() : []
  check("W157-05 — an agent's view lists ONLY their own connections (no other agent's account, no token, no tenant post list)", st.ok && JSON.stringify(mine) === JSON.stringify([ACC.p2, ACC.pers2].sort()) && !JSON.stringify(st).includes("tok-") && st.approvedPosts.length === 0, mine)
  as(U.admin); const ast = await actions.getCoordinatedPostingState()
  check("POSITIVE CONTROL — the administrator's view does list the tenant's approved original posts and teams (and never tenant X's)", ast.ok && ast.approvedPosts.some((p: any) => p.id === SRC) && !ast.approvedPosts.some((p: any) => p.id === SRC_X) && ast.teams.some((t: any) => t.id === T), ast.ok ? ast.approvedPosts.length : ast)

  // PREVIEW — the REAL destinations.
  as(U.admin)
  const before = svc.tables.social_posts.length
  const prev = await actions.previewCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  const route = (acc: string) => prev.ok ? prev.destinations.find((d: any) => d.accountId === acc)?.route : "n/a"
  check("W157-04 POSITIVE — preview shows the three opted-in Pages as 'will post' and writes nothing", prev.ok && route(ACC.p1) === "publish" && route(ACC.p2) === "publish" && route(ACC.p3) === "publish" && svc.tables.social_posts.length === before, prev.ok ? prev.destinations.map((d: any) => [d.accountId.slice(0, 4), d.route]) : prev)
  check("W157-04 NEGATIVE — the fourth Page (A4, never granted) is 'won't post' with the owner's-opt-in reason", route(ACC.p4) === "refused")
  check("W157-05 — A2's personal profile is a MANUAL SHARE carrying the export text (an export, not a post)", prev.ok && prev.destinations.some((d: any) => d.accountId === ACC.pers2 && d.route === "manual_share" && d.export?.text === CONTENT && /personal/i.test(d.why)))
  check("W157-04 NEGATIVE — CROSS-TENANT: tenant X's opted-in Page is never listed for tenant B", prev.ok && !prev.destinations.some((d: any) => d.accountId === ACC.px))

  // LAUNCH — one staged post per opted-in Page; the publish cron sends them.
  const launched = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  check("W157-04 — launch stages exactly three destination posts (one per opted-in Page), owner seat + campaign on each", launched.ok && launched.staged === 3 && children(svc).length === 3 && children(svc).every((c) => c.marketing_campaign_id === CAMP && c.user_id !== U.admin), launched.ok ? launched.staged : launched)
  const again = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
  check("W157-05 DEDUP — a second launch of the same post stages nothing (each destination 'already sent')", again.ok && again.staged === 0 && children(svc).length === 3 && again.destinations.filter((d: any) => d.route === "duplicate").length === 3, again.ok ? again.destinations.map((d: any) => d.route) : again)
  await tick()
  check(`W157-04 POSITIVE — the cron publishes to the three Pages, once each (provider calls: ${posts().length})`, postsTo(ACC.p1) === 1 && postsTo(ACC.p2) === 1 && postsTo(ACC.p3) === 1 && posts().length === 3, posts().map((c) => c.token))
  check("W157-04 NEGATIVE — the fourth (ungranted) Page, the personal profile and tenant X's Page got ZERO sends", postsTo(ACC.p4) === 0 && postsTo(ACC.pers2) === 0 && postsTo(ACC.px) === 0)
  const receipts = svc.tables.social_publish_log.filter((l) => l.publish_status === "published")
  const ledger = svc.tables.agent_action_ledger.filter((l) => l.action === "marketing.social.publish" && l.status === "executed")
  check("W157-05 RECEIPTS — three separately tracked receipts: provider id, account, campaign on the publish log; one executed ledger row per destination+version key", receipts.length === 3 && new Set(receipts.map((r) => r.account_id)).size === 3 && receipts.every((r) => r.campaign_id === CAMP && /^fbpost-/.test(String(r.external_post_id))) && ledger.length === 3 && new Set(ledger.map((l) => l.idempotency_key)).size === 3 && ledger.every((l) => String(l.idempotency_key).startsWith(`social.fanout:${B}:`)), { receipts: receipts.length, ledger: ledger.map((l) => l.idempotency_key) })
  const owners = ledger.map((l) => l.detail?.coordinated?.account_owner_user_id).sort()
  check("W157-05 VOICE / IDENTITY — each receipt names its own account owner, and each Page's post carries THAT agent's own licence disclosure (not the creator's)",
    JSON.stringify(owners) === JSON.stringify([U.a1, U.a2, U.a3].sort()) && [["LIC-A1", ACC.p1], ["LIC-A2", ACC.p2], ["LIC-A3", ACC.p3]].every(([lic, acc]) => posts().some((c) => c.token === `tok-${acc}` && String(c.body?.message ?? "").includes(lic as string) && !String(c.body?.message ?? "").includes(lic === "LIC-A1" ? "LIC-A2" : "LIC-A1"))), owners)
  check("W157-05 — the content catalog door recorded each version that went out (3), and the brand/fair-housing egress check ran for each", G.__W157C.catalog.length === 3 && G.__W157C.brand >= 3, { catalog: G.__W157C.catalog.length, brand: G.__W157C.brand })
  check("W157-05 — the launch decision is ledgered (who launched, reach, policy key) as a decision row, never as a send", svc.tables.agent_action_ledger.some((l) => l.action === "marketing.decision.send_touch" && l.actor_user_id === U.admin && /coordinated/.test(String(l.reason_detail))))

  // PROVIDER REPLAY — a second row for the same destination + version replays, never posts twice.
  const dupRow = { ...children(svc).find((c) => c.social_account_id === ACC.p1)!, id: randomUUID(), status: "scheduled", scheduled_for: past(1), external_post_id: null, published_at: null }
  svc.tables.social_posts.push(dupRow)
  G.__W157C.calls = []; G.__W157C.catalog = []; await tick()
  check("W157-04/06 REPLAY — a duplicate destination row for the same Page and version makes 0 provider calls (the ledger replays the first id)", posts().length === 0 && svc.tables.social_posts.find((p) => p.id === dupRow.id)?.external_post_id === receipts.find((r) => r.account_id === ACC.p1)?.external_post_id, posts().length)
  check("W157-04/06 REPLAY — and it records no second receipt for that Page and version (published log rows for the Page: 1)", svc.tables.social_publish_log.filter((l) => l.account_id === ACC.p1 && l.publish_status === "published").length === 1 && G.__W157C.catalog.length === 0)
}

async function sendTimeChecks() {
  const actions = await load("app/actions/coordinated-posting.ts")
  const lib = await load("lib/social/coordinated-posting.ts")
  const cron = await load("app/api/cron/publish-social-posts/route.ts")
  if (!actions || !lib || !cron) return
  // agent_action_ledger.attempts is `integer NOT NULL DEFAULT 1` (m687); the in-memory table has no column defaults, so the
  // default is modelled here before each tick (the ledger's guarded re-claim reads it).
  const tick = async () => { as(null); for (const r of (G.__W157C.svc as MemClient).tables.agent_action_ledger ?? []) if (r.attempts == null) r.attempts = 1; return cron.GET(new Request("http://x/api/cron/publish-social-posts")) }
  const setup = async (opts: { autoApprove?: boolean } = {}) => {
    const svc = world(); reset(svc)
    as(U.admin); await actions.setCoordinatedPostingSwitch({ enabled: true })
    for (const [u, a] of [[U.a1, ACC.p1], [U.a2, ACC.p2], [U.a3, ACC.p3]] as const) { as(u); await actions.setMyDestinationOptIn({ accountId: a, optIn: true, autoApprove: opts.autoApprove !== false }) }
    as(U.admin); const l = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
    return { svc, l }
  }

  section("W157-04 · OFF is enforced at the SERVER-SIDE SEND, not only at launch")
  {
    const { svc, l } = await setup()
    as(U.admin); await actions.setCoordinatedPostingSwitch({ enabled: false })
    await tick()
    check(`W157-04 NEGATIVE — staged while ON, switched OFF before the tick: 0 provider calls (${posts().length}), every copy cancelled with the reason`, l.ok && l.staged === 3 && posts().length === 0 && children(svc).every((c) => c.status === "cancelled" && /turned off/i.test(String(c.error_message))), children(svc).map((c) => [c.status, c.error_message]))
  }
  {
    const { svc } = await setup()
    as(U.a2); await actions.setMyDestinationOptIn({ accountId: ACC.p2, optIn: false })
    await tick()
    check("W157-04 NEGATIVE — an owner who opts OUT after launch: their Page gets 0 sends; the two still opted in post (positive control)", postsTo(ACC.p2) === 0 && postsTo(ACC.p1) === 1 && postsTo(ACC.p3) === 1 && /opted this account in/.test(String(children(svc).find((c) => c.social_account_id === ACC.p2)?.error_message)), posts().map((c) => c.token))
  }
  {
    const { svc } = await setup()
    const s = svc.tables.social_posts.find((p) => p.id === SRC)!
    s.content = `${CONTENT} (edited)`; s.approval_status = "rejected"
    await tick()
    check("W157-05 NEGATIVE — REJECTED EDIT REVOKES THE OLD AUTHORIZATION: the source was edited and the edit rejected → 0 sends, copies cancelled", posts().length === 0 && children(svc).every((c) => c.status === "cancelled" && /approval/i.test(String(c.error_message))), children(svc).map((c) => c.error_message))
  }
  {
    const { svc } = await setup()
    const c1 = children(svc).find((c) => c.social_account_id === ACC.p1)!
    c1.content = `${CONTENT} Call me today!`
    await tick()
    check("W157-05 NEGATIVE — a copy edited after approval does not post on the old approval (0 calls to that Page; others post)", postsTo(ACC.p1) === 0 && postsTo(ACC.p2) === 1 && /edited after approval/.test(String(c1.error_message)), c1.error_message)
  }
  {
    const { svc } = await setup()
    svc.tables.users.find((u) => u.id === U.a3)!.status = "inactive"
    svc.tables.social_media_accounts.find((a) => a.id === ACC.p1)!.token_expires_at = past(5)
    await tick()
    check("W157-05 NEGATIVE — SEAT RECHECK: A3's seat went inactive → 0 sends to A3's Page; EXPIRED TOKEN on A1's Page → 0 sends, 'reconnect' reason", postsTo(ACC.p3) === 0 && postsTo(ACC.p1) === 0 && postsTo(ACC.p2) === 1 && /expired/i.test(String(children(svc).find((c) => c.social_account_id === ACC.p1)?.error_message)), children(svc).map((c) => [c.status, c.error_message]))
  }
  {
    const { svc } = await setup()
    svc.tables.brokerages.find((b) => b.id === B)!.status = "suspended"
    await tick()
    check("W157-05 NEGATIVE — the workspace's plan is not active (suspended) → 0 sends, held with a plain reason", posts().length === 0 && children(svc).every((c) => c.status === "scheduled" && /plan is not active/.test(String(c.error_message))), children(svc).map((c) => c.error_message))
  }
  {
    // A forged destination row in tenant B naming tenant X's account, and one naming A2's personal profile.
    const svc = world(); reset(svc)
    as(U.admin); await actions.setCoordinatedPostingSwitch({ enabled: true })
    const forged = (acc: string, user: string) => ({ id: randomUUID(), brokerage_id: B, user_id: user, agent_id: null, social_account_id: acc, platform: "facebook", content: CONTENT, media_urls: [], hashtags: [], approval_status: "approved", approved_by: U.admin, status: "scheduled", scheduled_for: past(1), marketing_campaign_id: CAMP, post_brief: { source: "coordinated_posting", coordinated_source_post_id: SRC, coordinated_digest: lib.coordinatedContentDigest({ content: CONTENT, media_urls: [], hashtags: [] }), coordinated_reach: "tenant", coordinated_by: U.admin } })
    svc.tables.social_posts.push(forged(ACC.px, U.x1), forged(ACC.pers2, U.a2))
    await tick()
    check("W157-05 NEGATIVE — CROSS-TENANT at send: a destination row in tenant B naming tenant X's Page makes 0 provider calls", postsTo(ACC.px) === 0, posts().map((c) => c.token))
    check("W157-05 NEGATIVE — PERSONAL PROFILE at send: a row naming a personal Facebook profile is never auto-posted (0 calls, manual-share reason)", postsTo(ACC.pers2) === 0 && /personal/i.test(String(svc.tables.social_posts.find((p) => p.social_account_id === ACC.pers2)?.error_message)))
  }

  section("W157-05 · who may launch, what reach, and the fair-housing gate")
  {
    const svc = world(); reset(svc)
    as(U.admin); await actions.setCoordinatedPostingSwitch({ enabled: true })
    for (const [u, a] of [[U.a1, ACC.p1], [U.a2, ACC.p2]] as const) { as(u); await actions.setMyDestinationOptIn({ accountId: a, optIn: true, autoApprove: true }) }
    as(U.a1); const ag = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
    as(U.co); const co = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
    as(U.tl); const tlWide = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
    check("W157-05 NEGATIVE — an agent, a compliance officer, and a team lead reaching beyond their team are refused; 0 rows", !ag.ok && !co.ok && !tlWide.ok && children(svc).length === 0, [ag, co, tlWide].map((r: any) => r.error))
    as(U.tl); const tlTeam = await actions.previewCoordinatedPost({ sourcePostId: SRC, reach: { kind: "team", teamId: T } })
    check("W157-05 POSITIVE CONTROL — the team's lead previews their OWN team: only A1 (the team member) is listed", tlTeam.ok && tlTeam.destinations.length > 0 && tlTeam.destinations.every((d: any) => d.ownerUserId === U.a1), tlTeam.ok ? tlTeam.destinations.map((d: any) => d.ownerUserId === U.a1) : tlTeam)
    as(U.admin); const fh = await actions.launchCoordinatedPost({ sourcePostId: SRC_FH, reach: { kind: "tenant" } })
    check("W157-05 NEGATIVE — FAIR HOUSING: an item the existing gate blocks ('perfect for young families') is held before anything is staged", !fh.ok && /compliance/i.test(fh.error) && children(svc).length === 0, fh)
    const cross = await actions.launchCoordinatedPost({ sourcePostId: SRC_X, reach: { kind: "tenant" }, brokerageId: X } as any)
    check("W157-05 NEGATIVE — CROSS-TENANT source: tenant X's post cannot be coordinated by tenant B's admin (a body brokerageId is ignored)", !cross.ok && /not in your workspace/.test(cross.error) && children(svc).length === 0, cross)
    const agents = await actions.launchCoordinatedPost({ sourcePostId: SRC, reach: { kind: "agents", agentUserIds: [U.a1, U.x1] } })
    check("W157-05 NEGATIVE — CROSS-TENANT recipient: a chosen agent of tenant X is left out (said), only A1's Page is staged", agents.ok && agents.staged === 1 && children(svc).every((c) => c.social_account_id === ACC.p1) && agents.notes.some((n: string) => /not an active agent/.test(n)), agents)
    const fhOk = await actions.previewCoordinatedPost({ sourcePostId: SRC, reach: { kind: "tenant" } })
    check("W157-05 POSITIVE CONTROL — the clean item passes the same gate", fhOk.ok)
  }
  {
    // Not pre-approved by the owner → the copy waits for the owner's own approval; the cron never posts a pending copy.
    const { svc } = await setup({ autoApprove: false })
    await tick()
    check("W157-05 — an owner who did not pre-approve gets the copy PENDING their approval; 0 sends until they approve", posts().length === 0 && children(svc).length === 3 && children(svc).every((c) => c.approval_status === "pending"))
    const c2 = children(svc).find((c) => c.social_account_id === ACC.p2)!
    c2.approval_status = "approved"; c2.approved_by = U.a2
    await tick()
    check("W157-05 POSITIVE CONTROL — once A2 approves their own copy, exactly that one posts", postsTo(ACC.p2) === 1 && posts().length === 1)
  }

  section("W157-06 · a timed-out publish is reconciled once — never blindly re-posted")
  {
    const { svc } = await setup()
    G.__W157C.mode = "timeout"; G.__W157C.timeoutToken = `tok-${ACC.p1}`
    await tick()
    const c1 = children(svc).find((c) => c.social_account_id === ACC.p1)!
    const row = () => svc.tables.agent_action_ledger.find((l) => l.action === "marketing.social.publish" && l.subject_id === c1.id)
    check("W157-06 — the timeout after dispatch is OUTCOME UNKNOWN: ledger 'unknown', the copy 'publishing' (not failed, not published)", row()?.status === "unknown" && c1.status === "publishing" && /Outcome unknown/.test(String(c1.error_message)), { ledger: row()?.status, post: c1.status })
    const first = postsTo(ACC.p1)
    // BLIND RETRY: somebody puts the copy back to scheduled.
    G.__W157C.mode = "ok"; c1.status = "scheduled"; G.__W157C.calls = []
    G.__W157C.feed = { ok: false, data: null } // the reconciler cannot reach the provider this tick → held
    await tick()
    check(`W157-06 NEGATIVE — a blind retry of the unknown publish makes 0 new posts (first attempt: ${first} call; retry: ${postsTo(ACC.p1)})`, first === 1 && postsTo(ACC.p1) === 0 && row()?.status === "unknown", posts().map((c) => c.token))
    check("W157-06 — an unreachable provider leaves it unknown and visibly HELD for a person (never re-posted on a guess)", /Held for a person|Outcome unknown/.test(String(c1.error_message)) && row()?.status === "unknown", c1.error_message)
    // RECONCILE: the provider shows the post IS live.
    G.__W157C.calls = []
    G.__W157C.feed = { ok: true, data: { data: [{ id: "fb-live-777", message: `${CONTENT}\n\nHarbor Realty · Lic# LIC-A1 (FL) · Equal Housing Opportunity` }] } }
    const rc = await lib.reconcileCoordinatedUnknownPublishes(svc, {})
    check("W157-06 POSITIVE — reconciled ONCE against the provider: ledger executed with the provider's id, the copy published, one receipt — 0 new posts", rc.found === 1 && row()?.status === "executed" && row()?.provider_ref === "fb-live-777" && c1.status === "published" && c1.external_post_id === "fb-live-777" && svc.tables.social_publish_log.filter((l) => l.social_post_id === c1.id && l.publish_status === "published").length === 1 && postsTo(ACC.p1) === 0, { rc, ledger: row()?.status })
    c1.status = "scheduled"; G.__W157C.calls = []
    await tick()
    check("W157-06 NEGATIVE — after reconciliation a further retry REPLAYS the reconciled id (0 provider posts) and records NO second receipt", postsTo(ACC.p1) === 0 && c1.external_post_id === "fb-live-777" && svc.tables.social_publish_log.filter((l) => l.account_id === ACC.p1 && l.publish_status === "published").length === 1, svc.tables.social_publish_log.filter((l) => l.account_id === ACC.p1).map((l) => l.publish_status))
  }
  {
    const { svc } = await setup()
    G.__W157C.mode = "timeout"; G.__W157C.timeoutToken = `tok-${ACC.p1}`; await tick()
    const c1 = children(svc).find((c) => c.social_account_id === ACC.p1)!
    G.__W157C.mode = "ok"; G.__W157C.calls = []
    G.__W157C.feed = { ok: true, data: { data: [{ id: "someone-else", message: "An unrelated post." }] } } // complete page, no match
    await tick() // the cron's reconciler runs first: absent → released for ONE retry under the SAME key
    const afterFirst = postsTo(ACC.p1)
    await tick()
    const led = svc.tables.agent_action_ledger.filter((l) => l.action === "marketing.social.publish" && l.subject_id === c1.id)
    check(`W157-06 POSITIVE — provider proves ABSENT → exactly ONE retry under the same key (posts: ${afterFirst} then ${postsTo(ACC.p1)} total), ledger executed, attempts 2`, afterFirst === 1 && postsTo(ACC.p1) === 1 && led.length === 1 && led[0].status === "executed" && led[0].attempts === 2 && c1.status === "published", { afterFirst, total: postsTo(ACC.p1), led: led.map((l) => [l.status, l.attempts]) })
  }
  {
    // POSITIVE CONTROL for the matcher: a provider page that continues cannot prove absence.
    const m = lib.matchProviderPosts([{ id: "x", message: "other" }], CONTENT, true)
    const f = lib.matchProviderPosts([{ id: "y", message: `${CONTENT}\n\nfooter` }], CONTENT, false)
    check("W157-06 — matcher: a continuing provider page is INDETERMINATE (never 'absent'); the post's own opening text is FOUND", m.kind === "indeterminate" && f.kind === "found")
  }

  section("Source (stripped) — the cron re-authorizes coordinated rows before the provider, and 'all' is the author's own")
  {
    const src = stripComments(raw("app/api/cron/publish-social-posts/route.ts"))
    const gate = src.indexOf("coordinatedEgressVerdict(supabase, post")
    const firstPublish = src.indexOf("publishToSocialPlatform(")
    check("the send-time check precedes every provider publish in the cron", gate > 0 && firstPublish > gate)
    check("the 'all' fan-out reads only the author's own accounts (user_id pinned) and the tenant", /\.eq\("brokerage_id", post\.brokerage_id\)\s*\.eq\("user_id", post\.user_id\)/.test(src))
    check("POSITIVE CONTROL — the finder sees the base shape (brokerage-only 'all' read) in a fixture", !/\.eq\("user_id", post\.user_id\)/.test('.from("social_media_accounts").select("platform, access_token, account_id").eq("brokerage_id", post.brokerage_id).eq("is_active", true)'))
    const scope = lib.PUBLISH_SCOPE_BY_PLATFORM as Record<string, string>
    const oauth = await load("lib/social/oauth-config.ts")
    const all = Object.values(oauth?.SOCIAL_OAUTH_CONFIGS ?? {}).flatMap((c: any) => c.scopes)
    check("every publishing permission the classifier requires is one this repo's connect flow actually requests", Object.values(scope).every((s) => all.includes(s)), Object.values(scope).filter((s) => !all.includes(s)))
    const tp = await load("lib/kernel/tenant-policy.ts")
    check("the setting is a registered, versioned tenant policy key", tp?.TENANT_POLICY_SETTINGS_KEYS?.coordinated_posting?.store === "brokerage_settings.settings")
  }
}

main()
  .then(() => sendTimeChecks())
  .catch((e) => { failed++; fails.push(`threw: ${(e as Error).stack ?? e}`); console.log(`  ✗ threw: ${(e as Error).stack ?? e}`) })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`)
    if (failed) { for (const f of fails) console.log(`  - ${f}`) }
    console.log(failed ? "WAVE157_C_FAIL" : "WAVE157_C_PASS")
    console.log(`BLIND SPOTS:
  · Providers are COUNTED STUBS (SIMULATED): Graph (graphPost/graphGet) and the connector gateway. Nothing here proves Meta accepts the call.
  · The tenant connect flow stores a PLACEHOLDER account id (the user's own id) and never picks a Page; such a Facebook connection is
    classified as a personal profile (manual share). A real tenant Page needs a Page picker + Page token that this lane did not build.
  · Reconcile-before-retry queries the provider only for Facebook Pages (feed read); every other platform stays 'unknown' and is held
    for a person. LinkedIn/Google/TikTok/YouTube/Pinterest/X status queries are not wired.
  · Per-sender variant copy is the sender's own identity (seat, account, licence disclosure) and their own approval of their copy;
    no model rewrites the approved text per agent (that would be new unapproved content).
  · An owner editing their OWN copy needs a re-launch: the send-time check refuses any copy whose text differs from the approved version.
  · Social posts reach public feeds — there is no per-recipient suppression list to apply; fair housing / brand gates are what apply.`)
    process.exit(failed ? 1 : 0)
  })
