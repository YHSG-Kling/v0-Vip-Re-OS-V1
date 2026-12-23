"use server"

// app/actions/tenant-sso.ts — ENTERPRISE SSO (SAML), tenant surface.
//
// Brokerage-tier feature: the brokerage connects its own identity provider
// (Okta, Entra ID, Google Workspace SAML…) so everyone on its email domain
// signs in through the company IdP. Row lifecycle in tenant_sso_connections
// (ONE row per brokerage — brokerage_id UNIQUE):
//
//   pending  — saved; the tenant has not yet PROVEN it controls the e-mail domain (DNS TXT — see below), or registration
//              could not run on this deployment (service key not configured). Routes no login.
//   active   — the domain is proven AND the Supabase Auth Admin API returned a provider id, whose IdP issuer and this
//              deployment's audience are pinned in the proof — NEVER set without all three
//   error    — captured honestly in error_detail; the flagship case is a
//              Supabase project without the SAML add-on (Pro plan + SAML
//              add-on required — the admin endpoints 404/403 there)
//   disabled — turned off by the tenant (Supabase provider delete
//              best-effort); row kept so reconfiguring is one click
//
// DOMAIN PROOF (owner ruling Q3 / addendum DG-03, 2026-12-09 — wave 159, lane Y7B). The platform hosts no tenant domain: a
// tenant proves it controls its own e-mail domain by publishing a one-time TXT value at `_vipagents-sso.<its domain>`; it never
// points the domain at us. This replaces R2C-07's custom-domain proof (lane 159F4), which made a tenant point its website here
// first. The proof, its evidence and its rechecks live in lib/platform/tenant-sso.ts; every check here passes
// productionSsoDnsResolver, the one resolver, and no action accepts a resolver from its caller.
//
// LEGACY (DG-05 / ruling Q5): a connection set up before the proof existed is QUARANTINED — it routes no login, nothing about it
// is deleted, and the admin re-proves it from the same card: publish the record shown, press Verify.
//
// Gates: brokerage-admin types for writes (broker/admin write idiom); plan
// tier gated to Brokerage/Multi-Location (legacy non-canonical tiers fail
// OPEN, same rule as lib/kernel/tier-role-matrix). A demo workspace never gets live SSO. Audited via the tenant
// audit idiom (audit_log insert, entity_type 'tenant_sso_connection').
//
// PLUS one PUBLIC, unauthenticated action — checkSsoDomainAction(email) — for
// the login page: returns ONLY { ssoAvailable: boolean } for an ACTIVE, PROVEN
// connection on the typed email's EXACT domain. It never returns domain
// lists, brokerage names, or error detail — no tenant enumeration surface, and it asks DNS nothing.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { isCanonicalTier, TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
// THE tenant presenter (wave 152, lane 152A): a refused write is said without the database text (logged with a reference).
import { presentTenantError } from "@/lib/errors"

/** Module-private (a "use server" export would be a public endpoint): one refused single-statement write → the contract. */
function ssoRefusal(what: string, raw: unknown, step: string): string {
  return presentTenantError({ what, raw, work: { state: "unchanged" }, context: `tenant-sso.${step}` }).sentence
}
import {
  validateSsoEmailDomain,
  validateMetadataUrl,
  emailDomainOf,
  registerSsoProvider,
  getProviderStatus,
  removeSsoProvider,
  updateSsoProviderDomains,
  getSsoAdminConfig,
  samlAcsUrl,
  samlEntityId,
  SSO_NOT_CONFIGURED_NOTE,
  SAML_NOT_ENABLED_DETAIL,
  SSO_PROOF_UNAVAILABLE,
  productionSsoDnsResolver,
  runSsoDomainCheck,
  beginSsoDomainProof,
  readSsoConnections,
  writeSsoDomainProof,
  identityDomainHeldElsewhere,
  isDemoWorkspace,
  ssoLoginAvailable,
  primaryIsProven,
  provenSsoDomains,
  isStrictSsoSubdomain,
  ssoChallengeRecord,
  type SsoConnectionRow,
  type SsoDomainProof,
} from "@/lib/platform/tenant-sso"

// TENANT ADMIN GATE (kept inline, SSO/security config — deliberately no
// team_lead): 'superadmin' removed — dead as users.user_type (0 live rows);
// broker_owner added — storable seat that owns the brokerage.
const ADMIN_TYPES = new Set(["broker", "broker_owner", "broker_admin", "admin"])

// ── Gating helpers ───────────────────────────────────────────────────────────

