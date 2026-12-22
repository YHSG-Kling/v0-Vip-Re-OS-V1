import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { validateTwilioSignature } from "@/lib/voice/twilio-voice"
import { revokeTelephoneConnection, twilioConnectAppSid, TWILIO_CONNECT_DEAUTHORIZE_PATH } from "@/lib/voice/twilio-tenancy"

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
  const res = await revokeTelephoneConnection(svc, { accountSid: String(fields.AccountSid ?? ""), connectAppSid: appSid })
  // A refused write answers 500 so Twilio retries; a callback for an account we never stored is answered 200 (nothing to do).
  if (!res.ok) return new NextResponse("not recorded", { status: 500 })
  return NextResponse.json({ ok: true, revoked: res.revoked })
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
