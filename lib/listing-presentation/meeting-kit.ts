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
  renderPresentationPdf, renderBookPdf, loadPrintFont, printableText, formatArtifactMoney, ArtifactRenderRefused,
  type ArtifactImage, type BookArtifactInput, type DeckComp, type DeckSlide, type PresentationArtifactInput, type RenderedArtifactPdf,
} from "@/lib/documents/artifact-pdf"
import {
  produceArtifact, readArtifactVersions, artifactStateOf, authorizeArtifactActor,
  type ArtifactAuthorizer, type ArtifactKind, type ArtifactRecord, type ArtifactState, type ProduceArtifactDeps,
} from "@/lib/documents/artifact-producer"
import { commissionOf, commissionBasisOf } from "@/lib/documents/presentation-deck"
import type { ClientPdfBrand } from "@/lib/documents/client-pdf"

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
export const COMMISSION_NOT_ON_FILE = "not on file — scenario"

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
  upgrades: Array<{ description: string; status: string | null }>
  channels: { social: Array<{ platform: string; accountName: string | null }>; idxConnected: boolean; publicSlug: string | null }
  property: { beds: number | null; baths: number | null; sqft: number | null; yearBuilt: number | null; sourceNote: string | null; isEstimate: boolean | null; source: string | null }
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
  const p = await svc.from("listing_presentations").select("id, brokerage_id, agent_user_id, contact_id, appointment_id, appointment_at, property_address, state, cma_low_value, cma_mid_value, cma_high_value, cma_confidence, cma_narrative, net_sheet, marketing_plan, slide_deck, packet_document_id, built_at, created_at, updated_at, status").eq("id", presentationId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (p.error) return { ok: false, error: `The presentation could not be read (${p.error.message}).` }
  if (!p.data) return { ok: false, error: "That presentation is not in your workspace." }
  const principalUserId = str(p.data.agent_user_id) ?? str(run?.agent_user_id)
  if (!principalUserId) return { ok: false, error: "The presentation names no agent — the kit is always attributed to the agent it speaks for." }
  return { ok: true, run, presentation: p.data, principalUserId }
}

