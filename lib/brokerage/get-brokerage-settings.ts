/**
 * SYSTEM 7.2 — Brokerage Settings Resolver
 *
 * Central authority for ALL brokerage configuration.
 *
 * Rules:
 * - No system may read global_settings.additional_settings directly
 * - All configuration access must go through this resolver
 * - No hardcoded state fallbacks — primary_state must be explicitly configured
 * - No hardcoded commission rates — commission_structures table owns those
 * - No hardcoded provider names — all routing is settings-driven
 * - Uses createServiceClient() to bypass RLS (infrastructure-level read)
 * - All getters require brokerageId — this is a multi-tenant platform
 */

import { createServiceClient } from "@/lib/supabase/service"
import type { ProviderName } from "@/lib/integrations/providers/catalog"
import { normalizeStateCode } from "@/lib/offers/regional-closing-costs"

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

// Unified with the provider catalog (single source of truth). This adds the
// already-implemented docusign + authentisign that were previously omitted here.
export type TransactionProvider = ProviderName

export type TransactionMode =
  | "hybrid"
  | "external_full"
  | "internal_full"

export type AuthorityMode =
  | "internal"
  | "provider"

export type AccountingProvider =
  | "internal"
  | "quickbooks"
  | "xero"
  | "none"

export type ClosingEntityType =
  | "title_company"
  | "escrow_company"
  | "attorney"

export interface ComplianceLevels {
  /** Federal compliance (RESPA, TRID, Fair Housing, ECOA) — always recommended true */
  federal: boolean
  /** Which federal rule sets to run */
  federal_rules: string[]
  /** Whether to run state-level compliance checks */
  state: boolean
  /**
   * Primary state code for compliance rules.
   * NULL until explicitly configured — no silent fallback to any state.
   * State compliance is disabled if this is null.
   */
  state_code: string | null
  /** Additional states for multi-state brokerages */
  additional_state_codes: string[]
  /** Whether to run brokerage-specific custom rules from compliance_rules table */
  custom_rules_enabled: boolean
}

export interface PipelineSettings {
  /** Hours until offer expires after submission (default: 48) */
  offer_expiration_hours: number
  /** Days of no activity before stale warning (default: 7) */
  stale_lead_warning_days: number
  /** Days of no activity before stale critical alert (default: 14) */
  stale_lead_critical_days: number
  /** Hours for buyer financial verification SLA (default: 48) */
  financial_verification_sla_hours: number
  /** Hours to schedule first tour after tour eligibility (default: 72) */
  first_tour_sla_hours: number
  /** Hours to submit offer after offer eligibility (default: 168 = 7 days) */
  offer_submission_sla_hours: number
  /** Hours before escalating missing Closing Disclosure to compliance (default: 24) */
  cd_receipt_escalation_hours: number
}

export interface FinancialDefaults {
  /**
   * Property tax rate as decimal (e.g. 0.0125 = 1.25%).
   * Should be set to the brokerage's primary market rate.
   */
  property_tax_rate: number
  /** Default seller concession assumption for net sheet (e.g. 0.02 = 2%) */
  default_seller_concession_percent: number
  /** Default moving cost estimate in dollars */
  default_moving_cost: number
  /** PMI rate as decimal (e.g. 0.005 = 0.5% annually) */
  pmi_rate: number
  /** LTV threshold below which PMI is not required (e.g. 0.80 = 80%) */
  pmi_threshold_percent: number
  // TOMBSTONE (wave 159, lane 159C follow-up 2): `closing_cost_percent` — a closing cost priced as a flat percent of the
  // sale price, defaulted to 0.02 below — was removed from this type and from DEFAULT_SETTINGS. Its one reader,
  // getFinancialDefaults (this file), has no caller anywhere in app/, lib/ or scripts/ (static or dynamic import, the
  // @/lib/brokerage barrel — imported by nothing since wave 158P — or a same-origin self-call), the net sheet stopped
  // reading it in 158F (app/actions/cma-presentation/net-sheet-calculator.ts tombstone), and no brokerage has stored one
  // (live read 2026-12-07: 0 global_settings rows). A percent that prices closing costs must not survive as a fallback.
  // SURVIVOR: estimateClosingCosts at lib/offers/net-sheet-calc.ts:1218 — every closing-cost line from its own cited
  // county / state rule, with a range and its source, never a flat percent.
}

