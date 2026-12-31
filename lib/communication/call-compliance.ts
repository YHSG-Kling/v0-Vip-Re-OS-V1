/**
 * lib/communication/call-compliance.ts
 *
 * Outbound call compliance helpers — runs BEFORE Twilio/VAPI dial:
 *   - Quiet hours: federal TCPA mandates outbound auto-dial calls 8am-9pm
 *     in the RECIPIENT'S local time; a state's stricter CALL window comes from the law-rule
 *     registry (wave 160 LP1). Wave 159 (lane TW): the recipient's zone
 *     comes from an explicit time zone or a VERIFIED address — never from the
 *     area code — and is otherwise judged conservatively (every plausible zone).
 *   - Recording disclosure: NOT composed here any more. The platform's settled
 *     posture is to announce recording on EVERY recorded call, and the single
 *     composer for that is lib/communication/call-disclosures.ts:
 *     withAiCallDisclosures, re-exported at the foot of this file so the call
 *     paths keep one import site. See the tombstone in the "Recording
 *     disclosure" section below.
 *
 * Everything here is pure / deterministic — no DB access, safe to call
 * synchronously in compliance pipelines.
 */

import "server-only"
import { callingLimitsFor, zoneDecision, zonesForState, ZONE_MAP_DIGEST, type CallingLimits } from "@/lib/compliance-rules/law-rule-registry"
import { stateNameFromCode, STATE_TO_IANA_TIMEZONE } from "@/lib/constants/us-states"

// (TWO_PARTY_CONSENT_STATES deleted with getRecordingDisclosure — see the
//  tombstone in the "Recording disclosure" section below. The platform announces
//  recording on EVERY recorded call, so no code needs the per-state list.)

// Compact area-code → state mapping (US/CA). Some area codes span multiple
// states; we pick the dominant state. For exact precision in production,
// integrate Twilio Lookup or RealPhoneValidation.
const AREA_CODE_TO_STATE: Record<string, string> = {
  "201":"NJ","202":"DC","203":"CT","205":"AL","206":"WA","207":"ME","208":"ID","209":"CA","210":"TX","212":"NY","213":"CA","214":"TX","215":"PA","216":"OH","217":"IL","218":"MN","219":"IN","224":"IL","225":"LA","228":"MS","229":"GA","231":"MI","234":"OH","239":"FL","240":"MD","248":"MI","251":"AL","252":"NC","253":"WA","254":"TX","256":"AL","260":"IN","262":"WI","267":"PA","269":"MI","270":"KY","272":"PA","276":"VA","281":"TX","301":"MD","302":"DE","303":"CO","304":"WV","305":"FL","307":"WY","308":"NE","309":"IL","310":"CA","312":"IL","313":"MI","314":"MO","315":"NY","316":"KS","317":"IN","318":"LA","319":"IA","320":"MN","321":"FL","323":"CA","325":"TX","330":"OH","331":"IL","334":"AL","336":"NC","337":"LA","339":"MA","346":"TX","347":"NY","351":"MA","352":"FL","360":"WA","361":"TX","364":"KY","380":"OH","385":"UT","386":"FL","401":"RI","402":"NE","404":"GA","405":"OK","406":"MT","407":"FL","408":"CA","409":"TX","410":"MD","412":"PA","413":"MA","414":"WI","415":"CA","417":"MO","419":"OH","423":"TN","424":"CA","425":"WA","430":"TX","432":"TX","434":"VA","435":"UT","440":"OH","442":"CA","443":"MD","458":"OR","463":"IN","469":"TX","470":"GA","475":"CT","478":"GA","479":"AR","480":"AZ","484":"PA","501":"AR","502":"KY","503":"OR","504":"LA","505":"NM","507":"MN","508":"MA","509":"WA","510":"CA","512":"TX","513":"OH","515":"IA","516":"NY","517":"MI","518":"NY","520":"AZ","530":"CA","531":"NE","534":"WI","539":"OK","540":"VA","541":"OR","551":"NJ","559":"CA","561":"FL","562":"CA","563":"IA","564":"WA","567":"OH","570":"PA","571":"VA","573":"MO","574":"IN","575":"NM","580":"OK","585":"NY","586":"MI","601":"MS","602":"AZ","603":"NH","605":"SD","606":"KY","607":"NY","608":"WI","609":"NJ","610":"PA","612":"MN","614":"OH","615":"TN","616":"MI","617":"MA","618":"IL","619":"CA","620":"KS","623":"AZ","626":"CA","628":"CA","629":"TN","630":"IL","631":"NY","636":"MO","641":"IA","646":"NY","650":"CA","651":"MN","657":"CA","660":"MO","661":"CA","662":"MS","667":"MD","678":"GA","681":"WV","682":"TX","701":"ND","702":"NV","703":"VA","704":"NC","706":"GA","707":"CA","708":"IL","712":"IA","713":"TX","714":"CA","715":"WI","716":"NY","717":"PA","718":"NY","719":"CO","720":"CO","724":"PA","725":"NV","727":"FL","731":"TN","732":"NJ","734":"MI","737":"TX","740":"OH","743":"NC","747":"CA","754":"FL","757":"VA","760":"CA","762":"GA","763":"MN","765":"IN","769":"MS","770":"GA","772":"FL","773":"IL","774":"MA","775":"NV","779":"IL","781":"MA","785":"KS","786":"FL","801":"UT","802":"VT","803":"SC","804":"VA","805":"CA","806":"TX","808":"HI","810":"MI","812":"IN","813":"FL","814":"PA","815":"IL","816":"MO","817":"TX","818":"CA","828":"NC","830":"TX","831":"CA","832":"TX","843":"SC","845":"NY","847":"IL","848":"NJ","850":"FL","854":"SC","856":"NJ","857":"MA","858":"CA","859":"KY","860":"CT","862":"NJ","863":"FL","864":"SC","865":"TN","870":"AR","872":"IL","878":"PA","901":"TN","903":"TX","904":"FL","906":"MI","907":"AK","908":"NJ","909":"CA","910":"NC","912":"GA","913":"KS","914":"NY","915":"TX","916":"CA","917":"NY","918":"OK","919":"NC","920":"WI","925":"CA","928":"AZ","929":"NY","930":"IN","931":"TN","936":"TX","937":"OH","938":"AL","940":"TX","941":"FL","947":"MI","949":"CA","951":"CA","952":"MN","954":"FL","956":"TX","959":"CT","970":"CO","971":"OR","972":"TX","973":"NJ","978":"MA","979":"TX","980":"NC","984":"NC","985":"LA","986":"ID","989":"MI",
}

