"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { insertReferralPartner, recordReferral, recordSpherePartnerIntent } from "@/lib/referrals/referral-record"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role" // lane FX-B (P2-3): the keeping agent or a tenant admin
import {
  DEFAULT_REFERRAL_STATUS,
  isReferralStatus,
  canAdvanceReferral,
  REFERRAL_TERMINAL_WON,
  type ReferralStatus,
} from "@/lib/referrals/referral-status"
import {
  isReferralPartnerType,
  isReferralAgreementType,
  REFERRAL_PARTNER_TYPES,
  REFERRAL_AGREEMENT_TYPES,
  referralPartnerTypeLabel,
  vendorCategoriesForPartnerType,
  spherePartnerMoneyRefusal,
} from "@/lib/referrals/partner-vocabulary"
import { isSpherePartner } from "@/lib/contact-types" // lane FX-B: THE sphere kind (partner_type 'sphere')
import { VENDOR_CATEGORY_LABELS } from "@/lib/kernel/vendor-categories"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type ReferralPartnerRow = {
  id: string
  agent_id: string
  brokerage_id: string
  partner_name: string
  partner_type: string
  agreement_type: string
  /** Captured by createPartner and by the business-card scan. They were absent
   *  from this type, so every surface that listed partners could only ever show
   *  a name — the contact details were written and then invisible. */
  email: string | null
  phone: string | null
  /** Same class as email/phone above: `referral_partners.company_name` exists
   *  live and listPartnersWithReferrals selects `*`, so the value was always on
   *  the wire — it was simply undeclared here, which made the credit-pipeline
   *  partner picker unable to fall back to the company when a partner has no
   *  personal name (`p.partner_name || p.company_name || "Unnamed partner"`).
   *  Declared rather than dropped from the consumer: the data is real. */
  company_name: string | null
  agreement_date: string | null
  notes: string | null
  commission_split_percentage: number | null
  referral_fee_flat: number | null
  total_referrals_sent: number
  total_referrals_received: number
  total_value_generated: number
  active: boolean
  created_at: string
  /** Lane SP2: the existing link columns — the vendors row this partner was promoted onto, and the platform user they are. */
  vendor_id?: string | null
  user_id?: string | null
  /** Lane SP2: the recruits row an agent partner was added to (raw_recruit_prospects source 'referral_partner'), when known. */
  recruit_id?: string | null
}

export type ReferralRow = {
  id: string
  brokerage_id: string
  agent_id: string
  /** nullable in Postgres — a referral does not have to come from a partner. */
  partner_id: string | null
  referred_contact_id: string | null
  /** MIRRORS referrals_status_check — see lib/referrals/referral-status.ts for
   *  the constraint and for what each surface used to believe instead. The union
   *  used to be spelled out here and carried 5 of the 7: `assigned` and `lost`
   *  were missing, so a referral handed to an agent or written off could not be
   *  represented at all and updateReferralStatus could not be asked for them. */
  status: ReferralStatus
  referred_lead_id: string | null
  referral_name: string | null
  referral_source: string | null
  notes: string | null
  commission_amount: number | null
  value_estimate: number | null
  closed_at: string | null
  /** Stamped alongside closed_at when the referral reaches REFERRAL_TERMINAL_WON.
   *  A live `referrals` column (schema-snapshot) that the ROI rollups read and
   *  this projection did not carry, so nothing typed here could ever set it —
   *  merged in with the writer, BURN-C 2026-09-04. */
  converted_at: string | null
  created_at: string
  referral_partners?: Pick<ReferralPartnerRow, "partner_name" | "partner_type"> | null
}

export type CreateReferralParams = {
  /** OPTIONAL because referrals.partner_id is nullable and a referral does not
   *  always come from a partner record — a past client sends you a name, and
   *  there is no partner to point at. This used to be required, which is why
   *  referral-pipeline-panel.tsx invents a partner row just to satisfy it and
   *  then deletes it again if the referral insert fails. Only the orphaned
   *  multi-persona.ts:trackReferral could record a partner-less referral, and
   *  nothing called it. */
  partnerId?: string
  /** contacts.id of the CURRENT CUSTOMER who gave the business the name. Owner, 2026-12-21: "they are only referrals if
   *  the current customer gives the business their name … or some other agent provides us the referrals info so that
   *  they can get a cut of the commission" — so a referral names a referrer: this contact, or partnerId (the referral
   *  partner — an outside agent on a split is one). createReferral refuses a referral with neither. */
  referrerContactId?: string
  referralSource?: string
  commissionAmount?: number
  /** referrals.value_estimate — what the referral is thought to be WORTH, which
   *  is not the same number as the commission on it. The pipeline cards read
   *  this column; the create dialog labels its field "Potential Value" and had
   *  nowhere to send it, so it was being folded into commissionAmount. */
  valueEstimate?: number
  /** referrals.notes — free text about the referral. The create dialog's Notes
   *  box was being sent as `referralSource`, which is meant to record WHERE the
   *  referral came from, not what was said about it. */
  notes?: string
  referredPerson?: {
    firstName?: string
    lastName?: string
    email?: string
    phone?: string
  }
  /** Where the referral starts. Defaults to `received`, which is what this
   *  function used to hard-code — a referral that arrives already assigned or
   *  already lost could not be recorded as such. */
  status?: ReferralStatus
  /** The LEAD this referral points at, when it is a lead rather than a contact.
   *  referrals.referred_lead_id was written by exactly one function in the
   *  codebase — an orphan with no callers — so in practice it was never set. */
  referredLeadId?: string
  /** ── WHO SENT THIS REFERRAL, and what it might be worth ────────────────────
   *  MERGED IN (§1.1, BURN-C 2026-09-04) from the deleted
   *  lib/kernel/reputation.ts:createReferralRequest, which was the only writer of
   *  these three columns and had no caller. All three are READ on live surfaces
   *  and so were readers with no writer:
   *    · referred_by / source_contact_name — app/referrals/pipeline/page.tsx:123-129
   *      renders "who sent this" from `referrer_contact || referred_by ||
   *      source_contact_name`, and app/referrals/page.tsx:167 groups the top
   *      referrers on the same pair. With nothing writing either column, the only
   *      referrals that could ever show a referrer were those with a linked
   *      contact — a referral phoned in by a name with no contact record showed
   *      blank for ever.
   *    · commission_potential — lib/agents/referral-closer.ts:31 prefers it over
   *      value_estimate when ranking which referral to chase. Always null, so the
   *      closer always fell through to the weaker signal. */
  /** Free-text referrer when no contact record is linked. */
  referredBy?: string
  /** Display name of the referring party, when it is known but unlinked. */
  sourceContactName?: string
  /** Expected commission on this referral — a different unit from value_estimate
   *  (what the referral is WORTH); see app/referrals/page.tsx:151. */
  commissionPotential?: number
}

