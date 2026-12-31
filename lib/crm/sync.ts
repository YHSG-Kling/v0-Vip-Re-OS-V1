/**
 * CRM SYNC LAYER
 * lib/crm/sync.ts
 *
 * Single entry point for syncing a contact to the configured CRM provider.
 * Provider cascade: brokerage_integrations (provider_type = 'crm') → system default (ghl).
 * Call this in contacts.ts and lead-lifecycle.ts; never call goHighLevelService directly
 * from feature code outside this module.
 */

import { createClient } from "@/lib/supabase/server"
import { syncContactToGHL } from "@/services/goHighLevelService"
import { addGHLContactNote, logGHLCall } from "@/services/goHighLevelService"
import { resolveScopedConnection } from "@/lib/connections/resolve-scoped"
import { syncContactToFollowUpBoss } from "@/lib/crm/providers/followupboss"
import { syncContactToLofty } from "@/lib/crm/providers/lofty"
import { INTEGRATION_STATUS_CONNECTED } from "@/lib/integrations/integration-status"
import { upsertContactByEmail, createContact } from "@/lib/providers/hubspot/client"
import type { CrmContactInput, CrmSyncOutResult } from "@/lib/crm/providers/followupboss"

// TOMBSTONE: lib/crm/providers/hubspot.ts merged here (its one importer); this file is the survivor.
// lib/crm/providers/hubspot.ts
// HubSpot CRM sync-OUT connector. Egress only — pushes/updates a contact's details. Wave 71A:
// routes through the official `@hubspot/api-client` SDK adapter (lib/providers/hubspot/client.ts)
// instead of the connector-gateway. HubSpot auth is a Bearer private-app access token. We upsert
// by email via the batch upsert endpoint (idProperty=email); with no email we fall back to a
// plain create.

function toProperties(contact: CrmContactInput): Record<string, string> {
  const p: Record<string, string> = {
    firstname: contact.firstName,
    lastname: contact.lastName,
  }
  if (contact.email) p.email = contact.email
  if (contact.phone) p.phone = contact.phone
  if (contact.source) p.hs_analytics_source_data_1 = contact.source
  return p
}

export async function syncContactToHubSpot(contact: CrmContactInput, apiKey: string | null): Promise<CrmSyncOutResult> {
  if (!apiKey) return { success: false, requiresConfiguration: true, error: "HubSpot not connected (missing access token)" }

  const properties = toProperties(contact)

  // Upsert by email when we have one (HubSpot's idempotent contact identity), else create.
  if (contact.email) {
    const res = await upsertContactByEmail(apiKey, contact.email, properties)
    if (!res.ok) return { success: false, error: res.error ?? "HubSpot sync failed" }
    const id = res.data?.results?.[0]?.id
    return { success: true, contactId: id != null ? String(id) : undefined, action: "updated" }
  }

  const res = await createContact(apiKey, properties)
  if (!res.ok) return { success: false, error: res.error ?? "HubSpot sync failed" }
  return { success: true, contactId: res.data?.id != null ? String(res.data.id) : undefined, action: "created" }
}


export interface CRMContactPayload {
  firstName: string
  lastName: string
  email?: string
  phone?: string
  tags?: string[]
  source?: string
  brokerageId: string
  agentId?: string
}

export interface CRMSyncResult {
  success: boolean
  contactId?: string
  action?: "created" | "updated" | "skipped"
  providerKey: string
  error?: string
  requiresConfiguration?: boolean
}

/**
 * WHERE the sync-out's outcome is recorded (wave 141, lane 141D — owner: "errors shown to the
 * tenant as actionable (it is their integration)"): the credential row the provider was resolved
 * FROM, so the tenant's own settings surface can show "last sync failed: …" next to the key they
 * can fix. Null = the system-default GHL (platform env credential): platform-managed, so the
 * tenant sees sanitized capability status only and the evidence stays on api_response_logs.
 */