/** PURE-ish over the client: every fact the six pieces are laid out from. Call ONLY after the actor was authorized. */
export async function loadMeetingKitFacts(svc: Db, subject: { brokerageId: string; run: Record<string, any> | null; presentation: Record<string, any>; principalUserId: string }): Promise<FactsResult> {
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
  let upgrades: MeetingKitFacts["upgrades"] = []
  const listingId = str(run?.listing_id)
  if (listingId) {
    const u = await svc.from("property_upgrades").select("upgrade_description, status").eq("listing_id", listingId).eq("brokerage_id", brokerageId).limit(40)
    if (u.error) return { ok: false, error: `The recorded upgrades could not be read (${u.error.message}).` }
    upgrades = ((u.data ?? []) as Array<Record<string, any>>).map((x) => ({ description: String(x.upgrade_description ?? ""), status: str(x.status) })).filter((x) => x.description)
  }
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
  const cover = Array.isArray(pres.slide_deck) ? (pres.slide_deck as Array<Record<string, any>>).find((s) => s?.layout === "title" && s?.content?.propertyFacts) : null
  const pf = cover?.content?.propertyFacts ?? {}
  const en = cover?.content?.enrichment ?? null
  return {
    ok: true,
    facts: {
      brokerageId, runId: str(run?.id), presentation: pres, principalUserId, contactName, appointment,
      cma: { report, comps, notes, engineError }, packet, upgrades,
      channels: { social, idxConnected: !!str(bs.data?.idx_api_key), publicSlug: str(ag.data?.public_slug) },
      property: { beds: num(pf.beds), baths: num(pf.baths), sqft: num(pf.sqft), yearBuilt: num(pf.yearBuilt), sourceNote: str(en?.sourceNote), isEstimate: typeof en?.isEstimate === "boolean" ? en.isEstimate : null, source: str(en?.source) },
    },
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

const dateLabel = (iso: string | null | undefined, zone = "UTC"): string | null => {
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

// ─── The net sheet's commission label (printed exactly as the calculator labels it) ──────────────────────────────────────────

/**
 * PURE: the commission basis a stored net-sheet row CARRIES — never one this module infers. A row with no basis on it is
 * printed "not on file — scenario", and a RATE is printed only when the row says it is on file (no percentage is ever derived
 * here by dividing the dollar figure by the price). The field names read are the calculator's (lane 157R.1 owns them). @proofSeam
 */
export function netSheetCommissionLabel(row: Record<string, any>): { label: string; onFile: boolean; ratePct: number | null } {
  const basis = row?.commissionBasis ?? row?.commission_basis ?? row?.commissionSource ?? row?.commission_source ?? row?.basis ?? null
  // Lane 157R.1's calculator vocabulary (lib/calculators/engine.ts AssumptionBasis): `scenario_input` is a figure ENTERED as a
  // labelled scenario because no term is on file; `brokerage_agreement` is the term on file. Printed in its own words.
  if (basis === "scenario_input") return { label: "scenario input, not a contractual term", onFile: false, ratePct: null }
  if (basis === "brokerage_agreement") { const rate = num(row?.commissionRate ?? row?.commission_rate); return { label: "on file: brokerage agreement", onFile: true, ratePct: rate == null ? null : rate <= 1 ? rate * 100 : rate } }
  if (typeof basis === "string" && basis.trim()) {
    const s = basis.trim()
    const scenario = /not on file|scenario|assum|estimate/i.test(s)
    return { label: s, onFile: !scenario && /on file|agreement|contract|profile|signed/i.test(s), ratePct: null }
  }
  if (basis && typeof basis === "object") {
    const label = str(basis.label) ?? str(basis.source) ?? COMMISSION_NOT_ON_FILE
    const onFile = basis.onFile === true || basis.on_file === true || (!/not on file|scenario/i.test(label) && /agreement|contract|profile|on file/i.test(String(basis.source ?? "")))
    const rate = num(basis.rate ?? basis.ratePct ?? basis.rate_pct)
    return { label, onFile, ratePct: onFile && rate != null ? (rate <= 1 ? rate * 100 : rate) : null }
  }
  return { label: COMMISSION_NOT_ON_FILE, onFile: false, ratePct: null }
}

// ─── Channel truth (the marketing plan claims only what is connected; never a purchased ad) ─────────────────────────────────

const SOCIAL_NAMES: Record<string, RegExp> = {
  facebook: /facebook|\bmeta\b/i, instagram: /instagram/i, linkedin: /linkedin/i, tiktok: /tiktok/i, youtube: /youtube/i, x: /\btwitter\b|\bx\.com\b|\bx \(twitter\)/i, pinterest: /pinterest/i, google_business: /google business|google my business|\bgbp\b/i,
}
const AD_WORDS = /\bads?\b|advertis|boost|sponsored|ppc|paid (social|search|campaign)/i

/** PURE: split a plan's named channels into connected / opportunity-only, with the tenant's real connections. @proofSeam */
export function marketingChannelTruth(plan: Record<string, any> | null, channels: MeetingKitFacts["channels"]): { connected: string[]; opportunities: string[]; adsNote: string } {
  const digital = (Array.isArray(plan?.digitalChannels) ? plan!.digitalChannels : []).map(String).filter((x: string) => x.trim())
  const print = new Set<string>((Array.isArray(plan?.printChannels) ? plan!.printChannels : []).map(String).filter((x: string) => x.trim()))
  const connected: string[] = []
  const opportunities: string[] = []
  const platformConnected = (p: string) => channels.social.find((s) => s.platform === p || s.platform.includes(p))
  for (const s of channels.social) connected.push(`${platformName(s.platform)}${s.accountName ? ` (${s.accountName})` : ""} — posts go out only once you approve them`)
  if (channels.idxConnected) connected.push("IDX feed — the listing appears on the brokerage's IDX search once it is active in the MLS")
  if (channels.publicSlug) connected.push("The agent's public web page — the listing and a tracked link point here")
  for (const n of [...digital, ...print]) {
    if (/^mls$/i.test(n.trim())) continue // MLS entry is the agent's own act, stated in the plan's MLS section
    const platform = Object.entries(SOCIAL_NAMES).find(([, re]) => re.test(n))?.[0] ?? null
    const isAd = AD_WORDS.test(n)
    if (platform && platformConnected(platform) && !isAd) continue // already listed as connected
    opportunities.push(`${n}${isAd ? " — an advertising opportunity only: nothing has been purchased"
      : print.has(n) ? " — a printed piece: proposed only; nothing is ordered without your approval and a print / mail budget"
      : platform ? " — not connected in this workspace; not claimed"
      : " — not a connection this workspace verifies; an opportunity, not a promise"}`)
  }
  return { connected, opportunities, adsNote: "No advertising has been purchased for this home. Any paid ad needs your approval and an approved budget before a dollar is spent." }
}
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
const PLATFORM_NAMES: Record<string, string> = { linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", x: "X (Twitter)", twitter: "X (Twitter)", pinterest: "Pinterest", google_business: "Google Business Profile" }
/** PURE: a platform's own spelling (LinkedIn, TikTok, YouTube) — never a naive title case. */
export function platformName(p: string): string { return PLATFORM_NAMES[String(p).toLowerCase()] ?? titleCase(p) }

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

// ─── The pieces as render inputs (PURE: facts → layout input; nothing invented) ─────────────────────────────────────────────

export interface PieceInput<T> { ok: true; input: T; missing: string[]; sources: string[] }
export type PieceBuild<T> = PieceInput<T> | { ok: false; reason: string }

const pd = (f: MeetingKitFacts) => dateLabel(f.presentation.built_at ?? f.presentation.created_at) ?? "date not recorded"
const created = (f: MeetingKitFacts) => new Date(f.presentation.built_at ?? f.presentation.created_at ?? 0)
const addr = (f: MeetingKitFacts) => String(f.presentation.property_address ?? "the home")
/** The street line only ("12 Oak Street"), for a cover subtitle. */
const streetOf = (f: MeetingKitFacts) => addr(f).split(",")[0].trim() || "Your home"
const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/** The detailed, source-backed CMA. Comps print only with a sale date AND a source; missing fields are printed as missing. */
export function cmaReportInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const low = num(f.presentation.cma_low_value), mid = num(f.presentation.cma_mid_value), high = num(f.presentation.cma_high_value)
  const haveRange = low != null && mid != null && high != null && mid > 0
  const missing: string[] = []
  const slides: DeckSlide[] = []
  const facts = [
    f.property.beds != null ? { label: "Beds", value: String(f.property.beds) } : null, f.property.baths != null ? { label: "Baths", value: String(f.property.baths) } : null,
    f.property.sqft != null ? { label: "Sq ft", value: Math.round(f.property.sqft).toLocaleString("en-US") } : null, f.property.yearBuilt != null ? { label: "Built", value: String(f.property.yearBuilt) } : null,
  ].filter((x): x is { label: string; value: string } => !!x)
  slides.push({ layout: "title", title: "Comparative market analysis", subtitle: "For the agent's meeting — private to the seller and the agent", address: addr(f), facts,
    sourceNote: f.property.sourceNote ? `${f.property.sourceNote}${f.property.isEstimate ? " (an estimate — verify before relying on it)" : ""}` : "No licensed property record is on file — verify beds, baths and size at the meeting." })
  if (haveRange) {
    slides.push({ layout: "value-range", title: "Price range and rationale", low: low!, mid: mid!, high: high!, confidencePct: (() => { const c = num(f.presentation.cma_confidence); return c == null ? null : c <= 1 ? c * 100 : c })(),
      narrative: str(f.presentation.cma_narrative) ? `${f.presentation.cma_narrative}\n\nThe range is computed from the adjusted closed sales below; the narrative explains it and adds no figure.` : null })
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
    slides.push({ layout: "content", title: "Each comparable: source, sale date and adjustments", bullets: printable.map((c) => {
      const lines = c.adjustments.length ? c.adjustments.map((a) => `${a.type.replace(/_/g, " ")} ${a.amount >= 0 ? "+" : "-"}${formatArtifactMoney(Math.abs(a.amount))}${a.rationale ? ` (${a.rationale})` : ""}`).join("; ") : "no adjustment recorded"
      return `${c.address} — ${providerName(c.source)}, sold ${dateLabel(c.saleDate) ?? c.saleDate} for ${formatArtifactMoney(c.salePrice)}; ${lines}; adjusted ${c.adjustedPrice != null ? formatArtifactMoney(c.adjustedPrice) : "not recorded"}`
    }) })
  } else {
    missing.push("closed comparable sales")
    slides.push({ layout: "content", title: "Comparable sales — none on file", paragraphs: ["No verified closed comparable sale is on file for this analysis, so none is printed. No comparable has been substituted, estimated or invented."] })
  }
  const others = f.cma.comps.filter((c) => (c.status ?? "closed") !== "closed")
  const recordedCount = num(f.cma.report?.comparable_count)
  const dates = printable.map((c) => c.saleDate!).sort()
  slides.push({ layout: "content", title: "Sources and freshness", bullets: [
    f.cma.report ? `Analysis on file dated ${dateLabel(f.cma.report.created_at) ?? "—"}${f.cma.report.expires_at ? `; it should be refreshed after ${dateLabel(f.cma.report.expires_at)}` : ""}.` : "No CMA report is on file for this appointment.",
    `Closed comparables printed: ${printable.length}${recordedCount != null ? `; the report recorded ${recordedCount}` : ""}${recordedCount != null && recordedCount !== printable.length ? " — the difference is the rows that could not be read back or lacked a sale date or source; nothing was added" : ""}.`,
    ...(dates.length ? [`Sale dates from ${dateLabel(dates[0])} to ${dateLabel(dates[dates.length - 1])}.`] : []),
    ...(excluded.length ? [`Left out (no sale date, price or source on record): ${excluded.map((c) => c.address).join("; ")}.`] : []),
    ...(others.length ? [`Active / pending listings on file (asking prices — market direction only, not in the range): ${others.map((c) => `${c.address} (${c.status ?? "listed"}${c.listPrice != null ? `, ${formatArtifactMoney(c.listPrice)}` : ""})`).join("; ")}.`] : []),
    ...(f.cma.report && num(f.cma.report.avm_baseline_value) != null ? [`Provider automated estimate (a baseline to argue with, never the value above): ${formatArtifactMoney(num(f.cma.report.avm_baseline_value))} from ${f.cma.report.avm_baseline_provider ? providerName(String(f.cma.report.avm_baseline_provider)).replace(/ public-record data$/, "") : "the provider"}.`] : f.cma.report?.avm_baseline_unavailable_reason ? [`Provider automated estimate: not available (${f.cma.report.avm_baseline_unavailable_reason}).`] : []),
    ...f.cma.notes,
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
  if (rows.some((r) => [r.listPrice, r.estimatedCommission, r.estimatedClosingCosts, r.estimatedSellerProceeds].some((v) => num(v) == null))) return { ok: false, reason: "A stored net-sheet row is missing a figure — the sheet is not printed with a gap filled in." }
  if (!(num(f.presentation.cma_mid_value)! > 0) || rows.some((r) => !(num(r.listPrice)! > 0))) return { ok: false, reason: "No verified value range is on file, so the three options cannot be priced — a $0 net sheet is not printed." }
  const missing: string[] = []
  const labels = rows.map(netSheetCommissionLabel)
  const state = String(f.presentation.state ?? "").toUpperCase() || "—"
  // A $0 commission with NO basis on file is "no figure entered", never a commission of $0: 157D's commissionOf hands the table null
  // ("not on file", proceeds said to exclude it), and every itemized line says the net EXCLUDES commission (seen when viewed: "-$0").
  const noCommission = rows.map((r, i) => commissionOf(r) == null && !labels[i].onFile)
  const anyNoCommission = noCommission.some(Boolean)
  const slides: DeckSlide[] = [
    { layout: "title", title: "Seller net sheet — three options", address: addr(f), facts: [{ label: "State", value: state }, { label: "Commission", value: anyNoCommission ? "not on file" : labels.every((l) => l.onFile) ? "on file" : "scenario" }], description: "Estimates from the recorded net sheet. Final figures come from the settlement statement." },
  ]
  // The title says what the totals EXCLUDE and what the commission is (seen on the page: the table alone did not say).
  slides.push(
    { layout: "net-sheet", title: anyNoCommission ? "Est. net — commission not on file; before payoff & prorations" : labels.every((l) => l.onFile) ? "Estimated net — before payoff and prorations" : "Est. net — scenario commission; before payoff & prorations", rows: rows.map((r, i) => ({ label: PRICE_POINT_LABEL[String(r.pricePoint)] ?? String(r.pricePoint ?? "Option"), listPrice: num(r.listPrice)!, commission: commissionOf(r), commissionBasis: commissionBasisOf(r) ?? (commissionOf(r) == null ? null : labels[i].label), closingCosts: num(r.estimatedClosingCosts)!, proceeds: num(r.estimatedSellerProceeds)! })) })
  rows.forEach((r, i) => {
    const l = labels[i]
    const b = (r.breakdown ?? {}) as Record<string, unknown>
    const payoff = num(r.mortgagePayoff ?? r.mortgage_payoff), pror = num(r.prorations ?? r.taxProration ?? r.tax_proration)
    if (payoff == null) missing.push(`mortgage payoff (${PRICE_POINT_LABEL[String(r.pricePoint)] ?? i + 1})`)
    slides.push({ layout: "content", title: `Itemized — ${PRICE_POINT_LABEL[String(r.pricePoint)] ?? `option ${i + 1}`}`, bullets: [
      `List price: ${formatArtifactMoney(num(r.listPrice))}`,
      noCommission[i] ? "Commission: not on file — no figure entered; the net below EXCLUDES commission" : `Commission (${l.label}${l.ratePct != null ? `, ${l.ratePct.toFixed(2).replace(/\.?0+$/, "")}% on file` : ""}): -${formatArtifactMoney(num(r.estimatedCommission))}`,
      ...Object.entries(b).filter(([, v]) => num(v) != null).map(([k, v]) => `${BREAKDOWN_LABEL[k] ?? titleCase(k)}${k === "transferTax" ? ` — ${state}` : ""}: -${formatArtifactMoney(num(v))}`),
      `Estimated closing costs as recorded: -${formatArtifactMoney(num(r.estimatedClosingCosts))}`,
      payoff != null ? `Mortgage payoff: -${formatArtifactMoney(payoff)}` : "Mortgage payoff: not on file — use the lender's payoff statement",
      pror != null ? `Prorations: ${formatArtifactMoney(pror)}` : "Property-tax and HOA prorations: not on file — settled at closing from the tax bill and HOA statement",
      (() => { const ex = [noCommission[i] ? "commission" : null, payoff == null ? "payoff" : null, pror == null ? "prorations" : null].filter((x): x is string => !!x); return `Estimated net proceeds as recorded${ex.length ? ` (before ${joinAnd(ex)})` : ""}: ${formatArtifactMoney(num(r.estimatedSellerProceeds))}` })(),
    ] })
  })
  slides.push({ layout: "content", title: "Jurisdiction facts", bullets: [
    `Property state: ${state}. Forms and settlement roles follow the property's state and the transaction's actual jurisdiction.`,
    "Who pays each closing cost follows local custom and your contract — confirm with the title / escrow company or closing attorney.",
    anyNoCommission ? "Commission: not on file and no scenario figure entered — the net figures above EXCLUDE commission; your listing agreement sets it." : labels.every((x) => x.onFile) ? "Commission: the figures above use the commission on file." : `Commission (${COMMISSION_NOT_ON_FILE}): the commission figures above are a scenario, not a signed agreement — your listing agreement sets the actual commission.`,
  ] })
  return { ok: true, missing, sources: ["The presentation's recorded net sheet (listing_presentations.net_sheet)"], input: { title: `Seller net sheet — ${addr(f)}`, brand, pageSize: "letter_landscape", audienceLine: f.contactName ? `Prepared for ${f.contactName}` : null, preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

/** A SEPARATE plan — every channel claim checked against the tenant's real connections; ads are opportunities only. */
export function marketingPlanInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const plan = (f.presentation.marketing_plan ?? null) as Record<string, any> | null
  if (!plan) return { ok: false, reason: "No marketing plan is stored on the presentation." }
  const truth = marketingChannelTruth(plan, f.channels)
  const proposed = (s: unknown) => (str(s) ? [`${str(s)} (proposed — confirm at the meeting)`] : [])
  const deck = Array.isArray(f.presentation.slide_deck) ? (f.presentation.slide_deck as Array<Record<string, any>>) : []
  const tl = deck.find((s) => s?.layout === "timeline")?.content?.steps
  const steps = (Array.isArray(tl) ? tl : []).map((p: any) => ({ when: String(p?.day ?? p?.when ?? ""), label: String(p?.label ?? "") })).filter((p: { when: string; label: string }) => p.when || p.label)
  const slides: DeckSlide[] = [
    { layout: "title", title: "Marketing plan", subtitle: "What is connected today, what is proposed, and how results are measured", address: addr(f) },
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
      ...(num(plan.predictedDom) != null ? [`Planning assumption: ${num(plan.predictedDom)} days on market (a planning figure, not a promise).`] : []),
    ] },
  ]
  return { ok: true, missing: [], sources: ["The presentation's recorded marketing plan (listing_presentations.marketing_plan)", "The workspace's connected accounts (social_media_accounts, brokerage_settings)"], input: { title: `Marketing plan — ${addr(f)}`, brand, pageSize: "letter_landscape", preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

export const SELLER_QUESTIONNAIRE: readonly string[] = [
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
export function intakeInput(f: MeetingKitFacts, brand: ClientPdfBrand): PieceBuild<PresentationArtifactInput> {
  const verify: string[] = []
  const src = f.property.sourceNote ? `source: ${f.property.sourceNote}${f.property.isEstimate ? ", an ESTIMATE" : ""}` : "no licensed record on file"
  const fmt = (label: string, v: number) => (label.startsWith("Year") ? String(v) : Math.round(v).toLocaleString("en-US"))
  for (const [label, v] of [["Bedrooms", f.property.beds], ["Bathrooms", f.property.baths], ["Living area (sq ft)", f.property.sqft], ["Year built", f.property.yearBuilt]] as const) {
    verify.push(v == null ? `${label}: not on file — ask the seller` : `${label}: ${fmt(label, v)} — ${src}; confirm with the seller`)
  }
  const rep = f.cma.report
  if (rep && num(rep.square_feet) != null && f.property.sqft != null && num(rep.square_feet) !== f.property.sqft) verify.push(`Living area differs: the CMA used ${num(rep.square_feet)} sq ft, the property record says ${f.property.sqft} — resolve before pricing.`)
  const forms = f.packet?.requiredForms ?? []
  const slides: DeckSlide[] = [
    { layout: "title", title: "Listing intake & meeting checklist", address: addr(f) },
    { layout: "content", title: "Seller questionnaire", bullets: SELLER_QUESTIONNAIRE.map((q) => `${q}  Answer: ______________________`) },
    { layout: "content", title: "Property upgrades on file", bullets: f.upgrades.length ? f.upgrades.map((u) => `${u.description}${u.status ? ` (${u.status})` : ""} — seller-reported; described in the CMA narrative, never priced as a dollar adjustment`) : ["None recorded yet — ask the seller what they have improved since buying."] },
    { layout: "content", title: "Facts to verify", bullets: verify },
    { layout: "content", title: "Form packet preview — DRAFT, not executed", paragraphs: [
      f.packet ? `A ${String(f.packet.documentType ?? "listing").replace(/_/g, " ")} packet for ${f.packet.state ?? "this state"} is staged (status: ${String(f.packet.status ?? "draft").replace(/_/g, " ")}). Nothing in it has been signed; it is a preview for review with the seller.` : "No form packet is staged for this appointment yet.",
      "Forms are signed only through the e-signature flow or on the final paper forms; this preview is not an agreement.",
    ], bullets: forms.length ? forms : f.packet ? ["The packet lists no required forms — check the state's form set before the meeting."] : [] },
    { layout: "content", title: "Signing checklist", bullets: forms.length ? forms.map((x) => `[ ] ${x}: reviewed with the seller  [ ] seller signed  [ ] agent signed`) : ["[ ] Confirm the state's listing forms are in the packet before the meeting."] },
  ]
  return { ok: true, missing: f.packet ? [] : ["form packet"], sources: ["Recorded upgrades (property_upgrades)", "The staged packet (documents)", "Property facts as recorded on the presentation"], input: { title: `Listing intake — ${addr(f)}`, brand, pageSize: "letter_landscape", audienceLine: f.contactName ? `For the meeting with ${f.contactName}` : null, preparedDateLabel: pd(f), appointmentLabel: dateLabel(f.appointment.at, f.appointment.zone), slides, createdAt: created(f) } }
}

export const HOME_PREP_TIPS: readonly string[] = [
  "Walk the home the way a buyer will: from the curb, through the front door, room by room. Note the first three things you would fix if you were buying it.",
  "Clear counters, closets and corners. Buyers open doors — half-empty closets read as storage to spare.",
  "Fix what a buyer can see and an inspector will write up: dripping taps, loose handles, burnt-out bulbs, sticking doors.",
  "Let in light. Clean windows, open blinds and match bulb colours room to room.",
  "Gather the paperwork early: utility averages, HOA documents, warranties and receipts for work you have done.",
  "Plan for pets and valuables during showings, and keep one easy routine for leaving the home show-ready.",
]
const PREP_TIMELINE: readonly string[] = [
  "Two weeks before photos: declutter, book any small repairs, and collect your paperwork.",
  "One week before: deep clean, touch up paint, tidy the yard and entry.",
  "Photo day: lights on, blinds open, cars out of the driveway, personal items put away.",
  "Launch week: keep the home show-ready; we confirm every showing with you first.",
  "Under contract: we track every deadline in the contract and tell you what comes next.",
]

export interface BookletOptions {
  /** The agent's EXPLICIT choice to print the APPROVED presentation's pricing pages in the booklet. Default off. */
  includeApprovedPricing?: boolean
  /** Photos the agent supplies — each must carry a recorded right (the renderer refuses any other). */
  photos?: ArtifactImage[]
}

/** The seller's leave-behind: original, on-brand, verified, no private pricing unless the agent explicitly includes it. */
export function bookletInput(f: MeetingKitFacts, brand: ClientPdfBrand, src: SellerFacingSources, qr: { scanUrl: string; caption: string } | null, opts: BookletOptions & { approvedDeck: boolean }): PieceBuild<BookArtifactInput> {
  const agent = brand.agentName ?? brand.brokerageName
  const v = src.voice
  const valueProp = [
    ...(v.tagline ? [v.tagline] : []),
    ...(v.missionStatement ? [v.missionStatement] : []),
    ...(v.keyMessages.length ? [v.keyMessages.join(" ")] : []),
    ...(v.specializations.length || v.areas.length ? [`${agent} works ${v.areas.length ? `in ${v.areas.join(", ")}` : "locally"}${v.specializations.length ? `, with a focus on ${joinAnd(v.specializations)}` : ""}.`] : []),
    `Selling a home is a project with a deadline. ${agent} keeps it on schedule: one plan, clear steps, and a call before anything is decided for you.`,
  ].join("\n\n")
  const truth = marketingChannelTruth((f.presentation.marketing_plan ?? null) as Record<string, any> | null, f.channels)
  const chapters: BookArtifactInput["chapters"] = [
    // A short heading: "What you can expect from <long name>" was cut in the half-letter contents line (seen when viewed).
    { heading: "What you can expect from your agent", body: valueProp, images: opts.photos ?? [] },
    { heading: "Getting your home ready", body: HOME_PREP_TIPS.join("\n\n") },
    { heading: "What is happening near you", body: src.market.lines.length ? `${src.market.lines.join(" ")}\n\nThese are recorded sales near your home, chosen for how closely they match it. Your agent will walk you through what they mean for your price at the meeting.` : "Recent verified sales near your home are not on file yet. Your agent will bring the local sales picture to the meeting rather than print an estimate here." },
    { heading: "How your home will be marketed", body: [...(truth.connected.length ? truth.connected.map((c) => `Connected today: ${c}.`) : ["No marketing channel is connected yet beyond your agent's own MLS entry."]), "Every post, mailing or ad is shown to you before it goes out.", truth.adsNote].join("\n\n") },
    { heading: "Your home-prep timeline", body: PREP_TIMELINE.join("\n\n") },
  ]
  let pricing = false
  if (opts.includeApprovedPricing) {
    if (!opts.approvedDeck) return { ok: false, reason: "The pricing pages can be included only from an APPROVED presentation — approve the presentation first, or print the booklet without them." }
    const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
    chapters.push({ heading: "From our meeting: pricing", body: [
      `The approved presentation's range: ${formatArtifactMoney(num(f.presentation.cma_low_value))} to ${formatArtifactMoney(num(f.presentation.cma_high_value))}, target ${formatArtifactMoney(num(f.presentation.cma_mid_value))}.`,
      ...rows.map((r) => `${PRICE_POINT_LABEL[String(r.pricePoint)] ?? "Option"}: list ${formatArtifactMoney(num(r.listPrice))}, estimated net ${formatArtifactMoney(num(r.estimatedSellerProceeds))} before mortgage payoff and prorations (commission ${netSheetCommissionLabel(r).label}).`),
    ].join("\n\n") })
    pricing = true
  }
  return {
    ok: true, missing: [...(qr ? [] : ["tracked QR (no published public agent page)"]), ...(src.market.lines.length ? [] : ["verified local sales"])],
    sources: [...src.market.sources.map((s) => `Local sales: ${s}`), ...(v.version ? [`Brand voice ${v.version}`] : [])],
    input: {
      // A short title: the full street address on the cover pushed "ready to sell" off the four cover lines (seen when viewed).
      title: "Getting your home ready to sell", subtitle: `${streetOf(f)} · a leave-behind from ${agent}`, tagline: v.tagline, brand, pageSize: "half_letter",
      edition: { version: 1, dateLabel: pd(f), copyrightYear: created(f).getUTCFullYear(), approvalLine: pricing ? "Includes pricing pages from the approved presentation, at the agent's request." : "Contains no private pricing.", createdAt: created(f) },
      introduction: `Thank you for meeting with ${agent}. This booklet is yours to keep: what to expect, how to get the home ready, and how it will be marketed.`,
      chapters, closing: `Questions after the meeting? ${agent} is a call or an email away.${v.signature ? `\n\n${v.signature}` : ""}`,
      cta: null, // the QR's own caption says it — printing both repeated the same sentence (seen when viewed)
      disclaimers: ["General information for the homeowner, not legal, tax or lending advice.", "Market facts are recorded sales from the named source; they are not an appraisal or a valuation of your home."],
      attributions: src.market.sources.map((s) => `Recorded sales: ${s}`), qr,
    },
  }
}

// ─── Content key (what makes a stored piece CURRENT) ────────────────────────────────────────────────────────────────────────

/** PURE: a digest of the exact layout input (image bytes by their own digest) — a stored piece is current iff its key matches. */
export function contentKeyOf(piece: string, input: unknown): string {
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
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}
const defaultBrand: NonNullable<MeetingKitDeps["brandResolver"]> = async (svc, brokerageId, agentUserId) => {
  const { resolvePdfBrand } = await import("@/lib/documents/client-document-producer")
  return resolvePdfBrand(svc as never, { brokerageId, agentUserId })
}
const defaultQr: NonNullable<MeetingKitDeps["qrResolver"]> = async (svc, a) => {
  const { resolveArtifactQrSlot } = await import("@/lib/marketing/tracked-qr")
  const r = await resolveArtifactQrSlot({ brokerageId: a.brokerageId, sourceTable: SOURCE_TABLE, sourceId: a.presentationId, slot: "print_footer", destinationUrl: a.destinationUrl, destinationType: "landing_page", purpose: "campaign", creatorUserId: a.creatorUserId, contactId: a.contactId, variant: "leave_behind", size: { sideInches: 1.9 } }, svc as never)
  return r.status === "placed" ? { ok: true, qrCodeId: r.qrCodeId, slug: r.slug, scanUrl: r.scanUrl, targetUrl: r.targetUrl } : { ok: false, reason: `${r.status}: ${r.reason}` }
}
const defaultScan: NonNullable<MeetingKitDeps["scan"]> = async (text, brokerageName) => {
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const r = await scanPublicCopy(text, "lead_magnet", { brokerageName })
  return { ok: r.ok, findings: r.findings.map((x) => ({ phrase: x.phrase, fix: x.fix })) }
}
async function agentIdOf(svc: Db, brokerageId: string, userId: string): Promise<string | null> {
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
    const loaded = await loadMeetingKitFacts(svc, { brokerageId: input.brokerageId, ...subj })
    if (!loaded.ok) return loaded
    const f = loaded.facts
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, f.principalUserId)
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

    if (wanted.has("presentation_deck") && !(num(f.presentation.cma_mid_value)! > 0)) {
      outcomes.push({ piece: "presentation_deck", ok: false, state: "missing", documentId: null, reused: false, reason: DECK_NO_RANGE, missing: ["value range"], printReady: null, pageCount: null })
    } else if (wanted.has("presentation_deck")) {
      const { produceListingPresentationDeck } = await import("@/lib/documents/presentation-deck")
      const closed = f.cma.comps.filter((c) => (c.status ?? "closed") === "closed" && c.saleDate && c.source && c.salePrice != null)
      const r = await produceListingPresentationDeck({ brokerageId: input.brokerageId, presentationId: presId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, pageSize: "slide_16x9", asManager: manager,
        comps: closed.map((c) => ({ address: c.address, soldDate: shortDateLabel(c.saleDate) ?? c.saleDate!, soldPrice: c.salePrice!, beds: c.beds, baths: c.baths, sqft: c.sqft, source: providerName(c.source) })) },
        { client: svc, now: deps.now, authorize, brandResolver: async () => brand, font, host: deps.host, render: async (i, o) => { const x = await renderPresentationPdf(i, o); renders.set("presentation_deck", x); return x } })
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
      if (f.channels.publicSlug) {
        const origin = (deps.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "")
        const q = origin ? await (deps.qrResolver ?? defaultQr)(svc, { brokerageId: input.brokerageId, presentationId: presId, destinationUrl: `${origin}/p/${f.channels.publicSlug}`, creatorUserId: f.principalUserId, contactId: f.presentation.contact_id ?? null }) : { ok: false as const, reason: "no site origin is configured" }
        if (q.ok) { qr = { scanUrl: q.scanUrl, caption: `Scan to open ${brand.agentName ?? "your agent"}'s page.` }; qrRec = { qr_code_id: q.qrCodeId, slug: q.slug, scan_url: q.scanUrl, target_url: q.targetUrl } }
        else qrNote.push(`QR not printed: ${q.reason}`)
      }
      const approvedDeck = await (async () => {
        const v = await readArtifactVersions(svc, input.brokerageId, "presentation_deck", presId)
        if (!v.ok || !v.rows[0]) return false
        const st = artifactStateOf(v.rows[0].record)
        return (st.state === "approved" || st.state === "delivered") && !st.superseded
      })()
      const build = bookletInput(f, brand, src, qr, { ...(input.booklet ?? {}), approvedDeck })
      if (build.ok) {
        const words = [build.input.title, build.input.subtitle, build.input.tagline, build.input.introduction, ...build.input.chapters.flatMap((c) => [c.heading, c.body]), build.input.closing].filter(Boolean).join("\n")
        const fh = await (deps.scan ?? defaultScan)(words, brand.brokerageName)
        if (!fh.ok) { outcomes.push({ piece: "leave_behind_booklet", ok: false, state: "refused", documentId: null, reused: false, reason: `Fair-housing review: ${fh.findings.map((x) => `"${x.phrase}" — ${x.fix}`).join("; ")}`, missing: build.missing, printReady: null, pageCount: null }) }
        else await produceDoc("leave_behind_booklet", { ...build, missing: [...build.missing, ...qrNote] }, (i) => renderBookPdf(i, { font }), { qr: qrRec, detail: { voice_version: src.voice.version, market_lines: src.market.lines, includes_pricing: input.booklet?.includeApprovedPricing === true } })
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
export async function meetingKitReadinessFromFacts(svc: Db, f: MeetingKitFacts, deps: { now?: Date; brand: ClientPdfBrand }): Promise<MeetingKitReadiness> {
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
  const notReady = pieces.filter((p) => p.status !== "ready" && p.status !== "approved" && p.status !== "delivered")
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

/** The appointment desk's read: authorize first, then facts, then readiness. */
export async function readMeetingKit(input: { brokerageId: string; actorUserId: string; actorUserType: string | null; runId?: string | null; presentationId?: string | null }, deps: MeetingKitDeps = {}): Promise<{ ok: true; readiness: MeetingKitReadiness; facts: { contactName: string | null; address: string; principalUserId: string } } | { ok: false; error: string }> {
  try {
    const svc = await db(deps.client)
    const subj = await resolveKitSubject(svc, input)
    if (!subj.ok) return subj
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: subj.principalUserId, contactId: subj.presentation.contact_id ?? null, purpose: "prepare", kind: MEETING_KIT_GRANT_KIND, now: deps.now })
    if (!who.ok) return { ok: false, error: who.reason }
    const loaded = await loadMeetingKitFacts(svc, { brokerageId: input.brokerageId, ...subj })
    if (!loaded.ok) return loaded
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, subj.principalUserId)
    const readiness = await meetingKitReadinessFromFacts(svc, loaded.facts, { now: deps.now, brand })
    return { ok: true, readiness, facts: { contactName: loaded.facts.contactName, address: addr(loaded.facts), principalUserId: subj.principalUserId } }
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
    const { data, error } = await svc.from("listing_presentations").select("id, brokerage_id, agent_user_id, appointment_at, property_address, status").gte("appointment_at", now.toISOString()).lte("appointment_at", horizon).order("appointment_at", { ascending: true }).limit(deps.limit ?? 200)
    if (error) { out.errors.push(`presentations read refused: ${error.message}`); return out }
    for (const p of (data ?? []) as Array<Record<string, any>>) {
      if (String(p.status ?? "") === "cancelled") { out.cancelled++; continue }
      // Each presentation is judged inside ITS OWN tenant — the row's brokerage, never another.
      const subj = await resolveKitSubject(svc, { brokerageId: p.brokerage_id, presentationId: p.id })
      if (!subj.ok) { out.errors.push(`${p.id}: ${subj.error}`); continue }
      let loaded = await loadMeetingKitFacts(svc, { brokerageId: p.brokerage_id, ...subj })
      if (!loaded.ok) { out.errors.push(`${p.id}: ${loaded.error}`); continue }
      if (loaded.facts.appointment.status === "cancelled") { out.cancelled++; continue }
      out.checked++
      const brand = await (deps.brandResolver ?? defaultBrand)(svc, p.brokerage_id, subj.principalUserId)
      let r = await meetingKitReadinessFromFacts(svc, loaded.facts, { now, brand })
      const todo = r.pieces.filter((x) => x.status === "missing" || x.status === "stale").map((x) => x.piece)
      if (todo.length) {
        if (budget <= 0) out.deferred_over_ceiling++
        else {
          budget--
          const a = await assembleMeetingKit({ brokerageId: p.brokerage_id, actorUserId: `manager:${MEETING_KIT_MANAGER}`, actorUserType: null, presentationId: p.id, pieces: todo, asManager: MEETING_KIT_MANAGER }, { ...deps, client: svc, now })
          if (!a.ok) out.errors.push(`${p.id}: ${a.error}`)
          else { out.assembled++; out.pieces_rendered += a.pieces.filter((x) => x.ok && !x.reused).length }
          loaded = await loadMeetingKitFacts(svc, { brokerageId: p.brokerage_id, ...subj })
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
