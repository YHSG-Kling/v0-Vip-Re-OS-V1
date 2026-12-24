// WAVE 158 (lane 158P, the app import budget): no app module imports this barrel any more. Its six importers all pulled
// one name, getDefaultCommissionStructure, and now import the DEFINING module
// (lib/brokerage/get-default-commission-structure.ts) — a barrel on an app path compiles every module it re-exports.
// Import the defining module; this file stays as the brokerage settings' published surface and holds the W157-D03 tombstone.
// ─── BROKERAGE SETTINGS (canonical source) ────────────────────────────────────
export type {
  TransactionProvider,
  TransactionMode,
  AuthorityMode,
  AccountingProvider,
  ClosingEntityType,
  ComplianceLevels,
  PipelineSettings,
  FinancialDefaults,
  BrokerageSettings,
} from "./get-brokerage-settings"
export {
  getBrokerageSettings,
  getTransactionProvider,
  getTransactionMode,
  getAccountingProvider,
  getPrimaryState,
  getRequiredPrimaryState,
  getClosingEntityType,
  getComplianceLevels,
  getPipelineSettings,
  getFinancialDefaults,
  getComplianceAuthority,
  getCommissionAuthority,
  getAccountingAuthority,
  getOfferExpirationHours,
  getStaleLeadWarningDays,
  getFinancialVerificationSLAHours,
} from "./get-brokerage-settings"

// ─── COMMISSION STRUCTURE ─────────────────────────────────────────────────────
export type { CommissionStructureResolved } from "./get-default-commission-structure"
export { getDefaultCommissionStructure } from "./get-default-commission-structure"

// ─── REQUIRED PROVIDERS ───────────────────────────────────────────────────────
// TOMBSTONE (wave 157, lane 157P — CLAUDE.md §1 case 1): lib/brokerage/get-required-providers.ts is deleted. It duplicated the
// survivor's getTransactionProvider / getAccountingProvider / getClosingEntityType (lib/brokerage/get-brokerage-settings.ts) and
// added the THROWING variants; those were merged onto the survivor first (get-brokerage-settings.ts getRequiredTransactionProvider /
// getRequiredClosingEntityType, at the end of that file). The three names this barrel exported are unchanged.
export {
  getRequiredTransactionProvider,
  getAccountingProvider as getRequiredAccountingProvider,
  getRequiredClosingEntityType,
} from "./get-brokerage-settings"

// ─── ADVERTISING / COMPLIANCE IDENTITY ────────────────────────────────────────
// The one resolver for "who is advertising" — brokerage name/DBA/license plus
// the acting agent's own license, from the SESSION user. The survivor the five
// duplicated brokerage-identity selects collapse into.
export type { BrokerageComplianceIdentity } from "./compliance-identity"
export { resolveBrokerageComplianceIdentity } from "./compliance-identity"

// ─── REQUIRED STATE ───────────────────────────────────────────────────────────
// TOMBSTONE (wave 157, lane 157R.1 — owner ruling D03): lib/brokerage/get-required-state.ts (getRequiredPrimaryState /
// getPrimaryState over brokerages.state, re-exported here as getRequiredState / getState, with no caller) is deleted. Its job —
// the account record's state, with a throwing variant — is merged onto the ONE canonical reader, readCanonicalBrokerageState at
// lib/brokerage/get-brokerage-settings.ts (getPrimaryState / getRequiredPrimaryState there now answer through it, and the
// throwing variant also refuses an INCONSISTENT state). Both survivors are exported above.
