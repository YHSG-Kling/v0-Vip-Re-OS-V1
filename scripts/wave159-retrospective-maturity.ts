#!/usr/bin/env tsx
/**
 * scripts/wave159-retrospective-maturity.ts   (npm run test:wave159-za) — wave 159 round Z, lane ZA.
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE RETROSPECTIVE CAPABILITY-MATURITY AUDIT (DIRECTIVE §11, gates RA01 / RA02 and the baseline half of RA15),
 * GENERATED FROM THE EXISTING REGISTRIES — never a second registry.
 *
 *   DERIVED (read live from the tree every run):
 *     · lib/kernel/manager-registry.ts — MANAGERS (the 13 keys), MAINTENANCE_DOMAINS (manager, co-owners, proof per domain;
 *       the wave each domain's prose cites), CRON_MANAGER, TABLE_MANAGER;
 *     · scripts/wave159-acceptance-map.ts — ALL_ROWS (every accepted entry; counted live, held equal to the map's FROZEN sum);
 *     · docs/operations/open-loop-ledger-inventory.json — the open-loop items (waves 143–147, incl. the only surviving
 *       excerpts of the WAVE146 / WAVE147 final reports);
 *     · docs/architecture/OS-ARBITRATION-COVERAGE.md — the OS coverage ledger's totals;
 *     · scripts/proof-ownership-baseline.json, package.json scripts;
 *     · lib/kernel/action-ledger.ts — the nine GovernancePlane keys of GOVERNANCE_VERB_MAP (RA02).
 *   HAND-HELD (the ONLY hand data, every row keyed by existing registry ids): the ANNOTATION table CAPS below — the maturity
 *     grade before / intended / target (DIRECTIVE §11.2), sampled live call sites (file:line + symbol), verification kind,
 *     lane that repairs, owner dependency, honest note — plus the owner requirement list REQUIRED (each phrase is checked
 *     against THE DIRECTIVE / Z-LANES text when those files are on the machine).
 *
 * The guard FAILS on: an annotation id absent from the registries (orphan); an owner requirement with no row; an evidence
 * file:line that no longer exists or no longer carries its symbol in CODE (comments stripped and strings blanked —
 * CLAUDE.md §2: a tombstone is not a call site); a manager-registry header whose stated count disagrees with the derived
 * count; a governance-plane map that is not exactly the nine planes of the code; a stale generated doc. Every absence
 * check carries a POSITIVE CONTROL (a fabricated id, a moved line, a comment-only and a string-only symbol, a header that
 * says 12, a dropped plane — each must be caught). RA02 is also DRIVEN through the real ledger doors over
 * scripts/in-memory-supabase.ts (SIMULATED evidence; no network, no provider, no live database).
 *
 *   npx tsx --conditions=react-server scripts/wave159-retrospective-maturity.ts            # check (the guard)
 *   npx tsx --conditions=react-server scripts/wave159-retrospective-maturity.ts --write    # regenerate the doc
 *   npx tsx --conditions=react-server scripts/wave159-retrospective-maturity.ts --baseline <dir>   # RA15 baseline outputs
 *   W159ZA_ROOT=<other tree> …                                                             # judge another tree (red-at-base)
 *
 * Rules asserted, never waypoints: counts are derived and printed, never pinned (the header rule compares the header to the
 * DERIVED key count, whatever it is). The tree is only READ; fixtures live under os.tmpdir().
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir, homedir } from "node:os"
import { blankComments, blankStrings, stripComments, stringLiterals } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = resolve(process.env.W159ZA_ROOT || process.cwd())
const DOC_PATH = "docs/operations/WAVE159-RETROSPECTIVE-CAPABILITY-MATURITY.md"
const BASELINE_DIR_CITED = "$S/wave159/roundZ/baseline/"

/** Bounded lookups for the two owner texts the requirement phrases are quoted from. They live OUTSIDE the repo (an upload and
 *  the round's scratch brief), so they are found by name, never by a machine path written into the code; absent → null. */
const ls = (d: string): string[] => { try { return readdirSync(d) } catch { return [] } }
function findDirective(): string | null {
  const up = join(homedir(), ".claude", "uploads")
  for (const s of ls(up)) for (const f of ls(join(up, s))) if (/WAVE159_COMPLETE_ADVANCED_AGENTIC_AUTONOMOUS_PRODUCTION_DIRECTIVE/.test(f)) return join(up, s, f)
  return null
}
function findLanes(): string | null {
  for (const a of ls(tmpdir()).filter((x) => x.startsWith("claude"))) for (const b of ls(join(tmpdir(), a))) for (const c of ls(join(tmpdir(), a, b))) {
    const p = join(tmpdir(), a, b, c, "scratchpad", "wave159", "roundZ", "Z-LANES.md")
    if (existsSync(p)) return p
  }
  return null
}

let passes = 0
let failures = 0
const failed: string[] = []
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passes++; console.log(`  ✓ ${name}`) } else { failures++; failed.push(name); console.log(`  ✗ ${name}${detail ? `\n      ${detail}` : ""}`) }
}
const section = (t: string) => console.log(`\n── ${t}`)
const raw = (p: string): string | null => { try { return readFileSync(join(ROOT, p), "utf8") } catch { return null } }

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE VOCABULARY (DIRECTIVE §11.2 and Z-BRIEF §5 — one spelling each)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
const GRADES = ["M0", "M1", "M2", "M3", "M4"] as const
type Grade = (typeof GRADES)[number]
const g = (x: Grade) => GRADES.indexOf(x)
const STATUSES = ["COMPLETE WITH PROOF", "PARTIAL", "OPEN ENGINEERING", "OWNER HELD"] as const
type Status = (typeof STATUSES)[number]
const VERIFY = ["source inspection", "driven test", "rendered", "live read", "live execution", "owner-held"] as const
type Verify = (typeof VERIFY)[number]
/** Batch 1 (ZB/ZS/ZT/ZL/ZC), Batch 2 (ZN/ZD1/ZD2/ZD3/ZV), the owner, or nothing to repair. */
const LANES = ["ZB", "ZS", "ZT", "ZL", "ZC", "ZN", "ZD1", "ZD2", "ZD3", "ZV", "AL", "W160", "OWNER", "—"] as const
type Lane = (typeof LANES)[number]
const BANDS = ["137–145", "146–149", "150–151", "152–153", "154–155", "156–157", "158–159", "160"] as const
type Band = (typeof BANDS)[number]

/** One sampled call site. kind d = definition, c = live caller, l = a literal the line must carry (comments stripped). */
type Ev = readonly [file: string, line: number, token: string, kind: "d" | "c" | "l"]

