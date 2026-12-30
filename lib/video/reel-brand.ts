// lib/video/reel-brand.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE brand resolver + ONE delivery sweep for the presentation reels (the
// weekly Partners' Meeting show + the monthly board-packet video). KEEP-ONE:
// both producers were about to grow their own brand lookups and their own
// completed-render sweeps — this is the single copy.
//
// Brand comes from the LIVE tenant tables — never the legacy HeyGen-era
// video_branding_presets. Defaults keep the reels rendering when a tenant
// hasn't finished the brand wizard (navy/amber, the composition defaults).
//
// ── MERGED ONTO THE ONE BRAND CASCADE (lane 76D, orphan doctrine §1.1) ──────
// This function used to be a SECOND brand resolver: its own two-table read
// (brokerages.primary_color/logo_url + brokerage_brand_settings.accent_color)
// beside lib/branding/resolve-brand-context.ts resolveBrandContext — the
// resolver scripts/brand-cascade-simulator.ts (test:brand-cascade) proves is
// "THE single brand source of truth every consumer should call". The two
// disagreed in exactly the way that proof exists to catch: the onboarding
// brand WIZARD writes logo + colors to global_settings (per brokerage_id), and
// resolveBrandContext folds that tier in (team → brokerages → global_settings)
// while this read never did — so a tenant whose brand was configured through
// onboarding got navy/amber DEFAULTS on every reel, thumbnail, flyer and door
// hanger this resolver feeds, and an agent on a team never got the team's
// logo/colors their contacts recognise. Same drift test:brand-cascade closed
// for postcards / portal / email in wave 36, still open on the video lane.
//
// Survivor: resolveBrandContext (per-attribute cascade, tenant-scoped at every
// tier — global_settings is read `.eq("brokerage_id", …)`, so no platform
// brand can ever reach a tenant video through it). This is now an ADAPTER to
// the ReelBrand shape the compositions consume, not a resolver. The `svc`
// parameter stays: it resolves the agent's team (agents.team_id) so an
// agent-scoped render inherits the team tier — the same agents→team walk
// lib/remotion/stock-pick.ts and lib/video/broll-picker.ts do for stock assets.

const HEX = /^#[0-9a-fA-F]{6}$/

export interface ReelBrand {
  primaryColor: string
  accentColor: string
  brokerageName: string
  logoUrl: string | null
  showEhoMark: boolean
  /** global_settings.font_family — null when the tenant set none. */
  fontFamily: string | null
}

// File-local (not exported): callers pass an object literal; nothing imports the shape.
interface ReelBrandScope {
  /** users.id of the rendering agent — resolves the team tier of the cascade
   *  (teams.logo_url / primary_color / accent_color win over the brokerage's)
   *  and the agent's own tagline source. Omit for brokerage-level reels
   *  (partners' meeting, board packet). */
  agentUserId?: string | null
  /** teams.id when the caller already knows it; otherwise derived from the agent. */
  teamId?: string | null
}

/** The tenant's video brand through the ONE brand cascade (resolveBrandContext),
 *  adapted to the shape every reel composition's `brand` prop consumes. */
export async function resolveReelBrand(svc: any, brokerageId: string, scope: ReelBrandScope = {}): Promise<ReelBrand> {
  let name = "Your Brokerage", primary: string | null = null, logo: string | null = null, accent: string | null = null, font: string | null = null
  try {
    // The team tier is keyed by teams.id; an agent-scoped render finds it
    // through agents.team_id (users.id → agents.user_id — the two id classes
    // are DISJOINT, CLAUDE.md §3). Best-effort: no team row → brokerage tier.
    let teamId: string | null = scope.teamId ?? null
    if (!teamId && scope.agentUserId) {
      try {
        const { data: agentRow } = await svc.from("agents").select("team_id").eq("user_id", scope.agentUserId).maybeSingle()
        teamId = (agentRow as { team_id?: string | null } | null)?.team_id ?? null
      } catch { /* team resolution is best-effort — the cascade falls to the brokerage tier */ }
    }
    // Dynamic import: resolve-brand-context.ts is `server-only`; this module
    // stays importable by the proofs that read its pure delivery sweep.
    const { resolveBrandContext } = await import("@/lib/branding/resolve-brand-context")
    const ctx = await resolveBrandContext({ brokerageId, teamId, agentUserId: scope.agentUserId ?? null })
    name = ctx.brokerageName
    primary = ctx.visual.primaryColor
    logo = ctx.visual.logoUrl
    accent = ctx.visual.accentColor
    font = ctx.visual.fontFamily
  } catch { /* defaults below */ }
  return {
    primaryColor: HEX.test(primary ?? "") ? (primary as string) : "#0F172A",
    accentColor: HEX.test(accent ?? "") ? (accent as string) : "#F59E0B",
    brokerageName: name,
    logoUrl: logo,
    showEhoMark: true,
    fontFamily: font,
  }
}

