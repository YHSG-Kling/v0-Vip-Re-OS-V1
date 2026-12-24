"use server"

/**
 * Stock video clip uploader — lets agents and team leads add their own
 * intros, outros, b-roll, and avatar backgrounds into video_assets so the
 * BrollPicker / the wizard's background step can offer them as one-click
 * choices in the video wizard. (BackgroundPicker deleted 2026-09-01 —
 * survivor: app/dashboard/videos/create/video-create-client.tsx.)
 *
 * Scope choices:
 *   - 'agent'      → visible only to the uploading agent
 *   - 'team'       → visible to every agent on the same team
 *                    (requires the uploader to be on a team)
 *   - 'brokerage'  → broker / admin only; reaches every agent
 *
 * Storage: clips land in the existing 'listing-media' bucket under
 * stock-clips/{scope}/{id}/{filename}.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
// Imported from the defining modules, not the barrel (wave 144, lane 144Z — test:proxy-graph-budget: the barrel pulls every
// sibling module into app/crm/page.tsx's graph; the same symbols, nothing else).
import { toCanonicalRoleOrDefault } from "@/lib/security/types"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

/** Wave 159 lane F5 (R2D-P2f): true only for a public object in this project's listing-media bucket under stock-clips/. */
function isOwnStockClipUrl(raw: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return false
  try {
    const u = new URL(raw)
    const own = new URL(base)
    if (u.protocol !== "https:" || u.origin !== own.origin || u.username || u.password) return false
    const path = decodeURIComponent(u.pathname)
    return path.startsWith("/storage/v1/object/public/listing-media/stock-clips/") && !path.includes("..")
  } catch {
    return false
  }
}

const ALLOWED_CATEGORIES = ["intro", "outro", "b_roll", "avatar_background"] as const
type AllowedCategory = typeof ALLOWED_CATEGORIES[number]

export interface UploadStockClipInput {
  /** Public URL to a file already in storage. Caller uploads to storage first, then calls this. */
  fileUrl:          string
  thumbnailUrl?:    string | null
  title:            string
  description?:     string | null
  category:         AllowedCategory
  scope:            "agent" | "team" | "brokerage"
  durationSeconds?: number | null
  tags?:            string[]
}

export interface UploadStockClipResult {
  success: boolean
  assetId?: string
  error?: string
}

export async function uploadStockClip(input: UploadStockClipInput): Promise<UploadStockClipResult> {
  if (!ALLOWED_CATEGORIES.includes(input.category)) {
    return { success: false, error: `Invalid category: ${input.category}` }
  }
  if (!input.fileUrl || !input.title) {
    return { success: false, error: "fileUrl and title are required" }
  }
  // Wave 159 lane F5 (R2D-P2f): the clip must be one the picker uploaded — this project's storage, the listing-media
  // bucket, the stock-clips/ prefix. Any other address (another site, a tracking pixel, an internal host) is refused.
  if (!isOwnStockClipUrl(input.fileUrl) || (input.thumbnailUrl && !isOwnStockClipUrl(input.thumbnailUrl))) {
    return { success: false, error: "Upload the clip here first — a clip from another address can't be added to the library." }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const svc = createServiceClient()

  // Resolve the uploader's brokerage + agent identity + team
  const [{ data: profile }, { data: agentRow }] = await Promise.all([
    svc
      .from("users")
      .select("brokerage_id, user_type")
      .eq("id", user.id)
      .maybeSingle(),
    svc
      .from("agents")
      .select("id, team_id")
      .eq("user_id", user.id)
      .maybeSingle(),
  ])

  if (!profile?.brokerage_id) {
    return { success: false, error: "No brokerage on profile" }
  }

  const role = toCanonicalRoleOrDefault(profile.user_type, "agent")

  // Enforce scope rules:
  //   - brokerage scope requires broker / admin / superadmin
  //   - team scope requires the uploader to be on a team
  //   - agent scope requires an agents row
  // TRUE ADMIN GATE (operational: marketing clips) — repointed to the ONE tenant
  // roster, asked of the raw user_type (the predicate accepts every legacy input
  // spelling the canonicalizer does). 'superadmin' was dead: 0 live rows store
  // that users.user_type.
  if (input.scope === "brokerage" && !isAdminOrBroker({ user_type: profile.user_type })) {
    return { success: false, error: "Only brokers and admins can publish brokerage-wide clips" }
  }
  if (input.scope === "team" && !agentRow?.team_id) {
    return { success: false, error: "You must be on a team to publish a team clip" }
  }
  if (input.scope === "agent" && !agentRow?.id) {
    return { success: false, error: "Your agent profile is incomplete" }
  }

  // Compute row scope. Most-specific wins so the picker can use coalesce-style
  // lookups: agent_id NOT NULL → private; agent_id NULL + team_id NOT NULL →
  // team; both NULL → brokerage. brokerage_id is always set so RLS / queries
  // never have to span tenants.
  const row: Record<string, unknown> = {
    title:            input.title,
    description:      input.description ?? null,
    video_url:        input.fileUrl,
    thumbnail_url:    input.thumbnailUrl ?? null,
    category:         input.category,
    tags:             input.tags ?? [],
    duration_seconds: input.durationSeconds ?? null,
    created_by:       user.id,
    brokerage_id:     profile.brokerage_id,
    agent_id:         input.scope === "agent" ? (agentRow?.id ?? null) : null,
    team_id:          input.scope === "team"  ? (agentRow?.team_id ?? null) : null,
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: profile.brokerage_id, action: "marketing.stock_clip.upload", actor: { type: "user", userId: user.id }, subject: { type: "video_asset" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { scope: input.scope, category: input.category } }, async () => {
  const { data, error } = await svc
    .from("video_assets")
    .insert(row)
    .select("id")
    .single()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Insert failed" }
  }

  return { success: true, assetId: data.id }
  })
}

