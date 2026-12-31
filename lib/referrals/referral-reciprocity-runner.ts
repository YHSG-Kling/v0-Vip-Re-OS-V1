// lib/referrals/referral-reciprocity-runner.ts
//
// Live side of REFERRAL THANKS (Sphere of Influence) — rides the referral-asks cron (app/api/cron/referral-asks/route.ts).
// For each active partner of a brokerage: a partner who has referred clients (referral_partners.total_referrals_received) earns
// ONE thank-you nudge to the agent who KEEPS them, plus a bus signal; idempotent per (partner, status) within a slow window.
//
// LANE FX-C (wave 159 — legal item, RESPA §8). TOMBSTONES, each with its survivor:
//   • "Reciprocate a top referrer" — the runner counted our OUTBOUND business to a partner (vendor_bookings through
//     referral_partners.vendor_id) against their inbound referrals and nudged the agent to send business back. A referral is never
//     tied to business sent back: the outbound count is gone, and the verdict is the pure thank-you rule in
//     lib/referrals/referral-reciprocity.ts classifyReciprocity (inbound only, REFERRAL_THANKS_RESPA_LINE on every nudge).
//   • The EXACT-NAME AUTO-LINK (`update({ vendor_id: match })`) — a machine linked a partner to a vendor because the names were
//     equal. Now it is a SUGGESTION on the keeping agent's bell; staff confirm it through the partner card's existing "Make vendor"
//     door, which offers the link to the same-named vendor (app/actions/referrals/referral-actions.ts promotePartnerToVendor
//     `linkVendorId` → lib/kernel/vendors.ts linkPartnerToVendor). This runner never writes referral_partners.
//   • The nudge went to referral_partners.user_id FIRST — since lane SP that column is the PARTNER's OWN platform seat (the person
//     the card / partner IS), so the internal nudge about a partner reached that partner. It goes to the KEEPING agent
//     (referral_partners.agent_id → users through resolveUserIdForAgentRecord), or to nobody.
//   • The nudge copy was model-authored (generatePersonaCopy). A compliance line cannot ride on a draft a model may phrase as
//     "send them business", so the nudge is the deterministic message the pure rule writes.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdForAgentRecord } from "@/lib/kernel/agent-identity"
import { isSpherePartner } from "@/lib/contact-types"

// TOMBSTONE: lib/referrals/referral-reciprocity.ts merged here (its one importer); this file is the survivor.
// lib/referrals/referral-reciprocity.ts
//
// REFERRAL THANKS — the pure engine (the module keeps its name: the cron, the runner and the proof import it).
//
// LANE FX-C (wave 159, legal item — RESPA §8: no thing of value, INCLUDING business sent back, may be given for the referral of
// settlement-service business). TOMBSTONE: this engine used to be a "reciprocity" tracker — it counted a partner's INBOUND
// referrals (referral_partners.total_referrals_received) against our OUTBOUND business to them (vendor_bookings through the
// vendor link) and told the agent to "reciprocate a top referrer" / "ask for two-way referrals". For a settlement-service partner
// (lender, title, inspector, attorney …) that is precisely a referral tied to business sent back. The outbound side, the
// one-sided / balanced verdicts, the imbalance and the "link them to track whether you're reciprocating" advice are GONE; no
// survivor carries them, on purpose. What remains is what is lawful for every partner: a partner who has referred clients is
// THANKED — a note or a call, never business, a referral or anything of value in return.
//
// PURE (no I/O): given each partner's received count, say who is worth a thank-you. The runner does the I/O.

type ReciprocityStatus =
  | "thank_referrer" // they have referred clients — thank them (never anything of value in return)
  | "insufficient" // not enough referral history yet

export interface PartnerReciprocityInput {
  partnerId: string
  partnerName: string | null
  partnerType: string | null
  /** referrals the partner SENT the agent (referral_partners.total_referrals_received) — the ONLY count this engine reads. */
  received: number
}

interface PartnerReciprocity {
  partnerId: string
  partnerName: string | null
  partnerType: string | null
  received: number
  status: ReciprocityStatus
  /** worth a thank-you nudge to the keeping agent */
  flagged: boolean
  message: string
}

// One stray referral is not a relationship to thank on a schedule.
export const MIN_RECEIVED = 2

function name(p: PartnerReciprocityInput): string {
  return p.partnerName ?? "this partner"
}

/** The RESPA line every thank-you nudge carries (one sentence, one place). */
export const REFERRAL_THANKS_RESPA_LINE =
  "Thank them with a note or a call — never business, a referral or anything of value in return: a referral is never tied to business sent back (RESPA §8)."