export type CrmCredentialRef =
  | { table: "agent_api_credentials"; match: { agent_id: string; service_name: string } }
  | { table: "brokerage_integrations"; match: { brokerage_id: string; provider_name: string } }
  | { table: "platform_credentials"; match: { owner_type: string; owner_id: string; platform: string } }

/**
 * PURE — the patch a sync-out outcome writes onto its credential row. Each table keeps ITS OWN
 * columns (no second vocabulary): agent_api_credentials.error_message / is_verified /
 * last_verified_at, brokerage_integrations.last_error / last_health_check_at (status is NOT
 * flipped — 'error' is the provider TEST's verdict on a credential, lib/integrations/
 * integration-status.ts; a transient push failure must not demote the tenant's CRM so the
 * next contact silently goes to the system default instead), platform_credentials.sync_error /
 * last_synced_at. A `requiresConfiguration` result is "nothing connected", not a failure of a
 * connection, and writes nothing.
 */
export function crmSyncOutcomePatch(
  table: CrmCredentialRef["table"],
  result: Pick<CRMSyncResult, "success" | "error" | "requiresConfiguration">,
  now: Date = new Date(),
): Record<string, unknown> | null {
  if (result.requiresConfiguration) return null
  const iso = now.toISOString()
  const failure = result.success ? null : (result.error ?? "sync failed").slice(0, 500)
  switch (table) {
    case "agent_api_credentials":
      return result.success
        ? { error_message: null, is_verified: true, last_verified_at: iso, updated_at: iso }
        : { error_message: failure, updated_at: iso }
    case "brokerage_integrations":
      return { last_error: failure, last_health_check_at: iso, updated_at: iso }
    case "platform_credentials":
      return result.success
        ? { sync_error: null, last_synced_at: iso, updated_at: iso }
        : { sync_error: failure, updated_at: iso }
  }
}

/** Apply crmSyncOutcomePatch to the resolved credential row. Best-effort by construction (the
 *  push already happened and is reported either way) but READ: a refused or zero-row stamp is
 *  logged with the table, never swallowed (CLAUDE.md §3 — a no-match resolves too). */
async function stampCrmSyncOutcome(
  client: { from: (t: string) => any },
  ref: CrmCredentialRef | null,
  result: Pick<CRMSyncResult, "success" | "error" | "requiresConfiguration" | "providerKey">,
): Promise<void> {
  if (!ref) return
  const patch = crmSyncOutcomePatch(ref.table, result)
  if (!patch) return
  const report = (data: unknown, error: { message: string } | null) => {
    if (error) console.error(`[crm-sync] outcome stamp on ${ref.table} (${result.providerKey}) was refused: ${error.message}`)
    else if (!data || (data as unknown[]).length === 0) console.error(`[crm-sync] outcome stamp on ${ref.table} (${result.providerKey}) matched no row`)
  }
  try {
    // One COMPLETE statement per store and outcome, each destructuring its own `{ data, error }` with a
    // LITERAL table name, LITERAL match columns and a LITERAL column object: the column census attributes
    // a write to a table only when it can see the name (`.from(ref.table)` hid agent_api_credentials.
    // error_message / last_verified_at's writer), the swallowed-refusal and silent-write censuses see a
    // refusal read only on the statement that writes, and the credential-migration census judges a
    // credential-store write by the keys it can see (a call-built payload is opaque). The keys are exactly
    // the ones crmSyncOutcomePatch computes (outcome columns, never a token); the values come from that
    // one pure builder so there is still ONE spelling of the outcome.
    if (ref.table === "agent_api_credentials") {
      if (result.success) {
        const { data, error } = await client.from("agent_api_credentials").update({ error_message: null, is_verified: true, last_verified_at: patch.last_verified_at, updated_at: patch.updated_at }).eq("agent_id", ref.match.agent_id).eq("service_name", ref.match.service_name).select("id")
        report(data, error)
      } else {
        const { data, error } = await client.from("agent_api_credentials").update({ error_message: patch.error_message, updated_at: patch.updated_at }).eq("agent_id", ref.match.agent_id).eq("service_name", ref.match.service_name).select("id")
        report(data, error)
      }
    } else if (ref.table === "brokerage_integrations") {
      const { data, error } = await client.from("brokerage_integrations").update({ last_error: patch.last_error, last_health_check_at: patch.last_health_check_at, updated_at: patch.updated_at }).eq("brokerage_id", ref.match.brokerage_id).eq("provider_name", ref.match.provider_name).select("id")
      report(data, error)
    } else if (result.success) {
      const { data, error } = await client.from("platform_credentials").update({ sync_error: null, last_synced_at: patch.last_synced_at, updated_at: patch.updated_at }).eq("owner_type", ref.match.owner_type).eq("owner_id", ref.match.owner_id).eq("platform", ref.match.platform).select("id")
      report(data, error)
    } else {
      const { data, error } = await client.from("platform_credentials").update({ sync_error: patch.sync_error, updated_at: patch.updated_at }).eq("owner_type", ref.match.owner_type).eq("owner_id", ref.match.owner_id).eq("platform", ref.match.platform).select("id")
      report(data, error)
    }
  } catch (e) {
    console.error(`[crm-sync] outcome stamp on ${ref.table} threw:`, e instanceof Error ? e.message : String(e))
  }
}