/**
 * EVERY TIER. Not a stub — the ruling.
 *
 * OWNER, verbatim: "brokerages can have teams and agents but that is the
 * brokerage tier. when we have the team and solo agent subscription tiers,
 * those subscriptions get the same level of features as brokerages." Read with
 * the seat ruling from the same thread ("these lower plans need to be treated
 * like mini brokerages"), tiers differ by SEAT COUNT, not by feature set. A
 * solo subscription is a brokerage of one and a team is a brokerage of five;
 * both may point their own IdP at their own workspace.
 *
 * ── FLAGGED FOR PRICING, NOT WITHHELD ───────────────────────────────────────
 *
 * SSO is one of the three parity items that carry a REAL per-tenant operating
 * cost rather than a code gate: each connection provisions a SAML provider in
 * the Supabase project (which itself requires the Pro plan + SAML add-on — see
 * the `error` lifecycle state above), and every tenant that turns it on is one
 * more identity integration to support. The owner said "same level of
 * features", so it ships open; the cost is reported so it can be PRICED rather
 * than silently absorbed. Withholding it here would have been this lane
 * quietly overruling the ruling.
 *
 * Kept as a named function rather than deleted so the shape of the decision
 * stays visible — and so restoring a floor is a one-line change if the owner
 * prices it that way.
 */
function tierAllowsSso(tier: string | null | undefined): boolean {
  void tier
  return true
}

const TIER_GATE_ERROR =
  "SSO / SAML is not available on your plan — password and magic-link sign-in stay available."
const DEMO_REFUSAL =
  "This is a demo workspace, so single sign-on can't be connected here. Nothing was changed."
const NO_CONNECTION = "No SSO connection configured"
const QUARANTINE_NOTE =
  "Paused: this connection was set up before domain ownership had to be proven, so it signs no one in until you prove you " +
  "own the domain. Publish the TXT record shown and press Verify."

interface AdminGate {
  ok: true
  userId: string
  brokerageId: string
  tier: string | null
}

async function requireBrokerageAdmin(): Promise<AdminGate | { ok: false; error: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  if (!ADMIN_TYPES.has(ctx.userType ?? "")) return { ok: false, error: "Forbidden — brokerage admin only" }
  const svc = createServiceClient()
  // Tenant configuration (wave 159, 159A4 — Q33): a broker of some offices does not point the whole tenant's sign-in at an
  // identity provider; the owner, or a broker with oversight of every office, does (the one list scope, tenant + write).
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  if (listed.scope.kind !== "tenant" || !listed.scope.canWrite) return { ok: false, error: "Only the tenant owner, or a broker with oversight of every office, can change single sign-on." }
  const { data: brk } = await svc
    .from("brokerages").select("plan_tier")
    .eq("id", ctx.brokerageId).maybeSingle()
  return {
    ok: true,
    userId: ctx.userId,
    brokerageId: ctx.brokerageId,
    tier: (brk as any)?.plan_tier ?? null,
  }
}

async function audit(svc: any, userId: string, action: string, entityId: string, after: Record<string, unknown>) {
  try {
    await sentinelWrite(svc, svc.from("audit_log").insert({
      user_id: userId,
      action,
      entity_type: "tenant_sso_connection",
      entity_id: entityId,
      before: null,
      after,
    }), { table: "audit_log", flow: "tenant_sso_audit", reason: "audit echo of an SSO action that already completed" })
  } catch {
    /* audit is best-effort — never fail the user action on a log write */
  }
}

// ── View types ───────────────────────────────────────────────────────────────

/** Where a connection stands, for the card (each maps to a plain-English label there). */
export type SsoPhase = "proof_needed" | "proven_not_connected" | "connected" | "paused" | "quarantined" | "turned_off" | "error" | "unavailable"

export interface SsoConnectionView {
  id: string
  emailDomain: string
  metadataUrl: string
  providerType: string
  status: string
  /** True once Supabase returned a provider id (the only path to 'active'). */
  providerRegistered: boolean
  errorDetail: string | null
  activatedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  /** The tenant has proven it controls this email domain by its DNS TXT challenge, freshly, with stored evidence.
   *  Until it has, the connection routes no login. */
  domainProven: boolean
  phase: SsoPhase
  /** The record to publish (null when the proof is unavailable on this deployment, or no challenge was issued yet). */
  challenge: { recordName: string; recordValue: string; expiresAt: string; proven: boolean } | null
  /** Set up before proof was required and never proven: routes no login until re-proven. */
  quarantined: boolean
  /** The last DNS check, in words. */
  lastCheck: { at: string; result: string } | null
  /** Subdomains a proven parent approved by name (only these, and the proven domain itself, ever sign in). */
  subdomains: Array<{ domain: string; approved: boolean; approvedAt: string }>
}

export interface SsoPanel {
  tierAllowed: boolean
  tierLabel: string
  canManage: boolean
  /** Service-role key present — provider registration can actually run. */
  adminConfigured: boolean
  /** Honest note shown when registration can't run on this deployment. */
  unconfiguredNote: string | null
  /** False until the owner applies the domain-proof packet (m1404): nothing routes, and the card says why. */
  proofAvailable: boolean
  proofUnavailableNote: string | null
  /** A demo workspace never gets live SSO. */
  demoWorkspace: boolean
  /** SP endpoints for the tenant's IdP setup (null when env is unset). */
  acsUrl: string | null
  entityId: string | null
  connection: SsoConnectionView | null
}

