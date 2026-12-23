// lib/commission/agreement-terms.ts — EFFECTIVE-DATED AGREEMENT TERMS (wave 143, lane 143C).
//
// Owner ruling (2026-10-23): "The SIGNED contracts for teams and agents are kept on record so agreed
// percentages, fees and residual payouts stay true … Calculations use the agreement applicable to the
// transaction's period — never today's percentage on a historic deal."
//
// WHAT WAS WRONG AT HEAD (measured, 21da8e4e):
//   · agent_commission_profiles is ONE mutable row per agent (UNIQUE agent_id; agent-profile.ts upserts it in
//     place). getDefaultCommissionStructure read it `is_active = true` — whatever it says TODAY — so editing an
//     agent's split rewrote every deal still to be calculated, whatever period the deal belongs to.
//   · stage 08 judged the team's `terms_effective_date`, the agent's negotiated term and the team-member splits
//     against the WALL CLOCK, not the deal's period.
//   · nothing recorded WHICH agreement a calculation applied (commission_calculations.engine_inputs, a live jsonb
//     column, had no engine writer), so "the percentage we paid on" was unprovable after the fact.
//
// SURVIVORS EXTENDED, nothing replaced (CLAUDE.md §1):
//   · agent terms   — agent_commission_profiles stays THE current-terms row every writer already uses. m812 adds
//     the append-only history it never had (agent_commission_profile_versions), written by a DB trigger so EVERY
//     writer (agent-profile.ts, users.ts, provisioning, the SQL editor) is covered with no app change.
//   · team terms    — team_commission_profiles (UNIQUE team_id + effective_date) existed live with no reader and no
//     writer. m812 gives it the missing writer (a trigger on `teams`) and this module its missing reader.
//   · signed record — contract_signatures (commission_agreement / team_agreement, esign_status fully_signed,
//     field_values) is the signed ledger; it is READ here and cited, never copied.
//   · revenue share — agent_relationships.effective_from/to is already dated and judged on close_date
//     (stage 09, wave 107); it is the model this module follows.
//
// THE DATE A DEAL IS JUDGED ON: transactions.close_date — the same date stage 09 and economic-graph already judge
// on. A deal with no close date yet (a preview) falls to estimated_close_date, then contract_date, then today, and
// the SOURCE is returned so the evidence says which one decided. VERIFIED FROM: lib/commission/waterfall/09-revenue-share.ts
// (wave 107 ruling) — no universal legal rule exists: some brokerage agreements bind the split at contract
// ratification instead. That choice is per-brokerage policy; it is recorded under "Still open" in the lane notes,
// not invented here.
//
// PURE where it can be; the two loaders at the bottom take the service client as a parameter and READ every { error }
// (CLAUDE.md §3). The rule functions are module-private on purpose: the only ways in are the loaders, the engine stages
// that call them, and the small pure helpers the product reaches (agreementAsOf, memberInEffectOn, diffTerms) -
// test:agreement-waterfall proves the rules THROUGH the loaders against the in-memory client, so no export exists only
// for a proof (scripts/orphan-export-guard.ts counts those).

//
// WAVE 145 (lane 145C; owner rulings 3/4, 2026-10-27: "the agreement dictates the money structure … an executed change applies
// from its effective date"): the signed agreement of record is now the one IN FORCE BY ITS EFFECTIVE DATE (m858
// contract_signatures.effective_date; the execution date only stands in — SAID — until a finance admin records it), amendments
// included (lib/agreements/agent-agreements.ts agreementInForce). The resolution also says whether the terms in force were
// VERIFIED against that executed agreement (m858 agent_commission_profiles.agreement_signature_id, copied into every m812
// version's terms) — `governance` — and the engine HOLDS a FINAL when the executed paper states a term that disagrees with the
// stored one (lib/commission/engine.ts): a stated contradiction is never posted as money.

import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import type { createServiceClient } from "@/lib/supabase/service"
import type { WaterfallContext } from "./types"
import { agreementInForce, type AgentAgreementRow } from "@/lib/agreements/agent-agreements"

type Svc = ReturnType<typeof createServiceClient>

/** A calendar date as YYYY-MM-DD. Lexicographic comparison is chronological for this shape. */
export type Ymd = string

export type AgreementAsOfSource = "close_date" | "estimated_close_date" | "contract_date" | "today_fallback"

const YMD = /^\d{4}-\d{2}-\d{2}/

function ymdOrNull(v: unknown): Ymd | null {
  return typeof v === "string" && YMD.test(v) ? v.slice(0, 10) : null
}

/** PURE — the date a deal's agreement is judged on, and which column decided. */
export function agreementAsOf(
  txn: { close_date?: unknown; estimated_close_date?: unknown; contract_date?: unknown } | null | undefined,
  today: Ymd,
): { date: Ymd; source: AgreementAsOfSource } {
  const close = ymdOrNull(txn?.close_date)
  if (close) return { date: close, source: "close_date" }
  const est = ymdOrNull(txn?.estimated_close_date)
  if (est) return { date: est, source: "estimated_close_date" }
  const contract = ymdOrNull(txn?.contract_date)
  if (contract) return { date: contract, source: "contract_date" }
  return { date: today, source: "today_fallback" }
}

// ─── Agent terms ────────────────────────────────────────────────────────────

/** One append-only row of agent_commission_profile_versions (m812). `terms` is the profile row minus its identity columns. */
export interface AgentTermsVersion {
  id?: string
  effective_from: Ymd
  terms: Record<string, unknown>
  recorded_at?: string | null
}

/**
 * PURE — the version in force on `asOf`: the latest effective_from <= asOf (ties broken by the later recorded_at).
 * `before_first_version` means the deal predates every recorded version; the EARLIEST one is returned and the caller
 * says so — it is the best knowledge of what applied before history began, and it is never silently the newest.
 */