export interface BrokerageSettings {
  // ── Transaction Provider ─────────────────────────────────
  // Nullable: there is NO silent default. A brokerage must explicitly configure
  // its transaction/e-sign provider (we do not assume dotloop). Consumers that
  // require one use getRequiredTransactionProvider(), which throws when unset.
  transaction_provider: TransactionProvider | null
  transaction_mode: TransactionMode
  compliance_authority: AuthorityMode
  commission_authority: AuthorityMode
  accounting_authority: AuthorityMode

  // ── Accounting ───────────────────────────────────────────
  accounting_provider: AccountingProvider

  // ── Geography & Closing ──────────────────────────────────
  /**
   * The brokerage's primary operating state (ISO 2-letter code).
   * NULL until explicitly configured in brokerage setup.
   * Must be set before state compliance or state forms can run.
   */
  primary_state: string | null

  /**
   * primary_timezone:
   * IANA timezone string (e.g., 'America/New_York').
   * Used by Kernel Calendar Spine for date conversion.
   * Defaults to 'UTC' if not configured.
   */
  primary_timezone?: string

  /** Whether closing is handled by title company, escrow, or attorney */
  closing_entity_type: ClosingEntityType

  // ── Sub-configurations ───────────────────────────────────
  compliance_levels: ComplianceLevels
  pipeline_settings: PipelineSettings
  financial_defaults: FinancialDefaults

  // ── Voice assistant access (owner: "voice assistant should be able to
  // expand to staff if management wants") ───────────────────
  /**
   * Extra tenant staff roles the PRINCIPAL has enabled the voice assistant
   * for. Agents (and platform staff) always have it; this list only ever
   * ADDS page/surface access for staff roles — per-intent permissions are
   * still each role's own gates (tool-registry authority), never widened.
   * Default [] — voice stays principal/agent-scoped until management opts in.
   */
  voice_assistant_expanded_roles: string[]

  /**
   * Infrastructure cache: the shared per-brokerage ElevenLabs Conv-AI agent
   * minted for expanded (non-agent) staff sessions. Null until first staff
   * session. Written only by lib/elevenlabs/conv-ai.ensureStaffAssistantAgent.
   */
  staff_assistant_conv_ai_agent_id: string | null
}

/**
 * The staff roles a principal may expand the voice assistant to. Principals
 * (broker/admin family) and agents are covered by their own lanes; contacts /
 * portal personas are never expandable.
 */
export const EXPANDABLE_VOICE_ROLES = [
  "tc",
  "transaction_coordinator",
  "compliance_officer",
  "isa",
  "team_lead",
  "lender",
  "title_agent",
] as const

// ─────────────────────────────────────────────────────────────
// Safe Defaults
//
// Used ONLY when global_settings has no additional_settings row.
// These are structural fallbacks, not business defaults.
// primary_state is intentionally null — must be configured.
// ─────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS: BrokerageSettings = {
  // No silent default — null forces explicit provider setup (dotloop is NOT assumed).
  transaction_provider: null,
  transaction_mode: "hybrid",
  compliance_authority: "internal",
  commission_authority: "internal",
  accounting_authority: "internal",
  accounting_provider: "internal",

  // ── No state fallback — null forces explicit setup ────────
  primary_state: null,
  primary_timezone: 'UTC',
  closing_entity_type: "title_company",

  compliance_levels: {
    federal: true,
    federal_rules: ["RESPA", "TRID", "fair_housing", "ECOA"],
    // State compliance is OFF until state_code is configured
    state: false,
    state_code: null,
    additional_state_codes: [],
    custom_rules_enabled: false,
  },

  pipeline_settings: {
    offer_expiration_hours: 48,
    stale_lead_warning_days: 7,
    stale_lead_critical_days: 14,
    financial_verification_sla_hours: 48,
    first_tour_sla_hours: 72,
    offer_submission_sla_hours: 168,
    cd_receipt_escalation_hours: 24,
  },

  financial_defaults: {
    property_tax_rate: 0.0125,
    default_seller_concession_percent: 0.02,
    default_moving_cost: 2000,
    pmi_rate: 0.005,
    pmi_threshold_percent: 0.80,
    // closing_cost_percent (0.02) removed — see the TOMBSTONE on FinancialDefaults above; survivor estimateClosingCosts.
  },

  // Voice stays principal/agent-scoped until management opts staff roles in.
  voice_assistant_expanded_roles: [],
  staff_assistant_conv_ai_agent_id: null,
}