const ROW_COLUMNS =
  "id, brokerage_id, email_domain, provider_type, supabase_sso_provider_id, metadata_url, status, error_detail, created_by, created_at, updated_at, activated_at"

const CHECK_WORDS: Record<string, string> = {
  verified: "Ownership proven — the record was found on your domain's own name servers.",
  not_found: "The record was not found yet on your domain's own name servers.",
  expired: "The previous record expired before it was proven; a new one was issued.",
  lapsed: "Ownership could no longer be confirmed, so sign-in through your provider is paused.",
  ns_changed: "Your domain's name servers changed, so ownership must be proven again with a new record.",
  cname_refused: "The record name is an alias pointing somewhere else; publish the TXT record directly on that name.",
  alias_refused: "This domain is an alias of another host, so its owner cannot be proven here.",
  address_refused: "Your domain's DNS pointed at an address that is not on the public Internet, so it was not asked.",
  lookup_failed: "Your domain's name servers could not be reached at the last check.",
}

/** Never proven, but it once routed logins or holds a provider: the pre-proof legacy shape (DG-05). */
function legacyOf(row: SsoConnectionRow, nowMs: number) {
  const proof = row.proof
  if (!proof || primaryIsProven(proof, row.email_domain, nowMs)) return null
  if (proof.checks.some((c) => c.outcome === "verified")) return null
  if (!(row.status === "active" || row.status === "error" || !!row.supabase_sso_provider_id)) return null
  return { status: row.status || null, provider_id: row.supabase_sso_provider_id, activated_at: row.activated_at, error_detail: row.error_detail }
}

function rowToView(row: SsoConnectionRow, nowMs: number): SsoConnectionView {
  const proof = row.proof
  const proven = !!proof && primaryIsProven(proof, row.email_domain, nowMs)
  const quarantined = !!proof && !proven &&
    ((!!proof.quarantine && !proof.quarantine.released_at) || legacyOf(row, nowMs) !== null)
  const routes = proven && row.status === "active" && provenSsoDomains(row, nowMs, true).includes(row.email_domain)
  const phase: SsoPhase = !proof ? "unavailable"
    : row.status === "disabled" ? "turned_off"
    : quarantined ? "quarantined"
    : routes ? "connected"
    : row.status === "error" ? "error"
    : proof.primary?.status === "lapsed" ? "paused"
    : proven ? "proven_not_connected"
    : "proof_needed"
  const p = proof?.primary && proof.primary.fqdn === row.email_domain ? proof.primary : null
  const record = p ? ssoChallengeRecord(p.fqdn, p.token) : null
  const last = proof?.checks.length ? proof.checks[proof.checks.length - 1] : null
  return {
    id: String(row.id),
    emailDomain: String(row.email_domain),
    metadataUrl: String(row.metadata_url ?? ""),
    providerType: String(row.provider_type ?? "saml"),
    status: String(row.status),
    providerRegistered: !!row.supabase_sso_provider_id,
    errorDetail: row.error_detail ?? null,
    activatedAt: row.activated_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    domainProven: proven,
    phase,
    challenge: p && record ? { recordName: record.name, recordValue: record.value, expiresAt: p.expires_at, proven } : null,
    quarantined,
    lastCheck: last ? { at: last.at, result: CHECK_WORDS[last.outcome] ?? "Checked." } : null,
    subdomains: (proof?.subdomains ?? []).map((s) => ({ domain: s.fqdn, approved: s.status === "verified", approvedAt: s.approved_at })),
  }
}

/** The tenant's own connection with its proof, or a sentence. Absent proof column → SSO_PROOF_UNAVAILABLE. */
async function ownConnection(svc: any, brokerageId: string): Promise<{ ok: true; row: SsoConnectionRow | null } | { ok: false; error: string }> {
  const read = await readSsoConnections(svc, { brokerageId })
  if (!read.ok) return { ok: false, error: read.error }
  if (!read.proofAvailable) return { ok: false, error: SSO_PROOF_UNAVAILABLE }
  return { ok: true, row: read.rows[0] ?? null }
}

type ConnectionResult = { ok: true; connection: SsoConnectionView; message?: string } | { ok: false; error: string }

/**
 * THE ONE PATH TO 'active'. Re-checks the primary domain's TXT challenge against its authoritative name servers through
 * productionSsoDnsResolver (never a caller's resolver), stores the evidence, and:
 *   · no challenge yet (a legacy row, or the first check) → issue one, quarantine a legacy row, route nothing;
 *   · proof lapsed (record gone, name servers changed, alias, too old) → pending, provider detached, route nothing;
 *   · proven → keep the existing link when it is already pinned and answering; adopt the row's own provider when it is the
 *     same IdP (a legacy connection keeps its users' sign-in identities); otherwise register a new one for the PROVEN domains
 *     only. 'active' only with a provider id, the IdP's issuer and this deployment's audience pinned.
 */
