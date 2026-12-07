"use server"

// app/actions/marketing/image-library.ts
// ─────────────────────────────────────────────────────────────────────────────
// SHARED IMAGE LIBRARY actions — stock search (creds-gated Pexels), save-to-
// library, and the union list every picker uses (mine + platform-shared).
// Platform-scope writes are gated to platform marketing staff (platformStaffCan);
// tenant writes ride the caller's brokerage. AI images already land on this same
// rail via generate-marketing-image — this adds stock + curation, NOT a second
// generation path.

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity"
import { platformStaffCan } from "@/lib/platform/platform-staff-roster"
import { searchPexels, validateLibrarySave, type LibraryImage } from "@/lib/marketing/image-library"

async function callerProfile(): Promise<{ userId: string; userType: string | null; platformRole: string | null } | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from("users").select("user_type, platform_role").eq("id", user.id).maybeSingle()
  return { userId: user.id, userType: (data as any)?.user_type ?? null, platformRole: (data as any)?.platform_role ?? null }
}

function isPlatformMarketing(p: { userType: string | null; platformRole: string | null }): boolean {
  return p.userType === "superadmin"
    || platformStaffCan(p.platformRole, "marketing")
    || platformStaffCan(p.userType, "marketing")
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

  if (v.scope === "platform") {
    if (!isPlatformMarketing(p)) return { ok: false, error: "Forbidden — platform marketing staff only" }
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
  return brokerageId ? ledgerSessionAction({ brokerageId: brokerageId, action: "marketing.library_image.save", actor: { type: "user", userId: p.userId }, subject: { type: "marketing_asset", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { scope: v.scope } }, ledgered).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r)) : ledgered()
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
export async function removeLibraryImageAction(id: string): Promise<{ ok: boolean; error?: string }> {
  const p = await callerProfile()
  if (!p) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const { data: row, error: rowErr } = await svc.from("marketing_assets")
    .select("id, visibility_scope, brokerage_id, created_by").eq("id", id).eq("asset_type", "image").maybeSingle()
  if (rowErr) return { ok: false, error: "That image could not be read — nothing was removed." }
  if (!row) return { ok: false, error: "Not found" }

  if ((row as any).visibility_scope === "platform") {
    if (!isPlatformMarketing(p)) return { ok: false, error: "Forbidden — platform marketing staff only" }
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
    ? platformScope("a platform library image, removed by platform marketing staff (isPlatformMarketing checked above)")
    : tenantScope((row as { brokerage_id?: string | null }).brokerage_id, "removeLibraryImageAction")
  const rowTenant = scopeBrokerageId(scope)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async (): Promise<Awaited<ReturnType<typeof removeLibraryImageAction>>> => {
  // Tenant-pinned for a tenant row and COUNTED (CLAUDE.md §3: a delete that matches nothing also resolves).
  const { data: removed, error } = await applyTenantScope(svc.from("marketing_assets").delete().eq("id", id) as any, scope).select("id")
  if (error) return { ok: false, error: error.message }
  return (removed?.length ?? 0) === 0 ? { ok: false, error: "That image was already gone — nothing was removed." } : { ok: true }
  }
  return rowTenant ? ledgerSessionAction({ brokerageId: rowTenant, action: "marketing.library_image.remove", actor: { type: "user", userId: p.userId }, subject: { type: "marketing_asset", id: id }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r)) : ledgered()
}
