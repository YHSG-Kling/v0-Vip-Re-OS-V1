// lib/lead-assignment/paid-source-owner.ts
// ─────────────────────────────────────────────────────────────────────────────
// ROUTE TO WHO PAID (owner, 2026-12-29, OI-W160-2). The paid RUNG of the one routing path: resolveAgentForContact and
// resolveTierRouting ask it first; it decides no route of its own for anybody who was not paid for.
//
// THE PAYER is ad_campaigns.targeting_config.payer = { owner_type, owner_id, credential_id } (agent owner_id = users.id,
// team owner_id = teams.id). No payer key = the brokerage paid, so the brokerage's own rules decide.
//
// WHAT PROVES THE CLICK:
//   · web  — an ad_campaign_id tag, honoured for a LIVE campaign of THIS tenant on whatever page the lead lands;
//            a tag that cannot be honoured is raised, never dropped quietly;
//   · Meta — the lead's own campaign_id, only when Graph says is_organic === false and it was created while the ad ran or
//            within 24h after it was paused (the pause's own ledger row) or ended (end_date).
//
// BLIND SPOTS, published: no tagged web door creates a `leads` row today (web doors capture contacts or refuse fragments), so
// the lead-path tag input is UNRESOLVED; a pause made outside the OS
// (in Meta's own manager) has no ledger row, so a lead submitted around it is not counted as paid.
// ─────────────────────────────────────────────────────────────────────────────

import { readPlanTier } from "@/lib/billing/plan-tier"
import { parseLeadMagnetAttribution, webClickOf, type WebClick } from "@/lib/lead-magnets/attribution"
import { recordSelfHeal } from "@/lib/kernel/self-heal-ledger"

type Db = { from: (table: string) => any }

export type AdPayer = { owner_type: "brokerage" | "team" | "agent"; owner_id: string; credential_id?: string | null }
export type PaidSourceRef =
  /** `capturedAt`: when a STORED capture happened (the lead path, routed later); absent = now. */
  | { via: "web"; adCampaignId: string; click?: WebClick; capturedAt?: string | null }
  | { via: "meta"; externalCampaignId: string; createdTime?: string | null; isOrganic?: boolean | null }

export interface PaidCampaign { adCampaignId: string; marketingCampaignId: string | null; payer: AdPayer | null; payerProblem?: string }
export interface LoadedPaidCampaign { campaign?: PaidCampaign; note?: string; error?: string }

export interface PaidTeam { kind: "team"; teamId: string; teamLeadUserId: string | null; memberIds: string[]; reason: string }
export type PaidSourceDecision =
  | { kind: "none"; note: string; paid?: boolean }
  | { kind: "error"; error: string }
  | { kind: "agent"; agentId: string; reason: string }
  | PaidTeam

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = 86_400_000

/** PURE. The paid tag a page URL carries, Null when it carries none. */
export function paidSourceFromPageUrl(url: string | null | undefined): Extract<PaidSourceRef, { via: "web" }> | null {
  if (!url) return null
  let u: URL
  try { u = new URL(url, "https://relative.invalid") } catch { return null }
  const id = (u.searchParams.get("ad_campaign_id") ?? "").trim().toLowerCase()
  if (!UUID_RE.test(id)) return null
  return { via: "web", adCampaignId: id, click: webClickOf(parseLeadMagnetAttribution(u.searchParams)) }
}

interface CampaignRow {
  id: string; platform?: string | null; status: string | null; marketing_campaign_id: string | null; start_date: string | null; end_date: string | null
  targeting_config: Record<string, unknown> | null
}
const CAMPAIGN_COLUMNS = "id, platform, status, marketing_campaign_id, start_date, end_date, targeting_config"

/**
 * THE ONE PAYER FILTER (OI-W160-12 item 4; CLAUDE.md §6). Does this ad's money belong in the figure being shown? `payerIds`
 * null = the tenant's own total: brokerage-paid only (a solo tenant is its payer; a team tenant also its team's). Otherwise a
 * personal view: brokerage-paid plus what those ids (the viewer, the teams they lead) paid. An unreadable payer is never
 * counted as the brokerage's.
 */
