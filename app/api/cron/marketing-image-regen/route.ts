/**
 * app/api/cron/marketing-image-regen/route.ts
 *
 * Wave 39 m174 — drains the Asset Manager's image-regeneration queue. When
 * the manager proposes regenerate_asset(kind=image) and the broker
 * approves, the row is flagged marketing_assets.regen_status='requested';
 * this cron re-runs generateImage from the stored metadata.original_prompt
 * and swaps asset_url in place. The image equivalent of the m172
 * composition-render-queue — closes the dead-flag gap where "regenerate
 * this off-brand image" did nothing.
 *
 * One row per tick (image gen + logo composite is ~10-20s). A failure
 * lands regen_status='failed' (NOT retried automatically — the manager
 * decides). Auth: CRON_SECRET.
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextResponse, type NextRequest } from "next/server"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { createServiceClient } from "@/lib/supabase/service"
import { generateImage, type ImagePurpose, type ImageSize } from "@/lib/ai/image-generation"
import { enqueueStaleScreenshotStills, recaptureScreenshotAsset, seedMissingDemoStill, SCREENSHOT_ASSET_KIND, type ScreenshotAssetRow } from "@/lib/assets/screenshot-capture"

export const dynamic = "force-dynamic"
export const maxDuration = 120
export const runtime = "nodejs"


interface AssetRow {
  id:            string
  brokerage_id:  string
  agent_user_id: string | null
  asset_name:    string | null
  metadata:      Record<string, unknown> | null
}

export async function GET(req: NextRequest) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const cronDoor = await decideCronRun({ cron_name: "marketing-image-regen", cron_path: "/app/api/cron/marketing-image-regen/route.ts" }) // cron decision door (155R1)
  if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })

  const svc = createServiceClient()

  // Lane 78B — DEMO STILL REFRESH rides THIS loop (no new cron): screenshot
  // rows (metadata.asset_kind='screenshot') older than STILL_MAX_AGE_DAYS are
  // flagged 'requested' here and re-captured below when claimed, one per tick
  // like every other regen. lib/assets/screenshot-capture.ts is the seam.
  const stale = await enqueueStaleScreenshotStills(svc)
  if (stale.error) console.warn("[marketing-image-regen] stale demo-still sweep refused:", stale.error)

  // Claim one requested row atomically (requested → processing).
  const { data: candidate } = await svc.from("marketing_assets")
    .select("id")
    .eq("regen_status", "requested")
    .order("updated_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  const cand = candidate as { id: string } | null
  if (!cand) {
    // An idle tick SEEDS one missing demo still (the registry fills itself
    // over the ticks; a refusal is reported here, not swallowed).
    const seeded = await seedMissingDemoStill(svc)
    return NextResponse.json({
      ran_at: new Date().toISOString(), processed: 0,
      demo_still_seeded: seeded.surfaceId,
      demo_still_result: seeded.result ? (seeded.result.ok ? { ok: true, url: seeded.result.url, cached: seeded.result.cached } : { ok: false, reason: seeded.result.reason }) : null,
    })
  }

  // The claim's timestamp is this regen's identity — the image spend books once per claim (wave 139).
  const claimedAt = new Date().toISOString()
  const claim = await svc.from("marketing_assets")
    .update({ regen_status: "processing", updated_at: claimedAt })
    .eq("id", cand.id)
    .eq("regen_status", "requested")
    .select("id, brokerage_id, agent_user_id, asset_name, metadata")
    .maybeSingle()
  const asset = claim.data as AssetRow | null
  if (!asset) return NextResponse.json({ ran_at: new Date().toISOString(), processed: 0, note: "lost claim race" })

  const meta = asset.metadata ?? {}

  // A screenshot row is RE-CAPTURED (same id, new asset_url), never re-generated.
  if (meta.asset_kind === SCREENSHOT_ASSET_KIND) {
    const { data: full, error: fullErr } = await svc.from("marketing_assets")
      // brokerage_id / created_by / tags: a TENANT-owned still (wave 80D)
      // re-captures into the same tenant with its uses — recaptureScreenshotAsset
      // reads the owner off the row.
      .select("id, brokerage_id, created_by, tags, asset_name, asset_url, thumbnail_url, approval_status, updated_at, metadata").eq("id", asset.id).maybeSingle()
    if (fullErr || !full) {
      await sentinelWrite(svc, svc.from("marketing_assets").update({ regen_status: "failed" }).eq("id", asset.id), { table: "marketing_assets", flow: "marketing_assets_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
      return NextResponse.json({ processed: 1, asset_id: asset.id, ok: false, error: `screenshot row read refused: ${fullErr?.message ?? "no row"}` }, { status: 200 })
    }
    const shot = await recaptureScreenshotAsset(svc, full as ScreenshotAssetRow)
    if (!shot.ok) {
      await svc.from("marketing_assets").update({ regen_status: "failed" }).eq("id", asset.id)
      return NextResponse.json({ processed: 1, asset_id: asset.id, ok: false, error: shot.reason }, { status: 200 })
    }
    return NextResponse.json({ ran_at: new Date().toISOString(), processed: 1, asset_id: asset.id, ok: true, image_url: shot.url, kind: "screenshot" })
  }

  const prompt = String(meta.original_prompt ?? "")
  if (!prompt) {
    await sentinelWrite(svc, svc.from("marketing_assets").update({ regen_status: "failed" }).eq("id", asset.id), { table: "marketing_assets", flow: "marketing_assets_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    return NextResponse.json({ processed: 1, asset_id: asset.id, ok: false, error: "no original_prompt in metadata" }, { status: 200 })
  }

  try {
    // Rebuild brand hints from the tenant so the regen preserves treatment.
    const [{ data: b }, { data: u }] = await Promise.all([
      svc.from("brokerages").select("name, logo_url, brand_primary_color:primary_color, license_number").eq("id", asset.brokerage_id).maybeSingle(),
      asset.agent_user_id
        ? svc.from("users").select("first_name, last_name").eq("id", asset.agent_user_id).maybeSingle()
        : Promise.resolve({ data: null } as { data: null }),
    ])
    const broker = b as { name: string | null; logo_url: string | null; brand_primary_color: string | null; license_number: string | null } | null
    const usr = u as { first_name: string | null; last_name: string | null } | null
    const isMls = meta.usage_intent === "mls"

    const result = await generateImage({
      prompt,
      purpose: (meta.purpose as ImagePurpose) ?? "social_post",
      size:    (meta.size as ImageSize) ?? "1024x1024",
      brand: {
        brokerageName: broker?.name ?? null,
        primaryColor:  broker?.brand_primary_color ?? null,
        agentName:     usr ? [usr.first_name, usr.last_name].filter(Boolean).join(" ") || null : null,
        logoUrl:       isMls ? null : (await (await import("@/lib/branding/resolve-brand-context")).resolveBrandLogo({ brokerageId: asset.brokerage_id, agentUserId: asset.agent_user_id ?? null })) ?? broker?.logo_url ?? null,
        noLogo:        isMls,
        mlsClean:      isMls, // generateImage lets only an MLS-clean image go without the logo
      },
      listingContext: meta.listing_address
        ? { address: String(meta.listing_address) }
        : undefined,
      spend: { brokerageId: asset.brokerage_id, userId: asset.agent_user_id, feature: "marketing_image_regen", manager: "asset_manager", idempotencyKey: `marketing_image_regen:${asset.id}:${claimedAt}` },
    })

    if (!result.success || !result.imageUrl) {
      await sentinelWrite(svc, svc.from("marketing_assets").update({ regen_status: "failed" }).eq("id", asset.id), { table: "marketing_assets", flow: "marketing_assets_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
      return NextResponse.json({ processed: 1, asset_id: asset.id, ok: false, error: result.error ?? "generateImage failed" }, { status: 200 })
    }

    await sentinelWrite(svc, svc.from("marketing_assets").update({
      asset_url:     result.imageUrl,
      thumbnail_url: result.thumbnailUrl ?? result.imageUrl,
      regen_status:  null,
      updated_at:    new Date().toISOString(),
      metadata: {
        ...meta,
        revised_prompt: result.revisedPrompt,
        regen_count:    (typeof meta.regen_count === "number" ? meta.regen_count : 0) + 1,
        last_regen_at:  new Date().toISOString(),
      },
    }).eq("id", asset.id), { table: "marketing_assets", flow: "marketing_assets_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

    return NextResponse.json({ ran_at: new Date().toISOString(), processed: 1, asset_id: asset.id, ok: true, image_url: result.imageUrl })
  } catch (e) {
    await sentinelWrite(svc, svc.from("marketing_assets").update({ regen_status: "failed" }).eq("id", asset.id), { table: "marketing_assets", flow: "marketing_assets_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    return NextResponse.json({ processed: 1, asset_id: asset.id, ok: false, error: (e as Error).message }, { status: 500 })
  }
}