// ─────────────────────────────────────────────────────────────
// Core Resolver
// ─────────────────────────────────────────────────────────────

/**
 * Load brokerage settings for the given brokerageId.
 *
 * Uses createServiceClient() — bypasses RLS for infrastructure reads.
 * Deep-merges DB values over defaults so partial configs are safe.
 *
 * @param brokerageId - UUID of the brokerage to load settings for
 */
export async function getBrokerageSettings(
  brokerageId: string
): Promise<BrokerageSettings> {
  if (!brokerageId) {
    console.warn("[settings-resolver] No brokerageId provided — using DEFAULT_SETTINGS")
    return DEFAULT_SETTINGS
  }

  // Service client — bypasses RLS, no session required
  // Safe for server actions, background jobs, webhooks, and cron
  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("global_settings")
    .select("additional_settings")
    .eq("brokerage_id", brokerageId)
    .single()

  if (error || !data?.additional_settings) {
    console.warn(
      `[settings-resolver] No additional_settings found for brokerage ${brokerageId} — using DEFAULT_SETTINGS`
    )
    return DEFAULT_SETTINGS
  }

  const raw = data.additional_settings

  // Deep merge: DB values override defaults, nested objects merged independently
  // This ensures a partial config (e.g. only pipeline_settings set) still
  // returns safe defaults for all other keys
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    primary_timezone: raw.primary_timezone || 'UTC',
    compliance_levels: {
      ...DEFAULT_SETTINGS.compliance_levels,
      ...(raw.compliance_levels ?? {}),
    },
    pipeline_settings: {
      ...DEFAULT_SETTINGS.pipeline_settings,
      ...(raw.pipeline_settings ?? {}),
    },
    financial_defaults: {
      ...DEFAULT_SETTINGS.financial_defaults,
      ...(raw.financial_defaults ?? {}),
    },
    voice_assistant_expanded_roles: Array.isArray(raw.voice_assistant_expanded_roles)
      ? raw.voice_assistant_expanded_roles.map(String)
      : [],
    staff_assistant_conv_ai_agent_id:
      typeof raw.staff_assistant_conv_ai_agent_id === "string" && raw.staff_assistant_conv_ai_agent_id
        ? raw.staff_assistant_conv_ai_agent_id
        : null,
  }
}

// ─────────────────────────────────────────────────────────────
// Strongly Typed Getters
//
// Every system must use these — never read additional_settings directly.
// All getters require brokerageId (multi-tenant platform).
// ─────────────────────────────────────────────────────────────

/** Which transaction management provider this brokerage uses */
export async function getTransactionProvider(
  brokerageId: string
): Promise<TransactionProvider | null> {
  return (await getBrokerageSettings(brokerageId)).transaction_provider
}

/** How deeply the provider is integrated (hybrid / external_full / internal_full) */
export async function getTransactionMode(
  brokerageId: string
): Promise<TransactionMode> {
  return (await getBrokerageSettings(brokerageId)).transaction_mode
}

/** Which accounting system to push commission data to */
export async function getAccountingProvider(
  brokerageId: string
): Promise<AccountingProvider> {
  return (await getBrokerageSettings(brokerageId)).accounting_provider
}

// ─────────────────────────────────────────────────────────────
// THE ONE CANONICAL BROKERAGE STATE (wave 157, lane 157R.1 — owner ruling D03, 2026-11-30)
//
// "Verified canonical brokerage state for account; property's state and actual transaction jurisdiction determine
//  forms/settlement roles; flag inconsistencies."
//
// THREE places carried "the brokerage's state" and nothing reconciled them (Wave 156 §12 item 7 — they disagreed in three of
// four live tenants, and the only reader of the settings value was uncalled):
//   · brokerages.state — the ACCOUNT RECORD (written by onboarding / the brokerage profile; read by almost every caller);
//   · global_settings.additional_settings.primary_state — no writer in the product (hand-set JSON);
//   · global_settings.additional_settings.compliance_levels.state_code — the same, for the state compliance rules.
// RULING APPLIED: the account record is the ONE verified canonical state. The settings values are CANDIDATES only: when they
// disagree with the record (or each other) the answer carries `inconsistent: true` and a plain-language `flag` naming every
// value — never a silent pick. With no account state, ONE agreeing settings value is returned labelled `source: "settings"`
// with a flag asking that it be verified on the account; disagreeing settings values with no record return NO state.
// A brokerage's state is NEVER the jurisdiction of a deal when the property's state is known (resolveTransactionJurisdiction).
//
// SURVIVOR of lib/brokerage/get-required-state.ts (tombstoned in lib/brokerage/index.ts): its two readers of brokerages.state
// had the same names as the two settings-only readers below and no callers; both now answer through this one reader.
// ─────────────────────────────────────────────────────────────

