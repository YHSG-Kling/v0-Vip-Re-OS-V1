import { type NextRequest, NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { evaluateEnvelopeExecution, resolveEnvelopeBrokerageId, recordEnvelopeTerminalState, recordEnvelopeProgress } from "@/lib/forms/esign-execution-loop"
import { providerTerminalState } from "@/lib/esign/packet-states"

// ─────────────────────────────────────────────────────────────────────────────
// DOCUSIGN CONNECT WEBHOOK HANDLER
//
// DocuSign Connect sends envelope status changes to this endpoint. We care
// about envelope-completed events (envelope.status = "completed" / "Completed"),
// which fire when every signer has signed. The webhook header
// `X-DocuSign-Signature-1` carries an HMAC-SHA256 of the raw body using the
// secret configured in DocuSign Admin → Connect → Integrations. With more than one HMAC key on the account DocuSign sends
// `-1`, `-2`, … and ONE of them must match (developers.docusign.com/platform/webhooks/connect/validate/).
//
// SETUP (Connect configuration): HMAC on, JSON, "Include Documents" OFF (includeDocuments=false) — the signed copy is
// fetched through the API and its SHA-256 pinned there. DOCUSIGN_WEBHOOK_SECRET may hold several keys, comma separated.
//
// Storage envelope ID: in our system, dispatchTransactionPacket stamps the
// envelope ID onto:
//   - documents.metadata.signature_request_id  (the offer / listing-agreement)
//   - buyer_broker_agreements.signature_request_id (the BBA row)
// This webhook reverses the lookup to flip statuses when the envelope completes.
//
// Mirrors the Dotloop webhook handler (app/api/webhooks/dotloop/route.ts) so
// the voice-cockpit dispatch chain works the same way regardless of which
// provider the agent has configured in Settings → Integrations.
// ─────────────────────────────────────────────────────────────────────────────

function verifyDocusignSignature(rawBody: string, signatureHeaders: string[]): boolean {
  // Several keys, comma separated, so a key can be rotated without refusing notices: add the new one, then remove the old.
  const secrets = (process.env.DOCUSIGN_WEBHOOK_SECRET ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  if (secrets.length === 0) {
    console.warn("[docusign-webhook] DOCUSIGN_WEBHOOK_SECRET not set — rejecting request")
    return false
  }
  if (signatureHeaders.length === 0) return false

  // DocuSign computes HMAC-SHA256 over the raw body and base64-encodes the digest.
  // The header value is the raw base64 string (no prefix).
  return secrets.some((secret) => {
    const a = Buffer.from(createHmac("sha256", secret).update(rawBody, "utf-8").digest("base64"))
    return signatureHeaders.some((header) => {
      const b = Buffer.from(header)
      return a.length === b.length && timingSafeEqual(a, b)
    })
  })
}

/** The documents are fetched by API, never taken from the notice. The host refuses a request body near 4.5 MB. */
const MAX_NOTICE_BYTES = 4_000_000
const tooLarge = () => NextResponse.json({ error: "Notice too large: turn off Include Documents in Connect (the signed copy is fetched by API)." }, { status: 413 })

export async function POST(request: NextRequest) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_NOTICE_BYTES) return tooLarge()
  const rawBody = await request.text()
  if (rawBody.length > MAX_NOTICE_BYTES) return tooLarge()

  const signatureHeaders = [...request.headers.entries()].filter(([name]) => /^x-docusign-signature-\d+$/i.test(name)).map(([, value]) => value)
  if (!verifyDocusignSignature(rawBody, signatureHeaders)) {
    return NextResponse.json({ error: "Invalid or missing webhook signature" }, { status: 401 })
  }

  try {
    const body = JSON.parse(rawBody)
    // Use service client — no user session in webhook; RLS would block the
    // documents / BBA status updates without current_user_brokerage_id.
    const supabase = createServiceClient()

    // SCHEMA ADAPTATION: every documented Connect shape is a direct path on
    // the contract; a NEW shape adapts via taught aliases (drift, ledgered)
    // or QUARANTINES — a completion event is never lost to a parse miss.
    const { adaptPayload, ESIGN_COMPLETION_CONTRACTS } = await import("@/lib/kernel/schema-adaptation")
    const { rememberShape } = await import("@/lib/kernel/schema-memory")
    await rememberShape(supabase as any, { connector: "docusign", entity: "envelope_event", raw: body })
    const adapted = adaptPayload(ESIGN_COMPLETION_CONTRACTS.docusign, body)
    const event = String(adapted.canonical.event ?? "").toLowerCase()
    const envelopeStatus = String(adapted.canonical.status ?? "").toLowerCase()
    const envelopeId = adapted.ok ? String(adapted.canonical.envelope_id) : null

    // COMPLETION IS THE ENVELOPE'S, never one signer's: `recipient-completed` is progress (it moves a partly signed request,
    // below), so an early or out-of-order one cannot mark a packet signed.
    const isCompleted =
      event === "envelope-completed"
      || envelopeStatus === "completed"

    if (isCompleted && !envelopeId) {
      // A completion we can't read = quarantined for review + re-adaptation, never dropped.
      const { quarantineDriftedPayload } = await import("@/lib/kernel/ingress-continuity")
      const q = await quarantineDriftedPayload(supabase as any, { connector: "docusign", source: "esign_completion", raw: body, missing: adapted.missingRequired, eventType: event || envelopeStatus })
      return NextResponse.json({ received: true, quarantined: true, ref: q.ref })
    }
    // THE PROVIDER'S TERMINAL OUTCOME (wave 142, lane 142B): envelope-declined / envelope-voided /
    // expired used to be "ignored" — the agent heard it from DocuSign's email, or never. Recorded on the
    // matched offer / listing agreement through the ONE packet writer (ladder-guarded, deduped, bell).
    const terminal = !isCompleted ? providerTerminalState(event, envelopeStatus) : null
    if (terminal && envelopeId) {
      const recorded = await recordEnvelopeTerminalState(supabase as any, { provider: "docusign", envelopeId, state: terminal, reason: envelopeStatus || event || null })
      return NextResponse.json({ received: true, action: "terminal", state: terminal, envelopeId, offers: recorded.offers, agreements: recorded.agreements, addenda: recorded.addenda, refused: recorded.refused.length })
    }
    if (!isCompleted && envelopeId) {
      // WAVE 152 (lane 152F): delivered / viewed / undeliverable move a PROPOSED ADDENDUM's signature request (and nothing else —
      // an offer or listing envelope is untouched, as before).
      const progress = await recordEnvelopeProgress(supabase as any, { provider: "docusign", envelopeId, event, status: envelopeStatus })
      // one signer done: the provider's signer list decides (a partial envelope is never executed)
      if (event === "recipient-completed") {
        const brokerageId = await resolveEnvelopeBrokerageId(supabase as any, envelopeId)
        const { isAddendumEnvelope, syncAddendumSignatureRequest } = await import("@/lib/esign/addendum-signature-request")
        if (brokerageId && await isAddendumEnvelope(supabase as any, brokerageId, envelopeId)) {
          const s = await syncAddendumSignatureRequest(supabase as any, { brokerageId, envelopeId, source: "webhook" })
          return NextResponse.json({ received: true, action: "progress", envelopeId, changed: s.ok && !s.noop })
        }
      }
      if (progress.matched) return NextResponse.json({ received: true, action: "progress", envelopeId, changed: progress.changed, to: progress.to })
    }
    if (!isCompleted || !envelopeId) {
      // We log non-completion events but don't take action on them.
      return NextResponse.json({ received: true, action: "ignored", event, envelopeStatus })
    }
    if (adapted.driftRepairs > 0) {
      const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
      await recordSelfHeal(supabase as any, {
        brokerageId: null, domain: "data_flow", subject: envelopeId, action: "adapt_payload", outcome: "healed",
        detail: { flow: "schema_drift", connector: "docusign", repairs: adapted.repairs.filter((r) => r.kind !== "direct").slice(0, 12) },
      })
    }

    // PROVIDER-AGNOSTIC LOOP-EXECUTION GATE (wave 47 lane FA, generalized off
    // app/api/webhooks/dotloop/route.ts's wave-46 gate — see
    // lib/forms/esign-execution-loop.ts). DocuSign's own envelope-completed
    // event only proves ONE envelope finished; a transaction/listing tracking
    // MORE than one envelope (a purchase agreement plus a later addendum,
    // say) isn't actually done until every tracked document is. The gate
    // reads BOTH client_documents and transaction_documents, and only when
    // every one of them is signed does it call finalizeVoiceCockpitPacket +
    // stamp the offer/listing-agreement — otherwise it signals
    // compliance_officer → deal_coordinator (esign_loop_partially_signed)
    // instead of finalizing early.
    const brokerageId = await resolveEnvelopeBrokerageId(supabase as any, envelopeId)
    const execution = brokerageId
      ? await evaluateEnvelopeExecution(supabase as any, {
          brokerageId,
          providerSource: "docusign",
          externalEnvelopeId: envelopeId,
        })
      : null

    // INGRESS CONTINUITY: an envelope that matched NOTHING (dispatch race /
    // transient failure) is parked as a dead letter for the daily reconciler
    // to replay — never lost behind this 200.
    const { ensureEsignIngressContinuity } = await import("@/lib/kernel/ingress-continuity")
    await ensureEsignIngressContinuity(supabase as any, { provider: "docusign", envelopeId })

    // RETAIN THE SIGNED PDF AND THE CERTIFICATE OF COMPLETION. A refusal answers 500 so Connect redelivers; a redelivery
    // keeps nothing twice.
    if (brokerageId) {
      const { retainSignedEnvelope } = await import("@/lib/esign-webhooks/download-signed-package")
      const kept = await retainSignedEnvelope(supabase as any, { brokerageId, envelopeId, provider: "docusign" })
      if (!kept.success) return NextResponse.json({ error: `The signed documents were not retained: ${kept.error}` }, { status: 500 })
    }

    return NextResponse.json({
      received:   true,
      envelopeId,
      evaluated:  execution?.evaluated ?? false,
      fully_executed: execution?.fullyExecuted ?? false,
      ready_writes_applied: execution?.readyWritesApplied ?? false,
      signal_published: execution?.signalPublished ?? false,
    })
  } catch (error: any) {
    console.error("[docusign-webhook] Error:", error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
