/**
 * lib/video/video-qr.ts
 *
 * Scannable, TRACKED QR for the OUTRO of AI-made videos.
 *
 * This REUSES the existing QR backend — the same `qr_codes` + `qr_scan_events`
 * tables, the same dynamic indirection resolver at /api/qr/scan?slug= (the slug
 * never goes stale; target_url is editable), and the same m148 destination_type
 * enum that postcards already use. NOTHING new is added to the schema.
 *
 * Two pieces:
 *
 *   qrDestinationForKind(kind)
 *     PURE map from a video KIND to a { destinationType, buildTargetUrl } pair.
 *     just_listed/just_sold → listing_detail (the public listing page)
 *     open_house            → book_meeting   (the RSVP/booking link)
 *     presentation_chapter  → video_avatar_tour
 *     anniversary           → anniversary_video (the portal equity card)
 *     newsletter            → landing_page
 *
 *   mintVideoQr({ ... }, client?)
 *     Records (or REUSES) a qr_codes row for (entity, kind) and returns the
 *     slug + scan URL + a PNG data URL (QRCode.toDataURL) the Remotion outro
 *     overlay drops into an <Img>. IDEMPOTENT per (entity, kind): a re-render
 *     looks up the existing row by its deterministic label first so the SAME
 *     tracked code rides every render of the same video. NEVER throws — a video
 *     must still render even when minting fails (returns null → outro skips QR).
 *
 * The mint writes via the SERVICE client (the producers run in cron/server
 * context). It mirrors createQrCodeAction's insert shape (app/actions/
 * marketing-studio.ts ~L1002) but additionally stamps destination_type +
 * listing_id/contact_id so analytics can bucket video-tour scans by destination
 * — exactly like the direct-mail path stamps destination_type post-insert
 * (app/actions/ai-direct-mail.ts).
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { mintTrackedQr, normalizeOrigin } from "@/lib/marketing/tracked-qr"

/** Canonical video kinds that carry a tracked outro QR. */
export type VideoQrKind =
  | "just_listed"
  | "just_sold"
  | "open_house"
  | "presentation_chapter"
  | "anniversary"
  | "newsletter"
  | "lead_intro"
  | "coming_soon"
  | "market_update"
  | "cma"
  | "explainer"
  | "testimonial"
  | "neighborhood"

/** m148 destination_type values this module emits (subset of the enum). */
export type VideoQrDestinationType =
  | "listing_detail"
  | "book_meeting"
  | "video_avatar_tour"
  | "anniversary_video"
  | "landing_page"

export interface VideoQrEntityRefs {
  /** Listing the video promotes — drives listing_detail / book_meeting URLs. */
  listingId?: string | null
  /** Contact the video is addressed to — drives anniversary portal URL. */
  contactId?: string | null
  /** Marketing/newsletter campaign id — drives the newsletter landing URL. */
  campaignId?: string | null
  /** Pre-conversion LEAD the intro reel is addressed to — drives the lead_intro
   *  idempotency entity (a lead has no listing/contact yet). The QR itself lands on
   *  the brokerage's general book-a-consult page (no per-lead PII in the URL). */
  leadId?: string | null
  /** The open house the video invites to — drives its RSVP page. */
  eventId?: string | null
}

export interface VideoQrDestination {
  destinationType: VideoQrDestinationType
  /** Builds the SEMANTIC target the scan ultimately lands on. The QR itself
   *  always encodes the /api/qr/scan?slug= redirector — this URL is stored as
   *  qr_codes.target_url so the resolver can edit it without reprinting. */
  buildTargetUrl: (origin: string, refs: VideoQrEntityRefs) => string
}

/**
 * qrDestinationForKind — PURE. Maps a video kind to its destination_type + a
 * target-URL builder. No I/O, no DB, no env reads beyond the passed origin.
 */