export type BrokerageStateSource = "brokerage_record" | "settings_primary_state" | "settings_compliance_state_code"

export interface CanonicalBrokerageState {
  /** The ONE state for the account, or null (none on file, or conflicting settings with no account record). */
  state: string | null
  /** Where `state` came from: the verified account record, or (unverified, flagged) the settings. */
  source: "brokerage_record" | "settings" | null
  /** true when two sources carry DIFFERENT states — the flag says which. */
  inconsistent: boolean
  /** Every value found, by source (normalized two-letter codes). */
  candidates: Array<{ source: BrokerageStateSource; value: string }>
  /** One plain sentence for a person when the answer is inconsistent or unverified; null when clean. */
  flag: string | null
  /** The account record could not be read (supabase refusal) — state is then null; nothing is guessed. */
  readError: string | null
}

/** A state as a two-letter code: a name or code the regional table knows ("Florida" / "fl" → "FL"), else any two-letter code
 *  as written (a jurisdiction outside that table — a territory — is still a jurisdiction, never dropped), else null. */
function stateCodeOf(v: unknown): string | null {
  if (typeof v !== "string") return null
  const known = normalizeStateCode(v)
  if (known) return known
  const t = v.trim()
  return /^[A-Za-z]{2}$/.test(t) ? t.toUpperCase() : null
}

/** PURE. The canonical decision from the three raw values. */
export function decideCanonicalBrokerageState(raw: { record: unknown; primaryState: unknown; complianceStateCode: unknown; readError?: string | null }): CanonicalBrokerageState {
  const norm = stateCodeOf
  const candidates: CanonicalBrokerageState["candidates"] = []
  const rec = norm(raw.record), ps = norm(raw.primaryState), cs = norm(raw.complianceStateCode)
  if (rec) candidates.push({ source: "brokerage_record", value: rec })
  if (ps) candidates.push({ source: "settings_primary_state", value: ps })
  if (cs) candidates.push({ source: "settings_compliance_state_code", value: cs })
  const distinct = [...new Set(candidates.map((c) => c.value))]
  const list = candidates.map((c) => `${c.value} (${c.source === "brokerage_record" ? "account record" : c.source === "settings_primary_state" ? "settings: primary state" : "settings: compliance state"})`).join(", ")
  const readError = raw.readError ?? null
  if (readError) return { state: null, source: null, inconsistent: false, candidates, flag: `The brokerage's state could not be read (${readError}) — nothing was assumed.`, readError }
  if (rec) {
    const inconsistent = distinct.length > 1
    return { state: rec, source: "brokerage_record", inconsistent, candidates, flag: inconsistent ? `The brokerage's state disagrees between sources: ${list}. The account record (${rec}) is canonical — correct the other value.` : null, readError: null }
  }
  if (distinct.length === 1) return { state: distinct[0], source: "settings", inconsistent: false, candidates, flag: `The brokerage's account record has no state; the settings value ${distinct[0]} is used until it is verified on the account.`, readError: null }
  if (distinct.length > 1) return { state: null, source: null, inconsistent: true, candidates, flag: `The brokerage's account record has no state and the settings disagree (${list}) — no state was picked. Set the state on the account.`, readError: null }
  return { state: null, source: null, inconsistent: false, candidates, flag: null, readError: null }
}

type StateReadClient = { from: (table: string) => any }

/**
 * THE reader. Reads the account record and the settings candidates for ONE brokerage (tenant-keyed by id; the caller's client
 * when given — a cron's service client, a proof's in-memory client — else the service client). Never throws. A refused account
 * read is `readError` (state null); a refused or absent settings read leaves the settings candidates out.
 */
