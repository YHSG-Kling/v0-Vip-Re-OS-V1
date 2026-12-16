import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * THE ONE PLACE THAT RESOLVES "WHO IS ADVERTISING" FROM A SESSION USER.
 *
 * Five call sites each repeated their own version of this select — with
 * different column lists, different aliases, and (in every case) a dropped
 * `error`:
 *
 *   app/actions/blog.ts:221                     brokerages by params.brokerageId
 *   app/actions/generate-marketing-image.ts:115 brokerages + agents by ctx.userId
 *   app/api/cron/poll-did-videos/route.ts:238   brokerages by the video's brokerage
 *   lib/kernel/listings.ts:987                  brokerage via a nested listing embed
 *   lib/marketing/social-media-pairing.ts:196   brokerages by params.brokerageId
 *
 * They all feed the same downstream consumer — the brand attribution the
 * renderers stamp on public marketing (`BrandHints` in lib/ai/image-generation.ts)
 * — plus, now, the disclosure check in
 * lib/application/compliance-monitoring.ts:scanContentComplianceService.
 *
 * This is the survivor they collapse into. It is deliberately NOT narrowed to
 * compliance: it returns the full brand/identity row (logo, colour, address,
 * phone) so an image or video call site can adopt it without a second read.
 *
 * FORMATTING LIVES ELSEWHERE. lib/ai/image-generation.ts:compositeAttributionBand
 * is the canonical formatter for the rendered line
 * ("Brokerage · Lic #X (ST) · Agent #Y", agent license appended only when it
 * differs from the brokerage's). This module resolves FACTS only and never
 * renders a second, disagreeing attribution string.
 *
 * TWO ID CLASSES. `agents.id` is NOT `users.id`. The acting agent is found by
 * `agents.user_id = <session user id>`; the returned `agentId` is the agents row
 * id and must never be compared against a users.id.
 *
 * EVERY READ DESTRUCTURES `error`. supabase-js RESOLVES a failed query, so a
 * permission denial arrives as `data: null` and is indistinguishable from
 * "nothing recorded" unless the error is checked. Those two cases mean opposite
 * things to a compliance caller — "we could not look" vs "they have not set it"
 * — so failed reads are reported separately in `unreadable`, never folded into
 * the nulls.
 */

export type BrokerageComplianceIdentity = {
  /** The tenant this identity belongs to. Null when it could not be resolved. */
  brokerageId: string | null

  /** brokerages.name — NOT NULL in the schema, but may still be blank/whitespace. */
  brokerageName: string | null
  /** brokerages.dba — the trade name. A brokerage advertising under its DBA is identified. */
  brokerageDba: string | null
  brokerageLicense: string | null
  brokerageLicenseState: string | null

  /** Brand fields the marketing/video call sites need, so they need no second read. */
  brokerageLogoUrl: string | null
  brokeragePrimaryColor: string | null
  /**
   * SUPERSEDED BY m456. This comment used to read: "`brokerages` carries
   * city/state, NOT a street `address` column — verified against the live
   * schema." That was true when written and is FALSE now — m456 added
   * `address`, `address_line2` and `zip` after the owner ruled the brokerage
   * needs a complete address including the street.
   *
   * Left as a correction rather than deleted, because the original note is why
   * `lib/kernel/listings.ts` selecting `brokerages.address` looked like a bug in
   * the caller when it was really a missing column: the schema moved and the
   * comment did not. A stale "verified" is worse than no comment — it is an
   * assertion of fact with a date nobody can see.
   *
   * This resolver deliberately still selects only city/state: it answers the
   * Fair Housing disclosure question ("does this copy name the brokerage and a
   * license"), which no street line participates in. The address has its own
   * consumer in the listing-form prefill.
   */
  brokerageCity: string | null
  brokerageState: string | null
  brokeragePhone: string | null

  /** agents.id for the session user (NOT users.id). Null when the user has no agents row. */
  agentId: string | null
  agentLicense: string | null
  agentLicenseState: string | null
  /** agents.team_id — team-branded call sites resolve the team from this. */
  agentTeamId: string | null

  /**
   * Non-empty when a read FAILED rather than returned nothing. Every null above
   * is then "not established", not "not set" — a caller that grades on absence
   * must check this first or it will report an unreadable record as an empty one.
   */
  unreadable: string[]
}

const EMPTY_IDENTITY: BrokerageComplianceIdentity = {
  brokerageId: null,
  brokerageName: null,
  brokerageDba: null,
  brokerageLicense: null,
  brokerageLicenseState: null,
  brokerageLogoUrl: null,
  brokeragePrimaryColor: null,
  brokerageCity: null,
  brokerageState: null,
  brokeragePhone: null,
  agentId: null,
  agentLicense: null,
  agentLicenseState: null,
  agentTeamId: null,
  unreadable: [],
}

/** Blank and whitespace-only are "not set", not a value. brokerages.name is NOT NULL. */
const trimOrNull = (v: unknown): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

/**
 * Resolve the brokerage's advertising identity and the acting agent's license.
 *
 * @param client  Injected Supabase client. Pass the request-scoped user client
 *                from a server action (RLS applies), or a service client from a
 *                cron/webhook that has no session.
 * @param userId  The SESSION user's id (users.id / auth uid). Never a
 *                caller-supplied id — resolve it from the session and pass it
 *                here. Null is accepted (a cron has no user) and yields a
 *                brokerage-only identity when `options.brokerageId` is given.
 * @param options.brokerageId  Explicit tenant override for call sites that
 *                already know the brokerage (blog posts, scheduled videos,
 *                social pairing). When omitted the brokerage is derived from the
 *                user's agents row, falling back to users.brokerage_id.
 */
export async function resolveBrokerageComplianceIdentity(
  client: SupabaseClient,
  userId: string | null,
  options?: { brokerageId?: string | null },
): Promise<BrokerageComplianceIdentity> {
  const identity: BrokerageComplianceIdentity = { ...EMPTY_IDENTITY, unreadable: [] }

  let brokerageId: string | null = trimOrNull(options?.brokerageId) ?? null

  if (userId) {
    // agents.user_id → the agents row. This is the ONLY correct join: agents.id
    // is a different id class from users.id and matching on it silently returns
    // nothing (or, worse, someone else's row).
    const { data: agentRow, error: agentError } = await client
      .from("agents")
      .select("id, brokerage_id, license_number, license_state, team_id")
      .eq("user_id", userId)
      .maybeSingle()

    if (agentError) {
      identity.unreadable.push(`agent profile (${agentError.message})`)
    } else if (agentRow) {
      identity.agentId = (agentRow as { id: string | null }).id ?? null
      identity.agentLicense = trimOrNull((agentRow as { license_number?: unknown }).license_number)
      identity.agentLicenseState = trimOrNull((agentRow as { license_state?: unknown }).license_state)
      identity.agentTeamId = (agentRow as { team_id?: string | null }).team_id ?? null
      brokerageId = brokerageId ?? ((agentRow as { brokerage_id?: string | null }).brokerage_id ?? null)
    }

    // Not every user is an agent — a broker/owner or compliance officer has a
    // users row and a tenant but no agents row. users.brokerage_id is the tenant
    // anchor in that case.
    if (!brokerageId) {
      const { data: userRow, error: userError } = await client
        .from("users")
        .select("brokerage_id")
        .eq("id", userId)
        .maybeSingle()

      if (userError) {
        identity.unreadable.push(`user record (${userError.message})`)
      } else {
        brokerageId = (userRow as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
      }
    }
  }

  identity.brokerageId = brokerageId

  if (brokerageId) {
    const { data: brokerage, error: brokerageError } = await client
      .from("brokerages")
      .select("name, dba, license_number, license_state, logo_url, primary_color, city, state, phone")
      .eq("id", brokerageId)
      .maybeSingle()

    if (brokerageError) {
      identity.unreadable.push(`brokerage record (${brokerageError.message})`)
    } else if (brokerage) {
      const b = brokerage as Record<string, unknown>
      identity.brokerageName = trimOrNull(b.name)
      identity.brokerageDba = trimOrNull(b.dba)
      identity.brokerageLicense = trimOrNull(b.license_number)
      identity.brokerageLicenseState = trimOrNull(b.license_state)
      identity.brokerageLogoUrl = trimOrNull(b.logo_url)
      identity.brokeragePrimaryColor = trimOrNull(b.primary_color)
      identity.brokerageCity = trimOrNull(b.city)
      identity.brokerageState = trimOrNull(b.state)
      identity.brokeragePhone = trimOrNull(b.phone)
    }
  }

  return identity
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE LEGALLY RESPONSIBLE BROKERAGE ON A REPRESENTATION AGREEMENT (wave 159 resume, lane 159A1 — owner ruling OC-13, ADDENDUM §E/§K;
// owner canaries 23 and 24: "Buyer agreement uses correct office brokerage", "Seller agreement uses correct office brokerage").
// A buyer or seller representation agreement names the LOCATION brokerage that supervises the agent — the agent's office — not the
// parent tenant. resolveBrokerageComplianceIdentity above answers "who is advertising" for the TENANT; this answers "which licensed
// office is responsible for THIS agent's agreement", and it is the one place every agreement writer and renderer asks it:
//   · the buyer agreement draft (app/actions/buyer-broker-agreements.ts createBBADraftAction) — recorded on the row;
//   · the buyer agreement as the buyer reads and signs it (app/portal/[contactId]/buyer-home.tsx → BuyerBrokerAgreementSignCard)
//     and the signing message (dispatchBBAToSigningProviderAction);
//   · the listing agreement form prefill (lib/kernel/listings.ts prefillListingFormFromRecord → the brokerage_* form fields) and
//     the two listing-agreement writers (app/actions/listings-kernel.ts, app/actions/seller-listing/execution-engine.ts).
// THE OFFICE comes from lib/kernel/resolve-user-office.ts resolveRecordOffice (the agent's own office pin, else the agent row's —
// pickUserOffice's precedence), read inside the agent's tenant. THE IDENTITY is the office row's (locations.legal_name / dba /
// license / address); a field the office leaves blank is taken from the tenant and NAMED in `fieldsFromTenant`, never silently.
// A TENANT WITH FEWER THAN TWO ACTIVE OFFICES keeps working exactly as before: the tenant is the responsible brokerage (its one
// office, when there is one, is recorded). A TENANT WITH TWO OR MORE ACTIVE OFFICES and an agent with no office is REFUSED in words
// — an agreement never guesses which office supervises. Every read's error is read; a refused read refuses (fail closed).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

type OfficeReader = { from: (table: string) => any }

export interface ResponsibleOfficeBrokerage {
  brokerageId: string
  /** locations.id of the responsible office; null only for a tenant with no office at all. */
  locationId: string | null
  /** The office's own name (locations.name) — what the brokerage calls the office. */
  officeName: string | null
  /** The name the agreement prints as the responsible brokerage. */
  legalName: string
  dba: string | null
  licenseNumber: string | null
  licenseState: string | null
  addressLine: string | null
  phone: string | null
  basis: "agent_office" | "single_office_tenant" | "tenant_without_offices"
  /** Fields the office left blank that were read from the parent tenant instead — named, never silent. */
  fieldsFromTenant: string[]
}

const joinAddress = (parts: Array<unknown>): string | null => {
  const kept = parts.map((p) => trimOrNull(p)).filter((p): p is string => !!p)
  return kept.length > 0 ? kept.join(", ") : null
}

/** Which licensed office is legally responsible for THIS agent's representation agreement. `agentId` is agents.id (never users.id). */
export async function resolveResponsibleOfficeBrokerage(
  svc: OfficeReader,
  brokerageId: string,
  who: { agentId?: string | null; locationId?: string | null },
): Promise<{ ok: true; office: ResponsibleOfficeBrokerage } | { ok: false; error: string; unreadable?: true }> {
  if (!brokerageId) return { ok: false, error: "The agreement's brokerage could not be confirmed." }
  const blind = (what: string) => ({ ok: false as const, error: `${what} could not be read — the agreement is held until the responsible office is known.`, unreadable: true as const })
  const { data: tenant, error: tErr } = await svc.from("brokerages")
    .select("name, dba, license_number, license_state, address, address_line2, city, state, zip, phone").eq("id", brokerageId).maybeSingle()
  if (tErr) return blind("The brokerage record")
  if (!tenant) return { ok: false, error: "The agreement's brokerage was not found." }
  const t = tenant as Record<string, unknown>
  const { data: offices, error: oErr } = await svc.from("locations").select("id, status").eq("brokerage_id", brokerageId)
  if (oErr) return blind("The brokerage's offices")
  const active = ((offices ?? []) as Array<{ id: string; status: string | null }>).filter((o) => (o.status ?? "active") === "active")
  let locationId: string | null = who.locationId ?? null
  if (!locationId && who.agentId) {
    const { resolveRecordOffice } = await import("@/lib/kernel/resolve-user-office")
    const placed = await resolveRecordOffice(svc as never, brokerageId, { agentId: who.agentId })
    if (!placed.ok) return blind("The agent's office")
    locationId = placed.locationId
  }
  if (!locationId && active.length === 1) locationId = active[0].id
  const tenantName = trimOrNull(t.name) ?? "the brokerage"
  const tenantAddress = joinAddress([t.address, t.address_line2, t.city, [trimOrNull(t.state), trimOrNull(t.zip)].filter(Boolean).join(" ")])
  if (!locationId) {
    if (active.length >= 2) return { ok: false, error: "This agent is not assigned to an office, so the agreement cannot name the responsible brokerage — assign the agent to their office first." }
    return { ok: true, office: {
      brokerageId, locationId: null, officeName: null, legalName: tenantName, dba: trimOrNull(t.dba), licenseNumber: trimOrNull(t.license_number),
      licenseState: trimOrNull(t.license_state), addressLine: tenantAddress, phone: trimOrNull(t.phone), basis: "tenant_without_offices", fieldsFromTenant: [],
    } }
  }
  const { data: loc, error: lErr } = await svc.from("locations")
    .select("id, name, legal_name, dba, license_number, license_state, address, city, state, status").eq("id", locationId).eq("brokerage_id", brokerageId).maybeSingle()
  if (lErr) return blind("The agent's office")
  if (!loc) return { ok: false, error: "The agent's office is not one of this brokerage's offices — the agreement is held until the office is corrected." }
  const l = loc as Record<string, unknown>
  const fromTenant: string[] = []
  const pick = (own: unknown, parent: unknown, label: string): string | null => {
    const mine = trimOrNull(own)
    if (mine) return mine
    const theirs = trimOrNull(parent)
    if (theirs) fromTenant.push(label)
    return theirs
  }
  const ownAddress = joinAddress([l.address, l.city, l.state])
  // An office row has no telephone column: the tenant's number is printed, and the record says so.
  const phone = trimOrNull(t.phone)
  if (phone) fromTenant.push("phone")
  const legalName = trimOrNull(l.legal_name) ?? trimOrNull(l.dba) ?? (() => { fromTenant.push("legal name"); return tenantName })()
  const office: ResponsibleOfficeBrokerage = {
    brokerageId, locationId, officeName: trimOrNull(l.name), legalName,
    dba: trimOrNull(l.dba),
    licenseNumber: pick(l.license_number, t.license_number, "license number"),
    licenseState: pick(l.license_state, t.license_state, "license state"),
    addressLine: ownAddress ?? (tenantAddress ? (fromTenant.push("address"), tenantAddress) : null),
    phone,
    basis: active.length >= 2 ? "agent_office" : "single_office_tenant",
    fieldsFromTenant: fromTenant,
  }
  return { ok: true, office }
}

/** The plain-English line an agreement prints for its responsible brokerage. */
export function responsibleBrokerageLine(o: ResponsibleOfficeBrokerage): string {
  const name = o.officeName && o.officeName !== o.legalName ? `${o.legalName} (${o.officeName})` : o.legalName
  const lic = o.licenseNumber ? ` · License ${o.licenseNumber}${o.licenseState ? ` (${o.licenseState})` : ""}` : ""
  return `${name}${lic}`
}

/** The record an agreement row carries (m1365 responsible_brokerage) — what was named, and from where. */
export function responsibleBrokerageRecord(o: ResponsibleOfficeBrokerage): Record<string, unknown> {
  return {
    location_id: o.locationId, office_name: o.officeName, legal_name: o.legalName, dba: o.dba, license_number: o.licenseNumber,
    license_state: o.licenseState, address_line: o.addressLine, basis: o.basis, fields_from_tenant: o.fieldsFromTenant,
  }
}

/** The record read back (responsibleBrokerageRecord's shape) as the office it named; null when it is not a well-formed record of
 *  the row's own office (no legal name, an unknown basis, or a location that is not the row's recorded location_id). */
function officeFromRecord(raw: unknown, brokerageId: string, rowLocationId: string | null): ResponsibleOfficeBrokerage | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
  const legalName = str(r.legal_name)
  const bases: ReadonlyArray<ResponsibleOfficeBrokerage["basis"]> = ["agent_office", "single_office_tenant", "tenant_without_offices"]
  const basis = bases.find((b) => b === r.basis) ?? null
  if (!legalName || !basis) return null
  const locationId = str(r.location_id)
  if (locationId !== rowLocationId) return null
  return {
    brokerageId, locationId, officeName: str(r.office_name), legalName, dba: str(r.dba), licenseNumber: str(r.license_number),
    licenseState: str(r.license_state), addressLine: str(r.address_line), phone: null, basis,
    fieldsFromTenant: Array.isArray(r.fields_from_tenant) ? r.fields_from_tenant.filter((x): x is string => typeof x === "string") : [],
  }
}

/** Did a write refuse because the m1365 columns (location_id / responsible_brokerage) are not applied yet? */
export function responsibleBrokerageColumnsAbsent(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false
  const code = String(err.code ?? "")
  const msg = String(err.message ?? "")
  return (code === "42703" || code === "PGRST204") && /location_id|responsible_brokerage/.test(msg)
}

/** THE OFFICE AN EXISTING AGREEMENT NAMES: the office recorded on the row at drafting (m1365 location_id) when the column is
 *  applied, else the agent's office now. `agentId` is agents.id. The row is read inside its own tenant; a refused read refuses. */
export async function agreementResponsibleOffice(
  svc: OfficeReader,
  a: { table: "buyer_broker_agreements" | "listing_agreements"; id: string; brokerageId: string; agentId: string | null },
): Promise<{ ok: true; office: ResponsibleOfficeBrokerage; line: string } | { ok: false; error: string }> {
  let recorded: string | null = null
  // One literal read per table, so test:schema-drift checks location_id on each (drift until m1365 is applied — by design).
  const { data, error } = a.table === "listing_agreements"
    ? await svc.from("listing_agreements").select("location_id, responsible_brokerage").eq("id", a.id).eq("brokerage_id", a.brokerageId).maybeSingle()
    : await svc.from("buyer_broker_agreements").select("location_id, responsible_brokerage").eq("id", a.id).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error && !responsibleBrokerageColumnsAbsent(error)) return { ok: false, error: "The agreement's office could not be read." }
  if (!error) recorded = (data as { location_id?: string | null } | null)?.location_id ?? null
  // THE IDENTITY THE AGREEMENT WAS DRAFTED WITH. The m1365 responsible_brokerage record is what the agreement named — legal
  // name, licence, address — at drafting; an office renamed or relicensed later does not rewrite an agreement already made.
  // A well-formed record on this tenant's row is the answer; a row without one (drafted before m1365, or a malformed record)
  // resolves the recorded office now, as before.
  const snapshot = error ? null : officeFromRecord((data as { responsible_brokerage?: unknown } | null)?.responsible_brokerage, a.brokerageId, recorded)
  if (snapshot) return { ok: true, office: snapshot, line: responsibleBrokerageLine(snapshot) }
  const r = await resolveResponsibleOfficeBrokerage(svc, a.brokerageId, { agentId: a.agentId, locationId: recorded })
  return r.ok ? { ok: true, office: r.office, line: responsibleBrokerageLine(r.office) } : { ok: false, error: r.error }
}
