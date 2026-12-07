"use server"

// app/actions/tenant-sso.ts — ENTERPRISE SSO (SAML), tenant surface.
//
// Brokerage-tier feature: the brokerage connects its own identity provider
// (Okta, Entra ID, Google Workspace SAML…) so everyone on its email domain
// signs in through the company IdP. Row lifecycle in tenant_sso_connections
// (ONE row per brokerage — brokerage_id UNIQUE; email_domain globally UNIQUE):
//
//   pending  — row created/validated; provider not yet registered with
//              Supabase (e.g. service key not configured on this deployment)
//   active   — the Supabase Auth Admin API returned a provider id
//              (supabase_sso_provider_id set, activated_at stamped) — NEVER
//              set without that id
//   error    — captured honestly in error_detail; the flagship case is a
//              Supabase project without the SAML add-on (Pro plan + SAML
//              add-on required — the admin endpoints 404/403 there)
//   disabled — turned off by the tenant (Supabase provider delete
//              best-effort); row kept so reconfiguring is one click
//
// Gates: brokerage-admin types for writes (broker/admin write idiom); plan
// tier gated to Brokerage/Multi-Location (legacy non-canonical tiers fail
// OPEN, same rule as lib/kernel/tier-role-matrix). Audited via the tenant
// audit idiom (audit_log insert, entity_type 'tenant_sso_connection').
//
// PLUS one PUBLIC, unauthenticated action — checkSsoDomainAction(email) — for
// the login page: returns ONLY { ssoAvailable: boolean } for an ACTIVE
// connection matching the typed email's domain. It never returns domain
// lists, brokerage names, or error detail — no tenant enumeration surface.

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
  getSsoAdminConfig,
  samlAcsUrl,
  samlEntityId,
  SSO_NOT_CONFIGURED_NOTE,
  SAML_NOT_ENABLED_DETAIL,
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
  /** R2C-07: the tenant has proven it controls this email domain (an active, verified custom domain of the same name).
   *  Until it has, the connection stays pending and routes no login. */
  domainProven: boolean
}

export interface SsoPanel {
  tierAllowed: boolean
  tierLabel: string
  canManage: boolean
  /** Service-role key present — provider registration can actually run. */
  adminConfigured: boolean
  /** Honest note shown when registration can't run on this deployment. */
  unconfiguredNote: string | null
  /** SP endpoints for the tenant's IdP setup (null when env is unset). */
  acsUrl: string | null
  entityId: string | null
  connection: SsoConnectionView | null
}

const ROW_COLUMNS =
  "id, brokerage_id, email_domain, provider_type, supabase_sso_provider_id, metadata_url, status, error_detail, created_by, created_at, updated_at, activated_at"

/**
 * R2C-07 (wave 159, 159F4) — PROOF THAT THE TENANT CONTROLS THE EMAIL DOMAIN. A tenant could type any corporate domain and, on
 * a deployment with the SAML add-on, have every sign-in from that domain sent to an identity provider it chose. The only record
 * of DNS control this platform keeps is tenant_custom_domains: a row reaches 'active' with verified_at stamped only when the
 * routing layer verified the DNS the tenant set (app/actions/custom-domains.ts). So a connection may register — and route
 * logins — only when this tenant holds an ACTIVE, VERIFIED custom domain that IS the email domain (or its www host, which lives
 * in the same zone). Anything else stays pending and registers nothing. A refused read is "not proven" (fail closed).
 * OWNER-HELD: a dedicated DNS TXT proof for SSO domains (so a tenant need not point its website here first), and whether any
 * other subdomain should count.
 */
async function domainProofFor(svc: any, brokerageId: string, emailDomain: string): Promise<boolean> {
  const d = emailDomain.trim().toLowerCase()
  const { data, error } = await svc.from("tenant_custom_domains")
    .select("domain, status, verified_at").eq("brokerage_id", brokerageId).eq("status", "active")
  if (error || !Array.isArray(data)) return false
  return data.some((r: any) => !!r.verified_at && [d, `www.${d}`].includes(String(r.domain ?? "").trim().toLowerCase()))
}

function rowToView(row: any, domainProven = false): SsoConnectionView {
  return {
    domainProven,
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
  }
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
    svc.from("brokerages").select("plan_tier").eq("id", ctx.brokerageId).maybeSingle(),
    readsConnection
      ? svc.from("tenant_sso_connections").select(ROW_COLUMNS).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (brkErr || connRead.error) return { ok: false, error: "Your sign-in settings could not be read." }
  const row = connRead.data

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
      acsUrl: samlAcsUrl(),
      entityId: samlEntityId(),
      connection: row ? rowToView(row, await domainProofFor(svc, ctx.brokerageId, String((row as any).email_domain ?? ""))) : null,
    },
  }
}

