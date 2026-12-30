"use server"

import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { listLeadMagnets, createLeadMagnet, publishLeadMagnet, getMagnetPerformance, cloneLeadMagnet, defaultFieldsForType, leadMagnetBookRefOf, type LeadMagnetField } from "@/lib/kernel/lead-magnets"
import { FORM_DECLARABLE_CONTACT_TYPES } from "@/lib/lead-magnets/form-contact-types"
import { headers } from "next/headers"

// WAVE 155 (lane 155R4, G12): each write below leaves ONE agent_action_ledger receipt through ledgerSessionAction
// (lib/kernel/action-ledger.ts, the one helper): the SESSION user + tenant (getAgentContext), the magnet / promise acted on,
// never landing copy or a Contact's text. NO cycle / idempotencyKey: a second save runs and records again (the attest door is
// already idempotent in its kernel — `reused`). `refused` maps the helper's typed refusal onto the export's failure shape.
async function withSessionReceipt<T, R>(who: { userId: string; brokerageId: string | null } | null, action: string, subject: { type: string; id?: string | null }, riskClass: string, detail: Record<string, unknown>, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!who?.userId || !who.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const sid = subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subject.id) ? subject.id : null
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: who.brokerageId, action, actor: { type: "user", userId: who.userId }, subject: { type: subject.type, id: sid, ref: sid ? null : subject.id ?? null }, riskClass, reasonCode: "HUMAN_REQUESTED", detail }, () => { ran = true; return run() })
  return ran ? (r as T) : refused((r as { error?: string }).error ?? "The action was not recorded and did not run.")
}
const refusedResult = (error: string) => ({ success: false as const, error })

// ─── WHO MAY CHANGE ONE MAGNET (wave 159, lane 159F5 — R2D-07) ───────────────────────────────────────────────────────────────
// Only saveMagnetLandingContentAction and the promise doors asked; publish, settings, the QR minter and the book / KDP doors
// checked the TENANT alone, so any seat published another agent's magnet as its approver, re-pointed its redirect, minted a
// brokerage QR to any address, or advanced, revised, packaged or attested another agent's book. Each now asks the SAME rule
// saveMagnetLandingContentAction holds: the magnet read in the session tenant, the compliance officer's reach is read-only, and
// the magnet's owner is asked of the ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — own magnet, led
// teams, office scope; a magnet with no agent only a tenant-wide seat). Asked FIRST — before any model, provider or write.
type MagnetCtx = Awaited<ReturnType<typeof getAgentContext>>
async function magnetWriteReach(magnetId: string, verb: string): Promise<{ ok: true; ctx: MagnetCtx & { brokerageId: string; userId: string }; magnet: { id: string; agent_id: string | null; slug: string | null } } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { ok: false, error: "Not authenticated" }
  if (typeof magnetId !== "string" || !magnetId) return { ok: false, error: "Lead magnet not found" }
  const svc = createServiceClient()
  const { data, error } = await svc.from("lead_capture_forms").select("id, agent_id, slug").eq("id", magnetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `That lead magnet could not be read, so nothing was ${verb}.` }
  if (!data) return { ok: false, error: "Lead magnet not found in your brokerage" }
  if (ctx.userType === "compliance_officer") return { ok: false, error: `A compliance officer reviews lead magnets but does not change them — the magnet's agent or their broker can. Nothing was ${verb}.` }
  const magnet = data as { id: string; agent_id: string | null; slug: string | null }
  const reach = await assertOverseesAgentWork(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: magnet.agent_id ?? null }, "lead magnet")
  if (!reach.ok) return { ok: false, error: reach.unreadable ? `We couldn't confirm whose lead magnet this is, so nothing was ${verb}. Try again in a moment.` : `Only the magnet's own agent, their team lead or office broker, or a tenant admin can change it. Nothing was ${verb}.` }
  return { ok: true, ctx: ctx as MagnetCtx & { brokerageId: string; userId: string }, magnet }
}

/**
 * Where a magnet may send a visitor or a printed code (159F5, R2D-07): a public page of THIS app (same origin), or the tenant's
 * own VERIFIED domain (tenant_custom_domains, active) — nothing else. The QR contract's validator (lib/marketing/qr-contract.ts
 * validateQrDestination) decides; an "allowed external" host is not accepted here. Before this the redirect after a capture was
 * any address typed (an open redirect on the tenant's page), and the QR minter took any target URL.
 */
async function magnetDestinationVerdict(brokerageId: string, url: string, ownSlug: string | null): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { validateQrDestination } = await import("@/lib/marketing/qr-contract")
  const { loadQrTenantHosts } = await import("@/lib/marketing/qr-governance")
  const hosts = await loadQrTenantHosts(createServiceClient() as never, brokerageId)
  const v = validateQrDestination({ url, appOrigins: [process.env.NEXT_PUBLIC_APP_URL, await requestOrigin()], tenantHosts: hosts.customDomains, ownSlug })
  if (!v.ok) return { ok: false, error: v.message }
  if (v.kind !== "in_app" && v.kind !== "tenant_site") return { ok: false, error: "A lead magnet can only send people to a page on this site or to your brokerage's own verified domain (Settings → Custom domains). Nothing was saved." }
  return { ok: true, url: v.url }
}

/**
 * ─── TOMBSTONE (wave 14) — the /api/lead-magnets HTTP twins ──────────────────
 * Three unreferenced route files duplicated the actions below and were retired
 * here. All three were session-auth'd (`supabase.auth.getUser()`) and had zero
 * callers in the tree, no cron entry in vercel.json, and no self-call.
 *
 *   app/api/lead-magnets/create/route.ts             POST → createLeadMagnetAction()   :98
 *   app/api/lead-magnets/[magnetId]/publish/route.ts POST → publishLeadMagnetAction()  :166
 *   app/api/lead-magnets/performance/route.ts        GET  → getMagnetPerformanceAction() :254
 *
 * Every one of them took `brokerageId` (and create also `agentId`) FROM THE
 * REQUEST BODY and handed it straight to a service-client kernel command — the
 * IDOR shape CLAUDE.md §4 names. None of that is ported: the survivors resolve
 * tenant from the session, which is the whole reason they are the survivors.
 *
 * What WAS merged onto the survivors before the routes went — three real gaps:
 *   1. ACTOR ID CLASS. The routes passed `user.id` (users.id) as createdBy /
 *      actorUserId; these actions passed `ctx.agentId` (agents.id).
 *      lifecycle_events.actor_user_id is `FOREIGN KEY … REFERENCES users(id)`
 *      (verified live), and agents.id / users.id are DISJOINT (CLAUDE.md §3), so
 *      the kernel's audit insert was being refused with 23503 on every create and
 *      every publish — and the kernel does not read that insert's error, so the
 *      refusal was silent. Both now pass ctx.userId.
 *   2. PUBLISH CHANNELS. publishLeadMagnetAction hard-coded
 *      `channels: ["landing_page"]`, which made the kernel's `qr_code` branch
 *      unreachable from the product. The route accepted the channel list; it is
 *      now an optional argument, defaulting to the old behaviour.
 *   3. PUBLISH BASE URL. This action used `process.env.NEXT_PUBLIC_APP_URL ?? ""`,
 *      and the kernel refuses an empty baseUrl — so on any deploy without that
 *      env var, publish failed with "Missing required fields". The route derived
 *      the origin from the request host/x-forwarded-proto, which always resolves.
 *      That derivation is ported (env still wins when set).
 *   4. PERFORMANCE. getMagnetPerformanceAction returned RAW `form_submissions`
 *      rows and let the UI invent the metrics from them — PerformanceDashboard
 *      was setting totalViews = submissions.length and conversionRate = 1. The
 *      route called lib/kernel/lead-magnets.ts:getMagnetPerformance, which counts
 *      views and QR scans off lifecycle_events for real. The action now delegates
 *      to it and returns `performance` alongside the submissions it already
 *      returned, so its existing caller keeps working.
 *
 * NOT retired: app/api/lead-magnets/submissions/route.ts. Its own header says
 * "Auth: NOT required — public-facing endpoint for form submitters", which is the
 * unreferenced-by-design shape CLAUDE.md §1 warns about: an embedded or hosted
 * capture form living outside this repo would address it directly, and nothing in
 * the tree can prove one does not. UNRESOLVED — left in place. (Also not retired:
 * app/api/lead-magnets/qr/[magnetId]/route.ts, same public-QR reasoning.)
 */

