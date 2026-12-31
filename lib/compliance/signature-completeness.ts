/**
 * lib/compliance/signature-completeness.ts
 *
 * "IS IT ACTUALLY SIGNED?" — asked in one place, answered the same way everywhere.
 *
 * A listing is taken on when the agreement is signed AND initialed by both the
 * listing agent and the seller. That question gets asked by the scanner's gate,
 * and it gets asked again by any surface that wants to tell an agent why their
 * listing has not gone live. Two implementations of it would eventually disagree,
 * and the disagreement would be invisible: one would say signed, the other would
 * not, and a listing would either go live unsigned or never go live at all.
 *
 * This module is client-safe on purpose (no `server-only`), so the predicate the
 * gate uses is the predicate a panel can show — and so it can be proven directly
 * rather than through a source scan.
 *
 * THE SAFETY DIRECTION IS DELIBERATE. Absence is NOT consent. A missing entry, a
 * malformed blob, a null — every one of them reads as "not signed". The scanner
 * is an AI reading a PDF; when it cannot find a signature block, the honest
 * answer is that we have not verified a signature, and a listing must not go
 * live on an answer we do not have.
 */

import { normalizeStateCode } from "@/lib/offers/regional-closing-costs"

/** Parties whose signature AND initials a listing agreement requires. */
export const LISTING_AGREEMENT_PARTIES = ["agent", "seller"] as const
// TOMBSTONE (§1.3, 2026-08-31, lane M4): derived type `ListingAgreementParty`
// deleted — never named by any consumer; the checker below iterates
// LISTING_AGREEMENT_PARTIES (the live const) directly. Re-derive when a typed
// consumer arrives.

export interface SignatureEntry {
  signer_role?: string | null
  signer_name?: string | null
  signed?: boolean | null
}

export interface InitialEntry {
  signer_role?: string | null
  all_required_initials_present?: boolean | null
}

export interface SignatureCompleteness {
  signatures?: SignatureEntry[]
  initials?:   InitialEntry[]
}

export interface ExecutionVerdict {
  /** True only when EVERY required party has both signed and initialed. */
  executed: boolean
  /** Human-readable list of what is missing, e.g. "seller initials". */
  missing: string[]
}

/**
 * Has every required party signed AND initialed?
 *
 * @param signatureCompleteness the raw `documents.signature_completeness` blob.
 *        Anything unparseable — null, a string, an array, a missing key — yields
 *        a NOT-executed verdict listing every requirement as missing.
 * @param parties override the required parties (defaults to agent + seller).
 */
export function evaluateExecution(
  signatureCompleteness: unknown,
  parties: readonly string[] = LISTING_AGREEMENT_PARTIES,
): ExecutionVerdict {
  const sc =
    signatureCompleteness && typeof signatureCompleteness === "object" && !Array.isArray(signatureCompleteness)
      ? (signatureCompleteness as SignatureCompleteness)
      : {}

  const signatures = Array.isArray(sc.signatures) ? sc.signatures : []
  const initials   = Array.isArray(sc.initials)   ? sc.initials   : []
  const roleOf = (r: { signer_role?: string | null }) => String(r?.signer_role ?? "").trim().toLowerCase()

  const missing: string[] = []
  for (const party of parties) {
    // `=== true` is load-bearing: a truthy-but-not-true value (the string
    // "false", 1, "yes") must not be read as a signature.
    if (!signatures.some((s) => roleOf(s) === party && s?.signed === true)) {
      missing.push(`${party} signature`)
    }
    if (!initials.some((i) => roleOf(i) === party && i?.all_required_initials_present === true)) {
      missing.push(`${party} initials`)
    }
  }

  // EVERY NAMED PARTY, NOT ONE OF THEM (wave 160, pilot A): a signature block the reading found blank — a co-buyer's, a second
  // seller's — is a signature still owed, although another person of the same side signed.
  for (const s of signatures) {
    const role = roleOf(s).replace(/^co[_ -]?/, "")
    if (parties.includes(role) && s?.signed === false && !missing.includes(`${role} signature`)) missing.push(`${String(s.signer_name ?? "").trim() || `a second ${role}`}'s ${role} signature`)
  }

  return { executed: missing.length === 0, missing }
}

