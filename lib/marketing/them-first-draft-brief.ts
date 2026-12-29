// lib/marketing/them-first-draft-brief.ts
//
// WAVE 153 (lane 153R — owner B11 "audit and fix any partials in marketing capability census"): THE PERSONA / THEM-FIRST HOP
// that four census rows lacked (broadcast email, social, books, sequences). The recipient's persona is read BEFORE the first
// draft and turned into the writer's them-first brief — through the EXISTING persona reader, never a second persona system:
//
//   · the vocabulary is the live CRM persona CHECK (contacts.contact_persona / leads.persona / marketing_campaigns.audience_personas
//     — scripts/check-vocabularies.ts), the SAME values the direct-mail and newsletter rows already read;
//   · the them-first arc is the authored library, reached ONLY through its one CRM bridge
//     (lib/them-first/empathy-library.ts empathyGuidanceForCrmPersona), which returns null rather than a wrong persona's script;
//   · the sender's brand voice is NOT built here — each door keeps leading with its own loadSenderVoiceBrief; this brief is the
//     READER's half and is placed after it.
//
// THE RULE THIS FILE ENFORCES: an unreadable, absent, mixed or un-authored persona produces a GENERIC-SAFE brief — write to any
// reader, assume no situation — and NEVER a guessed persona. (The social draft path used to hand the compliance gate a
// hard-coded `persona: "first_time"` for every public post; that guess is what complianceGatePersona replaces.)
//
// PURE except readRecipientPersona, which takes the caller's client (tenant-pinned, error READ — CLAUDE.md §3).

import type { Persona } from "@/lib/kernel/types"
import { empathyGuidanceForCrmPersona } from "@/lib/them-first/empathy-library"
import { detectFairHousingViolations } from "@/lib/compliance-rules/fair-housing-patterns"
import { EXCLUDED_TOPIC_RULES } from "@/lib/content-intel/local-intel"

export type ThemFirstDraftBrief =
  | {
      basis: "persona"
      /** the CRM persona value the brief was written for (a member of the live persona CHECK) */
      persona: Persona
      /** the authored them-first arc it resolved to (empathy-library id) */
      libraryPersonaId: string
      /** the reader's concerns, as exemplars of THEIR worries — never facts about this reader */
      concerns: string[]
      source: string
    }
  | {
      basis: "generic_safe"
      persona: null
      /** why no persona conditioned the draft — always stated */
      reason: string
      source: string
    }

export interface ThemFirstBriefInput {
  /** The recipient persona value(s) as read: one recipient, or a campaign's audience_personas. */
  personas: ReadonlyArray<string | null | undefined> | string | null | undefined
  /** buyer / seller side when known (picks the side's authored arc); anything else reads as unknown. */
  side?: string | null
  /** The persona read was refused — the brief says so and stays generic-safe. */
  readError?: string | null
  /** Where the persona came from (recorded on the brief). */
  source?: string
}

const MAX_CONCERNS = 3

/** PURE — the them-first brief for this reader. Never guesses: anything short of ONE authored persona is generic-safe. */
export function themFirstDraftBrief(input: ThemFirstBriefInput): ThemFirstDraftBrief {
  const source = input.source ?? "unspecified"
  const generic = (reason: string): ThemFirstDraftBrief => ({ basis: "generic_safe", persona: null, reason, source })
  if (input.readError) return generic(`the recipient persona could not be read (${input.readError}) — written for any reader, no persona assumed`)
  const raw = typeof input.personas === "string" || input.personas == null ? [input.personas] : [...input.personas]
  const distinct = [...new Set(raw.map((p) => (typeof p === "string" ? p.trim().toLowerCase() : "")).filter(Boolean))]
  if (distinct.length === 0) return generic("no recipient persona is on record — written for any reader, no persona assumed")
  if (distinct.length > 1) return generic(`the audience spans ${distinct.length} personas (${distinct.slice(0, 4).join(", ")}) — one persona's arc would mis-address the rest`)
  const persona = distinct[0]
  const side = input.side === "seller" ? "seller" : input.side === "buyer" ? "buyer" : null
  const guidance = empathyGuidanceForCrmPersona(persona, side)
  if (!guidance) return generic(`no authored them-first arc exists for persona '${persona}' — written for any reader rather than borrowing another persona's`)
  return {
    basis: "persona",
    persona: persona as Persona,
    libraryPersonaId: guidance.libraryPersonaId,
    concerns: guidance.painPoints.map((p) => p.pain).filter((s) => typeof s === "string" && s.trim()).slice(0, MAX_CONCERNS),
    source,
  }
}

