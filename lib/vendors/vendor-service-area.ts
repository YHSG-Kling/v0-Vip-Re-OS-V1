// lib/vendors/vendor-service-area.ts
//
// ═══════════════════════════════════════════════════════════════════════════
// WHERE A VENDOR MAY WORK — COVERAGE BELONGS TO THE COMPANY, NOT TO A BENCH ROW
// ═══════════════════════════════════════════════════════════════════════════
//
// OWNER QUESTION, verbatim:
//
//   "in your expert experience when setting up a vendor marketplace how do you
//    recommended setting up multiple tenancies and thier marektplace since some
//    vendors may cover multiple territories and how can you setup vendors to pay
//    when they can clearly cross territories or even states and still offer a
//    vendor system to the tenants to make a bit more money without over charging
//    the vendors??"
//
// This module is the FIRST BUILDABLE PIECE of the answer and deliberately only
// that. It answers "where may this company work, and is it allowed to work
// there" — the fact every later pricing shape has to be computed FROM. It does
// not price anything; see PRICING_IMPLICATIONS at the bottom, which is written
// down for the owner rather than implemented (m549 already enforces
// single-platform-use billing via a DB trigger and is not weakened here).
//
// ── WHY COVERAGE HANGS OFF THE GLOBAL PROFILE ────────────────────────────────
//
// m549 established the split and it is the whole basis of this model:
//
//   vendor_marketplace_profiles  the GLOBAL vendor identity. UNIQUE on
//                                company_name, NO brokerage_id, carries
//                                subscription_tier / subscription_status /
//                                stripe_*. This IS the company.
//   vendors                      the PER-BROKERAGE bench row: that tenant's own
//                                notes, rating, preferred, display_priority,
//                                access_level, attribution. Linked up by
//                                vendors.platform_vendor_id (m549).
//
// COVERAGE IS A FACT ABOUT THE COMPANY. A title company's licensure in Arizona
// does not change because a second brokerage added them to its bench. Hanging
// coverage off `vendors` would mint one coverage answer per tenant for one real
// company — the exact many-truths shape m549 was written to end — and a vendor
// crossing territories would have to re-declare, and re-prove, the same license
// once per brokerage that hired them.
//
// ── THE GRAIN: state + zip_code. MEASURED, NOT PICKED ────────────────────────
//
// CLAUDE.md §6 forbids inventing a third geographic vocabulary, so the grain was
// counted off the live schema rather than chosen (columns, public schema,
// 2026-08-24):
//
//   state       30 tables   contacts, listings, brokerages, farm_territories,
//                           subscriber_service_areas, leads, market_data, …
//   city        23 tables
//   zip_code    15 tables   contacts, leads, territory_metrics,
//                           subscriber_service_areas, market_data, …
//   zip          8 tables   listings, brokerages, behavioral_signals, …
//   county       0 tables
//   metro / metro_area / msa
//               0 tables
//
// So the repo's finer grain is the ZIP, and its majority spelling is `zip_code`
// (15 tables against 8 for `zip`). County and metro are not a finer grain that
// exists here — they are a vocabulary that would have to be invented, mapped and
// then kept in sync with the zip data every other table already stores. Picking
// either would be the §6 defect, not a modelling preference.
//
// The decisive precedent is `subscriber_service_areas` — the TENANT side of this
// exact question, already live as (brokerage_id, team_id, agent_user_id,
// zip_code, city, state, is_primary, active). This module is its vendor-side
// counterpart and is spelled to match it, so "does the vendor cover where this
// tenant works" is one comparison between two tables that use one vocabulary.
//
// ── LICENSURE IS A GATE, NOT A FILTER ────────────────────────────────────────
//
// Title companies, lenders, appraisers and land surveyors are STATE-LICENSED. A
// vendor that is not licensed in the state where the job sits is not "ranked
// lower"; it is not bookable at all. That is why `vendorGeoVerdict` returns one
// refusal reason per distinct cause and never collapses "we could not tell" into
// "fine".
//
// Appraisers only became expressible on the bench at m554, and surveyors at
// m562; until each of those, this sentence named a trade the vocabulary could
// not spell. Both can be spelled now, and both are on
// STATE_LICENSED_VENDOR_CATEGORIES below.
//
// The license RECORD SHAPE is not a new one. `vendors.compliance_credentials`
// already carries a bag validated by the live `vendor_credential_bag_ok` /
// `vendor_credential_record_ok` functions with keys license / insurance /
// certification / bond. m551's per-state license reuses `vendor_credential_record_ok`
// verbatim, so there is ONE credential shape in this repo and not two.
//
// ── FAIL CLOSED, AND SAY WHICH DOOR WAS SHUT ─────────────────────────────────
//
// CLAUDE.md §4: a gate that cannot run must refuse. Unknown coverage is NOT
// "bookable everywhere" — it is `vendor_coverage_unknown`, a refusal whose text
// names what would fix it. Every verdict below is a distinct reason precisely so
// that "nobody declared coverage" can never be read back as "checked and fine".

