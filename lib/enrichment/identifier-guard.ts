// lib/enrichment/identifier-guard.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE, and deliberately free of `server-only` so the guard script can import it.
// Re-exported from lib/enrichment/contact-enrichment-core.ts, which is where
// callers should get it.
//
/**
 * Placeholder names the intake paths write when they have no real identity yet.
 * The social-DM webhooks (meta / whatsapp / twitter / linkedin) create a
 * `{ first_name: "Social", last_name: "Lead" }` stub so an inbound message has
 * somewhere to land — there is no email, no phone, and no actual name.
 */
const PLACEHOLDER_NAMES = new Set(["social", "lead", "unknown", "ad", "guest", "anonymous", ""])

/**
 * PURE. Is there enough here for a provider to match on?
 *
 * Both vendors key on identity: PeopleData needs a name, email or phone, and the
 * OSINT search builds its query from `${firstName} ${lastName}`. Sending
 * "Social Lead" with no email and no phone buys a PeopleData record that matches
 * nobody and six ZenRows scrapes of a search for a person who does not exist —
 * about $0.16 for a guaranteed miss, per stub, forever (the row never gets an
 * `enriched_at`, so the nightly sweep would retry it every single night).
 *
 * The queue drain already refuses on the same grounds ("No identifier
 * (first_name, phone, or email) available for skip trace"); this is the same
 * rule for the direct path, made stricter because a PLACEHOLDER first name is
 * not an identifier even though it is non-empty.
 */
export function hasUsableIdentifier(contact: {
  first_name?: string | null
  last_name?: string | null
  email?: string | null
  phone?: string | null
}): boolean {
  if (contact.email?.trim()) return true
  if (contact.phone?.trim()) return true
  const first = (contact.first_name ?? "").trim().toLowerCase()
  const last = (contact.last_name ?? "").trim().toLowerCase()
  // A real name needs BOTH parts, and neither may be a known placeholder.
  if (!first || !last) return false
  return !PLACEHOLDER_NAMES.has(first) && !PLACEHOLDER_NAMES.has(last)
}

/**
 * PURE. The contact points worth BUYING for a CONTACT (wave 93, lane 93D2 — found live).
 *
 * The walk filed an outside buyer by email and the contact lane queued
 * `["skip_trace","phone_append"]`; the drain then asked Versium for a phone and,
 * on a miss, BatchData's skip trace — a paid phone lookup on a person who had
 * already given us the way to reach them. A contact with an email needs no bought
 * contact point: the append exists to give the deal a channel it does not have,
 * and an email-bearing contact has one. (Leads are email + direct mail only; their
 * Versium leg already asks for the email alone — lane 93B2.)
 *
 * Email missing → ask for it (plus the phone when that is missing too: the same
 * provider answer carries both). Email present → buy neither. Demographics are NOT
 * contact points and are not governed here (PeopleData bills per match only).
 */
export function contactPointsToBuy(contact: {
  email?: string | null
  phone?: string | null
}): Array<"email_append" | "phone_append"> {
  if (contact.email?.trim()) return []
  return contact.phone?.trim() ? ["email_append"] : ["email_append", "phone_append"]
}


/**
 * WAVE 159 (lane 159T) — the triggers that mean "a NEW person arrived" (form, landing page, chat, integration,
 * import, promotion). Enrichment on these is bought ONCE per person per tenant (see queueContactEnrichment /
 * queueLeadEnrichment). Everything else (deal_ended, idle_hands, consent_recovery, manual_request, lead_net) is a
 * deliberate REFRESH and keeps the freshness window. One list, read by both queue writers.
 */
export const CREATION_ENRICHMENT_TRIGGERS: readonly string[] = Object.freeze([
  "contact_captured", "contact_intake", "acquisition_source", "widget_intake", "import",
  "whatsapp_dm", "twitter_dm", "meta_dm", "linkedin_dm",
  "lead_captured", "lead_promotion", "raw_promotion",
  // R-06: the reactor's RAW_RECORD_PROMOTED branch (lib/kernel/event-reactor.ts) writes this spelling, which the
  // list above did not hold — so a replayed promotion was judged as a refresh. (Two spellings of one idea are a §6
  // defect; merging the writers onto one is a follow-up — until then the list names both, so neither reads as a refresh.)
  "raw_record_promoted",
  // R-06: and its CONTACT_CREATED branch writes this one (the CONTACT_CAPTURED branch writes "contact_captured").
  "contact_created",
])