/** Roles whose Lead Magnets view is the whole brokerage rather than just their own.
 *  TRUE ADMIN GATE (operational: marketing — the owner ruling's team_lead-included
 *  tier) — repointed to the ONE tenant roster via isAdminOrBroker below.
 *  'superadmin' was dead: 0 live rows store that users.user_type. Mirrored by
 *  BROKERAGE_WIDE_ROLES in app/dashboard/marketing/lead-magnets/page.tsx. */
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { assertOverseesAgentWork, resolveAgentWorkListScope } from "@/lib/auth/agent-work-oversight"

/**
 * Scope is resolved HERE, from the session — never from a client-supplied id.
 *
 * It used to take `agentId` from the caller, and every caller passed the AUTH
 * USER id. lead_capture_forms.agent_id is a FK to agents(id), not users(id), so
 * the filter matched nothing and the library rendered "0 lead magnets" for
 * every user in the product. Resolving from getAgentContext() (whose .agentId
 * IS agents.id) both fixes it and removes the parameter that made the mistake
 * possible — a client cannot ask to see another agent's magnets.
 *
 * Broker/admin/superadmin get the brokerage-wide list; everyone else gets their
 * own. Fail-closed: a session with no agents row sees nothing rather than the
 * unfiltered brokerage.
 */
/** A live home-value page whose agent's calendar cannot be read offers no times: the list says so (one read per agent). */
async function markBrokenCalendars<T extends Awaited<ReturnType<typeof listLeadMagnets>>>(brokerageId: string, result: T): Promise<T> {
  if (!result.success || !result.magnets?.length) return result
  const { homeValueCalendarGate } = await import("@/lib/home-value/calendar-gate")
  const svc = createServiceClient()
  const live = (m: { magnetType: string; isActive: boolean | null; lifecycleState: string }) => m.magnetType === "home_valuation" && !!m.isActive && m.lifecycleState === "published"
  const agentIds = [...new Set(result.magnets.filter(live).map((m) => m.agentId).filter(Boolean))] as string[]
  const broken = new Set<string>()
  await Promise.all(agentIds.map(async (agentId) => { if (!(await homeValueCalendarGate(svc, { brokerageId, agentId })).ok) broken.add(agentId) }))
  return { ...result, magnets: result.magnets.map((m) => ({ ...m, calendarReconnect: live(m) && !!m.agentId && broken.has(m.agentId) })) }
}

export async function listLeadMagnetsAction(options?: { scope?: "mine" | "brokerage" }) {
  try {
    const ctx = await getAgentContext()
    const bId = ctx.brokerageId
    if (!bId) return { success: false as const, error: "Not authenticated" }

    // WAVE 159 (lane 159A3): "the brokerage-wide list" was any roster seat by NAME — a team lead read every team's magnets,
    // an office broker every office's. Now the seat's LIST SCOPE (lib/auth/agent-work-oversight.ts
    // resolveAgentWorkListScope): the tenant for a tenant-wide seat; otherwise only magnets owned by agents it oversees
    // (lead_capture_forms.agent_id = agents.id). A refused read refuses (fail closed).
    if (options?.scope !== "mine" && isAdminOrBroker({ user_type: ctx.role })) {
      const listScope = await resolveAgentWorkListScope(createServiceClient() as never, { userId: ctx.userId, brokerageId: bId, userType: ctx.userType })
      if (!listScope.ok) return { success: false as const, error: listScope.error }
      if (listScope.scope.kind === "tenant") return markBrokenCalendars(bId, await listLeadMagnets({ brokerageId: bId }))
      const all = await listLeadMagnets({ brokerageId: bId })
      if (!all.success) return all
      const reach = new Set(listScope.scope.agentIds)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the row shape is listLeadMagnets' own; only agent_id is read
      const magnets = (((all as { magnets?: any[] }).magnets ?? []) as any[]).filter((m) => !!m?.agent_id && reach.has(String(m.agent_id)))
      return markBrokenCalendars(bId, { ...all, magnets, count: magnets.length } as Awaited<ReturnType<typeof listLeadMagnets>>)
    }
    if (!ctx.agentId) {
      return { success: false as const, error: "No agent profile for this user — complete onboarding to use lead magnets." }
    }
    return markBrokenCalendars(bId, await listLeadMagnets({ brokerageId: bId, agentId: ctx.agentId }))
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to list magnets" }
  }
}

export async function createLeadMagnetAction(input: {
  name: string
  magnet_type: string
  description?: string
  thank_you_message?: string
  tcpa_text?: string
  notify_on_submission?: boolean
  /** Wave 141: the tenant's OWN questions, ADDED to the type's canonical fields (never replacing them). */
  extra_fields?: Array<{ label: string; type?: string; required?: boolean; options?: string[] }>
  /** Wave 141: the builder creates a DRAFT (publish is its next step); "live" keeps the old one-shot create. */
  publish_state?: "draft" | "live"
  /** AI landing copy generated in the builder, persisted WITH the row (one write, not a second save). */
  landing?: import("@/lib/marketing/lead-magnet-copy").LandingContent | null
  /** Wave 142 (the Forms Manager merge): who fills a CUSTOM form — buyer / seller / both — so the kernel
   *  stamps the contact type and the welcome / manager handoff fire (FORM_DECLARABLE_CONTACT_TYPES). */
  default_contact_type?: string | null
  /** WAVE 157 (157B, ruling 2): office staff prepare this lead magnet (and its landing page) FOR one agent (users.id). The
   *  agent's live grant is checked here; the magnet is the AGENT's (agent_id + created_by_user_id), always a DRAFT — publishing
   *  stays the agent's (publishLeadMagnetAction) — and it is filed in the studio's delegated queue for approval and history. */
  for_agent_user_id?: string | null
}) {
  try {
    const ctx = await getStaffAgentContext()
    if (input.for_agent_user_id) {
      if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
      const svc = createServiceClient()
      const { resolveAgentMarketingGrant } = await import("@/lib/kernel/approval-authority")
      const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: ctx.brokerageId, staffUserId: ctx.userId, principalUserId: input.for_agent_user_id, op: "prepare", kind: "lead_magnet" })
      if (!g.ok) return { success: false as const, error: `You can't prepare a lead magnet for this agent: ${g.reason}.` }
      const result = await createLeadMagnet({
        title: input.name, magnetType: input.magnet_type as Parameters<typeof createLeadMagnet>[0]["magnetType"], brokerageId: ctx.brokerageId,
        agentId: g.principal.agentId, createdBy: g.principal.userId, description: input.description ?? "", thankYouMessage: input.thank_you_message,
        tcpaDisclosureText: input.tcpa_text, publishState: "draft", landingContent: input.landing ?? null,
        settings: {
          authoring: { by: "human", requested_by: ctx.userId, generated_at: new Date().toISOString(), from_ai_copy: !!input.landing },
          delegation: { grant_id: g.grant.grantId, preparer_user_id: ctx.userId, principal_user_id: g.principal.userId },
        },
      }, { client: svc as never })
      if (!result.success || !result.magnetId) return result
      const { prepareDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
      const queued = await prepareDelegatedAsset(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null }, {
        principalUserId: g.principal.userId, assetType: "template", grantKind: "lead_magnet", assetName: input.name, previewText: input.description ?? null,
        sourceTable: "lead_capture_forms", sourceId: result.magnetId, tags: ["lead_magnet"],
      })
      return { ...result, delegatedAssetId: queued.success ? queued.assetId : null, queueError: queued.success ? null : queued.error }
    }
    if (!ctx.brokerageId || !ctx.agentId) return { success: false as const, error: "Not authenticated" }
    const magnetType = input.magnet_type as Parameters<typeof createLeadMagnet>[0]["magnetType"]
    const declaredContactType = (FORM_DECLARABLE_CONTACT_TYPES as readonly string[]).includes(String(input.default_contact_type ?? "")) ? String(input.default_contact_type) : null
    // The tenant's extra questions ride on top of the canonical identity fields — the same validator the
    // AI draft uses (lib/lead-magnets/ai-draft.ts mergeExtraQuestions), so a typed field and an
    // AI-proposed one obey one rule.
    let fields: LeadMagnetField[] | undefined
    if (Array.isArray(input.extra_fields) && input.extra_fields.length > 0) {
      const { mergeExtraQuestions } = await import("@/lib/lead-magnets/ai-draft")
      fields = mergeExtraQuestions(defaultFieldsForType(magnetType), input.extra_fields)
    }
    const result = await createLeadMagnet({
      title: input.name,
      magnetType,
      brokerageId: ctx.brokerageId,
      agentId: ctx.agentId,
      // ABSORBED from the retired /api/lead-magnets/create route: createdBy lands
      // in lifecycle_events.actor_user_id, which FKs users(id). ctx.agentId is
      // agents.id — a disjoint class — so the audit insert was refused (23503) and
      // the kernel never reads that insert's error. users.id is the correct class.
      createdBy: ctx.userId,
      description: input.description ?? "",
      thankYouMessage: input.thank_you_message,
      tcpaDisclosureText: input.tcpa_text,
      fields,
      publishState: input.publish_state ?? "live",
      landingContent: input.landing ?? null,
      settings: {
        authoring: { by: "human", requested_by: ctx.userId, generated_at: new Date().toISOString(), from_ai_copy: !!input.landing },
        ...(declaredContactType ? { default_contact_type: declaredContactType } : {}),
      },
    })
    // Persist the notification preference into the dedicated `settings` jsonb bag
    // (added in l40-s01) — NOT landing_content, which the AI-landing-copy save
    // overwrites. Non-fatal: the magnet exists regardless of whether it persists.
    // Wave 141: MERGED onto the bag the kernel just wrote (lifecycle / authoring) — a bare
    // `{ settings: { notify_on_submission } }` would have clobbered the draft record.
    if (result.success && result.magnetId && input.notify_on_submission !== undefined) {
      const supabase = createServiceClient()
      const { data: cur, error: curErr } = await supabase
        .from("lead_capture_forms")
        .select("settings")
        .eq("id", result.magnetId)
        .eq("brokerage_id", ctx.brokerageId)
        .maybeSingle()
      if (curErr) console.warn("[lead-magnets] settings read refused before notify save:", curErr.message)
      const { notify_on_submission: _prior, ...rest } = (((cur as { settings?: Record<string, unknown> | null } | null)?.settings ?? {}) as Record<string, unknown>)
      const { error: notifyError } = await supabase
        .from("lead_capture_forms")
        .update({ settings: { notify_on_submission: input.notify_on_submission, ...rest } })
        .eq("brokerage_id", ctx.brokerageId)
        .eq("id", result.magnetId)
      if (notifyError) console.warn("[lead-magnets] notify preference not saved:", notifyError.message)
    }
    return result
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to create magnet" }
  }
}

