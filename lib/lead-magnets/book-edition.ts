// lib/lead-magnets/book-edition.ts
//
// THE PRINTED EDITION OF A BOOK — chapter-by-chapter approval and the final PDF rebuilt from approved versions (wave 157,
// lane 157D; directive 157D.2: "Allow regenerate one chapter without invalidating unrelated approved content; regenerate the
// final PDF from the approved versions. An outline alone is NOT a finished book.").
//
// WHAT WAS THERE: the book pipeline (lib/lead-magnets/book-creator.ts — research → outline → chapters → fact check → edit →
// layout) writes, fact-checks and fair-housing-edits a manuscript on its own entity (book_projects, m867) and renders a REVIEW
// PDF on client-pdf (contents without page numbers, US Letter only, no QR, nothing approved per chapter). reviseBookChapter
// lets a human rewrite ONE chapter and sends the whole book back to layout. Nothing recorded which chapter TEXT a person had
// approved, so any revision put the whole book back to square one, and nothing produced a numbered, trimmed, QR-carrying
// edition.
//
// WHAT THIS ADDS (on the same entity — book_projects.project.edition, no new table):
//   · approveBookChapter — a person approves ONE chapter's current text: the fair-housing scan runs again on exactly that
//     text, an escalated chapter is refused, and a SNAPSHOT (heading, body, sha256 digest, version, who, when) is kept. A
//     later revision of that chapter changes its digest and leaves its snapshot standing (the edition still prints the
//     approved text) while saying the chapter has an unapproved newer draft; every OTHER chapter's approval is untouched.
//   · bookEditionReadiness — per chapter: approved? current text = approved text? version.
//   · produceBookEdition — every chapter must have an approved snapshot; the edition is composed FROM THE SNAPSHOTS (never the
//     working draft), branded with the author identity, numbered contents, the tracked QR to the book's own published lead-magnet
//     landing page, sources and disclaimers, rendered (lib/documents/artifact-pdf.ts renderBookPdf), verified and stored ONCE
//     in the document library (lib/documents/artifact-producer.ts produceArtifact). A new snapshot → a new version → its own
//     approval (the old approval never covers it).
//
// Tenant from the caller's SESSION (the server action). Every collaborator is a seam (scripts/wave157-d-guard.ts). Never throws.

import { createHash } from "node:crypto"
import type { BookProject } from "./book-creator"
import { loadBookRow, saveBookRow, loadDistributionForm } from "./book-entity"
import type { ClientPdfBrand } from "@/lib/documents/client-pdf"
import { renderBookPdf, loadPrintFont, type BookPageSize, type BookArtifactInput, isBookPageSize } from "@/lib/documents/artifact-pdf"
import { produceArtifact, readArtifactVersions, artifactStateOf, authorizeArtifactActor, type ArtifactAuthorizer, type ProduceArtifactDeps, type ProduceArtifactResult } from "@/lib/documents/artifact-producer"

type Db = { from: (t: string) => any; storage?: any }

export interface ApprovedChapterSnapshot { heading: string; body: string; digest: string; version: number; approved_by: string; approved_at: string }
/** The edition's LAYOUT (157D "edit without re-authoring"): which written chapters print, in which order — by their chapter
 *  number in the manuscript (so approvals keyed by that number stay valid when the order changes). Absent = all, in order. */
export interface BookEditionLayout { order: number[]; set_by: string; set_at: string }
export interface BookEditionRecord { chapters: Record<string, ApprovedChapterSnapshot>; layout?: BookEditionLayout | null; delivered_document_id?: string; delivered_version?: number; delivered_sha256?: string }

/** PURE: the chapters the edition prints, in order (manuscript chapter numbers, 1-based). @proofSeam */
export function editionOrder(project: { chapters?: unknown[] | null; edition?: BookEditionRecord | null }): number[] {
  const n = (project.chapters ?? []).length
  const order = project.edition?.layout?.order
  return Array.isArray(order) && order.length ? order.filter((c) => Number.isInteger(c) && c >= 1 && c <= n) : Array.from({ length: n }, (_, i) => i + 1)
}

