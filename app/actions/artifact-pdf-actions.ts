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
  books: Array<{ id: string; title: string; stage: string; chapters: Array<{ chapter: number; heading: string; approved: boolean; currentMatchesApproved: boolean; approvedVersion: number | null; escalated: boolean; included: boolean; position: number | null }>; order: number[]; ready: boolean; distributed: boolean }>
  presentations: Array<{ id: string; address: string; builtAt: string | null; slides: number; contactId: string | null; contactName: string | null }>
  agents: Array<{ userId: string; name: string }>
  artifacts: Array<import("@/lib/documents/artifact-producer").ArtifactListing & { openHref: string | null; downloadHref: string | null }>
}> {
  const empty = { books: [], presentations: [], agents: [], artifacts: [] }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { success: false, error: "Sign in to create books and presentations.", ...empty }
  const svc = await service()
  // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. seesAll (TENANT_ADMIN_USER_TYPES) listed every agent's books,
  // presentations and shelf to a team lead or an office broker. The see-all view is now the tenant-wide list scope; a narrower
  // roster seat (a team, an office) lists the agents its scope holds (lib/auth/agent-work-oversight.ts). Unreadable → refused.
  let all = await seesAll(ctx.userType)
  let rosterScope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope | null = null
  if (all) {
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const listedScope = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
    if (!listedScope.ok) return { success: false, error: listedScope.error, ...empty }
    if (listedScope.scope.kind !== "tenant") { all = false; rosterScope = listedScope.scope }
  }
  // A delegated staff seat also sees the books / presentations of the agents whose 157B grant (not revoked) names that kind —
  // LISTING only; every action re-asks THE resolver (resolveAgentMarketingGrant) at the moment it runs.
  const granted = all ? { book: [] as string[], presentation: [] as string[], names: new Map<string, string>() } : await grantedPrincipals(svc, ctx.brokerageId, ctx.userId)
  const bookAgentIds = [...new Set([...(ctx.agentId ? [ctx.agentId] : []), ...(await agentIdsOf(svc, ctx.brokerageId, granted.book)), ...(rosterScope?.agentIds ?? [])])]
  let bq = svc.from("book_projects").select("id, title, stage, agent_id, distribution_form_id, project").eq("brokerage_id", ctx.brokerageId)
  if (!all) bq = bookAgentIds.length ? bq.in("agent_id", bookAgentIds) : bq.eq("created_by", ctx.userId)
  let pq = svc.from("listing_presentations").select("id, property_address, built_at, created_at, slide_deck, agent_user_id, contact_id").eq("brokerage_id", ctx.brokerageId)
  if (!all) pq = pq.in("agent_user_id", [...new Set([ctx.userId, ...granted.presentation, ...(rosterScope?.userIds ?? [])])])
  const [books, pres] = await Promise.all([bq.order("created_at", { ascending: false }).limit(50), pq.order("created_at", { ascending: false }).limit(50)])
  if (books.error || pres.error) return { success: false, error: `Your books and presentations could not be read (${(books.error ?? pres.error).message}).`, ...empty }
  // Round QZ pass 7 (lane UC): the shareable copy names WHO it goes to — the presentation's own contact (the deck's contactId,
  // lib/documents/presentation-deck.ts), by name, from this tenant's contacts (contacts.id, never contacts.contact_id — CLAUDE.md §3).
  // A refused name read leaves the name null (the screen then says "the seller on this presentation"), never a guess.
  const sellerIds = [...new Set(((pres.data ?? []) as Array<any>).map((p) => (typeof p?.contact_id === "string" ? p.contact_id : null)).filter((x): x is string => !!x))]
  const sellerName = new Map<string, string>()
  if (sellerIds.length) {
    const { data: cs, error: csErr } = await svc.from("contacts").select("id, first_name, last_name").eq("brokerage_id", ctx.brokerageId).in("id", sellerIds)
    if (csErr) console.error("[artifact-studio] seller names unreadable:", csErr.message)
    for (const c of ((csErr ? [] : cs ?? []) as Array<any>)) {
      const nm = [c?.first_name, c?.last_name].filter((x) => typeof x === "string" && x.trim()).join(" ").trim()
      if (nm) sellerName.set(String(c.id), nm)
    }
  }
  const { bookEditionReadiness } = await import("@/lib/lead-magnets/book-edition")
  const { listArtifacts } = await import("@/lib/documents/artifact-producer")
  const { documentOpenHref } = await import("@/lib/storage/signed-doc-url")
  const listed = await listArtifacts(svc, { brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, seeAll: all, userId: ctx.userId })
  if (!listed.ok) return { success: false, error: listed.error, ...empty }
  let agents: Array<{ userId: string; name: string }> = [{ userId: ctx.userId, name: "Me" }, ...granted.presentation.map((id) => ({ userId: id, name: granted.names.get(id) ?? "Agent (delegated)" }))]
  if (all || rosterScope) {
    const a = await svc.from("users").select("id, first_name, last_name, user_type").eq("brokerage_id", ctx.brokerageId).in("user_type", ["agent", "team_lead", "broker", "broker_owner"]).is("deleted_at", null).limit(500)
    const inReach = (id: string) => all || (rosterScope?.userIds ?? []).includes(id)
    if (!a.error) agents = [...agents, ...((a.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).filter((u) => u.id !== ctx.userId && inReach(u.id) && !agents.some((x) => x.userId === u.id)).map((u) => ({ userId: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "Agent" }))]
  }
  return {
    success: true,
    books: ((books.data ?? []) as Array<any>).map((b) => {
      const r = bookEditionReadiness({ chapters: b.project?.chapters ?? [], needs_human_review: b.project?.needs_human_review ?? [], edition: b.project?.edition ?? null })
      return { id: b.id, title: b.title, stage: b.stage, chapters: r.chapters, order: r.order, ready: r.ready, distributed: !!b.distribution_form_id }
    }),
    presentations: ((pres.data ?? []) as Array<any>).map((p) => ({ id: p.id, address: p.property_address ?? "Listing presentation", builtAt: p.built_at ?? p.created_at ?? null, slides: Array.isArray(p.slide_deck) ? p.slide_deck.length : 0, contactId: p.contact_id ?? null, contactName: p.contact_id ? sellerName.get(String(p.contact_id)) ?? null : null })),
    agents,
    artifacts: listed.items.map((i) => {
      const href = documentOpenHref(i.openRef)
      return { ...i, openHref: href, downloadHref: href }
    }),
  }
}

/** The principals the session's own active memberships carry an unrevoked 157B grant for, by printed kind (listing aid only). */
async function grantedPrincipals(svc: any, brokerageId: string, userId: string): Promise<{ book: string[]; presentation: string[]; names: Map<string, string> }> {
  const out = { book: [] as string[], presentation: [] as string[], names: new Map<string, string>() }
  const { parseAgentMarketingGrants } = await import("@/lib/kernel/approval-authority")
  const { data, error } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", brokerageId).eq("user_id", userId).is("revoked_at", null)
  if (error) return out
  for (const g of ((data ?? []) as any[]).flatMap(parseAgentMarketingGrants)) {
    if (g.revokedAt || !g.ops.includes("prepare")) continue
    if (g.kinds.includes("book")) out.book.push(g.principalUserId)
    if (g.kinds.includes("presentation")) out.presentation.push(g.principalUserId)
  }
  out.book = [...new Set(out.book)]; out.presentation = [...new Set(out.presentation)]
  const ids = [...new Set([...out.book, ...out.presentation])]
  if (ids.length) {
    const u = await svc.from("users").select("id, first_name, last_name").eq("brokerage_id", brokerageId).in("id", ids)
    for (const r of (u.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) out.names.set(r.id, [r.first_name, r.last_name].filter(Boolean).join(" ") || "Agent")
  }
  return out
}
async function agentIdsOf(svc: any, brokerageId: string, userIds: string[]): Promise<string[]> {
  if (!userIds.length) return []
  const { data } = await svc.from("agents").select("id").eq("brokerage_id", brokerageId).in("user_id", userIds)
  return ((data ?? []) as Array<{ id: string }>).map((a) => a.id)
}

/** Approve ONE chapter's current text for the printed edition. */
export async function approveBookChapterAction(bookId: string, chapter: number): Promise<{ success: boolean; error?: string; version?: number }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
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

/**
 * Create → Presentation: the stored listing presentation's deck as a slide PDF, in the copy the person chose.
 *   · "agent_meeting" (the default when none is named — what this door has always made): the agent's private meeting copy, with
 *     the seller's net sheet and value range. Shown in the meeting, never sent (the channel planner and the document door refuse it).
 *   · "seller_distribution": the seller copy — the same full deck with none of the seller's figures (screened; a copy that cannot
 *     be screened is not printed). It can be sent once approved. Wave 159 round Z (lane ZRA, C1b): the same producer the meeting
 *     kit calls (lib/documents/presentation-deck.ts produceListingPresentationDeck) — no second deck builder.
 */
export async function createListingPresentationPdfAction(input: { presentationId: string; pageSize: string; audience?: string | null }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string; omitted?: string[] }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.presentationId ?? ""))) return { success: false, error: "Choose a presentation first." }
  const { produceListingPresentationDeck, DECK_AUDIENCES } = await import("@/lib/documents/presentation-deck")
  const named = input?.audience ?? null
  const audience = named === null ? "agent_meeting" : (DECK_AUDIENCES as readonly string[]).includes(named) ? (named as (typeof DECK_AUDIENCES)[number]) : null
  if (!audience) return { success: false, error: "Choose which copy to make: your private meeting copy, or the shareable copy that can be sent." }
  const r = await produceListingPresentationDeck({ brokerageId: w.brokerageId, presentationId: input.presentationId, actorUserId: w.userId, actorUserType: w.userType, pageSize: input.pageSize as never, audience }, { client: await service() })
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

