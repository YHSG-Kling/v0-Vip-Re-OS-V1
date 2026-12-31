/**
 * lib/remotion/composition-geometry.ts
 *
 * THE GEOMETRY OF EVERY REGISTERED COMPOSITION, in one place, importable by
 * both the guards and the runtime.
 *
 * ── WHY THIS FILE EXISTS (§1 merge onto the survivor) ────────────────────────
 *
 * TOMBSTONE: the `REGISTRY` geometry snapshot was declared in
 * `scripts/remotion-setup-guard.ts` (line 147 before this move). It holds the
 * SAME facts the narration cap now needs — how many frames a composition runs
 * and at what fps — and `lib/**` cannot import from `scripts/**`:
 * remotion-setup-guard executes its whole check suite at module load, so
 * importing it from a producer would run the guard inside a render. Copying the
 * numbers into a second table would have been the §6 defect this repo keeps
 * paying for, so the TABLE moved here and the guard imports it back. The guard
 * is still the only thing that PROVES it — it compares every field against
 * remotion/Root.tsx (what actually renders).
 *
 * `parseRootCompositions` deliberately did NOT move: reading Root.tsx as text is
 * something only the guard ever needs, and an export in `lib/**` whose only
 * caller is a proof is an orphan (§1). It stays in the guard, beside the
 * comparison it feeds.
 *
 * ── WHY THE TABLE IS STATIC, AND WHY THAT IS NOT A LIE ──────────────────────
 *
 * Composition geometry is not tenant data. It is a literal in Root.tsx, mirrored
 * into `remotion_compositions` (m168) and proven equal by test:remotion-setup.
 *
 * READ THAT CLAIM PRECISELY, because it used to be half of one. test:remotion-setup
 * §2-3 prove ROOT.TSX == THIS FILE. They cannot, in CI, prove THIS FILE == the
 * LIVE `remotion_compositions` rows, which is the copy the render cache key, the
 * m313 narration pad and the still/moving fork read at runtime — so an edit made
 * directly to the table would drift from here with every assertion still green.
 * §3b now makes that comparison whenever SUPABASE_SERVICE_ROLE_KEY is present and
 * SAYS IT SKIPPED otherwise; it never reports a comparison it did not make.
 * Hand-verified against hrvaqgvukzxfskkcrwbt on 2026-08-28: 33 rows, four
 * geometry fields each, zero drift on all three copies.
 * A narration cap derived from it must be computable with NO I/O:
 *   · the deterministic section-narration fallback runs when the AI is down —
 *     a cap that needed a network hop would be unavailable exactly then, and a
 *     cap that "fails open" is the gate that reports "checked and fine" when
 *     nobody checked (§4);
 *   · the cap is exercised by pure unit proofs, which have no database.
 * Callers holding a LIVE `remotion_compositions` row should pass it to
 * `compositionSeconds` directly — the shape is the row's shape for exactly that
 * reason. `geometryFor` is the fallback for callers that have only an id.
 *
 * PURE. No I/O, no server-only, no Supabase.
 */

/**
 * Width, height, fps and frame count of one registered composition.
 *
 * SNAKE-CASED because it mirrors the `remotion_compositions` ROW, so a live row
 * from `lib/remotion/registry.ts` can be handed to `compositionSeconds`
 * unchanged. Deliberately NOT `CompositionGeometry` from
 * `lib/remotion/composition-cache.ts`: that one is the camelCase cache-key
 * shape (`durationFrames`), a different vocabulary for a different consumer.
 */
export interface RegisteredGeometry {
  width: number
  height: number
  fps: number
  duration_frames: number
}

/**
 * The live registry, snapshotted. Regenerate with:
 *   select json_object_agg(composition_id, json_build_object(
 *     'width',width,'height',height,'fps',fps,'duration_frames',duration_frames))
 *   from remotion_compositions;
 *
 * Proven field-for-field against remotion/Root.tsx by test:remotion-setup §3.
 */
