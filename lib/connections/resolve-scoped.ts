// lib/connections/resolve-scoped.ts
// THE unified connection resolver. Walks the ownership cascade (agent → team → brokerage →
// platform, or vendor/contact → platform) and returns the first active credential, reading
// the owner-scoped credential store by the new (owner_type, owner_id) scope. Falls back to the
// legacy connection-manager so it works BEFORE and AFTER the m102 owner-scope migration.
//
// ─── A REFUSED READ IS NOT AN ABSENT ROW, AND THE CASCADE STOPS ON ONE ───────
// This module used to answer three different facts with one value:
//
//     if (error || !data) return null          // refused == empty
//     } catch { return null }                  // thrown == empty
//
// and the cascade loop then DESCENDED past that null to the next owner. That is
// how one tier's outage becomes another tier's credential: if the agent-tier read
// is REFUSED rather than empty, the loop kept walking and returned the team's, the
// brokerage's, or the PLATFORM'S credential — a successful call made with somebody
// else's account, indistinguishable from a normal hit at every one of the twelve
// call sites. An agent's text from another number, a financial write in the wrong
// ledger, a signature request from the wrong account.
//
// So resolution now reports three states, not two:
//
//     connected      a credential resolved, at a named owner
//     not_connected  every tier answered, and none of them has one
//     unreadable     a tier could not be READ, so nothing below it may be trusted
//
// `resolveScopedConnectionResult` is the honest answer. `resolveScopedConnection`
// is a thin compatibility wrapper for the callers that only ask "is there one".
//
// Migration-safe: the owner_type/owner_id read is still allowed to fall through when
// those columns don't exist yet, but ONLY on the Postgres/PostgREST codes that mean
// exactly "this column or table is not there" — never on an unclassified failure.
//
// The LEGACY half is now honest too (wave 21): `resolveConnectionResult` in
// connection-manager.ts applies this same three-state contract across its own
// four reads, so a refused legacy read arrives here as `unreadable` on the
// resolved path rather than as an honest-looking null.

import { CREDENTIAL_FOUND, type CredentialFound } from "@/lib/connections/connection-truth"
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import {
  canonicalProvider,
  aliasesFor,
  resolveConnectionResult,
  type ResolvedConnection,
  type ConnectionResolutionResult,
} from "@/lib/integrations/connection-manager"
import { scopeCascade, type ScopeContext, type ConnectionScope } from "./scope"
import { decryptSecret } from "@/lib/security/secret-crypto"
import { openConfigSecrets } from "@/lib/connections/credential-secret"
import type { ActionContext } from "@/lib/kernel/action-ledger"

export interface ScopedConnection extends ResolvedConnection {
  ownerType: ConnectionScope
  ownerId: string
}

/**
 * THE DISCRIMINATED ANSWER. "We looked and there is none" and "we could not look"
 * are opposite facts about a tenant, and a caller that has to decide whether to
 * spend money, send a text, or write to a ledger needs to be able to tell them
 * apart. `unreadable` names the owner tier that could not be read, so a caller can
 * say WHERE rather than just "something went wrong".
 */
export type ScopedConnectionResult =
  | { status: CredentialFound; connection: ScopedConnection }
  | { status: "not_connected" }
  | {
      status: "unreadable"
      /** The owner tier whose read failed, or null when the LEGACY path failed. */
      ownerType: ConnectionScope | null
      ownerId: string | null
      detail: string
    }

/**
 * What ONE owner's credential read found.
 *
 * `absent` and `schema_absent` both mean "this tier has nothing to say" and the
 * cascade continues past them. `unreadable` means the tier could not be consulted
 * at all, and the cascade STOPS — see `resolveScopedConnectionResult`.
 */
type OwnerCredentialRead =
  | { status: "found"; connection: ScopedConnection }
  | { status: "absent" }
  | { status: "schema_absent"; detail: string }
  | { status: "unreadable"; detail: string }

/**
 * The ONLY error codes that are allowed to mean "this shape does not exist yet,
 * fall through to the legacy path".
 *
 * These are Postgres SQLSTATEs and PostgREST's own schema-cache codes, and they
 * say something structural about the SCHEMA rather than about this request:
 *
 *   42703  undefined_column        — the owner-scope columns are not migrated in yet
 *   42P01  undefined_table         — the store itself is not there yet
 *   PGRST204 / PGRST205            — PostgREST cannot find that column / that table
 *
 * Everything else is `unreadable`, INCLUDING an error with no code at all. That
 * asymmetry is the whole point: `42501` (insufficient_privilege) is a refusal, a
 * timeout is a refusal, and an unrecognised failure is — as far as this resolver
 * can honestly say — a refusal too. Guessing "probably pre-migration" on an
 * unknown code is exactly the collapse this module is being fixed for, so the
 * unknown falls on the fail-closed side of the line.
 */