// The state→primary-zone table lives in lib/constants/us-states.ts (pure); re-exported here for the callers that import it from
// this module.
export { STATE_TO_IANA_TIMEZONE }

// The OTHER zones a split state spans (wave 160 LP1). A state does not say where in it a person is, so the calling window
// must hold in every one of its zones — that is what keeps the federal 8am floor at the called party's location.
/** PURE: the zone(s) a state spans (its primary first), narrowed to the county's where the verified ZIP names one; none for a
 *  state the map does not know. */
function stateTimezones(state: string | null | undefined, zip?: string | null): string[] {
  const s = String(state ?? "").trim().toUpperCase()
  return STATE_TO_IANA_TIMEZONE[s] ? zonesForState(s, STATE_TO_IANA_TIMEZONE[s], zip) : []
}

// ─── What a person is told when a call or text is held for the hour ───────────

const zoneName = (tz: string): string => tz === "America/Phoenix" ? "Arizona"
  : new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")!.value.replace(/ Time$/, "")
const wallClock = (tz: string, at: Date): number => Date.parse(`${new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(at).replace(" ", "T")}Z`)

/** PURE: "Held until 8:00 a.m. Central: Escambia County, FL is on Central time (it is 7:30 a.m. Central now; …)". ONE zone says the
 *  person's time, the window and the hour it lifts, and it is a zone that is closed NOW: the first one whose window has ENDED
 *  today; else (before opening) the closed zone that opens last. */