export type CreatePartnerParams = {
  partnerName: string
  partnerType: string
  agreementType: string
  commissionSplitPercentage?: number
  referralFeeFlat?: number
  /** How the agent knows this partner. The business-card scan flow has always
   *  collected it ("Met at open house, strong referral network...") and it was
   *  dropped at submit — so the one piece of context that makes a partner row
   *  worth anything six months later never arrived. */
  notes?: string
  /** The partner's contact details and the date the arrangement was signed.
   *
   *  These three were the ONLY thing the orphaned multi-persona.ts:
   *  createReferralPartner captured that this function did not — which made it
   *  impossible to retire without losing them. A referral partner you cannot
   *  email or phone is a name in a list, and agreement_date is what says the
   *  arrangement is real and when it started. They belong on the wired path. */
  email?: string
  phone?: string
  /** ISO date (YYYY-MM-DD) — referral_partners.agreement_date is a DATE column. */
  agreementDate?: string
}

// ─── ACTIONS ─────────────────────────────────────────────────────────────────

export async function createReferral(params: CreateReferralParams): Promise<{ id: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.") // wave 159 (159F6): staff seat before the service client
  const db = createServiceClient()

  // Step 0: WHO REFERRED. Wave 159 Dec 22 (lane RF, owner §5): "Anyone can provide a referral" — a contact of any kind, a
  // referral partner, or a name typed in (referredBy). TOMBSTONE: the refusal that stood here ("A referral comes from a current
  // customer or a referral partner") enforced the superseded 2026-12-21 rule; the referrer contact / partner are still read in
  // THIS tenant (never trusted from the body, §4) — by the workflow, recordReferral, so every door checks them the same way.
  const referrerContactId = (params.referrerContactId ?? "").trim() || null
  const partnerIdIn = (params.partnerId ?? "").trim() || null
  const referredLeadId: string | null = params.referredLeadId ?? null

  // referrals.referral_name is what every pipeline card renders. Nothing wrote
  // it, so every card created through the app rendered a blank title even though
  // the create dialog asks for the name and makes it required.
  const referralName =
    [params.referredPerson?.firstName, params.referredPerson?.lastName]
      .filter((p) => p && p.trim())
      .join(" ")
      .trim() || null

  // Steps 1–4 — THE ONE GOVERNED REFERRAL WORKFLOW (lib/referrals/referral-record.ts recordReferral): the referrer read in this
  // tenant, THE identity verdict, the DIRECT BOOK branch (the referrer's own active agent → an assigned contact at once) or the
  // GENERAL branch (landReferredPerson → a brokerage lead / raw intake), the one insert (insertReferralRecord), the partner
  // counter (increment_referral_received) and REFERRAL_RECEIVED — idempotent on the action ledger. TOMBSTONE: those steps
  // stood here inline (landReferredPerson → insertReferralRecord → the counter → emitKernelEvent); they moved into the
  // workflow so the AI ISA tool and the import run the same ones.
  const recorded = await recordReferral(db, {
    brokerageId,
    channel: "staff_referral",
    enteredByUserId: userId, // lifecycle_events.actor_user_id FKs users(id) — agentId is agents(id)
    fallbackAgentId: agentId, // credited only when no referrer's book applies
    referrer: { contactId: referrerContactId, partnerId: partnerIdIn, name: params.referredBy?.trim() || params.sourceContactName?.trim() || null },
    referred: {
      firstName: params.referredPerson?.firstName?.trim() || null,
      lastName: params.referredPerson?.lastName?.trim() || null,
      email: params.referredPerson?.email ?? null,
      phone: params.referredPerson?.phone ?? null,
    },
    referredLeadId,
    status: params.status ?? DEFAULT_REFERRAL_STATUS,
    referralName,
    referralSource: params.referralSource ?? null,
    commissionAmount: params.commissionAmount ?? null,
    valueEstimate: params.valueEstimate ?? null,
    commissionPotential: params.commissionPotential ?? null,
    referredBy: params.referredBy ?? null,
    sourceContactName: params.sourceContactName ?? null,
    notes: params.notes ?? null,
  })
  if (!recorded.ok || !recorded.referralId) {
    throw new Error(`Failed to create referral: ${recorded.reason ?? recorded.refused ?? "not recorded"}`)
  }
  return { id: recorded.referralId }
}

export async function updateReferralStatus(
  referralId: string,
  status: ReferralStatus,
  closedData?: { commissionAmount?: number }
): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  // A server action's arguments are client input — the TYPE is a compile-time
  // promise, not a runtime one. Both call sites used to cast with `as any`, so a
  // stage the constraint refuses reached the UPDATE and came back as a raw
  // Postgres check_violation. Reject it here, in language the agent can read.
  if (!isReferralStatus(status)) {
    throw new Error(`"${status}" is not a referral status this system records.`)
  }

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.") // wave 159 (159F6): staff seat before the service client
  const db = createServiceClient()

  // ── MERGED IN (orphan doctrine §1.1, BURN-C 2026-09-04) ────────────────────
  // Three capabilities ported from the duplicate
  // app/actions/reputation-kernel.ts:advanceReferralStatusAction →
  // lib/kernel/reputation.ts:advanceReferralStatus, both now deleted. Lane L6
  // recorded on 2026-09-03 that this survivor was NOT strictly more complete and
  // that the merge had to happen before the duplicate could go; this is it.
  //
  // (1) THE STAGE GRAPH. isReferralStatus above proves the value is STORABLE, not
  // that the move is LEGAL — so a referral could jump `received` → `closed`,
  // skipping every stage, and the pipeline's own order meant nothing. The graph
  // now lives beside the vocabulary it is written in (§6).
  const { data: currentReferral, error: currentErr } = await db
    .from("referrals")
    .select("status")
    .eq("id", referralId)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (currentErr) throw new Error(`Failed to read referral: ${currentErr.message}`)
  // No row ⇒ wrong referral or wrong tenant. The UPDATE below would match nothing
  // and resolve CLEANLY (CLAUDE.md §3), reporting a stage change that never
  // happened, so the refusal has to be caught here.
  // The binding is named for what it HOLDS. As `current` it said nothing about a
  // referral, so this guard tested one noun and blamed another as far as any
  // reader — or the honesty guard — could tell, and the sentence is the accurate
  // half of the pair.
  if (!currentReferral) throw new Error("Referral not found, or not owned by this agent.")

  const previousStatus = (currentReferral as { status: string }).status
  if (previousStatus !== status) {
    const verdict = canAdvanceReferral(previousStatus, status)
    if (!verdict.ok) {
      throw new Error(
        `A referral cannot move from "${previousStatus}" to "${status}". From here it can go to: ${verdict.allowed.join(", ") || "nowhere — this is a terminal stage"}.`,
      )
    }
  }

  const updates: Partial<ReferralRow> = { status }
  if (status === REFERRAL_TERMINAL_WON) {
    const wonAt = new Date().toISOString()
    updates.closed_at = wonAt
    // (2) converted_at. Both columns exist on `referrals` and BOTH are read —
    // closed_at is what this action always stamped, converted_at is what the
    // ReferralRow projection and the ROI rollups read. Stamping only one left
    // every ROI number reading a null on a referral that had in fact converted.
    updates.converted_at = wonAt
    if (closedData?.commissionAmount !== undefined) {
      updates.commission_amount = closedData.commissionAmount
    }
  }

  const { error } = await db
    .from("referrals")
    .update(updates)
    .eq("id", referralId)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)

  if (error) throw new Error(`Failed to update referral: ${error.message}`)

  // (3) THE LIFECYCLE EVENT. A stage change is a lifecycle transition and
  // lib/kernel/events.ts:9 requires each to map to exactly one KernelEvent; this
  // rail wrote the column and told the OS nothing, so no sequence, notification
  // or portal card ever fired on a referral advancing or converting. Best-effort
  // behind the write, matching every other emit in this file: the stage change
  // has already landed and a fan-out failure must not turn it into a throw the
  // caller retries.
  try {
    await emitKernelEvent({
      event: status === REFERRAL_TERMINAL_WON ? KernelEvent.REFERRAL_CONVERTED : KernelEvent.REFERRAL_ADVANCED,
      brokerageId,
      entityType: "referral",
      entityId:   referralId,
      actorUserId: userId,
      metadata:   { from: previousStatus, to: status },
    })
  } catch (err) {
    console.warn("[updateReferralStatus] referral lifecycle event emit failed:", (err as any)?.message)
  }

  // If closed: bump total_value_generated on partner
  if (status === "closed" && closedData?.commissionAmount) {
    const { data: ref } = await db
      .from("referrals")
      .select("partner_id, commission_amount")
      .eq("id", referralId)
      .single()

    if (ref?.partner_id) {
      const { data: partner } = await db
        .from("referral_partners")
        .select("total_value_generated")
        .eq("id", ref.partner_id)
        .single()

      if (partner) {
        await sentinelWrite(db, db
          .from("referral_partners")
          .update({
            total_value_generated:
              (partner.total_value_generated ?? 0) + (closedData.commissionAmount ?? 0),
          })
          .eq("id", ref.partner_id), { table: "referral_partners", flow: "referral_partners_write", reason: "partner value counter (reporting)" })
      }
    }
  }
}

