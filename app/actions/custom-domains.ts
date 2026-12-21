"use server"

// app/actions/custom-domains.ts — WHITE-LABEL CUSTOM DOMAINS, tenant surface.
//
// The tenant's website is ALREADY live at /site/[slug] the moment the tenant exists
// (lib/kernel/tenant-creation.ts tenantWebsitePath; the operating baseline mints the
// slug). A custom domain is OPTIONAL: the tenant connects a domain THEY OWN at THEIR
// DNS provider (owner, wave 141: VIPAgents never sells, registers or hosts domains).
// proxy.ts does the host→slug rewrite once a row is 'active'. Row lifecycle in
// tenant_custom_domains — ONE transition table, lib/platform/custom-domains.ts
// nextCustomDomainStatus (wave 141G):
//
//   pending_dns  — row created; tenant sets DNS (and, when routing is available,
//                  the domain is attached to the project and any challenge
//                  records are stored in verification jsonb)
//   verifying    — a status check ran, domain attached, not yet verified
//   active       — the routing layer verified the domain (verified_at stamped);
//                  the middleware starts serving the tenant site on this host
//   error        — captured honestly: the CODE in verification.error_code, the raw
//                  routing-layer message in error_detail (STAFF evidence); the tenant
//                  sees tenantFacingDomainMessage only
//   removed      — detached (routing delete best-effort); row kept for audit
//
// WAVE 141G — lane B's rule, applied: REQUEST → validate → execute → IMMEDIATE
// post-condition (confirmDomainRowPostCondition re-reads the row under its tenant and
// refuses an inadmissible state — success is never reported past a failed
// post-condition) → emit the kernel event (reportCustomDomainOutcome) → the readers
// pick it up. Every routing-layer call is ledgered (withActionLedger, HUMAN_REQUESTED,
// LAW 5) and gated by mayUseAndAfford (LAW 2). A DNS probe (probeDomainDns) gives the
// tenant IMMEDIATE feedback on every connect and check; it is feedback, never the
// verdict — only the routing layer's verified flag reaches 'active'.
//
// MOCK-SAFE / FAIL-CLOSED: without routing credentials rows stay where they are and
// every response says so ({ routingAvailable: false } + a tenant-safe note) — the
// standard DNS targets are still shown, nothing pretends to verify, nothing goes
// active. The tenant never sees a provider name, an env key or a raw API message
// (wave 141 PROVIDER VISIBILITY ruling).
//
// Gates: tenant principal (resolveWriteContext) for reads; the brokerage-admin class
// DERIVED from the roster for writes (see ADMIN_TYPES); plan tier open on every tier
// (owner ruling, see tierAllowsCustomDomains). Cap: 2 domains per brokerage (apex +
// www is the intended pair). Audited via the tenant audit idiom (audit_log insert,
// entity_type 'tenant_custom_domain').