/**
 * Resolves the active CRM provider for a brokerage, then syncs the contact.
 * Falls through gracefully if no CRM is configured — never throws.
 */
export async function syncContactToCRM(
  payload: CRMContactPayload,
): Promise<CRMSyncResult> {
  const { brokerageId } = payload

  // ── EGRESS GATE (good data out): a contact with no name or no reachable
  // identifier is junk in a third party's system — the send is REFUSED and
  // ledgered, never pushed. The OS's outbound maps stay clean by CI, not hope.
  try {
    const { validateEgress, CRM_CONTACT_EGRESS_CONTRACT } = await import("@/lib/kernel/schema-adaptation")
    const verdict = validateEgress(CRM_CONTACT_EGRESS_CONTRACT, payload, [["email", "phone"]])
    if (!verdict.ok) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
      await recordSelfHeal(createServiceClient() as any, {
        brokerageId, domain: "data_flow",
        subject: `crm:${payload.email ?? payload.phone ?? payload.lastName ?? "unknown"}`,
        action: "none", outcome: "escalated",
        detail: { flow: "egress_rejected", connector: "crm", missing: verdict.missing, reason: "outbound CRM push refused — the payload is missing the identity a third-party map needs" },
      })
      return { success: false, providerKey: "egress_gate", error: `Push refused — missing: ${verdict.missing.join(", ")}` }
    }
  } catch { /* the gate is best-effort; a gate error never blocks a valid sync */ }

  // ── Resolve active CRM provider: the AGENT's own CRM first (per-agent stack), then the
  //    brokerage default (brokerage_integrations), then the system default. ───────────────
  let providerKey = "ghl" // system default
  // The row the provider was resolved FROM — where this push's outcome is recorded (141D).
  let credentialRef: CrmCredentialRef | null = null
  let stampClient: { from: (t: string) => any } | null = null

  try {
    const supabase = await createClient()
    stampClient = supabase

    if (payload.agentId) {
      const { data: agentCrm } = await supabase
        .from("agent_api_credentials")
        .select("service_name")
        .eq("agent_id", payload.agentId)
        .eq("service_type", "crm_sync")
        .eq("is_active", true)
        .limit(1)
        .maybeSingle()
      if (agentCrm?.service_name) {
        providerKey = agentCrm.service_name
        credentialRef = { table: "agent_api_credentials", match: { agent_id: payload.agentId, service_name: agentCrm.service_name } }
      }
    }

    if (providerKey === "ghl") {
      const { data: integration } = await supabase
        .from("brokerage_integrations")
        .select("provider_name, status")
        .eq("brokerage_id", brokerageId)
        .eq("provider_type", "crm")
        .eq("status", INTEGRATION_STATUS_CONNECTED)
        .maybeSingle()
      if (integration?.provider_name) {
        providerKey = integration.provider_name
        credentialRef = { table: "brokerage_integrations", match: { brokerage_id: brokerageId, provider_name: integration.provider_name } }
      }
    }

    // Owner-scoped connection (the per-tier Connection Center writes CRM creds to
    // platform_credentials by owner scope). Detect a CRM provider connected at the AGENT's own
    // scope first, then the brokerage's, so a Connection-Center CRM selection is honored. Only
    // applies when nothing more specific was selected above.
    if (providerKey === "ghl") {
      const crmPlatforms = ["gohighlevel", "ghl", "followupboss", "lofty", "hubspot"]
      let userId: string | null = null
      if (payload.agentId) {
        const { data: agentRow } = await supabase.from("agents").select("user_id").eq("id", payload.agentId).maybeSingle()
        userId = (agentRow?.user_id as string | null) ?? null
      }
      const owners: Array<{ ownerType: string; ownerId: string }> = []
      if (userId) owners.push({ ownerType: "agent", ownerId: userId })
      owners.push({ ownerType: "brokerage", ownerId: brokerageId })
      for (const owner of owners) {
        const { data: scopedCrm } = await supabase
          .from("platform_credentials")
          .select("platform")
          .eq("owner_type", owner.ownerType)
          .eq("owner_id", owner.ownerId)
          .in("platform", crmPlatforms)
          .eq("is_active", true)
          .limit(1)
          .maybeSingle()
        if (scopedCrm?.platform) {
          providerKey = scopedCrm.platform === "gohighlevel" ? "ghl" : scopedCrm.platform
          credentialRef = { table: "platform_credentials", match: { owner_type: owner.ownerType, owner_id: owner.ownerId, platform: scopedCrm.platform } }
          break
        }
      }
    }
  } catch {
    // Non-blocking — fall through to system default
  }

  // Normalize the GoHighLevel alias so a brokerage_integrations.provider_name of "gohighlevel"
  // (vs the literal "ghl") still dispatches to the GHL path instead of "unsupported".
  if (providerKey === "gohighlevel") providerKey = "ghl"

  // ── Dispatch to the resolved provider ────────────────────────────────────────
  if (providerKey === "ghl") {
    try {
      // Resolve the TENANT's own GHL credential through the unified cascade
      // (agent → team → brokerage → platform_credentials, legacy fallback), so a
      // GHL connected via the Connection Center or /settings/crm dispatches with
      // the tenant's key + locationId instead of only the platform env credential.
      let ghlOverride: { apiKey: string; locationId: string; brokerageId: string } | undefined
      try {
        let agentUserId: string | null = null
        if (payload.agentId) {
          const supabase = await createClient()
          const { data: agentRow } = await supabase.from("agents").select("user_id").eq("id", payload.agentId).maybeSingle()
          agentUserId = (agentRow?.user_id as string | null) ?? null
        }
        const conn = await resolveScopedConnection("ghl", { agentUserId, brokerageId, agentId: payload.agentId }).catch(() => null)
        const locationId =
          conn?.accountId ??
          (conn?.config?.locationId as string | undefined) ??
          (conn?.config?.location_id as string | undefined) ??
          null
        if (conn?.apiKey && locationId) {
          // The tenant's OWN GHL: book the call to the tenant (api_response_logs.brokerage_id).
          ghlOverride = { apiKey: conn.apiKey, locationId, brokerageId }
        }
      } catch { /* fall back to the platform env credential */ }

      const result = await syncContactToGHL({
        firstName: payload.firstName,
        lastName: payload.lastName,
        email: payload.email,
        phone: payload.phone,
        tags: payload.tags ?? [],
        source: payload.source ?? "kernel",
      }, ghlOverride)

      if (result.requiresConfiguration) {
        // GHL not configured — soft failure, do not block the caller
        return { success: false, providerKey, requiresConfiguration: true, error: result.error }
      }

      const out: CRMSyncResult = {
        success: result.success,
        contactId: result.contactId,
        action: result.action as "created" | "updated" | undefined,
        providerKey,
        error: result.error,
      }
      // Only a TENANT-credentialed push is stamped on the tenant's row; the system-default
      // (platform env) push has no tenant row to carry it and the tenant sees status only.
      if (ghlOverride && stampClient) await stampCrmSyncOutcome(stampClient, credentialRef, out)
      return out
    } catch (err: any) {
      return { success: false, providerKey, error: err?.message ?? "GHL sync failed" }
    }
  }

  // ── Follow Up Boss + Lofty + HubSpot — sync-OUT via the connector-gateway ─────
  if (providerKey === "followupboss" || providerKey === "lofty" || providerKey === "hubspot") {
    // Credential via the unified owner cascade (agent → team → brokerage → platform, legacy
    // fallback preserved) so a Connection-Center CRM connection at any scope is honored.
    let agentUserId: string | null = null
    if (payload.agentId) {
      const supabase = await createClient()
      const { data: agentRow } = await supabase.from("agents").select("user_id").eq("id", payload.agentId).maybeSingle()
      agentUserId = (agentRow?.user_id as string | null) ?? null
    }
    const conn = await resolveScopedConnection(providerKey, { agentUserId, brokerageId, agentId: payload.agentId }).catch(() => null)
    // WAVE 159 (159I, OC-27): the lead source the TENANT's own CRM shows. A caller that named one keeps it; otherwise it is the
    // brokerage's own name (brokerages.name — the tenant's brand). Never the platform's name and never a code token ("kernel"
    // was sent here). The name unreadable or unset → no source label at all (the CRM shows its own default). A push with no
    // request scope (a cron or reactor caller, where the session client cannot be built) also sends no label — the label is
    // cosmetic, so it never blocks the push that worked before it existed.
    let tenantLabel: string | undefined
    if (!payload.source && brokerageId) {
      try {
        const labelDb = await createClient()
        const { data: b, error: bErr } = await labelDb.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
        if (!bErr) tenantLabel = String((b as { name?: string | null } | null)?.name ?? "").trim() || undefined
      } catch {
        tenantLabel = undefined
      }
    }
    const contact = {
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      phone: payload.phone,
      source: payload.source ?? tenantLabel,
      tags: payload.tags ?? [],
    }
    // The tenant's own CRM: every gateway call is booked to the tenant (api_response_logs).
    // HubSpot rides its official SDK adapter (lib/providers/hubspot/client.ts), which does not
    // pass through the gateway — its outcome is still stamped on the tenant's row below.
    const scope = { brokerageId }
    const result =
      providerKey === "followupboss"
        ? await syncContactToFollowUpBoss(contact, conn?.apiKey ?? null, scope)
        : providerKey === "hubspot"
          ? await syncContactToHubSpot(contact, conn?.apiKey ?? null)
          : await syncContactToLofty(contact, conn?.apiKey ?? null, conn?.apiUrl ?? null, scope)
    const out: CRMSyncResult = {
      success: result.success,
      contactId: result.contactId,
      action: result.action,
      providerKey,
      error: result.error,
      requiresConfiguration: result.requiresConfiguration,
    }
    if (stampClient) await stampCrmSyncOutcome(stampClient, credentialRef, out)
    return out
  }

  // Future CRM providers (Salesforce, etc.) go here — HONESTLY UNAVAILABLE: a provider name a
  // tenant row carries but this layer cannot dispatch is reported as unsupported, never silently
  // routed to the system default. The outcome is stamped on the tenant's row so they see it.
  const unsupported: CRMSyncResult = {
    success: false,
    providerKey,
    error: `CRM provider "${providerKey}" is not yet supported in the sync layer.`,
  }
  if (stampClient) await stampCrmSyncOutcome(stampClient, credentialRef, unsupported)
  return unsupported
}

