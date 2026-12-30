// lib/lead-assignment/paid-source-owner.ts
// ─────────────────────────────────────────────────────────────────────────────
// ROUTE TO WHO PAID (owner, 2026-12-29, OI-W160-2). The paid RUNG of the one routing path: resolveAgentForContact and
// resolveTierRouting ask it first; it decides no route of its own for anybody who was not paid for.
//
// THE PAYER is ad_campaigns.targeting_config.payer = { owner_type, owner_id, credential_id } (agent owner_id = users.id,
// team owner_id = teams.id). No payer key = the brokerage paid, so the brokerage's own rules decide.
//
// WHAT PROVES THE CLICK:
//   · web  — an ad_campaign_id tag, honoured only for a LIVE campaign of THIS tenant on the door the ad points at
//            (its listing's page, its form, else the website);
//   · Meta — the lead's own campaign_id, only when Graph says is_organic === false and it was created while the ad ran or
//            within 24h after it was paused (updated_at) or ended (end_date).
//
// BLIND SPOTS, published: no tagged web door creates a `leads` row today (web doors capture contacts or refuse fragments), so
// the lead-path tag input is UNRESOLVED; a pause is dated by ad_campaigns.updated_at.
// ─────────────────────────────────────────────────────────────────────────────

import { resolvePlanTier } from "@/lib/billing/plan-tier"

type Db = { from: (table: string) => any }

export type AdPayer = { owner_type: "brokerage" | "team" | "agent"; owner_id: string; credential_id?: string | null }
export type PaidDoor = { kind: "site" } | { kind: "form"; id: string } | { kind: "listing"; id?: string; slug?: string }
export type PaidSourceRef =
  | { via: "web"; adCampaignId: string; door: PaidDoor }
  | { via: "meta"; externalCampaignId: string; createdTime?: string | null; isOrganic?: boolean | null }

export interface PaidCampaign { adCampaignId: string; marketingCampaignId: string | null; payer: AdPayer | null }
export interface LoadedPaidCampaign { campaign?: PaidCampaign; note?: string; error?: string }

export interface PaidTeam { kind: "team"; teamId: string; teamLeadUserId: string | null; memberIds: string[]; reason: string }
export type PaidSourceDecision =
  | { kind: "none"; note: string }
  | { kind: "error"; error: string }
  | { kind: "agent"; agentId: string; reason: string }
  | PaidTeam

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = 86_400_000

/** PURE. The paid tag a page URL carries, with the door the URL names. Null when it carries none. */
export function paidSourceFromPageUrl(url: string | null | undefined): Extract<PaidSourceRef, { via: "web" }> | null {
  if (!url) return null
  let u: URL
  try { u = new URL(url, "https://relative.invalid") } catch { return null }
  const id = (u.searchParams.get("ad_campaign_id") ?? "").trim().toLowerCase()
  if (!UUID_RE.test(id)) return null
  const bySlug = /^\/listing\/([^/]+)\/?$/.exec(u.pathname)
  const byId = /^\/listings\/([0-9a-f-]{36})\/?$/i.exec(u.pathname)
  const door: PaidDoor = bySlug ? { kind: "listing", slug: decodeURIComponent(bySlug[1]) } : byId ? { kind: "listing", id: byId[1].toLowerCase() } : { kind: "site" }
  return { via: "web", adCampaignId: id, door }
}

interface CampaignRow {
  id: string; status: string | null; marketing_campaign_id: string | null; start_date: string | null; end_date: string | null
  updated_at: string | null; targeting_config: Record<string, unknown> | null
}
const CAMPAIGN_COLUMNS = "id, status, marketing_campaign_id, start_date, end_date, updated_at, targeting_config"

/** PURE. Why a Meta lead is NOT a paid click on this campaign; null = it is. */
function metaNotPaidBecause(c: CampaignRow, ref: Extract<PaidSourceRef, { via: "meta" }>): string | null {
  if (ref.isOrganic !== false) return "Meta does not mark this lead as a paid click (organic or not stated)"
  const made = Date.parse(ref.createdTime ?? "")
  if (!Number.isFinite(made)) return "Meta gave no submission time, so it cannot be placed inside the ad's run"
  const start = Date.parse(c.start_date ?? "")
  if (Number.isFinite(start) && made < start - DAY) return "the lead was submitted before the ad started"
  const end = Date.parse(c.end_date ?? "")
  if (Number.isFinite(end) && made > end + 2 * DAY) return "the lead was submitted more than 24h after the ad ended"
  if (c.status === "live" || (c.status === "ended" && Number.isFinite(end))) return null
  if (c.status === "paused" || c.status === "ended") {
    const stopped = Date.parse(c.updated_at ?? "")
    return Number.isFinite(stopped) && made <= stopped + DAY ? null : `the lead was submitted more than 24h after the ad was ${c.status}`
  }
  return `the campaign was never running (${c.status ?? "no status"})`
}

