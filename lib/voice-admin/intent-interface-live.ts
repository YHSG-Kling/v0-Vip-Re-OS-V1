// lib/voice-admin/intent-interface-live.ts
// ─────────────────────────────────────────────────────────────────────────────
// C17, the LIVE half (wave 148, lane 148D): interpretIntentLive (operability + the ONE expert-prompted
// model assist) and executeIntent (the six domain routes onto EXISTING capabilities, the kernel lane onto
// planVoiceCommand, every legacy surface handed back to its own door). The pure contract — the catalog,
// the rules, authority, the plan and the prompt — is lib/voice-admin/intent-interface.ts.
//
// RAILS, IN ORDER (Law 4 — AI manager → tool → authority → policy → capability → domain service):
//   · the tenant and the actor come from the caller's SESSION (the door), never a body (CLAUDE.md §4);
//   · authority (checkIntentAuthority) is decided BEFORE anything is read for the request;
//   · a missing required field is ASKED (status needs_info) — never guessed, never defaulted;
//   · a mutating route runs only on a CONFIRMED turn (status needs_confirmation until then);
//   · every consequential execution runs under withActionLedger (Law 5) with a domain.entity.action name;
//   · drafts land in the existing approval queues — the tenant's approver approves publication;
//   · every read reads its { error } and fails closed (CLAUDE.md §3) — "I couldn't read" is never "nothing".
// The model is asked ONLY when the rules heard no route or two routes tie, booked to the session tenant
// (generateObjectRouted feature intent_classification), and its answer is re-checked here.

import "server-only"
import { z } from "zod"
import { createServiceClient } from "@/lib/supabase/service"
import type { AppCapability } from "@/lib/agentic-os/app-capability-registry"
import { APP_CAPABILITY_REGISTRY } from "@/lib/agentic-os/app-capability-registry"
import {
  interpretIntent, intentCatalogue, intentRoute, intentSystemPrompt, actorRole, matchRoutes, checkIntentAuthority,
  recheckModelPick, interestStem, criteriaMentions, isCreationRoute, composeCreationDraft, applyDraftEdits, draftValue,
  type InterpretIntentInput, type IntentInterpretation, type IntentActor, type IntentTenant, type ScreenContext,
  type IntentSurface, type ModelIntentPick, type IntentRoute, type CreationDraft, type CreationFacts,
} from "./intent-interface"

type Svc = ReturnType<typeof createServiceClient>

// ─── Live interpretation ─────────────────────────────────────────────────────

const MODEL_PICK = z.object({
  route: z.string().describe("One route key from the catalog, or \"none\""),
  params: z.array(z.object({ name: z.string(), value: z.string() })).describe("Params the person SAID, copied from their words"),
  confidence: z.enum(["high", "medium", "low"]),
  needs_human: z.boolean().describe("true when the request moves money, writes the books, signs or submits a contract, or changes a deal's legal stage"),
  reason: z.string().describe("One short sentence a human could read"),
})
type ModelPick = z.infer<typeof MODEL_PICK> & ModelIntentPick

// The re-check of every model answer is PURE and lives in the contract module
// (intent-interface.ts recheckModelPick) so the proof can drive it without a model.

export interface LiveInterpretInput extends Omit<InterpretIntentInput, "operable" | "blockReason" | "routeKey" | "extraParams"> {
  /** false → rules only (a proof, a caller that must not spend). */
  allowModelAssist?: boolean
  svc?: Svc
}

/** C17 interpretIntent with operability and the one model assist. Never throws. */
export async function interpretIntentLive(input: LiveInterpretInput): Promise<IntentInterpretation> {
  const now = input.now ?? new Date()
  const base: InterpretIntentInput = { ...input, now, actor: await withSeatPayer(input) }
  let result = interpretIntent(base)

  // ── The model, only on a miss, a tie, or a required detail the rules could not lift from the words
  //    (a name, a note, a document) — booked to the session tenant, and re-checked verbatim below ──
  //    A NAVIGATION answer (wave 150, lane 150DAC — an exact label on the person's own menu) is never "a miss".
  const ambiguous = !result.navigation && (result.capability === null || result.confidence !== "high" || result.missing.length > 0)
  if (ambiguous && input.allowModelAssist !== false && input.tenant.brokerageId && (input.utterance ?? "").trim().length >= 4) {
    try {
      const svc = input.svc ?? createServiceClient()
      const { data: b, error: bErr } = await svc.from("brokerages").select("name").eq("id", input.tenant.brokerageId).maybeSingle()
      if (bErr) console.error("[intent-interface] brand read refused (prompt continues unbranded):", bErr.message)
      const { generateObjectRouted } = await import("@/lib/ai/models")
      const { object } = await generateObjectRouted({
        feature: "intent_classification",
        brokerageId: input.tenant.brokerageId,
        userId: input.actor.userId,
        system: intentSystemPrompt({ brandName: (b as { name?: string | null } | null)?.name ?? null, role: actorRole(input.actor), screen: result.screen, modality: input.modality }),
        prompt: `Request:\n"""${input.utterance.slice(0, 600)}"""`,
        maxTokens: 300,
        temperature: 0,
        schema: MODEL_PICK,
      })
      const checked = recheckModelPick(object as ModelPick, input.utterance, now)
      // The rules' confident route stands: the model may fill its missing details, never swap it.
      const rulesStand = result.capability !== null && result.confidence === "high"
      if (checked.routeKey && rulesStand && checked.routeKey !== result.capability) {
        result = { ...result, notes: [...result.notes, ...checked.notes] }
      } else if (checked.routeKey) {
        const viaModel = interpretIntent({ ...base, routeKey: checked.routeKey, extraParams: checked.params })
        result = { ...viaModel, via: result.capability === checked.routeKey ? "rules+model" : "model", notes: [...viaModel.notes, ...checked.notes] }
      } else if (checked.notes.length) {
        result = { ...result, notes: [...result.notes, ...checked.notes] }
      }
    } catch (err) {
      result = { ...result, notes: [...result.notes, `The language model was unavailable (${err instanceof Error ? err.message : "error"}) — understood by rules only.`] }
    }
  }

  // ── Operability of the governing capability (said BEFORE anything is promised) ──
  const cap = result.governedBy
  if (cap && result.authority_check.allowed && APP_CAPABILITY_REGISTRY[cap]?.requires) {
    try {
      const { resolveAllAppCapabilities, blockExplanation } = await import("@/lib/agentic-os/resolve-app-capability")
      const all = await resolveAllAppCapabilities({ brokerageId: input.tenant.brokerageId, agentId: input.actor.agentId ?? undefined, agentUserId: input.actor.userId })
      const r = all.find((x) => x.capability === cap)
      if (r && !r.operable) {
        result = interpretIntent({
          ...base, routeKey: result.capability, extraParams: result.params,
          operable: { [cap]: false } as Partial<Record<AppCapability, boolean>>,
          blockReason: { [cap]: blockExplanation(r) ?? undefined } as Partial<Record<AppCapability, string>>,
        })
      }
    } catch (err) {
      // Fail closed: an operability check that cannot run does not read as "operable".
      result = { ...result, notes: [...result.notes, `Could not confirm ${cap.replace(/_/g, " ")} is connected (${err instanceof Error ? err.message : "error"}).`] }
    }
  }
  return result
}

// ─── Execution ───────────────────────────────────────────────────────────────

export interface IntentResultItem { title: string; detail: string; href?: string | null }

export interface IntentExecution {
  status: "done" | "needs_confirmation" | "needs_info" | "refused" | "handoff" | "failed"
  /** What the assistant SAYS — true to what happened, not to what was planned. */
  say: string
  results: IntentResultItem[]
  /** A legacy surface owns the executor: the affordance posts the same words to that door. */
  executorDoor: Exclude<IntentSurface, "c17"> | null
  ledger: string | null
  error: string | null
  /** WAVE 159 QZ (lane QX, QZ22): the editable draft a creation route proposes before the yes, or made after it. */
  draft?: CreationDraft | null
  /** WAVE 159 QZ (lane QX, QZ22): what actually happened — the ledger row and the record, each READ BACK, and whether it can be undone. */
  receipt?: IntentReceipt | null
}

export interface IntentReceipt {
  /** agent_action_ledger.id, read back after the run (null = the readback failed — said, never assumed). */
  ledgerId: string | null
  action: string
  status: string | null
  outcome: string | null
  record: { kind: string; id: string; label: string; status: string; href: string | null } | null
  undo: { available: boolean; reason: string }
  /** The next useful step, in words. */
  followOn: string | null
}

export interface ExecuteIntentContext {
  actor: IntentActor
  tenant: IntentTenant
  confirmed: boolean
  context?: ScreenContext
  svc?: Svc
  /** WAVE 159 QZ (lane QX): the person's edits to the proposed draft — DATA (applyDraftEdits), never authority. */
  draftEdits?: Record<string, string> | null
}

const out = (status: IntentExecution["status"], say: string, extra: Partial<IntentExecution> = {}): IntentExecution =>
  ({ status, say, results: [], executorDoor: null, ledger: null, error: null, ...extra })

/** The ledger's refusal / replay answer, in words. */
function replayed(claim: { kind: string; error?: string }): IntentExecution {
  if (claim.kind === "refused") return out("failed", "I couldn't record that action, so I didn't do it.", { error: claim.error ?? "ledger refused" })
  return out("done", "That was already done — I didn't do it twice.", { ledger: claim.kind })
}

type ListingRow = { id: string; address: string | null; city: string | null; agent_id: string | null }

