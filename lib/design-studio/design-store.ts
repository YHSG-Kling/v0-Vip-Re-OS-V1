/**
 * lib/design-studio/design-store.ts — THE DESIGN STUDIO'S SERVER SIDE (wave 159, lane 159S; OC-29, G159-11; accountable manager
 * asset_manager, approval and delivery by campaign_orchestrator through the existing marketing approval rule).
 *
 * WHERE A DESIGN LIVES — THE EXISTING RECORD, NOT A NEW TABLE. A design is a `marketing_assets` row (LIVE READ 2026-12-07: the
 * table carries metadata / variants / rights / brand jsonb, approval_status pending|approved|rejected, visibility_scope, and is
 * what the ONE Content & Channel Command Center already indexes — lib/marketing/content-catalog.ts — with the ONE rights judge
 * (lib/kernel/media-intelligence.ts rightsVerdict) and the ONE approval rule (lib/kernel/approval-authority.ts
 * decideMarketingApproval, approveAsset's version stamp, marketingApprovalReopened). The document, its revision, its named
 * versions, its approval request and its export receipts sit in `metadata.design`; `variants.design` carries the revision and
 * digest so every saved edit changes the row's approval fingerprint (MARKETING_ASSET_SUBSTANTIVE_FIELDS) and RE-OPENS an approval
 * given to an earlier version; `preview_text` carries the words so approveAsset's fair-housing content gate reads them.
 * A tenant's own templates are `marketing_assets` rows of asset_type `template` with `metadata.design_template`.
 *
 * WHO. The tenant, the person and their seat come from the SESSION (the doors in app/actions/marketing-studio.ts pass them in).
 * Every read and write is pinned to that tenant. A design is opened by its owner (`agent_user_id`) or a seat that oversees the
 * owner's work (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — team lead, office/tenant admin roster). Fail closed:
 * an unreadable fact refuses.
 *
 * WHAT A SAVE PROVES. The structure (design-document.ts validateDesignStructure: one locked, visible, uncovered imprint per page
 * with exactly the disclaimers the type needs; a logo is only the brand kit's) AND the facts only the server can read: every
 * photo is one of THIS tenant's media records with a recorded right (its rights and URL are stamped here from the record — the
 * client's are ignored), every QR code is this tenant's, the bound listing is inside the seat's listing scope. A save that fails
 * any of it writes NOTHING. A save that loses a race (the stored revision moved) writes nothing and says so.
 *
 * WHAT AN EXPORT PROVES. It renders the SAVED document (never the client's copy) after the save-time rules plus: every bound
 * field has a value, no fair-housing hard flag, a License # on file for a print piece, every photo re-fetched from the platform's
 * own storage and printed at ≥ 150 ppi, every QR code still active in this tenant. The PDF is drawn on the artifact-pdf kit
 * (lib/documents/artifact-pdf.ts — the same embedded Inter, the same vector QR, the same producer stamp) with the print bleed and
 * trim box; the PNG is the same page SVG the editor draws, rasterised by sharp. Bytes are verified, stored in the document-class
 * bucket and recorded on the row, and the export runs under the action ledger (law 5).
 *
 * VENDOR EDITORS (Xara, Canva) are NOT integrated (docs/operations/WAVE159-DESIGN-STUDIO-SCORECARD.md): `vendorEditorGate`
 * refuses every call while the flag is off, and with the flag on it still refuses (no contract, no credential). No vendor key
 * exists in code, and nothing here can reach a vendor host.
 *
 * Not "server-only": every collaborator is a seam (client, brand, fetchImage, host, mintQr, font, now) so
 * scripts/wave159-s-guard.ts drives it in memory with real PDF and PNG bytes.
 */
import {
  DESIGN_SCHEMA, DESIGN_SIZES, DESIGN_ARTIFACT_TYPES, DESIGN_TEMPLATES, ICON_PATHS, PRINT_PPI_REFUSE, PRINT_PPI_WARN, designTemplateById, validateDesignStructure,
  designWords, designDigest, resolveField, imageRect, effectivePpi, shapePath, imprintLines, ehoMarkPath, placeLines, layoutText, resolveColor, pageSvg, bleedExtend,
  DESIGN_SOURCED_FIELDS, sellerQrProblems, fieldShown, DESIGN_HELD_FIELDS, expandDesignLayers, withCurrentArtifactType, designWithoutMissingLogo, marketSeriesVerdict,
  // round Z (lane ZS): the professional editor's model, drawn in the PDF exactly as pageSvg draws it
  isRichText, layoutRichText, layerAlpha, maskOutline, gradientGeometry, dashPattern, normAngle, ITALIC_SLANT_DEG, IMAGE_MASKS, DESIGN_BLEND_MODES,
  type DesignDocument, type DesignBrand, type DesignListingFacts, type DesignImageRights, type ImageLayer, type DesignLayer, type DesignArtifactType,
  type DesignBoundFacts, type DesignMarketFacts, type DesignCmaFacts, type DesignFieldKey, type DesignMarketSeries,
} from "./design-document"

type Db = { from: (t: string) => any; storage?: any }
export interface DesignActor { userId: string; brokerageId: string; userType: string | null; agentId: string | null }
export interface DesignDeps {
  client: Db
  now?: Date
  /** The tenant's brand kit for the design's owner (default: resolveBrandContext, mapped). */
  brand?: (actor: DesignActor, ownerUserId: string) => Promise<DesignBrand>
  /** Image bytes for a URL (default: only https on the platform's own storage host — a tenant-typed URL is never fetched). */
  fetchImage?: (url: string) => Promise<Uint8Array | null>
  /** Store export bytes (default: hostRenderedMedia into the document-class bucket). Returns the stored reference. */
  host?: (svc: Db, path: string, bytes: Uint8Array, contentType: string) => Promise<string>
  /** The ONE QR minter (default: lib/marketing/tracked-qr.ts resolveArtifactQrSlot). */
  mintQr?: (args: Record<string, unknown>, svc: Db) => Promise<{ status: string; qrCodeId?: string; slug?: string; scanUrl?: string; reason?: string }>
  /** The print font bytes (default: loadPrintFont — the repository's Inter). */
  font?: Uint8Array | null
  /** The DISPLAY font bytes (ZT2; default: loadDisplayFont — the repository's Newsreader). null = treated as missing. */
  displayFont?: Uint8Array | null
  /** The seat's listing scope (default: resolveAgentWorkListScope). */
  listingScope?: (svc: Db, actor: DesignActor) => Promise<{ ok: true; apply: <Q>(q: Q) => Q } | { ok: false; error: string }>
  /** Oversight of another agent's work (default: assertOverseesAgentWork). */
  oversees?: (svc: Db, actor: DesignActor, ownerUserId: string) => Promise<{ ok: boolean; error?: string }>
  /** THE market reading for one ZIP (default: lib/market-reports/market-twin.ts loadMarketTwin with NO provider read — the export
   *  reads what the tenant already holds and never spends a metered call). */
  marketTwin?: (svc: Db, a: { brokerageId: string; zip: string }) => Promise<{ zips: Array<Record<string, any>> } | null>
  /** Z03 (wave 159, lane MD) — the DATED SERIES the market chart draws (default: lib/market-reports/market-twin.ts loadMarketSeries —
   *  this tenant's stored readings for the ZIP, never a provider read). The chart's contract decides whether it is drawn. */
  marketSeries?: (svc: Db, a: { brokerageId: string; zip: string }) => Promise<{ ok: true; series: DesignMarketSeries } | { ok: false; error: string }>
}
/** What the server holds when a save is refused as a conflict (round Z, lane ZS): the saved document and its revision, so the editor
 *  can MERGE the two edits or let the person choose — instead of throwing the refused edit away. `savedByYou` says whether the other
 *  save was this same seat (another tab); a person's id is never shown. */
export interface DesignConflictCurrent { revision: number; doc: DesignDocument; savedAt: string | null; savedByYou: boolean }
type Fail = { ok: false; error: string; errors?: string[]; conflict?: boolean; current?: DesignConflictCurrent }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ASSET_COLUMNS = "id, brokerage_id, agent_user_id, created_by, team_id, visibility_scope, asset_type, asset_name, asset_url, thumbnail_url, preview_text, approval_status, metadata, variants, rights, brand, listing_id, created_at, updated_at"
const DESIGN_EXPORT_BUCKET = "documents" as const
const MAX_VERSIONS = 30
const MAX_EXPORTS = 20
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

/** marketing_assets.asset_type for a design (live CHECK: video, snippet, script, graphic, template, social_post, newsletter,
 *  blog, podcast, mailer, ad_creative, qr, image) — the catalog's artifact vocabulary follows from it. */
function designAssetType(t: DesignArtifactType): "graphic" | "social_post" | "newsletter" | "mailer" | "image" {
  if (t === "social_post" || t === "story_cover" || t === "infographic") return "social_post"
  if (t === "newsletter") return "newsletter"
  if (t === "postcard" || t === "just_listed_postcard") return "mailer"
  if (t === "thumbnail" || t === "email_header") return "image"
  return "graphic"
}
/** marketing_assets.purpose (live CHECK) — a goal, which the catalog maps to its delivery path. */
function designPurpose(t: DesignArtifactType): "listing_promo" | "social" | "email_thumbnail" | "brand" | "buyer_education" | "seller_equity" {
  if (t === "social_post" || t === "story_cover" || t === "infographic" || t === "thumbnail") return "social"
  if (t === "email_header") return "email_thumbnail"
  if (t === "buyer_presentation") return "buyer_education"
  if (DESIGN_ARTIFACT_TYPES[t].audience === "seller") return "seller_equity"
  if (DESIGN_ARTIFACT_TYPES[t].listing) return "listing_promo"
  return "brand"
}

// ─── defaults (lazy: the doors' graph stays light) ──────────────────────────────────────────────────────────────────────────

async function defaultBrand(actor: DesignActor, ownerUserId: string): Promise<DesignBrand> {
  const { resolveBrandContext } = await import("@/lib/branding/resolve-brand-context")
  const b = await resolveBrandContext({ brokerageId: actor.brokerageId, agentUserId: ownerUserId })
  return {
    brokerageName: b.brokerageName, displayName: b.displayName, agentName: b.agentName ?? null, phone: b.display.phone, website: b.display.websiteWordmark,
    tagline: b.display.tagline, licenseLine: b.display.licenseLine, brokerageLicenseLine: b.display.brokerageLicenseLine ?? null,
    primary: b.visual.primaryColor, secondary: b.visual.secondaryColor, accent: b.visual.accentColor, logoUrl: b.visual.logoUrl, fairHousing: b.fairHousing.shortDisclosure, fontFamily: b.visual.fontFamily,
  }
}
/** PURE — an image is fetched server-side only from the platform's OWN storage host over https (the rule
 *  lib/lead-magnets/book-publishing-produce.ts logoFetchAllowed holds for brand logos). */
function designImageFetchAllowed(url: string, storageOrigin: string | null | undefined): boolean {
  try { const u = new URL(url), s = storageOrigin ? new URL(storageOrigin) : null; return u.protocol === "https:" && !!s && u.host === s.host } catch { return false }
}
async function defaultFetchImage(url: string): Promise<Uint8Array | null> {
  if (!designImageFetchAllowed(url, process.env.NEXT_PUBLIC_SUPABASE_URL)) return null
  const res = await fetch(url)
  if (!res.ok) return null
  const buf = new Uint8Array(await res.arrayBuffer())
  return buf.length > 0 && buf.length <= MAX_IMAGE_BYTES ? buf : null
}
async function defaultHost(svc: Db, path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
  // The bucket is NAMED at the call (document-class: signed on read through the session door) — never a pass-through.
  return hostRenderedMedia(svc, path, Buffer.from(bytes), contentType, "documents")
}
async function defaultMintQr(args: Record<string, unknown>, svc: Db) {
  const { resolveArtifactQrSlot } = await import("@/lib/marketing/tracked-qr")
  return resolveArtifactQrSlot(args as never, svc as never) as never
}
async function defaultListingScope(svc: Db, actor: DesignActor) {
  const { resolveAgentWorkListScope, applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const r = await resolveAgentWorkListScope(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType })
  if (!r.ok) return { ok: false as const, error: r.error }
  return { ok: true as const, apply: <Q,>(q: Q) => applyAgentWorkListScope(q, r.scope, { agent: "agent_id", record: "listing" }) }
}
async function defaultMarketTwin(svc: Db, a: { brokerageId: string; zip: string }) {
  const { loadMarketTwin } = await import("@/lib/market-reports/market-twin")
  return loadMarketTwin(svc, { brokerageId: a.brokerageId, zips: [a.zip], allowProviderRead: false }) as unknown as { zips: Array<Record<string, any>> }
}
async function defaultMarketSeries(svc: Db, a: { brokerageId: string; zip: string }) {
  const { loadMarketSeries } = await import("@/lib/market-reports/market-twin")
  return loadMarketSeries(svc, { brokerageId: a.brokerageId, zip: a.zip })
}
/** The market chart's series for one ZIP, read through the seam; a refused or thrown read is a reason, never a chart. */
async function marketSeriesFor(deps: DesignDeps, brokerageId: string, zip: string | null): Promise<{ series: DesignMarketSeries | null; error: string | null }> {
  if (!zip) return { series: null, error: "the bound listing has no ZIP" }
  const r = await (deps.marketSeries ?? defaultMarketSeries)(deps.client, { brokerageId, zip }).catch((e: unknown) => ({ ok: false as const, error: String((e as Error)?.message ?? e) }))
  return r.ok ? { series: r.series, error: null } : { series: null, error: r.error }
}
async function defaultOversees(svc: Db, actor: DesignActor, ownerUserId: string) {
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType }, ownerUserId, "design")
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

// ─── reads ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, any>
// A stored doc is read under its CURRENT artifact type (design-document withCurrentArtifactType — a retired key reads as its survivor).
const designOf = (row: Row | null | undefined) => {
  const d = (row?.metadata && typeof row.metadata === "object" ? (row.metadata as Row).design : null) as Row | null
  return d && d.doc && typeof d.doc === "object" ? ({ ...d, doc: withCurrentArtifactType(d.doc) } as Row) : d
}

/** THE ONE WRITE LOCK ON A DESIGN ROW (integrator, 2026-12-08 — the PR review's third finding, on c446f4ca9). A design lives
 *  inside marketing_assets.metadata, and every writer of that row rewrites the whole jsonb from what it READ. The save already
 *  wrote only on the revision it read, but nothing else did: an export receipt, a named version or an approval request that
 *  READ revision N and wrote after an autosave reached N+1 put revision N's document back and rolled the revision back with it,
 *  and the Command Center's approve and reject did the same from their own read. A save that landed after one of those
 *  read the row equally dropped what it had recorded (the receipt, the version, the approval stamp). `metadata.design.seq`
 *  now advances on EVERY write to a design row — save, QR placement, named version, approval request, export receipt, approve,
 *  reject — and each write matches only while the stored seq is still the one it read (`is null` for a row written before the
 *  lock existed, and for a row that carries no design, whose metadata this leaves byte-identical). A write that matches nothing
 *  wrote nothing: a patch re-reads and re-applies itself to the fresh row, and a save whose revision moved refuses as a conflict.
 *  `metadata` is not one of MARKETING_ASSET_SUBSTANTIVE_FIELDS, so the seq never re-opens an approval. */