/** PURE: the digest of a chapter's text — what an approval is bound to. @proofSeam */
export function chapterDigest(ch: { heading: string; body: string }): string {
  return createHash("sha256").update(`${(ch.heading ?? "").trim()}\n\n${(ch.body ?? "").trim()}`).digest("hex")
}

export interface ChapterReadiness { chapter: number; heading: string; approved: boolean; currentMatchesApproved: boolean; approvedVersion: number | null; escalated: boolean }

/** PURE: where each chapter stands for the edition. `ready` = every chapter the LAYOUT prints has an approved snapshot (a removed
 *  chapter needs none). `order` = the printed order; `included` marks each written chapter. @proofSeam */
export function bookEditionReadiness(project: Pick<BookProject, "chapters" | "needs_human_review"> & { edition?: BookEditionRecord | null }): { ready: boolean; chapters: Array<ChapterReadiness & { included: boolean; position: number | null }>; missing: number[]; newerDrafts: number[]; order: number[] } {
  const snaps = project.edition?.chapters ?? {}
  const order = editionOrder(project)
  const chapters = (project.chapters ?? []).map((c, i) => {
    const snap = snaps[String(i + 1)]
    const pos = order.indexOf(i + 1)
    return {
      chapter: i + 1, heading: c.heading, approved: !!snap, currentMatchesApproved: !!snap && snap.digest === chapterDigest(c),
      approvedVersion: snap?.version ?? null, escalated: (project.needs_human_review ?? []).includes(i + 1), included: pos >= 0, position: pos >= 0 ? pos + 1 : null,
    }
  })
  const missing = order.filter((n) => !snaps[String(n)])
  const newerDrafts = chapters.filter((c) => c.included && c.approved && !c.currentMatchesApproved).map((c) => c.chapter)
  return { ready: order.length > 0 && missing.length === 0, chapters, missing, newerDrafts, order }
}

/**
 * REORDER / REMOVE chapters of the edition (no in-PDF editing): the layout is the ordered list of manuscript chapter numbers to
 * print. Saved on the book's own record; the NEXT edition rendered from it is a new version (its content key includes the order),
 * so its approval is asked again by the checksum rule. Who: anyone who may prepare this book for its agent (authorizeArtifactActor).
 */
