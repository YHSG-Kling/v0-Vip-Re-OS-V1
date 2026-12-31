/**
 * lib/lead-intelligence/visitor-identity-resolver.ts — THE ONE FIRST-PARTY VISITOR IDENTITY RESOLVER (wave 157, lane 157I).
 *
 * Owner (2026-11-30): "We are not using or plan to use leadpipe but this is how we can identify anonymous visitor that I
 * want you to include and not dismiss this capability." The capability the owner wants — knowing WHICH of the tenant's
 * people is on the site, and what they are looking at — is built here the way that actually works for a residential
 * consumer business: a FIRST-PARTY, DETERMINISTIC identity graph. A site session is linked to exactly one known person
 * only through a credential that person used on purpose, and only when it points at one person inside the SAME tenant.
 * Decision memo: docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md. Proof: scripts/wave157-i-guard.ts.
 *
 * SURVIVORS THIS EXTENDS (OS-CONSTITUTION LAW 1/2 — one canonical path, never a fourth):
 *   · decideVisitorLink (lib/lead-intelligence/visitor-link-decision.ts) — Wave 156's uniqueness rule; every credential
 *     that can match more than one row goes through it unchanged.
 *   · openQrPersonalGrant (lib/marketing/tracked-qr.ts) — the sealed, expiring per-recipient grant a tenant prints on a
 *     piece addressed to one person; the only way a scan names someone.
 *   · the match that lived inline in app/api/track/identify/route.ts (form entry), in
 *     lib/lead-intelligence/visitor-email-capture.ts (consented capture) and in app/api/qr/scan/route.ts (personal grant)
 *     — each of those doors now asks THIS function, so the four credentials share one tenant pin, one uniqueness rule and
 *     one opt-out check. The doors keep their own writes (the identify stamp, the signal link, the scan row).
 *
 * WHAT NEVER LINKS (no input exists for it, by design): an IP address, a device or browser trait, a geolocation, a cookie
 * on its own, a household identifier shared by several people, an email nobody confirmed through a consent record, and
 * any outside vendor's match. A probabilistic match from a supplier is a different KIND (see VISITOR_IDENTITY_KINDS) and
 * the dormant contract for it (person-identification-supplier.ts) can never produce a `deterministic_first_party` result.
 *
 * Not server-only: driven with an injected client by scripts/wave157-i-guard.ts. Every read destructures `{ data, error }`
 * (CLAUDE.md §3); a refused read is "cannot decide", never "no one" — nothing links (fail closed, §4).
 */

import type { VisitorIdentityKind } from "@/lib/lead-intelligence/visitor-identity-kinds"

// TOMBSTONE: lib/lead-intelligence/visitor-link-decision.ts merged here (its one importer); this file is the survivor.
/**
 * lib/lead-intelligence/visitor-link-decision.ts — THE rule that decides whether a website visit may be linked to a
 * record the tenant already holds (wave 156, lane 156F; owner: "the anonymous visitor sometimes can be identified using
 * a provider, and if you can't do it, we don't need to include it").
 *
 * A visit is linked to a Contact or Lead ONLY on a first-party act — the visitor typed an email or phone into the
 * tenant's own form (app/api/track/identify/route.ts) or ticked a consented capture (visitor-email-capture.ts) — and
 * ONLY when that act points at exactly one person. Nothing here infers anyone from an IP address, a device, a
 * geolocation or a vendor's identity graph: no such input exists in the signature, by design.
 *
 * PURE (no network, no database) — the two doors that link call it, and scripts/wave156-f-visitor-truth-guard.ts
 * drives it and both doors.
 */

/** What one identifier the visitor supplied resolved to, inside ONE tenant. */
interface IdentifierLookup {
  /** The row ids that identifier matched (the caller reads at most two — two is already "more than one"). */
  ids: string[]
  /** The read was refused (supabase-js RESOLVES refusals — CLAUDE.md §3). */
  refused: boolean
}