/**
 * SPOUSAL JOINDER (wave 160, pilot A). Source: docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md § "Spouse joinder (for Pilot A)".
 * Three triggers for a married owner: HOMESTEAD (the home, whoever holds title), COMMUNITY property (home or not) and DOWER (any
 * real property; only the spouse's own signature releases it). Unlisted states impose nothing. `verified: false` rows are enforced
 * anyway and shown as not yet confirmed by counsel. It bites on the purchase agreement, the seller counter and the deed, never on
 * the listing agreement.
 */
export type JoinderTrigger = "homestead" | "community" | "dower"
const row = (trigger: JoinderTrigger, citation: string, verified = true, also?: { trigger: JoinderTrigger; citation: string }, note?: string, read?: string) => ({ trigger, citation, verified, also, note, read })
export const SPOUSAL_JOINDER_STATES: Record<string, ReturnType<typeof row>> = {
  FL: row("homestead", "Fla. Const. art. X § 4(c)"),
  TX: row("homestead", "Tex. Fam. Code § 5.001"),
  WI: row("homestead", "Wis. Stat. § 706.02(1)(f)", false),
  MN: row("homestead", "Minn. Stat. § 507.02"),
  IA: row("homestead", "Iowa Code § 561.13"),
  KS: row("homestead", "Kan. Const. art. 15 § 9"),
  OK: row("homestead", "16 O.S. § 4(A)"),
  NE: row("homestead", "Neb. Rev. Stat. § 40-104"),
  ND: row("homestead", "N.D.C.C. § 47-18-05"),
  VT: row("homestead", "27 V.S.A. § 141(a)"),
  AL: row("homestead", "Ala. Code § 6-10-3", false),
  MS: row("homestead", "Miss. Code § 89-1-29", false),
  AZ: row("community", "A.R.S. § 25-214(C)(1)"),
  CA: row("community", "Cal. Fam. Code § 1102(a)"),
  ID: row("community", "Idaho Code § 32-912"),
  LA: row("community", "La. Civ. Code art. 2347", false),
  NV: row("community", "NRS 123.230(3)"),
  NM: row("community", "NMSA 1978 § 40-3-13(A)", false),
  WA: row("community", "RCW 26.16.030(3)"),
  OH: row("dower", "Ohio Rev. Code § 2103.02"),
  KY: row("dower", "KRS 392.020", false),
  // Both Arkansas triggers; the stricter (dower) decides. Verified by the legal lane.
  AR: row("dower", "Ark. Code § 18-12-402", true, { trigger: "homestead", citation: "Ark. Code § 18-12-403" },
    "The spouse joins the instrument or conveys by separate document. The notarized acknowledgment is taken on the deed or mortgage at closing; signing here does not satisfy it.",
    "read 2026-12-30: Justia, FindLaw and the text of Act 1164 of 1993"),
}

/**
 * THE FACTS a person can record, and where each REMOVES the requirement. Only these count: `contacts.marital_status` is also
 * written by data enrichment (a modelled estimate, lib/lead-pipeline/enrichment-column-map.ts), so the gate never reads it.
 * In a dower state only "not married" clears it, which is a status and not an exemption from a married owner's dower.
 */
export const SPOUSE_JOINDER_FACTS: Record<string, { label: string; triggers: JoinderTrigger[] }> = {
  married: { label: "The seller is married (name the spouse, who then signs)", triggers: [] },
  unmarried: { label: "The seller is not married", triggers: ["homestead", "community", "dower"] },
  not_homestead: { label: "The property is not the seller's homestead", triggers: ["homestead"] },
  separate_property: { label: "The property is the seller's separate property", triggers: ["community"] },
  recorded_instrument: { label: "A power of attorney, court order or waiver is recorded", triggers: ["homestead", "community"] },
}