export const COMPOSITION_GEOMETRY: Record<string, RegisteredGeometry> = {
  AffordabilitySnapshotReel: { width: 1080, height: 1080, fps: 30, duration_frames: 480 },
  AgentExplainerReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2880 },
  AgentTalkingHeadReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2820 },
  BuyerConsultationSlide: { width: 1920, height: 1080, fps: 30, duration_frames: 180 },
  CMAReel: { width: 1080, height: 1080, fps: 30, duration_frames: 810 },
  CarouselSlide: { width: 1080, height: 1350, fps: 30, duration_frames: 1 },
  ComingSoonReel: { width: 1080, height: 1080, fps: 30, duration_frames: 1560 },
  DoorHanger: { width: 1350, height: 3375, fps: 30, duration_frames: 1 },
  EquityReportReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2430 },
  ExplainerAnimReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2880 },
  // Wave 159 (159V) — the CAP (551 s: the listing_presentation_full body max of 540 s + 11 s of cards and call to action), not the length: calculateMetadata sets the real duration from the
  // planned timeline (lib/video/full-presentation-composition.ts). Row: m1355 (OWNER SQL PACKET, not applied).
  FullListingPresentation: { width: 1920, height: 1080, fps: 30, duration_frames: 16530 },
  JustListedReel: { width: 1080, height: 1920, fps: 30, duration_frames: 1530 },
  JustListedReelHorizontal: { width: 1920, height: 1080, fps: 30, duration_frames: 1560 },
  JustListedReelSquare: { width: 1080, height: 1080, fps: 30, duration_frames: 1530 },
  JustSoldReelSquare: { width: 1080, height: 1080, fps: 30, duration_frames: 1530 },
  LeadMagnetCard: { width: 1200, height: 630, fps: 30, duration_frames: 1 },
  ListingFlyer: { width: 2625, height: 3375, fps: 30, duration_frames: 1 },
  ListingPresentationSlide: { width: 1920, height: 1080, fps: 30, duration_frames: 180 },
  ListingSectionReel: { width: 1920, height: 1080, fps: 30, duration_frames: 1350 },
  MarketUpdateReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2430 },
  // Lane 78D — the CAP (20 min), not the length: Root.tsx's calculateMetadata
  // sets the real durationInFrames from the narration
  // (lib/video/memory-video-composition.ts memoryVideoDurationFrames). Row
  // lands with supabase/migrations/m659-memory-video-reel-composition.sql.
  MemoryVideoReel: { width: 1920, height: 1080, fps: 30, duration_frames: 36000 },
  NeighborhoodSpotlightReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2010 },
  NewsletterDigestThumb: { width: 1200, height: 630, fps: 30, duration_frames: 1 },
  NewsletterDigestVideo: { width: 1080, height: 1920, fps: 30, duration_frames: 1980 },
  OpenHouseAnnounceReel: { width: 1080, height: 1080, fps: 30, duration_frames: 1560 },
  PartnersMeetingReel: { width: 1920, height: 1080, fps: 30, duration_frames: 3795 },
  PhotoWalkthroughReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2880 },
  PostcardBack4x6: { width: 1275, height: 1875, fps: 30, duration_frames: 1 },
  PostcardBack6x9: { width: 1875, height: 2775, fps: 30, duration_frames: 1 },
  PostcardFront4x6: { width: 1275, height: 1875, fps: 30, duration_frames: 1 },
  PostcardFront6x9: { width: 1875, height: 2775, fps: 30, duration_frames: 1 },
  ProductPromoReel: { width: 1080, height: 1920, fps: 30, duration_frames: 3720 },
  TeammateExplainerReel: { width: 1080, height: 1080, fps: 30, duration_frames: 2880 },
  TestimonialReel: { width: 1080, height: 1080, fps: 30, duration_frames: 1980 },
  VideoCoverThumb: { width: 1200, height: 630, fps: 30, duration_frames: 1 },
}

/**
 * How many seconds of output a composition produces.
 *
 * THE ONE duration computation (§6). `lib/remotion/registry.ts`
 * (estimateCompositionCost), `lib/remotion/render-coordinator.ts` (the m313
 * narration pad) and `lib/remotion/render-cache.ts` (secondsAvoided) each had
 * their own copy of `duration_frames / fps`; they now all call this. The
 * `Math.max(1, fps)` floor comes from the coordinator's copy — a zero fps in a
 * drifted row must not produce Infinity seconds and a pad of `maxPadSeconds`.
 */
export function compositionSeconds(g: { duration_frames: number; fps: number }): number {
  const frames = Number(g?.duration_frames)
  const fps = Number(g?.fps)
  if (!Number.isFinite(frames) || frames <= 0) return 0
  return frames / Math.max(1, Number.isFinite(fps) ? fps : 0)
}

