/**
 * Chain: listing-appt-prep
 *
 * STARTED FROM THE LISTING-APPOINTMENT BOOKING, FOR THE SELLER (owner, wave 87:
 * "listing presentation prep which inlcudes the cma needs to be for a seller as
 * this is started from the listing appointmtent booking").
 *
 * THIS IS THE ORIGINAL AND THE SURVIVOR (lane 88D, owner wave 88: "listing
 * appointment already coded and built the listing prep … with drip including
 * video sections … you now just wrote it again in the last wave"). Its trigger is
 * the one it has always declared — the `listing.appointment_set` event — and the
 * orchestrator's chain registry (lib/orchestrator/internal.ts orchestrateEvent)
 * starts it with the EVENT's id as triggerEventId. Lane 87B's second module
 * (lib/listing-presentation/booking-prep.ts) is retired onto the foot of this file:
 * what it added that this chain lacked — every booking path fires it, only for a
 * SELLER, one run per booking, the cron as a safety net — is carried here as
 * fireListingAppointmentSetForBooking, which records the event every booking path
 * (agent calendar, listing consult + stage, AI-ISA seller milestone, AI-ISA/voice
 * at the agent's confirm, the seller's self-booking from the report page or the
 * portal, and the listing-presentation-prep cron) now fires.
 *
 * Often no listing record exists yet — everything runs against the SELLER
 * contact + the seller's property data resolved from the booking.
 *
 * Steps:
 *   1. generate_cma         — runs canonical CMA pipeline against property data
 *   2. generate_presentation — builds listing presentation from CMA output
 *   3. generate_chapter_videos — produces N short videos (one per chapter)
 *      using DID avatar + agent's cloned voice
 *   4. enroll_drip          — schedules each chapter video as a touchpoint
 *      timed to land before the appointment date
 *   5. send_pre_listing_kit — Wave 36. Mails a physical Lob kit
 *      (letter + postcard) to the contact's verified mailing address,
 *      scheduled to arrive 2-3 days before the appointment. The kit
 *      "sells the system before setting foot in the home" — referencing
 *      the chapter-video drip the contact is already receiving so the
 *      mailer reinforces a coordinated, tech-forward presentation. Soft-
 *      fails if no verified address exists (the digital drip is still
 *      enough on its own) — never blocks the chain.
 *
 * The agent gets a notification at each step's completion. By default the
 * chain runs to completion automatically; CMA and presentation steps can be
 * gated for human approval if the brokerage opts in.
 */

import { createServiceClient } from "@/lib/supabase/service"
import type { WorkflowChain } from "../types"
import type { generatePropertyChapterVideos as realGeneratePropertyChapterVideos, PresentationChapter } from "@/lib/video/chapter-video-generator"
import type { DirectMailCopyContext } from "@/lib/direct-mail/draft-copy"
import { pushPortalValueCard } from "@/lib/kernel/portal-value"
import { CalendarEventType } from "@/lib/kernel/calendar-types"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
// THE ONE lead-time policy (wave 157, lane 157M.1) — pure, no server graph.
import { decideListingAppointmentBooking } from "@/lib/home-value/listing-appointment"
import { resolveBookingAgentUserId } from "@/lib/auth/agent-work-oversight"

// ---------------------------------------------------------------------------
// Injection seam for the three MONEY-SPENDING leaves of this chain.
//
// The orchestration (engine step routing, gating, run-dedupe, drip enrollment,
// portal-card push) is the SYSTEM UNDER TEST and must run for real. The leaves
// that actually spend money — the AVM/AI CMA, the AI listing presentation, and
// the D-ID + ElevenLabs chapter-video renders — are the only things a test must
// not invoke for real. These executors default to the real implementations
// (loaded lazily exactly as the handlers did before) and can be overridden in a
// simulator via setListingApptPrepExecutors() so CI exercises the REAL control
// flow while injecting fakes for the external, costly side-effects.
// ---------------------------------------------------------------------------
export interface ListingApptPrepExecutors {
  generateCMA: (args: any) => Promise<any>
  generatePresentation: (args: any) => Promise<any>
  generateChapterVideos: typeof realGeneratePropertyChapterVideos
}

const realExecutors: ListingApptPrepExecutors = {
  // THE SERVER-ONLY CORE, not the "use server" action (lane 86F). This called
  // app/actions/ai-cma.ts::generateAICMA, whose first gate is auth.getUser() on
  // the COOKIE client — and this chain runs from the orchestrator, from the stage
  // pipeline's service-client automations and from the AI-ISA booking webhook, so
  // every unattended run was refused "Unauthorized" at step 1. The core takes the
  // tenant from the RUN and proves the agents.id/users.id pair inside it.
  generateCMA: async (args) => {
    const { generateCmaReport } = await import("@/lib/cma/ai-cma-report")
    const { brokerageId, agentUserId, ...params } = args ?? {}
    return generateCmaReport(createServiceClient(), { brokerageId, agentUserId, params })
  },
  // The SERVER-ONLY core, not the "use server" action wrapping it. This chain is
  // started unattended by lib/ai-isa/book-seller-appointment.ts (a webhook lane
  // with no session), and the action's supabase.auth.getUser() gate returned
  // "Unauthorized" there — step 2 failed before it did any work. The core takes
  // the tenant explicitly from the run's context instead of from a session.
  // ── THE ARTIFACT SET THE OWNER NAMED (ruling 2026-09-05) ────────────────────
  // "the original autonomous should be cma + marketing plan + presentation/slide
  //  deck (packet is for printouts) turned into chapter reels"
  //
  // This called generateAiListingPresentation, which writes a listing_presentations
  // row carrying ONLY the AI narrative. It populates NONE of the typed columns the
  // readers actually read — cma_low_value / cma_mid_value / cma_high_value /
  // cma_narrative / marketing_plan / slide_deck / net_sheet are all left NULL — and
  // three separate surfaces read exactly those columns:
  //     app/dashboard/listings/presentations/[id]/page.tsx   (the agent's viewer,
  //       which coerces with `Number(pres.cma_low_value ?? 0)`, so the agent saw $0)
  //     app/portal/listing-plan/[id]/page.tsx                (the seller's plan)
  //     lib/listing-presentation/section-drip.ts             (the drip sections)
  //
  // AND IT SILENTLY BLOCKED THE REPAIR. The listing-presentation-prep cron is
  // idempotent by design — it SKIPS any appointment that already has a
  // listing_presentations row (route.ts:149). So whichever producer ran first won,
  // and when this chain won, the complete builder never ran for that seller at all:
  // a presentation with a $0 range, no marketing plan and no slide deck, permanently.
  //
  // THE SURVIVOR (§1.1) is lib/workflow/intelligence/listing-presentation-builder.ts
  // ::buildListingPresentation — the same producer the cron and the on-demand
  // workflow route already use. It writes the owner's set exactly: the CMA snapshot
  // columns, the 3-price net sheet, the marketing plan, the slide deck, and the
  // listing-agreement packet (which stays what the owner says it is — the printout,
  // not part of what becomes reels). Pointing this chain at it makes ALL THREE
  // autonomous entry points one producer, so "which ran first" stops mattering.
  //
  // NOT A DELETION, AND NOT A REVERSAL OF THE EARLIER RULING.
  // generateAiListingPresentation survives on its own authenticated door
  // (app/actions/ai-listing-presentation.ts, reached from the CMA → Presentation
  // tab), where it was already adjudicated the survivor of a DIFFERENT pair — see
  // the tombstone at app/actions/cma-presentation/presentation-assembler.ts:28. The
  // two are not duplicates of each other: that door is an agent ASKING for an AI
  // narrative in their own words, and its update arm attaches that narrative to the
  // existing row rather than creating a second one, so the two now compose on ONE
  // row per appointment instead of racing to define it.
  generatePresentation: async (args) => {
    const { buildListingPresentation } = await import("@/lib/workflow/intelligence/listing-presentation-builder")
    const p = args.propertyData ?? {}
    const built = await buildListingPresentation({
      brokerageId:     args.brokerageId,
      // The builder takes agentUserId (users.id); this chain resolved an agents.id
      // for the CMA step. agents.id and users.id are DISJOINT (CLAUDE.md §3), so the
      // run's own agentUserId is passed rather than the agent row's id.
      agentUserId:     args.agentUserId ?? null,
      contactId:       args.contactId ?? null,
      appointmentId:   args.appointmentId ?? null,
      appointmentAt:   args.appointmentAt ?? null,
      listingId:       args.listingId ?? null,
      propertyAddress: p.address,
      state:           p.state,
      city:            p.city ?? null,
      zip:             p.zipCode ?? p.zip ?? null,
      bedrooms:        p.bedrooms ?? null,
      bathrooms:       p.bathrooms ?? null,
      sqft:            p.sqft ?? null,
      yearBuilt:       p.yearBuilt ?? null,
      // THE CMA STEP 1 ALREADY PAID FOR. Without this the builder runs the SAME
      // engine again (lib/cma/ai-cma-orchestrator::runAiCma), buying a second set
      // of comps for the same house — and producing a second, independent number
      // that can disagree with the cma_reports row the agent opens.
      cma:             args.cma ?? undefined,
    })
    if (!built.success || !built.result) {
      return { success: false, error: built.error ?? "Listing presentation build failed" }
    }
    // Shape-adapt to what step 2's handler already returns, so the chapter-video and
    // drip steps downstream are untouched. `chapters` comes from the slide deck —
    // the deck IS the chapter list the owner is describing.
    return {
      success: true,
      presentationId: built.result.presentationId,
      chapters: (built.result.slideDeck ?? []).map((s: { title: string }) => ({ title: s.title })),
      content: built.result,
    }
  },
  // Lazily import the D-ID + ElevenLabs chapter-video pipeline so merely loading
  // this chain module (e.g. in a tsx simulator) does NOT eagerly pull the video/
  // direct-mail dispatch graph. Same lazy pattern as the two leaves above; tests
  // inject a fake so no D-ID render is ever submitted in CI.
  generateChapterVideos: async (args) => {
    const { generatePropertyChapterVideos } = await import("@/lib/video/chapter-video-generator")
    return generatePropertyChapterVideos(args)
  },
}

let activeExecutors: ListingApptPrepExecutors = realExecutors

// TOMBSTONE (lane 87B): listingApptPrepDedupeKey (`listing_appt_${listingId}`) is RETIRED.
// It keyed a prep run on the LISTING, which a home-value or AI-ISA seller does not have, so
// only two of the five booking paths could use it and the other three keyed on their own
// calendar row — two keys for one appointment. It was also not a uuid, and
// workflow_runs.trigger_event_id is a uuid FK to lifecycle_events(id). SURVIVOR: this
// chain's own trigger at the foot of this file (fireListingAppointmentSetForBooking, lane
// 88D): one `listing.appointment_set` lifecycle event per booking, whose id the
// orchestrator hands the engine as triggerEventId.


/** Override the money-spending leaf executors (tests only). Pass null to reset to real.
 *  CENSUS NOTE: a test seam by design — readers are scripts/listing-appt-prep-simulator.ts:181,
 *  buyer-intent-conversion-simulator.ts:113, seller-appt-conversion-simulator.ts:96.
 *  @proofSeam mutable module-level executor override; must stay exported for the three simulators above. */
export function setListingApptPrepExecutors(next: Partial<ListingApptPrepExecutors> | null): void {
  activeExecutors = next ? { ...realExecutors, ...next } : realExecutors
}

