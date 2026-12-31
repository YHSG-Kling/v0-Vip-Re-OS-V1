/**
 * lib/branding/resolve-brand-context.ts
 *
 * Wave 36 — TIER-AWARE brand resolution. The platform's subscription
 * tiers are solo_agent / team / brokerage, and an agent can sit
 * directly under a brokerage (no team) OR under a team that sits
 * under a brokerage. The previous resolver (lib/branding/resolve-
 * brokerage-brand.ts) only read from brokerages.* — wrong for any
 * agent on a team, because the team's logo/colors are what the team's
 * contacts recognize.
 *
 * Cascade rules (per-attribute, not per-row):
 *
 *   logoUrl          team.logo_url        > brokerages.logo_url    > global_settings.app_logo_url
 *   primaryColor     teams.primary_color  > brokerages.primary_color > global_settings.primary_color > default
 *   secondaryColor   global_settings.secondary_color > default
 *   accentColor      teams.accent_color   > brokerage_brand_settings.accent_color > default
 *   fontFamily       global_settings.font_family (when present)
 *   brokerageName    brokerages.name (always — the brokerage of record)
 *   teamName         teams.name (when teamId is set)
 *   displayName      The name to render PROMINENTLY on the piece:
 *                    team name when teamId is set; else brokerage name.
 *                    Agents don't get their own "brokerage" — they get
 *                    a signature line on the back/footer instead.
 *   websiteWordmark  teams.website           > brokerage_brand_settings.website_url > brokerages.website
 *   phone            THE AGENT'S OWN first — agents.phone_office > agents.phone_mobile > users.phone (the number the
 *                    client portal shows) — then teams.phone > brokerages.phone (wave 159 round QZ, lane SH — SH13: an agent
 *                    with no phone_office printed the BROKERAGE's number as theirs while the portal showed their own)
 *   licenseLine      AGENT's license is what's required on direct mail
 *                    (per state real-estate commissioner rules — the
 *                    agent is the licensee responsible for the piece).
 *                    Falls back to brokerage's license only when the
 *                    sender is brokerage-anonymous (e.g. broker-wide
 *                    farm mail without an agent attribution).
 *   tagline/motto    AGENT's personal motto (brand_voice_profile.tagline) >
 *                    teams.tagline > brokerage_brand_settings.tagline.
 *                    A SOLO agent's own motto is what appears on their piece;
 *                    a team member falls through to the team/brokerage line.
 *
 * DRIFT FIX (Wave — this change): the onboarding brand WIZARD writes the logo
 * + colors to global_settings (app_logo_url / primary_color / secondary_color /
 * font_family), but this resolver previously read only brokerages.* — so a brand
 * a user configured in onboarding never reached postcards / portal / email. The
 * brokerage tier now folds in global_settings so the configured brand actually
 * ships. resolveBrandContext is THE single brand source of truth every consumer
 * should call (logo/colors/name/tagline).
 *
 * Fair Housing disclosure uses the resolved brokerageName so the
 * tenant of record carries the legal commitment regardless of which
 * team logo appears on top.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

export interface BrandContext {
  /** Always the tenant of record — the brokerage that signs Fair
   *  Housing + license law. NEVER null. */
  brokerageId:   string
  brokerageName: string
  /** Team that appears on the piece, when the sender is on a team.
   *  null when the sender is brokerage-direct. */
  teamId?:       string | null
  teamName?:     string | null
  /** The office the piece speaks for (lane 158K): its id and DBA / legal name, read under this tenant only. */
  officeId?:     string | null
  officeName?:   string | null
  /** Agent identity for the per-piece signature/license line. */
  agentUserId?:  string | null
  agentName?:    string | null
  agentTitle?:   string | null

  /** The name to render PROMINENTLY on the piece. Team > brokerage. */
  displayName:   string

  /** Public-facing attributes (stripped + formatted, ready to drop
   *  into a printed footer). */
  display: {
    websiteWordmark: string | null
    phone:           string | null
    licenseLine:     string | null   // e.g. "CA License # 02345678"
    /** WAVE 159 (159E2): the BROKERAGE OF RECORD's License # — the office's when the piece speaks for an office that holds
     *  one, else the brokerage's; never the agent's. What a marketing email footer carries (lib/kernel/communications/
     *  assemble-email.ts). Optional so a hand-built BrandContext elsewhere still type-checks; this resolver always sets it. */
    brokerageLicenseLine?: string | null
    tagline:         string | null
  }
  /** Visual brand inputs. */
  visual: {
    primaryColor:   string
    secondaryColor: string
    accentColor:    string
    logoUrl:        string | null
    fontFamily:     string | null
  }
  /** Equal Housing Opportunity — short form for postcards/business
   *  cards, long form for letters. */
  fairHousing: {
    shortDisclosure: string
    longDisclosure:  string
  }
  /** Wave 145 (lane 145G, CLAUDE.md §3): every brand read that was REFUSED, by table — a refused read falls through to the
   *  next tier / the default (the piece still renders) but is SAID, never read as "no brand". Empty = every read answered. */
  readErrors?: string[]
  /** Audit trail — which tier supplied which field. Useful for the
   *  admin "why does this piece look like this?" diagnostic. */
  source: {
    logo:    "agent" | "team" | "brokerage" | "default"
    color:   "team" | "office" | "brokerage" | "default"
    tagline: "agent" | "team" | "office" | "brokerage" | "none"
    license: "agent" | "office" | "brokerage" | "none"
    /** 159E2: which tier supplied `display.brokerageLicenseLine`. */
    brokerageLicense?: "office" | "brokerage" | "none"
  }
}

