/**
 * app/portal/listing-plan/[id]
 *
 * THE SELLER-FACING PRE-LISTING LANDING PAGE — the missing half of the drip.
 *
 * WHY THIS FILE EXISTS (orphan doctrine §1.2 — BUILD, no duplicate exists):
 * lib/listing-presentation/prelisting-delivery.ts builds
 * `${NEXT_PUBLIC_APP_URL}/portal/listing-plan/${presentationId}` in TWO places
 * (the gate-2 release proposal's reviewed email, and the announcement email
 * actually sent on release). Next.js resolved neither: app/portal had no
 * `listing-plan` child, so every seller who clicked "Open your listing plan"
 * landed on a 404. The link had a writer and no reader.
 *
 * Neither existing viewer could serve it, so nothing was merged onto:
 *   · app/dashboard/listings/presentations/[id]/page.tsx is the AGENT viewer —
 *     it redirects to /login and renders net_sheet + cma_low/mid/high_value.
 *   · app/portal/[contactId]/listing/page.tsx is the POST-listing seller
 *     dashboard and redirects away when there is no live listing. A pre-listing
 *     prospect has no listing at all.
 *
 * ── ACCESS MODEL ────────────────────────────────────────────────────────────
 * The recipient is a PROSPECT who has not hired the agent yet and generally has
 * no portal login, so this page cannot require a session. It follows the tree's
 * existing unauthenticated, id-addressed pattern (app/buyer-intake/[token],
 * app/showings/feedback/[token]): a server component that resolves the id with
 * the service client and refuses inline when the lookup does not satisfy every
 * gate. The `id` is the presentation UUID the two call sites already mail out;
 * it is treated as an UNTRUSTED BEARER CAPABILITY — shape-validated before it
 * reaches Postgres, never used to widen what is shown, and never trusted to
 * decide WHAT a seller may see (that is decided by the gates + the allowlist
 * below, not by whoever holds the link).
 *
 * ── RELEASE GATE (§4 fail closed) ───────────────────────────────────────────
 * The REAL release signal is listing_presentations.delivery_approved_at, stamped
 * by the single human gate 2 (prelisting-delivery.ts header; deliverDueSections
 * filters on the same column). Until it is stamped "the seller sees nothing".
 * This page holds the same line: an unreleased, missing, errored or abandoned
 * presentation renders NO seller content — a neutral panel, never a partial deck.
 * Every refusal path is neutral on purpose: the panel does not distinguish
 * "no such presentation" from "not released yet", so a guessed id is not an
 * existence oracle.
 *
 * ── WHAT A SELLER MAY SEE, AND WHAT WAS DELIBERATELY EXCLUDED (§5) ──────────
 * The seller sees ONLY the released presentation_sections — the same artifacts
 * the human reviewed at gate 2 — plus the property address and the appointment
 * time, both of which are the seller's own facts.
 *
 * EXCLUDED, and NOT EVEN SELECTED from the row (a column never fetched cannot
 * leak through a stray render):
 *   · net_sheet          — the seller's proceeds math incl. commission. §5:
 *                          "Contacts, lenders and vendors see no financials" and
 *                          "Commission is off agent-facing display" — a fortiori
 *                          off a seller prospect's display.
 *                          WAVE 159 (round Y, Y1A — owner addendum §1E): never selected for a seller-side viewer. The 159K3
 *                          link to the seller's approved seller_net_sheet file is GONE from this page (the QR-accessible
 *                          digital kit carries no seller figure — the seller's own session included). This route still never
 *                          selects it: lib/documents/presentation-deck.ts readStaffMeetingAppendix gates (the artifact door's
 *                          approval gate) AND reads it for staff of the listing only, rendered as the staff appendix.
 *   · cma_low_value / cma_mid_value / cma_high_value / cma_confidence — the
 *     VALUATION OF THE SELLER'S OWN HOME. lib/cma/customer-facing-guard.ts is
 *     already the standing law here ("a SUGGESTED LIST PRICE ... is NEVER shown
 *     to the customer on a CMA / pre-listing presentation"), and its leak regex
 *     names cma_(mid|low|high)_value explicitly. The whole drip is built around
 *     deferring the number: SECTION_SEQUENCE's cma section carries
 *     market_only:true and "Your home's value will be presented at our meeting",
 *     and composePrelistingEmail carries no price at all. Showing the range here
 *     would be a SECOND, laxer vocabulary for the same rule (§6) and would break
 *     the in-person reveal the product is designed around.
 *   · cma_narrative      — not read directly. section-drip.ts already merges it
 *     into the cma section's body as `market_narrative` AFTER scrubbing, so the
 *     scrubbed copy is the one vocabulary (§6). Reading the raw column would be
 *     a second, unscrubbed path to the same text.
 *   · slide_deck / marketing_plan / property_data / packet_document_id /
 *     presentation — internal agent artifacts that never passed the gate-2
 *     seller-safety review that the SECTIONS did. Excluded as unresolved rather
 *     than guessed: they may well contain seller-safe material, but nothing in
 *     the pipeline scrubs them, so per the brief's instruction they are excluded
 *     and the question is recorded here.
 *   · delivery_approved_by / agent_id / appointment_id / notification_sent_at —
 *     internal operational metadata.
 *
 * Defense in depth: every section body is re-run through findSuggestedPriceLeaks
 * (the canonical guard, not a private copy) at render time; a body that leaks is
 * dropped rather than rendered.
 *
 * ── THE VIDEO LANDING PAGE (the owner's open question) ──────────────────────
 * Yes — this route IS the segmented pre-listing video landing page. A section's
 * video is addressed as presentation_sections.render_id →
 * remotion_composition_renders(id, render_status, output_url, thumbnail_url);
 * section-render.ts writes that FK for every section (CMAReel for the cma
 * section, ListingSectionReel for the rest) and section-narration-orchestrator
 * lays the agent's cloned voice/avatar over it. Which of those renders may be
 * SHOWN was decided by evaluateRenderReadiness() from prelisting-delivery.ts.
 * WAVE 159 (159K3 follow-up) TOMBSTONE (CLAUDE.md §1 case 3): that read moved. The SURVIVOR is the one rendition reader
 * lib/video/playable-video.ts:522 videoForChannels (159V) — it PROBES the stored file and thumbnail instead of trusting a
 * status column, and answers "still being made" / "none" with a reason. evaluateRenderReadiness stays the release proposal's
 * evaluator (prelisting-delivery.ts); this page no longer calls it.
 * A section whose render is queued/failed degrades to its on-screen bullets
 * (remotion_composition_renders.input_props.bullets), which section-narration.ts
 * generates seller-safe and price-free.
 */

