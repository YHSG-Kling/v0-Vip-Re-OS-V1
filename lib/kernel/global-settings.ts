import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { maskStaffSecret } from "@/lib/platform/staff-action-gate"

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type GlobalSettingsRow = {
  id: string
  brokerage_id: string
  app_name: string
  app_logo_url: string | null
  primary_color: string
  secondary_color: string
  font_family: string
  fiscal_year_start: number
  timezone: string
  date_format: "MM/DD/YYYY" | "DD/MM/YYYY" | "YYYY-MM-DD"
  currency_symbol: string
  smtp_host: string | null
  smtp_port: number | null
  smtp_username: string | null
  smtp_password: string | null
  from_email: string | null
  from_name: string | null
  email_notifications_enabled: boolean
  sms_notifications_enabled: boolean
  push_notifications_enabled: boolean
  ghl_api_key: string | null
  // zapier_api_key: RETIRED — dropped by m678 (lane 89E). Its only reader was the
  // inbound Zapier door deleted in wave 87 (Zapier is outbound-only; tombstone in
  // lib/providers/webhook-contract.ts). Not declared so no writer can target it.
  // airtable_api_key: RETIRED (owner, wave 141: "Airtable is RETIRED") — dropped by
  // supabase/migrations/m771-airtable-retired-drop-global-settings-airtable-api-key.sql
  // (lane 141D). It had NO reader and NO writer anywhere in lib/ app/ services/ (the
  // Airtable → Supabase migration finished long ago; lib/migration-status.ts is the
  // record), 0 rows carried a value live, and the settings UI never exposed it. Not
  // declared so no writer can target a dropped column (PGRST204 refuses the whole row).
  // CRM contacts live in `contacts`; a subscriber's OLD CRM is migrated in by platform
  // staff through app/actions/lead-import/crm-pull-actions.ts, never read from Airtable.
  additional_settings: Record<string, unknown> | null
  created_by_user_id: string | null
  created_at: string | null
  updated_at: string | null
}

// ─── INTERNAL HELPER ─────────────────────────────────────────────────────────

/** Minimal client shape this module needs — lets the actions inject the
 *  ctx-resolved acting db without importing supabase types here. */
type SupabaseLike = { from: (table: string) => any }

// The tenant roster, MIRRORING public.is_brokerage_admin() exactly:
//
//   SELECT user_type IN ('admin', 'broker', 'broker_owner') …
//
// which is what the global_settings INSERT/UPDATE/DELETE policies gate on. This
// list previously read ["admin", "broker", "superadmin"] and so omitted
// `broker_owner` — a user_type the users_user_type_check constraint genuinely
// admits and that RLS genuinely permits. The database was correctly broader than
// the app: the OWNER of a brokerage was refused their own brokerage settings by
// app code the database would have let through. Widening to broker_owner brings
// the app up to the database; it does not go past it.
// DERIVED, not restated (§6, integrator 2026-09-03): this was the THIRD copy of
// the tenant-admin roster (the other two: lib/auth/require-brokerage-admin.ts,
// now also derived, and the SQL function is_brokerage_admin, which admits five
// roles live). The survivor is lib/auth/resolve-user-role.ts TENANT_ADMIN_USER_TYPES;
// the local name is kept so the gate below reads the same.
//
// 2026-09-04 (lane ROSTER + integrator): the survivor gained
// `compliance_officer` on the owner's ruling that the compliance officer is
// tenant staff, so this gate admits them too — and the MIRRORS-is_brokerage_admin()
// claim at the top of this comment still holds, because the SQL half was
// APPLIED the same day (supabase/migrations/m602-a-compliance-officer-administers-the-brokerage.sql,
// live on hrvaqgvukzxfskkcrwbt). The "five roles live" count above is six now,
// on both sides. Left un-applied it would have mattered here in the quiet
// direction: global_settings writes ride the INJECTED, ctx-resolved client, so
// an un-widened policy would have refused the write — and supabase-js resolves a
// refusal (§3), so the surface would have reported success over zero rows.
const BROKERAGE_ADMIN_USER_TYPES: ReadonlySet<string> = TENANT_ADMIN_USER_TYPES

