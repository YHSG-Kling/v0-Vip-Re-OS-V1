"use server"

/**
 * Public recruiting landing page server actions.
 *
 * Submitters are unauthenticated agents shopping for a new brokerage. Every
 * write goes through the service client + validates the brokerage slug
 * before doing anything sensitive. We do NOT trust caller-supplied
 * brokerage_id.
 *
 * Lead capture: inserts into recruits with referral_source='public_landing'
 * or 'agent_referral' (when ref=<agentId> is in the URL). Stamps
 * recruiter_agent_id for attribution so the referring agent gets credit
 * when the recruit eventually joins.
 *
 * Notification: fires NotificationService to the brokerage's broker(s) so
 * the recruit doesn't sit unanswered in a table. Best-effort.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

const VALID_STATUS = "prospect" as const

export interface SubmitRecruitInquiryInput {
  brokerageSlug:    string
  firstName:        string
  lastName:         string
  email:            string
  phone?:           string
  licenseState?:    string
  currentBrokerage?:string
  yearsExperience?: number
  annualVolume?:    number
  notes?:           string
  /** Stamped from ?ref=<agentId> in the URL when the lead followed an
   *  agent's personal referral link. agentId is the agents.id value. */
  referringAgentId?: string | null
  /** WAVE 158 (158J): the ONE consent component's submission (door `web_form`, no marketing box offered). Untrusted: parsed
   *  strictly and re-worded on the server; a missing or malformed one records NO consent and the inquiry is refused. */
  consent?: unknown
}

export interface SubmitRecruitInquiryResult {
  success: boolean
  recruitId?: string
  error?: string
}

