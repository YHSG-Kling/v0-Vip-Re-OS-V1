/**
 * lib/documents/artifact-restructure.ts — EDIT WITHOUT RE-AUTHORING (wave 157, lane 157D; ruling "Usable").
 *
 * Reorder or remove chapters of a book edition / slides of a deck as a change to the STORED STRUCTURE, never an in-PDF editor:
 *   · book_edition       → book_projects.project.edition.layout (lib/lead-magnets/book-edition.ts setBookEditionLayout), then the
 *                          edition is produced again from the approved chapter snapshots in that order;
 *   · listing deck       → the stored listing_presentations.slide_deck is left untouched; the version records which stored slides
 *                          it prints, in which order (detail.slide_order) — and the next version is produced with the new order;
 *   · educational deck   → the outline stored with the version (detail.outline) is reordered and produced again.
 * Every change is a NEW version with new bytes, so the earlier approval does not cover it (artifactStateOf's checksum rule) and
 * approval is asked again. Authority is the producers' own (authorizeArtifactActor, "prepare"). Never throws.
 */
import type { ArtifactRecord, ProduceArtifactResult } from "./artifact-producer"

type Db = { from: (t: string) => any; storage?: any }

export async function restructureArtifact(
  input: { brokerageId: string; documentId: string; order: number[]; actorUserId: string; actorUserType: string | null },
  deps: { client?: Db; now?: Date; font?: Uint8Array | null; host?: (svc: Db, bucket: string, path: string, bytes: Uint8Array) => Promise<string> } = {},
): Promise<ProduceArtifactResult> {
  try {
    const svc = deps.client ?? ((await import("@/lib/supabase/service")).createServiceClient() as unknown as Db)
    const { data, error } = await svc.from("generated_documents").select("id, metadata").eq("id", input.documentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, state: "refused", error: `The file could not be read (${error.message}).` }
    const rec = (data as { metadata?: { artifact?: ArtifactRecord } } | null)?.metadata?.artifact
    if (!rec) return { ok: false, state: "refused", error: "That file is not a book or presentation in your workspace." }
    if (rec.superseded_by) return { ok: false, state: "refused", error: "A newer version exists — reorder that one." }
    const order = (Array.isArray(input.order) ? input.order : []).map(Number)
    if (!order.length) return { ok: false, state: "refused", error: "Keep at least one chapter or slide." }
    const pageSize = String(rec.detail?.page_size ?? rec.page_size?.name ?? "")
    const common = { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType }
    const pass = { client: svc, now: deps.now, font: deps.font, host: deps.host }
    if (rec.kind === "book_edition") {
      const { setBookEditionLayout, produceBookEdition } = await import("@/lib/lead-magnets/book-edition")
      const set = await setBookEditionLayout({ ...common, bookId: rec.source.id, order }, pass)
      if (!set.ok) return { ok: false, state: "refused", error: set.error }
      return produceBookEdition({ ...common, bookId: rec.source.id, pageSize: pageSize as never, purpose: rec.purpose, audience: rec.audience, includeQr: rec.detail?.include_qr === true || !!rec.qr, now: deps.now }, pass)
    }
    const { produceListingPresentationDeck, produceEducationalDeck } = await import("./presentation-deck")
    if (rec.source.table === "listing_presentations") {
      // WAVE 159 round Z (lane ZRA, C1b): a deck is reordered ON ITS OWN COPY. The seller copy's version line is
      // `<presentation id>--seller_distribution`, so the presentation is read from detail.presentation_id and the copy is kept: a
      // reordered seller copy stays the seller copy (screened again), and is never re-made as the meeting copy with the figures.
      const seller = rec.detail?.deck_audience === "seller_distribution"
      const pid = rec.detail?.presentation_id
      const presentationId = typeof pid === "string" && pid ? pid : rec.source.id
      return produceListingPresentationDeck({ ...common, presentationId, pageSize: pageSize as never, slideOrder: order, audience: seller ? "seller_distribution" : null }, pass)
    }
    const outline = Array.isArray(rec.detail?.outline) ? (rec.detail.outline as Array<{ title: string; points: string[] }>) : null
    if (!outline) return { ok: false, state: "refused", error: "This deck's outline was not stored with it — create it again from the panel." }
    if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= outline.length) || new Set(order).size !== order.length) return { ok: false, state: "refused", error: `Name each slide once, by its position (0–${outline.length - 1}).` }
    return produceEducationalDeck({
      ...common, principalUserId: rec.principal_user_id, title: rec.title, purpose: rec.purpose as never, audience: rec.audience, pageSize: pageSize as never,
      slides: order.map((i) => outline[i]), preparedDateLabel: String(rec.detail?.prepared ?? ""),
    }, pass)
  } catch (e) {
    return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}