/** Classify one partner. Pure. Reads the inbound count ONLY — nothing we send them is ever weighed against it. */
export function classifyReciprocity(p: PartnerReciprocityInput): PartnerReciprocity {
  const base = { partnerId: p.partnerId, partnerName: p.partnerName, partnerType: p.partnerType, received: p.received }
  if (p.received >= MIN_RECEIVED) {
    return {
      ...base, status: "thank_referrer", flagged: true,
      message: `${name(p)} has referred ${p.received} client${p.received === 1 ? "" : "s"} to you. ${REFERRAL_THANKS_RESPA_LINE}`,
    }
  }
  return { ...base, status: "insufficient", flagged: false, message: `Not enough referral history with ${name(p)} yet.` }
}

interface ReciprocityReport {
  partners: PartnerReciprocity[]
  /** the partners worth a thank-you, most referrals first */
  flagged: PartnerReciprocity[]
}

/** Classify a whole book of partners and surface who to thank. Pure. */
export function buildReciprocityReport(inputs: PartnerReciprocityInput[]): ReciprocityReport {
  const partners = inputs.map(classifyReciprocity)
  const flagged = partners.filter((p) => p.flagged).sort((a, b) => b.received - a.received)
  return { partners, flagged }
}

/** Normalize a name for an exact-name comparison (the runner's partner ↔ vendor link SUGGESTION — never a write). */
export function normalizeName(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}


type Svc = ReturnType<typeof createServiceClient>

export interface ReciprocityRunInput {
  brokerageId: string
  escalate?: boolean
  /** Suggest exact-name partner ↔ vendor links to the keeping agent for staff to confirm (default true). Never written here. */
  suggestLinks?: boolean
}

export interface ReciprocityRunResult {
  partnersScanned: number
  /** partner ↔ vendor link SUGGESTIONS that reached a keeping agent's bell this run (nothing was linked). */
  linkSuggested: number
  flagged: number
  escalated: number
  report: PartnerReciprocity[]
}

const RECENT_ALERT_DAYS = 30
/** notifications.type of the staff-confirm partner ↔ vendor link suggestion (one spelling — the guard and the dedupe read it). */
export const PARTNER_VENDOR_LINK_SUGGESTION_TYPE = "partner_vendor_link_suggested"

export async function runReferralReciprocity(input: ReciprocityRunInput, client?: Svc): Promise<ReciprocityRunResult> {
  const svc = client ?? createServiceClient()
  const out: ReciprocityRunResult = { partnersScanned: 0, linkSuggested: 0, flagged: 0, escalated: 0, report: [] }

  const { data: partners, error: partnersErr } = await svc
    .from("referral_partners")
    .select("id, partner_name, company_name, partner_type, total_referrals_received, vendor_id, agent_id, active")
    .eq("brokerage_id", input.brokerageId)
    .neq("active", false)
    .limit(1000)
  if (partnersErr) throw new Error(`referral partners unreadable — nobody nudged: ${partnersErr.message}`)

  const rows = (partners ?? []) as any[]
  if (rows.length === 0) return out

  // THE KEEPING AGENT of each partner (agents.id → users.id) — the only person a nudge about a partner is addressed to.
  const keeperUser = new Map<string, string | null>()
  for (const p of rows) {
    keeperUser.set(p.id, p.agent_id ? await resolveUserIdForAgentRecord(svc as any, p.agent_id as string) : null)
  }

  // LINK SUGGESTIONS (staff confirm; never a write). A sphere partner is a person, not a business — never suggested.
  if (input.suggestLinks !== false && rows.some((r) => !r.vendor_id && !isSpherePartner(r))) {
    const { data: vendors, error: vendorsErr } = await svc.from("vendors").select("id, name").eq("brokerage_id", input.brokerageId).limit(2000)
    if (vendorsErr) console.error("[referral-thanks] vendor directory unreadable — no link suggested:", vendorsErr.message)
    const byName = new Map<string, { id: string; name: string }>()
    const collisions = new Set<string>()
    for (const v of (vendors ?? []) as Array<{ id: string; name: string | null }>) {
      const key = normalizeName(v.name)
      if (!key) continue
      if (byName.has(key)) collisions.add(key) // ambiguous name → never suggested as one business
      else byName.set(key, { id: v.id, name: String(v.name) })
    }
    for (const c of collisions) byName.delete(c)
    for (const p of rows) {
      if (p.vendor_id || isSpherePartner(p)) continue
      const match = byName.get(normalizeName(p.partner_name)) ?? byName.get(normalizeName(p.company_name))
      const to = keeperUser.get(p.id) ?? null
      if (!match || !to) continue
      if (await suggestVendorLink(svc, { brokerageId: input.brokerageId, partnerId: p.id, partnerName: String(p.partner_name ?? p.company_name ?? "This partner"), vendor: match, notifyUserId: to })) out.linkSuggested++
    }
  }

  const inputs: PartnerReciprocityInput[] = rows.map((p) => {
    out.partnersScanned++
    return { partnerId: p.id, partnerName: p.partner_name ?? null, partnerType: p.partner_type ?? null, received: Number(p.total_referrals_received ?? 0) }
  })
  const report = buildReciprocityReport(inputs)
  out.report = report.partners

  if (input.escalate === false) { out.flagged = report.flagged.length; return out }
  for (const f of report.flagged) {
    out.flagged++
    if (await nudgeThanks(svc, { brokerageId: input.brokerageId, partner: f, notifyUserId: keeperUser.get(f.partnerId) ?? null })) out.escalated++
  }
  return out
}

