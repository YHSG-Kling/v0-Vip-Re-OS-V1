/**
 * DocuSign Provider Implementation
 *
 * Wraps DocuSign eSignature REST API v2.1.
 * https://developers.docusign.com/docs/esign-rest-api/reference/envelopes/
 *
 * Credentials shape (platform_credentials row):
 *   api_key     — DocuSign OAuth access token (Bearer). Brokerage admin
 *                 authorizes our app via DocuSign's consent flow; token is
 *                 stored here. Refresh flow is a separate concern outside
 *                 this class.
 *   account_id  — DocuSign Account ID (the X-DocuSign-AccountId header).
 *   config.base_uri — Optional. Defaults to https://www.docusign.net (prod).
 *                     Use https://demo.docusign.net for sandbox.
 *
 * Endpoint shape:
 *   POST /restapi/v2.1/accounts/{accountId}/envelopes        → envelopeId
 *   POST /restapi/v2.1/accounts/{accountId}/envelopes/{id}/documents
 *   POST /restapi/v2.1/accounts/{accountId}/envelopes/{id}/recipients
 *   PUT  /restapi/v2.1/accounts/{accountId}/envelopes/{id}   (status=sent)
 *   GET  /restapi/v2.1/accounts/{accountId}/envelopes/{id}
 *   GET  /restapi/v2.1/accounts/{accountId}/envelopes/{id}/documents
 *   GET  /restapi/v2.1/accounts/{accountId}/envelopes/{id}/documents/{combined|certificate}
 *   PUT  /restapi/v2.1/accounts/{accountId}/envelopes/{id}   (status=voided)
 */

import type {
  ITransactionProvider,
  CreateTransactionRequest,
  CreateTransactionResponse,
  AttachFormsRequest,
  AttachFormsResponse,
  SendForSignatureRequest,
  SendForSignatureResponse,
  SignatureStatusResponse,
  SyncDocumentsRequest,
  SyncDocumentsResponse,
  VoidTransactionRequest,
  VoidTransactionResponse,
  UploadDocumentRequest,
  UploadDocumentResponse,
  ProviderDocument,
  ListFormsRequest,
  ListFormsResponse,
  ProviderForm,
} from "./transaction-provider.interface"
import { callConnector, type GatewayResponse } from "@/lib/agentic-os/connector-gateway"

/** DocuSign counts expiration in whole days from sending; rounded up, so the signer's own time (checked on completion) decides the hours. */
function expiryNotification(signBy: string) {
  const days = Math.max(1, Math.ceil((Date.parse(signBy) - Date.now()) / 86_400_000))
  return { useAccountDefaults: "false", expirations: { expireEnabled: "true", expireAfter: String(days), expireWarn: "0" } }
}

/** DocuSign's own error code (ENVELOPE_INVALID_STATUS …), which its message text does not carry. */
const errorCodeOf = (r: { errorBody?: unknown }) => { const c = (r.errorBody as { errorCode?: string } | null | undefined)?.errorCode; return c ? `${c} ` : "" }

/** DocuSign refuses (does not truncate) an email subject over 100 characters — EnvelopeDefinition.emailSubject, eSignature REST v2.1. */
const subjectLine = (s: string): string => (s.length <= 100 ? s : `${s.slice(0, 97)}...`)

export class DocusignProvider implements ITransactionProvider {
  readonly name = "docusign"

  private accessToken: string
  private accountId:   string
  private baseUri:     string

  constructor(credentials: { apiKey: string; profileId: string; baseUri?: string }) {
    if (!credentials?.apiKey)    throw new Error("DocuSign: access token required (api_key)")
    if (!credentials?.profileId) throw new Error("DocuSign: account_id required (profileId)")
    this.accessToken = credentials.apiKey
    this.accountId   = credentials.profileId
    this.baseUri     = (credentials.baseUri ?? "https://www.docusign.net").replace(/\/$/, "")
  }

