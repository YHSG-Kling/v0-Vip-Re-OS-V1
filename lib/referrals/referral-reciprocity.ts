// lib/referrals/referral-reciprocity.ts
//
// REFERRAL THANKS — the pure engine (the module keeps its name: the cron, the runner and the proof import it).
//
// LANE FX-C (wave 159, legal item — RESPA §8: no thing of value, INCLUDING business sent back, may be given for the referral of
// settlement-service business). TOMBSTONE: this engine used to be a "reciprocity" tracker — it counted a partner's INBOUND
// referrals (referral_partners.total_referrals_received) against our OUTBOUND business to them (vendor_bookings through the
// vendor link) and told the agent to "reciprocate a top referrer" / "ask for two-way referrals". For a settlement-service partner
// (lender, title, inspector, attorney …) that is precisely a referral tied to business sent back. The outbound side, the
// one-sided / balanced verdicts, the imbalance and the "link them to track whether you're reciprocating" advice are GONE; no
// survivor carries them, on purpose. What remains is what is lawful for every partner: a partner who has referred clients is
// THANKED — a note or a call, never business, a referral or anything of value in return.
//
// PURE (no I/O): given each partner's received count, say who is worth a thank-you. The runner does the I/O.

export type ReciprocityStatus =
  | "thank_referrer" // they have referred clients — thank them (never anything of value in return)
  | "insufficient" // not enough referral history yet

export interface PartnerReciprocityInput {
  partnerId: string
  partnerName: string | null
  partnerType: string | null
  /** referrals the partner SENT the agent (referral_partners.total_referrals_received) — the ONLY count this engine reads. */
  received: number
}

export interface PartnerReciprocity {
  partnerId: string
  partnerName: string | null
  partnerType: string | null
  received: number
  status: ReciprocityStatus
  /** worth a thank-you nudge to the keeping agent */
  flagged: boolean
  message: string
}

// One stray referral is not a relationship to thank on a schedule.
export const MIN_RECEIVED = 2

function name(p: PartnerReciprocityInput): string {
  return p.partnerName ?? "this partner"
}

/** The RESPA line every thank-you nudge carries (one sentence, one place). */
export const REFERRAL_THANKS_RESPA_LINE =
  "Thank them with a note or a call — never business, a referral or anything of value in return: a referral is never tied to business sent back (RESPA §8)."

/** Classify one partner. Pure. Reads the inbound count ONLY — nothing we send them is ever weighed against it. */
export function classifyReciprocity(p: PartnerReciprocityInput): PartnerReciprocity {
  const base = { partnerId: p.partnerId, partnerName: p.partnerName, partnerType: p.partnerType, received: p.received }
  if (p.received >= MIN_RECEIVED) {
    return {
      ...base, status: "thank_referrer", flagged: true,
      message: `${name(p)} has referred ${p.received} client${p.received === 1 ? "" : "s"} to you. ${REFERRAL_THANKS_RESPA_LINE}`,
    }
  }
  return { ...base, status: "insufficient", flagged: false, message: `Not enough referral history with ${name(p)} yet.` }
}

export interface ReciprocityReport {
  partners: PartnerReciprocity[]
  /** the partners worth a thank-you, most referrals first */
  flagged: PartnerReciprocity[]
}

/** Classify a whole book of partners and surface who to thank. Pure. */
export function buildReciprocityReport(inputs: PartnerReciprocityInput[]): ReciprocityReport {
  const partners = inputs.map(classifyReciprocity)
  const flagged = partners.filter((p) => p.flagged).sort((a, b) => b.received - a.received)
  return { partners, flagged }
}

/** Normalize a name for an exact-name comparison (the runner's partner ↔ vendor link SUGGESTION — never a write). */
export function normalizeName(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}