const DEFAULT_PRIMARY_COLOR   = "#0F172A"
const DEFAULT_SECONDARY_COLOR = "#64748B"
const DEFAULT_ACCENT_COLOR    = "#F59E0B"

function stripScheme(url: string | null | undefined): string | null {
  if (!url) return null
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "") || null
}

export interface ResolveBrandArgs {
  brokerageId: string
  /** Set when the piece is being sent by an agent on a team. The
   *  team's logo + colors override the brokerage's. */
  teamId?:     string | null
  /** Set when an agent is signing the piece. Pulls license + photo +
   *  personal phone for the signature/footer. */
  agentUserId?: string | null
  /** The OFFICE the piece speaks for (locations.id). Omitted → the signing agent's own office (users.location_id, then
   *  agents.location_id — pickUserOffice's precedence). Always read under `brokerageId`: another tenant's office is never used. */
  locationId?: string | null
}

/**
 * WAVE 158 · LANE 158K (T57 — owner, 2026-12-03: "owners should be tenant wide and brokers should be per location").
 *
 * THE OFFICE TIER. A multi-office tenant's offices each carry their own legal identity (locations.legal_name / dba,
 * license_number / license_state, brand_overrides — m957, C34). Before this, the one brand cascade skipped the office
 * entirely, so every office of a tenant printed the TENANT's License # and name in shared chrome, e-mail footers and
 * PDFs — the only office-aware copy was a private overlay inside lib/market-reports/producer.ts (applyOfficeBrand). The
 * office now sits between the team and the brokerage:
 *   displayName   team > office DBA > office legal name > brokerage
 *   licenseLine   agent's License # (the responsible licensee) — else the OFFICE's — else the brokerage's
 *   primaryColor  team > office brand_overrides.primary_color > brokerage
 *   tagline       agent motto > team > office brand_overrides.tagline > brokerage
 * brokerageName stays the tenant of record (Fair Housing names it).
 *
 * TENANT PINS. The team, agent, voice-profile and office reads all carry `brokerage_id = args.brokerageId`. Before this the
 * team and agent reads were keyed on their id alone, so a team id or agent user id from ANOTHER tenant (a stale row, a
 * mis-stamped job) put that tenant's logo, colour and License # on this tenant's piece. A row outside the tenant now reads
 * as absent and the cascade falls through to this tenant's own brand.
 */
const OFFICE_BRAND_COLUMNS = "id, name, legal_name, dba, license_number, license_state, brand_overrides, status"
const brandStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

/** The ONE logo answer for a surface that only needs the mark (team > brokerage > the wizard's global_settings logo).
 *  null = none on file or unreadable; never a placeholder. */
export async function resolveBrandLogo(args: ResolveBrandArgs): Promise<string | null> {
  try { return (await resolveBrandContext(args)).visual.logoUrl } catch (e) {
    console.error(`[brand-context] ${args.brokerageId}: logo could not be read: ${(e as Error)?.message ?? String(e)}`)
    return null
  }
}

