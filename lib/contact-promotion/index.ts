// ─── PROMOTION ELIGIBILITY ────────────────────────────────────────────────────
export type { PromotionEligibility } from "./promotion-eligibility"
export { validatePromotionEligibility } from "./promotion-eligibility"

// ─── CONTACT CREATOR ──────────────────────────────────────────────────────────
export type { ContactCreationData } from "./contact-creator"
export { createContactFromLead } from "./contact-creator"

// ─── LEAD DEACTIVATOR ─────────────────────────────────────────────────────────
export { deactivateLead } from "./lead-deactivator"

// ─── PROMOTE LEAD TO CONTACT ──────────────────────────────────────────────────
export type { PromotionResult } from "./promote-lead-to-contact"
export { promoteLeadToContactService } from "./promote-lead-to-contact"

// ─── HISTORY CARRY (link + re-point + move, never duplicate) ──────────────────
export type { HistoryCarryParams, HistoryCarryResult } from "./history-carry"
export {
  CONVERSION_CARRY_OMISSIONS,
  MOVED_HISTORY_TABLES,
  REPOINTED_HISTORY_TABLES,
  carryLeadHistoryToContact,
} from "./history-carry"

// ─── PORTAL ACCESS ON CONVERSION ──────────────────────────────────────────────
export type { PortalAccessParams, PortalAccessResult } from "./portal-access"
export { grantPortalAccessForPromotedContact, PORTAL_EXCLUDED_CONTACT_TYPES } from "./portal-access"

// ─── PROMOTION LOGGER ─────────────────────────────────────────────────────────
export type { PromotionLogData } from "./promotion-logger"
export { logPromotionActivity } from "./promotion-logger"

// ─── THE LEAD↔CONTACT FIELD DICTIONARY (wave 159 QZ10, lane QM1) ─────────────
// Appended at the foot so the file:line references other files hold into this barrel (lines 13–14) stay true.
export type { ContactCreationResult } from "./contact-creator"
export { LEAD_CONTACT_FIELD_DICTIONARY } from "./contact-creator"