// ★ ACT-AS WRITE SEAM ★ — the users-row read rides an INJECTED, ctx-resolved
// client when the caller provides one (lib/platform/acting-context.ts:
// resolveWriteContext / resolveActingContext hand their `db` through the
// actions). Before this, the row was always read through the caller's COOKIE
// client keyed on the RAW auth user: under act-as that is the platform-staff
// row (brokerage_id NULL), so every settings read/write while acting-as died
// on "User not found"/NULL tenant. The actions now pass the EFFECTIVE user id
// (the impersonated identity) plus the acting db, so this gate evaluates the
// SAME admin predicate against the IMPERSONATED identity's own row — the
// investigator inherits that seat's authority and never exceeds it. The
// predicate itself is unchanged.
async function requireBrokerAdmin(
  userId: string,
  db?: SupabaseLike
): Promise<{ brokerageId: string; userType: string; platformRole: string | null }> {
  const supabase = db ?? (await createClient())

  const { data: user, error } = await supabase
    .from("users")
    .select("brokerage_id, user_type, platform_role")
    .eq("id", userId)
    .single()

  if (error || !user) {
    throw new Error("User not found")
  }

  const userType = String((user as { user_type?: string | null }).user_type ?? "")
  const platformRole = (user as { platform_role?: string | null }).platform_role ?? null

  // PLATFORM STAFF, READ FROM BOTH IDENTITY COLUMNS. The old test was
  // `user_type === 'superadmin'` alone, which is DEAD CODE on this database:
  // measured on hrvaqgvukzxfskkcrwbt, ZERO users rows carry user_type='superadmin',
  // and the platform's only superadmin is (user_type='admin', platform_role='superadmin').
  // So the branch could never fire for the account it exists to admit. This is the
  // same both-columns shape as public.is_platform_admin() in RLS, lib/auth/platform-guard.ts:
  // requireSuperadmin and lib/kernel/api-auth.ts:requireSuperadminAuth; the canonical
  // explanation is app/actions/vendor-budget.ts:136-147.
  //
  // Deliberately the SUPERADMIN test and NOT isPlatformStaffIdentity(): the four-role
  // staff roster (superadmin | admin | marketing | support) would admit a
  // platform_role='marketing' account whose user_type is 'system', which
  // is_brokerage_admin() does NOT permit — that would push this gate PAST the database.
  // Narrowing to superadmin keeps it at or inside RLS, and on live data it admits
  // nobody new at all: the one superadmin already qualifies via user_type='admin'.
  //
  // TOMBSTONE (ruling 1, 2026-08-24): this line used to re-spell the test as
  // `userType === "superadmin" || platformRole === "superadmin"`. Survivor:
  // lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
  const isPlatformSuperadmin = isPlatformSuperadminIdentity(userType, platformRole)

  if (!BROKERAGE_ADMIN_USER_TYPES.has(userType) && !isPlatformSuperadmin) {
    throw new Error("Forbidden: insufficient permissions")
  }

  return { brokerageId: user.brokerage_id, userType, platformRole }
}

