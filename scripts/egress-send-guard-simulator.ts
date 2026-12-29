#!/usr/bin/env tsx
/**
 * scripts/egress-send-guard-simulator.ts  (npm run test:egress-send-guard) — pure, no DB.
 *
 * NO UNGOVERNED EGRESS — the audit that proves nothing ships outside the gate. Every real outbound
 * send funnels through ONE consent/quiet-hours/de-confliction gate: lib/providers/dispatch.ts. The
 * low-level provider senders (sendEmail / sendSMS / sendVia* in lib/providers/messaging) must only be
 * reached from that gate — a NEW file importing them directly is a potential ungoverned egress and
 * FAILS CI until it either routes through dispatch.ts or is reviewed onto the allowlist with a reason.
 *
 * This is a baseline ratchet (like schema-drift): the CURRENT direct callers are frozen + classified;
 * the surface can only shrink. KNOWN-GAP entries are honest TODOs to route through the gate.
 */
import { readFileSync } from "node:fs"
import { walkTs, rootRuntimeFiles } from "./runtime-roots"
import { fileURLToPath } from "node:url"
import { dirname, join, relative } from "node:path"
import { blankComments } from "./strip-comments"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const MESSAGING = "@/lib/providers/messaging"
const SENDERS = /\b(sendEmail|sendSMS|sendViaTwilio|sendViaTelnyx|sendViaBandwidth)\b/

type Class = "gate" | "gated-inline" | "non-client" | "b2b-transactional" | "known-gap"
/** The reviewed surface — every file allowed to touch the low-level senders, with WHY. */
const ALLOWLIST: Record<string, { cls: Class; why: string }> = {
  // wave 155, lane 155R8 — REMOVED (routed through the gate, lib/providers/dispatch.ts): lib/kernel/vendors.ts (two vendor notices),
  // lib/transactions/deal-vendor-notify.ts (lender/title status request + approved CDA to title), app/actions/instant-property-alerts.ts
  // (first-look SMS). Each raw call had been handed a field its sender never read, so two of the three left empty.
  "lib/providers/dispatch.ts":                  { cls: "gate", why: "THE GATE — consent / opt-out / DNC / quiet-hours / de-confliction enforced here" },
  "lib/services/communication.service.tsx":     { cls: "b2b-transactional", why: "shared comms service — callers supply the gate context" },
  "app/api/agent-assistant/tool-call/route.ts": { cls: "gated-inline", why: "voice admin tool-call checks consent/opt-out inline before any send" },
  "app/api/cron/weekly-income-digest/route.ts": { cls: "non-client", why: "agent-facing weekly digest (to the user themselves, not a client)" },
  // showing-lifecycle.ts fell OFF this list in round 27 — its reminder now
  // routes through dispatchSms (THE gate) with the transactional flag, so it
  // no longer touches the raw senders at all.
  "lib/voice/twilio-voice.ts":                  { cls: "gated-inline", why: "confirmation card for a booking/RSVP the caller THEMSELVES made on a live AI call (transactional per TCPA — same class as the showing-lifecycle reminder; DNC/quiet-hours/opt-out enforced inside sendSMS; best-effort, one per outcome)" },
  "lib/billing/dunning.ts":                     { cls: "b2b-transactional", why: "dunning email to the TENANT billing admin (the platform own customer, past-due recovery, not consumer marketing; SendGrid-gated, one step per episode via platform_dunning_events)" },
  // wave 159, lane 159I — REMOVED (routed through the gate): lib/platform/prospect-followup.ts now sends every intro and nudge
  // through lib/providers/dispatch.ts dispatchPlatformEmail (the platform scope of THE gate — platform suppression list, the
  // platform opt-out, the B2B footer with a signed unsubscribe link, the readiness hold). It no longer touches the raw senders.
  "app/actions/superadmin/tenant-message.ts":   { cls: "b2b-transactional", why: "direct staff→tenant-admin message (round 31; support WRITE capability gated) — the platform emailing ITS OWN customer's broker/admin bench, never a consumer; platform suppression list checked before send; canonical sendEmail with success only on provider acceptance; audited to superadmin_audit_log (subject + target, never the body) and mirrored to in-app notifications" },
  // app/actions/lender-status-request.ts — RETIRED from this allowlist (lane
  // 78D): it now sends through dispatchEmail/dispatchSms (the ONE governed
  // egress) while persisting the ask on document_requests; the entry left
  // would have sat here reading as a live importer (§2).
  "lib/showings/dispatchers.ts":                { cls: "b2b-transactional", why: "agent-to-agent showing coordination (listing agent's phone, no consumer contact) via the connector-gateway adapter" },
  "app/actions/superadmin/platform-sentinel.ts": { cls: "b2b-transactional", why: "PLATFORM SENTINEL approve&send (round 21) — a human staff member with sentinel WRITE capability approves an AI-drafted email to a TENANT admin (the platform's own B2B customer, retention/ops outreach — never a consumer); platform suppression list checked before send; canonical sendEmail; 'sent' only on provider acceptance; every approve/send audited to superadmin_audit_log" },
  // Client sends below were CLOSED this PR — they now route through lib/providers/dispatch.ts
  // (credit-copilot, listing-lifecycle, external-services, workflow-engine) and no longer touch
  // the raw senders, so they fall off this list entirely. Zero known-gaps remain.
}