import { randomBytes, randomUUID } from "node:crypto"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { revalidatePath } from "next/cache"
import { checkPublicRateLimit } from "@/lib/security/public-rate-limit"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { isCanonicalTier, TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { mayUseAndAfford } from "@/lib/billing/billing-access"
import { withActionLedger, type Settlement, type NonActingClaim } from "@/lib/kernel/action-ledger"
import {
  validateCustomDomain,
  platformReservedHosts,
  dnsInstructionsFor,
  dnsProviderGuide,
  DNS_PROVIDERS,
  probeDomainDns,
  nextCustomDomainStatus,
  CONNECT_POST_CONDITION_STATUSES,
  tenantFacingDomainMessage,
  addDomainToProject,
  getDomainStatus,
  removeDomainFromProject,
  getVercelDomainsConfig,
  reportCustomDomainOutcome,
  ROUTING_UNAVAILABLE_TENANT_NOTE, ROUTING_UNAVAILABLE_BEFORE_DOMAIN_NOTE,
  isEmbedOnlyDomainRow,
  embedOriginHost,
  mintDomainOwnershipChallenge,
  proveDomainOwnership,
  settleDomainOwnership,
  readDomainOwnership,
  readDomainGrants,
  ownershipIsLive,
  liveDomainGrant,
  domainProofRecordName,
  domainProofFileUrl,
  domainProofExpectedValue,
  DOMAIN_PROOF_METHODS,
  DOMAIN_GRANT_SCOPES,
  DOMAIN_GRANT_SCOPE_LABELS,
  DOMAIN_GRANT_MAX_MS,
  type DomainProofMethod,
  type DomainGrantScope,
  type DomainGrant,
  type DnsRecordInstruction,
  type VercelVerificationChallenge,
  type VercelDomainResult,
  type DnsProviderGuide,
  type DnsProbe,
  type CustomDomainStatus,
  type CustomDomainSignal,
  isEmbedDomainClaimHandle, mintEmbedDomainClaim, readEmbedDomainClaim,
} from "@/lib/platform/custom-domains"

// TENANT ADMIN GATE — DERIVED from the roster by named subtraction (CLAUDE.md §4:
// never retype a role list). A connected domain is brokerage-level configuration
// with a real per-tenant operating cost (see tierAllowsCustomDomains), so the class
// is the brokerage-books one: the roster minus team_lead (a team is a mini brokerage,
// but the domain is the brokerage's) and minus compliance_officer (reads, never
// configures). Same membership the old literal had; now it cannot drift from the
// roster. TOMBSTONE (wave 141G): the four-name literal that stood here is gone —
// survivor lib/auth/resolve-user-role.ts BROKERAGE_FINANCE_ADMIN_USER_TYPES.
const ADMIN_TYPES: ReadonlySet<string> = BROKERAGE_FINANCE_ADMIN_USER_TYPES
const DOMAIN_CAP = 2
/** Y7A: websites connected for embeds only (no storefront cost) — bounded so a tenant cannot squat the namespace. */
const EMBED_DOMAIN_CAP = 25
const EMBED_ONLY_ROW_ERROR = "This website is connected for website embeds only — manage it in Settings → Website Embeds."

// ── Gating helpers ───────────────────────────────────────────────────────────

/**
 * EVERY TIER. Not a stub — the ruling.
 *
 * OWNER, verbatim: "when we have the team and solo agent subscription tiers,
 * those subscriptions get the same level of features as brokerages." Tiers
 * differ by SEAT COUNT, not by feature set. A solo agent's own storefront is
 * exactly the surface a custom domain is for.
 *
 * ── FLAGGED FOR PRICING, NOT WITHHELD ───────────────────────────────────────
 *
 * Custom domains are one of the three parity items with a REAL per-tenant
 * operating cost rather than a code gate: each active domain is an attachment
 * to the routing project, a DNS/verification loop to support and a certificate
 * to keep issued — and DOMAIN_CAP below means up to two per tenant. Opening it
 * to solo/team multiplies that by the number of tenants on the cheapest plans.
 * It ships open because the owner ruled it open; the cost is reported so it can
 * be PRICED rather than silently absorbed.
 *
 * Kept as a named function rather than deleted so the shape of the decision
 * stays visible — restoring a floor is a one-line change.
 */
function tierAllowsCustomDomains(tier: string | null | undefined): boolean {
  void tier
  return true
}

const TIER_GATE_ERROR =
  "Custom domains are not available on your plan — your site stays live on the platform URL."

interface AdminGate {
  ok: true
  userId: string
  userType: string
  brokerageId: string
  tier: string | null
  siteSlug: string | null
}

async function requireBrokerageAdmin(): Promise<AdminGate | { ok: false; error: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  if (!ADMIN_TYPES.has(ctx.userType ?? "")) return { ok: false, error: "Forbidden — brokerage admin only" }
  const svc = createServiceClient()
  const { data: brk } = await svc
    .from("brokerages").select("plan_tier, slug")
    .eq("id", ctx.brokerageId).maybeSingle()
  return {
    ok: true,
    userId: ctx.userId,
    userType: ctx.userType,
    brokerageId: ctx.brokerageId,
    tier: (brk as any)?.plan_tier ?? null,
    siteSlug: (brk as any)?.slug ?? null,
  }
}

const ENTITLEMENT_ERROR =
  "Your subscription doesn't allow changes right now — your website stays live at its platform address."

/** ENTITLEMENT (LAW 2, mayUseAndAfford): a lapsed / blocked tenant changes nothing. */
async function tenantMayChangeDomains(gate: AdminGate): Promise<boolean> {
  const d = await mayUseAndAfford({ brokerageId: gate.brokerageId, capability: "app.access", actor: { userType: gate.userType } })
  return d.allowed
}

async function audit(svc: any, userId: string, action: string, entityId: string, after: Record<string, unknown>) {
  try {
    await sentinelWrite(svc, svc.from("audit_log").insert({
      user_id: userId,
      action,
      entity_type: "tenant_custom_domain",
      entity_id: entityId,
      before: null,
      after,
    }), { table: "audit_log", flow: "custom_domain_audit", reason: "audit echo of a custom-domain action that already completed" })
  } catch {
    /* audit is best-effort — never fail the user action on a log write */
  }
}

// ── LAW 5 — every routing-layer call leaves a ledger row ─────────────────────

type RoutingCall = { value: VercelDomainResult | null; ok: boolean; outcome: string; error?: string | null; notRun?: RoutingNotRun }

/** Why the routing layer was NOT asked: the ledger answered with a non-acting claim (wave 147, lane 147F). */
type RoutingNotRun = { kind: NonActingClaim["kind"]; error: string | null }

/**
 * The attach / verify / detach calls to the routing layer are consequential (they change
 * what the platform serves on a host the tenant owns) — claim → act → settle on
 * agent_action_ledger with the human who clicked, the row, the reason and the outcome.
 * Provider cost is the platform's (an internal ledger fact; the tenant is never told the
 * provider).
 *
 * WAVE 147 (lane 147F, ruling 11) — THE REFUSAL USED TO READ AS "ROUTING UNAVAILABLE". The
 * replay hook answered every non-acting claim with `{ value: null, ok: true }`, and the caller
 * turned `null` into the `routing_unavailable` signal: a REFUSED claim (the routing layer was
 * never asked) then stored `registered_with_vercel: true` and returned success. The result now
 * carries `notRun` (replay | in_flight | unknown | refused, with the ledger's error) and every
 * caller decides on it explicitly — a refusal is reported, never dressed up as a run.
 */
async function ledgeredRoutingCall(
  ctx: { brokerageId: string; userId: string; action: "tenant.custom_domain.attach" | "tenant.custom_domain.verify" | "tenant.custom_domain.detach"; rowId: string; idempotencyKey: string; detail: Record<string, unknown> },
  run: () => Promise<RoutingCall>,
): Promise<{ value: VercelDomainResult | null; notRun: RoutingNotRun | null }> {
  const res = await withActionLedger<RoutingCall>(
    {
      brokerageId: ctx.brokerageId,
      action: ctx.action,
      actor: { type: "user", userId: ctx.userId },
      subject: { type: "tenant_custom_domain", id: ctx.rowId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: "tenant admin connects, verifies or detaches a domain the tenant owns",
      idempotencyKey: ctx.idempotencyKey,
      riskClass: "LOW_RISK_WRITE",
      systemSource: "custom-domains",
      detail: ctx.detail,
    },
    run,
    {
      settle: (r): Settlement => r.ok
        ? { status: "executed", outcome: r.outcome, provider: "vercel", costUsd: 0 }
        : { status: "failed", outcome: r.outcome, provider: "vercel", costUsd: 0, error: r.error ?? null },
      replay: (claim) => ({ value: null, ok: false, outcome: claim.kind, notRun: { kind: claim.kind, error: claim.kind === "refused" ? claim.error : null } }),
    },
  )
  return { value: res.value, notRun: res.notRun ?? null }
}

/** The tenant-facing sentence for a routing step the ledger did not let run. Never claims the step happened. */
function routingNotRunMessage(step: "connect" | "check", n: RoutingNotRun): string {
  if (n.kind === "in_flight") return `This domain's ${step === "connect" ? "connection" : "check"} is already running — refresh in a moment.`
  if (n.kind === "unknown") return `An earlier ${step === "connect" ? "connection" : "check"} attempt ended in an unknown state — run Check status before trying again.`
  return step === "connect"
    ? "The domain was saved, but its routing step could not be recorded, so it was not attempted — run Check status to finish connecting it."
    : "The check could not be recorded, so it was not run — nothing changed. Try again."
}

/** The routing layer's answer → the state-machine signal + what to store. */
function signalFor(step: "attach" | "check", r: VercelDomainResult | null): { signal: CustomDomainSignal; challenges: VercelVerificationChallenge[] | null; errorCode: string | null; errorDetail: string | null } {
  if (!r || !r.configured) return { signal: "routing_unavailable", challenges: null, errorCode: null, errorDetail: null }
  if (r.ok) {
    return {
      signal: step === "attach" ? (r.verified ? "attach_ok_verified" : "attach_ok_unverified") : (r.verified ? "check_verified" : "check_unverified"),
      challenges: r.challenges, errorCode: null, errorDetail: null,
    }
  }
  return { signal: step === "attach" ? "attach_failed" : "check_failed", challenges: null, errorCode: r.errorCode, errorDetail: r.error }
}

// ── IMMEDIATE POST-CONDITION (wave 141, lane B's rule) ───────────────────────

/**
 * After a connect / verify / detach the row is RE-READ under its tenant and must sit in a
 * status the step admits. A refused read, a vanished row or a foreign status is a FAILED
 * post-condition: the action reports it and never success. (CLAUDE.md §3: a write that
 * resolves is not a write that landed.)
 */
async function confirmDomainRowPostCondition(
  svc: any, brokerageId: string, id: string, admitted: ReadonlySet<string>,
): Promise<{ ok: true; row: any } | { ok: false; error: string }> {
  const { data, error } = await svc.from("tenant_custom_domains")
    .select(ROW_COLUMNS).eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The domain's saved state could not be confirmed — it is not connected yet. Try again." }
  if (!data) return { ok: false, error: "The domain was not saved — nothing is connected. Try again." }
  const status = String((data as any).status)
  if (!admitted.has(status)) {
    return { ok: false, error: `The domain landed in an unexpected state (${status}) — nothing is live. Run Check status, or remove and re-add it.` }
  }
  return { ok: true, row: data }
}

// ── View types ───────────────────────────────────────────────────────────────

interface CustomDomainDnsFeedback {
  /** false = the lookup could not run (fail closed), not "no record". */
  checked: boolean
  matches: boolean
  reason: string
  checkedAt: string
}

export interface CustomDomainView {
  id: string
  domain: string
  status: string
  /** Vercel's standard DNS targets for this host (always shown). */
  dnsRecords: DnsRecordInstruction[]
  /** Extra challenge records the routing layer asked for (live mode only). */
  challenges: VercelVerificationChallenge[]
  /** Tenant-safe sentence for the row's state — never the routing layer's raw message. */
  tenantMessage: string
  /** The last IMMEDIATE DNS probe (feedback, never the verdict); null when none ran yet. */
  dns: CustomDomainDnsFeedback | null
  /** Console-specific instructions for every supported DNS provider (same values, different consoles). */
  providerGuides: DnsProviderGuide[]
  verifiedAt: string | null
  lastCheckedAt: string | null
  createdAt: string | null
  /** users.id of whoever added this domain — tenant_custom_domains.added_by. Never printed (wave 159 QZ, lane QC2). */
  addedBy: string | null
  /** That person's name, read for the panel (null when unknown) — what the card prints instead of an id. */
  addedByName?: string | null
}

export interface CustomDomainsPanel {
  tierAllowed: boolean
  tierLabel: string
  canManage: boolean
  /** CAPABILITY STATUS ONLY (wave 141 ruling): can the platform attach + verify a domain automatically right now. */
  routingAvailable: boolean
  /** Tenant-safe note when routing is unavailable; null otherwise. */
  routingNote: string | null; /** wave 159 R4: the note for a panel with no domain yet (routingNote speaks of records "below") */ routingNoteBeforeDomain: string | null
  cap: number
  siteSlug: string | null
  domains: CustomDomainView[]
}

function dnsFeedback(probe: DnsProbe): CustomDomainDnsFeedback {
  return { checked: probe.checked, matches: probe.matches, reason: probe.reason, checkedAt: probe.checkedAt }
}

function rowToView(row: any): CustomDomainView {
  const verification = (row.verification ?? {}) as { challenges?: unknown; error_code?: unknown; dns?: unknown }
  const challenges = Array.isArray(verification.challenges)
    ? (verification.challenges as VercelVerificationChallenge[])
    : []
  const dnsRaw = verification.dns && typeof verification.dns === "object" ? (verification.dns as Record<string, unknown>) : null
  const dns: CustomDomainDnsFeedback | null = dnsRaw
    ? { checked: dnsRaw.checked === true, matches: dnsRaw.matches === true, reason: String(dnsRaw.reason ?? ""), checkedAt: String(dnsRaw.checkedAt ?? "") }
    : null
  const domain = String(row.domain)
  const status = String(row.status)
  return {
    id: String(row.id),
    domain,
    status,
    dnsRecords: dnsInstructionsFor(domain),
    challenges,
    tenantMessage: tenantFacingDomainMessage(status, typeof verification.error_code === "string" ? verification.error_code : null),
    dns,
    providerGuides: DNS_PROVIDERS.map((p) => dnsProviderGuide(p, domain)),
    verifiedAt: row.verified_at ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
    createdAt: row.created_at ?? null,
    addedBy: row.added_by ?? null,
  }
}

const ROW_COLUMNS = "id, brokerage_id, domain, status, verification, error_detail, created_at, verified_at, last_checked_at, added_by"

// ── READ: the settings-card panel ────────────────────────────────────────────

export async function getCustomDomainsPanel(): Promise<
  { ok: true; panel: CustomDomainsPanel } | { ok: false; error: string }
> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()

  const [{ data: brk, error: bErr }, { data: rows, error: rErr }] = await Promise.all([
    svc.from("brokerages").select("plan_tier, slug").eq("id", ctx.brokerageId).maybeSingle(),
    svc.from("tenant_custom_domains").select(ROW_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).neq("status", "removed")
      .order("created_at", { ascending: true }),
  ])
  // A refused read is said (wave 159 QZ, lane QC2 — CLAUDE.md §3), never shown as "no domain connected".
  if (bErr || rErr) return { ok: false, error: `Your domains could not be read (${(bErr ?? rErr)?.message}) — nothing is shown until they can be.` }
  // Who added each domain, by NAME (the card used to print the first eight characters of a users.id).
  const adders = [...new Set(((rows ?? []) as any[]).map((r) => r.added_by).filter((x): x is string => typeof x === "string"))]
  const adderNames = new Map<string, string>()
  if (adders.length) {
    const { data: us, error: uErr } = await svc.from("users").select("id, first_name, last_name").eq("brokerage_id", ctx.brokerageId).in("id", adders)
    if (!uErr) for (const u of (us ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      const n = [u.first_name, u.last_name].filter(Boolean).join(" ").trim()
      if (n) adderNames.set(u.id, n)
    }
  }

  const tier = (brk as any)?.plan_tier ?? null
  const routing = getVercelDomainsConfig().configured
  return {
    ok: true,
    panel: {
      tierAllowed: tierAllowsCustomDomains(tier),
      tierLabel: isCanonicalTier(tier) ? TIER_LABELS[tier] : "your current",
      canManage: ADMIN_TYPES.has(ctx.userType ?? ""),
      routingAvailable: routing,
      routingNote: routing ? null : ROUTING_UNAVAILABLE_TENANT_NOTE, routingNoteBeforeDomain: routing ? null : ROUTING_UNAVAILABLE_BEFORE_DOMAIN_NOTE,
      cap: DOMAIN_CAP,
      siteSlug: (brk as any)?.slug ?? null,
      // Y7A: a host connected only for website embeds is not a storefront domain — it lives in Settings → Website Embeds.
      domains: ((rows ?? []) as any[]).filter((r) => !isEmbedOnlyDomainRow(r)).map((r) => ({ ...rowToView(r), addedByName: r.added_by ? adderNames.get(r.added_by) ?? null : null })),
    },
  }
}

// ── ADD (connect a domain the tenant owns) ───────────────────────────────────

export async function addCustomDomainAction(rawDomain: string): Promise<
  { ok: true; domain: CustomDomainView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!tierAllowsCustomDomains(gate.tier)) return { ok: false, error: TIER_GATE_ERROR }
  if (!gate.siteSlug) {
    return { ok: false, error: "Your brokerage has no site slug yet — save your branding first so your website is live." }
  }
  if (!(await tenantMayChangeDomains(gate))) return { ok: false, error: ENTITLEMENT_ERROR }

  const validated = validateCustomDomain(rawDomain, platformReservedHosts())
  if (!validated.ok) return { ok: false, error: validated.error }
  const domain = validated.domain

  const svc = createServiceClient()
  const nowIso = new Date().toISOString()

  // Cap: 2 live STOREFRONT rows per brokerage (apex + www is the intended pair). Y7A: a host connected only for website embeds
  // (verification.site_routing === false) is not a storefront domain and does not count. A refused read refuses.
  const { data: liveRows, error: capErr } = await svc.from("tenant_custom_domains")
    .select("id, verification")
    .eq("brokerage_id", gate.brokerageId).neq("status", "removed")
  if (capErr) return { ok: false, error: "Your domains could not be read right now — nothing was connected. Try again." }
  if (((liveRows ?? []) as any[]).filter((r) => !isEmbedOnlyDomainRow(r)).length >= DOMAIN_CAP) {
    return { ok: false, error: `Limit reached — up to ${DOMAIN_CAP} custom domains per brokerage (apex + www). Remove one first.` }
  }

  // domain is globally UNIQUE — revive our own removed row, refuse anyone else's.
  const { data: existing } = await svc.from("tenant_custom_domains")
    .select(ROW_COLUMNS).eq("domain", domain).maybeSingle()
  if (existing && (existing as any).brokerage_id !== gate.brokerageId) {
    return { ok: false, error: "That domain is already connected to another workspace." }
  }
  // Y7A: the tenant's own embed-only row for this host becomes a storefront row — its ownership proof and grants are kept.
  const upgradeEmbedOnly = !!existing && (existing as any).status !== "removed" && isEmbedOnlyDomainRow(existing as any)
  if (existing && (existing as any).status !== "removed" && !upgradeEmbedOnly) {
    return { ok: false, error: "That domain is already connected to your workspace." }
  }

  // connect_requested_at: the idempotency anchor for THIS connect (a revived row is a new connect).
  let row: any
  if (upgradeEmbedOnly) {
    const prior = ((existing as any).verification ?? {}) as Record<string, unknown>
    const { data, error } = await svc.from("tenant_custom_domains")
      .update({ verification: stampedVerification({ ...prior, site_routing: true, challenges: [], connect_requested_at: nowIso }, prior), added_by: gate.userId })
      .eq("id", (existing as any).id).eq("brokerage_id", gate.brokerageId)
      .filter("verification->>rev", verificationRevOf(prior) === null ? "is" : "eq", verificationRevOf(prior) === null ? null : String(verificationRevOf(prior)))
      .select(ROW_COLUMNS).single()
    if (error) return { ok: false, error: "The domain could not be saved — nothing is connected. Try again." }
    row = data
  } else if (existing) {
    const { data, error } = await svc.from("tenant_custom_domains")
      .update({
        status: nextCustomDomainStatus("removed", "revive"),
        verification: { challenges: [], connect_requested_at: nowIso },
        error_detail: null,
        verified_at: null,
        last_checked_at: null,
        added_by: gate.userId,
      })
      .eq("id", (existing as any).id).eq("brokerage_id", gate.brokerageId)
      .select(ROW_COLUMNS).single()
    if (error) return { ok: false, error: "The domain could not be saved — nothing is connected. Try again." }
    row = data
  } else {
    const { data, error } = await svc.from("tenant_custom_domains")
      .insert({
        brokerage_id: gate.brokerageId,
        domain,
        status: "pending_dns",
        verification: { challenges: [], connect_requested_at: nowIso },
        added_by: gate.userId,
      })
      .select(ROW_COLUMNS).single()
    if (error) {
      if ((error as any).code === "23505") {
        return { ok: false, error: "That domain is already connected to another workspace." }
      }
      return { ok: false, error: "The domain could not be saved — nothing is connected. Try again." }
    }
    row = data
  }
  const rowId = String(row.id)

  // IMMEDIATE DNS FEEDBACK — free, read-only, no provider egress. Right after adding, "no
  // record yet" is the expected answer and the reason says so.
  const probe = await probeDomainDns(domain)

  // Attach to the routing project when routing is available (ledgered, LAW 5). Rows stay
  // 'pending_dns' until a verified signal — the state machine is the only promoter.
  const routing = getVercelDomainsConfig().configured
  let attach: VercelDomainResult | null = null
  if (routing) {
    const call = await ledgeredRoutingCall(
      { brokerageId: gate.brokerageId, userId: gate.userId, action: "tenant.custom_domain.attach", rowId, idempotencyKey: `custom_domain.attach:${rowId}:${nowIso}`, detail: { domain, dns_checked: probe.checked, dns_matches: probe.matches } },
      async () => {
        const r = await addDomainToProject(domain)
        return { value: r, ok: r.configured && r.ok, outcome: !r.configured ? "routing_unavailable" : r.ok ? (r.verified ? "attached_verified" : "attached") : (r.errorCode ?? "refused"), error: r.configured && !r.ok ? r.error : null }
      },
    )
    if (call.notRun) {
      // THIS connect cycle was already attached (a duplicate of the same request): the row is left exactly as the
      // first run wrote it and re-read under its tenant. Anything else (refused / in flight / unknown) did NOT ask
      // the routing layer — the row stays pending_dns with nothing claimed about the routing layer (wave 147F).
      if (call.notRun.kind !== "replay") return { ok: false, error: routingNotRunMessage("connect", call.notRun) }
      const replayed = await confirmDomainRowPostCondition(svc, gate.brokerageId, rowId, CONNECT_POST_CONDITION_STATUSES)
      if (!replayed.ok) return replayed
      return { ok: true, domain: rowToView(replayed.row) }
    }
    attach = call.value
  }
  const s = signalFor("attach", attach)
  const nextStatus = nextCustomDomainStatus("pending_dns", s.signal)
  const patch: Record<string, unknown> = {
    status: nextStatus,
    verification: stampedVerification({
      ...((row.verification ?? {}) as Record<string, unknown>),
      challenges: s.challenges ?? [],
      registered_with_vercel: routing && s.signal !== "attach_failed",
      error_code: s.errorCode,
      dns: dnsFeedback(probe),
    }, row.verification),
    error_detail: s.errorDetail,
    last_checked_at: nowIso,
    ...(nextStatus === "active" ? { verified_at: nowIso } : {}),
  }
  const { data: patched, error: patchErr } = await onVerificationRev(svc.from("tenant_custom_domains")
    .update(patch).eq("id", rowId).eq("brokerage_id", gate.brokerageId), row.verification).select("id")
  if (patchErr || !Array.isArray(patched) || patched.length !== 1) {
    return { ok: false, error: "The domain was saved but its routing result was not — run Check status to finish connecting it." }
  }

  // IMMEDIATE POST-CONDITION: the row, re-read under this tenant, in a state a connect admits.
  const post = await confirmDomainRowPostCondition(svc, gate.brokerageId, rowId, CONNECT_POST_CONDITION_STATUSES)
  if (!post.ok) return post
  row = post.row
  const status = String(row.status) as CustomDomainStatus

  // EVENTS — connected (post-condition passed), then verified / error as the result says.
  await reportCustomDomainOutcome({
    brokerageId: gate.brokerageId, domainRowId: rowId, domain,
    outcome: "connected", phase: "add", status, dns: probe, actorUserId: gate.userId, client: svc,
  })
  if (s.signal === "attach_failed") {
    await reportCustomDomainOutcome({
      brokerageId: gate.brokerageId, domainRowId: rowId, domain,
      outcome: "error", phase: "add", status, errorCode: s.errorCode, errorDetail: s.errorDetail,
      actorUserId: gate.userId, client: svc,
    })
  } else if (status === "active") {
    await reportCustomDomainOutcome({
      brokerageId: gate.brokerageId, domainRowId: rowId, domain,
      outcome: "verified", phase: "add", status, dns: probe, actorUserId: gate.userId, client: svc,
    })
  }

  await audit(svc, gate.userId, "custom_domain_added", rowId, {
    brokerage_id: gate.brokerageId,
    domain,
    status,
    routing_available: routing,
    dns_matches: probe.matches,
  })
  revalidatePath("/settings/branding")
  return { ok: true, domain: rowToView(row) }
}

// ── CHECK STATUS (verify) ────────────────────────────────────────────────────

export async function checkCustomDomainStatusAction(id: string): Promise<
  { ok: true; domain: CustomDomainView; routingAvailable: boolean } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate

  const svc = createServiceClient()
  const { data: existing, error: readErr } = await svc.from("tenant_custom_domains")
    .select(ROW_COLUMNS).eq("id", id).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: "The domain could not be read right now — try again." }
  if (!existing) return { ok: false, error: "Domain not found" }
  const current = String((existing as any).status) as CustomDomainStatus
  if (current === "removed") return { ok: false, error: "Domain was removed" }
  // Y7A: an embed-only host is never attached to routing — its check is the ownership check in Website Embeds.
  if (isEmbedOnlyDomainRow(existing as any)) return { ok: false, error: EMBED_ONLY_ROW_ERROR }
  const domain = String((existing as any).domain)
  const nowIso = new Date().toISOString()

  // IMMEDIATE DNS FEEDBACK on every check — the tenant learns whether the record is visible
  // even when routing is unavailable (where only this feedback moves; the status never does).
  const probe = await probeDomainDns(domain)

  const routing = getVercelDomainsConfig().configured
  let result: VercelDomainResult | null = null
  if (routing) {
    // The cycle is ONE check (nowIso): a later "Check status" is a new, legitimate read of the routing layer, so it
    // must run — only the same request arriving twice in the same instant replays. Deliberate, not an oversight.
    const call = await ledgeredRoutingCall(
      { brokerageId: gate.brokerageId, userId: gate.userId, action: "tenant.custom_domain.verify", rowId: id, idempotencyKey: `custom_domain.verify:${id}:${nowIso}`, detail: { domain, from_status: current, dns_checked: probe.checked, dns_matches: probe.matches } },
      async () => {
        let r = await getDomainStatus(domain)
        // Drift heal: registered here but missing on the project (e.g. detached in the
        // routing dashboard) — re-attach once, then report that result.
        if (r.configured && !r.ok && r.errorCode === "not_found") r = await addDomainToProject(domain)
        return { value: r, ok: r.configured && r.ok, outcome: !r.configured ? "routing_unavailable" : r.ok ? (r.verified ? "verified" : "unverified") : (r.errorCode ?? "refused"), error: r.configured && !r.ok ? r.error : null }
      },
    )
    if (call.notRun) {
      // Nothing was asked of the routing layer, so nothing is learned and the row is NOT patched (the previous code
      // patched it as "routing unavailable" and claimed registered_with_vercel) — wave 147F.
      if (call.notRun.kind !== "replay") return { ok: false, error: routingNotRunMessage("check", call.notRun) }
      return { ok: true, domain: rowToView(existing), routingAvailable: routing }
    }
    result = call.value
  }
  const s = signalFor("check", result)
  const nextStatus = nextCustomDomainStatus(current, s.signal)
  const prior = ((existing as any).verification ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {
    status: nextStatus,
    verification: stampedVerification({
      ...prior,
      challenges: s.challenges ?? (Array.isArray(prior.challenges) ? prior.challenges : []),
      registered_with_vercel: s.signal === "check_failed" ? prior.registered_with_vercel === true : (routing || prior.registered_with_vercel === true),
      error_code: s.errorCode,
      dns: dnsFeedback(probe),
    }, prior),
    error_detail: s.errorDetail,
    last_checked_at: nowIso,
    ...(nextStatus === "active" ? { verified_at: (existing as any).verified_at ?? nowIso } : {}),
  }
  const { data: upRows, error: upErr } = await onVerificationRev(svc.from("tenant_custom_domains")
    .update(patch).eq("id", id).eq("brokerage_id", gate.brokerageId), prior).select("id")
  if (upErr) return { ok: false, error: "The check ran but its result could not be saved — try again." }
  if (!Array.isArray(upRows) || upRows.length !== 1) return { ok: false, error: VERIFICATION_CHANGED }

  // IMMEDIATE POST-CONDITION: the row is in exactly the state the machine chose.
  const post = await confirmDomainRowPostCondition(svc, gate.brokerageId, id, new Set([nextStatus]))
  if (!post.ok) return post

  if (nextStatus === "active" && current !== "active") {
    await audit(svc, gate.userId, "custom_domain_verified", id, { brokerage_id: gate.brokerageId, domain })
    await reportCustomDomainOutcome({
      brokerageId: gate.brokerageId, domainRowId: id, domain,
      outcome: "verified", phase: "verify", status: nextStatus, dns: probe, actorUserId: gate.userId, client: svc,
    })
  } else if (nextStatus === "error") {
    // Verification hit an error — feed alert for the human + self-heal ledger + kernel event.
    await reportCustomDomainOutcome({
      brokerageId: gate.brokerageId, domainRowId: id, domain,
      outcome: "error", phase: "verify", status: nextStatus,
      errorCode: s.errorCode, errorDetail: s.errorDetail, dns: probe, actorUserId: gate.userId, client: svc,
    })
  }
  revalidatePath("/settings/branding")
  return { ok: true, domain: rowToView(post.row), routingAvailable: routing }
}