import { isVendorCategory, type VendorCategory } from "@/lib/kernel/vendor-categories"
import type { SupabaseClient } from "@supabase/supabase-js"

// ─── Vocabulary ──────────────────────────────────────────────────────────────

/** The live `vendor_service_areas_status_check` list, verbatim (m551).
 *  `withdrawn` is the vendor pulling out of a market; `suspended` is the
 *  platform holding them out of it. Both stop the work; keeping them distinct is
 *  the difference between a business decision and an enforcement action. */
export const VENDOR_SERVICE_AREA_STATUSES = ["active", "suspended", "withdrawn"] as const
export type VendorServiceAreaStatus = (typeof VENDOR_SERVICE_AREA_STATUSES)[number]

/**
 * The trades whose practitioners are STATE-LICENSED, so coverage in a state is
 * only real if a license backs it.
 *
 * Every value is a `VendorCategory` — the one taxonomy in
 * lib/kernel/vendor-categories.ts that `vendors.category` and
 * `vendor_service_areas.trade_category` both CHECK against (§6: no second
 * spelling).
 *
 * WHY THESE SEVEN, and why the omissions are deliberate:
 *
 *   lender / refinance_lender  a mortgage originator holds a state license per
 *                              state they lend in (NMLS state authority). This
 *                              is the single most common cross-state vendor and
 *                              the owner named it.
 *   title                      title/escrow producers are licensed state by
 *                              state; the owner named it.
 *   attorney                   admission is per state bar. An out-of-state
 *                              attorney on a closing is unauthorised practice.
 *   insurance                  producers hold per-state appointments.
 *   appraiser                  ADDED m554, on the owner ruling "an appraiser can
 *                              be another vendor type and is state licensed".
 *   surveyor                   ADDED m562, on the owner ruling "surveyor is a
 *                              vendor category". Professional land surveying is
 *                              a licensed practice in EVERY US state — each runs
 *                              a board of licensure for engineers and land
 *                              surveyors, the credential comes through the NCEES
 *                              FS/PS sequence, and it is the surveyor's seal
 *                              that makes a plat recordable. So an unlicensed
 *                              survey is not a lesser service; it is one the
 *                              county will not accept.
 *
 *   inspector is NOT here ON PURPOSE. Home-inspector licensure is not universal
 *   across states, so a hard refusal would refuse legitimate inspectors in every
 *   state that does not license them — a gate that is wrong in one direction is
 *   not safer than no gate, it is a gate that gets switched off.
 *
 *   APPRAISER AND SURVEYOR ARE THE OPPOSITE CASE, and the difference is not a
 *   judgement call in either instance. Title XI of FIRREA requires an appraisal
 *   for a federally related transaction to be performed by a state-certified or
 *   state-licensed appraiser, and every state runs a board to issue that
 *   credential. Land surveying is licensed in every state on the same
 *   all-or-nothing footing. There is no state in which an unlicensed appraiser
 *   or an unlicensed land surveyor is legitimate, so the gate cannot be wrong in
 *   the direction that made `inspector` unsafe to include.
 *
 *   THE TEST IS UNIVERSALITY, NOT IMPORTANCE. `inspector` is excluded despite
 *   being a more common booking than either, because a dozen states license no
 *   home inspectors at all. Anything added here must clear that bar.
 *
 * SUPERSEDED NOTE (m551 → m554). This block previously recorded that appraiser
 * was MISSING FROM THE VOCABULARY ITSELF — `vendors.category` admitted 38 values
 * and appraiser was not among them, because appraisers were reached only through
 * lib/kernel/appraiser-packet.ts and not through the vendor bench. m554 widened
 * both live CHECKs (`vendors_category_check` and
 * `vendor_service_areas_trade_category_check`) to 39 and added the value to
 * `public.vendor_trade_requires_state_license`, which this Set mirrors exactly.
 *
 * WHAT THAT WIDENING COST, AND WHERE IT IS PAID. Benching appraisers opened NEW
 * routes to a licensed appraiser — vendor messaging, vendor communications,
 * vendor jobs, the vendor portal — and CLAUDE.md §5 forbids model-authored
 * content on any of them. That rule is NOT restated here: it lives once, at
 * lib/vendors/appraiser-independence.ts, together with the inventory of every
 * route that was walked and what each one was found to carry.
 *
 * m562 ADDED `surveyor` AND DELIBERATELY DID NOT WIDEN THAT §5 RULE. Benching
 * surveyors opens the same routes, but §5 names appraisers for a reason —
 * appraiser independence (USPAP, Dodd-Frank §1472) exists to stop anyone
 * influencing an OPINION OF VALUE. A land surveyor measures a boundary; there is
 * no opinion to influence. isAppraiserTrade is exact equality and must stay that
 * way: a gate that quietly grew to cover a trade its rule never named is the
 * over-wide gate this block already warns gets switched off.
 *
 * MIRRORS public.vendor_trade_requires_state_license EXACTLY. Both simulators
 * assert the two lists are identical, and they locate the SQL definition by
 * taking the highest-numbered migration that states it, so this Set and the
 * database move together or a guard goes red.
 */
