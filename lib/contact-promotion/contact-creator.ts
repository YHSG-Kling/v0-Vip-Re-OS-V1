/**
 * Creates a contact record from a promoted lead — THE canonical lead→contact
 * converter (Data Steward owned). Canonical business process: leads are AI-ISA +
 * brokerage owned while unconsented; the moment the ISA qualifies, the lead is
 * CONVERTED to a contact with the agent resolved by the contact-assignment
 * settings (agent → team lead → team-lead/brokerage admin → platform).
 *
 * Critical Rules:
 * - LOSSLESS: identity + physical/mailing address + secondary phone + enrichment
 *   profile + ISA qualification carry all move upward (nothing dropped at the hop).
 * - agentId MUST be agents.id (contacts.agent_id FK semantics per migration 111 —
 *   a users.id here makes the contact INVISIBLE to the agent's CRM via RLS).
 * - Do NOT copy internal pipeline fields (enrichment_status etc.).
 * - ONE CONVERSION (wave 159 QZ10, lane QM1): this is the ONLY lead→contact writer. lib/kernel/crm.ts convertLeadToContact
 *   (the lead desk's manual door) used to build its own lossy contact from five fields and asserted a TCPA consent the
 *   person never gave; it now converts through here (tombstone there). A duplicate retry or a concurrent converter gets
 *   the existing contact back (`reused`), never a second one. Consent is CARRIED, never created. A person who is ALREADY an
 *   active contact of the brokerage (the dedupe's named survivor, the same email, the same number) is LINKED, not duplicated:
 *   empty fields filled, every stop kept or made stricter, consent never adopted (`linkedExisting`). Each conversion is one
 *   agent_action_ledger row (LAW 5).
 * - ONE FIELD DICTIONARY: LEAD_CONTACT_FIELD_DICTIONARY (at the foot of this file) says what happens to every column of both tables.
 */

import { unverifyChangedMailing } from "@/lib/providers/mailing-cass-gate"
import { isLeadRejected, LEAD_REJECTED_REFUSAL } from "@/app/types/lead-management"
import { peopleDataProfileToContactColumns, HOUSEHOLD_FINANCIAL_CONTACT_COLUMNS } from '@/lib/lead-pipeline/enrichment-column-map'
import { mergeLifeEvents } from '@/lib/enrichment/life-event-vocabulary'
import { paidSourceFromPageUrl } from '@/lib/lead-assignment/paid-source-owner'
import { ENUM_VOCABULARIES, normalizeEnumValue } from '@/lib/data-steward/value-normalizer'
import { canonicalContactType, isStorableContactType, writableContactType, lifetimeTypeWriteVerdict, sphereTagWriteVerdict, isSpherePartner, CONTACT_INTENTS, LIFETIME_CUSTOMER_TYPE, LIFETIME_REVIEW_TAG, MET_IN_PERSON_ACTIVITY_TYPE, type ContactIntent, type ContactTypeChoice } from "@/lib/contact-types"
import { normalizeContactPersona } from "@/lib/campaigns/contact-sources"
import { pickUserOffice } from "@/lib/kernel/resolve-user-office"
import { withActionLedger } from "@/lib/kernel/action-ledger"

// TOMBSTONE: lib/contact-promotion/acquisition-cost.ts merged here (its one importer); this file is the survivor.
/**
 * lib/contact-promotion/acquisition-cost.ts
 *
 * THE LIVE half of the lead-cost formula whose PURE half is
 * lib/lead-pipeline/source-conversion-learning.ts::computeLeadAcquisitionCost.
 * Called once, at conversion (lib/contact-promotion/contact-creator.ts), to
 * resolve and WRITE `leads.acquisition_cost` (TENANT-paid only — lane 88B, below) before it is
 * carried onto the new contact — "...and where they came from for lead cost tracking" (owner
 * ruling, wave 65).
 *
 * THREE SOURCES, each read tenant-scoped and best-effort (a refused/absent
 * read degrades that part to null, never to a fabricated zero — see the pure
 * formula's header):
 *
 *   1. costPerRecord    — already on the lead row (leads.cost_per_record),
 *                          passed in, not re-fetched.
 *   2. enrichmentSpend   — SUM(vendor_usage_tracking.total_cost) booked for this
 *                          person before conversion: the lead_id column plus
 *                          the raw rows the lead came from
 *                          (request_metadata.rawRecordId). Writers name the
 *                          person through meterVendorSpend's `attribution`
 *                          (lane 87F); the one reader is
 *                          lib/lead-intelligence/person-spend.ts.
 *   3. campaignCostShare — the BROKERAGE-paid ad_campaigns.lifetime_budget under this
 *                          lead's campaign_attribution_id (ad_campaigns.marketing_campaign_id;
 *                          only the named ad when the click named one), split evenly across every
 *                          OTHER lead in the same brokerage sharing that same
 *                          campaign id. Best-effort and approximate by
 *                          construction (an even split, not a click-weighted
 *                          one) — there is no per-lead attribution column on
 *                          ad_campaigns to do better, and an approximate share
 *                          beats an omitted one for a campaign-sourced lead.
 *
 * WHO PAID (lane 88B, wave 88 — owner verbatim: "spend should be what the tenant spent for that
 * lead, not what was included in their subscription like raw lead acquisition, enrichment which are
 * platform paid."). Parts 1 and 2 are PLATFORM-paid (lib/providers/tenancy-matrix.ts: scrapers and
 * enrichment vendors are platform_metered); part 3 is the TENANT's own ad spend. So:
 *   acquisitionCost  = TENANT-paid only (computeLeadAcquisitionCost) — the figure written to
 *                      leads/contacts.acquisition_cost and shown on every tenant surface;
 *   platformPaidCost = raw acquisition + enrichment (computePlatformPaidLeadCost) — returned for the
 *                      caller's log / platform view, NEVER written onto the tenant's lead cost.
 * Until this lane the three were summed into acquisition_cost, and contact-creator fell back to
 * cost_per_record when it was null — both put the platform's bill on the tenant's lead.
 *
 * NEVER THROWS. A cost that cannot be resolved is a null part, not a broken
 * conversion — this runs inside createContactFromLead's critical path.
 */

interface AcquisitionCostInput {
  leadId: string
  brokerageId: string | null
  costPerRecord: number | null | undefined
  campaignAttributionId: string | null | undefined
  /** ad_campaigns.id the person's click named (lead.source_page_url) — the share is that row's budget only. */
  adCampaignId?: string | null
}

interface AcquisitionCostResult {
  /** TENANT-paid acquisition cost (lane 88B) — the only figure a tenant surface may show. */
  acquisitionCost: number | null
  /** PLATFORM-paid raw acquisition + enrichment — platform view only, never the tenant's lead cost. */
  platformPaidCost: number | null
  enrichmentSpend: number | null
  campaignCostShare: number | null
  warnings: string[]
}

export async function resolveLeadAcquisitionCost(
  supabase: any,
  input: AcquisitionCostInput,
): Promise<AcquisitionCostResult> {
  const warnings: string[] = []
  let enrichmentSpend: number | null = null
  let campaignCostShare: number | null = null

  // ── 1. Enrichment spend — every vendor_usage_tracking row booked for THIS person ─────
  // Lane 87F: was `.eq("lead_id", leadId)` alone, which saw only the $0 osint_free rows — no
  // meterVendorSpend booking ever set lead_id, and raw-stage spend (the PeopleData match bought before
  // the lead existed) was keyed on nothing. Now ONE reader (lib/lead-intelligence/person-spend.ts)
  // folds the lead_id column AND the raw rows this lead came from (request_metadata.rawRecordId).
  // Contact-keyed spend is AFTER conversion by definition and is not part of acquisition.
  try {
    const { resolvePersonRawRecordIds, readPersonVendorSpend } = await import("@/lib/lead-intelligence/person-spend")
    const lineage = await resolvePersonRawRecordIds(supabase, { leadIds: [input.leadId], brokerageId: input.brokerageId })
    warnings.push(...lineage.warnings.map((w) => `enrichment spend: ${w}`))
    const spend = await readPersonVendorSpend(supabase, {
      brokerageId: input.brokerageId, leadIds: [input.leadId], rawRecordIds: lineage.rawRecordIds, contactId: null,
    })
    warnings.push(...spend.warnings.map((w) => `enrichment spend not fully read: ${w}`))
    if (spend.rows.length > 0) {
      enrichmentSpend = Math.round(spend.rows.reduce((sum, r) => sum + r.costUsd, 0) * 100) / 100
    }
  } catch (e: any) {
    warnings.push(`enrichment spend read threw: ${e?.message ?? "unknown error"}`)
  }

  // ── 2. Campaign cost share — ad_campaigns.lifetime_budget ÷ leads sharing it ─
  if (input.campaignAttributionId && input.brokerageId) {
    try {
      // campaign_attribution_id is a marketing_campaigns id; the money is on the ad campaigns launched under it.
      const { data: ads, error: campaignError } = await supabase
        .from("ad_campaigns")
        .select("id, lifetime_budget, targeting_config")
        .eq("marketing_campaign_id", input.campaignAttributionId)
        .eq("brokerage_id", input.brokerageId)
      if (campaignError) {
        warnings.push(`campaign cost share not read (ad_campaigns): ${campaignError.message}`)
      } else {
        // WHO PAID: an agent's or a team's ad budget is never the brokerage's lead cost. A lifetime budget only — a daily-only
        // campaign has no derivable share and stays unresolved.
        const budget = ((ads ?? []) as Array<{ id: string; lifetime_budget: number | null; targeting_config: { payer?: { owner_type?: string } } | null }>)
          .filter((a) => (!input.adCampaignId || a.id === input.adCampaignId) && (a.targeting_config?.payer?.owner_type ?? "brokerage") === "brokerage")
          .reduce((sum, a) => sum + (typeof a.lifetime_budget === "number" && a.lifetime_budget > 0 ? a.lifetime_budget : 0), 0)
        if (budget > 0) {
          const { count, error: countError } = await supabase
            .from("leads")
            .select("id", { count: "exact", head: true })
            .eq("brokerage_id", input.brokerageId)
            .eq("campaign_attribution_id", input.campaignAttributionId)
          if (countError) {
            warnings.push(`campaign lead count not read: ${countError.message}`)
          } else {
            const denominator = Math.max(1, count ?? 1)
            campaignCostShare = Math.round((budget / denominator) * 100) / 100
          }
        }
      }
    } catch (e: any) {
      warnings.push(`campaign cost share read threw: ${e?.message ?? "unknown error"}`)
    }
  }

  const { computeLeadAcquisitionCost, computePlatformPaidLeadCost } = await import("@/lib/lead-pipeline/source-conversion-learning")
  const parts = { costPerRecord: input.costPerRecord, enrichmentSpend, campaignCostShare }
  const acquisitionCost = computeLeadAcquisitionCost(parts)
  const platformPaidCost = computePlatformPaidLeadCost(parts)

  return { acquisitionCost, platformPaidCost, enrichmentSpend, campaignCostShare, warnings }
}