/** Geometry for a composition id, or null when the id is not registered. */
export function geometryFor(compositionId: string): RegisteredGeometry | null {
  return COMPOSITION_GEOMETRY[compositionId] ?? null
}

// ─────────────────────────────────────────────────────────────────────────────
// § THE AD PLACEMENT SET — one master, four frames (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The four frames one paid/organic video master is exported to. A registered
 * composition keeps its registered geometry (the table above, mirrored live);
 * a render that names a `placement` in its props is re-framed to that
 * placement's size by `durationMetadata` (lib/video/duration-model.ts) — the
 * Remotion `calculateMetadata` hook, so ONE composition renders every ratio
 * and no second composition (or second registry row) exists per ratio.
 *
 * The placement is a frame-relevant prop, so it is part of the render cache's
 * frame key (lib/remotion/composition-cache.ts framePropsOf) — a 9:16 render
 * can never be served from a 1:1 cache entry.
 *
 * Sizes are the platforms' published upload specs (1080-wide for the three
 * feed/story frames, 1920×1080 for in-stream). Where each placement shows is
 * the platforms' call, not ours; `surfaces` names the usual destination so a
 * person reading a package can tell them apart.
 */
export const AD_PLACEMENT_IDS = ["vertical_9x16", "portrait_4x5", "square_1x1", "landscape_16x9"] as const
export type AdPlacementId = (typeof AD_PLACEMENT_IDS)[number]

export interface AdPlacementGeometry {
  id: AdPlacementId
  /** What a person reads ("9:16") — never the id. */
  ratio: "9:16" | "4:5" | "1:1" | "16:9"
  width: number
  height: number
  /** The usual surfaces, in plain words. */
  surfaces: string
}

export const AD_PLACEMENTS: Record<AdPlacementId, AdPlacementGeometry> = {
  vertical_9x16:  { id: "vertical_9x16",  ratio: "9:16", width: 1080, height: 1920, surfaces: "Reels, Stories, Shorts and short-video feeds" },
  portrait_4x5:   { id: "portrait_4x5",   ratio: "4:5",  width: 1080, height: 1350, surfaces: "Facebook and Instagram feeds" },
  square_1x1:     { id: "square_1x1",     ratio: "1:1",  width: 1080, height: 1080, surfaces: "Feeds, LinkedIn and email" },
  landscape_16x9: { id: "landscape_16x9", ratio: "16:9", width: 1920, height: 1080, surfaces: "YouTube in-stream, connected TV and web pages" },
}

/** The placement a render's props name, or null (an unknown name is null — the registered geometry stands). */
export function adPlacementOf(props: Record<string, unknown> | null | undefined): AdPlacementGeometry | null {
  const raw = props?.placement
  return typeof raw === "string" && (AD_PLACEMENT_IDS as readonly string[]).includes(raw) ? AD_PLACEMENTS[raw as AdPlacementId] : null
}

// ─────────────────────────────────────────────────────────────────────────────
// § THE PRESENTER DISCLOSURE, BURNED INTO THE FRAME (wave 159 Dec 23, lane MD — Z17 / QZ26)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The line an AI stock presenter carries. MOVED HERE from lib/video/media-variant-contract.ts (which re-exports it, so every
 * caller keeps its import) because the FRAME must print it: remotion/** imports only relative, pure modules, and this file is
 * the one pure module the compositions and the studio contract both already import. One sentence, one copy (§6).
 */
export const STUDIO_AI_PRESENTER_DISCLOSURE = "AI presenter: a computer-generated face and voice, not a real person and not the agent."
/** The fail-closed line: an AI presenter (stock or twin) whose staged props carry no disclosure is still said to be AI. */
export const PRESENTER_DISCLOSURE_WHEN_UNSTATED = "AI presenter: a computer-generated face and voice."
const AI_PRESENTER_MODES: ReadonlySet<string> = new Set(["ai_stock", "twin"])

/**
 * The disclosure a render's frames must CARRY for its presenter — read from the staged props (`presenter`, written by
 * lib/video/video-staging.ts requestStudioFormatRenders) and drawn by remotion/components/AdPlacementChrome.tsx on every frame
 * before the end card, on every ratio, with or without an ad placement. Before this, the line rode the render props and no
 * pixel showed it. An AI presenter (stock face or the agent's twin) with no stated line gets the fail-closed one; a presenter
 * that is not AI (a street interview) carries its own line when it states one; no presenter → nothing is drawn. PURE.
 */
