import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { requireSuperadminAuth } from "@/lib/kernel/api-auth"
import { callConnector } from "@/lib/agentic-os/connector-gateway"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

interface TestResponse {
  ok: boolean
  message: string
  latencyMs?: number
}

async function timed<T extends TestResponse>(fn: () => Promise<T>): Promise<T> {
  const start = Date.now()
  const result = await fn()
  return { ...result, latencyMs: Date.now() - start } as T
}

async function testZenrows(): Promise<TestResponse> {
  const key = process.env.ZENROWS_API_KEY
  if (!key) return { ok: false, message: "ZENROWS_API_KEY not set" }
  // Hit the API with a trivial httpbin URL to verify auth.
  const res = await callConnector({
    connector: "zenrows", baseUrl: "https://api.zenrows.com", path: "/v1/", method: "GET",
    query: { apikey: key, url: "https://httpbin.org/get" }, auth: { style: "none" },
  })
  if (res.status === 401 || res.status === 403) return { ok: false, message: "Auth rejected" }
  if (!res.ok) return { ok: false, message: `HTTP ${res.status}` }
  return { ok: true, message: "OK" }
}

async function testBatchdata(): Promise<TestResponse> {
  // Wave 157 (157K round 3): even the credential test takes its key from the ONE release point (an empty-body auth check is a free
  // account read — never a purchase), so no other line in the tree holds the platform BatchData key.
  const key = (await (await import("@/lib/external/batchdata-tokens")).platformBatchDataKey("search", "account_read")).token
  if (!key) return { ok: false, message: "BATCHDATA_API_KEY not set" }
  // BatchData uses bearer auth — hit the property search endpoint with an empty body.
  const res = await callConnector({
    connector: "batchdata", baseUrl: "https://api.batchdata.com", path: "/api/v1/property/search", method: "POST",
    auth: { style: "bearer", token: key }, body: { requests: [] },
  })
  if (res.status === 401 || res.status === 403) return { ok: false, message: "Auth rejected" }
  // 400 is expected (empty body) — that means the key was accepted.
  if (res.ok || res.status === 400) return { ok: true, message: "Auth accepted" }
  return { ok: false, message: `HTTP ${res.status}` }
}

async function testApify(): Promise<TestResponse> {
  const key = (await import("@/lib/env/aliases")).apifyToken() // wave 156 (156G): the survivor spelling the product reads (APIFY_API_TOKEN, alias APIFY_TOKEN) — was APIFY_API_KEY, which only this test read
  if (!key) return { ok: false, message: "APIFY_API_TOKEN not set" }
  const res = await callConnector({
    connector: "apify", baseUrl: "https://api.apify.com", path: "/v2/users/me", method: "GET",
    query: { token: key }, auth: { style: "none" },
  })
  if (res.status === 401) return { ok: false, message: "Auth rejected" }
  if (!res.ok) return { ok: false, message: `HTTP ${res.status}` }
  return { ok: true, message: "OK" }
}

async function testDid(): Promise<TestResponse> {
  const key = process.env.DID_API_KEY
  if (!key) return { ok: false, message: "DID_API_KEY not set" }
  // List talks endpoint with limit=1 just to verify auth.
  const res = await callConnector({
    connector: "did", baseUrl: "https://api.d-id.com", path: "/talks", method: "GET",
    query: { limit: "1" }, auth: { style: "header", name: "Authorization", value: `Basic ${key}` },
  })
  if (res.status === 401 || res.status === 403) return { ok: false, message: "Auth rejected" }
  if (!res.ok) return { ok: false, message: `HTTP ${res.status}` }
  return { ok: true, message: "OK" }
}

async function testElevenlabs(): Promise<TestResponse> {
  const key = process.env.ELEVENLABS_API_KEY
  if (!key) return { ok: false, message: "ELEVENLABS_API_KEY not set" }
  const res = await callConnector({
    connector: "elevenlabs", baseUrl: "https://api.elevenlabs.io", path: "/v1/user", method: "GET",
    auth: { style: "header", name: "xi-api-key", value: key },
  })
  if (res.status === 401) return { ok: false, message: "Auth rejected" }
  if (!res.ok) return { ok: false, message: `HTTP ${res.status}` }
  return { ok: true, message: "OK" }
}

async function testHousecanary(): Promise<TestResponse> {
  const key = process.env.HOUSECANARY_API_KEY
  const secret = process.env.HOUSECANARY_API_SECRET
  if (!key || !secret) return { ok: false, message: "HOUSECANARY_API_KEY / SECRET not set" }
  // Wave 156 (156G): this "test" used to request a VALUATION of a real address — a billed property-value call made by a
  // button. No free credential check is documented to us, so none is made: the presence of the credential is reported and
  // nothing is spent. (The valuation survivor is lib/avm/provider-chain.ts requestPropertyValuation.)
  return { ok: false, message: "Credential present — not tested: the only documented check is a billed valuation call, so no request is made" }
}

const TESTERS: Record<string, () => Promise<TestResponse>> = {
  zenrows: testZenrows,
  batchdata: testBatchdata,
  apify: testApify,
  did: testDid,
  elevenlabs: testElevenlabs,
  housecanary: testHousecanary,
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const auth = await requireSuperadminAuth(supabase)
  if (!auth.ok) return auth.response

  const body = await req.json().catch(() => ({}))
  const provider = String(body?.provider ?? "").toLowerCase()
  const tester = TESTERS[provider]
  if (!tester) {
    return NextResponse.json({ ok: false, message: "Unknown provider" }, { status: 400 })
  }

  try {
    // D22 (wave 157, lane 157O.2): POLICY_AUTOMATABLE — a free credential probe (the one billed check refuses itself above), decided
    // for this staff session ('providers'), re-read at execution and receipted; it used to leave no record at all.
    const { governPlatformSessionAct } = await import("@/lib/platform/approval-tiers-platform")
    const governed = await governPlatformSessionAct("http:/api/admin/system/providers/test", { type: "provider_credential", id: provider },
      () => timed(tester), { succeeded: (r) => r.ok, summarize: (r) => ({ provider, ok: r.ok, message: r.message, latencyMs: r.latencyMs ?? null }) })
    if (!governed.ok) return NextResponse.json({ ok: false, message: governed.error }, { status: 403 })
    const result = governed.result
    // Wave 156 (156G): an accepted credential is NOT "connected" for a provider the platform keeps dormant (PROVIDER_ACTIVATION,
    // owner ruling R9) — the console must say it is not routed, never show it as a live connection.
    const { PROVIDER_ACTIVATION } = await import("@/lib/ai-isa/property-lookup-rail")
    const activation = (PROVIDER_ACTIVATION as Record<string, { state: string }>)[provider]?.state ?? null
    return NextResponse.json({ ...result, routing: activation === null ? "not_on_the_data_route" : activation })
  } catch (err: any) {
    return NextResponse.json({ ok: false, message: err?.message ?? "Test failed" }, { status: 500 })
  }
}