export function isCreationEnrichmentTrigger(trigger: string | null | undefined): boolean {
  return !!trigger && CREATION_ENRICHMENT_TRIGGERS.includes(trigger)
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 159 (lane 159T, R-06) — "ALREADY BOUGHT" IS DECIDED HERE, ONCE, ON COST EVIDENCE.
//
// The first cut asked `status = 'completed'`. The drain's no-match path (lib/lead-pipeline/enrichment-orchestrator.ts
// Step 7) CHARGES and leaves the row `pending` (mid-retry) or `failed` (final) — never `completed` — so a replay of
// the creation trigger, or the nightly net (`lead_net`), re-bought a person a provider had already been paid NOT to
// find. The evidence of a purchase is MONEY (`enrichment_cost > 0`, which Step 7 now records for every paid leg it
// ran), or a completed enrichment — never the status label alone. Both queue writers (queueLeadEnrichment,
// queueContactEnrichment) ask this and nothing else.
//
// THE RULE: a subject (lead or contact, per tenant) whose queue history holds a row that COST money for this purchase
// (whatever its status), or a completed one, or a live pending/processing row, is not queued again by an AUTOMATIC
// trigger. A creation trigger is refused for good; any other automatic trigger is refused inside
// ENRICHMENT_REPURCHASE_WINDOW_DAYS. Only `manual_request` WITH a named requester (a seat the session door has gated
// and the action ledger records) may re-buy. A history that cannot be read FAILS CLOSED.
// ─────────────────────────────────────────────────────────────────────────────

/** THE one window: an automatic refresh trigger may not re-buy a subject purchased within this many days. Matches the
 *  Versium paid-egress receipt window (priorWindowReceiptCurrent(egressKey, 180) in the drain), so the queue and the
 *  provider leg agree on what "recently bought" means. */
export const ENRICHMENT_REPURCHASE_WINDOW_DAYS = 180

/** The one trigger a person may use to re-buy — and only with a named requester. */
const MANUAL_ENRICHMENT_TRIGGER = "manual_request"
/** Wave 160 TZC: the ONE automatic trigger that may re-buy inside the window — only when Lob (or a returned piece) has
 *  ruled out the address the subject currently HOLDS, and once per subject per window. */
export const MAIL_ADDRESS_ENRICHMENT_TRIGGER = "mail_address_undeliverable"

interface EnrichmentHistoryRow {
  id: string
  status: string | null
  enrichment_cost: number | string | null
  enrichment_type: string | null
  queued_at: string | null
  completed_at: string | null
}

type EnrichmentHistory =
  | { kind: "unreadable"; error: string }
  | { kind: "read"; live: boolean; bought: Array<{ id: string }>; lastBoughtAt: number | null; mailRepairAt?: number | null }

/** PURE. Did this queue row buy something? Money spent, or an enrichment completed. */
function enrichmentRowWasBought(row: Pick<EnrichmentHistoryRow, "status" | "enrichment_cost">): boolean {
  const cost = Number(row.enrichment_cost ?? 0)
  return (Number.isFinite(cost) && cost > 0) || row.status === "completed"
}

/** Reads the subject's queue history in one query. Never throws; a refused read is `unreadable`. */
export async function readEnrichmentPurchaseHistory(
  client: { from: (t: string) => any },
  p: { brokerageId: string; column: "lead_id" | "contact_id"; subjectId: string; enrichmentType: string },
): Promise<EnrichmentHistory> {
  try {
    const { data, error } = await client
      .from("lead_enrichment_queue")
      .select("id, status, enrichment_cost, enrichment_type, trigger_type, queued_at, completed_at")
      .eq("brokerage_id", p.brokerageId)
      .eq(p.column, p.subjectId)
    if (error) return { kind: "unreadable", error: error.message ?? String(error) }
    if (!Array.isArray(data)) return { kind: "unreadable", error: "history read returned no rows array" }
    const rows = data as EnrichmentHistoryRow[]
    const repairs = rows.filter((r) => (r as { trigger_type?: string }).trigger_type === MAIL_ADDRESS_ENRICHMENT_TRIGGER).map((r) => Date.parse((r.queued_at ?? "") as string) || Date.now())
    const mailRepairAt = repairs.length > 0 ? Math.max(...repairs) : null
    const live = rows.some((r) => r.status === "pending" || r.status === "processing")
    // A queue row's cost is evidence whether it was SETTLED by the drain or is a RESERVATION the drain wrote before calling a
    // paid leg and never settled (a throw): either way `enrichment_cost > 0`, and either way it counts (R-06 round 2).
    const queueBought = rows.filter((r) => (r.enrichment_type ?? p.enrichmentType) === p.enrichmentType && enrichmentRowWasBought(r))
    const stamps: number[] = queueBought.map((r) => new Date((r.completed_at ?? r.queued_at) as string).getTime())

    // R-06 round 2 — THE PROVIDER-SPEND RECEIPTS, the survivor, read and never duplicated: the paid-egress door
    // (lib/vendor-governance/paid-egress.ts runPaidEgress → agent_action_ledger) leaves one receipt per paid call keyed to the
    // subject the property-field waterfall bought for (lib/ai-isa/property-lookup-rail.ts runPropertyLienStatusLeg / the
    // mortgage-facts leg: subject {type: lead|contact, id}). A receipt with a vendor that SETTLED executed with a cost, or that
    // never settled (`proposed` — a claim in flight or abandoned; `unknown` — a timeout, the provider may have acted; `failed` with outcome `threw` — the paid call threw mid-flight) is spend
    // until proven otherwise. A refused read fails CLOSED like the queue read.
    const { data: receipts, error: rErr } = await client
      .from("agent_action_ledger")
      .select("id, action, status, outcome, cost_usd, detail, settled_at, created_at")
      .eq("brokerage_id", p.brokerageId)
      .eq("subject_type", p.column === "lead_id" ? "lead" : "contact")
      .eq("subject_id", p.subjectId)
    if (rErr) return { kind: "unreadable", error: `provider-spend receipts: ${rErr.message ?? String(rErr)}` }
    if (!Array.isArray(receipts)) return { kind: "unreadable", error: "provider-spend receipts read returned no rows array" }
    const paidReceipts = (receipts as Array<{ id: string; status: string | null; outcome?: string | null; cost_usd: number | string | null; detail: Record<string, unknown> | null; settled_at: string | null; created_at: string | null }>)
      .filter((r) => !!r.detail && typeof r.detail === "object" && typeof (r.detail as Record<string, unknown>).vendor === "string")
      // R-06 round 3: money on the receipt is spend WHATEVER its status — a settled cost (a pass that charged and then failed to
      // save is settled `failed` WITH its cost) or a charge attached as the provider answered (detail.charged_usd, the direct
      // contact door's per-leg evidence, which a later throw does not erase).
      .filter((r) => Number(r.cost_usd ?? 0) > 0 || Number((r.detail as Record<string, unknown>).charged_usd ?? 0) > 0 || r.status === "proposed" || r.status === "unknown" || (r.status === "failed" && r.outcome === "threw"))
    for (const r of paidReceipts) stamps.push(new Date((r.settled_at ?? r.created_at) as string).getTime())

    const bought: Array<{ id: string }> = [...queueBought, ...paidReceipts]
    const readable = stamps.filter((t) => !Number.isNaN(t))
    // Evidence with no readable timestamp counts as bought NOW — the window cannot be shown to have passed.
    const lastBoughtAt = bought.length === 0 ? null : readable.length < bought.length ? Date.now() : Math.max(...readable)
    return { kind: "read", live, bought, lastBoughtAt, mailRepairAt }
  } catch (err) {
    return { kind: "unreadable", error: String(err) }
  }
}

/** PURE. The verdict both queue writers apply. `null` = may queue. */
export function enrichmentRepurchaseRefusal(
  history: EnrichmentHistory,
  p: { triggerType: string; requestedByUserId?: string | null; now?: number; lobRuledAddressHeld?: boolean },
): null | { reason: "error" | "already_queued" | "already_enriched"; error?: string } {
  if (history.kind === "unreadable") return { reason: "error", error: `purchase-history check: ${history.error}` }
  if (history.live) return { reason: "already_queued" }
  if (p.triggerType === MAIL_ADDRESS_ENRICHMENT_TRIGGER) {
    if (!p.lobRuledAddressHeld) return { reason: "error", error: "no Lob verdict against the address held — nothing to re-buy" }
    const since = history.mailRepairAt
    return since != null && (p.now ?? Date.now()) - since < ENRICHMENT_REPURCHASE_WINDOW_DAYS * 86_400_000 ? { reason: "already_enriched" } : null
  }
  if (history.bought.length === 0 || history.lastBoughtAt === null) return null
  const namedManual = p.triggerType === MANUAL_ENRICHMENT_TRIGGER && !!p.requestedByUserId?.trim()
  if (namedManual) return null
  if (isCreationEnrichmentTrigger(p.triggerType)) return { reason: "already_enriched" }
  const windowMs = ENRICHMENT_REPURCHASE_WINDOW_DAYS * 24 * 60 * 60 * 1000
  if ((p.now ?? Date.now()) - history.lastBoughtAt < windowMs) return { reason: "already_enriched" }
  return null
}

/** PURE — does this row hold an address Lob (or a returned piece) has ruled out? The evidence the mail trigger needs. */
export function holdsRuledOutAddress(row: unknown): boolean {
  const r = row as { mailing_address?: string | null; mailing_address_verified?: boolean | null; mailing_address_source?: string | null } | null
  return !!r?.mailing_address?.trim() && r.mailing_address_verified === false && (r.mailing_address_source === "lob_cass" || r.mailing_address_source === "lob_returned_to_sender")
}
