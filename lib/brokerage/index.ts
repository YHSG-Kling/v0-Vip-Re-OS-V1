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
export {
  getRequiredTransactionProvider,
  getAccountingProvider as getRequiredAccountingProvider,
  getClosingEntityType as getRequiredClosingEntityType,
} from "./get-required-providers"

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