// Returns the brokerage's settings row, creating it on first access. This makes
// settings self-seeding: a brand-new brokerage no longer hits "Settings not
// found" the first time a broker/admin opens the page or saves.
//
// Authorization is enforced by requireBrokerAdmin() in the callers; the row I/O
// here uses the SERVICE client deliberately. The global_settings write policies
// gate on is_brokerage_admin() AND brokerage_id = current_user_brokerage_id(),
// and the SELECT policy is brokerage-scoped only — so a platform superadmin
// operating outside their own brokerage would be denied the seed INSERT and the
// read. requireBrokerAdmin above mirrors is_brokerage_admin()'s roster
// (admin | broker | broker_owner) and adds only the platform-superadmin identity,
// so the app gate never reaches past the database. Gating in app code +
// service-client I/O is the same pattern the other global_settings actions use.
async function ensureGlobalSettingsRow(
  brokerageId: string,
  userId: string
): Promise<GlobalSettingsRow> {
  const svc = createServiceClient()

  const { data: existing } = await svc
    .from("global_settings")
    .select("*")
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (existing) return existing as GlobalSettingsRow

  // app_name is THIS TENANT'S client-facing name, not the product's. It is rendered
  // as the brokerage on the open-house sign-in kiosk and, more seriously, inside the
  // TCPA consent text a lead agrees to (app/open-house/[eventId]/signin), plus the
  // client portal. Letting it fall to the column default meant a fresh brokerage
  // inherited the PRODUCT's own name from that default and showed it to their clients
  // as their own — the walkthrough's "this is supposed to be the tenants info not what
  // to name the app". Seed it from the brokerage's real name so it is correct on the
  // first load and the broker edits their own name rather than adopting ours.
  //
  // Every OTHER column still falls back to its DB default (colors, timezone,
  // notification toggles), so no brand identity beyond the tenant's own name is
  // hardcoded here.
  const { data: brokerage } = await svc
    .from("brokerages")
    .select("name")
    .eq("id", brokerageId)
    .maybeSingle()
  const tenantName = ((brokerage as { name?: string | null } | null)?.name ?? "").trim()

  // WAVE 155 (lane 155R19): the seed is the ONLY write on the settings READ paths (getGlobalSettings / fetchGlobalSettings), and it
  // happens once per brokerage — so its receipt sits HERE, on the insert, not on every read. Same session user, the SAME tenant the
  // admin gate resolved; a refused insert settles it failed.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const seeded = await ledgerSessionAction({ brokerageId, action: "tenant.global_settings.seed", actor: { type: "user", userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => { const out = await svc
    .from("global_settings")
    .insert({
      brokerage_id: brokerageId,
      created_by_user_id: userId,
      ...(tenantName ? { app_name: tenantName } : {}),
    })
    .select("*")
    .single(); return { success: !out.error, error: out.error?.message, out } })
  const { data: inserted, error: insertError } = "out" in seeded ? seeded.out : { data: null, error: new Error(seeded.error ?? "Failed to initialize brokerage settings") }

  if (inserted) return inserted as GlobalSettingsRow

  // A concurrent request may have inserted the row first (unique brokerage_id).
  // Re-read before giving up so the caller still gets a valid row.
  const { data: reread } = await svc
    .from("global_settings")
    .select("*")
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (reread) return reread as GlobalSettingsRow

  throw insertError ?? new Error("Failed to initialize brokerage settings")
}

// ─── EXPORTED FUNCTIONS ───────────────────────────────────────────────────────

/**
 * WAVE 159 (lane 159A0b, §7.2 — "getGlobalSettings returns the SMTP password and the CRM key to roster seats"). The settings
 * READ handed the whole row — `smtp_password` and `ghl_api_key` included — to every caller, and both server actions that wrap
 * it (getGlobalSettings and fetchGlobalSettings, both in app/actions/settings/global-settings-actions.ts since wave 159 lane 159P
 * merged get-global-settings.ts there) are
 * public HTTP endpoints whose response lands in the browser of any roster seat (a team lead, the compliance officer…) and of
 * platform staff acting as the tenant. A stored secret is now returned to NO ONE: both fields come back null, and the view says
 * only whether each is configured. Nothing in app/ or lib/ read either field off this result (the senders read their own
 * credential stores), so no legitimate path loses a value it used.
 */
