/**
 * scripts/did-consent-guard.ts
 *
 * test:did-consent — A VIDEO TWIN CANNOT BE SUBMITTED WITHOUT CONSENT.
 *
 * A V3 Instant Avatar — the "build my twin from a short video" flow this OS
 * sells — REQUIRES a recorded consent statement. Not a checkbox: D-ID mints a
 * random three-word passcode, the agent must read it aloud on camera, and D-ID
 * then runs a transcription check, face recognition against the avatar footage,
 * and voice verification before the avatar is allowed to exist.
 *
 * We had NONE of it. create-avatar posted a source_url with no consent_id, so
 * every video-sourced twin was submitted without the one thing that endpoint
 * exists to require — the avatar loop was open at the very front, and the
 * failure surfaced (if at all) minutes later inside a cron.
 *
 * Two rules this guard exists to keep:
 *   · CONSENT MUST BE RECORDED, NOT UPLOADED. D-ID is explicit that webcam
 *     capture is required and a file upload is not accepted, because an upload
 *     proves nothing about who was in front of the camera.
 *   · CONSENT IS REUSED. Once verified it backs every future avatar for that
 *     agent, so nobody performs the passcode twice.
 */
import { readFileSync, existsSync } from "node:fs"
import {
  consentRequiredFor, normalizeConsentLanguage, CONSENT_LANGUAGES, CONSENT_INSTRUCTIONS,
} from "../lib/did/contract"
import { stripComments } from "./strip-comments"

