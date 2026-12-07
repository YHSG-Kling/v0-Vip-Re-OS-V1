/**
 * scripts/did-first-simulator.ts   (npm run test:did-first)
 *
 * WAVE 87, LANE 87B. Owner, verbatim (2026-09-28): "d-id is always first and the
 * perferred."
 *
 * AUDIT — every avatar / live-agent provider selector in the tree, and what each
 * answers (the census this proof pins; a new selector must be added here):
 *   1. lib/live-agent/face-render.ts normalizeProviderOrder — the READ side both live
 *      session doors and the Twin Studio card use. FOUND: it returned a stored order
 *      verbatim, so a row saying ['simli','did'] read and DISPLAYED simli-first while
 *      the doors still started D-ID. FIXED: D-ID pinned first on read.
 *   2. lib/live-agent/face-render.ts validateFaceProviderOrder — the WRITE side (86H):
 *      already refused a non-D-ID-first order. Pinned here.
 *   3. brokerage_settings.live_agent_face_provider_order — the stored setting: no
 *      CHECK on its order. FIXED: m667 CHECK (live_agent_face_provider_order[1]='did').
 *   4. app/api/did/agents/session + app/api/embed/session — the two live doors: D-ID
 *      init first; Simli only inside the D-ID-init-FAILED branch. Pinned by source.
 *   5. lib/kernel/providers.ts resolveProviderCore — the platform registry for the
 *      'video' / 'avatar' types. FOUND: a superadmin override row naming another
 *      vendor was answered verbatim (the two current call sites coerce, a future one
 *      would not). FIXED: the registry answers D-ID ('upload' — agent footage, not an
 *      avatar — is the one other video key).
 *   6. lib/marketing/video-provider-resolver.ts + lib/providers/dispatch.ts — the
 *      render paths: D-ID-locked. Pinned by source.
 *   7. Every array literal in lib/ and app/ that orders 'did' with 'simli' — D-ID
 *      first. Scanned on stripped source with a positive control.
 *
 * No network: pure functions, an in-memory override table, stripped source.
 * BLIND SPOTS (published): the client widgets are not rendered (they mount Simli only
 * when the server answered provider:'simli', proven by the doors' source here); a
 * provider order built at runtime from a non-literal is outside the literal scan.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { normalizeProviderOrder, validateFaceProviderOrder, FACE_RENDER_PROVIDERS } from "../lib/live-agent/face-render"
import { resolveProviderCore } from "../lib/kernel/providers"

let passed = 0
let failed = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail = "") {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
const ROOT = process.cwd()
const code = (rel: string) => stripComments(readFileSync(join(ROOT, rel), "utf8"))

/** The pre-87B read side, verbatim — the specimen the positive control runs on. */
function preFixNormalize(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ["did", "simli"]
  const cleaned = raw.filter((v) => v === "did" || v === "simli")
  return cleaned.length > 0 ? cleaned : ["did", "simli"]
}
const didFirst = (order: readonly string[]) => order[0] === "did"

function overrideClient(rows: Array<{ provider_type: string; scope_type: string; provider_key: string }>) {
  return {
    from: () => {
      const f: Record<string, unknown> = {}
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => { f[c] = v; return q },
        maybeSingle: async () => {
          const hit = rows.find((r) => r.provider_type === f.provider_type && r.scope_type === f.scope_type)
          return { data: hit ? { provider_key: hit.provider_key, config: {} } : null, error: null }
        },
      }
      return q
    },
  } as any
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

