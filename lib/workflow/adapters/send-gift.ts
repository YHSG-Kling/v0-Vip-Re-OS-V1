/**
 * Send Gift adapter — closing/holiday/anniversary/birthday/just-because gifts.
 *
 * WAVE 157 (lane 157N, D30): this step ORDERS NOTHING itself. A closing gift on a budgeted-provider tenant policy goes
 * through lib/gifting/closing-gift-handoff.ts requestPolicyGiftOrder (the decision, then the paid-egress door); every
 * other case is the Gift Studio task below. (It used to call app/actions/ai-client-gifting.ts aiRecommendGift +
 * createGiftOrder + aiGenerateThankYouNote — an order row before gift_auto_pay or any budget was read.)
 *
 * Step config:
 *   gift_occasion:        'closing' | 'birthday' | 'anniversary' | 'just_because' | 'referral_thank_you'
 *   gift_provider_id:     uuid           — IGNORED for ordering: the tenant policy names the one authorized vendor
 *   gift_amount_cents:    integer        — optional; can only LOWER the policy's per-gift amount
 *   gift_custom_note:     text           — (legacy; unused)
 *   gift_recipient_address: 'auto' | text — IGNORED: the paid door ships only to the client's verified mailing address
 *   gift_auto_pay:        boolean        — false forces a review item even under a standing approval; true cannot
 *                                          approve anything the tenant policy does not
 *
 * Output: provider evidence { gift_order_id, provider_ref, actual_cost, policy_ref } on an order; otherwise the task.
 */

import type { ChannelAdapter, StepContext, StepResult } from "../channel-registry"

export const sendGiftAdapter: ChannelAdapter = {
  channel: "send_gift",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, contact, brokerageId, supabase } = ctx

    if (!contact?.id) {
      return { status: "error", providerKey: "gift", error: "No contact for gift" }
    }

    const occasion = (step as any).gift_occasion ?? "just_because"
    const amountCents = (step as any).gift_amount_cents ?? null
    const autoPay = (step as any).gift_auto_pay ?? null

    // ── THE PAID-EGRESS GATE (wave 157, lane 157N; owner decision D30) ─────────────────────────────────────────────
    // This step used to AI-recommend a gift and then call createGiftOrder UNCONDITIONALLY — a "gift order" row from an
    // AI-named vendor at an AI-named (or a defaulted $100) price — and only AFTERWARDS read gift_auto_pay, and it never
    // asked any tenant budget at all. Now NOTHING is ordered here: a closing gift on a budgeted-provider policy goes
    // through the ONE door, lib/gifting/closing-gift-handoff.ts requestPolicyGiftOrder (policy -> vendor right -> per-gift
    // -> period cap -> prior gifts -> approval, THEN runPaidEgress), and the step may only NARROW it (a lower cap from
    // gift_amount_cents; gift_auto_pay false forces a review). Every other case — a manual or unset policy, another
    // occasion, no deal — is the Gift Studio task below: ideas and links for the agent, nothing ordered, nothing charged.
    if (occasion === "closing") {
      const { loadClosingGiftPolicy } = await import("@/lib/gifting/closing-gift-policy")
      const loaded = await loadClosingGiftPolicy(supabase, brokerageId)
      if (!loaded.ok) {
        return createPickProviderTask(ctx, occasion, `${loaded.error} Nothing was ordered — choose and send the gift yourself.`)
      }
      const budgeted = loaded.policy.mode === "budgeted_provider" || Object.values(loaded.policy.offices).some((o) => o.mode === "budgeted_provider")
      if (budgeted) {
        const { data: deals, error: dealErr } = await supabase
          .from("transactions")
          .select("id, status")
          .eq("brokerage_id", brokerageId)
          .or(`contact_id.eq.${contact.id},buyer_contact_id.eq.${contact.id},seller_contact_id.eq.${contact.id}`)
          .order("created_at", { ascending: false })
          .limit(5)
        if (dealErr) return { status: "error", providerKey: "gift", error: `The client's deal could not be read (${dealErr.message}) — nothing was ordered.` }
        const deal = ((deals ?? []) as Array<{ id: string; status: string | null }>).find((d) => d.status !== "lost" && d.status !== "archived")
        if (deal) {
          const { requestPolicyGiftOrder } = await import("@/lib/gifting/closing-gift-handoff")
          const r = await requestPolicyGiftOrder(supabase, {
            brokerageId, transactionId: deal.id, occasion: "closing", trigger: `workflow step (enrollment ${ctx.enrollmentId})`,
            narrow: { amountCapUsd: typeof amountCents === "number" ? amountCents / 100 : null, autoPay: typeof autoPay === "boolean" ? autoPay : null },
          })
          if (r.outcome === "ordered") {
            return { status: "sent", providerKey: "gift", messageId: r.giftId, output: { gift_order_id: r.giftId, provider_ref: r.providerRef, amount: r.amountUsd, actual_cost: r.actualCostUsd, policy_ref: r.policyRef, occasion } }
          }
          if (r.outcome === "needs_review") {
            return { status: "authority_blocked", providerKey: "gift", output: { gift_order_id: r.giftId, proposed_item: r.item, amount: r.amountUsd, note: r.reason } }
          }
          if (r.outcome === "unreadable") return { status: "error", providerKey: "gift", error: `${r.reason} — nothing was ordered.` }
          if (!(r.outcome === "refused" && r.code === "policy_not_budgeted")) {
            return { status: "skipped", providerKey: "gift", output: { gift_order_id: r.giftId, note: r.reason, code: "code" in r ? r.code : r.outcome } }
          }
        }
      }
    }

    return createPickProviderTask(
      ctx, occasion,
      occasion === "closing"
        ? "Closing gifts follow this account's closing-gift policy — nothing was ordered or charged here; pick one below and send it yourself"
        : `Pick a ${String(occasion).replace(/_/g, " ")} gift — nothing was ordered or charged`,
    )
  },
}