/**
 * Draft the thank-you note for a converted referral.
 *
 * BUILT HERE (§1.1, lane N3a 2026-09-01) to replace the deleted
 * app/api/referrals/thank-you-draft/route.ts, which bypassed both AI rails: a raw
 * `generateText` call (so the spend was never booked to ai_tool_usage and the
 * prompt never passed Data Guard) carrying UNSCRUBBED contact notes, and a
 * body-supplied contactId read with no tenancy at all. This action:
 *   · anchors the referral to the SESSION's agent + brokerage (§4) and derives
 *     the referrer contact from the referral row — never from the caller;
 *   · reads every row through destructured { data, error } (§3);
 *   · generates through generateAIResponse, the routed rail — Data Guard scrubs
 *     the prompt at the model boundary and the spend books to ai_tool_usage.
 *
 * The draft is RETURNED, not sent: the appreciation flow on this pipeline is a
 * physical card a human writes and posts (see the pipeline page's note on
 * "Mark Thank-You Sent") — this hands the agent words to copy, nothing more.
 */
export async function draftReferralThankYou(referralId: string): Promise<{
  success: boolean
  draft?: string
  error?: string
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId || !agentId) {
    return { success: false, error: "Your account is not linked to an agent profile yet." }
  }
  // WAVE 155 (lane 155R19): ONE receipt for the draft (session user, SESSION tenant); the model's spend is booked by the AI cost ledger, not here.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId, action: "referral.thank_you.draft", actor: { type: "user", userId: user.id, agentId }, subject: { type: "referral", id: referralId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const db = createServiceClient()

  // The referral must be THIS agent's, in THIS tenant — same anchor as
  // sendReferralThankYou above.
  const { data: referral, error: referralError } = await db
    .from("referrals")
    .select("id, referral_name, referrer_contact_id")
    .eq("id", referralId)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (referralError) return { success: false, error: `Could not load that referral: ${referralError.message}` }
  if (!referral) return { success: false, error: "Referral not found" }

  // The recipient is the REFERRER (the person being thanked), resolved from the
  // referral row itself and read tenant-scoped.
  let referrerName = "there"
  let referrerNotes: string | null = null
  if (referral.referrer_contact_id) {
    const { data: referrer, error: referrerError } = await db
      .from("contacts")
      .select("first_name, last_name, notes")
      .eq("id", referral.referrer_contact_id)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (referrerError) {
      return { success: false, error: `Could not load the referrer: ${referrerError.message}` }
    }
    if (referrer) {
      referrerName = `${referrer.first_name ?? ""} ${referrer.last_name ?? ""}`.trim() || "there"
      referrerNotes = referrer.notes ?? null
    }
  }

  const { data: agentRow, error: agentRowError } = await db
    .from("users")
    .select("first_name, last_name")
    .eq("id", userId)
    .maybeSingle()
  if (agentRowError) {
    console.error("[draftReferralThankYou] agent name read failed:", agentRowError.message)
  }
  const agentName = agentRow
    ? `${agentRow.first_name ?? ""} ${agentRow.last_name ?? ""}`.trim() || "your agent"
    : "your agent"

  try {
    const { generateAIResponse } = await import("@/lib/ai/models")
    const response = await generateAIResponse({
      system: `You are a real estate agent assistant writing a warm, genuine thank-you message on behalf of ${agentName}.
Keep the tone personal, concise (3-5 sentences), and grateful without being over-the-top.
Do NOT include placeholders — write the full message ready to send.`,
      prompt: `Write a thank-you message to ${referrerName} for referring ${referral.referral_name || "a client"} to me.
${referrerNotes ? `Context about this person: ${referrerNotes}` : ""}
The referral has converted, so express genuine appreciation and mention I look forward to continuing to be a resource for them.`,
      metadata: {
        userId,
        brokerageId,
        agentId,
        feature: "email_generation",
      },
    })
    return { success: true, draft: response.text }
  } catch (error) {
    console.error("[draftReferralThankYou] generation failed:", (error as Error).message)
    return { success: false, error: "Could not draft the note — please try again." }
  }
  })
}