export function adSpendCounts(targetingConfig: unknown, planTier: string | null, payerIds: ReadonlySet<string> | null = null): boolean {
  const p = (targetingConfig as { payer?: { owner_type?: string; owner_id?: string } | null } | null)?.payer
  if (!p || p.owner_type === "brokerage") return true
  if (payerIds) return payerIds.has(String(p.owner_id))
  // A solo tenant IS its payer; a team tenant is its team, never one of its agents (an agent's spend is the agent's own).
  return planTier === "solo_agent" || (planTier === "team" && p.owner_type === "team")
}

/** ad_performance readings that belong in the BROKERAGE's totals. Throws when who paid cannot be read — never counts blind. */
export async function brokerageAdReadings<T extends { ad_campaign_id: string | null }>(db: Db, brokerageId: string, readings: T[]): Promise<{ rows: T[]; leftOut: number }> {
  const ids = [...new Set(readings.map((r) => r.ad_campaign_id).filter((x): x is string => !!x))]
  if (!ids.length) return { rows: readings, leftOut: 0 }
  const others: Array<{ id: string; targeting_config: unknown }> = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("ad_campaigns").select("id, targeting_config").eq("brokerage_id", brokerageId).in("id", ids.slice(i, i + 200))
    if (error) throw new Error(`who paid for the ads could not be read (${error.message})`)
    others.push(...((data ?? []) as typeof others).filter((c) => !adSpendCounts(c.targeting_config, null)))
  }
  // The plan is read only when somebody other than the brokerage paid: a solo or team tenant IS its payer.
  const plan = others.length ? await readPlanTier(db as never, brokerageId) : null
  const out = new Set(others.filter((c) => !adSpendCounts(c.targeting_config, plan?.ok ? plan.tier : null)).map((c) => c.id))
  return { rows: readings.filter((r) => !out.has(String(r.ad_campaign_id))), leftOut: out.size }
}

const PAUSE_UNRECORDED = "is not recorded"

/** PURE. Why a tagged web capture is NOT a click on this agent- or team-paid campaign; null = it is. */
function webNotPaidBecause(c: CampaignRow, ref: Extract<PaidSourceRef, { via: "web" }>, at: number): string | null {
  // Channels that append no click id are proven by the parameter the OS builds into that channel's own destination.
  if (!(ref.click?.clickId || (c.platform === "chatgpt" && ref.click?.paidAi) || (c.platform === "vibe_ctv" && ref.click?.qr))) return "the link carries no ad click id"
  const start = Date.parse(c.start_date ?? ""), end = Date.parse(c.end_date ?? "")
  if (Number.isFinite(start) && at < start - DAY) return "the lead came in before the ad started"
  if (Number.isFinite(end) && at > end + DAY) return "the lead came in after the ad ended"
  return null
}

/** PURE. Why a Meta lead is NOT a paid click on this campaign; null = it is. */
function metaNotPaidBecause(c: CampaignRow, ref: Extract<PaidSourceRef, { via: "meta" }>, pausedAt: number): string | null {
  if (ref.isOrganic !== false) return "Meta does not mark this lead as a paid click (organic or not stated)"
  const made = Date.parse(ref.createdTime ?? "")
  if (!Number.isFinite(made)) return "Meta gave no submission time, so it cannot be placed inside the ad's run"
  const start = Date.parse(c.start_date ?? "")
  if (Number.isFinite(start) && made < start - DAY) return "the lead was submitted before the ad started"
  const end = Date.parse(c.end_date ?? "")
  if (Number.isFinite(end) && made > end + 2 * DAY) return "the lead was submitted more than 24h after the ad ended"
  if (c.status === "live" || (c.status === "ended" && Number.isFinite(end))) return null
  if (c.status === "paused" || c.status === "ended") {
    if (!Number.isFinite(pausedAt)) return `when the ad was ${c.status} ${PAUSE_UNRECORDED}, so the lead cannot be placed inside its run`
    return made <= pausedAt + DAY ? null : `the lead was submitted more than 24h after the ad was ${c.status}`
  }
  return `the campaign was never running (${c.status ?? "no status"})`
}

/**
 * WHEN the ad was last paused (or ended by hand), from the pause's OWN record: the status action a person ran (action ledger) or
 * the Ads Manager's executed pause. Never ad_campaigns.updated_at: any edit restamps that, and the pause itself does not.
 */
