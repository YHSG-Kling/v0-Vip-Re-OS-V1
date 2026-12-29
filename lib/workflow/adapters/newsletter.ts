/**
 * Newsletter adapter — a workflow step that sends ONE newsletter to the enrollment's contact.
 *
 * WAVE 159 (integrator, closing lane 159F6's OPEN row "queueNewsletterForContact"): this adapter used to dynamically import
 * `queueNewsletterForContact` from the "use server" file app/actions/ai-newsletter.ts — a PUBLIC endpoint (CLAUDE.md §4: every
 * export of a "use server" file is an HTTP endpoint) that took the tenant id, the contact and a raw HTML body from its caller and
 * sent the email. It was also unable to do this adapter's job: it read the contact through the cookie (session) client, and a
 * workflow step runs from the executor with no session, so every newsletter step read no contact and failed. The work now lives
 * HERE, on the executor's service client, pinned to the ENROLLMENT's tenant (`ctx.brokerageId`, read server-side by the
 * executor, never a caller's word). What the old fallback had and the queue path lacked is merged onto this survivor: the QR
 * block (`step.qr_attached`) and the action-ledger evidence (`ledger: sequenceStepLedger(ctx)`); the sender is the configured
 * NEWSLETTER_FROM_DOMAIN (the fallback's hardcoded "newsletter@platform.com" — the 153K finding — is gone).
 *
 * Fail closed: a refused template read sends nothing; a template that is not this tenant's (or the platform's shared one) sends
 * nothing; a lead enrollment sends nothing (newsletter_sends.contact_id names a contacts row).
 */

import { bestEffort } from "@/lib/db/best-effort"
import { sequenceStepLedger, type ChannelAdapter, type StepContext, type StepResult } from "../channel-registry"

export const newsletterAdapter: ChannelAdapter = {
  channel: "newsletter",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, brokerageId, contact, supabase } = ctx

    if (ctx.entity === "lead") {
      return { status: "error", providerKey: "newsletter", error: "A newsletter goes to a contact; this enrollment is a lead, so nothing was sent." }
    }
    if (!contact?.email) {
      return { status: "error", providerKey: "newsletter", error: "No email on contact" }
    }
    if (!brokerageId) {
      return { status: "error", providerKey: "newsletter", error: "The enrollment names no tenant, so nothing was sent." }
    }

    // The sender domain is required and refused by name BEFORE a send row is queued (wave 153, lane 153P).
    const fromDomain = process.env.NEWSLETTER_FROM_DOMAIN?.trim()
    if (!fromDomain) {
      return { status: "error", providerKey: "newsletter", error: "sender_unset: NEWSLETTER_FROM_DOMAIN is not configured — the newsletter was not queued" }
    }

    // Content: the step's own body, else its template — a template this tenant owns or the platform's shared one (no tenant).
    const templateId: string | null = step.newsletter_template_id ?? null
    let html: string = step.body ?? ""
    let subject: string = step.subject ?? "Your Newsletter"
    if (!html && templateId) {
      const { data: tmpl, error: tmplErr } = await supabase
        .from("newsletter_templates")
        .select("content, subject_line, brokerage_id")
        .eq("id", templateId)
        .maybeSingle()
      if (tmplErr) {
        return { status: "error", providerKey: "newsletter", error: `The newsletter template could not be read (${tmplErr.message}). Nothing was sent.` }
      }
      const t = tmpl as { content?: unknown; subject_line?: string | null; brokerage_id?: string | null } | null
      if (!t || (t.brokerage_id != null && t.brokerage_id !== brokerageId)) {
        return { status: "error", providerKey: "newsletter", error: "The step's newsletter template is not in this account, so nothing was sent." }
      }
      html = typeof t.content === "string" ? t.content : JSON.stringify(t.content ?? "")
      subject = step.subject ?? t.subject_line ?? subject
    }
    if (!html) {
      return { status: "error", providerKey: "newsletter", error: "The step has no newsletter body and no template, so nothing was sent." }
    }

    // IDEMPOTENCY ON (contact, template) — a step re-fired for the same contact (a retry, a re-enrollment, two sequences sharing a
    // template) must not mail the same newsletter again inside seven days. A refused check is logged, not read as "no duplicate".
    if (templateId) {
      const dupSince = new Date(Date.now() - 7 * 86_400_000).toISOString()
      const { data: prior, error: priorErr } = await supabase
        .from("newsletter_sends")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("contact_id", contact.id)
        .eq("template_id", templateId)
        .in("status", ["sent", "opened", "clicked"])
        .gte("sent_at", dupSince)
        .limit(1)
        .maybeSingle()
      if (priorErr) {
        console.error("[workflow newsletter] duplicate check refused, sending anyway:", priorErr.message)
      } else if ((prior as { id?: string } | null)?.id) {
        const priorId = (prior as { id: string }).id
        return { status: "sent", providerKey: "newsletter", messageId: priorId, output: { newsletter_id: priorId, duplicate_of_recent_send: true } }
      }
    }

    // Append a QR when the step asks for one (merged from the old fallback).
    const { resolveQrCode } = await import("@/lib/workflow/qr-modifier")
    const qr = await resolveQrCode(step, ctx, { defaultLabel: "Newsletter QR", defaultPurpose: "newsletter" })
    if (qr) {
      html = `${html}<hr style="margin-top:32px;border:none;border-top:1px solid #e5e7eb"/>
         <p style="text-align:center;font-size:12px;color:#6b7280">${qr.label}</p>
         <p style="text-align:center"><a href="${qr.scanUrl}">${qr.imageUrl
           ? `<img src="${qr.imageUrl}" alt="QR" style="width:128px;height:128px"/>`
           : qr.scanUrl}</a></p>`
    }

    // Record the send intent (the queue-latency rollup and the duplicate check above read it).
    const { data: sendRow, error: insertErr } = await supabase
      .from("newsletter_sends")
      .insert({ brokerage_id: brokerageId, contact_id: contact.id, template_id: templateId, status: "queued", queued_at: new Date().toISOString() })
      .select("id")
      .maybeSingle()
    if (insertErr) console.error("[workflow newsletter] newsletter_sends insert refused, send untracked:", insertErr.message)
    const sendId = (sendRow as { id?: string } | null)?.id ?? null

    // One governed egress (autonomy, budget, consent/suppression and fair-housing gates live in dispatch), with the step's evidence.
    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const result = await dispatchEmail({
      brokerageId,
      systemSource: "newsletter",
      contactId: contact.id,
      from: `newsletter@${fromDomain}`,
      to: contact.email,
      subject,
      html,
      ledger: sequenceStepLedger(ctx),
    })

    // sent_at ONLY on success: engagement-rollup counts the delivered denominator as `sent_at IS NOT NULL`.
    if (sendId) {
      void bestEffort(
        supabase
          .from("newsletter_sends")
          .update({ status: result.success ? "sent" : "failed", ...(result.success && { sent_at: new Date().toISOString() }) })
          .eq("id", sendId)
          .eq("brokerage_id", brokerageId),
        "per-recipient send outcome; the dispatch result is returned to the workflow executor",
      )
    }

    return {
      status: result.success ? "sent" : "error",
      providerKey: "newsletter",
      messageId: result.messageId ?? sendId ?? undefined,
      error: result.error,
      output: { newsletter_id: sendId, provider_message_id: result.messageId ?? null },
    }
  },
}