/** PURE — the brief as writer instructions (placed AFTER the sender's voice brief, BEFORE the task). */
export function renderThemFirstDraftBrief(b: ThemFirstDraftBrief): string {
  const frame = "THEM FIRST: open on the reader's situation and what they want to understand, then trust, then genuine value, then one low-pressure next step — the reader before the agent."
  const fh = "Never name, imply or target a protected characteristic (fair housing); speak to the situation, never to who the reader is."
  if (b.basis === "generic_safe") {
    return [`READER: not known (${b.reason}).`, frame, "Assume no life event, persona or situation — write so any reader of this piece is well served.", fh].join("\n")
  }
  return [
    `READER: written for the '${b.persona}' situation (them-first arc '${b.libraryPersonaId}').`,
    frame,
    b.concerns.length ? `What people in this situation commonly worry about (their concerns as exemplars — never claims about this reader, never quoted):\n${b.concerns.map((c) => `- ${c}`).join("\n")}` : "",
    fh,
  ].filter(Boolean).join("\n")
}

/** PURE — the persona the compliance / brand-voice gate is told: the resolved one, else "other" — never a guessed situation. */
export function complianceGatePersona(b: ThemFirstDraftBrief): Persona {
  return b.basis === "persona" ? b.persona : "other"
}

/** PURE — the audit record a door stores beside its draft (what conditioned it, or why nothing did). */
export function themFirstBasisRecord(b: ThemFirstDraftBrief): Record<string, string | null> {
  return b.basis === "persona"
    ? { persona_basis: "persona", persona: b.persona, them_first_arc: b.libraryPersonaId, persona_source: b.source }
    : { persona_basis: "generic_safe", persona: null, persona_reason: b.reason, persona_source: b.source }
}

type PersonaDb = { from: (table: string) => any }

/**
 * Read ONE recipient's persona — contacts.contact_persona or leads.persona — pinned to the tenant. Never throws; a refused read
 * comes back as readError (and the caller writes generic-safe), a foreign / missing row as persona null. Never a guess.
 */
export async function readRecipientPersona(
  db: PersonaDb,
  input: { brokerageId: string; subject: { type: "contact" | "lead"; id: string } | null },
): Promise<{ persona: string | null; side: "buyer" | "seller" | null; readError: string | null }> {
  if (!input.subject || !input.brokerageId) return { persona: null, side: null, readError: null }
  try {
    const isContact = input.subject.type === "contact"
    const { data, error } = await db
      .from(isContact ? "contacts" : "leads")
      .select(isContact ? "contact_persona, contact_type" : "persona")
      .eq("id", input.subject.id).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { persona: null, side: null, readError: String(error.message ?? "refused") }
    const row = (data ?? null) as { contact_persona?: string | null; contact_type?: string | null; persona?: string | null } | null
    const persona = (isContact ? row?.contact_persona : row?.persona) ?? null
    const t = row?.contact_type ?? null
    return { persona: typeof persona === "string" && persona.trim() ? persona.trim() : null, side: t === "seller" ? "seller" : t === "buyer" ? "buyer" : null, readError: null }
  } catch (e) {
    return { persona: null, side: null, readError: (e as Error)?.message ?? String(e) }
  }
}

// ── WAVE 159 (lane 159G) — FOUR ORIGINAL "THEM FIRST" TOPIC TREATMENTS, EACH WITH EVIDENCE SLOTS ──────────────────────────
// Directive: "Original 'them first' treatments … Each output includes real local evidence, practical next step, source
// provenance and fair-housing review." THEM FIRST here is the same rule as above — the reader's question leads, never the
// agent — applied to a public topic instead of one recipient, so the basis is always generic-safe (no persona is assumed).
// A treatment is a STRUCTURE with slots, never a finished claim: a required slot without a sourced fact leaves the treatment
// NEEDS EVIDENCE (nothing is invented to fill it); a slot naming a person is refused; the composed text runs the ONE fair-housing
// pattern list (lib/compliance-rules/fair-housing-patterns.ts) and the ONE steering list (lib/content-intel/local-intel.ts
// EXCLUDED_TOPIC_RULES). Directive §5 / CLAUDE.md §5: warnings pass through; only a HIGH fair-housing match holds the treatment
// for a person. Sample treatments shown without real evidence are labelled SIMULATED.