export async function sendReferralThankYou(referralId: string): Promise<{ success: true }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.") // wave 159 (159F6): staff seat before the service client
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof sendReferralThankYou> => {
  const db = createServiceClient()

  const { error } = await db
    .from("referrals")
    .update({
      thank_you_sent: true,
      thank_you_sent_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", referralId)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)

  if (error) throw new Error(`Failed to send thank you: ${error.message}`)
  return { success: true }
  }; const r = await ledgerSessionAction({ brokerageId: brokerageId!, action: "referral.thank_you.mark_sent", actor: { type: "user", userId: user.id }, subject: { type: "referral", id: referralId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act); if (!r.success) throw new Error(r.error ?? "Failed to send thank you: not recorded"); return { success: true as const }
}

export async function createPartner(params: CreatePartnerParams): Promise<{ id: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.") // wave 159 (159F6): staff seat before the service client
  const db = createServiceClient()

  // VOCABULARY GATE — before anything else, because a value the CHECK refuses
  // takes the whole flow down at the INSERT below with
  // `violates check constraint "referral_partners_partner_type_check"`, and the
  // two surfaces that call this have both shipped values it refuses: the
  // referrals screen once sent Title-Case display labels, and the business-card
  // scanner sent agreement_type 'referral_fee'. Every one of those adds failed,
  // forever, and the agent was shown "Please try again" — a message about a
  // transient problem for a permanent one.
  //
  // Refused HERE, in the vocabulary's own terms, naming the values that are
  // storable. The RESPA gate below runs after, so a malformed partner_type can
  // never reach guardVendorReferralFee's `category` and be classified.
  if (!isReferralPartnerType(params.partnerType)) {
    throw new Error(
      `"${params.partnerType}" is not a storable partner type. Choose one of: ` +
        REFERRAL_PARTNER_TYPES.map((t) => t.value).join(", "),
    )
  }
  if (!isReferralAgreementType(params.agreementType)) {
    throw new Error(
      `"${params.agreementType}" is not a storable agreement type. Choose one of: ` +
        REFERRAL_AGREEMENT_TYPES.map((t) => t.value).join(", "),
    )
  }

  // THE SPHERE CARRIES NO MONEY (lane FX-B; owner "Add sphere type", m1591): a friend, family member or neighbor is never paid
  // a referral fee or a split and has no standing arrangement — refused in words here, before the CHECK would refuse the row.
  const sphereMoney = spherePartnerMoneyRefusal({
    partnerType: params.partnerType, agreementType: params.agreementType,
    commissionSplitPercentage: params.commissionSplitPercentage ?? null, referralFeeFlat: params.referralFeeFlat ?? null,
  })
  if (sphereMoney) throw new Error(sphereMoney)

  // RESPA GATE — the platform structurally blocks a referral/kickback fee against a settlement-service
  // partner (lender, title, attorney, appraiser, inspector, surveyor). The refusal is recorded on the
  // immutable compliance ledger; the agent sees the RESPA kickback notice, not a generic error.
  const hasFee = (params.referralFeeFlat ?? 0) > 0 || (params.commissionSplitPercentage ?? 0) > 0
  if (hasFee) {
    const { guardVendorReferralFee, respaKickbackNotice } = await import("@/lib/compliance/vendor-respa")
    const verdict = await guardVendorReferralFee(db, {
      brokerageId,
      actorUserId: user.id,
      actorRole: "agent",
      category: params.partnerType,
      partnerName: params.partnerName,
      hasFee,
      feeType: (params.referralFeeFlat ?? 0) > 0 ? "flat_referral_fee" : "commission_split",
    })
    if (!verdict.allowed) {
      throw new Error(`${verdict.reason ?? "Referral fee not permitted."}\n\n${respaKickbackNotice()}`)
    }
  }

  // TOMBSTONE (wave 159 Dec 22, lane SP — §1 case 1): the referral_partners INSERT that stood here moved VERBATIM to the ONE
  // partner insert, lib/referrals/referral-record.ts insertReferralPartner, which the sphere route (captureContact →
  // fileRelationshipPartner — owner: "sphere is only a contact if they buy or sell with us, otherwise they are a partner") shares.
  // This door's gates above (staff seat, vocabulary, RESPA) still run first; the row it writes is unchanged.
  if (!agentId) throw new Error("Agent profile not found. Please complete onboarding.")
  return insertReferralPartner(db, {
    brokerageId, agentId,
    partnerName: params.partnerName, partnerType: params.partnerType, agreementType: params.agreementType,
    email: params.email, phone: params.phone, agreementDate: params.agreementDate || null,
    commissionSplitPercentage: params.commissionSplitPercentage ?? null, referralFeeFlat: params.referralFeeFlat ?? null,
    notes: params.notes,
  })
}

/**
 * Delete a partner record by ID. Used for compensating-transaction cleanup when
 * referral creation fails after a partner has already been inserted.
 */
export async function deletePartner(partnerId: string): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { agentId, brokerageId, userId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.") // wave 159 (159F6): staff seat before the service client
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof deletePartner> => {
  const db = createServiceClient()

  const { data: deleted, error } = await db
    .from("referral_partners")
    .delete()
    .eq("id", partnerId)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (error) throw new Error(`Failed to delete partner: ${error.message}`)
  if (!deleted || deleted.length === 0) {
    console.warn(`[deletePartner] No row deleted for partnerId=${partnerId} — may have already been removed or ownership mismatch`)
  }
  }; const r = await ledgerSessionAction({ brokerageId: brokerageId!, action: "referral.partner.delete", actor: { type: "user", userId: user.id }, subject: { type: "referral_partner", id: partnerId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act); if (r && !r.success) throw new Error(r.error ?? "Failed to delete partner: not recorded")
}

export async function listPartnersWithReferrals(): Promise<{
  partners: ReferralPartnerRow[]
  referrals: ReferralRow[]
  recruitLinkError?: string
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")

  const { agentId, brokerageId } = await getAgentContext()

  // ABSORBED (wave 16) from the retired /api/dashboard/data `referrals` branch:
  // a refused read reported as a FAILURE, and an unresolved identity refused
  // rather than filtered on.
  //
  // Both reads below run on the SERVICE client, which has no RLS to fall back
  // on, and neither destructured `error` — so a refusal arrived as `undefined`,
  // became `[]`, and rendered "you have no referral partners". The identity was
  // not checked either: with a null agentId this filtered `agent_id=eq.null`,
  // which is not the same query anyone intended and is certainly not this
  // agent's book.
  if (!brokerageId) throw new Error("Your account is not linked to a brokerage yet.")
  if (!agentId) throw new Error("Agent profile not found. Please complete onboarding.")

  const db = createServiceClient()

  const [
    { data: partners, error: partnersError },
    { data: referrals, error: referralsError },
  ] = await Promise.all([
    // Lane SP2: INACTIVE partners stay on the list (the screen marks them; a retired sphere partner names the contact they
    // became). Every picker that offers a partner filters to active ones — listReferrerChoices below, the referral and
    // calculator pickers on app/dashboard/agent/referrals/page.tsx, the credit-pipeline picker.
    db
      .from("referral_partners")
      .select("*")
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)
      .order("active", { ascending: false })
      .order("created_at", { ascending: false }),
    db
      .from("referrals")
      .select("*, referral_partners(partner_name, partner_type)")
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(200),
  ])

  if (partnersError) throw new Error(`Could not load referral partners: ${partnersError.message}`)
  if (referralsError) throw new Error(`Could not load referrals: ${referralsError.message}`)

  // Lane SP2: which agent partners are already in recruiting (the intake row the staff action wrote — source 'referral_partner',
  // source_record_id = the partner). A refused read is SAID (recruitLinkError), never rendered as "not in recruiting".
  const rows = (partners ?? []) as ReferralPartnerRow[]
  const agentPartnerIds = rows.filter((p) => p.partner_type === "real_estate_agent").map((p) => p.id)
  let recruitLinkError: string | null = null
  if (agentPartnerIds.length > 0) {
    const { data: raws, error: rawErr } = await db.from("raw_recruit_prospects").select("source_record_id, recruit_id")
      .eq("brokerage_id", brokerageId).eq("source", PARTNER_RECRUIT_SOURCE).in("source_record_id", agentPartnerIds)
    if (rawErr) recruitLinkError = `Could not check which partners are already in recruiting: ${rawErr.message}`
    else {
      const byPartner = new Map(((raws ?? []) as Array<{ source_record_id: string; recruit_id: string | null }>).map((r) => [r.source_record_id, r.recruit_id]))
      for (const p of rows) if (byPartner.has(p.id)) p.recruit_id = byPartner.get(p.id) ?? null
    }
  }

  return {
    partners: rows,
    referrals: (referrals ?? []) as ReferralRow[],
    ...(recruitLinkError ? { recruitLinkError } : {}),
  }
}

/**
 * Who can be named as the referrer (owner, 2026-12-21): the tenant's CURRENT CUSTOMERS (contacts) and its referral
 * partners (an outside agent on a commission split is one). Read through the seat's own RLS client, so an agent lists
 * the contacts it can see and nothing more. Feeds the "Referred by" picker in referral-pipeline-panel.tsx.
 */
export async function listReferrerChoices(): Promise<{
  customers: Array<{ id: string; name: string }>
  partners: Array<{ id: string; name: string }>
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Unauthorized")
  const { brokerageId } = await getStaffAgentContext()
  if (!brokerageId) throw new Error("Referrals are recorded by brokerage staff. Sign in with a staff account.")
  const [c, p] = await Promise.all([
    supabase.from("contacts").select("id, first_name, last_name, deleted_at").eq("brokerage_id", brokerageId)
      .order("last_name", { ascending: true }).limit(500),
    // Lane SP2: only ACTIVE partners can be named as the referrer — a retired partner (carried onto a contact, or removed)
    // stays visible on the partner list, never in this picker.
    supabase.from("referral_partners").select("id, partner_name").eq("brokerage_id", brokerageId).eq("active", true)
      .order("partner_name", { ascending: true }).limit(200),
  ])
  if (c.error) throw new Error(`Could not load customers: ${c.error.message}`)
  if (p.error) throw new Error(`Could not load referral partners: ${p.error.message}`)
  const customers = ((c.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; deleted_at?: string | null }>)
    .filter((r) => !r.deleted_at)
    .map((r) => ({ id: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Unnamed customer" }))
  const partners = ((p.data ?? []) as Array<{ id: string; partner_name: string | null }>)
    .map((r) => ({ id: r.id, name: (r.partner_name ?? "").trim() || "Unnamed partner" }))
  return { customers, partners }
}

// ═══ PARTNER PROMOTIONS — through the EXISTING doors, from a staff click (wave 159 Dec 22, lane SP2) ═════════════════════════════
// Owner, 2026-12-22: "a partner can become a vendor and part of the vendor marketplace and a user of the platform"; "a partner is a
// partner that may help us with a transaction or could become a customer"; asked who gets a sphere friend who wants to buy: "Their
// agent directly". Nothing here is automatic and no door is new: the vendor door (lib/kernel/vendors.ts createVendorRecord with
// fromPartnerId — the same verification and onboarding as a vendor added by hand), the vendor seat invite (app/actions/
// vendor-invite.ts inviteVendorToPlatformAction, reached from the partner card), the recruiting intake (lib/recruit-pipeline/
// recruit-processor.ts processRawRecruit) and the direct-book workflow (lib/referrals/referral-record.ts recordSpherePartnerIntent).
// The tenant is the SESSION's (getStaffAgentContext — the vendor door's own gate); a refusal is said in words, fail closed.

/** raw_recruit_prospects.source for an agent partner added to recruiting (source_record_id = referral_partners.id — the link). */
const PARTNER_RECRUIT_SOURCE = "referral_partner"

export type PartnerActionResult = {
  success: boolean
  error?: string
  warning?: string | null
  vendorId?: string | null
  /** promotePartnerToVendor: the partner was already linked to this vendor — no second vendor was created. */
  alreadyLinked?: boolean
  /** promotePartnerToVendor (lane FX-C): a vendor with the partner's name already exists — OFFERED for staff to confirm the link
   *  (call again with linkVendorId); nothing was created or linked. */
  linkOffer?: { vendorId: string; vendorName: string }
  /** promotePartnerToVendor (lane FX-C): staff confirmed — the partner was linked to that EXISTING vendor; no vendor was created. */
  linkedExisting?: boolean
  /** promotePartnerToVendor: several vendor categories fit this partner type — staff choose one (nothing was created). */
  chooseCategory?: Array<{ value: string; label: string }>
  recruitId?: string | null
  /** addPartnerToRecruiting (lane FX-B, P3-3): same-named recruits a NAME alone cannot link — for staff to confirm; nothing was added. */
  recruitCandidates?: string[]
  contactId?: string | null
}

type PartnerSeat = { ok: true; userId: string; brokerageId: string; agentId: string | null; userType: string | null } | { ok: false; error: string }
async function partnerStaffSeat(): Promise<PartnerSeat> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId) return { ok: false, error: "Sign in with a staff account to manage partners." }
  if (!ctx.brokerageId) return { ok: false, error: "Partners are managed by brokerage staff. Sign in with a staff account." }
  return { ok: true, userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, userType: ctx.userType ?? null }
}

/**
 * WHO MAY ACT ON A PARTNER (lane FX-B, review P2-3): the agent who KEEPS it (referral_partners.agent_id = the session's agent), or
 * a tenant admin — TENANT_ADMIN_USER_TYPES by users.user_type or by a role grant pinned to THIS tenant (resolveTenantAdmin, the
 * rule RLS reads). Any other staff seat in the tenant is refused in words. Asked BEFORE the service client writes anything; a grant
 * read the database refused fails CLOSED (refused, never "not an admin, so…" nor "nobody checked, so fine"). Returns null = allowed.
 */
async function partnerActorRefusal(db: ReturnType<typeof createServiceClient>, seat: Extract<PartnerSeat, { ok: true }>, partner: Pick<PartnerRecord, "agent_id">, nothing: string): Promise<string | null> {
  if (seat.agentId && partner.agent_id && partner.agent_id === seat.agentId) return null
  const admin = await resolveTenantAdmin(db, seat.userId, { user_type: seat.userType, brokerage_id: seat.brokerageId })
  if (!admin.ok) return `Your authority over this partner could not be checked (${admin.error}) — ${nothing}`
  if (admin.isTenantAdmin) return null
  return `Only the agent who keeps this partner, or a brokerage admin, can do this — ${nothing}`
}

/**
 * RESPA ON A PARTNER'S STANDING FEE (lane FX-B, review P2-1): a partner already carrying a flat referral fee or a commission split,
 * moved onto a settlement-service type (retyped) or a settlement-service vendor category (promoted), would carry the fee onto a
 * settlement service — the kickback createPartner's gate refuses at the door. The SAME gate (guardVendorReferralFee — the block is
 * recorded on the compliance ledger) judges the NEW type / category against the STORED fee columns. Returns the refusal, or null.
 */
async function partnerFeeRespaRefusal(db: ReturnType<typeof createServiceClient>, seat: Extract<PartnerSeat, { ok: true }>, partner: PartnerRecord, category: string): Promise<string | null> {
  const hasFee = (partner.referral_fee_flat ?? 0) > 0 || (partner.commission_split_percentage ?? 0) > 0
  if (!hasFee) return null
  const { guardVendorReferralFee, respaKickbackNotice } = await import("@/lib/compliance/vendor-respa")
  const verdict = await guardVendorReferralFee(db, {
    brokerageId: seat.brokerageId, actorUserId: seat.userId, actorRole: seat.userType || "agent", category,
    partnerName: partner.partner_name, hasFee,
    feeType: (partner.referral_fee_flat ?? 0) > 0 ? "flat_referral_fee" : "commission_split",
  })
  return verdict.allowed ? null : `${verdict.reason ?? "Referral fee not permitted."}\n\n${respaKickbackNotice()}`
}

type PartnerRecord = { id: string; agent_id: string | null; partner_name: string | null; company_name: string | null; email: string | null; phone: string | null; partner_type: string | null; agreement_type: string | null; vendor_id: string | null; user_id: string | null; active: boolean | null; notes: string | null; commission_split_percentage: number | null; referral_fee_flat: number | null }
async function readTenantPartner(db: ReturnType<typeof createServiceClient>, brokerageId: string, partnerId: string): Promise<{ partner: PartnerRecord | null; error: string | null }> {
  const { data, error } = await db.from("referral_partners")
    .select("id, agent_id, partner_name, company_name, email, phone, partner_type, agreement_type, vendor_id, user_id, active, notes, commission_split_percentage, referral_fee_flat")
    .eq("id", partnerId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { partner: null, error: `The partner could not be read (${error.message}) — nothing changed.` }
  return { partner: (data ?? null) as PartnerRecord | null, error: null }
}

/**
 * PARTNER → VENDOR (owner: "a partner can become a vendor and part of the vendor marketplace"). The partner's name (its company
 * when it has one), email and phone are carried; partner_type maps onto vendors.category through the DERIVED inverse of the card
 * map (lib/referrals/partner-vocabulary.ts vendorCategoriesForPartnerType) — one candidate is used, several are offered for staff
 * to choose, none is REFUSED in words (never guessed). The vendor door itself refuses another tenant's partner and an already-linked
 * one (returning its vendor — no second vendor). Ledgered here (referral.partner.promote_vendor) beside the door's own
 * VENDOR_RECORD_CREATED event.
 */
export async function promotePartnerToVendor(input: { partnerId: string; category?: string | null; linkVendorId?: string | null }): Promise<PartnerActionResult> {
  const seat = await partnerStaffSeat()
  if (!seat.ok) return { success: false, error: seat.error }
  const db = createServiceClient()
  const read = await readTenantPartner(db, seat.brokerageId, String(input?.partnerId ?? ""))
  if (read.error) return { success: false, error: read.error }
  const partner = read.partner
  if (!partner) return { success: false, error: "That partner is not in your brokerage — no vendor was created." }
  const notAllowed = await partnerActorRefusal(db, seat, partner, "no vendor was created.")
  if (notAllowed) return { success: false, error: notAllowed }
  if (partner.vendor_id) return { success: false, alreadyLinked: true, vendorId: partner.vendor_id, error: "This partner is already a vendor — no second vendor was created." }
  if (isSpherePartner(partner)) return { success: false, error: "A sphere-of-influence partner (friend, family or neighbor) is not a business — there is no vendor to create. If they run one, add it as its own partner. No vendor was created." }
  // LANE FX-C — STAFF CONFIRM THE OFFERED LINK to a same-named EXISTING vendor (the offer below; the referral runner's suggestion).
  // The SAME vendor RESPA gate a new vendor passes judges the partner's stored fee against THAT vendor's category (legal 4), then
  // the link is written through the vendor kernel (tenant-pinned both sides, counted). Ledgered like the promotion.
  const linkTo = String(input?.linkVendorId ?? "").trim()
  if (linkTo) {
    const { data: vendor, error: vendorErr } = await db.from("vendors").select("id, name, category").eq("id", linkTo).eq("brokerage_id", seat.brokerageId).maybeSingle()
    if (vendorErr) return { success: false, error: `The vendor could not be read (${vendorErr.message}) — nothing was linked.` }
    if (!vendor) return { success: false, error: "That vendor is not in your brokerage — nothing was linked." }
    const vendorCategory = String((vendor as { category?: string | null }).category ?? "").trim()
    const respaLink = vendorCategory ? await partnerFeeRespaRefusal(db, seat, partner, vendorCategory) : null
    if (respaLink) return { success: false, error: respaLink }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const linkAct = async (): Promise<PartnerActionResult> => {
      const { linkPartnerToVendor } = await import("@/lib/kernel/vendors")
      const made = await linkPartnerToVendor({ brokerageId: seat.brokerageId, agentUserId: seat.userId, partnerId: partner.id, vendorId: linkTo })
      return made.success ? { success: true, vendorId: linkTo, linkedExisting: true } : { success: false, error: made.error ?? "The partner was not linked." }
    }
    const linked = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: "referral.partner.promote_vendor", actor: { type: "user", userId: seat.userId }, subject: { type: "referral_partner", id: partner.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { link_existing_vendor_id: linkTo } }, linkAct)
    return linked.success || linked.error ? linked : { success: false, error: "The link was not recorded — nothing was linked." }
  }
  const candidates = vendorCategoriesForPartnerType(partner.partner_type)
  if (candidates.length === 0) {
    return {
      success: false,
      error: partner.partner_type === "real_estate_agent"
        ? "A real estate agent is not a vendor category — an agent joins the platform through recruiting (Add to recruiting). No vendor was created."
        : `"${referralPartnerTypeLabel(partner.partner_type)}" has no vendor category — no vendor was created.`,
    }
  }
  const asked = String(input?.category ?? "").trim()
  if (!asked && candidates.length > 1) {
    return { success: false, chooseCategory: candidates.map((c) => ({ value: c, label: VENDOR_CATEGORY_LABELS[c] })), error: "Choose the vendor category for this partner — nothing was created yet." }
  }
  const category = asked || candidates[0]
  if (!(candidates as readonly string[]).includes(category)) {
    return { success: false, error: `"${category}" is not a vendor category for a ${referralPartnerTypeLabel(partner.partner_type)} — choose one of: ${candidates.map((c) => VENDOR_CATEGORY_LABELS[c]).join(", ")}. Nothing was created.` }
  }
  const respa = await partnerFeeRespaRefusal(db, seat, partner, category)
  if (respa) return { success: false, error: respa }
  const name = String(partner.company_name ?? "").trim() || String(partner.partner_name ?? "").trim()
  if (!name) return { success: false, error: "This partner has no name or company to list as a vendor — nothing was created." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const act = async (): Promise<PartnerActionResult> => {
    const { createVendorRecord } = await import("@/lib/kernel/vendors")
    const made = await createVendorRecord({
      brokerageId: seat.brokerageId, agentUserId: seat.userId, name, category,
      email: partner.email ?? undefined, phone: partner.phone ?? undefined,
      notes: `Promoted from referral partner ${String(partner.partner_name ?? name).trim()} on ${new Date().toISOString().slice(0, 10)}.`,
      fromPartnerId: partner.id,
    })
    if (!made.success) return { success: false, error: made.error ?? "The vendor was not created.", alreadyLinked: made.data?.alreadyLinked === true, vendorId: made.data?.vendorId ?? null, ...(made.data?.linkOffer ? { linkOffer: made.data.linkOffer } : {}) }
    return { success: true, vendorId: made.data?.vendorId ?? null, warning: made.warning ?? null }
  }
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: "referral.partner.promote_vendor", actor: { type: "user", userId: seat.userId }, subject: { type: "referral_partner", id: partner.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { category } }, act)
  return r.success || r.error ? r : { success: false, error: "The promotion was not recorded — nothing was created." }
}

/**
 * AGENT PARTNER → RECRUITING (owner: "… and a user of the platform"). A real estate agent partner is written through the
 * recruiting pipeline's own intake door — a raw_recruit_prospects row (source 'referral_partner', source_record_id = the partner:
 * the live UNIQUE (source, source_record_id) makes it once per partner) promoted by processRawRecruit, which runs the member /
 * suspended / declined / duplicate verdict. The partner id also rides into recruits.notes: recruits has NO partner link column.
 * A partner who already is a platform user (referral_partners.user_id) is refused. Never a contact.
 */
export async function addPartnerToRecruiting(input: { partnerId: string }): Promise<PartnerActionResult> {
  const seat = await partnerStaffSeat()
  if (!seat.ok) return { success: false, error: seat.error }
  const db = createServiceClient()
  const read = await readTenantPartner(db, seat.brokerageId, String(input?.partnerId ?? ""))
  if (read.error) return { success: false, error: read.error }
  const partner = read.partner
  if (!partner) return { success: false, error: "That partner is not in your brokerage — nothing was added to recruiting." }
  const notAllowed = await partnerActorRefusal(db, seat, partner, "nothing was added to recruiting.")
  if (notAllowed) return { success: false, error: notAllowed }
  if (partner.partner_type !== "real_estate_agent") return { success: false, error: `Only a real estate agent partner can be recruited — this partner is a ${referralPartnerTypeLabel(partner.partner_type)}. Nothing was added.` }
  if (partner.user_id) return { success: false, error: "This partner is already a user of the platform — nothing was added to recruiting." }
  const parts = String(partner.partner_name ?? "").trim().split(/\s+/).filter(Boolean)
  // A NAME ALONE NEVER LINKS TWO PEOPLE (lane FX-B, review P3-3 — §6). With no email, the intake's dedupe (readRecruitIntake)
  // matches on first + last name only and would link this partner to whichever same-named recruit it found — a declined one
  // included — and report success. So, before anything is written: a same-named recruit links only when its PHONE matches too
  // (exactly one such row); otherwise the candidates are offered for staff to confirm and nothing is added.
  if (!String(partner.email ?? "").trim() && parts.length >= 2) {
    const exact = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`)
    const { data: named, error: namedErr } = await db.from("recruits").select("id, phone").eq("brokerage_id", seat.brokerageId)
      .ilike("first_name", exact(parts[0])).ilike("last_name", exact(parts.slice(1).join(" "))).limit(20)
    if (namedErr) return { success: false, error: `The recruiting pipeline could not be checked for this person (${namedErr.message}) — nothing was added.` }
    const sameName = (named ?? []) as Array<{ id: string; phone: string | null }>
    if (sameName.length > 0) {
      const digits = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
      const mine = digits(partner.phone)
      const byPhone = mine ? sameName.filter((r) => digits(r.phone) === mine) : []
      if (!(sameName.length === 1 && byPhone.length === 1)) {
        return {
          success: false, recruitCandidates: sameName.map((r) => r.id),
          error: `${sameName.length === 1 ? "A recruit" : `${sameName.length} recruits`} named ${parts.join(" ")} ${sameName.length === 1 ? "is" : "are"} already in recruiting, and this partner has no email${mine ? " and no matching phone" : " or phone"} — a name alone never links two people. Confirm in Recruiting whether it is the same person; nothing was added.`,
        }
      }
    }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const act = async (): Promise<PartnerActionResult> => {
    const { processRawRecruit } = await import("@/lib/recruit-pipeline/recruit-processor")
    let rawId: string | null = null
    const { data: inserted, error: insErr } = await db.from("raw_recruit_prospects").insert({
      brokerage_id: seat.brokerageId,
      market_id: null,
      source: PARTNER_RECRUIT_SOURCE,
      source_record_id: partner.id,
      // Written already CLAIMED ('processing'), never 'pending': the lead-scraping cron promotes every 'pending' raw row WITHOUT a
      // tenant (processRawRecruit(raw.id) — the market's brokerage, else a PLATFORM prospect), so a pending partner row could be
      // taken as a platform prospect before this door promotes it into THIS tenant.
      processing_status: "processing",
      raw_data: { referral_partner_id: partner.id, added_by_user_id: seat.userId },
      normalized_preview: {
        firstName: parts[0] ?? null, lastName: parts.slice(1).join(" ") || null,
        email: partner.email ?? null, phone: partner.phone ?? null, currentBrokerage: partner.company_name ?? null,
        notes: `Added from referral partner ${partner.id} on ${new Date().toISOString().slice(0, 10)}.`,
      },
    }).select("id").single()
    if (insErr) {
      if (insErr.code !== "23505") return { success: false, error: `The recruiting intake refused this partner (${insErr.message}) — nothing was added.` }
      // Already taken in once (the UNIQUE (source, source_record_id)): that row — its recruit, or a re-run of its promotion.
      const { data: prior, error: priorErr } = await db.from("raw_recruit_prospects").select("id, recruit_id")
        .eq("source", PARTNER_RECRUIT_SOURCE).eq("source_record_id", partner.id).eq("brokerage_id", seat.brokerageId).maybeSingle()
      if (priorErr || !prior) return { success: false, error: `This partner was already taken into recruiting, and that intake could not be read (${priorErr?.message ?? "not in your brokerage"}).` }
      const p = prior as { id: string; recruit_id: string | null }
      if (p.recruit_id) return { success: true, recruitId: p.recruit_id, warning: "Already in recruiting — nothing new was added." }
      rawId = p.id
    } else rawId = (inserted as { id: string }).id
    const promoted = await processRawRecruit(rawId, seat.brokerageId)
    if (promoted.recruitId) return { success: true, recruitId: promoted.recruitId, warning: promoted.action === "created" ? null : promoted.reason }
    return { success: false, error: `Not added to recruiting: ${promoted.reason}.` }
  }
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: "referral.partner.add_to_recruiting", actor: { type: "user", userId: seat.userId }, subject: { type: "referral_partner", id: partner.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)
  return r.success || r.error ? r : { success: false, error: "Not recorded — nothing was added to recruiting." }
}

/**
 * A SPHERE PARTNER SAYS THEY WANT TO BUY / SELL / BOTH (owner: "Their agent directly"). Staff record what the person said; the
 * workflow (recordSpherePartnerIntent — the direct-book referral's own steps) makes them an assigned contact of the agent who
 * keeps the partner, closes the partner out, and ledgers it. `inquiryChannel` is how the person told their agent — a scope for
 * answering them on that channel only; no channel, no scope. Never consent to market.
 */
export async function recordSpherePartnerIntentAction(input: { partnerId: string; intent: string; inquiryChannel?: string | null }): Promise<PartnerActionResult & { exceptions?: string[] }> {
  const seat = await partnerStaffSeat()
  if (!seat.ok) return { success: false, error: seat.error }
  const channel = input?.inquiryChannel === "sms" || input?.inquiryChannel === "voice" || input?.inquiryChannel === "email" ? input.inquiryChannel : null
  const db = createServiceClient()
  // The partner, read in the SESSION's tenant, then WHO may act (lane FX-B, review P2-3) — before the workflow writes anything.
  const read = await readTenantPartner(db, seat.brokerageId, String(input?.partnerId ?? ""))
  if (read.error) return { success: false, error: read.error }
  if (!read.partner) return { success: false, error: "That partner is not in this brokerage — nothing recorded." }
  const notAllowed = await partnerActorRefusal(db, seat, read.partner, "nothing recorded.")
  if (notAllowed) return { success: false, error: notAllowed }
  const r = await recordSpherePartnerIntent(db as never, {
    brokerageId: seat.brokerageId, partnerId: String(input?.partnerId ?? ""), intent: String(input?.intent ?? ""),
    enteredByUserId: seat.userId, inquiryChannel: channel,
  })
  if (!r.ok) return { success: false, error: r.reason ?? "Not recorded.", exceptions: r.exceptions }
  return { success: true, contactId: r.contactId, warning: r.warnings.length ? r.warnings.join("; ") : null, exceptions: r.exceptions }
}

/**
 * The one write behind updatePartner, as the action ledger runs it: this agent's own row in this tenant, COUNTED (a delete or
 * update that matches nothing resolves exactly like one that worked, CLAUDE.md §3). Module-private, so not an endpoint; it hands
 * its outcome to the ledger as a value and updatePartner turns a refusal into a throw — the action reports failure BY THROW, and
 * the post-scan sheet catches it (app/dashboard/agent/business-cards/page.tsx).
 */
async function writePartnerPatch(
  db: ReturnType<typeof createServiceClient>,
  partnerId: string,
  brokerageId: string,
  agentId: string,
  patch: Record<string, unknown>,
): Promise<{ success: boolean; error?: string }> {
  const { data: updated, error } = await db.from("referral_partners").update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", partnerId).eq("brokerage_id", brokerageId).eq("agent_id", agentId).select("id")
  if (error) return { success: false, error: `The partner was not updated: ${error.message}` }
  if (!updated || updated.length !== 1) return { success: false, error: "The partner was not updated — it matched no row of yours." }
  return { success: true }
}

/**
 * UPDATE THE PARTNER A SCAN FILED (lane SP's open item a): the post-scan sheet edits the partner the card already filed instead of
 * creating a second one. This agent's own partner in this tenant, vocabulary-checked, notes APPENDED (never overwritten), no fee
 * fields (a fee goes through createPartner's RESPA gate), counted (a matched-nothing update is refused in words).
 */
export async function updatePartner(input: { partnerId: string; partnerType?: string | null; agreementType?: string | null; notes?: string | null }): Promise<{ id: string }> {
  const seat = await partnerStaffSeat()
  if (!seat.ok) throw new Error(seat.error)
  if (!seat.agentId) throw new Error("Agent profile not found. Please complete onboarding.")
  const patch: Record<string, unknown> = {}
  if (input?.partnerType) {
    if (!isReferralPartnerType(input.partnerType)) throw new Error(`"${input.partnerType}" is not a storable partner type. Choose one of: ${REFERRAL_PARTNER_TYPES.map((t) => t.value).join(", ")}`)
    patch.partner_type = input.partnerType
  }
  if (input?.agreementType) {
    if (!isReferralAgreementType(input.agreementType)) throw new Error(`"${input.agreementType}" is not a storable agreement type. Choose one of: ${REFERRAL_AGREEMENT_TYPES.map((t) => t.value).join(", ")}`)
    patch.agreement_type = input.agreementType
  }
  const db = createServiceClient()
  const read = await readTenantPartner(db, seat.brokerageId, String(input?.partnerId ?? ""))
  if (read.error) throw new Error(read.error)
  if (!read.partner || read.partner.agent_id !== seat.agentId) throw new Error("That partner is not one of yours in this brokerage — nothing changed.")
  // THE SPHERE CARRIES NO MONEY (lane FX-B): retyping a partner that carries a fee or a split into the sphere, or giving a sphere
  // partner a standing agreement, is refused in words before the CHECK (m1591) would refuse the row.
  const sphereMoney = spherePartnerMoneyRefusal({
    partnerType: (patch.partner_type as string | undefined) ?? read.partner.partner_type,
    agreementType: (patch.agreement_type as string | undefined) ?? read.partner.agreement_type,
    commissionSplitPercentage: read.partner.commission_split_percentage, referralFeeFlat: read.partner.referral_fee_flat,
  })
  if (sphereMoney) throw new Error(sphereMoney)
  // RESPA (lane FX-B, review P2-1): a retype onto a settlement-service type is judged against the fee the partner already carries.
  if (patch.partner_type && patch.partner_type !== read.partner.partner_type) {
    const respa = await partnerFeeRespaRefusal(db, seat, read.partner, patch.partner_type as string)
    if (respa) throw new Error(respa)
  }
  const note = String(input?.notes ?? "").trim()
  if (note) patch.notes = [read.partner.notes, note].filter(Boolean).join("\n")
  if (Object.keys(patch).length === 0) return { id: read.partner.id }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const partnerId = read.partner.id, agentId = seat.agentId as string
  const act = () => writePartnerPatch(db, partnerId, seat.brokerageId, agentId, patch)
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: "referral.partner.update", actor: { type: "user", userId: seat.userId }, subject: { type: "referral_partner", id: read.partner.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)
  if (!r.success) throw new Error(r.error ?? "The partner was not updated: not recorded")
  return { id: read.partner.id }
}
