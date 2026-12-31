/**
 * lib/direct-mail/campaign-drain.ts
 *
 * THE APPROVED-CAMPAIGN DRAIN — the direct-mail loop's missing terminal
 * (2026-07 audit: the same class of dead-end the newsletter and email
 * lanes had). Plays stage direct_mail_campaigns rows GATED
 * (approval_status 'pending', status 'planning' — welcome kits, AI-ISA
 * lead-intro postcards, listing-appt-prep pieces); the approval queue
 * flips them approved… and NOTHING mailed them. Approval is the last
 * human stop — each kind must leave it PUBLISHABLE or the loop dead-ends.
 *
 * The drain walks approved 'planning' rows that carry their RECIPIENT
 * (contact_id or lead_id) and no lob_order_id yet, and dispatches each
 * through the EXISTING orchestrateRenderAndSend — the same rail the
 * lifecycle reactor and the 1:1 approval channel ride, so the Fair
 * Housing gate, de-confliction, CASS/verified-address gates, autonomy
 * posture, and Lob spend controls ALL apply per piece. The SAME row is
 * stamped (lob_order_id, status sent/failed, mailing_date,
 * pieces_mailed) — no duplicate campaign rows.
 *
 * AUDIENCE rows (no recipient link — 'farm' etc.) are the farm/lifecycle
 * dispatchers' domain and are skipped with an honest reason, never a
 * simulated send. NOT server-only (simulator-driven).
 *
 * m491 — THE MAILING-LIST ROW. This drain is the path that actually mails a
 * LEAD, and it wrote no `direct_mail_recipients` row: neither here, nor in
 * orchestrateRenderAndSend, nor in dispatchDirectMail. A lead's piece existed
 * only as a campaign row, so the mailing list could not say who was mailed and
 * the Recipients surface was empty for every 1:1 send. m491 gave that table a
 * `lead_id`; the drain now stages the row before spending and stamps it
 * mailed/failed alongside the campaign. Best-effort — the refusal is reported,
 * never swallowed, but it does not withhold a legitimate piece, because the
 * RESPONSE path does not depend on this row (both response writers fall back to
 * `direct_mail_campaigns.lead_id`).
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import type { SupabaseClient } from "@supabase/supabase-js"
import { DEFERRED_MAIL_MAX_ATTEMPTS, nextDrainRunAt } from "./address-wait"
import { isOutcomePendingRecovery } from "@/lib/outcomes/send-intent-scope"
import { refreshNeighborCampaignCounters } from "./neighbor-campaign-rollup"

type Svc = SupabaseClient<any, any, any>

export interface CampaignDrainResult {
  scanned: number
  sent: number
  failed: number
  skippedAudience: number
  skippedNoAddress: number
  /** Approved pieces held with no address verdict yet (status stays "planning"). */
  waitingOnAddressCheck: number
}

/** Wave 160 TZC: how many times one approved piece is re-asked (since its approval, within 30 days) before it rests. */
const MAX_ADDRESS_CHECK_WAITS = DEFERRED_MAIL_MAX_ATTEMPTS

