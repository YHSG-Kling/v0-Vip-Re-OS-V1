/**
 * scripts/wave160-lv-leads-guard.ts  (npm run test:wave160-lv-leads)
 *
 * LV-LEADS (wave 160): lead attribution and "route to who paid" (owner 2026-12-29, OI-W160-2). SIMULATED: the real Meta
 * ingest, consented capture, contact resolver, lead assigner and cost resolver on an in-memory database; Meta Graph is stubbed.
 *
 *   §1 the five journeys (agent / team / brokerage paid, inactive paying agent, unattributed) through ingestMetaLeadByRef
 *   §2 adverse: duplicate callback, wrong tenant, a payer with no agent seat (an AI seat), an existing agent keeps the person,
 *      a refused campaign read, mutation control (payer key removed)
 *   §3 the lead path (autoAssignLead): qualified first, payer rung, book transfer, team tier off-board
 *   §4 P1-3 cost join, form / listing attribution, the Page mapping and token   §5 review cases (Meta time bound, cover, parked bell)
 *
 * REBUILT 2026-12-30 after the container change, from the lane's surviving transcript (check names verbatim, setups re-derived).
 *
 * BLIND SPOTS: no RLS / CHECK / FK in memory; Meta's field answer is stubbed (live leadgen needs leads_retrieval — unverified);
 * the HTTP doors and client forms are read as stripped source; QR, open-house and embed doors carry no ad tags; a campaign id in
 * a visitor's URL is tenant-verified but not proof of a click.
 */
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"

const G = globalThis as any
G.__LVL = { svc: null as MemClient | null, graph: [] as any[], posts: [] as any[], graphError: null as string | null, pages: null as any, campaign: null as string | null, assigned: [] as any[] }
const STUB: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/kernel/resource-allocation": "export async function consultLeadAssignmentRecommendation(){ const p = globalThis.__LVL.consume; return p ? { mode: 'consume', consumeAgentId: p, recommendedAgentId: p, proposalId: null, note: 'consume' } : { mode: 'off', consumeAgentId: null, recommendedAgentId: null, proposalId: null, note: '' } }",
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__LVL.svc",
  "@/lib/supabase/server": "export const createClient = async () => globalThis.__LVL.svc",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){ return { inserted: true, lifecycleEventId: 'ev-1', fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: { id: 'ev-1' }, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ }",
  "@/lib/enrichment/contact-enrichment-core": "export async function queueContactEnrichment(){ return { queued: true } }",
  "@/lib/kernel/client-welcome": "export async function ensureClientWelcome(){ return {} }; export function resolveWelcomeManagers(){ return ['listing_concierge'] }",
  "@/lib/portal/portal-invite-core": "export async function createSystemPortalInvite(){ return { granted: true } }",
  "@/lib/contact-promotion/welcome-avatar-video": "export async function ensureWelcomeAvatarVideo(){ return { warnings: [] } }",
  "@/lib/kernel/lead-acquisition-handlers": "export async function handleLeadAssigned(p){ globalThis.__LVL.assigned.push(p) }; export async function handleISAQualificationStarted(){ }",
  "@/lib/providers/meta/client": "export async function graphGet(t, path, params){ globalThis.__LVL.graph.push({ path, params }); const L = globalThis.__LVL; if (L.providerState && params?.fields === 'effective_status') return { ok: true, status: 200, error: null, data: { effective_status: L.providerState } }; if (path[1] === 'permissions') return { ok: true, status: 200, error: null, data: { data: (L.permissions ?? ['pages_show_list','pages_read_engagement','leads_retrieval','pages_manage_metadata']).map((p) => ({ permission: p, status: 'granted' })) } }; if (path[0] === 'me') return { ok: true, status: 200, error: null, data: L.pages[params.after ? 1 : 0] }; if (L.graphError) return { ok: false, status: 400, error: L.graphError, data: null }; return { ok: true, status: 200, error: null, data: { field_data: globalThis.__LVL.fields, ad_id: 'ad-9', adset_id: 'set-9', campaign_id: globalThis.__LVL.campaign, created_time: L.createdTime ?? new Date().toISOString(), is_organic: L.isOrganic ?? false } } }; export async function graphPost(token, path, body){ globalThis.__LVL.posts.push({ token, path, body }); return path[0] === 'pg-bad' ? { ok: false, status: 403, error: '(#200) Requires pages_manage_metadata', data: null } : { ok: true, status: 200, error: null, data: { success: true } } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    // Only the bell action gets the stand-in seat; every other importer of the acting context gets the real one.
    const body = spec === "@/lib/platform/acting-context" && String(ctx.parentURL).endsWith("/app/actions/notifications.ts") ? "export async function resolveWriteContext(){ return { ok: true, userId: globalThis.__LVL.user, actorUserId: globalThis.__LVL.user, brokerageId: '00000000-0000-4000-8000-000000000001', db: globalThis.__LVL.svc } }; export async function resolveActingContext(){ return resolveWriteContext() }" : spec === "@/lib/billing/billing-access" && String(ctx.parentURL).endsWith("/lib/kernel/ads.ts") ? "export async function mayUseFeature(){ return globalThis.__LVL.noAds ? { allowed: false, reason: 'no ads feature' } : { allowed: true } }" : STUB[spec]
    if (body !== undefined) return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
    return next(spec, ctx)
  },
})

let pass = 0, fail = 0
const check = (n: string, c: boolean, d?: unknown) => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; console.log(`  ✗ ${n}${d === undefined ? "" : ` — ${JSON.stringify(d)}`}`) } }
const src = (p: string) => stripComments(readFileSync(p, "utf8"))
const rows = (c: MemClient, t: string) => (c.tables[t] ?? []) as any[]

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const A = U(1), B = U(2)
const HOUSE = U(10), PAYER = U(11), GONE = U(12), TEAMMATE = U(13), COVER = U(14)
const HOUSE_U = U(20), PAYER_U = U(21), GONE_U = U(22), TEAMMATE_U = U(23), COVER_U = U(24), AI_U = U(29)
const TEAM = U(30), PAGE = "page-lvl"
const NAMES: Record<string, string> = { [HOUSE]: "house agent (brokerage rules)", [PAYER]: "paying agent", [GONE]: "inactive agent", [TEAMMATE]: "team member", [COVER]: "covering agent" }

const agent = (id: string, user_id: string, created: string, extra: Record<string, unknown> = {}) => ({ id, user_id, brokerage_id: A, is_active: true, status: "active", team_id: null, created_at: created, ...extra })
const campaign = (n: number, payer: { owner_type: string; owner_id: string } | null, extra: Record<string, unknown> = {}) => ({
  id: U(100 + n), brokerage_id: A, platform: "facebook", status: "live",
  // OI-W160-12: an agent-paid ad is one the agent made, billed to the agent's own account (pc-<their user id>).
  ...(payer?.owner_type === "agent" ? { agent_user_id: payer.owner_id, created_by: payer.owner_id } : {}), marketing_campaign_id: U(200 + n), lifetime_budget: 30,
  targeting_config: { external_campaign_id: `meta-${n}`, ...(payer ? { payer: { ...payer, credential_id: `pc-${payer.owner_id}` } } : {}) }, ...extra,
})
const CAMPAIGNS = () => [
  campaign(1, { owner_type: "agent", owner_id: PAYER_U }),
  campaign(2, { owner_type: "team", owner_id: TEAM }),
  campaign(3, { owner_type: "brokerage", owner_id: A }),
  campaign(4, { owner_type: "agent", owner_id: GONE_U }),
  campaign(5, { owner_type: "agent", owner_id: AI_U }),
  campaign(6, { owner_type: "agent", owner_id: PAYER_U }, { brokerage_id: B }),
]
const OWN_ACCOUNTS = () => [PAYER_U, GONE_U, AI_U].map((u) => ({ id: `pc-${u}`, platform: "facebook", account_id: `own-${u}`, config: {}, owner_type: "agent", owner_id: u, brokerage_id: A, access_token: "tok" }))
function db(over: Record<string, any[]> = {}, opts: Record<string, unknown> = {}, plan = "brokerage"): MemClient {
  const svc = memSupabase({
    brokerages: [{ id: A, name: "Alpha Realty", plan_tier: plan, default_assignment_method: "round_robin" }],
    // HOUSE is older than everybody, so the brokerage's own rules start with it.
    agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01"), agent(GONE, GONE_U, "2026-03-01", { is_active: false }), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM }), agent(COVER, COVER_U, "2026-05-01")],
    teams: [{ id: TEAM, brokerage_id: A, team_lead_id: TEAMMATE_U, deleted_at: null, created_at: "2026-01-01" }],
    ad_campaigns: CAMPAIGNS(),
    platform_credentials: [{ id: "pc-1", platform: "facebook", account_id: "999111", config: { [`page_${PAGE}`]: "1" }, owner_type: "brokerage", brokerage_id: A, access_token: "tok-plain" }],
    contacts: [], leads: [], contact_consent_events: [], contact_suppression_list: [], platform_suppression_list: [], compliance_events: [], activities: [],
    self_heal_events: [], contact_notes: [], showings: [], sequence_enrollments: [], lead_enrichment_queue: [], manager_signals: [], agent_action_ledger: [], lifecycle_events: [], person_identities: [],
    person_identity_evidence: [], lead_score_history: [], assignment_rules: [], notifications: [], transactions: [], agent_book_transfers: [],
    assignment_log: [], ad_lead_form_legal_content: [], brokerage_settings: [], raw_scraped_leads: [], ...over,
    ...{ platform_credentials: [...(over.platform_credentials ?? [{ id: "pc-1", platform: "facebook", account_id: "999111", config: { [`page_${PAGE}`]: "1" }, owner_type: "brokerage", brokerage_id: A, access_token: "tok-plain" }]), ...OWN_ACCOUNTS()] },
  }, { uuidIds: true, unique: { agent_action_ledger: [["brokerage_id", "idempotency_key"]] }, ...opts })
  ;(svc as any).rpc = async () => ({ data: null, error: null })
  G.__LVL.svc = svc
  return svc
}

async function metaLead(svc: MemClient, campaignNo: number | null, name: string, leadgenId = `lg-${name}`) {
  const { ingestMetaLeadByRef } = await import("../lib/ads/ad-lead-intake")
  G.__LVL.campaign = campaignNo === null ? null : `meta-${campaignNo}`
  G.__LVL.fields = [{ name: "first_name", values: [name] }, { name: "last_name", values: ["Tester"] }, { name: "email", values: [`${name}@example.test`] }]
  const r = await ingestMetaLeadByRef(svc as never, { pageId: PAGE, leadgenId, adId: "ad-9", adSetId: "set-9" })
  const contact = rows(svc, "contacts").find((c) => c.id === r.contactId) ?? null
  return { r, contact }
}

/** A table whose every read / write is refused (supabase-js resolves refusals). */
function refusedTable(message: string): any {
  const res = { data: null, error: { message } }
  const q: any = new Proxy({}, { get: (_t, k) => k === "then" ? (f: any) => f(res) : k === "single" || k === "maybeSingle" ? async () => res : () => q })
  return q
}