// NOTE: `queueContactEnrichment` is imported DYNAMICALLY at its call site below,
// not statically at module scope. lib/enrichment/contact-enrichment-core.ts is
// `server-only` (it holds the service client and the paid PeopleData/OSINT
// clients), and a static import here would pull that into every module graph
// that reaches this file — including the plain `tsx` guard simulators, which are
// not a server component and crash on `server-only` at load. lib/kernel/crm.ts
// already used the dynamic form for exactly this reason; these call sites were
// the inconsistency. The queue call is best-effort and already awaited/voided,
// so deferring the import costs nothing.

export interface ContactCreationData {
  leadId: string
  lead: any
  /** agents.id of the assigned agent (NOT users.id). */
  agentId: string
  brokerageId: string
  /** WHO started this conversion — the action ledger row's actor (LAW 5). A seat's door names itself and passes the SESSION's
   *  user; absent = the AI ISA's automatic lanes (Engine 2 handleLeadAssigned, the booking door), which the ai_isa manager owns. */
  initiatedBy?: { door: string; userId?: string | null } | null
}

/** The promotion marker every converted contact's notes START with (the reuse probe and the intent-phrase rollup read it). */
const PROMOTION_MARKER = "Promoted from lead "

/** What a conversion returns. `reused` = this lead was already a contact (a duplicate retry, or a concurrent converter won):
 *  the contact named is the one that exists, nothing new was written. `carry.pending` names every person fact the conversion
 *  could not carry because its column is not on one of the two tables yet (owner SQL packets m1505–m1508). */
interface PendingCarry {
  /** `table.column` that does not exist yet (machine key — logs and guards, never shown to a person). */
  field: string
  /** The owner SQL packet that adds it. */
  packet: string
  /** Plain words for the kind of fact (shown to a person). */
  group: string
}
export interface ContactCreationResult {
  contactId?: string
  error?: string
  reused?: boolean
  carry?: { pending: PendingCarry[]; warnings: string[] }
  /** The person was ALREADY an active contact of this brokerage (the dedupe's named survivor, the same email, or the same
   *  number on either line): the lead was linked to that contact, only its EMPTY fields were filled (`filled` — the contact
   *  columns, machine keys for the ledger and the logs, never shown to a person), every stop kept or made stricter, and no
   *  consent adopted. */
  linkedExisting?: { matchedBy: "named duplicate" | "same email" | "same phone number"; filled: string[] }
  /** Wave 159 Dec 23 (lane ID): the identity verdict could not settle the person (lib/contact-pipeline/contact-capture.ts
   *  bestCaptureMatch said `ambiguous`) — a NEW contact was written and these candidate contacts (ids only) were recorded on it
   *  for review; nothing was merged. */
  identity?: { verdict: "ambiguous"; candidateIds: string[] }
}

/** Has this lead already become a contact? The lead's own link first (leads.contact_id), then the promotion marker (a contact
 *  written before the link landed). A refused read REFUSES the conversion: "could not check" must never read as "not yet". */
async function priorConversion(supabase: any, data: ContactCreationData): Promise<{ contactId: string | null; error?: string }> {
  const { data: row, error } = await supabase
    .from("leads").select("contact_id, status").eq("id", data.leadId).eq("brokerage_id", data.brokerageId).maybeSingle()
  if (error) return { contactId: null, error: `Could not confirm this lead is not already a contact: ${error.message}` }
  const linked = (row as { contact_id?: string | null } | null)?.contact_id ?? null
  if (linked) return { contactId: linked }
  // A rejected lead is closed: it is never turned into a contact (wave 159 QZ pass 11, lane YK).
  if (isLeadRejected((row as { status?: string | null } | null)?.status)) return { contactId: null, error: LEAD_REJECTED_REFUSAL }
  const { data: marked, error: markErr } = await supabase
    .from("contacts").select("id").eq("brokerage_id", data.brokerageId)
    .like("notes", `${PROMOTION_MARKER}${data.leadId}%`).limit(1).maybeSingle()
  if (markErr) return { contactId: null, error: `Could not confirm this lead is not already a contact: ${markErr.message}` }
  return { contactId: (marked as { id?: string } | null)?.id ?? null }
}

/** Link the lead to a contact ONLY IF nothing linked it first, and say who holds the link now. */
async function linkLeadToContact(
  supabase: any,
  data: ContactCreationData,
  contactId: string,
): Promise<{ winner: string | null; ours?: boolean; warning?: string }> {
  const now = new Date().toISOString()
  const { data: rows, error } = await supabase
    .from("leads")
    .update({ contact_id: contactId, converted_at: now, updated_at: now })
    .eq("id", data.leadId).eq("brokerage_id", data.brokerageId).is("contact_id", null)
    .select("id")
  if (error) return { winner: null, warning: `The lead was not linked to contact ${contactId} (the history carry stamps the link next): ${error.message}` }
  if (Array.isArray(rows) && rows.length === 1) return { winner: contactId, ours: true }
  const { data: row, error: readErr } = await supabase
    .from("leads").select("contact_id").eq("id", data.leadId).eq("brokerage_id", data.brokerageId).maybeSingle()
  if (readErr) return { winner: null, warning: `Could not read who holds lead ${data.leadId}'s link: ${readErr.message}` }
  const winner = (row as { contact_id?: string | null } | null)?.contact_id ?? null
  return winner ? { winner } : { winner: null, warning: `The link for lead ${data.leadId} matched no row — it was not linked to contact ${contactId}.` }
}

/**
 * The ISA qualified the lead by intent; that intent IS the contact type going
 * forward (canonical contact_type vocabulary): buyer / seller / both. 'both' is
 * 'both' since wave 149 (lane 149A, owner ruling 3 — intent is buyer | seller | both):
 * it used to collapse to 'buyer', so a dual-intent person woke only the Shopping
 * Agent until lib/kernel/dual-intent-linker.ts patched it after the fact. 'investor' maps to BUYER — owner ruling 2026-08-31, verbatim:
 * "investor is a persona and not a contact type" — the investing lands on
 * contact_persona='investor' (m589) via resolveContactPersona below, and m593
 * (APPLIED 2026-08-31) retired 'investor' from contacts_contact_type_check.
 */
export function motivationToContactType(m: string | null | undefined): string | null {
  if (!m) return null
  const lower = m.toLowerCase()
  // 'investor_landlord' is the scraped rental-listing motivation — a LANDLORD
  // is an owner the pipeline sourced as a potential SELLER of their rental
  // (lib/lead-pipeline/source-intent-map.ts: "landlord/investor SELLER
  // signal"). The old 'investor' contact_type flattened that side away; now the
  // side is seller and the investing rides contact_persona.
  if (lower.includes('landlord')) return 'seller'
  if (lower.includes('investor')) return 'buyer'
  if (lower.includes('seller')) return 'seller'
  if (lower.includes('both')) return 'both'
  if (lower.includes('buyer')) return 'buyer'
  return null
}

// Canonical contact_type vocabulary — the SINGLE source is the Data Steward's
// ENUM_VOCABULARIES (which mirrors the contacts_contact_type_check CHECK constraint).
// Any value NOT in this set is rejected by the database, so a contact insert with a
// non-canonical contact_type fails and the lead is never promoted (a silent drop).
export const CONTACT_TYPES = ENUM_VOCABULARIES.contact_type.canonical
export type ContactType = (typeof CONTACT_TYPES)[number]

/**
 * resolveContactType — the lead→contact type decision, guaranteed to return a
 * CANONICAL contact_type. motivation_type wins (qualified intent), then lead_type;
 * the final fallback runs lead_type through the Data Steward normalizer (exact +
 * synonym, e.g. 'fsbo'→'seller') and returns NULL when nothing resolves — a raw
 * lead_type of 'unknown' (a real pipeline value) becomes contact_type NULL ("intent
 * not yet known"), never the literal 'unknown' the CHECK constraint would reject.
 * Without this clamp, every unknown-intent scraped lead failed to convert.
 * TOMBSTONE (wave 149, lane 149A — owner ruling 3, m935): the fallback was 'prospect'.
 * A prospect is a PLATFORM person (platform_prospects), never a tenant contact's type,
 * and it stated no intent; NULL is the honest value and the CHECK admits it.
 */
export function resolveContactType(
  motivationType: string | null | undefined,
  leadType: string | null | undefined,
): ContactType | null {
  // WAVE 159 (lane CV — owner §3, 2026-12-22): a converting LEAD has no completed business with us — the verified-close
  // writers alone confer Lifetime Customer (lib/contact-types.ts lifetimeTypeWriteVerdict). A lead_type that SAYS "past
  // client" is a claim an import or a partner feed made, so it lands "not set" and leadClaimsLifetime below flags the row.
  const t = resolveContactTypeClaim(motivationType, leadType)
  return lifetimeTypeWriteVerdict({ requested: t as ContactTypeChoice | null, current: null }).type
}

/** PURE — did this lead's type CLAIM Lifetime Customer (which the conversion declines — no closed deal is on a lead)? */
function leadClaimsLifetime(motivationType: string | null | undefined, leadType: string | null | undefined): boolean {
  return resolveContactTypeClaim(motivationType, leadType) === LIFETIME_CUSTOMER_TYPE
}

/** The type the lead's own fields name, before the lifetime-evidence rule (resolveContactType applies it). */
function resolveContactTypeClaim(
  motivationType: string | null | undefined,
  leadType: string | null | undefined,
): ContactType | null {
  const fromMotivation = motivationToContactType(motivationType)
  if (fromMotivation) return fromMotivation as ContactType
  const fromLeadType = motivationToContactType(leadType)
  if (fromLeadType) return fromLeadType as ContactType

  // A RETIRED SPELLING IS MAPPED FORWARD, NOT CLAMPED TO THE DEFAULT.
  // `leads.lead_type` is free text and routinely arrives from an import or a partner
  // feed carrying `past_client` — a spelling m539 retired from contacts.contact_type.
  // Without this line the normalizer finds no canonical match and the clamp below
  // files a known past client as a fresh `prospect`, which is not a silent DROP but
  // is a silent DEMOTION: they lose the lifetime lane, the sphere roster and the
  // referral radar. canonicalContactType is the one place a retired spelling is
  // resolved (lib/contact-types.ts).
  // WAVE 159 (lane 159T, OC-14): a promoted Contact carries ONE OF THE FOUR types — the carried-forward / normalized
  // spelling goes through THE one mapping (writableContactType), so a lead_type of 'sphere' / 'vendor' / 'other' becomes
  // "not set" (NULL), never a fifth type. (A vendor never reaches this promoter: leads are consumer acquisition records.)
  const carriedForward = writableContactType(canonicalContactType(leadType))
  if (carriedForward) return carriedForward as ContactType

  const normalized = writableContactType(normalizeEnumValue('contact_type', leadType).value) as ContactType | null
  // FINAL CLAMP. The normalizer is the SAME vocabulary the CHECK enforces, but it is
  // reached through a synonym table that a future edit could widen, so the result is
  // re-tested against what the database will actually store before it is returned —
  // a value outside the CHECK is refused entirely (23514) and the lead is never
  // promoted at all.
  if (normalized && isStorableContactType(normalized)) return normalized
  return null
}