function pickVersionAsOf<T extends { effective_from: Ymd; recorded_at?: string | null }>(
  rows: ReadonlyArray<T>,
  asOf: Ymd,
): { row: T; basis: "in_effect" | "before_first_version" } | null {
  if (rows.length === 0) return null
  const byRecency = (a: T, b: T) =>
    a.effective_from === b.effective_from
      ? String(b.recorded_at ?? "").localeCompare(String(a.recorded_at ?? ""))
      : b.effective_from.localeCompare(a.effective_from)
  const inEffect = rows.filter((r) => r.effective_from <= asOf).sort(byRecency)
  if (inEffect.length > 0) return { row: inEffect[0], basis: "in_effect" }
  const earliest = [...rows].sort((a, b) => a.effective_from.localeCompare(b.effective_from) || byRecency(b, a))[0]
  return { row: earliest, basis: "before_first_version" }
}

export type AgreementSource = "version" | "version_before_history" | "live_profile" | "none"

export interface AgentTermsResolution {
  /** The profile-shaped terms to price the deal with. null = no agreement terms on record for the period. */
  terms: Record<string, unknown> | null
  source: AgreementSource
  versionId: string | null
  effectiveFrom: Ymd | null
  asOf: Ymd
  asOfSource: AgreementAsOfSource
  /** Everything the resolver noticed — printed, stored in engine_inputs, never silent. */
  findings: string[]
  /** The signed commission_agreement of record on the as-of date (cited, not copied). WAVE 145: in force by its EFFECTIVE date
   *  (m858), amendments included; `effectiveDate` is null while only the execution date is known. */
  signedAgreement: { id: string; fullyExecutedAt: string; documentUrl: string | null; effectiveDate?: string | null; amends?: string | null } | null
  /** Terms the signed form states under a canonical term key that differ from what the engine applied. */
  signedFieldMismatches: Array<{ key: string; signed: number; applied: number }>
  /**
   * WAVE 145 (owner ruling 4) — were the terms in force VERIFIED against the executed agreement in force?
   *   verified               the version's terms name that agreement (m858 agreement_signature_id)
   *   unverified             an executed agreement governs, the terms do not name it (a human must verify them against it)
   *   no_executed_agreement  no executed commission agreement is on record for the date (the brokerage's terms stand alone)
   */
  governance?: "verified" | "unverified" | "no_executed_agreement"
  /** The agreement the terms in force were verified against (null = never verified). */
  termsVerifiedAgainst?: string | null
}

/** Identity / bookkeeping columns that are not terms. */
const PROFILE_IDENTITY_KEYS = ["id", "agent_id", "brokerage_id", "created_at", "effective_date"] as const

/** PURE — a live profile row as a terms object (identity columns removed). */
function termsFromProfileRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row }
  for (const k of PROFILE_IDENTITY_KEYS) delete out[k]
  return out
}

/** The numeric term keys a signed agreement form may state under their canonical (column) name. */
const SIGNED_COMPARABLE_KEYS = [
  "split_percent", "cap_amount", "transaction_fee_value", "desk_fee_value", "technology_fee_value",
  "eo_fee_value", "royalty_value", "referral_value", "residual_value", "team_override_percent",
] as const

function numFromForm(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v !== "string") return null
  const n = Number(v.replace(/[$,%\s]/g, ""))
  return v.trim() !== "" && Number.isFinite(n) ? n : null
}

/**
 * PURE — where the signed agreement's form states a term under a canonical key, compare it with the term the engine
 * applied. Keys the brokerage named differently are NOT interpreted (the form's fields are tenant-defined); this
 * surfaces a disagreement for a human, it never overrides a stored term and never edits a signed document.
 */
function compareSignedFieldsToTerms(
  fieldValues: unknown,
  terms: Record<string, unknown> | null,
): Array<{ key: string; signed: number; applied: number }> {
  if (!terms || !fieldValues || typeof fieldValues !== "object") return []
  const out: Array<{ key: string; signed: number; applied: number }> = []
  for (const key of SIGNED_COMPARABLE_KEYS) {
    if (!(key in (fieldValues as Record<string, unknown>))) continue
    const signed = numFromForm((fieldValues as Record<string, unknown>)[key])
    const applied = numFromForm(terms[key])
    if (signed === null || applied === null) continue
    if (Math.abs(signed - applied) > 0.005) out.push({ key, signed, applied })
  }
  return out
}

type SignedRow = { id: string; esign_status?: string | null; fully_signed_at?: string | null; document_url?: string | null; field_values?: unknown; effective_date?: string | null; amends_contract_signature_id?: string | null; contract_type?: string | null }

/**
 * PURE — the FULLY SIGNED agreement IN FORCE on `asOf` (wave 145: by its recorded EFFECTIVE date — m858 — with the execution date
 * standing in, said, until one is recorded; an executed amendment is in force from its own effective date). The rows are one
 * contract family (the loader filters), so the shared rule in lib/agreements/agent-agreements.ts decides.
 */
function signedAgreementAsOf(
  rows: ReadonlyArray<SignedRow>,
  asOf: Ymd,
): { id: string; fullyExecutedAt: string; documentUrl: string | null; fieldValues: unknown; effectiveDate: string | null; amends: string | null; findings: string[] } | null {
  const usable = rows.filter((r) => typeof r.fully_signed_at === "string")
  const family = Array.from(new Set(usable.map((r) => r.contract_type ?? "commission_agreement")))
  const pick = agreementInForce(usable.map((r) => ({ ...r, contract_type: r.contract_type ?? "commission_agreement", agent_id: null, brokerage_id: null }) as AgentAgreementRow), family, asOf)
  if (!pick) return null
  const r = pick.row as AgentAgreementRow
  return {
    id: r.id, fullyExecutedAt: String(r.fully_signed_at), documentUrl: documentOpenHref(r.document_url), fieldValues: r.field_values,
    effectiveDate: pick.basis === "effective_date" ? pick.from : null, amends: r.amends_contract_signature_id ?? null, findings: pick.findings,
  }
}

/**
 * PURE — resolve an agent's terms for the deal's period.
 * Order: the version in force → (deal predates all history) the earliest version → the live profile (history table
 * unavailable or empty for this agent) → none. An INACTIVE agreement in force prices as no agreement, exactly as the
 * `is_active = true` read did before.
 */