export const STATE_LICENSED_VENDOR_CATEGORIES: ReadonlySet<VendorCategory> = new Set<VendorCategory>([
  "lender",
  "refinance_lender",
  "title",
  "attorney",
  "insurance",
  "appraiser",
  "surveyor",
])

/** PURE — does a job in this trade require a state license to be bookable? */
export function isStateLicensedTrade(category: string | null | undefined): boolean {
  return isVendorCategory(category) && STATE_LICENSED_VENDOR_CATEGORIES.has(category)
}

// ─── Normalisation ───────────────────────────────────────────────────────────

/** PURE — a two-letter uppercase state, or null when the input cannot be one.
 *  Returns null rather than guessing: an unparseable state must reach the
 *  verdict as "unknown" and be refused, never silently matched. */
export function normalizeState(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const t = value.trim().toUpperCase()
  return /^[A-Z]{2}$/.test(t) ? t : null
}

/** PURE — a 5-digit ZIP, or null. ZIP+4 is truncated to its 5-digit prefix,
 *  which is the grain every other table in this repo stores.
 *  NOT a duplicate of lib/application/transactions.ts:88's normalizeZip (§1/§6,
 *  2026-09-08): different contract on purpose — this one returns `null` (not
 *  `undefined`) on no match, rejects malformed input instead of passing it
 *  through, and truncates a ZIP+4 to 5 digits instead of formatting it with a
 *  dash. Exported and consumed by app/actions/vendor-service-areas.ts and
 *  scripts/vendor-service-area-simulator.ts; do not fold it into the other. */
export function normalizeZip(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const m = value.trim().match(/^(\d{5})(?:-\d{4})?$/)
  return m ? m[1] : null
}

// ─── The facts a verdict is computed from ────────────────────────────────────

/** One declared coverage row on the GLOBAL vendor identity (m551
 *  vendor_service_areas). `zipCode === null` means STATEWIDE. */