export async function createContactFromLead(
  supabase: any,
  data: ContactCreationData
): Promise<ContactCreationResult> {
  // LAW 5 (wave 159 QZ10 follow-up, lane QM1) — A CONVERSION LEAVES EVIDENCE. Every door's conversion is claimed → run → settled
  // on agent_action_ledger: who started it (the session's user at a seat's door; the ai_isa manager on the automatic lanes),
  // why, which lead, and what happened — a new contact, the lead linked to the contact the person already was (which one, by
  // what match, which empty fields were filled), or "already a contact". UNKEYED on purpose: the conversion's own once-only rule
  // is the compare-and-set link below, so a ledger that cannot write degrades to an unledgered conversion (said in the log by
  // the ledger) rather than refusing a qualified person their agent.
  const seat = data.initiatedBy ?? null
  return withActionLedger<ContactCreationResult>(
    {
      brokerageId: data.brokerageId,
      action: "lead.lifecycle.convert",
      actor: seat?.userId ? { type: "user", userId: seat.userId } : seat ? { type: "system" } : { type: "manager", managerKey: "ai_isa" },
      subject: { type: "lead", id: data.leadId },
      reasonCode: seat ? "HUMAN_REQUESTED" : null,
      reasonDetail: seat ? `converted by hand at the ${seat.door}${seat.userId ? "" : " (the session's user could not be resolved)"}` : "the AI ISA's automatic conversion of a qualified lead",
      riskClass: "LOW_RISK_WRITE",
      detail: { door: seat?.door ?? "automatic", agent_id: data.agentId },
    },
    async () => {
      const r = await convertLeadOnce(supabase, data)
      // Lane FX-C (owner ruling 4): a SPHERE partner a business-card scan linked to this lead closes out onto the contact.
      if (r.contactId && !r.error && !r.reused) await carryMetInPersonPartners(supabase, data, r)
      return r
    },
    {
      settle: (r) => r.error || !r.contactId
        ? { status: "failed", outcome: "conversion_refused", error: r.error ?? "no contact came back" }
        : {
            status: "executed",
            outcome: r.linkedExisting ? "linked_existing_contact" : r.reused ? "already_a_contact" : "contact_created",
            governancePatch: { conversion: { contact_id: r.contactId, matched_by: r.linkedExisting?.matchedBy ?? null, filled: r.linkedExisting?.filled ?? null, not_carried: (r.carry?.pending ?? []).map((p) => p.field), identity_review: r.identity ? { verdict: r.identity.verdict, candidate_ids: r.identity.candidateIds } : null } },
          },
      replay: (claim) => ({
        error: claim.kind === "refused"
          ? `The conversion was refused by the action ledger, so nothing was written: ${claim.error}`
          : `An identical conversion is already ${claim.kind === "in_flight" ? "in progress" : "recorded"} — not repeated.`,
      }),
    },
    { client: supabase },
  )
}

/**
 * LANE FX-C (owner ruling 4, "Link and flag owner") — AT CONVERSION, THE PARTNER A CARD SCAN LINKED TO THIS LEAD. The link is the
 * lead-timeline fact MET_IN_PERSON_ACTIVITY_TYPE (lib/referrals/referral-record.ts linkScannedCardToOpenLeads; metadata.partner_id),
 * read tenant-pinned. A SPHERE partner (isSpherePartner) is CLOSED OUT onto the contact through THE close carry
 * (lib/kernel/lifetime-conversion.ts carrySpherePartnerOntoContact — retired with a note naming the contact, the 'sphere' tag
 * carried), admitted by the intent the conversion records (the contact's buyer / seller / both). A PROFESSIONAL partner stays
 * linked and untouched (the brokerage's bench). NO assist credit: no referral row, no fee, no production. Best-effort: a refusal
 * is a carry warning, never a failed conversion.
 */
async function carryMetInPersonPartners(supabase: any, data: ContactCreationData, r: ContactCreationResult): Promise<void> {
  const warn = (w: string) => { if (r.carry) r.carry.warnings.push(w); else console.warn(`[createContactFromLead] ${w}`) }
  const { data: links, error: linkErr } = await supabase.from("activities").select("metadata")
    .eq("brokerage_id", data.brokerageId).eq("entity_type", "lead").eq("entity_id", data.leadId).eq("activity_type", MET_IN_PERSON_ACTIVITY_TYPE).limit(50)
  if (linkErr) { warn(`a business-card partner link could not be read (${linkErr.message}) — any linked sphere partner stays active`); return }
  const partnerIds = [...new Set(((links ?? []) as Array<{ metadata?: Record<string, unknown> | null }>).map((l) => String(l.metadata?.partner_id ?? "")).filter(Boolean))]
  if (partnerIds.length === 0) return
  const { data: partners, error: pErr } = await supabase.from("referral_partners").select("id, partner_type, notes, active")
    .eq("brokerage_id", data.brokerageId).in("id", partnerIds)
  if (pErr) { warn(`the linked partners could not be read (${pErr.message}) — they stay active`); return }
  const sphere = ((partners ?? []) as Array<{ id: string; partner_type?: string | null; notes?: string | null; active?: boolean | null }>)
    .filter((p) => isSpherePartner(p) && p.active === true)
  if (sphere.length === 0) return
  const { data: contact, error: cErr } = await supabase.from("contacts").select("id, tags, contact_type").eq("id", r.contactId).eq("brokerage_id", data.brokerageId).maybeSingle()
  if (cErr || !contact) { warn(`the contact could not be re-read for the sphere carry (${cErr?.message ?? "not found"}) — the linked sphere partner stays active`); return }
  const intent = (CONTACT_INTENTS as readonly string[]).includes(String((contact as { contact_type?: string | null }).contact_type ?? "")) ? ((contact as { contact_type: string }).contact_type as ContactIntent) : null
  const { carrySpherePartnerOntoContact } = await import("@/lib/kernel/lifetime-conversion")
  for (const p of sphere) {
    const step = await carrySpherePartnerOntoContact(supabase, {
      brokerageId: data.brokerageId, contact: contact as { id: string; tags?: unknown }, partner: { id: p.id, notes: p.notes ?? null },
      evidence: { statedIntent: intent },
      note: `${new Date().toISOString().slice(0, 10)}: the open lead they were linked to (met in person — business card scan) converted — now contact ${r.contactId}; the sphere relationship moved onto the contact. No referral or assist credit.`,
    })
    if (step.warning) warn(step.warning)
  }
}