/** `listings.metadata.spouse_joinder`: a FACT, who stated it and when, recorded by the agent. Never the spouse's signature. */
export interface SpouseJoinderStatement { fact?: string; stated_by?: string; spouse_name?: string; spouse_email?: string; attested_by?: string; at?: string }

/** PURE. Has a recorded fact removed the requirement in this state? */
export function spouseExempt(state: string | null, attestation: SpouseJoinderStatement | null): boolean {
  const rule = SPOUSAL_JOINDER_STATES[normalizeStateCode(state) ?? ""]
  return !!rule && !!SPOUSE_JOINDER_FACTS[attestation?.fact ?? ""]?.triggers.includes(rule.trigger)
}

export const PROPERTY_STATE_UNKNOWN = "Property state unknown: record the property's state before the seller signs, because some states require the spouse to sign."

/** PURE. Why this signer is not the recorded spouse, or null when the email is the recorded one and the name matches it. */
export function recordedSpouseMismatch(signer: { name: string; email: string }, recorded: SpouseJoinderStatement | null | undefined): string | null {
  const name = recorded?.fact === "married" ? recorded.spouse_name?.trim() : "", email = recorded?.fact === "married" ? recorded.spouse_email?.trim().toLowerCase() : ""
  if (!name || !email) return `${signer.name} was added as Spouse, but no spouse's name and email are recorded on the listing. Record them first.`
  if (signer.email.trim().toLowerCase() !== email) return `${signer.name} <${signer.email}> was added as Spouse and is not the spouse recorded on this listing, ${name}.`
  if (missingSigners([name], [signer.name]).length) return `Held for staff review: the Spouse signer at ${signer.email} is named ${signer.name}, but the recorded spouse is ${name}.`
  return null
}

/** PURE. What the spouse does in this state, in ONE wording: the page's heading and recital, the button and the hold all say it. */
export function spouseJoinderTerm(state: string | null): { title: string; what: string; recital: (spouse: string, seller: string) => string } {
  const code = normalizeStateCode(state) ?? ""
  const rule = SPOUSAL_JOINDER_STATES[code]
  const cite = rule ? [rule.citation, rule.also?.citation].filter(Boolean).join(" and ") : ""
  const of = (spouse: string, seller: string) => `I, ${spouse}, spouse of ${seller},`
  if (rule?.trigger === "dower" && rule.also) return { title: "Release of dower and homestead", what: "the release of dower and homestead", recital: (s, o) => `${of(s, o)} release my dower and join in the conveyance of the homestead in the property described above, for its sale under the contract identified above (${cite}). The notarized acknowledgment is taken on the deed at closing; this signature does not replace it.` }
  if (rule?.trigger === "dower") return { title: "Release of dower", what: "the release of dower", recital: (s, o) => `${of(s, o)} release my dower in the property described above, for its sale under the contract identified above (${cite}).` }
  if (rule?.trigger === "community") return { title: "Spousal consent to sale of community property", what: "the spousal consent", recital: (s, o) => `${of(s, o)} consent to and join in the sale of our community property described above under the contract identified above (${cite}).` }
  if (rule?.trigger === "homestead") return { title: "Spousal joinder for homestead property", what: "the spousal joinder", recital: (s, o) => `${of(s, o)} join in and consent to the sale of the homestead described above under the contract identified above (${cite}).` }
  return { title: "Spouse joinder", what: "the spouse joinder", recital: (s, o) => `${of(s, o)} join in the sale of the property described above under the contract identified above.` }
}