export const listingApptPrepChain: WorkflowChain = {
  key: "listing-appt-prep",
  label: "Listing Appointment Prep",
  triggerEvent: "listing.appointment_set",
  steps: [
    // -----------------------------------------------------------------------
    // 0. Prep the seller's portal — the flywheel.
    //    The listing-appointment target is ALWAYS a contact (the event only
    //    fires with a contactId — see ai-calendar-management createAppointment),
    //    so the seller has a portal. Push ONE value card up front —
    //    "your home's market position is being prepared" — so the portal
    //    carries value BEFORE the agent even arrives. Idempotent per
    //    (contact, "listing_appt_prep", day) via pushPortalValueCard; soft —
    //    a portal push must never block the chain's primary work.
    // -----------------------------------------------------------------------
    {
      key: "prep_seller_portal",
      label: "Prep Seller Portal",
      handler: async (ctx) => {
        if (!ctx.contactId) {
          return { success: true, output: { skipped: true, reason: "no_contact_id" } }
        }
        const property = ctx.metadata.property_data ?? {}
        const addressLine =
          [property.address, property.city].filter(Boolean).join(", ") || "your home"
        const push = await pushPortalValueCard({
          brokerageId: ctx.brokerageId,
          contactId: ctx.contactId,
          title: "We're preparing your home's market position",
          summary:
            `Your agent is putting together a tailored market analysis for ${addressLine} ` +
            `ahead of your listing appointment. You'll see the pricing strategy, a custom ` +
            `presentation, and short chapter videos arrive here over the next few days.`,
          updateType: "listing_appt_prep",
          metadata: {
            appointment_date: ctx.metadata.appointment_date ?? null,
            chain_run_id: ctx.runId,
          },
        })
        return { success: true, output: { pushed: push.pushed, reason: push.reason } }
      },
    },

    // -----------------------------------------------------------------------
    // 1. Generate CMA
    // -----------------------------------------------------------------------
    {
      key: "generate_cma",
      label: "Generate CMA",
      handler: async (ctx) => {
        const svc = createServiceClient()
        const propertyData = ctx.metadata.property_data
        if (!propertyData?.address) {
          return { success: false, error: "Missing property data on appointment" }
        }
        if (!ctx.contactId || !ctx.agentUserId) {
          return { success: false, error: "Missing contact or agent context" }
        }

        // Resolve agent row (the CMA core expects an agents.id, not a users.id) —
        // INSIDE the run's tenant: users.id and agents.id are disjoint (§3) and a
        // user with agents rows in two brokerages must not be filed under the other.
        const { data: agent, error: agentError } = await svc
          .from("agents")
          .select("id")
          .eq("user_id", ctx.agentUserId)
          .eq("brokerage_id", ctx.brokerageId)
          .maybeSingle()

        if (agentError) return { success: false, error: `Agent lookup refused: ${agentError.message}` }
        if (!agent) return { success: false, error: "Agent profile not found" }

        // ADOPT BEFORE BUYING (wave 157 round 3 — owner rule 2: "repairs missed events or stalled builds, without buying a
        // second CMA"). A run that FAILED after its CMA was bought left that CMA as a stored fact (its step output + the
        // tenant's cma_reports row). A repair run, a rebook after that failure, or any later run for the SAME seller and
        // property adopts it while it is current; only none, or a stale one (recorded with its age), is paid for again.
        const adoptable = await findAdoptableCma(svc, {
          brokerageId: ctx.brokerageId, contactId: ctx.contactId, propertyAddress: propertyData.address, excludeRunId: ctx.runId,
        })
        if (adoptable.kind === "adopt") {
          return { success: true, output: { ...adoptable.output, adopted_cma: adoptable.provenance } }
        }
        const staleNote = adoptable.kind === "stale" ? { prior_cma_not_adopted: adoptable.reason } : {}

        // Use the canonical CMA generator via the injectable executor seam.
        // Real path lazily imports the server action (avoids bundling it into
        // the lib layer at edge); tests inject a fake so no AVM spend in CI.
        //
        // PARAMETER NAMES. This object used `address`/`city`/`state`/`zipCode`/
        // `sqft` — NOT ONE of which is a key on the CMA core's CMAParams, which
        // reads propertyAddress / propertyCity / propertyState / propertyZip /
        // squareFeet. The `as any` on the call is what let it compile. So every
        // CMA generated from a listing appointment ran with an EMPTY address and
        // ZERO square feet: the comps provider was handed ", , " to search on and
        // the subject was valued as a 0-sqft home. It never failed loudly — it
        // returned a CMA built on nothing. `listingType` was missing too, which
        // the pricing strategy branches on.
        // THE SELLER'S STATED UPGRADES (wave 158, lane 158E) — the ONE read of both upgrade stores, so the CMA narrative names
        // what the seller told us at booking. Narrative context only: runAiCma refuses to turn them into a dollar line.
        const { readSellerIntakeFacts } = await import("@/lib/cma/seller-upgrades")
        const sellerFacts = await readSellerIntakeFacts({ brokerageId: ctx.brokerageId, listingId: typeof ctx.metadata.listing_id === "string" ? ctx.metadata.listing_id : null, contactId: ctx.contactId ?? null })
        // MERGED from the retired loadSellerStatedUpgrades (lib/cma/seller-upgrades.ts, tombstone there): a refused store is SAID,
        // never read as "the seller named no upgrades".
        for (const u of sellerFacts.unreadable) console.error(`[listing-appt-prep] seller facts for the CMA unreadable (run ${ctx.runId}): ${u}`)
        const cma = await activeExecutors.generateCMA({
          features: sellerFacts.upgrades.map((u) => u.description),
          // The verified tenant + the users.id the core proves owns agent.id there.
          brokerageId: ctx.brokerageId,
          agentUserId: ctx.agentUserId,
          agentId: agent.id,
          contactId: ctx.contactId,
          propertyAddress: propertyData.address,
          propertyCity: propertyData.city ?? "",
          propertyState: propertyData.state ?? "",
          propertyZip: propertyData.zip ?? propertyData.zipCode ?? "",
          bedrooms: propertyData.bedrooms ?? 0,
          bathrooms: propertyData.bathrooms ?? 0,
          squareFeet: propertyData.sqft ?? 0,
          lotSize: propertyData.lotSize,
          yearBuilt: propertyData.yearBuilt,
          propertyType: propertyData.propertyType ?? "single_family",
          // Left unset unless the appointment actually recorded one. The old
          // `?? "average"` is not a member of the condition vocabulary
          // (excellent|good|fair|poor), so it graded as unknown anyway — but it
          // read on the record as though the property had been assessed.
          condition: propertyData.condition,
          listingType: "seller",
        } as any)

        if (!cma.success) {
          return { success: false, error: cma.error ?? "CMA generation failed" }
        }

        return {
          success: true,
          output: {
            cmaId: cma.id ?? cma.cmaId,
            valuation: cma.valuation,
            pricingStrategy: cma.pricingStrategy,
            ...staleNote,
          },
        }
      },
      retry: { max: 1, delayMs: 2000 },
    },

    // -----------------------------------------------------------------------
    // 2. Generate Listing Presentation (uses CMA output)
    // -----------------------------------------------------------------------
    {
      key: "generate_presentation",
      label: "Generate Listing Presentation",
      handler: async (ctx) => {
        const svc = createServiceClient()
        const propertyData = ctx.metadata.property_data
        if (!ctx.agentUserId) return { success: false, error: "Missing agent context" }

        // Inside the RUN's tenant (lane 87B) — the same pin step 1 carries; a user
        // with agents rows in two brokerages must not be filed under the other.
        const { data: agent, error: agentErr } = await svc
          .from("agents")
          .select("id")
          .eq("user_id", ctx.agentUserId)
          .eq("brokerage_id", ctx.brokerageId)
          .maybeSingle()
        if (agentErr) return { success: false, error: `Agent lookup refused: ${agentErr.message}` }
        if (!agent) return { success: false, error: "Agent profile not found" }

        // Pull seller name from contact
        let sellerName: string | undefined
        if (ctx.contactId) {
          const { data: c } = await svc
            .from("contacts")
            .select("first_name, last_name")
            .eq("id", ctx.contactId)
            .maybeSingle()
          sellerName = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || undefined
        }

        // The APPOINTMENT this prep is for. It is what keeps the presentation to
        // ONE row per meeting: the listing-presentation-prep cron keys its build
        // on appointment_id, so passing it here makes step 2 write onto that same
        // row instead of creating a second one — and a second one would mean a
        // second seller drip (materializePresentationSections runs per row).
        const appointmentId = await resolveAppointmentEventId(svc, {
          metadataAppointmentId: ctx.metadata.appointment_id,
          listingId: ctx.listingId ?? null,
        })

        const result: any = await activeExecutors.generatePresentation({
          // TENANT ANCHOR — the run's brokerage, not a session. The chain is
          // started unattended by the AI-ISA and by the kernel event lane.
          brokerageId: ctx.brokerageId,
          agentId: agent.id,
          // BOTH ID CLASSES, DELIBERATELY. `agentId` is an agents.id (what the CMA
          // step resolved); `agentUserId` is a users.id. They are DISJOINT (§3), and
          // the presentation builder wants the users.id — passing the agents.id
          // there would be a 23503 that loses the whole row. Both travel so the
          // executor picks the one its producer takes rather than converting.
          agentUserId: ctx.agentUserId ?? null,
          // The listing this appointment is for, when there is one. The builder uses
          // it to load the seller's recorded improvements so the CMA narrative
          // accounts for what they have done to the home — the last clause of the
          // owner's CMA ruling. A prospect with no listing yet passes null.
          listingId: ctx.listingId ?? null,
          contactId: ctx.contactId ?? null,
          // ── STEP 1'S CMA, REUSED RATHER THAN RE-BOUGHT ──────────────────────
          // The comment introducing this step has said "(uses CMA output)" since it
          // was written, and until now it did not: generate_cma's output was never
          // read by anything, so the builder ran the engine a second time. Mapped
          // into the builder's narrow shape here.
          //
          // UNITS: confidenceScore is the engine's native 0..1. `valuation` also
          // carries confidenceLevel (0..100) for display — passing THAT would look
          // correct to every type check and render an 8500% confidence.
          //
          // Absent or malformed (a gated/skipped step 1, an older run replayed) it
          // stays undefined and the builder values the property itself, exactly as
          // before. Reuse is an optimisation, never a precondition.
          // (The mapping is cmaForBuilder below — one definition, also read by the safety net's direct build.)
          cma: cmaForBuilder(ctx.previousStepOutputs.generate_cma),
          appointmentId,
          appointmentAt: ctx.metadata.appointment_date ?? null,
          propertyData: {
            address: propertyData.address,
            city: propertyData.city,
            state: propertyData.state,
            zipCode: propertyData.zip ?? propertyData.zipCode ?? "",
            bedrooms: propertyData.bedrooms ?? 0,
            bathrooms: propertyData.bathrooms ?? 0,
            sqft: propertyData.sqft ?? 0,
            lotSize: propertyData.lotSize,
            yearBuilt: propertyData.yearBuilt,
            propertyType: propertyData.propertyType ?? "single_family",
            features: propertyData.features,
            condition: propertyData.condition,
            sellerMotivation: ctx.metadata.seller_motivation,
            timeline: ctx.metadata.timeline,
          },
          sellerInfo: sellerName ? { name: sellerName } : undefined,
          presentationType: "full",
        })

        if (!result?.success) {
          return { success: false, error: result?.error ?? "Presentation generation failed" }
        }

        // THE PITCH REEL rides the chain too (lane 88D). It was queued only by the
        // listing-presentation-prep cron's direct build, so once every booking path
        // started THIS chain (lane 87B) and the cron stood down to "in progress",
        // no booked seller's appointment got one. Same producer, same key (one
        // render per appointment — queueListingPitchReel is idempotent on it);
        // additive, never blocks the prep.
        if (appointmentId && propertyData?.address) {
          try {
            const { queueListingPitchReel } = await import("@/lib/video/listing-pitch-reel")
            await queueListingPitchReel(svc, {
              brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId ?? null,
              appointmentId, address: propertyData.address, contactId: ctx.contactId ?? null,
            })
          } catch (err) {
            console.error(`[listing-appt-prep] pitch reel not queued for appointment ${appointmentId}:`, (err as Error)?.message)
          }
        }

        return {
          success: true,
          output: {
            presentationId: result.presentationId ?? result.id,
            chapters: result.chapters ?? result.sections ?? [],
            content: result.content ?? result.presentation,
          },
        }
      },
      retry: { max: 1, delayMs: 2000 },
    },

    // -----------------------------------------------------------------------
    // 3. Generate per-chapter videos (one short video per presentation chapter)
    // -----------------------------------------------------------------------
    {
      key: "generate_chapter_videos",
      label: "Generate Chapter Videos",
      handler: async (ctx) => {
        const presentation = ctx.previousStepOutputs.generate_presentation
        if (!presentation) {
          return { success: false, error: "No presentation in previous step output" }
        }

        // WAVE 158 (158E): a price-rationale chapter is never rendered for the presell (no render spend, no leak).
        const { isPresellChapterFocusAllowed } = await import("@/lib/listing-presentation/section-drip")
        const offered = presentation.chapters?.length
          ? (presentation.chapters as PresentationChapter[]).filter((c) => isPresellChapterFocusAllowed(c))
          : []
        const chapters = offered.length ? offered : DEFAULT_CHAPTERS

        // WAVE 158 (158E): THEM FIRST — the chapter writer is handed what THIS seller told us (seller-stated, no dollar figures).
        let presentationContent = presentation.content
        try {
          const { readSellerIntakeFacts, sellerStatedFactLines } = await import("@/lib/cma/seller-upgrades")
          const facts = await readSellerIntakeFacts({ brokerageId: ctx.brokerageId, contactId: ctx.contactId ?? null, listingId: typeof ctx.metadata.listing_id === "string" ? ctx.metadata.listing_id : null })
          const lines = sellerStatedFactLines(facts)
          if (lines.length && typeof presentationContent === "string") presentationContent = `${presentationContent}\n\nWhat the seller told us (open each chapter with one of these where it fits; never put a dollar figure on an upgrade):\n${lines.map((l) => `• ${l}`).join("\n")}`
        } catch (e) { console.error(`[listing-appt-prep] seller facts for chapter scripts unreadable: ${(e as Error).message}`) }

        const result = await activeExecutors.generateChapterVideos({
          brokerageId: ctx.brokerageId,
          agentUserId: ctx.agentUserId ?? null,
          contactId: ctx.contactId ?? null,
          presentationId: presentation.presentationId,
          chapters,
          presentationContent,
          propertyData: ctx.metadata.property_data,
        })

        // WAVE 159 (round Y, Y1B — G159-N04): NO APPROVED FULL DECK, NO CHAPTER. The generator HOLDS (nothing rendered, nothing
        // written) until a person approves the seller deck; that is not a failed run — the drip is still planned (enroll_drip)
        // and its parts go as cards, and the chapters are made from the approved deck once it exists.
        if (!result.success && result.held) {
          return { success: true, output: { held: true, reason: result.error ?? "the full presentation deck has not been approved", videoIds: [], chapterTitles: [], chapters, deckChapters: [] } }
        }
        if (!result.success) {
          return { success: false, error: result.error }
        }

        return {
          success: true,
          output: {
            // WAVE 159 (Y1B): index-aligned with videoIds — the approved deck version, plan chapter and idempotency key of each.
            deckChapters: result.deckChapters ?? [],
            videoIds: result.videoIds,
            // chapterTitles is index-aligned with videoIds (succeededTitles in
            // chapter-video-generator) — a partial run reports the chapters that
            // actually reached the provider, not the first N requested.
            chapterTitles: result.chapterTitles,
            // The chapters AS SENT, so enroll_drip can read each reel's `focus`
            // and land it on the section it is the on-camera version of. The
            // generator's return carries titles only.
            chapters,
          },
        }
      },
      retry: { max: 1, delayMs: 5000 },
    },

    // -----------------------------------------------------------------------
    // 4. Enroll the chapter reels in the pre-appointment SECTION DRIP.
    //
    //    This step used to write one activities row per chapter with
    //    activity_type='scheduled_video_touchpoint' and its own hand-rolled
    //    "spread evenly between now and the appointment" arithmetic. NOTHING
    //    consumed those rows — no cron, no reactor, no dispatcher — so the
    //    seller never received a single chapter reel, and the schedule was a
    //    second, competing timetable next to the one that actually delivers.
    //
    //    There is now exactly ONE scheduler (planPresentationSections) and ONE
    //    delivery path (deliverDueSections → dispatchEmail): each reel is linked
    //    to a section of the seller's pre-listing drip and goes out as its own
    //    email with the reel embedded as a clickable thumbnail, spaced across
    //    the window that ends before the listing appointment.
    // -----------------------------------------------------------------------
    {
      key: "enroll_drip",
      label: "Enroll in Pre-Appointment Drip",
      handler: async (ctx) => {
        const videos = ctx.previousStepOutputs.generate_chapter_videos
        let apptDate = ctx.metadata.appointment_date
        // A HELD chapter step (no approved deck yet — wave 159, Y1B) still plans the drip; only a step that produced nothing
        // WITHOUT saying why stops here.
        if (!videos?.videoIds?.length && !videos?.held) {
          return { success: false, error: "No chapter videos available for drip" }
        }
        if (!apptDate) {
          return { success: false, error: "Missing appointment_date in metadata" }
        }
        if (!ctx.contactId) {
          return { success: false, error: "Missing contactId" }
        }

        const svc = createServiceClient()

        // THE BOOKING'S CURRENT DATE, not the one the event carried (wave 157, lane 157M.1 — F5). A run can be in flight
        // when the agent moves the appointment; the reschedule handler re-plans sections that EXIST, and this step plans
        // the ones it creates — on the date the booking holds now, so the two can never disagree.
        const apptId = typeof ctx.metadata.appointment_id === "string" ? ctx.metadata.appointment_id : null
        let bookingCancelled = false
        if (apptId) {
          const { data: bk, error: bkErr } = await svc
            .from("calendar_events").select("start_at, status, metadata").eq("id", apptId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
          if (bkErr) console.error(`[listing-appt-prep] booking ${apptId} unreadable — planning on the event's date: ${bkErr.message}`)
          const b0 = bk as { start_at?: string | null; status?: string | null; metadata?: Record<string, unknown> | null } | null
          const cur = b0?.start_at ?? null
          if (cur && cur !== apptDate) apptDate = cur
          bookingCancelled = !!b0 && (CANCELLED_BOOKING_STATUSES.has(String(b0.status ?? "").toLowerCase()) || (b0.metadata ?? {}).cancelled === true)
        }

        // The presentation the reels belong to. Prefer the one this run just
        // produced; fall back to the newest presentation already on file for
        // this seller (the listing-presentation-prep cron builds one too). A
        // RESOLVE, never a substitution — if neither yields a real row there is
        // nothing to attach to and the step says so.
        const presentationId = await resolveDripPresentation(svc, {
          candidateId: ctx.previousStepOutputs.generate_presentation?.presentationId,
          brokerageId: ctx.brokerageId,
          contactId:   ctx.contactId,
          agentUserId: ctx.agentUserId ?? null,
          appointmentAt: apptDate,
        })
        if (!presentationId) {
          return {
            success: false,
            error:
              "No listing_presentations row to drip against — the presentation step returned no persisted id and this seller has none on file",
          }
        }

        // Idempotent: creates the seller-safe section set + its schedule if the
        // presentation does not have one yet, no-ops if it does.
        const { materializePresentationSections, attachChapterReelsToSections } =
          await import("@/lib/listing-presentation/section-drip")
        const materialized = await materializePresentationSections(presentationId, svc)
        if (!materialized.ok) {
          return { success: false, error: `Could not materialize drip sections: ${materialized.error}` }
        }

        // Carry each chapter's focus through so a reel lands on the section it
        // is the on-camera version of (credibility → credibility, and so on).
        const chapters: Array<{ title: string; focus?: string }> = videos.chapters ?? []
        const focusByTitle = new Map<string, string | undefined>()
        for (const c of chapters) if (!focusByTitle.has(c.title)) focusByTitle.set(c.title, c.focus)

        // WAVE 159 (Y1B): a clip made from the approved deck lands on the LEAD part of its plan chapter (its focus is that part's
        // key) and carries the deck version, sha256 and idempotency key onto the link — the sender holds a clip whose version is
        // no longer the approved one, and a new version's clips replace the unsent ones (attachChapterReelsToSections).
        const deckChapters: Array<{ leadKey?: string; deckVersion?: string; deckSha256?: string; idempotencyKey?: string }> = videos.deckChapters ?? []
        const reels = ((videos.videoIds ?? []) as string[]).map((videoId, i) => {
          const title = videos.chapterTitles?.[i] ?? `Chapter ${i + 1}`
          const dc = deckChapters[i]
          return { videoId, title, focus: dc?.leadKey ?? focusByTitle.get(title) ?? null, chapterIndex: i, deckVersion: dc?.deckVersion ?? null, deckSha256: dc?.deckSha256 ?? null, idempotencyKey: dc?.idempotencyKey ?? null }
        })

        const attached = await attachChapterReelsToSections(presentationId, reels, svc)
        if (!attached.ok) {
          return { success: false, error: `Could not attach chapter reels to the drip: ${attached.error}` }
        }

        // WAVE 159 (159D) — THE CREATIVITY GATE'S MISSING-INFORMATION REQUEST. When the materializer found fewer than three
        // different, evidenced insights about this seller it planned the SHORTER high-value set; the agent gets ONE open task
        // naming exactly what is missing (the kit's evidence-task writer, its own tag) — never a padded series. A full verdict
        // closes that task. And A FAILING CHAPTER IS NEVER SILENT: every reel that could not be placed is told to the agent.
        let insightTask: { taskId: string | null; action: string; error: string | null } | null = null
        if (materialized.creativity) {
          const { data: agentRow, error: agentErr } = ctx.agentUserId ? await svc.from("agents").select("id").eq("user_id", ctx.agentUserId).eq("brokerage_id", ctx.brokerageId).maybeSingle() : { data: null, error: null }
          if (agentErr) console.error(`[listing-appt-prep] agent lookup for the insight request refused: ${agentErr.message}`)
          const { syncEvidenceTask } = await import("@/lib/listing-presentation/meeting-kit")
          insightTask = await syncEvidenceTask(svc as never, { brokerageId: ctx.brokerageId, presentationId, contactId: ctx.contactId ?? null, agentId: (agentRow as { id?: string } | null)?.id ?? null, address: String(ctx.metadata.property_address ?? "this home"), asks: materialized.creativity.missing, met: materialized.creativity.verdict === "full", now: new Date(), surface: "presell" })
          if (insightTask.error) console.error(`[listing-appt-prep] the missing-information request for ${presentationId} was NOT recorded: ${insightTask.error}`)
        }
        const failedChapters = attached.unattached.filter((u) => !/price rationale stays in the meeting materials/.test(u.reason))
        if (failedChapters.length && ctx.agentUserId) {
          const { error: fErr } = await svc.from("notifications").insert({
            user_id: ctx.agentUserId, brokerage_id: ctx.brokerageId, type: "listing_presell_chapter_unplaced",
            title: `${failedChapters.length} pre-meeting video${failedChapters.length === 1 ? "" : "s"} could not be placed in the seller's series`,
            body: `These parts go out without their avatar clip (with the branded section card instead): ${failedChapters.map((u) => u.reason).join("; ")}.`,
            priority: "high", entity_type: "listing_presentation", entity_id: presentationId, is_read: false, channel: "in_app",
          })
          if (fErr) console.error(`[listing-appt-prep] the unplaced-chapter notice was NOT written for ${presentationId}: ${fErr.message}`)
        }

        // A BOOKING CANCELLED WHILE THIS RUN WAS IN FLIGHT (wave 157 round 2): the sections just planned never send. A
        // booking REPLACED by a rebook (a newer row names it in superseded_appointment_id) is withdrawn revivably — the rebook
        // adopts this run and re-plans them; a plain cancel is final.
        if (bookingCancelled && apptId) {
          const { data: repl, error: replErr } = await svc
            .from("calendar_events").select("id").eq("brokerage_id", ctx.brokerageId).eq("metadata->>superseded_appointment_id", apptId).limit(1)
          if (replErr) console.error(`[listing-appt-prep] replacement lookup for ${apptId} refused: ${replErr.message}`)
          const replaced = ((repl as unknown[] | null) ?? []).length > 0
          const r = await handleListingAppointmentChanged(svc, { brokerageId: ctx.brokerageId, calendarEventId: apptId, change: replaced ? "superseded" : "cancelled", origin: "prep_run_enroll_drip", reason: replaced ? "the appointment was rebooked while its prep was running" : "the appointment was cancelled while its prep was running", actor: { type: "manager", managerKey: "listing_concierge" } })
          return { success: true, output: { presentationId, skipped: true, reason: replaced ? "booking_superseded" : "booking_cancelled", sectionsWithdrawn: r.withdrawn } }
        }

        // THE PROGRAMME THIS BOOKING ACTUALLY GOT (wave 157, lane 157M.1 — owner ruling 1). Read back from the rows the
        // planner wrote, never assumed: a condensed plan is reported as condensed, the agent is told the full seven-day
        // programme did not run, and `full_programme` is true ONLY when every planned part is scheduled across a full
        // runway — so a short-notice booking can never surface as a completed full funnel.
        const { data: planRows, error: planErr } = await svc
          .from("presentation_sections").select("status, body").eq("presentation_id", presentationId)
        if (planErr) console.error(`[listing-appt-prep] plan read-back refused for ${presentationId}: ${planErr.message}`)
        const rowsRead = (planRows as Array<{ status: string; body: Record<string, unknown> | null }> | null) ?? []
        const programmeOf = (b: Record<string, unknown> | null) => {
          const p = b && typeof b === "object" ? (b as Record<string, unknown>).plan : null
          return p && typeof p === "object" ? String((p as Record<string, unknown>).programme ?? "") : ""
        }
        const condensed = rowsRead.some((r) => programmeOf(r.body) === "condensed" || programmeOf(r.body) === "appointment_passed")
        const scheduledCount = rowsRead.filter((r) => r.status === "scheduled").length
        // WAVE 159 (round Y, Y1B — G159-N05/N06): a part that rides INSIDE a chapter message is 'pending' by design (it is never
        // sent on its own) — it is CARRIED, not held back. Only a part no chapter carries is held.
        const stateOf = (b: Record<string, unknown> | null) => {
          const p = b && typeof b === "object" ? (b as Record<string, unknown>).plan : null
          return p && typeof p === "object" ? String((p as Record<string, unknown>).state ?? "") : ""
        }
        const { CARRIED_IN_CHAPTER } = await import("@/lib/listing-presentation/section-drip")
        const carriedCount = rowsRead.filter((r) => r.status === "pending" && stateOf(r.body) === CARRIED_IN_CHAPTER).length
        const pendingCount = rowsRead.filter((r) => r.status === "pending" && stateOf(r.body) !== CARRIED_IN_CHAPTER).length
        const presell = (ctx.metadata.presell_programme ?? null) as Record<string, unknown> | null
        const fullProgramme = !planErr && rowsRead.length > 0 && !condensed && pendingCount === 0 && presell?.full_programme_available !== false
        if (!fullProgramme && ctx.agentUserId) {
          const { error: nErr } = await svc.from("notifications").insert({
            user_id: ctx.agentUserId, brokerage_id: ctx.brokerageId, type: "listing_presell_condensed",
            title: "The full seven-day seller programme is not running for this appointment",
            body: `This listing appointment is too close for the full pre-appointment programme, so the whole presentation goes in ${scheduledCount} longer chapter${scheduledCount === 1 ? "" : "s"} (at most one a day)${carriedCount ? `, carrying ${carriedCount} more part${carriedCount === 1 ? "" : "s"} inside them` : ""}${pendingCount ? `; ${pendingCount} part${pendingCount === 1 ? " is" : "s are"} held back` : ""}. The seller can also open the full presentation on demand from their plan page.`,
            priority: "high", entity_type: "listing_presentation", entity_id: presentationId, is_read: false, channel: "in_app",
          })
          if (nErr) console.error(`[listing-appt-prep] condensed-programme notice NOT written for ${presentationId}: ${nErr.message}`)
        }

        return {
          success: true,
          output: {
            full_programme:       fullProgramme,
            programme_mode:       fullProgramme ? "full" : "condensed",
            sections_scheduled:   scheduledCount,
            sections_held:        pendingCount,
            presentationId,
            sectionsMaterialized: materialized.inserted,
            reelsAttached:        attached.attached,
            newSectionsCreated:   attached.newSections,
            // Never silently dropped — an unplaced reel is reported on the step.
            reelsUnattached:      attached.unattached,
            // WAVE 159 (159D): the creativity gate's verdict, the packet version and the missing-information request.
            creativity:           materialized.creativity ? { verdict: materialized.creativity.verdict, insights: materialized.creativity.insights.length, missing: materialized.creativity.missing, rule: materialized.creativity.rule } : null,
            packet:               materialized.packet ?? null,
            insightRequest:       insightTask,
          },
        }
      },
    },

    // -----------------------------------------------------------------------
    // 5. Send pre-listing physical kit (Wave 36)
    //    Lob letter + postcard mailed to the contact's verified address,
    //    timed to arrive 2-3 days before the appointment. Soft-fails so
    //    the digital drip alone still completes the chain cleanly.
    // -----------------------------------------------------------------------
    {
      key: "send_pre_listing_kit",
      label: "Send Pre-Listing Physical Kit",
      handler: async (ctx) => {
        if (!ctx.contactId) {
          return { success: true, output: { skipped: true, reason: "no_contact_id" } }
        }

        const apptDateRaw = ctx.metadata.appointment_date
        if (!apptDateRaw) {
          return { success: true, output: { skipped: true, reason: "no_appointment_date" } }
        }

        // The kit should land 2-3 days before the appointment. Lob's
        // typical first-class transit is 4-7 days for postcards and
        // 5-8 for letters; if the appointment is < 7 days out the kit
        // wouldn't arrive in time, so we soft-skip to avoid wasting
        // spend on a piece the contact would receive AFTER the
        // appointment.
        const apptTime = new Date(apptDateRaw).getTime()
        const leadDays = Math.floor((apptTime - Date.now()) / 86_400_000)
        // WAVE 157 (157M.3, owner ruling 7): the arrival estimate is TRUTHFUL — the latest first-class arrival of the pieces must
        // land a full day before the meeting (lib/listing-presentation/presell-policy.ts estimateKitArrival), not "≥ 7 days".
        const { estimateKitArrival, loadPresellPolicy, decideKitSpend } = await import("@/lib/listing-presentation/presell-policy")
        const arrival = estimateKitArrival(["letter", "postcard"], new Date(), new Date(apptTime).toISOString())
        if (!arrival.arrivesBeforeMeeting) {
          return {
            success: true,
            output:  { skipped: true, reason: "appointment_too_soon_for_mail", lead_days: leadDays, estimated_arrival: { earliest: arrival.earliest, latest: arrival.latest } },
          }
        }
        // NO MAILED PROVIDER CALL WITHOUT THE TENANT'S SPEND SETTINGS (ruling 7): the kit is bought only when the tenant switched it
        // on with a per-kit ceiling that covers the pieces. Read before the address, the templates or any provider. The digital
        // funnel and the printable materials are untouched by a "no".
        const { DIRECT_MAIL_PIECE_COST_USD } = await import("@/lib/vendor-governance/cost-normalizer")
        const kitCost = DIRECT_MAIL_PIECE_COST_USD.letter + DIRECT_MAIL_PIECE_COST_USD.postcard
        // Hoisted (WAVE 158, 158H): the same policy read decides the optional box kit below — one read, one setting.
        const { policy: presellPolicy, source: policySource } = await loadPresellPolicy(createServiceClient(), ctx.brokerageId)
        {
          const spend = decideKitSpend(presellPolicy, kitCost)
          if (!spend.ok) return { success: true, output: { skipped: true, reason: spend.reason, policy_source: policySource, kit_cost_usd: kitCost } }
        }

        // STILL WANTED? (wave 157, lane 157M.1 — F6 / W157-50). The kit is the chain's LAST step and the run can be days
        // old by the time it gets here; the booking may have been cancelled or the seller may have opted out since. Both
        // are read fresh, tenant-pinned, BEFORE any provider call. A booking this run cannot identify mails nothing.
        {
          const svcK = createServiceClient()
          const apptId = typeof ctx.metadata.appointment_id === "string" ? ctx.metadata.appointment_id : null
          const [bk, ct] = await Promise.all([
            apptId
              ? svcK.from("calendar_events").select("id, status, metadata").eq("id", apptId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
              : Promise.resolve({ data: null, error: null }),
            svcK.from("contacts").select("direct_mail_opt_out, opted_out_at").eq("id", ctx.contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle(),
          ])
          if (bk.error || ct.error) {
            return { success: true, output: { skipped: true, reason: "kit_preconditions_unreadable", detail: (bk.error ?? ct.error)?.message ?? null } }
          }
          const b = bk.data as { status?: string | null; metadata?: Record<string, unknown> | null } | null
          const c0 = ct.data as { direct_mail_opt_out?: boolean | null; opted_out_at?: string | null } | null
          const wanted = preListingKitStillWanted({
            bookingFound: !!b,
            bookingStatus: b?.status ?? null,
            bookingCancelledFlag: (b?.metadata ?? {}).cancelled === true,
            contactDirectMailOptOut: c0?.direct_mail_opt_out === true,
            contactOptedOutAt: c0?.opted_out_at ?? null,
          })
          if (!wanted.ok) return { success: true, output: { skipped: true, reason: wanted.reason } }
        }

        const { resolveMailingAddressForContact } = await import("@/lib/contacts/resolve-mailing-address")
        const address = await resolveMailingAddressForContact({
          contactId:   ctx.contactId,
          brokerageId: ctx.brokerageId,
        })
        // WAVE 158 (158H, T23) — THE OPTIONAL BOX KIT is decided here, once the address question is answered: it ships only with a
        // verified address, the tenant's approved per-kit budget, a contracted provider and (before anyone says "shipped") a
        // carrier receipt. Otherwise the seller gets the digital kit and the agent — only when the tenant asked for boxes — is told.
        const svc = createServiceClient()
        // WAVE 159 (159D, acceptance 42): the box's printed QR resolves to the SAME seller packet the chapter emails open — the
        // presentation this run dripped (enroll_drip ran first). No presentation → no packet → no box (the digital drip still runs).
        const packetPresentationId = (ctx.previousStepOutputs.enroll_drip?.presentationId ?? ctx.previousStepOutputs.generate_presentation?.presentationId ?? null) as string | null
        const boxPlan = await planBoxKitForChain(svc, ctx, presellPolicy, !!address, new Date(apptTime).toISOString(), { packet: { presentationId: packetPresentationId } })
        if (!address) {
          return {
            success: true,
            output:  { skipped: true, reason: "no_verified_mailing_address", box_kit: boxPlan },
          }
        }

        // Pull contact name (the resolver returned only the address).
        const { data: c } = await svc
          .from("contacts")
          .select("first_name, last_name")
          .eq("id", ctx.contactId)
          .maybeSingle()
        const recipientName = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || "Future Seller"

        // Optional Lob templates the broker uploads ahead of time. If
        // neither is configured this step is a documented no-op rather
        // than a hard failure (the chain still ships the digital drip).
        // ONE FORMAT ROUTER (wave 150, lane 150Z — lane 150R Outside-lane 6, owner ruling R5): the letter and the postcard
        // come from the GLOBAL format templates (distinct ids, aliasing refused) through routeMailFormat — never a
        // chain-private env name. TOMBSTONE: LOB_PRELISTING_LETTER_TEMPLATE_ID / LOB_PRELISTING_POSTCARD_TEMPLATE_ID
        // retired onto LOB_LETTER_TEMPLATE_ID / LOB_POSTCARD_FRONT_TEMPLATE_ID (lib/direct-mail/piece-type.ts LOB_TEMPLATE_ENV).
        const { routeMailFormat } = await import("@/lib/direct-mail/piece-type")
        const letterRoute = routeMailFormat("letter")
        const postcardRoute = routeMailFormat("postcard")
        const letterTpl   = letterRoute.ok ? letterRoute.templates.templateId : ""
        const postcardTpl = postcardRoute.ok ? postcardRoute.templates.templateId : ""
        if (!letterTpl && !postcardTpl) {
          return {
            success: true,
            output:  { skipped: true, reason: "no_lob_template_configured", box_kit: boxPlan },
          }
        }

        const property = ctx.metadata.property_data ?? {}
        const apptDateIso = new Date(apptTime).toISOString().slice(0, 10)

        // Wave 36 — pre-listing kit copy is HIGH-CONTEXT: we know the
        // property address, the appointment date, and the seller's
        // first name. That's exactly the signal the AI copy generator
        // shines on, so we route the pieces through orchestrateRender
        // AndSend instead of merging vars into a static Lob template.
        // Fall-through guarantees the kit still ships (via the static
        // template) if the copy gate fails for any reason.
        // Wave 36 tier cascade: resolve the agent's team_id so the
        // brand resolver picks team logo/colors when the listing
        // agent is on a team. agentUserId is already in ctx.
        let agentTeamId: string | null = null
        if (ctx.agentUserId) {
          const { data: agentRow } = await svc
            .from("agents")
            .select("team_id")
            .eq("user_id", ctx.agentUserId)
            .maybeSingle()
          agentTeamId = (agentRow?.team_id as string | undefined) ?? null
        }

        const copyCtxBase: Omit<DirectMailCopyContext, "qrDestinationType"> = {
          brokerageId: ctx.brokerageId,
          teamId:      agentTeamId,
          agentUserId: ctx.agentUserId ?? null,
          contactId:   ctx.contactId,
          persona:     "upsize",  // listing-appointment contacts are sellers; "upsize" is the closest canonical persona for "selling current home to upgrade/downsize"
          hookFacts: {
            listingAddress: [property.address, property.city].filter(Boolean).join(", ") || undefined,
          },
        }

        const sent: Array<{
          piece: string; success: boolean; messageId?: string; error?: string
          rendered?: boolean; fellBackReason?: string | null
          artifact?: { sha256: string | null; stored: boolean }
        }> = []

        // WAVE 83C — THE PRE-LISTING POSTCARD CARRIES A TRACKED QR (82D open
        // item: this chain passed no qrScanUrl). ONE registered code per
        // seller contact's kit, minted/reused through THE ONE minter, pointing
        // at the booking CTA the postcard copy already uses. Letters carry no
        // QR (orchestrate-send renders it on the postcard front only). A
        // refused mint mails without one (the CTA still prints) and says so.
        let kitQr: { scanUrl: string } | null = null
        if (postcardTpl) {
          try {
            const { mintTrackedQr } = await import("@/lib/marketing/tracked-qr")
            const minted = await mintTrackedQr({ brokerageId: ctx.brokerageId, label: `pre_listing_kit:${ctx.contactId}`, purpose: "campaign", destinationType: "book_meeting" }, svc as any)
            if (minted) kitQr = { scanUrl: minted.scanUrl }
            else console.error(`[listing-appt-prep] no tracked QR for contact ${ctx.contactId} — the postcard mails without one`)
          } catch (err) {
            console.error(`[listing-appt-prep] tracked QR unavailable for contact ${ctx.contactId}:`, (err as Error)?.message)
          }
        }

        const { orchestrateRenderAndSend } = await import("@/lib/direct-mail/orchestrate-send")
        for (const [piece, tpl] of [["letter", letterTpl], ["postcard", postcardTpl]] as const) {
          if (!tpl) continue
          const result = await orchestrateRenderAndSend({
            brokerageId:    ctx.brokerageId,
            contactId:      ctx.contactId,
            userId:         ctx.agentUserId ?? ctx.brokerageId,
            recipientName,
            mailingAddress: address.street,
            city:           address.city,
            state:          address.state,
            zip:            address.zip,
            pieceType:      piece,
            copyCtx: {
              ...copyCtxBase,
              // Postcards land best with a fast "book_meeting" CTA —
              // the appointment is the contact's actual next step.
              // Letters carry the longer narrative and don't need a
              // CTA enum.
              qrDestinationType: piece === "postcard" ? "book_meeting" : "landing_page",
            },
            fallbackTemplateId: tpl,
            agentName:          null,
            agentTitle:         "REALTOR®",
            // The kit's REGISTERED code (minted above) — postcard front only.
            qrScanUrl:          piece === "postcard" ? kitQr?.scanUrl ?? null : null,
            systemSource:       "pre_listing_kit",
            retryPrecondition:  { kind: "pre_listing_kit", bookingId: typeof ctx.metadata.appointment_id === "string" ? ctx.metadata.appointment_id : null, contactId: ctx.contactId! },
          })

          sent.push({
            piece,
            success:        result.success,
            messageId:      result.messageId,
            error:          result.error,
            rendered:       result.rendered,
            fellBackReason: result.fellBackReason,
          })

          // Record a direct_mail_campaigns row tagged for the
          // pre-listing analytics cohort so the admin can see
          // pre-listing kit ROI separately from welcome kits.
          // approval_status reflects the render path: 'auto_approved'
          // when AI-drafted copy passed the gate, 'fell_back' when we
          // dropped to the static template (admin can audit drift).
          // direct_mail_campaigns.agent_id is agents-class — the USERS id was
          // FK-rejected, so the pre-listing-kit cohort this row exists to feed
          // was permanently empty and the ROI split could never be computed.
          let kitAgentId: string | null = null
          if (ctx.agentUserId) {
            const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
            kitAgentId = await resolveUserIdToAgentRecord(ctx.agentUserId, ctx.brokerageId)
          }

          // WAVE 158 (158H — W157 §9 #5 / appendix F C21): THE MAILED PIECE IS A STORED ARTIFACT. The exact HTML a rendered letter
          // handed the provider is kept in copy_text; its sha256 / size / version / who released it / the provider's delivery
          // record ride template_provenance.mailed_artifact. Before this, the pre-listing letter left only a Lob order id.
          const mailedRecord = await mailedArtifactRecord(piece, result, {
            releasedBy: "tenant_policy:prelisting_presell.postal_kit",
            releaseBasis: `policy ${policySource}; per-kit ceiling ${presellPolicy.postalKit.maxUsdPerKit ?? "none"} USD ≥ cost ${kitCost} USD`,
            estimatedArrival: result.success ? { earliest: arrival.earliest, latest: arrival.latest } : null,
          })
          const { error: kitMailErr } = await svc.from("direct_mail_campaigns").insert({
            copy_text:           result.mailed?.kind === "rendered_html" ? result.mailed.content : null,
            template_provenance: mailedRecord,
            brokerage_id:    ctx.brokerageId,
            agent_id:        kitAgentId,
            contact_id:      ctx.contactId,
            campaign_name:   `Pre-Listing Kit (${piece}) - ${recipientName}`,
            target_audience: "pre_listing_kit",
            quantity:        1,
            // ONE vocabulary (wave 152, 152K — row 45 census): "mailed" is the CHECK's word; "sent" refused the whole insert.
            status:          result.success ? "mailed" : "failed",
            piece_type:      piece,
            lob_order_id:    result.messageId ?? null,
            mailing_date:    result.success ? new Date().toISOString().slice(0, 10) : null,
            pieces_mailed:   result.success ? 1 : 0,
            is_ai_generated: true,
            approval_status: result.rendered ? "auto_approved" : "fell_back",
            variant_id:          result.variantPick?.variantId ?? null,
            compliance_event_id: result.complianceEventId ?? null,
            created_at:          new Date().toISOString(),
          })
          if (kitMailErr) console.error(`[listing-appt-prep] pre-listing kit mailing NOT queued: ${kitMailErr.message}`)
          sent[sent.length - 1].artifact = { sha256: (mailedRecord.mailed_artifact as { sha256?: string } | null)?.sha256 ?? null, stored: !kitMailErr }
        }

        const anyOk = sent.some((s) => s.success)
        return {
          success: true, // never block — digital drip is enough
          output:  {
            skipped:        false,
            address_source: address.source,
            pieces:         sent,
            kit_dispatched: anyOk,
            // What the provider ACCEPTED is an order, not a delivery: the arrival is an ESTIMATE (first-class transit band).
            estimated_arrival: anyOk ? { earliest: arrival.earliest, latest: arrival.latest, basis: "first-class transit band, not a delivery confirmation" } : null,
            box_kit: boxPlan,
          },
        }
      },
    },
  ],
}

/**
 * WAVE 158 (158H, T23): decide the optional box kit for this booking and, when the tenant ASKED for boxes but one cannot go, tell
 * the agent once (type `prelisting_box_kit_digital`). With no contracted provider (this wave) the provider leg is the dormant
 * contract — zero calls. Never claims a box arrived.
 * FOLLOW-UP (158H, T23 end to end): the order goes through the RECORDED door (lib/listing-presentation/box-kit-order.ts
 * shipPrelistingBoxKit — once per tenant + appointment, the provider's carrier receipt stored on the ledger row, the claim read
 * back from that row, one expense line). On a FRESH order the agent is told the claim once (type `prelisting_box_kit_ordered`).
 * `provider` is the seam: the chain passes none (dormant, zero calls); the T23 proof hands in a counted fixture.
 * @proofSeam scripts/wave158-h-guard.ts §T23 drives this chain door end to end (order, stored receipt, claim, one expense line)
 */
export async function planBoxKitForChain(svc: Svc, ctx: { brokerageId: string; contactId?: string | null; agentUserId?: string | null; metadata: Record<string, any> }, policy: import("@/lib/listing-presentation/presell-policy").PresellPolicy, verifiedAddress: boolean, appointmentAt: string, opts?: { provider?: import("@/lib/listing-presentation/presell-policy").BoxKitProvider; now?: Date; /** WAVE 159 (159D): the presentation whose seller packet the box's QR opens; the chain's kit step always names it. */ packet?: { presentationId: string | null; origin?: string | null }; /** The box-kit assembler's seams (font, host, QR minter) — the proof hands in fixtures; the chain passes none. */ boxKitDeps?: import("@/lib/listing-presentation/box-kit-pieces").BoxKitDeps;
  /** WAVE 159 (159K3): the APPROVED kit, read back by reenterBoxKitAfterApproval — the seven pieces a person approved are shipped
   *  as they are; nothing is re-rendered (a re-render on a later clock would be new bytes, a new version, and void the approvals). */
  approvedKit?: { kitVersion: string; packetUrl: string | null; grant: { approved: boolean; pending: string[] }; documents: Array<{ piece: string; documentId: string }> } }) {
  const { shipPrelistingBoxKit } = await import("@/lib/listing-presentation/box-kit-order")
  const apptId = typeof ctx.metadata.appointment_id === "string" ? ctx.metadata.appointment_id : null
  let packet: { qrDestination?: string | null; printGrant?: { approved: boolean; pending: string[] } | null; documents?: Array<{ piece: string; documentId: string }> | null } = {}
  let kit: { ok: boolean; kit_version: string | null; pieces: Array<{ piece: string; state: string; document_id: string | null; reason: string | null }>; blanks: string[]; error: string | null } | null = null
  if (opts?.approvedKit) {
    const a = opts.approvedKit
    packet = { qrDestination: a.packetUrl, printGrant: a.grant, documents: a.documents }
    kit = { ok: true, kit_version: a.kitVersion, pieces: a.documents.map((d) => ({ piece: d.piece, state: "approved", document_id: d.documentId, reason: null })), blanks: [], error: null }
  } else if (opts?.packet) {
    // WAVE 159 (159D, OC-30 / G159-10): when the tenant asked for boxes, the seven printed pieces are rendered from THIS seller's
    // facts in the tenant's brand, each with a QR from the ONE minter to the SAME versioned packet address (the digital kit's), and
    // the box ships only once a person approved all seven (the print grant). Otherwise the box's QR opens the packet page as before.
    const { sellerDigitalPacketUrl } = await import("@/lib/listing-presentation/presell-policy")
    const origin = opts.packet.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? null
    if (policy.boxKit?.enabled === true && opts.packet.presentationId) {
      const { assembleSellerBoxKit, sellerBoxKitPrintGrant } = await import("@/lib/listing-presentation/box-kit-pieces")
      const k = await assembleSellerBoxKit({ brokerageId: ctx.brokerageId, presentationId: opts.packet.presentationId, actorUserId: ctx.agentUserId ?? "", actorUserType: null, asManager: "listing_concierge", origin }, { client: svc as never, now: opts.now, ...(opts.boxKitDeps ?? {}) })
      if (k.ok) {
        const grant = await sellerBoxKitPrintGrant(svc as never, { brokerageId: ctx.brokerageId, presentationId: k.presentationId, kitVersion: k.kitVersion })
        const documents = k.pieces.filter((p) => p.ok && p.documentId).map((p) => ({ piece: p.piece, documentId: p.documentId! }))
        packet = { qrDestination: k.packetUrl, printGrant: grant, documents }
        kit = { ok: true, kit_version: k.kitVersion, pieces: k.pieces.map((p) => ({ piece: p.piece, state: p.state, document_id: p.documentId, reason: p.reason })), blanks: k.blanks, error: null }
      } else {
        packet = { qrDestination: null, printGrant: { approved: false, pending: [k.error] } }
        kit = { ok: false, kit_version: null, pieces: [], blanks: [], error: k.error }
      }
    } else {
      packet = { qrDestination: sellerDigitalPacketUrl(origin, opts.packet.presentationId) }
    }
  }
  // G159-N01 (wave 159, round Y — lane Y1A's change, folded in by Y1B): THE APPOINTMENT'S TYPE rides into the box decision, so a
  // buyer consultation is refused a seller's box at planPrelistingBoxKit whatever door reached it. Read tenant-pinned from the
  // booking (event_type) and the presentation (presentation_type — the ONE buyer test, isBuyerConsultationType). A read that is
  // refused orders no box (the print grant is named and not approved, with the reason) — fail closed.
  let appointmentType: string | null = null
  {
    const { isBuyerConsultationType } = await import("@/lib/listing-presentation/presell-policy")
    const presId = opts?.packet?.presentationId ?? null
    const [bk, pr] = await Promise.all([
      apptId ? svc.from("calendar_events").select("id, event_type").eq("id", apptId).eq("brokerage_id", ctx.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      presId ? svc.from("listing_presentations").select("id, presentation_type").eq("id", presId).eq("brokerage_id", ctx.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ])
    const readErr = (bk as { error?: { message: string } | null }).error ?? (pr as { error?: { message: string } | null }).error ?? null
    if (readErr) packet = { ...packet, printGrant: { approved: false, pending: [`the appointment's type could not be read (${readErr.message}), so no box is ordered`] } }
    const presentationType = ((pr as { data?: { presentation_type?: string | null } | null }).data ?? null)?.presentation_type ?? null
    appointmentType = isBuyerConsultationType(presentationType) ? presentationType : (((bk as { data?: { event_type?: string | null } | null }).data ?? null)?.event_type ?? null)
  }
  const shipArgs = { brokerageId: ctx.brokerageId, contactId: ctx.contactId!, appointmentId: apptId, policy, verifiedAddress, appointmentAt, now: opts?.now ?? new Date(), provider: opts?.provider, ...packet, appointmentType }
  const plan = await shipPrelistingBoxKit(svc, shipArgs)
  let noticeWritten = false
  if (plan.record && !plan.record.replayed && ctx.agentUserId) {
    const { error } = await svc.from("notifications").insert({
      user_id: ctx.agentUserId, brokerage_id: ctx.brokerageId, type: "prelisting_box_kit_ordered",
      title: plan.claim.state === "shipped" ? "Box kit shipped — delivery not confirmed yet" : "Box kit ordered — not shipped yet",
      body: plan.claim.text, priority: "low", entity_type: "contact", entity_id: ctx.contactId, is_read: false, channel: "in_app",
    })
    if (error) console.error(`[listing-appt-prep] box-kit order notice NOT written for contact ${ctx.contactId}: ${error.message}`)
    else noticeWritten = true
  }
  if (plan.agentNotice && ctx.agentUserId) {
    const { error } = await svc.from("notifications").insert({
      user_id: ctx.agentUserId, brokerage_id: ctx.brokerageId, type: "prelisting_box_kit_digital",
      title: "No box kit for this appointment — the seller gets the digital kit", body: plan.agentNotice,
      priority: "medium", entity_type: "contact", entity_id: ctx.contactId, is_read: false, channel: "in_app",
    })
    if (error) console.error(`[listing-appt-prep] box-kit notice NOT written for contact ${ctx.contactId}: ${error.message}`)
    else noticeWritten = true
  }
  return { mode: plan.mode, reasons: plan.reasons, claim: plan.claim, seller_claim: plan.sellerClaim, shipment: plan.shipment, record: plan.record, agent_notified: noticeWritten, qr_destination: packet.qrDestination ?? null, box_kit_pieces: kit }
}

/**
 * WAVE 159 (lane 159K3 — the 159D handoff: "nothing re-runs planBoxKitForChain when the agent approves the seventh piece").
 * THE APPROVAL RE-ENTERS THE ORDER STEP. Called by the ONE approval door (lib/documents/artifact-producer.ts approveArtifact) after a
 * `seller_box_kit_piece` is approved. Until all seven pieces of the CURRENT kit version are approved it does nothing (the grant
 * says what is pending). On the seventh it hands the SAME approved files to the chain's own order step (planBoxKitForChain →
 * shipPrelistingBoxKit: one order per tenant + appointment, the ledger row, the agent notice) — no re-render, no second door.
 * Paid print stays held: the chain's provider is the dormant contract (zero calls) until the owner contracts one and sets a per-kit
 * budget; `provider` is the proof's counted SIMULATED seam. Every refused read stops here, said in `reason`.
 */
export async function reenterBoxKitAfterApproval(svc: Svc, a: { brokerageId: string; presentationId: string; kitVersion: string; now?: Date; provider?: import("@/lib/listing-presentation/presell-policy").BoxKitProvider }): Promise<{ reentered: boolean; reason: string; mode: string | null; pending: string[] }> {
  const { sellerBoxKitPrintGrant } = await import("@/lib/listing-presentation/box-kit-pieces")
  const grant = await sellerBoxKitPrintGrant(svc as never, { brokerageId: a.brokerageId, presentationId: a.presentationId, kitVersion: a.kitVersion })
  if (!grant.approved) return { reentered: false, reason: `waiting for approval: ${grant.pending.join(", ")}`, mode: null, pending: grant.pending }
  const { data: pres, error } = await svc.from("listing_presentations").select("id, contact_id, agent_user_id, appointment_id, appointment_at, property_address").eq("id", a.presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error || !pres) return { reentered: false, reason: error ? `the plan could not be read (${error.message})` : "no such plan in this tenant", mode: null, pending: [] }
  const p = pres as { contact_id: string | null; agent_user_id: string | null; appointment_id: string | null; appointment_at: string | null; property_address: string | null }
  if (!p.contact_id || !p.appointment_at) return { reentered: false, reason: "the plan has no seller or no appointment on record", mode: null, pending: [] }
  const { data: docs, error: dErr } = await svc.from("generated_documents").select("id, metadata").eq("brokerage_id", a.brokerageId).eq("document_type", "seller_box_kit_piece").limit(200)
  if (dErr) return { reentered: false, reason: `the approved pieces could not be read (${dErr.message})`, mode: null, pending: [] }
  const { artifactStateOf } = await import("@/lib/documents/artifact-producer")
  const approved = ((docs ?? []) as Array<{ id: string; metadata?: Record<string, any> | null }>).filter((d) => {
    const rec = d.metadata?.artifact
    return rec && rec.detail?.kit_version === a.kitVersion && String(rec.detail?.presentation_id ?? "") === a.presentationId && !rec.superseded_by && ["approved", "delivered"].includes(artifactStateOf(rec).state)
  })
  const documents = approved.map((d) => ({ piece: String(d.metadata!.artifact.detail.piece), documentId: d.id }))
  const packetUrl = (approved.map((d) => d.metadata!.artifact.detail.packet_url).find((u) => typeof u === "string") as string | undefined) ?? null
  const { loadPresellPolicy } = await import("@/lib/listing-presentation/presell-policy")
  const { policy } = await loadPresellPolicy(svc as never, a.brokerageId)
  const r = await planBoxKitForChain(svc, { brokerageId: a.brokerageId, contactId: p.contact_id, agentUserId: p.agent_user_id, metadata: { appointment_id: p.appointment_id } }, policy, !!p.property_address, new Date(p.appointment_at).toISOString(), { provider: a.provider, now: a.now, approvedKit: { kitVersion: a.kitVersion, packetUrl, grant, documents } })
  return { reentered: true, reason: r.mode === "ship" ? "all seven approved — the order step ran" : `all seven approved — the order step ran and held: ${r.reasons.join(", ")}`, mode: r.mode, pending: [] }
}

/** WAVE 158 (158H, #5 / C21): hash the exact bytes the provider was handed and build the stored artifact + delivery record. */
async function mailedArtifactRecord(piece: string, result: { success: boolean; providerKey?: string; messageId?: string; mailed?: { kind: "rendered_html" | "rendered_image_urls" | "provider_template"; content: string; templateSource: string } }, a: { releasedBy: string; releaseBasis: string; estimatedArrival: { earliest: string; latest: string } | null }) {
  const { prelistingMailArtifact } = await import("@/lib/listing-presentation/presell-policy")
  const { createHash } = await import("node:crypto")
  const bytes = result.mailed ? Buffer.from(result.mailed.content, "utf8") : null
  return prelistingMailArtifact({
    piece,
    mailed: result.mailed && bytes ? { kind: result.mailed.kind, content: result.mailed.content, sha256: createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.byteLength } : null,
    version: 1, releasedBy: a.releasedBy, releaseBasis: a.releaseBasis, providerKey: result.providerKey ?? null, orderId: result.messageId ?? null, success: result.success, estimatedArrival: a.estimatedArrival,
  })
}

/**
 * The calendar_events row this prep run is for.
 *
 * Two sources, because the three booking paths do not all carry it the same way:
 *   1. metadata.appointment_id — set by lib/ai-isa/book-seller-appointment.ts.
 *   2. listings.appointment_event_id — written by
 *      lib/application/listing-lifecycle.ts::recordListingAppointmentOnListing (wave 157: called by
 *      app/actions/ai-calendar-management.ts createAppointment) when an agent books a consult on a listing.
 * Returns null when neither yields one; the presentation is still built, it just
 * cannot be keyed to an appointment.
 */
async function resolveAppointmentEventId(
  svc: ReturnType<typeof createServiceClient>,
  args: { metadataAppointmentId?: unknown; listingId: string | null },
): Promise<string | null> {
  const { isValidUUID } = await import("@/lib/validations")
  if (typeof args.metadataAppointmentId === "string" && isValidUUID(args.metadataAppointmentId)) {
    return args.metadataAppointmentId
  }
  if (!args.listingId) return null
  const { data, error } = await svc
    .from("listings")
    .select("appointment_event_id")
    .eq("id", args.listingId)
    .maybeSingle()
  if (error) {
    // Not fatal — a presentation without an appointment_id is still a
    // presentation. But a refused read is never passed off as "no appointment".
    console.error(`[listing-appt-prep] appointment_event_id lookup for listing ${args.listingId} failed: ${error.message}`)
    return null
  }
  const id = (data as { appointment_event_id?: string | null } | null)?.appointment_event_id ?? null
  return id && isValidUUID(id) ? id : null
}

/**
 * Resolve the listing_presentations row the chapter reels drip against, and make
 * sure it carries what the drip needs (contact, appointment time, sending agent).
 *
 * Two sources, in order:
 *   1. the id this run's generate_presentation step returned, and
 *   2. the newest presentation already on file for this seller.
 *
 * WHY (2) STILL EARNS ITS PLACE now that step 2 genuinely persists. It is no
 * longer covering for a step that always returned undefined — step 2 fails the
 * run outright if it cannot save, so a run that REACHES here has a real id. What
 * it still covers is a run started before that fix whose step_outputs already
 * recorded presentationId: undefined, and the ordinary case where the
 * listing-presentation-prep cron got to this appointment first. It is no longer
 * masking a failure, because a failure can no longer arrive here dressed as a
 * success.
 *
 * It prefers the presentation for THIS appointment's date rather than simply the
 * newest for the contact: a seller who has had a previous listing appointment has
 * more than one presentation on file, and attaching this run's reels to the old
 * one would drip them against a timetable that has already run.
 *
 * Both paths are scoped to the run's brokerage. Returns null rather than
 * inventing a row: with no presentation there is no section timetable to attach
 * reels to.
 */
async function resolveDripPresentation(
  svc: ReturnType<typeof createServiceClient>,
  args: {
    candidateId?: unknown
    brokerageId: string
    contactId: string
    agentUserId: string | null
    appointmentAt: string
  },
): Promise<string | null> {
  const { isValidUUID } = await import("@/lib/validations")
  type PresRow = { id: string; contact_id: string | null; appointment_at: string | null; agent_user_id: string | null }
  let row: PresRow | null = null

  if (typeof args.candidateId === "string" && isValidUUID(args.candidateId)) {
    const { data, error } = await svc
      .from("listing_presentations")
      .select("id, contact_id, appointment_at, agent_user_id")
      .eq("id", args.candidateId)
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle()
    if (error) console.error(`[listing-appt-prep] presentation ${args.candidateId} unreadable: ${error.message}`)
    row = (data as PresRow | null) ?? null
  }

  if (!row) {
    const { data, error } = await svc
      .from("listing_presentations")
      .select("id, contact_id, appointment_at, agent_user_id")
      .eq("brokerage_id", args.brokerageId)
      .eq("contact_id", args.contactId)
      .order("created_at", { ascending: false })
      .limit(10)
    if (error) console.error(`[listing-appt-prep] presentation lookup for contact ${args.contactId} failed: ${error.message}`)
    const rows = (data as PresRow[] | null) ?? []
    // This appointment's presentation first (same calendar day), then the newest.
    const wanted = new Date(args.appointmentAt)
    const wantDay = Number.isNaN(wanted.getTime()) ? null : wanted.toISOString().slice(0, 10)
    const sameDay = wantDay
      ? rows.find((r) => {
          if (!r.appointment_at) return false
          const at = new Date(r.appointment_at)
          return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === wantDay
        })
      : undefined
    row = sameDay ?? rows[0] ?? null
  }
  if (!row) return null

  // Fill only what is MISSING. contact_id/appointment_at drive the drip's
  // recipient and its timetable; agent_user_id (users class — the column FKs
  // users.id) is the from-address the section emails send as.
  const patch: Record<string, unknown> = {}
  if (!row.contact_id) patch.contact_id = args.contactId
  // The BOOKING's date is the truth (wave 157, 157M.1): a presentation built on a date the agent has since moved is
  // corrected here, before its sections are planned, so the drip counts down to the meeting that will actually happen.
  if (!row.appointment_at || new Date(row.appointment_at).getTime() !== new Date(args.appointmentAt).getTime()) patch.appointment_at = new Date(args.appointmentAt).toISOString()
  if (!row.agent_user_id && args.agentUserId) patch.agent_user_id = args.agentUserId
  if (Object.keys(patch).length > 0) {
    const { error } = await svc.from("listing_presentations").update(patch).eq("id", row.id)
    if (error) console.error(`[listing-appt-prep] could not complete presentation ${row.id}: ${error.message}`)
  }

  return row.id
}

// WAVE 158 (lane 158E — owner ruling 2026-12-03): "How I'll Price Your Home" (pricing_strategy) is gone from the presell —
// price rationale stays in the agent's meeting materials. Its place is the seller-prep chapter, built on what the seller told
// us at booking (lib/cma/seller-upgrades.ts sellerPrepRecommendations).
const DEFAULT_CHAPTERS = [
  { title: "Why I'm the Right Agent for You", focus: "credibility" },
  { title: "Getting Your Home Ready", focus: "seller_prep" },
  { title: "My Marketing Plan", focus: "marketing" },
  { title: "What to Expect at Our Appointment", focus: "expectations" },
]

// ═════════════════════════════════════════════════════════════════════════════
// THE TRIGGER — `listing.appointment_set`, FIRED FROM THE BOOKING, FOR THE SELLER
//
// Merged here from lib/listing-presentation/booking-prep.ts (lane 87B, retired by
// lane 88D — tombstone at the foot of this file). This chain always declared its
// trigger (triggerEvent above) and the orchestrator always started it from that
// event (lib/orchestrator/internal.ts orchestrateEvent → getChainsByTrigger →
// engine startRun with triggerEventId = the lifecycle_events id). What was missing
// was an EMITTER: nothing recorded the event, so each booking path called the
// engine its own way, and lane 87B then wrote a second starter beside the chain.
//
// WHY THE EVENT, NOT startRun (live read, hrvaqgvukzxfskkcrwbt, 2026-09-28):
// workflow_runs.trigger_event_id is a uuid FK to lifecycle_events(id)
// (workflow_runs_trigger_event_id_fkey). Lane 87B keyed the run on the BOOKING ROW
// id (calendar_events.id), and book-seller-appointment had done the same since it
// was written — every such INSERT is a 23503, so the run was never created, the
// cron safety net saw "no run" and tried again with the same refused key, and no
// seller got a presentation, a section drip or a chapter reel from ANY booking
// path. Keying on the event the chain was built for is both what the FK demands
// and what the original design said.
//
// ONE RUN PER BOOKING: one `listing.appointment_set` event per booking row
// (dedupe_key below, read with no time window; m673's partial unique index makes a
// racing second insert refuse), and the engine reuses the run whose
// trigger_event_id is that event (run-dedupe findReusableRun). The builder is
// one-presentation-per-appointment besides (m667).
// ═════════════════════════════════════════════════════════════════════════════

type Svc = ReturnType<typeof createServiceClient>

/** contact_type values that ARE the seller side (CHECK vocabulary: scripts/check-vocabularies.ts). */
const SELLER_SIDE_CONTACT_TYPES = new Set(["seller", "both"])
/** Statuses a booking can carry that mean "do not prep". */
const CANCELLED_BOOKING_STATUSES = new Set(["cancelled", "canceled", "no_show"])
/** lib/ai-isa/listing-appointment.ts LISTING_APPOINTMENT_STATUS.PENDING_AGENT_CONFIRMATION — a tentative hold. */
const PENDING_CONFIRMATION_STATUS = "pending_agent_confirmation"

/** ONE event per booking row — the key the dedupe read and m673's index both use. */
function listingAppointmentSetDedupeKey(calendarEventId: string): string {
  return `${listingApptPrepChain.triggerEvent}:${calendarEventId}`
}

type SellerPrepVerdict =
  | { seller: true; basis: "contact_type" | "listing_seller" | "valuation_request" }
  | { seller: false; reason: string }

/**
 * Is this booking FOR A SELLER? Owner: the prep "needs to be for a seller". PURE.
 *   · contact_type seller/both → yes;
 *   · otherwise EVIDENCE of a home to sell in the same tenant — the contact is the
 *     seller on a listing, or asked for a valuation of their home → yes;
 *   · anything else (a buyer, a vendor, an untyped contact with no home on file,
 *     or no contact at all) → no, with the reason named.
 */
export function classifySellerPrepContext(input: {
  contactId: string | null
  contactType: string | null
  isListingSeller: boolean
  hasValuationRequest: boolean
}): SellerPrepVerdict {
  if (!input.contactId) return { seller: false, reason: "no_seller_contact" }
  const t = (input.contactType ?? "").trim().toLowerCase()
  if (SELLER_SIDE_CONTACT_TYPES.has(t)) return { seller: true, basis: "contact_type" }
  if (input.isListingSeller) return { seller: true, basis: "listing_seller" }
  if (input.hasValuationRequest) return { seller: true, basis: "valuation_request" }
  return { seller: false, reason: `not_a_seller:${t || "untyped"}` }
}

/**
 * Which booking rows fire the event, which wait, which never do. PURE. The ONE
 * listing-appointment spelling is CalendarEventType.LISTING_APPOINTMENT (lane 87B2
 * merged 'listing_consultation' and the ISA milestone's 'isa_appointment' onto it
 * at their writers).
 */
export function bookingPrepGate(input: {
  eventType: string | null
  status: string | null
  /** calendar_events.metadata.cancelled — the agent calendar's cancel door stamped ONLY this until wave 157 (157M.1). */
  metadataCancelled?: boolean
}): { go: true } | { go: false; outcome: "refused" | "deferred" | "skipped"; reason: string } {
  const et = (input.eventType ?? "").trim()
  if (et !== CalendarEventType.LISTING_APPOINTMENT) return { go: false, outcome: "refused", reason: `not_a_listing_appointment:${et || "none"}` }
  const st = (input.status ?? "").trim().toLowerCase()
  if (CANCELLED_BOOKING_STATUSES.has(st)) return { go: false, outcome: "skipped", reason: `booking_${st}` }
  if (input.metadataCancelled === true) return { go: false, outcome: "skipped", reason: "booking_cancelled" }
  if (st === PENDING_CONFIRMATION_STATUS) return { go: false, outcome: "deferred", reason: "awaiting_agent_confirmation" }
  return { go: true }
}

/**
 * The listing-presentation-prep cron's decision for ONE booking. PURE.
 *   · a presentation exists            → done (idempotent);
 *   · a live prep run exists           → in_progress (this chain will build it);
 *   · no run at all                    → start_prep (the booking missed its event);
 *   · runs exist, all ended, no deck   → build_presentation (the cron's original
 *                                        direct build is the net's net).
 */
export function decideSafetyNetAction(input: {
  presentationExists: boolean
  runStatuses: string[]
}): "done" | "in_progress" | "start_prep" | "build_presentation" {
  if (input.presentationExists) return "done"
  const live = new Set(["running", "paused"])
  if (input.runStatuses.some((s) => live.has(s))) return "in_progress"
  if (input.runStatuses.length === 0) return "start_prep"
  return "build_presentation"
}

/**
 * THE SAFETY NET'S BUILD BUDGET (wave 157, lane 157M.1 — owner ruling 2: "MAX_BUILDS_PER_TICK is not a license to defer
 * until a day before appointment"). PURE. The cron walks bookings soonest-first (appointment proximity). Over the per-tick
 * ceiling a booking may be DEFERRED to tomorrow only when, at tomorrow's tick, it would still have the FULL seven-day
 * runway (lib/home-value/listing-appointment.ts — the same policy the booking doors use). Any booking that would lose a
 * day of the seller's programme by waiting is built NOW, over the ceiling, and counted as such so a ceiling that is too
 * low is visible instead of silently eating the runway. Measured at base 968ce599: the ceiling deferred whatever came
 * after the first 25 builds, however close — a backlog could push a booking to the day before its meeting.
 */
export function decideSafetyNetBudget(input: {
  startAt: string
  now: Date
  timeZone?: string | null
  usedThisTick: number
  ceiling: number
  tickIntervalHours?: number
}): "build" | "build_over_ceiling" | "defer" {
  if (input.usedThisTick < input.ceiling) return "build"
  const nextTick = new Date(input.now.getTime() + (input.tickIntervalHours ?? 24) * 3_600_000)
  const stillFull = decideListingAppointmentBooking({ startAt: input.startAt, now: nextTick, timeZone: input.timeZone }).ok
  return stillFull ? "defer" : "build_over_ceiling"
}

/**
 * PURE — the builder's narrow CMA shape from a generate_cma step output (bought or adopted). UNITS: confidenceScore is the
 * engine's native 0..1 (valuation.confidenceLevel is 0..100 for display — passing that would render 8500%). Undefined when
 * the output carries no complete valuation: the builder then values the property itself; reuse is never a precondition.
 */
export function cmaForBuilder(output: unknown): { estimatedValueLow: number; estimatedValueMid: number; estimatedValueHigh: number; confidenceScore: number; aiNarrative: string } | undefined {
  const v = (output && typeof output === "object" ? (output as Record<string, unknown>).valuation : null) as
    | { estimatedValueLow?: number; estimatedValue?: number; estimatedValueHigh?: number; confidenceScore?: number; narrative?: string }
    | null | undefined
  if (
    typeof v?.estimatedValueLow !== "number" ||
    typeof v?.estimatedValue !== "number" ||
    typeof v?.estimatedValueHigh !== "number" ||
    typeof v?.confidenceScore !== "number"
  ) return undefined
  return { estimatedValueLow: v.estimatedValueLow, estimatedValueMid: v.estimatedValue, estimatedValueHigh: v.estimatedValueHigh, confidenceScore: v.confidenceScore, aiNarrative: v.narrative ?? "" }
}

/**
 * HOW LONG A PURCHASED CMA STAYS CURRENT for reuse: the platform's ONE freshness table's market-fact window
 * (lib/lead-pipeline/freshness.ts FRESHNESS_POLICIES.market_article.freshDays — "a market fact answers for a month",
 * RAWDATA_TTL_DAYS market = 30). Not a second number: read from that table at call time.
 */
async function cmaCurrentDays(): Promise<number> {
  const { FRESHNESS_POLICIES } = await import("@/lib/lead-pipeline/freshness")
  return FRESHNESS_POLICIES.market_article.freshDays
}

export type AdoptableCma =
  | { kind: "adopt"; output: Record<string, unknown>; provenance: { from_run_id: string; cma_report_id: string; bought_at: string; age_days: number; current_days: number } }
  | { kind: "stale"; reason: string }
  | { kind: "none"; reason: string }

/**
 * THE PRIOR PURCHASED CMA FOR THIS SELLER AND PROPERTY, IF ONE IS STILL CURRENT (wave 157 round 3). Read ONLY inside the
 * tenant: prior runs of this chain in `brokerageId` for this contact whose generate_cma output carries a complete valuation
 * and whose property address matches, newest first; the CMA's cma_reports row is then re-read PINNED to the same
 * brokerage — a run that names a report in another tenant (or a report that no longer exists) is never adopted. Age is
 * measured from the report's created_at against cmaCurrentDays(). A refused read is "none" (buy honestly) and is said.
 */
export async function findAdoptableCma(
  svc: Svc,
  args: { brokerageId: string; contactId: string; propertyAddress: string; excludeRunId?: string | null; now?: Date },
): Promise<AdoptableCma> {
  const now = args.now ?? new Date()
  const { data: runs, error } = await svc
    .from("workflow_runs")
    .select("id, status, step_outputs, metadata, started_at")
    .eq("chain_key", listingApptPrepChain.key)
    .eq("brokerage_id", args.brokerageId)
    .eq("contact_id", args.contactId)
    .order("started_at", { ascending: false })
    .limit(20)
  if (error) { console.error(`[listing-appt-prep] prior CMA read refused (buying fresh): ${error.message}`); return { kind: "none", reason: `prior run read refused: ${error.message}` } }
  const want = addressKey(args.propertyAddress)
  type R = { id: string; status: string; step_outputs: Record<string, any> | null; metadata: Record<string, any> | null }
  const candidates = ((runs as R[] | null) ?? []).filter((r) =>
    r.id !== args.excludeRunId &&
    typeof r.step_outputs?.generate_cma?.cmaId === "string" &&
    !!cmaForBuilder(r.step_outputs?.generate_cma) &&
    typeof r.metadata?.property_data?.address === "string" && addressKey(r.metadata.property_data.address) === want)
  const currentDays = await cmaCurrentDays()
  let staleReason: string | null = null
  for (const r of candidates) {
    const cmaId = r.step_outputs!.generate_cma.cmaId as string
    const { data: rep, error: repErr } = await svc
      .from("cma_reports").select("id, brokerage_id, created_at").eq("id", cmaId).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (repErr) { console.error(`[listing-appt-prep] cma_reports ${cmaId} unreadable: ${repErr.message}`); continue }
    const report = rep as { id: string; created_at: string | null } | null
    if (!report?.created_at) continue
    const ageDays = Math.floor((now.getTime() - Date.parse(report.created_at)) / 86_400_000)
    if (ageDays > currentDays) { staleReason ??= `prior CMA ${cmaId} from run ${r.id} is ${ageDays} days old (current for ${currentDays})`; continue }
    return { kind: "adopt", output: { ...r.step_outputs!.generate_cma }, provenance: { from_run_id: r.id, cma_report_id: report.id, bought_at: report.created_at, age_days: ageDays, current_days: currentDays } }
  }
  return staleReason ? { kind: "stale", reason: staleReason } : { kind: "none", reason: candidates.length ? "no prior CMA report in this tenant" : "no prior CMA for this seller and property" }
}

/** Loose address comparison for picking WHICH valuation_request. */
function addressKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

interface SellerProperty {
  propertyAddress: string | null
  state: string | null
  city: string | null
  zip: string | null
  /** Only ever a real listings.id in this tenant. */
  listingId: string | null
  bedrooms: number | null
  bathrooms: number | null
  sqft: number | null
  yearBuilt: number | null
  lotSize: number | null
  propertyType: string | null
  source: "listing" | "caller_hint" | "valuation_request" | "booking_address" | "seller_home_address" | "none"
}

const NO_PROPERTY: SellerProperty = {
  propertyAddress: null, state: null, city: null, zip: null, listingId: null,
  bedrooms: null, bathrooms: null, sqft: null, yearBuilt: null, lotSize: null, propertyType: null,
  source: "none",
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

interface BookingPrepContext {
  calendarEventId: string
  brokerageId: string
  startAt: string | null
  contactId: string
  agentUserId: string | null
  property: SellerProperty
  sellerBasis: "contact_type" | "listing_seller" | "valuation_request"
  /** The booking door's lead-time decision (calendar_events.metadata.lead_time_policy) — wave 157, lane 157M.1. */
  leadTimePolicy: Record<string, unknown> | null
  /** The booking this one replaced (a reschedule written as supersede-and-rebook), when the row says so. */
  rescheduledFrom: string | null
  /** The appointment's real zone (lib/home-value/listing-appointment.ts resolveListingAppointmentTimeZone). */
  zone: string
}

type ResolveBookingPrepResult =
  | { ok: true; context: BookingPrepContext }
  | { ok: false; outcome: "refused" | "deferred" | "skipped" | "error"; reason: string }

interface ResolveBookingPrepParams {
  calendarEventId: string
  /** The tenant a SESSION caller holds. The booking row must be in it. */
  expectedBrokerageId?: string | null
  /** A listing the caller KNOWS this booking is for (tenant-verified here). */
  listingId?: string | null
  /** Property facts the caller captured at booking (address/city/state/zip…). */
  propertyHint?: Record<string, unknown> | null
}

/**
 * Read the booking row and resolve everything this chain needs — or say exactly
 * why this booking does not get it. Every read is on the service client and
 * pinned to the booking row's brokerage (the TENANT is the row's, never a body's;
 * a session caller's tenant must match). The seller property order is the cron's
 * original (listing → valuation request matched to the booked address) with the
 * caller's captured property, the booking's own address and the seller's home
 * address added behind it; a state is never invented.
 */
export async function resolveBookingPrepContext(svc: Svc, params: ResolveBookingPrepParams): Promise<ResolveBookingPrepResult> {
  const { data: row, error: rowErr } = await svc
    .from("calendar_events")
    .select("id, brokerage_id, entity_type, entity_id, event_type, status, start_at, location, metadata, agent_user_id, timezone_name")
    .eq("id", params.calendarEventId)
    .maybeSingle()
  if (rowErr) return { ok: false, outcome: "error", reason: `booking read refused: ${rowErr.message}` }
  if (!row) return { ok: false, outcome: "refused", reason: "booking_not_found" }
  const r = row as {
    id: string; brokerage_id: string | null; entity_type: string | null; entity_id: string | null
    event_type: string | null; status: string | null; start_at: string | null; location: string | null
    metadata: Record<string, unknown> | null; agent_user_id: string | null; timezone_name?: string | null
  }

  const brokerageId = r.brokerage_id
  if (!brokerageId) return { ok: false, outcome: "refused", reason: "booking_has_no_tenant" }
  if (params.expectedBrokerageId && params.expectedBrokerageId !== brokerageId) {
    return { ok: false, outcome: "refused", reason: "booking_not_in_caller_tenant" }
  }

  const gate = bookingPrepGate({ eventType: r.event_type, status: r.status, metadataCancelled: (r.metadata ?? {}).cancelled === true })
  if (!gate.go) return { ok: false, outcome: gate.outcome, reason: gate.reason }

  const meta = r.metadata ?? {}

  const listingCandidate =
    params.listingId ?? (r.entity_type === "listing" ? r.entity_id : null) ?? str(meta.listing_id)
  let listing: Record<string, unknown> | null = null
  if (listingCandidate) {
    const { data, error } = await svc
      .from("listings")
      .select("id, contact_id, seller_contact_id, address, city, state, zip, bedrooms, bathrooms, sqft, year_built, lot_size, property_type")
      .eq("id", listingCandidate)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (error) return { ok: false, outcome: "error", reason: `listing read refused: ${error.message}` }
    listing = (data as Record<string, unknown> | null) ?? null
  }

  const contactCandidate =
    (r.entity_type === "contact" ? r.entity_id : null) ??
    str(meta.contact_id) ??
    (listing ? str(listing.seller_contact_id) ?? str(listing.contact_id) : null)
  type ContactRow = { id: string; contact_type: string | null; address: string | null; city: string | null; state: string | null; zip_code: string | null; time_zone?: string | null }
  let contact: ContactRow | null = null
  if (contactCandidate) {
    const { data, error } = await svc
      .from("contacts")
      .select("id, contact_type, address, city, state, zip_code, time_zone")
      .eq("id", contactCandidate)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (error) return { ok: false, outcome: "error", reason: `contact read refused: ${error.message}` }
    contact = (data as ContactRow | null) ?? null
  }

  const isListingSeller = !!(contact && listing &&
    (listing.seller_contact_id === contact.id || listing.contact_id === contact.id))

  let valuations: Array<Record<string, unknown>> = []
  if (contact) {
    const { data, error } = await svc
      .from("valuation_requests")
      .select("property_address, city, state, zip_code, bedrooms, bathrooms, square_feet, year_built, submitted_at")
      .eq("contact_id", contact.id)
      .eq("brokerage_id", brokerageId)
      .order("submitted_at", { ascending: false })
      .limit(10)
    if (error) return { ok: false, outcome: "error", reason: `valuation_requests read refused: ${error.message}` }
    valuations = (data as Array<Record<string, unknown>> | null) ?? []
  }

  const verdict = classifySellerPrepContext({
    contactId: contact?.id ?? null,
    contactType: contact?.contact_type ?? null,
    isListingSeller,
    hasValuationRequest: valuations.length > 0,
  })
  if (!verdict.seller || !contact) return { ok: false, outcome: "refused", reason: verdict.seller ? "no_seller_contact" : verdict.reason }

  // THE ONE one-line address splitter (§6) — loaded here so the chain module's
  // static graph (the engine loads it) does not carry the property rail.
  const { splitOneLineAddress } = await import("@/lib/ai-isa/property-lookup-rail")
  const property = pickSellerProperty({
    listing, hint: params.propertyHint ?? null, valuations,
    bookedAddress: str(meta.property_address) ?? str(meta.location) ?? str(r.location),
    contact, split: splitOneLineAddress,
  })

  const agentUserId = await resolveBookingAgentUserId(svc, {
    brokerageId,
    agentUserIdColumn: r.agent_user_id,
    metadataAgentId: str(meta.agent_id) ?? str(meta.agentId),
  })

  // THE APPOINTMENT'S REAL ZONE and the door's recorded lead-time decision (wave 157, lane 157M.1) — read here once so the
  // event payload carries them and the presell programme is measured on the same clock the booking door used.
  const { resolveListingAppointmentTimeZone } = await import("@/lib/home-value/listing-appointment")
  const zone = resolveListingAppointmentTimeZone({ appointmentZone: r.timezone_name ?? null, propertyState: property.state, contactZone: contact.time_zone ?? null }).zone
  const ltp = meta.lead_time_policy
  const rescheduledFrom = str(meta.superseded_appointment_id) ?? str(meta.rescheduled_from_appointment_id)

  return {
    ok: true,
    context: {
      calendarEventId: r.id, brokerageId, startAt: r.start_at, contactId: contact.id,
      agentUserId, property, sellerBasis: verdict.basis,
      leadTimePolicy: ltp && typeof ltp === "object" ? (ltp as Record<string, unknown>) : null,
      rescheduledFrom: rescheduledFrom && rescheduledFrom !== r.id ? rescheduledFrom : null,
      zone,
    },
  }
}

function pickSellerProperty(args: {
  listing: Record<string, unknown> | null
  hint: Record<string, unknown> | null
  valuations: Array<Record<string, unknown>>
  bookedAddress: string | null
  contact: { address: string | null; city: string | null; state: string | null; zip_code: string | null } | null
  split: (line: string) => { street: string; city?: string | null; state?: string | null; zip?: string | null }
}): SellerProperty {
  // 1. The listing row — the property the appointment is ON.
  if (args.listing && str(args.listing.address)) {
    const l = args.listing
    return {
      propertyAddress: str(l.address), state: str(l.state), city: str(l.city), zip: str(l.zip),
      listingId: str(l.id), bedrooms: num(l.bedrooms), bathrooms: num(l.bathrooms), sqft: num(l.sqft),
      yearBuilt: num(l.year_built), lotSize: num(l.lot_size), propertyType: str(l.property_type), source: "listing",
    }
  }
  const listingId = args.listing ? str(args.listing.id) : null

  // 2. What the booking caller captured (the ISA's property data).
  const h = args.hint
  if (h && str(h.address)) {
    const sp = args.split(str(h.address) as string)
    const state = str(h.state) ?? sp.state ?? null
    if (state) {
      return {
        propertyAddress: sp.street, state: state.toUpperCase(), city: str(h.city) ?? sp.city ?? null,
        zip: str(h.zip) ?? str(h.zipCode) ?? sp.zip ?? null, listingId,
        bedrooms: num(h.bedrooms), bathrooms: num(h.bathrooms), sqft: num(h.sqft), yearBuilt: num(h.yearBuilt),
        lotSize: num(h.lotSize), propertyType: str(h.propertyType), source: "caller_hint",
      }
    }
  }

  // 3. The home-value request — prefer the one for the address booked about.
  if (args.valuations.length > 0) {
    let chosen = args.valuations[0]
    if (args.bookedAddress) {
      const want = addressKey(args.bookedAddress)
      const match = args.valuations.find((v) => typeof v.property_address === "string" && addressKey(v.property_address) === want)
      if (match) chosen = match
    }
    if (str(chosen.property_address) && str(chosen.state)) {
      return {
        propertyAddress: str(chosen.property_address), state: str(chosen.state), city: str(chosen.city),
        zip: str(chosen.zip_code), listingId, bedrooms: num(chosen.bedrooms), bathrooms: num(chosen.bathrooms),
        sqft: num(chosen.square_feet), yearBuilt: num(chosen.year_built), lotSize: null, propertyType: null,
        source: "valuation_request",
      }
    }
  }

  // 4. The address the booking itself recorded — only when it carries a state.
  if (args.bookedAddress) {
    const sp = args.split(args.bookedAddress)
    if (sp.state && sp.street) {
      return { ...NO_PROPERTY, propertyAddress: sp.street, state: sp.state, city: sp.city ?? null, zip: sp.zip ?? null, listingId, source: "booking_address" }
    }
  }

  // 5. The seller's own home address on the contact card.
  const c = args.contact
  if (c && str(c.address) && str(c.state)) {
    return { ...NO_PROPERTY, propertyAddress: str(c.address), state: str(c.state), city: str(c.city), zip: str(c.zip_code), listingId, source: "seller_home_address" }
  }

  return { ...NO_PROPERTY, listingId }
}

// TOMBSTONE (PR #52 second review, 2026-12-03; CLAUDE.md §1): resolveBookingAgentUserId — "the booking's agent as a USERS id,
// proven inside the tenant" — lived here as a private function. The appointment desk's gate has to answer the same question
// about the same row (a booking with no agent_user_id column but a recorded agent id), and two answers would disagree. It is
// now the ONE exported resolver at lib/auth/agent-work-oversight.ts (resolveBookingAgentUserId), imported above; the body is
// unchanged but for its log prefix.

export type ListingAppointmentSetResult = (
  | { status: "started" | "deduped"; eventId: string; runId: string | null; runStatus: string | null; context: BookingPrepContext }
  /** A supersede-and-rebook reschedule: the EXISTING presentation moved to this booking, outstanding parts re-planned — no new event, run or CMA. */
  | { status: "rescheduled"; presentationId: string | null; replanned: number; preserved: number; adoptedRuns: number; reason: string }
  | { status: "refused" | "deferred" | "skipped" | "error"; reason: string }
) & {
  /** WAVE 158 (lane 158E): THE ONE SELLER INTAKE for this booking — opened (or re-used) for every resolved seller booking,
   *  whatever the door, before the reschedule / no-property branches (lib/cma/seller-upgrades.ts openSellerIntakeForBooking).
   *  `sellerToken` is present once, when the intake was first opened; the self-booking door hands it to the seller. */
  intake?: import("@/lib/cma/seller-upgrades").OpenSellerIntakeResult
}

/** The run this chain started from ONE event (the orchestrator keys it on the event id). */
async function runForEvent(svc: Svc, brokerageId: string, eventId: string): Promise<{ id: string; status: string } | null> {
  const { data, error } = await svc
    .from("workflow_runs")
    .select("id, status")
    .eq("chain_key", listingApptPrepChain.key)
    .eq("brokerage_id", brokerageId)
    .eq("trigger_event_id", eventId)
    .order("started_at", { ascending: false })
    .limit(1)
  if (error) { console.error(`[listing-appt-prep] run read for event ${eventId} refused: ${error.message}`); return null }
  return ((data as Array<{ id: string; status: string }> | null) ?? [])[0] ?? null
}

/**
 * THE TRIGGER every listing-appointment booking path calls with the calendar_events
 * row it wrote: records THIS chain's `listing.appointment_set` event for the
 * booking (the server-only lifecycle-event core, the service client, the booking
 * row's tenant) and lets the orchestrator start the run from it. Never throws — a
 * prep that could not start must not undo a booking.
 *
 * An event already recorded for this booking is REUSED; if it never produced a run
 * (a dispatch that failed after the row landed) it is dispatched again, which the
 * engine turns into the one run keyed on that event.
 */
export async function fireListingAppointmentSetForBooking(
  svc: Svc,
  params: ResolveBookingPrepParams & { origin: string; delegate?: ListingPrepDelegate | null },
): Promise<ListingAppointmentSetResult> {
  const sink: { intake?: import("@/lib/cma/seller-upgrades").OpenSellerIntakeResult } = {}
  const r: ListingAppointmentSetResult = await fireListingAppointmentSetCore(svc, params, sink)
  if (sink.intake) r.intake = sink.intake
  // The started / deduped variants are the ones that carry the resolved booking `context` (and a run).
  if (params.delegate && "context" in r) await issueListingPrepDelegation(svc, r, params.delegate)
  return r
}

/**
 * WAVE 105 (lane 105A) — THE OWNER'S EXAMPLE: AI ISA → PREPARE_SELLER_APPOINTMENT → Listing Concierge.
 * A MANAGER that books a seller appointment (the AI ISA's two booking paths pass `delegate`) does not
 * run the prep itself — it REQUESTS the Concierge's `listing_appointment_prep` capability as a
 * structured delegation (lib/kernel/manager-delegation.ts: objective, input entities, required output,
 * authority rung, deadline = the appointment). The chain run that this trigger just started IS the
 * Concierge's work, so the delegation is accepted and marked WORKING here; the engine returns the
 * result through it when the run completes (settleDelegationForRun) and escalates it if the run
 * fails or the reaper stalls it. A human booking carries no `delegate` — nothing manager-to-manager
 * happened. Idempotent per run (requestDelegation dedupes on input_entities.workflow_run_id).
 * Best-effort: a delegation that could not be recorded never undoes the prep.
 */
export interface ListingPrepDelegate { requestingManager: ManagerKey; missionId?: string | null }

async function issueListingPrepDelegation(svc: Svc, r: Extract<ListingAppointmentSetResult, { status: "started" | "deduped" }>, delegate: ListingPrepDelegate): Promise<void> {
  if (!r.runId) return
  try {
    const { requestDelegation, acceptDelegation, startDelegationWork, settleDelegationForRun, PREPARE_SELLER_APPOINTMENT_CAPABILITY } = await import("@/lib/kernel/manager-delegation")
    const { MIN_AUTHORITY_FOR_RISK } = await import("@/lib/ai-isa/persona-tool-policy")
    const ctx = r.context
    const req = await requestDelegation({
      brokerageId: ctx.brokerageId, missionId: delegate.missionId ?? null,
      requestingManager: delegate.requestingManager, assignedManager: "listing_concierge",
      capability: PREPARE_SELLER_APPOINTMENT_CAPABILITY,
      objective: `Prepare the listing appointment${ctx.startAt ? ` on ${ctx.startAt}` : ""} for contact ${ctx.contactId}: CMA, presentation, chapter reels and the pre-appointment drip`,
      inputEntities: { calendar_event_id: ctx.calendarEventId, contact_id: ctx.contactId, listing_id: ctx.property.listingId ?? null, agent_user_id: ctx.agentUserId, workflow_run_id: r.runId, seller_basis: ctx.sellerBasis },
      requiredOutput: { cma: true, presentation: true, chapter_videos: true, drip_enrolled: true, pre_listing_kit: "if_verified_address" },
      authority: MIN_AUTHORITY_FOR_RISK.LOW_RISK_WRITE ?? 0,
      deadline: ctx.startAt,
    }, svc as any)
    if (!req.ok) { console.error(`[listing-appt-prep] delegation NOT requested for run ${r.runId}: ${req.reason}`); return }
    const id = req.delegation.id
    const actor = { type: "manager" as const, id: "listing_concierge" }
    if (r.runStatus === "completed") { await settleDelegationForRun({ runId: r.runId, outcome: "completed", actor }, svc as any); return }
    if (r.runStatus === "failed" || r.runStatus === "cancelled") { await settleDelegationForRun({ runId: r.runId, outcome: "failed", detail: `run ${r.runStatus} before the delegation was recorded`, actor }, svc as any); return }
    if (req.delegation.status === "REQUESTED") {
      const acc = await acceptDelegation({ brokerageId: ctx.brokerageId, delegationId: id, reason: `the listing-appt-prep run ${r.runId} is the Concierge's work`, actor }, svc as any)
      if (!acc.ok) { console.error(`[listing-appt-prep] delegation ${id} NOT accepted: ${acc.reason}`); return }
    }
    if (req.delegation.status === "REQUESTED" || req.delegation.status === "ACCEPTED") {
      const w = await startDelegationWork({ brokerageId: ctx.brokerageId, delegationId: id, reason: `run ${r.runId} ${r.runStatus ?? "running"}`, actor }, svc as any)
      if (!w.ok) console.error(`[listing-appt-prep] delegation ${id} NOT marked working: ${w.reason}`)
    }
  } catch (err) {
    console.error(`[listing-appt-prep] delegation for run ${r.runId} failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function fireListingAppointmentSetCore(
  svc: Svc,
  params: ResolveBookingPrepParams & { origin: string },
  sink: { intake?: import("@/lib/cma/seller-upgrades").OpenSellerIntakeResult } = {},
): Promise<ListingAppointmentSetResult> {
  try {
    const resolved = await resolveBookingPrepContext(svc, params)
    if (!resolved.ok) {
      if (resolved.outcome === "error") console.error(`[listing-appt-prep] ${params.origin} ${params.calendarEventId}: ${resolved.reason}`)
      return { status: resolved.outcome, reason: resolved.reason }
    }
    const ctx = resolved.context

    // THE ONE SELLER INTAKE (wave 158, lane 158E — owner ruling 2026-12-03: ask the seller about their upgrades and anything
    // that personalises the presentation and the CMA, at booking). Opened HERE because every booking door already calls this
    // trigger: seller self-booking, the agent's calendar, the AI ISA / voice, staff and the cron safety net reach the SAME
    // function with the SAME seller (the booking's own contact, resolved inside the booking's tenant — never a second seller
    // record). Before the reschedule and no-property branches, so a rebooked seller keeps one intake and a seller with no
    // property on file is still asked. Never undoes a booking: a refusal is carried on the result and logged.
    // A THROW is a refusal too (wave 158 follow-up: an import or a client fault used to escape as the WHOLE trigger's error,
    // so no event and no run for a booking whose intake could not open) — carried on the result and logged, never fatal here.
    try {
      const { openSellerIntakeForBooking } = await import("@/lib/cma/seller-upgrades")
      sink.intake = await openSellerIntakeForBooking(svc, {
        brokerageId: ctx.brokerageId, contactId: ctx.contactId, calendarEventId: ctx.calendarEventId,
        listingId: ctx.property.listingId, agentUserId: ctx.agentUserId, origin: params.origin,
      })
    } catch (e) {
      sink.intake = { ok: false, reason: `the intake could not be opened: ${(e as Error)?.message ?? String(e)}` }
    }
    if (!sink.intake.ok) console.error(`[listing-appt-prep] seller intake for booking ${ctx.calendarEventId} not opened: ${sink.intake.reason}`)

    // RESCHEDULE WRITTEN AS SUPERSEDE-AND-REBOOK (wave 157, lane 157M.1 — F5 / W157-50). The AI-ISA / voice door cancels the
    // old hold and books a new row (lib/ai-isa/listing-appointment.ts bookAppointmentCore: metadata.superseded_appointment_id).
    // Measured at base 968ce599: the new row got its OWN listing.appointment_set event → a second run → a second CMA, a second
    // presentation, a second seven-part drip and a second postal kit for one seller. The prep that already exists is MOVED
    // to the new booking and only its outstanding parts are re-planned; nothing is bought or sent again.
    if (ctx.rescheduledFrom) {
      const moved = await movePresentationToRescheduledBooking(svc, ctx)
      if (moved) return moved
    }

    if (!ctx.property.propertyAddress || !ctx.property.state) {
      // Honest skip: the CMA is state-scoped and listing_presentations.state is NOT NULL. NOT SILENT (W157-44): the agent is
      // told the seller's prep could not start and what to add — a prospect with no property on file is never just dropped.
      await notifyAgentPrepNeedsProperty(svc, ctx)
      return { status: "skipped", reason: "no_seller_property_with_state" }
    }
    const p = ctx.property
    const dedupeKey = listingAppointmentSetDedupeKey(ctx.calendarEventId)
    const payload = {
      contact_id: ctx.contactId,
      listing_id: p.listingId,
      agent_user_id: ctx.agentUserId,
      appointment_id: ctx.calendarEventId,
      appointment_date: ctx.startAt,
      seller_prep: { basis: ctx.sellerBasis, property_source: p.source, origin: params.origin },
      // THE PRESELL PROGRAMME this booking can carry (wave 157, lane 157M.1): the booking door's recorded decision, or — for a
      // row written before the policy, or by a door that did not stamp — the policy evaluated now, said as unstamped.
      presell_programme: presellProgrammeFor(ctx),
      property_data: {
        address: p.propertyAddress, city: p.city, state: p.state, zip: p.zip,
        bedrooms: p.bedrooms, bathrooms: p.bathrooms, sqft: p.sqft, yearBuilt: p.yearBuilt,
        lotSize: p.lotSize, propertyType: p.propertyType ?? "single_family",
      },
    }

    // One event per booking — read with NO time window (the core's own dedupe
    // read looks back 24 h; a tentative hold confirmed days later is the same
    // booking). A refused read is an error, never "no event yet".
    const readExisting = async () => svc
      .from("lifecycle_events")
      .select("id, brokerage_id, event_type, metadata, actor_user_id, created_at")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("event_type", listingApptPrepChain.triggerEvent)
      .eq("dedupe_key", dedupeKey)
      .limit(1)
    const { data: prior, error: priorErr } = await readExisting()
    if (priorErr) return { status: "error", reason: `listing.appointment_set dedupe read refused: ${priorErr.message}` }
    let existing = ((prior as Array<Record<string, any>> | null) ?? [])[0] ?? null

    if (!existing) {
      const { recordLifecycleEvent } = await import("@/lib/events/lifecycle-event-core")
      const rec = await recordLifecycleEvent(svc, ctx.brokerageId, {
        event_type: listingApptPrepChain.triggerEvent,
        user_id: ctx.agentUserId ?? undefined,
        payload,
        source: params.origin === "cron_safety_net" ? "cron" : "system",
        dedupe_key: dedupeKey,
        entity_type: "calendar_event",
        entity_id: ctx.calendarEventId,
      })
      if (rec.ok && !rec.deduped) {
        const run = await runForEvent(svc, ctx.brokerageId, rec.event.id)
        if (!run && !rec.dispatched) {
          return { status: "error", reason: `listing.appointment_set ${rec.event.id} recorded but not dispatched — the cron safety net re-dispatches it` }
        }
        return { status: "started", eventId: rec.event.id, runId: run?.id ?? null, runStatus: run?.status ?? null, context: ctx }
      }
      if (!rec.ok && !/23505|duplicate key/i.test(rec.error)) return { status: "error", reason: rec.error }
      // Lost the race (m673) or the core's own dedupe hit: re-read the winner.
      const { data: winner, error: winErr } = await readExisting()
      if (winErr) return { status: "error", reason: `listing.appointment_set re-read refused: ${winErr.message}` }
      existing = ((winner as Array<Record<string, any>> | null) ?? [])[0] ?? null
      if (!existing) return { status: "error", reason: rec.ok ? "deduped event not readable" : rec.error }
    }

    const eventId = String(existing.id)
    let run = await runForEvent(svc, ctx.brokerageId, eventId)
    if (!run) {
      // The event landed but never produced a run — dispatch it again (the engine
      // keys the run on this event, so a second dispatch cannot double it).
      const { getRegisteredEventDispatcher } = await import("@/lib/events/dispatcher-registry")
      const event = {
        id: eventId, brokerage_id: ctx.brokerageId, event_type: listingApptPrepChain.triggerEvent,
        payload: (existing.metadata as Record<string, any> | null) ?? payload,
        user_id: (existing.actor_user_id as string | null) ?? undefined,
        source: "system" as const, created_at: String(existing.created_at ?? new Date().toISOString()),
      }
      const registered = getRegisteredEventDispatcher()
      if (registered) await registered(event)
      else {
        const { orchestrateEvent } = await import("@/lib/orchestrator/internal")
        await orchestrateEvent(event)
      }
      run = await runForEvent(svc, ctx.brokerageId, eventId)
    }
    return { status: "deduped", eventId, runId: run?.id ?? null, runStatus: run?.status ?? null, context: ctx }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    console.error(`[listing-appt-prep] ${params.origin} ${params.calendarEventId} threw: ${reason}`)
    return { status: "error", reason }
  }
}

/**
 * The prep runs already started for this booking — the cron safety net's second
 * read. Matched on the run's metadata.appointment_id (the event payload carries it
 * into workflow_runs.metadata), so a run keyed on any event for this booking counts.
 */
export async function prepRunStatusesForBooking(
  svc: Svc,
  args: { brokerageId: string; calendarEventId: string },
): Promise<{ ok: true; statuses: string[] } | { ok: false; error: string }> {
  const { data, error } = await svc
    .from("workflow_runs")
    .select("status")
    .eq("chain_key", listingApptPrepChain.key)
    .eq("brokerage_id", args.brokerageId)
    .eq("metadata->>appointment_id", args.calendarEventId)
    .limit(20)
  if (error) return { ok: false, error: error.message }
  return { ok: true, statuses: ((data as Array<{ status: string }> | null) ?? []).map((r) => r.status) }
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 157 (lane 157M.1) — THE CHAIN'S START, RESCHEDULE AND CANCEL HANDLING.
// ═════════════════════════════════════════════════════════════════════════════

/** PURE — what presell programme this booking can carry, for the event payload and the agent. */
function presellProgrammeFor(ctx: BookingPrepContext): Record<string, unknown> {
  if (ctx.leadTimePolicy) return { ...ctx.leadTimePolicy, source: "booking_door" }
  if (!ctx.startAt) return { mode: "unknown", full_programme_available: false, zone: ctx.zone, source: "no_start" }
  const d = decideListingAppointmentBooking({ startAt: ctx.startAt, timeZone: ctx.zone })
  return {
    // A booking no door stamped (written before the policy, or a door outside it) is measured now and SAID as such: an
    // unacknowledged short booking still preps — the planner condenses it — but it is never a full programme.
    mode: d.ok ? d.mode : "short_notice_unacknowledged",
    full_programme_available: d.ok ? d.fullProgrammeAvailable : false,
    full_days_between: d.leadTime?.fullDaysBetween ?? null,
    zone: ctx.zone,
    source: "evaluated_at_event",
  }
}

/** The agent is told when a seller's prep cannot start for want of a property — never a silent omission (W157-44). */
async function notifyAgentPrepNeedsProperty(svc: Svc, ctx: BookingPrepContext): Promise<void> {
  if (!ctx.agentUserId) {
    console.error(`[listing-appt-prep] booking ${ctx.calendarEventId}: no property with a state on file and no agent to tell`)
    return
  }
  const { data: prior, error: priorErr } = await svc
    .from("notifications").select("id")
    .eq("user_id", ctx.agentUserId).eq("type", "listing_prep_needs_property").eq("entity_id", ctx.calendarEventId).limit(1)
  if (priorErr) { console.error(`[listing-appt-prep] prior notice read refused: ${priorErr.message}`); return }
  if (((prior as unknown[] | null) ?? []).length > 0) return
  const { error } = await svc.from("notifications").insert({
    user_id: ctx.agentUserId, brokerage_id: ctx.brokerageId, type: "listing_prep_needs_property",
    title: "Add the seller's property to start the listing prep",
    body: "A listing appointment was booked, but no property address with a state is on file for this seller (no listing, home-value request, booked address or home address). Add it to the contact and the CMA, presentation and pre-appointment programme start.",
    priority: "high", entity_type: "calendar_event", entity_id: ctx.calendarEventId, is_read: false, channel: "in_app",
  })
  if (error) console.error(`[listing-appt-prep] needs-property notice NOT written for ${ctx.calendarEventId}: ${error.message}`)
}

/**
 * A rebooked appointment that REPLACES an earlier one (metadata.superseded_appointment_id) takes over the earlier booking's
 * prep instead of starting a second one. Null when there is nothing to take over (the earlier booking was never prepped,
 * or belongs to a different seller) — the caller then prepares the new booking normally.
 *
 * WAVE 157 ROUND 2 — THE IN-FLIGHT RUN IS ADOPTED TOO. "One run per booking" was true only once the earlier booking's
 * presentation was saved: with its prep run still in flight (CMA bought or about to be, presentation not yet written) the
 * rebook found no presentation and started its OWN run — a second CMA for the same seller and home. Now every live prep run
 * of the earlier booking is re-pointed at the new booking (workflow_runs.metadata.appointment_id / appointment_date, which
 * the engine hands each later step): its presentation is keyed to the new booking, its drip counts down to the new date and
 * its postal-kit check reads the new booking. Whichever comes first — the presentation or the rebook — exactly one CMA.
 */
async function movePresentationToRescheduledBooking(svc: Svc, ctx: BookingPrepContext): Promise<ListingAppointmentSetResult | null> {
  if (!ctx.startAt) return { status: "error", reason: "rescheduled booking has no start time" }
  const { data, error } = await svc
    .from("listing_presentations")
    .select("id, contact_id")
    .eq("brokerage_id", ctx.brokerageId)
    .eq("appointment_id", ctx.rescheduledFrom as string)
    .limit(1)
  // A refused read is an ERROR, never "nothing to move" — guessing would buy a second CMA for the same seller.
  if (error) return { status: "error", reason: `rescheduled-from presentation read refused: ${error.message}` }
  const found = ((data as Array<{ id: string; contact_id: string | null }> | null) ?? [])[0]
  const pres = found && (!found.contact_id || found.contact_id === ctx.contactId) ? found : null

  const { data: runRows, error: runErr } = await svc
    .from("workflow_runs").select("id, status, metadata, contact_id")
    .eq("chain_key", listingApptPrepChain.key).eq("brokerage_id", ctx.brokerageId)
    .eq("metadata->>appointment_id", ctx.rescheduledFrom as string)
  if (runErr) return { status: "error", reason: `rescheduled-from prep run read refused: ${runErr.message}` }
  const liveRuns = ((runRows as Array<{ id: string; status: string; metadata: Record<string, unknown> | null; contact_id: string | null }> | null) ?? [])
    .filter((r) => (r.status === "running" || r.status === "paused") && (!r.contact_id || r.contact_id === ctx.contactId))
  if (!pres && liveRuns.length === 0) return null

  let adopted = 0
  for (const r of liveRuns) {
    const metadata = { ...(r.metadata ?? {}), appointment_id: ctx.calendarEventId, appointment_date: ctx.startAt, rescheduled_from_appointment_id: ctx.rescheduledFrom }
    const { data: upd, error: updErr } = await svc.from("workflow_runs").update({ metadata }).eq("id", r.id).in("status", ["running", "paused"]).select("id")
    if (updErr) return { status: "error", reason: `in-flight prep run ${r.id} not adopted: ${updErr.message}` }
    if (Array.isArray(upd) && upd.length === 1) adopted++
  }

  if (!pres) {
    return { status: "rescheduled", presentationId: null, replanned: 0, preserved: 0, adoptedRuns: adopted, reason: `rescheduled from booking ${ctx.rescheduledFrom}: the in-flight prep run now prepares this booking` }
  }
  const { data: moved, error: moveErr } = await svc
    .from("listing_presentations").update({ appointment_id: ctx.calendarEventId })
    .eq("id", pres.id).eq("brokerage_id", ctx.brokerageId).select("id")
  if (moveErr) return { status: "error", reason: `presentation not moved to the rescheduled booking: ${moveErr.message}` }
  if (!Array.isArray(moved) || moved.length !== 1) return { status: "error", reason: "presentation move matched no row" }
  const { replanOutstandingSections } = await import("@/lib/listing-presentation/section-drip")
  const re = await replanOutstandingSections(pres.id, ctx.startAt, svc)
  if (!re.ok) return { status: "error", reason: `outstanding sections not re-planned: ${re.error}` }
  return { status: "rescheduled", presentationId: pres.id, replanned: re.replanned, preserved: re.preserved, adoptedRuns: adopted, reason: `rescheduled from booking ${ctx.rescheduledFrom}` }
}

export interface ListingAppointmentChangeResult {
  ok: boolean
  presentations: number
  replanned: number
  preserved: number
  withdrawn: number
  runsCancelled: number
  /** agent_action_ledger row recording a withdrawal (cancel / supersede), when the ledger took it. */
  receiptId?: string | null
  /** The withdrawal itself happened, but its receipt was not written — and why (157X1). */
  receiptError?: string
  error?: string
}

/** Who changed the booking — recorded on the withdrawal receipt. The tenant never comes from here. */
export interface ListingAppointmentChangeActor { type: "user" | "manager" | "system"; userId?: string | null; managerKey?: string | null }

/**
 * THE ONE HANDLER every reschedule / cancel door calls with the booking it changed (wave 157 owner ruling 6; F5, F6,
 * W157-50). Tenant = the brokerage the DOOR proved (its session or the row it already pinned).
 *   · rescheduled → each presentation of the booking re-plans ONLY its outstanding parts onto the booking's new start;
 *                   sent receipts are kept; no CMA, presentation, email or postal order is produced here;
 *   · superseded  → the booking was REPLACED by a rebook (AI-ISA / voice): its outstanding parts stop NOW, revivably
 *                   ('withdrawn_superseded'); the prep run stays alive for the new booking to adopt;
 *   · cancelled   → every outstanding part is withdrawn for good (never sent), and a prep run still in flight is cancelled
 *                   so its later steps (chapter renders, drip, the postal kit) never run. The kit step ALSO re-reads the
 *                   booking before ordering (defence in depth). Servicing mail (the cancellation notice itself) is untouched.
 * A withdrawal is LOGGED at the time of the change: one agent_action_ledger receipt ('listing.presell.withdrawn') naming the
 * door, the actor, the reason and the counts — replay-safe per booking and change.
 */
export async function handleListingAppointmentChanged(
  svc: Svc,
  params: {
    brokerageId: string
    calendarEventId: string
    change: "rescheduled" | "cancelled" | "superseded"
    reason?: string | null
    /** The door that changed the booking (agent_calendar, ai_isa_rebook, listing_withdrawn, …). */
    origin?: string | null
    actor?: ListingAppointmentChangeActor | null
  },
): Promise<ListingAppointmentChangeResult> {
  const out: ListingAppointmentChangeResult = { ok: true, presentations: 0, replanned: 0, preserved: 0, withdrawn: 0, runsCancelled: 0 }
  const { data: booking, error: bErr } = await svc
    .from("calendar_events").select("id, start_at, event_type")
    .eq("id", params.calendarEventId).eq("brokerage_id", params.brokerageId).maybeSingle()
  if (bErr) return { ...out, ok: false, error: `booking read refused: ${bErr.message}` }
  if (!booking) return { ...out, ok: false, error: "booking not found in this tenant" }
  if ((booking as { event_type?: string | null }).event_type !== CalendarEventType.LISTING_APPOINTMENT) return out

  const { data: pres, error: pErr } = await svc
    .from("listing_presentations").select("id")
    .eq("brokerage_id", params.brokerageId).eq("appointment_id", params.calendarEventId)
  if (pErr) return { ...out, ok: false, error: `presentation read refused: ${pErr.message}` }
  const presIds = ((pres as Array<{ id: string }> | null) ?? []).map((p) => p.id)
  out.presentations = presIds.length
  const drip = await import("@/lib/listing-presentation/section-drip")

  if (params.change === "rescheduled") {
    const start = (booking as { start_at?: string | null }).start_at
    if (!start) return { ...out, ok: false, error: "rescheduled booking has no start time" }
    for (const id of presIds) {
      const r = await drip.replanOutstandingSections(id, start, svc)
      if (!r.ok) return { ...out, ok: false, error: r.error }
      out.replanned += r.replanned; out.preserved += r.preserved
    }
    return out
  }

  const superseded = params.change === "superseded"
  const reason = (params.reason ?? "").trim() || (superseded ? "the listing appointment was replaced by a rebooking" : "the listing appointment was cancelled")
  const withdraw = async (): Promise<ListingAppointmentChangeResult> => {
    const r = { ...out }
    for (const id of presIds) {
      const w = await drip.withdrawOutstandingSections(id, reason, svc, { state: superseded ? "withdrawn_superseded" : "withdrawn_cancelled" })
      if (!w.ok) return { ...r, ok: false, error: w.error }
      r.withdrawn += w.withdrawn; r.preserved += w.preserved
    }
    if (superseded) return r
    const { data: runs, error: rErr } = await svc
      .from("workflow_runs").select("id, status")
      .eq("chain_key", listingApptPrepChain.key).eq("brokerage_id", params.brokerageId)
      .eq("metadata->>appointment_id", params.calendarEventId)
    if (rErr) return { ...r, ok: false, error: `prep run read refused: ${rErr.message}` }
    const live = ((runs as Array<{ id: string; status: string }> | null) ?? []).filter((x) => x.status === "running" || x.status === "paused")
    if (live.length > 0) {
      const { cancelRun } = await import("@/lib/workflow-orchestrator/engine")
      for (const x of live) { await cancelRun(x.id, `listing appointment cancelled: ${reason}`); r.runsCancelled++ }
    }
    return r
  }

  // THE LOGGED CANCELLATION (wave 157 round 2): one receipt per booking and change, written WHEN the door acts.
  const actor = params.actor ?? { type: "system" as const }
  // A REFUSED receipt claim is not a replay of an earlier withdrawal (157X1): the parts are still withdrawn (the safe direction —
  // the seller's drip must stop), but the result says no receipt was written and why.
  const receiptClaim: { refused: string | null } = { refused: null }
  try {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const result = await withActionLedger<ListingAppointmentChangeResult>(
      {
        brokerageId: params.brokerageId,
        action: "listing.presell.withdrawn",
        actor: { type: actor.type, userId: actor.userId ?? null, managerKey: actor.managerKey ?? null },
        subject: { type: "calendar_event", id: params.calendarEventId },
        reasonCode: actor.type === "user" ? "HUMAN_REQUESTED" : "UNSPECIFIED",
        reasonDetail: `${params.change} via ${params.origin ?? "unnamed door"}: ${reason}`.slice(0, 500),
        idempotencyKey: `presell_withdrawn:${params.calendarEventId}:${params.change}`,
        riskClass: "LOW_RISK_WRITE",
        systemSource: "listing-appt-prep",
        detail: { change: params.change, origin: params.origin ?? null, presentations: presIds.length },
      },
      withdraw,
      {
        settle: (r) => (r.ok
          ? { status: "executed", outcome: `withdrawn:${r.withdrawn} kept:${r.preserved} runs_cancelled:${r.runsCancelled}` }
          : { status: "failed", outcome: "refused", error: r.error ?? "withdrawal failed" }),
        // Already recorded for this booking and change: the parts were withdrawn then. Re-withdrawing is idempotent, so a
        // replay still makes sure nothing outstanding is left to send.
        replay: (claim) => {
          if (claim.kind === "refused") receiptClaim.refused = claim.error
          return { ...out, ok: true }
        },
      },
      { client: svc as never },
    )
    if (receiptClaim.refused) {
      console.error(`[listing-appt-prep] withdrawal receipt REFUSED for ${params.calendarEventId}: ${receiptClaim.refused}`)
      return { ...(await withdraw()), receiptId: null, receiptError: `the withdrawal receipt was not recorded: the action ledger refused it (${receiptClaim.refused}) — the unsent parts were still withdrawn` }
    }
    const { data: rec, error: recErr } = await svc.from("agent_action_ledger").select("id").eq("idempotency_key", `presell_withdrawn:${params.calendarEventId}:${params.change}`).limit(1)
    if (recErr) console.error(`[listing-appt-prep] withdrawal receipt unreadable for ${params.calendarEventId}: ${recErr.message}`)
    const receiptId = ((rec as Array<{ id: string }> | null) ?? [])[0]?.id ?? null
    // A replayed receipt (the same change recorded before) still re-checks that nothing outstanding is left to send.
    if (result.ok && result.withdrawn === 0 && result.runsCancelled === 0 && presIds.length > 0) return { ...(await withdraw()), receiptId }
    return { ...result, receiptId }
  } catch (e) {
    // The ledger itself failing must not leave the seller's drip running: withdraw, and say the receipt is missing.
    console.error(`[listing-appt-prep] withdrawal receipt not recorded for ${params.calendarEventId}: ${(e as Error)?.message ?? e}`)
    return { ...(await withdraw()), receiptId: null }
  }
}

/**
 * A LISTING WITHDRAWN / CANCELLED before its appointment (wave 157 round 2 — "a deal or listing being withdrawn" is a cancel
 * door). Every still-open listing appointment on the listing (its listings.appointment_event_id and any listing-keyed
 * booking from now on) is marked cancelled — status AND metadata, the two spellings every reader checks — and handed to
 * the ONE handler, so its unsent seller parts are withdrawn with the reason and a receipt at the moment of the withdrawal.
 */
export async function handleListingWithdrawnForPresell(
  svc: Svc,
  params: { brokerageId: string; listingId: string; reason?: string | null; actor?: ListingAppointmentChangeActor | null; now?: Date },
): Promise<{ ok: boolean; bookings: number; withdrawn: number; error?: string }> {
  const now = params.now ?? new Date()
  const { data: listing, error: lErr } = await svc
    .from("listings").select("id, appointment_event_id").eq("id", params.listingId).eq("brokerage_id", params.brokerageId).maybeSingle()
  if (lErr) return { ok: false, bookings: 0, withdrawn: 0, error: `listing read refused: ${lErr.message}` }
  if (!listing) return { ok: false, bookings: 0, withdrawn: 0, error: "listing not found in this tenant" }
  const { data: keyed, error: kErr } = await svc
    .from("calendar_events").select("id, status, metadata, start_at")
    .eq("brokerage_id", params.brokerageId).eq("event_type", CalendarEventType.LISTING_APPOINTMENT)
    .eq("entity_type", "listing").eq("entity_id", params.listingId)
  if (kErr) return { ok: false, bookings: 0, withdrawn: 0, error: `listing bookings read refused: ${kErr.message}` }
  type B = { id: string; status: string | null; metadata: Record<string, unknown> | null; start_at: string | null }
  const rows = new Map<string, B>(((keyed as B[] | null) ?? []).map((b) => [b.id, b]))
  const apptId = (listing as { appointment_event_id?: string | null }).appointment_event_id
  if (apptId && !rows.has(apptId)) {
    const { data: b, error: bErr } = await svc.from("calendar_events").select("id, status, metadata, start_at").eq("id", apptId).eq("brokerage_id", params.brokerageId).maybeSingle()
    if (bErr) return { ok: false, bookings: 0, withdrawn: 0, error: `listing appointment read refused: ${bErr.message}` }
    if (b) rows.set(apptId, b as B)
  }
  const reason = (params.reason ?? "").trim() || "the listing was withdrawn"
  let bookings = 0, withdrawn = 0
  for (const b of rows.values()) {
    if (CANCELLED_BOOKING_STATUSES.has(String(b.status ?? "").toLowerCase())) continue
    if (b.start_at && Date.parse(b.start_at) < now.getTime()) continue
    const { error: cErr } = await svc.from("calendar_events")
      .update({ status: "cancelled", metadata: { ...(b.metadata ?? {}), cancelled: true, cancelledReason: reason, cancelledAt: now.toISOString() } })
      .eq("id", b.id).eq("brokerage_id", params.brokerageId)
    if (cErr) return { ok: false, bookings, withdrawn, error: `booking ${b.id} not cancelled: ${cErr.message}` }
    const r = await handleListingAppointmentChanged(svc, { brokerageId: params.brokerageId, calendarEventId: b.id, change: "cancelled", reason, origin: "listing_withdrawn", actor: params.actor ?? null })
    if (!r.ok) return { ok: false, bookings, withdrawn, error: r.error }
    bookings++; withdrawn += r.withdrawn
  }
  return { ok: true, bookings, withdrawn }
}

/**
 * PURE — is the booking a postal kit is for still live, and may this contact be mailed? Read by send_pre_listing_kit
 * BEFORE any provider call (F6: no new postal order after a cancellation or an opt-out).
 */
export function preListingKitStillWanted(input: {
  bookingFound: boolean
  bookingStatus: string | null
  bookingCancelledFlag: boolean
  contactDirectMailOptOut: boolean
  contactOptedOutAt: string | null
}): { ok: true } | { ok: false; reason: string } {
  if (!input.bookingFound) return { ok: false, reason: "booking_not_found" }
  const st = (input.bookingStatus ?? "").trim().toLowerCase()
  if (CANCELLED_BOOKING_STATUSES.has(st) || input.bookingCancelledFlag) return { ok: false, reason: "appointment_cancelled" }
  if (input.contactDirectMailOptOut) return { ok: false, reason: "contact_direct_mail_opt_out" }
  if (input.contactOptedOutAt) return { ok: false, reason: "contact_opted_out" }
  return { ok: true }
}

// TOMBSTONE (lane 88D, CLAUDE.md §1.1): lib/listing-presentation/booking-prep.ts (lane 87B)
// is DELETED. It was a second starter written beside this chain — the original listing-
// appointment prep (CMA → presentation → chapter reels → section drip → kit) — and its
// startRun keyed the run on calendar_events.id, which workflow_runs.trigger_event_id's FK
// to lifecycle_events refuses. Merged here FIRST: the seller gate (classifySellerPrepContext,
// this file:1007), the booking gate (bookingPrepGate, :1027), the booking-row resolution
// (resolveBookingPrepContext, :1121), the cron's decision (decideSafetyNetAction, :1047) and
// run read (prepRunStatusesForBooking, :1452). Its starter startListingPresentationPrepFromBooking
// → fireListingAppointmentSetForBooking (this file:1348); splitBookedAddress → lib/ai-isa/property-lookup-rail.ts::splitOneLineAddress
// (called directly); LISTING_APPOINTMENT_BOOKING_EVENT_TYPES →
// lib/kernel/calendar-types.ts CalendarEventType.LISTING_APPOINTMENT; its chain-key and
// trigger constants → listingApptPrepChain.key / .triggerEvent.
