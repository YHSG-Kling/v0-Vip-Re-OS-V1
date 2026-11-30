"use server"

// app/actions/artifact-pdf-actions.ts — THE DOORS OF "CREATE → BOOK / PRESENTATION" (wave 157, lane 157D).
//
// Every export here is a public HTTP endpoint (CLAUDE.md §4) and async. The tenant, the person and their seat come from the
// SESSION — resolveWriteContext for every write (it refuses a read-only support grant and re-validates impersonation at call
// time), getAgentContext for the read — never from the body. Gate first, then the service client. Who may prepare or approve
// for which agent is decided in lib/documents/artifact-producer.ts authorizeArtifactActor (the principal, a seat the existing
// marketing approval rule admits, or an agent-specific delegation) — these doors only pass the session's identity in.
//
// All logic lives in lib/documents/{artifact-pdf,artifact-producer,presentation-deck}.ts and lib/lead-magnets/book-edition.ts
// (driven by scripts/wave157-d-guard.ts). Heavy modules are imported lazily so the Marketing Studio page's graph stays light.

import { getAgentContext } from "@/lib/identity/get-agent-context"

type Fail = { success: false; error: string }

async function writer(): Promise<{ ok: true; userId: string; brokerageId: string; userType: string | null; agentId: string | null } | Fail> {
  const { resolveWriteContext } = await import("@/lib/platform/acting-context")
  const wc = await resolveWriteContext()
  if (!wc.ok || !wc.brokerageId || !wc.userId) return { success: false, error: wc.ok ? "Your workspace couldn't be confirmed. Sign in again." : wc.error }
  return { ok: true, userId: wc.userId, brokerageId: wc.brokerageId, userType: wc.userType ?? null, agentId: wc.agentId ?? null }
}

async function service() {
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as any
}

async function seesAll(userType: string | null | undefined): Promise<boolean> {
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  return !!userType && TENANT_ADMIN_USER_TYPES.has(userType)
}

const UUID = /^[0-9a-f-]{36}$/i

/** The Create panel's whole read: sources the seat may build from, the agents it may build for, and its shelf of artifacts. */
export async function getArtifactStudioAction(): Promise<{
  success: boolean; error?: string
  books: Array<{ id: string; title: string; stage: string; chapters: Array<{ chapter: number; heading: string; approved: boolean; currentMatchesApproved: boolean; approvedVersion: number | null; escalated: boolean }>; ready: boolean; distributed: boolean }>
  presentations: Array<{ id: string; address: string; builtAt: string | null; slides: number }>
  agents: Array<{ userId: string; name: string }>
  artifacts: Array<import("@/lib/documents/artifact-producer").ArtifactListing & { openHref: string | null; downloadHref: string | null }>
}> {
  const empty = { books: [], presentations: [], agents: [], artifacts: [] }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { success: false, error: "Sign in to create books and presentations.", ...empty }
  const svc = await service()
  const all = await seesAll(ctx.userType)
  let bq = svc.from("book_projects").select("id, title, stage, agent_id, distribution_form_id, project").eq("brokerage_id", ctx.brokerageId)
  if (!all) bq = ctx.agentId ? bq.eq("agent_id", ctx.agentId) : bq.eq("created_by", ctx.userId)
  let pq = svc.from("listing_presentations").select("id, property_address, built_at, created_at, slide_deck, agent_user_id").eq("brokerage_id", ctx.brokerageId)
  if (!all) pq = pq.eq("agent_user_id", ctx.userId)
  const [books, pres] = await Promise.all([bq.order("created_at", { ascending: false }).limit(50), pq.order("created_at", { ascending: false }).limit(50)])
  if (books.error || pres.error) return { success: false, error: `Your books and presentations could not be read (${(books.error ?? pres.error).message}).`, ...empty }
  const { bookEditionReadiness } = await import("@/lib/lead-magnets/book-edition")
  const { listArtifacts } = await import("@/lib/documents/artifact-producer")
  const { documentOpenHref } = await import("@/lib/storage/signed-doc-url")
  const listed = await listArtifacts(svc, { brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, seeAll: all })
  if (!listed.ok) return { success: false, error: listed.error, ...empty }
  let agents: Array<{ userId: string; name: string }> = [{ userId: ctx.userId, name: "Me" }]
  if (all) {
    const a = await svc.from("users").select("id, first_name, last_name, user_type").eq("brokerage_id", ctx.brokerageId).in("user_type", ["agent", "team_lead", "broker", "broker_owner"]).is("deleted_at", null).limit(500)
    if (!a.error) agents = [...agents, ...((a.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).filter((u) => u.id !== ctx.userId).map((u) => ({ userId: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "Agent" }))]
  }
  return {
    success: true,
    books: ((books.data ?? []) as Array<any>).map((b) => {
      const r = bookEditionReadiness({ chapters: b.project?.chapters ?? [], needs_human_review: b.project?.needs_human_review ?? [], edition: b.project?.edition ?? null })
      return { id: b.id, title: b.title, stage: b.stage, chapters: r.chapters, ready: r.ready, distributed: !!b.distribution_form_id }
    }),
    presentations: ((pres.data ?? []) as Array<any>).map((p) => ({ id: p.id, address: p.property_address ?? "Listing presentation", builtAt: p.built_at ?? p.created_at ?? null, slides: Array.isArray(p.slide_deck) ? p.slide_deck.length : 0 })),
    agents,
    artifacts: listed.items.map((i) => {
      const href = documentOpenHref(i.openRef)
      return { ...i, openHref: href, downloadHref: href }
    }),
  }
}

/** Approve ONE chapter's current text for the printed edition. */
export async function approveBookChapterAction(bookId: string, chapter: number): Promise<{ success: boolean; error?: string; version?: number }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(bookId ?? ""))) return { success: false, error: "Choose a book first." }
  const { approveBookChapter } = await import("@/lib/lead-magnets/book-edition")
  const r = await approveBookChapter({ brokerageId: w.brokerageId, bookId, chapter: Number(chapter), actorUserId: w.userId, actorUserType: w.userType }, { client: await service() })
  return r.ok ? { success: true, version: r.snapshot.version } : { success: false, error: r.error }
}