/** One bell per (partner, vendor), ever: "is this partner that vendor?" — confirmed by staff on the partner card. */
async function suggestVendorLink(
  svc: Svc,
  args: { brokerageId: string; partnerId: string; partnerName: string; vendor: { id: string; name: string }; notifyUserId: string },
): Promise<boolean> {
  const key = `LINKSUGGEST:${args.partnerId}:${args.vendor.id}`
  const { data: prior, error: priorErr } = await svc.from("notifications").select("id")
    .eq("brokerage_id", args.brokerageId).eq("entity_id", args.partnerId).eq("type", PARTNER_VENDOR_LINK_SUGGESTION_TYPE).ilike("body", `%${key}%`).limit(1)
  if (priorErr) { console.error("[referral-thanks] link-suggestion dedupe unreadable — not suggested:", priorErr.message); return false }
  if ((prior ?? []).length > 0) return false
  const { error } = await svc.from("notifications").insert({
    user_id: args.notifyUserId, brokerage_id: args.brokerageId, type: PARTNER_VENDOR_LINK_SUGGESTION_TYPE, channel: "in_app", priority: "low",
    title: `Is ${args.partnerName} the vendor "${args.vendor.name}"?`,
    body: `Your partner ${args.partnerName} has the same name as the vendor "${args.vendor.name}" in your directory. If they are the same business, open the partner and choose Make vendor — you will be offered the link to confirm. Nothing was linked automatically. [${key}]`,
    entity_type: "referral_partner", entity_id: args.partnerId,
  })
  if (error) { console.error("[referral-thanks] link suggestion not delivered:", error.message); return false }
  return true
}

async function nudgeThanks(
  svc: Svc,
  args: { brokerageId: string; partner: PartnerReciprocity; notifyUserId: string | null },
): Promise<boolean> {
  const { partner } = args
  // IDEMPOTENCY: one nudge per (partner, status) within the slow window.
  // The marker rides in the body (notifications has no metadata column); it names THANKS, never reciprocity (lane FX-C).
  const dedupeKey = `REFERRAL-THANKS:${partner.partnerId}:${partner.status}`
  const sinceIso = new Date(Date.now() - RECENT_ALERT_DAYS * 86_400_000).toISOString()
  const { data: prior } = await svc
    .from("notifications")
    .select("id")
    .eq("entity_id", partner.partnerId)
    .eq("type", "referral_reciprocity")
    .ilike("body", `%${dedupeKey}%`)
    .gte("created_at", sinceIso)
    .limit(1)
    .maybeSingle()
  if (prior) return false

  let escalated = false
  let nudged = false
  try {
    if (args.notifyUserId) {
      // The insert result decides whether this counts (an FK refusal is not a delivered nudge).
      const { error: nudgeErr } = await svc.from("notifications").insert({
        user_id: args.notifyUserId, brokerage_id: args.brokerageId, type: "referral_reciprocity",
        title: "Thank a referral partner",
        // ONE line: the dedupe reads the marker with ILIKE '%…%' (the in-memory proof's `%` does not cross a newline).
        body: `${partner.message} [${dedupeKey}]`,
        entity_type: "referral_partner", entity_id: partner.partnerId, priority: "low",
      })
      if (nudgeErr) console.error("[referral-thanks] agent nudge insert failed:", nudgeErr.message)
      else nudged = true
    }
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const sig = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "sphere_of_influence", toManager: "campaign_orchestrator",
      signalType: "referral_reciprocity", message: partner.message,
      entityType: "referral_partner", entityId: partner.partnerId,
      payload: { status: partner.status, received: partner.received },
    }, svc)
    escalated = sig.ok || nudged
  } catch { /* best-effort */ }
  return escalated
}
