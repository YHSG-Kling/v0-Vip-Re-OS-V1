/**
 * lib/listing-presentation/meeting-kit.ts — THE AGENT'S PRINTABLE PRE-LISTING MEETING KIT AND THE SELLER'S LEAVE-BEHIND
 * BOOKLET (wave 157, lane 157M.2; owner: "Do not rebuild the pre-listing appointment funnel. Trace and complete the existing
 * `listing.appointment_set` workflow." · "Verify the actual delivery and printable artifacts rather than accepting simulated
 * scheduling as completion.").
 *
 * WHAT IT COMPLETES. The listing.appointment_set chain (lib/workflow-orchestrator/chains/listing-appt-prep.ts) already buys ONE
 * CMA (step generate_cma → cma_reports + cma_comparables, lib/cma/ai-cma-report.ts) and builds ONE presentation per booking
 * (step generate_presentation → listing_presentations: CMA columns, net_sheet, marketing_plan, slide_deck, packet_document_id —
 * lib/workflow/intelligence/listing-presentation-builder.ts). Nothing turned those stored records into the papers the agent
 * walks in with. This module READS what the run stored — never re-buys a valuation, never re-writes the net sheet, never asks
 * a model for a number — and lays each piece out through lane 157D's two renderers (lib/documents/artifact-pdf.ts
 * renderPresentationPdf / renderBookPdf), storing each one ONCE through 157D's registry (lib/documents/artifact-producer.ts
 * produceArtifact → generated_documents, one row per version, states read from the bytes):
 *
 *   presentation_deck      the stored slide deck as slides — 157D's produceListingPresentationDeck, handed the VERIFIED comps
 *   cma_report             comps with sale dates and sources, the per-comp adjustments, the range rationale, source freshness
 *   net_sheet              the three options EXACTLY as the canonical calculator stored them, itemized, its commission label
 *   marketing_plan         a separate plan that claims only channels this tenant has connected and never a purchased ad
 *   listing_intake         seller questionnaire, recorded upgrades, facts to verify, the DRAFT form packet and a signing checklist
 *   leave_behind_booklet   a half-letter booklet for the seller: value proposition, original tips, verified local proof,
 *                          marketing roadmap, home-prep timeline, a tracked QR to the agent's public page — no private pricing
 *                          unless the agent explicitly includes the APPROVED presentation's pricing pages
 *   meeting_print_pack     optional: one merged file in print order, with a contents page; the separate files stay
 *
 * WHO. The tenant is the caller's session (the doors in app/actions/meeting-kit-actions.ts) — never a body. The principal is
 * the presentation's agent. Before ANY private read (the CMA, the comps, the net sheet) the actor is authorized FOR THAT
 * PRINCIPAL through ONE path, 157D's authorizeArtifactActor (kind `meeting_kit`): the agent; a seat the existing marketing
 * approval rule admits over the agent; or office staff holding lane 157B's grant for THAT agent naming `meeting_kit`
 * (resolveAgentMarketingGrant). The grant reference rides onto each file's record (record.delegation) and 157D re-checks the
 * draft against it at approval and at delivery. The kit is attributed to the principal. A delegate never approves; the kit's
 * only outbound act is the recorded in-person handover of the approved booklet.
 *
 * READINESS (business rule 3). meetingKitReadiness reads the STORED artifacts (generated_documents rows by kind + source) and
 * the facts they were laid out from (a content key over the exact render input) — "generation was requested" is never read.
 * The checkpoint is 08:00 on the business day before the meeting in the appointment's own zone (calendar_events.timezone_name,
 * stamped by lane 157M.1; UTC when absent, and said so). sweepMeetingKitReadiness — called by the daily prep cron — ASSEMBLES
 * the missing / out-of-date pieces as the registered manager listing_concierge (no person named), then notifies the assigned
 * agent once when anything is still missing at the checkpoint. Approval stays the agent's.
 *
 * F13. The kit never calls the CMA engine or a property provider. With no CMA on file (no provider key → no closed comp → the
 * engine refuses, lib/cma/ai-cma-report.ts §2), the CMA report prints the missing fields and the engine's own reason, the
 * licensed / verified property facts that ARE on file with their source, and never the words "verified valuation".
 *
 * F14. readSellerFacingSources is the ONE reader of the sender's current brand voice (loadSenderVoiceBrief) and the verified
 * local market facts (the tenant-pinned closed comps). The booklet prints from it; sellerSectionMarketNote is the same facts
 * as the one-line, price-free note a seller section email carries (lane 157M.3 owns that send — CROSS-LANE).
 *
 * Not "server-only": every collaborator is a seam (client, now, font, host, brand, voice, qr, scan, authorize) so
 * scripts/wave157-m2-guard.ts drives it in memory and reads the PDF bytes back. Never throws.
 */
import { createHash } from "node:crypto"
import {
  renderPresentationPdf, renderBookPdf, loadPrintFont, printableText, formatArtifactMoney, ArtifactRenderRefused, COMMISSION_NOT_ON_FILE,
  type ArtifactImage, type BookArtifactInput, type DeckComp, type DeckSlide, type PresentationArtifactInput, type RenderedArtifactPdf,
} from "@/lib/documents/artifact-pdf"
import {
  produceArtifact, readArtifactVersions, artifactStateOf, authorizeArtifactActor,
  type ArtifactAuthorizer, type ArtifactKind, type ArtifactRecord, type ArtifactState, type ProduceArtifactDeps,
} from "@/lib/documents/artifact-producer"
import { commissionOf, commissionBasisOf, netSheetCommissionLabel, marketingChannelTruth, platformName } from "@/lib/documents/presentation-deck"
import type { ClientPdfBrand } from "@/lib/documents/client-pdf"
// WAVE 159 (159D): lane 159C's ONE closing-cost producer and its words (already in this module's graph through client-pdf).
import { estimateClosingCosts, estimatePanelRows, estimateRangeText, estimateDisclaimer, type ClosingCostEstimate, type SellerCommissionTerm } from "@/lib/offers/net-sheet-calc"
import type { PlayableVideo } from "@/lib/video/playable-video"
import { detectFairHousingViolations } from "@/lib/compliance-rules/fair-housing-patterns"

type Db = { from: (t: string) => any; storage?: any }

// ─── Vocabulary ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The pieces, in PRINT ORDER (the merged pack follows it). */
export const MEETING_KIT_PIECES = ["presentation_deck", "cma_report", "net_sheet", "marketing_plan", "listing_intake", "leave_behind_booklet"] as const
export type MeetingKitPiece = (typeof MEETING_KIT_PIECES)[number]

/** generated_documents.document_type of each piece (157D's registry kinds — lib/documents/artifact-producer.ts ARTIFACT_KINDS). */
export const MEETING_KIT_KIND: Record<MeetingKitPiece, ArtifactKind> = {
  presentation_deck: "presentation_deck",
  cma_report: "seller_cma_report",
  net_sheet: "seller_net_sheet",
  marketing_plan: "listing_marketing_plan",
  listing_intake: "listing_intake_packet",
  leave_behind_booklet: "leave_behind_booklet",
}
export const MEETING_PRINT_PACK_KIND: ArtifactKind = "meeting_print_pack"

export const MEETING_KIT_LABEL: Record<MeetingKitPiece, string> = {
  presentation_deck: "Listing presentation (slides)",
  cma_report: "Comparative market analysis",
  net_sheet: "Seller net sheet — three options",
  marketing_plan: "Marketing plan",
  listing_intake: "Listing intake, facts to verify & signing checklist",
  leave_behind_booklet: "Leave-behind booklet for the seller",
}

/** What the commission line says when the sheet carries no basis on file — the wording lane 157R.1's calculator labels with. */
/** What the commission line says when the sheet carries no basis on file — ONE wording, defined beside the renderer
 *  (lib/documents/artifact-pdf.ts COMMISSION_NOT_ON_FILE) so the deck slide and this kit print the same words. */
export { COMMISSION_NOT_ON_FILE }

const SOURCE_TABLE = "listing_presentations"
const DECK_NO_RANGE = "No verified value range is on file — the deck's pricing slides would print $0, so the deck is not printed until a CMA exists."

// ─── Facts (every read tenant-pinned; a refused read is a refusal, never "nothing on file") ───────────────────────────────────

export interface MeetingKitComp {
  id: string; address: string; status: string | null; salePrice: number | null; listPrice: number | null; adjustedPrice: number | null
  saleDate: string | null; source: string | null; beds: number | null; baths: number | null; sqft: number | null; daysOnMarket: number | null
  adjustments: Array<{ type: string; amount: number; rationale: string | null }>
}

export interface MeetingKitFacts {
  brokerageId: string
  runId: string | null
  presentation: Record<string, any>
  principalUserId: string
  contactName: string | null
  appointment: { at: string | null; zone: string; zoneSource: "booking" | "fallback_utc"; status: string | null; calendarEventId: string | null }
  cma: {
    report: Record<string, any> | null
    comps: MeetingKitComp[]
    /** Why there is no report / why a referenced report was not used — printed, never hidden. */
    notes: string[]
    /** The CMA step's own refusal (workflow_run_steps.error_message), when the engine refused. */
    engineError: string | null
  }
  packet: { id: string | null; status: string | null; requiredForms: string[]; state: string | null; documentType: string | null } | null
  /** WAVE 158 (158H): derived from `intake.upgrades` — THE ONE upgrade list (readSellerIntakeFacts), never a second store. */
  upgrades: Array<{ description: string; status: string | null }>
  channels: { social: Array<{ platform: string; accountName: string | null }>; idxConnected: boolean; publicSlug: string | null }
  property: { beds: number | null; baths: number | null; sqft: number | null; yearBuilt: number | null; sourceNote: string | null; isEstimate: boolean | null; source: string | null; description?: string | null }
  /**
   * WAVE 158 (158H): what THIS seller told us, read ONLY through lane 158E's one read (lib/cma/seller-upgrades.ts
   * readSellerIntakeFacts) and its pure readers — the same facts the presell chapters narrate (T22).
   */
  intake?: KitIntake
}

/** WAVE 158 (158H): the seller intake as the kit holds it (158E's SellerIntakeFacts + its pure derivations, computed once). */
export interface KitIntake {
  answers: Record<string, { value: unknown; said_by: string; door: string; at: string; history?: unknown[] } | undefined> | null
  status: string | null
  upgradesBasis: "seller_upgrades" | "no_upgrades" | "not_answered"
  upgrades: Array<{ description: string; completedOn: string | null; source: string | null }>
  /** describeAnswerSource per answered key (the seller / the agent, which door, when). */
  sources: Record<string, string>
  prep: { basis: string; items: Array<{ title: string; why: string; basis: string }> }
  chapter: { strengths: string | null; worry: string | null; goal: string | null; timing: string | null; nextHome: string | null; upgrades: string[] | null; prefersPrint: boolean }
  questions: Array<{ key: string; ask: string; why: string }>
  unreadable: string[]
}

export type FactsResult = { ok: true; facts: MeetingKitFacts } | { ok: false; error: string }

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v))
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

/** The run + presentation the kit is for, and its principal — read BEFORE any private read so the actor is judged first. */
export async function resolveKitSubject(svc: Db, input: { brokerageId: string; runId?: string | null; presentationId?: string | null }): Promise<{ ok: true; run: Record<string, any> | null; presentation: Record<string, any>; principalUserId: string } | { ok: false; error: string }> {
  if (!input.brokerageId) return { ok: false, error: "No workspace — nothing is read." }
  let run: Record<string, any> | null = null
  let presentationId = input.presentationId ?? null
  if (input.runId) {
    const r = await svc.from("workflow_runs").select("id, brokerage_id, chain_key, contact_id, listing_id, agent_user_id, status, metadata, step_outputs").eq("id", input.runId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (r.error) return { ok: false, error: `The appointment prep could not be read (${r.error.message}).` }
    if (!r.data) return { ok: false, error: "That appointment prep is not in your workspace." }
    if (r.data.chain_key !== "listing-appt-prep") return { ok: false, error: "That run is not a listing-appointment prep." }
    run = r.data
    presentationId = str(run!.step_outputs?.generate_presentation?.presentationId) ?? presentationId
  }
  if (!presentationId) return { ok: false, error: "No listing presentation has been built for this appointment yet — the kit is laid out from it." }
  const p = await svc.from("listing_presentations").select("id, brokerage_id, agent_user_id, contact_id, appointment_id, appointment_at, property_address, state, presentation_type, cma_low_value, cma_mid_value, cma_high_value, cma_confidence, cma_narrative, net_sheet, marketing_plan, slide_deck, packet_document_id, built_at, created_at, updated_at, status").eq("id", presentationId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (p.error) return { ok: false, error: `The presentation could not be read (${p.error.message}).` }
  if (!p.data) return { ok: false, error: "That presentation is not in your workspace." }
  const principalUserId = str(p.data.agent_user_id) ?? str(run?.agent_user_id)
  if (!principalUserId) return { ok: false, error: "The presentation names no agent — the kit is always attributed to the agent it speaks for." }
  return { ok: true, run, presentation: p.data, principalUserId }
}

/** PURE-ish over the client: every fact the six pieces are laid out from. Call ONLY after the actor was authorized. */
export async function loadMeetingKitFacts(svc: Db, subject: { brokerageId: string; run: Record<string, any> | null; presentation: Record<string, any>; principalUserId: string }, opts: LoadFactsOptions = {}): Promise<FactsResult> {
  const { brokerageId, run, presentation: pres, principalUserId } = subject
  const notes: string[] = []
  // THE CMA — the run's own report (step generate_cma.cmaId), pinned to THIS tenant. A forged or foreign id is never printed.
  let report: Record<string, any> | null = null
  const runCmaId = str(run?.step_outputs?.generate_cma?.cmaId)
  const CMA_COLS = "id, brokerage_id, contact_id, property_address, recommended_price, price_range_low, price_range_high, comparable_count, market_conditions, created_at, expires_at, avm_baseline_value, avm_baseline_provider, avm_baseline_unavailable_reason, square_feet, bedrooms, bathrooms, year_built"
  if (runCmaId) {
    const r = await svc.from("cma_reports").select(CMA_COLS).eq("id", runCmaId).eq("brokerage_id", brokerageId).maybeSingle()
    if (r.error) return { ok: false, error: `The CMA could not be read (${r.error.message}).` }
    if (r.data) report = r.data
    else notes.push("The appointment's recorded CMA is not in this workspace — it is not printed.")
  }
  if (!report && pres.contact_id) {
    const r = await svc.from("cma_reports").select(CMA_COLS).eq("brokerage_id", brokerageId).eq("contact_id", pres.contact_id).order("created_at", { ascending: false }).limit(1)
    if (r.error) return { ok: false, error: `The CMA could not be read (${r.error.message}).` }
    report = ((r.data ?? []) as Array<Record<string, any>>)[0] ?? null
  }
  let engineError: string | null = null
  if (run?.id) {
    const s = await svc.from("workflow_run_steps").select("step_key, status, error_message").eq("run_id", run.id).eq("step_key", "generate_cma").limit(1)
    if (!s.error) {
      const st = ((s.data ?? []) as Array<Record<string, any>>)[0]
      if (st && st.status !== "done" && str(st.error_message)) engineError = String(st.error_message)
    }
  }
  let comps: MeetingKitComp[] = []
  if (report) {
    const c = await svc.from("cma_comparables").select("id, cma_id, address, status, sale_price, list_price, adjusted_price, sale_date, source_provider, bedrooms, bathrooms, square_feet, days_on_market, adjustments").eq("cma_id", report.id).limit(40)
    if (c.error) return { ok: false, error: `The comparables could not be read (${c.error.message}).` }
    comps = ((c.data ?? []) as Array<Record<string, any>>).filter((x) => x.cma_id === report!.id).map((x) => ({
      id: String(x.id), address: String(x.address ?? ""), status: str(x.status), salePrice: num(x.sale_price), listPrice: num(x.list_price), adjustedPrice: num(x.adjusted_price),
      saleDate: str(x.sale_date), source: str(x.source_provider), beds: num(x.bedrooms), baths: num(x.bathrooms), sqft: num(x.square_feet), daysOnMarket: num(x.days_on_market),
      adjustments: (Array.isArray(x.adjustments) ? x.adjustments : []).map((a: any) => ({ type: String(a?.type ?? a?.adjustment_type ?? "adjustment"), amount: Number(a?.amount ?? a?.adjustment_amount ?? 0), rationale: str(a?.rationale) })).filter((a: { amount: number }) => Number.isFinite(a.amount)),
    }))
  }
  // Seller name, appointment, packet, upgrades, channels — each pinned.
  let contactName: string | null = null
  if (pres.contact_id) {
    const c = await svc.from("contacts").select("first_name, last_name").eq("id", pres.contact_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (c.error) return { ok: false, error: `The seller's name could not be read (${c.error.message}).` }
    contactName = [c.data?.first_name, c.data?.last_name].filter(Boolean).join(" ") || null
  }
  let appointment: MeetingKitFacts["appointment"] = { at: str(pres.appointment_at) ?? str(run?.metadata?.appointment_date), zone: "UTC", zoneSource: "fallback_utc", status: null, calendarEventId: str(pres.appointment_id) }
  if (pres.appointment_id) {
    const a = await svc.from("calendar_events").select("id, start_at, timezone_name, status, metadata").eq("id", pres.appointment_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (a.error) return { ok: false, error: `The appointment could not be read (${a.error.message}).` }
    if (a.data) {
      const zone = validZone(a.data.timezone_name)
      // A cancel is recorded as status 'cancelled' or (lane 157M.1's cancel door) metadata.cancelled.
      const cancelled = String(a.data.status ?? "") === "cancelled" || !!(a.data.metadata as Record<string, unknown> | null)?.cancelled
      appointment = { at: str(a.data.start_at) ?? appointment.at, zone: zone ?? "UTC", zoneSource: zone ? "booking" : "fallback_utc", status: cancelled ? "cancelled" : str(a.data.status), calendarEventId: String(a.data.id) }
    }
  }
  let packet: MeetingKitFacts["packet"] = null
  if (pres.packet_document_id) {
    const d = await svc.from("documents").select("id, status, state_code, document_type, metadata").eq("id", pres.packet_document_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (d.error) return { ok: false, error: `The form packet could not be read (${d.error.message}).` }
    if (d.data) packet = { id: String(d.data.id), status: str(d.data.status), state: str(d.data.state_code), documentType: str(d.data.document_type), requiredForms: Array.isArray(d.data.metadata?.required_forms) ? d.data.metadata.required_forms.map(String) : [] }
  }
  // WAVE 158 (158H) — TOMBSTONE: a direct `property_upgrades` read lived here, so the printed intake said "None recorded yet"
  // while the deck listed a kitchen and a roof (two stores of one fact). SURVIVOR: lane 158E's ONE read,
  // lib/cma/seller-upgrades.ts readSellerIntakeFacts (property_upgrades + seller_intakes, de-duplicated, tenant-pinned).
  const listingId = str(run?.listing_id)
  const cover = Array.isArray(pres.slide_deck) ? (pres.slide_deck as Array<Record<string, any>>).find((s) => s?.layout === "title" && s?.content?.propertyFacts) : null
  const pf = cover?.content?.propertyFacts ?? {}
  const en = cover?.content?.enrichment ?? null
  // WAVE 159 (ZD2 — RA09): the property record's facts reach the prep list (the home's age changes what we suggest).
  const intake = await readKitIntake(svc, { brokerageId, listingId, contactId: str(pres.contact_id) }, opts, { yearBuilt: num(pf.yearBuilt) })
  const upgrades: MeetingKitFacts["upgrades"] = intake.upgrades.map((u) => ({ description: u.description, status: u.source }))
  const ag = await svc.from("agents").select("id, public_slug").eq("user_id", principalUserId).eq("brokerage_id", brokerageId).maybeSingle()
  if (ag.error) return { ok: false, error: `The agent's profile could not be read (${ag.error.message}).` }
  const agentId = str(ag.data?.id)
  const soc = await svc.from("social_media_accounts").select("platform, account_name, user_id, agent_id, is_active").eq("brokerage_id", brokerageId).eq("is_active", true).limit(50)
  if (soc.error) return { ok: false, error: `The connected accounts could not be read (${soc.error.message}).` }
  const social = ((soc.data ?? []) as Array<Record<string, any>>)
    .filter((s) => s.user_id === principalUserId || (agentId && s.agent_id === agentId) || (!s.user_id && !s.agent_id))
    .map((s) => ({ platform: String(s.platform ?? "").toLowerCase(), accountName: str(s.account_name) }))
    .filter((s) => s.platform)
  const bs = await svc.from("brokerage_settings").select("idx_api_key").eq("brokerage_id", brokerageId).maybeSingle()
  if (bs.error) return { ok: false, error: `The workspace's connections could not be read (${bs.error.message}).` }
  return {
    ok: true,
    facts: {
      brokerageId, runId: str(run?.id), presentation: pres, principalUserId, contactName, appointment,
      cma: { report, comps, notes, engineError }, packet, upgrades,
      channels: { social, idxConnected: !!str(bs.data?.idx_api_key), publicSlug: str(ag.data?.public_slug) },
      property: { beds: num(pf.beds), baths: num(pf.baths), sqft: num(pf.sqft), yearBuilt: num(pf.yearBuilt), sourceNote: str(en?.sourceNote), isEstimate: typeof en?.isEstimate === "boolean" ? en.isEstimate : null, source: str(en?.source), description: str(cover?.content?.description) },
      intake,
    },
  }
}

/** The seller intake reader seam (default: lane 158E's readSellerIntakeFacts). Tests pass a stub; the product passes nothing. */
export type KitIntakeReader = (svc: Db, p: { brokerageId: string; listingId: string | null; contactId: string | null }) => Promise<{ answers: Record<string, any> | null; intakeStatus: string | null; upgrades: Array<{ description: string; completedOn?: string | null; source?: string | null }>; upgradesBasis: "seller_upgrades" | "no_upgrades" | "not_answered"; unreadable: string[] }>
export interface LoadFactsOptions { intake?: KitIntakeReader; now?: Date }

/**
 * WAVE 158 (158H): the seller's intake through 158E's ONE read and its pure readers (describeAnswerSource,
 * sellerPrepRecommendations, sellerChapterFacts, SELLER_INTAKE_QUESTIONS). A store that cannot be read is NAMED in
 * `unreadable` and printed as "not readable" — never folded into "the seller said nothing".
 */
async function readKitIntake(svc: Db, p: { brokerageId: string; listingId: string | null; contactId: string | null }, opts: LoadFactsOptions, property: { yearBuilt: number | null } | null = null): Promise<KitIntake> {
  const empty: KitIntake = { answers: null, status: null, upgradesBasis: "not_answered", upgrades: [], sources: {}, prep: { basis: "not_answered", items: [] }, chapter: { strengths: null, worry: null, goal: null, timing: null, nextHome: null, upgrades: null, prefersPrint: false }, questions: [], unreadable: [] }
  // NAMED READERS, never the whole module: this path only READS. Binding the module as one object made the coverage ledger credit
  // the kit's print view with every write the module can make (the intake insert), so a read was reported as an unledgered write.
  let su: Pick<typeof import("@/lib/cma/seller-upgrades"), "readSellerIntakeFacts" | "SELLER_INTAKE_QUESTIONS" | "describeAnswerSource" | "sellerPrepRecommendations" | "sellerChapterFacts">
  try {
    const { readSellerIntakeFacts, SELLER_INTAKE_QUESTIONS, describeAnswerSource, sellerPrepRecommendations, sellerChapterFacts } = await import("@/lib/cma/seller-upgrades")
    su = { readSellerIntakeFacts, SELLER_INTAKE_QUESTIONS, describeAnswerSource, sellerPrepRecommendations, sellerChapterFacts }
  } catch (e) { return { ...empty, unreadable: [`seller intake reader unavailable: ${(e as Error)?.message ?? String(e)}`] } }
  let facts: Awaited<ReturnType<KitIntakeReader>>
  try {
    facts = opts.intake ? await opts.intake(svc, p) : ((await su.readSellerIntakeFacts({ brokerageId: p.brokerageId, listingId: p.listingId, contactId: p.contactId }, svc as never)) as never)
  } catch (e) { return { ...empty, questions: su.SELLER_INTAKE_QUESTIONS.map((q) => ({ key: q.key, ask: q.ask, why: q.why })), unreadable: [`seller intake: ${(e as Error)?.message ?? String(e)}`] } }
  const pure = { answers: (facts.answers ?? null) as never, upgrades: facts.upgrades.map((u) => ({ description: u.description, estimatedCost: null, completedOn: u.completedOn ?? null, source: u.source ?? null })) as never, upgradesBasis: facts.upgradesBasis }
  const sources: Record<string, string> = {}
  for (const [k, a] of Object.entries((facts.answers ?? {}) as Record<string, any>)) if (a && typeof a === "object" && a.at) sources[k] = su.describeAnswerSource(a)
  return {
    answers: (facts.answers ?? null) as KitIntake["answers"], status: facts.intakeStatus, upgradesBasis: facts.upgradesBasis,
    upgrades: facts.upgrades.map((u) => ({ description: u.description, completedOn: u.completedOn ?? null, source: u.source ?? null })),
    sources, prep: su.sellerPrepRecommendations(pure, { now: opts.now, property }), chapter: su.sellerChapterFacts(pure),
    questions: su.SELLER_INTAKE_QUESTIONS.map((q) => ({ key: q.key, ask: q.ask, why: q.why })), unreadable: facts.unreadable ?? [],
  }
}

// ─── Time: the checkpoint (business day before, in the appointment's zone) ──────────────────────────────────────────────────

function validZone(z: unknown): string | null {
  if (typeof z !== "string" || !z.trim()) return null
  try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return z } catch { return null }
}
function partsIn(d: Date, zone: string): { y: number; m: number; d: number; h: number; mi: number } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  const o: Record<string, number> = {}
  for (const p of f.formatToParts(d)) if (p.type !== "literal") o[p.type] = Number(p.value)
  return { y: o.year, m: o.month, d: o.day, h: o.hour === 24 ? 0 : o.hour, mi: o.minute }
}
function zonedToUtc(y: number, m: number, d: number, h: number, zone: string): Date {
  let guess = Date.UTC(y, m - 1, d, h)
  for (let i = 0; i < 3; i++) {
    const p = partsIn(new Date(guess), zone)
    const diff = Date.UTC(y, m - 1, d, h) - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi)
    if (diff === 0) break
    guess += diff
  }
  return new Date(guess)
}
export const MEETING_KIT_CHECKPOINT_HOUR = 8

/**
 * PURE: the readiness checkpoint — 08:00 on the BUSINESS DAY (Mon–Fri) before the appointment's local date, in its zone.
 * Public holidays are not modelled (published as a blind spot). @proofSeam
 */
export function meetingKitCheckpoint(appointmentAt: string | null, zone: string): { at: string; localDate: string } | null {
  if (!appointmentAt) return null
  const t = new Date(appointmentAt)
  if (Number.isNaN(t.getTime())) return null
  const z = validZone(zone) ?? "UTC"
  const lp = partsIn(t, z)
  let day = Date.UTC(lp.y, lp.m - 1, lp.d)
  do { day -= 86_400_000 } while ([0, 6].includes(new Date(day).getUTCDay()))
  const c = new Date(day)
  const at = zonedToUtc(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), MEETING_KIT_CHECKPOINT_HOUR, z)
  return { at: at.toISOString(), localDate: c.toISOString().slice(0, 10) }
}

export const dateLabel = (iso: string | null | undefined, zone = "UTC"): string | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: validZone(zone) ?? "UTC" })
}
/** "Sep 30, 2026" — fits the comps table's Sold column whole (a long month was cut to "September 30,…" when viewed). */
const shortDateLabel = (iso: string | null | undefined): string | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
}
const monthLabel = (iso: string | null | undefined): string | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" })
}

