#!/usr/bin/env tsx
/**
 * scripts/wave159-k2-render.ts — WAVE 159 · LANE 159K2: the Content & Channel Command Center, RENDERED.
 * COMPONENT RENDER, NOT A LIVE APP — every screenshot carries that banner, and every record on it is SIMULATED (fake).
 *
 * WHAT IS RENDERED (said plainly):
 *   The REAL component app/dashboard/marketing/studio/components/content-command-center.tsx of the tree being judged, bundled
 *   for the browser with esbuild and run by React in Chromium (client hydration, effects and clicks are REAL), styled by that
 *   tree's REAL app/globals.css compiled with the installed Tailwind v4. Its data is what the tree's REAL server door
 *   (lib/marketing/campaign-registry.ts getContentCommandCenter / listLinkableCampaigns / getPlatformMarketingSummary) returns
 *   over an in-memory tenant (scripts/in-memory-supabase.ts, fake rows) for a stubbed session; the browser bundle then gets
 *   those answers through a stub of the server-action module. NOT RUN: Next.js, the studio shell around the tab, the PDF and
 *   calculator studios that share the Command tab, a real session, the database, the document door (its links are answered
 *   here by placeholder images), any write (every write door answers "Component render — nothing is saved").
 *
 * SCENARIOS (each one a BEFORE/AFTER pair at 1440, 820 and 390 px — 834 until follow-up 2): overview · a playable video · a printable PDF · a video
 *   not rendered yet · a recovered post · an empty workspace · a failed load (no session) · a platform staff member ·
 *   (wave 159 resume, G159-13) a property alert whose person the REAL arbiter decided on — the decision row is written by the
 *   REAL ledger before the read (the model is SIMULATED), and the panel must show it as decision · channel · timing ·
 *   accountable manager · reason · next real trigger, with the channel it could not use named.
 * CHECKS (AFTER expectations; on the base tree they are the measured difference): no sideways scroll; no snake_case key or
 *   uuid in the visible text (POSITIVE CONTROL: the detector flags both); a <video controls> on the door's link; "Open
 *   printable PDF" on the door's link; "Not rendered yet" said plainly with no player; Recovered shown with its evidence;
 *   empty / failure states drawn; the platform strip shown to platform staff and to nobody else (control: the agent).
 *
 * Writes ONLY under W159K2_ARTIFACTS (default: os.tmpdir()/wave159-k2-ux) — never inside the repository.
 * Run (AFTER):  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-k2-render.ts
 * Run (BEFORE): W159K2_ROOT=<base tree> W159K2_LABEL=before …the same command
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { memSupabase } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..")
const ROOT = process.env.W159K2_ROOT || HERE
const LABEL = process.env.W159K2_LABEL || (ROOT === HERE ? "after" : "before")
const OUT = process.env.W159K2_ARTIFACTS || join(tmpdir(), "wave159-k2-ux")
const WORK = join(OUT, `.work-${LABEL}`)
mkdirSync(WORK, { recursive: true })
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 400)}`}`) }
}

// ── server seams (as scripts/wave159-k2-guard.ts): `@/` resolves inside ROOT; session / clients / ledger are fakes ──
const G = globalThis as any
G.__W159K2R = { db: null, ctx: null, authUser: null }
const S = "globalThis.__W159K2R"
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/server": `export async function createClient() { const s = ${S}; return { auth: { getUser: async () => ({ data: { user: s.authUser }, error: null }) }, from: (t) => s.db.from(t) } }`,
  "@/lib/supabase/service": `export function createServiceClient() { const s = ${S}; return { from: (t) => s.db.from(t) } }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext() { return ${S}.ctx }`,
  "@/lib/kernel/action-ledger": `export async function ledgerSessionAction(meta, fn) { return fn() }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const resolveAlias = (spec: string): string | null =>
  spec.startsWith("@/components/") ? aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)
  : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    // The "decision" scenario drives the REAL arbiter, whose decision row is written by the REAL ledger (recordNonAction);
    // only the registry's session wrapper (ledgerSessionAction) stays a fake, as in scripts/wave159-k2-guard.ts.
    if (spec === "@/lib/kernel/action-ledger" && !/\/lib\/marketing\/campaign-registry\.ts$/.test(String(ctx?.parentURL ?? ""))) { const a = aliasPath("lib/kernel/action-ledger"); if (a) return next(pathToFileURL(a).href, ctx) }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = resolveAlias(spec)
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})

// ── FIXTURES — all SIMULATED; names and places are fake ──
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const ref = (bucket: string, path: string) => `docref://${bucket}/${path}`
const FUTURE = "2099-01-15T15:00:00.000Z", PAST = "2026-01-10T15:00:00.000Z"
function tenantDb() {
  return memSupabase({
    brokerages: [{ id: "bA", plan_tier: "brokerage", website: null }, { id: "bE", plan_tier: "brokerage", website: null }],
    users: [
      { id: "uA", brokerage_id: "bA", user_type: "agent", first_name: "Avery", last_name: "Brooks", team_id: null, location_id: null, platform_role: null },
      { id: "uAdmin", brokerage_id: "bA", user_type: "broker_owner", first_name: "Jordan", last_name: "Lee", team_id: null, location_id: null, platform_role: null },
      { id: "uE", brokerage_id: "bE", user_type: "agent", first_name: "Riley", last_name: "Park", team_id: null, location_id: null, platform_role: null },
      // a platform marketing staffer who also holds a seat in a brokerage (so the tenant board has rows to show them)
      { id: "uStaff", brokerage_id: "bA", user_type: "broker_owner", first_name: "Morgan", last_name: "Hale", team_id: null, location_id: null, platform_role: "marketing", email: "staff@example.test" },
    ],
    agents: [
      { id: "agA", user_id: "uA", brokerage_id: "bA", team_id: null, location_id: null, is_active: true },
      { id: "agE", user_id: "uE", brokerage_id: "bE", team_id: null, location_id: null, is_active: true },
    ],
    marketing_campaigns: [
      { id: U(20), brokerage_id: "bA", agent_user_id: "uA", campaign_name: "Spring sellers (sample)", visibility_scope: "agent", status: "live", budget_total: 1500, budget_spent: 420, created_at: "2026-03-01T00:00:00Z" },
      { id: U(21), brokerage_id: "bA", agent_user_id: "uAdmin", campaign_name: "Brokerage open houses (sample)", visibility_scope: "brokerage", status: "live", budget_total: 4000, budget_spent: 1250, created_at: "2026-02-01T00:00:00Z" },
      { id: U(23), brokerage_id: null, agent_user_id: null, campaign_name: "Platform launch (sample)", visibility_scope: "platform", status: "live", created_at: "2026-01-01T00:00:00Z" },
      { id: U(24), brokerage_id: null, agent_user_id: null, campaign_name: "Platform webinar (sample)", visibility_scope: "platform", status: "draft", created_at: "2026-01-02T00:00:00Z" },
    ],
    email_campaigns: [
      { id: U(1), brokerage_id: "bA", created_by: "uA", campaign_name: "March market letter", subject_line: "What sold near Example Park", status: "sent", sent_at: "2026-03-02T15:00:00Z", delivered_count: 412, recipient_count: 430, open_rate: 41.2, created_at: "2026-03-01T00:00:00Z" },
      { id: U(2), brokerage_id: "bA", created_by: "uA", campaign_name: "Open house reminder", subject_line: "See you Sunday at 12 Sample Ln", status: "sent", sent_at: "2026-03-05T15:00:00Z", delivered_count: 0, created_at: "2026-03-04T00:00:00Z" },
      { id: U(3), brokerage_id: "bA", created_by: "uA", campaign_name: "Spring buyer guide", subject_line: "Your buying plan", status: "scheduled", send_date: FUTURE, created_at: "2026-03-06T00:00:00Z" },
      { id: U(4), brokerage_id: "bA", created_by: "uA", campaign_name: "Rate update", subject_line: "Rates this week", status: "sending", send_date: PAST, created_at: "2026-01-09T00:00:00Z" },
      { id: U(5), brokerage_id: "bA", created_by: "uA", campaign_name: "Holiday hours", subject_line: "We are closed Monday", status: "draft", created_at: "2026-03-09T00:00:00Z" },
    ],
    social_posts: [
      { id: U(6), brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Closing costs, explained in one minute", platform: "facebook", status: "published", approval_status: "approved", external_post_id: "fb_778", published_at: "2026-03-04T10:00:00Z", created_at: "2026-03-03T00:00:00Z" },
      { id: U(7), brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Three things buyers ask first", platform: "instagram", status: "published", approval_status: "approved", external_post_id: "ig_55", published_at: "2026-03-06T10:00:00Z", created_at: "2026-03-05T00:00:00Z" },
      { id: U(8), brokerage_id: "bA", agent_id: "agA", user_id: "uA", content: "Is now a good time to sell?", platform: "linkedin", status: "published", approval_status: "approved", created_at: "2026-03-05T00:00:00Z" },
    ],
    social_publish_log: [
      { id: U(40), brokerage_id: "bA", social_post_id: U(6), publish_status: "failed", error_message: "token expired", created_at: "2026-03-04T09:00:00Z" },
      { id: U(41), brokerage_id: "bA", social_post_id: U(6), publish_status: "published", external_post_id: "fb_778", published_at: "2026-03-04T10:00:00Z", created_at: "2026-03-04T10:00:00Z" },
    ],
    direct_mail_campaigns: [
      { id: U(10), brokerage_id: "bA", created_by: "uA", agent_id: "agA", campaign_name: "Just-sold postcard", status: "mailed", mail_format: "postcard", lob_order_id: "lob_sample", proof_url: ref("marketing-proofs", "bA/just-sold.pdf"), pieces_mailed: 250, created_at: "2026-03-02T00:00:00Z" },
    ],
    ai_video_projects: [
      { id: U(11), brokerage_id: "bA", agent_id: "agA", title: "Closing costs explained", status: "completed", approval_status: "approved", video_url: ref("agent-videos", "bA/closing-costs.mp4"), thumbnail_url: ref("agent-videos", "bA/closing-costs.jpg"), marketing_campaign_id: U(20), created_at: "2026-03-03T00:00:00Z" },
      { id: U(12), brokerage_id: "bA", agent_id: "agA", title: "Spring market minute", status: "generating", created_at: "2026-03-08T00:00:00Z" },
      { id: U(13), brokerage_id: "bA", agent_id: "agA", title: "Anniversary reel", status: "failed", error_message: "provider render error", created_at: "2026-03-07T00:00:00Z" },
    ],
    marketing_assets: [
      { id: U(17), brokerage_id: "bA", agent_user_id: "uA", asset_type: "image", asset_name: "Open house sign", approval_status: "pending", visibility_scope: "agent", created_at: "2026-03-02T00:00:00Z" },
    ],
    manager_signals: [
      { id: U(50), brokerage_id: "bA", entity_id: U(11), from_manager: "asset_manager", to_manager: "campaign_orchestrator", signal_type: "video_ready", status: "open", message: "The render finished and is ready to send.", created_at: "2026-03-03T12:00:00Z" },
    ],
    agent_action_ledger: [
      { id: U(51), brokerage_id: "bA", subject_id: U(7), action: "marketing.social_post.publish", status: "executed", outcome: "published", actor_manager_key: "campaign_orchestrator", created_at: "2026-03-06T10:00:00Z" },
    ],
    platform_social_drafts: [{ id: U(60), status: "draft" }, { id: U(61), status: "draft" }, { id: U(62), status: "approved" }, { id: U(63), status: "posted" }],
  }, { uuidIds: true, stampCreatedAt: true })
}

type Scenario = { key: string; who: string; user: string | null; click?: string; prepare?: (db: any) => Promise<void>; expect: (t: PageFacts) => Array<[string, boolean, unknown?]> }

// G159-13 (wave 159 resume): one property-alert run for one person, then the REAL arbiter's decision about that person
// (lib/ai-isa/followup-arbiter.ts arbitratePlannedTouch over the closed menu; the MODEL is SIMULATED; the decision row is
// the one the REAL ledger writes, carrying the REAL next_action/v1 record). Nothing here is hand-shaped as a ledger row.
const CP = U(70), PA = U(80), PAL = U(81)
async function prepareDecision(db: any) {
  const seed = async (table: string, rows: Record<string, unknown>[]) => { const { error } = await db.from(table).insert(rows); if (error) throw new Error(`seed ${table}: ${error.message}`) }
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
  await seed("contacts", [{ id: CP, brokerage_id: "bA", agent_id: "agA", email: "p070@example.test", email_opt_out: false, email_unsubscribed: false, phone: "+15125550100", tcpa_consent: true, sms_opt_out: false, phone_opt_out: false, call_stop_flag: false, dnc_status: false, direct_mail_opt_out: false, opt_out_channels: [], has_login: false }])
  await seed("property_alerts", [{ id: PA, brokerage_id: "bA", agent_user_id: "uA", contact_id: CP, is_active: true, alert_name: "Two-bed near the beach" }])
  await seed("property_alert_delivery_log", [{ id: PAL, brokerage_id: "bA", alert_id: PA, contact_id: CP, channels_used: ["email"], properties_matched: 3, properties_sent: 2, error_message: null, created_at: at(-1) }])
  const arb = await import(pathToFileURL(join(ROOT, "lib/ai-isa/followup-arbiter.ts")).href)
  const policy = (await import(pathToFileURL(join(ROOT, "lib/ai-isa/followup-policy.ts")).href)).platformFollowupPolicy()
  const chosen = { id: "alert_email", verb: "send", channels: ["email"], artifact: { format: "written_message", ref: { table: "property_alert_delivery_log", id: PAL }, readiness: "composed_at_send", playableVia: [], why: "composed at the one send door" }, manager: "shopping_agent", supporting: [], externalDeliveries: 1, why: ["property_alert_match"] }
  const nextAction = arb.nextActionLedgerDetail(arb.resolveNextActionRecord({
    event: { type: "property_alert_match", eventId: PAL, version: 1, at: at(-1), sourceEvidence: "property_alert_match on record", causalParent: null, brokerageId: "bA", recipient: { type: "contact", id: CP }, objective: "property_alert_match" },
    owner: { manager: "shopping_agent", responsibleSeat: "agA", conversationOwner: { owner: "ai", why: "no person is in the conversation" }, supporting: ["campaign_orchestrator"] },
    candidates: [chosen],
    gates: [{ gate: "consent", ok: true, why: "email consent on record", channel: "email" }, { gate: "consent", ok: false, why: "no texting consent for this purpose", channel: "sms" }],
    refused: [], chosen, held: null, decidedBy: "ai", timing: { basis: "evidence_now", localHour: 10, window: null, earliestAt: at(0), reason: "no stated preference" },
    next: { kind: "follow_on", trigger: "send_outcome_unknown", waitsFor: ["send_outcome_unknown", "delivery_failed"], condition: "the send's outcome is confirmed", expectedEvidence: ["provider receipt"], dependencies: [], windowEnd: at(7) },
  }))
  const says = async () => ({ optionId: "alert_email", channel: null, format: null, waitHours: null, rationale: "SIMULATED model: the evidence supports alert_email now.", evidence: ["moment"], confidence: 0.9 })
  const out = await arb.arbitratePlannedTouch(db, { brokerageId: "bA", planner: "saved_home_nudge", subject: { type: "contact", id: CP }, now: new Date(), options: [{ id: "alert_email", kind: "communication", channels: ["email"], why: ["property_alert_match"] }], planned: "alert_email", moment: { key: "property_alert_match", intent: "property alert match" }, policy, nextAction }, { decide: says })
  if (!out?.recorded) throw new Error(`the arbiter did not record its decision: ${JSON.stringify(out?.ledgerError ?? out).slice(0, 200)}`)
}
type PageFacts = { text: string; sw: number; iw: number; video: { src: string | null; controls: boolean } | null; pdf: string | null; platformStrip: boolean; smallTargets: string[]; decision: string | null
  /** "Approval and next steps": which rendering is visible at this width (cards below md, the scrolling table from md up). */
  decisions: { n: number; cards: boolean; table: boolean; cardsName: string | null; caption: string | null; tableScrollX: string | null; stepHeights: number[] } | null
  /** the innermost elements whose right edge crosses the viewport (empty when nothing scrolls sideways) */
  overflowers: string[] }