export function presenterDisclosureOf(props: Record<string, unknown> | null | undefined): string | null {
  const p = props?.presenter
  // PB r15: an avatar clip in the props IS a generated presenter (D-ID), whatever path staged it. With no `presenter`
  // stated it is still said to be AI; a stock face arrives with its mode and gets the Studio's sentence below.
  if (!p || typeof p !== "object") return typeof props?.avatarVideoUrl === "string" && props.avatarVideoUrl.trim() ? PRESENTER_DISCLOSURE_WHEN_UNSTATED : null
  const mode = typeof (p as { mode?: unknown }).mode === "string" ? String((p as { mode: string }).mode) : null
  const raw = (p as { disclosure?: unknown }).disclosure
  const said = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 160) : ""
  if (said) return said
  if (!mode || !AI_PRESENTER_MODES.has(mode)) return null
  return mode === "ai_stock" ? STUDIO_AI_PRESENTER_DISCLOSURE : PRESENTER_DISCLOSURE_WHEN_UNSTATED
}

// ─────────────────────────────────────────────────────────────────────────────
// § WHOSE FACE AND VOICE A STAGED RENDER CARRIES (wave 159 Dec 23 round B, lane MD2 — P0-1 / P2-1)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The reach a Video Studio presenter is judged under — what it is FOR (marketing reels), where (a social post), to whom (the
 * public), and what it says (a script a person reviewed). MOVED HERE from lib/video/video-staging.ts (STUDIO_GRANT_REACH,
 * which now imports it) so the render door asks the SAME question at render time that the studio asked when it queued the
 * frames (lib/video/reel-voiceover.ts stagedLikenessRefusal). One reach, one copy (§6). PURE.
 */
export const STUDIO_PRESENTER_GRANT_REACH = { use: "marketing_reels" as const, channel: "social_post" as const, recipientClass: "public" as const, scriptClass: "reviewed_by_person" as const }

interface StagedLikeness {
  /** The D-ID avatar track's face and voice — `likenessId` / `narrationVoiceId`, stamped by the avatar orchestrator
   *  (lib/video/avatar-render-orchestrator.ts) and, for the voice, the section narration write-back. */
  avatar: { faceId: string | null; voiceId: string | null; use: string | null }
  /** The Video Studio presenter — `presenter.faceId` / `presenter.voiceId` (lib/video/video-staging.ts) — and its `mode`, which
   *  the avatar orchestrator and the Partners' Meeting producer stage for a clip they did not name a face for (lane MD2b, P2-1):
   *  `ai_stock` is a presenter who is never the agent, so neither reader falls back to the agent's own face for it. */
  presenter: { faceId: string | null; voiceId: string | null; mode: string | null } | null
  /** Every face / voice the props name, whichever writer named it (the withdrawal's render cancel matches on these). */
  faceIds: string[]
  voiceIds: string[]
  /** An avatar clip is muxed into the frames (`avatarVideoUrl`). */
  avatarTrack: boolean
  /** The narration voice the render door's VOICE check already asks (a staged `voiceoverUrl` with its `narrationVoiceId`). */
  narratedVoiceId: string | null
  /** WHICH PHOTO (or video) a photo-sourced avatar clip was made from — `likenessSource`, the bare url (no signed query) the
   *  D-ID submit recorded and the avatar orchestrator stamps (wave 159 Dec 23, lane MD2c — P2-d). A photo clip has no D-ID face
   *  id, so without it the render door could only judge the agent's CURRENT photo. Not a face id (no grant row names it), so it
   *  is not in `faceIds`: the cancel's owner fallback still reaches the render. */
  photoSource: string | null
}

/**
 * PURE. The ONE reader of whose likeness a queued render's props carry, under the keys the producers actually write. The
 * withdrawal's render cancel (lib/remotion/registry.ts cancelQueuedRendersForLikeness) and the render door's face check
 * (lib/video/reel-voiceover.ts stagedLikenessRefusal) both read it, so the two can never disagree about what a render shows.
 * TOMBSTONE (lane MD2): the cancel read `avatarId` / `presenterId` / a top-level `voiceId`, keys no producer writes — so a
 * voice withdrawal matched nothing by name and fell back to cancelling every voiced render its owner had queued. Merged onto
 * the keys below; the three dead keys are not read anywhere.
 */