async function convertLeadOnce(
  supabase: any,
  data: ContactCreationData
): Promise<ContactCreationResult> {

  // Z10 (wave 159, round Z, lane ZL) — A LEAD BELONGS TO ITS BROKERAGE. The contact is stamped `brokerage_id: data.brokerageId`,
  // and nothing checked that the lead being converted is THAT brokerage's: a caller holding tenant A's lead row and tenant B's id
  // promoted A's person into B's book — cross-tenant promotion with no transfer. The only lawful way a lead crosses tenants is the
  // platform's distribution (lib/platform/distribution-engine.ts distributePlatformLead stamps leads.brokerage_id first), so a
  // lead with no brokerage yet (a platform lead still parked) or another brokerage's is REFUSED here, before anything is written.
  const leadTenant = (data.lead as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!data.brokerageId || leadTenant !== data.brokerageId) {
    return {
      error: leadTenant
        ? "This lead belongs to another brokerage — it cannot become a contact here without a transfer."
        : "This lead has not been placed with a brokerage yet — it cannot become a contact until it is distributed.",
    }
  }

  try {
    // QZ10 (wave 159, round QZ, lane QM1) — ONE CONTACT PER LEAD, EVEN UNDER A DUPLICATE RETRY. A double click, a retried
    // request, or the manual desk and the automatic lane reaching the same lead made a second contact for one person: nothing
    // here asked whether the lead had already converted. The lead's link is read FRESH (never the row the caller holds) and
    // an existing contact is handed back as `reused`, with nothing written.
    const prior = await priorConversion(supabase, data)
    if (prior.error) return { error: prior.error }
    if (prior.contactId) {
      const relink = await linkLeadToContact(supabase, data, prior.contactId)
      return { contactId: prior.contactId, reused: true, carry: { pending: [], warnings: relink.warning ? [relink.warning] : [] } }
    }

    // LEAD-COST TRACKING (owner ruling, wave 65: "...where they came from for
    // lead cost tracking"). Resolved BEFORE the insert so the TENANT-paid figure
    // (lane 88B: the tenant's own campaign cost share — raw cost_per_record and
    // enrichment are platform-paid and stay off it) rides in contactData below,
    // same lossless-carry contract as every other field on this record. Best-effort: a resolution failure leaves acquisition_cost
    // null on the contact, never blocks the conversion.
    const acquisition = await resolveLeadAcquisitionCost(supabase, {
      leadId: data.leadId,
      brokerageId: data.brokerageId,
      costPerRecord: data.lead.cost_per_record ?? null,
      campaignAttributionId: data.lead.campaign_attribution_id ?? null,
      adCampaignId: paidSourceFromPageUrl((data.lead as { source_page_url?: string | null }).source_page_url)?.adCampaignId ?? null,
    })
    if (acquisition.warnings.length > 0) {
      console.warn(`[createContactFromLead] acquisition-cost warnings for lead ${data.leadId}:`, acquisition.warnings)
    }
    // WRITE IT ONTO THE LEAD (task: "write it onto the lead at promotion"),
    // best-effort and BEFORE the contact insert — the lead row still exists and
    // is not yet deactivated. A failure here is logged, never thrown: the
    // conversion must not fail because a cost figure could not be stamped.
    if (acquisition.acquisitionCost != null) {
      const { error: costWriteError } = await supabase
        .from("leads")
        .update({ acquisition_cost: acquisition.acquisitionCost })
        .eq("id", data.leadId)
      if (costWriteError) {
        console.warn(`[createContactFromLead] leads.acquisition_cost not written for ${data.leadId}: ${costWriteError.message}`)
      }
    }
    // The contact belongs to the assigned agent's OFFICE + TEAM, so resolve them from the agent and
    // stamp them on the contact. Without this every converted contact landed with location_id/team_id
    // = null, so any location/team-scoped contacts query (the command center, a location admin's CRM,
    // scoped reporting) silently excluded it even though its agent sits in that office. Best-effort —
    // a missing agent row just leaves them null (same as before).
    let agentLocationId: string | null = null
    let agentTeamId: string | null = null
    {
      const { data: agentRow, error: agentRowError } = await supabase
        .from("agents")
        .select("location_id, team_id, user_id")
        .eq("id", data.agentId)
        .maybeSingle()
      // Read, not swallowed (CLAUDE.md §3): a refused read leaves the scope null as before, but it is SAID — a converted
      // contact invisible to its office's scoped views must leave a trace.
      if (agentRowError) console.error(`[createContactFromLead] agent scope read refused for agent ${data.agentId} — location/team left null: ${agentRowError.message}`)
      // Z11 OFFICE TRANSFER (wave 159, round Z, lane ZL): the office a NEW contact is stamped with is the office its agent works
      // out of NOW — the person's office first, then the agent row's (the one precedence, pickUserOffice in
      // lib/kernel/resolve-user-office.ts). An office move pins users.location_id (lib/kernel/tenant-creation.ts placeSeat), so
      // reading only agents.location_id stamped every contact converted after a move with the OLD office.
      let userLocationId: string | null = null
      if (agentRow?.user_id) {
        const { data: u, error: uErr } = await supabase
          .from("users").select("location_id").eq("id", agentRow.user_id).eq("brokerage_id", data.brokerageId).maybeSingle()
        if (uErr) console.error(`[createContactFromLead] agent's office read refused for agent ${data.agentId} — using the agent row's office: ${uErr.message}`)
        userLocationId = (u as { location_id?: string | null } | null)?.location_id ?? null
      }
      agentLocationId = pickUserOffice(userLocationId, agentRow?.location_id ?? null).locationId
      agentTeamId = agentRow?.team_id ?? null
    }

    // Map lead data to contact schema.
    //
    // POLICY (owner's ruling: "all the same fields so data can be duplicated to the
    // new contact record without losing any history"): the DEFAULT IS COPY. Every
    // column that exists on BOTH `leads` and `contacts` is carried unless there is a
    // named reason not to. The four deliberate exceptions, each verified against
    // scripts/schema-snapshot.ts:
    //
    //   id             — the leads PK. Obviously not the contact's.
    //   contact_id     — `leads.contact_id` is an FK to contacts.id (migration 039
    //                    joins `l.contact_id = c.id`). `contacts.contact_id` is a
    //                    DIFFERENT column: the contact's own secondary uuid, never
    //                    equal to its `id`. Copying one into the other writes a
    //                    foreign PK into the new contact's secondary identity — the
    //                    exact two-uuid confusion that broke the unsubscribe endpoint.
    //   phone_digits   — trigger/generated on BOTH tables (m488 live-verified 428C9
    //                    "cannot insert a non-DEFAULT value into column phone_digits"
    //                    on leads; scripts/add-lead-id-to-copilot-plans.sql documents
    //                    the contacts one as trigger-controlled: "Inserts must NOT
    //                    include it directly"). Naming it would refuse the WHOLE
    //                    insert and kill the conversion.
    //   lifecycle_state— same column NAME, two different vocabularies. leads has a
    //                    CHECK of raw|unconsented|consented|isa_qualifying|assigned|
    //                    appointment|representation|long_term_nurture
    //                    (lib/lead-pipeline/lead-lifecycle.ts, read off the live DB);
    //                    contacts is written/filtered with new|nurturing|qualified|
    //                    lifetime_customer (app/actions/agent-public-profile.ts:72,
    //                    app/actions/ai-lead-scoring.ts:293). A raw copy poisons every
    //                    contact-side lifecycle filter. MAPPED to 'new' below instead —
    //                    left NULL, the contact was invisible to AI lead scoring.
    const contactData = {
      // Lead cost carried at conversion (m634, applied live 2026-09-15): the
      // TENANT-paid acquisition figure only. Lane 88B removed the
      // `?? data.lead.cost_per_record` fallback — cost_per_record is the
      // platform's scrape cost (owner: "not what was included in their
      // subscription like raw lead acquisition, enrichment which are platform
      // paid"); it still rides UNCHANGED below as cost_per_record, the platform
      // view's own column, so nothing is lost.
      acquisition_cost: acquisition.acquisitionCost ?? null,
      // Basic identity
      first_name: data.lead.first_name,
      last_name: data.lead.last_name,
      email: data.lead.email,
      phone: data.lead.phone,
      // Carry the secondary phone upward (leads -> contacts). Independently gateable so a
      // DNC/opt-out on one line never silently drops the other reachable number.
      phone_secondary: data.lead.phone_secondary ?? null,

      // Attribution — full source provenance moves upward, INCLUDING the first-touch
      // pair and the paid-acquisition ledger. Before this the contact kept only the
      // last-touch source triple, so "which campaign bought this client, and what did
      // the record cost" (lib/lead-pipeline/source-conversion-runner.ts's ROI question)
      // could only ever be answered from the lead side.
      source: data.lead.source || 'lead_promotion',
      source_family: data.lead.source_family ?? null,
      source_channel: data.lead.source_channel ?? null,
      source_subtype: data.lead.source_subtype ?? null,
      campaign_attribution_id: data.lead.campaign_attribution_id ?? null,
      cost_per_record:         data.lead.cost_per_record ?? null,
      // acquisition_cost is DELIBERATELY NOT in this bundle — see the isolated
      // best-effort UPDATE right after the insert below, and read why there.
      first_touch_channel:     data.lead.first_touch_channel ?? null,
      first_touched_at:        data.lead.first_touched_at ?? null,

      // Relationship context (agentId is agents.id — see ContactCreationData)
      agent_id: data.agentId,
      brokerage_id: data.brokerageId,
      // Office + team inherited from the assigned agent so the contact rolls up to the right
      // location/team in scoped reporting and the command center.
      location_id: agentLocationId,
      team_id: agentTeamId,

      // Contact type and persona — the ISA's qualified intent IS the contact type.
      // resolveContactType guarantees a CANONICAL value (the CHECK constraint rejects
      // anything else, which would silently fail the whole insert).
      contact_type: resolveContactType(data.lead.motivation_type, data.lead.lead_type),
      // The persona must be CANONICAL too — contacts_contact_persona_check (14
      // values since m589) refuses anything else and kills the WHOLE insert
      // (23514, §3). This used to write 'both' (a contact_type, never a persona)
      // and raw lead spellings ('motivated_seller', 'first_time_buyer') straight
      // through, every one a refused row. normalizeContactPersona maps drifted
      // spellings forward and answers NULL for a value that names no situation —
      // 'motivated_seller' included, deliberately: the persona says the
      // SITUATION (probate/divorce/foreclosure/expired/fsbo/senior name the
      // why), lead_temperature says the urgency, and the scraped signal record
      // keeps the fact. An 'investor'-intent lead gets the investor persona
      // (owner ruling — see motivationToContactType above).
      contact_persona:
        (data.lead.motivation_type ?? '').toLowerCase().includes('investor')
        || (data.lead.lead_type ?? '').toLowerCase() === 'investor'
          ? 'investor'
          : normalizeContactPersona(data.lead.contact_persona ?? data.lead.persona ?? null),

      // Intent indicators (if available). NOTE: `leads` has NO intent_score column
      // (verified against scripts/schema-snapshot.ts) — this read is always undefined
      // and the key is dropped before it reaches PostgREST. Left as-is rather than
      // silently aliasing lead_score into it: intent and qualification are different
      // scores and fabricating one from the other is worse than leaving it null.
      timeline: data.lead.timeline,
      intent_score: data.lead.intent_score,

      // Engagement history — the contact does NOT start blank. The last conversation,
      // the promised next touch and the temperature the ISA earned all move upward.
      // Dropping next_followup_at silently broke a commitment the ISA had already made.
      last_contacted_at:    data.lead.last_contacted_at ?? null,
      next_followup_at:     data.lead.next_followup_at ?? null,
      next_followup_reason: data.lead.next_followup_reason ?? null,
      lead_score:           data.lead.lead_score ?? null,
      // Same 3-band CHECK on BOTH tables (migration 058: hot|warm|cold), but a raw
      // copy of a stray 4-band value ('cool') is rejected and would refuse the whole
      // insert — so it goes through the Data Steward normalizer, which collapses it.
      lead_temperature:     normalizeEnumValue('lead_temperature', data.lead.lead_temperature).value,
      preferred_channel:    normalizeEnumValue('preferred_channel', data.lead.preferred_channel).value,
      // A lead that CLAIMED Lifetime Customer converts "not set" and is flagged for a person (wave 159, lane CV).
      // Lane SP (wave 159 Dec 22): a relationship tag (sphere / referral_partner) on the LEAD does not ride onto the contact — the
      // 'sphere' tag stands on a contact only with a recorded close (sphereTagWriteVerdict; the close carry adds it then). The
      // lead row keeps its own tags, so nothing is dropped. Every other tag rides as before.
      tags: leadClaimsLifetime(data.lead.motivation_type, data.lead.lead_type)
        ? [...new Set([...(Array.isArray(data.lead.tags) ? sphereTagWriteVerdict({ tags: data.lead.tags }).contactTags : []), LIFETIME_REVIEW_TAG])]
        : (Array.isArray(data.lead.tags) ? sphereTagWriteVerdict({ tags: data.lead.tags }).contactTags : (data.lead.tags ?? null)),
      // MAPPED, not copied — see the exceptions block above.
      lifecycle_state:      'new',

      // ISA qualification carry — the agent sees the FULL picture the moment the
      // contact lands in their CRM (budget, motivation, urgency, financing, the
      // handoff brief and the qualification score).
      budget_min: data.lead.budget_min ?? null,
      budget_max: data.lead.budget_max ?? null,
      motivation_type: data.lead.motivation_type ?? null,
      motivation_confidence: data.lead.motivation_confidence ?? null,
      urgency_level: data.lead.urgency_level ?? null,
      lender_status: data.lead.lender_status ?? null,
      qualification_summary: data.lead.qualification_summary ?? null,
      isa_handoff_brief: data.lead.isa_handoff_brief ?? null,
      isa_handoff_at: data.lead.isa_handoff_brief ? new Date().toISOString() : null,
      isa_qualification_score: data.lead.lead_score ?? null,

      // Address — carry BOTH the physical address and the MAILING address upward, faithfully.
      // A contact can own a property but not live there, so the mailing breakdown is kept
      // distinct from the physical address (raw/leads/contacts now share the same field set).
      address:                  data.lead.address ?? null,
      city:                     data.lead.city ?? null,
      state:                    data.lead.state ?? null,
      zip_code:                 data.lead.zip_code ?? data.lead.property_zip_code ?? null,
      mailing_address:          data.lead.mailing_address ?? null,
      mailing_address_source:   data.lead.mailing_address_source ?? null,
      mailing_address_verified: data.lead.mailing_address_verified ?? null,
      // CARRY THE WHEN, NOT JUST THE WHETHER. m511 added this column for the
      // reason its own title gives — a lead address could be verified forever
      // with no record of when. The flag above was already carried and this was
      // not, so a converted contact inherited `verified: true` with a NULL
      // timestamp: a claim that cannot be aged out, re-checked, or falsified.
      // That matters here specifically, because a verified mailing address is
      // one of the facts the conversion gate accepts as qualifying — inheriting
      // the verdict while dropping its date is how a stale verification becomes
      // permanent.
      mailing_address_verified_at: data.lead.mailing_address_verified_at ?? null,
      mailing_city:             data.lead.mailing_city ?? null,
      mailing_state:            data.lead.mailing_state ?? null,
      mailing_zip:              data.lead.mailing_zip ?? null,

      // Consent provenance — carry over what was captured during the lead phase. Faithful (no
      // fabricated consent) — converted contacts inherit exactly the consent state on the lead.
      //
      // TOMBSTONE (wave 150, lane 150PU — owner ruling 3 "consent never fabricated"; CONTRACT C8): this read
      // `tcpa_consent === true || ['web_form', 'qr_scan'].includes(source)` — a TCPA consent minted from a SOURCE NAME on a
      // lead whose row never recorded one. Since C8 (wave 147) a consented web form / QR submission becomes a CONTACT
      // through lib/contact-pipeline/contact-capture.ts captureConsentedContact, never a lead, so a LEAD carrying those
      // sources and no stamped flag is precisely one whose consent was NOT recorded. The contact inherits the lead's own
      // flag and nothing else; the consent ledger (contact_consent_events) is the record.
      tcpa_consent:
        data.lead.tcpa_consent === true,
      tcpa_consent_date:   data.lead.tcpa_consent_at ?? null,
      tcpa_consent_at:     data.lead.tcpa_consent_at ?? null,
      tcpa_consent_ip:     data.lead.tcpa_consent_ip ?? null,
      tcpa_consent_source: data.lead.tcpa_consent_source ?? null,
      tcpa_consent_text:   data.lead.tcpa_consent_text ?? null,

      // Suppression flags also carry forward so the contact never "loses" an opt-out at conversion.
      email_opt_out:        data.lead.email_opt_out        ?? false,
      sms_opt_out:          data.lead.sms_opt_out          ?? false,
      phone_opt_out:        data.lead.phone_opt_out        ?? false,
      direct_mail_opt_out:  data.lead.direct_mail_opt_out  ?? false,
      opted_out_at:         data.lead.opted_out_at         ?? null,
      // …and so do the REST of the suppression carriers. lib/lead-pipeline/lead-lifecycle.ts
      // names dnc_status and call_stop_flag as THE two suppression flags ("suppression is a
      // flag, not a state") — `dnc_status` was hardcoded `false` below and `call_stop_flag`
      // was not copied at all, so a lead who had said "do not call" became a contact the
      // dialer would happily call. The opt-out PROVENANCE moves too: which channels, why,
      // and who recorded it, otherwise the contact carries a suppression it cannot justify.
      dnc_status:           data.lead.dnc_status           ?? false,
      call_stop_flag:       data.lead.call_stop_flag       ?? false,
      ai_outreach_paused:   data.lead.ai_outreach_paused   ?? false,
      opt_out_channels:     data.lead.opt_out_channels     ?? null,
      opt_out_reason:       data.lead.opt_out_reason       ?? null,
      opt_out_source:       data.lead.opt_out_source       ?? null,

      // Enrichment — conserve everything PeopleData gave the lead so promotion is LOSSLESS.
      // The full payload travels as enrichment_profile (jsonb), and the demographic / financial /
      // social fields are ALSO promoted into the contacts first-class columns (age_range,
      // household_income, home_owner_status, occupation, education_level, social URLs, life_events,
      // peopledata_id, enriched_at, enrichment_source) so they're queryable on the contact, not
      // stranded in jsonb. Without this, an enriched lead lost its whole profile at promotion.
      //
      // The two columns leads ALSO carries first-class (m233 promotes only these two onto
      // leads) are seeded FIRST so the richer enrichment payload wins where it has a value
      // and the lead's own column fills the gap where it does not. Reversing the order
      // would let a stale lead column clobber a fresh PeopleData answer.
      home_owner_status: data.lead.home_owner_status ?? null,
      // WAVE 148 (148Z — lane 148F hand-off, C20): the lead's life events cross onto the contact through the ONE chronological
      // vocabulary (mergeLifeEvents — the same idiom the column map uses for the enrichment payload just below): the lead's array is
      // the STORED side of the merge (a spelling the map does not know is kept untouched — not ours to drop; only a prohibited token
      // goes, with its reason), never the incoming side (which drops what it cannot read): canonical
      // spellings, event/observed time, sequence + supersedes, prohibited tokens (health / pregnancy) dropped. It carried
      // the raw array across before, so a pre-C20 spelling or a prohibited token rode onto the contact unexamined.
      life_events:       Array.isArray(data.lead.life_events) && data.lead.life_events.length > 0
        ? (() => { const canon = mergeLifeEvents(data.lead.life_events as unknown[], [], { now: data.lead.last_enriched_at ?? new Date() }).events; return canon.length > 0 ? canon : null })()
        : null,
      ...peopleDataProfileToContactColumns(data.lead.enrichment_profile, {
        enrichedAt: data.lead.last_enriched_at ?? undefined,
      }),
      enrichment_profile:    data.lead.enrichment_profile ?? null,
      enrichment_confidence: data.lead.enrichment_confidence ?? null,
      last_enriched_at:      data.lead.last_enriched_at ?? null,
      equity_estimate:       data.lead.equity_estimate ?? null,
      email_verified:        data.lead.email_verified ?? null,

      // LOSSLESS SPECS — carry the property facts forward (raw → lead → contact); the scraped value
      // lands in the contact's canonical home_value_estimate column. Additive, never fabricated.
      beds:                data.lead.beds ?? null,
      baths:               data.lead.baths ?? null,
      sqft:                data.lead.sqft ?? null,
      property_type:       data.lead.property_type ?? null,
      home_value_estimate: data.lead.estimated_value ?? null,

      // Status. `contacts.status` is NOT a copy of `leads.status` — the two share a name
      // and nothing else (leads.status is the acquisition pipeline's own token set). A
      // freshly converted contact is by definition 'active', so it is set, not carried.
      status: 'active',
      isa_reengage_allowed: true,
      // dnc_status: carried from the lead — see the suppression block above.

      // Metadata. The lead's own notes are the human history on the record; overwriting
      // them with the promotion marker DELETED every note the ISA or an agent had left.
      // Marker stays FIRST (lib/analytics/intent-phrase-rollup.ts parses it, and the
      // promotion idempotency probe matches on it), lead notes follow. Same shape
      // lib/contact-pipeline/contact-capture.ts:208 already uses.
      notes: [`Promoted from lead ${data.leadId}`, (data.lead.notes ?? '').trim() || null]
        .filter(Boolean).join('\n'),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    // QZ10 — THE PENDING HALF OF THE DICTIONARY. Each person fact the dictionary lists as `pending` is carried LINE TO LINE
    // when the lead row holds it: the primary line's type / status / verification travel only onto the primary line, the
    // secondary line's only onto the secondary line — a permission or a verification is never moved from one number to the
    // other. A null is not written (contacts.phone_status is NOT NULL with a default, and "unknown" is not "no"). A fact whose
    // LEAD column does not exist yet (m1505 / m1508 not applied) is absent from the row and named in `pending`; a fact whose
    // CONTACT column does not exist yet (m1506 / m1507) is attempted only when the lead holds a value, and a refusal naming that
    // column (42703 / PGRST204) re-writes the contact without it and names it — the contact itself is never lost for it.
    const pending: PendingCarry[] = []
    const warnings: string[] = []
    const pendingContactCols: string[] = []
    const carried: Record<string, unknown> = {}
    for (const [col, p] of Object.entries(LEAD_CONTACT_FIELD_DICTIONARY.pending)) {
      const onLead = data.lead != null && Object.prototype.hasOwnProperty.call(data.lead, col)
      if (!onLead) {
        if (p.missing === "leads") pending.push({ field: `leads.${col}`, packet: p.packet, group: p.group })
        continue
      }
      const value = data.lead[col]
      if (value === null || value === undefined) continue
      carried[col] = value
      if (p.missing === "contacts") pendingContactCols.push(col)
    }

    // QZ10 follow-up (integrator, owner capability preserved) — THE PERSON MAY ALREADY BE A CONTACT. The manual door used to ride
    // the capture writer's dedupe, which merged a lead into the tenant's existing contact with the same email or phone; the one
    // conversion keeps that: an ACTIVE contact of THIS brokerage that the dedupe named (leads.duplicate_of_contact_id), or that
    // holds the same email, or the same number on either line, is a CANDIDATE, and THE identity verdict decides whether it is the
    // one the lead becomes (wave 159 Dec 23, lane ID — a spouse on the household phone is someone else; see findExistingContact).
    // A refused match read REFUSES the conversion ("could not check" is never "no match").
    const match = await findExistingContact(supabase, data)
    if (match.error) return { error: match.error }
    if (match.own) {
      const relink = await linkLeadToContact(supabase, data, match.own)
      return { contactId: match.own, reused: true, carry: { pending: [], warnings: relink.warning ? [relink.warning] : [] } }
    }
    if (match.row) return await linkLeadToExistingContact(supabase, data, match, { ...contactData, ...carried }, pending)

    // tenant anchor (scope burn-down): pin the insert to the promoting lead's
    // brokerage at the call site (contactData carries the same value).
    let payload: Record<string, unknown> = { ...contactData, ...carried, brokerage_id: data.brokerageId }
    let contact: { id: string } | null = null
    for (let attempt = 0; attempt <= pendingContactCols.length; attempt++) {
      const { data: row, error } = await supabase
        .from("contacts")
        // The tenant pin is written AT the insert (not only inside `payload`): a column dropped on retry can never be this one.
        .insert({ ...payload, brokerage_id: data.brokerageId })
        .select()
        .single()
      if (!error) { contact = row; break }
      const message = String(error.message ?? "")
      const absentColumnRefusal = error.code ? ["42703", "PGRST204"].includes(String(error.code)) : /does not exist|schema cache/.test(message)
      const absentContactColumn = absentColumnRefusal ? pendingContactCols.find((c) => c in payload && message.includes(c)) : undefined
      if (!absentContactColumn) throw new Error(`Failed to create contact: ${message}`)
      const p = LEAD_CONTACT_FIELD_DICTIONARY.pending[absentContactColumn as keyof typeof LEAD_CONTACT_FIELD_DICTIONARY.pending]
      pending.push({ field: `contacts.${absentContactColumn}`, packet: p.packet, group: p.group })
      const { [absentContactColumn]: _dropped, ...rest } = payload
      payload = rest
    }
    if (!contact) throw new Error("Failed to create contact: no row came back")

    // QZ10 — THE LINK IS THE COMMIT POINT. The lead is linked to this contact only if no other conversion linked it first
    // (`contact_id IS NULL` in the same UPDATE, rows counted — CLAUDE.md §3: an UPDATE that matches nothing also resolves).
    // Two conversions racing for one lead both insert; exactly one link lands. The loser removes the contact it just wrote
    // (counted) and hands back the winner's, so one person is one contact.
    const link = await linkLeadToContact(supabase, data, contact.id)
    if (link.warning) warnings.push(link.warning)
    if (link.winner && link.winner !== contact.id) {
      const { data: removed, error: removeErr } = await supabase
        .from("contacts").delete().eq("id", contact.id).eq("brokerage_id", data.brokerageId).select("id")
      if (removeErr || !Array.isArray(removed) || removed.length !== 1) {
        warnings.push(
          `A second contact (${contact.id}) was written for lead ${data.leadId} while another conversion linked it to ${link.winner}, ` +
            `and it could not be removed: ${removeErr?.message ?? `the delete matched ${Array.isArray(removed) ? removed.length : 0} rows`}.`,
        )
      }
      for (const w of warnings) console.error(`[createContactFromLead] ${w}`)
      return { contactId: link.winner, reused: true, carry: { pending: [], warnings } }
    }
    if (pending.length > 0) {
      console.warn(`[createContactFromLead] lead ${data.leadId}: not carried until the owner packets are applied — ${pending.map((p) => `${p.field} (${p.packet})`).join(", ")}`)
    }

    // acquisition_cost — an ISOLATED best-effort UPDATE, deliberately NOT part
    // of the insert above. `contacts.acquisition_cost` is m634, applied live 2026-09-15 — was WRITTEN NOT
    // APPLIED (supabase/migrations/m634-lead-acquisition-cost.sql) — until the
    // integrator applies it, naming this column inside the main insert would
    // be PGRST204-refused WHOLE (CLAUDE.md §3: "an INSERT naming an absent
    // column is refused entirely, not most of the row"), which would break
    // EVERY lead promotion the moment this lane's code shipped. Isolating it
    // here means a pre-migration refusal costs exactly one field, logged, and
    // never the contact itself. Once m632 lands this starts succeeding with no
    // code change. [Lane 88B: the cost_per_record fallback described next is
    // RETIRED — see acquisition_cost in contactData above.] Falls back to cost_per_record when the richer figure is
    // unknown, so the contact never carries LESS cost information than the
    // lead already had.
    // TOMBSTONE (wave 65 integration): the isolated post-insert
    // `.update({ acquisition_cost })` that stood here was the PRE-m634 safety.
    // m634 is APPLIED LIVE (2026-09-15), so acquisition_cost now rides in the
    // contactData bundle above like every other carried lead column — one
    // insert, one refusal path, and the carry proof counts it as DECIDED.

    // ENRICH AS SOON AS THE CONTACT COMES IN (owner's ruling). This is THE
    // lead->contact converter and it emits no CONTACT_CREATED, so a promoted
    // lead reached no enrichment lane at all. The lead already carries an
    // enrichment profile, which is why this queues rather than forces: the
    // freshness check inside queueContactEnrichment consults BOTH enrichment
    // stamps and will skip a contact the lead pipeline enriched recently, so a
    // promotion does not re-buy a record we just paid for. Voided — a promotion
    // must never fail because of enrichment.
    void import("@/lib/enrichment/contact-enrichment-core")
      .then((m) =>
        m.queueContactEnrichment({
          contactId: contact.id,
          brokerageId: data.brokerageId,
          triggerType: "lead_promotion",
        }),
      )
      .catch(() => {})

    // WAVE 159 DEC 23 (lane ID) — AN UNSETTLED IDENTITY: the verdict could not say whether this lead's person is one of the
    // tenant's contacts, so the person got their OWN contact above (never merged into a household member's) and the candidate
    // link is recorded for the Data Steward (ids only — never another person's details). No other lead is touched.
    if (match.identityHeld) {
      const { recordIdentityReview } = await import("@/lib/contact-pipeline/contact-capture")
      const review = await recordIdentityReview(supabase, {
        brokerageId: data.brokerageId, entity: { type: "contact", id: contact.id }, verdict: "ambiguous",
        reasons: match.identityHeld.reasons, candidates: match.identityHeld.candidateIds.map((id) => ({ type: "contact" as const, id })),
        source: "lead_promotion",
      })
      warnings.push(...review.warnings)
    }

    return { contactId: contact.id, reused: false, carry: { pending, warnings }, ...(match.identityHeld ? { identity: { verdict: "ambiguous" as const, candidateIds: match.identityHeld.candidateIds } } : {}) }

  } catch (error: any) {
    console.error("[createContactFromLead] Error:", error)
    return {
      error: error.message || "Failed to create contact"
    }
  }
}

// ─── THE PERSON WHO IS ALREADY A CONTACT (wave 159 QZ10 follow-up, lane QM1) ────────────────────────────────────────────────
// Capability carried over from the manual door's old route (lib/contact-pipeline/contact-capture.ts captureContact's dedupe
// merge): a lead whose person is already an active contact of the brokerage is LINKED to that contact. The contact keeps every
// value it holds; only empty fields are filled from the lead; a stop (opt-out, do-not-call, call stop) on EITHER record stays —
// the stricter of the two always wins and nothing is cleared; consent is never adopted, upgraded or overwritten.

/** A contact no longer worked is never the record a lead becomes (contacts_status_check's closed states). */
const CLOSED_CONTACT_STATUSES = new Set(["archived", "deleted", "inactive"])
/** The digits of a telephone number. */
const phoneDigitsOf = (v: unknown): string => String(v ?? "").replace(/\D/g, "")
/** The ten digits of a North American number ("" when the value is not one). */
const tenOf = (v: unknown): string => { const d = phoneDigitsOf(v); const t = d.length === 11 && d.startsWith("1") ? d.slice(1) : d; return t.length === 10 ? t : "" }
/** The key two numbers are compared on: the ten digits, or every digit for a number that is not North American. */
const lineKey = (v: unknown): string => tenOf(v) || phoneDigitsOf(v)
/** The spellings a stored number is commonly written in: contacts.phone_secondary has no digits column, so it is asked as text. */
function phoneSpellings(raw: unknown): string[] {
  const t = tenOf(raw)
  if (!t) return String(raw ?? "").trim() ? [String(raw).trim()] : []
  const [a, b, c] = [t.slice(0, 3), t.slice(3, 6), t.slice(6)]
  return [...new Set([String(raw).trim(), t, `1${t}`, `+1${t}`, `${a}-${b}-${c}`, `(${a}) ${b}-${c}`, `(${a})${b}-${c}`, `${a}.${b}.${c}`, `${a} ${b} ${c}`,
    `1-${a}-${b}-${c}`, `+1-${a}-${b}-${c}`, `+1 ${a} ${b} ${c}`, `+1 (${a}) ${b}-${c}`, `+1 ${a}-${b}-${c}`, `1 (${a}) ${b}-${c}`, `+1.${a}.${b}.${c}`])]
}
const isEmptyValue = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0) ||
  (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0)

