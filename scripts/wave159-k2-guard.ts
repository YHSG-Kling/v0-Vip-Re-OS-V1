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
 *   §9 THE 159K2 FOLLOW-UP (G159-13 closed by code): the three triggers left undriven, each event → decision → content →
 *      approval → provider (SIMULATED) → receipt → response → next-action-or-recover through the REAL doors — (A) a REPEATED
 *      PORTAL QUESTION crossing the 3-asker floor into an education piece; (B) a HOT TREND from lane 159G's topic pool, refused
 *      once by the platform and recovered through the retry door; (C) MEASURED PERFORMANCE against the tenant's own 28-day
 *      baseline re-arbitrating the next step (a winner refreshed once, never a refresh of a refresh). CANARY 5's SEND half: a
 *      compliance officer approves AND sends an authorized campaign from the Command Center through lane 159A3's doors
 *      (withComplianceWrite); CANARY 6: no ungranted seat approves through any door. ONE channel vocabulary (CLAUDE.md §6):
 *      the catalog's channel words derive from the shell's CHANNEL_LABEL, tombstoned. NO PHANTOM FOLLOW-ON: every "Waits for"
 *      names a trigger whose writer exists (stripped source, positive control).
 *   §9g FOLLOW-UP 2 — HANDED OVER IS NOT DELIVERED: after a SIMULATED SendGrid hand-over the campaign reads "Handed to the mail
 *      provider — delivery not confirmed yet" and no delivered number is written; through the REAL SendGrid event webhook, the
 *      REAL ledger and the REAL roll-up (lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery) a bounce never counts,
 *      a delivery event reads "Delivered (provider confirmed)", a replay counts once, another tenant's claim changes nothing.
 *   §9h FOLLOW-UP 2 — ONE CAMPAIGN-TYPE VOCABULARY: the creators' accepted set IS the generated cache's; every live value is
 *      accepted, "listing" is refused in words with the list before anything is written (kernel and Studio doors, driven), the
 *      database's own refusal is read; positive control: the finder sees a hardcoded list that disagrees with the cache.
 *   §9i FOLLOW-UP 3 — THE PICKERS OFFER ONLY WHAT THE DOOR ACCEPTS: the door's set IS the cache's array object; both Studio
 *      campaign-type pickers import it, build their options from it, offer nothing else, preselect nothing refused, label in plain
 *      English, and show a legacy stored type read-only in words (stripped source; planted positive controls).
 *   §9j FOLLOW-UP 3 — HANDED OVER IS NOT DELIVERED, in the newsletter analytics and the topic ROI brief, driven: one handed-over,
 *      unconfirmed message reads delivered 0 and "Sent, delivery not yet confirmed" (rates withheld); another tenant's claim and a
 *      bounce change nothing; a confirmation counts once; a refused read is a refusal, never a zero.
 * SIMULATED throughout: scripts/in-memory-supabase.ts; no network, no provider, no model, no live database. Writes nothing to the repo.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
import { bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"
// PROOF REACH (lane 159U): this guard loads lib/marketing/content-catalog.ts at runtime (load() below), so the static import graph cannot see it; this
// erased type-only import states the dependency (no runtime effect) so scripts/opposite-missing-census.ts counts CATALOG_CHANNEL_LABEL as read by a proof.
import type {} from "../lib/marketing/content-catalog"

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
G.__W159K2 = { db: null, svcReads: [] as string[], ctx: null, authUser: null, ledger: [] as any[],
  // §9 (SIMULATED provider + bus): every e-mail the sender handed to "the provider", every social publish, every kernel event
  dispatched: [] as any[], dispatchMode: "ok", published: [] as string[], publishMode: "ok", kernelEvents: [] as any[], modelCalls: 0 }
const S = "globalThis.__W159K2"
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){} } } export async function headers(){ return new Map() }",
  "@/lib/supabase/server": `export async function createClient() { const s = ${S}; return { auth: { getUser: async () => ({ data: { user: s.authUser }, error: null }) }, from: (t) => s.db.from(t) } }`,
  // the service client IS the in-memory world (every property passes through — .rpc, .tables); `from` is counted
  "@/lib/supabase/service": `export function createServiceClient() { const s = ${S}; return new Proxy(s.db, { get: (t, k) => k === "from" ? (tb) => { s.svcReads.push(tb); return t.from(tb) } : t[k] }) }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext() { const s = ${S}; s.ctxAsked = (s.ctxAsked || 0) + 1; return s.ctx }`,
  "@/lib/kernel/action-ledger": `export async function ledgerSessionAction(meta, fn) { ${S}.ledger.push(meta); return fn() }`,
}
// §9 — stubs bound to ONE importer (the parent module), so no earlier section's graph changes: the provider, the model, the bus
// and the cron plumbing are SIMULATED; every door, gate, ledger and reader between them is the real code.
const SIM_NO_MODEL = "throw new Error('SIMULATED: no model in this guard')"
const SCOPED: Array<[RegExp, string, string]> = [
  // dispatchMode "sendgrid" (§9g, follow-up 2): the SIMULATED provider reports a SendGrid hand-over, and — exactly as the real
  // dispatchEmail does for a SendGrid-carried success (pinned from stripped source in §9g) — opens the PENDING outcome claim through
  // the REAL ledger, naming the entity the REAL emailClaimEntity derives (absent at base → the plain per-message entity).
  [/\/lib\/marketing\/email-campaign-sender\.ts$/, "@/lib/providers/dispatch", `export async function dispatchEmail(p){ const s = ${S}; const rec = { to: p.to, from: p.from, subject: p.subject, campaignId: p.metadata && p.metadata.campaign_id, purpose: p.channelPurpose, messageId: null }; s.dispatched.push(rec); if (s.dispatchMode === "refuse") return { success: false, providerKey: "simulated", error: "SIMULATED provider refusal" }; if (s.dispatchMode === "sendgrid") { rec.messageId = "sgsim" + s.dispatched.length; const L = await import("@/lib/outcomes/reconciliation-ledger"); const R = await import("@/lib/outcomes/reconciliation"); const e = typeof R.emailClaimEntity === "function" ? R.emailClaimEntity(p) : { entityType: "email", entityId: null }; rec.claim = await L.recordOutcomeClaim({ brokerageId: p.brokerageId, channel: "email", providerRef: rec.messageId, claimedStatus: "processed", ...e, contactId: p.contactId ?? null, leadId: p.leadId ?? null, claimedByManager: "campaign_orchestrator" }); return { success: true, providerKey: "sendgrid", messageId: rec.messageId } } rec.messageId = "sim-" + s.dispatched.length; return { success: true, providerKey: "simulated", messageId: rec.messageId } } export async function dispatchSms(){ return { success: false, providerKey: "simulated", error: "not in this guard" } }`],
  [/\/lib\/marketing\/email-campaign-sender\.ts$/, "@/lib/kernel/notification-engine", `export async function processKernelEvent(e){ ${S}.kernelEvents.push(e); return { ok: true } }`],
  [/\/app\/actions\/email-campaigns\.ts$/, "@/lib/billing/billing-access", "export async function mayUseFeature(){ return { allowed: true, reason: null } }"],
  [/\/app\/actions\/email-campaigns\.ts$/, "@/lib/ai/models", `export async function generateTextRouted(){ ${SIM_NO_MODEL} }`],
  [/\/app\/actions\/email-campaigns\.ts$/, "@/app/actions/ai-content-generation", `export async function generateEmail(){ ${SIM_NO_MODEL} }`],
  [/\/app\/actions\/social-media-automation\.ts$/, "@/lib/ai", `export async function generateAIResponse(){ ${SIM_NO_MODEL} }`],
  [/(\/app\/actions\/social-media-automation\.ts|\/publish-social-posts\/route\.ts)$/, "@/lib/kernel/emit", `export async function emitKernelEvent(e){ const s = ${S}; s.kernelEvents.push(e); return { lifecycleEventId: "sim-" + s.kernelEvents.length, error: null } } export function asWriteResult(r){ return { data: { id: r.lifecycleEventId }, error: null } }`],
  [/(\/content-command\/route\.ts|\/publish-social-posts\/route\.ts|\/sendgrid-events\/route\.ts)$/, "next/server", "export const NextResponse = { json: (b, i) => ({ status: (i && i.status) || 200, body: b, json: async () => b }) }; export class NextRequest {}"],
  // §9h: the kernel campaign creator's bus is SIMULATED (the creator, its vocabulary and its insert are real)
  [/\/lib\/kernel\/marketing\.ts$/, "@/lib/kernel/notification-engine", `export async function processKernelEvent(e){ ${S}.kernelEvents.push(e); return { ok: true } }`],
  [/\/publish-social-posts\/route\.ts$/, "@/app/actions/cron-kernel", "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'sim-ctx' } } } export async function recordCronStartAction(){ return { success: true } } export async function recordCronSuccessAction(){ return { success: true } } export async function recordCronFailureAction(){ return { success: true } }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/cron-auth", "export const verifyCronAuth = () => null"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/social/publisher", `export async function publishToSocialPlatform(a, l){ const s = ${S}; s.published.push(String((l && l.postId) || 'post')); if (s.publishMode === 'refuse') return { success: false, error: 'SIMULATED provider refusal: the page token expired' }; return { success: true, externalPostId: 'sim-ext-' + s.published.length } }`],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/kernel/brand-compliance", "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/social/assemble-disclosures", "export async function assembleSocialDisclosures(){ return { lines: [] } } export function appendDisclosures(c){ return c }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/security/secret-crypto", "export function decryptSecret(v){ return v } export function decryptSecretFields(o){ return o }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/video/youtube-publish", "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } } export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private', detail: '' } } export async function recordYouTubePublishOnAsset(){ return { ok: true } }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/agents/asset-manager-actions", "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }"],
  [/\/publish-social-posts\/route\.ts$/, "@/lib/marketing/humanize-final", "export async function recordDoorPublication(){ return { ok: true } }"],
  // §9j (follow-up 3): the newsletter analytics reader is driven for real; this file's model, bus, billing and brand gates are
  // SIMULATED (the analytics path never reaches them)
  [/\/app\/actions\/ai-newsletter\.ts$/, "@/lib/kernel/notification-engine", `export async function processKernelEvent(e){ ${S}.kernelEvents.push(e); return { ok: true } }`],
  [/\/app\/actions\/ai-newsletter\.ts$/, "@/lib/ai/generate", `export function bookedGenerateObject(){ return async () => { ${SIM_NO_MODEL} } }`],
  [/\/app\/actions\/ai-newsletter\.ts$/, "@/lib/ai/resolve-model", "export function resolveModel(m){ return m }"],
  [/\/app\/actions\/ai-newsletter\.ts$/, "@/lib/billing/billing-access", "export async function mayUseFeature(){ return { allowed: true, reason: null } }"],
  [/\/app\/actions\/ai-newsletter\.ts$/, "@/lib/kernel/brand-compliance", "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }"],
]
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    for (const [p, s, c] of SCOPED) if (s === spec && p.test(parent)) return { url: dataUrl(c), shortCircuit: true }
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
  // 159K2 follow-up 2: delivered_count is the mail provider's CONFIRMED count (§9g drives who writes it), and the words say so.
  check("POSITIVE CONTROL: an email the provider CONFIRMS delivered (412 of 430) reads 'Delivered (provider confirmed)', the evidence quoting the provider's count and the measured opens",
    stage(emDeliv) === "delivered" && emDeliv?.lifecycle?.label === "Delivered (provider confirmed)" && /delivery events confirm 412 of 430 messages delivered/.test(emDeliv?.lifecycle?.evidence ?? "") && /Opened by 41\.2% of those sent/.test(emDeliv?.lifecycle?.evidence ?? ""), emDeliv?.lifecycle)
  check("an email handed over with NO delivery event reads 'Handed to the mail provider — delivery not confirmed yet' (stage sent) — never delivered",
    emDeliv && stage(emAcc) === "sent" && emAcc?.lifecycle?.label === "Handed to the mail provider — delivery not confirmed yet" && /Delivery is not confirmed yet: no delivery event from the mail provider has arrived/.test(emAcc?.lifecycle?.evidence ?? ""), emAcc?.lifecycle)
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
  // The ONE capability gate (lib/auth/platform-guard.ts:requirePlatformCapability — wave 159 QZ lane QP merged the duplicate
  // lib/platform/require-capability.ts onto it) consults the superadmin override table before it answers a non-superadmin, because
  // an override can GRANT a capability the code map withholds. That read is the gate deciding, not campaign data being read.
  check("a platform staffer without the marketing capability (support) gets { visible: false } and no campaign data is read (only the capability gate's own override table)",
    support.out?.visible === false && support.reads.every((t) => t === "platform_role_capability_overrides"), support)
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
  // round QZ pass 2 (lane FQ2): step 06 was renamed "Send receipts" → "Handed off" (it counted a production record as "a receipt"
  // beside the strip's "Delivered 0"); the pin reads step 06 by its number — same assertion on the same sentence
  const sendText = (comp.match(/n: "06", step: "[^"]+", what: "([^"]+)"/) ?? [])[1] ?? ""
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
  await section9(cat)

  console.log(`
BLIND SPOTS (published): the reader is driven over an in-memory tenant (scripts/in-memory-supabase.ts), not the live database;
only the sources seeded here (email, social + publish log, mail, video, assets, ledger, signals) are exercised for stages — the
other catalog sources reach the RULE check only through their own mapping at read time; a provider that records a failure
somewhere other than a receipt the catalog reads (e.g. a webhook table the catalog does not join) cannot produce "recovered";
the UI checks read stripped source, not a rendered page — the rendered proof is scripts/wave159-k2-render.ts (screenshots).
§9 (SIMULATED — the ceiling is PASS—CODE): the e-mail provider (dispatchEmail), the social publisher, the model, the kernel bus,
the cron plumbing (run context, auth, disclosures, brand check, token decryption, YouTube, topic media, the cron's publication
record — the sender's humanize-final preflight runs REAL) and the billing entitlement
on the campaign send are stand-ins — the consent gate inside dispatchEmail is NOT exercised here (its own guards hold it); the
customer-question READER is replayed by a seam over in-memory chat rows because the in-memory client does not join the
chat_sessions!inner embed (its select + filters are pinned from stripped source instead); the office claim that names a topic's
sender is seeded in the shape logTopicUses writes it (lib/content-intel/performance-aggregator.ts), not produced by a picker run; "measured" engagement is a seeded social_media_analytics row + baseline row,
not a platform sync; live there is nothing to read back (LIVE READ 2026-12-07T19:57Z: email_campaigns 0, content_topic_bank 0,
social_publish_log 0, social_media_analytics 0, 28-day baselines 0, chat_messages 0, compliance send/approve records 0; social_posts
3 with no publish receipt), so no flow here ran against real data — PASS—CODE (SIMULATED) is the ceiling.
§9g (follow-up 2 — the former FINDING, now held): the sender no longer writes delivered_count; only the provider roll-up does,
from the SendGrid webhook. BLIND SPOTS: the provider's events are the REAL webhook driven with SIMULATED payloads (no signature
from SendGrid, no network); the claims are opened by a SIMULATED dispatch that mirrors the real claim block (pinned from stripped
source), not by dispatchEmail itself; the in-memory client returns rows, not a head count, so the roll-up's count runs through
its row-count arm here (PostgREST returns the exact head count); only SendGrid-carried messages ever open a claim, so a campaign
sent from an agent's connected mailbox stays "handed over" — true, and unmeasurable here; the handed-over number is DERIVED from
the ledger until OWNER SQL PACKET m1360 (NOT APPLIED) gives it a column; live there is nothing to read back (email_campaigns 0).
§9h: the vocabulary is the generated cache (scripts/check-vocabularies.ts, generated 2026-12-03), not a live read in this run;
live marketing_campaigns holds 0 rows (LIVE READ 2026-12-07T20:19:24Z), so no stored legacy spelling exists to map; the hardcoded-
list finder reads string-literal unions and *CAMPAIGN_TYPE(S) arrays on the three creator doors — a list built another way (a
computed array, a JSX picker) is not judged by it, and the two pickers that still offer refused words are reported, not asserted.`)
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
  // WAVE 159 (round Y, lane Y1B — G159-N05, owner 2026-12-09 "one chapter about every other day"): the scheduled rows are the
  // CHAPTER MESSAGES (about four in eight days); every other section rides inside one of them, named on its row. Held no weaker:
  // every section is in a chapter scheduled before the appointment, never two chapters on one tick (nor on one day).
  const covers44 = new Map(scheduled.map((p) => [p.section_key, (p.body?.plan?.chapter?.covers ?? []) as string[]]))
  check("CANARY 44 · APPOINTMENT PREP: with an 8-day runway every chapter is scheduled BEFORE the appointment, never two on one tick",
    plan.length >= 5 && scheduled.length >= 3 && plan.every((p) => p.status === "scheduled" || (p.body?.plan?.state === "carried_in_chapter" && (covers44.get(p.body?.plan?.chapter?.lead_key) ?? []).includes(p.section_key)))
      && scheduled.every((p) => Date.parse(p.scheduled_for) < Date.parse(at(8))) && new Set(scheduled.map((p) => p.scheduled_for)).size === scheduled.length && new Set(scheduled.map((p) => p.scheduled_for.slice(0, 10))).size === scheduled.length,
    plan.map((p) => `${p.section_key}:${p.status}`))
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
  check("SUPPRESSION ACROSS ALL CHANNELS shows on the opted-out person's piece: 'Stop this series', every channel named, nothing promised", haltRow?.arbiterChoice?.verb === "Stop this series" && ["Email", "Text message", "Direct mail", "Phone call"].every((w) => (haltRow?.arbiterChoice?.heldChannels ?? []).some((h: string) => h.startsWith(w))) && /Nothing follows/.test(haltRow?.arbiterChoice?.next ?? ""), haltRow?.arbiterChoice)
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

// ══ §9 · THE 159K2 FOLLOW-UP — the three undriven triggers end to end, canary 5's SEND half + canary 6, and ONE channel vocabulary ══
const quiet9 = async (fn: () => Promise<any>): Promise<any> => { const w = console.warn, l = console.log, e = console.error, i = console.info; console.warn = console.log = console.error = console.info = () => {}; try { return await fn() } finally { console.warn = w; console.log = l; console.error = e; console.info = i } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// uuid-shaped ids throughout (the doors validate them)
const K = {
  bA: U(421), bB: U(422), uA: U(401), uOther: U(402), uAdmin: U(403), uComp: U(404), uComp2: U(405), uCompB: U(406), uB: U(407),
  agA: U(411), agOther: U(412), agB: U(413), ACC: U(431), MS: U(432), L1: U(441), L2: U(442),
}
type Seat = { userId: string; agentId: string | null; brokerageId: string; userType: string }
const seatOf: Record<string, Seat> = {
  uA: { userId: K.uA, agentId: K.agA, brokerageId: K.bA, userType: "agent" },
  uOther: { userId: K.uOther, agentId: K.agOther, brokerageId: K.bA, userType: "agent" },
  uAdmin: { userId: K.uAdmin, agentId: null, brokerageId: K.bA, userType: "broker_owner" },
  uComp: { userId: K.uComp, agentId: null, brokerageId: K.bA, userType: "compliance_officer" },
  uComp2: { userId: K.uComp2, agentId: null, brokerageId: K.bA, userType: "compliance_officer" },
  uCompB: { userId: K.uCompB, agentId: null, brokerageId: K.bB, userType: "compliance_officer" },
  uB: { userId: K.uB, agentId: K.agB, brokerageId: K.bB, userType: "agent" },
}
/** the session IS this seat (getAgentContext and the server client's auth user — never a body field) */
const actAs = (s: Seat) => { G.__W159K2.ctx = { isAuthenticated: true, ...s }; G.__W159K2.authUser = { id: s.userId, email: null, user_metadata: {}, app_metadata: {} } }
const person9 = (id: string, b: string, userType: string, extra: Record<string, unknown> = {}) =>
  ({ id, brokerage_id: b, user_type: userType, status: "active", deleted_at: null, platform_role: null, location_id: null, team_id: null, first_name: userType === "agent" ? "Avery" : "Robin", last_name: "Seat", email: null, ...extra })
const LEDGER_OPTS = { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }

/** ONE office tenant with a connected Facebook page (the topic-loop flows A–C) */
function flowWorld() {
  return memSupabase({
    subscriptions: [{ brokerage_id: K.bA, status: "active" }, { brokerage_id: K.bB, status: "active" }],
    brokerages: [{ id: K.bA, plan_tier: "brokerage", status: "active", state: "fl", name: "Harbour Realty" }, { id: K.bB, plan_tier: "brokerage", status: "active", state: "fl", name: "Other Realty" }],
    users: [person9(K.uA, K.bA, "agent", { first_name: "Avery", last_name: "Brooks", email: "avery@harbour-realty.test" }), person9(K.uB, K.bB, "agent", { first_name: "Casey", last_name: "Nguyen" })],
    agents: [{ id: K.agA, user_id: K.uA, brokerage_id: K.bA, team_id: null, location_id: null, is_active: true }, { id: K.agB, user_id: K.uB, brokerage_id: K.bB, team_id: null, location_id: null, is_active: true }],
    social_media_accounts: [{ id: K.ACC, brokerage_id: K.bA, agent_id: K.agA, user_id: K.uA, platform: "facebook", is_active: true, access_token: "sim-token", account_id: "fb-page-901", account_name: "Avery Brooks, Realtor" }],
    content_topic_sources: [{ id: K.MS, brokerage_id: K.bA, source_type: "manual", is_active: true, label: "guard", source_config: {} }],
    content_topic_bank: [], content_topic_uses: [], social_posts: [], repurposed_content_log: [], notifications: [], social_publish_log: [], social_engagement_tracking: [],
    social_media_analytics: [], social_post_baselines_28d: [], chat_sessions: [], chat_messages: [], tasks: [], lifecycle_events: [],
    agent_action_ledger: [], brokerage_settings: [], locations: [], teams: [], organization_members: [], team_members: [], user_role_assignments: [],
  }, LEDGER_OPTS as never)
}

async function section9(cat: any) {
  section("§9 · 159K2 FOLLOW-UP — the three undriven triggers end to end; canary 5 SENDS, canary 6; one channel vocabulary (SIMULATED provider)")
  const managerOk = managerName("campaign_orchestrator")
  const route = await load("app/api/marketing/content-command/route.ts")
  const cron = await load("app/api/cron/publish-social-posts/route.ts")
  const sma = await load("app/actions/social-media-automation.ts")
  const rr = await load("lib/repurpose/refurbish-run.ts")
  const intake = (await load("lib/content-intel/topic-intake.ts")).intakeTopicIdeas
  const wq = await load("lib/customer-intelligence/website-question-topics.ts")
  const plain = await load("app/components/layout/plain-label.ts")
  /** the Command Center action door, exactly as the browser calls it (same origin, JSON body) — the session is the seat's */
  const press = async (s: Seat, body: Record<string, unknown>): Promise<{ status: number; body: any }> => {
    actAs(s)
    const res = await quiet9(() => route.POST(new Request("http://app.test/api/marketing/content-command", { method: "POST", headers: { origin: "http://app.test", "x-forwarded-host": "app.test", "content-type": "application/json" }, body: JSON.stringify(body) })))
    return { status: res?.status ?? 0, body: res?.body ?? null }
  }
  const rowOf = async (w: any, s: Seat, key: string): Promise<any> => {
    const v = await cat.resolveCatalogViewer(w, { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType })
    const [table, id] = key.split(":")
    const r = await cat.readContentCatalog(w, v, { sourceType: table, sourceId: id, perSourceLimit: 5 })
    return (r.rows as any[]).find((x) => x.key === key) ?? null
  }
  const tick = async (mode: "ok" | "refuse") => { G.__W159K2.publishMode = mode; return quiet9(() => cron.GET(new Request("http://app.test/api/cron/publish-social-posts"))) }
  const seams = (draft: string) => ({
    generate: async () => { G.__W159K2.modelCalls++; return draft },
    entitle: async () => ({ allowed: true, reason: "SIMULATED entitlement" }),
    voice: async () => ({ voiceBriefText: "Warm, plain and local; signs as Avery.", voiceVersion: "sim-voice-1", themFirstText: "Answer the reader's own question first." }),
    compliance: async () => ({ allowed: true, reason: null }),
    countUse: async () => {},
  })
  const words = (r: any) => [r?.arbiterChoice?.verb, r?.arbiterChoice?.made, ...(r?.arbiterChoice?.channels ?? []), r?.arbiterChoice?.timing, r?.arbiterChoice?.managerLabel, r?.arbiterChoice?.because, r?.arbiterChoice?.next, r?.lifecycle?.label, r?.lifecycle?.evidence, r?.lastDecision?.summary].filter(Boolean)
  const NEXT = {
    approval: /^Waits for: a person allowed to approve it approves it/, measure: /^Waits for: the daily analytics sync measures it against your own 28-day baseline/,
    measureRefresh: /^Waits for: the daily analytics sync measures it — a refresh is never refreshed again/, recover: /^Waits for: a person retries it/,
  }

  // ── §9a ONE VOCABULARY (CLAUDE.md §6): K1's shell map is the survivor; the catalog's is derived from it ──
  const CL = plain.CHANNEL_LABEL as Record<string, string>, CCL = cat.CATALOG_CHANNEL_LABEL as Record<string, string>
  check("§9a ONE VOCABULARY: every catalog channel reads the SAME word as the shell's CHANNEL_LABEL (one map, the other derived)",
    (cat.CATALOG_CHANNELS as string[]).every((c) => !CL[c] || CCL[c] === CL[c]) && (cat.CATALOG_CHANNELS as string[]).filter((c) => CL[c]).length >= 8, (cat.CATALOG_CHANNELS as string[]).filter((c) => CL[c] && CCL[c] !== CL[c]))
  check("…the two spellings that differed now read one way: printed and direct mail are 'Direct mail', social is 'Social media'",
    CL.print_mail === "Direct mail" && CL.direct_mail === "Direct mail" && CCL.print_mail === "Direct mail" && CCL.social === "Social media" && CL.social === "Social media")
  const literalChannelMap = (src: string) => /\b(?:print_mail|direct_mail|social)\s*:\s*"(?:Printed mail|Direct mail|Social post|Social media)"/.test(src)
  const catCode = code("lib/marketing/content-catalog.ts")
  check("…the catalog holds NO literal channel-word map of its own (stripped source)", !literalChannelMap(catCode))
  check("POSITIVE CONTROL: the same finder catches a literal channel map (the base specimen)", literalChannelMap(`const CATALOG_CHANNEL_LABEL = { email: "Email", print_mail: "Printed mail", social: "Social post" }`))
  const plainRaw = raw("app/components/layout/plain-label.ts")
  check("…the catalog's TOMBSTONE names the survivor at file:line, and that line IS the CHANNEL_LABEL declaration",
    /TOMBSTONE[\s\S]{0,400}app\/components\/layout\/plain-label\.ts:17 CHANNEL_LABEL/.test(raw("lib/marketing/content-catalog.ts")) && /^export const CHANNEL_LABEL\b/.test(plainRaw.split("\n")[16] ?? ""), (plainRaw.split("\n")[16] ?? "").slice(0, 60))
  check("…the derivation reads the survivor (CHANNEL_LABEL[c]) — the catalog imports it, never restates it", /CATALOG_CHANNELS\.map\(\(c\) => \[c, CHANNEL_LABEL\[c\]/.test(catCode) && /import\s*\{[^}]*\bCHANNEL_LABEL\b[^}]*\}\s*from\s*"@\/app\/components\/layout\/plain-label"/.test(catCode))
  const oldWords = /"(?:Printed mail|Social post)"/
  const spelled = ["lib/marketing/content-catalog.ts", "app/components/layout/plain-label.ts", "app/dashboard/marketing/studio/marketing-studio-client.tsx", "app/dashboard/marketing/studio/components/content-command-center.tsx"]
    .filter((p) => { const c = code(p); return /CHANNEL|channel/.test(c) && /"Printed mail"/.test(c) })
  check("…no surface still spells a channel 'Printed mail' (catalog, shell, studio, Command Center — stripped source)", spelled.length === 0 && !Object.values(CL).some((v) => oldWords.test(`"${v}"`)) && !Object.values(CCL).some((v) => oldWords.test(`"${v}"`)), spelled)
  check("POSITIVE CONTROL: the finder sees the retired spelling where it is written", oldWords.test(`{ print_mail: "Printed mail" }`))
  check("…the studio's channel picker reads its words through the ONE map (plainLabel(CHANNEL_LABEL, …))", /plainLabel\(CHANNEL_LABEL, "direct_mail"\)/.test(code("app/dashboard/marketing/studio/marketing-studio-client.tsx")) && /plainLabel\(CHANNEL_LABEL, "social"\)/.test(code("app/dashboard/marketing/studio/marketing-studio-client.tsx")))

  // ── §9b CANARY 5 (SENDS) + CANARY 6 — the compliance officer approves AND sends from the Command Center, through lane 159A3's doors ──
  {
    const ECA = U(501), ECO = U(502), ECR = U(503), ECX = U(504), SEG = U(505), C9 = U(506), V0 = "2026-12-01T10:00:00.000Z"
    const camp = (id: string, agentId: string, by: string, extra: Record<string, unknown> = {}) => ({ id, brokerage_id: K.bA, agent_id: agentId, created_by: by, campaign_name: "Spring market note", subject_line: "Three things to check before you list", content: "<p>Three things to check before you list this spring: the roof's age, the last utility bills, and this month's nearby sales.</p>", status: "draft", approval_status: "pending", updated_at: V0, created_at: "2026-11-30T10:00:00.000Z", template_id: null, audience_segment_id: null, ...extra })
    const wK = memSupabase({
      brokerages: [{ id: K.bA, plan_tier: "multi_location", status: "active", name: "Harbour Realty" }, { id: K.bB, plan_tier: "multi_location", status: "active", name: "Other Realty" }],
      locations: [{ id: K.L1, brokerage_id: K.bA, status: "active", managing_broker_user_id: null, name: "North office" }, { id: K.L2, brokerage_id: K.bA, status: "active", managing_broker_user_id: null, name: "South office" }],
      users: [
        person9(K.uA, K.bA, "agent", { location_id: K.L1, first_name: "Avery", last_name: "Brooks", email: "avery@harbour-realty.test" }),
        person9(K.uOther, K.bA, "agent", { location_id: K.L2, first_name: "Sam", last_name: "Rivera" }),
        person9(K.uAdmin, K.bA, "broker_owner", { first_name: "Jordan", last_name: "Lee" }),
        person9(K.uComp, K.bA, "compliance_officer", { first_name: "Robin", last_name: "Cho" }),
        person9(K.uComp2, K.bA, "compliance_officer", { first_name: "Dana", last_name: "Park" }),
        person9(K.uCompB, K.bB, "compliance_officer", { first_name: "Lee", last_name: "Ortiz" }),
      ],
      organization_members: [
        { id: U(511), brokerage_id: K.bA, user_id: K.uAdmin, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
        { id: U(512), brokerage_id: K.bA, user_id: K.uComp, scope_kind: "location", location_id: K.L1, team_id: null, access_level: "leadership", revoked_at: null },
        { id: U(513), brokerage_id: K.bA, user_id: K.uComp2, scope_kind: "location", location_id: K.L1, team_id: null, access_level: "leadership", revoked_at: "2026-12-02T00:00:00.000Z" },
        { id: U(514), brokerage_id: K.bB, user_id: K.uCompB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      ],
      agents: [{ id: K.agA, user_id: K.uA, brokerage_id: K.bA, team_id: null, location_id: K.L1, is_active: true }, { id: K.agOther, user_id: K.uOther, brokerage_id: K.bA, team_id: null, location_id: K.L2, is_active: true }],
      teams: [], team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
      email_campaigns: [camp(ECA, K.agA, K.uA), camp(ECO, K.agOther, K.uOther), camp(ECR, K.agA, K.uA, { campaign_name: "Segment note", audience_segment_id: SEG }), camp(ECX, K.agA, K.uA, { campaign_name: "Open house invite" })],
      newsletter_subscribers: [
        { id: U(521), brokerage_id: K.bA, agent_id: K.agA, email: "reader.one@harbour-realty.test", contact_id: U(531), status: "subscribed" },
        { id: U(522), brokerage_id: K.bA, agent_id: K.agA, email: "reader.two@harbour-realty.test", contact_id: U(532), status: "subscribed" },
        { id: U(523), brokerage_id: K.bA, agent_id: K.agA, email: "gone@harbour-realty.test", contact_id: U(533), status: "unsubscribed" },
      ],
      contact_segments: [], contacts: [], newsletter_sends: [], email_sends: [], email_templates: [], notifications: [], lifecycle_events: [],
      agent_action_ledger: [], brokerage_settings: [], subscriptions: [{ brokerage_id: K.bA, status: "active" }],
    }, LEDGER_OPTS as never)
    G.__W159K2.db = wK
    G.__W159K2.dispatched = []; G.__W159K2.kernelEvents = []
    const ec = await load("app/actions/email-campaigns.ts")
    const camRow = (id: string) => (wK.tables.email_campaigns as any[]).find((c) => c.id === id)
    const ledger = (action: string) => (wK.tables.agent_action_ledger as any[]).filter((r) => r.action === action)
    const campaignWrites = () => (wK.writes as any[]).filter((w) => w.table === "email_campaigns" && w.op !== "insert").length
    const officer = seatOf.uComp
    const NOTE = "Copy reviewed: fair-housing wording, the sender line and the unsubscribe footer"
    let r0 = await rowOf(wK, officer, `email_campaigns:${ECA}`)
    check("CANARY 5 · the compliance officer (office grant, North office) sees the North agent's campaign in the Command Center and is offered APPROVE — not send, nothing else",
      !!r0 && (r0.actions as any[]).map((a) => a.kind).join() === "compliance_approve" && r0.version === V0, r0 ? { actions: r0.actions.map((a: any) => a.kind), version: r0.version, stage: r0.lifecycle?.stage } : "row not visible")
    const ap = await press(officer, { sourceType: "email_campaigns", sourceId: ECA, action: "compliance_approve", expectedVersion: r0?.version ?? null, reason: NOTE })
    const apRow = ledger("compliance.campaign.approve")[0]
    check("CANARY 5 · APPROVE through the Command Center door → lane 159A3's updateEmailCampaign → withComplianceWrite: approved, the version moved, ONE recorded compliance row (executed) carrying the grant it relied on and the officer's note",
      ap.status === 200 && ap.body?.success === true && camRow(ECA).approval_status === "approved" && camRow(ECA).updated_at !== V0 && ledger("compliance.campaign.approve").length === 1 && apRow?.status === "executed" && /office leadership grant/.test(JSON.stringify(apRow)) && JSON.stringify(apRow).includes("unsubscribe footer"),
      { http: ap.status, body: ap.body?.error ?? ap.body?.success, approval: camRow(ECA).approval_status, ledger: apRow ? { status: apRow.status, basis: JSON.stringify(apRow).match(/office leadership grant[^"]*/)?.[0] ?? null } : null })
    const r1 = await rowOf(wK, officer, `email_campaigns:${ECA}`)
    check("…the READBACK now offers SEND (an authorized campaign) at the NEW version — and approve is gone", (r1?.actions as any[] ?? []).map((a) => a.kind).join() === "compliance_send" && r1?.version === camRow(ECA).updated_at, r1?.actions?.map((a: any) => a.kind))
    const stale = await press(officer, { sourceType: "email_campaigns", sourceId: ECA, action: "compliance_send", expectedVersion: V0, reason: NOTE })
    check("NEGATIVE · STALE VERSION: a send at the version BEFORE the approval is refused by the door — ZERO messages handed to the provider, still a draft, no send record",
      stale.body?.success === false && G.__W159K2.dispatched.length === 0 && camRow(ECA).status === "draft" && ledger("compliance.campaign.send").length === 0, { body: stale.body?.error, sent: G.__W159K2.dispatched.length })
    const sd = await press(officer, { sourceType: "email_campaigns", sourceId: ECA, action: "compliance_send", expectedVersion: r1?.version ?? null, reason: NOTE })
    const sends = G.__W159K2.dispatched as any[]
    const sdRow = ledger("compliance.campaign.send")[0]
    check("CANARY 5 · SEND through the Command Center door → sendEmailCampaign → withComplianceWrite → the ONE sender: 2 messages to the 2 SUBSCRIBED readers (the unsubscribed one gets none), from the agent's own address — SIMULATED provider",
      sd.status === 200 && sd.body?.success === true && sends.length === 2 && sends.every((m) => m.from === "avery@harbour-realty.test" && m.campaignId === ECA && m.purpose === "campaign") && !sends.some((m) => /gone@/.test(m.to)),
      { http: sd.status, err: sd.body?.error, sends: sends.map((m) => `${m.to} ← ${m.from}`) })
    check("RECEIPT · the campaign reads sent (2 recipients), one send row per subscriber-contact, the sent event on the bus, and ONE executed compliance send record",
      camRow(ECA).status === "sent" && camRow(ECA).recipient_count === 2 && (wK.tables.newsletter_sends as any[]).filter((n) => n.campaign_id === ECA && n.status === "sent").length === 2 && (G.__W159K2.kernelEvents as any[]).some((e) => /email_campaign_sent/i.test(String(e.event))) && ledger("compliance.campaign.send").length === 1 && sdRow?.status === "executed",
      { status: camRow(ECA).status, recipients: camRow(ECA).recipient_count, sendsRows: (wK.tables.newsletter_sends as any[]).length, events: (G.__W159K2.kernelEvents as any[]).map((e) => e.event), ledger: sdRow?.status })
    const r2 = await rowOf(wK, officer, `email_campaigns:${ECA}`)
    // follow-up 2 (was a FINDING, now held): the sender no longer writes the accepted count into delivered_count
    check("HANDED OVER ≠ DELIVERED (red at base) · after the SIMULATED hand-over of 2 messages the Command Center reads 'Handed to the mail provider — delivery not confirmed yet' (stage sent, never Delivered) and the sender wrote NO delivered number",
      r2?.lifecycle?.stage === "sent" && r2?.lifecycle?.label === "Handed to the mail provider — delivery not confirmed yet" && !((camRow(ECA).delivered_count ?? 0) > 0) && camRow(ECA).recipient_count === 2,
      { stage: r2?.lifecycle?.stage, label: r2?.lifecycle?.label, delivered_count: camRow(ECA).delivered_count })
    const again = await press(officer, { sourceType: "email_campaigns", sourceId: ECA, action: "compliance_send", expectedVersion: r2?.version ?? null, reason: NOTE })
    check("AT MOST ONCE: the sent campaign is offered nothing, and pressing send again is refused at the door (409) — still 2 messages", (r2?.actions ?? []).length === 0 && again.status === 409 && G.__W159K2.dispatched.length === 2, { actions: r2?.actions?.map((a: any) => a.kind), http: again.status })
    actAs(officer)
    const early = await quiet9(() => ec.sendEmailCampaign(ECX, undefined, undefined, { expectedVersion: V0, reason: NOTE }))
    check("NEGATIVE · the officer cannot SEND a campaign nobody approved ('an authorized campaign' only) — refused, ZERO messages", early?.success === false && /not been approved/.test(String(early?.error)) && G.__W159K2.dispatched.length === 2, early)
    // canary 6 — nobody else is offered the compliance write, and a seat without the grant cannot approve by calling the door
    const agentRow = await rowOf(wK, seatOf.uA, `email_campaigns:${ECX}`), ownerRow = await rowOf(wK, seatOf.uAdmin, `email_campaigns:${ECX}`)
    const noCompliance = (r: any) => !!r && !(r.actions as any[]).some((a) => /^compliance_/.test(a.kind))
    const agentPress = await press(seatOf.uA, { sourceType: "email_campaigns", sourceId: ECX, action: "compliance_approve", expectedVersion: V0 })
    const ownerPress = await press(seatOf.uAdmin, { sourceType: "email_campaigns", sourceId: ECX, action: "compliance_approve", expectedVersion: V0 })
    check("CANARY 6 · the campaign's own agent and the brokerage owner are NOT offered the compliance approve, and pressing it anyway is refused (409) — still pending",
      noCompliance(agentRow) && noCompliance(ownerRow) && agentPress.status === 409 && ownerPress.status === 409 && camRow(ECX).approval_status === "pending", { agent: agentRow?.actions?.map((a: any) => a.kind), owner: ownerRow?.actions?.map((a: any) => a.kind), http: [agentPress.status, ownerPress.status] })
    const w0 = campaignWrites()
    actAs(seatOf.uOther)
    const bypass = await quiet9(() => ec.updateEmailCampaign(ECX, "", { approvalStatus: "approved", expectedVersion: V0, reason: "looks fine" }))
    check("CANARY 6 · NO UNGRANTED BYPASS: another agent (South office, no grant) calling the approval door directly is refused — still pending, ZERO campaign writes",
      bypass?.success === false && camRow(ECX).approval_status === "pending" && campaignWrites() === w0, bypass)
    // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio"). Two
    // refusals here pinned the officer's GRANT as the edge of their MARKETING reach — a South-office agent's campaign, and a revoked
    // grant, were each refused the approve. The role now holds the brokerage's marketing (lib/auth/agent-work-oversight.ts
    // placeInGrant, COMPLIANCE_MARKETING_ACTS). The grant still decides every correction act, so both refusals are proved there.
    const outsideRow = await rowOf(wK, officer, `email_campaigns:${ECO}`)
    const outside = await press(officer, { sourceType: "email_campaigns", sourceId: ECO, action: "compliance_approve", expectedVersion: outsideRow?.version ?? V0, reason: NOTE })
    const outsideLedger = JSON.stringify(ledger("compliance.campaign.approve").filter((x: any) => JSON.stringify(x).includes(ECO)))
    check("OWNER 2026-12-28 · OUTSIDE THE GRANT, MARKETING: the North-office officer is shown the South-office agent's campaign, offered APPROVE, and the door approves it — one recorded approval whose basis is the role ruling, never a grant it does not hold",
      ((outsideRow?.actions ?? []) as any[]).some((a) => a.kind === "compliance_approve") && outside.status === 200 && outside.body?.success === true && camRow(ECO).approval_status === "approved"
        && /the brokerage's marketing/.test(outsideLedger) && !/office leadership grant/.test(outsideLedger),
      { offered: outsideRow?.actions?.map((a: any) => a.kind) ?? "row not visible", http: outside.status, body: outside.body?.error ?? outside.body?.success, ledger: outsideLedger.slice(0, 300) })
    const awo = await load("lib/auth/agent-work-oversight.ts")
    const reachOf = (s: Seat, locationId: string) => awo.complianceGrantReach(wK as never, { userId: s.userId, brokerageId: s.brokerageId, userType: s.userType }, { kind: "office", locationId })
    const inGrant = await reachOf(officer, K.L1), outGrant = await reachOf(officer, K.L2), revoked = await reachOf(seatOf.uComp2, K.L1)
    check("NEGATIVE · OUTSIDE THE GRANT, NOT MARKETING: a correction placed in the South office is outside the North-office officer's grant, and a REVOKED grant places nothing — POSITIVE CONTROL: that officer's own North office is in",
      inGrant?.ok === true && outGrant?.ok === false && /outside the offices/.test(String(outGrant?.error)) && revoked?.ok === false, { inGrant, outGrant, revoked })
    actAs(seatOf.uCompB)
    const foreign = await quiet9(() => ec.updateEmailCampaign(ECX, "", { approvalStatus: "approved", expectedVersion: V0, reason: NOTE }))
    const foreignPress = await press(seatOf.uCompB, { sourceType: "email_campaigns", sourceId: ECX, action: "compliance_approve", expectedVersion: V0 })
    actAs(officer)
    const noVersion = await quiet9(() => ec.updateEmailCampaign(ECX, "", { approvalStatus: "approved", expectedVersion: null, reason: NOTE }))
    check("NEGATIVE · ANOTHER workspace's officer (door and Command Center) and a MISSING version are each refused — the campaign is still pending",
      foreign?.success === false && /Forbidden/.test(String(foreign?.error)) && foreignPress.status === 409 && noVersion?.success === false && /version you edited was not sent/.test(String(noVersion?.error)) && camRow(ECX).approval_status === "pending",
      { foreign: foreign?.error, http: foreignPress.status, noVersion: noVersion?.error })
    // RECOVER — an authorized send that FAILS (an empty audience) is recorded failed and restored; the cause fixed, the send goes through
    const rr0 = await rowOf(wK, officer, `email_campaigns:${ECR}`)
    await press(officer, { sourceType: "email_campaigns", sourceId: ECR, action: "compliance_approve", expectedVersion: rr0?.version ?? null, reason: NOTE })
    const rr1 = await rowOf(wK, officer, `email_campaigns:${ECR}`)
    const fail = await press(officer, { sourceType: "email_campaigns", sourceId: ECR, action: "compliance_send", expectedVersion: rr1?.version ?? null, reason: NOTE })
    const failRow = ledger("compliance.campaign.send").find((r) => r.subject_id === ECR)
    check("RECOVER (1/2) · the send to an EMPTY segment fails: the door says why, the campaign returns to draft (approved), the compliance send record reads FAILED, nothing handed to the provider",
      fail.body?.success === false && /No contacts in the target segment/.test(String(fail.body?.error)) && camRow(ECR).status === "draft" && camRow(ECR).approval_status === "approved" && failRow?.status === "failed" && G.__W159K2.dispatched.length === 2,
      { err: fail.body?.error, status: camRow(ECR).status, ledger: failRow?.status })
    ;(wK.tables.contacts as any[]).push({ id: C9, contact_id: U(507), brokerage_id: K.bA, agent_id: K.agA, email: "segment.reader@harbour-realty.test" })
    ;(wK.tables.contact_segments as any[]).push({ id: U(508), segment_id: SEG, brokerage_id: K.bA, contact_id: C9, removed_at: null })
    const rr2 = await rowOf(wK, officer, `email_campaigns:${ECR}`)
    const ok2 = await press(officer, { sourceType: "email_campaigns", sourceId: ECR, action: "compliance_send", expectedVersion: rr2?.version ?? null, reason: NOTE })
    check("RECOVER (2/2) · the cause fixed (a member in the segment), the officer reloads and sends at the CURRENT version: one message, sent, a second executed record (a new version, never a replay of the refusal)",
      ok2.body?.success === true && G.__W159K2.dispatched.length === 3 && (G.__W159K2.dispatched as any[])[2]?.to === "segment.reader@harbour-realty.test" && camRow(ECR).status === "sent" && ledger("compliance.campaign.send").filter((r) => r.subject_id === ECR).map((r) => r.status).sort().join() === "executed,failed",
      { err: ok2.body?.error, sent: G.__W159K2.dispatched.length, ledger: ledger("compliance.campaign.send").filter((r) => r.subject_id === ECR).map((r) => r.status) })
    const ccc = code("app/dashboard/marketing/studio/components/content-command-center.tsx")
    check("…from the Command Center UI: the press sends the version the screen showed and the officer's note, and the note field is labelled (stripped source)",
      /expectedVersion:\s*row\.version \?\? null/.test(ccc) && /reason: kind === "compliance_approve" \|\| kind === "compliance_send" \? complianceNote\.trim\(\) \|\| null : null/.test(ccc) && /htmlFor="ccc-compliance-note"/.test(ccc) && /id="ccc-compliance-note"/.test(ccc))

    // ── §9g (follow-up 2) HANDED OVER IS NOT DELIVERED: the sender records the hand-over; ONLY the mail provider's own delivery
    //    event raises the delivered number — through the REAL SendGrid event webhook, the REAL ledger and the REAL roll-up ──
    {
      const ECD = U(509), FOREIGN_REF = "sgsimforeign1"
      ;(wK.tables.email_campaigns as any[]).push(camp(ECD, K.agA, K.uA, { campaign_name: "Market minute", approval_status: "approved" }))
      G.__W159K2.dispatched = []; G.__W159K2.dispatchMode = "sendgrid"
      const sender = await load("lib/marketing/email-campaign-sender.ts")
      const sentRes = await quiet9(() => sender.sendCampaignNow(wK, ECD))
      G.__W159K2.dispatchMode = "ok"
      const handed = (G.__W159K2.dispatched as any[]).filter((m) => m.campaignId === ECD)
      const refOf = (to: RegExp) => handed.find((m) => to.test(m.to))?.messageId as string | undefined
      const ONE = refOf(/reader\.one@/), TWO = refOf(/reader\.two@/)
      const claims = () => ((wK.tables.outcome_reconciliations ?? []) as any[]).filter((c) => c.entity_id === ECD)
      const claimOf = (ref: string | undefined) => ((wK.tables.outcome_reconciliations ?? []) as any[]).find((c) => c.provider_ref === ref)
      const deliveredOf = () => camRow(ECD)?.delivered_count ?? 0
      const dispatchCode = code("lib/providers/dispatch.ts")
      check("§9g the SIMULATED provider mirrors the REAL dispatch: a SendGrid-carried success opens its claim with the entity emailClaimEntity derives from the send (stripped source)",
        /result\.providerKey === "sendgrid"\)[\s\S]{0,900}recordOutcomeClaim\(\{[\s\S]{0,300}\.\.\.emailClaimEntity\(params\)/.test(dispatchCode))
      let row = await rowOf(wK, seatOf.uA, `email_campaigns:${ECD}`)
      check("§9g HANDED OVER (red at base) · after a SIMULATED SendGrid hand-over of 2 messages: 'Handed to the mail provider — delivery not confirmed yet' (stage sent, NEVER Delivered), NO delivered number written, and the ledger holds 2 PENDING claims naming THIS campaign in THIS tenant — the derived handed-over count",
        sentRes?.ok === true && sentRes?.sent === 2 && !!ONE && !!TWO && row?.lifecycle?.stage === "sent" && row?.lifecycle?.label === "Handed to the mail provider — delivery not confirmed yet" && deliveredOf() === 0
          && claims().length === 2 && claims().every((c) => c.verdict === "pending" && c.entity_type === "email_campaign" && c.brokerage_id === K.bA && c.channel === "email"),
        { sent: sentRes?.sent ?? sentRes?.error, stage: row?.lifecycle?.stage, label: row?.lifecycle?.label, delivered: deliveredOf(), claims: claims().map((c) => `${c.entity_type}/${c.verdict}`) })
      // the REAL webhook, as SendGrid calls it (signed by the shared secret; events are an array)
      const hook = await load("app/api/webhooks/sendgrid-events/route.ts")
      const secretBefore = process.env.SENDGRID_WEBHOOK_SECRET
      process.env.SENDGRID_WEBHOOK_SECRET = "sim-webhook-secret"
      const t0 = Math.floor(Date.parse("2026-12-07T12:00:00Z") / 1000)
      const post = async (events: any[]) => {
        const url = "http://app.test/api/webhooks/sendgrid-events?secret=sim-webhook-secret"
        const req = Object.assign(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(events) }), { nextUrl: new URL(url) })
        return quiet9(() => hook.POST(req))
      }
      const ev = (kind: string, ref: string | undefined, email: string, dt: number) => ({ event: kind, sg_message_id: `${ref}.filterdrecv-sim-1`, email, timestamp: t0 + dt, sg_event_id: `sim-${kind}-${ref}-${dt}` })
      try {
        const bounced = await post([ev("bounce", TWO, "reader.two@harbour-realty.test", 10)])
        row = await rowOf(wK, seatOf.uA, `email_campaigns:${ECD}`)
        check("§9g A BOUNCE NEVER DELIVERS · the provider's bounce is recorded on its claim (contradicted), the delivered number stays 0 and the campaign still reads handed over — never Delivered",
          bounced?.status === 200 && claimOf(TWO)?.verdict === "contradicted" && deliveredOf() === 0 && row?.lifecycle?.stage === "sent", { http: bounced?.status, verdict: claimOf(TWO)?.verdict, delivered: deliveredOf(), stage: row?.lifecycle?.stage })
        const delivered = await post([ev("delivered", ONE, "reader.one@harbour-realty.test", 20)])
        row = await rowOf(wK, seatOf.uA, `email_campaigns:${ECD}`)
        check("§9g A PROVIDER DELIVERY EVENT (red at base) · the claim is confirmed and the delivered number is COUNTED from the confirmed claims: 1 — the Command Center reads 'Delivered (provider confirmed)', 1 of 2",
          delivered?.status === 200 && claimOf(ONE)?.verdict === "confirmed" && deliveredOf() === 1 && row?.lifecycle?.stage === "delivered" && row?.lifecycle?.label === "Delivered (provider confirmed)" && /confirm 1 of 2 messages delivered/.test(row?.lifecycle?.evidence ?? ""),
          { http: delivered?.status, verdict: claimOf(ONE)?.verdict, delivered: deliveredOf(), lifecycle: row?.lifecycle })
        const replay = await post([ev("delivered", ONE, "reader.one@harbour-realty.test", 20), ev("delivered", ONE, "reader.one@harbour-realty.test", 20)])
        check("§9g REPLAY COUNTS ONCE · the same delivery event sent again (twice in one batch) leaves the delivered number at 1", replay?.status === 200 && deliveredOf() === 1, { delivered: deliveredOf() })
        const fan = await load("lib/outcomes/provider-event-fanout.ts")
        const rollUp = (b: string) => (typeof fan.rollUpEmailCampaignDelivery === "function" ? quiet9(() => fan.rollUpEmailCampaignDelivery(wK, { brokerageId: b, campaignId: ECD })) : Promise.resolve({ absent: "rollUpEmailCampaignDelivery is not in this tree" }))
        const own: any = await rollUp(K.bA)
        check("POSITIVE CONTROL · the roll-up for the campaign's OWN tenant counts 1 delivered of 2 handed over (the handed-over number DERIVED from the ledger, never stored in delivered_count) and changes exactly one row",
          own?.ok === true && own?.delivered === 1 && own?.handedOver === 2 && own?.updated === 1 && deliveredOf() === 1, own)
        // ANOTHER TENANT: a claim owned by tenant B that names tenant A's campaign (a forged or mis-filed entity)
        ;(wK.tables.outcome_reconciliations as any[]).push({ id: U(560), brokerage_id: K.bB, channel: "email", provider_ref: FOREIGN_REF, claimed_status: "processed", claimed_at: "2026-12-07T11:00:00.000Z", verdict: "pending", truth_source: "sendgrid", entity_type: "email_campaign", entity_id: ECD, contact_id: null, lead_id: null, claimed_by_manager: "campaign_orchestrator", escalated_at: null, provider_reported_at: null })
        const writesBefore = (wK.writes as any[]).filter((w) => w.table === "email_campaigns").length
        const foreign = await post([ev("delivered", FOREIGN_REF, "reader.one@harbour-realty.test", 30)])
        const direct: any = await rollUp(K.bB)
        check("NEGATIVE · ANOTHER TENANT'S EVENT CHANGES NOTHING · tenant B's confirmed claim naming tenant A's campaign leaves A's delivered number at 1; the roll-up in B's tenant matches no campaign and SAYS so (nothing written)",
          foreign?.status === 200 && deliveredOf() === 1 && direct?.ok === false && direct?.updated === 0 && /no e-mail campaign of the claim's own tenant/.test(String(direct?.refusal)) && camRow(ECD).brokerage_id === K.bA,
          { delivered: deliveredOf(), direct, writes: (wK.writes as any[]).filter((w) => w.table === "email_campaigns").length - writesBefore })
        const stranger = await post([ev("delivered", "sgsimnotours", "nobody@example.test", 40)])
        check("NEGATIVE · an event for a message this OS never sent opens nothing and counts nothing", stranger?.status === 200 && !claimOf("sgsimnotours") && deliveredOf() === 1)
      } finally {
        if (secretBefore === undefined) delete process.env.SENDGRID_WEBHOOK_SECRET; else process.env.SENDGRID_WEBHOOK_SECRET = secretBefore
      }
      const senderCode = code("lib/marketing/email-campaign-sender.ts"), fanCode = code("lib/outcomes/provider-event-fanout.ts")
      const writesDelivered = (src: string) => /\.update\(\{[^}]*\bdelivered_count\s*:/.test(src)
      check("§9g ONE WRITER · the sender writes NO delivered number; the provider roll-up is the only code that does (stripped source)",
        !writesDelivered(senderCode) && writesDelivered(fanCode) && ["app/actions/email-campaigns.ts", "lib/marketing/engagement-rollup.ts", "lib/marketing/content-catalog.ts"].every((p) => !writesDelivered(code(p))))
      check("POSITIVE CONTROL: the same finder sees the base sender's write of the accepted count", writesDelivered(`await svc.from("email_campaigns").update({ status: "sent", recipient_count: recipients, delivered_count: sent }).eq("id", campaignId)`))
      const packet = raw("supabase/migrations/m1360-an-email-handed-to-the-provider-is-not-a-delivery.sql")
      // By STATE (scripts/packet-register.ts), never pinned to the NOT APPLIED header — the integrator's stamp would turn that pin red
      // because the work finished (CLAUDE.md §2). UNAPPLIED: the column is in no cache and no code names it before it exists.
      // STAMPED: it is in the regenerated scripts/schema-snapshot.ts, and code may name it.
      const CACHES = schemaCaches(ROOT)
      const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
      const st = stagedCacheProblems(packet, CACHES)
      const namers = ["lib/marketing/email-campaign-sender.ts", "lib/outcomes/provider-event-fanout.ts", "lib/marketing/content-catalog.ts", "app/api/webhooks/sendgrid-events/route.ts"].filter((p) => /\baccepted_count\b/.test(blankStrings(code(p))) || /["']accepted_count["']/.test(code(p)))
      check(`§9g the accepted number gets its own column by an OWNER SQL PACKET (m1360, ${st.state ?? "neither"}, with a rollback) — UNAPPLIED: the column is in no cache and no code names it before it exists · STAMPED: it is in the regenerated schema snapshot`,
        !!packet && st.state !== null && st.cacheable === 1 && stateJudge(packet, CACHES).length === 0 && /ADD COLUMN IF NOT EXISTS accepted_count integer/.test(packet) && /-- ═══ ROLLBACK[\s\S]*DROP COLUMN IF EXISTS accepted_count/.test(packet)
          && (st.state === "stamped" || namers.length === 0), { state: st.state, problems: st.problems, namers })
      const c1360 = packet ? twoStateControl(packet, CACHES, stateJudge) : ["m1360 absent"]
      check("§9g POSITIVE CONTROL (both states) the rule admits m1360 headed NOT APPLIED before the apply and stamped after the regeneration, refuses either head against the crossed caches, and refuses every near-miss head", c1360.length === 0, c1360)
    }
    G.__W159K2.db = null
  }

  // ── §9c FLOW A · A REPEATED PORTAL QUESTION → an education piece ──
  {
    const wA = flowWorld(); G.__W159K2.db = wA
    const now = new Date()
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
    const ask = (sid: string, b: string, type: string, contactId: string | null, text: string, h: number) => {
      if (!(wA.tables.chat_sessions as any[]).some((x) => x.id === sid)) (wA.tables.chat_sessions as any[]).push({ id: sid, brokerage_id: b, session_type: type, contact_id: contactId })
      ;(wA.tables.chat_messages as any[]).push({ id: randomUUID(), session_id: sid, role: "user", content: text, created_at: hoursAgo(h) })
    }
    // the reader's seam: the SAME join and filters the default reader asks PostgREST for (pinned from stripped source below)
    const readQuestions = async (_db: unknown, a: { brokerageId: string; since: string }) => {
      const sess = new Map((wA.tables.chat_sessions as any[]).map((x) => [x.id, x]))
      return { rows: (wA.tables.chat_messages as any[]).filter((m) => m.role === "user" && m.created_at >= a.since).map((m) => ({ m, s: sess.get(m.session_id) }))
        .filter(({ s }) => s && s.brokerage_id === a.brokerageId && ["website_widget", "portal_widget"].includes(s.session_type))
        .map(({ m, s }) => ({ askerKey: s.contact_id ? `c:${s.contact_id}` : `s:${m.session_id}`, content: m.content ?? "", createdAt: m.created_at, channel: s.session_type === "portal_widget" ? "portal" as const : "website" as const })) }
    }
    const wqCode = code("lib/customer-intelligence/website-question-topics.ts")
    check("FLOW A · the replayed reader matches the default reader's query (chat_messages ⋈ chat_sessions!inner, role user, tenant, website + portal widgets)",
      /from\("chat_messages"\)[\s\S]{0,200}chat_sessions!inner\(brokerage_id, session_type, contact_id\)[\s\S]{0,200}\.eq\("role", "user"\)\.eq\("chat_sessions\.brokerage_id", a\.brokerageId\)\.in\("chat_sessions\.session_type"/.test(wqCode) && /CUSTOMER_QUESTION_SESSION_TYPES = \["website_widget", "portal_widget"\]/.test(wqCode))
    const consider = (text: string) => quiet9(() => wq.considerCustomerQuestion(wA, { brokerageId: K.bA, text, now }, { readQuestions }))
    const C1 = randomUUID(), C2 = randomUUID(), CB = randomUUID(), S1 = randomUUID(), S2 = randomUUID(), S3 = randomUUID(), SB = randomUUID()
    const Q1 = "Does the builder warranty cover the roof on a new construction home?", Q2 = "How long is a typical new construction warranty?", Q3 = "What does the builder's warranty not cover?"
    ask(S1, K.bA, "portal_widget", C1, Q1, 30); ask(S2, K.bA, "portal_widget", C2, Q2, 20); ask(SB, K.bB, "portal_widget", CB, Q1, 10)
    const below = await consider(Q2)
    check("FLOW A · EVENT: two of this tenant's portal askers (another workspace's asker NOT counted) are BELOW the privacy floor — nothing is stored", below?.status === "below_floor" && below?.askers === 2 && (wA.tables.content_topic_bank as any[]).length === 0, below)
    const ind = await consider("Does the builder warranty on our new construction home at 412 Oak Street cover the roof?")
    check("NEGATIVE · a question about one person's own home is answered one-to-one and never counted or published", ind?.status === "individual" && (wA.tables.content_topic_bank as any[]).length === 0, ind)
    ask(S3, K.bA, "website_widget", null, Q3, 5)
    const sub = await consider(Q3)
    const topics = () => (wA.tables.content_topic_bank as any[]).filter((t) => t.brokerage_id === K.bA)
    const topic = topics()[0]
    check("FLOW A · DECISION (intake): the THIRD distinct asker crosses the floor — ONE pool topic, first-party, measured by distinct askers",
      sub?.status === "submitted" && sub?.askers === 3 && sub?.inserted === 1 && topics().length === 1 && topic?.raw_data?.intake?.source_kind === "website_question" && topic?.raw_data?.popularity_evidence_type === "measured", { sub, n: topics().length })
    const topicJson = JSON.stringify(topic ?? {})
    check("…the topic stores NO asker identity and NO asker's wording (only the reworded consumer FAQ)", ![Q1, Q2, Q3, C1, C2, S3].some((x) => topicJson.includes(x)) && /builder warranty cover/.test(String(topic?.topic_title)))
    const replay = await consider(Q3)
    check("NEGATIVE · DUPLICATE REPLAY: the same question again merges into the same topic (no second topic)", replay?.status === "submitted" && replay?.inserted === 0 && replay?.merged >= 1 && topics().length === 1, replay)
    // the office claim names the accountable sender (m357: written by lib/content-intel/performance-aggregator.ts logTopicUses
    // with agent_id; read by topic-bank.ts and by refurbish-run's sender resolution)
    ;(wA.tables.content_topic_uses as any[]).push({ id: randomUUID(), topic_id: topic?.id, brokerage_id: K.bA, agent_id: K.agA, asset_type: "marketing_plan_item", asset_id: null, used_at: hoursAgo(1) })
    const DRAFT_Q = "Newly built homes come with paperwork worth reading twice. Keep the builder's booklet, list the structure and systems it names with the years each is protected, and book an independent inspection before the eleven-month walk-through. #NewConstruction"
    const start = await quiet9(() => rr.startTopicRefurbish(wA, { brokerageId: K.bA, topicId: topic?.id, now, territory: "none" }, { creative: seams(DRAFT_Q) }))
    const postsOf = (topicId: string) => (wA.tables.social_posts as any[]).filter((p) => p.post_brief?.topic_id === topicId)
    const post = postsOf(topic?.id)[0]
    check("FLOW A · CONTENT: first-party material starts WITHOUT a territory — ONE original draft in the agent's voice, PENDING approval, the trigger on its brief",
      start?.started === true && start?.trigger === "first_party_question" && postsOf(topic?.id).length === 1 && post?.status === "draft" && post?.approval_status === "pending" && post?.post_brief?.trigger === "first_party_question" && post?.content === DRAFT_Q.replace(/(^|\s)#[\p{L}0-9_]+/gu, "").replace(/\s{2,}/g, " ").trim(),
      { start: start ? { route: start.route, trigger: start.trigger, reason: String(start.reason).slice(0, 160) } : null, post: post ? { status: post.status, approval: post.approval_status } : null })
    const dup = await quiet9(() => rr.startTopicRefurbish(wA, { brokerageId: K.bA, topicId: topic?.id, now, territory: "none" }, { creative: seams(DRAFT_Q) }))
    const cross = await quiet9(() => rr.startTopicRefurbish(wA, { brokerageId: K.bB, topicId: topic?.id, now, territory: "none" }, { creative: seams(DRAFT_Q) }))
    check("NEGATIVE · DUPLICATE REPLAY and CROSS-TENANT: the same start again is a recorded duplicate (still one draft); another workspace naming this topic's id is held — 'not in this tenant'",
      dup?.duplicate === true && postsOf(topic?.id).length === 1 && cross?.route === "hold" && /not in this tenant/.test(String(cross?.reason)), { dup: dup?.duplicate, cross: cross?.reason })
    let row = await rowOf(wA, seatOf.uA, `social_posts:${post?.id}`)
    check("FLOW A · the Command Center shows it: Awaiting approval · because several of your own customers asked · Make a social post · accountable: Campaign Orchestrator · next: a person approves it",
      row?.lifecycle?.stage === "awaiting_approval" && row?.arbiterChoice?.because === "Several of your own customers asked the same question" && row?.arbiterChoice?.verb === "Make" && row?.arbiterChoice?.managerLabel === managerOk && NEXT.approval.test(row?.arbiterChoice?.next ?? "") && (row?.actions as any[]).some((a) => a.kind === "approve"),
      { stage: row?.lifecycle?.stage, choice: row?.arbiterChoice })
    const ap = await press(seatOf.uA, { sourceType: "social_posts", sourceId: post?.id, action: "approve" })
    check("FLOW A · APPROVAL through the Command Center door → approveSocialPost (the permitted approver; recorded): approved and scheduled", ap.body?.success === true && post?.approval_status === "approved" && post?.status === "scheduled" && post?.approved_by === K.uA, { http: ap.status, err: ap.body?.error })
    const n0 = G.__W159K2.published.length
    await tick("ok")
    check("FLOW A · PROVIDER (SIMULATED) → RECEIPT: the real publish cron hands it to the publisher once and records the platform's id — published, a publish-log receipt", G.__W159K2.published.length === n0 + 1 && post?.status === "published" && /^sim-ext-/.test(String(post?.external_post_id)) && (wA.tables.social_publish_log as any[]).some((l) => l.social_post_id === post?.id && l.publish_status === "published"), { status: post?.status, err: post?.error_message })
    row = await rowOf(wA, seatOf.uA, `social_posts:${post?.id}`)
    check("FLOW A · RESPONSE → NEXT: the Command Center reads it Published from the receipt, its decision now waits for the daily MEASUREMENT (a real writer), and the last decision reads 'Approved for publishing'",
      row?.lifecycle?.stage === "delivered" && row?.lifecycle?.label === "Published" && NEXT.measure.test(row?.arbiterChoice?.next ?? "") && /platform receipt is on record/.test(row?.arbiterChoice?.timing ?? "") && /^Approved for publishing/.test(row?.lastDecision?.summary ?? ""),
      { stage: row?.lifecycle, next: row?.arbiterChoice?.next, last: row?.lastDecision?.summary })
    const leakA = words(row).filter(leaks)
    check("…every word of it is plain English (no key, no id)", leakA.length === 0, leakA)
    G.__W159K2.db = null
  }

  // ── §9d FLOW B · A HOT TREND from the topic pool → refused once by the platform → recovered ──
  {
    const wB = flowWorld(); G.__W159K2.db = wB
    const now = new Date()
    const trend = (title: string, evidence: Record<string, unknown>, key: string) => ({ sourceKind: "google_trends", sourceId: K.MS, title, categories: ["finance"], geo: { city: "Milton", state: "FL", label: "Santa Rosa County" }, observedAt: now.toISOString(), evidence, rights: "licensed", brief: { observation_key: key, consumer_question: "How do I read my property tax notice and when can I appeal?" } })
    const inT = await quiet9(() => intake(wB, { brokerageId: K.bA, ideas: [trend("Property tax notices in Santa Rosa County", { kind: "measured", metric: "interest_over_time", value: 68, unit: "score_0_100" }, "trend-tax-1")], now }))
    const inU = await quiet9(() => intake(wB, { brokerageId: K.bA, ideas: [trend("Flood maps being redrawn near Milton", { kind: "unknown" }, "trend-flood-1")], now }))
    const T = inT?.rows?.[0]?.id, TU = inU?.rows?.[0]?.id
    check("FLOW B · EVENT: a MEASURED search trend and an UNMEASURED one land in the topic pool through the one intake (lane 159G's pool)", !!T && !!TU && (wB.tables.content_topic_bank as any[]).length === 2, { inT: inT?.inserted, inU: inU?.inserted, refusedT: inT?.refused, exT: inT?.excluded, exU: inU?.excluded })
    const ledgerFor = (id: string) => (wB.tables.agent_action_ledger as any[]).filter((r) => r.subject_id === id)
    const noTerritory = await quiet9(() => rr.startTopicRefurbish(wB, { brokerageId: K.bA, topicId: T, now, territory: "none" }, { creative: seams("x") }))
    check("NEGATIVE · a third-party trend with NO acquisition territory is HELD before anything is recorded or drafted", noTerritory?.route === "hold" && /third-party/.test(String(noTerritory?.reason)) && ledgerFor(T).length === 0 && (wB.tables.social_posts as any[]).length === 0, noTerritory)
    const research = await quiet9(() => rr.startTopicRefurbish(wB, { brokerageId: K.bA, topicId: TU, now }, { creative: seams("x") }))
    const late = await quiet9(() => rr.startTopicRefurbish(wB, { brokerageId: K.bA, topicId: T, now: new Date(now.getTime() + 400 * 86_400_000) }, { creative: seams("x") }))
    check("NEGATIVE · an UNMEASURED trend goes to research (recorded, nothing drafted); a trend past its freshness window is CLOSED, never published late",
      research?.route === "research" && research?.started === false && ledgerFor(TU).length === 1 && late?.route === "close" && (wB.tables.social_posts as any[]).length === 0, { research: research?.route, late: late?.route })
    const tuRow = await rowOf(wB, seatOf.uA, `content_topic_bank:${TU}`)
    check("…the Command Center says so on the topic: Research first — nothing follows until its popularity is measured (no phantom next step)",
      tuRow?.arbiterChoice?.verb === "Research first" && /^Nothing follows/.test(tuRow?.arbiterChoice?.next ?? ""), tuRow ? tuRow.arbiterChoice : "topic row not visible")
    const DRAFT_T = "Your tax bill is two numbers multiplied: the assessed value and the millage your city and schools set. Here is how to read the notice, when the appeal window opens and which exemptions to ask about. #PropertyTax"
    // the office claim (m357, logTopicUses) — the same seeded claim as flow A
    ;(wB.tables.content_topic_uses as any[]).push({ id: randomUUID(), topic_id: T, brokerage_id: K.bA, agent_id: K.agA, asset_type: "marketing_plan_item", asset_id: null, used_at: new Date(now.getTime() - 3_600_000).toISOString() })
    const go = await quiet9(() => rr.startTopicRefurbish(wB, { brokerageId: K.bA, topicId: T, now }, { creative: seams(DRAFT_T) }))
    const post = (wB.tables.social_posts as any[]).find((p) => p.post_brief?.topic_id === T)
    check("FLOW B · DECISION → CONTENT: inside its territory the measured trend starts (google_trend) — ONE original draft, pending approval", go?.started === true && go?.trigger === "google_trend" && post?.approval_status === "pending" && post?.post_brief?.trigger === "google_trend", go ? { route: go.route, reason: String(go.reason).slice(0, 160) } : null)
    let row = await rowOf(wB, seatOf.uA, `social_posts:${post?.id}`)
    check("…the Command Center shows it as made because 'A measured local search trend', waiting for approval", row?.arbiterChoice?.because === "A measured local search trend" && row?.lifecycle?.stage === "awaiting_approval" && NEXT.approval.test(row?.arbiterChoice?.next ?? ""), row?.arbiterChoice)
    await press(seatOf.uA, { sourceType: "social_posts", sourceId: post?.id, action: "approve" })
    await tick("refuse")
    row = await rowOf(wB, seatOf.uA, `social_posts:${post?.id}`)
    check("FLOW B · PROVIDER REFUSED (SIMULATED): failed with the platform's reason; the Command Center reads Failed, offers no approve, and its next step is the RETRY (a real writer: retryFailedPost)",
      post?.status === "failed" && /token expired/.test(String(post?.error_message)) && row?.lifecycle?.stage === "failed" && !(row?.actions as any[]).some((a) => a.kind === "approve") && NEXT.recover.test(row?.arbiterChoice?.next ?? "") && /refused it/.test(row?.arbiterChoice?.timing ?? ""),
      { status: post?.status, stage: row?.lifecycle?.stage, next: row?.arbiterChoice?.next })
    actAs(seatOf.uB)
    const foreign = await quiet9(() => sma.retryFailedPost(post?.id, K.uB))
    check("NEGATIVE · a person of ANOTHER workspace cannot retry it (the session's tenant pins the write) — still failed", foreign?.success === false && post?.status === "failed", foreign)
    actAs(seatOf.uA)
    const retry = await quiet9(() => sma.retryFailedPost(post?.id, K.uA))
    row = await rowOf(wB, seatOf.uA, `social_posts:${post?.id}`)
    check("FLOW B · RECOVER (1/2): the agent retries it — it goes back to the approval gate (never re-sent unapproved): Awaiting approval, next: a person approves it",
      retry?.success === true && post?.status === "scheduled" && post?.approval_status === "pending" && row?.lifecycle?.stage === "awaiting_approval" && NEXT.approval.test(row?.arbiterChoice?.next ?? ""), { retry: retry?.error ?? "ok", stage: row?.lifecycle?.stage })
    await sleep(25)
    await press(seatOf.uA, { sourceType: "social_posts", sourceId: post?.id, action: "approve" })
    await tick("ok")
    row = await rowOf(wB, seatOf.uA, `social_posts:${post?.id}`)
    check("FLOW B · RECOVER (2/2): re-approved and published — the Command Center reads RECOVERED from the dated receipts (a failure, then a later platform id), and next waits for the measurement",
      post?.status === "published" && row?.lifecycle?.stage === "recovered" && /First it failed/.test(row?.lifecycle?.evidence ?? "") && NEXT.measure.test(row?.arbiterChoice?.next ?? ""), { status: post?.status, lifecycle: row?.lifecycle })
    G.__W159K2.db = null
  }

  // ── §9e FLOW C · MEASURED CAMPAIGN PERFORMANCE re-arbitrates the next step ──
  {
    const wC = flowWorld(); G.__W159K2.db = wC
    const now = new Date()
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString()
    const SPA = U(601), SPB = U(602)
    const pub = (id: string, content: string, ext: string) => ({ id, brokerage_id: K.bA, agent_id: K.agA, user_id: K.uA, social_account_id: K.ACC, platform: "facebook", post_type: "custom", content, media_urls: [], hashtags: [], status: "published", approval_status: "approved", external_post_id: ext, published_at: daysAgo(3), created_at: daysAgo(3), updated_at: daysAgo(3), ai_generated: false, post_brief: null })
    ;(wC.tables.social_posts as any[]).push(pub(SPA, "Three quick checks before you list: fix the gutters, repaint the front door, and price from this month's sales. #HomeSelling", "fb-901-a"), pub(SPB, "Open house this Sunday from one to three. #OpenHouse", "fb-901-b"))
    const unmeasured = await quiet9(() => rr.produceOwnContentWinnerTopics(wC, K.bA, { now }))
    check("FLOW C · NEGATIVE: two delivered posts with NO measurement are UNKNOWN — no winner is invented, nothing filed", unmeasured?.status === "unknown" && unmeasured?.winners === 0 && (wC.tables.content_topic_bank as any[]).length === 0, unmeasured?.reason)
    ;(wC.tables.social_post_baselines_28d as any[]).push({ brokerage_id: K.bA, platform: "facebook", post_type: "custom", posts_measured: 8, engagement_rate: 0.02 })
    const exposed = { exposed: { impressions: true, engagements: true } }
    ;(wC.tables.social_media_analytics as any[]).push({ id: randomUUID(), brokerage_id: K.bA, post_id: SPA, platform: "facebook", impressions: 1200, engagements: 80, measured_at: daysAgo(1), metadata: exposed }, { id: randomUUID(), brokerage_id: K.bA, post_id: SPB, platform: "facebook", impressions: 900, engagements: 9, measured_at: daysAgo(1), metadata: exposed })
    let measured: any = null
    const DRAFT_W = "Listing soon? Walk your street the way a buyer would, note the first three things you notice, and handle those before the photos. Small fixes read as care. #SellingTips"
    const pass = await quiet9(() => rr.runTopicRefurbishPass(wC, K.bA, { now, territory: "none" }, { creative: seams(DRAFT_W), winners: async (s: unknown, b: string, o: { now?: Date }) => (measured = await rr.produceOwnContentWinnerTopics(s, b, o)) }))
    const vA = measured?.verdicts?.find((v: any) => v.postId === SPA), vB = measured?.verdicts?.find((v: any) => v.postId === SPB)
    const pool = (wC.tables.content_topic_bank as any[])
    check("FLOW C · EVENT → DECISION: MEASURED against the tenant's own 28-day baseline, the 6.7% post (3.3× the 2% baseline) is a winner and the 1% post is not — ONE refresh topic, for the winner only",
      measured?.status === "measured" && vA?.start === true && vB?.start === false && pool.some((t) => t.raw_data?.dedup_key === `own_winner:${SPA}`) && !pool.some((t) => t.raw_data?.dedup_key === `own_winner:${SPB}`), { verdicts: measured?.verdicts, pool: pool.map((t) => t.raw_data?.dedup_key) })
    const refresh = (wC.tables.social_posts as any[]).find((p) => p.post_brief?.trigger === "own_winner")
    check("FLOW C · CONTENT: the same pass starts the winner (first-party — no territory) and files ONE original refresh in the author's voice, pending approval", pass?.started === 1 && refresh?.approval_status === "pending" && refresh?.post_brief?.sender_basis === "brand_owner" && refresh?.content !== (wC.tables.social_posts as any[]).find((p) => p.id === SPA)?.content, { pass: pass ? { started: pass.started, held: pass.held, errors: pass.errors } : null })
    let row = await rowOf(wC, seatOf.uA, `social_posts:${refresh?.id}`)
    check("…the Command Center: made because 'Your own post beat your 28-day baseline'; next: approval — and a refresh is never refreshed again",
      row?.arbiterChoice?.because === "Your own post beat your 28-day baseline" && /a refresh is never refreshed again/.test(row?.arbiterChoice?.next ?? "") && row?.arbiterChoice?.managerLabel === managerOk, row?.arbiterChoice)
    await press(seatOf.uA, { sourceType: "social_posts", sourceId: refresh?.id, action: "approve" })
    await tick("ok")
    row = await rowOf(wC, seatOf.uA, `social_posts:${refresh?.id}`)
    check("FLOW C · APPROVAL → PROVIDER (SIMULATED) → RECEIPT: published with the platform's id; the Command Center's next step is the measurement — and nothing more is made from a refresh",
      refresh?.status === "published" && row?.lifecycle?.stage === "delivered" && NEXT.measureRefresh.test(row?.arbiterChoice?.next ?? ""), { status: refresh?.status, next: row?.arbiterChoice?.next })
    ;(wC.tables.social_media_analytics as any[]).push({ id: randomUUID(), brokerage_id: K.bA, post_id: refresh?.id, platform: "facebook", impressions: 2000, engagements: 300, measured_at: now.toISOString(), metadata: exposed })
    const second = await quiet9(() => rr.produceOwnContentWinnerTopics(wC, K.bA, { now }))
    const vR = second?.verdicts?.find((v: any) => v.postId === refresh?.id), vA2 = second?.verdicts?.find((v: any) => v.postId === SPA)
    check("FLOW C · RESPONSE → RE-ARBITRATION: the refresh MEASURES as a 15% post and is still NOT re-filed ('a refresh of a refresh is never re-filed'); POSITIVE CONTROL: the original winner is still judged by its measurement",
      vR?.start === false && /a refresh of a refresh is never re-filed/.test(String(vR?.reason)) && vA2?.start === true && !(wC.tables.content_topic_bank as any[]).some((t) => t.raw_data?.dedup_key === `own_winner:${refresh?.id}`), { refresh: vR, original: vA2?.start })
    G.__W159K2.db = null
  }

  // ── §9f NO PHANTOM FOLLOW-ON: every "then" the topic loop shows names a trigger with a real writer (stripped source) ──
  const smaCode = code("app/actions/social-media-automation.ts"), dispatch = code("lib/kernel/cron-dispatch.ts"), rrCode = code("lib/repurpose/refurbish-run.ts")
  const writers: Array<[RegExp, boolean, string]> = [
    [/one original draft in the sender's voice/, /path: "\/api\/cron\/local-intel"/.test(dispatch) && /runFirstPartyTopicSweep\(/.test(code("app/api/cron/local-intel/route.ts")) && /\(deps\.pass \?\? runTopicRefurbishPass\)\(svc, b,/.test(rrCode) && /async function fileDraftPost\([\s\S]{0,1200}\.from\("social_posts"\)\.insert\(/.test(rrCode), "the daily topic sweep → runTopicRefurbishPass → fileDraftPost (social_posts)"],
    [/then waits for a person allowed to approve it/,/export async function approveSocialPost\(/.test(smaCode), "approveSocialPost"],
    [/a person allowed to approve it approves it/, /export async function approveSocialPost\(/.test(smaCode), "approveSocialPost"],
    [/publishes at its scheduled time|the publish cron sends it/, /path: "\/api\/cron\/publish-social-posts"/.test(dispatch) && existsSync(join(ROOT, "app/api/cron/publish-social-posts/route.ts")), "the publish cron"],
    [/the daily analytics sync measures it/, /path: "\/api\/cron\/social-analytics-sync"/.test(dispatch) && /\.from\("social_media_analytics"\)[\s\S]{0,120}\.(?:insert|update|upsert)\(/.test(code("lib/social/analytics-sync.ts")) && /analytics-sync/.test(code("app/api/cron/social-analytics-sync/route.ts")), "the analytics sync → social_media_analytics"],
    [/a measured winner starts one refreshed original/, /path: "\/api\/cron\/local-intel"/.test(dispatch) && /runFirstPartyTopicSweep\(/.test(code("app/api/cron/local-intel/route.ts")) && /produceOwnContentWinnerTopics\)\(svc, brokerageId/.test(code("lib/repurpose/refurbish-run.ts")), "the daily topic sweep → produceOwnContentWinnerTopics"],
    [/a person retries it/, /export async function retryFailedPost\(/.test(smaCode), "retryFailedPost"],
  ]
  const nextTexts = catCode.match(/const TOPIC_LOOP_NEXT = \{[\s\S]*?\} as const/)?.[0]?.match(/"Waits for:[^"]+"/g) ?? []
  const phantom = (t: string) => !writers.some(([re]) => re.test(t)) || writers.some(([re, ok]) => re.test(t) && !ok)
  check("§9f NO PHANTOM FOLLOW-ON: every 'Waits for' the topic loop can show names a trigger whose writer exists (approve door · publish cron · analytics sync · topic sweep · retry door)",
    nextTexts.length >= 6 && nextTexts.every((t) => !phantom(t)) && writers.every(([, ok]) => ok), { texts: nextTexts.length, phantom: nextTexts.filter(phantom), missing: writers.filter(([, ok]) => !ok).map(([, , n]) => n) })
  check("POSITIVE CONTROL: a 'Waits for' naming no real writer is caught as a phantom", phantom(`"Waits for: the brokerage's newsletter robot picks it up"`))
  check("…and the portal question reaches the topic door from BOTH askers' surfaces (the portal tutor and the website widget call considerCustomerQuestion)",
    /considerCustomerQuestion\(/.test(code("lib/education/client-tutor.ts")) && /considerCustomerQuestion\(/.test(code("app/api/widget/message/route.ts")))

  // ── §9h (follow-up 2, found by lane 159I) ONE CAMPAIGN-TYPE VOCABULARY (CLAUDE.md §6): the creators' accepted set IS the
  //    generated cache's; an unknown spelling is refused in words, with the list, before anything is written ──
  {
    const KM = await load("lib/kernel/marketing.ts")
    const VOC: string[] = [...(((await load("scripts/check-vocabularies.ts")).CHECK_VOCABULARIES?.marketing_campaigns?.campaign_type ?? []) as string[])]
    check("§9h the kernel creator's accepted set IS the generated vocabulary cache's (same members, same order — derived, never restated)",
      VOC.length >= 5 && Array.isArray(KM.MARKETING_CAMPAIGN_TYPES) && JSON.stringify([...KM.MARKETING_CAMPAIGN_TYPES]) === JSON.stringify(VOC), { cache: VOC, creator: KM.MARKETING_CAMPAIGN_TYPES ?? "absent" })
    const wM = memSupabase({ marketing_campaigns: [] }, { uuidIds: true }); G.__W159K2.db = wM
    const ctx = { userId: K.uA, brokerageId: K.bA }
    const made: Array<[string, any]> = []
    for (const v of VOC) made.push([v, await quiet9(() => KM.createMarketingCampaign({ ctx, campaignName: `Campaign of type ${v}`, campaignType: v }))])
    const stored = (wM.tables.marketing_campaigns as any[]).map((c) => c.campaign_type)
    check(`§9h EVERY live value (${VOC.length}) is accepted by the kernel creator and stored as itself — one row each`,
      made.every(([, r]) => r?.success === true && typeof r?.data?.campaignId === "string") && JSON.stringify(stored) === JSON.stringify(VOC), { refused: made.filter(([, r]) => !r?.success).map(([v, r]) => `${v}: ${r?.error}`), stored })
    const before = (wM.writes as any[]).filter((w) => w.table === "marketing_campaigns").length
    const listing = await quiet9(() => KM.createMarketingCampaign({ ctx, campaignName: "Open house push", campaignType: "listing" }))
    const err = String(listing?.error ?? "")
    check("§9h NEGATIVE (red at base) · 'listing' is refused IN WORDS with the list of every valid type, BEFORE the insert — nothing written",
      listing?.success === false && /is not a campaign type the database accepts/.test(err) && VOC.every((v) => err.includes(v.replace(/_/g, " "))) && (wM.writes as any[]).filter((w) => w.table === "marketing_campaigns").length === before,
      { err, writes: (wM.writes as any[]).filter((w) => w.table === "marketing_campaigns").length - before })
    check("…the refusal a person reads is plain English (no snake_case key, no id)", !leaks(err), err)
    const blank = await quiet9(() => KM.createMarketingCampaign({ ctx, campaignName: "No type", campaignType: "" }))
    check("…an EMPTY type is refused too (never stored as a default)", blank?.success === false && /no campaign type was given/.test(String(blank?.error)), blank)
    // the database's own refusal is READ and said — never folded into a success (CLAUDE.md §3)
    const refusing = { from: (t: string) => { const q: any = wM.from(t); if (t === "marketing_campaigns") q.insert = () => ({ select: () => ({ single: async () => ({ data: null, error: { message: "new row violates check constraint \"marketing_campaigns_campaign_type_check\"", code: "23514" } }) }) }); return q } }
    G.__W159K2.db = refusing
    const dbNo = await quiet9(() => KM.createMarketingCampaign({ ctx, campaignName: "Refused by the database", campaignType: VOC[0] }))
    G.__W159K2.db = wM
    check("…a refusal FROM THE DATABASE is read and said ('the database refused it'), never a created campaign", dbNo?.success === false && /the database refused it/.test(String(dbNo?.error)) && !dbNo?.data, dbNo)
    // the Studio door (the one the pickers call), driven: the same words, before the session is even asked
    const STUDIO = await load("app/actions/marketing-studio.ts")
    actAs(seatOf.uA); G.__W159K2.ctxAsked = 0
    const sListing = await quiet9(() => STUDIO.createCampaign({ campaignName: "Spring listing", campaignType: "listing" }))
    check("§9h NEGATIVE (red at base) · the Studio's createCampaign refuses 'listing' in the SAME words, before it asks for the session — nothing written",
      sListing?.success === false && String(sListing?.error) === err && G.__W159K2.ctxAsked === 0 && (wM.writes as any[]).filter((w) => w.table === "marketing_campaigns").length === before, { err: sListing?.error, asked: G.__W159K2.ctxAsked })
    // ONE MAPPING PLACE — every legacy spelling maps onto a LIVE value (vacuous while the map is empty; the predicate is controlled)
    const badTargets = (m: Record<string, string>) => Object.entries(m).filter(([, to]) => !VOC.includes(to))
    check("§9h ONE MAPPING PLACE: lib/kernel/marketing.ts CAMPAIGN_TYPE_LEGACY_SPELLINGS is the only legacy-spelling map, and every target in it is a live value",
      !!KM.CAMPAIGN_TYPE_LEGACY_SPELLINGS && badTargets(KM.CAMPAIGN_TYPE_LEGACY_SPELLINGS).length === 0, KM.CAMPAIGN_TYPE_LEGACY_SPELLINGS)
    check("POSITIVE CONTROL: a map onto a word the database refuses is caught", badTargets({ listing: "listing_page" }).length === 1)
    // the finder: a HARDCODED campaign-type list (a literal union or array) on a creator door that disagrees with the cache
    const hardcodedLists = (src: string): string[][] => [
      ...[...src.matchAll(/campaignType\??\s*:\s*((?:"[a-z_]+"\s*\|\s*)+"[a-z_]+")/g)].map((m) => (m[1].match(/"[a-z_]+"/g) ?? []).map((x) => x.slice(1, -1))),
      ...[...src.matchAll(/\b[A-Z_]*CAMPAIGN_TYPES?\b[^=\n]*=\s*(?:Object\.freeze\()?\[((?:\s*"[a-z_]+"\s*,?)+)\]/g)].map((m) => (m[1].match(/"[a-z_]+"/g) ?? []).map((x) => x.slice(1, -1))),
    ]
    const disagrees = (src: string) => hardcodedLists(src).filter((l) => l.some((v) => !VOC.includes(v)))
    const doors = ["lib/kernel/marketing.ts", "app/actions/marketing-studio.ts", "app/dashboard/marketing/studio/components/ad-os/ad-os-actions.ts"]
    const found = doors.flatMap((p) => disagrees(code(p)).map((l) => `${p}: ${l.join(" | ")}`))
    check("§9h NO CREATOR DOOR carries a hardcoded campaign-type list that disagrees with the cache (kernel · Studio · Ad OS — stripped source)", found.length === 0, found)
    check("POSITIVE CONTROL: the finder sees the base creators' hardcoded list (it disagrees with the cache)", disagrees(`export interface X { campaignType:  "listing" | "brand" | "event" | "seasonal" }`).length === 1)
    check("…and a list of LIVE words is not flagged (the finder judges the words, not the shape)", disagrees(`type T = { campaignType: "ad" | "video" }`).length === 0 && hardcodedLists(`type T = { campaignType: "ad" | "video" }`).length === 1)
    // an INSERT that stores the caller's raw word (a ledger `detail` recording what was asked is not a write of the column)
    const rawTypeInsert = /\.insert\(\{(?:(?!\}\))[\s\S]){0,900}?\bcampaign_type:\s*(?:params|input)\.campaignType/
    // inside the door's OWN function: its start, then the resolver, then the first session / gate call after the start
    const asksFirst = (p: string, fn: string, gate: string) => { const c = code(p), f = c.indexOf(fn), r = c.indexOf("resolveMarketingCampaignType(params.campaignType)", f), g = c.indexOf(gate, f); return f >= 0 && r > f && g > r }
    check("§9h every creator door asks the ONE resolver before it spends or writes: the Studio before the session, the Ad OS door before the compliance gate, and each insert stores the resolver's word (stripped source)",
      asksFirst("app/actions/marketing-studio.ts", "export async function createCampaign(", "getAgentContext(") && asksFirst("app/dashboard/marketing/studio/components/ad-os/ad-os-actions.ts", "export async function launchListingCampaign(", "runComplianceGate(")
        && /campaign_type:\s*type\.campaignType/.test(code("app/actions/marketing-studio.ts")) && /campaign_type:\s*type\.campaignType/.test(code("lib/kernel/marketing.ts"))
        && !doors.some((p) => rawTypeInsert.test(code(p))))
    check("POSITIVE CONTROL: the raw-insert finder sees the base shape (and not a ledger detail that merely records what was asked)",
      rawTypeInsert.test(`.from("marketing_campaigns")\n    .insert({\n      brokerage_id: ctx.brokerageId,\n      campaign_name: input.campaignName.trim(),\n      campaign_type: input.campaignType,\n    })`) && !rawTypeInsert.test(`detail: { campaign_type: params.campaignType, listing_id: null }`)
        && !rawTypeInsert.test(`.insert({ brokerage_id: b }).select("id")\n  detail: { campaign_type: params.campaignType }`))
    // ── §9i (follow-up 3, item 1) THE PICKERS OFFER ONLY WHAT THE DOOR ACCEPTS. Follow-up 2 REPORTED these two pickers (they
    //    offered listing / brand / event / seasonal, which the door refuses); they are now ASSERTED: each builds its options from
    //    the SAME array the door enforces, imports it, offers nothing else, and preselects nothing the door refuses; a legacy value
    //    on an old row is shown in words, read-only (stripped source; every absence claim has a planted positive control) ──
    const cacheArr = (await load("scripts/check-vocabularies.ts")).CHECK_VOCABULARIES?.marketing_campaigns?.campaign_type
    check("§9i ONE ARRAY (red at base) · the door's accepted set (lib/kernel/marketing.ts MARKETING_CAMPAIGN_TYPES) IS the vocabulary cache's array object — the pickers and the door read one list, never a copy that can drift",
      Array.isArray(cacheArr) && cacheArr.length === VOC.length && KM.MARKETING_CAMPAIGN_TYPES === cacheArr, { same: KM.MARKETING_CAMPAIGN_TYPES === cacheArr })
    const VOCSET = new Set(VOC)
    // the campaign-type <Select>: the one whose onValueChange sets the campaign type, from its opening tag to its </Select>
    const typeSelects = (src: string): string[] => {
      const out: string[] = []
      for (const m of src.matchAll(/onValueChange=\{/g)) {
        const i = m.index ?? 0
        if (!/^onValueChange=\{[^\n]{0,160}?(?:setCampaignType\(|campaignType:\s*\w+\b)/.test(src.slice(i, i + 220))) continue
        const s = src.lastIndexOf("<Select", i), e = src.indexOf("</Select>", i)
        if (s >= 0 && e > i) out.push(src.slice(s, e + 9))
      }
      return out
    }
    const offeredLiterals = (region: string): string[] => [...region.matchAll(/<SelectItem\b[^>]*?\bvalue=(?:"([^"]*)"|\{\s*"([^"]*)"\s*\})/g)].map((m) => m[1] ?? m[2])
    const dynamicSources = (region: string): string[] => [...region.matchAll(/\{\s*([A-Za-z_$][\w$.]*)\.map\(/g)].map((m) => m[1])
    const IMPORTS_VOCAB = /import\s*\{[^}]*\bCHECK_VOCABULARIES\b[^}]*\}\s*from\s*["']@\/scripts\/check-vocabularies["']/
    const pickerDefects = (src: string): string[] => {
      const d: string[] = []
      if (!IMPORTS_VOCAB.test(src)) d.push("does not import the enforced vocabulary (CHECK_VOCABULARIES from the generated cache)")
      if (!/\bCAMPAIGN_TYPE_OPTIONS\s*=\s*\(\s*CHECK_VOCABULARIES\.marketing_campaigns\?\.campaign_type\b/.test(src)) d.push("does not build its options from that vocabulary's campaign types")
      const regions = typeSelects(src)
      if (!regions.length) d.push("no campaign-type picker found")
      for (const r of regions) {
        for (const v of offeredLiterals(r)) if (!VOCSET.has(v)) d.push(`offers "${v}", which the door refuses`)
        for (const s of dynamicSources(r)) if (s !== "CAMPAIGN_TYPE_OPTIONS") d.push(`offers options from ${s}, not from the enforced vocabulary`)
        if (!dynamicSources(r).includes("CAMPAIGN_TYPE_OPTIONS")) d.push("the picker does not render CAMPAIGN_TYPE_OPTIONS")
      }
      // a preselected or reset type is a live value or nothing
      for (const m of src.matchAll(/(?:\bcampaignType:\s*|setCampaignType\(\s*|\[\s*campaignType\s*,\s*setCampaignType\s*\]\s*=\s*useState(?:<[^>]*>)?\(\s*)"([^"]*)"/g)) if (m[1] !== "" && !VOCSET.has(m[1])) d.push(`defaults to "${m[1]}", which the door refuses`)
      return d
    }
    const PICKERS = ["app/dashboard/marketing/studio/marketing-studio-client.tsx", "app/dashboard/marketing/studio/components/ad-os/campaign-launcher-panel.tsx"]
    const pickerFindings = PICKERS.map((p) => [p, pickerDefects(code(p))] as const)
    check("§9i (red at base) BOTH Studio campaign-type pickers import the enforced vocabulary, build their options from it, offer nothing else and preselect nothing the door refuses (studio dialog · Ad OS launcher — stripped source)",
      pickerFindings.every(([, d]) => d.length === 0), pickerFindings.filter(([, d]) => d.length))
    const launcherSrc = code(PICKERS[1])
    // planted INSIDE the launcher's own campaign-type picker (any tree that has one), right after its <SelectContent>
    const plantExtra = (src: string): string => { const r = typeSelects(src)[0]; return r ? src.replace(r, r.replace(/<SelectContent>/, `<SelectContent><SelectItem value="brand">Brand</SelectItem>`)) : src }
    check("POSITIVE CONTROL: a PLANTED extra option the door refuses is caught", plantExtra(launcherSrc) !== launcherSrc && pickerDefects(plantExtra(launcherSrc)).some((x) => /offers "brand"/.test(x)))
    check("POSITIVE CONTROL: a picker that stops importing the vocabulary is caught", pickerDefects(launcherSrc.replace(IMPORTS_VOCAB, "")).some((x) => /does not import/.test(x)))
    check("POSITIVE CONTROL: the base shapes are caught — a hand-typed option list, literal refused options, a refused default",
      pickerDefects(`const CAMPAIGN_TYPES = [{ value: "listing", label: "Listing" }]\n<Select value={campaignType} onValueChange={(v) => setCampaignType(v as CampaignMode)}>\n<SelectContent>{CAMPAIGN_TYPES.map((t) => (<SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>))}</SelectContent>\n</Select>`).some((x) => /offers options from CAMPAIGN_TYPES/.test(x))
        && pickerDefects(`<Select value={newCampaign.campaignType} onValueChange={(v) => setNewCampaign({ ...newCampaign, campaignType: v })}><SelectContent><SelectItem value="listing">Listing</SelectItem><SelectItem value="video">Video</SelectItem></SelectContent></Select>`).filter((x) => /offers "/.test(x)).join("|") === `offers "listing", which the door refuses`
        && pickerDefects(`const [campaignType, setCampaignType] = useState<CampaignMode>("listing")`).some((x) => /defaults to "listing"/.test(x)))
    const PL = await load("app/components/layout/plain-label.ts")
    const LBL: Record<string, string> = PL.CAMPAIGN_TYPE_LABEL ?? {}
    const optionWords = (Array.isArray(cacheArr) ? cacheArr : []).map((v: string) => (typeof PL.plainLabel === "function" ? PL.plainLabel(LBL, v) : null))
    check("§9i every option a person reads is a plain-English word (no snake_case, no id), every live type has one, and the word map names no type the door refuses (it labels; it is never a second list)",
      optionWords.length === VOC.length && optionWords.every((w: unknown) => typeof w === "string" && w.length > 0 && !leaks(w)) && VOC.every((v) => !!LBL[v]) && Object.keys(LBL).every((k) => VOCSET.has(k)), { optionWords, labels: LBL })
    const studioSrc = code(PICKERS[0])
    const legacyWord = typeof PL.plainLabel === "function" ? PL.plainLabel(LBL, "listing", "No type recorded") : null
    check("§9i a LEGACY type still stored on an old row is SHOWN in words, read-only, never selectable: every campaign-type badge in the studio reads through campaignTypeWord (no raw stored type rendered) and 'listing' reads 'Listing'",
      legacyWord === "Listing" && /const campaignTypeWord = \(value[^)]*\)[^=]*=>\s*plainLabel\(CAMPAIGN_TYPE_LABEL, value/.test(studioSrc) && (studioSrc.match(/campaignTypeWord\(/g) ?? []).length >= 3 && !/>\s*\{\s*[\w.]+\.campaign_type\s*\}/.test(studioSrc), { legacyWord, badges: (studioSrc.match(/campaignTypeWord\(/g) ?? []).length })
    check("POSITIVE CONTROL: a raw stored type rendered on screen is caught", />\s*\{\s*[\w.]+\.campaign_type\s*\}/.test(`<Badge variant="outline" className="capitalize">{campaign.campaign_type}</Badge>`))
    G.__W159K2.db = null
  }

  // ── §9j (follow-up 3, item 2) HANDED OVER IS NOT DELIVERED — in the two readers that still counted it. The newsletter analytics
  //    (app/actions/ai-newsletter.ts getNewsletterAnalytics) counted sent_at as "delivered" and divided opens by it; the topic ROI
  //    brief (lib/content-intel/topic-intelligence.ts) counted a provider-ACCEPTED send as a delivered asset. Both now count through
  //    THE ONE evidence count (lib/outcomes/reconciliation.ts countCampaignDeliveryEvidence — the roll-up's), driven here ──
  {
    const NL = U(470)
    // memSupabase returns rows, not a head count: this wrapper answers `{ count, head: true }` the way PostgREST does (data null)
    const counted = (m: any) => new Proxy(m, { get: (t: any, k: string | symbol) => k !== "from" ? t[k] : (tb: string) => {
      const q = t.from(tb); let head = false
      const sel = q.select, th = q.then
      q.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.head) head = true; return sel.call(q, c) }
      q.then = (res: any, rej?: any) => th.call(q, (r: any) => res(head && !r.error ? { data: null, error: null, count: Array.isArray(r.data) ? r.data.length : 0 } : r), rej)
      return q
    } })
    const send = { id: U(472), brokerage_id: K.bA, campaign_id: NL, status: "sent", sent_at: "2026-03-09T15:00:00Z", provider_message_id: "sgsim-nl-1", opened_at: null, clicked_at: null }
    const claim = (b: string, verdict: string) => ({ id: randomUUID(), brokerage_id: b, channel: "email", entity_type: "newsletter_campaign", entity_id: NL, provider_ref: "sgsim-nl-1", verdict })
    const nlWorld = (claims: any[], sends: any[] = [send], extra: Record<string, unknown> = {}) => counted(memSupabase({
      newsletter_campaigns: [{ id: NL, brokerage_id: K.bA, agent_id: K.agA }], newsletter_sends: sends, newsletter_scheduled_sends: [], outcome_reconciliations: claims,
    }, { uuidIds: true, ...extra }))
    const NLA = await load("app/actions/ai-newsletter.ts")
    const analytics = async (db: any) => { G.__W159K2.db = db; actAs(seatOf.uA); return quiet9(() => NLA.getNewsletterAnalytics({ newsletterId: NL })) }
    const handed = await analytics(nlWorld([claim(K.bA, "pending")]))
    check("§9j NEGATIVE (red at base) · NEWSLETTER ANALYTICS: one message handed to the provider and NOT confirmed reads delivered 0 and 'Sent, delivery not yet confirmed'; the open rate is WITHHELD (null, never 0%)",
      handed?.success === true && handed.analytics?.delivered === 0 && handed.analytics?.sent === 1 && handed.analytics?.deliveryStatus === "Sent, delivery not yet confirmed" && handed.analytics?.openRate === null && !leaks(handed.analytics?.deliveryStatus), handed?.analytics ?? handed)
    const cross = await analytics(nlWorld([claim(K.bA, "pending"), claim(K.bB, "confirmed")]))
    check("…NEGATIVE · another tenant's CONFIRMED claim on the same campaign id changes nothing (delivered 0)", cross?.success === true && cross.analytics?.delivered === 0, cross?.analytics ?? cross)
    const bounced = await analytics(nlWorld([claim(K.bA, "contradicted")], [{ ...send, status: "bounced" }]))
    check("…NEGATIVE · a bounce (the provider CONTRADICTED the hand-over) is never delivered", bounced?.success === true && bounced.analytics?.delivered === 0 && bounced.analytics?.bounced === 1 && bounced.analytics?.openRate === null, bounced?.analytics ?? bounced)
    const confirmed = await analytics(nlWorld([claim(K.bA, "confirmed")]))
    check("§9j POSITIVE · the provider CONFIRMED it: delivered 1, 'Delivered (provider confirmed): 1 of 1', and the open rate is over the CONFIRMED denominator (0 opens of 1 → 0%)",
      confirmed?.success === true && confirmed.analytics?.delivered === 1 && confirmed.analytics?.deliveryStatus === "Delivered (provider confirmed): 1 of 1" && confirmed.analytics?.openRate === 0, confirmed?.analytics ?? confirmed)
    const openedOnly = await analytics(nlWorld([claim(K.bA, "pending")], [{ ...send, status: "opened", opened_at: "2026-03-09T18:00:00Z" }]))
    check("…an OPEN the provider reported is itself proof of arrival — delivered is never below opened (1 open of 1 → 100%), and never the sum of the two",
      openedOnly?.success === true && openedOnly.analytics?.delivered === 1 && openedOnly.analytics?.openRate === 100, openedOnly?.analytics ?? openedOnly)
    const refused = await analytics(nlWorld([], [send], { refuse: { outcome_reconciliations: "permission denied for table outcome_reconciliations" } }))
    check("…FAIL CLOSED · a refused read of the confirmations is a refusal in words, never a delivered 0 dressed as a measurement",
      refused?.success === false && /delivery confirmations/.test(String(refused?.error)), refused)
    const nlUi = code("app/newsletters/newsletters-client.tsx")
    check("§9j the newsletter screen shows Delivered from the confirmed count or the words, and a withheld rate as words — never `openRate ?? 0` (stripped source)",
      /label:\s*"Delivered"[\s\S]{0,300}analytics\.deliveryStatus/.test(nlUi) && /typeof \(analyticsData as any\)\.analytics\.openRate === "number"/.test(nlUi) && !/analytics\.openRate \?\? 0\)/.test(nlUi))
    check("POSITIVE CONTROL: the base tile (a null rate rendered as 0.0%) is caught", /analytics\.openRate \?\? 0\)/.test(`{ label: "Open Rate", value: \`\${((analyticsData as any).analytics.openRate ?? 0).toFixed(1)}%\` }`))
    // the topic ROI brief over the same message
    const TI = await load("lib/content-intel/topic-intelligence.ts")
    const NOWT = new Date("2026-03-10T12:00:00Z")
    const tiWorld = (claims: any[]) => counted(memSupabase({
      lead_scraping_markets: [], content_topic_bank: [],
      vendor_usage_tracking: [{ id: randomUUID(), brokerage_id: K.bA, vendor_name: "exa", total_cost: 1, created_at: "2026-03-09T00:00:00Z", request_metadata: { system_source: "local_intel" } }],
      content_topic_uses: [{ id: randomUUID(), brokerage_id: K.bA, topic_id: randomUUID(), asset_type: "newsletter_campaign", asset_id: NL, used_at: "2026-03-09T00:00:00Z" }],
      newsletter_sends: [send], outcome_reconciliations: claims,
    }, { uuidIds: true }))
    const brief = (db: any) => quiet9(() => TI.buildTerritoryIntelligenceBrief(db, K.bA, { now: NOWT, includeCost: true }))
    const tHanded = await brief(tiWorld([claim(K.bA, "pending")]))
    check("§9j NEGATIVE (red at base) · TOPIC ROI BRIEF: the same handed-over, unconfirmed newsletter is NOT a delivered asset (0 of 1); cost per delivered asset stays UNKNOWN; the basis says 'sent, delivery not yet confirmed'",
      tHanded?.cost?.deliveredByChannel?.newsletter_campaign?.delivered === 0 && tHanded.cost.deliveredByChannel.newsletter_campaign.sentNotConfirmed === 1 && tHanded.cost.deliveredAssets === 0 && tHanded.cost.costPerDeliveredAsset === null && /sent, delivery not yet confirmed/.test(String(tHanded.cost.deliveryBasis)), tHanded?.cost ?? tHanded)
    const tCross = await brief(tiWorld([claim(K.bA, "pending"), claim(K.bB, "confirmed")]))
    check("…NEGATIVE · another tenant's confirmed claim changes nothing (0 delivered)", tCross?.cost?.deliveredAssets === 0, tCross?.cost)
    const tConf = await brief(tiWorld([claim(K.bA, "confirmed")]))
    check("§9j POSITIVE · once the provider CONFIRMS it the newsletter is a delivered asset (1 of 1) and the cost per delivered asset is measured ($1)",
      tConf?.cost?.deliveredByChannel?.newsletter_campaign?.delivered === 1 && tConf.cost.deliveredAssets === 1 && tConf.cost.costPerDeliveredAsset === 1, tConf?.cost)
    check("§9j ONE COUNT: both readers import countCampaignDeliveryEvidence from the reconciliation module (stripped source) — no reader re-derives 'delivered' from sent_at or a bare accepted status",
      [code("app/actions/ai-newsletter.ts"), code("lib/content-intel/topic-intelligence.ts")].every((s) => /import\s*\{[^}]*\bcountCampaignDeliveryEvidence\b[^}]*\}\s*from\s*["'](?:@\/lib|\.\.)\/outcomes\/reconciliation["']/.test(s))
        && !/deliveredCount\s*=\s*\w+\.count/.test(code("app/actions/ai-newsletter.ts")))
    check("POSITIVE CONTROL: the base newsletter shape (delivered taken from the sent_at count) is caught", /deliveredCount\s*=\s*\w+\.count/.test(`const deliveredCount = delivered.count ?? 0`))
    G.__W159K2.db = null
  }
}
const managerName = (key: string): string | null => { try { return (G.__W159K2.managers ?? {})[key] ?? null } catch { return null } }

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_K2_FAIL`); process.exit(1) })