import { publicPageLogoHold } from "@/lib/kernel/marketing/real-estate-compliance-gate"
import { createServiceClient } from "@/lib/supabase/service"
import { findSuggestedPriceLeaks } from "@/lib/cma/customer-facing-guard"
import ListingPlanSegments, { type PlanSegment } from "./listing-plan-segments"
// WAVE 159 (lane 159K3 — the 159D handoff + OC-19). WHO IS LOOKING decides what opens beyond the price-free plan:
//   · readSellerPacketAccess (159D) — the plan, its appointment, its seller and the printed codes: closed → nothing; an old print
//     → the current plan, never pricing;
//   · decideSellerPlanPricing — pricing and the net scenarios ONLY for the seller's own signed-in session or the private share
//     link the agent issued to them (`&s=`). A stranger who scans the yard sign or the postcard is ANONYMOUS: the plan opens,
//     the numbers, the appointment time and the seller's situation never do;
//   · the seller's guide (their journey + their kernel persona, lib/portal/persona-config.ts resolvePortalExperience) is shown
//     with the persona ONLY to the seller — a persona label ("selling an inherited home") is private.
import { readSellerPacketAccess } from "@/lib/listing-presentation/box-kit-pieces"
import { verifySellerPlanShare, decideSellerPlanPricing } from "@/lib/listing-presentation/presell-policy"
import { createClient } from "@/lib/supabase/server"
import { resolvePortalExperience } from "@/lib/portal/persona-config"
import { PortalPersonaGuide } from "@/app/components/portal/milestone-education-panel"
// WAVE 159 (round Y, lane Y1A — owner addendum 2026-12-09 §1E): THIS PAGE IS THE QR-ACCESSIBLE DIGITAL KIT. "The seller net sheet
// with specific projected dollar proceeds belongs only in the agent's private, actual meeting presentation, on access-controlled
// agent/broker/compliance surfaces. It is NOT placed in the … QR-accessible digital kit." So EVERY viewer who is not staff of this
// listing — an anonymous scan, a share link, and the seller's own signed-in session (with or without an approved private share) —
// gets the seller-safe CONCEPT (the one deck's SELLER_CMA_EXPLANATION / sellerNetSheetConcept / the one engine's cost categories)
// and no seller figure, decided HERE on the server. Staff of the listing (the gate the artifact door already uses for approval,
// authorizeArtifactActor) see the private appendix — gated AND read by readStaffMeetingAppendix in the deck module, so this route
// itself still names no financial column.
// TOMBSTONE (CLAUDE.md §1 case 3): the 159K3 "Your private estimate" link to the approved seller_net_sheet file was removed from
// this page. The seller's figures now live in the agent's meeting copy of the deck (lib/documents/presentation-deck.ts
// deckForAudience, audience agent_meeting) and in the staff-only appendix (readStaffMeetingAppendix → StaffAppendix below).
import { SELLER_CMA_EXPLANATION, sellerNetSheetConcept, sellerCostCategoriesFor, readStaffMeetingAppendix, screenSellerPlanPieces, type StaffMeetingAppendix } from "@/lib/documents/presentation-deck"
import { tenantPageMetadata } from "@/lib/platform/product-brand"

