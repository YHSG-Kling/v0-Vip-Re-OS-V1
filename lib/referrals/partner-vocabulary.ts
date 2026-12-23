/**
 * lib/referrals/partner-vocabulary.ts
 *
 * "ADD PARTNER" THREW ON EVERY SURFACE THAT OFFERED IT.
 *
 * referral_partners has two CHECK constraints, and two of the three UIs that
 * create a partner sent values that satisfy NEITHER:
 *
 *   app/dashboard/agent/referrals/page.tsx offered
 *     PARTNER_TYPES   = ["Lender","Title","Attorney","Inspector","Agent","Other"]
 *     AGREEMENT_TYPES = ["Commission Split","Flat Fee","Reciprocal","Other"]
 *   — DISPLAY labels, Title Case, none of them storable.
 *
 *   app/dashboard/referrals/.../referral-pipeline-panel.tsx hard-coded
 *     partnerType: "individual", agreementType: "referral"
 *   — neither value exists in either constraint.
 *
 * Verified live against pg_constraint:
 *   referral_partners_partner_type_check   → real_estate_agent | mortgage_broker |
 *     title_company | home_inspector | contractor | insurance_agent | attorney |
 *     property_manager | other | sphere (m1591, applied live 2026-12-22)
 *   referral_partners_agreement_type_check → reciprocal | one_way | paid | informal
 *
 * So every "Add Partner" from those two screens raised
 * `violates check constraint "referral_partners_agreement_type_check"`, and in the
 * pipeline panel it took the whole add-referral flow down with it.
 *
 * The lesson this file exists to prevent: a picker must store a VALUE and show a
 * LABEL. Storing the label is how a dropdown that looks right writes a row the
 * database refuses.
 *
 * MIRRORS the two live CHECK constraints. Adding a member here without the
 * matching migration produces a value the database rejects.
 */
import { VENDOR_CATEGORIES, type VendorCategory } from "@/lib/kernel/vendor-categories" // pure — the promotion's inverse map (lane SP2)
import { SPHERE_PARTNER_TYPE, SPHERE_PARTNER_WRITTEN_AGREEMENT, isSpherePartner } from "@/lib/contact-types" // pure — THE sphere kind (lane FX-B)

export type ReferralPartnerType =
  | "real_estate_agent"
  | "mortgage_broker"
  | "title_company"
  | "home_inspector"
  | "contractor"
  | "insurance_agent"
  | "attorney"
  | "property_manager"
  | "other"
  | typeof SPHERE_PARTNER_TYPE

export type ReferralAgreementType =
  | "reciprocal"
  | "one_way"
  | "paid"
  | "informal"

/** value → label. The value is what is stored; the label is what is shown. */
export const REFERRAL_PARTNER_TYPES: Array<{ value: ReferralPartnerType; label: string }> = [
  { value: "real_estate_agent", label: "Real Estate Agent" },
  { value: "mortgage_broker",   label: "Lender / Mortgage Broker" },
  { value: "title_company",     label: "Title Company" },
  { value: "home_inspector",    label: "Home Inspector" },
  { value: "contractor",        label: "Contractor" },
  { value: "insurance_agent",   label: "Insurance Agent" },
  { value: "attorney",          label: "Attorney" },
  { value: "property_manager",  label: "Property Manager" },
  { value: "other",             label: "Other" },
  // Lane FX-B (owner: "Add sphere type" — m1591): THE sphere KIND. A friend, family member or neighbor the agent keeps personally;
  // never a fee, never a paid agreement (referral_partners_sphere_carries_no_money). partnerTypeForCardProfession never returns
  // it: a card's profession is professional.
  { value: SPHERE_PARTNER_TYPE,  label: "Sphere of influence — friend, family or neighbor" },
]

/**
 * value → label for the agreement.
 *
 * Note what is NOT here: "Commission Split" and "Flat Fee". Those describe HOW a
 * referral fee is calculated, which lives on referral_fee_percent /
 * referral_fee_amount — not what KIND of agreement this is. Offering them as
 * agreement types is what produced the unstorable values.
 */
export const REFERRAL_AGREEMENT_TYPES: Array<{ value: ReferralAgreementType; label: string }> = [
  { value: "reciprocal", label: "Reciprocal — we refer to each other" },
  { value: "one_way",    label: "One-way — we refer to them" },
  { value: "paid",       label: "Paid — a fee is owed on a closed referral" },
  { value: "informal",   label: "Informal — no standing arrangement" },
]

// TOMBSTONE (§1.3, 2026-08-31, lane M4): `DEFAULT_REFERRAL_PARTNER_TYPE`
// ("other") and `DEFAULT_REFERRAL_AGREEMENT_TYPE` ("informal") deleted. They
// promised a "caller has no opinion" default, and the live creation path
// decided the OPPOSITE contract: app/actions/referrals/referral-actions.ts
// requires both fields and REFUSES unstorable values through
// isReferralPartnerType / isReferralAgreementType below (after real 23514s
// from invented values — see its comment). A default that silently files a
// partner as "other/informal" is how a vocabulary rots; the refusal is the
// kept behavior, so the defaults had no caller and no future one.

export function isReferralPartnerType(v: string): v is ReferralPartnerType {
  return REFERRAL_PARTNER_TYPES.some((t) => t.value === v)
}

export function isReferralAgreementType(v: string): v is ReferralAgreementType {
  return REFERRAL_AGREEMENT_TYPES.some((t) => t.value === v)
}