// ─── THE CONTACT-NOTE MIRROR (wave 157, lane 157O.3 — D25 merge-before-retire, W157-39) ─────────────────────────────────────
// MERGED HERE FROM app/actions/communications.ts addContactNote (retired; tombstone there). That namesake was the ONE path that
// pushed a contact note OUTWARD to GoHighLevel (syncContactToGHL + addGHLContactNote); nothing called it, so a note written in the
// product never reached the tenant's CRM. Its unique capability now rides the canonical note writer (app/actions/contacts.ts
// addContactNote → this function), on the ONE sanctioned sync-out module, with what the old path lacked:
//   · the TENANT's own GHL credential (agent → team → brokerage) — the old path used the PLATFORM env credential, so every tenant's
//     note bodies landed in the product's own GHL location, not the tenant's CRM. A connection resolved at platform scope is refused
//     here for the same reason (a tenant's note never goes to the platform's location).
//   · a PRIVATE note (contact_notes.is_private) never leaves the OS — the old path had no privacy flag at all.
//   · the same egress identity gate syncContactToCRM applies (a name plus an email or phone), refusing junk before any call.
//   · ONE receipt per note on agent_action_ledger (`contact.note.crm_sync`, idempotency key per note id): at most once; a provider
//     timeout settles `unknown` and is never blindly re-pushed (the ledger refuses the replay until it is reconciled).
// Not migrated, deliberately: the old path's `category` argument (no column, never persisted) and its local insert (the canonical
// writer IS the local insert).

