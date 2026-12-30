/**
 * Provider Abstraction Interface
 * 
 * Supports: Dotloop, SkySlope, FormSimplicity, BrokerMint
 * 
 * Provider is TRANSPORT ONLY:
 * - Loop creation
 * - Form attachment
 * - Signature requests
 * - Document sync
 * - Void transaction
 * 
 * Provider does NOT handle:
 * - Compliance scans
 * - Commission calculation
 * - CDA
 * - Accounting
 * - Lifecycle transitions
 */

export interface ProviderDocument {
  externalDocumentId: string
  documentName: string
  folderName: string
  isSigned: boolean
  url?: string
  /** The provider's bytes, fetched with the adapter's OWN credential. Set when the file is only reachable authenticated (DocuSign):
   *  such a document carries no `url`, and a consumer retains it through lib/esign-webhooks/retain-provider-document.ts. */
  download?: () => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }>
  signers?: Array<{
    name: string
    email: string
    role: string
    signedAt?: string
    /** OPTIONAL (wave 157, 157O.1 round 3): the provider's own count of initial fields assigned to this recipient on this document,
     *  and how many it reports completed. Only an adapter that READS the provider's initial tabs sets these; absent = the provider
     *  attested nothing about initials (the addendum completion then records none and holds for a reviewer). No adapter sets them yet. */
    initialsRequired?: number
    initialsCompleted?: number
  }>
  uploadedAt?: string
  lastModified?: string
}

/**
 * NOTE ON THE ABSENT agentId. This contract used to declare `agentId: string`.
 * All six implementations — dotloop, skyslope, formsimplicity, brokermint,
 * docusign, authentisign — ignored it, and every caller computed a value to
 * satisfy the type. Each provider scopes the transaction by the account in its
 * OWN credentials (dotloop, for instance, posts to /profile/{profileId}/loop
 * using the profileId stored with the API key), so there is no id for the
 * caller to supply. A required field that nothing reads is worse than no field:
 * it reads as wiring, and the next person to add a provider will assume the
 * agent identity arrives here when it never has. Removed rather than wired,
 * because wiring it would invent a requirement no provider actually has.
 */
export interface CreateTransactionRequest {
  propertyAddress: string
  transactionType: "purchase" | "listing"
  contactId?: string
  listingId?: string
  transactionId?: string
  purchasePrice?: number
  estimatedCloseDate?: string
}

export interface CreateTransactionResponse {
  success: boolean
  externalTransactionId?: string
  error?: string
}

export interface AttachFormsRequest {
  externalTransactionId: string
  forms: Array<{
    formName: string
    formUrl?: string
    formData?: Record<string, any>
  }>
}

export interface AttachFormsResponse {
  success: boolean
  attachedCount?: number
  error?: string
}

/** A provider-agnostic signature placement tag (from lib/forms/esign-anchor-adapters anchorsForProvider).
 *  The `tab` is already shaped for the target provider's API; providers forward it into their request. */
export interface SignatureTag {
  anchorKey: string
  role: string
  type: "signature" | "initial" | "date"
  recipientRole: string
  tab: Record<string, unknown>
}

export interface SendForSignatureRequest {
  externalTransactionId: string
  documentId: string
  signers: Array<{
    email: string
    name: string
    role: string
  }>
  message?: string
  /** OPTIONAL signature/initial/date placement tags. When present, the provider places the marks at
   *  these anchors instead of relying on the agent to drag tabs in the provider UI. Provider-shaped
   *  by anchorsForProvider; absent → current behavior (manual placement in the provider). */
  tags?: SignatureTag[]
  /** When signing must be over (ISO). */
  signBy?: string
}

export interface SendForSignatureResponse {
  success: boolean
  error?: string
}

export interface SignatureStatusResponse {
  /** When the last signer signed (ISO), only when every signer has a signed time. */
  lastSignedAt?: string | null
  success: boolean
  total: number
  signed: number
  pending: number
  percentComplete: number
  error?: string
}

export interface SyncDocumentsRequest {
  externalTransactionId: string
  contactId: string
  transactionId?: string
  listingId?: string
}

export interface SyncDocumentsResponse {
  success: boolean
  documents?: ProviderDocument[]
  syncedCount?: number
  error?: string
}

export interface VoidTransactionRequest {
  externalTransactionId: string
  reason?: string
}

export interface VoidTransactionResponse {
  success: boolean
  error?: string
}

export interface UploadDocumentRequest {
  externalTransactionId: string
  documentName: string
  documentUrl: string
  folderName?: string
}

export interface UploadDocumentResponse {
  success: boolean
  externalDocumentId?: string
  error?: string
}