// ── REMOVE (detach) ──────────────────────────────────────────────────────────

export async function removeCustomDomainAction(id: string): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!(await tenantMayChangeDomains(gate))) return { ok: false, error: ENTITLEMENT_ERROR }

  const svc = createServiceClient()
  const { data: existing, error: readErr } = await svc.from("tenant_custom_domains")
    .select(ROW_COLUMNS).eq("id", id).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: "The domain could not be read right now — try again." }
  if (!existing) return { ok: false, error: "Domain not found" }
  if (isEmbedOnlyDomainRow(existing as any)) return { ok: false, error: EMBED_ONLY_ROW_ERROR }
  const current = String((existing as any).status) as CustomDomainStatus
  const domain = String((existing as any).domain)
  const connectKey =String(((existing as any).verification ?? {}).connect_requested_at ?? (existing as any).created_at ?? "")

  // Routing detach is best-effort and ledgered — the row goes to 'removed' either way so
  // the middleware stops serving the host immediately.
  const detach = await withActionLedger<{ configured: boolean; ok: boolean; error: string | null }>(
    {
      brokerageId: gate.brokerageId,
      action: "tenant.custom_domain.detach",
      actor: { type: "user", userId: gate.userId },
      subject: { type: "tenant_custom_domain", id },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: "tenant admin detaches a domain the tenant owns",
      idempotencyKey: `custom_domain.detach:${id}:${connectKey}`,
      riskClass: "LOW_RISK_WRITE",
      systemSource: "custom-domains",
      detail: { domain, from_status: current },
    },
    () => removeDomainFromProject(domain),
    {
      settle: (r): Settlement => r.ok
        ? { status: "executed", outcome: r.configured ? "detached" : "routing_unavailable", provider: "vercel", costUsd: 0 }
        : { status: "failed", outcome: "detach_refused", provider: "vercel", costUsd: 0, error: r.error },
      // WAVE 147 (lane 147F): every non-acting claim used to answer `{ ok: true }`, so a REFUSED detach (the routing
      // layer never asked) was audited `routing_detached: true` and the row carried no error — while the host stayed
      // attached to the routing project. Only a genuine replay (this connect cycle was already detached) is a success;
      // the row still goes to 'removed' in every case (the middleware stops serving the host), and a not-run detach is
      // recorded as one: `error_detail` names it and the error outcome is reported.
      replay: (claim) => claim.kind === "replay"
        ? { configured: true, ok: true, error: null }
        : { configured: true, ok: false, error: claim.kind === "refused"
            ? `the action ledger refused the detach, so the routing layer was not asked (${claim.error})`
            : `an earlier detach attempt is ${claim.kind === "in_flight" ? "still in flight" : "in an unknown state"} — the routing layer was not asked again` },
    },
  )
  if (detach.configured && !detach.ok) {
    // Ledger the API failure (no feed line — the row is removed regardless).
    await reportCustomDomainOutcome({
      brokerageId: gate.brokerageId, domainRowId: id, domain,
      outcome: "error", phase: "remove", status: "removed", errorDetail: detach.error, announce: false, actorUserId: gate.userId, client: svc,
    })
  }

  // The update is COUNTED (CLAUDE.md §3): a tenant predicate that matches nothing resolves too.
  const { data: removedRows, error } = await svc.from("tenant_custom_domains")
    .update({
      status: nextCustomDomainStatus(current, "remove"),
      error_detail: detach.ok ? null : `Removed locally; routing detach failed: ${detach.error}`,
      last_checked_at: new Date().toISOString(),
    })
    .eq("id", id).eq("brokerage_id", gate.brokerageId)
    .select("id")
  if (error) return { ok: false, error: "The domain could not be removed right now — try again." }
  if ((removedRows ?? []).length === 0) return { ok: false, error: "Domain not found" }

  await audit(svc, gate.userId, "custom_domain_removed", id, {
    brokerage_id: gate.brokerageId,
    domain,
    routing_detached: detach.ok,
  })
  revalidatePath("/settings/branding")
  return { ok: true }
}