function heldWords(now: Date, zones: string[], open: (tz: string, at: Date) => boolean, windowIn: (tz: string) => { startHour: number; endHour: number }, channel: "call" | "sms", place: { state: string; zip?: string | null; explicit: string | null }): string {
  const quarter = 15 * 60_000
  let at = new Date(Math.ceil(now.getTime() / quarter) * quarter)
  for (let i = 0; i < 4 * 72 && !zones.every((z) => open(z, at)); i++) at = new Date(at.getTime() + quarter)
  const closed = zones.filter((z) => !open(z, now))
  const ended = closed.find((z) => hourIn(z, now) >= windowIn(z).endHour)
  const zone = ended ?? [...closed].sort((a, b) => wallClock(a, at) - wallClock(b, at))[0]
  const clockIn = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(d).replace(/\s?AM$/, " a.m.").replace(/\s?PM$/, " p.m.")
  const { state, zip, explicit } = place
  const d = state ? zoneDecision(state, STATE_TO_IANA_TIMEZONE[state], zip) : null
  const stateName = stateNameFromCode(state) ?? state
  const zip5 = String(zip ?? "").trim().slice(0, 5)
  const extreme = ended ? "earliest-closing" : "latest-opening"
  const applies = (where: string) => `so the ${extreme} zone in ${where} applies`
  const why = explicit && (!d || !d.zones.includes(zone)) ? `the time zone on their record is ${zoneName(explicit)} time`
    : !d ? `this person's address isn't verified, so the ${extreme} zone they could be in applies`
    : d.basis === "straddling_zip" ? `ZIP ${zip5} reaches two time zones, ${applies(stateName)}`
    // Arizona keeps one zone: the second clock is the Navajo Nation's daylight time, inside some of its counties.
    : d.basis === "split_county" && d.zones.includes("America/Phoenix") ? `parts of ${d.county}, AZ may observe daylight time (Navajo Nation), ${applies(stateName)}`
    // The county has two zones; a ZIP inside it may keep only one of them, so the ZIP is not called split.
    : d.basis === "split_county" ? `${d.county}, ${state} has two time zones and which one this address keeps isn't verified, ${applies(stateName)}`
    : d.basis === "county_unknown" ? `the county isn't verified, ${applies(stateName)}`
    : d.county ? `${d.neighbours ? `ZIP ${zip5} (${d.county}, ${state}, and next to it)` : `${d.county}, ${state}`} is on ${zoneName(zone)} time`
    : `${stateName} is on ${zoneName(zone)} time`
  const w = windowIn(zone)
  const spoken = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`
  return `Held until ${clockIn(at)} ${zoneName(zone)}: ${why} (it is ${clockIn(now)} ${zoneName(zone)} now; ${channel === "call" ? "calling" : "texting"} window ${spoken(w.startHour)}-${spoken(w.endHour)} ${zoneName(zone)})`
}

// ─── Phone parsing ───────────────────────────────────────────────────────────

/** Extract the area code from any US/Canada phone string */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function parseAreaCode(phone: string): string | null {
  const digits = phone.replace(/\D/g, "")
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits
  if (local.length < 10) return null
  return local.slice(0, 3)
}

/** Resolve phone number → US state code (best-effort, area-code-based) */
export function stateFromPhone(phone: string): string | null {
  const ac = parseAreaCode(phone)
  return ac ? AREA_CODE_TO_STATE[ac] ?? null : null
}

// ─── Quiet hours ─────────────────────────────────────────────────────────────

export interface QuietHoursResult {
  allowed: boolean
  /** The local hour in the zone that decided (the first zone outside the window; else the governing zone). */
  recipientLocalHour: number | null
  recipientTimezone: string | null
  /** ONLY a state the evidence establishes (an explicit time zone says none; a VERIFIED address names one). Never an area code's. */
  recipientState: string | null
  reason?: string
  /** What the window was judged on (wave 159 lane TW — owner, Dec 22: "area code does NOT establish location"). */
  basis: "explicit_time_zone" | "verified_address" | "conservative"
  /** The calling limits applied (calls only): federal floor plus state rows, and the states with no rule on file. */
  limits: CallingLimits | null
  /** Every zone the 8am–9pm window was checked in. Conservative = all of them must be inside it. */
  zonesChecked: string[]
  /** The place the zones were read from: verified state and ZIP, the county the ZIP names, the zone that decided, and the digest of the ZIP map. */
  place: { state: string | null; zip: string | null; county: string | null; zone: string | null; zone_map_digest: string }
}

/**
 * WHERE THE PERSON IS, as far as the record PROVES it (wave 159 · round QZ · lane TW). The owner (Dec 22): an area code does
 * not establish a person's location, time zone or market — use a verified address, explicit contact information, tenant
 * territories or reliable time-zone evidence, and fall back conservatively when none is known.
 *   explicitTimeZone — an IANA zone the person or their record states (contacts.time_zone);
 *   verifiedState    — the state of a VERIFIED address (contacts.mailing_state with mailing_address_verified);
 *   territoryStates  — states the tenant works in (plausible, never proof): the conservative set is drawn from them.
 */
export interface RecipientLocationEvidence {
  explicitTimeZone?: string | null
  verifiedState?: string | null
  /** ZIP of that verified address: in a split state it picks the zone. */
  verifiedZip?: string | null
  territoryStates?: ReadonlyArray<string | null | undefined> | null
}

/** PURE: the evidence a contact row carries. Only a VERIFIED mailing address names a state; an unverified one names nothing. */
export function recipientLocationEvidence(contact: { time_zone?: string | null; mailing_state?: string | null; mailing_zip?: string | null; mailing_address_verified?: boolean | null } | null | undefined, territoryStates?: ReadonlyArray<string | null | undefined>): RecipientLocationEvidence {
  return {
    explicitTimeZone: contact?.time_zone ?? null,
    verifiedState: contact?.mailing_address_verified === true ? (contact.mailing_state ?? null) : null,
    verifiedZip: contact?.mailing_address_verified === true ? (contact.mailing_zip ?? null) : null,
    territoryStates: territoryStates ?? null,
  }
}

/** The continental US zones. With no proof of where a person is, the window must hold in EVERY one of them. */
export const CONSERVATIVE_US_ZONES: readonly string[] = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"]

const validZone = (tz: string | null | undefined): string | null => {
  const z = String(tz ?? "").trim()
  if (!z) return null
  try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return z } catch { return null }
}
const hourIn = (tz: string, now: Date): number => parseInt(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(now), 10) % 24

/**
 * TCPA: outbound calls and texts are allowed 8am–9pm in the RECIPIENT's local time; a call or a marketing text also has to sit
 * inside every state window that names its channel (callingLimitsFor — the law-rule registry), Sunday window included.
 *
 * Wave 159 · round QZ · lane TW — the area code no longer decides where the person is. Wave 160 (LP1) — and a split state
 * holds the window in each of its zones. In this order:
 *   1. a VERIFIED address (any state) → every zone its state spans, narrowed to the county the ZIP names (49 CFR Part 71), AND
 *      the explicit time zone on the record when there is one: the window holds in all of them;
 *   2. an explicit time zone on the record → that zone;
 *   3. otherwise CONSERVATIVE: the window must hold in EVERY plausible zone — the tenant's territory zones plus the area code's
 *      zone, or every continental US zone plus the area code's when the territory is unknown. The area code may only ADD a zone
 *      to check; it never names the person's state.
 * The state rows applied are the verified state's; unverified, the strictest across the tenant's states
 * (`territoryStates`, lib/compliance-rules/law-rule-registry.ts deriveTenantJurisdictions), and every row on file when the
 * tenant's states are unknown.
 */
export function checkQuietHours(phone: string, now: Date = new Date(), evidence: RecipientLocationEvidence = {}, channel: "call" | "sms" = "call", opts: { marketing?: boolean } = {}): QuietHoursResult {
  const verified = String(evidence.verifiedState ?? "").trim().toUpperCase()
  const known = !!STATE_TO_IANA_TIMEZONE[verified]
  // One path for calls and texts: the rows that name the channel. A text that is not marketing (a transaction notice, a reply
  // in the person's own thread) keeps the federal window.
  const limits = channel === "sms" && opts.marketing === false ? null : callingLimitsFor(known ? [verified] : [...(evidence.territoryStates ?? [])], channel)
  const windowIn = (tz: string): { startHour: number; endHour: number } => {
    if (!limits) return { startHour: 8, endHour: 21 }
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(now) === "Sun" ? limits.sunday : limits
  }
  const spoken = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`
  const openIn = (tz: string, at: Date): boolean => {
    const w = !limits ? { startHour: 8, endHour: 21 } : new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at) === "Sun" ? limits.sunday : limits
    const hour = hourIn(tz, at)
    return hour >= w.startHour && hour < w.endHour // start inclusive, end exclusive
  }
  const judge = (zones: string[], basis: QuietHoursResult["basis"], state: string | null): QuietHoursResult => {
    let firstOut: { tz: string; hour: number } | null = null
    let governing: { tz: string; hour: number } | null = null
    for (const tz of zones) {
      const hour = hourIn(tz, now)
      if (Number.isNaN(hour)) { firstOut ??= { tz, hour: NaN }; continue }
      governing ??= { tz, hour }
      if (!openIn(tz, now)) firstOut ??= { tz, hour }
    }
    const at = firstOut ?? governing
    const hour = at && !Number.isNaN(at.hour) ? at.hour : null
    // Where the zone data came from, kept beside the decision (allowed sends too).
    const zip = state && state === verified ? String(evidence.verifiedZip ?? "").trim() || null : null
    const place = { state, zip, county: state ? zoneDecision(state, STATE_TO_IANA_TIMEZONE[state], zip).county : null, zone: at?.tz ?? null, zone_map_digest: ZONE_MAP_DIGEST }
    return {
      allowed: !firstOut,
      recipientLocalHour: hour,
      recipientTimezone: at?.tz ?? null,
      recipientState: state,
      basis,
      zonesChecked: zones,
      limits,
      place,
      reason: firstOut
        ? heldWords(now, zones, openIn, windowIn, channel, { state: state ?? "", zip: evidence.verifiedZip, explicit: validZone(evidence.explicitTimeZone) })
        : undefined,
    }
  }

  const explicit = validZone(evidence.explicitTimeZone)
  if (known) return judge([...new Set([...stateTimezones(verified, evidence.verifiedZip), ...(explicit ? [explicit] : [])])], explicit ? "explicit_time_zone" : "verified_address", verified)
  if (explicit) return judge([explicit], "explicit_time_zone", null)

  // The plausible zones: where the tenant works (its territory) AND the area code's zone — or, with no territory known, every
  // continental zone and the area code's. The area code only ever ADDS a zone to check; it never removes one.
  const zones = new Set<string>()
  for (const st of evidence.territoryStates ?? []) for (const z of stateTimezones(st)) zones.add(z)
  if (zones.size === 0) for (const z of CONSERVATIVE_US_ZONES) zones.add(z)
  for (const z of stateTimezones(stateFromPhone(phone))) zones.add(z)
  return judge([...zones], "conservative", null)
}