export const DESIGN_WRITE_LOCK = "metadata->design->>seq" as const
export function designWriteLock(readMetadata: unknown, nextMetadata: Row): { metadata: Row; op: "is" | "eq"; value: string | null } {
  const read = readMetadata && typeof readMetadata === "object" && !Array.isArray(readMetadata) ? (readMetadata as Row) : {}
  const d = read.design && typeof read.design === "object" ? (read.design as Row) : null
  const seq = d && d.seq !== undefined && d.seq !== null && Number.isFinite(Number(d.seq)) ? Number(d.seq) : null
  const next = nextMetadata.design && typeof nextMetadata.design === "object" ? { ...nextMetadata, design: { ...(nextMetadata.design as Row), seq: (seq ?? 0) + 1 } } : nextMetadata
  return { metadata: next, op: seq === null ? "is" : "eq", value: seq === null ? null : String(seq) }
}
/** How many times a design write re-reads and re-applies itself after another write took the row first. */
const DESIGN_WRITE_ATTEMPTS = 3

/** One design row the actor may open — tenant-pinned, owner or overseer. */
async function openDesignRow(actor: DesignActor, id: string, deps: DesignDeps, purpose: "read" | "write"): Promise<{ ok: true; row: Row } | Fail> {
  if (!actor.userId || !actor.brokerageId) return { ok: false, error: "Sign in to use the Design Studio." }
  if (!UUID.test(String(id ?? ""))) return { ok: false, error: "Choose a design first." }
  const { data, error } = await deps.client.from("marketing_assets").select(ASSET_COLUMNS).eq("id", id).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The design could not be read (${error.message}).` }
  if (!data || !designOf(data)) return { ok: false, error: "That design is not in your workspace." }
  const owner = String((data as Row).agent_user_id ?? "")
  if (owner !== actor.userId) {
    if (!owner) return { ok: false, error: "This design has no owner on record — nobody can edit it until one is set." }
    const o = await (deps.oversees ?? defaultOversees)(deps.client, actor, owner)
    if (!o.ok) return { ok: false, error: o.error ?? `You can't ${purpose === "write" ? "edit" : "open"} another agent's design.` }
  }
  return { ok: true, row: data as Row }
}

interface DesignMediaItem { table: "marketing_assets" | "listing_media"; id: string; label: string; url: string; thumbUrl: string | null; rights: DesignImageRights; listingId: string | null }

/** PURE — the right to print, from a media record's own rights (marketing_assets.rights via the ONE judge, or listing_media's
 *  attested source). null = no recorded right (the photo cannot be used). */
function mediaRights(table: "marketing_assets" | "listing_media", r: Row, brokerageName: string, verdict: (rights: unknown, model: unknown) => { ok: boolean }): DesignImageRights | null {
  if (table === "marketing_assets") {
    const rt = (r.rights ?? {}) as Row
    if (!verdict(rt, r.generation_model).ok) return null
    switch (rt.source) {
      case "tenant_upload": return { basis: "owned", holder: brokerageName, credit: rt.attribution ?? null, source: "marketing_assets" }
      case "render": case "generated": return { basis: "brokerage_owned", holder: brokerageName, credit: rt.source === "generated" ? `generated (${String(r.generation_model ?? "model")})` : rt.attribution ?? null, source: "marketing_assets" }
      case "stock": return { basis: "licensed", holder: String(rt.attribution ?? "stock library"), licenseRef: String(rt.licence ?? ""), credit: rt.attribution ?? null, source: "marketing_assets" }
      case "external": return { basis: "licensed", holder: String(rt.attribution ?? rt.provenance_url ?? "rights holder"), licenseRef: String(rt.licence ?? ""), credit: rt.provenance_url ?? null, source: "marketing_assets" }
      default: return null
    }
  }
  if (r.photo_source === "owner_upload" && r.ownership_attested_by) return { basis: "owned", holder: brokerageName, credit: "uploaded with an ownership attestation", source: "listing_media" }
  if (r.photo_source === "vendor_delivery" && r.ownership_attested_by && r.vendor_booking_id) return { basis: "licensed", holder: "the photographer (vendor delivery)", licenseRef: `vendor booking ${r.vendor_booking_id}`, source: "listing_media" }
  return null
}

/** The tenant's OWN rights-recorded photos the actor may place: their own studio images and the brokerage-wide ones, plus the
 *  attested photos of listings inside their listing scope. Tenant-pinned; a refused read refuses (never "no media"). */
async function listDesignMedia(actor: DesignActor, deps: DesignDeps, brokerageName: string): Promise<{ ok: true; items: DesignMediaItem[] } | Fail> {
  const svc = deps.client
  const { rightsVerdict } = await import("@/lib/kernel/media-intelligence")
  const verdict = (rt: unknown, m: unknown) => rightsVerdict(rt as never, (m as string | null) ?? null)
  const a = await svc.from("marketing_assets").select("id, agent_user_id, visibility_scope, asset_type, asset_name, asset_url, thumbnail_url, rights, generation_model, metadata").eq("brokerage_id", actor.brokerageId).in("asset_type", ["image", "graphic"]).limit(300)
  if (a.error) return { ok: false, error: `Your media library could not be read (${a.error.message}).` }
  const items: DesignMediaItem[] = []
  for (const r of (a.data ?? []) as Row[]) {
    if (designOf(r)) continue // a design is not a photo
    const mine = r.agent_user_id === actor.userId || r.visibility_scope === "brokerage" || r.visibility_scope === "multi_location"
    if (!mine || typeof r.asset_url !== "string" || !/^https:\/\//.test(r.asset_url)) continue
    const rights = mediaRights("marketing_assets", r, brokerageName, verdict)
    if (rights) items.push({ table: "marketing_assets", id: String(r.id), label: String(r.asset_name ?? "Image"), url: r.asset_url, thumbUrl: r.thumbnail_url ?? null, rights, listingId: null })
  }
  const scope = await (deps.listingScope ?? defaultListingScope)(svc, actor)
  if (!scope.ok) return { ok: false, error: scope.error }
  const ls = await scope.apply(svc.from("listings").select("id").eq("brokerage_id", actor.brokerageId).is("deleted_at", null)).limit(300)
  if (ls.error) return { ok: false, error: `Your listings could not be read (${ls.error.message}).` }
  const listingIds = ((ls.data ?? []) as Row[]).map((x) => String(x.id))
  if (listingIds.length) {
    const m = await svc.from("listing_media").select("id, listing_id, file_url, thumbnail_url, caption, media_type, photo_source, usage_intent, ownership_attested_by, vendor_booking_id").eq("brokerage_id", actor.brokerageId).eq("media_type", "photo").in("listing_id", listingIds).limit(500)
    if (m.error) return { ok: false, error: `Your listing photos could not be read (${m.error.message}).` }
    for (const r of (m.data ?? []) as Row[]) {
      if (!["public_marketing", "both"].includes(String(r.usage_intent)) || typeof r.file_url !== "string" || !/^https:\/\//.test(r.file_url)) continue
      const rights = mediaRights("listing_media", r, brokerageName, verdict)
      if (rights) items.push({ table: "listing_media", id: String(r.id), label: String(r.caption ?? "Listing photo"), url: r.file_url, thumbUrl: r.thumbnail_url ?? null, rights, listingId: String(r.listing_id) })
    }
  }
  return { ok: true, items }
}

/** The listings the seat may bind a design to (its listing scope — never the tenant's whole board for an agent). */
// The tenant is pinned at the call site as well as inside the scope: an injected `listingScope` cannot widen a read past the
// session's brokerage, and `test:tenant-scope` can see the predicate it judges.
// Wave 159 round QZ (lane FD): newest first (the read was unordered, so the 200 it kept were arbitrary), and it carries the
// listing's status, age and agent so the gallery can SUGGEST one (suggestDesignListing) instead of opening every listing piece
// on "[Bedrooms]" placeholders.
async function listDesignListings(actor: DesignActor, deps: DesignDeps): Promise<{ ok: true; items: DesignListingFacts[]; suggestedId: string | null } | Fail> {
  const scope = await (deps.listingScope ?? defaultListingScope)(deps.client, actor)
  if (!scope.ok) return { ok: false, error: scope.error }
  const r = await scope.apply(deps.client.from("listings").select("id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, public_remarks, open_house_event_date, status, created_at, agent_id").eq("brokerage_id", actor.brokerageId).is("deleted_at", null)).order("created_at", { ascending: false }).limit(200)
  if (r.error) return { ok: false, error: `Your listings could not be read (${r.error.message}).` }
  const rows = (r.data ?? []) as Row[]
  return { ok: true, items: rows.map(listingFacts), suggestedId: suggestDesignListing(rows, actor) }
}
/** PURE — the listing the gallery suggests when it was opened for none (round QZ, lane FD — reviewer B: "ask 'Which listing?'
 *  (default: newest active)"): among the rows the seat's OWN listing scope returned, the newest ACTIVE one, the seat's own listing
 *  first (listings.agent_id is an agents.id — compared with actor.agentId, never a users.id). No active listing → null, and the
 *  gallery previews the labeled sample. Only ever a row the scoped, tenant-pinned read returned — it cannot name another's. */
function suggestDesignListing(rows: Row[], actor: DesignActor): string | null {
  const active = rows.filter((r) => r?.id && r.status === "active").sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
  const own = actor.agentId ? active.find((r) => r.agent_id === actor.agentId) : undefined
  return own ? String(own.id) : active[0] ? String(active[0].id) : null
}
const listingFacts = (r: Row): DesignListingFacts => ({ id: String(r.id), address: r.address ?? null, city: r.city ?? null, state: r.state ?? null, price: r.list_price == null ? null : Number(r.list_price), beds: r.bedrooms == null ? null : Number(r.bedrooms), baths: r.bathrooms == null ? null : Number(r.bathrooms), sqft: r.sqft == null ? null : Number(r.sqft), zip: r.zip == null ? null : String(r.zip), description: typeof r.public_remarks === "string" && r.public_remarks.trim() ? r.public_remarks : null, openHouse: typeof r.open_house_event_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.open_house_event_date) ? r.open_house_event_date.slice(0, 10) : null })
/** ZT2 — the design owner's own bio (agents.bio), tenant-pinned. A refused read is RETURNED (the export door fails closed on it);
 *  no row or an empty bio is null, and the piece prints its held line. */
async function agentBioOf(svc: Db, brokerageId: string, ownerUserId: string): Promise<{ ok: true; bio: string | null } | { ok: false; error: string }> {
  const { data, error } = await svc.from("agents").select("bio").eq("brokerage_id", brokerageId).eq("user_id", ownerUserId).limit(1)
  if (error) return { ok: false, error: error.message }
  const bio = ((data ?? []) as Row[])[0]?.bio
  return { ok: true, bio: typeof bio === "string" && bio.trim() ? bio : null }
}
/** ZT2 — the RECENT SALES of the bound listing's newest analysis (cma_reports by listing_id, tenant-pinned → its cma_comparables):
 *  only sold comparables carrying a sale price, a sale date AND a recorded source (the same rule the source line then vouches for),
 *  newest first, at most five — and the attribution line of every source represented (lib/listings/attribution.ts, the one wording
 *  every listing and comp display uses). A refused read is RETURNED (the export fails closed on it); no analysis or no sourced sale is
 *  null, and the slide prints its held line. Nothing is computed, adjusted or typed in here. */
async function cmaFactsOf(svc: Db, brokerageId: string, listingId: string): Promise<{ ok: true; cma: DesignCmaFacts | null } | { ok: false; error: string }> {
  const rep = await svc.from("cma_reports").select("id, created_at").eq("brokerage_id", brokerageId).eq("listing_id", listingId).order("created_at", { ascending: false }).limit(1)
  if (rep.error) return { ok: false, error: rep.error.message }
  const report = ((rep.data ?? []) as Row[])[0]
  if (!report?.id) return { ok: true, cma: null }
  const c = await svc.from("cma_comparables").select("address, sale_price, sale_date, bedrooms, bathrooms, source_provider").eq("cma_id", report.id).limit(40)
  if (c.error) return { ok: false, error: c.error.message }
  const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
  const rows = ((c.data ?? []) as Row[])
    .filter((r) => typeof r.address === "string" && r.address.trim() && Number(r.sale_price) > 0 && typeof r.sale_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.sale_date) && typeof r.source_provider === "string" && r.source_provider.trim() && r.source_provider !== "none")
    .sort((a, b) => String(b.sale_date).localeCompare(String(a.sale_date)))
    .slice(0, 5)
  if (!rows.length) return { ok: true, cma: null }
  const { listingAttributionLine } = await import("@/lib/listings/attribution")
  const rooms = (r: Row) => (r.bedrooms == null && r.bathrooms == null ? "—" : `${r.bedrooms ?? "—"} bd / ${r.bathrooms ?? "—"} ba`)
  const addr = (a: string) => { const t = a.replace(/\s+/g, " ").trim(); return t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t }
  return { ok: true, cma: {
    asOf: typeof report.created_at === "string" && /^\d{4}-\d{2}-\d{2}/.test(report.created_at) ? day(report.created_at) : "an undated report",
    attribution: [...new Set(rows.map((r) => listingAttributionLine(r.source_provider as never)).filter((x) => x.length > 0))].join(" · "),
    comps: rows.map((r) => ({ address: addr(String(r.address)), sold: day(String(r.sale_date)), price: `$${Math.round(Number(r.sale_price)).toLocaleString("en-US")}`, rooms: rooms(r) })),
  } }
}

/** The newsletter issues a design may name (newsletter_campaigns — the issue and its send record): this tenant's, and only the
 *  brokerage's own issues or the seat's own. The label is the record's: its name, and the month it sends when one is set. */
interface DesignIssue { id: string; label: string; status: string | null; sendDate: string | null }
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
function issueOf(r: Row): DesignIssue | null {
  const name = String(r.campaign_name ?? "").trim()
  const d = typeof r.send_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.send_date) ? r.send_date.slice(0, 10) : null
  const month = d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : null
  const label = [name, month].filter(Boolean).join(" · ")
  return label ? { id: String(r.id), label, status: r.status ?? null, sendDate: d } : null
}
async function listDesignIssues(actor: DesignActor, deps: DesignDeps): Promise<{ ok: true; items: DesignIssue[] } | Fail> {
  const issues = await deps.client.from("newsletter_campaigns").select("id, brokerage_id, agent_id, campaign_name, send_date, status").eq("brokerage_id", actor.brokerageId).order("created_at", { ascending: false }).limit(100)
  if (issues.error) return { ok: false, error: `Your newsletter issues could not be read (${issues.error.message}).` }
  const items = ((issues.data ?? []) as Row[]).filter((x) => x.agent_id == null || (actor.agentId != null && x.agent_id === actor.agentId)).map(issueOf).filter((x): x is DesignIssue => !!x)
  return { ok: true, items }
}

/** PURE — the market twin's reading for one ZIP as the snapshot prints it: the twin's own figures (listing statistics), formatted,
 *  with the reading's source and as-of date. No reading, or a reading with no date, is null — the snapshot then prints blanks. */
function marketFactsFrom(zip: Row | null | undefined): DesignMarketFacts | null {
  if (!zip || zip.via === "none" || typeof zip.asOf !== "string" || !zip.asOf) return null
  const l = (zip.listing ?? {}) as Record<string, { value?: unknown } | null>
  const n = (f: { value?: unknown } | null | undefined) => (f && Number.isFinite(Number(f.value)) && Number(f.value) > 0 ? Number(f.value) : null)
  const figures: DesignMarketFacts["figures"] = {}
  const count = (x: number | null) => (x == null ? undefined : Math.round(x).toLocaleString("en-US"))
  figures.active_listings = count(n(l.activeListings))
  figures.new_listings_30d = count(n(l.newListings30d))
  const price = n(l.medianAskingPrice)
  figures.median_asking_price = price == null ? undefined : `$${Math.round(price).toLocaleString("en-US")}`
  const dom = n(l.avgDaysOnMarket)
  figures.avg_days_on_market = dom == null ? undefined : `${Math.round(dom)} days`
  const provider = zip.source?.provider === "rentcast" ? "RentCast listing statistics" : zip.source?.provider === "tenant_market_data" ? "RentCast listing statistics (your stored reading)" : null
  return provider ? { zip: String(zip.zip), asOf: zip.asOf, source: provider, figures } : null
}

interface DesignSummary { id: string; title: string; artifactType: string; revision: number; updatedAt: string | null; approval: "draft" | "awaiting_approval" | "approved" | "rejected" | "reopened"; ownerIsMe: boolean }
function approvalOf(row: Row, approvalReopened: (row: Row) => boolean): DesignSummary["approval"] {
  const d = designOf(row)
  if (row.approval_status === "rejected") return "rejected"
  if (row.approval_status === "approved") return approvalReopened(row) ? "reopened" : "approved"
  return d?.approval_request ? "awaiting_approval" : "draft"
}

/** The studio's opening read: the brand kit, the gallery (first-party + this tenant's templates), the seat's designs. */
/** The gallery opened FROM somewhere in the app (round QZ, lane QT — owner: "template gallery should be used in the app"): a
 *  listing page, a contact, the brand kit, the Academy or the command palette opens it, and a listing page names its listing. The
 *  listing is read through the SAME scope every listing binding is held to (listDesignListings), so a listing outside the actor's
 *  scope or tenant is refused by name — never previewed, never bound — and a refused read refuses the open (fail closed). */
async function galleryListing(actor: DesignActor, deps: DesignDeps, listingId: unknown): Promise<{ ok: true; listing: DesignListingFacts | null } | Fail> {
  if (listingId == null || listingId === "") return { ok: true, listing: null }
  if (typeof listingId !== "string" || !UUID.test(listingId)) return { ok: false, error: "That listing is not one you can design for." }
  const l = await listDesignListings(actor, deps)
  if (!l.ok) return l
  const listing = l.items.find((x) => x.id === listingId) ?? null
  return listing ? { ok: true, listing } : { ok: false, error: "That listing is not one you can design for." }
}

export async function loadDesignStudio(actor: DesignActor, deps: DesignDeps, input: { listingId?: string | null } = {}) {
  if (!actor.userId || !actor.brokerageId) return { ok: false as const, error: "Sign in to use the Design Studio." }
  const svc = deps.client
  const context = await galleryListing(actor, deps, input?.listingId)
  if (!context.ok) return { ok: false as const, error: context.error }
  const brand0 = await (deps.brand ?? defaultBrand)(actor, actor.userId)
  // ZT2: the editor previews the agent's own bio where a piece binds it (an unreadable bio previews the held line; the export
  // door re-reads it and refuses on a refusal)
  const bioRead = await agentBioOf(svc, actor.brokerageId, actor.userId)
  const brand: DesignBrand = { ...brand0, agentBio: bioRead.ok ? bioRead.bio : null }
  const { marketingApprovalReopened } = await import("@/lib/kernel/approval-authority")
  const mine = await svc.from("marketing_assets").select(ASSET_COLUMNS).eq("brokerage_id", actor.brokerageId).eq("agent_user_id", actor.userId).order("updated_at", { ascending: false }).limit(200)
  if (mine.error) return { ok: false as const, error: `Your designs could not be read (${mine.error.message}).` }
  const rows = (mine.data ?? []) as Row[]
  const designs: DesignSummary[] = rows.filter((r) => designOf(r)).map((r) => ({ id: String(r.id), title: String(r.asset_name ?? "Untitled"), artifactType: String(designOf(r)!.doc?.artifactType ?? ""), revision: Number(designOf(r)!.revision ?? 0), updatedAt: r.updated_at ?? null, approval: approvalOf(r, (x) => marketingApprovalReopened(x, actor.brokerageId).reopened), ownerIsMe: true }))
  const tpl = await svc.from("marketing_assets").select("id, agent_user_id, visibility_scope, asset_name, metadata").eq("brokerage_id", actor.brokerageId).eq("asset_type", "template").limit(200)
  if (tpl.error) return { ok: false as const, error: `Your saved templates could not be read (${tpl.error.message}).` }
  const tenantTemplates = ((tpl.data ?? []) as Row[]).filter((r) => r.metadata?.design_template && (r.agent_user_id === actor.userId || r.visibility_scope === "brokerage" || r.visibility_scope === "multi_location"))
    .map((r) => ({ id: String(r.id), label: String(r.asset_name ?? "Saved template"), artifactType: String(r.metadata.design_template.doc?.artifactType ?? ""), shared: r.visibility_scope !== "agent", doc: r.metadata.design_template.doc as DesignDocument }))
  // Round QZ (lane FD): the gallery's "Which listing?" — the SAME scoped, tenant-pinned read every binding is held to, and the
  // listing it suggests (newest active, the seat's own first). `context.listing` stays what the link named; a refused read is
  // STATED in the gallery (listingsError), never shown as "you have no listings".
  const choices = await listDesignListings(actor, deps)
  return {
    ok: true as const, brand, context: { listing: context.listing },
    listings: choices.ok ? choices.items : [],
    suggestedListingId: choices.ok ? choices.suggestedId : null,
    listingsError: choices.ok ? null : choices.error,
    templates: DESIGN_TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description, artifactType: t.artifactType, size: t.size, origin: t.origin, author: t.author })),
    tenantTemplates, designs,
    // The outside-editor gate's verdict for this workspace (always false today: flag off by default, no vendor contracted).
    // The editor shows no vendor control while it is false — a control that is not built is not shown.
    vendorEditorAvailable: vendorEditorGate("any", process.env).ok,
  }
}

// ─── evidence (law 5) ────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// EVERY DESIGN ACT LEAVES ONE ROW through the ledger survivor (lib/kernel/action-ledger.ts withActionLedger): create, the opening
// save of an editing session, a named version, an approval request, a template publish, a QR placement, an export. The row names
// who (actor.userId, and the seat's type and agent id in detail.seat), the tenant (brokerageId — from the SESSION, the doors pass
// it in), the subject (the marketing_assets row), what changed (detail), which rule permitted it (detail.permitted_by) and, at
// settle, the outcome.
//
// THE AUTOSAVE RULE. The editor autosaves 1.5 s after a pause, so a row per save would be a row per keystroke burst. A save OPENS
// an editing session — and leaves exactly one `marketing.design.edit_session` row — when nobody is editing (no session on the
// design), the session is another seat's, or this seat's last save is more than EDIT_SESSION_GAP_MS old. Every other save in the
// session writes NO ledger row; it is evidenced on the design row itself (metadata.design.edit_session.saves / last_at and the
// revision, saved_by, saved_at it stamps). The acts that matter on their own (version, approval request, template, QR, export)
// are never coalesced.
//
// A LEDGER REFUSAL NEVER LETS A SAVE FAIL SILENTLY. Every act claims with a per-act key (subject + cycle), so the claim fails
// CLOSED: a ledger that cannot write refuses the act, nothing is changed, and the caller gets a refusal that says the evidence
// row could not be written (refusedByLedger). That includes the session-opening save — the editor shows "not saved" and retries
// on the next edit. A save INSIDE an open session does not touch the ledger, so it cannot be failed by it.
const EDIT_SESSION_GAP_MS = 30 * 60 * 1000
const DESIGN_PERMIT = "the Marketing Studio feature for this seat (assertMarketingStudioAccess) + the design write scope (openDesignRow: the session tenant, the owner or a seat that oversees the owner)"
type LedgerClaim = { kind: string; entry?: Row; error?: string }
/** A claim that did not act → the refusal the person reads. Nothing was changed. */
function refusedByLedger(claim: LedgerClaim): Fail {
  const why = claim.kind === "refused" ? claim.error : claim.kind === "in_flight" ? "the same change is already in progress" : claim.kind === "replay" ? "that change was already made" : "an earlier attempt's outcome is unknown"
  return { ok: false, error: `Nothing was changed — the evidence record for this change could not be opened (${why}).` }
}
/** ONE design act under the ledger. `cycle` + the subject make the key (tenant-namespaced), so a claim fails closed. */
async function ledgeredDesignAct<T extends { ok: boolean }>(
  actor: DesignActor, deps: DesignDeps,
  act: { action: string; id: string; cycle: string; reasonDetail: string; detail: Row },
  run: () => Promise<T>, outcome: (r: T) => { outcome: string; ref?: string | null }, replay: (claim: LedgerClaim) => T,
): Promise<T> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger(
    {
      brokerageId: actor.brokerageId, action: act.action, actor: { type: "user", userId: actor.userId }, subject: { type: "marketing_assets", id: act.id },
      cycle: act.cycle, reasonCode: "HUMAN_REQUESTED", reasonDetail: act.reasonDetail.slice(0, 500), riskClass: "LOW_RISK_WRITE", systemSource: "design_studio",
      detail: { ...act.detail, seat: { user_id: actor.userId, user_type: actor.userType, agent_id: actor.agentId }, tenant_source: "session", permitted_by: DESIGN_PERMIT },
    } as never,
    run,
    {
      settle: (r: T) => (r.ok ? { status: "executed", outcome: outcome(r).outcome, providerRef: outcome(r).ref ?? null } : { status: "failed", outcome: "refused", error: (r as unknown as Fail).error }) as never,
      // The claim's KIND is forwarded as read (refused / in flight / replay / unknown) — each caller's `replay` words it, and
      // only a true replay may answer "already done". Never a blanket answer for every non-acting claim.
      replay: (claim) => replay({ kind: claim.kind, entry: (claim as { entry?: Row }).entry, error: (claim as { error?: string }).error }),
    },
    { client: deps.client as never, now: deps.now ?? new Date() },
  )
}

// ─── create / read ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A new design from a first-party template or one of this tenant's saved templates — the actor owns it. */
export async function createDesign(actor: DesignActor, input: { templateId: string; listingId?: string | null }, deps: DesignDeps): Promise<{ ok: true; id: string } | Fail> {
  if (!actor.userId || !actor.brokerageId) return { ok: false, error: "Sign in to use the Design Studio." }
  const svc = deps.client
  // Round QZ (lane QT): a design started from a listing's page starts BOUND to that listing — read through the one listing scope
  // first, so an out-of-scope or foreign listing refuses the create (no row, no evidence of a design that never existed).
  const bindTo = await galleryListing(actor, deps, input?.listingId)
  if (!bindTo.ok) return bindTo
  let doc: DesignDocument | null = designTemplateById(String(input?.templateId ?? ""))?.build() ?? null
  if (!doc && UUID.test(String(input?.templateId ?? ""))) {
    const { data, error } = await svc.from("marketing_assets").select("id, agent_user_id, visibility_scope, asset_name, metadata").eq("id", input.templateId).eq("brokerage_id", actor.brokerageId).eq("asset_type", "template").maybeSingle()
    if (error) return { ok: false, error: `That template could not be read (${error.message}).` }
    const t = data as Row | null
    if (t?.metadata?.design_template && (t.agent_user_id === actor.userId || t.visibility_scope === "brokerage" || t.visibility_scope === "multi_location")) {
      doc = { ...(t.metadata.design_template.doc as DesignDocument), template: { id: String(t.id), origin: "tenant", author: "your workspace", label: String(t.asset_name ?? "Saved template") } }
    }
  }
  if (!doc) return { ok: false, error: "That template is not in the gallery." }
  const now = (deps.now ?? new Date()).toISOString()
  // Round QZ pass 2 (lane FQ2): a kit with no logo starts the design with its logo slots (and their white plates) HIDDEN — the export
  // never prints a stand-in logo and refuses a shown slot, and the canvas printed "No logo in your brand kit" on the piece. The
  // gallery's preview reads the same rule (designWithoutMissingLogo), so the two agree. A brand kit that cannot be read leaves the
  // template as it is: the slot shows, and the export names the missing logo — nothing is hidden on a guess.
  const kit = await (deps.brand ?? defaultBrand)(actor, actor.userId).catch(() => null)
  if (kit) doc = designWithoutMissingLogo(doc, kit)
  const made: DesignDocument = bindTo.listing ? { ...doc, bindings: { ...doc.bindings, listingId: bindTo.listing.id } } : doc
  // The id is chosen here so the evidence row names the design it creates before the insert runs.
  const newId = (await import("node:crypto")).randomUUID()
  const insert = async (): Promise<{ ok: true; id: string } | Fail> => {
    const { data, error } = await svc.from("marketing_assets").insert({
      id: newId, brokerage_id: actor.brokerageId, agent_user_id: actor.userId, created_by: actor.userId, visibility_scope: "agent",
      asset_type: designAssetType(made.artifactType), asset_name: made.title, purpose: designPurpose(made.artifactType), approval_status: "pending",
      listing_id: made.bindings?.listingId ?? null, preview_text: designWords(made).slice(0, 4000), variants: { design: { revision: 1, digest: designDigest(made) } },
      rights: { source: "render", attribution: "Design Studio (first-party)", images: [] }, brand: {},
      metadata: { design: { schema: DESIGN_SCHEMA, doc: made, revision: 1, saved_at: now, saved_by: actor.userId, versions: [], exports: [], approval_request: null, template: made.template } },
    }).select("id").single()
    if (error || !data) return { ok: false, error: `The design could not be created (${error?.message ?? "no row"}).` }
    return { ok: true, id: String((data as Row).id) }
  }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.create", id: newId, cycle: "create", reasonDetail: `new ${made.artifactType} design from template ${made.template?.id ?? String(input.templateId)}`, detail: { design_id: newId, template_id: made.template?.id ?? String(input.templateId), template_origin: made.template?.origin ?? null, artifact_type: made.artifactType, listing_id: made.bindings?.listingId ?? null, revision: 1 } },
    insert, (r) => ({ outcome: "design_created", ref: r.ok ? r.id : null }), refusedByLedger)
}

/** Open one design: its SAVED document and revision, its versions and exports, and what the editor needs (brand, media, listings). */
export async function readDesign(actor: DesignActor, id: string, deps: DesignDeps) {
  const o = await openDesignRow(actor, id, deps, "read")
  if (!o.ok) return o
  const d = designOf(o.row)!
  const owner = String(o.row.agent_user_id)
  const brand = await (deps.brand ?? defaultBrand)(actor, owner)
  const [media, listings] = await Promise.all([listDesignMedia(actor, deps, brand.brokerageName), listDesignListings(actor, deps)])
  if (!media.ok) return media
  if (!listings.ok) return listings
  // The issue picker is read only for a piece that prints an issue line (a refused read there refuses the open — fail closed).
  const needsIssue = ((d.doc as DesignDocument)?.pages ?? []).some((p) => p.layers.some((l) => l.kind === "field" && l.field === "issue.label"))
  const issues = needsIssue ? await listDesignIssues(actor, deps) : { ok: true as const, items: [] as DesignIssue[] }
  if (!issues.ok) return issues
  // ZT2: the bound listing's market reading and recent sales, read the way the export reads them, so the editor's canvas and its
  // print check measure the words that will print. A PREVIEW only: an unreadable reading previews blank (the export door re-reads
  // and refuses on a refusal); each is keyed to the listing it was read for, so a re-bound piece never previews another's figures.
  const bound = new Set(((d.doc as DesignDocument)?.pages ?? []).flatMap((p) => p.layers.flatMap((l) => (l.kind === "field" ? [l.field] : []))))
  const boundListing = listings.items.find((l) => l.id === (d.doc as DesignDocument)?.bindings?.listingId) ?? null
  let preview: { listingId: string; market: DesignMarketFacts | null; cma: DesignCmaFacts | null; marketSeries: DesignMarketSeries | null } | null = null
  if (boundListing && [...bound].some((f) => f.startsWith("market.") || f.startsWith("cma."))) {
    const zip = boundListing.zip && /^\d{5}$/.test(boundListing.zip) ? boundListing.zip : null
    const twin = zip && [...bound].some((f) => f.startsWith("market.")) ? await (deps.marketTwin ?? defaultMarketTwin)(deps.client, { brokerageId: actor.brokerageId, zip }).catch(() => null) : null
    const sales = [...bound].some((f) => f.startsWith("cma.")) ? await cmaFactsOf(deps.client, actor.brokerageId, boundListing.id) : null
    const series = bound.has("market.chart") ? await marketSeriesFor(deps, actor.brokerageId, zip) : null
    preview = { listingId: boundListing.id, market: zip ? marketFactsFrom(twin?.zips?.find((z) => String(z.zip) === zip)) : null, cma: sales?.ok ? sales.cma : null, marketSeries: series?.series ?? null }
  }
  const { marketingApprovalReopened } = await import("@/lib/kernel/approval-authority")
  return {
    ok: true as const, id, doc: d.doc as DesignDocument, revision: Number(d.revision ?? 0), savedAt: d.saved_at ?? null,
    versions: ((d.versions ?? []) as Row[]).map((v) => ({ n: Number(v.n), name: String(v.name), at: String(v.at), revision: Number(v.revision), auto: v.auto === true, byYou: v.by === actor.userId })),
    // round Z (lane ZS): what the last restore and the last merge recorded on the row (null = never) — the editor's history reads them
    restoredFrom: d.restored_from ? { n: Number(d.restored_from.n), name: String(d.restored_from.name ?? ""), revision: Number(d.restored_from.revision ?? 0), at: String(d.restored_from.at ?? ""), byYou: d.restored_from.by === actor.userId } : null,
    lastMerge: d.last_merge ? { mode: String(d.last_merge.mode) === "keep_mine" ? "keep_mine" as const : "merge" as const, revision: Number(d.last_merge.revision ?? 0), theirsRevision: Number(d.last_merge.theirs_revision ?? 0), conflicts: Number(d.last_merge.conflicts ?? 0), at: String(d.last_merge.at ?? ""), byYou: d.last_merge.by === actor.userId } : null,
    exports: ((d.exports ?? []) as Row[]).map((x) => ({ format: String(x.format), revision: Number(x.revision), sha256: String(x.sha256), at: String(x.at), byteSize: Number(x.byte_size) })),
    approval: approvalOf(o.row, (x) => marketingApprovalReopened(x, actor.brokerageId).reopened), approvalRequest: d.approval_request ?? null,
    brand, media: media.items, listings: listings.items, issues: issues.items, preview,
  }
}

// ─── save ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The server's own facts behind a document: photos re-stamped from THIS tenant's media records, QR codes this tenant's, the
 *  listing in scope. Returns the stamped document, or every refusal. */
async function stampFacts(actor: DesignActor, doc: DesignDocument, deps: DesignDeps, brand: DesignBrand): Promise<{ ok: true; doc: DesignDocument; images: Row[] } | Fail> {
  const errors: string[] = []
  const photos = doc.pages.flatMap((p) => p.layers).filter((l): l is ImageLayer => l.kind === "image" && l.role === "photo" && !!l.assetRef)
  let media: DesignMediaItem[] = []
  if (photos.length) {
    const m = await listDesignMedia(actor, deps, brand.brokerageName)
    if (!m.ok) return m
    media = m.items
  }
  const images: Row[] = []
  const stamp = (l: DesignLayer): DesignLayer => {
    if (l.kind !== "image" || l.role !== "photo" || !l.assetRef) return l
    const item = media.find((x) => x.table === l.assetRef!.table && x.id === l.assetRef!.id)
    if (!item) { errors.push(`"${l.name}": that photo is not in your media library with a recorded right to use it — choose one of your own photos.`); return l }
    images.push({ layer: l.id, table: item.table, id: item.id, basis: item.rights.basis, holder: item.rights.holder, license_ref: item.rights.licenseRef ?? null })
    return { ...l, src: item.url, rights: item.rights }
  }
  const stamped: DesignDocument = { ...doc, pages: doc.pages.map((p) => ({ ...p, layers: p.layers.map(stamp) })) }
  const qrs = doc.pages.flatMap((p) => p.layers).filter((l) => l.kind === "qr" && (l as any).qrCodeId) as Array<{ name: string; qrCodeId: string; scanUrl: string | null; slug: string | null }>
  if (qrs.length) {
    const ids = [...new Set(qrs.map((q) => q.qrCodeId).filter((x) => UUID.test(x)))]
    const { data, error } = ids.length ? await deps.client.from("qr_codes").select("id, slug, brokerage_id, is_active").eq("brokerage_id", actor.brokerageId).in("id", ids) : { data: [], error: null }
    if (error) return { ok: false, error: `The QR codes could not be checked (${error.message}).` }
    for (const q of qrs) {
      const row = ((data ?? []) as Row[]).find((r) => r.id === q.qrCodeId)
      if (!row || !q.scanUrl || !q.slug || row.slug !== q.slug || !q.scanUrl.endsWith(`/qr/${row.slug}`)) errors.push(`"${q.name}": that QR code is not one of your workspace's codes — place it again from the panel.`)
    }
  }
  if (doc.bindings?.listingId) {
    const l = await listDesignListings(actor, deps)
    if (!l.ok) return l
    if (!l.items.some((x) => x.id === doc.bindings.listingId)) errors.push("The listing this design is bound to is not one you can use.")
  }
  if (doc.bindings?.issueId) {
    const is = await listDesignIssues(actor, deps)
    if (!is.ok) return is
    if (!is.items.some((x) => x.id === doc.bindings.issueId)) errors.push("The newsletter issue this design names is not one of your workspace's issues — choose it again.")
  }
  return errors.length ? { ok: false, error: errors[0], errors } : { ok: true, doc: stamped, images }
}

