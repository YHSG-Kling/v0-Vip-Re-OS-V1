// lib/kernel/lifetime-conversion.ts — CONTACT → LIFETIME, ONE WRITER, ONE GATE (wave 142, lane 142C).
//
// Owner ruling (2026-10-18): "Lifetime conversion after verified closing + complete records; CLOSED /
// PAYOUT PENDING until payout verified where rules require; no duplicate conversions."
//
// SURVIVOR EXTENDED, not replaced: the conversion itself (contacts.contact_type + lifecycle_state →
// lifetime_customer, the post-close touchpoint schedule) lived inline in
// lib/kernel/transactions.ts::closeTransactionCommand (steps 2 + 4). It is MOVED here verbatim-in-spirit
// so the close path and the payout path call the SAME idempotent writer instead of a second copy:
//   · at CLOSE (closeTransactionCommand) — convert, unless the tenant's policy holds conversion until
//     the agent's payout is recorded ("CLOSED / PAYOUT PENDING", visible as an open activity);
//   · at PAYOUT (lib/kernel/financial.ts markCommissionPaid) — release the hold and convert.
// The other two lifetime writers (lib/transactions/stage-progression.ts seller promotion on the deal
// stage machine, lib/application/listing-lifecycle.ts handleSellerToLifetimeTransition) stay as they are:
// they convert ONE seller on their own rails and are idempotent by construction (same value written).
//
// POLICY: brokerage_settings.settings.lifetime_conversion = { require_payout_verified: boolean } —
// registered in lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS (versioned like every tenant
// policy). Missing / unreadable → convert at close (today's behaviour), SAID in `source`.

import type { SupabaseClient } from "@supabase/supabase-js"
import { LIFETIME_CUSTOMER_TYPE, LIFETIME_REVIEW_TAG, sphereTagWriteVerdict, type ContactIntent } from "@/lib/contact-types"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

type Svc = SupabaseClient<any, any, any>

export const LIFETIME_CONVERSION_POLICY_KEY = "lifetime_conversion"
/** The activity that makes a held conversion VISIBLE on the transaction ("CLOSED / PAYOUT PENDING"). */
export const LIFETIME_HOLD_ACTIVITY_TYPE = "lifetime_conversion_pending_payout"
export const LIFETIME_HOLD_LABEL = "CLOSED / PAYOUT PENDING"

export type LifetimeConversionAction = "convert" | "hold_payout_pending" | "hold_records" | "not_closed"

/**
 * PURE — may the deal's customer(s) become lifetime customers now?
 *   not_closed          — the closing is not verified (never convert on a pending deal)
 *   hold_records        — closed, but the required records are not complete yet
 *   hold_payout_pending — closed + records, the tenant REQUIRES a verified payout and none is recorded
 *   convert             — everything the rules require is in place
 */
export function lifetimeConversionVerdict(input: {
  closed: boolean
  requiredRecordsComplete: boolean
  payoutVerified: boolean
  requirePayoutVerified: boolean
}): { action: LifetimeConversionAction; label: string; reason: string } {
  if (!input.closed) return { action: "not_closed", label: "NOT CLOSED", reason: "the closing is not verified" }
  if (!input.requiredRecordsComplete) return { action: "hold_records", label: "CLOSED / RECORDS PENDING", reason: "the closing records are not complete" }
  if (input.requirePayoutVerified && !input.payoutVerified) {
    return { action: "hold_payout_pending", label: LIFETIME_HOLD_LABEL, reason: "this brokerage converts a customer only once the agent's payout is recorded" }
  }
  return { action: "convert", label: "LIFETIME", reason: input.requirePayoutVerified ? "closing verified, records complete, payout recorded" : "closing verified, records complete" }
}

/** PURE — the tenant's policy from brokerage_settings.settings (any shape; absent → convert at close).
 *  Exported so the settings door (app/actions/settings/brokerage-column-settings.ts) reads with the SAME parser. */
export function parseLifetimeConversionPolicy(settings: unknown): { requirePayoutVerified: boolean } {
  const s = settings && typeof settings === "object" ? (settings as Record<string, unknown>)[LIFETIME_CONVERSION_POLICY_KEY] : null
  const requirePayoutVerified = !!(s && typeof s === "object" && (s as Record<string, unknown>).require_payout_verified === true)
  return { requirePayoutVerified }
}