// ═════════════════════════════════════════════════════════════════════════════
// WEBSITE EMBEDS — VERIFIED WEBSITES, GRANTS, AND THE LEGACY QUARANTINE (wave 159, round Y, lane Y7A — G159-N16/N19/N26)
//
// The tenant proves it controls a website it runs ELSEWHERE (the platform hosts no tenant DNS and no tenant site), then grants
// that website to an agent or a team for named uses. The proof and the grants live on the tenant's tenant_custom_domains row
// for the host (lib/platform/custom-domains.ts — ONE domain registry); a host connected only for embeds is never attached to
// routing and never served. Every write: the session tenant (never a parameter), the brokerage-admin class (ADMIN_TYPES — the
// same class that connects a storefront domain), the entitlement (except revocations, which must always work), a COUNTED
// update under the tenant predicate, and an audit_log line naming the person.
//
// THE LEGACY QUARANTINE (N19). Every website already listed on an embed (embed_widgets.allowed_domains) was typed by someone
// and never proved. None of them is trusted for the live agent any more (the session route refuses an unproved host); the
// text chat keeps answering there. getEmbedDomainsPanel derives the remediation queue from those lists: each listed address,
// its widget, and whether it is live, waiting for a grant, quarantined until verified, or not a secure address. Nothing is
// deleted and nothing is trusted in bulk — each website comes back one proof at a time.
// ═════════════════════════════════════════════════════════════════════════════