export async function runDirectMailCampaignDrain(
  svc: Svc,
  input: { brokerageId: string; limit?: number },
): Promise<CampaignDrainResult> {
  const out: CampaignDrainResult = { scanned: 0, sent: 0, failed: 0, skippedAudience: 0, skippedNoAddress: 0, waitingOnAddressCheck: 0 }

  const { data: rows } = await svc
    .from("direct_mail_campaigns")
    .select("id, brokerage_id, agent_id, contact_id, lead_id, campaign_name, copy_text, piece_type, preset_id, target_audience, qr_code_id, approved_at")
    .eq("brokerage_id", input.brokerageId)
    .eq("approval_status", "approved")
    .eq("status", "planning")
    .is("lob_order_id", null)
    .order("created_at", { ascending: true })
    .limit(input.limit ?? 20)

  for (const row of ((rows ?? []) as any[])) {
    out.scanned++

    // Audience campaigns (farm etc.) belong to their own dispatchers.
    if (!row.contact_id && !row.lead_id) {
      out.skippedAudience++
      continue
    }

    // Resolve the recipient's name + deliverable address.
    let name = "Neighbor"
    let addr: { street: string; city: string; state: string; zip: string } | null = null
    let lobVerified = false // Lob has ruled the address deliverable: sending it buys no check
    if (row.contact_id) {
      const { resolveMailingAddressForContact } = await import("@/lib/contacts/resolve-mailing-address")
      const found = await resolveMailingAddressForContact({ contactId: row.contact_id, brokerageId: input.brokerageId })
      addr = found
      lobVerified = found?.verification === "verified"
      const { data: c } = await svc.from("contacts").select("first_name, last_name").eq("id", row.contact_id).maybeSingle()
      name = [(c as any)?.first_name, (c as any)?.last_name].filter(Boolean).join(" ") || name
    } else if (row.lead_id) {
      const { data: l } = await svc.from("leads")
        .select("first_name, last_name, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source")
        .eq("id", row.lead_id).maybeSingle()
      const lead = l as any
      lobVerified = lead?.mailing_address_verified === true && lead?.mailing_address_source === "lob_cass"
      const repairedLead = !!lead && lead.mailing_address_verified !== true && await (await import("@/lib/providers/dispatch")).leadAwaitsRepairCheck(input.brokerageId, row.lead_id, lead)
      if ((lead?.mailing_address_verified || repairedLead) && lead.mailing_address && lead.mailing_city && lead.mailing_state && lead.mailing_zip) {
        addr = { street: lead.mailing_address, city: lead.mailing_city, state: lead.mailing_state, zip: lead.mailing_zip }
      }
      name = [lead?.first_name, lead?.last_name].filter(Boolean).join(" ") || name
    }
    if (!addr) {
      // An address Lob (or a returned piece) ruled out is repaired, not failed: one re-pull, then one item for a person.
      const { holdsRuledOutAddress } = await import("@/lib/enrichment/identifier-guard")
      const { mailingAddressHolder } = await import("@/lib/contacts/resolve-mailing-address")
      const holder = await mailingAddressHolder({ contactId: row.contact_id, leadId: row.lead_id, brokerageId: input.brokerageId })
      if (holder && holdsRuledOutAddress(holder.row)) {
        const { repairUndeliverableAddress } = await import("@/lib/providers/dispatch")
        await repairUndeliverableAddress({ brokerageId: input.brokerageId, ...(holder.table === "contacts" ? { contactId: holder.row.id } : { leadId: holder.row.id }), addressLine: holder.row.mailing_address })
        out.waitingOnAddressCheck++
        continue
      }
      // Honest terminal: without a deliverable address the piece can't mail.
      // EGRESS LEDGER: the refusal is a recorded fact (Exception Center +
      // digest see it) — mail to a half-address is money burned, and fixing
      // the SOURCE address is a human call.
      await sentinelWrite(svc, svc.from("direct_mail_campaigns")
        .update({ status: "failed" })
        .eq("id", row.id), { table: "direct_mail_campaigns", flow: "direct_mail_drain_failed", reason: "failure stamp; the refusal is also ledgered just below" })
      try {
        const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
        await recordSelfHeal(svc, {
          brokerageId: input.brokerageId, domain: "data_flow",
          subject: `mail:${row.contact_id ?? row.lead_id ?? row.id}`,
          action: "none", outcome: "escalated",
          detail: { flow: "egress_rejected", connector: "lob", missing: ["verified_mailing_address"], reason: "direct-mail piece refused — no CASS-verified full address on the recipient; fix the source record" },
        })
      } catch { /* the failed status is the record of truth */ }
      out.skippedNoAddress++
      continue
    }

    // Waits are counted since the approval, never over a sliding window, for THIS address in THIS verdict state: after the
    // bound the piece rests, escalated once, until a person corrects the address (a new one) or verifies it (a new state).
    // A count that cannot be read holds it (fail closed).
    const addressKey = `${addr.street}|${addr.zip.slice(0, 5)}`.toLowerCase()
    const { data: events, error: waitsErr } = await svc.from("self_heal_events").select("detail")
      .eq("brokerage_id", input.brokerageId).eq("subject", `mail_address_check:${row.id}`)
      .gte("created_at", row.approved_at ?? "1970-01-01T00:00:00Z")
    if (waitsErr) console.error(`[campaign-drain] address-check wait count unread for ${row.id}: ${waitsErr.message}`)
    const waits = ((events ?? []) as Array<{ detail?: { address?: string; verified?: boolean } }>).filter((e) => e.detail?.address === addressKey && e.detail?.verified === lobVerified).length
    if (waitsErr || waits >= MAX_ADDRESS_CHECK_WAITS) {
      out.waitingOnAddressCheck++
      continue
    }

    // The brokerage's Lob fallback template (the reactor's resolution).
    // WAVE 150 (lane 150R, R5): the GLOBAL format template is the survivor; the tenant column is a
    // measured legacy fallback only (lib/direct-mail/piece-type.ts fallbackLobTemplates). A refused
    // read is said, never read as "no template".
    const { data: brk, error: brkErr } = await svc.from("brokerages")
      .select("lob_fallback_template_id").eq("id", input.brokerageId).maybeSingle()
    if (brkErr) console.error(`[campaign-drain] tenant legacy template read refused for ${input.brokerageId}: ${brkErr.message}`)
    const fallbackTpl = ((brk as any)?.lob_fallback_template_id as string | null) ?? ""
    const { fallbackLobTemplates, mailPieceIdempotencyKey, formatForCampaignPieceType } = await import("@/lib/direct-mail/piece-type")
    // WAVE 151 (151H): the campaign row's piece vocabulary folds onto the PRINT format once (piece-type.ts). A
    // handwritten_letter / thank_you_note row is the handwriting-style PRINTED note: Lob piece type "letter" on the global
    // personal-note layout. Before this the raw column value ("handwritten_letter") was handed to the orchestrator as a Lob
    // piece type and every approved note failed "piece_type_not_orchestrated" with no global format template.
    const mailFormat = formatForCampaignPieceType((row.piece_type as string | null) ?? "postcard")
    const lobPieceType: "postcard" | "letter" = mailFormat === "postcard" ? "postcard" : "letter"
    const fbCheck = fallbackLobTemplates(mailFormat === "postcard" ? "postcard" : mailFormat, fallbackTpl)
    if (!fbCheck.ok) {
      console.error(`[campaign-drain] campaign ${row.id} not mailed: ${fbCheck.reason}`)
      out.failed++
      await sentinelWrite(svc, svc.from("direct_mail_campaigns").update({ status: "failed" }).eq("id", row.id), { table: "direct_mail_campaigns", flow: "direct_mail_drain_failed", reason: "failure stamp; counted as failed in the drain result" })
      continue
    }

    // ── m491: STAGE THE MAILING-LIST ROW BEFORE SPENDING ─────────────────────
    // This drain is the path that ACTUALLY MAILS A LEAD, and it wrote no
    // `direct_mail_recipients` row at all — neither here, nor in
    // orchestrateRenderAndSend, nor in dispatchDirectMail. So a lead's mail piece
    // existed only as a campaign row: the mailing list could not say who was
    // mailed, the Recipients surface showed nothing for the piece, and a returned
    // reply card had no recipient row to point at. m491 gave the table a
    // `lead_id`; this is the writer that fills it.
    //
    // BEST-EFFORT, deliberately: the refusal is REPORTED, never swallowed, but it
    // does not withhold the piece. The response path does not depend on this row
    // (logResponse and the QR route both fall back to `direct_mail_campaigns.lead_id`,
    // which is where a 1:1 campaign names its addressee), so a ledger gap here is
    // a defect to surface, not a reason to cancel a legitimate marketing send.
    //
    // m493/QR — THE INSERT IS ALSO WHERE THE PRINTED OPT-OUT COMES FROM. The
    // token column is NOT NULL with a pgcrypto DEFAULT, so the row is minted
    // with one and the ONLY way to learn it is to select it back off this
    // insert. That is why `.select("id, unsubscribe_token")` and not just "id":
    // the piece cannot be rendered with a working opt-out until this line
    // returns. A re-read afterwards would be a second round trip to the same
    // row for a value the insert already had.
    let recipientRowId: string | null = null
    let unsubscribeToken: string | null = null
    {
      const { data: recRow, error: recErr } = await svc
        .from("direct_mail_recipients")
        .insert({
          brokerage_id:   input.brokerageId,
          campaign_id:    row.id,
          contact_id:     row.contact_id ?? null,
          lead_id:        row.lead_id ?? null,
          first_name:     name.split(" ")[0] ?? name,
          last_name:      name.split(" ").slice(1).join(" "),
          address_line1:  addr.street,
          city:           addr.city,
          state:          addr.state,
          zip:            addr.zip,
          delivery_status: "pending",
        })
        .select("id, unsubscribe_token")
        .maybeSingle()
      if (recErr) {
        console.error(
          `[campaign-drain] direct_mail_recipients insert refused for campaign ${row.id}: ${recErr.message}`,
        )
      }
      const rec = recRow as { id?: string; unsubscribe_token?: string | null } | null
      recipientRowId   = rec?.id ?? null
      unsubscribeToken = rec?.unsubscribe_token ?? null
      // A row with no token means the m493 DEFAULT did not fire — the piece can
      // still mail (the marketing send is legitimate) but it would mail WITHOUT
      // a way for the recipient to stop it, and that is not something to notice
      // only in a printer's proof. Said out loud, once, per piece.
      if (recipientRowId && !unsubscribeToken) {
        console.error(
          `[campaign-drain] recipient ${recipientRowId} came back with no unsubscribe_token; ` +
          `the piece will print no opt-out. Check the m493 DEFAULT on direct_mail_recipients.`,
        )
      }
    }

    // WAVE 82D — THE PRINTED PIECE CARRIES ITS CAMPAIGN'S TRACKED QR (81D open
    // item: "printed direct-mail postcards carry NO tracked QR" — the chain took
    // `qrScanUrl` and every caller omitted it). The campaign's registered code
    // is reused through THE ONE minter (idempotent per label): the code
    // ai-direct-mail already minted (direct_mail_campaigns.qr_code_id → its
    // label), else a fresh `direct_mail_campaign:<id>` code stamped back onto the
    // row. Best-effort: a refused mint mails the piece without a QR (the CTA
    // still prints) and says so — never a raw URL encoded outside the registry.
    let printedQr: { scanUrl: string } | null = null
    try {
      let label = `direct_mail_campaign:${row.id}`
      if (row.qr_code_id) {
        const { data: code, error: codeErr } = await svc.from("qr_codes").select("label").eq("id", row.qr_code_id).eq("brokerage_id", input.brokerageId).maybeSingle()
        if (codeErr) console.error(`[campaign-drain] campaign QR read refused for ${row.id}: ${codeErr.message}`)
        if ((code as { label?: string } | null)?.label) label = (code as { label: string }).label
      }
      const { mintTrackedQr } = await import("@/lib/marketing/tracked-qr")
      const minted = await mintTrackedQr({ brokerageId: input.brokerageId, agentId: row.agent_id ?? null, label, purpose: "campaign" }, svc as any)
      if (minted) {
        printedQr = { scanUrl: minted.scanUrl }
        if (!row.qr_code_id) {
          const { error: stampErr } = await svc.from("direct_mail_campaigns").update({ qr_code_id: minted.qrCodeId }).eq("id", row.id).eq("brokerage_id", input.brokerageId)
          if (stampErr) console.error(`[campaign-drain] qr_code_id stamp refused for ${row.id}: ${stampErr.message}`)
        }
      } else {
        console.error(`[campaign-drain] no tracked QR for campaign ${row.id} — the piece mails without one`)
      }
    } catch (err) {
      console.error(`[campaign-drain] tracked QR unavailable for campaign ${row.id}:`, (err as Error)?.message)
    }

    // ONE real dispatch through the shared rail — every gate applies.
    try {
      // The staged play resolved the agent as agents.id on the row; the
      // copy context wants the agent's users.id for brand/license lines.
      let agentUserId: string | null = null
      if (row.agent_id) {
        const { data: a } = await svc.from("agents").select("user_id").eq("id", row.agent_id).maybeSingle()
        agentUserId = ((a as any)?.user_id as string | null) ?? null
      }
      const { orchestrateRenderAndSend } = await import("@/lib/direct-mail/orchestrate-send")
      const result = await orchestrateRenderAndSend({
        brokerageId: input.brokerageId,
        contactId: row.contact_id ?? undefined,
        leadId: row.lead_id ?? undefined,
        userId: agentUserId ?? undefined,
        agentId: row.agent_id ?? undefined,
        recipientName: name,
        mailingAddress: addr.street,
        city: addr.city,
        state: addr.state,
        zip: addr.zip,
        pieceType: lobPieceType,
        format: mailFormat,
        copyCtx: {
          brokerageId: input.brokerageId,
          agentUserId,
          contactId: row.contact_id ?? null,
          persona: "sphere",
        } as any,
        fallbackTemplateId: fallbackTpl,
        // The token minted on the recipient row above, carried to the printed
        // piece. This is the half of the owner's "traceable back to their
        // direct mail campaign to unsubscribe" ruling that the mechanism could
        // not satisfy on its own: the resolver and the public surface existed,
        // and nothing put the code where the person could reach it.
        unsubscribeToken,
        // The campaign's REGISTERED code (minted above) — /api/qr/scan?slug=…,
        // so every scan of the printed piece lands in qr_scan_events.
        qrScanUrl: printedQr?.scanUrl ?? null,
        systemSource: `campaign_drain:${row.target_audience ?? "approved"}`,
        // AT-MOST-ONCE: one approved campaign row = one piece. A re-drain of the same row replays.
        idempotencyKey: mailPieceIdempotencyKey("drain_campaign", row.id),
      })

      // NO VERDICT IS NOT A FAILURE (wave 160 TZC): the approved row stays "planning" for the next run, the unprinted
      // mailing-list row is withdrawn, and the wait is shown to a person in the Exception Center.
      // An earlier attempt of this same piece is unresolved (a process died mid-send): recovery owns it, the row waits.
      if (result.providerKey === "address_repair_gate" || result.providerKey === "address_held_gate") {
      // The gate is repairing the address (or has handed it to a person): the piece stays approved, no wait is counted.
      if (recipientRowId) {
        const { error: delErr } = await svc.from("direct_mail_recipients").delete().eq("id", recipientRowId).eq("brokerage_id", input.brokerageId)
        if (delErr) console.error(`[campaign-drain] pending recipient ${recipientRowId} not cleared: ${delErr.message}`)
      }
      out.waitingOnAddressCheck++
      continue
    }
    if (result.deferred || isOutcomePendingRecovery(result)) {
        if (recipientRowId) {
          await sentinelWrite(svc, svc.from("direct_mail_recipients").delete().eq("id", recipientRowId).eq("delivery_status", "pending"), { table: "direct_mail_recipients", flow: "direct_mail_drain_failed", reason: "unprinted staging row withdrawn while the piece waits on its address check" })
        }
        const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
        await recordSelfHeal(svc, {
          brokerageId: input.brokerageId, domain: "data_flow",
          subject: `mail_address_check:${row.id}`,
          // ONE escalation: the try that uses up the bound. The earlier ones are history, shown on the campaign card.
          action: "none", outcome: waits + 1 < MAX_ADDRESS_CHECK_WAITS ? "failed" : "escalated",
          detail: { flow: "egress_rejected", connector: "lob", campaignId: row.id, address: addressKey, verified: lobVerified, next_retry_at: waits + 1 < MAX_ADDRESS_CHECK_WAITS ? nextDrainRunAt(new Date()).toISOString() : null, attempt: waits + 1, of: MAX_ADDRESS_CHECK_WAITS, reason: `Waiting on address check — ${result.error ?? "no verdict yet"}` },
        })
        out.waitingOnAddressCheck++
        continue
      }

      // TOMBSTONE (wave 150, lane 150R): this wrote status "sent", which the LIVE
      // direct_mail_campaigns_status_check refuses (planning | approved | printed | mailed | cancelled |
      // failed, read 2026-11-06). The whole UPDATE was refused — lob_order_id with it — so the row stayed
      // approved+planning and the NEXT drain mailed and charged it again. One vocabulary (§6): "mailed".
      const { error: drainStampErr } = await svc.from("direct_mail_campaigns").update({
        status: result.success ? "mailed" : "failed",
        lob_order_id: result.messageId ?? null,
        mailing_date: result.success ? new Date().toISOString().slice(0, 10) : null,
        pieces_mailed: result.success ? 1 : 0,
      }).eq("id", row.id)
      if (drainStampErr) console.error(`[campaign-drain] mailing outcome NOT recorded — the campaign may be drained (and mailed) again: ${drainStampErr.message}`)

      // m491 — the mailing-list row tells the same truth as the campaign row.
      // `mailed_at` matters beyond reporting: it is what the mail over-touch cap
      // counts on (lib/kernel/deconflict countMailTouches).
      if (recipientRowId) {
        const { error: recStatusErr } = await svc
          .from("direct_mail_recipients")
          .update(
            result.success
              ? { delivery_status: "mailed", mailed_at: new Date().toISOString() }
              : { delivery_status: "failed" },
          )
          .eq("id", recipientRowId)
        if (recStatusErr) {
          console.error(
            `[campaign-drain] recipient status update refused for ${recipientRowId}: ${recStatusErr.message}`,
          )
        }
      }

      // NEIGHBOR-NOTIFICATION COUNTERS — derived here because THIS is the first
      // moment a piece has really gone to the printer. The staging action used
      // to write recipients_sent at staging time and its own tombstone explains
      // why that was removed (nothing had been mailed); the consequence was
      // that the column, and responses_received beside it, had no writer at all
      // and the listing's neighbor card reported 0 mailed forever.
      const nnRollup = await refreshNeighborCampaignCounters(svc, row.id)
      if (nnRollup.refusal) {
        console.error(`[campaign-drain] neighbor counter rollup refused for ${row.id}: ${nnRollup.refusal}`)
      }

      if (result.success) out.sent++
      else out.failed++
    } catch {
      await sentinelWrite(svc, svc.from("direct_mail_campaigns").update({ status: "failed" }).eq("id", row.id), { table: "direct_mail_campaigns", flow: "direct_mail_drain_failed", reason: "failure stamp; counted as failed in the drain result" })
      if (recipientRowId) {
        await sentinelWrite(svc, svc.from("direct_mail_recipients").update({ delivery_status: "failed" }).eq("id", recipientRowId), { table: "direct_mail_recipients", flow: "direct_mail_drain_failed", reason: "failure stamp; counted as failed in the drain result" })
      }
      out.failed++
    }
  }

  return out
}