function resolveAgentTerms(input: {
  versions: ReadonlyArray<AgentTermsVersion>
  liveProfile: Record<string, unknown> | null
  versionsAvailable: boolean
  asOf: { date: Ymd; source: AgreementAsOfSource }
  signedRows?: ReadonlyArray<SignedRow>
}): AgentTermsResolution {
  const findings: string[] = []
  const pick = pickVersionAsOf(input.versions, input.asOf.date)
  let terms: Record<string, unknown> | null = null
  let source: AgreementSource = "none"
  let versionId: string | null = null
  let effectiveFrom: Ymd | null = null

  if (pick) {
    terms = pick.row.terms
    source = pick.basis === "in_effect" ? "version" : "version_before_history"
    versionId = pick.row.id ?? null
    effectiveFrom = pick.row.effective_from
    if (pick.basis === "before_first_version") {
      findings.push(`no agreement version was in force on ${input.asOf.date}; the earliest recorded (effective ${pick.row.effective_from}) applies`)
    }
  } else if (input.liveProfile) {
    terms = termsFromProfileRow(input.liveProfile)
    source = "live_profile"
    findings.push(input.versionsAvailable
      ? "no agreement history is recorded for this agent — the live profile applies"
      : "agreement history is unavailable (m812 not applied) — the live profile applies")
  } else {
    findings.push("no commission agreement terms are on record for this agent")
  }

  if (terms && terms.is_active === false) {
    findings.push("the agreement in force is inactive — priced as no agreement")
    terms = null
  }

  const signed = signedAgreementAsOf(input.signedRows ?? [], input.asOf.date)
  if (signed) findings.push(...signed.findings)
  const mismatches = signed ? compareSignedFieldsToTerms(signed.fieldValues, terms) : []
  if (mismatches.length > 0) {
    findings.push(`the signed agreement states ${mismatches.map((m) => `${m.key} ${m.signed}`).join(", ")} but the engine applied ${mismatches.map((m) => `${m.key} ${m.applied}`).join(", ")} — a finance admin must reconcile the profile to the signed document`)
  }

  // WAVE 145 (owner ruling 4): did a human verify the terms in force against the executed agreement in force?
  const verifiedAgainst = terms && typeof terms.agreement_signature_id === "string" ? (terms.agreement_signature_id as string) : null
  const governance: AgentTermsResolution["governance"] = !signed ? "no_executed_agreement" : verifiedAgainst === signed.id ? "verified" : "unverified"
  if (governance === "unverified") {
    findings.push(verifiedAgainst
      ? `the terms in force were verified against agreement ${verifiedAgainst}, but the executed agreement in force on ${input.asOf.date} is ${signed!.id}${signed!.amends ? ` (an amendment of ${signed!.amends})` : ""} — a finance admin verifies the terms against it`
      : `an executed agreement (${signed!.id}) governs on ${input.asOf.date}, but the terms in force were never verified against it — a finance admin verifies them (Financials → Commission agreements)`)
  }

  return {
    terms,
    source,
    versionId,
    effectiveFrom,
    asOf: input.asOf.date,
    asOfSource: input.asOf.source,
    findings,
    signedAgreement: signed ? { id: signed.id, fullyExecutedAt: signed.fullyExecutedAt, documentUrl: signed.documentUrl, effectiveDate: signed.effectiveDate, amends: signed.amends } : null,
    signedFieldMismatches: mismatches,
    governance,
    termsVerifiedAgainst: verifiedAgainst,
  }
}

/**
 * PURE — what changed between two consecutive versions of an agent's terms (the CHANGE HISTORY the owner asks for:
 * "agent split, brokerage split, team leader share, team fees, transaction fees, referral payouts, residual payouts,
 * revenue sharing, other fees, change history"). Keys only in one side count as a change from/to null. Order is stable.
 */
export function diffTerms(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown>,
): Array<{ key: string; from: unknown; to: unknown }> {
  const keys = Array.from(new Set([...Object.keys(prev ?? {}), ...Object.keys(next)])).sort()
  const norm = (v: unknown) => (v === undefined || v === "" ? null : v)
  return keys
    .map((key) => ({ key, from: norm(prev?.[key]), to: norm(next[key]) }))
    .filter((c) => JSON.stringify(c.from) !== JSON.stringify(c.to))
}

// ─── Team terms ─────────────────────────────────────────────────────────────

/** One row of team_commission_profiles (UNIQUE team_id + effective_date) as the trigger on `teams` writes it (m812). */
export interface TeamTermsVersion {
  effective_date: Ymd
  team_split_type?: string | null
  team_split_value?: unknown
  cap_amount?: unknown
  is_active?: boolean | null
  created_at?: string | null
}

export interface TeamTermsResolution {
  splitType: "percent" | "flat"
  splitValue: number
  capAmount: number | null
  source: "version" | "live_team"
  effectiveFrom: Ymd | null
  /** The agent's signed team_agreement of record on the deal's date (contract_signatures; cited, never copied). Wave 145: in
   *  force by its recorded effective date (m858), amendments included. */
  signedAgreement?: { id: string; fullyExecutedAt: string; documentUrl: string | null; effectiveDate?: string | null; amends?: string | null } | null
  /** m812 trigger-written on the governing version row: the team's fee schedule, per-member overrides, and when it was recorded. */
  teamFees?: Record<string, unknown> | null
  memberOverrides?: Record<string, unknown> | null
  recordedAt?: string | null
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * PURE — the TEAM's standing terms for the deal's period, or null when the team has no terms in force that day.
 * Unlike an agent's terms, a team's override stays INERT before its first effective date (the standing rule the
 * stage always had: isAgreementEffective). Versions win; the live `teams` row is the fallback while history is
 * unavailable or empty, judged on the same date.
 */
function resolveTeamTermsAsOf(input: {
  versions: ReadonlyArray<TeamTermsVersion>
  liveTeam: { team_split_type?: unknown; team_split_percent?: unknown; team_split_value?: unknown; cap_amount?: unknown; terms_effective_date?: unknown } | null
  asOf: Ymd
}): TeamTermsResolution | null {
  const active = input.versions
    .filter((v) => v.is_active !== false && v.effective_date <= input.asOf)
    .sort((a, b) => b.effective_date.localeCompare(a.effective_date))
  const v = active[0]
  if (v) {
    return {
      splitType: v.team_split_type === "flat" ? "flat" : "percent",
      splitValue: numOrNull(v.team_split_value) ?? 0,
      capAmount: numOrNull(v.cap_amount),
      source: "version",
      effectiveFrom: v.effective_date,
    }
  }
  if (input.versions.length > 0) return null // history exists and none of it is in force yet: the team's terms start later
  const t = input.liveTeam
  if (!t) return null
  const from = ymdOrNull(t.terms_effective_date)
  if (from && from > input.asOf) return null
  const splitType = t.team_split_type === "flat" ? "flat" : "percent"
  return {
    splitType,
    splitValue: (splitType === "flat" ? numOrNull(t.team_split_value) : numOrNull(t.team_split_percent)) ?? 0,
    capAmount: numOrNull(t.cap_amount),
    source: "live_team",
    effectiveFrom: from,
  }
}

/**
 * PURE — is a team_members row part of the team on `asOf`? A dated row is judged on its window (so a member who has
 * since left still counts on a deal from their period, and one who has not yet started does not); an undated row
 * keeps the is_active reading it always had.
 */
export function memberInEffectOn(
  m: { effective_from?: unknown; effective_to?: unknown; is_active?: unknown },
  asOf: Ymd,
): boolean {
  const from = ymdOrNull(m.effective_from)
  const to = ymdOrNull(m.effective_to)
  if (!from && !to) return m.is_active !== false
  if (from && from > asOf) return false
  if (to && to < asOf) return false
  return true
}

// ─── Loaders (service client passed in; every { error } read) ────────────────

/** A missing history table / column (migration not yet applied) — the one refusal that degrades to the live row, SAID. */
export function isHistoryUnavailable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const m = String(error.message ?? "").toLowerCase()
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "42703" || error.code === "PGRST204" ||
    m.includes("does not exist") || m.includes("schema cache")
}