async function checkAndConnect(svc: any, gate: AdminGate, row: SsoConnectionRow, nowMs: number, why: string): Promise<ConnectionResult> {
  let proof: SsoDomainProof = row.proof!
  const patch: Record<string, unknown> = {}

  if (!proof.primary || proof.primary.fqdn !== row.email_domain) {
    const legacy = legacyOf(row, nowMs)
    proof = beginSsoDomainProof(proof, row.email_domain, legacy, nowMs)
    Object.assign(patch, { status: "pending", activated_at: null, error_detail: legacy ? QUARANTINE_NOTE : null })
    const w = await writeSsoDomainProof(svc, { connectionId: row.id, brokerageId: gate.brokerageId, proof, patch, expectUpdatedAt: row.updated_at, nowMs })
    if (!w.ok) return { ok: false, error: w.error }
    await audit(svc, gate.userId, legacy ? "sso_connection_quarantined" : "sso_domain_challenge_issued", row.id, {
      brokerage_id: gate.brokerageId, email_domain: row.email_domain, record_name: ssoChallengeRecord(row.email_domain, "").name,
      legacy_provider_kept: legacy?.provider_id ?? null, why,
    })
    revalidatePath("/settings/users")
    return { ok: true, connection: rowToView(w.row, nowMs), message: "Publish the TXT record shown, then press Verify." }
  }

  const check = await runSsoDomainCheck(proof, productionSsoDnsResolver, nowMs)
  if (check.outcome === "cooldown" || check.outcome === "no_challenge") {
    return { ok: true, connection: rowToView(row, nowMs), message: check.sentence }
  }
  proof = check.proof
  const last = proof.checks[proof.checks.length - 1]
  const evidence = { outcome: check.outcome, record_name: last?.record_name, zone: last?.zone, authoritative_ns: last?.authoritative_ns, served_by: last?.served_by, matched: last?.matched }
  const proven = primaryIsProven(proof, row.email_domain, nowMs)
  let message = check.sentence

  if (!proven) {
    // Routes nothing. A connection that WAS routing (a lapse, a change of control) is detached; a legacy provider that never
    // routed through a proof is kept for adoption once the domain is proven.
    const legacy = legacyOf(row, nowMs)
    if (row.supabase_sso_provider_id && !legacy) await removeSsoProvider(row.supabase_sso_provider_id)
    Object.assign(patch, {
      status: row.status === "disabled" ? "disabled" : "pending", activated_at: null,
      ...(row.supabase_sso_provider_id && !legacy ? { supabase_sso_provider_id: null } : {}),
      error_detail: legacy ? QUARANTINE_NOTE : check.outcome === "not_found" || check.outcome === "lookup_failed" ? row.error_detail : check.sentence,
    })
  } else {
    const held = await identityDomainHeldElsewhere(svc, gate.brokerageId, row.email_domain, nowMs)
    if (held.error || held.held) {
      return { ok: false, error: held.error ?? "That email domain is already connected to another workspace." }
    }
    const audience = samlEntityId()
    const pin = proof.primary!.registered
    const provider = row.supabase_sso_provider_id
    const domains = provenSsoDomains({ ...row, proof }, nowMs)
    const status = pin && provider && pin.provider_id === provider && row.status === "active" ? await getProviderStatus(provider) : null
    if (!audience) {
      Object.assign(patch, { status: "pending", activated_at: null, error_detail: SSO_NOT_CONFIGURED_NOTE })
    } else if (status && ((status.configured && status.ok && pin!.sp_entity_id === audience) || !status.configured)) {
      // Already connected and answering (or this deployment cannot ask the backend): the proof is refreshed, nothing else changes.
    } else if (status && status.configured && !status.ok) {
      Object.assign(patch, { status: "error", error_detail: status.samlNotEnabled ? SAML_NOT_ENABLED_DETAIL : status.error })
    } else {
      // (Re)link: adopt the row's own provider when it still answers for the same IdP; else register a fresh one.
      let linked: { providerId: string; idpEntityId: string } | null = null
      let failure: string | null = null
      let unconfigured = false
      if (provider) {
        const s = await getProviderStatus(provider)
        const sameIdp = s.configured && s.ok && !!s.idpEntityId && (!s.metadataUrl || s.metadataUrl === row.metadata_url)
        if (sameIdp && s.configured && s.ok) {
          const put = await updateSsoProviderDomains(provider, domains)
          if (put.ok) linked = { providerId: provider, idpEntityId: s.idpEntityId! }
        }
        if (!linked) await removeSsoProvider(provider)
      }
      if (!linked) {
        const r = await registerSsoProvider({ metadataUrl: String(row.metadata_url ?? ""), emailDomain: row.email_domain, domains })
        if (!r.configured) unconfigured = true
        else if (!r.ok) failure = r.samlNotEnabled ? SAML_NOT_ENABLED_DETAIL : r.error
        else if (!r.idpEntityId) {
          await removeSsoProvider(r.providerId)
          failure = "The identity provider's metadata did not name its entity ID, so its sign-ins could not be checked — the connection was not activated."
        } else linked = { providerId: r.providerId, idpEntityId: r.idpEntityId }
      }
      if (linked) {
        proof = {
          ...proof,
          primary: { ...proof.primary!, registered: { provider_id: linked.providerId, idp_entity_id: linked.idpEntityId, sp_entity_id: audience, at: new Date(nowMs).toISOString() } },
          subdomains: proof.subdomains.map((s) => (s.status === "verified" && domains.includes(s.fqdn) ? { ...s, registered_provider_id: linked!.providerId } : s)),
          quarantine: proof.quarantine && !proof.quarantine.released_at ? { ...proof.quarantine, released_at: new Date(nowMs).toISOString() } : proof.quarantine,
        }
        Object.assign(patch, { status: "active", supabase_sso_provider_id: linked.providerId, error_detail: null, activated_at: row.activated_at && row.status === "active" ? row.activated_at : new Date(nowMs).toISOString() })
        message = "Domain ownership is proven and single sign-on is connected."
      } else if (unconfigured) {
        Object.assign(patch, { status: "pending", supabase_sso_provider_id: null, activated_at: null, error_detail: null })
      } else {
        Object.assign(patch, { status: "error", supabase_sso_provider_id: null, activated_at: null, error_detail: failure })
      }
    }
  }

  const w = await writeSsoDomainProof(svc, { connectionId: row.id, brokerageId: gate.brokerageId, proof, patch, expectUpdatedAt: row.updated_at, nowMs })
  if (!w.ok) {
    // A provider registered for a write that did not land would route logins nobody recorded: take it back.
    const registered = patch.supabase_sso_provider_id
    if (typeof registered === "string" && registered !== row.supabase_sso_provider_id) await removeSsoProvider(registered)
    return { ok: false, error: w.error }
  }
  await audit(svc, gate.userId, "sso_domain_checked", row.id, {
    brokerage_id: gate.brokerageId, email_domain: row.email_domain, why, ...evidence,
    status: w.row.status, provider_registered: !!w.row.supabase_sso_provider_id, domain_proven: proven,
  })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(w.row, nowMs), message }
}