export async function readCanonicalBrokerageState(brokerageId: string, opts: { client?: StateReadClient } = {}): Promise<CanonicalBrokerageState> {
  if (!brokerageId) return decideCanonicalBrokerageState({ record: null, primaryState: null, complianceStateCode: null })
  let db: StateReadClient
  try { db = opts.client ?? createServiceClient() } catch (e) { return decideCanonicalBrokerageState({ record: null, primaryState: null, complianceStateCode: null, readError: (e as Error)?.message ?? String(e) }) }
  let record: unknown = null
  try {
    const { data, error } = await db.from("brokerages").select("state").eq("id", brokerageId).maybeSingle()
    if (error) return decideCanonicalBrokerageState({ record: null, primaryState: null, complianceStateCode: null, readError: error.message ?? String(error) })
    record = (data as { state?: unknown } | null)?.state ?? null
  } catch (e) {
    return decideCanonicalBrokerageState({ record: null, primaryState: null, complianceStateCode: null, readError: (e as Error)?.message ?? String(e) })
  }
  let primaryState: unknown = null, complianceStateCode: unknown = null
  try {
    const { data, error } = await db.from("global_settings").select("additional_settings").eq("brokerage_id", brokerageId).maybeSingle()
    if (!error) {
      const s = ((data as { additional_settings?: Record<string, unknown> | null } | null)?.additional_settings ?? null) as Record<string, any> | null
      primaryState = s?.primary_state ?? null
      complianceStateCode = s?.compliance_levels?.state_code ?? null
    } else console.warn(`[settings-resolver] settings state candidates unreadable for ${brokerageId}: ${error.message}`)
  } catch (e) { console.warn(`[settings-resolver] settings state candidates unreadable for ${brokerageId}:`, e) }
  const out = decideCanonicalBrokerageState({ record, primaryState, complianceStateCode })
  if (out.flag) console.warn(`[settings-resolver] brokerage ${brokerageId}: ${out.flag}`)
  return out
}

/**
 * PURE. The jurisdiction of ONE deal: the PROPERTY's state when known (D03 — it decides forms and settlement roles), else the
 * brokerage's canonical state, labelled as such. A property state that differs from the brokerage's is NOT an inconsistency
 * (brokerages close out of state); a brokerage fallback that is itself inconsistent or unverified carries its flag.
 */
export function resolveTransactionJurisdiction(input: { propertyState: unknown; brokerage: CanonicalBrokerageState | null }): { state: string | null; source: "property" | "brokerage_account" | null; flag: string | null } {
  const prop = stateCodeOf(input.propertyState)
  if (prop) return { state: prop, source: "property", flag: null }
  const b = input.brokerage
  if (b?.state) return { state: b.state, source: "brokerage_account", flag: `The property's state is not on file, so the brokerage's state (${b.state}) was used${b.flag ? ` — ${b.flag}` : "."}` }
  return { state: null, source: null, flag: b?.flag ?? "Neither the property's state nor the brokerage's state is on file." }
}

/**
 * The brokerage's ONE canonical state (readCanonicalBrokerageState). Returns null if none — callers must guard.
 */
export async function getPrimaryState(
  brokerageId: string
): Promise<string | null> {
  return (await readCanonicalBrokerageState(brokerageId)).state
}

/**
 * The canonical state with a hard guard: refuses when none is on file AND when the sources disagree (an inconsistent state is
 * flagged, never silently used for a state-dependent operation).
 */
export async function getRequiredPrimaryState(
  brokerageId: string
): Promise<string> {
  const c = await readCanonicalBrokerageState(brokerageId)
  if (!c.state || c.inconsistent) {
    throw new Error(`[settings-resolver] Brokerage ${brokerageId}: ${c.flag ?? "no state is on file — set the state on the brokerage account before running state-dependent operations."}`)
  }
  return c.state
}

/** Whether closing is handled by title company, escrow, or attorney */
export async function getClosingEntityType(
  brokerageId: string
): Promise<ClosingEntityType> {
  return (await getBrokerageSettings(brokerageId)).closing_entity_type
}

/** Full compliance configuration including federal, state, and custom levels */
export async function getComplianceLevels(
  brokerageId: string
): Promise<ComplianceLevels> {
  return (await getBrokerageSettings(brokerageId)).compliance_levels
}

/** SLA windows and escalation thresholds for the lead and transaction pipeline */
export async function getPipelineSettings(
  brokerageId: string
): Promise<PipelineSettings> {
  return (await getBrokerageSettings(brokerageId)).pipeline_settings
}