/** The agent's agreement for the deal's period: versions + live profile + the signed record, resolved by the pure rule. */
export async function loadAgentAgreementAsOf(
  svc: Svc,
  args: { brokerageId: string; agentId: string; asOf: { date: Ymd; source: AgreementAsOfSource } },
): Promise<AgentTermsResolution> {
  const [versionsRes, liveRes, signedRes] = await Promise.all([
    svc.from("agent_commission_profile_versions")
      .select("id, effective_from, terms, recorded_at")
      .eq("agent_id", args.agentId)
      .eq("brokerage_id", args.brokerageId),
    svc.from("agent_commission_profiles")
      .select("*")
      .eq("agent_id", args.agentId)
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle(),
    // select("*"): m858's effective_date / amends_contract_signature_id arrive when applied and are simply absent before —
    // naming them would turn "not applied yet" into a refused read (CLAUDE.md §3, PGRST204's sibling 42703).
    // WAVE 145: the money terms live in the commission agreement; a brokerage that uses ONE combined paper has only the
    // independent-contractor agreement — it is read as the agreement of record only when no commission agreement exists.
    svc.from("contract_signatures")
      .select("*")
      .eq("agent_id", args.agentId)
      .eq("brokerage_id", args.brokerageId)
      .in("contract_type", ["commission_agreement", "independent_contractor"])
      .eq("esign_status", "fully_signed")
      .order("fully_signed_at", { ascending: false })
      .limit(50),
  ])
  const unavailable = isHistoryUnavailable(versionsRes.error)
  if (versionsRes.error && !unavailable) {
    // A refused history read must not silently price today's percentage on a historic deal.
    throw new Error(`[agreement-terms] agent agreement history read refused: ${versionsRes.error.message}`)
  }
  if (liveRes.error) throw new Error(`[agreement-terms] agent commission profile read refused: ${liveRes.error.message}`)
  const signedAll = signedRes.error ? [] : ((signedRes.data ?? []) as SignedRow[])
  const commissionPaper = signedAll.filter((r) => (r.contract_type ?? "commission_agreement") === "commission_agreement")
  const resolution = resolveAgentTerms({
    versions: unavailable ? [] : ((versionsRes.data ?? []) as AgentTermsVersion[]),
    liveProfile: (liveRes.data ?? null) as Record<string, unknown> | null,
    versionsAvailable: !unavailable,
    asOf: args.asOf,
    signedRows: commissionPaper.length > 0 ? commissionPaper : signedAll.filter((r) => r.contract_type === "independent_contractor"),
  })
  if (signedRes.error) resolution.findings.push(`the signed agreement of record could not be read (${signedRes.error.message}) — not cited`)
  else if (!resolution.signedAgreement) resolution.findings.push("no fully signed commission agreement is on record for this agent on the deal's date")
  return resolution
}

/**
 * The team's standing terms for the deal's period (versions, else the live team row) plus the producing agent's SIGNED
 * team_agreement of record on that date (contract_signatures: contract_type 'team_agreement', the agent + the team) —
 * "the signed contracts for teams and agents are kept on record so agreed percentages stay true" (owner, 2026-10-23).
 * The signed record is cited in the calculation's evidence; it is never parsed into money.
 */
export async function loadTeamTermsAsOf(
  svc: Svc,
  args: { brokerageId: string; teamId: string; agentId: string; asOf: Ymd; liveTeam: Parameters<typeof resolveTeamTermsAsOf>[0]["liveTeam"] },
): Promise<TeamTermsResolution | null> {
  const [versionsRes, signedRes] = await Promise.all([
    svc.from("team_commission_profiles")
      .select("effective_date, team_split_type, team_split_value, cap_amount, is_active, created_at, team_fees_json, member_overrides_json, recorded_at")
      .eq("team_id", args.teamId)
      .eq("brokerage_id", args.brokerageId),
    svc.from("contract_signatures")
      .select("*")
      .eq("team_id", args.teamId)
      .eq("agent_id", args.agentId)
      .eq("brokerage_id", args.brokerageId)
      .eq("contract_type", "team_agreement")
      .eq("esign_status", "fully_signed")
      .order("fully_signed_at", { ascending: false })
      .limit(25),
  ])
  const unavailable = isHistoryUnavailable(versionsRes.error)
  if (versionsRes.error && !unavailable) throw new Error(`[agreement-terms] team terms history read refused: ${versionsRes.error.message}`)
  const terms = resolveTeamTermsAsOf({ versions: unavailable ? [] : ((versionsRes.data ?? []) as TeamTermsVersion[]), liveTeam: args.liveTeam, asOf: args.asOf })
  if (!terms) return null
  // A refused read of the signed record is evidence lost, not money lost: the terms still price the deal.
  const signed = signedRes.error ? null : signedAgreementAsOf((signedRes.data ?? []) as SignedRow[], args.asOf)
  // The version row that governs (m812 trigger-written): its team fees / member overrides / recorded_at ride on the
  // resolution so the waterfall and the agreements page read what the trigger wrote (wave 143 integration).
  const governingRow = (unavailable ? [] : ((versionsRes.data ?? []) as Array<Record<string, unknown>>))
    .filter((r) => typeof r.effective_date === "string" && (r.effective_date as string) <= args.asOf)
    .sort((x, y) => String(y.effective_date).localeCompare(String(x.effective_date)))[0] ?? null
  return {
    ...terms,
    signedAgreement: signed ? { id: signed.id, fullyExecutedAt: signed.fullyExecutedAt, documentUrl: signed.documentUrl, effectiveDate: signed.effectiveDate, amends: signed.amends } : null,
    teamFees: (governingRow?.team_fees_json as Record<string, unknown> | null | undefined) ?? null,
    memberOverrides: (governingRow?.member_overrides_json as Record<string, unknown> | null | undefined) ?? null,
    recordedAt: (governingRow?.recorded_at as string | null | undefined) ?? null,
  }
}