// ── READ: the settings-card panel ────────────────────────────────────────────

export async function getSsoPanel(): Promise<
  { ok: true; panel: SsoPanel } | { ok: false; error: string }
> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()

  // WAVE 159 (lane 159A4, §7.2). This read had NO seat test: every member of the tenant — an agent, a vendor seat, a
  // contact seat — read the tenant's identity-provider configuration (metadata URL, email domain, the provider's error
  // detail) through the service client. SSO is TENANT configuration (Q33: tenant-level for the authorized admin): the
  // connection is now returned only to a tenant-wide seat (the owner, a broker with oversight of every office, the
  // compliance reviewer — lib/auth/agent-work-oversight.ts), and managing it to one of those that may write. Everyone else
  // gets the plan facts and no connection. A refused scope read refuses.
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  const readsConnection = listed.scope.kind === "tenant"
  const canManage = readsConnection && listed.scope.canWrite && ADMIN_TYPES.has(ctx.userType ?? "")

  const [{ data: brk, error: brkErr }, connRead] = await Promise.all([
    svc.from("brokerages").select("plan_tier, is_demo").eq("id", ctx.brokerageId).maybeSingle(),
    readsConnection
      ? readSsoConnections(svc, { brokerageId: ctx.brokerageId })
      : Promise.resolve({ ok: true as const, rows: [] as SsoConnectionRow[], proofAvailable: true }),
  ])
  if (brkErr || !connRead.ok) return { ok: false, error: "Your sign-in settings could not be read." }
  const row = connRead.rows[0] ?? null

  const tier = (brk as any)?.plan_tier ?? null
  const configured = getSsoAdminConfig().configured
  return {
    ok: true,
    panel: {
      tierAllowed: tierAllowsSso(tier),
      tierLabel: isCanonicalTier(tier) ? TIER_LABELS[tier] : "your current",
      canManage,
      adminConfigured: configured,
      unconfiguredNote: configured ? null : SSO_NOT_CONFIGURED_NOTE,
      proofAvailable: connRead.proofAvailable,
      proofUnavailableNote: connRead.proofAvailable ? null : SSO_PROOF_UNAVAILABLE,
      demoWorkspace: (brk as any)?.is_demo === true,
      acsUrl: samlAcsUrl(),
      entityId: samlEntityId(),
      connection: row ? rowToView(row, Date.now()) : null,
    },
  }
}