/** Create → Book: the printed edition, from the approved chapter versions. */
export async function createBookEditionAction(input: { bookId: string; pageSize: string; purpose: string; audience: string; includeQr: boolean }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string; reused?: boolean }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.bookId ?? ""))) return { success: false, error: "Choose a book first." }
  const { produceBookEdition } = await import("@/lib/lead-magnets/book-edition")
  const r = await produceBookEdition({
    brokerageId: w.brokerageId, bookId: input.bookId, actorUserId: w.userId, actorUserType: w.userType, pageSize: input.pageSize as never,
    purpose: String(input.purpose ?? "guide").slice(0, 60), audience: String(input.audience ?? "").slice(0, 120), includeQr: input.includeQr === true,
  }, { client: await service() })
  return r.ok ? { success: true, documentId: r.documentId, state: r.state, reused: r.reused } : { success: false, error: r.error, state: r.state }
}

/** Create → Presentation: the stored listing presentation's deck as a slide PDF (private to the seller and the agent). */
export async function createListingPresentationPdfAction(input: { presentationId: string; pageSize: string }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string; omitted?: string[] }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.presentationId ?? ""))) return { success: false, error: "Choose a presentation first." }
  const { produceListingPresentationDeck } = await import("@/lib/documents/presentation-deck")
  const r = await produceListingPresentationDeck({ brokerageId: w.brokerageId, presentationId: input.presentationId, actorUserId: w.userId, actorUserType: w.userType, pageSize: input.pageSize as never }, { client: await service() })
  return r.ok ? { success: true, documentId: r.documentId, state: r.state, omitted: r.omitted } : { success: false, error: r.error, state: r.state }
}

/** Create → Presentation (educational / buyer consultation): the agent's own outline as a slide PDF. */
export async function createEducationalDeckAction(input: { title: string; purpose: string; audience: string; pageSize: string; principalUserId?: string | null; slides: Array<{ title: string; points: string[] }> }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string }> {
  const w = await writer()
  if (!("ok" in w)) return w
  const principal = input?.principalUserId && UUID.test(input.principalUserId) ? input.principalUserId : w.userId
  const { produceEducationalDeck } = await import("@/lib/documents/presentation-deck")
  const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
  const r = await produceEducationalDeck({
    brokerageId: w.brokerageId, actorUserId: w.userId, actorUserType: w.userType, principalUserId: principal, title: String(input?.title ?? "").slice(0, 120),
    purpose: input?.purpose as never, audience: String(input?.audience ?? "").slice(0, 120), pageSize: input?.pageSize as never,
    slides: (Array.isArray(input?.slides) ? input.slides : []).slice(0, 40).map((s) => ({ title: String(s?.title ?? "").slice(0, 120), points: (Array.isArray(s?.points) ? s.points : []).slice(0, 12).map((p) => String(p).slice(0, 400)) })),
    preparedDateLabel: today,
  }, { client: await service() })
  return r.ok ? { success: true, documentId: r.documentId, state: r.state } : { success: false, error: r.error, state: r.state }
}

/** Approve the file you previewed (bound to its checksum). */
export async function approveArtifactAction(input: { documentId: string; sha256: string }): Promise<{ success: boolean; error?: string; held?: boolean; promoted?: string | null }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose a file first." }
  const { approveArtifact } = await import("@/lib/documents/artifact-producer")
  const r = await approveArtifact({ brokerageId: w.brokerageId, documentId: input.documentId, approverUserId: w.userId, approverUserType: w.userType, expectSha256: String(input.sha256 ?? "") }, { client: await service() })
  return r.ok ? { success: true, promoted: r.promoted?.note ?? null } : { success: false, error: r.error, held: r.held }
}