// ══ THE DEAL'S TEAM OF RECORD (wave 159 Dec 23, lane MN — QZ12 / QZ36, a wrong-payout risk; moved here from 08-team-split.ts) ══
//
// WAS: the team step read `agents.team_id` at CALCULATION time. A deal closed while the agent was on Team A and recalculated
// after they moved to Team B paid Team B — the team the agent was not on for that deal — and took Team A's share away.
// Lane QM2 already made the commission record carry its team (commission_splits.metadata.team_id, stamped by
// lib/kernel/financial.ts createCommissionRecord through the ONE precedence rule) and the team P&L credit it there
// (lib/finance/team-pl-writer.ts). The waterfall now reads the deal's team the same way, from the records the deal has:
//   1. the commission record's stamp (QM2)                                  — 'commission_record'
//   2. the agent's DATED roster row in force on the deal's date             — 'membership_on_deal_date'
//      (team_members.effective_from / effective_to: a move ENDS the old row, lib/kernel/tenant-creation.ts moveSeatToTeam)
//   3. the deal's FIRST recorded calculation (commission_calculations.engine_inputs.team_of_record, which stage 11 now writes;
//      an older row's team_agreement.teamId)                               — 'first_calculation' (an explicit null = no team)
//   4. only for a deal with NO record: the agent's team today (agents.team_id), SAID in the finding — 'current_team'.
// A HOLD, never a guess: a refused read of any record, two records naming different teams (the stamp and the dated roster, or
// two stamps, or two dated rows on one day), or a recorded team that is no longer in this brokerage refuses a FINAL by name
// (the waterfall's hold pattern — stage 03b) and a preview pays no team and says why.
// Undated roster rows speak only of NOW (is_active), so they are not a record of the deal; on a deal whose team is RECORDED a
// member split is paid only from that team's rows.
//
// WAVE 159 Dec 23 round B (lane MN2 — independent review A):
//   · P0-1 A STALE OPEN ROW NEVER OUT-RANKS THE CURRENT TEAM SILENTLY. Before 43ec87b58 a team move wrote users/agents.team_id and
//     left the old dated team_members row OPEN, so an open row on team A outlived the move to team B and (rung 2) paid A on every
//     later deal. A dated row that is OPEN-ENDED (no effective_to), names a team other than the agent's team today, and is the only
//     thing putting the agent on that team on the deal's date is a HOLD by name — unless another record settles it: the deal's
//     first calculation names the same team, a recorded team move, or a person's dates. (MN3: the current team's own dated rows
//     are NOT such a record — a roster row's start is the day it was typed; see resolveTeamOfRecord's rung 2.)
//   · P1-1 EVERY HOLD NAMES ITS DOOR: a finance admin corrects a membership's start / end dates on Team Members & Splits
//     (app/dashboard/team/members → app/actions/admin/team-members.ts correctTeamMembershipDates, ledgered), then recalculates.
//   · P2-1 A RECORD WRITTEN ON NO TEAM READS AS "NO TEAM": lib/kernel/financial.ts createCommissionRecord stamps an explicit
//     metadata.team_id = null when the precedence rule found no team (every read succeeding); an explicit null is the record's
//     answer (source 'commission_record', no team paid) — the same rule the first calculation's explicit null already follows.
//     A row with no team_id KEY (written before this) is still "no record".

/** Where a person settles a team-of-record hold (P1-1): the page that lists a team's members, and its ledgered date door. */
const TEAM_OF_RECORD_DOOR = "a finance admin of the team's office corrects — or, when they are right, confirms — the membership's start / end dates on Team Members & Splits (/dashboard/team/members), then recalculates"

export type TeamOfRecordSource = NonNullable<WaterfallContext['teamOfRecord']>['source']
export interface TeamOfRecordResolution {
  teamId: string | null; source: TeamOfRecordSource; findings: string[]; hold: string | null
  /** true when a RECORD decided the team (the roster's own dates decide nothing since lane MN3): member splits are then paid only from that team's rows. */
  restrictMembers: boolean
}

const YMD_PREFIX = /^\d{4}-\d{2}-\d{2}/
const isDatedMembership = (m: { effective_from?: unknown; effective_to?: unknown }) =>
  (typeof m.effective_from === 'string' && YMD_PREFIX.test(m.effective_from)) || (typeof m.effective_to === 'string' && YMD_PREFIX.test(m.effective_to))
const distinctIds = (xs: Array<unknown>): string[] => Array.from(new Set(xs.filter((x): x is string => typeof x === 'string' && x.length > 0)))

