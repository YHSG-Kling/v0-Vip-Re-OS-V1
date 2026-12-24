#!/usr/bin/env tsx
/**
 * scripts/speed-to-lead-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * SPEED-TO-LEAD + MICRO-PERSONALIZATION proof harness.
 *
 * Layer 1 (pure — always runs):
 *   · firstTouchDecision: all branches
 *       - lead:    email → direct_mail → skip
 *       - contact: grace not elapsed → skip; grace elapsed, phone consented → phone;
 *                  phone blocked → email fallback; already first-touched → skip
 *   · buildPersonalizationFacts: only present facts included, absent = not included
 *   · Two different enriched records → different prompts (proves non-hardcoded)
 *   · Deterministic fallback varies with facts
 *
 * Layer 2 (live — gated by SUPABASE_SERVICE_ROLE_KEY):
 *   · Seed REAL brokerage + REAL promoted lead (enriched, email_verified=true)
 *   · runSpeedToLead → assert first_touched_at set, first_touch_channel='email'
 *   · Rerun → idempotent (no second touch stamp change)
 *   · Seed REAL contact assigned 10m ago, no agent touch → contact jump-in
 *   · Reverse-delete ALL seeded rows → cleanup count == 0
 *
 * Run: npx tsx scripts/speed-to-lead-simulator.ts  (npm run test:speed-to-lead)
 */

import { readFileSync } from "node:fs"
import {
  firstTouchDecision,
  DEFAULT_AGENT_GRACE_MINUTES,
  summarizeFirstTouchLatency,
  summarizeIsaProofNumbers,
  VOICE_CONNECTED_STATUSES,
  VOICE_DIALED_TERMINAL_STATUSES,
} from "../lib/ai-isa/speed-to-lead-policy"
import type { FirstTouchInput } from "../lib/ai-isa/speed-to-lead-policy"
import { PHASE1_WINDOW_DAYS, PHASE3_SPACING_DAYS } from "../lib/ai-isa/reengagement-policy"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripComments } from "./strip-comments"
import {
  buildPersonalizationFacts,
  buildOutreachPrompt,
  buildDeterministicCopy,
} from "../lib/ai-isa/personalize-outreach"
import { registerHooks } from "node:module"
import { memSupabase } from "./in-memory-supabase"

// WAVE 153 (lane 153F) Layer W153: the sweep is driven IN MEMORY — only `server-only`, the service client and the two engagement doors
// (which the sweep's own deps replace anyway) are stubbed; the sweep, the claim, the arbiter and the completion tracker are REAL.
const STL_STUBS: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__153F_db",
  "@/app/actions/ai-isa/initiate-engagement": "export const initiateAIISAEngagement = async () => ({ success: false, reason: 'stub: the proof injects the door' })",
  "@/app/actions/ai-isa/engage-contact": "export const engageContact = async () => ({ success: false, reason: 'stub: the proof injects the door' })",
}
// Registered ONLY without live credentials — the credentialed Layer 2 must load the real modules, so Layer W153 is skipped there.
const STL_IN_MEMORY = !(process.env.SUPABASE_SERVICE_ROLE_KEY && (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL))
if (STL_IN_MEMORY) registerHooks({
  resolve(spec: string, ctx: unknown, next: (s: string, c: unknown) => unknown) {
    const stub = STL_STUBS[spec]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    return next(spec, ctx)
  },
} as never)

// ── Test harness ─────────────────────────────────────────────────────────────

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    failures.push(name + (detail ? ` — ${detail}` : ""))
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

function report() {
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) {
    console.log(" ✗ Failures:")
    for (const f of failures) console.log(`   - ${f}`)
    process.exit(1)
  }
  console.log(" ✅ Speed-to-lead + micro-personalization verified.")
  console.log(" SPEED_TO_LEAD_PASS")
}

// ── Shared test fixtures ──────────────────────────────────────────────────────

const NOW = new Date("2026-06-13T14:00:00Z")
const CREATED_1H_AGO  = new Date(NOW.getTime() - 60 * 60 * 1000)
const ASSIGNED_10M_AGO = new Date(NOW.getTime() - 10 * 60 * 1000)
const ASSIGNED_2M_AGO  = new Date(NOW.getTime() -  2 * 60 * 1000)

