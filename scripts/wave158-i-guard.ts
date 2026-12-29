#!/usr/bin/env tsx
/**
 * scripts/wave158-i-guard.ts — wave 158, lane 158I. LIFETIME TOUCHPOINTS, REVIEW REQUESTS AND PROPERTY ALERTS ARE TYPED CAMPAIGN
 * PURPOSES, WITH NO COUNSEL GATE, DRIVEN.
 *
 * OWNER RULING (2026-12-03, verbatim): "lifetime touchpoints, review requests, property alerts need to be campaign purpose. any of
 * these does not need counsel." Decisions W158-11 / W158-12. Acceptance cases T39, T40, T41, T42.
 *
 *   §A  THE GRAMMAR — lib/providers/dispatch.ts CAMPAIGN_PURPOSES / CAMPAIGN_PURPOSE_RULES (the refinement of ChannelPurpose
 *       `campaign`, not a second list): each purpose → channel purpose campaign, its consent purpose, its ONE manager, counselHold
 *       false; the inference from systemSource; the senders state it; the "(PENDING COUNSEL)" label is gone from these sends.
 *   §B  T39 — the REAL post-close conductor (lib/sphere/followup-moments.ts conductDueFollowUpMomentsAllTenants): a VERIFIED closing
 *       yields a lifetime touch carrying the home's own care guide with its source; an unverified closing sends nothing; a seller gets
 *       no guide for a home they sold; an ungenerated message is never sent canned.
 *   §C  T40 — the REAL review ask (lib/reputation/review-ask.ts askForReviewAtClose): after the eligible closing only, campaign
 *       purpose review_request on email AND text, opt-out honoured, never asked twice.
 *   §D  T41 — the REAL alert engine (lib/property-alerts/alert-engine.ts runAlert, its service client / search / dispatch bound by
 *       registerHooks): only the buyer's own active saved search, only a CONFIRMED current listing; sold / status-unknown homes are
 *       not mailed; another tenant's contact is not reached.
 *   §E  T42 — a reply after the series' last touch: the conductor sends nothing and hands the person to the agent.
 *   §F  158B's person-free topic kinds (local_permit_trend, local_relocation_question) have a route in the ONE topic grammar.
 *   §G  The Content and Channel Command Center shows the purpose and the chain topic → asset → channel → receipt → engagement → next.
 *
 * RED AT BASE: W158I_ROOT=<pre-wave tree> (run with that tree as the working directory so `@/` resolves inside it).
 * SIMULATED: in-memory database (scripts/in-memory-supabase.ts), counted dispatch stubs, no provider, no model, no live send.
 * Dates come from the run; the season-dependent guide is compared with the guide the product computes for the same instant.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W158I_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const load = async <T = any>(f: string, tag = ""): Promise<T | null> => {
  const p = join(ROOT, f)
  if (!existsSync(p)) return null
  try { return (await import(pathToFileURL(p).href + tag)) as T } catch (e) { console.log(`    (could not load ${f}: ${e instanceof Error ? e.message.slice(0, 200) : e})`); return null }
}

const DAY = 86_400_000
const NOW = new Date()
const ymd = (offsetDays: number) => new Date(NOW.getTime() + offsetDays * DAY).toISOString().slice(0, 10)
const iso = (offsetDays: number) => new Date(NOW.getTime() + offsetDays * DAY).toISOString()

// ── the dispatch stub for the alert notifier (registerHooks — no product file edited) ──────────────────────────────────────────
type Sent = { ch: "email" | "sms"; p: Record<string, any> }
const seam = { client: null as unknown, search: null as unknown, sends: [] as Sent[] }
;(globalThis as Record<string, unknown>).__w158i = seam
const STUB: Record<string, string> = {
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__w158i.client",
  "./idx-alert-search": "export const searchIDXForAlert = async () => globalThis.__w158i.search",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ inserted: true })",
  "@/lib/kernel/event-fanout": "export const enrollMatchingSequences = async () => ({ enrolled: 0 })",
  // The SENDS are counted stubs. The purpose rule the notifier consults (lib/providers/campaign-purpose.ts) is NOT stubbed: real.
  "@/lib/providers/dispatch": "export const dispatchEmail = async (p) => { globalThis.__w158i.sends.push({ ch: 'email', p }); return { success: true, messageId: 'e' + globalThis.__w158i.sends.length } }; export const dispatchSms = async (p) => { globalThis.__w158i.sends.push({ ch: 'sms', p }); return { success: true, messageId: 's' + globalThis.__w158i.sends.length } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    const body = STUB[spec]
    if (body !== undefined && /property-alerts\/alert-(engine|notifier)\.ts/.test(parent)) return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
    return next(spec, ctx)
  },
})

async function main() {
  const DISP = await load<any>("lib/providers/dispatch.ts")

  // ═══ §A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A · THE GRAMMAR — three typed campaign purposes in the ONE channel-purpose vocabulary, no counsel hold")
  const RULES = DISP?.CAMPAIGN_PURPOSE_RULES as Record<string, any> | undefined
  const PURPOSES = (DISP?.CAMPAIGN_PURPOSES ?? []) as string[]
  check("W158-11 POSITIVE (red at base): CAMPAIGN_PURPOSES is exactly lifetime_touchpoint, review_request, property_alert",
    JSON.stringify([...PURPOSES].sort()) === JSON.stringify(["lifetime_touchpoint", "property_alert", "review_request"]), PURPOSES)
  check("W158-11: every purpose is a `campaign` channel purpose (promotional consent; a representation agreement never stands in)",
    !!RULES && PURPOSES.length === 3 && PURPOSES.every((p) => RULES[p]?.channelPurpose === "campaign"))
  check("W158-12 NO COUNSEL (red at base): every purpose records counselHold false, and names a trigger, a recipient and terminal outcomes",
    !!RULES && PURPOSES.length === 3 && PURPOSES.every((p) => RULES[p].counselHold === false && String(RULES[p].trigger).length > 20 && String(RULES[p].recipient).length > 5 && (RULES[p].terminalOutcomes ?? []).length >= 2))
  check("W158-16 ONE MANAGER per purpose: lifetime + review → sphere_of_influence, property alert → shopping_agent",
    RULES?.lifetime_touchpoint?.manager === "sphere_of_influence" && RULES?.review_request?.manager === "sphere_of_influence" && RULES?.property_alert?.manager === "shopping_agent")
  check("consent stays: a property alert asks the listing_alerts consent purpose; lifetime + review ask the broad real-estate grant",
    RULES?.property_alert?.consentPurpose === "listing_alerts" && RULES?.lifetime_touchpoint?.consentPurpose === "real_estate_services" && RULES?.review_request?.consentPurpose === "real_estate_services")
  const cpMod = code("lib/providers/campaign-purpose.ts")
  check("ONE definition: the rule lives in the PURE lib/providers/campaign-purpose.ts (no server-only, no runtime import) and dispatch.ts re-exports it — no second rule body",
    /export const CAMPAIGN_PURPOSE_RULES/.test(cpMod) && !/server-only/.test(cpMod) && !/^import (?!type )/m.test(cpMod)
    && !/export const CAMPAIGN_PURPOSE_RULES|function campaignPurposeReplyHold/.test(code("lib/providers/dispatch.ts")) && /export \{[^}]*CAMPAIGN_PURPOSE_RULES[^}]*\} from "\.\/campaign-purpose"/.test(code("lib/providers/dispatch.ts")))
  const cpf = DISP?.campaignPurposeFor
  check("inference: the systemSource the senders already pass names the purpose (review_automation, lifetime_touchpoints, property_alerts)",
    typeof cpf === "function" && cpf({ systemSource: "review_automation" }) === "review_request" && cpf({ systemSource: "lifetime_touchpoints" }) === "lifetime_touchpoint" && cpf({ systemSource: "property_alerts" }) === "property_alert")
  check("inference NEGATIVE CONTROL: a newsletter / an unknown source / a forged purpose names no campaign purpose",
    typeof cpf === "function" && cpf({ systemSource: "newsletter" }) === null && cpf({ systemSource: "x" }) === null && cpf({ campaignPurpose: "anything_goes" }) === null)
  check("a stated campaign purpose makes the EMAIL channel purpose `campaign` (unsubscribe footer); at base the review source inferred `conversation`",
    typeof DISP?.channelPurposeFor === "function" && DISP.channelPurposeFor({ campaignPurpose: "review_request" }) === "campaign" && DISP.channelPurposeFor({ systemSource: "property_alert", campaignPurpose: "property_alert" }) === "campaign")

  // The "(PENDING COUNSEL)" classification label on these sends (a comment, so it is read from RAW source, line by line).
  const COUNSEL_LABEL = /PENDING COUNSEL/
  const SENDERS: Array<[string, RegExp]> = [
    ["lib/sphere/followup-moments.ts", /sendSms\(/],
    ["lib/reputation/review-ask.ts", /dispatchSms\(/],
    ["lib/application/listing-lifecycle.ts", /systemSource: "review_request"/],
    ["lib/property-alerts/alert-notifier.ts", /channelPurpose:/],
    ["app/actions/lifetime-customer-touchpoints.ts", /channelPurpose:/],
  ]
  const labelled = SENDERS.flatMap(([f, line]) => raw(f).split("\n").filter((l) => line.test(l) && COUNSEL_LABEL.test(l)).map(() => f))
  check(`W158-12 NEGATIVE (red at base): no lifetime / review / alert send carries a "(PENDING COUNSEL)" hold label — ${labelled.length} found`, labelled.length === 0 && SENDERS.every(([f]) => raw(f).length > 0), labelled)
  check("POSITIVE CONTROL: the label finder still sees the label on a send this lane did not own (AI ISA outreach) and in a specimen",
    raw("app/actions/ai-isa/engage-contact.ts").split("\n").some((l) => /channelPurpose:/.test(l) && COUNSEL_LABEL.test(l)) && COUNSEL_LABEL.test(`channelPurpose: "campaign", // x (PENDING COUNSEL)`))
  const stating = SENDERS.filter(([f]) => /campaignPurpose:\s*"(lifetime_touchpoint|review_request|property_alert)"/.test(code(f)))
  check(`every sender of the three purposes STATES its campaign purpose (comment-stripped) — ${stating.length}/${SENDERS.length}`, stating.length === SENDERS.length, SENDERS.filter((s) => !stating.includes(s)).map(([f]) => f))
  check("the dispatch sink writes the purpose onto the send's own ledger row (detail.campaign_purpose) and the text gate asks the rule's consent purpose",
    /campaign_purpose:\s*campaignPurpose/.test(code("lib/providers/dispatch.ts")) && /CAMPAIGN_PURPOSE_RULES\[purposeRule\]\.consentPurpose/.test(code("lib/providers/dispatch.ts")))

  // ═══ §B / §E — the post-close conductor ═════════════════════════════════════════════════════════════════════════════════
  section("§B · T39 — a verified closing yields a RELEVANT lifetime touch with a real receipt (the real conductor, SIMULATED)")
  const moments = await load<any>("lib/sphere/followup-moments.ts")
  const B = randomUUID(), B2 = randomUUID(), AG = randomUUID(), C = randomUUID(), CS = randomUUID(), TX = randomUUID()
  const ADDRESS = "12 Oak St, Austin, TX 78701"
  const intent = (score: number) => ({ score, trend: "stable", velocityPerDay: 0, accelerationPerDay2: 0, confidence: "high", independentSources: 3, momentumRank: score, evidence: [] }) as never
  const lifetimeInput = {
    now: NOW, subject: "contact", nba: { memoryFacts: [], intent: intent(40) },
    person: { contactType: "lifetime_customer", persona: null, hasAssignedAgent: true },
    behavior: { touchpoints7d: 0, lastTouchpointChannel: null, portalEducationViews: 0 },
    transaction: null, education: null, fatigue: { riskLevel: null },
    policy: { complianceHardFlag: false, allowedChannels: ["email", "sms"], autoSendAllowed: true, videoAllowed: true },
  }
  const contactRow = (id: string, first: string) => ({ id, brokerage_id: B, first_name: first, last_name: "Lee", email: `${first.toLowerCase()}@example.test`, phone: null, preferred_channel: null, tcpa_consent: false, email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, sms_unsubscribed: false, dnc_status: false, ai_outreach_paused: false, qualification_summary: null, last_contacted_at: null, contact_type: "lifetime_customer", contact_persona: null, agent_id: AG, buyer_stage: null, video_opt_out: false })
  const world = (o: { txStatus?: string; contactId?: string; touchType?: string; extraTouches?: Row[]; messages?: Row[] } = {}) => memSupabase({
    brokerage_settings: [{ id: randomUUID(), brokerage_id: B, settings: {} }],
    contacts: [contactRow(C, "Pat"), contactRow(CS, "Sam")],
    agents: [{ id: AG, brokerage_id: B, user_id: randomUUID() }],
    transactions: [{ id: TX, brokerage_id: B, agent_id: AG, status: o.txStatus ?? "closed", close_date: ymd(-400), deal_type: "dual", contact_id: C, buyer_contact_id: C, seller_contact_id: CS, property_address: ADDRESS }],
    lifetime_customer_touchpoints: [
      { id: "tp-due", brokerage_id: B, contact_id: o.contactId ?? C, agent_id: AG, touchpoint_type: o.touchType ?? "post_close_6_month", channel: "email", scheduled_date: ymd(-1), status: "scheduled", related_transaction_id: TX, engagement_data: {} },
      ...(o.extraTouches ?? []),
    ],
    messages: o.messages ?? [],
    activities: [],
    integration_credentials: [{ id: randomUUID(), brokerage_id: B, provider_name: "sendgrid", is_active: true }, { id: randomUUID(), brokerage_id: B, provider_name: "twilio", is_active: true }],
    subscriptions: [{ id: randomUUID(), brokerage_id: B, status: "active", trial_end: null, created_at: iso(-300), updated_at: iso(-300) }],
  }, { stampCreatedAt: true, uuidIds: true })
  const rec = { sends: [] as Sent[], events: [] as Array<Record<string, any>>, messages: 0 }
  const reset = () => { rec.sends.length = 0; rec.events.length = 0; rec.messages = 0 }
  const deps = (over: Record<string, unknown> = {}) => ({
    now: () => NOW,
    loadInputs: async () => ({ ok: true as const, input: lifetimeInput }),
    decide: async () => ({ optionId: "communication", channel: "email", waitHours: null, rationale: "Six months in the home and quiet since — a useful note fits.", evidence: ["relationship", "history"], confidence: 0.8 }),
    record: { ledger: async (_c: unknown, run: () => Promise<unknown>) => run(), emit: async () => ({ inserted: true }), delegate: async () => ({ ok: true, delegation: { id: "d1" } }) },
    message: async () => { rec.messages++; return { subject: "Six months in", body: "Hi Pat — six months in the house already. Anything you need?", generated: true } },
    dispatchEmail: async (p: Record<string, any>) => { rec.sends.push({ ch: "email", p }); return { success: true, messageId: "m-1" } },
    dispatchSms: async (p: Record<string, any>) => { rec.sends.push({ ch: "sms", p }); return { success: true, messageId: "m-2" } },
    emit: async (i: Record<string, any>) => { rec.events.push(i); return {} },
    ...over,
  })
  const conduct = async (svc: ReturnType<typeof world>, d = deps()) => (await moments.conductDueFollowUpMomentsAllTenants(svc, d)).totals
  const rowOf = (svc: ReturnType<typeof world>, id = "tp-due") => (svc.tables.lifetime_customer_touchpoints ?? []).find((r) => r.id === id) as Row
  if (!moments?.conductDueFollowUpMomentsAllTenants) check("T39 the conductor loads", false)
  else {
    reset()
    const svc = world()
    const res = await conduct(svc)
    const s0 = rec.sends[0]
    const guide = typeof moments.lifetimeGuideFor === "function" ? moments.lifetimeGuideFor({ momentKey: "post_close_6_month", isBuyerOnClosing: true, propertyAddress: ADDRESS, closeDate: ymd(-400), now: NOW }) : null
    const body = String(s0?.p?.text ?? "")
    check("T39 POSITIVE: a verified (closed) closing + a due moment → ONE gated send, campaign purpose lifetime_touchpoint, channel purpose campaign, manager sphere_of_influence",
      res.sent === 1 && rec.sends.length === 1 && s0.p.campaignPurpose === "lifetime_touchpoint" && s0.p.channelPurpose === "campaign" && s0.p.managerKey === "sphere_of_influence", { res, p: s0?.p && { campaignPurpose: s0.p.campaignPurpose, channelPurpose: s0.p.channelPurpose } })
    check("T39 POSITIVE (red at base): the buyer's message carries THEIR home's care guide — every item the deck computes for this address and season, with its source",
      !!guide && guide.items.length > 0 && guide.items.every((g: { title: string }) => body.includes(g.title)) && body.includes(`(Source: ${guide.source})`) && guide.source.includes("12 Oak St"), { body: body.slice(0, 300), guide })
    check("T39 RECEIPT: the row is settled `sent` naming the purpose and the guide, the ledger cycle is the row's, LIFETIME_CUSTOMER_TOUCHPOINT_SENT is emitted",
      rowOf(svc).status === "sent" && (rowOf(svc).engagement_data as any)?.followup?.campaign_purpose === "lifetime_touchpoint" && ((rowOf(svc).engagement_data as any)?.followup?.guide?.items ?? []).length > 0
      && s0.p.ledger?.cycle === "followup_moment:tp-due" && s0.p.ledger?.detail?.transaction_id === TX && rec.events.some((e) => e.event === "lifetime_customer_touchpoint_sent"), rowOf(svc))

    reset()
    const pending = world({ txStatus: "pending" })
    const r2 = await conduct(pending)
    check("T39 NEGATIVE (red at base): the closing is NOT verified (pending) → nothing is drafted or sent; the moment is settled skipped with the reason",
      rec.sends.length === 0 && rec.messages === 0 && r2.sent === 0 && rowOf(pending).status === "skipped" && /not closed or funded/.test(String((rowOf(pending).engagement_data as any)?.followup?.no_trigger ?? "")), { r2, row: rowOf(pending) })

    reset()
    const seller = world({ contactId: CS })
    await conduct(seller)
    check("T39 RELEVANCE: the SELLER on the same closing gets the touch WITHOUT a care guide for the home they sold (POSITIVE CONTROL beside the buyer's)",
      rec.sends.length === 1 && !String(rec.sends[0].p.text ?? "").includes("For your home this") && rec.sends[0].p.campaignPurpose === "lifetime_touchpoint")

    reset()
    const noGen = world()
    const r4 = await conduct(noGen, deps({ message: async () => ({ subject: "A note from your agent", body: "Thinking of you — reply any time.", generated: false }) }))
    check("T39 NEVER CANNED: a message the generator could not write is not sent (retried tomorrow), so no hardcoded greeting goes",
      rec.sends.length === 0 && r4.retryingTomorrow === 1 && rowOf(noGen).status === "scheduled")
  }
  const ann = code("app/actions/lifetime-customer-touchpoints.ts")
  check("T39 NEGATIVE (red at base): the anniversary and birthday actions ship no canned floor — no hardcoded greeting body, an ungenerated copy returns without sending",
    ann.length > 0 && !/Here's a quick market update for your neighborhood/.test(ann) && !/Wishing you an amazing year ahead/.test(ann) && (ann.match(/\.generated\s*\|\|/g) ?? []).length >= 2, null)
  check("T39 the anniversary carries the same home-care guide (lifetimeGuideFor on the buyer's verified closing) and states campaign purpose lifetime_touchpoint",
    /lifetimeGuideFor\(/.test(ann) && /\.in\("status",\s*\["closed",\s*"funded"\]\)/.test(ann) && /campaignPurpose:\s*"lifetime_touchpoint"/.test(ann))

  // ═══ §E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E · T42 — a reply ends the automated series: a person answers (the real conductor, SIMULATED)")
  if (moments?.conductDueFollowUpMomentsAllTenants) {
    reset()
    const lastSent = { id: "tp-sent", brokerage_id: B, contact_id: C, agent_id: AG, touchpoint_type: "post_close_30_day", channel: "sms", scheduled_date: ymd(-150), sent_date: ymd(-150), status: "sent", related_transaction_id: TX, engagement_data: {} }
    const replied = world({ extraTouches: [lastSent], messages: [{ id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "Thanks! All good here.", created_at: iso(-20) }] })
    const r = await conduct(replied)
    const task = (replied.tables.activities ?? []).find((a) => a.contact_id === C)
    check("T42 NEGATIVE (red at base): the person replied after the last automated touch → the scheduled touch is NOT sent (0 sends, 0 drafts)",
      rec.sends.length === 0 && rec.messages === 0 && r.sent === 0, { r, sends: rec.sends.length })
    check("T42 POSITIVE (red at base): the moment goes to the agent — a task is written and the row reads pending_review with the reply named",
      !!task && rowOf(replied).status === "pending_review" && /replied/.test(String((rowOf(replied).engagement_data as any)?.followup?.replied ?? "")), { row: rowOf(replied), task })
    reset()
    const before = world({ extraTouches: [lastSent], messages: [{ id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "Thanks!", created_at: iso(-200) }, { id: randomUUID(), brokerage_id: B2, contact_id: C, direction: "inbound", body: "other tenant", created_at: iso(-5) }] })
    await conduct(before)
    check("T42 CONTROL: a reply BEFORE the last touch (already answered by that touch) and another tenant's message do not hold the series — the touch goes",
      rec.sends.length === 1)
  }
  const hold = DISP?.campaignPurposeReplyHold
  check("T42 rule: a human-approved send is never held; a property alert (the buyer's own search) does not stop on a reply; a reply after the series holds a review / lifetime touch",
    typeof hold === "function" && hold({ purpose: "lifetime_touchpoint", lastInboundAt: iso(-1), seriesSince: iso(-10), humanApproved: true }) === null
    && hold({ purpose: "property_alert", lastInboundAt: iso(-1), seriesSince: iso(-10) }) === null
    && typeof hold({ purpose: "review_request", lastInboundAt: iso(-1), seriesSince: iso(-10) }) === "string"
    && hold({ purpose: "lifetime_touchpoint", lastInboundAt: iso(-11), seriesSince: iso(-10) }) === null)

  // ═══ §C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C · T40 — the review request goes after the eligible closing only, as campaign purpose review_request (the real engine, SIMULATED)")
  const review = await load<any>("lib/reputation/review-ask.ts")
  const LINK = "https://g.page/r/CabcdEfgh123/review"
  const rWorld = (o: { status?: string; buyer?: Row; seed?: Row[]; messages?: Row[]; refuse?: Record<string, string> } = {}) => memSupabase({
    transactions: [{ id: TX, brokerage_id: B, agent_id: AG, status: o.status ?? "closed", close_date: ymd(-6), deal_type: "buyer", contact_id: C, buyer_contact_id: C, seller_contact_id: null, property_address: "12 Oak St" }],
    brokerage_settings: [{ id: randomUUID(), brokerage_id: B, review_request_delay_days: 3, settings: { reputation_profiles: { google: { url: LINK } } } }],
    contacts: [{ id: C, brokerage_id: B, first_name: "Pat", last_name: "Lee", email: "pat@example.test", phone: null, preferred_channel: null, tcpa_consent: false, email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, sms_unsubscribed: false, dnc_status: false, ...(o.buyer ?? {}) }],
    agents: [{ id: AG, brokerage_id: B, user_id: randomUUID() }], review_requests: o.seed ?? [], notifications: [], messages: o.messages ?? [],
  }, { stampCreatedAt: true, uuidIds: true, ...(o.refuse ? { refuse: o.refuse } : {}) })
  const R = { sends: [] as Sent[], drafts: 0, notified: [] as Array<Record<string, any>> }
  const rDeps = () => ({
    now: () => NOW,
    draft: async (svc: any, input: any) => {
      R.drafts++
      const id = randomUUID()
      svc.tables.review_requests.push({ id, brokerage_id: input.brokerageId, contact_id: input.contactId, status: "pending", sent_at: null, platform: input.platform, created_at: NOW.toISOString() })
      return { success: true, reviewRequestId: id, message: `Hi Pat, it was a pleasure helping you with 12 Oak St. If you have a moment, an honest review of your experience would mean a lot: ${LINK}`, data: { subject: "How was your experience?" }, platform: input.platform, reviewUrl: LINK }
    },
    dispatchEmail: async (p: Record<string, any>) => { R.sends.push({ ch: "email", p }); return { success: true, messageId: "re1" } },
    dispatchSms: async (p: Record<string, any>) => { R.sends.push({ ch: "sms", p }); return { success: true, messageId: "rs1" } },
    emit: async () => ({}), notifyBrokerageAdmins: async () => ({}),
    // Records the agent alert AND writes the row the real default writes (notifications, unread), so the engine's dedupe is driven.
    notifyAgent: async (svc: any, a: Record<string, any>) => { R.notified.push(a); svc.tables.notifications.push({ id: randomUUID(), brokerage_id: a.brokerageId, type: a.type, entity_type: "contact", entity_id: a.contactId, is_read: false }) },
    arbitrate: async () => ({ choice: "ask_now", decision: { waitHours: null, rationale: "the planner's verdict", source: "planner" } }),
  })
  const ask = (svc: ReturnType<typeof rWorld>) => review.askForReviewAtClose(svc, { brokerageId: B, transactionId: TX, source: "cron" }, rDeps())
  if (!review?.askForReviewAtClose) check("T40 the engine loads", false)
  else {
    R.sends.length = 0; R.drafts = 0
    const svc = rWorld()
    const run1 = await ask(svc)
    const s = R.sends[0]
    check("T40 POSITIVE (red at base): a verified closing past the tenant's delay → ONE ask, campaign purpose review_request, channel purpose campaign on the EMAIL too, row marked sent",
      run1.results[0]?.status === "sent" && R.sends.length === 1 && s.p.campaignPurpose === "review_request" && s.p.channelPurpose === "campaign" && (svc.tables.review_requests as Row[]).some((r) => r.status === "sent"), { results: run1.results, p: s?.p && { campaignPurpose: s.p.campaignPurpose, channelPurpose: s.p.channelPurpose } })
    R.sends.length = 0
    const run2 = await ask(svc)
    check("T40 NEGATIVE: never asked twice — a second run finds the ask and sends nothing", R.sends.length === 0 && run2.results[0]?.status === "skipped" && run2.results[0]?.reason === "already_asked", run2.results)
    R.sends.length = 0; R.drafts = 0
    const notClosed = await ask(rWorld({ status: "under_contract" }))
    check("T40 NEGATIVE: no eligible closing (under contract) → nothing drafted, nothing sent", R.sends.length === 0 && R.drafts === 0 && notClosed.results[0]?.reason === "not_closed", notClosed.results)
    R.sends.length = 0; R.drafts = 0
    const optedOut = await ask(rWorld({ buyer: { email_opt_out: true, phone: "+15125550100", sms_opt_out: true, tcpa_consent: true } }))
    check("T40 NEGATIVE: opt-out honoured — email opted out and text opted out → no channel, nothing drafted or sent", R.sends.length === 0 && R.drafts === 0 && optedOut.results[0]?.reason === "no_channel", optedOut.results)

    // ── T42 on the REAL review send path (follow-up): the ONE reply hold (campaignPurposeReplyHold, purpose review_request) ──
    R.sends.length = 0; R.drafts = 0; R.notified.length = 0
    const quiet = rWorld({ messages: [
      { id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "Can't wait to close!", created_at: iso(-20) },
      { id: randomUUID(), brokerage_id: B2, contact_id: C, direction: "inbound", body: "another tenant's row", created_at: iso(-1) },
      { id: randomUUID(), brokerage_id: B, contact_id: C, direction: "outbound", body: "our own message", created_at: iso(-1) },
    ] })
    const q1 = await ask(quiet)
    const q1Sends = R.sends.length
    const q2 = await ask(quiet)
    check("T42 POSITIVE: no reply since the close (a message BEFORE it, another tenant's row and our own outbound do not count) → the ask goes, exactly once across two runs",
      q1.results[0]?.status === "sent" && q1Sends === 1 && R.sends.length === 1 && q2.results[0]?.reason === "already_asked" && R.notified.length === 0, { q1: q1.results, q2: q2.results, sends: R.sends.length })
    R.sends.length = 0; R.drafts = 0; R.notified.length = 0
    const repliedW = rWorld({ messages: [{ id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "Thanks so much — we love the house!", created_at: iso(-2) }] })
    const h1 = await ask(repliedW)
    const h2 = await ask(repliedW)
    const r0 = h1.results[0] as Record<string, any> | undefined
    check("T42 NEGATIVE (red at base): the client replied since the close → NOTHING drafted or sent; the receipt is skipped `replied` and says why (the reply and the series start)",
      R.sends.length === 0 && R.drafts === 0 && r0?.status === "skipped" && r0?.reason === "replied" && /the person replied/.test(String(r0?.detail ?? "")) && String(r0?.detail ?? "").includes("series since"), h1.results)
    check("T42 NEGATIVE (red at base): the agent is told to ask personally ONCE — a second run is held again and does not re-alert (an unread alert is the dedupe)",
      R.notified.length === 1 && R.notified[0].type === "review_request_held_reply" && h2.results[0]?.reason === "replied" && R.sends.length === 0, { notified: R.notified.length, h2: h2.results })
    R.sends.length = 0; R.drafts = 0; R.notified.length = 0
    const blind = await ask(rWorld({ refuse: { messages: "permission denied for table messages" } }))
    check("T42 NEGATIVE (red at base): the reply history is UNREADABLE → fails closed: nothing drafted or sent, skipped `reply_history_unreadable` with the reason",
      R.sends.length === 0 && R.drafts === 0 && blind.results[0]?.reason === "reply_history_unreadable" && /could not be read/.test(String((blind.results[0] as any)?.detail ?? "")), blind.results)
    R.sends.length = 0; R.drafts = 0
    const oldAsk = await ask(rWorld({
      seed: [{ id: randomUUID(), brokerage_id: B, contact_id: C, status: "sent", sent_at: iso(-300), created_at: iso(-300) }],
      messages: [{ id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "five stars, done!", created_at: iso(-200) }],
    }))
    check("T42 CONTROL: a reply to an ask about an EARLIER closing does not silence this closing's ask (the series opens at the later of last ask and close)",
      oldAsk.results[0]?.status === "sent" && R.sends.length === 1, oldAsk.results)
  }
  check("T42 the review engine consults the ONE rule (campaignPurposeReplyHold with purpose review_request) — no second reply rule",
    /campaignPurposeReplyHold\(\{\s*purpose:\s*"review_request"/.test(code("lib/reputation/review-ask.ts")) && !/direction["']?\s*,\s*["']inbound/.test(code("lib/reputation/review-ask.ts")))

  // ═══ §D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D · T41 — a property alert only on the buyer's own search and a CONFIRMED current listing (the real engine, SIMULATED)")
  const matcher = await load<any>("lib/property-alerts/alert-matcher.ts")
  const prob = matcher?.currentListingProblem
  check("T41 rule (absent at base): own active board and an Active source status are current; Sold, Pending, removed and an UNSTATED status are not",
    typeof prob === "function" && prob({ current_basis: "own_board_active" }) === null && prob({ current_basis: "source_status", listing_status: "Active" }) === null
    && typeof prob({ current_basis: "source_status", listing_status: "Sold" }) === "string" && typeof prob({ current_basis: "source_status", listing_status: "Pending" }) === "string"
    && typeof prob({ current_basis: "source_status", listing_status: "Active", removed_at: ymd(-2) }) === "string" && typeof prob({ current_basis: "source_status" }) === "string")
  const engine = await load<any>("lib/property-alerts/alert-engine.ts", "?w158i")
  const ALERT = randomUUID(), ALERT_OFF = randomUUID(), ALERT_X = randomUUID(), CX = randomUUID()
  const prop = (mls: string, status: string | undefined, over: Row = {}) => ({ mls_number: mls, property_address: `${mls} Elm St`, city: "Austin", state: "TX", zip: "78701", list_price: 450000, bedrooms: 3, bathrooms: 2, sqft: 1800, property_type: "single_family", days_on_market: 3, ...(status === undefined ? {} : { listing_status: status }), current_basis: "source_status", ...over })
  const aWorld = () => memSupabase({
    property_alerts: [
      { id: ALERT, brokerage_id: B, contact_id: C, is_active: true, delivery_channels: ["sms"], min_price: 400000, max_price: 500000, cities: ["Austin"], zip_codes: [], max_results_per_alert: 10, total_alerts_sent: 0, snoozed_until: null, agent_user_id: null },
      { id: ALERT_OFF, brokerage_id: B, contact_id: C, is_active: false, delivery_channels: ["sms"], min_price: 400000, max_price: 500000, cities: ["Austin"], zip_codes: [], max_results_per_alert: 10, total_alerts_sent: 0, snoozed_until: null, agent_user_id: null },
      { id: ALERT_X, brokerage_id: B, contact_id: CX, is_active: true, delivery_channels: ["sms"], min_price: 400000, max_price: 500000, cities: ["Austin"], zip_codes: [], max_results_per_alert: 10, total_alerts_sent: 0, snoozed_until: null, agent_user_id: null },
    ],
    contacts: [{ id: C, brokerage_id: B, first_name: "Bea", last_name: "Buyer", email: null, phone: "+15125550101", agent_id: null }, { id: CX, brokerage_id: B2, first_name: "Other", last_name: "Tenant", email: null, phone: "+15125550102", agent_id: null }],
    brokerages: [{ id: B, state: "TX" }], property_alert_results: [], property_alert_delivery_log: [], notifications: [], smart_assistant_suggestions: [],
  }, { stampCreatedAt: true, uuidIds: true })
  if (!engine?.runAlert) check("T41 the engine loads", false)
  else {
    const svc = aWorld()
    seam.client = svc; seam.sends.length = 0
    seam.search = { results: [prop("A1", "Active"), prop("S1", "Sold"), prop("U1", undefined)], source: "idx", api_called: true, response_time_ms: 1, refusal: null, error: null }
    const r = await engine.runAlert(ALERT)
    const results = (svc.tables.property_alert_results ?? []) as Row[]
    const sms = seam.sends.filter((x) => x.ch === "sms")
    check("T41 POSITIVE: the buyer's own active search + a CONFIRMED current (Active) match → ONE alert text, campaign purpose property_alert, channel purpose campaign",
      r.success === true && sms.length === 1 && sms[0].p.campaignPurpose === "property_alert" && sms[0].p.channelPurpose === "campaign" && sms[0].p.contactId === C, { r, sends: seam.sends.map((x) => ({ ch: x.ch, cp: x.p.campaignPurpose, chp: x.p.channelPurpose })) })
    check("T41 NEGATIVE (red at base): the Sold home and the home whose status the source never stated are NOT mailed or recorded as sent — only the Active one",
      results.length === 1 && results[0].mls_number === "A1" && r.propertiesMatched === 1, results.map((x) => x.mls_number))
    const log = ((svc.tables.property_alert_delivery_log ?? []) as Row[]).map((x) => String(x.error_message ?? x.error ?? "")).join(" ")
    check("T41 the unconfirmed homes are counted and said on the delivery log, never silently dropped", /not confirmed current/.test(log), log.slice(0, 300))

    seam.sends.length = 0
    const off = await engine.runAlert(ALERT_OFF)
    check("T41 NEGATIVE: a saved search the buyer turned off (is_active false) sends nothing", seam.sends.length === 0 && off.success === false && off.error === "alert_not_found", off)
    seam.sends.length = 0
    seam.search = { results: [prop("A2", "Active")], source: "idx", api_called: true, response_time_ms: 1, refusal: null, error: null }
    await engine.runAlert(ALERT_X)
    check("T41 NEGATIVE (red at base): an alert row naming ANOTHER tenant's contact reaches no one — the notifier's contact read is tenant-pinned", seam.sends.length === 0, seam.sends.map((x) => x.p.contactId))

    // ── follow-up: the SEND GATE (alert-notifier.ts confirmStillCurrent, built on confirmedCurrentListing) ──────────────────
    const L1 = randomUUID(), L2 = randomUUID(), L3 = randomUUID()
    const gWorld = (listings: Row[], o: { refuse?: Record<string, string>; messages?: Row[] } = {}) => {
      const w = aWorld()
      w.tables.listings = listings
      w.tables.messages = o.messages ?? []
      return o.refuse ? memSupabase(w.tables as Record<string, Row[]>, { stampCreatedAt: true, uuidIds: true, refuse: o.refuse }) : w
    }
    const board = (id: string, stage: string, price = 450000, extra: Row = {}) => ({ id, brokerage_id: B, list_price: price, lifecycle_stage: stage, deleted_at: null, ...extra })
    const own = (id: string, mls: string, price = 450000) => ({ ...prop(mls, "Active"), listing_id: id, list_price: price, current_basis: "own_board_active" as const })

    // The scheduled run, our own listing, still active at the same price → it goes.
    const live = gWorld([board(L1, "MLS_ACTIVE")])
    seam.client = live; seam.sends.length = 0
    seam.search = { results: [own(L1, "OWN1")], source: "idx", api_called: true, response_time_ms: 1, refusal: null, error: null }
    const rl = await engine.runAlert(ALERT)
    check("T41 SEND-GATE POSITIVE: the scheduled run, our own listing re-read at send time still MLS_ACTIVE at the price matched → it is sent (campaign purpose property_alert)",
      rl.success === true && seam.sends.length === 1 && seam.sends[0].p.campaignPurpose === "property_alert", { rl, sends: seam.sends.length })

    // "Send Now" pushes a STORED match through the same notifier — drive that notifier directly with stored-shaped homes.
    const notifierMod = await load<any>("lib/property-alerts/alert-notifier.ts")
    const alertRow = (live.tables.property_alerts as Row[]).find((a) => a.id === ALERT)
    const stored = (p: Row) => ({ matchScore: 80, matchReasons: ["Price in range"], ...p }) as never
    const deliverWith = async (svc: ReturnType<typeof aWorld>, homes: Row[]) => { seam.client = svc; seam.sends.length = 0; return notifierMod.deliverAlertResults(alertRow, homes.map(stored), B, randomUUID()) }
    if (!notifierMod?.deliverAlertResults) check("T41 the notifier loads", false)
    else {
      const offMarket = await deliverWith(gWorld([board(L2, "SOLD")]), [{ mls_number: "OWN2", property_address: "OWN2 Elm St", listing_id: L2, list_price: 450000 }])
      check("T41 SEND-GATE NEGATIVE (red at base): our listing went OFF the market since the match (now SOLD) → nothing is sent and the result says why",
        seam.sends.length === 0 && offMarket.sent === 0 && offMarket.errors.some((e: string) => /off the market since the match \(now SOLD\)/.test(e)), offMarket)
      const repriced = await deliverWith(gWorld([board(L3, "MLS_ACTIVE", 470000)]), [{ mls_number: "OWN3", property_address: "OWN3 Elm St", listing_id: L3, list_price: 450000 }])
      check("T41 SEND-GATE NEGATIVE (red at base): our listing CHANGED since the match (repriced 450000 → 470000) → nothing is sent and the result says why",
        seam.sends.length === 0 && repriced.sent === 0 && repriced.errors.some((e: string) => /price changed since the match \(450000 → 470000\)/.test(e)), repriced)
      const gone = await deliverWith(gWorld([board(L2, "MLS_ACTIVE", 450000, { brokerage_id: B2 })]), [{ mls_number: "OWN2", property_address: "OWN2 Elm St", listing_id: L2, list_price: 450000 }])
      check("T41 SEND-GATE NEGATIVE: the re-read is tenant-pinned — a listing id that is another brokerage's row is not this board's → not sent",
        seam.sends.length === 0 && gone.errors.some((e: string) => /no longer on the brokerage's board/.test(e)), gone)
      const blindBoard = await deliverWith(gWorld([board(L1, "MLS_ACTIVE")], { refuse: { listings: "permission denied for table listings" } }), [{ mls_number: "OWN1", property_address: "OWN1 Elm St", listing_id: L1, list_price: 450000 }])
      check("T41 SEND-GATE NEGATIVE: the board cannot be re-read → fails closed, nothing sent, the reason said",
        seam.sends.length === 0 && blindBoard.errors.some((e: string) => /could not be re-read/.test(e)), blindBoard)
      const extNoStatus = await deliverWith(gWorld([]), [{ mls_number: "EXT1", property_address: "EXT1 Elm St", list_price: 450000 }])
      check("T41 SEND-GATE NEGATIVE (red at base): a stored outside match with NO recorded status (confirmedCurrentListing false) → not sent, the reason said",
        seam.sends.length === 0 && extNoStatus.errors.some((e: string) => /did not state the listing's status/.test(e)), extNoStatus)
      const extActive = await deliverWith(gWorld([]), [{ mls_number: "EXT2", property_address: "EXT2 Elm St", list_price: 450000, listing_status: "Active" }])
      const mixed = await deliverWith(gWorld([board(L1, "MLS_ACTIVE"), board(L2, "SOLD")]), [
        { mls_number: "OWN1", property_address: "OWN1 Elm St", listing_id: L1, list_price: 450000 },
        { mls_number: "OWN2", property_address: "OWN2 Elm St", listing_id: L2, list_price: 450000 },
      ])
      check("T41 SEND-GATE POSITIVE CONTROL: a stored outside match recorded Active goes; in a mixed batch the current home goes and the sold one is withheld and named",
        extActive.sent === 1 && mixed.sent === 1 && seam.sends.length === 1 && /^1 property matches/.test(String(seam.sends[0].p.message ?? "")) && mixed.errors.some((e: string) => /OWN2: off the market/.test(e)), { extActive, mixed })

      // T42 on the alert path: the rule says a reply does NOT hold a property alert (the buyer's own saved search is their standing request).
      const chatty = await deliverWith(gWorld([board(L1, "MLS_ACTIVE")], { messages: [{ id: randomUUID(), brokerage_id: B, contact_id: C, direction: "inbound", body: "Any new ones?", created_at: iso(-1) }] }), [{ mls_number: "OWN1", property_address: "OWN1 Elm St", listing_id: L1, list_price: 450000 }])
      check("T42 alert path: CAMPAIGN_PURPOSE_RULES.property_alert.stopsOnReply is false, so a buyer who has written in still gets the homes their own search asked for (driven: 1 send)",
        RULES?.property_alert?.stopsOnReply === false && chatty.sent === 1 && seam.sends.length === 1, chatty)
    }
  }
  check("T41 the send gate is wired: the notifier confirms every home with confirmedCurrentListing / re-reads our own board, the engine logs its refusals, and Send Now passes the stored status",
    /confirmedCurrentListing\(p\)/.test(code("lib/property-alerts/alert-notifier.ts")) && /confirmStillCurrent\(supabase, brokerageId, matched\)/.test(code("lib/property-alerts/alert-notifier.ts"))
    && /deliverResult\.errors/.test(code("lib/property-alerts/alert-engine.ts")) && /mls_status:\s*p\.listing_status/.test(code("lib/property-alerts/alert-engine.ts"))
    && /listing_status:\s*\(row\.mls_status/.test(code("app/actions/property-alerts/alert-actions.ts")))
  check("T42 alert path consults the ONE rule: the notifier reads CAMPAIGN_PURPOSE_RULES.property_alert.stopsOnReply and would hold through campaignPurposeReplyHold",
    /CAMPAIGN_PURPOSE_RULES\.property_alert\.stopsOnReply/.test(code("lib/property-alerts/alert-notifier.ts")) && /campaignPurposeReplyHold\(\{\s*purpose:\s*"property_alert"/.test(code("lib/property-alerts/alert-notifier.ts")))
  const notifier = code("lib/property-alerts/alert-notifier.ts")
  check("T41 the alert email reads the gate's answer (a refused email is not counted as sent) and states the purpose",
    /const emailed = await dispatchEmail\(/.test(notifier) && /if \(emailed\.success\)/.test(notifier) && /campaignPurpose:\s*"property_alert"/.test(notifier))
  const search = code("lib/property-alerts/idx-alert-search.ts")
  check("T41 every listing source stamps how its currency is known (own board under active stages; RentCast status + removal date; the feed's status)",
    /current_basis:\s*"own_board_active"/.test(search) && /removed_at:/.test(search) && (search.match(/current_basis:\s*"source_status"/g) ?? []).length >= 2)

  // ═══ §F ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F · 158B's person-free topic kinds have a place in the ONE topic grammar")
  const ti = await load<any>("lib/content-intel/topic-intelligence.ts")
  const topicRow = (kind: string) => ({ id: randomUUID(), topic_title: "t", status: "fresh", expires_at: iso(10), categories: [], geo_relevance: { cities: ["Austin"] }, raw_data: { intake: { source_kind: kind }, independent_observations: 1, evidence: { kind: kind === "local_permit_trend" ? "measured" : "unknown" } } })
  const route = (kind: string) => (typeof ti?.routeTopicEvidence === "function" ? ti.routeTopicEvidence(topicRow(kind), NOW) : null)
  check("POSITIVE (red at base): a local permit TREND routes to original local content (newsletter, video / article alternates) — no person, no outreach",
    route("local_permit_trend")?.route === "newsletter" && /no person|names no person/.test(route("local_permit_trend")?.why ?? "") && ti?.TOPIC_KIND_LADDER?.local_permit_trend?.sourceClass === "market_evidence", route("local_permit_trend"))
  check("POSITIVE (red at base): a local relocation question routes to an original relocation explainer naming no one",
    route("local_relocation_question")?.route === "newsletter" && /naming no one/.test(route("local_relocation_question")?.why ?? "") && ti?.TOPIC_KIND_LADDER?.local_relocation_question?.sourceClass === "idea", route("local_relocation_question"))
  check("NEGATIVE CONTROL: a source kind no policy names still starts nothing", route("w158i_unnamed_kind")?.route === "no_action")

  // ═══ §G ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G · the Content and Channel Command Center shows the purpose and the whole chain")
  const cat = code("lib/marketing/content-catalog.ts")
  const ccc = code("app/dashboard/marketing/studio/components/content-command-center.tsx")
  check("the catalog row carries the purpose from the send's own ledger row (detail.campaign_purpose) and lifetime touchpoints name theirs",
    /campaignPurpose:\s*CampaignPurpose \| null/.test(cat) && /campaign_purpose/.test(cat) && /campaignPurpose:\s*"lifetime_touchpoint"/.test(cat))
  check("the Command Center renders the purpose, a By-purpose view and the chain topic → asset → channel → receipt → engagement → next trigger",
    /data-testid="ccc-campaign-purpose"/.test(ccc) && /value:\s*"purpose"/.test(ccc) && /data-testid="ccc-chain"/.test(ccc) && /function chainLine\(/.test(ccc) && /next: \$\{next\}/.test(ccc) && /"next step"/.test(ccc)) /* PIN MOVED (round QZ pass 8, lane VA — reviewer T2: "no topic → … → engagement unknown → no next trigger on record" read as system language): the chain now holds only the links on record, its last the next step ("next: …"), and a next step the record lacks is said in the story's one "Not on record yet" sentence ("next step") — test:wave159-va drives both */
  check("the client imports the row TYPE only (no server value pulled into the client bundle)", /import type \{ CatalogRow/.test(raw("app/dashboard/marketing/studio/components/content-command-center.tsx")))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_I_PASS" : "WAVE158_I_FAIL")
  if (fails.length) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`BLIND SPOTS:
  - SIMULATED: in-memory client (no RLS, CHECK or unique index); dispatch is a counted stub in §B/§C (the conductor's and the ask's own
    dispatch seams) and a registerHooks stub in §D, so the dispatch gates themselves (consent, DNC, quiet hours, fair housing) are not
    re-driven here — they are unchanged and proven by their own guards; §A proves the rule they now read.
  - The anniversary / birthday "use server" actions are read from source (§B), not driven (session client + model gateway).
  - The care guide is the existing pure deck (lib/portal/home-maintenance.ts); its climate table is the deck's, not re-verified here.
  - T42 reads replies from public.messages (direction inbound). A reply that lands only in another store (a lead's history, a call
    transcript with no message row) is not seen.
  - Provider listing status words vary by feed: an UNSTATED status is now not confirmed current (fewer alerts from a feed that sends
    none) — the delivery log counts them.`)
  if (failed > 0) process.exit(1)
}

main().catch((e) => { console.error(e); console.log("WAVE158_I_FAIL"); process.exit(1) })