// ─── Recording disclosure ────────────────────────────────────────────────────
//
// TOMBSTONE: `getRecordingDisclosure(recipientPhone, { onlyTwoPartyStates })`
// and its private `RECORDING_DISCLOSURE` copy — DELETED. The functionality lives
// entirely in lib/communication/call-disclosures.ts:
//   · the string        → call-disclosures.ts:15  `RECORDING_DISCLOSURE` (exported,
//                          byte-identical to the copy that used to sit here — two
//                          spellings of a legal announcement is how one of them
//                          silently drifts)
//   · the prepend       → call-disclosures.ts:49  `withAiCallDisclosures`, which is
//                          idempotent (`hasRecordingDisclosure` guards it) and is
//                          the ONE composer every live path uses: the outbound
//                          dialer (lib/voice/twilio-outbound.ts:82), the inbound
//                          receptionist (lib/voice/reception-brain.ts:20,52) and the
//                          platform line (lib/voice/platform-reception.ts:91).
//
// NOTHING WAS MERGED, because the only thing this function added was the half the
// platform has ruled AGAINST: skipping the announcement in 1-party-consent states.
// call-disclosures.ts states the settled posture in its own header — "Recording
// announcement on EVERY recorded call … always announcing removes the state-lookup
// failure mode" — and the area-code→state map here is explicitly best-effort
// ("Some area codes span multiple states; we pick the dominant state"), so wiring
// the skip would have staked an all-party-consent felony exposure on a guess about
// which state a phone number is in. No caller ever asked for it.
//
// `TWO_PARTY_CONSENT_STATES` went with it: it existed only to feed that skip and
// had no other reader in the tree. `parseAreaCode` / `stateFromPhone` stay — they
// serve the quiet-hours gate above (the area code's zone joins the CONSERVATIVE set)
// and lib/communication/tcpa-gate.ts:401 (logged as `area_code_state` — evidence
// beside the decision, never the person's state).

// TOMBSTONE (orphan tranche 4): withRecordingDisclosure deleted. Its job —
// prepend the recording announcement to a call's first message — is done more
// completely by lib/communication/call-disclosures.ts:withAiCallDisclosures
// (re-exported below), which is IDEMPOTENT (never stacks a second disclosure)
// and is the documented single composer both inbound and outbound call paths
// use. The state-aware half this wrapper offered (skip in 1-party-consent
// states) briefly survived as getRecordingDisclosure — which has now been
// deleted too, for the reason that half was never wanted: the platform's settled
// posture is always-announce. See the tombstone directly above.

// ─── AI + recording disclosures ──────────────────────────────────────────────
// Pure composers live in ./call-disclosures (no server-only guard — simulators
// and the assistant builder import them directly); re-exported here so the
// call paths keep one import site.
export { hasAiDisclosure, ensureAiDisclosure, withAiCallDisclosures } from "./call-disclosures"