/** The ONE read of the policy. A refused read is SAID (source) and the default applies — never a throw on the money rail. */
export async function readLifetimeConversionPolicy(svc: Svc, brokerageId: string): Promise<{ requirePayoutVerified: boolean; source: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { requirePayoutVerified: false, source: `brokerage_settings read refused (${error.message}) — default (convert at close) applied` }
  const policy = parseLifetimeConversionPolicy((data as { settings?: unknown } | null)?.settings)
  return { ...policy, source: data ? "brokerage_settings.settings.lifetime_conversion" : "no brokerage_settings row — default (convert at close)" }
}

/** The PLATFORM DEFAULT post-close moments — the fallback when the tenant's follow-up policy cannot be read
 * (lib/ai-isa/followup-policy.ts owns the vocabulary; wave 143E). Never the schedule by itself. */
const POST_CLOSE_TOUCHPOINTS = [
  { type: "post_close_3_day",   daysAfter: 3,       channel: "video" },
  { type: "post_close_30_day",  daysAfter: 30,      channel: "sms" },
  { type: "post_close_6_month", daysAfter: 180,     channel: "email" },
  { type: "home_anniversary",   daysAfter: 365,     channel: "video" },
  { type: "referral_request",   daysAfter: 18 * 30, channel: "sms" },
] as const

export interface PromoteLifetimeResult {
  /** contacts rows the promotion matched (COUNTED — a matched-nothing update also resolves, CLAUDE.md §3). */
  promoted: number
  touchpointsScheduled: number
  /** The schedule already existed for this transaction — nothing re-inserted (no duplicate conversions). */
  skippedExistingTouchpoints: boolean
  errors: string[]
  /** Wave 159 Dec 22 (lane SP): sphere partners carried onto the deal's contacts (carrySpherePartnersOntoDealContacts). Its
   *  warnings are logged by name there and kept apart from `errors`, which stay the conversion's own. */
  sphere?: { carried: number; warnings: string[] }
}

/**
 * THE ONE LIFETIME WRITER for a closed deal's customers. Idempotent: the contact write sets the same
 * value every time; the touchpoint schedule is inserted ONCE per transaction (an existing schedule for
 * related_transaction_id is the guard). Tenant-pinned and counted. Never throws.
 */