// ── CONFIGURE (create or reconfigure) ────────────────────────────────────────

export async function configureSsoAction(rawEmailDomain: string, rawMetadataUrl: string): Promise<ConnectionResult> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!tierAllowsSso(gate.tier)) return { ok: false, error: TIER_GATE_ERROR }

  const domainCheck = validateSsoEmailDomain(rawEmailDomain)
  if (!domainCheck.ok) return { ok: false, error: domainCheck.error }
  const urlCheck = validateMetadataUrl(rawMetadataUrl)
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error }
  const emailDomain = domainCheck.domain
  const metadataUrl = urlCheck.url
  const nowMs = Date.now()

  const svc = createServiceClient()
  if ((await isDemoWorkspace(svc, gate.brokerageId)) !== false) return { ok: false, error: DEMO_REFUSAL }
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own

  // One tenant per identity domain: refused when another workspace holds it PROVEN, or holds it as a subdomain its proven
  // parent approved. An unproven claim elsewhere does not block (whoever proves first holds it — owner packet m1404).
  const held = await identityDomainHeldElsewhere(svc, gate.brokerageId, emailDomain, nowMs)
  if (held.error) return { ok: false, error: held.error }
  if (held.held) return { ok: false, error: "That email domain is already connected to another workspace." }

  const existing = own.row
  let row: SsoConnectionRow
  if (existing) {
    const domainChanged = existing.email_domain !== emailDomain
    const idpChanged = (existing.metadata_url ?? "") !== metadataUrl
    if (!domainChanged && !idpChanged && existing.status === "active" && primaryIsProven(existing.proof!, emailDomain, nowMs)) {
      return { ok: true, connection: rowToView(existing, nowMs), message: "Nothing changed — single sign-on is already connected for this domain." }
    }
    // A new domain or a new IdP never inherits the old link: detach it (best-effort) and unpin, so the next link is made only
    // after a LIVE DNS check (checkAndConnect).
    if ((domainChanged || idpChanged) && existing.supabase_sso_provider_id) await removeSsoProvider(existing.supabase_sso_provider_id)
    let proof = beginSsoDomainProof(existing.proof!, emailDomain, legacyOf(existing, nowMs), nowMs)
    if ((domainChanged || idpChanged) && proof.primary) proof = { ...proof, primary: { ...proof.primary, registered: null } }
    const w = await writeSsoDomainProof(svc, {
      connectionId: existing.id, brokerageId: gate.brokerageId, proof, nowMs, expectUpdatedAt: existing.updated_at,
      patch: {
        email_domain: emailDomain, metadata_url: metadataUrl, provider_type: "saml", status: "pending", activated_at: null,
        error_detail: proof.quarantine && !proof.quarantine.released_at ? QUARANTINE_NOTE : null,
        ...(domainChanged || idpChanged ? { supabase_sso_provider_id: null } : {}),
      },
    })
    if (!w.ok) return { ok: false, error: w.error }
    row = w.row
  } else {
    const { data, error } = await svc.from("tenant_sso_connections")
      .insert({
        brokerage_id: gate.brokerageId,
        email_domain: emailDomain,
        metadata_url: metadataUrl,
        provider_type: "saml",
        status: "pending",
        created_by: gate.userId,
      })
      .select(ROW_COLUMNS).single()
    if (error) {
      if ((error as any).code === "23505") {
        return { ok: false, error: "That email domain is already connected to another workspace." }
      }
      return { ok: false, error: ssoRefusal("Your single sign-on settings couldn't be saved", error, "configure.insert") }
    }
    const fresh: SsoConnectionRow = { ...(data as any), proof: { v: 1, primary: null, subdomains: [], quarantine: null, checks: [] } }
    const w = await writeSsoDomainProof(svc, {
      connectionId: fresh.id, brokerageId: gate.brokerageId, nowMs, expectUpdatedAt: fresh.updated_at,
      proof: beginSsoDomainProof(fresh.proof!, emailDomain, null, nowMs),
    })
    if (!w.ok) return { ok: false, error: w.error }
    row = w.row
  }

  // Still proven for this exact name (same domain, unexpired good check): re-link now, after a live DNS check.
  if (row.proof?.primary?.status === "verified") return checkAndConnect(svc, gate, row, nowMs, "configure")

  await audit(svc, gate.userId, "sso_connection_configured", String(row.id), {
    brokerage_id: gate.brokerageId, email_domain: emailDomain, status: row.status, domain_proven: false, provider_registered: false,
    record_name: ssoChallengeRecord(emailDomain, "").name,
  })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(row, nowMs), message: "Saved. Publish the TXT record shown at your DNS provider, then press Verify." }
}