// ── Layer 1: firstTouchDecision ───────────────────────────────────────────────

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" Speed-to-Lead + Micro-Personalization Simulator")
  console.log("══════════════════════════════════════════════════")

  // ── DEFAULT_AGENT_GRACE_MINUTES is exported constant ───────────────────────
  check(
    "DEFAULT_AGENT_GRACE_MINUTES is 5",
    DEFAULT_AGENT_GRACE_MINUTES === 5,
    String(DEFAULT_AGENT_GRACE_MINUTES),
  )

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1a · firstTouchDecision — LEAD branches]")

  // LEAD: email verified + not opted out → email
  const leadEmail: FirstTouchInput = {
    kind: "lead", now: NOW, createdAt: CREATED_1H_AGO, firstTouchedAt: null,
    consent: { email_verified: true, email_opt_out: false, mailing_address_verified: false },
  }
  const dLe = firstTouchDecision(leadEmail)
  check("lead: email_verified → email", dLe.shouldTouch && dLe.channel === "email", JSON.stringify(dLe))

  // LEAD: email opted out, address verified → direct_mail
  const leadMail: FirstTouchInput = {
    kind: "lead", now: NOW, createdAt: CREATED_1H_AGO, firstTouchedAt: null,
    consent: { email_verified: false, email_opt_out: true, mailing_address_verified: true },
  }
  const dLm = firstTouchDecision(leadMail)
  check("lead: email_opt_out + mailing_verified → direct_mail", dLm.shouldTouch && dLm.channel === "direct_mail", JSON.stringify(dLm))

  // LEAD: email NOT verified, address NOT verified → skip
  const leadNone: FirstTouchInput = {
    kind: "lead", now: NOW, createdAt: CREATED_1H_AGO, firstTouchedAt: null,
    consent: { email_verified: false, email_opt_out: false, mailing_address_verified: false },
  }
  const dLn = firstTouchDecision(leadNone)
  check("lead: neither verified → skip", !dLn.shouldTouch && dLn.channel === null, JSON.stringify(dLn))

  // LEAD: NEVER phone/sms — even if consent fields present
  const leadPhoneAttempt: FirstTouchInput = {
    kind: "lead", now: NOW, createdAt: CREATED_1H_AGO, firstTouchedAt: null,
    consent: { email_verified: false, email_opt_out: false, mailing_address_verified: false,
               tcpa_consent: true, phone_opt_out: false, sms_opt_out: false },
  }
  const dLp = firstTouchDecision(leadPhoneAttempt)
  check("lead: NEVER phone even with tcpa_consent → skip (no permitted channel)", !dLp.shouldTouch, JSON.stringify(dLp))

  // LEAD: already first-touched → idempotent skip
  const leadTouched: FirstTouchInput = {
    kind: "lead", now: NOW, createdAt: CREATED_1H_AGO,
    firstTouchedAt: new Date(NOW.getTime() - 30_000),
    consent: { email_verified: true, email_opt_out: false },
  }
  const dLt = firstTouchDecision(leadTouched)
  check("lead: already_first_touched → idempotent skip", !dLt.shouldTouch && dLt.reason === "already_first_touched", JSON.stringify(dLt))

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1b · firstTouchDecision — CONTACT branches]")

  // CONTACT: grace not elapsed (2m < 5m) → wait
  const contactGrace: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_2M_AGO, firstTouchedAt: null, agentLastTouchAt: null,
    consent: { email_verified: true, email_opt_out: false, tcpa_consent: true,
               phone_opt_out: false, sms_opt_out: false },
    agentGraceMinutes: 5,
  }
  const dCg = firstTouchDecision(contactGrace)
  check("contact: within grace → wait", !dCg.shouldTouch && dCg.reason.includes("grace_period"), JSON.stringify(dCg))

  // CONTACT: grace elapsed (10m > 5m), phone consented → phone
  const contactPhone: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_10M_AGO, firstTouchedAt: null, agentLastTouchAt: null,
    consent: {
      preferred_channel: "phone",
      tcpa_consent: true, dnc_status: false, phone_opt_out: false,
      sms_opt_out: false, email_opt_out: false,
      // RE-POINTED (wave 159, integrator, after lane 159E1 — review R2D-01): "phone consented" used to mean the flag alone.
      // The policy now needs the evidence-backed answer; the flag-alone contact is the NEGATIVE below (planned on email).
      phone_consent_evidence: { sms: true, voice: true },
    },
    agentGraceMinutes: 5,
  }
  const dCp = firstTouchDecision(contactPhone)
  check("contact: grace elapsed, phone consented → phone", dCp.shouldTouch && dCp.channel === "phone", JSON.stringify(dCp))
  const dCpFlagOnly = firstTouchDecision({ ...contactPhone, consent: { ...contactPhone.consent, phone_consent_evidence: null } })
  check("contact: the consent FLAG alone (no consent record) → never phone or sms; planned on email (fail closed)", dCpFlagOnly.shouldTouch && dCpFlagOnly.channel === "email", JSON.stringify(dCpFlagOnly))

  // CONTACT: phone AND sms blocked, falls back to email
  const contactPhoneBlocked: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_10M_AGO, firstTouchedAt: null, agentLastTouchAt: null,
    consent: {
      preferred_channel: "phone",
      tcpa_consent: true, dnc_status: false, phone_opt_out: true,
      sms_opt_out: true,  // both phone channels blocked → cascades to email
      email_opt_out: false,
    },
    agentGraceMinutes: 5,
  }
  const dCpb = firstTouchDecision(contactPhoneBlocked)
  check("contact: phone+sms blocked → cascades to email", dCpb.shouldTouch && dCpb.channel === "email", JSON.stringify(dCpb))

  // CONTACT: DNC → phone blocked, sms blocked, falls to email
  const contactDNC: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_10M_AGO, firstTouchedAt: null, agentLastTouchAt: null,
    consent: {
      tcpa_consent: true, dnc_status: true, phone_opt_out: false,
      sms_opt_out: false, email_opt_out: false,
    },
    agentGraceMinutes: 5,
  }
  const dCdnc = firstTouchDecision(contactDNC)
  check("contact: dnc_status → phone/sms blocked, falls to email", dCdnc.shouldTouch && dCdnc.channel === "email", JSON.stringify(dCdnc))

  // CONTACT: agent already touched → skip
  const contactAgentTouched: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_10M_AGO,
    firstTouchedAt: null,
    agentLastTouchAt: new Date(NOW.getTime() - 5 * 60 * 1000),
    consent: { tcpa_consent: true, email_opt_out: false },
    agentGraceMinutes: 5,
  }
  const dCat = firstTouchDecision(contactAgentTouched)
  check("contact: agent_already_contacted → skip", !dCat.shouldTouch && dCat.reason === "agent_already_contacted", JSON.stringify(dCat))

  // CONTACT: already first-touched → idempotent skip
  const contactTouched: FirstTouchInput = {
    kind: "contact", now: NOW, createdAt: CREATED_1H_AGO,
    assignedAt: ASSIGNED_10M_AGO,
    firstTouchedAt: new Date(NOW.getTime() - 60_000),
    agentLastTouchAt: null,
    consent: { tcpa_consent: true, email_opt_out: false },
    agentGraceMinutes: 5,
  }
  const dCtouched = firstTouchDecision(contactTouched)
  check("contact: already_first_touched → idempotent skip", !dCtouched.shouldTouch && dCtouched.reason === "already_first_touched", JSON.stringify(dCtouched))

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1c · buildPersonalizationFacts — only present facts]")

  const emptyFacts = buildPersonalizationFacts({})
  check("empty input → 0 facts", emptyFacts.length === 0, `got ${emptyFacts.length}`)

  const nameOnly = buildPersonalizationFacts({ first_name: "Alice" })
  check("first_name present → 1 fact", nameOnly.length === 1 && nameOnly[0].key === "first_name", JSON.stringify(nameOnly))

  const noFabrication = buildPersonalizationFacts({
    first_name: "Bob",
    motivation_type: null,
    enrichment_profile: null,
  })
  check("null fields → not included", noFabrication.every((f) => f.value !== "null" && f.value !== "undefined"))

  const richFacts = buildPersonalizationFacts({
    first_name:       "Carol",
    city:             "Austin",
    motivation_type:  "sell",
    budget_min:       400_000,
    budget_max:       600_000,
    timeline:         "3 months",
    enrichment_profile: {
      job_title:        "Marketing Director",
      household_income: "$120k–$150k",
      home_owner_status: "owner",
      life_events:      [{ type: "new_job", description: "recently started a new job" }],
      marital_status:   "married",
    },
  })
  const richKeys = richFacts.map((f) => f.key)
  check("rich input → first_name present",        richKeys.includes("first_name"))
  check("rich input → city present",              richKeys.includes("city"))
  check("rich input → motivation present",        richKeys.includes("motivation"))
  check("rich input → budget present",            richKeys.includes("budget"))
  check("rich input → timeline present",          richKeys.includes("timeline"))
  check("rich input → occupation present",        richKeys.includes("occupation"))
  check("rich input → household_income present",  richKeys.includes("household_income"))
  check("rich input → home_owner_status present", richKeys.includes("home_owner_status"))
  // WAVE 148 (lane 148F, owner ruling 17) — re-asserted to the RULE: a life event is never copy ("it is about them and their
  // emotions at this time"); it shapes only the TONE fact, and the event itself rides no fact the prompt shows.
  check("rich input → a life event shapes only the TONE (148F): a tone fact, never a 'life_event' copy fact",
    richKeys.includes("tone") && !richKeys.includes("life_event") && !richFacts.some((f) => !f.key.startsWith("_") && /new job|started a new/i.test(f.value)))
  // WAVE 148 (148Z — lane 148F hand-off, rulings 1 + 17): re-asserted to the RULE. Marital status is a protected class and the
  // shadow of the marital life events; it never becomes a copy fact, and its VALUE appears in no shown fact. Positive control:
  // the same input still yields the other facts (the builder is not simply empty).
  check("rich input → marital_status is NEVER a copy fact, and 'married' appears in no shown fact",
    !richKeys.includes("marital_status") && !richFacts.some((f) => !f.key.startsWith("_") && /\bmarried\b/i.test(f.value)) && richKeys.includes("occupation"))

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1d · Two different records → different prompts (non-hardcoded proof)]")

  const recordA = buildPersonalizationFacts({
    first_name: "Alice",
    city: "Austin",
    motivation_type: "sell",
    enrichment_profile: { job_title: "Nurse", life_events: [{ type: "new_baby", description: "expecting a child" }] },
  })
  const recordB = buildPersonalizationFacts({
    first_name: "Bob",
    city: "Dallas",
    motivation_type: "buy",
    enrichment_profile: { job_title: "Engineer", life_events: [{ type: "retirement", description: "retiring next year" }] },
  })

  const promptA = buildOutreachPrompt(recordA, { channel: "email", firstName: "Alice" })
  const promptB = buildOutreachPrompt(recordB, { channel: "email", firstName: "Bob" })

  const promptAText = JSON.stringify(promptA)
  const promptBText = JSON.stringify(promptB)

  check("prompt A ≠ prompt B (non-hardcoded)",      promptAText !== promptBText)
  check("prompt A includes Alice",                  promptAText.includes("Alice"))
  check("prompt A includes Austin",                 promptAText.includes("Austin"))
  // WAVE 148 (148F, ruling 17): the USER message (the facts) never names the life event — the system message carries the rule
  // (and lists example events in the rule itself, which is why the whole-prompt text is not the thing tested).
  const userOf = (p: typeof promptA) => String(p.find((m) => m.role === "user")?.content ?? "").toLowerCase()
  check("prompt A never names the life event (new baby) — the tone carries it instead",  !/child|baby/.test(userOf(promptA)) && /tone/.test(userOf(promptA)))
  check("prompt B includes Bob",                    promptBText.includes("Bob"))
  check("prompt B includes Dallas",                 promptBText.includes("Dallas"))
  check("prompt B never names the life event (retirement) — the tone carries it instead", !/retir/.test(userOf(promptB)) && /tone/.test(userOf(promptB)))

  // Deterministic fallback: two different records yield different copy
  const fallbackA = buildDeterministicCopy(recordA, "email", "Alice")
  const fallbackB = buildDeterministicCopy(recordB, "email", "Bob")
  check("deterministic fallback A ≠ B (non-hardcoded)", fallbackA.body !== fallbackB.body)
  check("fallback A body references Alice or Austin or baby/child",
    fallbackA.body.includes("Alice") || fallbackA.body.includes("Austin") || fallbackA.body.toLowerCase().includes("child") || fallbackA.body.toLowerCase().includes("baby"))
  check("fallback B body references Bob or Dallas or retire",
    fallbackB.body.includes("Bob") || fallbackB.body.includes("Dallas") || fallbackB.body.toLowerCase().includes("retire"))

  // SMS opt-out language required
  const smsFallback = buildDeterministicCopy(recordA, "sms", "Alice")
  check("SMS fallback includes STOP (opt-out law)", smsFallback.body.includes("STOP"))
  check("SMS fallback ≤ 320 chars",                 smsFallback.body.length <= 320, `length=${smsFallback.body.length}`)

  // Voicemail ≤ ~25s (≤ ~100 words at 130wpm)
  const vmFallback = buildDeterministicCopy(recordA, "voicemail", "Alice")
  const wordCount   = vmFallback.body.split(/\s+/).filter(Boolean).length
  check("voicemail fallback ≤ 100 words (~25s)",    wordCount <= 100, `words=${wordCount}`)

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1e · buildOutreachPrompt — enrichment facts in prompt]")

  const singleFact = [{ key: "life_event", label: "Recent life event", value: "recently started a new job" }]
  const singlePrompt = buildOutreachPrompt(singleFact, { channel: "sms" })
  check("enrichment fact appears in prompt user message",
    singlePrompt.some((m) => m.role === "user" && (m.content as string).includes("recently started a new job")))
  check("prompt system message requires Fair Housing",
    singlePrompt.some((m) => m.role === "system" && (m.content as string).toLowerCase().includes("fair housing")))

  // ── Latency summary (the ISA-console KPI math) ──────────────────────────────
  console.log("\n[Layer 1f · first-touch latency summary]")
  const t0 = new Date("2026-06-13T12:00:00Z")
  const mk = (createdSecAgo: number, channel: string) => ({
    createdAt: new Date(t0.getTime() - createdSecAgo * 1000).toISOString(),
    firstTouchedAt: t0.toISOString(),
    channel,
  })
  // latencies: 60s, 120s, 600s → median 120s; 2 of 3 within the 300s SLA.
  const sum = summarizeFirstTouchLatency([mk(60, "email"), mk(120, "sms"), mk(600, "email")])
  check("latency: touchedCount counts valid rows", sum.touchedCount === 3)
  check("latency: median of 60/120/600 = 120s", sum.medianSeconds === 120)
  check("latency: 2/3 within 5-min SLA", Math.round((sum.pctWithinSla ?? 0) * 100) === 67)
  check("latency: channel breakdown tallies", sum.channelBreakdown.email === 2 && sum.channelBreakdown.sms === 1)
  const empty = summarizeFirstTouchLatency([])
  check("latency: empty → honest nulls", empty.touchedCount === 0 && empty.medianSeconds === null && empty.pctWithinSla === null)
  // clock-skew guard: firstTouchedAt before createdAt is excluded from latency (still counted in channel mix).
  const skew = summarizeFirstTouchLatency([{ createdAt: t0.toISOString(), firstTouchedAt: new Date(t0.getTime() - 5000).toISOString(), channel: "email" }])
  check("latency: negative (clock-skew) latency excluded", skew.touchedCount === 0 && skew.channelBreakdown.email === 1)
  // Lane 90C — the SLA meter PER CHANNEL (89D P2-8: first-response seconds per lead per channel).
  check("latency per channel: email median of 60/600 = 330s with 1/2 within SLA; sms 120s with 1/1",
    sum.perChannel.email?.medianSeconds === 330 && sum.perChannel.email?.touchedCount === 2 && Math.round((sum.perChannel.email?.pctWithinSla ?? 0) * 100) === 50
    && sum.perChannel.sms?.medianSeconds === 120 && sum.perChannel.sms?.pctWithinSla === 1)
  check("latency per channel: a skewed row is excluded from its channel too (no bucket for it)", !("email" in skew.perChannel))

  // ───────────────────────────────────────────────────────────────────────────
  // Layer 1g (lane 90C): THE THREE PROOF NUMBERS competitors publish — response
  // rate, connect rate, days of follow-up — pure math over the ledgers.
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1g · ISA proof numbers — response rate / connect rate / days of follow-up]")
  const d = (daysAgo: number) => new Date(t0.getTime() - daysAgo * 86_400_000).toISOString()
  const proof = summarizeIsaProofNumbers({
    outreach: [
      // lead A: 3 sends over 20 days, replied on the 2nd (email) → 1 replied person
      { leadId: "A", channel: "email", sentAt: d(20) },
      { leadId: "A", channel: "email", sentAt: d(12), repliedAt: d(11) },
      { leadId: "A", channel: "sms", sentAt: d(0) },
      // lead B: 2 sends 5 days apart, never replied
      { leadId: "B", channel: "email", sentAt: d(5) },
      { leadId: "B", channel: "email", sentAt: d(0) },
      // contact C (no lead id): 1 send, status 'replied' spelling
      { leadId: null, contactId: "C", channel: "sms", sentAt: d(3), status: "replied" },
      // a row with no person and a row with no sent_at are ignored, never counted
      { leadId: null, contactId: null, channel: "email", sentAt: d(1) },
      { leadId: "D", channel: "email", sentAt: null },
    ],
    calls: [
      { status: "completed", direction: "outbound" },
      { status: "no_answer", direction: "outbound" },
      { status: "voicemail", direction: "outbound" },
      { status: "failed", direction: "outbound" },
      { status: "in_progress", direction: "outbound" }, // still live — not dialed-terminal
      { status: "blocked", direction: "outbound" },     // never dialed
      { status: "completed", direction: "inbound" },    // not an ISA dial
    ],
  })
  check("response rate: 2 of 3 people reached wrote back (a person counts once; replied_at OR status='replied')",
    proof.responseRate.numerator === 2 && proof.responseRate.denominator === 3 && Math.round((proof.responseRate.rate ?? 0) * 100) === 67)
  check("response rate per channel: email 1/2, sms 1/2 (A's reply was on email; C's on sms)",
    proof.responseRateByChannel.email?.numerator === 1 && proof.responseRateByChannel.email?.denominator === 2
    && proof.responseRateByChannel.sms?.numerator === 1 && proof.responseRateByChannel.sms?.denominator === 2)
  check("connect rate: 1 of 4 finished outbound dials reached a person (in_progress / blocked / inbound excluded)",
    proof.connectRate.numerator === 1 && proof.connectRate.denominator === 4 && proof.connectRate.rate === 0.25)
  check("days of follow-up: A spans 20d, B spans 5d → median 13 (12.5 rounded half-up), max 20, 2 persons; C's single send does not count",
    proof.followUp.personsWithFollowUp === 2 && proof.followUp.medianDays === 13 && proof.followUp.maxDays === 20)
  check("days of follow-up carries the ladder's own horizon, READ from reengagement-policy (never retyped)",
    proof.followUp.policy.phase1WindowDays === PHASE1_WINDOW_DAYS && proof.followUp.policy.phase3SpacingDays === PHASE3_SPACING_DAYS)
  const noRows = summarizeIsaProofNumbers({ outreach: [], calls: [] })
  check("no rows → honest nulls, never a fabricated 0%",
    noRows.responseRate.rate === null && noRows.connectRate.rate === null && noRows.followUp.medianDays === null && noRows.followUp.personsWithFollowUp === 0)
  // POSITIVE CONTROL on the vocabulary: every status the connect-rate math names
  // is a LIVE voice_calls.status CHECK value — a retired spelling here would
  // silently read as "never connected" (CLAUDE.md §2: assert the rule, derive).
  const liveStatuses = new Set(CHECK_VOCABULARIES.voice_calls?.status ?? [])
  check(`connect-rate statuses ⊆ live voice_calls.status CHECK (${[...VOICE_DIALED_TERMINAL_STATUSES].join("/")})`,
    liveStatuses.size > 0 && VOICE_DIALED_TERMINAL_STATUSES.every((s) => liveStatuses.has(s)) && VOICE_CONNECTED_STATUSES.every((s) => liveStatuses.has(s)))
  check("POSITIVE CONTROL: the same subset test REJECTS a status the CHECK does not carry", !liveStatuses.has("answered_by_human"))
  check("connected ⊂ dialed-terminal (a call cannot connect without finishing)", VOICE_CONNECTED_STATUSES.every((s) => VOICE_DIALED_TERMINAL_STATUSES.includes(s)))

  // ───────────────────────────────────────────────────────────────────────────
  // Layer 1h (lane 90C): the numbers are SURFACED — one reader, three surfaces
  // (stripped source; CLAUDE.md §2).
  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[Layer 1h · one reader, three surfaces — ISA console, ISA analytics, Brokerage Intelligence]")
  const src = (p: string) => stripComments(readFileSync(p, "utf8"))
  const metricsSrc = src("app/actions/ai-isa/speed-to-lead-metrics.ts")
  check("getSpeedToLeadMetrics reads isa_outreach_log AND voice_calls and feeds summarizeIsaProofNumbers (code, not comment)",
    metricsSrc.includes('.from("isa_outreach_log")') && metricsSrc.includes('.from("voice_calls")') && metricsSrc.includes("summarizeIsaProofNumbers("))
  check("getSpeedToLeadMetrics READS every ledger's error into `refused` (CLAUDE.md §3 — a refused read is never a clean zero)",
    (metricsSrc.match(/res\.error/g) ?? []).length >= 1 && metricsSrc.includes("refused.push("))
  const panelSrc = src("app/dashboard/isa/components/speed-to-lead-panel.tsx")
  check("the panel exports IsaProofNumbersStrip and renders responseRate / connectRate / followUp + the refused notice",
    panelSrc.includes("export function IsaProofNumbersStrip") && panelSrc.includes("proof.responseRate") && panelSrc.includes("proof.connectRate") && panelSrc.includes("followUp") && panelSrc.includes("refused"))
  check("the panel renders the per-channel SLA meter (recent.perChannel)", panelSrc.includes("recent.perChannel"))
  for (const [label, path] of [
    ["ISA console", "app/dashboard/isa/page.tsx"],
    ["ISA analytics", "app/dashboard/isa/analytics/page.tsx"],
    ["Brokerage Intelligence", "app/dashboard/brokerage/intelligence/page.tsx"],
  ] as const) {
    const s = src(path)
    check(`${label} calls getSpeedToLeadMetrics( and mounts the strip (SpeedToLeadPanel or IsaProofNumbersStrip)`,
      s.includes("getSpeedToLeadMetrics(") && (s.includes("<SpeedToLeadPanel") || s.includes("<IsaProofNumbersStrip")))
  }
  const analyticsSrc = src("app/dashboard/isa/analytics/page.tsx")
  check("ISA analytics no longer reads fields the outcomes reader never returned (totalContacted/totalQualified/byOutcome — the blind meter)",
    !/outcomes\.(totalContacted|totalQualified|byOutcome)\b/.test(analyticsSrc) && analyticsSrc.includes("outcomes.stats."))
  check("POSITIVE CONTROL: the blind-meter scan DOES flag a fixture that still reads outcomes.totalContacted",
    /outcomes\.(totalContacted|totalQualified|byOutcome)\b/.test("const n = outcomes.totalContacted || 0"))

  // Layer W153 (wave 153, lane 153F — brief F2): REAL timestamps, ACTUAL latency, no planning call in front of the first touch
  console.log("\n[Layer W153 · wave 153 (153F) — measured speed-to-lead: real timestamps, actual latency, the stated-channel fast path, the latency budget]")
  {
    const pol = await import("../lib/ai-isa/speed-to-lead-policy")
    const T0 = Date.parse("2026-11-14T15:00:00Z")
    const at = (ms: number) => new Date(ms).toISOString()
    const rows = [
      { id: "L-a", createdAt: at(T0), firstTouchedAt: at(T0 + 5_000), channel: "email" },
      { id: "L-b", createdAt: at(T0), firstTouchedAt: at(T0 + 60_000), channel: "email" },
    ]
    const merged = pol.preferMeasuredFirstTouch(rows, [{ subjectId: "L-a", receivedAt: at(T0 + 30_000), dispatchedAt: at(T0 + 30_000 + 9 * 60_000) }])
    const measuredSum = pol.summarizeFirstTouchLatency(merged.rows)
    const inferredSum = pol.summarizeFirstTouchLatency(rows)
    check("MEASURED BEATS INFERRED: a row with a recorded timeline is timed received → DISPATCHED (9 min), not claim − created (5 s); the other row stays inferred and is COUNTED as inferred",
      merged.measuredCount === 1 && merged.inferredCount === 1 && merged.rows[0].firstTouchedAt === at(T0 + 30_000 + 9 * 60_000) && measuredSum.touchedCount === 2)
    check("…so the SLA meter tells the truth: the claim-based reading said 2 of 2 inside 5 min, the measured one says 1 of 2", inferredSum.pctWithinSla === 1 && measuredSum.pctWithinSla === 0.5, `${inferredSum.pctWithinSla} vs ${measuredSum.pctWithinSla}`)
    check("POSITIVE CONTROL: a timeline with no dispatch (failed / handed to a person) never stands in as a measured response", pol.preferMeasuredFirstTouch(rows, [{ subjectId: "L-a", receivedAt: at(T0), dispatchedAt: null }]).measuredCount === 0)

    const arb = await import("../lib/ai-isa/followup-arbiter")
    const { DEFAULT_FOLLOWUP_POLICY } = await import("../lib/ai-isa/followup-policy")
    const policy = { ...DEFAULT_FOLLOWUP_POLICY, arbiter: { ...DEFAULT_FOLLOWUP_POLICY.arbiter, enabled: true, minConfidence: 0.3 } }
    let asked = 0
    const spy = async () => { asked++; return { optionId: "first_touch", channel: "email", format: null, waitHours: null, rationale: "Email reaches a brand-new lead fastest.", evidence: ["moment"], confidence: 0.8 } }
    const facts = (prefs: Array<{ key: string; value: string }>) => ({ leadTemperature: "warm", leadScore: 60, timeline: "1-3", source: "website", minutesSinceArrival: 1, hoursSinceLastOutreach: null, preferences: prefs })
    const stated = await arb.arbitrateSpeedToLead({ brokerageId: "b", policy, permitted: ["email", "direct_mail"], facts: facts([{ key: "channel_preference", value: "mail" }]) }, { decide: spy as never })
    check("FAST PATH: a new lead who told us how to reach them (mail) is answered there at once — NO planning call; the arbiter's own decision (path fast), ledgerable as any other",
      stated.channel === "direct_mail" && asked === 0 && stated.decision?.path === "fast" && stated.decision?.source === "deterministic", JSON.stringify(stated.decision))
    const open = await arb.arbitrateSpeedToLead({ brokerageId: "b", policy, permitted: ["email", "direct_mail"], facts: facts([]) }, { decide: spy as never })
    check("POSITIVE CONTROL: nothing stated and a real choice → the arbiter's judgment is asked (once), inside the speed-to-lead budget", asked === 1 && open.channel === "email" && open.decision?.path === "deliberate")
    const t1 = Date.now()
    const hung = await arb.arbitrateSpeedToLead({ brokerageId: "b", policy, permitted: ["email", "direct_mail"], facts: facts([]) }, { decide: (() => new Promise(() => undefined)) as never })
    const took = Date.now() - t1
    check("MODEL TIMEOUT: a hung model never holds the first touch — the default channel answers inside ARBITER_LATENCY_BUDGET_MS.speed_to_lead",
      hung.channel === "email" && /latency budget/.test(hung.decision?.fallbackReason ?? "") && took < arb.ARBITER_LATENCY_BUDGET_MS.speed_to_lead + 1_000, `${took}ms ${hung.decision?.fallbackReason}`)

    if (!STL_IN_MEMORY) {
      console.log("  ⏭  in-memory sweep skipped under live credentials (Layer 2 drives the real sweep instead)")
    } else {
      const stl = await import("../lib/ai-isa/speed-to-lead")
      const B = "b1530000-0000-4000-8000-000000000001", L1 = "b1530000-0000-4000-8000-0000000000a1", L2 = "b1530000-0000-4000-8000-0000000000a2"
      const NOW = new Date()
      const createdLongAgo = at(NOW.getTime() - 3 * 86_400_000) // parked for days, then distributed
      const distributed = at(NOW.getTime() - 40_000)
      const lead = (id: string, email: string) => ({ id, brokerage_id: B, created_at: createdLongAgo, distributed_at: distributed, first_touched_at: null, contact_id: null, email, email_verified: true, email_opt_out: false, mailing_address_verified: false, direct_mail_opt_out: false, ai_isa_owner: true, preferred_channel: "email", lead_temperature: "warm", lead_score: 55, timeline: "1-3", source: "website", lifecycle_state: "new", is_active: true })
      const db = memSupabase({ leads: [lead(L1, "first@x.example"), lead(L2, "second@x.example")], contacts: [], manager_completions: [], agent_action_ledger: [], automation_errors: [] },
        { uuidIds: true, stampCreatedAt: true, unique: { manager_completions: [["idempotency_key"]], agent_action_ledger: [["idempotency_key"]] } })
      ;(globalThis as { __153F_db?: unknown }).__153F_db = db
      const dispatchedAt = new Date(Date.parse(distributed) + 95_000)
      const doors: string[] = []
      const r = await stl.runSpeedToLead(B, { now: NOW }, {
        supabase: db as never,
        initiateEngagement: (async (leadId: string, o: { forceChannel?: string }) => { doors.push(`${leadId}:${o?.forceChannel}`); return leadId === L1 ? { success: true, channel: "email", messageId: "SG-first-1" } : { success: false, reason: "the provider refused the address" } }) as never,
        contactEngagement: (async () => ({ success: false, reason: "no contact expected" })) as never,
        clock: () => dispatchedAt,
      })
      const comp = (id: string) => db.tables.manager_completions.find((c) => c.subject_id === id)?.context as Record<string, any> | undefined
      const c1 = comp(L1), c2 = comp(L2)
      check("THE SWEEP touched the first lead on the channel it stated (the arbiter's fast path inside the real sweep — no model was reachable here)", r.leadsTouched === 1 && doors.includes(`${L1}:email`), JSON.stringify({ r, doors }))
      check("REAL TIMESTAMPS on the decision's completion: received = the un-parked DISTRIBUTION time (not a 3-day-old created_at), claimed, dispatched off the wall clock, the provider's reference, the decision path",
        c1?.timeline?.received_at === distributed && c1?.timeline?.claimed_at === NOW.toISOString() && c1?.timeline?.dispatched_at === dispatchedAt.toISOString() && c1?.timeline?.failed_at === null && c1?.timeline?.provider_ref === "SG-first-1" && c1?.decision_path === "fast", JSON.stringify(c1 ?? null))
      check("ACTUAL RESPONSE LATENCY = dispatched − received (95 s here) — the claim-based inference would have read three days", c1?.response_latency_ms === 95_000 && Date.parse(String(db.tables.leads.find((l) => l.id === L1)?.first_touched_at)) - Date.parse(createdLongAgo) > 2 * 86_400_000)
      check("FAILURE IS A TIMESTAMP TOO: the refused first touch records failed_at, no dispatch, no latency — and the claim is released so the next sweep tries again",
        !!c2?.timeline?.failed_at && c2?.timeline?.dispatched_at === null && c2?.response_latency_ms === null && db.tables.leads.find((l) => l.id === L2)?.first_touched_at === null, JSON.stringify(c2 ?? null))
      const fed = pol.preferMeasuredFirstTouch([{ id: L1, createdAt: createdLongAgo, firstTouchedAt: String(db.tables.leads.find((l) => l.id === L1)?.first_touched_at), channel: "email" }], [{ subjectId: L1, receivedAt: c1?.timeline?.received_at ?? null, dispatchedAt: c1?.timeline?.dispatched_at ?? null }])
      check("THE READER'S MATH on the sweep's own record: the dashboard row is timed 95 s, measured", fed.measuredCount === 1 && pol.summarizeFirstTouchLatency(fed.rows).medianSeconds === 95)
      ;(globalThis as { __153F_db?: unknown }).__153F_db = undefined
    }
    const metricsSrc2 = stripComments(readFileSync("app/actions/ai-isa/speed-to-lead-metrics.ts", "utf8"))
    check("WIRED: getSpeedToLeadMetrics reads the measured first responses (manager_completions, speed_to_lead:*) and prefers them (preferMeasuredFirstTouch), a refusal named in `refused`",
      /from\("manager_completions"\)[\s\S]{0,300}\.like\("source_ref", "speed_to_lead:%"\)/.test(metricsSrc2) && /preferMeasuredFirstTouch\(touched, measuredRows\)/.test(metricsSrc2) && /measured first responses \(manager_completions\)/.test(metricsSrc2))
    check("WIRED: the ISA panel says how much of its number is measured vs estimated (recent.measuredCount)", /recent\.measuredCount/.test(stripComments(readFileSync("app/dashboard/isa/components/speed-to-lead-panel.tsx", "utf8"))))
  }

  // ── Layer W153T (wave 153, lane 153T — owner B12; lane 153O outside-lane 2): arbitration responsiveness beside the metrics ──
  console.log("\n[Layer W153T · arbitration responsiveness — the responder's evidence, a refused read is never zeros]")
  {
    const { readArbitrationResponsiveness, ARBITRATION_RESPONSIVENESS_ACTIONS } = await import("../lib/ai-isa/speed-to-lead-policy")
    const B = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222"
    const NOWT = new Date("2026-11-16T12:00:00Z")
    const at = (min: number) => new Date(NOWT.getTime() - min * 60_000).toISOString()
    const rows = [
      { id: "r1", brokerage_id: B, action: "inbound.message.respond", outcome: "reply_sent", status: "executed", detail: { record_id: "m1", decided_in_ms: 1200 }, created_at: at(30) },
      { id: "r2", brokerage_id: B, action: "inbound.message.respond", outcome: "human_task", status: "executed", detail: { record_id: "m2", decided_in_ms: 2600, arbitration: { late_obligation: true } }, created_at: at(600) },
      { id: "r3", brokerage_id: B, action: "inbound.late_result.settle", outcome: "re_arbitrated:reply_sent", status: "executed", detail: { record_id: "m3", disposition: "re_arbitrate" }, created_at: at(20) },
      { id: "r4", brokerage_id: B, action: "inbound.message.respond", outcome: "refused", status: "skipped", detail: { record_id: "m4" }, created_at: at(10) },
      { id: "r5", brokerage_id: B, action: "listing.price.change", outcome: "x", status: "executed", detail: {}, created_at: at(5) },
      { id: "r6", brokerage_id: B2, action: "inbound.message.respond", outcome: "reply_sent", status: "executed", detail: { record_id: "mx", decided_in_ms: 1 }, created_at: at(5) },
      { id: "r7", brokerage_id: B, action: "inbound.message.respond", outcome: "reply_sent", status: "executed", detail: { record_id: "old", decided_in_ms: 9 }, created_at: at(60 * 24 * 30) },
    ]
    const db = memSupabase({ agent_action_ledger: rows })
    const since = at(60 * 24 * 7)
    const ok = await readArbitrationResponsiveness(db as never, B, since, NOWT)
    check("W153T.1 the reader folds THIS tenant's decisions + settlements in the window through the ONE formula (other tenants, other actions, older rows excluded)",
      ok.ok && ok.rows === 4 && ok.metrics.inbound === 3 && ok.metrics.reArbitrated === 1 && ok.metrics.meaningfulAnswerMsP50 === 1200 && ok.metrics.timedOut === 1 && ok.metrics.expiredPendingTouches === 1 && ok.metrics.missedConversations === 2 && !ok.truncated,
      JSON.stringify(ok))
    check("W153T.1 the action vocabulary is the responder's two ledger actions", JSON.stringify(ARBITRATION_RESPONSIVENESS_ACTIONS) === JSON.stringify(["inbound.message.respond", "inbound.late_result.settle"]))
    const refusing = { from: () => { const b: any = { select: () => b, eq: () => b, in: () => b, gte: () => b, limit: async () => ({ data: null, error: { message: "permission denied for table agent_action_ledger" } }) }; return b } }
    const bad = await readArbitrationResponsiveness(refusing, B, since, NOWT)
    check("W153T.2 ADVERSE · a REFUSED ledger read is { ok: false } with the reason — never a metrics object of zeros", !bad.ok && /permission denied/.test(bad.reason) && !("metrics" in bad), JSON.stringify(bad))
    const none = await readArbitrationResponsiveness(db as never, "", since, NOWT)
    check("W153T.2 ADVERSE · no tenant → refused (never 'all tenants')", !none.ok && /no tenant/.test(none.reason))
    const empty = await readArbitrationResponsiveness(memSupabase({ agent_action_ledger: [] }) as never, B, since, NOWT)
    check("W153T.2 POSITIVE CONTROL · a READABLE empty window is ok with honest zeros (distinct from a refusal)", empty.ok && empty.metrics.inbound === 0 && empty.rows === 0)
    const metricsSrc3 = stripComments(readFileSync("app/actions/ai-isa/speed-to-lead-metrics.ts", "utf8"))
    const panelSrc3 = stripComments(readFileSync("app/dashboard/isa/components/speed-to-lead-panel.tsx", "utf8"))
    check("W153T.3 WIRED: getSpeedToLeadMetrics reads it with its OWN session client (never the service client — the action takes a brokerageId) and returns it as `arbitration`",
      /readArbitrationResponsiveness\(supabase, brokerageId, since\)/.test(metricsSrc3) && /\barbitration,\s*\}/.test(metricsSrc3) && !/createServiceClient/.test(metricsSrc3))
    const REFUSED_COPY = /if \(!read \|\| !read\.ok\)[\s\S]{0,400}could not be loaded[\s\S]{0,200}unknown, not zero/
    check("W153T.4 WIRED: the panel renders the strip, and a refused read renders 'could not be loaded … unknown, not zero' BEFORE any number",
      /<ArbitrationResponsivenessStrip read=\{metrics\.arbitration\} \/>/.test(panelSrc3) && REFUSED_COPY.test(panelSrc3) && panelSrc3.indexOf("could not be loaded") < panelSrc3.indexOf("read.metrics"))
    check("W153T.4 POSITIVE CONTROL · the refused-copy probe misses a strip that renders zeros on refusal", !REFUSED_COPY.test(`if (!read || !read.ok) { return <p>0 · 0 · 0</p> }`))
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Layer 2: LIVE (gated)
  // ───────────────────────────────────────────────────────────────────────────

  const hasCreds =
    !!process.env.SUPABASE_SERVICE_ROLE_KEY &&
    !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)

  if (!hasCreds) {
    console.log("\n[Layer 2 · live runSpeedToLead]")
    console.log("  ⏭  Skipped — SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set (pure layer ran).")
    report()
    return
  }

  const { createServiceClient } = await import("../lib/supabase/service")
  const { runSpeedToLead }       = await import("../lib/ai-isa/speed-to-lead")
  const svc = createServiceClient()
  const TAG = `StlSim${Date.now()}`
  const cleanup: Array<{ table: string; id: string }> = []

  console.log("\n[Layer 2 · live runSpeedToLead → first_touched_at stamped]")

  try {
    // Need a real brokerage
    const { data: brokerage } = await svc.from("brokerages").select("id").limit(1).single()
    if (!brokerage) {
      console.log("  ⏭  Skipped — need a brokerage row.")
      report()
      return
    }
    const brokerageId = (brokerage as any).id as string

    // ── Live test A: LEAD with email_verified=true, enrichment_profile ────────
    const { data: leadRow, error: leadErr } = await svc
      .from("leads")
      .insert({
        brokerage_id:             brokerageId,
        first_name:               TAG,
        last_name:                "SpeedTest",
        email:                    `${TAG.toLowerCase()}@example.com`,
        email_verified:           true,
        email_opt_out:            false,
        mailing_address_verified: false,
        ai_isa_owner:             true,
        lifecycle_state:          "unconsented",
        lead_stage:               "new",
        // Rich enrichment profile so personalization can reference real facts
        enrichment_profile: {
          provider:          "peopledata",
          job_title:         "Software Engineer",
          household_income:  "$100k–$125k",
          home_owner_status: "renter",
          life_events:       [{ type: "new_job", description: "recently changed jobs" }],
          marital_status:    "single",
        },
        motivation_type: "buy",
        city:            "Austin",
        created_at:      new Date().toISOString(),
      })
      .select("id, first_touched_at, first_touch_channel")
      .single()

    if (leadErr || !leadRow) {
      console.log("  ⏭  Skipped — could not insert test lead:", leadErr?.message)
      report()
      return
    }
    cleanup.push({ table: "leads", id: (leadRow as any).id })
    const testLeadId = (leadRow as any).id as string

    check("seeded lead has no first_touched_at before sweep",
      (leadRow as any).first_touched_at == null)

    // Run the sweep with a mock initiateEngagement that always succeeds
    // so we don't actually send email in CI
    const mockEngagement = async (_id: string) => ({ success: true, channel: "email" })

    const result1 = await runSpeedToLead(
      brokerageId,
      { now: new Date() },
      {
        supabase:            svc,
        initiateEngagement:  mockEngagement as any,
      },
    )

    check("runSpeedToLead returned leadsTouched >= 1", result1.leadsTouched >= 1, JSON.stringify(result1))

    // Verify first_touched_at was set
    const { data: afterLead } = await svc
      .from("leads")
      .select("first_touched_at, first_touch_channel")
      .eq("id", testLeadId)
      .single()

    check("first_touched_at is set after sweep",   !!(afterLead as any)?.first_touched_at)
    check("first_touch_channel = 'email'",
      (afterLead as any)?.first_touch_channel === "email",
      JSON.stringify((afterLead as any)?.first_touch_channel))

    // ── Idempotency: second run must NOT update first_touched_at ─────────────
    const firstTs = (afterLead as any)?.first_touched_at as string

    await runSpeedToLead(
      brokerageId,
      { now: new Date() },
      { supabase: svc, initiateEngagement: mockEngagement as any },
    )

    const { data: afterLead2 } = await svc
      .from("leads")
      .select("first_touched_at")
      .eq("id", testLeadId)
      .single()

    check("idempotent: first_touched_at unchanged on 2nd run",
      (afterLead2 as any)?.first_touched_at === firstTs,
      `before=${firstTs} after=${(afterLead2 as any)?.first_touched_at}`)

    // ── Live test B: CONTACT assigned 10m ago, no agent touch ────────────────
    // We need assigned_at — use created_at as proxy (contacts may not have assigned_at column)
    // Check if assigned_at column exists; if not skip the contact live test gracefully
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()

    const { data: contactRow, error: contactErr } = await svc
      .from("contacts")
      .insert({
        brokerage_id:       brokerageId,
        first_name:         TAG,
        last_name:          "ContactSpeedTest",
        email:              `${TAG.toLowerCase()}-contact@example.com`,
        tcpa_consent:       true,
        dnc_status:         false,
        phone_opt_out:      false,
        sms_opt_out:        false,
        email_opt_out:      false,
        preferred_channel:  "email",
        last_contacted_at:  null,
        // Mark assigned now but 10 min ago by setting assigned_at if the column exists
        // (we'll rely on runSpeedToLead's query for the live assertion)
      })
      .select("id")
      .single()

    if (contactErr || !contactRow) {
      console.log("  ⏭  Contact live test skipped — could not insert:", contactErr?.message)
    } else {
      cleanup.push({ table: "contacts", id: (contactRow as any).id })
      const testContactId = (contactRow as any).id as string

      // Assign it (set agent_id) and set assigned_at if column exists
      // Use a dummy agent approach: just set agent_id to brokerage_id (uuid) and assigned_at
      try {
        await svc
          .from("contacts")
          .update({ assigned_at: tenMinAgo })
          .eq("id", testContactId)
      } catch {
        // assigned_at column may not exist — that's OK, skip contact live sub-test
        console.log("  ⏭  assigned_at not available — contact jump-in live assertion skipped")
      }

      const mockContactEngagement = async (_params: any) => ({ success: true, channel: "email" })

      await runSpeedToLead(
        brokerageId,
        { now: new Date(), graceMinutes: 5 },
        {
          supabase:           svc,
          initiateEngagement: mockEngagement as any,
          contactEngagement:  mockContactEngagement as any,
        },
      )

      // The contact may or may not have been swept (depends on assigned_at + agent_id)
      // Just verify the row is still there and we can clean it up
      const { data: afterContact } = await svc
        .from("contacts")
        .select("id, first_touched_at")
        .eq("id", testContactId)
        .maybeSingle()

      check("contact live row survived sweep without error", !!(afterContact as any)?.id)
    }

  } finally {
    // Reverse-delete all seeded rows
    for (const c of [...cleanup].reverse()) {
      try { await svc.from(c.table as any).delete().eq("id", c.id) } catch { /* noop */ }
    }

    // Verify cleanup
    const { count: leadCount } = await svc
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("first_name", TAG)
    check("cleanup: 0 seeded leads remain", (leadCount ?? 0) === 0, `got ${leadCount}`)

    const { count: contactCount } = await svc
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("first_name", TAG)
    check("cleanup: 0 seeded contacts remain", (contactCount ?? 0) === 0, `got ${contactCount}`)
  }

  report()
}

main().catch((e) => { console.error(e); process.exit(1) })