  /** Single egress choke point — every DocuSign API call leaves through the connector-gateway
   *  (Bearer OAuth token). Arbitrary form/document URL downloads are NOT provider calls and stay
   *  on plain fetch. */
  private request<T = any>(
    subpath: string,
    opts: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; query?: Record<string, string>; responseType?: "arraybuffer" } = {},
  ): Promise<GatewayResponse<T>> {
    return callConnector<T>({
      connector: "docusign",
      baseUrl: this.baseUri,
      path: `restapi/v2.1/accounts/${this.accountId}${subpath}`,
      method: opts.method,
      body: opts.body,
      query: opts.query,
      ...(opts.responseType ? { responseType: opts.responseType, timeoutMs: 60_000 } : {}),
      auth: { style: "bearer", token: this.accessToken },
    })
  }

  async createTransaction(request: CreateTransactionRequest): Promise<CreateTransactionResponse> {
    try {
      // Create a draft envelope; documents + recipients are added in
      // subsequent calls so the AI cockpit can stream them in.
      const res = await this.request<{ envelopeId?: string }>("/envelopes", {
        method: "POST",
        body: {
          emailSubject: subjectLine(`${request.propertyAddress} — ${request.transactionType === "purchase" ? "Purchase Agreement" : "Listing Agreement"}`),
          emailBlurb:   `This is a real estate transaction envelope for ${request.propertyAddress}.`,
          status:       "created",   // 'created' = draft; flips to 'sent' on sendForSignature
        },
      })
      if (!res.ok) {
        return { success: false, error: `DocuSign createEnvelope ${res.status}: ${res.error}` }
      }
      if (!res.data?.envelopeId) {
        return { success: false, error: "DocuSign returned no envelopeId" }
      }
      return { success: true, externalTransactionId: res.data.envelopeId }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign createTransaction failed" }
    }
  }

  async attachForms(request: AttachFormsRequest): Promise<AttachFormsResponse> {
    try {
      let attached = 0
      // DocuSign documents must be base64 + named. When formUrl is provided,
      // fetch + base64. When only formData is provided, we synthesize a single
      // text document with the JSON fields rendered — DocuSign requires byte
      // content for every doc.
      const documents: Array<Record<string, unknown>> = []
      for (let i = 0; i < request.forms.length; i++) {
        const form = request.forms[i]
        let documentBase64: string | null = null
        let fileExtension = "pdf"
        if (form.formUrl) {
          const f = await callConnector<Buffer>({
            connector: "asset-download", baseUrl: "", path: "", url: form.formUrl,
            method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000,
          })
          if (!f.ok || !f.data) continue
          documentBase64 = f.data.toString("base64")
          const m = form.formUrl.match(/\.([a-zA-Z0-9]{2,5})(?:\?|#|$)/)
          if (m) fileExtension = m[1].toLowerCase()
        } else if (form.formData) {
          const txt = JSON.stringify(form.formData, null, 2)
          documentBase64 = Buffer.from(txt, "utf-8").toString("base64")
          fileExtension = "txt"
        } else {
          continue
        }
        documents.push({
          documentBase64,
          name:         form.formName,
          fileExtension,
          documentId:   String(i + 1),
        })
        attached++
      }

      if (documents.length === 0) {
        return { success: true, attachedCount: 0 }
      }

      const res = await this.request(`/envelopes/${request.externalTransactionId}/documents`, {
        method: "PUT",   // DocuSign uses PUT for bulk add
        body: { documents },
      })
      if (!res.ok) {
        return { success: false, error: `DocuSign attachForms ${res.status}: ${errorCodeOf(res)}${res.error}` }
      }
      return { success: true, attachedCount: attached }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign attachForms failed" }
    }
  }

  /** Add the signers (with any placement tabs) to a DRAFT envelope. Shared by the direct
   *  send below and the embedded-send path (prepareEmbeddedSend) so both place recipients
   *  and tabs the same way. */
  private async addRecipients(request: SendForSignatureRequest): Promise<SendForSignatureResponse> {
    // Group any placement tags into DocuSign's per-recipient tab buckets (pure, tested helper).
    const { docusignTabsByRecipient } = await import("@/lib/forms/esign-anchor-adapters")
    const tabsByRole = docusignTabsByRecipient((request.tags ?? []) as any)
    const signers = request.signers.map((s, i) => {
      // `recipientRole` is this platform's own label, not a property of a DocuSign tab: it is not sent.
      const tabs = tabsByRole[s.role] && Object.fromEntries(Object.entries(tabsByRole[s.role]).map(([group, list]) => [group, (list as Array<Record<string, unknown>>).map(({ recipientRole: _ours, ...tab }) => tab)]))
      return {
        email:        s.email,
        name:         s.name,
        recipientId:  String(i + 1),
        routingOrder: String(i + 1),
        roleName:     s.role,
        ...(tabs ? { tabs } : {}),
      }
    })
    const recipientsRes = await this.request(`/envelopes/${request.externalTransactionId}/recipients`, {
      method: "POST",
      body: { signers },
    })
    if (!recipientsRes.ok) {
      return { success: false, error: `DocuSign addRecipients ${recipientsRes.status}: ${errorCodeOf(recipientsRes)}${recipientsRes.error}` }
    }
    return { success: true }
  }

  /**
   * EMBEDDED SENDING (lane 88C — owner: "connect to their esign provider in an iframe … to
   * send the forms that were just filled out"). Adds the recipients to the DRAFT envelope
   * WITHOUT sending, then asks DocuSign for a one-time SENDER VIEW url
   * (EnvelopeViews:createSender, viewAccess "envelope" — scoped to this one envelope;
   * DocuSign documents the sender view as iframe-capable). The agent reviews tabs and
   * presses Send inside the platform window; completion arrives on the existing DocuSign
   * Connect webhook, keyed on the envelope id stamped at draft time.
   * The envelope MUST still be in 'created' (draft) state — DocuSign refuses otherwise.
   */
  async prepareEmbeddedSend(
    request: SendForSignatureRequest,
    returnUrl: string,
  ): Promise<{ success: boolean; senderViewUrl?: string; error?: string }> {
    try {
      const added = await this.addRecipients(request)
      if (!added.success) return { success: false, error: added.error }
      // the agent presses Send in DocuSign's window, so the expiration is put on the draft first
      if (request.signBy) {
        const set = await this.request(`/envelopes/${request.externalTransactionId}`, { method: "PUT", body: { notification: expiryNotification(request.signBy) } })
        if (!set.ok) return { success: false, error: `DocuSign setExpiration ${set.status}: ${set.error}` }
      }
      const view = await this.request<{ url?: string }>(`/envelopes/${request.externalTransactionId}/views/sender`, {
        method: "POST",
        body: {
          returnUrl,
          viewAccess: "envelope",
          settings: { startingScreen: "Tagger", showBackButton: "false", showDiscardAction: "false" },
        },
      })
      if (!view.ok || !view.data?.url) {
        return { success: false, error: `DocuSign createSenderView ${view.status}: ${errorCodeOf(view)}${view.error ?? "no url returned"}` }
      }
      return { success: true, senderViewUrl: view.data.url }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign prepareEmbeddedSend failed" }
    }
  }

  async sendForSignature(request: SendForSignatureRequest): Promise<SendForSignatureResponse> {
    try {
      // 1. Add recipients (signers) — attach the matching tabs when placement tags were supplied.
      const added = await this.addRecipients(request)
      if (!added.success) return added

      // 2. Flip status='sent' to actually email signers
      const sendRes = await this.request(`/envelopes/${request.externalTransactionId}`, {
        method: "PUT",
        body: {
          status:       "sent",
          emailSubject: subjectLine(request.message ?? "Please review and sign"),
          ...(request.signBy ? { notification: expiryNotification(request.signBy) } : {}),
        },
      })
      if (!sendRes.ok) {
        return { success: false, error: `DocuSign sendEnvelope ${sendRes.status}: ${errorCodeOf(sendRes)}${sendRes.error}` }
      }
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign sendForSignature failed" }
    }
  }

  async getSignatureStatus(externalTransactionId: string): Promise<SignatureStatusResponse> {
    try {
      const res = await this.request<{ signers?: any[] }>(`/envelopes/${externalTransactionId}/recipients`)
      if (!res.ok) {
        return { success: false, total: 0, signed: 0, pending: 0, percentComplete: 0, error: `DocuSign getRecipients ${res.status}` }
      }
      const signers: any[] = res.data?.signers ?? []
      const total = signers.length
      const signed = signers.filter(s => s.status === "completed" || s.status === "signed").length
      const times = signers.map(s => Date.parse(s.signedDateTime ?? "")).filter(Number.isFinite)
      return {
        success: true,
        lastSignedAt: times.length && times.length === total ? new Date(Math.max(...times)).toISOString() : null,
        total,
        signed,
        pending: total - signed,
        percentComplete: total > 0 ? Math.round((signed / total) * 100) : 0,
      }
    } catch (err: any) {
      return { success: false, total: 0, signed: 0, pending: 0, percentComplete: 0, error: err?.message }
    }
  }

  async voidTransaction(request: VoidTransactionRequest): Promise<VoidTransactionResponse> {
    try {
      const res = await this.request(`/envelopes/${request.externalTransactionId}`, {
        method: "PUT",
        body: {
          status:       "voided",
          voidedReason: request.reason ?? "Cancelled by agent",
        },
      })
      if (!res.ok) {
        return { success: false, error: `DocuSign voidEnvelope ${res.status}: ${res.error}` }
      }
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign voidTransaction failed" }
    }
  }

  async uploadDocument(request: UploadDocumentRequest): Promise<UploadDocumentResponse> {
    try {
      const f = await callConnector<Buffer>({
        connector: "asset-download", baseUrl: "", path: "", url: request.documentUrl,
        method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000,
      })
      if (!f.ok || !f.data) {
        return { success: false, error: `Could not fetch document from ${request.documentUrl}` }
      }
      const documentBase64 = f.data.toString("base64")
      const m = request.documentUrl.match(/\.([a-zA-Z0-9]{2,5})(?:\?|#|$)/)
      const fileExtension = m ? m[1].toLowerCase() : "pdf"
      const documentId = String(Date.now())

      const res = await this.request(`/envelopes/${request.externalTransactionId}/documents`, {
        method: "PUT",
        body: {
          documents: [{ documentBase64, name: request.documentName, fileExtension, documentId }],
        },
      })
      if (!res.ok) {
        return { success: false, error: `DocuSign uploadDocument ${res.status}: ${res.error}` }
      }
      return { success: true, externalDocumentId: documentId }
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign uploadDocument failed" }
    }
  }

  async listForms(request: ListFormsRequest): Promise<ListFormsResponse> {
    try {
      // DocuSign's form library lives as Templates. /templates returns the
      // account's saved templates which can be reused as offer/listing forms.
      const query: Record<string, string> = { count: String(request.pageSize ?? 100), order_by: "name", start_position: String(Number(request.cursor ?? 0) || 0) }
      if (request.query) query.search_text = request.query

      const res = await this.request<{ envelopeTemplates?: any[]; totalSetSize?: string; endPosition?: string }>("/templates", { query })
      if (!res.ok) {
        return { success: false, status: res.status, error: `DocuSign listTemplates ${res.status}: ${res.error}` }
      }
      let forms: ProviderForm[] = (res.data?.envelopeTemplates ?? []).map((t: any) => {
        const name = String(t.name ?? "Template")
        // Infer state + category from template name when possible (DocuSign
        // doesn't expose structured taxonomy on templates).
        const stateMatch = name.match(/\b([A-Z]{2})\b/)
        const lower = name.toLowerCase()
        const category: ProviderForm["category"] =
          lower.includes("listing")  ? "listing"
          : lower.includes("offer") || lower.includes("purchase") ? "offer"
          : lower.includes("addendum")   ? "addendum"
          : lower.includes("disclosure") ? "disclosure"
          : lower.includes("agency")     ? "agency" : "other"
        return {
          formId:    t.templateId,
          name,
          issuer:    t.owner?.userName,
          stateCode: stateMatch ? stateMatch[1] : undefined,
          category,
          version:   t.lastModified,
        }
      })
      // Optional client-side filter — DocuSign API doesn't accept state filter.
      if (request.stateCode) {
        const sc = request.stateCode.toUpperCase()
        forms = forms.filter(f => !f.stateCode || f.stateCode === sc)
      }
      if (request.category) {
        forms = forms.filter(f => f.category === request.category)
      }
      const total = Number(res.data?.totalSetSize), end = Number(res.data?.endPosition); return { success: true, forms, total: Number.isFinite(total) ? total : null, nextCursor: Number.isFinite(total) && Number.isFinite(end) && end + 1 < total ? String(end + 1) : null } // wave 156 (156C): pages by start_position until totalSetSize
    } catch (err: any) {
      return { success: false, error: err?.message ?? "DocuSign listForms failed" }
    }
  }

  /** EnvelopeDocuments:get — the file itself, with this account's token. `combined` = every signed document in one PDF
   *  (certificate excluded; it is retrieved and kept on its own as `certificate`, the Certificate of Completion). */
  private async downloadDocument(envelopeId: string, documentId: "combined" | "certificate"): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
    const res = await this.request<Buffer>(`/envelopes/${envelopeId}/documents/${documentId}`, {
      responseType: "arraybuffer",
      ...(documentId === "combined" ? { query: { certificate: "false" } } : {}),
    })
    if (!res.ok || !res.data?.length) return { ok: false, error: `DocuSign getDocument(${documentId}) ${res.status}: ${res.error ?? "empty file"}` }
    return { ok: true, bytes: new Uint8Array(res.data) }
  }

  /**
   * COMPLETION IS THE ENVELOPE'S STATUS. EnvelopeDocuments:list returns no status or signed field, and its `uri` is relative to
   * the account's API root and needs the bearer token — so it is never handed on as a link. Only `status === "completed"` on
   * the envelope itself releases the signed PDF and the certificate (each as an authenticated `download`).
   */
  async syncDocuments(request: SyncDocumentsRequest): Promise<SyncDocumentsResponse> {
    try {
      const id = request.externalTransactionId
      const env = await this.request<{ status?: string; completedDateTime?: string }>(`/envelopes/${id}`)
      if (!env.ok) {
        return { success: false, syncedCount: 0, documents: [], error: `DocuSign getEnvelope ${env.status}: ${env.error}` }
      }
      const completed = String(env.data?.status ?? "").toLowerCase() === "completed"
      const res = await this.request<{ envelopeDocuments?: any[] }>(`/envelopes/${id}/documents`)
      if (!res.ok) {
        return { success: false, syncedCount: 0, documents: [], error: `DocuSign listDocuments ${res.status}` }
      }
      const listed = (res.data?.envelopeDocuments ?? []).filter((d: any) => d.type !== "summary" && d.documentId !== "certificate")
      const content: ProviderDocument[] = listed.map((d: any) => ({
        externalDocumentId: d.documentId,
        documentName:       d.name,
        folderName:         "Documents",
        isSigned:           completed,
      }))
      const at = env.data?.completedDateTime
      const retained: ProviderDocument[] = !completed ? [] : [
        {
          externalDocumentId: "combined",
          documentName:       `Signed - ${listed.map((d: any) => String(d.name ?? "").replace(/\.[a-z0-9]{2,5}$/i, "")).filter(Boolean).join(", ").slice(0, 150) || "envelope"}.pdf`,
          folderName:         "Documents",
          isSigned:           true,
          uploadedAt:         at,
          download:           () => this.downloadDocument(id, "combined"),
        },
        {
          externalDocumentId: "certificate",
          documentName:       "Certificate of Completion.pdf",
          folderName:         "Certificate of Completion",
          isSigned:           true,
          uploadedAt:         at,
          download:           () => this.downloadDocument(id, "certificate"),
        },
      ]
      const documents = [...retained, ...content]
      return { success: true, documents, syncedCount: documents.length }
    } catch (err: any) {
      return { success: false, syncedCount: 0, documents: [], error: err?.message }
    }
  }
}