async function main() {
  console.log("\n── §1 the live-face order (read side) ──")
  const stored: unknown[][] = [["simli", "did"], ["simli"], ["did", "simli"], ["did"], ["simli", "simli", "did"], ["heygen", "simli"], []]
  for (const s of stored) {
    const got = normalizeProviderOrder(s)
    check(`stored ${JSON.stringify(s)} reads D-ID first → ${JSON.stringify(got)}`, didFirst(got) && new Set(got).size === got.length)
  }
  check("a D-ID-first order reads back unchanged (backups keep their order)", normalizeProviderOrder(["did", "simli"]).join() === "did,simli")
  check("a stored order that left the backup OUT keeps it off", normalizeProviderOrder(["did"]).join() === "did")
  check("[positive control] the PRE-87B read side answered simli-first for ['simli','did'] — the check discriminates",
    !didFirst(preFixNormalize(["simli", "did"])))

  console.log("\n── §2 the live-face order (write side + database) ──")
  check("the writer refuses a Simli-first order", !validateFaceProviderOrder(["simli", "did"]).ok)
  check("the writer refuses a Simli-only order", !validateFaceProviderOrder(["simli"]).ok)
  check("[control] the writer accepts the D-ID-first default", validateFaceProviderOrder([...FACE_RENDER_PROVIDERS]).ok)
  check("the vocabulary's first member IS D-ID", FACE_RENDER_PROVIDERS[0] === "did")
  const m667 = readFileSync(join(ROOT, "supabase/migrations/m667-one-presentation-per-booking-and-did-first.sql"), "utf8")
  check("m667 adds the database CHECK: live_agent_face_provider_order[1] = 'did'",
    /ADD CONSTRAINT brokerage_settings_face_provider_did_first\s+CHECK \(live_agent_face_provider_order\[1\] = 'did'\)/.test(m667))
  const m627 = readFileSync(join(ROOT, "supabase/migrations/m627-live-agent-face-provider.sql"), "utf8")
  check("m627's column DEFAULT leads with D-ID", /DEFAULT ARRAY\['did', 'simli'\]/.test(m627))

  console.log("\n── §3 the live session doors ──")
  const DOORS = ["app/api/did/agents/session/route.ts", "app/api/embed/session/route.ts"]
  // RE-POINTED (wave 159, lane 159X1). The old check pinned the TOKEN
  // `simliFaceRenderAdapter.startSession(` and its position after the first
  // `if (!ensured.ok)`. Commit 0ee4d43d0 (159M) moved the Simli leg into the one
  // fail-over door `openSimliFailover` (lib/live-agent/face-render.ts), reached from a
  // `trySimli` closure, and ALSO ran it when issueClientKey fails — so the token left
  // the door and the check read simli:-1 on a door that still obeys the rule.
  // The RULE, held per call site: every way a door reaches Simli (a direct
  // startSession, an openSimliFailover call, or a call to a closure wrapping one)
  // lies INSIDE a D-ID failure block — `if (!ensured.ok) { … }` or
  // `if (!keyResult.ok) { … }` — and D-ID's init comes first.
  const braceEnd = (masked: string, open: number): number => {
    let depth = 0
    for (let i = open; i < masked.length; i++) {
      if (masked[i] === "{") depth++
      else if (masked[i] === "}" && --depth === 0) return i
    }
    return -1
  }
  const blockRanges = (src: string, masked: string, cond: string): Array<[number, number]> => {
    const out: Array<[number, number]> = []
    for (let at = src.indexOf(cond); at >= 0; at = src.indexOf(cond, at + 1)) {
      const open = masked.indexOf("{", at + cond.length)
      const close = open < 0 ? -1 : braceEnd(masked, open)
      if (close > open) out.push([open, close])
    }
    return out
  }
  const doorOrder = (src: string) => {
    const masked = blankStrings(src)
    const did = src.indexOf("ensureDIDAgent(")
    const failBlocks = [...blockRanges(src, masked, "if (!ensured.ok)"), ...blockRanges(src, masked, "if (!keyResult.ok)")]
    const reach: number[] = []
    const closures = new Set<string>()
    const direct = /simliFaceRenderAdapter\.startSession\(|openSimliFailover\(/g
    for (let m = direct.exec(src); m; m = direct.exec(src)) {
      const at = m.index
      const decl = [...src.slice(0, at).matchAll(/const (\w+)\s*=\s*async\b[^{;]*=>\s*\{/g)].pop()
      const open = decl ? (decl.index ?? 0) + decl[0].length - 1 : -1
      const close = open >= 0 ? braceEnd(masked, open) : -1
      if (decl && close > at) closures.add(decl[1])
      else reach.push(at)
    }
    for (const name of closures) {
      const call = new RegExp(`\\b${name}\\(`, "g")
      for (let m = call.exec(src); m; m = call.exec(src)) reach.push(m.index)
    }
    const outside = reach.filter((i) => !failBlocks.some(([o, c]) => i > o && i < c))
    const first = reach.length ? Math.min(...reach) : -1
    return { ok: did > 0 && reach.length > 0 && outside.length === 0 && first > did, did, failBlocks: failBlocks.length, simliReach: reach.length, outside, closures: [...closures] }
  }
  for (const d of DOORS) {
    const o = doorOrder(code(d))
    check(`${d}: D-ID init first; Simli only inside the D-ID-failed branch`, o.ok, JSON.stringify(o))
  }
  check("[positive control] a door that tried Simli first is caught",
    !doorOrder(`const s = await simliFaceRenderAdapter.startSession(p)\nconst ensured = await ensureDIDAgent(p)\nif (!ensured.ok) {}`).ok)
  check("[positive control] a door whose fail-over closure is ALSO called on the D-ID success path is caught",
    !doorOrder(`const trySimli = async (o) => { return openSimliFailover(simliFaceRenderAdapter, o) }\nconst ensured = await ensureDIDAgent(p)\nif (!ensured.ok) { const s = await trySimli(o); if (s) return s }\nconst again = await trySimli(o)`).ok)
  check("[negative control] a door reaching Simli only from the agent and client-key failure branches passes",
    doorOrder(`const trySimli = async (o) => { return openSimliFailover(simliFaceRenderAdapter, o) }\nconst ensured = await ensureDIDAgent(p)\nif (!ensured.ok) { const s = await trySimli(o); if (s) return s }\nconst keyResult = await issueClientKey(k)\nif (!keyResult.ok) { const s = await trySimli(o); if (s) return s }`).ok)
  {
    // …and the fail-over door itself honours the tenant's order BEFORE it starts a session.
    const fr = code("lib/live-agent/face-render.ts")
    const at = fr.indexOf("export async function openSimliFailover(")
    const body = at >= 0 ? fr.slice(at, fr.indexOf("\n}\n", at)) : ""
    const gate = body.indexOf(`providerOrder.includes("simli")`)
    const start = body.indexOf("adapter.startSession(")
    check("openSimliFailover consults the tenant's provider order before it starts a Simli session", gate > 0 && start > gate, JSON.stringify({ gate, start }))
    // The order it consults must be the tenant's REAL setting: a refused settings read
    // that fell back to the default (every backup on) would make the off-toggle inert
    // exactly when the read fails. The one settings read must read its error and
    // withhold backups (159X1).
    const failsClosed = (src: string): boolean => {
      const a = src.indexOf("export async function resolveFaceRenderProvider(")
      const b = a >= 0 ? src.slice(a, src.indexOf("\n}\n", a)) : ""
      const err = b.search(/if \(error\)\s*\{[\s\S]{0,400}?return \[DEFAULT_FACE_PROVIDER_ORDER\[0\]\]/)
      return /const \{ data, error \} = await svc/.test(b) && err > 0 && err < b.indexOf("normalizeProviderOrder(")
    }
    check("resolveFaceRenderProvider reads its error and, on a refused read, withholds every backup", failsClosed(fr))
    check("[positive control] the pre-159X1 read (error never destructured) is caught",
      !failsClosed(`export async function resolveFaceRenderProvider(p) {\n  const { data } = await svc.from("brokerage_settings").maybeSingle()\n  return normalizeProviderOrder(data?.x)\n}\n`))
  }

  console.log("\n── §4 the platform provider registry ──")
  const actor = { userId: "u", brokerageId: "b" }
  const rows = [
    { provider_type: "avatar", scope_type: "superadmin", provider_key: "simli" },
    { provider_type: "video", scope_type: "superadmin", provider_key: "heygen" },
    { provider_type: "email", scope_type: "superadmin", provider_key: "postmark" },
  ]
  const av = await resolveProviderCore(overrideClient(rows), { providerType: "avatar", actorContext: actor })
  check("an 'avatar' override naming Simli is NOT honoured — the registry answers D-ID", av.providerKey === "did", JSON.stringify(av))
  const vi = await resolveProviderCore(overrideClient(rows), { providerType: "video", actorContext: actor })
  check("a 'video' override naming HeyGen is NOT honoured — the registry answers D-ID", vi.providerKey === "did", JSON.stringify(vi))
  const up = await resolveProviderCore(overrideClient([{ provider_type: "video", scope_type: "superadmin", provider_key: "upload" }]), { providerType: "video", actorContext: actor })
  check("'upload' (agent footage, no avatar render) stays honoured for video", up.providerKey === "upload")
  const em = await resolveProviderCore(overrideClient(rows), { providerType: "email", actorContext: actor })
  check("[control] the pin is scoped: a non-avatar type's override is still honoured", em.providerKey === "postmark")
  const none = await resolveProviderCore(overrideClient([]), { providerType: "avatar", actorContext: actor })
  check("no override → D-ID (system default)", none.providerKey === "did")

  console.log("\n── §5 render paths + every literal order ──")
  const vpr = code("lib/marketing/video-provider-resolver.ts")
  check("video-provider-resolver answers D-ID unless 'upload'", /return providerKey === "upload" \? "upload" : "did"/.test(vpr))
  const dispatch = code("lib/providers/dispatch.ts")
  check("dispatchVideo renders through the D-ID path only", /return dispatchVideoViaDID\(\{ params, providerKey \}\)/.test(dispatch))

  const ORDER_LIT = /\[\s*(["'])(did|simli)\1\s*,\s*(["'])(did|simli)\3[^\]]*\]/g
  const offenders: string[] = []
  let literals = 0
  for (const f of [...walk(join(ROOT, "lib")), ...walk(join(ROOT, "app"))]) {
    const src = stripComments(readFileSync(f, "utf8"))
    for (const m of src.matchAll(ORDER_LIT)) {
      if (m[2] === m[4]) continue
      literals++
      if (m[2] !== "did") offenders.push(`${relative(ROOT, f)}: ${m[0]}`)
    }
  }
  check(`every literal did/simli order in lib/ + app/ leads with D-ID (${literals} found)`, offenders.length === 0 && literals >= 1, offenders.join("; "))
  const specimen = [...stripComments(`const ORDER = ["simli", "did"]`).matchAll(ORDER_LIT)]
  check("[positive control] the literal scan catches a Simli-first order", specimen.length === 1 && specimen[0][2] === "simli")

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) { console.log("FAILURES:\n  - " + failures.join("\n  - ")); process.exit(1) }
}

main().catch((e) => { console.error(e); process.exit(1) })