type VisitorLinkVerdict =
  | { link: true; id: string }
  | { link: false; reason: "no_match" | "ambiguous_identifier" | "identifiers_disagree" | "lookup_refused" }

/**
 * Link only a CERTAIN match:
 *   · a refused read anywhere → nothing (fail closed — "could not check" is not "no one");
 *   · an identifier that matches two or more rows (a household phone, a shared inbox) → nothing;
 *   · identifiers that resolve to DIFFERENT rows (one person's email, another's phone) → nothing;
 *   · every identifier that matched names the same single row → that row.
 * An identifier that matched nobody does not veto one that matched exactly one (the visitor may have typed a new
 * phone number beside a known email).
 */
export function decideVisitorLink(lookups: IdentifierLookup[]): VisitorLinkVerdict {
  if (lookups.some((l) => l.refused)) return { link: false, reason: "lookup_refused" }
  const matched = lookups.filter((l) => l.ids.length > 0)
  if (matched.length === 0) return { link: false, reason: "no_match" }
  if (matched.some((l) => new Set(l.ids).size > 1)) return { link: false, reason: "ambiguous_identifier" }
  const distinct = new Set(matched.map((l) => l.ids[0]))
  if (distinct.size > 1) return { link: false, reason: "identifiers_disagree" }
  return { link: true, id: matched[0].ids[0] }
}


type Client = { from: (table: string) => any }

// The seven kinds (never interchangeable) are lib/lead-intelligence/visitor-identity-kinds.ts. This resolver can only ever
// answer two of them: deterministic_first_party (a credential matched one person) or anonymous_session (it did not).
type ResolvedKind = Extract<VisitorIdentityKind, "deterministic_first_party">
type UnresolvedKind = Extract<VisitorIdentityKind, "anonymous_session">

// ── THE PRIVACY SIGNAL — Global Privacy Control and the person's own opt-out ─────────────────────────────────────────

/**
 * THE POLICY THIS CODE IMPLEMENTS. It is the conservative engineering default, NOT counsel's ruling: whether GPC must also
 * stop first-party analytics (no "sale" or "sharing" happens here) is for counsel. Until then a GPC signal:
 *   · creates NO new person link (identify refuses, the snippet does not send the form beacon);
 *   · records NO person-attributed visit (the pixel does not refresh a session already linked to a person);
 *   · still lets an anonymous session be counted as anonymous aggregate (no person is named by it).
 */
const VISITOR_PRIVACY_POLICY = {
  gpc: "no_new_person_link_and_no_person_attributed_visit",
  personOptOutChannel: "website_tracking",
  status: "IMPLEMENTED ENGINEERING DEFAULT — FINAL POLICY PENDING COUNSEL",
} as const

/** The opt-out channel value revocation writes onto contacts.opt_out_channels / leads.opt_out_channels. */
const WEBSITE_TRACKING_OPT_OUT = VISITOR_PRIVACY_POLICY.personOptOutChannel

/**
 * PURE — does a person's `opt_out_channels` carry the opt-out of recognition / sale / sharing (WEBSITE_TRACKING_OPT_OUT, or a
 * global "all")? THE ONE READING of that marker: this resolver's own opt-out check and the ad-audience upload gate
 * (lib/ads/audience-eligibility.ts isAudienceUploadEligible) both ask it. A value that is not a list carries no marker here —
 * a caller that must fail closed on an unreadable value checks the shape itself.
 */
export function hasRecognitionOptOut(channels: unknown): boolean {
  if (!Array.isArray(channels)) return false
  const list = channels.map(String)
  return list.includes(WEBSITE_TRACKING_OPT_OUT) || list.includes("all")
}