export type TreatmentRights = "licensed" | "own_content" | "public_read_reworded" | "public_citation" | "first_party"
export interface TreatmentEvidence { fact: string; sourceName: string; sourceUrl?: string | null; observedAt: string; rights: TreatmentRights }
interface TreatmentSlot { key: string; label: string; required: boolean }
interface TreatmentTemplate { key: string; title: string; publicQuestion: string; audience: string; angle: string; slots: TreatmentSlot[]; nextStep: string; formats: string[]; guardrail: string }

export const THEM_FIRST_TOPIC_TREATMENTS: ReadonlyArray<TreatmentTemplate> = Object.freeze([
  { key: "roof_permit_selling", title: "What this new roof permit means when selling in {county}", publicQuestion: "I replaced my roof — what does the permit change when I sell?",
    audience: "homeowners thinking about selling", angle: "Walk a seller through what a closed roof permit proves to a buyer, an inspector and an insurer — and what an open one can delay.",
    slots: [{ key: "permit_rule", label: "The county's roof permit rule or recent change (with its official source)", required: true }, { key: "inspection_insurance", label: "What inspectors or insurers ask to see (permit close-out, wind mitigation)", required: true }, { key: "local_count", label: "Recent public permit counts for the area", required: false }],
    nextStep: "Find the permit number and final-inspection date before listing, so it can go in the disclosure packet.", formats: ["Seller pre-listing chapter", "Short video", "Newsletter section"], guardrail: "the permit process only — never a named homeowner, never an address" },
  { key: "pcs_timeline_listing", title: "Could a PCS timeline change when to list? (general community guidance)", publicQuestion: "When orders arrive, how far ahead should a family plan a home sale?",
    audience: "military families and anyone with a fixed move date", angle: "General planning guidance for a fixed report date: count back from it using the local market's own pace.",
    slots: [{ key: "local_market_pace", label: "Local days on market or months of supply (with date and source)", required: true }, { key: "official_relocation_guidance", label: "Official relocation guidance (the installation housing office or Military OneSource) — general, about no one", required: true }],
    nextStep: "Count back from the report date with today's local days on market, then talk with the installation housing office about timing.", formats: ["Printable local guide", "Avatar explainer video", "Blog answer"], guardrail: "general community guidance — never an inference about a named service member, a unit or anyone's orders" },
  { key: "local_event_traffic", title: "Which local event could affect weekend parking or open-house traffic?", publicQuestion: "Is anything happening nearby that will make this weekend's open house hard to reach?",
    audience: "sellers planning an open house and buyers touring", angle: "A verified local event, what it does to parking and traffic, and how to plan the open house around it.",
    slots: [{ key: "event_fact", label: "The verified event — name, date, place and its official source", required: true }, { key: "parking_notice", label: "The city's parking or road-closure notice", required: false }],
    nextStep: "Check the event calendar before setting the open-house date; plan signs, parking and the start time around it.", formats: ["Newsletter section", "Social post", "Agent task"], guardrail: "the event and its logistics only — never who attends or lives nearby" },
  { key: "net_proceeds_difference", title: "Why two similar houses net different proceeds in {county}", publicQuestion: "Two houses sold for about the same price — why did one seller walk away with more?",
    audience: "homeowners thinking about selling", angle: "The general factors that move a seller's net — payoff, concessions, prorated taxes and county costs — with this county's rules.",
    slots: [{ key: "county_cost_rule", label: "The county or state transfer-tax / recording-fee rule (with its source)", required: true }, { key: "net_factor", label: "A general factor that changes the net (payoff, concessions, prorated taxes) with its source", required: true }],
    nextStep: "Ask for an estimated net sheet that uses your own payoff and this county's rules before choosing a list price.", formats: ["Seller pre-listing chapter", "Printable local guide", "Podcast segment"], guardrail: "general factors only — never another seller's figures, never a home's value" },
] as TreatmentTemplate[])