/**
 * WAVE 159 (159K3 — the 159D handoff): Create → the BUYER's consultation pack for a buyer consultation (accountable manager
 * shopping_agent's producer, lib/buyer-consultation/consultation-render.ts). The session's seat prepares it under the same artifact
 * authority as every other piece; a seller's plan is refused by the producer's own loader.
 */
export async function createBuyerConsultationPackAction(input: { presentationId: string }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.presentationId ?? ""))) return { success: false, error: "Choose a buyer consultation first." }
  const { produceBuyerConsultationPack } = await import("@/lib/buyer-consultation/consultation-render")
  const r = await produceBuyerConsultationPack({ brokerageId: w.brokerageId, presentationId: input.presentationId, actorUserId: w.userId, actorUserType: w.userType }, { client: await service() })
  return r.ok ? { success: true, documentId: r.documentId, state: r.state } : { success: false, error: r.error }
}

/** Approve the file you previewed (bound to its checksum). */
export async function approveArtifactAction(input: { documentId: string; sha256: string }): Promise<{ success: boolean; error?: string; held?: boolean; promoted?: string | null }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose a file first." }
  const { approveArtifact } = await import("@/lib/documents/artifact-producer")
  const r = await approveArtifact({ brokerageId: w.brokerageId, documentId: input.documentId, approverUserId: w.userId, approverUserType: w.userType, expectSha256: String(input.sha256 ?? "") }, { client: await service() })
  return r.ok ? { success: true, promoted: r.promoted?.note ?? null } : { success: false, error: r.error, held: r.held }
}