/**
 * THE MARKER WRITER — WEBSITE_TRACKING_OPT_OUT onto each named contact / lead, tenant-pinned, read-then-append (an existing
 * marker is counted, never written twice), every update `.select()`ed and counted (CLAUDE.md §3). The first refusal stops it
 * (fail closed) and says how many were already recorded. Callers: revokeVisitorIdentity step 1 (a fulfilled opt-out request)
 * and, wave 159 (lane 159E1), a consented capture whose request carried Global Privacy Control
 * (lib/contact-pipeline/contact-capture.ts captureConsentedContact) — the signal is an opt-out of sale and sharing for the
 * browser AND for the profile we now know belongs to it (11 CCR § 7025(c)(1), retrieved 2026-12-04, secondary publisher).
 */
export async function recordRecognitionOptOut(client: Client, input: { brokerageId: string; contactIds: readonly string[]; leadIds: readonly string[] }): Promise<{ ok: true; recorded: number } | { ok: false; error: string; recorded: number }> {
  let recorded = 0
  for (const [table, ids] of [["contacts", [...new Set(input.contactIds.filter(Boolean))]], ["leads", [...new Set(input.leadIds.filter(Boolean))]]] as const) {
    for (const id of ids) {
      const { data: cur, error: readErr } = await client.from(table).select("id, opt_out_channels").eq("id", id).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (readErr) return { ok: false, error: `${table} read refused: ${readErr.message ?? "refused"}`, recorded }
      if (!cur) continue
      const channels = Array.isArray((cur as { opt_out_channels?: unknown }).opt_out_channels) ? ((cur as { opt_out_channels: unknown[] }).opt_out_channels).map(String) : []
      if (channels.includes(WEBSITE_TRACKING_OPT_OUT)) { recorded++; continue }
      const { data: upd, error: updErr } = await client.from(table).update({ opt_out_channels: [...channels, WEBSITE_TRACKING_OPT_OUT] }).eq("id", id).eq("brokerage_id", input.brokerageId).select("id")
      if (updErr) return { ok: false, error: `${table} opt-out not recorded: ${updErr.message ?? "refused"}`, recorded }
      if (!upd || (upd as unknown[]).length === 0) return { ok: false, error: `${table} opt-out matched no row in this tenant`, recorded }
      recorded++
    }
  }
  return { ok: true, recorded }
}

/** PURE — the Global Privacy Control header (`Sec-GPC: 1`, https://privacycg.github.io/gpc-spec/). Anything else is "no signal". */
export function readGpcSignal(headers: { get(name: string): string | null } | null | undefined): boolean {
  try { return (headers?.get("sec-gpc") ?? "").trim() === "1" } catch { return false }
}

// ── CREDENTIALS — the only inputs that can name a person ─────────────────────────────────────────────────────────────

/** The sealer a personal-grant caller injects (structurally lib/marketing/tracked-qr.ts QrGrantSealer). */
export type PersonalGrantSealer = { seal: (plain: string) => string; open: (sealed: string) => string | null; isSealed: (v: string) => boolean }

export type FirstPartyCredential =
  /** The visitor typed an email / phone into a form on the tenant's own site (a voluntary entry). Links an EXISTING record only. */
  | { kind: "form_entry"; email?: string | null; phone?: string | null }
  /** An email stored WITH its consent artifact (behavioral_signals.consent_event_id, m706). No artifact id → nothing. */
  | { kind: "consented_email"; email: string; consentEventId: string | null }
  /** A sealed, expiring per-recipient grant the tenant itself put on a piece addressed to one person (QR today). */
  | { kind: "personal_grant"; grant: string; qrCodeId: string; sealer: PersonalGrantSealer; nowMs?: number }
  /** An authenticated portal seat: contacts.contact_user_id = the signed-in auth user, in this tenant. */
  | { kind: "portal_session"; authUserId: string }

export type IdentitySubject = { kind: "contact" | "lead"; id: string }

export type FirstPartyRefusal =
  | "no_credential" | "no_match" | "ambiguous_identifier" | "identifiers_disagree" | "lookup_refused"
  | "grant_invalid" | "subject_not_in_tenant" | "subject_opted_out" | "no_consent_record"