type ContactMatch = {
  error?: string; own?: string; row?: Record<string, any>; matchedBy?: NonNullable<ContactCreationResult["linkedExisting"]>["matchedBy"]
  /** THE VERDICT could not settle who this is (two plausible contacts, a shared e-mail under another first name, a shared phone
   *  with nothing to corroborate it): a NEW contact is written and the candidate link recorded — nothing merged, nothing closed. */
  identityHeld?: { reasons: string[]; candidateIds: string[] }
}

/** The stops a merge OR's together — an opt-out, do-not-call or call stop on EITHER record stays; nothing is ever cleared. */
const STOP_FLAGS = ["email_opt_out", "sms_opt_out", "phone_opt_out", "direct_mail_opt_out", "dnc_status", "call_stop_flag", "ai_outreach_paused"] as const
/** One telephone line's columns (the same names on a lead once m1505 lands, and on a contact — m202 gates the second line on its own). */
const LINE_COLUMNS = {
  primary: { number: "phone", type: "phone_type", status: "phone_status", verified: "phone_verified", validatedAt: "phone_validated_at", verificationDate: "phone_verification_date", dncVerifiedAt: "dnc_verified_at", dnc: "dnc_status", optOut: "phone_opt_out" },
  secondary: { number: "phone_secondary", type: "phone_secondary_type", status: "phone_secondary_status", verified: "phone_secondary_verified", dnc: "phone_secondary_dnc_status", optOut: "phone_secondary_opt_out" },
} as const
/** Plain words for the identity fields a kept-versus-seen difference is reported on (the agent reads the note). */
const KEPT_LABELS: Record<string, string> = { first_name: "first name", last_name: "last name", email: "email", address: "address", city: "city", zip_code: "ZIP code", mailing_address: "mailing address" }

