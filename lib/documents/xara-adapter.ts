/**
 * WAVE 158 (lane 158H, T24) — XARA: A DORMANT, OPTIONAL DOCUMENT-EDITOR CONTRACT. IT MAKES ZERO CALLS.
 *
 * Evaluation (wave158 research/PROVIDER-EVIDENCE.md, read 2026-12-03): Xara's API page states custom pricing by quote, docs at
 * onboarding and a custom sandbox (VERIFIED as "custom"). The client-editor script, the server-export endpoint and the API-key
 * header named in the owner's 30 Oct 2025 PDF are NOT on any public page (NOT VERIFIED). Partner / embedding terms, SaaS seat
 * rights for tenant users, embed SSO and per-template pricing are NOT public. Shape: an embedded JS editor (SDK) plus a server
 * export REST call — not an MCP server.
 *
 * Decision: the kit's PDFs are produced by the native producer (lib/listing-presentation/meeting-kit.ts KIT_DOCUMENT_EDITOR =
 * "native_pdf_producer"), which renders every piece without Xara. This file is the typed seam a contracted Xara integration
 * would implement — and nothing in the product imports it (the kit guard asserts that). No endpoint, no key name and no network
 * code live here: an implementation is written only after the owner signs partner terms and the real API documents are in hand.
 */

/** What an optional editor may be asked to do with a document the native producer already rendered. */
export interface OptionalDocumentEditorRequest {
  brokerageId: string
  /** The generated_documents row the native producer stored — the editor never becomes the source of truth. */
  documentId: string
  documentType: string
  /** The native PDF's sha256: an edited export is a NEW version beside it, never a silent replacement. */
  sourceSha256: string
  purpose: "brand_layout_polish" | "agent_hand_edit"
}

export type OptionalDocumentEditorResult =
  | { ok: true; exportedPdf: Uint8Array; editorVersion: string }
  | { ok: false; reason: "editor_not_contracted" | "editor_unavailable" | "editor_refused"; detail: string }

export interface OptionalDocumentEditor {
  readonly key: "xara"
  /** True only when a signed partner agreement and its key exist — never inferred from an env name. */
  readonly contracted: boolean
  /** How many outbound calls this adapter has made in this process (the dormant one: always zero). */
  readonly callCount: () => number
  edit(req: OptionalDocumentEditorRequest): Promise<OptionalDocumentEditorResult>
}

/** THE DORMANT ADAPTER: answers every request "not contracted", touches no network, and counts zero calls. */
export const DORMANT_XARA_EDITOR: OptionalDocumentEditor = Object.freeze({
  key: "xara" as const,
  contracted: false,
  callCount: () => 0,
  async edit(_req: OptionalDocumentEditorRequest): Promise<OptionalDocumentEditorResult> {
    return { ok: false, reason: "editor_not_contracted", detail: "Xara is not under contract; the native PDF is the document." }
  },
})

/** The open questions the owner must close before an implementation is written (PROVIDER-EVIDENCE.md §8 question 24). */
export const XARA_OPEN_QUESTIONS = Object.freeze([
  "Public availability of the client editor API and the server export API in 2026",
  "Partner key issuance and its terms",
  "SaaS seat rights: may each tenant user open the editor under one partner agreement?",
  "Embed SSO: can our session sign a user into the embedded editor without a second login?",
  "Template pricing and data-processing terms",
] as const)