// ─── The net sheet's commission label · the channel truth ────────────────────────────────────────────────────────────────────
// MOVED (wave 157, lane 157D round 4) to lib/documents/presentation-deck.ts — the module the deck adapter AND this kit both import,
// so the deck's marketing / net-sheet slides and the kit's documents use ONE channel truth and ONE commission wording (no cycle:
// presentation-deck never imports this file). Re-exported here unchanged for this kit's callers and proofs.
export { netSheetCommissionLabel, marketingChannelTruth, platformName }
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())

// ─── F14: the ONE seller-facing source (brand voice + verified local market facts) ─────────────────────────────────────────

export interface SellerFacingSources {
  voice: { version: string | null; tagline: string | null; missionStatement: string | null; keyMessages: string[]; signature: string | null; areas: string[]; specializations: string[]; readErrors: string[] }
  market: { lines: string[]; closedCount: number; sources: string[]; asOf: string | null }
}

/** PURE: price-free market facts from the VERIFIED closed comps (count, sale-date window, days on market, provider). @proofSeam */
export function sellerSafeMarketFacts(comps: MeetingKitComp[], report: Record<string, any> | null): SellerFacingSources["market"] {
  const closed = comps.filter((c) => (c.status ?? "closed") === "closed" && c.saleDate && c.source)
  if (!report || closed.length === 0) return { lines: [], closedCount: 0, sources: [], asOf: null }
  const dates = closed.map((c) => c.saleDate!).sort()
  const doms = closed.map((c) => c.daysOnMarket).filter((d): d is number => d != null).sort((a, b) => a - b)
  const sources = [...new Set(closed.map((c) => providerName(c.source)))]
  const lines = [
    `${closed.length} comparable home${closed.length === 1 ? "" : "s"} near you closed between ${monthLabel(dates[0])} and ${monthLabel(dates[dates.length - 1])}.`,
    ...(doms.length ? [`The middle of those sales spent ${doms[Math.floor(doms.length / 2)]} days on the market.`] : []),
    `Source: ${sources.join(", ")}; analysis dated ${dateLabel(report.created_at) ?? "on file"}.`,
  ]
  return { lines, closedCount: closed.length, sources, asOf: str(report.created_at) }
}
const providerName = (s: string | null): string => (!s ? "unknown" : /rentcast/i.test(s) ? "RentCast public-record data" : /idx/i.test(s) ? "the brokerage's IDX/MLS feed" : /batchdata/i.test(s) ? "BatchData public-record data" : s)

/** PURE: the same facts as the ONE price-free line a seller "market" section email carries (lane 157M.3 sends it). @proofSeam */
export function sellerSectionMarketNote(src: SellerFacingSources): string | null {
  if (!src.market.lines.length) return null
  return [src.voice.tagline, ...src.market.lines].filter(Boolean).join(" ")
}

export interface VoiceReader { (svc: Db, scope: { brokerageId: string; agentUserId: string }): Promise<Record<string, any>> }
const defaultVoice: VoiceReader = async (svc, scope) => {
  const { loadSenderVoiceBrief } = await import("@/lib/kernel/brand-voice")
  return (await loadSenderVoiceBrief(svc as never, { brokerageId: scope.brokerageId, agentUserId: scope.agentUserId, agentId: null }, { cache: false })) as unknown as Record<string, any>
}

/** THE ONE READER both audiences' copy is laid out from (F14). */
export async function readSellerFacingSources(svc: Db, facts: MeetingKitFacts, deps: { voice?: VoiceReader } = {}): Promise<SellerFacingSources> {
  let v: Record<string, any> = {}
  try { v = await (deps.voice ?? defaultVoice)(svc, { brokerageId: facts.brokerageId, agentUserId: facts.principalUserId }) } catch (e) { v = { readErrors: [`voice read failed: ${(e as Error)?.message ?? String(e)}`] } }
  return {
    voice: {
      version: str(v.version), tagline: str(v.tagline), missionStatement: str(v.missionStatement), keyMessages: (Array.isArray(v.keyMessages) ? v.keyMessages : []).map(String).filter(Boolean).slice(0, 5),
      signature: str(v.signature?.text), areas: (Array.isArray(v.localExpertise?.areas) ? v.localExpertise.areas : []).map(String).slice(0, 6),
      specializations: (Array.isArray(v.positioning?.specializations) ? v.positioning.specializations : []).map(String).slice(0, 6), readErrors: (Array.isArray(v.readErrors) ? v.readErrors : []).map(String),
    },
    market: sellerSafeMarketFacts(facts.cma.comps, facts.cma.report),
  }
}

// ═══ WAVE 158 (lane 158H) — ONE FACT SNAPSHOT · A CONSISTENCY CHECK BEFORE RENDER · THE PERSONALISATION GATE ════════════════
// Owner (2026-12-03): "the meetingkit content can't be basic just to have something to print or desplay, it needs to have
// something of value and unique to that contacts situation as every contact is not the same. sounds like the arbiter should
// manage this." The decision is made by a DETERMINISTIC RULE run under the kit's registered manager (listing_concierge) — the
// same manager that prepares the kit at the checkpoint — never by a page count and never by a model. Standard: the reference
// digest §5 (sourced specific fact · actionable recommendation tied to a fact · one personalised next step) and its
// generic-filler patterns, carried below AS DATA.

/** Where a printed fact came from. A fact with no named source is not a fact the kit may print. */
export const KIT_FACT_SOURCES = ["seller_intake", "public_record", "cma_engine", "connected_channel_registry", "appointment", "net_sheet"] as const
export type KitFactSource = (typeof KIT_FACT_SOURCES)[number]
export interface KitFact { id: string; source: KitFactSource; value: string; sourceLabel: string; recordedAt: string | null }
/** ssf = sourced specific fact · atr = recommendation tied to a fact · pns = THE next step · request = asks for missing evidence ·
 *  structural / disclosure = declared non-content lines · general = anything else (fails the swap test by definition). */
export type KitLineKind = "ssf" | "atr" | "pns" | "request" | "structural" | "disclosure" | "general"
export interface KitLine { text: string; kind: KitLineKind; factIds: string[] }

/** The decision owner recorded on every kit document's personalisation verdict (lib/kernel/manager-registry.ts key). */
export const KIT_PERSONALISATION_ARBITER = "listing_concierge" as const
export const KIT_THRESHOLD = Object.freeze({ facts: 3, recommendations: 2, nextSteps: 1 })

/**
 * THE FILLER DETECTOR, AS DATA — the reference digest §5.4 shapes (ids kept), matched on normalised text. `always` fails the
 * line unconditionally; otherwise the line fails unless it is bound to a sourced fact of THIS kit whose value it prints.
 * 100-series ids are shapes observed in our own Wave 157 booklet that the digest's list did not name.
 */
