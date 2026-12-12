'use server'

import { createServiceClient } from "@/lib/supabase/service"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"
// ★ ACT-AS WRITE SEAM ★ — every gate below resolves the EFFECTIVE identity
// (the impersonated seat when platform staff act as the tenant) through the
// acting-context seam instead of reading the RAW auth user's row, which under
// act-as is the staff row (brokerage_id NULL) and refused every call here.
// Writers gate through resolveWriteContext (read_only refused, re-validated at
// call time); readers through resolveActingContext. The admin predicate
// (resolveTenantAdmin) is unchanged and evaluates the IMPERSONATED identity —
// the investigator inherits that seat's authority, never exceeds it.
import { resolveActingContext, resolveWriteContext } from "@/lib/platform/acting-context"
import { getGlobalSettings as kernelGetGlobalSettings, type GlobalSettingsRow } from "@/lib/kernel/global-settings"

export interface WidgetScope {
  owner_type: "brokerage" | "team" | "agent"
  owner_id: string
  display_name: string
}

// ─── THE BROKERAGE'S GLOBAL SETTINGS — ONE READ, TWO FAILURE CONTRACTS ──────────────────────────────────────────────────────
// MERGED (orphan doctrine §1.1, CLAUDE.md §6, architectural law 2 "one canonical path"; wave 159, lane 159P).
// app/actions/settings/get-global-settings.ts was a second door to this same read: resolveActingContext, then the kernel's
// brokerage-scoped getGlobalSettings with the EFFECTIVE user id and the acting db (the kernel self-seeds the row on first
// access). The file is deleted and its one export, getGlobalSettings, lives here with everything it carried:
//   - its read-side act-as seam (resolveActingContext, never the write seam — a read_only grant may still look);
//   - DEFAULT_GLOBAL_SETTINGS, word for word, returned when there is no session or the read fails, so the settings pages
//     render read-only defaults instead of erroring;
//   - its error log on a failed read.
// The two exports differ ONLY in how they fail, and each has live callers that depend on it: fetchGlobalSettings throws the
// seam's own error (app/components/settings/ChatWidgetScopeCard.tsx); getGlobalSettings never throws (the General and
// Branding settings pages and NotificationChannelsCard). Both now run the one read below.
// Parity: scripts/wave159-p-guard.ts §6 drives both doors through this file; scripts/ledger-receipts-visible-guard.ts drives
// the seed receipt through both.

// Default settings returned when the caller cannot load a real, brokerage-scoped
// row (e.g. not signed in, or not an admin/broker). The settings pages that use
// this render read-only defaults in that case rather than erroring.
const DEFAULT_GLOBAL_SETTINGS = {
  // WAVE 159 (159I, owner OC-27): app_name is the TENANT's client-facing name (lib/kernel/global-settings.ts seeds it from the
  // brokerage's own name). With no session there is no tenant to name — empty, never the platform's or a subscriber's name.
  app_name: '',
  app_logo_url: null,
  primary_color: '#2563eb',
  secondary_color: '#1e40af',
  font_family: 'Inter',
  fiscal_year_start: 1,
  timezone: 'America/New_York',
  date_format: 'MM/DD/YYYY',
  currency_symbol: '$',
  email_notifications_enabled: true,
  sms_notifications_enabled: false,
  push_notifications_enabled: false,
}

/** THE ONE READ behind both doors: the EFFECTIVE identity's brokerage row, through the kernel (single source of truth). */
async function readActingGlobalSettings(): Promise<{ ok: true; row: GlobalSettingsRow } | { ok: false; error: string }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) return { ok: false, error: ctx.error ?? "Not authenticated" }
  return { ok: true, row: await kernelGetGlobalSettings({ userId: ctx.userId, db: ctx.db }) }
}

/** The throwing door: no session is an error the caller shows. */
export async function fetchGlobalSettings(): Promise<GlobalSettingsRow> {
  const read = await readActingGlobalSettings()
  if (!read.ok) {
    throw new Error(read.error)
  }
  return read.row
}