/** What linking a lead to an existing contact writes on that contact: fill-if-empty, stops stricter, consent untouched. */
function planLinkToExisting(
  c: Record<string, any>, incoming: Record<string, unknown>, lead: Record<string, any>, pendingIn: PendingCarry[],
  matchedBy: string, now: string,
): { patch: Record<string, unknown>; filled: string[]; pending: PendingCarry[] } {
  const patch: Record<string, unknown> = {}
  const filled: string[] = []
  const kept: string[] = []
  const pending = [...pendingIn]
  const cur = (k: string): unknown => (k in patch ? patch[k] : c[k])
  const fill = (k: string, v: unknown) => {
    if (isEmptyValue(v)) return
    if (!isEmptyValue(cur(k))) {
      if (KEPT_LABELS[k] && String(cur(k)).trim().toLowerCase() !== String(v).trim().toLowerCase()) kept.push(`the ${KEPT_LABELS[k]} "${cur(k)}" (the lead said "${v}")`)
      return
    }
    patch[k] = v
    filled.push(k)
  }
  const consent = (k: string) => /^tcpa_|consent/.test(k)
  const stopKeys = new Set<string>([...STOP_FLAGS, "opted_out_at", "opt_out_channels", "opt_out_reason", "opt_out_source"])
  const lineKeys = new Set<string>(Object.values(LINE_COLUMNS).flatMap((l) => Object.values(l) as string[]))
  const never = new Set(["id", "contact_id", "brokerage_id", "created_at", "updated_at", "status", "lifecycle_state", "notes", "isa_reengage_allowed", "agent_id", "location_id", "team_id"])
  const pendingDict = LEAD_CONTACT_FIELD_DICTIONARY.pending as Record<string, { missing: string; packet: string; group: string }>
  // 1. Every other carried fact: only where the contact holds nothing.
  for (const [k, v] of Object.entries(incoming)) {
    if (never.has(k) || consent(k) || stopKeys.has(k) || lineKeys.has(k)) continue
    const p = pendingDict[k]
    if (p?.missing === "contacts" && !(k in c)) { if (!isEmptyValue(v)) pending.push({ field: `contacts.${k}`, packet: p.packet, group: p.group }); continue }
    fill(k, v)
  }
  // 2. The owner only when the contact has none (the agent, and that agent's office and team, as one).
  if (isEmptyValue(c.agent_id)) for (const k of ["agent_id", "location_id", "team_id"]) fill(k, incoming[k])
  // 3. Stops: the stricter of the two records wins, and nothing is cleared.
  for (const k of STOP_FLAGS) if (incoming[k] === true && c[k] !== true) { patch[k] = true; filled.push(k) }
  const priorChannels = Array.isArray(c.opt_out_channels) ? (c.opt_out_channels as unknown[]) : []
  const channels = [...new Set([...priorChannels, ...(Array.isArray(incoming.opt_out_channels) ? (incoming.opt_out_channels as unknown[]) : [])])]
  if (channels.length > priorChannels.length) { patch.opt_out_channels = channels; filled.push("opt_out_channels") }
  for (const k of ["opted_out_at", "opt_out_reason", "opt_out_source"]) fill(k, incoming[k])
  // 4. Each of the lead's numbers lands on the contact line that holds the same number (or an empty line); its facts go ONLY
  //    to that line — a verification or a permission never moves from one number to another — and its stops make that line stricter.
  for (const side of ["primary", "secondary"] as const) {
    const L = LINE_COLUMNS[side] as Record<string, string>
    const num = lead[L.number]
    const key = lineKey(num)
    if (!key) continue
    let target: "primary" | "secondary" | null = key === lineKey(cur("phone")) ? "primary" : key === lineKey(cur("phone_secondary")) ? "secondary" : null
    if (!target) {
      if (isEmptyValue(cur("phone"))) { patch.phone = num; filled.push("phone"); target = "primary" }
      else if (isEmptyValue(cur("phone_secondary"))) { patch.phone_secondary = num; filled.push("phone_secondary"); target = "secondary" }
      else { kept.push(`both of this record's phone lines (the lead's number ${num} was not added)`); continue }
    }
    const T = LINE_COLUMNS[target] as Record<string, string>
    for (const f of ["type", "status", "verified", "validatedAt", "verificationDate", "dncVerifiedAt"]) if (L[f] && T[f] && L[f] in lead) fill(T[f], lead[L[f]])
    for (const f of ["dnc", "optOut"]) if (lead[L[f]] === true && cur(T[f]) !== true) { patch[T[f]] = true; filled.push(T[f]) }
  }
  // 5. Provenance on the record the agent reads: when, why this record, what changed, what was kept, and that consent was not adopted.
  const consentNote = incoming.tcpa_consent === true && c.tcpa_consent !== true ? " The lead's consent record was not adopted; this contact's own consent stands." : ""
  const leadNotes = String(lead.notes ?? "").trim()
  const why = matchedBy === "named duplicate" ? "the duplicate check named this record" : matchedBy === "same email" ? "same email address" : matchedBy
  const line = `Linked from a lead on ${now.slice(0, 10)} (${why}): ` +
    `${filled.length ? `filled ${filled.length} empty field${filled.length === 1 ? "" : "s"}` : "no empty field to fill"}; nothing on this record was overwritten.` +
    `${kept.length ? ` Kept ${kept.join("; ")}.` : ""}${consentNote}`
  const priorNotes = String(c.notes ?? "")
  patch.notes = [priorNotes.trim() || null, line, leadNotes && !priorNotes.includes(leadNotes) ? `From the lead: ${leadNotes}` : null].filter(Boolean).join("\n")
  patch.updated_at = now
  // The lead's verification describes the LEAD's address: it travels only with that address, unchanged (wave 160 TZC). A contact
  // that ends up holding a different one does not take it; one that was filled with the lead's address takes it along.
  const MAILING = ["mailing_address", "mailing_city", "mailing_state", "mailing_zip"]
  const carried = !MAILING.some((k) => String(cur(k) ?? "").trim().toLowerCase() !== String(incoming[k] ?? "").trim().toLowerCase())
  const verdict = ["mailing_address_verified", "mailing_address_verified_at", "mailing_address_source"]
  if (!carried) for (const k of verdict) delete patch[k]
  else if (MAILING.some((k) => filled.includes(k)) && typeof incoming.mailing_address_verified === "boolean") for (const k of verdict) patch[k] = incoming[k] ?? null
  const written = unverifyChangedMailing(c, patch)
  return { patch: written, filled: filled.filter((k) => k in written), pending }
}