export async function submitRecruitInquiry(
  input: SubmitRecruitInquiryInput
): Promise<SubmitRecruitInquiryResult> {
  // ── Validate the basics ───────────────────────────────────────────────────
  if (!input.brokerageSlug) return { success: false, error: "Missing brokerage" }
  if (!input.firstName?.trim() || !input.lastName?.trim()) {
    return { success: false, error: "First and last name are required" }
  }
  if (!input.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { success: false, error: "A valid email is required so the broker can reach you" }
  }
  // WAVE 158 (158J) — THE APPLICANT'S FOLLOW-UP CONSENT. The form renders the ONE consent component (door `web_form`); what it
  // posts is parsed strictly here, and the required box must be ticked. The words recorded are re-rendered on the server from the
  // door and the TENANT'S OWN name (resolved below from the slug), never taken from the body.
  const { parseConsentSubmission } = await import("@/lib/kernel/compliance/consent-component")
  const consentSub = parseConsentSubmission(input.consent)
  if (!consentSub || consentSub.door !== "web_form" || !consentSub.service_delivery) {
    return { success: false, error: "Please tick the box so the broker may follow up with you." }
  }

  const svc = createServiceClient()

  // ── Resolve the brokerage from its slug ───────────────────────────────────
  // WAVE 155 (lane 155R18 — G10): as the DECISION's opt-in read, BEFORE the recruit row or any notification — the per-IP cap,
  // then the TENANT'S OWN OPT-IN: the live brokerage its public slug names (the recruiting page's own slug predicate, minus a
  // tenant that is archived, deleted or deactivated — an archived brokerage's page must not keep collecting recruits).
  const { decidePublicDoor, publicCallerIp } = await import("@/lib/security/public-rate-limit")
  const seen: { brokerage: { id: string; name: string | null } | null } = { brokerage: null }
  const door = await decidePublicDoor({
    surface: "recruit-inquiry", callerKey: await publicCallerIp(), cap: { limit: 10, windowMs: 10 * 60_000 },
    optIn: async () => {
      const { data, error } = await svc
        .from("brokerages")
        .select("id, name, is_active, archived_at, deleted_at")
        .eq("slug", input.brokerageSlug)
        .maybeSingle()
      const b = data as { id: string; name: string | null; is_active: boolean | null; archived_at: string | null; deleted_at: string | null } | null
      if (error || !b || b.is_active === false || b.archived_at || b.deleted_at) return null
      seen.brokerage = { id: b.id, name: b.name }
      return { brokerageId: b.id, basis: "brokerages.slug (live tenant: active, not archived, not deleted)" }
    },
  })
  if (!door.allowed || !seen.brokerage) {
    return { success: false, error: !door.allowed && door.reason === "rate_limited" ? "Too many requests from this connection — try again shortly." : "Brokerage not found" }
  }
  const brokerage = seen.brokerage

  // ── Validate the referring agent (if any) belongs to this brokerage ──────
  // We don't trust the URL param. If the agent isn't in this brokerage we
  // simply drop the attribution rather than reject the submission.
  let recruiterAgentId: string | null = null
  if (input.referringAgentId) {
    const { data: agentRow } = await svc
      .from("agents")
      .select("id, brokerage_id")
      .eq("id", input.referringAgentId)
      .maybeSingle()
    if (agentRow && agentRow.brokerage_id === brokerage.id) {
      recruiterAgentId = agentRow.id
    }
  }

  // ── WAVE 156 (lane 156K): who may become a prospect ───────────────────────
  // lib/recruiting/stale-recruit-policy.ts recruitIntakeVerdict, read by lib/recruit-pipeline/recruit-processor.ts
  // readRecruitIntake. A suspended or current member is never re-filed as a prospect, a DECLINED recruit is not re-opened by a
  // form anyone can fill in with their address, and a person already in the pipeline gets no second row. The broker is told and
  // decides (a person reaching out again is a human's call). The public answer is the same thanks in every case, so this page
  // never tells a stranger whether an address belongs to a member, a suspended seat or a declined recruit. A refused read files
  // nothing (fail closed).
  {
    const { readRecruitIntake } = await import("@/lib/recruit-pipeline/recruit-processor")
    const intake = await readRecruitIntake(svc, { brokerageId: brokerage.id, email: input.email.trim().toLowerCase(), firstName: input.firstName.trim(), lastName: input.lastName.trim() })
    if (!intake.ok) return { success: false, error: "We could not record your interest right now — please try again shortly." }
    if (!intake.verdict.admit) {
      const v = intake.verdict
      const what = v.reason === "suspended_member" ? "belongs to a SUSPENDED member of your workspace — no recruit was filed; restoring a seat is the user's own reactivation"
        : v.reason === "current_member" ? "belongs to a current member of your workspace — no recruit was filed"
        : v.reason === "declined_recruit" ? "belongs to a recruit who DECLINED — their record was not re-opened; move the stage yourself if they want to talk"
        : "is already in your recruiting pipeline — no second record was filed"
      try {
        const { data: brokerUsers } = await svc.from("users").select("id").eq("brokerage_id", brokerage.id).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(5)
        const rows = ((brokerUsers ?? []) as Array<{ id: string }>).map((u) => ({
          user_id: u.id, brokerage_id: brokerage.id, type: "recruit_inquiry", priority: "medium", channel: "in_app", is_read: false,
          title: `Recruiting page submitted again`,
          body: `Someone submitted ${brokerage.name}'s recruiting page with an address that ${what}.`,
          entity_type: "recruit", entity_id: v.recruitId,
        }))
        if (rows.length > 0) await sentinelWrite(svc, svc.from("notifications").insert(rows), { table: "notifications", flow: "recruit_inquiry_broker_notice", brokerageId: brokerage.id, reason: "nothing was filed; the broker notice must not fail the public form" })
      } catch (notifyErr) {
        console.error("[submitRecruitInquiry] intake notice failed:", notifyErr)
      }
      return { success: true }
    }
  }

  // ── Insert the recruit row ────────────────────────────────────────────────
  const { data: recruit, error } = await svc
    .from("recruits")
    .insert({
      brokerage_id:         brokerage.id,
      recruiter_agent_id:   recruiterAgentId,
      first_name:           input.firstName.trim(),
      last_name:            input.lastName.trim(),
      email:                input.email.trim().toLowerCase(),
      phone:                input.phone?.trim() || null,
      license_state:        input.licenseState?.trim().toUpperCase().slice(0, 2) || null,
      current_brokerage:    input.currentBrokerage?.trim() || null,
      years_experience:     input.yearsExperience ?? null,
      annual_volume:        input.annualVolume ?? null,
      status:               VALID_STATUS,
      notes:                input.notes?.trim() || null,
      contact_method:       "public_landing_form",
      referral_source:      recruiterAgentId ? "agent_referral" : "public_landing",
      provisioned:          false,
    })
    .select("id")
    .maybeSingle()

  if (error || !recruit) {
    return { success: false, error: error?.message ?? "Failed to record your interest" }
  }

  // ── WAVE 158 (158J): record the follow-up consent through the ONE consent writer ──────────────────────────────────────
  // A recruit is not a contact, so the rows are written PARTY-LESS (contact_id and lead_id null — the visitor-email capture's
  // shape, lib/lead-intelligence/visitor-email-capture.ts), pinned to this tenant, with the recruit id in the evidence. Each row
  // stores the exact sentence the applicant saw and its version (`c15:<version>:web_form`). A phone consent that could not be
  // recorded takes the phone OFF the recruit row (no recorded basis to text or call it) — said loudly, never silently kept.
  {
    const { consentComponentWording, consentGrantsFor } = await import("@/lib/kernel/compliance/consent-component")
    const { persistContactConsent, canonicalConsentPurposes } = await import("@/lib/kernel/compliance/require-contact-consent")
    const wording = consentComponentWording({ door: "web_form", brandName: brokerage.name, version: consentSub.version })
    const phone = input.phone?.trim() || null
    const grants = consentGrantsFor(consentSub, wording, { email: true, phone: !!phone }).filter((g) => g.given)
    let phoneRecorded = false
    for (const g of grants) {
      const w = await persistContactConsent({
        client: svc, brokerageId: brokerage.id, agentId: recruiterAgentId, contactId: null, leadId: null,
        consentText: g.text, consentSource: "recruiting_page", consented: true, channel: g.family,
        scope: { textVersion: g.textVersion, purposes: canonicalConsentPurposes(g.purposes), channels: [...g.channels], sourceUrl: `/recruiting/${input.brokerageSlug}`,
          evidence: { form: "recruiting", recruit_id: recruit.id, slot: g.slot, rendered_brand: consentSub.rendered_brand } },
      })
      if (!w.consentEventId) console.error(`[submitRecruitInquiry] ${g.family} follow-up consent NOT recorded for recruit ${recruit.id}: ${w.error ?? "no row"}`)
      else if (g.family === "phone") phoneRecorded = true
    }
    if (phone && !phoneRecorded) {
      const { data: cleared, error: clearErr } = await svc.from("recruits").update({ phone: null }).eq("id", recruit.id).eq("brokerage_id", brokerage.id).select("id")
      if (clearErr || (cleared ?? []).length !== 1) console.error(`[submitRecruitInquiry] phone kept WITHOUT a recorded consent on recruit ${recruit.id} — clearing it was refused: ${clearErr?.message ?? "matched no row"}`)
    }
  }

  // ── Notify the broker (best-effort) ───────────────────────────────────────
  try {
    const { data: brokerUsers } = await svc
      .from("users")
      .select("id")
      .eq("brokerage_id", brokerage.id)
      .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES])
      .limit(5)
    const recipients = (brokerUsers ?? []).map((u: { id: string }) => u.id)
    if (recipients.length > 0) {
      const rows = recipients.map((userId) => ({
        user_id:       userId,
        brokerage_id:  brokerage.id,
        type:          "recruit_inquiry",
        title:         `New recruit interested in ${brokerage.name}`,
        body:          `${input.firstName} ${input.lastName} (${input.email}) just submitted the public recruiting page${recruiterAgentId ? " — referred by one of your agents" : ""}.`,
        entity_type:   "recruit",
        entity_id:     recruit.id,
        priority:      "high",
        channel:       "in_app",
        is_read:       false,
      }))
      // A refused insert used to vanish (the try/catch sees only a THROW, and
      // supabase-js resolves a refusal). sentinelWrite reads the error and
      // ledgers the loss for the repair digest (lane 87E, swallowed-refusal census).
      await sentinelWrite(svc, svc.from("notifications").insert(rows), {
        table: "notifications",
        flow: "recruit_inquiry_broker_notice",
        brokerageId: brokerage.id,
        reason: "the recruit row is already written; the broker notice must not fail the public form",
      })
    }
  } catch (notifyErr) {
    console.error("[submitRecruitInquiry] Notification failed:", notifyErr)
  }

  // ── Notify the referring agent (best-effort) ─────────────────────────────
  if (recruiterAgentId) {
    try {
      const { data: agentUser } = await svc
        .from("agents")
        .select("user_id")
        .eq("id", recruiterAgentId)
        .maybeSingle()
      if (agentUser?.user_id) {
        await sentinelWrite(svc, svc.from("notifications").insert({
          user_id:       agentUser.user_id,
          brokerage_id:  brokerage.id,
          type:          "recruit_referral_inquiry",
          title:         "Your referral filled out the recruiting page",
          body:          `${input.firstName} ${input.lastName} just expressed interest after using your referral link. You'll be credited if they join.`,
          entity_type:   "recruit",
          entity_id:     recruit.id,
          priority:      "medium",
          channel:       "in_app",
          is_read:       false,
        }), {
          table: "notifications",
          flow: "recruit_inquiry_referrer_notice",
          brokerageId: brokerage.id,
          reason: "the recruit row is already written; the referrer notice must not fail the public form",
        })
      }
    } catch (notifyErr) {
      console.error("[submitRecruitInquiry] Referrer notification failed:", notifyErr)
    }
  }

  // No internal id in the public answer (wave 156, 156K): the same thanks as every intake refusal above.
  return { success: true }
}
