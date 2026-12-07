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
 *   §7b OC-28 (owner, 2026-12-07) — A VIDEO IS AN ARTIFACT, NOT A CHANNEL: the sequence builder groups channels apart from the
 *      made video and refuses a video nobody sends; the flow names the owner's artifacts and channels as two lists; the catalog
 *      vocabularies hold it; the studio's status words read through the ONE display vocabulary (plain-label.ts), tombstoned.
 *   §8 G159-13 — per purpose (property alert, lifetime touchpoint, review request, appointment prep), through the REAL doors:
 *      event → arbiter decision (arbitratePlannedTouch / arbitrateSectionDelivery; the MODEL is SIMULATED) recorded on the REAL
 *      action ledger → content classified as marketing (the footer / unsubscribe gate binds) → approval by the one marketing
 *      authority → provider (SIMULATED: the rows the canonical writers leave) → receipts read back as lifecycle → response (the
 *      reply hold and the follow-on reconcile) → next action or recover; and the Command Center shows the arbiter's choice as
 *      artifact + channel + timing + accountable manager + the next REAL trigger, suppression across every channel, and nothing
 *      promised where no decision is on record. NEGATIVE CONTROLS: wrong recipient, missing unsubscribe, unapproved paid media,
 *      stale event, duplicate replay, cross-tenant share, fabricated ROI — each with its positive control.
 * SIMULATED throughout: scripts/in-memory-supabase.ts; no network, no provider, no model, no live database. Writes nothing to the repo.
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
    // §8 drives the REAL action ledger (the arbiter records its decisions through it); only the campaign registry's session ledger
    // (§6) is the counted fake.
    if (spec === "@/lib/kernel/action-ledger" && !/\/lib\/marketing\/campaign-registry\.ts$/.test(String(ctx?.parentURL ?? ""))) { const a = aliasPath("lib/kernel/action-ledger"); if (a) return next(pathToFileURL(a).href, ctx) }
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

  section("§7b · OC-28 — A VIDEO IS AN ARTIFACT, NOT A CHANNEL (every list, filter, label and type in these files)")
  // the sequence builder's step list: channels and the made-thing are separate groups, and a video step nobody sends is refused
  const groupOf = (c: string, value: string): string | null => {
    for (const g of c.match(/<SelectGroup>[\s\S]*?<\/SelectGroup>/g) ?? []) if (new RegExp(`<SelectItem value="${value}"`).test(g)) return (g.match(/<SelectLabel>([^<]+)<\/SelectLabel>/) ?? [])[1] ?? null
    return null
  }
  const specimen = `<SelectContent><SelectItem value="email">Email</SelectItem><SelectItem value="video">Video</SelectItem></SelectContent>`
  check("POSITIVE CONTROL: the grouping finder reports NO group for the base specimen (video listed beside email)", groupOf(specimen, "video") === null && groupOf(specimen, "email") === null)
  const seqBuilder = studio.slice(studio.indexOf("omnichannelSteps.map("), studio.indexOf("omnichannelSteps.map(") + 6000)
  check("the sequence builder lists channels under one group and the video under another (made, not sent)",
    seqBuilder.length > 0 && groupOf(seqBuilder, "email") === groupOf(seqBuilder, "sms") && !!groupOf(seqBuilder, "email") && !!groupOf(seqBuilder, "video") && groupOf(seqBuilder, "video") !== groupOf(seqBuilder, "email"),
    { email: groupOf(seqBuilder, "email"), video: groupOf(seqBuilder, "video") })
  check("a sequence whose video step has no later channel step is refused before anything is written",
    /s\.type === "video" && !omnichannelSteps\.slice\(i \+ 1\)\.some\(/.test(studio) && /if \(undelivered >= 0\)[\s\S]{0,300}return\s*\n?\s*\}/.test(studio) && studio.indexOf("if (undelivered >= 0)") < studio.indexOf("await createCampaignSequence("))
  const flowText = (comp.match(/step: "Content version", what: "([^"]+)"/) ?? [])[1] ?? ""
  const sendText = (comp.match(/step: "Send receipts", what: "([^"]+)"/) ?? [])[1] ?? ""
  check("the Command Center's flow names the artifacts the owner lists (flyer, slide deck, booklet, blog, newsletter, avatar video, mail piece, email, QR, social post)",
    ["flyer", "slide deck", "booklet", "blog", "newsletter", "avatar video", "mail piece", "email", "QR", "social post"].every((w) => flowText.includes(w)), flowText)
  check("…and names the channels apart (email, text, social, portal, mail, website) — with no video among them", ["email", "text", "social", "portal", "mail", "website"].every((w) => sendText.includes(w)) && !/video/i.test(sendText), sendText)
  check("the catalog's ONE channel vocabulary carries no artifact word and its artifact vocabulary carries the slide deck, the chapters, the review ask and the alert",
    !(cat.CATALOG_CHANNELS as string[]).some((c) => /video|reel|deck|flyer/.test(c)) && ["slide_deck", "presentation_chapter", "review_ask", "property_alert_digest"].every((a) => (cat.CATALOG_ARTIFACTS as string[]).includes(a)))
  check("the detail shows the arbiter's choice block (decision, channel, when, accountable, because, then) and says plainly when none is on record",
    /data-testid="ccc-arbiter-choice"/.test(comp) && /selected\.arbiterChoice\.channels/.test(comp) && /selected\.arbiterChoice\.timing/.test(comp) && /selected\.arbiterChoice\.managerLabel/.test(comp) && /selected\.arbiterChoice\.next/.test(comp) && /nothing is promised to follow/.test(comp))
  check("the block says WHICH decision it shows: the one about this piece, or the latest about its person",
    /arbiterChoice\?\.about === "piece"/.test(comp) && /Decision about this piece/.test(comp) && /Latest decision for this person/.test(comp))
  check("§6 ONE VOCABULARY: the studio's status words read through the shell's plainLabel (STATUS_LABEL), and its own word map is gone with a tombstone",
    /plainLabel\(STATUS_LABEL,/.test(studio) && !/const STUDIO_WORDS\b/.test(studio) && /TOMBSTONE[\s\S]{0,300}plain-label\.ts:34/.test(studioRaw))

  await section8(cat)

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

// ══ §8 · G159-13 — EVENT → DECISION → CONTENT → APPROVAL → PROVIDER (SIMULATED) → RECEIPT → RESPONSE → NEXT ACTION OR RECOVER ══
// Real doors, one in-memory tenant: the arbiter (lib/ai-isa/followup-arbiter.ts arbitratePlannedTouch / arbitrateSectionDelivery,
// the model SIMULATED by a fixed reply), the REAL action ledger it records through, the marketing approval authority, the email
// purpose classifier, the section planner, the follow-on store and its reply reconcile, and the Command Center's reader.
// SIMULATED: no model, no provider — a "receipt" is the row the canonical writer leaves after a provider accepted (or refused).
async function section8(cat: any) {
  section("§8 · G159-13 — one flow per purpose, through the real doors (SIMULATED model + provider)")
  const arb = await load("lib/ai-isa/followup-arbiter.ts")
  const policy = (await load("lib/ai-isa/followup-policy.ts")).platformFollowupPolicy()
  const purpose = await load("lib/providers/campaign-purpose.ts")
  const auth = await load("lib/kernel/approval-authority.ts")
  const drip = await load("lib/listing-presentation/section-drip.ts")
  G.__W159K2.managers = Object.fromEntries(Object.entries((await load("lib/kernel/manager-registry.ts")).MANAGERS as Record<string, { label: string }>).map(([k, v]) => [k, v.label]))
  const NOW8 = new Date()
  const at = (days: number) => new Date(NOW8.getTime() + days * 86_400_000).toISOString()
  const CP = U(70), CL = U(71), CR = U(72), CA = U(73), CS = U(74), CX = U(75), CBX = U(76)
  const PA = U(80), PAL = U(81), PAL_FAIL = U(82), LT = U(83), RR = U(84), LP = U(85), ADC = U(89), AD = U(90), CAMP = U(91), EMC = U(92), LTX = U(93)
  const person = (id: string, b: string, x: Record<string, unknown> = {}) => ({ id, brokerage_id: b, agent_id: "agA", email: `p${id.slice(-3)}@example.test`, email_opt_out: false, email_unsubscribed: false, phone: "+15125550100", tcpa_consent: true, sms_opt_out: false, phone_opt_out: false, call_stop_flag: false, dnc_status: false, direct_mail_opt_out: false, mailing_address: "1 Test Way", mailing_address_verified: true, opt_out_channels: [], has_login: false, ...x })
  const world = memSupabase({
    brokerages: [{ id: "bA", plan_tier: "brokerage" }, { id: "bB", plan_tier: "brokerage" }],
    users: [
      { id: "uA", brokerage_id: "bA", user_type: "agent", first_name: "Avery", last_name: "Brooks", team_id: null, location_id: null, platform_role: null },
      { id: "uOther", brokerage_id: "bA", user_type: "agent", first_name: "Sam", last_name: "Rivera", team_id: null, location_id: null, platform_role: null },
      { id: "uAdmin", brokerage_id: "bA", user_type: "broker_owner", first_name: "Jordan", last_name: "Lee", team_id: null, location_id: null, platform_role: null },
      { id: "uComp", brokerage_id: "bA", user_type: "compliance_officer", first_name: "Robin", last_name: "Cho", team_id: null, location_id: null, platform_role: null },
      { id: "uB", brokerage_id: "bB", user_type: "agent", first_name: "Casey", last_name: "Nguyen", team_id: null, location_id: null, platform_role: null },
    ],
    agents: [{ id: "agA", user_id: "uA", brokerage_id: "bA", is_active: true }, { id: "agOther", user_id: "uOther", brokerage_id: "bA", is_active: true }, { id: "agB", user_id: "uB", brokerage_id: "bB", is_active: true }],
    contacts: [person(CP, "bA"), person(CL, "bA"), person(CR, "bA"), person(CA, "bA"), person(CX, "bA"),
      person(CS, "bA", { email_opt_out: true, email_unsubscribed: true, sms_opt_out: true, phone_opt_out: true, call_stop_flag: true, dnc_status: true, direct_mail_opt_out: true }), person(CBX, "bB", { agent_id: "agB" })],
    property_alerts: [{ id: PA, brokerage_id: "bA", agent_user_id: "uA", contact_id: CP, is_active: true, alert_name: "Two-bed near the beach" }],
    // the rows lib/property-alerts/alert-engine.ts writes after the (SIMULATED) provider: one run refused, one run handed over
    property_alert_delivery_log: [
      { id: PAL_FAIL, brokerage_id: "bA", alert_id: PA, contact_id: CP, channels_used: ["email"], properties_matched: 2, properties_sent: 0, error_message: "provider timeout", created_at: at(-2) },
      { id: PAL, brokerage_id: "bA", alert_id: PA, contact_id: CP, channels_used: ["email"], properties_matched: 3, properties_sent: 2, error_message: null, created_at: at(-1) },
    ],
    lifetime_customer_touchpoints: [
      { id: LT, brokerage_id: "bA", agent_id: "agA", contact_id: CL, touchpoint_type: "home_anniversary", channel: "email", status: "sent", sent_date: at(-1), created_at: at(-1) },
      { id: LTX, brokerage_id: "bA", agent_id: "agA", contact_id: CX, touchpoint_type: "birthday", channel: "email", status: "scheduled", scheduled_date: at(3), created_at: at(-1) },
      { id: U(94), brokerage_id: "bA", agent_id: "agA", contact_id: CS, touchpoint_type: "home_anniversary", channel: "email", status: "scheduled", scheduled_date: at(2), created_at: at(-1) },
    ],
    review_requests: [{ id: RR, brokerage_id: "bA", agent_id: "agA", contact_id: CR, contact_name: "NEVER-SELECTED", platform: "google", status: "completed", sent_at: at(-3), completed_at: at(-1), created_at: at(-3) }],
    listing_presentations: [{ id: LP, brokerage_id: "bA", agent_user_id: "uA", contact_id: CA, status: "ready", appointment_at: at(8), delivery_approved_at: at(-1), built_at: at(-1), created_at: at(-1) }],
    presentation_sections: [],
    ad_campaigns: [{ id: ADC, brokerage_id: "bA", agent_user_id: "uA" }],
    ad_creative_variations: [{ id: AD, brokerage_id: "bA", ad_campaign_id: ADC, variation_name: "Spring open house ad", approval_status: "pending", created_at: at(-1) }],
    marketing_campaigns: [{ id: CAMP, brokerage_id: "bA", agent_user_id: "uA", campaign_name: "Past-client care", visibility_scope: "agent", status: "live", created_at: at(-9) }],
    email_campaigns: [{ id: EMC, brokerage_id: "bA", created_by: "uA", campaign_name: "Home anniversary letter", status: "sent", sent_at: at(-1), delivered_count: 0, marketing_campaign_id: CAMP, created_at: at(-2) }],
    // FABRICATED ROI: another tenant's row naming THIS tenant's campaign id — it must never be read as this campaign's result
    campaign_roi: [{ id: U(95), brokerage_id: "bB", marketing_campaign_id: CAMP, roi_percentage: 900, total_revenue: 250000, total_leads: 40 }],
    agent_action_ledger: [], orchestrator_tasks: [], brokerage_settings: [], manager_completions: [], notifications: [], activities: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  G.__W159K2.db = world
  const says = (optionId: string, extra: Record<string, unknown> = {}) => async () => ({ optionId, channel: null, format: null, waitHours: null, rationale: `SIMULATED model: the evidence supports ${optionId} now.`, evidence: ["moment"], confidence: 0.9, ...extra })
  // The doors arrive through `load` (a dynamic import, so untyped): the result passes through as the harness's `any`.
  const quiet = async (fn: () => Promise<any>): Promise<any> => { const w = console.warn, l = console.log, e = console.error; console.warn = console.log = console.error = () => {}; try { return await fn() } finally { console.warn = w; console.log = l; console.error = e } }
  const ledgerRows = () => (world.tables.agent_action_ledger ?? []) as any[]

  // the planner's next-action record (the 154H contract) — built by the REAL resolveNextActionRecord, persisted by the arbiter
  const nextAction = (p: { event: string; eventId: string; subject: string; manager: string; candidate: string; channels: string[]; format: string; ref: { table: string; id: string } | null; trigger: string; waitsFor: string[] }) =>
    arb.nextActionLedgerDetail(arb.resolveNextActionRecord({
      event: { type: p.event, eventId: p.eventId, version: 1, at: at(-1), sourceEvidence: `${p.event} on record`, causalParent: null, brokerageId: "bA", recipient: { type: "contact", id: p.subject }, objective: p.event },
      owner: { manager: p.manager, responsibleSeat: "agA", conversationOwner: { owner: "ai", why: "no person is in the conversation" }, supporting: ["campaign_orchestrator"] },
      candidates: [{ id: p.candidate, verb: "send", channels: p.channels, artifact: { format: p.format, ref: p.ref, readiness: "composed_at_send", playableVia: [], why: "composed at the one send door" }, manager: p.manager, supporting: [], externalDeliveries: 1, why: [p.event] }],
      gates: [{ gate: "consent", ok: true, why: "email consent on record", channel: "email" }, { gate: "consent", ok: false, why: "no texting consent for this purpose", channel: "sms" }],
      refused: [], chosen: { id: p.candidate, verb: "send", channels: p.channels, artifact: { format: p.format, ref: p.ref, readiness: "composed_at_send", playableVia: [], why: "composed at the one send door" }, manager: p.manager, supporting: [], externalDeliveries: 1, why: [p.event] },
      held: null, decidedBy: "ai", timing: { basis: "evidence_now", localHour: 10, window: null, earliestAt: at(0), reason: "no stated preference" },
      next: { kind: "follow_on", trigger: p.trigger, waitsFor: p.waitsFor, condition: "the person answers", expectedEvidence: ["inbound message"], dependencies: [], windowEnd: at(7) },
    }))
  const decide = (planner: string, subject: string, option: { id: string; channels: string[] }, na: unknown, moment: string, extra: Record<string, unknown> = {}) =>
    quiet(() => arb.arbitratePlannedTouch(world, { brokerageId: "bA", planner, subject: { type: "contact", id: subject }, now: NOW8, options: [{ id: option.id, kind: "communication", channels: option.channels, why: [moment] }], planned: option.id, moment: { key: moment, intent: moment.replace(/_/g, " ") }, policy, nextAction: na, ...extra }, { decide: says(option.id) }))

  // ── EVENT → DECISION, per purpose (the arbiter's closed menu; the SIMULATED model picks; the REAL ledger records) ──
  const alert = await decide("saved_home_nudge", CP, { id: "alert_email", channels: ["email"] }, nextAction({ event: "property_alert_match", eventId: PAL, subject: CP, manager: "shopping_agent", candidate: "alert_email", channels: ["email"], format: "written_message", ref: { table: "property_alert_delivery_log", id: PAL }, trigger: "send_outcome_unknown", waitsFor: ["send_outcome_unknown", "delivery_failed"] }), "property_alert_match")
  const life = await decide("lifetime_touch", CL, { id: "anniversary_email", channels: ["email"] }, nextAction({ event: "home_anniversary", eventId: LT, subject: CL, manager: "sphere_of_influence", candidate: "anniversary_email", channels: ["email"], format: "written_message", ref: { table: "lifetime_customer_touchpoints", id: LT }, trigger: "recipient_replied", waitsFor: ["recipient_replied", "delivery_failed"] }), "home_anniversary")
  const review = await decide("review_ask", CR, { id: "ask_now", channels: ["email"] }, nextAction({ event: "transaction_closed", eventId: RR, subject: CR, manager: "sphere_of_influence", candidate: "ask_now", channels: ["email"], format: "written_message", ref: { table: "review_requests", id: RR }, trigger: "recipient_replied", waitsFor: ["recipient_replied"] }), "review_request_due")
  check("DECISION (property alert): the arbiter's closed menu returns the SIMULATED model's on-menu choice and records it", alert.choice === "alert_email" && alert.decision.source === "ai" && alert.recorded === true, { choice: alert.choice, src: alert.decision?.source, rec: alert.recorded, err: alert.ledgerError })
  check("DECISION (lifetime touchpoint): same door, planner lifetime_touch — chosen and recorded", life.choice === "anniversary_email" && life.recorded === true, { choice: life.choice, err: life.ledgerError })
  check("DECISION (review request): same door, planner review_ask — chosen and recorded", review.choice === "ask_now" && review.recorded === true, { choice: review.choice, err: review.ledgerError })
  const offMenu = await quiet(() => arb.arbitratePlannedTouch(world, { brokerageId: "bA", planner: "lifetime_touch", subject: { type: "contact", id: CX }, now: NOW8, options: [{ id: "birthday_email", kind: "communication", channels: ["email"], why: ["birthday"] }], planned: "birthday_email", moment: { key: "birthday", intent: "birthday" }, policy, offerWait: false }, { decide: says("surprise_gift_basket"), record: false }))
  check("NO PHANTOM CHOICE: a model answer OFF the menu is refused — the planner's own verdict stands (never an invented action)", offMenu.choice === "birthday_email" && offMenu.decision.source === "deterministic", { choice: offMenu.choice, src: offMenu.decision?.source })
  const decisionRow = (who: string) => ledgerRows().find((r) => r.subject_id === who && r.detail?.next_action?.contract === "next_action/v1")
  check("LAW 5: each decision row carries the next-action record (event, accountable manager, artifact, channel, timing, next trigger)", [CP, CL, CR].every((c) => !!decisionRow(c)?.detail?.next_action?.next?.trigger && !!decisionRow(c)?.detail?.next_action?.owner?.manager))

  // ── SUPPRESSION / FATIGUE ACROSS EVERY CHANNEL: a person opted out of all of them halts the planner (one ledgered non-action) ──
  const halted = await decide("sequence_step", CS, { id: "send_step", channels: [] }, null, "sequence_step_due", { requiredChannels: ["email", "sms", "direct_mail", "phone"] })
  check("SUPPRESSION: a person opted out of email, texts, calls and mail HALTS the planner — every required channel refused, the halt ledgered", halted.halt?.reason === "no_lawful_channel" && ["email", "sms", "direct_mail", "phone"].every((c) => (halted.halt?.required ?? []).includes(c)) && halted.recorded === true, halted.halt)
  const lawfulCtl = await decide("sequence_step", CX, { id: "send_step", channels: [] }, null, "sequence_step_due", { requiredChannels: ["email", "sms"], offerWait: false })
  check("CONTROL: the same step for a person with consent on file is not halted", lawfulCtl.halt === null)

  // ── CONTENT: every one of these purposes is a MARKETING email — the dispatcher's footer gate (unsubscribe + sender + address) binds ──
  const isCommercial = (p: string, claimed?: string) => purpose.classifyEmailPrimaryPurpose({ campaignPurpose: p, channelPurpose: claimed ?? null }).commercial === true
  check("CONTENT: a property alert, a lifetime touch and a review request each classify as MARKETING (unsubscribe footer required)", ["property_alert", "lifetime_touchpoint", "review_request"].every((p) => isCommercial(p)))
  check("NEGATIVE · MISSING UNSUBSCRIBE: a sender that CLAIMS a property alert is transactional cannot drop the footer — still marketing", isCommercial("property_alert", "transactional"))
  check("POSITIVE CONTROL: a registered one-to-one conversation is not marketing (the classifier is not 'always commercial')", purpose.classifyEmailPrimaryPurpose({ channelPurpose: "conversation", systemSource: "inbox" }).commercial === false)

  // ── APPROVAL: the one marketing authority (approval-authority.ts) — compliance officer may approve and send; paid media needs spend authority ──
  const facts = async (userId: string, userType: string) => auth.loadMarketingApproverFacts(world, { userId, brokerageId: "bA", userType })
  const scope = { brokerageId: "bA", ownerUserId: "uA", teamId: null, ownerLocationId: null, ownerTeamIds: [], actsFor: null, contactId: CL, transactionId: null, renderProven: false }
  const comp = await facts("uComp", "compliance_officer"), other = await facts("uOther", "agent"), ownerAgent = await facts("uA", "agent"), bo = await facts("uAdmin", "broker_owner")
  check("CANARY 5 · a compliance officer may APPROVE the campaign content and its compliance review (OC-4: not read-only)", auth.decideMarketingApproval(comp, scope, "content_brand").ok === true && auth.decideMarketingApproval(comp, scope, "compliance_review").ok === true)
  check("CANARY 6 · another agent with no grant cannot approve it (no ungranted bypass)", auth.decideMarketingApproval(other, scope, "content_brand").ok === false && auth.decideMarketingApproval(other, scope, "compliance_review").ok === false)
  check("NEGATIVE · UNAPPROVED PAID MEDIA: the ad's own agent cannot release spend — and a compliance officer reads the books, never spends them", auth.decideMarketingApproval(ownerAgent, scope, "spend_publication").ok === false && auth.decideMarketingApproval(comp, scope, "spend_publication").ok === false)
  check("POSITIVE CONTROL: the brokerage owner (a commerce admin) may release the spend", auth.decideMarketingApproval(bo, scope, "spend_publication").ok === true)
  check("NEGATIVE · CROSS-TENANT: an approver from another workspace is refused on this tenant's piece", auth.decideMarketingApproval({ ...comp, brokerageId: "bB" }, scope, "content_brand").ok === false)

  // ── APPOINTMENT PREP: the REAL section planner, then the REAL per-section arbiter (SIMULATED model) ──
  const plan = drip.planPresentationSections({ presentationId: LP, brokerageId: "bA", contactId: CA, appointmentAt: at(8), now: NOW8, channel: "email" }) as any[]
  const scheduled = plan.filter((p) => p.status === "scheduled")
  check("CANARY 44 · APPOINTMENT PREP: with an 8-day runway every chapter is scheduled BEFORE the appointment, never two on one tick", scheduled.length === plan.length && plan.length >= 5 && scheduled.every((p) => Date.parse(p.scheduled_for) < Date.parse(at(8))) && new Set(scheduled.map((p) => p.scheduled_for)).size === scheduled.length, plan.map((p) => `${p.section_key}:${p.status}`))
  const moved = drip.planPresentationSections({ presentationId: LP, brokerageId: "bA", contactId: CA, appointmentAt: at(4), now: NOW8, channel: "email" }) as any[]
  check("CANARY 45 · RESCHEDULED: the re-plan lands every scheduled chapter before the NEW appointment (no stale chapter after it)", moved.filter((p) => p.status === "scheduled").every((p) => Date.parse(p.scheduled_for) < Date.parse(at(4))) && moved.some((p) => p.status === "scheduled"))
  const shortNotice = drip.planPresentationSections({ presentationId: LP, brokerageId: "bA", contactId: CA, appointmentAt: at(0.75), now: NOW8, channel: "email", shortNoticeAcknowledged: true }) as any[]
  check("NEGATIVE · SHORT NOTICE: an appointment tomorrow never gets the seven-email burst — the plan is condensed, the rest kept but not sent", shortNotice.filter((p) => p.status === "scheduled").length < plan.length && shortNotice.some((p) => p.status === "pending"), shortNotice.map((p) => p.status))
  // materialize the plan as the drip does, then the SIMULATED provider: chapter 1 delivered and opened, chapter 2 refused
  ;(world.tables.presentation_sections as any[]).push(...plan.map((p, i) => ({ id: U(200 + i), ...p, status: i === 0 ? "viewed" : i === 1 ? "failed" : p.status, delivered_at: i === 0 ? at(-0.5) : null, viewed_at: i === 0 ? at(-0.4) : null, created_at: at(-1) })))
  const sec = { id: U(201), brokerage_id: "bA", contact_id: CA, section_order: 1, title: plan[1]?.title ?? "Part 2", section_key: plan[1]?.section_key ?? "market" }
  const late = await quiet(() => arb.arbitrateSectionDelivery(world, sec, { now: NOW8, appointmentAt: at(0.4), lastDeliveredAt: at(-0.5), sectionCount: plan.length }, { decide: says("wait", { waitHours: 72 }), policy }))
  check("NEGATIVE · STALE: a hold that would land after the appointment's buffer is not honoured — the chapter goes now, never after the meeting", late.deliver === true && late.holdUntil === null, late)
  const hold = await quiet(() => arb.arbitrateSectionDelivery(world, sec, { now: NOW8, appointmentAt: at(6), lastDeliveredAt: at(-0.5), sectionCount: plan.length }, { decide: says("wait", { waitHours: 24 }), policy }))
  check("CONTROL: with runway left the arbiter's bounded hold is honoured and capped before the appointment", hold.deliver === false && !!hold.holdUntil && Date.parse(hold.holdUntil) < Date.parse(at(6)), hold)

  // ── RESPONSE → NEXT ACTION (the follow-on store and its reply reconcile) and DUPLICATE REPLAY ──
  const payload = (subject: string, trigger: string, waitsFor: string[]) => ({
    idempotency_key: arb.nextActionFollowOnKey({ brokerageId: "bA", eventType: "home_anniversary", eventId: LT, version: 1, subject: { type: "contact", id: subject }, trigger }),
    planner: "lifetime_touch", brokerage_id: "bA", source_event: { type: "home_anniversary", id: LT, version: 1, at: at(-1), causal_parent: null }, subject_type: "contact", subject_id: subject,
    actor: { agent_id: "agA", campaign_id: null, artifact: { table: "lifetime_customer_touchpoints", id: LT } }, manager: "sphere_of_influence", trigger, waits_for: waitsFor, condition: "the person answers",
    expected_evidence: ["inbound message"], dependencies: [], eligibility: { channels: ["email"], lawful: ["email"], conversation_owner: "ai", taken_at: at(-1) }, window: { start: at(-1), end: at(7) },
    origin: { candidate: "anniversary_email", verb: "send", channels: ["email"] }, notify_agent_on_reply: false, state: "waiting", evaluations: 0, recovery_waits: 0,
  })
  const first = await arb.persistNextActionFollowOn(world, payload(CL, "recipient_replied", ["recipient_replied", "delivery_failed"]), { scheduledFor: at(7), now: NOW8 })
  const replay = await arb.persistNextActionFollowOn(world, payload(CL, "recipient_replied", ["recipient_replied", "delivery_failed"]), { scheduledFor: at(7), now: NOW8 })
  const tasks = () => ((world.tables.orchestrator_tasks ?? []) as any[]).filter((t) => t.payload?.subject_id === CL)
  check("NEGATIVE · DUPLICATE REPLAY: the same follow-on persisted twice is ONE row (the second is reported a duplicate)", first.persisted === true && replay.duplicate === true && tasks().length === 1, { first, replay, n: tasks().length })
  const again = await decide("lifetime_touch", CL, { id: "anniversary_email", channels: ["email"] }, null, "home_anniversary")
  // the ledger's idempotency key (one decision per planner per person per day) absorbs the replay: it answers "on record" and
  // writes nothing new — the RULE is the row count, read back
  check("NEGATIVE · DUPLICATE REPLAY: the same decision replayed the same day is not a second decision row", again.choice === "anniversary_email" && ledgerRows().filter((r) => r.subject_id === CL && String(r.action).startsWith("followup.decision.send")).length === 1, { recorded: again.recorded, rows: ledgerRows().filter((r) => r.subject_id === CL).map((r) => r.action) })
  await quiet(() => arb.arbitratePlannedTouch(world, { brokerageId: "bA", planner: "lifetime_touch", subject: { type: "contact", id: CL }, now: new Date(NOW8.getTime() + 86_400_000), options: [{ id: "anniversary_email", kind: "communication", channels: ["email"], why: ["x"] }], planned: "anniversary_email", moment: { key: "home_anniversary", intent: "x" }, policy }, { decide: says("anniversary_email") }))
  check("POSITIVE CONTROL: the next day's decision IS a new row (the replay counter sees rows)", ledgerRows().filter((r) => r.subject_id === CL && String(r.action).startsWith("followup.decision.send")).length === 2)
  check("RESPONSE: a lifetime touch is a purpose that stops on reply — the next scheduled touch is held for a person", typeof purpose.campaignPurposeReplyHold({ purpose: "lifetime_touchpoint", lastInboundAt: at(-0.2), seriesSince: at(-1) }) === "string")
  check("CONTROL: a property alert does not stop on reply (the buyer's own saved search keeps running), and a reply BEFORE the series holds nothing", purpose.campaignPurposeReplyHold({ purpose: "property_alert", lastInboundAt: at(-0.2), seriesSince: at(-1) }) === null && purpose.campaignPurposeReplyHold({ purpose: "lifetime_touchpoint", lastInboundAt: at(-2), seriesSince: at(-1) }) === null)
  const rec = await quiet(() => arb.supersedeFollowOnsForPerson(world, { brokerageId: "bA", subject: { type: "contact", id: CL }, reason: "recipient_replied", now: NOW8, eventRef: "inbound-1" }))
  check("NEXT ACTION: the reply CONSUMES the follow-on that waited for it (the live conversation owns the next step) — nothing is left pending", rec.consumed === 1 && tasks().every((t) => t.status !== "pending"), rec)
  check("RECOVER: a provider failure fires the delivery-failed trigger; an 'accepted' fires NOTHING (no phantom follow-on on a hand-over)", JSON.stringify(arb.evidenceFires("failed")) === JSON.stringify(["delivery_failed"]) && arb.evidenceFires("accepted").length === 0 && arb.evidenceFires("delivered").length === 0)
  const staleRead = arb.lateResultDisposition({ decidedAt: at(-0.1), fallbackAnswered: false, fallbackOptionId: "a", lateOptionId: "b", ownership: { lastInboundAt: at(-0.01), lastOutboundAt: null, humanOwnedUntil: null, humanEngagedAt: null }, now: NOW8 })
  check("NEGATIVE · STALE EVENT: a decision formed before the person wrote again is not acted on (stale_newer_inbound)", staleRead.disposition === "stale_newer_inbound", staleRead)

  // ── THE COMMAND CENTER READS IT ALL BACK (receipts → lifecycle; the decision → artifact + channel + timing + manager + trigger) ──
  const viewerA = await cat.resolveCatalogViewer(world, { userId: "uA", brokerageId: "bA", userType: "agent" })
  const A8 = await cat.readContentCatalog(world, viewerA, { perSourceLimit: 200 })
  const B8 = await cat.readContentCatalog(world, await cat.resolveCatalogViewer(world, { userId: "uB", brokerageId: "bB", userType: "agent" }), { perSourceLimit: 200 })
  const r8 = (t: string, id: string) => (A8.rows as any[]).find((r) => r.key === `${t}:${id}`) ?? null
  const alertRow = r8("property_alert_delivery_log", PAL), alertFail = r8("property_alert_delivery_log", PAL_FAIL), lifeRow = r8("lifetime_customer_touchpoints", LT), reviewRow = r8("review_requests", RR), deckRow = r8("listing_presentations", LP)
  console.log(`  · read: ${A8.rows.length} rows; unreadable ${JSON.stringify(A8.unreadable.map((u: any) => u.table))}`)
  check("RECEIPT (property alert): the handed-over run reads Sent — no delivery receipt claimed; the refused run reads Failed", alertRow?.lifecycle?.stage === "sent" && alertFail?.lifecycle?.stage === "failed", [alertRow?.lifecycle, alertFail?.lifecycle])
  check("RECEIPT (review request): the review the person left is the response on record — Delivered, 1 review left", reviewRow?.lifecycle?.stage === "delivered" && reviewRow?.engagement?.reviews_left === 1 && /review the person left/.test(reviewRow?.lifecycle?.evidence ?? ""), reviewRow?.lifecycle)
  const chapters = (A8.rows as any[]).filter((r) => r.sourceType === "presentation_sections")
  check("RECEIPT (appointment prep): the chapters read Delivered (opened), Failed, and Scheduled before the appointment — the deck reads approved and scheduled for the meeting",
    chapters.some((c) => c.lifecycle.stage === "delivered" && c.engagement?.views === 1) && chapters.some((c) => c.lifecycle.stage === "failed") && chapters.some((c) => c.lifecycle.stage === "scheduled") && deckRow?.lifecycle?.stage === "scheduled" && deckRow?.artifactLabel === "Slide deck",
    { deck: deckRow?.lifecycle, chapters: chapters.map((c) => c.lifecycle.stage) })
  check("PURPOSE is shown on every flow (Property alert · Past-client touch after closing · Review request · Appointment preparation)",
    alertRow?.campaignPurposeLabel === "Property alert" && lifeRow?.campaignPurposeLabel === "Past-client touch after closing" && reviewRow?.campaignPurposeLabel === "Review request" && deckRow?.campaignPurposeLabel === "Appointment preparation" && chapters.every((c) => c.campaignPurposeLabel === "Appointment preparation"))
  check("ARTIFACT and CHANNEL are separate on these rows (a slide deck rides no channel; a chapter rides email)", deckRow?.channelLabels?.length === 0 && chapters.every((c) => c.channelLabels.join() === "Email") && alertRow?.artifactLabel === "Property alert email" && alertRow?.channelLabels?.join() === "Email")
  const ac = alertRow?.arbiterChoice
  check("THE ARBITER'S CHOICE (property alert): send · written message · email · when · Shopping-agent manager · because the match · then waits for the outcome",
    ac?.verb === "Send" && ac?.made === "Written message" && ac?.channels?.join() === "Email" && /allowed sending hours/.test(ac?.timing ?? "") && !!ac?.managerLabel && !/_/.test(ac?.managerLabel ?? "") && /Property alert match/.test(ac?.because ?? "") && /Waits for: the send's outcome is confirmed/.test(ac?.next ?? "") && ac?.nextOnRecord === true, ac)
  check("SUPPRESSION is visible on the choice: the channel the decision could not use is named with why (texts: no consent)", (ac?.heldChannels ?? []).some((h: string) => /^Text message: no texting consent/.test(h)), ac?.heldChannels)
  check("THE ARBITER'S CHOICE (lifetime touch + review request) names the Sphere of Influence manager and waits for a REPLY", [lifeRow, reviewRow].every((r) => /Waits for: the person replies/.test(r?.arbiterChoice?.next ?? "") && r?.arbiterChoice?.managerLabel === managerName("sphere_of_influence")), [lifeRow?.arbiterChoice, reviewRow?.arbiterChoice])
  const haltRow = r8("lifetime_customer_touchpoints", U(94))
  check("SUPPRESSION ACROSS ALL CHANNELS shows on the opted-out person's piece: 'Stop this series', every channel named, nothing promised", haltRow?.arbiterChoice?.verb === "Stop this series" && ["Email", "Text message", "Printed mail", "Phone call"].every((w) => (haltRow?.arbiterChoice?.heldChannels ?? []).some((h: string) => h.startsWith(w))) && /Nothing follows/.test(haltRow?.arbiterChoice?.next ?? ""), haltRow?.arbiterChoice)
  check("NO PHANTOM FOLLOW-ON: a piece whose person has no recorded decision carries NO choice (the UI says nothing is promised)", r8("lifetime_customer_touchpoints", LTX)?.arbiterChoice === null)
  // WHICH DECISION: the arbiter also records its choice with the PIECE as subject (followup-arbiter.ts "WHY THIS PIECE"); that
  // row wins, and a piece with no row of its own falls back to its person's latest decision — labelled so, never passed off as its own.
  check("THE CHOICE IS ABOUT THIS PIECE where the arbiter recorded one (alert run, anniversary touch, review request)", [alertRow, lifeRow, reviewRow].every((r) => r?.arbiterChoice?.about === "piece"), [alertRow, lifeRow, reviewRow].map((r) => r?.arbiterChoice?.about))
  check("POSITIVE CONTROL: the same person's OTHER piece (the failed alert run) shows the person's latest decision, labelled as about the person", alertFail?.arbiterChoice?.about === "person" && /Property alert match/.test(alertFail?.arbiterChoice?.because ?? ""), alertFail?.arbiterChoice)
  check("the halt (no lawful channel) is about the person, and says so", haltRow?.arbiterChoice?.about === "person")
  check("the piece's 'last decision' reads as the choice in words (never the ledger key 'followup decision send touch')",
    /^Send · Written message, by [A-Z]/.test(alertRow?.lastDecision?.summary ?? "") && !/followup|send touch|_/i.test(alertRow?.lastDecision?.summary ?? ""), alertRow?.lastDecision?.summary)
  check("NEGATIVE · WRONG RECIPIENT: a decision about one person never shows on another person's piece (the alert buyer's decision is not on the past client's touch)",
    /Home anniversary/.test(lifeRow?.arbiterChoice?.because ?? "") && !/Property alert/.test(lifeRow?.arbiterChoice?.because ?? "") && /Property alert match/.test(ac?.because ?? ""), [lifeRow?.arbiterChoice?.because, ac?.because])
  const said8 = (A8.rows as any[]).flatMap((r) => [r.arbiterChoice?.verb, r.arbiterChoice?.made, ...(r.arbiterChoice?.channels ?? []), r.arbiterChoice?.timing, r.arbiterChoice?.managerLabel, r.arbiterChoice?.because, r.arbiterChoice?.next, ...(r.arbiterChoice?.heldChannels ?? []), r.artifactLabel, r.lifecycle?.label, r.lifecycle?.evidence, r.campaignPurposeLabel].filter(Boolean).filter(leaks).map((t) => `${r.key}: ${t}`))
  check("every word of these flows reads as plain English (no key, no id)", said8.length === 0, said8.slice(0, 5))
  check("the review row never carries the person's name (contact_name is not read)", !JSON.stringify(A8.rows).includes("NEVER-SELECTED"))
  const bJson = JSON.stringify(B8.rows)
  check("NEGATIVE · CROSS-TENANT SHARE: tenant B reads none of tenant A's alerts, reviews, decks, chapters or decisions", ![PAL, PAL_FAIL, RR, LP, LT].some((id) => bJson.includes(id)) && !bJson.includes("Stop this series"))
  const emRow = r8("email_campaigns", EMC)
  check("NEGATIVE · FABRICATED ROI: another tenant's 900% row naming this campaign is never this campaign's result — it reads unknown", emRow && emRow.attributedResults === null && !JSON.stringify(A8.rows).includes("250000"), emRow?.attributedResults)
  ;(world.tables.campaign_roi as any[]).push({ id: U(96), brokerage_id: "bA", marketing_campaign_id: CAMP, total_leads: 3 })
  const A8b = await cat.readContentCatalog(world, viewerA, { perSourceLimit: 200 })
  check("POSITIVE CONTROL: the tenant's OWN measured ROI row is shown (3 leads) — the reader is not blind to results", (A8b.rows as any[]).find((r) => r.key === `email_campaigns:${EMC}`)?.attributedResults?.leads === 3)
  const adRow = (A8.rows as any[]).find((r) => r.key === `ad_creative_variations:${AD}`)
  check("NEGATIVE · UNAPPROVED PAID MEDIA in the Command Center: the pending ad reads Awaiting approval and is offered no send, publish or spend action", adRow?.lifecycle?.stage === "awaiting_approval" && !(adRow?.actions ?? []).some((a: any) => /send|publish|launch|spend/i.test(`${a.kind} ${a.label}`)), adRow ? { stage: adRow.lifecycle.stage, actions: adRow.actions.map((a: any) => a.kind) } : "no ad row")
  G.__W159K2.db = null
}
const managerName = (key: string): string | null => { try { return (G.__W159K2.managers ?? {})[key] ?? null } catch { return null } }

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_K2_FAIL`); process.exit(1) })