/** Does this door carry this ad? A tag alone is not a click on that ad. */
async function doorMatches(db: Db, brokerageId: string, cfg: Record<string, unknown>, door: PaidDoor): Promise<{ ok: boolean; error?: string }> {
  const listingId = typeof cfg.listing_id === "string" ? cfg.listing_id : null
  const formId = typeof cfg.lead_magnet_id === "string" ? cfg.lead_magnet_id : null
  if (formId) return { ok: door.kind === "form" && door.id === formId }
  if (!listingId) return { ok: door.kind === "site" }
  if (door.kind !== "listing") return { ok: false }
  if (door.id) return { ok: door.id === listingId }
  const { data, error } = await db.from("listing_landing_pages").select("listing_id").eq("brokerage_id", brokerageId).eq("slug", door.slug ?? "").limit(1)
  if (error) return { ok: false, error: `the landing page could not be read (${error.message})` }
  return { ok: (data as Array<{ listing_id: string | null }> | null)?.[0]?.listing_id === listingId }
}

/** The ONE tenant-verified read of the campaign a click names. A refused read is `error` (the caller holds), never "unpaid". */
export async function loadPaidCampaign(db: Db, brokerageId: string, ref: PaidSourceRef): Promise<LoadedPaidCampaign> {
  const q = db.from("ad_campaigns").select(CAMPAIGN_COLUMNS).eq("brokerage_id", brokerageId)
  const { data, error } = await (ref.via === "web" ? q.eq("id", ref.adCampaignId) : q.eq("targeting_config->>external_campaign_id", ref.externalCampaignId)).limit(1)
  if (error) return { error: `the ad campaign could not be read (${error.message})` }
  const c = ((data ?? []) as CampaignRow[])[0]
  if (!c) return { note: "the click names no campaign of this brokerage" }
  const cfg = c.targeting_config ?? {}
  if (ref.via === "meta") {
    const why = metaNotPaidBecause(c, ref)
    if (why) return { note: `not counted as paid: ${why}` }
  } else {
    if (c.status !== "live") return { note: `ad tag ignored: the campaign is ${c.status ?? "not live"}` }
    const door = await doorMatches(db, brokerageId, cfg, ref.door)
    if (door.error) return { error: door.error }
    if (!door.ok) return { note: "ad tag ignored: this ad does not point at this page" }
  }
  const p = cfg.payer as AdPayer | undefined
  const payer = p && (p.owner_type === "agent" || p.owner_type === "team" || p.owner_type === "brokerage") && p.owner_id ? p : null
  return { campaign: { adCampaignId: c.id, marketingCampaignId: c.marketing_campaign_id, payer } }
}

export async function resolvePaidSourceOwner(db: Db, brokerageId: string, ref: PaidSourceRef): Promise<PaidSourceDecision> {
  const loaded = await loadPaidCampaign(db, brokerageId, ref)
  if (loaded.error) return { kind: "error", error: loaded.error }
  const payer = loaded.campaign?.payer
  if (!payer || payer.owner_type === "brokerage") return { kind: "none", note: loaded.note ?? "" }
  return resolvePayerOwner(db, brokerageId, payer, loaded.campaign!.adCampaignId)
}

/** The payer's own rules, apart from how the click was proven. */
export async function resolvePayerOwner(db: Db, brokerageId: string, payer: AdPayer, campaignId: string): Promise<PaidSourceDecision> {
  if (payer.owner_type === "brokerage") return { kind: "none", note: "" }
  const tier = await resolvePlanTier(db as never, brokerageId)
  const skip = (why: string): PaidSourceDecision => ({ kind: "none", note: `paid-source owner rule skipped: ${why} → brokerage lead desk` })
  const refused = (what: string, message: string): PaidSourceDecision => ({ kind: "error", error: `${what} could not be read (${message})` })

  if (payer.owner_type === "team") {
    // A team-tier tenant's team account IS the tenant's own: its normal routing already is the team's.
    if (tier === "team") return { kind: "none", note: "" }
    const team = await db.from("teams").select("id, team_lead_id").eq("id", payer.owner_id).eq("brokerage_id", brokerageId).is("deleted_at", null).maybeSingle()
    if (team.error) return refused("the paying team", team.error.message)
    if (!team.data) return skip(`paid by team ${payer.owner_id}, no such team`)
    const members = await db.from("agents").select("id").eq("brokerage_id", brokerageId).eq("team_id", payer.owner_id).eq("is_active", true)
    if (members.error) return refused("the paying team's roster", members.error.message)
    return {
      kind: "team", teamId: payer.owner_id, teamLeadUserId: (team.data as { team_lead_id?: string | null }).team_lead_id ?? null,
      memberIds: ((members.data ?? []) as Array<{ id: string }>).map((m) => m.id),
      reason: `paid-source owner: team paid for the ad (campaign ${campaignId}) — the team's own routing`,
    }
  }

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
