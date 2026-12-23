/**
 * lib/documents/artifact-producer.ts — THE BOOK / PRESENTATION ARTIFACT: stored once, stated from evidence (wave 157, lane 157D).
 *
 * ONE REGISTRY, NOT A NEW TABLE. Every artifact lands in `generated_documents` — the document library every client PDF already
 * records into (lib/documents/client-document-producer.ts), the table the Content and Channel Command Center already indexes
 * (lib/marketing/content-catalog.ts) and the session-gated open door already serves (lib/storage/signed-doc-url.ts
 * DOCUMENT_DOOR_KINDS "generated_document"). One row per VERSION. `document_type` is `book_edition` or `presentation_deck`
 * (the column carries no CHECK); `metadata.artifact` is the record below — producer + version, sha256, page count, byte size,
 * page size, embedded fonts, privacy class, sources and image rights, the principal agent and who prepared it, the approval
 * (bound to the checksum) and every delivery receipt. `blob_url` holds the `docref://documents/...` REFERENCE (sign on read —
 * never a public or long-lived signed URL).
 *
 * THE STATES ARE READ FROM EVIDENCE (artifactStateOf), never from a status column a button sets:
 *   draft              no verified bytes on file
 *   render_failed      the renderer threw or the bytes did not re-open as a PDF — NO row is written, the ledger row says failed
 *   rendered_verified  the bytes were re-opened, counted and hashed (verifyPdfBytes) and stored; the record's sha256 = theirs
 *   approved           an approval whose sha256 AND version equal the record's (a new version is never covered by an old one)
 *   delivered          approved + at least one delivery receipt for THIS sha256 (recordArtifactDelivery, or a lead-magnet
 *                      promise delivered with this document — lib/lead-magnets/promised-deliverables.ts)
 *
 * PRIVACY. Every artifact is stored in GENERATED_DOCUMENT_BUCKET (`documents`, document-class: signed on read, session-gated).
 * A `private_client` artifact (a CMA deck for a named seller) can never be delivered through a public channel (lead magnet /
 * web) — refused at the door. Nothing here can write to a PUBLIC_MEDIA_BUCKETS bucket: the bucket is a constant, asserted
 * document-class before every upload.
 *
 * WHO. Tenant from the caller (the session upstream — never a body). Preparing, approving and sending for an agent all go
 * through authorizeArtifactActor: the principal agent themselves, or a seat the EXISTING marketing approval rule admits over that
 * agent's work (lib/kernel/approval-authority.ts decideMarketingApproval — team lead, in-scope brokerage admin roster, assigned
 * compliance), or (prepare / send only) lane 157B's agent grant, decided by THE scope resolver resolveAgentMarketingGrant
 * (kinds "book" / "presentation"). The record keeps principal, preparer, grant reference and version (record.delegation); the
 * preparer never approves their own piece; a draft prepared under a grant is re-checked against THAT grant at approval and at
 * delivery and is HELD once the grant is revoked, expired or out of scope. A brokerage- or team-wide delegation never lets
 * someone put words in one agent's mouth.
 *
 * Not "server-only": every collaborator is a seam (client, host, authorize, now) so scripts/wave157-d-guard.ts drives it in memory
 * with real PDF bytes. Never throws.
 */
import { verifyPdfBytes, ARTIFACT_PDF_PRODUCER, ARTIFACT_PDF_PRODUCER_VERSION, type RenderedArtifactPdf } from "./artifact-pdf"
import { GENERATED_DOCUMENT_BUCKET, isDocumentClassBucket } from "@/lib/storage/document-buckets"
import { toDocumentRef, isPrivateMeetingCopy } from "@/lib/storage/signed-doc-url"

type Db = { from: (t: string) => any; storage?: any }

// The pre-listing meeting kit's pieces (wave 157, lane 157M.2 — lib/listing-presentation/meeting-kit.ts MEETING_KIT_KIND) are
// stored in this same registry under their own document types; each is private_client.
// WAVE 159 (159D, OC-30): the seller's seven printed box-kit pieces are ONE kind (the piece is on detail.piece) and the buyer
// consultation's printable pack is its own kind — both private client material, produced through this same door.
export const ARTIFACT_KINDS = ["book_edition", "presentation_deck", "seller_cma_report", "seller_net_sheet", "listing_marketing_plan", "listing_intake_packet", "leave_behind_booklet", "meeting_print_pack", "seller_box_kit_piece", "buyer_consultation_pack"] as const
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number]
export const ARTIFACT_PRIVACY_CLASSES = ["public_marketing", "private_client"] as const
export type ArtifactPrivacyClass = (typeof ARTIFACT_PRIVACY_CLASSES)[number]
export const ARTIFACT_STATES = ["draft", "render_failed", "rendered_verified", "approved", "delivered"] as const
export type ArtifactState = (typeof ARTIFACT_STATES)[number]
/** Where an approved artifact can go. Each is a SEPARATE outbound act with its own receipt — the artifact is not the channel. */
export const ARTIFACT_DELIVERY_CHANNELS = ["email", "portal", "lead_magnet", "web", "direct_mail", "presented_in_person"] as const
type ArtifactDeliveryChannel = (typeof ARTIFACT_DELIVERY_CHANNELS)[number]
/** Channels that put the file where anyone can reach it — never for private client material. */
export const PUBLIC_DELIVERY_CHANNELS: ReadonlySet<string> = new Set(["lead_magnet", "web"])
/** The one bucket artifacts are stored in (document-class; asserted before every upload). */
export const ARTIFACT_STORAGE_BUCKET = GENERATED_DOCUMENT_BUCKET

/** One delivery: the channel, the REAL receipt (provider message id / the signed-door read / the mail order id), the recipient
 *  (contact / lead / address key), and the bytes delivered. Idempotent per sha256 + recipient + channel. */
export interface ArtifactDelivery { channel: string; at: string; receipt: string; recipient: string; by: string | null; door: string; sha256: string; source: "recorded" | "lead_magnet_promise" }

export interface ArtifactRecord {
  kind: ArtifactKind
  title: string
  producer: string
  producer_version: string
  version: number
  source: { table: string; id: string }
  sha256: string
  page_count: number
  byte_size: number
  page_size: { name: string; width: number; height: number }
  fonts_embedded: boolean
  /** Print-ready = verified bytes with every font embedded. */
  print_ready: boolean
  privacy_class: ArtifactPrivacyClass
  purpose: string
  audience: string
  principal_user_id: string
  prepared_by: string
  prepared_at: string
  storage: { bucket: string; path: string; ref: string }
  rights: { sources: string[]; images: string[]; refused: string[] }
  verification: { ok: boolean; page_count: number; sha256: string; byte_size: number; at: string; problems: string[] }
  approval: { by: string; at: string; sha256: string; version: number; basis: string } | null
  deliveries: ArtifactDelivery[]
  qr: { qr_code_id: string; slug: string; scan_url: string; target_url: string } | null
  toc: Array<{ title: string; page: number }>
  superseded_by: string | null
  /** Prepared on the principal's behalf under a 157B grant: principal, preparer, grant reference and the version prepared. */
  delegation: { grant_id: string; membership_id: string; principal_user_id: string; preparer_user_id: string; version: number } | null
  detail: Record<string, unknown>
  /** WAVE 159 (159D, OC-30): which of SEVERAL files of one kind for one source this is (the box kit's seven pieces share the kind
   *  and the presentation). Versions are counted — and superseded — within (kind, source, version_key); absent = the one file. */
  version_key?: string | null
}

/** PURE: the state the evidence supports — and whether an approval on file no longer covers what is on file. @proofSeam */
export function artifactStateOf(rec: ArtifactRecord | null | undefined, external: ArtifactDelivery[] = []): { state: ArtifactState; staleApproval: boolean; superseded: boolean; reason: string } {
  if (!rec) return { state: "draft", staleApproval: false, superseded: false, reason: "nothing has been rendered" }
  const verified = !!rec.verification?.ok && rec.verification.sha256 === rec.sha256 && rec.page_count > 0 && rec.verification.page_count === rec.page_count && !!rec.storage?.ref
  const superseded = !!rec.superseded_by
  if (!verified) return { state: "draft", staleApproval: false, superseded, reason: "no verified bytes on file" }
  const current = !!rec.approval && rec.approval.sha256 === rec.sha256 && rec.approval.version === rec.version
  const staleApproval = !!rec.approval && !current
  if (!current) return { state: "rendered_verified", staleApproval, superseded, reason: staleApproval ? "the approval on file was given to different bytes — approve this version" : "rendered and verified; awaiting approval" }
  const delivered = [...(rec.deliveries ?? []), ...external].filter((d) => d.sha256 === rec.sha256)
  if (delivered.length) return { state: "delivered", staleApproval: false, superseded, reason: `${delivered.length} delivery receipt(s)` }
  return { state: "approved", staleApproval: false, superseded, reason: "approved; not yet delivered" }
}

// ─── Authority ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ArtifactAuthorityQuery {
  brokerageId: string
  actorUserId: string
  actorUserType: string | null
  /** users.id of the agent the piece speaks for. */
  principalUserId: string
  contactId?: string | null
  /** prepare / approve / send (a delivery by a person) — send is a SEPARATE authorization, never implied by prepare (D16). */
  purpose: "prepare" | "approve" | "send"
  /** The grant vocabulary's kind (lib/kernel/approval-authority.ts AGENT_GRANT_DOCUMENT_KINDS). */
  kind: "book" | "presentation" | "meeting_kit"
  /** Pin ONE grant (a draft re-checks the grant it was prepared under — a new grant never silently adopts old work). */
  grantId?: string | null
  now?: Date
}
export type ArtifactAuthority = { ok: true; basis: string; grant: { grantId: string; membershipId: string } | null } | { ok: false; reason: string }
export type ArtifactAuthorizer = (svc: Db, q: ArtifactAuthorityQuery) => Promise<ArtifactAuthority>

/** The grant vocabulary's kind for an artifact kind. */
export const ARTIFACT_GRANT_KIND: Record<ArtifactKind, "book" | "presentation" | "meeting_kit"> = {
  book_edition: "book", presentation_deck: "presentation",
  // The meeting kit's pieces (lane 157M.2) — one grant kind for the kit; the kit's slide deck stays `presentation`.
  seller_cma_report: "meeting_kit", seller_net_sheet: "meeting_kit", listing_marketing_plan: "meeting_kit", listing_intake_packet: "meeting_kit", leave_behind_booklet: "meeting_kit", meeting_print_pack: "meeting_kit",
  // WAVE 159 (159D): the box kit's pieces are the seller's private pre-listing material (the kit's grant); the buyer's pack is a
  // presentation for the buyer.
  seller_box_kit_piece: "meeting_kit", buyer_consultation_pack: "presentation",
}