/**
 * AI CREATES THE ACTUAL DRAFT (wave 141, lane 141E). Concept → a real lead_capture_forms row in DRAFT
 * (lib/lead-magnets/ai-draft.ts draftLeadMagnetFromConcept): entitlement first (mayUseAndAfford
 * "ai.generate"), the routed model lane (feature lead_magnet_draft, booked under this tenant), the
 * Fair-Housing scan, the kernel's create. The human previews / edits it on the Lead Magnets page and
 * publishes — publishLeadMagnetAction is the approval. Tenant + actor from the session.
 */
export async function draftLeadMagnetWithAiAction(input: { concept: string; magnet_type?: string | null; area?: string | null; brand?: string | null; audience?: string | null }) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.agentId) return { success: false as const, error: "Not authenticated" }
    const { draftLeadMagnetFromConcept } = await import("@/lib/lead-magnets/ai-draft")
    const VALID = ["home_valuation", "buyer_guide", "seller_guide", "market_report", "listing_alert", "open_house", "generic_form"] as const
    const magnetType = (VALID as readonly string[]).includes(String(input.magnet_type)) ? (input.magnet_type as (typeof VALID)[number]) : null
    const r = await draftLeadMagnetFromConcept({
      brokerageId: ctx.brokerageId,
      agentId: ctx.agentId,
      createdBy: ctx.userId,
      concept: input.concept,
      magnetType,
      area: input.area ?? null,
      brand: input.brand ?? null,
      audience: input.audience ?? null,
      actor: { userType: ctx.role ?? null },
    })
    if (!r.success) return { success: false as const, error: r.error ?? "The draft was not created." }
    return { success: true as const, magnetId: r.magnetId!, slug: r.slug!, magnetType: r.magnetType!, fromAi: !!r.fromAi, fallbackReason: r.fallbackReason ?? null, fairHousingFlags: r.fairHousing?.flagged ?? [] }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to draft with AI" }
  }
}

/**
 * THE FUNNEL (wave 148, lane 148G — owner ruling 11, contract C21): the creator describes audience, benefit and outcome; the AI
 * proposes and BUILDS the package — landing page in the tenant's site, form (C15 consent + identity + situation + owner), the
 * deliverables of any kind (staged allowed, promised only when ready or truthfully arranged), thank-you, optional steps,
 * follow-up policy, attribution, learning. A DRAFT: publishLeadMagnetAction (C5) runs the C21 publish gate. Tenant, agent and
 * creator come from the SESSION only (CLAUDE.md §4).
 */
/**
 * C30 — THE CREATE BUTTON (owner ruling 9): the AI asks the questions it needs, then builds the WHOLE package — the magnet
 * first, the landing page on the tenant's own website with the situation's qualifying questions, then the funnel + QR. Call
 * it with the answers so far: `needsAnswers` returns the next questions (nothing is written); a complete set builds a DRAFT
 * (a person publishes it). Session-gated: tenant, agent and creator come from getAgentContext — never from the input (§4).
 *
 * EXTENDED, NOT REPLACED (LAW 1 — wave 149, lane 149D): this is the wave-148 "Build the funnel" door (C21), grown into the C30
 * package door — the same ordered build (createMagnetFunnel, now magnet → page → funnel) reached through createLeadMagnetPackage,
 * which first decides the MAGNET and asks what it needs. The wave-148 brief (audience / benefit / outcome) is still accepted:
 * the audience becomes the persona description and the benefit the agent's own topic, so an old caller is asked only what is
 * missing (never a second door).
 */
export async function createMagnetFunnelAction(input: { persona?: string | null; persona_description?: string | null; side?: string | null; area?: string | null; topic_key?: string | null; topic?: string | null; deliverable?: string | null; audience?: string | null; benefit?: string | null; outcome?: string | null } = {}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.agentId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    const s = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null)
    const side = input.side === "buyer" || input.side === "seller" || input.side === "both" ? input.side : null
    const { createLeadMagnetPackage } = await import("@/lib/lead-magnets/lead-magnet-package")
    const r = await createLeadMagnetPackage({
      brokerageId: ctx.brokerageId, agentId: ctx.agentId, createdBy: ctx.userId, origin: "create_button",
      answers: {
        persona: s(input.persona, 60) ?? (s(input.audience) ? "other" : null), persona_description: s(input.persona_description) ?? s(input.audience), side,
        area: s(input.area, 120), topic_key: s(input.topic_key, 160) ?? (s(input.benefit) ? "own" : null), topic: s(input.topic) ?? s(input.benefit), deliverable: s(input.deliverable, 30),
      },
      baseUrl: process.env.NEXT_PUBLIC_APP_URL ?? null, actor: { userType: ctx.role ?? null },
    })
    if (!r.ok && (r.stage === "questions" || r.stage === "magnet")) return { success: false as const, needsAnswers: true as const, questions: r.questions ?? [], error: r.error }
    if (!r.ok) return { success: false as const, error: r.error, stage: r.stage }
    return { success: true as const, package: r.package }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to build the lead-magnet package" }
  }
}

/** CLONE an existing magnet (same tenant) into a new DRAFT with provenance (wave 141). */
export async function cloneLeadMagnetAction(sourceMagnetId: string, title?: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.agentId) return { success: false as const, error: "Not authenticated" }
    const r = await cloneLeadMagnet({ sourceMagnetId, brokerageId: ctx.brokerageId, agentId: ctx.agentId, createdBy: ctx.userId, title })
    if (!r.success || !r.magnetId) return { success: false as const, error: r.error ?? "Clone failed" }
    return { success: true as const, magnetId: r.magnetId, slug: r.slug!, clonedFromId: r.clonedFromId ?? sourceMagnetId }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to clone magnet" }
  }
}