/**
 * WAVE 159 (lane 159A4 — owner ruling "secrets are never shown in clear", one masker). EVERY global_settings column that holds a
 * secret. The redaction runs over the LIVE row (the read is `select("*")`), so it must cover a secret column the row TYPE no
 * longer declares. test:wave159-a4 holds this list to the schema snapshot's secret-shaped columns of the table, so a new secret
 * column cannot be added beside it unredacted.
 * TOMBSTONE (wave 159 round QZ, 2026-12-16): the retired CRM key column was a third entry here while it was still live. m771
 * dropped it (ledger 20261216170309; supabase/migrations/m771-airtable-retired-drop-global-settings-airtable-api-key.sql:1),
 * so no row carries it and nothing read its masked form. The name survives only where a dropped name must still be refused:
 * SNAPSHOT_FORBIDDEN_FIELDS (lib/platform/config-snapshots.ts:27).
 */
export const GLOBAL_SETTINGS_SECRET_FIELDS = ["smtp_password", "ghl_api_key"] as const

type GlobalSettingsView = GlobalSettingsRow & {
  smtp_password: null
  ghl_api_key: null
  /** Whether a password is stored — "configured: yes/no", never the value. */
  smtp_password_configured: boolean
  /** Whether a CRM key is stored — "configured: yes/no", never the value. */
  ghl_api_key_configured: boolean
  /** Each secret column in THE masker's configured form (maskStaffSecret, no tail): "••••" when stored, "" when not. */
  secrets_masked: Record<(typeof GLOBAL_SETTINGS_SECRET_FIELDS)[number], string>
}

/** The ONE redaction: every stored secret becomes null + the masker's configured form, never a value. */
function redactGlobalSettingsSecrets(row: GlobalSettingsRow): GlobalSettingsView {
  const live = row as unknown as Record<string, unknown>
  const out: Record<string, unknown> = { ...live }
  const masked = {} as Record<(typeof GLOBAL_SETTINGS_SECRET_FIELDS)[number], string>
  for (const field of GLOBAL_SETTINGS_SECRET_FIELDS) {
    const v = live[field]
    masked[field] = maskStaffSecret(typeof v === "string" ? v : null, { tail: false })
    if (field in out) out[field] = null
  }
  return {
    ...(out as GlobalSettingsRow),
    smtp_password: null,
    ghl_api_key: null,
    smtp_password_configured: masked.smtp_password !== "",
    ghl_api_key_configured: masked.ghl_api_key !== "",
    secrets_masked: masked,
  }
}

export async function getGlobalSettings(params: {
  userId: string
  /** Optional ctx-resolved client (acting-context db) for the gate's users-row
   *  read — required for act-as, harmless otherwise. Row I/O stays on the
   *  service client regardless (see ensureGlobalSettingsRow). */
  db?: SupabaseLike
}): Promise<GlobalSettingsView> {
  const { brokerageId } = await requireBrokerAdmin(params.userId, params.db)
  // Fail closed: a seat with no tenant has no settings row to read (and must never seed one under a null brokerage).
  if (!brokerageId) throw new Error("Forbidden: no brokerage on this seat")
  return redactGlobalSettingsSecrets(await ensureGlobalSettingsRow(brokerageId, params.userId))
}