// ── Walk lib/ + app/ for every file that touches the low-level senders ──
// TOMBSTONE (orphan doctrine §1.1) — the private `walk(dir, out)` that stood here
// was one of 82 copies of the same readdirSync walker. Survivor:
// scripts/runtime-roots.ts:61 (`walkTs`), imported above. It enumerated
// DIRECTORIES, so the root-level runtime files — `proxy.ts`, the edge middleware
// that runs on EVERY request — were outside the corpus of an EGRESS guard.
// `rootRuntimeFiles()` from the same survivor supplies them.
const files = [...walkTs(join(root, "lib")), ...walkTs(join(root, "app")), ...rootRuntimeFiles(root)]

const importers: string[] = []
for (const abs of files) {
  // BLANK COMMENTS FIRST. This scan used to read the file RAW, and a file was
  // accused of touching the low-level senders because the word `sendSMS`
  // appeared IN A COMMENT — app/actions/dispatch-showing.ts:243 says "the one
  // the actual send path (sendSMS) reads", while the code calls dispatchViaSms.
  // That is the CLAUDE.md section 2 defect: a guard that cannot tell code from
  // prose either accuses live code or, in the other direction, is satisfied by
  // a mention. blankComments preserves offsets, so nothing downstream shifts.
  const src = blankComments(readFileSync(abs, "utf8"))
  if (src.includes(MESSAGING) && SENDERS.test(src)) importers.push(relative(root, abs).replace(/\\/g, "/"))
}

// ── POSITIVE CONTROL ─────────────────────────────────────────────────────────
// A broken scanner and a clean tree both report zero. Prove the finder still
// fires on a REAL sender call, and stays quiet on the same text commented out.
{
  const live = `import { x } from "${MESSAGING}"\nawait sendSMS(to, body)\n`
  const prose = `import { x } from "${MESSAGING}"\n// await sendSMS(to, body)\n`
  const sees = (t: string) => { const b = blankComments(t); return b.includes(MESSAGING) && SENDERS.test(b) }
  if (!sees(live)) { console.error("  ✗ POSITIVE CONTROL FAILED — the finder no longer recognises a real sendSMS call"); process.exit(1) }
  if (sees(prose)) { console.error("  ✗ CONTROL FAILED — a commented-out sendSMS is still being counted as code"); process.exit(1) }
  console.log("  ✓ positive control · a real sendSMS call is still caught, a commented one is not")
}

console.log("\n[1 · every file touching the low-level senders is on the reviewed allowlist]")
const unreviewed = importers.filter((f) => !(f in ALLOWLIST))
for (const f of importers) {
  const entry = ALLOWLIST[f]
  check(`${f} — ${entry ? entry.cls : "UNREVIEWED"}`, !!entry, entry ? undefined : "NEW ungoverned egress — route through lib/providers/dispatch.ts or get it reviewed")
}
check("no NEW ungoverned-egress importer (the surface can only shrink)", unreviewed.length === 0, unreviewed.join(", "))