/** Link the lead to the contact its person already is: the link FIRST (the same compare-and-set as a new contact's — the commit
 *  point), then the fill on the contact (tenant-pinned, rows counted). A refused fill UNDOES the link, so a lead is either linked
 *  with its facts carried or left as it was — never linked to a record its facts never reached. */
async function linkLeadToExistingContact(
  supabase: any, data: ContactCreationData, match: ContactMatch, incoming: Record<string, unknown>, pendingIn: PendingCarry[],
): Promise<ContactCreationResult> {
  const c = match.row as Record<string, any>
  const link = await linkLeadToContact(supabase, data, c.id as string)
  if (!link.winner) return { error: `This person is already a contact here, but the lead could not be linked to that record, so nothing changed: ${link.warning ?? "no link"}` }
  // Another conversion linked this lead first (to this record or another): theirs stands, and nothing is written twice.
  if (link.winner !== c.id || !link.ours) return { contactId: link.winner, reused: true, carry: { pending: [], warnings: link.warning ? [link.warning] : [] } }
  const now = new Date().toISOString()
  const plan = planLinkToExisting(c, incoming, (data.lead ?? {}) as Record<string, any>, pendingIn, match.matchedBy ?? "same person", now)
  const { data: rows, error } = await supabase.from("contacts").update(plan.patch).eq("id", c.id).eq("brokerage_id", data.brokerageId).select("id")
  if (error || !Array.isArray(rows) || rows.length !== 1) {
    const why = error?.message ?? `the update matched ${Array.isArray(rows) ? rows.length : 0} rows`
    const { data: undone, error: undoErr } = await supabase.from("leads").update({ contact_id: null, converted_at: null, updated_at: now })
      .eq("id", data.leadId).eq("brokerage_id", data.brokerageId).eq("contact_id", c.id).select("id")
    const unlinked = !undoErr && Array.isArray(undone) && undone.length === 1
    return {
      error: `This person is already a contact here, but that record could not be updated (${why}) — ` +
        (unlinked ? "the lead was left unconverted, so nothing changed." : `and the lead's link to it could not be undone (${undoErr?.message ?? "the undo matched no row"}).`),
    }
  }
  return { contactId: c.id as string, reused: false, linkedExisting: { matchedBy: match.matchedBy ?? "same email", filled: plan.filled }, carry: { pending: plan.pending, warnings: [] } }
}

/**
 * The tenant's ACTIVE contact this lead's person already is. CANDIDATES are retrieved as before — the dedupe's named survivor
 * (leads.duplicate_of_contact_id), the same email (case-folded), the same number on either line of either record — but a shared
 * key is no longer the answer. Every read is pinned to THIS brokerage — a contact in another tenant is never a candidate. A
 * candidate that is this lead's OWN promoted contact (a concurrent converter wrote it) comes back as `own`. A refused read is an
 * error (unresolved — nothing is converted).
 *
 * WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect") — THE DECISION IS THE VERDICT.
 * TOMBSTONE: the old decision ("the first eligible candidate, oldest first") linked a lead to the oldest contact sharing its email
 * OR either phone with NO name check — a spouse's lead on the household phone became the other spouse's contact, and her lead
 * was closed onto his record. The survivor is lib/contact-pipeline/contact-capture.ts bestCaptureMatch (the one same-person
 * verdict every form, import, card scan, staff add and referral already uses), asked over the eligible candidates with the
 * lead's person (first/last name, email, phone, phone_secondary):
 *   match → that contact (matchedBy "same email" when the e-mail is shared, else "same phone number");
 *   new → a new contact; ambiguous → a NEW contact with the candidate link recorded (recordIdentityReview); unresolved → refused.
 * THE NAMED DUPLICATE (leads.duplicate_of_contact_id) still wins outright — the dedupe already decided it — UNLESS the verdict's
 * own first-name rule says it is someone else (identityNamesConflict): the pipeline that wrote that column scored names fuzzily,
 * so a named record under a DIFFERENT first name is not honoured and the full verdict decides instead.
 */
async function findExistingContact(supabase: any, data: ContactCreationData): Promise<ContactMatch> {
  const lead = (data.lead ?? {}) as Record<string, any>
  const base = () => supabase.from("contacts").select("*").eq("brokerage_id", data.brokerageId).is("deleted_at", null)
  const email = String(lead.email ?? "").trim().toLowerCase()
  const keys = [...new Set([lead.phone, lead.phone_secondary].map(lineKey).filter(Boolean))]
  const named = typeof lead.duplicate_of_contact_id === "string" && lead.duplicate_of_contact_id.trim() ? lead.duplicate_of_contact_id.trim() : null
  const reads: Array<{ by: NonNullable<ContactMatch["matchedBy"]>; q: any }> = []
  if (named) reads.push({ by: "named duplicate", q: base().eq("id", named) })
  if (email.includes("@")) reads.push({ by: "same email", q: base().ilike("email", email.replace(/[\\%_]/g, (ch) => `\\${ch}`)) })
  if (keys.length) {
    reads.push({ by: "same phone number", q: base().in("phone_digits", [...new Set(keys.flatMap((k) => (k.length === 10 ? [k, `1${k}`] : [k])))]) })
    reads.push({ by: "same phone number", q: base().in("phone_secondary", [...new Set([lead.phone, lead.phone_secondary].flatMap(phoneSpellings))]) })
  }
  const found: Array<{ by: NonNullable<ContactMatch["matchedBy"]>; row: Record<string, any> }> = []
  for (const r of reads) {
    const { data: rows, error } = await r.q.order("created_at", { ascending: true }).limit(10)
    if (error) return { error: `Could not check whether this person is already a contact here, so nothing was converted: ${error.message}` }
    for (const row of (rows ?? []) as Array<Record<string, any>>) if (row?.id && row.brokerage_id === data.brokerageId) found.push({ by: r.by, row })
  }
  const own = found.find((f) => typeof f.row.notes === "string" && f.row.notes.startsWith(`${PROMOTION_MARKER}${data.leadId}`))
  if (own) return { own: own.row.id as string }
  const eligible = new Map<string, { by: NonNullable<ContactMatch["matchedBy"]>; row: Record<string, any> }>()
  for (const f of found) {
    const row = f.row
    // A vendor is not a consumer contact, so a lead never merges into one. Since m1361 (applied live 2026-12-16, ledger
    // 20261216034048) contacts.contact_type cannot hold "vendor": m1361 cleared a vendor row's type and tagged it
    // 'vendor_review' (the row is kept — it may anchor messages or documents). The tag is now what marks a vendor row.
    const vendorRow = Array.isArray(row.tags) && row.tags.includes("vendor_review")
    if (row.deleted_at || row.privacy_anonymized_at || CLOSED_CONTACT_STATUSES.has(String(row.status ?? "")) || vendorRow) continue
    // Re-checked on the row itself: phone_digits is generated and its exact spelling is not the read's to know.
    if (f.by === "same email" && String(row.email ?? "").trim().toLowerCase() !== email) continue
    if (f.by === "same phone number" && !keys.some((k) => k === lineKey(row.phone) || k === lineKey(row.phone_secondary))) continue
    const id = String(row.id)
    if (!eligible.has(id) || f.by === "named duplicate") eligible.set(id, { by: f.by, row })
  }
  if (eligible.size === 0) return {}
  // THE VERDICT (see the header): the lead's own person, judged by the one same-person decision.
  const { bestCaptureMatch, identityNamesConflict } = await import("@/lib/contact-pipeline/contact-capture")
  const person = { first_name: lead.first_name ?? null, last_name: lead.last_name ?? null, email: lead.email ?? null, phone: lead.phone ?? null, phone_secondary: lead.phone_secondary ?? null }
  const namedHit = [...eligible.values()].find((f) => f.by === "named duplicate")
  if (namedHit && !identityNamesConflict(person, namedHit.row)) return { row: namedHit.row, matchedBy: "named duplicate" }
  const verdict = bestCaptureMatch([...eligible.values()].map((f) => f.row), person)
  if (verdict.verdict === "match" && verdict.id && eligible.has(verdict.id)) {
    return { row: eligible.get(verdict.id)!.row, matchedBy: verdict.reasons.includes("email_same") ? "same email" : "same phone number" }
  }
  if (verdict.verdict === "ambiguous") return { identityHeld: { reasons: verdict.reasons, candidateIds: verdict.candidateIds } }
  return {}
}