export async function promoteDealContactsToLifetime(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; contactIds: string[]; agentRecordId: string | null; closeDate: string; nowIso?: string },
): Promise<PromoteLifetimeResult> {
  const result: PromoteLifetimeResult = { promoted: 0, touchpointsScheduled: 0, skippedExistingTouchpoints: false, errors: [] }
  const contactIds = Array.from(new Set(args.contactIds.filter(Boolean)))
  if (contactIds.length === 0) return result
  const nowIso = args.nowIso ?? new Date().toISOString()

  // 1. The contact becomes a lifetime customer — BOTH columns, deliberately (contact_type and
  //    lifecycle_state are one fact in two columns; m539 retired the cross-column CHECK, so the
  //    writer keeps the invariant — scripts/contact-vocabulary-guard.ts asserts it).
  const { data: promoted, error: promoteErr } = await svc
    .from("contacts")
    .update({ contact_type: LIFETIME_CUSTOMER_TYPE, lifecycle_state: LIFETIME_CUSTOMER_TYPE, updated_at: nowIso })
    .in("id", contactIds)
    .eq("brokerage_id", args.brokerageId)
    .select("id")
  if (promoteErr) {
    result.errors.push(`lifetime promotion REFUSED for contacts ${contactIds.join(", ")}: ${promoteErr.message}`)
  } else {
    result.promoted = (promoted ?? []).length
    if (result.promoted < contactIds.length) result.errors.push(`lifetime promotion matched ${result.promoted} of ${contactIds.length} contacts in brokerage ${args.brokerageId}`)
  }

  // 1b. Wave 159 Dec 22 (lane SP): a SPHERE PARTNER on this deal bought or sold with us — the relationship moves onto the
  //     contact and the partner row retires. Before the schedule's early returns, so it runs on every conversion.
  //     Wave 159 Dec 22 (lane SP2): a sphere partner is PERSONAL — matched within the deal agent's own sphere (agentRecordId).
  result.sphere = await carrySpherePartnersOntoDealContacts(svc, { brokerageId: args.brokerageId, transactionId: args.transactionId, contactIds, dealAgentId: args.agentRecordId, nowIso })

  // 2. The post-close nurture schedule — ONCE per transaction.
  if (!args.agentRecordId) {
    result.errors.push("no agents.id to attribute the touchpoints to — schedule not written")
    return result
  }
  const { data: existing, error: existingErr } = await svc
    .from("lifetime_customer_touchpoints")
    .select("id")
    .eq("brokerage_id", args.brokerageId)
    .eq("related_transaction_id", args.transactionId)
    .limit(1)
  if (existingErr) {
    result.errors.push(`touchpoint existence read refused (${existingErr.message}) — schedule not written, never duplicated blind`)
    return result
  }
  if (existing && existing.length > 0) {
    result.skippedExistingTouchpoints = true
    return result
  }
  // Wave 143 (lane 143E, merged here): the moments come from the tenant's VERSIONED follow-up policy — not a literal
  // schedule. The arbiter decides what each moment becomes when it opens. A refused/unloadable policy keeps the
  // platform defaults above (same numbers), said in result.errors, never a silent change.
  let moments: ReadonlyArray<{ type: string; daysAfter: number; channel: string }> = POST_CLOSE_TOUCHPOINTS
  try {
    const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
    const { policy, source } = await loadFollowupPolicy(svc as any, args.brokerageId)
    if (Array.isArray(policy.postClose) && policy.postClose.length > 0) {
      moments = policy.postClose.map((m) => ({ type: m.key, daysAfter: m.afterClosingDays, channel: m.defaultChannel }))
    } else result.errors.push(`follow-up policy carries no post-close moments (${source}) — platform defaults scheduled`)
  } catch (e) {
    result.errors.push(`follow-up policy unreadable (${e instanceof Error ? e.message : String(e)}) — platform defaults scheduled`)
  }
  const closeDate = new Date(args.closeDate)
  const rows = contactIds.flatMap((contactId) =>
    moments.map((s) => {
      const d = new Date(closeDate)
      d.setDate(d.getDate() + s.daysAfter)
      return {
        brokerage_id: args.brokerageId,
        contact_id: contactId,
        agent_id: args.agentRecordId,
        touchpoint_type: s.type,
        channel: s.channel,
        scheduled_date: d.toISOString().split("T")[0],
        status: "scheduled",
        related_transaction_id: args.transactionId,
      }
    }),
  )
  // sentinelWrite READS the refusal and ledgers the loss (a lost touchpoint is a missed nudge, never the
  // conversion it follows); it returns true only when the insert landed — every row in one statement.
  if (rows.length === 0) return result
  const landed = await sentinelWrite(svc, svc.from("lifetime_customer_touchpoints").insert(rows), {
    table: "lifetime_customer_touchpoints",
    flow: "lifetime_customer_touchpoints_write",
    brokerageId: args.brokerageId,
    reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent",
  })
  result.touchpointsScheduled = landed ? rows.length : 0
  if (!landed) result.errors.push("touchpoint schedule insert refused — ledgered by the write sentinel")
  return result
}