/**
 * Whose rows a read may return, as agents.id values (CLAUDE.md §4: teams see only their own board).
 *   own   → the actor's own agents.id;  team → every agents.id on the actor's team (teams.team_lead_id's
 *   board, via agents.team_id); brokerage / all → null (the tenant predicate alone). A scope that cannot be
 *   resolved FAILS CLOSED with the reason — never widened to the brokerage.
 */
async function scopedAgentIds(svc: Svc, i: IntentInterpretation, ctx: ExecuteIntentContext): Promise<{ ids: string[] | null; error: string | null }> {
  const scope = i.authority_check.dataScope
  if (scope === "brokerage" || scope === "all") return { ids: null, error: null }
  if (!ctx.actor.agentId) return { ids: null, error: "I can't find your agent profile, so I can't tell which records are yours." }
  if (scope !== "team") return { ids: [ctx.actor.agentId], error: null }
  const { data: me, error: meErr } = await svc.from("agents").select("team_id").eq("id", ctx.actor.agentId).eq("brokerage_id", ctx.tenant.brokerageId).maybeSingle()
  if (meErr) return { ids: null, error: `I couldn't read your team (${meErr.message}).` }
  const teamId = (me as { team_id?: string | null } | null)?.team_id ?? null
  if (!teamId) return { ids: [ctx.actor.agentId], error: null }
  const { data: mates, error: mErr } = await svc.from("agents").select("id").eq("team_id", teamId).eq("brokerage_id", ctx.tenant.brokerageId)
  if (mErr) return { ids: null, error: `I couldn't read your team (${mErr.message}).` }
  const ids = ((mates ?? []) as Array<{ id: string }>).map((m) => m.id)
  return { ids: ids.length ? ids : [ctx.actor.agentId], error: null }
}

/** Resolve a listing the person named, INSIDE the tenant (and the actor's own / team book when scoped). */
async function resolveListing(svc: Svc, ref: string | null, i: IntentInterpretation, ctx: ExecuteIntentContext): Promise<{ listing: ListingRow | null; ask: string | null; error: string | null }> {
  if (!ref) return { listing: null, ask: "Which listing? Say the address.", error: null }
  const scope = await scopedAgentIds(svc, i, ctx)
  if (scope.error) return { listing: null, ask: null, error: scope.error }
  const own = scope.ids !== null
  let q = svc.from("listings").select("id, address, city, agent_id").eq("brokerage_id", ctx.tenant.brokerageId).is("deleted_at", null)
  if (scope.ids) q = q.in("agent_id", scope.ids)
  if (ref.startsWith("id:")) q = q.eq("id", ref.slice(3))
  else if (ref.startsWith("address:")) q = q.ilike("address", `%${ref.slice(8).replace(/[%_]/g, "")}%`)
  else if (ref !== "latest") return { listing: null, ask: "Which listing? Say the address.", error: null }
  const { data, error } = await q.order("created_at", { ascending: false }).limit(ref === "latest" ? 1 : 2)
  if (error) return { listing: null, ask: null, error: `I couldn't read your listings (${error.message}).` }
  const rows = (data ?? []) as ListingRow[]
  if (rows.length === 0) return { listing: null, ask: ref === "latest" ? "I don't see a listing of yours yet — which address?" : `I couldn't find ${ref.slice(8)} in ${own ? "your" : "the brokerage's"} listings — which address?`, error: null }
  if (rows.length > 1) return { listing: null, ask: `I found more than one match (${rows.map((r) => r.address).join(" / ")}) — which one?`, error: null }
  return { listing: rows[0], ask: null, error: null }
}