/** The never-throwing door: no session or a failed read renders the read-only defaults. */
export async function getGlobalSettings() {
  try {
    const read = await readActingGlobalSettings()
    if (!read.ok) return DEFAULT_GLOBAL_SETTINGS
    return read.row
  } catch (error) {
    console.error('[settings] Error fetching global settings:', error)
    return DEFAULT_GLOBAL_SETTINGS
  }
}

// ─── REMOVED in the orphan burn-down (w2s3) ─────────────────────────────────
//
// `updateSettings(updates)` — MERGED-THEN-DELETED.
// SURVIVOR: app/actions/settings/update-global-settings.ts:updateGlobalSettings
// — the action the settings UI actually calls (BrandingForm,
// GeneralSettingsForm, NotificationChannelsCard).
//
// Nothing needed merging: the survivor writes the same twelve fields, delegates
// to the same kernel function, returns `{ error }` instead of throwing, and
// translates the kernel's "Forbidden" into a real sentence.
//
// It was deleted rather than left because it was a MASS-ASSIGNMENT hole. Its
// only restriction on which columns could be written was the TypeScript
// `Partial<Pick<GlobalSettingsRow, …>>` signature — and types are erased at
// runtime. A `"use server"` export receives whatever the caller POSTs, and this
// function passed that object straight through to
// `updateGlobalSettings({ updates })`, which spreads it into
// `.update({ ...params.updates })`. So any column on `global_settings` was
// writable, including the secrets the kernel's own comment says must never be
// written here — verified live on hrvaqgvukzxfskkcrwbt: `smtp_host`,
// `smtp_username`, `smtp_password`, `airtable_api_key`, `ghl_api_key`,
// `zapier_api_key`. Pointing a brokerage's SMTP credentials at another relay is
// a mail-interception primitive.
//
// The survivor is safe from the same input because it copies field-by-field out
// of a runtime `ALLOWED_FIELDS` const. That allow-list is the actual control;
// the type never was.
//
// `getPlatformVideoProvider()` / `setPlatformVideoProvider()` — DELETED.
// BUSINESS RULE (unchanged, platform-locked): the avatar/explainer video engine
// is D-ID + ElevenLabs ONLY; HeyGen is not selectable. The getter was a public
// HTTP endpoint whose entire body was `return "did"` — a network round-trip to
// learn a compile-time constant — and the setter was a public no-op that
// accepted a provider argument and silently discarded it, which is precisely
// the "reports success, changes nothing" class this audit exists to remove.
// `getPlatformVideoProvider` had no caller — its only mentions in the tree are
// prose in `lib/kernel/video.ts` and `lib/video/intro-video-reactor.ts` restating
// the rule, and both files already hard-code D-ID structurally.
//
// `setPlatformVideoProvider` DID have one live caller, and it is the reason the
// no-op mattered: `app/settings/providers/page.tsx` called it from a
// "Save Provider Settings" button and then rendered "Saved". A superadmin was
// told a platform setting had been persisted when the function had discarded its
// argument and written nothing. That button and its handler were removed with
// this deletion — the card is platform-locked and offers no vendor choice, so
// there was never anything for it to save.
//
// Platform video config that IS settable — channel enablement platform-wide —
// lives at `lib/platform/platform-providers.ts:setPlatformProviderOverride`,
// which writes real `provider_overrides` rows at scope_type='superadmin'. The
// VENDOR remains locked to D-ID + ElevenLabs there as well.
//
// The rule is unchanged; two dead endpoints and one lying button are gone.