/** Make a held conversion VISIBLE: one open activity per transaction ("CLOSED / PAYOUT PENDING"). Idempotent. */
export async function holdLifetimeConversionPendingPayout(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; contactIds: string[]; agentRecordId: string | null; nowIso?: string },
): Promise<{ held: boolean; alreadyHeld: boolean; released?: boolean; error?: string }> {
  const { data: prior, error: priorErr } = await svc
    .from("activities")
    .select("id, status")
    .eq("brokerage_id", args.brokerageId)
    .eq("transaction_id", args.transactionId)
    .eq("activity_type", LIFETIME_HOLD_ACTIVITY_TYPE)
    .in("status", ["pending", "completed"])
    .limit(2)
  if (priorErr) return { held: false, alreadyHeld: false, error: priorErr.message }
  // wave 142 (lane 142K finding 2): a COMPLETED hold is the payout having already released the conversion — a re-run of
  // the close must not open a second "CLOSED / PAYOUT PENDING" that nobody will ever release (owner: no duplicate
  // conversions or accounting on a re-run). A pending one is simply already held.
  if ((prior ?? []).some((p) => (p as { status?: string }).status === "completed")) return { held: false, alreadyHeld: true, released: true }
  if (prior && prior.length > 0) return { held: true, alreadyHeld: true }
  const { error } = await svc.from("activities").insert({
    brokerage_id: args.brokerageId,
    transaction_id: args.transactionId,
    agent_id: args.agentRecordId,
    contact_id: args.contactIds[0] ?? null,
    entity_type: "transaction",
    activity_type: LIFETIME_HOLD_ACTIVITY_TYPE,
    title: `${LIFETIME_HOLD_LABEL} — lifetime conversion held`,
    description: "This brokerage converts a customer to lifetime only once the agent's payout is recorded. The conversion (and the post-close touchpoints) start the moment the payout lands.",
    status: "pending",
    priority: "medium",
    created_at: args.nowIso ?? new Date().toISOString(),
  })
  if (error) return { held: false, alreadyHeld: false, error: error.message }
  return { held: true, alreadyHeld: false }
}

/**
 * At PAYOUT: if this tenant held conversion for a verified payout, convert now (idempotent) and close
 * the hold. A tenant that converts at close is a no-op here (no second conversion, no second schedule).
 */
export async function releaseLifetimeConversionOnPayout(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; actorUserId: string | null },
): Promise<{ released: boolean; reason: string; promotion?: PromoteLifetimeResult }> {
  const policy = await readLifetimeConversionPolicy(svc, args.brokerageId)
  if (!policy.requirePayoutVerified) return { released: false, reason: "policy converts at close — nothing held" }
  const { data: txn, error: txnErr } = await svc
    .from("transactions")
    .select("id, status, close_date, buyer_contact_id, seller_contact_id, agent_id")
    .eq("id", args.transactionId)
    .eq("brokerage_id", args.brokerageId)
    .maybeSingle()
  if (txnErr) return { released: false, reason: `transaction read refused: ${txnErr.message}` }
  if (!txn) return { released: false, reason: "transaction not found in this brokerage" }
  const t = txn as { status?: string | null; close_date?: string | null; buyer_contact_id?: string | null; seller_contact_id?: string | null; agent_id?: string | null }
  if ((t.status ?? "").toLowerCase() !== "closed") return { released: false, reason: `transaction is ${t.status ?? "unknown"}, not closed — conversion waits for the verified closing` }
  const verdict = lifetimeConversionVerdict({ closed: true, requiredRecordsComplete: true, payoutVerified: true, requirePayoutVerified: true })
  if (verdict.action !== "convert") return { released: false, reason: verdict.reason }
  const contactIds = [t.buyer_contact_id, t.seller_contact_id].filter((id): id is string => !!id)
  const promotion = await promoteDealContactsToLifetime(svc, {
    brokerageId: args.brokerageId,
    transactionId: args.transactionId,
    contactIds,
    agentRecordId: t.agent_id ?? null,
    closeDate: t.close_date ?? new Date().toISOString().slice(0, 10),
  })
  const nowIso = new Date().toISOString()
  const { error: holdErr } = await svc
    .from("activities")
    .update({ status: "completed", completed_at: nowIso, updated_at: nowIso })
    .eq("brokerage_id", args.brokerageId)
    .eq("transaction_id", args.transactionId)
    .eq("activity_type", LIFETIME_HOLD_ACTIVITY_TYPE)
    .eq("status", "pending")
    .select("id")
  if (holdErr) promotion.errors.push(`hold activity not completed: ${holdErr.message}`)
  return { released: true, reason: "payout recorded — lifetime conversion released", promotion }
}