/** PURE. Why a paper the seller signs cannot go out yet over a spouse, or null. Marital status comes only from the recorded fact. */
export function spousalJoinderHold(input: { state: string | null; sellers: string[]; signers: Array<{ role: string; email: string; name: string }>; attestation: SpouseJoinderStatement | null }): string | null {
  if (input.sellers.length === 0) return null
  // a state nobody recorded, or one the one normaliser does not know, is never read as "no rule"
  const state = normalizeStateCode(input.state)
  if (!state) return PROPERTY_STATE_UNKNOWN
  const rule = SPOUSAL_JOINDER_STATES[state]
  if (!rule || spouseExempt(state, input.attestation)) return null
  // only the RECORDED spouse's own signature clears the hold; the label "Spouse" on a signer proves nothing
  const added = input.signers.filter((s) => s.role === "spouse" && s.email.trim() && s.name.trim())
  if (added.length) {
    const wrong = added.map((s) => recordedSpouseMismatch(s, input.attestation))
    return wrong.includes(null) ? null : wrong[0]
  }
  const married = input.attestation?.fact === "married"
  const cite = `${state}: ${rule.citation}${rule.also ? ` and ${rule.also.citation} (${rule.also.trigger})` : ""}`
  const unconfirmed = !rule.verified ? " Rule not yet confirmed by counsel." : ""
  const remedy = rule.trigger === "dower" ? "The spouse's own signature releases dower; no statement replaces it." : "Or record the fact that removes the requirement."
  const who = input.sellers.join(" and ")
  const note = rule.note ? ` ${rule.note}` : ""
  if (married) return `The spouse of ${who} has not been added to sign (${cite}). Add the spouse as a signer with the role Spouse. ${remedy}${note}${unconfirmed}`
  return `Confirm the seller's marital status: ${state} may require the spouse of ${who} to sign (${cite}). ${remedy}${note}${unconfirmed}`
}

