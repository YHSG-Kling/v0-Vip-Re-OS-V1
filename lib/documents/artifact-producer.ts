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
 * WHO. Tenant from the caller (the session upstream — never a body). Preparing for an agent and approving for an agent both go
 * through authorizeArtifactActor: the principal agent themselves, or a seat the EXISTING marketing approval rule admits over that
 * agent's work (lib/kernel/approval-authority.ts decideMarketingApproval — team lead, in-scope brokerage admin roster, assigned
 * compliance), or (prepare only) an AGENT-SPECIFIC delegation on the actor's own active membership
 * (organization_members.permissions.marketing_delegation.for_agent_user_ids). A brokerage- or team-wide delegation does not let
 * someone put words in one agent's mouth. A delegate's draft is HELD at approval and delivery once the delegation is revoked.
 *
 * Not "server-only": every collaborator is a seam (client, host, authorize, now) so scripts/wave157-d-guard.ts drives it in memory
 * with real PDF bytes. Never throws.
 */
import { verifyPdfBytes, ARTIFACT_PDF_PRODUCER, ARTIFACT_PDF_PRODUCER_VERSION, type RenderedArtifactPdf } from "./artifact-pdf"
import { GENERATED_DOCUMENT_BUCKET, isDocumentClassBucket } from "@/lib/storage/document-buckets"
import { toDocumentRef } from "@/lib/storage/signed-doc-url"

type Db = { from: (t: string) => any; storage?: any }

export const ARTIFACT_KINDS = ["book_edition", "presentation_deck"] as const
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number]
export const ARTIFACT_PRIVACY_CLASSES = ["public_marketing", "private_client"] as const
export type ArtifactPrivacyClass = (typeof ARTIFACT_PRIVACY_CLASSES)[number]
export const ARTIFACT_STATES = ["draft", "render_failed", "rendered_verified", "approved", "delivered"] as const
export type ArtifactState = (typeof ARTIFACT_STATES)[number]
/** Where an approved artifact can go. Each is a SEPARATE outbound act with its own receipt — the artifact is not the channel. */
export const ARTIFACT_DELIVERY_CHANNELS = ["email", "portal", "lead_magnet", "web", "direct_mail", "presented_in_person"] as const
export type ArtifactDeliveryChannel = (typeof ARTIFACT_DELIVERY_CHANNELS)[number]
/** Channels that put the file where anyone can reach it — never for private client material. */
export const PUBLIC_DELIVERY_CHANNELS: ReadonlySet<string> = new Set(["lead_magnet", "web"])
/** The one bucket artifacts are stored in (document-class; asserted before every upload). */
export const ARTIFACT_STORAGE_BUCKET = GENERATED_DOCUMENT_BUCKET

export interface ArtifactDelivery { channel: string; at: string; receipt: string; by: string | null; sha256: string; source: "recorded" | "lead_magnet_promise" }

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
  detail: Record<string, unknown>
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
  purpose: "prepare" | "approve"
}
export type ArtifactAuthorizer = (svc: Db, q: ArtifactAuthorityQuery) => Promise<{ ok: true; basis: string } | { ok: false; reason: string }>

/** The agent-specific delegation key on organization_members.permissions.marketing_delegation (lane 157B owns the grant door). */
export const AGENT_DELEGATION_FIELD = "for_agent_user_ids"