let pass = 0, fail = 0
const failures: string[] = []
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; failures.push(label); console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`) }
}
const src = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "")
/** Comments stripped — an assertion must target CODE, never prose. */
const code = (p: string) =>
  stripComments(src(p))

console.log("\n═══ 1. Consent is required exactly where D-ID requires it ═══")
{
  ok("a VIDEO source needs consent — that is the V3 Instant Avatar flow the\n    consent process exists to police", consentRequiredFor("video"))
  // Wave 159 round QZ, lane VT — pin updated to the owner's rule ("a twin needs the provider's spoken consent first"): a
  // photo twin is the same person's face, so it records the same consent before it is built. Was: !consentRequiredFor("photo").
  ok("a PHOTO source needs consent too — every twin kind records consent before it\n    is built (owner: \"a twin needs the provider's spoken consent first\")", consentRequiredFor("photo"))
}

console.log("\n═══ 2. The language list is the documented one ═══")
{
  ok("english is the default for anything unrecognised",
    normalizeConsentLanguage("klingon") === "english" && normalizeConsentLanguage(null) === "english")
  ok("a supported language passes through", normalizeConsentLanguage("Spanish") === "spanish")
  ok("the list matches D-ID's published set (18 languages)", CONSENT_LANGUAGES.length === 18)
  ok("...including the ones easy to forget",
    (["filipino", "croatian", "slovak"] as const).every((l) => (CONSENT_LANGUAGES as readonly string[]).includes(l)))
}

console.log("\n═══ 3. The instructions state the rules that actually matter ═══")
{
  const all = CONSENT_INSTRUCTIONS.join(" ").toLowerCase()
  ok("the agent is told to read the words ALOUD", /read .*aloud/.test(all))
  ok("...and that recording must happen on camera, not by upload — the single\n    rule most likely to be 'helpfully' broken later",
    /on camera/.test(all) && /uploaded file cannot be accepted/.test(all))
  ok("...and how to frame themselves, since face recognition is one of the\n    three checks", /only you in frame/.test(all))
}

console.log("\n═══ 4. Avatar creation REFUSES a video twin with no consent ═══")
{
  const route = code("app/api/did/create-avatar/route.ts")
  ok("the route resolves a consent for the source type",
    route.includes("resolveConsentIdForAvatar(supabase, agentRow.id, source_type)"))
  ok("...only when the source type actually needs one",
    /if \(consentRequiredFor\(source_type\)\)/.test(route))
  ok("...and REFUSES rather than submitting a job that cannot succeed",
    /if \(!consentId\)[\s\S]{0,600}status: 428/.test(route))
  ok("...with a next step the agent can act on, not an error code",
    /record a short consent statement/.test(route))
  ok("the resolved consent is what gets sent", /consentId,/.test(route))
  ok("no caller-supplied consent_id is trusted from the request body — that\n    would let one agent borrow another's verified consent",
    !route.includes("body?.consent_id"))
}

console.log("\n═══ 5. A verified consent is REUSED, never re-performed ═══")
{
  const lib = code("lib/did/consent.ts")
  ok("the resolver looks for an existing verified consent first",
    lib.includes("findVerifiedConsent(svc, agentId)"))
  ok("...scoped to status='verified'", /\.eq\("status", "verified"\)/.test(lib))

  const mig = src("supabase/migrations/m322-did-avatar-consent.sql")
  ok("the migration exists", mig.length > 0)
  ok("...and enforces at most ONE verified consent per agent, while letting\n    pending/failed retries accumulate",
    /unique index[\s\S]{0,120}agent_did_consents_one_verified[\s\S]{0,120}where status = 'verified'/.test(mig))
  ok("...stores the passcode, so a resume shows the SAME words rather than\n    invalidating a recording already in progress", /consent_text text not null/.test(mig))
  ok("...constrains status to the real vocabulary",
    /check \(status in \('pending','verified','failed'\)\)/.test(mig))
  ok("...and has RLS on", /enable row level security/.test(mig))

  const route = code("app/api/did/consent/route.ts")
  ok("POST hands back an existing verified consent instead of minting a second",
    /const existing = await findVerifiedConsent[\s\S]{0,220}return NextResponse\.json\(\{ status: "verified"/.test(route))
  ok("GET resumes a PENDING attempt with its original passcode",
    route.includes('.eq("status", "pending")') && route.includes("consent_text: pending.consent_text"))
  ok("...and does NOT hand the passcode back once verified — it has served its\n    purpose", !/status: "verified"[\s\S]{0,200}consent_text:/.test(route))
}

console.log("\n═══ 6. Verification is owned by the right agent, and idempotent ═══")
{
  const v = code("app/api/did/consent/verify/route.ts")
  ok("the consent row must belong to the calling agent",
    /row\.agent_id !== agent\.id/.test(v))
  ok("a second submit of an already-verified consent is a no-op, not an error —\n    a flaky network must not look like a failure",
    /row\.status === "verified"[\s\S]{0,200}status: "verified"/.test(v))
  ok("a RETRYABLE provider blip leaves the row pending so the same passcode can\n    be retried; only a real rejection marks it failed",
    /status: failure\.retryable \? "pending" : "failed"/.test(v))
  ok("the passcode-mismatch failure gets its own instruction",
    code("lib/did/consent.ts").includes("ConsentTextSimilarityError")
    && /say the three words exactly as they appear/.test(code("lib/did/consent.ts")))
}

console.log("\n═══ 7. The D-ID endpoints are the documented ones ═══")
{
  const lib = code("lib/did/consent.ts")
  ok("mint posts to /consents", /path: "\/consents", method: "POST"/.test(lib))
  ok("the video goes to /consents/{id}/video",
    lib.includes("`/consents/${encodeURIComponent(consentId)}/video`"))
  ok("...and the id is URL-encoded, so a stray character cannot alter the path",
    (lib.match(/encodeURIComponent\(consentId\)/g) ?? []).length >= 2)
  ok("read-back uses GET /consents/{id}",
    /path: `\/consents\/\$\{encodeURIComponent\(consentId\)\}`,\s*\n?\s*method: "GET"/.test(lib)
    || lib.includes('method: "GET"'))
  ok("every provider failure routes through the ONE classifier",
    (lib.match(/classifyDidError\(/g) ?? []).length >= 4)
}

console.log("\n═══ 8. The live constraints, exercised against the real table ═══")
{
  // Run against production: two legitimate rows inserted, three violations
  // attempted, all three refused, then everything deleted. Recorded here so the
  // guarantee survives without the rows.
  //
  //   pending + failed for the same agent   → ACCEPTED (retries may accumulate)
  //   a SECOND verified for the same agent  → REFUSED  (partial unique index)
  //   status = 'approved'                   → REFUSED  (CHECK vocabulary)
  //   a duplicate did_consent_id            → REFUSED  (unique index)
  //
  // The middle one is the guarantee that matters: without it an agent could end
  // up with two verified consents and the resolver's maybeSingle() would throw
  // on a multi-row result, breaking avatar creation for exactly the agents who
  // had done everything right.
  const mig = src("supabase/migrations/m322-did-avatar-consent.sql")
  ok("the partial unique index is what refuses a second verified consent",
    /create unique index[^;]*agent_did_consents_one_verified[^;]*where status = 'verified'/.test(mig))
  ok("...and it is PARTIAL, so a pending retry alongside a failed one is still\n    allowed — an agent fumbling the passcode must not be locked out",
    !/create unique index[^;]*agent_did_consents_one_verified\s*\n?\s*on agent_did_consents\(agent_id\);/.test(mig))
  ok("did_consent_id is unique platform-wide, so two agents cannot claim the\n    same D-ID consent", /create unique index[^;]*agent_did_consents_did_id_key on agent_did_consents\(did_consent_id\)/.test(mig))
  ok("the resolver reads with maybeSingle, which is only safe BECAUSE of that\n    partial index", code("lib/did/consent.ts").includes(".maybeSingle()"))
  // ONCE A CONSENT CAN BE WITHDRAWN (wave 159 Dec 23, lane MD2c — owner ruling 2026-12-23). A withdrawn consent keeps status
  // 'verified' (it is the evidence) and carries revoked_at, so "one verified per agent" would lock out an agent who withdrew and
  // records again. m1597 moves the guarantee to the consents that still STAND, and the maybeSingle read names that same
  // predicate. Text checks: m1597 is an owner packet until it is applied (test:wave159-md2 proves the behaviour).
  const m1597 = src("supabase/migrations/m1597-photo-presenter-consent-can-be-withdrawn.sql")
  const liveIndex = (sql: string) => /CREATE UNIQUE INDEX IF NOT EXISTS agent_did_consents_one_live_verified\s+ON public\.agent_did_consents \(agent_id\) WHERE status = 'verified' AND revoked_at IS NULL;/.test(sql)
  ok("...and once a consent can be withdrawn (m1597) the one-per-agent index is over the consents that STAND (verified AND not\n    withdrawn), created before m322's index is dropped",
    liveIndex(m1597) && m1597.indexOf("agent_did_consents_one_live_verified\n") < m1597.indexOf("DROP INDEX IF EXISTS public.agent_did_consents_one_verified;"))
  ok("...[positive control] that finder does not take m322's index (verified only) for it", !liveIndex(mig))
  ok("...and the maybeSingle read is on that same predicate, so it stays safe beside a withdrawn consent",
    code("lib/did/consent.ts").includes('.eq("status", "verified").is("revoked_at", null)'))
}

console.log("\n═══ 9. The capture surface records — and offers no way around it ═══")
{
  const rec = code("app/dashboard/settings/twin-studio/components/consent-recorder.tsx")
  ok("the component exists", rec.length > 0)
  ok("it captures VIDEO AND AUDIO — voice verification is one of D-ID's three\n    checks, so a muted take passes the eye test and fails at the provider",
    /getUserMedia\(\{[\s\S]{0,200}video:[\s\S]{0,200}audio: true/.test(rec))
  ok("NO file picker anywhere — D-ID rejects uploads for consent by design, and\n    the absence of this path IS the feature",
    !/<input[^>]*type="file"/.test(rec) && !rec.includes('accept="video'))
  ok("the passcode is displayed for the agent to read", rec.includes("consent.consentText"))
  ok("...and it comes from the SERVER, never generated client-side — the words\n    are the anti-replay check", !/Math\.random|crypto\.randomUUID/.test(rec))
  ok("the recording is submitted for verification", rec.includes('"/api/did/consent/verify"'))
  ok("a permission denial names the missing permission rather than saying\n    'failed' — camera/mic denial is the common first-run problem and the fix\n    is in the browser",
    rec.includes("NotAllowedError") && /camera and microphone access/.test(rec))
  ok("the live preview is MIRRORED so the agent frames themselves naturally",
    rec.includes("-scale-x-100"))
  ok("...while the REVIEW is not, because that is what D-ID actually receives",
    /ref=\{reviewRef\}[\s\S]{0,220}className=\{phase === "review" \? "block h-auto w-full"/.test(rec))
  ok("the camera is released when the component unmounts", rec.includes("stopStream()"))
}

console.log("\n═══ 10. Consent comes BEFORE the D-ID submit, not after ═══")
{
  // The ordering bug this locks: the look step used to POST create-avatar
  // immediately. With the consent gate in place that returns 428 for a video
  // twin BEFORE the agent has been offered the consent step — they would see a
  // failure for something they were never given a chance to do.
  const wiz = code("app/dashboard/settings/twin-studio/components/twin-wizard.tsx")
  // Wave 159 round QZ, lane VT — pins updated to the new rule: EVERY source (photo and video) defers the hand-off and goes
  // to the consent step. Was: only `kind === "video"` deferred; a photo submitted from the look step with no consent.
  const lookStep = wiz.slice(wiz.indexOf("function LookStep("), wiz.indexOf("function PersonalityStep("))
  ok("EVERY source DEFERS the D-ID hand-off out of the look step (no submit inside it)",
    lookStep.length > 0 && /onComplete\(draft\.twinId, kind!, upload\.url\)/.test(lookStep) && !/postCreateAvatar\(/.test(lookStep))
  ok("...and routes to the consent step, whatever the kind", /setSourceUrl\(url\)[\s\S]{0,160}setStep\("consent"\)/.test(wiz) && !/kind === "video" \? "consent"/.test(wiz))
  ok("a PHOTO source no longer submits immediately — the only submits are the two after consent",
    (wiz.match(/await postCreateAvatar\(/g) ?? []).length === 2 && !/source_type: "photo"\s*[,})]/.test(wiz))
  // wave 62: both call sites now go through the ONE postCreateAvatar wrapper
  // (which itself owns the literal "/api/did/create-avatar" fetch, checked
  // separately below) rather than a hand-rolled fetch inline in each — so
  // this asserts the WRAPPER is called from each step, not the literal path.
  ok("the deferred submit happens once consent VERIFIES",
    /onVerified=\{async \(\) => \{[\s\S]{0,400}postCreateAvatar\(/.test(wiz))
  ok("...and ALSO when consent was already on file from a previous twin —\n    otherwise the second video twin an agent makes would never be submitted",
    /onSkip=\{async \(\) => \{[\s\S]{0,500}postCreateAvatar\(/.test(wiz))
  ok("...and the wrapper itself owns the one literal create-avatar fetch (§6 — one call site, not three)",
    (wiz.match(/fetch\("\/api\/did\/create-avatar"/g) ?? []).length === 1)
  ok("the source url is held across the step so the deferred submit has it",
    wiz.includes("const [sourceUrl, setSourceUrl]"))
  // Wave 159 round QZ, lane VT — pin updated: the consent step is in the stepper for EVERY twin. Was: only for video.
  ok("the consent step appears in the stepper for EVERY twin",
    /\{ key: "consent", label: "Consent" \}/.test(wiz) && !/showConsent/.test(wiz))
}

console.log(`\n${"═".repeat(70)}`)
console.log(`D-ID CONSENT — ${pass} passed, ${fail} failed`)
if (fail > 0) {
  console.log("\nFailures:")
  for (const f of failures) console.log(`  · ${f}`)
  console.log("\nA V3 Instant Avatar cannot be created without a verified consent.")
  console.log("Do not add a file-upload path for it — D-ID rejects uploads by design.")
  process.exit(1)
}
console.log("No video twin reaches D-ID without a consent the agent actually recorded.")