// ── CONFIGURE (create or reconfigure) ────────────────────────────────────────

export async function configureSsoAction(rawEmailDomain: string, rawMetadataUrl: string): Promise<
  { ok: true; connection: SsoConnectionView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!tierAllowsSso(gate.tier)) return { ok: false, error: TIER_GATE_ERROR }

  const domainCheck = validateSsoEmailDomain(rawEmailDomain)
  if (!domainCheck.ok) return { ok: false, error: domainCheck.error }
  const urlCheck = validateMetadataUrl(rawMetadataUrl)
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error }
  const emailDomain = domainCheck.domain
  const metadataUrl = urlCheck.url

  const svc = createServiceClient()

  // email_domain is globally UNIQUE — refuse a domain already claimed by
  // another workspace (one IdP owns one email domain, platform-wide).
  const { data: claimed, error: claimedErr } = await svc.from("tenant_sso_connections")
    .select("id, brokerage_id").eq("email_domain", emailDomain).maybeSingle()
  if (claimedErr) return { ok: false, error: "We could not check whether that email domain is free just now — nothing was saved. Please try again." }
  if (claimed && (claimed as any).brokerage_id !== gate.brokerageId) {
    return { ok: false, error: "That email domain is already connected to another workspace." }
  }

  // brokerage_id is UNIQUE — one connection per brokerage; reconfigure in place.
  const { data: existing } = await svc.from("tenant_sso_connections")
    .select(ROW_COLUMNS).eq("brokerage_id", gate.brokerageId).maybeSingle()

  // Reconfiguring away from an already-registered provider: detach the old
  // one first (best-effort) so Supabase doesn't hold a stale domain claim.
  const oldProviderId = (existing as any)?.supabase_sso_provider_id as string | null | undefined
  if (oldProviderId) {
    await removeSsoProvider(oldProviderId)
  }

  const nowIso = new Date().toISOString()
  let row: any
  if (existing) {
    const { data, error } = await svc.from("tenant_sso_connections")
      .update({
        email_domain: emailDomain,
        metadata_url: metadataUrl,
        provider_type: "saml",
        supabase_sso_provider_id: null,
        status: "pending",
        error_detail: null,
        activated_at: null,
        updated_at: nowIso,
      })
      .eq("id", (existing as any).id)
      .select(ROW_COLUMNS).single()
    if (error) return { ok: false, error: ssoRefusal("Your single sign-on settings couldn't be saved", error, "configure.update") }
    row = data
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
    row = data
  }

  // R2C-07: no proof that this tenant controls the domain → the row stays PENDING and nothing is registered (no login is routed).
  const proven = await domainProofFor(svc, gate.brokerageId, emailDomain)
  if (!proven) {
    await audit(svc, gate.userId, "sso_connection_configured", String(row.id), {
      brokerage_id: gate.brokerageId, email_domain: emailDomain, status: row.status, domain_proven: false, provider_registered: false,
    })
    revalidatePath("/settings/users")
    return { ok: true, connection: rowToView(row, false) }
  }

  // Register with the Supabase Auth Admin API. 'active' ONLY on a returned
  // provider id — a plan without the SAML add-on lands in 'error' with the
  // honest detail, and a deployment without the service key stays 'pending'.
  const result = await registerSsoProvider({ metadataUrl, emailDomain })
  if (!result.configured) {
    // MOCK-SAFE: row stays 'pending'; the panel carries the unconfigured note.
  } else if (result.ok) {
    const { data, error: activateErr } = await svc.from("tenant_sso_connections")
      .update({
        status: "active",
        supabase_sso_provider_id: result.providerId,
        error_detail: null,
        activated_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", row.id).select(ROW_COLUMNS).single()
    // The provider IS registered; a refused stamp leaves the row 'pending' while
    // the panel shows 'active' from the fallback below — say so in the log.
    if (activateErr) console.error(`[tenant-sso] provider ${result.providerId} registered but the connection row was not activated: ${activateErr.message}`)
    row = data ?? { ...row, status: "active", supabase_sso_provider_id: result.providerId }
  } else {
    const detail = result.samlNotEnabled ? SAML_NOT_ENABLED_DETAIL : result.error
    const { data, error: errStampErr } = await svc.from("tenant_sso_connections")
      .update({ status: "error", error_detail: detail, updated_at: nowIso })
      .eq("id", row.id).select(ROW_COLUMNS).single()
    if (errStampErr) console.error(`[tenant-sso] registration failed (${detail}) and the error stamp was refused: ${errStampErr.message}`)
    row = data ?? { ...row, status: "error", error_detail: detail }
  }

  await audit(svc, gate.userId, "sso_connection_configured", String(row.id), {
    brokerage_id: gate.brokerageId,
    email_domain: emailDomain,
    status: row.status,
    admin_configured: result.configured,
    provider_registered: !!row.supabase_sso_provider_id,
    domain_proven: true,
  })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(row, true) }
}