// TOMBSTONE (orphan doctrine §1.1, 2026-09-03, wave 26 lane L3):
// `lib/branding/resolve-brokerage-brand.ts` — `resolveBrokerageBrandContext(brokerageId)`
// and the re-exported type alias `BrokerageBrandContext` — is DELETED. It was a
// self-declared deprecated shim over THIS function (`resolveBrandContext({ brokerageId })`)
// kept "so we don't churn the 7 existing call sites"; all seven had migrated here
// (zero importers left in app/ or lib/; the direct-mail producers call this
// function directly, lib/direct-mail/render-postcard.ts). Nothing merged: the
// alias added no behaviour, only the brokerage-tier-only default this function
// already gives when teamId/agentUserId are omitted.
export async function resolveBrandContext(args: ResolveBrandArgs): Promise<BrandContext> {
  const svc = createServiceClient()

  // Parallel-fetch everything the cascade might need. Each query is
  // independently optional — a missing team row falls through to the
  // brokerage row, etc.
  const [brokerageR, globalR, brandSettingsR, teamR, agentR] = await Promise.all([
    svc.from("brokerages")
      .select("name, logo_url, primary_color, website, phone, license_number, license_state")
      .eq("id", args.brokerageId)
      .maybeSingle(),
    // global_settings is where the onboarding brand WIZARD actually writes logo + colors.
    svc.from("global_settings")
      .select("app_logo_url, primary_color, secondary_color, font_family")
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle(),
    svc.from("brokerage_brand_settings")
      .select("accent_color, tagline, website_url")
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle(),
    args.teamId
      ? svc.from("teams")
          .select("name, logo_url, primary_color, accent_color, website, phone, tagline")
          .eq("id", args.teamId)
          .eq("brokerage_id", args.brokerageId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    args.agentUserId
      ? svc.from("agents")
          .select("id, team_id, phone_office, phone_mobile, photo_url, license_number, license_state, location_id, users(first_name, last_name, location_id, phone)")
          .eq("user_id", args.agentUserId)
          .eq("brokerage_id", args.brokerageId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  // A SOLO/personal agent MOTTO lives on brand_voice_profile.tagline (agent-scoped, agent-writable).
  // It is the top of the tagline cascade so a solo agent's own motto ships on their pieces.
  // Wave 145 (lane 145G): READ the refusals — each falls through to the next tier, and is reported (readErrors).
  const readErrors: string[] = []
  const READ_TABLES = ["brokerages", "global_settings", "brokerage_brand_settings", "teams", "agents"] as const
  ;[brokerageR, globalR, brandSettingsR, teamR, agentR].forEach((r, i) => {
    const err = (r as { error?: { message?: string } | null }).error
    if (err) readErrors.push(`${READ_TABLES[i]}: ${err.message ?? "refused"}`)
  })
  let agentMotto: string | null = null
  const agentId = (agentR.data as { id?: string } | null)?.id ?? null
  if (agentId) {
    const { data: vp, error: vpErr } = await svc.from("brand_voice_profile").select("tagline").eq("agent_id", agentId).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (vpErr) readErrors.push(`brand_voice_profile: ${vpErr.message}`)
    agentMotto = ((vp as { tagline?: string | null } | null)?.tagline ?? "").trim() || null
  }
  // The office: named by the caller, else the signing agent's own (the person's office first, then the agent row's).
  const agentOffice = agentR.data as { location_id?: string | null; users?: { location_id?: string | null } | null } | null
  const officeId = brandStr(args.locationId) ?? brandStr(agentOffice?.users?.location_id) ?? brandStr(agentOffice?.location_id)
  // A NAMED row type (wave 158 integration): the cast below used `typeof office`, which right after `= null` is the narrowed
  // type `null` — so the type-checker saw every office read below as a read of `never`.
  type OfficeBrandRow = { name?: string | null; legal_name?: string | null; dba?: string | null; license_number?: string | null; license_state?: string | null; brand_overrides?: Record<string, unknown> | null; status?: string | null }
  let office: OfficeBrandRow | null = null
  if (officeId) {
    const { data: o, error: oErr } = await svc.from("locations").select(OFFICE_BRAND_COLUMNS).eq("id", officeId).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (oErr) readErrors.push(`locations: ${oErr.message}`)
    office = (o as OfficeBrandRow | null) ?? null
    if (office && (office.status ?? "active") !== "active") office = null
  }
  if (readErrors.length) console.error(`[brand-context] ${args.brokerageId}: brand read(s) refused — tiers fell through: ${readErrors.join("; ")}`)

  const b = (brokerageR.data ?? {}) as {
    name?: string | null
    logo_url?: string | null
    primary_color?: string | null
    website?: string | null
    phone?: string | null
    license_number?: string | null
    license_state?: string | null
  }
  const gs = (globalR.data ?? {}) as {
    app_logo_url?: string | null
    primary_color?: string | null
    secondary_color?: string | null
    font_family?: string | null
  }
  const bs = (brandSettingsR.data ?? {}) as {
    accent_color?: string | null
    tagline?: string | null
    website_url?: string | null
  }
  const team = (teamR.data ?? null) as {
    name?: string | null
    logo_url?: string | null
    primary_color?: string | null
    accent_color?: string | null
    website?: string | null
    phone?: string | null
    tagline?: string | null
  } | null
  const agent = (agentR.data ?? null) as {
    users?: { first_name?: string | null; last_name?: string | null; phone?: string | null } | null
    phone_office?: string | null
    phone_mobile?: string | null
    photo_url?: string | null
    license_number?: string | null
    license_state?: string | null
  } | null

  const brokerageName = (b.name ?? "").trim() || `Brokerage ${args.brokerageId.slice(0, 8)}`
  const teamName      = team?.name?.trim() || null
  const agentName     = agent?.users ? [agent.users.first_name, agent.users.last_name].filter(Boolean).join(" ") || null : null

  // ── Cascade resolution per field ────────────────────────────────────────
  // Brokerage tier folds in global_settings (where the onboarding wizard writes).
  const brokerageLogo    = b.logo_url?.trim() || gs.app_logo_url?.trim() || null
  const brokeragePrimary = b.primary_color?.trim() || gs.primary_color?.trim() || null

  // OI-W160-13: an agent on a team carries the TEAM's logo even where the caller named no team (the mark only — name,
  // colours and tagline keep their tiers). No team logo → the brokerage's.
  let memberTeamLogo: string | null = null
  let memberTeamId = args.teamId ? null : (agentR.data as { team_id?: string | null } | null)?.team_id ?? null
  if (!args.teamId && !memberTeamId && args.agentUserId) {
    // A lead need not carry their own team on their agent row: teams.team_lead_id is the record of which team they run.
    const { data: led, error: ledErr } = await svc.from("teams").select("id, deleted_at").eq("team_lead_id", args.agentUserId).eq("brokerage_id", args.brokerageId)
    if (ledErr) { readErrors.push(`teams: ${ledErr.message}`); console.error(`[brand-context] ${args.brokerageId}: led team read refused: ${ledErr.message}`) }
    memberTeamId = (led as Array<{ id: string; deleted_at?: string | null }> | null)?.find((t) => !t.deleted_at)?.id ?? null
  }
  if (memberTeamId) {
    const { data: mt, error: mtErr } = await svc.from("teams").select("logo_url").eq("id", memberTeamId).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (mtErr) { readErrors.push(`teams: ${mtErr.message}`); console.error(`[brand-context] ${args.brokerageId}: member team logo read refused: ${mtErr.message}`) }
    memberTeamLogo = (mt as { logo_url?: string | null } | null)?.logo_url?.trim() || null
  }
  let logoUrl     = team?.logo_url?.trim() || brokerageLogo || null
  if (memberTeamLogo) logoUrl = memberTeamLogo
  const logoSrc   = (memberTeamLogo || team?.logo_url ? "team" : (brokerageLogo ? "brokerage" : "default")) as BrandContext["source"]["logo"]

  const officeOverrides = (office?.brand_overrides ?? {}) as Record<string, unknown>
  const officePrimary  = brandStr(officeOverrides.primary_color) ?? brandStr(officeOverrides.primaryColor)
  const officeTagline  = brandStr(officeOverrides.tagline)
  const officeName     = office ? (brandStr(office.dba) ?? brandStr(office.legal_name)) : null
  const primaryColor   = team?.primary_color?.trim() || officePrimary || brokeragePrimary || DEFAULT_PRIMARY_COLOR
  const secondaryColor = gs.secondary_color?.trim() || DEFAULT_SECONDARY_COLOR
  const accentColor    = team?.accent_color?.trim()  || bs.accent_color?.trim()  || DEFAULT_ACCENT_COLOR
  const fontFamily     = gs.font_family?.trim() || null
  const colorSrc       = (team?.primary_color ? "team" : officePrimary ? "office" : (brokeragePrimary ? "brokerage" : "default")) as BrandContext["source"]["color"]

  const websiteWordmark = stripScheme(team?.website ?? bs.website_url ?? b.website ?? null)
  // The first number that is actually there (a blank is not a number): the agent's own, then the team's, then the brokerage's.
  const phone           = [agent?.phone_office, agent?.phone_mobile, agent?.users?.phone, team?.phone, b.phone]
    .map((p) => (typeof p === "string" ? p.trim() : "")).find((p) => p.length > 0) ?? null
  // Tagline/motto: the agent's personal motto wins (solo), then team, then brokerage.
  const tagline         = agentMotto ?? (team?.tagline?.trim() || null) ?? officeTagline ?? bs.tagline?.trim() ?? null
  const taglineSrc      = (agentMotto ? "agent" : (team?.tagline?.trim() ? "team" : officeTagline ? "office" : (bs.tagline ? "brokerage" : "none"))) as BrandContext["source"]["tagline"]

  // License: AGENT's license is what state law requires on direct
  // mail (the agent is the responsible licensee). Falls back to the
  // brokerage's license only when no agent is attached (broker-wide
  // farm mail, e.g.).
  // WAVE 159 (159E2): the brokerage-of-record line (office, then brokerage — never the agent) is computed once and is ALSO the
  // fallback for the agent-first line below, so the two can never spell the same License # differently.
  let brokerageLicenseLine: string | null = null
  let brokerageLicenseSrc: NonNullable<BrandContext["source"]["brokerageLicense"]> = "none"
  if (brandStr(office?.license_number) && brandStr(office?.license_state)) {
    brokerageLicenseLine = `${String(office!.license_state).trim().toUpperCase()} License # ${String(office!.license_number).trim()}`
    brokerageLicenseSrc  = "office"
  } else if (b.license_number && b.license_state) {
    brokerageLicenseLine = `${b.license_state.toUpperCase()} License # ${b.license_number}`
    brokerageLicenseSrc  = "brokerage"
  }
  let licenseLine: string | null = null
  let licenseSrc: BrandContext["source"]["license"] = "none"
  if (agent?.license_number && agent?.license_state) {
    licenseLine = `${agent.license_state.toUpperCase()} License # ${agent.license_number}`
    licenseSrc  = "agent"
  } else if (brokerageLicenseLine) {
    licenseLine = brokerageLicenseLine
    licenseSrc  = brokerageLicenseSrc
  }

  const displayName = teamName ?? officeName ?? brokerageName

  return {
    brokerageId:   args.brokerageId,
    brokerageName,
    teamId:        args.teamId ?? null,
    teamName,
    officeId:      office ? officeId : null,
    officeName,
    agentUserId:   args.agentUserId ?? null,
    agentName,
    agentTitle:    null,  // future: agents.title column or per-piece override
    displayName,
    display: {
      websiteWordmark,
      phone,
      licenseLine,
      brokerageLicenseLine,
      tagline,
    },
    visual: {
      primaryColor,
      secondaryColor,
      accentColor,
      logoUrl,
      fontFamily,
    },
    fairHousing: {
      shortDisclosure: "Equal Housing Opportunity. All information deemed reliable but not guaranteed.",
      longDisclosure:
        `${brokerageName} is committed to the principles of the Fair Housing Act and the ` +
        "Equal Credit Opportunity Act. We provide equal professional service without regard to race, " +
        "color, religion, sex, handicap, familial status, national origin, sexual orientation, or " +
        "gender identity. All information is deemed reliable but not guaranteed and is provided " +
        "for informational purposes only.",
    },
    readErrors,
    source: {
      logo:    logoSrc,
      color:   colorSrc,
      tagline: taglineSrc,
      license: licenseSrc,
      brokerageLicense: brokerageLicenseSrc,
    },
  }
}