export interface VendorCoverageRow {
  state: string
  /** null = the whole state; otherwise this ZIP only. */
  zipCode: string | null
  tradeCategory: string
  status: VendorServiceAreaStatus | string
  /** The per-state license, same record shape as
   *  vendors.compliance_credentials -> 'license'. null = none on file. */
  license: { expiry?: string | null; verified_at?: string | null; policy_number?: string | null } | null
  /**
   * The declaring operator's own note on this coverage row — "north of the river
   * only", "license renewal filed 3 Aug". Free text, no vocabulary.
   *
   * WIRED BECAUSE IT WAS WRITTEN AND READ BY NOBODY (§1.2). m551 created the
   * column and `declareVendorServiceArea` writes it, but the coverage read
   * selected six columns and this was not one of them, so every note an operator
   * typed was stored and never shown back to anyone — which is worse than no
   * field at all, because the operator believes the caveat has been recorded
   * where the next person will see it.
   *
   * It carries NO weight in `vendorGeoVerdict`, deliberately: bookability is
   * decided by state, ZIP, status and license, and letting prose into that
   * decision would make a compliance gate depend on something unparseable.
   */
  notes: string | null
}

/** One place the TENANT works — a `subscriber_service_areas` row, or the
 *  brokerage's own registered address when the tenant has declared none. */
export interface TenantServiceArea {
  state: string
  zipCode: string | null
}

export interface VendorGeoFacts {
  /**
   * FALSE when the coverage read was REFUSED or could not run. Distinct from
   * "no rows": a refused read must never be scored as "this vendor declared
   * nothing", because the two have opposite fixes.
   */
  resolved: boolean
  /** The trade the job is for — `vendors.category` vocabulary. */
  tradeCategory: string | null
  /** Where the job sits. */
  jobState: string | null
  jobZip: string | null
  /**
   * TRUE when this bench row has NO platform identity
   * (vendors.platform_vendor_id IS NULL) — a row the tenant added by hand for
   * their own market, not a marketplace company crossing territories. The
   * cross-territory question does not arise for it; the LICENSE question still
   * does, and is answered from the bench row's own credential bag.
   */
  localBenchRow: boolean
  /** Declared coverage on the global identity. Empty = declared nothing. */
  coverage: VendorCoverageRow[]
  /** Where the tenant works. Empty = the tenant declared nothing. */
  tenantAreas: TenantServiceArea[]
  /** For a LOCAL bench row only: vendors.compliance_credentials -> 'license'.
   *  It carries no state, so it can prove a license exists, never which state
   *  it is for — the verdict says exactly that rather than pretending. */
  benchLicense?: { expiry?: string | null; verified_at?: string | null } | null
}

export type VendorGeoRefusal =
  | "read_refused"
  | "job_state_unknown"
  | "vendor_coverage_unknown"
  | "tenant_service_area_unknown"
  | "no_overlap"
  | "coverage_not_active"
  | "licence_missing"
  | "licence_expired"

export type VendorGeoVerdict =
  | {
      ok: true
      reason: "covered" | "local_bench_row"
      /** How well the license question was answered where it was asked. */
      licence: "not_required" | "verified_in_state" | "on_file_state_unknown"
      /** The coverage row that admitted the job, when there was one. */
      matched?: VendorCoverageRow
    }
  | { ok: false; reason: VendorGeoRefusal; message: string }

/** The one sentence this module refuses to let drift: what UNKNOWN means. Spoken
 *  verbatim by every UNKNOWN refusal below, so the rule and the message cannot
 *  disagree. */
export const VENDOR_COVERAGE_FAIL_CLOSED_RULE =
  "Unknown coverage is NOT bookable everywhere — it is not bookable at all, and the refusal names the missing declaration."

