"use server"

// app/actions/marketing/image-library.ts
// ─────────────────────────────────────────────────────────────────────────────
// SHARED IMAGE LIBRARY actions — stock search (creds-gated Pexels), save-to-
// library, and the union list every picker uses (mine + platform-shared).
// Platform-scope writes are gated to platform marketing staff (gateStaffAction — the platform role, audited);
// tenant writes ride the caller's brokerage. AI images already land on this same
// rail via generate-marketing-image — this adds stock + curation, NOT a second
// generation path.

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity"
import { gateStaffAction, beginPrivilegedStaffAct, privilegedStaffActLive, recordPlatformEvidence, type StaffGate, type PrivilegedStaffAct } from "@/lib/platform/staff-action-gate"
import { searchPexels, validateLibrarySave, type LibraryImage } from "@/lib/marketing/image-library"

async function callerProfile(): Promise<{ userId: string; userType: string | null; platformRole: string | null } | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from("users").select("user_type, platform_role").eq("id", user.id).maybeSingle()
  return { userId: user.id, userType: (data as any)?.user_type ?? null, platformRole: (data as any)?.platform_role ?? null }
}

// TOMBSTONE (wave 159 resume, lane 159A4 — owner ruling OC-7): isPlatformMarketing is GONE. It admitted the legacy
// user_type 'superadmin' marker AND asked platformStaffCan of the TENANT users.user_type — so a tenant seat typed `admin` (the
// tenant roster's own word; 2 live tenant seats with no platform role, read 2026-12-07) passed as platform marketing staff and wrote and deleted the PLATFORM library every
// tenant's pickers read. Survivor: the ONE staff gate, lib/platform/staff-action-gate.ts:39 gateStaffAction("marketing") — the
// staff role from users.platform_role only (a revoked role is refused), with the audit trail beside it.
function staffRefusal(g: Extract<StaffGate, { ok: false }>): string {
  if (g.error === "Unauthenticated") return "Unauthorized"
  if (/could not be read/.test(g.error)) return "Your staff identity could not be read — nothing was changed."
  return "Forbidden — platform marketing staff only"
}

// ─── Stock search (any authenticated user; creds-gated provider) ─────────────
// TWO-RAIL key resolution: the tenant's own key (platform_credentials — their
// stock license, their use) wins; the platform env key is the fallback.
export async function searchStockImagesAction(query: string): Promise<
  { ok: true; images: LibraryImage[] } | { ok: false; error: string; notConfigured?: boolean }
> {
  const p = await callerProfile()
  if (!p) return { ok: false, error: "Unauthorized" }
  let tenantKey: string | null = null
  const ctx = await getAgentContext().catch(() => null)
  if (ctx?.isAuthenticated && ctx.brokerageId) {
    const { data: cred } = await createServiceClient().from("platform_credentials")
      .select("api_key").eq("brokerage_id", ctx.brokerageId)
      .eq("platform", "pexels").eq("is_active", true).maybeSingle()
    tenantKey = decryptSecret((cred as any)?.api_key ?? null)
  }
  return searchPexels(query, 12, tenantKey, ctx?.isAuthenticated ? ctx.brokerageId ?? null : null)
}

// ─── Tenant stock-provider key (Settings → Stock Library) ────────────────────
// TRUE ADMIN GATE (operational: marketing) — repointed to the ONE tenant roster
// (isAdminOrBroker). 'superadmin' was dead: 0 live rows store that users.user_type.
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { encryptSecret, decryptSecret } from "@/lib/security/secret-crypto"