/** How a save MERGES two tabs' edits (round Z, lane ZS). The editor sends it on the save that follows a conflict: `merge` = the
 *  three-way merge of both edits (design-document.ts mergeDesignDocuments) with the person's choice on each conflict; `keep_mine`
 *  = this tab's edit replaces the other one, which is first kept as a named version in the same write. `theirsRevision` is the
 *  revision the conflict handed back — the save must start from it, so a third save in between refuses again. */
interface DesignMergeInput { mode: "merge" | "keep_mine"; startedFrom: number; theirsRevision: number; conflicts: number; choseMine: number }
function mergeInputOf(m: unknown): DesignMergeInput | null {
  if (!m || typeof m !== "object") return null
  const r = m as Row
  const int = (x: unknown) => (Number.isInteger(Number(x)) && Number(x) >= 0 ? Number(x) : null)
  const mode = r.mode === "keep_mine" ? "keep_mine" : r.mode === "merge" ? "merge" : null
  const startedFrom = int(r.startedFrom), theirsRevision = int(r.theirsRevision), conflicts = int(r.conflicts), choseMine = int(r.choseMine)
  if (!mode || startedFrom == null || theirsRevision == null || conflicts == null || choseMine == null || choseMine > conflicts || startedFrom >= theirsRevision) return null
  return { mode, startedFrom, theirsRevision, conflicts, choseMine }
}
/** PURE — the server's current design for a conflict refusal (so the refused edit can be merged, never silently lost). */
function conflictCurrent(row: Row | null | undefined, actor: DesignActor): DesignConflictCurrent | undefined {
  const d = designOf(row)
  if (!d?.doc) return undefined
  return { revision: Number(d.revision ?? 0), doc: d.doc as DesignDocument, savedAt: d.saved_at ?? null, savedByYou: d.saved_by === actor.userId }
}