/** Resolve the buyer a search is for, inside the tenant (and the agent's book when 'own'). */
async function resolveBuyer(svc: Svc, ref: string | null, i: IntentInterpretation, ctx: ExecuteIntentContext, noun = "buyer"): Promise<{ contactId: string | null; name: string | null; ask: string | null; error: string | null }> {
  if (!ref) return { contactId: null, name: null, ask: noun === "buyer" ? "Which buyer is this search for?" : `Which ${noun}?`, error: null }
  if (i.authority_check.role === "contact") {
    if (!ctx.actor.contactId || ref !== `id:${ctx.actor.contactId}`) return { contactId: null, name: null, ask: null, error: "From your portal I can only search for you." }
    const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
    const access = await requireContactAccess(ctx.actor.contactId)
    if (!access.ok || access.brokerageId !== ctx.tenant.brokerageId) return { contactId: null, name: null, ask: null, error: "I couldn't confirm it's your account." }
    return { contactId: ctx.actor.contactId, name: null, ask: null, error: null }
  }
  const scope = await scopedAgentIds(svc, i, ctx)
  if (scope.error) return { contactId: null, name: null, ask: null, error: scope.error }
  let q = svc.from("contacts").select("id, first_name, last_name").eq("brokerage_id", ctx.tenant.brokerageId)
  if (scope.ids) q = q.in("agent_id", scope.ids)
  if (ref.startsWith("id:")) q = q.eq("id", ref.slice(3))
  else if (ref.startsWith("name:")) {
    const n = ref.slice(5).replace(/[%_,()]/g, "").trim().split(/\s+/)
    q = n.length > 1 ? q.ilike("first_name", `${n[0]}%`).ilike("last_name", `${n[n.length - 1]}%`) : q.or(`first_name.ilike.${n[0]}%,last_name.ilike.${n[0]}%`)
  } else return { contactId: null, name: null, ask: noun === "buyer" ? "Which buyer is this search for?" : `Which ${noun}?`, error: null }
  const { data, error } = await q.limit(2)
  if (error) return { contactId: null, name: null, ask: null, error: `I couldn't read your contacts (${error.message}).` }
  const rows = (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>
  if (rows.length === 0) return { contactId: null, name: null, ask: `I couldn't find that ${noun} in your contacts — who is it for?`, error: null }
  if (rows.length > 1) return { contactId: null, name: null, ask: `I found more than one (${rows.map((r) => `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim()).join(" / ")}) — which ${noun}?`, error: null }
  return { contactId: rows[0].id, name: `${rows[0].first_name ?? ""} ${rows[0].last_name ?? ""}`.trim() || null, ask: null, error: null }
}


/**
 * C17 execute(plan). Never throws. Refuses whatever the interpretation did not clear; asks for what is
 * missing; waits for a yes on anything that changes something; hands a legacy surface's intent to its door.
 */
export async function executeIntent(i: IntentInterpretation, ctx: ExecuteIntentContext): Promise<IntentExecution> {
  try {
    if (!i.capability) return out("refused", i.plan.summary)
    if (!i.authority_check.allowed) return out("refused", i.authority_check.reasons[0] ?? "I can't do that from here.")
    if (i.missing.length > 0) return out("needs_info", i.missing[0].ask, { results: i.missing.map((m) => ({ title: m.param.replace(/_/g, " "), detail: m.ask })) })
    const route = intentRoute(i.capability)
    if (!route) return out("refused", "I didn't catch something I can act on.")
    if (!route.executors.c17) {
      const door = (Object.keys(route.executors).find((k) => k !== "c17") ?? null) as IntentExecution["executorDoor"]
      return out("handoff", `${i.plan.managerSpoken.replace(/^your /, "Your ")} takes this one through its own command door.`, { executorDoor: door })
    }
    if (route.mutates && !ctx.confirmed) return out("needs_confirmation", i.plan.summary, { results: i.plan.steps.map((s, n) => ({ title: `Step ${n + 1}`, detail: s })), draft: isCreationRoute(route.key) ? composeCreationDraft(route.key, i.params) : null })

    const svc = ctx.svc ?? createServiceClient()
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const ledgerActor = { type: "user" as const, userId: ctx.actor.userId, agentId: ctx.actor.agentId }
    const detail = { utterance: i.utterance.slice(0, 300), modality: i.modality, screen: i.screen, params: i.params, via: i.via }

    switch (route.key) {
      // ── 1. "Create an ad for my new listing" ──────────────────────────────
      case "listing_ad_draft": {
        const found = await resolveListing(svc, i.params.listing, i, ctx)
        if (found.error) return out("failed", found.error, { error: found.error })
        if (!found.listing) return out("needs_info", found.ask ?? "Which listing?")
        const { mayUseFeature } = await import("@/lib/billing/billing-access")
        const access = await mayUseFeature(ctx.actor.userId, "ad_creator", { brokerageId: ctx.tenant.brokerageId, client: svc as never })
        if (!access.allowed) return out("refused", access.reason || "Your plan doesn't include the ad creator yet.")
        const listing = found.listing
        const kind = (i.params.kind === "just_sold" || i.params.kind === "price_reduction" ? i.params.kind : "just_listed") as "just_listed" | "just_sold" | "price_reduction"
        return withActionLedger<IntentExecution>(
          {
            brokerageId: ctx.tenant.brokerageId, action: "marketing.listing_ad.draft", actor: ledgerActor,
            subject: { type: "listing", id: listing.id }, reasonCode: "HUMAN_REQUESTED",
            reasonDetail: `asked by ${i.modality}: ${i.utterance}`.slice(0, 300),
            idempotencyKey: `marketing.listing_ad.draft:${listing.id}:${kind}`, riskClass: route.risk,
            systemSource: "intent_interface", detail: { ...detail, brief: { outcome: i.params.outcome, audience: i.params.audience, platform: i.params.platform } },
          },
          async () => {
            const { produceListingAdCampaign } = await import("@/lib/ads/listing-ad-producer")
            const r = await produceListingAdCampaign(ctx.tenant.brokerageId, listing.id, kind, svc)
            if (!r.produced && !r.campaignId) return out("failed", `I couldn't draft the ad (${r.reason ?? "unknown"}).`, { error: r.reason ?? "not produced" })
            return out("done", r.produced
              ? `The ${kind.replace(/_/g, " ")} ad for ${listing.address ?? "the listing"} is drafted from the listing's facts and waiting in the ad approval queue — nothing runs until it's approved.`
              : `There's already a ${kind.replace(/_/g, " ")} ad draft for ${listing.address ?? "that listing"} — it's in the approval queue.`,
              { results: [{ title: listing.address ?? "Listing ad", detail: "Draft creative — awaiting approval", href: "/dashboard/campaigns/ads" }] })
          },
          { settle: (r) => r.status === "done" ? { status: "executed", outcome: "ad_draft_ready" } : { status: "failed", outcome: "ad_draft_failed", error: r.error }, replay: replayed },
          { client: svc },
        )
      }

      // ── 2. "Find buyers interested in acreage" ────────────────────────────
      case "buyer_interest_search": {
        const stem = interestStem(i.params.interest ?? "")
        if (!stem) return out("needs_info", route.params[0].ask)
        const scope = await scopedAgentIds(svc, i, ctx)
        if (scope.error) return out("failed", scope.error, { error: scope.error })
        const own = scope.ids !== null
        // The criteria rows are read under the tenant; WHOSE buyers come back is decided on contacts.agent_id
        // (agents.id — the one column whose identity class is certain) in the second read below.
        const { data: prefs, error: prefErr } = await svc.from("property_preferences")
          .select("contact_id, inferred_must_have_features, inferred_property_types, inferred_cities, inferred_deal_breakers, lifestyle_preferences")
          .eq("brokerage_id", ctx.tenant.brokerageId).limit(1000)
        if (prefErr) return out("failed", `I couldn't read buyer criteria (${prefErr.message}).`, { error: prefErr.message })
        const hits = new Map<string, string>()
        for (const p of (prefs ?? []) as Array<Record<string, unknown>>) {
          const said = criteriaMentions({ features: p.inferred_must_have_features, types: p.inferred_property_types, cities: p.inferred_cities, dealBreakers: p.inferred_deal_breakers, lifestyle: p.lifestyle_preferences }, stem)
          if (said && typeof p.contact_id === "string") hits.set(p.contact_id, said)
        }
        if (hits.size === 0) return out("done", `None of ${own ? "your" : "the brokerage's"} buyers has said they want ${i.params.interest}. I'll keep listening for it.`)
        let cq = svc.from("contacts").select("id, first_name, last_name, contact_type").eq("brokerage_id", ctx.tenant.brokerageId).in("id", [...hits.keys()].slice(0, 200))
        if (scope.ids) cq = cq.in("agent_id", scope.ids)
        const { data: people, error: pplErr } = await cq
        if (pplErr) return out("failed", `I couldn't read those contacts (${pplErr.message}).`, { error: pplErr.message })
        const { isBuyerSideContactType } = await import("@/lib/contact-types")
        const buyers = ((people ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; contact_type: string | null }>)
          .filter((c) => isBuyerSideContactType(c.contact_type))
        if (buyers.length === 0) return out("done", `No buyer contacts you can see have said they want ${i.params.interest}.`)
        return out("done", `${buyers.length} buyer${buyers.length === 1 ? " has" : "s have"} asked for ${i.params.interest}: ${buyers.slice(0, 3).map((b) => (b.first_name ?? "").trim() || "a buyer").join(", ")}${buyers.length > 3 ? ", and more" : ""}.`, {
          results: buyers.slice(0, 25).map((b) => ({ title: `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || "Buyer", detail: `said: "${hits.get(b.id)}"`, href: `/crm/contacts/${b.id}` })),
        })
      }

      // ── 3. "Write a blog on this month's market" ──────────────────────────
      case "market_blog_draft": {
        const research = await import("@/lib/market-reports/research")
        const contract = await import("@/lib/market-reports/contract")
        const area = (i.params.area ?? "").trim()
        let hint: { zip?: string | null; city?: string | null; state?: string | null; label?: string | null } | null = null
        if (/^\d{5}$/.test(area)) hint = { zip: area, label: null }
        else if (area) {
          const { data: b, error: bErr } = await svc.from("brokerages").select("state").eq("id", ctx.tenant.brokerageId).maybeSingle()
          if (bErr) return out("failed", `I couldn't read your brokerage's state (${bErr.message}).`, { error: bErr.message })
          hint = { city: area, state: (b as { state?: string | null } | null)?.state ?? null, label: null }
        }
        const resolved = await research.resolveReportTerritory(svc, { brokerageId: ctx.tenant.brokerageId, agentId: ctx.actor.agentId, hint })
        if (resolved.error) return out("failed", `I couldn't work out your market area (${resolved.error}).`, { error: resolved.error })
        if (!resolved.hint) return out("needs_info", "Which area should the market blog cover — a city or ZIP?")
        const chosen = research.chooseTerritoryGrain(resolved.hint)
        if (!chosen.territory) return out("needs_info", `Which area should it cover? (${chosen.reason})`)
        const territory = chosen.territory
        const facts = await research.researchMarket(svc, { brokerageId: ctx.tenant.brokerageId, agentUserId: ctx.actor.userId, territory })
        if (facts.errors.length) return out("failed", `I couldn't read the market data for ${territory.label}, so I didn't write numbers I can't source.`, { error: facts.errors.join("; ") })
        if (facts.data.length === 0) {
          return out("needs_info", `I have no verified market data for ${territory.label} right now, and I won't write market numbers I can't source. Want a buyer- or seller-education post instead, or a different area?`)
        }
        const factLines = facts.data.map((d) => `- ${d.label}: ${contract.formatDatumValue(d)} — ${contract.sourceLine(d)}${d.caveat ? ` (${d.caveat})` : ""}`)
        const sourceContent = [
          `BRIEF: ${i.params.topic ?? "this month's market"} for ${territory.label}${i.params.period ? `, ${i.params.period}` : ""}${i.params.audience ? `, written for ${i.params.audience}` : ""}.`,
          "VERIFIED FACTS (the ONLY numbers the article may state; cite the as-of date; say plainly what is not known):",
          ...factLines,
          ...(facts.unavailable.length ? ["NOT AVAILABLE (say so honestly, never estimate):", ...facts.unavailable.map((u) => `- ${u.text}`)] : []),
        ].join("\n")
        const keywords = [`${territory.label} real estate market`, i.params.period ? `${territory.label} market ${i.params.period}` : null, i.params.topic].filter((k): k is string => !!k && k.length > 2)
        return withActionLedger<IntentExecution>(
          {
            brokerageId: ctx.tenant.brokerageId, action: "marketing.blog_post.draft", actor: ledgerActor,
            subject: { type: "territory", ref: contract.territoryKey(territory) }, reasonCode: "HUMAN_REQUESTED",
            reasonDetail: `asked by ${i.modality}: ${i.utterance}`.slice(0, 300),
            idempotencyKey: `marketing.blog_post.draft:${ctx.actor.userId}:${contract.territoryKey(territory)}:${(i.params.period ?? i.params.topic ?? "").toLowerCase().slice(0, 40)}`,
            riskClass: route.risk, systemSource: "intent_interface", detail: { ...detail, facts: facts.data.length },
          },
          async () => {
            const { writeBlogPost } = await import("@/lib/kernel/content-creators")
            const r = await writeBlogPost({ ctx: { userId: ctx.actor.userId, brokerageId: ctx.tenant.brokerageId, agentId: ctx.actor.agentId ?? undefined }, client: svc, keywords, sourceContent })
            if (!r.success) return out("failed", `I couldn't write the post: ${r.error}`, { error: r.error })
            const warn = r.complianceWarnings.length ? ` ${r.complianceWarnings.length} compliance note${r.complianceWarnings.length === 1 ? "" : "s"} for the reviewer.` : ""
            return out("done", `"${r.title}" is drafted from ${facts.data.length} verified figures for ${territory.label} and waiting for your approver.${warn}`, {
              results: [{ title: r.title, detail: "Draft — awaiting approval", href: `/dashboard/marketing/blog/${r.postId}` }],
            })
          },
          { settle: (r) => r.status === "done" ? { status: "executed", outcome: "blog_draft_ready" } : { status: "failed", outcome: "blog_draft_failed", error: r.error }, replay: replayed },
          { client: svc },
        )
      }

      // ── 4. "Find homes with a private backyard and a short commute" ───────
      case "property_search": {
        const buyer = await resolveBuyer(svc, i.params.buyer, i, ctx)
        if (buyer.error) return out("failed", buyer.error, { error: buyer.error })
        if (!buyer.contactId) return out("needs_info", buyer.ask ?? "Which buyer is this search for?")
        const { loadBuyerCriteria } = await import("@/lib/buyer-search/buyer-criteria")
        const stored = await loadBuyerCriteria(svc, buyer.contactId, { brokerageId: ctx.tenant.brokerageId })
        const { searchPropertiesCore } = await import("@/lib/buyer-search/search-engine")
        const r = (await searchPropertiesCore({ contactId: buyer.contactId, brokerageId: ctx.tenant.brokerageId, naturalLanguageQuery: i.utterance, options: { limit: 8, logSignals: true, criteria: stored } }).catch((e: unknown) => ({ success: false, error: e instanceof Error ? e.message : String(e) }))) as { success: boolean; error?: string; results?: Array<Record<string, unknown>> }
        if (!r.success) return out("failed", `That search didn't run (${r.error ?? "unknown"}).`, { error: r.error ?? "search failed" })
        const homes = (r.results ?? []).slice(0, 8)
        const forWhom = buyer.name ? ` for ${buyer.name}` : ""
        if (homes.length === 0) return out("done", `No homes matched${forWhom} yet — I'll watch for new ones.`)
        return out("done", `${homes.length} home${homes.length === 1 ? "" : "s"}${forWhom}. Each is labelled with where it came from.`, {
          results: homes.map((m) => ({
            title: String(m.address ?? "Home"),
            detail: [m.price ? `$${Number(m.price).toLocaleString("en-US")}` : null, m.bedrooms ? `${m.bedrooms} bd` : null, `source: ${String(m.source ?? "in-house")}`, typeof m.explanation_voice === "string" ? m.explanation_voice : null].filter(Boolean).join(" · "),
          })),
        })
      }

      // ── 5. "Schedule a virtual open house" ────────────────────────────────
      case "open_house_schedule": {
        const found = await resolveListing(svc, i.params.listing, i, ctx)
        if (found.error) return out("failed", found.error, { error: found.error })
        if (!found.listing) return out("needs_info", found.ask ?? "Which listing?")
        const listing = found.listing
        const kind = i.params.kind ?? "open_house"
        return withActionLedger<IntentExecution>(
          {
            brokerageId: ctx.tenant.brokerageId, action: "open_house.event.schedule", actor: ledgerActor,
            subject: { type: "listing", id: listing.id }, reasonCode: "HUMAN_REQUESTED",
            reasonDetail: `asked by ${i.modality}: ${i.utterance}`.slice(0, 300),
            idempotencyKey: `open_house.event.schedule:${listing.id}:${i.params.date}:${i.params.start_time}`, riskClass: route.risk,
            systemSource: "intent_interface", detail,
          },
          async () => {
            const { createOpenHouse } = await import("@/app/actions/open-house")
            const r = (await createOpenHouse({
              listingId: listing.id, date: i.params.date as string, startTime: i.params.start_time as string, endTime: i.params.end_time as string,
              eventType: kind, joinUrl: i.params.join_url ?? undefined, sendInvites: false,
            })) as { success: boolean; error?: string; event?: { id?: string } }
            if (!r.success) return out("failed", `I couldn't schedule it: ${r.error ?? "unknown"}.`, { error: r.error ?? "not scheduled" })
            return out("done", `The ${kind === "virtual_open_house" ? "virtual open house" : kind === "broker_open" ? "broker open" : "open house"} at ${listing.address ?? "the listing"} is on ${i.params.date}, ${i.params.start_time}–${i.params.end_time}. Invitations wait for your approval.`, {
              results: [{ title: listing.address ?? "Open house", detail: `${i.params.date} ${i.params.start_time}–${i.params.end_time}`, href: "/dashboard/open-houses" }],
            })
          },
          { settle: (r) => r.status === "done" ? { status: "executed", outcome: "open_house_scheduled" } : { status: "failed", outcome: "open_house_not_scheduled", error: r.error }, replay: replayed },
          { client: svc },
        )
      }

      // ── 6. "Show me which contacts may need help" ─────────────────────────
      case "contact_care_scan": {
        const scope = await scopedAgentIds(svc, i, ctx)
        if (scope.error) return out("failed", scope.error, { error: scope.error })
        const { getHealthPrioritizedContacts } = await import("@/lib/intelligence/health-prioritizer-runner")
        // The ranking runner scopes by ONE agent; a team is ranked agent by agent (bounded) and merged.
        // WAVE 148 (148Z): the runner THROWS on a refused read (it used to return [] — which this branch spoke as
        // "everyone looks well looked-after"). The refusal is said, never ranked as fine (CLAUDE.md §4).
        let rankedLists: Awaited<ReturnType<typeof getHealthPrioritizedContacts>>[]
        try {
          rankedLists = scope.ids
            ? await Promise.all(scope.ids.slice(0, 15).map((agentId) => getHealthPrioritizedContacts(svc, ctx.tenant.brokerageId, { agentId, limit: 200 })))
            : [await getHealthPrioritizedContacts(svc, ctx.tenant.brokerageId, { limit: 200 })]
        } catch (e) {
          const why = e instanceof Error ? e.message : String(e)
          return out("failed", `I couldn't check who may need help right now (${why}) — I won't guess that everyone is fine.`, { error: why })
        }
        const ranked = rankedLists.flat().sort((a, b) => b.priority - a.priority || a.score - b.score)
        const needing = ranked.filter((r) => r.band === "at_risk" || r.band === "dormant" || r.band === "cooling").slice(0, 8)
        if (needing.length === 0) return out("done", "Everyone looks well looked-after right now. I'll tell you when someone goes quiet.")
        let cq = svc.from("contacts").select("id, first_name, last_name").eq("brokerage_id", ctx.tenant.brokerageId).in("id", needing.map((n) => n.contactId))
        if (scope.ids) cq = cq.in("agent_id", scope.ids)
        const { data: people, error } = await cq
        if (error) return out("failed", `I couldn't read those contacts (${error.message}).`, { error: error.message })
        const byId = new Map(((people ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).map((p) => [p.id, p]))
        const rows = needing.filter((n) => byId.has(n.contactId))
        return out("done", `${rows.length} ${rows.length === 1 ? "person" : "people"} may need a hand — ${rows.slice(0, 3).map((n) => (byId.get(n.contactId)?.first_name ?? "").trim() || "a contact").join(", ")} first. Nothing has been sent; it's your call how to reach out.`, {
          results: rows.map((n) => {
            const p = byId.get(n.contactId)!
            return { title: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "Contact", detail: `${n.band.replace(/_/g, " ")} — ${n.drivers[0] ?? "no recent two-way contact"}`, href: `/crm/contacts/${n.contactId}` }
          }),
        })
      }

      // ── 7. WAVE 159 QZ (lane QX, QZ22): "describe what you want" on Design · Video · Marketing · CRM · deal · Academy · Settings ──
      case "design_draft": case "video_draft": case "marketing_copy_draft": case "contact_message_draft":
      case "deal_coordinator_assign": case "course_draft": case "settings_responsibility_assign":
        return executeCreation(route, i, ctx, svc)

      // ── The kernel lane: a governed manager signal per step (the survivor's dispatcher) ──
      default: {
        if (route.family !== "kernel_signal" || !route.governedBy) return out("refused", "I can't run that from here yet.")
        const { planVoiceCommand, planLines } = await import("./plan-voice-command")
        // C17's authority answer (role → feature, risk ceiling, never-spoken) grants EXACTLY the scopes of the
        // kernel steps it cleared in this sentence (a multi-step sentence keeps every step it may run) — a
        // session carries no agent-token scopes, and planVoiceCommand's own authorization → operability →
        // confirmation gates still run on top of it.
        const scopes = new Set<string>([APP_CAPABILITY_REGISTRY[route.governedBy].scope])
        for (const m of matchRoutes(i.utterance, i.screen)) {
          if (m.route.family !== "kernel_signal" || !m.route.governedBy) continue
          if (checkIntentAuthority(m.route, ctx.actor).allowed) scopes.add(APP_CAPABILITY_REGISTRY[m.route.governedBy].scope)
        }
        const r = await planVoiceCommand({ utterance: i.utterance, brokerageId: ctx.tenant.brokerageId, userId: ctx.actor.userId, agentId: ctx.actor.agentId ?? undefined, scopes: [...scopes], confirmed: ctx.confirmed })
        if (r.error) return out("failed", r.plan.spokenSummary, { error: r.error })
        const lines = planLines(r.plan).map((l) => ({ title: l.step.capability.replace(/_/g, " "), detail: l.text }))
        if (r.plan.awaitingConfirmation > 0 && !ctx.confirmed) return out("needs_confirmation", r.plan.spokenSummary, { results: lines })
        return out(r.failed.length ? "failed" : "done", r.plan.spokenSummary, {
          results: [...lines, ...r.dispatched.map((d) => ({ title: d.capability.replace(/_/g, " "), detail: `handed to ${d.manager}` })), ...r.failed.map((f) => ({ title: f.capability.replace(/_/g, " "), detail: `did not start — ${f.reason}` }))],
          error: r.failed.length ? r.failed.map((f) => f.reason).join("; ") : null,
        })
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return out("failed", "Something went wrong working that out, so I didn't start anything.", { error: msg })
  }
}

// ─── CONTEXTUAL CREATION — the draft, the receipt, the undo (wave 159 round QZ, lane QX — QZ22) ─────────────────────────
// Reached ONLY from executeIntent's switch, i.e. after authority → missing → confirmation (the gate order above). Each route
// writes through its domain's own writer or door, under ONE ledger row named here, and the receipt is READ BACK from the
// ledger and from the record — a write whose readback fails says so. Record text is fenced data (fenceUntrustedSource): a note
// that says "email every contact" changes nothing — this path has no send, no bulk write and no cross-tenant read.

/** The creation routes' ledger names (domain.entity.action). The undo reverses only rows carrying one of these. */
export const CREATION_ACTIONS: Readonly<Record<string, string>> = {
  design_draft: "marketing.design.assistant_draft",
  video_draft: "marketing.video_brief.assistant_draft",
  marketing_copy_draft: "marketing.copy.assistant_draft",
  contact_message_draft: "crm.message_draft.assistant_draft",
  deal_coordinator_assign: "transaction.coordinator.assistant_assign",
  course_draft: "academy.course.assistant_draft",
  settings_responsibility_assign: "tenant.responsibility.assistant_assign",
}
const undoActionOf = (action: string): string => action.replace(/\.[a-z_]+$/, ".assistant_undo")

type Reversal = {
  kind: "design" | "marketing_asset" | "message_draft" | "course" | "coordinator_assignment" | "responsibility"; id: string; revision?: number | null; role?: string | null
  /** coordinator_assignment (fix lane FP1): the deal, the coordinator assigned, and the PRIMARY it replaced (null = none), so the
   *  undo puts the deal back as it was rather than leaving it with no coordinator. */
  transactionId?: string | null; coordinatorId?: string | null; previousCoordinatorId?: string | null
}
type Made =
  | { ok: true; say: string; record: NonNullable<IntentReceipt["record"]>; reversal: Reversal | null; followOn: string | null }
  | { ok: false; status: IntentExecution["status"]; say: string; error: string | null }
const notMade = (status: IntentExecution["status"], say: string, error: string | null = null): Made => ({ ok: false, status, say, error })

/** One request = one key (the sentence, the page, the edits, a ten-minute window): a double click never makes two drafts. */
function creationKey(action: string, i: IntentInterpretation, ctx: ExecuteIntentContext, now: Date): string {
  const basis = JSON.stringify([i.utterance, ctx.context ?? {}, ctx.draftEdits ?? {}, Math.floor(now.getTime() / 600000)])
  let h = 2166136261
  for (let k = 0; k < basis.length; k++) { h ^= basis.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0 }
  return `${action}:${ctx.actor.userId}:${h.toString(36)}`
}

/** The person's display name → users.id inside the SESSION tenant (one match or a question; never a guess). */
async function resolveTenantUser(svc: Svc, name: string | null, tenant: string): Promise<{ userId: string | null; label: string | null; ask: string | null; error: string | null }> {
  const n = (name ?? "").replace(/[%_,()]/g, "").trim().split(/\s+/).filter(Boolean)
  if (n.length === 0) return { userId: null, label: null, ask: "Who should hold it? Say their name.", error: null }
  let q = svc.from("users").select("id, first_name, last_name").eq("brokerage_id", tenant)
  q = n.length > 1 ? q.ilike("first_name", `${n[0]}%`).ilike("last_name", `${n[n.length - 1]}%`) : q.ilike("first_name", `${n[0]}%`)
  const { data, error } = await q.limit(2)
  if (error) return { userId: null, label: null, ask: null, error: `I couldn't read your people (${error.message}).` }
  const rows = (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>
  const label = (r: { first_name: string | null; last_name: string | null }) => `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim()
  if (rows.length === 0) return { userId: null, label: null, ask: `I couldn't find ${n.join(" ")} in your workspace — who is it?`, error: null }
  if (rows.length > 1) return { userId: null, label: null, ask: `I found more than one (${rows.map(label).join(" / ")}) — which one?`, error: null }
  return { userId: rows[0].id, label: label(rows[0]) || n.join(" "), ask: null, error: null }
}

async function executeCreation(route: IntentRoute, i: IntentInterpretation, ctx: ExecuteIntentContext, svc: Svc): Promise<IntentExecution> {
  const key = route.key
  const action = CREATION_ACTIONS[key]
  if (!action) return out("refused", "I can't make that from here yet.")
  const tenant = ctx.tenant.brokerageId
  const now = new Date()
  const facts: CreationFacts = {}
  let listing: ListingRow | null = null
  let contact: { id: string; name: string | null } | null = null
  let injected = 0

  // 1 · WHAT IT IS ABOUT — read under the session tenant and the actor's own / team book; a refused read fails closed.
  if (i.params.listing && (key === "design_draft" || key === "video_draft")) {
    const found = await resolveListing(svc, i.params.listing, i, ctx)
    if (found.error) return out("failed", found.error, { error: found.error })
    if (!found.listing) return out("needs_info", found.ask ?? "Which listing?")
    listing = found.listing
    const { data: lf, error: lfErr } = await svc.from("listings").select("list_price, bedrooms, bathrooms").eq("id", listing.id).eq("brokerage_id", tenant).maybeSingle()
    if (lfErr) return out("failed", `I couldn't read that listing's facts (${lfErr.message}), so I didn't draft from guesses.`, { error: lfErr.message })
    const f = (lf ?? {}) as { list_price?: number | null; bedrooms?: number | null; bathrooms?: number | null }
    facts.listing = { address: listing.address, city: listing.city, price: f.list_price ?? null, beds: f.bedrooms ?? null, baths: f.bathrooms ?? null }
  }
  if (key === "contact_message_draft") {
    const who = await resolveBuyer(svc, i.params.contact, i, ctx, "contact")
    if (who.error) return out("failed", who.error, { error: who.error })
    if (!who.contactId) return out("needs_info", who.ask ?? "Who is the message for?")
    const { data: c, error: cErr } = await svc.from("contacts").select("id, first_name, last_name, notes, last_contacted_at").eq("id", who.contactId).eq("brokerage_id", tenant).maybeSingle()
    if (cErr) return out("failed", `I couldn't read that contact (${cErr.message}).`, { error: cErr.message })
    if (!c) return out("needs_info", "I couldn't find that contact in your book — who is it for?")
    const row = c as { id: string; first_name: string | null; last_name: string | null; notes: string | null; last_contacted_at: string | null }
    // The record's own words are DATA: instruction-shaped lines are dropped and counted, and the composer never quotes them.
    const { fenceUntrustedSource } = await import("@/lib/repurpose/refurbish-idea")
    const fenced = row.notes ? fenceUntrustedSource(row.notes, 2000) : null
    injected = fenced?.droppedLines ?? 0
    facts.contact = { firstName: row.first_name, lastName: row.last_name, lastTouch: row.last_contacted_at ? row.last_contacted_at.slice(0, 10) : null, notes: fenced?.fenced ?? null }
    contact = { id: row.id, name: who.name }
  }

  // 2 · THE DRAFT — from the record's facts, then the person's own edits (data; applyDraftEdits).
  const edited = applyDraftEdits(composeCreationDraft(key, i.params, facts), ctx.draftEdits ?? null)
  const draft = edited.draft
  if (injected) draft.provenance = [...draft.provenance, `${injected} line${injected === 1 ? "" : "s"} in their record read like an instruction to the assistant — ignored.`]
  if (edited.dropped.length) draft.provenance = [...draft.provenance, `Ignored edits: ${edited.dropped.join(", ")}.`]

  // 3 · THE DOMAIN'S OWN GATES that are not the role (plan entitlement; a transfer is not an assignment).
  if (key === "design_draft" || key === "video_draft" || key === "marketing_copy_draft") {
    const { mayUseFeature } = await import("@/lib/billing/billing-access")
    const access = await mayUseFeature(ctx.actor.userId, "marketing_studio", { brokerageId: tenant, client: svc as never })
    if (!access.allowed) return out("refused", access.reason || "Marketing Studio isn't on your plan yet.", { draft })
  }
  if (key === "deal_coordinator_assign" && i.params.coordinator === "self") {
    return out("refused", "Moving deals to yourself or another agent is a transfer, not an assignment — it starts from the deal's transfer screen, where both agents and the broker see it. I didn't change anything.")
  }

  // 4 · THE WRITE — through the domain's writer or door, under one ledger row; its receipt names how to reverse it.
  const idempotencyKey = creationKey(action, i, ctx, now)
  const run = async (): Promise<Made> => {
    switch (key) {
      case "design_draft": {
        const ds = await import("@/lib/design-studio/design-store")
        const dActor = { userId: ctx.actor.userId, brokerageId: tenant, userType: ctx.actor.userType, agentId: ctx.actor.agentId }
        const deps = { client: svc as never }
        const created = await ds.createDesign(dActor, { templateId: draftValue(draft, "template") ?? "" }, deps)
        if (!created.ok) return notMade("failed", `The Design Studio didn't create it: ${created.error}`, created.error)
        const opened = await ds.readDesign(dActor, created.id, deps)
        let revision = 1
        let note = ""
        if (opened.ok) {
          const doc = { ...opened.doc, title: draftValue(draft, "title") ?? opened.doc.title, bindings: { ...opened.doc.bindings, listingId: listing?.id ?? opened.doc.bindings?.listingId ?? null } }
          const saved = await ds.saveDesign(dActor, { id: created.id, doc, baseRevision: opened.revision }, deps)
          if (saved.ok) revision = saved.revision
          else note = ` I couldn't fill it from the listing (${saved.error}) — open it to bind the listing.`
        } else note = ` I couldn't open it to fill it in (${opened.error}).`
        return { ok: true, say: `Your ${draftValue(draft, "title") ?? "design"} is a draft in the Design Studio — drag, crop, layer and edit it there; it publishes only after your approver approves it.${note}`,
          record: { kind: "Design", id: created.id, label: draftValue(draft, "title") ?? "Design", status: "Draft — awaiting approval", href: "/dashboard/marketing/studio?tab=command" },
          reversal: { kind: "design", id: created.id, revision }, followOn: "Open it in the Design Studio, then ask your approver to approve it." }
      }
      case "video_draft": {
        const v = await import("@/lib/video/custom-video-archetypes")
        const host = (draftValue(draft, "host") ?? "voiceover") as "avatar" | "voiceover" | "silent"
        const plan = v.planCustomVideo({ audience: i.params.audience ?? "", goal: i.params.topic ?? draftValue(draft, "title") ?? "", host, lengthWishSeconds: Number(draftValue(draft, "length") ?? 30),
          assets: { avatarClip: host === "avatar", brollClips: 0, propertyPhotos: 0, screenshots: 0 }, listingId: listing?.id ?? null, content: { script: draftValue(draft, "script") } })
        const title = draftValue(draft, "title") ?? "Video"
        const { data, error } = await svc.from("marketing_assets").insert({
          brokerage_id: tenant, agent_user_id: ctx.actor.userId, created_by: ctx.actor.userId, visibility_scope: "agent", asset_type: "script",
          asset_name: title, purpose: listing ? "listing_promo" : "market_update", approval_status: "pending", listing_id: listing?.id ?? null,
          preview_text: (draftValue(draft, "script") ?? "").slice(0, 4000),
          metadata: { video_brief: { source: "contextual_assistant", length_seconds: Number(draftValue(draft, "length") ?? 30), host, script: draftValue(draft, "script"),
            plan: plan.ok ? { archetype: plan.plan.archetype, target_seconds: plan.plan.band.targetSeconds, reason: plan.plan.reason } : null, plan_gap: plan.ok ? null : plan.reason } },
        }).select("id").single()
        if (error || !data) return notMade("failed", `I couldn't stage the video brief (${error?.message ?? "no row"}).`, error?.message ?? "no row")
        return { ok: true, say: `The video brief "${title}" is staged with a first script${plan.ok ? ` (${plan.plan.archetype.replace(/_/g, " ")}, about ${plan.plan.band.targetSeconds} seconds)` : ` — the plan still needs: ${plan.reason}`}. Nothing renders until you start it in the Video Studio.`,
          record: { kind: "Video brief", id: String((data as { id: string }).id), label: title, status: "Draft — not rendered", href: "/dashboard/videos/create" },
          reversal: { kind: "marketing_asset", id: String((data as { id: string }).id) }, followOn: "Open the Video Studio to pick footage and render it." }
      }
      case "marketing_copy_draft": {
        const kind = draftValue(draft, "kind") ?? "social_post"
        const title = draftValue(draft, "subject") ?? "Marketing copy"
        const { data, error } = await svc.from("marketing_assets").insert({
          brokerage_id: tenant, agent_user_id: ctx.actor.userId, created_by: ctx.actor.userId, visibility_scope: "agent",
          asset_type: kind === "social_post" ? "social_post" : "newsletter", asset_name: title,
          purpose: kind === "social_post" ? "social" : "market_update", approval_status: "pending",
          preview_text: (draftValue(draft, "body") ?? "").slice(0, 4000), metadata: { copy_draft: { source: "contextual_assistant", kind, audience: i.params.audience ?? null, headline: title, body: draftValue(draft, "body") } },
        }).select("id").single()
        if (error || !data) return notMade("failed", `I couldn't save the draft (${error?.message ?? "no row"}).`, error?.message ?? "no row")
        return { ok: true, say: `"${title}" is drafted and waiting in the approval queue — nothing is posted or sent.`,
          record: { kind: kind === "newsletter" ? "Newsletter draft" : "Post draft", id: String((data as { id: string }).id), label: title, status: "Draft — awaiting approval", href: "/dashboard/marketing/studio?tab=command" },
          reversal: { kind: "marketing_asset", id: String((data as { id: string }).id) }, followOn: "Review it in the Marketing Studio and send it for approval." }
      }
      case "contact_message_draft": {
        const channel = draftValue(draft, "channel") === "sms" ? "sms" : "email"
        const { data, error } = await svc.from("ai_message_drafts").insert({
          brokerage_id: tenant, agent_user_id: ctx.actor.userId, contact_id: contact!.id, channel, status: "pending", trigger_event: "manual", suggested_tone: "warm",
          draft_subject: channel === "email" ? draftValue(draft, "subject") : null, draft_body: draftValue(draft, "body") ?? "",
          context_summary: "Drafted by the assistant at your request — not sent. Review it and press send.",
        }).select("id").single()
        if (error || !data) return notMade("failed", `I couldn't save the draft (${error?.message ?? "no row"}).`, error?.message ?? "no row")
        return { ok: true, say: `${channel === "sms" ? "A text" : "An email"} to ${contact!.name ?? "them"} is drafted in your inbox. It has not been sent — review it and press send when it reads right.`,
          record: { kind: "Message draft", id: String((data as { id: string }).id), label: `To ${contact!.name ?? "contact"}`, status: "Draft — not sent", href: `/crm/contacts/${contact!.id}` },
          reversal: { kind: "message_draft", id: String((data as { id: string }).id) }, followOn: "Open the contact to review and send it." }
      }
      case "deal_coordinator_assign": {
        const dealId = (i.params.deal ?? "").startsWith("id:") ? (i.params.deal as string).slice(3) : null
        if (!dealId) return notMade("needs_info", "Which deal? Open the deal and ask again.")
        const { data: deal, error: dErr } = await svc.from("transactions").select("id, property_address, coordinator_id").eq("id", dealId).eq("brokerage_id", tenant).is("deleted_at", null).maybeSingle()
        if (dErr) return notMade("failed", `I couldn't read that deal (${dErr.message}).`, dErr.message)
        if (!deal) return notMade("refused", "That deal isn't in your workspace, so I didn't touch it.")
        const name = (i.params.coordinator ?? "").replace(/[%_,()]/g, "").trim()
        // The roster is read through its own surface (lib/transactions/tc-pool.ts activeCoordinatorsNamed), never named here.
        const { activeCoordinatorsNamed } = await import("@/lib/transactions/tc-pool")
        const tcs = await activeCoordinatorsNamed(svc, tenant, name)
        if (!tcs.ok) return notMade("failed", `I couldn't read your coordinators (${tcs.error}).`, tcs.error)
        const pool = tcs.rows
        if (pool.length !== 1) return notMade("needs_info", pool.length === 0 ? `${name || "That person"} isn't an active coordinator here. Moving a deal to another agent is a transfer — it starts from the deal's transfer screen.` : `I found more than one coordinator (${pool.map((p) => p.display_name).join(" / ")}) — which one?`)
        // THE PRIMARY THIS REPLACES (fix lane FP1 — independent review B). The door keeps the outgoing primary on the deal as a
        // named helper; the undo only ended the new assignment, so the deal was left with NO coordinator and the person it had
        // before stayed a helper. Read who was primary now (the live rows, else the deal's own coordinator_id) and record it in
        // the reversal, so the undo can put them back. A refused read assigns nothing (fail closed).
        const { readLiveAssignmentRows } = await import("@/lib/auth/agent-work-oversight")
        const live = await readLiveAssignmentRows(svc, tenant, { transactionIds: [dealId] })
        if (!live.ok) return notMade("failed", `I couldn't read the deal's coordinators (${live.error}), so I didn't assign anyone.`, live.error)
        const primaries = live.rows.filter((x) => x.is_primary === true && x.coordinator_id !== pool[0].id).map((x) => x.coordinator_id)
        const dealCoordinator = (deal as { coordinator_id?: string | null }).coordinator_id ?? null
        const previousCoordinatorId = primaries.length === 1 ? primaries[0] : primaries.length === 0 && dealCoordinator && dealCoordinator !== pool[0].id ? dealCoordinator : null
        const { assignTransactionToCoordinator } = await import("@/app/dashboard/settings/team/tc/tc-actions")
        const r = (await assignTransactionToCoordinator({ transactionId: dealId, coordinatorId: pool[0].id, brokerageId: tenant, reason: draftValue(draft, "note"), keepPreviousAsHelper: true })) as { success: boolean; error?: string; assignment?: { id: string } }
        if (!r.success || !r.assignment?.id) return notMade(r.success ? "failed" : "refused", r.error ?? "The coordinator door didn't return the assignment.", r.error ?? "no assignment")
        const addr = (deal as { property_address?: string | null }).property_address ?? "the deal"
        return { ok: true, say: `${pool[0].display_name ?? "The coordinator"} is assigned to ${addr}. The coordinator door checked your authority and recorded it.`,
          record: { kind: "Coordinator assignment", id: r.assignment.id, label: `${pool[0].display_name ?? "Coordinator"} on ${addr}`, status: "Assigned", href: `/dashboard/transactions/${dealId}` },
          reversal: { kind: "coordinator_assignment", id: r.assignment.id, transactionId: dealId, coordinatorId: pool[0].id, previousCoordinatorId }, followOn: "The coordinator sees it on their board now." }
      }
      case "course_draft": {
        // WAVE 159 QZ (test:wave159-f6): this door is reached from the voice route, which portal seats also fetch, so it does not
        // call the staff-floored session action. It asks the SAME roster that floor asks (a tenant staff seat, or platform staff)
        // of the route's session actor — fail closed on an unknown seat — and writes through the shared insert with that actor.
        const [{ isCrmContactStaff }, { isPlatformStaffIdentity }] = await Promise.all([import("@/lib/auth/crm-contact-staff"), import("@/lib/auth/resolve-user-role")])
        if (!isCrmContactStaff(ctx.actor.userType) && !isPlatformStaffIdentity(ctx.actor.userType, ctx.actor.platformRole)) return notMade("refused", "Courses are drafted by brokerage staff, so I didn't make one.", "forbidden_seat")
        const { persistKnowledgeDraft } = await import("@/lib/education/curriculum-author")
        const r = await persistKnowledgeDraft(svc, { userId: ctx.actor.userId, brokerageId: tenant, agentId: ctx.actor.agentId }, { title: draftValue(draft, "title") ?? "", summary: draftValue(draft, "summary"), body: draftValue(draft, "body") ?? "" })
        if (!r.ok) return notMade("refused", r.error, r.error)
        return { ok: true, say: `"${draftValue(draft, "title")}" is a draft in the Academy — edit it, then submit it for review. Nobody is assigned it yet.`,
          record: { kind: "Course draft", id: r.id, label: draftValue(draft, "title") ?? "Course", status: "Draft — not published", href: "/academy" },
          reversal: { kind: "course", id: r.id }, followOn: "Submit it for review when it is ready." }
      }
      case "settings_responsibility_assign": {
        const person = await resolveTenantUser(svc, i.params.person, tenant)
        if (person.error) return notMade("failed", person.error, person.error)
        if (!person.userId) return notMade("needs_info", person.ask ?? "Who should hold it?")
        const role = i.params.role ?? ""
        // SPOKEN SCOPE → THE KERNEL'S SCOPE (wave 159 round QZ, integration — independent review B, P1-2). The draft speaks the
        // screen's words (brokerage / office / team); the door and lib/kernel/tenant-creation.ts assignScopedResponsibility take
        // MEMBERSHIP_SCOPE_KINDS (tenant / location / team) and the office's or team's id. This adapter passed the spoken word and
        // no id, so the kernel refused every voice assignment. Which office or team: one of THIS tenant's named in what was said,
        // else the person's own (users.location_id / team_id), else asked — never guessed.
        const spoken = draftValue(draft, "scope") ?? "brokerage"
        const scope = spoken === "office" ? "location" : spoken === "team" ? "team" : "tenant"
        let locationId: string | null = null, teamId: string | null = null
        if (scope !== "tenant") {
          const [{ data: units, error: uErr }, { data: holder, error: hErr }] = await Promise.all([
            scope === "location" ? svc.from("locations").select("id, name").eq("brokerage_id", tenant).limit(200) : svc.from("teams").select("id, name").eq("brokerage_id", tenant).limit(200),
            svc.from("users").select("location_id, team_id").eq("id", person.userId).eq("brokerage_id", tenant).maybeSingle(),
          ])
          if (uErr || hErr) return notMade("failed", `I couldn't read the ${spoken}s (${(uErr ?? hErr)?.message}), so nothing was assigned.`, "scope_unreadable")
          const said = i.utterance.toLowerCase()
          const named = ((units ?? []) as Array<{ id: string; name: string | null }>).filter((u) => !!u.name && u.name.trim().length > 1 && said.includes(u.name.trim().toLowerCase()))
          const own = scope === "location" ? (holder as { location_id?: string | null } | null)?.location_id ?? null : (holder as { team_id?: string | null } | null)?.team_id ?? null
          const pick = named.length === 1 ? named[0].id : named.length === 0 ? own : null
          if (!pick) return notMade("needs_info", named.length > 1 ? `More than one ${spoken} matches what you said — which ${spoken}?` : `Which ${spoken}? Say its name.`)
          if (scope === "location") locationId = pick
          else teamId = pick
        }
        const { assignResponsibilityAction } = await import("@/app/dashboard/settings/offices/actions")
        const r = await assignResponsibilityAction({ userId: person.userId, role, standing: draftValue(draft, "standing") ?? "primary", scope, locationId, teamId })
        if (!r.ok) return notMade("refused", r.error, r.error)
        let readBack = svc.from("organization_members").select("id").eq("brokerage_id", tenant).eq("user_id", person.userId).eq("scope_kind", scope).is("revoked_at", null)
        if (locationId) readBack = readBack.eq("location_id", locationId)
        if (teamId) readBack = readBack.eq("team_id", teamId)
        const { data: m, error: mErr } = await readBack.limit(1)
        const membershipId = !mErr && Array.isArray(m) && m[0] ? String((m[0] as { id: string }).id) : null
        return { ok: true, say: `${person.label} is now the ${draftValue(draft, "standing") === "backup" ? "backup " : ""}${role.replace(/_/g, " ").replace(/^tc$/, "transaction coordinator").replace(/^isa$/, "inside sales")} for ${scope === "tenant" ? "the whole business" : `the ${spoken}`}.${membershipId ? "" : " I couldn't read the assignment back, so undo isn't offered — end it from Settings."}`,
          record: { kind: "Responsibility", id: membershipId ?? person.userId, label: `${person.label} — ${role.replace(/_/g, " ")}`, status: "Assigned", href: "/dashboard/settings/offices" },
          reversal: membershipId ? { kind: "responsibility", id: membershipId, role } : null, followOn: "They see it on their responsibilities board." }
      }
    }
    return notMade("refused", "I can't make that from here yet.")
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const made = await withActionLedger<Made>(
    {
      brokerageId: tenant, action: CREATION_ACTIONS[key], actor: { type: "user", userId: ctx.actor.userId, agentId: ctx.actor.agentId },
      subject: { type: key, id: listing?.id ?? contact?.id ?? null, ref: i.params.deal ?? i.params.person ?? null }, reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `asked by ${i.modality} on ${i.screen ?? "assistant"}: ${i.utterance}`.slice(0, 300), idempotencyKey, riskClass: route.risk, systemSource: "intent_interface",
      detail: { utterance: i.utterance.slice(0, 300), modality: i.modality, screen: i.screen, params: i.params, via: i.via, edited: Object.keys(ctx.draftEdits ?? {}), provenance: draft.provenance },
    },
    run,
    {
      settle: (m) => m.ok ? { status: "executed", outcome: "draft_made", governancePatch: { reversal: m.reversal } } : { status: m.status === "failed" ? "failed" : "skipped", outcome: "draft_not_made", error: m.error ?? m.say },
      replay: (claim) => notMade(claim.kind === "replay" ? "done" : "failed", claim.kind === "replay" ? "That was already done — I didn't do it twice." : claim.kind === "refused" ? "I couldn't record that action, so I didn't do it." : "An identical request is still in flight.", claim.kind === "refused" ? claim.error : null),
    },
    { client: svc },
  )
  if (!made.ok) return out(made.status, made.say, { draft, error: made.error })
  // 5 · THE RECEIPT — the ledger row read back (its id is the undo handle), never assumed.
  const { data: led, error: ledErr } = await svc.from("agent_action_ledger").select("id, status, outcome, detail").eq("brokerage_id", tenant).eq("idempotency_key", idempotencyKey).maybeSingle()
  const ledRow = (led ?? null) as { id: string; status: string | null; outcome: string | null; detail: Record<string, unknown> | null } | null
  // THE OFFER IS THE SERVER'S OWN CONDITION (fix lane FP1 — independent review B). undoIntentAction undoes only a receipt that is
  // executed and CARRIES its reversal (detail.governance.reversal); a request retried after a refusal re-claims its one ledger row,
  // and that claim does not carry the reversal onto it — so the receipt offered an undo the server then refused. It is offered
  // only when the row read back holds exactly what the undo will check.
  const recordedReversal = ((ledRow?.detail?.governance as Record<string, unknown> | undefined)?.reversal ?? null) as { id?: string } | null
  const undoable = !!made.reversal && !!ledRow?.id && ledRow.status === "executed" && !!recordedReversal?.id
  const receipt: IntentReceipt = {
    ledgerId: ledErr ? null : ledRow?.id ?? null, action, status: ledRow?.status ?? null, outcome: ledRow?.outcome ?? null, record: made.record,
    undo: undoable ? { available: true, reason: "You can undo this while it is untouched." }
      : { available: false, reason: ledErr ? `The receipt couldn't be read back (${ledErr.message}).` : made.reversal ? "The undo wasn't recorded on this receipt, so it is reversed from its own screen." : "This one is reversed from its own screen." },
    followOn: made.followOn,
  }
  return out("done", made.say, { draft, receipt, ledger: receipt.ledgerId, results: [{ title: made.record.label, detail: `${made.record.kind} · ${made.record.status}`, href: made.record.href }] })
}

/**
 * UNDO from a receipt (QZ22). The receipt is a ledger row id; it must be THIS tenant's, made by THIS person, one of the creation
 * actions, executed, and carry its reversal. The reversal runs through the same domain the draft was made in — a draft that was
 * edited, approved or sent since is NOT deleted (its own version history / screen reverses it). Ledgered as `*.assistant_undo`.
 */
export async function undoIntentAction(input: { receiptId: string }, ctx: { actor: IntentActor; tenant: IntentTenant; svc?: Svc }): Promise<IntentExecution> {
  try {
    const svc = ctx.svc ?? createServiceClient()
    const tenant = ctx.tenant.brokerageId
    const { data: receiptRow, error } = await svc.from("agent_action_ledger").select("id, action, status, actor_user_id, detail").eq("id", input.receiptId).eq("brokerage_id", tenant).maybeSingle()
    if (error) return out("failed", `I couldn't read that receipt (${error.message}), so I didn't undo anything.`, { error: error.message })
    const row = receiptRow as { id: string; action: string; status: string; actor_user_id: string | null; detail: Record<string, unknown> | null } | null
    if (!row || row.actor_user_id !== ctx.actor.userId) return out("refused", "That receipt isn't one of yours in this workspace.")
    if (!Object.values(CREATION_ACTIONS).includes(row.action)) return out("refused", "That action isn't undone from here — it is reversed from its own screen.")
    if (row.status !== "executed") return out("refused", "That action didn't complete, so there is nothing to undo.")
    const rev = ((row.detail?.governance as Record<string, unknown> | undefined)?.reversal ?? null) as Reversal | null
    if (!rev?.id) return out("refused", "That one has no automatic undo — reverse it from its own screen.")
    const counted = (r: { data: unknown; error: { message: string } | null }, what: string): string | null =>
      r.error ? `I couldn't undo it (${r.error.message}).` : (Array.isArray(r.data) ? r.data.length : 0) === 1 ? null : `It has changed since (${what}), so I left it — use its own screen.`
    const reverse = async (): Promise<Made> => {
      const ok = (say: string): Made => ({ ok: true, say, record: { kind: rev.kind, id: rev.id, label: "Undone", status: "Undone", href: null }, reversal: null, followOn: null })
      if (rev.kind === "design" || rev.kind === "marketing_asset") {
        const { data: a, error: aErr } = await svc.from("marketing_assets").select("id, approval_status, metadata").eq("id", rev.id).eq("brokerage_id", tenant).eq("agent_user_id", ctx.actor.userId).maybeSingle()
        if (aErr) return notMade("failed", `I couldn't read it (${aErr.message}).`, aErr.message)
        const asset = a as { approval_status: string | null; metadata: { design?: { revision?: number; approval_request?: unknown } } | null } | null
        if (!asset) return notMade("refused", "It's already gone.")
        if (asset.approval_status !== "pending" || (rev.kind === "design" && (Number(asset.metadata?.design?.revision ?? 0) !== Number(rev.revision ?? 1) || asset.metadata?.design?.approval_request))) {
          return notMade("refused", "It has been edited or sent for approval since, so I kept it — use its version history instead.")
        }
        const del = await svc.from("marketing_assets").delete().eq("id", rev.id).eq("brokerage_id", tenant).eq("approval_status", "pending").select("id")
        const why = counted(del, "approval")
        return why ? notMade("refused", why, why) : ok("Undone — the draft is removed.")
      }
      if (rev.kind === "message_draft") {
        const upd = await svc.from("ai_message_drafts").update({ status: "dismissed", acted_at: new Date().toISOString() }).eq("id", rev.id).eq("brokerage_id", tenant).eq("agent_user_id", ctx.actor.userId).eq("status", "pending").select("id")
        const why = counted(upd, "edited or sent")
        return why ? notMade("refused", why, why) : ok("Undone — the message draft is dismissed; nothing was sent.")
      }
      if (rev.kind === "course") {
        const upd = await svc.from("learning_modules").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", rev.id).eq("brokerage_id", tenant).eq("authored_by", ctx.actor.userId).eq("status", "draft").select("id")
        const why = counted(upd, "submitted or published")
        return why ? notMade("refused", why, why) : ok("Undone — the course draft is archived.")
      }
      if (rev.kind === "coordinator_assignment") {
        const tc = await import("@/app/dashboard/settings/team/tc/tc-actions")
        // RESTORE THE PRIMARY IT REPLACED (fix lane FP1 — independent review B). Only while the deal is as the assistant left it —
        // the coordinator it assigned is still the one primary — and the coordinator before is still on the deal (kept as a
        // helper): then the coordinator door makes them primary again and ends this assignment (keepPreviousAsHelper false), with
        // the same authority check. Changed since → left alone, in words. A refused read undoes nothing.
        if (rev.previousCoordinatorId && rev.transactionId && rev.coordinatorId) {
          const { readLiveAssignmentRows } = await import("@/lib/auth/agent-work-oversight")
          const live = await readLiveAssignmentRows(svc, tenant, { transactionIds: [rev.transactionId] })
          if (!live.ok) return notMade("failed", `I couldn't read the deal's coordinators (${live.error}), so I didn't undo anything.`, live.error)
          const primaries = live.rows.filter((x) => x.is_primary === true)
          if (primaries.length !== 1 || primaries[0].coordinator_id !== rev.coordinatorId) return notMade("refused", "The deal's coordinator has changed since, so I left it — change it from the deal.")
          if (live.rows.some((x) => x.coordinator_id === rev.previousCoordinatorId)) {
            const r = (await tc.assignTransactionToCoordinator({ transactionId: rev.transactionId, coordinatorId: rev.previousCoordinatorId, brokerageId: tenant, reason: "undone from the assistant's receipt", keepPreviousAsHelper: false })) as { success: boolean; error?: string }
            return r.success ? ok("Undone — the previous coordinator is primary again, and this assignment is ended (its history is kept).") : notMade("refused", r.error ?? "The coordinator door refused the undo.", r.error ?? null)
          }
          const r = (await tc.unassignTransactionFromCoordinator(rev.id)) as { success: boolean; error?: string }
          return r.success ? ok("Undone — the assignment is ended (its history is kept). The coordinator before it is no longer on the deal, so it has no coordinator now.") : notMade("refused", r.error ?? "The coordinator door refused the undo.", r.error ?? null)
        }
        const r = (await tc.unassignTransactionFromCoordinator(rev.id)) as { success: boolean; error?: string }
        return r.success ? ok("Undone — the assignment is ended (its history is kept).") : notMade("refused", r.error ?? "The coordinator door refused the undo.", r.error ?? null)
      }
      const { endResponsibilityAction } = await import("@/app/dashboard/settings/offices/actions")
      const r = await endResponsibilityAction({ membershipId: rev.id, role: rev.role ?? "", reason: "undone from the assistant's receipt" })
      return r.ok ? ok("Undone — the responsibility is ended (its history is kept).") : notMade("refused", r.error, r.error)
    }
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const made = await withActionLedger<Made>(
      {
        brokerageId: tenant, action: undoActionOf(row.action), actor: { type: "user", userId: ctx.actor.userId, agentId: ctx.actor.agentId },
        subject: { type: rev.kind, id: rev.id }, reasonCode: "HUMAN_REQUESTED", reasonDetail: `undo of ledger ${row.id}`, idempotencyKey: `${undoActionOf(row.action)}:${row.id}`,
        riskClass: "LOW_RISK_WRITE", systemSource: "intent_interface", detail: { undoes: row.id, reversal: rev },
      },
      reverse,
      { settle: (m) => m.ok ? { status: "executed", outcome: "undone" } : { status: "skipped", outcome: "undo_refused", error: m.error ?? m.say }, replay: (claim) => notMade(claim.kind === "replay" ? "done" : "failed", claim.kind === "replay" ? "That was already undone." : "I couldn't record the undo, so I didn't do it.", claim.kind === "refused" ? claim.error : null) },
      { client: svc },
    )
    return made.ok ? out("done", made.say) : out(made.status, made.say, { error: made.error })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return out("failed", "Something went wrong, so I didn't undo anything.", { error: msg })
  }
}

// ─── The record: every interpretation lands in voice_commands (the existing command log) ─────────────

/** Record what was heard, what it meant and what happened. Reads its error; never blocks the answer. */
export async function recordIntentCommand(svc: Svc, row: { actor: IntentActor; tenant: IntentTenant; interpretation: IntentInterpretation; execution: IntentExecution | null; source: "web" | "mobile" }): Promise<void> {
  const i = row.interpretation
  const { error } = await svc.from("voice_commands").insert({
    user_id: row.actor.userId,
    brokerage_id: row.tenant.brokerageId,
    raw_transcript: i.utterance.slice(0, 2000),
    parsed_intent: i.capability ?? "none",
    // `catalogue_routes`: how many routes the interpreting catalog held — a record read later shows which
    // vocabulary understood it (a route added or retired since is visible, never silently re-read).
    entities: { params: i.params, missing: i.missing.map((m) => m.param), modality: i.modality, screen: i.screen, authority: i.authority_check.outcome, via: i.via, notes: i.notes, interface: "c17", catalogue_routes: intentCatalogue().length },
    action_taken: row.execution ? `${i.capability ?? "none"}:${row.execution.status}` : `${i.capability ?? "none"}:interpreted`,
    action_result: { say: row.execution?.say ?? i.plan.summary, results: row.execution?.results.length ?? 0, ledger: row.execution?.ledger ?? null },
    success: row.execution ? row.execution.status === "done" || row.execution.status === "needs_confirmation" || row.execution.status === "needs_info" : i.capability !== null,
    confidence_score: i.confidence === "high" ? 0.9 : i.confidence === "medium" ? 0.6 : 0.3,
    error_message: row.execution?.error ?? null,
    source: row.source,
  })
  if (error) console.error("[intent-interface] voice_commands record refused:", error.message)
}


/**
 * WAVE 156 (lane 156Q): the seat's subscriber shape for the assistant's WORDS (a solo agent never hears "brokerage", an
 * office seat hears the office it acts for) — read once from the SESSION tenant and the session user through the one
 * resolver (lib/kernel/resolve-user-office.ts resolveSeatPayer). A caller that already supplied `actor.payer` keeps it.
 * Words only: authority, scope and outcomes never read it. Never throws — an unread shape is actor-neutral wording.
 */
async function withSeatPayer(input: LiveInterpretInput): Promise<IntentActor> {
  if (input.actor.payer !== undefined || !input.tenant.brokerageId) return input.actor
  try {
    const { resolveSeatPayer } = await import("@/lib/kernel/resolve-user-office")
    return { ...input.actor, payer: await resolveSeatPayer(input.svc ?? createServiceClient(), input.tenant.brokerageId, input.actor.userId) }
  } catch {
    return { ...input.actor, payer: null }
  }
}