async function pauseClock(db: Db, brokerageId: string, campaignId: string): Promise<{ at: number; error?: string }> {
  const byHand = await db.from("agent_action_ledger").select("detail, created_at").eq("brokerage_id", brokerageId)
    .eq("subject_type", "ad_campaign").eq("subject_id", campaignId).eq("action", "marketing.ad_campaign.update_status").eq("status", "executed")
  if (byHand.error) return { at: NaN, error: `the pause record could not be read (${byHand.error.message})` }
  const byManager = await db.from("ad_manager_actions").select("action_input, executed_at").eq("brokerage_id", brokerageId)
    .eq("action_type", "pause_ad_campaign").eq("status", "succeeded")
  if (byManager.error) return { at: NaN, error: `the pause record could not be read (${byManager.error.message})` }
  const times = [
    ...((byHand.data ?? []) as Array<{ detail?: { status?: string } | null; created_at: string }>).filter((r) => r.detail?.status === "paused" || r.detail?.status === "ended").map((r) => Date.parse(r.created_at)),
    ...((byManager.data ?? []) as Array<{ action_input?: { campaign_id?: string } | null; executed_at: string | null }>).filter((r) => r.action_input?.campaign_id === campaignId).map((r) => Date.parse(r.executed_at ?? "")),
  ].filter(Number.isFinite)
  return { at: times.length ? Math.max(...times) : NaN }
}

// TOMBSTONE (LV-LEADS r6): `doorMatches` honoured a tag only on the page the ad pointed at, so a paid lead that landed
// anywhere else (a brand-site fallback) silently went to the brokerage. ROUTE TO WHO PAID: the tagged campaign names the payer
// whatever page the lead lands on — survivor: loadPaidCampaign below.

/** The ONE tenant-verified read of the campaign a click names. A refused read is `error` (the caller holds), never "unpaid". */
export async function loadPaidCampaign(db: Db, brokerageId: string, ref: PaidSourceRef): Promise<LoadedPaidCampaign> {
  const q = db.from("ad_campaigns").select(CAMPAIGN_COLUMNS).eq("brokerage_id", brokerageId)
  const { data, error } = await (ref.via === "web" ? q.eq("id", ref.adCampaignId) : q.eq("targeting_config->>external_campaign_id", ref.externalCampaignId)).limit(1)
  // A tag the routing cannot read is SAID (one open item per brokerage: a visitor can type any id into a URL).
  const tagUnread = (why: string) => ref.via === "web" ? raisePaidException(db, brokerageId, `brokerage:${brokerageId}:ad_tag`, "paid_payer_unhonoured", `${why} (ad_campaign_id=${ref.adCampaignId})`) : undefined
  if (error) { await tagUnread(`the ad campaign a lead's link names could not be read (${error.message})`); return { error: `the ad campaign could not be read (${error.message})` } }
  const c = ((data ?? []) as CampaignRow[])[0]
  if (!c) { await tagUnread("a lead's link names an ad campaign this brokerage does not have, so who paid is unknown"); return { note: "the click names no campaign of this brokerage" } }
  const cfg = c.targeting_config ?? {}
  if (ref.via === "meta") {
    const paused = c.status === "paused" || c.status === "ended" ? await pauseClock(db, brokerageId, c.id) : { at: NaN }
    if (paused.error) return { error: paused.error }
    const why = metaNotPaidBecause(c, ref, paused.at)
    if (why) {
      // A pause made outside the OS leaves no time behind. When somebody other than the brokerage paid, this lead may be
      // theirs: a person is told why, instead of the brokerage quietly keeping it.
      const owner = (cfg.payer as { owner_type?: string } | null | undefined)?.owner_type
      if (why.includes(PAUSE_UNRECORDED) && cfg.payer && owner !== "brokerage") {
        await raisePaidException(db, brokerageId, `ad_campaign:${c.id}`, "paid_pause_unrecorded", `${why}. The brokerage did not pay for this ad, so check who the lead belongs to.`)
      }
      return { note: `not counted as paid: ${why}` }
    }
  } else if (c.status !== "live") {
    const owner = (cfg.payer as { owner_type?: string } | null | undefined)?.owner_type
    if (cfg.payer && owner !== "brokerage") await raisePaidException(db, brokerageId, `ad_campaign:${c.id}`, "paid_payer_unhonoured", `a lead came in on this ad's link while the campaign is ${c.status ?? "not live"}; the brokerage did not pay for it, so check who the lead belongs to`)
    return { note: `ad tag ignored: the campaign is ${c.status ?? "not live"}` }
  }
  // No payer key = the brokerage paid. A payer key that cannot be read is NEVER quietly the brokerage.
  const p = cfg.payer as AdPayer | null | undefined
  const readable = !!p && typeof p === "object" && ["agent", "team", "brokerage"].includes(p.owner_type) && typeof p.owner_id === "string" && !!p.owner_id
  const problem = p !== undefined && p !== null && !readable ? `the payer on ad campaign ${c.id} cannot be read (${JSON.stringify(p).slice(0, 160)})` : undefined
  // A LINK IS NOT A CLICK: anyone can copy a tagged URL. An agent's or a team's ad takes a web lead only when the link carries
  // the platform's click proof AND it arrives inside the ad's dates; otherwise the page's own rules decide, and a person is told.
  if (ref.via === "web" && readable && p!.owner_type !== "brokerage") {
    const why = webNotPaidBecause(c, ref, Date.parse(ref.capturedAt ?? "") || Date.now())
    if (why) {
      await raisePaidException(db, brokerageId, `ad_campaign:${c.id}`, "paid_payer_unhonoured", `${why}, so it was not counted as a click on this ad and the page's own rules decided`)
      return { note: `ad tag ignored: ${why}` }
    }
  }
  return { campaign: { adCampaignId: c.id, marketingCampaignId: c.marketing_campaign_id, payer: readable ? p! : null, ...(problem ? { payerProblem: problem } : {}) } }
}

