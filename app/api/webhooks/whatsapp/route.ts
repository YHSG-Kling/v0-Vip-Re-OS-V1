import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { processInboundCommunication } from "@/lib/communications/inbound-record"
import { metaSubscriptionHandshake, verifyMetaSignature } from "@/lib/meta/verify-signature"

/**
 * WhatsApp Business webhook — Meta's Cloud API.
 *
 * Verification: a WhatsApp Cloud API webhook IS a Graph API webhook — the
 * same hub.challenge / hub.verify_token handshake on GET and the same
 * X-Hub-Signature-256 (HMAC-SHA256 of the raw body, keyed by the App Secret)
 * on POST as Messenger/Instagram. Only the payload shape differs
 * (entry[].changes[].value.messages instead of entry[].messaging).
 *
 * Both halves run through the ONE Meta verifier, lib/meta/verify-signature.ts.
 * Until 2026-09-03 the POST here was unverified: any caller could file a
 * message into a tenant's CRM (and create a WhatsApp "lead" contact) by
 * posting a payload shaped like Meta's. Now: 503 when the App Secret is unset,
 * 401 on a bad signature, nothing touched on either (fail closed, §4).
 *
 * Env: META_WEBHOOK_VERIFY_TOKEN is the ONE handshake token (§6 — the survivor
 * of three spellings; WHATSAPP_VERIFY_TOKEN and META_VERIFY_TOKEN are accepted
 * as documented fallbacks by the verifier, so an existing console config keeps
 * verifying). META_APP_SECRET (fallback FACEBOOK_APP_SECRET) signs payloads.
 */

// --- GET: Hub challenge verification ---
export async function GET(req: NextRequest) {
  return metaSubscriptionHandshake(req)
}

// --- POST: WhatsApp message events ---
export async function POST(req: NextRequest) {
  // Raw body FIRST — the signature is over the exact bytes Meta sent.
  const rawBody = await req.text()
  const verdict = verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"))
  if (!verdict.ok) return NextResponse.json({ error: verdict.reason }, { status: verdict.status })

  let payload: any
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  // Meta sends object: 'whatsapp_business_account'
  if (payload?.object !== "whatsapp_business_account") {
    return NextResponse.json({ status: "ok" }, { status: 200 })
  }

  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value
      if (!value) continue

      // Status updates (delivered/read receipts) — skip
      if (value?.statuses) continue

      // The receiving business number — the key that maps this event to the
      // brokerage that connected the WhatsApp Business account.
      const businessNumberId: string | undefined =
        value?.metadata?.phone_number_id ?? value?.metadata?.display_phone_number

      const messages: any[] = value?.messages ?? []
      for (const msg of messages) {
        const senderWaId: string | undefined = msg?.from
        // Text messages — most common; ignore media/audio/etc. for V1
        const messageText: string | undefined =
          msg?.text?.body ??
          msg?.button?.text ??
          msg?.interactive?.button_reply?.title ??
          msg?.interactive?.list_reply?.title

        const timestamp: number | undefined = msg?.timestamp
          ? parseInt(msg.timestamp, 10) * 1000
          : undefined

        if (!senderWaId || !messageText) continue

        await handleInboundWhatsapp({
          senderWaId,
          businessNumberId,
          messageText,
          // The wamid — WhatsApp's own message id, the idempotency key of the inbound record (contract C1).
          messageRef: typeof msg?.id === "string" ? msg.id : null,
          timestamp: timestamp ? new Date(timestamp) : new Date(),
        })
      }
    }
  }

  return NextResponse.json({ status: "ok" }, { status: 200 })
}

// ---------------------------------------------------------------------------