const REFUSAL_TEXT: Record<VendorGeoRefusal, string> = {
  read_refused:
    "Could not read this vendor's service areas just now — refusing rather than assuming coverage. Please retry.",
  // The three UNKNOWN refusals carry the one fail-closed sentence verbatim, so
  // what a human reads on the refusal is the rule the module declares below
  // (lane 80E: VENDOR_COVERAGE_FAIL_CLOSED_RULE was exported for the proof and
  // spoken by no refusal).
  job_state_unknown:
    `This job has no state on it, so no coverage or license check can be made. Add the property state. ${VENDOR_COVERAGE_FAIL_CLOSED_RULE}`,
  vendor_coverage_unknown:
    `This vendor has not declared where it works, so it cannot be booked. Ask the vendor to add a service area. ${VENDOR_COVERAGE_FAIL_CLOSED_RULE}`,
  tenant_service_area_unknown:
    `Your brokerage has not declared where it works, so no vendor can be matched to it. Add a service area in settings. ${VENDOR_COVERAGE_FAIL_CLOSED_RULE}`,
  no_overlap:
    "This vendor does not cover where this job is.",
  coverage_not_active:
    "This vendor's coverage for this area is suspended or withdrawn.",
  licence_missing:
    "This trade is state-licensed and this vendor has no license on file for this state, so it cannot be booked here.",
  licence_expired:
    "This vendor's license for this state has expired, so it cannot be booked here.",
}

function refuse(reason: VendorGeoRefusal): VendorGeoVerdict {
  return { ok: false, reason, message: REFUSAL_TEXT[reason] }
}

// ─── Matching ────────────────────────────────────────────────────────────────

/**
 * PURE — does a declared coverage row admit a point (state, zip)?
 *
 * A statewide row (zipCode null) admits every ZIP in its state. A ZIP row admits
 * only that ZIP. A row with an unparseable state admits nothing: garbage must
 * never widen coverage.
 */
export function coverageAdmits(
  row: Pick<VendorCoverageRow, "state" | "zipCode">,
  point: { state: string | null; zip: string | null },
): boolean {
  const rowState = normalizeState(row.state)
  const jobState = normalizeState(point.state)
  if (!rowState || !jobState || rowState !== jobState) return false
  if (row.zipCode === null || row.zipCode === undefined) return true
  const rowZip = normalizeZip(row.zipCode)
  const jobZip = normalizeZip(point.zip)
  if (!rowZip) return false
  // A ZIP-scoped row cannot admit a job whose ZIP is unknown — that would be
  // "probably in range", which is the fail-open this model exists to prevent.
  return !!jobZip && rowZip === jobZip
}

/**
 * PURE — the coverage rows that intersect ANY of the tenant's own service areas.
 *
 * This is the bench-surfacing rule: a tenant may only see a vendor where the
 * vendor's coverage meets the tenant's own market. Statewide coverage meets a
 * tenant ZIP in that state; a ZIP-scoped tenant area is met by that ZIP or by
 * the state it sits in.
 */
export function intersectTenantAreas(
  coverage: readonly VendorCoverageRow[],
  tenantAreas: readonly TenantServiceArea[],
): VendorCoverageRow[] {
  return coverage.filter((row) =>
    tenantAreas.some((area) =>
      coverageAdmits(row, { state: area.state, zip: area.zipCode }) ||
      // A tenant area with no ZIP is a whole-state presence: a vendor holding
      // ANY coverage inside that state intersects it.
      (area.zipCode === null && normalizeState(area.state) === normalizeState(row.state)),
    ),
  )
}

/** PURE — is a license record present and unexpired at `now`?
 *  A record with no expiry is treated as present-and-current: the live
 *  credential shape makes `expiry` optional, and inventing an expiry the vendor
 *  never gave would refuse a valid license. */
export function licenceIsCurrent(
  license: { expiry?: string | null } | null | undefined,
  now: number,
): "missing" | "expired" | "current" {
  if (!license || typeof license !== "object") return "missing"
  const expiry = license.expiry
  if (!expiry) return "current"
  const t = Date.parse(expiry)
  if (Number.isNaN(t)) return "expired" // unreadable expiry fails CLOSED
  return t > now ? "current" : "expired"
}

// ─── The verdict ─────────────────────────────────────────────────────────────

/**
 * PURE — may this vendor be surfaced and booked for a job in this place?
 *
 * Order matters and is deliberate: the things that make the question
 * UNANSWERABLE are checked before the things that answer it "no", so an operator
 * is told "nobody declared this" rather than "this vendor does not cover you".
 */