export async function fetchWidgetScope(): Promise<WidgetScope | null> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) throw new Error(ctx.error)
  if (!ctx.brokerageId) return null
  // Widget scope is brokerage-wide admin config, and the read below uses a SERVICE
  // client — so THIS gate is the only gate. resolveTenantAdmin, not the sync
  // predicate: it also honours a role GRANT, which is what public.is_brokerage_admin()
  // has done since m466. The acting db is passed deliberately: the cookie client
  // for a normal tenant user (RLS still applies underneath, and
  // user_role_assignments_select_own lets a caller read their own grants), the
  // service client under act-as so the IMPERSONATED identity's grants are readable.
  const scopeAdmin = await resolveTenantAdmin(ctx.db, ctx.userId, {
    user_type: ctx.userType,
    brokerage_id: ctx.brokerageId,
  })
  // A refused grant read is NOT "you are not an admin" — say which it was rather
  // than returning null, which this surface renders as "no widget scope configured".
  if (!scopeAdmin.ok) throw new Error(`Could not resolve your permissions: ${scopeAdmin.error}`)
  if (!scopeAdmin.isTenantAdmin) return null

  const serviceClient = createServiceClient()
  const { data: settingsRow } = await serviceClient
    .from("global_settings")
    .select("additional_settings")
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()

  return (settingsRow?.additional_settings as any)?.widget_scope ?? null
}

export async function updateWidgetScope(scope: WidgetScope): Promise<void> {
  // ACT-AS WRITE SEAM — read_only impersonation is refused here, before the
  // service-client write below (which THIS gate alone protects).
  const ctx = await resolveWriteContext()
  // Braced so the honesty guard's literal scan cannot cross into the next
  // check's message — the relay throws the seam's own error, not a fixed noun.
  if (!ctx.ok) { throw new Error(ctx.error) }
  if (!ctx.brokerageId) throw new Error("Brokerage not found")
  // Only a brokerage administrator may change brokerage-wide widget scope — by
  // user_type OR by a tenant role grant, the same two ways RLS decides it.
  // Evaluated against the EFFECTIVE (impersonated) identity.
  const writeAdmin = await resolveTenantAdmin(ctx.db, ctx.userId, {
    user_type: ctx.userType,
    brokerage_id: ctx.brokerageId,
  })
  if (!writeAdmin.ok) throw new Error(`Could not resolve your permissions: ${writeAdmin.error}`)
  if (!writeAdmin.isTenantAdmin) throw new Error("Only a brokerage administrator can change widget scope")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr: unknown = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "tenant.widget_scope.update", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { owner_type: scope.owner_type, owner_id: scope.owner_id } }, async () => {

  const serviceClient = createServiceClient()
  const { data: settingsRow } = await serviceClient
    .from("global_settings")
    .select("id, additional_settings")
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (!settingsRow) throw new Error("Global settings not found")

  const existing = (settingsRow.additional_settings as Record<string, unknown>) ?? {}
  // supabase-js RESOLVES a failed write — destructure and surface the error.
  const { error: updateError } = await serviceClient
    .from("global_settings")
    .update({ additional_settings: { ...existing, widget_scope: scope } })
    .eq("id", settingsRow.id)
  if (updateError) throw new Error(`Could not save the widget scope: ${updateError.message}`)
  })
  if (lr && typeof lr === "object" && "error" in lr) throw new Error(String((lr as { error?: string }).error ?? "The widget scope change was not recorded"))
}