/**
 * DEFAULT — ONE SCOPE RESOLVER (owner law: one canonical path). The principal acts for themself. Otherwise:
 *   · the EXISTING marketing approval rule over the principal's work (decideMarketingApproval, content_brand: their team lead,
 *     an in-scope brokerage admin roster seat, the assigned compliance officer) — for prepare, approve and send;
 *   · for prepare / send ONLY, lane 157B's agent grant (resolveAgentMarketingGrant — it re-reads the staff seat, the agent, the
 *     membership, revocation, dates, op, kind and scope every time and fails closed). A grant NEVER confers approval.
 * Fail closed: an unreadable fact refuses.
 */
export const authorizeArtifactActor: ArtifactAuthorizer = async (svc, q) => {
  if (!q.actorUserId || !q.brokerageId || !q.principalUserId) return { ok: false, reason: "No signed-in person, workspace or agent — nothing can be prepared or approved." }
  if (q.actorUserId === q.principalUserId) return { ok: true, basis: "the principal agent", grant: null }
  try {
    const { loadMarketingApproverFacts, decideMarketingApproval, resolveAgentMarketingGrant } = await import("@/lib/kernel/approval-authority")
    // A draft prepared under a grant is re-checked against THAT grant only (no role fallback can launder a revoked grant).
    if (!q.grantId) {
      const facts = await loadMarketingApproverFacts(svc as never, { userId: q.actorUserId, brokerageId: q.brokerageId, userType: q.actorUserType })
      if (facts.refusal) return { ok: false, reason: facts.refusal }
      // The principal's scope — read here (generated_documents is not one of approval-authority's artifact tables).
      const [ag, us] = await Promise.all([
        svc.from("agents").select("id").eq("user_id", q.principalUserId).eq("brokerage_id", q.brokerageId).maybeSingle(),
        svc.from("users").select("location_id").eq("id", q.principalUserId).eq("brokerage_id", q.brokerageId).maybeSingle(),
      ])
      if (ag.error || us.error) return { ok: false, reason: "The agent's office and team could not be read — nothing is authorized until they can." }
      if (!us.data) return { ok: false, reason: "That agent is not in your workspace." }
      let ownerTeamIds: string[] = []
      const agentId = (ag.data as { id?: string } | null)?.id ?? null
      if (agentId) {
        const tm = await svc.from("team_members").select("team_id").eq("agent_id", agentId).eq("brokerage_id", q.brokerageId).eq("is_active", true)
        if (tm.error) return { ok: false, reason: "The agent's team could not be read — nothing is authorized until it can." }
        ownerTeamIds = ((tm.data ?? []) as Array<{ team_id: string | null }>).map((t) => t.team_id).filter((x): x is string => !!x)
      }
      const d = decideMarketingApproval(facts, {
        brokerageId: q.brokerageId, ownerUserId: q.principalUserId, teamId: null, ownerLocationId: (us.data as { location_id?: string | null }).location_id ?? null,
        ownerTeamIds, actsFor: null, contactId: q.contactId ?? null, transactionId: null,
      }, "content_brand")
      if (d.ok) return { ok: true, basis: d.basis.join(", "), grant: null }
      if (q.purpose === "approve") return { ok: false, reason: d.reason }
    }
    if (q.purpose === "approve") return { ok: false, reason: "A delegated grant lets staff prepare an agent's piece, never approve it — the agent (or their reviewers) approve." }
    const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: q.brokerageId, staffUserId: q.actorUserId, principalUserId: q.principalUserId, op: q.purpose, kind: q.kind, grantId: q.grantId ?? null, now: q.now })
    if (g.ok) return { ok: true, basis: `delegated grant ${g.grant.grantId} (${q.purpose})`, grant: { grantId: g.grant.grantId, membershipId: g.grant.membershipId } }
    return { ok: false, reason: q.purpose === "prepare" ? `You can't prepare this agent's ${q.kind}: ${g.reason}.` : `You can't send this agent's ${q.kind}: ${g.reason}.` }
  } catch (e) {
    return { ok: false, reason: `Authority could not be checked (${(e as Error)?.message ?? String(e)}) — nothing is authorized.` }
  }
}

// ─── Produce ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ProduceArtifactArgs {
  brokerageId: string
  kind: ArtifactKind
  title: string
  source: { table: string; id: string }
  privacyClass: ArtifactPrivacyClass
  principalUserId: string
  /** agents.id of the principal — generated_documents.agent_id is the library's scope predicate. */
  principalAgentId: string | null
  preparedBy: string
  contactId?: string | null
  listingId?: string | null
  purpose: string
  audience: string
  rights: { sources: string[]; refused?: string[] }
  qr?: ArtifactRecord["qr"]
  detail?: Record<string, unknown>
  /** Prepared under a 157B grant (authorizeArtifactActor's `grant`): recorded with principal, preparer and the version. */
  delegation?: { grantId: string; membershipId: string } | null
  /**
   * Prepared AUTONOMOUSLY by a registered manager (wave 157, lane 157M.2 — the meeting kit at the listing-appointment
   * checkpoint), not by a person: the record's preparer reads `manager:<key>` and the ledger row's actor is that manager, so no
   * person is named who did not act. `preparedBy` is ignored when this is set. Approval stays a person's (the principal's).
   */
  preparedByManager?: "listing_concierge" | "shopping_agent" | null
  /** WAVE 159 (159D, OC-30): one version line per (kind, source, versionKey) — set when one source has several files of one kind
   *  (the box kit's seven pieces), so piece two never supersedes piece one. Omitted = the single file of that kind and source. */
  versionKey?: string | null
  render: () => Promise<RenderedArtifactPdf>
}

export interface ProduceArtifactDeps {
  client?: Db
  now?: Date
  /** Upload the bytes to (bucket, path); returns the stored reference. Default: hostRenderedMedia into ARTIFACT_STORAGE_BUCKET.
   *  `contentType` is the preview image's ("image/png"); omitted = the PDF. */
  host?: (svc: Db, bucket: string, path: string, bytes: Uint8Array, contentType?: string) => Promise<string>
  /** The preview image's rasterizer (SVG → PNG). Default: sharp, imported at the call. A throw = no preview, said on the record. */
  rasterize?: (svg: string) => Promise<{ png: Uint8Array; width: number; height: number }>
}

export type ProduceArtifactResult =
  | { ok: true; documentId: string; record: ArtifactRecord; state: ArtifactState; reused: boolean }
  | { ok: false; state: "render_failed" | "refused"; error: string }

const defaultHost: NonNullable<ProduceArtifactDeps["host"]> = async (svc, bucket, path, bytes, contentType) => {
  // The default host stores to the ONE document-class bucket and NAMES it at the call — not a pass-through of its argument —
  // so where these bytes go can be read from the source (scripts/public-bucket-egress-guard.ts fails closed on a bucket it
  // cannot resolve, and was right to: a variable here could carry a public-media bucket). Any other bucket is refused.
  if (bucket !== GENERATED_DOCUMENT_BUCKET) throw new Error("the artifact host serves only the generated-documents bucket")
  // Two kinds of bytes only: the PDF, and its preview image (wave 159 round QZ, lane QV — Z17).
  const type = contentType === "image/png" ? "image/png" : "application/pdf"
  const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
  return hostRenderedMedia(svc, path, Buffer.from(bytes), type, GENERATED_DOCUMENT_BUCKET)
}

// ─── THE PREVIEW IMAGE (wave 159 round QZ, lane QV — Z17 "actual thumbnails and links work") ────────────────────────────────
// ZD2 gave every channel variant a `detail.thumbnail_ref` to read, and NOTHING wrote one (only two guard fixtures did), so every
// email and portal variant went out with no picture. The producer now writes it, beside the PDF, at the moment the version is
// made: a PNG preview CARD drawn from the version's own record — its title, what it is, its page count and paper size — in the
// TENANT's name and brand color (brokerages.name / primary_color). It is a card, not a raster of page one: this runtime has no
// PDF rasterizer (sharp reads SVG, never PDF), so the preview is labeled `source: "preview_card"` and the email says "a
// preview", never "the first page". The card carries no figure from the file — a seller's private numbers cannot ride it.
// The preview is pinned to the bytes it describes (`of_sha256`), so a stale preview is never shown beside a newer file
// (artifactChannelVariantsFor), and it opens through the SAME door as the file, under the file's own rule
// (lib/storage/signed-doc-url.ts DOCUMENT_DOOR_KINDS locates the row by `metadata->artifact->detail->>thumbnail_ref`). A
// preview that cannot be drawn or stored never fails the file: the record says why (`thumbnail_unavailable`).

/** The preview card's pixel size — a 1.91:1 share card, the size email clients and link previews show whole. */
const ARTIFACT_PREVIEW_SIZE = { width: 1200, height: 630 } as const

