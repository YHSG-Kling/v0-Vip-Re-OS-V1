// Alert notifier — delivers matched properties via email / SMS / in-app
// All channel delivery writes through the real tables only

import { createServiceClient } from "@/lib/supabase/service"
import { dispatchEmail, dispatchSms } from "@/lib/providers/dispatch"
import { CAMPAIGN_PURPOSE_RULES, campaignPurposeReplyHold, readLastInboundReply } from "@/lib/providers/campaign-purpose"
// agents.id → users.id, the one crossing helper; notifications.user_id is a
// users FK and contacts.agent_id is an agents FK.
import { resolveAgentRecipient } from "@/lib/notifications/recipient-tenant"
import { confirmedCurrentListing, currentListingProblem, OWN_BOARD_ACTIVE_STAGES, type AlertProperty } from "./alert-matcher"
// RENDER BOUNDARY (§6) — this email goes to the BUYER, so the chip speaks the
// public word while `is_price_reduction` (the column) stays as it is.
import { priceImprovementLabel } from "@/lib/listings/price-improvement-label"
import { decryptSecret } from "@/lib/security/secret-crypto"

export interface DeliverResult {
  sent: number
  channelsUsed: string[]
  errors: string[]
}

type MatchedProperty = AlertProperty & { matchScore: number; matchReasons: string[] }

/**
 * WAVE 158 (158I, T41) — THE SEND GATE: is every home STILL a current listing at the moment it goes? Both senders pass through
 * here — the scheduled run (alert-engine.ts runAlert) and "Send Now" (app/actions/property-alerts/alert-actions.ts
 * sendAlertResultNow), which can push a match stored days ago.
 *   · A home on this brokerage's OWN board (listing_id) is RE-READ now, tenant-pinned: it must still sit under an active stage
 *     (OWN_BOARD_ACTIVE_STAGES), undeleted, at the price the buyer is about to be told. Off the board, deleted or repriced since
 *     the match → withheld with the reason. A refused read withholds every own-board home (fail closed).
 *   · Any other home is judged by confirmedCurrentListing on the status its source reported at match time (a stored result
 *     carries it in property_alert_results.mls_status). No status → not confirmed → not sent. External homes are NOT re-asked of
 *     their provider here (that is a paid call) — the match-time status is the evidence.
 */
async function confirmStillCurrent(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  properties: MatchedProperty[],
): Promise<{ current: MatchedProperty[]; withheld: string[] }> {
  const withheld: string[] = []
  const ownIds = [...new Set(properties.map((p) => p.listing_id).filter((x): x is string => !!x))]
  let board = new Map<string, { list_price: number | string | null; lifecycle_stage: string | null; deleted_at: string | null }>()
  let boardUnreadable: string | null = null
  if (ownIds.length) {
    const { data, error } = await supabase
      .from("listings")
      .select("id, list_price, lifecycle_stage, deleted_at")
      .eq("brokerage_id", brokerageId)
      .in("id", ownIds)
    if (error) boardUnreadable = error.message
    else board = new Map(((data ?? []) as Array<{ id: string; list_price: number | string | null; lifecycle_stage: string | null; deleted_at: string | null }>).map((r) => [r.id, r]))
  }
  const current: MatchedProperty[] = []
  for (const p of properties) {
    const label = p.mls_number || p.property_address
    if (p.listing_id) {
      if (boardUnreadable) { withheld.push(`${label}: the brokerage's own board could not be re-read (${boardUnreadable}) — not confirmed current`); continue }
      const row = board.get(p.listing_id)
      if (!row || row.deleted_at) { withheld.push(`${label}: no longer on the brokerage's board`); continue }
      if (!OWN_BOARD_ACTIVE_STAGES.includes(String(row.lifecycle_stage ?? ""))) { withheld.push(`${label}: off the market since the match (now ${row.lifecycle_stage ?? "no stage"})`); continue }
      const nowPrice = row.list_price === null || row.list_price === undefined ? null : Number(row.list_price)
      if (nowPrice !== null && p.list_price !== undefined && p.list_price !== null && Number(p.list_price) !== nowPrice) {
        withheld.push(`${label}: the price changed since the match (${p.list_price} → ${nowPrice})`); continue
      }
      current.push({ ...p, current_basis: "own_board_active" })
      continue
    }
    if (!confirmedCurrentListing(p)) { withheld.push(`${label}: ${currentListingProblem(p)}`); continue }
    current.push(p)
  }
  return { current, withheld }
}