export function vendorGeoVerdict(facts: VendorGeoFacts, now: number = Date.now()): VendorGeoVerdict {
  if (!facts.resolved) return refuse("read_refused")

  const jobState = normalizeState(facts.jobState)
  if (!jobState) return refuse("job_state_unknown")

  const licenceRequired = isStateLicensedTrade(facts.tradeCategory)

  // ── A LOCAL bench row: the tenant added this company themselves, for their
  // own market. No cross-territory claim is being made, so there is no coverage
  // to intersect. The LICENSE question still applies — answered from the bench
  // row's own credential bag, which carries no state, so the best it can ever
  // say is "on file, state unknown". Saying so is the point.
  if (facts.localBenchRow) {
    if (!licenceRequired) return { ok: true, reason: "local_bench_row", licence: "not_required" }
    const state = licenceIsCurrent(facts.benchLicense, now)
    if (state === "missing") return refuse("licence_missing")
    if (state === "expired") return refuse("licence_expired")
    return { ok: true, reason: "local_bench_row", licence: "on_file_state_unknown" }
  }

  if (facts.coverage.length === 0) return refuse("vendor_coverage_unknown")
  if (facts.tenantAreas.length === 0) return refuse("tenant_service_area_unknown")

  // The bench-surfacing rule first: the vendor has to meet the tenant's market
  // at all before the job's own location is asked about.
  const surfaced = intersectTenantAreas(facts.coverage, facts.tenantAreas)
  if (surfaced.length === 0) return refuse("no_overlap")

  // Then the job itself, restricted to the trade being booked. A title company
  // licensed in AZ is not thereby a lender in AZ.
  const admitting = surfaced.filter(
    (row) =>
      (!facts.tradeCategory || row.tradeCategory === facts.tradeCategory) &&
      coverageAdmits(row, { state: jobState, zip: facts.jobZip }),
  )
  if (admitting.length === 0) return refuse("no_overlap")

  const active = admitting.filter((row) => row.status === "active")
  if (active.length === 0) return refuse("coverage_not_active")

  if (!licenceRequired) {
    return { ok: true, reason: "covered", licence: "not_required", matched: active[0] }
  }

  // Licensed trade: at least one ACTIVE admitting row must carry a current
  // license. A vendor with three covered ZIPs and one valid license is licensed;
  // a vendor with three covered ZIPs and three expired licenses is not.
  const licensed = active.find((row) => licenceIsCurrent(row.license, now) === "current")
  if (licensed) return { ok: true, reason: "covered", licence: "verified_in_state", matched: licensed }

  const anyOnFile = active.some((row) => !!row.license)
  return refuse(anyOnFile ? "licence_expired" : "licence_missing")
}

// ─── The vendor's OWN coverage, as its own screens state it ──────────────────

/** One declared row as the vendor's own screens list it: the vendor_service_areas columns the portal panel shows
 *  (app/portal/vendor/vendor-coverage-panel.tsx VendorCoverageRowView is the same shape). */
export interface OwnVendorServiceAreaRow {
  id: string
  state: string
  zip_code: string | null
  trade_category: string
  status: string
  license: { policy_number?: string; expiry?: string } | null
  notes: string | null
}

/**
 * What the vendor's OWN bench row says about where it may be booked. `ok: false` means the vendors row itself was refused
 * (or is not visible to its own seat). A refused COVERAGE read is `coverage.ok === false`, never "declared nothing": the
 * two have opposite fixes, and the second would invite the vendor to re-declare coverage it already holds.
 */
export type OwnVendorBenchRead =
  | { ok: false; error: string }
  | {
      ok: true
      vendorName: string | null
      tradeCategory: string | null
      /** NULL = a LOCAL bench row (VendorGeoFacts.localBenchRow): the tenant added this company by hand. */
      platformVendorId: string | null
      /** vendors.compliance_credentials -> 'license': what the gate reads for a local bench row of a licensed trade. */
      benchLicense: { expiry?: string | null; verified_at?: string | null } | null
      coverage: { ok: true; rows: OwnVendorServiceAreaRow[] } | { ok: false; error: string }
    }

