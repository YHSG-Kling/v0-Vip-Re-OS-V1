// SYSTEM: Inbound Message Router (Provider-Routed)
// Single ingress for all inbound provider events (email / SMS).
// No CRON_SECRET — uses provider signature validation via inbound-router.ts.
// The Kernel remains the authority on what happens next.
//
// ── RULING (wave 74, owner verbatim, 2026-09-18, correcting wave 73A): "you got the inbound
// email unknown process incorrect. if this email is coming into a tenant or user account, that
// email needs to be processed to their crm so if it is a brokerage account, comes in as a lead
// not a raw lead and if it is an agent or team lead, then a new contact but only if they have
// real estate intent or could be a transactional email like an offer for an in-house listing,
// etc." ─────────────────────────────────────────────────────────────────────────────────────
// An EMAIL sender who matches no CONTACT (Step 3) and no active LEAD (Step 4) used to silently
// no-op (`{ linked: false }`, no row, no count — wave 72A recorded this); wave 73A fixed the
// silent no-op but routed EVERY intent-carrying sender through the RAW SCRAPED pipeline
// regardless of which mailbox received the mail — wrong per this wave's correction. Step 5d
// below now runs that sender through lib/lead-pipeline/unknown-sender-identification.ts: a
// cheap deterministic pre-filter (bounce/no-reply/mailer-daemon/vendor-domain/our-own-domain,
// zero model spend) drops automated mail; a small AI real-estate-intent + transactional read
// (fail-closed — a classifier outage HOLDS, never guesses) decides spam/no-intent (dropped,
// counted) vs qualifying (real-estate intent OR a transactional email — an offer/showing/
// inspection/escrow/contract on an in-house listing, even with no intent language). This email
// door is a SHARED BROKERAGE WEBHOOK (the webhook URL is configured one per brokerage). BLIND-SPOT
// FIX (lane 75D, 2026-09-18): inbound-router.ts's normalizers now carry the raw "To"/envelope-
// recipient address (InboundMessage.toEmail) for every email provider, so resolveInboundMailboxOwner
// tries the SAME per-user mailbox binding (platform_credentials.account_id) the other inbound door
// already resolves through BEFORE falling back to the brokerage-wide mailbox — several distinct
// recipient addresses (an agent's own configured inbound alias, a team's, the brokerage's) can all
// deliver to this ONE webhook URL, and only the message's own recipient tells them apart. A match
// resolves ownerKind='agent'/'team_lead' exactly as the per-user-aware door would (→ CONTACT, not a
// lead); no match still resolves 'brokerage' honestly (→ LEAD DIRECTLY, never raw_scraped_leads). On
// a fresh lead, this sets entityType/entityId exactly as an already-matched lead would, so every step
// below — including Step 8b's processInboundEmail — runs unchanged and the AI ISA starts qualifying
// on the ORIGINAL email.
// ── SUPERSEDED ROUTING (waves 85 + 86): wave 85 sent the brokerage mailbox RAW → dedup → enrich →
// dedup → THE lead gate (never a direct lead insert); wave 86 (owner verbatim: "yes all mailboxes
// should be configured the same.") sends the agent / team-lead recipient the SAME way — the
// "→ CONTACT" and "→ LEAD DIRECTLY" readings above are history. The mailbox owner resolved here is
// the tenant + provenance only (lib/lead-pipeline/unknown-sender-identification.ts header).
// An SMS/WhatsApp sender is NOT routed through this
// door: texting the tenant's OWN registered line is an existing, distinct owner ruling (wave
// 49/50 — "texting in IS consent for the thread", the same provenance the inbound-call lane
// uses) that already requires a stronger signal (knowing and dialing this specific business
// number) than an unsolicited email ever carries; see lib/voice/sms-inbound.ts::
// captureTextingContact. Wave 159 Dec 23 (lane ID, owner §5) narrowed that ruling to what it
// says: the THREAD — a direct-inquiry record, never the tcpa_consent flag (marketing).

