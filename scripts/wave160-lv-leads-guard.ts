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
  "@/lib/providers/meta/client": "export async function graphGet(t, path, params){ globalThis.__LVL.graph.push({ path, params }); const L = globalThis.__LVL; if (path[0] === 'me') return { ok: true, status: 200, error: null, data: L.pages[params.after ? 1 : 0] }; if (L.graphError) return { ok: false, status: 400, error: L.graphError, data: null }; return { ok: true, status: 200, error: null, data: { field_data: globalThis.__LVL.fields, ad_id: 'ad-9', adset_id: 'set-9', campaign_id: globalThis.__LVL.campaign, created_time: L.createdTime ?? new Date().toISOString(), is_organic: L.isOrganic ?? false } } }; export async function graphPost(token, path, body){ globalThis.__LVL.posts.push({ token, path, body }); return path[0] === 'pg-bad' ? { ok: false, status: 403, error: '(#200) Requires pages_manage_metadata', data: null } : { ok: true, status: 200, error: null, data: { success: true } } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const body = STUB[spec]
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
  id: U(100 + n), brokerage_id: A, platform: "facebook", status: "live", marketing_campaign_id: U(200 + n), lifetime_budget: 30,
  targeting_config: { external_campaign_id: `meta-${n}`, ...(payer ? { payer: { ...payer, credential_id: "pc-x" } } : {}) }, ...extra,
})
const CAMPAIGNS = () => [
  campaign(1, { owner_type: "agent", owner_id: PAYER_U }),
  campaign(2, { owner_type: "team", owner_id: TEAM }),
  campaign(3, { owner_type: "brokerage", owner_id: A }),
  campaign(4, { owner_type: "agent", owner_id: GONE_U }),
  campaign(5, { owner_type: "agent", owner_id: AI_U }),
  campaign(6, { owner_type: "agent", owner_id: PAYER_U }, { brokerage_id: B }),
]
function db(over: Record<string, any[]> = {}, opts: Record<string, unknown> = {}, plan = "brokerage"): MemClient {
  const svc = memSupabase({
    brokerages: [{ id: A, name: "Alpha Realty", plan_tier: plan, default_assignment_method: "round_robin" }],
    // HOUSE is older than everybody, so the brokerage's own rules start with it.
    agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01"), agent(GONE, GONE_U, "2026-03-01", { is_active: false }), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM }), agent(COVER, COVER_U, "2026-05-01")],
    teams: [{ id: TEAM, brokerage_id: A, team_lead_id: TEAMMATE_U, deleted_at: null, created_at: "2026-01-01" }],
    ad_campaigns: CAMPAIGNS(),
    platform_credentials: [{ id: "pc-1", platform: "facebook", account_id: "999111", config: { [`page_${PAGE}`]: "1" }, owner_type: "brokerage", brokerage_id: A, access_token: "tok-plain" }],
    contacts: [], leads: [], contact_consent_events: [], contact_suppression_list: [], platform_suppression_list: [], compliance_events: [], activities: [],
    sequence_enrollments: [], lead_enrichment_queue: [], manager_signals: [], agent_action_ledger: [], lifecycle_events: [], person_identities: [],
    person_identity_evidence: [], lead_score_history: [], assignment_rules: [], notifications: [], transactions: [], agent_book_transfers: [],
    assignment_log: [], ad_lead_form_legal_content: [], brokerage_settings: [], raw_scraped_leads: [], ...over,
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
  const journey = async (label: string, no: number | null, name: string) => {
    const svc = db()
    const { r, contact } = await metaLead(svc, no, name)
    const captured = rows(svc, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment
    table.push(`  | ${label} | ${NAMES[contact?.agent_id] ?? contact?.agent_id ?? r.stage} | ${captured?.method ?? "?"} | team_id=${contact?.team_id ? "payer team" : "none"} | campaign=${contact?.campaign_attribution_id ? "stamped" : "none"} |`)
    return { svc, r, contact, captured }
  }
  const j1 = await journey("agent-paid", 1, "ana")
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
  check("…and the record says why", /paid by agent .*inactive → brokerage lead desk/.test(j4.captured?.reason ?? ""), j4.captured)
  const j5 = await journey("unattributed", null, "ed")
  check("unattributed → the brokerage's rules; nothing stamped", j5.contact?.agent_id === HOUSE && !j5.contact?.campaign_attribution_id && !j5.contact?.metadata?.ad_campaign_id, j5.contact)
  console.log(table.join("\n"))

  console.log("\n§2 — adverse")
  {
    const svc = db()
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
      source_page_url: n === null ? null : `https://app.example.test/?ad_campaign_id=${U(100 + n)}`, ...extra }] }, {}, plan)
    G.__LVL.assigned.length = 0
    const out: any = await autoAssignLead({ leadId: U(500), brokerageId: A, trigger: "ai_isa_qualified" })
    return { out, to: G.__LVL.assigned.at(-1)?.agentId as string | undefined }
  }
  const roster = (...more: any[]) => ({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01"), agent(TEAMMATE, TEAMMATE_U, "2026-04-01", { team_id: TEAM }), ...more] })
  {
    const unq = await lead(1, {}, { lead_stage: "new" })
    check("an UNQUALIFIED paid lead stays with the brokerage", !unq.out.assigned && !unq.to, unq.out)
    const q = await lead(1)
    check("qualified agent-paid lead → the paying agent, reason in routing_reason", q.to === PAYER && /paid-source owner/.test(q.out.reason), q.out)
    const t = await lead(2)
    check("qualified team-paid lead → the team's board", t.to === TEAMMATE && /team paid/.test(t.out.reason), t.out)
    const br = await lead(3)
    check("qualified brokerage-paid lead → the brokerage's rules", br.to === HOUSE && !/paid-source/.test(br.out.reason), br.out)
    const gone = await lead(4)
    check("inactive paying agent → rules, and the skip is said", gone.to === HOUSE && /paid-source owner rule skipped/.test(gone.out.reason), gone.out)
    const book = await lead(1, { agent_book_transfers: [{ id: "bt", brokerage_id: A, from_agent_id: PAYER, to_agent_id: COVER, status: "active", created_at: "2026-06-01" }] })
    check("paying agent's book on an open transfer → the covering agent", book.to === COVER, book.out)
    const off = await lead(1, {}, {}, "team")
    check("team tier: a paying agent off the team's board is passed over", off.to === TEAMMATE && /not on the routing team/.test(off.out.reason), off.out)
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
    const two = db({ ad_campaigns: [campaign(1, { owner_type: "brokerage", owner_id: A }), campaign(9, { owner_type: "agent", owner_id: PAYER_U }, { marketing_campaign_id: U(201), lifetime_budget: 50 })], leads: [{ id: U(500), brokerage_id: A, campaign_attribution_id: U(201) }], vendor_usage_tracking: [] })
    const pooled = await resolveLeadAcquisitionCost(two, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(201) })
    check("untagged: only the brokerage-paid budget is pooled", pooled.campaignCostShare === 30, pooled)
    const fromAgentAd = await resolveLeadAcquisitionCost(two, { leadId: U(500), brokerageId: A, costPerRecord: null, campaignAttributionId: U(201), adCampaignId: U(109) })
    check("a lead from the agent's ad carries none of the brokerage's budget", fromAgentAd.campaignCostShare === null && fromAgentAd.acquisitionCost === null, fromAgentAd)

    const { captureAttributionFields } = await import("../lib/lead-magnets/attribution")
    const { captureContact } = await import("../lib/contact-pipeline/contact-capture")
    const web = async (s: MemClient, q: string, door: any) => {
      const c = await captureContact({ brokerageId: A, source: "website", first_name: "Mo", last_name: "Web", email: "mo@example.test", tcpa_consent: false, ownerAgentId: HOUSE, ...captureAttributionFields(q, door) } as never, { client: s as never })
      return rows(s, "contacts").find((x) => x.id === c.contactId)
    }
    const tag = `?ad_campaign_id=${U(101)}&utm_source=facebook&utm_medium=paid_social`
    const listingAd = () => [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { targeting_config: { listing_id: U(701), payer: { owner_type: "agent", owner_id: PAYER_U } } })]
    const site = await web(db(), tag, { kind: "site" })
    check("POSITIVE CONTROL: a live site ad's tag on the website → payer, attribution + utm", site?.agent_id === PAYER && site?.campaign_attribution_id === U(201) && site?.utm_source === "facebook", site)
    const same = await web(db({ ad_campaigns: listingAd() }), tag, { kind: "listing", id: U(701) })
    check("the ad for THIS listing, on this listing's door → payer", same?.agent_id === PAYER, same)
    for (const [name, over, door] of [
      ["another listing's door (listing agent keeps the lead)", { ad_campaigns: listingAd() }, { kind: "listing", id: U(702) }],
      ["a form the ad does not point at", {}, { kind: "form", id: U(800) }],
      ["a paused campaign", { ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused" })] }, { kind: "site" }],
    ] as const) {
      const r = await web(db(over as never), tag, door)
      check(`ad tag ignored on ${name}: no payer, no paid stamp`, r?.agent_id === HOUSE && !r?.metadata?.paid_source && !r?.campaign_attribution_id, r)
    }
    const mc = await web(db(), `?campaign_id=${U(201)}&utm_source=newsletter&utm_medium=email`, { kind: "site" })
    check("an email link with only a marketing campaign id is not paid", mc?.agent_id === HOUSE && !mc?.metadata?.paid_source, mc)
    check("the second spelling is gone: ?vipc is not a tag", Object.keys(captureAttributionFields(`?vipc=${U(101)}`, { kind: "site" })).length === 0)
    const { paidSourceFromPageUrl, loadPaidCampaign } = await import("../lib/lead-assignment/paid-source-owner")
    const ref = paidSourceFromPageUrl(`https://app.example.test/listing/oak?ad_campaign_id=${U(101)}`)
    const lp = db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { targeting_config: { listing_id: U(701) } })], listing_landing_pages: [{ id: "lp", brokerage_id: A, listing_id: U(701), slug: "oak", status: "published" }] })
    check("/listing/<slug> resolves to that listing's door", ref?.door?.kind === "listing" && (await loadPaidCampaign(lp, A, ref)).campaign?.adCampaignId === U(101), ref)
    check("the listing inquiry door, its form and the widget door carry the tag", /captureAttributionFields\(/.test(src("app/actions/listing-landing.ts")) && /pageQuery: window\.location\.search/.test(src("app/listings/[listingId]/public-info-form.tsx")) && /paidSourceFromPageUrl\(source_page_url\)/.test(src("app/api/widget/intake/route.ts")) && /paidSource: attribution\?\.adCampaignId/.test(src("lib/kernel/lead-magnets.ts")))

    process.env.FACEBOOK_APP_ID ||= "app"; process.env.FACEBOOK_APP_SECRET ||= "secret"; process.env.SECRETS_ENCRYPTION_KEY ||= "0".repeat(64)
    const oauth = src("app/api/integrations/oauth/[provider]/route.ts")
    check("the OAuth callback exchanges for the long-lived token BEFORE storing or listing Pages", oauth.indexOf("exchangeMetaLongLivedToken(tokens.access_token)") > 0 && oauth.indexOf("exchangeMetaLongLivedToken(tokens.access_token)") < oauth.indexOf("connectMetaLeadPages(tokens.access_token)"))
    check("…and asks for the lead-form permissions", /leads_retrieval/.test(oauth) && /pages_manage_metadata/.test(oauth))
    const { connectMetaLeadPages } = await import("../lib/ads/ad-lead-intake")
    const { decryptSecret, isEncryptionConfigured } = await import("../lib/security/secret-crypto")
    G.__LVL.pages = [{ data: [{ id: PAGE, name: "Alpha", access_token: "page-derived-tok" }], paging: { next: "n", cursors: { after: "a" } } }, { data: [{ id: "pg-bad", name: "Beta", access_token: "tok-2" }] }]
    G.__LVL.posts.length = 0
    const cp = await connectMetaLeadPages("long-user-tok")
    const stored = cp.config[`page_token_${PAGE}`]
    check("the Page token is kept, encrypted", isEncryptionConfigured() && !!stored && stored !== "page-derived-tok" && decryptSecret(stored) === "page-derived-tok", { configured: isEncryptionConfigured(), stored: !!stored })
    check("every Page (both result pages) is subscribed to leadgen; a refusal is named", G.__LVL.posts.length === 2 && !!cp.config["page_pg-bad"] && /Beta is not subscribed/.test(cp.problem ?? ""), { p: G.__LVL.posts, cp: cp.problem })
  }

  console.log("\n§5 — the review's cases")
  {
    const paused = () => db({ ad_campaigns: [campaign(1, { owner_type: "agent", owner_id: PAYER_U }, { status: "paused", updated_at: new Date(Date.now() - 3 * 86_400_000).toISOString() })] })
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
    const covered = db({ agents: [agent(HOUSE, HOUSE_U, "2026-01-01"), agent(PAYER, PAYER_U, "2026-02-01", { covering_agent_id: COVER, coverage_until: "2099-01-01" }), agent(COVER, COVER_U, "2026-05-01")] })
    const cov = await metaLead(covered, 1, "sol")
    const why = rows(covered, "lifecycle_events").find((e) => e.metadata?.assignment)?.metadata.assignment.reason ?? ""
    check("a covered paying agent: the cover takes it and is named", cov.contact?.agent_id === COVER && why.includes(COVER), { c: cov.contact, why })
    const held = db({ agent_book_transfers: [{ id: "bt", brokerage_id: A, from_agent_id: PAYER, to_agent_id: COVER, status: "active", created_at: "2026-06-01" }] })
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

  console.log(`\nRESULT: ${pass} passed, ${fail} failed${fail === 0 ? " ✅ WAVE160_LV_LEADS_PASS" : ""}`)
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