// ONE RESOLVER, TWO READERS: the team step (lib/commission/waterfall/08-team-split.ts applyTeamSplit — it hands over the roster rows
// it already read) and the settlement graph's payout route (lib/commission/settlement-ledger.ts loadSettlementGraph — it passes
// null, and the agent's roster is read here, tenant-pinned, a refused read a hold).
export async function resolveTeamOfRecord(
  supabase: Svc,
  context: Pick<WaterfallContext, 'brokerageId' | 'transactionId' | 'agentId'>,
  asOf: string,
  roster: Array<Record<string, any>> | null,
): Promise<TeamOfRecordResolution> {
  const findings: string[] = []
  const hold = (why: string): TeamOfRecordResolution => ({ teamId: null, source: 'none', findings: [...findings, why], hold: why, restrictMembers: true })
  let memberRows: Array<Record<string, any>>
  if (roster) memberRows = roster
  else {
    const { data: rows, error: rosterErr } = await supabase.from('team_members').select('*')
      .eq('agent_id', context.agentId).eq('brokerage_id', context.brokerageId)
    if (rosterErr) return hold(`the agent's team memberships (team_members) could not be read, so the deal's team of record is unknown: ${rosterErr.message}`)
    memberRows = (rows ?? []) as Array<Record<string, any>>
  }
  const pinned = (table: string, cols: string) => supabase.from(table).select(cols)
    .eq('brokerage_id', context.brokerageId).eq('transaction_id', context.transactionId).eq('agent_id', context.agentId)

  // 1. The commission record's stamp. Read with its error: a refused read is "unknown", never "no team". An explicit
  // metadata.team_id = null is the record saying "no team" (P2-1); a row with no team_id key says nothing.
  const { data: splitRows, error: splitErr } = await pinned('commission_splits', 'metadata')
  if (splitErr) return hold(`the deal's commission record (commission_splits) could not be read, so its team of record is unknown: ${splitErr.message}`)
  const stampValues: Array<string | null> = []
  for (const r of (splitRows ?? []) as Array<{ metadata?: Record<string, unknown> | null }>) {
    const md = r?.metadata
    if (!md || typeof md !== 'object' || !Object.prototype.hasOwnProperty.call(md, 'team_id')) continue
    const v = md.team_id
    if (typeof v === 'string' && v.length > 0) stampValues.push(v)
    else if (v === null) stampValues.push(null)
  }
  const stamps = Array.from(new Set(stampValues))
  const named = (t: string | null) => (t ? `team ${t}` : 'no team')
  if (stamps.length > 1) return hold(`the deal's commission records name ${stamps.length} different teams (${stamps.map(named).join(', ')}) — a person decides which team this deal belongs to`)
  const stamped: { teamId: string | null } | null = stamps.length === 1 ? { teamId: stamps[0] } : null

  // 2. The agent's dated roster in force on the deal's date (handed over by applyTeamSplit, or read above — tenant-pinned).
  const dated = distinctIds(memberRows.filter((m) => isDatedMembership(m) && memberInEffectOn(m, asOf)).map((m) => m.team_id))
  if (dated.length > 1) return hold(`the agent's dated team memberships put them on ${dated.length} teams on ${asOf} (${dated.join(', ')}) — a person decides which team this deal belongs to: ${TEAM_OF_RECORD_DOOR}`)
  // MN2b (review B P1-2): two rows of the agent on ONE team in force on the deal's date would pay the member split twice
  // (applyTeamSplit pays each row it is handed). correctTeamMembershipDates refuses to make such a pair; a pair that exists anyway
  // (a seed, an import) is held by name here, never paid twice.
  const inForceAll = memberRows.filter((m) => memberInEffectOn(m, asOf))
  const doubled = distinctIds(inForceAll.map((m) => m.team_id)).find((t) => inForceAll.filter((m) => m.team_id === t).length > 1)
  if (doubled) return hold(`the agent has ${inForceAll.filter((m) => m.team_id === doubled).length} memberships on team ${doubled} in force on ${asOf} — a member split is never paid twice; a person ends or re-dates one: ${TEAM_OF_RECORD_DOOR}`)
  if (stamped && dated[0] && stamped.teamId !== dated[0]) {
    return hold(`the deal's commission record names ${named(stamped.teamId)} but the agent's membership on ${asOf} names team ${dated[0]} — ${TEAM_OF_RECORD_DOOR}`)
  }

  // 3. The deal's FIRST recorded calculation (earliest first): its team_of_record, else (a row written before it) team_agreement.
  const { data: calcRows, error: calcErr } = await pinned('commission_calculations', 'engine_inputs, calculated_at')
    .order('calculated_at', { ascending: true }).limit(50)
  if (calcErr) return hold(`the deal's earlier calculations (commission_calculations) could not be read, so its team of record is unknown: ${calcErr.message}`)
  let firstCalc: { teamId: string | null } | null = null
  for (const r of (calcRows ?? []) as Array<{ engine_inputs?: Record<string, any> | null }>) {
    const ei = r?.engine_inputs ?? null
    const tor = ei?.team_of_record
    if (tor && typeof tor === 'object' && 'team_id' in tor) { firstCalc = { teamId: typeof tor.team_id === 'string' && tor.team_id ? tor.team_id : null }; break }
    const legacy = ei?.team_agreement?.teamId
    if (typeof legacy === 'string' && legacy) { firstCalc = { teamId: legacy }; break }
  }

  // The agent's team TODAY — the fallback for a deal with no record, and otherwise only the finding that names a move.
  const { data: agentRow, error: agentErr } = await supabase.from('agents').select('team_id, user_id')
    .eq('id', context.agentId).eq('brokerage_id', context.brokerageId).maybeSingle()
  const current: string | null | undefined = agentErr ? undefined : (((agentRow as { team_id?: string | null } | null)?.team_id) ?? null)

  let teamId: string | null
  let source: TeamOfRecordSource
  if (stamped) { teamId = stamped.teamId; source = 'commission_record' }
  else if (dated[0]) {
    // P0-1 (lane MN2; MN2b; MN3): the dated row putting the agent on this team on the deal's date names a team that is not the
    // agent's team TODAY. An OPEN row is the signature of a move that never ended it; an ENDED row is no better on its own (MN2b —
    // the Remove button, moveSeatToTeam's next move and m1510 all end a stale row TODAY, long after the agent left). The row is
    // held by name unless a RECORD of the agent's history settles it, and a roster row's DATES are never that record (MN3 — review
    // FIX2 P1-2): moveSeatToTeam writes no roster row, so the new team's row is typed later by hand (addTeamMember stamps
    // effective_from = the day it is typed) — its start says when the row was typed, not when the agent joined, and "the current
    // team's rows all begin after the deal" paid the stale team for every deal between the real move and the typing. In order:
    //   1. the agent's recorded team moves (team.member.move, lib/kernel/tenant-creation.ts moveSeatToTeam — from_team_id is
    //      users.team_id as it read) and the person's date receipts (team.member.correct_dates) are READ FIRST; a refused read holds;
    //   2. a PERSON settles it: a receipt that SET this row's end as it stands (MN3 — review FIX2 P2-6: a receipt settles only what
    //      it changed — re-saving only the START confirms nothing about when the agent left; re-saving both dates unchanged is the
    //      person confirming them; an OPEN end a person set or confirmed speaks only for deals up to that day, never later ones);
    //   3. a recorded move that CONTRADICTS this team on the deal's date holds: the first move after the deal was off another team,
    //      or the last move before it put the agent on another team;
    //   4. the deal's first calculation named this team;
    //   5. the agent's first recorded move after the deal was off THIS team (and no earlier move put them elsewhere).
    // Anything else holds, with the current team's typed start in the finding — never paid to team A on dates alone.
    const inForce = memberRows.filter((m) => m.team_id === dated[0] && isDatedMembership(m) && memberInEffectOn(m, asOf))
    const onlyOpen = inForce.length > 0 && inForce.every((m) => !ymdOrNull(m.effective_to))
    if (current !== dated[0]) {
      if (current === undefined) return hold(`the agent's membership on team ${dated[0]} could not be checked against their team today (${agentErr?.message ?? 'refused'}) — nothing is paid to a team on a guess`)
      const userId = ((agentRow as { user_id?: string | null } | null)?.user_id) ?? null
      const rowIds = distinctIds(inForce.map((m) => m.id))
      type Receipt = { id?: string | null; subject_id?: string | null; status?: string | null; detail?: Record<string, any> | null; created_at?: string | null }
      const { readRosterPages } = await import('@/lib/kernel/resolve-user-team')
      const ledger = (action: string) => supabase.from('agent_action_ledger').select('id, subject_id, status, detail, created_at').eq('brokerage_id', context.brokerageId).eq('action', action)
      const empty = { ok: true as const, rows: [] as Receipt[] }
      const [moves, corrections] = await Promise.all([
        userId ? readRosterPages<Receipt>((from, to) => ledger('team.member.move').eq('subject_type', 'user').eq('subject_id', userId).order('id', { ascending: true }).range(from, to)) : Promise.resolve(empty),
        rowIds.length ? readRosterPages<Receipt>((from, to) => ledger('team.member.correct_dates').eq('status', 'executed').in('subject_id', rowIds).order('id', { ascending: true }).range(from, to)) : Promise.resolve(empty),
      ])
      const evErr = !moves.ok ? moves.error : !corrections.ok ? corrections.error : null
      if (evErr || !moves.ok || !corrections.ok) return hold(`the agent's recorded team moves and membership corrections could not be read (${evErr ?? 'refused'}), so the membership on team ${dated[0]} cannot be checked — nothing is paid to a team on a guess`)
      const ymd = (v: unknown) => ymdOrNull(v)
      // 2. A person's receipt settles only what it changed (P2-6).
      const confirmed = corrections.rows.find((r) => {
        const row = inForce.find((m) => m.id === r.subject_id); const before = r.detail?.before; const after = r.detail?.after
        if (!row || !after || !before) return false
        const endNow = ymd(row.effective_to) ?? null, endSet = ymd(after.effective_to) ?? null, endWas = ymd(before.effective_to) ?? null
        if (endSet !== endNow) return false
        const confirmedBoth = (ymd(before.effective_from) ?? null) === (ymd(after.effective_from) ?? null) && endWas === endSet
        if (endWas === endSet && !confirmedBoth) return false
        const on = ymd(r.created_at)
        return endSet !== null || (!!on && asOf <= on)
      })
      // 3. The recorded moves around the deal's date — every page read (ordered by id for paging), then put in time order here.
      const at = (r: Receipt) => Date.parse(String(r.created_at ?? ''))
      const real = moves.rows.filter((r) => (r.detail?.from_team_id ?? null) !== (r.detail?.to_team_id ?? null) && !!ymd(r.created_at) && Number.isFinite(at(r)))
        .sort((x, y) => at(x) - at(y) || String(x.id ?? '').localeCompare(String(y.id ?? '')))
      const firstMove = real.find((r) => (ymd(r.created_at) as string) >= asOf) ?? null
      const lastBefore = [...real].reverse().find((r) => (ymd(r.created_at) as string) < asOf) ?? null
      const offOther = firstMove && (firstMove.detail?.from_team_id ?? null) !== dated[0]
      const intoOther = lastBefore && (lastBefore.detail?.to_team_id ?? null) !== dated[0]
      const settledByCalc = !!firstCalc && firstCalc.teamId === dated[0]
      let settledBy: string | null = null
      if (confirmed) settledBy = `has the dates a person ${ymd(confirmed.detail?.before?.effective_to) === ymd(confirmed.detail?.after?.effective_to) ? 'confirmed' : 'set'} on ${ymd(confirmed.created_at) ?? 'record'} (team.member.correct_dates)`
      else if (offOther || intoOther) {
        const why = offOther
          ? `their first recorded team move after the deal was off ${named((firstMove!.detail?.from_team_id as string | null) ?? null)} (on ${ymd(firstMove!.created_at)}), not team ${dated[0]}`
          : `their last recorded team move before the deal put them on ${named((lastBefore!.detail?.to_team_id as string | null) ?? null)} (on ${ymd(lastBefore!.created_at)}), not team ${dated[0]}`
        const span = onlyOpen ? 'has no end date' : `ends on ${distinctIds(inForce.map((m) => ymdOrNull(m.effective_to))).join(', ')}`
        return hold(`the agent's membership on team ${dated[0]} ${span} and covers ${asOf}, but ${why} — the record contradicts the roster row; nothing is paid to either team until a person settles it: ${TEAM_OF_RECORD_DOOR}`)
      }
      else if (settledByCalc) settledBy = `is confirmed by the deal's first calculation`
      else if (firstMove) settledBy = `is confirmed by their first recorded team move after the deal, off team ${dated[0]} on ${ymd(firstMove.created_at)}`
      if (!settledBy) {
        const currentRows = current ? memberRows.filter((m) => m.team_id === current && isDatedMembership(m)) : []
        const typed = distinctIds(currentRows.map((m) => ymdOrNull(m.effective_from)))
        const roster = typed.length ? `; their row on ${named(current)} begins ${typed.join(', ')}, but a roster row's start is the day it was typed, not the day the agent joined` : ''
        if (onlyOpen) return hold(`the agent's membership on team ${dated[0]} has no end date, but the agent is on ${named(current)} today — it may be a row a team move never ended, and no recorded move or person's dates show them still on team ${dated[0]} on ${asOf}${roster}; nothing is paid to either team until a person settles it: ${TEAM_OF_RECORD_DOOR}`)
        const ends = distinctIds(inForce.map((m) => ymdOrNull(m.effective_to))).join(', ')
        return hold(`the agent's membership on team ${dated[0]} ends on ${ends}, but the agent is on ${named(current)} today and no record shows them still on team ${dated[0]} on ${asOf}${roster} — a stale row ended late (Remove, a later move, m1510) still covers the deals after the agent left; nothing is paid to either team until a person settles it: ${TEAM_OF_RECORD_DOOR}`)
      }
      findings.push(`the agent's ${onlyOpen ? 'open ' : ''}membership on team ${dated[0]} ${settledBy}`)
    }
    teamId = dated[0]; source = 'membership_on_deal_date'
  }
  else if (firstCalc) { teamId = firstCalc.teamId; source = 'first_calculation' }
  else {
    if (current === undefined) return hold(`the deal has no team of record and the agent's current team could not be read (${agentErr?.message ?? 'refused'}) — nothing is paid to a team on a guess`)
    // The current team's OWN dated rows can say the agent was not on it on the deal's date (they joined after, or left before):
    // then the deal has no team — the current team is never paid for a deal from outside the agent's period on it.
    const currentRows = memberRows.filter((m) => current && m.team_id === current)
    if (current && currentRows.some(isDatedMembership) && !currentRows.some((m) => isDatedMembership(m) && memberInEffectOn(m, asOf))) {
      findings.push(`the agent's current team ${current} has membership dates that do not include ${asOf} — the agent was not on it for this deal, so no team is paid`)
      return { teamId: null, source: 'none', findings, hold: null, restrictMembers: true }
    }
    findings.push(current
      ? `no team of record on this deal (no commission record stamp, no dated membership on ${asOf}, no earlier calculation) — the agent's current team ${current} (agents.team_id) was used`
      : `no team of record on this deal and the agent is on no team now — no team is paid`)
    // No record: the roster reads exactly as before (member splits by their own rows) — only the lead's team is the fallback.
    return { teamId: current, source: current ? 'current_team' : 'none', findings, hold: null, restrictMembers: false }
  }
  if (firstCalc && source !== 'first_calculation' && firstCalc.teamId !== teamId) {
    findings.push(`an earlier calculation of this deal priced it with ${named(firstCalc.teamId)}; this one follows the deal's ${source === 'commission_record' ? 'commission record' : `membership on ${asOf}`} (${named(teamId)})`)
  }
  if (current !== undefined && current !== teamId) findings.push(`the agent is now on ${named(current)}; this deal pays its team of record (${named(teamId)}, from the ${source.replace(/_/g, ' ')})`)
  if (teamId) {
    // A recorded team must still be a team of THIS brokerage — a team that cannot be read is a hold, never "no team".
    const { data: teamRow, error: teamErr } = await supabase.from('teams').select('id, deleted_at').eq('id', teamId).eq('brokerage_id', context.brokerageId).maybeSingle()
    if (teamErr) return hold(`the deal's team of record ${teamId} could not be read: ${teamErr.message}`)
    if (!teamRow || (teamRow as { deleted_at?: string | null }).deleted_at) {
      // P1-1 (lane MN2): WHO decides is named — the brokerage's finance admin (the books' keepers, BROKERAGE_FINANCE_ADMIN_USER_TYPES).
      // A payment already recorded on the deal can still be reversed (settlement-ledger.ts reverseSettlementPayment follows the
      // routing frozen at the first payment through this hold).
      return hold(`the deal's team of record ${teamId} is not a team of this brokerage any more${teamRow ? ' (it was deleted)' : ''} — the brokerage's finance admin decides who is paid the team's share; until then no team is paid on this deal, and a payment already recorded on it can still be reversed`)
    }
  }
  return { teamId, source, findings, hold: null, restrictMembers: true }
}