/**
 * THE ONE CLOSED-DEAL EVIDENCE READER (wave 159 Dec 22, lane SP — extracted verbatim from settleLifetimeAskOnRecordedClose below,
 * which now calls it). "Closed" is the contact surface's own rule (lib/contacts/transaction-rollup.ts deriveTransactionRollup):
 * status 'closed' AND a close_date on record, with the person on EITHER side of the deal — buyer, seller or primary contact.
 * Most recent first. Tenant-pinned. A refused read is RETURNED (`error`), never read as "no deals": the lifetime settle flags the
 * row for review, and the sphere rule (captureContact) refuses to decide on it. Never throws.
 */
export async function readClosedDealsForContact(
  svc: { from: (table: string) => any },
  p: { brokerageId: string; contactId: string },
): Promise<{ deals: Array<{ id: string; agent_id?: string | null; status?: string | null; close_date?: string | null }>; error: string | null }> {
  const { data: deals, error: dealErr } = await svc.from("transactions").select("id, agent_id, status, close_date")
    .eq("brokerage_id", p.brokerageId).eq("status", "closed")
    .or(`buyer_contact_id.eq.${p.contactId},seller_contact_id.eq.${p.contactId},contact_id.eq.${p.contactId}`)
    .limit(25)
  if (dealErr) return { deals: [], error: dealErr.message }
  const closedDeals = ((deals ?? []) as Array<{ id: string; agent_id?: string | null; status?: string | null; close_date?: string | null }>)
    .filter((d) => d.status === "closed" && !!d.close_date)
    .sort((a, b) => String(b.close_date).localeCompare(String(a.close_date)))
  return { deals: closedDeals, error: null }
}

/**
 * A SPHERE PARTNER WHO BUYS OR SELLS WITH US IS THE DEAL'S CONTACT NOW (wave 159 Dec 22, lane SP — owner: "sphere is only a
 * contact if they buy or sell with us, otherwise they are a partner"). Runs INSIDE promoteDealContactsToLifetime — the close hook
 * lane CV uses, shared by the transaction close, the stage machine's close, the payout release and the import's recorded-close
 * settle — so it is wired once and runs wherever a deal's conversion lands. For each contact on the deal: the tenant's ACTIVE
 * sphere partner who is the same person (THE identity verdict, bestCaptureMatch, through lib/referrals/referral-record.ts
 * matchSpherePartner) is carried onto the contact — the 'sphere' tag joins its tags (the relationship is kept) — and the partner
 * row is retired (active = false, a note naming the contact and the transaction; never deleted — referrals.partner_id may point
 * at it). The contact's TYPE is the deal's and its lifetime status is lane CV's rule; nothing here types anyone. Idempotent: a
 * retired partner is not found again. An ambiguous match carries nothing and says so. Tenant-pinned, every write counted. Never
 * throws: a refusal is logged by name and returned, and never unwinds the close.
 * Wave 159 Dec 22 (lane SP2 — integrator's audit finding B): a sphere partner is PERSONAL to the agent who keeps it, so the read is
 * the DEAL AGENT's own sphere (dealAgentId, agents.id — transactions.agent_id). With no deal agent nothing is carried, said.
 */