const SEATS: Record<string, { brokerageId: string; userType: string; agentId: string | null }> = {
  uA: { brokerageId: "bA", userType: "agent", agentId: "agA" }, uE: { brokerageId: "bE", userType: "agent", agentId: "agE" }, uStaff: { brokerageId: "bA", userType: "broker_owner", agentId: null },
}
const SCENARIOS: Scenario[] = [
  { key: "overview", who: "an agent, the whole board", user: "uA",
    expect: (f) => [["the platform strip is NOT shown to a tenant agent (control for the staff scenario)", !f.platformStrip], ["the delivery stages are shown with counts", /Delivered\s*\d/.test(f.text) && /Scheduled\s*\d/.test(f.text), f.text.slice(0, 300)]] },
  { key: "video", who: "an agent opening a finished video", user: "uA", click: "Closing costs explained",
    expect: (f) => [["a <video controls> plays the document door's link", !!f.video && f.video.controls && String(f.video.src).startsWith("/api/documents/open?ref="), f.video]] },
  { key: "print-pdf", who: "an agent opening a mailed postcard", user: "uA", click: "Just-sold postcard",
    expect: (f) => [["'Open printable PDF' opens the document door's link", String(f.pdf ?? "").startsWith("/api/documents/open?ref="), f.pdf]] },
  { key: "not-rendered", who: "an agent opening a video still rendering", user: "uA", click: "Spring market minute",
    expect: (f) => [["it says plainly the video is not rendered yet, with no player", /Not rendered yet/.test(f.text) && !f.video, f.video]] },
  { key: "recovered", who: "an agent opening a post that failed and then published", user: "uA", click: "Closing costs, explained in one minute",
    expect: (f) => [["the post reads Recovered and names the failure it recovered from", /Recovered after a failure/.test(f.text) && /First it failed: .+\. Then it went through: /.test(f.text)]] },
  { key: "empty", who: "an agent in a workspace with nothing made yet", user: "uE",
    expect: (f) => [["the empty state says nothing has been made yet and offers a next step", /Nothing has been made yet/.test(f.text) && /Start a piece in the studio/.test(f.text)]] },
  { key: "load-failure", who: "no session (the load fails closed)", user: null,
    expect: (f) => [["the failure state says what happened and offers a way back", /Sign in to see your content/.test(f.text) && /Reload the Command Center/.test(f.text)]] },
  { key: "platform-staff", who: "a platform marketing staffer who also holds a brokerage seat", user: "uStaff",
    expect: (f) => [["the platform strip is shown, labelled platform staff only", f.platformStrip && /Platform staff only/.test(f.text)]] },
  { key: "decision", who: "an agent opening a property alert the arbiter decided on (G159-13)", user: "uA", click: "Property alert", prepare: prepareDecision,
    expect: (f) => [
      ["the arbiter's choice is shown as decision · channel · timing · accountable manager · reason · next REAL trigger",
        !!f.decision && /Decision\s*Send · Written message/.test(f.decision) && /Channel\s*Email\b/.test(f.decision) && /When\s*[^\n]*allowed sending hours/.test(f.decision)
        && /Accountable\s*[A-Z][^\n_]+/.test(f.decision) && !/Accountable\s*not recorded/.test(f.decision) && /Because\s*Property alert match/.test(f.decision)
        && /Then\s*Waits for: the send's outcome is confirmed/.test(f.decision), f.decision],
      ["suppression shows on the choice: the channel it could not use is named, with why", /Not used — Text message: no texting consent/.test(f.decision ?? ""), f.decision],
      ["a video is not offered as the channel (OC-28): the decision's channel row names a delivery channel only", !/Channel\s*[^\n]*video/i.test(f.decision ?? ""), f.decision],
      ["the piece reads as an artifact ('Property alert email') and its purpose ('Property alert') is shown", /Property alert email/.test(f.text) && /Property alert\b/.test(f.text)],
    ] },
]
// 1440 desktop · 820 tablet (just above md = 768) · 390 phone — the widths the coordinator names for this screen (follow-up 2).
const WIDTHS: Array<[number, number]> = [[1440, 900], [820, 1180], [390, 844]]
const MD = 768
let decisionsSeen = 0
const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/
const UUIDISH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const BANNER = "Component render, not a live app — SIMULATED (fake) data"

const BROWSER_STUBS: Record<string, string> = {
  "@/lib/marketing/campaign-registry": `
    const k2 = () => window.__K2
    const later = (v) => new Promise((r) => setTimeout(() => r(v), 20))
    const refused = async () => ({ success: false, error: "Component render — nothing is saved." })
    export const getContentCommandCenter = async () => later(k2().ccc)
    export const listLinkableCampaigns = async () => later(k2().linkable)
    export const getPlatformMarketingSummary = async () => later(k2().platform)
    export const getMarketingDelegations = async () => later({ success: true, canGrantBrokerage: false, teams: [], delegates: [] })
    export const getAgentMarketingDelegations = async () => later({ success: true, principals: [], myPublishAccounts: [], delegatedReview: [] })
    export const getCampaignRegistry = async () => later({ success: true, items: [] })
    export const grantMarketingDelegation = refused, revokeMarketingDelegation = refused, registerCampaignSource = refused
    export const confirmAgentMarketingDelegation = refused, setDelegatedMarketingReview = refused`,
  // every export of the "use server" module is stubbed as a refusal, its NAMES read from the module's stripped source — so a lane
  // that adds an action the studio imports (159S's Design Studio did) cannot break the bundle; one read answers with an empty list
  "@/app/actions/marketing-studio": `
    const refused = async () => ({ success: false, error: "Component render — nothing is saved." })
    export const getDelegatedMarketingWork = async () => ({ success: true, canPrepareFor: [], asPrincipal: [], asTeamLead: [], asOversight: [] })
    ${[...new Set([...stripComments(existsSync(join(ROOT, "app/actions/marketing-studio.ts")) ? readFileSync(join(ROOT, "app/actions/marketing-studio.ts"), "utf8") : "")
      .matchAll(/export\s+async\s+function\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))].filter((n) => n !== "getDelegatedMarketingWork").map((n) => `export const ${n} = refused`).join("\n    ")}`,
  "@/app/actions/lead-magnets-actions": `export const createLeadMagnetAction = async () => ({ success: false, error: "Component render — nothing is saved." })`,
  "next/link": `import { createElement } from "react"; export default function Link({ href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest }) { return createElement("a", { ...rest, href: typeof href === "string" ? href : String(href?.pathname ?? "") }, children) }`,
  "next/navigation": `export const usePathname = () => "/dashboard/marketing/studio"; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }); export const useSearchParams = () => new URLSearchParams("tab=command")`,
}

async function serverData(user: string | null, sc?: Scenario) {
  const db = tenantDb()
  G.__W159K2R.db = db
  if (sc?.prepare) {
    // the decision is made BEFORE the read, by the real doors; a tree that cannot make it is a measured difference, not a crash
    let why: unknown = null
    try { await sc.prepare(db) } catch (e) { why = String((e as Error)?.message ?? e) }
    check(`${LABEL} ${sc.key} — the REAL arbiter recorded its decision on the REAL ledger before the read (model SIMULATED)`, why === null, why)
  }
  const seat = user ? SEATS[user] : null
  G.__W159K2R.ctx = seat ? { isAuthenticated: true, userId: user, agentId: seat.agentId, brokerageId: seat.brokerageId, userType: seat.userType } : { isAuthenticated: false, userId: null, agentId: null, brokerageId: null, userType: null }
  G.__W159K2R.authUser = user ? { id: user, email: `${user}@example.test` } : null
  const reg = await import(pathToFileURL(join(ROOT, "lib/marketing/campaign-registry.ts")).href)
  const ccc = await reg.getContentCommandCenter({ search: null })
  const linkable = typeof reg.listLinkableCampaigns === "function" ? await reg.listLinkableCampaigns() : null
  const platform = typeof reg.getPlatformMarketingSummary === "function" ? await reg.getPlatformMarketingSummary() : null
  return { ccc, linkable, platform }
}

async function bundle(): Promise<string> {
  const esbuild = await import("esbuild")
  const entry = join(WORK, "entry.tsx")
  const comp = join(ROOT, "app/dashboard/marketing/studio/components/content-command-center.tsx")
  writeFileSync(entry, `import { createRoot } from "react-dom/client"
import ContentCommandCenter from ${JSON.stringify(comp)}
createRoot(document.getElementById("k2-root")).render(
  <div className="min-h-screen bg-background"><div className="max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-8"><ContentCommandCenter /></div></div>)
`)
  const out = join(WORK, "bundle.js")
  await esbuild.build({
    entryPoints: [entry], bundle: true, outfile: out, format: "iife", platform: "browser", jsx: "automatic", logLevel: "error",
    nodePaths: [join(ROOT, "node_modules"), join(HERE, "node_modules")], define: { "process.env.NODE_ENV": '"production"' }, minify: false,
    plugins: [{
      name: "k2-alias",
      setup(b: any) {
        b.onResolve({ filter: /.*/ }, (a: any) => {
          if (BROWSER_STUBS[a.path] !== undefined) return { path: a.path, namespace: "k2-stub" }
          const p = resolveAlias(a.path)
          return p ? { path: p } : undefined
        })
        b.onLoad({ filter: /.*/, namespace: "k2-stub" }, (a: any) => ({ contents: BROWSER_STUBS[a.path], loader: "js", resolveDir: ROOT }))
      },
    }],
  })
  return out
}

const PLACEHOLDER = (label: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#1f3a5f"/><text x="320" y="170" font-family="sans-serif" font-size="26" fill="#ffffff" text-anchor="middle">SAMPLE ${label}</text><text x="320" y="210" font-family="sans-serif" font-size="16" fill="#c7d2e0" text-anchor="middle">fake placeholder — component render</text></svg>`

async function main() {
  console.log(`WAVE 159 · 159K2 render — ${LABEL.toUpperCase()} from ${ROOT === HERE ? "this tree" : ROOT}\n  output: ${OUT}`)
  check("POSITIVE CONTROL: the visible-text detector flags a snake_case key and a uuid, and passes a sentence", SNAKE.test("email_campaigns") && UUIDISH.test(U(3)) && !SNAKE.test("Sent, no delivery receipt yet") && !UUIDISH.test("Sent, no delivery receipt yet"))
  const js = await bundle()
  const jsText = readFileSync(js, "utf8")
  console.log(`  · bundled the real component: ${(jsText.length / 1024).toFixed(0)} KB`)

  // the tree's REAL stylesheet, compiled against every class-like token the bundle carries (Tailwind ignores the rest)
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  const candidates = new Set<string>(jsText.match(/[^\s"'`{}();,<>\\]+/g) ?? [])
  // follow-up 2: that split cuts arbitrary values at "(" "," ")" — lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] was never
  // compiled, so every render stacked the lg two-column layout the app really shows. A whitespace/quote-only pass keeps them whole.
  for (const t of jsText.match(/[^\s"'`\\]+\]/g) ?? []) if (t.includes("[")) candidates.add(t.slice(t.search(/[a-z!-]/i)))
  candidates.add("min-h-touch"); candidates.add("text-held") // probes: does the TREE's stylesheet define the tokens (whatever the component uses)
  const css = compiler.build([...candidates])
  writeFileSync(join(WORK, "k2.css"), css)
  check("the tree's real stylesheet compiled with its tokens (min-h-touch, held)", /\.min-h-touch\s*\{/.test(css) && /--held/.test(css), css.length)

  const ORIGIN = "http://ux.wave159k2.test"
  const pages: Record<string, string> = {}
  for (const s of SCENARIOS) {
    const data = await serverData(s.user, s)
    const json = JSON.stringify(data).replace(/</g, "\\u003c")
    pages[s.key] = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${LABEL} · ${s.key} — component render</title><link rel="stylesheet" href="/__k/k2.css">`
      // next/font serves Geist in the app; offline, the declared "Geist Fallback" face is mapped to a local sans, as next/font does
      + `<style>@font-face{font-family:"Geist Fallback";src:local("Arial"),local("Liberation Sans"),local("DejaVu Sans")}</style></head>`
      + `<body class="bg-background text-foreground"><p id="k2-banner" role="note" style="margin:0;padding:8px 16px;background:#4b1d6b;color:#fff;font:600 12px/1.4 system-ui,sans-serif;text-align:center">${BANNER} · ${LABEL.toUpperCase()} · ${s.who}</p>`
      + `<div id="k2-root"></div><script>window.__K2 = ${json}</script><script src="/__k/bundle.js"></script></body></html>`
    console.log(`  · ${s.key}: ${data.ccc?.rows?.length ?? 0} rows from the real door (${data.ccc?.success ? "success" : `refused: ${data.ccc?.error}`}); platform view ${data.platform ? (data.platform.visible ? "visible" : "hidden") : "absent in this tree"}`)
  }

  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname === "/__k/k2.css") return r.fulfill({ status: 200, contentType: "text/css", body: css })
    if (u.pathname === "/__k/bundle.js") return r.fulfill({ status: 200, contentType: "text/javascript", body: jsText })
    if (u.pathname.startsWith("/__k/page/")) return r.fulfill({ status: 200, contentType: "text/html", body: pages[u.pathname.slice(10)] ?? "<p>missing</p>" })
    if (u.pathname === "/api/documents/open") {
      const refParam = u.searchParams.get("ref") ?? ""
      if (/\.(jpe?g|png)$/i.test(refParam)) return r.fulfill({ status: 200, contentType: "image/svg+xml", body: PLACEHOLDER("POSTER") })
      return r.fulfill({ status: 204, body: "" })
    }
    return r.fulfill({ status: 200, contentType: "text/html", body: `<p>${u.pathname}</p>` })
  }

  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const shots: string[] = []
  try {
    for (const s of SCENARIOS) {
      console.log(`\n── ${s.key} (${s.who}) ──`)
      for (const [w, h] of WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" })
        const page = await ctx.newPage()
        const errors: string[] = []
        page.on("pageerror", (e: Error) => errors.push(e.message))
        await page.route("**/*", serve)
        await page.goto(`${ORIGIN}/__k/page/${s.key}`)
        await page.waitForFunction(() => (document.getElementById("k2-root")?.childElementCount ?? 0) > 0 && !/Loading your content/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => null)
        await page.waitForTimeout(400)
        if (s.click) {
          const btn = page.locator("button", { hasText: s.click }).first()
          if (await btn.count()) { await btn.click(); await page.waitForTimeout(250) }
          else errors.push(`no button carries "${s.click}"`)
        }
        const facts: PageFacts = await page.evaluate(() => {
          const root = document.getElementById("k2-root") as HTMLElement
          const se = document.scrollingElement as HTMLElement
          const v = root.querySelector("video") as HTMLVideoElement | null
          const pdf = [...root.querySelectorAll("a")].find((a) => /Open printable PDF/.test(a.textContent ?? "")) as HTMLAnchorElement | undefined
          const small = [...root.querySelectorAll("button, a, input, [role=combobox]")].filter((el) => (el as HTMLElement).offsetParent !== null)
            .map((el) => ({ t: (el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 40), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) }))
            .filter((x) => x.h < 24 || x.w < 24).map((x) => `${x.t} (${x.w}×${x.h})`)
          const dc = root.querySelector('[data-testid="ccc-arbiter-choice"]') as HTMLElement | null
          // no NAMED function in here: tsx's keep-names wraps one in __name, which the page does not have
          const sec = root.querySelector('section[aria-labelledby="ccc-decisions"]')
          const cards = sec?.querySelector("ol") ?? null
          const table = sec?.querySelector("table") ?? null
          const [cardsShown, tableShown] = [cards, table].map((el) => !!el && (el as HTMLElement).offsetParent !== null && (el as HTMLElement).getBoundingClientRect().height > 0)
          const decisions = sec && (cards || table) ? {
            n: Math.max(cards?.querySelectorAll(":scope > li").length ?? 0, table?.querySelectorAll("tbody > tr").length ?? 0),
            cards: cardsShown, table: tableShown, cardsName: cards?.getAttribute("aria-label") ?? null,
            caption: table?.querySelector("caption")?.textContent ?? null,
            tableScrollX: table?.parentElement ? getComputedStyle(table.parentElement).overflowX : null,
            stepHeights: [...sec.querySelectorAll("button")].filter((b) => (b as HTMLElement).offsetParent !== null && b.getBoundingClientRect().height > 0).map((b) => Math.round(b.getBoundingClientRect().height)),
          } : null
          // when the page scrolls sideways, NAME what crosses the right edge (the innermost offenders), so a failure explains itself
          const overflowers = se.scrollWidth > window.innerWidth ? [...document.body.querySelectorAll("*")]
            .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && ![...el.children].some((c) => c.getBoundingClientRect().right > window.innerWidth + 1))
            .slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className ?? "").split(/\s+/).slice(0, 6).join(".")} right=${Math.round(el.getBoundingClientRect().right)} "${(el.textContent ?? "").trim().slice(0, 40)}"`) : []
          return { text: root.innerText, sw: se.scrollWidth, iw: window.innerWidth, video: v ? { src: v.getAttribute("src"), controls: v.controls } : null, pdf: pdf?.getAttribute("href") ?? null,
            platformStrip: /Platform staff only/.test(root.innerText), smallTargets: small, decision: dc ? dc.innerText : null, decisions, overflowers }
        })
        const file = join(OUT, `${LABEL}-${s.key}-${w}.png`)
        await page.screenshot({ path: file, fullPage: true })
        shots.push(file)
        const tag = `${LABEL} ${s.key} @${w}`
        check(`${tag} — rendered with no page error`, errors.length === 0, errors)
        check(`${tag} — no sideways scroll (scrollWidth ${facts.sw} ≤ ${facts.iw})`, facts.sw <= facts.iw, { scrollWidth: facts.sw, crossesTheEdge: facts.overflowers })
        const leaks = facts.text.split("\n").filter((l) => SNAKE.test(l) || UUIDISH.test(l))
        check(`${tag} — no snake_case key or uuid in the visible text`, leaks.length === 0, leaks.slice(0, 4))
        check(`${tag} — every visible control is at least 24×24 px (WCAG 2.2 target size)`, facts.smallTargets.length === 0, facts.smallTargets.slice(0, 6))
        if (facts.decisions && facts.decisions.n > 0) {
          // follow-up 2 (ui-wiring-census B1 / R1): ONE list, TWO renderings — cards below md, the table in a scroll container from md up
          const d = facts.decisions
          decisionsSeen++
          check(`${tag} — "Approval and next steps" shows ${w < MD ? "the phone cards, never the table" : "the table inside a horizontal scroll container, never the cards"} (${d.n} decisions)`,
            w < MD ? d.cards && !d.table : d.table && !d.cards && /^(auto|scroll)$/.test(d.tableScrollX ?? ""), d)
          check(`${tag} — both renderings carry the same accessible name (the cards' label is the table's caption)`, !!d.cardsName && d.cardsName === d.caption, { cardsName: d.cardsName, caption: d.caption })
          check(`${tag} — every visible next-step control there is a ≥44 px touch target`, d.stepHeights.length === d.n && d.stepHeights.every((h) => h >= 44), d.stepHeights)
        }
        if (w === 1440) for (const [name, ok, detail] of s.expect(facts)) check(`${tag} — ${name}`, ok, detail)
        await ctx.close()
      }
    }
  } finally { await browser.close() }
  // POSITIVE CONTROL for the layout checks above: they are vacuous unless some scenario actually has decisions at every width
  check(`${LABEL} — the decisions layout was judged at all three widths in at least one scenario (not vacuous)`, decisionsSeen >= WIDTHS.length, decisionsSeen)

  console.log(`\n  · ${shots.length} screenshots → ${OUT} (${LABEL}-<scenario>-<width>.png)`)
  console.log(`\nNOT RUN (said plainly): Next.js; the studio shell and the PDF / calculator studios that share the Command tab; a signed-in
session; the live database; the document door (placeholder images answer its links); every write (refused by the stub).`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_K2_RENDER_PASS" : "WAVE159_K2_RENDER_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_K2_RENDER_FAIL`); process.exit(1) })