export interface EmbedDomainGrantView {
  id: string
  granteeKind: "agent" | "team"
  granteeName: string
  scopeLabels: string[]
  expiresAt: string
  active: boolean
  revokedAt: string | null
}

export interface EmbedDomainView {
  id: string
  domain: string
  usage: string
  verified: boolean
  stateLabel: string
  method: DomainProofMethod | null
  instructions: { kind: "dns_txt"; recordName: string; recordValue: string } | { kind: "well_known"; fileUrl: string; fileContent: string } | null
  provedAt: string | null
  lapsesAt: string | null
  lastCheckedAt: string | null
  grants: EmbedDomainGrantView[]
}

export interface EmbedOriginInventoryItem {
  widgetId: string
  widgetLabel: string
  address: string
  status: "live" | "needs_grant" | "quarantined" | "not_secure"
  statusLabel: string
}

export interface EmbedDomainsPanel {
  canManage: boolean
  domains: EmbedDomainView[]
  inventory: EmbedOriginInventoryItem[]
  agents: Array<{ id: string; name: string }>
  teams: Array<{ id: string; name: string }>
  scopes: Array<{ key: DomainGrantScope; label: string }>
}

function ownershipStateLabel(rawOwnership: unknown, now: Date): string {
  const o = readDomainOwnership(rawOwnership)
  if (!o) return "Not verified yet — create a verification code"
  if (o.state === "revoked") return "Verification removed"
  if (ownershipIsLive(o, now)) return "Verified"
  if (o.state === "proved") return "Verification lapsed — check it again"
  if (Date.parse(o.challenge_expires_at) <= now.getTime()) return "Code expired — create a new one"
  return "Waiting for your record or file"
}

function embedDomainView(row: any, names: Map<string, string>, now: Date): EmbedDomainView {
  const v = (row.verification ?? {}) as Record<string, unknown>
  const o = readDomainOwnership(v.ownership)
  const host = String(row.domain)
  const instructions: EmbedDomainView["instructions"] = !o || o.state === "revoked"
    ? null
    : o.method === "dns_txt"
      ? { kind: "dns_txt", recordName: domainProofRecordName(host), recordValue: domainProofExpectedValue(o.token) }
      : { kind: "well_known", fileUrl: domainProofFileUrl(host), fileContent: domainProofExpectedValue(o.token) }
  // The ONE grant parser (lib/platform/custom-domains.ts readDomainGrants) — the same one the website door's gate reads through
  // liveDomainGrant. This view used to map the raw array itself and kept entries the gate drops (an unknown grantee kind shown
  // as an agent, a grant with no grantor or no end date shown as active), so the screen could call a grant live that the door
  // never honours. What is listed here is now exactly what the gate can see.
  const grants = readDomainGrants(v.grants).map((g): EmbedDomainGrantView => {
    const expires = Date.parse(g.expires_at)
    return {
      id: String(g.id ?? ""),
      granteeKind: g.grantee_kind,
      granteeName: names.get(`${g.grantee_kind}:${g.grantee_id}`) ?? (g.grantee_kind === "team" ? "A team no longer on the account" : "An agent no longer on the account"),
      scopeLabels: g.scopes.map((s) => DOMAIN_GRANT_SCOPE_LABELS[s] ?? "Other use"),
      expiresAt: g.expires_at,
      active: !g.revoked_at && Number.isFinite(expires) && expires > now.getTime(),
      revokedAt: g.revoked_at ?? null,
    }
  })
  return {
    id: String(row.id),
    domain: host,
    usage: isEmbedOnlyDomainRow(row) ? "Website embeds only" : "Your website and embeds",
    verified: ownershipIsLive(v.ownership, now),
    stateLabel: ownershipStateLabel(v.ownership, now),
    method: o?.method ?? null,
    instructions,
    provedAt: o?.proved_at ?? null,
    lapsesAt: o?.lapses_at ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
    grants,
  }
}

/** A bare host from what the admin typed — a full address (https://www.site.com/page) is accepted and reduced to its host. */
function bareHostFrom(raw: string): string {
  const t = String(raw ?? "").trim()
  if (!t.includes("://")) return t.replace(/\/+$/, "")
  try { return new URL(t).hostname } catch { return t }
}

async function tenantEmbedDomainRow(svc: any, brokerageId: string, id: string): Promise<{ ok: true; row: any } | { ok: false; error: string }> {
  const { data, error } = await svc.from("tenant_custom_domains").select(ROW_COLUMNS).eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The website could not be read right now — nothing was changed. Try again." }
  if (!data || String((data as any).status) === "removed") return { ok: false, error: "That website isn't connected to your account." }
  return { ok: true, row: data }
}

/**
 * Wave 159 round Y review (A4): the `verification` jsonb is read, changed and written back whole by several actions (a proof, a
 * grant, a revoke, a removal, a storefront check). With no compare-and-set two concurrent writers lose one update, and losing a
 * REVOKE is the fail-open direction. The table has no updated_at, so the document carries its own `rev`: every write bumps it and
 * is conditional on the rev that was read (`verification->>rev`; absent on legacy rows reads as null). A miss writes nothing.
 */
function verificationRevOf(v: unknown): number | null {
  const r = v && typeof v === "object" ? (v as Record<string, unknown>).rev : null
  return typeof r === "number" && Number.isFinite(r) ? r : null
}
function stampedVerification(next: Record<string, unknown>, prior: unknown): Record<string, unknown> {
  return { ...next, rev: (verificationRevOf(prior) ?? 0) + 1 }
}
function onVerificationRev<Q extends { filter: (c: string, op: string, v: unknown) => Q }>(q: Q, prior: unknown): Q {
  const rev = verificationRevOf(prior)
  return q.filter("verification->>rev", rev === null ? "is" : "eq", rev === null ? null : String(rev))
}
const VERIFICATION_CHANGED = "That website changed since you opened it — nothing was saved. Reload and try again."

/**
 * The COUNTED write of a row (CLAUDE.md §3 — a tenant predicate that matches nothing also resolves). When the patch carries a
 * `verification`, `expectPrior` (the verification as it was READ) is required: the write is conditional on its rev (A4).
 */
async function writeEmbedDomainRow(svc: any, brokerageId: string, id: string, patch: Record<string, unknown>, expectPrior?: unknown): Promise<{ ok: true; row: any } | { ok: false; error: string }> {
  const cas = patch.verification !== undefined
  if (cas && expectPrior === undefined) return { ok: false, error: "The change could not be saved — nothing was changed. Try again." }
  const body = cas ? { ...patch, verification: stampedVerification(patch.verification as Record<string, unknown>, expectPrior) } : patch
  let q = svc.from("tenant_custom_domains").update(body).eq("id", id).eq("brokerage_id", brokerageId)
  if (cas) q = onVerificationRev(q, expectPrior)
  const { data, error } = await q.select(ROW_COLUMNS)
  if (error) return { ok: false, error: "The change could not be saved — nothing was changed. Try again." }
  const rows = (data ?? []) as any[]
  if (rows.length === 0) return { ok: false, error: cas ? VERIFICATION_CHANGED : "That website isn't connected to your account." }
  return { ok: true, row: rows[0] }
}

/** Display names for grantees — agents through their user seat (agents.id ≠ users.id), teams by name. */
async function granteeNames(svc: any, brokerageId: string): Promise<{ names: Map<string, string>; agents: Array<{ id: string; name: string }>; teams: Array<{ id: string; name: string }> }> {
  const names = new Map<string, string>()
  const [{ data: agentRows }, { data: teamRows }] = await Promise.all([
    svc.from("agents").select("id, user_id, is_active").eq("brokerage_id", brokerageId),
    svc.from("teams").select("id, name, deleted_at").eq("brokerage_id", brokerageId),
  ])
  const userIds = ((agentRows ?? []) as any[]).map((a) => a.user_id).filter(Boolean)
  const { data: userRows } = userIds.length > 0
    ? await svc.from("users").select("id, first_name, last_name").in("id", userIds)
    : { data: [] }
  const userName = new Map<string, string>(((userRows ?? []) as any[]).map((u) => [String(u.id), [u.first_name, u.last_name].filter(Boolean).join(" ").trim()]))
  const agents: Array<{ id: string; name: string }> = []
  for (const a of (agentRows ?? []) as any[]) {
    const name = userName.get(String(a.user_id)) || "Unnamed agent"
    names.set(`agent:${a.id}`, name)
    if (a.is_active !== false) agents.push({ id: String(a.id), name })
  }
  const teams: Array<{ id: string; name: string }> = []
  for (const t of (teamRows ?? []) as any[]) {
    const name = String(t.name ?? "").trim() || "Unnamed team"
    names.set(`team:${t.id}`, name)
    if (!t.deleted_at) teams.push({ id: String(t.id), name })
  }
  return { names, agents, teams }
}

// ── READ: verified websites + the legacy remediation queue ───────────────────