// ── VERIFY (prove the domain by its DNS TXT record) ──────────────────────────

export async function verifySsoDomainAction(): Promise<ConnectionResult> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!tierAllowsSso(gate.tier)) return { ok: false, error: TIER_GATE_ERROR }
  const svc = createServiceClient()
  if ((await isDemoWorkspace(svc, gate.brokerageId)) !== false) return { ok: false, error: DEMO_REFUSAL }
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own
  if (!own.row) return { ok: false, error: NO_CONNECTION }
  if (own.row.status === "disabled") return { ok: false, error: "Single sign-on is turned off. Save your settings again to turn it back on." }
  return checkAndConnect(svc, gate, own.row, Date.now(), "verify")
}

// ── CHECK STATUS (the proof, then the provider) ──────────────────────────────

export async function checkSsoStatusAction(): Promise<ConnectionResult> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate

  const svc = createServiceClient()
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own
  if (!own.row) return { ok: false, error: NO_CONNECTION }
  if (own.row.status === "disabled") return { ok: true, connection: rowToView(own.row, Date.now()) }
  // A plan without SSO may still look at its connection, but a check (which can link a proven domain) is the plan's feature.
  if (!tierAllowsSso(gate.tier)) return { ok: true, connection: rowToView(own.row, Date.now()), message: TIER_GATE_ERROR }
  // DG-05: a status check never re-activates a connection by itself. Re-reading the provider is not proof; the one path to
  // 'active' re-checks the domain first (and a demo workspace never reaches it).
  if ((await isDemoWorkspace(svc, gate.brokerageId)) !== false) return { ok: false, error: DEMO_REFUSAL }
  return checkAndConnect(svc, gate, own.row, Date.now(), "status")
}

// ── SUBDOMAINS (a proven parent approves each one by name) ──────────────────

export async function approveSsoSubdomainAction(rawSubdomain: string): Promise<ConnectionResult> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!tierAllowsSso(gate.tier)) return { ok: false, error: TIER_GATE_ERROR }
  const v = validateSsoEmailDomain(rawSubdomain)
  if (!v.ok) return { ok: false, error: v.error }
  const nowMs = Date.now()
  const svc = createServiceClient()
  if ((await isDemoWorkspace(svc, gate.brokerageId)) !== false) return { ok: false, error: DEMO_REFUSAL }
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own
  const row = own.row
  if (!row) return { ok: false, error: NO_CONNECTION }
  if (!row.proof || !primaryIsProven(row.proof, row.email_domain, nowMs)) {
    return { ok: false, error: `Prove you own ${row.email_domain} first — only a proven domain can approve its subdomains.` }
  }
  if (!isStrictSsoSubdomain(v.domain, row.email_domain)) {
    return { ok: false, error: `${v.domain} is not a subdomain of ${row.email_domain}. Only names under your proven domain can be approved.` }
  }
  const held = await identityDomainHeldElsewhere(svc, gate.brokerageId, v.domain, nowMs)
  if (held.error) return { ok: false, error: held.error }
  if (held.held) return { ok: false, error: "That subdomain is already connected to another workspace." }
  const proof = row.proof
  if (proof.subdomains.some((s) => s.fqdn === v.domain && s.status === "verified")) {
    return { ok: true, connection: rowToView(row, nowMs), message: `${v.domain} is already approved.` }
  }
  let next: SsoDomainProof = {
    ...proof,
    subdomains: [...proof.subdomains.filter((s) => s.fqdn !== v.domain),
      { fqdn: v.domain, status: "verified", approved_by: gate.userId, approved_at: new Date(nowMs).toISOString(), registered_provider_id: null }],
  }
  let message = `${v.domain} is approved.`
  const provider = row.supabase_sso_provider_id
  if (row.status === "active" && provider) {
    const put = await updateSsoProviderDomains(provider, provenSsoDomains({ ...row, proof: next }, nowMs))
    if (put.ok) next = { ...next, subdomains: next.subdomains.map((s) => (s.fqdn === v.domain ? { ...s, registered_provider_id: provider } : s)) }
    else message = `${v.domain} is approved, but your identity provider link could not be updated just now; it signs in once Verify succeeds.`
  }
  const w = await writeSsoDomainProof(svc, { connectionId: row.id, brokerageId: gate.brokerageId, proof: next, nowMs, expectUpdatedAt: row.updated_at })
  if (!w.ok) return { ok: false, error: w.error }
  await audit(svc, gate.userId, "sso_subdomain_approved", row.id, { brokerage_id: gate.brokerageId, parent: row.email_domain, subdomain: v.domain })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(w.row, nowMs), message }
}

