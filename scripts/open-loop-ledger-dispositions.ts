/**
 * scripts/open-loop-ledger-dispositions.ts — the 148K auditor's MANUAL dispositions (wave 148, lane 148K).
 *
 * One entry per inventory id that the rules in scripts/open-loop-ledger.ts cannot decide honestly on their own.
 * Every `closed` entry names evidence the generator re-derives on every run (`path#anchor` in STRIPPED source,
 * `raw:path#text` for a comment/doc fix, `absent:path#token` only beside a survivor, `mig:`, `key:`, `chain:`), so a
 * closure that stops being true turns test:open-loop-ledger red. Every `carried` entry names a kind, an owner from
 * the vocabulary and a reason. Ruling references: WAVE148_SPEC.md "OWNER RULINGS (2026-11-01)".
 */
import type { Disposition } from "./open-loop-ledger"
// Wave 149 (lane 149J, owner ruling 20): the 575 rows wave 148 left `unverified`, each re-read and dispositioned. Kept in
// its own module for review; spread into the one map at the end of this file (a manual row written above wins).
import { WAVE149J_DISPOSITIONS } from "./open-loop-ledger-dispositions-149j"
// Wave 153 (lane 153K, owner ruling 16): launch-critical rows re-read at 34124d98; spread LAST so the later re-evaluation wins.
import { WAVE153K_DISPOSITIONS } from "./open-loop-ledger-dispositions-153k"
import { WAVE153L_DISPOSITIONS } from "./open-loop-ledger-dispositions-153l"
// Wave 154 (lane 154K, directive K2): the 106 launch-critical carried rows re-read at 055167e9; spread LAST so it wins.
import { WAVE154K_DISPOSITIONS } from "./open-loop-ledger-dispositions-154k"
// Wave 154 (lane 154M): sign-on-read for private documents closes 146A-SO-02 / 146Z-NC-02; spread LAST so it wins.
import { WAVE154M_DISPOSITIONS } from "./open-loop-ledger-dispositions-154m"
// Wave 155 (lane 155K, directive K): first-party topic sweep closes 145G-SO-02 / 145G-OL-09; spread LAST so it wins.
import { WAVE155K_DISPOSITIONS } from "./open-loop-ledger-dispositions-155k"

const Z147 = "wave 147 convergence (lane 147Z closure table)"
const I147 = "wave 147 integrator (WIP 14) / lane 147I"
const K148 = "wave 148 lane 148K"
const R22 = "owner ruling 22 (2026-11-01): go with the recommendation"
const handed = (o: Disposition["o"], r: string, lc = false): Disposition => ({ s: "carried", k: "handed-to-lane", o, r, lc })