export async function getEmbedDomainsPanel(): Promise<{ ok: true; panel: EmbedDomainsPanel } | { ok: false; error: string }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  // Fail closed: a seat with no tenant (platform staff outside an act-as session) has no websites to list.
  if (!ctx.brokerageId) return { ok: false, error: "Open a brokerage workspace to see its websites." }
  const svc = createServiceClient()
  const now = new Date()
  const [{ data: rows, error: rowsErr }, { data: widgets, error: widgetsErr }] = await Promise.all([
    svc.from("tenant_custom_domains").select(ROW_COLUMNS).eq("brokerage_id", ctx.brokerageId).neq("status", "removed")
      .order("created_at", { ascending: true }),
    svc.from("embed_widgets").select("id, label, allowed_domains, agent_id, team_id").eq("brokerage_id", ctx.brokerageId),
  ])
  if (rowsErr || widgetsErr) return { ok: false, error: "Your websites could not be read right now. Try again in a moment." }
  const canManage = ADMIN_TYPES.has(ctx.userType ?? "")
  const { names, agents, teams } = await granteeNames(svc, ctx.brokerageId)
  const domainRows = (rows ?? []) as any[]
  const byHost = new Map<string, any>(domainRows.map((r) => [String(r.domain), r]))

  const inventory: EmbedOriginInventoryItem[] = []
  for (const w of (widgets ?? []) as any[]) {
    for (const entry of (Array.isArray(w.allowed_domains) ? w.allowed_domains : []) as string[]) {
      const host = embedOriginHost(entry)
      const base = { widgetId: String(w.id), widgetLabel: String(w.label ?? "Embed"), address: String(entry) }
      if (!host) {
        inventory.push({ ...base, status: "not_secure", statusLabel: "Not a secure (https) address — the live agent never runs here; the text chat still does" })
        continue
      }
      const v = (byHost.get(host)?.verification ?? {}) as Record<string, unknown>
      if (!ownershipIsLive(v.ownership, now)) {
        inventory.push({ ...base, status: "quarantined", statusLabel: "Text chat only until this website is verified" })
        continue
      }
      const needsGrant = !!(w.agent_id || w.team_id)
      const granted = !needsGrant || !!(w.team_id
        ? liveDomainGrant(v.grants, { kind: "team", id: w.team_id }, "voice", now)
        : liveDomainGrant(v.grants, { kind: "agent", id: w.agent_id }, "voice", now))
      inventory.push(granted
        ? { ...base, status: "live", statusLabel: "Verified — live video can run here" }
        : { ...base, status: "needs_grant", statusLabel: "Verified — approve it for this embed's agent or team to turn on live video" })
    }
  }

  return {
    ok: true,
    panel: {
      canManage,
      domains: domainRows.map((r) => embedDomainView(r, names, now)),
      inventory,
      agents: canManage ? agents : [],
      teams: canManage ? teams : [],
      scopes: DOMAIN_GRANT_SCOPES.map((key) => ({ key, label: DOMAIN_GRANT_SCOPE_LABELS[key] })),
    },
  }
}

/**
 * Wave 159 round Y review (A7). Does ANOTHER workspace's row hold this host for real? It does when it is not removed AND either
 * it is a storefront row (routing-verified, never taken over by an embed proof) or its embed ownership proof is LIVE. An embed-only
 * row whose proof was never made, lapsed or was revoked — and a removed row — holds nothing, and a workspace that proves control
 * of the host may take it over.
 */
function foreignHoldBlocks(row: any, now: Date): boolean {
  if (!row || String(row.status) === "removed") return false
  if (!isEmbedOnlyDomainRow(row)) return true
  return ownershipIsLive(((row.verification ?? {}) as Record<string, unknown>).ownership, now)
}

/** The claim path of the check action: prove the host, and only on a PROVED result take the row (or insert one). Never names the holder. */
async function checkEmbedDomainClaim(svc: any, gate: { brokerageId: string; userId: string }, handle: string): Promise<
  { ok: true; verified: boolean; message: string; domain: EmbedDomainView } | { ok: false; error: string }
> {
  const now = new Date()
  const claim = readEmbedDomainClaim(handle, gate.brokerageId, now)
  if (!claim) return { ok: false, error: "This verification code has expired — create a new one." }
  const claimView = (ownership: unknown) => embedDomainView({ id: handle, domain: claim.host, verification: { site_routing: false, ownership }, last_checked_at: now.toISOString() }, new Map(), now)
  const result = await proveDomainOwnership(claim.host, claim.challenge, { now })
  if (!result.proved) return { ok: true, verified: false, message: result.reason, domain: claimView(claim.challenge) }
  const next = settleDomainOwnership(claim.challenge, result, gate.userId, now)
  if (!next) return { ok: false, error: "There is no verification code for this website yet — create one first." }

  const { data: held, error: heldErr } = await svc.from("tenant_custom_domains").select(ROW_COLUMNS).eq("domain", claim.host).maybeSingle()
  if (heldErr) return { ok: false, error: "Your websites could not be read right now — nothing was changed. Try again." }
  const taken = "That website is already connected to another workspace."
  const fresh = (): Record<string, unknown> => ({ site_routing: false, challenges: [], ownership: next, ownership_history: [], grants: [] })
  const checkedAt = now.toISOString()

  // The cap applies to the claimant's own embed-only rows, exactly as on the normal path.
  const { data: live, error: liveErr } = await svc.from("tenant_custom_domains").select("id, verification").eq("brokerage_id", gate.brokerageId).neq("status", "removed")
  if (liveErr) return { ok: false, error: "Your websites could not be read right now — nothing was changed. Try again." }
  if (((live ?? []) as any[]).filter((r) => isEmbedOnlyDomainRow(r)).length >= EMBED_DOMAIN_CAP) {
    return { ok: false, error: `Limit reached — up to ${EMBED_DOMAIN_CAP} websites for embeds. Remove one you no longer use first.` }
  }

  let saved: { ok: true; row: any } | { ok: false; error: string }
  let previousBrokerageId: string | null = null
  if (!held) {
    const { data, error } = await svc.from("tenant_custom_domains")
      .insert({ brokerage_id: gate.brokerageId, domain: claim.host, status: "pending_dns", verification: { ...fresh(), rev: 1 }, added_by: gate.userId, last_checked_at: checkedAt })
      .select(ROW_COLUMNS).single()
    saved = error ? { ok: false, error: (error as any).code === "23505" ? taken : "The website could not be saved — nothing was changed. Try again." } : { ok: true, row: data }
  } else if ((held as any).brokerage_id === gate.brokerageId) {
    return { ok: false, error: "This website is already on your account — open it in the list and check it there." }
  } else {
    // Re-judged on the row as it is NOW: a holder that proved or connected the host meanwhile is not taken from.
    if (foreignHoldBlocks(held, now)) return { ok: false, error: taken }
    previousBrokerageId = String((held as any).brokerage_id)
    // THE TAKEOVER: tenant-pinned (the holder's id + brokerage), conditional on the row not having changed since it was read, COUNTED.
    const priorV = (held as any).verification
    const { data, error } = await onVerificationRev(svc.from("tenant_custom_domains")
      .update({
        brokerage_id: gate.brokerageId, status: "pending_dns", verification: stampedVerification(fresh(), priorV),
        error_detail: null, verified_at: null, last_checked_at: checkedAt, added_by: gate.userId,
      })
      .eq("id", (held as any).id).eq("brokerage_id", previousBrokerageId).eq("status", String((held as any).status)), priorV).select(ROW_COLUMNS)
    if (error) saved = { ok: false, error: "The website could not be saved — nothing was changed. Try again." }
    else if (!Array.isArray(data) || data.length !== 1) saved = { ok: false, error: VERIFICATION_CHANGED }
    else saved = { ok: true, row: data[0] }
  }
  if (!saved.ok) return saved
  await audit(svc, gate.userId, "embed_domain_verified", String(saved.row.id), {
    brokerage_id: gate.brokerageId, domain: claim.host, method: next.method, evidence_sha256: result.evidence?.observed_sha256 ?? null, lapses_at: next.lapses_at,
    // STAFF evidence only — never returned to the claimant.
    ...(previousBrokerageId ? { taken_over_from_brokerage_id: previousBrokerageId } : {}),
  })
  revalidatePath("/dashboard/settings/embeds")
  const { names } = await granteeNames(svc, gate.brokerageId)
  return { ok: true, verified: true, message: result.reason, domain: embedDomainView(saved.row, names, now) }
}

// ── START: a verification code for a website the tenant runs elsewhere ───────

