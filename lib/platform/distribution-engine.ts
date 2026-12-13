/**
 * PLATFORM DISTRIBUTION ENGINE (Engine 1)
 *
 * Routes platform-origin leads (scraped/aggregated by the platform itself,
 * not by an individual brokerage) to a subscriber tenant by zip-code service
 * area, in round-robin order based on signup date and last-received date.
 *
 * Engine 1 fires AFTER the lead has cleared the dedupe/enrichment/scoring gate
 * and BEFORE any ISA outreach. It sets `leads.distribution_brokerage_id`,
 * `leads.brokerage_id`, and `leads.distributed_at`, and writes a row to
 * `platform_lead_distributions` for rotation tracking.
 *
 * Engine 1 only handles `source_origin = 'platform'` leads. Brokerage-scraped
 * leads (`source_origin = 'brokerage'`) belong to the scraping brokerage by
 * definition and skip this engine entirely.
 *
 * PARKED, NEVER DISCARDED (owner, round 39): a platform lead this engine cannot
 * place — no subscriber in the zip yet (no_subscribers_for_zip), no zip on the
 * record (no_zip_code), or a platform-DNC suppression hit — is left exactly as
 * it was born: brokerage_id NULL + distribution_brokerage_id NULL. That is the
 * PARKED state. NOTHING in this engine deletes, deactivates, or terminally
 * marks a lead; every non-distributed outcome is a plain return. Parked leads
 * are invisible to every tenant and to the AI ISA (all ISA sweeps select by
 * brokerage_id, and initiate-engagement refuses brokerage-less leads), and the
 * every-2-hours platform-lead-distribution cron re-attempts each of them —
 * so the moment a subscriber joins the zip, distribution assigns the brokerage
 * (un-park) and AI ISA engagement begins off the distributed_at stamp.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { isPhoneOnSuppressionList, isEmailOnSuppressionList } from "./suppression-list"

interface DistributionResult {
  success: boolean
  brokerageId?: string
  rotationPosition?: number
  reason: string
}

interface ServiceAreaSubscriber {
  brokerage_id: string
  joined_at: string
}

interface LeadDistributionRow {
  id: string
  source_origin: "platform" | "brokerage" | null
  property_zip_code: string | null
  mailing_zip: string | null
  zip_code: string | null
  brokerage_id: string | null
  distribution_brokerage_id: string | null
  phone_digits: string | null
  email: string | null
  source_family: string | null
  motivation_type: string | null
  urgency_level: string | null
  raw_record_id: string | null
  /** Identity fields — read only so the person can be RE-HOMED under the receiving tenant (R1). */
  first_name: string | null
  last_name: string | null
  phone: string | null
}

/**
 * Distributes a single platform-origin lead to the next-in-rotation subscriber
 * for the lead's zip code. No-op for `source_origin = 'brokerage'`.
 */