// ── CHECK STATUS (re-read the provider from the Admin API) ───────────────────

export async function checkSsoStatusAction(): Promise<
  { ok: true; connection: SsoConnectionView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate

  const svc = createServiceClient()
  const { data: existing } = await svc.from("tenant_sso_connections")
    .select(ROW_COLUMNS).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (!existing) return { ok: false, error: "No SSO connection configured" }

  const nowIso = new Date().toISOString()
  const providerId = (existing as any).supabase_sso_provider_id as string | null

  // Never registered (pending on an unconfigured deployment, or a prior
  // error) → try registration again; a check-now click is a retry.
  if (!providerId) {
    return configureSsoAction((existing as any).email_domain, (existing as any).metadata_url)
  }

  const result = await getProviderStatus(providerId)
  if (!result.configured) {
    // MOCK-SAFE: no service key — the row honestly stays where it is.
    return { ok: true, connection: rowToView(existing, await domainProofFor(svc, gate.brokerageId, String((existing as any).email_domain ?? ""))) }
  }

  let patch: Record<string, unknown>
  if (result.ok) {
    patch = {
      status: "active",
      error_detail: null,
      activated_at: (existing as any).activated_at ?? nowIso,
      updated_at: nowIso,
    }
  } else {
    patch = {
      status: "error",
      error_detail: result.samlNotEnabled ? SAML_NOT_ENABLED_DETAIL : result.error,
      updated_at: nowIso,
    }
  }

  const { data: updated, error: upErr } = await svc.from("tenant_sso_connections")
    .update(patch).eq("id", (existing as any).id).select(ROW_COLUMNS).single()
  if (upErr) return { ok: false, error: ssoRefusal("The single sign-on status couldn't be updated", upErr, "status.update") }

  if (patch.status !== (existing as any).status) {
    await audit(svc, gate.userId, "sso_connection_status_checked", String((existing as any).id), {
      brokerage_id: gate.brokerageId,
      email_domain: (existing as any).email_domain,
      status: patch.status,
    })
  }
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(updated, await domainProofFor(svc, gate.brokerageId, String((existing as any).email_domain ?? ""))) }
}

// ── DISABLE ──────────────────────────────────────────────────────────────────

export async function disableSsoAction(): Promise<
  { ok: true; connection: SsoConnectionView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate

  const svc = createServiceClient()
  const { data: existing } = await svc.from("tenant_sso_connections")
    .select(ROW_COLUMNS).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (!existing) return { ok: false, error: "No SSO connection configured" }

  // Supabase provider delete is best-effort — the row goes 'disabled' either
  // way so the login page stops offering SSO for the domain immediately.
  const providerId = (existing as any).supabase_sso_provider_id as string | null
  let detachError: string | null = null
  if (providerId) {
    const removal = await removeSsoProvider(providerId)
    if (removal.configured && !removal.ok) detachError = removal.error
  }

  const { data: updated, error } = await svc.from("tenant_sso_connections")
    .update({
      status: "disabled",
      supabase_sso_provider_id: null,
      error_detail: detachError ? `Disabled locally; Supabase provider removal failed: ${detachError}` : null,
      activated_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", (existing as any).id)
    .select(ROW_COLUMNS).single()
  if (error) return { ok: false, error: ssoRefusal("Single sign-on couldn't be turned off", error, "disable") }

  await audit(svc, gate.userId, "sso_connection_disabled", String((existing as any).id), {
    brokerage_id: gate.brokerageId,
    email_domain: (existing as any).email_domain,
    provider_detached: !detachError,
  })
  revalidatePath("/settings/users")
  return { ok: true, connection: rowToView(updated) }
}

// ── PUBLIC: does this email's domain have SSO? (login page) ──────────────────

/**
 * UNAUTHENTICATED by design — the login page calls it before any session
 * exists. Returns ONLY a boolean for an ACTIVE connection on the email's
 * exact domain: no domain lists, no brokerage identity, no status detail —
 * nothing that enumerates tenants. Every failure path is a quiet `false`.
 */
export async function checkSsoDomainAction(email: string): Promise<{ ssoAvailable: boolean }> {
  try {
    const domain = emailDomainOf(email)
    if (!domain) return { ssoAvailable: false }
    const svc = createServiceClient()
    const { data } = await svc.from("tenant_sso_connections")
      .select("id")
      .eq("email_domain", domain)
      .eq("status", "active")
      .maybeSingle()
    return { ssoAvailable: !!data }
  } catch {
    return { ssoAvailable: false }
  }
}
