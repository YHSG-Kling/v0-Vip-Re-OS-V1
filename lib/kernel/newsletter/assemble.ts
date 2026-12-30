/**
 * lib/kernel/newsletter/assemble.ts
 *
 * Per-recipient newsletter assembly. A newsletter is NOT one flat blob — it's a
 * stack of `newsletter_sections` ordered by `order_index`, each optionally
 * scoped to a list of personas (`target_personas`). Sections with NULL personas
 * render for everyone; sections with a list render only when the recipient's
 * `contacts.contact_persona` matches.
 *
 * Schema linkage: `newsletter_sections.newsletter_id` FK targets
 * `newsletter_campaigns.id` — i.e. the campaign IS the newsletter for sections.
 * Callers pass the campaign id as `newsletterId`.
 *
 * The send-path looks like:
 *
 *   campaign  → resolveSectionsForRecipient(persona) → assembleNewsletterHtml()
 *             → dispatchEmail() (compliance + suppression + de-conflict gates)
 *             → newsletter_sends row written
 *
 * Inputs and outputs are pure — no DB writes, no network. Designed to be
 * unit-testable and composable from both the publish-newsletters cron and the
 * future Brand/Listing Orchestrator agent.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import {
  defaultOrderFor, normalizeSectionType, mastheadPalette, contrastRatio, type NewsletterSectionType, type IssueEditorialRecord,
  type NewsletterBrandFrame, editorialReviewInWords, newsletterHoldInWords,
} from "./section-types"
import { rungIndex, parseStoredIssue, editorialFromStoredIssue, editorialRecordMissing } from "./section-planner"
import { escapeHtmlBasic as escapeHtml } from "@/lib/format/html"

export interface NewsletterSection {
  id:              string
  newsletter_id:   string
  brokerage_id:    string | null
  title:           string | null
  content:         string | null
  order_index:     number | null
  target_personas: string[] | null
  section_type:    NewsletterSectionType | null
  target_locations: {
    cities?:    string[]
    states?:    string[]
    zip_codes?: string[]
  } | null
}

export interface RecipientLocation {
  city?:     string | null
  state?:    string | null
  zip_code?: string | null
}

export interface CampaignAssemblyContext {
  campaignId:        string
  brokerageId:       string
  newsletterId:      string | null
  campaignSubject:   string | null
  campaignBodyHtml:  string | null
}

export interface AssembledNewsletter {
  subject: string
  html:    string
  text:    string
  /** Sections this recipient actually saw (for analytics). */
  rendered_section_ids: string[]
}

/**
 * WAVE 159 (ZN — PUNCHLIST P10, CLAUDE.md §3): the sections read used to take `{ data }` and never look at `error`, so a
 * REFUSED read (RLS, a missing column, a dropped connection) resolved as an empty list and the senders mailed an issue with
 * ZERO sections — "nobody could read it" rendered as "there was nothing to send". A refusal now THROWS this, by name, and
 * both senders catch it: the scheduled sender defers the campaign (sections_unreadable) before it is claimed, a per-recipient
 * refusal counts an error and mails that recipient nothing, and send-now refuses in words.
 */
export class NewsletterSectionsUnreadableError extends Error {
  readonly code = "sections_unreadable"
  constructor(readonly newsletterId: string, readonly reason: string) {
    super(`newsletter sections for ${newsletterId} could not be read: ${reason}`)
    this.name = "NewsletterSectionsUnreadableError"
  }
}

/**
 * Resolve the section list for a recipient. Returns sections in order_index
 * order, filtered to those whose target_personas list is NULL or contains the
 * recipient's persona. A refused read THROWS NewsletterSectionsUnreadableError (never an empty list).
 */
export async function resolveSectionsForRecipient(args: {
  brokerageId:    string
  newsletterId:   string
  recipientPersona:  string | null
  recipientLocation?: RecipientLocation | null
}): Promise<NewsletterSection[]> {
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("newsletter_sections")
    .select("id, newsletter_id, brokerage_id, title, content, order_index, target_personas, section_type, target_locations")
    .eq("brokerage_id", args.brokerageId)
    .eq("newsletter_id", args.newsletterId)
  if (error) throw new NewsletterSectionsUnreadableError(args.newsletterId, String(error.message ?? error.code ?? "refused"))

  const all = (data ?? []) as NewsletterSection[]
  const persona = args.recipientPersona ?? null
  const loc     = args.recipientLocation ?? null

  const filtered = all.filter(s => matchesRecipient(s, persona, loc))

  // Sort: explicit order_index first; fall back to the section_type's default
  // weight from the canonical taxonomy. Sections with neither stay stable.
  return filtered.sort((a, b) => {
    const ao = a.order_index ?? defaultOrderFor(a.section_type)
    const bo = b.order_index ?? defaultOrderFor(b.section_type)
    return ao - bo
  })
}

/** Decide whether a section qualifies for a given recipient. Two filters:
 *
 *  1. PERSONA — target_personas NULL/empty = everyone; otherwise the
 *     recipient's contact_persona must be in the list.
 *  2. LOCATION — target_locations NULL = everyone; otherwise the recipient's
 *     city / state / zip_code must match at least one entry in any of the
 *     three buckets ({cities[], states[], zip_codes[]}). Case-insensitive
 *     on city + state.
 */