export function qrDestinationForKind(kind: VideoQrKind): VideoQrDestination {
  switch (kind) {
    case "just_listed":
    case "just_sold":
      return {
        destinationType: "listing_detail",
        buildTargetUrl: (origin, refs) =>
          refs.listingId
            ? `${normalizeOrigin(origin)}/listings/${refs.listingId}`
            : `${normalizeOrigin(origin)}/listings`,
      }
    case "open_house":
      // The public RSVP is the event registration page (app/open-house/[eventId]/register; /rsvp/[invitationId] is per
      // invitee and no public video can carry one). Without an event, the listing page carries the showing form.
      return {
        destinationType: "book_meeting",
        buildTargetUrl: (origin, refs) =>
          refs.eventId
            ? `${normalizeOrigin(origin)}/open-house/${refs.eventId}/register`
            : refs.listingId
              ? `${normalizeOrigin(origin)}/listings/${refs.listingId}`
              : `${normalizeOrigin(origin)}/home-value`,
      }
    case "presentation_chapter":
      return {
        destinationType: "video_avatar_tour",
        buildTargetUrl: (origin, refs) =>
          refs.listingId
            ? `${normalizeOrigin(origin)}/listings/${refs.listingId}`
            : `${normalizeOrigin(origin)}/listings`,
      }
    case "anniversary":
      return {
        destinationType: "anniversary_video",
        buildTargetUrl: (origin) => `${normalizeOrigin(origin)}/portal`,
      }
    case "newsletter":
      return {
        destinationType: "landing_page",
        buildTargetUrl: (origin, refs) =>
          `${normalizeOrigin(origin)}`,
      }
    case "lead_intro":
    case "explainer":
    case "testimonial":
      // A consult-CTA reel (lead intro / explainer / testimonial): the general booking page (no
      // per-recipient PII in the scannable URL). The /api/qr/scan resolver tracks the scan and lets
      // the target be re-pointed in the UI without reprinting.
      return {
        destinationType: "book_meeting",
        buildTargetUrl: (origin) => `${normalizeOrigin(origin)}/home-value`,
      }
    case "coming_soon":
      // A pre-MLS teaser drives to the listing page once it goes live (or the listings index).
      return {
        destinationType: "listing_detail",
        buildTargetUrl: (origin, refs) =>
          refs.listingId
            ? `${normalizeOrigin(origin)}/listings/${refs.listingId}`
            : `${normalizeOrigin(origin)}/listings`,
      }
    case "cma":
      // A CMA / market-analysis reel invites "what's your home worth" → the home-value capture page.
      return {
        destinationType: "book_meeting",
        buildTargetUrl: (origin) => `${normalizeOrigin(origin)}/home-value`,
      }
    case "market_update":
    case "neighborhood":
      // Market / neighborhood content lands on a value landing page the agent points wherever they
      // like (a market report, a neighborhood guide) — editable target_url, tracked scan.
      return {
        destinationType: "landing_page",
        buildTargetUrl: (origin) => `${normalizeOrigin(origin)}`,
      }
  }
}

export interface MintVideoQrArgs extends VideoQrEntityRefs {
  brokerageId: string
  agentUserId: string
  kind: VideoQrKind
  /** Origin for the scan + target URLs. Defaults to NEXT_PUBLIC_APP_URL. */
  origin?: string
}

export interface MintedVideoQr {
  qrCodeId: string
  slug: string
  /** The /api/qr/scan?slug= URL the QR PNG actually encodes. */
  scanUrl: string
  /** data:image/png;base64,... ready for a Remotion <Img>. */
  qrCodeDataUrl: string
  destinationType: VideoQrDestinationType
}

type AnyClient = ReturnType<typeof createServiceClient>

/**
 * Deterministic idempotency key for (entity, kind). A re-render of the same
 * video resolves to the SAME qr_codes row via this label, so scans accrue to
 * one tracked code across re-renders. The chosen entity is the listing (most
 * video kinds), then the contact (anniversary), then the campaign (newsletter),
 * then the brokerage as a last resort.
 */
function videoQrEntity(args: MintVideoQrArgs): string {
  return args.listingId ?? args.contactId ?? args.leadId ?? args.campaignId ?? args.brokerageId
}

/** WAVE 155 (155E) — the label names the CREATOR too: two agents' videos of one listing are two logical codes (their
 *  scans must not pool). A re-render by the same creator still resolves to the same label. */
function videoQrLabel(args: MintVideoQrArgs): string {
  return `video:${args.kind}:${videoQrEntity(args)}:u:${args.agentUserId}`
}