export type FirstPartyResolution =
  | { ok: true; identityKind: ResolvedKind; credential: FirstPartyCredential["kind"]; subject: IdentitySubject; matchMethod: string; row: Record<string, unknown> | null }
  | { ok: false; identityKind: UnresolvedKind; credential: FirstPartyCredential["kind"]; reason: FirstPartyRefusal }

/** PURE — an email that cannot carry PostgREST filter grammar (the identify route's rule, moved here). */
export function normalizeVisitorEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const v = raw.trim().toLowerCase()
  if (v.length < 5 || v.length > 254) return null
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v)) return null
  return v
}

/** PURE — digits only, and only if the count is plausibly a phone number. */
export function normalizeVisitorPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const digits = raw.replace(/\D+/g, "")
  if (digits.length < 10 || digits.length > 15) return null
  return digits
}

/** PostgREST ilike takes `%` / `_` as wildcards — an address is matched literally. */
function ilikeLiteral(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

const refuse = (credential: FirstPartyCredential["kind"], reason: FirstPartyRefusal): FirstPartyResolution =>
  ({ ok: false, identityKind: "anonymous_session", credential, reason })

/**
 * Has this person asked not to be recognized on the site? (WEBSITE_TRACKING_OPT_OUT or a global "all" opt-out on the
 * record.) A refused read is not "no": the caller links nobody.
 */
async function subjectOptedOut(client: Client, brokerageId: string, subject: IdentitySubject): Promise<"yes" | "no" | "refused"> {
  const { data, error } = await client.from(subject.kind === "contact" ? "contacts" : "leads")
    .select("id, opt_out_channels").eq("id", subject.id).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return "refused"
  if (!data) return "yes" // gone from this tenant between the match and now — never link a record we cannot read
  return hasRecognitionOptOut((data as { opt_out_channels?: unknown }).opt_out_channels) ? "yes" : "no"
}

/** One identifier → at most two rows (two is already "more than one"), tenant-pinned, plain `.eq()` (no filter grammar). */
async function lookup(client: Client, table: "contacts" | "leads", brokerageId: string, column: string, value: string): Promise<IdentifierLookup> {
  let q = client.from(table).select("id").eq("brokerage_id", brokerageId).eq(column, value)
  if (table === "leads") q = q.eq("is_active", true)
  const { data, error } = await q.limit(2)
  return { ids: ((data ?? []) as Array<{ id: string }>).map((r) => String(r.id)), refused: !!error }
}

/**
 * THE RESOLVER. Tenant = the caller's already-proven tenant (a session row, a code row, a session seat) — never a body
 * field. Returns exactly one subject or a refusal; it WRITES nothing (each door keeps its own counted write).
 */
export async function resolveFirstPartyIdentity(
  client: Client,
  input: { brokerageId: string | null; credential: FirstPartyCredential },
): Promise<FirstPartyResolution> {
  const c = input.credential
  const b = input.brokerageId
  if (!b) return refuse(c.kind, "no_credential")
  let subject: IdentitySubject | null = null
  let matchMethod = ""
  let row: Record<string, unknown> | null = null

  if (c.kind === "form_entry") {
    const email = normalizeVisitorEmail(c.email), phone = normalizeVisitorPhone(c.phone)
    if (!email && !phone) return refuse(c.kind, "no_credential")
    for (const table of ["contacts", "leads"] as const) {
      const found: IdentifierLookup[] = []
      if (email) found.push(await lookup(client, table, b, "email", email))
      if (phone) found.push(await lookup(client, table, b, "phone", phone))
      const verdict = decideVisitorLink(found)
      if (verdict.link) { subject = { kind: table === "contacts" ? "contact" : "lead", id: verdict.id }; break }
      // An uncertain contact match never falls through to the leads table — that would be a second guess.
      if (verdict.reason !== "no_match") return refuse(c.kind, verdict.reason)
    }
    if (!subject) return refuse(c.kind, "no_match")
    matchMethod = email && phone ? "email_and_phone_exact" : email ? "email_exact" : "phone_exact"
  } else if (c.kind === "consented_email") {
    // An email nobody consented to is not a credential (m706: email_captured IS NULL OR consent_event_id IS NOT NULL).
    if (!c.consentEventId) return refuse(c.kind, "no_consent_record")
    const email = typeof c.email === "string" ? c.email.trim().toLowerCase() : ""
    if (!email) return refuse(c.kind, "no_credential")
    const { data, error } = await client.from("contacts").select("*").eq("brokerage_id", b).ilike("email", ilikeLiteral(email)).limit(2)
    if (error) return refuse(c.kind, "lookup_refused")
    const rows = (data ?? []) as Array<Record<string, unknown>>
    const verdict = decideVisitorLink([{ ids: rows.map((r) => String(r.id)), refused: false }])
    if (!verdict.link) return refuse(c.kind, verdict.reason === "no_match" ? "no_match" : verdict.reason)
    subject = { kind: "contact", id: verdict.id }
    row = rows[0] ?? null
    matchMethod = "email_exact"
  } else if (c.kind === "personal_grant") {
    const { openQrPersonalGrant } = await import("@/lib/marketing/tracked-qr")
    const person = openQrPersonalGrant(c.sealer, c.grant, { qrCodeId: c.qrCodeId, brokerageId: b, nowMs: c.nowMs })
    if (!person) return refuse(c.kind, "grant_invalid")
    const { data, error } = await client.from(person.kind === "contact" ? "contacts" : "leads").select("id").eq("id", person.id).eq("brokerage_id", b).maybeSingle()
    if (error) return refuse(c.kind, "lookup_refused")
    if (!data) return refuse(c.kind, "subject_not_in_tenant")
    subject = { kind: person.kind, id: person.id }
    matchMethod = "sealed_personal_grant"
  } else if (c.kind === "portal_session") {
    if (!c.authUserId) return refuse(c.kind, "no_credential")
    const found = await lookup(client, "contacts", b, "contact_user_id", c.authUserId)
    const verdict = decideVisitorLink([found])
    if (!verdict.link) return refuse(c.kind, verdict.reason)
    subject = { kind: "contact", id: verdict.id }
    matchMethod = "authenticated_portal_seat"
  } else {
    return refuse((c as { kind: FirstPartyCredential["kind"] }).kind, "no_credential")
  }

  if (!subject) return refuse(c.kind, "no_match")
  const opted = await subjectOptedOut(client, b, subject)
  if (opted === "refused") return refuse(c.kind, "lookup_refused")
  if (opted === "yes") return refuse(c.kind, "subject_opted_out")
  return { ok: true, identityKind: "deterministic_first_party", credential: c.kind, subject, matchMethod, row }
}

// KNOWN EXISTING CONTACT vs NEW OPTED-IN PROSPECT is not decided here: this resolver links only records the tenant already
// holds and never creates one. A deliberate capture goes through THE one consented creator
// (lib/contact-pipeline/contact-capture.ts captureConsentedContact), which reports `action: 'merged'` for a Contact the
// tenant already held and `action: 'created'` for a new opted-in prospect — created only with a written consent record and
// carrying its capture source. Every existing capture moment calls it (census: scripts/wave157-i-guard.ts §E).

// ── REVOCATION — the person asks to stop being recognized ────────────────────────────────────────────────────────────

export interface RevokeVisitorIdentityInput {
  brokerageId: string
  contactIds: string[]
  leadIds: string[]
}

export type RevokeVisitorIdentityResult =
  | { ok: true; optOutRecorded: number; sessionsUnlinked: number; signalsUnlinked: number; evidenceDeleted: number; outreachCancelled: number; outreachKept: number; sequencesCancelled: number }
  | { ok: false; error: string; optOutRecorded: number }

/**
 * The AUTOMATIC newsletter sources (the live CHECK on newsletter_subscribers.source, read 2026-11-30: manual / import / form /
 * open_house / qr_scan / portal / auto_lead_capture / auto_contact / auto_lifetime). Only an automatic row enrolled at or after
 * the person's first identification can be what the identification produced; an EXPLICIT subscription (form / manual / portal /
 * open_house / qr_scan / import) is the person's own act — withdrawing website recognition is not an unsubscribe.
 */
const IDENTITY_DERIVED_NEWSLETTER_SOURCES = new Set(["auto_contact", "auto_lead_capture", "auto_lifetime"])

/** The kernel event an identification emits (lib/kernel/events.ts WEBSITE_VISITOR_IDENTIFIED); a sequence that starts on it is
 *  outreach the identification produced. */
const IDENTIFICATION_TRIGGER_EVENT = "website_visitor_identified"

export interface RevokeVisitorIdentityDeps {
  /** THE existing enrollment-cancel door (lib/campaign-sequences/enrollment-engine.ts unenrollContact). */
  unenroll?: (p: { sequenceId: string; contactId: string; brokerageId: string }) => Promise<{ success: boolean; unenrolled: number; error?: string }>
}

/**
 * REVOKE. In order, every statement tenant-pinned and counted (CLAUDE.md §3), any refusal stopping it (fail closed):
 *   1. the opt-out marker FIRST — WEBSITE_TRACKING_OPT_OUT on the person's records, so even if a later step is refused the
 *      resolver already refuses every new link;
 *   2. the identifier-graph edges are READ (the person's sessions with the moment each was identified, their visitor signals) —
 *      read only, nothing cleared yet;
 *   3. outreach derived from those edges, and ONLY that: the AUTOMATIC newsletter enrollment (auto_contact / auto_lead_capture /
 *      auto_lifetime) made at or after the person's first identification is set to unsubscribed — an explicit subscription is
 *      kept; and an enrollment in a sequence that STARTS on the identification event is cancelled through the existing
 *      enrollment-cancel door. The suppression list is never deleted (an opt-out adds; it never removes);
 *   4. the edges are CLEARED LAST: the person_identity_evidence the visitor-identify loop wrote (source 'visitor_identify') is
 *      deleted, behavioral_signals.contact_id / identified cleared, then website_visitors.contact_id / lead_id / identified_at.
 *
 * WHY THE EDGES GO LAST (a retry must finish the job). "What the identification produced" is found THROUGH the edges: the first
 * identified_at on the person's sessions dates the derived outreach, and a signal's contact_id finds its evidence. Clearing them
 * first meant that a refusal in a later step left a retry with nothing to look through — it found no session, concluded nothing
 * had been derived, and answered ok while the derived subscription and sequence stayed active. Now a refusal anywhere leaves
 * every key it has not finished using in place, each step skips what an earlier attempt already did (an unsubscribed row is not
 * "subscribed", a cancelled enrollment is not active), and the same call can simply be made again.
 *
 * The session rows themselves stay as anonymous sessions (deletion of the data is the DSAR erasure's job —
 * lib/privacy/visitor-data-erasure.ts).
 */
export async function revokeVisitorIdentity(client: Client, input: RevokeVisitorIdentityInput, now: Date = new Date(), deps: RevokeVisitorIdentityDeps = {}): Promise<RevokeVisitorIdentityResult> {
  const b = input.brokerageId
  const contactIds = [...new Set(input.contactIds.filter(Boolean))]
  const leadIds = [...new Set(input.leadIds.filter(Boolean))]
  let optOutRecorded = 0
  const stop = (error: string): RevokeVisitorIdentityResult => ({ ok: false, error, optOutRecorded })

  // 1 — the marker (THE ONE marker writer, recordRecognitionOptOut above; wave 159 moved the loop there unchanged so a GPC
  //     capture records the same marker the same way).
  const marked = await recordRecognitionOptOut(client, { brokerageId: b, contactIds, leadIds })
  optOutRecorded = marked.recorded
  if (!marked.ok) return stop(marked.error)

  // 2 — READ the edges (nothing is cleared until step 4): the person's sessions with the moment each was identified, and their
  //     visitor signals.
  const sessions: Array<{ id: string; identified_at: string | null }> = []
  for (const [col, ids] of [["contact_id", contactIds], ["lead_id", leadIds]] as const) {
    if (ids.length === 0) continue
    const { data, error } = await client.from("website_visitors").select("id, identified_at").eq("brokerage_id", b).in(col, ids)
    if (error) return stop(`website_visitors read refused: ${error.message ?? "refused"}`)
    for (const r of (data ?? []) as Array<{ id: string; identified_at: string | null }>) if (!sessions.some((s) => s.id === r.id)) sessions.push(r)
  }
  let signalIds: string[] = []
  if (contactIds.length > 0) {
    const { data: sigs, error: sigErr } = await client.from("behavioral_signals").select("id").eq("brokerage_id", b).in("contact_id", contactIds)
    if (sigErr) return stop(`behavioral_signals read refused: ${sigErr.message ?? "refused"}`)
    signalIds = ((sigs ?? []) as Array<{ id: string }>).map((r) => r.id)
  }

  // 3 — derived outreach. (a) The newsletter: automatic rows enrolled at or after the first identification — by the Contact, and
  //     a Lead's brokerage-scope row by its email; explicit subscriptions are counted as kept and never touched.
  const firstIdentified = sessions.map((s) => s.identified_at).filter((t): t is string => !!t).sort()[0] ?? null
  let outreachCancelled = 0, outreachKept = 0, sequencesCancelled = 0
  type Sub = { id: string; source: string | null; status: string | null; subscribed_at: string | null }
  const subs = new Map<string, Sub>()
  if (contactIds.length > 0) {
    const { data, error } = await client.from("newsletter_subscribers").select("id, source, status, subscribed_at").eq("brokerage_id", b).in("contact_id", contactIds)
    if (error) return stop(`newsletter_subscribers read refused: ${error.message ?? "refused"}`)
    for (const r of (data ?? []) as Sub[]) subs.set(r.id, r)
  }
  if (leadIds.length > 0) {
    const { data: leads, error: lErr } = await client.from("leads").select("id, email").eq("brokerage_id", b).in("id", leadIds)
    if (lErr) return stop(`leads read refused: ${lErr.message ?? "refused"}`)
    const emails = [...new Set(((leads ?? []) as Array<{ email: string | null }>).map((l) => (l.email ?? "").trim().toLowerCase()).filter(Boolean))]
    if (emails.length > 0) {
      const { data, error } = await client.from("newsletter_subscribers").select("id, source, status, subscribed_at").eq("brokerage_id", b).is("contact_id", null).in("email", emails)
      if (error) return stop(`newsletter_subscribers read refused: ${error.message ?? "refused"}`)
      for (const r of (data ?? []) as Sub[]) subs.set(r.id, r)
    }
  }
  const derived: string[] = []
  for (const sub of subs.values()) {
    const fromIdentity = sub.status === "subscribed" && IDENTITY_DERIVED_NEWSLETTER_SOURCES.has(String(sub.source ?? ""))
      && !!firstIdentified && !!sub.subscribed_at && sub.subscribed_at >= firstIdentified
    if (fromIdentity) derived.push(sub.id)
    else if (sub.status === "subscribed") outreachKept++
  }
  if (derived.length > 0) {
    const { data, error } = await client.from("newsletter_subscribers").update({ status: "unsubscribed", unsubscribed_at: now.toISOString() }).eq("brokerage_id", b).in("id", derived).select("id")
    if (error) return stop(`newsletter_subscribers cancel refused: ${error.message ?? "refused"}`)
    outreachCancelled = ((data ?? []) as unknown[]).length
  }

  // (b) Sequences STARTED BECAUSE of an identification: the tenant's sequences whose trigger_event is the identification event,
  //     enrollments of this Contact made at or after the first identification, still active / paused — cancelled through THE
  //     existing enrollment-cancel door (unenrollContact), counted. Every other sequence is the person's or the agent's and stays.
  //     The suppression list is NEVER deleted here: an opt-out adds what it asks for (the website_tracking marker, step 1).
  if (contactIds.length > 0 && firstIdentified) {
    const { data: seqs, error: seqErr } = await client.from("campaign_sequences").select("id").eq("brokerage_id", b).eq("trigger_event", IDENTIFICATION_TRIGGER_EVENT)
    if (seqErr) return stop(`campaign_sequences read refused: ${seqErr.message ?? "refused"}`)
    const seqIds = ((seqs ?? []) as Array<{ id: string }>).map((r) => r.id)
    if (seqIds.length > 0) {
      const { data: enr, error: enrErr } = await client.from("sequence_enrollments").select("id, sequence_id, contact_id, enrolled_at, status").eq("brokerage_id", b).in("sequence_id", seqIds).in("contact_id", contactIds).in("status", ["active", "paused"])
      if (enrErr) return stop(`sequence_enrollments read refused: ${enrErr.message ?? "refused"}`)
      const pairs = new Set<string>()
      for (const e of (enr ?? []) as Array<{ sequence_id: string; contact_id: string; enrolled_at: string | null }>) {
        if (e.enrolled_at && e.enrolled_at >= firstIdentified) pairs.add(`${e.sequence_id}|${e.contact_id}`)
      }
      const unenroll = deps.unenroll ?? (async (p) => (await import("@/lib/campaign-sequences/enrollment-engine")).unenrollContact(p))
      for (const pair of pairs) {
        const [sequenceId, contactId] = pair.split("|")
        const r = await unenroll({ sequenceId, contactId, brokerageId: b })
        if (!r.success) return stop(`sequence enrollment not cancelled: ${r.error ?? "refused"}`)
        sequencesCancelled += r.unenrolled
      }
    }
  }

  // 4 — CLEAR the edges, LAST. The evidence first (it is found through the signal ids), then the signals, then the sessions — whose
  //     identified_at dated everything above. A refusal here leaves the remaining edges in place for the retry.
  let evidenceDeleted = 0
  for (const [entityType, ids] of [["contact", contactIds], ["behavioral_signal", signalIds]] as const) {
    if (ids.length === 0) continue
    const { data, error } = await client.from("person_identity_evidence").delete().eq("brokerage_id", b).eq("source", "visitor_identify").eq("entity_type", entityType).in("entity_id", ids).select("id")
    if (error) return stop(`person_identity_evidence delete refused: ${error.message ?? "refused"}`)
    evidenceDeleted += ((data ?? []) as unknown[]).length
  }

  let signalsUnlinked = 0
  if (signalIds.length > 0) {
    const { data, error } = await client.from("behavioral_signals").update({ contact_id: null, identified: false }).eq("brokerage_id", b).in("id", signalIds).select("id")
    if (error) return stop(`behavioral_signals unlink refused: ${error.message ?? "refused"}`)
    signalsUnlinked = ((data ?? []) as unknown[]).length
  }
  let sessionsUnlinked = 0
  if (sessions.length > 0) {
    const { data, error } = await client.from("website_visitors").update({ contact_id: null, lead_id: null, identified_at: null }).eq("brokerage_id", b).in("id", sessions.map((s) => s.id)).select("id")
    if (error) return stop(`website_visitors unlink refused: ${error.message ?? "refused"}`)
    sessionsUnlinked = ((data ?? []) as unknown[]).length
  }
  return { ok: true, optOutRecorded, sessionsUnlinked, signalsUnlinked, evidenceDeleted, outreachCancelled, outreachKept, sequencesCancelled }
}