/** OI-W160-13: all marketing carries the brokerage or team logo. With none resolved a render is held with this note, never made bare. */
export const LOGO_HOLD = "Add your logo in brand settings (team or brokerage): videos are not rendered without it."

export interface ReelDeliveryResult { completed: number; notified: number; signaled: number }

/**
 * Generic sweep: COMPLETED reels of one entity_type in the window → one
 * notification per broker admin, deduped forever by the render-id marker —
 * PLUS one OUTCOME SIGNAL per delivered render (wave 58 — the video-loop audit
 * named this the missing half: these two reels render/poll/retry through the
 * SAME registry rail every other video-producing pipeline uses, but delivery
 * dead-ended at an in-app notification with no asset_manager announcement onto
 * the inter-manager bus, unlike every ai_video_projects-linked render, which
 * lib/kernel/video-coordination.ts announces on completion). `toManager` +
 * `signalType` are supplied by the caller because the two reels this sweep
 * serves have DIFFERENT owning managers (lib/kernel/manager-registry.ts:
 * partners_meeting → campaign_orchestrator, board_packet → finance_manager) —
 * never a shared/default target, per "be careful which managers you assign
 * FROM and TO" (wave 49). fromManager is ALWAYS "asset_manager" — the asset
 * owner publishing, same convention as video-coordination.ts. Deduped on
 * entity_id=render id (independent of the notification dedup above, so a
 * signal still fires even if every admin notification was already sent by an
 * earlier pass — e.g. after a temporary manager-registry hiccup).
 */
export async function deliverCompletedReels(
  svc: any,
  p: {
    entityType: string
    sinceIso: string
    notificationType: string
    title: string
    bodyIntro: string
    /** The manager this entityType's OUTCOME signal announces to. Never
     *  "asset_manager" itself — publishManagerSignal refuses a self-route. */
    toManager: import("@/lib/kernel/manager-registry").ManagerKey
    /** manager_signals.signal_type for this reel's completion announcement. */
    signalType: string
  },
): Promise<ReelDeliveryResult> {
  const out: ReelDeliveryResult = { completed: 0, notified: 0, signaled: 0 }
  const { data: renders } = await svc.from("remotion_composition_renders")
    .select("id, brokerage_id, output_url")
    .eq("entity_type", p.entityType)
    .eq("render_status", "succeeded").not("output_url", "is", null)
    .gte("created_at", p.sinceIso).limit(200)
  const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
  for (const ren of ((renders ?? []) as any[])) {
    out.completed += 1
    const marker = `[reel:${ren.id}]`
    const { data: dup } = await svc.from("notifications").select("id")
      .eq("brokerage_id", ren.brokerage_id).ilike("body", `%${marker}%`).limit(1).maybeSingle()
    if (!dup) {
      // WAVE 159 (lane 159A1, Q33): this sweep's only callers are the two money reels — the partners' meeting (the tenant's
      // booked GCI and pipeline) and the board packet (the tenant's production and attributed GCI). It announced them to the first
      // five finance-tier user types, office brokers of a multi-office tenant included; it announces them now only to people
      // whose reach is the whole tenant (lane 159A0's list scope, kind "tenant") — the same audience the meeting and the packet
      // themselves now have. A roster that cannot be read notifies nobody (the next sweep retries: the marker is not written).
      const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
      const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
      const { data: admins, error: adminsErr } = await svc.from("users").select("id, user_type")
        .eq("brokerage_id", ren.brokerage_id).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(50)
      if (adminsErr) console.error(`[reel-brand.ts] ${ren.id}: the leadership roster could not be read — nobody was notified`)
      const readers: Array<{ id: string }> = []
      for (const u of ((adminsErr ? [] : admins ?? []) as Array<{ id: string; user_type: string | null }>)) {
        if (readers.length >= 5) break
        const reach = await resolveAgentWorkListScope(svc, { userId: u.id, brokerageId: ren.brokerage_id, userType: u.user_type })
        if (reach.ok && reach.scope.kind === "tenant") readers.push({ id: u.id })
      }
      for (const u of readers) {
        const { error: notifyError } = await svc.from("notifications").insert({
          user_id: u.id, brokerage_id: ren.brokerage_id, type: p.notificationType,
          title: p.title,
          body: `${p.bodyIntro} Watch: ${ren.output_url} ${marker}`,
          priority: "medium", channel: "in_app", is_read: false,
        }).then(undefined, () => {})
        if (notifyError) console.warn("[reel-brand.ts] notifications insert refused — the bell will not ring:", notifyError.message)
        out.notified += 1
      }
    }
    // THE OUTCOME SIGNAL — separately deduped (entity_id = this render's id),
    // so it still fires exactly once even on a re-run where the notification
    // dedup above already short-circuited.
    const signal = await publishManagerSignal({
      brokerageId:  ren.brokerage_id,
      fromManager:  "asset_manager",
      toManager:    p.toManager,
      signalType:   p.signalType,
      message:      `${p.title} — ${ren.output_url}`,
      entityType:   p.entityType,
      entityId:     ren.id,
      payload:      { output_url: ren.output_url },
    })
    if (signal.ok) out.signaled += 1
  }
  return out
}