const PREVIEW_KIND_LABEL: Record<ArtifactKind, string> = {
  book_edition: "Book", presentation_deck: "Presentation", seller_cma_report: "Market analysis", seller_net_sheet: "Net sheet",
  listing_marketing_plan: "Marketing plan", listing_intake_packet: "Intake packet", leave_behind_booklet: "Leave-behind booklet",
  meeting_print_pack: "Meeting print pack", seller_box_kit_piece: "Seller kit piece", buyer_consultation_pack: "Buyer consultation pack",
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** PURE. Greedy word wrap by an average glyph width — at most `maxLines`, the last line ellipsized when the title runs on. */
function wrapPreviewTitle(title: string, maxChars: number, maxLines: number): string[] {
  const words = title.replace(/\s+/g, " ").trim().split(" ").filter(Boolean)
  const lines: string[] = []
  let cur = ""
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length <= maxChars || !cur) { cur = next; continue }
    lines.push(cur); cur = w
    if (lines.length === maxLines) break
  }
  if (lines.length < maxLines && cur) lines.push(cur)
  const used = lines.join(" ").split(" ").length
  if (used < words.length && lines.length) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:!?]?$/, "")}…`
  return lines.map((l) => (l.length > maxChars + 6 ? `${l.slice(0, maxChars + 5)}…` : l))
}

/** PURE. The preview card as SVG — the version's own record, the tenant's name and color, nothing else. */
function artifactPreviewSvg(p: { title: string; kind: ArtifactKind; pageCount: number; pageSize: string; version: number; brandName: string | null; brandColor: string | null }): string {
  const { width: W, height: H } = ARTIFACT_PREVIEW_SIZE
  const accent = /^#[0-9a-f]{6}$/i.test(String(p.brandColor ?? "")) ? String(p.brandColor) : "#1f2937"
  const lines = wrapPreviewTitle(p.title || "Document", 30, 3)
  const meta = `${PREVIEW_KIND_LABEL[p.kind] ?? "Document"} · ${p.pageCount} ${p.pageCount === 1 ? "page" : "pages"}${p.pageSize ? ` · ${p.pageSize}` : ""} · version ${p.version}`
  const text = (x: number, y: number, size: number, fill: string, s: string, weight = 400, anchor: "start" | "middle" = "start") => `<text x="${x}" y="${y}" font-family="Inter, DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}"${anchor === "middle" ? ` text-anchor="middle"` : ""}>${xmlEsc(s)}</text>`
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect width="${W}" height="${H}" fill="#f8fafc"/>`,
    `<rect width="24" height="${H}" fill="${accent}"/>`,
    // the document itself, as a page on the card
    `<rect x="${W - 330}" y="70" width="250" height="324" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>`,
    `<rect x="${W - 330}" y="70" width="250" height="56" rx="6" fill="${accent}"/>`,
    ...[160, 190, 220, 250, 280, 310, 340].map((y, i) => `<rect x="${W - 306}" y="${y}" width="${i % 3 === 2 ? 130 : 200}" height="10" rx="5" fill="#e2e8f0"/>`),
    ...lines.map((l, i) => text(80, 150 + i * 72, 60, "#0f172a", l, 700)),
    text(80, 150 + lines.length * 72 + 24, 28, "#475569", meta),
    p.brandName ? text(80, H - 70, 30, accent, p.brandName, 600) : "",
    // Under the page, centered on it — it fits the page's 250 px at any title length (one line ran past the card's edge).
    text(W - 205, 432, 20, "#64748b", "A preview of the file", 400, "middle"),
    text(W - 205, 460, 20, "#64748b", "Open the link for all of it", 400, "middle"),
    `</svg>`,
  ].join("")
}

const defaultRasterize: NonNullable<ProduceArtifactDeps["rasterize"]> = async (svg) => {
  const sharp = (await import("sharp")).default
  const out = await sharp(Buffer.from(svg)).png().toBuffer({ resolveWithObject: true })
  return { png: new Uint8Array(out.data), width: out.info.width, height: out.info.height }
}

/** What the record says about its preview: the stored image and the bytes it describes, or why there is none. */
interface ArtifactPreviewFacts { ref: string; sha256: string; width: number; height: number; bytes: number; source: "preview_card" | "first_page"; of_sha256: string }

/**
 * Draw, verify and store ONE version's preview card (document-class bucket, beside its PDF). Never throws; never fails the file —
 * a preview that cannot be made answers { ok: false, reason } and the producer records the reason.
 */
async function writeArtifactPreview(svc: Db, a: { brokerageId: string; pdfPath: string; record: ArtifactRecord }, deps: ProduceArtifactDeps): Promise<{ ok: true; preview: ArtifactPreviewFacts; path: string } | { ok: false; reason: string }> {
  try {
    // The tenant's name and color — tenant documents use the tenant's brand. A refused read is SAID (no brand on the card), never a guess.
    const { data: b, error: bErr } = await svc.from("brokerages").select("name, primary_color").eq("id", a.brokerageId).maybeSingle()
    if (bErr) console.error(`[artifact-producer] the brand for the preview could not be read: ${bErr.message} — the card is drawn without it`)
    const brand = (bErr ? null : b) as { name?: string | null; primary_color?: string | null } | null
    const svg = artifactPreviewSvg({ title: a.record.title, kind: a.record.kind, pageCount: a.record.page_count, pageSize: a.record.page_size?.name ?? "", version: a.record.version, brandName: brand?.name ?? null, brandColor: brand?.primary_color ?? null })
    const img = await (deps.rasterize ?? defaultRasterize)(svg)
    const png = img.png
    const isPng = png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47
    if (!isPng) return { ok: false, reason: "the preview did not rasterize to a PNG" }
    const { createHash } = await import("node:crypto")
    const sha = createHash("sha256").update(png).digest("hex")
    const path = a.pdfPath.replace(/\.pdf$/i, ".preview.png")
    let ref = await (deps.host ?? defaultHost)(svc, ARTIFACT_STORAGE_BUCKET, path, png, "image/png")
    if (!ref) ref = toDocumentRef(ARTIFACT_STORAGE_BUCKET, path)
    return { ok: true, path, preview: { ref, sha256: sha, width: img.width, height: img.height, bytes: png.length, source: "preview_card", of_sha256: a.record.sha256 } }
  } catch (e) {
    return { ok: false, reason: `the preview could not be made: ${(e as Error)?.message ?? String(e)}` }
  }
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}

const ROW_COLUMNS = "id, brokerage_id, agent_id, contact_id, listing_id, document_type, blob_url, file_name, file_size, metadata, created_at"

/** Every version of one source's artifact, newest first (tenant-pinned; a refused read is an error, never "none"). With
 *  `versionKey` (wave 159, 159D) only that file's line — one of several files of one kind for the source; omitted = every row. */
export async function readArtifactVersions(svc: Db, brokerageId: string, kind: ArtifactKind, sourceId: string, versionKey?: string | null): Promise<{ ok: true; rows: Array<{ id: string; record: ArtifactRecord; row: Record<string, any> }> } | { ok: false; error: string }> {
  const { data, error } = await svc.from("generated_documents").select(ROW_COLUMNS).eq("brokerage_id", brokerageId).eq("document_type", kind).eq("metadata->>source_id", sourceId).limit(200)
  if (error) return { ok: false, error: `the artifact's versions could not be read (${error.message})` }
  const rows = ((data ?? []) as Array<Record<string, any>>)
    .map((r) => ({ id: String(r.id), record: (r.metadata?.artifact ?? null) as ArtifactRecord | null, row: r }))
    .filter((r): r is { id: string; record: ArtifactRecord; row: Record<string, any> } => !!r.record && typeof r.record.version === "number")
    .filter((r) => versionKey === undefined || (r.record.version_key ?? null) === versionKey)
    .sort((a, b) => b.record.version - a.record.version)
  return { ok: true, rows }
}

/**
 * Render → re-open and measure the bytes → store them (document-class bucket) → record ONE generated_documents row for this
 * version. The same bytes as the newest version are not stored twice (the existing row is returned, reused:true). A render that
 * throws or whose bytes do not re-open writes NOTHING and returns render_failed; the ledger row records the failure.
 */
export async function produceArtifact(args: ProduceArtifactArgs, deps: ProduceArtifactDeps = {}): Promise<ProduceArtifactResult> {
  if (args.preparedByManager) args = { ...args, preparedBy: `manager:${args.preparedByManager}`, delegation: null }
  if (!args.brokerageId || !args.source?.id || !args.principalUserId || !args.preparedBy) return { ok: false, state: "refused", error: "Missing workspace, source, agent or preparer." }
  if (!(ARTIFACT_KINDS as readonly string[]).includes(args.kind)) return { ok: false, state: "refused", error: `Unknown artifact kind '${args.kind}'.` }
  if (!(ARTIFACT_PRIVACY_CLASSES as readonly string[]).includes(args.privacyClass)) return { ok: false, state: "refused", error: "Every artifact needs a privacy class." }
  if (!isDocumentClassBucket(ARTIFACT_STORAGE_BUCKET)) return { ok: false, state: "refused", error: "The artifact bucket is not document-class — refusing to store." }
  const svc = await db(deps.client)
  const now = deps.now ?? new Date()
  type Out = ProduceArtifactResult
  const body = async (): Promise<Out> => {
    // 1 · RENDER (a throw is a failed render — the reason is kept, nothing is stored)
    let rendered: RenderedArtifactPdf
    try { rendered = await args.render() } catch (e) { return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) } }
    // 2 · VERIFY the bytes themselves (re-opened, counted, hashed) — never the renderer's say-so
    const evidence = await verifyPdfBytes(rendered.bytes, { pageCount: rendered.pageCount, sha256: rendered.sha256 })
    if (!evidence.ok) return { ok: false, state: "render_failed", error: `The rendered file did not verify: ${evidence.problems.join("; ")}` }
    // 3 · VERSION (same bytes as the newest version → that row, not a second copy)
    const prior = await readArtifactVersions(svc, args.brokerageId, args.kind, args.source.id, args.versionKey ? args.versionKey : undefined)
    if (!prior.ok) return { ok: false, state: "refused", error: prior.error }
    const newest = prior.rows[0] ?? null
    if (newest && newest.record.sha256 === evidence.sha256 && !newest.record.superseded_by) {
      return { ok: true, documentId: newest.id, record: newest.record, state: artifactStateOf(newest.record).state, reused: true }
    }
    const version = (newest?.record.version ?? 0) + 1
    // 4 · STORE (document-class bucket, docref reference — signed on read through the session door)
    const path = `client-docs/${args.brokerageId}/artifacts/${args.kind}/${args.source.id}/${args.versionKey ? `${args.versionKey}-` : ""}v${version}-${evidence.sha256.slice(0, 12)}.pdf`
    let ref: string
    try { ref = await (deps.host ?? defaultHost)(svc, ARTIFACT_STORAGE_BUCKET, path, rendered.bytes) } catch (e) { return { ok: false, state: "render_failed", error: `The file could not be stored: ${(e as Error)?.message ?? String(e)}` } }
    if (!ref) ref = toDocumentRef(ARTIFACT_STORAGE_BUCKET, path)
    const record: ArtifactRecord = {
      kind: args.kind, title: args.title, producer: rendered.producer || ARTIFACT_PDF_PRODUCER, producer_version: rendered.producerVersion || ARTIFACT_PDF_PRODUCER_VERSION,
      version, source: args.source, sha256: evidence.sha256, page_count: evidence.pageCount, byte_size: evidence.byteSize, page_size: rendered.pageSize,
      fonts_embedded: rendered.fontsEmbedded, print_ready: rendered.fontsEmbedded, privacy_class: args.privacyClass, purpose: args.purpose, audience: args.audience,
      principal_user_id: args.principalUserId, prepared_by: args.preparedBy, prepared_at: now.toISOString(),
      storage: { bucket: ARTIFACT_STORAGE_BUCKET, path, ref },
      rights: { sources: args.rights.sources ?? [], images: rendered.imageCredits ?? [], refused: args.rights.refused ?? [] },
      verification: { ok: true, page_count: evidence.pageCount, sha256: evidence.sha256, byte_size: evidence.byteSize, at: now.toISOString(), problems: [] },
      approval: null, deliveries: [], qr: args.qr ?? null, toc: rendered.toc ?? [], superseded_by: null, detail: args.detail ?? {},
      delegation: args.delegation ? { grant_id: args.delegation.grantId, membership_id: args.delegation.membershipId, principal_user_id: args.principalUserId, preparer_user_id: args.preparedBy, version } : null,
      ...(args.versionKey ? { version_key: args.versionKey } : {}),
    }
    // 4b · THE PREVIEW (Z17) — written beside the file before the row, so the row is born with it (no second write to race).
    //      The agent's private meeting copy is never sent by any channel, so it gets none.
    let previewPath: string | null = null
    if (!isPrivateMeetingCopy(record)) {
      const pv = await writeArtifactPreview(svc, { brokerageId: args.brokerageId, pdfPath: path, record }, deps)
      if (pv.ok) { previewPath = pv.path; record.detail = { ...record.detail, thumbnail_ref: pv.preview.ref, thumbnail: pv.preview } }
      else record.detail = { ...record.detail, thumbnail_unavailable: pv.reason }
    }
    const fileName = `${args.kind}-v${version}.pdf`
    const { data: ins, error: insErr } = await svc.from("generated_documents").insert({
      brokerage_id: args.brokerageId, agent_id: args.principalAgentId, contact_id: args.contactId ?? null, listing_id: args.listingId ?? null,
      document_type: args.kind, blob_url: ref, file_name: fileName, file_size: evidence.byteSize,
      metadata: { title: args.title, source_id: args.source.id, source_table: args.source.table, prepared_by: args.preparedBy, artifact: record },
    }).select("id").single()
    if (insErr || !ins) {
      // The bytes are stored but nothing records them: undo the object rather than leave an orphan nobody can find.
      try { await svc.storage?.from(ARTIFACT_STORAGE_BUCKET)?.remove?.(previewPath ? [path, previewPath] : [path]) } catch { /* the error below says why */ }
      return { ok: false, state: "refused", error: `The file was rendered but not recorded in the document library: ${insErr?.message ?? "no row"}` }
    }
    const documentId = String((ins as { id: string }).id)
    if (newest) {
      // The older version is SUPERSEDED (its approval never covers the new one; it is not delivered again).
      const prevMeta = { ...(newest.row.metadata ?? {}), artifact: { ...newest.record, superseded_by: documentId } }
      const { data: up, error: upErr } = await svc.from("generated_documents").update({ metadata: prevMeta }).eq("id", newest.id).eq("brokerage_id", args.brokerageId).select("id")
      if (upErr || (up ?? []).length !== 1) console.error(`[artifact-producer] version ${newest.record.version} was not marked superseded: ${upErr?.message ?? "matched no row"}`)
    }
    return { ok: true, documentId, record, state: artifactStateOf(record).state, reused: false }
  }
  try {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    return await withActionLedger<Out>(
      {
        brokerageId: args.brokerageId, action: "marketing.artifact.produce",
        actor: args.preparedByManager ? { type: "manager", managerKey: args.preparedByManager, userId: null } : { type: "user", userId: args.preparedBy },
        subject: { type: args.source.table, id: args.source.id }, reasonCode: args.preparedByManager ? "TRANSACTION_MILESTONE" : "HUMAN_REQUESTED",
        reasonDetail: `${args.kind} for ${args.purpose} (${args.privacyClass})`, riskClass: "LOW_RISK_WRITE", systemSource: "artifact_pdf",
        detail: { kind: args.kind, privacy_class: args.privacyClass, principal_user_id: args.principalUserId, purpose: args.purpose, audience: args.audience },
      },
      body,
      {
        settle: (r) => r.ok ? { status: "executed", outcome: r.reused ? "artifact_reused" : "artifact_rendered_verified", providerRef: r.documentId } : { status: "failed", outcome: r.state, error: r.error },
        replay: (claim) => ({ ok: false, state: "refused", error: `the ledger refused the render (${claim.kind})` }),
      },
      { client: svc as never, now },
    )
  } catch (e) {
    return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}