export interface ComposedThemFirstTreatment {
  key: string; title: string; publicQuestion: string; audience: string; angle: string
  evidence: Array<{ slot: string; label: string; fact: string; source: { name: string; url: string | null; observedAt: string; rights: TreatmentRights } }>
  missing: string[]; nextStep: string; formats: string[]; guardrail: string
  provenance: string[]
  fairHousing: { reviewed: true; high: string[]; warnings: string[] }
  status: "ready_for_draft" | "needs_evidence" | "held_for_review"
  statusLabel: string
  basis: "generic_safe"
  simulated: boolean
}

const TREATMENT_RIGHTS = new Set<string>(["licensed", "own_content", "public_read_reworded", "public_citation", "first_party"])
/** A person in a slot: an email, a phone number, a profile link, or a service member by rank and name. */
const SLOT_PERSON_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b|facebook\.com\/|nextdoor\.com\/profile|linkedin\.com\/in\/|\b(?:Sgt|SSgt|MSgt|Cpl|Lt|Capt|Maj|Col|Gen|PFC|Spc|Pvt|Airman|Seaman|Petty Officer|Ensign)\.?\s+[A-Z][a-z]+/

/**
 * PURE — compose one treatment from its template and the evidence a caller holds. Never invents a fact: a missing or unsourced
 * required slot is named in `missing` and the treatment is NEEDS EVIDENCE; a HIGH fair-housing or steering match holds it for a
 * person; medium / low matches travel with it as warnings. null = no such treatment.
 */
export function composeThemFirstTreatment(key: string, input: { county?: string | null; evidence?: Readonly<Record<string, TreatmentEvidence | null | undefined>>; simulated?: boolean }): ComposedThemFirstTreatment | null {
  const t = THEM_FIRST_TOPIC_TREATMENTS.find((x) => x.key === key)
  if (!t) return null
  const missing: string[] = []
  const county = String(input.county ?? "").trim()
  if (t.title.includes("{county}") && !county) missing.push("the county name")
  const title = t.title.replace("{county}", county || "your county")
  const evidence: ComposedThemFirstTreatment["evidence"] = []
  for (const slot of t.slots) {
    const e = input.evidence?.[slot.key]
    const sourced = !!e && String(e.fact ?? "").trim().length >= 8 && String(e.sourceName ?? "").trim().length >= 2 && Number.isFinite(Date.parse(String(e.observedAt ?? ""))) && TREATMENT_RIGHTS.has(String(e.rights))
    if (e && sourced && SLOT_PERSON_RE.test(`${e.fact} ${e.sourceUrl ?? ""}`)) { missing.push(`${slot.label} — refused: it names a person`); continue }
    if (!e || !sourced) { if (slot.required) missing.push(slot.label); continue }
    evidence.push({ slot: slot.key, label: slot.label, fact: e.fact.trim().slice(0, 400), source: { name: e.sourceName.trim(), url: e.sourceUrl ?? null, observedAt: new Date(Date.parse(e.observedAt)).toISOString(), rights: e.rights } })
  }
  const text = [title, t.publicQuestion, t.angle, t.nextStep, ...evidence.map((x) => x.fact)].join("\n")
  const fh = detectFairHousingViolations(text)
  const steering = EXCLUDED_TOPIC_RULES.filter((r) => r.pattern.test(text)).map((r) => `steering: ${r.reason}`)
  const high = [...fh.filter((p) => p.severity === "high").map((p) => p.phrase), ...steering]
  const warnings = fh.filter((p) => p.severity !== "high").map((p) => `${p.phrase} — ${p.fix}`)
  const status: ComposedThemFirstTreatment["status"] = high.length ? "held_for_review" : missing.length ? "needs_evidence" : "ready_for_draft"
  const statusLabel = status === "held_for_review" ? "Held for a person's fair-housing review" : status === "needs_evidence" ? `Needs evidence: ${missing.join("; ")}` : "Ready for an original draft"
  return {
    key: t.key, title, publicQuestion: t.publicQuestion, audience: t.audience, angle: t.angle, evidence, missing, nextStep: t.nextStep, formats: [...t.formats], guardrail: t.guardrail,
    provenance: evidence.map((x) => `${x.source.name}${x.source.url ? ` (${x.source.url})` : ""}, observed ${x.source.observedAt.slice(0, 10)}`),
    fairHousing: { reviewed: true, high, warnings }, status, statusLabel, basis: "generic_safe", simulated: !!input.simulated,
  }
}