export async function startEmbedDomainVerificationAction(rawDomain: string, method: string): Promise<
  { ok: true; domain: EmbedDomainView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!(await tenantMayChangeDomains(gate))) return { ok: false, error: ENTITLEMENT_ERROR }
  if (!DOMAIN_PROOF_METHODS.includes(method as DomainProofMethod)) {
    return { ok: false, error: "Choose how you'll verify this website: a DNS record, or a file on the website." }
  }
  const validated = validateCustomDomain(bareHostFrom(rawDomain), platformReservedHosts())
  if (!validated.ok) return { ok: false, error: validated.error }
  const domain = validated.domain
  const svc = createServiceClient()
  const now = new Date()
  const challenge = mintDomainOwnershipChallenge(method as DomainProofMethod, randomBytes(24).toString("base64url"), now)

  // The host is globally UNIQUE: another workspace's row is never touched or revealed beyond "taken".
  const { data: existing, error: readErr } = await svc.from("tenant_custom_domains").select(ROW_COLUMNS).eq("domain", domain).maybeSingle()
  if (readErr) return { ok: false, error: "Your websites could not be read right now — nothing was changed. Try again." }
  if (existing && (existing as any).brokerage_id !== gate.brokerageId) {
    // Wave 159 round Y review (A7): ANY foreign row used to block, so an unproved or removed row squatted the host against its
    // real owner forever. Only a row that holds the host for real blocks (see foreignHoldBlocks). Otherwise the claim is
    // STATELESS — nothing is written to the holder's row or anywhere else until the claimant proves control (check action).
    if (foreignHoldBlocks(existing, now)) return { ok: false, error: "That website is already connected to another workspace." }
    const claim = mintEmbedDomainClaim({ brokerageId: gate.brokerageId, host: domain, method: method as DomainProofMethod, now })
    if (!claim) return { ok: false, error: "The website could not be set up for verification right now — nothing was changed. Try again." }
    return { ok: true, domain: embedDomainView({ id: claim.handle, domain, verification: { site_routing: false, ownership: claim.challenge }, last_checked_at: null }, new Map(), now) }
  }
  const capCheck = async (): Promise<string | null> => {
    const { data: live, error } = await svc.from("tenant_custom_domains").select("id, verification").eq("brokerage_id", gate.brokerageId).neq("status", "removed")
    if (error) return "Your websites could not be read right now — nothing was changed. Try again."
    return ((live ?? []) as any[]).filter((r) => isEmbedOnlyDomainRow(r)).length >= EMBED_DOMAIN_CAP
      ? `Limit reached — up to ${EMBED_DOMAIN_CAP} websites for embeds. Remove one you no longer use first.`
      : null
  }

  let saved: { ok: true; row: any } | { ok: false; error: string }
  if (existing && (existing as any).status !== "removed") {
    const prior = ((existing as any).verification ?? {}) as Record<string, unknown>
    if (ownershipIsLive(prior.ownership, now)) {
      return { ok: false, error: "This website is already verified. Use Check again to renew its verification." }
    }
    const history = [...(Array.isArray(prior.ownership_history) ? prior.ownership_history : []), ...(prior.ownership ? [prior.ownership] : [])].slice(-10)
    saved = await writeEmbedDomainRow(svc, gate.brokerageId, String((existing as any).id), { verification: { ...prior, ownership: challenge, ownership_history: history } }, prior)
  } else if (existing) {
    const capError = await capCheck()
    if (capError) return { ok: false, error: capError }
    const prior = ((existing as any).verification ?? {}) as Record<string, unknown>
    const history = [...(Array.isArray(prior.ownership_history) ? prior.ownership_history : []), ...(prior.ownership ? [prior.ownership] : [])].slice(-10)
    saved = await writeEmbedDomainRow(svc, gate.brokerageId, String((existing as any).id), {
      status: nextCustomDomainStatus("removed", "revive"),
      verification: { site_routing: false, challenges: [], ownership: challenge, ownership_history: history, grants: Array.isArray(prior.grants) ? prior.grants : [] },
      error_detail: null, verified_at: null, last_checked_at: null, added_by: gate.userId,
    }, prior)
  } else {
    const capError = await capCheck()
    if (capError) return { ok: false, error: capError }
    const { data, error } = await svc.from("tenant_custom_domains")
      .insert({ brokerage_id: gate.brokerageId, domain, status: "pending_dns", verification: { site_routing: false, challenges: [], ownership: challenge, grants: [] }, added_by: gate.userId })
      .select(ROW_COLUMNS).single()
    saved = error
      ? { ok: false, error: (error as any).code === "23505" ? "That website is already connected to another workspace." : "The website could not be saved — nothing was changed. Try again." }
      : { ok: true, row: data }
  }
  if (!saved.ok) return saved

  await audit(svc, gate.userId, "embed_domain_challenge_created", String(saved.row.id), { brokerage_id: gate.brokerageId, domain, method })
  revalidatePath("/dashboard/settings/embeds")
  const { names } = await granteeNames(svc, gate.brokerageId)
  return { ok: true, domain: embedDomainView(saved.row, names, now) }
}

// ── CHECK: run the proof (TXT on the exact host, or the file on the exact host) ─

export async function checkEmbedDomainOwnershipAction(id: string): Promise<
  { ok: true; verified: boolean; message: string; domain: EmbedDomainView } | { ok: false; error: string }
> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!(await tenantMayChangeDomains(gate))) return { ok: false, error: ENTITLEMENT_ERROR }
  // Every check is an outbound DNS or HTTPS lookup the tenant triggers — bounded per tenant (the one public-door limiter).
  const rate = checkPublicRateLimit("embed-domain-check", gate.brokerageId, { limit: 10, windowMs: 60_000 })
  if (!rate.allowed) return { ok: false, error: `Too many checks at once — wait ${rate.retryAfterSeconds} seconds and try again.` }
  const svc = createServiceClient()
  if (isEmbedDomainClaimHandle(id)) return checkEmbedDomainClaim(svc, gate, id)
  const found = await tenantEmbedDomainRow(svc, gate.brokerageId, id)
  if (!found.ok) return found
  const row = found.row
  const prior = (row.verification ?? {}) as Record<string, unknown>
  const now = new Date()
  const result = await proveDomainOwnership(String(row.domain), prior.ownership, { now })
  let next = settleDomainOwnership(prior.ownership, result, gate.userId, now)
  if (!next) return { ok: false, error: "There is no verification code for this website yet — create one first." }
  // A website that WAS proved and now definitively no longer carries its code loses the proof now, not at its lapse date.
  if (result.checked && !result.proved && next.state === "proved") {
    next = { ...next, state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null, challenge_expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString() }
  }
  const saved = await writeEmbedDomainRow(svc, gate.brokerageId, id, {
    verification: { ...prior, ownership: next, ownership_last_check: { checked: result.checked, proved: result.proved, reason: result.reason, at: now.toISOString() } },
    last_checked_at: now.toISOString(),
  }, prior)
  if (!saved.ok) return saved
  if (result.proved) {
    await audit(svc, gate.userId, "embed_domain_verified", id, {
      brokerage_id: gate.brokerageId, domain: row.domain, method: next.method, evidence_sha256: result.evidence?.observed_sha256 ?? null, lapses_at: next.lapses_at,
    })
  } else if (readDomainOwnership(prior.ownership)?.state === "proved" && next.state !== "proved") {
    await audit(svc, gate.userId, "embed_domain_proof_withdrawn", id, { brokerage_id: gate.brokerageId, domain: row.domain, reason: result.reason })
  }
  revalidatePath("/dashboard/settings/embeds")
  const { names } = await granteeNames(svc, gate.brokerageId)
  return { ok: true, verified: result.proved, message: result.reason, domain: embedDomainView(saved.row, names, now) }
}

// ── GRANT / REVOKE a verified website to an agent or a team ─────────────────

export async function grantEmbedDomainAction(params: {
  domainId: string
  granteeKind: string
  granteeId: string
  scopes: string[]
  days?: number
}): Promise<{ ok: true; domain: EmbedDomainView } | { ok: false; error: string }> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  if (!(await tenantMayChangeDomains(gate))) return { ok: false, error: ENTITLEMENT_ERROR }
  const kind = params?.granteeKind === "team" ? "team" : params?.granteeKind === "agent" ? "agent" : null
  if (!kind || !params?.granteeId) return { ok: false, error: "Choose the agent or team this website is for." }
  const scopes = Array.from(new Set((Array.isArray(params.scopes) ? params.scopes : []).filter((s): s is DomainGrantScope => DOMAIN_GRANT_SCOPES.includes(s as DomainGrantScope))))
  if (scopes.length === 0) return { ok: false, error: "Choose at least one use for this website." }
  const days = Math.min(365, Math.max(1, Math.floor(Number(params.days ?? 365)) || 365))

  const svc = createServiceClient()
  const found = await tenantEmbedDomainRow(svc, gate.brokerageId, params.domainId)
  if (!found.ok) return found
  const prior = (found.row.verification ?? {}) as Record<string, unknown>
  const now = new Date()
  if (!ownershipIsLive(prior.ownership, now)) {
    return { ok: false, error: "Verify this website first — only a website your account has proved it owns can be approved for an agent or a team." }
  }

  // The grantee must be THIS tenant's: an active agent (agents.id) or a team that is not deleted. A refused read refuses.
  if (kind === "agent") {
    const { data: agent, error } = await svc.from("agents").select("id, brokerage_id, is_active").eq("id", params.granteeId).maybeSingle()
    if (error) return { ok: false, error: "The agent could not be read right now — nothing was changed." }
    if (!agent || (agent as any).brokerage_id !== gate.brokerageId || (agent as any).is_active === false) {
      return { ok: false, error: "That agent isn't an active member of your account." }
    }
  } else {
    const { data: team, error } = await svc.from("teams").select("id, brokerage_id, deleted_at").eq("id", params.granteeId).maybeSingle()
    if (error) return { ok: false, error: "The team could not be read right now — nothing was changed." }
    if (!team || (team as any).brokerage_id !== gate.brokerageId || (team as any).deleted_at) {
      return { ok: false, error: "That team isn't part of your account." }
    }
  }

  const grant: DomainGrant = {
    id: randomUUID(),
    grantee_kind: kind,
    grantee_id: params.granteeId,
    scopes,
    granted_by_user_id: gate.userId,
    granted_at: now.toISOString(),
    expires_at: new Date(now.getTime() + Math.min(days * 24 * 60 * 60 * 1000, DOMAIN_GRANT_MAX_MS)).toISOString(),
    revoked_at: null,
    revoked_by_user_id: null,
  }
  const saved = await writeEmbedDomainRow(svc, gate.brokerageId, params.domainId, {
    verification: { ...prior, grants: [...(Array.isArray(prior.grants) ? prior.grants : []), grant] },
  }, prior)
  if (!saved.ok) return saved
  await audit(svc, gate.userId, "embed_domain_granted", params.domainId, {
    brokerage_id: gate.brokerageId, domain: found.row.domain, grant_id: grant.id, grantee_kind: kind, grantee_id: params.granteeId, scopes, expires_at: grant.expires_at,
  })
  revalidatePath("/dashboard/settings/embeds")
  const { names } = await granteeNames(svc, gate.brokerageId)
  return { ok: true, domain: embedDomainView(saved.row, names, now) }
}

export async function revokeEmbedDomainGrantAction(domainId: string, grantId: string): Promise<
  { ok: true; domain: EmbedDomainView } | { ok: false; error: string }