async function main() {
  console.log("━━ LV-LEADS — ROUTE TO WHO PAID (wave 160, SIMULATED) ━━")

  console.log("\n§1 — the five journeys (Meta lead form → contact)")
  const table: string[] = []
  const journey = async (label: string, no: number | null, name: string, plan = "brokerage") => {
    const svc = db({}, {}, plan)
    const { r, contact } = await metaLead(svc, no, name)
    const captured = rows(svc, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment
    table.push(`  | ${label} | ${NAMES[contact?.agent_id] ?? contact?.agent_id ?? r.stage} | ${captured?.method ?? "?"} | team_id=${contact?.team_id ? "payer team" : "none"} | campaign=${contact?.campaign_attribution_id ? "stamped" : "none"} |`)
    return { svc, r, contact, captured }
  }
  // RULE MOVED BY THE OWNER ("Route to who paid"): OI-W160-12 "Agent may pay" — inside a brokerage tenant too.
  const j1 = await journey("agent-paid (brokerage tenant)", 1, "ana")
  check("agent-paid → the paying agent, at once, reason recorded", j1.contact?.agent_id === PAYER && j1.captured?.method === "paid_source" && /this agent paid for/.test(j1.captured?.reason ?? ""), { c: j1.contact, a: j1.captured })
  check("…campaign_attribution_id = the marketing campaign; metadata.ad_campaign_id = the ad campaign; payer kept",
    j1.contact?.campaign_attribution_id === U(201) && j1.contact?.metadata?.ad_campaign_id === U(101) && j1.contact?.metadata?.paid_source?.owner_id === PAYER_U, j1.contact)
  check("…and Graph was asked for campaign_id, ad_id, adset_id", /campaign_id/.test(G.__LVL.graph.find((g: any) => /field_data/.test(g.params?.fields ?? ""))?.params.fields ?? ""), G.__LVL.graph)
  const j2 = await journey("team-paid", 2, "bo")
  check("team-paid → the team's own routing picks a member; contacts.team_id = the payer team; reason recorded", j2.contact?.agent_id === TEAMMATE && j2.contact?.team_id === TEAM && /team paid/.test(j2.captured?.reason ?? ""), { c: j2.contact, a: j2.captured })
  const j3 = await journey("brokerage-paid", 3, "cy")
  check("brokerage-paid → the brokerage's own rules, as before", j3.contact?.agent_id === HOUSE && j3.captured?.method !== "paid_source" && !!j3.contact?.campaign_attribution_id, j3.contact)
  const j4 = await journey("inactive paying agent", 4, "di")
  check("inactive paying agent → falls through to the rules, never the inactive agent", j4.contact?.agent_id === HOUSE && j4.captured?.method !== "paid_source", j4.contact)
  check("…and the record says why", /paid by agent .*inactive — routed by the brokerage's own rules; assigned: agent/.test(j4.captured?.reason ?? ""), j4.captured)
  const j5 = await journey("unattributed", null, "ed")
  check("unattributed → the brokerage's rules; nothing stamped", j5.contact?.agent_id === HOUSE && !j5.contact?.campaign_attribution_id && !j5.contact?.metadata?.ad_campaign_id, j5.contact)
  console.log(table.join("\n"))

  console.log("\n§2 — adverse")
  {
    const svc = db({}, {}, "solo_agent")
    const first = await metaLead(svc, 1, "fi", "lg-dup")
    await metaLead(svc, 1, "fi", "lg-dup")
    check("duplicate callback → one contact, same agent", rows(svc, "contacts").length === 1 && first.contact?.agent_id === PAYER, rows(svc, "contacts").length)
    const wrong = await metaLead(db(), 6, "gu")
    check("wrong tenant: another brokerage's campaign id is never ours → unattributed", wrong.contact?.agent_id === HOUSE && !wrong.contact?.campaign_attribution_id, wrong.contact)
    const ai = await metaLead(db(), 5, "hal")
    check("a payer with no agent seat (an AI / staff seat) takes no person", ai.contact?.agent_id === HOUSE, ai.contact)
    const owned = db({ contacts: [{ id: U(600), brokerage_id: A, first_name: "ivy", last_name: "Tester", email: "ivy@example.test", agent_id: HOUSE, metadata: null, deleted_at: null }] })
    await metaLead(owned, 1, "ivy")
    check("an existing agent keeps the person (no reassignment by buying an ad)", rows(owned, "contacts").length === 1 && rows(owned, "contacts")[0].agent_id === HOUSE, rows(owned, "contacts"))
    const refused = db()
    const orig = (refused as any).from.bind(refused)
    ;(refused as any).from = (t: string) => t === "ad_campaigns" ? refusedTable("ad_campaigns refused") : orig(t)
    const rf = await metaLead(refused, 1, "jo")
    check("a refused campaign read PARKS the lead (retryable), nothing written", (rf.r.stage === "capture_failed" || rf.r.stage === "graph_error") && rows(refused, "contacts").length === 0, rf.r)
    const m = await metaLead(db({ ad_campaigns: [campaign(1, null)] }), 1, "kim")
    check("MUTATION CONTROL: the same campaign with the payer key removed no longer reaches the payer", m.contact?.agent_id === HOUSE, m.contact)
    const unmapped = db({ platform_credentials: [{ id: "pc-1", platform: "facebook", account_id: "999111", config: {}, brokerage_id: A, access_token: "tok-plain" }] })
    check("MUTATION CONTROL (Page map): account_id is the AD ACCOUNT, so without the recorded Page the lead is parked", (await metaLead(unmapped, 1, "lou")).r.stage === "no_credential")
    const both = db()
    await Promise.all([metaLead(both, 1, "max", "lg-c"), metaLead(both, 1, "max", "lg-c")])
    check("CONCURRENT duplicate webhooks → one contact", rows(both, "contacts").length === 1, rows(both, "contacts").length)
  }

  console.log("\n§3 — the lead path (autoAssignLead)")
  const SECOND = U(16), SECOND_U = U(26)
  const { autoAssignLead } = await import("../lib/lead-assignment/tier-routing")
  const lead = async (n: number | null, over: Record<string, any[]> = {}, extra: Record<string, unknown> = {}, plan = "brokerage") => {
    const svc = db({ ...over, leads: [{ id: U(500), brokerage_id: A, status: "new", lead_stage: "qualified", lead_type: "buyer", source: "facebook_ads", agent_id: null,
      // RULE MOVED BY THE OWNER ("Route to who paid"): the captured page URL carries the click id, or the tag does not count.
      source_page_url: n === null ? null : `https://app.example.test/?ad_campaign_id=${U(100 + n)}&fbclid=IwAR-test`, ...extra }] }, {}, plan)
    G.__LVL.assigned.length = 0
    const out: any = await autoAssignLead({ leadId: U(500), brokerageId: A, trigger: "ai_isa_qualified" })
    return { out, to: G.__LVL.assigned.at(-1)?.agentId as string | undefined }
  }
  const solo = (n: number, over: Record<string, any[]> = {}) => lead(n, over, {}, "solo_agent")
  const roster = (...more: any[]) => ({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01"), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM }), ...more] })
  {
    const unq = await lead(1, {}, { lead_stage: "new" })
    check("an UNQUALIFIED paid lead stays with the brokerage", !unq.out.assigned && !unq.to, unq.out)
    const q = await solo(1)
    check("qualified agent-paid lead → the paying agent, reason in routing_reason", q.to === PAYER && /paid-source owner/.test(q.out.reason), q.out)
    // A stored lead is judged at ITS capture time, not the day it is routed.
    const old = await lead(1, { ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { end_date: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10) })] }, { created_at: new Date(Date.now() - 22 * 86_400_000).toISOString() }, "solo_agent")
    check("r7 P1: a lead captured inside the run and routed after it still reaches the payer", old.to === PAYER, old.out)

    const t = await lead(2)
    check("qualified team-paid lead → the team's board", t.to === TEAMMATE && /team paid/.test(t.out.reason), t.out)
    const br = await lead(3)
    check("qualified brokerage-paid lead → the brokerage's rules", br.to === HOUSE && !/paid-source/.test(br.out.reason), br.out)
    const gone = await solo(4)
    check("inactive paying agent → rules, and the skip is said", gone.to === HOUSE && /paid-source owner rule skipped/.test(gone.out.reason), gone.out)
    const book = await solo(1, { agent_book_transfers: [{ id: "bt", brokerage_id: A, from_agent_id: PAYER, to_agent_id: COVER, status: "active", created_at: "2026-06-01" }] })
    check("paying agent's book on an open transfer → the covering agent", book.to === COVER, book.out)
    // RULE MOVED BY THE OWNER ("Route to who paid"): an agent-paid lead goes to that agent, never the team rotation.
    const off = await lead(1, {}, {}, "team")
    check("team tier: a paying agent off the team's board still gets their own lead", off.to === PAYER, off.out)
    const offUnpaid = await lead(null, {}, {}, "team")
    check("…CONTROL: an unpaid lead there goes to the team", offUnpaid.to === TEAMMATE, offUnpaid.out)
    const organic = await lead(null, {}, { campaign_attribution_id: U(201) })
    check("a marketing campaign id with no ad tag is NOT paid on the lead path", organic.to === HOUSE && !/paid-source/.test(organic.out.reason), organic.out)
  }

  console.log("\n§3b — a paying team's own routing, never widened")
  {
    const two = () => roster(agent(SECOND, SECOND_U, "2026-06-01", { team_id: TEAM }))
    const rule = (n: number, over: Record<string, unknown>) => ({ id: U(800 + n), brokerage_id: A, name: `rule ${n}`, rule_type: "round_robin", conditions: {}, agent_ids: [], team_id: null, priority: 1, is_active: true, times_triggered: 0, ...over })
    const ruled = await lead(2, { ...two(), assignment_rules: [rule(1, { team_id: TEAM, agent_ids: [SECOND] })] })
    check("the team lead's RULE decides, not the default method", ruled.to === SECOND && /matched rule/.test(ruled.out.reason), ruled.out)
    const foreign = await lead(2, { ...two(), assignment_rules: [rule(2, { agent_ids: [HOUSE], priority: 99 }), rule(1, { team_id: TEAM, agent_ids: [SECOND] })] })
    check("a brokerage rule naming an outsider cannot take it or hide the team's rule", foreign.to === SECOND, foreign.out)
    const cForeign = db({ ...two(), assignment_rules: [rule(2, { agent_ids: [HOUSE], priority: 99 }), rule(1, { team_id: TEAM, agent_ids: [SECOND] })] })
    check("…nor on the contact path", (await metaLead(cForeign, 2, "mel")).contact?.agent_id === SECOND)
    const cEmpty = db({ ...two(), assignment_rules: [rule(2, { priority: 99 }), rule(1, { team_id: TEAM, agent_ids: [SECOND] })] })
    check("a brokerage rule naming nobody is never widened into the team", (await metaLead(cEmpty, 2, "moe")).contact?.agent_id === SECOND)
    const cover = await lead(2, roster({ ...agent(HOUSE, HOUSE_U, "2026-01-01") }).agents ? { agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM, covering_agent_id: HOUSE, coverage_until: "2099-01-01" })] } : {})
    check("the coverage hop never leaves the team (lead path)", cover.to === TEAMMATE, cover.out)
    const c = db({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM, covering_agent_id: HOUSE, coverage_until: "2099-01-01" })] })
    check("…nor on the contact path (cover)", (await metaLead(c, 2, "nia")).contact?.agent_id === TEAMMATE)
    const tt = await lead(2, {}, {}, "team")
    check("TEAM-TIER tenant: the team's account is the tenant's own → normal tenant routing, no paid rung", tt.to === TEAMMATE && !/paid-source/.test(tt.out.reason), tt.out)
    const manual = db({ brokerages: [{ id: A, name: "Alpha Realty", plan_tier: "brokerage", default_assignment_method: "manual" }], users: [{ id: U(40), brokerage_id: A, user_type: "broker" }] })
    const h = await metaLead(manual, 2, "oz")
    check("team-paid under a Manual default → PARKED with the brokerage (contact, no agent, team kept), never rejected", h.r.stage === "ingested" && !!h.contact && h.contact.agent_id === null && h.contact.team_id === TEAM, { r: h.r, c: h.contact })
    const bells = rows(manual, "notifications").filter((n) => n.type === "paid_contact_lead_desk")
    check("…and the lead desk is told once", bells.length === 1 && bells[0].user_id === U(40), bells)
  }

  console.log("\n§4 — cost, doors, the Page map")
  {
    const { resolveLeadAcquisitionCost } = await import("../lib/contact-promotion/acquisition-cost")
    const one = db({ leads: [{ id: U(500), brokerage_id: A, campaign_attribution_id: U(203) }], vendor_usage_tracking: [] })
    const cost = await resolveLeadAcquisitionCost(one, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(203) })
    check("P1-3: a paid lead's tenant cost is the ad budget, joined on ad_campaigns.marketing_campaign_id", cost.campaignCostShare === 30 && cost.acquisitionCost === 30, cost)
    const two = db({}, {}, "solo_agent")
    Object.assign(two.tables, { ad_campaigns: [campaign(1, { owner_type: "brokerage", owner_id: A }), campaign(9, { owner_type: "agent", owner_id: PAYER_U }, { marketing_campaign_id: U(201), lifetime_budget: 50 })], leads: [{ id: U(500), brokerage_id: A, campaign_attribution_id: U(201) }], vendor_usage_tracking: [] })
    const pooled = await resolveLeadAcquisitionCost(two, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(201) })
    check("untagged: only the brokerage-paid budget is pooled", pooled.campaignCostShare === 30, pooled)
    const fromAgentAd = await resolveLeadAcquisitionCost(two, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(201), adCampaignId: U(109) })
    check("a lead from the agent's ad carries none of the brokerage's budget", fromAgentAd.campaignCostShare === null && fromAgentAd.acquisitionCost === null, fromAgentAd)
    const inBrokerage = db({ ad_campaigns: [campaign(9, { owner_type: "agent", owner_id: PAYER_U }, { marketing_campaign_id: U(201), lifetime_budget: 50 })], leads: [{ id: U(500), brokerage_id: A, campaign_attribution_id: U(201) }], vendor_usage_tracking: [] })
    const bc = await resolveLeadAcquisitionCost(inBrokerage, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(201) })
    check("W12: the brokerage's lead cost leaves the agent's budget out", bc.campaignCostShare === null, bc)

    const { captureAttributionFields } = await import("../lib/lead-magnets/attribution")
    const { captureContact } = await import("../lib/contact-pipeline/contact-capture")
    // The landing page is passed only so this runs at base too, where the page still gated the tag.
    const fields = (q: string, landing: unknown = { kind: "site" }) => (captureAttributionFields as any)(q, landing)
    const web = async (s: MemClient, q: string, _landing?: unknown) => {
      const c = await captureContact({ brokerageId: A, source: "website", first_name: "Mo", last_name: "Web", email: "mo@example.test", tcpa_consent: false, ownerAgentId: HOUSE, ...fields(q, _landing) } as never, { client: s as never })
      return rows(s, "contacts").find((x) => x.id === c.contactId)
    }
    // RULE MOVED BY THE OWNER ("Route to who paid"): a web tag counts for an agent or a team only with the ad platform's click id.
    const tag = `?ad_campaign_id=${U(101)}&utm_source=facebook&utm_medium=paid_social&fbclid=IwAR-test`
    const listingAd = () => [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { targeting_config: { listing_id: U(701), payer: { owner_type: "agent", owner_id: PAYER_U, credential_id: `pc-${PAYER_U}` } } })]
    const site = await web(db({}, {}, "solo_agent"), tag, { kind: "site" })
    check("POSITIVE CONTROL: a live site ad's tag on the website → payer, attribution + utm", site?.agent_id === PAYER && site?.campaign_attribution_id === U(201) && site?.utm_source === "facebook", site)
    const same = await web(db({ ad_campaigns: listingAd() }, {}, "solo_agent"), tag, { kind: "listing", id: U(701) })
    check("the ad for THIS listing, on this listing's door → payer", same?.agent_id === PAYER, same)
    // RULE MOVED BY THE OWNER ("Route to who paid"): the tag names the payer on any page.
    for (const [name, over, door] of [
      ["another listing's page", { ad_campaigns: listingAd() }, { kind: "listing", id: U(702) }],
      ["a form the ad does not point at", {}, { kind: "form", id: U(800) }],
      ["the brand site, for a listing ad", { ad_campaigns: listingAd() }, { kind: "site" }],
    ] as const) {
      const r = await web(db(over as never, {}, "brokerage"), tag, door)
      check(`r6: agent-paid tag landing on ${name} → the agent who paid`, r?.agent_id === PAYER && !!r?.metadata?.paid_source, r)
    }
    // Restored from r5, in the new rule's form.
    const ownPage = () => db({ ad_campaigns: listingAd(), listings: [{ id: U(701), brokerage_id: A, slug: "12-oak" }] })
    const ownHit = await web(ownPage(), tag, undefined)
    check("r7: an agent-paid ad's click (the listing's own page) routes to that agent", ownHit?.agent_id === PAYER, ownHit?.agent_id)
    // RULE MOVED BY THE OWNER ("Route to who paid"): another listing's page no longer unpays the click (case above, "another listing's page").
    const elsewhere = await web(db({ ad_campaigns: listingAd() }), "?utm_source=facebook", undefined)
    check("r7: CONTROL: the same page with no ad tag → the page's agent", elsewhere?.agent_id === HOUSE && !elsewhere?.metadata?.paid_source, elsewhere?.agent_id)
    // The reviewer's 3a / 3b and the copied link: not a click on the ad → the page's rules, and a person is told why.
    const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)
    const dated = (over: Record<string, unknown>) => ({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, over)] })
    for (const [name, over, q, why] of [
      ["3a past end_date", { end_date: iso(-30) }, tag, /after the ad ended/],
      ["3b not yet started", { start_date: iso(30) }, tag, /before the ad started/],
      ["no click id (a copied link)", {}, `?ad_campaign_id=${U(101)}&utm_source=facebook`, /no ad click id/],
      ["a ChatGPT parameter on a Meta ad", {}, `?ad_campaign_id=${U(101)}&utm_source=chatgpt&utm_medium=paid_ai`, /no ad click id/],
    ] as const) {
      const s = db(dated(over))
      const r = await web(s, q, undefined)
      check(`r7 P1: ${name} → the page's agent, exception names why`, r?.agent_id === HOUSE && !r?.metadata?.paid_source && rows(s, "self_heal_events").some((x) => why.test(x.detail?.reason ?? "")), { a: r?.agent_id, e: rows(s, "self_heal_events") })
    }
    const inside = await web(db(dated({ start_date: iso(-5), end_date: iso(5) })), tag, undefined)
    check("r7 P1: CONTROL: a click id inside the ad's dates → the agent who paid", inside?.agent_id === PAYER, inside?.agent_id)
    const gpt = await web(db(dated({ platform: "chatgpt" })), `?ad_campaign_id=${U(101)}&utm_source=chatgpt&utm_medium=paid_ai`, undefined)
    check("r7 P1: CONTROL: ChatGPT has no click id; its own destination parameter counts", gpt?.agent_id === PAYER, gpt?.agent_id)
    const houseAd = `?ad_campaign_id=${U(103)}`
    const onAgentPage = await captureContact({ brokerageId: A, source: "website", first_name: "Bo", last_name: "Web", email: "bo@example.test", tcpa_consent: false, ownerAgentId: COVER, ...fields(houseAd) } as never, { client: db() as never })
    const bo = rows(G.__LVL.svc, "contacts").find((x) => x.id === onAgentPage.contactId)
    check("r6: brokerage-paid tag on an agent's page → the brokerage's rules, not that agent", bo?.agent_id === HOUSE, bo?.agent_id)
    const plain = await captureContact({ brokerageId: A, source: "website", first_name: "Cy", last_name: "Web", email: "cyw@example.test", tcpa_consent: false, ownerAgentId: COVER } as never, { client: db() as never })
    check("r6: CONTROL: no tag → the page's agent, as before", rows(G.__LVL.svc, "contacts").find((x) => x.id === plain.contactId)?.agent_id === COVER)
    for (const [name, q, over] of [["another tenant's campaign", `?ad_campaign_id=${U(106)}`, {}], ["a paused agent-paid campaign", tag, { ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused" })] }]] as const) {
      const s = db(over as never)
      await captureContact({ brokerageId: A, source: "website", first_name: "Di", last_name: "Web", email: "di@example.test", tcpa_consent: false, ...fields(q) } as never, { client: s as never })
      check(`r6: a tag naming ${name} raises an exception naming why`, rows(s, "self_heal_events").some((x) => x.detail?.flow === "paid_payer_unhonored" && /ad/.test(x.detail?.reason ?? "")), rows(s, "self_heal_events"))
    }
    for (const [name, over, door] of [
      ["a paused campaign", { ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused" })] }, { kind: "site" }],
    ] as const) {
      const r = await web(db(over as never, {}, "solo_agent"), tag, door)
      check(`ad tag ignored on ${name}: no payer, no paid stamp`, r?.agent_id === HOUSE && !r?.metadata?.paid_source && !r?.campaign_attribution_id, r)
    }
    const mc = await web(db(), `?campaign_id=${U(201)}&utm_source=newsletter&utm_medium=email`, { kind: "site" })
    check("an email link with only a marketing campaign id is not paid", mc?.agent_id === HOUSE && !mc?.metadata?.paid_source, mc)
    check("the second spelling is gone: ?vipc is not a tag", Object.keys(captureAttributionFields(`?vipc=${U(101)}`, { kind: "site" })).length === 0)
    const { paidSourceFromPageUrl, loadPaidCampaign } = await import("../lib/lead-assignment/paid-source-owner")
    const ref = paidSourceFromPageUrl(`https://app.example.test/listing/oak?ad_campaign_id=${U(101)}`)
    const lp = db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { targeting_config: { listing_id: U(701) } })], listing_landing_pages: [{ id: "lp", brokerage_id: A, listing_id: U(701), slug: "oak", status: "published" }] })
    // RULE MOVED BY THE OWNER ("Route to who paid"): the slug no longer has to be a door of the ad; the tag alone names the campaign.
    check("r7: CONTROL: /listing/<slug> with no tag names no campaign", paidSourceFromPageUrl("https://app.example.test/listing/oak") === null)
    check("a tagged page URL resolves to its campaign", (await loadPaidCampaign(lp, A, ref)).campaign?.adCampaignId === U(101), ref)
    check("the listing inquiry door, its form and the widget door carry the tag", /captureAttributionFields\(/.test(src("app/actions/listing-landing.ts")) && /pageQuery: window\.location\.search/.test(src("app/listings/[listingId]/public-info-form.tsx")) && /paidSourceFromPageUrl\(source_page_url\)/.test(src("app/api/widget/intake/route.ts")) && /paidSource: attribution\?\.adCampaignId/.test(src("lib/kernel/lead-magnets.ts")))

    process.env.FACEBOOK_APP_ID ||= "app"; process.env.FACEBOOK_APP_SECRET ||= "secret"; process.env.SECRETS_ENCRYPTION_KEY ||= "0".repeat(64)
    const oauth = src("app/api/integrations/oauth/[provider]/route.ts")
    check("the OAuth callback exchanges for the long-lived token BEFORE storing or listing Pages", oauth.indexOf("exchangeMetaLongLivedToken(tokens.access_token)") > 0 && oauth.indexOf("exchangeMetaLongLivedToken(tokens.access_token)") < oauth.indexOf("connectMetaLeadPages(tokens.access_token"))
    check("…and asks for the lead-form permissions", /leads_retrieval/.test(oauth) && /pages_manage_metadata/.test(oauth))
    const { connectMetaLeadPages } = await import("../lib/ads/ad-lead-intake")
    const { decryptSecret, isEncryptionConfigured } = await import("../lib/security/secret-crypto")
    G.__LVL.pages = [{ data: [{ id: PAGE, name: "Alpha", access_token: "page-derived-tok" }], paging: { next: "n", cursors: { after: "a" } } }, { data: [{ id: "pg-bad", name: "Beta", access_token: "tok-2" }] }]
    G.__LVL.posts.length = 0
    const { subscribeMetaLeadPages } = await import("../lib/ads/ad-lead-intake") as any
    const cp: any = await connectMetaLeadPages("long-user-tok", A, db() as never)
    check("C: nothing is subscribed before the save", G.__LVL.posts.length === 0, G.__LVL.posts)
    cp.problem = [cp.problem, subscribeMetaLeadPages ? await subscribeMetaLeadPages(cp.pages ?? []) : null].filter(Boolean).join("; ")
    const stored = cp.config[`page_token_${PAGE}`]
    check("the Page token is kept, encrypted", isEncryptionConfigured() && !!stored && stored !== "page-derived-tok" && decryptSecret(stored) === "page-derived-tok", { configured: isEncryptionConfigured(), stored: !!stored })
    check("every Page (both result pages) is subscribed to leadgen; a refusal is named", G.__LVL.posts.length === 2 && !!cp.config["page_pg-bad"] && /Beta is not subscribed/.test(cp.problem ?? ""), { p: G.__LVL.posts, cp: cp.problem })
  }

  console.log("\n§5 — the review's cases")
  {
    // FIXTURE MOVED (integrator 2026-12-30): a pause is dated by its own ledger row, never ad_campaigns.updated_at.
    const paused = () => db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused" })], agent_action_ledger: [{ id: U(962), brokerage_id: A, subject_type: "ad_campaign", subject_id: U(101), action: "marketing.ad_campaign.update_status", status: "executed", detail: { status: "paused" }, idempotency_key: "p5", created_at: new Date(Date.now() - 3 * 86_400_000).toISOString() }] }, {}, "solo_agent")
    const late = await metaLead(paused(), 1, "pia")
    check("Meta: submitted more than 24h after the pause → not paid, and said", late.contact?.agent_id === HOUSE && !late.contact?.metadata?.paid_source, late.contact)
    G.__LVL.createdTime = new Date(Date.now() - 2.5 * 86_400_000).toISOString()
    const inTime = await metaLead(paused(), 1, "quin")
    check("POSITIVE CONTROL: within 24h of the pause → still paid", inTime.contact?.agent_id === PAYER, inTime.contact)
    G.__LVL.createdTime = undefined
    G.__LVL.isOrganic = true
    const org = await metaLead(db(), 1, "rae")
    check("Meta: an organic submission is not paid", org.contact?.agent_id === HOUSE && !org.contact?.metadata?.paid_source, org.contact)
    G.__LVL.isOrganic = undefined
    const covered = db({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01", { covering_agent_id: COVER, coverage_until: "2099-01-01" }), agent(COVER, COVER_U, "2026-05-01")] }, {}, "solo_agent")
    const cov = await metaLead(covered, 1, "sol")
    const why = rows(covered, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment.reason ?? ""
    check("a covered paying agent: the cover takes it and is named", cov.contact?.agent_id === COVER && why.includes(COVER), { c: cov.contact, why })
    const held = db({ agent_book_transfers: [{ id: "bt", brokerage_id: A, from_agent_id: PAYER, to_agent_id: COVER, status: "active", created_at: "2026-06-01" }] }, {}, "solo_agent")
    const orig = (held as any).from.bind(held)
    let agentReads = 0
    ;(held as any).from = (t: string) => t === "agents" && ++agentReads === 2 ? refusedTable("cover refused") : orig(t)
    const hr = await metaLead(held, 1, "tia")
    check("a refused cover read HOLDS (retryable), nobody routed on a guess", hr.r.stage === "capture_failed" && rows(held, "contacts").length === 0, { r: hr.r, c: rows(held, "contacts") })
    const flaky = db()
    const real = (flaky as any).from.bind(flaky)
    ;(flaky as any).from = (t: string) => { const b = real(t); if (t === "contacts") b.insert = () => refusedTable("contacts insert refused").select(); return b }
    const f1 = await metaLead(flaky, 3, "rk")
    check("a save that fails is retryable, never a terminal rejection", f1.r.stage === "capture_failed", f1.r)
    // The live column defaults attempts to 1; the in-memory database has no column defaults.
    const healed = db({ agent_action_ledger: rows(flaky, "agent_action_ledger").map((x) => ({ ...x, attempts: x.attempts ?? 1 })) })
    const again = await metaLead(healed, 3, "rk")
    check("…and the retry then lands the person", again.r.stage === "ingested", again.r)
  }

  console.log("\n§7 — the idle paid-lead loop (owner 2026-12-30), a pass of the speed-to-lead sweep; 15 working minutes")
  {
    const { runPaidLeadWatch } = await import("../lib/lead-assignment/paid-lead-watch")
    const T0 = Date.parse("2026-06-10T15:00:00Z") // 11:00 in the brokerage's zone
    const at = (min: number, base = T0) => new Date(base + min * 60_000)
    const BROKER_U = U(40), STAFF_U = U(41), SECOND = U(16), SECOND_U = U(26)
    const users = [{ id: BROKER_U, brokerage_id: A, user_type: "broker" }, { id: TEAMMATE_U, brokerage_id: A, user_type: "team_lead" }, { id: STAFF_U, brokerage_id: null, user_type: "admin", platform_role: "support" }]
    /** A paid contact as the real intake leaves it, then pinned to T0. */
    const paid = async (no: number, over: Record<string, any[]> = {}, opts: Record<string, unknown> = {}, plan = "brokerage") => {
      const svc = db({ users: [...users], messages: [], global_settings: [{ id: "gs", brokerage_id: A, timezone: "America/New_York" }], ai_isa_settings: [], ...over }, { stampCreatedAt: true, ...opts }, plan)
      const { contact } = await metaLead(svc, no, "pat")
      contact.created_at = at(0).toISOString(); contact.deleted_at = null
      for (const t of ["notifications", "agent_action_ledger", "lifecycle_events"]) rows(svc, t).length = 0
      return { svc, c: contact as any, run: (min: number) => runPaidLeadWatch(svc as never, A, { now: at(min) }) }
    }
    const told = (svc: MemClient, u: string) => rows(svc, "notifications").filter((n) => n.user_id === u).length
    const stages = (svc: MemClient) => rows(svc, "agent_action_ledger").filter((x) => String(x.action).startsWith("lead_routing.")).map((x) => x.action.split(".").pop())
    const twoHouse = { agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(SECOND, SECOND_U, "2026-06-01")] }

    // THE JOURNEY: brokerage-paid → routed → idle → re-routed → idle → broker → claimed by a person → closed.
    const j = await paid(3, twoHouse)
    const first = j.c.agent_id
    await j.run(10)
    check("inside the window nothing moves", j.c.agent_id === first && rows(j.svc, "notifications").length === 0)
    // RULING MOVED (integrator 2026-12-30): the holder is asked first and has one more window; a move is one window later.
    await j.run(16)
    check("first miss: the holder is ASKED, nothing moves", j.c.agent_id === first && stages(j.svc).join() === "ask" && rows(j.svc, "notifications").some((n) => n.type === "paid_lead_watch_ask"), stages(j.svc))
    const r1 = await j.run(32)
    const second = j.c.agent_id
    check("no response and no activity in the grace window → re-routed to another agent, both told, ledgered", r1.rerouted === 1 && !!second && second !== first && stages(j.svc).join() === "ask,reroute", { r1, first, second, s: stages(j.svc) })
    const n1 = rows(j.svc, "notifications").length
    await j.run(32)
    check("a duplicate tick does nothing again", j.c.agent_id === second && rows(j.svc, "notifications").length === n1 && stages(j.svc).length === 2)
    const r2 = await j.run(48)
    check("second miss → the BROKER (brokerage-paid), not another re-route", r2.escalated === 1 && r2.rerouted === 0 && j.c.agent_id === second && told(j.svc, BROKER_U) === 1, { r2, n: rows(j.svc, "notifications") })
    await j.run(80)
    check("…once", told(j.svc, BROKER_U) === 1)
    rows(j.svc, "agent_action_ledger").push({ id: U(900), brokerage_id: A, subject_type: "contact", subject_id: j.c.id, actor_type: "user", action: "crm.activity.log", idempotency_key: "human", created_at: at(81).toISOString() })
    const r3 = await j.run(82)
    check("a person's touch closes the loop", r3.closed === 1 && j.c.metadata.paid_watch.closed === "touched", j.c.metadata)
    const r4 = await j.run(120)
    check("…and it stays closed", r4.scanned === 0, r4)

    const tm = await paid(2, { agents: [agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM }), agent(SECOND, SECOND_U, "2026-06-01", { team_id: TEAM }), agent(HOUSE, HOUSE_U, "2026-01-01")] })
    const tf = tm.c.agent_id
    await tm.run(16); await tm.run(32)
    check("team-paid: re-routed INSIDE the team only", tm.c.agent_id !== tf && [TEAMMATE, SECOND].includes(tm.c.agent_id), { tf, to: tm.c.agent_id })
    await tm.run(48)
    check("…second miss → the TEAM LEAD, not the broker", told(tm.svc, TEAMMATE_U) >= 1 && told(tm.svc, BROKER_U) === 0 && stages(tm.svc).includes("escalate"), rows(tm.svc, "notifications"))
    const lone = await paid(2)
    await lone.run(16); await lone.run(32)
    check("nobody else in the paying team → the team lead, never an outsider", lone.c.agent_id === TEAMMATE && stages(lone.svc).join() === "ask,escalate", { a: lone.c.agent_id, s: stages(lone.svc) })

    const ag = await paid(1, {}, {}, "solo_agent")
    const r5 = await ag.run(16)
    check("agent-paid: REMINDED, never re-routed", ag.c.agent_id === PAYER && r5.reminded === 1 && r5.rerouted === 0 && told(ag.svc, PAYER_U) === 1, { r5, a: ag.c.agent_id })
    await ag.run(32)
    await ag.run(48)
    check("…two reminders, then closed; still theirs", ag.c.agent_id === PAYER && told(ag.svc, PAYER_U) === 2 && ag.c.metadata.paid_watch.closed === "reminded", ag.c.metadata)

    const rep = await paid(3, twoHouse)
    const rh = rep.c.agent_id
    rows(rep.svc, "messages").push({ id: "m1", brokerage_id: A, contact_id: rep.c.id, direction: "inbound", sender_type: "contact", created_at: at(5).toISOString() })
    await rep.run(16)
    check("they replied → not re-routed; holder and broker told once; closed", rep.c.agent_id === rh && told(rep.svc, BROKER_U) === 1 && rep.c.metadata.paid_watch.closed === "replied", { m: rep.c.metadata, n: rows(rep.svc, "notifications") })
    const out7 = await paid(3, twoHouse)
    out7.c.dnc_status = true
    await out7.run(16)
    check("opted out → closed, nobody moved, nobody belled", out7.c.metadata.paid_watch.closed === "opted_out" && rows(out7.svc, "notifications").length === 0 && !stages(out7.svc).includes("reroute"), out7.c.metadata)

    const NIGHT = Date.parse("2026-06-11T02:00:00Z") // 22:00 in the brokerage's zone
    const nt = await paid(3, twoHouse)
    nt.c.created_at = new Date(NIGHT).toISOString()
    const nf = nt.c.agent_id
    await runPaidLeadWatch(nt.svc as never, A, { now: at(60, NIGHT) })
    await runPaidLeadWatch(nt.svc as never, A, { now: at(605, NIGHT) }) // 08:05 — five working minutes
    check("outside working hours it waits", nt.c.agent_id === nf && rows(nt.svc, "notifications").length === 0)
    await runPaidLeadWatch(nt.svc as never, A, { now: at(616, NIGHT) })
    await runPaidLeadWatch(nt.svc as never, A, { now: at(632, NIGHT) })
    check("POSITIVE CONTROL: 16 working minutes into the morning it is asked, then moves", nt.c.agent_id !== nf, stages(nt.svc))

    const EVE = Date.parse("2026-06-11T00:40:00Z") // 20:40: twenty working minutes are left, the tick comes at 21:30
    const ev = await paid(3, twoHouse)
    ev.c.created_at = new Date(EVE).toISOString()
    const ef = ev.c.agent_id
    await runPaidLeadWatch(ev.svc as never, A, { now: at(50, EVE) })
    check("due, but it is after hours → it waits for the morning", ev.c.agent_id === ef && rows(ev.svc, "notifications").length === 0, ev.c.metadata)

    const off = await paid(3, twoHouse)
    rows(off.svc, "ai_isa_settings").push({ id: "isa", owner_type: "brokerage", brokerage_id: A, is_active: false })
    const { readAiIsaSwitch } = await import("../lib/ai-isa/resolve-isa-settings")
    const sw = await readAiIsaSwitch({ brokerageId: A }, off.svc as never)
    const of = off.c.agent_id
    await off.run(16)
    check("AI off: observed and told, nothing moved", !sw.on && off.c.agent_id === of && told(off.svc, BROKER_U) === 1, { sw, n: rows(off.svc, "notifications") })

    const bad = await paid(3, twoHouse)
    const bf = bad.c.agent_id
    ;(bad.svc as any).from = ((orig) => (t: string) => t === "messages" ? { select: () => { const q: any = { eq: () => q, in: () => q, gte: () => q, limit: async () => ({ data: null, error: { message: "messages refused" } }) }; return q } } : orig(t))((bad.svc as any).from.bind(bad.svc))
    const r6 = await bad.run(16)
    await bad.run(18)
    const unchecked = rows(bad.svc, "notifications").filter((n) => n.type === "paid_lead_watch_unchecked")
    check("an unreadable read escalates 'could not check' once, moves nobody", r6.unchecked === 1 && bad.c.agent_id === bf && unchecked.length >= 1 && unchecked.filter((n) => n.user_id === BROKER_U).length === 1, { r6, unchecked })
    const nr = await paid(3, twoHouse)
    const nrf = nr.c.agent_id
    ;(nr.svc as any).from = ((orig) => (t: string) => t === "agents" ? { select: () => { const q: any = { eq: () => q, in: () => q, maybeSingle: async () => ({ data: null, error: { message: "roster refused" } }), then: (f: any) => f({ data: null, error: { message: "roster refused" } }) }; return q } } : orig(t))((nr.svc as any).from.bind(nr.svc))
    const r7 = await nr.run(16)
    check("roster unreadable → could not check, nobody moved", r7.unchecked === 1 && r7.rerouted === 0 && nr.c.agent_id === nrf && rows(nr.svc, "notifications").some((n) => n.type === "paid_lead_watch_unchecked"), r7)

    // PARKED (nobody could take them): escalated on a time bound until owned, then watched as the holder's.
    const pk = await paid(3, twoHouse)
    pk.c.agent_id = null
    await pk.run(16)
    await pk.run(32)
    check("parked: escalated at each bound", told(pk.svc, BROKER_U) === 2 && pk.c.metadata.paid_watch.parked, pk.c.metadata)
    await pk.run(48)
    check("…then to platform staff only after a working day", told(pk.svc, STAFF_U) === 0)
    await runPaidLeadWatch(pk.svc as never, A, { now: at(24 * 60 + 50) })
    check("…the next day: broker again and platform staff", told(pk.svc, BROKER_U) === 3 && told(pk.svc, STAFF_U) === 1, rows(pk.svc, "notifications").map((n) => n.user_id))
    pk.c.agent_id = HOUSE
    await runPaidLeadWatch(pk.svc as never, A, { now: at(24 * 60 + 60) })
    check("claimed → ledgered and the clock restarts for the holder", stages(pk.svc).includes("claimed") && pk.c.metadata.paid_watch.stage === 0 && !pk.c.metadata.paid_watch.closed, pk.c.metadata)
    const exp = await paid(3, twoHouse)
    await runPaidLeadWatch(exp.svc as never, A, { now: at(7 * 24 * 60 + 1) })
    check("seven days: expired, the supervisor told, closed", exp.c.metadata.paid_watch.closed === "expired" && told(exp.svc, BROKER_U) === 1, exp.c.metadata)

    // THROUGH THE SWEEP: the same 2-minute tick runs the watch and gives a parked paid person the first touch with no agent.
    const sweep = await paid(3, twoHouse)
    sweep.c.agent_id = null; sweep.c.first_touched_at = null; sweep.c.last_contacted_at = null; sweep.c.tcpa_consent = false
    const engaged: any[] = []
    const { runSpeedToLead } = await import("../lib/ai-isa/speed-to-lead")
    const sr = await runSpeedToLead(A, { now: at(16) }, { supabase: sweep.svc as never, contactEngagement: async (p: any) => { engaged.push(p); return { success: true, channel: "email" } } } as never)
    check("the sweep first-touches a PARKED paid person as the brokerage and runs the watch", engaged.some((p) => p.contactId === sweep.c.id && p.brokerageId === A) && sr.paidWatch?.escalated === 1, { engaged, sr })
  }

  console.log("\n§8 — r4: the independent review's cases")
  const excs = (svc: MemClient) => rows(svc, "self_heal_events").filter((x) => x.outcome === "escalated")
  {
    // A. PAYER RESOLUTION — RULE MOVED BY THE OWNER ("Route to who paid"), OI-W160-12
    const inBrk = await metaLead(db(), 1, "uma")
    check("A/W12: an agent-paid lead in a BROKERAGE reaches that agent, no exception", inBrk.contact?.agent_id === PAYER && excs(G.__LVL.svc).length === 0, { c: inBrk.contact?.agent_id, e: excs(G.__LVL.svc) })
    const brkPaid = await metaLead(db(), 3, "umb")
    check("A/W12: CONTROL: a brokerage-paid lead still uses brokerage routing", brkPaid.contact?.agent_id === HOUSE && excs(G.__LVL.svc).length === 0, brkPaid.contact)
    for (const [name, over, camp] of [
      ["an ad the agent did not create", {}, { created_by: HOUSE_U }],
      ["an account that is not the agent's own", {}, { targeting_config: { external_campaign_id: "meta-1", payer: { owner_type: "agent", owner_id: PAYER_U, credential_id: "pc-1" } } }],
      ["an automatic campaign", {}, { targeting_config: { external_campaign_id: "meta-1", auto_kind: "boost", payer: { owner_type: "agent", owner_id: PAYER_U, credential_id: `pc-${PAYER_U}` } } }],
    ] as const) {
      const svc = db({ ...(over as object), ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, camp as never)] })
      const r = await metaLead(svc, 1, "vic")
      check(`A/W12: ${name} → refused as payer, exception`, r.contact?.agent_id === HOUSE && excs(svc).some((x) => x.detail?.flow === "paid_payer_unhonored"), { c: r.contact?.agent_id, e: excs(svc) })
      await metaLead(svc, 1, "vid")
      check(`A/W12: …one open exception per campaign (${name})`, excs(svc).length === 1, excs(svc).length)
    }
    for (const [name, payer] of [["'Agent'", { owner_type: "Agent", owner_id: PAYER_U }], ["'Team'", { owner_type: "Team", owner_id: TEAM }], ["no owner_id", { owner_type: "agent" }]] as const) {
      const svc = db({ ad_campaigns: [campaign(1, payer as never)] })
      const r = await metaLead(svc, 1, "wes")
      const why = rows(svc, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment.reason ?? ""
      check(`A: malformed payer (${name}) → exception, said, never silently the brokerage`, excs(svc).length === 1 && /cannot be read/.test(why), { why, c: r.contact?.agent_id })
      check(`A/W12: …(${name}) not re-labelled: no payer stamped, marked unreadable`, !r.contact?.metadata?.paid_source && r.contact?.metadata?.paid_payer_unreadable === true, r.contact?.metadata)
    }
    for (const [name, no, over] of [["inactive agent", 4, {}], ["another tenant's agent account", 1, { agents: [agent(HOUSE, HOUSE_U, "2026-01-01")] }], ["another tenant's team", 2, { teams: [{ id: TEAM, brokerage_id: B, team_lead_id: null, deleted_at: null }] }]] as const) {
      const svc = db(over as never)
      const r = await metaLead(svc, no, "xan")
      const why = rows(svc, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment.reason ?? ""
      check(`A: ${name} → exception; the record names the actual assignee`, excs(svc).length === 1 && why.includes(`assigned: agent ${r.contact?.agent_id}`) && !/→ brokerage lead desk/.test(why), { why })
    }
    const offBoard = db({}, {}, "team")
    const ob = await metaLead(offBoard, 1, "yan")
    check("A/W12: a team tenant's agent payer off the routing team (contact path) still gets their lead", ob.contact?.agent_id === PAYER && excs(offBoard).length === 0, { a: ob.contact?.agent_id, e: excs(offBoard) })
    const own = await metaLead(db({}, {}, "solo_agent"), 1, "zed")
    check("A: POSITIVE CONTROL: a solo tenant's agent payer is honoured, no exception", own.contact?.agent_id === PAYER && excs(G.__LVL.svc).length === 0, own.contact)
  }
  {
    // B. THE RECOMMENDER NEVER REPLACES A PAID PICK
    G.__LVL.consume = TEAMMATE
    const t = await lead(2, roster(agent(SECOND, SECOND_U, "2026-06-01", { team_id: TEAM })))
    const s = await lead(1, { agents: [agent(HOUSE, HOUSE_U, "2026-01-01", { team_id: TEAM }), agent(PAYER, PAYER_U, "2026-02-01", { team_id: TEAM }), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM })] }, {}, "team")
    check("B: consume mode: the team payer's pick stands", !!t.to && t.out.method !== "ai_recommendation" && /payer's pick stands/.test(t.out.reason), t.out)
    check("B: consume mode: the agent payer keeps the lead", s.to === PAYER, s.out)
    const unpaid = await lead(null)
    check("B: POSITIVE CONTROL: an unpaid lead is still consumed", unpaid.to === TEAMMATE && unpaid.out.method === "ai_recommendation", unpaid.out)
    G.__LVL.consume = null
  }

  {
    // C. ONE PAGE, TWO TENANTS
    const cred = (id: string, b: string, acct: string) => ({ id, platform: "facebook", account_id: acct, config: { [`page_${PAGE}`]: "1" }, owner_type: "brokerage", brokerage_id: b, access_token: "tok" })
    for (const [name, list] of [["A first", [cred("pa", A, "1"), cred("pb", B, "2")]], ["B first", [cred("pb", B, "2"), cred("pa", A, "1")]]] as const) {
      const svc = db({ platform_credentials: list as never })
      const r = await metaLead(svc, 3, "amy")
      check(`C: two tenants map one Page (${name}) → parked, nobody gets it, an exception each`, !r.r.ok && rows(svc, "contacts").length === 0 && excs(svc).filter((x) => x.detail?.flow === "paid_page_collision").length === 2, { r: r.r, e: excs(svc).length })
    }
    const one = await metaLead(db({ platform_credentials: [cred("pa", A, "1"), cred("pa2", A, "3")] }), 3, "bea")
    check("C: POSITIVE CONTROL: two connections of ONE tenant still land", one.r.stage === "ingested", one.r)
    const { connectMetaLeadPages } = await import("../lib/ads/ad-lead-intake") as any
    G.__LVL.pages = [{ data: [{ id: PAGE, name: "Alpha", access_token: "page-tok" }] }]
    G.__LVL.posts.length = 0
    const held: any = await connectMetaLeadPages("tok", A, db({ platform_credentials: [cred("pb", B, "2")] }) as never)
    check("C: connecting a Page another tenant holds is refused and said", !held.config[`page_${PAGE}`] && (held.pages ?? [null]).length === 0 && /another account/.test(held.problem ?? "") && G.__LVL.posts.length === 0, held)
    const route = src("app/api/integrations/oauth/[provider]/route.ts")
    check("C: the callback subscribes only after the credential is saved", route.indexOf("subscribeMetaLeadPages(leadPages)") > route.indexOf("Failed to store credentials") && route.indexOf("Failed to store credentials") > 0)
  }

  {
    // D. SOMEBODY WORKING THE CONTACT KEEPS IT
    const { runPaidLeadWatch } = await import("../lib/lead-assignment/paid-lead-watch")
    const T0 = Date.parse("2026-06-10T15:00:00Z")
    const at = (m: number) => new Date(T0 + m * 60_000)
    const SECOND = U(16), BROKER_U = U(40)
    const idle = async () => {
      const svc = db({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(SECOND, U(26), "2026-06-01")], users: [{ id: BROKER_U, brokerage_id: A, user_type: "broker" }], messages: [], global_settings: [{ id: "gs", brokerage_id: A, timezone: "America/New_York" }], ai_isa_settings: [] }, { stampCreatedAt: true })
      const { contact } = await metaLead(svc, 3, "dee")
      const c = contact as any; c.created_at = at(0).toISOString(); c.deleted_at = null
      for (const t of ["notifications", "agent_action_ledger", "lifecycle_events", "activities"]) rows(svc, t).length = 0
      return { svc, c, run: (m: number) => runPaidLeadWatch(svc as never, A, { now: at(m) }) }
    }
    for (const [name, table, row] of [
      ["a CRM-logged call (names no agent)", "activities", { activity_type: "call_outbound", description: "outbound call - answered (4m 0s)", agent_id: null, agent_user_id: null }],
      ["a contact note", "contact_notes", { body: "spoke to them" }],
      ["a showing", "showings", { agent_id: HOUSE }],
    ] as const) {
      const w = await idle()
      const holder = w.c.agent_id
      rows(w.svc, table).push({ id: U(950), brokerage_id: A, contact_id: w.c.id, created_at: at(5).toISOString(), ...row })
      await w.run(16); await w.run(32); await w.run(48)
      check(`D: ${name} → never moved`, w.c.agent_id === holder && w.c.metadata.paid_watch?.closed === "touched", w.c.metadata)
    }
    const sys = await idle()
    const sh = sys.c.agent_id
    rows(sys.svc, "activities").push({ id: U(951), brokerage_id: A, contact_id: sys.c.id, activity_type: "widget_intake", agent_id: sh, created_at: at(5).toISOString() })
    await sys.run(16); await sys.run(32)
    check("D: POSITIVE CONTROL: the client's own intake row is not agent activity", sys.c.agent_id !== sh, sys.c.metadata)

    const tap = await idle()
    const th = tap.c.agent_id
    await tap.run(16)
    const { confirmPaidLeadWorking } = await import("../app/actions/notifications") as any
    G.__LVL.user = U(26)
    const stranger = confirmPaidLeadWorking ? await confirmPaidLeadWorking(tap.c.id) : null
    G.__LVL.user = HOUSE_U
    const mine = confirmPaidLeadWorking ? await confirmPaidLeadWorking(tap.c.id) : null
    check("D: the one tap is the holder's only", stranger?.success === false && mine?.success === true, { stranger, mine })
    const tapRow = rows(tap.svc, "agent_action_ledger").find((x) => x.action === "lead_routing.paid_watch.working")
    if (tapRow) tapRow.created_at = at(20).toISOString()
    await tap.run(32)
    check("D: after \"I'm working it\" the grace window ends with no move", tap.c.agent_id === th && tap.c.metadata.paid_watch?.closed === "touched", tap.c.metadata)
    check("D: the bell offers the tap on the ask", /paid_lead_watch_ask/.test(src("app/components/notifications/notification-bell.tsx")) && /confirmPaidLeadWorking\(notification\.entity_id\)/.test(src("app/components/notifications/notification-bell.tsx")))
  }

  {
    // E. THE NEWEST ARE ALWAYS WATCHED
    const { runPaidLeadWatch } = await import("../lib/lead-assignment/paid-lead-watch")
    const T0 = Date.parse("2026-06-10T15:00:00Z")
    const at = (m: number) => new Date(T0 + m * 60_000)
    const row = (id: string, created: number, meta: Record<string, unknown> = {}) => ({ id, brokerage_id: A, agent_id: HOUSE, first_name: "Pat", created_at: at(created).toISOString(), deleted_at: null, metadata: { ad_campaign_id: U(103), ...meta } })
    const world = (contacts: any[]) => db({ contacts, users: [{ id: U(40), brokerage_id: A, user_type: "broker" }], messages: [], global_settings: [{ id: "gs", brokerage_id: A, timezone: "America/New_York" }], ai_isa_settings: [] }, { stampCreatedAt: true })
    const crowd = world([...Array.from({ length: 200 }, (_, i) => row(U(1000 + i), -2000 + i, { paid_watch: { stage: 0, since: at(0).toISOString(), closed: "touched" } })), row(U(601), 0)])
    const c1 = await runPaidLeadWatch(crowd as never, A, { now: at(16) })
    check("E: 200 closed rows do not crowd out the newest", c1.scanned === 1 && !!rows(crowd, "contacts").find((x) => x.id === U(601)).metadata.paid_watch, c1)
    const many = world(Array.from({ length: 450 }, (_, i) => row(U(2000 + i), -500 + i)))
    const c2 = await runPaidLeadWatch(many as never, A, { now: at(16) })
    check("E: 450 open people are all looked at (paged)", c2.scanned === 450, c2.scanned)
    const broke = world([row(U(602), 0)])
    const orig = (broke as any).from.bind(broke)
    ;(broke as any).from = (t: string) => t === "contacts" ? refusedTable("contacts refused") : orig(t)
    await runPaidLeadWatch(broke as never, A, { now: at(16) })
    await runPaidLeadWatch(broke as never, A, { now: at(18) })
    const led = rows(broke, "agent_action_ledger").filter((x) => x.action === "lead_routing.paid_watch.unchecked")
    check("E: a refused read writes one 'could not check' ledger row and one exception", led.length === 1 && excs(broke).filter((x) => x.detail?.flow === "paid_watch_unchecked").length === 1, { led: led.length, e: excs(broke) })
  }

  {
    // P2
    const { runPaidLeadWatch } = await import("../lib/lead-assignment/paid-lead-watch")
    const T0 = Date.parse("2026-06-10T15:00:00Z")
    const at = (m: number) => new Date(T0 + m * 60_000)
    const SECOND = U(16)
    const world = async (second: string | null, extra: Record<string, any[]> = {}) => {
      const svc = db({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(SECOND, second as string, "2026-06-01")], users: [{ id: U(40), brokerage_id: A, user_type: "broker" }], messages: [], global_settings: [{ id: "gs", brokerage_id: A, timezone: "America/New_York" }], ai_isa_settings: [], ...extra }, { stampCreatedAt: true })
      const { contact } = await metaLead(svc, 3, "pip")
      const c = contact as any; c.created_at = at(0).toISOString(); c.deleted_at = null
      for (const t of ["notifications", "agent_action_ledger", "lifecycle_events", "activities"]) rows(svc, t).length = 0
      return { svc, c, run: async (m: number) => { await runPaidLeadWatch(svc as never, A, { now: at(m) }); for (const x of rows(svc, "agent_action_ledger")) x.attempts = x.attempts ?? 1 } }
    }
    const b = await world(null)
    const holders: string[] = []
    for (const m of [16, 32, 34, 36, 38, 40]) { await b.run(m); holders.push(b.c.agent_id) }
    check("P2: a re-route whose bell fails moves once and never bounces", holders.slice(1).every((h) => h === SECOND) && holders[0] === HOUSE && excs(b.svc).some((x) => x.detail?.flow === "paid_needs_person"), { holders })
    const off = await world(U(26), { ai_isa_settings: [{ id: "isa", owner_type: "brokerage", brokerage_id: A, is_active: false }] })
    await off.run(16)
    check("P2: AI off → nobody moved, the lead desk has a 'needs a person' item", off.c.agent_id === HOUSE && excs(off.svc).some((x) => x.detail?.flow === "paid_needs_person") && rows(off.svc, "notifications").some((n) => /needs a person/.test(n.title)), { e: excs(off.svc), n: rows(off.svc, "notifications") })

    // the pause clock: an unrelated edit after the pause re-stamps updated_at, and changes nothing
    const DAY = 86_400_000
    const paused = (led: any[], mgr: any[] = []) => db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused", updated_at: new Date().toISOString() })], agent_action_ledger: led, ad_manager_actions: mgr }, {}, "solo_agent")
    const byHand = (ageDays: number) => [{ id: U(960), brokerage_id: A, subject_type: "ad_campaign", subject_id: U(101), action: "marketing.ad_campaign.update_status", status: "executed", detail: { status: "paused" }, idempotency_key: "p", created_at: new Date(Date.now() - ageDays * DAY).toISOString() }]
    const old = await metaLead(paused(byHand(3)), 1, "qed")
    check("P2: paused 3 days ago (edited just now) → not paid", old.contact?.agent_id === HOUSE && !old.contact?.metadata?.paid_source, old.contact)
    const oldMgr = await metaLead(paused([], [{ id: U(961), brokerage_id: A, action_type: "pause_ad_campaign", status: "succeeded", action_input: { campaign_id: U(101) }, executed_at: new Date(Date.now() - 3 * DAY).toISOString() }]), 1, "rex")
    check("P2: …the Ads Manager's own pause row dates it too", oldMgr.contact?.agent_id === HOUSE && !oldMgr.contact?.metadata?.paid_source, oldMgr.contact)
    const fresh = await metaLead(paused(byHand(0.5)), 1, "sue")
    check("P2: POSITIVE CONTROL: paused 12 hours ago → still paid", fresh.contact?.agent_id === PAYER, fresh.contact)

    const oauth = src("app/api/integrations/oauth/[provider]/route.ts")
    check("P2: the callback requires the signed-in user to be the one the state was issued to, before the exchange", /signedIn\.user\.id !== stateData\.userId/.test(oauth) && oauth.indexOf("signedIn.user.id !== stateData.userId") < oauth.indexOf("grant_type: \"authorization_code\""))

    // the widget with nobody eligible
    const empty = db({ agents: [], users: [{ id: U(40), brokerage_id: A, user_type: "broker" }], chat_sessions: [{ id: U(970), brokerage_id: A, agent_id: null, status: "active", widget_session_token: "tok-w" }] })
    const { POST } = await import("../app/api/widget/intake/route")
    const res = await POST(new Request("https://app.example.test/api/widget/intake", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session_token: "tok-w", first_name: "Wid", last_name: "Get", email: "wid@example.test", tcpa_consent: true }) }) as never)
    const body = await res.json()
    const parked = rows(empty, "contacts")[0]
    check("P2: widget, nobody eligible → parked on the lead desk, a friendly answer, no id in an error", res.status === 200 && body.success === true && !!parked && parked.agent_id === null && rows(empty, "notifications").some((n) => n.type === "paid_contact_lead_desk" && n.user_id === U(40)) && !body.error, { status: res.status, body })
  }

  {
    // §9 — rounds 2–3 items, re-checked from the recovered checklist
    const { connectMetaLeadPages } = await import("../lib/ads/ad-lead-intake") as any
    G.__LVL.pages = [{ data: [{ id: PAGE, name: "Alpha", access_token: "page-tok" }] }]
    G.__LVL.permissions = ["pages_show_list", "pages_read_engagement"]
    const short: any = await connectMetaLeadPages("tok", A, db() as never)
    check("§9.3: a missing lead permission is named as needs reconnect", /needs reconnect: permission not granted \(leads_retrieval, pages_manage_metadata\)/.test(short.problem ?? ""), short.problem)
    G.__LVL.permissions = undefined
    check("§9.3: POSITIVE CONTROL: all granted → no problem", (await connectMetaLeadPages("tok", A, db({ platform_credentials: [] }) as never) as any).problem === null)
    check("§9.3: …and the ads screen says it", /metaLeadProblem[\s\S]*need a reconnect/.test(src("app/dashboard/campaigns/ads/page.tsx")))
    check("§9.2: the home-value page carries the tag", /pageQuery: window\.location\.search/.test(src("app/components/home-value/AddressSearchForm.tsx")) && /captureAttributionFields\(String\(formData\.pageQuery/.test(src("app/actions/home-value.ts")))
    check("§9.2: the chat widget sends the page that carries the tag", /source_page_url: \[window\.location\.href, document\.referrer\]/.test(src("app/widget/chat/widget-chat-client.tsx")))
    check("§9.7: no row cap hides a second tenant's claim on a Page", !/\.limit\(20\)/.test(src("lib/ads/ad-lead-intake.ts")))
    const crowdCred = [...Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, platform: "facebook", account_id: `${i}`, config: { [`page_${PAGE}`]: "1" }, brokerage_id: A, access_token: "tok" })), { id: "cb", platform: "facebook", account_id: "b", config: { [`page_${PAGE}`]: "1" }, brokerage_id: B, access_token: "tok" }]
    const crowded = await metaLead(db({ platform_credentials: crowdCred }), 3, "cal")
    check("§9.7: …the 26th row is still seen", crowded.r.stage === "ambiguous_page", crowded.r)
  }

  {
    // W12 — the watch and the brokerage totals
    const { resolvePaidReroute } = await import("../lib/lead-assignment/contact-assignment") as any
    const back = await resolvePaidReroute({ brokerageId: A, client: db() as never, payer: { owner_type: "agent", owner_id: PAYER_U, credential_id: `pc-${PAYER_U}` }, adCampaignId: U(101), excludeAgentIds: [HOUSE], source: "ad_lead_form:meta" })
    check("W12: a re-route of an agent-paid person goes back to who paid, never the rotation", back.agentId === PAYER, back)
    check("W12: the ROI totals use the one payer filter", /adSpendCounts\(a\.targeting_config, planTier, payerIds\)/.test(src("lib/intelligence/roi-ledger.ts")))
  }

  {
    // §10 — r5: one payer filter; the brokerage's figures leave agent and team money out; a payer's figures are the payer's.
    const at = new Date()
    const excs = (svc: MemClient) => rows(svc, "self_heal_events").filter((x) => x.outcome === "escalated")
    const BROKER_U = U(40), OTHER_U = U(41), LEAD_U = TEAMMATE_U
    const reading = (n: number, spend: number, leads: number) => ({ id: U(900 + n), brokerage_id: A, ad_campaign_id: U(100 + n), spend, leads, conversions: 0, impressions: 100, clicks: 10, captured_at: new Date(at.getTime() - 3600_000).toISOString(), cost_per_lead: leads ? spend / leads : null })
    const users = [{ id: BROKER_U, brokerage_id: A, user_type: "broker" }, { id: PAYER_U, brokerage_id: A, user_type: "agent" }, { id: OTHER_U, brokerage_id: A, user_type: "agent" }, { id: LEAD_U, brokerage_id: A, user_type: "team_lead" }]
    // Campaign 1 the agent paid ($70, 7 leads), 2 the team ($50, 5), 3 the brokerage ($20, 2).
    const world = (over: Record<string, any[]> = {}) => db({ users, ad_performance: [reading(1, 70, 7), reading(2, 50, 5), reading(3, 20, 2)], facebook_custom_audiences: [], social_post_baselines_28d: [], ...over })

    const { loadBrokerageTwinFacts } = await import("../lib/kernel/brokerage-twin")
    const twin: any = await loadBrokerageTwinFacts(world() as never, A, { at })
    const slice = twin.slices?.ads_manager?.reading
    check("§10 P1: the twin's ads_manager spend and leads are the brokerage's alone (CONTROL: its $20 is counted)", slice?.measures?.spendCents30d === 2000 && slice?.measures?.leads30d === 2, slice?.measures ?? { keys: Object.keys(twin), slices: twin.slices, blind: twin.blindSpots })

    const filter = await import("../lib/lead-assignment/paid-source-owner") as any
    // Absent at base: no filter existed, so every reading counted.
    const brokerageAdReadings = filter.brokerageAdReadings ?? (async (_d: unknown, _b: string, r: unknown[]) => ({ rows: r, leftOut: 0 })), adSpendCounts = filter.adSpendCounts ?? (() => true)
    const kept = await brokerageAdReadings(world() as never, A, [reading(1, 70, 7), reading(2, 50, 5), reading(3, 20, 2)])
    check("§10 P1: …the shared filter keeps only the brokerage-paid reading", kept.rows.length === 1 && kept.leftOut === 2 && kept.rows[0].spend === 20, kept)
    check("§10 P1: …a solo or team tenant keeps its own; an unreadable payer is never the brokerage's", adSpendCounts({ payer: { owner_type: "team", owner_id: TEAM } }, "team") === true && adSpendCounts({ payer: "x" }, "brokerage") === false)
    const unread = await brokerageAdReadings(db({ ad_performance: [] }, { refuse: { ad_campaigns: "permission denied" } }) as never, A, [reading(1, 70, 7)]).then(() => "counted", (e: Error) => e.message)
    check("§10 P1: who paid unreadable → no figure, never a blind total", /could not be read/.test(unread), unread)
    check("§10 P1: broker objectives sum through the same filter", /brokerageAdReadings\(svc as never, brokerageId, ads\)[\s\S]*split\(brokerageAds/.test(src("lib/kernel/broker-objectives.ts")))

    const { loadAdsWorkspace } = await import("../lib/kernel/ads")
    world() // the service client the workspace reads (the unreadable case above left a refusing one)
    const see = async (userId: string) => { const r: any = await loadAdsWorkspace({ ctx: { brokerageId: A, userId, agentId: userId }, now: at }); if (!r.success) throw new Error(r.error); return r.workspace }
    const payer = await see(PAYER_U), other = await see(OTHER_U), broker = await see(BROKER_U), lead = await see(LEAD_U)
    check("§10 P2: the agent sees their own cost per lead", payer.paidBy?.own?.spend === 70 && payer.paidBy?.own?.leads === 7 && payer.paidBy?.own?.cpl === 10, payer.paidBy)
    // stricter assertion (integrator ruling under CLAUDE.md §5, 2026-12-30): ad spend is shown to whoever paid it; another seat gets no reading and no brokerage total.
    check("§10 P2: …another agent gets neither that figure nor the reading", other.paidBy?.own === null && !other.performance.some((p: any) => p.ad_campaign_id === U(101)) && !other.campaigns.some((c: any) => c.id === U(101)), other.paidBy)
    // stricter assertion (integrator ruling under CLAUDE.md §5, 2026-12-30): the team's $50 is the lead's own payment; no agent-paid reading, no brokerage total.
    check("§10 P2: …the team lead sees the team's spend only", lead.paidBy?.own?.spend === 50 && lead.performanceSummary.totalSpend === 50 && !lead.performance.some((p: any) => p.ad_campaign_id === U(101) || p.spend === 20), [lead.paidBy, lead.performance])
    check("§10 P2: …the broker keeps sight of each campaign, outside the totals", broker.performance.length === 3 && broker.performanceSummary.totalSpend === 20 && broker.paidBy?.own === null, broker.performanceSummary)
    // stricter assertion (integrator ruling under CLAUDE.md §5, 2026-12-30): was "every seat's headline is the brokerage's $20".
    check("§10 P2: CONTROL: the broker's headline is the brokerage's $20; every other seat's is only what it paid", broker.performanceSummary.totalSpend === 20 && payer.performanceSummary.totalSpend === 70 && other.performanceSummary.totalSpend === 0 && lead.performanceSummary.totalSpend === 50, [broker, payer, other, lead].map((w: any) => w.performanceSummary.totalSpend))
    const moneyIn = (w: any) => [w.performanceSummary.totalSpend, w.paidBy?.own?.spend, ...w.performance.map((p: any) => p.spend)]
    check("§10 P2: ruling: an agent's workspace never contains the $20 brokerage total (CONTROL: the broker's does)", [payer, other].every((w: any) => !moneyIn(w).includes(20)) && moneyIn(broker).includes(20), [payer, other, broker].map(moneyIn))
    // The ruling's one addition: a brokerage-paid ad on the agent's OWN listing shows results only.
    const onListing = { ...CAMPAIGNS()[2], daily_budget: 15, targeting_config: { ...CAMPAIGNS()[2].targeting_config, listing_id: U(702) } }
    const listingWorld = () => world({ ad_campaigns: [CAMPAIGNS()[0], onListing], listings: [{ id: U(702), brokerage_id: A, agent_id: U(703) }], agents: [{ id: U(703), brokerage_id: A, user_id: OTHER_U }] })
    listingWorld()
    const mineListing = await see(OTHER_U), notMine = await see(PAYER_U), books = await see(BROKER_U)
    const row3 = mineListing.performance.find((p: any) => p.ad_campaign_id === U(103)), camp3 = mineListing.campaigns.find((c: any) => c.id === U(103))
    check("§10 ruling: the listing agent sees a brokerage-paid ad on their listing with results only", row3?.impressions === 100 && row3?.clicks === 10 && row3?.leads === 2 && row3?.spend === undefined && row3?.cost_per_lead === undefined && camp3?.daily_budget === null && camp3?.lifetime_budget === null && camp3?.amount_withheld === "Paid by the brokerage" && !moneyIn(mineListing).includes(20), { row3, camp3 })
    check("§10 ruling: CONTROL: another agent does not see that ad; the broker sees its $20 and budget", !notMine.campaigns.some((c: any) => c.id === U(103)) && books.performance.some((p: any) => p.spend === 20) && books.campaigns.find((c: any) => c.id === U(103))?.daily_budget === 15, [notMine.campaigns.map((c: any) => c.id), books.performanceSummary])

    const { loadRoiOutcomeLedger } = await import("../lib/intelligence/roi-ledger")
    const day = at.toISOString().slice(0, 10), since = new Date(at.getTime() - 30 * 86_400_000).toISOString().slice(0, 10)
    const mk = (n: number) => ({ id: U(200 + n), brokerage_id: A, campaign_name: `c${n}`, campaign_type: "ads", status: "active", budget_spent: 0, created_at: at.toISOString(), start_date: since, agent_user_id: null, team_id: null })
    const roi: any = await loadRoiOutcomeLedger(world({ marketing_campaigns: [mk(1), mk(3)] }) as never, { userId: BROKER_U, brokerageId: A }, { sinceDay: since, untilDay: day })
    const row = (n: number) => roi.ledger?.campaigns?.find((c: any) => c.campaignId === U(200 + n))
    check("§10 P2: an agent-paid-only campaign says who paid, not 'no spend source'", /paid by an agent; that amount is excluded from brokerage totals/.test(row(1)?.cost?.note ?? "") && !/no spend source/.test(row(1)?.cost?.note ?? ""), roi.ok ? row(1)?.cost : roi.error)
    check("§10 P2: CONTROL: the brokerage-paid campaign still carries its $20", row(3)?.cost?.cents === 2000, row(3)?.cost)

    // r6: the other spend reads go through the same filter.
    const cal = await import("../lib/campaigns/roi-calculator")
    const mkt = [1, 3].map((n) => ({ ...mk(n), campaign_type: "ad" }))
    const calc = world({ marketing_campaigns: mkt, campaign_roi: [], channel_performance: [] })
    const agentOnly: any = await cal.recalculateCampaignROI(U(201), A, true)
    const paidByHouse: any = await cal.recalculateCampaignROI(U(203), A, true)
    check("r6: roi-calculator campaign: the agent's $70 is not the brokerage's spend (CONTROL: $20 counts)", agentOnly.roi?.derived_channel_spend === 0 && paidByHouse.roi?.derived_channel_spend === 20, [agentOnly.roi?.derived_channel_spend ?? agentOnly.error, paidByHouse.roi?.derived_channel_spend ?? paidByHouse.error])
    const channels: any = await cal.recalculateChannelPerformance(A, since, new Date(at.getTime() + 86_400_000).toISOString().slice(0, 10), true, world({ marketing_campaigns: mkt, channel_performance: [] }) as never)
    const adRow = channels.channels?.find((c: any) => c.channel_type === "ad")
    check("r6: roi-calculator channel rollup: ad spend is the brokerage's $20", adRow?.spend === 20, adRow ?? channels.error)
    const { MANAGER_FACT_LOADERS } = await import("../lib/managers/deliberation")
    const running = [1, 2, 3].map((n) => ({ ...CAMPAIGNS()[n - 1], campaign_name: `ad-${n}` }))
    const argued: any = await MANAGER_FACT_LOADERS.ads_manager!(world({ ad_campaigns: running }) as never, { brokerageId: A, now: at } as never)
    check("r6: deliberation argues the brokerage's ad alone", argued.facts.length === 1 && /ad-3.*\$20/.test(argued.facts[0]), argued.facts)

    // r7: team-plan privacy, autonomous money, proposals, cross-referral.
    const teamWorld = (over: Record<string, any[]> = {}) => db({ users, ad_performance: [reading(1, 70, 7), reading(3, 20, 2)], facebook_custom_audiences: [], social_post_baselines_28d: [], agents: [agent(PAYER, PAYER_U, "2026-02-01", { team_id: TEAM }), agent(HOUSE, OTHER_U, "2026-01-01")], ...over }, {}, "team")
    teamWorld()
    const peer = await see(OTHER_U), tl = await see(LEAD_U), mine = await see(PAYER_U)
    const sees = (w: any) => w.performance.some((p: any) => p.ad_campaign_id === U(101))
    // stricter assertion (integrator ruling under CLAUDE.md §5, 2026-12-30): a teammate's headline carries no brokerage total.
    check("r7 P1: team plan: a teammate does not see an agent's own ad spend", !sees(peer) && peer.performanceSummary.totalSpend === 0 && !peer.performance.some((p: any) => p.spend !== undefined) && adSpendCounts({ payer: { owner_type: "agent", owner_id: PAYER_U } }, "team") === false, [peer.paidBy, peer.performance])
    // stricter assertion (integrator ruling under CLAUDE.md §5, 2026-12-30): the lead did not pay the agent's ad, so sees no spend of it; the lead of a team tenant sees the tenant's own $20.
    check("r7 P1: CONTROL: the payer sees their own spend; the team's lead does not; the team's ad still counts for the team", sees(mine) && mine.paidBy?.own?.spend === 70 && !tl.performance.some((p: any) => p.spend === 70) && tl.performanceSummary.totalSpend === 20 && adSpendCounts({ payer: { owner_type: "team", owner_id: TEAM } }, "team") === true, [mine.paidBy, tl.paidBy, tl.performance])

    const am = await import("../lib/ads/ad-manager")
    const loopMod = await import("../lib/ads/ad-outcome-loop")
    const live = (ns: number[]) => ns.map((n) => ({ ...(n === 1 ? campaign(1, { owner_type: "agent", owner_id: PAYER_U }) : campaign(n, { owner_type: "brokerage", owner_id: A })), campaign_name: `ad-${n}`, daily_budget: 20 }))
    const money = (ns: number[], readings: any[]) => db({ users, ad_campaigns: live(ns), ad_performance: readings, ad_manager_actions: [], manager_signals: [] })
    const addressed = (s: MemClient) => rows(s, "ad_manager_actions").filter((a) => a.action_input?.release_user_id === PAYER_U)
    const s1 = money([3, 1], [])
    const moved: any = await am.executeAutonomousBudgetShift(s1 as never, { brokerageId: A, fromCampaignId: U(103), toCampaignId: U(101), dailyShiftUsd: 5, policyRef: "p", reason: "r" })
    check("r7 P1: no autonomous shift into an agent-paid campaign; the payer gets a proposal", !moved.ok && /only they can move/.test(moved.error) && rows(s1, "ad_campaigns").every((c) => c.daily_budget === 20) && addressed(s1).length === 1 && addressed(s1)[0].status === "proposed", { moved, a: rows(s1, "ad_manager_actions") })
    const s2 = money([3, 4], [])
    const houseShift: any = await am.executeAutonomousBudgetShift(s2 as never, { brokerageId: A, fromCampaignId: U(103), toCampaignId: U(104), dailyShiftUsd: 5, policyRef: "p", reason: "r" })
    check("r7 P1: CONTROL: between brokerage campaigns the shift is not held", !/only they can move/.test(houseShift.error ?? "") && rows(s2, "ad_manager_actions").some((a) => a.status !== "proposed"), { houseShift, a: rows(s2, "ad_manager_actions") })
    const s3 = money([1, 3], [reading(1, 60, 30), reading(3, 200, 1)])
    await loopMod.runAdOutcomeLoop(s3 as never, at)
    check("r7 P1: the outcome loop sends no brokerage rebalance over an agent's money, only the payer's proposal", rows(s3, "manager_signals").length === 0 && addressed(s3).length === 1, { s: rows(s3, "manager_signals"), a: rows(s3, "ad_manager_actions") })
    const s4 = money([4, 3], [reading(4, 60, 30), reading(3, 200, 1)])
    await loopMod.runAdOutcomeLoop(s4 as never, at)
    check("r7 P1: CONTROL: two brokerage campaigns still rebalance", rows(s4, "manager_signals").length + rows(s4, "ad_manager_actions").length > 0, rows(s4, "manager_signals"))
    const s5 = money([1, 3], [reading(1, 60, 30), reading(3, 60, 30)])
    await am.proposeAdOptimizations(A, s5 as never, at)
    const scale = (n: number) => rows(s5, "ad_manager_actions").find((a) => a.action_type === "scale_ad_creative" && a.action_input.campaign_id === U(100 + n))
    check("r7 P2: an agent-paid scale proposal is addressed to the payer (CONTROL: the brokerage's is not)", scale(1)?.action_input.release_user_id === PAYER_U && !!scale(3) && !scale(3).action_input.release_user_id, rows(s5, "ad_manager_actions"))

    const bell = (s: MemClient) => rows(s, "notifications").filter((n) => n.type === "ad_payer_proposal")
    check("r8: the payer is told of the held shift, by campaign and change (CONTROL: a brokerage shift tells nobody)", bell(s1).length === 1 && bell(s1)[0].user_id === PAYER_U && /ad-1/.test(bell(s1)[0].title) && /daily budget \$25/.test(bell(s1)[0].body) && bell(s2).length === 0, { a: bell(s1), b: bell(s2) })
    check("r8: …and of a scale proposal on their ad (CONTROL: one bell, none for the brokerage's ad)", bell(s5).length === 1 && bell(s5)[0].user_id === PAYER_U && /ad-1/.test(bell(s5)[0].title) && /daily budget \$/.test(bell(s5)[0].body), bell(s5))

    // r9: the approval door. A payer-paid budget change is the payer's alone; a broker may only pause.
    const { approveAgentAction } = await import("../app/actions/command-center")
    const BROKER = U(40)
    const queued = (type: string, n: number, over: Record<string, unknown> = {}) => ({ id: U(950), brokerage_id: A, action_type: type, action_input: { campaign_id: U(100 + n), new_daily_budget: 25 }, status: "proposed", ...over })
    const door = async (seat: string, action: Record<string, unknown>, ns = [1, 3], opts: Record<string, unknown> = {}) => {
      const s = db({ users, ad_campaigns: live(ns), ad_manager_actions: [action], lifecycle_events: [], platform_credentials: OWN_ACCOUNTS().map((c) => ({ ...c, is_active: true })) }, opts) // FIXTURE MOVED (wave 160 integration): a pause is read back from the payer's own connected account
      ;(s as any).auth = { getUser: async () => ({ data: { user: { id: seat } } }) }
      const r: any = await approveAgentAction({ queue: "ads", actionId: U(950) })
      return { r, daily: (n: number) => rows(s, "ad_campaigns").find((c) => c.id === U(100 + n))?.daily_budget, status: rows(s, "ad_campaigns").map((c) => c.status), a: rows(s, "ad_manager_actions")[0] }
    }
    const paidOk = await door(PAYER_U, queued("shift_ad_budget", 1))
    check("r9: the payer approves their own ad's budget → written", paidOk.r.ok === true && paidOk.daily(1) === 25 && paidOk.a.approved_by === PAYER_U, { r: paidOk.r, d: paidOk.daily(1) })
    const brokerNo = await door(BROKER, queued("scale_ad_creative", 1))
    check("r9: a broker approves → refused with the reason, budget unchanged, proposal still waits", brokerNo.r.ok === false && /only the agent who pays/.test(brokerNo.r.error) && brokerNo.daily(1) === 20 && brokerNo.a.status === "proposed", { r: brokerNo.r, d: brokerNo.daily(1) })
    // FIXTURE MOVED (wave 160 integration, ADS provider readback): the platform takes the pause and reads it back PAUSED.
    G.__LVL.providerState = "PAUSED"
    const pause = await door(BROKER, queued("pause_ad_campaign", 1))
    G.__LVL.providerState = null
    check("r9: a broker may pause an agent-paid ad", pause.r.ok === true && pause.status[0] === "paused", pause.r)
    const blind = await door(PAYER_U, queued("shift_ad_budget", 1), [3])
    check("r9: an unreadable payer → refused", blind.r.ok === false && /could not be read/.test(blind.r.error) && blind.a.status === "proposed", blind.r)
    const houseOk = await door(BROKER, queued("shift_ad_budget", 3))
    check("r9: CONTROL: a brokerage-paid proposal is still approved by a finance admin", houseOk.r.ok === true && houseOk.daily(3) === 25, { r: houseOk.r, d: houseOk.daily(3) })
    const direct = money([1, 3], [])
    rows(direct, "ad_manager_actions").push(queued("shift_ad_budget", 1))
    const sneak = await am.executeAdManagerAction(U(950), BROKER, A) // FIXTURE MOVED: the executor is told the tenant
    check("r9: …and the executor itself refuses a broker, called without the door", sneak.status === "skipped" && rows(direct, "ad_campaigns").every((c) => c.daily_budget === 20), sneak)

    // r10: the payer can reach the proposal from the bell and close it.
    const { rejectAgentAction } = await import("../app/actions/command-center")
    const { adProposalsWaitingFor } = await import("../lib/kernel/approval-authority")
    const mineRow = () => queued("shift_ad_budget", 1, { action_input: { campaign_id: U(101), new_daily_budget: 25, release_user_id: PAYER_U, campaign_name: "ad-1" } })
    const bellSrc = src("app/components/notifications/notification-bell.tsx"), adsPage = src("app/dashboard/campaigns/ads/page.tsx")
    check("r10: the bell's ad_campaign href is the ads page, which exists, has no seat redirect and shows the panel", /case "ad_campaign": return `\/dashboard\/campaigns\/ads\?campaign=/.test(bellSrc) && bell(s1)[0].entity_type === "ad_campaign" && !/redirect\([^)]*\)[^\n]*user_type|user_type[^\n]*redirect\(/.test(adsPage) && /adProposalsWaitingFor\(createServiceClient\(\), profile\.brokerage_id, user\.id\)[\s\S]*<PayerProposals \{\.\.\.waiting\}/.test(adsPage))
    const seen = money([1, 3], [])
    rows(seen, "ad_manager_actions").push(mineRow())
    const waiting = await adProposalsWaitingFor(seen as never, A, PAYER_U), others = await adProposalsWaitingFor(seen as never, A, OTHER_U)
    check("r10: the agent payer's page lists it (CONTROL: another agent's lists nothing)", waiting.rows.length === 1 && waiting.rows[0].campaignName === "ad-1" && others.rows.length === 0, { waiting, others })
    const no = async (seat: string, ns = [1, 3]) => {
      const s = db({ users, ad_campaigns: live(ns), ad_manager_actions: [mineRow()] })
      ;(s as any).auth = { getUser: async () => ({ data: { user: { id: seat } } }) }
      const r: any = await rejectAgentAction({ queue: "ads", actionId: U(950) })
      return { r, a: rows(s, "ad_manager_actions")[0], daily: rows(s, "ad_campaigns").find((c) => c.id === U(101))?.daily_budget }
    }
    const rejected = await no(PAYER_U)
    check("r10: the payer rejects → closed, budget unchanged", rejected.r.ok === true && rejected.a.status === "skipped" && rejected.a.approved_by === PAYER_U && rejected.daily === 20, rejected)
    for (const [who, seat] of [["another agent", OTHER_U], ["a broker", BROKER]] as const) {
      const r = await no(seat), y = await door(seat, mineRow())
      check(`r10: ${who} can neither reject nor approve it`, r.r.ok === false && r.a.status === "proposed" && y.r.ok === false && y.daily(1) === 20 && y.a.status === "proposed", { r: r.r, y: y.r })
    }

    // r11: a payer without the ads feature still sees their waiting change. The real page, called as the agent.
    ;(G as any).React = await import("react")
    const AdsPage = (await import("../app/dashboard/campaigns/ads/page")).default as () => Promise<any>
    const { PayerProposals } = await import("../app/dashboard/campaigns/ads/payer-proposals")
    const walk = (el: any, out: any[] = []): any[] => { if (Array.isArray(el)) el.forEach((e) => walk(e, out)); else if (el && typeof el === "object" && el.type) { out.push(el); walk(el.props?.children, out) } return out }
    const open = async (seat: string) => {
      const s = money([1, 3], [])
      rows(s, "ad_manager_actions").push(mineRow())
      ;(s as any).auth = { getUser: async () => ({ data: { user: { id: seat } } }) }
      G.__LVL.noAds = true
      const els = walk(await AdsPage())
      G.__LVL.noAds = false
      return { panel: els.find((e) => e.type === PayerProposals)?.props.rows as any[] | undefined, gated: els.some((e) => e.type?.name === "AdsWorkspaceUnavailable") }
    }
    const paying = await open(PAYER_U), idle = await open(OTHER_U)
    check("r11: an agent without the ads feature still sees their own waiting change, above the gate", paying.panel?.length === 1 && paying.panel[0].id === U(950) && paying.gated, paying)
    check("r11: CONTROL: an agent with nothing waiting still sees only 'unavailable'", idle.panel?.length === 0 && idle.gated && /if \(!rows\.length\) return null/.test(src("app/dashboard/campaigns/ads/payer-proposals.tsx")), idle)
    const act = await door(PAYER_U, mineRow())
    check("r11: …and can act on it (the approval door asks no ads feature)", act.r.ok === true && act.daily(1) === 25, act.r)

    const { runReferralSweeps } = await import("../lib/managers/cross-referral")
    const referral = async (houseLeads: number) => {
      const s = db({ ad_campaigns: live([1, 3]), ad_performance: [reading(1, 70, 7), reading(3, 20, houseLeads)], ai_isa_qualifications: [], manager_signals: [] })
      await runReferralSweeps(s as never)
      return rows(s, "manager_signals").map((x) => String(x.message)).filter((x) => /Paid campaigns spent/.test(x))
    }
    const small = await referral(2), big = await referral(6)
    check("r7 P2: the brokerage's cost per lead leaves agent money out (CONTROL: its own 6 leads at $20 argue)", small.length === 0 && big.length === 1 && /\$20 for 6 reported leads/.test(big[0]), { small, big })
    check("r7 P2: the workspace uses the one filter", !/owner_type !== "brokerage"/.test(src("lib/kernel/ads.ts")))

    // Pause with no record of when.
    const { resolvePaidSourceOwner } = await import("../lib/lead-assignment/paid-source-owner")
    const ref = { via: "meta" as const, externalCampaignId: "meta-1", createdTime: at.toISOString(), isOrganic: false }
    const paused = db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused" })] })
    await resolvePaidSourceOwner(paused as never, A, ref)
    check("§10 P2: an unrecorded pause on an agent-paid ad raises an exception naming why", excs(paused).some((x) => x.detail?.flow === "paid_pause_unrecorded" && /paused is not recorded/.test(x.detail?.reason ?? "")), excs(paused))
    const house = db({ ad_campaigns: [campaign(3, { owner_type: "brokerage", owner_id: A }, { status: "paused" })] })
    await resolvePaidSourceOwner(house as never, A, { ...ref, externalCampaignId: "meta-3" })
    check("§10 P2: CONTROL: brokerage-paid → nothing to raise", excs(house).length === 0, excs(house))
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed${fail === 0 ? " ✅ WAVE160_LV_LEADS_PASS" : ""}`)
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