export async function updateGlobalSettings(params: {
  userId: string
  /** Optional ctx-resolved client (acting-context db) for the gate's users-row
   *  read. The WRITE below stays on the service client either way; callers must
   *  gate through resolveWriteContext so a read_only grant never reaches here. */
  db?: SupabaseLike
  updates: Partial<
    Pick<
      GlobalSettingsRow,
      | "app_name"
      | "app_logo_url"
      | "primary_color"
      | "secondary_color"
      | "font_family"
      | "fiscal_year_start"
      | "timezone"
      | "date_format"
      | "currency_symbol"
      | "email_notifications_enabled"
      | "sms_notifications_enabled"
      | "push_notifications_enabled"
    >
  >
}): Promise<void> {
  // Note: SMTP + API keys are secrets — do NOT update via this function.
  // A separate hardened update function will handle those fields.
  const { brokerageId, userType } = await requireBrokerAdmin(params.userId, params.db)
  // Guarantee a row exists first so saving on a fresh brokerage creates it
  // instead of silently updating zero rows.
  // A seat that may not set the brokerage logo leaves it (and the website mirror of it) alone; its other settings still save.
  if (params.updates.app_logo_url !== undefined) {
    const { brokerageLogoRefusal } = await import("@/lib/branding/logo-authority")
    const { createServiceClient } = await import("@/lib/supabase/service")
    if (await brokerageLogoRefusal(createServiceClient(), brokerageId, userType)) params = { ...params, updates: { ...params.updates, app_logo_url: undefined } }
  }
  await ensureGlobalSettingsRow(brokerageId, params.userId)
  // Service client for the same RLS reason as ensureGlobalSettingsRow. The caller
  // is already authorized by requireBrokerAdmin above — is_brokerage_admin()'s own
  // roster (admin | broker | broker_owner) plus the platform superadmin.
  const svc = createServiceClient()

  // OI-W160-13: a storage logo must sit in THIS tenant's folders — another tenant's object is never saved here. (An address
  // outside our bucket is held at render, lib/branding/logo-readable.ts.)
  const logoUpdate = (params.updates as { app_logo_url?: unknown }).app_logo_url
  if (typeof logoUpdate === "string" && logoUpdate.trim()) {
    const { logoStoragePath, logoBelongsTo } = await import("@/lib/branding/logo-readable")
    if (logoStoragePath(logoUpdate.trim()) && !(await logoBelongsTo(logoUpdate.trim(), brokerageId))) throw new Error("That logo file is not one of your brokerage's. Upload your own logo.")
  }

  const { error } = await svc
    .from("global_settings")
    .update({
      ...params.updates,
      updated_at: new Date().toISOString(),
    })
    .eq("brokerage_id", brokerageId)

  if (error) {
    throw error
  }

  // THE WEBSITE'S HALF (wave 159 round QZ, lane TD — orphan doctrine §1.2, BUILD the missing half). The public website and the
  // pages that draw the tenant's mark (app/site/[slug], /blog, /recruiting, /p, the rail's brand tile) read brokerages.primary_color
  // and brokerages.logo_url; nothing in the app wrote them, so "The branding you save here updates it" on Website & branding was
  // false — the form saved to global_settings and the website never changed. The brand color (only a #rrggbb value, the website's
  // own rule) and the logo are carried onto the brokerage row by the same gated writer, for the same tenant. The UPDATE is
  // `.select()`ed and counted: a write that matched no row is refused, never reported as saved (CLAUDE.md §3).
  const site = brandMirrorFor(params.updates)
  if (site) {
    const { data: mirrored, error: siteError } = await svc.from("brokerages").update(site).eq("id", brokerageId).select("id")
    if (siteError) throw siteError
    if (!mirrored || (mirrored as unknown[]).length !== 1) throw new Error("Your website's branding was not updated: your brokerage record was not found.")
  }
}

/** PURE — which brokerage columns a branding save carries onto the website's row (wave 159 round QZ, lane TD). Only fields the save
 *  names: a color that is not #rrggbb is not carried (the website would ignore it and show its default); an empty logo clears it. */
function brandMirrorFor(updates: { primary_color?: unknown; app_logo_url?: unknown }): { primary_color?: string; logo_url?: string | null } | null {
  const out: { primary_color?: string; logo_url?: string | null } = {}
  if (typeof updates.primary_color === "string" && /^#[0-9a-f]{6}$/i.test(updates.primary_color.trim())) out.primary_color = updates.primary_color.trim()
  if (updates.app_logo_url !== undefined) out.logo_url = typeof updates.app_logo_url === "string" && updates.app_logo_url.trim() ? updates.app_logo_url.trim() : null
  return Object.keys(out).length ? out : null
}