/** Save (autosave and explicit save are the same door): validate → stamp the server's facts → write, only on the revision the
 *  client started from. Nothing is written on any refusal. A save refused because another save landed first carries `current` —
 *  the saved document — so the editor can merge instead of discarding (round Z). A save that RESOLVES such a conflict carries
 *  `merge`: it is its own evidence row (`marketing.design.merge_save`, never folded into an editing session) and records
 *  `last_merge` on the row in the same write. */
export async function saveDesign(actor: DesignActor, input: { id: string; doc: unknown; baseRevision: number; merge?: unknown }, deps: DesignDeps): Promise<{ ok: true; revision: number; warnings: string[]; doc: DesignDocument; snapshot?: number | null } | Fail> {
  if (input?.merge == null) return commitDesignSave(actor, input, deps, "edit_session")
  const m = mergeInputOf(input.merge)
  if (!m) return { ok: false, error: "The merge did not say which two saves it combines. Reload the design and try again — nothing was changed." }
  if (Number(input.baseRevision) !== m.theirsRevision) return { ok: false, conflict: true, error: `This merge was built on revision ${m.theirsRevision}, but it is being saved onto revision ${Number(input.baseRevision)}. Merge again — nothing was overwritten.` }
  const now = (deps.now ?? new Date()).toISOString()
  let snapshot: number | null = null
  const designPatch = (fresh: Row): Row => {
    const last_merge = { mode: m.mode, revision: Number(fresh.revision ?? 0) + 1, theirs_revision: m.theirsRevision, started_from: m.startedFrom, conflicts: m.conflicts, chose_mine: m.choseMine, at: now, by: actor.userId }
    if (m.mode !== "keep_mine") return { last_merge }
    // KEEP MINE: the other tab's saved document is kept as a named version first, in this same write — nothing saved is lost
    const vs = ((fresh.versions ?? []) as Row[])
    snapshot = vs.reduce((mx, v) => Math.max(mx, Number(v.n) || 0), 0) + 1
    const kept = { n: snapshot, name: `The other save (revision ${Number(fresh.revision ?? 0)}), kept before yours replaced it`.slice(0, 80), at: now, by: actor.userId, revision: Number(fresh.revision ?? 0), digest: designDigest(fresh.doc), doc: fresh.doc, auto: true }
    return { last_merge, versions: [...vs, kept].slice(-MAX_VERSIONS) }
  }
  const run = async () => { const r = await commitDesignSave(actor, input, deps, "covered", designPatch); return r.ok ? { ...r, snapshot } : r }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.merge_save", id: input.id, cycle: `merge:r${m.theirsRevision}:${m.mode}`, reasonDetail: `${m.mode === "keep_mine" ? "kept this edit over" : "merged this edit with"} the save at revision ${m.theirsRevision} (started from revision ${m.startedFrom}; ${m.conflicts} conflict${m.conflicts === 1 ? "" : "s"}, ${m.choseMine} resolved to this edit)`, detail: { design_id: input.id, mode: m.mode, started_from: m.startedFrom, theirs_revision: m.theirsRevision, conflicts: m.conflicts, chose_mine: m.choseMine } },
    run, (r) => ({ outcome: m.mode === "keep_mine" ? "design_kept_mine_over_conflict" : "design_merged", ref: r.ok ? `r${r.revision}` : null }), refusedByLedger)
}
/** The save itself. `evidence` "edit_session" = the autosave rule above; "covered" = the caller's own act already holds the
 *  ledger row for this write (a QR placement, a merge, a version restore), so the save opens no session of its own. `designPatch`
 *  (round Z) adds fields to metadata.design computed from the row AS IT IS when written — a restore's snapshot, a merge's record —
 *  so they land in the same single locked write as the document. */