/** The editable record for the draft review (wave 141): tenant-scoped read of one magnet. */
export async function getLeadMagnetDraftAction(magnetId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const supabase = createServiceClient()
    const { data, error } = await supabase
      .from("lead_capture_forms")
      .select("id, name, slug, magnet_type, fields, is_active, thank_you_message, tcpa_disclosure_text, redirect_url, landing_content, settings")
      .eq("id", magnetId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (error) return { success: false as const, error: error.message }
    if (!data) return { success: false as const, error: "Magnet not found" }
    const row = data as { id: string; name: string; slug: string; magnet_type: string | null; fields: LeadMagnetField[] | null; is_active: boolean | null; thank_you_message: string | null; tcpa_disclosure_text: string | null; redirect_url: string | null; landing_content: Record<string, unknown> | null; settings: Record<string, unknown> | null }
    const settings = (row.settings ?? {}) as Record<string, unknown>
    const lifecycle = (settings.lifecycle ?? null) as { state?: string; published_at?: string | null; approved_by?: string | null } | null
    const authoring = (settings.authoring ?? null) as { by?: string; fallback_reason?: string | null; fair_housing_flags?: string[]; concept?: string; kind?: string; fair_housing?: { rewrites?: number; escalated?: boolean; findings?: Array<{ phrase: string; fix: string }> } } | null
    const provenance = (settings.provenance ?? null) as { cloned_from_id?: string; cloned_from_name?: string } | null
    // Wave 145 (owner ruling 19): the book is its own row; this form only DISTRIBUTES it (settings.book_id). Unreadable = unknown stage.
    const { loadDistributedBook } = await import("@/lib/lead-magnets/book-entity")
    const distributed = await loadDistributedBook(supabase as never, ctx.brokerageId, row.id, settings)
    const book = (distributed.book ? { stage: distributed.book.stage } : null) as { stage?: string } | null
    return {
      success: true as const,
      magnet: {
        id: row.id, name: row.name, slug: row.slug, magnetType: row.magnet_type ?? "generic_form",
        // Wave 142: the declared persona (Forms Manager merge), the fair-housing escalation, the book stage.
        defaultContactType: (FORM_DECLARABLE_CONTACT_TYPES as readonly string[]).includes(String(settings.default_contact_type ?? "")) ? String(settings.default_contact_type) : "",
        fairHousing: { rewrites: authoring?.fair_housing?.rewrites ?? 0, escalated: authoring?.fair_housing?.escalated === true, findings: authoring?.fair_housing?.findings ?? [] },
        bookStage: book && typeof book === "object" && typeof book.stage === "string" ? book.stage : null,
        fields: Array.isArray(row.fields) ? row.fields : [],
        isActive: row.is_active === true,
        lifecycleState: (lifecycle?.state === "draft" ? "draft" : "published") as "draft" | "published",
        publishedAt: lifecycle?.published_at ?? null,
        approvedBy: lifecycle?.approved_by ?? null,
        thankYouMessage: row.thank_you_message ?? "",
        tcpaDisclosureText: row.tcpa_disclosure_text ?? "",
        redirectUrl: row.redirect_url ?? "",
        landing: (row.landing_content ?? null) as import("@/lib/marketing/lead-magnet-copy").LandingContent | null,
        authoredBy: authoring?.by === "ai" ? "ai" as const : "human" as const,
        authoringNote: authoring?.fallback_reason ?? null,
        fairHousingFlags: Array.isArray(authoring?.fair_housing_flags) ? authoring!.fair_housing_flags! : [],
        concept: authoring?.concept ?? null,
        clonedFromId: provenance?.cloned_from_id ?? null,
        clonedFromName: provenance?.cloned_from_name ?? null,
      },
    }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to load magnet" }
  }
}

/**
 * PROACTIVE IDEAS (wave 141): the tenant's own evidence → deterministic suggestions, each also recorded
 * on the manager-signal bus (deduped per idea key). Tenant from the session; nothing is created —
 * "Draft this with AI" is the human's next click.
 */
export async function suggestLeadMagnetIdeasAction() {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const { runLeadMagnetSuggestions } = await import("@/lib/lead-magnets/suggestions")
    const r = await runLeadMagnetSuggestions(createServiceClient(), ctx.brokerageId, { publish: true })
    if (!r.ok) return { success: false as const, error: r.error ?? "Suggestions unavailable" }
    return { success: true as const, suggestions: r.suggestions, published: r.published, deduped: r.deduped }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to suggest ideas" }
  }
}

/**
 * Persist the AI-generated landing copy + GEO FAQ + JSON-LD onto a lead magnet so the public
 * /lm/[slug] page can render it for AI-search visibility. Brokerage-scoped (a user can only write
 * to their own brokerage's magnet). Marketing copy only — separate from the kernel-owned portal view.
 */
export async function saveMagnetLandingContentAction(
  magnetId: string,
  landing: import("@/lib/marketing/lead-magnet-copy").LandingContent,
) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    // WAVE 155 (lane 155S3): WHO MAY OVERWRITE A MAGNET'S PUBLIC COPY — the file's own rule (promiseScopeFor, below): the admin
    // roster (isAdminOrBroker) acts brokerage-wide; an agent only on THEIR OWN magnet (lead_capture_forms.agent_id = their
    // agents.id). Before this any seat of the tenant could rewrite any magnet's landing page. A seat with neither is refused.
    // WAVE 159 (lane 159A3): "the admin roster acts brokerage-wide" was a seat NAME — a team lead rewrote another team's
    // public landing copy. Now the magnet's owner (read in the session tenant) is asked of the ONE reach rule
    // (lib/auth/agent-work-oversight.ts assertOverseesAgentWork): own magnet, led teams, office scope; a magnet with no agent
    // only a tenant-wide seat. The compliance officer's tenant-wide reach is READ-ONLY (Q33), so it never writes here.
    const supabase = createServiceClient()
    const { data: magnet, error: magnetErr } = await supabase.from("lead_capture_forms").select("id, agent_id").eq("id", magnetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (magnetErr) return { success: false as const, error: "That lead magnet could not be read, so nothing was saved." }
    if (!magnet) return { success: false as const, error: "Lead magnet not found, or not yours to edit" }
    if (ctx.userType === "compliance_officer") return { success: false as const, error: "Forbidden — compliance review is read-only" }
    const reach = await assertOverseesAgentWork(supabase as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: (magnet as { agent_id?: string | null }).agent_id ?? null }, "lead magnet")
    if (!reach.ok) return { success: false as const, error: `Forbidden — ${reach.error}` }
    return await withSessionReceipt({ userId: ctx.userId, brokerageId: ctx.brokerageId }, "marketing.lead_magnet_landing.save", { type: "lead_capture_form", id: magnetId }, "LOW_RISK_WRITE", { fields: Object.keys((landing ?? {}) as object) }, async () => {
    const write = supabase
      .from("lead_capture_forms")
      .update({ landing_content: landing })
      .eq("id", magnetId)
      .eq("brokerage_id", ctx.brokerageId)
    // COUNTED (CLAUDE.md §3): an update that matched nothing — another tenant's magnet, another agent's, a wrong id — is a
    // FAILURE for both callers (the draft review and the playbook runner), never a quiet "saved".
    const { data: saved, error } = await write.select("id")
    if (error) return { success: false as const, error: error.message }
    if ((saved ?? []).length === 0) return { success: false as const, error: "Lead magnet not found, or not yours to edit" }
    return { success: true as const }
    }, refusedResult)
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to save landing content" }
  }
}

