"use server"

/**
 * lib/marketing/qr-asset-linker.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * LAYER 9.1 — QR Code to Marketing Asset Linker
 *
 * Provides functions to link/unlink QR codes to marketing assets.
 * Reads from: qr_codes
 * Writes to:  marketing_asset_qr_links
 *
 * Emits KernelEvent.QR_ATTACHED_TO_ASSET on successful link.
 */

import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// WAVE 159 (lane 159P): the two kernel symbols are imported from their DEFINING modules, not the lib/kernel/index.ts
// barrel — the barrel's ~30 re-exported modules (calendar, lifecycle, onboarding, preview, contracts…) were compiled into
// every page that reaches this linker (marketing studio, content-command) for these two names alone. Same functions.
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
// WAVE 152 (lane 152C): the one coarse device classifier and the pre-m946 read fallback (pure QR contract).
import { qrDeviceClass } from "./qr-contract"

// ─── TYPES ────────────────────────────────────────────────────────────────────

/** marketing_asset_qr_links.placement_type — EXACTLY the live CHECK
 *  (scripts/check-vocabularies.ts marketing_asset_qr_links.placement_type).
 *
 *  TOMBSTONE (§6, wave 82D — the 81D open item): this union used to read
 *  flyer | postcard | sign_rider | business_card | brochure | social_post |
 *  email | website | other — a local vocabulary the database refuses for 6 of
 *  its 9 values (only "flyer" was ever insertable). One vocabulary per
 *  function: the CHECK is the survivor. A printed postcard/brochure is a
 *  "mailer", a social post a "social_landing", a video outro a "video_endcard".
 *  scripts/estimate-comparison-guard.ts holds this list equal to the cache. */
export type QrPlacementType =
  | "flyer"
  | "listing_asset"
  | "mailer"
  | "podcast_landing"
  | "social_landing"
  | "video_endcard"

// Module-private ("use server" files export only async functions): the same
// list as the type, for the fail-closed check below.
const QR_PLACEMENT_TYPES: readonly QrPlacementType[] = ["flyer", "listing_asset", "mailer", "podcast_landing", "social_landing", "video_endcard"]

/** Wave 36 — canonical semantic of where a QR scan lands. This enum is what analytics aggregates
 *  over; the CHECK constraint on qr_codes.destination_type (m148) is the source of truth for the
 *  allowed values.
 *
 *  MERGED: this file used to declare its own copy of the union. It is now an alias of the one
 *  declared next to the one QR minter, so the reader and the writer cannot drift into disagreeing
 *  about the live vocabulary — which is how a value outside the CHECK reaches an insert and gets
 *  silently refused. */
export type { QrDestinationType } from "./tracked-qr"
import type { QrDestinationType } from "./tracked-qr"

export interface QrLinkParams {
  marketingAssetId: string
  qrCodeId: string
  placementType: QrPlacementType
}

export interface QrLinkInfo {
  id: string
  qrCodeId: string
  placementType: QrPlacementType
  qrCode: {
    id: string
    label: string
    slug: string
    targetUrl: string
    scanCount: number
    leadCount: number
    isActive: boolean
  } | null
}

// ─── LINK QR TO ASSET ─────────────────────────────────────────────────────────

/**
 * linkQrToAsset
 *
 * Creates a link between a QR code and a marketing asset.
 * Validates that both the QR code and asset belong to the same brokerage.
 * Emits QR_ATTACHED_TO_ASSET kernel event on success.
 */
export async function linkQrToAsset(
  params: QrLinkParams
): Promise<{ success: boolean; linkId?: string; error?: string }> {
  // Fail closed BEFORE any read: a placement outside the live CHECK would be a
  // refused insert (supabase-js resolves it) — name it instead.
  if (!(QR_PLACEMENT_TYPES as readonly string[]).includes(String(params.placementType))) {
    return { success: false, error: `placement "${String(params.placementType)}" is not one of ${QR_PLACEMENT_TYPES.join(" | ")}` }
  }
  const { brokerageId, userId } = await getAgentContext()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.qr_asset_link.create", actor: { type: "user", userId: userId }, subject: { type: "marketing_asset", id: params.marketingAssetId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { qr_code_id: params.qrCodeId, placement: params.placementType } }, async () => {
  const supabase = await createClient()

  // Validate QR code exists and belongs to brokerage
  const { data: qrCode, error: qrError } = await supabase
    .from("qr_codes")
    .select("id, brokerage_id, is_active")
    .eq("id", params.qrCodeId)
    .single()

  if (qrError || !qrCode) {
    return { success: false, error: "QR code not found" }
  }

  if (qrCode.brokerage_id !== brokerageId) {
    return { success: false, error: "QR code does not belong to your brokerage" }
  }

  if (!qrCode.is_active) {
    return { success: false, error: "QR code is inactive" }
  }

  // Validate asset exists and belongs to brokerage
  const { data: asset, error: assetError } = await supabase
    .from("marketing_assets")
    .select("id, brokerage_id")
    .eq("id", params.marketingAssetId)
    .single()

  if (assetError || !asset) {
    return { success: false, error: "Marketing asset not found" }
  }

  if (asset.brokerage_id !== brokerageId) {
    return { success: false, error: "Asset does not belong to your brokerage" }
  }

  // Check for existing link (prevent duplicates)
  const { data: existingLink } = await supabase
    .from("marketing_asset_qr_links")
    .select("id")
    .eq("marketing_asset_id", params.marketingAssetId)
    .eq("qr_code_id", params.qrCodeId)
    .maybeSingle()

  if (existingLink) {
    return { success: false, error: "QR code is already linked to this asset" }
  }

  // Create the link
  const { data: link, error: linkError } = await supabase
    .from("marketing_asset_qr_links")
    .insert({
      brokerage_id: brokerageId,
      marketing_asset_id: params.marketingAssetId,
      qr_code_id: params.qrCodeId,
      placement_type: params.placementType,
    })
    .select("id")
    .single()

  if (linkError) {
    console.error("[v0] Error linking QR to asset:", linkError)
    return { success: false, error: linkError.message }
  }

  // Emit kernel event
  await processKernelEvent({
    event: KernelEvent.QR_ATTACHED_TO_ASSET,
    brokerageId: brokerageId ?? "",
    entityType: "marketing_asset",
    entityId: params.marketingAssetId,
  }).catch((err) => console.error("[QrAssetLinker] Kernel event failed:", err))

  return { success: true, linkId: link.id ?? "" }
  })
}