export async function fetchWidgetAgentsAndTeams(): Promise<{
  agents: Array<{ id: string; name: string }>
  teams: Array<{ id: string; name: string }>
}> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) throw new Error(ctx.error)
  if (!ctx.brokerageId) return { agents: [], teams: [] }
  // The full brokerage roster is admin config for the widget scope picker, read
  // through a SERVICE client — so this gate is the only gate, and it must admit
  // the grant-held admin that RLS already admits. Evaluated on the EFFECTIVE
  // (impersonated) identity through the acting db.
  const rosterAdmin = await resolveTenantAdmin(ctx.db, ctx.userId, {
    user_type: ctx.userType,
    brokerage_id: ctx.brokerageId,
  })
  // An empty roster is what this surface shows for "not an admin"; a REFUSED read
  // must not be dressed up as that.
  if (!rosterAdmin.ok) throw new Error(`Could not resolve your permissions: ${rosterAdmin.error}`)
  if (!rosterAdmin.isTenantAdmin) return { agents: [], teams: [] }

  const serviceClient = createServiceClient()
  const [agentsRes, teamsRes] = await Promise.all([
    serviceClient
      .from("users")
      .select("id, first_name, last_name")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("user_type", "agent")
      .order("first_name"),
    serviceClient
      .from("teams")
      .select("id, name")
      .eq("brokerage_id", ctx.brokerageId)
      .order("name"),
  ])

  return {
    agents: (agentsRes.data ?? []).map((a) => ({
      id: a.id,
      name: `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim(),
    })),
    teams: (teamsRes.data ?? []).map((t) => ({ id: t.id, name: t.name ?? t.id })),
  }
}

// ─── BYO-CARRIER POLICY ──────────────────────────────────────────────────────
// Whether the subscriber lets their MANAGED agents bring their own phone/SMS
// carrier. Stored on global_settings.additional_settings.allow_user_byo_carrier.
// Default OFF: the platform provisions + bills the number until the broker opts in.
// (Tenancy principals — solo agents, team leads, brokers — may always BYO for
// themselves regardless; this policy only governs managed agents.)

/** Read the brokerage's BYO-carrier policy. Any brokerage member may read it (the
 *  value is not sensitive — an agent needs to know whether they can BYO). */
export async function getByoCarrierPolicy(): Promise<{ allowUserByo: boolean }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { allowUserByo: false }

  const serviceClient = createServiceClient()
  const { data: settingsRow } = await serviceClient
    .from("global_settings").select("additional_settings").eq("brokerage_id", ctx.brokerageId).maybeSingle()
  return { allowUserByo: !!((settingsRow?.additional_settings as Record<string, unknown> | null)?.allow_user_byo_carrier) }
}

/** Set the brokerage's BYO-carrier policy. Broker/admin only (the subscriber's choice). */
export async function setByoCarrierPolicy(allowUserByo: boolean): Promise<{ ok: boolean; error?: string }> {
  // ACT-AS WRITE SEAM — read_only impersonation refused before the service write.
  const ctx = await resolveWriteContext()
  if (!ctx.ok) return { ok: false, error: ctx.error }
  if (!ctx.brokerageId) return { ok: false, error: "Brokerage not found" }
  // Evaluated on the EFFECTIVE (impersonated) identity — user_type OR tenant grant.
  const byoAdmin = await resolveTenantAdmin(ctx.db, ctx.userId, {
    user_type: ctx.userType,
    brokerage_id: ctx.brokerageId,
  })
  // "Forbidden" and "we could not tell" are different answers to the subscriber.
  if (!byoAdmin.ok) return { ok: false, error: `Could not resolve your permissions: ${byoAdmin.error}` }
  if (!byoAdmin.isTenantAdmin) return { ok: false, error: "Forbidden" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: boolean; error?: string }>({ brokerageId: ctx.brokerageId, action: "tenant.byo_carrier_policy.set", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { allow_user_byo: allowUserByo } }, async () => {

  const serviceClient = createServiceClient()
  const { data: settingsRow } = await serviceClient
    .from("global_settings").select("id, additional_settings").eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (!settingsRow) return { ok: false, error: "Global settings not found" }

  const existing = (settingsRow.additional_settings as Record<string, unknown>) ?? {}
  const { error } = await serviceClient
    .from("global_settings")
    .update({ additional_settings: { ...existing, allow_user_byo_carrier: allowUserByo } })
    .eq("id", settingsRow.id)
  if (error) return { ok: false, error: "Failed to save" }
  return { ok: true }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}

// ─── THE BROKERAGE'S STATE — ONE CANONICAL VALUE, DISAGREEMENTS SHOWN AND FIXABLE ──────────────────────────────────────────
// WAVE 157 (lane 157R.1, owner ruling D03: "verified canonical brokerage state for account … flag inconsistencies"). The
// account record (brokerages.state, edited on the Brokerage Info card) is canonical; the two settings values
// (additional_settings.primary_state and compliance_levels.state_code — this file is their writer) are candidates. The card
// shows any disagreement with where each value came from, and ONE action makes the settings agree with the account record —
// it never changes the account record and never picks a settings value over it.

export interface BrokerageStateAgreement {
  state: string | null
  source: "brokerage_record" | "settings" | null
  inconsistent: boolean
  candidates: Array<{ source: string; label: string; value: string }>
  flag: string | null
  canAlign: boolean
}

const STATE_SOURCE_LABEL: Record<string, string> = {
  brokerage_record: "Brokerage Info (account record)",
  settings_primary_state: "Workspace settings: primary state",
  settings_compliance_state_code: "Workspace settings: compliance state",
}

/** Read the brokerage's canonical state and every disagreeing candidate (any member of the tenant may read it). */
export async function getBrokerageStateAgreementAction(): Promise<{ ok: true; agreement: BrokerageStateAgreement } | { ok: false; error: string }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { ok: false, error: "Sign in to see your brokerage's state." }
  const { readCanonicalBrokerageState } = await import("@/lib/brokerage/get-brokerage-settings")
  const c = await readCanonicalBrokerageState(ctx.brokerageId, { client: createServiceClient() })
  if (c.readError) return { ok: false, error: "Your brokerage's state could not be read right now. Try again in a moment." }
  return {
    ok: true,
    agreement: {
      state: c.state, source: c.source, inconsistent: c.inconsistent, flag: c.flag,
      candidates: c.candidates.map((x) => ({ source: x.source, label: STATE_SOURCE_LABEL[x.source] ?? x.source, value: x.value })),
      canAlign: c.source === "brokerage_record" && c.candidates.some((x) => x.source !== "brokerage_record" && x.value !== c.state),
    },
  }
}

/** Make the settings candidates agree with the ACCOUNT RECORD. Tenant admin only; the account record is never changed here. */
export async function alignBrokerageStateSettingsAction(): Promise<{ ok: boolean; state?: string; error?: string }> {
  const ctx = await resolveWriteContext()
  if (!ctx.ok) return { ok: false, error: ctx.error }
  if (!ctx.brokerageId) return { ok: false, error: "Brokerage not found" }
  const admin = await resolveTenantAdmin(ctx.db, ctx.userId, { user_type: ctx.userType, brokerage_id: ctx.brokerageId })
  if (!admin.ok) return { ok: false, error: `Could not resolve your permissions: ${admin.error}` }
  if (!admin.isTenantAdmin) return { ok: false, error: "Only a broker or an admin on this brokerage can change its settings." }
  const brokerageId = ctx.brokerageId
  const svc = createServiceClient()
  const { readCanonicalBrokerageState } = await import("@/lib/brokerage/get-brokerage-settings")
  const c = await readCanonicalBrokerageState(brokerageId, { client: svc })
  if (c.readError) return { ok: false, error: "Your brokerage's state could not be read, so nothing was changed." }
  if (c.source !== "brokerage_record" || !c.state) return { ok: false, error: "Set the state on the Brokerage Info card first — the account's state is what the settings are matched to." }
  const target = c.state
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: boolean; state?: string; error?: string }>({ brokerageId, action: "tenant.brokerage_state.align", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { state: target, candidates: c.candidates } }, async () => {
    const { data: row, error: readErr } = await svc.from("global_settings").select("id, additional_settings").eq("brokerage_id", brokerageId).maybeSingle()
    if (readErr) return { ok: false, error: "Your workspace settings could not be read, so nothing was changed." }
    if (!row) return { ok: true, state: target } // no settings row → no settings candidate to disagree
    const existing = ((row as { additional_settings?: Record<string, unknown> | null }).additional_settings ?? {}) as Record<string, unknown>
    const levels = (existing.compliance_levels && typeof existing.compliance_levels === "object" ? existing.compliance_levels : null) as Record<string, unknown> | null
    const next: Record<string, unknown> = { ...existing, primary_state: target }
    if (levels && levels.state_code != null) next.compliance_levels = { ...levels, state_code: target }
    const { data: written, error } = await svc.from("global_settings").update({ additional_settings: next }).eq("id", (row as { id: string }).id).eq("brokerage_id", brokerageId).select("id")
    if (error) return { ok: false, error: "Failed to save" }
    if ((written ?? []).length !== 1) return { ok: false, error: "Your workspace settings were not updated — nothing matched. Refresh and try again." }
    return { ok: true, state: target }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}