> {
  // No entitlement gate: taking access AWAY must work even for a lapsed account (the fail-safe direction).
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  const svc = createServiceClient()
  const found = await tenantEmbedDomainRow(svc, gate.brokerageId, domainId)
  if (!found.ok) return found
  const prior = (found.row.verification ?? {}) as Record<string, unknown>
  const grants = Array.isArray(prior.grants) ? (prior.grants as any[]) : []
  if (!grants.some((g) => g && g.id === grantId)) return { ok: false, error: "That approval isn't on this website." }
  const now = new Date()
  const stamped = grants.map((g) => (g && g.id === grantId && !g.revoked_at ? { ...g, revoked_at: now.toISOString(), revoked_by_user_id: gate.userId } : g))
  const saved = await writeEmbedDomainRow(svc, gate.brokerageId, domainId, { verification: { ...prior, grants: stamped } }, prior)
  if (!saved.ok) return saved
  await audit(svc, gate.userId, "embed_domain_grant_revoked", domainId, { brokerage_id: gate.brokerageId, domain: found.row.domain, grant_id: grantId })
  revalidatePath("/dashboard/settings/embeds")
  const { names } = await granteeNames(svc, gate.brokerageId)
  return { ok: true, domain: embedDomainView(saved.row, names, now) }
}

/** Stop using a website for embeds: its proof and every grant are revoked (stamped, kept as history). An embed-only row is removed. */
export async function removeEmbedDomainAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireBrokerageAdmin()
  if (!gate.ok) return gate
  const svc = createServiceClient()
  const found = await tenantEmbedDomainRow(svc, gate.brokerageId, id)
  if (!found.ok) return found
  const prior = (found.row.verification ?? {}) as Record<string, unknown>
  const nowIso = new Date().toISOString()
  const ownership = readDomainOwnership(prior.ownership)
  const grants = (Array.isArray(prior.grants) ? (prior.grants as any[]) : []).map((g) => (g && !g.revoked_at ? { ...g, revoked_at: nowIso, revoked_by_user_id: gate.userId } : g))
  const embedOnly = isEmbedOnlyDomainRow(found.row)
  const saved = await writeEmbedDomainRow(svc, gate.brokerageId, id, {
    ...(embedOnly ? { status: nextCustomDomainStatus(String(found.row.status) as CustomDomainStatus, "remove") } : {}),
    verification: { ...prior, ownership: ownership ? { ...ownership, state: "revoked", revoked_at: nowIso, revoked_by_user_id: gate.userId } : null, grants },
    last_checked_at: nowIso,
  }, prior)
  if (!saved.ok) return saved
  await audit(svc, gate.userId, "embed_domain_removed", id, { brokerage_id: gate.brokerageId, domain: found.row.domain, embed_only: embedOnly })
  revalidatePath("/dashboard/settings/embeds")
  return { ok: true }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A DOMAIN FOR AN OFFICE, A TEAM OR AN AGENT (wave 159 round QZ, lane QC2 — gate QZ08: "custom-domain DNS proof is a recorded
// verification step and never assumed"). The brokerage's own domain is the panel above (tenant_custom_domains, connected through
// the routing provider). An office's, a team's or an agent's domain is RECORDED with an ownership challenge — the same proof the
// embed websites use (lib/platform/custom-domains.ts mintDomainOwnershipChallenge → proveDomainOwnership → settleDomainOwnership:
// a TXT record on the exact host, checked by a PERSON, sealed with evidence) — on the presence request
// (lib/kernel/tenant-creation.ts requestPresenceDomain, brokerage_settings.settings.presence_requests). It is pending until the
// check finds the record; a proved one is HELD, because the website router serves brokerage domains only — nothing is connected,
// no DNS is changed and the routing provider is never called. Who may: the people who run that office or team, and an agent for
// their own (lib/kernel/tenant-creation.ts presence reach) — never a body-supplied brokerage.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface PresenceDomainProofView {
  requestId: string
  domain: string
  state: "pending" | "verified"
  /** The TXT record to add — exact name and value. */
  recordName: string
  recordValue: string
  message: string
}

async function presenceDomainActor() {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) return { ok: false as const, error: "Please sign in again." }
  const svc = createServiceClient()
  const { resolvePresenceActor } = await import("@/lib/kernel/tenant-creation")
  const a = await resolvePresenceActor(svc, ctx.userId)
  if (!a.ok) return a
  // The session's tenant and the actor's own row must agree (an act-as session never reaches past its grant).
  if (a.actor.brokerageId !== ctx.brokerageId) return { ok: false as const, error: "Your brokerage could not be confirmed — nothing was changed." }
  return { ok: true as const, actor: a.actor, svc }
}

export async function requestPresenceDomainAction(input: { owner: string; ownerId: string; domain: string }): Promise<{ ok: true; proof: PresenceDomainProofView } | { ok: false; error: string }> {
  const s = await presenceDomainActor()
  if (!s.ok) return s
  const raw = String(input?.owner ?? "")
  if (raw !== "location" && raw !== "team" && raw !== "agent") return { ok: false, error: "The brokerage's own domain is connected under Custom domain." }
  const owner = raw as "location" | "team" | "agent"
  const validated = validateCustomDomain(bareHostFrom(String(input?.domain ?? "")), platformReservedHosts())
  if (!validated.ok) return { ok: false, error: validated.error }
  const domain = validated.domain
  const now = new Date()
  const challenge = mintDomainOwnershipChallenge("dns_txt", randomBytes(24).toString("base64url"), now)
  const { requestPresenceDomain } = await import("@/lib/kernel/tenant-creation")
  const r = await withActionLedger<{ ok: true; requestId: string } | { ok: false; error: string }>({
    brokerageId: s.actor.brokerageId, action: "presence.domain.request", actor: { type: "user", userId: s.actor.userId },
    subject: { type: owner, id: String(input?.ownerId ?? ""), ref: domain }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { owner, domain, method: "dns_txt", dns_changed: false, provider_calls: 0 },
  }, async () => {
    const saved = await requestPresenceDomain(s.svc, s.actor, { owner, ownerId: String(input?.ownerId ?? ""), domain, proof: challenge as unknown as Record<string, unknown>, proofRecord: { name: domainProofRecordName(domain), value: domainProofExpectedValue(challenge.token) }, now })
    return saved.ok ? { ok: true as const, requestId: saved.request.id } : saved
  }, {
    settle: (x) => x.ok ? { status: "executed", outcome: "recorded_pending", error: null } : { status: "failed", outcome: "refused", error: x.error },
    replay: (claim) => ({ ok: false, error: `The domain could not be evidenced (${claim.kind === "refused" ? claim.error : claim.kind}) — nothing was recorded.` }),
  })
  if (!r.ok) return r
  revalidatePath("/settings/phone")
  return { ok: true, proof: { requestId: r.requestId, domain, state: "pending", recordName: domainProofRecordName(domain), recordValue: domainProofExpectedValue(challenge.token), message: `Add this TXT record at your domain provider, then press Check. ${domain} is not treated as yours until a check finds it.` } }
}

/** Run the ownership check for a recorded office / team / agent domain — the person pressing Check is the one recorded. */
export async function checkPresenceDomainProofAction(requestId: string): Promise<{ ok: true; proof: PresenceDomainProofView } | { ok: false; error: string }> {
  const s = await presenceDomainActor()
  if (!s.ok) return s
  const rate = checkPublicRateLimit("presence-domain-check", s.actor.brokerageId, { limit: 10, windowMs: 60_000 })
  if (!rate.allowed) return { ok: false, error: "Too many checks — wait a minute, then try again." }
  const { readPresenceDomainRequest, settlePresenceDomainRequest } = await import("@/lib/kernel/tenant-creation")
  const found = await readPresenceDomainRequest(s.svc, s.actor, String(requestId ?? ""))
  if (!found.ok) return found
  const req = found.request
  const o = readDomainOwnership(req.proof)
  if (!o || !req.domain) return { ok: false, error: "There is no verification code for this domain yet — add it again." }
  const view = (state: "pending" | "verified", message: string): PresenceDomainProofView => ({ requestId: req.id, domain: req.domain as string, state, recordName: domainProofRecordName(req.domain as string), recordValue: domainProofExpectedValue(o.token), message })
  if (req.state === "verified" && ownershipIsLive(req.proof, new Date())) return { ok: true, proof: view("verified", "Ownership is already proved. Connecting it waits until office, team and agent domains can be routed.") }
  const now = new Date()
  const result = await proveDomainOwnership(req.domain, req.proof, { now })
  const settled = settleDomainOwnership(req.proof, result, s.actor.userId, now)
  if (!settled) return { ok: false, error: "There is no verification code for this domain yet — add it again." }
  if (!result.proved) {
    // Not proved is an ANSWER, not a change: the request stays pending and nothing is written (the challenge is unchanged).
    return { ok: true, proof: view("pending", `${result.reason} It stays pending until a check finds it.`) }
  }
  // The proof is evidenced on the action ledger (LAW 5): who checked, which owner, which host — nothing connected, no DNS changed.
  const saved = await withActionLedger<{ ok: true } | { ok: false; error: string }>({
    brokerageId: s.actor.brokerageId, action: "presence.domain.prove", actor: { type: "user", userId: s.actor.userId },
    subject: { type: req.owner, id: req.owner_id, ref: req.domain }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { domain: req.domain, method: "dns_txt", record: domainProofRecordName(req.domain), dns_changed: false, provider_calls: 0 },
  }, async () => {
    const w = await settlePresenceDomainRequest(s.svc, s.actor, req.id, settled as unknown as Record<string, unknown>, true, now)
    return w.ok ? { ok: true as const } : w
  }, {
    settle: (x) => x.ok ? { status: "executed", outcome: "proved", error: null } : { status: "failed", outcome: "refused", error: x.error },
    replay: (claim) => ({ ok: false, error: `The proof could not be evidenced (${claim.kind === "refused" ? claim.error : claim.kind}) — nothing was recorded.` }),
  })
  if (!saved.ok) return saved
  revalidatePath("/settings/phone")
  return { ok: true, proof: view("verified", `${result.reason} Connecting it waits until office, team and agent domains can be routed — your site keeps its current address meanwhile.`) }
}