export async function setStockProviderKeyAction(input: { apiKey: string }): Promise<{ ok: boolean; error?: string }> {
  const p = await callerProfile()
  const ctx = await getAgentContext().catch(() => null)
  if (!p || !ctx?.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: p.userType })) return { ok: false, error: "Forbidden — brokerage admin only" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof setStockProviderKeyAction>>>({ brokerageId: ctx.brokerageId, action: "marketing.stock_provider_key.set", actor: { type: "user", userId: p.userId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform: "pexels" } }, async () => {
  const apiKey = input.apiKey?.trim()
  if (!apiKey || apiKey.length < 10) return { ok: false, error: "That doesn't look like a valid API key" }
  const svc = createServiceClient()
  const { data: existing } = await svc.from("platform_credentials").select("id")
    .eq("brokerage_id", ctx.brokerageId).eq("platform", "pexels").maybeSingle()
  const row = { brokerage_id: ctx.brokerageId, platform: "pexels", api_key: encryptSecret(apiKey), is_active: true, updated_at: new Date().toISOString() }
  const { error } = existing
    ? await svc.from("platform_credentials").update(row).eq("id", (existing as any).id)
    : await svc.from("platform_credentials").insert(row)
  return error ? { ok: false, error: error.message } : { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

export async function getStockProviderStatusAction(): Promise<{ ok: boolean; tenantKeySet: boolean; platformKeySet: boolean }> {
  const ctx = await getAgentContext().catch(() => null)
  let tenantKeySet = false
  if (ctx?.isAuthenticated && ctx.brokerageId) {
    const { data } = await createServiceClient().from("platform_credentials").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("platform", "pexels").eq("is_active", true).maybeSingle()
    tenantKeySet = !!data
  }
  return { ok: true, tenantKeySet, platformKeySet: !!process.env.PEXELS_API_KEY }
}

// ─── Save an image into the library ──────────────────────────────────────────
export async function saveLibraryImageAction(input: {
  name: string
  url: string
  thumbnailUrl?: string
  scope: "platform" | "brokerage"
  alt?: string
  source?: string
  photographer?: string | null
  licenseNote?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const p = await callerProfile()
  if (!p) return { ok: false, error: "Unauthorized" }
  const v = validateLibrarySave(input) // enforces the redistribution license line for platform scope
  if (!v.ok) return v

  const svc = createServiceClient()
  let brokerageId: string | null = null
  let visibilityScope = "platform"
  let staff: Extract<StaffGate, { ok: true }> | null = null

  if (v.scope === "platform") {
    const g = await gateStaffAction("marketing")
    if (!g.ok) return { ok: false, error: staffRefusal(g) }
    staff = g
  } else {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
    brokerageId = ctx.brokerageId
    visibilityScope = "brokerage"
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async (): Promise<Awaited<ReturnType<typeof saveLibraryImageAction>>> => {
  const { data, error } = await svc.from("marketing_assets").insert({
    brokerage_id: brokerageId,
    created_by: p.userId,
    visibility_scope: visibilityScope,
    asset_type: "image",
    asset_name: v.name,
    asset_url: v.url,
    thumbnail_url: input.thumbnailUrl ?? v.url,
    preview_text: (input.alt ?? "").slice(0, 280) || null,
    source_table: "image_library",
    tags: ["library", input.source ?? "unknown"],
    approval_status: "approved",
    metadata: {
      asset_kind: "library_image",
      source: input.source ?? "unknown",
      photographer: input.photographer ?? null,
      license_note: input.licenseNote ?? null,
    },
  }).select("id").single()
  if (error || !data) return { ok: false, error: error?.message ?? "insert failed" }
  return { ok: true, id: (data as any).id }
  }
  if (brokerageId) return ledgerSessionAction({ brokerageId: brokerageId, action: "marketing.library_image.save", actor: { type: "user", userId: p.userId }, subject: { type: "marketing_asset", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { scope: v.scope } }, ledgered).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
  // A PLATFORM image belongs to no tenant, so its record is the platform's evidence door (one superadmin_audit_log row) —
  // written BEFORE the insert; a record that cannot be written refuses the save (OC-7: staff acts are audited).
  const ev = await recordPlatformEvidence({ actorUserId: staff!.userId, actorEmail: staff!.email || null, action: "marketing.library_image.save_platform", targetType: "marketing_asset", targetId: null, details: { name: v.name, url: v.url, source: input.source ?? "unknown", staff_role: staff!.role } })
  if (!ev.ok) return { ok: false, error: "The platform record of this save could not be written — nothing was saved." }
  return ledgered()
}

// ─── The union list every picker uses: platform-shared + (optionally) mine ────
export interface LibraryAssetRow {
  id: string
  name: string
  url: string
  thumbnailUrl: string | null
  scope: string
  source: string
  photographer: string | null
}

export async function listImageLibraryAction(): Promise<
  { ok: true; assets: LibraryAssetRow[] } | { ok: false; error: string }
> {
  const p = await callerProfile()
  if (!p) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()

  const ctx = await getAgentContext().catch(() => null)
  const brokerageId = ctx?.isAuthenticated ? ctx.brokerageId : null

  let q = svc.from("marketing_assets")
    .select("id, asset_name, asset_url, thumbnail_url, visibility_scope, metadata, brokerage_id, tags")
    .eq("asset_type", "image").eq("approval_status", "approved")
    .order("created_at", { ascending: false }).limit(200)
  q = brokerageId
    ? q.or(`visibility_scope.eq.platform,brokerage_id.eq.${brokerageId}`)
    : q.eq("visibility_scope", "platform")
  const { data, error } = await q
  if (error) return { ok: false, error: error.message }

  // WAVE 84B — a SCREENSHOT enters the library only when THE ONE USE RULE
  // admits it for "image_library" (lib/assets/screenshot-uses.ts
  // screenshotRowUseAllowed: the row's subject AND its recorded uses). Owner:
  // "screenshots can be used for all marketing/assets/videos/guides/education
  // … only the zillow zestimate screenshot can be used for marketing campaigns
  // including video" — so a general still (an OS surface, product UI) is
  // library stock unless a person narrowed it out, while a Zestimate still
  // (campaign + campaign video only) and another portal's page never are: the
  // library feeds every creative picker, not only campaigns. The estimate
  // comparison COMPOSITE embeds the Zillow still, so it is judged as the
  // Zestimate and stays inside its campaign too (82D-83C let it in).
  // Non-screenshot images pass untouched.
  const { screenshotRowUseAllowed, isScreenshotRuleRow } = await import("@/lib/assets/screenshot-uses")
  const admitted = ((data ?? []) as any[]).filter((r) =>
    isScreenshotRuleRow(r) ? screenshotRowUseAllowed(r, "image_library") : true)

  return {
    ok: true,
    assets: admitted.map((r) => ({
      id: r.id,
      name: r.asset_name,
      url: r.asset_url,
      thumbnailUrl: r.thumbnail_url ?? null,
      scope: r.visibility_scope,
      source: r.metadata?.source ?? r.metadata?.asset_kind ?? "unknown",
      photographer: r.metadata?.photographer ?? null,
    })),
  }
}

// ─── Remove a library image (own scope only; platform rows need marketing cap) ─
// OC-7 (wave 159 resume — owner 2026-12-07: platform staff act on everything, staff-authenticated, reason recorded, audited,
// privileged acts short-lived). A PLATFORM image: platform marketing staff (gateStaffAction), its record written BEFORE the
// delete through the platform evidence door (no tenant is ever invented for it). A TENANT's image, by platform staff who hold no
// seat in that tenant: a PRIVILEGED act — beginPrivilegedStaffAct names the tenant, requires a written reason, writes its audit
// row before the act (refused if it cannot) and opens a short window the delete must run inside. `opts.reason` is that reason.
export async function removeLibraryImageAction(id: string, opts?: { reason?: string | null }): Promise<{ ok: boolean; error?: string }> {
  const p = await callerProfile()
  if (!p) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const { data: row, error: rowErr } = await svc.from("marketing_assets")
    .select("id, visibility_scope, brokerage_id, created_by").eq("id", id).eq("asset_type", "image").maybeSingle()
  if (rowErr) return { ok: false, error: "That image could not be read — nothing was removed." }
  if (!row) return { ok: false, error: "Not found" }

  let staffAct: PrivilegedStaffAct | null = null
  if ((row as any).visibility_scope === "platform") {
    const g = await gateStaffAction("marketing")
    if (!g.ok) return { ok: false, error: staffRefusal(g) }
    const ev = await recordPlatformEvidence({ actorUserId: g.userId, actorEmail: g.email || null, action: "marketing.library_image.remove_platform", targetType: "marketing_asset", targetId: id, details: { reason: String(opts?.reason ?? "").trim() || null, staff_role: g.role } })
    if (!ev.ok) return { ok: false, error: "The platform record of this removal could not be written — nothing was removed." }
  } else if (!(await sessionSeatInTenant((row as { brokerage_id?: string | null }).brokerage_id ?? null))) {
    // Not a seat of the image's tenant: only platform marketing staff, and only through the privileged act.
    const rowBrokerage = (row as { brokerage_id?: string | null }).brokerage_id ?? null
    if (!rowBrokerage) return { ok: false, error: "Forbidden" }
    const g = await gateStaffAction("marketing")
    if (!g.ok) return { ok: false, error: g.error === "Unauthenticated" ? "Unauthorized" : "Forbidden" }
    const begun = await beginPrivilegedStaffAct(g, { action: "marketing.library_image.remove", targetBrokerageId: rowBrokerage, reason: String(opts?.reason ?? ""), details: { image_id: id } })
    if (!begun.ok) return { ok: false, error: begun.error }
    if (!privilegedStaffActLive(begun.act)) return { ok: false, error: "The privileged act's window closed before the removal — begin it again with a reason." }
    staffAct = begun.act
  } else {
    // WAVE 159 (lane 159A4, §7.2). Two holes: (1) a non-platform row whose brokerage_id was NULL matched a caller whose
    // session tenant was ALSO null (null !== null is false) — fail OPEN; (2) ANY seat of the tenant — an agent, a vendor or
    // a contact seat — deleted ANY colleague's library image. Now: the row must carry the caller's SESSION tenant; the
    // person who saved it may remove it; anyone else needs a seat that may write over that person's work (the list scope:
    // a team lead's own team, an office broker's offices, the owner tenant-wide — the compliance officer reviews, never
    // deletes). An image nobody is recorded as saving is tenant content: a tenant-wide seat's.
    const ctx = await getAgentContext()
    const rowBrokerage = (row as { brokerage_id?: string | null }).brokerage_id ?? null
    if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId || !rowBrokerage || ctx.brokerageId !== rowBrokerage) return { ok: false, error: "Forbidden" }
    const savedBy = (row as { created_by?: string | null }).created_by ?? null
    if (savedBy !== ctx.userId) {
      const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
      if (!listed.ok) return { ok: false, error: listed.error }
      const mayRemove = listed.scope.canWrite && (listed.scope.kind === "tenant" || (!!savedBy && agentWorkInListScope(listed.scope, { userId: savedBy })))
      if (!mayRemove) return { ok: false, error: "Only the person who saved this image, or a leader over their work, can remove it." }
    }
  }
  // The delete's tenant is a DISCRIMINATOR, never an absent id (lib/kernel/tenant-scope.ts): a platform row is every
  // tenant's only because platform marketing staff were proven above; a tenant row REFUSES a missing brokerage.
  const { tenantScope, platformScope, applyTenantScope, scopeBrokerageId } = await import("@/lib/kernel/tenant-scope")
  const scope = (row as { visibility_scope?: string }).visibility_scope === "platform"
    ? platformScope("a platform library image, removed by platform marketing staff (gateStaffAction checked above, evidence written)")
    : tenantScope((row as { brokerage_id?: string | null }).brokerage_id, "removeLibraryImageAction")
  const rowTenant = scopeBrokerageId(scope)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async (): Promise<Awaited<ReturnType<typeof removeLibraryImageAction>>> => {
  // Tenant-pinned for a tenant row and COUNTED (CLAUDE.md §3: a delete that matches nothing also resolves).
  const { data: removed, error } = await applyTenantScope(svc.from("marketing_assets").delete().eq("id", id) as any, scope).select("id")
  if (error) return { ok: false, error: error.message }
  return (removed?.length ?? 0) === 0 ? { ok: false, error: "That image was already gone — nothing was removed." } : { ok: true }
  }
  return rowTenant ? ledgerSessionAction({ brokerageId: rowTenant, action: "marketing.library_image.remove", actor: { type: "user", userId: p.userId }, subject: { type: "marketing_asset", id: id }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED", ...(staffAct ? { detail: { privileged_audit_id: staffAct.auditId, privileged_until: staffAct.expiresAt } } : {}) }, ledgered).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r)) : ledgered()
}

/** Is the SESSION a seat of THIS tenant (getAgentContext's resolved tenant is the row's)? A context that cannot resolve is "no". */
async function sessionSeatInTenant(rowBrokerage: string | null): Promise<boolean> {
  if (!rowBrokerage) return false
  const ctx = await getAgentContext().catch(() => null)
  return !!ctx?.isAuthenticated && !!ctx.userId && !!ctx.brokerageId && ctx.brokerageId === rowBrokerage
}