/**
 * NO GIFTING VENDOR? THE TASK STILL CARRIES A REAL RECOMMENDATION.
 *
 * OWNER RULING: "when the gift send has no gifting vendor row, ai makes a
 * suggestion of the gift and a selection of etsy vendors within the task."
 *
 * This path used to hand the agent one generic keyword search —
 * composeShoppableLinks("closing gift real estate client") — which is the same
 * link for every client the brokerage has ever closed. Meanwhile the Gift Studio
 * (lib/gifting/gift-studio.ts) already composes exactly what the ruling asks for
 * and had been doing it since it shipped: memory-grounded picks mined from the
 * contact's own file (tags, notes, occupation, ai_insights, life_events),
 * address-personalized from THEIR closed transaction, deduped against gifts they
 * have already received, budget-respecting — each with a pre-scoped Etsy vendor
 * search and a copy-paste engraving line. Two gifting paths existed and the
 * workflow was on the weaker one.
 *
 * So the fallback now runs the STUDIO's composer. Same facts, same catalog, same
 * links the in-app Gift Studio shows — the agent gets a real recommendation with
 * Etsy vendors to choose from, whether they arrived through the workflow or the
 * studio window.
 */
async function createPickProviderTask(
  ctx: StepContext,
  occasion: string,
  reason: string
): Promise<StepResult> {
  const { contact, brokerageId, agentId, supabase } = ctx

  // ── The contact's own file is what makes the pick individual ──────────────
  let selections: import("@/lib/gifting/gift-studio").GiftSelection[] = []
  try {
    const { composeGiftSelections, mineGiftInterests, mineLifeEvents } =
      await import("@/lib/gifting/gift-studio")

    let facts: any = { occasion: normalizeGiftOccasion(occasion) }
    if (contact?.id) {
      const { data: c } = await supabase
        .from("contacts")
        .select("first_name, last_name, tags, contact_type, notes, occupation, ai_insights, life_events")
        .eq("id", contact.id)
        .maybeSingle()
      const row = c as any
      // Their closed deal supplies the address the engraving line uses.
      const { data: tx } = await supabase
        .from("transactions")
        .select("property_address, close_date")
        .eq("brokerage_id", brokerageId)
        .or(`contact_id.eq.${contact.id},buyer_contact_id.eq.${contact.id}`)
        .eq("status", "closed")
        .order("close_date", { ascending: false })
        .limit(1)
        .maybeSingle()
      // Never gift the same thing twice.
      const { data: past } = await supabase
        .from("client_gifts")
        .select("gift_type")
        .eq("contact_id", contact.id)
        .limit(20)

      facts = {
        occasion: normalizeGiftOccasion(occasion),
        familyName: row?.last_name ?? null,
        firstNames: row?.first_name ?? null,
        homeAddress: (tx as any)?.property_address ?? null,
        closeYear: (tx as any)?.close_date ? new Date((tx as any).close_date).getFullYear() : null,
        persona: Array.isArray(row?.tags) ? row.tags.join(",") : (row?.contact_type ?? null),
        budgetMax: null,
        pastGiftKeys: ((past ?? []) as any[]).map((g) => String(g.gift_type ?? "")),
        interests: mineGiftInterests({
          tags: Array.isArray(row?.tags) ? row.tags : null,
          notes: row?.notes ?? null,
          occupation: row?.occupation ?? null,
          aiInsights: row?.ai_insights != null
            ? (typeof row.ai_insights === "string" ? row.ai_insights : JSON.stringify(row.ai_insights))
            : null,
          contactType: row?.contact_type ?? null,
        }),
        lifeEvents: mineLifeEvents(row?.life_events),
      }
    }
    selections = composeGiftSelections(facts, 3)
  } catch {
    // Composition is best-effort: a task with no picks still beats no task.
  }

  const description = [
    reason,
    selections.length > 0
      ? `AI picks for ${contact?.first_name ?? "this client"} — choose one:`
      : null,
    ...selections.map((s, i) => [
      `${i + 1}. ${s.title} ($${s.priceBand[0]}–$${s.priceBand[1]})`,
      `   Why: ${s.whyThisFits}`,
      s.memoryHook ? `   From their file: ${s.memoryHook}` : null,
      s.personalization ? `   Personalization (copy-paste): ${s.personalization}` : null,
      `   Etsy vendors: ${s.etsyUrl}`,
      `   Amazon: ${s.amazonUrl}`,
    ].filter(Boolean).join("\n")),
    // Only when composition produced nothing — an honest floor, not the default.
    selections.length === 0
      ? (await import("@/lib/gifting/shoppable-links"))
          .composeShoppableLinks(`${occasion.replace(/_/g, " ")} gift real estate client`).taskLine
      : null,
  ].filter(Boolean).join("\n")

  const holder = await (await import("@/lib/notifications/brokerage-admins")).taskAssignee(supabase, brokerageId, { preferred: agentId, title: `Pick + send ${occasion} gift to ${contact?.first_name ?? "contact"}`, body: description, flow: "send_gift_task", entityType: contact?.id ? "contact" : null, entityId: contact?.id ?? null })
  if (!holder.agentId) return { status: "error", providerKey: "gift", error: holder.error ?? "no one to assign the gift task to" }

  const { data: task, error: giftTaskErr } = await supabase.from("tasks").insert({
    brokerage_id: brokerageId,
    contact_id:   contact?.id ?? null,
    assigned_to_agent_id: holder.agentId,
    title: selections.length > 0
      ? `Send ${contact?.first_name ?? "your client"} the ${selections[0].title.toLowerCase()} (or pick another)`
      : `Pick + send ${occasion} gift to ${contact?.first_name ?? "contact"}`,
    description,
    due_date: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    assignee_type: "agent",
    source: "workflow_sequence",
    source_enrollment_id: ctx.enrollmentId,
    status: "pending",
    created_at: new Date().toISOString(),
  }).select("id").single()
  if (giftTaskErr) return { status: "error", providerKey: "gift", error: `gift-selection task NOT created: ${giftTaskErr.message}` }

  return {
    status: "sent",
    providerKey: "gift",
    messageId: task?.id,
    output: {
      gift_order_id: null,
      task_id: task?.id,
      occasion,
      // The picks travel in the step output too, so a later step (or the
      // Team Room feed) can show WHAT the AI recommended, not just that it did.
      recommendations: selections.map((s) => ({
        key: s.key, title: s.title, etsyUrl: s.etsyUrl, priceBand: s.priceBand,
      })),
      note: selections.length > 0
        ? `${selections.length} AI gift picks with Etsy vendors on the task: ${reason}`
        : `Manual handling required — task created: ${reason}`,
    },
  }
}

/**
 * The STEP's occasion vocabulary → the Gift Studio's. They are not the same list
 * and the mismatch matters: the step offers `just_because`, which GiftFacts does
 * not admit, and every catalog entry is filtered by occasion — so passing it
 * straight through would return ZERO selections and quietly reduce this back to
 * the generic-link fallback it replaces.
 *
 *   step               studio        why
 *   closing            closing       same
 *   birthday           birthday      same
 *   anniversary        anniversary   same
 *   referral_thank_you referral_thank_you  same (the studio has it too)
 *   just_because       holiday       'holiday' is the studio's broad
 *                                    no-specific-milestone bucket and the
 *                                    widest-covered occasion in the catalog
 */
function normalizeGiftOccasion(occasion: string): import("@/lib/gifting/gift-studio").GiftFacts["occasion"] {
  switch ((occasion ?? "").toLowerCase()) {
    case "closing":            return "closing"
    case "birthday":           return "birthday"
    case "anniversary":        return "anniversary"
    case "referral_thank_you": return "referral_thank_you"
    case "congratulations":    return "congratulations"
    case "holiday":            return "holiday"
    case "just_because":       return "holiday"
    default:                   return "holiday"
  }
}