console.log("\n[2 · the gate exists and the allowlist is honest]")
check("the single gate (lib/providers/dispatch.ts) is present + classified as the gate",
  ALLOWLIST["lib/providers/dispatch.ts"]?.cls === "gate" && importers.includes("lib/providers/dispatch.ts"))
const knownGaps = Object.entries(ALLOWLIST).filter(([, v]) => v.cls === "known-gap").map(([f]) => f)
check("every allowlisted file is actually still an importer (no stale allowlist entry)",
  Object.keys(ALLOWLIST).every((f) => importers.includes(f)),
  Object.keys(ALLOWLIST).filter((f) => !importers.includes(f)).join(", "))
check("ZERO known-gap consumer sends remain — every client send is routed through the gate",
  knownGaps.length === 0, knownGaps.join(", "))

console.log(`\n  ℹ ${importers.length} files touch the senders · ${knownGaps.length} KNOWN-GAP (route-through-dispatch TODOs):`)
for (const g of knownGaps) console.log(`     - ${g}`)

// ── 3. SOCIAL PUBLISH — the other consumer-reaching primitive — only from approval-gated chokepoints ──
console.log("\n[3 · the social-publish primitive is only reached from an approval-gated chokepoint]")
const SOCIAL_MODULE = "@/lib/social/publisher"
const SOCIAL_PRIMITIVE = /\bpublishToSocialPlatform\b/
const SOCIAL_ALLOWLIST: Record<string, string> = {
  "app/api/cron/publish-social-posts/route.ts": "approval-gated — publishes ONLY social_posts with approval_status='approved'",
  "app/actions/superadmin/platform-social.ts": "approval-gated — publishes ONLY platform_social_drafts with status='approved' to the COMPANY'S OWN connected channels (platform-scope creds, marketing WRITE gate, real permalink recorded or refuses to mark posted; audited)",
}
const socialCallers = files
  .map((abs) => ({ abs, src: readFileSync(abs, "utf8") }))
  .filter(({ abs, src }) => !abs.endsWith("lib/social/publisher.ts") && src.includes(SOCIAL_MODULE) && SOCIAL_PRIMITIVE.test(src))
  .map(({ abs }) => relative(root, abs).replace(/\\/g, "/"))
for (const f of socialCallers) {
  check(`${f} — ${SOCIAL_ALLOWLIST[f] ? "approval-gated" : "UNREVIEWED"}`, f in SOCIAL_ALLOWLIST,
    SOCIAL_ALLOWLIST[f] ? undefined : "NEW direct social publish — must publish only approved posts or be reviewed")
}
check("no NEW direct social-publish caller (broadcast egress stays approval-gated)",
  socialCallers.every((f) => f in SOCIAL_ALLOWLIST), socialCallers.filter((f) => !(f in SOCIAL_ALLOWLIST)).join(", "))

// ── 4. NO BACKDOOR — the gate cannot be told to skip consent ──
console.log("\n[4 · the gate has no consent-skip backdoor]")
const gateSrc = readFileSync(join(root, "lib/providers/dispatch.ts"), "utf8")
const BACKDOOR = /\b(skipSuppression|skipConsent|skipCompliance|bypassGate|bypassConsent|forceSend|ignoreSuppression|disableGate|skipGate)\b/
const m = gateSrc.match(BACKDOOR)
check("lib/providers/dispatch.ts exposes NO consent-skip flag (no force/bypass/skip-suppression backdoor)",
  m === null, m ? `found '${m[0]}'` : undefined)