interface Cap {
  id: string
  wave: number
  band: Band
  /** The owner requirement in plain words. */
  req: string
  /** Where the requirement is written (or "unavailable — …" with the current source traced). */
  src: string
  /** Registry ids: md:<MAINTENANCE_DOMAINS key> · acc:<acceptance id> · olk:<open-loop id> · cron:<path> · table:<name>. */
  keys: string[]
  /** REQUIRED ids this row answers. */
  covers: string[]
  /** caller → arbiter → persistence → artifact → reader/screen → recovery, in short. */
  chain: string
  status: Status
  before: Grade
  intended: Grade
  /** What this round commits to (the integrator records the reached grade from lane results). */
  target: Grade
  verify: Verify
  lane: Lane
  owner: string
  /** Business-impact order for the punch list (1 = first). Only rows on the punch list need one. */
  priority?: number
  /** A capability that used to work and now does not. */
  degraded?: boolean
  /** A Batch 2 lane's RESULT, recorded beside the audit (`before` stays the pre-round grade): the grade its driven proof shows,
   *  the lane, the package script that proves it (red at base), and what that proof drives. Validated in annotationDefects. */
  reached?: { grade: Grade; lane: Lane; proof: string; evidence: string }
  ev: Ev[]
  note: string
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE OWNER REQUIREMENTS — frozen from THE DIRECTIVE §11.1 / §11.2 and Z-LANES §ZA items 2 and 6.
// Each phrase must appear in its source text when that file is on the machine (checked below); otherwise the frozen
// list stands and the run says so.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
type ReqSrc = "DIRECTIVE §11.1" | "DIRECTIVE §11.2" | "Z-LANES §ZA.2" | "Z-LANES §ZA.6"
const R = (id: string, wave: string, phrase: string, src: ReqSrc) => ({ id, wave, phrase, src })
const REQUIRED = [
  R("r146_prospect_funnel", "146", "platform prospect funnel", "DIRECTIVE §11.1"),
  R("r146_bidirectional", "146", "bidirectional communication", "DIRECTIVE §11.1"),
  R("r146_intent_watcher", "146", "intent watcher", "DIRECTIVE §11.1"),
  R("r146_welcome_videos", "146", "welcome videos", "DIRECTIVE §11.1"),
  R("r146_lead_magnets", "146", "lead magnets", "DIRECTIVE §11.1"),
  R("r146_creative_approval", "146", "creative approval", "DIRECTIVE §11.1"),
  R("r146_self_healing", "146", "self-healing", "DIRECTIVE §11.1"),
  R("r146_capability_audit", "146", "capability audit", "DIRECTIVE §11.1"),
  R("r147_consented_intake", "147", "consented intake", "DIRECTIVE §11.1"),
  R("r147_movement", "147", "movement intelligence", "DIRECTIVE §11.1"),
  R("r147_buyer_experience", "147", "buyer experience", "DIRECTIVE §11.1"),
  R("r147_market_reports", "147", "market reports", "DIRECTIVE §11.1"),
  R("r147_listing_lifecycle", "147", "listing lifecycle", "DIRECTIVE §11.1"),
  R("r147_sms_arbitration", "147", "SMS arbitration", "DIRECTIVE §11.1"),
  R("r148_comm_preference", "148", "communication preference", "DIRECTIVE §11.1"),
  R("r148_persona_cadence", "148", "persona cadence", "DIRECTIVE §11.1"),
  R("r148_lot_commute", "148", "lot-size/commute", "DIRECTIVE §11.1"),
  R("r148_booking_event", "148", "booking/event paths", "DIRECTIVE §11.1"),
  R("r149_subscriber_journeys", "149", "complete subscriber journeys", "DIRECTIVE §11.1"),
  R("r150_early_opportunity", "150", "early-opportunity", "DIRECTIVE §11.1"),
  R("r150_source_coverage", "150", "source coverage", "DIRECTIVE §11.1"),
  R("r150_waterfall", "150", "acquisition and enrichment waterfall", "DIRECTIVE §11.1"),
  R("r151_opportunity_plays", "151", "five opportunity plays", "DIRECTIVE §11.1"),
  R("r151_readiness", "151", "independent readiness dimensions", "DIRECTIVE §11.1"),
  R("r151_record_economics", "151", "usable-record economics", "DIRECTIVE §11.1"),
  R("r152_convergence", "152", "convergence", "DIRECTIVE §11.1"),
  R("r152_delegation", "152", "delegation", "DIRECTIVE §11.1"),
  R("r152_receipts", "152", "receipts", "DIRECTIVE §11.1"),
  R("r152_finance", "152", "finance", "DIRECTIVE §11.1"),
  R("r153_late_results", "153", "late results", "DIRECTIVE §11.1"),
  R("r153_crash_recovery", "153", "crash recovery and marketing", "DIRECTIVE §11.1"),
  R("r154_media_paths", "154", "media-producing paths", "DIRECTIVE §11.1"),
  R("r154_attribution", "154", "topic/campaign attribution", "DIRECTIVE §11.1"),
  R("r154_office_circles", "154", "office circles", "DIRECTIVE §11.1"),
  R("r154_catalog_formats", "154", "catalog formats", "DIRECTIVE §11.1"),
  R("r155_courses_points", "155", "courses, points", "DIRECTIVE §11.1"),
  R("r155_qr_approvers", "155", "QR, approvers", "DIRECTIVE §11.1"),
  R("r155_newsletters", "155", "newsletters", "DIRECTIVE §11.1"),
  R("r155_portal_questions", "155", "portal questions", "DIRECTIVE §11.1"),
  R("r155_datafiniti", "155", "Datafiniti", "DIRECTIVE §11.1"),
  R("r155_roi_follow_ons", "155", "ROI and follow-ons", "DIRECTIVE §11.1"),
  R("r156_nine_planes", "156", "nine arbitration planes", "DIRECTIVE §11.1"),
  R("r156_trust_provenance", "156", "incomplete trust provenance", "DIRECTIVE §11.1"),
  R("r156_measured_winner", "156", "measured-winner input for Refurbish", "DIRECTIVE §11.1"),
  R("r157_tenant_continuity", "157", "tenant continuity", "DIRECTIVE §11.1"),
  R("r157_meeting_materials", "157", "actual meeting materials", "DIRECTIVE §11.1"),
  R("r157_gifts", "157", "gifts", "DIRECTIVE §11.1"),
  R("r157_external_activity", "157", "external activity", "DIRECTIVE §11.1"),
  R("r157_scoped_access", "157", "scoped access", "DIRECTIVE §11.1"),
  R("r159_recovery_bindings", "159", "five remaining recovery bindings", "DIRECTIVE §11.1"),
  R("r159_visual_audio", "159", "incomplete visual/audio proof", "DIRECTIVE §11.1"),
  R("r159_net_sheet", "159", "net-sheet provenance", "DIRECTIVE §11.1"),
  R("r159_private_artifacts", "159", "private-artifact scans", "DIRECTIVE §11.1"),
  R("r159_finance_coaching_knowledge", "159", "finance/coaching/knowledge", "DIRECTIVE §11.1"),
  R("r159_consent_domain_security", "159", "consent, domain and security residuals", "DIRECTIVE §11.1"),
  R("r_platform_ops", "all", "platform operations", "DIRECTIVE §11.1"),
  R("r_public_entry", "all", "external portal/public entry points", "DIRECTIVE §11.1"),
  R("r_one_inbox", "all", "the one inbox", "DIRECTIVE §11.2"),
  R("z_kernel_arbiter_router_managers", "146–149", "kernel, arbiter, capability router, managers", "Z-LANES §ZA.2"),
  R("z_waterfall_enrichment_dedup", "150–151", "acquisition waterfall, enrichment, dedup-first", "Z-LANES §ZA.2"),
  R("z_finance_visibility_payouts", "152–153", "finance, commission visibility, payouts", "Z-LANES §ZA.2"),
  R("z_marketing_campaigns_studio_newsletter", "154–155", "marketing, campaigns, studio, newsletter", "Z-LANES §ZA.2"),
  R("z_economics_prelisting_presell", "156–157", "provider economics, pre-listing, presell", "Z-LANES §ZA.2"),
  R("z_meetingkit_voice_trend_portals_recovery", "158–159", "MeetingKit, voice/avatar, trend topic pool, portals, recovery", "Z-LANES §ZA.2"),
  R("z_earlier_kernel", "137–145", "137–145 kernel", "Z-LANES §ZA.2"),
  R("j_seller_presell", "RA15", "seller presell", "Z-LANES §ZA.6"),
  R("j_buyer_handoff", "RA15", "buyer shopping handoff", "Z-LANES §ZA.6"),
  R("j_newsletter_issue", "RA15", "newsletter issue", "Z-LANES §ZA.6"),
  R("j_trend_campaign", "RA15", "trend → campaign", "Z-LANES §ZA.6"),
  R("j_lead_contact", "RA15", "lead → contact assignment", "Z-LANES §ZA.6"),
  R("j_coaching", "RA15", "coaching recommendation", "Z-LANES §ZA.6"),
  R("j_missing_commission", "RA15", "missing-commission close", "Z-LANES §ZA.6"),
  R("j_design_print", "RA15", "design → print", "Z-LANES §ZA.6"),
] as const

// Source availability (DIRECTIVE §11.1: "If an earlier file is unavailable, record it as unavailable").
const SRC_146 = "WAVE146 final report: unavailable (not in tree or git history) — traced from open-loop inventory excerpts (146R-*) and current source"
const SRC_147 = "WAVE147 final report: unavailable — traced from open-loop inventory excerpts (147*) and current source"
const SRC_148_155 = (w: number) => `WAVE${w} final report: unavailable — DIRECTIVE §11.1 row ${w} quoted; traced from MAINTENANCE_DOMAINS prose and current source`
const SRC_156 = "docs/operations/WAVE156-CODE-PROOFS.md (156M nine-plane census; 156K/156N) + DIRECTIVE §11.1 row 156"
const SRC_157 = "docs/operations/WAVE157-FINAL-REPORT.md + owner sheet + DIRECTIVE §11.1 row 157"
const SRC_158 = "docs/operations/WAVE158-FINAL-REPORT.md + owner sheet + DIRECTIVE §11.1 row 157/158"
const SRC_159 = "docs/operations/WAVE159-FINAL-REPORT.md R6/R7 + DIRECTIVE §11.1 row 159"
const SRC_160 = "docs/operations/WAVE160-SUCCESSOR-PLAN.md finding 4 (capabilities that had no maturity row) + current source"
const SRC_EARLY = (w: string) => `waves ${w}: final reports unavailable — traced from MAINTENANCE_DOMAINS prose (wave ${w}) and current source`

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE ANNOTATION TABLE (the only hand-held data). Grades judge the BUSINESS function (§11.2): deterministic money,
// consent, identity and compliance are complete at M2; context-dependent work targets M3/M4. A registration or a green
// static guard never raised a grade here; the evidence is a sampled live call site.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
const CAPS: Cap[] = [
  // ── 137–145: the kernel the later waves rest on ────────────────────────────────────────────────────────────
  { id: "kernel_event_bus", wave: 141, band: "137–145", req: "One kernel event bus: every consequential write emits one event that the reactors consume (the OS backbone).",
    src: SRC_EARLY("137–145"), keys: ["md:signal_bus_integrity", "md:manager_signal_bus"], covers: ["z_earlier_kernel", "z_kernel_arbiter_router_managers"],
    chain: "domain write → emitKernelEvent → processKernelEvent → dispatchKernelEvent (reactors) → manager_signals → Command Center feed; failed reactions → replay (kernel_reaction_replay)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/kernel/emit.ts", 155, "emitKernelEvent", "d"], ["lib/ads/ctv-campaign.ts", 628, "emitKernelEvent", "c"], ["lib/kernel/notification-engine.ts", 284, "dispatchKernelEvent", "c"]],
    note: "Infrastructure; deterministic by design. Breadth is real (hundreds of emitting call sites) — that breadth is not intelligence and is not graded as such." },
  { id: "action_ledger_sink", wave: 155, band: "137–145", req: "Consequential actions leave evidence (law 5) and a model never executes past the sink without a trusted origin or verification.",
    src: "docs/architecture/OS-CONSTITUTION.md law 5 + DIRECTIVE §11.1 row 156", keys: ["md:arbiter_decision_contract", "md:arbitration_sinks", "md:wave156_arbiter_contract"], covers: ["z_earlier_kernel", "z_kernel_arbiter_router_managers", "r152_receipts"],
    chain: "caller → ledgerToolCall / withActionLedger → sinkRule (trust class, verification, carried decision) → claim → run → settle on agent_action_ledger → flight recorder reader",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/kernel/action-ledger.ts", 688, "withActionLedger", "d"], ["lib/kernel/action-ledger.ts", 784, "ledgerToolCall", "d"], ["app/api/agent-assistant/tool-call/route.ts", 255, "ledgerToolCall", "c"], ["lib/portal/welcome-video.ts", 370, "withActionLedger", "c"]],
    note: "Driven again by THIS guard over the in-memory client (RA02 below). Deterministic governance is correctly M2; Wave 156 counted 41 autonomous library call sites without a stated trust class — see the trust-provenance row." },
  { id: "provider_adapter_self_heal", wave: 137, band: "137–145", req: "One provider adapter contract per routed provider, with provider self-healing under platform ceilings.",
    src: SRC_EARLY("137–139"), keys: ["md:provider_adapter_contract", "md:healing_policy", "md:self_healing_engine"], covers: ["z_earlier_kernel", "r146_self_healing"],
    chain: "provider call → adapterFor → bookAdapterUsage (meter) ; failure → healing policy (loadHealingPolicy) → bounded model playbook choice (runBoundedModel) → operator escalation",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZB", owner: "none", priority: 9,
    ev: [["lib/kernel/provider-adapters.ts", 584, "adapterFor", "d"], ["lib/kernel/skill-registry.ts", 712, "adapterFor", "c"], ["lib/kernel/healing-policy.ts", 177, "loadHealingPolicy", "d"], ["app/actions/os-health.ts", 47, "loadHealingPolicy", "c"], ["lib/agentic-os/connector-healer.ts", 347, "runBoundedModel", "c"]],
    note: "The bounded model chooses among pre-written playbooks (closed set) — real but narrow. Recovery that verifies the outcome and re-plans (M3) is ZB's recovery work (RA13)." },
  { id: "followup_arbiter", wave: 143, band: "137–145", req: "The follow-up arbiter chooses the next lawful, helpful touch per contact (channel, timing, experience) — not identical outreach to everyone.",
    src: SRC_EARLY("143–149"), keys: ["md:followup_arbiter", "md:arbiter_timing", "md:inbound_sms_arbiter"], covers: ["z_kernel_arbiter_router_managers", "r147_sms_arbitration", "r148_persona_cadence"],
    chain: "planner (lead-action-plan / nurture / ghost / saved-home / sequences / sphere) → arbitratePlannedTouch → lawful options → model chooses among them (generateObjectRouted) or halts → recordArbitration (ledger) → dispatch",
    status: "PARTIAL", before: "M3", intended: "M4", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 15,
    // PIN MOVED (round QZ pass 11, lane YN): arbitratePlannedTouch's call lib/ai-isa/lead-nurture.ts:197 → :198 (lane YN's
    // approval-pending import); same token, file and role.
    ev: [["lib/ai-isa/followup-arbiter.ts", 1908, "arbitratePlannedTouch", "d"], ["lib/ai-isa/lead-action-plan.ts", 1000, "arbitratePlannedTouch", "c"], ["lib/ai-isa/lead-nurture.ts", 198, "arbitratePlannedTouch", "c"], ["lib/ai-isa/followup-arbiter.ts", 1636, "arbitrateCadence", "d"], ["lib/ai-isa/ghost-reengagement.ts", 342, "arbitrateCadence", "c"]],
    note: "The strongest agentic survivor: a model chooses among LAWFUL options, an outage degrades to the deterministic planner, protected-class memory never reaches the model (test:intent-driven-followup). M4 needs the measured strategy adjustment to be live-verified (self-optimization exists — see bounded_learning) and the explanation in the Command Center." },
  { id: "immediate_enrichment", wave: 142, band: "137–145", req: "A new contact is enriched immediately, once, within budget (no waiting for a nightly batch).",
    src: SRC_EARLY("142"), keys: ["md:immediate_enrichment", "md:automatic_contact_enrichment", "acc:OC-C20", "acc:OC-C21"], covers: ["z_waterfall_enrichment_dedup"],
    chain: "capture → dispatchInlineEnrichmentDrain → enrichment queue → processEnrichmentQueue (cron) → provider waterfall → contact fields with provenance",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "Versium Ordering Document / PDL Enterprise licence for persisted third-party attributes (146R-RP-03)",
    ev: [["lib/enrichment/inline-drain.ts", 59, "dispatchInlineEnrichmentDrain", "d"], ["lib/enrichment/contact-enrichment-core.ts", 370, "dispatchInlineEnrichmentDrain", "c"]],
    note: "Deterministic data plumbing; complete at M2. Live provider calls are owner-held (licences)." },
  { id: "enrichment_fact_watcher", wave: 145, band: "137–145", req: "A changed enrichment fact (a life event, a move) is noticed and handed to the arbiter as a signal.",
    src: SRC_EARLY("145"), keys: ["md:enrichment_fact_watcher"], covers: ["z_earlier_kernel", "r146_intent_watcher"],
    chain: "enrichment cron → watchEnrichmentFactChanges → publishNewIntentFacts → intentSignalsFromContact (read by the follow-up arbiter)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/enrichment/intent-signal-sources.ts", 417, "watchEnrichmentFactChanges", "d"], ["app/api/cron/enrichment-processor/route.ts", 146, "watchEnrichmentFactChanges", "c"], ["lib/ai-isa/followup-arbiter.ts", 2405, "intentSignalsFromContact", "c"]],
    note: "A detector, deterministic; the response to the signal is the arbiter's (graded there)." },

  // ── 146–149: kernel, arbiter, capability router, managers; the Wave 146–149 subscriber journeys ─────────────
  { id: "platform_prospect_funnel", wave: 146, band: "146–149", req: "The platform's own prospect funnel (subscriber acquisition) is arbitrated, consented and separate from tenant marketing.",
    src: SRC_146, keys: ["md:recruit_becomes_an_agent_never_a_contact_and_platform_marketing_loop", "olk:146I-OL-13", "acc:W159-58", "acc:W159-59"], covers: ["r146_prospect_funnel", "r_platform_ops"],
    chain: "platform cron → runProspectFollowupSweep → resolvePlatformSendReadiness (opt-in) → platformOutreachChannel → dispatch (platform send kind) → ledger",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "driven test", lane: "ZD2", owner: "platform sending identity / domain (owner)", priority: 20,
    ev: [["lib/platform/prospect-followup.ts", 161, "runProspectFollowupSweep", "d"], ["app/api/cron/platform-prospect-followup/route.ts", 41, "runProspectFollowupSweep", "c"], ["lib/platform/prospect-followup.ts", 172, "resolvePlatformSendReadiness", "c"]],
    note: "Rule-based sweep with consent gates (test:wave159-i). The follow-up content is a fixed sequence per stage — no per-prospect plan; M3 is a Batch-2 option, not a release blocker." },
  { id: "unified_inbox", wave: 146, band: "146–149", req: "Bidirectional communication: one inbox for email, text, phone and social DMs, replies answered from the same thread.",
    src: SRC_146, keys: ["md:two_way_channels", "md:sms_unified_inbox", "md:inbox_social_email_status"], covers: ["r146_bidirectional", "r_one_inbox"],
    chain: "provider webhook (SMS / WhatsApp / Meta DM / voice) → processInboundCommunication / recordInboundMessage → conversation thread → getMessageThread (folds call transcripts) → /dashboard/communications/inbox",
    status: "PARTIAL", before: "M2", intended: "M4", target: "M3", verify: "driven test", lane: "ZC", owner: "Meta app review + field subscriptions (146R-RP-09)", priority: 7,
    // FIXTURE MOVED (wave 160 lane LV-COMMS r6): the route call 393 → 395 (the text surface is read once above it).
    // FIXTURE MOVED (wave 160 lane LV-COMMS): recordInboundMessage and its route call moved down (tenant resolvers and STOP doors above).
    ev: [["lib/communications/inbound-record.ts", 449, "processInboundCommunication", "d"], ["app/api/webhooks/whatsapp/route.ts", 280, "processInboundCommunication", "c"], ["lib/voice/sms-inbound.ts", 134, "recordInboundMessage", "d"], ["app/api/providers/inbound/route.ts", 407, "recordInboundMessage", "c"], ["app/dashboard/communications/inbox/InboxClient.tsx", 228, "getMessageThread", "c"]],
    note: "The channels converge on one thread store and one screen; the arbiter answers inbound SMS. §11.2 M4 asks for the one inbox to show the verified outcome and the manager's explanation per thread — the Command Center rail (ZC) is where that lands." },
  { id: "first_party_intent_watcher", wave: 146, band: "146–149", req: "A first-party intent watcher turns the tenant's own visitor and contact behaviour into intent signals.",
    src: SRC_146, keys: ["md:first_party_intent_watcher", "md:customer_360"], covers: ["r146_intent_watcher"],
    chain: "enrichment cron → watchFirstPartyIntent → intent facts → arbiter / Customer 360",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/enrichment/first-party-intent-watcher.ts", 101, "watchFirstPartyIntent", "d"], ["app/api/cron/enrichment-processor/route.ts", 162, "watchFirstPartyIntent", "c"]],
    note: "Detector; deterministic thresholds. The action taken on it is graded in followup_arbiter." },
  { id: "welcome_videos", wave: 146, band: "146–149", req: "A personal welcome video reaches every new client in the portal and the welcome email, honouring video opt-out.",
    src: SRC_146, keys: ["md:portal_welcome_video", "md:welcome_avatar_video", "olk:146C-SO-01"], covers: ["r146_welcome_videos"],
    chain: "conversion → deliverConversionWelcome → video render (D-ID / Remotion) → resolvePlayableVideo → portalWelcomeVideoFor → portal component; ledgered (withActionLedger)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "driven test", lane: "ZB", owner: "D-ID / ElevenLabs production keys (owner)", priority: 18,
    ev: [["lib/contact-promotion/conversion-welcome.ts", 430, "deliverConversionWelcome", "d"], ["app/actions/seller-open-house.ts", 927, "deliverConversionWelcome", "c"], ["lib/portal/welcome-video.ts", 192, "portalWelcomeVideoFor", "d"], ["app/portal/[contactId]/components/PortalWelcomeVideo.tsx", 38, "portalWelcomeVideoFor", "c"]],
    note: "Delivery is governed and recoverable; the script is a template per persona. Real playable output is SIMULATED in tests (R6: clips simulated) — visual proof belongs to ZB/integrator." },
  { id: "lead_magnets", wave: 146, band: "146–149", req: "Lead magnets deliver what they promise (the deliverable exists before it is advertised) and feed the funnel.",
    src: SRC_146, keys: ["md:lead_magnet_promises", "md:lead_magnet_funnel", "md:lead_magnet_package", "md:lead_magnet_deliverables"], covers: ["r146_lead_magnets"],
    chain: "capture → recordPromisedDeliverable → deliverPromised → magnet funnel (createMagnetFunnel) → asset recovery (recoverMagnetFunnelAssets) → nurture",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/lead-magnets/promised-deliverables.ts", 447, "deliverPromised", "d"], ["app/actions/lead-magnets-actions.ts", 1017, "deliverPromised", "c"], ["lib/lead-magnets/magnet-funnel.ts", 1060, "createMagnetFunnel", "d"], ["lib/lead-magnets/lead-magnet-package.ts", 342, "createMagnetFunnel", "c"]],
    note: "The promise-keeping is deterministic and should stay so. The magnet's CONTENT quality is graded under marketing rows." },
  { id: "creative_approval", wave: 146, band: "146–149", req: "Creative approval: nothing public goes out without the authorized approver; approvers are resolved, not hard-coded.",
    src: SRC_146, keys: ["md:publication_approval_authority", "md:marketing_approver_authority", "acc:OC-C05", "acc:OC-C06"], covers: ["r146_creative_approval", "r155_qr_approvers"],
    chain: "artifact / ad / post → decideMarketingApproval / requirePublishApprover → approval queue → publish door → ledger",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
  // PIN MOVED (round QZ pass 11, lane YL): approval-authority.ts's two definitions, followed to their lines — decideMarketingApproval
  // :486 → :769 and requirePublishApprover :360 → :377 (already :695 and :376 at f20569253; lane YL's one-decision text and the
  // who-decides sentence moved them further). Same tokens, file and roles. --write was not run (report 159YL, CROSS-LANE).
  // PIN MOVED (round QZ pass 12, lane AA): decideMarketingApproval :769 → :822 (lane AA's decideVideoScriptApproval — the video
  // script's one decision — sits above it). Same token, file and role. --write was not run (report 159AA, CROSS-LANE).
    ev: [["lib/kernel/approval-authority.ts", 822, "decideMarketingApproval", "d"], ["lib/documents/artifact-producer.ts", 177, "decideMarketingApproval", "c"], ["lib/kernel/approval-authority.ts", 377, "requirePublishApprover", "d"], ["lib/ads/ctv-campaign.ts", 939, "requirePublishApprover", "c"]],
    note: "Authority is deterministic and complete at M2 (a privileged approval is not an intelligence deficit, §11.2)." },
  { id: "capability_audit", wave: 146, band: "146–149", req: "A capability audit: every capability has an owner, a door, a reader and recovery coverage (no ghost features).",
    src: SRC_146, keys: ["md:ui_capability_surface", "md:capability_closure", "md:reaper_net", "md:os_coverage_ledger"], covers: ["r146_capability_audit"],
    chain: "scripts/os-coverage-ledger.ts (static census) + reaperCoverage (runtime) → /dashboard/admin/manager-trust",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/intelligence/reaper-net.ts", 485, "reaperCoverage", "d"], ["app/dashboard/admin/manager-trust/page.tsx", 95, "reaperCoverage", "c"]],
    note: "An audit is a census, not an agent. It is honest only with its blind spots published (OS-ARBITRATION-COVERAGE.md). This document is the §11 extension of it." },
  { id: "consented_intake", wave: 147, band: "146–149", req: "Consented intake through one door: every capture records purpose-bound consent with provenance; phone is not consent.",
    src: SRC_147, keys: ["md:consented_intake", "md:one_door_consent", "olk:147A-SO-01", "acc:W159-48", "acc:OC-C55"], covers: ["r147_consented_intake", "r_public_entry"],
    chain: "public form / ad lead / open house → captureConsentedContact → captureContact (one door) → consent rows → suppression gates at dispatch",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "counsel-signed consent texts (G159-R3)",
    ev: [["lib/contact-pipeline/contact-capture.ts", 1615, "captureConsentedContact", "d"], ["lib/ads/ad-lead-intake.ts", 92, "captureConsentedContact", "c"], ["lib/contact-pipeline/contact-capture.ts", 506, "captureContact", "d"], ["app/actions/seller-open-house.ts", 894, "captureContact", "c"]],
    note: "Consent must stay deterministic (M2 complete). 147A-SO-01 (a duplicated upsert half) is the open-loop item this door absorbed." },
  { id: "movement_intelligence", wave: 147, band: "146–149", req: "Movement intelligence: real-world signals (moves, permits, life events) advance or safely hold a journey, incl. incomplete or reversed signals.",
    src: SRC_147, keys: ["md:moving_moments", "md:movement_outcome_learning", "olk:147B-SO-01", "olk:147B-SO-04"], covers: ["r147_movement", "r150_early_opportunity"],
    chain: "signal sources → movement-signals → buildMovingMoment → readinessPlays → arbiter; outcomes → runStrategyLearning (experiments)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 16,
    ev: [["lib/intent/moving-moments.ts", 322, "buildMovingMoment", "d"], ["lib/intent/movement-signals.ts", 1327, "buildMovingMoment", "c"], ["lib/intent/moving-moments.ts", 587, "readinessPlays", "d"], ["lib/intelligence/strategy-learning.ts", 613, "runStrategyLearning", "d"], ["app/api/cron/network-intelligence/route.ts", 42, "runStrategyLearning", "c"]],
    note: "Scored combinations with fixed strength points (147B-BS-04) and a human disposition door still open (147B-SO-04). RA03's contrast pair (same event, different goal/consent → different action; reversed signal → hold) is not yet driven end-to-end." },
  { id: "buyer_experience", wave: 147, band: "146–149", req: "Buyer experience: conversational search captures stated criteria, explains matches with evidence, never overwrites what the buyer said.",
    src: SRC_147, keys: ["md:conversational_buyer_search", "md:buyer_explanation_evidence", "md:saved_home_alerts", "olk:147C-OL-02"], covers: ["r147_buyer_experience", "r148_comm_preference"],
    chain: "portal / agent search → recordStatedCriteriaTurn → search engine → explanation with claimsFromFit → saved homes → watchSavedHomes alerts",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "a licensed commute / POI data source (147C-SO-05)", priority: 13,
    ev: [["lib/buyer-search/criteria-turn.ts", 190, "recordStatedCriteriaTurn", "d"], ["app/actions/buyer-search/conversational-search.ts", 169, "recordStatedCriteriaTurn", "c"], ["lib/buyer-search/explanation-evidence.ts", 320, "claimsFromFit", "d"], ["app/actions/buyer-search/conversational-search.ts", 628, "claimsFromFit", "c"]],
    note: "Matching and explanation are evidence-bound (good); planning a buyer's next step across tours and offers is not yet contextual (RA10)." },
  { id: "market_reports", wave: 147, band: "146–149", req: "Market reports from one producer, sourced and dated, for magnets, newsletters and portals.",
    src: SRC_147, keys: ["md:market_report_producer", "olk:147E-SO-02"], covers: ["r147_market_reports"],
    chain: "lead magnet / newsletter / portal → produceMarketReport → artifact",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "MLS / market data licence",
    ev: [["lib/market-reports/producer.ts", 314, "produceMarketReport", "d"], ["lib/lead-magnets/deliverable-asset.ts", 185, "produceMarketReport", "c"]],
    note: "Facts with sources; the duplicate report-builder (147E-SO-02) is the open-loop item. Narrative quality is graded under newsletter." },
  { id: "listing_lifecycle", wave: 147, band: "146–149", req: "Listing lifecycle: archive / unarchive / relist keep children and receipts consistent.",
    src: SRC_147, keys: ["md:listing_lifecycle_c12", "md:relist_recovery"], covers: ["r147_listing_lifecycle"],
    chain: "listing action → archiveListing / unarchiveListing (child rules, blockers) → listing pages",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/kernel/listing-archive.ts", 505, "archiveListing", "d"], ["app/actions/listings.ts", 443, "archiveListing", "c"]],
    note: "State machine; deterministic." },
  { id: "persona_preferences", wave: 148, band: "146–149", req: "Communication preference and persona cadence: each contact's preferred channel, cadence and persona drive the touch.",
    src: SRC_148_155(148), keys: ["md:contact_persona_service", "md:preference_learning", "md:persona_compliance"], covers: ["r148_comm_preference", "r148_persona_cadence"],
    chain: "signals → updatePreferencesFromSignal / updateBuyerPreferences → persona service → arbiter cadence (arbitrateCadence)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 14,
    ev: [["lib/behavior-learning/preference-updater.ts", 70, "updatePreferencesFromSignal", "d"], ["app/actions/smart-insights.ts", 893, "updatePreferencesFromSignal", "c"], ["lib/behavior-learning/preference-updater.ts", 265, "updateBuyerPreferences", "d"], ["app/actions/tour-planner.ts", 1362, "updateBuyerPreferences", "c"]],
    note: "Wave 148 §2 recorded the preference fields as incomplete; the survivors write learned preferences, but the cadence is still a per-persona table, not a per-contact plan." },
  { id: "lot_size_commute", wave: 148, band: "146–149", req: "Lot size and commute are first-class buyer constraints with origins.",
    src: SRC_148_155(148), keys: ["md:travel_time_capability", "md:buyer_constraints_and_saved_home_origins", "olk:147C-SO-05"], covers: ["r148_lot_commute"],
    chain: "criteria → search engine (savedHomeOrigin, acreage) → explanation (formatAcres / formatDistance)",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "a licensed commute / walkability data source (147C-SO-05)",
    ev: [["lib/buyer-search/explanation-evidence.ts", 168, "formatAcres", "d"], ["lib/buyer-search/explanation-generator.ts", 700, "formatAcres", "c"], ["lib/buyer-search/search-engine.ts", 857, "savedHomeOrigin", "d"], ["lib/portal/saved-homes.ts", 41, "savedHomeOrigin", "c"]],
    note: "Lot size works; a commute ask with a saved origin renders a Mapbox-routed drive time with its traffic assumption (lib/buyer-search/location-evidence.ts), and stays UNKNOWN (never invented) without one. Walkability and licensed POI data remain owner-held." },
  { id: "booking_events", wave: 148, band: "146–149", req: "Practical booking and event paths: appointments and events are produced once, scheduled within rules, and checked in.",
    src: SRC_148_155(148), keys: ["md:event_producer_registry", "md:event_checkin_writers", "md:prelisting_seven_day_scheduling"], covers: ["r148_booking_event"],
    chain: "booking → decideListingAppointmentBooking → calendar; events → produceEventRow → check-in writers",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "Google / Microsoft calendar app verification (owner)",
    ev: [["lib/home-value/listing-appointment.ts", 233, "decideListingAppointmentBooking", "d"], ["app/actions/ai-calendar-management.ts", 167, "decideListingAppointmentBooking", "c"], ["lib/kernel/open-house.ts", 795, "produceEventRow", "d"], ["lib/wizard-staging/content-staging.ts", 182, "produceEventRow", "c"]],
    note: "Scheduling rules are deterministic; complete at M2." },
  { id: "subscriber_journeys", wave: 149, band: "146–149", req: "Complete subscriber journeys under the latest owner rules: subscribe → seats → users → website → usage → seat removal.",
    src: SRC_148_155(149), keys: ["md:subscriber_provisioning_journey", "md:journey_audit", "md:seat_user_convergence"], covers: ["r149_subscriber_journeys", "r_platform_ops"],
    chain: "checkout → advanceBrokerageOnboarding → invitations → acceptUserInvitationOnFirstLogin → seats → usage meter",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZL", owner: "live two-tenant probe (G159-N28)",
    ev: [["lib/onboarding/state-machine.ts", 25, "advanceBrokerageOnboarding", "d"], ["app/actions/admin/invitations.ts", 265, "advanceBrokerageOnboarding", "c"], ["lib/onboarding/state-machine.ts", 63, "acceptUserInvitationOnFirstLogin", "d"], ["app/auth/callback/route.ts", 144, "acceptUserInvitationOnFirstLogin", "c"]],
    note: "Wave 156 census P1 named the whole journey PARTIAL; RA14 asks one end-to-end per tenant shape — ZL's lane." },
  { id: "manager_delegation", wave: 152, band: "152–153", req: "Managers converge and delegate: a manager asks the capability's owner, never acts outside its charter; refusals are typed and bounded.",
    src: SRC_148_155(152), keys: ["md:manager_delegation", "md:manager_ownership_matrix", "md:manager_governance_change"], covers: ["z_kernel_arbiter_router_managers", "r152_convergence", "r152_delegation"],
    chain: "manager → requestDelegation (capability owner check, mission, cycle guard) → accept / dissent / escalate → settleDelegationForRun → ledger (plane delegation)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZC", owner: "none", priority: 12,
    ev: [["lib/kernel/manager-delegation.ts", 408, "requestDelegation", "d"], ["lib/ai-isa/lead-action-plan.ts", 2435, "requestDelegation", "c"], ["lib/kernel/media-intelligence.ts", 855, "requestDelegation", "c"], ["lib/kernel/manager-delegation.ts", 817, "settleDelegationForRun", "d"], ["lib/workflow-orchestrator/engine.ts", 465, "settleDelegationForRun", "c"]],
    note: "The mechanics are complete (test:manager-delegation, os-planes P7/P8). Whether a manager CHOOSES to delegate from context is rule-driven; the Command Center decision rail (ZC) is where the explanation becomes visible." },
  { id: "capability_router", wave: 146, band: "146–149", req: "Agents request capabilities, not vendors (law 3): one router chooses the provider for each field.",
    src: "docs/architecture/OS-CONSTITUTION.md law 3 + MAINTENANCE_DOMAINS prose", keys: ["md:provider_capability_matrix", "md:provider_field_arbiter", "md:provider_spend_discipline"], covers: ["z_kernel_arbiter_router_managers", "z_economics_prelisting_presell"],
    chain: "caller → routeCapability / requestPropertyValuation → decideFieldProvider / decidePrePull → provider adapter → meter → provenance",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "provider contracts (owner-capped pilot, W159-60)",
    ev: [["lib/ai-isa/property-lookup-rail.ts", 560, "routeCapability", "d"], ["app/actions/open-house.ts", 268, "routeCapability", "c"], ["lib/avm/provider-chain.ts", 289, "requestPropertyValuation", "d"], ["lib/kernel/anniversary-equity.ts", 460, "requestPropertyValuation", "c"]],
    note: "Deterministic routing by measured cost and coverage is the right design (§11.2: no LLM on a reliable calculation)." },

  // ── 150–151: acquisition waterfall, enrichment, dedup-first ─────────────────────────────────────────────────
  { id: "acquisition_waterfall", wave: 150, band: "150–151", req: "The acquisition waterfall: sources by legality, cost and coverage; cheaper adequate source first; per-territory budgets.",
    src: "docs/operations/PROVIDER-SELECTION-WAVE151.md + " + SRC_148_155(150), keys: ["md:provider_waterfall", "md:lead_door", "md:acquisition_door", "md:source_discovery_planner", "md:lead_source_catalogue"], covers: ["r150_waterfall", "r150_source_coverage", "z_waterfall_enrichment_dedup"],
    chain: "lead-scraping cron → resolveSourceDoor → withTerritoryBudget → runPooledBatchDataLane / Datafiniti / Exa → RawData → pipeline → dedup → Lead",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "driven test", lane: "ZD1", owner: "provider contracts and paid-pull caps (W159-60)", priority: 17,
    ev: [["lib/lead-pipeline/source-discovery-planner.ts", 514, "resolveSourceDoor", "d"], ["app/api/cron/lead-scraping/route.ts", 372, "resolveSourceDoor", "c"], ["lib/lead-pipeline/pooled-pull.ts", 478, "runPooledBatchDataLane", "d"], ["app/api/cron/lead-scraping/route.ts", 2028, "runPooledBatchDataLane", "c"],
      ["lib/ai-isa/property-lookup-rail.ts", 3813, "measureContactProviderYield", "d"], ["lib/lead-pipeline/enrichment-orchestrator.ts", 661, "measureContactProviderYield", "c"], ["lib/ai-isa/property-lookup-rail.ts", 3880, "rankContactRouteByMeasuredYield", "d"], ["lib/lead-pipeline/enrichment-orchestrator.ts", 658, "rankContactRouteByMeasuredYield", "c"]],
    reached: { grade: "M3", lane: "ZD1", proof: "test:wave159-zd1", evidence: "P20's LEAD half (round Z phase 2): the owner-contact field waterfall in processEnrichmentQueue orders its paid legs by THIS tenant's measured yield — cost per verified email and per converted Contact, read from the provider-cost ledger (vendor_usage_tracking) and the leads it names, over 90 days, with a five-answered-lead floor per provider. Dedup runs first (a lead that already has its contact point reads no ledger and pays no one); the cheaper adequate source is asked first; the dearer one only on a miss, each within its own cap; a refused ledger read, a tie or a thin sample keeps the documented price order and says so on the queue row (route_order / route_why). Two tenants with opposite measured yield get opposite orders (driven, §K). Short: the record-sourcing door (resolveSourceDoor → pooled pulls) still orders by its static design; in production only Versium is activated for contact append today, so the measured order changes a real call only once a second contact provider is licensed; every proof is SIMULATED." },
    note: "Wave 150 §7: provider behaviour proven with injected transports, never live. The design (early opportunity, relevance) is static per territory; adapting source choice to measured usable-record yield is the M3 gap. Round Z (ZD1): the topic source ladder chooses its alternate by measured yield (phase 1), and the paid contact-field waterfall now chooses its source order by measured yield per tenant (phase 2, above); the record-sourcing door is unchanged." },
  { id: "dedup_first_enrichment", wave: 150, band: "150–151", req: "Dedup-first field waterfall: never pay for a field already known and fresh; never silently overwrite what a person stated.",
    src: SRC_148_155(150), keys: ["md:identity_dedup", "md:provider_dedup_no_silent_overwrite", "md:enrichment_conservation", "md:pre_pull_chooser_and_measured_winner"], covers: ["z_waterfall_enrichment_dedup", "r150_waterfall"],
    chain: "enrichment cron → processEnrichmentQueue → decidePrePull (fresh? cheaper adequate?) → protectStatedValues → mergeSourceFacts → contact",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/lead-pipeline/enrichment-orchestrator.ts", 223, "processEnrichmentQueue", "d"], ["app/api/cron/enrichment-processor/route.ts", 134, "processEnrichmentQueue", "c"], ["lib/ai-isa/property-lookup-rail.ts", 3222, "decidePrePull", "d"], ["lib/external/peopledata-client.ts", 222, "decidePrePull", "c"], ["lib/enrichment/provider-dedup.ts", 102, "protectStatedValues", "d"], ["lib/enrichment/contact-enrichment-core.ts", 882, "protectStatedValues", "c"]],
    note: "RA04 (concurrency: two simultaneous requests buy once) is proven at the ledger key level; a live race is not. Deterministic — complete at M2." },
  { id: "early_opportunity_plays", wave: 151, band: "150–151", req: "Five early-opportunity plays from grounded public evidence; uncertain or negative evidence lowers confidence.",
    src: SRC_148_155(151), keys: ["md:early_opportunity_plays", "md:opportunity_discovery", "md:online_hunting_scope"], covers: ["r151_opportunity_plays", "r150_early_opportunity"],
    chain: "Exa monitor webhook → runEarlyOpportunityPlays → huntTerritory → groundedEvidence / freshnessProblem / sourceRightsForUrl → candidates",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "Exa production key (owner)", priority: 16,
    ev: [["lib/acquisition-plays/runner.ts", 93, "runEarlyOpportunityPlays", "d"], ["lib/providers/exa/monitors.ts", 223, "runEarlyOpportunityPlays", "c"], ["lib/providers/exa/hunting.ts", 140, "huntTerritory", "d"], ["lib/intent/external-activity.ts", 407, "huntTerritory", "c"]],
    note: "Wave 151 called several paths simulated. Evidence is grounded and rights-checked; whether evidence CHANGES the next helpful action (RA03 contrast) is not driven." },
  { id: "readiness_dimensions", wave: 151, band: "150–151", req: "Independent readiness dimensions (financial, timeline, motivation) each with their own evidence.",
    src: SRC_148_155(151), keys: ["md:readiness_dimensions", "md:decision_window_forecaster"], covers: ["r151_readiness"],
    chain: "signals → buildMovingMoment → readinessPlays → arbiter",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 16,
    ev: [["lib/intent/moving-moments.ts", 587, "readinessPlays", "d"], ["lib/intent/movement-signals.ts", 1341, "readinessPlays", "c"]],
    note: "Dimensions are scored independently; the play chosen per dimension is a fixed table." },
  { id: "provider_economics", wave: 156, band: "156–157", req: "Provider economics and usable-record economics: a paid pull only under an owner cap, at a documented price, with measured yield.",
    src: SRC_156 + " (156G)", keys: ["md:provider_spend_discipline", "md:provider_scorecard", "md:spend_backpressure", "md:provider_gap_matrix", "acc:W159-60", "acc:W159-63"], covers: ["r151_record_economics", "z_economics_prelisting_presell"],
    chain: "paid pull → paidPullApproval → decideSpendBackpressure (cap, price, ledger) → pull → providerGapMatrix / activationVerdict (connector-healing page)",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "owner caps for the provider price/coverage pilot (W159-60)",
    ev: [["lib/vendor-governance/budget-eval.ts", 159, "decideSpendBackpressure", "d"], ["lib/lead-pipeline/pooled-pull.ts", 511, "decideSpendBackpressure", "c"], ["lib/lead-pipeline/source-discovery-planner.ts", 608, "paidPullApproval", "d"], ["lib/lead-pipeline/datafiniti-people-producer.ts", 333, "paidPullApproval", "c"], ["lib/providers/provider-scorecard.ts", 480, "providerGapMatrix", "d"], ["app/dashboard/superadmin/connector-healing/page.tsx", 134, "providerGapMatrix", "c"]],
    note: "Money discipline is deterministic and complete at M2; measured usable-record cost needs live pulls, which wait on the owner's caps." },

  // ── 152–153: finance, commission visibility, payouts; receipts, late results, crash recovery ────────────────
  { id: "commission_visibility", wave: 153, band: "152–153", req: "Commission visibility (owner change, wave 153): an agent sees their own, a team lead their team's, never another agent's; brokerage net never to agents.",
    src: "CLAUDE.md §5 (owner change, wave 153) + acceptance W159-04 / W159-06", keys: ["md:commission_disclosure", "acc:W159-04", "acc:W159-06"], covers: ["z_finance_visibility_payouts", "r152_finance"],
    chain: "seat → loadCommissionQueueAction (session tenant) → loadCommissionQueue (seat reach) → financial pages",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/kernel/financial.ts", 817, "loadCommissionQueue", "d"], ["app/actions/financial-kernel.ts", 366, "loadCommissionQueue", "c"]],
    note: "Authorization; deterministic, complete (test:wave159-a1 T08/T09)." },
  { id: "finance_reconciliation", wave: 152, band: "152–153", req: "Finance: commission finalized at close, disbursements reconciled against the ledger, receipts to the books.",
    src: SRC_148_155(152), keys: ["md:commission_tracking", "md:receipt_to_books", "md:settlement_reconciliation", "md:commission_term_change"], covers: ["r152_finance", "z_finance_visibility_payouts"],
    chain: "close → finalizeCommissionAtClose → reconcileCommissionDisbursement → settlement ledger → books (receipt rules)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "QuickBooks production app (owner)",
    ev: [["lib/commission/reconcile-tracking.ts", 77, "finalizeCommissionAtClose", "d"], ["lib/kernel/transactions.ts", 1470, "finalizeCommissionAtClose", "c"], ["lib/commission/reconcile-tracking.ts", 237, "reconcileCommissionDisbursement", "d"], ["lib/kernel/financial.ts", 1516, "reconcileCommissionDisbursement", "c"], ["lib/commission/commission-term-change.ts", 351, "plane: \"approval\"", "l"]],
    note: "Money is deterministic; M2 is the correct target." },
  { id: "missing_commission_close", wave: 159, band: "158–159", req: "RA12: a closed deal with a missing commission is an immediately visible, actionable exception; reconciles only from authorized documents; zero-fee only with signed evidence.",
    src: SRC_159 + " (Y3) + DIRECTIVE §14 RA12", keys: ["md:closed_deal_commission_accounted_for", "md:commission_leak_reaper", "acc:G159-N08", "acc:G159-N09"], covers: ["j_missing_commission", "r159_finance_coaching_knowledge"],
    chain: "close → reconcileClosedDealCommission → commissionExceptionHold → listOpenCommissionExceptions (finance screen) → attestZeroFeeClose / reconcile; sweep → reapCommissionLeaks (reaper net)",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD3", owner: "none", priority: 5,
    ev: [["lib/finance/commission-leak-reaper.ts", 437, "reconcileClosedDealCommission", "d"], ["lib/commission/reconcile-tracking.ts", 97, "reconcileClosedDealCommission", "c"], ["lib/finance/commission-leak-reaper.ts", 621, "listOpenCommissionExceptions", "d"], ["app/actions/financial-kernel.ts", 644, "listOpenCommissionExceptions", "c"]],
    note: "Most of the loop is real and driven (baseline B4 = test:wave159-y3, 70 checks: a durable exception at close, payout frozen, task re-opened, one escalation past the deadline, no amount in any alert). ZA2 closed two R6 items (test:wave159-za2 P6/Z20/RA12, SIMULATED): the finance panel now lists a raised, unresolved exception on the SAME request even with no open task (its task closed by hand, or its task write refused) — it reads the exception's own ledger record, so no reaper tick is needed, and an unreadable record refuses the whole queue; and the close result says it in words (listed in finance's payout review now; no commission amount was filled in), shown as the close toast. Still open: the reconciler reads commission_settlement_payments (lib/finance/commission-leak-reaper.ts; stale note corrected, wave 160); that table is still absent from the schema snapshot. Deterministic: M2 is complete once that closes." },
  { id: "payouts", wave: 156, band: "156–157", req: "Payouts: a lost provider answer is reconciled before any re-send; earnings stay reserved while unknown.",
    src: SRC_156 + " (156N)", keys: ["md:payout_reconcile_before_resend", "md:vendor_payout_completion", "md:referral_payout_posting"], covers: ["z_finance_visibility_payouts", "r153_late_results"],
    chain: "payout button → initiateVendorPayout → findTransferForPayout (reconcile first) → createTransfer (idempotency key) → webhook applier → ledger",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "Stripe Connect live mode (owner)",
    ev: [["app/actions/vendor-payments.ts", 749, "initiateVendorPayout", "d"], ["app/vendor/earnings/payout-button.tsx", 38, "initiateVendorPayout", "c"], ["lib/providers/payment/index.ts", 693, "findTransferForPayout", "d"], ["app/actions/vendor-payments.ts", 1065, "findTransferForPayout", "c"]],
    note: "Deterministic money; complete at M2 in code, live mode owner-held." },
  { id: "late_results_crash_recovery", wave: 153, band: "152–153", req: "Late results and crash recovery: an unknown send outcome is reconciled, never blindly retried; a crash mid-send is recovered once.",
    src: SRC_148_155(153), keys: ["md:send_crash_recovery", "md:render_queue_recovery", "md:two_way_channels"], covers: ["r153_late_results", "r153_crash_recovery", "r152_receipts"],
    chain: "provider webhook → ingestProviderTruth → reconciliation ledger → notifyFailedSend; dispatcher → withSendIntent / isOutcomePendingRecovery",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/outcomes/reconciliation-ledger.ts", 150, "ingestProviderTruth", "d"], ["app/api/webhooks/lob-events/route.ts", 75, "ingestProviderTruth", "c"], ["lib/kernel/completion-tracking.ts", 897, "notifyFailedSend", "d"], ["lib/outcomes/reconciliation-ledger.ts", 275, "notifyFailedSend", "c"]],
    note: "Deterministic recovery; the five unbound recovery rows are tracked under recovery_bindings." },
  { id: "campaign_follow_ons", wave: 153, band: "152–153", req: "Marketing follow-ons: a campaign bundle's next step fires on the response or the delivery failure, and stale follow-ons are recovered.",
    src: SRC_148_155(153), keys: ["md:campaign_bundle_follow_on", "md:next_action_follow_on"], covers: ["r153_crash_recovery", "r155_roi_follow_ons"],
    chain: "queue-drain cron → executeBundleFollowOnTask → dispatch; recoverStaleBundleFollowOns",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 15,
    ev: [["lib/direct-mail/orchestrate-bundle-send.ts", 803, "executeBundleFollowOnTask", "d"], ["app/api/cron/queue-drain/route.ts", 464, "executeBundleFollowOnTask", "c"], ["lib/direct-mail/orchestrate-bundle-send.ts", 1112, "recoverStaleBundleFollowOns", "d"]],
    note: "RA08 asks for an ALTERNATE follow-on chosen after a response or failure; today the next step is the bundle's fixed order." },

  // ── 154–155: marketing, campaigns, studio, newsletter ───────────────────────────────────────────────────────
  { id: "media_producing_paths", wave: 154, band: "154–155", req: "Media-producing paths: the situation chooses the artifact (video, PDF, card), produced by one producer with versions.",
    src: SRC_148_155(154), keys: ["md:artifact_production", "md:asset_producer"], covers: ["r154_media_paths"],
    chain: "situation → chooseSituationArtifact → produceArtifact (versioned) → approval → delivery",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 14,
    ev: [["lib/video/situation-artifact-choice.ts", 209, "chooseSituationArtifact", "d"], ["lib/portal/question-answer-decision.ts", 535, "chooseSituationArtifact", "c"], ["lib/documents/artifact-producer.ts", 377, "produceArtifact", "d"], ["lib/documents/presentation-deck.ts", 648, "produceArtifact", "c"]],
    note: "Wave 154 §14 named these missing; the survivor exists and is reached. The choice is a rule table by situation kind." },
  { id: "marketing_attribution", wave: 154, band: "154–155", req: "Topic/campaign attribution: a result traces to the topic, campaign and QR that produced it.",
    src: SRC_148_155(154), keys: ["md:marketing_attribution_lineage", "md:qr_everywhere", "md:roi_outcome_ledger"], covers: ["r154_attribution", "r155_qr_approvers", "r155_roi_follow_ons"],
    chain: "governed QR (mintGovernedQr / resolveArtifactQrSlot) → scan → lineage → realizedReturnOnMarketingSpend → loadRoiOutcomeLedger (ROI page)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/marketing/tracked-qr.ts", 458, "resolveArtifactQrSlot", "d"], ["app/blog/[slug]/page.tsx", 154, "resolveArtifactQrSlot", "c"], ["lib/intelligence/roi-ledger.ts", 1180, "loadRoiOutcomeLedger", "d"], ["app/dashboard/campaigns/roi/page.tsx", 73, "loadRoiOutcomeLedger", "c"]],
    note: "Measurement must stay deterministic; complete. It is the INPUT M4 loops need (measured winner)." },
  { id: "office_circles", wave: 154, band: "154–155", req: "Office circles and local events: offices share tactics; local events feed content with authorized sources.",
    src: SRC_148_155(154), keys: ["md:local_events_and_circles"], covers: ["r154_office_circles"],
    chain: "events-and-circles actions → runLocalEventsPass / shareCircleTactic → circle feed",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/newsletter/local-events.ts", 487, "runLocalEventsPass", "d"], ["app/actions/events-and-circles.ts", 109, "runLocalEventsPass", "c"], ["lib/marketing/circle-tactics.ts", 223, "shareCircleTactic", "d"], ["app/actions/events-and-circles.ts", 142, "shareCircleTactic", "c"]],
    note: "Sharing and sourcing are rule-based; complete for what the owner asked." },
  { id: "catalog_formats", wave: 154, band: "154–155", req: "One content catalog with real formats (mail pieces, posts, flyers) routed by format rules.",
    src: SRC_148_155(154), keys: ["md:content_command_center", "md:direct_mail_formats", "md:one_content_and_channel_command_center_with_real_receipts"], covers: ["r154_catalog_formats", "z_marketing_campaigns_studio_newsletter"],
    chain: "content command → readContentCatalog → planContentAction → routeMailFormat → producer",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "Lob live key (owner)",
  // PIN MOVED (round QZ pass 11, lane YL): readContentCatalog's definition lib/marketing/content-catalog.ts:1196 → :1197 (already
  // :1197 at f20569253); same token, file and role. --write was not run (report 159YL, CROSS-LANE).
    // PIN MOVED (round QZ pass 11, lane YN): the same definition :1197 → :1200 (lane YN's blog pending tombstone); same token, file
    // and role.
    // PIN MOVED (round QZ pass 12, lane AA): the same definition :1200 → :1210 (lane AA's CatalogPieceDecision type, the per-seat
    // decision a waiting row carries); same token, file and role. --write was not run (report 159AA, CROSS-LANE).
    ev: [["lib/marketing/content-catalog.ts", 1220, "readContentCatalog", "d"], ["app/api/marketing/content-command/route.ts", 89, "readContentCatalog", "c"], ["lib/direct-mail/piece-type.ts", 284, "routeMailFormat", "d"], ["app/actions/reputation-kernel.ts", 376, "routeMailFormat", "c"]],
    note: "Catalog plumbing; deterministic." },
  { id: "courses_points", wave: 155, band: "154–155", req: "Courses and points: a meaningful course completion (a passing quiz) awards points once, replay-safe.",
    src: SRC_148_155(155), keys: ["md:course_completion_contract", "md:lifecycle_gamification", "md:academy_learning"], covers: ["r155_courses_points"],
    chain: "module reader → submitModuleQuiz → recordCourseAttempt → gradeQuiz → awardAgentPointsOnce",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/academy/course-completion.ts", 47, "recordCourseAttempt", "d"], ["app/actions/academy-learning.ts", 246, "recordCourseAttempt", "c"], ["lib/academy/quiz.ts", 79, "gradeQuiz", "d"], ["lib/gamification/award-points.ts", 246, "awardAgentPointsOnce", "d"], ["app/actions/gamification.ts", 285, "awardAgentPointsOnce", "c"]],
    note: "The award is deterministic (correct). Which course to recommend is graded under coaching / portal learning." },
  { id: "newsletter", wave: 155, band: "154–155", req: "A newsletter issue built from verified local facts, with a real editorial point of view for this audience, never generic filler.",
    src: SRC_148_155(155), keys: ["md:newsletter_section_selection", "md:newsletter_cadence", "md:newsletter_template_authoring", "md:schedule_newsletter"], covers: ["r155_newsletters", "z_marketing_campaigns_studio_newsletter", "j_newsletter_issue"],
    chain: "content creator → gatherSectionCandidates → selectNewsletterSections (score = quality + local + asset − repetition) → renderPlanForPrompt → model writes → verifyIssueProvenance at send → resolveSectionsForRecipient → assembleNewsletterHtml",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZN", owner: "none", priority: 9,
    // PIN MOVED (round QZ pass 11, lane YN): selectNewsletterSections' call lib/kernel/content-creators.ts:426 → :427 (lane YN's
    // approval-pending import); same token, file and role.
    ev: [["lib/kernel/newsletter/section-planner.ts", 749, "selectNewsletterSections", "d"], ["lib/kernel/content-creators.ts", 427, "selectNewsletterSections", "c"], ["lib/kernel/newsletter/section-planner.ts", 500, "evergreenFor", "d"], ["lib/kernel/newsletter/assemble.ts", 91, "resolveSectionsForRecipient", "d"], ["app/actions/ai-newsletter.ts", 738, "resolveSectionsForRecipient", "c"]],
    note: "Provenance is excellent (nothing stated that is not verified); the editorial choice is a fixed score and, with no local fact, the issue is the month's evergreen subject for EVERY tenant (baseline B1). No thesis, no audience rubric. assemble.ts:79 reads `{ data }` without its error (CLAUDE.md §3 trap) — for ZN." },
  { id: "portal_questions_learning", wave: 155, band: "154–155", req: "Portal questions: recurring unanswered questions become a scoped learning topic, a real agent task and a course/FAQ suggestion.",
    src: SRC_148_155(155) + " + DIRECTIVE §14 RA11", keys: ["md:portal_answer_decision", "md:education_delivery_loop", "acc:G159-N14"], covers: ["r155_portal_questions", "r_public_entry", "r159_finance_coaching_knowledge"],
    chain: "portal assistant / widget → classifyPortalQuestion → decidePortalAnswer (screened against sources) → fileQuestionDing (agent task) → considerCustomerQuestion (topic floor)",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD3", owner: "none", priority: 11,
    ev: [["lib/portal/question-answer-decision.ts", 505, "decidePortalAnswer", "d"], ["app/api/portal/ai-assistant/route.ts", 205, "decidePortalAnswer", "c"], ["lib/portal/question-answer-decision.ts", 601, "fileQuestionDing", "d"], ["app/api/portal/ai-assistant/route.ts", 231, "fileQuestionDing", "c"], ["lib/customer-intelligence/website-question-topics.ts", 599, "considerCustomerQuestion", "d"], ["app/api/widget/message/route.ts", 190, "considerCustomerQuestion", "c"]],
    note: "Answers and dings work; the loop from a recurring question to a course / FAQ / article and a followed-up outcome (RA11) is not closed (R6 Y4: the topic pool is not wired to articles)." },
  { id: "datafiniti", wave: 155, band: "154–155", req: "Datafiniti territory data through the governed door, paid pulls under approval.",
    src: SRC_148_155(155), keys: ["md:datafiniti_connector"], covers: ["r155_datafiniti"],
    chain: "lead-scraping cron → runDatafinitiTerritoryCycle → paidPullApproval → download → RawData",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "Datafiniti production key + cap (owner)",
    ev: [["lib/lead-pipeline/datafiniti-territory-door.ts", 237, "runDatafinitiTerritoryCycle", "d"], ["app/api/cron/lead-scraping/route.ts", 1527, "runDatafinitiTerritoryCycle", "c"]],
    note: "Connector; deterministic." },
  { id: "design_studio", wave: 159, band: "158–159", req: "One working Design Studio: edit text, photo and placement, layers, brand kit, and export print-ready files carrying the latest edits.",
    src: SRC_159 + " (S, K) + acceptance OC-C47 / OC-C48 / G159-11", keys: ["md:design_studio_in_the_one_command_center", "md:content_studio", "acc:OC-C47", "acc:OC-C48", "acc:G159-11"], covers: ["z_marketing_campaigns_studio_newsletter"],
    chain: "editor → validateDesignStructure / reorderLayer / snapBox / applyBrandKit → designWriteLock (revision) → design store → pageSvg → export",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M3", verify: "rendered", lane: "ZS", owner: "none", priority: 8,
    ev: [["lib/design-studio/design-store.ts", 189, "designWriteLock", "d"], ["app/actions/marketing-studio.ts", 774, "designWriteLock", "c"], ["lib/design-studio/design-document.ts", 2277, "reorderLayer", "d"], ["lib/design-studio/design-store.ts", 1259, "pageSvg", "c"]],
    note: "A basic layer editor: no rotate, no gradient, crop only via fit/zoom (editor source census). Premium quality bar (DIRECTIVE §6) is ZS's." },
  { id: "campaign_command", wave: 154, band: "154–155", req: "Campaigns: a strategic campaign center that plans, approves and distributes across channels with the tenant's brand.",
    src: SRC_148_155(154), keys: ["md:campaign_command_center", "md:marketing_loops", "md:humanized_final"], covers: ["z_marketing_campaigns_studio_newsletter"],
    chain: "campaign center → loadCampaignCenter → approveCampaignItem → finalizeForDistribution → publish doors",
    status: "PARTIAL", before: "M2", intended: "M4", target: "M3", verify: "driven test", lane: "ZD2", owner: "Meta / LinkedIn / Google app reviews (owner)", priority: 15,
  // PIN MOVED (round QZ pass 11, lane YL): finalizeForDistribution's call lib/ads/ad-creator.ts:446 → :461 (already :460 at
  // f20569253; lane YL's compliance pointer moved it one more); same token, file and role. --write was not run (report 159YL).
    // PIN MOVED (round QZ pass 11, lane YN): loadCampaignCenter's definition lib/kernel/campaign-center.ts:46 → :51 (lane YN's
    // CampaignChannelRefusal type); same token, file and role.
    ev: [["lib/kernel/campaign-center.ts", 52, "loadCampaignCenter", "d"], ["app/dashboard/admin/campaign-center/page.tsx", 35, "loadCampaignCenter", "c"], ["lib/marketing/humanize-final.ts", 312, "finalizeForDistribution", "d"], ["lib/ads/ad-creator.ts", 462, "finalizeForDistribution", "c"]],
    note: "Approvals and distribution are governed; the campaign PLAN is a template sequence. M4 needs the measured-winner loop to adjust strategy (see refurbish_measured_winner)." },

  // ── 156–157: provider economics, pre-listing, presell, trust provenance, continuity ─────────────────────────
  { id: "nine_governance_planes", wave: 156, band: "156–157", req: "Nine governance planes driven through real entrypoint, scoped decision, sink, receipt, reader and re-arbitration (RA02).",
    src: SRC_156 + " + DIRECTIVE §14 RA02", keys: ["md:wave156_arbiter_contract", "md:os_planes_canaries", "md:arbitration_sinks", "md:cross_domain_conflicts_decided_once"], covers: ["r156_nine_planes", "z_kernel_arbiter_router_managers"],
    chain: "see the nine-plane map below: each plane's call site → governanceRecord → sink → agent_action_ledger → flight recorder",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZC", owner: "none", priority: 6,
    ev: [["lib/kernel/action-ledger.ts", 1039, "governanceRecord", "d"], ["app/actions/cda-portal.ts", 987, "governanceRecord", "c"], ["lib/ads/launch-assembler.ts", 348, "governanceRecord", "c"], ["lib/kernel/action-ledger.ts", 1587, "refuseCarriedDecision", "d"], ["lib/kernel/action-ledger.ts", 694, "refuseCarriedDecision", "c"]],
    note: "Governance is deterministic (M2 is complete when every plane is driven). Wave 156 drove one of nine; ZA found eight driven with the closing plane structural only and a carried-decision refusal at the GENERIC door recorded on plane tool_boundary. ZA2 (PARTIAL → COMPLETE WITH PROOF, M2 → M2, SIMULATED): test:wave159-za2 drives approveCdaAction approved and refused, so all nine planes now have a driven guard at a product or function door; and refuseCarriedDecision records on plane action_sink (P19), counted by a by-plane reader. Residuals stay on their plane rows (the voice route behind tool_boundary; the approval-queue screen, ZC); live verification is owner-held as for every row." },
  { id: "trust_provenance", wave: 156, band: "156–157", req: "Source trust and provenance stamped at ingress; autonomous call sites state their trust class.",
    src: SRC_156 + " (156I / 156M)", keys: ["md:signal_evidence_provenance", "md:evidence_signal_scope"], covers: ["r156_trust_provenance"],
    chain: "ingress (permits, scraped records, documents) → classify / stamp provenance → evidence rows → sink rule reads trust class",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZC", owner: "none", priority: 6,
    ev: [["lib/external/permit-signals.ts", 964, "ingestPermitSignals", "d"], ["app/api/cron/permit-signal-scan/route.ts", 218, "ingestPermitSignals", "c"], ["lib/external/permit-signals.ts", 411, "classifyPermitStrength", "d"], ["lib/lead-pipeline/permit-sourcer.ts", 185, "classifyPermitStrength", "c"]],
    note: "Wave 156: 52 autonomous call sites without a stated trust class (41 library functions). Not re-counted here (a whole-tree scan is outside this lane's budget) — the integrator's census must re-derive it." },
  { id: "refurbish_measured_winner", wave: 157, band: "156–157", req: "A real measured winner triggers an original refresh with attribution; absent evidence, no winner claim (RA07).",
    src: SRC_157 + " (157K) + DIRECTIVE §14 RA07", keys: ["md:pre_pull_chooser_and_measured_winner", "md:refurbish_original", "md:topic_video_persona_learning"], covers: ["r156_measured_winner"],
    chain: "daily sweep → produceOwnContentWinnerTopics (own baseline) → intakeTopicIdeas → refurbishCompetitorIdea / assessOriginality → Command Center approval",
    status: "PARTIAL", before: "M2", intended: "M4", target: "M3", verify: "driven test", lane: "ZD1", owner: "opt-in cross-office sharing of a winner (owner decision; not built)", priority: 10,
    ev: [["lib/repurpose/refurbish-run.ts", 720, "produceOwnContentWinnerTopics", "d"], ["lib/repurpose/refurbish-run.ts", 558, "produceOwnContentWinnerTopics", "c"], ["lib/repurpose/refurbish-run.ts", 679, "REFRESH_OUTCOME_POLICY", "d"], ["lib/repurpose/refurbish-run.ts", 805, "REFRESH_OUTCOME_POLICY", "c"], ["lib/repurpose/refurbish-run.ts", 692, "chooseRefreshAdjustment", "d"], ["lib/repurpose/refurbish-run.ts", 806, "chooseRefreshAdjustment", "c"], ["lib/repurpose/refurbish-idea.ts", 88, "assessOriginality", "d"], ["lib/repurpose/actions.ts", 913, "refurbishCompetitorIdea", "d"], ["app/api/marketing/content-command/route.ts", 36, "refurbishCompetitorIdea", "c"]],
    reached: { grade: "M3", lane: "ZD1", proof: "test:wave159-zd1", evidence: "The refreshed piece's OWN measured outcome now decides what happens next, on the campaign orchestrator's ledger: won on a real sample (rate against the tenant's own baseline, impressions as the denominator) → recorded with attribution and ONE generation-2 variant that keeps the angle and moves channel; lost on a real sample → the angle is retired, the source winner is not refreshed again; unmeasured → inconclusive, no winner claim; generation 2 is the cap (a bounded loop); unreadable earlier outcomes → fail closed. Phase 2: the measured result chooses WHICH ONE variable the variant changes — a new hook (the refresh trailed its original), another channel (one of the tenant's own channels measures higher, five-post floor), or a new format (it beat its original and no measured channel is higher; formats rotate, never repeating the last) — and a loss changes the angle (retired); with nothing measured to choose by, the documented default is recorded as a default, not a finding; the choice, its evidence and the one-variable attribution rule ride the ledger row and the variant. Short of M4: the choice is a rule over measured comparisons (no model re-plans, no learning across past adjustments), opt-in cross-office sharing is not built, and every proof is SIMULATED." },
    note: "The measured-winner input Wave 156 found missing now exists (157K). Before round Z the loop did not ADJUST strategy from the refreshed piece's outcome (M4)." },
  { id: "prelisting_presell", wave: 157, band: "156–157", req: "Pre-listing and presell: a seven-day personalised programme, chapters from the approved deck, released only when the artifact is approved.",
    src: SRC_157 + " + " + SRC_158 + " + acceptance W159-32..W159-41", keys: ["md:prelisting_seven_day_scheduling", "md:prelisting_presell_send_and_release", "md:presell_chapters_from_the_approved_deck", "md:seller_intake_and_presell_chapters", "acc:G159-N04", "acc:G159-N05", "acc:G159-N06"], covers: ["z_economics_prelisting_presell", "j_seller_presell"],
    chain: "booking → planPresentationSections → presentation-section-drip cron → sweepPrelistingDeliveryGate → deliverDueSections → decideArtifactRelease → section email / portal",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "D-ID / ElevenLabs production render (owner)", priority: 14,
    ev: [["lib/listing-presentation/section-drip.ts", 2307, "deliverDueSections", "d"], ["app/api/cron/presentation-section-drip/route.ts", 40, "deliverDueSections", "c"], ["lib/listing-presentation/prelisting-delivery.ts", 443, "sweepPrelistingDeliveryGate", "d"], ["app/api/cron/presentation-section-drip/route.ts", 39, "sweepPrelistingDeliveryGate", "c"], ["lib/listing-presentation/prelisting-delivery.ts", 504, "decideArtifactRelease", "c"]],
    note: "Timing and release are correct and driven; the chapters' CONTENT is the deck's sections in order (contextual to the seller's facts, not to the seller's goal — RA09 contrast pair is ZD2's)." },
  { id: "tenant_continuity", wave: 157, band: "156–157", req: "Tenant continuity: a departing agent or cancelled sponsor keeps earned commission; self-pay conversion offered.",
    src: SRC_157 + " (157E)", keys: ["md:earned_commission_survives_a_tenant_change", "md:sponsor_cancel_self_pay_conversion", "md:departing_agent_deal_mobility"], covers: ["r157_tenant_continuity"],
    chain: "deactivation → issueSponsorConversionOffers → respond / activate → settlement route (brokeragePayoutRoute)",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "none",
    ev: [["lib/kernel/sponsor-conversion.ts", 610, "issueSponsorConversionOffers", "d"], ["app/actions/agent-deactivation.ts", 123, "issueSponsorConversionOffers", "c"], ["lib/commission/settlement-ledger.ts", 318, "brokeragePayoutRoute", "d"], ["lib/kernel/financial.ts", 1552, "brokeragePayoutRoute", "c"]],
    note: "Deterministic; complete." },
  { id: "closing_gifts", wave: 157, band: "156–157", req: "Closing gifts by tenant policy, handed off at the final walkthrough.",
    src: SRC_157 + " (157N)", keys: ["md:closing_gift_policy_and_walkthrough_handoff", "md:gift_studio"], covers: ["r157_gifts"],
    chain: "milestone → onFinalWalkthroughScheduled → requestPolicyGiftOrder → vendor order → ledger",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "gift vendor account (owner)",
    ev: [["lib/gifting/closing-gift-handoff.ts", 249, "onFinalWalkthroughScheduled", "d"], ["app/actions/transaction-milestones.ts", 559, "onFinalWalkthroughScheduled", "c"], ["lib/gifting/closing-gift-handoff.ts", 348, "requestPolicyGiftOrder", "d"], ["lib/workflow/adapters/send-gift.ts", 64, "requestPolicyGiftOrder", "c"]],
    note: "Policy-driven by design (the owner chose policy, not a model)." },
  { id: "external_activity", wave: 157, band: "156–157", req: "External activity (IDX, external sites) enters through one governed door with scope.",
    src: SRC_157 + " (157H)", keys: ["md:external_activity_governed_entry", "md:visitor_identity_first_party"], covers: ["r157_external_activity", "r_public_entry"],
    chain: "connected IDX → syncConnectedIdxActivity → external activity rows → intent",
    status: "COMPLETE WITH PROOF", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "IDX vendor connections (owner)",
    ev: [["lib/intent/external-activity.ts", 583, "syncConnectedIdxActivity", "d"], ["app/actions/lead-intelligence.ts", 1510, "syncConnectedIdxActivity", "c"]],
    note: "Governed entry; deterministic." },
  { id: "scoped_access", wave: 157, band: "156–157", req: "Scoped access and current security fixes: every seat reaches only what its roster allows; tenant from the session.",
    src: SRC_157 + " + " + SRC_159 + " (A0/A0b/F) + security seat census", keys: ["md:seat_gate_census_session_and_tenant_is_not_a_seat", "md:people_doors_contact_lead_buyer_reach", "acc:W159-07", "acc:W159-09", "acc:G159-02"], covers: ["r157_scoped_access", "r159_consent_domain_security"],
    chain: "every door → session → assertCanActOnContact / authorizeContactEdit → service client only after the gate",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZL", owner: "live RLS readback + two-tenant probes (G159-R2, G159-N28)",
    ev: [["lib/auth/contact-access.ts", 117, "assertCanActOnContact", "d"], ["lib/portal/require-contact-access.ts", 210, "assertCanActOnContact", "c"], ["lib/auth/contact-access.ts", 305, "authorizeContactEdit", "d"], ["app/actions/contacts.ts", 485, "authorizeContactEdit", "c"]],
    note: "Code-side gates are driven. Live readback has since run (WAVE159-ACCEPTANCE-GATE-LEDGER.md, N28 final2, 2026-12-16, two tenants and two offices, rolled back): 1,475 of 1,479 gating checks PASS, 0 allowed where refused, 4 INCONCLUSIVE; not re-run by wave 160. ZA2 (ZL CROSS-LANE 6): the team-lead branch of assertCanActOnContact now reads the agent's CURRENT team, so after a team transfer the old lead loses reach and the new lead has it, and an unreadable team holds access (test:wave159-za2 TEAM). ZA2 resume: the list (getContacts), the detail (getContactById), the search and the team queue apply the gate's ONE rule (teamContactInScope / teamContactOrFilter over the precedence roster), and a stale ACTIVE roster row left by a transfer keeps no reach (test:wave159-za2 TEAM-LIST, STALE); the row-security twin is OWNER SQL m1465, NOT APPLIED — until it is, a session read leaning on row security alone follows m963's stamp. Security is deterministic; M2 is the target." },

  // ── 158–159: MeetingKit, voice/avatar, trend topic pool, portals, recovery ──────────────────────────────────
  { id: "meeting_kit", wave: 158, band: "158–159", req: "MeetingKit: actual meeting materials specific to this seller (deck, booklet, box kit), private figures only in the agent copy.",
    src: SRC_158 + " (158H) + " + SRC_159 + " (Y1A)", keys: ["md:meeting_kit_is_specific_to_this_seller", "md:prelisting_meeting_kit_print_view", "md:seller_box_kit_and_deck_versions_round_y", "acc:G159-N01", "acc:G159-N02"], covers: ["r157_meeting_materials", "z_meetingkit_voice_trend_portals_recovery"],
    chain: "appointment prep chain → loadMeetingKitFacts → sellerPrepRecommendations → assembleSellerBoxKit → print / digital twin (one QR)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "rendered", lane: "ZD2", owner: "none", priority: 14,
    ev: [["lib/listing-presentation/meeting-kit.ts", 181, "loadMeetingKitFacts", "d"], ["lib/listing-presentation/box-kit-pieces.ts", 578, "loadMeetingKitFacts", "c"], ["lib/listing-presentation/box-kit-pieces.ts", 566, "assembleSellerBoxKit", "d"], ["lib/workflow-orchestrator/chains/listing-appt-prep.ts", 1052, "assembleSellerBoxKit", "c"]],
    note: "Specific to the seller's facts (good); recommendations are a fixed prep list keyed by answers. RA09 asks substantively different presentations for different sellers — a contrast pair is not yet rendered." },
  { id: "live_voice_avatar", wave: 159, band: "158–159", req: "Voice and avatar: a live session speaks with an authorized voice and face; a revoked grant stops the next turn; cloned voice needs consent.",
    src: SRC_159 + " (R6 custom-llm voice-only) + DIRECTIVE §5", keys: ["md:live_avatar_widget", "md:digital_twin_grant_ledger_and_stock_voices", "md:cloned_voice_consent", "acc:OC-C29", "acc:G159-N15"], covers: ["z_meetingkit_voice_trend_portals_recovery", "r159_visual_audio"],
    chain: "D-ID custom LLM turn → decideLiveAgentSpeech (voice grant per turn) → speech route → reply; clone → gateClonedVoice → readVoiceConsent",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZB", owner: "D-ID / ElevenLabs production keys; licensed stock voices (G159-N15)", priority: 1,
    ev: [["lib/did/speech-route.ts", 600, "decideLiveAgentSpeech", "d"], ["app/api/did/custom-llm/route.ts", 629, "decideLiveAgentSpeech", "c"], ["lib/did/speech-route.ts", 751, "gateClonedVoice", "d"], ["app/actions/phone-provisioning.ts", 96, "gateClonedVoice", "c"]],
    note: "R6: the per-turn check covers the VOICE only — a revoked LIKENESS keeps speaking until the session ends. A safety/consent defect, deterministic fix (ZB)." },
  { id: "video_pipeline", wave: 159, band: "158–159", req: "Two real video production modes with playable output (Remotion + avatar circle + allowed narration).",
    src: SRC_159 + " (V) + acceptance OC-C36 / OC-C37 / G159-08", keys: ["md:real_video_pipeline_rendition_contract_and_authorized_voice", "md:video_pipeline_reaper", "acc:OC-C36", "acc:OC-C37", "acc:G159-08"], covers: ["r159_visual_audio", "r146_welcome_videos"],
    chain: "render request → generateVideo / Remotion registry → rendition contract → resolvePlayableVideo → portal / email / SMS / social variants",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "rendered", lane: "ZB", owner: "D-ID / Remotion Lambda production (owner)", priority: 3,
    ev: [["lib/video/playable-video.ts", 215, "resolvePlayableVideo", "d"], ["lib/portal/welcome-video.ts", 254, "resolvePlayableVideo", "c"], ["lib/did/index.ts", 351, "generateVideo", "d"], ["app/actions/avatar-voice-catalog.ts", 63, "generateVideo", "c"]],
    note: "R6: clips are SIMULATED MP4s; real rendered/audio proof incomplete. Production is deterministic plumbing; the gap is evidence, not intelligence." },
  { id: "trend_topic_pool", wave: 159, band: "158–159", req: "Trend → campaign: source-permitted topics feed one pool; enough evidence routes to an original local campaign/artifact; weak or stale trends stay exploratory (RA05/RA06).",
    src: SRC_159 + " (G, Y10) + DIRECTIVE §14 RA05 / RA06", keys: ["md:topic_pool", "md:topic_intake", "md:lawful_community_trend_and_local_market_intelligence", "md:reddit_authorization_is_platform_level", "acc:W159-54", "acc:W159-55", "acc:G159-N20"], covers: ["z_meetingkit_voice_trend_portals_recovery", "j_trend_campaign"],
    chain: "source crons → intakeTopicIdeas (one pool) → runTopicIntelligencePass (decideTopicUse: stored, licensed, in-retention threads only) → redditTrendThemes (assessTrendSignal) / competitorPostThemes → corroborateTrendThemes → routeTopicEvidence (source-kind table re-ranked by measureTopicAudience) → pickTopics (topicServesConsumerPool) / startTopicRefurbish (composeTrendCampaignBrief) → executor",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD1", owner: "Reddit commercial licence (platform-level, owner)", priority: 10,
    ev: [["lib/content-intel/topic-intake.ts", 817, "intakeTopicIdeas", "d"], ["lib/newsletter/local-events.ts", 328, "intakeTopicIdeas", "c"], ["lib/content-intel/topic-themes.ts", 902, "redditTrendThemes", "d"], ["lib/content-intel/topic-intelligence.ts", 228, "redditTrendThemes", "c"], ["lib/content-intel/topic-intelligence.ts", 545, "routeTopicEvidence", "d"], ["lib/content-intel/topic-intelligence.ts", 672, "routeTopicEvidence", "c"],
      ["lib/content-intel/topic-intake.ts", 336, "decideTopicUse", "d"], ["lib/content-intel/topic-intelligence.ts", 224, "decideTopicUse", "c"], ["lib/content-intel/topic-bank.ts", 186, "topicServesConsumerPool", "c"], ["lib/content-intel/topic-themes.ts", 1062, "assessTrendSignal", "d"], ["lib/content-intel/topic-intelligence.ts", 233, "corroborateTrendThemes", "c"], ["lib/content-intel/topic-intelligence.ts", 712, "measureTopicAudience", "c"], ["lib/repurpose/refurbish-run.ts", 252, "composeTrendCampaignBrief", "c"], ["lib/content-intel/reddit-scraper.ts", 383, "takeRedditRateSlot", "c"],
      ["lib/content-intel/topic-intake.ts", 466, "composeTrendCampaignBrief", "d"], ["lib/repurpose/refurbish-run.ts", 450, "composeTrendCampaignBrief", "c"], ["lib/content-intel/search-demand.ts", 396, "siteSearchDemandProducer", "d"], ["lib/content-intel/search-demand.ts", 518, "siteSearchDemandProducer", "c"]],
    reached: { grade: "M3", lane: "ZD1", proof: "test:wave159-zd1", evidence: "One purpose gate (ideation / reproduction / outreach; deleted, superseded, expired, other-tenant, unlicensed, past-retention and personal-data rows refused) feeds every pool consumer; a trend carries velocity with its sample, question share, engagement measured against the read's own baseline or labelled, territory match, freshness and corroboration across two independent source families, and only an ACTIONABLE trend reaches a writer or starts Refurbish → Omnipresence with an objective, audience, what it teaches, an original angle, an explicit trigger and a readback set before launch; the 2-thread FSBO key is competitor intelligence, never a consumer theme; routes are re-ranked by THIS tenant's measured response per channel; the Reddit rate window holds across processes in the license's own store; with no agreement there are zero Reddit requests and the alternate is chosen by measured yield. Phase 2: what a trend teaches and its original angle are DERIVED from its own evidence — the terms its reworded questions keep returning to (single words, each in two or more questions), its question share, its territory, whether the tenant's own clients asked it too, and the sender's voice settings and stated audience — so two trends give materially different briefs and no source wording is copied; a first-party ladder producer with no external fetch (the site's own search log: the typed words never read, three-person floor, merged with consented statements through the ONE intake) feeds the pool with rights on every row, and every rung that does not run names its exact owner action. Short: the policy and the brief are deterministic (no dedicated brief model door exists), the newsletter rung has no producer, and every proof is SIMULATED." },
    note: "Before round Z: lawful intake, rising-theme thresholds and a route table that holds expired topics (good — baseline B3: a 4-thread theme rises, 1-thread themes are dropped, an expired topic routes to no_action). The route is chosen by SOURCE KIND (public question → educational video; competitor post → refurbish; 9 measured website observations → omnipresence), not by the topic's fit to this territory's audience or goal. A competitor key with 2 threads becomes the pool theme 'For sale by owner in the conversation' (B3); the newsletter planner keeps competitor themes out, the pool itself does not — RA06's exclusion must be checked on every consumer (ZD1). R6 Y10: the Reddit rate window is per process." },
  { id: "persona_portals", wave: 159, band: "158–159", req: "Persona portals: each client's portal is shaped by their persona, stage and goals (seller plan, buyer, investor, relocation).",
    src: SRC_159 + " (K3) + acceptance OC-C15 / W159-72", keys: ["md:contact_portal_by_kernel_persona_and_seller_plan_door", "md:client_portal_capabilities", "md:persona_widget_render", "acc:OC-C15", "acc:W159-72"], covers: ["z_meetingkit_voice_trend_portals_recovery", "r_public_entry"],
    chain: "portal route → resolvePortalExperience → getPersonaConfig (static PERSONA_CONFIGS) → widgets (getInvestorCriteria …)",
    status: "OPEN ENGINEERING", before: "M1", intended: "M3", target: "M2", verify: "source inspection", lane: "ZD3", owner: "none", priority: 10,
    ev: [["lib/portal/persona-config.ts", 2970, "resolvePortalExperience", "d"], ["app/portal/listing-plan/[id]/page.tsx", 297, "resolvePortalExperience", "c"], ["lib/portal/persona-config.ts", 2368, "getPersonaConfig", "d"], ["app/portal/[contactId]/properties/page.tsx", 26, "getPersonaConfig", "c"], ["lib/portal/persona-config.ts", 172, "getInvestorCriteria", "d"]],
    note: "Static configuration per persona: the investor dashboard assumes a 7% target cap rate when the client never stated one (baseline B6) — an invented number shown as the client's goal. M1 for the business function." },
  { id: "recovery_bindings", wave: 159, band: "158–159", req: "Recovery: the five remaining recovery bindings connected; failed reactions replayed without stale or duplicate side effects (RA13).",
    src: SRC_159 + " (R6 OI-Y11-2: unbound autonomous rows 203 → 5) + DIRECTIVE §11.1 row 159 + §14 RA13", keys: ["md:kernel_reaction_replay", "md:reaper_net", "md:coverage_ledger_counts_owned_live_capabilities", "acc:OC-C60", "acc:G159-20"], covers: ["r159_recovery_bindings", "z_meetingkit_voice_trend_portals_recovery", "r146_self_healing"],
    chain: "reaper net cron → runReaperNet → replayFailedKernelReactions → reactor re-run (non-acting claims skipped) → operator escalation",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M2", verify: "driven test", lane: "ZB", owner: "none", priority: 2,
    ev: [["lib/intelligence/reaper-net.ts", 361, "runReaperNet", "d"], ["app/api/cron/proactive-intelligence/route.ts", 149, "runReaperNet", "c"], ["lib/kernel/kernel-reaction-replay.ts", 175, "replayFailedKernelReactions", "d"], ["lib/intelligence/reaper-net.ts", 306, "replayFailedKernelReactions", "c"]],
    note: "R6 (OI-Y11-2): the kernel reaction replay is built and unbound autonomous rows fell 203 → 5 (3 orchestrator_event, 2 webhook — published as residual); /api/errors/collect is called by the error boundary reporter (lib/errors/error-classifier.ts:269; stale note corrected, wave 160). Still open (WAVE159-FINAL-REPORT.md:397): whether the reactor's downstream steps (kernel dispatch, sequence enrollment, portal cards) are safe to repeat, and whether they honour a person's pause or do-not-contact inside the 48-hour replay window. RA13's fault injection is not driven by this lane. Bounded recovery that re-plans (M3) follows once every row is bound." },
  { id: "net_sheet_provenance", wave: 159, band: "158–159", req: "Net-sheet provenance: every seller figure carries its source; county estimates cited; the private net sheet never leaks to seller-facing artifacts.",
    src: SRC_159 + " (C, Y1A) + acceptance W159-20..W159-31, G159-N07", keys: ["md:one_estimated_closing_cost_with_a_source", "md:seller_money_figures_have_a_source", "md:net_sheet_surprise", "acc:G159-N07"], covers: ["r159_net_sheet"],
    chain: "estimateClosingCosts / estimatePanelRows (cited) → presentation deck → agent meeting copy only",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD2", owner: "none", priority: 4,
    ev: [["lib/offers/net-sheet-calc.ts", 1218, "estimateClosingCosts", "d"], ["lib/documents/presentation-deck.ts", 447, "estimateClosingCosts", "c"], ["lib/offers/net-sheet-calc.ts", 1732, "estimatePanelRows", "d"], ["app/actions/kernel-bridges.ts", 168, "estimatePanelRows", "c"]],
    note: "R6: the net-sheet provenance block is still open. Money is deterministic: M2 complete once the block lands." },
  { id: "private_artifact_scan", wave: 159, band: "158–159", req: "Private-artifact scans: seller-private figures never reach clip audio, subtitles, inserts or QR files.",
    src: SRC_159 + " (R6) + acceptance W159-43 / G159-N07", keys: ["md:seller_box_kit_and_deck_versions_round_y", "acc:W159-43", "acc:G159-N07"], covers: ["r159_private_artifacts"],
    chain: "box kit / reel → sellerWordsWithheld / artifactCarriesLikeness → release decision",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD2", owner: "none", priority: 4,
    ev: [["lib/listing-presentation/meeting-kit.ts", 519, "sellerWordsWithheld", "d"], ["lib/listing-presentation/box-kit-pieces.ts", 147, "sellerWordsWithheld", "c"], ["lib/listing-presentation/presell-policy.ts", 138, "artifactCarriesLikeness", "d"], ["lib/listing-presentation/prelisting-delivery.ts", 253, "artifactCarriesLikeness", "c"]],
    note: "R6: the leak scan does not yet cover clip audio, subtitles, inserts or QR files. Privacy is deterministic; M2 once scanned." },
  { id: "coaching", wave: 159, band: "158–159", req: "Coaching recommendation: a coaching moment draws on this agent's evidence, links an authorized mentor, a relevant course and a proven template, and follows up the outcome.",
    src: SRC_159 + " (Y4) + acceptance G159-N10", keys: ["md:coaching_moments_by_the_agents_grant", "md:agent_coaching_loop", "md:round_y_review_coaching_and_knowledge", "acc:G159-N10"], covers: ["j_coaching", "r159_finance_coaching_knowledge"],
    chain: "weekly cron → runAgentCoaching → composeCoachingBrief (fixed threshold sentences) → coaching moments → listMyCoachingMoments (/dashboard/coaching); call → routeTeachableMoment",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD3", owner: "none", priority: 11,
    ev: [["lib/kernel/agent-coaching.ts", 434, "composeCoachingBrief", "d"], ["lib/kernel/agent-coaching.ts", 896, "composeCoachingBrief", "c"], ["lib/kernel/agent-coaching.ts", 1086, "runAgentCoaching", "d"], ["app/api/cron/agent-coaching/route.ts", 48, "runAgentCoaching", "c"], ["lib/kernel/agent-coaching.ts", 2326, "listMyCoachingMoments", "d"], ["app/dashboard/coaching/page.tsx", 174, "listMyCoachingMoments", "c"], ["lib/kernel/agent-coaching.ts", 2095, "routeTeachableMoment", "d"], ["lib/voice/call-coaching.ts", 283, "routeTeachableMoment", "c"]],
    note: "Two halves. The WEEKLY BRIEF (composeCoachingBrief) is fixed threshold sentences: two very different agents (20 tours / 1 offer vs 10 tours / 0 offers) get the same three sentences and the same focus line (baseline B2); a week-one agent is correctly told there is not enough data. The TEACHABLE MOMENT (routeTeachableMoment, test:wave159-y4 N10) does name an authorized mentor, an entitled course with a pass mark and a proven template, with reasons, and enrols nobody until the agent accepts — chosen by fixed rules (rating ≥ 4, used ≥ 3). R6 Y4: outcome measured for tour-to-offer only; mentor client-grant has no revoke door. Same-name pair to check under §6: getBuyerCoaching (lib/intelligence/coaching-engine.ts:53 and app/actions/buyer-coaching.ts:36)." },
  { id: "knowledge_academy", wave: 159, band: "158–159", req: "Knowledge: an agent or team drafts an article, authorized reviewers publish, the Academy records it.",
    src: SRC_159 + " (Y4) + acceptance G159-N14", keys: ["md:round_y_review_coaching_and_knowledge", "md:academy_education_split", "acc:G159-N14"], covers: ["r159_finance_coaching_knowledge", "r155_courses_points"],
    chain: "draft → review → publish → Academy (recordCourseAttempt / gradeQuiz on its course)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD3", owner: "none",
    ev: [["lib/academy/quiz.ts", 79, "gradeQuiz", "d"], ["lib/academy/course-completion.ts", 70, "gradeQuiz", "c"]],
    note: "Workflow is rule-based by nature (review and publish are human authority). The learning-topic generation half is in portal_questions_learning." },
  { id: "consent_two_boxes", wave: 159, band: "158–159", req: "Consent residuals: two distinct unchecked boxes with versioned texts; an opt-out holds across variants; a legacy flag without evidence authorizes nothing.",
    src: SRC_159 + " (E1, E2, Y9)", keys: ["md:legal_versions_receipts_and_two_boxes", "md:website_acknowledgment_cookie_choices_and_phone_is_not_consent", "md:every_marketing_email_unsubscribes_and_transactional_is_never_suppressed", "acc:G159-N18", "acc:G159-N23", "acc:OC-C56"], covers: ["r159_consent_domain_security"],
    chain: "consent boxes → legalReceiptVersionKey → receipts; send → enforceTCPACompliance → refuse / allow",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD3", owner: "counsel-signed texts (G159-R3); legacy tcpa_consent rows (OC-C56)", priority: 4,
    ev: [["lib/communication/tcpa-gate.ts", 205, "enforceTCPACompliance", "d"], ["lib/voicedrop/orchestrate-voicedrop-send.ts", 184, "enforceTCPACompliance", "c"], ["lib/legal/subscription-agreement.ts", 602, "legalReceiptVersionKey", "d"], ["app/actions/public/tos-acceptance.ts", 270, "legalReceiptVersionKey", "c"]],
    note: "R6 Y9 found the consent reader (answerConsentQuestion) letting a later Box-A-only submission shadow an earlier Box B for marketing questions (failing closed, but withdrawing a consent nobody withdrew), and a phone-only submission setting legacy contacts.tcpa_consent true. ZA2 fixed both readers, without touching any consent text (test:wave159-za2 P4, SIMULATED): a box answers only its own question, so an unticked Box A no longer shadows Box B; an explicit Box B 'no' still withdraws; a door's single consent keeps 'newest decides' (147A); and the reply notice alone no longer stamps the legacy TCPA flag. Still open: counsel-signed texts (G159-R3, owner) and legacy tcpa_consent rows (OC-C56)." },
  { id: "domain_sso", wave: 159, band: "158–159", req: "Domains and SSO: DNS TXT proof, exact FQDN, authorized SSO; numbers and domains granted only under verified ownership.",
    src: SRC_159 + " (Y7A, Y7B)", keys: ["md:sso_domain_proof_by_dns_txt", "md:websites_numbers_and_domains_granted_under_proof", "acc:G159-N17", "acc:G159-N26"], covers: ["r159_consent_domain_security", "r_public_entry"],
    chain: "tenant SSO → writeSsoDomainProof → provenSsoDomains → login; custom domain → ownershipIsLive → embed",
    status: "OWNER HELD", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "—", owner: "DNS records and IdP configuration per tenant (G159-N17)",
    ev: [["lib/platform/tenant-sso.ts", 948, "writeSsoDomainProof", "d"], ["app/actions/tenant-sso.ts", 310, "writeSsoDomainProof", "c"], ["lib/platform/custom-domains.ts", 966, "ownershipIsLive", "d"], ["app/actions/custom-domains.ts", 815, "ownershipIsLive", "c"]],
    note: "Identity is deterministic; code complete, live DNS owner-held." },
  { id: "lead_contact_assignment", wave: 159, band: "158–159", req: "Lead → contact assignment: leads belong to the brokerage; a qualified lead reaches the right agent by territory / office / tier; TC pools by admin rule.",
    src: SRC_159 + " (Y5, T) + CLAUDE.md §5 + acceptance OC-C18 / OC-C19 / G159-N11", keys: ["md:zip_territories_and_coordinator_pools", "md:lead_assignment_method", "md:contact_taxonomy_lead_is_not_contact_and_auto_enrich_once", "acc:OC-C18", "acc:OC-C19", "acc:G159-N11"], covers: ["j_lead_contact"],
    chain: "lead → evaluateCanonicalLeadEligibility → ISA qualification → autoAssignLead (tier / territory) → resolveAgentForContact → contact; TC → applyTcAssignmentPools",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "driven test", lane: "ZD3", owner: "office column on leads (R6 Y5) — schema decision", priority: 19,
    ev: [["lib/lead-assignment/tier-routing.ts", 589, "autoAssignLead", "d"], ["app/actions/lead-assignment/assign-lead.ts", 149, "autoAssignLead", "c"], ["lib/lead-assignment/contact-assignment.ts", 113, "resolveAgentForContact", "d"], ["lib/contact-pipeline/contact-capture.ts", 742, "resolveAgentForContact", "c"], ["lib/transactions/tc-pool.ts", 586, "applyTcAssignmentPools", "d"]],
    note: "Assignment is (and should stay) deterministic. R6 Y5: leads carry no office column, so multi-office routing is by territory only." },
  { id: "buyer_shopping_handoff", wave: 159, band: "158–159", req: "Buyer shopping handoff: preferences and external listings yield matches and a tour plan; a tour recap and the buyer's search story follow; handoff to Deal Coordinator at contract (RA10).",
    src: SRC_159 + " (J) + DIRECTIVE §14 RA10 + acceptance OC-C25 / OC-C26", keys: ["md:tour_recap_and_buyer_search_story", "md:tour_optimizer", "md:a_buyer_tour_is_a_real_lane_not_a_fabrication", "acc:OC-C25", "acc:OC-C26"], covers: ["j_buyer_handoff", "r147_buyer_experience"],
    chain: "search → searchPropertiesCore → tour planner → optimizeTourRoute → tour → runClientStoryDraftsAll (recap / search story drafts) → offer → transaction",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M3", verify: "driven test", lane: "ZD2", owner: "none", priority: 13,
    ev: [["lib/buyer-search/search-engine.ts", 241, "searchPropertiesCore", "d"], ["app/actions/portal-nl-search.ts", 134, "searchPropertiesCore", "c"], ["lib/kernel/tour-optimizer.ts", 512, "optimizeTourRoute", "d"], ["app/actions/ai-showing-management.ts", 214, "optimizeTourRoute", "c"], ["lib/kernel/client-story-drafts.ts", 636, "runClientStoryDraftsAll", "d"], ["app/api/cron/deal-health-scan/route.ts", 202, "runClientStoryDraftsAll", "c"]],
    note: "Route optimization is drive-time sequencing (deterministic); the recap is drafted from the tour's facts. The buyer's NEXT step after a tour is not planned from the recap." },
  { id: "design_to_print", wave: 159, band: "158–159", req: "Design → print: a print piece renders print-ready (bleed, folds, QR), and a tri-fold folds correctly (tuck panel narrower).",
    src: SRC_159 + " (S, Y2) + acceptance W159-69 / OC-C48", keys: ["md:printed_templates_render_with_their_qr", "acc:W159-69", "acc:OC-C48"], covers: ["j_design_print"],
    chain: "template → pageSvg (folds) → renderPrintPiecePdf → print vendor",
    status: "OPEN ENGINEERING", before: "M2", intended: "M2", target: "M2", verify: "rendered", lane: "ZT", owner: "print vendor account (owner)", priority: 8,
    ev: [["lib/design-studio/design-document.ts", 78, "trifold_letter", "d"], ["lib/design-studio/design-document.ts", 1553, "pageSvg", "d"], ["lib/documents/artifact-pdf.ts", 1347, "renderPrintPiecePdf", "d"], ["lib/buyer-consultation/consultation-render.ts", 761, "renderPrintPiecePdf", "c"]],
    note: "The workflow is real (template → pageSvg → renderPrintPiecePdf, live callers), so the grade is M2; the GEOMETRY is wrong: the tri-fold size has three EQUAL panels (folds at 264 / 528 of 792 pt — baseline B5, both first-party tri-folds, rendered and looked at), so the inside tuck panel is not narrower and a folded piece buckles. Panel order and content are sound (outside: tuck flap · back with contact and QR · front cover). Print geometry is deterministic: done is M2 with correct folds." },
  // PIN MOVED (wave 159 round QZ pass 9, lane WC): commandCenterRoleShape's definition followed to :56 (was :53 — the role-label
  // comment above it grew by three lines); same token, same file, same role. The generated doc is the integrator's to re-write.
  // PIN MOVED again (pass 9b, lane WF): :56 → :57 — a plain-words comment above the office broker's lens added one line; same
  // token, same file, same role. --write was not run (report 159WF, CROSS-LANE).
  // PIN MOVED (pass 9, lane WS): groupNavigationByJourney's definition :1567 → :1570 (navigation-config.ts — the office notice's
  // plain-words comment above it grew) and the rail's call :115 → :122 (sidebar.tsx — the denial-step-aside constant and the
  // hook's comment above it); same tokens, same files, same roles. --write was not run (report 159WS, CROSS-LANE).
  { id: "command_center", wave: 159, band: "158–159", req: "One Command Center by role: exceptions first, each manager's decision and its explanation visible (§11.2 M4 needs the explanation here).",
    src: SRC_159 + " (K1) + DIRECTIVE §11.2", keys: ["md:one_shell_seven_journeys_command_center_by_role", "md:command_center_surface", "acc:OC-C58"], covers: ["r_platform_ops", "z_kernel_arbiter_router_managers"],
    chain: "sidebar → groupNavigationByJourney; Command Center → commandCenterRoleShape → exceptions-first panel",
    status: "OPEN ENGINEERING", before: "M2", intended: "M3", target: "M3", verify: "rendered", lane: "ZC", owner: "none", priority: 12,
  // PIN MOVED (round QZ pass 11, lane YL): commandCenterRoleShape's call page.tsx:469 → :470 — the card-door import added one line
  // above it; same token, same file, same role. --write was not run (report 159YL, CROSS-LANE).
    ev: [["app/config/navigation-config.ts", 1570, "groupNavigationByJourney", "d"], ["app/components/layout/sidebar.tsx", 122, "groupNavigationByJourney", "c"], ["app/dashboard/admin/command-center/exceptions-first-panel.tsx", 57, "commandCenterRoleShape", "d"], ["app/dashboard/admin/command-center/page.tsx", 470, "commandCenterRoleShape", "c"]],
    note: "Role shape and exceptions exist; the per-decision rationale (governance block) is not rendered as a decision rail." },
  { id: "bounded_learning", wave: 108, band: "137–145", req: "Bounded, measured self-optimization: proposals evaluated against a baseline, promoted or rolled back, never unbounded.",
    src: SRC_EARLY("104–108 (earlier dependency)"), keys: ["md:self_optimizing_teams", "md:improvement_proposals"], covers: ["z_earlier_kernel"],
    chain: "team-optimization cron → runTeamOptimizationCycle → proposeImprovement → evaluate → promote / roll back (controlled learning)",
    status: "PARTIAL", before: "M3", intended: "M4", target: "M3", verify: "driven test", lane: "ZD2", owner: "live outcome data (needs real traffic)", priority: 15,
    ev: [["lib/kernel/self-optimization.ts", 653, "runTeamOptimizationCycle", "d"], ["app/api/cron/team-optimization/route.ts", 40, "runTeamOptimizationCycle", "c"], ["lib/kernel/improvement-proposals.ts", 538, "proposeImprovement", "d"], ["app/dashboard/campaigns/roi/actions.ts", 70, "proposeImprovement", "c"]],
    note: "The M4 MECHANISM exists (classes incl. follow-up timing and provider selection). It is not M4 until a measured adjustment is verified on real outcomes and explained in the Command Center." },
  { id: "platform_sentinel", wave: 146, band: "146–149", req: "Platform operations: the platform's own operator watches the subscriber fleet (risk, expiring connections, dunning) and learns from staff verdicts.",
    src: "lib/kernel/manager-registry.ts PLATFORM_MANAGERS (round 21/22) + DIRECTIVE §11.1 'platform operations'", keys: ["md:platform_capability_gates", "md:staff_admin_support_doors_reach_and_platform_role", "cron:/api/cron/platform-sentinel"], covers: ["r_platform_ops"],
    chain: "platform-sentinel cron → compose proposals → applySentinelLearning (staff verdicts) → staff surfaces",
    status: "PARTIAL", before: "M3", intended: "M3", target: "M3", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/platform/platform-sentinel.ts", 561, "applySentinelLearning", "d"], ["app/api/cron/platform-sentinel/route.ts", 87, "applySentinelLearning", "c"]],
    note: "Learns from staff verdicts (an adaptive element). Not driven by this lane; graded from source." },

  // ── 160: established capabilities that had no row (WAVE160-SUCCESSOR-PLAN finding 4). Graded from sampled source only. ──
  { id: "formwizard_esign", wave: 160, band: "160", req: "FormWizard and e-signature: a filled packet goes to the signer and the signed copy comes back.",
    src: SRC_160, keys: ["md:form_wizard_esign"], covers: [],
    chain: "buildEsignAnchorPlanAction (app/actions/buyer-offer/esign-anchor-plan.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/buyer-offer/esign-anchor-plan.ts", 28, "buildEsignAnchorPlanAction", "d"], ["app/components/form-wizard/FormWizard.tsx", 2292, "buildEsignAnchorPlanAction", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No DocuSign sandbox envelope has been submitted; no filled packet was opened by this row." },
  { id: "counteroffers", wave: 160, band: "160", req: "Counteroffers: a counter is issued on the offer of record and the chain stays readable.",
    src: SRC_160, keys: ["md:listing_offer_lifecycle"], covers: [],
    chain: "issueCounterOffer (lib/kernel/offers.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/kernel/offers.ts", 327, "issueCounterOffer", "d"], ["app/actions/buyer-offer/outside-offer-loop.ts", 237, "issueCounterOffer", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No counter rendered and read back end to end." },
  { id: "contingency_dates", wave: 160, band: "160", req: "Transaction dates and contingencies: every deadline on a deal is derived once and watched.",
    src: SRC_160, keys: ["md:contingency_deadline_tracking"], covers: [],
    chain: "ensureContingencyDeadlines (lib/transactions/contingency-deadlines.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/transactions/contingency-deadlines.ts", 91, "ensureContingencyDeadlines", "d"], ["lib/transactions/offer-bridge.ts", 602, "ensureContingencyDeadlines", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Financed and cash deals are not driven side by side." },
  { id: "closing_compliance_review", wave: 160, band: "160", req: "Closing compliance: the deal file is checked against the governing terms before close.",
    src: SRC_160, keys: ["md:closing_compliance"], covers: [],
    chain: "runClosingCompliance (lib/transactions/closing-compliance.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/transactions/closing-compliance.ts", 1254, "runClosingCompliance", "d"], ["lib/documents/scan-uploaded-document.ts", 528, "runClosingCompliance", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No end-to-end contract-to-paid journey proof." },
  { id: "cda_disbursement", wave: 160, band: "160", req: "CDA: approved, broker-signed and delivered to title with the document.",
    src: SRC_160, keys: ["md:cda_delivery_to_title"], covers: [],
    chain: "brokerSignCdaAction (app/actions/cda-portal.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/cda-portal.ts", 1137, "brokerSignCdaAction", "d"], ["app/dashboard/compliance/components/os/cda-review-panel.tsx", 144, "brokerSignCdaAction", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: The email carries an expiring link, not an attachment; no receipt from a real title company." },
  { id: "preliminary_cd", wave: 160, band: "160", req: "Preliminary CD / HUD: title returns the preliminary statement and the agent is told.",
    src: SRC_160, keys: ["md:closing_parties_settlement_agent"], covers: [],
    chain: "notifyAgentOfPreliminaryCdAction (app/actions/cda-portal.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/cda-portal.ts", 378, "notifyAgentOfPreliminaryCdAction", "d"], ["app/actions/title-portal.ts", 321, "notifyAgentOfPreliminaryCdAction", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: A corrected CD is not driven." },
  { id: "title_portal", wave: 160, band: "160", req: "Title portal: a title seat sees its deals only and returns documents and status.",
    src: SRC_160, keys: ["md:screen_fix_tg_vendor_lender_title_portals"], covers: [],
    chain: "uploadTitleDocument (app/actions/title-portal.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/title-portal.ts", 256, "uploadTitleDocument", "d"], ["app/portal/title/[transactionId]/document-upload.tsx", 128, "uploadTitleDocument", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Seat and tenant refusals are not driven by this row." },
  { id: "lender_portal", wave: 160, band: "160", req: "Lender portal: a lender-category vendor seat updates loan status on its deals only.",
    src: SRC_160, keys: ["md:lender_in_transaction"], covers: [],
    chain: "issueClearToClose (app/actions/lender-portal-actions.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/lender-portal-actions.ts", 153, "issueClearToClose", "d"], ["app/portal/lender/[transactionId]/lender-actions.tsx", 63, "issueClearToClose", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No two-lender contrast driven." },
  { id: "referral_fees_splits", wave: 160, band: "160", req: "Splits and referral fees: a payee is paid only under an executed agreement, once.",
    src: SRC_160, keys: ["md:referral_payout_posting"], covers: [],
    chain: "postReferralPayout (lib/platform/referral-payouts.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/platform/referral-payouts.ts", 251, "postReferralPayout", "d"], ["app/actions/superadmin/subscriber-referrals.ts", 254, "postReferralPayout", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Stripe test-mode payout not run." },
  { id: "voice_inbound", wave: 160, band: "160", req: "AI ISA inbound calls: answered, disclosed, and written to the contact thread.",
    src: SRC_160, keys: ["md:twilio_voice_lane"], covers: [],
    chain: "POST (app/api/voice/twilio/inbound/route.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 40,
    ev: [["app/api/voice/twilio/inbound/route.ts", 56, "POST", "l"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No sandbox call placed; the relay companion is not hosted here." },
  { id: "voice_outbound", wave: 160, band: "160", req: "AI ISA outbound calls: placed only through consent, DNC and quiet-hours gates.",
    src: SRC_160, keys: ["md:twilio_outbound_lane"], covers: [],
    chain: "POST (app/api/voice/twilio/outbound/route.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 41,
    ev: [["app/api/voice/twilio/outbound/route.ts", 60, "POST", "l"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No sandbox call placed." },
  { id: "voice_warm_transfer", wave: 160, band: "160", req: "Warm transfer: the agent hears a briefing before the caller is joined.",
    src: SRC_160, keys: ["md:voice_isa"], covers: [],
    chain: "composeWhisperBriefing (lib/voice/warm-transfer.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/voice/warm-transfer.ts", 24, "composeWhisperBriefing", "d"], ["app/api/voice/twilio/whisper/route.ts", 50, "composeWhisperBriefing", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Transfer not exercised on a real call." },
  { id: "call_recording", wave: 160, band: "160", req: "Call recording: recorded only under a disclosed policy and transcribed onto the contact.",
    src: SRC_160, keys: ["md:call_transcription_to_contact"], covers: [],
    chain: "startCallRecording (lib/voice/call-recording.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/voice/call-recording.ts", 283, "startCallRecording", "d"], ["app/api/voice/twilio/inbound/route.ts", 312, "startCallRecording", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No recording played back from a real call." },
  { id: "voicemail_drop", wave: 160, band: "160", req: "Voicemail drop: a situational message in an authorised voice, gated by consent.",
    src: SRC_160, keys: ["md:voice_drop_realism"], covers: [],
    chain: "renderVoiceDrop (lib/voice/render-voice-drop.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 44,
    ev: [["lib/voice/render-voice-drop.ts", 72, "renderVoiceDrop", "d"], ["app/api/voice/twilio/outbound/route.ts", 139, "renderVoiceDrop", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No drop delivered." },
  { id: "a2p_registration", wave: 160, band: "160", req: "A2P 10DLC registration: unapproved traffic is refused.",
    src: SRC_160, keys: ["md:a2p_auto_registration"], covers: [],
    chain: "haltVerdict (lib/voice/a2p-registration.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/voice/a2p-registration.ts", 375, "haltVerdict", "d"], ["lib/voice/carrier-registration-loop.ts", 133, "haltVerdict", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Carrier approval is owner-held; no live registration." },
  { id: "twilio_byo", wave: 160, band: "160", req: "Twilio BYO: a tenant account is used only by its own seats.",
    src: SRC_160, keys: ["md:twin_consent_stock_presenter_one_twilio_form_vt"], covers: [],
    chain: "resolveTenantTwilioCreds (lib/voice/twilio-tenancy.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/voice/twilio-tenancy.ts", 90, "resolveTenantTwilioCreds", "d"], ["app/actions/voice-tenancy.ts", 68, "resolveTenantTwilioCreds", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Cross-tenant use not driven by this row." },
  { id: "subscription_checkout", wave: 160, band: "160", req: "Subscription: checkout, activation, change and cancel.",
    src: SRC_160, keys: ["md:subscription_activation"], covers: [],
    chain: "createBrokerageBillingPortalAction (app/actions/billing.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/billing.ts", 49, "createBrokerageBillingPortalAction", "d"], ["app/dashboard/admin/billing/manage-billing-button.tsx", 16, "createBrokerageBillingPortalAction", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Stripe test-mode journey not run." },
  { id: "seat_accounting", wave: 160, band: "160", req: "Seats and tenant provisioning: paid seats are provisioned once and counted.",
    src: SRC_160, keys: ["md:tenant_seat_accounting"], covers: [],
    chain: "provisioningStepsPending (lib/kernel/tenant-creation.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/kernel/tenant-creation.ts", 341, "provisioningStepsPending", "d"], ["lib/kernel/tenant-creation.ts", 610, "provisioningStepsPending", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No sandbox subscribe-to-office journey." },
  { id: "offices_and_teams", wave: 160, band: "160", req: "Offices and teams: membership, lead and office scope.",
    src: SRC_160, keys: ["md:team_membership"], covers: [],
    chain: "addTeamMember (app/actions/admin/team-members.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/admin/team-members.ts", 88, "addTeamMember", "d"], ["app/dashboard/team/members/members-client.tsx", 57, "addTeamMember", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Office and team creation not re-driven by this row." },
  { id: "brokerage_migration", wave: 160, band: "160", req: "Brokerage migration: a member or team moves with consent; closed history stays.",
    src: SRC_160, keys: ["md:membership_transfer_and_closed_history_round_qz"], covers: [],
    chain: "requestBrokerageTransfer (lib/kernel/brokerage-transfer.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/kernel/brokerage-transfer.ts", 787, "requestBrokerageTransfer", "d"], ["app/actions/brokerage-transfer.ts", 149, "requestBrokerageTransfer", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No full migration journey on a preview tenant." },
  { id: "invites", wave: 160, band: "160", req: "Invitations: an invited person lands in the right seat once.",
    src: SRC_160, keys: ["md:a2p_and_invites"], covers: [],
    chain: "acceptUserInvitationOnFirstLogin (lib/onboarding/state-machine.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/onboarding/state-machine.ts", 63, "acceptUserInvitationOnFirstLogin", "d"], ["app/auth/callback/route.ts", 144, "acceptUserInvitationOnFirstLogin", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Invite and recovery email not opened." },
  { id: "tenant_import_export", wave: 160, band: "160", req: "Tenant import and export: rows come in and go out without loss or cross-tenant reach.",
    src: SRC_160, keys: ["md:import_export_parity"], covers: [],
    chain: "importTenantContactsAction (app/actions/superadmin/tenant-import.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/superadmin/tenant-import.ts", 43, "importTenantContactsAction", "d"], ["app/dashboard/superadmin/brokerages/[id]/tenant-import-panel.tsx", 62, "importTenantContactsAction", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Round trip not driven." },
  { id: "tenant_credentials", wave: 160, band: "160", req: "Tenant credentials: sealed, never echoed, rotation risks escalated.",
    src: SRC_160, keys: ["md:credential_authz"], covers: [],
    chain: "escalateRotationRisks (lib/security/credential-rotation.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/security/credential-rotation.ts", 123, "escalateRotationRisks", "d"], ["lib/platform/os-sentinel.ts", 367, "escalateRotationRisks", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Provider-side rotation is owner work." },
  { id: "stripe_dunning", wave: 160, band: "160", req: "Stripe dunning: a failed payment is chased in steps and access follows the policy.",
    src: SRC_160, keys: ["md:billing_dunning"], covers: [],
    chain: "runDunningSweep (lib/billing/dunning.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/billing/dunning.ts", 103, "runDunningSweep", "d"], ["app/api/cron/billing-dunning/route.ts", 45, "runDunningSweep", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No test-clock run." },
  { id: "impersonation", wave: 160, band: "160", req: "Impersonation: a support grant walks the account and never exceeds it.",
    src: SRC_160, keys: ["md:platform_impersonation"], covers: [],
    chain: "startImpersonation (lib/platform/impersonation.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/platform/impersonation.ts", 136, "startImpersonation", "d"], ["app/actions/superadmin/impersonation.ts", 143, "startImpersonation", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Driven refusals not re-run by this row." },
  { id: "support_desk", wave: 160, band: "160", req: "Support desk: a ticket is raised, escalated once on breach and answered.",
    src: SRC_160, keys: ["md:support_ticket_loop"], covers: [],
    chain: "createSupportTicket (app/actions/support.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["app/actions/support.ts", 212, "createSupportTicket", "d"], ["app/dashboard/help/help-client.tsx", 321, "createSupportTicket", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Breach escalation not driven by this row." },
  { id: "referral_router", wave: 160, band: "160", req: "Referral router: a referred person reaches the right partner and the fee follows the deal.",
    src: SRC_160, keys: ["md:referral_closing_loop"], covers: [],
    chain: "pickReferralForDeal (lib/commission/referral-payout.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 57,
    ev: [["lib/commission/referral-payout.ts", 254, "pickReferralForDeal", "d"], ["lib/commission/waterfall/03b-referral-deduction.ts", 118, "pickReferralForDeal", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Direct-book partner referral not driven." },
  { id: "household_graph", wave: 160, band: "160", req: "Household graph: members of a household are one picture, never one identity.",
    src: SRC_160, keys: ["md:household_identity_one_verdict_id"], covers: [],
    chain: "persistHouseholdFinancialCaptures (lib/enrichment/household-financials.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/enrichment/household-financials.ts", 169, "persistHouseholdFinancialCaptures", "d"], ["app/actions/lead-intelligence.ts", 3023, "persistHouseholdFinancialCaptures", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Household-member adverse case not driven by this row." },
  { id: "dnc_tcpa_scrub", wave: 160, band: "160", req: "DNC / TCPA scrub: no dial without a scrub; unavailable scrub refuses.",
    src: SRC_160, keys: ["md:outbound_call_gates"], covers: [],
    chain: "scrubAndElectPhones (lib/compliance/phone-scrub-runner.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/compliance/phone-scrub-runner.ts", 48, "scrubAndElectPhones", "d"], ["lib/compliance/phone-scrub-runner.ts", 80, "scrubAndElectPhones", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Scrub provider not exercised live." },
  { id: "skip_trace", wave: 160, band: "160", req: "Skip trace: a bought record is matched, bought once and never invented.",
    src: SRC_160, keys: ["md:reverse_skip_trace"], covers: [],
    chain: "reverseSkipTracePerson (lib/enrichment/reverse-skip-trace.ts)",
    status: "PARTIAL", before: "M2", intended: "M2", target: "M2", verify: "source inspection", lane: "—", owner: "none",
    ev: [["lib/enrichment/reverse-skip-trace.ts", 121, "reverseSkipTracePerson", "d"], ["lib/lead-pipeline/enrichment-orchestrator.ts", 747, "reverseSkipTracePerson", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No blinded match verification, so cost per usable person is unknown." },
  { id: "social_publishing", wave: 160, band: "160", req: "Social publishing: each channel gets its own payload or an honest refusal.",
    src: SRC_160, keys: ["md:social_cadence"], covers: [],
    chain: "publishToSocialPlatform (lib/social/publisher.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 61,
    ev: [["lib/social/publisher.ts", 152, "publishToSocialPlatform", "d"], ["app/actions/superadmin/platform-social.ts", 243, "publishToSocialPlatform", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Reported per-channel media defects (Wave 160 plan); app reviews are owner-held." },
  { id: "paid_ads", wave: 160, band: "160", req: "Paid ads: governed spend; a launch never reports success for work not done.",
    src: SRC_160, keys: ["md:ads_manager_governed_spend"], covers: [],
    chain: "launchAdCampaign (lib/ads/ad-creator.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 62,
    ev: [["lib/ads/ad-creator.ts", 754, "launchAdCampaign", "d"], ["app/dashboard/campaigns/ads/ads-dashboard-client.tsx", 727, "launchAdCampaign", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No live ad account; spend is owner-gated." },
  { id: "tenant_websites", wave: 160, band: "160", req: "Websites: a tenant public site with its own facts and consented capture.",
    src: SRC_160, keys: ["md:tenant_websites_and_telephone_round_qz"], covers: [],
    chain: "export default (app/site/[slug]/page.tsx)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 63,
    ev: [["app/site/[slug]/page.tsx", 185, "export default", "l"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No rendered two-tenant contrast by this row." },
  { id: "idx_listings", wave: 160, band: "160", req: "IDX: connected listings search and saved-listing behaviour on the tenant licence.",
    src: SRC_160, keys: ["md:idx_tenant_credential"], covers: [],
    chain: "sweepConnectedIdxActivity (lib/intent/external-activity.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 64,
    ev: [["lib/intent/external-activity.ts", 633, "sweepConnectedIdxActivity", "d"], ["app/api/cron/intent-campaign/route.ts", 39, "sweepConnectedIdxActivity", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: IDX connection and licence are owner-held; SIMULATED sweep only (test lane F7)." },
  { id: "seo_geo", wave: 160, band: "160", req: "SEO / GEO: public pages are findable and accurate for their market.",
    src: SRC_160, keys: ["md:seo_geo_consolidation"], covers: [],
    chain: "GET (app/api/cron/geo-citation-monitor/route.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 65,
    ev: [["app/api/cron/geo-citation-monitor/route.ts", 41, "GET", "l"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No search or answer-engine measurement." },
  { id: "presentations", wave: 160, band: "160", req: "Presentations: a listing or buyer deck from real facts, delivered and tracked.",
    src: SRC_160, keys: ["md:presentation_drip"], covers: [],
    chain: "GET (app/api/cron/presentation-section-drip/route.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 66,
    ev: [["app/api/cron/presentation-section-drip/route.ts", 33, "GET", "l"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Deck not opened by this row." },
  { id: "podcast", wave: 160, band: "160", req: "Podcast: an episode is produced, checked and distributed once.",
    src: SRC_160, keys: ["md:podcast_channel_consolidation"], covers: [],
    chain: "assemblePodcastEpisode (lib/podcast/episode-audio.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 67,
    ev: [["lib/podcast/episode-audio.ts", 37, "assemblePodcastEpisode", "d"], ["app/actions/podcast-generation.ts", 264, "assemblePodcastEpisode", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Distribution to a real directory not proven." },
  { id: "books", wave: 160, band: "160", req: "Books: a print-ready package the owner approves before publishing.",
    src: SRC_160, keys: ["md:book_publishing"], covers: [],
    chain: "buildKdpPackage (lib/lead-magnets/book-publishing-produce.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 68,
    ev: [["lib/lead-magnets/book-publishing-produce.ts", 212, "buildKdpPackage", "d"], ["app/actions/lead-magnets-actions.ts", 663, "buildKdpPackage", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Publishing is owner-held." },
  { id: "ctv", wave: 160, band: "160", req: "CTV: a spot is staged and launched only under approval and budget.",
    src: SRC_160, keys: ["md:ads_ctv_chatgpt_autonomous_lane"], covers: [],
    chain: "stageCtvCampaign (lib/ads/ctv-campaign.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 69,
    ev: [["lib/ads/ctv-campaign.ts", 344, "stageCtvCampaign", "d"], ["app/actions/ctv-ads.ts", 68, "stageCtvCampaign", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Vendor account and spend are owner-held." },
  { id: "home_valuation", wave: 160, band: "160", req: "Valuation: no figure without local evidence.",
    src: SRC_160, keys: ["md:one_cma_engine"], covers: [],
    chain: "submitHomeValueRequest (app/actions/home-value.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 70,
    ev: [["app/actions/home-value.ts", 291, "submitHomeValueRequest", "d"], ["app/components/home-value/AddressSearchForm.tsx", 158, "submitHomeValueRequest", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No-comps fallback held for Batch 6 (Wave 160 plan)." },
  { id: "showings_feedback", wave: 160, band: "160", req: "Showings and feedback: booked, confirmed, and the feedback changes the next step.",
    src: SRC_160, keys: ["md:showing_feedback_routing"], covers: [],
    chain: "dispatchViaShowingTime (lib/showings/dispatchers.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 71,
    ev: [["lib/showings/dispatchers.ts", 116, "dispatchViaShowingTime", "d"], ["app/actions/dispatch-showing.ts", 151, "dispatchViaShowingTime", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Feedback-to-next-step not driven." },
  { id: "listing_launch", wave: 160, band: "160", req: "Listing launch: every launch task and channel from one approved listing.",
    src: SRC_160, keys: ["md:launch_war_room"], covers: [],
    chain: "runLaunchWarRoom (lib/kernel/launch-war-room.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 72,
    ev: [["lib/kernel/launch-war-room.ts", 126, "runLaunchWarRoom", "d"], ["app/api/cron/launch-war-room/route.ts", 25, "runLaunchWarRoom", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: No full launch journey proof." },
  { id: "recruiting_pipeline", wave: 160, band: "160", req: "Recruiting pipeline: applicant to licensed, seated, coached agent.",
    src: SRC_160, keys: ["md:recruiting_intake_and_funnel"], covers: [],
    chain: "getRecruitingNeeds (app/actions/recruiting-roi.ts)",
    status: "PARTIAL", before: "M2", intended: "M3", target: "M2", verify: "source inspection", lane: "W160", owner: "none", priority: 73,
    ev: [["app/actions/recruiting-roi.ts", 76, "getRecruitingNeeds", "d"], ["app/dashboard/recruiting-roi/page.tsx", 170, "getRecruitingNeeds", "c"]],
    note: "Evidence: SOURCE ONLY (call sites sampled, not driven by this row). Open: Applicant-to-seat journey not driven." },
]

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// RA02 — THE NINE GOVERNANCE PLANES. The plane list is DERIVED from GOVERNANCE_VERB_MAP; this table only annotates.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
interface Plane { plane: string; ev: Ev; guard: string; pos: string; neg: string; door: "product door" | "function door" | "structural"; gap: string }
const PLANES: Plane[] = [
  { plane: "tool_boundary", ev: ["app/api/agent-assistant/tool-call/route.ts", 248, "plane: \"tool_boundary\"", "l"], guard: "test:arbiter-decision-contract",
    pos: "the speaker's confirm of the persisted hold (an authorized human under a named authority) EXECUTES once", neg: "SCOPE-001 · a model-proposed SMS with no named deterministic gate is HELD at the sink", door: "function door",
    gap: "The voice route that calls ledgerToolCall is not itself driven; the door it calls is (and by this guard, below)." },
  { plane: "delegation", ev: ["lib/kernel/manager-delegation.ts", 196, "plane: \"delegation\"", "l"], guard: "test:manager-delegation",
    pos: "A5 requestDelegation → REQUESTED", neg: "B1 a capability the assignee does NOT own", door: "product door", gap: "none found" },
  { plane: "contact_engagement", ev: ["lib/ai-isa/followup-arbiter.ts", 2152, "plane: \"contact_engagement\"", "l"], guard: "test:intent-driven-followup",
    pos: "a valid model choice becomes the plan's chosen experience", neg: "PROTECTED-CLASS-ADJACENT memory never reaches the model", door: "product door",
    gap: "The model is an injected seam (SIMULATED); no live model run." },
  { plane: "ledger_decision", ev: ["lib/kernel/action-ledger.ts", 1606, "\"ledger_decision\" : \"action_sink\"", "l"], guard: "test:wave156-m",
    pos: "a WAIT decision (recordNonAction) reads RESCHEDULE", neg: "GENERIC DOOR · withActionLedger refuses a carried decision of another tenant BEFORE the claim", door: "product door", gap: "none found" },
  { plane: "dispatch", ev: ["lib/providers/dispatch.ts", 247, "plane: \"dispatch\"", "l"], guard: "test:wave156-m",
    pos: "POSITIVE CONTROL · the same send with a valid decision reaches the dispatcher's own gates", neg: "ZERO seams, ONE decision row, typed sink_rule_gate result", door: "product door",
    gap: "Provider transports are seams; no live send (owner-held)." },
  { plane: "approval", ev: ["lib/commission/commission-term-change.ts", 351, "plane: \"approval\"", "l"], guard: "test:commission-term-change",
    pos: "the broker approves → the deal's rate moves 3% → 2.5%", neg: "ADVERSE: an agent of the same workspace who is NOT on the deal is refused", door: "product door",
    gap: "Wave 156: no approval-queue SCREEN calls approveHeldSend / releaseApprovedSend — re-check in ZC." },
  { plane: "resource", ev: ["lib/lead-pipeline/pooled-pull.ts", 374, "plane: \"resource\"", "l"], guard: "test:spend-backpressure",
    pos: "positive control: $5 of $10 → proceed", neg: "a spent approval → defer, zero records, escalate", door: "product door", gap: "none found" },
  { plane: "closing", ev: ["app/actions/cda-portal.ts", 987, "action: \"closing.cda.approve\"", "l"], guard: "test:wave159-za2",
    pos: "RA02 POSITIVE the compliance officer approves a submitted, agent-signed CDA", neg: "RA02 NEGATIVE the deal's own agent (on the deal desk) cannot approve their CDA", door: "product door",
    gap: "ZA2: structural → product door. test:wave159-za2 DRIVES approveCdaAction (the closing plane's real door, called by the CDA review screens) over the in-memory client — approved (one executed closing.cda.approve row reading ALLOW on plane closing) and refused (the deal's own agent, an unsigned CDA, another tenant: the CDA untouched, the refused row settled failed). The compliance-check self-clear refusal (decideComplianceCheckChange) also records on plane closing as DENY. Still open (CROSS-LANE, ZD3): the refusal reaches people as a code (\"forbidden\", \"agent_signoff_required\") — the review screens toast res.error. Earlier structural evidence: test:arbitration-sinks / test:wave156-m." },
  { plane: "action_sink", ev: ["lib/kernel/action-ledger.ts", 1606, "\"ledger_decision\" : \"action_sink\"", "l"], guard: "test:wave156-m",
    pos: "POSITIVE CONTROL · the same call carrying this tenant's valid decision runs once", neg: "PAYOUT · an autonomous payout on tenant policy + a deterministic check, NO decision → HOLD", door: "product door", gap: "none found — P19 closed by ZA2: a carried-decision refusal at the generic door is recorded on plane action_sink (refuseCarriedDecision passes its plane to refuseAtSink, lib/kernel/action-ledger.ts:1581); before ZA2 it read tool_boundary. test:wave159-za2 counts refusals by plane (tool_boundary HOLD 1, action_sink DENY 1) and this guard drives it below." },
]
/** A plane whose negative assertion lives in a different guard from its positive. Since ZA2 every plane's pair lives in one guard
 *  (the closing plane's earlier negative, "a caller's OWN record is kept", still stands in test:wave156-m). */
const PLANE_NEG_GUARD: Record<string, string> = {}

/** Wave 156's journey census P1–P9 (docs/operations/WAVE156-CODE-PROOFS.md, 156M round 2) — cross-reference only. */
const W156_JOURNEYS: Array<{ p: string; journey: string; then: string; now: string; caps: string[] }> = [
  { p: "P1", journey: "subscribe → seats → users → website → usage → seat removal", then: "PARTIAL", now: "PARTIAL — no single end-to-end journey proof (RA14, ZL)", caps: ["subscriber_journeys"] },
  { p: "P2", journey: "inbound → hold → approval → release", then: "DRIVEN", now: "DRIVEN — test:wave156-m, test:arbiter-decision-contract", caps: ["action_ledger_sink", "unified_inbox"] },
  { p: "P3", journey: "ingest → dedup → Lead → ISA → Contact → agent", then: "PARTIAL", now: "PARTIAL — pieces driven (test:wave159-t, test:wave159-y5); no single journey proof", caps: ["dedup_first_enrichment", "lead_contact_assignment"] },
  { p: "P4", journey: "topic / intent → channel and artifact → asset approval → response → follow-on", then: "PARTIAL", now: "PARTIAL — route table + follow-on worker; alternate follow-on not driven (RA08)", caps: ["trend_topic_pool", "campaign_follow_ons"] },
  { p: "P5", journey: "durable ding task; saved homes, sharing, notification requests", then: "PARTIAL", now: "PARTIAL — dings filed (test:portal-answer); loop to learning not closed (RA11)", caps: ["portal_questions_learning"] },
  { p: "P6", journey: "forms → activation / transaction creation → milestones", then: "PARTIAL", now: "PARTIAL — not re-driven by ZA", caps: ["booking_events"] },
  { p: "P7", journey: "CD / CDA → terms → closing compliance → payout terms", then: "PARTIAL", now: "PARTIAL — ZA2 drives the closing plane's door (approveCdaAction, approved and refused) and refuses the R6 deal-agent self-pass of a blocking compliance check (test:wave159-za2); the CD → terms → payout journey is still not one end-to-end proof", caps: ["missing_commission_close", "nine_governance_planes"] },
  { p: "P8", journey: "closing → review → anniversary / referral → Sphere → gamification", then: "PARTIAL", now: "PARTIAL — not re-driven by ZA", caps: ["courses_points"] },
  { p: "P9", journey: "outage / expired credential / dead webhook → status → operator escalation", then: "PARTIAL", now: "PARTIAL — five recovery rows unbound (R6)", caps: ["recovery_bindings", "provider_adapter_self_heal"] },
]

/** RA15 BASELINE — what each representative journey produces TODAY (before correction). Outputs are written by --baseline. */
const BASELINE: Array<{ id: string; journey: string; driver: string; guard: string; file: string; observed: "generic" | "partly contextual" | "contextual" | "geometry defect" | "invented default" | "rule-driven, driven by its guard"; summary: string; cap: string }> = [
  { id: "B1", journey: "newsletter issue", driver: "selectNewsletterSections + renderPlanForPrompt (pure)", guard: "test:newsletter-sections (B10, 59 passed)", file: "B1-newsletter.json", observed: "generic",
    summary: "Two tenants with NO verified local fact receive byte-identical writer prompts (identicalForBothTenants: true): the month's evergreen subject ('year-end: the home records worth keeping…') + one next step. With a market fact and an event the plan is a score order (market 1.10, event 0.95; a listing omitted below quality 0.40) — provenance-safe, no editorial point of view for the audience.", cap: "newsletter" },
  { id: "B2", journey: "coaching recommendation", driver: "composeCoachingBrief (pure)", guard: "test:wave159-y4 (B11, 163 passed)", file: "B2-coaching.json", observed: "generic",
    summary: "Weekly brief: Agent A (20 tours, 1 offer, 4 of 10 no-shows) and Agent B (10 tours, 0 offers, 2 of 5 no-shows) get the same three sentences and the same focus ('Tighten your appointment confirmation routine — 40% no-show rate…'); a week-one agent gets 'not enough data' (correct). The teachable-moment half (Y4) does name mentor, course and template by fixed rules.", cap: "coaching" },
  { id: "B3", journey: "trend → campaign", driver: "redditTrendThemes + routeTopicEvidence (pure)", guard: "test:wave159-g (B12, 180 passed)", file: "B3-trend.json", observed: "partly contextual",
    summary: "A 4-thread theme (1 the week before) rises with counts and a 0.6 confidence; 1-thread themes are dropped; a 2-thread FSBO competitor key becomes 'For sale by owner in the conversation'. Routes by source kind: public question → educational_video (alternates portal_article, newsletter); competitor post → refurbish; expired → no_action; 9 measured website observations → omnipresence.", cap: "trend_topic_pool" },
  { id: "B4", journey: "missing-commission close", driver: "existing journey guard (transcript)", guard: "test:wave159-y3 (70 passed)", file: "B4-missing-commission.txt", observed: "rule-driven, driven by its guard",
    summary: "At close a missing or conflicting commission becomes ONE durable exception (no amount anywhere), the payout freezes, the task re-opens with the original deadline, one escalation past it. Not driven by this baseline: the 'listed only after the next reaper sweep' gap (R6) — closed afterwards by ZA2 (test:wave159-za2 P6: listed on the same request from the exception's own record).", cap: "missing_commission_close" },
  { id: "B5", journey: "design → print", driver: "pageSvg over the two first-party tri-folds (pure) → PNG", guard: "test:wave159-y2", file: "B5-trifold.json + B5-trifold-*.svg; renders/ZA/*.png", observed: "geometry defect",
    summary: "Both tri-folds: folds at 264 / 528 of 792 pt → panels 264 / 264 / 264 (equalPanels: true). Rendered and looked at: clean layout, correct panel order, placeholders in editor mode — but no narrower tuck panel.", cap: "design_to_print" },
  { id: "B6", journey: "persona portal (investor)", driver: "getInvestorCriteria (pure)", guard: "test:wave159-k3", file: "B6-persona.json", observed: "invented default",
    summary: "No stated criteria → targetCapRate 7 and 'Buy and Hold' presented as the client's; a stated 5.5 is honoured.", cap: "persona_portals" },
  { id: "B7", journey: "lead → contact assignment", driver: "existing journey guard (transcript)", guard: "test:wave159-y5 (126 passed)", file: "B7-assignment.txt", observed: "rule-driven, driven by its guard",
    summary: "Admin-approved, versioned territory terms route the lead; coordinator pools by admin rule. Its own blind spots: leads carry no office column; an agent-session capture reads an approved territory as unapproved (falls through to the rules).", cap: "lead_contact_assignment" },
  { id: "B8", journey: "seller presell", driver: "existing journey guard (transcript)", guard: "test:wave159-y1b (39 passed)", file: "B8-presell.txt", observed: "rule-driven, driven by its guard",
    summary: "Every chapter is derived from the approved deck (version, hash, idempotency key) and speaks only the deck's words; a not-approved / awaiting / incomplete / unproduced deck is HELD. The chapters follow the deck's order for every seller.", cap: "prelisting_presell" },
  { id: "B9", journey: "buyer shopping handoff", driver: "existing journey guard (transcript)", guard: "test:wave159-j (105 passed)", file: "B9-buyer-handoff.txt", observed: "rule-driven, driven by its guard",
    summary: "The tour recap and the weekly buyer-search story are attributed to the Shopping Agent; unknown send outcomes reconcile before any re-send; a late model answer after the fast path is stale. No step plans the buyer's next action from the recap.", cap: "buyer_shopping_handoff" },
]

const BLIND_SPOTS = [
  "Historical final reports for waves 146–155 are UNAVAILABLE on this machine (not in the tree or git history). Requirements for those waves are taken from THE DIRECTIVE §11.1's dated summary, the open-loop inventory (143–147 excerpts) and MAINTENANCE_DOMAINS prose — never invented.",
  "Grades are a judgement from sampled call sites and the existing driven guards; this guard proves the cited sites EXIST and carry the symbol in code, not that the grade is right. A reviewer other than the author should re-grade.",
  "Every driven proof here is SIMULATED (in-memory client, injected seams). No live database, provider or model was touched. Live verification is owner-held (release states 2–5).",
  "The trust-class census (Wave 156: 52 unstated autonomous sites) was NOT re-counted — a whole-tree scan is outside this lane's budget.",
  "RA02: all nine planes have a driven guard at a product or function door (the closing plane since ZA2 — test:wave159-za2 drives approveCdaAction; before it the plane was structural only). ZA itself drives the shared sink (tool_boundary + action_sink + ledger_decision rows) and the decision vocabulary of all nine. Every one of those drives is SIMULATED.",
  "The REQUIRED list's phrases are checked against THE DIRECTIVE and Z-LANES only when those files are on the machine (they are not in CI); elsewhere the frozen list stands.",
  "The generated doc embeds live registry counts: after another lane adds a maintenance domain or acceptance row, run --write again (a stale doc fails this guard by design).",
]

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// LANE UPGRADES — Z-LANES-B2: "add annotation rows for the capabilities you upgrade, keyed by existing ids, with before→after
// grades and evidence". The CAPS grades above are the BASELINE and are never rewritten; a lane records what it moved here.
// Each row names an existing CAPS id; `before` / `statusBefore` must equal that row's baseline; `after` may not exceed the
// row's intended grade nor fall below its baseline (a regression is a CAPS `degraded` flag, not an upgrade); the evidence is
// judged exactly like every other citation; the guard must be a package script. A row whose grade did not move says so —
// better evidence at the same grade is recorded, never inflated. `note` says what changed AND what is still short.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
interface Upgrade {
  /** An existing CAPS id. */
  id: string
  lane: Lane
  /** The gate(s) and punch-list item(s) that moved it. */
  gate: string
  before: Grade
  after: Grade
  statusBefore: Status
  statusAfter: Status
  verify: Verify
  /** The package script that proves the after-state (red at the base tree). */
  guard: string
  ev: Ev[]
  note: string
}
// FIXTURE MOVED (wave 160 F7): persona-config, journey-tasks and coaching page citations follow their tokens (same files, tokens, roles).
const UPGRADES: Upgrade[] = [
  // ── Batch 1 (ZB, ZS, ZT, ZC, ZL) — recorded by the integrator from each lane's report: these lanes ran before the B2
  // instruction that asks a lane to write its own row. Where a lane self-graded higher than the code supports, the
  // integrator's grade is the one recorded and the note says so.
  { id: "live_voice_avatar", lane: "ZB", gate: "Z16 · P1", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zb",
    ev: [["app/api/did/custom-llm/route.ts", 629, "decideLiveAgentSpeech", "c"], ["lib/did/speech-route.ts", 622, "faceOfSessionTwin", "d"], ["app/api/did/custom-llm/route.ts", 632, "endLiveSessionOnRefusal", "c"], ["app/api/did/custom-llm/route.ts", 841, "endLiveSessionOnRefusal", "d"]],
    note: "GRADE UNCHANGED (a fix, not intelligence: P1). Was: each live-agent turn asked the VOICE grant only, so a withdrawn face grant kept an open session portraying the person until the visitor left. Now every turn re-asks the face the session's door opened and the voice together (faceOfSessionTwin), and a refusal speaks nothing and ends the session (endLiveSessionOnRefusal); the Simli relay leg, refused 401 on every turn before, answers (M0 → M2 for that leg). Still short: the session's last frame can stay on screen idle until the vendor closes it (noted by ZM on Z16); no live D-ID, Simli or ElevenLabs session was opened — production keys and licensed stock voices are owner-held; every proof is SIMULATED." },
  { id: "recovery_bindings", lane: "ZB", gate: "Z18 · RA13 · P2", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zb",
    ev: [["lib/kernel/kernel-reaction-replay.ts", 328, "replayFailedOrchestratorReactions", "d"], ["lib/intelligence/reaper-net.ts", 308, "replayFailedOrchestratorReactions", "c"], ["lib/kernel/ingress-reconciliation.ts", 340, "runIngressReconciliation", "d"], ["app/api/cron/deal-health-scan/route.ts", 185, "runIngressReconciliation", "c"]],
    note: "GRADE UNCHANGED (recovery is deterministic; M3 needs a re-plan, which nothing does). Was: five autonomous rows unbound (3 orchestrator_event, 2 webhook) and a failed orchestrator reaction was a log line plus a processed stamp. Now unbound rows are 5 → 0 (none deleted): a failed reaction leaves a receipt and is replayed on a bounded health lane that honours a pause or a do-not-contact set after the original failure; the whisper-bridge and Stripe vendor webhooks dead-letter, replay in order and escalate to a person past an abandon cap. Still short: unknown-outcome reconciliation does no provider lookups (owner-held); every proof is SIMULATED." },
  { id: "design_studio", lane: "ZS", gate: "Z05 · Z06 · P9", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "rendered", guard: "test:wave159-zs",
    ev: [["lib/design-studio/design-document.ts", 2522, "rotateLayers", "d"], ["app/dashboard/marketing/studio/components/design-studio-editor.tsx", 890, "rotateLayers", "c"], ["lib/design-studio/design-document.ts", 2439, "groupLayers", "d"], ["app/dashboard/marketing/studio/components/design-studio-editor.tsx", 672, "groupLayers", "c"], ["lib/design-studio/design-document.ts", 2638, "toggleLayerFlag", "d"]],
    note: "GRADE HELD AT M2 BY THE INTEGRATOR (the lane self-graded M3). Was: a basic layer editor — single select, four handles, up/down reorder, whole-layer text style, no rotate or gradient. Now: multi and marquee select, eight handles with aspect lock, rotation, smart guides and equal spacing; a layer tree with rename, drag reorder, hide/show, lock and groups; per-run rich text with a visible fit warning; masks, focal point, linear and radial brand gradients, opacity and blend; a brand panel where every field shows its source and an unverified field is held; the SVG and the PDF agree. That is a far stronger editor, but nothing in it plans from context — §11.2 M3 is agentic planning, and a feature-rich editor is not that. Still short: no context-aware layout or copy suggestion; the visual bar is judged on renders, not on a running app with real tenant data." },
  { id: "design_to_print", lane: "ZT", gate: "Z03 · Z04 · P8", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "rendered", guard: "test:wave159-zt",
    ev: [["lib/design-studio/template-copy.ts", 349, "trifoldPanelWidthsPt", "d"], ["lib/design-studio/design-document.ts", 63, "trifoldPanelWidthsPt", "c"], ["lib/design-studio/design-document.ts", 93, "designFolds", "d"], ["lib/design-studio/design-document.ts", 1943, "designFolds", "c"], ["lib/design-studio/design-document.ts", 1929, "printQaFindings", "d"], ["lib/design-studio/design-document.ts", 2116, "printQaFindings", "c"]],
    note: "GRADE UNCHANGED (print geometry is deterministic: M2 is complete once correct). Was: one page with equal-thirds creases at 264 / 528 of 792 pt and no narrower tuck panel. Now a two-sided letter tri-fold on the printer's roll fold (tuck panel narrower, panel order mirrored between sides), read per page by every rule; one print judge (crease, trim, bleed, quiet zone, legible size, ppi, imprint) refuses durably with a receipt at save, approval and export. ZT2 added an embedded display face and premium template families (27 of 30 self-scored ≥ 22/25; independent integrator scores sit lower — see the final report). Still short: the fold has not been printed and measured on paper (Z04, owner-held with the print vendor account); printer's marks are built but opt-in with no product caller." },
  // PIN MOVED (wave 159 round QZ pass 8, lane VE): the five command_center citations follow their tokens to the lines lane VE's
  // edits moved them to (same tokens, same files, same d/c roles); the generated doc is the integrator's to re-write after merge.
  // PIN MOVED again (pass 9, lane WC): the same five tokens, followed to the lines lane WC's edits moved them to (decisionRailFor
  // :254 → :257, DecisionRail :1588 → :1645 and its call :586 → :590, the decisionOutcomeOf call :1828 → :1917); page.tsx:524
  // is unmoved. The generated doc is again the integrator's to re-write (report 159WC, CROSS-LANE).
  // PIN MOVED again (pass 9b, lane WF): the same five tokens, followed to the lines lane WF's edits moved them to (decisionRailFor
  // :257 → :290, its call page.tsx:524 → :529, DecisionRail :1645 → :1679 and its call :590 → :603, the decisionOutcomeOf call
  // :1917 → :1951). The generated doc is again the integrator's to re-write (report 159WF, CROSS-LANE); --write was not run.
  // PIN MOVED again (pass 9i, lane WK): the same tokens, followed to the lines lane WK's edits moved them to (decisionRailFor
  // :307 → :327, DecisionRail :1727 → :1763, the decisionOutcomeOf call :2002 → :2040); page.tsx:530 and :604 are unmoved. The
  // generated doc is again the integrator's to re-write (report 159WK, CROSS-LANE); --write was not run.
  { id: "command_center", lane: "ZC", gate: "Z01 · Z02 · P19", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zc",
  // PIN MOVED again (round QZ pass 11, lane YL): the same tokens, followed to the lines lane YL's edits moved them to (decisionRailFor
  // :275 → :292, its call page.tsx:548 → :567, DecisionRail :1761 → :1777 and its call :622 → :655, the decisionOutcomeOf call
  // :2048 → :2067 — the client's two were already off at f20569253, :1770 and :2057). Same tokens, files and d/c roles; the
  // generated doc is again the integrator's to re-write (report 159YL, CROSS-LANE); --write was not run.
    ev: [["app/dashboard/admin/command-center/exceptions-first-panel.tsx", 292, "decisionRailFor", "d"], ["app/dashboard/admin/command-center/page.tsx", 567, "decisionRailFor", "c"], ["app/dashboard/admin/command-center/command-center-client.tsx", 1777, "DecisionRail", "d"], ["app/dashboard/admin/command-center/page.tsx", 655, "DecisionRail", "c"], ["app/dashboard/admin/command-center/command-center-client.tsx", 2067, "decisionOutcomeOf", "c"]],
    note: "GRADE UNCHANGED (the surface shows decisions; it does not make them). Was: the per-decision rationale was not rendered, and the loader's draft list reached every browser whatever the seat. Now a decision rail: every proposal card shows why (the manager's reasoning), freshness, confidence, next step, owner, deadline and compliance state; only the buttons the door accepts are offered (eight seats agree with the door); review seats and platform staff no longer receive drafts they cannot act on; a refused approve/reject shows the door's own words (review repair C3). This makes the §11.2 M4 'explanation visible' requirement true for the queue; it does not raise any manager's own grade. Still short: The ledger now grades it PARTIAL: the P1 R2E-04 that was underneath every view (row security let an agent read every listing's private terms and a TC read tenant-wide; since closed: the code half plus m1388 and m1472, applied live 2026-12-16 and read back, per WAVE159-ACCEPTANCE-GATE-LEDGER.md); the rail's own reach is proven only SIMULATED." },
  { id: "lead_contact_assignment", lane: "ZL", gate: "Z10 · Z11 · RA04", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zl",
    ev: [["lib/lead-assignment/rule-matcher.ts", 507, "rankAgentsForClient", "d"], ["lib/lead-assignment/capacity-pick.ts", 142, "rankAgentsForClient", "c"]],
    note: "GRADE AT THE ROW'S INTENDED M2 (the routing scorer itself is M3-shaped). Was: converting a lead never compared the lead's tenant (cross-tenant promotion possible); refused settings and roster reads read as empty; a coverage redirect accepted an inactive or foreign cover; manual overrides lost updates and carried no reason; concurrent distribution could double-assign. Now: the converter refuses a foreign lead before any write; every settings / roster / workload read fails closed; covers must be active and in the tenant; an outreach opt-out is checked before routing; overrides are reasoned and compare-and-set; claims are counted. Routing ranks by the client's needs before agent convenience (rankAgentsForClient: language, explicit constraints, ranked alternatives, the reason recorded). Still short: no outcome feedback into routing and no Command Center display (so not M4); the office column on leads is a schema decision (owner); every proof is SIMULATED." },
  // ── ZD2 (them-first seller / buyer / campaign intelligence and video paths) ──────────────────────────────────
  { id: "readiness_dimensions", lane: "ZD2", gate: "RA03 · P18", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/intent/moving-moments.ts", 645, "recommendReadinessPlay", "d"], ["lib/intent/moving-moments.ts", 617, "recommendReadinessPlay", "c"], ["lib/intent/movement-signals.ts", 1307, "recommended: plays?.recommended", "l"], ["lib/ai-isa/followup-arbiter.ts", 1507, "recOpt", "c"], ["lib/intent/movement-signals.ts", 1185, "readMeasuredPlayHistory", "d"], ["lib/intent/movement-signals.ts", 1333, "readMeasuredPlayHistory", "c"]],
    note: "Was: one fixed play per dimension. Now the door chooses ONE play per person from every dimension together with their persona, their timeline bucket (1-3 / 3-6 / 6-12) and their consent — artifact, writer brief, cadence and a them-first why — persisted on the moment summary; the arbiter's writer prefers it when it rides the chosen mode. Driven: a downsizing seller (1-3) is invited to a conversation, a first-time buyer (6-12) is educated; an opt-out stays quiet, their own 'staying put' is watched, no evidence sends nothing; no dollar figure in any brief. Round Z, batch 2 addendum (RA03 learning): the choice now CONSULTS this person's measured outcomes of earlier plays — the movement ledger's own closed rows (movement_signals.outcome against the play each row's moment recommended, tenant- and contact-pinned, an unreadable ledger said and the play then labelled inferred): a play that went unanswered at least twice with them and never landed yields to an eligible play that did land with them, and every recommendation is labelled measured or inferred; nothing measured opens a gate (an opt-out stays quiet). Contrast pair driven: same person, same context, different measured history → a different play (red at base and before this addendum). Still short: the measured rule is a threshold over one person's rows, not learned across people; the movement-signals → arbiter → send leg is proven by stripped source, not driven end to end; the cadence is a per-bucket table." },
  { id: "movement_intelligence", lane: "ZD2", gate: "RA03", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/intent/moving-moments.ts", 587, "readinessPlays", "d"], ["lib/intent/movement-signals.ts", 1647, "readinessPlays", "c"]],
    note: "GRADE UNCHANGED. RA03's contrast pair is now driven at the door (same door, different context → a different play, artifact, brief and cadence; contradicting words → watch; an opt-out → quiet). It is still not driven end to end from a real signal through the arbiter to a send, which is what this row's baseline names as missing." },
  { id: "campaign_follow_ons", lane: "ZD2", gate: "RA08 · P17", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/direct-mail/orchestrate-bundle-send.ts", 491, "chooseNextBundleItem", "d"], ["lib/direct-mail/orchestrate-bundle-send.ts", 656, "chooseNextBundleItem", "c"], ["lib/direct-mail/orchestrate-bundle-send.ts", 867, "persistNextFollowOn", "c"], ["lib/direct-mail/orchestrate-bundle-send.ts", 982, "stopChain", "c"], ["lib/direct-mail/orchestrate-bundle-send.ts", 597, "readMeasuredChannelHistory", "d"], ["lib/direct-mail/orchestrate-bundle-send.ts", 597, "readMeasuredChannelHistory", "c"]],
    note: "Was: the bundle's fixed order (the gap this row's baseline names). Now the next piece is chosen from what just happened: a refusal closes that channel family and the next piece goes by another channel; a provider failure moves off the failing channel; a send keeps the author's order with timing left to the arbiter; a reply records its choice and stops the chain. Every passed-over piece leaves a cancelled task with its why and the chosen piece carries the decision record. Driven through orchestrateBundleSend over the in-memory database with a refusing send seam (exactly one send attempted). RA08 learning (round Z, batch 2 addendum): after a send, the choice now CONSULTS this contact's measured first-party outcomes in the reconciliation ledger (outcome_reconciliations, tenant- and contact-pinned) — a channel family contradicted at least twice and never confirmed is passed over for a later piece whose family has a confirmed outcome, and every choice is labelled measured or inferred with the counts it rests on; an unreadable ledger keeps the author's order, labelled inferred. Contrast pair driven at the door: same bundle, same send, different measured history → a different next piece (red at base). Still short: the measured rule is a threshold over one contact's ledger, not a learned model across contacts (M4); the contact's stated channel preference is not weighed; surfacing the decision record in the Command Center is lane ZC's." },
  { id: "private_artifact_scan", lane: "ZD2", gate: "P5 (SECURITY) · RA09 privacy negatives", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/cma/customer-facing-guard.ts", 333, "findSellerPrivateFigures", "d"], ["lib/cma/customer-facing-guard.ts", 314, "writtenAmounts", "d"], ["lib/listing-presentation/section-render.ts", 443, "findSellerPrivateFigures", "c"], ["lib/listing-presentation/section-drip.ts", 1278, "touchPrivateFigureHold", "d"], ["lib/listing-presentation/section-drip.ts", 1283, "findSellerPrivateFigures", "c"], ["lib/listing-presentation/section-drip.ts", 3489, "touchPrivateFigureHold", "c"], ["lib/listing-presentation/box-kit-pieces.ts", 616, "findSellerPrivateFigures", "c"], ["lib/documents/presentation-deck.ts", 488, "screenSellerPlanPieces", "d"], ["app/portal/listing-plan/[id]/page.tsx", 376, "screenSellerPlanPieces", "c"]],
    note: "Was: the leak scan missed clip audio, subtitles, inserts and the QR-served page. Now THIS seller's figures (estimate range, proceeds, payoff, list price) are screened by value before a clip is staged (narration, captions, bullets, title, share card), before each chapter touch is sent, before an insert is printed, and on the QR-served plan page, which fails closed when the screen cannot run; a hit names a label, never the amount. Driven: the plan-page screen over the in-memory database (withheld, tenant-pinned, fail-closed). Round Z, batch 2 addendum: the screen now reads a figure however it is written — spelled out ('four hundred thirty-two thousand five hundred'), with a magnitude ('$420K', '420k', '420 grand', '0.42 million'), as a written or digit range, or hedged ('the low 400s') — matched by value within the figure's own rounding, while years, rooms, square feet, an address number, a decade, a count of homes and a link pass (positive controls). Clip staging is DRIVEN (renderSectionsForPresentation over the in-memory database, the model a seam): narration speaking the estimate in words, or its range in words, is refused and no clip is staged; an unreadable presentation or section list refuses instead of staging (the section read was a swallowed refusal); a dollar range is scrubbed whole (the scrub left 'the right priceK'). The chapter touch is DRIVEN through its pure decision (touchPrivateFigureHold over composeSectionEmail's output), which the sender calls before anything is dispatched. Still short: the sender itself is reached only through that seam (dispatchEmail needs a provider); the QR image encodes only a link and is not itself scanned." },
  { id: "prelisting_presell", lane: "ZD2", gate: "RA09 · P16", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/listing-presentation/section-drip.ts", 97, "sellerChapterOrder", "d"], ["lib/listing-presentation/section-drip.ts", 1660, "sellerChapterOrder", "c"]],
    note: "Was: every seller's chapters in the deck's order (the gap this row's baseline names). Now the order and the emphasis come from THIS seller's situation: an appointment within 48 hours leads with the market and the price evidence and keeps the credentials brief; no questionnaire answered leads with the questions that shape the plan; an older home or named repairs bring the pricing evidence forward; the seller's biggest worry (showings, timing, price, condition) lifts the chapter that answers it — each chapter carries why it moved, the introduction stays first and the close last, and a buyer consultation is never re-ordered. Contrast pair DRIVEN at materializePresentationSections over the in-memory database (two sellers, same deck, different facts → different order, emphasis and reasons; red at base). Still short: emphasis does not yet shorten a chapter's narration (a brief chapter is the same length); the production render is owner-held (D-ID / ElevenLabs)." },
  { id: "meeting_kit", lane: "ZD2", gate: "RA09 · P16", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/cma/seller-upgrades.ts", 566, "sellerPrepRecommendations", "d"], ["lib/cma/seller-upgrades.ts", 557, "sellerWorryThemes", "d"], ["lib/cma/seller-upgrades.ts", 601, "sellerWorryThemes", "c"]],
    note: "GRADE UNCHANGED (this row is graded on a RENDERED contrast pair). Was: a fixed prep list keyed by answers. Now the prep plan also derives from the PROPERTY's facts (a home built 30+ years ago adds a pre-listing inspection; before 1978, the lead-based paint disclosure, citing the property record) and from the seller's stated worry (one item that answers it, citing the worry without quoting it); the kit folds a worry item into its own worry line so the booklet page does not overflow. Driven: the same answers on two different properties, and the same property with two different worries, give different plans. Still short: the contrast pair is driven, not rendered as two booklets — the render is what moves this row." },
  { id: "buyer_shopping_handoff", lane: "ZD2", gate: "RA10 · P16", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/kernel/tour-optimizer.ts", 428, "planBuyerNextStep", "d"], ["lib/kernel/tour-optimizer.ts", 862, "planBuyerNextStep", "c"], ["lib/kernel/tour-optimizer.ts", 730, "readBuyerJourneyFacts", "d"], ["lib/kernel/tour-optimizer.ts", 860, "readBuyerJourneyFacts", "c"]],
    note: "Was: the recap was drafted and the buyer's NEXT step was not planned (the gap this row's baseline names). Now the tour recap plans the next stage from the buyer's own ratings and journey — another showing, offer preparation, or the deal desk once under contract — and hands off WITH context and consent: the channel is the one the buyer permitted (an opt-out wins), the lender is found as a vendor CATEGORY (CLAUDE.md section 4) and asked for only with the buyer's consent, an unassigned buyer goes to the brokerage desk (never an agent's lead desk), an agent in another office or inactive is not handed the buyer, and the words the buyer sees pass the fair-housing scan and carry no figure and no record id. A manager signal carries the handoff. Driven through pushTourRecap over the in-memory database with positives and negatives. Still short: the deal desk RECEIVES a signal, its intake is not driven here; offer drafting is not started from the plan." },
  { id: "media_producing_paths", lane: "ZD2", gate: "Z17 (non-video)", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/documents/artifact-producer.ts", 826, "planArtifactChannelVariants", "d"], ["lib/documents/artifact-producer.ts", 874, "artifactChannelVariantsFor", "d"], ["app/actions/artifact-pdf-actions.ts", 230, "artifactChannelVariantsFor", "c"]],
    note: "GRADE UNCHANGED (the artifact CHOICE is still a rule table by situation kind). Z17: one approved file now has email, text-message, portal and mail variants that carry the SAME bytes (layout kept), a door link minted for the recipient, that channel's required legal lines (license line, Equal Housing Opportunity, postal address, opt-out wording) and the recipient's own permission — a variant that cannot carry one of those is refused with its reason, never sent without it. Reached from the studio shelf ('How it goes out'), session-gated, needing the separate send authority. Driven at the door and the library over the in-memory database; links proven by opening each grant with the door's sealer. Still short: no producer writes a first-page thumbnail yet (variants go without an image, never a broken one); no link shortener; nothing is rendered; video placements are lane ZV's." },
  { id: "net_sheet_provenance", lane: "ZD2", gate: "P5 · RA09 private net sheet", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/offers/net-sheet-calc.ts", 1787, "netSheetProvenance", "d"], ["lib/documents/presentation-deck.ts", 463, "netSheetProvenanceFor", "d"], ["lib/documents/presentation-deck.ts", 522, "netSheetProvenanceFor", "c"], ["lib/documents/presentation-deck.ts", 644, "netSheetProvenanceFor", "c"]],
    note: "Was: no provenance block. Now the agent-only net sheet carries how its figures were made — version, assumptions, dates and the variable fees the agent confirms — on the staff appendix and as a slide in the agent's meeting deck; with no stored net sheet it says so instead of inventing figures. Driven over the in-memory database. Still short: the deck slide and the appendix are proven by stripped source, not a rendered page; the 'never leaks' half of this requirement is private_artifact_scan, itself PARTIAL." },
  { id: "video_pipeline", lane: "ZD2", gate: "Z14 · RA09", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "rendered", guard: "test:wave159-zd2",
    ev: [["lib/video/cinema-finish.ts", 807, "deckPortraitFit", "d"], ["remotion/ListingPresentationSlide.tsx", 369, "deckPortraitFit", "c"]],
    note: "GRADE UNCHANGED (the gap is evidence, not intelligence). Z14: the deck layout was landscape-only — on 9:16 the presenter column squeezed the content and the captions sat over the last bullet. Now a portrait frame gets a brand band with the circular presenter inside it, content full width ending above the caption band, type scaled rather than clipped (deckPortraitFit); landscape content also ends above the caption stack. Rendered and inspected as stills at 16:9 and 9:16 (market chapter and title card). Still short: no 9:16 ListingSectionReel is registered (a composition row is integrator / owner work); stills only, no motion or audio render; real avatar and Lambda output is owner-held." },
  { id: "live_voice_avatar", lane: "ZD2", gate: "Z15", before: "M2", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "OPEN ENGINEERING", verify: "driven test", guard: "test:wave159-zd2",
    ev: [["lib/did/speech-route.ts", 957, "speechReceiptPlan", "d"], ["lib/did/speech-route.ts", 1003, "voiceSourceRows", "d"], ["app/dashboard/settings/twin-studio/page.tsx", 107, "voiceSourceRows", "c"]],
    note: "GRADE AND STATUS UNCHANGED. Z15: the personal video, the slide-narrated chapter, the live agent and the backup face now have one receipt plan each — four distinct receipt sets, the voice billed once at most (bundled speech books no voice charge; a clone through our key is one charge, on the render) — and Twin Studio shows where the twin's voice comes from in vendor-neutral words. Still short: the plan is a statement the Settings page reads and that is checked against the router for one case; the booking doors (render, live-agent turn, backup-face session) are not driven against it. The per-turn face-and-voice re-check that this row's baseline names is ZB's (Batch 1, merged before this lane; built on, not redone) — the status change belongs to ZB's record, not this one." },
  // ── ZD3 (knowledge and coaching that learn; persona portals; one inbox; journeys per tenant shape) ─────────────
  { id: "coaching", lane: "ZD3", gate: "Z21 · RA11 · RA14 · P14 · CL", before: "M2", after: "M3", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd3",
    ev: [["lib/kernel/agent-coaching.ts", 434, "composeCoachingBrief", "d"], ["lib/kernel/agent-coaching.ts", 401, "peerContextFor", "d"], ["lib/kernel/agent-coaching.ts", 863, "peerContextFor", "c"], ["lib/kernel/agent-coaching.ts", 896, "composeCoachingBrief", "c"], ["lib/kernel/agent-coaching.ts", 308, "learnedNextPlan", "d"], ["lib/kernel/agent-coaching.ts", 604, "learnedNextPlan", "c"], ["lib/kernel/agent-coaching.ts", 795, "coachingHistoryFor", "d"], ["lib/kernel/agent-coaching.ts", 862, "coachingHistoryFor", "c"], ["app/dashboard/coaching/coaching-dashboard-client.tsx", 751, "weeklyReport.next_plan.label", "l"], ["app/dashboard/coaching/page.tsx", 60, "getAgentWeeklyReport", "c"], ["lib/kernel/agent-coaching.ts", 1415, "coachingHelpLadder", "d"], ["lib/kernel/agent-coaching.ts", 1583, "coachingHelpLadder", "c"], ["lib/kernel/agent-coaching.ts", 2431, "revokeMentorClientContext", "d"], ["app/actions/onboarding/mentor-session.ts", 389, "revokeMentorClientContext", "c"], ["app/dashboard/coaching/coaching-extras.tsx", 56, "revokeClientShareAction", "c"], ["app/dashboard/coaching/page.tsx", 132, "getBuyerCoaching", "c"]],
    note: "Was: one weekly brief from fixed thresholds — two agents with different numbers got the same advice, and a mentor's client share could only expire. Now the brief ranks THIS agent's leaks by how far past the flag point each sits, against her office's (else brokerage's) median — two agents with the B2 numbers get different focuses ('Cold book first' vs 'Tour to offer first'), each with its evidence and the runner-up it beat; last week's focus is re-measured from the stored brief, and one that moved gives way. Phase 2 (gate CL): when a focus STALLS, the next approach is picked from HER OWN measured record (coachingHistoryFor reads her stored briefs and moment outcomes): each approach available to her now (a mentor play only with an assigned mentor, a course play only with a course that teaches it and that she has not passed) is scored by what moved her metrics when she used it before. Two agents with the same stalled leak and different histories get different next approaches, each naming its evidence; with no usable history the standard step is used and LABELLED as such; a refused read says 'could not be read', never 'no record'; another tenant's rows are not her record. A teachable moment leads by the safe-failure ladder (assigned mentor → course with a quiz she has not passed → proven template → one question), never an invented resource, and its outcome is measured. The agent can end a mentor share early (revokeClientShareAction, receipted). Still short of M4: the approaches are a fixed catalogue per leak (chosen by her measured deltas, never generated); the competency model is stubbed in the proof; each coaching page view writes up to ten buyer-card receipts." },
  { id: "persona_portals", lane: "ZD3", gate: "P11 · RA14 · PF", before: "M1", after: "M2", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd3",
    ev: [["lib/portal/persona-config.ts", 172, "getInvestorCriteria", "d"], ["lib/portal/persona-config.ts", 2508, "planPersonaRecommendations", "d"], ["app/actions/ai-client-portal.ts", 108, "planPersonaRecommendations", "c"], ["lib/property/rent-estimate.ts", 383, "capRateFromProviderRent", "d"], ["app/actions/ai-client-portal.ts", 181, "capRateFromProviderRent", "c"], ["app/actions/ai-client-portal.ts", 181, "estimateMonthlyRentFromComps", "c"], ["app/components/portal/PersonaPropertiesDashboard.tsx", 1329, "investorCriteriaAsks", "c"], ["app/components/portal/PersonaPropertiesDashboard.tsx", 1365, "renderPickedForYou", "c"], ["lib/portal/persona-config.ts", 188, "statedInvestorCriteriaFromForm", "d"], ["app/actions/journey-tasks.ts", 163, "statedInvestorCriteriaFromForm", "c"]],
    note: "Was: an investor who stated nothing was shown a 7% target cap rate and 'Buy and Hold' as her own goal (baseline B6), and phase 1 still ranked her by price per square foot, a goal chosen for her. Now (gate PF) the list is ranked by what the client STATED: Buy and Hold and House Hacking on income (homes that clear her stated cap-rate target first, then sourced cap rate, HOA, price per square foot), Fix and Flip and BRRRR on buying below value (price per square foot, oldest construction, time on market), Wholesale on time on market — three strategies, three orders, each explained. No strategy, or one outside the list: newest first, said, and the strategy is asked first. A first-time buyer's STATED budget and minimum beds and baths partition the list; an inferred value never filters, and a missing budget is asked in Search. A cap rate comes only from the one rent reader (estimateMonthlyRentFromComps, provider-sourced comparable asking rents, eligibility checked before spend) less a standing 45% operating-cost assumption named in its basis; it is looked up only for an income strategy, at most three lookups per view, and otherwise HELD with the reason (dark lane, one comparable, not looked up). A rent is never invented. The investor's Deal Flow tab now renders the ranking (her layout had no Saved tab, so phase 1's ranking reached no screen). Still short of M3: the order is a fixed rule per stated strategy, not a plan that adapts to what she views, saves or tours; seller, relocation and other personas are unchanged; smart-insights keeps a second investor-goal store with its own defaults (targetCapRate || 6), reported, not merged; the first-time buyer's budget and criteria journey forms still do not save (Search does); each income view can spend up to three provider rent requests (no rental cache)." },
  { id: "unified_inbox", lane: "ZD3", gate: "P7 · LT", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd3",
    ev: [["lib/kernel/completion-tracking.ts", 981, "inboxThreadOutcome", "d"], ["app/actions/ai-communication-hub.ts", 358, "inboxThreadOutcome", "c"], ["lib/communications/inbound-record.ts", 957, "openLeadObligation", "d"], ["lib/communications/inbound-record.ts", 472, "openLeadObligation", "c"], ["lib/kernel/communications.ts", 1050, "attachLeadThreadOutcomes", "d"], ["lib/kernel/communications.ts", 722, "attachLeadThreadOutcomes", "c"], ["lib/kernel/communications.ts", 515, "leadThreadReach", "c"], ["lib/ai-isa/followup-arbiter.ts", 3677, "proposeLeadThreadNextAction", "d"], ["lib/kernel/communications.ts", 1057, "proposeLeadThreadNextAction", "c"], ["app/dashboard/communications/inbox/components/ConversationList.tsx", 260, "convo.outcome.explanation", "l"], ["app/dashboard/communications/inbox/InboxClient.tsx", 575, "selectedConvo.outcome.explanation", "l"], ["app/dashboard/communications/inbox/InboxClient.tsx", 582, "selectedConvo.proposal", "l"]],
    note: "Was: the inbox listed threads with no word on whether anything was answered. Now, inside the one inbox (no second inbox), every conversation thread carries its outcome read from the obligation the inbound path opens (manager_completions inbound_response): answered and verified with the owning manager's decision reason and evidence, awaiting an answer, handed to a person, overdue (worst wins; stall named, attempts counted), withdrawn, not tracked, or — on a refused read — not checked. Phase 2 (gate LT): LEAD threads get the same outcome by the same rule (inboxThreadOutcome moved to the obligation module, one rule for contact and lead threads; the inbound lead path opens the obligation). They are scoped by the brokerage's lead visibility: a lead-desk seat sees its scope of the brokerage's lead threads, an agent sees only leads held by her own seat that the AI ISA qualified or that showed positive intent, a seat with neither sees none, and a visibility check that cannot run shows none and says so. For a lead thread the arbiter PROPOSES the next action (action, why, when, what it did not choose); the inbox sends nothing on its own. Plain words only; another tenant's obligation never marks a thread answered. Still short of M4: only the inbound-response obligation is read; the proposal is not acted on or measured; a nurtured lead's obligation stays open until a person answers; the lead door is stubbed in the proof." },
  { id: "portal_questions_learning", lane: "ZD3", gate: "Z21 · RA11 · P15 · FQ", before: "M2", after: "M3", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zd3",
    ev: [["lib/customer-intelligence/website-question-topics.ts", 476, "draftFaqArticle", "d"], ["lib/customer-intelligence/website-question-topics.ts", 642, "draftFaqArticle", "c"], ["lib/customer-intelligence/website-question-topics.ts", 224, "faqAnswerVerdict", "d"], ["lib/customer-intelligence/website-question-topics.ts", 266, "faqAnswerVerdict", "c"], ["lib/customer-intelligence/website-question-topics.ts", 278, "measureFaqAnswers", "d"], ["lib/customer-intelligence/website-question-topics.ts", 721, "measureFaqAnswers", "c"], ["lib/customer-intelligence/website-question-topics.ts", 609, "reviewFaqAnswerOnQuestion", "c"], ["app/dashboard/campaigns/roi/roi-dashboard-client.tsx", 1154, "metrics.faqAnswers", "l"], ["app/api/widget/message/route.ts", 190, "considerCustomerQuestion", "c"], ["lib/education/client-tutor.ts", 239, "considerCustomerQuestion", "c"]],
    note: "Was: a recurring portal question became a content topic and stopped there. Phase 1: crossing the distinct-asker floor opens ONE FAQ draft per tenant and topic (status draft, customer audience, authored by nobody, the answer left blank for a person to write). Phase 2 (gate FQ): the loop MEASURES. After an answer is published, distinct askers on that topic in the window after publication are counted against the same window before it, and the answer is kept (repeats fell), sent to a person to revise (they did not fall by half), or sent to a person to retire (they rose by half or more), with the sample shown; below the baseline floor it makes NO CLAIM, and too soon after publication it waits. The ROI card shows each answer's verdict and sample; a new repeat question re-reviews its topic's answer and opens one task for a person. One person asking six times is one asker; another tenant's askers never count; an unpublished draft is never measured. Graded M3 on the round's precedent for an outcome-measured, rule-driven loop. Still short of M4: the thresholds are fixed, not learned; revise and retire go to a person and nothing rewrites the answer (by design: no model-authored answer); a question counts toward a topic only when the classifier files it under that topic." },
  { id: "knowledge_academy", lane: "ZD3", gate: "Z21 · RA11 · RA14", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "COMPLETE WITH PROOF", verify: "driven test", guard: "test:wave159-zd3",
    // PIN MOVED (round QZ pass 11, lane YN): updateLearningModuleAction's definition app/actions/learning-modules.ts:193 → :194
    // (lane YN's approval-pending import); same token, file and role.
    ev: [["app/actions/learning-modules.ts", 194, "updateLearningModuleAction", "d"], ["app/dashboard/admin/learning-modules/learning-modules-client.tsx", 189, "updateLearningModuleAction", "c"], ["lib/academy/course-completion.ts", 47, "recordCourseAttempt", "d"], ["lib/academy/course-completion.ts", 70, "gradeQuiz", "c"]],
    note: "GRADE UNCHANGED (the gap was proof, not intelligence). Driven end to end over the FAQ draft: the tenant's owner of record publishes it with a quiz (receipted); an agent, a team lead and a per-office broker are refused; it is in the Academy; a wrong answer completes nothing, a passing graded attempt completes it once, the award lands once. Still short: the once-only award lock is the database function's (m968), shimmed in this proof." },
  // ── ZN (the newsletter editorial contract: Z07, Z08, Z09, the email / web part of Z17; punch-list P10) ─────────────
  { id: "newsletter", lane: "ZN", gate: "Z07 · Z08 · Z09 · Z17 (email / web) · P10", before: "M2", after: "M3", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zn",
    // PIN MOVED (round QZ pass 11, lane YN): chooseIssueThesis' call lib/kernel/content-creators.ts:421 → :422 (lane YN's
    // approval-pending import); same token, file and role.
    ev: [["lib/kernel/newsletter/section-planner.ts", 665, "chooseIssueThesis", "d"], ["lib/kernel/content-creators.ts", 422, "chooseIssueThesis", "c"], ["lib/kernel/newsletter/section-planner.ts", 1204, "scoreEditorialIssue", "d"], ["app/api/cron/publish-newsletters/route.ts", 332, "scoreEditorialIssue", "c"], ["app/actions/ai-newsletter.ts", 657, "scoreEditorialIssue", "c"], ["app/api/cron/publish-newsletters/route.ts", 325, "editorialRecordMissing", "c"], ["lib/kernel/newsletter/assemble.ts", 163, "resolveNewsletterSendFrame", "d"], ["app/api/cron/publish-newsletters/route.ts", 330, "resolveNewsletterSendFrame", "c"]],
    note: "Was: a fixed score order and, with no local fact, the month's evergreen subject for EVERY tenant (baseline B1: identicalForBothTenants true); assemble.ts read `{ data }` without its error. Now the issue has a THESIS chosen from the audience's personas, the place, the agent's stated goal for the issue, the last issue's thesis and its open / click rates, and the verified facts; modules that do not serve it are omitted by name; persona variants of the lead carry their own next step, so different recipients read different lead stories. Two no-fact tenants with different audiences now get different theses and prompts (CONTROL: with nothing to differ on they stay identical); nothing to go on → an approved educational issue and the agent is asked for the audience. The market pulse carries each figure's true window, source, as-of / updated times and stated uncertainty; a stale, thin, unreadable or absent reading is a visibly HELD module with no figures and no tip in its slot. Event, spotlight and Q&A cards only on their evidence (public source and confirmed details; representation, current price and a photo with recorded rights; first-party vs public labels, identifiable details hold it). The 0–5 rubric (8 categories) blocks delivery on a critical failure at draft (unsafe → refused; structural → kept, never sent) and again at send in both senders, with the CAMPAIGN tenant's brand frame; a contract issue that lost its record is held. Agent and brokerage / office editions, the sender's users id to the dispatcher, the sections read keeps its error. Follow-up: the scheduled sender's final compliance gate acts as a USERS id (an agent edition crosses agents.user_id; a brokerage edition is its creating staff seat), and a wrong-class id defers by name; the rubric catches a reader's name in a community question (first-party or public) and a figure written in words, through lane ZD2's one worded-amount finder; send-now is one pure decision (decideNewsletterSendNow), driven: a blocked rubric refuses and holds, held modules are reported, the signing agent's office and users seat are used; the hold and the question back to the agent show on the agent's newsletter screen in plain words with the next step; the agent's goal is read against the personas and cities on file. Driven over the in-memory database (SIMULATED) and rendered desktop / mobile / PDF (RENDERED); red at the base tree. Still short (why PARTIAL, not M4): the thesis is chosen from a fixed catalogue by rules, not planned by a model; the rubric is deterministic (it cannot judge prose quality; a bare name with no cue and a count written in words pass); the goal is the topic the agent types, read against the evidence (no stored monthly goal); learning from outcomes is one prior issue's open / click rate, not a measured strategy adjustment; no live send was made." },
  // ── ZV (professional video posts and paid video ads — the owner's 2026-12-13 request) ─────────────────────────
  { id: "campaign_command", lane: "ZV", gate: "RA06 · RA08 · Z17 (paid)", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-zv",
    ev: [["lib/ads/creative-fatigue-runner.ts", 200, "proposeFatigueRefreshCreative", "d"], ["lib/ads/creative-fatigue-runner.ts", 88, "proposeFatigueRefreshCreative", "c"], ["lib/ads/ad-performance-ingest.ts", 232, "detectCreativeFatigue", "c"], ["lib/video/format-learning.ts", 999, "recommendNextVideoAd", "d"], ["lib/ads/creative-fatigue-runner.ts", 237, "recommendNextVideoAd", "c"], ["lib/ads/ad-creative-engine.ts", 286, "packageVideoAdCreative", "d"], ["app/dashboard/marketing/video-staging/actions.ts", 300, "packageVideoAdCreative", "c"], ["app/dashboard/marketing/video-staging/staging-client.tsx", 120, "packageVideoAdAction", "c"]],
    note: "GRADE UNCHANGED — the campaign PLAN is still a template sequence (the gap this row's baseline names). What ZV added on the paid video leg: a Director-made video is packaged from the Video Staging screen ('Package as a paid ad' → packageVideoAdAction: the session's tenant, the same reach as the release doors, a LOW_RISK_WRITE receipt) into one DRAFT creative per hook in the existing approval queue, each planned at four placements; nothing runs until a person approves and no ad account is called. RA06: the writer gets a competitor's angle and numbers, never the wording, and a draft that repeats five of their words in a row is refused (driven, with a positive control). RA08: a creative's hook rate, hold rate and link CTR — each labelled measured, inferred or not measured — choose the next creative when the fatigue door flags a tired one, per tenant; two tenants with opposite results get different next formats (driven, red at base). Still short: the readback columns are owner packet m1471 (NOT APPLIED), so production rows carry no video counts yet and every choice reads inferred; the learner is a rule over measured comparisons, not a model; no weekly per-agent cadence; every proof is SIMULATED." },
  { id: "creative_approval", lane: "ZV", gate: "Z17 (on-camera permission)", before: "M2", after: "M2", statusBefore: "COMPLETE WITH PROOF", statusAfter: "COMPLETE WITH PROOF", verify: "driven test", guard: "test:wave159-zv",
    ev: [["lib/video/video-staging.ts", 273, "verifyOnCameraReleases", "d"], ["lib/video/video-render-hold.ts", 325, "verifyOnCameraReleases", "c"], ["app/dashboard/marketing/video-staging/actions.ts", 151, "recordOnCameraReleaseAction", "d"], ["app/dashboard/marketing/video-staging/staging-client.tsx", 48, "recordOnCameraReleaseAction", "c"]],
    note: "GRADE UNCHANGED (approval authority is deterministic and complete at M2). Z17 permission: a real person on camera now needs a recorded, versioned on-camera release — typed signature, a guardian's for a minor, organic and/or paid use, append-only once signed — checked at the render door BEFORE a frame is rendered and again at the staging, package and launch doors; no release, a withdrawn one, an older text, an organic-only release on a paid ad or a minor without a guardian holds the video and says why. Recorded and withdrawn on the Video Staging screen through receipted session doors (staff seat, no impersonation, the video's own agent or a leader over them). Still short: the release table is owner packet m1470 (NOT APPLIED) — until it is applied the door refuses (fails closed); the release text awaits counsel review." },
  { id: "video_pipeline", lane: "ZV", gate: "Z17 (video placements) · RA15", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "rendered", guard: "test:wave159-zv",
    ev: [["lib/remotion/composition-geometry.ts", 184, "adPlacementOf", "d"], ["lib/video/duration-model.ts", 1075, "adPlacementOf", "c"], ["lib/video/media-variant-contract.ts", 218, "planPlacementSet", "d"], ["lib/ads/ad-creative-engine.ts", 326, "planPlacementSet", "c"], ["remotion/components/AdPlacementChrome.tsx", 45, "AdPlacementChrome", "d"], ["remotion/TestimonialReel.tsx", 324, "AdPlacementChrome", "c"]],
    note: "GRADE UNCHANGED (the gap is evidence, not intelligence). Z17 / RA15: one master now renders at four placements (9:16, 4:5, 1:1, 16:9) through the ONE calculateMetadata (adPlacementOf), with safe-zone insets, burned-in captions, a brand end card of 2 s or less, a thumbnail per ratio inside the hook beat, and the brokerage name plus the Equal Housing Opportunity line on every frame (AdPlacementChrome); planPlacementSet refuses a set missing any of those. Rendered as stills for three formats (testimonial, market update, neighborhood spotlight) at all four ratios and scored 22 of 25 each, none under 4. Before (the base tree) every request rendered 1:1, the testimonial cover claimed a 5-star review with no rating, the market hook had no headline and the market end card had no license line. Still short: stills, not motion with audio; no music bed (licensing is owner-held); a placement's media link is filled only by a production render (Remotion Lambda, owner-held)." },
  // ── Wave 159 Dec 23, lane AL (round QZ — the loops DRIVEN: scripts/wave159-al-guard.ts, code-simulated on the in-memory database
  // with a mock language model; the m968 award lock alone is rolled-back live DB). M4 is recorded on ONE row only, where an
  // adaptive closed loop is observed in a driven test; every other row keeps its grade and says what the new evidence is.
  { id: "followup_arbiter", lane: "AL", gate: "RA03 · QZ29", before: "M3", after: "M4", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/ai-isa/followup-arbiter.ts", 2740, "arbitrateAndRecordExperience", "d"], ["app/actions/ai-isa/engage-contact.ts", 284, "arbitrateAndRecordExperience", "c"], ["lib/intelligence/strategy-learning.ts", 545, "runBoundedLearning", "d"], ["lib/intelligence/strategy-learning.ts", 639, "runBoundedLearning", "c"], ["lib/intent/movement-signals.ts", 1351, "readinessMenuFor", "d"], ["lib/intent/movement-signals.ts", 1341, "readinessMenuFor", "c"], ["lib/intent/movement-signals.ts", 1479, "recordMovementOutcome", "d"], ["app/actions/movement-signals.ts", 137, "recordMovementOutcome", "c"]],
    note: "M4 ON DRIVEN, CODE-SIMULATED EVIDENCE (test:wave159-al §RA03) — an adaptive closed loop observed end to end: a person's own words → the movement manager's decision, stamped with the play chosen among gated candidates → the arbiter's turn (closed menu, per-channel checks, a model seam) → the evidence row the REAL withActionLedger writes (journey.experience.*, the writer brief carrying the recommended play) → the outcome through the one outcome door → the next decision. Observed: (1) other people's outcomes move the brokerage's weights in capped weekly steps (explanation −0.30, clarifying question +0.30 over 80 people) and a person with NO record is moved by them (Bea: clarify, fell back from explain, carried into the arbiter's writer brief); (2) a person whose OWN record disagrees keeps her play, the conflict recorded (Ann: explain at 2 of 2 against the tenant's −0.30); (3) her own two unanswered explanations then move HER next decision to clarify while the tenant's weights are held still (negative control). Was: the movement door stamped every row with 'watch' (momentFor passed no opportunity menu, so every outward play read 'not eligible (no menu)') — no outcome could ever credit an outward play, so neither the person's history nor the tenant learner could see one; fixed at lib/intent/movement-signals.ts readinessMenuFor (one menu, shared with movementSignalsForArbiter). Refusals recorded: a model channel the person opted out of is a fallback with its reason on the ledger row; a refused ledger claim refuses the turn with its reason. Still short: not live-verified on real outcomes (no live traffic — the baseline's ask), the explanation is not shown in the Command Center, and the arbiter's CHANNEL and TIMING choices do not adapt from outcomes here (the play the writer brief carries does)." },
  { id: "movement_intelligence", lane: "AL", gate: "RA03", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/intent/movement-signals.ts", 1758, "reassessExistingContact", "d"], ["app/actions/movement-signals.ts", 182, "reassessExistingContact", "c"], ["lib/intent/movement-signals.ts", 1351, "readinessMenuFor", "d"], ["lib/intent/movement-signals.ts", 1618, "readinessMenuFor", "c"]],
    note: "Was (ZD2's row): not driven end to end from a real signal through the arbiter. Now driven: a seller's own words (reassessExistingContact, a real C9 record and decision) → the stamped play → the arbiter's turn and its ledger row → the outcome → the next decision; an 'opted out' outcome on a sign makes the person's next words stay quiet (stamped). The stamp itself was blind before this lane (no menu at the decision → always 'watch'). Still short: the fixed strength points (147B-BS-04) and the human disposition door (147B-SO-04) are unchanged; the send after the arbiter is a counted seam here." },
  { id: "readiness_dimensions", lane: "AL", gate: "RA03", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/intent/movement-signals.ts", 1185, "readMeasuredPlayHistory", "d"], ["lib/intent/movement-signals.ts", 1333, "readMeasuredPlayHistory", "c"], ["lib/intent/movement-signals.ts", 1341, "readinessMenuFor", "c"]],
    note: "GRADE UNCHANGED (at the intended M3). Two of ZD2's 'still short' items are now driven: the choice is no longer only a threshold over one person's rows — the brokerage's bounded learner moves a person with no record, and a person's own record (Beta posterior, floor 2) replaces the tenant's weight for that play, the conflict recorded; the movement → arbiter leg is driven, not read from stripped source. Still short: the cadence is a per-bucket table." },
  { id: "campaign_follow_ons", lane: "AL", gate: "RA08", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/direct-mail/orchestrate-bundle-send.ts", 491, "chooseNextBundleItem", "d"], ["lib/direct-mail/orchestrate-bundle-send.ts", 627, "readPersonChannelFacts", "d"], ["lib/direct-mail/orchestrate-bundle-send.ts", 655, "readPersonChannelFacts", "c"]],
    note: "GRADE UNCHANGED (ZD2's M3, at the intended grade). Now the follow-on weighs what the PERSON told us, read from their own row at the click door: a stated channel (contacts.preferred_channel) beats the author's order and a learned tenant weight (labelled 'stated'); an opted-out channel is never chosen (the opt-out wins over a stated preference); the client portal is an alternate channel — chosen when every other channel is closed (and, in the chooser, when a portal preference is stated), never without a portal login; a stated channel the provider measured as never arriving yields to the measured rule. The stored preference is read through THE vocabulary its writers use (Data Steward canonical phone / email / sms) and the opt-outs through the same columns the consent gate reads (the send-time gate stays the authority). Still short: that vocabulary has no portal or postal spelling, so a portal preference is honoured by the chooser but cannot be stored; captureContact writes a DEFAULT 'email' / 'phone' when the person stated none, which no reader (this one, next-best-touch) can tell from a statement; every live row is empty (read 2026-12-23)." },
  { id: "buyer_shopping_handoff", lane: "AL", gate: "RA10", before: "M2", after: "M3", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/buyer-search/fair-housing.ts", 96, "scanFairHousing", "d"], ["lib/kernel/tour-optimizer.ts", 862, "scanFairHousing", "c"], ["lib/compliance-rules/fair-housing-patterns.ts", 178, "perfect for the kids", "l"]],
    note: "GRADE UNCHANGED. Fair-housing corpus (HUD FHEO 1995; § 3604(c)): 'perfect for the kids', 'great for families with children', 'no kids', 'great for a young family' are hard flags at the canonical list and removed by both scanners; 'the kids' room has built-ins', 'family room', 'a playground for the kids down the street' pass; a warning stays a warning. Driven: the tour recap removes the words before they travel and the deal desk opens ONE offer-prep task for the buyer's agent. Still short: a buyer who is also a seller (contact type 'both') gets no seller/listing hand-off from the tour; the external-brokerage match leg is not re-driven here." },
  { id: "portal_questions_learning", lane: "AL", gate: "RA11", before: "M2", after: "M3", statusBefore: "OPEN ENGINEERING", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-al",
    ev: [["lib/kernel/agent-coaching.ts", 1545, "helpForCustomerQuestion", "d"], ["lib/customer-intelligence/website-question-topics.ts", 430, "helpForCustomerQuestion", "c"]],
    note: "GRADE UNCHANGED (ZD3's M3). The agent's answer-request task now carries the coaching ladder's help as linked records — their assigned mentor first, then a published course with a quiz on the question's words, then a proven template, else an ask — through the ONE task system (tasks, source faq_answer_request); a refused lookup is said, never 'nothing exists'. The zd3 award-lock fixture shim is retired (tombstone in scripts/wave159-zd3-guard.ts): the once-only award runs through the product's own fallback, and the m968 lock is proven on the live database (rolled back)." },
]

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// PURE VALIDATORS (each also run on a planted defect — the positive controls)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
interface Registries {
  managers: Set<string>
  md: Record<string, { manager: string; proof: string; what: string; coOwners?: string[] }>
  cron: Record<string, string>
  table: Record<string, string>
  acc: Map<string, { id: string; group: string; lane: string; word: string; req: string }>
  olk: Map<string, { id: string; wave: number; source: string }>
  pkg: Set<string>
}

/** RA01: every annotation id resolves in an existing registry. Returns the orphans. */
function orphanIds(caps: readonly Cap[], reg: Registries): string[] {
  const out: string[] = []
  for (const c of caps) for (const k of c.keys) {
    const [kind, ...rest] = k.split(":"); const id = rest.join(":")
    const ok = kind === "md" ? !!reg.md[id] : kind === "acc" ? reg.acc.has(id) : kind === "olk" ? reg.olk.has(id) : kind === "cron" ? !!reg.cron[id] : kind === "table" ? !!reg.table[id] : false
    if (!ok) out.push(`${c.id} → ${k}`)
  }
  return out
}

/** Every REQUIRED id is covered by a row; every `covers` names a REQUIRED id. */
function coverage(caps: readonly Cap[], required: ReadonlyArray<{ id: string }>): { uncovered: string[]; unknown: string[] } {
  const req = new Set(required.map((r) => r.id))
  const covered = new Set(caps.flatMap((c) => c.covers))
  return { uncovered: [...req].filter((r) => !covered.has(r)), unknown: caps.flatMap((c) => c.covers.filter((x) => !req.has(x)).map((x) => `${c.id} → ${x}`)) }
}

const srcCache = new Map<string, { code: string[]; lits: string[] } | null>()
function viewOf(root: string, file: string): { code: string[]; lits: string[] } | null {
  const key = `${root}::${file}`
  if (srcCache.has(key)) return srcCache.get(key)!
  let v: { code: string[]; lits: string[] } | null = null
  try { const s = readFileSync(join(root, file), "utf8"); v = { code: blankStrings(s).split("\n"), lits: stripComments(s).split("\n") } } catch { v = null }
  srcCache.set(key, v)
  return v
}
const tokenRe = (t: string) => new RegExp(`(^|[^A-Za-z0-9_$])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_$])`)
/** Drift: the file exists and the cited line carries the token in CODE (comments stripped, strings blanked) — or, for a
 *  literal, on the comment-stripped line. Returns null when it holds, else the defect (with where the token is now). */
function evidenceDefect(root: string, e: Ev): string | null {
  const [file, line, token, kind] = e
  const v = viewOf(root, file)
  if (!v) return `${file} does not exist`
  const lines = kind === "l" ? v.lits : v.code
  const at = lines[line - 1]
  if (at === undefined) return `${file}:${line} is past the end (${lines.length} lines)`
  const ok = kind === "l" ? at.includes(token) : tokenRe(token).test(at)
  if (ok) return null
  const now = lines.findIndex((l) => (kind === "l" ? l.includes(token) : tokenRe(token).test(l)))
  return `${file}:${line} no longer carries ${kind === "l" ? `the literal ${token}` : `\`${token}\` in code`}${now >= 0 ? ` (first code occurrence now at :${now + 1})` : " (not present in code anywhere in the file)"}`
}

/** The punch-list rule and the grade/status vocabulary. */
function annotationDefects(caps: readonly Cap[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const c of caps) {
    if (seen.has(c.id)) out.push(`${c.id}: duplicate id`); seen.add(c.id)
    if (![c.before, c.intended, c.target].every((x) => (GRADES as readonly string[]).includes(x))) out.push(`${c.id}: grade outside M0–M4`)
    if (!(STATUSES as readonly string[]).includes(c.status)) out.push(`${c.id}: status ${c.status}`)
    if (!(VERIFY as readonly string[]).includes(c.verify)) out.push(`${c.id}: verification ${c.verify}`)
    if (!(LANES as readonly string[]).includes(c.lane)) out.push(`${c.id}: lane ${c.lane}`)
    if (!(BANDS as readonly string[]).includes(c.band)) out.push(`${c.id}: band ${c.band}`)
    if (g(c.target) < g(c.before)) out.push(`${c.id}: target below before`)
    if (g(c.target) > g(c.intended)) out.push(`${c.id}: target above intended`)
    if (c.status === "COMPLETE WITH PROOF" && !(g(c.before) >= g(c.intended) || g(c.target) > g(c.before))) out.push(`${c.id}: COMPLETE WITH PROOF below the intended grade with no repair target`)
    if (c.status === "COMPLETE WITH PROOF" && !["driven test", "rendered", "live read", "live execution", "source inspection"].includes(c.verify)) out.push(`${c.id}: COMPLETE WITH PROOF without proof`)
    if (c.status === "OWNER HELD" && (!c.owner || c.owner === "none")) out.push(`${c.id}: OWNER HELD with no owner dependency`)
    if ((c.status === "OPEN ENGINEERING" || c.status === "PARTIAL") && c.lane === "—" && (!c.owner || c.owner === "none") && g(c.before) < g(c.intended)) out.push(`${c.id}: open with no lane and no owner`)
    const onPunch = g(c.before) <= 2 && g(c.intended) >= 3
    if (onPunch && c.lane === "—") out.push(`${c.id}: graded ${c.before} where ${c.intended} is intended, but no lane or OWNER repairs it`)
    if ((onPunch || c.status === "OPEN ENGINEERING") && typeof c.priority !== "number") out.push(`${c.id}: on the punch list without a business-impact priority`)
    if (!c.keys.some((k) => k.startsWith("md:") || k.startsWith("cron:") || k.startsWith("table:"))) out.push(`${c.id}: no registry key that names an accountable manager`)
    if (!c.ev.some((e) => e[3] === "c" || e[3] === "l")) out.push(`${c.id}: no sampled live call site`)
    for (const e of c.ev) if (!/^(app|lib|workflows)\//.test(e[0])) out.push(`${c.id}: evidence ${e[0]} is not product code`)
    if (c.reached) {
      const r = c.reached
      if (!(GRADES as readonly string[]).includes(r.grade)) out.push(`${c.id}: reached grade outside M0–M4`)
      else if (g(r.grade) < g(c.before)) out.push(`${c.id}: reached ${r.grade} below before ${c.before}`)
      else if (g(r.grade) > g(c.intended)) out.push(`${c.id}: reached ${r.grade} above intended ${c.intended}`)
      if (!(LANES as readonly string[]).includes(r.lane) || r.lane === "—" || r.lane === "OWNER") out.push(`${c.id}: reached by ${r.lane} (not a lane)`)
      if (!/^test:[a-z0-9:-]+$/.test(r.proof)) out.push(`${c.id}: reached without a package-script proof`)
      if (!r.evidence.trim()) out.push(`${c.id}: reached without saying what the proof drives`)
    }
  }
  return out
}

/** The lane-upgrade rule: keyed by an existing row, before = that row's baseline, baseline ≤ after ≤ intended, a proof
 *  for COMPLETE WITH PROOF, a package-script guard, a live call site in product code. Pure; evidence drift is judged apart. */
function upgradeDefects(ups: readonly Upgrade[], caps: readonly Cap[], pkg: ReadonlySet<string>): string[] {
  const out: string[] = []
  const byId = new Map(caps.map((c) => [c.id, c]))
  const seen = new Set<string>()
  for (const u of ups) {
    const at = `${u.id} (${u.lane})`
    if (seen.has(at)) out.push(`${at}: duplicate upgrade row`); seen.add(at)
    const c = byId.get(u.id)
    if (!c) { out.push(`${at}: no such capability row`); continue }
    if (!(LANES as readonly string[]).includes(u.lane) || u.lane === "—" || u.lane === "OWNER") out.push(`${at}: lane ${u.lane} is not a repairing lane`)
    if (![u.before, u.after].every((x) => (GRADES as readonly string[]).includes(x))) out.push(`${at}: grade outside M0–M4`)
    if (![u.statusBefore, u.statusAfter].every((x) => (STATUSES as readonly string[]).includes(x))) out.push(`${at}: status outside the vocabulary`)
    if (!(VERIFY as readonly string[]).includes(u.verify)) out.push(`${at}: verification ${u.verify}`)
    if (u.before !== c.before) out.push(`${at}: before ${u.before} but the baseline row says ${c.before}`)
    if (u.statusBefore !== c.status) out.push(`${at}: statusBefore ${u.statusBefore} but the baseline row says ${c.status}`)
    if (g(u.after) < g(u.before)) out.push(`${at}: after ${u.after} is below the baseline — a regression is a degraded flag, not an upgrade`)
    if (g(u.after) > g(c.intended)) out.push(`${at}: after ${u.after} is above the intended ${c.intended}`)
    if (u.statusAfter === "COMPLETE WITH PROOF" && (g(u.after) < g(c.intended) || u.verify === "owner-held")) out.push(`${at}: COMPLETE WITH PROOF below the intended grade or without proof`)
    if (!pkg.has(u.guard)) out.push(`${at}: guard ${u.guard} is not a package script`)
    if (!u.ev.some((e) => e[3] === "c" || e[3] === "l")) out.push(`${at}: no live call site`)
    for (const e of u.ev) if (!/^(app|lib|workflows|remotion)\//.test(e[0])) out.push(`${at}: evidence ${e[0]} is not product code`)
    if (!u.note.trim()) out.push(`${at}: no note`)
  }
  return out
}

/** The header rule: every count the registry's header comment states equals the derived count. Pure over source text. */
function headerDefects(src: string, derived: number): { defects: string[]; stated: string[] } {
  const defects: string[] = []
  const stated: string[] = []
  // The header is every comment before the first code token, found by the ONE scanner (CLAUDE.md §2): blankComments keeps every
  // offset, so the first non-blank character of the blanked text is where the code starts.
  const firstCode = blankComments(src).search(/\S/)
  const head = src.slice(0, firstCode < 0 ? src.length : firstCode)
  const unionMatch = src.match(/export type ManagerKey\s*=([\s\S]*?)\n\n/)
  const unionCount = unionMatch ? (blankStrings(unionMatch[1]).match(/\|/g) ?? []).length : -1
  if (unionCount !== derived) defects.push(`the ManagerKey union has ${unionCount} members, MANAGERS has ${derived}`)
  const m = head.match(/(\d+)\s+accountable managers/)
  if (!m) defects.push("the header states no count of accountable managers")
  else { stated.push(`"${m[0]}"`); if (Number(m[1]) !== derived) defects.push(`the header says ${m[1]} accountable managers; the registry has ${derived}`) }
  for (const x of head.matchAll(/The (\d+)(?:st|nd|rd|th) is the/g)) { stated.push(`"${x[0]}"`); if (Number(x[1]) !== derived) defects.push(`the header names "${x[0]}" — the last seat is the ${derived}th`) }
  for (const x of src.matchAll(/LOCKED at (\d+) seats/g)) { stated.push(`"${x[0]}"`); if (Number(x[1]) !== derived) defects.push(`"${x[0]}" but the registry has ${derived}`) }
  const block = src.slice(src.indexOf("export const MANAGERS"), src.indexOf("\n}\n", src.indexOf("export const MANAGERS")))
  for (const x of block.matchAll(/the (\d+)(?:st|nd|rd|th) seat/g)) { stated.push(`"${x[0]}" (inside MANAGERS)`); if (Number(x[1]) > derived) defects.push(`"${x[0]}" inside MANAGERS — there are only ${derived} seats`) }
  for (const x of head.matchAll(/manager-registry\.ts:(\d+)/g)) {
    const line = src.split("\n")[Number(x[1]) - 1] ?? ""
    stated.push(`self-citation :${x[1]}`)
    if (!/campaign_orchestrator\s*:/.test(blankStrings(line))) defects.push(`the header cites manager-registry.ts:${x[1]} for campaign_orchestrator, but that line is not its MANAGERS entry`)
  }
  return { defects, stated }
}

/** Source honesty: a row never calls a report in the tree "unavailable", and every docs/ file a row cites exists. */
function sourceDefects(caps: ReadonlyArray<Pick<Cap, "id" | "src">>, exists: (p: string) => boolean): string[] {
  const out: string[] = []
  for (const c of caps) {
    for (const m of c.src.matchAll(/WAVE(\d{3}) final report: unavailable/g)) if (exists(`docs/operations/WAVE${m[1]}-FINAL-REPORT.md`)) out.push(`${c.id}: calls WAVE${m[1]}'s final report unavailable, but it is in the tree`)
    for (const m of c.src.matchAll(/docs\/[A-Za-z0-9_/.-]+\.md/g)) if (!exists(m[0])) out.push(`${c.id}: cites ${m[0]}, which does not exist`)
  }
  return out
}

/** RA02: the annotated planes are EXACTLY the code's planes. */
function planeDefects(planes: readonly Plane[], codePlanes: readonly string[]): string[] {
  const a = new Set(planes.map((p) => p.plane)), b = new Set(codePlanes)
  return [...[...b].filter((x) => !a.has(x)).map((x) => `plane ${x} is in the code but has no row`), ...[...a].filter((x) => !b.has(x)).map((x) => `row ${x} is not a plane of the code`)]
}

/** The nine planes and their verbs, read from the ledger's stripped source (the type is module-private). */
function codePlanes(src: string): { planes: string[]; verbs: Record<string, string[]> } {
  const s = stripComments(src)
  const i = s.indexOf("const GOVERNANCE_VERB_MAP")
  if (i < 0) return { planes: [], verbs: {} }
  const body = s.slice(s.indexOf("= {", i) + 3, s.indexOf("\n}", i))
  const verbs: Record<string, string[]> = {}
  for (const m of body.matchAll(/^\s*([a-z_]+):\s*\{([^}]*)\}/gm)) verbs[m[1]] = [...m[2].matchAll(/"([A-Z]+)"/g)].map((x) => x[1])
  return { planes: Object.keys(verbs), verbs }
}

function waveOf(what: string): number | null {
  const m = what.match(/\(\s*wave[- ]?(\d{2,3})/i) ?? what.match(/\bwave[- ]?(\d{2,3})\b/i)
  return m ? Number(m[1]) : null
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE DOC (generated; deterministic — no clock, no random)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ")
function managerOf(c: Cap, reg: Registries): { manager: string; co: string[]; proofs: string[] } {
  const co = new Set<string>(); const proofs: string[] = []; let manager = ""
  for (const k of c.keys) {
    const [kind, ...rest] = k.split(":"); const id = rest.join(":")
    if (kind === "md" && reg.md[id]) { if (!manager) manager = reg.md[id].manager; else if (reg.md[id].manager !== manager) co.add(reg.md[id].manager); (reg.md[id].coOwners ?? []).forEach((x) => co.add(x)); proofs.push(reg.md[id].proof) }
    if (kind === "cron" && reg.cron[id] && !manager) manager = reg.cron[id]
    if (kind === "table" && reg.table[id] && !manager) manager = reg.table[id]
  }
  co.delete(manager)
  return { manager, co: [...co].sort(), proofs: [...new Set(proofs)] }
}
const label = (reg: Registries, key: string) => key

function renderDoc(reg: Registries, ctx: { codePlanes: { planes: string[]; verbs: Record<string, string[]> }; ledgerTotals: string; headerStated: string[]; derivedManagers: number; mdByWave: Map<number, number>; olkByWave: Map<number, number>; accByGroup: Map<string, number>; proofUnowned: number | null; driven: string[] }): string {
  const L: string[] = []
  const P = (s = "") => L.push(s)
  P("# Wave 159 — retrospective capability maturity (RA01 · RA02 · RA15 baseline)")
  P()
  P("> GENERATED by `scripts/wave159-retrospective-maturity.ts --write` — do not edit by hand. The guard (`npm run test:wave159-za`) fails when this file differs from what the registries generate.")
  P(">")
  P("> **Derived** from the existing registries (never a second registry): `lib/kernel/manager-registry.ts` (MANAGERS, MAINTENANCE_DOMAINS, CRON_MANAGER, TABLE_MANAGER), `scripts/wave159-acceptance-map.ts` (ALL_ROWS), `docs/operations/open-loop-ledger-inventory.json`, `docs/architecture/OS-ARBITRATION-COVERAGE.md`, `scripts/proof-ownership-baseline.json`, `package.json`, and the GovernancePlane keys of `lib/kernel/action-ledger.ts`. **Hand-held** (the only hand data): the annotation table keyed by those ids — grades, sampled call sites, lane, owner dependency, note.")
  P()
  P("Grades follow DIRECTIVE §11.2: **M0** absent/duplicate · **M1** static/manual/isolated · **M2** rule-based workflow with real trigger, authorization, durable action and receipt · **M3** context-aware agentic planning · **M4** adaptive closed loop. Deterministic money, consent, compliance, identity and safety are complete at M2. `before` = today; `intended` = what the business function needs; `target` = what this round commits to (the integrator records the reached grade from lane results). A registration or a green static guard never raised a grade; every row cites sampled live call sites that this guard re-reads on every run.")
  P()
  // ── denominators
  const byStatus = new Map<string, number>(); const byBefore = new Map<string, number>()
  for (const c of CAPS) { byStatus.set(c.status, (byStatus.get(c.status) ?? 0) + 1); byBefore.set(c.before, (byBefore.get(c.before) ?? 0) + 1) }
  const punch = CAPS.filter((c) => g(c.before) <= 2 && g(c.intended) >= 3)
  P("## 1. Denominators")
  P()
  P(`- Capabilities annotated: **${CAPS.length}**, covering **${REQUIRED.length}** owner requirements (every one covered — §9 below). Registry ids cited: ${new Set(CAPS.flatMap((c) => c.keys)).size}. Sampled call sites re-read: ${CAPS.reduce((n, c) => n + c.ev.length, 0)} (+ ${PLANES.length} plane sites).`)
  P(`- Managers (derived): **${ctx.derivedManagers}** tenant keys; MAINTENANCE_DOMAINS: **${Object.keys(reg.md).length}**; CRON_MANAGER: ${Object.keys(reg.cron).length}; TABLE_MANAGER: ${Object.keys(reg.table).length}.`)
  P(`- Acceptance map: **${reg.acc.size}** rows (${[...ctx.accByGroup].map(([k, v]) => `${k} ${v}`).join(" · ")}). Open-loop inventory: ${reg.olk.size} items (${[...ctx.olkByWave].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}: ${v}`).join(" · ")}).`)
  P(`- OS coverage ledger (as generated in docs/architecture/OS-ARBITRATION-COVERAGE.md): ${ctx.ledgerTotals}`)
  P(`- Proof ownership baseline: ${ctx.proofUnowned === null ? "unreadable" : `${ctx.proofUnowned} unowned proofs`}.`)
  P(`- Before grades: ${GRADES.map((x) => `${x} ${byBefore.get(x) ?? 0}`).join(" · ")}. Status: ${STATUSES.map((s) => `${s} ${byStatus.get(s) ?? 0}`).join(" · ")}. On the punch list (before ≤ M2 where M3–M4 is intended): **${punch.length}**.`)
  P()
  // ── source availability
  P("## 2. Source availability (DIRECTIVE §11.1 — unavailable sources are named, never invented)")
  P()
  const finals = Array.from({ length: 14 }, (_, i) => 146 + i).map((w) => ({ w, there: raw(`docs/operations/WAVE${w}-FINAL-REPORT.md`) !== null }))
  P(`Derived from the tree: final reports present — ${finals.filter((f) => f.there).map((f) => `WAVE${f.w}`).join(", ") || "none"}; absent — ${finals.filter((f) => !f.there).map((f) => `WAVE${f.w}`).join(", ") || "none"}. The guard fails if a row calls a present report unavailable, or cites a \`docs/\` file that does not exist.`)
  P()
  P("| Source | Status | Traced instead from |")
  P("|---|---|---|")
  P("| WAVE146 / WAVE147 final reports | unavailable (not in tree or git history) | `open-loop-ledger-inventory.json` keeps their §18/§19 excerpts (146R-RP-*, 147R-RP-*); current source |")
  P("| WAVE148–WAVE155 final reports | unavailable | DIRECTIVE §11.1's dated summary per wave; owner action sheets WAVE152–155; MAINTENANCE_DOMAINS prose citing the wave; guards; current source |")
  P("| Wave 150 acquisition directive | unavailable | `docs/operations/PROVIDER-SELECTION-WAVE151.md`; MAINTENANCE_DOMAINS (provider_waterfall, lead_door, source_discovery_planner) |")
  P("| WAVE156–WAVE159 final reports and owner sheets | available (`docs/operations/`) | — |")
  P("| VIPAGENTS_SOURCE_AUDIT_AND_VERIFIED_NEXT_STEPS_2026-11-30.md | not found on this machine | this document's registry derivation |")
  P("| Owner directives in uploads | WAVE157_*, WAVE158_*, WAVE159_* only | — |")
  P()
  // ── reconciliation matrix
  P("## 3. Reconciliation matrix — per wave, every count derived")
  P()
  P("MAINTENANCE_DOMAINS whose prose first cites the wave · capabilities annotated here · open-loop items. A wave with many domains and few annotated capabilities is grouped (one row per business capability, never one per action — §11.1: do not inflate denominators).")
  P()
  P("| Wave | Registry domains citing it | Capabilities annotated | Open-loop items |")
  P("|---|---:|---:|---:|")
  const capsByWave = new Map<number, number>(); for (const c of CAPS) capsByWave.set(c.wave, (capsByWave.get(c.wave) ?? 0) + 1)
  for (let w = 137; w <= 159; w++) P(`| ${w} | ${ctx.mdByWave.get(w) ?? 0} | ${capsByWave.get(w) ?? 0} | ${ctx.olkByWave.get(w) ?? 0} |`)
  const earlier = [...capsByWave].filter(([w]) => w < 137).reduce((n, [, v]) => n + v, 0)
  P(`| < 137 (dependencies) | ${[...ctx.mdByWave].filter(([w]) => w < 137).reduce((n, [, v]) => n + v, 0)} | ${earlier} | 0 |`)
  P()
  // ── per band
  P("## 4. Capabilities by wave band")
  P()
  for (const band of BANDS) {
    const rows = CAPS.filter((c) => c.band === band)
    if (!rows.length) continue
    P(`### Waves ${band}`)
    P()
    P("| Capability | Wave | Manager (derived) | Status | Before → target (intended) | Verification | Lane | Owner dependency |")
    P("|---|---:|---|---|---|---|---|---|")
    for (const c of rows) {
      const m = managerOf(c, reg)
      P(`| \`${c.id}\` | ${c.wave} | ${m.manager}${m.co.length ? ` (+ ${m.co.join(", ")})` : ""} | ${c.status} | ${c.before} → ${c.target} (${c.intended})${c.reached ? ` · reached ${c.reached.grade} (${c.reached.lane})` : ""} | ${c.verify} | ${c.lane} | ${esc(c.owner)} |`)
    }
    P()
    for (const c of rows) {
      const m = managerOf(c, reg)
      const verdict = g(c.before) >= g(c.intended) ? (c.status === "COMPLETE WITH PROOF" ? "INTENDED" : c.status === "OWNER HELD" ? "INTENDED IN CODE, OWNER-HELD PROOF" : "INTENDED GRADE, NOT FINISHED") : c.degraded ? "DEGRADED" : c.before === "M0" ? "ABSENT" : "BASIC"
      P(`**\`${c.id}\`** — ${c.req}`)
      P(`- Requirement source: ${c.src}.`)
      P(`- Registry ids: ${c.keys.map((k) => `\`${k}\``).join(", ")}. Proofs (derived): ${m.proofs.map((p) => `\`${p}\`${reg.pkg.has(p) ? "" : " (not a package script)"}`).join(", ") || "—"}.`)
      P(`- Chain: ${c.chain}.`)
      P(`- Evidence (re-read every run): ${c.ev.map((e) => `\`${e[0]}:${e[1]}\` ${e[3] === "l" ? "carries" : e[3] === "d" ? "defines" : "calls"} \`${e[2]}\``).join("; ")}.`)
      P(`- Verdict: **${verdict}** (${c.before} today, ${c.intended} intended). ${c.note}`)
      if (c.reached) P(`- Round Z result: **${c.before} → ${c.reached.grade}** (${c.reached.lane}; proof \`${c.reached.proof}\`, red at base). ${c.reached.evidence}`)
      P()
    }
  }
  // ── RA02
  P("## 5. RA02 — the nine governance planes")
  P()
  P(`The planes are DERIVED from \`GOVERNANCE_VERB_MAP\` in \`lib/kernel/action-ledger.ts\` (${ctx.codePlanes.planes.length} keys). THE DIRECTIVE's RA02 row does not enumerate them; Wave 156's "nine arbitration planes" were a journey census (P1–P9, cross-referenced below) — the code's nine are the planes a decision is recorded on.`)
  P()
  P("| Plane | Verbs it reads to | Call site (re-read) | Guard | Positive (literal in the guard) | Negative (literal in the guard) | Door | Gap |")
  P("|---|---|---|---|---|---|---|---|")
  for (const p of PLANES) P(`| \`${p.plane}\` | ${[...new Set(ctx.codePlanes.verbs[p.plane] ?? [])].join(", ")} | \`${p.ev[0]}:${p.ev[1]}\` | \`${p.guard}\`${PLANE_NEG_GUARD[p.plane] ? ` / \`${PLANE_NEG_GUARD[p.plane]}\`` : ""} | ${esc(p.pos)} | ${esc(p.neg)} | ${p.door} | ${esc(p.gap)} |`)
  P()
  P("**Driven by this guard** (SIMULATED, `scripts/in-memory-supabase.ts`, the real `lib/kernel/action-ledger.ts` doors, receipts read back):")
  P()
  for (const d of ctx.driven) P(`- ${d}`)
  P()
  P("**Gaps:** the voice tool route is not driven (its door is); every model and provider is a seam; the `closing` plane's real door (`approveCdaAction`) is driven since ZA2 (`test:wave159-za2`, SIMULATED), but its refusals still reach people as codes (CROSS-LANE, ZD3). No live verification.")
  P()
  P("**Wave 156 journey census (P1–P9) — then and now:**")
  P()
  P("| P | Journey | Wave 156 | Now | Capabilities |")
  P("|---|---|---|---|---|")
  for (const j of W156_JOURNEYS) P(`| ${j.p} | ${esc(j.journey)} | ${j.then} | ${esc(j.now)} | ${j.caps.map((c) => `\`${c}\``).join(", ")} |`)
  P()
  P("Wave 154's ten domain planes (P1–P10 in OS-ARBITRATION-COVERAGE.md §3, driven by `test:os-planes-canaries`) are a third, different partition — by business domain, not by decision record.")
  P()
  // ── header
  P("## 6. Manager-registry header reconciliation (§3)")
  P()
  P(`Derived: **${ctx.derivedManagers}** keys in MANAGERS (and in the ManagerKey union). The header's stated counts now read: ${ctx.headerStated.join(", ")}. Before this round the header said "12 accountable managers", "The final 2 are BACK-OFFICE OVERSIGHT managers" (omitting cron_manager), "the 14th seat" for cron_manager and cited \`manager-registry.ts:52\` for campaign_orchestrator (its entry is on line 90). The COMMENT was corrected line-for-line (no key changed, no line added — generated docs cite this file's line numbers); the guard now asserts every stated count equals the derived count, with a positive control.`)
  P()
  // ── punch list
  P("## 7. Punch list (derived: before ≤ M2 where M3–M4 is intended, plus every OPEN ENGINEERING row), by business impact")
  P()
  P("| # | Capability | Before → intended | Lane | Owner dependency | Symptom / note |")
  P("|---:|---|---|---|---|---|")
  const pl = CAPS.filter((c) => (g(c.before) <= 2 && g(c.intended) >= 3) || c.status === "OPEN ENGINEERING").sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99) || a.id.localeCompare(b.id))
  for (const c of pl) P(`| ${c.priority ?? "—"} | \`${c.id}\` | ${c.before} → ${c.intended} | ${c.lane} | ${esc(c.owner)} | ${esc(c.note)} |`)
  P()
  // ── RA15
  P("## 8. RA15 baseline — what each representative journey produces today")
  P()
  P(`Outputs are written by \`--baseline <dir>\` (this round: \`${BASELINE_DIR_CITED}\`, scratch, not committed). Pure drivers call the CURRENT product functions; the rest are the existing journey guards' transcripts. All SIMULATED.`)
  P()
  P("| # | Journey | Driver | Existing guard | Output file | Observed | What it produced |")
  P("|---|---|---|---|---|---|---|")
  for (const b of BASELINE) P(`| ${b.id} | ${b.journey} | ${esc(b.driver)} | \`${b.guard}\` | \`${b.file}\` | ${b.observed} | ${esc(b.summary)} |`)
  P()
  // ── requirements coverage
  P("## 9. Owner requirements → rows")
  P()
  P("| Requirement | Wave | Phrase (source) | Answered by |")
  P("|---|---|---|---|")
  for (const r of REQUIRED) P(`| \`${r.id}\` | ${r.wave} | "${esc(r.phrase)}" (${r.src}) | ${CAPS.filter((c) => c.covers.includes(r.id)).map((c) => `\`${c.id}\``).join(", ")} |`)
  P()
  P("## 10. Blind spots")
  P()
  for (const b of BLIND_SPOTS) P(`- ${b}`)
  P()
  P("## 11. Lane upgrades — before → after (keyed by the rows above; the baseline grades are never rewritten)")
  P()
  P("A grade that did not move is recorded as unchanged, with what the lane proved; the note says what is still short.")
  P()
  P("| Row | Lane · gate | Grade | Status | Verification · guard | Evidence | What changed, and what is still short |")
  P("|---|---|---|---|---|---|---|")
  for (const u of UPGRADES) P(`| \`${u.id}\` | ${u.lane} · ${esc(u.gate)} | ${u.before} → ${u.after}${u.after === u.before ? " (unchanged)" : ""} | ${u.statusBefore} → ${u.statusAfter} | ${u.verify} · \`${u.guard}\` | ${u.ev.map((e) => `${e[0]}:${e[1]} \`${esc(e[2])}\``).join("<br>")} | ${esc(u.note)} |`)
  P()
  return L.join("\n")
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// RA15 BASELINE DRIVERS (only with --baseline <dir>; dynamic imports, stubs registered first)
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function runBaseline(dir: string): Promise<void> {
  const { registerHooks } = await import("node:module")
  const STUB: Record<string, string> = {
    "server-only": "export{}",
    "@/lib/supabase/service": "export function createServiceClient(){ throw new Error('ZA baseline: no database') }; export const createClient = createServiceClient",
    "@/lib/supabase/server": "export async function createClient(){ throw new Error('ZA baseline: no database') }; export const createServerClient = createClient",
    "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
    "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
    "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  }
  registerHooks({ resolve(spec: string, ctx: unknown, next: (s: string, c: unknown) => unknown) { const b = STUB[spec]; return b !== undefined ? { url: `data:text/javascript,${encodeURIComponent(b)}`, shortCircuit: true } : next(spec, ctx) } } as never)
  for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AI_GATEWAY_API_KEY"]) delete process.env[k]
  ;(globalThis as { fetch?: unknown }).fetch = async () => { throw new Error("no network in the ZA baseline") }
  mkdirSync(dir, { recursive: true })
  const now = new Date("2026-12-14T15:00:00.000Z") // a fixed instant: the outputs are compared across runs, not against the clock
  const out = (f: string, v: unknown) => { writeFileSync(join(dir, f), typeof v === "string" ? v : JSON.stringify(v, null, 2)); console.log(`  wrote ${join(dir, f)}`) }

  // B1 — newsletter
  const NP = await import(join(ROOT, "lib/kernel/newsletter/section-planner.ts"))
  const empty = NP.selectNewsletterSections([], { now })
  const emptyOther = NP.selectNewsletterSections([], { now, recentModules: ["market_education"] })
  const rich = NP.selectNewsletterSections([
    { module: "market_education", sectionType: "market_update", quality: 0.9, local: true, assetReady: true, facts: ["Median sale price in the area: $412,000 (market row 2026-12-01, MLS)", "Days on market: 38"], provenance: { kind: "market_data", id: "m1", dataDate: "2026-12-01", area: "Demo County", source: "MLS" }, label: "This month's market" },
    { module: "local_event", sectionType: "local_event", quality: 0.8, local: true, assetReady: false, facts: ["Holiday market on the town green, Dec 20 (publisher: town site)"], provenance: { kind: "local_event", topicId: "t1", eventStart: "2026-12-20", eventEnd: null, url: "https://example.test/e", publisher: "town" }, label: "Around town" },
    { module: "active_listing", sectionType: "new_listings", quality: 0.4, local: true, assetReady: true, facts: ["3 bd / 2 ba"], provenance: { kind: "listing", listingId: "l1", statusAtSelection: "active", listPrice: 389000 }, label: "Just listed" },
  ], { now })
  out("B1-newsletter.json", { note: "SIMULATED — pure planner over neutral demo candidates; a fixed instant", tenantA_noFacts: { plan: empty, prompt: NP.renderPlanForPrompt(empty) }, tenantB_noFacts: { plan: emptyOther, prompt: NP.renderPlanForPrompt(emptyOther) },
    identicalForBothTenants: NP.renderPlanForPrompt(empty) === NP.renderPlanForPrompt(emptyOther), withFacts: { plan: rich, prompt: NP.renderPlanForPrompt(rich) } })

  // B2 — coaching
  const AC = await import(join(ROOT, "lib/kernel/agent-coaching.ts"))
  const base = { ytdGci: 0, closings: 0, activeDeals: 0, avgHealthScore: null, appointments: 0, noShows: 0, staleContacts: 0, lessonsAssigned: 0, lessonsCompleted: 0, educationCompletionPct: null }
  const agentA = { ...base, agentId: "a1", name: "Agent A (first-time-buyer specialist, new to the market)", tours: 20, offers: 1, appointments: 10, noShows: 4, staleContacts: 12 }
  const agentB = { ...base, agentId: "a2", name: "Agent B (luxury listings, 12 years)", tours: 10, offers: 0, appointments: 5, noShows: 2, staleContacts: 9 }
  const newbie = { ...base, agentId: "a3", name: "Agent C (week one)", tours: 1, offers: 0 }
  out("B2-coaching.json", { note: "SIMULATED — pure composeCoachingBrief; two very different agents, one new agent", agentA: AC.composeCoachingBrief(agentA), agentB: AC.composeCoachingBrief(agentB), newAgent: AC.composeCoachingBrief(newbie) })

  // B3 — trend → campaign
  const TT = await import(join(ROOT, "lib/content-intel/topic-themes.ts"))
  const TI = await import(join(ROOT, "lib/content-intel/topic-intelligence.ts"))
  const day = 86_400_000
  const thr = (ago: number, theme: string, sub = "RealEstate", comp: string[] = []) => ({ topic_posted_at: new Date(now.getTime() - ago * day).toISOString(), source_url: "https://www.reddit.com/r/x/comments/demo", status: "fresh", expires_at: null, raw_data: { theme_keys: [theme], competitor_keys: comp, subreddit: sub, evidence: { value: 12 }, provenance: [{ licence: "demo" }] } })
  const rows = [thr(1, "property_tax_appeal"), thr(2, "property_tax_appeal", "FirstTimeHomeBuyer"), thr(3, "property_tax_appeal"), thr(4, "property_tax_appeal"), thr(9, "property_tax_appeal"), thr(1, "hoa_fees"), thr(2, "x_other", "RealEstate", ["fsbo"]), thr(3, "x_other", "RealEstate", ["fsbo"])]
  const themes = TT.redditTrendThemes(rows, now)
  const topic = (status: string, expires: string | null, kind: string, extra: Record<string, unknown> = {}) => ({ id: `t-${kind}-${status}`, topic_title: "Property tax appeal deadlines", status, expires_at: expires, categories: null, geo_relevance: { cities: ["Demo City"] }, raw_data: { intake: { source_kind: kind }, ...extra } })
  out("B3-trend.json", { note: "SIMULATED — pure theme + route; neutral demo rows", themes,
    routes: { freshPublicChatterWithQuestion: TI.routeTopicEvidence(topic("fresh", new Date(now.getTime() + 5 * day).toISOString(), "reddit_thread", { creative_brief: { consumer_question: "When is the appeal deadline?" } }), now),
      freshCompetitorPost: TI.routeTopicEvidence(topic("fresh", new Date(now.getTime() + 5 * day).toISOString(), "competitor_post"), now),
      staleTopic: TI.routeTopicEvidence(topic("fresh", new Date(now.getTime() - day).toISOString(), "reddit_thread"), now),
      measuredWebsiteQuestion: TI.routeTopicEvidence(topic("fresh", new Date(now.getTime() + 5 * day).toISOString(), "website_question", { evidence: { kind: "measured" }, independent_observations: 9 }), now) } })

  // B5 — design → print (SVG; rasterized outside the guard)
  const DD = await import(join(ROOT, "lib/design-studio/design-document.ts"))
  const brand = { brokerageName: "Demo Realty Group", displayName: "Demo Realty Group", agentName: "Alex Example", phone: "555-0100", website: "example.test", tagline: null, licenseLine: "License # 000000", brokerageLicenseLine: null, primary: "#1f3a5f", secondary: "#c9a227", accent: "#2e7d6b", logoUrl: null, fairHousing: "Equal Housing Opportunity", fontFamily: null }
  const trifolds: Record<string, unknown> = {}
  for (const id of ["fp-brochure-trifold-listing", "fp-box-prep-trifold"]) {
    const t = DD.designTemplateById(id)
    if (!t) { trifolds[id] = "template not found"; continue }
    const doc = t.build()
    const size = DD.DESIGN_SIZES[doc.size as keyof typeof DD.DESIGN_SIZES] as { width: number; height: number; folds?: number[] }
    const pages = doc.pages.map((_: unknown, i: number) => { const svg = DD.pageSvg(doc, i, { brand, listing: null, facts: null, mode: "editor" }); const f = `B5-trifold-${id}-p${i + 1}.svg`; out(f, svg); return f })
    const folds = size.folds ?? []
    const panels = [...folds, size.width].map((x, i) => x - (i ? folds[i - 1] : 0))
    trifolds[id] = { size: doc.size, width: size.width, height: size.height, folds, panelWidths: panels, equalPanels: new Set(panels).size === 1, pages }
  }
  out("B5-trifold.json", { note: "SIMULATED — editor-mode SVG of the first-party tri-fold templates under a neutral demo brand", trifolds })

  // B6 — persona portal (investor)
  const PC = await import(join(ROOT, "lib/portal/persona-config.ts"))
  out("B6-persona.json", { note: "SIMULATED — pure accessor", noStatedCriteria: PC.getInvestorCriteria(null), statedFivePointFive: PC.getInvestorCriteria({ target_cap_rate: 5.5 }) })
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
// MAIN
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const write = args.includes("--write")
  const bIdx = args.indexOf("--baseline")
  console.log(`wave159-retrospective-maturity (lane ZA) — tree: ${ROOT}`)
  if (bIdx >= 0) { const dir = args[bIdx + 1]; if (!dir || dir.startsWith("--")) { console.log("--baseline needs an output directory (outside the repo)"); process.exitCode = 1; return } await runBaseline(resolve(dir)); return }

  // ── load the registries (real imports, from the judged tree) ──
  section("REGISTRIES · derived, never restated")
  let MR: Record<string, any> = {}, AM: Record<string, any> = {}
  try { MR = await import(join(ROOT, "lib/kernel/manager-registry.ts")) } catch (e) { check("the manager registry loads", false, (e as Error).message) }
  try { AM = await import(join(ROOT, "scripts/wave159-acceptance-map.ts")) } catch (e) { check("the acceptance map loads", false, (e as Error).message) }
  const olkJson = (() => { try { return JSON.parse(raw("docs/operations/open-loop-ledger-inventory.json") ?? "{}") } catch { return {} } })() as { items?: Array<{ id: string; wave: number; source: string }> }
  const pkgJson = (() => { try { return JSON.parse(raw("package.json") ?? "{}") } catch { return {} } })() as { scripts?: Record<string, string> }
  const reg: Registries = {
    managers: new Set(Object.keys(MR.MANAGERS ?? {})),
    md: (MR.MAINTENANCE_DOMAINS ?? {}) as Registries["md"],
    cron: (MR.CRON_MANAGER ?? {}) as Record<string, string>,
    table: (MR.TABLE_MANAGER ?? {}) as Record<string, string>,
    acc: new Map(((AM.ALL_ROWS ?? []) as Array<{ id: string; group: string; lane: string; word: string; req: string }>).map((r) => [r.id, r])),
    olk: new Map((olkJson.items ?? []).map((i) => [i.id, i])),
    pkg: new Set(Object.keys(pkgJson.scripts ?? {})),
  }
  const derivedManagers = reg.managers.size
  check(`MANAGERS derives ${derivedManagers} keys, MAINTENANCE_DOMAINS ${Object.keys(reg.md).length}, CRON_MANAGER ${Object.keys(reg.cron).length}, TABLE_MANAGER ${Object.keys(reg.table).length} (all non-empty)`,
    derivedManagers > 0 && Object.keys(reg.md).length > 0 && Object.keys(reg.cron).length > 0 && Object.keys(reg.table).length > 0)
  const frozenTotal = AM.FROZEN ? Object.values(AM.FROZEN as Record<string, number>).reduce((a, b) => a + b, 0) : -1
  check(`the acceptance map derives ${reg.acc.size} rows and they equal its own FROZEN total (${frozenTotal})`, reg.acc.size > 0 && reg.acc.size === frozenTotal)
  check(`the open-loop inventory derives ${reg.olk.size} items`, reg.olk.size > 0)
  const mdManagersKnown = Object.entries(reg.md).filter(([, d]) => !reg.managers.has(d.manager)).map(([k]) => k)
  check("every maintenance domain's manager is one of the derived MANAGERS keys (so a derived manager is never a ghost)", mdManagersKnown.length === 0, mdManagersKnown.slice(0, 5).join(", "))

  // ── RA01 — orphans, coverage, drift, annotation rules ──
  section("RA01 · the inventory is real: every id resolves, every requirement has a row, every cited call site still exists")
  const orphans = orphanIds(CAPS, reg)
  check(`RA01 POSITIVE · every one of ${new Set(CAPS.flatMap((c) => c.keys)).size} annotation ids resolves in an existing registry (md / acc / olk / cron / table)`, orphans.length === 0, orphans.join("; "))
  const fabricated: Cap = { ...CAPS[0], id: "za_control_fabricated", keys: ["md:za_control_no_such_domain", "acc:Z-NOPE-01", "olk:999X-NO-01"] }
  const caught = orphanIds([fabricated], reg)
  check("RA01 NEGATIVE · a FABRICATED id (an invented domain, acceptance row and open-loop item) is caught as an orphan — all three", caught.length === 3, caught.join("; "))
  const cov = coverage(CAPS, REQUIRED)
  check(`RA01 POSITIVE · every one of the ${REQUIRED.length} owner requirements (Waves 146–159, the 137–145 kernel, the RA15 journeys) has a row`, cov.uncovered.length === 0, cov.uncovered.join(", "))
  check("…and no row claims a requirement that is not on the list", cov.unknown.length === 0, cov.unknown.join(", "))
  const dropOne = coverage(CAPS.filter((c) => !c.covers.includes("j_design_print")), REQUIRED)
  check("RA01 NEGATIVE · removing the only row for one requirement (design → print) is caught as uncovered", dropOne.uncovered.includes("j_design_print"), dropOne.uncovered.join(", "))
  const mgrMissing = CAPS.filter((c) => !managerOf(c, reg).manager || !reg.managers.has(managerOf(c, reg).manager)).map((c) => c.id)
  check("every row's accountable manager is DERIVED from its registry ids and is one of the 13 keys", mgrMissing.length === 0, mgrMissing.join(", "))
  const proofsMissing = CAPS.flatMap((c) => managerOf(c, reg).proofs.filter((p) => !reg.pkg.has(p)).map((p) => `${c.id} → ${p}`))
  check("every derived proof named by a row's maintenance domains is a package script", proofsMissing.length === 0, proofsMissing.join("; "))
  const ann = annotationDefects(CAPS)
  check("every annotation is in the §11.2 vocabulary, the punch-list rule holds (≤ M2 where M3–M4 is intended ⇒ a lane or OWNER and a priority), and every row cites a live call site in product code", ann.length === 0, ann.join("; "))
  const plantedAnn = annotationDefects([{ ...CAPS[0], id: "za_control_unrepaired", before: "M1", intended: "M4", target: "M1", lane: "—", priority: undefined, ev: [["scripts/x.ts", 1, "x", "d"]] }])
  check("…POSITIVE CONTROL · an M1 row where M4 is intended with no lane, no priority and only script evidence is caught (3 defects)", plantedAnn.length >= 3, plantedAnn.join("; "))
  const reachedBad = CAPS.filter((c) => c.reached && !reg.pkg.has(c.reached.proof)).map((c) => `${c.id} → ${c.reached!.proof}`)
  check(`every lane result (${CAPS.filter((c) => c.reached).length} recorded) names a proof that is a package script`, reachedBad.length === 0, reachedBad.join("; "))
  const plantedReached = annotationDefects([{ ...CAPS[0], id: "za_control_reached", before: "M2", intended: "M3", target: "M3", reached: { grade: "M4", lane: "—", proof: "a guard", evidence: "" } }])
  check("…POSITIVE CONTROL · a lane result above the intended grade, from no lane, with no package-script proof and no evidence is caught (4 defects)", plantedReached.filter((d) => /reached/.test(d)).length >= 4, plantedReached.join("; "))

  const drift: string[] = []
  let evCount = 0
  for (const c of CAPS) for (const e of c.ev) { evCount++; const d = evidenceDefect(ROOT, e); if (d) drift.push(`${c.id}: ${d}`) }
  for (const p of PLANES) { evCount++; const d = evidenceDefect(ROOT, p.ev); if (d) drift.push(`plane ${p.plane}: ${d}`) }
  check(`RA01 POSITIVE · all ${evCount} sampled call sites still exist and carry their symbol IN CODE (comments stripped, strings blanked)`, drift.length === 0, drift.join("\n      "))
  // RA15 baseline rows name real capabilities, and every RA15 journey the lanes list has a baseline row
  const capIds = new Set(CAPS.map((c) => c.id))
  const badBase = BASELINE.filter((b) => !capIds.has(b.cap)).map((b) => `${b.id} → ${b.cap}`)
  const journeys = REQUIRED.filter((r) => r.id.startsWith("j_")).map((r) => r.id)
  const baseCovers = new Set(BASELINE.flatMap((b) => CAPS.find((c) => c.id === b.cap)?.covers ?? []))
  const noBase = journeys.filter((j) => !baseCovers.has(j))
  check(`RA15 baseline · every baseline row names an annotated capability, and each of the ${journeys.length} representative journeys has a baseline row`, badBase.length === 0 && noBase.length === 0, [...badBase, ...noBase].join(", "))
  const baseGuards = BASELINE.map((b) => b.guard.split(" ")[0]).filter((k) => !reg.pkg.has(k))
  check("…every baseline row's existing guard is a package script", baseGuards.length === 0, baseGuards.join(", "))

  // positive controls on a fixture under os.tmpdir() — never inside the tree
  const fx = mkdtempSync(join(tmpdir(), "w159za-"))
  try {
    mkdirSync(join(fx, "lib"), { recursive: true })
    writeFileSync(join(fx, "lib/fixture.ts"), [
      "// line 1: header — mentions realCall( in a comment",
      "export function realCall(a: number) { return a }",
      "/* a block comment naming realCall( */",
      "const s = \"realCall(\"",
      "export const y = realCall(2)",
      "// TOMBSTONE: tombstonedCall( lived here — survivor realCall at lib/fixture.ts:2",
      "const t = `realCall(${1})`",
    ].join("\n"))
    const at = (line: number, tok: string, kind: "d" | "c" | "l" = "c") => evidenceDefect(fx, ["lib/fixture.ts", line, tok, kind])
    check("drift POSITIVE CONTROL · a correctly cited line holds (definition :2 and call :5)", at(2, "realCall", "d") === null && at(5, "realCall") === null)
    check("drift NEGATIVE · a MOVED line is caught (citing :4 for a call that is on :5) and the new location is named", (at(4, "realCall") ?? "").includes("first code occurrence now at :2"), String(at(4, "realCall")))
    check("drift NEGATIVE · a symbol present only in a COMMENT is not a call site (:1, :3 and the tombstone :6)", at(1, "realCall") !== null && at(3, "realCall") !== null && at(6, "tombstonedCall") !== null)
    check("drift NEGATIVE · a symbol present only inside a STRING is not a call site (:4 and the template text :7)", at(4, "realCall") !== null && at(7, "realCall") !== null, `:4 → ${at(4, "realCall")} · :7 → ${at(7, "realCall")}`)
    check("drift NEGATIVE · a missing file and a line past the end are caught", evidenceDefect(fx, ["lib/nope.ts", 1, "x", "c"]) !== null && at(99, "realCall") !== null)
    // and on the REAL tree: every cited site moved down one line is caught, unless that next line ALSO carries the token in code
    let movedCaught = 0, movedSame = 0, movedTotal = 0
    for (const c of CAPS) for (const e of c.ev) {
      if (evidenceDefect(ROOT, e) !== null) continue
      movedTotal++
      const shifted: Ev = [e[0], e[1] + 1, e[2], e[3]]
      if (evidenceDefect(ROOT, shifted) !== null) movedCaught++; else movedSame++
    }
    check(`drift NEGATIVE · on the real tree, ${movedCaught} of ${movedTotal} cited sites moved one line down are caught (${movedSame} whose next line also carries the token are, correctly, not)`, movedTotal > 0 && movedCaught + movedSame === movedTotal && movedCaught > 0)
  } finally { rmSync(fx, { recursive: true, force: true }) }

  const exists = (p: string) => existsSync(join(ROOT, p))
  const srcD = sourceDefects(CAPS, exists)
  check("every requirement source is honest: no report in the tree is called unavailable, every cited docs/ file exists", srcD.length === 0, srcD.join("; "))
  const srcPlanted = sourceDefects([{ id: "za_control_src", src: "WAVE159 final report: unavailable + docs/operations/WAVE999-NO-SUCH-REPORT.md" }], exists)
  check("…POSITIVE CONTROL · calling the WAVE159 report unavailable and citing a non-existent doc are both caught", srcPlanted.length === 2, srcPlanted.join("; "))

  // the REQUIRED phrases against their sources (when on this machine)
  const norm = (s: string) => s.replace(/\s+/g, " ").toLowerCase()
  const directivePath = findDirective(), lanesPath = findLanes()
  const directive = directivePath ? norm(readFileSync(directivePath, "utf8")) : null
  const lanes = lanesPath ? norm(readFileSync(lanesPath, "utf8")) : null
  if (directive) {
    const miss = REQUIRED.filter((r) => r.src.startsWith("DIRECTIVE") && !directive.includes(norm(r.phrase))).map((r) => r.id)
    check(`every DIRECTIVE requirement phrase is quoted from THE DIRECTIVE (${REQUIRED.filter((r) => r.src.startsWith("DIRECTIVE")).length} phrases)`, miss.length === 0, miss.join(", "))
    check("…POSITIVE CONTROL · an invented phrase is not found in THE DIRECTIVE", !directive.includes(norm("quantum escrow teleporter")))
  } else console.log("  · THE DIRECTIVE is not on this machine — the frozen requirement list stands (blind spot, not a pass)")
  if (lanes) {
    const miss = REQUIRED.filter((r) => r.src.startsWith("Z-LANES") && !lanes.includes(norm(r.phrase))).map((r) => r.id)
    check(`every Z-LANES requirement phrase is quoted from Z-LANES §ZA (${REQUIRED.filter((r) => r.src.startsWith("Z-LANES")).length} phrases)`, miss.length === 0, miss.join(", "))
  } else console.log("  · Z-LANES is not on this machine — the frozen requirement list stands (blind spot, not a pass)")

  // ── §3 — the manager-registry header ──
  section("HEADER · lib/kernel/manager-registry.ts states the count it derives (§3)")
  const regSrc = raw("lib/kernel/manager-registry.ts") ?? ""
  const hd = headerDefects(regSrc, derivedManagers)
  check(`the header's stated counts equal the derived count (${derivedManagers}): ${hd.stated.join(", ")}`, hd.defects.length === 0, hd.defects.join("; "))
  const planted = regSrc.replace(/\b13 accountable managers\b|\b\d+ accountable managers\b/, "12 accountable managers").replace(/the 13th seat/, "the 14th seat")
  const hdPlanted = headerDefects(planted, derivedManagers)
  check("…POSITIVE CONTROL · a header saying \"12 accountable managers\" and \"the 14th seat\" against the derived count is caught (both)", hdPlanted.defects.some((d) => /says 12/.test(d)) && hdPlanted.defects.some((d) => /14th seat/.test(d)), hdPlanted.defects.join("; "))

  // ── RA02 — nine planes ──
  section("RA02 · the nine governance planes: derived from the code, each mapped to a call site, a guard, a positive and a negative")
  const ledgerSrc = raw("lib/kernel/action-ledger.ts") ?? ""
  const cp = codePlanes(ledgerSrc)
  const pd = planeDefects(PLANES, cp.planes)
  check(`RA02 POSITIVE · the plane map is EXACTLY the ${cp.planes.length} planes of GOVERNANCE_VERB_MAP (${cp.planes.join(", ")})`, cp.planes.length > 0 && pd.length === 0, pd.join("; "))
  const pdPlanted = planeDefects([...PLANES.filter((p) => p.plane !== "closing"), { ...PLANES[0], plane: "za_invented_plane" }], cp.planes)
  check("RA02 NEGATIVE · a DROPPED plane (closing) and an INVENTED one are both caught", pdPlanted.length === 2, pdPlanted.join("; "))
  const guardLits = (key: string): string[] | null => {
    const cmd = pkgJson.scripts?.[key]; if (!cmd) return null
    const file = (cmd.match(/scripts\/[A-Za-z0-9._-]+\.ts/g) ?? []).pop(); if (!file) return null
    const s = raw(file); return s ? stringLiterals(s).map((l) => l.text) : null
  }
  const litMiss: string[] = []
  for (const p of PLANES) {
    const posL = guardLits(p.guard), negL = guardLits(PLANE_NEG_GUARD[p.plane] ?? p.guard)
    if (!posL) litMiss.push(`${p.plane}: ${p.guard} is not a package script over a readable guard`)
    else if (!posL.some((t) => t.includes(p.pos))) litMiss.push(`${p.plane}: positive "${p.pos}" not in ${p.guard}`)
    if (!negL) litMiss.push(`${p.plane}: ${PLANE_NEG_GUARD[p.plane] ?? p.guard} unreadable`)
    else if (!negL.some((t) => t.includes(p.neg))) litMiss.push(`${p.plane}: negative "${p.neg}" not in ${PLANE_NEG_GUARD[p.plane] ?? p.guard}`)
  }
  check("RA02 POSITIVE · every plane's positive and negative assertion is a literal in a package-script guard (read from its string literals, comments excluded)", litMiss.length === 0, litMiss.join("; "))
  const fakeLits = guardLits("test:manager-delegation") ?? []
  check("…POSITIVE CONTROL · an assertion name that no guard holds is not found", !fakeLits.some((t) => t.includes("ZA invented assertion name 0451")) && fakeLits.length > 0)

  // RA02 driven through the real ledger doors over the in-memory client
  section("RA02 · DRIVEN (SIMULATED) — the real lib/kernel/action-ledger.ts doors over scripts/in-memory-supabase.ts, receipts read back")
  const driven: string[] = []
  try {
    const L = await import(join(ROOT, "lib/kernel/action-ledger.ts"))
    const B = "b9b9b9b9-0000-4000-8000-000000000159", B2 = "b8b8b8b8-0000-4000-8000-000000000159", C = "c9c9c9c9-0000-4000-8000-000000000159"
    // the decision vocabulary of every plane: mapped spelling → a verb; an unmapped spelling → null (never a guessed ALLOW)
    const vocab: string[] = []
    for (const plane of cp.planes) {
      const spelling = Object.keys((ledgerSrc.match(new RegExp(`\\b${plane}:\\s*\\{([^}]*)\\}`)) ?? ["", ""])[1].split(",").reduce((o, kv) => { const k = kv.split(":")[0]?.trim().replace(/^"|"$/g, ""); if (k) o[k] = 1; return o }, {} as Record<string, number>))[0]
      const rec = L.governanceRecord({ plane, verdict: spelling, scope: { brokerageId: B }, actor: { type: "system" }, rationale: "ZA probe" } as never) as Row
      const bad = L.governanceRecord({ plane, verdict: "za_unmapped_spelling", scope: { brokerageId: B }, actor: { type: "system" }, rationale: "ZA probe" } as never) as Row
      if (!(typeof rec.decision === "string" && rec.plane === plane && bad.decision === null)) vocab.push(`${plane}/${spelling} → ${rec.decision}; unmapped → ${bad.decision}`)
    }
    check(`RA02 POSITIVE · governanceRecord reads a verb for one real spelling of EACH of the ${cp.planes.length} planes, and RA02 NEGATIVE · an unmapped spelling reads null on every plane`, vocab.length === 0 && cp.planes.length > 0, vocab.join("; "))
    driven.push(`governanceRecord over all ${cp.planes.length} planes: a mapped verdict reads its verb; an unmapped verdict reads \`decision: null\` (never a guessed ALLOW).`)

    const world = () => memSupabase({ agent_action_ledger: [], users: [], brokerage_settings: [] }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }) as unknown as { tables: Record<string, Row[]> } & Record<string, unknown>
    const ctx = (over: Record<string, unknown>) => ({ brokerageId: B, action: "ai.tool.za_probe_send", channel: "ai_tool", actor: { type: "manager", managerKey: "ai_isa" }, subject: { type: "contact", id: C }, riskClass: "COMMUNICATION", systemSource: "za_guard", ...over })
    let runs = 0
    const run = async () => { runs++; return { success: true } }

    const w1 = world()
    const ok = await L.ledgerToolCall(ctx({ cycle: "za-allow-1", trustClass: "verified_first_party" }) as never, run, { client: w1 as never }) as Row
    const okRows = w1.tables.agent_action_ledger ?? []
    check("RA02 POSITIVE · tool_boundary / action_sink: a COMMUNICATION call on a verified first-party origin RUNS once and settles one executed row whose governance reads ALLOW (receipt read back)",
      runs === 1 && ok?.success === true && okRows.length === 1 && okRows[0].status === "executed" && (okRows[0].detail as Row)?.governance?.decision === "ALLOW", JSON.stringify(okRows.map((r) => ({ a: r.action, s: r.status, g: (r.detail as Row)?.governance?.decision }))))
    const again = await L.ledgerToolCall(ctx({ cycle: "za-allow-1", trustClass: "verified_first_party" }) as never, run, { client: w1 as never }) as Row
    check("…recovery: the SAME call replayed is answered from the receipt — the run is not called again, still one row", runs === 1 && (w1.tables.agent_action_ledger ?? []).length === 1 && again?.success === true)
    driven.push("ledgerToolCall, verified first-party COMMUNICATION: runs once, one `executed` row with governance ALLOW; the replay is answered from the receipt (no second run).")

    const w2 = world(); runs = 0
    const held = await L.ledgerToolCall(ctx({ cycle: "za-hold-1", trustClass: "public_web_text" }) as never, run, { client: w2 as never }) as Row
    const hRows = w2.tables.agent_action_ledger ?? []
    check("RA02 NEGATIVE · tool_boundary: the same call resting on PUBLIC WEB TEXT with no verification is HELD before the claim — the run is never called, typed feedback, ONE decision row on plane tool_boundary",
      runs === 0 && held?.success === false && held?.governance?.decision === "HOLD" && hRows.length === 1 && /\.decision\./.test(String(hRows[0].action)) && (hRows[0].detail as Row)?.governance?.plane === "tool_boundary",
      JSON.stringify({ held: held?.governance, rows: hRows.map((r) => ({ a: r.action, p: (r.detail as Row)?.governance?.plane, d: (r.detail as Row)?.governance?.decision })) }))
    driven.push("ledgerToolCall, public-web-text origin: HELD before the claim, the run never called, one `*.decision.wait` row on plane `tool_boundary`.")

    const w3 = world(); runs = 0
    const claims = await L.ledgerToolCall(ctx({ cycle: "za-claims-1", trustClass: "model_output", sink: { modelClaims: { approved: true, trust_class: "verified_first_party" } } }) as never, run, { client: w3 as never }) as Row
    check("RA02 NEGATIVE · a MODEL that claims it was approved and verified changes nothing: HELD, the run never called (model claims are never read)", runs === 0 && claims?.governance?.decision === "HOLD")
    const w4 = world(); runs = 0
    const target = await L.ledgerToolCall(ctx({ cycle: "za-target-1", trustClass: "verified_first_party", sink: { proposedTargetManager: "finance_manager", allowedManagers: ["ai_isa"] } }) as never, run, { client: w4 as never }) as Row
    check("RA02 NEGATIVE · a model-named target manager outside the caller's capability set is DENIED, nothing ran", runs === 0 && target?.governance?.decision === "DENY")
    driven.push("ledgerToolCall: a model's own approval claim → HOLD; a model-named target outside the capability set → DENY; neither runs.")

    const w5 = world(); runs = 0
    const foreign = await L.withActionLedger(ctx({ cycle: "za-foreign-1", action: "finance.residual.release", riskClass: "FINANCIAL", actor: { type: "manager", managerKey: "finance_manager" }, subject: { type: "residual", id: C }, sink: { decision: { id: "d-za", brokerageId: B2, decider: "finance_manager" } } }) as never,
      async () => { runs++; return { ok: true } }, { settle: () => ({ status: "executed", outcome: "done" }), replay: (c: Row) => ({ ok: false, refused: c.kind }) } as never, { client: w5 as never }) as Row
    const fRows = w5.tables.agent_action_ledger ?? []
    check("RA02 NEGATIVE · action_sink: withActionLedger refuses a carried decision of ANOTHER TENANT before the claim — run never called, one do_nothing decision row recorded DENY on plane action_sink (the generic door's own plane, P19 — never tool_boundary)",
      runs === 0 && foreign?.ok === false && foreign?.refused === "refused" && fRows.length === 1 && /\.decision\.do_nothing$/.test(String(fRows[0].action)) && (fRows[0].detail as Row)?.governance?.plane === "action_sink" && (fRows[0].detail as Row)?.governance?.decision === "DENY", JSON.stringify(fRows.map((r) => ({ a: r.action, p: (r.detail as Row)?.governance?.plane, d: (r.detail as Row)?.governance?.decision }))))
    driven.push("withActionLedger with another tenant's carried decision: refused before the claim, one `*.decision.do_nothing` row reading DENY on plane `action_sink`. P19 (closed by ZA2): `refuseCarriedDecision` (lib/kernel/action-ledger.ts:1581) still reuses `refuseAtSink` but names its own plane, so a reader counting refusals by plane no longer attributes generic-door refusals to the tool boundary (test:wave159-za2 counts both planes; before ZA2 this row read `tool_boundary`).")
  } catch (e) {
    check("RA02 · the ledger doors load and run over the in-memory client", false, (e as Error).stack?.split("\n").slice(0, 3).join(" | "))
  }

  // ── lane upgrades (Z-LANES-B2) ──
  section("LANE UPGRADES · before → after, keyed by existing rows, each with live evidence and a red-at-base guard")
  const upd = upgradeDefects(UPGRADES, CAPS, reg.pkg)
  check(`every one of ${UPGRADES.length} lane-upgrade rows names an existing capability, starts from its baseline, stays within its intended grade and names a package-script guard`, upd.length === 0, upd.join("; "))
  const base0 = CAPS.find((c) => g(c.intended) < 4) ?? CAPS[0]
  const plantedUp = upgradeDefects([
    { id: "za_control_no_such_row", lane: "ZD2", gate: "control", before: "M2", after: "M2", statusBefore: "PARTIAL", statusAfter: "PARTIAL", verify: "driven test", guard: "test:wave159-za", ev: [["lib/x.ts", 1, "x", "c"]], note: "control" },
    { id: base0.id, lane: "ZD2", gate: "control", before: GRADES[(g(base0.before) + 1) % GRADES.length], after: "M4", statusBefore: base0.status, statusAfter: "PARTIAL", verify: "driven test", guard: "test:no-such-guard", ev: [["scripts/x.ts", 1, "x", "d"]], note: "control" },
  ], CAPS, reg.pkg)
  check("…POSITIVE CONTROL · an invented row id, a before that is not the baseline, an after above the intended grade, a guard that is no script and script-only evidence are each caught",
    ["no such capability row", "but the baseline row says", "a package script", "no live call site", "not product code"].every((s) => plantedUp.some((d) => d.includes(s))) && plantedUp.some((d) => d.includes("above the intended")), plantedUp.join("; "))
  const upDrift: string[] = []
  for (const u of UPGRADES) for (const e of u.ev) { const d = evidenceDefect(ROOT, e); if (d) upDrift.push(`${u.id}: ${d}`) }
  check(`every one of the ${UPGRADES.reduce((n, u) => n + u.ev.length, 0)} upgrade citations still exists and carries its symbol IN CODE (comments stripped, strings blanked)`, upDrift.length === 0, upDrift.join("; "))
  const moved = UPGRADES[0] ? evidenceDefect(ROOT, [UPGRADES[0].ev[0][0], UPGRADES[0].ev[0][1] + 1, UPGRADES[0].ev[0][2], UPGRADES[0].ev[0][3]]) : "none"
  check("…POSITIVE CONTROL · the same citation moved one line is caught", moved !== null, String(moved))

  // ── the generated doc ──
  section("DOC · docs/operations/WAVE159-RETROSPECTIVE-CAPABILITY-MATURITY.md is what the registries generate")
  const mdByWave = new Map<number, number>()
  for (const d of Object.values(reg.md)) { const w = waveOf(String(d.what ?? "")); if (w !== null) mdByWave.set(w, (mdByWave.get(w) ?? 0) + 1) }
  const olkByWave = new Map<number, number>(); for (const i of reg.olk.values()) olkByWave.set(i.wave, (olkByWave.get(i.wave) ?? 0) + 1)
  const accByGroup = new Map<string, number>(); for (const r of reg.acc.values()) accByGroup.set(r.group, (accByGroup.get(r.group) ?? 0) + 1)
  const ledgerDoc = raw("docs/architecture/OS-ARBITRATION-COVERAGE.md") ?? ""
  const ledgerTotals = (ledgerDoc.match(/^Rows:\s*\*\*\d+\*\*.*$/m)?.[0] ?? "unreadable").replace(/\*\*/g, "").replace(/\s+/g, " ").trim().slice(0, 400)
  check(`the OS coverage ledger's totals line is read from its generated doc (${ledgerTotals.slice(0, 80)}…)`, ledgerTotals !== "unreadable")
  const proof = (() => { try { return (JSON.parse(raw("scripts/proof-ownership-baseline.json") ?? "null")?.unowned ?? null)?.length ?? null } catch { return null } })() as number | null
  const doc = renderDoc(reg, { codePlanes: cp, ledgerTotals, headerStated: hd.stated, derivedManagers, mdByWave, olkByWave, accByGroup, proofUnowned: proof, driven: driven.length ? driven : ["(the driven section did not run — see the failure above)"] })
  if (write) { writeFileSync(join(ROOT, DOC_PATH), doc + "\n"); console.log(`  wrote ${DOC_PATH} (${doc.split("\n").length} lines)`) }
  const onDisk = raw(DOC_PATH)
  check(`the committed doc is exactly what the registries generate (${doc.split("\n").length} lines)`, onDisk === doc + "\n", onDisk === null ? "the doc does not exist — run with --write" : "stale — run with --write and commit")
  check("…POSITIVE CONTROL · a one-character edit to the generated text is detected as stale", (doc + "\n").replace("M2", "M3") !== doc + "\n")
  const forbidden = /\bclaude-(?:[a-z]+-)*\d|\bgpt-\d|Kling|AXEN|Your Home Sold Guaranteed/i
  check("the doc names no model identifier and no hard-coded tenant identity", !forbidden.test(doc), (doc.match(forbidden) ?? [""])[0])
  check("…POSITIVE CONTROL · a planted model identifier is caught", forbidden.test(`${doc}\nwritten by ${["claude", "planted", "1"].join("-")}`))

  // ── the punch list, printed for the integrator ──
  section("PUNCH LIST (derived) — before ≤ M2 where M3–M4 is intended, plus OPEN ENGINEERING, by business impact")
  for (const c of CAPS.filter((x) => (g(x.before) <= 2 && g(x.intended) >= 3) || x.status === "OPEN ENGINEERING").sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)))
    console.log(`  ${String(c.priority ?? "—").padStart(2)} ${c.lane.padEnd(5)} ${c.id.padEnd(28)} ${c.before} → ${c.intended}  ${c.ev[0][0]}:${c.ev[0][1]}`)

  console.log(`\n${passes} passed, ${failures} failed`)
  console.log(failures === 0 ? "WAVE159_ZA_PASS" : "WAVE159_ZA_FAIL")
  if (failures) console.log(`failed: ${failed.join(" | ")}`)
  console.log("\nBLIND SPOTS")
  for (const b of BLIND_SPOTS) console.log(`  - ${b}`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((e) => { console.error(e); console.log("\n0 passed, 1 failed\nWAVE159_ZA_FAIL"); process.exitCode = 1 })