// Delegates to kernel publishLeadMagnet which reads/writes lead_capture_forms
export async function publishLeadMagnetAction(
  magnetId: string,
  // ABSORBED from the retired /api/lead-magnets/[magnetId]/publish route, which
  // took the channel list from its body. Hard-coding ["landing_page"] here made
  // the kernel's `qr_code` branch unreachable from the product. Default keeps the
  // previous behaviour for the existing caller (MagnetBuilder).
  channels: Array<"qr_code" | "email" | "landing_page" | "social"> = ["landing_page"],
) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.agentId) return { success: false as const, error: "Not authenticated" }
    if (!channels?.length) return { success: false as const, error: "At least one channel required" }
    // 159F5 (R2D-07): the publisher is recorded as the page's approver — only someone with reach over the magnet's agent may be.
    const reach = await magnetWriteReach(magnetId, "published")
    if (!reach.ok) return { success: false as const, error: reach.error }
    const published = await publishLeadMagnet({
      magnetId,
      brokerageId: ctx.brokerageId,
      channels,
      // ABSORBED: actor_user_id FKs users(id) — see createLeadMagnetAction above.
      actorUserId: ctx.userId,
      // ABSORBED: the retired route derived the origin from the request headers.
      // `process.env.NEXT_PUBLIC_APP_URL ?? ""` alone meant that on any deploy
      // without that env var the kernel refused with "Missing required fields:
      // … baseUrl" — a publish that fails for a reason no user can act on.
      baseUrl: process.env.NEXT_PUBLIC_APP_URL || (await requestOrigin()),
    })
    // OMNIPRESENCE (wave 142, lane 142E; owner: "any lead attraction systems should include the omnipresence
    // philosophy"): a magnet approved for social / email is PROPOSED as one omnipresence_topic_fanout action
    // (lib/agents/marketing-agent-actions.ts — newsletter + blog + social through each channel's own staging
    // and gates) on the marketing-actions approval surface. Proposed, never auto-sent: the human who approved
    // the page approves its distribution with one more click. Best-effort; the publish already landed.
    const fanoutChannels = [...(channels.includes("social") ? ["social", "blog"] : []), ...(channels.includes("email") ? ["newsletter"] : [])]
    if (published.success && fanoutChannels.length > 0) {
      try {
        const { recordProposedActions } = await import("@/lib/agents/marketing-agent-actions")
        await recordProposedActions({
          brokerageId: ctx.brokerageId,
          managedAgentSessionId: null,
          actions: [{
            action_type: "omnipresence_topic_fanout",
            action_input: { lead_magnet_id: magnetId, channels: fanoutChannels },
            rationale: `The lead magnet was approved and published with ${channels.join(", ")} — fan its page out across ${fanoutChannels.join(", ")} so every channel points at the capture page.`,
          }],
        })
      } catch (e) {
        console.warn("[lead-magnets] omnipresence proposal not recorded:", (e as Error)?.message ?? String(e))
      }
    }
    return published
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to publish" }
  }
}

// ── THE BOOK (wave 142, lane 142E) — lib/lead-magnets/book-creator.ts on the booklet / PDF / delivery survivors ──

/** Concept + audience → a DRAFT lead magnet carrying a NEW book project (stage research). Tenant + actor from the session. */
export async function startBookProjectAction(input: { concept: string; audience: "buyer" | "seller"; area?: string | null; brand?: string | null; context?: "lead_magnet" | "tenant_kdp" | "platform_kdp" | null }) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.agentId) return { success: false as const, error: "Not authenticated" }
    // The SESSION user's platform role (wave 144 — lane 144H Outside-lane 2), read off their own users row — never a
    // parameter. Under impersonation ctx.userId is the tenant user, so the grant never exceeds the account. An unreadable
    // row is read as no platform role (the less-privileged answer).
    const { data: me } = await createServiceClient().from("users").select("platform_role").eq("id", ctx.userId).maybeSingle()
    const platformRole = ((me as { platform_role?: string | null } | null)?.platform_role ?? null) || null
    const { startBookProject } = await import("@/lib/lead-magnets/book-creator")
    // context: the lib validates it and refuses a context this tenant may not use (platform_kdp is the house tenant's only).
    // The lead-magnet BUILDER starts a book that is DISTRIBUTED as a lead magnet (wave 145 — the book is its own entity; the
    // draft capture form this door opens points at it).
    const r = await startBookProject({ brokerageId: ctx.brokerageId, agentId: ctx.agentId, createdBy: ctx.userId, concept: input.concept, audience: input.audience, area: input.area ?? null, brand: input.brand ?? null, context: input.context ?? null, actor: { userType: ctx.role ?? null, platformRole }, distributeAsLeadMagnet: true })
    if (!r.success || !r.magnetId) return { success: false as const, error: r.error ?? "The book project was not created." }
    return { success: true as const, magnetId: r.magnetId, slug: r.slug ?? "", title: r.title ?? "" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to start the book" }
  }
}

/** Run the book's NEXT stage (research → outline → chapters → fact check → edit → layout → ready). The review surface auto-continues until done. */
export async function advanceBookProjectAction(magnetId: string) {
  try {
    const reach = await magnetWriteReach(magnetId, "advanced")
    if (!reach.ok) return { success: false as const, stage: null, error: reach.error }
    const ctx = reach.ctx
    const { advanceBookProject } = await import("@/lib/lead-magnets/book-creator")
    const r = await advanceBookProject({ brokerageId: ctx.brokerageId, magnetId, actorUserId: ctx.userId, actor: { userType: ctx.role ?? null } })
    if (!r.success) return { success: false as const, stage: r.stage ?? null, error: r.error ?? "The stage did not land." }
    return { success: true as const, stage: r.stage!, done: !!r.done, note: r.note ?? "", book: bookSummaryOf(r.project ?? null) }
  } catch (err: any) {
    return { success: false as const, stage: null, error: err?.message ?? "Failed to advance the book" }
  }
}

/** The book a magnet distributes (tenant-scoped read of the BOOK's own row — wave 145) — what the review surface renders. */
export async function getBookProjectAction(magnetId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const supabase = createServiceClient()
    const { loadProject } = await import("@/lib/lead-magnets/book-creator")
    const loaded = await loadProject(supabase as never, ctx.brokerageId, { magnetId })
    if (!loaded.ok) return { success: false as const, error: loaded.error }
    const project = loaded.project
    return { success: true as const, book: bookSummaryOf(project), ref: leadMagnetBookRefOf({ book: project }) }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to load the book" }
  }
}

/** The reviewer's OWN rewrite of a chapter (an escalated one, or any): re-scanned for fair housing, saved, and a finished book goes back to layout for a fresh PDF. */
export async function reviseBookChapterAction(magnetId: string, chapter: number, body: string) {
  try {
    const reach = await magnetWriteReach(magnetId, "revised")
    if (!reach.ok) return { success: false as const, stage: null, error: reach.error }
    const ctx = reach.ctx
    const { reviseBookChapter } = await import("@/lib/lead-magnets/book-creator")
    const r = await reviseBookChapter({ brokerageId: ctx.brokerageId, magnetId, chapter, body, actorUserId: ctx.userId })
    if (!r.success) return { success: false as const, stage: r.stage ?? null, error: r.error ?? "The revision was not saved." }
    return { success: true as const, stage: r.stage!, done: !!r.done, note: r.note ?? "", book: bookSummaryOf(r.project ?? null) }
  } catch (err: any) {
    return { success: false as const, stage: null, error: err?.message ?? "Failed to revise the chapter" }
  }
}

// ── THE KDP PACKAGE (wave 143, lane 143F) — lib/lead-magnets/book-publishing-produce.ts ──
// KDP has no publishing API: the platform builds + evidences the package; a person uploads it in their own KDP account.

type KdpSummary = {
  title: string; subtitle: string | null; builtAt: string; words: number; coverArt: "image_rail" | "typographic_only"
  keywords: string[]; categorySuggestions: string[]; descriptionHtml: string
  aiDisclosure: { text: string; images: string; explanation: string }
  attestations: Array<{ id: string; text: string }>
  paperback: { estimatedPages: number; insideMarginIn: number | null; blockers: string[] }
  warnings: string[]; approval: { by: string; at: string } | null
  // wave 144 (lane 144H Outside-lane 1): the package's publication context and the brand state its cover carries
  publication: import("@/lib/lead-magnets/book-publishing-produce").KdpPackageRecord["publication"] | null
  brand: import("@/lib/lead-magnets/book-publishing-produce").KdpPackageRecord["brand"] | null
}