async function commitDesignSave(actor: DesignActor, input: { id: string; doc: unknown; baseRevision: number }, deps: DesignDeps, evidence: "edit_session" | "covered", designPatch?: (fresh: Row) => Row): Promise<{ ok: true; revision: number; warnings: string[]; doc: DesignDocument } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "write")
  if (!o.ok) return o
  const d = designOf(o.row)!
  const owner = String(o.row.agent_user_id)
  const brand = await (deps.brand ?? defaultBrand)(actor, owner)
  if (String((input?.doc as Row | null)?.artifactType) !== String(d.doc?.artifactType)) return { ok: false, error: "A design keeps its piece type — start a new design from the gallery for a different piece." }
  const v = validateDesignStructure(input?.doc, brand)
  if (!v.ok || !v.doc) return { ok: false, error: v.errors[0] ?? "The design is not valid.", errors: v.errors }
  const current = Number(d.revision ?? 0)
  if (Number(input.baseRevision) !== current) return { ok: false, conflict: true, current: conflictCurrent(o.row, actor), error: `This design changed elsewhere (now revision ${current}, you started from ${Number(input.baseRevision)}). Nothing was overwritten — merge your edit with it, keep yours, or reload theirs.` }
  const stamped = await stampFacts(actor, v.doc, deps, brand)
  if (!stamped.ok) return stamped
  const doc = stamped.doc
  const revision = current + 1
  const now = (deps.now ?? new Date()).toISOString()
  const es = (d.edit_session ?? null) as Row | null
  const lastAt = es ? Date.parse(String(es.last_at ?? "")) : NaN
  const opens = evidence === "edit_session" && (!es || es.by !== actor.userId || !(Date.parse(now) - lastAt <= EDIT_SESSION_GAP_MS))
  const session = opens ? { by: actor.userId, opened_at: now, opened_revision: revision, last_at: now, saves: 1 } : es && evidence === "edit_session" ? { ...es, last_at: now, saves: Number(es.saves ?? 0) + 1 } : es
  // THE REVISION CHECK IS PART OF THE WRITE (integrator, 2026-12-08 — the PR review's finding). The check above compares the
  // revision this call READ; two saves that both started from revision N (two tabs, an autosave racing an explicit save) both
  // pass it, both wrote N+1 and both reported success, and the later one silently replaced the other's edit. The UPDATE now
  // matches only while the stored revision is still the one read, so exactly one of two racing saves lands and the other
  // writes nothing and is told so as a conflict. A design with no stored revision is matched by `is null`, never by "0".
  // It also carries THE ONE WRITE LOCK (designWriteLock above): when the row moved only because a receipt, a version, an
  // approval request or an approval decision was recorded (the revision is unchanged), the save re-reads and rebuilds its
  // metadata on the fresh row, so it keeps what that write recorded instead of writing back the jsonb it first read.
  const write = async (): Promise<{ ok: true; revision: number; warnings: string[]; doc: DesignDocument } | Fail> => {
    let row = o.row
    for (let attempt = 0; attempt < DESIGN_WRITE_ATTEMPTS; attempt++) {
      const fresh = designOf(row)
      if (!fresh || Number(fresh.revision ?? 0) !== current) break
      const storedRevision = fresh.revision === undefined || fresh.revision === null ? null : String(fresh.revision)
      const lock = designWriteLock(row.metadata, { ...(row.metadata ?? {}), design: { ...fresh, ...(designPatch ? designPatch(fresh) : {}), doc, revision, saved_at: now, saved_by: actor.userId, digest: designDigest(doc), edit_session: session } })
      const { data, error } = await deps.client.from("marketing_assets").update({
        asset_name: doc.title, asset_type: designAssetType(doc.artifactType), preview_text: designWords(doc).slice(0, 4000), listing_id: doc.bindings?.listingId ?? null,
        variants: { ...(row.variants ?? {}), design: { revision, digest: designDigest(doc) } },
        rights: { source: "render", attribution: "Design Studio (first-party)", images: stamped.images }, metadata: lock.metadata, updated_at: now,
      }).eq("id", input.id).eq("brokerage_id", actor.brokerageId)
        .filter("metadata->design->>revision", storedRevision === null ? "is" : "eq", storedRevision)
        .filter(DESIGN_WRITE_LOCK, lock.op, lock.value)
        .select("id")
      if (error) return { ok: false, error: `The design was not saved (${error.message}).` }
      if ((data ?? []).length === 1) return { ok: true, revision, warnings: v.warnings, doc }
      const again = await openDesignRow(actor, input.id, deps, "write")
      if (!again.ok) break
      row = again.row
    }
    // the row as last read carries the save that won — handed back so this edit can be merged with it, never thrown away
    const won = designOf(row) && Number(designOf(row)!.revision ?? 0) !== current ? conflictCurrent(row, actor) : undefined
    return { ok: false, conflict: true, current: won, error: `This design changed while you were saving (another save reached revision ${revision} first), or it is no longer in your workspace. Nothing was overwritten — merge your edit with it, keep yours, or reload theirs.` }
  }
  if (!opens) return write()
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.edit_session", id: input.id, cycle: `edit_session:r${revision}`, reasonDetail: `editing session opened at revision ${revision}`, detail: { design_id: input.id, opened_revision: revision, from_revision: current, coalesces_saves_within_minutes: EDIT_SESSION_GAP_MS / 60000, previous_session_by: es?.by ?? null } },
    write, (r) => ({ outcome: "design_edit_session_opened", ref: r.ok ? `r${r.revision}` : null }), refusedByLedger)
}

/** Record something ON the design (a named version, an approval request, an export receipt) without touching its document.
 *  `patchOf` is computed from the row AS IT IS when written, never from an earlier read: under THE ONE WRITE LOCK a write that
 *  lost the row to another one re-reads and re-applies itself, and `patchOf` may refuse when the fresh row makes the patch
 *  wrong (an approval request for a revision that is no longer the saved one). */
async function patchDesign(actor: DesignActor, id: string, row: Row, patchOf: (design: Row) => { patch: Row } | Fail, deps: DesignDeps, extra: Row = {}): Promise<Fail | null> {
  const now = (deps.now ?? new Date()).toISOString()
  let cur = row
  for (let attempt = 0; attempt < DESIGN_WRITE_ATTEMPTS; attempt++) {
    const d = designOf(cur)
    if (!d) return { ok: false, error: "The update matched no design in your workspace." }
    const p = patchOf(d)
    if ("ok" in p) return p
    const lock = designWriteLock(cur.metadata, { ...(cur.metadata ?? {}), design: { ...d, ...p.patch } })
    const { data, error } = await deps.client.from("marketing_assets").update({ metadata: lock.metadata, updated_at: now, ...extra }).eq("id", id).eq("brokerage_id", actor.brokerageId)
      .filter(DESIGN_WRITE_LOCK, lock.op, lock.value)
      .select("id")
    if (error) return { ok: false, error: `The design was not updated (${error.message}).` }
    if ((data ?? []).length === 1) return null
    const again = await openDesignRow(actor, id, deps, "write")
    if (!again.ok) return { ok: false, error: "The update matched no design in your workspace." }
    cur = again.row
  }
  return { ok: false, conflict: true, error: "This design kept changing while the change was being recorded. Reload it and try again — nothing was overwritten." }
}

/** A NAMED VERSION of the saved document (the last 30 are kept). */
export async function saveDesignVersion(actor: DesignActor, input: { id: string; name: string }, deps: DesignDeps): Promise<{ ok: true; n: number } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "write")
  if (!o.ok) return o
  const d = designOf(o.row)!
  const name = String(input?.name ?? "").trim().slice(0, 80)
  if (!name) return { ok: false, error: "Name the version." }
  const versions = ((d.versions ?? []) as Row[])
  const n = (versions.reduce((m, v) => Math.max(m, Number(v.n) || 0), 0)) + 1
  const entry = { n, name, at: (deps.now ?? new Date()).toISOString(), by: actor.userId, revision: Number(d.revision ?? 0), digest: designDigest(d.doc), doc: d.doc }
  // the version list is re-read under the lock: two versions named at once must not both become version n
  const withEntry = (fresh: Row): { patch: Row } | Fail => {
    const vs = ((fresh.versions ?? []) as Row[])
    return vs.some((x) => Number(x.n) === n) ? { ok: false, conflict: true, error: `Another version was saved as version ${n} at the same moment. Name this one again — nothing was overwritten.` } : { patch: { versions: [...vs, entry].slice(-MAX_VERSIONS) } }
  }
  const run = async (): Promise<{ ok: true; n: number } | Fail> => (await patchDesign(actor, input.id, o.row, withEntry, deps)) ?? { ok: true, n }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.version_save", id: input.id, cycle: `version:${n}:r${entry.revision}`, reasonDetail: `named version ${n} "${name}" of revision ${entry.revision}`, detail: { design_id: input.id, version: n, version_name: name, revision: entry.revision, digest: entry.digest } },
    run, (r) => ({ outcome: "design_version_saved", ref: r.ok ? `v${r.n}` : null }), refusedByLedger)
}
/** A named version's document (the editor loads it and the next save makes it current — nothing is overwritten silently). */
export async function readDesignVersion(actor: DesignActor, input: { id: string; n: number }, deps: DesignDeps): Promise<{ ok: true; doc: DesignDocument; name: string } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "read")
  if (!o.ok) return o
  const v = ((designOf(o.row)!.versions ?? []) as Row[]).find((x) => Number(x.n) === Number(input?.n))
  return v ? { ok: true, doc: v.doc as DesignDocument, name: String(v.name) } : { ok: false, error: "That version is not on this design." }
}
/**
 * RESTORE A NAMED VERSION (round Z, lane ZS) — the version becomes the current design as a NEW revision; nothing is overwritten:
 * the document it replaces is kept first as a version ("Before restoring version n") in the same single locked write. The restored
 * document passes the whole save again — the structure rules against today's brand, and the server's facts re-read today: a photo
 * whose right was withdrawn since the version was named, a QR code no longer this tenant's, a listing out of scope — so a restore
 * can never bring back what the rules have since refused. Like any edit, the new revision re-opens an approval given to the old one.
 * Its own evidence row (`marketing.design.version_restore`).
 */
export async function restoreDesignVersion(actor: DesignActor, input: { id: string; n: number; baseRevision: number }, deps: DesignDeps): Promise<{ ok: true; revision: number; warnings: string[]; doc: DesignDocument; snapshot: number } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "write")
  if (!o.ok) return o
  const d = designOf(o.row)!
  const v = ((d.versions ?? []) as Row[]).find((x) => Number(x.n) === Number(input?.n))
  if (!v || !v.doc) return { ok: false, error: "That version is not on this design." }
  const current = Number(d.revision ?? 0)
  if (Number(input.baseRevision) !== current) return { ok: false, conflict: true, current: conflictCurrent(o.row, actor), error: `This design changed elsewhere (now revision ${current}, you started from ${Number(input.baseRevision)}). Nothing was restored — look at the latest first.` }
  const now = (deps.now ?? new Date()).toISOString()
  let snapshot = 0
  const designPatch = (fresh: Row): Row => {
    const vs = ((fresh.versions ?? []) as Row[])
    snapshot = vs.reduce((mx, x) => Math.max(mx, Number(x.n) || 0), 0) + 1
    const kept = { n: snapshot, name: `Before restoring version ${Number(v.n)}`.slice(0, 80), at: now, by: actor.userId, revision: Number(fresh.revision ?? 0), digest: designDigest(fresh.doc), doc: fresh.doc, auto: true }
    return { versions: [...vs, kept].slice(-MAX_VERSIONS), restored_from: { n: Number(v.n), name: String(v.name ?? ""), revision: Number(v.revision ?? 0), from_revision: Number(fresh.revision ?? 0), at: now, by: actor.userId } }
  }
  const run = async (): Promise<{ ok: true; revision: number; warnings: string[]; doc: DesignDocument; snapshot: number } | Fail> => {
    const r = await commitDesignSave(actor, { id: input.id, doc: v.doc, baseRevision: current }, deps, "covered", designPatch)
    return r.ok ? { ...r, snapshot } : r
  }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.version_restore", id: input.id, cycle: `restore:v${Number(v.n)}:r${current}`, reasonDetail: `version ${Number(v.n)} "${String(v.name ?? "")}" (revision ${Number(v.revision ?? 0)}) restored over revision ${current}`, detail: { design_id: input.id, version: Number(v.n), version_name: String(v.name ?? ""), version_revision: Number(v.revision ?? 0), replaced_revision: current, replaced_digest: designDigest(d.doc) } },
    run, (r) => ({ outcome: "design_version_restored", ref: r.ok ? `r${r.revision}` : null }), refusedByLedger)
}

/** REQUEST APPROVAL of the saved revision: the row reads awaiting approval in the Command Center, where the EXISTING approval
 *  door (approveAsset — decideMarketingApproval + brand and fair-housing content gates + the version stamp) decides it. */
export async function requestDesignApproval(actor: DesignActor, input: { id: string; note?: string }, deps: DesignDeps): Promise<{ ok: true } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "write")
  if (!o.ok) return o
  const d = designOf(o.row)!
  const brand = await (deps.brand ?? defaultBrand)(actor, String(o.row.agent_user_id))
  const v = validateDesignStructure(d.doc, brand)
  if (!v.ok) return { ok: false, error: v.errors[0], errors: v.errors }
  if (v.warnings.some((w) => w.startsWith("FAIR_HOUSING"))) return { ok: false, error: "A phrase in this design may steer buyers by a protected class. Reword it before asking for approval." }
  const revision = Number(d.revision ?? 0)
  const request = { revision, digest: designDigest(d.doc), by: actor.userId, at: (deps.now ?? new Date()).toISOString(), note: String(input?.note ?? "").slice(0, 300) || null }
  // approval is asked for THIS revision: if a save moved the design while the request was being recorded, it refuses
  const onSameRevision = (fresh: Row): { patch: Row } | Fail => (Number(fresh.revision ?? 0) !== revision ? { ok: false, conflict: true, error: `This design changed while approval was being requested (it is now revision ${Number(fresh.revision ?? 0)}). Reload it and ask again — nothing was overwritten.` } : { patch: { approval_request: request } })
  const run = async (): Promise<{ ok: true } | Fail> => (await patchDesign(actor, input.id, o.row, onSameRevision, deps, { approval_status: "pending" })) ?? { ok: true }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.approval_request", id: input.id, cycle: `approval_request:r${revision}`, reasonDetail: `approval requested for revision ${revision}`, detail: { design_id: input.id, revision, digest: request.digest, decided_by: "the existing marketing approval door (approveAsset)" } },
    // the same revision asked twice is the same request: an executed one reads as done, anything else refuses
    run, () => ({ outcome: "design_approval_requested", ref: `r${revision}` }), (claim) => (claim.kind === "replay" ? { ok: true } : refusedByLedger(claim)))
}