// ─── Read one ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function readOne(svc: Db, brokerageId: string, documentId: string): Promise<{ ok: true; row: Record<string, any>; record: ArtifactRecord } | { ok: false; error: string }> {
  const { data, error } = await svc.from("generated_documents").select(ROW_COLUMNS).eq("id", documentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The document could not be read (${error.message}).` }
  if (!data) return { ok: false, error: "That document is not in your workspace." }
  const rec = (data as Record<string, any>).metadata?.artifact as ArtifactRecord | undefined
  if (!rec || !(ARTIFACT_KINDS as readonly string[]).includes(rec.kind)) return { ok: false, error: "That document is not a book or presentation artifact." }
  return { ok: true, row: data as Record<string, any>, record: rec }
}

async function writeRecord(svc: Db, brokerageId: string, row: Record<string, any>, record: ArtifactRecord): Promise<string | null> {
  const { data, error } = await svc.from("generated_documents").update({ metadata: { ...(row.metadata ?? {}), artifact: record } }).eq("id", row.id).eq("brokerage_id", brokerageId).select("id")
  if (error) return `The document could not be updated (${error.message}).`
  if ((data ?? []).length !== 1) return "The document update matched no row in this workspace."
  return null
}

/** A delegate's draft is HELD once the delegate no longer holds the right to prepare for the principal. */
async function preparerStillAuthorized(svc: Db, brokerageId: string, rec: ArtifactRecord, row: Record<string, any>, authorize: ArtifactAuthorizer): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (rec.prepared_by === rec.principal_user_id) return { ok: true }
  // A registered manager's autonomous preparation carries no grant to lose; the principal's own approval covers it.
  if (/^manager:(listing_concierge|shopping_agent)$/.test(rec.prepared_by)) return { ok: true }
  const { data, error } = await svc.from("users").select("user_type").eq("id", rec.prepared_by).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, reason: "the preparer's seat could not be read" }
  if (!data) return { ok: false, reason: "the person who prepared it is no longer in this workspace" }
  // A draft prepared under a grant is re-checked against THAT grant (157B's resolver, pinned) — never adopted by another one.
  const a = await authorize(svc, { brokerageId, actorUserId: rec.prepared_by, actorUserType: (data as { user_type?: string | null }).user_type ?? null, principalUserId: rec.principal_user_id, contactId: row.contact_id ?? null, purpose: "prepare", kind: ARTIFACT_GRANT_KIND[rec.kind], grantId: rec.delegation?.grant_id ?? null })
  return a.ok ? { ok: true } : { ok: false, reason: `the person who prepared it no longer holds the right to prepare for this agent (${a.reason})` }
}

// ─── Approve ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ApproveArtifactInput { brokerageId: string; documentId: string; approverUserId: string; approverUserType: string | null; /** The checksum of the file the approver previewed. */ expectSha256: string }
export interface ApproveArtifactDeps {
  client?: Db
  now?: Date
  authorize?: ArtifactAuthorizer
  /** After a book edition is approved: make it the PDF the book's existing delivery spine ships. Default: promoteBookEdition. */
  promote?: (svc: Db, brokerageId: string, rec: ArtifactRecord, documentId: string) => Promise<{ promoted: boolean; note: string }>
  /** After a seller box-kit piece is approved: re-enter the chain's order step. Default: reenterBoxKitOrder (the proof hands in a
   *  counted SIMULATED provider through the same function). */
  onBoxKitPieceApproved?: (svc: Db, brokerageId: string, rec: ArtifactRecord) => Promise<{ promoted: boolean; note: string }>
}

/**
 * WAVE 159 (159K3): the approval door's hand-off to the booking chain's order step (listing-appt-prep reenterBoxKitAfterApproval).
 *
 * @proofSeam scripts/wave159-k3-guard.ts drives the re-entry rule directly; the production caller is the producer in this file.
 */
export async function reenterBoxKitOrder(svc: Db, brokerageId: string, rec: ArtifactRecord, opts: { now?: Date; provider?: import("@/lib/listing-presentation/presell-policy").BoxKitProvider } = {}): Promise<{ promoted: boolean; note: string }> {
  const presentationId = typeof rec.detail?.presentation_id === "string" ? rec.detail.presentation_id : null
  const kitVersion = typeof rec.detail?.kit_version === "string" ? rec.detail.kit_version : null
  if (!presentationId || !kitVersion) return { promoted: false, note: "this piece names no plan or kit version" }
  const { reenterBoxKitAfterApproval } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
  const r = await reenterBoxKitAfterApproval(svc as never, { brokerageId, presentationId, kitVersion, now: opts.now, provider: opts.provider })
  return { promoted: r.reentered && r.mode === "ship", note: r.reason }
}
export type ApproveArtifactResult = { ok: true; record: ArtifactRecord; reused: boolean; promoted: { promoted: boolean; note: string } | null } | { ok: false; held?: boolean; error: string }

export async function approveArtifact(input: ApproveArtifactInput, deps: ApproveArtifactDeps = {}): Promise<ApproveArtifactResult> {
  try {
    const svc = await db(deps.client)
    const authorize = deps.authorize ?? authorizeArtifactActor
    const one = await readOne(svc, input.brokerageId, input.documentId)
    if (!one.ok) return one
    const { row, record } = one
    const st = artifactStateOf(record)
    if (st.superseded) return { ok: false, error: "A newer version of this file exists — preview and approve that one." }
    if (st.state === "approved" || st.state === "delivered") return { ok: true, record, reused: true, promoted: null }
    if (st.state !== "rendered_verified") return { ok: false, error: `Only a rendered, verified file can be approved (this one is ${st.state}: ${st.reason}).` }
    if (!input.expectSha256 || input.expectSha256 !== record.sha256) return { ok: false, error: "The file you previewed is not the file on record — reopen the preview and approve what you see." }
    // THE PREPARER NEVER APPROVES their own piece prepared for someone else (D20) — whatever seat they hold.
    if (record.prepared_by !== record.principal_user_id && input.approverUserId === record.prepared_by) return { ok: false, error: "You prepared this for the agent — the agent (or their reviewers) approve it, never the preparer." }
    const who = await authorize(svc, { brokerageId: input.brokerageId, actorUserId: input.approverUserId, actorUserType: input.approverUserType, principalUserId: record.principal_user_id, contactId: row.contact_id ?? null, purpose: "approve", kind: ARTIFACT_GRANT_KIND[record.kind] })
    if (!who.ok) return { ok: false, error: who.reason }
    const prep = await preparerStillAuthorized(svc, input.brokerageId, record, row, authorize)
    if (!prep.ok) return { ok: false, held: true, error: `Held: ${prep.reason}. The agent can prepare it again themselves, or restore the delegation.` }
    const now = (deps.now ?? new Date()).toISOString()
    const next: ArtifactRecord = { ...record, approval: { by: input.approverUserId, at: now, sha256: record.sha256, version: record.version, basis: who.basis } }
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const err = await withActionLedger<string | null>(
      {
        brokerageId: input.brokerageId, action: "marketing.artifact.approve", actor: { type: "user", userId: input.approverUserId },
        subject: { type: "generated_document", id: input.documentId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "artifact_pdf",
        reasonDetail: `${record.kind} v${record.version} approved (${who.basis})`, approvalBasis: who.basis,
        detail: { kind: record.kind, version: record.version, sha256: record.sha256, page_count: record.page_count },
      },
      () => writeRecord(svc, input.brokerageId, row, next),
      { settle: (e) => e ? { status: "failed", outcome: "approve_refused", error: e } : { status: "executed", outcome: "artifact_approved" }, replay: (c) => `the ledger refused the approval (${c.kind})` },
      { client: svc as never, now: deps.now },
    )
    if (err) return { ok: false, error: err }
    const promoted = record.kind === "book_edition" ? await (deps.promote ?? promoteBookEdition)(svc, input.brokerageId, next, input.documentId).catch((e) => ({ promoted: false, note: (e as Error)?.message ?? String(e) }))
      // WAVE 159 (159K3): approving a box-kit piece re-enters the booking chain's order step; on the seventh approval of the
      // current kit version the approved files go to the order (paid print still needs a contracted provider + a per-kit budget).
      : record.kind === "seller_box_kit_piece" ? await (deps.onBoxKitPieceApproved ?? reenterBoxKitOrder)(svc, input.brokerageId, next).catch((e) => ({ promoted: false, note: (e as Error)?.message ?? String(e) }))
      : null
    return { ok: true, record: next, reused: false, promoted }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/**
 * An APPROVED book edition becomes the PDF the book's EXISTING lead-magnet delivery spine ships (book_projects.project.pdf_url /
 * document_id, read by lib/kernel/lead-magnets.ts leadMagnetBookRefOf → promised-deliverables). Only a finished book
 * (ready_for_review) is touched; a later chapter revision (reviseBookChapter) drops it back to layout exactly as before.
 */
async function promoteBookEdition(svc: Db, brokerageId: string, rec: ArtifactRecord, documentId: string): Promise<{ promoted: boolean; note: string }> {
  if (rec.source.table !== "book_projects") return { promoted: false, note: "not a book" }
  const { loadBookRow, saveBookRow } = await import("@/lib/lead-magnets/book-entity")
  const loaded = await loadBookRow(svc as never, brokerageId, { bookId: rec.source.id })
  if (!loaded.ok) return { promoted: false, note: loaded.error }
  const project = (loaded.row.project ?? {}) as Record<string, any>
  if (project.stage !== "ready_for_review") return { promoted: false, note: `the book is at ${String(project.stage)} — the edition stays in the library until the book is finished` }
  const { documentOpenUrl } = await import("@/lib/storage/signed-doc-url")
  const { siteUrl } = await import("@/lib/platform/site-url")
  const url = documentOpenUrl(rec.storage.ref, siteUrl()) ?? rec.storage.ref
  const now = new Date().toISOString()
  const err = await saveBookRow(svc as never, brokerageId, rec.source.id, { project: { ...project, pdf_url: url, document_id: documentId, page_count: rec.page_count, edition: { ...(project.edition ?? {}), delivered_document_id: documentId, delivered_version: rec.version, delivered_sha256: rec.sha256 } }, updatedAt: now })
  return err ? { promoted: false, note: err } : { promoted: true, note: `edition v${rec.version} is now the book's delivered PDF` }
}