async function handleInboundWhatsapp(params: {
  senderWaId: string  // E.164 phone digits without + (e.g. "14155551234")
  /** value.metadata.phone_number_id — the receiving business number. */
  businessNumberId?: string
  messageText: string
  messageRef: string | null
  timestamp: Date
}) {
  const svc = createServiceClient()

  // tenant anchor (scope burn-down): resolve which brokerage connected the
  // receiving WhatsApp Business number so identity matches + the insert are
  // tenant-stamped.
  let brokerageId: string | null = null
  if (params.businessNumberId) {
    const { data: acct } = await svc
      .from("social_media_accounts")
      .select("brokerage_id")
      .eq("platform", "whatsapp")
      .eq("account_id", params.businessNumberId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle()
    brokerageId = (acct as { brokerage_id: string | null } | null)?.brokerage_id ?? null
  }

  // WAVE 153 (lane 153S — carried finding 146B-SO-07): an UNMAPPED business number RETURNS HERE. It used to fall through to a
  // contact match whose tenant predicate was CONDITIONAL (no tenant boundary at all on the service client) and then to a
  // brokerage_id-NULL contact insert that the inbound record refuses anyway — a person's number filed nowhere and everywhere.
  // Tenant comes from the receiving account (CLAUDE.md §4); with none, nothing is matched, created or recorded.
  if (!brokerageId) {
    console.warn(`[whatsapp] inbound on an unmapped business number (${params.businessNumberId ?? "none"}) — not matched, not staged, not recorded`)
    return
  }
  const tenantId: string = brokerageId

  // WhatsApp ID is the recipient's phone number — we can match against
  // contacts.phone (digits-only comparison) OR metadata.whatsapp_id
  const phoneDigits = params.senderWaId.replace(/\D/g, "")

  let contactId: string | null = null

  // Try metadata match first — scoped to the resolved brokerage when the
  // business number could be mapped; the WhatsApp ID is a unique-ish identity
  // (E.164 phone) so the unresolved path stays a limit(1) match.
  // AMBIGUITY IS NOT A MATCH (tenant fail-closed, CLAUDE.md §4). The tenant
  // predicate below is CONDITIONAL — applied only when the receiving account could
  // be mapped to a brokerage — so on the unresolved path the query ran with NO
  // tenant boundary at all, on the SERVICE client, and `.limit(1)` handed back
  // whichever brokerage's row happened to sort first. The same person can be a
  // contact at two brokerages (app/api/webhooks/inbound-mail/route.ts documents
  // exactly that), and this identity feeds a message INSERT — so the wrong first
  // row files a client's inbound message into another tenant's CRM. limit(2) +
  // "one distinct tenant or nothing" is the rule already in force in
  // app/api/webhooks/sendgrid-events/route.ts; unresolved falls through to the
  // staging insert with a null tenant, this handler's documented behaviour for an
  // unmappable account.
  // WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect"; §6 "a shared sender number is not
  // proof of one person"). TOMBSTONE — what stood here took the FIRST of two rows (`limit(2)` then `[0]` — the "one distinct
  // tenant" test is always true once the read is tenant-pinned) on the whatsapp_id and then on a last-ten-digits `ilike` of
  // contacts.phone, with both errors unread: a household number held by two people filed one person's message on the other, and
  // a refused read minted a duplicate "WhatsApp Lead". The survivor: a whatsapp_id already stamped on exactly ONE contact is that
  // contact (the stamp is this sender's own id); otherwise THE sender verdict (lib/contact-pipeline/contact-capture.ts
  // resolveSenderIdentity — both phone fields, both North American forms, bestCaptureMatch). Two holders → AMBIGUOUS, a refused
  // read → UNRESOLVED: nothing attached, nobody minted, the Data Steward's identity review carries the candidate ids.
  const { data: byMetaRows, error: byMetaErr } = await svc
    .from("contacts")
    .select("id, brokerage_id")
    .contains("metadata", { whatsapp_id: params.senderWaId })
    .eq("brokerage_id", tenantId)
    .limit(2)
  if (byMetaErr) {
    console.error(`[whatsapp] sender read refused (${byMetaErr.message}) — nothing attached, nobody created`)
    return
  }
  const metaCandidates = (byMetaRows ?? []) as Array<{ id: string; brokerage_id: string | null }>
  if (metaCandidates.length === 1) contactId = metaCandidates[0].id
  let heldCandidates: Array<{ type: "contact" | "lead"; id: string }> | null = metaCandidates.length > 1 ? metaCandidates.map((c) => ({ type: "contact" as const, id: c.id })) : null
  let heldReasons: string[] = heldCandidates ? ["whatsapp_id_on_several_contacts"] : []

  if (!contactId && !heldCandidates && phoneDigits.length >= 10) {
    const { resolveSenderIdentity } = await import("@/lib/contact-pipeline/contact-capture")
    const who = await resolveSenderIdentity(svc as never, { brokerageId: tenantId, phone: `+${phoneDigits}`, leads: "none" })
    if (who.kind === "held" && who.verdict === "unresolved") {
      console.error(`[whatsapp] sender identity unresolved (${who.reason}) — nothing attached, nobody created`)
      return
    }
    if (who.kind === "held") { heldCandidates = who.candidates as Array<{ type: "contact" | "lead"; id: string }>; heldReasons = who.reasons }
    if (who.kind === "match" && who.type === "contact") {
      contactId = who.id
      // Backfill the WhatsApp ID into metadata for future direct matching.
      //
      // 🐛 READ-MERGE-WRITE, NOT A BARE WRITE. `.update({ metadata: {...} })`
      // REPLACES the whole jsonb column — Postgres has no partial-object update
      // through PostgREST — so the previous spelling here destroyed every sibling
      // key on the contact. The keys this column actually carries are written by
      // lib/kernel/conversation-memory.ts (context_spine),
      // lib/kernel/warm-handoff-runner.ts (warm_handoff),
      // app/actions/smart-insights.ts (commute_destinations) and
      // app/actions/portal-lifetime.ts (relocated_welcome) — a WhatsApp message
      // from a known contact silently wiped their running context summary, the
      // agent's handoff brief, their saved commutes and their welcome draft, and
      // the wipe is unrecoverable because none of those writers keeps a copy.
      // SURVIVOR PATTERN: lib/kernel/conversation-memory.ts:310 — select the
      // current metadata, spread it, overwrite the ONE key. Same spelling here.
      const waCur = who.row as { metadata?: Record<string, unknown> | null }
      const waMetadata = {
        ...((waCur?.metadata ?? {}) as Record<string, any>),
        whatsapp_id: params.senderWaId,
      }
      // The error is READ. A refused backfill means every later WhatsApp message
      // from this number re-runs the phone verdict instead of matching
      // directly — silently, and forever.
      const { error: waBackfillError } = await svc
        .from("contacts")
        .update({ metadata: waMetadata })
        .eq("id", contactId)
        .eq("brokerage_id", tenantId)
      if (waBackfillError) {
        console.error(`[whatsapp] whatsapp_id backfill REFUSED for contact ${contactId}:`, waBackfillError.message)
      }
    }
  }

  if (heldCandidates && heldCandidates.length > 0) {
    console.warn(`[whatsapp] sender held by ${heldCandidates.length} records — the message attaches to nobody and nobody is created`)
    try {
      const { recordIdentityReview } = await import("@/lib/contact-pipeline/contact-capture")
      const review = await recordIdentityReview(svc as never, {
        brokerageId: tenantId, entity: heldCandidates[0], verdict: "ambiguous", reasons: heldReasons, candidates: heldCandidates, source: "inbound_whatsapp",
      })
      for (const w of review.warnings) console.warn(`[whatsapp] identity review: ${w}`)
    } catch (err) {
      console.error("[whatsapp] identity review threw (nothing was attached):", err instanceof Error ? err.message : String(err))
    }
    return
  }

  // Create new contact if none matched.
  // tenant anchor (scope burn-down): stamp the resolved brokerage; unresolved
  // events stay in staging (null tenant) for an admin to assign.
  if (!contactId) {
    const { data: newContact, error } = await svc
      .from("contacts")
      .insert({
        brokerage_id: brokerageId,
        first_name: "WhatsApp",
        last_name: "Lead",
        // contact_type omitted (NULL — intent not yet known): 'lead' is not a contact type (owner ruling 3, wave 149A, m935).
        source: "whatsapp_business",
        phone: `+${phoneDigits}`,
        metadata: { whatsapp_id: params.senderWaId },
      })
      .select("id")
      .single()
    if (error || !newContact) {
      console.error(`[whatsapp] the new sender's contact was refused (${error?.message ?? "no row"}) — the message is not recorded`)
      return
    }
    contactId = newContact.id
    // ENRICH NOW (wave 142, lane 142D — owner: "enrichment should happen as soon as a new contact or form
    // submission comes in"). This door inserts the contact WITH a phone — the one identifier the rail can
    // buy on — and emits no kernel contact event, so nothing ever queued it: the row waited for nobody, not
    // even the cron, which drains only queued rows. Same idiom as lib/ads/ad-lead-intake.ts: voided (a
    // WhatsApp lead must land even if the queue write is refused); suppression, dedup, the backlog cap, the
    // budget gate and the inline drain all live inside the writer. A staged row (tenant unresolved) has no
    // tenant budget to spend and stays for the admin's assignment, as the comment above says.
    if (brokerageId) {
      const tenantId = brokerageId
      const newContactId = newContact.id
      void import("@/lib/enrichment/contact-enrichment-core")
        .then((m) => m.queueContactEnrichment({ contactId: newContactId, brokerageId: tenantId, triggerType: "whatsapp_dm", supabase: svc }))
        .catch((err) => console.error("[whatsapp] enrichment queue failed for the new contact (no queue row — the cron cannot backstop it):", err instanceof Error ? err.message : String(err)))
    }
  }

  if (!contactId) return

  // ONE canonical record (contract C1) on the contact's ONE thread, keyed on the wamid, then opt-out / sequence stop /
  // intent / the arbiter (whose WhatsApp reply leaves through the tenant's own Business number, within the 24-hour customer
  // window the person just opened). Survivor + the spine's carried behaviour: see app/api/webhooks/linkedin/route.ts.
  // The tenant is the receiving number's; a staged (unresolved) contact is refused by the record, as the spine refused it.
  if (!brokerageId) return
  await processInboundCommunication({
    brokerageId,
    channel: "whatsapp",
    provider: "whatsapp",
    providerRef: params.messageRef,
    party: { kind: "contact", id: contactId },
    body: params.messageText,
    surface: "whatsapp",
    receivedAt: params.timestamp,
    threadRef: { sender_id: params.senderWaId, author_id: params.senderWaId, account_id: params.businessNumberId ?? null },
  })
}