/**
 * WAVE 159 (ZD2 — Z17): ONE approved file → how it goes to ONE contact by email, text, their portal and mail. Each variant carries
 * the same approved bytes, a door link minted for that contact, the legal lines its channel must carry, and the contact's own
 * permission — a variant that cannot carry one of those comes back refused with its reason (lib/documents/artifact-producer.ts
 * artifactChannelVariantsFor). The session names the tenant and the person, who needs the SEPARATE send authority. Nothing is sent
 * here: this is what a sending door carries.
 */
export async function getArtifactChannelVariantsAction(input: { documentId: string; contactId: string }): Promise<{ success: true; variants: Array<import("@/lib/documents/artifact-producer").ArtifactChannelVariant> } | Fail> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? "")) || !UUID.test(String(input?.contactId ?? ""))) return { success: false, error: "Choose a file and who it goes to first." }
  const { artifactChannelVariantsFor } = await import("@/lib/documents/artifact-producer")
  const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
  const { siteUrl } = await import("@/lib/platform/site-url")
  const r = await artifactChannelVariantsFor(await service(), {
    brokerageId: w.brokerageId, documentId: input.documentId, contactId: input.contactId, origin: siteUrl(),
    sealer: { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }, actor: { userId: w.userId, userType: w.userType },
  })
  return r.ok ? { success: true, variants: r.variants } : { success: false, error: `This file can't be prepared for that person: ${r.reason}.` }
}