const nameKey = (n: string) => { const t = n.toLowerCase().replace(/[^a-z\s'-]/g, " ").trim().split(/\s+/); return `${t[0]} ${t[t.length - 1]}` }

/** PURE: "Aisha Morgan", "Morgan, Aisha", "Aisha and Sam Morgan" and "A B; C D" as people. A single given name before "and"
 *  shares the surname after it. */
export function peopleNamed(value: string): string[] {
  return value.split(";").flatMap((part) => {
    const plain = part.replace(/,?\s+(jr|sr|ii|iii|iv)\.?(?=\s*($|,|&|\band\b))/gi, "")
    const inverted = plain.match(/^\s*([^,\s]+)\s*,\s*([^,]+?)\s*$/)
    if (inverted) return inverted[2].split(/\s+(?:and|&)\s+/i).map((given) => `${given.trim()} ${inverted[1]}`)
    const people = plain.split(/\s+(?:and|&)\s+|,/i).map((n) => n.trim()).filter(Boolean)
    const surname = people.length > 1 ? people[people.length - 1].split(/\s+/).slice(1).join(" ") : ""
    return people.map((n) => (surname && !/\s/.test(n) ? `${n} ${surname}` : n))
  })
}

/** PURE: who in `required` is not among `present`, each named once. Matched on first and last name. */
export function missingSigners(required: string[], present: string[]): string[] {
  const have = new Set(present.flatMap(peopleNamed).map(nameKey))
  return required.flatMap(peopleNamed).filter((n) => !have.has(nameKey(n))).filter((n, i, all) => all.findIndex((x) => nameKey(x) === nameKey(n)) === i)
}

export interface PartySigners {
  /** Every person of that side who has to sign. */
  required: string[]
  /** Those of them (and others of the side) whose signature on THIS offer is on record. */
  signed: string[]
  /** A spouse rule that no name can satisfy yet (unnamed spouse, unconfirmed marital status). */
  hold: string | null
  isCounter: boolean
  /** Set when a spouse has to sign: the rule and, when a record names them, the spouse. */
  joinder: { state: string; trigger: JoinderTrigger | null; citation: string | null; verified: boolean; spouse: string | null; spouseEmail: string | null; note: string | null } | null
}

/**
 * THE REQUIRED SIGNERS OF ONE SIDE (wave 160, pilot A), read from the records that already name the parties: the listing's seller
 * contact and the sellers sent its agreement (`listings.metadata.seller_parties`), the buyers sent the offer
 * (`offers.metadata.buyer_parties`), and every signature block the readings of the chain's paper name. A refused read is returned.
 * BLIND SPOT: a party no record names (an outside listing whose paper names no seller) cannot be required.
 */
export async function partySigners(db: any, input: { brokerageId: string; offerId: string; side: "seller" | "buyer" }): Promise<({ ok: true } & PartySigners) | { ok: false; reason: string }> {
  const chain: any[] = []
  for (let id: string | null = input.offerId; id && chain.length < 12;) {
    const read: { data: any; error: any } = await db.from("offers").select("id, parent_offer_id, listing_id, contact_id, metadata, buyer_signed_at, seller_signed_at, seller_response_type").eq("id", id).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (read.error || !read.data) return { ok: false, reason: read.error?.message ?? "offer not found" }
    chain.push(read.data)
    id = read.data.parent_offer_id ?? null
  }
  const head = chain[0]
  const root = chain[chain.length - 1]
  const listingId = chain.find((o) => o.listing_id)?.listing_id ?? null
  const seller = input.side === "seller"
  const ofSide = (role: unknown) => (seller ? /^((co[_ -]?)?seller|(seller[_ -]?)?spouse)$/i : /^(co[_ -]?)?buyer$/i).test(String(role ?? "").trim())
  const listingRead = listingId && seller ? await db.from("listings").select("state, seller_contact_id, metadata").eq("id", listingId).eq("brokerage_id", input.brokerageId).maybeSingle() : { data: null, error: null }
  if (listingRead.error) return { ok: false, reason: listingRead.error.message }
  const listing = listingRead.data as { state?: string | null; seller_contact_id?: string | null; metadata?: { seller_parties?: Array<{ name: string; role: string }>; spouse_joinder?: SpouseJoinderStatement } } | null
  const contactId = seller ? listing?.seller_contact_id : root.contact_id
  const contactRead = contactId ? await db.from("contacts").select("first_name, last_name").eq("id", contactId).eq("brokerage_id", input.brokerageId).maybeSingle() : { data: null, error: null }
  if (contactRead.error) return { ok: false, reason: contactRead.error.message }
  const contact = contactRead.data as { first_name?: string | null; last_name?: string | null } | null
  const primary = `${contact?.first_name ?? ""} ${contact?.last_name ?? ""}`.trim()

  const papers: Array<{ offerId: string | null; signature_completeness: any }> = []
  for (const o of chain) {
    const docs = await db.from("documents").select("signature_completeness").eq("brokerage_id", input.brokerageId).filter("metadata->>linked_offer_id", "eq", o.id)
    if (docs.error) return { ok: false, reason: docs.error.message }
    papers.push(...(docs.data ?? []).map((d: any) => ({ offerId: o.id, signature_completeness: d.signature_completeness })))
  }
  if (listingId && seller) {
    const agreements = await db.from("documents").select("signature_completeness").eq("brokerage_id", input.brokerageId).eq("listing_id", listingId).eq("document_type", "listing_agreement")
    if (agreements.error) return { ok: false, reason: agreements.error.message }
    papers.push(...(agreements.data ?? []).map((d: any) => ({ offerId: null, signature_completeness: d.signature_completeness })))
  }
  const blocks = papers.flatMap((p) => ((p.signature_completeness as SignatureCompleteness | null)?.signatures ?? []).filter((b) => ofSide(b.signer_role) && String(b.signer_name ?? "").trim()).map((b) => ({ offerId: p.offerId, name: String(b.signer_name), signed: b.signed === true })))
  const recorded = seller ? listing?.metadata?.seller_parties ?? [] : chain.flatMap((o) => ((o.metadata?.buyer_parties ?? []) as string[]).map((name) => ({ name, role: "buyer" })))
  const statement = listing?.metadata?.spouse_joinder ?? null
  const state = normalizeStateCode(listing?.state) ?? ""
  const rule = SPOUSAL_JOINDER_STATES[state]
  // the spouse the agent named with the "married" fact is a required signer by name, sent the agreement or not
  const named = seller && statement?.fact === "married" && (rule || !state) ? statement.spouse_name?.trim() || null : null
  const spouse = recorded.find((r) => r.role === "spouse")?.name ?? named
  const required = missingSigners([primary, ...recorded.map((r) => r.name), named ?? "", ...blocks.map((b) => b.name)].filter(Boolean), [])

  // THIS offer's signatures: what its paper shows signed, who was recorded or sent for it, and the side's own stamp for the
  // primary contact (buyer_signed_at / seller_signed_at or the seller's response).
  const stamped = seller ? !!(head.seller_signed_at || head.seller_response_type) : !!head.buyer_signed_at
  const signed = [
    ...blocks.filter((b) => b.offerId === head.id && b.signed).map((b) => b.name),
    ...(seller ? (head.metadata?.seller_counter_signer?.names ?? []) : head.buyer_signed_at ? (head.metadata?.buyer_parties ?? []) : []),
    ...(stamped && primary ? [primary] : []),
  ] as string[]

  const sellers = [primary || recorded.find((r) => r.role !== "spouse")?.name || "the seller"]
  // a spouse's block this offer's paper shows blank is a signature owed, named or not
  // a blank line is answered by the same person's own signed copy (the release sent to the spouse after acceptance)
  const spouseBlocks = papers.filter((p) => p.offerId === head.id).flatMap((p) => ((p.signature_completeness as SignatureCompleteness | null)?.signatures ?? []).filter((b) => /spouse/i.test(String(b.signer_role ?? ""))))
  const blankSpouse = seller && spouseBlocks.some((b) => b.signed !== true) && !spouseBlocks.some((b) => b.signed === true)
  const hold = seller && listing
    ? (spouse && state ? null : spousalJoinderHold({ state, sellers, signers: [], attestation: statement })) ?? (blankSpouse ? "The spouse's signature block on this paper is blank." : null)
    : blankSpouse ? "The spouse's signature block on this paper is blank." : null
  const joinder = seller && listing && (hold || (spouse && !spouseExempt(state, statement) && (rule || !state)))
    ? { state, trigger: rule?.trigger ?? null, citation: rule?.citation ?? null, verified: rule?.verified ?? true, spouse: spouse ?? null, spouseEmail: statement?.spouse_email?.trim() || null, note: rule?.note ?? null }
    : null
  return { ok: true, required, signed, hold, joinder, isCounter: !!head.parent_offer_id }
}

/** A counter becomes a deal only with EVERY required party of BOTH sides. EVERY accepted offer, counter or not, is held to the
 *  seller's spouse: an original accepted as written forms the same deal. Null when nothing is owed. */
export async function counterSignerGap(db: any, input: { brokerageId: string; offerId: string }): Promise<{ ok: true; gap: string | null } | { ok: false; reason: string }> {
  const gaps: string[] = []
  for (const side of ["seller", "buyer"] as const) {
    const p = await partySigners(db, { ...input, side })
    if (!p.ok) return p
    if (!p.isCounter && side === "buyer") continue
    const missing = missingSigners(p.isCounter ? p.required : p.joinder?.spouse ? [p.joinder.spouse] : [], p.signed)
    if (missing.length) gaps.push(`${side} signature missing from ${missing.join(", ")}`)
    if (p.hold) gaps.push(p.hold.replace(/\.$/, ""))
  }
  return { ok: true, gap: gaps.length ? gaps.join("; ") : null }
}