/** SAVE AS TEMPLATE for the tenant: a tenant admin shares it with the whole workspace; anyone else keeps it for themselves. */
export async function saveDesignAsTemplate(actor: DesignActor, input: { id: string; name: string }, deps: DesignDeps): Promise<{ ok: true; templateId: string; shared: boolean } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "read")
  if (!o.ok) return o
  const name = String(input?.name ?? "").trim().slice(0, 80)
  if (!name) return { ok: false, error: "Name the template." }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const shared = !!actor.userType && TENANT_ADMIN_USER_TYPES.has(actor.userType)
  // A template keeps the layout and words; photos, codes and the bound listing are cleared (they belong to one piece).
  const src = designOf(o.row)!.doc as DesignDocument
  const doc: DesignDocument = { ...src, title: name, bindings: { listingId: null }, template: null, pages: src.pages.map((p) => ({ ...p, layers: p.layers.map((l): DesignLayer => l.kind === "image" && l.role === "photo" ? { ...l, assetRef: null, src: null, rights: null } : l.kind === "qr" ? { ...l, scanUrl: null, qrCodeId: null, slug: null } : l) })) }
  const fromRevision = Number(designOf(o.row)!.revision ?? 0)
  const run = async (): Promise<{ ok: true; templateId: string; shared: boolean } | Fail> => {
    const { data, error } = await deps.client.from("marketing_assets").insert({
      brokerage_id: actor.brokerageId, agent_user_id: actor.userId, created_by: actor.userId, visibility_scope: shared ? "brokerage" : "agent", asset_type: "template",
      asset_name: name, approval_status: "pending", preview_text: designWords(doc).slice(0, 4000), rights: { source: "render", attribution: "Design Studio template (tenant)" },
      metadata: { design_template: { schema: DESIGN_SCHEMA, doc, from_design: input.id, by: actor.userId, at: (deps.now ?? new Date()).toISOString() } },
    }).select("id").single()
    if (error || !data) return { ok: false, error: `The template was not saved (${error?.message ?? "no row"}).` }
    return { ok: true, templateId: String((data as Row).id), shared }
  }
  return ledgeredDesignAct(actor, deps,
    { action: "marketing.design.template_publish", id: input.id, cycle: `template:r${fromRevision}:${designDigest({ name } as never).slice(0, 16)}`, reasonDetail: `template "${name}" from revision ${fromRevision} (${shared ? "shared with the workspace" : "kept for the seat"})`, detail: { design_id: input.id, from_revision: fromRevision, template_name: name, visibility_scope: shared ? "brokerage" : "agent", shared_because: shared ? "the seat is in TENANT_ADMIN_USER_TYPES" : "the seat is not a tenant admin" } },
    // the same name from the same revision is the same template: an executed one returns the template it made
    run, (r) => ({ outcome: "design_template_published", ref: r.ok ? r.templateId : null }),
    (claim) => (claim.kind === "replay" && claim.entry?.provider_ref ? { ok: true, templateId: String(claim.entry.provider_ref), shared } : refusedByLedger(claim)))
}

/** PLACE A QR CODE from the ONE minter onto a QR layer of the SAVED design (the code is minted for this design and slot). */
export async function placeDesignQr(actor: DesignActor, input: { id: string; pageIndex: number; layerId: string; destinationUrl: string }, deps: DesignDeps): Promise<{ ok: true; revision: number; scanUrl: string } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "write")
  if (!o.ok) return o
  const dest = String(input?.destinationUrl ?? "").trim()
  if (!/^https:\/\/[^\s]+$/.test(dest)) return { ok: false, error: "A QR destination must be an https link." }
  const d = designOf(o.row)!
  const doc = d.doc as DesignDocument
  const p = doc.pages[Number(input.pageIndex)]
  const layer = p?.layers.find((l) => l.id === input.layerId)
  if (!layer || layer.kind !== "qr") return { ok: false, error: "That QR layer is not on the saved design — save first." }
  const size = DESIGN_SIZES[doc.size]
  const base = Number(d.revision ?? 0)
  const run = async (): Promise<{ ok: true; revision: number; scanUrl: string; qrCodeId: string } | Fail> => {
    const minted = await (deps.mintQr ?? defaultMintQr)({
      brokerageId: actor.brokerageId, sourceTable: "marketing_assets", sourceId: input.id, slot: size.print ? "flyer_panel" : "page_footer", destinationUrl: dest,
      creatorUserId: String(o.row.agent_user_id), listingId: doc.bindings?.listingId ?? null, variant: layer.id,
      size: size.print ? { sideInches: Math.min(layer.w, layer.h) / 72 } : { sidePx: Math.min(layer.w, layer.h) },
    }, deps.client)
    if (minted.status !== "placed" || !minted.scanUrl || !minted.qrCodeId) return { ok: false, error: `The QR code was not placed: ${minted.reason ?? minted.status}.` }
    const next: DesignDocument = { ...doc, pages: doc.pages.map((pg, i) => (i !== Number(input.pageIndex) ? pg : { ...pg, layers: pg.layers.map((l) => (l.id === layer.id ? { ...l, destinationUrl: dest, scanUrl: minted.scanUrl!, qrCodeId: minted.qrCodeId!, slug: minted.slug ?? null } : l)) })) }
    // this act's own row covers the save it makes — the save opens no editing session of its own
    const s = await commitDesignSave(actor, { id: input.id, doc: next, baseRevision: base }, deps, "covered")
    return s.ok ? { ok: true, revision: s.revision, scanUrl: minted.scanUrl, qrCodeId: minted.qrCodeId } : s
  }
  const placed = await ledgeredDesignAct(actor, deps,
    { action: "marketing.design.qr_place", id: input.id, cycle: `qr:${layer.id}:r${base}`, reasonDetail: `QR code placed on page ${Number(input.pageIndex) + 1}, layer ${layer.id}`, detail: { design_id: input.id, page_index: Number(input.pageIndex), layer_id: layer.id, destination_url: dest, from_revision: base } },
    run, (r) => ({ outcome: "design_qr_placed", ref: r.ok ? r.qrCodeId : null }), refusedByLedger)
  return placed.ok ? { ok: true, revision: placed.revision, scanUrl: placed.scanUrl } : placed
}

// ─── export ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface ResolvedImage { bytes: Uint8Array; kind: "png" | "jpg"; width: number; height: number }
interface DesignRenderContext { brand: DesignBrand; listing: DesignListingFacts | null; facts?: DesignBoundFacts | null; images: Record<string, ResolvedImage>; font?: Uint8Array | null; displayFont?: Uint8Array | null; createdAt?: Date | null }
/** ZT2 — does any visible text or field on the design set a line in the display face? */
const usesDisplayFace = (doc: DesignDocument) => doc.pages.some((p) => p.layers.some((l) => (l.kind === "text" || l.kind === "field") && !l.hidden && (l.face === "display" || (l.kind === "field" && (l.field === "cma.sales" || l.field === "issue.spotlight")))))

/** Image bytes → a PNG or JPEG the PDF and SVG can carry, with its pixel size (sharp re-encodes anything else to PNG). */
async function normaliseImage(bytes: Uint8Array): Promise<ResolvedImage | null> {
  try {
    const sharp = (await import("sharp")).default
    const meta = await sharp(Buffer.from(bytes)).metadata()
    if (!meta.width || !meta.height) return null
    if (meta.format === "jpeg") return { bytes, kind: "jpg", width: meta.width, height: meta.height }
    if (meta.format === "png") return { bytes, kind: "png", width: meta.width, height: meta.height }
    const png = await sharp(Buffer.from(bytes)).png().toBuffer()
    return { bytes: new Uint8Array(png), kind: "png", width: meta.width, height: meta.height }
  } catch { return null }
}

/** Everything an export needs, or every reason it cannot run. Reads the SAVED design only. */
async function prepareExport(actor: DesignActor, row: Row, deps: DesignDeps, format: "pdf" | "png"): Promise<{ ok: true; doc: DesignDocument; ctx: DesignRenderContext; warnings: string[] } | Fail> {
  const d = designOf(row)!
  const doc = d.doc as DesignDocument
  let brand = await (deps.brand ?? defaultBrand)(actor, String(row.agent_user_id))
  const v = validateDesignStructure(doc, brand)
  if (!v.ok) return { ok: false, error: v.errors[0], errors: v.errors }
  const errors: string[] = []
  const warnings = v.warnings.filter((w) => !w.startsWith("FAIR_HOUSING"))
  if (v.warnings.some((w) => w.startsWith("FAIR_HOUSING"))) errors.push("A phrase in this design may steer buyers by a protected class — it cannot be exported until it is reworded.")
  const size = DESIGN_SIZES[doc.size]
  if (size.print && !brand.licenseLine && !brand.brokerageLicenseLine) errors.push("No License # is on file in your brand settings. A printed piece is not produced without it (many states require it on advertising).")
  // the server's facts again (rights, codes, listing scope) — an export never trusts what the save saw
  const st = await stampFacts(actor, doc, deps, brand)
  if (!st.ok) return st
  let listing: DesignListingFacts | null = null
  if (doc.bindings?.listingId) {
    const l = await listDesignListings(actor, deps)
    if (!l.ok) return l
    listing = l.items.find((x) => x.id === doc.bindings.listingId) ?? null
  }
  const layers = st.doc.pages.flatMap((p, pi) => p.layers.map((l) => ({ l, pi })))
  const bound = new Set(layers.filter(({ l }) => l.kind === "field" && !l.hidden).map(({ l }) => (l as { field: DesignFieldKey }).field))
  // Round Y follow-up — THE FACTS BEYOND THE BRAND AND THE LISTING, read only when the page prints them:
  //   the sender's mailing address: the brokerages row by its key, composed by the email footer's own rule (assemble-email.ts
  //     senderIdentityFrom), so the printed page and the email footer carry the same address or neither does;
  //   the issue line: the bound newsletter_campaigns row (tenant-pinned, re-read here — never the client's label);
  //   the market snapshot: the market twin for the bound listing's ZIP (no provider read; a figure the reading lacks prints blank).
  if (bound.has("brokerage.postal_address")) {
    const { data: firm, error: firmErr } = await deps.client.from("brokerages").select("name, dba, address, address_line2, city, state, zip").eq("id", actor.brokerageId).maybeSingle()
    if (firmErr) return { ok: false, error: `Your office mailing address could not be read (${firmErr.message}). Nothing is produced without it.` }
    const { senderIdentityFrom } = await import("@/lib/kernel/communications/assemble-email")
    brand = { ...brand, postalAddress: senderIdentityFrom((firm ?? null) as never).postalAddress }
  }
  const facts: DesignBoundFacts = {}
  if (bound.has("issue.label") && doc.bindings?.issueId) {
    const is = await listDesignIssues(actor, deps)
    if (!is.ok) return is
    const hit = is.items.find((x) => x.id === doc.bindings.issueId)
    facts.issue = hit ? { id: hit.id, label: hit.label } : null
  }
  // ROUND 2 (ZT2): THE ISSUE'S VERIFIED MODULES — the editorial record lane ZN's newsletter writer stored on the bound issue
  // (newsletter_campaigns.content → section-planner.ts parseStoredIssue / editorialFromStoredIssue): its verified event and listing
  // spotlight, and every module it HELD with the sentence a reader sees. Read only for an issue the list above already admitted
  // (this tenant; the brokerage's own issue or the seat's own), pinned again by brokerage; a refused read refuses the export.
  if ((bound.has("issue.event") || bound.has("issue.spotlight")) && facts.issue) {
    const { data: issueRows, error: issueErr } = await deps.client.from("newsletter_campaigns").select("content").eq("id", facts.issue.id).eq("brokerage_id", actor.brokerageId).limit(1)
    if (issueErr) return { ok: false, error: `This issue's verified sections could not be read (${issueErr.message}). Nothing is produced until they can be.` }
    const planner = await import("@/lib/kernel/newsletter/section-planner")
    const rec = planner.editorialFromStoredIssue(planner.parseStoredIssue(((issueRows ?? []) as Row[])[0]?.content).sections)
    const str = (x: unknown) => (typeof x === "string" ? x : "")
    facts.editorial = rec ? {
      event: rec.event ? { title: str(rec.event.title), date: str(rec.event.date), endDate: rec.event.endDate ? str(rec.event.endDate) : null, place: str(rec.event.place), sourceName: str(rec.event.sourceName) } : null,
      spotlight: rec.spotlight ? { listingId: str(rec.spotlight.listingId), address: str(rec.spotlight.address), cityLine: str(rec.spotlight.cityLine), price: str(rec.spotlight.price), specs: str(rec.spotlight.specs), representation: str(rec.spotlight.representation) } : null,
      held: (rec.held ?? []).map((h) => ({ module: str(h.module), label: str(h.label), sentence: str(h.sentence) })),
    } : null
    if (!rec) warnings.push("This issue carries no verified sections from the newsletter writer, so its event and listing sections print their held lines.")
  }
  if ([...bound].some((f) => f.startsWith("market.")) && listing?.zip && /^\d{5}$/.test(listing.zip)) {
    const twin = await (deps.marketTwin ?? defaultMarketTwin)(deps.client, { brokerageId: actor.brokerageId, zip: listing.zip }).catch(() => null)
    facts.market = marketFactsFrom(twin?.zips?.find((z) => String(z.zip) === listing!.zip))
  }
  // Z03 (lane MD): the market chart — its dated series read for the listing's ZIP and held to the contract BEFORE render; a series it
  // refuses (or a refused read) draws no bar: the chart prints its held line and the person exporting is told every reason.
  if (bound.has("market.chart")) {
    const zip = listing?.zip && /^\d{5}$/.test(listing.zip) ? listing.zip : null
    const rs = await marketSeriesFor(deps, actor.brokerageId, zip)
    facts.marketSeries = rs.series
    const vd = marketSeriesVerdict(rs.series)
    if (!vd.ok) warnings.push(`The market chart is held and draws nothing: ${rs.error ? `its readings could not be read (${rs.error})` : vd.refused.join("; ")}.`)
  }
  if ([...bound].some((f) => f.startsWith("market.")) && !Object.values(facts.market?.figures ?? {}).some(Boolean)) warnings.push("No market reading is on file for this listing's ZIP, so the market figures print blank. A figure is never filled in without its source.")
  // ZT2: the recent sales of the bound listing's own analysis — read only when a slide prints them; a refused read refuses the export
  if ([...bound].some((f) => f.startsWith("cma.")) && listing) {
    const cm = await cmaFactsOf(deps.client, actor.brokerageId, listing.id)
    if (!cm.ok) return { ok: false, error: `The recent sales could not be read (${cm.error}). Nothing is produced until they can be.` }
    facts.cma = cm.cma
    if (!cm.cma) warnings.push("No recent sale with a recorded price, date and source is on file for this listing's analysis, so the sales panel prints its held state and says so.")
  }
  if (bound.has("agent.bio")) {
    const bio = await agentBioOf(deps.client, actor.brokerageId, String(row.agent_user_id))
    if (!bio.ok) return { ok: false, error: `Your bio could not be read (${bio.error}). Nothing is produced until it can be.` }
    brand = { ...brand, agentBio: bio.bio }
  }
  for (const { l, pi } of layers) {
    // a paragraph field (DESIGN_HELD_FIELDS) prints its record's words or its held line — it refuses only when neither exists
    if (l.kind === "field" && !l.hidden && !DESIGN_SOURCED_FIELDS.has(l.field) && !(DESIGN_HELD_FIELDS.has(l.field) ? fieldShown(l, brand, listing, facts) : resolveField(l.field, brand, listing, facts))) {
      const why = l.field === "brokerage.postal_address" ? "add your office mailing address (street, city, state and ZIP) in your brokerage settings. A newsletter is never printed or emailed without it"
        : l.field === "issue.label" ? "choose the newsletter issue this design is for. The issue line comes from that issue's send record"
        : l.field.startsWith("listing.") && !listing ? "bind the design to a listing first" : "the record has no value for this field"
      errors.push(`Page ${pi + 1}, "${l.name}": ${why} — nothing is printed in its place.`)
    }
    if (l.kind === "qr" && !l.hidden && (!l.scanUrl || !l.qrCodeId)) errors.push(`Page ${pi + 1}, "${l.name}": place the QR code from the panel (or remove the layer).`)
  }
  // G159-N01 at this door: a seller piece's code must be there, visible, large enough, on the page and uncovered.
  errors.push(...sellerQrProblems(st.doc))
  const qrIds = [...new Set(layers.map((x) => x.l).filter((l) => l.kind === "qr" && l.qrCodeId).map((l) => (l as any).qrCodeId as string))]
  if (qrIds.length) {
    const { data, error } = await deps.client.from("qr_codes").select("id, is_active").eq("brokerage_id", actor.brokerageId).in("id", qrIds)
    if (error) return { ok: false, error: `The QR codes could not be checked (${error.message}).` }
    for (const id of qrIds) if (!((data ?? []) as Row[]).some((r) => r.id === id && r.is_active !== false)) errors.push("A QR code on this design is paused or retired — place a new one.")
  }
  const images: Record<string, ResolvedImage> = {}
  const fetchImage = deps.fetchImage ?? defaultFetchImage
  let logo: ResolvedImage | null | undefined
  for (const { l, pi } of layers) {
    if (l.kind !== "image" || l.hidden) continue
    if (l.role === "logo") {
      if (logo === undefined) logo = brand.logoUrl ? await fetchImage(brand.logoUrl).then((b) => (b ? normaliseImage(b) : null)) : null
      if (!logo) { errors.push(`Page ${pi + 1}, "${l.name}": ${brand.logoUrl ? "your brand kit's logo file could not be read" : "your brand kit has no logo — add one in brand settings or remove the layer"}.`); continue }
      images[l.id] = logo
      continue
    }
    if (!l.assetRef || !l.src) { errors.push(`Page ${pi + 1}, "${l.name}": choose a photo from your media library (or remove the layer).`); continue }
    const bytes = await fetchImage(l.src)
    const img = bytes ? await normaliseImage(bytes) : null
    if (!img) { errors.push(`Page ${pi + 1}, "${l.name}": the photo file could not be read from your storage.`); continue }
    if (format === "pdf" && size.print) {
      const ppi = effectivePpi(l, img.width, img.height)
      if (ppi < PRINT_PPI_REFUSE) errors.push(`Page ${pi + 1}, "${l.name}": the photo is ${Math.round(ppi)} pixels per inch at this size — too low to print sharply (at least ${PRINT_PPI_REFUSE}). Use a larger file or make the photo smaller.`)
      else if (ppi < PRINT_PPI_WARN) warnings.push(`Page ${pi + 1}, "${l.name}": the photo prints at ${Math.round(ppi)} ppi — acceptable, but ${PRINT_PPI_WARN}+ looks sharper.`)
    }
    images[l.id] = img
  }
  if (errors.length) return { ok: false, error: errors[0], errors }
  return { ok: true, doc: st.doc, ctx: { brand, listing, facts, images, font: deps.font, displayFont: deps.displayFont }, warnings }
}