export function stagedLikenessOf(props: unknown): StagedLikeness {
  const p = (props && typeof props === "object" && !Array.isArray(props) ? props : {}) as Record<string, unknown>
  const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
  const pr = p.presenter && typeof p.presenter === "object" && !Array.isArray(p.presenter) ? (p.presenter as Record<string, unknown>) : null
  const avatar = { faceId: str(p.likenessId), voiceId: str(p.narrationVoiceId), use: str(p.likenessUse) }
  const presenter = pr ? { faceId: str(pr.faceId), voiceId: str(pr.voiceId), mode: str(pr.mode) } : null
  const uniq = (xs: Array<string | null>): string[] => [...new Set(xs.filter((x): x is string => !!x))]
  return {
    avatar, presenter,
    faceIds: uniq([avatar.faceId, presenter?.faceId ?? null]),
    voiceIds: uniq([avatar.voiceId, presenter?.voiceId ?? null]),
    avatarTrack: !!str(p.avatarVideoUrl),
    narratedVoiceId: str(p.voiceoverUrl) ? avatar.voiceId : null,
    photoSource: str(p.likenessSource),
  }
}

/** The query parameters that SIGN or EXPIRE a media link rather than name the media (lane MD2d, P2-2): Supabase storage's
 *  `token`, AWS SigV4 `X-Amz-*`, Google `X-Goog-*`, CloudFront `Expires` / `Signature` / `Key-Pair-Id` / `Policy`, and an Azure
 *  SAS (`sv`, `se`, `sp`, `sr`, `st`, `spr`, `sig`, `sk*`). Compared case-insensitively. */
const SIGNING_QUERY_PARAM = /^(token|x-amz-.+|x-goog-.+|expires|signature|key-pair-id|policy|sig|sv|se|sp|sr|st|spr|sk[a-z]*)$/i
/** The query parameters that only TRANSFORM the same media (lane MD2f): an image CDN's or Supabase storage render's size, quality,
 *  fit, format, crop and pixel-ratio knobs (`width` / `height` / `w` / `h`, `quality` / `q`, `fit`, `format` / `fm`, `auto`, `dpr`,
 *  `crop`, `resize`) and the storage render `transform` family (`transform`, `transform[…]`, `transform.…`). `?width=400` of a
 *  headshot is that headshot — before, it read as another photo and a withdrawn face animated through a resize. The NAMING
 *  parameters (`id` and the like) are kept, as MD2d did. Compared case-insensitively. */
const TRANSFORM_QUERY_PARAM = /^(width|height|w|h|quality|q|fit|format|fm|auto|dpr|crop|resize|transform(?:\[.*\]|\..*)?)$/i
/** Supabase storage serves the SAME object transformed under `/storage/v1/render/image/…` and as stored under `/storage/v1/object/…`. */
const STORAGE_RENDER_PATH = /\/storage\/v1\/render\/image\//

/** PURE. A photo / video url without its SIGNING query parameters or fragment — how a clip's recorded source is written and
 *  compared against the agent's avatar records (lane MD2c, P2-d). A parameter that NAMES the media (`…/photo?id=A`) is kept,
 *  sorted, so `?id=A` and `?id=B` stay two photos (lane MD2d, P2-2: the whole query used to be dropped, so they collided and a
 *  withdrawal of one cancelled renders of the other). A hosted bucket path has no naming query and reads as before. A TRANSFORM
 *  parameter is dropped too, and a Supabase render path reads as its stored object path (lane MD2f): a resized copy of a face is
 *  the same face. */
export function bareMediaUrl(u: string | null | undefined): string | null {
  const raw = (u ?? "").trim().split("#")[0]
  const q = raw.indexOf("?")
  const base = (q < 0 ? raw : raw.slice(0, q)).replace(STORAGE_RENDER_PATH, "/storage/v1/object/")
  if (!base) return null
  if (q < 0) return base
  const kept = raw.slice(q + 1).split("&").filter((kv) => kv.length > 0)
    .filter((kv) => { let k = kv.split("=")[0]; try { k = decodeURIComponent(k) } catch { /* the raw name is compared */ } return !SIGNING_QUERY_PARAM.test(k) && !TRANSFORM_QUERY_PARAM.test(k) })
    .sort()
  return kept.length ? `${base}?${kept.join("&")}` : base
}