export async function resolvePaidSourceOwner(db: Db, brokerageId: string, ref: PaidSourceRef): Promise<PaidSourceDecision> {
  const loaded = await loadPaidCampaign(db, brokerageId, ref)
  if (loaded.error) return { kind: "error", error: loaded.error }
  const c = loaded.campaign
  if (!c) return { kind: "none", note: loaded.note ?? "" }
  if (c.payerProblem) return unhonoured(db, brokerageId, c.adCampaignId, c.payerProblem)
  if (!c.payer || c.payer.owner_type === "brokerage") return { kind: "none", note: "", paid: true }
  return resolvePayerOwner(db, brokerageId, c.payer, c.adCampaignId)
}

/** One Exception Center item (self_heal_events) per open (subject, flow); a repeat adds nothing. Never throws. */
export async function raisePaidException(db: Db, brokerageId: string, subject: string, flow: string, reason: string): Promise<void> {
  const { data, error } = await db.from("self_heal_events").select("outcome, detail").eq("brokerage_id", brokerageId).eq("subject", subject)
    .order("created_at", { ascending: false }).limit(20)
  if (error) console.error(`[paid-source] open exceptions could not be read (${error.message}); raising anyway`)
  const latest = ((data ?? []) as Array<{ outcome: string; detail?: { flow?: string } | null }>).find((r) => r.detail?.flow === flow)
  if (latest?.outcome === "escalated") return
  await recordSelfHeal(db, { brokerageId, domain: "data_flow", subject, action: "paid_lead_routing", outcome: "escalated", detail: { flow, reason: reason.slice(0, 500) } })
}

/** A payer the routing cannot honour: an exception, and the brokerage's own rules decide (the record says so). */
async function unhonoured(db: Db, brokerageId: string, campaignId: string, why: string): Promise<PaidSourceDecision> {
  await raisePaidException(db, brokerageId, `ad_campaign:${campaignId}`, "paid_payer_unhonoured", why)
  return { kind: "none", paid: true, note: `paid-source owner rule skipped: ${why} — routed by the brokerage's own rules` }
}