export const dynamic = "force-dynamic"

/** presentation_sections.status CHECK: pending | scheduled | delivered | viewed | failed.
 *  Only a section a human RELEASED and the drip actually DELIVERED is visible;
 *  'scheduled' has not dripped yet and showing it would run ahead of the drip. */
const VISIBLE_SECTION_STATUS = ["delivered", "viewed"] as const
/** presentation_sections.channel CHECK: email | portal | both. An email-only
 *  section is not a portal section. */
const PORTAL_CHANNELS = ["portal", "both"] as const
/** listing_presentations.presentation_type — the buyer branch has its own home
 *  at /portal/[contactId]/journey; this surface is seller-only. */
const NOT_A_SELLER_PLAN = "buyer_consultation"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
  params: Promise<{ id: string }>
  /** `v` — the kit version a printed / e-mailed address carries; `s` — the agent's private share token for the seller. */
  searchParams?: Promise<{ v?: string | string[]; s?: string | string[] }>
}

/** The seller-safe chapters: how the price is worked out and how a net sheet works — the concept, never a figure. */
function SellerSafeNumbers({ paragraphs, categories }: { paragraphs: string[]; categories: string[] }) {
  return (
    <section aria-labelledby="how-numbers-work" className="mt-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 id="how-numbers-work" className="text-lg font-semibold text-slate-900 dark:text-slate-100">How your numbers are worked out</h2>
      {SELLER_CMA_EXPLANATION.map((p) => <p key={p} className="mt-2 text-sm text-slate-700 dark:text-slate-300">{p}</p>)}
      <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">Your net sheet — how it works</h3>
      {paragraphs.map((p) => <p key={p} className="mt-2 text-sm text-slate-700 dark:text-slate-300">{p}</p>)}
      {categories.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
          {categories.map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}
    </section>
  )
}

const money = (n: number | null) => (n == null ? "not provided" : `$${Math.round(n).toLocaleString("en-US")}`)

/** STAFF ONLY (the listing's agent, or a seat the artifact door's approval rule admits): the private meeting appendix. */
function StaffAppendix({ appendix }: { appendix: StaffMeetingAppendix }) {
  return (
    <section aria-labelledby="staff-appendix" className="mt-8 rounded-xl border border-amber-300 bg-white p-5 shadow-sm dark:border-amber-800 dark:bg-slate-900">
      <h2 id="staff-appendix" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Private meeting appendix — staff of this listing only</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Never shown to the seller&apos;s plan, a scanned code or a share link. Estimates, not a closing statement; the payoff needs the lender&apos;s written statement.</p>
      <p className="mt-3 text-sm text-slate-800 dark:text-slate-200">Value range: {money(appendix.low)} – {money(appendix.mid)} – {money(appendix.high)}</p>
      <ul className="mt-2 space-y-1 text-sm text-slate-800 dark:text-slate-200">
        {appendix.rows.map((r) => (
          <li key={r.label}>{r.label}: list {money(r.listPrice)} · closing costs {money(r.closingCosts)} · commission {r.commission == null ? r.commissionBasis ?? "not on file" : money(r.commission)} · estimated proceeds {money(r.proceeds)}</li>
        ))}
      </ul>
      {/* WAVE 159 (ZD2 — P5): the figures never print without their account — version, assumptions, dates, variable fees. */}
      <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">{appendix.provenance.heading}</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-700 dark:text-slate-300">
        {appendix.provenance.lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </section>
  )
}

const first = (x: string | string[] | undefined) => (Array.isArray(x) ? x[0] : x) ?? null

function Unavailable({ note }: { note: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="max-w-sm text-center">
        <h1 className="mb-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
          This listing plan isn&apos;t available
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">{note}</p>
      </div>
    </div>
  )
}

const HOLD_COPY = "Your agent is still putting it together. You'll get an email the moment it's ready."

// A tenant's public page: an absolute title and no platform pitch (wave 159 round QZ, lane SC1d — tenantPageMetadata). Words
// only: whose plan it is is shown only past readSellerPacketAccess and the release stamp, which the tab does not re-run.
export const metadata = tenantPageMetadata("Your listing plan", null)

export default async function ListingPlanPage({ params, searchParams }: PageProps) {
  const { id } = await params
  const sp = (await searchParams) ?? {}
  const linkVersion = (() => { const v = first(sp.v); return v && /^[a-f0-9]{16}$/.test(v) ? v : null })()
  const shareToken = first(sp.s)

  // The id is visitor-supplied. Shape-check it before it reaches Postgres so a
  // malformed value is a refusal here, not a 22P02 from the driver.
  if (!UUID_RE.test(id)) return <Unavailable note={HOLD_COPY} />

  const supabase = createServiceClient()

  // §3: supabase-js RESOLVES refusals — destructure and READ the error.
  const { data: pres, error: presError } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, contact_id, agent_user_id, property_address, state, appointment_at, presentation_type, status, delivery_approved_at")
    .eq("id", id)
    .maybeSingle()

  // FAIL CLOSED: a read we could not complete must refuse, not render.
  if (presError) {
    console.error("[listing-plan] presentation read refused", presError.message)
    return <Unavailable note={HOLD_COPY} />
  }
  if (!pres) return <Unavailable note={HOLD_COPY} />

  // GATE 2 — nothing reaches the seller until a human stamped the release.
  if (!pres.delivery_approved_at) return <Unavailable note={HOLD_COPY} />
  if (pres.presentation_type === NOT_A_SELLER_PLAN) return <Unavailable note={HOLD_COPY} />
  if (pres.status === "abandoned") return <Unavailable note={HOLD_COPY} />
  // OI-W160-13: no presell chapter is published bare. The seller reads the hold copy; the log names the tenant's next step.
  const noLogo = await publicPageLogoHold(pres.brokerage_id as string | null, "presell_chapter", (pres.agent_user_id as string | null) ?? null)
  if (noLogo) { console.warn(`[listing-plan] ${id}: ${noLogo}`); return <Unavailable note={HOLD_COPY} /> }

  // THE PACKET DECISION (159D): cancelled appointment, revoked recipient, a version never printed → nothing opens.
  const access = await readSellerPacketAccess(supabase as never, { presentationId: id, linkVersion })
  if (!access.open) return <Unavailable note={HOLD_COPY} />

  // WHO IS LOOKING. The seller contact (same tenant as the plan) — their e-mail for the session match, their type and persona for
  // the guide. Every read fails toward "anonymous" (less shown), never toward more.
  type SellerRow = { email: string | null; contact_type: string | null; contact_persona: string | null }
  let seller: SellerRow | null = null
  if (pres.contact_id) {
    const { data: ct, error: ctErr } = await supabase
      .from("contacts").select("email, contact_type, contact_persona").eq("id", pres.contact_id).eq("brokerage_id", pres.brokerage_id).maybeSingle()
    if (ctErr) console.error("[listing-plan] seller read refused", ctErr.message)
    seller = ctErr ? null : ((ct as SellerRow | null) ?? null)
  }
  let sessionIsSeller = false
  let sessionUserId: string | null = null
  try {
    const session = await createClient()
    const { data: auth } = await session.auth.getUser()
    const email = auth?.user?.email?.trim().toLowerCase() ?? ""
    sessionUserId = typeof auth?.user?.id === "string" ? auth.user.id : null
    sessionIsSeller = !!email && !!seller?.email && seller.email.trim().toLowerCase() === email
  } catch {
    sessionIsSeller = false
    sessionUserId = null
  }
  const viewing = decideSellerPlanPricing({
    access,
    plan: { brokerageId: String(pres.brokerage_id), presentationId: id, contactId: (pres.contact_id as string | null) ?? null, currentVersion: access.currentVersion },
    shareClaim: verifySellerPlanShare(shareToken, new Date()),
    shareTokenPresent: !!shareToken,
    sessionIsSeller,
  })
  const isSeller = viewing.viewer === "seller_session" || viewing.viewer === "seller_share_link"

  // §1E: no seller figure for anyone but STAFF OF THIS LISTING — the seller's session and an approved private share included
  // (decideSellerPlanPricing still says WHO is looking: the seller sees their appointment and their guide, never a figure). Staff =
  // a user of THIS tenant whom the artifact door's approval gate admits over the listing's agent (the agent, or a broker / admin /
  // compliance seat the marketing approval rule admits). The gate and the read are one function: for anyone else it answers null and
  // nothing is selected, so a column never fetched cannot leak through a stray render. A refused read answers null too.
  const appendix = await readStaffMeetingAppendix(supabase as never, {
    brokerageId: String(pres.brokerage_id), presentationId: id, principalUserId: (pres.agent_user_id as string | null) ?? null,
    contactId: (pres.contact_id as string | null) ?? null, viewerUserId: sessionUserId,
  })
  const costs = await sellerCostCategoriesFor(pres.state as string | null, pres.delivery_approved_at as string | null)
  const conceptSlide = sellerNetSheetConcept(costs.stateName, costs.labels)
  const concept = conceptSlide.layout === "content" ? { paragraphs: conceptSlide.paragraphs ?? [], categories: conceptSlide.bullets ?? [] } : { paragraphs: [], categories: [] }
  const guide = resolvePortalExperience({ contactType: seller?.contact_type ?? "seller", persona: isSeller ? seller?.contact_persona ?? null : null, view: "seller" })

  const { data: sectionRows, error: sectionsError } = await supabase
    .from("presentation_sections")
    .select("id, section_key, section_order, title, body, status, channel, render_id")
    .eq("presentation_id", id)
    .in("status", VISIBLE_SECTION_STATUS as unknown as string[])
    .in("channel", PORTAL_CHANNELS as unknown as string[])
    .order("section_order", { ascending: true })

  if (sectionsError) {
    console.error("[listing-plan] section read refused", sectionsError.message)
    return <Unavailable note={HOLD_COPY} />
  }

  type SectionRow = {
    id: string
    section_key: string
    section_order: number | null
    title: string | null
    body: Record<string, unknown> | null
    status: string | null
    channel: string | null
    render_id: string | null
  }
  const sections = (sectionRows ?? []) as SectionRow[]
  if (sections.length === 0) return <Unavailable note={HOLD_COPY} />

  // Each section's on-screen bullets: render_id → remotion_composition_renders, pinned to THIS plan's tenant.
  const renderIds = [...new Set(sections.map((s) => s.render_id).filter((x): x is string => !!x))]
  const renderById = new Map<string, { input_props: Record<string, unknown> | null }>()
  // A render another presentation also names is not this seller's clip (another seller's plan): refused, never played here.
  const sharedRenderIds = new Set<string>()
  if (renderIds.length > 0) {
    const { data: renders, error: rendersError } = await supabase
      .from("remotion_composition_renders")
      .select("id, input_props")
      .eq("brokerage_id", pres.brokerage_id)
      .in("id", renderIds)
    if (rendersError) {
      // Non-fatal: the plan still reads as text. Never silently swallow it.
      console.error("[listing-plan] render read refused", rendersError.message)
    }
    for (const r of (rendersError ? [] : (renders ?? [])) as Array<{ id: string; input_props: Record<string, unknown> | null }>) {
      renderById.set(r.id, { input_props: r.input_props })
    }
    const { data: others, error: othersErr } = await supabase
      .from("presentation_sections").select("render_id").eq("brokerage_id", pres.brokerage_id).in("render_id", renderIds).neq("presentation_id", id)
    if (othersErr) { console.error("[listing-plan] render ownership read refused", othersErr.message); for (const r of renderIds) sharedRenderIds.add(r) }
    for (const o of (othersErr ? [] : (others ?? [])) as Array<{ render_id: string | null }>) if (o.render_id) sharedRenderIds.add(o.render_id)
  }

  // ONE path for "may this chapter's clip play" (§6): 159V's rendition reader. A clip plays only when the reader PROBED a
  // playable file of THIS plan's tenant (and agent); still being made, no file, another tenant's or another seller's render →
  // no player, and the chapter reads "being prepared". Nothing is sent or written by the reader.
  type ChapterVideo = { videoUrl: string | null; playerUrl: string | null; thumbnailUrl: string | null; transcript: string | null }
  const videoByRender = new Map<string, ChapterVideo>()
  if (renderIds.length > 0) {
    const { videoForChannels } = await import("@/lib/video/playable-video")
    for (const renderId of renderIds) {
      if (!renderById.has(renderId) || sharedRenderIds.has(renderId)) continue
      try {
        const { rendition, packages } = await videoForChannels({ renderId }, [{ channel: "portal" }], { client: supabase as never, recipientContactId: (pres.contact_id as string | null) ?? null })
        const pkg = packages[0]
        if (!rendition.playable || !pkg || !pkg.deliver || pkg.channel !== "portal") continue
        if (rendition.brokerageId !== pres.brokerage_id) continue
        if (rendition.agentUserId && pres.agent_user_id && rendition.agentUserId !== pres.agent_user_id) continue
        const inline = /^https?:\/\//i.test(pkg.videoUrl) ? pkg.videoUrl : null
        if (!inline && !rendition.playerUrl) continue
        videoByRender.set(renderId, { videoUrl: inline, playerUrl: inline ? null : rendition.playerUrl, thumbnailUrl: pkg.thumbnailUrl, transcript: pkg.transcript })
      } catch (e) {
        console.error("[listing-plan] rendition read failed", e instanceof Error ? e.message : e)
      }
    }
  }

  // WAVE 159 (ZD2 — P5): THE SELLER'S OWN FIGURES, BY VALUE, ON THE QR-SERVED PAGE. Everything the page would show for a part —
  // its note, its narrative, the clip's on-screen bullets and its transcript — is screened against THIS seller's figures by the deck
  // module (this route still names no financial column). A part that carries one is withheld; an unscreenable plan is not served.
  const screened = await screenSellerPlanPieces(supabase as never, {
    brokerageId: String(pres.brokerage_id), presentationId: id,
    pieces: sections.map((s) => {
      const props = (s.render_id ? renderById.get(s.render_id)?.input_props : null) as { bullets?: unknown; captionScript?: unknown; narrationScript?: unknown } | null | undefined
      return { key: s.id, texts: [JSON.stringify(s.body ?? {}), s.title, Array.isArray(props?.bullets) ? (props!.bullets as unknown[]).join(" \n ") : null, typeof props?.captionScript === "string" ? props.captionScript : null, s.render_id ? videoByRender.get(s.render_id)?.transcript ?? null : null] }
    }),
  })
  if (!screened.ok) {
    console.error("[listing-plan] figure screen could not run — the plan is not served unscreened", screened.reason)
    return <Unavailable note={HOLD_COPY} />
  }
  let leakedBodies = 0
  const segments: PlanSegment[] = sections.map((s) => {
    const figureHit = screened.withheld.get(s.id)
    if (figureHit) {
      leakedBodies++
      console.error(`[listing-plan] section ${s.section_key} withheld — a private seller figure (${figureHit.join("; ")})`)
      return { key: s.section_key, title: "Part of your plan", note: "Your agent is finishing this part — it is walked through in person at our meeting.", narrative: null, bullets: [], videoUrl: null, playerUrl: null, thumbnailUrl: null, transcript: null }
    }
    // Defense in depth — the canonical customer-facing guard, applied again at
    // the last chokepoint. A body that leaks a subject valuation is dropped.
    const leaks = s.body ? findSuggestedPriceLeaks(s.body) : []
    if (leaks.length > 0) {
      leakedBodies++
      console.error(`[listing-plan] section ${s.section_key} body withheld — price leak at ${leaks.join(", ")}`)
    }
    const body = leaks.length === 0 ? (s.body ?? {}) : {}
    const render = s.render_id ? renderById.get(s.render_id) : undefined
    const rawBullets = (render?.input_props as { bullets?: unknown } | null | undefined)?.bullets
    const bullets = Array.isArray(rawBullets)
      ? rawBullets.filter((b): b is string => typeof b === "string").slice(0, 6)
      : []
    const video = s.render_id ? videoByRender.get(s.render_id) : undefined
    return {
      key:       s.section_key,
      title:     s.title ?? s.section_key,
      note:      typeof body.note === "string" ? body.note : null,
      narrative: typeof body.market_narrative === "string" ? body.market_narrative : null,
      bullets,
      videoUrl:     video?.videoUrl ?? null,
      playerUrl:    video?.playerUrl ?? null,
      thumbnailUrl: video?.thumbnailUrl ?? null,
      transcript:   video?.transcript ?? null,
    }
  })

  // Resolve the agent + brokerage for the header (public identity, not financials).
  let agentName: string | null = null
  if (pres.agent_user_id) {
    const { data: u, error: uErr } = await supabase
      .from("users").select("first_name, last_name").eq("id", pres.agent_user_id).maybeSingle()
    if (uErr) console.error("[listing-plan] agent read refused", uErr.message)
    const uu = u as { first_name?: string | null; last_name?: string | null } | null
    agentName = [uu?.first_name, uu?.last_name].filter(Boolean).join(" ").trim() || null
  }
  let brokerageName: string | null = null
  if (pres.brokerage_id) {
    const { data: b, error: bErr } = await supabase
      .from("brokerages").select("name").eq("id", pres.brokerage_id).maybeSingle()
    if (bErr) console.error("[listing-plan] brokerage read refused", bErr.message)
    brokerageName = (b as { name?: string | null } | null)?.name ?? null
  }

  // The seller opening this page IS the read receipt — presentation_sections
  // carries `viewed_at` and a 'viewed' status in its CHECK with no writer
  // anywhere in the tree until now (§1.2: build the missing half). Monotone and
  // idempotent: guarded on status='delivered' so it never regresses a row and an
  // overlapping visit is a no-op. §3: a matching-nothing UPDATE also resolves, so
  // .select() the rows back and read the error rather than assuming.
  const deliveredIds = sections.filter((s) => s.status === "delivered").map((s) => s.id)
  if (deliveredIds.length > 0) {
    const { data: seen, error: seenErr } = await supabase
      .from("presentation_sections")
      .update({ status: "viewed", viewed_at: new Date().toISOString() })
      .in("id", deliveredIds)
      .eq("status", "delivered")
      .select("id")
    if (seenErr) console.error("[listing-plan] view receipt refused", seenErr.message)
    else if ((seen ?? []).length === 0) console.warn("[listing-plan] view receipt matched 0 rows", { presentationId: id })
  }

  const apptLabel = pres.appointment_at
    ? new Date(pres.appointment_at as string).toLocaleString("en-US", {
        weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit",
      })
    : null

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-12 dark:from-slate-950 dark:to-slate-900">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-700 dark:text-amber-500">
            Your listing plan
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {pres.property_address ?? "Your home"}
          </h1>
          {(agentName || brokerageName) && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Prepared by {[agentName, brokerageName].filter(Boolean).join(" · ")}
            </p>
          )}
          {apptLabel && isSeller && (
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-500">
              We meet {apptLabel}
            </p>
          )}
        </header>

        <ListingPlanSegments segments={segments} />

        <SellerSafeNumbers paragraphs={concept.paragraphs} categories={concept.categories} />

        {appendix && <StaffAppendix appendix={appendix} />}

        <div className="mt-8">
          <PortalPersonaGuide experience={guide} idSuffix="plan" />
        </div>

        <footer className="mt-10 text-center text-xs text-slate-500 dark:text-slate-500">
          {!appendix && (
            <p>
              Your home&apos;s specific numbers are walked through in person at our meeting.
            </p>
          )}
          {leakedBodies > 0 && (
            <p className="mt-1">Part of this plan is still being finalized by your agent.</p>
          )}
        </footer>
      </div>
    </div>
  )
}