export async function deliverAlertResults(
  alert: any,
  matched: MatchedProperty[],
  brokerageId: string,
  batchId: string
): Promise<DeliverResult> {
  const supabase = createServiceClient()
  const channels: string[] = alert.delivery_channels ?? ["in_app"]
  const channelsUsed: string[] = []
  const errors: string[] = []
  let sent = 0

  // T41 — confirmed current AT SEND TIME (confirmStillCurrent above). What is withheld is said, never dropped silently.
  const { current: properties, withheld } = await confirmStillCurrent(supabase, brokerageId, matched)
  for (const w of withheld) errors.push(`not_current: ${w}`)
  if (properties.length === 0) return { sent: 0, channelsUsed: [], errors: errors.length ? errors : ["nothing to send"] }

  // T42 — the campaign purpose rule decides whether a reply holds an alert (CAMPAIGN_PURPOSE_RULES.property_alert.stopsOnReply).
  // Today it does NOT: the buyer's own saved search is their standing request, so a reply is no reason to stop sending the homes
  // they asked for. Should the rule change, the ONE function (campaignPurposeReplyHold) holds it here, failing closed.
  if (CAMPAIGN_PURPOSE_RULES.property_alert.stopsOnReply) {
    const seriesSince: string | null = alert.last_run_at ?? null
    const reply = await readLastInboundReply(supabase, { brokerageId, contactId: alert.contact_id, sinceIso: seriesSince })
    const held = reply.unreadable
      ? "the buyer's reply history could not be read — not sending blind"
      : campaignPurposeReplyHold({ purpose: "property_alert", lastInboundAt: reply.at, seriesSince })
    if (held) return { sent: 0, channelsUsed: [], errors: [...errors, `replied: ${held}`] }
  }

  // Load contact
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, agent_id")
    .eq("id", alert.contact_id)
    .eq("brokerage_id", brokerageId) // WAVE 158 (158I): tenant-pinned — the service client sees every tenant
    .maybeSingle()

  if (!contact) return { sent: 0, channelsUsed: [], errors: ["contact_not_found"] }

  // RESOLVE THE AGENT ONCE, ABOVE THE CHANNEL BRANCHES.
  //
  // Two rows below are addressed to the contact's agent — the in-app
  // `notifications` row (which needs the agent's users.id, a DISJOINT space from
  // `contacts.agent_id`) and the `smart_assistant_suggestions` row (which needs
  // that same agent's TENANT). This used to be resolved inside the in_app branch
  // only, so the suggestion had no way to reach it and was written untenanted.
  // Resolved once per action, not once per row, and not per channel.
  const alertRecipient = await resolveAgentRecipient(supabase, contact.agent_id ?? null)

  const n = properties.length
  // BOTH OF THESE LINKS WERE BROKEN FOR THE BUYER.
  //
  // portalUrl pointed at /portal/alerts/<id>, which has never existed — every
  // portal route is [contactId]-scoped, because that is how portal access is
  // gated. It is the primary CTA of the alert email AND the entire body of the
  // alert SMS, so every buyer who tapped an alert we sent them got a 404.
  //
  // The second was worse: it sent the BUYER to /crm/contacts/<id>/tours, an
  // agent-only CRM route. Now points at the buyer's own showings surface.
  const base = process.env.NEXT_PUBLIC_APP_URL ?? ""
  const portalUrl = `${base}/portal/${alert.contact_id}/alerts/${alert.id}`
  const agentScheduleUrl = `${base}/portal/${alert.contact_id}/showings`
  // Was `${portalUrl}/settings` — i.e. /portal/<id>/alerts/<id>/settings, a third
  // route that does not exist. The buyer's real settings page is contact-scoped.
  const settingsUrl = `${base}/portal/${alert.contact_id}/settings`

  // ── Email ─────────────────────────────────────────────────────────────────
  if (channels.includes("email") && contact.email) {
    try {
      // Load SendGrid credential
      const { data: sgCred } = await supabase
        .from("platform_credentials")
        .select("api_key, config")
        .eq("brokerage_id", brokerageId)
        .eq("platform", "sendgrid")
        .eq("is_active", true)
        .maybeSingle()

      // Stored keys are enc:v1 envelopes (legacy plaintext passes through) — decrypt before use.
      if (sgCred?.api_key) sgCred.api_key = decryptSecret(sgCred.api_key)
      if (sgCred?.api_key) {
        const subject =`[${n}] New ${n === 1 ? "Property Matches" : "Properties Match"} Your Search, ${contact.first_name}!`
        // Body only — assembleEmail() in dispatchEmail() appends signature + unsubscribe + legal
        const bodyHtml = buildEmailHtml({
          contactFirstName: contact.first_name,
          properties,
          portalUrl,
          agentScheduleUrl,
          settingsUrl,
          n,
        })

        // This site already read the tenant credential — the ONE of five that
        // did — but still ended in a hardcoded address. The shared resolver
        // walks the same cascade and returns null instead of inventing one.
        const { resolveOutboundSender } = await import("@/lib/providers/outbound-sender")
        const resolvedSender = await resolveOutboundSender(supabase as any, brokerageId)
        if (!resolvedSender) throw new Error("no_verified_sender")
        const fromEmail = resolvedSender.email
        // WAVE 159 (159I, owner OC-27): a property alert is the TENANT's mail to its own buyer, so it is sent under the TENANT's
        // brand — the sender name the brokerage configured, else the brokerage's own name. It fell back to the PRODUCT's name
        // here, putting the platform's name on a brokerage's client mail. With neither on file the alert is HELD with a reason:
        // never sent under the platform's or another subscriber's name. Read failures hold too (fail closed).
        let fromName: string | null = resolvedSender.name
        if (!fromName) {
          const { data: brokerageRow, error: brokerageErr } = await supabase
            .from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
          fromName = brokerageErr ? null : (String((brokerageRow as { name?: string | null } | null)?.name ?? "").trim() || null)
        }
        if (!fromName) throw new Error("held: the brokerage has no sender name or business name on file, and an alert is never sent under the platform's or another business's name")

        // WAVE 158 (lane 158I, owner ruling 2026-12-03: "… property alerts need to be campaign purpose. any of these does not
        // need counsel."): the typed campaign purpose `property_alert` — channel purpose campaign (so the unsubscribe footer is
        // assembled; the inferred purpose was `conversation`), consent purpose listing_alerts. And the RESULT IS READ: this used
        // to count the email as sent whatever the gate answered, so a refused alert read as delivered.
        const emailed = await dispatchEmail({
          brokerageId,
          campaignPurpose: "property_alert",
          channelPurpose: "campaign",
          agentId:      contact.agent_id ?? undefined,
          // contactId, NOT leadId — same defect and same fix as the tombstone at
          // app/actions/communications.ts:69-76. `alert.contact_id` is a
          // contacts.id (loaded from `contacts` above); dispatchEmail picks its
          // compliance lookup with `params.contactId ? "contacts" : "leads"`, so
          // passing it as leadId sent it looking for a contacts.id in LEADS,
          // found nothing, and evaluateOutboundCompliance was silently skipped
          // for every alert email. That file was fixed; this one was missed.
          contactId:    alert.contact_id,
          systemSource: "property_alert",
          from:         `${fromName} <${fromEmail}>`,
          to:           contact.email,
          subject,
          html:         bodyHtml,
        })

        if (emailed.success) {
          channelsUsed.push("email")
          sent++
        } else {
          errors.push(`email: ${emailed.error ?? "blocked by gate"}`)
        }
      }
    } catch (err: any) {
      console.error("[alert-notifier] email error:", err?.message)
      errors.push(`email: ${err?.message}`)
    }
  }

  // ── SMS ───────────────────────────────────────────────────────────────────
  if (channels.includes("sms") && contact.phone) {
    try {
      const body = `${n} ${n === 1 ? "property matches" : "properties match"} your search! View now: ${portalUrl}`
      // Route through the gate (consent/opt-out/DNC/quiet-hours/de-confliction + provider cascade)
      // instead of a raw Twilio callConnector — a property-alert SMS is consumer egress.
      const res = await dispatchSms({
        brokerageId,
        to: contact.phone,
        message: body,
        contactId: alert.contact_id,
        systemSource: "property_alerts",
        campaignPurpose: "property_alert",
        channelPurpose: "campaign", // W158-11 (owner 2026-12-03): campaign purpose property_alert — consent purpose listing_alerts, no counsel
      })
      if (res.success) {
        channelsUsed.push("sms")
        sent++
      } else {
        errors.push(`sms: ${res.error ?? "blocked by gate"}`)
      }
    } catch (err: any) {
      console.error("[alert-notifier] sms error:", err?.message)
      errors.push(`sms: ${err?.message}`)
    }
  }

  // ── In-app notification ───────────────────────────────────────────────────
  //
  // `contacts.agent_id` is `REFERENCES agents(id)` (measured on the live schema,
  // not inferred from the name), and `notifications.user_id` is
  // `REFERENCES users(id)` — DISJOINT. Writing the agents id straight in made
  // Postgres refuse the row 23503, and the insert destructured nothing, so the
  // in-app channel reported `channelsUsed.push("in_app")` and `sent++` for a
  // notification that never existed. The id is RESOLVED across the boundary, and
  // the channel is only claimed when the row actually lands.
  //
  // Found by this wave's own guard (C7) rather than by the census: it was already
  // brokerage-stamped, so the tenant scan had nothing to say about it.
  if (channels.includes("in_app")) {
    if (!alertRecipient.ok) {
      errors.push(`in_app: ${alertRecipient.reason}`)
    } else if (!alertRecipient.userId) {
      errors.push("in_app: the contact's agent has no user account — nothing was delivered")
    } else {
      try {
        const { error: alertNotifyError } = await supabase.from("notifications").insert({
        user_id:     alertRecipient.userId,
        brokerage_id: brokerageId,
        type:        "property_alert",
        title:       `${n} new ${n === 1 ? "property" : "properties"} match ${contact.first_name}'s search`,
        body:        properties.map(p => p.property_address).slice(0, 3).join(", ") + (n > 3 ? ` +${n - 3} more` : ""),
        entity_type: "property_alert",
        entity_id:   alert.id,
        priority:    n >= 5 ? "high" : "medium",
        channel:     "in_app",
      })
        // supabase-js RESOLVES a refused insert, so the surrounding try/catch never
        // saw the FK rejection — the channel was reported delivered either way.
        if (alertNotifyError) {
          errors.push(`in_app: ${alertNotifyError.message}`)
        } else {
          channelsUsed.push("in_app")
          sent++
        }
      } catch (err: any) {
        errors.push(`in_app: ${err?.message}`)
      }
    }
  }

  // ── Smart assistant suggestion for agent ──────────────────────────────────
  //
  // TENANT: the agent's `users.brokerage_id`, not this function's `brokerageId`
  // argument and not `agents.brokerage_id`. `getContactCopilotSuggestions`
  // (app/actions/contact-details.ts) reads this table
  // `.eq("agent_id", ctx.agentId).eq("brokerage_id", ctx.brokerageId)` where BOTH
  // come from one `getAgentContext()` — and that context's `brokerageId` IS the
  // session user's `users.brokerage_id`. Any other brokerage leaves the row as
  // invisible as NULL did, which is wave 23's badge-count lesson on this table.
  //
  // NO AGENT, NO ROW. Both readers of this table AND the agent's suggestion queue
  // filter on `agent_id`, so a suggestion with no agent reaches nobody; writing
  // one untenanted as well would just be an invisible row. Named instead.
  if (!alertRecipient.ok) {
    errors.push(`suggestion: ${alertRecipient.reason}`)
  } else if (!contact.agent_id) {
    errors.push("suggestion: this contact has no agent — a suggestion nobody can read was not written")
  } else if (!alertRecipient.brokerageId) {
    errors.push("suggestion: the contact's agent has no users.brokerage_id — nothing to stamp, so nothing was written")
  } else {
    const { error: suggestionError } = await supabase.from("smart_assistant_suggestions").insert({
      agent_id:            contact.agent_id,
      brokerage_id:        alertRecipient.brokerageId,
      title:               `${n} new ${n === 1 ? "property" : "properties"} match ${contact.first_name} ${contact.last_name}'s alert`,
      description:         `Properties delivered via: ${channelsUsed.join(", ")}. Review and add top matches to tour plan.`,
      context_type:        "property_alert",
      action_type:         "review_alert_results",
      action_payload_json: JSON.stringify({ alert_id: alert.id, contact_id: alert.contact_id }),
      priority:            n >= 3 ? "high" : "medium",
      status:              "pending",
    })
    // supabase-js RESOLVES a refused insert, so the try/catch that used to wrap
    // this saw nothing at all — the suggestion was "non-fatal" in the sense that
    // its failure was unobservable.
    if (suggestionError) errors.push(`suggestion: ${suggestionError.message}`)
  }

  // Update delivered_at on results
  const { error: deliveredStampErr } = await supabase
    .from("property_alert_results")
    .update({ delivered_at: new Date().toISOString(), delivery_channel: channelsUsed[0] ?? "in_app", delivery_batch_id: batchId })
    .eq("delivery_batch_id", batchId)
  if (deliveredStampErr) console.error(`[alert-notifier] delivered_at NOT stamped — these matches may be re-sent: ${deliveredStampErr.message}`)

  return { sent, channelsUsed, errors }
}