// ── 5. NO CONNECTOR BYPASS — a consumer message must not go via a raw messaging-connector call ──
console.log("\n[5 · no consumer send via a raw messaging-connector (bypassing the consent gate)]")
// WAVE 70B (owner: "if there is an sdk option, we should use that"): six of
// these files' Twilio egress moved from raw callConnector to the official
// `twilio` SDK behind lib/providers/twilio/client.ts (lib/voice/twilio-tenancy.ts,
// twilio-voice.ts, twilio-outbound.ts, number-provisioning.ts, warm-transfer.ts,
// call-recording.ts) - same admin/dial calls, same gate stack running BEFORE
// them, different transport. A detector keyed only to callConnector would stop
// seeing these files and silently shrink this guard's coverage (CLAUDE.md #2:
// a count that moves is the finding - this is a transport swap, not a removed
// capability), so the detector recognizes BOTH shapes.
const CONNECTOR_SEND = /callConnector[\s\S]{0,300}connector:\s*["'](twilio|telnyx|bandwidth|sendgrid)["']/
// Matches BOTH a static import ("from '...'") and this file's usual dynamic
// import ("await import('...')") — every one of the six migrated call sites
// uses the dynamic form (imported inline, right where the old callConnector
// call used to sit).
const TWILIO_SDK_SEND = /(?:from\s+["']|import\(\s*["'])@\/lib\/providers\/twilio\/client["']/
const isConnectorSend = (src: string) => CONNECTOR_SEND.test(src) || TWILIO_SDK_SEND.test(src)

// POSITIVE CONTROL - the SDK-adapter detector fires on a real import (both
// shapes) and stays quiet on the same text commented out.
{
  const live = `const { placeCall } = await import("@/lib/providers/twilio/client")\n`
  const prose = `// const { placeCall } = await import("@/lib/providers/twilio/client")\n`
  const sees = (t: string) => TWILIO_SDK_SEND.test(blankComments(t))
  if (!sees(live)) { console.error("  FAILED POSITIVE CONTROL - the Twilio SDK-adapter detector no longer recognises a real import"); process.exit(1) }
  if (sees(prose)) { console.error("  FAILED CONTROL - a commented-out Twilio SDK import is still being counted as code"); process.exit(1) }
  console.log("  ✓ positive control - a real Twilio SDK adapter import is caught, a commented one is not")
}
const CONNECTOR_ALLOWLIST: Record<string, string> = {
  "lib/providers/messaging/index.ts":      "the provider layer (called BY dispatch.ts, behind the gate)",
  "lib/providers/messaging/sms-adapters.ts": "the provider adapters (behind the gate)",
  "lib/showings/dispatchers.ts":           "agent-to-agent showing coordination (B2B, no consumer contact)",
  "lib/onboarding/integration-tester.ts":  "onboarding self-test send (the agent tests their OWN integration, not a consumer)",
  "app/actions/phone-provisioning.ts":     "Twilio number provisioning (admin API, not a message)",
  // Wave 159 · round QZ · lane TW — the same module also holds Twilio CONNECT (an agent's / team's / brokerage's own Twilio account,
  // reached with the platform token): two READ-ONLY admin calls and nothing else — IncomingPhoneNumbers?PhoneNumber= (is the chosen
  // sender number really in the connected account) and GET Messaging Services → Compliance/Usa2p (the A2P campaign status shown and
  // enforced before any text).
  "lib/voice/twilio-tenancy.ts":           "Twilio SUBACCOUNT administration (creates per-tenant subaccounts; admin API, not a message) and Twilio CONNECT administration (wave 159 lane TW) — READ-ONLY admin GETs on a connected account: IncomingPhoneNumbers lookup (the sender number is in that account) and Messaging Services, their PhoneNumbers and Compliance/Usa2p (the A2P campaign of the service that holds the sender number). Never a message; texts go through dispatchSms behind the gate",
  // bindNumberToTwilioLane moved verbatim from lib/voice/twilio-voice.ts (wave 157, lane 157P); the review moves with the call.
  "lib/voice/inbound-number-binding.ts":    "Twilio number VoiceUrl binding for the AI reception lane (admin API config write, not a message)",
  "app/actions/superadmin/platform-reception.ts": "PLATFORM line VoiceUrl binding (master-account admin API config write, not a message)",
  "lib/voice/twilio-outbound.ts":           "outbound AI voice dial — the ONE pre-dial gate stack (lib/voice/outbound-call-gates.ts: autonomy → suppression incl. contact_suppression_list → TCPA chokepoint → de-conflict → vendor budget) runs to completion BEFORE the Twilio request; a refusal short-circuits and never dials",
  "app/api/voice/relay/plan/route.ts":      "live-call transfer redirect (call-control REST on an ALREADY-GATED in-progress call; secret-gated endpoint, not a message)",
  "lib/voice/a2p-registration.ts":          "A2P 10DLC carrier registration (TrustHub/Messaging admin APIs — compliance filings, not messages)",
  "lib/voice/number-port-in.ts":            "number PORT-IN (wave 83D) — Twilio Porting ADMIN API only (Portability check, PortIn create/fetch, the utility-bill Documents upload); session finance-admin gated + plan-allowance gated; Twilio itself e-mails the LOA to the signer the tenant names; never a message from us",
  "app/api/voice/twilio/intelligence/route.ts": "Conversational Intelligence transcript/operator READS (GET-only merge onto the call ledger, not a message)",
  "lib/platform/go-live-readiness.ts":      "go-live readiness probes (read-only GET reachability checks per vendor — never a message)",
  "lib/voice/warm-transfer.ts":             "warm-bridge agent leg (call-control dial to the AGENT on an already-gated live call — a bridge, not a consumer message)",
  "app/api/voice/twilio/whisper/route.ts":  "warm-bridge caller redirect (call-control on the SAME already-gated live call; token-gated endpoints we author ourselves)",
  "lib/kernel/email-deliverability.ts":     "SendGrid domain-authentication READ (GET /v3/whitelabel/domains) — wave 139 (139B) moved this probe from a RAW fetch (invisible to this guard) onto the connector gateway; read-only posture check, never a message",
  "lib/platform/provider-posture.ts":       "provider fleet posture sweeps (round 24) — READ-ONLY GETs: Twilio subaccount status/number lists/usage records + SendGrid domain-auth/suppressions; superadmin 'providers'-gated + audited; never a message",
  "lib/voice/number-provisioning.ts":       "shared number search/purchase/webhook-bind pipeline (round 26) — Twilio ADMIN API only (AvailablePhoneNumbers search, IncomingPhoneNumbers purchase, VoiceUrl/SmsUrl binding); one implementation for the tenant action and the staff fleet console (providers+write gated, audited, type-the-number release confirm); never a message",
  "lib/voice/call-recording.ts":            "call RECORDING control on an already-connected call — POST /Calls/<sid>/Recordings.json, which starts a Recording resource against a live call and sends nothing to anyone. Reached only from the inbound answer path, where `<Gather>` cannot carry a record attribute and `<Record>` would replace the conversation instead of capturing it; the outbound lane arms recording at dial time behind twilio-outbound.ts's gate stack instead. Recording is per-brokerage opt-in and the spoken disclosure is flipped in the same breath (lib/communication/call-disclosures.ts), so the callee is told before it starts. A failure returns honestly — the call is simply NOT recorded — rather than being reported as success.",
}
const connectorSenders = files
  .map((abs) => ({ abs, src: readFileSync(abs, "utf8") }))
  .filter(({ src }) => isConnectorSend(src))
  .map(({ abs }) => relative(root, abs).replace(/\\/g, "/"))
for (const f of connectorSenders) {
  check(`${f} — ${CONNECTOR_ALLOWLIST[f] ? "reviewed" : "UNREVIEWED"}`, f in CONNECTOR_ALLOWLIST,
    CONNECTOR_ALLOWLIST[f] ? undefined : "consumer message via raw connector — route through dispatchSms/dispatchEmail (the gate)")
}
check("no consumer message bypasses the gate via a raw messaging-connector",
  connectorSenders.every((f) => f in CONNECTOR_ALLOWLIST), connectorSenders.filter((f) => !(f in CONNECTOR_ALLOWLIST)).join(", "))

console.log("\n──────────────────────────────────────────────────")
console.log(` RESULT: ${passed} passed, ${failed} failed`)
if (failed > 0) { console.log(" ✗ Failures:"); for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
console.log(` ✅ EGRESS_SEND_GUARD_PASS — no ungoverned egress across email/SMS/voice + social; ${importers.length} sender files reviewed, ${socialCallers.length} social-publish chokepoint(s) approval-gated, gate has no backdoor`)