const SCHEMA_ABSENT_CODES = new Set(["42703", "42P01", "PGRST204", "PGRST205"])

function classifyReadError(error: { code?: string | null; message?: string | null }): OwnerCredentialRead {
  const code = error?.code ?? null
  const detail = `${code ?? "no-code"}: ${error?.message ?? "unknown read error"}`
  if (code && SCHEMA_ABSENT_CODES.has(code)) return { status: "schema_absent", detail }
  return { status: "unreadable", detail }
}

/**
 * Read ONE owner's active credential for a provider by owner scope.
 *
 * The three outcomes are kept apart on purpose. supabase-js RESOLVES a refused
 * query — a refusal arrives as a populated `error` with `data` null, which is
 * byte-for-byte how "no rows" arrives if you only destructure `data`. So `error`
 * is inspected FIRST and on its own, and only a genuinely empty result is
 * reported as `absent`.
 */
async function readOwnerCredential(
  ownerType: ConnectionScope,
  ownerId: string,
  provider: string,
  opts: { client?: { from: (table: string) => any } | null; includeInactive?: boolean; openKeys?: readonly string[] | "*" } = {},
): Promise<OwnerCredentialRead> {
  try {
    const svc = opts.client ?? createServiceClient()
    let q = svc
      .from("platform_credentials")
      .select("id, platform, api_key, access_token, refresh_token, account_id, account_name, api_url, config, is_active, token_expires_at")
      .eq("owner_type", ownerType)
      .eq("owner_id", ownerId)
      .in("platform", aliasesFor(provider))
    if (!opts.includeInactive) q = q.eq("is_active", true)
    const { data, error } = await q
      .order("last_tested_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()
    // A refusal and an absence are SEPARATE answers, and the error is read FIRST
    // and on its own. Collapsing them into `error || !data` is the defect.
    if (error) return classifyReadError(error)
    if (!data) return { status: "absent" }
    // A config secret (config.auth_token …) may be sealed too (wave 155, 155S1) — opened here like the columns below. A
    // caller that names more sealed keys (a partner key, a Page token) has exactly those opened as well.
    const config: Record<string, any> = openConfigSecrets(data.config, decryptSecret)
    for (const k of opts.openKeys === "*" ? Object.keys(config) : opts.openKeys ?? []) {
      if (typeof config[k] === "string" && config[k]) config[k] = decryptSecret(config[k]) ?? ""
    }
    return {
      status: "found",
      connection: {
        provider: canonicalProvider(data.platform),
        source: "platform_credentials",
        scope: ownerType === "agent" ? "agent" : "brokerage",
        credentialId: data.id,
        // Stored keys/tokens are enc:v1 envelopes (legacy plaintext passes through) — decrypt here.
        apiKey: decryptSecret(data.api_key ?? null),
        apiSecret: null,
        accessToken: decryptSecret(data.access_token ?? null),
        refreshToken: decryptSecret(data.refresh_token ?? null),
        accountId: data.account_id ?? null,
        accountName: data.account_name ?? null,
        apiUrl: data.api_url ?? null,
        config,
        isActive: true,
        // Carried so a caller can ask the connectivity agent whether this owner's
        // token is about to lapse — the owner-scoped cascade must not be the one
        // path that loses the expiry signal.
        tokenExpiresAt: data.token_expires_at ?? null,
        ownerType,
        ownerId,
      },
    }
  } catch (err) {
    // A THROW is a real failure — a dead client, a transport error, a service
    // client that could not be constructed. It used to be swallowed here behind a
    // note about a missing column, but a missing column does NOT throw: it comes
    // back as a classified `error` above. So this is `unreadable`, never a silent
    // fall-through.
    return {
      status: "unreadable",
      detail: `credential read threw for ${ownerType}:${ownerId} — ${(err as Error)?.message ?? "unknown error"}`,
    }
  }
}

/**
 * ONE OWNER'S STORED CONFIG, WITH THE NAMED SECRETS OPENED (wave 160) — for the four doors that show, test or use a stored
 * config rather than resolve a connection (the masked settings views, the integration test, the lead-form Page token). Same
 * reader, same owner pin; no cascade, so nothing is ever borrowed from a wider tier. The CALLER pins the owner from its
 * session (or, for a webhook, from the credential row the event matched) and has passed its own gate first. An inactive row
 * is read too: these doors are about what is stored.
 */
export async function readOwnerConfig(
  owner: { ownerType: ConnectionScope; ownerId: string },
  provider: string,
  openKeys: readonly string[] | "*",
  client?: { from: (table: string) => any } | null,
): Promise<{ status: "found"; config: Record<string, any> } | { status: "absent" } | { status: "unreadable"; detail: string }> {
  if (!owner.ownerId) return { status: "absent" }
  const read = await readOwnerCredential(owner.ownerType, owner.ownerId, provider, { client, includeInactive: true, openKeys })
  if (read.status === "found") return { status: "found", config: (read.connection.config ?? {}) as Record<string, any> }
  return read.status === "unreadable" ? read : { status: "absent" }
}

/**
 * Resolve a provider connection across the full ownership cascade, HONESTLY.
 * Most-specific owner wins; a tier that cannot be read stops the walk.
 *
 * Never throws — it returns `unreadable` instead, which is the point: the failure
 * is a value a caller can branch on rather than an exception twelve call sites
 * would have to learn to catch.
 */
export async function resolveScopedConnectionResult(
  provider: string,
  ctx: ScopeContext & { agentId?: string | null },
): Promise<ScopedConnectionResult> {
  // 1. New owner-scope cascade (agent → team → brokerage → platform, or vendor/contact → platform).
  for (const owner of scopeCascade(ctx)) {
    const read = await readOwnerCredential(owner.ownerType, owner.ownerId, provider)
    if (read.status === "found") return { status: CREDENTIAL_FOUND, connection: read.connection }
    if (read.status === "unreadable") {
      // STOP. Do NOT descend. A tier we could not read may well hold this actor's
      // own credential, and continuing would hand back a LESS specific owner's —
      // the team's, the brokerage's, or the product's own platform account — as if
      // it were theirs. Every caller reads a hit as a normal hit, so that is not a
      // visible failure, it is a silent substitution of one tenant's account for
      // another's. Refusing here costs one call; descending costs the wrong one.
      return { status: "unreadable", ownerType: owner.ownerType, ownerId: owner.ownerId, detail: read.detail }
    }
    // `absent` (no row) and `schema_absent` (the owner-scope shape is not migrated
    // in yet) both mean this tier genuinely has nothing to say. Only those two
    // continue the walk.
  }

  // 2. Legacy fallback — connection-manager (agent + brokerage credential stores). This
  //    keeps every existing connection working until m102 backfill + writes are in place.
  if (ctx.brokerageId) {
    let legacy: ConnectionResolutionResult
    try {
      legacy = await resolveConnectionResult({
        brokerageId: ctx.brokerageId,
        provider,
        agentUserId: ctx.agentUserId ?? undefined,
        agentId: ctx.agentId ?? undefined,
      })
    } catch (err) {
      // Defence in depth. `resolveConnectionResult` reports its own failures as
      // `unreadable` rather than throwing, so this should be unreachable — but a
      // resolver that "cannot throw" is a claim, and the fail-closed answer for a
      // claim that turns out to be wrong is still `unreadable`, never null.
      return {
        status: "unreadable",
        ownerType: null,
        ownerId: null,
        detail: `legacy credential resolution threw for ${provider} — ${(err as Error)?.message ?? "unknown error"}`,
      }
    }
    // THE LIMITATION THIS COMMENT USED TO RECORD IS CLOSED (wave 21). It read:
    // "`resolveConnection` itself destructures only `data`, so a REFUSED legacy
    // read still reaches us as an honest-looking null and cannot be distinguished
    // here… a throw is the part this file CAN report." All four of that
    // function's reads now destructure `error`, its precedence walk stops on a
    // refusal instead of descending, and it reports the state as a VALUE. So a
    // refused legacy read is reported as `unreadable` on the RESOLVED path —
    // which is the ordinary way a supabase read fails, and the only way it ever
    // failed. `unreadable` that only fires from a `catch` is the dead-branch
    // defect this codebase already paid for once.
    if (legacy.status === "unreadable") {
      return {
        status: "unreadable",
        ownerType: null,
        ownerId: null,
        detail: `legacy credential store unreadable for ${provider} — ${legacy.detail}`,
      }
    }
    if (legacy.status === CREDENTIAL_FOUND) {
      const conn = legacy.connection
      const ownerType: ConnectionScope = conn.scope === "agent" ? "agent" : "brokerage"
      const ownerId = ownerType === "agent" ? (ctx.agentUserId ?? "") : ctx.brokerageId
      return { status: CREDENTIAL_FOUND, connection: { ...conn, ownerType, ownerId } }
    }
  }

  return { status: "not_connected" }
}

/**
 * WAVE 155 (lane 155R8, directive D 152) — THE ONE DECISION RECORD AT THE CREDENTIALS SINK. A credential read whose origin is
 * STATED (a model / inbound proposal names `trustClass`) passes the pure sink rule (lib/kernel/action-ledger.ts ledgerToolCall)
 * BEFORE any credential row is read or decrypted: HOLD → one `access.decision.wait` row and `unreadable` (every caller already
 * fails closed on it); ALLOW → claim → cascade → settle on ONE row. The record carries the provider and the owner scope ONLY —
 * never a key, token or decrypted value (the settle reads `success` / `error`, which a connection does not carry).
 * An internal read (no origin — every caller today) writes NO row: 0 added round trips on the hottest read in the product; the
 * operation the credential unlocks is recorded at ITS sink. A stated origin with no tenant has nothing to record against → refused.
 */
/**
 * THE STATED-ORIGIN DOOR (wave 155). A credential asked for by anything that is not the caller's own deterministic code — a
 * model proposal, an inbound message, a document — comes through HERE, so the sink rule decides before a credential row is read
 * and one decision record is written. It is a separate function on purpose: a plain internal read (resolveScopedConnectionResult /
 * resolveScopedConnection) writes no row and must not be able to reach the record, so a read-only caller is read-only in the
 * source as well as at run time. As an optional parameter on the plain door, every reader of a connection looked like a writer
 * of the action ledger (two read-only server actions were counted as unowned writes by the arbitration census).
 * Production caller (wave 155, lane 155R25): an EXTERNAL AGENT's bearer-token request on the agentic API — the describe and
 * invoke routes (app/api/agentic-os/actions/[capability]/route.ts and …/invoke/route.ts) probe a user-connected capability
 * through lib/agentic-os/resolve-connected-capability.ts resolveConnectedCapabilityForOrigin, trust class model_output, cleared
 * by the named deterministic check (the token's scope). The record is proven by test:arbitration-sinks and test:proof-only-exports.
 */
export async function resolveScopedConnectionForOrigin(
  provider: string,
  ctx: ScopeContext & { agentId?: string | null },
  origin: Pick<ActionContext, "trustClass" | "sink" | "cycle">,
): Promise<ScopedConnectionResult> {
  return credentialAtSink(provider, ctx, origin, () => resolveScopedConnectionResult(provider, ctx))
}

async function credentialAtSink(
  provider: string,
  ctx: ScopeContext & { agentId?: string | null },
  origin: Pick<ActionContext, "trustClass" | "sink" | "cycle">,
  run: () => Promise<ScopedConnectionResult>,
): Promise<ScopedConnectionResult> {
  if (!ctx.brokerageId) return { status: "unreadable", ownerType: null, ownerId: null, detail: "credential request with a stated origin but no tenant — not read (nothing to record the decision against)" }
  const { ledgerToolCall, governanceRecord } = await import("@/lib/kernel/action-ledger")
  const approvalBasis = origin.sink?.verification?.kind === "authorized_human" ? "human_approval" : "policy_permitted"
  const r = await ledgerToolCall<ScopedConnectionResult>({
    brokerageId: ctx.brokerageId, action: "access.credential.read", channel: "credential_sink",
    actor: ctx.agentUserId ? { type: "user", userId: ctx.agentUserId } : { type: "system" }, subject: { type: "brokerage", id: ctx.brokerageId, ref: `credential:${provider}` },
    riskClass: "FINANCIAL", systemSource: "credential_read", cycle: origin.cycle ?? null, trustClass: origin.trustClass ?? null, approvalBasis,
    dependencies: [{ type: "provider_credential", id: null, version: provider }],
    sink: origin?.sink ?? null,
    detail: { provider, governance: governanceRecord({
      plane: "tool_boundary", verdict: "allow", scope: { brokerageId: ctx.brokerageId, teamId: ctx.teamId ?? null, userId: ctx.agentUserId ?? null },
      actor: { type: ctx.agentUserId ? "user" : "system", id: ctx.agentUserId ?? null }, entity: { type: "provider_credential", id: null, version: provider },
      objective: "access.credential.read", policyConstraints: ["sink rule (D 152): access / credentials", "owner_type + owner_id pin (readOwnerCredential)", "cascade stops on an unreadable tier"],
      rationale: `credential read for ${provider}; origin ${origin.trustClass ?? "unknown"}`, trustClass: origin.trustClass ?? null, approvalBasis, verification: origin.sink?.verification ?? null,
    }) },
  }, run)
  if ("status" in r) return r
  return { status: "unreadable", ownerType: null, ownerId: null, detail: `held at the credentials sink — ${r.error ?? "already handled"}` }
}

/**
 * Resolve a provider connection for an actor across the full ownership cascade. Most-specific
 * owner wins. Never throws — returns null when nothing is connected at any scope.
 *
 * COMPATIBILITY WRAPPER over `resolveScopedConnectionResult`, and it maps
 * `unreadable` to **null** deliberately:
 *
 *   · Every existing caller of this function reads null as "not connected" and
 *     takes a fallback it has already thought through — a platform env key, an
 *     honest refusal, a logged skip. Making the wrapper THROW on `unreadable`
 *     would turn one tier's outage into an uncaught exception inside SMS dispatch,
 *     e-sign, accounting egress and CRM sync, none of which have a handler for it.
 *     That is a behaviour change nobody reviewed, dressed as a bug fix.
 *
 *   · null is also the fail-CLOSED answer for this shape. The alternative is not
 *     "keep working" — it is "keep working with somebody else's credential", which
 *     is what the cascade used to do and what stopping on a refusal now prevents.
 *
 * The one behaviour that DID change for these callers is the one being fixed: an
 * unreadable AGENT tier now yields null instead of quietly falling through to the
 * team's, the brokerage's or the platform's credential. Callers that need to tell
 * "none" from "could not look" — starting with the RentCast eligibility gate —
 * call `resolveScopedConnectionResult` directly.
 */
export async function resolveScopedConnection(
  provider: string,
  ctx: ScopeContext & { agentId?: string | null },
): Promise<ScopedConnection | null> {
  const result = await resolveScopedConnectionResult(provider, ctx)
  return result.status === CREDENTIAL_FOUND ? result.connection : null
}

/**
 * WAVE 157 (lane 157C round 3) — THE PER-ACCOUNT SOCIAL STORE, THROUGH THIS DOOR. A tenant social connection
 * (social_media_accounts) is ONE account owned by ONE person, not a provider credential on the owner cascade above, so it has
 * its own read — but it lives HERE, beside readOwnerCredential, so the credential census sees one door rather than a decrypt in
 * every caller. Tenant pin always (brokerage_id), the row pin always (id), and the OWNER pin (user_id) whenever the caller acts
 * for a person (choosing a Page, listing their Pages). A refused read is `unreadable`, never "not connected" (§3). Internal,
 * deterministic callers only — no stated origin, so no decision row (the operation the token unlocks is recorded at its own sink:
 * the social publish ledger). Callers: lib/social/tenant-connection.ts, lib/social/coordinated-posting.ts.
 */
export type SocialAccountCredentialRead =
  | { status: "found"; account: { id: string; brokerageId: string; userId: string | null; platform: string; accountId: string | null; tokenExpiresAt: string | null; isActive: boolean; accessToken: string | null } }
  | { status: "absent" }
  | { status: "unreadable"; detail: string }

export async function readSocialAccountCredential(
  client: { from: (table: string) => any } | null,
  pin: { brokerageId: string; accountRowId: string; ownerUserId?: string | null },
): Promise<SocialAccountCredentialRead> {
  if (!pin.brokerageId || !pin.accountRowId) return { status: "absent" }
  try {
    const svc = client ?? createServiceClient()
    let q = svc.from("social_media_accounts")
      .select("id, brokerage_id, user_id, platform, account_id, access_token, token_expires_at, is_active")
      .eq("id", pin.accountRowId).eq("brokerage_id", pin.brokerageId)
    if (pin.ownerUserId) q = q.eq("user_id", pin.ownerUserId)
    const { data, error } = await q.maybeSingle()
    if (error) return { status: "unreadable", detail: `${error.code ?? "no-code"}: ${error.message ?? "social account read refused"}` }
    const row = data as Record<string, any> | null
    if (!row) return { status: "absent" }
    let accessToken: string | null = null
    try { accessToken = decryptSecret(row.access_token ?? null) } catch (e) { return { status: "unreadable", detail: `the stored token could not be opened (${(e as Error)?.message ?? "unknown"})` } }
    return { status: "found", account: { id: row.id, brokerageId: row.brokerage_id, userId: row.user_id ?? null, platform: String(row.platform ?? ""), accountId: row.account_id ?? null, tokenExpiresAt: row.token_expires_at ?? null, isActive: row.is_active === true, accessToken } }
  } catch (err) {
    return { status: "unreadable", detail: `social account read threw — ${(err as Error)?.message ?? "unknown error"}` }
  }
}
