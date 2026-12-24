// lib/voice/number-provisioning.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE NUMBER-PROVISIONING CORE (keep-one, no fork). Both callers — the
// tenant-context action (app/actions/phone-provisioning.ts, broker clicks
// "Add Number") and the staff-context action (app/actions/superadmin/
// number-provisioning.ts, fleet numbers console) — run THIS pipeline:
//
//   search available numbers → purchase → persist tenant_phone_numbers row →
//   phone_number_events audit line → (optionally) bind the number's webhooks
//   to the Twilio-native AI lane (bindNumberToTwilioLane).
//
// Credential resolution stays canonical (lib/voice/twilio-tenancy.ts):
// byo → tenant subaccount → platform master. ensureTenantSubaccount runs
// best-effort first so a tenant's first purchase lands INSIDE its own
// subaccount when master creds exist. Mock-safe: no creds → honest
// notConfigured — a purchase is never faked.

import { searchAvailableLocalNumbers, purchaseIncomingPhoneNumber, releaseIncomingPhoneNumber, findIncomingPhoneNumber } from "@/lib/providers/twilio/client"
import { ensureTenantSubaccount, resolveTenantTwilioCreds, type TwilioCreds } from "@/lib/voice/twilio-tenancy"
import type { CarrierKickoffResult } from "@/lib/voice/a2p-registration"
import type { LocalNumberCandidate, TenantLocationAnchor } from "@/lib/voice/local-number-search"
import { normalizePhoneE164 } from "@/lib/ads/connectors/pii"

const NOT_CONFIGURED = "Twilio not configured (missing TWILIO_ACCOUNT_SID / AUTH_TOKEN)"

// ─── The ONE phone_number_events writer ──────────────────────────────────────

export type PhoneNumberEventType = "purchased" | "manually_added" | "ported_in" | "released" | "failed" | "webhooks_bound"

/** Insert one phone_number_events audit line (best-effort — audit never masks
 *  the underlying outcome; callers that need audit-or-fail check the return). */
export async function logPhoneNumberEvent(
  svc: any,
  ev: {
    brokerageId: string
    phoneNumber: string
    eventType: PhoneNumberEventType
    /** Who/what drove this (free text vocabulary: 'staff_provisioned', 'staff_released', 'tenant_action', 'inbound_binding', …). */
    source?: string | null
    agentId?: string | null
    twilioSid?: string | null
    costUsd?: number | null
    notes?: string | null
  },
): Promise<void> {
  // Best-effort but sentinel-ledgered — the silencer ratchet forbids
  // swallowing losses; a lost events row shows up in the repair digest.
  const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
  await sentinelWrite(svc, svc.from("phone_number_events").insert({
    brokerage_id: ev.brokerageId,
    agent_id: ev.agentId ?? null,
    phone_number: ev.phoneNumber,
    event_type: ev.eventType,
    source: ev.source ?? null,
    twilio_sid: ev.twilioSid ?? null,
    cost_usd: ev.costUsd ?? null,
    notes: ev.notes ?? null,
  }), { flow: "number_provisioning", table: "phone_number_events", brokerageId: ev.brokerageId })
}

// ─── Credential resolution (canonical, shared by search + purchase + release) ─

async function resolveCreds(svc: any, brokerageId: string): Promise<TwilioCreds | null> {
  // Best-effort: give the tenant its own subaccount before the first purchase
  // (idempotent; without master creds it honestly no-ops and we fall through).
  // Falls through to the existing credentials either way — but a subaccount the provider CREATED and this side could not
  // record is said (wave 155): swallowed, it left a provider subaccount nobody knew about.
  const sub = await ensureTenantSubaccount(svc, brokerageId).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e), notConfigured: false }))
  if (!sub.ok && !sub.notConfigured) console.error("[voice] tenant subaccount not ensured:", sub.error)
  return resolveTenantTwilioCreds(svc, brokerageId)
}

// ─── Search ──────────────────────────────────────────────────────────────────

export interface NumberCandidate {
  phoneNumber: string
  friendlyName: string | null
  locality: string | null
  region: string | null
  postalCode: string | null
}

export type SearchNumbersResult =
  | { ok: true; candidates: NumberCandidate[]; credTier: TwilioCreds["tier"] }
  | { ok: false; error: string; notConfigured?: boolean }

