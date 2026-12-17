/**
 * lib/design-studio/gallery-link.ts — THE GALLERY'S LINK VOCABULARY, a pure leaf (no imports, no directive: server- and client-safe).
 *
 * Wave 159 round QZ, lane QB (2026-12-16). The purposes a gallery link may carry, the one link into the Design Studio gallery and
 * the one reader of it were MOVED here byte-for-byte from lib/design-studio/design-document.ts, which re-exports all four, so every
 * reader of that module is unchanged. Why a leaf: the places that link INTO the gallery (the command palette, a contact, a listing,
 * the brand kit, the Academy) call designGalleryHref, and importing the ~4,300-line document module into each of them would be a
 * heavy edge; this file costs each of them one module.
 *
 * What stayed in design-document.ts, because it needs DESIGN_ARTIFACT_TYPES: designGalleryPurposesOf (the purposes a type serves —
 * the "two lists below" that DESIGN_GALLERY_PURPOSES' own note names sit beside it there) and designGalleryOrder.
 */

/** The purposes a gallery link may carry, in the order the gallery's filter shows them. Membership is DERIVED from each artifact
 *  type's own facts (DESIGN_ARTIFACT_TYPES: listing, audience, mailed) wherever a fact says it; the two lists below are the rest. */
export const DESIGN_GALLERY_PURPOSES = {
  listing: { label: "Market a listing", line: "Flyers, brochures, sheets, signs, posts and mailers bound to a listing's own facts." },
  seller: { label: "For a seller", line: "The seller's box, the prep booklet, the discovery questions and the market analysis slides." },
  buyer: { label: "For a buyer", line: "The buyer guide, the consultation slides and the planning worksheet." },
  stay_in_touch: { label: "Stay in touch", line: "Newsletters, postcards, email headers and posts for your sphere and your farm." },
  brand: { label: "Your brand", line: "Your agent and team brochure, slide deck, booklet and email header in your brand kit." },
  learning: { label: "Guides and learning", line: "Guides, booklets and worksheets that teach a client the steps." },
} as const satisfies Record<string, { label: string; line: string }>
export type DesignGalleryPurpose = keyof typeof DESIGN_GALLERY_PURPOSES
const isGalleryPurpose = (v: unknown): v is DesignGalleryPurpose => typeof v === "string" && Object.prototype.hasOwnProperty.call(DESIGN_GALLERY_PURPOSES, v)
const GALLERY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** PURE — THE ONE LINK into the gallery: the Design Studio on the Marketing Studio's Command tab, opened on its gallery. */
export function designGalleryHref(purpose: DesignGalleryPurpose | null = null, o: { listingId?: string | null } = {}): string {
  const q = ["tab=command", "design=gallery"]
  if (purpose && isGalleryPurpose(purpose)) q.push(`for=${purpose}`)
  if (o.listingId && GALLERY_UUID.test(o.listingId)) q.push(`listing=${o.listingId}`)
  return `/dashboard/marketing/studio?${q.join("&")}`
}
/** PURE — THE ONE READER of that link: a purpose outside the vocabulary reads as none (the whole gallery), a listing that is not a
 *  uuid reads as none (the store then reads a uuid through the listing scope and refuses one the actor may not use). */
export function readDesignGalleryRequest(q: { purpose?: unknown; listingId?: unknown } | null | undefined): { purpose: DesignGalleryPurpose | null; listingId: string | null } {
  const purpose: unknown = q?.purpose, listingId: unknown = q?.listingId
  return { purpose: isGalleryPurpose(purpose) ? purpose : null, listingId: typeof listingId === "string" && GALLERY_UUID.test(listingId) ? listingId : null }
}