export const MANUAL_DISPOSITIONS: Record<string, Disposition> = {
  ...WAVE149J_DISPOSITIONS,
  // ── wave 147 · lane A (consented intake) ──────────────────────────────────────────────────────────────────────────
  "147A-SO-01": { ...handed("lane148B", "Seven doors still create contacts their own way (147Z partial: widget + kiosk merged). Ruling 4 assigns all seven onto captureContact / captureConsentedContact with the injected-client seam to lane 148B.", true), e: ["app/api/widget/intake/route.ts#captureConsentedContact"] },
  "147A-SO-02": handed("lane148B", "Embed widget consent box — decided by ruling 22 (the embed gets the C15 consent component); built by lane 148B.", true),
  "147A-SO-03": handed("lane148B", "Door-constant wording beside each client label: C15 (one consent component + wording_hash / wording_version) is lane 148B's contract.", true),
  "147A-SO-04": handed("lane148B", "Meta lead-form legal_content not fetched (record says platform_disclosure_not_captured — honest). Ad intake is one of ruling 4's seven doors (lib/ads/ad-lead-intake.ts, lane 148B); the Meta adapter fetch rides with it.", true),
  "147A-SO-05": { s: "closed", e: ["lib/kernel/manager-signals.ts#export async function answerConsentedIntake", "lib/kernel/signal-registry.ts#contact_consented_intake:       { consumers: [\"ai_isa\"], disposition: \"handled\""], by: Z147 },
  "147A-SO-06": handed("lane148C", "A UI for purpose-gated research reads: ruling 1 widens the reader's roles (admin, platform, agent, team lead, broker, compliance, support) — lane 148C builds the surface on lib/enrichment/protected-research-store.ts.", true),
  "147A-OL-01": { s: "closed", e: ["app/actions/privacy/data-subject-requests.ts#readProtectedAttributes", "absent:scripts/production-readiness-guard.ts#protected_research_attributes: "], by: I147 },
  "147A-OL-02": { s: "closed", e: ["lib/kernel/manager-signals.ts#export async function answerConsentedIntake"], by: Z147 },
  "147A-OL-03": { ...handed("lane148B", "PARTIAL — the public kiosk (app/api/open-house/attend) is on C8; seller-open-house checkInAttendee and the kernel walk-in (lib/kernel/open-house.ts resolveOrCreateOpenHouseContact) are not. Ruling 4 → lane 148B.", true), e: ["app/api/open-house/attend/route.ts#captureConsentedContact"] },
  "147A-OL-04": handed("lane148G", "Market-report capture form → captureConsentedContact (C8): lane 148G's funnel form (C21) uses lane B's C15 + C8."),
  "147A-OL-05": { s: "closed", e: ["key:test:consented-intake"], by: I147 },
  // ── lane B (movement) ─────────────────────────────────────────────────────────────────────────────────────────────
  "147B-SO-01": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#movementSignalsForArbiter", "app/api/cron/enrichment-processor/route.ts#let movementRaised = 0"], by: Z147 },
  "147B-SO-02": { s: "carried", k: "licensing", o: "lane148F", r: "Probate / deed-transfer / street-use permit datasets need a VERIFIED registry entry — ruling 6 + C19 (market_dataset_verifications, m918) are lane 148F; until verified no signal rises above unknown. WARN / rezoning / school boundaries stay manual (adapter + connector missing)." },
  "147B-SO-03": { s: "carried", k: "deferred", o: "owner", r: "By design: a research decision records the cheapest strategies; running a paid one is the budget-gated rail's own path. No automatic paid-research executor (owner: no provider purchases)." },
  "147B-SO-04": { s: "closed", e: ["app/actions/movement-signals.ts#recordMovementOutcome"], by: Z147 },
  "147B-SO-05": { s: "carried", k: "handed-to-lane", o: "lane148F", e: ["lib/enrichment/life-event-vocabulary.ts#export"], r: "Spelling drift merged onto one vocabulary by 147Z (writers + readers); the stored-row backfill SQL and the chronology fields (event_at / observed_at / sequence / supersedes) are ruling 5 / C20 — lane 148F." },
  "147B-SO-06": { s: "closed", e: ["lib/intent/movement-source-registry.ts#platform_scrape_contested"], by: `${R22} — contested sources stay manual-only, automated Nextdoor refused (kept, recorded)` },
  "147B-SO-07": { s: "carried", k: "owner-sql", o: "owner", r: "[OWNER_SQL]", lc: true },
  "147B-OL-01": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#movementSignalsForArbiter"], by: Z147 },
  "147B-OL-02": { s: "closed", e: ["app/api/cron/enrichment-processor/route.ts#let movementRaised = 0"], by: "wave 147 integrator (WIP 4)" },
  "147B-OL-03": { s: "closed", e: ["lib/kernel/signal-registry.ts#movement_signal_ids"], by: Z147 },
  "147B-OL-04": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#function lifeEventMenu"], by: `${Z147}; ruling 17 re-opened the life-event menu (quiet monitoring / research / education / outreach / human) — lane 148F replaced narrowMenuForLifeEvent with lifeEventMenu (the anchor follows the survivor)` },
  "147B-OL-06": { s: "closed", e: ["lib/intent/movement-source-registry.ts#we_dealmachine"], by: "lane 147B (row present)" },
  "147B-OL-07": handed("lane148C", "Advisory: research reads of movement evidence go through the service client AFTER the purpose gate (RLS admits the lead desk only) — ruling 1's reader widening (lane 148C) must honour it."),
  // ── lane C (buyer) ────────────────────────────────────────────────────────────────────────────────────────────────
  "147C-SO-01": handed("lane148E", "Portal search 'Search Criteria' card still reads raw inferred_* columns; the chips are provenance-aware. Buyer search UX (C10/C18) is lane 148E."),
  "147C-SO-02": handed("lane148E", "property_interests is a second criteria store (CLAUDE.md §6) — merge onto property_preferences with the buyer-criteria store (lane 148E, with D's transcript writer)."),
  "147C-SO-03": handed("lane148E", "Stated school-district phrases have no home in property_preferences — criteria store change (lane 148E)."),
  "147C-SO-04": { s: "carried", k: "deferred", o: "lane148E", r: "Coming Soon deliberately absent from buyer search: the public status set (C12) and per-MLS Coming Soon policy decide it; lane 148E reads publiclyVisibleListingStatuses if the owner wants it." },
  "147C-SO-05": { s: "carried", k: "missing-credentials", o: "lane148E", r: "Commute / walkability / natural light unknown until a provider is wired: ruling 7 + 22 — Mapbox Matrix/Directions first behind routeCapability (lane 148E); key WAITING_EXTERNAL by name; Walk Score evaluated, not bought." },
  "147C-SO-06": handed("lane148E", "Dedicated model key buyer_match_explanation (147C Outside-lane 6) not added — the switch lives in lib/buyer-search/conversational-search.ts (lane 148E) beside the lib/ai/models.ts entry."),
  "147C-SO-07": handed("lane148E", "lib/buyer-search/__tests__/intent-parser.test.ts: 6 stale expectations, no runner wires __tests__ — lane 148E owns lib/buyer-search/__tests__."),
  "147C-OL-01": { s: "closed", e: ["lib/buyer-search/search-engine.ts#buyerShoppableListingStatuses"], by: Z147 },
  "147C-OL-04": { s: "closed", e: ["lib/buyer-execution/voice-assistant-integration.ts#loadBuyerCriteria"], by: Z147 },
  "147C-OL-05": handed("lane148D", "Explicit channel on proposeWrittenCriteriaAlert (inferred today, verified correct for both callers): rides ruling 9 (buyers' words recorded with channel) — lanes 148D/148E."),
  "147C-OL-06": handed("lane148E", "buyer_match_explanation model key + the narrateFitExplanation feature switch (lib/buyer-search/conversational-search.ts) — lane 148E."),
  // ── lane D (DealMachine) ──────────────────────────────────────────────────────────────────────────────────────────
  "147D-SO-01": { s: "carried", k: "inherent-limit", o: "inherent", r: "[BS_SCOPE]" },
  "147D-SO-02": { s: "carried", k: "licensing", o: "lane148J", r: "DealMachine platform-paid evaluation — ruling 19 + 22, lane 148J; an adapter only on terms confirmed in writing (WAITING_EXTERNAL DEALMACHINE_API_KEY, named only)." },
  "147D-SO-03": handed("lane148J", "DealMachine fill/match rates and BatchData per-match rate unmeasured — lane 148J's field-by-field coverage and cost matrix (ruling 19)."),
  "147D-SO-04": handed("lane148J", "Ratchet: no lib/providers/dealmachine/ while the license verdict stands — lane 148J's provider-consolidation guard."),
  "147D-OL-01": { s: "closed", e: ["lib/intent/movement-source-registry.ts#we_dealmachine"], by: "lane 147B (row present, license not_permitted)" },
  "147D-OL-02": { s: "closed", e: ["lib/intent/movement-source-registry.ts#we_dealmachine"], by: "lane 147B (row present, license not_permitted)" },
  "147D-OL-03": handed("lane148J", "The record-time refusal assertion for a we_dealmachine record is not added (147Z Still open 5) — lane 148J (provider consolidation) with lane 148F's movement guard."),
  "147D-OL-04": { s: "closed", e: ["lib/intent/movement-source-registry.ts#we_dealmachine", "absent:lib/enrichment/intent-signal-sources.ts#\"dealmachine\""], by: "held — dealmachine is not a producing provider" },
  // ── lane E (magnets / market reports) ─────────────────────────────────────────────────────────────────────────────
  "147E-SO-02": { s: "closed", e: ["app/actions/ai-market-intelligence.ts#produceMarketReport", "absent:lib/market-intelligence/report-builder.ts#"], by: Z147 },
  "147E-SO-03": handed("lane148G", "MagnetBuilder has no territory field (147E Outside-lane 4) — lane 148G's funnel builder (C21)."),
  "147E-SO-04": { s: "carried", k: "inherent-limit", o: "inherent", r: "By design: AI cost is booked on ai_tool_usage and RentCast on the vendor ledger; the ledger row names both rails rather than restating a price it does not hold." },
  "147E-SO-05": handed("lane148G", "Staged / failed magnet deliverables have no event-driven retry (147E Outside-lane 7) — lane 148G requirement 4 (retry + undelivered-asset recovery)."),
  "147E-SO-06": handed("lane148G", "Street-grain per-recipient reports supported by the producer but not triggered per capture — lane 148G (market reports)."),
  "147E-OL-01": { s: "closed", e: ["lib/ai-isa/capability-catalogue.ts#const { produceMarketReport } = await import(\"@/lib/market-reports/producer\")"], by: Z147 },
  "147E-OL-03": { s: "closed", e: ["app/actions/creative-playbooks.ts#createdBy: ctx.userId"], by: Z147 },
  "147E-OL-04": handed("lane148G", "MagnetBuilder territory inputs → settings.market_report.territory passthrough in app/actions/lead-magnets-actions.ts — lane 148G."),
  "147E-OL-05": handed("lane148G", "Portal market-updates page listing delivered reports — lane 148G (deliverables) on the C4 portal card."),
  "147E-OL-06": handed("lane148B", "Whatever replaces captureFormSubmission must keep recordPromisedDeliverable → deliverPromised after the Contact upsert — lane 148B (doors) with lane 148G."),
  "147E-OL-07": handed("lane148G", "Magnet deliverable stall as a C14 completion (owner campaign_orchestrator; staged/failed > 1h → ensureDeliverableForPublish then notify) — lane 148G."),
  // ── lane F (listings / events) ────────────────────────────────────────────────────────────────────────────────────
  "147F-SO-01": { s: "carried", k: "missing-code", o: "lane148Z", r: "The frozen ratchet: 151 unledgered consequential writes + 36 refusal-blind replay hooks sit in the census baseline (it may only fall). Each needs withActionLedger at its door — Law 5 debt, no lane owns the whole list." },
  "147F-SO-02": { s: "closed", e: ["app/actions/open-house.ts#virtual_open_house", "app/actions/seller-open-house.ts#brokerOpen"], by: `${Z147}; ruling 20 (Zoom attendance) — lane 148H` },
  "147F-SO-03": { s: "closed", e: ["app/api/open-house/attend/route.ts#captureConsentedContact"], by: Z147 },
  "147F-SO-04": { s: "closed", e: ["lib/listings/listing-slug.ts#const columns = /^[0-9a-f]{8}-"], by: `${Z147} — parameterised .eq lookup; since wave 159 round QZ (lane SC3c) the one public listing resolver, resolvePublicListing, where getListingBySlug was consolidated`, lc: true },
  "147F-SO-05": { s: "closed", e: ["app/components/dashboard/listings/lifecycle/archive-listing-control.tsx#archiveListing"], by: Z147 },
  "147F-SO-06": { s: "carried", k: "owner-decision", o: "owner", r: "Per-MLS Coming Soon permission is an attested tenant decision in lib/compliance/coming-soon-policy.ts (MLS rules vary) — not a code gap." },
  "147F-SO-07": { s: "carried", k: "missing-credentials", o: "owner", e: ["env:RENTCAST_API_KEY"], r: "Feed-driven activation needs RENTCAST_API_KEY or the tenant's IDX connection; without either the verdict is 'unverifiable' and the human launch door is the path." },
  "147F-OL-01": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#claim.kind === \"refused\""], by: Z147 },
  "147F-OL-02": { s: "closed", e: ["lib/buyer-search/market-watch.ts#.is(\"deleted_at\", null)"], by: Z147 },
  "147F-OL-03": { ...handed("lane148B", "PARTIAL — kiosk merged; seller-open-house checkInAttendee and the kernel walk-in remain (ruling 4, lane 148B).", true), e: ["app/api/open-house/attend/route.ts#captureConsentedContact"] },
  "147F-OL-04": { s: "closed", e: ["key:test:listing-lifecycle", "key:test:event-checkin-writers", "key:test:action-evidence-census"], by: I147 },
  // ── lane G (SMS / completions) ────────────────────────────────────────────────────────────────────────────────────
  "147G-SO-02": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#trackManagerDecision", "lib/ai-isa/speed-to-lead.ts#trackManagerDecision"], by: Z147 },
  "147G-SO-03": { s: "carried", k: "missing-credentials", o: "owner", r: "[WE_DEPLOY]" },
  "147G-SO-04": { s: "carried", k: "owner-decision", o: "owner", r: `${R22}: texting in counts as consent, NO unattended reply until identified — the code already holds it (kept); no AI spam read before contact creation was ordered.` },
  "147G-SO-05": handed("lane148I", "broken_integration is catalogued but not auto-detected from a responder refusal naming a connection — C25 governed config self-heal (lane 148I)."),
  "147G-SO-06": { s: "carried", k: "inherent-limit", o: "inherent", r: "By ruling (CLAUDE.md §5): a LEAD's text rides the lead door — no completion, no SMS reply. A rule, not a loop." },
  "147G-SO-07": { s: "closed", e: ["raw:lib/ai-reply-coach/reply-draft-core.ts#lib/communications/inbound-reply-executors.ts draftProactiveReply"], by: Z147 },
  "147G-SO-08": handed("lane148I", "routeToAgent dedupes the agent task per contact per UTC day, so a task that pre-dates the completion reads as missing and escalates after 4h (a false reminder, never a lost one) — completion supervision, lane 148I."),
  "147G-OL-01": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#movementSignalsForArbiter"], by: Z147 },
  "147G-OL-02": { s: "closed", e: ["lib/kernel/completion-tracking.ts#TRIAGE_OWNER_BY_CATEGORY"], by: Z147 },
  "147G-OL-03": { s: "closed", e: ["lib/video/video-staging.ts#openCompletion"], by: Z147 },
  "147G-OL-04": { s: "closed", e: ["lib/ai-isa/followup-arbiter.ts#trackManagerDecision", "lib/ai-isa/speed-to-lead.ts#trackManagerDecision"], by: Z147 },
  "147G-OL-05": { s: "closed", e: ["raw:lib/ai-reply-coach/reply-draft-core.ts#lib/communications/inbound-reply-executors.ts draftProactiveReply"], by: Z147 },
  // ── lane H (capability closure / support) ─────────────────────────────────────────────────────────────────────────
  "147H-SO-01": { s: "carried", k: "deferred", o: "owner", r: "Video repurposing has no processing backend (lib/kernel/video.ts refuses honestly); a processor (Shotstack / ffmpeg worker) is an owner provider decision — nothing fabricated." },
  "147H-SO-02": { s: "carried", k: "deferred", o: "owner", r: "E-sign / legal-forms providers marked implemented:false refuse and name the providers that work — an adapter per provider is an owner choice." },
  "147H-SO-03": { s: "carried", k: "missing-credentials", o: "owner", r: "58 PARTIAL screens, every one implemented-missing-owner-config — see the CS rows and the credential table above." },
  "147H-SO-04": { s: "carried", k: "inherent-limit", o: "integrator", r: "[BS_MEM]" },
  "147H-SO-05": { s: "carried", k: "owner-sql", o: "owner", r: "[OWNER_SQL]", lc: true },
  "147H-OL-01": { s: "closed", e: ["app/api/providers/inbound/route.ts#openInboundSupportTicket"], by: Z147 },
  "147H-OL-02": { s: "closed", e: ["lib/kernel/completion-tracking.ts#TRIAGE_OWNER_BY_CATEGORY"], by: Z147 },
  "147H-OL-04": { s: "closed", e: ["key:test:action-evidence-census", "lib/support/support-sla.ts#support.ticket.auto_close"], by: I147 },
  "147H-OL-05": { s: "closed", e: ["lib/portal/persona-config.ts#export function offersFamilySearch", "app/components/portal/PortalSettingsPage.tsx#offersFamilySearch(contact.contact_persona)", "app/portal/[contactId]/search/page.tsx#offersFamilySearch(persona)", "absent:app/portal/[contactId]/search/page.tsx#const FAMILY_SEARCH_PERSONAS"], by: K148 },
  // ── lane I / J (registry, canaries) ───────────────────────────────────────────────────────────────────────────────
  "147I-SO-01": { s: "closed", e: ["app/actions/movement-signals.ts#recordMovementOutcome", "chain:test:production-readiness"], by: Z147 },
  "147I-SO-02": { s: "closed", e: ["chain:test:action-evidence-census", "lib/support/support-sla.ts#claim.kind === \"refused\""], by: Z147 },
  "147I-SO-03": { s: "closed", e: ["scripts/ui-capability-surface-audit.ts#lib/market-reports/producer.ts", "chain:test:ui-capability-surface"], by: Z147 },
  "147I-SO-04": { s: "closed", e: ["chain:test:wave147-canaries"], by: I147 },
  "147I-SO-05": { s: "closed", e: ["lib/kernel/brokerage-transfer.ts#movement_signals", "chain:test:transfer-classification"], by: Z147, lc: true },
  "147I-SO-06": { s: "closed", e: ["scripts/canaries/wave145-signals.ts#RESEARCH_READER_DOORS"], by: Z147 },
  "147I-OL-01": { s: "closed", e: ["app/actions/movement-signals.ts#recordMovementOutcome"], by: Z147 },
  "147I-OL-02": { s: "closed", e: ["chain:test:action-evidence-census", "lib/support/support-sla.ts#claim.kind === \"refused\""], by: Z147 },
  "147I-OL-03": { s: "closed", e: ["scripts/ui-capability-surface-audit.ts#lib/market-reports/producer.ts"], by: Z147 },
  "147I-OL-04": { s: "closed", e: ["chain:test:wave147-canaries"], by: I147 },
  "147I-OL-05": { s: "closed", e: ["lib/kernel/brokerage-transfer.ts#buyer_criteria_changes", "lib/kernel/brokerage-transfer.ts#lead_magnet_deliverables"], by: Z147 },
  "147I-OL-06": { s: "closed", e: ["scripts/canaries/wave145-signals.ts#RESEARCH_READER_DOORS"], by: Z147 },
  "147I-OL-07": { s: "closed", e: ["chain:test:operations-docs", "chain:test:feature-certification", "chain:test:ui-capability-surface"], by: I147 },
  "147J-SO-01": { s: "closed", e: ["lib/kernel/manager-signals.ts#export async function answerConsentedIntake", "lib/ai-isa/followup-arbiter.ts#movementSignalsForArbiter", "lib/ai-isa/followup-arbiter.ts#claim.kind === \"refused\""], by: Z147 },
  "147J-SO-02": { s: "carried", k: "owner-sql", o: "owner", r: "[OWNER_SQL]", lc: true },
  "147J-SO-03": { s: "closed", e: ["chain:test:wave147-canaries"], by: I147 },
  "147J-OL-01": { s: "closed", e: ["scripts/action-evidence-census.ts#registerHooks"], by: Z147 },
  "147J-OL-03": handed("lane148Z", "docs/operations/TEST-MATRIX.md has no 'Wave 147 journey canaries' section / 147J row — a docs line for the integrator (no 148 lane owns TEST-MATRIX)."),
  // ── lane Z (convergence) ──────────────────────────────────────────────────────────────────────────────────────────
  "147Z-SO-01": { ...handed("lane148B", "Remaining C8 doors — ruling 4 (all seven onto captureContact with an injected client) is lane 148B.", true), e: ["lib/contact-pipeline/contact-capture.ts#export async function captureConsentedContact"] },
  "147Z-SO-02": { s: "closed", e: ["chain:test:proxy-graph-budget"], by: "wave 147 integrator — two pure moves, 1333 → 1296/1295/1285 ≤ 1300" },
  "147Z-SO-03": { s: "closed", e: ["chain:test:auto-conversion-carry"], by: "wave 147 integrator — movement_signals carry (subject_type flip)" },
  "147Z-SO-04": { s: "carried", k: "missing-credentials", o: "lane148H", r: "Attendance beyond the join click needs a meeting-provider participant webhook — ruling 20: Zoom join/leave webhooks behind routeCapability (lane 148H); credentials WAITING_EXTERNAL by name." },
  "147Z-SO-05": handed("lane148J", "The D→B DealMachine record-time refusal assertion — lane 148J."),
  "147Z-OD-01": { s: "carried", k: "handed-to-lane", o: "lane148B", r: `Embed-widget consent box — ${R22}: the embed widget gets the C15 consent component (lane 148B).`, lc: true },
  "147Z-OD-02": { s: "carried", k: "owner-decision", o: "owner", r: `Unknown-texter consent — ${R22}: texting in counts as consent, no unattended reply until identified (kept; the code holds it).` },
  "147Z-OD-03": { s: "carried", k: "licensing", o: "lane148J", r: `DealMachine — ${R22}: platform-paid evaluation (lane 148J); adapter only on written terms.` },
  "147Z-OD-04": { s: "closed", e: ["lib/intent/movement-source-registry.ts#platform_scrape_contested"], by: `${R22} — contested sources stay manual-only (kept, recorded)` },
  "147Z-OD-05": { s: "carried", k: "handed-to-lane", o: "lane148E", r: `Lifestyle data — ${R22}: Mapbox first (lane 148E); Walk Score only if its license adds value.` },
  // ── wave 146–143 (launch-critical rows verified by the 148K audit) ────────────────────────────────────────────────
  "146H-SO-01": { s: "closed", e: ["app/constants/auth.ts#PUBLIC_LISTING_DETAIL_PATH"], by: "wave 146 convergence (lane 146Z)" },
  "146H-OL-01": { s: "closed", e: ["app/constants/auth.ts#PUBLIC_LISTING_DETAIL_PATH"], by: "wave 146 convergence (lane 146Z)" },
  "145A-OL-03": { s: "closed", e: ["app/components/form-wizard/FormWizard.tsx#FORM_PACKET_PREVIEW_TTL_SECONDS as FORM_URL_TTL_SECONDS"], by: "wave 145/146 convergence" },
  "145C-OL-06": { s: "closed", e: ["app/actions/buyer-offer/submit-for-signature.ts#unauthorizedConcessionsOnOfferChain"], by: "wave 146 lane 146I (closes 145C Outside-lane 6)", lc: true },
  "145Z-NC-02": { s: "closed", e: ["app/actions/buyer-offer/submit-for-signature.ts#unauthorizedConcessionsOnOfferChain"], by: "wave 146 lane 146I", lc: true },
  "145B-SO-01": { s: "closed", e: ["lib/marketing/listing-public-address.ts#export function guardComingSoonCreativeText"], by: "wave 145 convergence (lane 145Z, ruling 1 on every public door)" },
  "146I-SO-02": { s: "carried", k: "owner-decision", o: "owner", r: "The cap_paid_to_date reconciler WRITES a financial figure — a consequential money change (human review); wave-146 report §19.4 lists it for the owner. Not built until decided." },
  "146R-RP-01": { s: "carried", k: "owner-sql", o: "owner", r: "[OWNER_SQL]", lc: true },
  "146R-RP-04": { s: "closed", e: ["chain:test:production-readiness"], by: "wave 146 integrated gate (sweep 820/820, tsc 0, GUARD_EXIT=0 at 4d527cc3)" },
  "147R-RP-01": { s: "carried", k: "inherent-limit", o: "inherent", r: "A status statement: engineering complete at d196e7c5/ebed6c44 with two Still-open items (seven doors → lane 148B; attendance webhook → lane 148H), both handed in this ledger." },
  "143A-OL-03": { s: "closed", e: ["lib/transactions/closing-compliance.ts#await governingContractTerms(svc"], by: "a later wave (closing compliance reads the governing contract)", lc: true },
  "143C-OL-04": handed("lane148Z", "An optional 'pay ahead of funds — reason' field on PayoutButton / CommissionPaymentStateCell is not present (grep: no 'ahead' in PayoutButton.tsx) — financial UI no wave-148 lane owns.", true),
  "143D-SO-01": { s: "carried", k: "missing-credentials", o: "owner", r: "No Versium credential provisioned; first live verification is the owner's after provisioning (Versium Ordering Document — wave-146/147 §19)." },
  "143D-SO-05": { s: "carried", k: "missing-code", o: "lane148Z", r: "A human-deleted staged keyword is re-staged weekly (no provenance / suppression column). Low risk (a nag, never a send); a suppression marker is the fix." },
  "143D-SO-07": { s: "carried", k: "deferred", o: "lane148A", r: "The weekly route fans out over ≤ 500 tenants in one function (270 s stop + deferred_tenants recorded); per-tenant fan-out is a scale step for the cron owner (lane 148A owns cron-dispatch)." },
  "143D-SO-09": { s: "carried", k: "licensing", o: "owner", r: "Versium Predictive Scores / ListGen / bulk / ABM features need the Ordering Document scope — owner licensing." },
  "143E-SO-03": handed("lane148F", "Planner entry points (adaptive-reengagement, next-best-touch, stale-contact-detector) are not routed through the follow-up arbiter — one arbiter (ruling 17's warm-engagement decision) is lane 148F's.", true),
  "143H-OL-02": handed("lane148I", "lib/transactions/cda-delivery-reaper.ts does not pass the brokerage timezone (explicitZone absent, grep 0) — closing/CDA timing, lane 148I (lib/transactions/**).", true),
  "143I-SO-01": { s: "carried", k: "owner-decision", o: "owner", r: "Pricing column / video overage — commercial ruling stands: no SaaS prices, no Stripe objects this wave. Owner decides." },
  "143I-OL-09": { s: "carried", k: "owner-decision", o: "owner", r: "plan_limits overage values are owner SQL / superadmin UI and a pricing decision (no live billing this wave)." },
  "143I-OL-11": handed("lane148J", "apify-client's flat cost: 0.50 per actor run is inconsistent with the CU price — provider cost booking, lane 148J."),
  "143J-SO-05": handed("lane148A", "No proof names lib/meta/verify-signature.ts / app/api/webhooks/whatsapp/route.ts (grep scripts/: 0) — a fixture proof for the WhatsApp / social DM webhook doors; webhook routes are lane 148A's.", true),
  "144D-OL-01": { s: "closed", e: ["lib/kernel/tenant-policy.ts#commission_payout_policy"], by: "wave 144 convergence", lc: true },
  "144D-SO-10": { s: "closed", e: ["lib/kernel/tenant-policy.ts#commission_payout_policy"], by: "wave 144 convergence", lc: true },
  "144D-OL-10": { s: "none-recorded", r: "[NONE]" },
  "144E-SO-02": { s: "closed", e: ["key:test:enrichment-suppression"], by: "lane 144X item E5 — the pinned-primary election keeps the slot and its DNC/TCPA verdict together", lc: true },
  "144E-SO-04": handed("lane148C", "Self-identified protected-class research fields: owner ruling 2 (2026-10-31) decided research access; ruling 1 (2026-11-01) widens the readers and builds marketing-safe personas — lane 148C.", true),
  "144F-SO-02": handed("lane148J", "Birthday card is configuration-only (a tenant Lob template); ruling 19 evaluates AMcards beside Lob on one direct-mail routing fabric — lane 148J."),
  "144J-SO-05": { s: "carried", k: "inherent-limit", o: "inherent", r: "[BS_SCOPE]" },
  "144X-NC-04": { s: "closed", e: ["key:test:enrichment-suppression"], by: "lane 144X (applied, not deferred)" },
  "145A-SO-02": { s: "carried", k: "owner-decision", o: "owner", r: "Owner authorization of step 0 (contact_suppression_list in TRANSFER_AUTHORIZED_FOLLOWING_CHILDREN) — a tenancy-transfer decision; the copy protects the people meanwhile.", lc: true },
  "146A-SO-06": { s: "carried", k: "owner-decision", o: "owner", r: "Owner items carried from wave 145 (step 0 move of opt-out originals; documents / client folders) — owner authorization, unchanged.", lc: true },
  "145A-OL-05": handed("lane148Z", "Signed-on-read for storage_path rows on the transaction-forms and required-documents pages is not present — the 10-year-link class (146Z: ~100 readers, 0 live rows); no wave-148 lane owns these pages.", true),
  "146B-OL-04": { s: "carried", k: "missing-credentials", o: "lane148J", r: "Telnyx / Bandwidth receive verification needs provider keys and a non-Twilio tenant resolver (146Z: not flipped) — provider fabric, lane 148J; keys WAITING_EXTERNAL by name." },
  "146B-OL-10": { s: "carried", k: "inherent-limit", o: "inherent", r: "Informational: the C6 / C2 / C4 call sites are named so a signature change finds them — no action recorded." },
  "146D-OL-06": handed("lane148Z", "The welcome composition does not read customer360For(… slices: preferences, consent) — conversion-welcome greps 0; no wave-148 lane owns lib/contact-promotion.", true),
  "146E-SO-04": { s: "carried", k: "missing-credentials", o: "owner", r: "StackAdapt webhook payload / signature scheme undocumented publicly — needs the vendor's partner docs + credentials (WAITING_EXTERNAL)." },
  "146H-SO-06": { s: "carried", k: "inherent-limit", o: "owner", r: "[BS_BROWSER]" },
  "146I-OL-02": { s: "carried", k: "inherent-limit", o: "inherent", r: "A label line inside 146I's Outside-lane list (a heading, not an item); the items under it are their own rows." },
  "146I-OL-09": handed("lane148A", "Every webhook door declares its receive truth (C7) with a fail-closed fixture proof — WhatsApp / social DM still lack one (see 143J-SO-05); webhook routes are lane 148A's.", true),
  // TOMBSTONE (wave 148 integrator, WIP 3): CS-M-m275 — m275 now carries the line-1 APPLIED stamp (live table vendor_tax_documents), so the
  // capability-surface audit no longer emits the row and the ledger id no longer exists; the disposition went with it.
  "147R-RP-04": { s: "carried", k: "owner-decision", o: "owner", r: `${R22} — embed consent box (148B), unknown texter kept, scraper terms kept, lifestyle data Mapbox first (148E), DealMachine platform-paid evaluation (148J).` },
  ...WAVE153K_DISPOSITIONS,
  ...WAVE153L_DISPOSITIONS,
  ...WAVE154K_DISPOSITIONS,
  ...WAVE154M_DISPOSITIONS,
  ...WAVE155K_DISPOSITIONS,
}