/** The payer's own rules, apart from how the click was proven. */
export async function resolvePayerOwner(db: Db, brokerageId: string, payer: AdPayer, campaignId: string): Promise<PaidSourceDecision> {
  if (payer.owner_type === "brokerage") return { kind: "none", note: "", paid: true }
  const plan = await readPlanTier(db as never, brokerageId)
  if (!plan.ok) return { kind: "error", error: `the plan could not be read (${plan.reason})` }
  const tier = plan.tier
  const skip = (why: string) => unhonoured(db, brokerageId, campaignId, why)
  const refused = (what: string, message: string): PaidSourceDecision => ({ kind: "error", error: `${what} could not be read (${message})` })

  if (payer.owner_type === "team") {
    const team = await db.from("teams").select("id, team_lead_id").eq("id", payer.owner_id).eq("brokerage_id", brokerageId).is("deleted_at", null).maybeSingle()
    if (team.error) return refused("the paying team", team.error.message)
    if (!team.data) return skip(`paid by team ${payer.owner_id}, no such team here`)
    // A team-tier tenant's team account IS the tenant's own: its normal routing already is the team's.
    if (tier === "team") return { kind: "none", note: "", paid: true }
    const members = await db.from("agents").select("id").eq("brokerage_id", brokerageId).eq("team_id", payer.owner_id).eq("is_active", true)
    if (members.error) return refused("the paying team's roster", members.error.message)
    return {
      kind: "team", teamId: payer.owner_id, teamLeadUserId: (team.data as { team_lead_id?: string | null }).team_lead_id ?? null,
      memberIds: ((members.data ?? []) as Array<{ id: string }>).map((m) => m.id),
      reason: `paid-source owner: team paid for the ad (campaign ${campaignId}) — the team's own routing`,
    }
  }

  // AGENT MAY PAY (owner, 2026-12-30, OI-W160-12): only for a campaign that agent made, billed to the agent's own connected ad
  // account. Anything else is an unreadable payer: said and raised, never re-labelled as the brokerage's or the agent's.
  const made = await db.from("ad_campaigns").select("agent_user_id, created_by, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  if (made.error) return refused("the paid campaign", made.error.message)
  const m = made.data as { agent_user_id?: string | null; created_by?: string | null; targeting_config?: { auto_kind?: unknown; play?: unknown } | null } | null
  if (!m || m.agent_user_id !== payer.owner_id || m.created_by !== payer.owner_id || m.targeting_config?.auto_kind || m.targeting_config?.play) {
    return skip(`paid by agent ${payer.owner_id}, who did not create this ad themselves`)
  }
  const account = await db.from("platform_credentials").select("owner_type, owner_id").eq("id", payer.credential_id ?? "00000000-0000-0000-0000-000000000000").eq("brokerage_id", brokerageId).maybeSingle()
  if (account.error) return refused("the paying agent's ad account", account.error.message)
  const acct = account.data as { owner_type?: string; owner_id?: string } | null
  if (acct?.owner_type !== "agent" || acct.owner_id !== payer.owner_id) return skip(`paid by agent ${payer.owner_id}, but the ad account is not that agent's own`)
  const own = await db.from("agents").select("id, is_active").eq("user_id", payer.owner_id).eq("brokerage_id", brokerageId).limit(1)
  if (own.error) return refused("the paying agent", own.error.message)
  const agent = ((own.data ?? []) as Array<{ id: string; is_active: boolean | null }>)[0]
  if (!agent) return skip(`paid by ${payer.owner_id}, who has no agent seat here`)
  const why = `paid-source owner: this agent paid for the ad (campaign ${campaignId})`

  // Their book is on an open transfer → the covering agent it names (the mailbox rung's ledger).
  const open = await db.from("agent_book_transfers").select("to_agent_id").eq("brokerage_id", brokerageId).eq("from_agent_id", agent.id).eq("status", "active")
    .order("created_at", { ascending: false }).limit(1)
  if (open.error) return refused("the paying agent's book transfer", open.error.message)
  let cover: string | null = ((open.data ?? []) as Array<{ to_agent_id?: string | null }>)[0]?.to_agent_id ?? null
  if (!cover) {
    if (agent.is_active === false) return skip(`paid by agent ${agent.id}, inactive`)
    const { redirectForCoverage } = await import("@/lib/agents/coverage-mode")
    const redirected = await redirectForCoverage(db as never, agent.id)
    if (!redirected || redirected === agent.id) return { kind: "agent", agentId: agent.id, reason: why }
    cover = redirected
  }
  const covering = await db.from("agents").select("id, is_active").eq("id", cover).eq("brokerage_id", brokerageId).maybeSingle()
  // Nobody could check the cover: hold, never guess.
  if (covering.error) return refused("the covering agent", covering.error.message)
  if (!(covering.data as { is_active?: boolean | null } | null)?.is_active) return skip(`paid by agent ${agent.id}, whose cover ${cover} cannot take it`)
  return { kind: "agent", agentId: cover, reason: `${why}; they are covered, so the covering agent ${cover} takes it` }
}
