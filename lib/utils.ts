import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 159 (lane 159K3 — COPY-AUDIT.tsv, lane 159L): A STORED KEY IS NEVER SHOWN AS WRITTEN.
// The audit found portal and compliance screens printing database keys ("in_progress", "UNDER_CONTRACT", "buyer_attorney")
// or the underscore-to-space trick ("pest control" in lower case). This is the ONE label map those screens read: the stored
// vocabularies they print (scripts/check-vocabularies.ts — offers / vendor_assignments / transaction_milestones status,
// transactions.stage, transaction_participants.party_role, vendors.category, severities) each have an English label here.
// A key not in the map is written as words in sentence case with its acronyms kept (never the raw key). Pure; no import.
// ─────────────────────────────────────────────────────────────────────────────

const PLAIN_LABELS: Readonly<Record<string, string>> = Object.freeze({
  // statuses (offers, vendor_assignments, transaction_milestones, checklist items)
  pending: "Pending", submitted: "Submitted", accepted: "Accepted", countered: "Countered", rejected: "Not accepted",
  withdrawn: "Withdrawn", draft: "Draft", expired: "Expired", confirmed: "Confirmed", in_progress: "In progress",
  completed: "Done", cancelled: "Cancelled", overdue: "Overdue", active: "Active", closed: "Closed",
  // transactions.stage
  under_contract: "Under contract", inspection: "Inspection", appraisal: "Appraisal", financing_pending: "Waiting on financing",
  closing_prep: "Getting ready to close", lost: "Did not close",
  // transaction_participants.party_role and the closing team
  buyer_attorney: "Buyer's attorney", seller_attorney: "Seller's attorney", lender_attorney: "Lender's attorney",
  settlement_attorney: "Settlement attorney", escrow_company: "Escrow company", title_company: "Title company",
  other_settlement_entity: "Settlement company", lender: "Lender", transaction_coordinator: "Transaction coordinator",
  buyer_agent: "Buyer's agent", seller_agent: "Seller's agent", listing_agent: "Listing agent", agent: "Agent",
  // vendors.category (the ones whose words alone would read wrong)
  "3d_tour": "3D tour", refinance_lender: "Refinance lender", tax_pro: "Tax professional", pest_control: "Pest control",
  home_warranty: "Home warranty", property_management: "Property management", smart_home: "Smart home",
  // severities
  urgent: "Urgent", high: "High", medium: "Medium", low: "Low", critical: "Critical", warning: "Warning", info: "Note", error: "Problem",
})
/** Words that keep their capitals when a key is written out. */
const KEEP_CAPS: Readonly<Record<string, string>> = Object.freeze({
  hoa: "HOA", hvac: "HVAC", "3d": "3D", ai: "AI", tc: "TC", isa: "ISA", mls: "MLS", cda: "CDA", trid: "TRID", va: "VA", fha: "FHA", usda: "USDA", pmi: "PMI",
})

/** PURE. A stored key → the English a person reads. Empty → "" (the caller decides what an absent value says). */
export function plainLabel(value: string | null | undefined): string {
  const raw = String(value ?? "").trim()
  if (!raw) return ""
  const key = raw.toLowerCase()
  if (PLAIN_LABELS[key]) return PLAIN_LABELS[key]
  if (!/[_]/.test(raw) && raw !== raw.toUpperCase() && raw !== key) return raw // already written words ("Final walkthrough")
  const words = key.split(/[_\s]+/).filter(Boolean).map((w) => KEEP_CAPS[w] ?? w)
  const first = words[0] ?? ""
  return [first === first.toLowerCase() ? first.charAt(0).toUpperCase() + first.slice(1) : first, ...words.slice(1)].join(" ")
}