type OwnCoverageClient = SupabaseClient<any, any, any>

/**
 * IO: THE ONE read of a vendor's own coverage (wave 159 round QZ, lane UE), behind the two screens that state it — the
 * service-area panel on the vendor's portal (app/portal/vendor/page.tsx) and the profile strip on the vendor dashboard
 * (app/vendor/dashboard/page.tsx). Each passes the SESSION's own client, so RLS decides what the seat may see, and the
 * vendor id is the seat's own grant (user_role_assignments.vendor_id, resolved by the caller). Every `{ error }` is read
 * (CLAUDE.md §3). Before it the portal read the vendors row with its error only logged, so a refused read drew the
 * "added directly by a brokerage, no platform profile" panel: a claim nobody had checked.
 */
export async function readOwnVendorBench(client: OwnCoverageClient, vendorId: string): Promise<OwnVendorBenchRead> {
  const { data: vendor, error: vendorErr } = await client
    .from("vendors")
    .select("name, category, platform_vendor_id, compliance_credentials")
    .eq("id", vendorId)
    .maybeSingle()
  if (vendorErr) return { ok: false, error: `vendor row read refused: ${vendorErr.message ?? vendorErr}` }
  if (!vendor) return { ok: false, error: "the vendor row is not visible to this seat" }
  const v = vendor as { name?: string | null; category?: string | null; platform_vendor_id?: string | null; compliance_credentials?: unknown }
  const creds = v.compliance_credentials && typeof v.compliance_credentials === "object" ? (v.compliance_credentials as Record<string, unknown>) : null
  const licence = creds && creds.license && typeof creds.license === "object" ? (creds.license as { expiry?: string | null; verified_at?: string | null }) : null
  const base = {
    ok: true as const,
    vendorName: v.name ?? null,
    tradeCategory: v.category ?? null,
    platformVendorId: v.platform_vendor_id ?? null,
    benchLicense: licence,
  }
  if (!base.platformVendorId) return { ...base, coverage: { ok: true, rows: [] } }
  const { data: rows, error: covErr } = await client
    .from("vendor_service_areas")
    .select("id, state, zip_code, trade_category, status, license, notes")
    .eq("platform_vendor_id", base.platformVendorId)
    .order("state", { ascending: true })
  if (covErr) return { ...base, coverage: { ok: false, error: `service-area read refused: ${covErr.message ?? covErr}` } }
  return { ...base, coverage: { ok: true, rows: (rows ?? []) as OwnVendorServiceAreaRow[] } }
}

/** What a vendor's own coverage means for its bookings — see ownCoverageStanding. */
export type OwnCoverageStanding =
  | { kind: "unknown" }
  | { kind: "local_bench_row"; licence: "not_required" | "current" | "missing" | "expired" }
  | { kind: "none_declared" }
  | { kind: "none_active"; inactive: number }
  | { kind: "declared"; areas: string[]; inactive: number; licenceRequired: boolean; unlicensed: number }

/**
 * PURE: what the vendor's own coverage means for its bookings, by the SAME rule the booking gate applies (vendorGeoVerdict
 * above; public.vendor_bookable_in_state of m551, which the vendor_bookings trigger runs):
 *   · a LOCAL bench row is not asked for coverage at all — a licensed trade is asked for the bench license instead;
 *   · a platform company with no row is refused everywhere (vendor_coverage_unknown), and with no ACTIVE row too
 *     (coverage_not_active);
 *   · an active row of a licensed trade admits a booking only with a current license on it.
 * A refused read is "unknown", never "none declared" (CLAUDE.md §4: nobody checked is not checked-and-empty).
 */