export const KIT_FILLER_PATTERNS: ReadonlyArray<{ id: number; re: RegExp; always: boolean }> = Object.freeze([
  { id: 1, re: /selling a home is (one of )?the (biggest|most important)/, always: false },
  { id: 2, re: /every (home|seller) is (unique|different)/, always: false },
  { id: 3, re: /help(ing|s)? every seller|for every seller/, always: true },
  { id: 4, re: /our proven (system|process|strategy|approach)/, always: true },
  { id: 5, re: /(sold|sell|sells) (fast|quickly) and for top dollar/, always: true },
  { id: 6, re: /maximum (exposure|price|value)/, always: true },
  { id: 7, re: /(go|goes|will go) above and beyond/, always: true },
  { id: 8, re: /(calm|stress free|hassle free|seamless|smooth) (plans?|process|experience|transaction)/, always: false },
  { id: 9, re: /(clear|simple) (steps|numbers|plan)\b/, always: false },
  { id: 10, re: /your home will (shine|stand out|attract buyers)/, always: false },
  { id: 11, re: /(beautiful|stunning|gorgeous|charming|dream) (home|finishes|kitchen|property)/, always: false },
  { id: 12, re: /in (today s|this) (competitive )?market/, always: false },
  { id: 13, re: /(homes|buyers) (are|is) in high demand/, always: false },
  { id: 14, re: /prices (are|have been) (rising|falling|strong)/, always: false },
  { id: 15, re: /buyers are (savvy|looking for|ready)/, always: false },
  { id: 16, re: /we (have|may (already )?have) (a )?buyers? (waiting|for your home)/, always: true },
  { id: 17, re: /\b(declutter|deep clean|depersonali[sz]e|let in (the )?light|clean windows|touch up paint|clear counters|open blinds)\b/, always: false },
  { id: 18, re: /curb appeal (is|matters)/, always: false },
  { id: 19, re: /first impressions (count|matter)/, always: true },
  { id: 20, re: /price(d)? (it )?right (from the start|the first time)/, always: true },
  { id: 21, re: /price is the (#1|number one|most important) factor/, always: true },
  { id: 22, re: /overpric(ed|ing)( homes)? (sit|stale|costs?)/, always: true },
  { id: 23, re: /(professional|high quality|stunning) photography/, always: false },
  { id: 24, re: /(listing will|we will) (be )?(syndicat|market)ed to (hundreds|thousands|millions|all major)/, always: true },
  { id: 25, re: /(reach|exposure to) (thousands|millions|\d+ ?\+? countries)/, always: true },
  { id: 26, re: /(social media|online) marketing (campaign|strategy)/, always: false },
  { id: 27, re: /(contact|call|reach) (us|me) (anytime|any time|with any questions)|is a call or an email away/, always: true },
  { id: 28, re: /(we|i) (look forward|can t wait) to (working|meeting) with you/, always: true },
  { id: 29, re: /thank you for (the opportunity|considering|meeting)/, always: false },
  { id: 30, re: /this (booklet|guide|report) is yours to keep/, always: true },
  { id: 31, re: /every step (is|will be) explained/, always: true },
  { id: 32, re: /no surprises (at|on) (the )?closing (table|day)/, always: true },
  { id: 33, re: /(local|market) (expert|expertise|knowledge)/, always: false },
  { id: 34, re: /(trusted|top|award winning|#1|leading) (agent|team|brokerage)/, always: true },
  { id: 35, re: /(years|decades) of experience/, always: false },
  { id: 36, re: /your (agent|team) will walk you through/, always: false },
  { id: 38, re: /(we|our team) (handle|take care of) (everything|all the details)/, always: true },
  { id: 39, re: /(it s|it is) (a|the) (great|perfect|ideal) time to sell/, always: true },
  { id: 40, re: /(great|safe|family friendly|quiet|up and coming|exclusive) (neighbou?rhood|community|area)/, always: true },
  { id: 41, re: /(good|great|top rated|excellent) schools?/, always: true },
  { id: 42, re: /(perfect|ideal) for (families|retirees|young professionals|couples|singles|empty nesters)/, always: true },
  { id: 43, re: /(walk(ing)? distance|close) to (church|synagogue|mosque|temple)/, always: true },
  { id: 44, re: /lorem ipsum|sample narrative|placeholder|\btbd\b|\btodo\b|\[name\]|\{[a-z_ ]+\}|sample data/, always: true },
  { id: 101, re: /walk the home the way a buyer will|gather the paperwork early|fix what a buyer can see/, always: false },
  { id: 102, re: /calm plans|one plan, clear steps|a project with a deadline/, always: true },
  { id: 103, re: /\(cached\)|\bas recorded\b|status: |needs agent input/, always: true },
])

/** Words never printed as a seller-stated fact unless the seller marked them shareable (the intake has no such mark today). */
const SENSITIVE_FACT_RE = /divorc|separat|widow|death|died|passed away|funeral|illness|cancer|hospital|disab|pregnan|bankrupt|foreclos|behind on|religio|church|mosque|synagogue|retire|grandchild|kids|children|family status|immigra|race|ethnic/i

/** PURE: the normal form the detector and the duplicate checks compare (lower-case, quotes and punctuation folded). */
function normaliseKitText(s: string): string {
  return String(s ?? "").toLowerCase().replace(/[‘’“”'"]/g, " ").replace(/[^a-z0-9#$%+{}\[\]_:,() .-]/g, " ").replace(/[.,;!?()]/g, " ").replace(/\s+/g, " ").trim()
}

/** PURE: the filler shapes a line matches (ids), split into unconditional and conditional. @proofSeam */
/** @proofSeam scripts/wave158-h-guard.ts calls kitFillerMatches directly on fixture inputs; production caller in this file: sellerWordsWithheld, evaluatePersonalisation, bookletInput. */
export function kitFillerMatches(text: string): { always: number[]; conditional: number[] } {
  const n = normaliseKitText(text)
  const raw = String(text ?? "")
  const always: number[] = [], conditional: number[] = []
  for (const p of KIT_FILLER_PATTERNS) {
    const hit = p.re.test(n) || (p.id === 44 && /\{[A-Z_ ]+\}/.test(raw)) || (p.id === 103 && p.re.test(raw.toLowerCase()))
    if (hit) (p.always ? always : conditional).push(p.id)
  }
  return { always, conditional }
}

/** PURE — THE ONE screen over a seller's own words before any of our copy repeats them: the fair-housing patterns the narration
 *  uses, the sensitive-subject words, and the steering filler shapes (40–43). A hit is withheld — nothing is invented instead. */
export function sellerWordsWithheld(value: string): boolean {
  return detectFairHousingViolations(value).length > 0 || SENSITIVE_FACT_RE.test(value) || kitFillerMatches(value).always.some((id) => id >= 40 && id <= 43)
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
/** PURE: the digest a sentence is remembered by for the cross-kit duplicate detector (shape 45).
 * @proofSeam scripts/wave158-h-guard.ts calls kitSentenceDigest directly on fixture inputs; production caller in this file: evaluatePersonalisation. */
export function kitSentenceDigest(text: string): string { return sha(normaliseKitText(text)) }

export interface PersonalisationVerdict {
  met: boolean
  /** distinct sourced facts cited by lines that passed */
  facts: number
  recommendations: number
  nextSteps: number
  kept: KitLine[]
  refused: Array<{ text: string; reason: string }>
  /** In plain words — what is missing to reach the threshold (empty when met). */
  missing: string[]
  scanned: number
  exempt: number
  digests: string[]
  arbiter: typeof KIT_PERSONALISATION_ARBITER
  rule: string
}

/**
 * THE GATE (PURE). Every content line is judged: a line bound to no fact of THIS kit fails the swap test (it would be just as
 * true for another seller) and is not printed; a bound line must PRINT the stored value of each fact it cites, and each fact must
 * carry a named source; an unconditional filler shape fails any line; a conditional one fails an unbound line; a sentence repeated
 * in the document (46) or already printed in ANOTHER seller's kit in this workspace (45) fails; a dollar figure inside a
 * recommendation fails (no value-add claim). Threshold: ≥3 distinct sourced facts, ≥2 recommendations with distinct bases, exactly
 * one next step. `otherSeller` (optional) is another kit's facts: a cited value that is identical there does not count as specific.
 * @proofSeam scripts/wave158-h-guard.ts calls evaluatePersonalisation directly on fixture inputs; production caller in this file: bookletInput.
 */
export function evaluatePersonalisation(lines: KitLine[], facts: KitFact[], opts: { priorDigests?: ReadonlySet<string>; otherSeller?: KitFact[] } = {}): PersonalisationVerdict {
  const byId = new Map(facts.map((x) => [x.id, x]))
  const other = new Map((opts.otherSeller ?? []).map((x) => [x.id, x.value]))
  const kept: KitLine[] = [], refused: PersonalisationVerdict["refused"] = [], digests: string[] = []
  const seen = new Set<string>()
  const cited = new Set<string>()
  const bases = new Set<string>()
  let recommendations = 0, nextSteps = 0, scanned = 0, exempt = 0
  for (const line of lines) {
    const text = String(line.text ?? "").trim()
    if (!text) continue
    if (line.kind === "structural" || line.kind === "disclosure") { exempt++; kept.push(line); continue }
    scanned++
    const fill = kitFillerMatches(text)
    if (fill.always.length) { refused.push({ text, reason: `generic filler (shape ${fill.always.join(", ")})` }); continue }
    const d = kitSentenceDigest(text)
    if (seen.has(d)) { refused.push({ text, reason: "repeated in this document (shape 46)" }); continue }
    if (opts.priorDigests?.has(d)) { refused.push({ text, reason: "printed in another seller's kit in this workspace (shape 45)" }); continue }
    if (line.kind === "request") { if (fill.conditional.length) { refused.push({ text, reason: `generic filler (shape ${fill.conditional.join(", ")})` }); continue } seen.add(d); digests.push(d); kept.push(line); continue }
    const bound = line.factIds.map((id) => byId.get(id)).filter((x): x is KitFact => !!x)
    const specific = bound.filter((x) => x.sourceLabel.trim() && x.value.trim().length >= 2 && text.includes(x.value) && other.get(x.id) !== x.value)
    if (line.kind === "general" || !specific.length) { refused.push({ text, reason: line.kind === "general" ? "swap test: names nothing about this home or seller" : "swap test: cites no sourced fact of this kit by its printed value" }); continue }
    if (bound.length !== line.factIds.length) { refused.push({ text, reason: "cites a fact this kit does not hold" }); continue }
    if (line.kind === "atr" && /\$\s?\d/.test(text)) { refused.push({ text, reason: "a dollar figure in a recommendation (no value-add claim)" }); continue }
    if (line.kind === "pns") {
      if (!/\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}\b/.test(text)) { refused.push({ text, reason: "a next step with no date from this seller's timeline" }); continue }
      if (nextSteps >= 1) { refused.push({ text, reason: "a second next step (exactly one per document)" }); continue }
      nextSteps++
    }
    if (line.kind === "atr") { const key = [...line.factIds].sort().join("+"); if (!bases.has(key)) { bases.add(key); recommendations++ } }
    for (const x of specific) cited.add(x.id)
    seen.add(d); digests.push(d); kept.push(line)
  }
  const missing: string[] = []
  if (cited.size < KIT_THRESHOLD.facts) missing.push(`at least ${KIT_THRESHOLD.facts} facts about this home or seller with a named source (have ${cited.size})`)
  if (recommendations < KIT_THRESHOLD.recommendations) missing.push(`at least ${KIT_THRESHOLD.recommendations} recommendations each tied to one of those facts (have ${recommendations})`)
  if (nextSteps !== KIT_THRESHOLD.nextSteps) missing.push(`one personalised next step with a date (have ${nextSteps})`)
  return { met: missing.length === 0, facts: cited.size, recommendations, nextSteps, kept, refused, missing, scanned, exempt, digests, arbiter: KIT_PERSONALISATION_ARBITER, rule: "158H personalisation threshold v1 (digest §5)" }
}

const TIMING_WORDS: Record<string, string> = { immediate: "right away", "1-3_months": "in the next 1–3 months", "3-6_months": "in 3–6 months", "6-12_months": "in 6–12 months", "12+_months": "in more than a year", researching: "when the time is right — you are still researching" }
const NEXT_HOME_WORDS: Record<string, string> = { yes: "your next home is already lined up", not_yet: "your next home is not lined up yet", not_moving_into_another_home: "you are not moving into another home you own", prefer_not_to_say: "" }
/** "the seller, when booking online, 2026-12-03" → the same with a written date (no machine date reaches a homeowner). */
export const writtenSource = (s: string) => s.replace(/(\d{4})-(\d{2})-(\d{2})/g, (_m, y, mo, d) => dateLabel(`${y}-${mo}-${d}T12:00:00Z`) ?? `${y}`)
const friendlyWhen = (s: string | null): string | null => (!s ? null : /^\d{4}-\d{2}(-\d{2})?/.test(s) ? monthLabel(`${s.slice(0, 7)}-15T12:00:00Z`) : s)

/**
 * PURE — THE ONE FACT SNAPSHOT every seller document of a kit is laid out from. Each fact carries its value AS PRINTED, its
 * source and its date. Seller free text that names a sensitive subject is withheld (never inferred, never printed).
 * @proofSeam scripts/wave158-h-guard.ts calls kitFactsOf directly on fixture inputs; production caller in this file: kitContext.
 */
export function kitFactsOf(f: MeetingKitFacts, agentName: string): { facts: KitFact[]; withheld: string[] } {
  const facts: KitFact[] = []
  const withheld: string[] = []
  const it = f.intake
  const a = it?.answers ?? {}
  const src = (k: string) => (it?.sources[k] ? writtenSource(it.sources[k]) : null)
  const at = (k: string) => (a[k]?.at ? String(a[k]!.at) : null)
  const say = (key: string, value: string | null) => {
    if (!value) return
    // THE ONE fair-housing screen the presell narration calls (lib/compliance-rules/fair-housing-patterns.ts): a seller's words
    // that trip it are stored as said and NEVER repeated in our copy — left out, nothing invented in their place.
    if (sellerWordsWithheld(value)) { withheld.push(key); return }
    facts.push({ id: `intake:${key}`, source: "seller_intake", value, sourceLabel: `told ${src(key) ? `by ${src(key)}` : "at booking"}`, recordedAt: at(key) })
  }
  const ch = it?.chapter
  say("sale_goals", ch?.goal ?? null)
  say("preferred_timing", ch?.timing ? TIMING_WORDS[ch.timing] ?? ch.timing : null)
  say("next_home_secured", ch?.nextHome ? NEXT_HOME_WORDS[ch.nextHome] ?? null : null)
  say("home_strengths", ch?.strengths ?? null)
  say("biggest_worry", ch?.worry ?? null)
  say("access_hoa", typeof a.access_hoa?.value === "string" ? String(a.access_hoa.value) : null)
  say("repairs_needed", typeof a.repairs_needed?.value === "string" ? String(a.repairs_needed.value) : null)
  for (const k of ["roof_year", "hvac_year"] as const) { const v = a[k]?.value; if (typeof v === "number") facts.push({ id: `intake:${k}`, source: "seller_intake", value: String(v), sourceLabel: `told by ${src(k) ?? "the seller"}`, recordedAt: at(k) }) }
  ;(it?.upgrades ?? []).slice(0, 8).forEach((u, i) => facts.push({ id: `upgrade:${i}`, source: "seller_intake", value: u.description, sourceLabel: `${u.source ? writtenSource(u.source) : "seller-stated"}; not independently verified, no dollar value assigned`, recordedAt: u.completedOn }))
  if (it?.upgradesBasis === "no_upgrades") facts.push({ id: "upgrade:none", source: "seller_intake", value: "no updates since buying the home", sourceLabel: `told by ${src("upgrades") ?? "the seller"}`, recordedAt: at("upgrades") })
  const p = f.property
  const rec = [p.beds != null ? `${p.beds} bedrooms` : null, p.baths != null ? `${p.baths} baths` : null, p.sqft != null ? `${Math.round(p.sqft).toLocaleString("en-US")} sq ft` : null, p.yearBuilt != null ? `built ${p.yearBuilt}` : null].filter(Boolean).join(", ")
  if (rec && p.sourceNote) facts.push({ id: "record:summary", source: "public_record", value: rec, sourceLabel: `${p.sourceNote.replace(/\s*\(cached\)/i, "")}${p.isEstimate ? " — an estimate, to verify" : ""}`, recordedAt: null })
  const closed = f.cma.comps.filter((c) => (c.status ?? "closed") === "closed" && c.saleDate && c.source)
  if (f.cma.report && closed.length) {
    const dates = closed.map((c) => c.saleDate!).sort()
    facts.push({ id: "cma:closed", source: "cma_engine", value: `${closed.length} comparable home${closed.length === 1 ? "" : "s"}`, sourceLabel: `recorded sales between ${monthLabel(dates[0])} and ${monthLabel(dates[dates.length - 1])}, analysis dated ${dateLabel(f.cma.report.created_at) ?? "on file"}`, recordedAt: str(f.cma.report.created_at) })
    const doms = closed.map((c) => c.daysOnMarket).filter((d): d is number => d != null).sort((x, y) => x - y)
    if (doms.length) facts.push({ id: "cma:dom", source: "cma_engine", value: `${doms[Math.floor(doms.length / 2)]} days`, sourceLabel: `the middle of ${doms.length} recorded sales, analysis dated ${dateLabel(f.cma.report.created_at) ?? "on file"}`, recordedAt: str(f.cma.report.created_at) })
    const actives = f.cma.comps.filter((c) => (c.status ?? "closed") === "active")
    // WAVE 158 (158H-3): a zero is stated as what it is (ACTIVE_NONE), not as a count of a comparison set.
    facts.push({ id: "cma:active", source: "cma_engine", value: actives.length ? `${actives.length} comparable home${actives.length === 1 ? "" : "s"} for sale` : ACTIVE_NONE, sourceLabel: `listings on file in the analysis dated ${dateLabel(f.cma.report.created_at) ?? "on file"}`, recordedAt: str(f.cma.report.created_at) })
  }
  for (const s of f.channels.social) facts.push({ id: `channel:${s.platform}`, source: "connected_channel_registry", value: platformName(s.platform), sourceLabel: `connected to ${agentName}'s workspace`, recordedAt: null })
  const appt = dateLabel(f.appointment.at, f.appointment.zone)
  if (appt && f.appointment.status !== "cancelled") facts.push({ id: "appointment", source: "appointment", value: appt.replace(/, \d{4}$/, ""), sourceLabel: "your booked meeting", recordedAt: f.appointment.at })
  const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
  const req = rows.length && Array.isArray(rows[0].requiredInputs) ? (rows[0].requiredInputs as string[]).filter(Boolean) : []
  if (req.length) facts.push({ id: "net:missing", source: "net_sheet", value: req.slice(0, 3).join(", "), sourceLabel: "inputs your estimate does not have yet", recordedAt: null })
  return { facts, withheld }
}

const factById = (facts: KitFact[], id: string) => facts.find((x) => x.id === id) ?? null
/** The snapshot's value for "no active listing on file" — printed as a plain sentence, never as "0 comparable homes for sale". */
const ACTIVE_NONE = "No competing listing is on file"
const q = (s: string) => `“${s}”`

/** PURE — "What you told us": each answer the seller gave, with who/which door/when (digest idea 2, page 2 of every seller document). */
export function whatYouToldUsLines(facts: KitFact[], agentName: string, apptLabel: string | null): KitLine[] {
  const out: KitLine[] = []
  const g = (id: string) => factById(facts, id)
  const line = (id: string, render: (v: string) => string) => { const x = g(id); if (x) out.push({ text: `${render(x.value)} (${x.sourceLabel})`, kind: "ssf", factIds: [id] }) }
  line("intake:sale_goals", (v) => `What would make this sale a success for you: ${q(v)}.`)
  line("intake:preferred_timing", (v) => `You would ideally like to move ${v}.`)
  line("intake:next_home_secured", (v) => `You told us ${v}.`)
  line("intake:home_strengths", (v) => `What you love most about the home: ${q(v)}.`)
  line("intake:biggest_worry", (v) => `Your biggest worry about selling: ${q(v)}.`)
  line("intake:access_hoa", (v) => `Getting in, pets or the HOA: ${q(v)}.`)
  if (!out.length) out.push({ text: `We have not heard your goals yet — ${agentName} will start ${apptLabel ? `the meeting on ${apptLabel}` : "the meeting"} by asking what matters most to you.`, kind: "request", factIds: [] })
  return out
}

/** PURE — "Your home's story": the record, every update with its year and proof status, the systems' ages. */
export function homeStoryLines(facts: KitFact[]): KitLine[] {
  const out: KitLine[] = []
  const r = factById(facts, "record:summary")
  if (r) out.push({ text: `The property record lists ${r.value} (${r.sourceLabel}).`, kind: "ssf", factIds: [r.id] })
  for (const u of facts.filter((x) => x.id.startsWith("upgrade:") && x.id !== "upgrade:none")) out.push({ text: `${u.value}${u.recordedAt ? `, ${friendlyWhen(u.recordedAt)}` : ""} (${u.sourceLabel}).`, kind: "ssf", factIds: [u.id] })
  const none = factById(facts, "upgrade:none")
  if (none) out.push({ text: `You told us there have been ${none.value} (${none.sourceLabel}).`, kind: "ssf", factIds: [none.id] })
  // WAVE 158 (158H-3): ONE LINE PER PIECE OF WORK. The roof-year answer and a recorded roof update of the SAME year are one job
  // ("New roof, June 2021" and "Roof put on about 2021" printed twice): the more specific update line (month, proof status, who
  // said it, which door) is kept and the year answer is folded into it. Same system AND same year only — a roof update in 2021
  // and a roof-year answer of 2004 are two different roofs and stay two lines; a bare keyword never merges.
  const updates = facts.filter((x) => x.id.startsWith("upgrade:") && x.id !== "upgrade:none")
  for (const [id, label, system] of [["intake:roof_year", "Roof put on about", /\broof/i], ["intake:hvac_year", "Heating and air installed about", /\b(hvac|heating|air[- ]condition\w*|a\/c|furnace|heat pump)\b/i]] as const) {
    const x = factById(facts, id)
    if (!x) continue
    const sameJob = updates.find((u) => system.test(u.value) && String(u.recordedAt ?? "").slice(0, 4) === x.value.trim())
    if (sameJob) { const line = out.find((l) => l.factIds.includes(sameJob.id)); if (line) { line.factIds.push(id); continue } }
    out.push({ text: `${label} ${x.value} (${x.sourceLabel}).`, kind: "ssf", factIds: [id] })
  }
  return out
}

/** PURE — the seller's prep plan: 158E's sellerPrepRecommendations (rules choose; each item cites the answer it rests on) plus the
 *  recommendations the kit's own facts support. A plan item with no fact behind it is an evidence request, never a tip. */
export function prepPlanLines(f: MeetingKitFacts, facts: KitFact[], agentName: string): KitLine[] {
  const out: KitLine[] = []
  const has = (id: string) => !!factById(facts, id)
  const upgradeIds = facts.filter((x) => x.id.startsWith("upgrade:") && x.id !== "upgrade:none").map((x) => x.id)
  for (const item of f.intake?.prep.items ?? []) {
    const b = item.basis
    const m = /^your update: (.+)$/.exec(b)
    const ids = m ? facts.filter((x) => x.id.startsWith("upgrade:") && x.value.toLowerCase() === m[1].toLowerCase()).map((x) => x.id)
      : b === "your roof year" ? (has("intake:roof_year") ? ["intake:roof_year"] : [])
      : b === "your heating/air year" ? (has("intake:hvac_year") ? ["intake:hvac_year"] : [])
      : b === "your repairs answer" ? (has("intake:repairs_needed") ? ["intake:repairs_needed"] : [])
      : b === "you told us there were no updates" ? (has("upgrade:none") ? ["upgrade:none"] : [])
      : b === "your list of updates" ? upgradeIds.slice(0, 1)
      : b === "your biggest worry" ? (has("intake:biggest_worry") ? ["intake:biggest_worry"] : [])
      : b.startsWith("the property record:") ? (has("record:summary") ? ["record:summary"] : []) : []
    if (b === "your list of updates") continue // restates the first item's basis; kept out so two lines never share one basis
    if (b === "your biggest worry" && has("intake:biggest_worry")) continue // the worry line below cites this answer and puts it first — one line per basis
    const cite = ids.map((id) => factById(facts, id)!).filter(Boolean)
    // The item text names the fact by its value; a roof/HVAC age is printed as the year the seller gave.
    const named = cite.length && !cite.some((x) => item.title.includes(x.value) || item.why.includes(x.value)) ? ` (${b.startsWith("the property record:") ? "the property record" : "you told us"}: ${cite.map((x) => x.value).join("; ")})` : ""
    out.push({ text: `${item.title}${named}. ${item.why}`, kind: ids.length ? "atr" : "request", factIds: ids })
  }
  const strengths = factById(facts, "intake:home_strengths")
  const channel = facts.find((x) => x.id.startsWith("channel:"))
  if (strengths) out.push({ text: `Because you named ${q(strengths.value)} as what you love most, it leads the listing photos${channel ? ` and the first ${channel.value} post` : ""} — nothing is published until you approve it.`, kind: "atr", factIds: [strengths.id, ...(channel ? [channel.id] : [])] })
  const worry = factById(facts, "intake:biggest_worry"), appt = factById(facts, "appointment")
  if (worry) out.push({ text: `Because your biggest worry is ${q(worry.value)}, it is the first thing ${agentName} answers${appt ? ` at your meeting on ${appt.value}` : " at your meeting"}.`, kind: "atr", factIds: [worry.id, ...(appt ? [appt.id] : [])] })
  const nh = factById(facts, "intake:next_home_secured")
  if (nh && /not lined up yet/.test(nh.value)) out.push({ text: `Because ${nh.value}, we will look at a selling timeline that leaves room to find it${appt ? ` — on the agenda for ${appt.value}` : ""}.`, kind: "atr", factIds: [nh.id, ...(appt ? [appt.id] : [])] })
  const dom = factById(facts, "cma:dom"), timing = factById(facts, "intake:preferred_timing")
  if (dom && timing) out.push({ text: `Recorded sales near you took a middle of ${dom.value} on the market, and you would like to move ${timing.value} — the launch calendar works back from that.`, kind: "atr", factIds: [dom.id, timing.id] })
  return out
}

/** PURE — THE one next step: dated from THIS seller's appointment, naming who does what, tied to a missing input or their goal. */
export function nextStepLine(f: MeetingKitFacts, facts: KitFact[], agentName: string): KitLine | null {
  const appt = factById(facts, "appointment")
  if (!appt || !f.appointment.at) return null
  const before = dateLabel(new Date(Date.parse(f.appointment.at) - 2 * 86_400_000).toISOString(), f.appointment.zone)?.replace(/, \d{4}$/, "") ?? appt.value
  const missing = factById(facts, "net:missing")
  if (missing) return { text: `Next step: by ${before}, send ${agentName} ${missing.value} so the estimate shows your real numbers instead of “not provided” when you meet on ${appt.value}.`, kind: "pns", factIds: [appt.id, missing.id] }
  if (f.intake?.upgradesBasis === "not_answered") return { text: `Next step: by ${before}, tell ${agentName} about any updates you have made to the home, so your plan for the meeting on ${appt.value} is built on them.`, kind: "pns", factIds: [appt.id] }
  const goal = factById(facts, "intake:sale_goals") ?? factById(facts, "intake:biggest_worry")
  return { text: `Next step: ${agentName} meets you on ${appt.value}${goal ? ` and starts with ${q(goal.value)}` : ""} — reply to change the time.`, kind: "pns", factIds: [appt.id, ...(goal ? [goal.id] : [])] }
}

/** PURE — what to ask for when the threshold is not met: the inputs that would give the document real substance. */
function kitEvidenceRequests(f: MeetingKitFacts, facts: KitFact[]): string[] {
  const asks: string[] = []
  const has = (id: string) => facts.some((x) => x.id === id)
  if (!has("intake:sale_goals") && !has("intake:biggest_worry")) asks.push("the seller's goal or biggest worry (the six-question intake)")
  if (!has("intake:preferred_timing")) asks.push("when the seller would like to move")
  if (f.intake?.upgradesBasis === "not_answered") asks.push("the updates the seller has made (or that there were none)")
  if (!has("record:summary")) asks.push("a licensed property record (beds, baths, size, year built)")
  if (!has("cma:closed")) asks.push("verified closed comparable sales")
  if (!has("appointment")) asks.push("the booked meeting date")
  for (const u of f.intake?.unreadable ?? []) asks.push(`a readable seller intake (${u})`)
  return asks
}

interface KitConsistency { ok: boolean; problems: Array<{ field: string; detail: string }>; checked: string[] }

/**
 * PURE — THE CONSISTENCY CHECK BEFORE ANY RENDER (digest idea 1): the same prices, subject description and facts on every page of
 * every document, or the kit is REFUSED naming the field. Our Wave 157 samples printed two contradicting price sets, "Unit 4B"
 * beside "single-family home on a half-acre lot", and upgrades in one document but "None recorded yet" in another.
 */
function kitConsistencyCheck(f: MeetingKitFacts): KitConsistency {
  const problems: KitConsistency["problems"] = []
  const checked = ["price_range", "net_sheet.list_prices", "slide_deck.value_range", "subject.identity", "subject.living_area", "upgrades.one_store"]
  const low = num(f.presentation.cma_low_value), mid = num(f.presentation.cma_mid_value), high = num(f.presentation.cma_high_value)
  const haveRange = low != null && mid != null && high != null && mid > 0
  if (haveRange && !(low! <= mid! && mid! <= high!)) problems.push({ field: "price_range", detail: `the range is out of order (${formatArtifactMoney(low)} / ${formatArtifactMoney(mid)} / ${formatArtifactMoney(high)})` })
  const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
  if (haveRange && rows.length) {
    const allowed = new Set([low, mid, high])
    const off = rows.filter((r) => { const p = num(r.listPrice); return p != null && p > 0 && !allowed.has(p) })
    if (off.length) problems.push({ field: "net_sheet.list_prices", detail: `the net sheet prices ${off.map((r) => formatArtifactMoney(num(r.listPrice))).join(", ")}, which are not the CMA's range ${formatArtifactMoney(low)} / ${formatArtifactMoney(mid)} / ${formatArtifactMoney(high)} — rebuild the net sheet from the range` })
  }
  const vr = Array.isArray(f.presentation.slide_deck) ? (f.presentation.slide_deck as Array<Record<string, any>>).find((s) => s?.layout === "value-range") : null
  const vc = (vr?.content ?? {}) as Record<string, unknown>
  if (haveRange && vr && [vc.low, vc.mid, vc.high].every((x) => num(x) != null && num(x)! > 0) && (num(vc.low) !== low || num(vc.mid) !== mid || num(vc.high) !== high)) problems.push({ field: "slide_deck.value_range", detail: `the stored deck shows ${formatArtifactMoney(num(vc.low))} / ${formatArtifactMoney(num(vc.mid))} / ${formatArtifactMoney(num(vc.high))}, the CMA ${formatArtifactMoney(low)} / ${formatArtifactMoney(mid)} / ${formatArtifactMoney(high)}` })
  const address = String(f.presentation.property_address ?? "")
  const desc = String(f.property.description ?? "")
  if (/\b(unit|apt\.?|apartment|suite)\s*[a-z0-9-]+|#\s*[a-z0-9-]+/i.test(address) && /single[- ]family|\bacres?\b|half-acre/i.test(desc)) problems.push({ field: "subject.identity", detail: `the address names a unit ("${address}") but the description says "${desc}" — confirm which is true before printing` })
  const repSqft = num(f.cma.report?.square_feet)
  if (repSqft != null && f.property.sqft != null && Math.abs(repSqft - f.property.sqft) / f.property.sqft > 0.05) problems.push({ field: "subject.living_area", detail: `the CMA used ${repSqft.toLocaleString("en-US")} sq ft and the property record says ${Math.round(f.property.sqft).toLocaleString("en-US")} — resolve before pricing` })
  const stated = new Set((f.intake?.upgrades ?? []).map((u) => u.description))
  if (f.upgrades.some((u) => !stated.has(u.description))) problems.push({ field: "upgrades.one_store", detail: "an upgrade list was read from a second store" })
  return { ok: problems.length === 0, problems, checked }
}

// ─── The pieces as render inputs (PURE: facts → layout input; nothing invented) ─────────────────────────────────────────────

export interface PieceInput<T> { ok: true; input: T; missing: string[]; sources: string[] }
export type PieceBuild<T> = PieceInput<T> | { ok: false; reason: string }

const pd = (f: MeetingKitFacts) => dateLabel(f.presentation.built_at ?? f.presentation.created_at) ?? "date not recorded"
const created = (f: MeetingKitFacts) => new Date(f.presentation.built_at ?? f.presentation.created_at ?? 0)
const addr = (f: MeetingKitFacts) => String(f.presentation.property_address ?? "the home")
/** The street line only ("12 Oak Street"), for a cover subtitle. */
const streetOf = (f: MeetingKitFacts) => addr(f).split(",")[0].trim() || "Your home"
const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/** WAVE 158 (158H): the snapshot, the agent's name and the meeting date every seller document of this kit is laid out from. */
export function kitContext(f: MeetingKitFacts, brand: ClientPdfBrand): { agent: string; facts: KitFact[]; withheld: string[]; appt: string | null } {
  const agent = brand.agentName ?? brand.brokerageName
  const { facts, withheld } = kitFactsOf(f, agent)
  return { agent, facts, withheld, appt: factById(facts, "appointment")?.value ?? null }
}
/** WAVE 158 (158H): "What you told us" — page 2 of every seller document (digest idea 2). */
function toldUsSlide(f: MeetingKitFacts, brand: ClientPdfBrand): DeckSlide {
  const c = kitContext(f, brand)
  return { layout: "content", title: "What you told us", bullets: whatYouToldUsLines(c.facts, c.agent, c.appt).map((l) => l.text) }
}
/** WAVE 159 (Y1A): the booklet's marked discussion item — what an empty chapter says instead of being dropped. */
export const KIT_DISCUSSION_MARK = "To discuss at our meeting:"
const KIT_DISCUSSION_ITEM: Record<string, string> = {
  "Your home's story": "the updates you have made and when. Nothing is printed here until you tell us or a record shows it.",
  "Your prep plan, from your answers": "what to repair, stage or leave before photos — recommended from what you tell us.",
  "Your market in numbers": "recent sales near you and how quickly homes are selling. No verified market report is on file yet, so none is printed.",
  "How buyers will find your home": "where your home will be shown and marketed, from the channels this office actually runs.",
}
/**
 * WAVE 159 (Y1A, owner §1C): "Your home's story" in the DECK — every update with WHO said it and WHEN (homeStoryLines), so a late
 * seller answer is a new, cited deck version. Only a seller answer or a record reaches it; a claim with neither is never printed.
 */
function homeStorySlide(f: MeetingKitFacts, brand: ClientPdfBrand): DeckSlide {
  const lines = homeStoryLines(kitContext(f, brand).facts).map((l) => l.text)
  return { layout: "content", title: "Your home's story", bullets: lines.length ? lines : [`${KIT_DISCUSSION_MARK} the updates you have made and when. Nothing is printed here until you tell us or a record shows it.`] }
}
/** The update facts on file (a seller answer or a record) — what a deck's stored description may claim about the home. */
function supportedHomeClaims(f: MeetingKitFacts, brand: ClientPdfBrand): string[] {
  return kitContext(f, brand).facts.filter((x) => x.id.startsWith("upgrade:") && x.id !== "upgrade:none").map((x) => x.value)
}
const UPGRADE_LIKE = /condition|upgrade|renovat|remodel|kitchen|bath(room)? update|finish|quality/i
/**
 * WAVE 158 (158H-3, owner: "licence is license"): US spelling in what the kit PRINTS from a stored narrative ("a range centred near
 * the target"). Lower-case whole words only, so a proper noun ("Centre Street") is never rewritten; the stored value is untouched.
 * The kit's own strings are US-spelled at the source.
 */
const US_SPELLING: Array<[RegExp, string]> = [
  [/\bcentred\b/g, "centered"], [/\bcentre\b/g, "center"], [/\bcentres\b/g, "centers"], [/\bneighbourhood(s?)\b/g, "neighborhood$1"], [/\bneighbour(s?)\b/g, "neighbor$1"],
  [/\bcolour(s|ed)?\b/g, "color$1"], [/\bfavour(able|ite|s)?\b/g, "favor$1"], [/\blicence\b/g, "license"], [/\bmetre(s?)\b/g, "meter$1"], [/\banalyse(d)?\b/g, "analyze$1"],
]
function usSpelling(s: string): string { return US_SPELLING.reduce((t, [re, to]) => t.replace(re, to), s) }

/** The detailed, source-backed CMA. Comps print only with a sale date AND a source; missing fields are printed as missing. */
function cmaReportInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const low = num(f.presentation.cma_low_value), mid = num(f.presentation.cma_mid_value), high = num(f.presentation.cma_high_value)
  const haveRange = low != null && mid != null && high != null && mid > 0
  const missing: string[] = []
  const slides: DeckSlide[] = []
  const facts = [
    f.property.beds != null ? { label: "Beds", value: String(f.property.beds) } : null, f.property.baths != null ? { label: "Baths", value: String(f.property.baths) } : null,
    f.property.sqft != null ? { label: "Sq ft", value: Math.round(f.property.sqft).toLocaleString("en-US") } : null, f.property.yearBuilt != null ? { label: "Built", value: String(f.property.yearBuilt) } : null,
  ].filter((x): x is { label: string; value: string } => !!x)
  slides.push({ layout: "title", title: "Comparative market analysis", subtitle: "For the agent's meeting — private to the seller and the agent", address: addr(f), facts,
    sourceNote: f.property.sourceNote ? `${f.property.sourceNote.replace(/\s*\(cached\)/i, "")}${f.property.isEstimate ? " (an estimate — verify before relying on it)" : ""}` : "No licensed property record is on file — verify beds, baths and size at the meeting." })
  slides.push(toldUsSlide(f, brand))
  if (haveRange) {
    // WAVE 158 (158H): "model confidence" is printed only with its meaning — the stored figure carries none, so it is omitted
    // (digest defect: "Model confidence: 78%" unexplained). The pipeline sentence about our own narrative is not printed.
    slides.push({ layout: "value-range", title: "Price range and rationale", low: low!, mid: mid!, high: high!, confidencePct: null,
      narrative: str(f.presentation.cma_narrative) ? usSpelling(String(f.presentation.cma_narrative)) : null })
  } else {
    missing.push("value range")
    slides.push({ layout: "content", title: "Price range — not available", paragraphs: [
      "No value range is on file for this home, so none is printed. A range is produced only from verified closed comparable sales; this analysis has none.",
      ...(f.cma.engineError ? [`What the analysis engine reported: ${f.cma.engineError}`] : []),
      "This is not a verified valuation. Bring the property facts below to the meeting and confirm them with the seller.",
    ] })
  }
  const closed = f.cma.comps.filter((c) => (c.status ?? "closed") === "closed")
  const printable = closed.filter((c) => c.saleDate && c.source && c.salePrice != null)
  const excluded = closed.filter((c) => !(c.saleDate && c.source && c.salePrice != null))
  if (printable.length) {
    slides.push({ layout: "comps", title: "Closed comparable sales", subjectValue: haveRange ? mid : null, comps: printable.map((c): DeckComp => ({ address: c.address, soldDate: shortDateLabel(c.saleDate) ?? c.saleDate!, soldPrice: c.salePrice!, beds: c.beds, baths: c.baths, sqft: c.sqft, source: providerName(c.source) })) })
    // EACH comp's own sale date and source, beside its adjustments (the table's footer only lists the sources together).
    // WAVE 158 (158H) — the comp evidence rules (digest §6.2): an upgrade / condition line gets NO dollar figure unless its basis
    // names an appraiser (CLAUDE.md §5; the sample's "condition +$1,400 (kitchen not renovated)" came from here — the stored
    // adjustment was printed as-is); bedrooms and time of sale are adjusted or said NOT adjusted; a flat size amount for different
    // size gaps is said to be unscaled; a range whose low end sits below every adjusted comp says so.
    const isSize = (t: string) => /sq ?ft|size|living ?area|gla/i.test(t)
    const sizeAmounts = printable.flatMap((c) => c.adjustments.filter((a) => isSize(a.type)).map((a) => ({ amt: Math.abs(a.amount), gap: c.sqft != null && f.property.sqft != null ? Math.abs(c.sqft - f.property.sqft) : null })))
    const flatSize = sizeAmounts.length >= 2 && new Set(sizeAmounts.map((x) => x.amt)).size === 1 && new Set(sizeAmounts.map((x) => x.gap).filter((g) => g != null)).size >= 2
    const adjusted = printable.map((c) => c.adjustedPrice).filter((x): x is number => x != null)
    slides.push({ layout: "content", title: "Each comparable: source, sale date and adjustments", bullets: printable.map((c) => {
      const parts = c.adjustments.map((a) => UPGRADE_LIKE.test(`${a.type} ${a.rationale ?? ""}`) && !/apprais/i.test(a.rationale ?? "")
        ? `${a.type.replace(/_/g, " ")}: not assigned a dollar value (no appraiser-supported evidence)${a.rationale ? ` — ${a.rationale}` : ""}`
        : `${a.type.replace(/_/g, " ")} ${a.amount >= 0 ? "+" : "-"}${formatArtifactMoney(Math.abs(a.amount))}${a.rationale ? ` (${a.rationale})` : ""}`)
      if (c.beds != null && f.property.beds != null && c.beds !== f.property.beds && !c.adjustments.some((a) => /bed/i.test(a.type))) parts.push(`bedrooms: not adjusted (${c.beds} here, ${f.property.beds} in your home)`)
      if (!c.adjustments.some((a) => /time|market|date/i.test(a.type))) parts.push("time of sale: not adjusted")
      return `${c.address} — ${providerName(c.source)}, sold ${dateLabel(c.saleDate) ?? c.saleDate} for ${formatArtifactMoney(c.salePrice)}; ${parts.length ? parts.join("; ") : "no adjustment recorded"}; adjusted ${c.adjustedPrice != null ? formatArtifactMoney(c.adjustedPrice) : "not recorded"}`
    }).concat(flatSize ? ["Size adjustments are the same dollar amount for homes with different size gaps — treat them as not scaled to the difference; ask your agent for the basis."] : [])
      .concat(haveRange && adjusted.length && low! < Math.min(...adjusted) ? [`The low end of the range (${formatArtifactMoney(low)}) sits below the lowest adjusted comparable (${formatArtifactMoney(Math.min(...adjusted))}) — your agent will explain why at the meeting.`] : []) })
  } else {
    missing.push("closed comparable sales")
    slides.push({ layout: "content", title: "Comparable sales — none on file", paragraphs: ["No verified closed comparable sale is on file for this analysis, so none is printed. No comparable has been substituted, estimated or invented."] })
  }
  const others = f.cma.comps.filter((c) => (c.status ?? "closed") !== "closed")
  const recordedCount = num(f.cma.report?.comparable_count)
  const dates = printable.map((c) => c.saleDate!).sort()
  slides.push({ layout: "content", title: "Sources and freshness", bullets: [
    f.cma.report ? `Analysis on file dated ${dateLabel(f.cma.report.created_at) ?? "—"}${f.cma.report.expires_at ? `; it should be refreshed after ${dateLabel(f.cma.report.expires_at)}` : ""}.` : "No CMA report is on file for this appointment.",
    `Closed comparable sales shown: ${printable.length}${recordedCount != null && recordedCount !== printable.length ? ` of ${recordedCount} found — the others lacked a sale date or source; nothing was added` : ""}.`,
    ...(dates.length ? [`Sale dates from ${dateLabel(dates[0])} to ${dateLabel(dates[dates.length - 1])}.`] : []),
    ...(excluded.length ? [`Left out (no sale date, price or source on record): ${excluded.map((c) => c.address).join("; ")}.`] : []),
    ...(others.length ? [`Active / pending listings on file (asking prices — market direction only, not in the range): ${others.map((c) => `${c.address} (${c.status ?? "listed"}${c.listPrice != null ? `, ${formatArtifactMoney(c.listPrice)}` : ""})`).join("; ")}.`] : []),
    ...(f.cma.report && num(f.cma.report.avm_baseline_value) != null ? [`Online automated estimate (public data only — it does not see updates you told us about; never the value above): ${formatArtifactMoney(num(f.cma.report.avm_baseline_value))} from ${f.cma.report.avm_baseline_provider ? providerName(String(f.cma.report.avm_baseline_provider)).replace(/ public-record data$/, "") : "the provider"}.`] : f.cma.report?.avm_baseline_unavailable_reason ? [`Online automated estimate: not available (${f.cma.report.avm_baseline_unavailable_reason}).`] : []),
    ...f.cma.notes,
    // WAVE 159 (159D — 159C cross-lane): the ONE disclaimer set's market-analysis sentence, never a sentence of our own.
    estimateDisclaimer("sellerCma", { agentName: brand.agentName ?? null, brokerageName: brand.brokerageName ?? null }).display,
  ] })
  const sources = [...new Set(printable.map((c) => `Comparable: ${c.address} — ${providerName(c.source)}`))]
  return { ok: true, missing, sources, input: { title: `Comparative market analysis — ${addr(f)}`, brand, pageSize: "letter_landscape", audienceLine: f.contactName ? `Prepared for ${f.contactName}` : null, preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

const PRICE_POINT_LABEL: Record<string, string> = { conservative: "Conservative", target: "Target", aspirational: "Aspirational" }
const BREAKDOWN_LABEL: Record<string, string> = { transferTax: "Transfer tax (estimate)", titleFees: "Title fees (estimate)", escrowFees: "Escrow / settlement fees (estimate)", miscFees: "Other closing fees (estimate)" }

/** The three options EXACTLY as stored — every figure is a field of the row; payoff / prorations print as not on file. */
export function netSheetInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
  if (!rows.length) return { ok: false, reason: "No net sheet is stored on the presentation — nothing is printed until the calculator has produced one." }
  // WAVE 158 (158F): a row written by lib/offers/net-sheet-calc.ts (it carries `proceedsLabel`) stores a missing commission / closing
  // cost as null = NOT PROVIDED, printed as such; a legacy row still needs every figure. Price and proceeds are always required.
  const typed = (r: Record<string, any>) => typeof r.proceedsLabel === "string" && r.proceedsLabel.trim() !== ""
  if (rows.some((r) => [r.listPrice, r.estimatedSellerProceeds].some((v) => num(v) == null) || (!typed(r) && [r.estimatedCommission, r.estimatedClosingCosts].some((v) => num(v) == null)))) return { ok: false, reason: "A stored net-sheet row is missing a figure — the sheet is not printed with a gap filled in." }
  if (!(num(f.presentation.cma_mid_value)! > 0) || rows.some((r) => !(num(r.listPrice)! > 0))) return { ok: false, reason: "No verified value range is on file, so the three options cannot be priced — a $0 net sheet is not printed." }
  const missing: string[] = []
  const labels = rows.map(netSheetCommissionLabel)
  const state = String(f.presentation.state ?? "").toUpperCase() || "—"
  // A $0 commission with NO basis on file is "no figure entered", never a commission of $0: 157D's commissionOf hands the table null
  // ("not on file", proceeds said to exclude it), and every itemized line says the net EXCLUDES commission (seen when viewed: "-$0").
  const noCommission = rows.map((r, i) => commissionOf(r) == null && !labels[i].onFile)
  const anyNoCommission = noCommission.some(Boolean)
  const slides: DeckSlide[] = [
    { layout: "title", title: "Seller net sheet — three options", address: addr(f), facts: [{ label: "State", value: state }, { label: "Commission", value: anyNoCommission ? "not on file" : labels.every((l) => l.onFile) ? "on file" : "example only" }], description: "Prices are the three points of your market analysis. Final figures come from the settlement statement." },
    toldUsSlide(f, brand),
  ]
  // The title says what the totals EXCLUDE and what the commission is (seen on the page: the table alone did not say).
  slides.push(
    { layout: "net-sheet", title: rows.some(typed) ? "Estimated proceeds BEFORE inputs not yet provided" : anyNoCommission ? "Est. net — commission not on file; before payoff & prorations" : labels.every((l) => l.onFile) ? "Estimated net — before payoff and prorations" : "Est. net — scenario commission; before payoff & prorations", rows: rows.map((r, i) => ({ label: PRICE_POINT_LABEL[String(r.pricePoint)] ?? String(r.pricePoint ?? "Option"), listPrice: num(r.listPrice)!, commission: commissionOf(r), commissionBasis: commissionBasisOf(r) ?? (commissionOf(r) == null ? null : labels[i].label), closingCosts: num(r.estimatedClosingCosts), proceeds: num(r.estimatedSellerProceeds)!, proceedsLabel: typed(r) ? String(r.proceedsLabel) : null })) })
  // WAVE 158 (158H) — ONE PAGE, ALL THREE OPTIONS (digest §6.3): three near-identical itemized pages became one line-by-line
  // page; every figure is still a field of the stored row (158F's typed result — nothing recomputed here), a missing input is
  // printed as "not provided" on its own line, and the missing inputs become this document's next step.
  const opt = (r: Record<string, any>, i: number) => PRICE_POINT_LABEL[String(r.pricePoint)] ?? `Option ${i + 1}`
  const across = (fn: (r: Record<string, any>, i: number) => string) => rows.map((r, i) => `${opt(r, i)} ${fn(r, i)}`).join(" · ")
  const lines: string[] = [`List price: ${across((r) => formatArtifactMoney(num(r.listPrice)))}`]
  const firstWith = labels.findIndex((l, i) => !noCommission[i])
  lines.push(noCommission.every(Boolean) ? "Commission: not on file — no figure entered; the net below EXCLUDES commission"
    : `Commission (${labels[firstWith].label}${labels[firstWith].ratePct != null ? `, ${labels[firstWith].ratePct!.toFixed(2).replace(/\.?0+$/, "")}% on file` : ""}): ${across((r, i) => (noCommission[i] ? "not on file" : `-${formatArtifactMoney(num(r.estimatedCommission))}`))}`)
  const legacyKeys = [...new Set(rows.filter((r) => !typed(r)).flatMap((r) => Object.entries((r.breakdown ?? {}) as Record<string, unknown>).filter(([, v]) => num(v) != null).map(([k]) => k)))]
  for (const k of legacyKeys) lines.push(`${BREAKDOWN_LABEL[k] ?? titleCase(k)}${k === "transferTax" ? ` — ${state}` : ""}: ${across((r) => { const v = num(((r.breakdown ?? {}) as Record<string, unknown>)[k]); return v == null ? "not provided" : `-${formatArtifactMoney(v)}` })}`)
  const typedKeys = [...new Set(rows.filter(typed).flatMap((r) => (Array.isArray(r.option?.lines) ? (r.option.lines as Array<{ key: string; label: string }>) : []).filter((x) => x.key !== "commission").map((x) => `${x.key}|${x.label}`)))]
  for (const kl of typedKeys) {
    const [key, label] = kl.split("|")
    lines.push(`${label}: ${across((r) => { const x = (Array.isArray(r.option?.lines) ? (r.option.lines as Array<{ key: string; figure: { status: string; amount?: number; ask?: string } }>) : []).find((y) => y.key === key); return !x ? "not provided" : x.figure.status === "provided" ? `-${formatArtifactMoney(num(x.figure.amount))}` : "not provided" })}`)
  }
  if (rows.some((r) => !typed(r))) lines.push(rows.every((r) => num(r.estimatedClosingCosts) == null) ? "Estimated closing costs: not provided" : `Estimated closing costs: ${across((r) => (num(r.estimatedClosingCosts) == null ? "not provided" : `-${formatArtifactMoney(num(r.estimatedClosingCosts))}`))}`)
  const payoffs = rows.map((r) => num(r.mortgagePayoff ?? r.mortgage_payoff)), prors = rows.map((r) => num(r.prorations ?? r.taxProration ?? r.tax_proration))
  rows.forEach((r, i) => { if (payoffs[i] == null) missing.push(`mortgage payoff (${opt(r, i)})`) })
  lines.push(payoffs.every((x) => x == null) ? "Mortgage payoff: not on file — use the lender's payoff statement" : `Mortgage payoff: ${across((_r, i) => (payoffs[i] == null ? "not on file" : `-${formatArtifactMoney(payoffs[i])}`))}`)
  lines.push(prors.every((x) => x == null) ? "Property-tax and HOA prorations: not on file — settled at closing from the tax bill and HOA statement" : `Prorations: ${across((_r, i) => (prors[i] == null ? "not on file" : formatArtifactMoney(prors[i])))}`)
  lines.push(...rows.map((r, i) => typed(r) ? `${opt(r, i)} — ${String(r.proceedsLabel)}: ${formatArtifactMoney(num(r.estimatedSellerProceeds))}` : (() => { const ex = [noCommission[i] ? "commission" : null, payoffs[i] == null ? "payoff" : null, prors[i] == null ? "prorations" : null].filter((x): x is string => !!x); return `${opt(r, i)} — estimated net proceeds${ex.length ? ` (before ${joinAnd(ex)})` : ""}: ${formatArtifactMoney(num(r.estimatedSellerProceeds))}` })()))
  slides.push({ layout: "content", title: "Line by line — all three options", bullets: lines })
  // WAVE 159 (lane 159D — "example commission and localized net-sheet scenarios from the ONE closing-cost producer; call it, do not
  // compute"). Measured at a695bfb14: this sheet printed each closing-cost line as "not provided" unless a person had typed it, and the
  // 159C estimate engine (lib/offers/net-sheet-calc.ts estimateClosingCosts) was never asked. Now each option prints 159C's estimate:
  // the one stored on the row when the builder made it (option.estimate), else the producer is CALLED here for the row's own price,
  // state, county and commission term — and its words come from estimatePanelRows, its disclaimer from the one disclaimer set.
  const asOfRaw = String(f.presentation.built_at ?? f.presentation.created_at ?? "").slice(0, 10)
  const county = typeof f.presentation.property_data?.county === "string" ? String(f.presentation.property_data.county) : null
  const termOf = (r: Record<string, any>, i: number): SellerCommissionTerm =>
    noCommission[i] || labels[i].ratePct == null ? { basis: "not_provided", label: "not on file", refusal: null }
    : labels[i].onFile ? { basis: "signed_agreement", ratePct: labels[i].ratePct, flatAmount: null, label: labels[i].label, contradiction: null }
    : { basis: "scenario_not_agreed", ratePct: labels[i].ratePct, flatAmount: null, label: labels[i].label, enteredBy: null }
  const estimates = rows.map((r, i) => {
    const stored = r.option?.estimate as ClosingCostEstimate | undefined
    if (stored && typeof stored === "object" && Array.isArray(stored.lines)) return stored
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfRaw)) return null
    return estimateClosingCosts({ price: num(r.listPrice)!, state: f.presentation.state ?? null, county, asOf: asOfRaw, commission: termOf(r, i) })
  })
  const target = Math.max(0, rows.findIndex((r) => String(r.pricePoint) === "target"))
  const est = estimates[target] ?? estimates.find(Boolean) ?? null
  if (est) {
    const panel = estimatePanelRows(est, "seller")
    // A person never reads a code path (common rule: plain English). 159C's regional-default source names its file in brackets —
    // the bracket is dropped here and the rest of the source is printed as written (cross-lane to 159C: say it in words there).
    const plain = (s: string) => s.replace(/\s*\([^()]*\blib\/[^()]*\)/g, "").replace(/\s*\blib\/[\w./-]+/g, "")
    slides.push({ layout: "content", title: `Localized closing-cost estimate — ${opt(rows[target] ?? rows[0], target)} price`, bullets: [
      `${panel.phaseText}. ${panel.windowText}.`,
      ...panel.rows.map((x) => `${x.label}: ${x.amount} — ${x.paidBy}; ${plain(x.basis)}, ${x.confidence}${x.source !== "—" ? `; source: ${plain(x.source)}` : ""}${x.badge ? ` (${x.badge})` : ""}`),
      `${panel.totalLabel}: ${panel.total}`,
      ...(panel.proceedsLabel && panel.proceeds ? [`${panel.proceedsLabel}: ${panel.proceeds}`] : []),
      ...estimates.map((e, i) => (e && i !== target ? `${opt(rows[i], i)} price — ${estimatePanelRows(e, "seller").totalLabel}: ${estimateRangeText(e.seller.costs)}` : null)).filter((x): x is string => !!x),
      // 159C's range explanation is not printed whole (it quotes regional tax RATES, which a seller reads as a commission-style
      // rate on this page — the W157-49 rule); each line above already shows its low, base and high figure and why it varies.
      "Ranges: each line shows a low, base and high figure — the closing date, the contract and the county move them.",
      plain(panel.disclaimer),
    ] })
  } else missing.push("closing-cost estimate (the presentation has no build date to date the estimate)")
  const ctx = kitContext(f, brand)
  const next = nextStepLine(f, ctx.facts, ctx.agent)
  slides.push({ layout: "content", title: "Fill these in to see your real number", bullets: [
    `Property state: ${state}. Who pays each closing cost follows local custom and your contract — confirm with the title / escrow company or closing attorney.`,
    ...(typed(rows[0]) && Array.isArray(rows[0].requiredInputs) ? (rows[0].requiredInputs as string[]).map((x) => `Still needed: ${x}`) : []),
    anyNoCommission ? "Commission: not on file and no scenario figure entered — the net figures above EXCLUDE commission; your listing agreement sets it." : labels.every((x) => x.onFile) ? "Commission: the figures above use the commission on file." : `Commission (${COMMISSION_NOT_ON_FILE}): the commission figures above are a scenario, not a signed agreement — your listing agreement sets the actual commission.`,
    ...(next ? [next.text] : []),
  ] })
  return { ok: true, missing, sources: ["The presentation's recorded net sheet (listing_presentations.net_sheet)", ...(est ? ["The closing-cost estimate's own sources, named on each line (state, county and city rules; regional defaults are labelled as such)"] : [])], input: { title: `Seller net sheet — ${addr(f)}`, brand, pageSize: "letter_landscape", audienceLine: f.contactName ? `Prepared for ${f.contactName}` : null, preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

/** A SEPARATE plan — every channel claim checked against the tenant's real connections; ads are opportunities only. */
function marketingPlanInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const plan = (f.presentation.marketing_plan ?? null) as Record<string, any> | null
  if (!plan) return { ok: false, reason: "No marketing plan is stored on the presentation." }
  const truth = marketingChannelTruth(plan, f.channels)
  const proposed = (s: unknown) => (str(s) ? [`${str(s)} (proposed — confirm at the meeting)`] : [])
  const deck = Array.isArray(f.presentation.slide_deck) ? (f.presentation.slide_deck as Array<Record<string, any>>) : []
  const tl = deck.find((s) => s?.layout === "timeline")?.content?.steps
  const steps = (Array.isArray(tl) ? tl : []).map((p: any) => ({ when: String(p?.day ?? p?.when ?? ""), label: String(p?.label ?? "") })).filter((p: { when: string; label: string }) => p.when || p.label)
  const slides: DeckSlide[] = [
    { layout: "title", title: "Marketing plan", subtitle: "What is connected today, what is proposed, and how results are measured", address: addr(f) },
    toldUsSlide(f, brand),
    // WAVE 158 (158H): the plan starts from THIS home — what the seller loves and the updates they named, each mapped to where
    // buyers will see it (connected / proposed), before any channel inventory.
    ...(() => { const c = kitContext(f, brand); const b = prepPlanLines(f, c.facts, c.agent).filter((l) => l.kind === "atr" && (l.factIds.some((id) => id.startsWith("channel:")) || l.factIds.includes("intake:home_strengths"))).map((l) => l.text)
      const ups = c.facts.filter((x) => x.id.startsWith("upgrade:") && x.id !== "upgrade:none").map((x) => `${x.value}: described in the listing remarks and the feature sheet in your words (seller-stated — no dollar value).`)
      return b.length || ups.length ? [{ layout: "content", title: "Your home's features, and where buyers will see them", bullets: [...b, ...ups] } as DeckSlide] : [] })(),
    // Two slides, so no group heading is left alone at the foot of a page (seen when viewed: "Advertising" orphaned).
    { layout: "marketing", title: "The plan — launch", groups: [
      { heading: "Prelaunch", items: proposed(plan.comingSoonStrategy) },
      { heading: "Photography & media", items: proposed(plan.photographyPlan) },
      { heading: "MLS & IDX", items: ["MLS: your agent enters the listing at go-live (the agent's own entry, not an automated feed).", f.channels.idxConnected ? "IDX: connected — the listing shows on the brokerage's IDX search once active." : "IDX: not connected in this workspace — not claimed."] },
      { heading: "Website & search", items: [f.channels.publicSlug ? "The agent's public page is live; the listing page is published at go-live and linked from it." : "No public agent page is published in this workspace — not claimed."] },
      { heading: "Open house", items: proposed(plan.openHousePlan) },
    ] },
    { layout: "marketing", title: "The plan — reach", groups: [
      { heading: "Advertising", items: [truth.adsNote] },
      { heading: "Email & social", items: ["Email: to the agent's own contacts who have agreed to hear from them — only with that consent.", ...(f.channels.social.length ? f.channels.social.map((s) => `${platformName(s.platform)}: connected — posts go out once you approve them.`) : ["No social account is connected — no social posting is claimed."])] },
      { heading: "QR & print", items: ["Tracked QR codes on printed pieces point to the listing page; scans are counted.", "Direct mail and printed pieces: proposed only — nothing is ordered without your approval and a print / mail budget."] },
      { heading: "Listing highlights to verify", items: (Array.isArray(plan.mlsHighlights) ? plan.mlsHighlights : []).map((h: unknown) => `${String(h)} (confirm at the meeting)`) },
    ] },
    { layout: "content", title: "Channels: connected vs. opportunity", bullets: [...truth.connected.map((c) => `Connected: ${c}`), ...truth.opportunities.map((c) => `Opportunity: ${c}`)].concat(truth.connected.length + truth.opportunities.length ? [] : ["No channel beyond MLS entry is named."]) },
    ...(steps.length ? [{ layout: "timeline", title: "Staged campaign", steps } as DeckSlide] : []),
    { layout: "content", title: "How results are measured", bullets: [
      "Only first-party measurements: QR scans, listing-page and portal views, email delivery and opens where the email provider reports them, showing requests and offers.",
      "No reach, impressions or ad results are reported for a channel that is not connected or an ad that was not bought.",
      // WAVE 158 (158H) — ONE days-on-market figure per kit: the recorded sales' middle when the kit has one (sourced), else the
      // plan's planning figure. The samples printed 24 here and 27 in the booklet for one idea.
      ...(() => { const d = kitContext(f, brand).facts.find((x) => x.id === "cma:dom"); return d ? [`Recorded sales near you took a middle of ${d.value} on the market (${d.sourceLabel}) — a guide for planning, not a promise.`] : num(plan.predictedDom) != null ? [`Planning assumption: ${num(plan.predictedDom)} days on market (a planning figure, not a promise).`] : [] })(),
    ] },
  ]
  return { ok: true, missing: [], sources: ["The presentation's recorded marketing plan (listing_presentations.marketing_plan)", "The workspace's connected accounts (social_media_accounts, brokerage_settings)"], input: { title: `Marketing plan — ${addr(f)}`, brand, pageSize: "letter_landscape", preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

const SELLER_QUESTIONNAIRE: readonly string[] = [
  "Why are you selling, and by when do you need to move?",
  "Where are you moving, and do you need to buy before you sell?",
  "What do you owe on the home (lender, and any second loan or line of credit)?",
  "What have you updated since you bought it, and roughly when?",
  "Anything you know of that a buyer's inspector would find (roof, water, systems)?",
  "HOA: name, dues, and any special assessment?",
  "Who else is on title, and who signs?",
  "What would make this sale a success for you?",
]

/** Intake, recorded upgrades, facts to verify, the DRAFT packet preview and a signing checklist — never "executed". */
function intakeInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const verify: string[] = []
  // WAVE 158 (158H): the internal word "(cached)" is stripped here too, as on the CMA and booklet (seen on the intake's contact sheet).
  const src = f.property.sourceNote ? `source: ${f.property.sourceNote.replace(/\s*\(cached\)/i, "")}${f.property.isEstimate ? ", an ESTIMATE" : ""}` : "no licensed record on file"
  const fmt = (label: string, v: number) => (label.startsWith("Year") ? String(v) : Math.round(v).toLocaleString("en-US"))
  for (const [label, v] of [["Bedrooms", f.property.beds], ["Bathrooms", f.property.baths], ["Living area (sq ft)", f.property.sqft], ["Year built", f.property.yearBuilt]] as const) {
    verify.push(v == null ? `${label}: not on file — ask the seller` : `${label}: ${fmt(label, v)} — ${src}; confirm with the seller`)
  }
  const rep = f.cma.report
  if (rep && num(rep.square_feet) != null && f.property.sqft != null && num(rep.square_feet) !== f.property.sqft) verify.push(`Living area differs: the CMA used ${num(rep.square_feet)} sq ft, the property record says ${f.property.sqft} — resolve before pricing.`)
  // WAVE 158 (158H): a regulatory form is listed only where it applies — the lead-based paint disclosure for homes built before
  // 1978 (it was printed for a 2004 home). Unknown year: kept, with the condition stated by the form's own name.
  const forms = (f.packet?.requiredForms ?? []).filter((x) => !(/lead[- ]based paint/i.test(x) && f.property.yearBuilt != null && f.property.yearBuilt >= 1978))
  const slides: DeckSlide[] = [
    { layout: "title", title: "Listing intake & meeting checklist", address: addr(f) },
    toldUsSlide(f, brand),
    // WAVE 158 (158H): the questionnaire is 158E's question set, PRE-FILLED from what the seller already told us ("we have this —
    // confirm"), blank only where unknown, each with why we ask. TOMBSTONE: SELLER_QUESTIONNAIRE (eight fixed questions printed
    // blank for every seller) — SURVIVOR: SELLER_INTAKE_QUESTIONS (lib/cma/seller-upgrades.ts) via f.intake.questions.
    { layout: "content", title: "Seller questionnaire — please confirm or complete", bullets: (f.intake?.questions.length ? f.intake.questions : SELLER_QUESTIONNAIRE.map((ask, i) => ({ key: `q${i}`, ask, why: "" }))).map((qq) => {
      const ans = f.intake?.answers?.[qq.key]
      const v = ans?.value
      const said = ans == null ? null : Array.isArray(v) ? ((v as Array<{ what?: string }>).map((u) => u.what).filter(Boolean).join("; ") || "none") : typeof v === "object" ? null
        : qq.key === "preferred_timing" ? TIMING_WORDS[String(v)] ?? String(v) : qq.key === "next_home_secured" ? NEXT_HOME_WORDS[String(v)] || null : String(v)
      // The SAME screen as the snapshot: a seller's words that trip it are on file as said and never repeated in our copy.
      if (said && sellerWordsWithheld(said)) return `${qq.ask} Your answer is on file — we will go over it with you in person. Confirm or correct: ________`
      return said ? `${qq.ask} We have: ${said} (${writtenSource(f.intake!.sources[qq.key] ?? "on file")}). Confirm or correct: ________` : `${qq.ask}${qq.why ? ` Why we ask: ${qq.why}` : ""}  Answer: ______________________`
    }) },
    { layout: "content", title: "Property updates", bullets: f.upgrades.length ? f.upgrades.map((u) => `${u.description}${u.status ? ` (${writtenSource(u.status)})` : ""} — seller-stated; described in words, never priced as a dollar adjustment`)
      : f.intake?.upgradesBasis === "no_upgrades" ? ["The seller told us there have been no updates since buying the home."]
      : f.intake?.unreadable.length ? [`The seller's answers could not be read (${f.intake.unreadable.join("; ")}) — confirm updates at the meeting.`]
      : ["Not answered yet — the updates question above is the one that changes the plan the most."] },
    { layout: "content", title: "Facts to verify", bullets: verify },
    { layout: "content", title: "Form packet preview — DRAFT, not executed", paragraphs: [
      // WAVE 158 (158H): the packet's workflow status (e.g. needs_agent_input) is an internal word — seen printed on the contact sheet.
      f.packet ? `A ${String(f.packet.documentType ?? "listing").replace(/_/g, " ")} packet for ${f.packet.state ?? "this state"} is staged as a draft${/needs_agent_input/.test(String(f.packet.status ?? "")) ? `; ${kitContext(f, brand).agent} is still completing it` : ""}. Nothing in it has been signed; it is a preview for review with the seller.` : "No form packet is staged for this appointment yet.",
      "Forms are signed only through the e-signature flow or on the final paper forms; this preview is not an agreement.",
    ], bullets: forms.length ? forms : f.packet ? ["The packet lists no required forms — check the state's form set before the meeting."] : [] },
    { layout: "content", title: "Signing checklist", bullets: forms.length ? forms.map((x) => `[ ] ${x}: reviewed with the seller  [ ] seller signed  [ ] agent signed`) : ["[ ] Confirm the state's listing forms are in the packet before the meeting."] },
  ]
  return { ok: true, missing: f.packet ? [] : ["form packet"], sources: ["Recorded upgrades (property_upgrades)", "The staged packet (documents)", "Property facts as recorded on the presentation"], input: { title: `Listing intake — ${addr(f)}`, brand, pageSize: "letter_landscape", audienceLine: f.contactName ? `For the meeting with ${f.contactName}` : null, preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

// WAVE 158 (158H) — TOMBSTONE: HOME_PREP_TIPS and PREP_TIMELINE (six fixed prep tips and five relative-week lines printed for
// EVERY seller — the reference digest's defect 4: "Chapters 2 and 5 name no feature of the home"). SURVIVORS: lane 158E's
// sellerPrepRecommendations (lib/cma/seller-upgrades.ts — rules choose from THIS seller's answers) through prepPlanLines above,
// and the dated next step (nextStepLine). Their text is kept only as the gate's negative fixture in scripts/wave158-h-guard.ts.

export interface BookletOptions {
  /** The agent's EXPLICIT choice to print the APPROVED presentation's pricing pages in the booklet. Default off. */
  includeApprovedPricing?: boolean
  /** Photos the agent supplies — each must carry a recorded right (the renderer refuses any other). */
  photos?: ArtifactImage[]
}

/**
 * The seller's leave-behind (WAVE 158, 158H rebuild): every chapter is built from THIS kit's fact snapshot and judged by the
 * personalisation gate (evaluatePersonalisation) — what you told us, your home's story, your prep plan, your market in numbers,
 * how buyers will find your home, and ONE dated next step. A line that names nothing about this seller is not printed. Below the
 * threshold the booklet is SHORTER and says in one line what is still to come; it is never padded with generic text. No private
 * pricing unless the agent explicitly includes the approved presentation's pricing pages.
 */
export function bookletInput(f: MeetingKitFacts, brand: ClientPdfBrand, src: SellerFacingSources, qr: { scanUrl: string; caption: string } | null, opts: BookletOptions & { approvedDeck: boolean; priorDigests?: ReadonlySet<string> }): PieceBuild<BookArtifactInput> & { verdict?: PersonalisationVerdict; evidence?: string[] } {
  const c = kitContext(f, brand)
  const agent = c.agent
  const v = src.voice
  const truth = marketingChannelTruth((f.presentation.marketing_plan ?? null) as Record<string, any> | null, f.channels)
  const market: KitLine[] = []
  const closed = factById(c.facts, "cma:closed"), dom = factById(c.facts, "cma:dom"), act = factById(c.facts, "cma:active")
  if (closed) market.push({ text: `${closed.value} near you sold — ${closed.sourceLabel}.`, kind: "ssf", factIds: [closed.id] })
  if (dom) market.push({ text: `The middle of those sales spent ${dom.value} on the market.`, kind: "ssf", factIds: [dom.id] })
  // WAVE 158 (158H-3): a ZERO count is not a comparison set — it is said in plain words ("0 comparable homes for sale right now —
  // the homes buyers will compare with yours" printed a zero as if it were one). A count above zero prints as before.
  if (act) market.push(act.value === ACTIVE_NONE
    ? { text: `${ACTIVE_NONE} in this analysis (dated ${dateLabel(f.cma.report?.created_at) ?? "on file"}), so this booklet does not show which homes for sale buyers will compare with yours.`, kind: "ssf", factIds: [act.id] }
    : { text: `${act.value} right now — the homes buyers will compare with yours (${act.sourceLabel}).`, kind: "ssf", factIds: [act.id] })
  if (!market.length) market.push({ text: `Recorded sales near your home are not on file yet — ${agent} brings them to the meeting rather than print an estimate here.`, kind: "request", factIds: [] })
  const prep = prepPlanLines(f, c.facts, agent)
  const channels: KitLine[] = [
    ...c.facts.filter((x) => x.id.startsWith("channel:")).map((x): KitLine => ({ text: `${x.value} is ${x.sourceLabel} — posts about your home go out there only after you approve them.`, kind: "ssf", factIds: [x.id] })),
    ...(f.channels.idxConnected ? [{ text: "Your listing appears on the brokerage's own home search once it is live.", kind: "structural", factIds: [] } as KitLine] : []),
    { text: truth.adsNote, kind: "structural", factIds: [] },
  ]
  const next = nextStepLine(f, c.facts, agent)
  const sections: Array<{ heading: string; lines: KitLine[] }> = [
    { heading: "What you told us", lines: whatYouToldUsLines(c.facts, agent, c.appt) },
    { heading: "Your home's story", lines: homeStoryLines(c.facts) },
    { heading: "Your prep plan, from your answers", lines: prep },
    { heading: "Your market in numbers", lines: market },
    { heading: "How buyers will find your home", lines: channels },
  ]
  const all = [...sections.flatMap((x) => x.lines), ...(next ? [next] : [])]
  const verdict = evaluatePersonalisation(all, c.facts, { priorDigests: opts.priorDigests })
  const keep = new Set(verdict.kept)
  const evidence = verdict.met ? [] : kitEvidenceRequests(f, c.facts)
  // WAVE 159 (Y1A, owner addendum 2026-12-09 §1C — "intake is a bonus"): NOTHING WAITS ON ANSWERS AND NOTHING IS SHORTENED. Every
  // chapter prints; a chapter with no fact on file says what will be covered and is MARKED as a discussion item (never filler, never
  // an invented fact). It was: an empty chapter was dropped and a "Still to come — this booklet is shorter than it will be" page
  // was added, so a seller who had not answered got a thinner booklet. The ask still goes to the agent as a non-blocking prep task
  // (syncEvidenceTask, the existing task writer).
  const chapters: BookArtifactInput["chapters"] = sections
    .map((x) => ({ heading: x.heading, body: x.lines.filter((l) => keep.has(l)).map((l) => l.text).join("\n\n") || `${KIT_DISCUSSION_MARK} ${KIT_DISCUSSION_ITEM[x.heading] ?? "what this part of the plan covers for your home."}` }))
  if (chapters.length && opts.photos?.length) chapters[0] = { ...chapters[0], images: opts.photos }
  if (!verdict.met) chapters.push({ heading: "Questions for our meeting", body: `${KIT_DISCUSSION_MARK} ${joinAnd(evidence.length ? evidence : verdict.missing)}. ${agent} will go through these with you; nothing has been filled in to make up for them.` })
  let pricing = false
  if (opts.includeApprovedPricing) {
    if (!opts.approvedDeck) return { ok: false, reason: "The pricing pages can be included only from an APPROVED presentation — approve the presentation first, or print the booklet without them." }
    const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
    chapters.push({ heading: "From our meeting: pricing", body: [
      `The approved presentation's range: ${formatArtifactMoney(num(f.presentation.cma_low_value))} to ${formatArtifactMoney(num(f.presentation.cma_high_value))}, target ${formatArtifactMoney(num(f.presentation.cma_mid_value))}.`,
      ...rows.map((r) => typeof r.proceedsLabel === "string" && r.proceedsLabel.trim() ? `${PRICE_POINT_LABEL[String(r.pricePoint)] ?? "Option"}: list ${formatArtifactMoney(num(r.listPrice))}; ${r.proceedsLabel}: ${formatArtifactMoney(num(r.estimatedSellerProceeds))} (commission: ${netSheetCommissionLabel(r).label}).` : `${PRICE_POINT_LABEL[String(r.pricePoint)] ?? "Option"}: list ${formatArtifactMoney(num(r.listPrice))}, estimated net ${formatArtifactMoney(num(r.estimatedSellerProceeds))} before mortgage payoff and prorations (commission ${netSheetCommissionLabel(r).label}).`),
    ].join("\n\n") })
    pricing = true
  }
  const keptNext = next && keep.has(next) ? next.text : null
  return {
    ok: true, verdict, evidence,
    missing: [...(qr ? [] : ["tracked QR (no published public agent page)"]), ...(closed ? [] : ["verified local sales"]), ...(verdict.met ? [] : verdict.missing.map((m) => `personalisation: ${m}`))],
    sources: [...src.market.sources.map((x) => `Local sales: ${x}`), ...(v.version ? [`Brand voice ${v.version}`] : []), ...c.facts.map((x) => `${x.id}: ${x.sourceLabel}`)],
    input: {
      // A short title: the full street address on the cover pushed "ready to sell" off the four cover lines (seen when viewed).
      // The brand tagline is printed only when it is not itself a filler shape (W157 printed "Calm plans, clear numbers." here).
      title: "Getting your home ready to sell", subtitle: `${streetOf(f)}${f.contactName ? ` · for ${f.contactName}` : ""} · from ${agent}`, tagline: v.tagline && !kitFillerMatches(v.tagline).always.length ? v.tagline : null, brand, pageSize: "half_letter",
      edition: { version: 1, dateLabel: pd(f), copyrightYear: created(f).getUTCFullYear(), approvalLine: pricing ? "Includes pricing pages from the approved presentation, at the agent's request." : "Contains no private pricing.", createdAt: created(f) },
      introduction: null,
      chapters, closing: [keptNext, v.signature].filter(Boolean).join("\n\n") || null,
      cta: null, // the QR's own caption says it — printing both repeated the same sentence (seen when viewed)
      disclaimers: ["General information for the homeowner, not legal, tax or lending advice.", "Market facts are recorded sales from the named source; they are not an appraisal or a valuation of your home.", "Updates are described as you told us; no dollar value is assigned to them."],
      attributions: [...new Set(src.market.sources.map((x) => `Recorded sales: ${x}`))], qr,
    },
  }
}

/** Saddle stitch needs a page count that is a multiple of 4. PURE: the useful notes page that pads a booklet — never a blank. */
function bookletNotesChapter(f: MeetingKitFacts, brand: ClientPdfBrand, n: number): BookArtifactInput["chapters"][number] {
  const c = kitContext(f, brand)
  const asks = kitEvidenceRequests(f, c.facts)
  return { heading: n === 0 ? "Notes for our meeting" : `More notes for our meeting`, body: [
    `Questions you would like ${c.agent} to answer${c.appt ? ` on ${c.appt}` : ""}:`, "1. ______________________________", "2. ______________________________", "3. ______________________________",
    ...(n === 0 && asks.length ? [`If you have them, bring: ${joinAnd(asks)}.`] : []),
    "Notes: ____________________________________________", "____________________________________________________",
  ].join("\n\n") }
}

/** Render the booklet at a page count a print shop can saddle-stitch (a multiple of 4), padding with useful notes pages. */
async function renderSaddleBooklet(input: BookArtifactInput, f: MeetingKitFacts, brand: ClientPdfBrand, font: Uint8Array | null): Promise<RenderedArtifactPdf> {
  let best: RenderedArtifactPdf | null = null
  for (let extra = 0; extra <= 3; extra++) {
    const r = await renderBookPdf({ ...input, chapters: [...input.chapters, ...Array.from({ length: extra }, (_x, i) => bookletNotesChapter(f, brand, i))] }, { font })
    if (r.pageCount % 4 === 0) return r
    best = best ?? r
  }
  return best!
}

// ─── Content key (what makes a stored piece CURRENT) ────────────────────────────────────────────────────────────────────────

/** PURE: a digest of the exact layout input (image bytes by their own digest) — a stored piece is current iff its key matches. */
function contentKeyOf(piece: string, input: unknown): string {
  const replacer = (_k: string, v: unknown) => (v instanceof Uint8Array ? `sha256:${createHash("sha256").update(v).digest("hex")}` : v instanceof Date ? v.toISOString() : v)
  return createHash("sha256").update(`${piece}|${JSON.stringify(input, replacer)}`).digest("hex")
}

// ─── Authority: ONE path — 157D's authorizeArtifactActor (principal → marketing approval rule → 157B's grant) ────────────────
// The kit's grant kind is `meeting_kit` (lib/kernel/approval-authority.ts AGENT_GRANT_DOCUMENT_KINDS): it carries the agent's
// private CMA and net sheet, so a grant that names only social posts — or only the presentation — never admits it.
export const MEETING_KIT_GRANT_KIND = "meeting_kit" as const
/** The registered manager that prepares the kit autonomously at the checkpoint (lib/kernel/manager-registry.ts). */
export const MEETING_KIT_MANAGER = "listing_concierge" as const

// ─── Assemble ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface MeetingKitDeps {
  client?: Db
  now?: Date
  font?: Uint8Array | null
  host?: ProduceArtifactDeps["host"]
  authorize?: ArtifactAuthorizer
  brandResolver?: (svc: Db, brokerageId: string, agentUserId: string) => Promise<ClientPdfBrand>
  voice?: VoiceReader
  /** The booklet's tracked QR (default: lib/marketing/tracked-qr.ts resolveArtifactQrSlot, print_footer, the agent's public page). */
  qrResolver?: (svc: Db, a: { brokerageId: string; presentationId: string; destinationUrl: string; creatorUserId: string; contactId: string | null }) => Promise<{ ok: true; qrCodeId: string; slug: string; scanUrl: string; targetUrl: string } | { ok: false; reason: string }>
  /** The existing fair-housing gate over the booklet's words (default scanPublicCopy). */
  scan?: (text: string, brokerageName: string | null) => Promise<{ ok: boolean; findings: Array<{ phrase: string; fix: string }> }>
  origin?: string
  /** WAVE 158 (158H): the seller-intake reader seam (default lane 158E's readSellerIntakeFacts). */
  intake?: KitIntakeReader
}

/**
 * WAVE 158 (158H, owner: "licence is license"; T18): the license line every footer prints, spelled "License #" in full — never
 * "Lic #", never "Licence". The number itself is untouched. PURE.
 * @proofSeam scripts/wave158-h-guard.ts calls kitLicenseLine directly on fixture inputs; production caller in this file: assembleMeetingKit, readMeetingKit, sweepMeetingKitReadiness.
 */
export function kitLicenseLine(line: string | null | undefined): string | null {
  if (!line) return line ?? null
  return line.replace(/\bLicen[cs]e\s*#\s*/gi, "License #").replace(/\bLic\.?\s*#\s*/gi, "License #").replace(/\bLicence\b/gi, "License")
}
/** The `tasks.source` of the kit's one open "we need this evidence" task. Private: syncEvidenceTask below is its only reader and writer. */
const KIT_EVIDENCE_TASK_SOURCE = "meeting_kit_evidence_request"
/** The kit's PDF producer — the only one (T24).
 *  TOMBSTONE (wave 158, integration): `lib/documents/xara-adapter.ts` (158H) was a typed seam for an optional Xara editor that
 *  nothing in the product imported; it answered every request "not contracted" and made no call. A module nothing reaches is
 *  not a capability (wave156-canaries C24 named it). SURVIVOR: this producer renders every piece. The evaluation's five open
 *  questions went to the provider table of docs/operations/WAVE158-OWNER-ACTION-SHEET.md (the Xara row). A Xara integration is
 *  written only after the owner signs partner terms and the real API documents are in hand. */
export const KIT_DOCUMENT_EDITOR = "native_pdf_producer" as const

/**
 * WAVE 158 (158H): below the personalisation threshold the kit asks for the evidence instead of padding — ONE open task per
 * presentation for the agent, updated (never duplicated) as the missing list changes; closed when the threshold is met.
 */
export async function syncEvidenceTask(svc: Db, a: { brokerageId: string; presentationId: string; contactId: string | null; agentId: string | null; address: string; asks: string[]; met: boolean; now: Date; /** WAVE 159 (159D): "presell" = the seller's pre-meeting series went out shorter (the creativity gate in materializePresentationSections) — its own open task, same source, never the kit's. */ surface?: "kit" | "presell" | "box_kit" }): Promise<{ taskId: string | null; action: "created" | "updated" | "closed" | "none"; error: string | null }> {
  const presell = a.surface === "presell"
  const box = a.surface === "box_kit"
  const tag = presell ? `presell_insights:${a.presentationId}` : box ? `box_kit_evidence:${a.presentationId}` : `meeting_kit_evidence:${a.presentationId}`
  const { data: open, error } = await svc.from("tasks").select("id, description").eq("brokerage_id", a.brokerageId).eq("source", KIT_EVIDENCE_TASK_SOURCE).contains("tags", [tag]).in("status", ["pending", "in_progress"]).limit(1)
  if (error) return { taskId: null, action: "none", error: `evidence task unreadable: ${error.message}` }
  const task = ((open ?? []) as Array<{ id: string; description: string | null }>)[0] ?? null
  if (a.met) {
    if (!task) return { taskId: null, action: "none", error: null }
    const { data, error: e } = await svc.from("tasks").update({ status: "completed", completed_at: a.now.toISOString() }).eq("id", task.id).eq("brokerage_id", a.brokerageId).select("id")
    return e ? { taskId: task.id, action: "none", error: e.message } : { taskId: task.id, action: Array.isArray(data) && data.length === 1 ? "closed" : "none", error: null }
  }
  const description = presell
    ? `The seller's pre-meeting video series for ${a.address} is going out as a shorter set because we do not yet know enough about this seller and home to say three different, useful things. Missing: ${a.asks.join("; ")}. Send the seller the intake link or add what you know on the appointment desk — corrected answers rebuild the parts that have not gone out yet.`
    : box
      ? `The seller's printed box kit for ${a.address} leaves these blank to confirm together, because nobody has told us yet: ${a.asks.join("; ")}. Send the seller the intake link or add what you know on the appointment desk — nothing is filled in with a guess, and the pieces are re-rendered from the answers.`
      : `The meeting kit for ${a.address} was printed shorter because it is missing: ${a.asks.join("; ")}. Send the seller the intake link or add what you know on the appointment desk — the kit is re-checked at the next prep run.`
  if (task) {
    if (task.description === description) return { taskId: task.id, action: "none", error: null }
    const { error: e } = await svc.from("tasks").update({ description }).eq("id", task.id).eq("brokerage_id", a.brokerageId)
    return { taskId: task.id, action: e ? "none" : "updated", error: e?.message ?? null }
  }
  const holder = await (await import("@/lib/notifications/brokerage-admins")).taskAssignee(svc, a.brokerageId, { preferred: a.agentId, title: `Seller facts needed — ${a.address}`, body: description, flow: "meeting_kit_evidence_task", entityType: a.contactId ? "contact" : null, entityId: a.contactId })
  if (!holder.agentId) return { taskId: null, action: "none", error: holder.error }
  const { data: ins, error: e } = await svc.from("tasks").insert({ brokerage_id: a.brokerageId, contact_id: a.contactId, assigned_to_agent_id: holder.agentId, assignee_type: "agent", title: presell ? `Pre-meeting series needs the seller's facts — ${a.address}` : box ? `Box kit has blanks to confirm with the seller — ${a.address}` : `Meeting kit needs the seller's facts — ${a.address}`, description, priority: "medium", status: "pending", source: KIT_EVIDENCE_TASK_SOURCE, auto_generated: true, tags: [tag] }).select("id").single()
  return e || !ins ? { taskId: null, action: "none", error: e?.message ?? "no row" } : { taskId: String((ins as { id: string }).id), action: "created", error: null }
}

/** WAVE 158 (158H): the normalised sentences other sellers' kits printed in this workspace in the last 90 days (shape 45). */
async function priorKitDigests(svc: Db, brokerageId: string, contactId: string | null, now: Date): Promise<Set<string>> {
  const out = new Set<string>()
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString()
  const { data, error } = await svc.from("generated_documents").select("contact_id, metadata, created_at").eq("brokerage_id", brokerageId).eq("document_type", "leave_behind_booklet").gte("created_at", since).limit(500)
  if (error) return out
  for (const r of (data ?? []) as Array<Record<string, any>>) {
    if (contactId && r.contact_id === contactId) continue
    for (const d of (r.metadata?.artifact?.detail?.sentence_digests ?? []) as unknown[]) if (typeof d === "string") out.add(d)
  }
  return out
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}
export const resolveMeetingKitBrand: NonNullable<MeetingKitDeps["brandResolver"]> = async (svc, brokerageId, agentUserId) => {
  const { resolvePdfBrand } = await import("@/lib/documents/client-document-producer")
  const raw = await resolvePdfBrand(svc as never, { brokerageId, agentUserId })
  // WAVE 159 (159D — integrator cross-lane from 159L: "apply resolveBrandContext (office tier) for licence lines and team names on
  // every rendered artifact"). The ONE brand cascade decides the License # (agent > office > brokerage) and the team; a cascade that
  // cannot be read leaves the PDF brand as it was, said in the log — never a guessed licence.
  try {
    // The cascade prints a team only when it is NAMED (resolve-brand-context reads teams by teamId), so the agent's own team is
    // read here, tenant-pinned; a refused read is said and the piece prints the brokerage alone — never another tenant's team.
    const { data: ag, error: agErr } = await svc.from("agents").select("team_id").eq("user_id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (agErr) console.error(`[meeting-kit] the agent's team could not be read for ${brokerageId} — no team is printed: ${agErr.message}`)
    const teamId = typeof (ag as { team_id?: unknown } | null)?.team_id === "string" ? String((ag as { team_id: string }).team_id) : null
    const { resolveBrandContext } = await import("@/lib/branding/resolve-brand-context")
    return mergeKitBrand(raw, await resolveBrandContext({ brokerageId, agentUserId, teamId }))
  } catch (e) {
    console.error(`[meeting-kit] the brand cascade could not be read for ${brokerageId} — the brokerage brand is printed: ${e instanceof Error ? e.message : String(e)}`)
    return raw
  }
}

/**
 * WAVE 159 (159D) — PURE. The kit's brand from the PDF brand plus the ONE brand cascade (lib/branding/resolve-brand-context.ts): the
 * cascade's License # line (the responsible licensee — the agent's, else the OFFICE's, else the brokerage's) replaces the PDF
 * resolver's, spelled "License #" by kitLicenseLine at the caller; a team the agent is on is printed beside the brokerage of record
 * ("Team · Brokerage") — the brokerage name is never replaced, it signs the piece.
 */
export function mergeKitBrand(raw: ClientPdfBrand, ctx: { teamName?: string | null; display?: { licenseLine?: string | null; brokerageLicenseLine?: string | null } | null }): ClientPdfBrand {
  const team = typeof ctx.teamName === "string" ? ctx.teamName.trim() : ""
  const said = typeof ctx.display?.licenseLine === "string" && ctx.display.licenseLine.trim() ? ctx.display.licenseLine.trim() : null
  // The cascade writes "FL License # SL0012345"; every kit page has printed "License #SL0012345 (FL)" (and "Brokerage License #…"
  // when the licensee is the office or brokerage) — the cascade CHOOSES the licence, the kit keeps its one spelling of it.
  const m = said ? /^([A-Za-z]{2})\s+License\s*#\s*(.+)$/.exec(said) : null
  const firm = !!said && said === (ctx.display?.brokerageLicenseLine ?? null)
  const lic = m ? `${firm ? "Brokerage " : ""}License #${m[2].trim()} (${m[1].toUpperCase()})` : said
  return {
    ...raw,
    licenseLine: lic ?? raw.licenseLine ?? null,
    brokerageName: team && team.toLowerCase() !== raw.brokerageName.trim().toLowerCase() && !raw.brokerageName.includes(team) ? `${team} · ${raw.brokerageName}` : raw.brokerageName,
  }
}
const defaultQr: NonNullable<MeetingKitDeps["qrResolver"]> = async (svc, a) => {
  const { resolveArtifactQrSlot } = await import("@/lib/marketing/tracked-qr")
  const placed = await resolveArtifactQrSlot({ brokerageId: a.brokerageId, sourceTable: SOURCE_TABLE, sourceId: a.presentationId, slot: "print_footer", destinationUrl: a.destinationUrl, destinationType: "landing_page", purpose: "campaign", creatorUserId: a.creatorUserId, contactId: a.contactId, variant: "leave_behind", size: { sideInches: 1.9 } }, svc as never)
  return placed.status === "placed" ? { ok: true, qrCodeId: placed.qrCodeId, slug: placed.slug, scanUrl: placed.scanUrl, targetUrl: placed.targetUrl } : { ok: false, reason: `${placed.status}: ${placed.reason}` }
}
const defaultScan: NonNullable<MeetingKitDeps["scan"]> = async (text, brokerageName) => {
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const r = await scanPublicCopy(text, "lead_magnet", { brokerageName })
  return { ok: r.ok, findings: r.findings.map((x) => ({ phrase: x.phrase, fix: x.fix })) }
}
export async function agentIdOf(svc: Db, brokerageId: string, userId: string): Promise<string | null> {
  const { data } = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

export interface AssembleInput {
  brokerageId: string
  actorUserId: string
  actorUserType: string | null
  runId?: string | null
  presentationId?: string | null
  pieces?: MeetingKitPiece[]
  booklet?: BookletOptions
  /** Also store the merged print pack (contents + every piece in print order). */
  printPack?: boolean
  /**
   * The AUTONOMOUS checkpoint run (sweepMeetingKitReadiness): the presentation's registered manager prepares it, no person is
   * named. Only the sweep passes it — never a door — and it is admitted only for the presentation's own tenant and booking.
   */
  asManager?: typeof MEETING_KIT_MANAGER | null
}
/**
 * WAVE 159 (round Y, Y1B — handed over by Y1A, G159-N03): THE SELLER'S LATE ANSWER MAKES A NEW DECK VERSION. After a seller-intake
 * answer is recorded, the booking's presentation kit is laid out again from the new facts. The new deck version is UNAPPROVED
 * (produceArtifact never approves), so every chapter built from it holds (getApprovedDeck → awaiting_approval) until a person
 * approves it; the previously approved version keeps serving what was already sent. An unchanged kit is reused (content key),
 * so this is idempotent. Buyer consultations have no seller kit and are skipped. A refused step is returned, never thrown —
 * the answers are already saved and the caller must not report them lost.
 */
export async function reassembleKitAfterSellerIntake(svc: Db, p: { brokerageId: string; contactId: string | null; calendarEventId?: string | null }, deps: MeetingKitDeps = {}): Promise<{ ok: true; presentationIds: string[]; refused: string[] } | { ok: false; error: string }> {
  if (!p.brokerageId || !p.contactId) return { ok: true, presentationIds: [], refused: [] }
  let q = svc.from("listing_presentations").select("id, presentation_type, status, appointment_at").eq("brokerage_id", p.brokerageId).eq("contact_id", p.contactId).neq("status", "abandoned")
  if (p.calendarEventId) q = q.eq("appointment_id", p.calendarEventId)
  const { data, error } = await q
  if (error) return { ok: false, error: `The booking's presentation could not be read (${error.message}).` }
  const { isBuyerConsultationType } = await import("@/lib/listing-presentation/presell-policy")
  const now = (deps.now ?? new Date()).getTime()
  const rows = ((data ?? []) as Array<{ id: string; presentation_type?: string | null; appointment_at?: string | null }>)
    .filter((r) => !isBuyerConsultationType(r.presentation_type) && (!r.appointment_at || Date.parse(r.appointment_at) > now))
  const refused: string[] = []
  const done: string[] = []
  for (const r of rows) {
    const a = await assembleMeetingKit({ brokerageId: p.brokerageId, actorUserId: `manager:${MEETING_KIT_MANAGER}`, actorUserType: null, presentationId: r.id, asManager: MEETING_KIT_MANAGER }, { ...deps, client: svc })
    if (a.ok) done.push(r.id); else refused.push(`${r.id}: ${a.error}`)
  }
  return { ok: true, presentationIds: done, refused }
}

export interface PieceOutcome { piece: MeetingKitPiece | "print_pack"; ok: boolean; state: ArtifactState | "missing" | "refused" | "render_failed"; documentId: string | null; reused: boolean; reason: string | null; missing: string[]; printReady: boolean | null; pageCount: number | null }
export type AssembleResult = { ok: true; presentationId: string; principalUserId: string; pieces: PieceOutcome[] } | { ok: false; error: string }

/**
 * Lay the kit out from what the run stored and record each piece once. Authorizes the actor for the principal BEFORE any private
 * read. A piece that cannot be laid out honestly is reported missing with its reason — the rest are still produced.
 */
export async function assembleMeetingKit(input: AssembleInput, deps: MeetingKitDeps = {}): Promise<AssembleResult> {
  try {
    const svc = await db(deps.client)
    const authorize = deps.authorize ?? authorizeArtifactActor
    const subj = await resolveKitSubject(svc, input)
    if (!subj.ok) return subj
    const manager = input.asManager === MEETING_KIT_MANAGER ? MEETING_KIT_MANAGER : null
    const who = manager
      ? { ok: true as const, basis: `manager ${manager} (appointment checkpoint)`, grant: null }
      : await authorize(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: subj.principalUserId, contactId: subj.presentation.contact_id ?? null, purpose: "prepare", kind: MEETING_KIT_GRANT_KIND, now: deps.now })
    if (!who.ok) return { ok: false, error: who.reason }
    const loaded = await loadMeetingKitFacts(svc, { brokerageId: input.brokerageId, ...subj }, { intake: deps.intake, now: deps.now })
    if (!loaded.ok) return loaded
    const f = loaded.facts
    const rawBrand = await (deps.brandResolver ?? resolveMeetingKitBrand)(svc, input.brokerageId, f.principalUserId)
    const brand: ClientPdfBrand = { ...rawBrand, licenseLine: kitLicenseLine(rawBrand.licenseLine) }
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    const principalAgentId = await agentIdOf(svc, input.brokerageId, f.principalUserId)
    const wanted = new Set<MeetingKitPiece>(input.pieces?.length ? input.pieces.filter((p) => (MEETING_KIT_PIECES as readonly string[]).includes(p)) : MEETING_KIT_PIECES)
    const outcomes: PieceOutcome[] = []
    const renders = new Map<MeetingKitPiece, RenderedArtifactPdf>()
    const presId = String(f.presentation.id)
    const common = { brokerageId: input.brokerageId, source: { table: SOURCE_TABLE, id: presId }, privacyClass: "private_client" as const, principalUserId: f.principalUserId, principalAgentId, preparedBy: input.actorUserId, contactId: f.presentation.contact_id ?? null, audience: "seller",
      // The record carries principal, preparer, grant reference and version exactly as a book or a deck does (157D).
      delegation: who.grant, preparedByManager: manager }

    const produceDoc = async (piece: MeetingKitPiece, build: PieceBuild<PresentationArtifactInput | BookArtifactInput>, render: (i: any) => Promise<RenderedArtifactPdf>, extra: { qr?: ArtifactRecord["qr"]; detail?: Record<string, unknown> } = {}) => {
      if (!build.ok) { outcomes.push({ piece, ok: false, state: "missing", documentId: null, reused: false, reason: build.reason, missing: [], printReady: null, pageCount: null }); return }
      let rendered: RenderedArtifactPdf
      try { rendered = await render(build.input) } catch (e) {
        outcomes.push({ piece, ok: false, state: e instanceof ArtifactRenderRefused ? "refused" : "render_failed", documentId: null, reused: false, reason: (e as Error)?.message ?? String(e), missing: build.missing, printReady: null, pageCount: null }); return
      }
      const key = contentKeyOf(piece, build.input)
      const r = await produceArtifact({ ...common, kind: MEETING_KIT_KIND[piece], title: (build.input as { title: string }).title, purpose: `meeting_kit:${piece}`,
        rights: { sources: build.sources, refused: [] }, qr: extra.qr ?? null,
        detail: { content_key: key, piece, missing: build.missing, presentation_id: presId, run_id: f.runId, prepared_basis: who.basis, page_size: (build.input as { pageSize: string }).pageSize, ...(extra.detail ?? {}) },
        render: async () => rendered }, { client: svc, now: deps.now, host: deps.host })
      if (r.ok) renders.set(piece, rendered)
      outcomes.push(r.ok ? { piece, ok: true, state: r.state, documentId: r.documentId, reused: r.reused, reason: null, missing: build.missing, printReady: r.record.print_ready, pageCount: r.record.page_count } : { piece, ok: false, state: r.state, documentId: null, reused: false, reason: r.error, missing: build.missing, printReady: null, pageCount: null })
    }
    const deck = (i: PresentationArtifactInput) => renderPresentationPdf(i, { font })
    // WAVE 158 (158H) — THE CONSISTENCY CHECK RUNS BEFORE ANY RENDER: a kit whose documents would contradict each other is not
    // printed at all; every piece is refused naming the field to fix (the samples printed two price sets in one kit).
    const consistency = kitConsistencyCheck(f)
    if (!consistency.ok) {
      const reason = `Not printed — the kit would contradict itself: ${consistency.problems.map((x) => `${x.field}: ${x.detail}`).join(" · ")}`
      for (const piece of wanted) outcomes.push({ piece, ok: false, state: "refused", documentId: null, reused: false, reason, missing: consistency.problems.map((x) => x.field), printReady: null, pageCount: null })
      if (input.printPack) outcomes.push({ piece: "print_pack", ok: false, state: "refused", documentId: null, reused: false, reason, missing: [], printReady: null, pageCount: null })
      return { ok: true, presentationId: presId, principalUserId: f.principalUserId, pieces: outcomes }
    }

    if (wanted.has("presentation_deck") && !(num(f.presentation.cma_mid_value)! > 0)) {
      outcomes.push({ piece: "presentation_deck", ok: false, state: "missing", documentId: null, reused: false, reason: DECK_NO_RANGE, missing: ["value range"], printReady: null, pageCount: null })
    } else if (wanted.has("presentation_deck")) {
      const { produceListingPresentationDeck } = await import("@/lib/documents/presentation-deck")
      const closed = f.cma.comps.filter((c) => (c.status ?? "closed") === "closed" && c.saleDate && c.source && c.salePrice != null)
      // WAVE 158 (158H-3): the deck is printed from the SAME snapshot as every other piece — "What you told us" after its cover (it
      // was missing: 157D's deck renders the stored slides and nothing handed it the kit's page), and the recorded days on market
      // printed beside the stored planning figure, each labelled (the deck printed "24" while the kit printed "21").
      const ctxDeck = kitContext(f, brand)
      const domFact = factById(ctxDeck.facts, "cma:dom")
      const domDays = domFact ? Number.parseInt(domFact.value, 10) : NaN
      // WAVE 159 (Y1A, owner §1B/§1C/§1E): the FULL deck — "Your home's story" (every update cited: who said it, when) beside "What
      // you told us", the price-free local market, and the stored description's claims screened against the update facts on file.
      const deckCall = { brokerageId: input.brokerageId, presentationId: presId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, pageSize: "slide_16x9" as const, asManager: manager, channels: f.channels,
        kit: { afterCover: [toldUsSlide(f, brand), homeStorySlide(f, brand)], recordedDaysOnMarket: Number.isFinite(domDays) ? { days: domDays, source: domFact!.sourceLabel } : null, localMarket: sellerSafeMarketFacts(f.cma.comps, f.cma.report).lines, supportedClaims: supportedHomeClaims(f, brand) },
        comps: closed.map((c) => ({ address: c.address, soldDate: shortDateLabel(c.saleDate) ?? c.saleDate!, soldPrice: c.salePrice!, beds: c.beds, baths: c.baths, sqft: c.sqft, source: providerName(c.source) })) }
      const r = await produceListingPresentationDeck(deckCall,
        { client: svc, now: deps.now, authorize, brandResolver: async () => brand, font, host: deps.host, render: async (i, o) => { const x = await renderPresentationPdf(i, o); renders.set("presentation_deck", x); return x } })
      // THE SELLER COPY (owner §1E): the same full deck on its own version line, with no seller figure — what a QR page, clip, email
      // chapter or the box narrates from (getApprovedDeck). It is approved separately, by a person, through the same approval door.
      if (r.ok) {
        const s = await produceListingPresentationDeck({ ...deckCall, audience: "seller_distribution" }, { client: svc, now: deps.now, authorize, brandResolver: async () => brand, font, host: deps.host })
        if (!s.ok) (r.omitted ??= []).push(`the shareable copy of the deck was not produced: ${s.error}`)
      }
      outcomes.push(r.ok ? { piece: "presentation_deck", ok: true, state: r.state, documentId: r.documentId, reused: r.reused, reason: null, missing: r.omitted ?? [], printReady: r.record.print_ready, pageCount: r.record.page_count } : { piece: "presentation_deck", ok: false, state: /no stored slide deck/i.test(r.error) ? "missing" : r.state, documentId: null, reused: false, reason: r.error, missing: [], printReady: null, pageCount: null })
    }
    if (wanted.has("cma_report")) await produceDoc("cma_report", cmaReportInput(f, brand), deck)
    if (wanted.has("net_sheet")) await produceDoc("net_sheet", netSheetInput(f, brand), deck)
    if (wanted.has("marketing_plan")) await produceDoc("marketing_plan", marketingPlanInput(f, brand), deck)
    if (wanted.has("listing_intake")) await produceDoc("listing_intake", intakeInput(f, brand), deck)
    if (wanted.has("leave_behind_booklet")) {
      const src = await readSellerFacingSources(svc, f, { voice: deps.voice })
      let qr: { scanUrl: string; caption: string } | null = null
      let qrRec: ArtifactRecord["qr"] = null
      const qrNote: string[] = []
      // WAVE 159 (Y1A, owner addendum 2026-12-09 §1A): the printed seller piece's tracked QR (the ONE minter, resolveArtifactQrSlot via
      // defaultQr) points to the SAME access-controlled digital pre-listing plan every box piece points to (presell-policy
      // sellerDigitalPacketUrl — the one address). It pointed to the agent's public page. Opening the plan is not identity and not
      // consent: an anonymous scan sees the price-free plan (decideSellerPlanPricing).
      {
        const origin = (deps.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "")
        const { sellerDigitalPacketUrl } = await import("@/lib/listing-presentation/presell-policy")
        const packet = sellerDigitalPacketUrl(origin, presId)
        const q = packet ? await (deps.qrResolver ?? defaultQr)(svc, { brokerageId: input.brokerageId, presentationId: presId, destinationUrl: packet, creatorUserId: f.principalUserId, contactId: f.presentation.contact_id ?? null }) : { ok: false as const, reason: "no site origin is configured" }
        if (q.ok) { qr = { scanUrl: q.scanUrl, caption: `Scan to open your home's plan online — this code is registered to your meeting${f.appointment.at ? ` on ${dateLabel(f.appointment.at, f.appointment.zone)}` : ""}.` }; qrRec = { qr_code_id: q.qrCodeId, slug: q.slug, scan_url: q.scanUrl, target_url: q.targetUrl } }
        else qrNote.push(`QR not printed: ${q.reason}`)
      }
      const approvedDeck = await (async () => {
        const v = await readArtifactVersions(svc, input.brokerageId, "presentation_deck", presId)
        if (!v.ok || !v.rows[0]) return false
        const st = artifactStateOf(v.rows[0].record)
        return (st.state === "approved" || st.state === "delivered") && !st.superseded
      })()
      const now = deps.now ?? new Date()
      const build = bookletInput(f, brand, src, qr, { ...(input.booklet ?? {}), approvedDeck, priorDigests: await priorKitDigests(svc, input.brokerageId, f.presentation.contact_id ?? null, now) })
      if (build.ok && build.verdict) {
        const t = await syncEvidenceTask(svc, { brokerageId: input.brokerageId, presentationId: presId, contactId: f.presentation.contact_id ?? null, agentId: principalAgentId, address: addr(f), asks: build.evidence?.length ? build.evidence : build.verdict.missing, met: build.verdict.met, now })
        if (t.error) build.missing.push(`evidence request not recorded: ${t.error}`)
        ;(build as { task?: unknown }).task = t
      }
      if (build.ok) {
        const words = [build.input.title, build.input.subtitle, build.input.tagline, build.input.introduction, ...build.input.chapters.flatMap((c) => [c.heading, c.body]), build.input.closing].filter(Boolean).join("\n")
        const fh = await (deps.scan ?? defaultScan)(words, brand.brokerageName)
        if (!fh.ok) { outcomes.push({ piece: "leave_behind_booklet", ok: false, state: "refused", documentId: null, reused: false, reason: `Fair-housing review: ${fh.findings.map((x) => `"${x.phrase}" — ${x.fix}`).join("; ")}`, missing: build.missing, printReady: null, pageCount: null }) }
        else {
          const vd = build.verdict!
          await produceDoc("leave_behind_booklet", { ...build, missing: [...build.missing, ...qrNote] }, (i) => renderSaddleBooklet(i, f, brand, font), { qr: qrRec, detail: { voice_version: src.voice.version, market_lines: src.market.lines, includes_pricing: input.booklet?.includeApprovedPricing === true, editor: KIT_DOCUMENT_EDITOR,
            // The personalisation verdict — decided by the deterministic rule under the kit's registered manager — rides the record.
            personalisation: { met: vd.met, facts: vd.facts, recommendations: vd.recommendations, next_steps: vd.nextSteps, refused: vd.refused.length, missing: vd.missing, scanned: vd.scanned, arbiter: vd.arbiter, rule: vd.rule, evidence_task: (build as { task?: { taskId: string | null; action: string } }).task ?? null },
            sentence_digests: vd.digests, consistency: { ok: true, checked: consistency.checked } } })
        }
      } else await produceDoc("leave_behind_booklet", build, async () => { throw new Error("unreachable") })
    }
    if (input.printPack) {
      const parts = MEETING_KIT_PIECES.filter((p) => renders.has(p)).map((p) => ({ piece: p, r: renders.get(p)! }))
      if (parts.length < 2) outcomes.push({ piece: "print_pack", ok: false, state: "missing", documentId: null, reused: false, reason: "A print pack needs at least two rendered pieces from this assembly.", missing: [], printReady: null, pageCount: null })
      else {
        try {
          const merged = await mergePrintPack(parts, brand, f, font)
          const r = await produceArtifact({ ...common, kind: MEETING_PRINT_PACK_KIND, title: `Meeting print pack — ${addr(f)}`, purpose: "meeting_kit:print_pack", rights: { sources: parts.map((p) => MEETING_KIT_LABEL[p.piece]) },
            detail: { content_key: contentKeyOf("print_pack", parts.map((p) => p.r.sha256)), order: merged.order, presentation_id: presId }, render: async () => merged.rendered }, { client: svc, now: deps.now, host: deps.host })
          outcomes.push(r.ok ? { piece: "print_pack", ok: true, state: r.state, documentId: r.documentId, reused: r.reused, reason: null, missing: [], printReady: r.record.print_ready, pageCount: r.record.page_count } : { piece: "print_pack", ok: false, state: r.state, documentId: null, reused: false, reason: r.error, missing: [], printReady: null, pageCount: null })
        } catch (e) { outcomes.push({ piece: "print_pack", ok: false, state: "render_failed", documentId: null, reused: false, reason: (e as Error)?.message ?? String(e), missing: [], printReady: null, pageCount: null }) }
      }
    }
    return { ok: true, presentationId: presId, principalUserId: f.principalUserId, pieces: outcomes }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/**
 * The merged pack: a contents page laid out by 157D's deck renderer (its start pages are the real ones — the contents' own page
 * count is measured first), then every piece's pages COPIED in print order. No page is redrawn. Print-ready only if every part is.
 */
async function mergePrintPack(parts: Array<{ piece: MeetingKitPiece; r: RenderedArtifactPdf }>, brand: ClientPdfBrand, f: MeetingKitFacts, font: Uint8Array | null): Promise<{ rendered: RenderedArtifactPdf; order: Array<{ piece: string; firstPage: number; pages: number }> }> {
  const { PDFDocument } = await import("pdf-lib")
  const contents = async (offset: number) => {
    let at = offset + 1
    const order = parts.map((p) => { const o = { piece: p.piece, firstPage: at, pages: p.r.pageCount }; at += p.r.pageCount; return o })
    const r = await renderPresentationPdf({ title: `Meeting print pack — ${addr(f)}`, brand, pageSize: "letter_landscape", preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), createdAt: created(f),
      slides: [{ layout: "content", title: "Contents — in print order", paragraphs: [`${addr(f)}${f.contactName ? ` — prepared for ${f.contactName}` : ""}.`, PRINT_PACK_NOTE], bullets: order.map((o) => `${MEETING_KIT_LABEL[o.piece as MeetingKitPiece]} — page ${o.firstPage} (${o.pages} page${o.pages === 1 ? "" : "s"})`) }] }, { font })
    return { r, order }
  }
  let c = await contents(1)
  if (c.r.pageCount !== 1) c = await contents(c.r.pageCount)
  const out = await PDFDocument.create({ updateMetadata: false })
  for (const src of [c.r, ...parts.map((p) => p.r)]) {
    const d = await PDFDocument.load(src.bytes, { updateMetadata: false })
    for (const pg of await out.copyPages(d, d.getPageIndices())) out.addPage(pg)
  }
  out.setTitle(printableText(`Meeting print pack — ${addr(f)}`))
  out.setCreationDate(created(f)); out.setModificationDate(created(f))
  const bytes = await out.save({ updateFieldAppearances: false })
  return {
    rendered: { bytes, pageCount: out.getPageCount(), sha256: createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.length, pageSize: { name: "mixed", width: 0, height: 0 },
      fontsEmbedded: [c.r, ...parts.map((p) => p.r)].every((x) => x.fontsEmbedded), toc: c.order.map((o) => ({ title: MEETING_KIT_LABEL[o.piece as MeetingKitPiece], page: o.firstPage })),
      producer: c.r.producer, producerVersion: c.r.producerVersion, imageCredits: parts.flatMap((p) => p.r.imageCredits) },
    order: c.order,
  }
}

// ─── Readiness (from STORED artifacts) ───────────────────────────────────────────────────────────────────────────────────────

export interface PieceReadiness {
  piece: MeetingKitPiece; label: string
  status: "ready" | "approved" | "delivered" | "stale" | "missing" | "cannot_prepare"
  reason: string; documentId: string | null; version: number | null; sha256: string | null; printReady: boolean | null; pageCount: number | null; openRef: string | null
  preparedBy: string | null; approval: ArtifactRecord["approval"]; missingFields: string[]
}
export interface MeetingKitReadiness {
  presentationId: string; principalUserId: string; appointmentAt: string | null; zone: string; zoneSource: string
  checkpoint: { at: string; localDate: string } | null; checkpointPassed: boolean
  complete: boolean; pieces: PieceReadiness[]; missing: string[]
}

/** Readiness from what is ON FILE (and whether it still matches the facts it was laid out from). Authorize before calling. */
async function meetingKitReadinessFromFacts(svc: Db, f: MeetingKitFacts, deps: { now?: Date; brand: ClientPdfBrand }): Promise<MeetingKitReadiness> {
  const presId = String(f.presentation.id)
  const now = deps.now ?? new Date()
  const builders: Partial<Record<MeetingKitPiece, PieceBuild<PresentationArtifactInput>>> = {
    cma_report: cmaReportInput(f, deps.brand), net_sheet: netSheetInput(f, deps.brand), marketing_plan: marketingPlanInput(f, deps.brand), listing_intake: intakeInput(f, deps.brand),
  }
  const pieces: PieceReadiness[] = []
  for (const piece of MEETING_KIT_PIECES) {
    const v = await readArtifactVersions(svc, f.brokerageId, MEETING_KIT_KIND[piece], presId)
    const newest = v.ok ? v.rows.find((r) => !r.record.superseded_by) ?? null : null
    const base: PieceReadiness = { piece, label: MEETING_KIT_LABEL[piece], status: "missing", reason: "", documentId: null, version: null, sha256: null, printReady: null, pageCount: null, openRef: null, preparedBy: null, approval: null, missingFields: [] }
    if (!v.ok) { pieces.push({ ...base, reason: v.error }); continue }
    const build = builders[piece] ?? null
    const cannot = build && !build.ok ? build.reason
      : piece === "presentation_deck" && !(Array.isArray(f.presentation.slide_deck) && f.presentation.slide_deck.length) ? "No slide deck is stored on the presentation — a deck is printed only from stored slides, never from an outline."
      : piece === "presentation_deck" && !(num(f.presentation.cma_mid_value)! > 0) ? DECK_NO_RANGE
      : null
    if (!newest) { pieces.push({ ...base, status: cannot ? "cannot_prepare" : "missing", reason: cannot ?? "Not prepared yet — press Assemble on the appointment desk." }); continue }
    const rec = newest.record
    const st = artifactStateOf(rec)
    const filled: PieceReadiness = { ...base, documentId: newest.id, version: rec.version, sha256: rec.sha256, printReady: rec.print_ready, pageCount: rec.page_count, openRef: String(newest.row.blob_url ?? rec.storage?.ref ?? ""), preparedBy: rec.prepared_by, approval: rec.approval, missingFields: Array.isArray(rec.detail?.missing) ? (rec.detail.missing as string[]) : [] }
    if (st.state === "draft") { pieces.push({ ...filled, status: "missing", reason: "The stored file did not verify — prepare it again." }); continue }
    const stored = String(rec.detail?.content_key ?? "")
    const stale = cannot ? cannot
      : piece === "presentation_deck" ? deckStale(rec, f)
      : build ? (!build.ok ? build.reason : stored && contentKeyOf(piece, build.input) !== stored ? "The facts behind this page changed after it was printed — print it again." : null)
      : null
    if (stale) { pieces.push({ ...filled, status: "stale", reason: stale }); continue }
    pieces.push({ ...filled, status: st.state === "delivered" ? "delivered" : st.state === "approved" ? "approved" : "ready", reason: `${st.reason}; ${printLabel(rec.print_ready)}` })
  }
  const checkpoint = meetingKitCheckpoint(f.appointment.at, f.appointment.zone)
  const notReady = pieces.filter((piece) => piece.status !== "ready" && piece.status !== "approved" && piece.status !== "delivered")
  return {
    presentationId: presId, principalUserId: f.principalUserId, appointmentAt: f.appointment.at, zone: f.appointment.zone, zoneSource: f.appointment.zoneSource,
    checkpoint, checkpointPassed: !!checkpoint && now.getTime() >= Date.parse(checkpoint.at), complete: notReady.length === 0, pieces,
    missing: notReady.map((p) => `${p.label}: ${p.reason}`),
  }
}

/**
 * PURE: the print label the desk shows beside a file — stated on the page where the agent chooses what to print. "print-ready"
 * ONLY when every font is embedded; the renderer draws no art to the edge, so no bleed is needed. @proofSeam
 */
export function printLabel(printReady: boolean | null | undefined): string {
  return printReady ? "print-ready (fonts embedded) · trim-safe: no art runs to the edge — no bleed needed" : "screen edition — the print font is missing, not for print"
}
export const PRINT_PACK_NOTE = "The merged pack mixes page sizes (16:9 slides, landscape Letter and the half-letter booklet) — print it at home or on screen; send the separate files to a print shop."

/** The presentation's CMA moved since the deck was printed → stale. */
function deckStale(rec: ArtifactRecord, f: MeetingKitFacts): string | null {
  const c = (rec.detail?.cma ?? {}) as Record<string, unknown>
  const same = num(c.low) === num(f.presentation.cma_low_value) && num(c.mid) === num(f.presentation.cma_mid_value) && num(c.high) === num(f.presentation.cma_high_value)
  return same ? null : "The presentation's value range changed after this deck was printed — print it again."
}

// ─── The meeting reel (the priced comparable-sales video — the agent's, for the meeting) ─────────────────────────────────────

/**
 * The agent's meeting reel, as the kit shows it. States reuse the playable-video vocabulary (lib/video/playable-video.ts
 * PlayableVideo: ready / in_progress / none) plus `failed` (the render failed or was cancelled) and `unreadable` (the read was
 * refused — never reported as `none`, because "could not look" is not "there is no reel").
 */
export interface MeetingReelView { state: PlayableVideo["state"] | "failed" | "unreadable"; url: string | null; renderId: string | null; reason: string | null }

/**
 * WAVE 158: the reader of the reel lib/listing-presentation/section-render.ts renderMeetingCmaReelForPresentation queues at drip
 * enrollment (remotion_composition_renders, composition CMAReel, entity listing_presentation / the presentation id). TENANT-PINNED
 * on the row's own brokerage_id — the caller's session tenant, resolved before this is called. A finished reel wins over a
 * newer failed one; a reel still rendering wins over an older failure.
 */
async function readMeetingReel(svc: Db, scope: { brokerageId: string; presentationId: string }): Promise<MeetingReelView> {
  const { data, error } = await svc.from("remotion_composition_renders")
    .select("id, render_status, output_url, error_message, created_at")
    .eq("brokerage_id", scope.brokerageId)
    .eq("entity_type", "listing_presentation")
    .eq("entity_id", scope.presentationId)
    .eq("composition_id", "CMAReel") // lib/video/cma-reel-orchestrator.ts CMA_REEL_COMPOSITION_ID (not imported: the app import budget)
    .order("created_at", { ascending: false })
    .limit(10)
  if (error) return { state: "unreadable", url: null, renderId: null, reason: `The meeting reel could not be read (${String(error.message ?? "refused")}).` }
  const rows = (Array.isArray(data) ? data : []) as Array<{ id: string; render_status: string | null; output_url: string | null; error_message: string | null }>
  const done = rows.find((r) => r.render_status === "succeeded" && !!r.output_url)
  if (done) {
    // WAVE 159 (159D, acceptance 43): the meeting reel is hosted PRIVATE (lib/remotion/media-host.ts renderHostBucketForPresentation) —
    // a stored reference is opened through the session-gated document door, never handed out as a bare bucket address.
    const { documentOpenHref, parseDocumentRef } = await import("@/lib/storage/signed-doc-url")
    const raw = String(done.output_url)
    const url = parseDocumentRef(raw) ? documentOpenHref(raw) : raw
    return url ? { state: "ready", url, renderId: done.id, reason: null } : { state: "failed", url: null, renderId: done.id, reason: "The reel finished but its private file could not be opened." }
  }
  const going = rows.find((r) => r.render_status === "queued" || r.render_status === "rendering")
  if (going) return { state: "in_progress", url: null, renderId: going.id, reason: "The reel is being made. It usually takes a few minutes." }
  const bad = rows[0]
  if (bad) return { state: "failed", url: null, renderId: bad.id, reason: bad.render_status === "succeeded" ? "The reel finished but no video file was saved." : `The reel could not be made${bad.error_message ? `: ${bad.error_message}` : "."}` }
  return { state: "none", url: null, renderId: null, reason: "No reel yet. It is made from the comparable sales once a CMA is on file and the pre-meeting messages start." }
}

/** The appointment desk's read: authorize first, then facts, then readiness. */
export async function readMeetingKit(input: { brokerageId: string; actorUserId: string; actorUserType: string | null; runId?: string | null; presentationId?: string | null }, deps: MeetingKitDeps = {}): Promise<{ ok: true; readiness: MeetingKitReadiness; facts: { contactName: string | null; address: string; principalUserId: string }; meetingReel: MeetingReelView } | { ok: false; error: string }> {
  try {
    const svc = await db(deps.client)
    const subj = await resolveKitSubject(svc, input)
    if (!subj.ok) return subj
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: subj.principalUserId, contactId: subj.presentation.contact_id ?? null, purpose: "prepare", kind: MEETING_KIT_GRANT_KIND, now: deps.now })
    if (!who.ok) return { ok: false, error: who.reason }
    const loaded = await loadMeetingKitFacts(svc, { brokerageId: input.brokerageId, ...subj }, { intake: deps.intake, now: deps.now })
    if (!loaded.ok) return loaded
    const rawBrand = await (deps.brandResolver ?? resolveMeetingKitBrand)(svc, input.brokerageId, subj.principalUserId)
    const brand: ClientPdfBrand = { ...rawBrand, licenseLine: kitLicenseLine(rawBrand.licenseLine) }
    const readiness = await meetingKitReadinessFromFacts(svc, loaded.facts, { now: deps.now, brand })
    const meetingReel = await readMeetingReel(svc, { brokerageId: input.brokerageId, presentationId: readiness.presentationId })
    return { ok: true, readiness, facts: { contactName: loaded.facts.contactName, address: addr(loaded.facts), principalUserId: subj.principalUserId }, meetingReel }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

// ─── Approve (distinct from prepare) ─────────────────────────────────────────────────────────────────────────────────────────

const KIT_KINDS: ReadonlySet<string> = new Set([...Object.values(MEETING_KIT_KIND), MEETING_PRINT_PACK_KIND])

/**
 * Approve ONE kit file the approver previewed (bound to its checksum, 157D's approveArtifact). A piece prepared ON THE AGENT'S
 * BEHALF is approved by the agent themselves (D20) — never by the person who prepared it, never by a delegate; the preparer's
 * grant is re-checked through THE one grant resolver, so a revoked delegate's draft is HELD, not approved.
 */
export async function approveMeetingKitPiece(input: { brokerageId: string; documentId: string; approverUserId: string; approverUserType: string | null; expectSha256: string }, deps: { client?: Db; now?: Date; authorize?: ArtifactAuthorizer } = {}): Promise<{ ok: true; state: ArtifactState } | { ok: false; held?: boolean; error: string }> {
  try {
    const svc = await db(deps.client)
    const { data, error } = await svc.from("generated_documents").select("id, document_type, metadata").eq("id", input.documentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `The file could not be read (${error.message}).` }
    if (!data || !KIT_KINDS.has(String(data.document_type))) return { ok: false, error: "That file is not part of a meeting kit in your workspace." }
    const rec = data.metadata?.artifact as ArtifactRecord | undefined
    if (!rec) return { ok: false, error: "That file has no artifact record." }
    if (rec.prepared_by !== rec.principal_user_id && input.approverUserId !== rec.principal_user_id) return { ok: false, error: "This file was prepared on the agent's behalf — the agent approves it themselves." }
    const { approveArtifact } = await import("@/lib/documents/artifact-producer")
    const r = await approveArtifact({ brokerageId: input.brokerageId, documentId: input.documentId, approverUserId: input.approverUserId, approverUserType: input.approverUserType, expectSha256: input.expectSha256 }, { client: svc, now: deps.now, authorize: deps.authorize })
    return r.ok ? { ok: true, state: artifactStateOf(r.record).state } : { ok: false, held: r.held, error: r.error }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

// ─── Handover at the meeting (a recorded delivery) ───────────────────────────────────────────────────────────────────────────

/**
 * The agent hands the APPROVED leave-behind to the seller at the meeting: recorded through 157D's recordArtifactDelivery (the
 * delivering door) — channel presented_in_person, receipt = the appointment's calendar event id, recipient = the seller contact,
 * door "appointment". Refused unless the file is this appointment's own booklet, approved, current and not held.
 */
export async function recordLeaveBehindHandover(input: { brokerageId: string; actorUserId: string; actorUserType: string | null; runId: string; documentId: string }, deps: { client?: Db; now?: Date; authorize?: ArtifactAuthorizer } = {}): Promise<{ ok: true; reused: boolean } | { ok: false; held?: boolean; error: string }> {
  try {
    const svc = await db(deps.client)
    const subj = await resolveKitSubject(svc, { brokerageId: input.brokerageId, runId: input.runId })
    if (!subj.ok) return subj
    const pres = subj.presentation
    if (!pres.contact_id) return { ok: false, error: "The appointment names no seller — there is nobody to record the handover to." }
    if (!pres.appointment_id) return { ok: false, error: "The presentation is not tied to a booked appointment — a handover is recorded against the appointment." }
    const { data, error } = await svc.from("generated_documents").select("id, document_type, metadata").eq("id", input.documentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `The booklet could not be read (${error.message}).` }
    if (!data || data.document_type !== MEETING_KIT_KIND.leave_behind_booklet || String(data.metadata?.source_id ?? "") !== String(pres.id)) return { ok: false, error: "That file is not this appointment's leave-behind booklet." }
    const { recordArtifactDelivery } = await import("@/lib/documents/artifact-producer")
    const r = await recordArtifactDelivery({ brokerageId: input.brokerageId, documentId: input.documentId, channel: "presented_in_person", receipt: String(pres.appointment_id), recipient: `contact:${pres.contact_id}`, actorUserId: input.actorUserId, actorUserType: input.actorUserType, door: "appointment" }, { client: svc, now: deps.now, authorize: deps.authorize })
    return r.ok ? { ok: true, reused: r.reused } : { ok: false, held: r.held, error: r.error }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

// ─── The checkpoint sweep (daily prep cron): AUTONOMOUS production + readiness + one notification ──────────────────────────

export const MEETING_KIT_NOTIFICATION_TYPE = "listing_meeting_kit_incomplete"
/** The prep cron's own lookahead (app/api/cron/listing-presentation-prep PREP_LOOKAHEAD_DAYS is 14) plus a day of slack. */
export const MEETING_KIT_SWEEP_LOOKAHEAD_DAYS = 15

export interface SweepResult { checked: number; assembled: number; pieces_rendered: number; deferred_over_ceiling: number; complete: number; before_checkpoint: number; notified: number; already_notified: number; cancelled: number; errors: string[] }

/**
 * For every upcoming presentation whose booking is live: (1) PRODUCTION RUNS WITHOUT A PERSON — the pieces that are missing or
 * out of date are assembled by the registered manager (listing_concierge; ledger actor = that manager, no person named),
 * from what the run already stored: zero provider calls, idempotent per input version (a ready piece is not re-rendered; a changed
 * CMA or presentation is a new version the old approval no longer covers), at most `maxAssemblies` presentations per tick (the
 * cron passes what is left of its own build ceiling). (2) Readiness is re-read from the stored files. (3) At/after the
 * checkpoint, with something still missing, the assigned agent is notified ONCE. Approval stays the agent's.
 */
export async function sweepMeetingKitReadiness(deps: MeetingKitDeps & { limit?: number; maxAssemblies?: number } = {}): Promise<SweepResult> {
  const out: SweepResult = { checked: 0, assembled: 0, pieces_rendered: 0, deferred_over_ceiling: 0, complete: 0, before_checkpoint: 0, notified: 0, already_notified: 0, cancelled: 0, errors: [] }
  try {
    const svc = await db(deps.client)
    const now = deps.now ?? new Date()
    let budget = Math.max(0, deps.maxAssemblies ?? 25)
    const horizon = new Date(now.getTime() + MEETING_KIT_SWEEP_LOOKAHEAD_DAYS * 86_400_000).toISOString()
    const { data: upcoming, error } = await svc.from("listing_presentations").select("id, brokerage_id, agent_user_id, appointment_at, property_address, status").gte("appointment_at", now.toISOString()).lte("appointment_at", horizon).order("appointment_at", { ascending: true }).limit(deps.limit ?? 200)
    if (error) { out.errors.push(`presentations read refused: ${error.message}`); return out }
    for (const p of (upcoming ?? []) as Array<Record<string, any>>) {
      // listing_presentations.status holds abandoned / converted / draft / presented / ready (its live CHECK). This line read
      // "cancelled", a value the column cannot hold, so it never matched (test:check-vocabulary). A presentation that was given
      // up is `abandoned`; a cancelled MEETING is the appointment's own status, read below.
      if (String(p.status ?? "") === "abandoned") { out.cancelled++; continue }
      // Each presentation is judged inside ITS OWN tenant — the row's brokerage, never another.
      const subj = await resolveKitSubject(svc, { brokerageId: p.brokerage_id, presentationId: p.id })
      if (!subj.ok) { out.errors.push(`${p.id}: ${subj.error}`); continue }
      let loaded = await loadMeetingKitFacts(svc, { brokerageId: p.brokerage_id, ...subj }, { intake: deps.intake, now })
      if (!loaded.ok) { out.errors.push(`${p.id}: ${loaded.error}`); continue }
      if (loaded.facts.appointment.status === "cancelled") { out.cancelled++; continue }
      out.checked++
      const rawBrand = await (deps.brandResolver ?? resolveMeetingKitBrand)(svc, p.brokerage_id, subj.principalUserId)
      const brand: ClientPdfBrand = { ...rawBrand, licenseLine: kitLicenseLine(rawBrand.licenseLine) }
      let r = await meetingKitReadinessFromFacts(svc, loaded.facts, { now, brand })
      const todo = r.pieces.filter((x) => x.status === "missing" || x.status === "stale").map((x) => x.piece)
      if (todo.length) {
        if (budget <= 0) out.deferred_over_ceiling++
        else {
          budget--
          const a = await assembleMeetingKit({ brokerageId: p.brokerage_id, actorUserId: `manager:${MEETING_KIT_MANAGER}`, actorUserType: null, presentationId: p.id, pieces: todo, asManager: MEETING_KIT_MANAGER }, { ...deps, client: svc, now })
          if (!a.ok) out.errors.push(`${p.id}: ${a.error}`)
          else { out.assembled++; out.pieces_rendered += a.pieces.filter((x) => x.ok && !x.reused).length }
          loaded = await loadMeetingKitFacts(svc, { brokerageId: p.brokerage_id, ...subj }, { intake: deps.intake, now })
          if (!loaded.ok) { out.errors.push(`${p.id}: ${loaded.error}`); continue }
          r = await meetingKitReadinessFromFacts(svc, loaded.facts, { now, brand })
        }
      }
      if (r.complete) { out.complete++; continue }
      if (!r.checkpointPassed || !r.checkpoint) { out.before_checkpoint++; continue }
      const since = new Date(Date.parse(r.checkpoint.at) - 86_400_000).toISOString()
      const prior = await svc.from("notifications").select("id").eq("user_id", subj.principalUserId).eq("type", MEETING_KIT_NOTIFICATION_TYPE).eq("entity_id", p.id).gte("created_at", since).limit(1)
      if (prior.error) { out.errors.push(`${p.id}: notification dedupe read refused (${prior.error.message}) — not sent twice`); continue }
      if ((prior.data ?? []).length) { out.already_notified++; continue }
      const { error: insErr } = await svc.from("notifications").insert({
        user_id: subj.principalUserId, brokerage_id: p.brokerage_id, type: MEETING_KIT_NOTIFICATION_TYPE, priority: "high", channel: "in_app", entity_type: "listing_presentation", entity_id: p.id,
        title: `Meeting kit not ready for ${p.property_address ?? "your listing appointment"}`,
        body: `Your appointment is ${dateLabel(r.appointmentAt, r.zone)}. Not ready: ${r.missing.slice(0, 6).join(" · ")}. Open the appointment desk to review the kit.`,
        created_at: now.toISOString(),
      })
      if (insErr) out.errors.push(`${p.id}: notification refused (${insErr.message})`)
      else out.notified++
    }
  } catch (e) {
    out.errors.push((e as Error)?.message ?? String(e))
  }
  return out
}