/** PURE-ish (pdf-lib, no I/O) — THE PDF of a design, drawn on the artifact-pdf kit: every page with the print bleed (trim and
 *  bleed boxes set), every layer in z-order, text on the shared line breaker, the imprint with its fair-housing mark. */
async function renderDesignPdf(doc: DesignDocument, ctx: DesignRenderContext) {
  const { PDFDocument, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, clipEvenOdd, endPath, moveTo, lineTo, appendBezierCurve, closePath, concatTransformationMatrix, setGraphicsState, setCharacterSpacing, PDFName, PDFDict, PDFOperator, PDFOperatorNames, LineCapStyle } = await import("pdf-lib")
  const { makeKit, text, drawQr, finish, loadPrintFont, imageRightsProblem, ArtifactRenderRefused, addDisplayFace, loadDisplayFont } = await import("@/lib/documents/artifact-pdf")
  const { hexToRgb } = await import("@/lib/documents/client-pdf")
  const size = DESIGN_SIZES[doc.size]
  const b = size.print ? size.bleed : 0
  const W = size.width + 2 * b, H = size.height + 2 * b
  const pdf = await PDFDocument.create()
  const font = ctx.font !== undefined ? ctx.font : await loadPrintFont()
  const k = await makeKit(pdf, ctx.brand.primary, font)
  // ZT2: a design that sets a line in the display face carries that face's own program, or it is not produced at all
  if (usesDisplayFace(doc) && !(await addDisplayFace(k, ctx.displayFont !== undefined ? ctx.displayFont : await loadDisplayFont()))) throw new ArtifactRenderRefused("The display typeface file could not be read, so this design's headlines cannot print as they were measured.")
  const col = (c: string | null) => (c ? hexToRgb(c) : undefined)
  const credits: string[] = []
  const embedded = new Map<string, any>()
  // ROUND Z (lane ZS) — the PDF draws the editor's model the way pageSvg draws it: the same rotation about the box centre, the same
  // opacity on fill and outline separately, the same blend (ExtGState /BM), the same frame outline as the clip, the same gradient
  // axis and stops (an axial or radial shading; stop opacity through a luminosity soft mask), the same styled runs at the same x.
  const BM: Record<string, string> = { multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken", lighten: "Lighten" }
  /** An absolute M/L/C/Z outline (y down, page units) → PDF path operators. */
  const pathOps = (d: string, X: (x: number) => number, Y: (y: number) => number) => {
    const t = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []
    const ops: any[] = []
    let i = 0
    const n = () => Number(t[i++])
    while (i < t.length) {
      const c = t[i++]
      if (c === "M") { const x = n(), y = n(); ops.push(moveTo(X(x), Y(y))) }
      else if (c === "L") { const x = n(), y = n(); ops.push(lineTo(X(x), Y(y))) }
      else if (c === "C") { const a = [n(), n(), n(), n(), n(), n()]; ops.push(appendBezierCurve(X(a[0]), Y(a[1]), X(a[2]), Y(a[3]), X(a[4]), Y(a[5]))) }
      else if (c === "Z" || c === "z") ops.push(closePath())
    }
    return ops
  }
  const resources = (page: any) => page.node.normalizedEntries().Resources as import("pdf-lib").PDFDict
  const shadingKey = (page: any, ref: any) => {
    const res = resources(page)
    let sh = res.lookupMaybe(PDFName.of("Shading"), PDFDict)
    if (!sh) { sh = pdf.context.obj({}) as import("pdf-lib").PDFDict; res.set(PDFName.of("Shading"), sh) }
    const key = sh.uniqueKey("Sh")
    sh.set(key, ref)
    return key
  }
  /** A PDF function from 0..1 to colours (or greys) through the stops: one exponential segment per pair, stitched, padded flat. */
  const stopFunction = (stops: Array<{ at: number; c: number[] }>) => {
    const pts = [...stops]
    if (pts[0].at > 0) pts.unshift({ at: 0, c: pts[0].c })
    if (pts[pts.length - 1].at < 1) pts.push({ at: 1, c: pts[pts.length - 1].c })
    const seg = (a: number[], z: number[]) => pdf.context.obj({ FunctionType: 2, Domain: [0, 1], C0: a, C1: z, N: 1 })
    if (pts.length === 2) return seg(pts[0].c, pts[1].c)
    const fns: any[] = [], bounds: number[] = [], encode: number[] = []
    let last = 0
    for (let i = 0; i + 1 < pts.length; i++) {
      fns.push(seg(pts[i].c, pts[i + 1].c)); encode.push(0, 1)
      if (i + 1 < pts.length - 1) { last = Math.max(last + 1e-6, Math.min(1 - 1e-6, pts[i + 1].at)); bounds.push(last) }
    }
    return pdf.context.obj({ FunctionType: 3, Domain: [0, 1], Functions: fns, Bounds: bounds, Encode: encode })
  }
  /** Paint a gradient inside the current clip (page units: the box at its page position — the numbers pageSvg used). */
  const paintGradient = (page: any, g: ReturnType<typeof gradientGeometry>, X: (x: number) => number, Y: (y: number) => number, bbox: number[]) => {
    const coords = g.type === "linear" ? [X(g.x1), Y(g.y1), X(g.x2), Y(g.y2)] : [X(g.cx), Y(g.cy), 0, X(g.cx), Y(g.cy), g.r]
    const shading = (cs: string, stops: Array<{ at: number; c: number[] }>) => pdf.context.register(pdf.context.obj({ ShadingType: g.type === "linear" ? 2 : 3, ColorSpace: cs, Coords: coords, Function: stopFunction(stops), Extend: [true, true] }))
    const rgbStops = g.stops.map((st) => { const c = hexToRgb(st.color) as unknown as { red: number; green: number; blue: number }; return { at: st.at, c: [c.red, c.green, c.blue] } })
    if (g.stops.some((st) => st.opacity < 1)) {
      // stop opacity: a luminosity soft mask whose grey is each stop's opacity, on the same axis
      const grey = shading("DeviceGray", g.stops.map((st) => ({ at: st.at, c: [st.opacity] })))
      const form = pdf.context.register(pdf.context.formXObject([PDFOperator.of(PDFOperatorNames.ShadingFill, [PDFName.of("Sh0")])], { BBox: bbox, Group: { S: "Transparency", CS: "DeviceGray" }, Resources: { Shading: { Sh0: grey } } }))
      const gs = page.node.newExtGState("GZ", pdf.context.obj({ Type: "ExtGState", SMask: { Type: "Mask", S: "Luminosity", G: form } }))
      page.pushOperators(setGraphicsState(gs))
    }
    page.pushOperators(PDFOperator.of(PDFOperatorNames.ShadingFill, [shadingKey(page, shading("DeviceRGB", rgbStops))]))
  }
  for (const [pi, pg] of doc.pages.entries()) {
    const page = pdf.addPage([W, H])
    if (b) { page.setTrimBox(b, b, size.width, size.height); page.setBleedBox(0, 0, W, H) }
    const X = (x: number) => x + b, Y = (y: number) => H - (y + b)
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: col(resolveColor(pg.background, ctx.brand)) ?? rgb(1, 1, 1) })
    // ROUND 2 (ZT2): a record-shaped field draws its record — the same expansion pageSvg and the print check read
    for (const raw of expandDesignLayers(pg.layers, ctx.brand, ctx.listing, ctx.facts ?? null, size.print)) {
      const l = bleedExtend(raw, size, b)
      if (l.hidden && l.kind !== "imprint") continue
      // the layer's own transform: rotate about its centre (clockwise on the page = negative in PDF's y-up space), then opacity/blend
      const upright = l.kind === "qr" || l.kind === "imprint"
      const rot = upright ? 0 : normAngle(l.rotation ?? 0)
      const alpha = layerAlpha(l)
      // a shape carries its opacity on each paint (fill and outline), exactly as it always carried its fill opacity — so a shape that
      // was faded before round Z writes the same bytes; every other layer takes it from the wrapping graphics state
      const outerAlpha = l.kind === "shape" ? 1 : alpha
      const blend = !upright && l.blend && l.blend !== "normal" && (DESIGN_BLEND_MODES as readonly string[]).includes(l.blend) ? BM[l.blend] : null
      const wrapped = !!rot || outerAlpha < 1 || !!blend
      if (wrapped) {
        page.pushOperators(pushGraphicsState())
        if (rot) {
          const phi = (-rot * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi)
          const px = X(l.x + l.w / 2), py = Y(l.y + l.h / 2)
          page.pushOperators(concatTransformationMatrix(c, s, -s, c, px - px * c + py * s, py - px * s - py * c))
        }
        if (outerAlpha < 1 || blend) page.pushOperators(setGraphicsState(page.node.newExtGState("GZ", pdf.context.obj({ Type: "ExtGState", ...(outerAlpha < 1 ? { ca: outerAlpha, CA: outerAlpha } : {}), ...(blend ? { BM: blend } : {}) }))))
      }
      switch (l.kind) {
        case "text": case "field": {
          const s = l.kind === "text" ? (l.caps ? l.text.toUpperCase() : l.text) : fieldShown(l, ctx.brand, ctx.listing, ctx.facts ?? null)?.text ?? ""
          const face = l.face === "display" ? "display" as const : null
          if (isRichText(l)) {
            // styled runs: each segment at its measured x — italic is the same 12° slant about the baseline, tracking the character spacing
            const lines = layoutRichText(l.kind === "text" ? l : { ...l, text: s, lineHeight: l.lineHeight ?? 1.2 })
            const tan = Math.tan((ITALIC_SLANT_DEG * Math.PI) / 180)
            for (const ln of lines) for (const sg of ln.segments) {
              if (!sg.text.trim()) continue
              const color = col(resolveColor(sg.color, ctx.brand)) ?? rgb(0, 0, 0)
              const styled = sg.italic || !!sg.tracking
              if (styled) {
                page.pushOperators(pushGraphicsState())
                if (sg.italic) page.pushOperators(concatTransformationMatrix(1, 0, tan, 1, -tan * Y(ln.baseline), 0))
                if (sg.tracking) page.pushOperators(setCharacterSpacing((sg.tracking * sg.size) / 1000))
              }
              text(k, page, sg.text, X(sg.x), Y(ln.baseline), sg.size, { bold: sg.bold, color, face })
              if (styled) page.pushOperators(popGraphicsState())
            }
            break
          }
          const lines = placeLines(layoutText(s, l.fontSize, l.w, face), l, l.fontSize, l.align, l.kind === "text" ? l.lineHeight ?? 1.25 : l.lineHeight ?? 1.2, !!l.bold, face)
          const color = col(resolveColor(l.color, ctx.brand)) ?? rgb(0, 0, 0)
          for (const ln of lines) if (ln.text) text(k, page, ln.text, X(ln.x), Y(ln.baseline), ln.size, { bold: ln.bold, color, face })
          break
        }
        case "shape": {
          const fill = col(resolveColor(l.fill, ctx.brand)), stroke = col(resolveColor(l.stroke ?? null, ctx.brand))
          if (l.shape === "icon") {
            const s = Math.min(l.w, l.h) / 24
            page.drawSvgPath(ICON_PATHS[l.icon ?? "home"], { x: X(l.x + (l.w - 24 * s) / 2), y: Y(l.y + (l.h - 24 * s) / 2), scale: s, borderColor: stroke ?? fill ?? rgb(0, 0, 0), borderWidth: l.strokeWidth ?? 1.6, borderLineCap: 1 as never, ...(alpha < 1 ? { borderOpacity: alpha } : {}) })
            break
          }
          const fo = Math.max(0, Math.min(1, l.opacity ?? 1))
          const edgeAlpha = stroke && alpha < 1 ? { borderOpacity: alpha } : {}
          const sw = l.strokeWidth ?? 1
          const dash = stroke || l.shape === "line" ? dashPattern(l.dash, sw) : null
          const lineCap = l.shape === "line" || l.dash === "dotted" ? LineCapStyle.Round : undefined
          if (l.shape === "line") {
            page.drawSvgPath(shapePath(l), { x: X(l.x), y: Y(l.y), borderColor: stroke ?? fill ?? rgb(0, 0, 0), borderWidth: sw, borderLineCap: lineCap, borderDashArray: dash ?? undefined, ...(alpha < 1 ? { borderOpacity: alpha } : {}) })
            break
          }
          const hasGradient = !!(l.gradient && Array.isArray(l.gradient.stops) && l.gradient.stops.length >= 2)
          if (hasGradient) {
            // the shape's outline is the clip; the shading fills it (frames clip even-odd — the ring)
            const g = gradientGeometry(l.gradient!, l, ctx.brand)
            // the outline is in the layer's own coordinates: clip to it at the layer's page position
            page.pushOperators(pushGraphicsState(), ...pathOps(shapePath(l), (x) => X(l.x + x), (y) => Y(l.y + y)), l.shape === "frame" ? clipEvenOdd() : clip(), endPath())
            if (alpha < 1) page.pushOperators(setGraphicsState(page.node.newExtGState("GZ", pdf.context.obj({ Type: "ExtGState", ca: alpha }))))
            paintGradient(page, g, X, Y, [X(l.x) - 1, Y(l.y + l.h) - 1, X(l.x + l.w) + 1, Y(l.y) + 1])
            page.pushOperators(popGraphicsState())
            if (stroke) page.drawSvgPath(shapePath(l), { x: X(l.x), y: Y(l.y), borderColor: stroke, borderWidth: sw, borderDashArray: dash ?? undefined, borderLineCap: lineCap, ...edgeAlpha })
            break
          }
          if (l.shape === "frame") {
            // the ring between the two rules (even-odd), then both rules
            if (fill) {
              page.pushOperators(pushGraphicsState(), ...pathOps(shapePath(l), (x) => X(l.x + x), (y) => Y(l.y + y)), clipEvenOdd(), endPath())
              page.drawRectangle({ x: X(l.x), y: Y(l.y + l.h), width: l.w, height: l.h, color: fill, ...(fo < 1 ? { opacity: fo } : {}) })
              page.pushOperators(popGraphicsState())
            }
            if (stroke) page.drawSvgPath(shapePath(l), { x: X(l.x), y: Y(l.y), borderColor: stroke, borderWidth: sw, borderDashArray: dash ?? undefined, borderLineCap: lineCap, ...edgeAlpha })
            break
          }
          if (dash) {
            page.drawSvgPath(shapePath(l), { x: X(l.x), y: Y(l.y), color: fill, opacity: fo, borderColor: stroke, borderWidth: stroke ? sw : 0, borderDashArray: dash, borderLineCap: lineCap, ...edgeAlpha })
            break
          }
          page.drawSvgPath(shapePath(l), { x: X(l.x), y: Y(l.y), color: fill, opacity: l.opacity ?? 1, borderColor: stroke, borderWidth: stroke ? l.strokeWidth ?? 1 : 0, ...edgeAlpha })
          break
        }
        case "image": {
          const img = ctx.images[l.id]
          if (!img) throw new ArtifactRenderRefused(`"${l.name}" has no image to print.`)
          if (l.role === "photo") {
            const problem = imageRightsProblem({ rights: l.rights ? { basis: l.rights.basis, holder: l.rights.holder, credit: l.rights.credit ?? null, licenseRef: l.rights.licenseRef ?? null } : null, caption: l.name })
            if (problem) throw new ArtifactRenderRefused(`Unlicensed image refused: ${problem}.`)
            credits.push(`${l.name}: ${l.rights!.credit ?? `© ${l.rights!.holder}`} (${l.rights!.basis.replace(/_/g, " ")}${l.rights!.licenseRef ? `, ${l.rights!.licenseRef}` : ""})`)
          }
          const key = `${l.id}`
          const emb = embedded.get(key) ?? (img.kind === "png" ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes))
          embedded.set(key, emb)
          const r = imageRect(l, img.width, img.height)
          const clipOps = l.mask === "circle"
            ? (() => { const cx = X(l.x + l.w / 2), cy = Y(l.y + l.h / 2), rr = Math.min(l.w, l.h) / 2, c = rr * 0.5523; return [moveTo(cx - rr, cy), appendBezierCurve(cx - rr, cy + c, cx - c, cy + rr, cx, cy + rr), appendBezierCurve(cx + c, cy + rr, cx + rr, cy + c, cx + rr, cy), appendBezierCurve(cx + rr, cy - c, cx + c, cy - rr, cx, cy - rr), appendBezierCurve(cx - c, cy - rr, cx - rr, cy - c, cx - rr, cy), closePath()] })()
            : l.mask && l.mask !== "rect" && (IMAGE_MASKS as readonly string[]).includes(l.mask) ? pathOps(maskOutline(l), X, Y)
            : [rectangle(X(l.x), Y(l.y + l.h), l.w, l.h)]
          page.pushOperators(pushGraphicsState(), ...clipOps, clip(), endPath())
          page.drawImage(emb, { x: X(r.x), y: Y(r.y + r.h), width: r.w, height: r.h })
          page.pushOperators(popGraphicsState())
          break
        }
        case "qr": {
          if (!l.scanUrl) throw new ArtifactRenderRefused(`"${l.name}" has no QR code placed.`)
          const side = Math.min(l.w, l.h)
          drawQr(k, page, l.scanUrl, X(l.x), Y(l.y + side), side)
          break
        }
        case "imprint": {
          const color = col(resolveColor(l.color, ctx.brand)) ?? rgb(0, 0, 0)
          page.drawSvgPath(ehoMarkPath(0, 0, l.fontSize * 1.8), { x: X(l.x), y: Y(l.y), color })
          for (const ln of imprintLines(l, ctx.brand)) if (ln.text) text(k, page, ln.text, X(ln.x), Y(ln.baseline), ln.size, { color })
          break
        }
      }
      if (wrapped) page.pushOperators(popGraphicsState())
    }
    void pi
  }
  return finish(k, { title: doc.title, author: ctx.brand.agentName ?? ctx.brand.displayName, subject: DESIGN_ARTIFACT_TYPES[doc.artifactType].label, keywords: ["design-studio", doc.artifactType, doc.template?.id ?? "custom"], createdAt: ctx.createdAt ?? null }, { name: doc.size, width: W, height: H }, doc.pages.map((p, i) => ({ title: p.name, page: i + 1 })), credits)
}