/** TOMBSTONE (155E): the pre-wave-155 key `video:<kind>:<entity>` — no creator. SURVIVOR: videoQrLabel above. Read only
 *  to keep a code that already exists under it when it belongs to THIS creator (stable reporting on re-render). */
function legacyVideoQrLabel(args: MintVideoQrArgs): string {
  return `video:${args.kind}:${videoQrEntity(args)}`
}

/**
 * mintVideoQr — IDEMPOTENT per (entity, kind), NEVER throws.
 *
 * 1. Look up an existing qr_codes row by the deterministic label. If found,
 *    re-encode its slug and return (re-render reuses the tracked code).
 * 2. Otherwise insert a new active row with the right destination_type +
 *    listing_id/contact_id, then patch target_url to the canonical scan URL
 *    (the slug is only known after insert).
 * 3. Encode /api/qr/scan?slug= to a PNG data URL with QRCode.toDataURL
 *    (errorCorrectionLevel "M" — the same settings the postcard path uses).
 *
 * Returns null on ANY failure so the caller renders the video without a QR.
 */
export async function mintVideoQr(
  args: MintVideoQrArgs,
  client?: AnyClient,
): Promise<MintedVideoQr | null> {
  if (!args.brokerageId || !args.agentUserId) return null
  const dest = qrDestinationForKind(args.kind)
  const svc: AnyClient = client ?? createServiceClient()
  // WAVE 155 (155E) — FIXED: qr_codes.agent_id is an FK to agents.id, and this used to write `agentUserId` (a users.id)
  // into it. agents.id and users.id are DISJOINT (CLAUDE.md §3, 23503), so every FIRST mint of a video code was refused
  // and mintTrackedQr returned null — the outro rendered with no QR ("qr code is missing from remotion"). The creator's
  // agents row is resolved here under the same tenant; the users.id is stamped as created_by_user_id.
  const { data: agentRow, error: agentErr } = await svc.from("agents").select("id").eq("user_id", args.agentUserId).eq("brokerage_id", args.brokerageId).maybeSingle()
  if (agentErr) console.error("[mintVideoQr] creator's agents row not read — minting without agent_id:", agentErr.message)
  const agentId = (agentRow as { id?: string } | null)?.id ?? null

  let label = videoQrLabel(args)
  const { data: legacy } = await svc.from("qr_codes").select("id, agent_id, created_by_user_id").eq("brokerage_id", args.brokerageId).eq("label", legacyVideoQrLabel(args)).eq("is_active", true).maybeSingle()
  const legacyRow = legacy as { agent_id?: string | null; created_by_user_id?: string | null } | null
  if (legacyRow && ((agentId && legacyRow.agent_id === agentId) || legacyRow.created_by_user_id === args.agentUserId)) label = legacyVideoQrLabel(args)

  // Delegate the DB write + PNG encode to the shared tracked-QR core; this module only owns the
  // video KIND→destination mapping + the idempotency label.
  const minted = await mintTrackedQr(
    {
      brokerageId: args.brokerageId,
      agentId,
      createdByUserId: args.agentUserId,
      label,
      destinationType: dest.destinationType,
      targetUrl: dest.buildTargetUrl(normalizeOrigin(args.origin), args),
      listingId: args.listingId ?? null,
      // ★ TRACKING LINKED TO CAMPAIGN ★ every video minted under a marketing campaign stamps
      // qr_codes.marketing_campaign_id, so outro-QR scans roll up to that campaign in
      // lib/marketing/campaign-measurer.ts instead of vanishing.
      marketingCampaignId: args.campaignId ?? null,
      purpose: "campaign",
      origin: args.origin,
      // The slot this code fills (qr-contract.ts QR_ARTIFACT_SLOTS). A Lead id is stored server-side only — the board
      // projects it to lead-desk viewers only.
      mintContext: { artifact_slot: "video_end_card", placement: "video_endcard", channel: "video", contact_id: args.contactId ?? null, lead_id: args.leadId ?? null },
    },
    svc,
  )
  if (!minted) return null
  return {
    qrCodeId: minted.qrCodeId,
    slug: minted.slug,
    scanUrl: minted.scanUrl,
    qrCodeDataUrl: minted.qrCodeDataUrl,
    destinationType: dest.destinationType,
  }
}