/**
 * Financial calculation defaults. NO CALLER (wave 159, lane 159C follow-up 2: no static or dynamic import, no barrel
 * importer, no self-call), and it no longer carries a closing-cost percent (see the FinancialDefaults tombstone). Retiring
 * the export itself is a census change in scripts/orphan-export-baseline.json — the integrator's re-baseline, not a lane's.
 */
export async function getFinancialDefaults(
  brokerageId: string
): Promise<FinancialDefaults> {
  return (await getBrokerageSettings(brokerageId)).financial_defaults
}

/** Authority routing: is compliance handled internally or by the provider? */
export async function getComplianceAuthority(
  brokerageId: string
): Promise<AuthorityMode> {
  return (await getBrokerageSettings(brokerageId)).compliance_authority
}

/** Authority routing: is commission calculation handled internally or by the provider? */
export async function getCommissionAuthority(
  brokerageId: string
): Promise<AuthorityMode> {
  return (await getBrokerageSettings(brokerageId)).commission_authority
}

/** Authority routing: is accounting export handled internally or by the provider? */
export async function getAccountingAuthority(
  brokerageId: string
): Promise<AuthorityMode> {
  return (await getBrokerageSettings(brokerageId)).accounting_authority
}

// ─────────────────────────────────────────────────────────────
// Specific Pipeline Setting Getters
// ─────────────────────────────────────────────────────────────

/** Get offer expiration hours from pipeline settings */
export async function getOfferExpirationHours(
  brokerageId: string
): Promise<number> {
  const settings = await getPipelineSettings(brokerageId)
  return settings.offer_expiration_hours
}

/** Get stale lead warning threshold in days */
export async function getStaleLeadWarningDays(
  brokerageId: string
): Promise<number> {
  const settings = await getPipelineSettings(brokerageId)
  return settings.stale_lead_warning_days
}

/** Get financial verification SLA in hours */
export async function getFinancialVerificationSLAHours(
  brokerageId: string
): Promise<number> {
  const settings = await getPipelineSettings(brokerageId)
  return settings.financial_verification_sla_hours
}

/**
 * VOICE ACCESS POLICY (owner): the voice assistant is principal/agent-scoped
 * by default; the principal may EXPAND it to additional tenant staff roles
 * (TC, compliance_officer, …), and platform staff always have it. This getter
 * returns the sanitized expansion list — only roles from
 * EXPANDABLE_VOICE_ROLES survive, so a corrupted settings row can never
 * smuggle in contact/portal personas.
 */
export async function getVoiceAssistantExpandedRoles(
  brokerageId: string
): Promise<string[]> {
  const settings = await getBrokerageSettings(brokerageId)
  const allowed = new Set<string>(EXPANDABLE_VOICE_ROLES)
  return settings.voice_assistant_expanded_roles.filter((r) => allowed.has(r))
}

// ─────────────────────────────────────────────────────────────
// Convenience: Load Full Settings Once, Destructure Locally
//
// Use this pattern in files that need multiple settings values
// to avoid making N separate async calls:
//
//   const settings = await getBrokerageSettings(brokerageId)
//   const { closing_entity_type, compliance_levels, pipeline_settings } = settings
//
// ─────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────
// THE THROWING VARIANTS (merged here from lib/brokerage/get-required-providers.ts, wave 157, lane 157P — CLAUDE.md §1 case 1:
// the duplicate's one capability the survivor lacked, moved onto the survivor before the duplicate was deleted). For a caller
// that cannot proceed without the setting: no Dotloop fallback, no silent default — an unset value throws.
// (getRequiredAccountingProvider was the duplicate's spelling of getAccountingProvider above: the same read, re-exported under
// that name by lib/brokerage/index.ts.)
// ─────────────────────────────────────────────────────────────

/** THROWS if not configured — no Dotloop fallback. */
export async function getRequiredTransactionProvider(brokerageId: string): Promise<TransactionProvider> {
  const settings = await getBrokerageSettings(brokerageId)
  if (!settings.transaction_provider) {
    throw new Error(`Brokerage ${brokerageId} must configure transaction_provider in settings`)
  }
  return settings.transaction_provider
}

/** THROWS if not configured. */
export async function getRequiredClosingEntityType(brokerageId: string): Promise<ClosingEntityType> {
  const settings = await getBrokerageSettings(brokerageId)
  if (!settings.closing_entity_type) {
    throw new Error(`Brokerage ${brokerageId} must configure closing_entity_type in settings`)
  }
  return settings.closing_entity_type
}