/**
 * Remove a clip from the stock library — only the uploader, or a broker/admin in
 * the SAME brokerage, can remove one.
 *
 * WIRED (w4s1) — `app/dashboard/videos/components/BrollPicker.tsx`. That picker
 * could upload clips (`uploadStockClip`) but nothing could ever remove one, so a
 * mistyped title, a wrong-scope upload, or an unusable take was permanent and kept
 * being offered as a one-click choice in the video wizard.
 *
 * This is a HARD delete. The doc comment used to say "soft delete", which was
 * simply untrue — `video_assets` has no `deleted_at` column (verified live), and
 * the statement below is `.delete()`. Saying "soft" invited a caller to assume the
 * row was recoverable.
 *
 * NOT a duplicate of `app/actions/stock-library.ts:deleteStockAsset`, despite both
 * deleting from `video_assets`. The two lanes use DIFFERENT scope models that both
 * exist on the live table: this one scopes by `created_by` / `agent_id` / `team_id`
 * / `brokerage_id` (what `uploadStockClip` and the BrollPicker write), while
 * `deleteStockAsset` scopes by `scope_type` / `scope_id` (what
 * `registerStockAsset` and the stock-library settings page write). A row written by
 * one lane has NULLs in the other lane's scope columns, so `deleteStockAsset`
 * evaluates every branch of its `canEditScope` to false on a BrollPicker clip and
 * always answers "scope_forbidden". Neither can delete the other's rows; deleting
 * either function would strand its lane's assets permanently.
 */
export async function deleteStockClip(assetId: string): Promise<{ success: boolean; error?: string }> {
  if (!assetId) return { success: false, error: "assetId required" }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const svc = createServiceClient()
  // `error` is destructured deliberately: supabase-js RESOLVES a refused read, and
  // treating a refusal as "clip not found" is only correct because we then refuse.
  // Reported separately so a real failure is not mislabeled as a missing row.
  const { data: clip, error: readErr } = await svc
    .from("video_assets")
    .select("created_by, brokerage_id, agent_id, team_id")
    .eq("id", assetId)
    .maybeSingle()
  if (readErr) return { success: false, error: "Could not verify this clip" }
  if (!clip) return { success: false, error: "Clip not found" }

  const isOwner = clip.created_by === user.id
  let isAdmin = false
  if (!isOwner) {
    const { data: profile, error: profileErr } = await svc
      .from("users")
      .select("user_type, brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    if (profileErr) return { success: false, error: "Could not verify your seat" }
    // TRUE ADMIN GATE — same repoint as the upload gate above.
    isAdmin = isAdminOrBroker({ user_type: profile?.user_type }) && !!clip.brokerage_id && profile?.brokerage_id === clip.brokerage_id
    // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead or an office broker hard-deleted any clip of the
    // tenant (another team's, an agent's private clip). The admin arm now needs the ONE list scope with write reach
    // (lib/auth/agent-work-oversight.ts) and the clip's owner — its uploader, agent or team — inside it; a clip that names
    // none of them is the brokerage's own and needs the tenant-wide scope. Before the receipt and the delete.
    if (isAdmin) {
      const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const listed = await resolveAgentWorkListScope(svc, { userId: user.id, brokerageId: clip.brokerage_id as string, userType: (profile?.user_type as string | null) ?? null })
      if (!listed.ok) return { success: false, error: listed.error }
      const c = clip as { created_by?: string | null; agent_id?: string | null; team_id?: string | null }
      const owned = !!(c.created_by || c.agent_id || c.team_id)
      isAdmin = listed.scope.canWrite && (listed.scope.kind === "tenant" || (owned && (
        (!!c.created_by && agentWorkInListScope(listed.scope, { userId: c.created_by }))
        || (!!c.agent_id && agentWorkInListScope(listed.scope, { agentId: c.agent_id }))
        || (!c.created_by && !c.agent_id && !!c.team_id && agentWorkInListScope(listed.scope, { teamId: c.team_id })))))
    }
  }
  if (!isOwner && !isAdmin) {
    return { success: false, error: "Only the uploader or a broker/admin who oversees this clip can delete it" }
  }

  const remove = async (): Promise<{ success: boolean; error?: string }> => {
  // COUNTED (CLAUDE.md §3): a delete that matches nothing resolves clean — the count says whether the clip went.
  const { data: gone, error } = await svc.from("video_assets").delete().eq("id", assetId).select("id")
  if (error) return { success: false, error: error.message }
  if ((gone ?? []).length !== 1) return { success: false, error: "That clip was already removed." }
  return { success: true }
  }
  // WAVE 155 (155R14): the receipt — tenant = the clip's (the uploader's own, or an admin proven in that brokerage); none → as before.
  if (!clip.brokerage_id) return remove()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: clip.brokerage_id, action: "marketing.stock_clip.delete", actor: { type: "user", userId: user.id }, subject: { type: "video_asset", id: assetId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED", detail: { as_owner: isOwner } }, remove)
}
