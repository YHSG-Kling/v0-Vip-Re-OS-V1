#!/usr/bin/env tsx
/**
 * scripts/wave159-k2-guard.ts — WAVE 159, LANE 159K2: THE CONTENT & CHANNEL COMMAND CENTER, as one surface.
 * Run: tsx --conditions=react-server scripts/wave159-k2-guard.ts      (W159K2_ROOT=<tree> judges another checkout — the base)
 *
 * WHAT IT HOLDS (each absence claim carries a POSITIVE CONTROL — CLAUDE.md §2):
 *   §1 STATES MAP FROM REAL RECEIPTS. The REAL reader (lib/marketing/content-catalog.ts readContentCatalog) over an in-memory
 *      tenant: a provider delivery count → Delivered; a send with no delivery receipt → "sent", never delivered; a social post
 *      marked published with no platform id → unknown, never delivered; a failed publish followed by a later dated success →
 *      Recovered, and NOT when the failure came after the success or carries no date; queued with a future time → Scheduled,
 *      overdue → In progress; failed → Failed. Then the RULE over every row read: no queued / accepted / ready / draft /
 *      awaiting-approval / not-set-up / unknown status ever reaches the delivered or recovered stage.
 *   §2 MEDIA. A finished render PLAYS through the document door (never the stored docref); an unfinished one says "Not rendered
 *      yet" with no link; a failed one has nothing to play; a mail proof PDF OPENS through the door.
 *   §3 NO CROSS-TENANT ARTIFACT. Tenant A's rows never carry tenant B's keys, media or ids (control: B sees its own); a
 *      platform-scope asset (no tenant id) never reaches a tenant seat, the brokerage owner included (control: a tenant asset does).
 *   §4 PLAIN ENGLISH FROM THE READER. Every label a person reads off a row (stage, evidence, artifact, channels, purpose, next
 *      step, manager, last decision, media note) carries no snake_case key and no uuid (control: the detector flags both).
 *   §5 PLATFORM CAMPAIGNS ONLY TO PLATFORM STAFF. getPlatformMarketingSummary through the REAL gate
 *      (lib/auth/platform-guard.ts requirePlatformCapability → lib/platform/platform-staff-roster.ts): a tenant owner and a
 *      support-role staffer get { visible: false } and NO platform table is read; marketing staff get the real counts
 *      (discarded drafts and tenant campaigns excluded).
 *   §6 LINK TO A CAMPAIGN (merged from the Registry tab). registerCampaignSource refuses another agent's private campaign and a
 *      platform campaign and writes nothing; it links to the seat's own campaign (control) and stays on the action ledger;
 *      listLinkableCampaigns lists only what the seat may use.
 *   §7 THE UI, from STRIPPED source: lifecycle stages and evidence rendered; artifact and channels labelled apart; a <video>
 *      that plays media.href; "Open printable PDF" on media.href; no source table / id / underscore-key rendered (control:
 *      the base specimen is caught); the platform strip renders only behind `.visible`; the Registry tab is gone from the
 *      studio with a tombstone naming its survivor, and ?tab=registry lands on the Command tab.
 * SIMULATED throughout: scripts/in-memory-supabase.ts; no network, no provider, no live database. Writes nothing to the repo.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..")
const ROOT = process.env.W159K2_ROOT || HERE
let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`.slice(0, 600)}`) }
}
const section = (t: string) => console.log(`\n[${t}]`)

// ── module seams: `@/` resolves inside ROOT; the session / clients / ledger are the in-memory fakes below ──
const G = globalThis as any
G.__W159K2 = { db: null, svcReads: [] as string[], ctx: null, authUser: null, ledger: [] as any[] }
const S = "globalThis.__W159K2"
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/server": `export async function createClient() { const s = ${S}; return { auth: { getUser: async () => ({ data: { user: s.authUser }, error: null }) }, from: (t) => s.db.from(t) } }`,
  "@/lib/supabase/service": `export function createServiceClient() { const s = ${S}; return { from: (t) => { s.svcReads.push(t); return s.db.from(t) } } }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext() { return ${S}.ctx }`,
  "@/lib/kernel/action-ledger": `export async function ledgerSessionAction(meta, fn) { ${S}.ledger.push(meta); return fn() }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})
const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const code = (p: string) => stripComments(raw(p))

// ── FIXTURES (all fake) ──
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const EM_DELIV = U(1), EM_ACC = U(2), EM_SCHED = U(3), EM_LATE = U(4), SP_REC = U(5), SP_PUB = U(6), SP_NOPROOF = U(7), SP_FAIL_LATER = U(8), SP_UNDATED = U(9)
const DM_MAILED = U(10), V_PLAY = U(11), V_RENDER = U(12), V_FAIL = U(13), V_B = U(14), SP_B = U(15), MA_PLAT = U(16), MA_A = U(17)
const C_MINE = U(20), C_BROKERAGE = U(21), C_OTHER = U(22), C_PLAT = U(23), C_PLAT2 = U(24), C_B = U(25), STRANGER = U(99)
const FUTURE = "2099-01-15T15:00:00.000Z", PAST = "2026-01-10T15:00:00.000Z"
const ref = (bucket: string, path: string) => `docref://${bucket}/${path}`

function tenantDb() {
  return memSupabase({
    brokerages: [{ id: "bA", plan_tier: "brokerage", website: null }, { id: "bB", plan_tier: "brokerage", website: null }],
    users: [
      { id: "uA", brokerage_id: "bA", user_type: "agent", first_name: "Avery", last_name: "Brooks", team_id: null, location_id: null, platform_role: null },
      { id: "uOther", brokerage_id: "bA", user_type: "agent", first_name: "Sam", last_name: "Rivera", team_id: null, location_id: null, platform_role: null },
      { id: "uAdmin", brokerage_id: "bA", user_type: "broker_owner", first_name: "Jordan", last_name: "Lee", team_id: null, location_id: null, platform_role: null },
      { id: "uB", brokerage_id: "bB", user_type: "agent", first_name: "Casey", last_name: "Nguyen", team_id: null, location_id: null, platform_role: null },
      { id: "uStaffMkt", brokerage_id: null, user_type: "admin", platform_role: "marketing", email: "staff-marketing@example.test" },
      { id: "uStaffSupport", brokerage_id: null, user_type: "admin", platform_role: "support", email: "staff-support@example.test" },
    ],
    agents: [
      { id: "agA", user_id: "uA", brokerage_id: "bA", team_id: null, location_id: null, is_active: true },
      { id: "agOther", user_id: "uOther", brokerage_id: "bA", team_id: null, location_id: null, is_active: true },
      { id: "agB", user_id: "uB", brokerage_id: "bB", team_id: null, location_id: null, is_active: true },
    ],
    marketing_campaigns: [
      { id: C_MINE, brokerage_id: "bA", agent_user_id: "uA", campaign_name: "Spring sellers", visibility_scope: "agent", status: "live", budget_total: 1500, budget_spent: 420, created_at: "2026-03-01T00:00:00Z" },
      { id: C_BROKERAGE, brokerage_id: "bA", agent_user_id: "uAdmin", campaign_name: "Brokerage open houses", visibility_scope: "brokerage", status: "live", budget_total: null, budget_spent: null, created_at: "2026-02-01T00:00:00Z" },
      { id: C_OTHER, brokerage_id: "bA", agent_user_id: "uOther", campaign_name: "Sam's private farm", visibility_scope: "agent", status: "draft", created_at: "2026-02-02T00:00:00Z" },
      { id: C_PLAT, brokerage_id: null, agent_user_id: null, campaign_name: "VIPAgents.ai launch", visibility_scope: "platform", status: "live", created_at: "2026-01-01T00:00:00Z" },
      { id: C_PLAT2, brokerage_id: null, agent_user_id: null, campaign_name: "VIPAgents.ai webinar", visibility_scope: "platform", status: "draft", created_at: "2026-01-02T00:00:00Z" },
      { id: C_B, brokerage_id: "bB", agent_user_id: "uB", campaign_name: "Other tenant campaign", visibility_scope: "brokerage", status: "live", created_at: "2026-01-03T00:00:00Z" },
    ],
    email_campaigns: [
      { id: EM_DELIV, brokerage_id: "bA", created_by: "uA", campaign_name: "March market letter", subject_line: "What sold near you", status: "sent", sent_at: "2026-03-02T15:00:00Z", delivered_count: 412, recipient_count: 430, open_rate: 41.2, created_at: "2026-03-01T00:00:00Z" },
      { id: EM_ACC, brokerage_id: "bA", created_by: "uA", campaign_name: "Open house reminder", subject_line: "See you Sunday", status: "sent", sent_at: "2026-03-05T15:00:00Z", delivered_count: 0, created_at: "2026-03-04T00:00:00Z" },
      { id: EM_SCHED, brokerage_id: "bA", created_by: "uA", campaign_name: "Spring buyer guide", subject_line: "Your buying plan", status: "scheduled", send_date: FUTURE, created_at: "2026-03-06T00:00:00Z" },
      { id: EM_LATE, brokerage_id: "bA", created_by: "uA", campaign_name: "Rate update", subject_line: "Rates this week", status: "sending", send_date: PAST, created_at: "2026-01-09T00:00:00Z" },
    ],
    social_posts: [
      { id: SP_REC, brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Closing costs, explained in one minute", platform: "facebook", status: "published", approval_status: "approved", external_post_id: "fb_778", published_at: "2026-03-04T10:00:00Z", created_at: "2026-03-03T00:00:00Z" },
      { id: SP_PUB, brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Three things buyers ask first", platform: "instagram", status: "published", approval_status: "approved", external_post_id: "ig_55", published_at: "2026-03-06T10:00:00Z", created_at: "2026-03-05T00:00:00Z" },
      { id: SP_NOPROOF, brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Marked published, no platform id", platform: "linkedin", status: "published", approval_status: "approved", created_at: "2026-03-05T00:00:00Z" },
      { id: SP_FAIL_LATER, brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Published, then a re-post failed", platform: "facebook", status: "published", approval_status: "approved", external_post_id: "fb_900", published_at: "2026-03-07T10:00:00Z", created_at: "2026-03-06T00:00:00Z" },
      { id: SP_UNDATED, brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Published, failure with no date", platform: "facebook", status: "published", approval_status: "approved", external_post_id: "fb_901", published_at: "2026-03-08T10:00:00Z", created_at: "2026-03-07T00:00:00Z" },
      { id: SP_B, brokerage_id: "bB", agent_id: "agB", content: "Other tenant post", platform: "facebook", status: "published", approval_status: "approved", external_post_id: "fb_b1", published_at: "2026-03-02T10:00:00Z", created_at: "2026-03-01T00:00:00Z" },
    ],
    social_publish_log: [
      { id: U(40), brokerage_id: "bA", social_post_id: SP_REC, publish_status: "failed", error_message: "token expired", created_at: "2026-03-04T09:00:00Z" },
      { id: U(41), brokerage_id: "bA", social_post_id: SP_REC, publish_status: "published", external_post_id: "fb_778", published_at: "2026-03-04T10:00:00Z", created_at: "2026-03-04T10:00:00Z" },
      { id: U(42), brokerage_id: "bA", social_post_id: SP_FAIL_LATER, publish_status: "published", external_post_id: "fb_900", published_at: "2026-03-07T10:00:00Z", created_at: "2026-03-07T10:00:00Z" },
      { id: U(43), brokerage_id: "bA", social_post_id: SP_FAIL_LATER, publish_status: "failed", error_message: "re-post refused", created_at: "2026-03-08T09:00:00Z" },
      { id: U(44), brokerage_id: "bA", social_post_id: SP_UNDATED, publish_status: "failed", error_message: "unknown" },
    ],
    direct_mail_campaigns: [
      { id: DM_MAILED, brokerage_id: "bA", created_by: "uA", agent_id: "agA", campaign_name: "Just-sold postcard", status: "mailed", mail_format: "postcard", lob_order_id: "lob_123", proof_url: ref("marketing-proofs", "bA/just-sold.pdf"), pieces_mailed: 250, created_at: "2026-03-02T00:00:00Z" },
    ],
    ai_video_projects: [
      { id: V_PLAY, brokerage_id: "bA", agent_id: "agA", title: "Closing costs explained", status: "completed", approval_status: "approved", video_url: ref("agent-videos", "bA/closing-costs.mp4"), thumbnail_url: ref("agent-videos", "bA/closing-costs.jpg"), marketing_campaign_id: C_MINE, created_at: "2026-03-03T00:00:00Z" },
      { id: V_RENDER, brokerage_id: "bA", agent_id: "agA", title: "Spring market minute", status: "generating", created_at: "2026-03-08T00:00:00Z" },
      { id: V_FAIL, brokerage_id: "bA", agent_id: "agA", title: "Anniversary reel", status: "failed", error_message: "provider render error", created_at: "2026-03-07T00:00:00Z" },
      { id: V_B, brokerage_id: "bB", agent_id: "agB", title: "Other tenant reel", status: "completed", approval_status: "approved", video_url: ref("agent-videos", "bB-secret/clip.mp4"), thumbnail_url: ref("agent-videos", "bB-secret/clip.jpg"), created_at: "2026-03-01T00:00:00Z" },
    ],
    marketing_assets: [
      { id: MA_A, brokerage_id: "bA", agent_user_id: "uA", asset_type: "image", asset_name: "Open house sign", approval_status: "pending", visibility_scope: "agent", created_at: "2026-03-02T00:00:00Z" },
      { id: MA_PLAT, brokerage_id: null, agent_user_id: null, asset_type: "video", asset_name: "VIPAgents launch reel", approval_status: "approved", visibility_scope: "platform", created_at: "2026-03-02T00:00:00Z" },
    ],
    manager_signals: [
      { id: U(50), brokerage_id: "bA", entity_id: V_PLAY, from_manager: "asset_manager", to_manager: "campaign_orchestrator", signal_type: "video_ready", status: "open", message: "The render finished and is ready to send.", created_at: "2026-03-03T12:00:00Z" },
    ],
    agent_action_ledger: [
      { id: U(51), brokerage_id: "bA", subject_id: SP_PUB, action: "marketing.social_post.publish", status: "executed", outcome: "published", actor_manager_key: "campaign_orchestrator", created_at: "2026-03-06T10:00:00Z" },
      { id: U(52), brokerage_id: "bA", subject_id: EM_DELIV, action: "marketing.email_campaign.send", status: "executed", outcome: "sent", actor_user_id: STRANGER, created_at: "2026-03-02T15:00:00Z" },
    ],
    platform_social_drafts: [
      { id: U(60), status: "draft" }, { id: U(61), status: "draft" }, { id: U(62), status: "approved" }, { id: U(63), status: "posted" }, { id: U(64), status: "discarded" },
    ],
  }, { uuidIds: true, stampCreatedAt: true })
}

const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/
const UUIDISH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const leaks = (t: string | null | undefined) => !!t && (SNAKE.test(t) || UUIDISH.test(t))

async function main() {
  console.log(`WAVE 159 · 159K2 guard — judging ${ROOT === HERE ? "this tree" : ROOT}`)
  const cat = await load("lib/marketing/content-catalog.ts")
  const db = tenantDb()
  G.__W159K2.db = db
  const viewer = (userId: string, brokerageId: string, userType: string) => cat.resolveCatalogViewer(db, { userId, brokerageId, userType })
  const A = await cat.readContentCatalog(db, await viewer("uA", "bA", "agent"), { perSourceLimit: 200 })
  const ADMIN = await cat.readContentCatalog(db, await viewer("uAdmin", "bA", "broker_owner"), { perSourceLimit: 200 })
  const B = await cat.readContentCatalog(db, await viewer("uB", "bB", "agent"), { perSourceLimit: 200 })
  const row = (read: any, table: string, id: string) => (read.rows as any[]).find((r) => r.key === `${table}:${id}`) ?? null
  const stage = (r: any) => r?.lifecycle?.stage ?? null
  console.log(`  · read: agent ${A.rows.length} rows, owner ${ADMIN.rows.length}, tenant B ${B.rows.length}; unreadable ${JSON.stringify(A.unreadable.map((u: any) => u.table))}`)

  section("§1 · STATES MAP FROM REAL RECEIPTS")
  const stages: string[] = cat.CATALOG_LIFECYCLE_STAGES ?? []
  check("the lifecycle vocabulary carries every state the brief names (draft, awaiting approval, scheduled, sent, delivered, failed, recovered)", ["draft", "awaiting_approval", "scheduled", "sent", "delivered", "failed", "recovered"].every((s) => stages.includes(s)), stages)
  const emDeliv = row(A, "email_campaigns", EM_DELIV), emAcc = row(A, "email_campaigns", EM_ACC)
  check("POSITIVE CONTROL: an email the provider counts as delivered (412) reads Delivered", stage(emDeliv) === "delivered" && emDeliv?.lifecycle?.label === "Delivered", emDeliv?.lifecycle)
  check("an email handed over with NO delivery receipt reads sent — never delivered", emDeliv && stage(emAcc) === "sent", emAcc?.lifecycle)
  const noProof = row(A, "social_posts", SP_NOPROOF)
  check("a post marked published with no platform id is unknown — not delivered", noProof?.status === "outcome_unknown" && stage(noProof) === "unknown", noProof?.lifecycle)
  const rec = row(A, "social_posts", SP_REC), pub = row(A, "social_posts", SP_PUB)
  check("a failed publish followed by a LATER dated success reads Recovered, and the evidence names the failure", stage(rec) === "recovered" && /failed/i.test(rec?.lifecycle?.evidence ?? ""), rec?.lifecycle)
  check("CONTROL: a clean publish (no failure) reads delivered as Published, not recovered", stage(pub) === "delivered" && pub?.lifecycle?.label === "Published", pub?.lifecycle)
  const later = row(A, "social_posts", SP_FAIL_LATER), undated = row(A, "social_posts", SP_UNDATED)
  check("a failure AFTER the success is not a recovery (the order is read from the receipts' dates)", stage(later) === "delivered" && /failed attempt is also on record/.test(later?.lifecycle?.evidence ?? ""), later?.lifecycle)
  check("a failure with NO date cannot prove an order — no recovery is claimed", stage(undated) === "delivered", undated?.lifecycle)
  check("queued with a future send time reads Scheduled; queued and overdue reads In progress", stage(row(A, "email_campaigns", EM_SCHED)) === "scheduled" && stage(row(A, "email_campaigns", EM_LATE)) === "in_progress",
    [row(A, "email_campaigns", EM_SCHED)?.lifecycle, row(A, "email_campaigns", EM_LATE)?.lifecycle])
  check("a failed render reads Failed", stage(row(A, "ai_video_projects", V_FAIL)) === "failed")
  const NOT_DELIVERED = new Set(["queued", "accepted", "ready", "draft", "awaiting_approval", "unconfigured", "outcome_unknown", "blocked_by_rights", "failed", "rejected", "cancelled"])
  const all = [...A.rows, ...ADMIN.rows, ...B.rows] as any[]
  const broken = all.filter((r) => NOT_DELIVERED.has(r.status) && (stage(r) === "delivered" || stage(r) === "recovered"))
  const counted = all.filter((r) => NOT_DELIVERED.has(r.status)).length
  check(`RULE over every row read: no undelivered status reaches the delivered or recovered stage (${counted} undelivered rows judged of ${all.length})`, all.length > 0 && counted > 0 && broken.length === 0, broken.map((r) => `${r.key}:${r.status}→${stage(r)}`))
  const withStage = all.filter((r) => r.lifecycle && typeof r.lifecycle.label === "string" && r.lifecycle.label.length > 0 && typeof r.lifecycle.evidence === "string")
  check("every row read carries a lifecycle stage, its words and its evidence", all.length > 0 && withStage.length === all.length, `${withStage.length}/${all.length}`)

  section("§2 · MEDIA — a video plays or says it is not rendered; a printable PDF opens")
  const play = row(A, "ai_video_projects", V_PLAY), rend = row(A, "ai_video_projects", V_RENDER), vfail = row(A, "ai_video_projects", V_FAIL), mail = row(A, "direct_mail_campaigns", DM_MAILED)
  check("a finished render PLAYS through the document door (href /api/documents/open?ref=…, the stored docref never handed out)", play?.media?.kind === "video" && play?.media?.state === "playable" && String(play?.media?.href ?? "").startsWith("/api/documents/open?ref=") && !JSON.stringify(play?.media ?? {}).includes("docref://"), play?.media)
  check("its poster is the door's link too", String(play?.media?.poster ?? "").startsWith("/api/documents/open?ref="), play?.media?.poster)
  check("an unfinished render says plainly it is not rendered yet, with no link", rend?.media?.kind === "video" && rend?.media?.state === "not_rendered" && rend?.media?.href === null && /Not rendered yet/.test(rend?.media?.note ?? ""), rend?.media)
  check("a failed render has nothing to play and says why", vfail?.media?.state === "failed" && vfail?.media?.href === null && /failed/i.test(vfail?.media?.note ?? ""), vfail?.media)
  check("a mail proof PDF OPENS through the door", mail?.media?.kind === "pdf" && mail?.media?.state === "opens" && String(mail?.media?.href ?? "").startsWith("/api/documents/open?ref="), mail?.media)
  check("the mail piece handed to the printer reads sent (the carrier hand-off is not a delivery receipt)", stage(mail) === "sent", mail?.lifecycle)

  section("§3 · NO CROSS-TENANT ARTIFACT")
  const bKeys = new Set((B.rows as any[]).map((r) => r.key))
  const aJson = JSON.stringify(A.rows) + JSON.stringify(ADMIN.rows)
  check("POSITIVE CONTROL: tenant B's own seat sees its reel, and its media link names its own object", bKeys.has(`ai_video_projects:${V_B}`) && decodeURIComponent(String(row(B, "ai_video_projects", V_B)?.media?.href ?? "")).includes("bB-secret"))
  check("tenant A's rows (agent and owner) carry no tenant-B key", [...A.rows, ...ADMIN.rows].every((r: any) => !bKeys.has(r.key)) && bKeys.size > 0)
  check("tenant A's rows carry no tenant-B media, id or object path anywhere (media href, poster, open link, thumbnail)", !aJson.includes("bB-secret") && !aJson.includes(V_B) && !aJson.includes(SP_B), aJson.includes("bB-secret") ? "bB-secret leaked" : "")
  check("every tenant-A row names tenant A", [...A.rows, ...ADMIN.rows].every((r: any) => r.tenantId === "bA"))
  check("POSITIVE CONTROL: tenant A's own marketing asset is read (the finder sees marketing_assets)", !!row(A, "marketing_assets", MA_A))
  check("a platform-scope asset (no tenant id) never reaches a tenant seat — not the agent, not the brokerage owner", !row(A, "marketing_assets", MA_PLAT) && !row(ADMIN, "marketing_assets", MA_PLAT) && !aJson.includes("VIPAgents launch reel"))
  check("a platform campaign's name never appears on a tenant row", !aJson.includes("VIPAgents.ai launch") && !aJson.includes("VIPAgents.ai webinar"))

  section("§4 · PLAIN ENGLISH FROM THE READER (no key, no id)")
  check("POSITIVE CONTROL: the detector flags a snake_case key and a uuid, and passes a sentence", leaks("awaiting_approval") && leaks(`made by ${U(3)}`) && !leaks("Sent, no delivery receipt yet"))
  const said = (r: any): string[] => [r.lifecycle?.label, r.lifecycle?.evidence, r.artifactLabel, ...(r.channelLabels ?? []), r.campaignPurposeLabel, r.nextAction?.actionLabel, r.nextAction?.managerLabel, r.lastDecision?.summary, r.media?.note]
  const leaky = [...A.rows, ...ADMIN.rows].flatMap((r: any) => said(r).filter(leaks).map((t) => `${r.key}: ${t}`))
  check("no label a person reads off a row carries a key or an id", A.rows.length > 0 && leaky.length === 0, leaky.slice(0, 6))
  const sig = row(A, "ai_video_projects", V_PLAY)
  check("the next step names its manager in words (Campaign Orchestrator) and the step in words", sig?.nextAction?.managerLabel === "Campaign Orchestrator" && sig?.nextAction?.actionLabel === "Video ready", sig?.nextAction)
  const strangerDecision = row(ADMIN, "email_campaigns", EM_DELIV)?.lastDecision ?? row(A, "email_campaigns", EM_DELIV)?.lastDecision
  check("a decision by a seat with no name on file reads 'a person in your workspace' — never its id", /a person in your workspace/.test(strangerDecision?.summary ?? "") && !UUIDISH.test(strangerDecision?.summary ?? ""), strangerDecision)
  check("the maker is named from the tenant's own seat rows", row(A, "email_campaigns", EM_DELIV)?.creatorName === "Avery Brooks" && row(A, "social_posts", SP_PUB)?.creatorName === "Avery Brooks")
  check("artifact and channels are separate words (a video is the artifact; email / social are channels)", play?.artifactLabel && !/email|social/i.test(play.artifactLabel) && (play?.channelLabels ?? []).length > 0 && (play?.channelLabels ?? []).every((c: string) => !/video/i.test(c)), [play?.artifactLabel, play?.channelLabels])

  section("§5 · PLATFORM CAMPAIGNS ONLY TO PLATFORM STAFF (the real gate)")
  let reg: any = null
  try { reg = await load("lib/marketing/campaign-registry.ts") } catch (e) { console.log(`  · campaign-registry did not load: ${(e as Error).message}`) }
  const summary = reg?.getPlatformMarketingSummary as undefined | (() => Promise<any>)
  check("the Command Center has a platform view export (getPlatformMarketingSummary)", typeof summary === "function")
  const asUser = async (id: string) => {
    G.__W159K2.authUser = { id, email: `${id}@example.test` }; G.__W159K2.svcReads = []
    const out = summary ? await summary().catch((e: Error) => ({ threw: e.message })) : null
    return { out, reads: [...G.__W159K2.svcReads] as string[] }
  }
  const owner = await asUser("uAdmin"), support = await asUser("uStaffSupport"), staff = await asUser("uStaffMkt")
  check("a tenant brokerage owner gets { visible: false } and NO platform table is read", owner.out?.visible === false && owner.reads.length === 0, owner)
  check("a platform staffer without the marketing capability (support) gets { visible: false } and nothing is read", support.out?.visible === false && support.reads.length === 0, support)
  check("POSITIVE CONTROL: marketing staff see the platform's counts — discarded drafts and tenant campaigns excluded",
    staff.out?.visible === true && staff.out?.drafts?.draft === 2 && staff.out?.drafts?.approved === 1 && staff.out?.drafts?.posted === 1 && staff.out?.campaigns?.total === 2 && staff.out?.campaigns?.live === 1, staff.out)
  G.__W159K2.authUser = null
  const anon = summary ? await summary().catch(() => ({ visible: "threw" })) : null
  check("no session at all fails closed ({ visible: false })", anon?.visible === false, anon)

  section("§6 · LINK TO A CAMPAIGN (the Registry tab's job, merged)")
  const register = reg?.registerCampaignSource as undefined | ((p: any) => Promise<any>)
  const linkable = reg?.listLinkableCampaigns as undefined | (() => Promise<any>)
  G.__W159K2.ctx = { isAuthenticated: true, userId: "uA", agentId: "agA", brokerageId: "bA", userType: "agent" }
  const assetsBefore = db.tables.marketing_assets.length
  const foreign = register ? await register({ campaignId: C_OTHER, sourceTable: "social_posts", sourceId: SP_PUB }).catch((e: Error) => ({ success: false, error: e.message })) : null
  const plat = register ? await register({ campaignId: C_PLAT, sourceTable: "social_posts", sourceId: SP_PUB }).catch((e: Error) => ({ success: false, error: e.message })) : null
  check("linking to ANOTHER agent's private campaign is refused and writes nothing", foreign?.success === false && db.tables.marketing_assets.length === assetsBefore, foreign)
  check("linking to a platform campaign is refused and writes nothing", plat?.success === false && db.tables.marketing_assets.length === assetsBefore, plat)
  G.__W159K2.ledger = []
  const mine = register ? await register({ campaignId: C_MINE, sourceTable: "social_posts", sourceId: SP_PUB, assetName: "Three things buyers ask first" }).catch((e: Error) => ({ success: false, error: e.message })) : null
  const made = db.tables.marketing_assets.find((a: any) => a.id === mine?.assetId)
  check("POSITIVE CONTROL: linking to the seat's OWN campaign links it (a pending asset on that campaign, in this tenant)", mine?.success === true && made?.campaign_id === C_MINE && made?.brokerage_id === "bA" && made?.approval_status === "pending", mine)
  check("the link stays on the action ledger (marketing.campaign_source.register)", G.__W159K2.ledger.some((m: any) => m.action === "marketing.campaign_source.register"))
  const list = linkable ? await linkable().catch((e: Error) => ({ success: false, error: e.message, campaigns: [] })) : null
  const ids = new Set(((list?.campaigns ?? []) as any[]).map((c) => c.id))
  check("listLinkableCampaigns lists the seat's own and the brokerage-wide campaigns with their budgets", ids.has(C_MINE) && ids.has(C_BROKERAGE) && (list?.campaigns ?? []).find((c: any) => c.id === C_MINE)?.budgetTotal === 1500, list)
  check("…and never another agent's private campaign, a platform campaign or another tenant's", !ids.has(C_OTHER) && !ids.has(C_PLAT) && !ids.has(C_PLAT2) && !ids.has(C_B) && ids.size > 0, [...ids])
  check("…and names the record kinds it can link (the one list, SOURCE_CONFIGS)", Array.isArray(list?.linkableSources) && list.linkableSources.includes("social_posts") && list.linkableSources.length === 7, list?.linkableSources)

  section("§7 · THE UI (stripped source)")
  const COMP = "app/dashboard/marketing/studio/components/content-command-center.tsx"
  const comp = code(COMP)
  const compCode = blankStrings(comp)
  // a React `key={…}` is never rendered, so it is not a finding
  const rawKeyRender = (c: string) => (c.match(/(?<!key=)\{\s*(?:r|row|selected)\.(?:sourceType|sourceId|rawStatus|artifactType)\b[^}]*\}|\.sourceId\.slice\(|\.replace\(\/_\/g, " "\)|(?<!key=)\{\s*a\.authority\b/g) ?? []).length
  check("POSITIVE CONTROL: the raw-key finder catches the base specimen (source table + id prefix, an underscore-to-space trick, a raw authority key) and not a React key",
    rawKeyRender(`<span className="font-mono">{r.sourceType}:{r.sourceId.slice(0, 8)}</span><dd>{selected.artifact.replace(/_/g, " ")}</dd><li>{a.authority}</li>`) >= 4 && rawKeyRender(`<li key={a.authority}>{a.label}</li>`) === 0)
  check("the Command Center renders no source table, record id, raw status or underscore key", comp.length > 0 && rawKeyRender(comp) === 0, String(rawKeyRender(comp)))
  check("it renders the lifecycle stage and its evidence from the reader", /r\.lifecycle\.label/.test(comp) && /selected\.lifecycle\.evidence/.test(comp))
  check("it labels the artifact and the channels apart", />Artifact:</.test(comp) && />Channels:</.test(comp) && /r\.artifactLabel/.test(comp) && /r\.channelLabels/.test(comp))
  check("a <video controls> plays media.href (the door's link); otherwise the reader's plain note is shown", /<video[^>]*controls[^>]*src=\{selected\.media\.href\}/.test(comp) && /selected\.media\.note/.test(comp))
  check("'Open printable PDF' opens media.href in a new tab", /href=\{selected\.media\.href\}[\s\S]{0,400}Open printable PDF/.test(comp))
  check("the platform strip renders only behind getPlatformMarketingSummary().visible", /getPlatformMarketingSummary\(\)/.test(compCode) && /platform && platform\.visible \?/.test(compCode))
  check("the link-to-campaign panel calls registerCampaignSource and lists campaigns through listLinkableCampaigns", /await registerCampaignSource\(\{/.test(compCode) && /listLinkableCampaigns\(\)/.test(compCode))
  check("the stage filter is a pressed-state button group (keyboard and screen-reader operable)", /aria-pressed=\{stage === s\.stage\}/.test(compCode))
  check("empty, loading and failure states are drawn (SurfaceState)", /<SurfaceState kind="error"/.test(comp) && /<SurfaceState kind="loading"/.test(comp) && /<SurfaceState kind="empty"/.test(comp))
  const studioRaw = raw("app/dashboard/marketing/studio/marketing-studio-client.tsx")
  const studio = stripComments(studioRaw)
  const regTab = (c: string) => /<TabsContent value="registry"/.test(c) || /<TabsTrigger[\s\S]{0,40}value="registry"/.test(c)
  check("POSITIVE CONTROL: the registry-tab finder catches the base specimen", regTab(`<TabsContent value="registry" className="space-y-4">`))
  check("the Registry tab is gone from the studio (merged into the Command Center)", studio.length > 0 && !regTab(studio) && !/getCampaignRegistry\(/.test(studio))
  check("its tombstone names the survivor (content-command-center.tsx)", /TOMBSTONE[\s\S]{0,400}content-command-center\.tsx/.test(studioRaw))
  check("a bookmarked ?tab=registry lands on the Command tab", /registry: "command"/.test(code("app/dashboard/marketing/studio/page.tsx")))

  console.log(`
BLIND SPOTS (published): the reader is driven over an in-memory tenant (scripts/in-memory-supabase.ts), not the live database;
only the sources seeded here (email, social + publish log, mail, video, assets, ledger, signals) are exercised for stages — the
other catalog sources reach the RULE check only through their own mapping at read time; a provider that records a failure
somewhere other than a receipt the catalog reads (e.g. a webhook table the catalog does not join) cannot produce "recovered";
the UI checks read stripped source, not a rendered page — the rendered proof is scripts/wave159-k2-render.ts (screenshots).`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + failures.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_K2_PASS" : "WAVE159_K2_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_K2_FAIL`); process.exit(1) })