export type CRMNoteSyncStatus = "synced" | "skipped" | "failed"
export interface CRMNoteSyncResult {
  status: CRMNoteSyncStatus
  providerKey: string
  externalContactId?: string | null
  externalNoteId?: string | null
  /** True when the tenant HAS its own CRM connected but this module has no note / call push for that provider yet. */
  unsupportedProvider?: boolean
  /** Plain words a person can act on (never a provider stack). */
  reason?: string
}

/** The owner tiers whose CRM credential is the TENANT's own (never the platform's location). */
const TENANT_CRM_OWNER_TYPES: ReadonlySet<string> = new Set(["agent", "team", "brokerage"])
/** The CRMs a tenant can connect whose sync-out here is CONTACT-ONLY (no note / activity push exists in this tree yet). */
const CONTACT_ONLY_CRMS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "followupboss", label: "Follow Up Boss" }, { key: "lofty", label: "Lofty" }, { key: "hubspot", label: "HubSpot" },
]

type TenantCrmCredential =
  | { status: "connected"; provider: string; ownerType: string; apiKey: string; ghl: { apiKey: string; locationId: string; brokerageId: string } | null }
  | { status: "none" }
  | { status: "unreadable"; reason: string }

/**
 * THE ONE TENANT-CREDENTIAL RULE for an activity mirror (wave 157, lane 157O.3) — used by the note mirror AND the call mirror.
 * Resolves `provider` through the unified owner cascade (resolveScopedConnection) and accepts it ONLY when it was found at the
 * tenant's own scope (agent / team / brokerage): a connection resolved at PLATFORM scope is the product's own account, and a
 * tenant's note or call log never goes there. For GoHighLevel the location id is required too.
 */