export async function revokeSsoSubdomainAction(rawSubdomain: string): Promise<ConnectionResult> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  const v = validateSsoEmailDomain(rawSubdomain)
  if (!v.ok) return { ok: false, error: v.error }
  const nowMs = Date.now()
  const svc = createServiceClient()
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own
  const row = own.row
  if (!row) return { ok: false, error: NO_CONNECTION }
  const proof = row.proof
  if (!proof || !proof.subdomains.some((s) => s.fqdn === v.domain && s.status === "verified")) {
    return { ok: false, error: `${v.domain} is not an approved subdomain.` }
  }
  // Revoked in the record FIRST (sign-in through it stops at once), then the provider's routed list is narrowed.
  const next: SsoDomainProof = { ...proof, subdomains: proof.subdomains.map((s) => (s.fqdn === v.domain ? { ...s, status: "revoked" as const, registered_provider_id: null } : s)) }
  const w = await writeSsoDomainProof(svc, { connectionId: row.id, brokerageId: gate.brokerageId, proof: next, nowMs, expectUpdatedAt: row.updated_at })
  if (!w.ok) return { ok: false, error: w.error }
  if (row.status === "active" && row.supabase_sso_provider_id) await updateSsoProviderDomains(row.supabase_sso_provider_id, provenSsoDomains(w.row, nowMs))
  await audit(svc, gate.userId, "sso_subdomain_revoked", row.id, { brokerage_id: gate.brokerageId, parent: row.email_domain, subdomain: v.domain })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(w.row, nowMs), message: `${v.domain} no longer signs in through your identity provider.` }
}

// ── DISABLE ──────────────────────────────────────────────────────────────────

export async function disableSsoAction(): Promise<ConnectionResult> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate

  const svc = createServiceClient()
  const own = await ownConnection(svc, gate.brokerageId)
  if (!own.ok) return own
  const existing = own.row
  if (!existing) return { ok: false, error: NO_CONNECTION }

  // Supabase provider delete is best-effort — the row goes 'disabled' either
  // way so the login page stops offering SSO for the domain immediately.
  const providerId = existing.supabase_sso_provider_id
  let detachError: string | null = null
  if (providerId) {
    const removal = await removeSsoProvider(providerId)
    if (removal.configured && !removal.ok) {
      detachError = removal.error
      console.error(`[tenant-sso] turning off: the identity-provider link ${providerId} was not removed: ${removal.error}`)
    }
  }

  const { data: updated, error } = await svc.from("tenant_sso_connections")
    .update({
      status: "disabled",
      supabase_sso_provider_id: null,
      error_detail: detachError ? "Turned off here. Removing the identity-provider link did not finish; nobody can sign in through it from this workspace, and the platform operator has been told in the log." : null,
      activated_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id).eq("brokerage_id", gate.brokerageId)
    .select(ROW_COLUMNS)
  if (error) return { ok: false, error: ssoRefusal("Single sign-on couldn't be turned off", error, "disable") }
  if (!Array.isArray(updated) || updated.length !== 1) return { ok: false, error: "Single sign-on couldn't be turned off just now — nothing was changed. Reload and try again." }

  await audit(svc, gate.userId, "sso_connection_disabled", existing.id, {
    brokerage_id: gate.brokerageId,
    email_domain: existing.email_domain,
    provider_detached: !detachError,
  })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView({ ...(updated[0] as any), proof: existing.proof }, Date.now()) }
}

// ── PUBLIC: does this email's domain have SSO? (login page) ──────────────────

/**
 * UNAUTHENTICATED by design — the login page calls it before any session
 * exists. Returns ONLY a boolean for an ACTIVE connection whose proof is fresh, on the email's
 * EXACT domain (a sibling subdomain nobody approved is "no"; a demo workspace is "no"): no domain lists, no brokerage
 * identity, no status detail — nothing that enumerates tenants. It never asks DNS. Every failure path is a quiet `false`.
 */
export async function checkSsoDomainAction(email: string): Promise<{ ssoAvailable: boolean; throttled?: boolean }> {
  try {
    // Wave 159 round Y review (A9): unauthenticated and unthrottled, this answered "is this domain an SSO customer" to any
    // caller, as fast as they could ask (a tenant-enumeration oracle). Now bounded per caller by the platform's one public-door
    // limiter; a throttled or unlimitable caller gets the quiet "no" plus `throttled`, and the login page falls back to password.
    try {
      const { checkPublicRateLimit, publicCallerIp } = await import("@/lib/security/public-rate-limit")
      const verdict = checkPublicRateLimit("sso-domain-check", await publicCallerIp(), { limit: 20, windowMs: 60_000 })
      if (!verdict.allowed) return { ssoAvailable: false, throttled: true }
    } catch {
      return { ssoAvailable: false, throttled: true }
    }
    if (!emailDomainOf(email)) return { ssoAvailable: false }
    const svc = createServiceClient()
    return { ssoAvailable: await ssoLoginAvailable(svc, email, Date.now()) }
  } catch {
    return { ssoAvailable: false }
  }
}