/** PURE — the render's photos and their SAVED focus points. A focus lives on the listings.photos element itself
 *  (`{ url, focus: { x, y } }`, 0..1); a photo without one is centred and counted in the note. */
export function listingPhotoFrames(listingPhotos: unknown, mediaUrls: string[], opts: { demo?: boolean; mediaSources?: Array<string | null> } = {}): { imageUrls: string[]; photoFocus: Record<string, { x: number; y: number }>; photoLabels: Record<string, string>; photoDetails: Record<string, string>; note: string | null } {
  const entries = (Array.isArray(listingPhotos) ? listingPhotos : []).map((p) => (typeof p === "string" ? { url: p, focus: null } : (p as { url?: unknown; focus?: any })))
  const imageUrls = (mediaUrls.length ? mediaUrls : entries.map((e) => String(e?.url ?? "")).filter(Boolean)).slice(0, 12)
  const photoFocus: Record<string, { x: number; y: number }> = {}
  // A real listing never shows an AI image (MLS misrepresentation): only a demo render may, and it is labelled.
  const sources = [...(opts.mediaSources ?? []), ...entries.map((e) => (e as { source?: unknown })?.source)]
  if (!opts.demo && sources.some((v) => /^ai(_|$)/i.test(String(v ?? "")))) throw new Error("this listing's photos include AI-generated images, which a real listing may never show: no video is rendered")
  const unit = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1
  for (const e of entries) if (e?.focus && unit(e.focus.x) && unit(e.focus.y) && imageUrls.includes(String(e.url))) photoFocus[String(e.url)] = { x: e.focus.x, y: e.focus.y }
  // What a photo shows, when the listing says so (`{ url, label: "kitchen" }`): the narration names only these.
  const photoLabels: Record<string, string> = {}
  for (const e of entries) { const l = String((e as { label?: unknown })?.label ?? "").trim().toLowerCase(); if (/^[a-z][a-z ]{1,39}$/.test(l) && imageUrls.includes(String(e.url))) photoLabels[String(e.url)] = l }
  // A demo tenant may show AI images only when they are marked as demo images.
  if (opts.demo && sources.some((v) => /^ai(_|$)/i.test(String(v ?? "")) && v !== DEMO_PHOTO_SOURCE)) throw new Error(`a demo render shows AI images only when marked ${DEMO_PHOTO_SOURCE}: no video is rendered`)
  // The listing's own fact about what a photo shows (`{ detail: "has wide-plank white oak floors" }`).
  const photoDetails: Record<string, string> = {}
  for (const e of entries) { const d = String((e as { detail?: unknown })?.detail ?? "").trim().replace(/[.\s]+$/, ""); if (/^[a-z0-9][a-z0-9 ,'-]{3,89}$/i.test(d) && imageUrls.includes(String(e.url))) photoDetails[String(e.url)] = d }
  const missing = imageUrls.filter((u) => !photoFocus[u]).length
  return { imageUrls, photoFocus, photoLabels, photoDetails, note: missing ? `${missing} of ${imageUrls.length} photos have no saved focus point; they are centred` : null }
}

/** PURE — which listing photo stands behind each market figure. */
export function marketBackdrops(imageUrls: string[]): Record<string, string> | null {
  if (!imageUrls.length) return null
  return { median_sale_price: imageUrls[1] ?? imageUrls[0], dom: imageUrls[0], active: imageUrls[3] ?? imageUrls[0] }
}

/** The one mark an AI image may carry into a render, and only on a demo tenant (brokerages.is_demo). */
export const DEMO_PHOTO_SOURCE = "ai_generated_demo"

/** Is this the demo tenant? A read that cannot be made throws: nothing renders or publishes on a guess. */
export async function isDemoTenant(svc: { from: (t: string) => any }, brokerageId: string): Promise<boolean> {
  const { data, error } = await svc.from("brokerages").select("is_demo").eq("id", brokerageId).maybeSingle()
  if (error) throw new Error(`the demo flag could not be read: ${error.message}`)
  return (data as { is_demo?: boolean | null } | null)?.is_demo === true
}

export const DEMO_PUBLISH_REFUSAL = "Not published — this is a demo tenant: its videos and images are fictional and can never be posted or scheduled."
