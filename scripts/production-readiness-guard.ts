#!/usr/bin/env tsx
/**
 * scripts/production-readiness-guard.ts   (npm run test:production-readiness — pure, no DB)
 * ─────────────────────────────────────────────────────────────────────────────
 * WAVE 138 (lane 138F) — THE PRODUCTION-READINESS CENSUS.
 *
 * It does not re-prove what a survivor already proves. It holds the
 * cross-cutting census the release checklist asks for, and it holds
 * docs/architecture/PRODUCTION-ARCHITECTURE.md in agreement with the code:
 *
 *   C  CRONS — vercel.json schedules ONLY the dispatcher; the dispatcher gates
 *      on verifyCronAuth; every CRON_REGISTRY path resolves to a route file and
 *      has an owner in CRON_MANAGER (deeper: test:cron-dispatch,
 *      test:cron-auth-fail-closed, test:manager-ownership).
 *   E  ENV — every CORE env var is read in code, written in .env.example, and
 *      named in the doc's env table with its fail-closed behaviour; every
 *      webhook secret in WEBHOOK_CONTRACT is written in .env.example
 *      (whole-tree parity: test:env-var-parity).
 *   N  NEXT_PUBLIC — no NEXT_PUBLIC_* name read in code or written in
 *      .env.example has a secret's shape unless it is a CLASSIFIED public key
 *      with its reason; no "use client" module reads a non-public env var.
 *   W  WEBHOOKS — every WEBHOOK_CONTRACT entry verifies its caller (no "none",
 *      no handshake-only) and names where its secret comes from (scheme truth
 *      per route: test:webhook-contract).
 *   P  PUBLIC WRITES — every app/api route the proxy does not session-gate
 *      ('public' or 'open' in classifyProxyPath) that exports a writer method
 *      is gated (session / cron / internal secret / server-issued token /
 *      signature contract) or THROTTLED (checkPublicRateLimit) or CLASSIFIED
 *      here with its reason.
 *   R  RLS — the schema caches carry NO rls flag (blind spot, published); the
 *      RLS survivors stay registered and the doc names the live backstop.
 *   H  BUILD HEAP — vercel.json's build heap and build.yml's bracket are named
 *      in the doc with the same numbers (derived, not pinned).
 *
 *   V  TENANT VOCABULARY (wave 140, lane A+M) — no tenant-facing app/**​/*.tsx
 *      renders "platform-covered"; the ruling-named 140J sites are a ratchet.
 *   X  READINESS MATRIX (wave 140, lane A+M) — docs/architecture/READINESS-MATRIX.md
 *      covers every census capability with status, action, lane and real cites.
 *   G  RELEASE GATE (wave 141, lane 141J) — EVERY owner gate of the wave-141
 *      ruling mapped to the proof(s) and canary(ies) that certify it; a gate
 *      reads CERTIFIED only when every proof is registered, in a guard chain and
 *      on disk, and every canary is in the roster with no WAVE141 HOOK pending (of the
 *      lanes the gate's contract names, when `hookLanes` narrows it — lane 141K) —
 *      otherwise NOT CERTIFIED with its reasons (never silently green). The
 *      verdict line "RELEASE: READY / NOT READY" is the integrator's reading;
 *      "guards green" alone is never READY.
 *   B  PRODUCTION BLOCKERS (wave 142, lane 142I) — every blocker of the wave-141
 *      final report re-proved at HEAD from code + header stamps and CLASSIFIED
 *      (PASS / BLOCKED / WAITING_EXTERNAL / PENDING lane / UNSUPPORTED); the
 *      legal-forms default rule (a per-tenant default is absent or certified);
 *      the Playwright UI smoke wiring; no live row is read.
 *   G′ WAVE 142 GATES (lane 142I) — the thirteen wave-142 ruling areas mapped to
 *      the proof keys lanes 142A–G register BY CONTRACT, hookLanes naming the lane;
 *      canaries are lane 142J's (the integrator fills the column from its notes).
 *   G⁗ WAVE 147 GATES (lane 147I) — one gate per wave-147 lane brief (147A–J): the chained survivors + the lane's
 *      published proof keys, every key registered, chained and owned by a MAINTENANCE_DOMAINS manager (G25); a runner
 *      not yet on disk holds its gate NOT CERTIFIED. (G″ / G‴ are waves 145 / 146; O is lane 147H's owner obligations.)
 *
 * Measurement (CLAUDE.md §2): code tokens are read from stripComments +
 * blankStrings source; every absence assertion has a positive control.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import { join } from "node:path"
import { stripComments, blankStrings, blankComments, stringLiterals } from "./strip-comments"
import { runtimeFiles, walkTs } from "./runtime-roots"
import { LIVE_TABLES } from "./live-tables"
// wave 151 (lane 151L): the wave-151 gates read THE RULE from the generated caches (columns, CHECK vocabularies) and the
// migrations' stripped SQL — never a pinned count.
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripSqlComments } from "./strip-sql-comments"
import { CANARY_KEYS, WAVE141_HOOKS, hookCensus } from "./canaries/_registry"
import { CRON_REGISTRY } from "../lib/kernel/cron-dispatch"
import { CRON_MANAGER, MAINTENANCE_DOMAINS, MANAGERS } from "../lib/kernel/manager-registry"
import { WEBHOOK_CONTRACT, type WebhookContractEntry } from "../lib/providers/webhook-contract"
import { classifyProxyPath } from "../app/constants/auth"
import { TENANT_POLICY_SETTINGS_KEYS } from "../lib/kernel/tenant-policy"
import { claimOf } from "./migration-status"
import { readDeploymentFacts, deployBuildOpen, installParityOpen, installOf, lockDrift, readReleaseEvidence, deriveO3, o3FullOpen, listingMediaPoliciesResolved, ARBITRATION_SUMMARY, censusBlockingGaps, packetStatusResolved, r6AppliedLive, OWNER_ACTION_SHEET } from "./release-rules"
import { providerOfferVerdict, DEFAULT_ESIGN_PROVIDER } from "../lib/integrations/providers/catalog"

const ROOT = process.cwd()
let pass = 0, fail = 0
const fails: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; fails.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
const read = (p: string) => readFileSync(join(ROOT, p), "utf8")
const codeOf = (src: string) => blankStrings(stripComments(src))
function walk(dir: string, keep: (f: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(join(ROOT, dir))) return out
  for (const e of readdirSync(join(ROOT, dir))) {
    if (e === "node_modules" || e.startsWith(".")) continue
    const rel = `${dir}/${e}`
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, keep, out)
    else if (keep(rel)) out.push(rel)
  }
  return out
}
const DOC = "docs/architecture/PRODUCTION-ARCHITECTURE.md"
const doc = existsSync(join(ROOT, DOC)) ? read(DOC) : ""
const envExample = read(".env.example")
const envExampleNames = new Set([...envExample.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]))
const SRC_FILES = [...walk("app", (f) => /\.(ts|tsx)$/.test(f)), ...walk("lib", (f) => /\.(ts|tsx)$/.test(f)), ...walk("components", (f) => /\.(ts|tsx)$/.test(f)), ...walk("hooks", (f) => /\.(ts|tsx)$/.test(f)), "proxy.ts"]
const STRIPPED = new Map<string, string>()
for (const f of SRC_FILES) STRIPPED.set(f, stripComments(read(f)))
/** env names a source READS (process.env.X / process.env["X"]) — comment-stripped, string text intact for the bracket form. */
function envReads(stripped: string): Set<string> {
  const s = new Set<string>()
  for (const m of stripped.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)|process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g)) s.add(m[1] ?? m[2])
  return s
}
const ALL_READS = new Set<string>()
for (const s of STRIPPED.values()) for (const n of envReads(s)) ALL_READS.add(n)

// ── C · CRONS ────────────────────────────────────────────────────────────────
console.log("\n[C · crons — one platform schedule, every registry path routed + owned]")
const vercel = JSON.parse(read("vercel.json")) as { crons?: Array<{ path: string; schedule: string }>; buildCommand?: string }
check("C1 vercel.json schedules exactly the dispatcher", (vercel.crons ?? []).length === 1 && vercel.crons![0].path === "/api/cron/dispatch", JSON.stringify(vercel.crons))
check("C2 the dispatcher gates on verifyCronAuth before dispatching", /verifyCronAuth\(/.test(codeOf(read("app/api/cron/dispatch/route.ts"))))
const cronBase = (p: string) => p.split("?")[0]
function unownedCrons(registry: Array<{ path: string }>, owners: Record<string, unknown>): string[] {
  return [...new Set(registry.map((e) => cronBase(e.path)))].filter((p) => !owners[p])
}
function unroutedCrons(registry: Array<{ path: string }>): string[] {
  return [...new Set(registry.map((e) => cronBase(e.path)))].filter((p) => !existsSync(join(ROOT, "app" + p, "route.ts")))
}
const unowned = unownedCrons(CRON_REGISTRY, CRON_MANAGER)
const unrouted = unroutedCrons(CRON_REGISTRY)
check(`C3 every CRON_REGISTRY path (${new Set(CRON_REGISTRY.map((e) => cronBase(e.path))).size} distinct) has a CRON_MANAGER owner`, unowned.length === 0, unowned.join(", "))
check("C4 every CRON_REGISTRY path resolves to an app route file", unrouted.length === 0, unrouted.join(", "))
check("C5 POSITIVE CONTROL — an unowned, unrouted specimen path is caught by both finders",
  unownedCrons([{ path: "/api/cron/__specimen__" }], CRON_MANAGER).length === 1 && unroutedCrons([{ path: "/api/cron/__specimen__" }]).length === 1)

// ── E · ENV ──────────────────────────────────────────────────────────────────
console.log("\n[E · env — core vars read, documented, and their fail-closed behaviour named]")
/** The platform cannot serve a request safely without these; each one's
 *  fail-closed reader is cited in the doc's env table. */
const CORE_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET", "SECRETS_ENCRYPTION_KEY", "INTERNAL_API_SECRET", "STRIPE_SECRET_KEY",
  "AI_GATEWAY_API_KEY", "NEXT_PUBLIC_APP_URL",
] as const
const docEnvRows = new Set([...doc.matchAll(/^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|/gm)].map((m) => m[1]))
check("E1 every CORE env var is READ in code (a stale name cannot sit in the list)", CORE_ENV.every((n) => ALL_READS.has(n)), CORE_ENV.filter((n) => !ALL_READS.has(n)).join(", "))
check("E2 every CORE env var is written in .env.example", CORE_ENV.every((n) => envExampleNames.has(n)), CORE_ENV.filter((n) => !envExampleNames.has(n)).join(", "))
check("E3 every CORE env var is a row of the doc's env table", CORE_ENV.every((n) => docEnvRows.has(n)), CORE_ENV.filter((n) => !docEnvRows.has(n)).join(", "))
const webhookEnv = [...new Set(WEBHOOK_CONTRACT.flatMap((e) => e.secretEnv))]
const undocWebhookEnv = webhookEnv.filter((n) => !envExampleNames.has(n))
check(`E4 every WEBHOOK_CONTRACT secret env (${webhookEnv.length}) is written in .env.example`, undocWebhookEnv.length === 0, undocWebhookEnv.join(", "))
check("E5 POSITIVE CONTROL — a specimen name is absent from all three places", !ALL_READS.has("__SPECIMEN_ENV__") && !envExampleNames.has("__SPECIMEN_ENV__") && !docEnvRows.has("__SPECIMEN_ENV__"))

// ── N · NEXT_PUBLIC ──────────────────────────────────────────────────────────
console.log("\n[N · NEXT_PUBLIC census — nothing secret-shaped is inlined into a client bundle]")
const SECRET_SHAPE = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|PASSWD|TOKEN|CREDENTIAL|_KEY)$|_KEY_|SECRET_/
/** Public-by-design names that match the shape. Each reason must stay true. */
const PUBLIC_BY_DESIGN: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "the anon key is public by Supabase's design; every row it can reach is RLS-bound",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "a Stripe publishable key is browser-safe by design (pk_…)",
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "a Maps JavaScript API key is a browser key; restrict it by HTTP referrer in the Google console (runbook)",
  NEXT_PUBLIC_GOOGLE_MAPS_KEY: "deprecated alias of NEXT_PUBLIC_GOOGLE_MAPS_API_KEY (lib/env/aliases.ts) — same browser key",
  NEXT_PUBLIC_DEMO_PASSWORD: "demo sign-in is hard-gated OFF on the production deployment (app/constants/auth.ts DEMO_CONFIG.ENABLED requires VERCEL_ENV !== 'production')",
}
function secretShapedPublic(names: Iterable<string>): string[] {
  return [...names].filter((n) => n.startsWith("NEXT_PUBLIC_") && SECRET_SHAPE.test(n) && !PUBLIC_BY_DESIGN[n])
}
const publicNames = new Set<string>([...ALL_READS].filter((n) => n.startsWith("NEXT_PUBLIC_")))
for (const n of envExampleNames) if (n.startsWith("NEXT_PUBLIC_")) publicNames.add(n)
const leaked = secretShapedPublic(publicNames)
console.log(`    census: ${publicNames.size} NEXT_PUBLIC_* names (code reads ∪ .env.example), ${Object.keys(PUBLIC_BY_DESIGN).length} classified public-by-design`)
check("N1 no secret-shaped NEXT_PUBLIC_* name outside the classified public keys", leaked.length === 0, leaked.join(", "))
check("N2 POSITIVE CONTROL — NEXT_PUBLIC_OPENAI_API_KEY / _INTERNAL_API_SECRET / _SERVICE_ROLE_KEY are caught",
  secretShapedPublic(["NEXT_PUBLIC_OPENAI_API_KEY", "NEXT_PUBLIC_INTERNAL_API_SECRET", "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"]).length === 3)
check("N3 NEGATIVE CONTROL — a plain URL name is not secret-shaped", secretShapedPublic(["NEXT_PUBLIC_APP_URL"]).length === 0)
const staleClassified = Object.keys(PUBLIC_BY_DESIGN).filter((n) => !publicNames.has(n))
check("N4 every classified public key is still read or documented (no stale exemption)", staleClassified.length === 0, staleClassified.join(", "))
const SERVER_ONLY_OK = new Set(["NODE_ENV"])
function clientEnvLeaks(src: string): string[] {
  const stripped = stripComments(src)
  if (!/^\s*["']use client["']/.test(stripped)) return []
  return [...envReads(stripped)].filter((n) => !n.startsWith("NEXT_PUBLIC_") && !SERVER_ONLY_OK.has(n))
}
const clientLeaks: string[] = []
for (const f of SRC_FILES) { const l = clientEnvLeaks(read(f)); if (l.length) clientLeaks.push(`${f}: ${l.join(",")}`) }
check("N5 no \"use client\" module reads a non-public env var", clientLeaks.length === 0, clientLeaks.join(" | "))
check("N6 POSITIVE CONTROL — a client specimen reading CRON_SECRET is caught; the same read in a comment is not",
  clientEnvLeaks(`"use client"\nconst s = process.env.CRON_SECRET`).length === 1 && clientEnvLeaks(`"use client"\n// process.env.CRON_SECRET`).length === 0)

// ── W · WEBHOOKS ─────────────────────────────────────────────────────────────
console.log("\n[W · webhook signature census — every inbound door verifies its caller]")
const UNVERIFIED_SCHEMES = new Set(["none", "hub-verify-token-only"])
function unverifiedWebhooks(entries: Array<Pick<WebhookContractEntry, "path" | "scheme" | "secretEnv" | "implementedIn">>): string[] {
  return entries.filter((e) => UNVERIFIED_SCHEMES.has(e.scheme) || (e.secretEnv.length === 0 && (e.implementedIn ?? []).length === 0)).map((e) => `${e.path} (${e.scheme})`)
}
const byScheme = new Map<string, number>()
for (const e of WEBHOOK_CONTRACT) byScheme.set(e.scheme, (byScheme.get(e.scheme) ?? 0) + 1)
console.log(`    census: ${WEBHOOK_CONTRACT.length} contracted doors — ${[...byScheme].map(([k, v]) => `${k} ${v}`).join(", ")}`)
const unverified = unverifiedWebhooks(WEBHOOK_CONTRACT)
check("W1 no contracted webhook is unverified or secretless", unverified.length === 0, unverified.join(", "))
check("W2 POSITIVE CONTROL — a 'none' door and a secretless signature door are both caught",
  unverifiedWebhooks([{ path: "/x", scheme: "none", secretEnv: ["X"] }, { path: "/y", scheme: "hmac-sha256", secretEnv: [] }]).length === 2)
/** PURE — timingSafeEqual calls with no length guard / try just before them: on unequal lengths it THROWS,
 *  so a forged signature answers 500 instead of 401 (wave-138 R-4 class; 139G). */
function unguardedTimingSafe(src: string): number {
  const code = blankStrings(stripComments(src))
  let n = 0
  for (const m of code.matchAll(/\btimingSafeEqual\s*\(/g)) {
    const before = code.slice(Math.max(0, m.index! - 240), m.index!)
    if (!/\.length\s*[!=]==?|\btry\s*\{/.test(before)) n++
  }
  return n
}
const webhookCodeFiles = [...new Set(WEBHOOK_CONTRACT.flatMap((e) => [e.routeFile, ...(e.implementedIn ?? [])]))].filter((f) => existsSync(join(ROOT, f)))
const unguardedCompare = webhookCodeFiles.filter((f) => unguardedTimingSafe(read(f)) > 0)
check(`W4 no contracted webhook module (${webhookCodeFiles.length}) calls timingSafeEqual without a length guard (unequal lengths throw → 500, not 401)`, unguardedCompare.length === 0, unguardedCompare.join(", "))
check("W5 POSITIVE CONTROL — the pre-139G whisper-bridge compare is caught; a length-guarded one is not",
  unguardedTimingSafe(`function v(e: string, s: string) { const x = 1\n  return crypto.timingSafeEqual(Buffer.from(e), Buffer.from(s)) }`) === 1 &&
  unguardedTimingSafe(`function v(a: Buffer, b: Buffer) { return a.length === b.length && timingSafeEqual(a, b) }`) === 0)
check("W3 every contracted routeFile exists",WEBHOOK_CONTRACT.every((e) => existsSync(join(ROOT, e.routeFile))), WEBHOOK_CONTRACT.filter((e) => !existsSync(join(ROOT, e.routeFile))).map((e) => e.routeFile).join(", "))

// ── P · PUBLIC WRITES ────────────────────────────────────────────────────────
console.log("\n[P · public write census — not session-gated by the proxy ⇒ gated, throttled or classified]")
/** Gate idioms, read from stripped code (a tombstone naming one is not a gate). */
const GATE = /\b(requireAuth|requireUser|requireCallerTenant|requireContactAccess|require[A-Z]\w*Actor|require[A-Z]\w*Access|requireSuperadminAuth|requirePlatformStaffAuth|get(?:Staff)?AgentContext|resolveWriteContextForTenant|requireStaffWriteContextForTenant|resolveWriteContext|verifyCronAuth|serveDomainApi|resolveAgenticCaller|resolveExternalPartnerIdentity|auth\.getUser)\s*\(|INTERNAL_API_SECRET|RELAY_SHARED_SECRET/
// decidePublicDoor (lib/security/public-rate-limit.ts, wave 155 lane 155R18) calls checkPublicRateLimit FIRST and then reads the tenant's own opt-in.
const THROTTLE = /\b(?:checkPublicRateLimit|decidePublicDoor)\s*\(/
const contracted = new Set(WEBHOOK_CONTRACT.map((e) => e.routeFile))
/** Ungated, unthrottled writers that are acceptable as they stand — each with its reason. */
const PUBLIC_WRITE_CLASSIFIED: Record<string, string> = {
  "app/api/auth/reset-password/route.ts": "Supabase Auth applies its own per-address recovery-email rate limit (P2: an app-side throttle is still open)",
  "app/api/blog/track-view/route.ts": "anonymous view counter (hashed IP de-dupe), no contact write, no spend (P2: throttle open)",
  "app/api/blog/track-share/route.ts": "anonymous share counter, no contact write, no spend (P2: throttle open)",
  "app/api/track/dwell/route.ts": "dwell beacon on an existing visitor session, constant answer, no contact write (P2: throttle open)",
  "app/api/embed/session/route.ts": "origin allow-list + checkUsageCap bound the tenant's media spend (P2: a per-IP throttle is open)",
  "app/api/embed/session/end/route.ts": "closes a session the server issued; no create, no spend",
  "app/api/embed/session/heartbeat/route.ts": "touches a session the server issued; no create, no spend",
  "app/api/widget/capture-lead/route.ts": "server-issued widget_session_token (minted by the throttled /api/widget/session)",
  "app/api/widget/intake/route.ts": "server-issued widget_session_token (minted by the throttled /api/widget/session)",
  "app/api/widget/live-agent-request/route.ts": "server-issued widget_session_token (minted by the throttled /api/widget/session)",
  "app/api/workflow/buyer-intake/submit/route.ts": "single-use intake token the OS authored",
  "app/api/workflow/buyer-intake/upload/route.ts": "single-use intake token the OS authored",
  "app/api/live-agent/simli-turn/route.ts": "resolveOpenSimliSession — a live session the server opened",
  "app/api/showings/feedback/[token]/route.ts": "feedback token the OS authored into the link",
  "app/api/portal/messages/send/route.ts": "delegates to the sendPortalMessage server action, which gates on the portal session",
  "app/api/did/custom-llm/route.ts": "D-ID custom-LLM door: bearer secret checked inside (sessionless provider door)",
  "app/api/agent-assistant/tool-call/route.ts": "ElevenLabs tool webhook: per-session signed token checked inside",
  "app/api/workflow/trigger/route.ts": "Authorization: Bearer secret compared timing-safe (platform secret or a tenant webhook subscription's signing secret)",
}
function needsClassification(file: string, src: string): boolean {
  const code = stripComments(src)
  if (!/export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b|export\s+const\s+(POST|PUT|PATCH|DELETE)\b/.test(code)) return false
  if (contracted.has(file)) return false
  return !GATE.test(code) && !THROTTLE.test(code)
}
const routeFiles = walk("app/api", (f) => f.endsWith("/route.ts"))
const exposed = routeFiles.filter((f) => classifyProxyPath("/" + f.replace(/^app\//, "").replace(/\/route\.ts$/, "")) !== "protected")
const unclassified = exposed.filter((f) => needsClassification(f, read(f)) && !PUBLIC_WRITE_CLASSIFIED[f])
const throttled = exposed.filter((f) => THROTTLE.test(stripComments(read(f))))
console.log(`    census: ${routeFiles.length} api routes, ${exposed.length} not session-gated by the proxy, ${throttled.length} throttled, ${Object.keys(PUBLIC_WRITE_CLASSIFIED).length} classified`)
check("P1 every exposed writer route is gated, throttled, signature-contracted or classified", unclassified.length === 0, unclassified.join(", "))
const staleWrite = Object.keys(PUBLIC_WRITE_CLASSIFIED).filter((f) => !existsSync(join(ROOT, f)))
check("P2 every classified route still exists", staleWrite.length === 0, staleWrite.join(", "))
const contractedButClassified = Object.keys(PUBLIC_WRITE_CLASSIFIED).filter((f) => contracted.has(f))
check("P2b no classified route is ALSO a WEBHOOK_CONTRACT row (the contract is its gate — the exemption is stale; 139G closed R-4 this way)", contractedButClassified.length === 0, contractedButClassified.join(", "))
check("P2c the twiml whisper bridge is a contracted Twilio-signed door (wave-138 R-4)", WEBHOOK_CONTRACT.some((e) => e.routeFile === "app/api/twiml/whisper-bridge/route.ts" && e.scheme === "twilio-url-hmac-sha1"))
check("P3 POSITIVE CONTROL — an ungated POST specimen is caught; a throttled one and a commented-out gate behave",
  needsClassification("app/api/__specimen__/route.ts", "export async function POST() { return 1 }") &&
  !needsClassification("app/api/__specimen__/route.ts", "export async function POST() { checkPublicRateLimit('s','k',{limit:1,windowMs:1}) }") &&
  needsClassification("app/api/__specimen__/route.ts", "// requireAuth(req)\nexport async function POST() { return 1 }"))
const LANE_THROTTLED = ["app/api/forms/submit/route.ts", "app/api/open-house/attend/route.ts", "app/api/qr/submit/route.ts", "app/api/embed/capture/route.ts", "app/api/lead-magnets/submissions/route.ts", "app/api/track/identify/route.ts"]
check("P4 the contact-creating public intake doors are throttled (138F P1 fix)", LANE_THROTTLED.every((f) => THROTTLE.test(stripComments(read(f)))), LANE_THROTTLED.filter((f) => !THROTTLE.test(stripComments(read(f)))).join(", "))

// ── R · RLS ──────────────────────────────────────────────────────────────────
console.log("\n[R · RLS — blind spot published, survivors held]")
const snapshot = read("scripts/schema-snapshot.ts")
console.log("    BLIND SPOT: scripts/schema-snapshot.ts / live-tables.ts carry no rls flag, so CI cannot census RLS. The live census is in the doc (read-only query) and the live backstop is the ensure_rls event trigger.")
check("R1 the cache really carries no rls flag (if one appears, this layer must start reading it)", !/rls_enabled|relrowsecurity/.test(snapshot))
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> }
check("R2 the RLS survivors stay registered (test:rls-public-grant, test:rls-anon-escape)", !!pkg.scripts["test:rls-public-grant"] && !!pkg.scripts["test:rls-anon-escape"])
check("R3 the doc names the live RLS backstop (ensure_rls → rls_auto_enable)", /ensure_rls/.test(doc) && /rls_auto_enable/.test(doc))

// ── H · BUILD HEAP ───────────────────────────────────────────────────────────
console.log("\n[H · build heap — the doc carries the numbers the config carries]")
const vercelHeap = (vercel.buildCommand ?? "").match(/max-old-space-size=(\d+)/)?.[1]
const buildYml = read(".github/workflows/build.yml")
const ciHeap = buildYml.match(/BUILD_HEAP_MB \|\| '(\d+)'/)?.[1]
check("H1 vercel.json's buildCommand sets an explicit heap", !!vercelHeap)
check("H2 build.yml declares the CI build heap default", !!ciHeap)
check("H3 the doc states both heap numbers", !!vercelHeap && !!ciHeap && doc.includes(vercelHeap) && doc.includes(ciHeap), `vercel=${vercelHeap} ci=${ciHeap}`)

// ── D · DOC ──────────────────────────────────────────────────────────────────
console.log("\n[D · design doc — exists, linked from the constitution, cites real files]")
check("D1 the production architecture doc exists", doc.length > 0)
check("D2 the constitution links it", read("docs/architecture/OS-CONSTITUTION.md").includes("PRODUCTION-ARCHITECTURE.md"))
const cites = [...doc.matchAll(/`((?:lib|app|scripts|supabase|docs|\.github)\/[A-Za-z0-9_./\[\]-]+\.(?:ts|tsx|sql|md|yml|json))(?::(\d+))?`/g)]
const badCites = cites.filter(([, f, line]) => {
  if (!existsSync(join(ROOT, f))) return true
  return !!line && Number(line) > read(f).split("\n").length
}).map(([, f, l]) => `${f}${l ? ":" + l : ""}`)
check(`D3 every file:line the doc cites exists (${cites.length} citations)`, cites.length > 0 && badCites.length === 0, [...new Set(badCites)].join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 139 (lane 139G) — INTEGRATION CLOSURE CENSUSES. Each one derives its
// population from the code (never a pinned list), publishes its exceptions with
// reasons, fails on a STALE exception, and proves its finder bites (positive control).
// Corpus: runtimeFiles() (scripts/runtime-roots.ts — every directory that ships).
// ═════════════════════════════════════════════════════════════════════════════
const RUNTIME = runtimeFiles().map((f) => f.replace(/^\.\//, ""))
const RT = new Map<string, { bc: string; bs: string }>()
for (const f of RUNTIME) { const raw = read(f); RT.set(f, { bc: blankComments(raw), bs: blankStrings(raw) }) }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// ── K · POLICY KEYS × READERS ────────────────────────────────────────────────
console.log("\n[K · policy-key reader census — every TENANT_POLICY_SETTINGS_KEYS key has a consuming reader]")
/** The policy plumbing reads EVERY key generically (constitution, history, merge) — not a consumer. */
const POLICY_PLUMBING = new Set(["lib/kernel/tenant-policy.ts", "lib/settings/brokerage-settings-merge.ts"])
/** [start, end) spans of every `mergeBrokerageSettings(…)` call — a read INSIDE one is the writer's
 *  read-modify-write, not a consumer. Paren-matched on string-blanked code (offsets aligned). */
function mergeSpans(bs: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const m of bs.matchAll(/\bmergeBrokerageSettings\s*\(/g)) {
    let depth = 0
    for (let i = m.index! + m[0].length - 1; i < bs.length; i++) {
      if (bs[i] === "(") depth++
      else if (bs[i] === ")" && --depth === 0) { out.push([m.index!, i + 1]); break }
    }
  }
  return out
}
/** Offsets where `key` is READ: `.key` / `?.key` (code, not a call), `x["key"]`, `x[CONST]` (CONST = "key")
 *  — an element access follows an expression (`ident`, `)`, `]`, `?.`), so a computed object-literal WRITE
 *  `{ [CONST]: v }` (after `{` or `,`) is not one — outside every mergeBrokerageSettings call. */
function policyKeyReads(text: { bc: string; bs: string }, key: string, consts: string[]): number[] {
  const hits: number[] = []
  const ELEM = `(?:[\\w)\\]]|\\?\\.)\\s*\\[\\s*`
  for (const m of text.bs.matchAll(new RegExp(`(?:\\?\\.|\\.)\\s*${esc(key)}\\b(?!\\s*\\()`, "g"))) hits.push(m.index!)
  for (const m of text.bc.matchAll(new RegExp(`${ELEM}["'\`]${esc(key)}["'\`]\\s*\\]`, "g"))) hits.push(m.index!)
  if (consts.length) for (const m of text.bs.matchAll(new RegExp(`${ELEM}(?:${consts.map(esc).join("|")})\\s*\\]`, "g"))) hits.push(m.index!)
  const spans = mergeSpans(text.bs)
  return hits.filter((i) => !spans.some(([a, b]) => i >= a && i < b))
}
const SPEC_W = `// settings.spec_key\nawait mergeBrokerageSettings(svc, id, (s) => { const prev = s.spec_key; return { spec_key: prev, [SPEC_KEY]: 1 } })\nconst w = { spec_key: 1, [SPEC_KEY]: 2 }\nconst msg = "settings.spec_key"\n`
const SPEC_R = `const v = settings.spec_key\nconst u = s ? (settings as Record<string, any>)[SPEC_KEY] : null\n`
const policyKeys = Object.keys(TENANT_POLICY_SETTINGS_KEYS)
const keyConsts = new Map<string, string[]>()
for (const t of RT.values()) for (const m of t.bc.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*(?::\s*\w+\s*)?=\s*["']([a-z][a-z0-9_]*)["']/g)) {
  if (policyKeys.includes(m[2])) keyConsts.set(m[2], [...new Set([...(keyConsts.get(m[2]) ?? []), m[1]])])
}
/** A CONSUMER reader is a .ts module (a service, action, route or cron); a .tsx-only reader is DISPLAY. */
function policyReaders(key: string): { consumers: string[]; display: string[] } {
  const consumers: string[] = [], display: string[] = []
  for (const [f, t] of RT) {
    if (POLICY_PLUMBING.has(f)) continue
    if (policyKeyReads(t, key, keyConsts.get(key) ?? []).length === 0) continue
    ;(f.endsWith(".tsx") ? display : consumers).push(f)
  }
  return { consumers, display }
}
/** Keys whose readers are DISPLAY-ONLY or absent, accepted with a reason that names the finding. */
const POLICY_KEY_EXCEPTIONS: Record<string, string> = {
  // direct_mail_sender_address (wave 151, lane 151H + integrator): the policy VALUE is the approved sender-address ROW and its
  // store is the direct_mail_sender_addresses TABLE (TENANT_POLICY_SETTINGS_KEYS.store), not brokerage_settings.settings — so
  // no `.direct_mail_sender_address` read can exist. The CONSUMER is the dispatcher's resolver, which reads the table itself
  // (lib/direct-mail/piece-type.ts resolveTenantSenderAddress → lib/providers/mailing-cass-gate.ts decideSenderAddress, proven
  // by test:direct-mail-rendering); the version chain is the LAW-5 evidence of who approved which address (loadPolicyHistory).
  direct_mail_sender_address: "store is the direct_mail_sender_addresses table; consumer = piece-type.ts resolveTenantSenderAddress (table read); the chain is evidence",
  // vendor_tier_pricing: FINDING P1 (139G) CLOSED by wave 140J — the vendor checkout
  // (app/actions/vendor-billing.ts createVendorSubscriptionCheckout) now resolves the
  // administered override through resolveTierPrice and refuses an unset price
  // (price_not_configured); the key has a consuming reader, so K2 retires the exception.
}
const policyCensus = policyKeys.map((k) => ({ key: k, ...policyReaders(k) }))
const unread = policyCensus.filter((r) => r.consumers.length === 0 && !POLICY_KEY_EXCEPTIONS[r.key])
console.log(`    census: ${policyKeys.length} settings policy keys; ${policyCensus.filter((r) => r.consumers.length).length} with a consuming reader, ${policyCensus.filter((r) => !r.consumers.length && r.display.length).length} display-only, ${policyCensus.filter((r) => !r.consumers.length && !r.display.length).length} unread; ${Object.keys(POLICY_KEY_EXCEPTIONS).length} excepted`)
for (const r of policyCensus) console.log(`      ${r.key}: ${r.consumers.length} consumer(s)${r.consumers.length ? ` e.g. ${r.consumers[0]}` : ""}${r.display.length ? `, ${r.display.length} display` : ""}`)
check("K1 every TENANT_POLICY_SETTINGS_KEYS key has a consuming (non-display, non-plumbing, non-writer) reader", unread.length === 0, unread.map((r) => r.key).join(", "))
const stalePolicyEx = Object.keys(POLICY_KEY_EXCEPTIONS).filter((k) => !policyKeys.includes(k) || policyCensus.find((r) => r.key === k)!.consumers.length > 0)
check("K2 no stale policy exception (excepted key still registered AND still lacks a consumer)", stalePolicyEx.length === 0, stalePolicyEx.join(", "))
check("K3 POSITIVE CONTROL — a writer-only read (inside mergeBrokerageSettings), an object-literal write and a comment are NOT reads; a consumer read and a [CONST] read ARE",
  policyKeyReads({ bc: blankComments(SPEC_W), bs: blankStrings(SPEC_W) }, "spec_key", ["SPEC_KEY"]).length === 0 &&
  policyKeyReads({ bc: blankComments(SPEC_R), bs: blankStrings(SPEC_R) }, "spec_key", ["SPEC_KEY"]).length === 2)

// ── M · MIGRATION RUNTIME USAGE ──────────────────────────────────────────────
console.log("\n[M · migration runtime census — every table/column added in the closure window is read or written by runtime code]")
/** The census window opens at m697 (wave 101's first schema, the start of the waves this closure audits)
 *  and has NO upper bound: every later migration is in it the moment its file lands. */
const MIGRATION_WINDOW_FLOOR = 697
interface MigrationAdds { file: string; tables: string[]; columns: Array<{ table: string; column: string }>; dropped: string[] }
/** PURE — tables created, columns added and tables dropped by one migration's SQL (SQL `--` comments removed). */
function parseMigrationAdds(file: string, sql: string): MigrationAdds {
  // Dollar-quoted bodies (functions / DO blocks) and '…' literals are DATA, not DDL — m752's event-trigger body
  // carries the text 'CREATE TABLE AS', which a bare scan read as a table named "as". Blank them first.
  // ORDER (CLAUDE.md §2): line comments FIRST — an apostrophe in a comment would otherwise open a "string"
  // that swallows real DDL — then dollar bodies, then literals.
  const code = sql.split("\n").map((l) => { const i = l.indexOf("--"); return i >= 0 ? l.slice(0, i) : l }).join("\n")
    .replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, " ").replace(/'(?:[^']|'')*'/g, "''")
  const out: MigrationAdds = { file, tables: [], columns: [], dropped: [] }
  for (const stmt of code.split(";")) {
    const ct = stmt.match(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?(\w+)"?/i)
    if (ct) out.tables.push(ct[1].toLowerCase())
    const at = stmt.match(/\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?(\w+)"?/i)
    if (at) for (const c of stmt.matchAll(/\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi)) out.columns.push({ table: at[1].toLowerCase(), column: c[1].toLowerCase() })
    const dt = stmt.match(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?(\w+)"?/i)
    if (dt) out.dropped.push(dt[1].toLowerCase())
  }
  return out
}
const MIG_DIR = "supabase/migrations"
const windowFiles = readdirSync(join(ROOT, MIG_DIR)).filter((f) => f.endsWith(".sql") && Number(f.match(/^m(\d+)/)?.[1] ?? -1) >= MIGRATION_WINDOW_FLOOR).sort()
const adds = windowFiles.map((f) => parseMigrationAdds(f, read(`${MIG_DIR}/${f}`)))
const droppedInWindow = new Set(adds.flatMap((a) => a.dropped))
const liveSet = new Set(LIVE_TABLES)
const windowTables = [...new Set(adds.flatMap((a) => a.tables))].filter((t) => !droppedInWindow.has(t))
const windowColumns = adds.flatMap((a) => a.columns.map((c) => ({ ...c, file: a.file }))).filter((c) => !windowTables.includes(c.table) && !droppedInWindow.has(c.table))
/** Runtime files whose code names the table as a string literal (`.from("t")`, `table: "t"`). */
function tableUsers(table: string, corpus: Map<string, { bc: string }> = RT): string[] {
  const re = new RegExp(`["'\`]${esc(table)}["'\`]`)
  return [...corpus].filter(([, t]) => re.test(t.bc)).map(([f]) => f)
}
/** Runtime files whose code (comments blanked, strings intact — a select list is a string) names the column. */
function columnUsers(column: string, corpus: Map<string, { bc: string }> = RT): string[] {
  const re = new RegExp(`\\b${esc(column)}\\b`)
  return [...corpus].filter(([, t]) => re.test(t.bc)).map(([f]) => f)
}
/** Added but deliberately without a runtime reader/writer — each with its reason. */
const MIGRATION_RUNTIME_EXCEPTIONS: Record<string, string> = {
  // Wave 159, lane 159B. m1347 is an OWNER SQL PACKET and is NOT APPLIED.
  // Each column below is written only by the BEFORE INSERT trigger platform_suppression_list_origin_stamp. CLAUDE.md §3 says a
  // column written only by a trigger reads as writerless without being writerless.
  // Runtime code must NOT name these columns before the owner applies the packet and the integrator regenerates
  // scripts/schema-snapshot.ts; scripts/wave159-b-guard.ts §B refuses it. The column is evidence the owner reads by SQL.
  // These entries retire themselves: once a reader names the column, M3 flags the entry as stale and it must be deleted.
  "platform_suppression_list.origin_brokerage_id": "wave 159 lane 159B — m1347 OWNER SQL PACKET, NOT APPLIED: the opt-out's immutable origin tenant, stamped by trigger; no code may name it before the owner applies it and the caches are regenerated",
  "platform_suppression_list.origin_recorded_at": "wave 159 lane 159B — m1347 OWNER SQL PACKET, NOT APPLIED: when the origin was stamped, by trigger; no code may name it before the owner applies it and the caches are regenerated",
  // Wave 159 round QZ, lane QM2. m1510 is an OWNER SQL PACKET and is NOT APPLIED. This table is the packet's ROLLBACK EVIDENCE:
  // the roster rows it ended, each with its previous effective_to. Row security is on, it has no policy, and anon and
  // authenticated hold no privilege; the owner reads it by SQL and drops it once satisfied (the packet's RETIRING section). The
  // packet rules forbid code naming a table a packet creates, so it has no runtime reader by design. When the owner's DROP lands
  // as a migration the table leaves the window, M3 flags this entry as stale, and it must be deleted.
  "team_members_ended_by_m1510": "wave 159 round QZ lane QM2 — m1510 OWNER SQL PACKET, NOT APPLIED: the packet's service-only rollback evidence (the roster rows it ended, with their previous end date); the owner reads it by SQL and drops it; no code may name it",
  // Wave 159 round QZ, lane YI. m1600 is an OWNER SQL PACKET, APPLIED 2026-12-27 (ledger 20261227171523). This table is the
  // packet's ROLLBACK EVIDENCE, exactly as m1510's above: every listing the backfill moved, with its old status, stage and
  // updated_at, the deal and the event id (1 row live). Row security on, no policy, no anon / authenticated privilege; the owner
  // reads it by SQL (its AFTER readback) and drops it once satisfied (the packet's ROLLBACK keeps the rows of listings that moved
  // on). No code names it by design. When the owner's DROP lands as a migration the table leaves the window, M3 flags this
  // entry as stale, and it must be deleted.
  "listings_moved_by_m1600": "wave 159 round QZ lane YI — m1600 OWNER SQL PACKET, APPLIED 2026-12-27: the backfill's service-only rollback evidence (the listings it moved to pending, with what they held before); the owner reads it by SQL and drops it; no code may name it",
}
const tableUse = new Map(windowTables.map((t) => [t, tableUsers(t)]))
const unusedTables = windowTables.filter((t) => tableUse.get(t)!.length === 0 && !MIGRATION_RUNTIME_EXCEPTIONS[t])
const unusedColumns = windowColumns.filter((c) => columnUsers(c.column).length === 0 && !MIGRATION_RUNTIME_EXCEPTIONS[`${c.table}.${c.column}`])
const fileOnly = windowTables.filter((t) => !liveSet.has(t))
console.log(`    census: ${windowFiles.length} migrations ≥ m${MIGRATION_WINDOW_FLOOR} → ${windowTables.length} tables created, ${windowColumns.length} columns added to older tables; ${fileOnly.length} created-in-file but not live (${fileOnly.join(", ") || "none"})`)
console.log("    BLIND SPOT: a column whose name is generic (subject, purpose, brand…) counts as used wherever that word is code; only an ABSENT name is a proof of no use.")
/** Narrower, published (not failed): columns never named in a file that also names their table — a row
 *  helper can carry a column away from its `.from()`, so this is a reading list, not a verdict. */
const tableUsersOnce = new Map<string, Set<string>>()
const usersOfTable = (t: string) => { if (!tableUsersOnce.has(t)) tableUsersOnce.set(t, new Set(tableUsers(t))); return tableUsersOnce.get(t)! }
const notColocated = windowColumns.filter((c) => { const own = usersOfTable(c.table); const withTable = new Map([...RT].filter(([f]) => own.has(f))); return withTable.size > 0 && columnUsers(c.column, withTable).length === 0 })
console.log(`    co-location: ${windowColumns.length - notColocated.length}/${windowColumns.length} added columns are named in a file that also names their table${notColocated.length ? `; not co-located: ${notColocated.map((c) => `${c.table}.${c.column}`).join(", ")}` : ""}`)
check("M1 every table created in the window is read or written by runtime code", unusedTables.length === 0, unusedTables.join(", "))
check("M2 every column added in the window to an older table is named by runtime code", unusedColumns.length === 0, unusedColumns.map((c) => `${c.table}.${c.column} (${c.file})`).join(", "))
const staleMigEx = Object.keys(MIGRATION_RUNTIME_EXCEPTIONS).filter((k) => k.includes(".") ? !windowColumns.some((c) => `${c.table}.${c.column}` === k) || columnUsers(k.split(".")[1]).length > 0 : !windowTables.includes(k) || tableUse.get(k)!.length > 0)
check("M3 no stale migration exception", staleMigEx.length === 0, staleMigEx.join(", "))
const specMig = parseMigrationAdds("m999-spec.sql", "-- CREATE TABLE public.commented_out (id int);\nCREATE TABLE IF NOT EXISTS public.spec_tbl (id int);\nALTER TABLE public.old_tbl\n  ADD COLUMN IF NOT EXISTS spec_col text,\n  ADD COLUMN other_col int;\n")
const specCorpus = new Map([["lib/spec.ts", { bc: blankComments(`// .from("spec_tbl") spec_col\nexport const x = 1`) }]])
check("M4 POSITIVE CONTROL — the parser finds the created table + both added columns (not the commented one); a table/column named only in a comment is UNUSED",
  specMig.tables.join() === "spec_tbl" && specMig.columns.map((c) => `${c.table}.${c.column}`).join() === "old_tbl.spec_col,old_tbl.other_col" &&
  tableUsers("spec_tbl", specCorpus).length === 0 && columnUsers("spec_col", specCorpus).length === 0 &&
  tableUsers("spec_tbl", new Map([["lib/s.ts", { bc: `svc.from("spec_tbl")` }]])).length === 1)

// ── U · USER DOORS ───────────────────────────────────────────────────────────
console.log("\n[U · user-door census — every window table a capability persists to is reachable from a page a user can open]")
/** Door entries: every app/** page (test:orphan-routes holds each one LINKED from a nav surface or a
 *  named external source) and, transitively, every app/api route a reachable module fetches by path. */
function makeResolver() {
  const tryF = (p: string): string | null => {
    for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`]) if (RT.has(c)) return c
    return null
  }
  return (spec: string, from: string): string | null => {
    if (spec.startsWith("./") || spec.startsWith("../")) return tryF(join(from, "..", spec).replace(/\\/g, "/"))
    if (spec.startsWith("@/components/")) return tryF(`app/components/${spec.slice(13)}`) ?? tryF(spec.slice(2))
    if (spec.startsWith("@/")) return tryF(spec.slice(2))
    return null
  }
}
const resolveSpec = makeResolver()
const edgeCache = new Map<string, string[]>()
function importEdges(f: string): string[] {
  const hit = edgeCache.get(f); if (hit) return hit
  const bc = RT.get(f)?.bc ?? ""
  const out: string[] = []
  for (const m of bc.matchAll(/(?:^|[;\n}])\s*(?:import|export)\s+(type\s+)?(?:[^'"`;]*?\bfrom\s*)?["']([^"']+)["']/g)) { if (!m[1]) { const r = resolveSpec(m[2], f); if (r) out.push(r) } }
  for (const m of bc.matchAll(/\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g)) { const r = resolveSpec(m[1], f); if (r) out.push(r) }
  edgeCache.set(f, out)
  return out
}
const apiRoutes = RUNTIME.filter((f) => /^app\/api\/.+\/route\.ts$/.test(f)).map((f) => {
  const path = "/" + f.replace(/^app\//, "").replace(/\/route\.ts$/, "").split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/")
  const re = new RegExp(`["'\`](?:\\$\\{[^}]*\\})?${path.split("/").map((s) => /^\[.*\]$/.test(s) ? "(?:\\$\\{[^}]*\\}|[^/\"'\`?#]+)" : esc(s)).join("/")}(?:[?"'\`#]|\\$\\{)`)
  return { file: f, re }
})
/** Everything reachable from the doors (pages + fetched api routes), to a fixpoint. */
function doorReach(pages: string[]): Set<string> {
  const seen = new Set<string>(pages); const q = [...pages]; const fetched = new Set<string>()
  for (;;) {
    while (q.length) { const f = q.pop()!; for (const t of importEdges(f)) if (!seen.has(t)) { seen.add(t); q.push(t) } }
    let grew = false
    for (const r of apiRoutes) {
      if (fetched.has(r.file)) continue
      for (const f of seen) if (r.re.test(RT.get(f)!.bc)) { fetched.add(r.file); if (!seen.has(r.file)) { seen.add(r.file); q.push(r.file); grew = true } break }
    }
    if (!grew) return seen
  }
}
const pages = RUNTIME.filter((f) => /^app\/(?!api\/).*\/page\.tsx?$|^app\/page\.tsx?$/.test(f))
const reachable = doorReach(pages)
/** The USER LAYER: page-reachable app/** modules (pages, panels, server actions, UI-fetched api routes) —
 *  never a cron route. Reachability alone is too wide (hub modules put ~95% of lib/ one walk from some page),
 *  so a capability has a DOOR only when its persisting module IS a user-layer module or is imported
 *  DIRECTLY by one (the service a panel/action calls). */
const userLayer = new Set([...reachable].filter((f) => f.startsWith("app/") && !f.startsWith("app/api/cron/")))
/** PURE over its inputs — the door of a capability whose persisting modules are `users`, or null. */
function doorOf(users: string[], ui: Set<string>, edges: (f: string) => string[], fronts: string[] = []): string | null {
  for (const f of users) if (ui.has(f)) return f
  for (const g of ui) { const hit = edges(g).find((t) => users.includes(t)); if (hit) return `${g} → ${hit}` }
  // law 4 (UI → service → domain module): a NAMED kernel front that itself imports the persister, imported directly by
  // a user-layer module. The front is named per table, never discovered — hub over-reach stays excluded.
  for (const front of fronts) {
    const persister = edges(front).find((t) => users.includes(t))
    if (!persister) continue
    for (const g of ui) if (edges(g).includes(front)) return `${g} → ${front} → ${persister}`
  }
  return null
}
/** Window tables with NO user door BY DESIGN — platform/cron-internal evidence or caches, each with its reason. */
const DOORLESS_BY_DESIGN: Record<string, string> = {
  // TOMBSTONE (wave 147, integrator, 2026-10-31): the `movement_source_items` row lane 147I added here (m894: "service-role
  // only — an item digest means nothing to a person") was REMOVED the same wave. Lane 147Z gave the table a transfer class in
  // lib/kernel/brokerage-transfer.ts (a tenant's watcher state moves with the brokerage), so the transfer rail now WRITES it —
  // U2's staleness rule then read the row as a door-less claim about a table with a door, and the rule, not the row, wins.
  // movement_signals and movement_source_polls have their doors (lane 147Z's movement-signals screen + outcome action).
  // The map stays so the next genuinely doorless table has a place to be ruled on: <table>: "<reason, migration, writer>".
}
/** Wave 145 (lane 145I, the one editor of this census this wave): doorless-by-design rulings for tables ANOTHER wave-145
 *  lane's migration adds. While that migration is not in the tree the table is not in the window, so the entry is
 *  PENDING (printed, never stale); the moment the table enters the window the entry becomes an ordinary
 *  DOORLESS_BY_DESIGN row and U2's staleness rule applies to it unchanged (the rule, not the waypoint). */
const DOORLESS_BY_DESIGN_PENDING_LANE: Record<string, { lane: string; reason: string }> = {
  // protected_research_attributes (145F, m864) — REMOVED by lane 147I (wave 147): the exception went stale because the table
  // now HAS its user door — the right-to-know export app/actions/privacy/data-subject-requests.ts:451 through the
  // purpose-gated, ledgered reader lib/enrichment/protected-research-store.ts:246 readProtectedAttributes (lane 147A; owner
  // ruling 2, 2026-10-31, is the research-access decision the entry waited for). U1 now reads that door; U2 failed on the
  // stale row, which is the rule working.
}
/** Landed = the lane's migration put the table in the window AND its runtime code uses it (a migration without its code is
 *  M1's finding, not this ruling's). */
const pendingLanded = (t: string) => windowTables.includes(t) && (tableUse.get(t)?.length ?? 0) > 0
for (const [t, e] of Object.entries(DOORLESS_BY_DESIGN_PENDING_LANE)) if (pendingLanded(t)) DOORLESS_BY_DESIGN[t] = e.reason
console.log(`    pending-lane doorless rulings: ${Object.entries(DOORLESS_BY_DESIGN_PENDING_LANE).map(([t, e]) => `${t} (${e.lane}) ${pendingLanded(t) ? "LANDED — now an ordinary ruling" : windowTables.includes(t) ? "pending: migration present, runtime code not" : "pending: table not in this tree's window"}`).join("; ") || "none"}`)
/** Tables whose persisting module is fronted by a kernel service (wave 142: the forms-submit route stopped importing
 *  lib/kernel/person-identity.ts directly once capture consolidated onto captureFormSubmission → captureContact, so the
 *  identity layer's doors are all one service deep — the contact brief, the CRM command set, the capture pipeline). */
const DOOR_FRONTS: Record<string, string[]> = {
  person_identities: ["lib/contacts/contact-brief.ts", "lib/kernel/crm.ts", "lib/contact-pipeline/contact-capture.ts"],
  person_identity_evidence: ["lib/contacts/contact-brief.ts", "lib/kernel/crm.ts", "lib/contact-pipeline/contact-capture.ts"],
  // wave 145 (lane 145Z; m866, lane 145G contract C4): the humanized final's version ledger is persisted by
  // lib/marketing/humanize-final.ts; a PERSON reaches it through the lead-magnet publish door (app/actions/lead-magnets-actions.ts
  // → publishLeadMagnet records the approved final that went live) — the kernel front named here, never discovered.
  distribution_finals: ["lib/kernel/lead-magnets.ts"],
}
const doors = new Map(windowTables.map((t) => [t, doorOf(tableUse.get(t)!, userLayer, importEdges, DOOR_FRONTS[t] ?? [])]))
const doorless = windowTables.filter((t) => tableUse.get(t)!.length > 0 && !doors.get(t))
const unexplainedDoorless = doorless.filter((t) => !DOORLESS_BY_DESIGN[t])
console.log(`    census: ${pages.length} pages reach ${reachable.size} runtime modules (${userLayer.size} in the user layer); ${windowTables.length - doorless.length}/${windowTables.length} window tables have a door; ${doorless.length} doorless (${Object.keys(DOORLESS_BY_DESIGN).length} by design)`)
for (const t of windowTables) console.log(`      ${t}: ${doors.get(t) ? `door ${doors.get(t)}` : DOORLESS_BY_DESIGN[t] ? `doorless by design — ${DOORLESS_BY_DESIGN[t]}` : "NO DOOR"}`)
console.log("    BLIND SPOT: a door is an import/fetch edge, not a rendered control — a panel that imports the service for a constant counts; computed fetch paths are not followed; a capability with no window table (pure code) is censused by test:orphan-routes / orphan-export, not here.")
check("U1 every window table with runtime use has a user door (or is classified doorless by design)", unexplainedDoorless.length === 0, unexplainedDoorless.join(", "))
check("U1b POSITIVE CONTROL — a named front that does NOT import the persister is not a door; one that does, imported by a user-layer module, is",
  doorOf(["p.ts"], new Set(["app/x.ts"]), (f) => (f === "app/x.ts" ? ["front.ts"] : []), ["front.ts"]) === null
  && doorOf(["p.ts"], new Set(["app/x.ts"]), (f) => (f === "app/x.ts" ? ["front.ts"] : f === "front.ts" ? ["p.ts"] : []), ["front.ts"]) === "app/x.ts → front.ts → p.ts")
const staleFronts = Object.keys(DOOR_FRONTS).filter((t) => !windowTables.includes(t))
check("U1c every DOOR_FRONTS table is a window table (a retired name cannot sit in the map reading as fronted)", staleFronts.length === 0, staleFronts.join(", "))
const staleDoorless = Object.keys(DOORLESS_BY_DESIGN).filter((t) => !doorless.includes(t))
check("U2 no stale doorless exception (the table still exists in the window and still has no door)", staleDoorless.length === 0, staleDoorless.join(", "))
check("U2b POSITIVE CONTROL — a service imported only by a cron route has NO door; the same service imported by an action does",
  doorOf(["lib/spec-svc.ts"], new Set(["app/actions/spec.ts"]), (f) => f === "app/api/cron/spec/route.ts" ? ["lib/spec-svc.ts"] : []) === null &&
  doorOf(["lib/spec-svc.ts"], new Set(["app/actions/spec.ts"]), (f) => f === "app/actions/spec.ts" ? ["lib/spec-svc.ts"] : []) === "app/actions/spec.ts → lib/spec-svc.ts")
check("U3 POSITIVE CONTROL — an api route fetched by path from a page-reachable module is a door; an unfetched one is not",
  apiRoutes.length > 0 && apiRoutes.some((r) => r.re.test('fetch("/api/' + r.file.slice(8, -9).split("/").map((s) => /^\[.*\]$/.test(s) ? "x1" : s).join("/") + '")')) &&
  !apiRoutes.some((r) => r.re.test('fetch("/api/__specimen_never_routed__")')))
check("U4 the door walk reaches the server-action layer (a closure that resolves nothing would report no doors)", [...reachable].filter((f) => f.startsWith("app/actions/")).length > 50 && [...reachable].filter((f) => f.startsWith("lib/")).length > 200)

// ── S · SERVICE CLIENT BEFORE A SESSION GATE ─────────────────────────────────
console.log("\n[S · \"use server\" exports — the session gate precedes the service client (CLAUDE.md §4)]")
const SESSION_GATE = /\b(\w*[Gg]ate|\w*[Aa]uth\w*|require\w*|getAgentContext|resolve\w*|getUser|getSession|verify\w*|assert\w*|get\w*Context|getCurrentUser|getProfile|\w*Admin|\w*Staff|\w*Session\w*|createClient)\s*\(/
/** PURE — exported async functions of a "use server" module whose body reaches createServiceClient() before
 *  ANY gate-shaped call. A wide gate idiom on purpose: a miss here is a real ungated door, not a style nit. */
function serviceBeforeGate(src: string): string[] {
  if (!/^\s*["']use server["']/.test(stripComments(src))) return []
  const code = blankStrings(stripComments(src))
  const out: string[] = []
  for (const m of code.matchAll(/export\s+async\s+function\s+(\w+)\s*\([^)]*\)[^{]*\{/g)) {
    let depth = 0, end = code.length
    for (let i = m.index! + m[0].length - 1; i < code.length; i++) { if (code[i] === "{") depth++; else if (code[i] === "}" && --depth === 0) { end = i; break } }
    const body = code.slice(m.index! + m[0].length, end)
    const svc = body.search(/\bcreateServiceClient\s*\(/)
    if (svc < 0) continue
    const g = body.search(SESSION_GATE)
    if (g < 0 || g > svc) out.push(m[1])
  }
  return out
}
/** The doors this audit closed (wave 139, 139G) — each must stay gated before its service client. */
const CLOSED_DOORS = ["app/actions/portal-document-requests.ts", "app/actions/portal-loan-checklist.ts", "app/actions/compliance/seed-required-docs.ts", "app/actions/buyer-offer/record-seller-signed-counter.ts", "app/actions/education-tutor.ts"]
const reopened = CLOSED_DOORS.flatMap((f) => serviceBeforeGate(read(f)).map((fn) => `${f} ${fn}`))
const svcFirst = RUNTIME.flatMap((f) => serviceBeforeGate(read(f)).map((fn) => `${f}:${fn}`))
console.log(`    census: ${svcFirst.length} "use server" exports reach the service client before a gate-shaped call (published, not failed: most are public-by-design doors — home value, landing pages, RSVP, recruit inquiry; the open list is in the 139G notes)`)
check(`S1 the ${CLOSED_DOORS.length} doors 139G closed gate on the session before the service client`, reopened.length === 0, reopened.join(", "))
check("S2 POSITIVE CONTROL — an ungated service-client export is caught; the same export gated first is not; a non-\"use server\" module is out of scope",
  serviceBeforeGate(`"use server"\nexport async function leak(id: string) { const svc = createServiceClient(); return svc }`).join() === "leak" &&
  serviceBeforeGate(`"use server"\nexport async function ok(id: string) { const a = await requireContactAccess(id); const svc = createServiceClient() }`).length === 0 &&
  serviceBeforeGate(`export async function lib(id: string) { const svc = createServiceClient() }`).length === 0)

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 140 (lane A+M) — READINESS MATRIX + TENANT-FACING VOCABULARY.
// ═════════════════════════════════════════════════════════════════════════════

// ── V · TENANT-FACING VOCABULARY ─────────────────────────────────────────────
console.log("\n[V · tenant-facing vocabulary — no \"platform-covered\" in a .tsx a tenant can read (owner, wave 140)]")
/** Platform-staff surfaces: an operator reads the cost-bearing entity by name there, by design. */
const PLATFORM_FACING = /^app\/dashboard\/superadmin\//
/** Wave 140P widened the census from "platform-covered" to the whole family the ruling names
 *  ("platform-paid", "we cover") — the approved wording is "included in your subscription" /
 *  "never counted as your spend". */
const FORBIDDEN_TENANT_VOCAB = /platform[- ](covered|paid)|\bwe cover\b/i
/** PURE — offending line numbers of a .tsx module. Comments are stripped (a tombstone or a JSX
 *  comment is not copy); STRINGS AND JSX TEXT ARE KEPT — the rendered words are the subject. */
function tenantVocabHits(src: string): number[] {
  const out: number[] = []
  stripComments(src).split("\n").forEach((l, i) => { if (FORBIDDEN_TENANT_VOCAB.test(l)) out.push(i + 1) })
  return out
}
/** The sites the wave-140 ruling named, owned by lane 140J. A RATCHET, not a waypoint: this list may
 *  only shrink; when it reaches zero hits it is deleted. Lane 140J rewrote all four (leads :202,
 *  brand-listening-card :31, admin/import :339, financials/brokerage :1052) to "included in your
 *  subscription" — the census read 0 at 496ab27fa, so the owned list is EMPTY and the ratchet is 0
 *  (wave 140P). Every tenant-facing hit is now a NEW finding under V1. */
const TENANT_VOCAB_OWNED: Record<string, string> = {}
/** 0 since wave 140P (was 4 at the wave-140 base). */
const TENANT_VOCAB_RATCHET = 0
const tenantTsx = SRC_FILES.filter((f) => f.startsWith("app/") && f.endsWith(".tsx") && !PLATFORM_FACING.test(f))
const vocabHits = tenantTsx.map((f) => ({ f, lines: tenantVocabHits(read(f)) })).filter((h) => h.lines.length)
const vocabNew = vocabHits.filter((h) => !TENANT_VOCAB_OWNED[h.f])
const vocabOwnedCount = vocabHits.filter((h) => TENANT_VOCAB_OWNED[h.f]).reduce((n, h) => n + h.lines.length, 0)
console.log(`    census: ${tenantTsx.length} tenant-facing .tsx modules (app/** minus ${SRC_FILES.filter((f) => PLATFORM_FACING.test(f) && f.endsWith(".tsx")).length} platform-staff); ${vocabHits.length} render "platform-covered"`)
for (const h of vocabHits) console.log(`      ${h.f}:${h.lines.join(",")}${TENANT_VOCAB_OWNED[h.f] ? "  (owned)" : "  NEW"}`)
console.log("    BLIND SPOT: .ts server-action result strings and lib/ copy are not in this population (at HEAD every .ts hit is a comment); a phrase assembled from fragments is not seen.")
check("V1 no tenant-facing .tsx outside the 140J-owned list renders \"platform-covered\"", vocabNew.length === 0, vocabNew.map((h) => `${h.f}:${h.lines.join(",")}`).join(", "))
check(`V2 the 140J-owned ratchet only shrinks (${vocabOwnedCount} ≤ ${TENANT_VOCAB_RATCHET})`, vocabOwnedCount <= TENANT_VOCAB_RATCHET)
const vanishedOwned = Object.keys(TENANT_VOCAB_OWNED).filter((f) => !existsSync(join(ROOT, f)))
check("V3 every owned file still exists (a renamed file re-enters the census under its new name)", vanishedOwned.length === 0, vanishedOwned.join(", "))
check("V4 POSITIVE CONTROL — JSX text and a string literal are caught (platform-covered, platform-paid, we cover); a JSX comment, a line comment and the approved wording are not",
  tenantVocabHits(`export default function P() { return <p>Platform-covered — never billed</p> }`).length === 1 &&
  tenantVocabHits(`const s = "raw sourcing is platform-covered"`).length === 1 &&
  tenantVocabHits(`export default function P() { return <p>Platform-paid (not your cost)</p> }`).length === 1 &&
  tenantVocabHits(`const s = "we cover enrichment for you"`).length === 1 &&
  tenantVocabHits(`export default function P() { return <p>{/* platform-covered */}x</p> }\n// platform-covered ledger\n// platform-paid ledger`).length === 0 &&
  tenantVocabHits(`const s = "included in your subscription — never counted as your spend"`).length === 0 &&
  tenantVocabHits(`const s = "Covered by the platform (not the tenant's cost)"`).length === 0)
check("V5 the platform-staff exclusion is narrow (superadmin only) and the population is non-empty", tenantTsx.length > 100 && !PLATFORM_FACING.test("app/dashboard/admin/import/page.tsx") && PLATFORM_FACING.test("app/dashboard/superadmin/a2p/page.tsx"))

/** V6 (wave 141, lane 141I — owner, PROVIDER VISIBILITY: "Never expose to a tenant: platform-paid /
 *  platform-covered / internal credentials / internal provider billing or configuration"): the widened
 *  vocabulary. An ENV-VAR-SHAPED secret name (FOO_API_KEY, FOO_SECRET, FOO_TOKEN) rendered in a string
 *  literal or JSX text of a tenant-facing .tsx is platform configuration on a tenant screen. A
 *  `process.env.X` read is code, not copy; NEXT_PUBLIC_* names are public by contract; a code identifier
 *  (MANUAL_CHAIN_KEY) is not copy either — only literals and element text count. Measured at 01a71c3c2:
 *  /settings/providers ("Requires: DID_API_KEY + ELEVENLABS_API_KEY in environment"), the Zoom join
 *  fallback note (ZOOM_SDK_KEY/ZOOM_SDK_SECRET) and the ungated system-providers console — all three
 *  fixed by the lane (wording → capability status; the console gated, see V7). */
const ENV_SECRET_NAME = /\b(?!NEXT_PUBLIC_)[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:API_KEY|KEY|SECRET|TOKEN)\b/g
/** PURE — offending line numbers: env-var-shaped names inside string literals or JSX text (comments stripped). */
function envNameHits(src: string): number[] {
  const stripped = stripComments(src)
  const ranges: Array<[number, number]> = stringLiterals(stripped).map((l) => [l.start, l.end])
  for (const m of stripped.matchAll(/>([^<>{}]+)</g)) ranges.push([m.index! + 1, m.index! + 1 + m[1].length])
  const out: number[] = []
  for (const m of stripped.matchAll(ENV_SECRET_NAME)) {
    const i = m.index!
    const pre = stripped.slice(Math.max(0, i - 16), i)
    if (/process\.env\.$|process\.env\[\s*["']$/.test(pre)) continue
    if (!ranges.some(([s, e]) => i >= s && i + m[0].length <= e)) continue
    const line = stripped.slice(0, i).split("\n").length
    if (!out.includes(line)) out.push(line)
  }
  return out
}
/** Platform consoles that live OUTSIDE app/dashboard/superadmin/ and legitimately render provider config
 *  — each named with the gate that keeps a tenant out; V7 proves the gate is real, not a label. */
const PLATFORM_CONSOLES_OUTSIDE_SUPERADMIN: Record<string, { gatedBy: string; gateFile: string; gateCall: RegExp }> = {
  "app/dashboard/admin/system/providers/system-providers-client.tsx": { gatedBy: "mounted only by ./page.tsx, which awaits requireSuperadmin() and refuses IN PLACE (RoleGateNotice — page-role-gate-roster P5, never a silent redirect) before rendering", gateFile: "app/dashboard/admin/system/providers/page.tsx", gateCall: /requireSuperadmin\(\)[\s\S]*if\s*\(!gate\.ok\)\s*return\s*<RoleGateNotice\b[\s\S]*<SystemProvidersClient/ },
}
const envHits = tenantTsx.map((f) => ({ f, lines: envNameHits(read(f)) })).filter((h) => h.lines.length)
const envNew = envHits.filter((h) => !PLATFORM_CONSOLES_OUTSIDE_SUPERADMIN[h.f])
console.log(`    census (V6): ${envHits.length} tenant-facing .tsx render an env-var-shaped secret name in copy; ${Object.keys(PLATFORM_CONSOLES_OUTSIDE_SUPERADMIN).length} classified platform console(s) outside the superadmin path`)
for (const h of envHits) console.log(`      ${h.f}:${h.lines.join(",")}${PLATFORM_CONSOLES_OUTSIDE_SUPERADMIN[h.f] ? "  (platform console — gated)" : "  NEW"}`)
console.log("    BLIND SPOT: a name assembled from fragments, or read from a config object the page renders, is not seen; a provider's DISPLAY name (Twilio, SendGrid) is allowed — the rule is configuration and credentials, not vendor names.")
check("V6 no tenant-facing .tsx renders an env-var-shaped secret name in a string literal or JSX text (platform configuration never reaches a tenant screen)", envNew.length === 0, envNew.map((h) => `${h.f}:${h.lines.join(",")}`).join(", "))
const ungatedConsoles = Object.entries(PLATFORM_CONSOLES_OUTSIDE_SUPERADMIN).filter(([f, g]) => !existsSync(join(ROOT, f)) || !existsSync(join(ROOT, g.gateFile)) || !g.gateCall.test(codeOf(read(g.gateFile))) || !/import\s*\{[^}]*SystemProvidersClient[^}]*\}\s*from\s*["']\.\/system-providers-client["']/.test(stripComments(read(g.gateFile))) || /export\s+default/.test(codeOf(read(f))))
check("V7 every classified platform console outside the superadmin path is REAL: its file exists, it exports no default page, and its named gate file awaits the platform gate and refuses in place before mounting it", ungatedConsoles.length === 0, ungatedConsoles.map(([f]) => f).join(", "))
check("V8 POSITIVE CONTROL — an env name in JSX text and in a string literal is caught; a process.env read, a NEXT_PUBLIC_ name, a code identifier and a comment are not",
  envNameHits(`export default function P() { return <p>Requires: DID_API_KEY in environment</p> }`).length === 1 &&
  envNameHits(`const rows = [{ envKey: "ZENROWS_API_KEY" }]`).length === 1 &&
  envNameHits(`const k = process.env.DID_API_KEY; const j = process.env["ELEVENLABS_API_KEY"]`).length === 0 &&
  envNameHits(`const s = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!); const t = "NEXT_PUBLIC_MAPBOX_TOKEN"`).length === 0 &&
  envNameHits(`const MANUAL_CHAIN_KEY = "listing-appt-prep"; run({ chainKey: MANUAL_CHAIN_KEY })`).length === 0 &&
  envNameHits(`// needs DID_API_KEY\n/* and ZOOM_SDK_SECRET */\nconst x = 1`).length === 0)

// ── X · READINESS MATRIX ─────────────────────────────────────────────────────
console.log("\n[X · readiness matrix — docs/architecture/READINESS-MATRIX.md covers every capability, with status, action, lane and real citations]")
const MATRIX = "docs/architecture/READINESS-MATRIX.md"
const matrix = existsSync(join(ROOT, MATRIX)) ? read(MATRIX) : ""
/** The census capabilities (wave 140, lane A): a row per entry, matched case-insensitively on the first cell. */
const MATRIX_CAPABILITIES = ["tenant creation", "subscription activation", "provisioning", "snapshot/template", "entitlements", "feature flags", "tenant policies", "brokerage/global settings", "manager initialization", "website creation", "portals", "seats/users", "teams/roles", "phone provisioning", "A2P", "communication defaults", "billing", "Stripe", "provider credentials", "Mapbox", "self-healing", "readiness/health checks"]
const STATUS_VOCAB = ["BUILT", "PARTIAL", "DUPLICATED", "UNWIRED", "MISSING"]
const ACTION_VOCAB = ["KEEP", "WIRE", "FIX", "CONSOLIDATE", "BUILD"]
interface MatrixRow { capability: string; status: string | null; action: string | null; lane: string | null }
/** PURE — the capability rows of the matrix table (cells: capability | survivor | callers | status | edge | action). */
function parseMatrixRows(md: string): MatrixRow[] {
  const rows: MatrixRow[] = []
  for (const line of md.split("\n")) {
    if (!line.startsWith("|")) continue
    const cells = line.split("|").slice(1, -1).map((c) => c.trim())
    if (cells.length < 6 || /^-+$/.test(cells[0]) || /^capability$/i.test(cells[0])) continue
    rows.push({
      capability: cells[0],
      status: STATUS_VOCAB.find((s) => new RegExp(`\\b${s}\\b`).test(cells[3])) ?? null,
      action: ACTION_VOCAB.find((a) => new RegExp(`\\b${a}\\b`).test(cells[5])) ?? null,
      lane: cells[5].match(/\b140[A-M]\b/)?.[0] ?? null,
    })
  }
  return rows
}
const matrixRows = parseMatrixRows(matrix)
const rowFor = (cap: string) => matrixRows.find((r) => r.capability.toLowerCase() === cap.toLowerCase())
const missingRows = MATRIX_CAPABILITIES.filter((c) => !rowFor(c))
const incompleteRows = matrixRows.filter((r) => !r.status || !r.action || !r.lane).map((r) => `${r.capability} (status ${r.status ?? "?"}, action ${r.action ?? "?"}, lane ${r.lane ?? "?"})`)
const matrixCites = [...matrix.matchAll(/`((?:lib|app|scripts|supabase|docs|\.github)\/[A-Za-z0-9_./\[\]-]+\.(?:ts|tsx|sql|md|yml|json))(?::(\d+))?`/g)]
const badMatrixCites = [...new Set(matrixCites.filter(([, f, line]) => !existsSync(join(ROOT, f)) || (!!line && Number(line) > read(f).split("\n").length)).map(([, f, l]) => `${f}${l ? ":" + l : ""}`))]
const statusTally = STATUS_VOCAB.map((s) => `${s} ${matrixRows.filter((r) => r.status === s).length}`).join(", ")
console.log(`    census: ${matrixRows.length} rows / ${MATRIX_CAPABILITIES.length} capabilities; ${statusTally}; ${matrixCites.length} citations`)
check("X1 the readiness matrix exists", matrix.length > 0)
check(`X2 every census capability (${MATRIX_CAPABILITIES.length}) has a row`, missingRows.length === 0, missingRows.join(", "))
check("X3 every row carries a STATUS, an ACTION and an owning wave-140 lane", matrixRows.length > 0 && incompleteRows.length === 0, incompleteRows.join("; "))
check(`X4 every file:line the matrix cites exists (${matrixCites.length})`, matrixCites.length > 0 && badMatrixCites.length === 0, badMatrixCites.join(", "))
check("X5 the production architecture doc links the matrix", doc.includes("READINESS-MATRIX.md"))
check("X6 POSITIVE CONTROL — a row with no status / no lane is incomplete; a header or rule row is skipped; a full row parses",
  (() => {
    const r = parseMatrixRows("| Capability | S | C | Status | E | Action |\n|---|---|---|---|---|---|\n| specimen | `x.ts:1` | d | ok | e | FIX — 140J |\n| specimen2 | s | c | PARTIAL | e | BUILD — 140D |")
    return r.length === 2 && r[0].status === null && r[0].lane === "140J" && r[1].status === "PARTIAL" && r[1].action === "BUILD" && r[1].lane === "140D"
  })())

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 142 (lane 142I) — THE PRODUCTION BLOCKERS RE-PROVED AT HEAD.
// The wave-141 final report closed with nine owner blockers (fifteen items). Each is re-proved here
// from CODE — stripped source (a comment or a tombstone is not a rule), header stamps (a migration
// file's own claim, read through the ONE classifier scripts/migration-status.ts claimOf) and the
// workflow files — and CLASSIFIED beside its check:
//   PASS              the code-side rule holds at HEAD (everything the repo can prove);
//   BLOCKED           an owner / platform-staff configuration the code refuses to fake (an env key, a
//                     Stripe price, a tier snapshot, owner-held DDL) — the code's refusal IS the proof;
//   WAITING_EXTERNAL  a credential, a DNS record or a run that lives outside the repo;
//   PENDING <lane>    a wave-142 lane contract whose proof key has not landed (reads NOT CERTIFIED in G′);
//   UNSUPPORTED       a stated limitation — never a fake control.
// This guard reads NO live row: the live database has not been operated (support_tickets 0, offers 0,
// every render table 0 on 2026-10-19), so any live reader of an operational count classifies "0 rows"
// NOT_APPLICABLE, never PASS; the structural checks below (columns, policies, settings, routes) are the
// code-provable half.
// ═════════════════════════════════════════════════════════════════════════════

// ── B · PRODUCTION BLOCKERS ──────────────────────────────────────────────────
console.log("\n[B · production blockers re-proved at HEAD — the code-side rule of every wave-141 blocker, classified]")
/** Comments blanked, STRINGS INTACT — the probe's subject is a literal (a table, a status, an env key, a vendor). */
const bc = (p: string) => blankComments(read(p))
type ProofState = "ok" | "absent" | "unchained" | "no-file"
/** Every guard* chain joined — membership is the word-boundary rule, never a position (wave 107). */
const guardChain = Object.entries(pkg.scripts).filter(([k]) => k.startsWith("guard")).map(([, v]) => v).join(" && ")
/** PURE — one proof key's state: registered in package.json, in a guard chain, its script on disk. */
function proofStateFor(key: string, scripts: Record<string, string>, chain: string, fileExists: (rel: string) => boolean): ProofState {
  const script = scripts[key]
  if (!script) return "absent"
  if (!new RegExp(`npm run ${esc(key)}(\\s|&|$)`).test(chain)) return "unchained"
  const file = script.match(/(scripts\/[\w./\[\]-]+\.ts)/)?.[1]
  if (file && !fileExists(file)) return "no-file"
  return "ok"
}
const proofState = (key: string) => proofStateFor(key, pkg.scripts, guardChain, (rel) => existsSync(join(ROOT, rel)))
type BlockerClass = "PASS" | "BLOCKED" | "WAITING_EXTERNAL" | "PENDING" | "UNSUPPORTED"
interface BlockerRow { id: string; blocker: string; classification: BlockerClass; who: string; reading: string }
const blockerRows: BlockerRow[] = []
const classify = (id: string, blocker: string, classification: BlockerClass, who: string, reading: string) => { blockerRows.push({ id, blocker, classification, who, reading }) }

// B1 — SECRETS_ENCRYPTION_KEY + re-seal
const secretCrypto = codeOf(read("lib/security/secret-crypto.ts"))
const readinessCode = codeOf(read("lib/kernel/tenant-readiness.ts"))
const readinessBc = bc("lib/kernel/tenant-readiness.ts")
/** PURE — the readiness contract's security check BLOCKS (never passes, never repairs) when encryption is unconfigured. */
function securityCheckFailsClosed(code: string): boolean {
  return /requiredSecurityState:\s*async[\s\S]{0,600}?if\s*\(!configured\)\s*return\s+blocked\(/.test(code)
}
check("B1 SECRETS_ENCRYPTION_KEY — a new secret write refuses without it (SecretStorageRefusedError), isEncryptionConfigured is the one reader, the readiness contract BLOCKS requiredSecurityState (never repairs), the re-seal action exists and is mounted on the OS Sentinel board, and the key is a CORE env (E1–E3)",
  /class SecretStorageRefusedError/.test(secretCrypto) && /export function isEncryptionConfigured/.test(secretCrypto) && securityCheckFailsClosed(readinessCode)
  && /export async function resealLegacyPlaintextSecretsAction/.test(codeOf(read("app/actions/superadmin/secret-migration.ts")))
  && /\bresealLegacyPlaintextSecretsAction\b/.test(codeOf(read("app/dashboard/superadmin/sentinel/os-sentinel-board.tsx")))
  && (CORE_ENV as readonly string[]).includes("SECRETS_ENCRYPTION_KEY"))
check("B1c POSITIVE CONTROL — a security check that PASSES when unconfigured is not fail-closed; one that BLOCKS is",
  !securityCheckFailsClosed(`requiredSecurityState: async (c) => { const configured = x(); if (!configured) return pass(""); return pass("") },`)
  && securityCheckFailsClosed(`requiredSecurityState: async (c) => { const configured = x(); if (!configured) return blocked(""); return pass("") },`))
classify("B1", "SECRETS_ENCRYPTION_KEY in Production + re-seal", "BLOCKED", "owner sets the Vercel env; platform staff run the OS Sentinel re-seal", "code refuses plaintext and blocks readiness without the key; the env value is not readable here")

// B2 — the four required platform lanes (Twilio voice_sms, email, Stripe payments, AI gateway ai_llm)
const requiredCats = [...(readinessBc.match(/REQUIRED_PROVIDER_CATEGORIES[^=]*=\s*new Set\(\[([^\]]*)\]\)/)?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]).sort()
const RULING_LANES = ["ai_llm", "email", "payments", "voice_sms"]
check(`B2 the required provider lanes are exactly the ruling's four (${requiredCats.join(", ") || "none read"}), a dark required lane BLOCKS the readiness contract (owner: platform), the posture derives platform_dark from an absent platform key, and each lane's env key is written in .env.example`,
  requiredCats.join() === RULING_LANES.join() && /providerState:\s*async[\s\S]{0,900}?if\s*\(darkRequired\.length\)\s*return\s+blocked\(/.test(readinessCode)
  && /return \{ state: "platform_dark", ready: false \}/.test(bc("lib/platform/provider-posture.ts"))
  && ["TWILIO_ACCOUNT_SID", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "AI_GATEWAY_API_KEY"].every((n) => envExampleNames.has(n)))
classify("B2", "Twilio / email / Stripe / AI-gateway lanes lit at platform level", "BLOCKED", "platform staff set the platform env keys", "the contract blocks providerState while a required lane is dark; the keys are not readable here")

// B3 — Stripe tier / seat / metered / setup / vendor prices
const planCatalog = bc("lib/billing/plan-catalog.ts")
check("B3 prices are NEVER code literals: PRICE_NOT_CONFIGURED is the one typed state, isConfiguredPriceCents the one test, the plan checkout refuses through planPriceNotConfigured, the incident is raised through raisePriceNotConfiguredIncident, and the price proofs (plan-catalog, billing-convergence) are chained",
  /export const PRICE_NOT_CONFIGURED = "price_not_configured"/.test(planCatalog) && /export function isConfiguredPriceCents/.test(planCatalog)
  && /planPriceNotConfigured\(/.test(codeOf(read("lib/billing/subscription-activation.ts")))
  && /export async function raisePriceNotConfiguredIncident/.test(codeOf(read("lib/billing/price-not-configured.ts")))
  && proofState("test:plan-catalog") === "ok" && proofState("test:billing-convergence") === "ok")
classify("B3", "Stripe tier / seat / metered / setup / vendor price ids", "BLOCKED", "owner administers subscription_tiers.*_price_cents + Stripe price ids", "every money move refuses price_not_configured; the live catalogue is not read here (the database has not been operated)")

// B4 — one canonical config snapshot per tier
const trialFunnel = bc("lib/platform/trial-funnel.ts")
const canonicalTiers = [...(bc("lib/kernel/tenant-creation.ts").match(/export const CANONICAL_TIERS[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1])
check(`B4 the tier snapshot is read from platform_config_snapshots by payload.recommendedTier and is null when absent; the readiness contract BLOCKS the snapshot check without one; ${canonicalTiers.length} canonical tier(s) each need one (${canonicalTiers.join(", ")})`,
  /\.from\("platform_config_snapshots"\)[\s\S]{0,300}?\.eq\("payload->>recommendedTier", tier\)/.test(trialFunnel) && /if \(error \|\| !data\) return null/.test(trialFunnel)
  && /snapshot:\s*async[\s\S]{0,600}?if\s*\(!snap\)\s*return\s+blocked\(/.test(readinessCode) && canonicalTiers.length >= 4)
classify("B4", "one canonical config snapshot per tier", "BLOCKED", "platform staff capture one snapshot per canonical tier", `${canonicalTiers.length} tiers; the contract blocks the snapshot check for a tenant on a tier with none`)

// B5 — owner-held DDL + the reviewed superadmin / RLS migration (lane 142A writes it)
const MIG = "supabase/migrations"
const migrationFiles = readdirSync(join(ROOT, MIG)).filter((f) => f.endsWith(".sql"))
const migrationNamed = (n: number) => migrationFiles.find((f) => new RegExp(`^m${n}-`).test(f)) ?? null
const stampOf = (f: string | null) => (f ? claimOf(read(`${MIG}/${f}`)) : "absent")
const ownerSqlStamped = (f: string | null) => !!f && /OWNER SQL/i.test(read(`${MIG}/${f}`).slice(0, 600))
/** PURE — the policy census of an ALTER POLICY migration. SQL `--` comments are removed FIRST (CLAUDE.md §2 — the
 *  same idiom parseMigrationAdds uses); quoted literals are KEPT because the retired inline arm IS a quoted literal.
 *  Counts statements, ALTER POLICY statements, DROPs (refused: the MCP holds destructive DDL for the owner), inline
 *  user_type superadmin arms, and policies confined by neither a brokerage predicate nor a platform identity.
 *  BLIND SPOT: a `--` inside a quoted literal truncates that line (as in parseMigrationAdds). */
function rlsPolicyCensus(sql: string): { statements: number; alterPolicy: number; drops: number; superadminArms: number; unconfined: number } {
  const code = sql.split("\n").map((l) => { const i = l.indexOf("--"); return i >= 0 ? l.slice(0, i) : l }).join("\n")
  const out = { statements: 0, alterPolicy: 0, drops: 0, superadminArms: 0, unconfined: 0 }
  for (const raw of code.split(";")) {
    const stmt = raw.trim()
    if (!stmt) continue
    out.statements++
    if (/^DROP\s/i.test(stmt)) out.drops++
    if (/\bALTER\s+POLICY\b/i.test(stmt)) {
      out.alterPolicy++
      if (/\buser_type\b[^;]*'super_?admin'/i.test(stmt)) out.superadminArms++
      if (!/\bbrokerage_id\b|\bis_platform_admin\s*\(\)|\bis_platform_staff\s*\(\)|\bcurrent_user_brokerage_id\s*\(\)/i.test(stmt)) out.unconfined++
    }
  }
  return out
}
const m739 = migrationNamed(739), m771 = migrationNamed(771), m780 = migrationNamed(780), m781 = migrationNamed(781), m782 = migrationNamed(782)
const m780Sql = m780 ? read(`${MIG}/${m780}`) : ""
check("B5a the owner-held DDL files exist and state their status (739: three DROP INDEX; 771: DROP COLUMN), and 780 defines is_platform_admin + is_platform_staff on platform_role",
  !!m739 && !!m771 && !!m780 && ["applied", "not_applied"].includes(stampOf(m739)) && ["applied", "not_applied"].includes(stampOf(m771))
  && /CREATE OR REPLACE FUNCTION public\.is_platform_admin\(\)/.test(m780Sql) && /CREATE OR REPLACE FUNCTION public\.is_platform_staff\(\)/.test(m780Sql), `739 ${stampOf(m739)}, 771 ${stampOf(m771)}, 780 ${stampOf(m780)}`)
const m781Census = m781 ? rlsPolicyCensus(read(`${MIG}/${m781}`)) : null
check("B5b when the reviewed ALTER POLICY migration (lane 142A's, 781) is present: no DROP statement, ≥1 ALTER POLICY, no inline user_type superadmin arm, every altered policy confined by brokerage or gated on a platform identity, and a stated header",
  !m781 || (m781Census!.drops === 0 && m781Census!.alterPolicy > 0 && m781Census!.superadminArms === 0 && m781Census!.unconfined === 0 && stampOf(m781) !== "unstated"),
  m781Census ? `${m781} ${JSON.stringify(m781Census)} stamp ${stampOf(m781)}` : "absent at HEAD (lane 142A contract)")
const m782Sql = m782 ? read(`${MIG}/${m782}`) : ""
const m782NewCheck = m782Sql.match(/ADD\s+CONSTRAINT\s+users_user_type_check[\s\S]*?\(([\s\S]*?)\)\s*\)?\s*;/i)?.[1] ?? ""
check("B5c when the users_user_type_check file (lane 142A's, 782) is present: it states its status (OWNER SQL, or APPLIED LIVE once the MCP accepted the DROP CONSTRAINT), drops and re-adds users_user_type_check, and the new vocabulary omits 'superadmin'",
  !m782 || ((ownerSqlStamped(m782) || stampOf(m782) === "applied") && /DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?users_user_type_check/i.test(m782Sql) && /ADD\s+CONSTRAINT\s+users_user_type_check/i.test(m782Sql) && m782NewCheck.length > 0 && !/'superadmin'/.test(m782NewCheck)),
  m782 ? `${m782} owner-stamped ${ownerSqlStamped(m782)}, stamp ${stampOf(m782)}` : "absent at HEAD (lane 142A contract)")
check("B5d POSITIVE CONTROL — the policy census catches an inline superadmin arm, an unconfined policy and a DROP; a confined ALTER POLICY passes; a commented-out DROP is not a statement",
  (() => { const c = rlsPolicyCensus("-- DROP POLICY x ON t;\nALTER POLICY p ON public.t USING (user_type = 'superadmin' OR brokerage_id = current_user_brokerage_id());\nALTER POLICY q ON public.t USING (true);\nDROP POLICY r ON public.t;\nALTER POLICY s ON public.t USING (is_platform_admin());"); return c.statements === 4 && c.alterPolicy === 3 && c.superadminArms === 1 && c.unconfined === 1 && c.drops === 1 })())
/** PURE — live authority arms testing the dead user_type 'superadmin' (strings intact, comments blanked). */
function superadminTypeArms(bcSrc: string): number { return (bcSrc.match(/\b(?:user_type|userType)\s*(?:===?|!==?)\s*["']superadmin["']/g) ?? []).length }
const armFiles = [...RT].filter(([, t]) => superadminTypeArms(t.bc) > 0).map(([f]) => f)
console.log(`    reading: ${armFiles.length} runtime file(s) still test user_type === 'superadmin' as an authority arm (lane 142A's census; 0 live rows carry that type): ${armFiles.join(", ") || "none"}`)
check("B5e POSITIVE CONTROL — the arm finder sees a live arm and not a comment", superadminTypeArms(`const s = profile?.user_type === "superadmin" || x`) === 1 && superadminTypeArms(blankComments(`// user_type === "superadmin"\nconst y = 1`)) === 0)
const migClass = (f: string | null, pendingLane: string, who: string): [BlockerClass, string] => !f ? ["PENDING", `${pendingLane} contract — file not landed`] : stampOf(f) === "applied" ? ["PASS", `${f} stamped applied`] : ["BLOCKED", `${f} stamped ${stampOf(f)} — ${who}`]
for (const [id, label, f, lane, who] of [["B5.1", "739 three DROP INDEX", m739, "integrator", "owner SQL editor (the MCP holds destructive DDL)"], ["B5.2", "771 DROP COLUMN global_settings (the retired CRM key — lane 141D)", m771, "integrator", "owner SQL editor"], ["B5.3", "781 ALTER POLICY set (37 policies)", m781, "142A", "integrator applies via MCP, one statement per call"], ["B5.4", "782 users_user_type_check without superadmin", m782, "142A", "owner SQL editor (DROP CONSTRAINT is held)"]] as const) {
  const [cls, reading] = migClass(f, lane, who)
  classify(id, label, cls, who, reading)
}

// B5′ — wave 143 (lane 143H): the decision-gated and the owner-approvable migrations. NOT owner-held DDL (an ALTER POLICY, an
// UPDATE and two ALTER COLUMNs are accepted by the MCP) — they wait on a DECISION, or on a coupled code change shipping in the same
// release. The statements of m795 are reproduced verbatim in docs/operations/OWNER-SQL.md (scripts/operations-docs-guard.ts holds it).
const m795 = migrationNamed(795), m840 = migrationNamed(840), m841 = migrationNamed(841)
for (const [id, label, f, lane, who] of [
  ["B5.5", "795 tenant_safety_findings → platform staff only (changes what tenant admins see)", m795, "142A", "OWNER DECISION (tenant vs platform surface) + the re-homing of its three readers, then the integrator applies"],
  ["B5.6", "840 the title company's preliminary statement has ONE doc_type spelling (data rewrite, 0 rows live)", m840, "143H", "owner approves the vocabulary change; the integrator applies with the four coupled code sites"],
  ["B5.7", "841 global_settings.timezone can say 'not chosen' (NULL = derive from the brokerage's state)", m841, "143H", "the integrator applies; the reaper / milestone bridge / settings form read it in the same release"],
] as const) {
  const [cls, reading] = migClass(f, lane, who)
  classify(id, label, cls, who, reading)
}

// B6 — Mapbox / Open-Meteo / Google Ads declarations + credentials
const adapters = bc("lib/kernel/provider-adapters.ts"), registry = bc("lib/agentic-os/connector-registry.ts")
const adapterEnv = (key: string) => [...(adapters.match(new RegExp(`^\\s*${key}:\\s*\\{[^\\n]*`, "m"))?.[0] ?? "").matchAll(/envVars:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"([A-Z0-9_]+)"/g)].map((x) => x[1]))
const b6Env = { mapbox: adapterEnv("mapbox"), open_meteo: adapterEnv("open_meteo"), google_ads: adapterEnv("google_ads") }
check(`B6 Mapbox / Open-Meteo / Google Ads each declare their credential env (${Object.entries(b6Env).map(([k, v]) => `${k}: ${v.join("+") || "none"}`).join("; ")}), every one is written in .env.example, Google Ads speaks ONE version constant with its published sunset, and Mapbox has a platform probe`,
  b6Env.mapbox.includes("MAPBOX_TOKEN") && b6Env.open_meteo.includes("OPEN_METEO_API_KEY") && b6Env.google_ads.includes("GOOGLE_ADS_DEVELOPER_TOKEN")
  && Object.values(b6Env).flat().every((n) => envExampleNames.has(n))
  && /export const GOOGLE_ADS_API_VERSION = "v\d+"/.test(registry) && /deprecatedAfter:\s*GOOGLE_ADS_API_SUNSET_AFTER/.test(adapters)
  && /^\s*mapbox:\s*\{/m.test(bc("lib/agentic-os/connector-probe.ts")))
classify("B6", "Mapbox license + tokens; Open-Meteo commercial key; Google Ads developer token + OAuth", "WAITING_EXTERNAL", "owner obtains the credentials; platform staff set the env", "declarations, env names, version + sunset and the probe are code; the keys are not readable here")

// B7 — certified tenant-selected LEGAL-FORMS + e-sign configurations
/** PURE — inside one "use server" export, the certification verdict is read BEFORE the provider_overrides write. */
function verdictBeforeWrite(bcSrc: string, fn: string): boolean {
  const start = bcSrc.search(new RegExp(`export\\s+async\\s+function\\s+${fn}\\b`))
  if (start < 0) return false
  const body = bcSrc.slice(start)
  const v = body.search(/\bproviderSelectionVerdict\(/), w = body.search(/\.from\("provider_overrides"\)/)
  return v >= 0 && w >= 0 && v < w
}
check("B7 a tenant's e-sign / legal-forms SELECTION is certified by the capability matrix at BOTH write doors (verdict before the provider_overrides write) and in the menu — one rule, providerSelectionVerdict → providerOfferVerdict",
  /providerOfferVerdict\(capability, key\)/.test(codeOf(read("lib/connections/scope.ts")))
  && verdictBeforeWrite(bc("app/actions/settings/integrations.ts"), "upsertProviderOverride") && verdictBeforeWrite(bc("app/actions/settings/provider-settings-actions.ts"), "saveProviderOverride")
  && /providerSelectionVerdict\(/.test(codeOf(read("app/dashboard/settings/integrations/integrations-client.tsx"))))
check("B7c POSITIVE CONTROL — a door that writes before it asks the verdict is caught", !verdictBeforeWrite(`export async function spec() { await svc.from("provider_overrides").upsert({}); providerSelectionVerdict("esign", "x") }`, "spec") && verdictBeforeWrite(`export async function spec() { const v = providerSelectionVerdict("esign", "x"); await svc.from("provider_overrides").upsert({}) }`, "spec"))
classify("B7", "certified tenant-selected legal-forms + e-sign configurations", "PASS", "tenant selects; the matrix certifies", "no tenant has selected yet (the database has not been operated) — per-tenant state is NOT_APPLICABLE live")

// B8 — NO uncertified default legal-forms integration (the kernel table + its settings mirror)
/** PURE — the value a SYSTEM_DEFAULTS table (kernel or mirror) assigns to a provider type: a quoted vendor, an
 *  UPPER_CASE constant (the e-sign default reads the catalog constant), or null when the type has NO default. */
function tableDefault(src: string, type: string): string | null {
  const table = src.match(/SYSTEM_DEFAULTS[^=]*=\s*\{([\s\S]*?)\n\}/)?.[1] ?? ""
  const m = table.match(new RegExp(`^\\s*${type}:\\s*(?:"([a-z_]+)"|([A-Z_]+))\\s*,`, "m"))
  return m ? (m[1] ?? m[2]) : null
}
const kernelTable = bc("lib/kernel/providers.ts"), mirrorTable = bc("app/actions/settings/provider-settings-actions.ts")
const certifiedOrAbsent = (v: string | null) => v === null || providerOfferVerdict("transaction", v).ok
const providerResolver = read("lib/integrations/providers/provider-resolver.ts")
check(`B8 THE LEGAL-FORMS DEFAULT RULE — a per-tenant transaction default in SYSTEM_DEFAULTS (kernel: ${tableDefault(kernelTable, "transaction") ?? "none"}; settings mirror: ${tableDefault(mirrorTable, "transaction") ?? "none"}) is absent or CERTIFIED by the matrix; the e-sign default is the catalog constant and certified; the transaction resolver never consults the kernel default (NONE without a selection)`,
  certifiedOrAbsent(tableDefault(kernelTable, "transaction")) && certifiedOrAbsent(tableDefault(mirrorTable, "transaction"))
  && tableDefault(kernelTable, "esign") === "DEFAULT_ESIGN_PROVIDER" && tableDefault(mirrorTable, "esign") === "DEFAULT_ESIGN_PROVIDER" && providerOfferVerdict("esign", DEFAULT_ESIGN_PROVIDER).ok
  && !/SYSTEM_DEFAULTS/.test(codeOf(providerResolver)) && /source: "none"/.test(blankComments(providerResolver)))
check("B8c POSITIVE CONTROL — the retired `transaction: \"dotloop\"` default is UNCERTIFIED for the capability (its first required cell refuses) and the table reader sees it; the e-sign line is read as the catalog constant",
  !providerOfferVerdict("transaction", "dotloop").ok
  && tableDefault(`export const SYSTEM_DEFAULTS: Readonly<Record<string, string>> = {\n  esign:        DEFAULT_ESIGN_PROVIDER,\n  transaction:  "dotloop",\n  crm:          "follow_up_boss",\n}\n`, "transaction") === "dotloop"
  && tableDefault(`const SYSTEM_DEFAULTS = {\n  esign: DEFAULT_ESIGN_PROVIDER,\n}\n`, "esign") === "DEFAULT_ESIGN_PROVIDER"
  && tableDefault(`const SYSTEM_DEFAULTS = {\n  esign: DEFAULT_ESIGN_PROVIDER,\n}\n`, "transaction") === null)
classify("B8", "no uncertified default legal-forms integration", "PASS", "lane 142I", "the kernel table and its mirror carry no transaction default; the tenant selects a certified provider")

// B9 — the baseline system URL + custom-domain DNS readiness (no wildcard prerequisite)
const siteUrlSrc = bc("lib/platform/site-url.ts")
const hardDomain = (s: string) => /https?:\/\/(?!\$\{)[a-z0-9-]+\.[a-z]{2,}/i.test(s)
check("B9 the baseline website is served at a PATH under the one app origin (tenantWebsitePath = /site/<slug>), the origin resolver hard-codes no domain, and the custom-domain state machine is pending_dns → verifying → active with a fail-closed DNS probe",
  !hardDomain(siteUrlSrc) && /export function siteUrl\(\)/.test(siteUrlSrc)
  && /export function tenantWebsitePath\(slug: string\): string \{ return `\/site\/\$\{slug\}` \}/.test(bc("lib/kernel/tenant-creation.ts"))
  && /export const CUSTOM_DOMAIN_STATUSES = \["pending_dns", "verifying", "active", "error", "removed"\]/.test(bc("lib/platform/custom-domains.ts")) && /export async function probeDomainDns/.test(codeOf(read("lib/platform/custom-domains.ts"))))
check("B9c POSITIVE CONTROL — a hard-coded origin is caught; the VERCEL_URL template is not", hardDomain(`const u = "https://vipagents.com"`) && !hardDomain("return `https://${vercel.trim()}`"))
classify("B9", "subdomain wildcard / DNS readiness", "PASS", "none — the baseline URL needs no wildcard", "path-based baseline; a tenant's own custom domain is WAITING_EXTERNAL per tenant (its DNS)")
classify("B9b", "system subdomain per tenant (wildcard + cert + proxy branch)", "UNSUPPORTED", "owner call", "not built (lane 141G finding stands); the baseline /site/<slug> URL serves every tenant without it")

// B10 — portal privacy settings
/** PURE — privacy switches that neither bind a handler nor are disabled with the truth beside them (a dead toggle). */
function deadSwitches(src: string): number {
  let n = 0
  for (const m of stripComments(src).matchAll(/<Switch\b([^>]*)\/?>/g)) if (!/\bonCheckedChange\b/.test(m[1]) && !/\bdisabled\b/.test(m[1])) n++
  return n
}
const portalSettingsPage = read("app/components/portal/PortalSettingsPage.tsx")
check("B10 the portal's privacy OBLIGATIONS are wired (Request Data Export / Delete file a data-subject request through fileDataSubjectRequestFromPortal) and no privacy switch is a dead toggle (every <Switch> binds onCheckedChange or is disabled with the truth beside it)",
  /export async function fileDataSubjectRequestFromPortal/.test(codeOf(read("app/actions/portal-settings.ts"))) && /\bfileDataSubjectRequestFromPortal\(/.test(codeOf(portalSettingsPage)) && deadSwitches(portalSettingsPage) === 0)
check("B10c POSITIVE CONTROL — a handler-less, enabled switch is a dead toggle; a disabled one and a bound one are not", deadSwitches(`<Switch defaultChecked />`) === 1 && deadSwitches(`<Switch defaultChecked disabled aria-label="x" />`) === 0 && deadSwitches(`<Switch checked={v} onCheckedChange={set} />`) === 0)
classify("B10", "portal privacy settings", "PASS", "none", "DSR export / delete doors wired; the two preference switches are disabled with the truth (no column, writer or reader — UNSUPPORTED preference, stated; owner call to build)")

// B11 — Playwright production UI smoke in CI
const e2eYml = read(".github/workflows/e2e.yml"), pwConfig = bc("playwright.config.ts")
check("B11 the Playwright UI smoke is runnable against a deployed URL: e2e.yml job reads UI_SMOKE_BASE_URL (input or repository variable), states its skip without one, runs `playwright test`; playwright.config.ts reads the same variable and carries a phone-width project; the @smoke spec exists; e2e/README.md documents it; test:e2e is registered",
  /UI_SMOKE_BASE_URL/.test(e2eYml) && /skipped — UI_SMOKE_BASE_URL is not set/.test(e2eYml) && /playwright test/.test(e2eYml)
  && /process\.env\.UI_SMOKE_BASE_URL/.test(pwConfig) && /mobile-chromium/.test(pwConfig)
  && existsSync(join(ROOT, "e2e/ui-smoke.spec.ts")) && /@smoke/.test(read("e2e/ui-smoke.spec.ts")) && /UI_SMOKE_BASE_URL/.test(read("e2e/README.md")) && !!pkg.scripts["test:e2e"])
classify("B11", "Playwright production smoke in CI", "WAITING_EXTERNAL", "owner sets UI_SMOKE_BASE_URL (repository variable) or dispatches with a preview URL", "the job, the config read and the spec are code; no browser and no app env exist in this container, so no run is claimed")

// B12 — tenant support isolation (lane 142A's contract)
/** PURE — the retired cross-brokerage arm: a TENANT user type admitted to every brokerage's tickets. */
const supportTypeArm = (bcSrc: string) => /\b(?:userType|user_type)\s*===?\s*["']support["']/.test(bcSrc)
const supportArmPresent = supportTypeArm(bc("app/actions/support.ts"))
const b12Key = proofState("test:support-isolation")
console.log(`    reading B12: test:support-isolation ${b12Key}; the tenant-type 'support' cross-brokerage arm in app/actions/support.ts is ${supportArmPresent ? "PRESENT (lane 142A removes it)" : "gone"}`)
check("B12 the platform support console gates on requirePlatformCapability(\"support\") — platform_role, never a tenant user_type", /requirePlatformCapability\("support"\)/.test(bc("app/actions/superadmin/support-console.ts")))
check("B12c POSITIVE CONTROL — the 'support' user_type arm is recognised in code and not in a comment", supportTypeArm(`if (ctx.userType === "support") return true`) && !supportTypeArm(blankComments(`// ctx.userType === "support"\nconst x = 1`)))
classify("B12", "tenant support isolation", b12Key === "ok" && !supportArmPresent ? "PASS" : "PENDING", "lane 142A", `proof ${b12Key}; cross-brokerage 'support' arm ${supportArmPresent ? "present" : "gone"}`)

// B13 — CDA policy configuration (brokerage setting present + consistent)
const brokerageCols = [...(read("scripts/schema-snapshot.ts").match(/^\s*brokerages:\s*\[([^\]]*)\]/m)?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1])
const CDA_COLUMNS = ["offers_cda", "cda_onboarding_at", "non_cda_payout_default"]
const cdaSetup = bc("app/actions/brokerage-cda-setup.ts")
check("B13 the brokerage CDA setting is three live columns (offers_cda, cda_onboarding_at, non_cda_payout_default) with ONE roster-gated writer that stamps all three consistently (payout default null when CDA is offered), read by the commission reconciliation and the CDA page",
  CDA_COLUMNS.every((c) => brokerageCols.includes(c))
  && /export async function setBrokerageCdaSettingAction/.test(cdaSetup) && /offers_cda:\s*input\.offersCda/.test(cdaSetup) && /cda_onboarding_at:\s*new Date\(\)\.toISOString\(\)/.test(cdaSetup) && /non_cda_payout_default:\s*input\.offersCda \? null :/.test(cdaSetup) && /isBrokerageFinanceAdmin\(/.test(cdaSetup)
  && /\.select\("offers_cda\b[^"]*"\)/.test(bc("lib/commission/reconcile-tracking.ts")) && /\.select\("offers_cda\b[^"]*"\)/.test(bc("app/dashboard/transactions/[id]/cda/page.tsx")))
classify("B13", "CDA policy configuration", "PASS", "tenant admin (finance roster) sets it", "structural; a tenant's value is NOT_APPLICABLE live (0 closing_disclosure_agreement rows — never operated)")

// B14 — Remotion / video readiness (lane 142F's playable-output contract)
const renderCoord = bc("lib/remotion/render-coordinator.ts"), mediaHost = bc("lib/remotion/media-host.ts")
const playabilityProbeLanded = /\bftyp\b|\bmoov\b|\bEBML\b|ffprobe|playab/i.test(renderCoord + mediaHost)
const b14Key = proofState("test:video-pipeline-truth")
console.log(`    reading B14: test:video-pipeline-truth ${b14Key}; playable-output probe at the completion path ${playabilityProbeLanded ? "landed" : "pending (lane 142F)"}; live render rows 0 → NOT_APPLICABLE`)
check("B14 the video completion path and its reaper exist (finalizeCoordinatedRender, hostRenderedMedia, video-pipeline-reaper) and ONE status vocabulary (CANONICAL_VIDEO_STATUSES)",
  /export async function finalizeCoordinatedRender/.test(renderCoord) && /export async function hostRenderedMedia/.test(mediaHost) && existsSync(join(ROOT, "lib/video/video-pipeline-reaper.ts")) && /export const CANONICAL_VIDEO_STATUSES/.test(bc("lib/video/video-status.ts")))
classify("B14", "Remotion / video readiness (playable output)", b14Key === "ok" && playabilityProbeLanded ? "PASS" : "PENDING", "lane 142F", `proof ${b14Key}; probe ${playabilityProbeLanded ? "landed" : "pending"}; remotion_composition_renders 0 rows live`)

// B15 — support / incident operations
const immOps = [...(bc("lib/kernel/immediate-operations.ts").match(/export const IMMEDIATE_OPERATIONS = \[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1])
const RULING_OPS = ["tenant_creation", "user_creation", "invitation", "seat_provisioning", "billing_activation", "provider_connection", "phone_a2p"]
check(`B15 support / incident operations: the support-sla cron is registered and owned, its route runs runSupportSlaSweep, IMMEDIATE_OPERATIONS covers the ruling's operations (${immOps.length} declared), the escalation signal has a registered consumer, and tenant readiness is a health detector`,
  CRON_REGISTRY.some((e) => cronBase(e.path) === "/api/cron/support-sla") && unownedCrons([{ path: "/api/cron/support-sla" }], CRON_MANAGER).length === 0
  && /runSupportSlaSweep\(/.test(codeOf(read("app/api/cron/support-sla/route.ts"))) && RULING_OPS.every((o) => immOps.includes(o))
  && /export const OPERATION_SIGNAL_TYPE = "operation_failure_escalated"/.test(bc("lib/kernel/immediate-operations.ts")) && /handleOperationFailureEscalated/.test(codeOf(read("lib/kernel/manager-signals.ts")))
  && /"tenant_readiness"/.test(bc("lib/kernel/os-health.ts")), RULING_OPS.filter((o) => !immOps.includes(o)).join(", "))
classify("B15", "support / incident operations readiness", "PASS", "cron_manager / data_steward", "structural; support_tickets 0 rows live → NOT_APPLICABLE until operated")

// B16 — wave 143 (lane 143H): the operations documents are DERIVED from the code (scripts/operations-docs-guard.ts regenerates
// them and fails on drift), so "every environment name, every provider, every owner step is written down" is checked, not asserted.
const OPS_INV = "docs/operations/ENVIRONMENT-INVENTORY.md", OPS_CERT = "docs/operations/PROVIDER-CERTIFICATION.md"
const OPS_DOCS = [OPS_INV, OPS_CERT, "docs/operations/OWNER-SQL.md", "docs/operations/ACTIVATION-CHECKLIST.md"]
const derivedMarker = (md: string, id: string) => new RegExp(`<!-- GENERATED:${id}:BEGIN -->`).test(md)
const b16Key = proofState("test:operations-docs")
check("B16 the four operations documents exist, the inventory and the certification carry their GENERATED markers, and the guard that holds them to the code is on disk",
  OPS_DOCS.every((p) => existsSync(join(ROOT, p))) && derivedMarker(read(OPS_INV), "env-inventory") && derivedMarker(read(OPS_CERT), "provider-contracts")
  && existsSync(join(ROOT, "scripts/operations-docs-guard.ts")))
check("B16c POSITIVE CONTROL — a hand-written document with no markers is not 'derived'", !derivedMarker("# hand-written inventory\n| NAME | x |\n", "env-inventory") && derivedMarker("<!-- GENERATED:env-inventory:BEGIN -->\nx", "env-inventory"))
classify("B16", "environment inventory, provider certification, owner SQL and activation checklist derived from the code", b16Key === "ok" ? "PASS" : "PENDING", "lane 143H; the integrator registers test:operations-docs", `documents present; proof ${b16Key}`)

console.log("    ┌ blocker table (classification is the reading; the check above it is the rule)")
for (const r of blockerRows) console.log(`    │ ${r.id.padEnd(5)} ${r.classification.padEnd(17)} ${r.blocker} — who: ${r.who} — ${r.reading}`)
const tally = (["PASS", "BLOCKED", "WAITING_EXTERNAL", "PENDING", "UNSUPPORTED"] as BlockerClass[]).map((c) => `${c} ${blockerRows.filter((r) => r.classification === c).length}`).join(", ")
console.log(`    └ census: ${blockerRows.length} rows — ${tally}`)
console.log("    BLIND SPOT: this section reads CODE, HEADER STAMPS and WORKFLOW FILES, never the database or the deployment env — an env key, a Stripe price, a snapshot row, an applied policy or a Playwright run is proven only by the integrator's live check / the recorded CI run; a header stamp is the migration's own claim (test:migration-claim adjudicates it against the ledger).")

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 145 (lane 145I) — A · THE AUTONOMY BOUNDARY. Brief: "Managers coordinate through the kernel only; no
// autonomous production-code mutation without the deployment control." The healing rails already bound WHAT a
// manager may do (lib/kernel/self-healing.ts — declared playbooks only, an invented action refused, money / tenant /
// security / deletion forbidden; lib/kernel/improvement-proposals.ts — a closed subject-kind list, a human decides).
// This census holds the boundary from the other side: no runtime module (everything that ships, so everything a
// manager can reach) carries the SHAPE of a code mutation or a deploy — a source-control / package-manager / deploy
// CLI spawn, a GitHub contents / commit write, a Vercel deployment or deploy-hook call, or a file write under the
// repository source tree. The deployment control is the human PR → CI (guards + build) → Vercel promotion; nothing
// in the runtime may stand in for it. Read on comment-blanked source with strings intact (a URL is a literal),
// each shape with a positive control.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[A · autonomy boundary — managers act through the kernel's declared rails; nothing autonomous mutates production code or deploys]")
const CLI_NAMES = ["g" + "it", "npm", "npx", "pnpm", "yarn", "vercel", "gh", "supabase"]
const CLI_SPAWN = new RegExp(`\\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\\(\\s*["'\`](?:${CLI_NAMES.join("|")})\\b`)
/** PURE — the code-mutation / deploy shapes in one comment-blanked module (strings intact). */
function codeMutationShapes(src: string): string[] {
  const out: string[] = []
  if (CLI_SPAWN.test(src)) out.push("spawns a source-control / package-manager / deploy CLI")
  if (/api\.github\.com[^"'`]*\/(?:contents|git\/(?:commits|refs|trees|blobs)|pulls|merges)\b/.test(src) || /\.(?:createOrUpdateFileContents|createCommit|updateRef|createRef)\(/.test(src)) out.push("writes to a GitHub repository")
  if (/\/v\d+\/deployments\b|\/v1\/integrations\/deploy\/|api\.vercel\.com\/[^"'`]*deploy/.test(src)) out.push("creates a Vercel deployment / calls a deploy hook")
  if (/\b(?:writeFile|writeFileSync|appendFile|appendFileSync|rm|rmSync|unlink|unlinkSync|rename|renameSync)\(\s*(?:(?:path\.)?(?:join|resolve)\(\s*process\.cwd\(\)|["'`](?:\.\/)?(?:app|lib|scripts|supabase|components|hooks|remotion)\/)/.test(src)) out.push("writes / deletes a file under the repository source tree")
  return out
}
check("A1 POSITIVE CONTROL — every code-mutation / deploy shape is recognised in code and NOT in a comment; a tmpdir media write and the custom-domain API are not shapes",
  codeMutationShapes(blankComments(`await execFile("${CLI_NAMES[0]}", ["commit", "-am", "x"])`)).length === 1
  && codeMutationShapes(blankComments(`await fetch("https://api.github.com/repos/o/r/contents/lib/x.ts", { method: "PUT" })`)).length === 1
  && codeMutationShapes(blankComments("await fetch(`https://api.vercel.com/v13/deployments?teamId=${t}`, { method: \"POST\" })")).length === 1
  && codeMutationShapes(blankComments(`await writeFile(join(process.cwd(), "lib/kernel/x.ts"), src)`)).length === 1
  && codeMutationShapes(blankComments(`// await execFile("${CLI_NAMES[0]}", ["push"])\n/* fetch("https://api.vercel.com/v13/deployments") */ const x = 1`)).length === 0
  && codeMutationShapes(blankComments("await fs.writeFile(join(os.tmpdir(), \"in.mp4\"), buf)\nawait fetch(`${VERCEL_API}/v10/projects/${p}/domains`)")).length === 0)
{
  const hits = RUNTIME.map((f) => [f, codeMutationShapes(RT.get(f)?.bc ?? "")] as const).filter(([, h]) => h.length > 0)
  check(`A2 no runtime module (${RUNTIME.length} files) carries a code-mutation or deploy shape — the deployment control (human PR → CI guards + build → promotion) is never bypassed`,
    hits.length === 0, hits.map(([f, h]) => `${f}: ${h.join("; ")}`).join(" | "))
  const proposalSrc = bc("lib/kernel/improvement-proposals.ts")
  const kinds = [...(proposalSrc.match(/export const PROPOSAL_SUBJECT_KINDS\s*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/["']([a-z_]+)["']/g)].map((m) => m[1])
  const CODE_KIND = /code|deploy|migration|schema|sql|release|commit/
  check(`A3 the improvement-proposal subject kinds (${kinds.join(", ")}) name no code / deploy / migration / SQL kind — a manager can PROPOSE policy, never a code change`,
    kinds.length >= 5 && !kinds.some((k) => CODE_KIND.test(k)), kinds.filter((k) => CODE_KIND.test(k)).join(", "))
  const healSrc = bc("lib/kernel/self-healing.ts")
  const lib = healSrc.split(/export const SELF_HEAL_PLAYBOOKS\s*=\s*\{/)[1]?.split(/\n\}/)[0] ?? ""
  const playbooks = [...lib.matchAll(/^\s{2}([a-z_]+)\s*:\s*\{\s*label:\s*"([^"]*)"/gm)].map((m) => ({ key: m[1], label: m[2] }))
  const codeBooks = playbooks.filter((p) => CODE_KIND.test(p.key) || /\b(code|deploy|commit|migration|release)\b/i.test(p.label))
  check(`A4 the self-healing playbook library (${playbooks.length} declared) holds no code / deploy / migration action — healing re-runs, re-syncs, re-renders and hands off; it never edits code`,
    playbooks.length >= 8 && codeBooks.length === 0, codeBooks.map((p) => p.key).join(", "))
  const healRaw = read("lib/kernel/self-healing.ts")
  check("A5 the self-healing selection validator exists and refuses an INVENTED action and SQL in a parameter (both refusals present)",
    /export function validatePlaybookSelection/.test(healSrc) && /is not a declared playbook/.test(healRaw) && /never LLM → SQL/.test(healRaw))
  console.log(`    reading: ${hits.length} runtime module(s) with a code-mutation / deploy shape · ${kinds.length} proposal kinds · ${playbooks.length} healing playbooks (${playbooks.map((p) => p.key).join(", ")})`)
  console.log("    BLIND SPOT: a shape assembled at runtime (a CLI name or a URL built from variables, a dynamic import of a deploy SDK) is invisible; the Vercel API is allowed for custom-domain attach only (lib/platform/custom-domains.ts), which changes routing config, not code.")
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 141 (lane 141J) — THE RELEASE GATE.
// Owner (2026-10-14): "RELEASE GATE: READY requires every PASS in the owner's list (security, tenant
// isolation, role safety, brokerage identity, subscriber migration, Stripe proration, provisioning,
// users/invites, website, custom domain, transaction providers, e-sign, CDA, legal description, CRM
// rules, lead magnets, AI creation, QR/barcode, business card scanner, coupons, A2P, provider
// experience, UI wiring, mobile, self-healing, build/CI). Green guards alone are NOT READY."
// Managers: only the ones registered in lib/kernel/manager-registry.ts MANAGERS at HEAD — the
// registered recruiting_manager included (owner, 2026-10-14) — never an invented one.
// ═════════════════════════════════════════════════════════════════════════════

// ── G · RELEASE GATE ─────────────────────────────────────────────────────────
console.log("\n[G · release gate — every owner gate → the proofs + canaries that certify it; no proof ⇒ NOT CERTIFIED]")
/** The owner's list, verbatim order (the ruling). */
const OWNER_GATE_NAMES = ["security", "tenant isolation", "role safety", "brokerage identity", "subscriber migration", "Stripe proration", "provisioning", "users/invites", "website", "custom domain", "transaction providers", "e-sign", "CDA", "legal description", "CRM rules", "lead magnets", "AI creation", "QR/barcode", "business card scanner", "coupons", "A2P", "provider experience", "UI wiring", "mobile", "self-healing", "build/CI"] as const
interface GateSpec {
  gate: string
  /** package.json test:* keys. Lanes 141A–I's (and 142A–G's) keys are named by CONTRACT (their prompts): while a key is absent the gate reads NOT CERTIFIED. */
  proofs: string[]
  /** scripts/canaries roster keys (CANARY_KEYS); a canary with a WAVE141 HOOK still pending does not certify. */
  canaries: string[]
  /** Lane 141K: when a canary carries hooks for SEVERAL lanes' contracts, the lanes whose pending hook blocks THIS
   *  gate (the lead-magnet canary carries 141E AI-draft/attribution hooks AND the 141F QR allow-list hook — the
   *  QR/barcode gate waits on 141F, not on 141E). Omitted = any pending hook on the canary blocks the gate. */
  hookLanes?: string[]
  /** Workflow files that must exist for the in-repo half of a CI gate. */
  ci?: string[]
  /** A verdict this guard cannot read (it lives outside the repo) — the gate can only reach EXTERNAL, never CERTIFIED, here. */
  external?: string
  /** Wave 142 (lane 142I): the lanes whose contracts the gate waits on — documentation beside hookLanes. */
  lanes?: string[]
}
interface ReleaseGate extends GateSpec { gate: (typeof OWNER_GATE_NAMES)[number] }
const RELEASE_GATES: ReleaseGate[] = [
  // Wave 142 (lane 142I): the lane contracts of wave 142 are added to the gates they certify — a key absent at HEAD
  // reads NOT CERTIFIED until the lane lands (the wave-141 rule, unchanged). test:support-isolation is lane 142A's.
  { gate: "security", proofs: ["test:secrets-rls", "test:credential-migration", "test:rls-public-grant", "test:rls-anon-escape", "test:webhook-contract", "test:production-readiness", "test:support-isolation"], canaries: [], lanes: ["142A"] },
  { gate: "tenant isolation", proofs: ["test:tenant-scope", "test:conditional-tenant-predicate", "test:sessionless-use-server-census", "test:brokerage-identity", "test:support-isolation"], canaries: ["seat", "same-name-brokerage"], lanes: ["142A"] },
  { gate: "role safety", proofs: ["test:role-vocabulary", "test:immediate-operations"], canaries: ["crm-inbound"], hookLanes: ["141B"] },
  { gate: "brokerage identity", proofs: ["test:brokerage-identity"], canaries: ["solo-subscriber", "same-name-brokerage"] },
  { gate: "subscriber migration", proofs: ["test:brokerage-identity"], canaries: ["brokerage-adoption"] },
  { gate: "Stripe proration", proofs: ["test:coupons-and-handoff", "test:stripe-webhook-events"], canaries: ["brokerage-adoption"] },
  { gate: "provisioning", proofs: ["test:subscriber-convergence", "test:tenant-readiness", "test:tenant-baseline", "test:tenant-provisioning-loops"], canaries: ["subscriber", "seat"] },
  { gate: "users/invites", proofs: ["test:seat-user-convergence", "test:immediate-operations"], canaries: ["seat", "user-invite"] },
  { gate: "website", proofs: ["test:tenant-baseline", "test:tenant-creation"], canaries: ["subscriber"] },
  { gate: "custom domain", proofs: ["test:domain-api", "test:custom-domain-flow"], canaries: ["custom-domain"] },
  { gate: "transaction providers", proofs: ["test:transaction-provider-matrix", "test:form-wizard-esign", "test:provider-adapter", "test:listing-offer-lifecycle"], canaries: ["transaction-provider"], lanes: ["142B"] },
  { gate: "e-sign", proofs: ["test:form-wizard-esign", "test:transaction-provider-matrix", "test:listing-offer-lifecycle"], canaries: ["cda-esign", "transaction-provider"], lanes: ["142B"] },
  { gate: "CDA", proofs: ["test:cda-flow", "test:cda-process-chain", "test:cda-esign", "test:transaction-provider-matrix", "test:cda-closing-flow"], canaries: ["cda-esign"], lanes: ["142C"] },
  { gate: "legal description", proofs: ["test:transaction-provider-matrix", "test:cda-closing-flow"], canaries: ["legal-description"], lanes: ["142C"] },
  { gate: "CRM rules", proofs: ["test:crm-boundaries", "test:crm-pull", "test:crm-sync-credential"], canaries: ["crm-outbound", "crm-inbound"] },
  { gate: "lead magnets", proofs: ["test:lead-magnet-creation", "test:lead-magnet-flow", "test:lead-magnet-embed", "test:autonomous-marketing"], canaries: ["lead-magnet"], lanes: ["142E"] },
  { gate: "AI creation", proofs: ["test:lead-magnet-creation", "test:ai-routing-coverage", "test:cost-completeness", "test:autonomous-marketing"], canaries: ["lead-magnet"], lanes: ["142E"] },
  { gate: "QR/barcode", proofs: ["test:qr-and-card-scanner", "test:qr-registry", "test:marketing-qr"], canaries: ["lead-magnet"], hookLanes: ["141F"] },
  { gate: "business card scanner", proofs: ["test:qr-and-card-scanner", "test:entity-types", "test:immediate-enrichment"], canaries: ["business-card"], lanes: ["142D"] },
  { gate: "coupons", proofs: ["test:coupons-and-handoff", "test:plan-catalog"], canaries: ["coupon"] },
  { gate: "A2P", proofs: ["test:phone-a2p-automation", "test:tenant-readiness"], canaries: [] },
  { gate: "provider experience", proofs: ["test:ui-wiring-census", "test:integration-status", "test:provider-adapter", "test:production-readiness"], canaries: [] },
  { gate: "UI wiring", proofs: ["test:ui-wiring-census", "test:no-dead-components", "test:dangling-links", "test:orphan-routes"], canaries: [] },
  { gate: "mobile", proofs: ["test:ui-wiring-census", "test:mobile-readiness"], canaries: ["mobile"] },
  { gate: "self-healing", proofs: ["test:self-healing", "test:os-health", "test:healing-policy"], canaries: ["self-healing"] },
  { gate: "build/CI", proofs: ["test:proxy-graph-budget"], canaries: [], ci: [".github/workflows/build.yml", ".github/workflows/guards.yml"], external: "the build + guards workflow runs green on the RELEASE commit — read from GitHub by the integrator, never from this repo" },
]
type CanaryState = "ok" | "unknown" | "pending"
interface GateVerdict { gate: string; state: "CERTIFIED" | "NOT CERTIFIED" | "EXTERNAL"; owner: string; proofs: Array<{ key: string; state: ProofState }>; canaries: Array<{ key: string; state: CanaryState; lanes: string[] }>; reasons: string[] }
interface GateEnv {
  scripts: Record<string, string>
  /** Every guard* chain joined — membership is the word-boundary rule, never a position. */
  chain: string
  fileExists: (rel: string) => boolean
  roster: readonly string[]
  /** Pending WAVE141 hooks by canary key → lanes. */
  pending: Map<string, string[]>
  /** proof key → accountable manager (MAINTENANCE_DOMAINS); the owner of a gate is the owner of its first registered proof. */
  ownerOf: (proof: string) => string | null
  managers: ReadonlySet<string>
}
/** PURE — one gate's verdict from the environment. */
function certifyGate(g: GateSpec, env: GateEnv): GateVerdict {
  // ONE proof-state rule (proofStateFor, section B) — the blockers table and both gate tables read it.
  const proofs = g.proofs.map((key) => ({ key, state: proofStateFor(key, env.scripts, env.chain, env.fileExists) }))
  const canaries = g.canaries.map((key) => {
    if (!env.roster.includes(key)) return { key, state: "unknown" as CanaryState, lanes: [] }
    // Lane 141K: only the lanes this gate's contract names block it (hookLanes); unnamed = every pending hook blocks.
    const lanes = (env.pending.get(key) ?? []).filter((l) => !g.hookLanes || g.hookLanes.includes(l))
    return { key, state: (lanes.length ? "pending" : "ok") as CanaryState, lanes }
  })
  const reasons: string[] = []
  for (const p of proofs) if (p.state !== "ok") reasons.push(`${p.key} ${p.state === "absent" ? "not registered (lane contract not landed)" : p.state === "unchained" ? "registered but in NO guard chain (certifies nothing in CI)" : "script file missing"}`)
  for (const c of canaries) if (c.state !== "ok") reasons.push(`canary ${c.key} ${c.state === "unknown" ? "not in the roster" : `WAVE141 HOOK pending (${c.lanes.join(", ")})`}`)
  for (const f of g.ci ?? []) if (!env.fileExists(f)) reasons.push(`${f} missing`)
  const ownerProof = proofs.find((p) => p.state !== "absent" && env.ownerOf(p.key))
  const owner = ownerProof ? env.ownerOf(ownerProof.key)! : "unassigned (no registered proof)"
  if (owner !== "unassigned (no registered proof)" && !env.managers.has(owner)) reasons.push(`owner ${owner} is not a registered manager`)
  const clean = reasons.length === 0
  return { gate: g.gate, state: clean ? (g.external ? "EXTERNAL" : "CERTIFIED") : "NOT CERTIFIED", owner, proofs, canaries, reasons: g.external && clean ? [`external verdict required: ${g.external}`] : reasons }
}
// guardChain is defined once in section B (wave 142) and read here.
const proofOwner = new Map<string, string>()
for (const d of Object.values(MAINTENANCE_DOMAINS) as Array<{ manager: string; proof: string }>) if (!proofOwner.has(d.proof)) proofOwner.set(d.proof, d.manager)
const census = hookCensus()
const pendingByCanary = new Map<string, string[]>()
for (const h of census.pending) pendingByCanary.set(h.canary, [...new Set([...(pendingByCanary.get(h.canary) ?? []), h.lane])])
const gateEnv: GateEnv = { scripts: pkg.scripts, chain: guardChain, fileExists: (rel) => existsSync(join(ROOT, rel)), roster: CANARY_KEYS, pending: pendingByCanary, ownerOf: (p) => proofOwner.get(p) ?? null, managers: new Set(Object.keys(MANAGERS)) }
const verdicts = RELEASE_GATES.map((g) => certifyGate(g, gateEnv))
const certified = verdicts.filter((v) => v.state === "CERTIFIED"), external = verdicts.filter((v) => v.state === "EXTERNAL"), notCertified = verdicts.filter((v) => v.state === "NOT CERTIFIED")
const mark = (s: ProofState | CanaryState) => (s === "ok" ? "✓" : s === "pending" ? "⏳" : "✗")
for (const v of verdicts) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(22)} owner ${v.owner.padEnd(22)} proofs ${v.proofs.map((p) => `${p.key.replace(/^test:/, "")}${mark(p.state)}`).join(" ")}${v.canaries.length ? `  canaries ${v.canaries.map((c) => `${c.key}${mark(c.state)}${c.lanes.length ? `(${c.lanes.join("+")})` : ""}`).join(" ")}` : ""}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const allProofs = [...new Set(RELEASE_GATES.flatMap((g) => g.proofs))]
const absentProofs = allProofs.filter((k) => !pkg.scripts[k]), unchainedProofs = allProofs.filter((k) => pkg.scripts[k] && !new RegExp(`npm run ${esc(k)}(\\s|&|$)`).test(guardChain))
console.log(`    census: ${RELEASE_GATES.length} owner gates; ${allProofs.length} distinct proofs named — ${allProofs.length - absentProofs.length - unchainedProofs.length} registered+chained, ${unchainedProofs.length} registered but unchained (${unchainedProofs.join(", ") || "none"}), ${absentProofs.length} not landed (${absentProofs.join(", ") || "none"}); ${CANARY_KEYS.length} canaries in the roster; ${WAVE141_HOOKS.length} WAVE141 hooks — ${census.pending.length} pending, ${census.landed.length} landed`)
console.log("    BLIND SPOT: a proof that is registered and chained certifies its gate only as far as its own assertions reach — this table is the MAP, the proofs are the evidence; a canary hook landing is read from stripped source (the lane's module exists), not from the canary having run.")
check(`G1 the gate table names every owner gate exactly once (${OWNER_GATE_NAMES.length})`, RELEASE_GATES.length === OWNER_GATE_NAMES.length && OWNER_GATE_NAMES.every((n) => RELEASE_GATES.filter((g) => g.gate === n).length === 1), OWNER_GATE_NAMES.filter((n) => RELEASE_GATES.filter((g) => g.gate === n).length !== 1).join(", "))
check("G2 every gate names at least one proof (a gate with no proof can never be certified — a table defect, not a reading)", RELEASE_GATES.every((g) => g.proofs.length > 0), RELEASE_GATES.filter((g) => !g.proofs.length).map((g) => g.gate).join(", "))
check("G3 every canary a gate names is in the runner's roster and on disk", RELEASE_GATES.every((g) => g.canaries.every((c) => (CANARY_KEYS as readonly string[]).includes(c) && existsSync(join(ROOT, `scripts/canaries/${c}.ts`)))), RELEASE_GATES.flatMap((g) => g.canaries.filter((c) => !(CANARY_KEYS as readonly string[]).includes(c) || !existsSync(join(ROOT, `scripts/canaries/${c}.ts`)))).join(", "))
check("G4 every roster canary exists on disk and every WAVE141 hook names a roster canary (the census cannot point at nothing)", CANARY_KEYS.every((k) => existsSync(join(ROOT, `scripts/canaries/${k}.ts`))) && WAVE141_HOOKS.every((h) => (CANARY_KEYS as readonly string[]).includes(h.canary)), "")
check("G5 every REGISTERED proof the table names has a MAINTENANCE_DOMAINS owner that is a registered manager (the roster is the registry's, recruiting_manager included)", allProofs.filter((k) => pkg.scripts[k]).every((k) => !proofOwner.has(k) || Object.keys(MANAGERS).includes(proofOwner.get(k)!)), "")
check("G6 POSITIVE CONTROL — a gate naming an unregistered proof is NOT CERTIFIED; one naming a registered+chained proof and a hook-free canary is CERTIFIED; an unchained proof is a reason; a pending hook is a reason; a pending hook of a lane the gate's hookLanes does NOT name is not (and one it names is); an invented owner is refused and recruiting_manager is accepted",
  (() => {
    const env: GateEnv = { scripts: { "test:spec": "tsx scripts/spec.ts", "test:unchained": "tsx scripts/spec.ts" }, chain: "npm run test:spec && npm run test:specialist", fileExists: () => true, roster: ["spec-canary", "hooked"], pending: new Map([["hooked", ["141Z"]]]), ownerOf: (p) => (p === "test:spec" ? "recruiting_manager" : null), managers: new Set(Object.keys(MANAGERS)) }
    const a = certifyGate({ gate: "coupons", proofs: ["test:absent"], canaries: [] }, env)
    const b = certifyGate({ gate: "coupons", proofs: ["test:spec"], canaries: ["spec-canary"] }, env)
    const c2 = certifyGate({ gate: "coupons", proofs: ["test:unchained"], canaries: [] }, env)
    const d = certifyGate({ gate: "coupons", proofs: ["test:spec"], canaries: ["hooked"] }, env)
    const e = certifyGate({ gate: "coupons", proofs: ["test:spec"], canaries: [] }, { ...env, ownerOf: () => "growth_manager" })
    const f = certifyGate({ gate: "coupons", proofs: ["test:spec"], canaries: ["hooked"], hookLanes: ["141Y"] }, env)
    const g2 = certifyGate({ gate: "coupons", proofs: ["test:spec"], canaries: ["hooked"], hookLanes: ["141Z"] }, env)
    return a.state === "NOT CERTIFIED" && b.state === "CERTIFIED" && b.owner === "recruiting_manager" && c2.state === "NOT CERTIFIED" && /NO guard chain/.test(c2.reasons[0]) && d.state === "NOT CERTIFIED" && /141Z/.test(d.reasons[0]) && e.state === "NOT CERTIFIED" && /not a registered manager/.test(e.reasons[0]) && f.state === "CERTIFIED" && g2.state === "NOT CERTIFIED" && /141Z/.test(g2.reasons[0])
  })())
check("G7 POSITIVE CONTROL — the hook census reads STRIPPED source: a probe over a module that names its token only in a comment answers null (the harness strips before every probe)", (() => { const specimen = "// declared_affiliation\nexport const x = 1\n"; return !/\bdeclared_affiliation\b/.test(stripComments(specimen)) && /\bdeclared_affiliation\b/.test(specimen) })())
/** PURE — the gate rows of the matrix's release-gate section: a FIVE-cell table (gate | proofs | canaries |
 *  owner | reading) so section X's six-cell capability parser never reads a gate as a capability. */
function parseGateRows(section: string): string[] {
  return section.split("\n").filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
    .filter((cells) => cells.length === 5 && !/^-+$/.test(cells[0]) && !/^gate$/i.test(cells[0])).map((cells) => cells[0].toLowerCase())
}
const gateDoc = matrix.split(/^## /m).find((s) => /^Wave 141 release gate/i.test(s)) ?? ""
const gateRows = parseGateRows(gateDoc)
const gateDocMissing = OWNER_GATE_NAMES.filter((n) => !gateRows.includes(n.toLowerCase()))
check("G8a POSITIVE CONTROL — the gate-row parser reads a five-cell row, skips the header and the rule, and ignores a six-cell capability row", parseGateRows("| Gate | P | C | O | R |\n|---|---|---|---|---|\n| coupons | a | b | c | d |\n| six | a | b | c | d | e |").join() === "coupons" && parseMatrixRows("| coupons | a | b | c | d |").length === 0)
check(`G8 docs/architecture/READINESS-MATRIX.md carries the release-gate table with a row per owner gate (${gateRows.length}/${OWNER_GATE_NAMES.length})`, gateDoc.length > 0 && gateDocMissing.length === 0, gateDocMissing.join(", "))
check("G9 the production architecture doc names the release gate section", /release gate/i.test(doc))

// ── G′ · WAVE 142 GATES (lane 142I) ──────────────────────────────────────────
// The wave-142 ruling's FINAL VERIFICATION list (the lane-J canary areas): security/support, listing, offer,
// FormWizard, preliminary HUD/CD, CDA, commissions/payment, lifetime, intelligence, marketing, video,
// AI/support/education, commercial/platform. Each maps to the proof keys lanes 142A–G register BY CONTRACT
// (their prompts) plus the chained survivors that already certify the area; `hookLanes` names the lane whose
// pending canary hook blocks the gate (the same rule as the wave-141 table). The canary column is lane 142J's
// (scripts/canaries/*): it is EMPTY here on purpose — the integrator fills it from lane J's notes, and G3 then
// holds every named canary to the roster.
console.log("\n[G′ · wave 142 gates — the ruling's thirteen areas → the lane contracts (A–G) + chained survivors]")
const WAVE142_LANE_IDS = ["142A", "142B", "142C", "142D", "142E", "142F", "142G", "142H", "142I", "142J"]
/** The proof keys lanes 142A–G register, BY CONTRACT — read from $S/prompt142A…G (one owner per key). */
const WAVE142_CONTRACT_PROOFS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "142A": ["test:support-isolation"], "142B": ["test:listing-offer-lifecycle"], "142C": ["test:cda-closing-flow"],
  "142D": ["test:immediate-enrichment", "test:entity-types"], "142E": ["test:autonomous-marketing"], "142F": ["test:video-pipeline-truth"], "142G": ["test:ai-by-your-side"],
})
const WAVE142_GATES: GateSpec[] = [
  { gate: "security/support", lanes: ["142A"], hookLanes: ["142A"], proofs: ["test:support-isolation", "test:cross-tenant-read", "test:platform-discriminator", "test:support-console"], canaries: [] },
  { gate: "listing", lanes: ["142B"], hookLanes: ["142B"], proofs: ["test:listing-offer-lifecycle", "test:listing-compliance-loop", "test:listing-documents-gate", "test:esign-execution-loop"], canaries: [] },
  { gate: "offer", lanes: ["142B"], hookLanes: ["142B"], proofs: ["test:listing-offer-lifecycle", "test:offer-compliance-loop", "test:transaction-creation-gate", "test:esign-execution-loop"], canaries: [] },
  { gate: "FormWizard", lanes: ["142B"], hookLanes: ["142B"], proofs: ["test:listing-offer-lifecycle", "test:form-wizard-esign", "test:transaction-provider-matrix"], canaries: [] },
  { gate: "preliminary HUD/CD", lanes: ["142C"], hookLanes: ["142C"], proofs: ["test:cda-closing-flow", "test:cda-flow"], canaries: [] },
  { gate: "CDA", lanes: ["142C"], hookLanes: ["142C"], proofs: ["test:cda-closing-flow", "test:cda-esign", "test:cda-delivery"], canaries: [] },
  { gate: "commissions/payment", lanes: ["142C"], hookLanes: ["142C"], proofs: ["test:cda-closing-flow", "test:commission-ledger-sync", "test:commission-finalization"], canaries: [] },
  { gate: "lifetime", lanes: ["142C"], hookLanes: ["142C"], proofs: ["test:cda-closing-flow", "test:lifetime-ledger", "test:conversion-finality"], canaries: [] },
  { gate: "intelligence", lanes: ["142D"], hookLanes: ["142D"], proofs: ["test:entity-types", "test:immediate-enrichment", "test:business-card-classification", "test:enrichment-one-rail", "test:provider-adapter"], canaries: [] },
  { gate: "marketing", lanes: ["142E"], hookLanes: ["142E"], proofs: ["test:autonomous-marketing", "test:lead-magnet-creation", "test:topic-claim-scope"], canaries: [] },
  { gate: "video", lanes: ["142F"], hookLanes: ["142F"], proofs: ["test:video-pipeline-truth", "test:render-from-approval", "test:did-live-agent"], canaries: [] },
  { gate: "AI/support/education", lanes: ["142G"], hookLanes: ["142G"], proofs: ["test:ai-by-your-side", "test:immediate-operations", "test:curriculum-author"], canaries: [] },
  { gate: "commercial/platform", lanes: ["142H", "142I", "142J"], hookLanes: ["142H", "142I", "142J"], proofs: ["test:production-readiness", "test:tenant-readiness", "test:subscriber-convergence", "test:coupons-and-handoff", "test:ui-wiring-census", "test:canaries"], canaries: [] },
]
const verdicts142 = WAVE142_GATES.map((g) => certifyGate(g, gateEnv))
const certified142 = verdicts142.filter((v) => v.state === "CERTIFIED"), notCertified142 = verdicts142.filter((v) => v.state !== "CERTIFIED")
for (const v of verdicts142) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(22)} owner ${v.owner.padEnd(22)} lanes ${(WAVE142_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(14)} proofs ${v.proofs.map((p) => `${p.key.replace(/^test:/, "")}${mark(p.state)}`).join(" ")}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys = Object.values(WAVE142_CONTRACT_PROOFS).flat()
const contractLanded = contractKeys.filter((k) => proofState(k) === "ok"), contractPending = contractKeys.filter((k) => proofState(k) === "absent"), contractUnchained = contractKeys.filter((k) => proofState(k) === "unchained")
console.log(`    census: ${WAVE142_GATES.length} wave-142 gates; ${contractKeys.length} lane contract keys — ${contractLanded.length} landed+chained (${contractLanded.join(", ") || "none"}), ${contractUnchained.length} registered but unchained (${contractUnchained.join(", ") || "none"}), ${contractPending.length} pending (${contractPending.join(", ") || "none"}); canary column: lane 142J's (empty here by design)`)
check("G10 every wave-142 gate names ≥1 proof and waits on a wave-142 lane (hookLanes ⊆ the lane ids); every lane contract key (A–G) is named by ≥1 wave-142 gate",
  WAVE142_GATES.every((g) => g.proofs.length > 0 && (g.hookLanes ?? []).length > 0 && g.hookLanes!.every((l) => WAVE142_LANE_IDS.includes(l))) && contractKeys.every((k) => WAVE142_GATES.some((g) => g.proofs.includes(k))),
  contractKeys.filter((k) => !WAVE142_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G11 no contract key is claimed by two lanes, and every non-contract proof a wave-142 gate names is registered + chained TODAY (a survivor named here must already certify)",
  new Set(contractKeys).size === contractKeys.length && WAVE142_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys.includes(k)).every((k) => proofState(k) === "ok"),
  WAVE142_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys.includes(k) && proofState(k) !== "ok").join(", "))
check("G12 POSITIVE CONTROL — a wave-142 gate naming an absent contract key reads NOT CERTIFIED 'not registered (lane contract not landed)'; a 142-lane hook pending on a named canary blocks only a gate whose hookLanes names that lane",
  (() => {
    const env142: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: ["hooked142"], pending: new Map([["hooked142", ["142F"]]]), ownerOf: () => "data_steward" }
    const a = certifyGate({ gate: "specimen", proofs: ["test:__wave142_specimen__"], canaries: [], hookLanes: ["142Z"] }, env142)
    const b = certifyGate({ gate: "video", proofs: ["test:spec"], canaries: ["hooked142"], hookLanes: ["142F"] }, env142)
    const c3 = certifyGate({ gate: "marketing", proofs: ["test:spec"], canaries: ["hooked142"], hookLanes: ["142E"] }, env142)
    return a.state === "NOT CERTIFIED" && /not registered/.test(a.reasons[0]) && b.state === "NOT CERTIFIED" && /142F/.test(b.reasons[0]) && c3.state === "CERTIFIED"
  })())
const gateDoc142 = matrix.split(/^## /m).find((s) => /^Wave 142 release gate/i.test(s)) ?? ""
const gateRows142 = parseGateRows(gateDoc142)
console.log(`    reading: READINESS-MATRIX.md "Wave 142 release gate" section ${gateDoc142 ? `present — ${gateRows142.length} gate row(s)` : "absent (lane 142J writes it; the integrator fills the canary column from its notes)"}`)
check("G13 when the matrix carries a wave-142 release-gate section, it has a five-cell row per wave-142 gate (the rule applies the moment the section lands)",
  !gateDoc142 || WAVE142_GATES.every((g) => gateRows142.includes(g.gate.toLowerCase())), WAVE142_GATES.filter((g) => !gateRows142.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 145 (lane 145I) — G″ · THE WAVE-145 CLOSURE GATES. The owner's 2026-10-27 rulings, grouped by the lane-J canary
// areas (security · listings · financial onboarding · providers/channels · lead/contact · signals · marketing ·
// compliance/UX) plus this lane's managers/production closure and lane J's canary runner. Each gate names the CHAINED
// survivors that already certify its area and the NEW proof keys its lane published ("## package.json keys to add" in
// $S/lane145X-notes.md, collected by lane 145I — the one editor of the registry this wave). A lane that had NOT
// published when lane 145I closed is `null` here: every gate waiting on it reads NOT CERTIFIED with that reason, never
// silently green. Ruling 23 ("form-bucket security is release-blocking until the live storage policies are applied and
// verified") is the security gate's EXTERNAL verdict until every brokerage-forms storage.objects migration of lane
// 145A carries the applied stamp (the MCP cannot alter storage.objects — 42501 — so the owner applies it in the SQL
// editor with OWNER-SQL §F's verification queries); the stamp is read through the ONE classifier (claimOf).
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G″ · wave 145 gates — the owner's 2026-10-27 rulings → the lane contracts (145A–J) + chained survivors]")
const WAVE145_LANE_IDS = ["145A", "145B", "145C", "145D", "145E", "145F", "145G", "145H", "145I", "145J"] as const
/** NEW proof keys per wave-145 lane (null = the lane had not published its notes when lane 145I closed). */
const WAVE145_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE145_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "145A": ["test:transfer-classification"], "145B": ["test:listing-coming-soon-live-date"], "145C": ["test:agreement-governance"], "145D": ["test:channel-provider-matrix"], "145E": [],
  "145F": ["test:lifetime-signals"], "145G": ["test:content-distribution"], "145H": ["test:accessibility-preferences", "test:team-checklist"], "145I": [], "145J": ["test:wave145-canaries"],
})
const contract145 = (lane: (typeof WAVE145_LANE_IDS)[number]) => WAVE145_CONTRACT_PROOFS[lane] ?? []
/** Lane 145A's form-bucket policy migrations (its assigned range m854–m855) that touch storage.objects for brokerage-forms. */
const FORM_BUCKET_POLICY_MIGRATIONS = [854, 855].map(migrationNamed).filter((f): f is string => !!f)
  .filter((f) => { const sql = read(`${MIG}/${f}`); return /storage\.objects/i.test(sql) && /brokerage-forms/.test(sql) })
const formBucketApplied = FORM_BUCKET_POLICY_MIGRATIONS.length > 0 && FORM_BUCKET_POLICY_MIGRATIONS.every((f) => stampOf(f) === "applied")
const FORM_BUCKET_EXTERNAL = formBucketApplied ? undefined
  : `ruling 23 — the brokerage-forms storage.objects policies (${FORM_BUCKET_POLICY_MIGRATIONS.join(", ") || "lane 145A's m854–m855, not in the tree"}; docs/operations/OWNER-SQL.md §F) are applied in the owner SQL editor and verified with §F's queries — release-blocking until the migration carries the applied stamp`
interface Wave145Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE145_LANE_IDS)[number]> }
const WAVE145_GATES: Wave145Gate[] = [
  { gate: "security", rulings: "23, 24", lanes: ["145A"], hookLanes: ["145A"], canaries: [], external: FORM_BUCKET_EXTERNAL,
    proofs: ["test:tenant-scope", "test:brokerage-identity", "test:form-wizard-esign", "test:support-isolation", ...contract145("145A")] },
  { gate: "listings", rulings: "1, 2", lanes: ["145B"], hookLanes: ["145B"], canaries: [],
    proofs: ["test:listing-offer-lifecycle", "test:journey-promotion-gates", "test:listing-compliance-loop", ...contract145("145B")] },
  { gate: "financial onboarding", rulings: "3–10", lanes: ["145C"], hookLanes: ["145C"], canaries: [],
    proofs: ["test:agreement-waterfall", "test:cap-cycle", "test:concession-ledger", "test:closing-compliance", "test:proposal-compliance-gate", "test:referral-payouts", ...contract145("145C")] },
  { gate: "providers/channels", rulings: "13", lanes: ["145D"], hookLanes: ["145D"], canaries: [],
    proofs: ["test:vendor-retirement", "test:provider-readiness", "test:provider-cost-routing", "test:egress-coverage", ...contract145("145D")] },
  { gate: "lead/contact", rulings: "15, 16, 17", lanes: ["145E"], hookLanes: ["145E"], canaries: [],
    proofs: ["test:intent-driven-followup", "test:next-best-experience", "test:conversion-welcome", "test:welcome-avatar-video", "test:conversion-finality", "test:speed-to-lead", ...contract145("145E")] },
  { gate: "signals", rulings: "11, 12, 14", lanes: ["145F"], hookLanes: ["145F"], canaries: [],
    proofs: ["test:signal-integrity", "test:versium-capability-matrix", "test:enrichment-one-rail", "test:local-intel", ...contract145("145F")] },
  { gate: "marketing", rulings: "19, 20, 22", lanes: ["145G"], hookLanes: ["145G"], canaries: [],
    proofs: ["test:brand-listening", "test:book-publishing", "test:tv-spot", "test:content-studio", ...contract145("145G")] },
  { gate: "compliance/UX", rulings: "18, 21", lanes: ["145H"], hookLanes: ["145H"], canaries: [],
    proofs: ["test:adaptive-vocabulary", "test:closing-compliance", "test:education-delivery", "test:check-vocabulary", ...contract145("145H")] },
  { gate: "managers/production", rulings: "brief 145I (chains, registry, autonomy boundary)", lanes: ["145I"], hookLanes: ["145I"], canaries: [],
    proofs: ["test:parent-child-graph", "test:manager-ownership", "test:production-readiness", "test:orphaned-children", "test:manager-cross-cooperation", ...contract145("145I")] },
  { gate: "canaries", rulings: "every ruling + contracts C1–C7", lanes: ["145J"], hookLanes: ["145J"], canaries: [],
    proofs: [...contract145("145J")] },
]
/** PURE — a wave-145 gate's verdict: certifyGate's, then NOT CERTIFIED while a lane it waits on has no published contract. */
function certify145(g: GateSpec & { lanes: readonly string[]; rulings?: string }, env: GateEnv, contracts: Readonly<Record<string, readonly string[] | null>>): GateVerdict {
  const v = certifyGate(g, env)
  const unpublished = g.lanes.filter((l) => contracts[l] === null)
  if (!unpublished.length) return v
  return { ...v, state: "NOT CERTIFIED", reasons: [...unpublished.map((l) => `lane ${l} had not published its contract (notes) when lane 145I closed`), ...v.reasons.filter((r) => !/^external verdict required/.test(r))] }
}
const verdicts145 = WAVE145_GATES.map((g) => certify145(g, gateEnv, WAVE145_CONTRACT_PROOFS))
const certified145 = verdicts145.filter((v) => v.state === "CERTIFIED"), external145 = verdicts145.filter((v) => v.state === "EXTERNAL"), notCertified145 = verdicts145.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts145) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(22)} owner ${v.owner.padEnd(22)} lanes ${(WAVE145_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(6)} proofs ${v.proofs.map((p) => `${p.key.replace(/^test:/, "")}${mark(p.state)}`).join(" ")}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys145 = WAVE145_LANE_IDS.flatMap((l) => contract145(l))
const unpublished145 = WAVE145_LANE_IDS.filter((l) => WAVE145_CONTRACT_PROOFS[l] === null)
console.log(`    census: ${WAVE145_GATES.length} wave-145 gates; ${contractKeys145.length} lane contract keys (${contractKeys145.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys145.filter((k) => proofState(k) === "unchained").length} registered but unchained, ${contractKeys145.filter((k) => proofState(k) === "absent").length} pending); lanes unpublished at 145I close: ${unpublished145.join(", ") || "none"}; form-bucket policy migrations: ${FORM_BUCKET_POLICY_MIGRATIONS.map((f) => `${f} (${stampOf(f)})`).join(", ") || "none in the tree"}`)
check("G14 every wave-145 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-145 lanes, and every published contract key is named by ≥1 wave-145 gate",
  WAVE145_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE145_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE145_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys145.every((k) => WAVE145_GATES.some((g) => g.proofs.includes(k))),
  contractKeys145.filter((k) => !WAVE145_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G15 no wave-145 contract key is claimed by two lanes, and every SURVIVOR a wave-145 gate names is registered + chained TODAY",
  new Set(contractKeys145).size === contractKeys145.length && WAVE145_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys145.includes(k)).every((k) => proofState(k) === "ok"),
  WAVE145_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys145.includes(k) && proofState(k) !== "ok").join(", "))
check("G16 POSITIVE CONTROL — a gate waiting on an unpublished lane reads NOT CERTIFIED even when its survivors are green; the form-bucket rule makes a green security gate EXTERNAL (never CERTIFIED) until the policy migration is stamped applied",
  (() => {
    const env145: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["145B"], proofs: ["test:spec"], canaries: [] }, env145, { "145B": null })
    const ext = certify145({ gate: "security", rulings: "", lanes: ["145A"], proofs: ["test:spec"], canaries: [], external: "ruling 23" }, env145, { "145A": ["test:spec"] })
    const ok = certify145({ gate: "y", rulings: "", lanes: ["145A"], proofs: ["test:spec"], canaries: [] }, env145, { "145A": ["test:spec"] })
    return waiting.state === "NOT CERTIFIED" && /145B/.test(waiting.reasons[0]) && ext.state === "EXTERNAL" && ok.state === "CERTIFIED"
  })())
const gateDoc145 = matrix.split(/^## /m).find((s) => /^Wave 145 release gate/i.test(s)) ?? ""
const gateRows145 = parseGateRows(gateDoc145)
console.log(`    reading: READINESS-MATRIX.md "Wave 145 release gate" section ${gateDoc145 ? `present — ${gateRows145.length} gate row(s)` : "absent"}`)
check("G17 when the matrix carries a wave-145 release-gate section, it has a row per wave-145 gate (the rule applies the moment the section lands)",
  !gateDoc145 || WAVE145_GATES.every((g) => gateRows145.includes(g.gate.toLowerCase())), WAVE145_GATES.filter((g) => !gateRows145.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 146 (lane 146I) — G‴ · THE WAVE-146 GATES. The owner's 2026-10-29 rulings in the spec's priority order (ruling 20:
// (1) the Supabase access-control exposure, (2) bidirectional communication and the corrected welcome, (3) Customer 360 and
// the advertising paths, (4) every exposed product journey), one gate per lane brief. Each names the CHAINED survivors that
// already certify its area and the NEW proof keys its lane published ("## package.json keys to add" in $S/lane146X-notes.md,
// collected by lane 146I, the one editor of the registry this wave); a lane that had not published when 146I closed is `null`
// and every gate waiting on it reads NOT CERTIFIED with that reason. The security gate is EXTERNAL while ANY storage.objects
// policy migration (lane 145A's brokerage-forms m854–m855, and lane 146A's sibling-bucket set in its range m874–m875) lacks
// the applied stamp — storage.objects is owner SQL-editor (the MCP is refused with 42501), read through the ONE classifier.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G‴ · wave 146 gates — the owner's 2026-10-29 rulings → the lane contracts (146A–J) + chained survivors]")
const WAVE146_LANE_IDS = ["146A", "146B", "146C", "146D", "146E", "146F", "146G", "146H", "146I", "146J"] as const
/** NEW proof keys per wave-146 lane (null = the lane had not published its notes when lane 146I closed). */
const WAVE146_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE146_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "146A": [], "146B": ["test:inbound-communication"], "146C": [], "146D": ["test:customer-360"], "146E": ["test:ads-tv-connections"],
  "146F": ["test:lead-magnet-promise"], "146G": ["test:manager-governance-change", "test:manager-duplicate-proofs"], "146H": ["test:ui-palette-contrast", "test:ui-capability-surface"], "146I": [], "146J": ["test:wave146-canaries"],
})
const contract146 = (lane: (typeof WAVE146_LANE_IDS)[number]) => WAVE146_CONTRACT_PROOFS[lane] ?? []
/** Every storage.objects policy migration of the two security lanes' ranges (145A m854–m855, 146A m874–m875). */
const STORAGE_POLICY_MIGRATIONS_146 = [854, 855, 874, 875].map(migrationNamed).filter((f): f is string => !!f)
  .filter((f) => /storage\.objects/i.test(read(`${MIG}/${f}`)))
const storageApplied146 = STORAGE_POLICY_MIGRATIONS_146.length > 0 && STORAGE_POLICY_MIGRATIONS_146.every((f) => stampOf(f) === "applied")
const STORAGE_EXTERNAL_146 = storageApplied146 ? undefined
  : `ruling 20 (1) — the storage.objects policies (${STORAGE_POLICY_MIGRATIONS_146.filter((f) => stampOf(f) !== "applied").join(", ") || "none in the tree"}) are applied in the owner SQL editor and verified (docs/operations/OWNER-SQL.md §F / §G; LIVE: public.storage_bucket_policy_readiness() — the go-live board's storage_policies probe reads 'ready' only when every private document bucket is owner_scoped / service_only) — release-blocking until each migration carries the applied stamp`
// The LIVE read is wired into the go-live board (wave 146, 146Z on lane 146A's Outside-lane 1): a static guard cannot call the
// database, so it holds the WIRING — the required probe calls the readiness rpc, never reads a migration stamp, and fails closed.
const goLiveSrc = stripComments(read("lib/platform/go-live-readiness.ts"))
const storageProbe = /d\("storage_policies",[^)]*,\s*false\)[\s\S]*?svc\.rpc\("storage_bucket_policy_readiness"\)[\s\S]*?owner_scoped[\s\S]*?service_only/.exec(goLiveSrc)?.[0] ?? ""
check("G22 the go-live board carries a REQUIRED storage_policies probe that reads the LIVE policy state (rpc storage_bucket_policy_readiness), names no migration stamp, and reads an empty answer as broken (never ready)",
  storageProbe.length > 0 && !/APPLIED|stampOf|claimOf|WRITTEN, NOT APPLIED/.test(storageProbe) && /rows\.length === 0\) return r\("broken"/.test(goLiveSrc))
check("G22 POSITIVE CONTROL — the probe finder rejects a stamp-reading probe and an optional one",
  !/d\("storage_policies",[^)]*,\s*false\)[\s\S]*?svc\.rpc\("storage_bucket_policy_readiness"\)/.test(`const r = d("storage_policies", "x", true); const ok = stampOf("m875") === "applied"`))
interface Wave146Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE146_LANE_IDS)[number]> }
const WAVE146_GATES: Wave146Gate[] = [
  { gate: "access control", rulings: "20 (1)", lanes: ["146A"], hookLanes: ["146A"], canaries: [], external: STORAGE_EXTERNAL_146,
    proofs: ["test:transfer-classification", "test:tenant-scope", "test:public-bucket-egress", "test:brokerage-identity", ...contract146("146A")] },
  { gate: "communications", rulings: "2, 3, 7, 10 (arbiter)", lanes: ["146B"], hookLanes: ["146B"], canaries: [],
    proofs: ["test:intent-driven-followup", "test:next-best-experience", "test:channel-provider-matrix", "test:egress-coverage", ...contract146("146B")] },
  { gate: "welcome/portal", rulings: "6", lanes: ["146C"], hookLanes: ["146C"], canaries: [],
    proofs: ["test:conversion-welcome", "test:conversion-finality", "test:speed-to-lead", "test:client-automation-rulings", ...contract146("146C")] },
  { gate: "customer 360", rulings: "11, 12, 13", lanes: ["146D"], hookLanes: ["146D"], canaries: [],
    proofs: ["test:lifetime-signals", "test:signal-integrity", "test:versium-capability-matrix", "test:enrichment-one-rail", ...contract146("146D")] },
  { gate: "ads/approval", rulings: "2, 8, 9", lanes: ["146E"], hookLanes: ["146E"], canaries: [],
    proofs: ["test:vibe-ctv-dispatch", "test:tv-spot", "test:provider-readiness", "test:content-distribution", ...contract146("146E")] },
  { gate: "deliverables/video", rulings: "4, 10", lanes: ["146F"], hookLanes: ["146F"], canaries: [],
    proofs: ["test:lead-magnet-flow", "test:video-pipeline-truth", "test:book-publishing", "test:autonomous-marketing", ...contract146("146F")] },
  { gate: "managers/healing", rulings: "14, 15", lanes: ["146G"], hookLanes: ["146G"], canaries: [],
    proofs: ["test:manager-cross-cooperation", "test:self-healing", "test:proposal-compliance-gate", "test:controlled-learning", ...contract146("146G")] },
  { gate: "surfaces/design", rulings: "16, 18", lanes: ["146H"], hookLanes: ["146H"], canaries: [],
    proofs: ["test:ui-delivery", "test:ui-wiring-census", "test:rendered-empty-states", "test:mobile-readiness", "test:accessibility-preferences", ...contract146("146H")] },
  // test:proof-ownership is named by the 146I brief but measured (2026-10-29) as registered and in NO guard chain — a survivor
  // named here must already certify (G19), so it waits in the 146I notes' "package.json keys to add" (chain membership) and
  // joins this list the day it is chained.
  { gate: "chains/closure", rulings: "5, 15, 18 (brief 146I)", lanes: ["146I"], hookLanes: ["146I"], canaries: [],
    proofs: ["test:parent-child-graph", "test:manager-ownership", "test:production-readiness", "test:orphaned-children", ...contract146("146I")] },
  { gate: "canaries", rulings: "every ruling + contracts C1–C7", lanes: ["146J"], hookLanes: ["146J"], canaries: [],
    proofs: [...contract146("146J")] },
]
const verdicts146 = WAVE146_GATES.map((g) => {
  const v = certify145(g, gateEnv, WAVE146_CONTRACT_PROOFS)
  // certify145's unpublished reason names lane 145I; the same rule here names 146I.
  return { ...v, reasons: v.reasons.map((r) => r.replace("when lane 145I closed", "when lane 146I closed")) }
})
const certified146 = verdicts146.filter((v) => v.state === "CERTIFIED"), external146 = verdicts146.filter((v) => v.state === "EXTERNAL"), notCertified146 = verdicts146.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts146) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(22)} owner ${v.owner.padEnd(22)} lanes ${(WAVE146_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(6)} proofs ${v.proofs.map((p) => `${p.key.replace(/^test:/, "")}${mark(p.state)}`).join(" ")}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys146 = WAVE146_LANE_IDS.flatMap((l) => contract146(l))
const unpublished146 = WAVE146_LANE_IDS.filter((l) => WAVE146_CONTRACT_PROOFS[l] === null)
console.log(`    census: ${WAVE146_GATES.length} wave-146 gates; ${contractKeys146.length} lane contract keys (${contractKeys146.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys146.filter((k) => proofState(k) === "unchained").length} registered but unchained, ${contractKeys146.filter((k) => proofState(k) === "absent").length} pending); lanes unpublished at 146I close: ${unpublished146.join(", ") || "none"}; storage.objects policy migrations: ${STORAGE_POLICY_MIGRATIONS_146.map((f) => `${f} (${stampOf(f)})`).join(", ") || "none in the tree"}`)
check("G18 every wave-146 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-146 lanes, and every published contract key is named by ≥1 wave-146 gate",
  WAVE146_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE146_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE146_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys146.every((k) => WAVE146_GATES.some((g) => g.proofs.includes(k))),
  contractKeys146.filter((k) => !WAVE146_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G19 no wave-146 contract key is claimed by two lanes, and every SURVIVOR a wave-146 gate names is registered + chained TODAY",
  new Set(contractKeys146).size === contractKeys146.length && WAVE146_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys146.includes(k)).every((k) => proofState(k) === "ok"),
  WAVE146_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys146.includes(k) && proofState(k) !== "ok").join(", "))
check("G20 POSITIVE CONTROL — the wave-146 storage rule: an unstamped storage.objects migration makes a green access-control gate EXTERNAL (never CERTIFIED); a stamped set lifts it; an unpublished lane holds its gate NOT CERTIFIED",
  (() => {
    const env146: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const ext = certify145({ gate: "access control", rulings: "", lanes: ["146A"] as never, proofs: ["test:spec"], canaries: [], external: "ruling 20 (1)" }, env146, { "146A": ["test:spec"] })
    const lifted = certify145({ gate: "access control", rulings: "", lanes: ["146A"] as never, proofs: ["test:spec"], canaries: [], external: undefined }, env146, { "146A": ["test:spec"] })
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["146B"] as never, proofs: ["test:spec"], canaries: [] }, env146, { "146B": null })
    return ext.state === "EXTERNAL" && lifted.state === "CERTIFIED" && waiting.state === "NOT CERTIFIED"
  })())
const gateDoc146 = matrix.split(/^## /m).find((s) => /^Wave 146 release gate/i.test(s)) ?? ""
const gateRows146 = parseGateRows(gateDoc146)
console.log(`    reading: READINESS-MATRIX.md "Wave 146 release gate" section ${gateDoc146 ? `present — ${gateRows146.length} gate row(s)` : "absent"}`)
check("G21 when the matrix carries a wave-146 release-gate section, it has a row per wave-146 gate (the rule applies the moment the section lands)",
  !gateDoc146 || WAVE146_GATES.every((g) => gateRows146.includes(g.gate.toLowerCase())), WAVE146_GATES.filter((g) => !gateRows146.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 147 (lane 147I) — G⁗ · THE WAVE-147 GATES. The owner's 2026-10-31 rulings (1–18) and contracts C8–C14, one gate per
// lane brief (147A–J). Each names the CHAINED survivors that already certify its area and the NEW proof keys its lane
// published ("## package.json keys to add" in $S/lane147X-notes.md, collected by lane 147I — the one editor of package.json and
// the registry this wave). Lane 147D published none (the DealMachine evaluation built no adapter, so no proof — its gate
// stands on the provider-fabric survivors that would have to admit one). Lane 147J's runner is written in parallel: while
// scripts/wave147-canaries.ts is not on disk its key reads "script file missing" and the canaries gate NOT CERTIFIED — never
// green. Same certify145 rule as waves 145/146. No storage.objects policy is added this wave, so no wave-147 gate is EXTERNAL;
// the storage-policy and seed-account obligations stay block O's, RELEASE-BLOCKING.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁗ · wave 147 gates — the owner's 2026-10-31 rulings → the lane contracts (147A–J) + chained survivors]")
const WAVE147_LANE_IDS = ["147A", "147B", "147C", "147D", "147E", "147F", "147G", "147H", "147I", "147J"] as const
/** NEW proof keys per wave-147 lane (null = the lane had not published its notes when lane 147I closed). */
const WAVE147_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE147_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "147A": ["test:consented-intake"], "147B": ["test:movement-signals"], "147C": ["test:conversational-buyer"], "147D": [],
  "147E": ["test:market-report-producer", "test:lead-magnet-asset-invariant"],
  "147F": ["test:action-evidence-census", "test:listing-lifecycle", "test:event-checkin-writers"],
  "147G": ["test:inbound-sms-arbiter", "test:completion-tracking"], "147H": ["test:capability-closure"], "147I": [], "147J": ["test:wave147-canaries"],
})
const contract147 = (lane: (typeof WAVE147_LANE_IDS)[number]) => WAVE147_CONTRACT_PROOFS[lane] ?? []
interface Wave147Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE147_LANE_IDS)[number]> }
const WAVE147_GATES: Wave147Gate[] = [
  { gate: "consented intake", rulings: "1, 2 (C8)", lanes: ["147A"], hookLanes: ["147A"], canaries: [],
    proofs: ["test:customer-360", "test:person-identity", "test:immediate-enrichment", "test:lead-magnet-embed", ...contract147("147A")] },
  { gate: "movement signals", rulings: "3, 4 (C9)", lanes: ["147B"], hookLanes: ["147B"], canaries: [],
    proofs: ["test:signal-integrity", "test:lifetime-signals", "test:local-intel", "test:enrichment-one-rail", ...contract147("147B")] },
  { gate: "conversational buyer", rulings: "16 (C10)", lanes: ["147C"], hookLanes: ["147C"], canaries: [],
    proofs: ["test:buyer-nl-search", "test:voice-buyer-search", "test:buyer-matching-rails", "test:portal-nl-search-gate", ...contract147("147C")] },
  { gate: "acquisition evaluation", rulings: "17", lanes: ["147D"], hookLanes: ["147D"], canaries: [],
    proofs: ["test:provider-readiness", "test:provider-adapter", "test:provider-cost-routing", "test:egress-coverage", ...contract147("147D")] },
  { gate: "lead-magnet assets", rulings: "5, 6 (C11)", lanes: ["147E"], hookLanes: ["147E"], canaries: [],
    proofs: ["test:lead-magnet-creation", "test:lead-magnet-promise", "test:lead-magnet-flow", "test:content-distribution", ...contract147("147E")] },
  { gate: "listings/check-in/evidence", rulings: "7, 8, 10, 11 (C12)", lanes: ["147F"], hookLanes: ["147F"], canaries: [],
    proofs: ["test:listing-coming-soon-live-date", "test:listing-activation-gate", "test:open-house-consolidation", "test:action-ledger", "test:tour-checkin", ...contract147("147F")] },
  { gate: "SMS/completion/healing", rulings: "12, 13, 14 (C13, C14)", lanes: ["147G"], hookLanes: ["147G"], canaries: [],
    proofs: ["test:inbound-communication", "test:self-healing", "test:healing-policy", "test:os-health", "test:exceptions-first", ...contract147("147G")] },
  { gate: "capability closure", rulings: "9, 15", lanes: ["147H"], hookLanes: ["147H"], canaries: [],
    proofs: ["test:ui-capability-surface", "test:support-isolation", "test:ui-wiring-census", "test:rendered-empty-states", ...contract147("147H")] },
  { gate: "chains/registry", rulings: "18 + brief 147I (chains, manager registry, proof ownership)", lanes: ["147I"], hookLanes: ["147I"], canaries: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:manager-governance-change", "test:simulator-wiring", "test:production-readiness", ...contract147("147I")] },
  { gate: "canaries", rulings: "every ruling + contracts C8–C14", lanes: ["147J"], hookLanes: ["147J"], canaries: [],
    proofs: [...contract147("147J")] },
]
const verdicts147 = WAVE147_GATES.map((g) => {
  const v = certify145(g, gateEnv, WAVE147_CONTRACT_PROOFS)
  // certify145's unpublished reason names lane 145I; the same rule here names 147I.
  return { ...v, reasons: v.reasons.map((r) => r.replace("when lane 145I closed", "when lane 147I closed")) }
})
const certified147 = verdicts147.filter((v) => v.state === "CERTIFIED"), external147 = verdicts147.filter((v) => v.state === "EXTERNAL"), notCertified147 = verdicts147.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts147) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(26)} owner ${v.owner.padEnd(22)} lanes ${(WAVE147_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(6)} proofs ${v.proofs.map((p) => `${p.key.replace(/^test:/, "")}${mark(p.state)}`).join(" ")}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys147 = WAVE147_LANE_IDS.flatMap((l) => contract147(l))
const unpublished147 = WAVE147_LANE_IDS.filter((l) => WAVE147_CONTRACT_PROOFS[l] === null)
/** PURE — the wave-147 chain rule lane 147I owns: a published contract key that is not registered, or registered but in no
 *  guard chain, certifies nothing in CI (a landed runner still being written — "no-file" — is the gate's NOT CERTIFIED, not this). */
const unwiredContractKeys = (keys: readonly string[], state: (k: string) => ProofState) => keys.filter((k) => state(k) === "absent" || state(k) === "unchained")
const unownedContractKeys = (keys: readonly string[], owner: (k: string) => string | null) => keys.filter((k) => !owner(k))
console.log(`    census: ${WAVE147_GATES.length} wave-147 gates; ${contractKeys147.length} lane contract keys (${contractKeys147.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys147.filter((k) => proofState(k) === "unchained").length} registered but unchained, ${contractKeys147.filter((k) => proofState(k) === "no-file").length} registered+chained with the script not yet on disk (${contractKeys147.filter((k) => proofState(k) === "no-file").join(", ") || "none"}), ${contractKeys147.filter((k) => proofState(k) === "absent").length} pending); lanes unpublished at 147I close: ${unpublished147.join(", ") || "none"}; every contract key's owner: ${contractKeys147.map((k) => `${k.replace(/^test:/, "")}→${proofOwner.get(k) ?? "NONE"}`).join(", ")}`)
check("G23 every wave-147 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-147 lanes, and every published contract key is named by ≥1 wave-147 gate",
  WAVE147_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE147_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE147_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys147.every((k) => WAVE147_GATES.some((g) => g.proofs.includes(k))),
  contractKeys147.filter((k) => !WAVE147_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G24 no wave-147 contract key is claimed by two lanes, and every SURVIVOR a wave-147 gate names is registered + chained TODAY",
  new Set(contractKeys147).size === contractKeys147.length && WAVE147_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys147.includes(k)).every((k) => proofState(k) === "ok"),
  WAVE147_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys147.includes(k) && proofState(k) !== "ok").join(", "))
check("G25 every published wave-147 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner) — the chain and the registry lane 147I owns",
  unwiredContractKeys(contractKeys147, proofState).length === 0 && unownedContractKeys(contractKeys147, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys147, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys147, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G26 POSITIVE CONTROL — an unpublished lane holds its gate NOT CERTIFIED; a chained key whose script is not on disk holds the canaries gate NOT CERTIFIED (never green); the G25 finders catch an unchained, an unregistered and an unowned key and pass a wired, owned one",
  (() => {
    const env147: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts", "test:loose": "tsx scripts/loose.ts" }, chain: "npm run test:spec", fileExists: (rel) => rel !== "scripts/spec.ts", roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["147B"], proofs: ["test:spec"], canaries: [] }, { ...env147, fileExists: () => true }, { "147B": null })
    const noFile = certify145({ gate: "canaries", rulings: "", lanes: ["147J"], proofs: ["test:spec"], canaries: [] }, env147, { "147J": ["test:spec"] })
    const ok = certify145({ gate: "y", rulings: "", lanes: ["147A"], proofs: ["test:spec"], canaries: [] }, { ...env147, fileExists: () => true }, { "147A": ["test:spec"] })
    const st = (k: string) => proofStateFor(k, env147.scripts, env147.chain, () => true)
    const unwired = unwiredContractKeys(["test:spec", "test:loose", "test:ghost"], st)
    const unowned = unownedContractKeys(["test:spec", "test:orphan"], (k) => (k === "test:spec" ? "data_steward" : null))
    return waiting.state === "NOT CERTIFIED" && noFile.state === "NOT CERTIFIED" && noFile.reasons.some((r) => /script file missing/.test(r)) && ok.state === "CERTIFIED"
      && unwired.join() === "test:loose,test:ghost" && unowned.join() === "test:orphan"
  })())
const gateDoc147 = matrix.split(/^## /m).find((s) => /^Wave 147 release gate/i.test(s)) ?? ""
const gateRows147 = parseGateRows(gateDoc147)
console.log(`    reading: READINESS-MATRIX.md "Wave 147 release gate" section ${gateDoc147 ? `present — ${gateRows147.length} gate row(s)` : "absent"}`)
check("G27 when the matrix carries a wave-147 release-gate section, it has a row per wave-147 gate (the rule applies the moment the section lands)",
  !gateDoc147 || WAVE147_GATES.every((g) => gateRows147.includes(g.gate.toLowerCase())), WAVE147_GATES.filter((g) => !gateRows147.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 148 (lane 148I2) — G⁗⁗ · THE WAVE-148 GATES. The owner's 2026-11-01 rulings (1–23) and contracts C15–C25, one gate per
// lane brief (148A–K) plus the two closing lanes (148I2 chains/registry, 148J2 canaries). Each names the CHAINED survivors that
// already certify its area and the NEW proof keys its lane published ("## package.json keys to add" in $S/lane148X-notes.md,
// collected by lane 148I2 — the one editor of package.json and the registry this wave). Lane 148J published none (the
// DealMachine / AMcards evaluation built no adapter — WAITING_EXTERNAL by name — so its gate stands on the provider-fabric
// survivors that would have to admit one). Lane 148J2's runner is written in parallel: while scripts/wave148-canaries.ts is not
// on disk its key reads "script file missing" and the canaries gate NOT CERTIFIED — never green. Same certify145 rule as
// waves 145–147. No storage.objects policy is added this wave, so no wave-148 gate is EXTERNAL; block O's obligations stay
// RELEASE-BLOCKING and lane 148A's release-blockers guard derives them (never pins them).
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁗⁗ · wave 148 gates — the owner's 2026-11-01 rulings → the lane contracts (148A–K, I2, J2) + chained survivors]")
const WAVE148_LANE_IDS = ["148A", "148B", "148C", "148D", "148E", "148F", "148G", "148H", "148I", "148J", "148K", "148I2", "148J2", "148Z"] as const
/** NEW proof keys per wave-148 lane (null = the lane had not published its notes when lane 148I2 closed). */
const WAVE148_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE148_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "148A": ["test:release-blockers", "test:subscriber-provisioning"], "148B": ["test:one-door-consent"], "148C": ["test:persona-compliance"],
  "148D": ["test:intent-interface"], "148E": ["test:buyer-explanation"], "148F": ["test:life-event-engagement"], "148G": ["test:magnet-funnel"],
  "148H": ["test:event-producer-registry"], "148I": ["test:status-override", "test:unattended-answer"], "148J": [], "148K": ["test:open-loop-ledger"],
  "148I2": [], "148J2": ["test:wave148-canaries"], "148Z": ["test:meta-webhook-fail-closed"],
})
const contract148 = (lane: (typeof WAVE148_LANE_IDS)[number]) => WAVE148_CONTRACT_PROOFS[lane] ?? []
interface Wave148Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE148_LANE_IDS)[number]> }
const WAVE148_GATES: Wave148Gate[] = [
  { gate: "release path", rulings: "21, 23 (build gate, blockers, subscriber journey)", lanes: ["148A"], hookLanes: ["148A"], canaries: [],
    proofs: ["test:production-readiness", "test:subscriber-convergence", "test:tenant-provisioning-loops", "test:cron-auth-fail-closed", ...contract148("148A")] },
  { gate: "one door + consent", rulings: "3, 4, 12 (C15, C16)", lanes: ["148B"], hookLanes: ["148B"], canaries: [],
    proofs: ["test:consented-intake", "test:mail-unsubscribe", "test:inbound-suppression-lead-identity", "test:enrichment-suppression", ...contract148("148B")] },
  { gate: "persona compliance", rulings: "1 (protected reads → persona)", lanes: ["148C"], hookLanes: ["148C"], canaries: [],
    proofs: ["test:audience-persona-basis", "test:audience-eligibility", "test:fair-housing-phrase-gate", "test:lead-demographics", ...contract148("148C")] },
  { gate: "intent interface", rulings: "2 (C17)", lanes: ["148D"], hookLanes: ["148D"], canaries: [],
    proofs: ["test:voice-kernel-surface", "test:voice-command-coverage", "test:command-bar", "test:text-command-door", ...contract148("148D")] },
  { gate: "buyer explanations", rulings: "7, 8, 9 (C18)", lanes: ["148E"], hookLanes: ["148E"], canaries: [],
    proofs: ["test:conversational-buyer", "test:buyer-nl-search", "test:rentcast-eligibility", "test:portal-nl-search-gate", ...contract148("148E")] },
  { gate: "market registry + life events", rulings: "5, 6, 17 (C19, C20)", lanes: ["148F"], hookLanes: ["148F"], canaries: [],
    proofs: ["test:movement-signals", "test:local-intel", "test:intent-driven-followup", "test:lifetime-signals", ...contract148("148F")] },
  { gate: "lead-magnet funnel", rulings: "10, 11 (C21)", lanes: ["148G"], hookLanes: ["148G"], canaries: [],
    proofs: ["test:lead-magnet-creation", "test:lead-magnet-promise", "test:market-report-producer", "test:lead-magnet-asset-invariant", ...contract148("148G")] },
  { gate: "event producer registry", rulings: "12, 14, 20 (C22)", lanes: ["148H"], hookLanes: ["148H"], canaries: [],
    proofs: ["test:event-checkin-writers", "test:open-house-consolidation", "test:tour-checkin", "test:provider-cost-routing", ...contract148("148H")] },
  { gate: "status/closing/autonomy", rulings: "13, 15, 16, 22 (C23, C24, C25)", lanes: ["148I"], hookLanes: ["148I"], canaries: [],
    proofs: ["test:listing-lifecycle", "test:completion-tracking", "test:self-healing", "test:healing-policy", "test:inbound-sms-arbiter", ...contract148("148I")] },
  { gate: "provider evaluation", rulings: "19 (DealMachine, AMcards vs Lob)", lanes: ["148J"], hookLanes: ["148J"], canaries: [],
    proofs: ["test:provider-readiness", "test:provider-adapter", "test:direct-mail-copy", "test:mail-address-suppression", ...contract148("148J")] },
  { gate: "open-loop ledger", rulings: "18, 23 (all blind spots of all waves)", lanes: ["148K"], hookLanes: ["148K"], canaries: [],
    proofs: ["test:operations-docs", "test:feature-certification", "test:migration-ledger", ...contract148("148K")] },
  { gate: "chains/registry", rulings: "brief 148I2 (chains, manager registry, proof ownership)", lanes: ["148I2"], hookLanes: ["148I2"], canaries: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:manager-governance-change", "test:simulator-wiring", "test:production-readiness", ...contract148("148I2")] },
  { gate: "canaries", rulings: "every ruling + contracts C15–C25", lanes: ["148J2"], hookLanes: ["148J2"], canaries: [],
    proofs: [...contract148("148J2")] },
  { gate: "convergence", rulings: "every Outside-lane item of lanes A–K (ruling 22: recommendations taken) + lane K's launch-critical hand-offs", lanes: ["148Z"], hookLanes: ["148Z"], canaries: [],
    proofs: ["test:one-door-consent", "test:persona-compliance", "test:intent-interface", "test:life-event-engagement", "test:transfer-classification", "test:brokerage-identity", ...contract148("148Z")] },
]
const verdicts148 = WAVE148_GATES.map((g) => {
  const v = certify145(g, gateEnv, WAVE148_CONTRACT_PROOFS)
  return { ...v, reasons: v.reasons.map((r) => r.replace("when lane 145I closed", "when lane 148I2 closed")) }
})
const certified148 = verdicts148.filter((v) => v.state === "CERTIFIED"), external148 = verdicts148.filter((v) => v.state === "EXTERNAL"), notCertified148 = verdicts148.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts148) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(30)} owner ${v.owner.padEnd(22)} lanes ${(WAVE148_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(6)} proofs ${v.proofs.length}${v.reasons.length ? ` — ${v.reasons.join("; ")}` : ""}`)
const contractKeys148 = WAVE148_LANE_IDS.flatMap((l) => contract148(l))
const unpublished148 = WAVE148_LANE_IDS.filter((l) => WAVE148_CONTRACT_PROOFS[l] === null)
console.log(`    census: ${WAVE148_GATES.length} wave-148 gates; ${contractKeys148.length} lane contract keys (${contractKeys148.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys148.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys148.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys148.filter((k) => proofState(k) === "absent").length} absent); ${unpublished148.length} lane(s) unpublished; ${certified148.length} CERTIFIED · ${external148.length} EXTERNAL · ${notCertified148.length} NOT CERTIFIED`)
check("G28 every wave-148 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-148 lanes, and every published contract key is named by ≥1 wave-148 gate",
  WAVE148_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE148_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE148_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys148.every((k) => WAVE148_GATES.some((g) => g.proofs.includes(k))),
  contractKeys148.filter((k) => !WAVE148_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G29 no wave-148 contract key is claimed by two lanes, and every SURVIVOR a wave-148 gate names is registered + chained TODAY",
  new Set(contractKeys148).size === contractKeys148.length && WAVE148_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys148.includes(k)).every((k) => proofState(k) === "ok"),
  WAVE148_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys148.includes(k) && proofState(k) !== "ok").join(", "))
check("G30 every published wave-148 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner) — the chain and the registry lane 148I2 owns",
  unwiredContractKeys(contractKeys148, proofState).length === 0 && unownedContractKeys(contractKeys148, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys148, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys148, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G31 POSITIVE CONTROL — an unpublished wave-148 lane holds its gate NOT CERTIFIED; a chained key whose script is not on disk holds the canaries gate NOT CERTIFIED (never green); a published, chained, owned key certifies",
  (() => {
    const env148: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: (rel) => rel !== "scripts/spec.ts", roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["148F"], proofs: ["test:spec"], canaries: [] }, { ...env148, fileExists: () => true }, { "148F": null })
    const noFile = certify145({ gate: "canaries", rulings: "", lanes: ["148J2"], proofs: ["test:spec"], canaries: [] }, env148, { "148J2": ["test:spec"] })
    const ok = certify145({ gate: "y", rulings: "", lanes: ["148A"], proofs: ["test:spec"], canaries: [] }, { ...env148, fileExists: () => true }, { "148A": ["test:spec"] })
    return waiting.state === "NOT CERTIFIED" && waiting.reasons.some((r) => /148F had not published/.test(r.replace("when lane 145I closed", "when lane 148I2 closed")) || /had not published/.test(r))
      && noFile.state === "NOT CERTIFIED" && noFile.reasons.some((r) => /script file missing/.test(r)) && ok.state === "CERTIFIED"
  })())
const gateDoc148 = matrix.split(/^## /m).find((s) => /^Wave 148 release gate/i.test(s)) ?? ""
const gateRows148 = parseGateRows(gateDoc148)
console.log(`    reading: READINESS-MATRIX.md "Wave 148 release gate" section ${gateDoc148 ? `present — ${gateRows148.length} gate row(s)` : "absent"}`)
check("G32 when the matrix carries a wave-148 release-gate section, it has a row per wave-148 gate (the rule applies the moment the section lands)",
  !gateDoc148 || WAVE148_GATES.every((g) => gateRows148.includes(g.gate.toLowerCase())), WAVE148_GATES.filter((g) => !gateRows148.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 149 (lane 149I2, drafted by lane 149K) — G⁵ · THE WAVE-149 GATES. The owner's 2026-11-03 rulings (1–21) and
// contracts C26–C33, one gate per lane brief (149A–K) plus the closing lanes (149I2 chains/registry, 149J2 canaries, 149Z
// convergence). Each names the CHAINED survivors that already certify its area and the NEW proof keys its lane published
// ("## package.json keys to add" in $S/lane149X-notes.md, collected by lane 149I2 — the one editor of package.json and the
// registry this wave). Lane 149I was docs only (no test:provider-consolidation — no code landed) and lane 149K re-asserted
// test:release-blockers (a survivor), so both publish []; lane 149Z adds no contract key. A key a lane RE-ASSERTED
// (persona-compliance, unattended-answer, magnet-funnel, event-producer-registry, status-override, open-loop-ledger,
// release-blockers) is a SURVIVOR in proofs, never a contract key. Lane 149J2's runner is written in parallel: while
// scripts/wave149-canaries.ts is not on disk its key reads "script file missing" and the canaries gate NOT CERTIFIED —
// never green. Same certify145 rule as waves 145–148. No storage.objects policy is written this wave, so no wave-149 gate is
// EXTERNAL; block O carries O1–O4, O3/O4 derived by the SAME pure rules test:release-blockers uses (scripts/release-rules.ts).
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁵ · wave 149 gates — the owner's 2026-11-03 rulings → the lane contracts (149A–K, I2, J2, Z) + chained survivors]")
const WAVE149_LANE_IDS = ["149A", "149B", "149C", "149D", "149E", "149F", "149G", "149H", "149I", "149J", "149K", "149I2", "149J2", "149Z"] as const
/** NEW proof keys per wave-149 lane (null = the lane had not published its notes when lane 149I2 closed). */
const WAVE149_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE149_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "149A": ["test:contact-intent-vocabulary"], "149B": ["test:client-portal", "test:collaborative-search"], "149C": ["test:arbiter-timing"],
  "149D": ["test:lead-magnet-package"], "149E": ["test:search-visibility"], "149F": ["test:event-branding"], "149G": ["test:closing-terms"],
  "149H": ["test:opportunity-discovery"], "149I": [], "149J": ["test:journey-audit"],
  "149K": [], "149I2": [], "149J2": ["test:wave149-canaries"], "149Z": [],
})
const contract149 = (lane: (typeof WAVE149_LANE_IDS)[number]) => WAVE149_CONTRACT_PROOFS[lane] ?? []
interface Wave149Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE149_LANE_IDS)[number]> }
const WAVE149_GATES: Wave149Gate[] = [
  { gate: "persona audiences + intent", rulings: "1, 2, 3 (C26) — REVERSAL", lanes: ["149A"], hookLanes: ["149A"], canaries: [],
    proofs: ["test:persona-compliance", "test:audience-persona-basis", "test:fair-housing-phrase-gate", "test:contact-vocabulary", ...contract149("149A")] },
  { gate: "client portal + collaborative search", rulings: "2, 4, 5, 6 (C27, C28)", lanes: ["149B"], hookLanes: ["149B"], canaries: [],
    proofs: ["test:buyer-explanation", "test:portal-nl-search-gate", "test:conversational-buyer", ...contract149("149B")] },
  { gate: "arbiter-owned timing", rulings: "7, 8 (C29)", lanes: ["149C"], hookLanes: ["149C"], canaries: [],
    proofs: ["test:unattended-answer", "test:inbound-sms-arbiter", "test:completion-tracking", "test:intent-driven-followup", ...contract149("149C")] },
  { gate: "lead-magnet package", rulings: "9, 10, 11, 12, 16 (C30)", lanes: ["149D"], hookLanes: ["149D"], canaries: [],
    proofs: ["test:magnet-funnel", "test:lead-magnet-promise", "test:one-door-consent", "test:market-report-producer", ...contract149("149D")] },
  { gate: "market registry + search visibility", rulings: "13, 14 (C31)", lanes: ["149E"], hookLanes: ["149E"], canaries: [],
    proofs: ["test:citation-share", "test:movement-signals", ...contract149("149E")] },
  { gate: "tenant-branded events", rulings: "11, 12, 15, 16 (C32)", lanes: ["149F"], hookLanes: ["149F"], canaries: [],
    proofs: ["test:event-producer-registry", "test:open-house-consolidation", ...contract149("149F")] },
  { gate: "contractual closing", rulings: "17 (C33)", lanes: ["149G"], hookLanes: ["149G"], canaries: [],
    proofs: ["test:status-override", ...contract149("149G")] },
  { gate: "opportunity discovery", rulings: "18", lanes: ["149H"], hookLanes: ["149H"], canaries: [],
    proofs: ["test:movement-signals", "test:life-event-engagement", "test:customer-360", ...contract149("149H")] },
  { gate: "provider consolidation", rulings: "19", lanes: ["149I"], hookLanes: ["149I"], canaries: [],
    proofs: ["test:customer-360", "test:provider-readiness", "test:direct-mail-copy", ...contract149("149I")] },
  { gate: "open loops + journey audit", rulings: "20", lanes: ["149J"], hookLanes: ["149J"], canaries: [],
    proofs: ["test:open-loop-ledger", "test:operations-docs", ...contract149("149J")] },
  { gate: "release certification", rulings: "21 (O1–O4, CI ≠ Vercel)", lanes: ["149K"], hookLanes: ["149K"], canaries: [],
    proofs: ["test:release-blockers", "test:subscriber-provisioning", "test:cron-auth-fail-closed", "test:operations-docs", ...contract149("149K")] },
  { gate: "chains/registry", rulings: "brief 149I2 (chains, manager registry, proof ownership, this block)", lanes: ["149I2"], hookLanes: ["149I2"], canaries: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:manager-dissent", "test:simulator-wiring", "test:production-readiness", ...contract149("149I2")] },
  { gate: "canaries", rulings: "every ruling + contracts C26–C33", lanes: ["149J2"], hookLanes: ["149J2"], canaries: [], proofs: [...contract149("149J2")] },
  { gate: "convergence", rulings: "every Outside-lane item of 149A–K", lanes: ["149Z"], hookLanes: ["149Z"], canaries: [],
    proofs: ["test:persona-compliance", "test:transfer-classification", "test:one-door-consent", ...contract149("149Z")] },
]
const verdicts149 = WAVE149_GATES.map((g) => {
  const v = certify145(g, gateEnv, WAVE149_CONTRACT_PROOFS)
  return { ...v, reasons: v.reasons.map((r) => r.replace("when lane 145I closed", "when lane 149I2 closed")) }
})
const certified149 = verdicts149.filter((v) => v.state === "CERTIFIED"), external149 = verdicts149.filter((v) => v.state === "EXTERNAL"), notCertified149 = verdicts149.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts149) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(36)} owner ${v.owner.padEnd(22)} lanes ${(WAVE149_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(6)} proofs ${v.proofs.length}${v.reasons.length ? ` — ${v.reasons.join("; ")}` : ""}`)
const contractKeys149 = WAVE149_LANE_IDS.flatMap((l) => contract149(l))
const unpublished149 = WAVE149_LANE_IDS.filter((l) => WAVE149_CONTRACT_PROOFS[l] === null)
/** PURE — the keys a wave claims as NEW that an earlier wave already published (a re-asserted guard is a SURVIVOR). */
const reclaimedKeys = (keys: readonly string[], earlier: readonly string[]) => keys.filter((k) => earlier.includes(k))
const earlierContractKeys149 = [...contractKeys145, ...contractKeys148]
console.log(`    census: ${WAVE149_GATES.length} wave-149 gates; ${contractKeys149.length} lane contract keys (${contractKeys149.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys149.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys149.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys149.filter((k) => proofState(k) === "absent").length} absent); ${unpublished149.length} lane(s) unpublished; ${certified149.length} CERTIFIED · ${external149.length} EXTERNAL · ${notCertified149.length} NOT CERTIFIED`)
check("G33 every wave-149 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-149 lanes, and every published wave-149 contract key is named by ≥1 wave-149 gate",
  WAVE149_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE149_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE149_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys149.every((k) => WAVE149_GATES.some((g) => g.proofs.includes(k))),
  contractKeys149.filter((k) => !WAVE149_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G34 no wave-149 contract key is claimed twice, none re-claims a key an earlier wave published (a re-asserted guard is a SURVIVOR), and every survivor a wave-149 gate names is registered + chained TODAY",
  new Set(contractKeys149).size === contractKeys149.length && reclaimedKeys(contractKeys149, earlierContractKeys149).length === 0
  && WAVE149_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys149.includes(k)).every((k) => proofState(k) === "ok"),
  [...reclaimedKeys(contractKeys149, earlierContractKeys149).map((k) => `${k} re-claimed`), ...WAVE149_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys149.includes(k) && proofState(k) !== "ok")].join(", "))
check("G35 every published wave-149 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner)",
  unwiredContractKeys(contractKeys149, proofState).length === 0 && unownedContractKeys(contractKeys149, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys149, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys149, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G36 POSITIVE CONTROL — an unpublished wave-149 lane holds its gate NOT CERTIFIED; a chained key whose script is not on disk holds the canaries gate NOT CERTIFIED; a key re-claimed from wave 148 is caught; a published, chained, owned key certifies",
  (() => {
    const env149: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: (rel) => rel !== "scripts/spec.ts", roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["149Z"], proofs: ["test:spec"], canaries: [] }, { ...env149, fileExists: () => true }, { "149Z": null })
    const noFile = certify145({ gate: "canaries", rulings: "", lanes: ["149J2"], proofs: ["test:spec"], canaries: [] }, env149, { "149J2": ["test:spec"] })
    const ok = certify145({ gate: "y", rulings: "", lanes: ["149A"], proofs: ["test:spec"], canaries: [] }, { ...env149, fileExists: () => true }, { "149A": ["test:spec"] })
    return waiting.state === "NOT CERTIFIED" && waiting.reasons.some((r) => /had not published/.test(r))
      && noFile.state === "NOT CERTIFIED" && noFile.reasons.some((r) => /script file missing/.test(r)) && ok.state === "CERTIFIED"
      && reclaimedKeys(["test:persona-compliance", "test:arbiter-timing"], contractKeys148).join() === "test:persona-compliance"
  })())
const gateDoc149 = matrix.split(/^## /m).find((s) => /^Wave 149 release gate/i.test(s)) ?? ""
const gateRows149 = parseGateRows(gateDoc149)
console.log(`    reading: READINESS-MATRIX.md "Wave 149 release gate" section ${gateDoc149 ? `present — ${gateRows149.length} gate row(s)` : "absent"}`)
check("G37 when the matrix carries a wave-149 release-gate section, it has a row per wave-149 gate (the rule applies the moment the section lands)",
  !gateDoc149 || WAVE149_GATES.every((g) => gateRows149.includes(g.gate.toLowerCase())), WAVE149_GATES.filter((g) => !gateRows149.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 150 (lane 150I2) — G⁶ · THE WAVE-150 GATES. The owner's 2026-11-06 rulings (R1–R10) and contracts C34–C42, one gate
// per lane brief as the wave ran it (150AAF, 150BAA, 150C, 150EFG, 150JNAD, 150PU, 150R, 150DAC, 150HIAB, 150KLMO, 150QTV,
// 150SZ, 150W, 150XY) plus the closing lanes (150I2 chains/registry, 150J2 canaries, 150Z convergence). Each names the CHAINED
// survivors its lane re-asserted and the NEW proof keys it published ("## package.json keys to add", collected by lane 150I2
// in $S/WAVE150_CLOSING_INPUT.md). Lane 150AAF re-asserted test:release-blockers (a survivor) and publishes []. Lane 150JNAD's
// outcome-learning guard is test:movement-outcome-learning (test:outcome-learning is the wave-6x manager-trust simulator).
// test:multi-location-tenancy was registered by the integrator at batch 1 and is 150C's contract key (no earlier wave claimed
// it). Lane 150J2's runner and lane 150Z's convergence run in parallel: scripts/wave150-canaries.ts not on disk reads "script
// file missing" and 150Z (null — unpublished when lane 150I2 closed) holds the convergence gate NOT CERTIFIED — never green.
// Same certify145 rule as waves 145–149. No wave-150 gate is EXTERNAL; block O carries O1–O4 (O3 = the whole deployment build).
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁶ · wave 150 gates — the owner's 2026-11-06 rulings → the lane contracts (150AAF…150XY, I2, J2, Z) + chained survivors]")
const WAVE150_LANE_IDS = ["150AAF", "150BAA", "150C", "150EFG", "150JNAD", "150PU", "150R", "150DAC", "150HIAB", "150KLMO", "150QTV", "150SZ", "150W", "150XY", "150I2", "150J2", "150Z"] as const
/** NEW proof keys per wave-150 lane (null = the lane had not published its notes when lane 150I2 closed). */
const WAVE150_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE150_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "150AAF": [], "150BAA": ["test:cross-office-rls"], "150C": ["test:multi-location-tenancy"],
  "150EFG": ["test:rawdata-ingress", "test:identity-dedup", "test:source-discovery-planner"],
  "150JNAD": ["test:moving-moments", "test:decision-window", "test:movement-outcome-learning"],
  "150PU": ["test:lead-door", "test:suppression-everywhere"], "150R": ["test:direct-mail-formats"],
  "150DAC": ["test:a2p-and-invites", "test:command-center-surface"],
  "150HIAB": ["test:provider-waterfall", "test:provider-scorecard", "test:spend-backpressure"],
  "150KLMO": ["test:market-twin", "test:public-market-research", "test:relocation-planner"],
  "150QTV": ["test:two-way-channels", "test:scoped-search"], "150SZ": ["test:asset-producer", "test:lifetime-relationship"],
  "150W": ["test:buyer-constraints"], "150XY": ["test:listing-to-transaction-gate", "test:cda-effective-terms"],
  "150I2": [], "150J2": ["test:wave150-canaries"], "150Z": [],
})
const contract150 = (lane: (typeof WAVE150_LANE_IDS)[number]) => WAVE150_CONTRACT_PROOFS[lane] ?? []
interface Wave150Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE150_LANE_IDS)[number]> }
const WAVE150_GATES: Wave150Gate[] = [
  { gate: "release certification (whole build)", rulings: "C42, O1–O4 (150A/150AF)", lanes: ["150AAF"], hookLanes: ["150AAF"], canaries: [],
    proofs: ["test:release-blockers", "test:operations-docs", ...contract150("150AAF")] },
  { gate: "cross-office RLS + self-heal authority", rulings: "canary 2 (150B/150AA)", lanes: ["150BAA"], hookLanes: ["150BAA"], canaries: [],
    proofs: ["test:self-healing", "test:controlled-learning", "test:manager-governance-change", "test:cross-tenant-read", ...contract150("150BAA")] },
  { gate: "tenant hierarchy", rulings: "C34 (150C)", lanes: ["150C"], hookLanes: ["150C"], canaries: [],
    proofs: ["test:subscriber-provisioning", "test:subscriber-convergence", ...contract150("150C")] },
  { gate: "rawdata producer + identity + source planner", rulings: "C35, C36, owner rule 7 (150E/150F/150G)", lanes: ["150EFG"], hookLanes: ["150EFG"], canaries: [],
    proofs: ["test:lead-source-catalogue", ...contract150("150EFG")] },
  { gate: "moving moments + decision window", rulings: "C37, C38, R2 (150J/150N/150AD)", lanes: ["150JNAD"], hookLanes: ["150JNAD"], canaries: [],
    proofs: ["test:movement-signals", "test:opportunity-discovery", "test:customer-360", "test:network-intelligence", ...contract150("150JNAD")] },
  { gate: "one lead door + suppression", rulings: "150P, 150U", lanes: ["150PU"], hookLanes: ["150PU"], canaries: [],
    proofs: ["test:one-door-consent", "test:consented-intake", ...contract150("150PU")] },
  { gate: "direct-mail formats", rulings: "R3 (150R)", lanes: ["150R"], hookLanes: ["150R"], canaries: [],
    proofs: ["test:direct-mail-copy", "test:direct-mail-channel", ...contract150("150R")] },
  { gate: "A2P, invites + command center", rulings: "150D, 150AC", lanes: ["150DAC"], hookLanes: ["150DAC"], canaries: [],
    proofs: ["test:immediate-operations", "test:journey-audit", "test:command-center", ...contract150("150DAC")] },
  { gate: "provider stack + spend backpressure", rulings: "R5, R9, C39 (150H/150I/150AB)", lanes: ["150HIAB"], hookLanes: ["150HIAB"], canaries: [],
    proofs: ["test:provider-readiness", ...contract150("150HIAB")] },
  { gate: "market twin + public research + PCS", rulings: "R8, R9, C41 (150K/150L/150M/150O)", lanes: ["150KLMO"], hookLanes: ["150KLMO"], canaries: [],
    proofs: ["test:market-report-producer", ...contract150("150KLMO")] },
  { gate: "two-way channels + scoped search", rulings: "R1, R2, R4, R6, R7 (150Q/150T/150V)", lanes: ["150QTV"], hookLanes: ["150QTV"], canaries: [],
    proofs: ["test:persona-compliance", "test:audience-exclusion", "test:consented-intake", "test:inbound-communication", "test:search-visibility", ...contract150("150QTV")] },
  { gate: "humanized assets + lifetime relationship", rulings: "R6, R10 (150S/150Z)", lanes: ["150SZ"], hookLanes: ["150SZ"], canaries: [],
    proofs: ["test:lead-magnet-package", "test:arbiter-timing", ...contract150("150SZ")] },
  { gate: "buyer constraints + saved-home origins", rulings: "R5 photos, C27/C28 (150W)", lanes: ["150W"], hookLanes: ["150W"], canaries: [],
    proofs: ["test:client-portal", "test:collaborative-search", "test:conversational-buyer", ...contract150("150W")] },
  { gate: "listing → transaction + CDA terms", rulings: "R5 photos, C33 (150X/150Y)", lanes: ["150XY"], hookLanes: ["150XY"], canaries: [],
    proofs: ["test:closing-terms", "test:status-override", ...contract150("150XY")] },
  { gate: "chains/registry (wave 150)", rulings: "brief 150I2 (chains, manager registry, proof ownership, this block)", lanes: ["150I2"], hookLanes: ["150I2"], canaries: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:manager-dissent", "test:simulator-wiring", "test:production-readiness", ...contract150("150I2")] },
  { gate: "canaries (wave 150)", rulings: "the directive's 19 mandatory canaries", lanes: ["150J2"], hookLanes: ["150J2"], canaries: [], proofs: [...contract150("150J2")] },
  { gate: "convergence (wave 150)", rulings: "every Outside-lane item + the wave-149 §4 carried list (canary 18)", lanes: ["150Z"], hookLanes: ["150Z"], canaries: [],
    proofs: ["test:open-loop-ledger", "test:operations-docs", ...contract150("150Z")] },
]
const verdicts150 = WAVE150_GATES.map((g) => {
  const v = certify145(g, gateEnv, WAVE150_CONTRACT_PROOFS)
  return { ...v, reasons: v.reasons.map((r) => r.replace("when lane 145I closed", "when lane 150I2 closed")) }
})
const certified150 = verdicts150.filter((v) => v.state === "CERTIFIED"), external150 = verdicts150.filter((v) => v.state === "EXTERNAL"), notCertified150 = verdicts150.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts150) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(44)} owner ${v.owner.padEnd(22)} lanes ${(WAVE150_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(7)} proofs ${v.proofs.length}${v.reasons.length ? ` — ${v.reasons.join("; ")}` : ""}`)
const contractKeys150 = WAVE150_LANE_IDS.flatMap((l) => contract150(l))
const unpublished150 = WAVE150_LANE_IDS.filter((l) => WAVE150_CONTRACT_PROOFS[l] === null)
const earlierContractKeys150 = [...contractKeys145, ...contractKeys146, ...contractKeys147, ...contractKeys148, ...contractKeys149]
console.log(`    census: ${WAVE150_GATES.length} wave-150 gates; ${contractKeys150.length} lane contract keys (${contractKeys150.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys150.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys150.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys150.filter((k) => proofState(k) === "absent").length} absent); ${unpublished150.length} lane(s) unpublished; ${certified150.length} CERTIFIED · ${external150.length} EXTERNAL · ${notCertified150.length} NOT CERTIFIED`)
check("G38 every wave-150 gate names ≥1 proof or waits on an unpublished lane, waits only on wave-150 lanes, and every published wave-150 contract key is named by ≥1 wave-150 gate",
  WAVE150_GATES.every((g) => (g.proofs.length > 0 || g.lanes.some((l) => WAVE150_CONTRACT_PROOFS[l] === null)) && g.lanes.length > 0 && g.lanes.every((l) => (WAVE150_LANE_IDS as readonly string[]).includes(l)))
  && contractKeys150.every((k) => WAVE150_GATES.some((g) => g.proofs.includes(k))),
  contractKeys150.filter((k) => !WAVE150_GATES.some((g) => g.proofs.includes(k))).join(", "))
check("G39 no wave-150 contract key is claimed twice, none re-claims a key an earlier wave published (a re-asserted guard is a SURVIVOR), and every survivor a wave-150 gate names is registered + chained TODAY",
  new Set(contractKeys150).size === contractKeys150.length && reclaimedKeys(contractKeys150, earlierContractKeys150).length === 0
  && WAVE150_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys150.includes(k)).every((k) => proofState(k) === "ok"),
  [...reclaimedKeys(contractKeys150, earlierContractKeys150).map((k) => `${k} re-claimed`), ...WAVE150_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys150.includes(k) && proofState(k) !== "ok")].join(", "))
check("G40 every published wave-150 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner)",
  unwiredContractKeys(contractKeys150, proofState).length === 0 && unownedContractKeys(contractKeys150, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys150, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys150, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G41 POSITIVE CONTROL — an unpublished wave-150 lane holds its gate NOT CERTIFIED; a chained key whose script is not on disk holds the canaries gate NOT CERTIFIED; a key re-claimed from wave 149 is caught; a published, chained, owned key certifies",
  (() => {
    const env150: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: (rel) => rel !== "scripts/spec.ts", roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const waiting = certify145({ gate: "x", rulings: "", lanes: ["150Z"], proofs: ["test:spec"], canaries: [] }, { ...env150, fileExists: () => true }, { "150Z": null })
    const noFile = certify145({ gate: "canaries", rulings: "", lanes: ["150J2"], proofs: ["test:spec"], canaries: [] }, env150, { "150J2": ["test:spec"] })
    const ok = certify145({ gate: "y", rulings: "", lanes: ["150C"], proofs: ["test:spec"], canaries: [] }, { ...env150, fileExists: () => true }, { "150C": ["test:spec"] })
    return waiting.state === "NOT CERTIFIED" && waiting.reasons.some((r) => /had not published/.test(r))
      && noFile.state === "NOT CERTIFIED" && noFile.reasons.some((r) => /script file missing/.test(r)) && ok.state === "CERTIFIED"
      && reclaimedKeys(["test:arbiter-timing", "test:market-twin"], contractKeys149).join() === "test:arbiter-timing"
  })())
const gateDoc150 = matrix.split(/^## /m).find((s) => /^Wave 150 release gate/i.test(s)) ?? ""
const gateRows150 = parseGateRows(gateDoc150)
console.log(`    reading: READINESS-MATRIX.md "Wave 150 release gate" section ${gateDoc150 ? `present — ${gateRows150.length} gate row(s)` : "absent"}`)
check("G42 when the matrix carries a wave-150 release-gate section, it has a row per wave-150 gate (the rule applies the moment the section lands)",
  !gateDoc150 || WAVE150_GATES.every((g) => gateRows150.includes(g.gate.toLowerCase())), WAVE150_GATES.filter((g) => !gateRows150.includes(g.gate.toLowerCase())).map((g) => g.gate).join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 151 (lane 151L) — G⁷ · THE WAVE-151 GATES. One gate per OWNER RULING THAT CHANGED CODE on 2026-11-09, each
// certified by THREE readings taken on every run: (1) the lane contract keys + the chained survivors (the certify145 rule,
// as waves 145–150); (2) the migration(s) the ruling landed as carry the APPLIED stamp through the ONE classifier
// (scripts/migration-status.ts claimOf — the integrator stamps on apply and regenerates the caches from the live catalog);
// (3) THE RULE itself, read from STRIPPED source, the migrations' stripped SQL and the generated caches — never a waypoint
// (CLAUDE.md §2: no count a later migration moves, no stamp text that flips, no string that only holds while a step is
// unfinished; a migration's ADD COLUMN list is parsed from its own SQL and checked against the snapshot). Rulings that
// needed no migration (151E dimensions, 151G selection, 151I voice) certify on (1) + (3). A gate whose migration lacks its
// stamp, or whose rule no longer holds in the tree, reads NOT CERTIFIED — never green by omission. The opt-in lead
// acquisition plans and the qualified-release meter were dropped by the owner (2026-11-09) and are NOT a gate.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁷ · wave 151 gates — the owner's 2026-11-09 rulings that changed code → applied migration + the rule in the tree + the lane contracts]")
const WAVE151_LANE_IDS = ["151A", "151A2", "151B", "151C", "151D", "151E", "151F", "151G", "151H", "151I", "151J", "151K", "151L"] as const
/** NEW proof keys per wave-151 lane (every lane had published its notes when lane 151L closed; null would mean unpublished). */
const WAVE151_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE151_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "151A": ["test:subscription-acceptance"], "151A2": ["test:legal-packets"], "151B": ["test:access-matrix"], "151C": ["test:acquisition-door"],
  "151D": ["test:early-opportunity-plays"], "151E": ["test:readiness-dimensions"], "151F": ["test:tenant-provider-connections"],
  "151G": ["test:provider-gap-matrix"], "151H": ["test:direct-mail-rendering"], "151I": ["test:sender-voice"], "151J": ["test:saved-home-alerts"],
  "151K": ["test:transaction-addenda"], "151L": ["test:wave151-canaries"],
})
const contract151 = (lane: (typeof WAVE151_LANE_IDS)[number]) => WAVE151_CONTRACT_PROOFS[lane] ?? []
const sql151 = (n: number): string => { const f = migrationNamed(n); return f ? stripSqlComments(read(`${MIG}/${f}`)) : "" }
const src151 = (p: string): string => (existsSync(join(ROOT, p)) ? stripComments(read(p)) : "")
const rawText151 = (p: string): string => (existsSync(join(ROOT, p)) ? read(p) : "")
/** A `const NAME = [ "a", "b" ]` (or Object.freeze([...])) list in STRIPPED source — the vocabulary mirrors' reader (scripts/check-vocabulary-guard.ts). */
const constList151 = (p: string, name: string): string[] => { const m = new RegExp(`const ${name}\\s*=\\s*(?:Object\\.freeze\\()?\\[([^\\]]*)\\]`, "s").exec(src151(p)); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [] }
const sameSet151 = (a: readonly string[], b: readonly string[]) => a.length > 0 && a.length === b.length && [...a].sort().join() === [...b].sort().join()
const liveVocab151 = (t: string, c: string): string[] => CHECK_VOCABULARIES[t]?.[c] ?? []
const liveCols151 = (t: string): string[] => SCHEMA_SNAPSHOT[t] ?? []
/** The (table, column) pairs a migration ADDs, parsed from its own SQL — derived, so the number is never pinned. */
const addedColumns151 = (sql: string): Array<{ table: string; column: string }> => {
  const out: Array<{ table: string; column: string }> = []
  for (const m of sql.matchAll(/ALTER TABLE\s+(?:public\.)?(\w+)([\s\S]*?);/gi)) for (const c of m[2].matchAll(/ADD COLUMN(?: IF NOT EXISTS)?\s+(\w+)/gi)) out.push({ table: m[1].toLowerCase(), column: c[1].toLowerCase() })
  return out
}
const columnsLive151 = (n: number): { ok: boolean; missing: string[]; n: number } => { const cols = addedColumns151(sql151(n)); const missing = cols.filter((c) => !liveCols151(c.table).includes(c.column)).map((c) => `${c.table}.${c.column}`); return { ok: cols.length > 0 && missing.length === 0, missing, n: cols.length } }
const fnSlice151 = (src: string, head: string): string => { const i = src.indexOf(head); if (i < 0) return ""; const j = src.indexOf("\n}\n", i); return src.slice(i, j < 0 ? undefined : j) }
const before151 = (s: string, a: string, b: string): boolean => { const i = s.indexOf(a), j = s.indexOf(b); return i >= 0 && j >= 0 && i < j }
interface Rule151 { ok: boolean; why: string }
const rule151 = (parts: Array<[string, boolean]>): Rule151 => ({ ok: parts.every(([, ok]) => ok), why: parts.map(([w, ok]) => `${w} ${ok ? "✓" : "✗"}`).join(" · ") })
interface Wave151Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE151_LANE_IDS)[number]>; /** the migration numbers the ruling landed as — each must read `applied` through claimOf ([] = the ruling needed none) */ migrations: number[]; /** THE RULE, read from the tree on every run */ rule: () => Rule151 }
const WAVE151_GATES: Wave151Gate[] = [
  { gate: "contracts approval + immutable acceptance (m959)", rulings: "151A/151A2 — a draft never activates; approval is a recorded owner/counsel act; the signatory is the books seat; the accepted copy is immutable", lanes: ["151A", "151A2"], hookLanes: ["151A"], canaries: [], migrations: [959],
    proofs: ["test:contract-lanes", ...contract151("151A"), ...contract151("151A2")],
    rule: () => { const sql = sql151(959), legal = src151("lib/legal/subscription-agreement.ts"); return rule151([
      ["active⇒approved CHECK in m959", /platform_contract_templates_active_is_approved/.test(sql)], ["append-only acceptance trigger", /tenant_contract_signatures_append_only/.test(sql)],
      ["approval vocabulary == live CHECK", sameSet151(constList151("lib/legal/subscription-agreement.ts", "AGREEMENT_APPROVAL_STATUSES"), liveVocab151("platform_contract_templates", "approval_status"))],
      ["m959 columns live", columnsLive151(959).ok], ["activation refuses a draft", /export function templateActivationRefusal/.test(legal) && /isDraftMarked\(/.test(legal)],
      ["signatory = the books seat", /export async function assessSignatoryAuthority/.test(legal) && /resolveBrokerageFinanceAdmin\(/.test(legal)]]) } },
  { gate: "team-lead team-scoped contacts (m963)", rulings: "151B L4 — team leaders see the Contacts of the teams they lead, never brokerage-wide", lanes: ["151B"], hookLanes: ["151B"], canaries: [], migrations: [963],
    proofs: ["test:scoped-search", "test:cross-office-rls", ...contract151("151B")],
    rule: () => { const sql = sql151(963), lv = src151("lib/auth/lead-visibility.ts"); return rule151([
      ["policy anchored on teams.team_lead_id = auth.uid()", /ALTER POLICY team_lead_read_team_contacts/.test(sql) && /team_lead_id = auth\.uid\(\)/.test(sql) && /is_tenant_principal_team_lead\(\)/.test(sql)],
      ["code twin resolveTeamLeadContactScope + ONE filter applicator", /export async function resolveTeamLeadContactScope/.test(lv) && /export function teamContactOrFilter/.test(lv)],
      ["the search reads the team scope", /resolveTeamLeadContactScope\(/.test(src151("lib/search/scoped-record-search.ts"))]]) } },
  { gate: "users rows narrowed to staff, own row, assigned agent (m964)", rulings: "151B L5 — contact and vendor seats never read the tenant roster", lanes: ["151B"], hookLanes: ["151B"], canaries: [], migrations: [964],
    proofs: ["test:cross-tenant-read", ...contract151("151B")],
    rule: () => { const sql = sql151(964); return rule151([
      ["ALTER POLICY users_same_brokerage_select", /ALTER POLICY users_same_brokerage_select/.test(sql)],
      ["staff arm + assigned-agent arm + vendor booking/assignment arms", /is_tenant_staff_seat\(\)/.test(sql) && /is_own_agent_user_id\(id\)/.test(sql) && /vendor_bookings/.test(sql) && /vendor_assignments/.test(sql)],
      ["no bare tenant arm (a tenant predicate standing alone as an OR arm)", !/current_user_brokerage_id\(\)\)\s*\)?\s*OR\b/.test(sql)]]) } },
  { gate: "vendor seats read assigned work only (m965)", rulings: "151B S4 — vendors see assigned records only; a lender is a vendor category resolved through the lender rail", lanes: ["151B"], hookLanes: ["151B"], canaries: [], migrations: [965],
    proofs: ["test:persona-compliance", ...contract151("151B")],
    rule: () => { const sql = sql151(965); return rule151([
      ["vendor_has_transaction_access() learns the lender rail's vendor_assignments", /vendor_has_transaction_access\(/.test(sql) && /vendor_assignments/.test(sql)],
      ["assignment / booking / grant / document policies narrowed (≥1 ALTER POLICY) + the vendor's own update policy", (sql.match(/ALTER POLICY/g) ?? []).length >= 1 && /CREATE POLICY vendor_bookings_vendor_update_own/.test(sql)],
      ["the lender gate anchors on vendor_assignments + the vendor category (never users.user_type = 'lender')", /vendor_assignments/.test(src151("lib/kernel/portal-auth.ts")) && /export function isLenderVendorCategory/.test(src151("lib/kernel/lender-linkage.ts")) && !/user_type\s*===?\s*["']lender["']/.test(src151("lib/kernel/portal-auth.ts") + src151("lib/kernel/lender-linkage.ts"))]]) } },
  { gate: "photographer delivery is a third photo source (m966)", rulings: "151B L6.3 — the assigned photographer uploads for exactly its booked listing; review, never auto-publish", lanes: ["151B"], hookLanes: ["151B"], canaries: [], migrations: [966],
    proofs: ["test:listing-to-transaction-gate", ...contract151("151B")],
    rule: () => { const pm = src151("app/actions/photo-management.ts"), door = fnSlice151(pm, "export async function submitPhotographerDelivery"); return rule151([
      ["LISTING_PHOTO_SOURCES == live CHECK and carries vendor_delivery", sameSet151(constList151("lib/listings/owner-photo-upload.ts", "LISTING_PHOTO_SOURCES"), liveVocab151("listing_media", "photo_source")) && liveVocab151("listing_media", "photo_source").includes("vendor_delivery")],
      ["m966 columns live (vendor_booking_id)", columnsLive151(966).ok], ["the ONE provenance writer", /export async function recordPhotographerDelivery/.test(src151("lib/listings/owner-photo-upload.ts"))],
      ["the door gates the vendor seat before the service client", door.length > 0 && before151(door, "requireVendorActor(", "createServiceClient(")]]) } },
  { gate: "raw freshness per signal type + held_stale (m967)", rulings: "151C — stale observations held by age/type before any spend; history kept as evidence", lanes: ["151C"], hookLanes: ["151C"], canaries: [], migrations: [967],
    proofs: ["test:rawdata-ingress", "test:source-discovery-planner", ...contract151("151C")],
    rule: () => { const sc = src151("lib/kernel/scraping.ts"), pp = fnSlice151(src151("lib/lead-pipeline/pipeline-processor.ts"), "export async function processRawRecord"); return rule151([
      ["FRESHNESS_VERDICTS == live CHECK", sameSet151(constList151("lib/lead-pipeline/freshness.ts", "FRESHNESS_VERDICTS"), liveVocab151("raw_scraped_leads", "freshness_verdict"))],
      ["held_stale in the live status CHECK and in RAW_PROCESSING_STATUSES", liveVocab151("raw_scraped_leads", "processing_status").includes("held_stale") && constList151("lib/lead-pipeline/processing-status.ts", "RAW_PROCESSING_STATUSES").includes("held_stale")],
      ["m967 columns live", columnsLive151(967).ok], ["the producer judges freshness before it writes the raw row", (() => { const ing = fnSlice151(sc, "export async function ingestRawSourceBatch"); return ing.length > 0 && before151(ing, "evaluateFreshness(", ".from('raw_scraped_leads')") })()],
      ["the pipeline holds before enrichment spend", pp.length > 0 && /held_stale/.test(pp) && before151(pp, "held_stale", "enrichWithPeopleData(")]]) } },
  { gate: "provider monitors + signed replay-safe Exa webhook (m969)", rulings: "151D — Exa hunts people only under the play gates; monitors push deltas to a signed, idempotent door; rows enter THE ONE producer", lanes: ["151D"], hookLanes: ["151D"], canaries: [], migrations: [969],
    proofs: ["test:webhook-contract", "test:public-market-research", ...contract151("151D")],
    rule: () => { const route = src151("app/api/webhooks/exa/route.ts"); return rule151([
      ["provider_monitors is a live table", LIVE_TABLES.includes("provider_monitors")],
      ["its three vocabularies == code constants", sameSet151(constList151("lib/providers/exa/monitors.ts", "EXA_MONITOR_PROVIDERS"), liveVocab151("provider_monitors", "provider")) && sameSet151(constList151("lib/acquisition-plays/contract.ts", "PLAY_KEYS"), liveVocab151("provider_monitors", "play_key")) && sameSet151(constList151("lib/providers/exa/monitors.ts", "PROVIDER_MONITOR_STATUSES"), liveVocab151("provider_monitors", "status"))],
      ["the door verifies an HMAC with a length-guarded compare", /createHmac\(\s*["']sha256["']/.test(route + src151("lib/providers/exa/monitors.ts")) && /timingSafeEqual\(/.test(route + src151("lib/providers/exa/monitors.ts"))],
      ["the door is in the webhook contract", WEBHOOK_CONTRACT.some((w) => /\/api\/webhooks\/exa/.test(w.path))],
      ["every play ends in the ONE producer or an arbiter door (PLAY_CARDS endsIn)", /ingestRawSourceBatch/.test(src151("lib/acquisition-plays/contract.ts"))]]) } },
  { gate: "platform credential vocabulary admits a tenant BatchData key (m975)", rulings: "151F — a tenant connects its own supported provider through Settings; unsupported providers say so; the platform key is never a fallback", lanes: ["151F"], hookLanes: ["151F"], canaries: [], migrations: [975],
    proofs: ["test:provider-waterfall", "test:provider-scorecard", ...contract151("151F")],
    rule: () => { const tpc = src151("lib/providers/tenant-provider-connections.ts"), act = src151("app/actions/tenant-connections.ts"); return rule151([
      ["live platform CHECK admits batchdata", liveVocab151("platform_credentials", "platform").includes("batchdata")],
      ["the catalogue: batchdata connectable, the rest honestly unsupported, eight states", /batchdata:/.test(tpc) && /unsupported/.test(tpc) && /export function deriveTenantProviderConnectionState/.test(tpc)],
      ["the connect door seals the secret and never reads the platform key", /encryptSecret\(/.test(act) && !/BATCHDATA_API_KEY/.test(act)],
      ["the client takes a tenant key as an option (no fallback inside the tenant path)", /apiKey\??:/.test(src151("lib/external/batchdata-client.ts"))]]) } },
  { gate: "platform acquisition caps — null means stop (m976)", rulings: "151F — the platform's own acquisition spend is capped by the owner (monthly / per tenant / per pull); no default; no per-lead fee", lanes: ["151F"], hookLanes: ["151F"], canaries: [], migrations: [976],
    proofs: ["test:spend-backpressure", ...contract151("151F")],
    rule: () => { const caps = src151("lib/vendor-governance/platform-acquisition-caps.ts"); return rule151([
      ["platform_settings.acquisition_budget_caps live", liveCols151("platform_settings").includes("acquisition_budget_caps")],
      ["backpressure refuses on a null cap", /platformCapRemainingUsd === null/.test(src151("lib/vendor-governance/budget-eval.ts"))],
      ["no made-up dollar default in the caps module", !/(monthly_usd|per_tenant_monthly_usd|per_pull_usd)\s*[:=]\s*\d/.test(caps)],
      ["the pooled lane judges every want per tenant from one read", /platformCapRemainingFromLedger\(platformCaps,\s*ledgerRead\.rows,\s*brokerageId\)/.test(src151("lib/lead-pipeline/pooled-pull.ts"))],
      ["no per-lead or qualified-release object anywhere in the caps / connections modules (owner: dropped)", !/qualified_lead_release|platform_sourced_leads_opt_in|per_lead_fee|perLeadFee/i.test(caps + src151("lib/providers/tenant-provider-connections.ts"))]]) } },
  { gate: "tenant return address + delivery truth (m980/m981)", rulings: "151H — blank layouts; the tenant's own verified, approved sender address; the platform's return address never printed; six separate delivery truths", lanes: ["151H"], hookLanes: ["151H"], canaries: [], migrations: [980, 981],
    proofs: ["test:direct-mail-formats", "test:mailing-cass", ...contract151("151H")],
    rule: () => { const d = src151("lib/providers/dispatch.ts"); return rule151([
      ["direct_mail_sender_addresses is a live table", LIVE_TABLES.includes("direct_mail_sender_addresses")], ["m980 + m981 columns live", columnsLive151(980).ok && columnsLive151(981).ok],
      ["the dispatcher resolves the tenant's sender through the ONE gate; the platform's id is read ONLY so the gate can refuse it (never a `??` / `||` fallback)", /decideSenderAddress\(/.test(d) && (d.match(/process\.env\.LOB_RETURN_ADDRESS_ID/g) ?? []).length >= 1 && (d.match(/process\.env\.LOB_RETURN_ADDRESS_ID/g) ?? []).length === (d.match(/platformLobAddressId:\s*process\.env\.LOB_RETURN_ADDRESS_ID/g) ?? []).length && !/(\?\?|\|\|)\s*process\.env\.LOB_RETURN_ADDRESS_ID/.test(d)],
      ["the gate refuses the platform's address by NAME", /export function decideSenderAddress/.test(src151("lib/providers/mailing-cass-gate.ts")) && /platform/.test(fnSlice151(src151("lib/providers/mailing-cass-gate.ts"), "export function decideSenderAddress"))],
      ["six separate truths — a 2xx is apiAccepted only", /export function mailPieceTruth/.test(src151("lib/direct-mail/mail-piece-rules.ts")) && /apiAccepted/.test(src151("lib/direct-mail/mail-piece-rules.ts"))]]) } },
  { gate: "saved-home verified state → the arbiter decides (m983)", rulings: "151J — alerts from actual change data; no duplicate across re-list / reversal; preferences unset → the arbiter decides; a metered re-read only under an approved line + the caps", lanes: ["151J"], hookLanes: ["151J"], canaries: [], migrations: [983],
    proofs: ["test:client-portal", "test:saved-home-nudge", ...contract151("151J")],
    rule: () => { const w = src151("lib/property-alerts/saved-home-watch.ts"); return rule151([
      ["m983 columns live", columnsLive151(983).ok], ["SAVED_HOME_VERIFICATION_SOURCES == live CHECK", sameSet151(constList151("lib/property-alerts/saved-home-watch.ts", "SAVED_HOME_VERIFICATION_SOURCES"), liveVocab151("saved_properties", "last_verified_source"))],
      ["the watch asks THE arbiter door and delegates delivery to THE router half", /decideSavedHomeNudge\(/.test(w) && /deliverSavedHomeNudgeDecision/.test(w)],
      ["the metered re-read sits behind the plan-line approval and the platform caps", /paidPullApproval\(/.test(w) && /decideSpendBackpressure\(/.test(w)],
      ["the daily tick is the alert cron route (no page graph)", /watchSavedHomes/.test(src151("app/api/property-alerts/run/route.ts"))]]) } },
  { gate: "addenda govern by signed effective language; immutable history; CDA-disabled closes (m986)", rulings: "151K — executed addenda update the governing terms; unordered contradictions are unresolved, never numbered; a brokerage without a CDA closes without one; funds never asserted from a date", lanes: ["151K"], hookLanes: ["151K"], canaries: [], migrations: [986],
    proofs: ["test:cda-closing-flow", "test:cda-effective-terms", ...contract151("151K")],
    rule: () => { const sql = sql151(986), gtr = src151("lib/offers/governing-terms-rule.ts"), cda = src151("lib/transactions/cda-closing-policy.ts"); return rule151([
      ["history immutable at the database (trigger BEFORE UPDATE OR DELETE + the executed-addendum CHECK)", /contract_term_versions_immutable\(\)/.test(sql) && /contract_term_versions_immutable_trg/.test(sql) && /BEFORE UPDATE OR DELETE/i.test(sql) && /contract_term_versions_executed_addendum_has_document_check/.test(sql)],
      ["precedence by effective language; same-source contradictions unresolved", /unresolvedTieSources/.test(gtr) && /unresolvedTieSources:\s*\["addendum",\s*"amendment"\]/.test(gtr)],
      ["the listing rail applies the same rule to amendments", /unresolvedTieSources:\s*\["amendment"\]/.test(src151("lib/listings/listing-agreement-terms.ts"))],
      ["a CDA never blocks a close; funds only from receipt evidence", /fundsReceivedOnlyFromReceiptEvidence:\s*true/.test(cda) && !/blocksClosing:\s*true/.test(cda) && /export function noCdaClosingProof/.test(cda)]]) } },
  { gate: "readiness dimensions + helpful-action arbiter (no migration)", rulings: "151E — desire / expectation / feasibility / timing / confidence stored separately with an evidence class; the person's words outrank enrichment; preferences unset → the arbiter decides; no sensitive inference is ever named", lanes: ["151E"], hookLanes: ["151E"], canaries: [], migrations: [],
    proofs: ["test:moving-moments", "test:decision-window", "test:movement-signals", ...contract151("151E")],
    rule: () => { const mm = src151("lib/intent/moving-moments.ts"), fa = src151("lib/ai-isa/followup-arbiter.ts"), ms = src151("lib/intent/movement-signals.ts"); return rule151([
      ["the five dimensions named separately", ["desire", "expectation", "feasibility", "timing", "confidence"].every((d) => new RegExp(`\\b${d}\\s*:`).test(mm))],
      ["the five evidence classes", ["verified_intent", "expressed_interest", "inferred_possibility", "market_level_opportunity", "stale_contradicted"].every((c) => mm.includes(c))],
      ["the helpful-action frame — no default cadence, never-mention carried", /function helpfulActionFrame/.test(fa) && /arbiter_decides/.test(fa) && /neverMention/.test(fa)],
      ["an existing contact re-enters on the SAME contact (never a Lead, no provider call)", /export async function reassessExistingContact/.test(ms) && /newLeadCreated:\s*false/.test(ms) && /providerCalls:\s*0/.test(ms)]]) } },
  { gate: "provider selection by function, cost and license (no migration)", rulings: "151G — nothing is selected or activated; RentCast data types distinct and labelled; buyer results labelled by source; LICENSE, never license", lanes: ["151G"], hookLanes: ["151G"], canaries: [], migrations: [],
    proofs: ["test:market-twin", "test:provider-scorecard", ...contract151("151G")],
    rule: () => { const sc = src151("lib/providers/provider-scorecard.ts"); return rule151([
      ["selection status: selected null, nothing activated", /PROVIDER_SELECTION_STATUS/.test(sc) && /selected:\s*null/.test(sc) && /PROVIDER_RECOMMENDATION/.test(sc)],
      ["RentCast data types + ONE price-basis rule", /export function rentcastPriceBasis/.test(src151("lib/market-reports/contract.ts")) && /RENTCAST_DATA_TYPES/.test(src151("lib/market-reports/contract.ts"))],
      ["buyer results labelled by source order and verified status", /BUYER_LISTING_SOURCE_ORDER/.test(src151("lib/property/external-listings-search.ts")) && /verifiedStatus/.test(src151("lib/property/external-listings-search.ts"))],
      ["American spelling in the activation labels", !/licence/i.test(rawText151("lib/ai-isa/property-lookup-rail.ts"))]]) } },
  { gate: "sender voice before the first draft (no migration)", rulings: "151I — AI copy is written in the sender's words, tagline, tone and signature from the first draft, geared to the audience first; one brand-voice reader", lanes: ["151I"], hookLanes: ["151I"], canaries: [], migrations: [],
    proofs: ["test:asset-producer", "test:video-script-compliance", ...contract151("151I")],
    rule: () => rule151([
      ["THE brand-voice reader compiles a versioned brief", /export async function loadSenderVoiceBrief/.test(src151("lib/kernel/brand-voice.ts")) && /export function renderSenderVoiceBrief/.test(src151("lib/kernel/brand-voice.ts"))],
      ["the copy engine and the ISA cascade lead with it", /renderSenderVoiceBrief\(/.test(src151("lib/kernel/ai-copy.ts")) && /loadSenderVoiceBrief\(/.test(src151("lib/ai-isa/brand-voice-prompt.ts"))],
      ["the final phase checks the brief", /voiceBrief/.test(src151("lib/marketing/humanize-final.ts"))]]) },
  { gate: "chains/registry (wave 151)", rulings: "brief 151L — every wave-151 proof key registered, chained and owned; this block", lanes: ["151L"], hookLanes: ["151L"], canaries: [], migrations: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:production-readiness"],
    rule: () => rule151([["every wave-151 contract key has an accountable manager", WAVE151_LANE_IDS.flatMap((l) => contract151(l)).every((k) => !!proofOwner.get(k))]]) },
  { gate: "canaries (wave 151)", rulings: "the directive's REQUIRED CANARIES — ten groups, each on memSupabase through the real survivors, with a blind spot and a positive control; wave-150 canaries reused by import", lanes: ["151L"], hookLanes: ["151L"], canaries: [], migrations: [],
    proofs: [...contract151("151L")],
    rule: () => { const c = src151("scripts/wave151-canaries.ts"); const n = (c.match(/\bcanary\(\{/g) ?? []).length; return rule151([
      ["the runner exists and reuses the wave-150 canaries by import", c.length > 0 && /from "\.\/wave150-canaries"/.test(c)],
      ["every canary carries a blind spot and a positive control (counted — at least one per registered canary, never pinned)", n >= 10 && (c.match(/blindSpot:/g) ?? []).length >= n && (c.match(/positiveControl:/g) ?? []).length >= n]]) } },
  { gate: "convergence (wave 151)", rulings: "the 96 wave-150 rows re-verified against the tree; O1–O4 re-measured read-only; the §L L1/L2 obligation closes on the applied stamps", lanes: ["151L"], hookLanes: ["151L"], canaries: [], migrations: [955, 956],
    proofs: ["test:open-loop-ledger", "test:release-blockers", "test:operations-docs"],
    rule: () => rule151([["release-blockers carries the §L L1/L2 obligation derived from the stamps", /"L1-L2"/.test(src151("scripts/release-blockers-guard.ts"))]]) },
]
/** PURE — a wave-151 gate's verdict: certify145's, then NOT CERTIFIED while a named migration lacks the applied stamp or the rule does not hold.
 *  (wave 152, lane 152L: generic over the gate's lane vocabulary, so the wave-152 block reads its gates through this SAME function.) */
function certify151<G extends GateSpec & { lanes: readonly string[]; rulings?: string; migrations: number[] }>(g: G, env: GateEnv, contracts: Readonly<Record<string, readonly string[] | null>>, stamp: (n: number) => string, ruleOf: (g: G) => Rule151): GateVerdict & { stamps: string[]; rule: Rule151 } {
  const v = certify145(g, env, contracts)
  const stamps = g.migrations.map((n) => `m${n} ${stamp(n)}`)
  const reasons = [...v.reasons]
  for (const n of g.migrations) { const s = stamp(n); if (s !== "applied") reasons.push(`m${n} stamped ${s} — the ruling's migration is not APPLIED LIVE`) }
  const r = ruleOf(g)
  if (!r.ok) reasons.push(`the rule does not hold in the tree: ${r.why}`)
  return { ...v, state: reasons.length ? "NOT CERTIFIED" : v.state, reasons, stamps, rule: r }
}
const stamp151 = (n: number): string => stampOf(migrationNamed(n))
const verdicts151 = WAVE151_GATES.map((g) => certify151(g, gateEnv, WAVE151_CONTRACT_PROOFS, stamp151, (x) => x.rule()))
const certified151 = verdicts151.filter((v) => v.state === "CERTIFIED"), external151 = verdicts151.filter((v) => v.state === "EXTERNAL"), notCertified151 = verdicts151.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts151) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(78)} owner ${v.owner.padEnd(22)} lanes ${(WAVE151_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(10)} proofs ${v.proofs.length} ${v.stamps.length ? `migrations ${v.stamps.join(", ")}` : "no migration"}\n                  rule: ${v.rule.why}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys151 = WAVE151_LANE_IDS.flatMap((l) => contract151(l))
const unpublished151 = WAVE151_LANE_IDS.filter((l) => WAVE151_CONTRACT_PROOFS[l] === null)
const earlierContractKeys151 = [...earlierContractKeys150, ...contractKeys150]
const migrations151 = [...new Set(WAVE151_GATES.flatMap((g) => g.migrations))].sort((a, b) => a - b)
console.log(`    census: ${WAVE151_GATES.length} wave-151 gates; ${contractKeys151.length} lane contract keys (${contractKeys151.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys151.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys151.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys151.filter((k) => proofState(k) === "absent").length} absent); ${unpublished151.length} lane(s) unpublished; migrations named ${migrations151.map((n) => `m${n} (${stamp151(n)})`).join(", ")}; ${certified151.length} CERTIFIED · ${external151.length} EXTERNAL · ${notCertified151.length} NOT CERTIFIED`)
check("G43 every wave-151 gate names ≥1 proof, waits only on wave-151 lanes, names only migrations that exist in the tree, and every published wave-151 contract key is named by ≥1 wave-151 gate",
  WAVE151_GATES.every((g) => g.proofs.length > 0 && g.lanes.length > 0 && g.lanes.every((l) => (WAVE151_LANE_IDS as readonly string[]).includes(l)) && g.migrations.every((n) => !!migrationNamed(n)))
  && contractKeys151.every((k) => WAVE151_GATES.some((g) => g.proofs.includes(k))),
  [...contractKeys151.filter((k) => !WAVE151_GATES.some((g) => g.proofs.includes(k))), ...WAVE151_GATES.flatMap((g) => g.migrations.filter((n) => !migrationNamed(n)).map((n) => `m${n} not in the tree`))].join(", "))
check("G44 no wave-151 contract key is claimed twice, none re-claims a key an earlier wave published (a re-asserted guard is a SURVIVOR), and every survivor a wave-151 gate names is registered + chained TODAY",
  new Set(contractKeys151).size === contractKeys151.length && reclaimedKeys(contractKeys151, earlierContractKeys151).length === 0
  && WAVE151_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys151.includes(k)).every((k) => proofState(k) === "ok"),
  [...reclaimedKeys(contractKeys151, earlierContractKeys151).map((k) => `${k} re-claimed`), ...WAVE151_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys151.includes(k) && proofState(k) !== "ok").map((k) => `${k} ${proofState(k)}`)].join(", "))
check("G45 every published wave-151 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner)",
  unwiredContractKeys(contractKeys151, proofState).length === 0 && unownedContractKeys(contractKeys151, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys151, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys151, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G46 POSITIVE CONTROL — a gate whose migration lacks the applied stamp is NOT CERTIFIED naming it; a gate whose rule fails is NOT CERTIFIED naming the rule; a landed, chained, owned gate with applied stamps and a holding rule certifies; the SQL column parser and the frozen-list reader still see what they were written for",
  (() => {
    const env151: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const base: Wave151Gate = { gate: "x", rulings: "", lanes: ["151B"], proofs: ["test:spec"], canaries: [], migrations: [963], rule: () => rule151([["holds", true]]) }
    const unstamped = certify151(base, env151, { "151B": ["test:spec"] }, () => "not_applied", (g) => g.rule())
    const badRule = certify151(base, env151, { "151B": ["test:spec"] }, () => "applied", () => rule151([["the rule", false]]))
    const ok = certify151(base, env151, { "151B": ["test:spec"] }, () => "applied", (g) => g.rule())
    const cols = addedColumns151("ALTER TABLE public.saved_properties\n  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,\n  ADD COLUMN IF NOT EXISTS verification_hold text;\nALTER TABLE public.other ADD COLUMN x int;")
    return unstamped.state === "NOT CERTIFIED" && unstamped.reasons.some((r) => /m963 stamped not_applied/.test(r)) && badRule.state === "NOT CERTIFIED" && badRule.reasons.some((r) => /the rule does not hold/.test(r)) && ok.state === "CERTIFIED"
      && cols.length === 3 && cols[0].table === "saved_properties" && cols[1].column === "verification_hold" && cols[2].table === "other"
      && constList151("lib/intent/moving-moments.ts", "KNOWN_DEADLINE_KINDS").includes("lease_end") && constList151("lib/lead-pipeline/freshness.ts", "FRESHNESS_VERDICTS").length === 6
      && !/current_user_brokerage_id\(\)\)\s*\)?\s*OR\b/.test("USING ((brokerage_id = public.current_user_brokerage_id()) AND public.is_tenant_staff_seat()) OR (id = auth.uid()))")
      && /current_user_brokerage_id\(\)\)\s*\)?\s*OR\b/.test("USING ((brokerage_id = public.current_user_brokerage_id()) OR (id = auth.uid()))")
  })())
const gateDoc151 = matrix.split(/^## /m).find((s) => /^Wave 151 release gate/i.test(s)) ?? ""
const gateRows151 = parseGateRows(gateDoc151)
console.log(`    reading: READINESS-MATRIX.md "Wave 151 release gate" section ${gateDoc151 ? `present — ${gateRows151.length} gate row(s)` : "absent"}`)
check("G47 when the matrix carries a wave-151 release-gate section, it has a row per wave-151 gate and no row for a gate this block does not know (the rule applies the moment the section lands)",
  !gateDoc151 || (WAVE151_GATES.every((g) => gateRows151.includes(g.gate.toLowerCase())) && gateRows151.every((r) => WAVE151_GATES.some((g) => g.gate.toLowerCase() === r))),
  [...WAVE151_GATES.filter((g) => !gateRows151.includes(g.gate.toLowerCase())).map((g) => `missing: ${g.gate}`), ...gateRows151.filter((r) => !WAVE151_GATES.some((g) => g.gate.toLowerCase() === r)).map((r) => `unknown row: ${r}`)].join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 152 (lane 152L) — G⁸ · THE WAVE-152 GATES. One gate per OWNER REQUIREMENT THAT CHANGED CODE (the owner's 2026-11-11 words,
// $S/WAVE152_OWNER_NOTES.md: tenant-facing copy and payer truth; the ROI ledger reader; unique QR codes with destinations and an
// optional region on every mail format; managers / arbiter / orchestrators; document readers that fill draft financial fields;
// compliance that COMPARES terms; the correct final Closing Disclosure on any change, blocking without a CDA; the CDA opt-in;
// the proposed-addendum signature door; customer journeys and the convergence lane). Certified by the SAME three readings as the
// wave-151 block (certify151, unchanged): (1) the lane contract keys + the chained survivors; (2) the migration(s) the requirement
// landed as carry the APPLIED stamp (claimOf); (3) THE RULE, read from STRIPPED source, the migrations' stripped SQL and the
// GENERATED caches — never a waypoint (no pinned count, no line number, no stamp text). A requirement that needed no migration
// certifies on (1) + (3). A gate whose rule no longer holds reads NOT CERTIFIED — never green by omission. CERTIFIED is an
// engineering reading: the owner obligations below (O1 storage — now including the listing-media half —, O2 seeds, O3/O4
// hosting) and the external verdicts (live provider calls, counsel sign-off, deployment smoke) are never discharged by it.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁸ · wave 152 gates — the owner's 2026-11-11 requirements that changed code → applied migration + the rule in the tree + the lane contracts]")
const WAVE152_LANE_IDS = ["152A", "152B", "152C", "152D", "152E", "152F", "152G", "152H", "152I", "152J", "152K", "152L"] as const
/** NEW proof keys per wave-152 lane ([] = the lane EXTENDED existing guards and registered no new key; null would mean unpublished). */
const WAVE152_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE152_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "152A": ["test:tenant-facing-copy"], "152B": ["test:roi-outcome-ledger"], "152C": [], "152D": ["test:receipt-intelligence"], "152E": [],
  "152F": ["test:addendum-signatures"], "152G": ["test:settlement-reconciliation"], "152H": [], "152I": ["test:manager-ownership-matrix"],
  "152J": [], "152K": [], "152L": ["test:wave152-canaries"],
})
const contract152 = (lane: (typeof WAVE152_LANE_IDS)[number]) => WAVE152_CONTRACT_PROOFS[lane] ?? []
/** A code path that would mint a Contact / Lead from a scan (the QR scan door must never carry one). */
const CONTACT_WRITE_152 = /from\(['"](contacts|leads)['"]\)[\s\S]{0,120}\.(insert|upsert)\(|captureContact\(|captureConsentedContact\(/
/** A brokerage-payer claim in tenant copy (lane 152A's finder, the same shape). */
const PAYER_CLAIM_152 = /\b(?:brokerage (?:pays|will pay|is paying)|(?:billed|charged|invoiced) to (?:your |the |my )?brokerage|bills? (?:your|the|my) brokerage|paid by (?:your|the|my) brokerage)\b/i
/** A placeholder left on a user-visible door. */
const PLACEHOLDER_152 = /not implemented|coming soon/i
// The ABSENCE finders the wave-152 rules use — named once, so G51's positive controls exercise the very regex each rule reads.
const SECOND_FORBIDDEN_LIST_152 = /TENANT_FACING_FORBIDDEN/
const DIRECT_CREDIT_READ_152 = /from\("marketing_attribution_credits"\)/
const INVENTED_REVENUE_152 = /DEFAULT_AVG_COMMISSION|\*\s*0\.3\b/
const RAW_QR_WRITER_152 = /\bmintTrackedQr\(/
const DUP_EXPENSE_WRITER_152 = /export async function createExpenseRecord\b/
const INFORMATIONAL_ASK_152 = /informational:\s*true/
const CDA_BLOCKS_CLOSE_152 = /blocksClosing:\s*true/
const exports152 = (p: string, names: string[]) => { const s = src151(p); return names.every((n) => new RegExp(`export (?:async )?function ${n}\\b`).test(s)) }
interface Wave152Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE152_LANE_IDS)[number]>; /** the migration numbers the requirement landed as — each must read `applied` through claimOf ([] = none) */ migrations: number[]; /** THE RULE, read from the tree on every run */ rule: () => Rule151 }
const WAVE152_GATES: Wave152Gate[] = [
  { gate: "tenant-facing copy + payer truth (no migration)", rulings: "owner 1 — connection states and every tenant-facing error are helpful and safe; a non-brokerage tenant never reads 'brokerage pays'", lanes: ["152A"], hookLanes: ["152A"], canaries: [], migrations: [],
    proofs: ["test:immediate-operations", "test:tenant-provider-connections", ...contract152("152A")],
    rule: () => { const e = src151("lib/errors/index.ts"), tt = src151("lib/support/ticket-triage.ts"); return rule151([
      ["ONE presenter + ONE rule list + ONE payer resolver in lib/errors", exports152("lib/errors/index.ts", ["presentTenantMessage", "presentTenantError", "presentTenantConnection", "tenantCopyVerdict", "resolveTenantPayer"])],
      ["the payer is read from the tenant's OWN plan tier (never user_type)", /plan_tier/.test(fnSlice151(e, "export async function resolveTenantPayer")) && !/user_type/.test(fnSlice151(e, "export async function resolveTenantPayer"))],
      ["the triage gate delegates to the one list (no second forbidden list)", /return tenantCopyVerdict\(text/.test(tt) && !SECOND_FORBIDDEN_LIST_152.test(tt)],
      ["the action boundary judges every relayed refusal through the one list (handleError → relayedErrorText → tenantCopyVerdict relayed)", /relayedErrorText\(/.test(fnSlice151(e, "export function handleError")) && /tenantCopyVerdict\(raw, \{ mode: "relayed" \}\)/.test(fnSlice151(e, "function relayedErrorText"))],
      ["no brokerage-payer claim on the usage, phone and lead-source surfaces (stripped)", !["app/dashboard/settings/usage/page.tsx", "app/dashboard/admin/phone-settings/phone-settings-client.tsx", "app/dashboard/settings/integrations/lead-sources/acquisition-providers-panel.tsx"].some((p) => PAYER_CLAIM_152.test(src151(p).replace(/&apos;/g, "'")))]]) } },
  { gate: "ROI ledger reader on outcome evidence (m943)", rulings: "owner 2 — the ROI reader reads real outcome evidence; no manufactured closed-sale attribution; never unknown spend as $0 or a division by zero", lanes: ["152B", "152K"], hookLanes: ["152B"], canaries: [], migrations: [943],
    proofs: ["test:resource-allocation", "test:command-center-surface", ...contract152("152B")],
    rule: () => { const roi = src151("lib/intelligence/roi-ledger.ts"), f = fnSlice151(roi, "export function realizedReturnOnMarketingSpend"); return rule151([
      ["THE formula is N/A for unknown / partial / $0 spend and an unfinalized commission", /spendStatus === "unknown"/.test(f) && /spendStatus === "partial"/.test(f) && /spendCents <= 0/.test(f) && /contributionCents == null/.test(f)],
      ["ONE realized-credit read: one model, closed deals only, fail closed on a refused deal read", /\.eq\("attribution_model", ROI_SOURCED_MODEL\)/.test(fnSlice151(roi, "export async function loadRealizedAttributionCredits")) && /inPipelineColumn\(t\.status, "closed"\)/.test(fnSlice151(roi, "export async function loadRealizedAttributionCredits"))],
      ["the four kernel attribution readers read only through it", ["lib/kernel/resource-allocation.ts", "lib/kernel/board-packet.ts", "lib/kernel/intelligence-report.ts", "lib/kernel/reporting-autonomy.ts"].every((p) => /loadRealizedAttributionCredits\(/.test(src151(p)) && !DIRECT_CREDIT_READ_152.test(src151(p)))],
      ["the campaign_roi writer invents no revenue (no average-commission constant, no ×0.3 lead estimate)", !INVENTED_REVENUE_152.test(src151("lib/campaigns/roi-calculator.ts"))],
      ["m943 gives the channel writer its ON CONFLICT key", /channel_performance_brokerage_channel_window_key/.test(sql151(943)) && /\(brokerage_id, channel_type, window_start, window_end\)/.test(sql151(943))]]) } },
  { gate: "QR registry + an optional QR region on every mail format (m945/m946)", rulings: "owner 3 — every code unique with a destination URL, created, managed and tracked; all mail including letters may carry a QR region", lanes: ["152C", "152J"], hookLanes: ["152C"], canaries: [], migrations: [945, 946],
    proofs: ["test:qr-registry", "test:marketing-qr", "test:direct-mail-rendering"],
    rule: () => { const gov = src151("lib/marketing/qr-governance.ts"), mint = fnSlice151(gov, "export async function mintGovernedQr"), tq = src151("lib/marketing/tracked-qr.ts"); return rule151([
      ["m945 + m946 columns live", columnsLive151(945).ok && columnsLive151(946).ok],
      ["the three QR vocabularies == the live CHECKs (retired reason, traffic class, device class)", sameSet151(constList151("lib/marketing/qr-contract.ts", "QR_RETIRED_REASONS"), liveVocab151("qr_codes", "retired_reason")) && sameSet151(constList151("lib/marketing/qr-contract.ts", "QR_TRAFFIC_CLASSES"), liveVocab151("qr_scan_events", "traffic_class")) && sameSet151(constList151("lib/marketing/qr-contract.ts", "QR_DEVICE_CLASSES"), liveVocab151("qr_scan_events", "device_class"))],
      ["the governed mint judges the destination and ledgers the mint", mint.length > 0 && /validateQrDestination\(/.test(mint) && /withActionLedger/.test(mint)],
      ["the token is drawn from a CSPRNG (never the label)", /randomBytes\(/.test(fnSlice151(tq, "function mintQrToken"))],
      ["the letter renderer prints only through the region decision; the studio doors mint through the governed door", /decideMailQrRegion\(/.test(src151("lib/direct-mail/render-letter.ts")) && /mintGovernedQr\(/.test(src151("app/actions/marketing-studio.ts")) && !RAW_QR_WRITER_152.test(src151("app/actions/marketing-studio.ts"))],
      ["a scan creates no Contact (the scan door never writes contacts / leads nor calls a capture path)", src151("app/api/qr/scan/route.ts").length > 0 && !CONTACT_WRITE_152.test(src151("app/api/qr/scan/route.ts"))]]) } },
  { gate: "document and receipt extraction → draft financial fields (no migration)", rulings: "owner 9 — readers read and understand documents, input evidence-backed values into draft fields and summarize; receipts fill the agent / team / brokerage books after authorized review", lanes: ["152D"], hookLanes: ["152D"], canaries: [], migrations: [],
    proofs: ["test:doc-kernel", "test:ai-spend-booked", ...contract152("152D")],
    rule: () => { const ri = src151("lib/documents/receipt-intake.ts"); return rule151([
      ["the vision door sends the document as an image part (not invented text)", /image_url/.test(src151("lib/documents/ocr-pdf.ts"))],
      ["posting runs only on approval, under the action ledger (finance.expense.post_from_document)", /finance\.expense\.post_from_document/.test(fnSlice151(ri, "export async function approveReceipt")) && /withActionLedger/.test(fnSlice151(ri, "export async function approveReceipt"))],
      ["auto-post only under an approved grant (fail closed)", /autopostGrantFor\(/.test(ri + src151("lib/documents/receipt-rules.ts"))],
      ["ONE expense writer: logScopedExpense lives; the duplicate kernel writer is gone", /export async function logScopedExpense/.test(src151("app/actions/financials.ts")) && !DUP_EXPENSE_WRITER_152.test(src151("lib/kernel/financial.ts"))],
      ["AI never fills a CDA", /aiFills:\s*false/.test(src151("lib/transactions/cda-closing-policy.ts"))]]) } },
  { gate: "compliance compares governing terms + holds + governed overrides (no migration)", rulings: "owner 8 — compliance compares terms besides reading documents; a departure is a corrective request and a hold, never informational", lanes: ["152E"], hookLanes: ["152E"], canaries: [], migrations: [],
    proofs: ["test:closing-compliance", "test:transaction-addenda", "test:closing-terms"],
    rule: () => { const cc = src151("lib/transactions/closing-compliance.ts"); return rule151([
      ["THE term ledger (governing instrument, signatures, evidence, prior value) — one reader", exports152("lib/offers/governing-terms.ts", ["contractTermLedger"]) && exports152("lib/offers/governing-terms-rule.ts", ["buildTermLedger"])],
      ["executed terms compared to the settlement AND the deal record, classified (superseded / requires human interpretation)", exports152("lib/transactions/closing-compliance-core.ts", ["compareDealRecordTerms"]) && ["superseded", "requires_human_interpretation"].every((c) => constList151("lib/transactions/closing-compliance-core.ts", "TERM_COMPARISON_CLASSES").includes(c))],
      ["every departure opens ONE ledgered corrective request (the runner's default requester) and the evidence hold is computed in the run", /\(deps\.correct \?\? requestCorrections\)\(/.test(cc) && /compliance\.correction_request\.open/.test(cc) && /await evidenceHoldSpecs\(/.test(cc)],
      ["a computed check is never passed by a person; a waiver needs the override authority (both doors read the one rule)", exports152("lib/transactions/closing-compliance-core.ts", ["decideComplianceCheckChange"]) && /decideComplianceCheckChange\(/.test(src151("app/actions/transaction-compliance.ts"))]]) } },
  { gate: "proposed-addendum signature door (m953)", rulings: "owner 10 — the requested-signatures door on a proposed addendum is built: governed signer routing, send, status, retrieve, verify; never 'not implemented'", lanes: ["152F"], hookLanes: ["152F"], canaries: [], migrations: [953],
    proofs: ["test:esign-execution-loop", "test:outside-offer-loop", ...contract152("152F")],
    rule: () => { const core = src151("lib/esign/addendum-signature-request.ts"), ui = src151("app/dashboard/offers/outside-offer-threads.tsx"); return rule151([
      ["m953 columns live; SIGNATURE_REQUEST_STATUSES == the live CHECK", columnsLive151(953).ok && sameSet151(constList151("lib/esign/addendum-signature-rules.ts", "SIGNATURE_REQUEST_STATUSES"), liveVocab151("signature_requests", "request_status"))],
      ["the door is a session-gated \"use server\" module", /^\s*["']use server["']/.test(rawText151("app/actions/buyer-offer/request-addendum-signatures.ts"))],
      ["the send is ledgered and the executed version goes only through THE ONE recorder", /contract\.addendum_signatures\.request/.test(core) && /recordContractTermsVersion/.test(core)],
      ["no placeholder is left on the addendum UI (stripped)", ui.length > 0 && !PLACEHOLDER_152.test(ui)]]) } },
  { gate: "contract-to-settlement reconciliation + the blocking no-CDA close (no migration)", rulings: "owner 7 — any change at closing → the final Closing Disclosure must be correct; without a CDA compliance and the CD are still accurate — not informational", lanes: ["152G"], hookLanes: ["152G"], canaries: [], migrations: [],
    proofs: ["test:closing-compliance", "test:cda-closing-flow", ...contract152("152G")],
    rule: () => { const sp = src151("lib/transactions/stage-progression.ts"), pol = src151("lib/transactions/cda-closing-policy.ts"); return rule151([
      ["the gated close runs the settlement gate and asks the closing question — never informationally", /closingSettlementGate\(/.test(sp) && /ensureClosingAttestationAsked\(/.test(sp) && !INFORMATIONAL_ASK_152.test(sp)],
      ["an unanswered informational ask is upgraded to BLOCKING by the one writer", /is_blocking: true/.test(fnSlice151(src151("lib/commission/closing-verification.ts"), "export async function ensureClosingAttestationAsked"))],
      ["the reconciliation runs at the tail of THE ONE closing check", /reconcileClosingSettlement|deps\.reconcile/.test(src151("lib/transactions/closing-compliance.ts"))],
      ["TRID: a new wait only for APR / loan product / prepayment penalty; the CDA never blocks a close by itself", /function tridRevisionAssessment/.test(pol) && ["apr_inaccurate", "loan_product_changed", "prepayment_penalty_added"].every((t) => pol.includes(t)) && !CDA_BLOCKS_CLOSE_152.test(pol)]]) } },
  { gate: "CDA policy change through the existing setting (no migration)", rulings: "owner 6 — a brokerage that moves from no CDA to CDA turns the existing setting on; effective dates and in-progress deals handled; no retroactive CDA", lanes: ["152H"], hookLanes: ["152H"], canaries: [], migrations: [],
    proofs: ["test:cda-effective-terms", "test:tenant-policy-versions", "test:cda-closing-flow"],
    rule: () => { const setter = fnSlice151(src151("app/actions/brokerage-cda-setup.ts"), "export async function setBrokerageCdaSettingAction"); return rule151([
      ["THE ONE effective-policy reader is read at every milestone (close gate, finalizer, orchestration, reaper)", exports152("lib/transactions/cda-closing-policy.ts", ["loadEffectiveCdaModes"]) && ["lib/transactions/stage-progression.ts", "lib/commission/reconcile-tracking.ts", "lib/transactions/closing-orchestration.ts", "lib/transactions/cda-delivery-reaper.ts"].every((p) => /loadEffectiveCdaModes\(/.test(src151(p)))],
      ["the setter gates the finance admin first, ledgers the change and versions the policy (rolls back when the version cannot be recorded)", before151(setter, "requireCdaPolicyAdmin(", ".update(") && /finance\.cda_policy\.set/.test(setter) && /appendTenantPolicyVersion\(/.test(setter) && /rolledBack:/.test(setter)],
      ["a completed deal is never switched to a CDA afterward", /deal_completed/.test(fnSlice151(src151("lib/transactions/cda-closing-policy.ts"), "export function decideDealCdaSwitch"))],
      ["cda_policy is a registered tenant policy (its history is the effective-date record)", /cda_policy:/.test(src151("lib/kernel/tenant-policy.ts"))]]) } },
  { gate: "managers, arbiter and orchestrators own every consequential action (no migration)", rulings: "owner 4 + the arbiter model — intercept → typed instruction → allow / deny / rewrite / hold → execute → audit, on the EXISTING planes", lanes: ["152I"], hookLanes: ["152I"], canaries: [], migrations: [],
    proofs: ["test:arbiter-timing", "test:manager-ownership", ...contract152("152I")],
    rule: () => { const route = src151("app/api/agent-assistant/tool-call/route.ts"); return rule151([
      ["a denied tool call is audited and a spoken confirm is honoured only against a persisted hold", /function denyToolCall/.test(route) && /function governSpokenConfirm/.test(route)],
      ["a released FINANCIAL tool execution is ledgered through the one wrapper", exports152("lib/kernel/action-ledger.ts", ["ledgerToolCall"]) && /ledgerToolCall\(/.test(route)],
      ["a parked tenant push has a replay runner", /async function replayParkedTenantPush/.test(src151("lib/kernel/ingress-reconciliation.ts"))],
      ["the review ask and the lead-touch release pass THE arbiter", /review_ask:/.test(src151("lib/ai-isa/followup-arbiter.ts")) && /lead_touch_release:/.test(src151("lib/ai-isa/followup-arbiter.ts"))],
      ["the ownership matrix is GENERATED (the doc and its generator exist)", existsSync(join(ROOT, "docs/architecture/MANAGER-OWNERSHIP-MATRIX.md")) && /--write-doc/.test(src151("scripts/manager-ownership-matrix-guard.ts"))]]) } },
  { gate: "customer revenue journeys (no migration)", rulings: "owner 5 — close the open loops: QR across assets, IDX by the documented id read, source cursors, tenant-safe portal feedback, measured creative plays", lanes: ["152J"], hookLanes: ["152J"], canaries: [], migrations: [],
    proofs: ["test:saved-home-alerts", "test:scrapers", "test:qr-registry"],
    rule: () => rule151([
      ["IDX saved homes verified from the documented account sets", /readAccountListingsById\(/.test(src151("lib/idxbroker-client.ts")) && /readIdxAccountListings|readAccountListingsById/.test(src151("lib/property-alerts/saved-home-watch.ts"))],
      ["the Apify run cursor rides the scrape-job ledger (never a new paid run while one is open)", /apify_run_cursor/.test(src151("lib/external/apify-actors.ts"))],
      ["the inventory-friction play runs on the alert tick", exports152("lib/property-alerts/inventory-friction.ts", ["detectInventoryFriction"]) && /detectInventoryFriction\(/.test(src151("app/api/property-alerts/run/route.ts"))],
      ["a Contact's failed portal upload is told through THE presenter", /reportContactUploadFailure\(/.test(src151("app/actions/documents.ts")) && /presentTenant(Message|Error)\(/.test(src151("lib/portal/upload-feedback.ts"))]]) },
  { gate: "convergence, schema discipline and owner decisions (no migration)", rulings: "owner 5 — the 96 rows re-derived; hidden refused writes fixed; L6.2 recorded as the owner's ruling; liveness + request-error hook; LICENSE plan", lanes: ["152K"], hookLanes: ["152K"], canaries: [], migrations: [],
    proofs: ["test:check-vocabulary", "test:acquisition-door", "test:proxy-sessionless-doors", "test:open-loop-ledger"],
    rule: () => rule151([
      ["the write-literal census reads ternary / fallback / assigned literals", /export function resultLiterals/.test(src151("scripts/check-vocabulary-guard.ts")) && /export function assignedLiterals/.test(src151("scripts/check-vocabulary-guard.ts"))],
      ["the liveness route exists and is public by name", existsSync(join(ROOT, "app/api/health/route.ts")) && classifyProxyPath("/api/health") === "public"],
      ["OWNER-SQL records the wave-152 section (rulings, open decisions, read-backs)", /^## N\. Wave 152/m.test(rawText151("docs/operations/OWNER-SQL.md"))],
      ["the legacy spelling has a migration plan (no rename)", /rights\.licence/.test(rawText151("docs/operations/SPELLING-MIGRATION-PLAN.md"))]]) },
  { gate: "chains/registry (wave 152)", rulings: "brief 152L — every wave-152 proof key registered, chained and owned; this block", lanes: ["152L"], hookLanes: ["152L"], canaries: [], migrations: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:production-readiness"],
    rule: () => rule151([["every wave-152 contract key has an accountable manager", WAVE152_LANE_IDS.flatMap((l) => contract152(l)).every((k) => !!proofOwner.get(k))]]) },
  { gate: "canaries (wave 152)", rulings: "the directive's 16 end-to-end scenarios + 8 regulatory / financial safety tests, each on memSupabase through the real survivors with an adverse case, a positive control and a blind spot; wave-150 canaries and wave-151 groups reused by import", lanes: ["152L"], hookLanes: ["152L"], canaries: [], migrations: [],
    proofs: [...contract152("152L")],
    rule: () => { const c = src151("scripts/wave152-canaries.ts"); const n = (c.match(/\bscenario\(\{/g) ?? []).length; const ids = [...c.matchAll(/\bn: "(\w+)", title:/g)].map((m) => m[1]); return rule151([
      ["the runner reuses the wave-150 canaries and the wave-151 groups by import", /from "\.\/wave150-canaries"/.test(c) && /from "\.\/wave151-canaries"/.test(c)],
      ["every directive scenario 1–16 and safety test R1–R8 is present", Array.from({ length: 16 }, (_, i) => String(i + 1)).every((x) => ids.includes(x)) && Array.from({ length: 8 }, (_, i) => `R${i + 1}`).every((x) => ids.includes(x))],
      ["every scenario carries an adverse case, a positive control and a blind spot (counted — at least one per scenario, never pinned)", n > 0 && (c.match(/adverse:/g) ?? []).length >= n && (c.match(/positiveControl:/g) ?? []).length >= n && (c.match(/blindSpot:/g) ?? []).length >= n]]) } },
  { gate: "release truth (wave 152)", rulings: "brief 152L — O1 (five buckets + listing-media) / O2 / O3 / O4 stay release-blocking from their stamps and status lines; the owner action sheet carries the exact steps and read-backs", lanes: ["152L"], hookLanes: ["152L"], canaries: [], migrations: [],
    proofs: ["test:release-blockers", "test:operations-docs", "test:open-loop-ledger"],
    rule: () => { const sheet = rawText151("docs/operations/WAVE152-OWNER-ACTION-SHEET.md"); return rule151([
      ["release-blockers derives the listing-media half of O1 from the ONE shared rule", /listingMediaPoliciesResolved\(/.test(src151("scripts/release-blockers-guard.ts")) && /export function listingMediaPoliciesResolved/.test(src151("scripts/release-rules.ts"))],
      ["the owner action sheet names O1, O2, O3 and O4 with read-backs", ["O1", "O2", "O3", "O4"].every((o) => new RegExp(`\\b${o}\\b`).test(sheet)) && /expect/i.test(sheet)]]) } },
]
const verdicts152 = WAVE152_GATES.map((g) => certify151(g, gateEnv, WAVE152_CONTRACT_PROOFS, stamp151, (x) => x.rule()))
const certified152 = verdicts152.filter((v) => v.state === "CERTIFIED"), external152 = verdicts152.filter((v) => v.state === "EXTERNAL"), notCertified152 = verdicts152.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts152) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(84)} owner ${v.owner.padEnd(22)} lanes ${(WAVE152_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(10)} proofs ${v.proofs.length} ${v.stamps.length ? `migrations ${v.stamps.join(", ")}` : "no migration"}\n                  rule: ${v.rule.why}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys152 = WAVE152_LANE_IDS.flatMap((l) => contract152(l))
const unpublished152 = WAVE152_LANE_IDS.filter((l) => WAVE152_CONTRACT_PROOFS[l] === null)
const earlierContractKeys152 = [...earlierContractKeys151, ...contractKeys151]
const migrations152 = [...new Set(WAVE152_GATES.flatMap((g) => g.migrations))].sort((a, b) => a - b)
console.log(`    census: ${WAVE152_GATES.length} wave-152 gates; ${contractKeys152.length} lane contract keys (${contractKeys152.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys152.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys152.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys152.filter((k) => proofState(k) === "absent").length} absent); ${unpublished152.length} lane(s) unpublished; migrations named ${migrations152.map((n) => `m${n} (${stamp151(n)})`).join(", ")}; ${certified152.length} CERTIFIED · ${external152.length} EXTERNAL · ${notCertified152.length} NOT CERTIFIED`)
console.log("    BLIND SPOT: a gate reads the rule from stripped source and the generated caches — it proves the code says what the requirement says, not that a live provider, a live storage policy or a deployment behaves; those are the owner obligations and external verdicts below.")
check("G48 every wave-152 gate names ≥1 proof, waits only on wave-152 lanes, names only migrations that exist in the tree, and every published wave-152 contract key is named by ≥1 wave-152 gate",
  WAVE152_GATES.every((g) => g.proofs.length > 0 && g.lanes.length > 0 && g.lanes.every((l) => (WAVE152_LANE_IDS as readonly string[]).includes(l)) && g.migrations.every((n) => !!migrationNamed(n)))
  && contractKeys152.every((k) => WAVE152_GATES.some((g) => g.proofs.includes(k))),
  [...contractKeys152.filter((k) => !WAVE152_GATES.some((g) => g.proofs.includes(k))), ...WAVE152_GATES.flatMap((g) => g.migrations.filter((n) => !migrationNamed(n)).map((n) => `m${n} not in the tree`))].join(", "))
check("G49 no wave-152 contract key is claimed twice, none re-claims a key an earlier wave published (a re-asserted guard is a SURVIVOR), and every survivor a wave-152 gate names is registered + chained TODAY",
  new Set(contractKeys152).size === contractKeys152.length && reclaimedKeys(contractKeys152, earlierContractKeys152).length === 0
  && WAVE152_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys152.includes(k)).every((k) => proofState(k) === "ok"),
  [...reclaimedKeys(contractKeys152, earlierContractKeys152).map((k) => `${k} re-claimed`), ...WAVE152_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys152.includes(k) && proofState(k) !== "ok").map((k) => `${k} ${proofState(k)}`)].join(", "))
check("G50 every published wave-152 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner)",
  unwiredContractKeys(contractKeys152, proofState).length === 0 && unownedContractKeys(contractKeys152, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys152, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys152, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G51 POSITIVE CONTROL — the wave-152 finders still see what they were written for: a payer claim, a placeholder in a user-visible string, a Contact write from a scan; an UNSTAMPED wave-152 migration and a failing wave-152 rule each read NOT CERTIFIED through the same certify151",
  (() => {
    const env152: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const base: Wave152Gate = { gate: "x", rulings: "", lanes: ["152C"], proofs: ["test:spec"], canaries: [], migrations: [945], rule: () => rule151([["holds", true]]) }
    const unstamped = certify151(base, env152, { "152C": ["test:spec"] }, () => "not_applied", (g) => g.rule())
    const badRule = certify151(base, env152, { "152C": ["test:spec"] }, () => "applied", () => rule151([["the rule", false]]))
    const ok = certify151(base, env152, { "152C": ["test:spec"] }, () => "applied", (g) => g.rule())
    return PAYER_CLAIM_152.test("AI usage is billed to your brokerage") && !PAYER_CLAIM_152.test("BatchData bills your BatchData account directly")
      && PLACEHOLDER_152.test(stripComments(`<p>{"Request signatures — not implemented"}</p>`)) && !PLACEHOLDER_152.test(stripComments(`// was: not implemented (wave 151)\nconst x = 1`))
      && CONTACT_WRITE_152.test("svc.from('contacts').insert({})") && CONTACT_WRITE_152.test("await captureContact({ brokerageId })") && !CONTACT_WRITE_152.test("svc.from('qr_scan_events').insert({})")
      && unstamped.state === "NOT CERTIFIED" && unstamped.reasons.some((r) => /m945 stamped not_applied/.test(r)) && badRule.state === "NOT CERTIFIED" && ok.state === "CERTIFIED"
      // the ABSENCE finders each still see the pre-fix shape they were written for (a clean tree and a blind regex both read 0)
      && SECOND_FORBIDDEN_LIST_152.test("const TENANT_FACING_FORBIDDEN = [/token/]") && DIRECT_CREDIT_READ_152.test(`svc.from("marketing_attribution_credits").select("credit_dollars")`)
      && INVENTED_REVENUE_152.test("total_revenue: conversions * DEFAULT_AVG_COMMISSION") && INVENTED_REVENUE_152.test("qualified_leads: leads * 0.3") && !INVENTED_REVENUE_152.test("const share = 0.35")
      && RAW_QR_WRITER_152.test("await mintTrackedQr({ brokerageId, label })") && !RAW_QR_WRITER_152.test("await mintGovernedQr(input, actor)")
      && DUP_EXPENSE_WRITER_152.test("export async function createExpenseRecord(input) {}") && INFORMATIONAL_ASK_152.test("ensureClosingAttestationAsked(svc, { informational: true })")
      && CDA_BLOCKS_CLOSE_152.test("return { mode: \"cda\", blocksClosing: true }") && !CDA_BLOCKS_CLOSE_152.test("blocksClosing: false")
  })())
const gateDoc152 = matrix.split(/^## /m).find((s) => /^Wave 152 release gate/i.test(s)) ?? ""
const gateRows152 = parseGateRows(gateDoc152)
console.log(`    reading: READINESS-MATRIX.md "Wave 152 release gate" section ${gateDoc152 ? `present — ${gateRows152.length} gate row(s)` : "absent"}`)
check("G52 the matrix carries a wave-152 release-gate section with a row per wave-152 gate and no row for a gate this block does not know",
  gateDoc152.length > 0 && WAVE152_GATES.every((g) => gateRows152.includes(g.gate.toLowerCase())) && gateRows152.every((r) => WAVE152_GATES.some((g) => g.gate.toLowerCase() === r)),
  [...WAVE152_GATES.filter((g) => !gateRows152.includes(g.gate.toLowerCase())).map((g) => `missing: ${g.gate}`), ...gateRows152.filter((r) => !WAVE152_GATES.some((g) => g.gate.toLowerCase() === r)).map((r) => `unknown row: ${r}`)].join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 153 (lane 153L) — G⁹ · THE WAVE-153 GATES. One gate per OWNER RULING THAT CHANGED CODE: the twenty rulings of 2026-11-14
// ($S/WAVE153_OWNER_NOTES.md — 18 is this certification, 19 the report, 20 a model choice, so 1–17 changed code) and B1–B14 of
// 2026-11-16 ($S/WAVE153_OWNER_NOTES_B.md — B14 landed as the bundled font). Certified by the SAME three readings as the wave-151 /
// wave-152 blocks (certify151, unchanged): (1) the lane contract keys + the chained survivors; (2) the migration(s) the ruling landed
// as carry the APPLIED stamp (claimOf); (3) THE RULE, read from STRIPPED source, the migrations' stripped SQL and the GENERATED caches
// (schema snapshot, CHECK vocabularies) — never a waypoint (no pinned count, no line number, no stamp text). A ruling that needed no
// migration certifies on (1) + (3). Lanes 153R (marketing-census partial gaps) and 153T (Datafiniti wiring + small closures) were in
// flight when this block was written: they are NOT in WAVE153_LANE_IDS — the integrator adds their contract keys here when they land
// (G54 then requires each key to be named by a gate). CERTIFIED is an engineering reading: every provider stays SIMULATED / LICENSE-HELD,
// and the owner obligations below (O1 storage + listing-media, O2 seeds, O3 hosting) are never discharged by it.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[G⁹ · wave 153 gates — the owner's 2026-11-14 rulings 1–17 and 2026-11-16 rulings B1–B14 that changed code → applied migration + the rule in the tree + the lane contracts]")
const WAVE153_LANE_IDS = ["153A", "153B", "153C", "153D", "153E", "153F", "153G", "153H", "153I", "153J", "153K", "153M", "153N", "153O", "153P", "153Q", "153S", "153L"] as const
/** NEW proof keys per wave-153 lane ([] = the lane EXTENDED existing guards and registered no new key; null would mean unpublished). Read from each lane patch's package.json hunk. */
const WAVE153_CONTRACT_PROOFS: Readonly<Record<(typeof WAVE153_LANE_IDS)[number], readonly string[] | null>> = Object.freeze({
  "153A": ["test:expense-office-rollup"], "153B": ["test:commission-term-change"], "153C": ["test:deal-work-ownership"], "153D": ["test:closing-readiness"],
  "153E": [], "153F": [], "153G": [], "153H": ["test:os-arbitration-canaries"], "153I": ["test:campaign-bundle-follow-on", "test:marketing-capability-census"],
  "153J": ["test:remotion-deploy-trace", "test:render-queue-recovery"], "153K": [], "153M": ["test:datafiniti-connector"], "153N": ["test:online-hunting"],
  "153O": [], "153P": ["test:marketing-loops"], "153Q": ["test:deal-automation"], "153S": ["test:send-recovery"], "153L": ["test:wave153-canaries"],
})
const contract153 = (lane: (typeof WAVE153_LANE_IDS)[number]) => WAVE153_CONTRACT_PROOFS[lane] ?? []
// The ABSENCE finders the wave-153 rules use — named once, so G56's positive controls exercise the very regex each rule reads.
const INVENTED_TAX_RATE_153 = /DEFAULT_EFFECTIVE_INCOME_RATE|\?\?\s*0\.12\b|\?\?\s*25\b/
const EXPLICIT_AUTONOMOUS_RULE_153 = /posture\s*!==\s*["']autonomous["']/
const NEEDLE_PLAYBOOKS_153 = /\bNEEDLE_PLAYBOOKS\b/
const DIRECT_NEXTDOOR_SCRAPE_153 = /\.scrapeNextdoor\(/
const IMPOSSIBLE_LISTING_DEAL_153 = /deal_type\s*===\s*["']listing["']/
const TITLE_AGENT_SEAT_153 = /(?:user_type|userType)\s*===\s*["']title_agent["']/
const FONT_CDN_IMPORT_153 = /from\s+["']@remotion\/google-fonts[^"']*["']|import\(\s*["']@remotion\/google-fonts/
const TYPED_CD_DATE_153 = /closing_disclosure_delivered_date/
const AGREEMENTS_LITERAL_153 = /const SCRAPE_TARGET_AGREEMENTS[^=]*=\s*Object\.freeze\(\{([\s\S]*?)\}\)/
const tableLive153 = (t: string): boolean => liveCols151(t).length > 0 && (LIVE_TABLES as readonly string[]).includes(t)
const callersOf153 = (name: string, roots: string[] = ["app", "lib"]): string[] => {
  const out: string[] = []
  for (const r of roots) for (const f of walkTs(join(ROOT, r))) { const s = stripComments(readFileSync(f, "utf8")); if (new RegExp(`\\b${name}\\(`).test(s) && !new RegExp(`export (?:async )?function ${name}\\b`).test(s)) out.push(f) }
  return out
}
interface Wave153Gate extends GateSpec { gate: string; rulings: string; lanes: Array<(typeof WAVE153_LANE_IDS)[number]>; /** the migration numbers the ruling landed as — each must read `applied` through claimOf ([] = none) */ migrations: number[]; /** THE RULE, read from the tree on every run */ rule: () => Rule151 }
const WAVE153_GATES: Wave153Gate[] = [
  { gate: "QR for every authorized seat (no migration)", rulings: "owner 1 — solo-agent tenants and agent / seat holders create and manage their own QR codes, not brokerage / team only", lanes: ["153E"], hookLanes: ["153E"], canaries: [], migrations: [],
    proofs: ["test:qr-registry", "test:marketing-qr"],
    rule: () => { const g = src151("lib/marketing/qr-governance.ts"), auth = fnSlice151(g, "export async function resolveQrAuthority"); return rule151([
      ["ONE authority for every QR door (resolveQrAuthority) built from the seat, the plan and the C34 hierarchy", auth.length > 0 && /resolveViewerHierarchy\(/.test(auth)],
      ["a solo-plan subscriber owns the whole account whatever its user_type", /tier === "solo_agent"/.test(auth)],
      ["a suspended / removed seat and a deactivated agent seat are refused", /status === "suspended"/.test(auth) && /is_active !== false/.test(auth)],
      ["filing scope is decided by the authority, not by user_type (OFFICE_FILERS retired)", /async function decideFilingScope/.test(g) && !/\bOFFICE_FILERS\b/.test(g)]]) } },
  { gate: "estimated quarterly taxes on the user's own rates (m901)", rulings: "owner 2 — estimated quarterly taxes work; when the platform cannot determine the rates, the USER enters them", lanes: ["153A"], hookLanes: ["153A"], canaries: [], migrations: [901],
    proofs: ["test:tax-planning", "test:quarterly-tax-concierge"],
    rule: () => { const tp = src151("lib/finance/tax-planning.ts"); return rule151([
      ["THE plan builder quotes no reserve without the person's rates (needs_input)", /export function buildTaxPlan/.test(tp) && /"needs_input"/.test(tp)],
      ["no invented rate in the engine, the actions or the concierge", ![tp, src151("app/actions/tax-planning.ts"), src151("lib/finance/quarterly-tax-concierge.ts")].some((s) => INVENTED_TAX_RATE_153.test(s))],
      ["m901 drops the database default rate", /DROP DEFAULT/i.test(sql151(901))]]) } },
  { gate: "multi-location office expenses roll up to the main tenant (m900)", rulings: "owner 3 — each location takes care of its own expenses; all roll up to the main tenant", lanes: ["153A", "153K"], hookLanes: ["153A"], canaries: [], migrations: [900],
    proofs: ["test:expense-office-rollup", "test:receipt-intelligence", ...contract153("153A")].filter((v, i, a) => a.indexOf(v) === i),
    rule: () => { const w = fnSlice151(src151("app/actions/financials.ts"), "export async function logScopedExpense"); return rule151([
      ["m900 live: business_expenses.location_id + the allocations table in the generated caches", liveCols151("business_expenses").includes("location_id") && tableLive153("business_expense_allocations")],
      ["THE ONE writer asks the books authority before its insert", before151(w, "authorizeBooksWrite(", ".insert(")],
      ["the rollup and the office write rules live in one module", exports152("lib/finance/expense-rollup.ts", ["loadExpenseRollup", "authorizeBooksWrite", "resolveBooksAuthority"]) && /"cross_location_write"/.test(src151("lib/finance/expense-rollup.ts")) && /"forbidden_central_books"/.test(src151("lib/finance/expense-rollup.ts"))]]) } },
  { gate: "commission terms change pre-close only, by an attached seat or an admin (m902)", rulings: "owner 4 — anyone attached to the offer / listing / transaction who holds a seat, or an admin, can change commission terms — never after close", lanes: ["153B", "153K"], hookLanes: ["153B"], canaries: [], migrations: [902],
    proofs: [...contract153("153B"), "test:closing-readiness"],
    rule: () => { const c = src151("lib/commission/commission-term-change.ts"), req = fnSlice151(c, "export async function requestCommissionTermChange"); return rule151([
      ["the freeze covers closed / funded / fell through / finalized / paid / posted", /function transactionFreeze/.test(c) && /inPipelineColumn\(t\.status, "closed"\)/.test(c) && /commission_finalized_at/.test(c) && /payoutDecided/.test(c)],
      ["authority is attachment (deal agent / team lead / TC) or the finance roster — seat membership alone never", /function termChangeAuthority/.test(c) && /not_attached/.test(c)],
      ["the request judges the freeze before any write", before151(req, "facts.frozen", "ledger(")],
      ["the ungated rate write in updateTransaction is closed", !/commission_percentage:\s*\w*\.?commissionPercentage/.test(src151("app/actions/transactions.ts"))],
      ["a rate_override never nets as a gross adjustment (stage 03 skips it)", /rate_override/.test(src151("lib/commission/waterfall/03-apply-gross-adjustments.ts"))]]) } },
  { gate: "commission amounts shown to the agent and the team lead (no migration)", rulings: "owner 5 — commission amounts are SHOWN to the agent (their own) and the team lead (their teams'); supersedes wave 152's ROI reader rule", lanes: ["153B"], hookLanes: ["153B"], canaries: [], migrations: [],
    proofs: ["test:roi-outcome-ledger", "test:commission-term-change"],
    rule: () => { const r = src151("lib/intelligence/roi-ledger.ts"); return rule151([
      ["the ROI reader's money is a tier: full · team · own", /function moneyOf/.test(r) && /async function resolveRoiViewer/.test(r) && ["\"full\"", "\"team\"", "\"own\""].every((t) => r.includes(t))],
      ["CLAUDE.md §5 states the owner change (agent + team lead see commission amounts)", /Commission amounts ARE shown to the agent/.test(rawText151("CLAUDE.md"))]]) } },
  { gate: "TRID determined from the lender + the off-platform coaching moment (m905)", rulings: "owner 6 — the lender sends the final CD and marks when TRID starts; off platform, the agent finds out from the lender and marks it — a coaching moment", lanes: ["153C", "153D"], hookLanes: ["153C"], canaries: [], migrations: [905],
    proofs: ["test:trid-clock", ...contract153("153C")],
    rule: () => { const clock = src151("lib/compliance/trid-disclosure-clock.ts"); return rule151([
      ["m905 live: the receipt ledger table in the generated caches", tableLive153("trid_disclosure_receipts")],
      ["ONE receipt writer; the lender's door is gated on the vendor-category lender", exports152("lib/compliance/trid-disclosure-clock-evidence.ts", ["recordTridReceiptEvidence"]) && /requireLenderVendorActor\(/.test(src151("app/actions/trid-disclosure-receipt.ts"))],
      ["receipt + three PRECISE business days (holidays excluded); an agent's report waits for the lender; the coaching text exists", /function isPreciseBusinessDay/.test(clock) && /"pending_lender_confirmation"/.test(clock) && /TRID_LENDER_COACHING/.test(clock)],
      ["the typed CD-delivered date is no longer a milestone and its door refuses it (the ledger is the survivor)", constList151("app/actions/compliance-monitoring.ts", "TRID_MILESTONES").length > 0 && !constList151("app/actions/compliance-monitoring.ts", "TRID_MILESTONES").some((m) => TYPED_CD_DATE_153.test(m)) && /=== "closing_disclosure_delivered_date"\)\s*\{\s*throw/.test(fnSlice151(src151("app/actions/compliance-monitoring.ts"), "export async function updateTRIDMilestone"))]]) } },
  { gate: "lender-required insurance around the appraisal deadline (m907)", rulings: "owner 7 — an insurance policy required by the lender is added around the appraisal deadline", lanes: ["153C"], hookLanes: ["153C"], canaries: [], migrations: [907],
    proofs: ["test:hazard-insurance-step", "test:lender-in-transaction"],
    rule: () => { const h = src151("lib/transactions/hazard-insurance.ts"); return rule151([
      ["m907 live: transaction_lenders.insurance_requirement in the generated caches", liveCols151("transaction_lenders").includes("insurance_requirement")],
      ["THE checkpoint reader defaults to the appraisal deadline and HOLDS a required, unaccepted binder", /export function readLenderInsuranceCheckpoint/.test(h) && /anchor: "appraisal_deadline"/.test(h) && /missingEvidence: "hold"/.test(h)],
      ["cash and seller-side deals are never held", /"not_applicable_cash"/.test(h) && /"not_our_side"/.test(h)]]) } },
  { gate: "agent leads, TC assists, compliance reviews and takes charge at closing (no migration)", rulings: "owner 8 — agent takes charge; TC sees and assists; compliance reviews / notes; at closing compliance approves, checks settlement statement + CDA, gets the broker-signed CDA", lanes: ["153C", "153D"], hookLanes: ["153D"], canaries: [], migrations: [],
    proofs: [...contract153("153D"), ...contract153("153C"), "test:closing-compliance"],
    rule: () => { const cc = src151("lib/transactions/closing-compliance.ts"); return rule151([
      ["ONE readiness list (required docs, execution, terms, commission, settlement, TRID, insurance, CDA, attestation)", exports152("lib/transactions/closing-compliance-core.ts", ["buildClosingReadiness", "decideClosingReview", "closingReviewStanding"])],
      ["the reviewer's decision is persisted and ledgered; reviewers = the admin roster minus team_lead", /export async function recordClosingReviewDecision/.test(cc) && /compliance\.closing_review\.decide/.test(cc) && /function mayReviewClosing/.test(cc)],
      ["the gated close re-computes the list and closes only on a matching approval", /closingReviewGate\(/.test(src151("lib/transactions/stage-progression.ts"))]]) } },
  { gate: "required documents checked before a CDA release and in a no-CDA close (no migration)", rulings: "owner 9 — the brokerage's required-document list is checked before releasing a CDA, and the same check applies without a CDA", lanes: ["153D", "153K"], hookLanes: ["153D"], canaries: [], migrations: [],
    proofs: ["test:closing-readiness", "test:cda-closing-flow"],
    rule: () => { const portal = src151("app/actions/cda-portal.ts"); return rule151([
      ["the CDA portal re-runs the final file check before approve, broker sign and send-to-title", (portal.match(/freshClosingFileGate\(/g) ?? []).length >= 3],
      ["each deal keeps its checklist version from creation (all creation doors pin it)", exports152("lib/transactions/closing-compliance.ts", ["pinDealChecklistAtCreation"]) && callersOf153("pinDealChecklistAtCreation").length >= 1],
      ["a replaced document neither satisfies nor blocks (ONE version vocabulary)", exports152("lib/compliance/required-documents.ts", ["isSupersededDocument", "followSupersession"])]]) } },
  { gate: "lender / title / any vendor corrects its OWN documents (no migration)", rulings: "owner 10 — lender / title / any vendor can correct their own documents", lanes: ["153D", "153Q"], hookLanes: ["153D"], canaries: [], migrations: [],
    proofs: ["test:closing-readiness", ...contract153("153Q")],
    rule: () => { const door = src151("app/actions/vendor-document-corrections.ts"); return rule151([
      ["the pure verdict refuses another issuer, a party instrument, a brokerage agreement and a superseded version", exports152("lib/documents/vendor-document-correction.ts", ["decideIssuerCorrection"]) && ["another_issuer", "party_document", "brokerage_agreement", "already_superseded"].every((c) => src151("lib/documents/vendor-document-correction.ts").includes(`"${c}"`))],
      ["the governed writer files a new version (never an overwrite)", exports152("lib/documents/vendor-document-correction.ts", ["fileIssuerCorrection"])],
      ["the issuer door takes identity from the session and presents every refusal through the tenant presenter", /resolveExternalPartnerIdentity\(/.test(door) && /presentTenant(Message|Error)\(/.test(door)]]) } },
  { gate: "the Shopping Agent searches the tenant's own listings (no migration)", rulings: "owner 11 — tenant / user listings created on the platform are searchable by the Shopping Agent", lanes: ["153E"], hookLanes: ["153E"], canaries: [], migrations: [],
    proofs: ["test:buyer-constraints", "test:saved-home-alerts"],
    rule: () => { const se = src151("lib/buyer-search/search-engine.ts"); return rule151([
      ["the core search reads the tenant's own listings table", /export async function searchPropertiesCore/.test(se) && /\.from\(['"]listings['"]\)/.test(se)],
      ["Coming Soon only under the compliance-attested MLS rule", /comingSoonStreetAddressDecision|evaluateComingSoonReadiness|loadComingSoonPolicy/.test(se)]]) } },
  { gate: "scrapers and provider connections give outside choices; Exa for content AND people (no migration)", rulings: "owner 12 — all scrapers and provider connections checked and implemented (RentCast, ZenRows / Zyte / Versium …); Exa searches content and people (raw leads)", lanes: ["153G", "153N", "153M"], hookLanes: ["153G"], canaries: [], migrations: [],
    proofs: ["test:provider-gap-matrix", "test:scrapers", "test:acquisition-door"],
    rule: () => rule151([
      ["the provider capability matrix is generated from the registries", exports152("lib/providers/provider-capability-matrix.ts", ["providerCapabilityMatrix"])],
      ["page transports ride ONE checkpointed fetch (replay-safe, spend-gated, robots + terms)", exports152("lib/providers/scrape-checkpoint.ts", ["fetchCheckpointedSnapshot", "scrapePurposeProblem"])],
      ["Exa's people door feeds THE ONE RawData producer", /ingestRawSourceBatch\(/.test(src151("lib/acquisition-plays/public-request.ts"))]]) },
  { gate: "the arbiter decides without delaying a person; speed to lead; proposed addendums reach the agent (no migration)", rulings: "owner 13 — follow-up timing differs per person; no machine-feeling delay; earlier lead touches = speed to lead; proposed addendums brought to the agent's attention", lanes: ["153F", "153O"], hookLanes: ["153F"], canaries: [], migrations: [],
    proofs: ["test:arbiter-timing", "test:inbound-communication", "test:speed-to-lead", "test:transaction-addenda"],
    rule: () => { const a = src151("lib/ai-isa/followup-arbiter.ts"); return rule151([
      ["a deterministic fast path answers a confident routine reading with no planning call", /export function interactiveTurnVerdict/.test(a) && /interactiveTurnVerdict\(/.test(src151("lib/communications/inbound-responder.ts"))],
      ["the decision is raced against a 2.5 s interactive / speed-to-lead ceiling", /interactive:\s*2_?500/.test(a) && /speed_to_lead:\s*2_?500/.test(a) && /async function decideWithinBudget/.test(a)],
      ["per-Contact timing reaches the planner door", /function contactTimingProfile/.test(a) && /loadTimingSignals/.test(a)],
      ["a proposed addendum raises ONE agent / TC task immediately", /raiseAddendumAttention/.test(src151("lib/esign/addendum-signature-request.ts"))]]) } },
  { gate: "every manager assignment mapped for the full OS + the advanced-AI audit (no migration)", rulings: "owner 14 — the manager registry mapped for the full OS; a complete audit of the advanced AI incl. campaign bundles before production", lanes: ["153H", "153I"], hookLanes: ["153H"], canaries: [], migrations: [],
    proofs: ["test:manager-ownership-matrix", "test:manager-ownership", ...contract153("153H")],
    rule: () => rule151([
      ["the policy-owner map and the per-domain loop census are generated from code", /POLICY_OWNERS/.test(src151("scripts/manager-ownership-matrix-guard.ts")) && existsSync(join(ROOT, "docs/architecture/MANAGER-DOMAIN-LOOP-CENSUS.md"))],
      ["every wave-153 table has a steward (business_expense_allocations → finance_manager)", /business_expense_allocations:\s*"finance_manager"/.test(src151("lib/kernel/manager-registry.ts"))]]) },
  { gate: "Remotion errors resolved: render routes deployable, killed renders found (m933)", rulings: "owner 15 — Remotion errors resolved", lanes: ["153J", "153Q"], hookLanes: ["153J"], canaries: [], migrations: [933],
    proofs: [...contract153("153J"), "test:video-timing-audit"],
    rule: () => { const cfg = src151("next.config.ts"); return rule151([
      ["m933 live: remotion_composition_renders.claimed_at in the generated caches", liveCols151("remotion_composition_renders").includes("claimed_at")],
      ["the render routes trace the first-party sources, the composition packages and the bundled font", /outputFileTracingIncludes[\s\S]{0,200}\/api\/internal\/remotion/.test(cfg) && /@remotion\/media/.test(cfg) && /public\/fonts\/inter/.test(cfg)],
      ["the package-shadow collision is guarded with the real resolver", /resolveModuleName/.test(src151("scripts/video-timing-audit.ts"))]]) } },
  { gate: "open loops closed; built-but-not-finished finished (no migration)", rulings: "owner 16 — close open loops and areas that would benefit from a loop; fix notes from all waves that still apply", lanes: ["153K"], hookLanes: ["153K"], canaries: [], migrations: [],
    proofs: ["test:open-loop-ledger", "test:relocation-planner"],
    rule: () => rule151([
      ["the wave-153 dispositions close earlier-wave carried rows with derived anchors", existsSync(join(ROOT, "scripts/open-loop-ledger-dispositions-153k.ts"))],
      ["the PCS person-mode door sits on the existing portal journey (the person only)", exports152("lib/relocation/pcs-portal-door.ts", ["planPcsMoveForPortalContact"])],
      ["the contract-reader metric never reads 0/0 as 100 %", /hitRate:\s*null/.test(src151("lib/transactions/contract-terms.ts"))]]) },
  { gate: "gamification, recruitment and the marketing capability audit (no migration)", rulings: "owner 17 — gamification and recruitment checked; marketing capabilities audit", lanes: ["153I", "153P"], hookLanes: ["153I"], canaries: [], migrations: [],
    proofs: ["test:gamification", ...contract153("153I")],
    rule: () => rule151([
      ["the marketing census is generated and refuses a merely-untraced hop", /untraced/.test(src151("scripts/marketing-capability-census-guard.ts")) && existsSync(join(ROOT, "docs/architecture/MARKETING-CAPABILITY-CENSUS.md"))],
      ["the gamification guard exists and is chained", existsSync(join(ROOT, "scripts/gamification-guard.ts"))]]) },
  { gate: "Datafiniti People Data connector built, not activated (m949)", rulings: "owner B1 — Datafiniti built: real adapter, registries, RawData door, proofs — no purchase, no live claim", lanes: ["153M"], hookLanes: ["153M"], canaries: [], migrations: [949],
    proofs: [...contract153("153M"), "test:provider-gap-matrix"],
    rule: () => { const cl = src151("lib/external/datafiniti-client.ts"); return rule151([
      ["THE transport: a typed query builder, a free count, bearer token only", exports152("lib/external/datafiniti-client.ts", ["buildDatafinitiPeopleQuery", "countDatafinitiPeople"]) && !/password/i.test(cl)],
      ["THE producer maps the documented schema and takes the RawData door as its ingest", exports152("lib/lead-pipeline/datafiniti-people-producer.ts", ["mapDatafinitiPerson", "runDatafinitiPeoplePull"]) && /ingest:\s*\(p:\s*IngestRawSourceBatchParams\)/.test(src151("lib/lead-pipeline/datafiniti-people-producer.ts"))],
      // Lane 153T wired it (integrated): the lead-scraping cron opens the territory door, whose production default IS the producer
      // (`deps.run ?? runDatafinitiPeoplePull` — an injected seam for the proof, so a bare `runDatafinitiPeoplePull(` call token is
      // the wrong thing to look for). Both hops are read; either one missing fails the rule.
      ["a production door opens the producer (the lead-scraping cron → the territory door → the producer as its production default)",
        callersOf153("runDatafinitiTerritoryCycle").some((f) => f.replace(/\\/g, "/").includes("app/api/cron/lead-scraping/route.ts")) &&
        /deps\.run\s*\?\?\s*runDatafinitiPeoplePull\b/.test(stripComments(readFileSync(join(ROOT, "lib/lead-pipeline/datafiniti-territory-door.ts"), "utf8")))],
      ["the rights gate refuses until the activation is active (dormant pending rights today)", /activation\.state !== "active"/.test(src151("lib/lead-pipeline/datafiniti-people-producer.ts")) && /datafiniti:\s*\{\s*state:\s*"dormant_pending_rights"/.test(src151("lib/ai-isa/property-lookup-rail.ts"))],
      ["m949 live: 'datafiniti' admitted by the platform_credentials CHECK in the generated cache", liveVocab151("platform_credentials", "platform").includes("datafiniti")]]) } },
  { gate: "Nextdoor through the Zyte / ZenRows transport, held until a written agreement (no migration)", rulings: "owner B2 — Nextdoor goes through Zyte or ZenRows; LICENSE_REQUIRED / NOT_ENABLED until an agreement is recorded", lanes: ["153N"], hookLanes: ["153N"], canaries: [], migrations: [],
    proofs: [...contract153("153N"), "test:scrapers"],
    rule: () => rule151([
      ["the Nextdoor lane rides the checkpointed transport; the direct transport call is retired", /fetchCheckpointedSnapshot\(/.test(src151("lib/lead-pipeline/nextdoor-chatter.ts")) && !DIRECT_NEXTDOOR_SCRAPE_153.test(src151("lib/lead-pipeline/nextdoor-chatter.ts") + src151("app/actions/lead-intelligence.ts"))],
      ["Nextdoor's terms are a named LICENSE_REQUIRED hold and its contact point is never used", /nextdoor\\\.com[\s\S]{0,120}publishedContactPermitted:\s*false[\s\S]{0,80}LICENSE_REQUIRED/.test(src151("lib/providers/exa/hunting.ts"))],
      ["no agreement is recorded in the tree (the hold stands)", (() => { const m = AGREEMENTS_LITERAL_153.exec(src151("lib/providers/scrape-checkpoint.ts")); return !!m && !/nextdoor\.com/.test(m[1]) })()]]) },
  { gate: "Zyte / ZenRows only for current real-estate chatter and FSBO; a data provider first (no migration)", rulings: "owner B3 — Zyte / ZenRows only search online chatter about needing real-estate services or FSBO; a data provider is the safer bet when it has the fact", lanes: ["153N"], hookLanes: ["153N"], canaries: [], migrations: [],
    proofs: [...contract153("153N"), "test:scrapers"],
    rule: () => { const sc = src151("lib/providers/scrape-checkpoint.ts"), fetchFn = fnSlice151(sc, "export async function fetchCheckpointedSnapshot"); return rule151([
      ["exactly two purposes", sameSet151(constList151("lib/providers/scrape-checkpoint.ts", "SCRAPE_PURPOSES"), ["real_estate_need_chatter", "fsbo_listing"])],
      ["the purpose is judged FIRST, before any checkpoint read or request", before151(fetchFn, "scrapePurposeProblem(", ".load(") || before151(fetchFn, "scrapePurposeProblem(", "fetcher")],
      ["provider-first verdict exists for the facts a configured provider holds", exports152("lib/lead-pipeline/source-discovery-planner.ts", ["providerFirstVerdict"])]]) } },
  { gate: "Exa finds people with real-estate needs + permits as property events (no migration)", rulings: "owner B4 — Exa finds possible people looking for real-estate needs or behavior intent (public → usable) and permits etc.; a found person becomes a Raw Lead", lanes: ["153N"], hookLanes: ["153N"], canaries: [], migrations: [],
    proofs: [...contract153("153N"), "test:acquisition-door"],
    rule: () => rule151([
      ["the stated-need vocabulary covers buying, selling, FSBO, relocating and a military move", ["buying", "selling", "fsbo_selling", "relocating", "military_move"].every((k) => constList151("lib/acquisition-plays/public-request.ts", "STATED_NEED_KINDS").includes(k))],
      ["a first-person need is admitted by the statement gate; a public forum permits the AUTHOR's published contact", /statesHousingNeed/.test(src151("lib/acquisition-plays/contract.ts")) && /publishedContactPermitted:\s*true/.test(src151("lib/providers/exa/hunting.ts"))],
      ["an official-record page never permits a contact point (a permit is a property event)", /sourceClass:\s*"official_record"[\s\S]{0,400}publishedContactPermitted:\s*false/.test(src151("lib/providers/exa/hunting.ts"))]]) },
  { gate: "no invented plays or PCS-orders source (no migration)", rulings: "owner B5 — no made-up 'plays' / needles; no PCS-orders database; military movers found from public volunteered moves", lanes: ["153N"], hookLanes: ["153N"], canaries: [], migrations: [],
    proofs: [...contract153("153N")],
    rule: () => { const m = src151("lib/providers/provider-capability-matrix.ts"); return rule151([
      ["the invented playbook list is retired; the survivor names real searches, evidence fields and survivors", !NEEDLE_PLAYBOOKS_153.test(m) && /export const ONLINE_HUNTING_WORKFLOWS/.test(m)],
      ["a volunteered military move is a real Exa search on the person's own words", /military_move/.test(src151("lib/acquisition-plays/public-request.ts"))]]) } },
  { gate: "the post-Contact PCS build lives in the kernel persona types (no migration)", rulings: "owner B6 — what was built for after a person is a Contact belongs inside the kernel persona types (portal persona widgets)", lanes: ["153N", "153K"], hookLanes: ["153N"], canaries: [], migrations: [],
    proofs: [...contract153("153N"), "test:relocation-planner"],
    rule: () => rule151([
      ["the kernel owns the persona → journey-tool map", /PERSONA_JOURNEY_TOOLS/.test(src151("lib/kernel/types.ts")) && /pcs_move_plan/.test(src151("lib/kernel/types.ts"))],
      ["the portal persona config reads the kernel map (never restates it)", /personaJourneyTools|PERSONA_JOURNEY_TOOLS/.test(src151("lib/portal/persona-config.ts"))]]) },
  { gate: "routine follow-up the arbiter decided needs no human approval (m951)", rulings: "owner B7 — when the arbiter decides a routine follow-up: no waiting for a human to approve; brand voice", lanes: ["153O"], hookLanes: ["153O"], canaries: [], migrations: [951],
    proofs: ["test:os-arbitration-canaries", "test:inbound-communication", "test:unattended-answer"],
    rule: () => rule151([
      ["the code default needs no broker click on an arbiter-decided lead follow-up", /require_broker_approval:\s*false/.test(src151("lib/ai-isa/settings-types.ts"))],
      ["the reply path carries no 'explicitly autonomous' click rule (the gate's own verdict decides)", !EXPLICIT_AUTONOMOUS_RULE_153.test(src151("lib/communications/inbound-responder.ts"))],
      ["replies are composed in the sender's brand voice", /loadBrandVoicePrompt\(/.test(fnSlice151(src151("lib/social/inbound-social.ts"), "export async function composeInboundReply") || src151("lib/social/inbound-social.ts"))],
      ["m951 flips the column default", /require_broker_approval[\s\S]{0,80}DEFAULT\s+false/i.test(sql151(951))]]) },
  { gate: "Lead and Transaction are delegation subjects (no migration)", rulings: "owner B8 — manager delegation subjects include LEAD and TRANSACTION (only listing / contact / subject existed)", lanes: ["153O"], hookLanes: ["153O"], canaries: [], migrations: [],
    proofs: ["test:manager-delegation", "test:strategy-engine", "test:os-arbitration-canaries"],
    rule: () => { const md = src151("lib/kernel/manager-delegation.ts"); return rule151([
      ["ONE subject table with lead and transaction", /export const DELEGATION_SUBJECT_KEYS/.test(md) && /\blead:/.test(md) && /\btransaction:/.test(md)],
      ["the strategy engine maps every subject through it", /DELEGATION_SUBJECT_KEYS|delegationSubjectOf/.test(src151("lib/kernel/strategy-engine.ts"))]]) } },
  { gate: "bundles, omnipresence, refurbish, lifetime and ghost are closed loops with a starter (m931)", rulings: "owner B9 — loop the bundles, omnipresence and refurbish, lifetime and ghost; a plane / trigger that STARTS the arbiter on them", lanes: ["153P", "153I"], hookLanes: ["153P"], canaries: [], migrations: [931],
    proofs: [...contract153("153P"), "test:campaign-bundle-follow-on", "test:lifetime-relationship"],
    rule: () => { const entry = src151("lib/ai-isa/followup-arbiter.ts").split("export const ARBITER_PLANNER_ENTRY_POINTS")[1]?.slice(0, 20000) ?? ""; return rule151([
      ["the planner entry points include the lifetime touch and the bundle follow-on", /\blifetime_touch:/.test(entry) && /\bbundle_follow_on:/.test(entry)],
      ["the lifetime cron hands each due touch to the arbiter; the queue drain executes bundle follow-ons", /arbitrateLifetimeTouch\(/.test(src151("app/api/cron/lifetime-customer-touchpoints/route.ts")) && /executeBundleFollowOnTask\(/.test(src151("app/api/cron/queue-drain/route.ts"))],
      ["omnipresence is staggered, refurbish reuses only owned / licensed assets; outside ideas are idea-only, ghost reads the latest inbound", exports152("lib/repurpose/omnipresence-plan.ts", ["planOmnipresenceSchedule"]) && exports152("lib/repurpose/shared.ts", ["assessRefurbishSource"]) && exports152("lib/ai-isa/reengagement-policy.ts", ["ghostQuietVerdict"])],
      ["m931 guards a follow-on against a double persist", /bundle_follow_on/.test(sql151(931)) && /UNIQUE/i.test(sql151(931))]]) } },
  { gate: "a crash mid-send is reconciled and re-sent automatically, never duplicated (no migration)", rulings: "owner B10 — a crash mid-send is marked outcome unknown and re-sent automatically (reconcile first; never a blind duplicate)", lanes: ["153S"], hookLanes: ["153S"], canaries: [], migrations: [],
    proofs: [...contract153("153S"), "test:egress-send-guard"],
    rule: () => rule151([
      ["the recovery ladder decides from provider evidence first", exports152("lib/outcomes/reconciliation.ts", ["decideSendRecovery"]) && /SEND_RECOVERY_CAPABILITIES/.test(src151("lib/outcomes/reconciliation.ts"))],
      ["the existing reaper net runs the recovery", /recoverOutcomeUnknownSends/.test(src151("lib/intelligence/reaper-net.ts") + src151("lib/outcomes/reconciliation-ledger.ts")) && exports152("lib/outcomes/reconciliation-ledger.ts", ["recoverOutcomeUnknownSends"])],
      ["every governed send persists a keyed intent before the provider call", /intentLedgerContext|send_intent/.test(src151("lib/providers/dispatch.ts"))]]) },
  { gate: "every partial in the marketing capability census audited (no migration)", rulings: "owner B11 — audit and fix any partials in the marketing capability census (lane 153R's remaining gaps: integrator fills)", lanes: ["153P", "153I"], hookLanes: ["153P"], canaries: [], migrations: [],
    proofs: [...contract153("153I")],
    rule: () => { const g = src151("scripts/marketing-capability-census-guard.ts"); return rule151([
      ["no hop is merely untraced (a planted-untraced positive control exists)", /untraced/.test(g) && /positive control|POSITIVE CONTROL/i.test(rawText151("scripts/marketing-capability-census-guard.ts"))],
      ["every non-VERIFIED row names its reason (gap / held)", /gap/.test(g) && /held/.test(g)]]) } },
  { gate: "the 2.5 s arbiter cap: fallback runs, a late result is not ignored (no migration)", rulings: "owner B12 — capped at 2.5 s → planned fallback; a late result is not ignored, especially when nobody has responded", lanes: ["153O", "153F"], hookLanes: ["153O"], canaries: [], migrations: [],
    proofs: ["test:os-arbitration-canaries", "test:arbiter-timing"],
    rule: () => { const a = src151("lib/ai-isa/followup-arbiter.ts"); return rule151([
      ["a timed-out decision persists a pending late obligation", /late_obligation/.test(a)],
      ["a late answer is handed over as evidence and judged against a fresh read", /onLate/.test(fnSlice151(a, "async function decideWithinBudget")) && exports152("lib/ai-isa/followup-arbiter.ts", ["lateResultDisposition"])],
      ["the responder settles a late result and re-arbitrates at most once", /inbound\.late_result\.settle/.test(src151("lib/communications/inbound-responder.ts")) && /reArbitration/.test(src151("lib/communications/inbound-responder.ts"))]]) } },
  { gate: "lenders and title are vendor categories; moving concierge and deal automation verified (no migration)", rulings: "owner B13 — lenders and title classified under vendors; moving concierge and all transaction / deal automation working", lanes: ["153Q"], hookLanes: ["153Q"], canaries: [], migrations: [],
    proofs: [...contract153("153Q"), "test:buyer-move", "test:vendor-categories", "test:lender-in-transaction"],
    rule: () => rule151([
      ["the seller-side concierge skip names a value the live deal_type CHECK admits", /deal_type\s*===\s*["']seller["']/.test(src151("lib/transactions/buyer-move.ts")) && !IMPOSSIBLE_LISTING_DEAL_153.test(src151("lib/transactions/buyer-move.ts")) && liveVocab151("transactions", "deal_type").includes("seller")],
      ["the concierge door takes the tenant from the session", /requireCallerTenant\(/.test(src151("app/actions/buyer-move.ts"))],
      ["lender status comes from the ONE resolver; no title_agent seat compare remains", /lenderVendorForUser\(/.test(src151("app/api/internal/ai-note/route.ts")) && !TITLE_AGENT_SEAT_153.test(src151("app/api/dashboard/badge-counts/route.ts"))],
      ["a vendor seat cannot view financials", /role === 'vendor'/.test(src151("lib/transactions/role-guard.ts"))]]) },
  { gate: "Remotion package advice: the font is bundled, no CDN loader (no migration)", rulings: "owner B14 — the full Remotion package set vs what is needed (expert advice); the one composition that failed renders offline", lanes: ["153Q", "153J"], hookLanes: ["153Q"], canaries: [], migrations: [],
    proofs: ["test:video-pipeline-truth", "test:remotion-deploy-trace"],
    rule: () => rule151([
      ["the font ships in the repo with its licence", existsSync(join(ROOT, "public/fonts/inter/inter-latin-wght-normal.woff2")) && existsSync(join(ROOT, "public/fonts/inter/OFL.txt"))],
      ["no first-party module imports the font CDN loader", !["remotion", "lib", "app"].some((d) => walkTs(join(ROOT, d)).some((f) => FONT_CDN_IMPORT_153.test(stripComments(readFileSync(f, "utf8")))))],
      ["a font load failure CANCELS the render (never a masking fallback)", /cancelRender/.test(src151("remotion/ProductPromoReel.tsx"))]]) },
  { gate: "chains/registry (wave 153)", rulings: "brief 153L — every wave-153 proof key registered, chained and owned; this block", lanes: ["153L"], hookLanes: ["153L"], canaries: [], migrations: [],
    proofs: ["test:proof-ownership", "test:manager-ownership", "test:manager-cross-cooperation", "test:production-readiness"],
    rule: () => rule151([["every wave-153 contract key has an accountable manager", WAVE153_LANE_IDS.flatMap((l) => contract153(l)).every((k) => !!proofOwner.get(k))]]) },
  { gate: "canaries (wave 153)", rulings: "directive Part B §7.1 — kernel arbitration, live responsiveness, send crash, Datafiniti, Exa + scraping, marketing loops, existing business, production — on the real survivors, composed across lanes, per tenant shape; wave-150 canaries and wave-152 scenarios reused by import", lanes: ["153L"], hookLanes: ["153L"], canaries: [], migrations: [],
    proofs: [...contract153("153L")],
    rule: () => { const c = src151("scripts/wave153-canaries.ts"); const n = (c.match(/\bcanary\(\{/g) ?? []).length; const groups = [...c.matchAll(/group: "(\w+)"/g)].map((m) => m[1]); return rule151([
      ["the runner reuses the wave-150 canaries and the wave-152 scenarios by import", /from "\.\/wave150-canaries"/.test(c) && /from "\.\/wave152-canaries"/.test(c)],
      ["every §7.1 group is present", ["kernel", "responsiveness", "send_crash", "datafiniti", "exa_scraping", "marketing", "existing_business", "production"].every((g) => groups.includes(g))],
      ["every canary composes ≥2 lanes and carries an adverse case, a positive control and a blind spot (counted, never pinned)", n > 0 && (c.match(/adverse:/g) ?? []).length >= n && (c.match(/positiveControl:/g) ?? []).length >= n && (c.match(/blindSpot:/g) ?? []).length >= n && [...c.matchAll(/lanes: \[([^\]]*)\]/g)].every((m) => (m[1].match(/"/g) ?? []).length >= 4)]]) } },
  { gate: "convergence (wave 153)", rulings: "brief 153L — the 96 rows re-derived on the integrated tree; the earlier-wave launch-critical rows closed with their survivor or kept open with their owner", lanes: ["153L", "153K"], hookLanes: ["153L"], canaries: [], migrations: [],
    proofs: ["test:open-loop-ledger", "test:release-blockers", "test:operations-docs"],
    rule: () => rule151([
      ["OWNER-SQL records the wave-153 section (rulings, open decisions, read-backs)", /^## O\. Wave 153/m.test(rawText151("docs/operations/OWNER-SQL.md"))],
      ["the open-loop ledger carries the wave-153 dispositions", existsSync(join(ROOT, "scripts/open-loop-ledger-dispositions-153k.ts"))]]) },
  { gate: "release truth (wave 153)", rulings: "brief 153L — O1 / O1-LM / O2 / O3 stay release-blocking from their stamps and status lines; the owner action sheet carries every owner-only step in sequence with read-backs, cost, credential and the proving canary", lanes: ["153L"], hookLanes: ["153L"], canaries: [], migrations: [],
    proofs: ["test:release-blockers", "test:operations-docs", "test:open-loop-ledger"],
    rule: () => { const sheet = rawText151("docs/operations/WAVE153-OWNER-ACTION-SHEET.md"); return rule151([
      ["the owner action sheet names O1, O1-LM, O2 and O3 with read-backs", ["O1", "O1-LM", "O2", "O3"].every((o) => new RegExp(`\\b${o}\\b`).test(sheet)) && /read-?back/i.test(sheet)],
      ["the sheet carries the wave-153 owner decisions (Nextdoor, Datafiniti, Remotion hosting, lead approval default, entity taxes, campaign expense attribution, commission statements, OWNER-SQL §O, legal packets, live smoke)", ["Nextdoor", "Datafiniti", "Remotion", "require_broker_approval", "entity", "campaign", "commission statement", "§O", "counsel", "smoke"].every((w) => sheet.toLowerCase().includes(w.toLowerCase()))],
      ["every sheet row names cost, credential and the proving canary", /cost/i.test(sheet) && /credential/i.test(sheet) && /canary/i.test(sheet)]]) } },
]
const verdicts153 = WAVE153_GATES.map((g) => certify151(g, gateEnv, WAVE153_CONTRACT_PROOFS, stamp151, (x) => x.rule()))
const certified153 = verdicts153.filter((v) => v.state === "CERTIFIED"), external153 = verdicts153.filter((v) => v.state === "EXTERNAL"), notCertified153 = verdicts153.filter((v) => v.state === "NOT CERTIFIED")
for (const v of verdicts153) console.log(`    ${v.state.padEnd(13)} ${v.gate.padEnd(100)} owner ${v.owner.padEnd(22)} lanes ${(WAVE153_GATES.find((g) => g.gate === v.gate)!.lanes ?? []).join("+").padEnd(16)} proofs ${v.proofs.length} ${v.stamps.length ? `migrations ${v.stamps.join(", ")}` : "no migration"}\n                  rule: ${v.rule.why}${v.reasons.length ? `\n                  · ${v.reasons.join("\n                  · ")}` : ""}`)
const contractKeys153 = WAVE153_LANE_IDS.flatMap((l) => contract153(l))
const unpublished153 = WAVE153_LANE_IDS.filter((l) => WAVE153_CONTRACT_PROOFS[l] === null)
const earlierContractKeys153 = [...earlierContractKeys152, ...contractKeys152]
const migrations153 = [...new Set(WAVE153_GATES.flatMap((g) => g.migrations))].sort((a, b) => a - b)
console.log(`    census: ${WAVE153_GATES.length} wave-153 gates; ${contractKeys153.length} lane contract keys (${contractKeys153.filter((k) => proofState(k) === "ok").length} landed+chained, ${contractKeys153.filter((k) => proofState(k) === "unchained").length} unchained, ${contractKeys153.filter((k) => proofState(k) === "no-file").length} script-missing, ${contractKeys153.filter((k) => proofState(k) === "absent").length} absent); ${unpublished153.length} lane(s) unpublished; migrations named ${migrations153.map((n) => `m${n} (${stamp151(n)})`).join(", ")}; ${certified153.length} CERTIFIED · ${external153.length} EXTERNAL · ${notCertified153.length} NOT CERTIFIED`)
console.log("    BLIND SPOT: a gate reads the rule from stripped source and the generated caches — it proves the code says what the ruling says, not that a live provider (every one SIMULATED or LICENSE-HELD), a live storage policy or a deployment behaves; lanes 153R / 153T were in flight and are not counted here.")
check("G53 every wave-153 gate names ≥1 proof, waits only on wave-153 lanes, names only migrations that exist in the tree, and every published wave-153 contract key is named by ≥1 wave-153 gate",
  WAVE153_GATES.every((g) => g.proofs.length > 0 && g.lanes.length > 0 && g.lanes.every((l) => (WAVE153_LANE_IDS as readonly string[]).includes(l)) && g.migrations.every((n) => !!migrationNamed(n)))
  && contractKeys153.every((k) => WAVE153_GATES.some((g) => g.proofs.includes(k))),
  [...contractKeys153.filter((k) => !WAVE153_GATES.some((g) => g.proofs.includes(k))), ...WAVE153_GATES.flatMap((g) => g.migrations.filter((n) => !migrationNamed(n)).map((n) => `m${n} not in the tree`))].join(", "))
check("G54 no wave-153 contract key is claimed twice, none re-claims a key an earlier wave published (a re-asserted guard is a SURVIVOR), and every survivor a wave-153 gate names is registered + chained TODAY",
  new Set(contractKeys153).size === contractKeys153.length && reclaimedKeys(contractKeys153, earlierContractKeys153).length === 0
  && WAVE153_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys153.includes(k)).every((k) => proofState(k) === "ok"),
  [...reclaimedKeys(contractKeys153, earlierContractKeys153).map((k) => `${k} re-claimed`), ...WAVE153_GATES.flatMap((g) => g.proofs).filter((k) => !contractKeys153.includes(k) && proofState(k) !== "ok").map((k) => `${k} ${proofState(k)}`)].join(", "))
check("G55 every published wave-153 contract key is registered in package.json AND in a guard chain, and has an accountable manager (a MAINTENANCE_DOMAINS proof owner)",
  unwiredContractKeys(contractKeys153, proofState).length === 0 && unownedContractKeys(contractKeys153, (k) => proofOwner.get(k) ?? null).length === 0,
  [...unwiredContractKeys(contractKeys153, proofState).map((k) => `${k} ${proofState(k)}`), ...unownedContractKeys(contractKeys153, (k) => proofOwner.get(k) ?? null).map((k) => `${k} has no owner`)].join(", "))
check("G56 POSITIVE CONTROL — the wave-153 absence finders still see what they were written for (an invented tax rate, the explicit-autonomous click rule, the retired playbook list, a direct Nextdoor scrape, a recorded Nextdoor agreement, the impossible 'listing' deal type, a title_agent seat compare, the font CDN import, the typed CD date); an UNSTAMPED wave-153 migration and a failing wave-153 rule each read NOT CERTIFIED through the same certify151",
  (() => {
    const env153: GateEnv = { ...gateEnv, scripts: { "test:spec": "tsx scripts/spec.ts" }, chain: "npm run test:spec", fileExists: () => true, roster: [], pending: new Map(), ownerOf: () => "data_steward" }
    const base: Wave153Gate = { gate: "x", rulings: "", lanes: ["153A"], proofs: ["test:spec"], canaries: [], migrations: [901], rule: () => rule151([["holds", true]]) }
    const unstamped = certify151(base, env153, { "153A": ["test:spec"] }, () => "not_applied", (g) => g.rule())
    const badRule = certify151(base, env153, { "153A": ["test:spec"] }, () => "applied", () => rule151([["the rule", false]]))
    const ok = certify151(base, env153, { "153A": ["test:spec"] }, () => "applied", (g) => g.rule())
    return INVENTED_TAX_RATE_153.test("const DEFAULT_EFFECTIVE_INCOME_RATE = 0.12") && INVENTED_TAX_RATE_153.test("rate ?? 0.12") && !INVENTED_TAX_RATE_153.test("const SE_NET_FACTOR = 0.9235")
      && EXPLICIT_AUTONOMOUS_RULE_153.test(`if (posture !== "autonomous") return`) && NEEDLE_PLAYBOOKS_153.test("export const NEEDLE_PLAYBOOKS = []") && DIRECT_NEXTDOOR_SCRAPE_153.test("await zr.scrapeNextdoor(url)")
      && IMPOSSIBLE_LISTING_DEAL_153.test(`if (t.deal_type === "listing") return`) && TITLE_AGENT_SEAT_153.test(`userType === "title_agent"`) && FONT_CDN_IMPORT_153.test(`import { loadFont } from "@remotion/google-fonts/Inter"`)
      && TYPED_CD_DATE_153.test("closing_disclosure_delivered_date") && /nextdoor\.com/.test(AGREEMENTS_LITERAL_153.exec(`const SCRAPE_TARGET_AGREEMENTS: Readonly<Record<string, X>> = Object.freeze({ "nextdoor.com": { reference: "agreement-1", recordedAt: "2026-12-01", scope: "chatter" } })`)?.[1] ?? "") && !FONT_CDN_IMPORT_153.test(stripComments(`// was: import { loadFont } from "@remotion/google-fonts/Inter"\nconst x = 1`))
      && unstamped.state === "NOT CERTIFIED" && unstamped.reasons.some((r) => /m901 stamped not_applied/.test(r)) && badRule.state === "NOT CERTIFIED" && ok.state === "CERTIFIED"
  })())
const gateDoc153 = matrix.split(/^## /m).find((s) => /^Wave 153 release gate/i.test(s)) ?? ""
const gateRows153 = parseGateRows(gateDoc153)
console.log(`    reading: READINESS-MATRIX.md "Wave 153 release gate" section ${gateDoc153 ? `present — ${gateRows153.length} gate row(s)` : "absent"}`)
check("G57 the matrix carries a wave-153 release-gate section with a row per wave-153 gate and no row for a gate this block does not know",
  gateDoc153.length > 0 && WAVE153_GATES.every((g) => gateRows153.includes(g.gate.toLowerCase())) && gateRows153.every((r) => WAVE153_GATES.some((g) => g.gate.toLowerCase() === r)),
  [...WAVE153_GATES.filter((g) => !gateRows153.includes(g.gate.toLowerCase())).map((g) => `missing: ${g.gate}`), ...gateRows153.filter((r) => !WAVE153_GATES.some((g) => g.gate.toLowerCase() === r)).map((r) => `unknown row: ${r}`)].join(", "))

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 147 (lane 147H) — O · THE OWNER OBLIGATIONS STAY RELEASE-BLOCKING IN THE OUTPUT. Two obligations no code can
// discharge (wave 146 report §18–19): (O1) the storage.objects policies — m855 (OWNER-SQL §F) and m875 (§G) — read
// from the migration stamps through the ONE classifier (the go-live board reads the LIVE state); (O2) the four unlinked
// portal-contact seed accounts — read from OWNER-SQL §I's status line, which the owner flips to RESOLVED with the date
// and the zero census. Each blocks the RELEASE line until discharged; licensing / provider configuration is printed
// as WAITING_EXTERNAL by variable name (never a value), each name proven to be one the runtime actually reads.
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[O · owner obligations — release-blocking until the owner discharges them (wave 146 §18–19, lane 147H)]")
const ownerSqlDoc = existsSync(join(ROOT, "docs/operations/OWNER-SQL.md")) ? read("docs/operations/OWNER-SQL.md") : ""
/** PURE — §I's status line: RESOLVED only when the owner wrote it (with a date); anything else is open. */
const seedAccountsResolved = (doc: string): boolean => {
  const sec = doc.split(/^## /m).find((s) => /^I\.\s/.test(s)) ?? ""
  return /^- Status:\s*RESOLVED\b.*\d{4}-\d{2}-\d{2}.*\b0\b/m.test(sec)
}
interface OwnerObligation { id: string; what: string; blocking: boolean; where: string }
const deployFacts = readDeploymentFacts(ROOT)
// wave 150 (lane 150AAF): O3 is the WHOLE deployment build — heap + Node parity + machine RAM (ledger M1) + custom domain
// (ledger M2) — by the ONE derivation release-blockers prints (scripts/release-rules.ts deriveO3). The heap half alone no longer discharges it.
const o3Full = deriveO3(deployFacts, readReleaseEvidence(ROOT))
const OWNER_OBLIGATIONS: OwnerObligation[] = [
  { id: "O1", what: "storage.objects policies on the five document buckets — m855 (brokerage-forms) and m875 (client / transaction / agent / offer documents)", blocking: !storageApplied146, where: `docs/operations/OWNER-SQL.md §F / §G — stamps: ${STORAGE_POLICY_MIGRATIONS_146.map((f) => `${f} (${stampOf(f)})`).join(", ") || "none in the tree"}; LIVE truth: public.storage_bucket_policy_readiness()` },
  // wave 152 (lane 152L): O1's listing-media half (OWNER-SQL §M.1 — the RESTRICTIVE folder policies). It is owner SQL run as
  // supabase_storage_admin with NO migration file, so its §M.1 status line is the record; ONE rule for both guards (release-rules).
  { id: "O1-LM", what: "storage.objects RESTRICTIVE policies on listing-media (OWNER-SQL §M.1 — tenant staff into their own listing folders, the assigned photographer into exactly its booked listing)", blocking: !listingMediaPoliciesResolved(ownerSqlDoc), where: "docs/operations/OWNER-SQL.md §M.1 (status line) + §N.1c (read-back: the three RESTRICTIVE rows)" },
  { id: "O2", what: "the four unlinked portal-contact seed accounts (users.user_type='contact' with no contacts.contact_user_id) — link each or remove it", blocking: !seedAccountsResolved(ownerSqlDoc), where: "docs/operations/OWNER-SQL.md §I (census query + status line)" },
  // O3/O4 (wave 149, lanes 149K + 149I2): the deployment build and install parity, by the SAME pure rules over the SAME
  // repository facts test:release-blockers uses (scripts/release-rules.ts — one canonical path, never a copy).
  { id: "O3", what: `the Vercel deployment build — vercel.json runs the ${deployFacts.singlePass ? "single" : "split"} pass at ${deployFacts.vercelHeap} MB vs the CI compile cap ${deployFacts.ciCap} MB (must run above it)${o3Full.parts.length ? ` — OPEN: ${o3Full.parts.join("; ")}` : ""}`, blocking: o3Full.open, where: "ACTIVATION-CHECKLIST §1.9 + §6.7 rows M1/M2 (Vercel → Build Machine RAM, Domains)" },
  { id: "O4", what: `Vercel's install is not CI's — Vercel ${deployFacts.vInstall.pm}${deployFacts.vInstall.frozen ? " frozen" : " unfrozen"}, lockfile drift ${deployFacts.vDrift.absent.length} absent + ${deployFacts.vDrift.drifted.length} drifted vs CI ${deployFacts.ciInstall.pm}${deployFacts.ciInstall.frozen ? " frozen" : ""}`, blocking: deployFacts.o4Open, where: "ACTIVATION-CHECKLIST §1.10 (PRODUCTION-ARCHITECTURE §15.3 F-1: one package manager, one lockfile, frozen)" },
  // wave 156 (lane 156O): §R.6 — the five deal tables' INSERT-side policies. Open until the owner's sheet reads APPLIED LIVE with
  // the live project, the AFTER read-back and the two-tenant refusals (release-rules r6AppliedLive; a local measurement never lifts it).
  { id: "R6", what: "OWNER-SQL §R.6 — ten ALTER POLICY statements on transaction_participants / _deadlines / _title_escrow / _repair_negotiations / _timeline (any seat of a tenant can INSERT on any deal today)", blocking: !r6AppliedLive(existsSync(join(ROOT, OWNER_ACTION_SHEET)) ? read(OWNER_ACTION_SHEET) : ""), where: `${OWNER_ACTION_SHEET} step 2 (status line R6) — packet docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md` },
]
for (const o of OWNER_OBLIGATIONS) console.log(`    ${o.blocking ? "RELEASE-BLOCKING" : "discharged      "} ${o.id} ${o.what} — ${o.where}`)
check("O1 the storage-policy obligation (m855 §F / m875 §G) is RELEASE-BLOCKING while any storage.objects policy migration lacks the applied stamp (same classifier as the wave-146 access-control gate)",
  OWNER_OBLIGATIONS[0].blocking === !storageApplied146 && STORAGE_POLICY_MIGRATIONS_146.length > 0)
check("O2 the seed-account obligation is RELEASE-BLOCKING until OWNER-SQL §I's status line reads RESOLVED with a date and the zero census (the section exists and carries its census query)",
  /^## I\. /m.test(ownerSqlDoc) && /contact_user_id = u\.id/.test(ownerSqlDoc) && OWNER_OBLIGATIONS.find((o) => o.id === "O2")!.blocking === !seedAccountsResolved(ownerSqlDoc))
check("O1-LM the listing-media half of O1 is RELEASE-BLOCKING until OWNER-SQL §M.1's status line reads RESOLVED with a date and the three RESTRICTIVE rows (the section exists and carries a status line) — the same shared rule test:release-blockers reads",
  /^### M\.1\. /m.test(ownerSqlDoc) && /^- Status:/m.test(ownerSqlDoc.split(/^### /m).find((s) => /^M\.1\.\s/.test(s)) ?? "") && OWNER_OBLIGATIONS.find((o) => o.id === "O1-LM")!.blocking === !listingMediaPoliciesResolved(ownerSqlDoc))
check("O1-LM POSITIVE CONTROL — an OPEN line blocks; RESOLVED with a date and the three RESTRICTIVE rows lifts it; RESOLVED without a date, or without the read-back, does not",
  !listingMediaPoliciesResolved("### M.1. x\n- Status: OPEN — four PERMISSIVE rows (2026-11-09)\n") && listingMediaPoliciesResolved("### M.1. x\n- Status: RESOLVED 2026-11-20 — N.1c shows the 3 RESTRICTIVE rows\n")
  && !listingMediaPoliciesResolved("### M.1. x\n- Status: RESOLVED — N.1c shows the 3 RESTRICTIVE rows\n") && !listingMediaPoliciesResolved("### M.1. x\n- Status: RESOLVED 2026-11-20\n"))
check(`O3 the deployment-build obligation is RELEASE-BLOCKING exactly when release-rules' deriveO3 says so (heap ${deployFacts.vercelHeap} vs cap ${deployFacts.ciCap} MB ${o3Full.heapOpen ? "OPEN" : "clear"}; Node ${o3Full.nodeOpen ? "OPEN" : "clear"}; machine ${o3Full.machineOpen ? "OPEN" : "clear"}; domain ${o3Full.domainObserved ? "observed" : "OPEN"} → ${o3Full.open ? "OPEN" : "clear"}; derived, never pinned)`,
  deployFacts.vercelHeap > 0 && deployFacts.ciCap > 0 && o3Full.heapOpen === deployBuildOpen(deployFacts.vercelHeap, deployFacts.ciCap)
  && OWNER_OBLIGATIONS.find((o) => o.id === "O3")!.blocking === o3FullOpen(o3Full))
check(`O4 the install-parity obligation is RELEASE-BLOCKING exactly when release-rules' installParityOpen says so (→ ${deployFacts.o4Open ? "OPEN" : "clear"}; derived, never pinned)`,
  OWNER_OBLIGATIONS.find((o) => o.id === "O4")!.blocking === installParityOpen(deployFacts.ciInstall, deployFacts.vInstall, deployFacts.vDrift))
check("O3/O4 POSITIVE CONTROL — the shared rules still see the defect: 10240 vs 14336 is OPEN and 16384 clears; an unfrozen pnpm install is OPEN and npm ci over a covering lockfile clears",
  deployBuildOpen(10240, 14336) && !deployBuildOpen(16384, 14336)
  && installParityOpen({ pm: "npm", frozen: true }, installOf("pnpm install --no-frozen-lockfile"), { absent: [], drifted: [] })
  && !installParityOpen({ pm: "npm", frozen: true }, installOf("npm ci"), lockDrift({ twilio: "^5" }, { twilio: "^5" })))
check("O POSITIVE CONTROL — an OPEN status line blocks; a RESOLVED line with a date and the zero lifts it; a RESOLVED line with no date does not",
  !seedAccountsResolved("## I. x\n- Status: OPEN — 4 unlinked (measured 2026-10-31)\n") && seedAccountsResolved("## I. x\n- Status: RESOLVED 2026-11-02 — census 0\n") && !seedAccountsResolved("## I. x\n- Status: RESOLVED — census 0\n"))
/** WAITING_EXTERNAL by NAME (never a value): the configuration the owner obtains outside the repo (wave 146 §19.5 +
 *  the variables lane 147H's configuration messages name). Each must be a variable the runtime reads. */
const WAITING_EXTERNAL_147H: ReadonlyArray<{ env: string; provider: string; where: string }> = [
  { env: "NEXT_PUBLIC_APP_URL", provider: "the deployment's public URL", where: "Vercel project env (owner)" },
  { env: "ELEVENLABS_API_KEY", provider: "ElevenLabs (voice cloning, narration)", where: "elevenlabs.io account → API keys" },
  { env: "DID_API_KEY", provider: "D-ID (avatar video)", where: "studio.d-id.com → API" },
  { env: "SENDGRID_API_KEY", provider: "SendGrid (email)", where: "app.sendgrid.com → API keys" },
  { env: "TWILIO_ACCOUNT_SID", provider: "Twilio (SMS / voice master account)", where: "console.twilio.com" },
  { env: "STRIPE_SECRET_KEY", provider: "Stripe (owner ruling: no live billing this wave)", where: "dashboard.stripe.com → developers" },
  { env: "META_APP_SECRET", provider: "Meta (app review + webhook signature)", where: "developers.facebook.com → app settings" },
  { env: "COLLABORATIVE_SEARCH_ENABLED", provider: "platform kill switch (default on; 'false' switches family search off)", where: "Vercel project env (owner)" },
]
const runtimeEnv = new Set<string>()
for (const root of ["app", "lib"]) for (const f of walkTs(join(ROOT, root))) for (const m of stripComments(readFileSync(f, "utf8")).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) runtimeEnv.add(m[1])
for (const w of WAITING_EXTERNAL_147H) console.log(`    WAITING_EXTERNAL ${w.env} — ${w.provider} — ${w.where}`)
check(`O5 every WAITING_EXTERNAL configuration is named by a variable the runtime reads (${WAITING_EXTERNAL_147H.length}; never a value)`, WAITING_EXTERNAL_147H.every((w) => runtimeEnv.has(w.env)), WAITING_EXTERNAL_147H.filter((w) => !runtimeEnv.has(w.env)).map((w) => w.env).join(", "))
const ownerBlocking = OWNER_OBLIGATIONS.filter((o) => o.blocking)

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 155 (lane 155L) — L · THE LAUNCH GATES (directive §L1) AND THE VERDICT VOCABULARY (§L3, 507–511). One gate per
// release-blocking external requirement. A gate reads EXTERNAL until its EVIDENCE exists: the O-obligations above (stamps
// and OWNER-SQL status lines, the SAME rules), or a status line in docs/operations/WAVE155-P0-OWNER-ACTION-PACKET.md that
// the owner writes RESOLVED with a date and the read-back (a deployment id where the evidence is a live probe). Nothing a
// lane or CI does writes one. The simulation (test:wave155-e2e-canaries) feeds ONLY the code-gap count; it can never move
// a gate, so a green simulation alone never unlocks launch (check L2, with its control). The code gaps are the ids of
// that canary's shrink-only CODE_GAPS list, read from its stripped source (P0 / P1 block; P2 is reported, never blocking).
// ═════════════════════════════════════════════════════════════════════════════
console.log("\n[L · wave 155 launch gates — each EXTERNAL until its evidence exists; a green simulation alone never unlocks launch]")
const PACKET_155 = "docs/operations/WAVE155-P0-OWNER-ACTION-PACKET.md"
const packet155 = existsSync(join(ROOT, PACKET_155)) ? read(PACKET_155) : ""
/** PURE — a packet status line `- <ID> status: RESOLVED <YYYY-MM-DD> — <read-back>`; HELD / OPEN / undated / no read-back stay EXTERNAL. */
const statusResolved155 = (doc: string, id: string, evidence: RegExp): boolean =>
  // wave 156 (lane 156O): the body moved VERBATIM to scripts/release-rules.ts packetStatusResolved — ONE rule, which
  // test:release-blockers §H reads too (CLAUDE.md §1: the survivor is named, the duplicate is not kept).
  packetStatusResolved(doc, id, evidence)
interface LaunchGate155 { id: string; what: string; evidence: boolean; where: string }
const obligationOf = (id: string) => OWNER_OBLIGATIONS.find((o) => o.id === id)
const PACKET_STATUS_IDS_155 = ["SEK", "LEGAL", "LICENSES", "LIVE-PROBES"]
const LAUNCH_GATES_155: LaunchGate155[] = [
  { id: "L-BUCKETS", what: "five private document-bucket storage.objects policies (offer bucket service-only)", evidence: !!obligationOf("O1") && !obligationOf("O1")!.blocking, where: "OWNER-SQL §F / §G → m855 / m875 stamps (O1); packet P0-1" },
  { id: "L-LISTING-MEDIA", what: "listing-media RESTRICTIVE folder policies", evidence: !!obligationOf("O1-LM") && !obligationOf("O1-LM")!.blocking, where: "OWNER-SQL §M.1 status line (O1-LM); packet P0-2" },
  { id: "L-SEEDS", what: "four orphan portal seed accounts linked or archived", evidence: !!obligationOf("O2") && !obligationOf("O2")!.blocking, where: "OWNER-SQL §I status line (O2); packet P0-3" },
  { id: "L-DEPLOY", what: "the first deployment (Node, build machine, domain) observed", evidence: !!obligationOf("O3") && !obligationOf("O3")!.blocking, where: "release-rules deriveO3 + ledger M1 / M2 (O3); packet P0-4" },
  { id: "L-SEK", what: "SECRETS_ENCRYPTION_KEY really configured on a deployment", evidence: statusResolved155(packet155, "SEK", /\bdpl_[A-Za-z0-9]+[^\n]*\b302\b/), where: "packet P0-5 SEK status line (same rule as test:release-blockers G3)" },
  { id: "L-LEGAL", what: "attorney-reviewed agreements, privacy, AI, third-party data and marketing terms published / accepted", evidence: statusResolved155(packet155, "LEGAL", /\b(attorney|counsel)\b/i), where: "packet P0-6 LEGAL status line" },
  { id: "L-LICENSES", what: "provider credentials, tenant-connected licenses and cost ceilings for the providers being enabled", evidence: statusResolved155(packet155, "LICENSES", /\blicense/i), where: "packet P0-7 LICENSES status line" },
  { id: "L-LIVE-PROBES", what: "owner-authorized live security / storage / deployment / customer-journey probes", evidence: statusResolved155(packet155, "LIVE-PROBES", /\bdpl_[A-Za-z0-9]+/), where: "packet P0-8 LIVE-PROBES status line" },
]
for (const g of LAUNCH_GATES_155) console.log(`    ${g.evidence ? "EVIDENCED" : "EXTERNAL "} ${g.id} — ${g.what} — ${g.where}`)
const external155 = LAUNCH_GATES_155.filter((g) => !g.evidence).map((g) => ({ gate: g.id, state: "EXTERNAL" as const }))
const missingStatus155 = PACKET_STATUS_IDS_155.filter((id) => !new RegExp(`^- ${id} status:`, "m").test(packet155))
check(`L1 every wave-155 launch gate without its evidence reads EXTERNAL (${external155.length}/${LAUNCH_GATES_155.length} external; derived, never pinned) and the packet carries a status line for each packet-held gate`,
  packet155.length > 0 && missingStatus155.length === 0 && LAUNCH_GATES_155.every((g) => external155.some((e) => e.gate === g.id) === !g.evidence), missingStatus155.join(", "))
check("L1 POSITIVE CONTROL — HELD stays external; RESOLVED with a date and the read-back lifts; RESOLVED without a date, or without the read-back, does not",
  !statusResolved155("- LEGAL status: HELD — no counsel review", "LEGAL", /counsel/i) && statusResolved155("- LEGAL status: RESOLVED 2026-12-01 — counsel sign-off recorded", "LEGAL", /counsel/i)
  && !statusResolved155("- LEGAL status: RESOLVED — counsel sign-off", "LEGAL", /counsel/i) && !statusResolved155("- LIVE-PROBES status: RESOLVED 2026-12-01 — CI green", "LIVE-PROBES", /\bdpl_[A-Za-z0-9]+/))
type Verdict155 = "ENGINEERING BLOCKED — CODE GAPS REMAIN" | "ENGINEERING READY — OWNER ACTIONS REMAIN" | "CONTROLLED PRODUCTION VERIFIED"
/** PURE — directive §L3. The simulation's only input is the code-gap count; `simulationGreen` is accepted and deliberately unread. */
function launchVerdict155(input: { simulationGreen: boolean; codeGapsP0P1: number; gates: ReadonlyArray<{ evidence: boolean }> }): Verdict155 {
  if (input.codeGapsP0P1 > 0) return "ENGINEERING BLOCKED — CODE GAPS REMAIN"
  if (input.gates.length === 0 || input.gates.some((g) => !g.evidence)) return "ENGINEERING READY — OWNER ACTIONS REMAIN"
  return "CONTROLLED PRODUCTION VERIFIED"
}
const allExternal155 = LAUNCH_GATES_155.map(() => ({ evidence: false })), allEvidenced155 = LAUNCH_GATES_155.map(() => ({ evidence: true }))
check("L2 a green simulation alone never unlocks launch — every canary green and zero code gaps, with the launch gates EXTERNAL, reads ENGINEERING READY (never VERIFIED)",
  launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0, gates: allExternal155 }) === "ENGINEERING READY — OWNER ACTIONS REMAIN"
  && launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0, gates: [] }) !== "CONTROLLED PRODUCTION VERIFIED")
check("L2 CONTROL — the verdict can reach VERIFIED (only with every gate evidenced), a P0/P1 code gap blocks it, and toggling simulationGreen changes nothing",
  launchVerdict155({ simulationGreen: false, codeGapsP0P1: 0, gates: allEvidenced155 }) === "CONTROLLED PRODUCTION VERIFIED"
  && launchVerdict155({ simulationGreen: true, codeGapsP0P1: 1, gates: allEvidenced155 }) === "ENGINEERING BLOCKED — CODE GAPS REMAIN"
  && launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0, gates: allEvidenced155 }) === launchVerdict155({ simulationGreen: false, codeGapsP0P1: 0, gates: allEvidenced155 }))
const E2E_155 = "scripts/wave155-e2e-canaries.ts"
/** PURE — the P0 / P1 code-gap ids of the e2e canary's CODE_GAPS list (stripped source: a gap named in a comment is not a gap). */
const codeGapIds155 = (src: string): string[] => [...stripComments(src).matchAll(/\bid:\s*"(GAP-[A-Z0-9-]+)",\s*priority:\s*"(P0|P1)"/g)].map((m) => m[1])
const e2eSrc155 = existsSync(join(ROOT, E2E_155)) ? read(E2E_155) : ""
const gaps155 = codeGapIds155(e2eSrc155)
check(`L3 the simulation exists, is registered and chained (test:wave155-e2e-canaries), and its P0/P1 code gaps are read (${gaps155.length}: ${gaps155.join(", ") || "none"})`,
  e2eSrc155.length > 0 && !!pkg.scripts["test:wave155-e2e-canaries"] && /npm run test:wave155-e2e-canaries(\s|$)/.test(pkg.scripts.guard ?? "") && /CODE_GAPS/.test(stripComments(e2eSrc155)))
check("L3 POSITIVE CONTROL — the gap reader counts a P0 and a P1 entry, skips a P2 entry and an entry inside a comment",
  JSON.stringify(codeGapIds155(`const G = [{ id: "GAP-A", priority: "P0" }, { id: "GAP-B", priority: "P1" }, { id: "GAP-C", priority: "P2" }]\n// { id: "GAP-D", priority: "P0" }\n`)) === JSON.stringify(["GAP-A", "GAP-B"]))
// THE CENSUS, MEASURED (wave 155 convergence): the listed gaps are no longer the only carrier. The arbitration census's checked-in
// summary is counted by the ONE shared rule (scripts/release-rules.ts censusBlockingGaps); a summary nobody can read counts as ONE
// blocking gap, never as none. The canary's verdict line and this one therefore cannot disagree with the census.
const censusGaps155 = censusBlockingGaps(existsSync(join(ROOT, ARBITRATION_SUMMARY)) ? read(ARBITRATION_SUMMARY) : "")
check(`L3 the arbitration census feeds the verdict by measurement — P0 + P1 executable gaps in ${ARBITRATION_SUMMARY}: ${censusGaps155 ?? "UNREADABLE"} (derived, never pinned), and the canary reads the same rule`,
  censusGaps155 !== null && /censusBlockingGaps\(/.test(stripComments(e2eSrc155)) && /from "\.\/release-rules"/.test(e2eSrc155))
check("L3 CONTROL — a census P0 or P1 blocks the verdict with every gate evidenced and no listed gap; an unreadable census blocks too; P2 alone does not",
  launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0 + (censusBlockingGaps('{"executableGapRisk":{"P1":1}}') ?? 1), gates: allEvidenced155 }) === "ENGINEERING BLOCKED — CODE GAPS REMAIN"
  && launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0 + (censusBlockingGaps("not json") ?? 1), gates: allEvidenced155 }) === "ENGINEERING BLOCKED — CODE GAPS REMAIN"
  && launchVerdict155({ simulationGreen: true, codeGapsP0P1: 0 + (censusBlockingGaps('{"executableGapRisk":{"P2":13}}') ?? 1), gates: allEvidenced155 }) === "CONTROLLED PRODUCTION VERIFIED")
const codeGaps155 = gaps155.length + (censusGaps155 ?? 1)
const verdict155 = launchVerdict155({ simulationGreen: true, codeGapsP0P1: codeGaps155, gates: LAUNCH_GATES_155 })
console.log(`    WAVE 155 VERDICT (directive §L3): ${verdict155} — ${gaps155.length} listed + ${censusGaps155 ?? "UNREADABLE"} census-measured P0/P1 code gap(s), ${external155.length} launch gate(s) EXTERNAL`)

console.log(`\nRELEASE GATE: ${certified.length}/${RELEASE_GATES.length} certified, ${external.length} external-verdict, ${notCertified.length} not certified${notCertified.length ? ` — ${notCertified.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 142 GATE: ${certified142.length}/${WAVE142_GATES.length} certified, ${notCertified142.length} not certified${notCertified142.length ? ` — ${notCertified142.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 145 GATE: ${certified145.length}/${WAVE145_GATES.length} certified, ${external145.length} external-verdict, ${notCertified145.length} not certified${notCertified145.length ? ` — ${notCertified145.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 146 GATE: ${certified146.length}/${WAVE146_GATES.length} certified, ${external146.length} external-verdict, ${notCertified146.length} not certified${notCertified146.length ? ` — ${notCertified146.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 147 GATE: ${certified147.length}/${WAVE147_GATES.length} certified, ${external147.length} external-verdict, ${notCertified147.length} not certified${notCertified147.length ? ` — ${notCertified147.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 148 GATE: ${certified148.length}/${WAVE148_GATES.length} certified, ${external148.length} external-verdict, ${notCertified148.length} not certified${notCertified148.length ? ` — ${notCertified148.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 149 GATE: ${certified149.length}/${WAVE149_GATES.length} certified, ${external149.length} external-verdict, ${notCertified149.length} not certified${notCertified149.length ? ` — ${notCertified149.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 150 GATE: ${certified150.length}/${WAVE150_GATES.length} certified, ${external150.length} external-verdict, ${notCertified150.length} not certified${notCertified150.length ? ` — ${notCertified150.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 151 GATE: ${certified151.length}/${WAVE151_GATES.length} certified, ${external151.length} external-verdict, ${notCertified151.length} not certified${notCertified151.length ? ` — ${notCertified151.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 152 GATE: ${certified152.length}/${WAVE152_GATES.length} certified, ${external152.length} external-verdict, ${notCertified152.length} not certified${notCertified152.length ? ` — ${notCertified152.map((v) => v.gate).join(", ")}` : ""}`)
console.log(`WAVE 155 LAUNCH GATES: ${LAUNCH_GATES_155.length - external155.length}/${LAUNCH_GATES_155.length} evidenced, ${external155.length} external — ${verdict155}`)
console.log(`WAVE 153 GATE: ${certified153.length}/${WAVE153_GATES.length} certified, ${external153.length} external-verdict, ${notCertified153.length} not certified${notCertified153.length ? ` — ${notCertified153.map((v) => v.gate).join(", ")}` : ""}`)
// Wave 149 (lane 149K finding, fixed by 149I2): the RELEASE verdict had summed waves 141/142/145/146/147 only and silently
// ignored the wave-148 gates; it now sums every wave's gates, 148, 149, 150, 151, 152 and 153 included.
const openGates = notCertified.length + notCertified142.length + notCertified145.length + notCertified146.length + notCertified147.length + notCertified148.length + notCertified149.length + notCertified150.length + notCertified151.length + notCertified152.length + notCertified153.length
const externalAll = [...external, ...external145, ...external146, ...external147, ...external148, ...external149, ...external150, ...external151, ...external152, ...external153, ...external155]
console.log(`OWNER OBLIGATIONS: ${ownerBlocking.length}/${OWNER_OBLIGATIONS.length} RELEASE-BLOCKING${ownerBlocking.length ? ` — ${ownerBlocking.map((o) => o.id).join(", ")}` : ""}`)
// The owner obligations (lane 147H) join the verdict: a release with an undischarged obligation is NOT READY even when
// every gate certifies in-repo.
console.log(`RELEASE: ${openGates === 0 && externalAll.length === 0 && ownerBlocking.length === 0 ? "READY — every owner gate (wave 141 + 142 + 145 + 146 + 147 + 148 + 149 + 150 + 151 + 152 + 153) certified in-repo and every owner obligation discharged" : "NOT READY — " + [openGates ? `${openGates} gate(s) not certified (wave 141 ${notCertified.length}, wave 142 ${notCertified142.length}, wave 145 ${notCertified145.length}, wave 146 ${notCertified146.length}, wave 147 ${notCertified147.length}, wave 148 ${notCertified148.length}, wave 149 ${notCertified149.length}, wave 150 ${notCertified150.length}, wave 151 ${notCertified151.length}, wave 152 ${notCertified152.length}, wave 153 ${notCertified153.length})` : "", externalAll.length ? `${externalAll.length} gate(s) await an external verdict (${externalAll.map((v) => v.gate).join(", ")})` : "", ownerBlocking.length ? `${ownerBlocking.length} owner obligation(s) RELEASE-BLOCKING (${ownerBlocking.map((o) => o.id).join(", ")})` : ""].filter(Boolean).join("; ")}`)

console.log(`\nRESULT: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FAILURES:\n  - " + fails.join("\n  - ")); process.exit(1) }