async function carrySpherePartnersOntoDealContacts(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; contactIds: string[]; dealAgentId: string | null; nowIso?: string },
): Promise<{ carried: number; warnings: string[] }> {
  const out = { carried: 0, warnings: [] as string[] }
  const contactIds = Array.from(new Set(args.contactIds.filter(Boolean)))
  if (contactIds.length === 0) return out
  const nowIso = args.nowIso ?? new Date().toISOString()
  try {
    if (!args.dealAgentId) { out.warnings.push("no deal agent (agents.id) — a sphere partner is personal to its agent, so none was carried"); return out }
    const { data: people, error: peopleErr } = await svc.from("contacts").select("id, first_name, last_name, email, phone, phone_secondary, tags")
      .in("id", contactIds).eq("brokerage_id", args.brokerageId)
    if (peopleErr) { out.warnings.push(`deal contacts read refused (${peopleErr.message}) — no sphere partner carried`); return out }
    const withKeys = ((people ?? []) as Array<Record<string, any>>).filter((c) => c.email || c.phone || c.phone_secondary)
    if (withKeys.length === 0) return out
    const { matchSpherePartner } = await import("@/lib/referrals/referral-record")
    for (const c of withKeys) {
      const m = await matchSpherePartner(svc, args.brokerageId, args.dealAgentId, c)
      if (m.verdict === "ambiguous") out.warnings.push(`contact ${c.id}: ${m.candidateIds.length} sphere partners could be this person — none carried; a person resolves it`)
      if (m.verdict !== "match" || !m.partnerId) continue
      // The deal being converted IS the recorded close (closedDeals 1) — the verdict's close evidence.
      const step = await carrySpherePartnerOntoContact(svc, {
        brokerageId: args.brokerageId, contact: { id: c.id, tags: c.tags }, partner: { id: m.partnerId, notes: m.notes }, evidence: { closedDeals: 1 },
        note: `${nowIso.slice(0, 10)}: bought or sold with us — now contact ${c.id} (transaction ${args.transactionId}); the sphere relationship moved onto the contact.`,
        nowIso,
      })
      if (step.warning) { out.warnings.push(step.warning); continue }
      out.carried++
    }
  } catch (e) {
    out.warnings.push(`sphere partner carry failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  for (const w of out.warnings) console.error(`[lifetime-conversion] sphere partner carry (transaction ${args.transactionId}): ${w}`)
  return out
}

/**
 * THE CLOSE CARRY'S PARTNER STEP, for ONE contact (wave 159 Dec 22, lane SP2 — extracted VERBATIM from
 * carrySpherePartnersOntoDealContacts above so the sphere partner's stated intent, lib/referrals/referral-record.ts
 * recordSpherePartnerIntent, closes the partner out the SAME way). THE VERDICT FIRST: lib/contact-types.ts sphereTagWriteVerdict
 * must admit the 'sphere' relationship on this contact for the evidence given — a recorded close (the deal) or the person's
 * stated buy / sell intent to their own agent; anything else carries nothing. Then the 'sphere' tag joins the stored tags (a
 * union; counted) and the partner retires (active = false, the note appended; counted, only while active). Never throws.
 */
export async function carrySpherePartnerOntoContact(
  svc: Pick<Svc, "from">,
  p: {
    brokerageId: string
    contact: { id: string; tags?: unknown }
    partner: { id: string; notes?: string | null }
    evidence: { closedDeals?: number; statedIntent?: ContactIntent | null }
    note: string
    nowIso?: string
  },
): Promise<{ carried: boolean; warning: string | null }> {
  const nowIso = p.nowIso ?? new Date().toISOString()
  try {
    const verdict = sphereTagWriteVerdict({ tags: ["sphere"], closedDeals: p.evidence.closedDeals ?? 0, statedIntent: p.evidence.statedIntent ?? null })
    if (!verdict.contactTags.includes("sphere")) return { carried: false, warning: `contact ${p.contact.id}: no business evidence admits the sphere relationship — the partner stays active` }
    const tags: string[] = Array.isArray(p.contact.tags) ? (p.contact.tags as string[]) : []
    if (!tags.includes("sphere")) {
      const { data: tagged, error: tagErr } = await svc.from("contacts").update({ tags: [...tags, "sphere"], updated_at: nowIso })
        .eq("id", p.contact.id).eq("brokerage_id", p.brokerageId).select("id")
      if (tagErr || (tagged ?? []).length !== 1) return { carried: false, warning: `contact ${p.contact.id}: the sphere relationship was not carried (${tagErr?.message ?? "matched nothing"}) — the partner stays active` }
    }
    const { data: retired, error: retireErr } = await svc.from("referral_partners")
      .update({ active: false, notes: [p.partner.notes, p.note].filter(Boolean).join("\n"), updated_at: nowIso })
      .eq("id", p.partner.id).eq("brokerage_id", p.brokerageId).eq("active", true).select("id")
    if (retireErr || (retired ?? []).length !== 1) return { carried: false, warning: `partner ${p.partner.id}: not retired after the carry (${retireErr?.message ?? "matched nothing"})` }
    return { carried: true, warning: null }
  } catch (e) {
    return { carried: false, warning: `sphere partner carry failed: ${e instanceof Error ? e.message : String(e)}` }
  }
}

// The contacts.tags flag a row carries when it ASKED for Lifetime Customer and no completed business is on record (owner §4:
// "preserve the row and flag classification for resolution") is LIFETIME_REVIEW_TAG, imported above from lib/contact-types.ts —
// one spelling (CLAUDE.md §6). TOMBSTONE: a local copy of the same literal lived here until the RF/CV merge.

/**
 * WAVE 159 DEC 22 (lane RF — owner §3/§4; lane CV's rule "lifetime is conferred by a verified close, never by a door"): settle a
 * contact whose source ASKED for Lifetime Customer — today an imported "Past Client" / "Sold" / "Lifetime" row
 * (app/actions/lead-import/import-actions.ts). The ONLY evidence is a RECORDED closed transaction in THIS tenant naming the
 * contact (buyer, seller or primary contact; status closed with a close date): then THE lifetime writer above
 * (promoteDealContactsToLifetime) runs under the tenant's own conversion policy — the same verdict the transaction close
 * applies. Anything else — no such transaction, a deal without a close date, a policy that waits for the payout, an
 * unreadable read — leaves the contact with NO type and the LIFETIME_REVIEW_TAG for a person. A contact already stored as a
 * lifetime customer needs nothing (keeping is not conferring). Never fabricates a transaction, a close date or a type; every
 * write is tenant-pinned and counted. Never throws.
 */
export async function settleLifetimeAskOnRecordedClose(
  svc: Svc,
  p: { brokerageId: string; contactId: string },
): Promise<{ outcome: "already" | "converted" | "review"; transactionId: string | null; warnings: string[] }> {
  const warnings: string[] = []
  const { data: row, error: rowErr } = await svc.from("contacts").select("id, contact_type, lifecycle_state, tags")
    .eq("id", p.contactId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (rowErr || !row) {
    warnings.push(`asked for Lifetime Customer — not settled (the contact read ${rowErr ? `was refused: ${rowErr.message}` : "matched nothing"}); no type was set`)
    return { outcome: "review", transactionId: null, warnings }
  }
  const c = row as { contact_type?: string | null; lifecycle_state?: string | null; tags?: string[] | null }
  if (c.lifecycle_state === LIFETIME_CUSTOMER_TYPE || c.contact_type === LIFETIME_CUSTOMER_TYPE) return { outcome: "already", transactionId: null, warnings }

  // THE ONE closed-deal evidence reader (readClosedDealsForContact, below) — the sphere rule reads the same.
  const { deals: closedDeals, error: dealErr } = await readClosedDealsForContact(svc, p)
  if (dealErr) warnings.push(`closed-transaction read refused (${dealErr}) — flagged for review, never typed on a guess`)
  const deal = closedDeals[0] ?? null
  const closeDate = deal?.close_date ?? null
  if (deal && closeDate) {
    const policy = await readLifetimeConversionPolicy(svc, p.brokerageId)
    const verdict = lifetimeConversionVerdict({ closed: true, requiredRecordsComplete: true, payoutVerified: false, requirePayoutVerified: policy.requirePayoutVerified })
    if (verdict.action === "convert") {
      const res = await promoteDealContactsToLifetime(svc, { brokerageId: p.brokerageId, transactionId: deal.id, contactIds: [p.contactId], agentRecordId: deal.agent_id ?? null, closeDate })
      if (res.promoted === 1) return { outcome: "converted", transactionId: deal.id, warnings: res.errors }
      warnings.push(...res.errors)
    } else {
      warnings.push(`asked for Lifetime Customer — closed transaction ${deal.id} is on file but ${verdict.reason}; flagged for review`)
    }
  }
  const tags = Array.isArray(c.tags) ? c.tags : []
  if (!tags.includes(LIFETIME_REVIEW_TAG)) {
    const { data: upd, error: tagErr } = await svc.from("contacts").update({ tags: [...tags, LIFETIME_REVIEW_TAG] })
      .eq("id", p.contactId).eq("brokerage_id", p.brokerageId).select("id")
    if (tagErr || (upd ?? []).length !== 1) warnings.push(`asked for Lifetime Customer — no type set, but the review flag was not saved (${tagErr?.message ?? "matched nothing"})`)
  }
  return { outcome: "review", transactionId: deal?.id ?? null, warnings }
}