export async function setBookEditionLayout(input: { brokerageId: string; bookId: string; order: number[]; actorUserId: string; actorUserType: string | null }, deps: BookEditionDeps = {}): Promise<{ ok: true; order: number[]; changed: boolean } | { ok: false; error: string }> {
  try {
    const svc = await db(deps.client)
    const loaded = await loadBookRow(svc as never, input.brokerageId, { bookId: input.bookId })
    if (!loaded.ok) return { ok: false, error: loaded.error }
    const project = loaded.row.project as unknown as BookProject & { edition?: BookEditionRecord }
    const n = (project.chapters ?? []).length
    const order = (Array.isArray(input.order) ? input.order : []).map(Number)
    if (!order.length) return { ok: false, error: "Keep at least one chapter in the edition." }
    if (order.some((c) => !Number.isInteger(c) || c < 1 || c > n) || new Set(order).size !== order.length) return { ok: false, error: `Name each chapter once, by its number (1–${n}).` }
    const principal = await principalOf(svc, input.brokerageId, loaded.row.agent_id)
    if (principal.error) return { ok: false, error: principal.error }
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: principal.userId ?? loaded.row.created_by ?? input.actorUserId, purpose: "prepare", kind: "book" })
    if (!who.ok) return { ok: false, error: who.reason }
    const current = editionOrder(project)
    if (current.join(",") === order.join(",")) return { ok: true, order, changed: false }
    const now = (deps.now ?? new Date()).toISOString()
    const edition: BookEditionRecord = { ...(project.edition ?? { chapters: {} }), chapters: { ...(project.edition?.chapters ?? {}) }, layout: { order, set_by: input.actorUserId, set_at: now } }
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const err = await withActionLedger<string | null>(
      {
        brokerageId: input.brokerageId, action: "marketing.book.edition_layout", actor: { type: "user", userId: input.actorUserId },
        subject: { type: "book_project", id: input.bookId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "lead_magnets",
        reasonDetail: `edition layout ${current.join(",")} → ${order.join(",")} (${who.basis})`, detail: { before: current, after: order },
      },
      () => saveBookRow(svc as never, input.brokerageId, input.bookId, { project: { ...(loaded.row.project as Record<string, unknown>), edition }, updatedAt: now }),
      { settle: (e) => e ? { status: "failed", outcome: "save_refused", error: e } : { status: "executed", outcome: "edition_layout_set" }, replay: (c) => `the ledger refused the layout (${c.kind})` },
      { client: svc as never, now: deps.now },
    )
    return err ? { ok: false, error: err } : { ok: true, order, changed: true }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

export interface BookEditionDeps {
  client?: Db
  now?: Date
  authorize?: ArtifactAuthorizer
  /** The fair-housing scan of the chapter text (default: lib/kernel/marketing/public-copy-rewrite.ts scanPublicCopy, surface book). */
  scan?: (text: string, brokerageName: string | null) => Promise<{ ok: boolean; findings: Array<{ phrase: string; fix: string }> }>
  brandResolver?: (svc: Db, brokerageId: string, agentUserId: string | null) => Promise<ClientPdfBrand>
  /** The tracked QR on the book's next-step page (default: lib/marketing/tracked-qr.ts resolveArtifactQrSlot, print_footer). */
  qrResolver?: (svc: Db, args: { brokerageId: string; bookId: string; destinationUrl: string; creatorUserId: string; sideInches: number }) => Promise<{ ok: true; qrCodeId: string; slug: string; scanUrl: string; targetUrl: string } | { ok: false; reason: string }>
  font?: Uint8Array | null
  origin?: string
  host?: ProduceArtifactDeps["host"]
  /** Override the renderer (a proof can make it fail). */
  render?: (input: BookArtifactInput, opts: { font?: Uint8Array | null }) => ReturnType<typeof renderBookPdf>
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}

async function principalOf(svc: Db, brokerageId: string, agentId: string | null): Promise<{ userId: string | null; agentId: string | null; error?: string }> {
  if (!agentId) return { userId: null, agentId: null }
  const { data, error } = await svc.from("agents").select("id, user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { userId: null, agentId, error: `The book's author could not be read (${error.message}).` }
  return { userId: (data as { user_id?: string | null } | null)?.user_id ?? null, agentId }
}

const defaultScan: NonNullable<BookEditionDeps["scan"]> = async (text, brokerageName) => {
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const r = await scanPublicCopy(text, "book", { brokerageName })
  return { ok: r.ok, findings: r.findings.map((f) => ({ phrase: f.phrase, fix: f.fix })) }
}

const defaultBrand: NonNullable<BookEditionDeps["brandResolver"]> = async (svc, brokerageId, agentUserId) => {
  const { resolvePdfBrand } = await import("@/lib/documents/client-document-producer")
  return resolvePdfBrand(svc, { brokerageId, agentUserId })
}

const defaultQr: NonNullable<BookEditionDeps["qrResolver"]> = async (svc, a) => {
  const { resolveArtifactQrSlot } = await import("@/lib/marketing/tracked-qr")
  const r = await resolveArtifactQrSlot({
    brokerageId: a.brokerageId, sourceTable: "book_projects", sourceId: a.bookId, slot: "print_footer", destinationUrl: a.destinationUrl,
    destinationType: "landing_page", purpose: "lead_magnet", creatorUserId: a.creatorUserId, size: { sideInches: a.sideInches },
  }, svc as never)
  return r.status === "placed" ? { ok: true, qrCodeId: r.qrCodeId, slug: r.slug, scanUrl: r.scanUrl, targetUrl: r.targetUrl } : { ok: false, reason: "reason" in r ? r.reason : String((r as { status: string }).status) }
}

/**
 * A person approves ONE chapter's CURRENT text. The chapter must have been through the pipeline's fact-check and fair-housing
 * edit (or a human revision), must not be escalated, and must pass the fair-housing scan again as it stands now. The approval
 * snapshot is that exact text; a re-approval of changed text is a new version. Other chapters are not touched.
 */
export async function approveBookChapter(input: { brokerageId: string; bookId: string; chapter: number; actorUserId: string; actorUserType: string | null }, deps: BookEditionDeps = {}): Promise<{ ok: true; snapshot: ApprovedChapterSnapshot; reused: boolean } | { ok: false; error: string }> {
  try {
    const svc = await db(deps.client)
    const loaded = await loadBookRow(svc as never, input.brokerageId, { bookId: input.bookId })
    if (!loaded.ok) return { ok: false, error: loaded.error }
    const project = loaded.row.project as unknown as BookProject & { edition?: BookEditionRecord }
    const i = input.chapter - 1
    if (!Number.isInteger(input.chapter) || i < 0 || i >= (project.chapters ?? []).length) return { ok: false, error: `Chapter ${input.chapter} has not been written.` }
    const ch = project.chapters[i]
    if (!ch.edited) return { ok: false, error: `Chapter ${input.chapter} has not been through the fact check and fair-housing edit yet — let the book finish its edit stage first.` }
    if ((project.needs_human_review ?? []).includes(input.chapter)) return { ok: false, error: `Chapter ${input.chapter} was escalated for a human rewrite — revise it first, then approve.` }
    const principal = await principalOf(svc, input.brokerageId, loaded.row.agent_id)
    if (principal.error) return { ok: false, error: principal.error }
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: principal.userId ?? input.actorUserId, purpose: "approve", kind: "book" })
    if (!who.ok) return { ok: false, error: who.reason }
    const scan = await (deps.scan ?? defaultScan)(`${ch.heading}\n\n${ch.body}`, project.brand ?? null)
    if (!scan.ok) return { ok: false, error: `Fair-housing review: chapter ${input.chapter} still says ${scan.findings.map((f) => `"${f.phrase}"`).join(", ")} — revise it, then approve.` }
    const digest = chapterDigest(ch)
    const edition: BookEditionRecord = { ...(project.edition ?? { chapters: {} }), chapters: { ...(project.edition?.chapters ?? {}) } }
    const prior = edition.chapters[String(input.chapter)]
    if (prior && prior.digest === digest) return { ok: true, snapshot: prior, reused: true }
    const now = (deps.now ?? new Date()).toISOString()
    const snapshot: ApprovedChapterSnapshot = { heading: ch.heading, body: ch.body, digest, version: (prior?.version ?? 0) + 1, approved_by: input.actorUserId, approved_at: now }
    edition.chapters[String(input.chapter)] = snapshot
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const err = await withActionLedger<string | null>(
      {
        brokerageId: input.brokerageId, action: "marketing.book.chapter_approve", actor: { type: "user", userId: input.actorUserId },
        subject: { type: "book_project", id: input.bookId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "lead_magnets",
        reasonDetail: `chapter ${input.chapter} v${snapshot.version} approved (${who.basis})`, approvalBasis: who.basis,
        detail: { chapter: input.chapter, version: snapshot.version, digest },
      },
      () => saveBookRow(svc as never, input.brokerageId, input.bookId, { project: { ...(loaded.row.project as Record<string, unknown>), edition }, updatedAt: now }),
      { settle: (e) => e ? { status: "failed", outcome: "save_refused", error: e } : { status: "executed", outcome: "chapter_approved" }, replay: (c) => `the ledger refused the approval (${c.kind})` },
      { client: svc as never, now: deps.now },
    )
    return err ? { ok: false, error: err } : { ok: true, snapshot, reused: false }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

export const BOOK_EDITION_DISCLAIMERS = [
  "This book is general information, not legal, tax, or lending advice. Programs, rates, and requirements change — verify details with licensed professionals for your situation.",
  "Nothing in this book is a guarantee of any outcome, price, or timeline. No statistic in it is offered as a market forecast.",
]

export interface ProduceBookEditionInput {
  brokerageId: string
  bookId: string
  actorUserId: string
  actorUserType: string | null
  pageSize: BookPageSize
  purpose: string
  audience: string
  /** Put the tracked QR (to the book's published lead-magnet landing page) on the next-step page. */
  includeQr: boolean
  /** The edition's printed date and year — from the caller's request time (never a fixture). */
  now?: Date
}

/** Compose the edition FROM THE APPROVED SNAPSHOTS, render, verify and record it (book_edition, public_marketing). */
export async function produceBookEdition(input: ProduceBookEditionInput, deps: BookEditionDeps = {}): Promise<ProduceBookEditionResult> {
  try {
    if (!isBookPageSize(input.pageSize)) return { ok: false, state: "refused", error: "Choose a page size: US Letter, A4, 6×9 trade or half-letter booklet." }
    const svc = await db(deps.client)
    const loaded = await loadBookRow(svc as never, input.brokerageId, { bookId: input.bookId })
    if (!loaded.ok) return { ok: false, state: "refused", error: loaded.error }
    const project = loaded.row.project as unknown as BookProject & { edition?: BookEditionRecord }
    if (!project?.chapters?.length) return { ok: false, state: "refused", error: "This book has no written chapters yet — an outline is not a book." }
    const ready = bookEditionReadiness(project)
    if (!ready.ready) return { ok: false, state: "refused", error: `Approve every chapter first — chapter(s) ${ready.missing.join(", ")} have no approved version.` }
    const principal = await principalOf(svc, input.brokerageId, loaded.row.agent_id)
    if (principal.error) return { ok: false, state: "refused", error: principal.error }
    const principalUserId = principal.userId ?? loaded.row.created_by ?? input.actorUserId
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId, purpose: "prepare", kind: "book" })
    if (!who.ok) return { ok: false, state: "refused", error: who.reason }

    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, principalUserId)
    const now = input.now ?? deps.now ?? new Date()
    const snaps = project.edition!.chapters
    const order = ready.order
    const chapters = order.map((n) => snaps[String(n)]).map((s) => ({ heading: s.heading, body: s.body, version: s.version }))

    // THE QR — only to the book's OWN published landing page (a live, tenant-owned destination), minted by the one minter.
    let qr: { qrCodeId: string; slug: string; scanUrl: string; targetUrl: string } | null = null
    const refused: string[] = []
    if (input.includeQr) {
      const form = await loadDistributionForm(svc as never, input.brokerageId, loaded.row.distribution_form_id)
      if (!form.ok) return { ok: false, state: "refused", error: form.error }
      const live = form.form?.slug ? await svc.from("lead_capture_forms").select("is_active").eq("id", form.form.id).eq("brokerage_id", input.brokerageId).maybeSingle() : { data: null, error: null }
      if (live.error) return { ok: false, state: "refused", error: `The book's lead magnet could not be read (${live.error.message}).` }
      if (!form.form?.slug || (live.data as { is_active?: boolean } | null)?.is_active !== true) {
        return { ok: false, state: "refused", error: "A QR needs a live destination: publish the book's lead magnet first (or create the edition without a QR)." }
      }
      const origin = (deps.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
      if (!origin) return { ok: false, state: "refused", error: "The platform's public address is not configured, so a QR cannot point anywhere yet." }
      const q = await (deps.qrResolver ?? defaultQr)(svc, { brokerageId: input.brokerageId, bookId: input.bookId, destinationUrl: `${origin}/lm/${form.form.slug}`, creatorUserId: principalUserId, sideInches: 2 })
      if (!q.ok) return { ok: false, state: "refused", error: `The QR could not be placed: ${q.reason}.` }
      qr = q
    }

    const fetched = project.research?.fetched_at ? new Date(project.research.fetched_at).toISOString().slice(0, 10) : null
    const attributions = [
      ...(fetched ? [`Reader questions that shaped this book were gathered on ${fetched} from the platform's search research and this brokerage's topic bank. No statistic in this book is drawn from them; the book states no figures it was not given.`] : []),
      `Drafted with AI assistance from ${brand.agentName ?? brand.brokerageName}'s own concept and voice; every chapter was fact-checked, edited for fair housing, and approved by a person (${chapters.map((c, i) => `ch. ${i + 1} v${c.version}`).join(", ")}).`,
      `Brand name and marks: ${brand.brokerageName}.`,
    ]
    const approvers = [...new Set(order.map((n) => snaps[String(n)].approved_by))]
    const bookInput: BookArtifactInput = {
      title: project.title, subtitle: project.subtitle, tagline: project.tagline, brand, pageSize: input.pageSize,
      edition: { version: 0, dateLabel: now.toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" }), copyrightYear: now.getUTCFullYear(), approvalLine: `Chapters approved by ${approvers.length} reviewer(s) before printing.`, createdAt: now },
      introduction: project.introduction, chapters, closing: project.closing,
      cta: qr ? "Scan the code for the companion resources and to reach the author." : null,
      disclaimers: BOOK_EDITION_DISCLAIMERS, attributions,
      qr: qr ? { scanUrl: qr.scanUrl, caption: "Scan to open the companion page and reach the author." } : null,
    }
    // SAME CONTENT → SAME EDITION: a second click with nothing changed returns the edition on file (no second render, no new
    // version, its approval intact). Anything that changes a printed word — a chapter's approved text, the brand, the size,
    // the QR — is a new content key and therefore a new version.
    const contentKey = createHash("sha256").update(JSON.stringify({
      t: [project.title, project.subtitle, project.tagline, project.introduction, project.closing], c: order.map((n) => `${n}:${snaps[String(n)].digest}`),
      s: input.pageSize, q: qr?.slug ?? null, b: [brand.brokerageName, brand.agentName, brand.licenseLine, brand.agentPhone, brand.agentEmail, brand.primaryColor, brand.accentColor, brand.tagline],
    })).digest("hex")
    const prior = await readArtifactVersions(svc, input.brokerageId, "book_edition", input.bookId)
    if (!prior.ok) return { ok: false, state: "refused", error: prior.error }
    const newest = prior.rows[0]
    if (newest && !newest.record.superseded_by && newest.record.detail?.content_key === contentKey) {
      return { ok: true, documentId: newest.id, record: newest.record, state: artifactStateOf(newest.record).state, reused: true }
    }
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    const result = await produceArtifact({
      brokerageId: input.brokerageId, kind: "book_edition", title: project.title, source: { table: "book_projects", id: input.bookId },
      privacyClass: "public_marketing", delegation: who.grant, principalUserId, principalAgentId: principal.agentId, preparedBy: input.actorUserId,
      purpose: input.purpose, audience: input.audience, rights: { sources: attributions, refused },
      qr: qr ? { qr_code_id: qr.qrCodeId, slug: qr.slug, scan_url: qr.scanUrl, target_url: qr.targetUrl } : null,
      detail: {
        chapter_versions: order.map((n, i) => ({ chapter: n, position: i + 1, version: snaps[String(n)].version, digest: snaps[String(n)].digest })),
        layout: order, page_size: input.pageSize, include_qr: !!qr, content_key: contentKey,
        items: order.map((n) => ({ key: n, label: `Ch. ${n} · ${snaps[String(n)].heading}` })),
      },
      // The version printed on the copyright page is the one the registry assigns next (the newest on file + 1).
      render: async () => {
        bookInput.edition.version = (newest?.record.version ?? 0) + 1
        return (deps.render ?? renderBookPdf)(bookInput, { font })
      },
    }, { client: svc, now: deps.now ?? input.now, host: deps.host })
    return result
  } catch (e) {
    return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}

export type ProduceBookEditionResult = ProduceArtifactResult