export async function distributePlatformLead(params: {
  leadId: string
}): Promise<DistributionResult> {
  const { leadId } = params
  const supabase = createServiceClient()

  // 1. Load the lead
  const { data: leadData, error: leadErr } = await supabase
    .from("leads")
    .select(
      "id, source_origin, property_zip_code, mailing_zip, zip_code, brokerage_id, distribution_brokerage_id, " +
        "phone_digits, email, source_family, motivation_type, urgency_level, raw_record_id, first_name, last_name, phone"
    )
    .eq("id", leadId)
    .single()

  if (leadErr || !leadData) {
    return { success: false, reason: `Lead not found: ${leadErr?.message ?? "no data"}` }
  }

  // Cast to typed shape — new columns aren't in the generated Supabase types yet
  const lead = leadData as unknown as LeadDistributionRow

  // 2. Skip non-platform leads (brokerage-scraped leads stay with their brokerage)
  if (lead.source_origin !== "platform") {
    return { success: false, reason: "skip_non_platform_origin" }
  }

  // 3. Already distributed — idempotent guard
  if (lead.distribution_brokerage_id) {
    return {
      success: true,
      brokerageId: lead.distribution_brokerage_id,
      reason: "already_distributed",
    }
  }

  // 3b. Z10 (wave 159, round Z, lane ZL) — A LEAD THAT ALREADY BELONGS TO A BROKERAGE IS NEVER RE-HOMED. Distribution is the one
  //     lawful way a lead gains a tenant, and only a PARKED platform lead (brokerage_id NULL) has none: a lead some brokerage
  //     already holds is that brokerage's, and handing it to the next subscriber in rotation would be cross-tenant reuse with no
  //     transfer. Refused, said, and nothing is written.
  if (lead.brokerage_id) {
    return { success: false, reason: "already_owned_by_brokerage" }
  }

  // 4. Hard suppression: phone or email on platform_suppression_list
  //    (cross-tenant DNC — never give this lead to anyone). The lead itself is
  //    NOT deleted or deactivated — it stays parked (brokerage-less, ISA-invisible)
  //    and would distribute again if the suppression entry were ever removed.
  if (lead.phone_digits && (await isPhoneOnSuppressionList(lead.phone_digits))) {
    return { success: false, reason: "suppressed_phone" }
  }
  if (lead.email && (await isEmailOnSuppressionList(lead.email))) {
    return { success: false, reason: "suppressed_email" }
  }

  // 5. Resolve target zip — property zip → mailing zip → physical zip_code.
  //    (zip_code is the scraped physical-address zip the pipeline always carries;
  //    without this leg a lead with only a physical zip would park forever as
  //    no_zip_code even when subscribers serve that exact zip.)
  const zip: string | null = lead.property_zip_code || lead.mailing_zip || lead.zip_code
  if (!zip) {
    return { success: false, reason: "no_zip_code" }
  }

  // 6. Load active subscribers for this zip ordered by joined_at ASC
  //    (oldest subscribers in the zip get first lead in rotation cycle)
  const { data: subscribers, error: subErr } = await supabase
    .from("subscriber_service_areas")
    .select("brokerage_id, joined_at")
    .eq("zip_code", zip)
    .eq("active", true)
    .is("agent_user_id", null)
    .is("team_id", null)
    .order("joined_at", { ascending: true })

  if (subErr) {
    return { success: false, reason: `Failed to load subscribers: ${subErr.message}` }
  }
  if (!subscribers || subscribers.length === 0) {
    return { success: false, reason: "no_subscribers_for_zip" }
  }

  // 7. Determine rotation position by reading prior distributions for this zip
  const subscriberList = subscribers as ServiceAreaSubscriber[]
  const { count: priorCount } = await supabase
    .from("platform_lead_distributions")
    .select("id", { count: "exact", head: true })
    .eq("zip_code", zip)

  const rotationPosition = (priorCount ?? 0) % subscriberList.length
  const targetBrokerageId = subscriberList[rotationPosition].brokerage_id

  // 8. Stamp the lead with distribution + write rotation row atomically-ish
  const nowIso = new Date().toISOString()

  const { data: stamped, error: updateErr } = await supabase
    .from("leads")
    .update({
      brokerage_id: targetBrokerageId,
      distribution_brokerage_id: targetBrokerageId,
      distributed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", leadId)
    .is("distribution_brokerage_id", null) // optimistic lock — don't overwrite if already set
    .is("brokerage_id", null) // Z10: and never a lead some brokerage already holds
    .select("id")

  if (updateErr) {
    return { success: false, reason: `Lead distribution write failed: ${updateErr.message}` }
  }
  // RA04 / Z10 (wave 159, round Z, lane ZL) — THE LOCK IS COUNTED. A lost race RESOLVES with no error and no rows, which used to
  // be byte-identical to a win: the loser went on to write a SECOND platform_lead_distributions row (advancing the rotation for a
  // lead it never placed) and re-homed the person under ITS subscriber — evidence for a tenant that does not hold the lead. Zero
  // rows now stops here; the winner's placement is read back and reported as already distributed.
  if (!Array.isArray(stamped) || stamped.length === 0) {
    const { data: now, error: nowErr } = await supabase
      .from("leads").select("distribution_brokerage_id, brokerage_id").eq("id", leadId).maybeSingle()
    const placed = (now as { distribution_brokerage_id?: string | null; brokerage_id?: string | null } | null)
    if (nowErr || !placed?.distribution_brokerage_id) {
      return { success: false, reason: `lead_distribution_lock_lost${nowErr ? `: ${nowErr.message}` : ""}` }
    }
    return { success: true, brokerageId: placed.distribution_brokerage_id, reason: "already_distributed" }
  }

  await sentinelWrite(supabase, supabase.from("platform_lead_distributions").insert({
    zip_code: zip,
    brokerage_id: targetBrokerageId,
    lead_id: leadId,
    raw_lead_id: lead.raw_record_id,
    distributed_at: nowIso,
    rotation_position: rotationPosition,
    source_family: lead.source_family,
    motivation_type: lead.motivation_type,
    urgency_level: lead.urgency_level,
  }), { table: "platform_lead_distributions", flow: "platform_lead_distributions_write", reason: "distribution audit row after the lead distribution write landed (checked above)" })

  // 9. Stamp the raw record too so downstream visibility is consistent
  if (lead.raw_record_id) {
    await sentinelWrite(supabase, supabase
      .from("raw_scraped_leads")
      .update({ brokerage_id: targetBrokerageId, updated_at: nowIso })
      .eq("id", lead.raw_record_id), { table: "raw_scraped_leads", flow: "platform_lead_distribution_raw_stamp", brokerageId: targetBrokerageId, reason: "visibility mirror of the lead's distribution (the lead row, checked above, is the record)" })
  }

  // 10. PERSON RE-HOME (R1, wave 102.1, lane 102E). The pipeline resolved this lead's person under
  //     the MARKET-OWNER tenant (effectiveBrokerageId) while the lead was parked. Now that it belongs
  //     to a subscriber, the person is resolved UNDER THE RECEIVING BROKERAGE and the lead (and its
  //     raw row, stamped above) linked there — tenant isolation over a global person index: nothing
  //     crosses tenants, the market-owner row stays its own evidence, and no id from it is copied.
  //     dedup_match (the verdict "this lead is this person, placed here at distribution") at 1.0;
  //     no chokepoint event exists here, so the one person.identity_linked event is emitted.
  //     Best-effort: the distribution write landed above and is never un-reported.
  await rehomePersonUnderReceivingBrokerage(supabase, lead, targetBrokerageId, rotationPosition)

  return {
    success: true,
    brokerageId: targetBrokerageId,
    rotationPosition,
    reason: `distributed_to_${targetBrokerageId}_position_${rotationPosition}`,
  }
}

async function rehomePersonUnderReceivingBrokerage(
  supabase: ReturnType<typeof createServiceClient>,
  lead: LeadDistributionRow,
  targetBrokerageId: string,
  rotationPosition: number,
): Promise<void> {
  try {
    const { resolvePerson, linkPersonEvidence } = await import("@/lib/kernel/person-identity")
    const person = await resolvePerson(supabase, {
      brokerageId: targetBrokerageId,
      firstName: lead.first_name, lastName: lead.last_name, email: lead.email, phone: lead.phone ?? lead.phone_digits,
    })
    if (!person.ok) {
      if (person.reason !== "no_identity_anchor") console.warn(`[distribution-engine] person not re-homed under ${targetBrokerageId}: ${person.reason}`)
      return
    }
    const common = {
      brokerageId: targetBrokerageId, personId: person.personId, source: "platform_distribution",
      actor: { type: "system" as const, userId: null }, identity: person.identity,
      matchMethod: "dedup_match" as const, matchScore: 1,
    }
    const links = [
      linkPersonEvidence(supabase, { ...common, entityType: "lead", entityId: lead.id, detail: { stage: "distribution", distribution_brokerage_id: targetBrokerageId, rotation_position: rotationPosition, raw_record_id: lead.raw_record_id } }),
      ...(lead.raw_record_id ? [linkPersonEvidence(supabase, { ...common, entityType: "raw_scraped_lead", entityId: lead.raw_record_id, detail: { stage: "distribution", distribution_brokerage_id: targetBrokerageId, lead_id: lead.id } })] : []),
    ]
    for (const r of await Promise.all(links)) if (!r.ok) console.warn(`[distribution-engine] person evidence not recorded at distribution: ${r.reason}`)
  } catch (err) {
    console.warn("[distribution-engine] person re-home threw (distribution unaffected):", err instanceof Error ? err.message : String(err))
  }
}

export interface DistributionLedgerEntry {
  id: string
  zip_code: string | null
  brokerage_id: string
  brokerage_name: string | null
  lead_id: string | null
  raw_lead_id: string | null
  distributed_at: string | null
  rotation_position: number | null
  source_family: string | null
  motivation_type: string | null
  urgency_level: string | null
}

/**
 * The distribution ledger, read back — the READER half of
 * `platform_lead_distributions`.
 *
 * Every placement writes which lead went to which subscriber, when, at which
 * rotation slot, and what the lead looked like (source_family / motivation /
 * urgency). The engine itself only ever counts rows per zip for rotation; the
 * record of WHO received WHAT — the platform's answer when a subscriber asks
 * "are we actually getting our turn in this zip?" — had no reader until this.
 *
 * PLATFORM-ONLY by design: the ledger spans every tenant, so this loader is
 * for the superadmin platform board (behind requireSuperadmin), never a tenant
 * surface. Callers must gate before calling — this uses the service client.
 */
export async function loadRecentPlatformDistributions(limit = 50): Promise<
  { ok: true; entries: DistributionLedgerEntry[] } | { ok: false; error: string }
> {
  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("platform_lead_distributions")
    .select(
      "id, zip_code, brokerage_id, lead_id, raw_lead_id, distributed_at, rotation_position, source_family, motivation_type, urgency_level"
    )
    .order("distributed_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200))

  // supabase-js RESOLVES a refused read — an error here must not render as
  // "no distributions yet" on the board.
  if (error) return { ok: false, error: error.message }

  const rows = (data ?? []) as Array<Omit<DistributionLedgerEntry, "brokerage_name">>

  // Recipient names, best-effort: a failed name read degrades to the id, it
  // never hides a ledger row.
  const brokerageIds = [...new Set(rows.map((r) => r.brokerage_id).filter(Boolean))]
  const nameById = new Map<string, string>()
  if (brokerageIds.length > 0) {
    const { data: brokerages, error: bErr } = await supabase
      .from("brokerages")
      .select("id, name")
      .in("id", brokerageIds)
    if (bErr) console.error("[distribution-engine] brokerage name read failed:", bErr.message)
    for (const b of brokerages ?? []) {
      if ((b as { name?: string }).name) nameById.set((b as { id: string }).id, (b as { name: string }).name)
    }
  }

  return {
    ok: true,
    entries: rows.map((r) => ({ ...r, brokerage_name: nameById.get(r.brokerage_id) ?? null })),
  }
}

/**
 * Batch entry point — call after a scrape execution completes (and every 2 hours
 * from the platform-lead-distribution cron).
 * Picks up all platform-origin leads with no distribution yet (the PARKED set:
 * distribution_brokerage_id NULL) and re-attempts distribution. Returns counts
 * per outcome. No outcome deletes or deactivates a lead — suppressed / noZip /
 * noSubscribers leads simply remain parked and are re-attempted next sweep;
 * a lead leaves the pending set ONLY by being distributed (un-parked).
 */
export async function distributePendingPlatformLeads(params?: {
  limit?: number
}): Promise<{
  total: number
  distributed: number
  suppressed: number
  noZip: number
  noSubscribers: number
  failed: number
}> {
  const supabase = createServiceClient()
  const limit = params?.limit ?? 200

  const { data: pending, error } = await supabase
    .from("leads")
    .select("id")
    .eq("source_origin", "platform")
    .is("distribution_brokerage_id", null)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(limit)

  if (error || !pending) {
    return { total: 0, distributed: 0, suppressed: 0, noZip: 0, noSubscribers: 0, failed: 1 }
  }

  let distributed = 0
  let suppressed = 0
  let noZip = 0
  let noSubscribers = 0
  let failed = 0

  for (const row of pending) {
    const result = await distributePlatformLead({ leadId: (row as { id: string }).id })
    if (result.success && result.brokerageId) distributed++
    else if (result.reason === "suppressed_phone" || result.reason === "suppressed_email") suppressed++
    else if (result.reason === "no_zip_code") noZip++
    else if (result.reason === "no_subscribers_for_zip") noSubscribers++
    else if (result.reason !== "already_distributed" && result.reason !== "skip_non_platform_origin") failed++
  }

  return { total: pending.length, distributed, suppressed, noZip, noSubscribers, failed }
}