/** Search purchasable US local numbers for this tenant (area code / locality). */
export async function searchAvailableNumbers(
  svc: any,
  brokerageId: string,
  opts: { areaCode?: string | null; locality?: string | null; limit?: number } = {},
): Promise<SearchNumbersResult> {
  const creds = await resolveCreds(svc, brokerageId)
  if (!creds) return { ok: false, error: NOT_CONFIGURED, notConfigured: true }

  // Official Twilio SDK adapter (lib/providers/twilio/client.ts) — same
  // GET /AvailablePhoneNumbers/US/Local.json endpoint, same price.
  const res = await searchAvailableLocalNumbers(creds, {
    areaCode: opts.areaCode ? String(opts.areaCode).replace(/\D/g, "").slice(0, 3) : undefined,
    inLocality: opts.locality ? String(opts.locality).slice(0, 80) : undefined,
    limit: Math.min(Math.max(opts.limit ?? 10, 1), 30),
  })
  if (!res.ok) return { ok: false, error: `Twilio number search failed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }

  const candidates: NumberCandidate[] = (res.data ?? [])
    .filter((n) => typeof n?.phoneNumber === "string" && n.phoneNumber)
    .map((n) => ({
      phoneNumber: n.phoneNumber,
      friendlyName: n.friendlyName,
      locality: n.locality,
      region: n.region,
      postalCode: n.postalCode,
    }))
  return { ok: true, candidates, credTier: creds.tier }
}

// ─── Local numbers nearest the tenant (wave 82D) ─────────────────────────────
// Owner: "the phone numbers most likely will not be toll free numbers, build
// non toll free provisioning and selection numbers which will most likely be
// area codes that start with their location." The LADDER is pure
// (lib/voice/local-number-search.ts); this is its one DB + carrier caller.
// The tenant is the CALLER's (session gate in both actions) — never a body.

type LocalNumberSuggestion =
  | { ok: true; candidates: LocalNumberCandidate[]; anchor: string; areaCode: string | null; tried: Array<{ rung: string; found: number; error?: string }>; credTier: TwilioCreds["tier"] }
  | { ok: false; error: string; notConfigured?: boolean }

/** Wave 83D — the office's coordinates. brokerages / locations carry NO
 *  lat/long column (scripts/schema-snapshot.ts), so there is nothing to cache
 *  ON the row; the point is resolved through THE free geocoder survivor
 *  (lib/external/nominatim-geocode.ts geocodeOne — Nominatim, keyless, 1 req/s)
 *  and memoised per address for the life of the process. A miss or an
 *  unreachable geocoder yields null and the ladder simply skips its
 *  NearLatLong rung — a missing point is never invented. */
type GeocodeFn = (parts: { address?: string | null; city?: string | null; state?: string | null; zip?: string | null }) => Promise<{ lat: number; lng: number } | null>
const officePointMemo = new Map<string, { lat: number; lng: number } | null>()
async function geocodeOffice(parts: { address?: string | null; city?: string | null; state?: string | null; zip?: string | null }, geocode?: GeocodeFn): Promise<{ latitude: number; longitude: number } | null> {
  if (!parts.address && !parts.zip && !(parts.city && parts.state)) return null
  const key = [parts.address, parts.city, parts.state, parts.zip].map((v) => String(v ?? "").trim().toLowerCase()).join("|")
  let p = geocode ? undefined : officePointMemo.get(key)
  if (p === undefined) {
    try {
      const fn: GeocodeFn = geocode ?? (await import("@/lib/external/nominatim-geocode")).geocodeOne
      p = await fn(parts)
    } catch { p = null }
    // Only a FOUND point is memoised — a miss or an outage is retried next time.
    if (!geocode && p) officePointMemo.set(key, p)
  }
  return p ? { latitude: p.lat, longitude: p.lng } : null
}

/** Read the tenant's location anchor: the named location (tenant-predicated)
 *  else the brokerage's own address + office phone, geocoded (wave 83D). */
async function tenantLocationAnchor(
  svc: any, brokerageId: string, opts: { locationId?: string | null; areaCode?: string | null; geocode?: GeocodeFn } = {},
): Promise<{ ok: true; anchor: TenantLocationAnchor } | { ok: false; error: string }> {
  const { data: b, error: bErr } = await svc.from("brokerages").select("phone, address, city, state, zip").eq("id", brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `brokerage location read refused: ${bErr.message}` }
  if (!b) return { ok: false, error: "Tenant not found" }
  let address: string | null = (b as any).address ?? null
  let city: string | null = (b as any).city ?? null
  let state: string | null = (b as any).state ?? null
  let zip: string | null = (b as any).zip ?? null
  if (opts.locationId) {
    const { data: loc, error: lErr } = await svc.from("locations").select("address, city, state").eq("id", opts.locationId).eq("brokerage_id", brokerageId).maybeSingle()
    if (lErr) return { ok: false, error: `location read refused: ${lErr.message}` }
    if (!loc) return { ok: false, error: "Location not found for this tenant" }
    const otherCity = !!(loc as any).city && (loc as any).city !== (b as any).city
    if (otherCity) zip = null // the brokerage ZIP is not this location's
    address = (loc as any).address ?? (otherCity ? null : address)
    city = (loc as any).city ?? city; state = (loc as any).state ?? state
  }
  const point = await geocodeOffice({ address, city, state, zip }, opts.geocode)
  return { ok: true, anchor: { areaCode: opts.areaCode ?? null, phone: (b as any).phone ?? null, city, state, zip, latitude: point?.latitude ?? null, longitude: point?.longitude ?? null } }
}

/** Suggest purchasable LOCAL numbers nearest the tenant — area code first,
 *  nearby fallback, toll-free only when asked (the secondary option). */
export async function suggestLocalNumbers(
  svc: any, brokerageId: string,
  opts: { locationId?: string | null; areaCode?: string | null; includeTollFree?: boolean; limit?: number; geocode?: GeocodeFn } = {},
): Promise<LocalNumberSuggestion> {
  const { planLocalNumberSearch, runLocalNumberSearch } = await import("@/lib/voice/local-number-search")
  const loc = await tenantLocationAnchor(svc, brokerageId, opts)
  if (!loc.ok) return { ok: false, error: loc.error }
  const plan = planLocalNumberSearch(loc.anchor, { includeTollFree: opts.includeTollFree === true })
  if (!plan.ok) return { ok: false, error: plan.reason }
  const creds = await resolveCreds(svc, brokerageId)
  if (!creds) return { ok: false, error: NOT_CONFIGURED, notConfigured: true }
  const { searchAvailableTollFreeNumbers } = await import("@/lib/providers/twilio/client")
  const res = await runLocalNumberSearch(plan, async (step, limit) => {
    const r = step.rung === "toll_free"
      ? await searchAvailableTollFreeNumbers(creds, { limit })
      : await searchAvailableLocalNumbers(creds, { ...step.params, limit })
    return r.ok ? { ok: true as const, rows: r.data ?? [] } : { ok: false as const, error: `(${r.status ?? "—"}) ${r.error ?? "unknown"}` }
  }, { limit: opts.limit ?? 10 })
  if (!res.ok) return { ok: false, error: res.reason }
  return { ok: true, candidates: res.candidates, anchor: res.anchor, areaCode: res.areaCode, tried: res.tried, credTier: creds.tier }
}

// ─── Provision (search-or-exact → purchase → persist → event → bind) ─────────

export interface ProvisionNumberParams {
  brokerageId: string
  /** Exact candidate (E.164) picked from a search; omit to buy the first match for areaCode. */
  phoneNumber?: string | null
  areaCode?: string | null
  /** 'agent' rows carry agentUserId; staff-provisioned inventory is 'brokerage'-scoped. Wave 159 QZ (lane QC2): a TEAM's number
   *  carries teamId (scope_type 'team', already in the CHECK). */
  scopeType: "agent" | "brokerage" | "team"
  agentUserId?: string | null
  teamId?: string | null
  /** An OFFICE's number (wave 159 QZ, lane QC2) is a 'brokerage' line that names its office (locations.id) — scope_type is not
   *  widened, so every reader of it keeps treating the line as the brokerage's. The column is owner packet m1495
   *  (tenant_phone_numbers.location_id): refused BEFORE any purchase until it is applied. */
  locationId?: string | null
  /** agents.id — for the phone_number_events FK line (null for brokerage scope). */
  agentId?: string | null
  /** phone_number_events.source — e.g. 'staff_provisioned'. */
  eventSource?: string | null
  eventNotes?: string | null
  /** Point the number's VoiceUrl/SmsUrl/StatusCallback at our AI lane after purchase. */
  bindToVoiceLane?: boolean
  /** TENANT purchases enforce the plan's phone allowance (bundle → metered
   *  overage → hard cap); the staff fleet console leaves this off (staff
   *  provision on a tenant's behalf and see the numbers console directly). */
  enforceTenantAllowance?: boolean
  /** The person pressing buy (the SESSION's acting user) — named on the purchase's ledger receipt. Fix lane FP3. */
  actorUserId?: string | null
  /** Wave 159 lane TW: the CALLER's key for this one purchase. A retry that carries the same key is the same purchase: the
   *  ledger claim answers it as a replay and nothing more is bought. Omitted → each press is its own purchase (as before). */
  idempotencyKey?: string | null
}

export type ProvisionNumberResult =
  | { ok: true; phoneNumber: string; twilioSid: string | null; numberRowId: string | null; credTier: TwilioCreds["tier"]; bound: boolean; bindNote?: string; billing?: "included" | "overage"; monthlyOverageCents?: number; /** wave 81D: the automatic carrier-registration kickoff outcome (honest; may be "not kicked" with the reason). */ registration?: CarrierKickoffResult }
  /** `priceNotConfigured` (wave 140J): the overage rate for this tier is not administered —
   *  the purchase was refused BEFORE Twilio and the platform incident was raised. Not a cap. */
  /** `spendCapRequired` / `overSpendCap` (wave 159 QZ, lane QC2): a PAID number (beyond the plan's included count) refused
   *  BEFORE Twilio because no monthly telephone spending cap is recorded, or because it would not fit the recorded one.
   *  `packetPending` names the owner packet a scope waits on (an office number — m1495). */
  | { ok: false; error: string; notConfigured?: boolean; capReached?: boolean; priceNotConfigured?: boolean; spendCapRequired?: boolean; overSpendCap?: boolean; packetPending?: string; /** fix lane FP3: the provider SOLD the number and the row was not saved (money spent; reconcile). */ purchasedUnsaved?: boolean; /** lane TW: the provider's answer was lost and Twilio could not be asked — nothing more is bought until it is reconciled. */ purchaseUncertain?: boolean }

/** The notes prefix of a purchase whose outcome is NOT KNOWN (the answer was lost and Twilio could not be asked). The ONE spelling
 *  reconcileUncertainPurchases looks for; a later event for the same number settles it. */
export const UNCERTAIN_PURCHASE = "UNCERTAIN_PURCHASE:"

/** PURE: a provider answer that does not say whether the purchase happened — no status at all (timeout, reset) or a 5xx. */
function isUncertainProviderAnswer(status: number | null | undefined): boolean {
  return status == null || status >= 500
}

/**
 * Before buying, settle every earlier purchase of this tenant whose outcome is still unknown (its latest event is an
 * UNCERTAIN_PURCHASE). Twilio is asked whether it holds the number (IncomingPhoneNumbers by phone number):
 *   held, and it is the number being bought now → adopted (returned; not bought again);
 *   held, another number                       → recorded as bought ('purchased', reconcile note) so it is not lost;
 *   not held                                   → recorded as not bought;
 *   Twilio cannot be asked, or the events cannot be read → refuse (nothing bought now).
 */
async function reconcileUncertainPurchases(svc: any, creds: TwilioCreds, params: ProvisionNumberParams, targetNumber: string): Promise<{ ok: true; adoptedSid: string | null } | { ok: false; error: string }> {
  const { data, error } = await svc.from("phone_number_events").select("phone_number, event_type, notes, created_at")
    .eq("brokerage_id", params.brokerageId).order("created_at", { ascending: false }).limit(200)
  if (error) return { ok: false, error: `Earlier purchases could not be checked (${error.message}) — nothing was bought.` }
  const latest = new Map<string, { event_type: string; notes: string | null }>()
  for (const e of (data ?? []) as Array<{ phone_number: string; event_type: string; notes: string | null }>) {
    if (e?.phone_number && !latest.has(e.phone_number)) latest.set(e.phone_number, e)
  }
  const open = [...latest.entries()].filter(([, e]) => e.event_type === "failed" && String(e.notes ?? "").startsWith(UNCERTAIN_PURCHASE)).map(([n]) => n)
  let adoptedSid: string | null = null
  for (const number of open) {
    const check = await findIncomingPhoneNumber(creds, number)
    if (!check.ok) return { ok: false, error: `An earlier purchase (number ending ${number.replace(/\D/g, "").slice(-4)}) has an unknown outcome and Twilio could not be asked now — nothing was bought. Try again shortly.` }
    if (check.data?.sid) {
      if (number === targetNumber) { adoptedSid = check.data.sid; continue }
      await logPhoneNumberEvent(svc, { brokerageId: params.brokerageId, phoneNumber: number, eventType: "purchased", source: "purchase_reconcile", twilioSid: check.data.sid,
        notes: "reconciled: bought during an earlier attempt whose answer was lost; not assigned to a line yet -- attach or release it" })
    } else {
      await logPhoneNumberEvent(svc, { brokerageId: params.brokerageId, phoneNumber: number, eventType: "failed", source: "purchase_reconcile",
        notes: "reconciled: Twilio holds no such number -- the earlier purchase did not happen" })
    }
  }
  return { ok: true, adoptedSid }
}

/** The full purchase pipeline — the ONE implementation both the tenant action
 *  and the staff console run. Failures are honest: a purchase that lands but
 *  fails to save is logged 'failed' with a reconcile note, never swallowed.
 *
 *  A TENANT purchase RESERVES before it buys (wave 159 round QZ, fix lane FP3 — FP1 B12): the gate, the purchase and the save run
 *  inside ONE action-ledger claim (withActionLedger, LAW 5) whose detail carries `reserved_numbers`, and the spend gate inside it
 *  (lib/billing/phone-plan-resolve.ts readTelephoneSpend) counts every OTHER purchase still in flight as bought. Each press is its
 *  own claim; a claim the ledger refuses refuses the purchase (nothing bought). The claim settles `executed` once the number row
 *  is saved, `executed` with outcome purchased_not_saved when the provider sold a number the row could not hold (money was spent),
 *  and `skipped` when nothing was bought — the release. The staff fleet console (no allowance) runs the pipeline as before. */
export async function provisionNumber(svc: any, params: ProvisionNumberParams): Promise<ProvisionNumberResult> {
  if (!params.enforceTenantAllowance) return provisionNumberPipeline(svc, params, null)
  const [{ withActionLedger }, { TELEPHONE_NUMBER_PURCHASE_ACTION }] = await Promise.all([import("@/lib/kernel/action-ledger"), import("@/lib/billing/phone-plan-resolve")])
  // The reservation key is spelled from the action's own name (one vocabulary); nothing reads it by prefix.
  const callerKey = String(params.idempotencyKey ?? "").trim().slice(0, 120)
  const reservationKey = `${TELEPHONE_NUMBER_PURCHASE_ACTION}:${params.brokerageId}:${callerKey || globalThis.crypto.randomUUID()}`
  return withActionLedger<ProvisionNumberResult>(
    {
      brokerageId: params.brokerageId, action: TELEPHONE_NUMBER_PURCHASE_ACTION,
      actor: params.actorUserId ? { type: "user", userId: params.actorUserId } : { type: "system" },
      subject: { type: "brokerage", id: params.brokerageId, ref: `${params.scopeType} number` },
      reasonCode: "HUMAN_REQUESTED", riskClass: "FINANCIAL", systemSource: "number_provisioning", idempotencyKey: reservationKey,
      // The number itself is named by its last four digits only (the phone_a2p evidence rule below).
      detail: { reserved_numbers: 1, scope_type: params.scopeType, team_id: params.teamId ?? null, location_id: params.locationId ?? null, requested_last4: params.phoneNumber ? params.phoneNumber.replace(/\D/g, "").slice(-4) || null : null, area_code: params.areaCode ?? null },
    },
    () => provisionNumberPipeline(svc, params, { ownIdempotencyKey: reservationKey }),
    {
      settle: (r) => r.ok
        ? { status: "executed", outcome: `purchased:${r.billing ?? "included"}`, providerRef: r.twilioSid, error: null }
        : r.purchasedUnsaved
          ? { status: "executed", outcome: "purchased_not_saved", error: r.error }
          : r.purchaseUncertain
          // Money MAY have been spent: the reservation stays counted until the outcome is reconciled.
          ? { status: "executed", outcome: "purchase_uncertain", error: r.error }
          : { status: "skipped", outcome: "not_bought", error: r.error },
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `The purchase could not be recorded (${claim.error}) — nothing was bought.` : "This purchase is already being recorded — nothing more was bought." }),
    },
    { client: svc },
  )
}

/** The pipeline itself (allowance gate → spend gate → owner checks → search → purchase → persist → audit → bind → registration).
 *  Module-private: provisionNumber above is its one caller. `reservation` = the calling purchase's own ledger claim (tenant
 *  purchases), so the spend gate leaves it out of what other purchases hold. */
async function provisionNumberPipeline(svc: any, params: ProvisionNumberParams, reservation: { ownIdempotencyKey: string } | null): Promise<ProvisionNumberResult> {
  // 0. Plan-allowance gate (tenant purchases only). The bundle is metered resale:
  //    inside the included count is free, beyond it is billable overage, and the
  //    hard cap is a runaway backstop — the ONLY case that blocks a purchase.
  let billing: "included" | "overage" | undefined
  let monthlyOverageCents = 0
  if (params.enforceTenantAllowance) {
    const { evaluateTenantNumberProvisioning } = await import("@/lib/billing/phone-plan-resolve")
    const verdict = await evaluateTenantNumberProvisioning(svc, params.brokerageId)
    if (!verdict.allowed) {
      // Two refusals, told apart: the hard cap (upgrade), or an overage rate that
      // is not configured (price_not_configured — the resolver already raised the
      // platform incident; nothing is bought, nothing is guessed).
      if (verdict.priceNotConfigured) return { ok: false, error: verdict.reason ?? verdict.priceNotConfigured.tenantMessage, priceNotConfigured: true }
      return { ok: false, error: verdict.reason ?? "Your plan's active-number limit has been reached", capReached: true }
    }
    billing = verdict.billing
    monthlyOverageCents = verdict.monthlyOverageCents ?? 0
    // QZ08 (wave 159 round QZ, lane QC2) — NO UNCAPPED SPEND. A paid number (beyond the bundle) is bought only under the
    // monthly telephone spending cap the finance seat recorded, and only when every paid number, this one included, fits it
    // (lib/billing/phone-plan-resolve.ts judgeTelephoneSpend). Counted and read with their errors — a refused read refuses.
    const { readTelephoneSpend } = await import("@/lib/billing/phone-plan-resolve")
    const spend = await readTelephoneSpend(svc, params.brokerageId, 1, { ownIdempotencyKey: reservation?.ownIdempotencyKey ?? null })
    if (!spend.ok) return { ok: false, error: spend.error }
    if (!spend.verdict.allowed) return { ok: false, error: spend.verdict.reason ?? "This number would be paid beyond your plan — nothing was bought.", spendCapRequired: spend.verdict.capRequired, overSpendCap: !spend.verdict.capRequired && spend.verdict.perNumberCents !== null }
    if (spend.verdict.paid) { billing = "overage"; monthlyOverageCents = spend.verdict.perNumberCents ?? monthlyOverageCents }
  }

  // The owner a number is FOR, settled before anything is bought: a team number names a team of THIS tenant; an office number
  // names an office of this tenant AND needs owner packet m1495 (tenant_phone_numbers.location_id) — probed live, so an office
  // purchase is refused in words, never bought and then refused by the save (PGRST204 refuses the whole insert).
  if (params.locationId && params.scopeType !== "brokerage") return { ok: false, error: "An office's number is the brokerage's line for that office — it cannot also be an agent's or a team's. Nothing was bought." }
  if (params.scopeType === "team" || params.locationId) {
    const isTeam = params.scopeType === "team"
    const ownerId = isTeam ? params.teamId : params.locationId
    const table = isTeam ? "teams" : "locations"
    if (!ownerId) return { ok: false, error: "Choose the team this number is for — nothing was bought." }
    const { data: owner, error: ownerErr } = await svc.from(table).select("id").eq("id", ownerId).eq("brokerage_id", params.brokerageId).maybeSingle()
    if (ownerErr || !owner) return { ok: false, error: `That ${isTeam ? "team" : "office"} is not part of your brokerage${ownerErr ? ` (${ownerErr.message})` : ""} — nothing was bought.` }
    if (!isTeam) {
      const { error: probeErr } = await svc.from("tenant_phone_numbers").select("location_id").eq("brokerage_id", params.brokerageId).limit(1)
      const code = (probeErr as { code?: string } | null)?.code
      if (probeErr && (code === "42703" || code === "PGRST204")) return { ok: false, error: "Office telephone numbers are not switched on yet (owner packet m1495 is not applied) — nothing was bought.", packetPending: "m1495" }
      if (probeErr) return { ok: false, error: `Office numbers could not be checked (${probeErr.message}) — nothing was bought.` }
    }
  }

  const creds = await resolveCreds(svc, params.brokerageId)
  if (!creds) return { ok: false, error: NOT_CONFIGURED, notConfigured: true }

  // 1. Target number: exact candidate, else first search match.
  let targetNumber = params.phoneNumber?.trim() || null
  if (!targetNumber && !params.areaCode) {
    // Wave 82D — no number and no area code (the auto-provision path) used to
    // buy whatever US number Twilio listed first. Now: the first LOCAL number
    // nearest the tenant (area code → nearby ladder), never toll-free here.
    const near = await suggestLocalNumbers(svc, params.brokerageId, { limit: 1 })
    if (!near.ok) return near
    targetNumber = near.candidates[0]?.phoneNumber ?? null
    if (!targetNumber) return { ok: false, error: `No available local numbers found near ${near.anchor || "the tenant's location"}` }
  }
  if (!targetNumber) {
    const search = await searchAvailableNumbers(svc, params.brokerageId, { areaCode: params.areaCode, limit: 1 })
    if (!search.ok) return search
    targetNumber = search.candidates[0]?.phoneNumber ?? null
    if (!targetNumber) {
      return { ok: false, error: `No available numbers found${params.areaCode ? ` in area code ${params.areaCode}` : ""}` }
    }
  }

  // 1b. RECONCILE BEFORE BUYING AGAIN (wave 159 lane TW — owner, Dec 22: "reconcile uncertain outcomes before retrying purchase").
  //     An earlier purchase whose answer was lost is settled against Twilio FIRST: bought → the number is adopted (this same
  //     number) or recorded as bought; not bought → recorded; Twilio unreachable → nothing is bought now.
  const prior = await reconcileUncertainPurchases(svc, creds, params, targetNumber)
  if (!prior.ok) return { ok: false, error: prior.error, purchaseUncertain: true }

  // 2. Purchase. Official Twilio SDK adapter — same
  //    POST /IncomingPhoneNumbers.json endpoint, same price.
  let purchasedSid: string | null
  let reconcileNote: string | null = null
  if (prior.adoptedSid) {
    purchasedSid = prior.adoptedSid
    reconcileNote = "reconciled: bought on an earlier attempt whose answer was lost — adopted, not bought again"
  } else {
    const purchaseRes = await purchaseIncomingPhoneNumber(creds, targetNumber)
    if (!purchaseRes.ok) {
      const body = purchaseRes.error ?? ""
      if (isUncertainProviderAnswer(purchaseRes.status)) {
        // No answer, or a 5xx: Twilio may have sold the number. Ask before anything else — never buy twice.
        const check = await findIncomingPhoneNumber(creds, targetNumber)
        if (check.ok && check.data?.sid) {
          purchasedSid = check.data.sid
          reconcileNote = `reconciled: the purchase answer was lost (${purchaseRes.status ?? "no answer"}) and Twilio holds the number`
        } else if (check.ok) {
          await logPhoneNumberEvent(svc, {
            brokerageId: params.brokerageId, agentId: params.agentId, phoneNumber: targetNumber, eventType: "failed", source: params.eventSource,
            notes: `Twilio purchase answer lost (${purchaseRes.status ?? "no answer"}): ${body} -- reconciled: Twilio holds no such number, nothing was bought`,
          })
          return { ok: false, error: `Twilio did not answer the purchase (${purchaseRes.status ?? "no answer"}); checked — the number was not bought. You can try again.` }
        } else {
          await logPhoneNumberEvent(svc, {
            brokerageId: params.brokerageId, agentId: params.agentId, phoneNumber: targetNumber, eventType: "failed", source: params.eventSource,
            notes: `${UNCERTAIN_PURCHASE} Twilio purchase answer lost (${purchaseRes.status ?? "no answer"}): ${body}; the check also failed (${check.error ?? check.status ?? "no answer"}) -- reconcile before any retry`,
          })
          return { ok: false, purchaseUncertain: true, error: "Twilio did not answer the purchase and could not be asked whether it went through. Nothing more will be bought until that is settled — try again shortly." }
        }
      } else {
        await logPhoneNumberEvent(svc, {
          brokerageId: params.brokerageId, agentId: params.agentId, phoneNumber: targetNumber,
          eventType: "failed", source: params.eventSource,
          notes: `Twilio purchase failed (${purchaseRes.status ?? "—"}): ${body}`,
        })
        return { ok: false, error: `Twilio purchase failed (${purchaseRes.status ?? "—"}): ${body}` }
      }
    } else {
      purchasedSid = purchaseRes.data?.sid ?? null
    }
  }

  // 3. Persist the number row. twilio_number_sid is the Twilio
  //    IncomingPhoneNumbers .sid — the handle bindNumberToTwilioLane needs to
  //    register this number's webhooks, so it is written at purchase time.
  const { data: inserted, error: saveErr } = await svc.from("tenant_phone_numbers").insert({
    agent_user_id: params.scopeType === "agent" ? params.agentUserId ?? null : null,
    brokerage_id: params.brokerageId,
    scope_type: params.scopeType,
    ...(params.scopeType === "team" ? { team_id: params.teamId ?? null } : {}),
    ...(params.locationId ? { location_id: params.locationId } : {}),
    phone_number: targetNumber,
    phone_digits: normalizePhoneE164(targetNumber) ?? targetNumber.replace(/\D/g, ""), // R2C-12 rest (159X3): the ONE stored spelling
    twilio_number_sid: purchasedSid,
    number_source: "byoc_twilio",
    is_active: true,
  }).select("id").maybeSingle()
  if (saveErr) {
    await logPhoneNumberEvent(svc, {
      brokerageId: params.brokerageId, agentId: params.agentId, phoneNumber: targetNumber,
      eventType: "failed", source: params.eventSource, twilioSid: purchasedSid,
      notes: `Number PURCHASED on Twilio but the assignment save failed: ${saveErr.message} -- reconcile manually`,
    })
    return { ok: false, error: `Number purchased but not saved (${saveErr.message}) -- support has been notified via the audit log`, purchasedUnsaved: true }
  }
  const numberRowId = (inserted as any)?.id ?? null

  // 4. The audit line — the billing disposition (bundle vs metered overage) is
  //    stamped so finance can trace which numbers ride the plan and which bill.
  const billingNote = billing
    ? `plan:${billing}${billing === "overage" ? ` (+${(monthlyOverageCents / 100).toFixed(2)}/mo)` : ""}`
    : null
  await logPhoneNumberEvent(svc, {
    brokerageId: params.brokerageId, agentId: params.agentId, phoneNumber: targetNumber,
    eventType: "purchased", source: params.eventSource, twilioSid: purchasedSid,
    costUsd: 1.15, notes: [params.eventNotes, billingNote, reconcileNote].filter(Boolean).join(" · ") || null,
  })

  // 5. Optional webhook binding onto the Twilio-native AI lane (best-effort:
  //    a bind failure never undoes a real purchase — it is reported honestly).
  let bound = false
  let bindNote: string | undefined
  if (params.bindToVoiceLane && numberRowId) {
    const { bindNumberToTwilioLane } = await import("@/lib/voice/inbound-number-binding")
    const bind = await bindNumberToTwilioLane(svc, numberRowId).catch((err: any) => ({ ok: false as const, error: String(err?.message ?? err) }))
    bound = bind.ok
    if (!bind.ok) bindNote = `Purchased + saved, but webhook binding failed: ${bind.error}`
  } else if (params.bindToVoiceLane && !numberRowId) {
    bindNote = "Purchased + saved, but the row id was not returned — bind the number from its row later"
  }

  // 6. AUTOMATIC BUSINESS REGISTRATION (wave 81D — owner: "automatic
  //    registering business after phone number purchase/port over so can use
  //    the phone/test feature"). Best-effort, never undoes the purchase; the
  //    lane (10DLC vs toll-free) follows the number; the outcome is audited on
  //    phone_number_events and reported here so the caller can show it.
  let registration: CarrierKickoffResult | undefined
  let kickoffError: string | null = null
  try {
    const { kickCarrierRegistration } = await import("@/lib/voice/a2p-registration")
    registration = await kickCarrierRegistration(svc, { brokerageId: params.brokerageId, phoneNumber: targetNumber, trigger: "purchased" })
  } catch (err) {
    kickoffError = (err as Error)?.message ?? "carrier registration kickoff threw"
    console.warn("[number-provisioning] carrier registration kickoff failed (the number is purchased and bound):", kickoffError)
  }
  // WAVE 150 (lane 150DAC — canary 16): the PURCHASE door reports the same immediate post-condition the BYO / port-in
  // door already did (wave 141B). Before this, a kickoff that threw on a freshly BOUGHT number reached nobody but a
  // console line, and waited for the hourly carrier tick to be noticed. Now it is evidenced and routed in-request.
  await reportPhoneA2pOutcome(svc, {
    brokerageId: params.brokerageId, numberRowId, actorUserId: params.agentUserId ?? null, eventSource: params.eventSource ?? null,
    number: targetNumber, source: "purchased", bound, registration, registrationNote: registration?.statusLine ?? kickoffError,
  })

  return { ok: true, phoneNumber: targetNumber, twilioSid: purchasedSid, numberRowId, credTier: creds.tier, bound, bindNote, billing, monthlyOverageCents, registration }
}

/** THE ONE phone_a2p post-condition report (both number doors — purchase and BYO / port-in — call it right after the
 *  carrier kickoff). The step's post-condition is "carrier registration STARTED (or is honestly waiting on the tenant /
 *  the carrier)"; a kickoff that THREW is routed now to the AI ISA (READINESS_OWNER.communications) — never left for
 *  the hourly tick alone. Evidence carries the number's last four digits only; the tenant sentence names no provider. */
async function reportPhoneA2pOutcome(svc: any, p: {
  brokerageId: string; numberRowId: string | null; actorUserId: string | null; eventSource: string | null
  number: string; source: string; bound: boolean; registration: CarrierKickoffResult | undefined; registrationNote: string | null
}): Promise<void> {
  try {
    const { reportOperationOutcome } = await import("@/lib/kernel/immediate-operations")
    await reportOperationOutcome(svc, {
      operation: "phone_a2p", brokerageId: p.brokerageId, ok: p.registration !== undefined,
      subjectType: "tenant_phone_number", subjectId: p.numberRowId ?? null, actorUserId: p.actorUserId,
      source: p.eventSource === "tenant_action" ? "ui" : "system",
      evidence: { number_last4: p.number.replace(/\D/g, "").slice(-4), source: p.source, bound: p.bound, registration: p.registrationNote ?? null },
      error: p.registration === undefined ? p.registrationNote ?? "carrier registration kickoff threw" : null,
      tenantFacing: p.registration === undefined ? "business registration for your new number could not start — the OS will retry and tell you if it needs your business profile" : null,
    })
  } catch (err) {
    console.warn("[number-provisioning] phone_a2p outcome not reported:", (err as Error)?.message)
  }
}

// ─── Attach a number the tenant already OWNS (BYO / ported) ──────────────────
// Wave 83D: the post-gate body of app/actions/phone-provisioning.ts
// manuallyAddAgentPhone, moved here VERBATIM IN BEHAVIOUR so the port-in cron
// (lib/voice/number-port-in.ts — a completed port lands with no session) runs
// the SAME guards the human door runs, never a second copy of them:
//   GUARD 1 — global active-number collision (fails CLOSED on a refused read;
//             never discloses which other tenant holds it);
//   GUARD 2 — ownership proof: the number must sit in the Twilio account this
//             tenant's creds resolve to (SDK IncomingPhoneNumbers lookup; the
//             SID is taken from Twilio's answer, never from a caller);
//   then row → webhook bind → phone_number_events → kickCarrierRegistration.
// The caller owns identity (session gate or the cron's own tenant loop).

export type AttachOwnedNumberResult =
  | { ok: true; phoneNumber: string; twilioSid: string | null; numberRowId: string | null; bound: boolean; bindNote?: string; registration?: CarrierKickoffResult; registrationNote?: string }
  | { ok: false; error: string }

export async function attachOwnedNumber(
  svc: any,
  params: {
    brokerageId: string
    phoneNumber: string
    /** 'agent' needs agentUserId (+ agentId for the audit FK); 'team' needs teamId; else brokerage inventory. */
    scopeType: "agent" | "brokerage" | "team"
    agentUserId?: string | null
    agentId?: string | null
    /** teams.id — the caller has already proved it is the session tenant's (wave 159 round Y, Y7A). */
    teamId?: string | null
    department?: string | null
    /** Retire the agent's current active line first (the agent-phone door: one line per agent). Default true. */
    retireAgentCurrent?: boolean
    /** A SID the admin typed — when given it must be the SID the carrier reports for this number in the tenant's account. */
    claimedSid?: string | null
    source: "manually_added" | "ported_in"
    eventSource: string
  },
): Promise<AttachOwnedNumberResult> {
  // R2C-12 rest (159X3; CLAUDE.md §6): the ONE stored spelling (lib/ads/connectors/pii.ts normalizePhoneE164) — the collision read
  // and the insert below use it, so a number typed with or without its country code is the same number.
  const digits = normalizePhoneE164(String(params.phoneNumber ?? "")) ?? ""
  if (!digits) return { ok: false, error: "Enter a valid phone number" }
  const cleaned = `+${digits}`

  // GUARD 1 — global collision (deliberately NOT tenant-scoped).
  const { data: collision, error: collisionErr } = await svc
    .from("tenant_phone_numbers")
    .select("id, brokerage_id")
    .eq("phone_digits", digits)
    .eq("is_active", true)
    .limit(1)
  if (collisionErr) return { ok: false, error: "Could not verify the number is free — nothing was added" }
  if (collision && collision.length > 0) {
    const owner = (collision[0] as any).brokerage_id
    return { ok: false, error: owner === params.brokerageId ? "That number is already active on your account" : "That number is already in use on this platform" }
  }

  // GUARD 2 — ownership proof against the tenant's resolved Twilio account.
  const creds = await resolveTenantTwilioCreds(svc, params.brokerageId)
  if (!creds) return { ok: false, error: "The telephone line isn't connected yet, so number ownership can't be verified — nothing was added." }
  // Wave 159 round Y review (A2): THE PLATFORM'S OWN ACCOUNT PROVES NOTHING ABOUT A TENANT. resolveTenantTwilioCreds falls back
  // to the platform master when the tenant has neither its own Twilio (byo) nor a subaccount — and a lookup there finds every
  // number the PLATFORM holds, including lines in other tenants' service. Ownership is proved only in the tenant's own account
  // (byo or its subaccount — the port-in cron ensures the subaccount before it lands a port). Refused, nothing added.
  if (creds.tier === "master") {
    return { ok: false, error: "Number ownership can only be verified in your brokerage's own telephone account, and none is set up yet — connect your Twilio account or finish phone setup first. Nothing was added." }
  }
  const { findIncomingPhoneNumber } = await import("@/lib/providers/twilio/client")
  const own = await findIncomingPhoneNumber(creds, cleaned)
  if (!own.ok) return { ok: false, error: `Could not verify the number with the carrier (${own.status ?? "—"}) — nothing was added.` }
  if (!own.data) return { ok: false, error: "That number isn't in your telephone account. Numbers must be owned by your brokerage before they can be added." }
  const verifiedSid = own.data.sid
  // Wave 159 round Y (Y7A — G159-N26): a typed SID is a claim, the carrier's answer is the fact. A mismatch is somebody
  // else's number (or a paste error) — refused, nothing added.
  const claimed = params.claimedSid?.trim() || null
  if (claimed && claimed !== verifiedSid) {
    return { ok: false, error: "The number ID you entered doesn't match the one your telephone account reports for this number — nothing was added." }
  }
  if (params.scopeType === "team" && !params.teamId) return { ok: false, error: "Team not found" }

  if (params.scopeType === "agent" && params.retireAgentCurrent !== false) {
    if (!params.agentUserId) return { ok: false, error: "Agent not found" }
    // Deactivate any existing active number for this agent (read the refusal).
    const { error: deErr } = await svc.from("tenant_phone_numbers").update({ is_active: false })
      .eq("agent_user_id", params.agentUserId).eq("brokerage_id", params.brokerageId).eq("is_active", true)
    if (deErr) return { ok: false, error: `Could not retire the agent's current number (${deErr.message}) — nothing was added` }
  }

  // number_source CHECK allows (byoc_twilio|ported) only.
  const { data: inserted, error } = await svc
    .from("tenant_phone_numbers")
    .insert({
      agent_user_id: params.scopeType === "agent" ? params.agentUserId : null,
      team_id: params.scopeType === "team" ? params.teamId : null,
      brokerage_id: params.brokerageId,
      scope_type: params.scopeType,
      phone_number: cleaned,
      phone_digits: digits,
      twilio_number_sid: verifiedSid,
      number_source: params.source === "ported_in" ? "ported" : "byoc_twilio",
      department: params.department ?? null,
      is_active: true,
    })
    .select("id")
    .single()
  // 23505: the one-active-row-per-number index (owner packet m1403) caught a race GUARD 1 could not see.
  if (error) return { ok: false, error: (error as { code?: string }).code === "23505" ? "That number is already in use on this platform" : error.message }

  let bound = false
  let bindNote: string | undefined
  const numberRowId = (inserted as { id?: string } | null)?.id ?? null
  if (numberRowId) {
    const { bindNumberToTwilioLane } = await import("@/lib/voice/inbound-number-binding")
    const bind = await bindNumberToTwilioLane(svc, numberRowId).catch((err: any) => ({ ok: false as const, error: String(err?.message ?? err) }))
    bound = bind.ok
    if (!bind.ok) bindNote = `Number saved, but pointing it at the AI lane failed: ${bind.error}`
  } else {
    bindNote = "Number saved, but the row id was not returned — bind it from its row later"
  }

  await logPhoneNumberEvent(svc, {
    brokerageId: params.brokerageId,
    agentId: params.agentId ?? null,
    phoneNumber: cleaned,
    eventType: params.source === "ported_in" ? "ported_in" : "manually_added",
    source: params.eventSource,
    twilioSid: verifiedSid,
  })

  // AUTOMATIC BUSINESS REGISTRATION after a port-in / BYO add (wave 81D) —
  // best-effort, audited, honest about a missing business profile.
  let registration: CarrierKickoffResult | undefined
  let registrationNote: string | undefined
  try {
    const { kickCarrierRegistration } = await import("@/lib/voice/a2p-registration")
    registration = await kickCarrierRegistration(svc, { brokerageId: params.brokerageId, phoneNumber: cleaned, trigger: params.source === "ported_in" ? "ported_in" : "manually_added" })
    registrationNote = registration.statusLine
  } catch (err) {
    registrationNote = `Business registration could not start: ${(err as Error)?.message ?? "unknown"}`
  }

  // IMMEDIATE OPERATION OUTCOME (wave 141B — phone_a2p). The number landed; the post-condition of THIS
  // step is "carrier registration STARTED (or is honestly waiting on the tenant / the carrier)". A kickoff
  // that THREW is routed now to the AI ISA (communications owner) — never left for the hourly tick alone;
  // the carrier's own verdict (pending / action required / rejected) rides the readiness `communications`
  // check the consumer re-verifies. Evidence carries the number's last four digits only.
  await reportPhoneA2pOutcome(svc, {
    brokerageId: params.brokerageId, numberRowId, actorUserId: params.agentUserId ?? null, eventSource: params.eventSource,
    number: cleaned, source: params.source, bound, registration, registrationNote: registrationNote ?? null,
  })

  return { ok: true, phoneNumber: cleaned, twilioSid: verifiedSid, numberRowId, bound, bindNote, registration, registrationNote }
}