function matchesRecipient(s: NewsletterSection, persona: string | null, loc: RecipientLocation | null): boolean {
  // Persona
  if (s.target_personas && s.target_personas.length > 0) {
    if (persona === null || !s.target_personas.includes(persona)) return false
  }
  // Location
  const tl = s.target_locations
  if (tl && (tl.cities?.length || tl.states?.length || tl.zip_codes?.length)) {
    if (!loc) return false
    const city  = (loc.city  ?? "").trim().toLowerCase()
    const state = (loc.state ?? "").trim().toUpperCase()
    const zip   = (loc.zip_code ?? "").trim()
    const cityHit  = (tl.cities    ?? []).some((c) => c.trim().toLowerCase() === city  && city  !== "")
    const stateHit = (tl.states    ?? []).some((s2) => s2.trim().toUpperCase() === state && state !== "")
    const zipHit   = (tl.zip_codes ?? []).some((z) => z.trim() === zip && zip !== "")
    if (!cityHit && !stateHit && !zipHit) return false
  }
  return true
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 159 (round Z, lane ZN — gate Z09): THE SEND FRAME and THE EDITION'S AUDIENCE, shared by both senders.
// ═════════════════════════════════════════════════════════════════════════════

type FrameDb = { from: (table: string) => any }
type FrameCampaign = { brokerage_id: string; agent_id: string | null; created_by: string | null; /** the campaign id — needed only to read a compliance-written edition's TAKEOVER (wave 159 round QZ, QN) */ id?: string | null }

/**
 * The CAMPAIGN tenant's brand frame: the brand cascade (lib/branding/resolve-brand-context.ts — tenant-pinned at every
 * tier) for the signing agent (agent edition) or the sending office (brokerage edition), and the business address by THE
 * one rule (assemble-email.ts senderIdentityFrom — the same row and rule as the email footer, so the two cannot disagree).
 * A default (unbranded) colour or logo is NOT used as the tenant's: the layout's neutral stands in. Every error is read; an
 * unresolvable sender refuses, and the sender then holds an editorial issue rather than mail it unsigned.
 */
export async function resolveNewsletterSendFrame(svc: FrameDb, c: FrameCampaign): Promise<{ ok: true; frame: NewsletterBrandFrame } | { ok: false; reason: string }> {
  if (!c.brokerage_id) return { ok: false, reason: "no_tenant" }
  let agentUserId: string | null = null, teamId: string | null = null, locationId: string | null = null
  if (c.agent_id) {
    const { data, error } = await svc.from("agents").select("user_id, team_id").eq("id", c.agent_id).eq("brokerage_id", c.brokerage_id).limit(1)
    if (error) return { ok: false, reason: `agent_unreadable:${error.message ?? "refused"}` }
    const a = ((data ?? []) as Array<{ user_id: string | null; team_id: string | null }>)[0]
    if (!a) return { ok: false, reason: "agent_not_in_tenant" }
    // No office is named for an agent edition: resolveBrandContext then takes the signing agent's own office by the ONE rule (the
    // person's office — what Admin → Office Locations writes — before the agents row's). TOMBSTONE (review of 8b4d9ab7):
    // "locationId = a.location_id" pinned the agents row's office, so a moved agent's issue was framed in the old office's brand.
    agentUserId = a.user_id; teamId = a.team_id
  } else if (c.created_by) {
    const { data, error } = await svc.from("users").select("location_id, user_type").eq("id", c.created_by).eq("brokerage_id", c.brokerage_id).limit(1)
    if (error) return { ok: false, reason: `sender_unreadable:${error.message ?? "refused"}` }
    const u = ((data ?? []) as Array<{ location_id: string | null; user_type?: string | null }>)[0]
    if (!u) return { ok: false, reason: "sender_not_in_tenant" }
    locationId = u.location_id
    // WAVE 159 round QZ (QN): a compliance-written edition that was TAKEN OVER is framed in its owner's office brand — the
    // brand the takeover record names (never the compliance seat's, never silently). Not taken over / m1535 not applied: the
    // creator's, and the audience holds the edition anyway (resolveEditionAudience).
    if (u.user_type === "compliance_officer" && c.id) {
      const { data: t, error: tErr } = await svc.from("newsletter_campaigns").select("edition_owner_user_id, edition_takeover").eq("id", c.id).eq("brokerage_id", c.brokerage_id).limit(1)
      // 42703 (m1535 not applied): no takeover can exist, so the creator's frame stands (and the audience holds the edition).
      // Any other refusal is read and refuses — never a silent fallback to a brand nobody chose.
      if (tErr && !/42703|does not exist|schema cache/i.test(`${tErr.code ?? ""} ${tErr.message ?? ""}`)) return { ok: false, reason: `sender_unreadable:${tErr.message ?? "refused"}` }
      const taken = !tErr ? ((t ?? []) as Array<{ edition_owner_user_id: string | null; edition_takeover: { basis?: string } | null }>)[0] ?? null : null
      const owner = taken?.edition_owner_user_id ?? null
      // A campaign delegate takes it over FOR THE BROKERAGE (the record's "to"): the brokerage's own frame, never the
      // delegate's office — the brand the reader sees is the one the takeover record names.
      if (owner && taken?.edition_takeover?.basis === "campaign_delegate") locationId = null
      else if (owner) {
        const { data: o, error: oErr } = await svc.from("users").select("location_id").eq("id", owner).eq("brokerage_id", c.brokerage_id).limit(1)
        if (oErr) return { ok: false, reason: `sender_unreadable:${oErr.message ?? "refused"}` }
        const ou = ((o ?? []) as Array<{ location_id: string | null }>)[0]
        if (!ou) return { ok: false, reason: "sender_not_in_tenant" }
        locationId = ou.location_id
      }
    }
  } else return { ok: false, reason: "no_sender" }
  const [{ resolveBrandContext }, { senderIdentityFrom }] = await Promise.all([import("@/lib/branding/resolve-brand-context"), import("@/lib/kernel/communications/assemble-email")])
  let brand: Awaited<ReturnType<typeof resolveBrandContext>>
  try { brand = await resolveBrandContext({ brokerageId: c.brokerage_id, teamId, agentUserId, locationId }) }
  catch (e) { return { ok: false, reason: `brand_unresolved:${(e as Error)?.message ?? String(e)}` } }
  if (brand.brokerageId !== c.brokerage_id) return { ok: false, reason: "brand_tenant_mismatch" }
  const { data: firm, error: firmErr } = await svc.from("brokerages").select("name, dba, address, address_line2, city, state, zip").eq("id", c.brokerage_id).limit(1)
  if (firmErr) return { ok: false, reason: `brokerage_unreadable:${firmErr.message ?? "refused"}` }
  const ident = senderIdentityFrom(((firm ?? []) as Array<Record<string, string | null>>)[0] ?? null)
  const origin = String(process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/$/, "")
  return {
    ok: true,
    frame: {
      tenantId: brand.brokerageId,
      brandName: brand.displayName || ident.senderName || brand.brokerageName,
      brokerageName: ident.senderName ?? brand.brokerageName ?? null,
      officeName: brand.officeName ?? null,
      agentName: c.agent_id ? brand.agentName ?? null : null,
      licenseLine: c.agent_id ? brand.display.licenseLine ?? null : null,
      brokerageLicenseLine: brand.display.brokerageLicenseLine ?? null,
      phone: brand.display.phone ?? null,
      postalAddress: ident.postalAddress,
      primaryColor: brand.source.color === "default" ? null : brand.visual.primaryColor ?? null,
      accentColor: brand.source.color === "default" ? null : brand.visual.accentColor ?? null,
      logoUrl: brand.source.logo === "default" ? null : brand.visual.logoUrl ?? null,
      fairHousingShort: brand.fairHousing?.shortDisclosure ?? null,
      origin: /^https?:\/\//.test(origin) ? origin : null,
    },
  }
}

/** WHO the send is evaluated and signed AS — always a USERS id (CLAUDE.md §3: `agents.id` and `users.id` are DISJOINT;
 *  compliance_events.actor_user_id and the dispatcher's signature waterfall both read `users`). */
export type EditionActor = { actorUserId: string; actorRole: "agent" | "broker" | "admin" | "team_lead" | "compliance_officer" }
export type EditionAudience =
  | ({ ok: true; edition: "agent"; agentId: string; agentLocationId: string | null; agentTeamId: string | null } & EditionActor)
  | ({ ok: true; edition: "brokerage"; scope: EditionScope } & EditionActor)
  | { ok: false; reason: string }
/** A brokerage edition's reach. `led_teams` (a team lead's edition) carries the roster's agents ids — the agents on the teams the
 *  creator leads NOW by the precedence rule, plus the lead's own agents row (lib/auth/lead-visibility.ts
 *  resolveTeamLeadContactScope) — and narrowToEditionScope keeps exactly their subscribers. Every other kind is the creating seat's
 *  record scope (lib/kernel/resolve-user-office.ts resolveRecordGateScope: tenant / offices / teams). */
export type EditionScope = { kind: string; locationIds: string[]; teamIds: string[]; basis: string[]; agentIds?: string[] }
const STAFF_ACTOR_ROLE: Record<string, EditionActor["actorRole"]> = { broker: "broker", broker_admin: "broker", broker_owner: "broker", admin: "admin", team_lead: "team_lead", compliance_officer: "compliance_officer" }

/**
 * Who a campaign may reach. An AGENT edition reaches its agent's own subscribers. A BROKERAGE-SPONSORED edition (agent_id
 * null) used to filter `.eq("agent_id", created_by)` — a users id against an agents-class column (CLAUDE.md §3: disjoint),
 * so it matched nobody and every brokerage edition was stamped "sent" to zero people. Its creator must now be tenant staff
 * (the §4 roster, lib/auth/resolve-user-role.ts TENANT_ADMIN_USER_TYPES), and its reach is that seat's RECORD scope
 * (lib/kernel/resolve-user-office.ts resolveRecordGateScope): tenant-wide for an owner, the seat's own offices for an office
 * broker — never another office's subscribers, never another tenant's. Fail closed: any refused read refuses.
 *
 * WAVE 159 round Z (ZRB follow-up, the A2 root cause on this path): the record scope answers tenant-wide for EVERY viewer of a
 * single-office brokerage, so an edition a team lead or the compliance officer created reached the whole tenant — through the
 * scheduled sender as well as send-now. The creating seat now decides the reach by the tier it is in:
 *   · an owner-of-record seat (the roster minus the two seats below — broker, broker owner, broker admin, admin): its record scope,
 *     as before (the tenant, or its own offices);
 *   · a team lead: the teams they lead NOW, by the one roster (lib/auth/lead-visibility.ts resolveTeamLeadContactScope — the reach
 *     the contact list, the gate and the search use). A lead who leads no team has no audience and is refused; a tenant whose one
 *     team is the lead's (the team-tier principal, the same resolver's ruling) is the tenant;
 *   · the compliance officer: NONE. A compliance officer reviews newsletters; a brokerage edition goes out under an owner-of-record
 *     seat. Refused for every sender, the scheduled sender included, with a reason the caller HOLDS (deferred, never dropped)
 *     until an owner-of-record seat owns the edition.
 *   TOMBSTONE: "every roster seat's resolveRecordGateScope". SURVIVORS: resolveRecordGateScope for the owner-of-record tier,
 *   resolveTeamLeadContactScope for the team lead (both named above).
 *
 * It also names the ACTOR (a users id) the send is gated and signed as. The scheduled sender used to hand the compliance gate
 * `created_by ?? agent_id ?? brokerage_id` — an AGENTS id for every agent edition created without a creator, and the TENANT id
 * after that, so the audit row's users-keyed actor was refused and the gate judged a seat that does not exist. An agent edition
 * acts as its signing agent's seat, crossed via `agents.user_id` and pinned to this tenant; a brokerage edition acts as its
 * creating staff seat. An id of the wrong class matches no row and is refused here — never passed on as if it were a user.
 */
export async function resolveEditionAudience(svc: FrameDb, c: FrameCampaign): Promise<EditionAudience> {
  if (c.agent_id) {
    const { data, error } = await svc.from("agents").select("user_id, location_id, team_id").eq("id", c.agent_id).eq("brokerage_id", c.brokerage_id).limit(1)
    if (error) return { ok: false, reason: `sender_identity_unresolved:agent_unreadable:${error.message ?? "refused"}` }
    const row = ((data ?? []) as Array<{ user_id: string | null; location_id: string | null; team_id: string | null }>)[0]
    if (!row) return { ok: false, reason: "sender_identity_unresolved:agent_not_in_tenant" }
    if (!row.user_id) return { ok: false, reason: "sender_identity_unresolved:agent_has_no_user" }
    return { ok: true, edition: "agent", agentId: c.agent_id, agentLocationId: row.location_id ?? null, agentTeamId: row.team_id ?? null, actorUserId: row.user_id, actorRole: "agent" }
  }
  if (!c.created_by) return { ok: false, reason: "brokerage_edition:no_creator" }
  const { data, error } = await svc.from("users").select("user_type, brokerage_id").eq("id", c.created_by).eq("brokerage_id", c.brokerage_id).limit(1)
  if (error) return { ok: false, reason: `brokerage_edition:creator_unreadable:${error.message ?? "refused"}` }
  const u = ((data ?? []) as Array<{ user_type: string | null }>)[0]
  const [{ TENANT_ADMIN_USER_TYPES }, { resolveRecordGateScope }] = await Promise.all([import("@/lib/auth/resolve-user-role"), import("@/lib/kernel/resolve-user-office")])
  if (!u || !TENANT_ADMIN_USER_TYPES.has(String(u.user_type ?? ""))) return { ok: false, reason: "brokerage_edition:creator_not_tenant_staff" }
  const actorRole = STAFF_ACTOR_ROLE[String(u.user_type)]
  if (!actorRole) return { ok: false, reason: "brokerage_edition:creator_role_unmapped" }
  // WAVE 159 round QZ (lane QN): a compliance-written edition goes out ONLY once an authorized seat has TAKEN IT OVER (the record
  // the takeover action wrote — editionTakeoverAudience below); otherwise it stays held, exactly as before.
  if (u.user_type === "compliance_officer") {
    if (!c.id) return { ok: false, reason: "brokerage_edition:compliance_creator_unowned" }
    const { data: tk, error: tkErr } = await svc.from("newsletter_campaigns").select("edition_owner_user_id, edition_takeover, content, subject_line").eq("id", c.id).eq("brokerage_id", c.brokerage_id).limit(1)
    return await editionTakeoverAudience(svc, c, { data: tk, error: tkErr })
  }
  if (u.user_type === "team_lead") {
    const { resolveTeamLeadContactScope } = await import("@/lib/auth/lead-visibility")
    const led = await resolveTeamLeadContactScope(svc as never, { userId: c.created_by, brokerageId: c.brokerage_id })
    if (!led.ok) return { ok: false, reason: `brokerage_edition:team_unresolved:${led.reason}` }
    if (led.scope.kind === "brokerage") return { ok: true, edition: "brokerage", scope: { kind: "tenant", locationIds: [], teamIds: [], basis: ["the tenant's one team is the creator's (team-tier principal)"] }, actorUserId: c.created_by, actorRole }
    if (led.scope.kind !== "team") return { ok: false, reason: "brokerage_edition:team_lead_leads_no_team" }
    return { ok: true, edition: "brokerage", scope: { kind: "led_teams", locationIds: [], teamIds: [...led.scope.teamIds], basis: ["the teams the creator leads now"], agentIds: [...led.scope.agentIds] }, actorUserId: c.created_by, actorRole }
  }
  // The owner-of-record tier: the roster minus the two seats decided above (derived by subtraction — CLAUDE.md §4).
  const scope = await resolveRecordGateScope(svc as never, { userId: c.created_by, brokerageId: c.brokerage_id })
  if (!scope.ok) return { ok: false, reason: `brokerage_edition:scope_unresolved:${scope.error}` }
  if (scope.scope.kind === "own") return { ok: false, reason: "brokerage_edition:no_office_scope" }
  return { ok: true, edition: "brokerage", scope: { kind: scope.scope.kind, locationIds: [...scope.scope.locationIds], teamIds: [...scope.scope.teamIds], basis: [...scope.scope.basis] }, actorUserId: c.created_by, actorRole }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159 round QZ (lane QN — QZ18; DIRECTIVE §7: "Allow authorized compliance-written edition takeover by active scoped
// agent/admin/compliance/campaign delegate, preserve creator/editor and reapprove exact revision; never silently
// rebrand/re-target"). A brokerage edition the compliance officer WROTE has no audience of its own (above), so it was held for
// good: the only way out was to re-create it from another account, losing who wrote it. THE TAKEOVER is now a real action
// (app/actions/ai-newsletter.ts takeOverNewsletterEdition): an authorized seat takes the edition over EXPLICITLY — the creator
// stays `created_by`, the taker is recorded as the edition's owner and editor (newsletter_campaigns.edition_owner_user_id +
// edition_takeover, packet m1535), the audience and the brand it will go out under are named in the record and the receipt
// (from → to), approval goes back to review, and the approval binds the EXACT revision taken over (a later edit holds the issue
// until it is taken over and approved again). Until m1535 is applied the columns do not exist: the action refuses in words and
// the edition stays held, as before (fail closed).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
export const EDITION_TAKEOVER_FORMAT = "newsletter_edition_takeover_v1" as const
export type EditionTakeoverBasis = "owner_of_record" | "team_lead" | "agent" | "campaign_delegate"
export interface EditionTakeoverRecord {
  format: typeof EDITION_TAKEOVER_FORMAT
  /** the taker (users id) — the edition's owner and editor from now on; the creator stays newsletter_campaigns.created_by */
  by: string
  byType: string
  creator: string
  at: string
  as: "brokerage" | "agent"
  basis: EditionTakeoverBasis
  /** the authority's own words for why this seat may (resolveActingSender's basis, or the active agent seat) */
  authority: string
  agentId: string | null
  from: string
  to: string
  /** approvalFingerprint of the content + subject taken over (lib/kernel/approval-authority.ts) — the revision approval binds to */
  revision: string
}

/** The revision an approval binds to: the ONE fingerprint (lib/kernel/approval-authority.ts approvalFingerprint) over what the
 *  issue says (its stored content) and its subject line. */
export async function editionRevision(c: { content?: unknown; subject_line?: unknown }): Promise<string> {
  const { approvalFingerprint } = await import("@/lib/kernel/approval-authority")
  return approvalFingerprint({ content: typeof c.content === "string" ? c.content : JSON.stringify(c.content ?? null), subject_line: String(c.subject_line ?? "") })
}

export type EditionTakeoverDecision =
  | { ok: true; as: "brokerage" | "agent"; basis: EditionTakeoverBasis; authority: string; from: string; to: string }
  | { ok: false; reason: string; words: string }
/**
 * PURE — may THIS seat take over THIS edition, and as what? Facts are read by the action (tenant from the session):
 *  · only a brokerage edition the compliance officer wrote is taken over here (any other edition already has its owner);
 *  · AS AN AGENT EDITION — an ACTIVE agent seat, to its own subscribers (the agent's list, the agent's name and license);
 *  · AS THE BROKERAGE EDITION — an owner-of-record seat (broker, broker owner, broker admin, admin) or a team lead whose own
 *    audience resolves (their offices / the teams they lead), or a CAMPAIGN DELEGATE holding an active marketing delegation to
 *    act for the brokerage (`authority` is resolveActingSender's answer — lib/kernel/approval-authority.ts). A compliance officer
 *    reviews newsletters; it takes one over only as such a delegate, never by its review reach;
 *  · an edition already taken over is re-taken only by its owner (to bind a new revision) — a second seat never silently
 *    replaces the first.
 */
export function decideEditionTakeover(a: {
  taker: { userId: string; userType: string; agentId: string | null; agentActive: boolean }
  edition: { agentId: string | null; creatorType: string | null; ownerUserId: string | null; status: string | null }
  as: "brokerage" | "agent"
  /** as "brokerage": resolveActingSender's answer for the brokerage; ignored for "agent" */
  actingSender: { ok: true; basis: string } | { ok: false; reason: string } | null
  /** as "brokerage" for a non-delegate: the taker's own audience (resolveEditionAudience with the taker as the seat) */
  audience: EditionAudience | null
}): EditionTakeoverDecision {
  const no = (reason: string, words: string): EditionTakeoverDecision => ({ ok: false, reason, words })
  if (a.edition.agentId || a.edition.creatorType !== "compliance_officer") return no("takeover:not_compliance_written", "Only a brokerage edition written from a compliance account is taken over here; this edition already has its sender.")
  if (a.edition.status === "sent" || a.edition.status === "sending") return no("takeover:already_sent", "This edition has already gone out, so it cannot be taken over.")
  if (a.edition.ownerUserId && a.edition.ownerUserId !== a.taker.userId) return no("takeover:owned_by_another", "Another seat has already taken this edition over. Ask them, or have them release it, rather than taking it over again.")
  const from = "brokerage edition written from a compliance account — held, no audience of its own"
  if (a.as === "agent") {
    if (!a.taker.agentId || !a.taker.agentActive) return no("takeover:no_active_agent_seat", "Only an active agent can take this over as their own edition. Take it over as the brokerage edition instead, if you may send for the brokerage.")
    return { ok: true, as: "agent", basis: "agent", authority: "active agent seat — the agent's own subscribers", from, to: "agent edition — the taking agent's own subscribers, under the agent's name and license" }
  }
  const s = a.actingSender
  if (!s || !s.ok) return no("takeover:no_brokerage_authority", `You may not send in the brokerage's name: ${s && !s.ok ? s.reason : "your authority could not be confirmed"}.`)
  const delegated = /^delegated marketing grant/.test(s.basis)
  if (a.taker.userType === "compliance_officer" && !delegated) return no("takeover:compliance_reviews", "A compliance officer reviews newsletters and does not send them on review reach alone. A broker or the owner can take this over, or a campaign delegate for the brokerage.")
  if (delegated) {
    if (!(a.taker.userType in STAFF_ACTOR_ROLE)) return no("takeover:delegate_not_staff", "A campaign delegate must hold a brokerage staff seat to send in the brokerage's name.")
    return { ok: true, as: "brokerage", basis: "campaign_delegate", authority: s.basis, from, to: "brokerage edition — every subscriber of the brokerage, under the brokerage's name, by the delegation (re-checked at every send)" }
  }
  if (!a.audience || !a.audience.ok) return no(`takeover:no_audience:${a.audience && !a.audience.ok ? a.audience.reason : "unresolved"}`, "Your seat has no subscribers of its own to send this to (no office or team in your scope), so it cannot be taken over as the brokerage edition from this seat.")
  if (a.audience.edition !== "brokerage") return no("takeover:no_audience:not_brokerage", "This edition can be taken over as the brokerage edition only by a brokerage seat.")
  const sc = a.audience.scope
  return { ok: true, as: "brokerage", basis: a.taker.userType === "team_lead" ? "team_lead" : "owner_of_record", authority: s.basis, from, to: `brokerage edition — ${sc.kind === "tenant" ? "every subscriber of the brokerage" : sc.kind === "led_teams" ? "the subscribers of the teams the taker leads" : "the subscribers of the taker's offices"}, under the taker's office brand` }
}

/** A compliance-written edition's audience: held until an authorized seat has taken it over — then the taker's, re-checked now.
 *  `read` is resolveEditionAudience's tenant-pinned read of the takeover columns (packet m1535), its error kept for this rule. */
async function editionTakeoverAudience(svc: FrameDb, c: FrameCampaign, read: { data: unknown; error: { code?: string; message?: string } | null }): Promise<EditionAudience> {
  const unowned = (why = ""): EditionAudience => ({ ok: false, reason: `brokerage_edition:compliance_creator_unowned${why}` })
  const { data, error } = read
  // Packet m1535 not applied: the columns do not exist (42703) — no takeover can have been recorded; the edition stays held.
  if (error) return unowned(/42703|does not exist|schema cache|column/i.test(`${error.code ?? ""} ${error.message ?? ""}`) ? ":takeover_not_recordable" : `:takeover_unreadable:${error.message ?? "refused"}`)
  const row = ((data ?? []) as Array<{ edition_owner_user_id: string | null; edition_takeover: EditionTakeoverRecord | null; content: unknown; subject_line: unknown }>)[0]
  if (!row?.edition_owner_user_id) return unowned()
  const t = row.edition_takeover
  if (!t || t.format !== EDITION_TAKEOVER_FORMAT || t.by !== row.edition_owner_user_id || t.creator !== c.created_by || t.as !== "brokerage") return { ok: false, reason: "brokerage_edition:takeover_record_invalid" }
  if (t.revision !== (await editionRevision(row))) return { ok: false, reason: "brokerage_edition:takeover_revision_changed" }
  const { data: seat, error: seatErr } = await svc.from("users").select("user_type").eq("id", t.by).eq("brokerage_id", c.brokerage_id).limit(1)
  if (seatErr) return { ok: false, reason: `brokerage_edition:takeover_unreadable:${seatErr.message ?? "refused"}` }
  const ownerType = String(((seat ?? []) as Array<{ user_type: string | null }>)[0]?.user_type ?? "")
  const actorRole = STAFF_ACTOR_ROLE[ownerType]
  if (!actorRole) return { ok: false, reason: "brokerage_edition:takeover_owner_not_staff" }
  if (t.basis === "campaign_delegate") {
    // The delegation is RE-CHECKED at every send — a revoked grant stops the edition (lib/kernel/approval-authority.ts).
    const { resolveActingSender } = await import("@/lib/kernel/approval-authority")
    const s = await resolveActingSender(svc as never, { brokerageId: c.brokerage_id, actorUserId: t.by, actorUserType: ownerType, actsFor: "brokerage" })
    if (!s.ok || !/^delegated marketing grant/.test(s.basis)) return { ok: false, reason: "brokerage_edition:takeover_delegation_ended" }
    return { ok: true, edition: "brokerage", scope: { kind: "tenant", locationIds: [], teamIds: [], basis: [`taken over by a campaign delegate for the brokerage (${s.basis})`] }, actorUserId: t.by, actorRole }
  }
  if (ownerType === "compliance_officer") return { ok: false, reason: "brokerage_edition:takeover_record_invalid" }
  return resolveEditionAudience(svc, { brokerage_id: c.brokerage_id, agent_id: null, created_by: t.by })
}

/** The session pressing SEND NOW: its users id, its agents id (null for a seat with no agents row) and — when the edition is
 *  not its own — its REACH over the edition's agent, as the one oversight rule answered it (lib/auth/agent-work-oversight.ts
 *  assertOverseesAgentWork with `{ agentId }`, or `{ agentId: null }` for a brokerage edition). Null: not asked (own edition). */
export type SendNowSession = { userId: string; agentId: string | null; reach: { ok: boolean; complianceReview?: boolean; unreadable?: boolean } | null }
export type SendNowDecision =
  | { send: true; edition: "agent" | "brokerage"; actorUserId: string; held: Array<{ module: string; label: string; sentence: string }> }
  | { send: false; reason: string; words: string; hold: boolean }

/**
 * PURE — WAVE 159 (ZN follow-up): may this session send this issue NOW, as whom, and what does the agent read? Decided in this
 * order, and the first "no" wins:
 *  1. the edition's audience and actor must resolve (resolveEditionAudience — a wrong-class id refuses there);
 *  2. AUTHORITY — an agent edition goes out from its own agent; a brokerage edition from its creating seat. Anyone else needs
 *     REACH over the edition's agent by the one oversight rule (assertOverseesAgentWork): an owner-of-record seat (broker,
 *     broker owner, broker admin, admin) whose offices include the agent; a team lead only for an agent on a team they lead. A
 *     compliance officer's reach is a REVIEW reach (`complianceReview`) — they approve a newsletter in the recorded approval
 *     queue and it goes out from its own agent; they never press send for it here (wave 159 round Z, ZRB A2). A brokerage
 *     edition compliance created is likewise approved, not sent, from this door. A reach that could not be READ refuses (fail
 *     closed), and says so.
 *     TOMBSTONE (wave 159 round Z, ZRB A2): "any TENANT_ADMIN_USER_TYPES seat whose resolveRecordGateScope is tenant-wide" —
 *     that resolver answers tenant-wide for EVERY viewer of a single-office brokerage, so a team lead of any team, or the
 *     compliance officer, sent another agent's edition AS that agent. SURVIVOR: lib/auth/agent-work-oversight.ts
 *     assertOverseesAgentWork (:96), called by app/actions/ai-newsletter.ts sendNewsletter, answered into `session.reach`;
 *  3. a BLOCKED editorial review refuses and HOLDS the issue (hold: true — the caller records it, back to review).
 * A "yes" names the actor the dispatcher signs as (a users id, never the session's when the session is not the sender) and the
 * modules this issue holds, so the agent is told what is left out of this issue (readers see the remaining sections reflowed —
 * no band, no slot — wave 159 round QZ, QN).
 */
export function decideNewsletterSendNow(a: {
  session: SendNowSession
  audience: EditionAudience
  review: { blocked: boolean; critical: ReadonlyArray<{ category: string; reason: string }>; holdReason: string } | null
  held: ReadonlyArray<{ module: string; label: string; sentence: string }>
}): SendNowDecision {
  const refuse = (reason: string, hold = false, words?: string): SendNowDecision => ({ send: false, reason, hold, words: `Not sent. ${words ?? newsletterHoldInWords(reason) ?? ""}`.trim() })
  // A brokerage edition the compliance officer created is HELD (the caller records it, back to review), never just refused: it
  // waits for an owner-of-record seat to own it, for every sender (ZRB follow-up; resolveEditionAudience above).
  if (!a.audience.ok) return refuse(a.audience.reason, a.audience.reason.startsWith("brokerage_edition:compliance_creator_unowned") || a.audience.reason.startsWith("brokerage_edition:takeover_"))
  const s = a.session
  const own = a.audience.edition === "agent" ? !!s.agentId && s.agentId === a.audience.agentId : s.userId === a.audience.actorUserId
  if (own && a.audience.edition === "brokerage" && a.audience.actorRole === "compliance_officer") return refuse("send_now:compliance_approves")
  if (!own) {
    if (s.reach?.complianceReview) return refuse("send_now:compliance_approves")
    if (!s.reach?.ok) return refuse(s.reach?.unreadable ? "send_now:reach_unreadable" : "send_now:not_your_edition")
  }
  if (a.review?.blocked) return refuse(a.review.holdReason, true, `The editorial review held this issue, and it is back in review. ${editorialReviewInWords(a.review.critical).join(" ")}`)
  return { send: true, edition: a.audience.edition, actorUserId: a.audience.actorUserId, held: a.held.map((h) => ({ module: h.module, label: h.label, sentence: h.sentence })) }
}

/** A brokerage edition's subscribers narrowed to its scope: tenant-wide keeps every tenant subscriber; an office scope keeps
 *  the subscribers of agents in those offices / teams (a subscriber on no agent's list is the tenant's, so only a tenant-wide
 *  edition reaches them). Duplicate addresses collapse to one send. A refused agents read refuses. */
export async function narrowToEditionScope<T extends { email?: string | null; agent_id?: string | null }>(svc: FrameDb, brokerageId: string, subs: readonly T[], scope: { kind: string; locationIds: string[]; teamIds: string[]; agentIds?: string[] }): Promise<{ ok: true; subs: T[] } | { ok: false; reason: string }> {
  let keep: readonly T[] = subs
  if (scope.kind === "led_teams") {
    // A team lead's edition: exactly the roster's agents (resolveEditionAudience above). No agents → no reader (never "no filter").
    const roster = new Set(scope.agentIds ?? [])
    keep = subs.filter((s) => !!s.agent_id && roster.has(s.agent_id))
  } else if (scope.kind !== "tenant") {
    // An agent's office is the ONE rule's (lib/kernel/resolve-user-office.ts pickUserOffice): the person's office —
    // users.location_id, what Admin → Office Locations writes — before the agents row's, as the oversight roster applies it
    // (lib/auth/agent-work-oversight.ts officeOfAgent, with the agents row's team). Both reads are pinned to the tenant and paged
    // to the end (lib/kernel/resolve-user-team.ts readRosterPages); either one refused refuses.
    // TOMBSTONE (wave 159 round Z, review of 8b4d9ab7): "agents.location_id alone" — an agent moved through Office Locations
    // kept the old office here, so the old office's edition mailed their subscribers and the new office's left them out.
    const [{ readRosterPages }, { pickUserOffice }] = await Promise.all([import("@/lib/kernel/resolve-user-team"), import("@/lib/kernel/resolve-user-office")])
    const [agentsRes, pinnedRes] = await Promise.all([
      readRosterPages<{ id: string; user_id: string | null; location_id: string | null; team_id: string | null }>((from, to) => svc.from("agents")
        .select("id, user_id, location_id, team_id").eq("brokerage_id", brokerageId).order("id", { ascending: true }).range(from, to)),
      readRosterPages<{ id: string; location_id: string | null }>((from, to) => svc.from("users")
        .select("id, location_id").eq("brokerage_id", brokerageId).not("location_id", "is", null).order("id", { ascending: true }).range(from, to)),
    ])
    if (!agentsRes.ok) return { ok: false, reason: `brokerage_edition:agents_unreadable:${agentsRes.error}` }
    if (!pinnedRes.ok) return { ok: false, reason: `brokerage_edition:agent_offices_unreadable:${pinnedRes.error}` }
    const personOffice = new Map(pinnedRes.rows.map((u) => [u.id, u.location_id]))
    const inScope = new Set(agentsRes.rows.filter((a) => {
      const office = pickUserOffice(a.user_id ? personOffice.get(a.user_id) ?? null : null, a.location_id).locationId
      return (!!office && scope.locationIds.includes(office)) || (!!a.team_id && scope.teamIds.includes(a.team_id))
    }).map((a) => a.id))
    keep = subs.filter((s) => !!s.agent_id && inScope.has(s.agent_id))
  }
  const seen = new Set<string>()
  return { ok: true, subs: keep.filter((s) => { const k = String(s.email ?? "").trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true }) }
}

/**
 * Assemble the final HTML + plain-text body for a recipient. The campaign's own
 * body (newsletter_campaigns.content) acts as the intro / framing layer; the
 * per-persona sections are stacked after it. Email assembly (signature +
 * unsubscribe + disclosures) is added downstream by assembleEmail() in dispatch.
 */
export function assembleNewsletterHtml(args: {
  context:  CampaignAssemblyContext
  sections: NewsletterSection[]
  /** WAVE 155 (155E) — the ONE optional QR slot, resolved by lib/marketing/tracked-qr.ts resolveArtifactQrSlot (slot
   *  `email_link` for the email body, `print_footer` for the print / PDF form). Absent → nothing is added. */
  qr?:      NewsletterQrSlot | null
  /** WAVE 159 (ZN, Z17): the issue's stored editorial record (section-planner editorialFromStoredIssue) and the CAMPAIGN
   *  tenant's brand frame. Both present → the editorial layout; otherwise the stacked layout manual issues always had. */
  editorial?: IssueEditorialRecord | null
  brand?:     NewsletterBrandFrame | null
  /** The stored issue's sections (with plan_module) — tells two sections of the same type apart (a Q&A and an explainer
   *  are both `tips`). */
  storedSections?: readonly unknown[] | null
  recipientPersona?: string | null
  /** "print" = the PDF / print form: it carries the legal imprint itself (no email footer is appended to paper). */
  form?: "email" | "print"
  /** YYYY-MM-DD the issue is dated (the send date). */
  issueDate?: string | null
}): AssembledNewsletter {
  const { context, sections } = args
  if (args.editorial && args.brand) return renderEditorialIssue(args as EditorialArgs)

  const intro = (context.campaignBodyHtml ?? "").trim()
  const sectionBlocks = sections.map(s => {
    const t = (s.title ?? "").trim()
    const c = (s.content ?? "").trim()
    if (!c) return ""
    return [
      t ? `<h2 style="margin:24px 0 8px 0;font-size:18px;line-height:1.3">${escapeHtml(t)}</h2>` : "",
      `<div style="margin:0 0 16px 0;line-height:1.55">${c}</div>`,
    ].filter(Boolean).join("")
  }).filter(Boolean)

  const qrBlock = newsletterQrBlock(args.qr)
  const html = [intro, ...sectionBlocks, qrBlock.html].filter(Boolean).join("\n")

  // Plaintext fallback — strip tags conservatively for clients without HTML.
  const text = [intro, ...sections.map(s => {
    const t = (s.title ?? "").trim()
    const c = (s.content ?? "").trim()
    if (!c) return ""
    return [t ? `## ${t}` : "", stripHtml(c)].filter(Boolean).join("\n")
  }), qrBlock.text].filter(Boolean).join("\n\n")

  return {
    subject: (context.campaignSubject ?? "Your Newsletter").trim() || "Your Newsletter",
    html,
    text,
    rendered_section_ids: sections.map(s => s.id),
  }
}


// ═════════════════════════════════════════════════════════════════════════════
// WAVE 159 (round Z, lane ZN — gate Z17): THE EDITORIAL LAYOUT. Content-driven, email-safe (presentation tables, inline
// styles, 600 px, one media query that stacks the columns on a phone): the tenant's masthead and the lead story, the market
// pulse band (every figure with its window and source; a chart only with a sourced axis label), local news, the event card
// (exact date, place, source), the Q&A (first-party and public questions labeled distinctly) and the labeled explainer, the
// property spotlight (the brokerage's representation, the current price, a photo only with recorded rights), ONE restrained
// next step, and the sender's identity card — in the editorial RUNG's order (wave 159 round QZ, lane QN); a module with no
// current evidence is not drawn at all (no held band), and the rungs below it move up. The email footer (unsubscribe,
// postal address, advertisement label) is appended downstream by assembleEmail and enforced at dispatch; the PRINT form
// carries the legal imprint itself. Tenant brand only — the masthead color is the tenant's own, or a neutral, never a
// platform token. Every value from a record is escaped; stored section copy is the approved issue's own HTML.
// ═════════════════════════════════════════════════════════════════════════════

type EditorialArgs = Parameters<typeof assembleNewsletterHtml>[0] & { editorial: IssueEditorialRecord; brand: NewsletterBrandFrame }

const INK = "#1d2125", MUTED = "#5b6168", RULE = "#e4ded3", PAPER = "#f3f0ea", BAND = "#f8f6f1"
const SERIF = "Georgia, 'Times New Roman', serif"
const SANS = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** The stored copy as HTML: approved HTML passes as stored (the stacked layout's rule); plain text is escaped into paragraphs. */
function copyHtml(c: string | null | undefined): string {
  const t = (c ?? "").trim()
  if (!t) return ""
  if (/<\/?(p|div|br|ul|ol|li|strong|em|a|h[1-6]|span)\b/i.test(t)) return t
  return t.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px 0">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")
}
const textOf = (c: string | null | undefined) => stripHtml((c ?? "").replace(/<\/p>/gi, "\n\n").replace(/<br\s*\/?>/gi, "\n"))
const sectionKey = (type: unknown, title: unknown) => `${normalizeSectionType(String(type ?? ""))}|${String(title ?? "").trim().toLowerCase()}`
function dateParts(ymd: string): { mon: string; day: string; long: string } {
  const [y, m, d] = ymd.split("-").map(Number)
  const name = MONTHS[(m || 1) - 1] ?? ""
  return { mon: name.slice(0, 3).toUpperCase(), day: String(d || ""), long: `${name} ${d}, ${y}` }
}

/** ISO dates inside a reader-facing phrase → "Dec 9, 2026" (the phrase's words are kept). */
function humanDates(s: string): string {
  return String(s ?? "").replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (whole, y: string, m: string, d: string) => {
    const name = MONTHS[Number(m) - 1]
    return name ? `${name.slice(0, 3)} ${Number(d)}, ${y}` : whole
  })
}

function renderEditorialIssue(args: EditorialArgs): AssembledNewsletter {
  const ed = args.editorial, b = args.brand, form = args.form ?? "email"
  const pal = mastheadPalette(b.primaryColor)
  const accent = [b.accentColor, b.primaryColor].find((c) => (contrastRatio(c, "#ffffff") ?? 0) >= 4.5) ?? INK
  const moduleByKey = new Map<string, string>()
  // The news item's public source, from the SERVER's stamp on the stored section (never from the copy): the reader sees where it
  // was published (wave 159 round QZ, QN — the rung's news is "verified local news", so its source is printed beside it).
  const sourceByKey = new Map<string, string>()
  for (const s of args.storedSections ?? []) {
    const r = s as { section_type?: string; type?: string; title?: string; plan_module?: unknown; provenance?: unknown }
    if (typeof r.plan_module === "string") moduleByKey.set(sectionKey(r.section_type ?? r.type, r.title), r.plan_module)
    const src = (Array.isArray(r.provenance) ? r.provenance : []).map((p) => (p as { sourceUrl?: unknown })?.sourceUrl).find((u): u is string => typeof u === "string" && /^https:\/\//i.test(u))
    if (src) sourceByKey.set(sectionKey(r.section_type ?? r.type, r.title), src)
  }
  const persona = args.recipientPersona ?? null
  const typed = args.sections.filter((s) => (s.content ?? "").trim()).map((s) => ({ s, type: normalizeSectionType(s.section_type), module: moduleByKey.get(sectionKey(s.section_type, s.title)) ?? null }))
  const take = (pred: (x: (typeof typed)[number]) => boolean) => typed.filter(pred)
  const leads = take((x) => x.type === "agent_intro")
  const lead = leads.find((x) => persona && (x.s.target_personas ?? []).includes(persona)) ?? leads.find((x) => !(x.s.target_personas ?? []).length) ?? leads[0] ?? null
  const variant = persona ? ed.thesis.variants.find((v) => v.persona === persona && lead && (lead.s.target_personas ?? []).includes(persona)) ?? null : null
  const thesisTitle = variant?.title ?? ed.thesis.title, thesisAngle = variant?.angle ?? ed.thesis.angle
  // The next step follows the lead the reader actually got: a persona variant carries its own (older records fall back).
  const nextStep = variant?.cta ?? ed.thesis.cta
  const market = take((x) => x.type === "market_update")
  const event = take((x) => x.type === "local_event")
  const news = take((x) => x.type === "local_news")
  const listing = take((x) => x.type === "property_highlight" || x.type === "new_listings")
  const qa = take((x) => x.module === "community_value" || (!x.module && (x.type === "neighborhood_spotlight" || x.type === "mortgage_rates")))
  const explainer = take((x) => x.type === "tips" && x.module !== "community_value")
  const cta = take((x) => x.type === "cta")
  const signoff = take((x) => x.type === "custom")
  const used = new Set([lead, ...market, ...event, ...news, ...listing, ...qa, ...explainer, ...cta, ...signoff].filter(Boolean).map((x) => x!.s.id))
  // A section with no slot of its own takes its place by the planner's rung (section-planner.ts rungIndex — ONE order for the
  // plan and the page); one with no plan module keeps its stored order after them (a stable sort).
  const rest = typed.filter((x) => !used.has(x.s.id) && x.type !== "agent_intro").sort((x, y) => rungIndex(x.module) - rungIndex(y.module))

  const issueLabel = args.issueDate && /^\d{4}-\d{2}-\d{2}/.test(args.issueDate) ? `${MONTHS[Number(args.issueDate.slice(5, 7)) - 1]} ${args.issueDate.slice(0, 4)}` : ""
  const editionLine = ed.edition === "agent" ? [b.agentName, b.brandName].filter(Boolean).join(" · ") : `Brokerage edition · ${b.officeName ?? b.brokerageName ?? b.brandName}`
  const byline = ed.edition === "agent" ? `By ${escapeHtml(b.agentName ?? b.brandName)}` : `From the ${escapeHtml(b.officeName ?? b.brokerageName ?? b.brandName)} team`
  const h2 = (t: string, extra = "") => `<h2 style="margin:0 0 12px 0;font-family:${SERIF};font-size:21px;line-height:1.25;font-weight:700;color:${INK}">${escapeHtml(t)}${extra}</h2>`
  const kicker = (t: string, color = accent) => `<p style="margin:0 0 8px 0;font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;font-weight:700;color:${color}">${escapeHtml(t)}</p>`
  const row = (inner: string, style = "") => `<tr><td class="nl-pad" style="padding:28px 36px;${style}">${inner}</td></tr>`
  const blocks: string[] = []
  const text: string[] = []

  // Masthead + lead story
  const logo = b.logoUrl && /^https:\/\//i.test(b.logoUrl)
    ? `<img src="${escapeHtml(b.logoUrl)}" alt="${escapeHtml(b.brandName)}" height="36" style="display:block;height:36px;width:auto;border:0" />`
    : `<span style="font-family:${SERIF};font-size:22px;font-weight:700;letter-spacing:0.3px;color:${pal.ink}">${escapeHtml(b.brandName)}</span>`
  blocks.push(`<tr><td style="background:${pal.bg};padding:18px 36px" class="nl-pad"><table role="presentation" width="100%" style="border-collapse:collapse"><tr><td class="nl-col" style="vertical-align:middle">${logo}</td><td class="nl-col" style="vertical-align:middle;text-align:right;font-family:${SANS};font-size:12px;line-height:1.4;color:${pal.ink}">${escapeHtml(issueLabel)}${issueLabel ? "<br>" : ""}${escapeHtml(editionLine)}</td></tr></table></td></tr>`)
  if (lead) {
    blocks.push(row(`${kicker(thesisTitle.length > 70 ? "This month" : "This month's story")}<h1 class="nl-h1" style="margin:0 0 12px 0;font-family:${SERIF};font-size:32px;line-height:1.15;font-weight:700;color:${INK}">${escapeHtml((lead.s.title ?? "").trim() || thesisTitle)}</h1><p style="margin:0 0 16px 0;font-family:${SERIF};font-size:18px;line-height:1.45;font-style:italic;color:${MUTED}">${escapeHtml(thesisAngle)}</p><p style="margin:0 0 20px 0;font-family:${SANS};font-size:12px;letter-spacing:0.4px;color:${MUTED};border-top:1px solid ${RULE};padding-top:12px">${byline}</p><div style="font-family:${SANS};font-size:16px;line-height:1.65;color:${INK}">${copyHtml(lead.s.content)}</div>`, "padding-bottom:12px"))
    text.push(`${(lead.s.title ?? thesisTitle).trim()}\n${thesisAngle}\n${byline.replace(/&amp;/g, "&")}\n\n${textOf(lead.s.content)}`)
  }

  // Market pulse band (figures from the RECORD, never from prose) — or the held explainer. The record keeps ISO dates (the
  // machine's form); the reader sees "Dec 9, 2026".
  const p = ed.pulse
  if (p && market.length) {
    const tiles = p.figures.slice(0, 4).map((f) => `<td class="nl-col nl-tile" style="width:25%;vertical-align:top;padding:12px 10px;border-left:3px solid ${accent}"><div style="font-family:${SERIF};font-size:26px;line-height:1.1;font-weight:700;color:${INK}">${escapeHtml(f.value)}</div><div style="font-family:${SANS};font-size:13px;line-height:1.35;font-weight:600;color:${INK};margin-top:4px">${escapeHtml(f.label)}</div><div style="font-family:${SANS};font-size:11px;line-height:1.35;color:${MUTED};margin-top:2px">${escapeHtml(humanDates(f.window))}</div></td>`).join("")
    const extra = p.figures.slice(4).map((f) => `${escapeHtml(f.label)} <strong>${escapeHtml(f.value)}</strong> <span style="color:${MUTED}">(${escapeHtml(humanDates(f.window))})</span>`).join(" · ")
    const stance = p.stance ? `<span style="display:inline-block;margin-left:8px;padding:3px 10px;border-radius:999px;background:#ffffff;border:1px solid ${RULE};font-family:${SANS};font-size:12px;font-weight:600;color:${INK};vertical-align:middle">${escapeHtml(p.stance.label)}</span>` : ""
    const chart = pulseChart(p, accent)
    const unc = p.uncertainty.length ? `<ul style="margin:14px 0 0 0;padding:0 0 0 18px;font-family:${SANS};font-size:12px;line-height:1.5;color:${MUTED}">${p.uncertainty.map((u) => `<li>${escapeHtml(humanDates(u))}</li>`).join("")}</ul>` : ""
    const src = `<p style="margin:12px 0 0 0;font-family:${SANS};font-size:12px;line-height:1.5;color:${MUTED}">Source: ${escapeHtml(p.source)} · as of ${escapeHtml(humanDates(p.asOf))}${p.updatedAt ? ` · updated ${escapeHtml(humanDates(String(p.updatedAt).slice(0, 10)))}` : ""}${p.stance ? ` · market type read from ${escapeHtml(humanDates(p.stance.basis))}` : ""}</p>`
    blocks.push(row(`<div data-rung="market">${kicker("Market pulse")}${h2(p.area, stance)}<table role="presentation" width="100%" style="border-collapse:collapse;background:#ffffff"><tr>${tiles}</tr></table>${extra ? `<p style="margin:10px 0 0 0;font-family:${SANS};font-size:13px;color:${INK}">${extra}</p>` : ""}${chart}${unc}${src}<div style="margin-top:18px;font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${market.map((m) => copyHtml(m.s.content)).join("")}</div></div>`, `background:${BAND};border-top:1px solid ${RULE};border-bottom:1px solid ${RULE}`))
    text.push(`MARKET PULSE — ${p.area}${p.stance ? ` (${p.stance.label})` : ""}\n${p.figures.map((f) => `${f.label}: ${f.value} (${humanDates(f.window)})`).join("\n")}\n${p.uncertainty.map(humanDates).join("\n")}\nSource: ${p.source}, as of ${humanDates(p.asOf)}\n\n${market.map((m) => textOf(m.s.content)).join("\n\n")}`)
  }
  // TOMBSTONE (wave 159 round QZ, lane QN — owner, 2026-12-15: "those sections if nothing is new, then dont show those sections
  // for that market"): a dashed "Held this issue · …" band per held module (and "HELD THIS ISSUE — …" in the text part) was
  // drawn for the READER in the held module's place. SURVIVOR: the module is simply not drawn and the rungs below move up; the
  // reason stays on the staff record (editorial.held — the review notice on the newsletter screen and the send result).

  // THE RUNG (section-planner.ts EDITORIAL_RUNG): market facts → local news → the event → insight (the reader question, then the
  // labeled explainer) → the listing → the next step. Each block says which rung it is (data-rung); an absent rung leaves no slot.
  for (const n of news) {
    const src = sourceByKey.get(sectionKey(n.s.section_type, n.s.title)) ?? null
    const host = src ? src.replace(/^https:\/\//i, "").split("/")[0] : null
    const cite = src && host ? `<p style="margin:6px 0 0 0;font-family:${SANS};font-size:12px;color:${MUTED}">Source: <a href="${escapeHtml(src)}" style="color:${accent}">${escapeHtml(host)}</a></p>` : ""
    blocks.push(row(`<div data-rung="news">${kicker("Local news")}${h2((n.s.title ?? "").trim() || "In the news")}<div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${copyHtml(n.s.content)}</div>${cite}</div>`, `border-top:1px solid ${RULE}`))
    text.push(`LOCAL NEWS — ${(n.s.title ?? "").trim()}\n${textOf(n.s.content)}${src ? `\nSource: ${src}` : ""}`)
  }
  if (ed.event && event.length) {
    const d = dateParts(ed.event.date)
    blocks.push(row(`<div data-rung="event">${kicker("Around town")}<table role="presentation" style="border-collapse:collapse;margin:0 0 10px 0"><tr><td style="width:56px;text-align:center;vertical-align:top;border:1px solid ${RULE};padding:6px 0"><div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:1px;color:${accent}">${escapeHtml(d.mon)}</div><div style="font-family:${SERIF};font-size:24px;font-weight:700;color:${INK};line-height:1.1">${escapeHtml(d.day)}</div></td><td style="vertical-align:top;padding-left:12px"><div style="font-family:${SERIF};font-size:19px;line-height:1.25;font-weight:700;color:${INK}">${escapeHtml(ed.event.title)}</div><div style="font-family:${SANS};font-size:13px;line-height:1.45;color:${MUTED};margin-top:4px">${escapeHtml(d.long)}${ed.event.endDate ? ` to ${escapeHtml(dateParts(ed.event.endDate).long)}` : ""}<br>${escapeHtml(ed.event.place)}</div></td></tr></table><div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${event.map((e) => copyHtml(e.s.content)).join("")}</div><p style="margin:6px 0 0 0;font-family:${SANS};font-size:12px;color:${MUTED}">Source: <a href="${escapeHtml(ed.event.sourceUrl)}" style="color:${accent}">${escapeHtml(ed.event.sourceName)}</a> · details can change; check before you go</p></div>`, `border-top:1px solid ${RULE}`))
    text.push(`AROUND TOWN — ${ed.event.title}\n${d.long}${ed.event.endDate ? ` to ${dateParts(ed.event.endDate).long}` : ""} · ${ed.event.place}\n${event.map((e) => textOf(e.s.content)).join("\n")}\nSource: ${ed.event.sourceName} ${ed.event.sourceUrl}`)
  }
  for (const q of qa) {
    const card = ed.qa
    const label = card?.label ?? "Reader question"
    const pill = card?.source === "public" ? "#eef1f4" : card?.source === "first_party" ? "#f4efe6" : "#eef3ef"
    blocks.push(row(`<div data-rung="insight"><p data-qa-source="${escapeHtml(card?.source ?? "unknown")}" style="margin:0 0 10px 0"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${pill};font-family:${SANS};font-size:12px;font-weight:700;color:${INK}">${escapeHtml(label)}</span></p><h3 style="margin:0 0 10px 0;font-family:${SERIF};font-size:19px;line-height:1.3;color:${INK}">${escapeHtml(card?.question ?? (q.s.title ?? "").trim())}</h3><div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${copyHtml(q.s.content)}</div>${card?.sourceUrl ? `<p style="margin:6px 0 0 0;font-family:${SANS};font-size:12px;color:${MUTED}">Source: <a href="${escapeHtml(card.sourceUrl)}" style="color:${accent}">${escapeHtml(card.sourceUrl.replace(/^https?:\/\//, "").split("/")[0])}</a></p>` : ""}</div>`, `border-top:1px solid ${RULE}`))
    text.push(`${label.toUpperCase()} — ${card?.question ?? (q.s.title ?? "").trim()}\n${textOf(q.s.content)}`)
  }
  for (const x of explainer) {
    // Evergreen education is used deliberately and LABELED as such (DIRECTIVE §7) — never passed off as this month's news.
    blocks.push(row(`<div data-rung="insight" data-evergreen="true" style="border-left:4px solid ${accent};padding:2px 0 2px 18px">${kicker("How it works")}${h2((x.s.title ?? "").trim().replace(/^how it works\s*[:—-]\s*/i, "").replace(/^[a-z]/, (ch) => ch.toUpperCase()) || "How it works")}<div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${copyHtml(x.s.content)}</div><p style="margin:8px 0 0 0;font-family:${SANS};font-size:12px;color:${MUTED}">Background reading: true in any month, not tied to this month's figures.</p></div>`, `border-top:1px solid ${RULE}`))
    text.push(`HOW IT WORKS (background reading, true in any month) — ${(x.s.title ?? "").trim()}\n${textOf(x.s.content)}`)
  }
  if (ed.spotlight && listing.length) {
    const sp = ed.spotlight
    const href = b.origin ? `${b.origin.replace(/\/$/, "")}/listings/${encodeURIComponent(sp.listingId)}` : null
    const visual = sp.photo
      ? `<img class="nl-img" src="${escapeHtml(sp.photo.url)}" alt="${escapeHtml(sp.photo.alt)}" width="248" style="display:block;width:100%;max-width:248px;height:auto;border:0;margin:0 0 6px 0" /><div style="font-family:${SANS};font-size:11px;color:${MUTED};margin:0 0 10px 0">${escapeHtml(sp.photo.credit)}</div>`
      : `<div style="background:${BAND};border:1px solid ${RULE};padding:22px 16px;margin:0 0 10px 0;text-align:center"><div style="font-family:${SERIF};font-size:19px;font-weight:700;color:${INK}">${escapeHtml(sp.address)}</div><div style="font-family:${SANS};font-size:12px;color:${MUTED};margin-top:4px">${escapeHtml(sp.cityLine)}</div></div>`
    const details = `<div style="font-family:${SERIF};font-size:19px;font-weight:700;color:${INK}">${escapeHtml(sp.address)}</div><div style="font-family:${SANS};font-size:13px;color:${MUTED};margin:2px 0 6px 0">${escapeHtml(sp.cityLine)}${sp.specs ? ` · ${escapeHtml(sp.specs)}` : ""}</div><div style="font-family:${SANS};font-size:15px;font-weight:700;color:${INK}">Listed at ${escapeHtml(sp.price)}</div><div style="font-family:${SANS};font-size:14px;line-height:1.6;color:${INK};margin-top:8px">${listing.map((l) => copyHtml(l.s.content)).join("")}</div><p style="margin:6px 0 0 0;font-family:${SANS};font-size:12px;color:${MUTED}">${escapeHtml(sp.representation)}${sp.photoHeld ? ` · ${escapeHtml(sp.photoHeld)}` : ""}</p>${href ? `<p style="margin:8px 0 0 0;font-family:${SANS};font-size:14px"><a href="${escapeHtml(href)}" style="color:${accent};font-weight:700">View the listing for ${escapeHtml(sp.address)}</a></p>` : ""}`
    blocks.push(row(`<div data-rung="listing">${kicker("Property spotlight")}<table role="presentation" width="100%" style="border-collapse:collapse"><tr><td class="nl-col" style="width:46%;vertical-align:top;padding:0 16px 0 0">${visual}</td><td class="nl-col" style="width:54%;vertical-align:top">${details}</td></tr></table></div>`, `border-top:1px solid ${RULE}`))
    text.push(`PROPERTY SPOTLIGHT — ${sp.address}, ${sp.cityLine}\nListed at ${sp.price}${sp.specs ? ` · ${sp.specs}` : ""}\n${listing.map((l) => textOf(l.s.content)).join("\n")}\n${sp.representation}${href ? `\n${href}` : ""}`)
  }
  for (const r of rest) {
    blocks.push(row(`${h2((r.s.title ?? "").trim() || "")}<div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${copyHtml(r.s.content)}</div>`, `border-top:1px solid ${RULE}`))
    text.push(`${(r.s.title ?? "").trim()}\n${textOf(r.s.content)}`)
  }

  // ONE restrained next step: the tracked link when one was minted (a click is counted), otherwise a reply.
  const ctaCopy = cta.find((x) => persona && (x.s.target_personas ?? []).includes(persona)) ?? cta.find((x) => !(x.s.target_personas ?? []).length) ?? cta[0] ?? null
  const qrOk = !!args.qr && /\/api\/qr\/scan\?slug=/.test(args.qr.scanUrl)
  const button = qrOk && form === "email"
    ? `<table role="presentation" style="border-collapse:collapse;margin:16px 0 0 0"><tr><td style="background:${pal.bg};border-radius:4px"><a href="${escapeHtml(args.qr!.scanUrl)}" data-qr-slot="email_link" style="display:inline-block;padding:13px 22px;font-family:${SANS};font-size:15px;font-weight:700;color:${pal.ink};text-decoration:none">${escapeHtml(nextStep.label)}</a></td></tr></table>`
    : `<p style="margin:14px 0 0 0;font-family:${SANS};font-size:15px;font-weight:700;color:${INK}">${escapeHtml(nextStep.label)}${form === "email" ? " — reply to this email" : b.phone ? ` — call ${escapeHtml(b.phone)}` : ""}</p>`
  blocks.push(row(`<div data-rung="cta">${kicker("Your next step")}<div style="font-family:${SANS};font-size:15px;line-height:1.6;color:${INK}">${ctaCopy ? copyHtml(ctaCopy.s.content) : `<p style="margin:0">${escapeHtml(nextStep.outcome)}</p>`}</div>${button}${signoff.map((x) => `<p style="margin:18px 0 0 0;font-family:${SERIF};font-size:15px;font-style:italic;color:${MUTED}">${escapeHtml(textOf(x.s.content))}</p>`).join("")}</div>`, `background:${BAND};border-top:1px solid ${RULE}`))
  text.push(`YOUR NEXT STEP — ${nextStep.label}\n${ctaCopy ? textOf(ctaCopy.s.content) : nextStep.outcome}${qrOk && form === "email" ? `\n${args.qr!.scanUrl}` : ""}${signoff.length ? `\n${signoff.map((x) => textOf(x.s.content)).join("\n")}` : ""}`)

  // The sender's identity card; the print form also carries the legal imprint (the email's is appended at dispatch).
  const who = ed.edition === "agent"
    ? [b.agentName, b.licenseLine, b.brokerageName ?? b.brandName, b.officeName, b.brokerageLicenseLine, b.phone]
    : [b.brokerageName ?? b.brandName, b.officeName, b.brokerageLicenseLine, b.phone]
  const imprint = form === "print"
    ? `<p style="margin:12px 0 0 0;font-family:${SANS};font-size:11px;line-height:1.5;color:${MUTED}">${escapeHtml(b.postalAddress ?? "")}${b.fairHousingShort ? `<br>${escapeHtml(b.fairHousingShort)}` : ""}<br>This is an advertisement. If your home is listed with another brokerage, this is not a solicitation.</p>`
    : ""
  blocks.push(`<tr><td class="nl-pad" style="padding:22px 36px 28px 36px;border-top:3px solid ${pal.bg}"><p style="margin:0;font-family:${SANS};font-size:13px;line-height:1.6;color:${INK}">${who.filter((x): x is string => !!x && !!x.trim()).map((x, i) => (i === 0 ? `<strong>${escapeHtml(x)}</strong>` : escapeHtml(x))).join("<br>")}</p>${imprint}</td></tr>`)
  text.push(who.filter((x): x is string => !!x && !!x.trim()).join("\n") + (form === "print" ? `\n${b.postalAddress ?? ""}${b.fairHousingShort ? `\n${b.fairHousingShort}` : ""}\nThis is an advertisement.` : ""))

  const qrBlock = form === "print" ? newsletterQrBlock(args.qr) : { html: "", text: "" }
  if (qrBlock.html) blocks.push(`<tr><td class="nl-pad" style="padding:0 36px 24px 36px">${qrBlock.html}</td></tr>`)
  const intro = (args.context.campaignBodyHtml ?? "").trim()
  const html = [
    `<div class="nl-issue" data-editorial-thesis="${escapeHtml(ed.thesis.key)}" data-edition="${escapeHtml(ed.edition)}" style="background:${PAPER};padding:24px 0;margin:0">`,
    `<style>@media only screen and (max-width:620px){.nl-wrap{width:100%!important}.nl-col{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;text-align:left!important}.nl-tile{box-sizing:border-box!important;border-left:3px solid ${accent}!important;padding:10px 12px!important;margin-bottom:8px}.nl-img{width:100%!important;max-width:100%!important}.nl-pad{padding-left:20px!important;padding-right:20px!important}.nl-h1{font-size:26px!important}}${form === "print" ? "@page{size:Letter;margin:0.5in}@media print{tr,figure,ul{break-inside:avoid;page-break-inside:avoid}h1,h2,h3{break-after:avoid;page-break-after:avoid}}" : ""}</style>`,
    `<table role="presentation" class="nl-wrap" width="600" align="center" style="width:600px;max-width:600px;margin:0 auto;background:#ffffff;border-collapse:collapse">`,
    intro ? `<tr><td style="padding:0">${intro}</td></tr>` : "",
    ...blocks,
    `</table></div>`,
  ].filter(Boolean).join("\n")
  return {
    subject: (args.context.campaignSubject ?? "").trim() || thesisTitle,
    html,
    text: [text.join("\n\n"), qrBlock.text].filter(Boolean).join("\n\n"),
    rendered_section_ids: args.sections.map((s) => s.id),
  }
}

/** A chart ONLY with a sourced axis label: new listings against homes sold over the SAME window (both counts, both from the
 *  record). Anything less → no chart (never an unlabeled or unsourced picture of a number). */
function pulseChart(p: IssueEditorialRecord["pulse"], accent: string = INK): string {
  if (!p || !p.source.trim()) return ""
  const fresh = p.figures.find((f) => f.key === "new_30d"), sold = p.figures.find((f) => f.key === "sold_30d")
  if (!fresh || !sold || fresh.window !== sold.window) return ""
  const axis = `Homes, ${humanDates(fresh.window)}`
  const max = Math.max(fresh.raw, sold.raw, 1)
  const bar = (label: string, v: number, color: string) => `<tr><td style="width:110px;padding:3px 8px 3px 0;font-family:${SANS};font-size:12px;color:${INK};white-space:nowrap">${escapeHtml(label)}</td><td style="padding:3px 0"><div style="height:14px;width:${Math.max(4, Math.round((v / max) * 100))}%;background:${color}"></div></td><td style="width:44px;padding:3px 0 3px 8px;font-family:${SANS};font-size:12px;font-weight:700;color:${INK};text-align:right">${v}</td></tr>`
  return `<figure data-chart="supply_vs_sales" style="margin:16px 0 0 0"><table role="presentation" width="100%" style="border-collapse:collapse">${bar("New listings", fresh.raw, accent)}${bar("Homes sold", sold.raw, "#9aa1a8")}</table><figcaption style="font-family:${SANS};font-size:11px;color:${MUTED};margin-top:4px"><span data-axis-label>${escapeHtml(axis)}</span> · Source: ${escapeHtml(p.source)}</figcaption></figure>`
}

/**
 * WAVE 155 (lane 155E) — the newsletter's QR slot. Owner: "qr code is missing from remotion, blogs, newsletter, etc."
 * Inside an EMAIL a QR is the wrong form (the reader is already on the device): the email carries the code's tracked
 * scan URL as a CLICKABLE link, so a click is counted on the same code. The PRINT / PDF form carries the QR image at
 * 1 in (96 CSS px) on an opaque white plate — above the 0.8 in minimum (qr-contract.ts QR_PLACEMENT_MINIMUMS). Both
 * sit AFTER the sections and BEFORE the signature / unsubscribe / disclosures assembleEmail() appends downstream, so
 * the slot never covers readable content or a legal disclosure. The URL is always the tracked /api/qr/scan URL.
 */
export interface NewsletterQrSlot {
  form:          "email" | "print"
  scanUrl:       string
  /** Required for the print form (the image); ignored for email. */
  qrCodeDataUrl?: string | null
  caption?:      string | null
}

export function newsletterQrBlock(slot: NewsletterQrSlot | null | undefined): { html: string; text: string } {
  if (!slot || !/\/api\/qr\/scan\?slug=/.test(slot.scanUrl)) return { html: "", text: "" }
  const caption = (slot.caption ?? "").trim() || (slot.form === "email" ? "See what's new near you" : "Scan to see what's new near you")
  const href = escapeHtml(slot.scanUrl)
  if (slot.form === "email") {
    return {
      html: `<p data-qr-slot="email_link" style="margin:24px 0 8px 0"><a href="${href}" style="font-weight:600">${escapeHtml(caption)}</a></p>`,
      text: `${caption}: ${slot.scanUrl}`,
    }
  }
  if (!slot.qrCodeDataUrl) return { html: "", text: "" }
  return {
    html: `<div data-qr-slot="print_footer" style="margin:24px 0 8px 0;display:flex;align-items:center;gap:12px"><div style="background:#ffffff;padding:4px;line-height:0"><img src="${escapeHtml(slot.qrCodeDataUrl)}" width="96" height="96" alt="QR code: ${escapeHtml(caption)}" style="width:1in;height:1in" /></div><div style="font-size:14px;line-height:1.4">${escapeHtml(caption)}</div></div>`,
    text: `${caption}: ${slot.scanUrl}`,
  }
}

// TOMBSTONE: local escapeHtml merged onto lib/format/html.ts escapeHtmlBasic
// (imported above as `escapeHtml`) — §1/§6 SAME BODY census round 3,
// 2026-09-09.

function stripHtml(s: string): string {
  return s.replace(/<\/?[^>]+>/g, "").replace(/\s+\n/g, "\n").trim()
}

// ── The market video's figures ARE the email's (wave 160, pilot B) ──────────────────────────────────────────────────────

/**
 * PURE — the market figures a digest VIDEO may show: the pulse stored on the issue the email is assembled from, the same
 * value strings, area, source and windows, so the two can never disagree. Null = the issue measured nothing (the email
 * prints no band, the video prints no figure). Throws when the issue says it carries a record that cannot be read — the
 * render is refused rather than filled in.
 */
export function videoMarketFigures(content: unknown): { area: string; source: string; asOf: string; figures: Array<{ key: string; label: string; value: string; raw: number; window: string }> } | null {
  const { sections } = parseStoredIssue(content)
  if (editorialRecordMissing(sections)) throw new Error("the issue's market record cannot be read: the video is not rendered")
  const p = editorialFromStoredIssue(sections)?.pulse
  if (!p) return null
  return { area: p.area, source: p.source, asOf: humanDates(p.asOf), figures: p.figures.map((f) => ({ key: f.key, label: f.label, value: f.value, raw: f.raw, window: humanDates(f.window) })) }
}