function kdpSummaryOf(r: import("@/lib/lead-magnets/book-publishing-produce").KdpPackageRecord): KdpSummary {
  return {
    title: r.metadata.title, subtitle: r.metadata.subtitle, builtAt: r.built_at, words: r.words, coverArt: r.cover_art,
    keywords: r.metadata.keywords, categorySuggestions: r.metadata.categorySuggestions, descriptionHtml: r.metadata.descriptionHtml,
    aiDisclosure: { text: r.rights.aiDisclosure.text, images: r.rights.aiDisclosure.images, explanation: r.rights.aiDisclosure.explanation },
    attestations: r.rights.attestations.map((a) => ({ id: a.id, text: a.text })),
    paperback: { estimatedPages: r.paperback.estimatedPages, insideMarginIn: r.paperback.insideMarginIn, blockers: r.paperback.blockers },
    warnings: r.warnings, approval: r.approval ? { by: r.approval.by, at: r.approval.at } : null,
    publication: r.publication ?? null, brand: r.brand ?? null,
  }
}

/** The recorded KDP package of a book (tenant-pinned), or null when none was built. */
export async function getKdpPackageAction(magnetId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const supabase = createServiceClient()
    // Wave 145: the package lives on the BOOK's own row (book_projects.publishing), found through the magnet that distributes it.
    const { loadProject } = await import("@/lib/lead-magnets/book-creator")
    const loaded = await loadProject(supabase as never, ctx.brokerageId, { magnetId })
    if (!loaded.ok) return { success: false as const, error: loaded.error }
    const { kdpPackageOf } = await import("@/lib/lead-magnets/book-publishing-produce")
    const pkg = kdpPackageOf(loaded.row.publishing)
    return { success: true as const, kdp: pkg ? kdpSummaryOf(pkg) : null }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to load the KDP package" }
  }
}

/** Build (or rebuild) the KDP package of a FINISHED book. Names every blocker it refuses on. */
export async function buildKdpPackageAction(magnetId: string) {
  try {
    const reach = await magnetWriteReach(magnetId, "built")
    if (!reach.ok) return { success: false as const, error: reach.error }
    const ctx = reach.ctx
    const origin = process.env.NEXT_PUBLIC_APP_URL || (await requestOrigin())
    const slug = reach.magnet.slug
    const { buildKdpPackage } = await import("@/lib/lead-magnets/book-publishing-produce")
    const r = await buildKdpPackage({ brokerageId: ctx.brokerageId, magnetId, actorUserId: ctx.userId, landingUrl: origin && slug ? `${origin}/lm/${slug}` : null })
    if (!r.ok) {
      const b = r.blockers
      return {
        success: false as const, error: r.error,
        blockers: b ? [
          ...(b.claims ?? []).map((c) => `${c.where}: "${c.phrase}" — ${c.rule}`),
          ...(b.fairHousing ?? []).map((f) => `fair housing: ${f}`),
          ...(b.metadata ?? []).map((m) => `${m.field}: ${m.problem}`),
          ...(b.cover ?? []).map((c) => `cover: ${c}`),
          // the humanized review after the draft (owner ruling 15): each chapter still carrying machine-written tells
          ...(b.humanize ?? []).map((h) => `humanized review: chapter ${h.chapter} ("${h.phrases.join('", "')}")`),
        ] : [],
      }
    }
    return { success: true as const, kdp: kdpSummaryOf(r.record) }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to build the KDP package" }
  }
}

/** The human's approval of the package: every attestation, by id. The session user is recorded as the approver. */
export async function approveKdpPackageAction(magnetId: string, attested: string[]) {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false as const, error: machine } } // a machine never approves (MN2 P2-3)
  try {
    if (!Array.isArray(attested)) return { success: false as const, error: "Attestations required" }
    // 159F5 (R2D-07): the attester is recorded as the package's approver — only someone with reach over the book's agent may be.
    const reach = await magnetWriteReach(magnetId, "approved")
    if (!reach.ok) return { success: false as const, error: reach.error }
    const ctx = reach.ctx
    const { approveKdpPackage } = await import("@/lib/lead-magnets/book-publishing-produce")
    const r = await approveKdpPackage({ brokerageId: ctx.brokerageId, magnetId, actorUserId: ctx.userId, attested: attested.filter((x) => typeof x === "string") })
    return r.ok ? { success: true as const, kdp: kdpSummaryOf(r.record) } : { success: false as const, error: r.error }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to approve the KDP package" }
  }
}

/** Fresh signed links for the EPUB and cover (the bucket is private). */
export async function getKdpDownloadsAction(magnetId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const { kdpPackageDownloads } = await import("@/lib/lead-magnets/book-publishing-produce")
    const r = await kdpPackageDownloads({ brokerageId: ctx.brokerageId, magnetId })
    return r.ok ? { success: true as const, epubUrl: r.epubUrl, coverUrl: r.coverUrl } : { success: false as const, error: r.error }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to link the KDP files" }
  }
}

/** The review surface's view of a project — never the whole manuscript on every poll (an ESCALATED chapter carries its body, so the human can rewrite it). Not exported ("use server"). */
function bookSummaryOf(p: import("@/lib/lead-magnets/book-creator").BookProject | null) {
  if (!p) return null
  return {
    stage: p.stage, title: p.title, subtitle: p.subtitle, tagline: p.tagline, audience: p.audience,
    outline: (p.outline ?? []).map((o) => o.heading),
    // aiTells (wave 144 — lane 144H Outside-lane 3): the machine-written tells the edit pass found — the HUMANIZED REVIEW
    // (owner ruling 15) is open on that chapter until a person revises it; the body is carried so they can.
    chapters: p.chapters.map((c, i) => {
      const aiTells = c.edited?.ai_tells ?? []
      return { n: i + 1, heading: c.heading, words: c.words, edited: !!c.edited, escalated: !!c.edited?.escalated, findings: c.edited?.findings ?? [], aiTells, humanRevised: !!c.edited?.human_revised_at, preview: c.body.slice(0, 280), body: c.edited?.escalated || aiTells.length > 0 ? c.body : null }
    }),
    // WHY THIS TOPIC (owner ruling 15): the demand evidence the research pass recorded (null before research ran)
    evidence: p.research?.evidence ? {
      verdict: p.research.evidence.verdict, reasons: p.research.evidence.reasons, audienceProblem: p.research.evidence.audience_problem,
      gaps: p.research.evidence.gaps.slice(0, 6), positioningResearched: p.research.evidence.positioning.researched, positioningNote: p.research.evidence.positioning.note,
      competitorTitles: p.research.evidence.positioning.competitor_titles.slice(0, 6), conversion: p.research.evidence.conversion,
    } : null,
    factFindings: p.fact_check?.findings.length ?? 0,
    needsHumanReview: p.needs_human_review ?? [],
    pdfUrl: p.pdf_url, documentId: p.document_id, pageCount: p.page_count,
    cost: p.cost, log: p.log.slice(-8), updatedAt: p.updated_at,
  }
}

/** Same-origin base url from the incoming request — ABSORBED from the retired
 *  publish route. Not exported: this file is "use server", where every export is
 *  a public HTTP endpoint (CLAUDE.md §4). */
async function requestOrigin(): Promise<string> {
  try {
    const h = await headers()
    const host = h.get("host") ?? ""
    if (!host) return ""
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")
    return `${proto}://${host}`
  } catch {
    return ""
  }
}