// ─── THE LEAD↔CONTACT FIELD DICTIONARY (wave 159 QZ10, lane QM1) ─────────────────────────────────────────────────────────
// Reference data, kept below the converter that reads it: createContactFromLead consults it at call time (the pending carry),
// never while the module loads, and the converter's own field-by-field mapping above stays the first thing a reader meets.
/**
 * THE LEAD↔CONTACT FIELD DICTIONARY (wave 159, round QZ, lane QM1 — gate QZ10; Data Steward owned).
 *
 * Owner: "fields in contact needs to be in leads and vise versa". This is the ONE place that says, for every column of
 * `leads` and every column of `contacts`, what a conversion does with it. A PERSON FACT (who they are, how to reach them on
 * which line, what they agreed to, where they came from, what they want) must exist on BOTH tables, so nothing a lead
 * learned is lost at the hop and nothing a contact knows is unknowable on a lead. Where today's schema holds a person fact
 * on one side only, it is listed under `pending` with the owner SQL packet that adds the missing side; until that packet is
 * applied the conversion carries what exists and NAMES what it could not carry (`carry.pending` on the result).
 * What stays one-sided is not a person fact: the acquisition pipeline's own state (lead side) and the client relationship's
 * state (contact side), each named below with its reason. scripts/wave159-qm1-guard.ts holds this against
 * scripts/schema-snapshot.ts: every column of both tables sits in exactly one bucket.
 */
export const LEAD_CONTACT_FIELD_DICTIONARY = {
  /** Live on BOTH tables. Value: the group, and how the conversion carries it (copy unless named). */
  shared: {
    first_name: "identity", last_name: "identity",
    phone: "telephone", phone_secondary: "telephone", phone_digits: "telephone:never (generated on both tables)",
    email: "email", email_verified: "email",
    address: "address", city: "address", state: "address", zip_code: "address:copy (property_zip_code fills a gap)",
    mailing_address: "address", mailing_address_source: "address", mailing_address_verified: "address",
    mailing_address_verified_at: "address", mailing_city: "address", mailing_state: "address", mailing_zip: "address",
    tcpa_consent: "consent:copy (=== true only; never created)", tcpa_consent_at: "consent", tcpa_consent_ip: "consent",
    tcpa_consent_source: "consent", tcpa_consent_text: "consent",
    email_opt_out: "channel", sms_opt_out: "channel", phone_opt_out: "channel", direct_mail_opt_out: "channel",
    opted_out_at: "channel", dnc_status: "channel", call_stop_flag: "channel", ai_outreach_paused: "channel",
    opt_out_channels: "channel", opt_out_reason: "channel", opt_out_source: "channel",
    source: "source", source_family: "source", source_channel: "source", source_subtype: "source",
    campaign_attribution_id: "source", cost_per_record: "source", acquisition_cost: "source:set (tenant-paid share)",
    first_touch_channel: "source", first_touched_at: "source",
    timeline: "intent", motivation_type: "intent", motivation_confidence: "intent", urgency_level: "intent",
    lender_status: "intent", budget_min: "intent", budget_max: "intent", qualification_summary: "intent",
    isa_handoff_brief: "intent", lead_score: "intent", lead_temperature: "intent:map (normalized band)",
    preferred_channel: "preferences:map (normalized)", last_contacted_at: "intent", next_followup_at: "intent",
    next_followup_reason: "intent", tags: "preferences",
    beds: "property", baths: "property", sqft: "property", property_type: "property", equity_estimate: "property",
    home_owner_status: "property",
    enrichment_profile: "enrichment", enrichment_confidence: "enrichment", last_enriched_at: "enrichment",
    life_events: "enrichment:map (one chronological vocabulary)",
    id: "record:never (each table's own key)", contact_id: "record:never (leads.contact_id is the FK to contacts.id)",
    agent_id: "record:set (agents.id of the assignment)", brokerage_id: "record:set (tenant anchor)",
    status: "record:set ('active' — two vocabularies)", lifecycle_state: "record:set ('new' — two vocabularies)",
    notes: "record:map (promotion marker first, the lead's notes after)", created_at: "record:set", updated_at: "record:set",
  },
  /** A person fact that sat on ONE table until its owner packet added the missing side. `missing` is that side; the conversion
   *  carries it LINE TO LINE once both exist. m1505–m1508 were applied live on 2026-12-16 (round QZ), so every entry below is now
   *  on both tables; the entries stay here because this carry, not the plain copy of `shared`, is what keeps a line's facts on
   *  that line (scripts/wave159-qm1-guard.ts reads each packet's state, NOT APPLIED or stamped, and holds the cache to it). */
  pending: {
    phone_type: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    phone_status: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    phone_verified: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    phone_validated_at: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    phone_verification_date: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    dnc_verified_at: { missing: "leads", packet: "m1505", group: "telephone (primary line)" },
    phone_secondary_type: { missing: "leads", packet: "m1505", group: "telephone (secondary line)" },
    phone_secondary_status: { missing: "leads", packet: "m1505", group: "telephone (secondary line)" },
    phone_secondary_verified: { missing: "leads", packet: "m1505", group: "telephone (secondary line)" },
    phone_secondary_dnc_status: { missing: "leads", packet: "m1505", group: "telephone (secondary line)" },
    phone_secondary_opt_out: { missing: "leads", packet: "m1505", group: "telephone (secondary line)" },
    tcpa_consent_user_agent: { missing: "contacts", packet: "m1506", group: "consent" },
    source_origin: { missing: "contacts", packet: "m1507", group: "source" },
    source_page_url: { missing: "contacts", packet: "m1507", group: "source" },
    utm_source: { missing: "contacts", packet: "m1507", group: "source" },
    utm_medium: { missing: "contacts", packet: "m1507", group: "source" },
    utm_campaign: { missing: "contacts", packet: "m1507", group: "source" },
    property_interest: { missing: "contacts", packet: "m1507", group: "intent" },
    lat: { missing: "contacts", packet: "m1507", group: "address" },
    lng: { missing: "contacts", packet: "m1507", group: "address" },
    preferred_name: { missing: "leads", packet: "m1508", group: "preferences" },
    preferred_language: { missing: "leads", packet: "m1508", group: "preferences" },
    preferred_contact_time: { missing: "leads", packet: "m1508", group: "preferences" },
    time_zone: { missing: "leads", packet: "m1508", group: "preferences" },
    email_verification_date: { missing: "leads", packet: "m1508", group: "email" },
  },
  /** Lead column → the differently named contact column it lands in. */
  mapped: {
    lead_type: "contact_type", persona: "contact_persona", estimated_value: "home_value_estimate",
    property_zip_code: "zip_code",
  },
  /** Contact columns the conversion SETS from the assignment or a mapped lead fact (not a lead column of the same name). */
  setOnContact: {
    contact_type: "from lead_type / motivation_type (resolveContactType)", contact_persona: "from persona / motivation_type",
    home_value_estimate: "from leads.estimated_value", location_id: "the assigned agent's office now",
    team_id: "the assigned agent's team", isa_handoff_at: "stamped when the lead carries a handoff brief",
    isa_qualification_score: "from leads.lead_score", tcpa_consent_date: "from leads.tcpa_consent_at (same instant)",
    isa_reengage_allowed: "true on a new contact",
  },
  /** The acquisition pipeline's own state: stays on the lead, readable through contact_lead_history (migration 039). */
  leadOnly: [
    "ai_isa_owner", "assigned_owner", "contact_count", "converted_at", "days_in_stage", "dedupe_status", "distributed_at",
    "distribution_brokerage_id", "duplicate_of_contact_id", "duplicate_of_lead_id", "enrichment_provider", "enrichment_status",
    "handed_to_agent_at", "is_active", "last_activity_at", "lead_stage", "long_term_nurture_reason",
    "long_term_nurture_started_at", "long_term_nurture_until", "minimum_viable_for_isa", "raw_record_id",
    "reengagement_attempt_count", "reengagement_status", "source_raw_ids", "stage_entered_at",
  ],
  /** Derived at conversion from the shared enrichment_profile (peopleDataProfileToContactColumns); on a lead they live in it. */
  derivedFromEnrichment: [
    "age_range", "occupation", "education_level", "gender",
    "length_of_residence", "facebook_url", "instagram_url", "linkedin_url", "twitter_url", "social_handles", "peopledata_id",
    "enriched_at", "enrichment_source",
    // The household financials (marital status, household income, net worth, the MODELED credit band) are the enrichment
    // mapper's columns and are named only there — the modeled-credit firewall (scripts/enrichment-one-rail-guard.ts) admits
    // no other file that names the band, and a classification list is no exception.
    ...HOUSEHOLD_FINANCIAL_CONTACT_COLUMNS,
  ],
  /** The client relationship's own state (portal, transaction, scoring, staff attestations): exists only once they are a client.
   *  email/sms_unsubscribed(_at) are the contact-side mirrors of the shared email_opt_out / sms_opt_out (a second spelling,
   *  reported, not copied onto leads); video_opt_out guards video, which only a contact is sent. isa_user_id (m1350, applied live
   *  2026-12-16) is the human ISA assigned to the contact by name — the contact's staffing, like tc_user_id; a lead's ISA work
   *  is the lead pipeline's own state. */
  contactOnly: [
    "accessibility_preferences", "ai_autopilot_level", "ai_conversion_probability", "ai_insights", "ai_isa_enabled",
    "ai_predicted_close_date", "avatar_url", "birthday", "buyer_stage", "compliance_officer_id", "confidence_score",
    "contact_user_id", "court_records", "credit_pipeline_stage", "credit_score_band", "credit_status",
    "data_source", "deleted_at", "dl_image_url", "email_unsubscribed", "email_unsubscribed_at", "embed_widget_id",
    "engagement_score", "funds_max_purchase", "funds_source_type", "ghl_contact_id", "has_login", "home_anniversary",
    "intent_score", "isa_reengage_marked_by", "isa_reengage_set_at", "isa_user_id", "last_life_change_check", "last_life_event_detected",
    "last_pls_scored_at", "last_promise", "last_promise_at", "last_scored_at", "legal_first_name", "legal_last_name",
    "legal_middle_name", "legal_name_source", "legal_name_verified_at", "lifetime_segment", "login_created_at", "metadata",
    "name_pronunciation", "nurture_status", "privacy_anonymized_at", "privacy_anonymized_reason", "property_records",
    "public_records", "referral_approach", "referral_potential", "referral_score", "salutation_style", "sms_unsubscribed",
    "sms_unsubscribed_at", "source_agent_id", "tc_user_id", "tcpa_marked_at", "tcpa_marked_by", "unsubscribe_token",
    "user_id", "vendor_id", "video_opt_out",
  ],
} as const