// ─── UNLINK QR FROM ASSET ─────────────────────────────────────────────────────

/**
 * unlinkQrFromAsset
 *
 * Removes a link between a QR code and a marketing asset.
 */
export async function unlinkQrFromAsset(
  linkId: string
): Promise<{ success: boolean; error?: string }> {
  const { brokerageId, userId } = await getAgentContext()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.qr_asset_link.remove", actor: { type: "user", userId: userId }, subject: { type: "marketing_asset_qr_link", id: linkId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = await createClient()

  const { data: removed, error } = await supabase
    .from("marketing_asset_qr_links")
    .delete()
    .eq("id", linkId)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (error) {
    console.error("[v0] Error unlinking QR from asset:", error)
    return { success: false, error: error.message }
  }
  if (!removed || removed.length === 0) return { success: false, error: "That QR link is not in your brokerage (or is already gone)" }

  return { success: true }
  })
}

// ─── GET ASSET QR LINKS ───────────────────────────────────────────────────────

/**
 * getAssetQrLinks
 *
 * Returns all QR codes linked to a specific marketing asset,
 * including QR code details (label, slug, scan count, etc.).
 */
export async function getAssetQrLinks(
  marketingAssetId: string
): Promise<{ success: boolean; links: QrLinkInfo[]; error?: string }> {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  const { data: links, error } = await supabase
    .from("marketing_asset_qr_links")
    .select(`
      id,
      qr_code_id,
      placement_type,
      qr_code:qr_codes(
        id,
        label,
        slug,
        target_url,
        scan_count,
        lead_count,
        is_active
      )
    `)
    .eq("marketing_asset_id", marketingAssetId)
    .eq("brokerage_id", brokerageId)

  if (error) {
    console.error("[v0] Error fetching asset QR links:", error)
    return { success: false, links: [], error: error.message }
  }

  const formattedLinks: QrLinkInfo[] = (links ?? []).map((link) => ({
    id: link.id,
    qrCodeId: link.qr_code_id,
    placementType: link.placement_type as QrPlacementType,
    qrCode: link.qr_code
      ? {
          id: (link.qr_code as any).id,
          label: (link.qr_code as any).label,
          slug: (link.qr_code as any).slug,
          targetUrl: (link.qr_code as any).target_url,
          scanCount: (link.qr_code as any).scan_count ?? 0,
          leadCount: (link.qr_code as any).lead_count ?? 0,
          isActive: (link.qr_code as any).is_active ?? false,
        }
      : null,
  }))

  return { success: true, links: formattedLinks }
}

// ─── GET QR CODE PERFORMANCE ──────────────────────────────────────────────────

/**
 * getQrCodePerformance
 *
 * Returns performance metrics for a QR code, including scan events
 * and conversion data.
 */