async function resolveTenantCrmCredential(
  provider: string,
  ctx: { brokerageId: string; actorUserId: string; agentId?: string | null },
): Promise<TenantCrmCredential> {
  let conn: Awaited<ReturnType<typeof resolveScopedConnection>> = null
  try {
    conn = await resolveScopedConnection(provider, { agentUserId: ctx.actorUserId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? undefined })
  } catch (e) {
    return { status: "unreadable", reason: (e as Error)?.message ?? "unknown" }
  }
  if (!conn?.apiKey || !TENANT_CRM_OWNER_TYPES.has(String(conn.ownerType))) return { status: "none" }
  if (provider === "ghl") {
    const locationId = conn.accountId ?? (conn.config?.locationId as string | undefined) ?? (conn.config?.location_id as string | undefined) ?? null
    if (!locationId) return { status: "none" }
    return { status: "connected", provider, ownerType: String(conn.ownerType), apiKey: conn.apiKey, ghl: { apiKey: conn.apiKey, locationId, brokerageId: ctx.brokerageId } }
  }
  return { status: "connected", provider, ownerType: String(conn.ownerType), apiKey: conn.apiKey, ghl: null }
}

type MirrorContact = { firstName: string | null; lastName: string | null; email?: string | null; phone?: string | null }

/**
 * The shared mirror: tenant credential → egress identity gate → ONE ledgered push (idempotency key per record) → a result a
 * person can read. GoHighLevel is the only provider with a note / call push in this tree; a tenant whose own CRM is another
 * provider gets `skipped` with `unsupportedProvider` and words that say so (shown once on the page), never a silent skip.
 */