export function ownCoverageStanding(read: OwnVendorBenchRead, now: number = Date.now()): OwnCoverageStanding {
  if (!read.ok || !read.coverage.ok) return { kind: "unknown" }
  const licenceRequired = isStateLicensedTrade(read.tradeCategory)
  if (!read.platformVendorId) {
    return { kind: "local_bench_row", licence: licenceRequired ? licenceIsCurrent(read.benchLicense, now) : "not_required" }
  }
  // Only this bench row's own trade admits its bookings — the gate's `row.tradeCategory === facts.tradeCategory` above
  // (a platform company may hold coverage for another trade it is benched for elsewhere).
  const rows = read.coverage.rows.filter((r) => !read.tradeCategory || r.trade_category === read.tradeCategory)
  if (rows.length === 0) return { kind: "none_declared" }
  const active = rows.filter((r) => r.status === "active")
  const inactive = rows.length - active.length
  if (active.length === 0) return { kind: "none_active", inactive }
  const areas = [...new Set(active.map((r) => `${normalizeState(r.state) ?? String(r.state ?? "").trim()} ${normalizeZip(r.zip_code) ?? "statewide"}`))]
  const unlicensed = licenceRequired ? active.filter((r) => licenceIsCurrent(r.license, now) !== "current").length : 0
  return { kind: "declared", areas, inactive, licenceRequired, unlicensed }
}

// ─── Written down, deliberately NOT implemented ──────────────────────────────

/**
 * PRICING IMPLICATIONS OF THIS MODEL — FOR THE OWNER, NOT BUILT.
 *
 * The lane was told not to build per-state pricing tiers and not to change what
 * anybody is charged, so nothing below is implemented anywhere in this repo.
 * m549's single-platform-use trigger is untouched. This constant exists so the
 * shape the coverage model IMPLIES is recorded in code next to the model, rather
 * than lost in a report.
 *
 * The owner's constraint was "make a bit more money without over charging the
 * vendors". The coverage rows make that arithmetic possible for the first time,
 * because `vendor_service_areas` is now a COUNTABLE unit of reach:
 *
 *  1. THE BILLABLE UNIT SHOULD BE REACH, NOT TENANCY. Today a vendor's cost
 *     scales with how many brokerages happen to add them — which is exactly the
 *     double-charge m549 had to forbid with a trigger. Counting declared
 *     coverage instead (states, or ZIPs) means a vendor working one metro pays
 *     once no matter how many tenants bench them, and a vendor working six
 *     states pays for six states. That is the same fix m549 made, generalised
 *     from "twice" to "N times".
 *
 *  2. THE TENANT'S CUT SHOULD RIDE ON THE INTRODUCTION, NOT ON THE TERRITORY.
 *     A brokerage should earn from vendors it actually puts in front of clients
 *     — bookings, placement — not from owning a bench row. Charging per tenancy
 *     re-creates the over-charge; `vendor_bookings` already counts the events
 *     that reflect real value delivered.
 *
 *  3. STATEWIDE MUST COST MORE THAN A ZIP, OR THE GRAIN IS DECORATIVE. If both
 *     price the same every vendor declares statewide, coverage stops meaning
 *     anything, and the license gate loses the per-state precision it depends
 *     on.
 *
 *  4. LICENSE VERIFICATION IS A COST AND ARGUABLY A LINE ITEM. Checking a title
 *     or lender license per state is real work; if it is free, it will not be
 *     done, and an unverified license gate is theatre.
 *
 * NONE OF THIS IS PRICED HERE. It needs the owner's sign-off on price shape.
 */
/** @ownerRuled "NONE OF THIS IS PRICED HERE. It needs the owner's sign-off on price shape" (above) — the four implications are a ledger for that decision, held by scripts/vendor-service-area-simulator.ts so they cannot silently vanish before the owner rules; no runtime reader until a price shape exists. */
export const VENDOR_COVERAGE_PRICING_IMPLICATIONS = [
  "bill_by_declared_reach_not_by_tenant_count",
  "tenant_revenue_rides_on_bookings_not_on_bench_rows",
  "statewide_must_price_above_single_zip",
  "per_state_licence_verification_is_a_real_cost",
] as const

// VENDOR_COVERAGE_FAIL_CLOSED_RULE moved ABOVE the refusal table it is now spoken
// through (lane 80E) — a `const` referenced by REFUSAL_TEXT at module evaluation
// must be declared before it or the import throws in the temporal dead zone.