/**
 * The agreement values a partner of this type may be offered (lane FX-B). A SPHERE partner has no standing arrangement — only
 * 'informal' (m1591 refuses 'paid'; a reciprocal or one-way agreement is a business arrangement, not a friendship). Every other
 * type is offered the whole vocabulary.
 */
export function agreementTypesForPartnerType(partnerType: string | null | undefined): Array<{ value: ReferralAgreementType; label: string }> {
  return isSpherePartner({ partner_type: partnerType ?? null })
    ? REFERRAL_AGREEMENT_TYPES.filter((a) => a.value === SPHERE_PARTNER_WRITTEN_AGREEMENT)
    : REFERRAL_AGREEMENT_TYPES
}

/**
 * PURE — THE SPHERE CARRIES NO MONEY, said in words BEFORE the database would refuse it (lane FX-B; legal item 3 — a referral fee
 * goes only to a licensee under a written agreement, RESPA §8 for settlement-service business; the DB backstop is m1591's
 * referral_partners_sphere_carries_no_money, 23514). Returns the refusal for a sphere partner that would carry a paid / reciprocal /
 * one-way agreement (the spec: a sphere partner is written with agreement NULL or 'informal'), a commission split or a flat fee;
 * null when nothing is wrong (and for every other type).
 */
export function spherePartnerMoneyRefusal(p: {
  partnerType: string | null | undefined
  agreementType?: string | null
  commissionSplitPercentage?: number | null
  referralFeeFlat?: number | null
}): string | null {
  if (!isSpherePartner({ partner_type: p.partnerType ?? null })) return null
  const agreement = String(p.agreementType ?? "").trim()
  // ANY stored split or fee (even 0) — the m1591 CHECK refuses a non-null value on a sphere row, so the words come first.
  const money = (p.commissionSplitPercentage ?? null) !== null || (p.referralFeeFlat ?? null) !== null
  if (agreement && agreement !== SPHERE_PARTNER_WRITTEN_AGREEMENT) {
    return `A sphere-of-influence partner (friend, family or neighbor) has no standing arrangement — "${referralAgreementTypeLabel(agreement)}" is for a professional partner. Nothing was saved.`
  }
  if (money) {
    return "A sphere-of-influence partner (friend, family or neighbor) is never paid a referral fee or a commission split — a fee goes only to a licensed agent under a written agreement. Thank-you gifts are not recorded here. Nothing was saved."
  }
  return null
}

export function referralPartnerTypeLabel(v: string | null | undefined): string {
  if (!v) return "Partner"
  return REFERRAL_PARTNER_TYPES.find((t) => t.value === v)?.label ?? v
}

export function referralAgreementTypeLabel(v: string | null | undefined): string {
  if (!v) return "—"
  return REFERRAL_AGREEMENT_TYPES.find((t) => t.value === v)?.label ?? v
}

/**
 * PURE — the referral_partners.partner_type a scanned card's PROFESSION files under (wave 159 Dec 22, lane SP — owner: "There are
 * many partners including when a business card is scanned"; "a partner can become a vendor and part of the vendor marketplace and
 * a user of the platform"). The card reader detects the profession (lib/contacts/card-classifier.ts classifyCardSubject: a
 * vendors.category trade, or a real estate agent); this maps it onto the live CHECK's nine values so a later promotion to the
 * vendor bench can use it. A trade with no partner type of its own (a photographer, a stager, a mover …) and a card with no
 * profession (a friend) file as 'other' — the profession itself stays on the scan and in the partner's notes. Never invents one.
 */
const CARD_TRADE_PARTNER_TYPE: Readonly<Record<string, ReferralPartnerType>> = Object.freeze({
  lender: "mortgage_broker", refinance_lender: "mortgage_broker",
  title: "title_company",
  inspector: "home_inspector",
  attorney: "attorney",
  insurance: "insurance_agent",
  property_management: "property_manager",
  contractor: "contractor", plumber: "contractor", roofer: "contractor", hvac: "contractor", electrician: "contractor",
  painter: "contractor", flooring: "contractor", handyman: "contractor",
})
export function partnerTypeForCardProfession(input: { vendorCategory?: string | null; realEstateAgent?: boolean }): ReferralPartnerType {
  if (input.realEstateAgent) return "real_estate_agent"
  return CARD_TRADE_PARTNER_TYPE[String(input.vendorCategory ?? "").trim().toLowerCase()] ?? "other"
}

/**
 * PURE — the vendors.category values a PARTNER may be promoted onto (wave 159 Dec 22, lane SP2 — owner: "a partner can become a
 * vendor and part of the vendor marketplace"). DERIVED, never restated: the inverse of CARD_TRADE_PARTNER_TYPE above over the live
 * vendors.category vocabulary (lib/kernel/vendor-categories.ts VENDOR_CATEGORIES), so the two directions cannot disagree. One
 * candidate → the promotion uses it; several (a mortgage broker → lender / refinance lender; a contractor → the eight trades;
 * 'other' → every trade with no partner type of its own) → staff choose one; NONE → the promotion is refused in words. A real
 * estate agent has none: an agent joins through recruiting, never the vendor bench.
 */
export function vendorCategoriesForPartnerType(partnerType: string | null | undefined): VendorCategory[] {
  const t = String(partnerType ?? "").trim()
  if (!isReferralPartnerType(t) || t === "real_estate_agent") return []
  return VENDOR_CATEGORIES.filter((c) => partnerTypeForCardProfession({ vendorCategory: c }) === t)
}