async function mirrorActivityToCRM(input: {
  kind: "note" | "call"
  brokerageId: string
  actorUserId: string
  agentId?: string | null
  recordId: string
  contact: MirrorContact
  push: (ghlContactId: string, override: { apiKey: string; locationId: string; brokerageId: string }) => Promise<{ success: boolean; id?: string | null; error?: string }>
}): Promise<CRMNoteSyncResult> {
  const what = input.kind === "note" ? "note" : "call log"
  const contactPayload = {
    firstName: input.contact.firstName ?? "",
    lastName: input.contact.lastName ?? "",
    email: input.contact.email ?? undefined,
    phone: input.contact.phone ?? undefined,
  }
  try {
    const { validateEgress, CRM_CONTACT_EGRESS_CONTRACT } = await import("@/lib/kernel/schema-adaptation")
    const verdict = validateEgress(CRM_CONTACT_EGRESS_CONTRACT, contactPayload, [["email", "phone"]])
    if (!verdict.ok) return { status: "skipped", providerKey: "egress_gate", reason: `Not sent to your CRM — the contact is missing ${verdict.missing.join(", ")}.` }
  } catch { /* the gate is best-effort, exactly as in syncContactToCRM */ }

  const ctx = { brokerageId: input.brokerageId, actorUserId: input.actorUserId, agentId: input.agentId ?? null }
  const cred = await resolveTenantCrmCredential("ghl", ctx)
  if (cred.status === "unreadable") return { status: "failed", providerKey: "ghl", reason: `Your CRM connection could not be read (${cred.reason}); the ${what} is saved here.` }
  if (cred.status === "none" || !cred.ghl) {
    for (const p of CONTACT_ONLY_CRMS) {
      const other = await resolveTenantCrmCredential(p.key, ctx)
      if (other.status === "connected") {
        return { status: "skipped", providerKey: p.key, unsupportedProvider: true, reason: `Your CRM connection (${p.label}) does not accept ${what}s from here yet — the ${what} is saved here.` }
      }
    }
    return { status: "skipped", providerKey: "ghl", reason: `No CRM that accepts ${what}s is connected for your account — the ${what} is saved here only.` }
  }
  const override = cred.ghl

  const run = async (): Promise<{ success: boolean; error?: string; result: CRMNoteSyncResult }> => {
    const synced = await syncContactToGHL({ ...contactPayload, source: input.kind }, override)
    if (!synced.success || !synced.contactId) {
      const reason = `Your CRM did not accept the contact (${synced.error ?? "no contact id returned"}); the ${what} is saved here.`
      return { success: false, error: reason, result: { status: "failed", providerKey: "ghl", reason } }
    }
    const posted = await input.push(synced.contactId, override)
    if (!posted.success) {
      const reason = `Your CRM did not accept the ${what} (${posted.error ?? "no id returned"}); the ${what} is saved here.`
      return { success: false, error: reason, result: { status: "failed", providerKey: "ghl", externalContactId: synced.contactId, reason } }
    }
    return { success: true, result: { status: "synced", providerKey: "ghl", externalContactId: synced.contactId, externalNoteId: posted.id ?? null } }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const action = input.kind === "note" ? "contact.note.crm_sync" : "contact.call.crm_sync"
  const out = await ledgerSessionAction({
    brokerageId: input.brokerageId,
    action,
    actor: { type: "user", userId: input.actorUserId },
    subject: { type: input.kind === "note" ? "contact_note" : "activity", id: input.recordId },
    idempotencyKey: `${action}:${input.recordId}`,
    riskClass: "LOW_RISK_WRITE",
    reasonCode: "HUMAN_REQUESTED",
    channel: "crm",
    detail: { provider: "ghl", owner_type: cred.ownerType },
  }, run)
  const carried = (out as { result?: CRMNoteSyncResult }).result
  if (carried) return carried
  // A non-acting claim (replay / unknown / in flight / refused) — the push did NOT run again.
  return { status: "failed", providerKey: "ghl", reason: (out as { error?: string }).error ?? `This ${what}'s CRM sync was already attempted.` }
}

export async function syncContactNoteToCRM(input: {
  brokerageId: string
  /** users.id of the person who wrote the note (the actor) — the agent tier of the credential cascade. */
  actorUserId: string
  /** contacts.agent_id (agents.id) — carried to the cascade like syncContactToCRM's payload.agentId. */
  agentId?: string | null
  noteId: string
  note: string
  isPrivate: boolean
  contact: MirrorContact
}): Promise<CRMNoteSyncResult> {
  if (input.isPrivate) return { status: "skipped", providerKey: "none", reason: "Private notes stay in the OS — they are never sent to an external CRM." }
  if (!input.brokerageId || !input.noteId || !input.note?.trim()) return { status: "skipped", providerKey: "none", reason: "Nothing to sync." }
  return mirrorActivityToCRM({
    kind: "note", brokerageId: input.brokerageId, actorUserId: input.actorUserId, agentId: input.agentId, recordId: input.noteId, contact: input.contact,
    push: async (ghlContactId, override) => { const r = await addGHLContactNote(ghlContactId, input.note.trim(), override); return { success: r.success, id: (r as { noteId?: string }).noteId ?? null, error: (r as { error?: string }).error } },
  })
}

/**
 * THE CALL-LOG MIRROR (wave 157, lane 157O.3). app/actions/communications.ts logCall pushed every tenant's call to GoHighLevel on
 * the PLATFORM env credential (the product's own location) and logged the call locally ONLY when that push succeeded — a tenant
 * with no GHL could not log a call at all. The call is now logged locally first (the record of fact) and mirrored here, under the
 * same tenant-credential rule as the note mirror, one push per activity row (contact.call.crm_sync).
 */
export async function syncContactCallToCRM(input: {
  brokerageId: string
  actorUserId: string
  agentId?: string | null
  activityId: string
  contact: MirrorContact
  call: { direction: "inbound" | "outbound"; duration?: number; recordingUrl?: string; notes?: string; outcome?: "answered" | "voicemail" | "no_answer" | "busy" }
}): Promise<CRMNoteSyncResult> {
  if (!input.brokerageId || !input.activityId) return { status: "skipped", providerKey: "none", reason: "Nothing to sync." }
  return mirrorActivityToCRM({
    kind: "call", brokerageId: input.brokerageId, actorUserId: input.actorUserId, agentId: input.agentId, recordId: input.activityId, contact: input.contact,
    push: async (ghlContactId, override) => { const r = await logGHLCall({ contactId: ghlContactId, ...input.call }, override); return { success: r.success, id: (r as { callId?: string }).callId ?? null, error: (r as { error?: string }).error } },
  })
}