/** DEFAULT: the principal; else the EXISTING marketing approval rule over the principal's work; else (prepare) an agent-specific delegation. */
export const authorizeArtifactActor: ArtifactAuthorizer = async (svc, q) => {
  if (!q.actorUserId || !q.brokerageId || !q.principalUserId) return { ok: false, reason: "No signed-in person, workspace or agent — nothing can be prepared or approved." }
  if (q.actorUserId === q.principalUserId) return { ok: true, basis: "the principal agent" }
  try {
    const { loadMarketingApproverFacts, decideMarketingApproval } = await import("@/lib/kernel/approval-authority")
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
    if (d.ok) return { ok: true, basis: d.basis.join(", ") }
    if (q.purpose === "prepare") {
      const mem = await svc.from("organization_members").select("id, permissions").eq("brokerage_id", q.brokerageId).eq("user_id", q.actorUserId).is("revoked_at", null)
      if (mem.error) return { ok: false, reason: "Your delegations could not be read — nothing is authorized until they can." }
      for (const m of (mem.data ?? []) as Array<{ permissions: Record<string, any> | null }>) {
        const del = m.permissions?.marketing_delegation
        const forAgents: unknown = del?.[AGENT_DELEGATION_FIELD]
        const may: unknown = del?.may
        if (Array.isArray(forAgents) && forAgents.includes(q.principalUserId) && Array.isArray(may) && may.includes("prepare")) return { ok: true, basis: "delegated to prepare for this agent" }
      }
    }
    return { ok: false, reason: q.purpose === "prepare" ? "You can prepare material for yourself, or for an agent you lead, oversee or hold a delegation for — not for this agent." : d.reason }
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
  render: () => Promise<RenderedArtifactPdf>
}

export interface ProduceArtifactDeps {
  client?: Db
  now?: Date
  /** Upload the bytes to (bucket, path); returns the stored reference. Default: hostRenderedMedia into ARTIFACT_STORAGE_BUCKET. */
  host?: (svc: Db, bucket: string, path: string, bytes: Uint8Array) => Promise<string>
}

export type ProduceArtifactResult =
  | { ok: true; documentId: string; record: ArtifactRecord; state: ArtifactState; reused: boolean }
  | { ok: false; state: "render_failed" | "refused"; error: string }

const defaultHost: NonNullable<ProduceArtifactDeps["host"]> = async (svc, bucket, path, bytes) => {
  const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
  return hostRenderedMedia(svc, path, Buffer.from(bytes), "application/pdf", bucket)
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}

const ROW_COLUMNS = "id, brokerage_id, agent_id, contact_id, listing_id, document_type, blob_url, file_name, file_size, metadata, created_at"

/** Every version of one source's artifact, newest first (tenant-pinned; a refused read is an error, never "none"). */
export async function readArtifactVersions(svc: Db, brokerageId: string, kind: ArtifactKind, sourceId: string): Promise<{ ok: true; rows: Array<{ id: string; record: ArtifactRecord; row: Record<string, any> }> } | { ok: false; error: string }> {
  const { data, error } = await svc.from("generated_documents").select(ROW_COLUMNS).eq("brokerage_id", brokerageId).eq("document_type", kind).eq("metadata->>source_id", sourceId).limit(200)
  if (error) return { ok: false, error: `the artifact's versions could not be read (${error.message})` }
  const rows = ((data ?? []) as Array<Record<string, any>>)
    .map((r) => ({ id: String(r.id), record: (r.metadata?.artifact ?? null) as ArtifactRecord | null, row: r }))
    .filter((r): r is { id: string; record: ArtifactRecord; row: Record<string, any> } => !!r.record && typeof r.record.version === "number")
    .sort((a, b) => b.record.version - a.record.version)
  return { ok: true, rows }
}

/**
 * Render → re-open and measure the bytes → store them (document-class bucket) → record ONE generated_documents row for this
 * version. The same bytes as the newest version are not stored twice (the existing row is returned, reused:true). A render that
 * throws or whose bytes do not re-open writes NOTHING and returns render_failed; the ledger row records the failure.
 */
export async function produceArtifact(args: ProduceArtifactArgs, deps: ProduceArtifactDeps = {}): Promise<ProduceArtifactResult> {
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
    const prior = await readArtifactVersions(svc, args.brokerageId, args.kind, args.source.id)
    if (!prior.ok) return { ok: false, state: "refused", error: prior.error }
    const newest = prior.rows[0] ?? null
    if (newest && newest.record.sha256 === evidence.sha256 && !newest.record.superseded_by) {
      return { ok: true, documentId: newest.id, record: newest.record, state: artifactStateOf(newest.record).state, reused: true }
    }
    const version = (newest?.record.version ?? 0) + 1
    // 4 · STORE (document-class bucket, docref reference — signed on read through the session door)
    const path = `client-docs/${args.brokerageId}/artifacts/${args.kind}/${args.source.id}/v${version}-${evidence.sha256.slice(0, 12)}.pdf`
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
    }
    const fileName = `${args.kind}-v${version}.pdf`
    const { data: ins, error: insErr } = await svc.from("generated_documents").insert({
      brokerage_id: args.brokerageId, agent_id: args.principalAgentId, contact_id: args.contactId ?? null, listing_id: args.listingId ?? null,
      document_type: args.kind, blob_url: ref, file_name: fileName, file_size: evidence.byteSize,
      metadata: { title: args.title, source_id: args.source.id, source_table: args.source.table, artifact: record },
    }).select("id").single()
    if (insErr || !ins) {
      // The bytes are stored but nothing records them: undo the object rather than leave an orphan nobody can find.
      try { await svc.storage?.from(ARTIFACT_STORAGE_BUCKET)?.remove?.([path]) } catch { /* the error below says why */ }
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
        brokerageId: args.brokerageId, action: "marketing.artifact.produce", actor: { type: "user", userId: args.preparedBy },
        subject: { type: args.source.table, id: args.source.id }, reasonCode: "HUMAN_REQUESTED",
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
  const { data, error } = await svc.from("users").select("user_type").eq("id", rec.prepared_by).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, reason: "the preparer's seat could not be read" }
  if (!data) return { ok: false, reason: "the person who prepared it is no longer in this workspace" }
  const a = await authorize(svc, { brokerageId, actorUserId: rec.prepared_by, actorUserType: (data as { user_type?: string | null }).user_type ?? null, principalUserId: rec.principal_user_id, contactId: row.contact_id ?? null, purpose: "prepare" })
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
    const who = await authorize(svc, { brokerageId: input.brokerageId, actorUserId: input.approverUserId, actorUserType: input.approverUserType, principalUserId: record.principal_user_id, contactId: row.contact_id ?? null, purpose: "approve" })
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
    const promoted = record.kind === "book_edition" ? await (deps.promote ?? promoteBookEdition)(svc, input.brokerageId, next, input.documentId).catch((e) => ({ promoted: false, note: (e as Error)?.message ?? String(e) })) : null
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
export async function promoteBookEdition(svc: Db, brokerageId: string, rec: ArtifactRecord, documentId: string): Promise<{ promoted: boolean; note: string }> {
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

export interface RecordDeliveryInput { brokerageId: string; documentId: string; channel: string; receipt: string; actorUserId: string | null }

/**
 * Record ONE outbound delivery of an approved artifact (the channel's own door sends; this records its receipt). Refused: not
 * approved / approval stale / superseded; a private client file on a public channel; a held delegate draft; no receipt.
 */
export async function recordArtifactDelivery(input: RecordDeliveryInput, deps: { client?: Db; now?: Date; authorize?: ArtifactAuthorizer } = {}): Promise<{ ok: true; record: ArtifactRecord } | { ok: false; held?: boolean; error: string }> {
  try {
    const svc = await db(deps.client)
    if (!(ARTIFACT_DELIVERY_CHANNELS as readonly string[]).includes(input.channel)) return { ok: false, error: `Unknown delivery channel '${input.channel}'.` }
    if (!String(input.receipt ?? "").trim()) return { ok: false, error: "A delivery is recorded only with the channel's receipt." }
    const one = await readOne(svc, input.brokerageId, input.documentId)
    if (!one.ok) return one
    const { row, record } = one
    const st = artifactStateOf(record)
    if (st.superseded) return { ok: false, error: "A newer version of this file exists — the old one is not delivered again." }
    if (st.state !== "approved" && st.state !== "delivered") return { ok: false, error: `Not delivered: the file is ${st.state} (${st.reason}).` }
    if (record.privacy_class === "private_client" && PUBLIC_DELIVERY_CHANNELS.has(input.channel)) return { ok: false, error: "Private client material never goes to a public lead magnet or web page." }
    const prep = await preparerStillAuthorized(svc, input.brokerageId, record, row, deps.authorize ?? authorizeArtifactActor)
    if (!prep.ok) return { ok: false, held: true, error: `Held: ${prep.reason}.` }
    const now = (deps.now ?? new Date()).toISOString()
    const receipt = String(input.receipt).slice(0, 300)
    const next: ArtifactRecord = { ...record, deliveries: [...(record.deliveries ?? []), { channel: input.channel, at: now, receipt, by: input.actorUserId, sha256: record.sha256, source: "recorded" }] }
    // WAVE 157 (157J — W157-35, LAW 5): the delivery receipt is an EXECUTED ledger row about the person it reached (the document's
    // contact, when it names one), so the ONE outcome attribution (lib/intelligence/roi-ledger.ts attributeOutcomesToLedger — executed
    // rows only) can credit a delivered artifact and never a draft. Keyed per document version + channel + receipt: a replayed receipt
    // records nothing twice.
    const recipient = typeof row.contact_id === "string" && row.contact_id ? row.contact_id : null
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const err = await withActionLedger<string | null>(
      {
        brokerageId: input.brokerageId, action: "marketing.artifact.deliver",
        actor: input.actorUserId ? { type: "user", userId: input.actorUserId } : { type: "system", managerKey: "campaign_orchestrator" },
        subject: recipient ? { type: "contact", id: recipient } : { type: "generated_document", id: input.documentId },
        reasonCode: "HUMAN_REQUESTED", riskClass: "COMMUNICATION", systemSource: "artifact_pdf", channel: input.channel,
        reasonDetail: `${record.kind} v${record.version} delivered by ${input.channel}`.slice(0, 500),
        idempotencyKey: `artifact.deliver:${input.documentId}:${record.sha256.slice(0, 16)}:${input.channel}:${receipt.slice(0, 160)}`,
        detail: { document_id: input.documentId, kind: record.kind, version: record.version, sha256: record.sha256, channel: input.channel, receipt, privacy_class: record.privacy_class },
      },
      () => writeRecord(svc, input.brokerageId, row, next),
      { settle: (e) => e ? { status: "failed", outcome: "delivery_not_recorded", error: e } : { status: "executed", outcome: "artifact_delivered", providerRef: receipt }, replay: (c) => c.kind === "replay" ? null : `the ledger did not admit this delivery receipt (${c.kind})` },
      { client: svc as never, now: deps.now },
    )
    if (err) return { ok: false, error: err }
    const fresh = await readOne(svc, input.brokerageId, input.documentId)
    return { ok: true, record: fresh.ok ? fresh.record : next }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/** Delivery receipts the EXISTING lead-magnet spine wrote for these documents (a promise delivered with the document). */
export async function readPromiseDeliveries(svc: Db, brokerageId: string, records: Array<{ documentId: string; sha256: string }>): Promise<Map<string, ArtifactDelivery[]>> {
  const out = new Map<string, ArtifactDelivery[]>()
  if (!records.length) return out
  const ids = records.map((r) => r.documentId)
  const { data, error } = await svc.from("lead_magnet_promises").select("id, status, delivered_at, delivered_via, asset_ref").eq("brokerage_id", brokerageId).eq("status", "delivered").in("asset_ref->>document_id", ids).limit(2000)
  if (error) return out
  const shaOf = new Map(records.map((r) => [r.documentId, r.sha256]))
  for (const p of (data ?? []) as Array<{ id: string; delivered_at: string | null; delivered_via: string | null; asset_ref: Record<string, any> | null }>) {
    const docId = String(p.asset_ref?.document_id ?? "")
    if (!shaOf.has(docId)) continue
    const list = out.get(docId) ?? []
    list.push({ channel: "lead_magnet", at: p.delivered_at ?? "", receipt: `lead_magnet_promises:${p.id}:${p.delivered_via ?? "delivered"}`, by: null, sha256: shaOf.get(docId)!, source: "lead_magnet_promise" })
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
}

/** Tenant-pinned; a seat outside the admin roster sees only artifacts that speak for them (agent_id = their agents.id). */
export async function listArtifacts(svc: Db, scope: { brokerageId: string; agentId: string | null; seeAll: boolean }): Promise<{ ok: true; items: ArtifactListing[] } | { ok: false; error: string }> {
  let q = svc.from("generated_documents").select(ROW_COLUMNS).eq("brokerage_id", scope.brokerageId).in("document_type", [...ARTIFACT_KINDS])
  if (!scope.seeAll) {
    if (!scope.agentId) return { ok: true, items: [] }
    q = q.eq("agent_id", scope.agentId)
  }
  const { data, error } = await q.order("created_at", { ascending: false }).limit(100)
  if (error) return { ok: false, error: `Your books and presentations could not be read (${error.message}).` }
  const rows = ((data ?? []) as Array<Record<string, any>>).filter((r) => r.metadata?.artifact)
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
      }
    }),
  }
}