import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { normalizeInbound } from "@/lib/providers/inbound-router"
import { KernelEvent } from "@/lib/kernel/events"
// The sessionless opt-out door (wave 146): this route verified the provider signature
// in normalizeInbound, so it calls the lib writer — never the "use server" action,
// which now refuses inbound provenance from an unauthenticated caller.
import { processOptOutFromVerifiedInbound } from "@/lib/ai-isa/opt-out-writer"
import { detectOptOutIntent, stopRequestChannels } from "@/lib/ai-isa/opt-out-utils"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
// Wave 159 Dec 23 (lane ID): the sender verdict is resolveSenderIdentity (loaded lazily below); only its TYPE is imported here.
import type { TieredIdentity } from "@/lib/contact-pipeline/contact-capture"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supabase = createServiceClient()

  // ── Step 1: Normalize + verify provider signature ──────────────────────────
  // Twilio: tenant numbers live on SUBACCOUNTS that sign with their own token —
  // the resolver hands the router the owning tenant's token + the master.
  // The number is looked up ONCE per request, and never for an unsigned post. A refused registry read answers 503 (the
  // carrier retries) — never a 401 for a number whose tenant token could not be read.
  let registryRefused = false
  let looked: Promise<Awaited<ReturnType<typeof import("@/lib/voice/sms-inbound").resolveTenantByOwnNumber>>> | null = null
  const lookUp = (svc: unknown, phone: string | null | undefined) =>
    (looked ??= import("@/lib/voice/sms-inbound").then((m) => m.resolveTenantByOwnNumber(svc, phone)).catch((e) => { registryRefused = true; throw e }))
  const result = await normalizeInbound(req, {
    twilioTokenResolver: async (params) => {
      if (!req.headers.get("x-twilio-signature")) return []
      const { twilioTokenCandidates } = await import("@/lib/voice/sms-inbound")
      return twilioTokenCandidates(supabase, params, lookUp)
    },
  })
  if (!result.ok && registryRefused) return NextResponse.json({ error: "The number registry could not be read" }, { status: 503 })

  if (!result.ok) {
    return NextResponse.json(
      { error: result.reason },
      { status: result.status }
    )
  }

  const inbound = result.message
  // The surface a text came in on, carried into every record it leaves (what a STOP blocks is the writer's rule, not this).
  const surface: "sms" | "whatsapp" | "rcs" = inbound.channel === "whatsapp" || inbound.channel === "rcs" ? inbound.channel : "sms"

  // A STOP keyed only by the number: texts and calls (THE ONE STOP RULE, opt-out-utils stopRequestChannels). False = not recorded.
  const numberKeyedStop = async (brokerageId: string): Promise<boolean> => {
    const read = detectOptOutIntent(inbound.text ?? "")
    // An e-mail or mail ask never touches the number; with no address on file a person records it.
    if (read.channel === "email" || read.channel === "direct_mail") {
      const { raiseStopToConfirm } = await import("@/lib/ai-isa/opt-out-writer")
      await raiseStopToConfirm(supabase as never, { brokerageId, subject: `number:${inbound.fromPhone}:address`, words: inbound.text ?? "", why: "not_written" })
      return true
    }
    if (read.ambiguous) {
      const { raiseStopToConfirm } = await import("@/lib/ai-isa/opt-out-writer")
      await raiseStopToConfirm(supabase as never, { brokerageId, subject: `number:${inbound.fromPhone}`, words: inbound.text ?? "", why: "unclear" })
    }
    const channels = stopRequestChannels(inbound.text).filter((c): c is "sms" | "phone" => c === "sms" || c === "phone")
    if (channels.length === 0) return true
    // TOMBSTONE (wave 160 integration): the number-only suppression loop stood here; SURVIVOR lib/ai-isa/opt-out-writer.ts
    // recordNumberStop, which also leaves the action-ledger row this loop did not.
    const { recordNumberStop } = await import("@/lib/ai-isa/opt-out-writer")
    return (await recordNumberStop(supabase as never, { brokerageId, phone: inbound.fromPhone as string, rawMessage: inbound.text ?? "", channels, texted: surface })).success
  }

  // ── Step 1b: Twilio per-number tenancy — the CALLED number IS the tenant ────
  // (no brokerage_id query param needed on per-number webhooks; the same
  // registry the voice lane binds). Also remembers the number's agent so an
  // unknown texter can be captured ASSIGNED, not orphaned.
  let numberCtx: Awaited<ReturnType<typeof import("@/lib/voice/sms-inbound").resolveTenantByOwnNumber>> = null
  const stopCheck = detectOptOutIntent(inbound.text ?? "")
  const isStop = inbound.providerType === "twilio" && !!inbound.fromPhone && stopCheck.isOptOut && stopCheck.confidence === "high"
  if (inbound.providerType === "twilio") {
    try { numberCtx = await lookUp(supabase, inbound.toPhone) }
    catch { return NextResponse.json({ error: "The number registry could not be read" }, { status: 503 }) }
    if (!inbound.brokerageId) {
      if (!numberCtx) {
        // A STOP to a number with several tenants in its history is owed to each of them — never platform-wide.
        if (isStop) {
          const { tenantsForNumber } = await import("@/lib/voice/sms-inbound")
          const tenants = await tenantsForNumber(supabase, inbound.toPhone)
          const { addSuppression } = await import("@/lib/kernel/compliance/check-suppression")
          for (const brokerageId of tenants) {
            if (!(await numberKeyedStop(brokerageId))) return NextResponse.json({ error: "Could not record the opt-out" }, { status: 503 })
          }
          if (tenants.length) return NextResponse.json({ linked: false, opt_out_recorded: true, tenants: tenants.length })
          const { recordPlatformStop } = await import("@/lib/voice/sms-inbound")
          const added = await recordPlatformStop(inbound.toPhone, inbound.fromPhone, inbound.text ?? "", surface)
          if (added?.forPerson) return NextResponse.json({ linked: false, opt_out_recorded: false, needs_person: true })
          if (added && !added.added) return NextResponse.json({ error: added.reason }, { status: 503 })
          if (added) return NextResponse.json({ linked: false, opt_out_recorded: true })
        }
        return NextResponse.json({ error: "This number isn't registered to a tenant" }, { status: 404 })
      }
      inbound.brokerageId = numberCtx.brokerageId
    }
    // One signed delivery to a connected account's number proves its texts reach us (LV-COMMS P1-2).
    if (numberCtx?.connectionId && inbound.brokerageId === numberCtx.brokerageId) {
      const { markConnectionInboundProven } = await import("@/lib/voice/twilio-tenancy")
      const proof = await markConnectionInboundProven(supabase, { connectionId: numberCtx.connectionId, brokerageId: numberCtx.brokerageId, toNumber: inbound.toPhone })
      if (proof.error) console.warn(`[providers/inbound] reply proof not recorded: ${proof.error}`)
    }
  }

  // A STOP from a sender nobody can be matched or saved as is still recorded for the tenant it was texted to.
  const unlinked = async (body: Record<string, unknown>): Promise<NextResponse> => {
    if (isStop && inbound.brokerageId) {
      if (!(await numberKeyedStop(inbound.brokerageId))) return NextResponse.json({ error: "Could not record the opt-out" }, { status: 503 })
      return NextResponse.json({ ...body, opt_out_recorded: true })
    }
    return NextResponse.json(body)
  }

  // ── Step 1b2: SENDER AUTHENTICATION (wave 153, lane 153S — carried finding 146B-SO-06) ──────────────────────────────────
  // This door had NO sender-auth verdict: any From address was believed, so a forged From could be filed as a known
  // contact's reply, stop their sequence or opt them out. The verdict is THE one fold (lib/inbound-mail/message-meta.ts
  // inboundMetaFrom — DMARC / aligned DKIM / aligned SPF) over the provider's own authentication evidence. An explicit
  // FAIL is refused before any match; `unknown` (no evidence either way) proceeds and is said in the response, exactly as
  // app/api/webhooks/inbound-mail/route.ts treats it.
  let senderAuth: "pass" | "fail" | "unknown" | null = null
  if (inbound.channel === "email" && inbound.fromEmail) {
    const { inboundMetaFrom } = await import("@/lib/inbound-mail/message-meta")
    const evidence = senderAuthEvidence(inbound.providerType, inbound.raw)
    senderAuth = inboundMetaFrom(evidence.bag as never, inbound.fromEmail, evidence.explicit).senderAuth
    if (senderAuth === "fail") {
      console.warn(`[providers/inbound] sender authentication FAILED for ${inbound.fromEmail} — refused (not matched, not recorded)`)
      return NextResponse.json({ linked: false, sender_auth: "fail", refused: "the sender's domain authentication failed (DMARC / DKIM / SPF)" })
    }
  }

  // ── Step 1c: TEXT AN ACTION — a STAFF phone texting the tenant's own number is
  // commanding the AI team, not raising a hand as a lead (owner, 2026-09-06:
  // "text some sort of action with 30+ agents on standby"). The door resolves a
  // staff seat by phone inside this tenant, hands the text to the ONE
  // voice-command brain, and texts the answer back. A non-staff phone falls
  // through to the contact path below, unchanged.
  if (inbound.providerType === "twilio" && numberCtx && inbound.fromPhone && (inbound.text ?? "").trim()) {
    try {
      const { runStaffTextCommand } = await import("@/lib/voice/text-command")
      const cmd = await runStaffTextCommand(supabase as any, {
        brokerageId: inbound.brokerageId,
        fromPhone:   inbound.fromPhone,
        toPhone:     inbound.toPhone ?? null,
        text:        inbound.text ?? "",
        messageSid:  inbound.messageId ?? null,
      })
      if (cmd.handled) return NextResponse.json({ linked: false, command: true, intent: cmd.intent ?? null })
    } catch (err) {
      console.error("[providers/inbound] text command door failed (non-fatal, contact path continues):", (err as Error).message)
    }
  }

  // ── Step 2: Normalize identifiers for matching ─────────────────────────────
  const emailNorm = inbound.fromEmail?.toLowerCase().trim() ?? null
  const phoneDigits = inbound.fromPhone?.replace(/\D/g, "") ?? null

  // ── Steps 3–4: WHO SENT THIS — contact first (contacts are primary), then an active open LEAD ───────────────────────────────
  // WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect"; §6). TOMBSTONE — what stood here:
  // two reads with `.or("email.eq.<sender>,phone_digits.in.(…)")` — the e-mail compared CASE-SENSITIVELY (a contact saved as
  // "Pat@Example.com" was a stranger to "pat@example.com" and the sender was minted again), the SECOND phone never asked, the raw
  // sender value spliced into the or-grammar — and a decision by row COUNT (lib/lead-pipeline/fuzzy-matcher.ts inboundSenderMatch,
  // tombstoned there: one row = that record, two = ambiguous). The survivor is THE sender verdict
  // (lib/contact-pipeline/contact-capture.ts resolveSenderIdentity): candidates on the e-mail case-insensitively and on BOTH phone
  // fields (findCaptureCandidates / findOpenLeadsForPerson), decided by bestCaptureMatch with no name. One record holding the
  // number or e-mail is that record; a household number held by two records is AMBIGUOUS and a refused read is UNRESOLVED — the
  // message attaches to nobody, no new person is minted, and the Data Steward's identity review carries the candidate ids (Step 4b).
  let entityType: "contact" | "lead" | null = null
  let entityId: string | null = null
  // Set when the sender's identity could not be settled (ambiguous or unresolved) — nothing is attached and nobody is minted.
  let identityHeld: Extract<TieredIdentity, { kind: "held" }> | null = null

  if (emailNorm || phoneDigits) {
    const { resolveSenderIdentity } = await import("@/lib/contact-pipeline/contact-capture")
    const sender = await resolveSenderIdentity(supabase as never, {
      brokerageId: inbound.brokerageId, email: emailNorm, phone: inbound.fromPhone ?? null, leads: "open_active",
    })
    if (sender.kind === "held") identityHeld = sender
    else if (sender.kind === "match" && (sender.type === "contact" || sender.type === "lead")) {
      entityType = sender.type
      entityId = sender.id
    }
  }

  if (entityType === "lead" && entityId) {
    // A REFERRED lead texting or emailing the agent directly is the moment a general referral becomes a contact (owner §5 step 4,
    // 2026-12-22: the inquiry and its scope recorded — never blanket marketing consent, never "no permission"). The same hook
    // lib/communications/inbound-record.ts runs for the other doors; this router never reached it (Vercel review on bf3da4526).
    // The SENDER is judged by THE identity verdict inside the promotion (a shared sender number is not proof of one person),
    // and the number's owner is a users.id — `agentUserIdHint`, never the agents.id slot (CLAUDE.md §3). Any other lead, or a
    // promotion that refuses, stays the lead exactly as before.
    try {
      const { promoteReferralLeadOnDirectContact } = await import("@/lib/referrals/referral-record")
      const promoted = await promoteReferralLeadOnDirectContact(supabase, {
        brokerageId: inbound.brokerageId, leadId: entityId, agentUserIdHint: numberCtx?.agentUserId ?? null,
        sender: { email: emailNorm, phone: inbound.fromPhone ?? null },
        channel: inbound.channel === "email" ? "email" : inbound.channel === "sms" || inbound.channel === "rcs" ? "sms" : null,
        providerRef: inbound.messageId ?? null,
      })
      for (const w of promoted.warnings) console.warn("[InboundRouter] referral promotion:", w)
      if (promoted.contactId) { entityType = "contact"; entityId = promoted.contactId }
    } catch (err) {
      console.error("[InboundRouter] referral promotion failed (recorded on the lead):", err)
    }
  }

  // ── Step 4b: Identity HELD (ambiguous or unresolved, Steps 3–4). Step 5 below would mint a texting contact or an unknown-sender
  // lead — a duplicate of a person the tenant already holds. Instead: attach nothing, mint nobody, and hand the Data Steward the
  // candidate ids (ids only) so the Arbiter clarifies before any reply. A refused read with no candidate publishes no review.
  if (identityHeld) {
    // The review rides the FIRST candidate (ids only); a refused read has no candidate and publishes none.
    const heldFirst = identityHeld.candidates[0] as { type: "contact" | "lead"; id: string } | undefined
    if (heldFirst) {
      try {
        const { recordIdentityReview } = await import("@/lib/contact-pipeline/contact-capture")
        const review = await recordIdentityReview(supabase as never, {
          brokerageId: inbound.brokerageId, entity: heldFirst, verdict: identityHeld.verdict,
          reasons: [identityHeld.reason, ...identityHeld.reasons], candidates: identityHeld.candidates as Array<{ type: "contact" | "lead"; id: string }>, source: `inbound_${inbound.channel ?? "message"}`,
        })
        for (const w of review.warnings) console.warn("[InboundRouter] identity review:", w)
      } catch (err) {
        console.error("[InboundRouter] identity review threw (nothing was attached or minted):", err)
      }
    } else {
      console.error(`[InboundRouter] sender identity unresolved — nothing attached, nobody minted: ${identityHeld.reason}`)
    }
    return unlinked({ linked: false, identity: identityHeld.verdict })
  }

  // ── Step 5: No match. An email no-ops, but an UNKNOWN NUMBER texting the
  // tenant's own line is a hand-raise — capture a contact assigned to the
  // number's agent with the DIRECT INQUIRY recorded (wave 159 Dec 23, owner §5:
  // the reply in this thread, never blanket marketing consent — the same rule
  // as the inbound-call lane; lib/voice/sms-inbound.ts captureTextingContact). ─
  if (!entityType || !entityId) {
    if (inbound.providerType === "twilio" && numberCtx && inbound.fromPhone && (inbound.text ?? "").trim()) {
      const { captureTextingContact } = await import("@/lib/voice/sms-inbound")
      const captured = await captureTextingContact(
        numberCtx, inbound.fromPhone,
        surface,
        { providerRef: inbound.messageId ?? null },
      )
      if (captured) {
        entityType = "contact"
        entityId = captured
      }
    }

    // ── Step 5s: A STAFF MEMBER WRITING IN IS ASKING FOR HELP (wave 147, lane 147Z — lane 147H Outside-lane 1; owner ruling 15:
    //    support tickets are a closed loop from EVERY channel). An email from a USER of this tenant (a users row in the VERIFIED
    //    brokerage — never a contact, matched at Steps 3/4 first) is not a stranger for the unknown-sender raw pipeline below:
    //    it becomes a support ticket through THE one inbound intake (lib/support/ticket-triage.ts openInboundSupportTicket —
    //    member-of-tenant proved again there, a contact refused by name, idempotent on the provider's message id, ledgered
    //    support.ticket.open_inbound, then the same in-request AI triage the session door runs). A staff TEXT is the text-command
    //    door's (Step 1c), unchanged. A refused intake falls through to the existing path — never dropped silently.
    if ((!entityType || !entityId) && inbound.providerType !== "twilio" && emailNorm && inbound.messageId) {
      try {
        const { data: staff, error: staffErr } = await supabase
          .from("users").select("id, user_type").eq("brokerage_id", inbound.brokerageId).eq("email", emailNorm).neq("user_type", "contact").limit(1).maybeSingle()
        if (staffErr) console.error(`[InboundRouter] staff-sender lookup refused (the unknown-sender path continues): ${staffErr.message}`)
        else if (staff) {
          const { openInboundSupportTicket } = await import("@/lib/support/ticket-triage")
          const ticket = await openInboundSupportTicket(supabase as never, {
            brokerageId: inbound.brokerageId, senderUserId: (staff as { id: string }).id, channel: "email",
            provider: inbound.providerType, providerRef: inbound.messageId, subject: inbound.subject ?? null,
            body: inbound.text ?? inbound.subject ?? "", addressedToPlatform: false,
          })
          if (ticket.ok) return NextResponse.json({ linked: false, support_ticket: ticket.ticketId, created: ticket.created })
          console.error(`[InboundRouter] staff support intake refused (the unknown-sender path continues): ${ticket.error ?? "unknown"}`)
        }
      } catch (err) {
        console.error("[InboundRouter] staff support intake threw (the unknown-sender path continues):", err)
      }
    }

    // ── Step 5d: UNKNOWN EMAIL SENDER — identify before adding a lead/contact (wave 74) ────
    // Only the email path reaches here un-captured; Twilio's own hand-raise branch above
    // already handles the SMS/WhatsApp case (and is deliberately NOT routed through this
    // door — see the header ruling). A sender already matched at Steps 3/4 never reaches
    // this block at all, so a portal-forwarded lead (already a lead/contact by the time it
    // replies) or an existing contact never re-enters here either.
    // LANE FX-C — A KNOWN SPHERE PARTNER IS NOT AN UNKNOWN SENDER (lib/communications/inbound-record.ts
    // proposeSpherePartnerIntentOnInbound): proposed to the agent who keeps them, never landed as unknown; anything less proceeds.
    if ((!entityType || !entityId) && inbound.providerType !== "twilio" && inbound.fromEmail && inbound.brokerageId) {
      const { proposeSpherePartnerIntentOnInbound } = await import("@/lib/communications/inbound-record")
      const partnerProposal = await proposeSpherePartnerIntentOnInbound(supabase, {
        brokerageId: inbound.brokerageId, sender: { email: inbound.fromEmail }, channel: "email",
        providerRef: inbound.messageId ?? null, subject: inbound.subject ?? null, body: inbound.text ?? inbound.subject ?? "",
      })
      for (const w of partnerProposal.warnings) console.warn(`[InboundRouter] sphere partner check: ${w}`)
      if (partnerProposal.proposed) return NextResponse.json({ linked: false, sphere_partner: partnerProposal.partnerId, proposed_to_keeper: true })
    }
    if ((!entityType || !entityId) && inbound.providerType !== "twilio" && inbound.fromEmail) {
      try {
        const { identifyAndRouteUnknownSender, resolveInboundMailboxOwner } =
          await import("@/lib/lead-pipeline/unknown-sender-identification")
        // This webhook URL is still configured ONE PER BROKERAGE (see header), but
        // lane 75D closed the per-agent-recipient blind spot: when the provider's raw
        // "To"/envelope-recipient (inbound.toEmail) matches a per-agent/team mailbox
        // binding (platform_credentials.account_id — the SAME lookup the OTHER inbound
        // door already runs), this now resolves to THAT agent/team lead instead of
        // always the brokerage-wide mailbox. No match (or a different provider's
        // recipient the tenant never bound) still falls back to 'brokerage', honestly.
        const emailPlatform = inbound.providerType === "sendgrid" || inbound.providerType === "postmark" || inbound.providerType === "mailgun"
          ? inbound.providerType
          : null
        const mailboxOwner = await resolveInboundMailboxOwner(supabase, {
          doorKind: "shared_brokerage_webhook",
          brokerageId: inbound.brokerageId,
          toEmail: inbound.toEmail,
          emailPlatform,
        })
        const identified = await identifyAndRouteUnknownSender({
          mailboxOwner,
          fromEmail:   inbound.fromEmail,
          subject:     inbound.subject,
          body:        inbound.text ?? inbound.subject ?? "",
          messageId:   inbound.messageId,
          raw:         inbound.raw,
        })
        if (identified.outcome === "lead_created" && identified.leadId) {
          entityType = "lead"
          entityId = identified.leadId
        }
        // TOMBSTONE (wave 86, lane 86A — owner: "yes all mailboxes should be configured the same."):
        // the `contact_created` branch (an agent/team-lead recipient minted a CONTACT directly) is
        // DELETED. Every mailbox now lands RAW → dedup → enrich → dedup → THE gate
        // (lib/lead-pipeline/unknown-sender-identification.ts::landUnknownSenderRaw), so the only
        // identified outcome is a lead, handled above.
        // "raw_held" (lane 85B, owner wave 85: "an unknown sender needs to go through enrichment
        // before lead gate") — the sender landed RAW and has not passed THE lead gate yet (no name
        // found); the raw row carries the conversation and the lead-scraping cron's stranded sweep
        // keeps working it, so there is no lead for Step 8b to hand the email to yet.
        // "dropped" (spam/vendor/automated) and "held" (classifier unavailable, fail-closed)
        // all fall through unchanged — entityType stays null and the route responds
        // { linked: false } below, exactly as an unmatched sender always has. The module
        // itself is what counts the drop (lifecycle_events) — never a silent no-op.
      } catch (err) {
        console.error("[InboundRouter] unknown-sender identification failed (non-blocking):", err)
      }
    }

    if (!entityType || !entityId) return unlinked({ linked: false })
  }

  // ── Step 5b: Land the text in the UNIFIED INBOX (the messages row the
  // universal inbox reads — previously inbound texts were invisible there).
  // Idempotent by MessageSid; the owning agent gets a high-priority heads-up. ──
  // WAVE 147 (lane 147G, owner ruling 12 / contract C13): the text now rides the WHOLE C1 chain inside recordInboundMessage —
  // record → completion (C14) → opt-out → sequence stop → kernel event → intent → the arbiter's responder (an authorized reply
  // through dispatchSms within the tenant's explicit autonomy grant, or a person with the reply-coach draft) → the decision as
  // evidence. The old proactive draft call is gone (tombstone in lib/voice/sms-inbound.ts): the responder drafts when a reply
  // is the right answer, so a text no longer gets two drafts.
  let smsChainOptOut = false
  if (inbound.providerType === "twilio" && entityType === "contact" && (inbound.text ?? "").trim()) {
    const { recordInboundMessage } = await import("@/lib/voice/sms-inbound")
    try {
      const rec = await recordInboundMessage(supabase, {
        brokerageId: inbound.brokerageId,
        contactId: entityId,
        agentUserId: numberCtx?.agentUserId ?? null,
        channel: surface,
        body: inbound.text ?? "",
        messageSid: inbound.messageId,
        fromPhone: inbound.fromPhone,
        toPhone: inbound.toPhone,
      })
      // The chain already honoured a high-confidence STOP for this contact (the verified-inbound writer) — Step 7b must not
      // write the same suppression twice. A duplicate (retry) evaluated nothing, so 7b's own check stays the backstop there.
      smsChainOptOut = !!rec.chain?.optOut?.detected && rec.chain.optOut.applied
      for (const b of rec.chain?.blindSpots ?? []) console.warn(`[InboundRouter] SMS chain blind spot: ${b}`)
    } catch (err) {
      console.error("[InboundRouter] inbox record failed (non-blocking):", err)
    }

    // ── WRITTEN CRITERIA → LIVING ALERT (SMS ear) ───────────────────────────
    // The same listener the voice sweep runs on call transcripts, on the
    // contact's TEXTED words: a body stating concrete search criteria (high
    // confidence, ≥2 concrete signals) proposes ONE inactive property alert
    // (source 'text_conversation') on the approval rail. Reads ONLY the
    // contact's inbound body — never AI drafts. Deduped per MessageSid
    // ([msg:<id>] in alert_name); best-effort — never breaks ingress.
    try {
      const { proposeWrittenCriteriaAlert } = await import("@/lib/buyer-search/written-criteria-alert")
      await proposeWrittenCriteriaAlert(supabase, {
        brokerageId: inbound.brokerageId,
        contactId: entityId,
        agentUserId: numberCtx?.agentUserId ?? null,
        messageRef: inbound.messageId,
        body: inbound.text ?? "",
        // Wave 147 (147Z — lane 147C Outside-lane 5): the channel said, never inferred from the message ref.
        channel: "sms",
      })
    } catch (err) {
      console.error("[InboundRouter] written-criteria listener failed (non-blocking):", err)
    }
  }

  // ── Step 5b-email (wave 146, lane 146B — owner ruling 3): a CONTACT's EMAIL reply lands in the ONE history ──
  // Step 5b lands a contact's TEXT; a contact's email through this shared door reached no thread and no inbox (Step 8b
  // handles only a LEAD's email). Contract C1 (lib/communications/inbound-record.ts): messages on the contact's ONE thread,
  // keyed on the provider's message id (a redelivery is a duplicate), then the sequence stop → intent → the arbiter's
  // responder. A high-confidence opt-out is Step 7b's below (the same survivor), so it is not handed to the chain twice.
  if (inbound.providerType !== "twilio" && entityType === "contact" && entityId && inbound.fromEmail && (inbound.text ?? inbound.subject ?? "").trim()) {
    const optOutFirst = detectOptOutIntent(inbound.text ?? inbound.subject ?? "")
    if (!(optOutFirst.isOptOut && optOutFirst.confidence === "high")) {
      try {
        const { processInboundCommunication } = await import("@/lib/communications/inbound-record")
        const r = await processInboundCommunication({
          brokerageId: inbound.brokerageId,
          channel: "email",
          provider: inbound.providerType,
          providerRef: inbound.messageId ?? null,
          party: { kind: "contact", id: entityId },
          subject: inbound.subject ?? null,
          body: (inbound.text ?? inbound.subject ?? "").trim(),
          surface: inbound.providerType,
          threadRef: { from_email: inbound.fromEmail, to_email: inbound.toEmail ?? null },
        })
        if (!r.record.recorded && !r.record.duplicate) console.error(`[InboundRouter] contact email NOT recorded: ${r.record.error ?? "unknown"}`)
      } catch (err) {
        console.error("[InboundRouter] contact email record failed (non-blocking):", err)
      }
    }
  }

  // ── Step 5c: CREDIT THE SEQUENCE STEP THAT EARNED THIS REPLY ───────────────
  // `sequence_step_executions.replied_at` is the numerator of every per-channel
  // reply rate this OS computes — lib/campaign-sequences/channel-order-runner.ts
  // turns it into the "lead with SMS, it earns 2× the replies here" advisory,
  // lib/intelligence/predictor-outcome-resolver.ts resolves predictions against
  // it, and the decision-receipts trail renders it. Nothing wrote it, so every
  // channel scored a flat 0% and the advisory could only ever rank a field that
  // was tied at zero. This ingress is the only place in the tree that knows a
  // contact answered.
  //
  // WhatsApp is deliberately not mapped: `campaign_sequence_steps.channel` has
  // no whatsapp member, so crediting a WhatsApp reply to an SMS step would
  // attribute a reply to a touch that never happened.
  if (entityType === "contact" && entityId) {
    const replyChannel =
      inbound.channel === "sms" ? "sms" : inbound.channel === "email" ? "email" : null
    if (replyChannel) {
      try {
        const { recordSequenceReply } = await import("@/lib/outcomes/provider-event-fanout")
        const credited = await recordSequenceReply(supabase, {
          brokerageId: inbound.brokerageId,
          contactId: entityId,
          channel: replyChannel,
        })
        // A refused write must not read as "this channel earns no replies" —
        // that conflation is what kept the advisory blind in the first place.
        if (credited.refusal) {
          console.error("[InboundRouter] sequence reply credit refused:", credited.refusal)
        }
      } catch (err) {
        console.error("[InboundRouter] sequence reply credit failed (non-blocking):", err)
      }
    }
  }

  // ── Step 6: lifecycle_events — MOVED to step 8 (wave 102C): the row and the fan-out are ONE emit
  //    there, so the reactor still runs AFTER the behavioural event (6b) and the opt-out review (7),
  //    exactly as the separate fan-out did. Nothing between here and step 8 returns early.

  // ── Step 6b: Behavioural event log — sms_reply ─────────────────────────────
  // The contact texting back is a scored responsiveness signal (sms_reply,
  // 10 pts in lib/lead-scoring/behavioral-events), read by the canonical
  // scorer's behavioural 30% from lead_behavioral_data. This ingress is the
  // only place that knows the reply happened, and it can never hold the agent
  // session the old tracker action demanded. Identity/tenant are the ones THIS
  // route already resolved server-side: the signature-verified provider event's
  // sender matched within inbound.brokerageId (Steps 1–5) — never the body.
  // entityId is a contact id or a scraped-lead id; both are the id class the
  // scorer queries lead_behavioral_data.lead_id with. Best-effort: the recorder
  // logs a refused write as not-recorded and never breaks ingress.
  if (inbound.providerType === "twilio" && (inbound.text ?? "").trim()) {
    const { recordBehavioralEvent } = await import("@/lib/lead-scoring/record-behavioral-event")
    await recordBehavioralEvent({
      brokerageId: inbound.brokerageId,
      contactId: entityId,
      eventType: "sms_reply",
      eventData: {
        channel: surface,
        provider_message_id: inbound.messageId ?? null,
        entity_type: entityType,
      },
    })
  }

  // ── Step 7: Update last activity timestamps ─────────────────────────────────
  const now = new Date().toISOString()

  if (entityType === "contact") {
    await sentinelWrite(
      supabase,
      supabase
        .from("contacts")
        .update({ last_contacted_at: now })
        .eq("id", entityId),
      {
        table: "contacts",
        flow: "inbound_message_recency_stamp",
        brokerageId: inbound.brokerageId,
        reason:
          "recency stamp on an inbound message that is already persisted by the spine; the OPT-OUT detection for this same message runs at step 7b below and is a separate, error-checked write",
      },
    )
  } else {
    await sentinelWrite(supabase, supabase
      .from("leads")
      .update({ last_activity_at: now })
      .eq("id", entityId), { table: "leads", flow: "inbound_last_activity", reason: "last-activity stamp; the inbound message itself is recorded above" })
  }

  // ── Step 7b: Opt-out detection ─────────────────────────────────────────────
  // Check inbound message text for STOP / unsubscribe signals before kernel handoff.
  // High-confidence matches suppress the channel immediately and automatically.
  // Medium-confidence creates a high-priority agent review suggestion.
  const messageText = inbound.text ?? inbound.subject ?? ""
  // Wave 160 F1: the writer's result is READ — a refused high-confidence STOP is raised to a person, never honoured.
  let optOutRefusal: string | null = null
  if (messageText) {
    const optOutCheck = detectOptOutIntent(messageText)

    if (optOutCheck.isOptOut && optOutCheck.confidence === "high" && !smsChainOptOut) {
      const written = await processOptOutFromVerifiedInbound({
        entityType,
        entityId,
        channel: optOutCheck.channel,
        needsConfirmation: optOutCheck.ambiguous,
        // DEFECT FIX (wave 147, 147G): the provider type of a text is "twilio", never "sms" — every SMS STOP through this
        // door was recorded with inbound_EMAIL provenance. A Twilio message (SMS or WhatsApp) is inbound_sms.
        source: inbound.providerType === "twilio" ? "inbound_sms" : "inbound_email",
        // The writer's provenance words are its own (a text door is "inbound_sms"); the surface travels with the words.
        rawMessage: inbound.providerType === "twilio" && surface !== "sms" ? `[${surface}] ${messageText}` : messageText,
        messageRef: inbound.messageId ?? null,
        brokerageId: inbound.brokerageId,
      }).catch((err) => ({ success: false as const, error: err instanceof Error ? err.message : String(err) }))
      if (!written.success) {
        optOutRefusal = written.error ?? "refused"
      }
    }
    if (optOutRefusal || (optOutCheck.isOptOut && optOutCheck.confidence === "medium")) {
      // A MEDIUM-confidence opt-out needs a human to confirm + suppress — failing to action it means
      // we keep messaging someone who may have opted out (TCPA exposure). Previously this row carried
      // NO brokerage_id / agent_id / user_id (the "no brokerage_id column" comment was wrong — it
      // exists), so it was orphaned: invisible to every scoped view and reaching no one. Scope it to
      // the brokerage, route it to the owning agent, and alert compliance/admins.
      let ownerAgentId: string | null = null
      if (entityType === "contact" && entityId) {
        const { data: c } = await supabase.from("contacts").select("agent_id").eq("id", entityId).maybeSingle()
        ownerAgentId = (c as { agent_id?: string | null } | null)?.agent_id ?? null
      } else if (entityType === "lead" && entityId) {
        const { data: l } = await supabase.from("leads").select("agent_id").eq("id", entityId).maybeSingle()
        ownerAgentId = (l as { agent_id?: string | null } | null)?.agent_id ?? null
      }

      await sentinelWrite(supabase, supabase
        .from("smart_assistant_suggestions")
        .insert({
          brokerage_id: inbound.brokerageId,
          agent_id: ownerAgentId,
          title: "Possible opt-out request received",
          description: `Message: "${messageText.slice(0, 200)}" — Review and suppress channel if needed.`,
          priority: "high",
          context_type: "compliance",
          source_system: "inbound_router",
          status: "pending",
          action_type: "review_opt_out",
          action_payload_json: JSON.stringify({
            channel: optOutCheck.channel,
        needsConfirmation: optOutCheck.ambiguous,
            confidence: optOutCheck.confidence,
            entityType,
            entityId,
            brokerageId: inbound.brokerageId,
          }),
        }), { table: "smart_assistant_suggestions", flow: "smart_assistant_suggestions_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

      // Alert the humans who own consent — compliance officers + admins. Best-effort.
      try {
        const { data: reviewers } = await supabase
          .from("users")
          .select("id")
          .eq("brokerage_id", inbound.brokerageId)
          .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES, "compliance_officer"])
        // TOMBSTONE (wave 160): the refused write's own exception and bell stood here and above; SURVIVOR
        // lib/ai-isa/opt-out-writer.ts raiseSpokenOptOutNotRecorded — one raise for a call and a message.
        if (optOutRefusal) {
          const { raiseSpokenOptOutNotRecorded } = await import("@/lib/ai-isa/opt-out-writer")
          await raiseSpokenOptOutNotRecorded(supabase as never, { brokerageId: inbound.brokerageId, entityType: entityType === "lead" ? "lead" : "contact", entityId: entityId as string, callId: null, error: optOutRefusal,
            message: { words: messageText, channel: optOutCheck.channel ?? surface, reviewerIds: (reviewers ?? []).map((r) => r.id as string) } })
        } else for (const r of reviewers ?? []) {
          await sentinelWrite(supabase, supabase.from("notifications").insert({
            user_id: r.id,
            brokerage_id: inbound.brokerageId,
            type: "opt_out_review_required",
            title: "Possible opt-out needs review",
            body: `A ${optOutCheck.channel} message may be an opt-out: "${messageText.slice(0, 160)}". Confirm and suppress if needed.`,
            entity_type: entityType ?? "contact",
            entity_id: entityId ?? null,
            priority: "high",
            channel: "in_app",
          }), { table: "notifications", flow: "route_notify", brokerageId: inbound.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
        }
      } catch (e) {
        console.error("[InboundRouter] failed to alert compliance of possible opt-out:", e)
      }
    }
  }

  // ── Step 8: lifecycle_events row + kernel handoff — ONE emit (wave 102C) ────────────────────
  // The row (metadata below; jsonb column, plain object) and the fan-out were a pair kept apart only
  // for ORDER; emitting here keeps that order. The reactor's ISA_REPLY_RECEIVED reader publishes a
  // data_steward signal with no payload, so the row's metadata reaching it changes nothing. Non-fatal:
  // a refused row is sentinelled, a failed fan-out is logged by emitKernelEvent itself.
  try {
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: inbound.brokerageId,
      entityType: entityType,
      entityId: entityId,
      event: KernelEvent.ISA_REPLY_RECEIVED,
      metadata: {
        provider: inbound.providerType,
        messageId: inbound.messageId,
        fromEmail: inbound.fromEmail,
        fromPhone: inbound.fromPhone,
        subject: inbound.subject,
        text: (inbound.text ?? "").slice(0, 500),
      },
      agentUserId: null,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
  } catch (err) {
    console.error("[InboundRouter] ISA_REPLY_RECEIVED emit failed:", err)
  }

  // ── Step 8b: AI ISA inbound-intent classification + conversion (LEAD replies) ────
  // The autonomy capstone: a lead's reply is read, its intent classified, and self-routed to the
  // right conversion milestone (positive_reply / criteria_request / preapproval / showing) via the
  // canonical handoff — negative replies HALT, ambiguous keep nurturing. The route already verified
  // the provider signature, so we forward CRON_SECRET as the trusted-internal token the handler
  // documents (handle-inbound-email.ts: "webhook ingress should forward CRON_SECRET in internalSecret").
  // Best-effort + idempotent — never breaks ingress. (Contacts route through their own portal/qual loop.)
  if (entityType === "lead" && entityId && inbound.fromEmail) {
    try {
      const { processInboundEmail } = await import("@/app/actions/ai-isa/handle-inbound-email")
      await processInboundEmail({
        leadId: entityId,
        fromEmail: inbound.fromEmail,
        subject: inbound.subject ?? "",
        body: inbound.text ?? inbound.subject ?? "",
        internalSecret: process.env.CRON_SECRET,
      })
    } catch (err) {
      console.error("[InboundRouter] inbound-intent classification failed:", err)
    }
  }

  // ── Step 8c: THE SAME DOOR, FOR EVERY LEAD INBOUND — including the ones 8b
  // could never see. ───────────────────────────────────────────────────────────
  //
  // Step 8b is guarded on `inbound.fromEmail`, which an SMS never carries. So a
  // LEAD who TEXTED in was matched at Step 4, logged at Step 6, scanned for
  // opt-out at Step 7b — and then dropped. Their words never reached the intent
  // classifier and they could not convert, ever. The owner's ruling names texts
  // explicitly alongside calls, email and direct mail.
  //
  // This runs for BOTH branches, and does different work in each:
  //   • SMS/WhatsApp (no fromEmail) — records the message and runs the FULL
  //     evaluation: opt-out, then intent, then automatic conversion on a clear
  //     positive through the canonical lane.
  //   • Email (8b already classified) — `intentAlreadyRouted: true`, so it records
  //     the message and BINDS the opt-out without a second model call. That
  //     binding is the part 8b does not do: Step 7b's processOptOut writes flags
  //     on the row but no `contact_suppression_list` row, and for a LEAD the
  //     address-keyed suppression list is the only arm of `checkSuppression` that
  //     can fire (the flag arm is contact-keyed).
  //
  // Idempotent by construction: the door records to `lead_conversation_history`
  // first, where m488's partial unique index on (lead_id, provider_ref) refuses a
  // retried webhook before any evaluation runs.
  //
  // Best-effort — a classification failure must never break ingress.
  if (entityType === "lead" && entityId && (inbound.text ?? "").trim()) {
    try {
      const { ingestInboundLeadSignalAction } = await import("@/app/actions/lead-signal-ingest")
      await ingestInboundLeadSignalAction({
        brokerageId: inbound.brokerageId,
        leadId: entityId,
        channel: inbound.fromEmail ? "email" : "sms",
        body: inbound.text ?? "",
        providerRef: inbound.messageId ?? null,
        context: {
          provider: inbound.providerType,
          from_email: inbound.fromEmail ?? null,
          from_phone: inbound.fromPhone ?? null,
          subject: inbound.subject ?? null,
        },
        intentAlreadyRouted: !!inbound.fromEmail,
        internalSecret: process.env.CRON_SECRET,
      })
    } catch (err) {
      console.error("[InboundRouter] lead inbound-intent door failed:", err)
    }
  }

  // ── Step 9: Return success ──────────────────────────────────────────────────
  return NextResponse.json({ linked: true, entityType, entityId, ...(senderAuth ? { sender_auth: senderAuth } : {}), ...(optOutRefusal ? { opt_out_recorded: false } : {}) })
}

/** The provider's own authentication evidence for an inbound email, in the shapes each one posts: SendGrid Inbound Parse
 *  (`headers` raw block + `dkim` / `SPF` verdict words), Postmark (`Headers` [{Name, Value}]), Mailgun (`message-headers`
 *  [[k, v]] or event-data.message.headers). Module-private (a route file exports only its handlers). */
function senderAuthEvidence(providerType: string, raw: unknown): { bag: unknown; explicit: { dkim?: string | null; spf?: string | null } } {
  const str = (v: unknown) => (typeof v === "string" ? v : null)
  if (providerType === "sendgrid") {
    const ev = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | undefined
    return { bag: str(ev?.["headers"]) ?? {}, explicit: { dkim: str(ev?.["dkim"]), spf: str(ev?.["SPF"]) ?? str(ev?.["spf"]) } }
  }
  const body = (raw ?? {}) as Record<string, unknown>
  if (providerType === "postmark") return { bag: Array.isArray(body["Headers"]) ? body["Headers"] : {}, explicit: {} }
  if (providerType === "mailgun") {
    const ev = ((body["event-data"] as Record<string, unknown>) ?? body)
    const msg = ev["message"] as Record<string, unknown> | undefined
    return { bag: body["message-headers"] ?? msg?.["headers"] ?? {}, explicit: {} }
  }
  return { bag: {}, explicit: {} }
}