/** THE PNG of one page: the same SVG the editor draws (images inlined as data), rasterised by sharp. Print pieces at 150 dpi
 *  trim size; screen pieces at their native pixels.
 *
 *  @proofSeam scripts/wave159-s-guard.ts rasterises fixture designs through it and decodes the bytes; the production caller is the export door below in this file. */
export async function renderDesignPng(doc: DesignDocument, pageIndex: number, ctx: DesignRenderContext): Promise<{ bytes: Uint8Array; width: number; height: number; sha256: string }> {
  const size = DESIGN_SIZES[doc.size]
  const pixelWidth = size.print ? Math.round((size.width / 72) * 150) : size.width
  const images: Record<string, { href: string; width: number; height: number }> = {}
  for (const [id, img] of Object.entries(ctx.images)) images[id] = { href: `data:image/${img.kind === "png" ? "png" : "jpeg"};base64,${Buffer.from(img.bytes).toString("base64")}`, width: img.width, height: img.height }
  // ZT2: display-face lines are drawn as the embedded font's own outlines (the raster never depends on the server's fonts)
  let outline: ((text: string, size: number, x: number, baseline: number, tracking?: number) => string | null) | null = null
  if (usesDisplayFace(doc)) {
    const { loadDisplayFont, trueTypeOutliner, ArtifactRenderRefused } = await import("@/lib/documents/artifact-pdf")
    const bytes = ctx.displayFont !== undefined ? ctx.displayFont : await loadDisplayFont()
    outline = bytes ? trueTypeOutliner(bytes) : null
    if (!outline) throw new ArtifactRenderRefused("The display typeface file could not be read, so this design's headlines cannot be drawn as they were measured.")
  }
  const svg = pageSvg(doc, pageIndex, { brand: ctx.brand, listing: ctx.listing, facts: ctx.facts ?? null, images, mode: "export", outline }, { pixelWidth })
  const sharp = (await import("sharp")).default
  const out = await sharp(Buffer.from(svg)).png().toBuffer({ resolveWithObject: true })
  const { createHash } = await import("node:crypto")
  return { bytes: new Uint8Array(out.data), width: out.info.width, height: out.info.height, sha256: createHash("sha256").update(out.data).digest("hex") }
}

/** EXPORT the SAVED design: PDF (every page, print bleed) or PNG (one page). The client must be on the stored revision (the
 *  editor saves first) — an export never carries an edit that did not persist. Stored, recorded on the row, ledgered. */
export async function exportDesign(actor: DesignActor, input: { id: string; format: "pdf" | "png"; pageIndex?: number; expectRevision: number }, deps: DesignDeps): Promise<{ ok: true; format: "pdf" | "png"; bytes: Uint8Array; sha256: string; fileName: string; mime: string; revision: number; pageCount: number; warnings: string[]; ref: string } | Fail> {
  const o = await openDesignRow(actor, input?.id, deps, "read")
  if (!o.ok) return o
  const format = input?.format === "png" ? "png" : input?.format === "pdf" ? "pdf" : null
  if (!format) return { ok: false, error: "Export as PDF or PNG." }
  const d = designOf(o.row)!
  const revision = Number(d.revision ?? 0)
  if (Number(input.expectRevision) !== revision) return { ok: false, conflict: true, error: `Your latest edit is not saved yet (saved revision ${revision}, editor at ${Number(input.expectRevision)}). Save, then export — an export only ever carries a saved edit.` }
  const prep = await prepareExport(actor, o.row, deps, format)
  if (!prep.ok) return prep
  const doc = prep.doc
  const now = deps.now ?? new Date()
  const run = async (): Promise<{ ok: true; format: "pdf" | "png"; bytes: Uint8Array; sha256: string; fileName: string; mime: string; revision: number; pageCount: number; warnings: string[]; ref: string } | Fail> => {
    let bytes: Uint8Array, sha256: string, pageCount: number
    const pageIndex = Math.max(0, Math.min(doc.pages.length - 1, Number(input.pageIndex ?? 0) || 0))
    try {
      if (format === "pdf") {
        const r = await renderDesignPdf(doc, { ...prep.ctx, createdAt: now })
        const { verifyPdfBytes } = await import("@/lib/documents/artifact-pdf")
        const ev = await verifyPdfBytes(r.bytes, { pageCount: r.pageCount, sha256: r.sha256 })
        if (!ev.ok) return { ok: false, error: `The PDF did not verify: ${ev.problems.join("; ")}` }
        if (DESIGN_SIZES[doc.size].print && !r.fontsEmbedded) prep.warnings.push("The print font could not be embedded — this file is a screen proof, not print-ready.")
        bytes = r.bytes; sha256 = r.sha256; pageCount = r.pageCount
      } else {
        const r = await renderDesignPng(doc, pageIndex, prep.ctx)
        bytes = r.bytes; sha256 = r.sha256; pageCount = 1
      }
    } catch (e) {
      return { ok: false, error: `The ${format.toUpperCase()} could not be produced: ${(e as Error)?.message ?? String(e)}` }
    }
    const ext = format === "pdf" ? "pdf" : "png", mime = format === "pdf" ? "application/pdf" : "image/png"
    const path = `client-docs/${actor.brokerageId}/designs/${input.id}/r${revision}${format === "png" ? `-p${pageIndex + 1}` : ""}-${sha256.slice(0, 12)}.${ext}`
    let ref: string
    try { ref = await (deps.host ?? defaultHost)(deps.client, path, bytes, mime) } catch (e) { return { ok: false, error: `The file was produced but could not be stored: ${(e as Error)?.message ?? String(e)}` } }
    const receipt = { format, revision, page: format === "png" ? pageIndex + 1 : null, sha256, byte_size: bytes.length, page_count: pageCount, at: now.toISOString(), by: actor.userId, ref, bucket: DESIGN_EXPORT_BUCKET, path }
    // the receipt is appended to the receipts AS STORED when it is written (an autosave may have landed while this rendered)
    const f = await patchDesign(actor, input.id, o.row, (fresh) => ({ patch: { exports: [...((fresh.exports ?? []) as Row[]), receipt].slice(-MAX_EXPORTS) } }), deps)
    if (f) return f
    const safe = doc.title.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "design"
    return { ok: true, format, bytes, sha256, fileName: `${safe}-r${revision}${format === "png" ? `-page${pageIndex + 1}` : ""}.${ext}`, mime, revision, pageCount, warnings: prep.warnings, ref }
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger(
    { brokerageId: actor.brokerageId, action: "marketing.design.export", actor: { type: "user", userId: actor.userId }, subject: { type: "marketing_assets", id: input.id }, reasonCode: "HUMAN_REQUESTED", reasonDetail: `${format} of ${doc.artifactType} revision ${revision}`, riskClass: "LOW_RISK_WRITE", systemSource: "design_studio", detail: { format, revision, artifact_type: doc.artifactType } } as never,
    run,
    { settle: (r) => (r.ok ? { status: "executed", outcome: `design_${r.format}_exported`, providerRef: r.ref } : { status: "failed", outcome: "refused", error: r.error }) as never, replay: (claim) => refusedByLedger({ kind: claim.kind, error: (claim as { error?: string }).error }) },
    { client: deps.client as never, now },
  )
}

// ─── vendor editors ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The vendor-editor flag. OFF unless the platform sets it — and even ON, no vendor is contracted, so the gate still refuses. */
export const DESIGN_VENDOR_EDITOR_FLAG = "DESIGN_STUDIO_VENDOR_EDITOR" as const
/** PURE — may a vendor editor (Xara / Canva) open? Never with the flag off; with it on, only a vendor whose contract and
 *  server-side credential are recorded (none is). No vendor key exists in code and nothing reaches the browser.
 *
 *  @proofSeam scripts/wave159-s-guard.ts asserts the refusal (0 calls) with the flag off and on; the production caller is the studio's capability read above in this file. */
export function vendorEditorGate(vendor: string, env: Record<string, string | undefined>): { ok: false; error: string; calls: 0 } {
  if (env[DESIGN_VENDOR_EDITOR_FLAG] !== "on") return { ok: false, error: "Editing in an outside designer is turned off. The Design Studio is the editor.", calls: 0 }
  return { ok: false, error: `${String(vendor).slice(0, 20)} is not contracted: rights, price and a server-side credential are unverified (see the design studio scorecard). Nothing was sent.`, calls: 0 }
}