/**
 * The deals an agent already has a calculation for (wave 159 Dec 23 round B, lane MN2b — review B P2-4): the list the date door's
 * answer is built from (lib/commission/settlement-ledger.ts agentDealsTeamOfRecord, which resolves each through
 * resolveTeamOfRecord above). It lives HERE, beside the one resolver, so the settlement graph's module reads no team record of its
 * own (test:wave159-mn QZ12). Tenant-pinned; a refused read is said, never an empty list.
 * READ TO THE END (lane MN3 — review FIX2 P2-8): one unordered read capped at 1,000 calculation rows (a deal recalculated ten times
 * is ten rows) dropped an agent's other deals without a word, and the door then said "no deal changes team" over deals it never
 * saw. Now every page is read, ordered (lib/kernel/resolve-user-team.ts readRosterPages — a refused page refuses the whole read,
 * and a read past its ceiling refuses in words rather than return part of the list).
 */
export async function agentCalculatedDealIds(
  supabase: Svc,
  input: { brokerageId: string; agentId: string },
): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const { readRosterPages } = await import('@/lib/kernel/resolve-user-team')
  const read = await readRosterPages<{ transaction_id?: string | null }>((from, to) => supabase.from('commission_calculations').select('id, transaction_id')
    .eq('brokerage_id', input.brokerageId).eq('agent_id', input.agentId).order('id', { ascending: true }).range(from, to))
  if (!read.ok) return { ok: false, error: `commission_calculations_read_refused: ${read.error}` }
  return { ok: true, ids: Array.from(new Set(read.rows.map((r) => r.transaction_id).filter((x): x is string => !!x))) }
}