// ─── Release (Twilio release → deactivate row → event) ───────────────────────

export type ReleaseNumberResult =
  | { ok: true; phoneNumber: string; twilioReleased: boolean; note?: string }
  | { ok: false; error: string; notConfigured?: boolean }

/** Release a number: delete it from Twilio (when a SID is on file), deactivate
 *  the inventory row, write the 'released' audit line. Honest failure modes:
 *  a live Twilio delete that fails leaves the row ACTIVE (nothing pretended);
 *  a number with no SID on file (manual/BYO add) is a DB-only release, stated. */
export async function releaseNumber(
  svc: any,
  params: { brokerageId: string; numberRowId: string; eventSource?: string | null; notes?: string | null },
): Promise<ReleaseNumberResult> {
  const { data: row } = await svc.from("tenant_phone_numbers")
    .select("id, brokerage_id, phone_number, twilio_number_sid, is_active")
    .eq("id", params.numberRowId).maybeSingle()
  const n = row as any
  if (!n) return { ok: false, error: "Number row not found" }
  if (n.brokerage_id !== params.brokerageId) return { ok: false, error: "Number does not belong to this tenant" }
  if (!n.is_active) return { ok: false, error: "Number is already inactive" }

  let twilioReleased = false
  let note: string | undefined
  if (n.twilio_number_sid) {
    const creds = await resolveCreds(svc, params.brokerageId)
    if (!creds) {
      // A Twilio-owned number cannot be honestly released without creds.
      return { ok: false, error: `${NOT_CONFIGURED} — this number has a Twilio SID on file and cannot be released without credentials. Nothing was changed.`, notConfigured: true }
    }
    // Official Twilio SDK adapter — same DELETE /IncomingPhoneNumbers/{sid}.json endpoint.
    const res = await releaseIncomingPhoneNumber(creds, n.twilio_number_sid)
    if (res.ok) {
      twilioReleased = true
    } else if (res.status === 404) {
      note = "Number was not found on Twilio (already released there) — inventory row deactivated"
    } else {
      return { ok: false, error: `Twilio release failed (${res.status ?? "—"}): ${res.error ?? "unknown"} — the number stays ACTIVE (nothing was changed)` }
    }
  } else {
    note = "No Twilio SID on file (manually added / ported number) — DB-only release"
  }

  const { error: updErr } = await svc.from("tenant_phone_numbers").update({ is_active: false }).eq("id", n.id)
  if (updErr) {
    await logPhoneNumberEvent(svc, {
      brokerageId: params.brokerageId, phoneNumber: n.phone_number,
      eventType: "failed", source: params.eventSource, twilioSid: n.twilio_number_sid,
      notes: `Number ${twilioReleased ? "RELEASED on Twilio" : "release attempted"} but the row deactivation failed: ${updErr.message} -- reconcile manually`,
    })
    return { ok: false, error: `Number ${twilioReleased ? "released on Twilio" : "release attempted"} but the row deactivation failed (${updErr.message}) -- reconcile manually` }
  }

  await logPhoneNumberEvent(svc, {
    brokerageId: params.brokerageId, phoneNumber: n.phone_number,
    eventType: "released", source: params.eventSource, twilioSid: n.twilio_number_sid,
    notes: [params.notes, note].filter(Boolean).join(" · ") || null,
  })
  return { ok: true, phoneNumber: n.phone_number, twilioReleased, note }
}