// ─── Provider form library ──────────────────────────────────────────────────
// Each provider hosts a library of pre-built forms (state association forms,
// brokerage-published forms, NAR forms, etc.). The FormWizard picks BOTH from
// the brokerage's uploaded storage AND from the configured provider's library.

export interface ListFormsRequest {
  /** Optional state filter — return only forms tagged for this state. */
  stateCode?: string
  /** Optional category filter — "offer" | "listing" | "addendum" | "disclosure" | "agency" */
  category?: string
  /** Provider-specific search query (form name contains). */
  query?: string
  /** Pagination — page size. Providers may cap this. Default 100. */
  pageSize?: number
  /** Pagination — the provider's opaque cursor from the previous page's `nextCursor` (wave 156, lane 156C). Absent = first page. */
  cursor?: string
}

export interface ProviderForm {
  /** Provider-internal form id (used at attach time). */
  formId:   string
  /** Human-readable name. */
  name:     string
  /** Issuing association (TAR, CAR, FAR, NAR, brokerage, ...) when known. */
  issuer?:  string
  /** Two-letter state code when the form is state-specific. */
  stateCode?: string
  /** Coarse-grained type. */
  category?: "offer" | "listing" | "addendum" | "disclosure" | "agency" | "other"
  /** Provider's own version label, useful for audit. */
  version?: string
  /** Optional URL the agent can preview before selecting. */
  previewUrl?: string
  /** County the form is specific to, when the provider tags one (wave 156, lane 156C — the directory's county filter). */
  county?: string
  /** The provider marks the form retired / superseded; never selectable. */
  retired?: boolean
  /** The provider's replacement for a retired form. */
  replacedByFormId?: string
  /** false = the provider lists the form but this account is NOT licensed to use it (never offered, refused by id). */
  licensed?: boolean
  /** Offices / teams the provider restricts the form to (empty / absent = the whole account). */
  officeIds?: string[]
  teamIds?: string[]
}

export interface ListFormsResponse {
  success: boolean
  forms?:  ProviderForm[]
  error?:  string
  /** The HTTP status of a refused call, so a refusal is classified by status and not by prose (wave 156, lane 156C). */
  status?: number | null
  /** The cursor for the next page; null/absent = the provider reported no further page (or does not page — see `total`). */
  nextCursor?: string | null
  /** The provider's own total for the query, when it reports one. */
  total?: number | null
}

/**
 * Map a provider's free-text form-category string to {@link ProviderForm}'s
 * coarse `category` union — a keyword sniff on the lowercased string, "other"
 * when nothing matches. Survivor for THREE byte-identical private copies
 * (SAME BODY census round 3, 2026-09-09), one per e-sign provider:
 *   lib/integrations/providers/authentisign-provider.ts:250 mapAuthentisignCategory
 *   lib/integrations/providers/formsimplicity-provider.ts:211 mapCategory
 *   lib/integrations/providers/skyslope-provider.ts:260 mapSkyslopeCategory
 */
export function mapProviderFormCategory(c: string | undefined): ProviderForm["category"] {
  const s = (c ?? "").toString().toLowerCase()
  if (s.includes("listing"))    return "listing"
  if (s.includes("purchase") || s.includes("offer")) return "offer"
  if (s.includes("addendum"))   return "addendum"
  if (s.includes("disclosure")) return "disclosure"
  if (s.includes("agency"))     return "agency"
  return "other"
}

/**
 * Transaction Provider Interface
 *
 * All providers must implement these 8 methods
 */
export interface ITransactionProvider {
  /**
   * Provider name (e.g., "dotloop", "skyslope")
   */
  readonly name: string

  /**
   * Create a new transaction/loop
   */
  createTransaction(request: CreateTransactionRequest): Promise<CreateTransactionResponse>

  /**
   * Attach forms to a transaction
   */
  attachForms(request: AttachFormsRequest): Promise<AttachFormsResponse>

  /**
   * Send documents for signature
   */
  sendForSignature(request: SendForSignatureRequest): Promise<SendForSignatureResponse>

  /**
   * Get signature status
   */
  getSignatureStatus(externalTransactionId: string): Promise<SignatureStatusResponse>

  /**
   * Void/cancel a transaction
   */
  voidTransaction(request: VoidTransactionRequest): Promise<VoidTransactionResponse>

  /**
   * Upload a document to the transaction
   */
  uploadDocument(request: UploadDocumentRequest): Promise<UploadDocumentResponse>

  /**
   * Sync documents from provider to internal storage
   */
  syncDocuments(request: SyncDocumentsRequest): Promise<SyncDocumentsResponse>

  /**
   * List forms available from the provider's library. The FormWizard merges
   * these with the brokerage's uploaded storage forms so the agent can pick
   * from either source.
   */
  listForms(request: ListFormsRequest): Promise<ListFormsResponse>
}