// ── Email HTML builder ────────────────────────────────────────────────────────
function buildEmailHtml(params: {
  contactFirstName: string
  properties: Array<AlertProperty & { matchScore: number; matchReasons: string[] }>
  portalUrl: string
  agentScheduleUrl: string
  settingsUrl: string
  n: number
}): string {
  const { contactFirstName, properties, portalUrl, agentScheduleUrl, settingsUrl, n } = params
  const cards = properties.map(p => `
    <tr>
      <td style="padding:16px;border-bottom:1px solid #e5e7eb;">
        ${p.primary_photo_url ? `<img src="${p.primary_photo_url}" width="100%" style="max-height:180px;object-fit:cover;border-radius:6px;margin-bottom:8px;" alt="Property photo" />` : ""}
        <p style="margin:0 0 4px;font-weight:600;font-size:15px;color:#111827;">${p.property_address}${p.city ? `, ${p.city}` : ""}</p>
        <p style="margin:0 0 8px;font-size:14px;color:#374151;">${p.list_price ? new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(p.list_price) : "Price TBD"}${p.bedrooms ? ` · ${p.bedrooms} bd` : ""}${p.bathrooms ? ` · ${p.bathrooms} ba` : ""}${p.sqft ? ` · ${p.sqft.toLocaleString()} sqft` : ""}</p>
        ${p.is_price_reduction ? `<span style="display:inline-block;background:#fef2f2;color:#dc2626;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;margin-bottom:6px;">${priceImprovementLabel("badge")}</span>` : `<span style="display:inline-block;background:#f0fdf4;color:#16a34a;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;margin-bottom:6px;">New Listing</span>`}
        <p style="margin:4px 0 8px;font-size:12px;color:#6b7280;">${p.matchReasons.slice(0, 3).join(" · ")}</p>
        ${p.listing_url ? `<a href="${p.listing_url}" style="color:#2563eb;font-size:13px;font-weight:600;text-decoration:none;">View Details &rarr;</a>` : ""}
      </td>
    </tr>
  `).join("")

  return `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;background:#f9fafb;margin:0;padding:0;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
  <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.1);">
    <tr><td style="padding:24px;background:#2563eb;color:#fff;">
      <h1 style="margin:0;font-size:20px;font-weight:700;">${n} New ${n === 1 ? "Property" : "Properties"} Match Your Search</h1>
      <p style="margin:4px 0 0;font-size:14px;opacity:.85;">Hi ${contactFirstName}, we found new matches for you!</p>
    </td></tr>
    ${cards}
    <tr><td style="padding:24px;text-align:center;border-top:1px solid #e5e7eb;">
      <a href="${portalUrl}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:6px;font-weight:600;text-decoration:none;margin-right:8px;">View All Matches</a>
      <a href="${agentScheduleUrl}" style="display:inline-block;border:1px solid #d1d5db;color:#374151;padding:12px 24px;border-radius:6px;font-weight:600;text-decoration:none;">Schedule a Showing</a>
      <p style="margin:16px 0 0;font-size:12px;color:#9ca3af;"><a href="${settingsUrl}" style="color:#6b7280;">Adjust your alerts</a></p>
    </td></tr>
  </table>
  </td></tr></table></body></html>`
}
