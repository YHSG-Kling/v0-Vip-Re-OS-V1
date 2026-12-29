/**
 * Inbound email webhook — provider-aware AND per-user-aware.
 *
 * Two classes of provider handled in one endpoint:
 *
 *   TRANSACTIONAL (HMAC-signed payload):
 *     postmark / sendgrid / mailgun / resend
 *   PER-USER OAUTH (push notification → API fetch):
 *     gmail / outlook
 *
 * Per-user resolution: the provider settings come from the USER, not the
 * brokerage. Independent-contractor agents + team leads use Gmail / Outlook
 * (their own); brokerage staff use the transactional provider on the
 * brokerage's domain. lib/inbound-mail/resolve-user-provider.ts walks the
 * cascade (user → team → brokerage) to find the right credential row.
 *
 * ── RULING (wave 74, owner verbatim, 2026-09-18): "if this email is coming into
 * a tenant or user account, that email needs to be processed to their crm so if
 * it is a brokerage account, comes in as a lead not a raw lead and if it is an
 * agent or team lead, then a new contact but only if they have real estate
 * intent or could be a transactional email like an offer for an in-house
 * listing, etc." An unknown sender (no offer/deal-doc match, no portal-lead
 * match, no known contact) now runs through lib/lead-pipeline/
 * unknown-sender-identification.ts — the SAME module + classifier
 * app/api/providers/inbound/route.ts uses, never a second one. Because this
 * door is PER-USER-AWARE (resolvedCredential carries scope: 'agent' | 'team' |
 * 'brokerage'), resolveInboundMailboxOwner can resolve an AGENT or TEAM-LEAD
 * mailbox here (unlike the other door's shared brokerage webhook).
 *
 * ── SUPERSEDED (waves 85 + 86): the wave-74 split (agent/team-lead mailbox → CONTACT, brokerage →
 * lead) is gone. Wave 86, owner verbatim: "yes all mailboxes should be configured the same." — a
 * qualifying unknown sender to ANY mailbox lands RAW → dedup → enrich → dedup → THE lead gate
 * (unknown-sender-identification.ts::landUnknownSenderRaw); the resolved owner is the tenant and the
 * provenance recorded on the raw row, never a route.
 */

import { type NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  detectInboundProvider, parseInbound, parseFetchInstruction, verifyInbound,
  type ParsedInboundEmail,
} from "@/lib/inbound-mail/providers"
import { issueBucketObjectUrl } from "@/lib/storage/document-buckets"
import { removeOrRecordOrphan } from "@/lib/storage/put-and-sign"
import { resolveUserByInboundIdentifier } from "@/lib/inbound-mail/resolve-user-provider"
import { fetchGmailMessagesSinceHistory, fetchOutlookMessage } from "@/lib/inbound-mail/oauth-fetchers"
import { requireTenantedUnambiguousTenant } from "@/lib/kernel/unambiguous-tenant"
import { processInboundCommunication, proposeSpherePartnerIntentOnInbound, recordInboundCommunication } from "@/lib/communications/inbound-record"