// ─── Deliver ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RecordDeliveryInput {
  brokerageId: string
  documentId: string
  channel: string
  /** The channel's REAL receipt — a provider message id, the signed-door read, the mail order id. */
  receipt: string
  /** Who received it — `contact:<id>`, `lead:<id>`, `address:<id>`, a share key. Part of the idempotency key. */
  recipient: string
  /** A person who sent it (checked: send is a SEPARATE authorization from prepare), or null for a system door. */
  actorUserId: string | null
  actorUserType?: string | null
  /** The door that delivered (for the record): e.g. "document_door", "lead_magnet_promise", "email:<flow>", "lob_letter". */
  door: string
}

/**
 * Record ONE outbound delivery of an approved artifact — called BY THE DOOR THAT DELIVERED, with its real receipt. Idempotent per
 * artifact version (sha256) + recipient + channel (a second call returns reused:true, writes nothing). Refused: not approved /
 * approval stale / superseded (a render or an approval is never a delivery); a private client file on a public channel; a held
 * delegate draft; no receipt; a person without the SEPARATE send authority (157B op "send", or the principal / their reviewers).
 */
export async function recordArtifactDelivery(input: RecordDeliveryInput, deps: { client?: Db; now?: Date; authorize?: ArtifactAuthorizer } = {}): Promise<{ ok: true; record: ArtifactRecord; reused: boolean } | { ok: false; held?: boolean; error: string }> {
  try {
    const svc = await db(deps.client)
    if (!(ARTIFACT_DELIVERY_CHANNELS as readonly string[]).includes(input.channel)) return { ok: false, error: `Unknown delivery channel '${input.channel}'.` }
    if (!String(input.receipt ?? "").trim()) return { ok: false, error: "A delivery is recorded only with the channel's receipt." }
    if (!String(input.recipient ?? "").trim()) return { ok: false, error: "A delivery names who received it." }
    const one = await readOne(svc, input.brokerageId, input.documentId)
    if (!one.ok) return one
    const { row, record } = one
    const st = artifactStateOf(record)
    if (st.superseded) return { ok: false, error: "A newer version of this file exists — the old one is not delivered again." }
    if (st.state !== "approved" && st.state !== "delivered") return { ok: false, error: `Not delivered: the file is ${st.state} (${st.reason}).` }
    if (record.privacy_class === "private_client" && PUBLIC_DELIVERY_CHANNELS.has(input.channel)) return { ok: false, error: "Private client material never goes to a public lead magnet or web page." }
    const authorize = deps.authorize ?? authorizeArtifactActor
    if (input.actorUserId) {
      const who = await authorize(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType ?? null, principalUserId: record.principal_user_id, contactId: row.contact_id ?? null, purpose: "send", kind: ARTIFACT_GRANT_KIND[record.kind] })
      if (!who.ok) return { ok: false, error: who.reason }
    }
    const prep = await preparerStillAuthorized(svc, input.brokerageId, record, row, authorize)
    if (!prep.ok) return { ok: false, held: true, error: `Held: ${prep.reason}.` }
    const recipient = String(input.recipient).slice(0, 200)
    const prior = (record.deliveries ?? []).find((d) => d.sha256 === record.sha256 && d.recipient === recipient && d.channel === input.channel)
    if (prior) return { ok: true, record, reused: true }
    const now = (deps.now ?? new Date()).toISOString()
    const next: ArtifactRecord = { ...record, deliveries: [...(record.deliveries ?? []), { channel: input.channel, at: now, receipt: String(input.receipt).slice(0, 300), recipient, by: input.actorUserId, door: String(input.door ?? "unknown").slice(0, 80), sha256: record.sha256, source: "recorded" }] }
    // WAVE 157 (157J — W157-35, LAW 5): THE ONE WRITE POINT every delivering door reaches (the signed document door, the sent-body
    // recorder, the Lob step) — so the receipt is ALSO an executed ledger row about the person it reached (`contact:<id>` recipient,
    // else the document's contact), which the ONE outcome attribution (lib/intelligence/roi-ledger.ts attributeOutcomesToLedger —
    // executed rows only) can credit. Never a draft: the state check above already refused anything not approved. Keyed per version +
    // recipient + channel, the same identity as the record's own dedupe: a replayed receipt writes nothing twice.
    const contactRecipient = /^contact:([0-9a-f-]{36})$/i.exec(recipient)?.[1] ?? null
    const subjectContact = contactRecipient ?? (typeof row.contact_id === "string" && row.contact_id ? row.contact_id : null)
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const err = await withActionLedger<string | null>(
      {
        brokerageId: input.brokerageId, action: "marketing.artifact.deliver",
        actor: input.actorUserId ? { type: "user", userId: input.actorUserId } : { type: "system", managerKey: "campaign_orchestrator" },
        subject: subjectContact ? { type: "contact", id: subjectContact } : { type: "generated_document", id: input.documentId },
        reasonCode: "HUMAN_REQUESTED", riskClass: "COMMUNICATION", systemSource: "artifact_pdf", channel: input.channel,
        reasonDetail: `${record.kind} v${record.version} delivered by ${input.channel} (${String(input.door ?? "unknown").slice(0, 80)})`.slice(0, 500),
        idempotencyKey: `artifact.deliver:${input.documentId}:${record.sha256.slice(0, 16)}:${input.channel}:${recipient}`,
        detail: { document_id: input.documentId, kind: record.kind, version: record.version, sha256: record.sha256, channel: input.channel, recipient, door: input.door ?? null, receipt: String(input.receipt).slice(0, 300), privacy_class: record.privacy_class },
      },
      () => writeRecord(svc, input.brokerageId, row, next),
      { settle: (e) => e ? { status: "failed", outcome: "delivery_not_recorded", error: e } : { status: "executed", outcome: "artifact_delivered", providerRef: String(input.receipt).slice(0, 300) }, replay: (c) => c.kind === "replay" ? null : `the ledger did not admit this delivery receipt (${c.kind})` },
      { client: svc as never, now: deps.now },
    )
    if (err) return { ok: false, error: err }
    return { ok: true, record: next, reused: false }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/**
 * THE SIGNED DOCUMENT DOOR's call (app/api/documents/open/route.ts): an outside recipient — a contact in the portal, or the
 * holder of an emailed share link — just OPENED this artifact. That read is the receipt. A row that is not an artifact, or not
 * yet approved, is ignored (the door already refused an unreleased artifact to outsiders); never throws.
 */
export async function recordArtifactDoorOpen(svc: Db, input: { brokerageId: string; documentId: string; via: "portal_session" | "share_grant"; recipient: string; now?: Date }): Promise<{ ok: true; reused: boolean } | { ok: false; ignored?: boolean; error: string }> {
  const at = (input.now ?? new Date()).toISOString()
  const r = await recordArtifactDelivery({
    brokerageId: input.brokerageId, documentId: input.documentId, channel: input.via === "portal_session" ? "portal" : "email",
    receipt: `document_door:${input.via}:${input.documentId}:${at}`, recipient: input.recipient, actorUserId: null, door: "document_door",
  }, { client: svc, now: input.now })
  if (r.ok) return { ok: true, reused: r.reused }
  return { ok: false, ignored: /not a book or presentation|Not delivered/.test(r.error), error: r.error }
}

/**
 * THE EMAIL / MESSAGE DOORS' call: after the provider ACCEPTED a message, record every approved artifact the sent body links
 * (a docref, or the document door URL) as delivered to that recipient with the provider's message id. Rows that are not artifacts
 * are skipped. Returns what was recorded; never throws.
 */
export async function recordArtifactDeliveriesInSentBody(svc: Db, input: { brokerageId: string; body: string; channel: "email" | "portal" | "direct_mail"; recipient: string; providerMessageId: string; actorUserId: string | null; actorUserType?: string | null; door: string }): Promise<{ recorded: number; skipped: string[] }> {
  const out = { recorded: 0, skipped: [] as string[] }
  try {
    const { parseDocumentRef } = await import("@/lib/storage/signed-doc-url")
    const TOKEN = /(?:https?:\/\/[^/?#\s"'<>]+)?\/api\/documents\/open\?ref=[^&#\s"'<>]+|docref:\/\/[^\s"'<>]+/g
    const refs = [...new Set((String(input.body ?? "").match(TOKEN) ?? []).map((t) => parseDocumentRef(t)).filter((r): r is NonNullable<typeof r> => !!r).map((r) => toDocumentRef(r.bucket, r.path)))]
    for (const ref of refs) {
      const { data, error } = await svc.from("generated_documents").select("id, document_type").eq("brokerage_id", input.brokerageId).eq("blob_url", ref).in("document_type", [...ARTIFACT_KINDS]).limit(1)
      if (error) { out.skipped.push(`${ref}: ${error.message}`); continue }
      const row = ((data ?? []) as Array<{ id: string }>)[0]
      if (!row) continue
      const r = await recordArtifactDelivery({ brokerageId: input.brokerageId, documentId: row.id, channel: input.channel, receipt: input.providerMessageId, recipient: input.recipient, actorUserId: input.actorUserId, actorUserType: input.actorUserType ?? null, door: input.door }, { client: svc })
      if (r.ok) { if (!r.reused) out.recorded++ } else out.skipped.push(`${row.id}: ${r.error}`)
    }
  } catch (e) {
    out.skipped.push((e as Error)?.message ?? String(e))
  }
  return out
}

/** Delivery receipts the EXISTING lead-magnet spine wrote for these documents (a promise delivered with the document). */
async function readPromiseDeliveries(svc: Db, brokerageId: string, records: Array<{ documentId: string; sha256: string }>): Promise<Map<string, ArtifactDelivery[]>> {
  const out = new Map<string, ArtifactDelivery[]>()
  if (!records.length) return out
  const ids = records.map((r) => r.documentId)
  const { data, error } = await svc.from("lead_magnet_promises").select("id, status, delivered_at, delivered_via, asset_ref, contact_id, evidence").eq("brokerage_id", brokerageId).eq("status", "delivered").in("asset_ref->>document_id", ids).limit(2000)
  if (error) return out
  const shaOf = new Map(records.map((r) => [r.documentId, r.sha256]))
  for (const p of (data ?? []) as Array<{ id: string; delivered_at: string | null; delivered_via: string | null; asset_ref: Record<string, any> | null; contact_id: string | null; evidence: Record<string, any> | null }>) {
    const docId = String(p.asset_ref?.document_id ?? "")
    if (!shaOf.has(docId)) continue
    const list = out.get(docId) ?? []
    const providerId = p.evidence?.provider_message_id ?? p.evidence?.message_id ?? null
    list.push({ channel: "lead_magnet", at: p.delivered_at ?? "", receipt: `lead_magnet_promises:${p.id}:${p.delivered_via ?? "delivered"}${providerId ? `:${providerId}` : ""}`, recipient: p.contact_id ? `contact:${p.contact_id}` : `promise:${p.id}`, by: null, door: "lead_magnet_promise", sha256: shaOf.get(docId)!, source: "lead_magnet_promise" })
    out.set(docId, list)
  }
  return out
}

// ─── List (the Create panel's shelf) ─────────────────────────────────────────────────────────────────────────────────────────

export interface ArtifactListing {
  documentId: string; kind: ArtifactKind; title: string; version: number; state: ArtifactState; staleApproval: boolean; superseded: boolean; reason: string
  pageCount: number; byteSize: number; sha256: string; pageSize: string; printReady: boolean; privacyClass: ArtifactPrivacyClass; purpose: string; audience: string
  principalUserId: string; preparedBy: string; preparedAt: string; approval: ArtifactRecord["approval"]; deliveries: number; qr: ArtifactRecord["qr"]
  toc: ArtifactRecord["toc"]; source: ArtifactRecord["source"]; openRef: string; rightsRefused: string[]
  /** The structure this version prints (reorder / remove → a new version): every item that can print, and the printed order. */
  items: Array<{ key: number; label: string }>; order: number[]; preparedFor: { grantId: string; preparerUserId: string } | null
  /** The contact the file is addressed to (a private client file), or null — what the channel-variant preview asks for. */
  contactId: string | null
  /** WAVE 159 round Z (lane ZRA, C1): the agent's private meeting copy of a listing deck — shown in the meeting, never sent. */
  privateMeetingCopy: boolean
}

/** Tenant-pinned; a seat outside the admin roster sees only artifacts that speak for them (agent_id = their agents.id). */
export async function listArtifacts(svc: Db, scope: { brokerageId: string; agentId: string | null; seeAll: boolean; userId?: string | null }): Promise<{ ok: true; items: ArtifactListing[] } | { ok: false; error: string }> {
  const base = () => svc.from("generated_documents").select(ROW_COLUMNS).eq("brokerage_id", scope.brokerageId).in("document_type", [...ARTIFACT_KINDS])
  // A seat outside the roster sees what speaks for THEM, and what THEY prepared for an agent (a delegated preparer's own work).
  const queries = scope.seeAll ? [base()] : [...(scope.agentId ? [base().eq("agent_id", scope.agentId)] : []), ...(scope.userId ? [base().eq("metadata->>prepared_by", scope.userId)] : [])]
  const byId = new Map<string, Record<string, any>>()
  for (const q of queries) {
    const { data, error } = await q.order("created_at", { ascending: false }).limit(100)
    if (error) return { ok: false, error: `Your books and presentations could not be read (${error.message}).` }
    for (const r of (data ?? []) as Array<Record<string, any>>) byId.set(String(r.id), r)
  }
  const rows = [...byId.values()].filter((r) => r.metadata?.artifact).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
  const external = await readPromiseDeliveries(svc, scope.brokerageId, rows.map((r) => ({ documentId: String(r.id), sha256: String(r.metadata.artifact.sha256) })))
  return {
    ok: true,
    items: rows.map((r) => {
      const rec = r.metadata.artifact as ArtifactRecord
      const ext = external.get(String(r.id)) ?? []
      const st = artifactStateOf(rec, ext)
      return {
        documentId: String(r.id), kind: rec.kind, title: rec.title, version: rec.version, state: st.state, staleApproval: st.staleApproval, superseded: st.superseded, reason: st.reason,
        pageCount: rec.page_count, byteSize: rec.byte_size, sha256: rec.sha256, pageSize: rec.page_size?.name ?? "", printReady: rec.print_ready, privacyClass: rec.privacy_class,
        purpose: rec.purpose, audience: rec.audience, principalUserId: rec.principal_user_id, preparedBy: rec.prepared_by, preparedAt: rec.prepared_at, approval: rec.approval,
        deliveries: (rec.deliveries ?? []).length + ext.length, qr: rec.qr, toc: rec.toc ?? [], source: rec.source, openRef: String(r.blob_url ?? ""), rightsRefused: rec.rights?.refused ?? [],
        items: Array.isArray(rec.detail?.items) ? (rec.detail.items as Array<{ key: number; label: string }>) : [], order: Array.isArray(rec.detail?.slide_order) ? (rec.detail.slide_order as number[]) : Array.isArray(rec.detail?.layout) ? (rec.detail.layout as number[]) : [],
        preparedFor: rec.delegation ? { grantId: rec.delegation.grant_id, preparerUserId: rec.delegation.preparer_user_id } : null,
        contactId: typeof r.contact_id === "string" && r.contact_id ? r.contact_id : null,
        privateMeetingCopy: isPrivateMeetingCopy(rec),
      }
    }),
  }
}

// ─── Channel variants of ONE approved artifact (wave 159, ZD2 — Z17, non-video) ──────────────────────────────────────────
// Email, text message, the recipient's portal and direct mail each carry THE SAME approved file — never a re-render — so the
// layout a person approved is the layout every channel shows (email and portal link to it with its first-page preview when one
// exists; a text message links to it; direct mail prints it). Each variant is sent only on a channel the recipient permits, only
// with a link that opens through the document door, and only with the legal lines that channel must carry; a variant that cannot
// carry one of those is REFUSED with its reason (fail closed), never sent without it. Video placements are lane ZV's.

export const ARTIFACT_VARIANT_CHANNELS = ["email", "sms", "portal", "direct_mail"] as const
export type ArtifactVariantChannel = (typeof ARTIFACT_VARIANT_CHANNELS)[number]
export interface ArtifactVariantContext {
  /** The door link minted for THIS recipient (a share grant on the document door), or null when none could be minted. */
  link: string | null
  /** A first-page preview served through the door, or null (no preview on file — nothing is embedded rather than a broken image). */
  thumbnail: string | null
  /** What the preview IS (wave 159 round QZ, lane QV): a raster of page one, or the producer's preview card — the email says which. */
  thumbnailSource?: "first_page" | "preview_card" | null
  /** What the recipient's own record permits, per channel, with the reason (consent ledger + opt-outs + a mailing address). */
  permission: Record<ArtifactVariantChannel, { allowed: boolean; reason: string }>
  legal: { brokerageName: string; licenseLine: string | null; postalAddress: string | null }
  recipientFirstName: string | null
  /** WAVE 159 round Z (lane ZRA, A5): set when the file may not go to this recipient at all (a private file addressed to
   *  someone else) — every channel is refused with this sentence, not only the portal. */
  notAddressed?: string | null
}
export interface ArtifactChannelVariant {
  channel: ArtifactVariantChannel
  send: boolean
  refused: string | null
  /** The ONE approved file every variant carries (same bytes → same layout). */
  layout: { sha256: string; version: number; pageCount: number; pageSize: string }
  subject: string | null
  text: string
  link: string | null
  thumbnail: string | null
  /** The legal lines this channel must carry — each one present, verbatim, in `text`. */
  legal: string[]
}

const isDoorLink = (u: string | null): boolean => {
  if (!u) return false
  try { const x = new URL(u); return x.protocol === "https:" && x.pathname === "/api/documents/open" && !!x.searchParams.get("ref") } catch { return false }
}

/**
 * WAVE 159 round Z (lane ZRA, C1) — why the agent's private meeting copy never goes out (lib/storage/signed-doc-url.ts
 * isPrivateMeetingCopy is the one predicate; the door refuses its share links with the same rule).
 */
const PRIVATE_MEETING_COPY_REFUSAL = "this is the agent's private meeting copy of the presentation: it carries the seller's net sheet and the value range, so it is never sent by any channel. Send the shareable copy instead"

/** PURE — the four channel variants of one artifact, each with its permission, its link, its legal lines and its reason. */
function planArtifactChannelVariants(rec: ArtifactRecord, ctx: ArtifactVariantContext): ArtifactChannelVariant[] {
  const privateCopy = isPrivateMeetingCopy(rec)
  const st = artifactStateOf(rec)
  const released = (st.state === "approved" || st.state === "delivered") && !st.superseded
  const layout = { sha256: rec.sha256, version: rec.version, pageCount: rec.page_count, pageSize: rec.page_size?.name ?? "" }
  const linkOk = isDoorLink(ctx.link)
  const thumb = isDoorLink(ctx.thumbnail) ? ctx.thumbnail : null
  const hi = ctx.recipientFirstName ? `${ctx.recipientFirstName}, ` : ""
  const title = rec.title.replace(/\s+/g, " ").trim()
  const license = ctx.legal.licenseLine ? `${ctx.legal.brokerageName} · ${ctx.legal.licenseLine}` : null
  const EHO = "Equal Housing Opportunity"
  return ARTIFACT_VARIANT_CHANNELS.map((channel): ArtifactChannelVariant => {
    const legal: string[] = channel === "email" ? [license, EHO, ctx.legal.postalAddress, "To stop these emails, reply STOP or use the unsubscribe link."].filter((x): x is string => !!x)
      : channel === "sms" ? [ctx.legal.brokerageName, "Reply STOP to opt out."]
      : channel === "portal" ? [license, EHO].filter((x): x is string => !!x)
      : [license, EHO, ctx.legal.postalAddress ? `Return to: ${ctx.legal.postalAddress}` : null].filter((x): x is string => !!x)
    const refuse = (why: string): ArtifactChannelVariant => ({ channel, send: false, refused: why, layout, subject: null, text: "", link: null, thumbnail: null, legal })
    if (privateCopy) return refuse(PRIVATE_MEETING_COPY_REFUSAL)
    if (!released) return refuse(`not released — ${st.reason}`)
    if (ctx.notAddressed) return refuse(ctx.notAddressed)
    const perm = ctx.permission[channel]
    if (!perm?.allowed) return refuse(`the recipient has not permitted ${channel === "sms" ? "text messages" : channel === "direct_mail" ? "mail" : channel} (${perm?.reason ?? "no record"})`)
    if (channel !== "direct_mail" && !linkOk) return refuse("no working door link for this recipient — nothing is sent with a broken link")
    if (channel === "sms" && rec.privacy_class === "private_client" && !ctx.recipientFirstName) return refuse("a private file goes by text only to a named recipient")
    if (!license && channel !== "sms") return refuse("the brokerage's license line is not on file — a required legal line cannot be printed")
    if ((channel === "email" || channel === "direct_mail") && !ctx.legal.postalAddress) return refuse("the brokerage's postal address is not on file — required on marketing email and on mail")
    const body = channel === "email"
      ? [`${hi}here is ${title} — the same version we reviewed together.`, thumb ? (ctx.thumbnailSource === "preview_card" ? "A preview is below; the link opens the full document." : "A preview of the first page is below; the link opens the full document.") : "The link opens the full document.", ctx.link!, "", ...legal]
      : channel === "sms"
        ? [`${hi}${title}: ${ctx.link}`, ...legal]
        : channel === "portal"
          ? [title, `${rec.page_count} ${rec.page_count === 1 ? "page" : "pages"} — the version on file.`, ctx.link!, ...legal]
          : [`${title} — printed exactly as approved (${rec.page_count} ${rec.page_count === 1 ? "page" : "pages"}, ${layout.pageSize}).`, rec.qr?.scan_url ? `Scan to open it online: ${rec.qr.scan_url}` : "", ...legal].filter(Boolean)
    const text = body.join("\n")
    // The WORDS of a text (everything but the door link) fit one segment, so the legal line is never cut off. The sealed door link is
    // carried whole — a link shortener is not built here (said in the proof's blind spots).
    if (channel === "sms" && text.replace(ctx.link ?? "", "").length > 160) return refuse("the words of the text message would run past one segment — the legal line could be cut off")
    return { channel, send: true, refused: null, layout, subject: channel === "email" ? title : null, text, link: channel === "direct_mail" ? (rec.qr?.scan_url ?? null) : ctx.link, thumbnail: channel === "email" || channel === "portal" ? thumb : null, legal }
  })
}

/**
 * The door (wave 159, ZD2 — Z17): ONE approved artifact → its channel variants for ONE contact, everything read tenant-pinned and
 * every refusal read. The link is a share grant on the document door for this contact (never a raw storage URL); permission is the
 * consent ledger plus the contact's opt-outs and mailing address; the legal lines come from the brokerage row. An unreadable
 * document, contact or brokerage returns { ok: false } — nothing is planned on a guess. A PERSON asking (`actor`) needs the
 * SEPARATE send authority over the agent the file speaks for (authorizeArtifactActor, purpose "send") before any link is minted.
 */
export async function artifactChannelVariantsFor(
  svc: Db,
  a: { brokerageId: string; documentId: string; contactId: string; origin: string; sealer: import("@/lib/storage/signed-doc-url").ShareGrantSealer | null; purpose?: "client_presentation" | "lead_magnet" | "market_report" | "book"; now?: Date; actor?: { userId: string; userType: string | null } | null; authorize?: ArtifactAuthorizer },
): Promise<{ ok: true; variants: ArtifactChannelVariant[] } | { ok: false; reason: string }> {
  const { data: doc, error: dErr } = await svc.from("generated_documents").select("id, brokerage_id, contact_id, metadata").eq("id", a.documentId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (dErr) return { ok: false, reason: `the document could not be read (${dErr.message})` }
  const rec = ((doc as { metadata?: { artifact?: ArtifactRecord } } | null)?.metadata?.artifact ?? null) as ArtifactRecord | null
  if (!doc || !rec) return { ok: false, reason: "no artifact with that id in this workspace" }
  if (a.actor) {
    const who = await (a.authorize ?? authorizeArtifactActor)(svc, { brokerageId: a.brokerageId, actorUserId: a.actor.userId, actorUserType: a.actor.userType, principalUserId: rec.principal_user_id, contactId: a.contactId, purpose: "send", kind: ARTIFACT_GRANT_KIND[rec.kind] ?? "presentation", now: a.now })
    if (!who.ok) return { ok: false, reason: who.reason }
    // WAVE 159 round Z (lane ZRA, A5) — THE PERSON MUST REACH THE RECIPIENT, before anything about them is read. Send authority
    // over the agent the file speaks for said nothing about WHICH contact: an agent could plan another agent's contact and read
    // back that contact's first name, consent and mail status. The reach is the one resolver of who works a contact
    // (lib/auth/agent-work-oversight.ts assertWorksAgentRecord: own work, led teams, the office scope, the tenant, an assigned
    // coordinator), judged on the contact's own agent read inside this tenant. A delegated preparer (a 157B grant) sends the
    // PRINCIPAL's piece, so the contact must be the principal's own (assertAgentOwnsContact) — a grant never widens the reach past
    // the principal's book. A refused read refuses (fail closed).
    const { data: rc, error: rcErr } = await svc.from("contacts").select("id, agent_id").eq("id", a.contactId).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (rcErr) return { ok: false, reason: `the recipient could not be read (${rcErr.message})` }
    if (!rc) return { ok: false, reason: "the recipient is not in this workspace" }
    const { assertWorksAgentRecord, assertAgentOwnsContact } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertWorksAgentRecord(svc as never, { userId: a.actor.userId, brokerageId: a.brokerageId, userType: a.actor.userType }, { kind: "contact", id: a.contactId, agentId: (rc as { agent_id?: string | null }).agent_id ?? null }, "contact")
    if (!reach.ok) {
      const principal = who.grant && !reach.unreadable ? await assertAgentOwnsContact(svc as never, { userId: rec.principal_user_id, brokerageId: a.brokerageId }, a.contactId) : null
      if (!principal?.ok) return { ok: false, reason: `you can't reach that contact — ${(principal && !principal.ok && principal.unreadable ? principal.error : reach.error).replace(/[.\s]+$/, "")}` }
    }
  }
  // C1 + A5: a file that may not go to this recipient at all is refused on EVERY channel before the recipient's details, consent
  // or a share link are touched — the agent's private meeting copy (never sent), or a private file addressed to someone else.
  const addressedTo = (doc as { contact_id?: string | null }).contact_id ?? null
  const addressed = addressedTo === a.contactId || rec.privacy_class === "public_marketing"
  if (isPrivateMeetingCopy(rec) || !addressed) {
    const why = addressedTo ? "the file is addressed to another contact" : "a private file goes only to the contact it is addressed to, and this one names none"
    const none = { allowed: false, reason: why }
    return { ok: true, variants: planArtifactChannelVariants(rec, { link: null, thumbnail: null, permission: { email: none, sms: none, portal: none, direct_mail: none }, legal: { brokerageName: "", licenseLine: null, postalAddress: null }, recipientFirstName: null, notAddressed: why }) }
  }
  const { data: c, error: cErr } = await svc.from("contacts").select("id, first_name, mailing_address, mailing_city, mailing_state, mailing_zip").eq("id", a.contactId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (cErr) return { ok: false, reason: `the recipient could not be read (${cErr.message})` }
  if (!c) return { ok: false, reason: "the recipient is not in this workspace" }
  const { data: b, error: bErr } = await svc.from("brokerages").select("name, license_number, license_state, address, city, state, zip").eq("id", a.brokerageId).maybeSingle()
  if (bErr || !b) return { ok: false, reason: `the brokerage's legal lines could not be read (${bErr?.message ?? "no row"})` }
  const contact = c as { first_name: string | null; mailing_address: string | null; mailing_city: string | null; mailing_state: string | null; mailing_zip: string | null }
  const brk = b as { name: string | null; license_number: string | null; license_state: string | null; address: string | null; city: string | null; state: string | null; zip: string | null }
  const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
  const scope = await consentScopeFor(svc as never, { brokerageId: a.brokerageId, contactId: a.contactId })
  const ask = (channel: "email" | "sms") => { const r = answerConsentQuestion(scope, { channel, purpose: "requested_information" }); return { allowed: r.allowed, reason: r.reason.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "on file") } }
  const mailable = !!(contact.mailing_address && contact.mailing_city && contact.mailing_state && contact.mailing_zip)
  const permission: ArtifactVariantContext["permission"] = {
    email: ask("email"), sms: ask("sms"),
    portal: { allowed: true, reason: addressedTo === a.contactId ? "their own portal" : "a public file, in their own portal" },
    direct_mail: scope.error ? { allowed: false, reason: `the consent record could not be read (${scope.error})` } : scope.optedOut.includes("direct_mail") ? { allowed: false, reason: "the contact opted out of mail" } : mailable ? { allowed: true, reason: "a complete mailing address and no mail opt-out" } : { allowed: false, reason: "no complete mailing address on file" },
  }
  let link: string | null = null
  if (a.sealer && rec.storage?.ref) {
    const { mintDocumentShareGrant, documentShareUrl } = await import("@/lib/storage/signed-doc-url")
    const g = mintDocumentShareGrant(a.sealer, { ref: rec.storage.ref, purpose: a.purpose ?? "client_presentation", brokerageId: a.brokerageId, rowId: a.documentId, contactId: a.contactId, now: a.now })
    link = g.ok ? documentShareUrl(rec.storage.ref, g.grant, a.origin) : null
  }
  // THE PREVIEW READ BACK (wave 159 round QZ, lane QV — Z17): the producer's preview is shown only when it describes THESE bytes
  // (`thumbnail.of_sha256`) — a preview of another version is never put beside this file. A record from before the writer (no
  // `thumbnail` facts) keeps its reference as written.
  const facts = (rec.detail?.thumbnail ?? null) as { of_sha256?: unknown; source?: unknown } | null
  const current = !facts || facts.of_sha256 === rec.sha256
  const thumbRef = current && typeof rec.detail?.thumbnail_ref === "string" ? (rec.detail.thumbnail_ref as string) : null
  const thumbnailSource: ArtifactVariantContext["thumbnailSource"] = facts?.source === "preview_card" ? "preview_card" : thumbRef ? "first_page" : null
  let thumbnail: string | null = null
  if (thumbRef && a.sealer) {
    const { mintDocumentShareGrant, documentShareUrl } = await import("@/lib/storage/signed-doc-url")
    const g = mintDocumentShareGrant(a.sealer, { ref: thumbRef, purpose: a.purpose ?? "client_presentation", brokerageId: a.brokerageId, rowId: a.documentId, contactId: a.contactId, now: a.now })
    thumbnail = g.ok ? documentShareUrl(thumbRef, g.grant, a.origin) : null
  }
  const postal = [brk.address, [brk.city, brk.state].filter(Boolean).join(", "), brk.zip].filter((x) => x && String(x).trim()).join(" ")
  return {
    ok: true,
    variants: planArtifactChannelVariants(rec, {
      link, thumbnail, thumbnailSource, permission, recipientFirstName: contact.first_name ?? null,
      legal: { brokerageName: brk.name ?? "Your brokerage", licenseLine: brk.license_number ? `License #${brk.license_number}${brk.license_state ? ` (${brk.license_state})` : ""}` : null, postalAddress: brk.address && brk.zip ? postal : null },
    }),
  }
}

// ─── THE SOCIAL VARIANT of one approved artifact (wave 159 Dec 23, lane MD — Z17 / QZ26, non-video) ──────────────────────────
// The four variants above go to ONE recipient. A post goes to everyone, so it is planned on its own: only a released,
// public-marketing file; its preview image (the PNG card pinned to these bytes) is the picture; its QR short link (the
// qr_codes row, read here, active, on this origin) is the link where the full file lives — never the per-recipient door link;
// and the caption carries the brokerage's name, its license line and the Equal Housing Opportunity line. The ONE rule is
// lib/video/media-variant-contract.ts planNonVideoSocialVariant (the same rule an image or a carousel is planned by). It is an
// EXPORT HANDOFF: the preview is handed to the person posting through the document door (a short-lived grant, never a raw
// storage URL); nothing here posts. Tenant-pinned; every refused read is said; a PERSON asking needs the send authority first.
export async function artifactSocialVariantFor(
  svc: Db,
  a: { brokerageId: string; documentId: string; origin: string; sealer: import("@/lib/storage/signed-doc-url").ShareGrantSealer | null; purpose?: "client_presentation" | "lead_magnet" | "market_report" | "book"; now?: Date; caption?: string | null; actor?: { userId: string; userType: string | null } | null; authorize?: ArtifactAuthorizer },
): Promise<{ ok: true; variant: import("@/lib/video/media-variant-contract").NonVideoSocialVariant; pieces: ArtifactSocialPieces } | { ok: false; reason: string; refused: string[]; pieces?: ArtifactSocialPieces }> {
  const no = (reason: string, refused: string[] = [reason]) => ({ ok: false as const, reason, refused })
  const { data: doc, error: dErr } = await svc.from("generated_documents").select("id, brokerage_id, contact_id, metadata").eq("id", a.documentId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (dErr) return no(`the document could not be read (${dErr.message})`)
  const rec = ((doc as { metadata?: { artifact?: ArtifactRecord } } | null)?.metadata?.artifact ?? null) as ArtifactRecord | null
  if (!doc || !rec) return no("no artifact with that id in this workspace")
  if (a.actor) {
    const who = await (a.authorize ?? authorizeArtifactActor)(svc, { brokerageId: a.brokerageId, actorUserId: a.actor.userId, actorUserType: a.actor.userType, principalUserId: rec.principal_user_id, contactId: null, purpose: "send", kind: ARTIFACT_GRANT_KIND[rec.kind] ?? "presentation", now: a.now })
    if (!who.ok) return no(who.reason)
  }
  const st = artifactStateOf(rec)
  const released = (st.state === "approved" || st.state === "delivered") && !st.superseded && !isPrivateMeetingCopy(rec)
  const { data: b, error: bErr } = await svc.from("brokerages").select("name, license_number, license_state").eq("id", a.brokerageId).maybeSingle()
  if (bErr || !b) return no(`the brokerage's legal lines could not be read (${bErr?.message ?? "no row"})`)
  const brk = b as { name: string | null; license_number: string | null; license_state: string | null }
  // THE SHORT LINK READ BACK — the record names a QR code; the row says whether it still resolves (tenant-pinned, read, never assumed).
  let shortLink: import("@/lib/video/media-variant-contract").ShortLinkFacts | null = null
  if (rec.qr?.qr_code_id) {
    const { data: q, error: qErr } = await svc.from("qr_codes").select("id, slug, is_active, retired_at, target_url").eq("id", rec.qr.qr_code_id).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (qErr) return no(`the file's short link could not be read (${qErr.message})`)
    const row = q as { slug?: string | null; is_active?: boolean | null; retired_at?: string | null; target_url?: string | null } | null
    if (row?.slug) shortLink = { slug: row.slug, scanUrl: rec.qr.scan_url, targetUrl: row.target_url ?? null, active: row.is_active !== false && !row.retired_at && row.slug === rec.qr.slug }
  }
  // THE PREVIEW (the PNG card the producer wrote beside these bytes), handed to the person posting through the door.
  const facts = (rec.detail?.thumbnail ?? null) as { ref?: unknown; of_sha256?: unknown; width?: unknown; height?: unknown } | null
  const thumbRef = typeof rec.detail?.thumbnail_ref === "string" ? (rec.detail.thumbnail_ref as string) : null
  let preview: import("@/lib/video/media-variant-contract").NonVideoArtifact["preview"] = null
  if (thumbRef && a.sealer) {
    const { mintDocumentShareGrant, documentShareUrl } = await import("@/lib/storage/signed-doc-url")
    const g = mintDocumentShareGrant(a.sealer, { ref: thumbRef, purpose: a.purpose ?? (rec.kind === "book_edition" ? "book" : "market_report"), brokerageId: a.brokerageId, rowId: a.documentId, now: a.now })
    const url = g.ok ? documentShareUrl(thumbRef, g.grant, a.origin) : null
    if (url) preview = { url, mime: /\.png$/i.test(thumbRef) ? "image/png" : null, width: Number(facts?.width) || null, height: Number(facts?.height) || null, ofSha256: typeof facts?.of_sha256 === "string" ? facts.of_sha256 : null }
  }
  const { planNonVideoSocialVariant, nonVideoThumbnail, shortLinkVerdict } = await import("@/lib/video/media-variant-contract")
  const artifact: import("@/lib/video/media-variant-contract").NonVideoArtifact = { kind: "pdf", title: rec.title, privacyClass: rec.privacy_class, released, media: [{ url: String(rec.storage?.ref ?? ""), mime: "application/pdf" }], preview, sha256: rec.sha256 }
  // EACH PIECE'S OWN STATE (wave 159 Dec 23 round B, lane MD2 — P2-5): the screen that shows an artifact's channel versions
  // shows the thumbnail and the short link one by one — ready, or why not — so a refused social version says WHICH piece is
  // missing. Read by the SAME two rules planNonVideoSocialVariant composes (never a second judgment of either).
  const thumb = nonVideoThumbnail(artifact)
  const link = shortLink ? shortLinkVerdict(a.origin, shortLink) : { ok: false as const, reason: "no short link is minted for this file (its QR code)" }
  const pieces: ArtifactSocialPieces = {
    thumbnail: thumb.ok ? { ok: true, url: thumb.url, source: thumb.source } : { ok: false, reason: thumb.reason },
    shortLink: link.ok ? { ok: true, url: link.url } : { ok: false, reason: link.reason },
  }
  const plan = planNonVideoSocialVariant({
    artifact, origin: a.origin, shortLink, caption: a.caption ?? null,
    legal: { brokerageName: brk.name ?? null, licenseLine: brk.license_number ? `License #${brk.license_number}${brk.license_state ? ` (${brk.license_state})` : ""}` : null },
  })
  if (!plan.ok) return { ...no(plan.refused.join("; "), released ? plan.refused : [`not released — ${st.reason}`, ...plan.refused.filter((r) => !/not released/.test(r))]), pieces }
  return { ok: true, variant: plan.variant, pieces }
}

/** The thumbnail and the short link of one artifact's social version, each ready or with its reason (lane MD2, P2-5). */
export interface ArtifactSocialPieces {
  thumbnail: { ok: true; url: string; source: "the_image" | "first_slide" | "preview_image" } | { ok: false; reason: string }
  shortLink: { ok: true; url: string } | { ok: false; reason: string }
}