// Writes to lead_capture_forms (canonical table used by kernel)
export async function updateMagnetSettingsAction(magnetId: string, settings: Record<string, unknown>, isActive?: boolean) {
  try {
    const supabase = createServiceClient()
    const reach = await magnetWriteReach(magnetId, "changed")
    if (!reach.ok) return { success: false as const, error: reach.error }
    const ctx = reach.ctx
    // Map known setting keys to REAL lead_capture_forms columns — there is no `settings` column, so the
    // old `{ settings }` write silently errored (every settings update failed). isActive may arrive as
    // the 3rd arg OR inside the settings bag (the MagnetLibrary toggle passes { isActive }).
    const s = (settings ?? {}) as Record<string, unknown>
    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof s.name === "string") updatePayload.name = s.name
    if (typeof s.thankYouMessage === "string") updatePayload.thank_you_message = s.thankYouMessage
    // 159F5 (R2D-07): the page sends a visitor here after they submit — same-origin public pages or the tenant's verified domain
    // only (an empty value clears it). It used to take any address: an open redirect wearing the brokerage's page.
    if (typeof s.redirectUrl === "string") {
      if (!s.redirectUrl.trim()) updatePayload.redirect_url = null
      else {
        const dest = await magnetDestinationVerdict(ctx.brokerageId, s.redirectUrl, null)
        if (!dest.ok) return { success: false as const, error: `The redirect was not saved — ${dest.error}` }
        updatePayload.redirect_url = dest.url
      }
    }
    if (typeof s.tcpaDisclosureText === "string") updatePayload.tcpa_disclosure_text = s.tcpaDisclosureText
    // Merged from the deleted kernel command updateMagnetSettings (lib/kernel/lead-magnets.ts):
    // the capture-form FIELD LIST is a legitimate setting too.
    if (Array.isArray(s.fields)) updatePayload.fields = s.fields
    const active = isActive !== undefined ? isActive : (typeof s.isActive === "boolean" ? s.isActive : undefined)
    if (active !== undefined) updatePayload.is_active = active
    // Wave 142 (the Forms Manager merge): the declared persona lives in the settings bag — MERGED onto what the
    // row holds (lifecycle / authoring / book), never a clobbering write; "" clears it.
    if (typeof s.defaultContactType === "string") {
      const { data: cur, error: curErr } = await supabase.from("lead_capture_forms").select("settings").eq("id", magnetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (curErr) return { success: false as const, error: `settings unreadable: ${curErr.message}` }
      const { default_contact_type: _prior, ...rest } = (((cur as { settings?: Record<string, unknown> | null } | null)?.settings ?? {}) as Record<string, unknown>)
      const v = s.defaultContactType.trim().toLowerCase()
      updatePayload.settings = (FORM_DECLARABLE_CONTACT_TYPES as readonly string[]).includes(v) ? { ...rest, default_contact_type: v } : rest
    }
    if (Object.keys(updatePayload).length === 1) return { success: false as const, error: "No recognized settings to update" }
    // WAVE 147 (lane 147E — owner ruling 5 / C11). Turning a page ON here is only a RESUME of a page a person already published:
    // a never-published draft goes live only through the publish door (fair-housing scan, version check, C5 approver, ledger) —
    // this action used to activate a draft past all of them — and a resumed page must still have its delivery asset READY.
    if (updatePayload.is_active === true) {
      const { data: cur, error: curErr } = await supabase.from("lead_capture_forms").select("id, name, slug, agent_id, magnet_type, settings, fields").eq("id", magnetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (curErr) return { success: false as const, error: `lead magnet unreadable: ${curErr.message}` }
      if (!cur) return { success: false as const, error: "Lead magnet not found in this brokerage" }
      const row = cur as { name: string | null; slug: string; agent_id: string | null; magnet_type: string | null; settings: Record<string, unknown> | null }
      const state = ((row.settings ?? {}) as { lifecycle?: { state?: string } }).lifecycle?.state
      if (state !== "published") return { success: false as const, error: "This page has never been published — publish it (the review and approval door) instead of switching it on." }
      const { ensureDeliverableForPublish, deliverableSpecFor } = await import("@/lib/lead-magnets/deliverable-asset")
      // The owner's calendar rule (OI-W160-5): a home-value page is not resumed without the agent's readable calendar.
      const { homeValueCalendarGate, asksForAnAddress } = await import("@/lib/home-value/calendar-gate")
      if (row.magnet_type === "home_valuation" || (row.magnet_type === "generic_form" && asksForAnAddress((cur as { fields?: unknown }).fields)) || deliverableSpecFor((row.magnet_type ?? "generic_form") as Parameters<typeof deliverableSpecFor>[0], row.settings)?.kind === "valuation") {
        const cal = await homeValueCalendarGate(createServiceClient(), { brokerageId: ctx.brokerageId, agentId: row.agent_id })
        if (!cal.ok) return { success: false as const, error: cal.error }
      }
      const gate = await ensureDeliverableForPublish(supabase as never, { brokerageId: ctx.brokerageId, formId: magnetId, magnetType: row.magnet_type ?? "generic_form", title: row.name ?? row.slug, agentId: row.agent_id, settings: row.settings, actorUserId: ctx.userId ?? null })
      if (!gate.ok) return { success: false as const, error: `Not resumed — the asset this page promises is not ready: ${gate.error}` }
    }
    const { data: changed, error } = await supabase
      .from("lead_capture_forms")
      .update(updatePayload)
      .eq("id", magnetId)
      .eq("brokerage_id", ctx.brokerageId)
      .select("id")
    if (error) return { success: false as const, error: error.message }
    // COUNTED (CLAUDE.md §3, 159F5): an update that matched nothing resolves exactly like one that landed.
    if (((changed ?? []) as unknown[]).length === 0) return { success: false as const, error: "Lead magnet not found in your brokerage — nothing was changed." }
    // Audit trail (merged from the kernel command): who changed which settings.
    // Best-effort — the settings write above already succeeded.
    const kernelEmit = await import("@/lib/kernel/emit")
    const { error: auditError } = kernelEmit.asWriteResult(await kernelEmit.emitKernelEvent({
      entityType: "lead_capture_form",
      entityId: magnetId,
      event: "lead_magnet_updated",
      actorUserId: ctx.userId ?? null,
      brokerageId: ctx.brokerageId,
      metadata: { updatedFields: Object.keys(updatePayload).filter((k) => k !== "updated_at") },
    }))
    if (auditError) console.warn("[lead-magnets] settings updated but audit event refused:", auditError.message)
    return { success: true as const }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to update settings" }
  }
}

export async function getMagnetPerformanceAction(magnetId: string) {
  try {
    const supabase = createServiceClient()
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    // Verify the form belongs to this brokerage before reading submissions
    const { data: form } = await supabase
      .from("lead_capture_forms")
      .select("id")
      .eq("id", magnetId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (!form) return { success: false as const, error: "Magnet not found" }
    const { data, error } = await supabase
      .from("form_submissions")
      .select("*")
      .eq("form_id", magnetId)
      .eq("brokerage_id", ctx.brokerageId)
    if (error) return { success: false as const, error: error.message }

    // ABSORBED from the retired /api/lead-magnets/performance route: the real
    // metrics. This action used to return raw submission rows only, and
    // PerformanceDashboard then INVENTED the rest of the panel from them —
    // totalViews = submissions.length, conversionRate = 1 whenever a single
    // submission existed, totalQrScans = 0 always. The kernel command counts
    // lead_magnet_view and lead_magnet_qr_scan off lifecycle_events, so the
    // numbers are the ledger's rather than the component's.
    const perf = await getMagnetPerformance({ magnetId, brokerageId: ctx.brokerageId })

    return {
      success: true as const,
      submissions: data ?? [],
      total: data?.length ?? 0,
      performance: perf.success ? perf.performance : undefined,
    }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to get performance" }
  }
}

/**
 * generateQRCodeAction — the session gate in front of the ONE lead-magnet QR minter.
 *
 * MERGED-THEN-DELETED: this action's own `qr_codes` insert is gone. It was the third of three
 * lead-magnet minters, each with a different dedupe key — this one had NO dedupe at all and a
 * random slug, so every click of "Generate Tracked QR Code" minted another code and the magnet's
 * scans split across them. The write now goes through lib/kernel/lead-magnets.ts:generateQRCode →
 * lib/marketing/tracked-qr.ts:mintTrackedQr, deduped on `lead_magnet:<magnetId>`.
 *
 * WHAT THIS PATH CONTRIBUTED AND KEPT (merged onto the survivor before it died):
 *   • purpose 'lead_magnet' — every reader of a lead-magnet QR filters on it; writing "general"
 *     meant a freshly generated QR was never found again (the tab kept offering "Generate", the
 *     library never showed a scan count).
 *   • destination_type 'landing_page' — neither of the other two set it.
 *   • the agents.id stamp: qr_codes.agent_id FKs agents(id); ctx.agentId is that PK, and a users
 *     id in that column is a refused insert.
 *
 * It also now returns the rendered PNG so the UI stops fetching it from api.qrserver.com.
 *
 * THE FOURTH DOOR IS GONE TOO (wave H5). `POST /api/lead-magnets/qr/[magnetId]`
 * reached the SAME generateQRCode with the same four arguments, but took
 * `brokerageId` and `agentId` from the REQUEST BODY and handed them to the
 * service-client minter behind nothing but "some user is signed in" — the
 * body-supplied-tenant IDOR shape CLAUDE.md §4 names. It is deleted; the
 * tombstone with the full reasoning is at
 * app/api/lead-magnets/qr/[magnetId]/route.ts. THIS action is the survivor: the
 * tenant comes from getAgentContext() and the magnet is re-read scoped by
 * brokerage_id before anything is minted.
 */
export async function generateQRCodeAction(input: { magnetId: string; url: string }) {
  try {
    // Verify the form belongs to this brokerage before creating a QR code for it.
    // GATE-THEN-SERVICE: the minter writes with the service client, so this check is the only gate.
    // 159F5 (R2D-07): the gate is now the magnet's WORK reach (magnetWriteReach — tenant-pinned read, compliance read-only, the
    // one oversight rule), and the code's target is a same-origin public page or the tenant's verified domain — never any URL.
    const reach = await magnetWriteReach(input?.magnetId, "minted")
    if (!reach.ok) return { success: false as const, error: reach.error }
    const ctx = reach.ctx
    const brokerageId = ctx.brokerageId
    const dest = await magnetDestinationVerdict(brokerageId, String(input?.url ?? ""), null)
    if (!dest.ok) return { success: false as const, error: `No QR code was made — ${dest.error}` }
    return await withSessionReceipt({ userId: ctx.userId, brokerageId }, "marketing.lead_magnet_qr.mint", { type: "lead_capture_form", id: input.magnetId }, "LOW_RISK_WRITE", { agent_id: ctx.agentId ?? null }, async () => {

    const { generateQRCode } = await import("@/lib/kernel/lead-magnets")
    const result = await generateQRCode({
      magnetId: input.magnetId,
      brokerageId,
      agentId: ctx.agentId ?? null,
      label: `Lead Magnet QR: ${input.magnetId}`,
      targetUrl: dest.url,
    })
    if (!result.success) return { success: false as const, error: result.error ?? "Failed to generate QR" }

    return {
      success: true as const,
      qrCode: {
        id: result.qrCodeId!,
        slug: result.slug!,
        target_url: result.targetUrl!,
        scan_url: result.scanUrl!,
        image_url: result.qrImageUrl!,
      },
    }
    }, refusedResult)
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to generate QR" }
  }
}

// TOMBSTONE (wave 144, lane 144I — the 43 duplicate action names, triaged). A wrapper
// `captureFormSubmissionAction(...args)` stood here (re-exports are illegal in "use server" files, so it
// wrapped) — a second public door to the same capture, imported by nothing. SURVIVOR:
// app/actions/lead-magnet-capture.ts captureFormSubmissionAction — the public capture every form imports, which
// runs the full kernel flow (lib/kernel/lead-magnets.ts captureFormSubmission; scripts/lead-magnet-flow-simulator.ts).

// ─── PROMISED DELIVERABLES (wave 146, lane 146F — owner ruling 10, contract C4) ──────────────────────────────────────
// The Promises panel's doors onto lib/lead-magnets/promised-deliverables.ts. Tenant from the SESSION only. The admin roster
// (isAdminOrBroker) sees and acts on the brokerage's promises; an agent only on the promises of THEIR OWN magnets
// (lead_capture_forms.agent_id = their agents.id). Every door re-reads the promise in the session tenant before acting.

/** The promise's magnet, read in the session tenant, and whether this session may act on it. */
async function promiseScopeFor(promiseId: string): Promise<{ ok: true; brokerageId: string; userId: string } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.brokerageId || !ctx.userId) return { ok: false, error: "Not authenticated" }
  const svc = createServiceClient()
  const { data, error } = await svc.from("lead_magnet_promises").select("id, form_id").eq("id", promiseId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `promise unreadable: ${error.message}` }
  if (!data) return { ok: false, error: "Not found" }
  // WAVE 159 (lane 159A3): the roster acted on EVERY promise of the tenant by seat name. Now the promise's magnet owner is
  // asked of the ONE reach rule (assertOverseesAgentWork): own magnet, led teams, office scope; a promise with no magnet,
  // or a magnet with no agent, only a tenant-wide seat. The compliance officer's reach is read-only (Q33): no retry/attest.
  if (ctx.userType === "compliance_officer") return { ok: false, error: "Forbidden — compliance review is read-only" }
  const formId = (data as { form_id: string | null }).form_id
  let ownerAgentId: string | null = null
  if (formId) {
    const { data: form, error: formErr } = await svc.from("lead_capture_forms").select("agent_id").eq("id", formId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (formErr) return { ok: false, error: `magnet unreadable: ${formErr.message}` }
    ownerAgentId = (form as { agent_id?: string | null } | null)?.agent_id ?? null
  }
  const reach = await assertOverseesAgentWork(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: ownerAgentId }, "lead magnet promise")
  if (!reach.ok) return { ok: false, error: "Forbidden" }
  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId }
}