export async function POST(request: NextRequest) {
  const rawBody = await request.text()

  // Outlook subscription-validation handshake: Microsoft Graph sends a single
  // POST with ?validationToken=<random> when creating a subscription. We
  // must echo it back as text/plain to complete the handshake.
  const url = new URL(request.url)
  const validationToken = url.searchParams.get("validationToken")
  if (validationToken) {
    return new Response(validationToken, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    })
  }

  // 1) Detect provider — works for both classes
  const provider = detectInboundProvider(request.headers, rawBody)
  if (!provider) {
    return NextResponse.json({ error: "No recognized inbound-email provider in this request" }, { status: 401 })
  }

  // 2) Verify the request (HMAC for transactional, JWT-or-clientState for OAuth)
  if (!verifyInbound(provider, rawBody, request.headers)) {
    return NextResponse.json({ error: `Invalid ${provider} signature` }, { status: 401 })
  }

  // 3) Get parsed emails. Two paths:
  //    TRANSACTIONAL: parseInbound returns the full email payload directly.
  //    OAUTH (gmail/outlook): parseFetchInstruction returns the IDs we need
  //      to fetch the actual messages via the user's stored OAuth tokens.
  let emails: ParsedInboundEmail[] = []
  let resolvedCredential = null as Awaited<ReturnType<typeof resolveUserByInboundIdentifier>>

  if (provider === "gmail" || provider === "outlook") {
    const instruction = parseFetchInstruction(provider, rawBody)
    if (!instruction) {
      return NextResponse.json({ error: `Could not parse ${provider} notification` }, { status: 400 })
    }
    // Identify the user — Gmail by inboxEmail, Outlook by clientState
    resolvedCredential = await resolveUserByInboundIdentifier({
      platform:           provider,
      inboxEmail:         instruction.inboxEmail,
      outlookClientState: instruction.outlookClientState,
    })
    if (!resolvedCredential) {
      return NextResponse.json({ error: `No user inbox registered for this ${provider} notification` }, { status: 404 })
    }
    if (provider === "gmail" && instruction.historyId) {
      emails = await fetchGmailMessagesSinceHistory({
        credential:   resolvedCredential,
        newHistoryId: instruction.historyId,
      })
      // Persist the new history_id so the next push starts from here.
      //
      // NOT optional, and the result is now read. This is Gmail's incremental
      // sync cursor: if the write is lost the next push notification replays
      // from the OLD history_id, so the same inbound emails are fetched and
      // processed again. The failure mode is duplicate inbound handling, which
      // is exactly the sort of thing that looks like a mystery rather than a
      // bug — and supabase-js resolves a rejected update, so nothing surfaced.
      const supabase = createServiceClient()
      const { error: cursorError } = await supabase
        .from("platform_credentials")
        .update({ config: { ...resolvedCredential.config, history_id: instruction.historyId } })
        .eq("id", resolvedCredential.credential_id)
      if (cursorError) {
        console.error(
          `[inbound-mail] Gmail history cursor NOT advanced for credential ${resolvedCredential.credential_id} — the next push will replay:`,
          cursorError.message,
        )
      }
    } else if (provider === "outlook" && instruction.outlookResource) {
      const one = await fetchOutlookMessage({
        credential:  resolvedCredential,
        resourceUrl: instruction.outlookResource,
      })
      if (one) emails = [one]
    }
  } else {
    // TRANSACTIONAL provider — body is the email itself
    const parsed = parseInbound(provider, rawBody)
    if (!parsed) {
      return NextResponse.json({ error: `Could not parse ${provider} body` }, { status: 400 })
    }
    emails = [parsed]
    // For transactional, resolve user/brokerage by recipient address
    resolvedCredential = await resolveUserByInboundIdentifier({
      platform:  provider,
      toAddress: parsed.toEmail,
    })
  }

  if (emails.length === 0) {
    return NextResponse.json({ ok: true, provider, action: "no_new_messages" })
  }

  // 4) For each email: identify the contact (by FROM or TO) within the
  //    resolved brokerage, then upload each attachment through the universal
  //    helper (scanner fires automatically).
  const supabase = createServiceClient()
  const { uploadDocument } = await import("@/lib/documents/upload-document")
  const results: Array<{ email_from: string; uploads: number }> = []

  for (const email of emails) {
    // WAVE 74 CORRECTION: this used to skip a zero-attachment email ENTIRELY, before
    // brokerage/contact resolution ever ran — which meant portal-lead notification
    // emails (no attachment) and any genuine inquiry with no attachment never reached
    // the portal-lead intake or (now) unknown-sender identification below. The
    // attachment gate now applies only to the attachment-upload loop at the bottom,
    // where it always did the real work; every email still gets resolved + routed.

    // Determine brokerage scope. For OAuth: from resolvedCredential.brokerage_id.
    // For transactional: from the matched credential OR via contact lookup.
    let brokerageId = resolvedCredential?.brokerage_id ?? null
    let contactId: string | null = null
    // True only when the CONTACT is the sender (a FROM match). A TO match is our own mail to them — never their reply.
    let contactIsSender = false

    // Set when the sender's identity could not be settled — the message attaches to nobody and is NOT landed as an unknown sender.
    let senderHeld: string | null = null
    if (email.fromEmail) {
      if (brokerageId) {
        // Tenant already established by the credential — resolve the sender WITHIN it.
        // WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect"; §6). TOMBSTONE — what stood
        // here was `.eq("email", fromEmail).maybeSingle()` with the error unread: case-sensitive, and two contacts sharing one
        // household address made the read REFUSE, the refusal read as "unknown sender", and the person was landed again as a new
        // lead. The survivor is THE sender verdict (lib/contact-pipeline/contact-capture.ts resolveSenderIdentity: the address
        // case-insensitively, bestCaptureMatch): one holder is that contact; two holders, or a refused read, hold the message —
        // attached to nobody, nobody minted, the Data Steward's identity review carrying the candidate ids.
        const { resolveSenderIdentity, recordIdentityReview } = await import("@/lib/contact-pipeline/contact-capture")
        const who = await resolveSenderIdentity(supabase as never, { brokerageId, email: email.fromEmail, leads: "none" })
        if (who.kind === "match" && who.type === "contact") { contactId = who.id; contactIsSender = true }
        else if (who.kind === "held") {
          senderHeld = `${who.verdict}: ${who.reason}`
          console.warn(`[inbound-mail] sender identity ${who.verdict} — attached to nobody, not landed as an unknown sender`)
          const first = who.candidates[0] as { type: "contact" | "lead"; id: string } | undefined
          if (first) {
            const review = await recordIdentityReview(supabase as never, {
              brokerageId, entity: first, verdict: "ambiguous", reasons: who.reasons,
              candidates: who.candidates as Array<{ type: "contact" | "lead"; id: string }>, source: "inbound_email",
            }).catch((e: unknown) => ({ warnings: [`identity review threw: ${e instanceof Error ? e.message : String(e)}`] }))
            for (const w of review.warnings) console.warn(`[inbound-mail] identity review: ${w}`)
          }
        }
      } else {
        // No credential-derived tenant, so the sender's email is all we have to go on.
        // An email address is not unique across tenants: the same person can be a
        // contact at two brokerages, and .maybeSingle() would have handed us whichever
        // row came back first — which then became `brokerageId` for the entire flow
        // below (offer intake, document upload, transaction routing). One shared
        // address filed another tenant's documents.
        //
        // Take the match only when it is UNAMBIGUOUS. Two or more tenants claiming the
        // sender means we cannot know whose mail this is, and guessing is the bug.
        //
        // ONE SPELLING OF THE RULE (§6). This block used to build its own Set and
        // test `rows.length === 1 || (rows.length > 1 && tenants.size === 1)`,
        // which is `length >= 1 && size === 1` written the long way — and the same
        // sentence appeared twice more in app/api/webhooks/sendgrid-events/route.ts.
        // Survivor: lib/kernel/unambiguous-tenant.ts.
        //
        // requireTenantedUnambiguousTenant, not the plain form: `brokerageId`
        // feeds `.eq("brokerage_id", brokerageId)` for the whole flow below, so a
        // single candidate whose brokerage_id is NULL must NOT be accepted. The
        // old expression took it (the row type claimed non-null; the column is
        // nullable) and the null then flowed into the tenant predicate. That is
        // the one behavioural change here, and it fails CLOSED.
        const { data: matches } = await supabase
          .from("contacts")
          .select("id, brokerage_id")
          .eq("email", email.fromEmail)
          .limit(2)
        const senderMatch = requireTenantedUnambiguousTenant(
          (matches ?? []) as Array<{ id: string; brokerage_id: string | null }>,
        )
        if (senderMatch.ok) {
          contactId = senderMatch.rows[0].id
          brokerageId = senderMatch.brokerageId
          contactIsSender = true
        } else if (senderMatch.reason === "ambiguous_tenant") {
          console.warn(
            `[inbound-mail] sender ${email.fromEmail} is a contact at ${senderMatch.tenantCount} brokerages — ` +
            "refusing to guess a tenant; skipping this message",
          )
        }
      }
    }
    if (!contactId && email.toEmail && brokerageId) {
      const { data: c } = await supabase
        .from("contacts")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("email", email.toEmail)
        .maybeSingle()
      if (c) contactId = c.id as string
    }

    // WAVE 146 (lane 146B, owner ruling 7): THE PLATFORM's own prospect wrote back. Platform outreach goes out from the
    // platform sender (lib/platform/prospect-followup.ts → sendEmail), so a reply reaches a mailbox NO tenant credential
    // owns. When no tenant was resolved (neither a mailbox binding nor an unambiguous tenant contact) and the sender is
    // exactly one platform prospect, the reply is recorded on the PLATFORM funnel (contract C1's platform path —
    // platform_prospects.details.inbound / last_inbound_at, no tenant data) and the prospect sweep's arbiter hands them to
    // platform staff instead of nudging. Before this, details.last_inbound_at had a reader and no writer.
    // A From the receiving provider FAILED to authenticate (DMARC / DKIM / SPF — lib/inbound-mail/message-meta.ts) is never
    // recorded as the person's words (a forged "reply" could stop a ladder or an opt-out); "unknown" is recorded with it said.
    if (!resolvedCredential && !brokerageId && email.fromEmail && email.senderAuth !== "fail" && ((email.bodyText ?? "").trim() || email.subject)) {
      try {
        const { normalizeProspectEmail } = await import("@/lib/platform/prospect-capture")
        const from = normalizeProspectEmail(email.fromEmail)
        if (from) {
          const { data: prospects, error: prospectErr } = await supabase.from("platform_prospects").select("id").eq("email", from).limit(2)
          if (prospectErr) console.error(`[inbound-mail] platform prospect lookup refused: ${prospectErr.message}`)
          else if ((prospects ?? []).length === 1) {
            // RECORD ONLY (contract C1's platform path): the platform funnel's reaction is its own sweep (the arbiter reads
            // details.last_inbound_at) — no tenant chain, no tenant opt-out, no tenant arbiter.
            const r = await recordInboundCommunication({
              platform: true,
              channel: "email",
              provider,
              providerRef: email.messageId ?? null,
              party: { kind: "platform_prospect", id: (prospects as Array<{ id: string }>)[0].id },
              subject: email.subject || null,
              body: (email.bodyText ?? "").trim() || email.subject,
              surface: provider,
              threadRef: { from_email: email.fromEmail, to_email: email.toEmail, in_reply_to: email.inReplyTo ?? null, sender_auth: email.senderAuth ?? "unknown" },
            })
            if (!r.recorded && !r.duplicate) console.error(`[inbound-mail] platform prospect reply NOT recorded: ${r.error ?? "unknown"}`)
          }
        }
      } catch (e) {
        console.error("[inbound-mail] platform prospect reply record failed:", e instanceof Error ? e.message : String(e))
      }
    }

    // EMAIL → OFFER lookout (runs BEFORE the known-contact requirement, since an outside agent
    // emailing an offer is NOT a known contact).
    //
    // WHOSE MAILBOX THIS IS, PASSED THROUGH (wave 12, R1). This route already
    // resolves the credential that owns the inbox and used to hand the offer
    // lane only the SENDER — the one identity an outside buyer's agent does not
    // have with us. The mailbox owner is the authority the owner's ruling names:
    // watch the LISTING AGENT's inbox for the listing's address. `agent_user_id`
    // is a `users.id` and `listings.agent_id` is an `agents.id`; the intake
    // RESOLVES between them and never coalesces one into the other.
    //
    // The transactional lane frequently resolves no agent at all. That is passed
    // through as null, and the intake keeps its brokerage-wide fallback and
    // records that the match was unkeyed — the working path is not deleted.
    const mailbox = {
      userId:  resolvedCredential?.agent_user_id ?? null,
      address: resolvedCredential?.account_id ?? email.toEmail ?? null,
    }

    // ── GOOGLE eSIGNATURE COMPLETION (wave 89, lane 89E) ──────────────────────
    // Google eSignature has no API and no webhook; its completion notice is an
    // EMAIL from esignature-noreply@google.com to the requester — this mailbox.
    // Detected here on the same door that reads the mailbox for offers; the
    // mailbox owner (the requester) is told to file the executed PDF through the
    // signed-copy upload door. An attached executed PDF still runs through the
    // deal-doc lookout below (it files the "file it to the deal" card by address);
    // Google's automated sender then STOPS here — it is never a portal lead and
    // never an unknown sender to enrich.
    const googleEsign = await (async () => {
      const { detectGoogleEsignMail } = await import("@/lib/esign/google-esign-completion")
      return detectGoogleEsignMail({ fromEmail: email.fromEmail, subject: email.subject })
    })()
    if (googleEsign && brokerageId) {
      const { noticeGoogleEsignCompletion } = await import("@/lib/esign/google-esign-completion")
      const notice = await noticeGoogleEsignCompletion(supabase, {
        brokerageId,
        mailboxUserId: mailbox.userId,
        mail: googleEsign,
        pdfAttached: email.attachments.some((a) => a.mime === "application/pdf"),
      })
      if (!notice.ok) console.error("[inbound-mail] Google eSignature completion notice NOT delivered:", notice.error)
    }

    if (brokerageId && email.attachments.some((a) => a.mime === "application/pdf")) {
      try {
        const { tryIngestInboundOffer, tryRouteOutboundOfferReply } = await import("@/lib/inbound-mail/offer-intake")
        const intake = await tryIngestInboundOffer({
          brokerageId,
          subject:         email.subject ?? null,
          bodyText:        email.bodyText ?? null,
          fromEmail:       email.fromEmail ?? null,
          // The sender's display name — the outside buyer's agent's own header,
          // the cheapest honest source of the name on their outside_agents
          // record (wave 94, lib/offers/outside-agent-record.ts).
          fromName:        email.fromName ?? null,
          senderContactId: contactId,
          mailbox,
          attachments:     email.attachments.map((a) => ({ fileName: a.fileName, mime: a.mime, contentB64: a.contentB64 ?? null })),
        }, supabase)
        if (intake.handled) {
          results.push({ email_from: email.fromEmail, uploads: 0 })
          continue
        }
        // THE OUTBOUND RECIPROCAL (wave 12, R2). We sent our buyer's offer OUT to
        // an outside listing agent; this is their reply coming back. It cannot
        // reach the branch above: an outside listing has no `listings` row, so
        // `offers.listing_id` is null and there is nothing for the address match
        // to compare against. The counterparty address recorded at send time is
        // the only key this mail will ever have.
        const replied = await tryRouteOutboundOfferReply({
          brokerageId,
          subject:     email.subject ?? null,
          fromEmail:   email.fromEmail ?? null,
          mailbox,
          attachments: email.attachments.map((a) => ({ fileName: a.fileName, mime: a.mime, contentB64: a.contentB64 ?? null })),
          // WAVE 143 (lane 143A): the reply's identity and its sender's authentication ride along — the outside-offer loop
          // matches by reference/thread, claims the message once (idempotent) and refuses to trust a failed sender.
          bodyText:   email.bodyText ?? null,
          messageId:  email.messageId ?? null,
          inReplyTo:  email.inReplyTo ?? null,
          references: email.references ?? null,
          senderAuth: email.senderAuth ?? "unknown",
        }, supabase)
        if (replied.handled) {
          results.push({ email_from: email.fromEmail, uploads: replied.documentIds?.length ?? 0 })
          continue
        }
        // Not an offer — but maybe another deal doc (signed contract / inspection / appraisal /
        // lender CTC / disclosure) for an in-house listing. Classify + route to the owning manager's
        // agent (confirm-first; we don't auto-file a transaction doc from an email).
        const { routeInboundDealDoc } = await import("@/lib/inbound-mail/deal-doc-intake")
        const routed = await routeInboundDealDoc({
          brokerageId,
          subject:     email.subject ?? null,
          bodyText:    email.bodyText ?? null,
          fromEmail:   email.fromEmail ?? null,
          attachments: email.attachments.map((a) => ({ fileName: a.fileName, mime: a.mime, contentB64: a.contentB64 ?? null })),
        }, supabase)
        if (routed.handled) {
          results.push({ email_from: email.fromEmail, uploads: 0 })
          continue
        }
      } catch (e) {
        console.error("[inbound-mail] offer/deal-doc intake failed (non-fatal):", e)
      }
    }

    // THE OUTSIDE LISTING AGENT'S REPLY WITH NO PDF (wave 143, lane 143A). The block above is PDF-gated (an inbound OFFER
    // always carries a contract), but a seller's response is often just words — "the seller accepts", "we countered, see
    // below", "the seller has accepted another offer" — and a reply that never reached the loop was a decision nobody was
    // told about. The same router, the same idempotency and sender checks; it only handles a message that matches an offer
    // we sent out, so an unrelated email falls through to the lanes below untouched.
    if (brokerageId && email.fromEmail && !email.attachments.some((a) => a.mime === "application/pdf")) {
      try {
        const { tryRouteOutboundOfferReply } = await import("@/lib/inbound-mail/offer-intake")
        const replied = await tryRouteOutboundOfferReply({
          brokerageId,
          subject:     email.subject ?? null,
          fromEmail:   email.fromEmail ?? null,
          mailbox,
          attachments: [],
          bodyText:    email.bodyText ?? null,
          messageId:   email.messageId ?? null,
          inReplyTo:   email.inReplyTo ?? null,
          references:  email.references ?? null,
          senderAuth:  email.senderAuth ?? "unknown",
        }, supabase)
        if (replied.handled) {
          results.push({ email_from: email.fromEmail, uploads: 0 })
          continue
        }
      } catch (e) {
        console.error("[inbound-mail] outside-offer reply routing failed (non-fatal):", e)
      }
    }

    // Google's eSignature mailer is an automated sender: whatever the deal-doc
    // lookout did with an attached executed PDF, the message goes no further —
    // not a portal lead, not an unknown sender to identify and enrich.
    if (googleEsign) {
      results.push({ email_from: email.fromEmail, uploads: 0 })
      continue
    }

    // PORTAL LEAD intake (Zillow / realtor.com / Opcity notification emails the
    // tenant auto-forwards here) — runs BEFORE the known-contact requirement,
    // since the sender is the portal, never a contact. Conservative detection;
    // a hit lands in the GATED lead pipeline (raw → dedupe → suppression →
    // promotion → speed-to-lead). Best-effort.
    if (brokerageId) {
      try {
        const { parsePortalLeadEmail, ingestPortalLead } = await import("@/lib/lead-pipeline/portal-lead-intake")
        const portalLead = parsePortalLeadEmail({
          fromEmail: email.fromEmail ?? null,
          subject: email.subject ?? null,
          bodyText: email.bodyText ?? null,
        })
        if (portalLead) {
          // The mailbox OWNER is the agent the portal routed this lead to — the
          // contact is created assigned to them (owner's rule: portal leads are
          // agent-assigned contacts, never cold raw leads).
          await ingestPortalLead(supabase, brokerageId, portalLead, mailbox.userId)
          results.push({ email_from: email.fromEmail, uploads: 0 })
          continue
        }
      } catch (e) {
        console.error("[inbound-mail] portal-lead intake failed (non-fatal):", e)
      }
    }

    // ── UNKNOWN SENDER IDENTIFICATION (wave 74, owner ruling) ──────────────────
    // No offer/deal-doc match, no portal-lead match, no known contact — but the
    // brokerage IS known (from the resolved per-user/per-brokerage credential,
    // never the email body, CLAUDE.md §4). Route through the SAME module the
    // OTHER inbound door (app/api/providers/inbound/route.ts) uses — no second
    // classifier. This route is the PER-USER-AWARE door, so its mailbox owner
    // can be an AGENT or TEAM LEAD (recorded as provenance since wave 86 — every mailbox lands
    // raw the same way; not always 'brokerage' the way the shared
    // webhook door is) — resolveInboundMailboxOwner reads resolvedCredential's
    // own scope (user → team → brokerage cascade, lib/inbound-mail/
    // resolve-user-provider.ts's existing mailbox/user binding table).
    // LANE FX-C — A KNOWN SPHERE PARTNER IS NOT AN UNKNOWN SENDER: THE verdict over the tenant's sphere partners first; a match
    // whose keeping agent is active is kept on the partner's timeline and PROPOSED to that agent (nothing recorded for them,
    // nothing answered) — and is not landed as an unknown sender. Anything less proceeds exactly as before. A From that failed
    // authentication is never believed to be a partner.
    if (senderHeld) {
      results.push({ email_from: email.fromEmail, uploads: 0 })
      continue
    }
    if (!contactId && brokerageId && email.fromEmail && resolvedCredential && email.senderAuth !== "fail") {
      const partnerProposal = await proposeSpherePartnerIntentOnInbound(supabase, {
        brokerageId, sender: { email: email.fromEmail, name: email.fromName ?? null }, channel: "email",
        providerRef: email.messageId ?? null, subject: email.subject ?? null, body: email.bodyText ?? "",
      })
      for (const w of partnerProposal.warnings) console.warn(`[inbound-mail] sphere partner check: ${w}`)
      if (partnerProposal.proposed) {
        results.push({ email_from: email.fromEmail, uploads: 0 })
        continue
      }
    }
    if (!contactId && brokerageId && email.fromEmail && resolvedCredential) {
      try {
        const { identifyAndRouteUnknownSender, resolveInboundMailboxOwner } =
          await import("@/lib/lead-pipeline/unknown-sender-identification")
        const mailboxOwner = await resolveInboundMailboxOwner(supabase, {
          doorKind: "resolved_credential",
          credential: resolvedCredential,
        })
        const identified = await identifyAndRouteUnknownSender({
          mailboxOwner,
          fromEmail: email.fromEmail,
          subject:   email.subject ?? null,
          body:      email.bodyText ?? "",
          messageId: null,
          raw:       email,
        })
        // TOMBSTONE (wave 86, lane 86A — owner: "yes all mailboxes should be configured the same."):
        // the `contact_created` branch that set contactId for an agent/team-lead mailbox is DELETED.
        // Survivor: lib/lead-pipeline/unknown-sender-identification.ts::landUnknownSenderRaw — EVERY
        // mailbox (brokerage, agent, team lead) lands the sender RAW → dedup → enrich → dedup → THE
        // lead gate. So "lead_created" / "raw_held", "dropped" (spam/vendor/automated/no-intent) and
        // "held" (classifier unavailable, fail-closed) all leave
        // contactId null — a fresh LEAD has no contact to file an attachment
        // under yet, so this email's own attachments (if any) are not filed
        // anywhere by THIS route; the module itself counts the outcome
        // (lifecycle_events), never a silent no-op.
      } catch (err) {
        console.error("[inbound-mail] unknown-sender identification failed (non-blocking):", err)
      }
    }

    if (!contactId || !brokerageId) {
      results.push({ email_from: email.fromEmail, uploads: 0 })
      continue
    }

    // WAVE 146 (lane 146B, owner ruling 3): a KNOWN CONTACT's emailed reply now lands in the ONE history. Before this the
    // route filed only the attachments — the words themselves reached no thread, no inbox, no arbiter. Contract C1
    // (lib/communications/inbound-record.ts): messages on the contact's ONE thread, keyed on the provider's Message-ID (a
    // redelivery is a duplicate), then opt-out → the response-driven sequence stop → intent → the arbiter's responder.
    if (contactIsSender && email.senderAuth === "fail") {
      console.warn(`[inbound-mail] sender authentication FAILED for ${email.fromEmail} — not recorded as the contact's reply (attachments still filed)`)
    } else if (contactIsSender && ((email.bodyText ?? "").trim() || email.subject)) {
      try {
        const r = await processInboundCommunication({
          brokerageId,
          channel: "email",
          provider,
          providerRef: email.messageId ?? null,
          party: { kind: "contact", id: contactId },
          subject: email.subject || null,
          body: (email.bodyText ?? "").trim() || email.subject,
          surface: provider,
          threadRef: { from_email: email.fromEmail, to_email: email.toEmail, in_reply_to: email.inReplyTo ?? null, sender_auth: email.senderAuth ?? "unknown" },
        })
        if (!r.record.recorded && !r.record.duplicate) console.error(`[inbound-mail] contact reply NOT recorded: ${r.record.error ?? "unknown"}`)
      } catch (e) {
        console.error("[inbound-mail] contact reply record failed (attachments still filed):", e instanceof Error ? e.message : String(e))
      }
    }

    // Pre-link to the contact's most-recent open offer when no ref:offer in subject
    let offerId: string | null = null
    const subjMatch = email.subject.match(/ref:offer:([0-9a-f-]{36})/i)
    if (subjMatch) {
      offerId = subjMatch[1]
    } else {
      const { data: openOffer } = await supabase
        .from("offers")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("contact_id", contactId)
        .in("status", ["submitted","accepted","countered"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      offerId = (openOffer?.id as string | null) ?? null
    }

    let uploaded = 0
    for (const att of email.attachments) {
      if (!att.contentB64) continue
      const buf  = Buffer.from(att.contentB64, "base64")
      const safe = att.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")
      const path = `${brokerageId}/${contactId}/${Date.now()}_${safe}`
      const { data: up, error: upErr } = await supabase.storage
        .from("documents")
        .upload(path, buf, { contentType: att.mime, upsert: false })
      // An emailed-in attachment is whatever the counterparty sent — a signed
      // contract, an addendum, a client's bank letter. getPublicUrl put every
      // one at a permanent, unauthenticated URL that the row then persisted.
      // One issuer, fail closed: no signed URL → the bytes are removed and the
      // attachment is skipped, never filed behind a public link.
      let storageUrl: string | null = null
      if (!upErr && up) {
        const issued = await issueBucketObjectUrl(supabase as never, { bucket: "documents", objectPath: up.path })
        if (issued.ok) {
          storageUrl = issued.url
        } else {
          console.error(`[inbound-mail] ${issued.reason}`)
          await removeOrRecordOrphan(supabase as never, {
            bucket: "documents", objectPath: up.path,
            reason: "inbound_mail_sign_failed", detail: issued.reason,
            brokerageId,
          })
        }
      }
      if (!storageUrl) continue

      const r = await uploadDocument({
        brokerageId,
        storageUrl,
        fileName:     att.fileName,
        documentType: "uploaded_document",
        contactId,
        offerId,
        metadata: {
          source:      "inbound_email",
          provider,
          from_email:  email.fromEmail,
          to_email:    email.toEmail,
          subject:     email.subject,
          mime:        att.mime,
          credential_scope: resolvedCredential?.scope ?? null,
          user_id:     resolvedCredential?.agent_user_id ?? null,
        },
      })
      if (r.success) uploaded++
    }
    results.push({ email_from: email.fromEmail, uploads: uploaded })
  }

  return NextResponse.json({
    ok:                true,
    provider,
    user_scoped:       provider === "gmail" || provider === "outlook",
    credential_scope:  resolvedCredential?.scope ?? null,
    emails_processed:  emails.length,
    results,
  })
}