export async function getQrCodePerformance(
  qrCodeId: string
): Promise<{
  success: boolean
  performance?: {
    totalScans: number
    uniqueScans: number
    leadsGenerated: number
    conversionRate: number
    recentScans: Array<{
      scannedAt: string
      isFirstScan: boolean
      contactId?: string
    }>
    /** Mobile vs desktop vs other, parsed from qr_scan_events.user_agent —
     *  never the raw string (device class only, nothing identifying). */
    deviceBreakdown: { mobile: number; desktop: number; other: number }
    /** Distinct visitors among the loaded window — a cross-check on isFirstScan-based uniqueScans. Since wave 152
     *  (152C) it counts the coarse per-code-per-day visitor key (qr_scan_events.visitor_key); only rows recorded before
     *  m946 fall back to their stored address. Never displayed as anything but a count; nothing identifying leaves. */
    uniqueIpCount: number
  }
  error?: string
}> {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  // Get QR code summary
  const { data: qrCode, error: qrError } = await supabase
    .from("qr_codes")
    .select("scan_count, lead_count")
    .eq("id", qrCodeId)
    .eq("brokerage_id", brokerageId)
    .single()

  if (qrError || !qrCode) {
    return { success: false, error: "QR code not found" }
  }

  // Get recent scan events. WAVE 152 (152C): new rows carry only the PERMITTED context — a coarse
  // device_class and a per-code-per-day visitor_key (m946); the raw ip_address / user_agent are no
  // longer written by the scan door. They are still READ here for rows recorded before m946 (and by
  // the lead-magnet tracker until its writer moves — see lane 152C notes), reduced to the same coarse
  // class on the way out and never returned.
  // m946 was applied live 2026-11-12 — one select; the pre-apply degrade (a shorter select on PGRST204) retired with it.
  const { data: scanEvents, error: scanError } = await supabase
    .from("qr_scan_events")
    .select("scanned_at, is_first_scan, contact_id, ip_address, user_agent, device_class, visitor_key")
    .eq("qr_code_id", qrCodeId)
    .eq("brokerage_id", brokerageId)
    .order("scanned_at", { ascending: false })
    .limit(50)

  if (scanError) {
    console.error("[v0] Error fetching scan events:", scanError)
  }

  const totalScans = qrCode.scan_count ?? 0
  const uniqueScans = (scanEvents ?? []).filter((e) => e.is_first_scan).length
  const leadsGenerated = qrCode.lead_count ?? 0
  const conversionRate = totalScans > 0 ? (leadsGenerated / totalScans) * 100 : 0

  const deviceBreakdown = { mobile: 0, desktop: 0, other: 0 }
  const visitorSet = new Set<string>()
  for (const e of (scanEvents ?? []) as Array<{ ip_address?: string | null; user_agent?: string | null; device_class?: string | null; visitor_key?: string | null }>) {
    // The visitor key (coarse, per code per day) when present; the legacy address only for older rows.
    const visitor = e.visitor_key ?? e.ip_address ?? null
    if (visitor) visitorSet.add(visitor)
    const device = e.device_class ?? qrDeviceClass(e.user_agent)
    if (device === "mobile" || device === "tablet") deviceBreakdown.mobile++
    else if (device === "desktop") deviceBreakdown.desktop++
    else deviceBreakdown.other++
  }
  const ipSet = visitorSet

  return {
    success: true,
    performance: {
      totalScans,
      uniqueScans,
      leadsGenerated,
      conversionRate: Math.round(conversionRate * 100) / 100,
      recentScans: (scanEvents ?? []).map((e) => ({
        scannedAt: e.scanned_at,
        isFirstScan: e.is_first_scan,
        contactId: e.contact_id ?? undefined,
      })),
      deviceBreakdown,
      uniqueIpCount: ipSet.size,
    },
  }
}

// ─── LIST AVAILABLE QR CODES ──────────────────────────────────────────────────

/**
 * listAvailableQrCodes
 *
 * Returns all active QR codes available for linking to marketing assets.
 */
export async function listAvailableQrCodes(filters?: {
  purpose?: string
  destinationType?: QrDestinationType
  listingId?: string
  search?: string
}): Promise<{
  success: boolean
  qrCodes: Array<{
    id: string
    label: string
    slug: string
    targetUrl: string
    purpose: string
    destinationType: QrDestinationType | null
    scanCount: number
    leadCount: number
    linkedAssetCount: number
  }>
  error?: string
}> {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  let query = supabase
    .from("qr_codes")
    .select(`
      id,
      label,
      slug,
      target_url,
      purpose,
      destination_type,
      scan_count,
      lead_count,
      asset_links:marketing_asset_qr_links(count)
    `)
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
    .order("created_at", { ascending: false })

  if (filters?.purpose) {
    query = query.eq("purpose", filters.purpose)
  }
  if (filters?.destinationType) {
    query = query.eq("destination_type", filters.destinationType)
  }
  if (filters?.listingId) {
    query = query.eq("listing_id", filters.listingId)
  }
  if (filters?.search) {
    query = query.ilike("label", `%${filters.search}%`)
  }

  const { data, error } = await query

  if (error) {
    console.error("[v0] Error listing QR codes:", error)
    return { success: false, qrCodes: [], error: error.message }
  }

  const qrCodes = (data ?? []).map((qr) => ({
    id: qr.id,
    label: qr.label ?? "Untitled QR",
    slug: qr.slug ?? "",
    targetUrl: qr.target_url ?? "",
    purpose: qr.purpose ?? "general",
    destinationType: (qr.destination_type ?? null) as QrDestinationType | null,
    scanCount: qr.scan_count ?? 0,
    leadCount: qr.lead_count ?? 0,
    linkedAssetCount: (qr.asset_links as any)?.[0]?.count ?? 0,
  }))

  return { success: true, qrCodes }
}
