import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { validateTwilioSignature } from "@/lib/voice/twilio-voice"
import { revokeTelephoneConnection, twilioConnectAppSid, TWILIO_CONNECT_DEAUTHORIZE_PATH } from "@/lib/voice/twilio-tenancy"
import { withActionLedger, doorTrust } from "@/lib/kernel/action-ledger"

export const dynamic = "force-dynamic"

/**
 * TWILIO CONNECT — DEAUTHORIZE CALLBACK (wave 159 · round QZ · lane TW). Set as the Connect App's "Deauthorize Callback URL".
 * Twilio calls it server-to-server (GET or POST) with `AccountSid` and `ConnectAppSid` when a person removes our app from their
 * Twilio account. The connection is marked revoked (kept for history, never read for a send again).
 *
 * AUTHENTICATION — fail closed: Twilio signs the requests it makes to us with X-Twilio-Signature, an HMAC-SHA1 over the full URL
 * plus the sorted POST parameters, keyed by the auth token of the account that owns the app — the PLATFORM's, since the platform
 * owns the Connect App (validateTwilioSignature, lib/voice/twilio-voice.ts). No platform token, no Connect App configured, a
 * missing or wrong signature, or a ConnectAppSid that is not ours → 403 and nothing changes. A body that names a different
 * AccountSid than the one Twilio signed fails the signature. The signed URL is the canonical one we registered
 * (NEXT_PUBLIC_APP_URL), never the Host header a caller sends. EVIDENCE TIER: fixture — Twilio's docs do not spell out the
 * Deauthorize callback's signing separately from the general webhook rule this follows.
 */
async function handle(request: NextRequest, fields: Record<string, string>, signedUrl: string, signedParams: Record<string, string>) {
  const token = process.env.TWILIO_AUTH_TOKEN
  const appSid = twilioConnectAppSid()
  if (!token || !appSid) return new NextResponse("not configured", { status: 403 })
  if (!validateTwilioSignature(token, signedUrl, signedParams, request.headers.get("x-twilio-signature"))) {
    return new NextResponse("invalid signature", { status: 403 })
  }
  if (fields.ConnectAppSid !== appSid) return new NextResponse("not our connect app", { status: 403 })
  const svc = createServiceClient()
  const accountSid = String(fields.AccountSid ?? "")
  // A revocation is a consequential write and leaves evidence (law 5), ONE ledger row per tenant whose connection this ends —
  // the provider (signature-verified) initiated it, nothing else decided it, and what happened is recorded. Never the SID.
  // The tenants are read first: the ledger is tenant-scoped, and one Twilio account can be connected in more than one.
  const { data: owners, error: readErr } = await svc.from("platform_credentials").select("brokerage_id")
    .eq("platform", "twilio_byo").eq("account_id", accountSid).eq("is_active", true)
  if (readErr) return new NextResponse("not recorded", { status: 500 })
  const tenants = [...new Set(((owners ?? []) as Array<{ brokerage_id: string | null }>).map((o) => o.brokerage_id).filter((b): b is string => !!b))]
  let revoked = 0
  for (const brokerageId of tenants) {
    const res = await withActionLedger(
      {
        brokerageId, action: "platform.telephone_connection.revoke", actor: { type: "system" }, ...doorTrust("signature_verified_provider"),
        subject: { type: "provider_credential", ref: "phone:twilio_connect" }, reasonCode: "PROVIDER_DEAUTHORIZED", riskClass: "LOW_RISK_WRITE",
        systemSource: "twilio_connect_deauthorize",
      },
      () => revokeTelephoneConnection(svc, { accountSid, connectAppSid: appSid, brokerageId }),
      {
        settle: (r) => r.ok
          ? { status: "executed", outcome: r.revoked > 0 ? "revoked" : "nothing_active", provider: "twilio" }
          : { status: "failed", outcome: "write_refused", provider: "twilio", error: r.error },
        replay: (claim) => ({ ok: false as const, error: claim.kind === "refused" ? claim.error : `an earlier revocation is ${claim.kind}` }),
      },
    )
    // A refused write answers 500 so Twilio retries (the revoke only touches rows still active, so a retry is safe).
    if (!res.ok) return new NextResponse("not recorded", { status: 500 })
    revoked += res.revoked
  }
  // A callback for an account we never stored is answered 200 (nothing to do).
  return NextResponse.json({ ok: true, revoked })
}

const canonical = () => `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}${TWILIO_CONNECT_DEAUTHORIZE_PATH}`

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [k, v] of form.entries()) params[k] = String(v)
  return handle(request, params, canonical(), params)
}

export async function GET(request: NextRequest) {
  // A GET is signed over the full URL, query string included, and no body parameters.
  const url = new URL(request.url)
  const fields: Record<string, string> = {}
  for (const [k, v] of url.searchParams.entries()) fields[k] = v
  return handle(request, fields, canonical() + url.search, {})
}