/** Every promise of the session tenant (or the agent's own magnets) that is NOT delivered — overdue first. */
export async function listUndeliveredPromisesAction() {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const svc = createServiceClient()
    const { undeliveredPromisesFor } = await import("@/lib/lead-magnets/promised-deliverables")
    const res = await undeliveredPromisesFor(svc, { brokerageId: ctx.brokerageId })
    if (res.error) return { success: false as const, error: res.error }
    let promises = res.promises
    // WAVE 159 (lane 159A3): the seat's LIST SCOPE (resolveAgentWorkListScope), not "roster = the brokerage": a tenant-wide
    // seat sees every promise; any other seat the promises of magnets owned by agents it oversees (own, led teams, office).
    const listScope = await resolveAgentWorkListScope(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
    if (!listScope.ok) return { success: false as const, error: listScope.error }
    if (listScope.scope.kind !== "tenant") {
      if (listScope.scope.agentIds.length === 0) return { success: true as const, promises: [] }
      const { data: mine, error: mineErr } = await svc.from("lead_capture_forms").select("id").eq("brokerage_id", ctx.brokerageId).in("agent_id", listScope.scope.agentIds)
      if (mineErr) return { success: false as const, error: `magnets unreadable: ${mineErr.message}` }
      const own = new Set(((mine ?? []) as Array<{ id: string }>).map((m) => m.id))
      promises = promises.filter((p) => p.formId !== null && own.has(p.formId))
    }
    return { success: true as const, promises }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to list promises" }
  }
}

/** Try ONE promise now (the same governed delivery the capture and the sweep run; idempotent). */
export async function retryPromisedDeliveryAction(promiseId: string) {
  try {
    const scope = await promiseScopeFor(promiseId)
    if (!scope.ok) return { success: false as const, error: scope.error }
    const { deliverPromised } = await import("@/lib/lead-magnets/promised-deliverables")
    const r = await deliverPromised(createServiceClient(), { brokerageId: scope.brokerageId, promiseId })
    if (!r.ok) return { success: false as const, error: r.error }
    return { success: true as const, status: r.status, detail: r.status === "delivered" ? `delivered via ${r.via}` : r.reason }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to deliver" }
  }
}

/** A person delivered the promised asset themselves — recorded ONLY with the document (this contact's, this tenant's). */
export async function attestPromiseDeliveredAction(promiseId: string, documentId: string) {
  try {
    const scope = await promiseScopeFor(promiseId)
    if (!scope.ok) return { success: false as const, error: scope.error }
    return await withSessionReceipt({ userId: scope.userId, brokerageId: scope.brokerageId }, "marketing.lead_magnet_promise.attest", { type: "lead_magnet_promise", id: promiseId }, "LOW_RISK_WRITE", { document_id: documentId }, async () => {
    const { attestPromiseDelivered } = await import("@/lib/lead-magnets/promised-deliverables")
    const r = await attestPromiseDelivered(createServiceClient(), { brokerageId: scope.brokerageId, promiseId, actorUserId: scope.userId, documentId })
    if (!r.ok) return { success: false as const, error: r.error }
    return { success: true as const, reused: r.reused }
    }, refusedResult)
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to record the delivery" }
  }
}