/**
 * WAVE 159 Dec 23 round B (lane MD2 — P2-5): ONE approved file → its SOCIAL version (a post goes to everyone, so it is planned
 * on its own — lib/documents/artifact-producer.ts artifactSocialVariantFor): the preview card as the picture, the file's QR short
 * link as the link, and a caption carrying the brokerage's name, license line and the Equal Housing Opportunity line. Each piece
 * comes back with its own state (ready, or why not), so the screen shows what is missing. The session names the tenant and the
 * person, who needs the SEPARATE send authority. Nothing is posted: this is the hand-off the person posting carries.
 */
export async function getArtifactSocialVariantAction(input: { documentId: string; caption?: string | null }): Promise<
  | { success: true; variant: import("@/lib/video/media-variant-contract").NonVideoSocialVariant; pieces: import("@/lib/documents/artifact-producer").ArtifactSocialPieces }
  | (Fail & { refused?: string[]; pieces?: import("@/lib/documents/artifact-producer").ArtifactSocialPieces })
> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose a file first." }
  const caption = typeof input?.caption === "string" ? input.caption.slice(0, 600) : null
  const { artifactSocialVariantFor } = await import("@/lib/documents/artifact-producer")
  const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
  const { siteUrl } = await import("@/lib/platform/site-url")
  const r = await artifactSocialVariantFor(await service(), {
    brokerageId: w.brokerageId, documentId: input.documentId, origin: siteUrl(), caption,
    sealer: { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }, actor: { userId: w.userId, userType: w.userType },
  })
  return r.ok
    ? { success: true, variant: r.variant, pieces: r.pieces }
    : { success: false, error: `This file can't be posted yet: ${r.reason}.`, refused: r.refused, ...(r.pieces ? { pieces: r.pieces } : {}) }
}

/** Reorder / remove chapters of a book's edition (the stored layout; the next edition is a NEW version needing approval). */
export async function setBookEditionLayoutAction(bookId: string, order: number[]): Promise<{ success: boolean; error?: string; changed?: boolean }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(bookId ?? ""))) return { success: false, error: "Choose a book first." }
  const { setBookEditionLayout } = await import("@/lib/lead-magnets/book-edition")
  const r = await setBookEditionLayout({ brokerageId: w.brokerageId, bookId, order: (Array.isArray(order) ? order : []).slice(0, 50).map(Number), actorUserId: w.userId, actorUserType: w.userType }, { client: await service() })
  return r.ok ? { success: true, changed: r.changed } : { success: false, error: r.error }
}

/** Reorder / remove chapters or slides of a file on the shelf → a NEW version from the stored structure (approval asked again). */
export async function restructureArtifactAction(input: { documentId: string; order: number[] }): Promise<{ success: boolean; error?: string; documentId?: string; state?: string }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose a file first." }
  const { restructureArtifact } = await import("@/lib/documents/artifact-restructure")
  const r = await restructureArtifact({ brokerageId: w.brokerageId, documentId: input.documentId, order: (Array.isArray(input.order) ? input.order : []).slice(0, 60).map(Number), actorUserId: w.userId, actorUserType: w.userType }, { client: await service() })
  return r.ok ? { success: true, documentId: r.documentId, state: r.state } : { success: false, error: r.error, state: r.state }
}
