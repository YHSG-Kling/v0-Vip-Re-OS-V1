// lib/lead-pipeline/stale-preapproval-reengage-runner.ts
//
// Live side of STALE PRE-APPROVAL RE-ENGAGE (Shopping Agent). Finds OUR pre-contract buyers
// whose mortgage pre-approval is expired/expiring and who've gone quiet — NOT in an active
// deal (financing-pit-stop owns those) and NOT cash — and proposes ONE gated "let's refresh
// your financing" message + routes expired cases to the AI ISA for a re-qualification call.
// Idempotent per contact. Read-mostly; never throws into the caller.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { generatePersonaCopy, type CopyGenerator } from "@/lib/kernel/ai-copy"

type Svc = ReturnType<typeof createServiceClient>

export interface PreApprovalReengageRunInput {
  brokerageId: string
  now?: string
  copyGenerator?: CopyGenerator
  escalate?: boolean
}

export interface PreApprovalReengageRunResult {
  scanned: number
  reengaged: number
  callsRouted: number
}

// Canonical, not a local copy. This list used to end in `closing` — a value
// transactions.status cannot hold (it was dropped as "a scheduling word, not a
// milestone") — and omitted `clear_to_close`. So a buyer whose lender had already
// issued CTC counted as having NO active deal, and could be re-engaged as a stale
// pre-approval days before funding.
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"

// TOMBSTONE: lib/lead-pipeline/stale-preapproval-reengage.ts merged here (its one importer); this file is the survivor.
// lib/lead-pipeline/stale-preapproval-reengage.ts
//
// STALE PRE-APPROVAL RE-ENGAGE — the pure engine (the pre-contract financing mirror of the
// recovery suite).
//
// THE GAP (verified PARTIAL → genuine white space): financing-pit-stop watches
// buyer_financial_profiles.pre_approval_expires_at, but ONLY for buyers in an ACTIVE deal
// (status active/under_contract/closing), where it races a rate refresh. A buyer who got
// pre-approved, browsed, and then went QUIET — with their pre-approval now expired and NO
// active deal — falls through every net: financing-pit-stop ignores them (no deal), the
// stale-contact monitor would only reach them generically at 14 days with no financing
// context. A buyer whose pre-approval lapsed literally CAN'T make a competitive offer; this
// is the moment to refresh their financing and get them back in the hunt before they drift to
// another agent.
//
// PURE (no I/O): given the pre-approval expiry, when the buyer was last touched, and whether
// they're a cash buyer / in an active deal, decide whether (and how urgently) to re-engage.
// HONEST: a CASH buyer has no pre-approval to go stale; an in-deal buyer is financing-pit-
// stop's job; a recently-touched buyer is being worked (don't over-touch); no expiry on file
// → nothing to act on. None of those fabricate a re-engagement.

type PreApprovalUrgency = "expired" | "expiring" | "not_eligible"

interface PreApprovalReengageInput {
  /** ISO date the pre-approval expires (buyer_financial_profiles.pre_approval_expires_at) */
  preApprovalExpiresAt: string | null
  /** ISO "now" — injectable for deterministic tests */
  now: string
  /** ISO timestamp the buyer was last contacted (contacts.last_contacted_at) */
  lastContactedAt?: string | null
  isCashBuyer?: boolean
  /** true when the buyer is already in an active transaction (financing-pit-stop owns those) */
  inActiveDeal?: boolean
  buyerName?: string | null
}

interface PreApprovalReengagePlan {
  eligible: boolean
  urgency: PreApprovalUrgency
  daysToExpiry: number | null
  /** the buyer has gone quiet (worth re-engaging vs being actively worked) */
  quiet: boolean
  /** route to the AI ISA for a re-qualification call (expired only) */
  recommendCall: boolean
  agentBrief: string
  /** the gated buyer-facing re-engagement message (deterministic fallback) */
  buyerOutreach: string
  reason: string
}

// Re-engage when the pre-approval is expired or within this window; only buyers quiet for
// at least QUIET_DAYS (otherwise their agent is actively working them).
const EXPIRING_WINDOW_DAYS = 14
export const QUIET_DAYS = 14

function buyerLabel(p: PreApprovalReengageInput): string {
  return p.buyerName ?? "your buyer"
}

/** Decide the stale-pre-approval re-engagement play for one buyer. Pure. */
export function planPreApprovalReengage(input: PreApprovalReengageInput): PreApprovalReengagePlan {
  const base = { daysToExpiry: null as number | null, quiet: false, recommendCall: false }
  const no = (reason: string): PreApprovalReengagePlan => ({ ...base, eligible: false, urgency: "not_eligible", agentBrief: "", buyerOutreach: "", reason })

  if (input.isCashBuyer) return no("Cash buyer — no pre-approval to go stale.")
  if (input.inActiveDeal) return no("Buyer is in an active deal — financing-pit-stop owns the financing window.")
  if (!input.preApprovalExpiresAt) return no("No pre-approval expiration on file.")

  const daysToExpiry = Math.floor((new Date(input.preApprovalExpiresAt).getTime() - new Date(input.now).getTime()) / 86_400_000)

  // Quiet gate: a recently-touched buyer is being worked — don't pile on.
  const quiet = !input.lastContactedAt ||
    (new Date(input.now).getTime() - new Date(input.lastContactedAt).getTime()) / 86_400_000 >= QUIET_DAYS
  if (!quiet) return { ...base, eligible: false, urgency: daysToExpiry < 0 ? "expired" : "expiring", daysToExpiry, reason: "Buyer was recently contacted — their agent is already on it.", agentBrief: "", buyerOutreach: "" }

  if (daysToExpiry > EXPIRING_WINDOW_DAYS) return no("Pre-approval still has a healthy runway.")

  const expired = daysToExpiry < 0
  const urgency: PreApprovalUrgency = expired ? "expired" : "expiring"

  const agentBrief = expired
    ? `${buyerLabel(input)}'s mortgage pre-approval EXPIRED ${Math.abs(daysToExpiry)} day(s) ago and they've gone quiet. Right now they can't make a competitive offer. Re-engage to refresh their financing and re-qualify — recommend a quick call so they're offer-ready again before they drift to another agent.`
    : `${buyerLabel(input)}'s pre-approval expires in ${daysToExpiry} day(s) and they've gone quiet. A gentle "let's keep you offer-ready" nudge refreshes their financing before it lapses.`

  const buyerOutreach = expired
    ? `Quick heads-up — your mortgage pre-approval has expired, which means we'd want to refresh it before making any offers (sellers look for a current pre-approval). The good news: it's usually a fast update with your lender. Want me to connect you so you're ready to move the moment the right home shows up?`
    : `Just keeping you offer-ready — your mortgage pre-approval is about to expire. A quick refresh with your lender keeps you in a strong position when the right home comes along. Want me to help line that up?`

  return { eligible: true, urgency, daysToExpiry, quiet, recommendCall: expired, agentBrief, buyerOutreach, reason: expired ? "Pre-approval expired + buyer quiet — re-qualify now." : "Pre-approval expiring soon + buyer quiet — refresh." }
}

const ACTIVE_DEAL_STATUSES: readonly string[] = TRANSACTION_STATUSES_OPEN

export async function runStalePreApprovalReengage(input: PreApprovalReengageRunInput, client?: Svc): Promise<PreApprovalReengageRunResult> {
  const svc = client ?? createServiceClient()
  const now = input.now ?? new Date().toISOString()
  const out: PreApprovalReengageRunResult = { scanned: 0, reengaged: 0, callsRouted: 0 }

  const horizon = new Date(new Date(now).getTime() + EXPIRING_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)

  // Non-cash pre-approvals expiring within the window (or already expired).
  const { data: profiles } = await svc
    .from("buyer_financial_profiles")
    .select("id, contact_id, agent_user_id, is_cash_buyer, pre_approval_expires_at")
    .eq("brokerage_id", input.brokerageId)
    .not("contact_id", "is", null)
    .not("pre_approval_expires_at", "is", null)
    .neq("is_cash_buyer", true)
    .lte("pre_approval_expires_at", horizon)
    .limit(300)

  for (const p of (profiles ?? []) as any[]) {
    out.scanned++

    // Contact: name + last-touch (quiet gate) + still a live buyer.
    const { data: contact } = await svc
      .from("contacts")
      .select("id, first_name, last_name, status, last_contacted_at, agent_id")
      .eq("id", p.contact_id)
      .maybeSingle()
    if (!contact) continue
    const c = contact as any
    if (c.status && ["archived", "inactive"].includes(c.status)) continue

    // In an active deal? financing-pit-stop owns those — skip here.
    const { count: dealCount } = await svc
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .or(`contact_id.eq.${p.contact_id},buyer_contact_id.eq.${p.contact_id}`)
      .in("status", ACTIVE_DEAL_STATUSES)
    const inActiveDeal = (dealCount ?? 0) > 0

    const buyerName = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || null
    const plan = planPreApprovalReengage({
      preApprovalExpiresAt: p.pre_approval_expires_at,
      now,
      lastContactedAt: c.last_contacted_at ?? null,
      isCashBuyer: p.is_cash_buyer === true,
      inActiveDeal,
      buyerName,
    })
    if (!plan.eligible || input.escalate === false) continue

    const r = await reengage(svc, {
      brokerageId: input.brokerageId,
      contactId: p.contact_id,
      agentUserId: p.agent_user_id ?? c.agent_id ?? null,
      plan,
      copyGenerator: input.copyGenerator,
    })
    if (r.proposed) out.reengaged++
    if (r.callRouted) out.callsRouted++
  }

  return out
}

async function reengage(
  svc: Svc,
  args: { brokerageId: string; contactId: string; agentUserId: string | null; plan: PreApprovalReengagePlan; copyGenerator?: CopyGenerator },
): Promise<{ proposed: boolean; callRouted: boolean }> {
  const { plan } = args
  // IDEMPOTENCY: one re-engage per (contact, urgency) keyed in the proposal rationale.
  const dedupeKey = `STALE PRE-APPROVAL — contact:${args.contactId}:${plan.urgency}`
  const { data: prior } = await svc
    .from("agent_client_messages")
    .select("id")
    .eq("brokerage_id", args.brokerageId)
    .eq("entity_id", args.contactId)
    .ilike("rationale", `${dedupeKey}%`)
    .limit(1)
    .maybeSingle()
  if (prior) return { proposed: false, callRouted: false }

  const { loadContactPersona } = await import("@/lib/kernel/ai-copy")
  const persona = await loadContactPersona(svc, args.contactId).catch(() => ({ audience: "buyer" as const }))
  const draft = await generatePersonaCopy(
    {
      goal: "a brief, helpful, no-pressure message to a buyer whose mortgage pre-approval has expired (or is about to) — explain why a refresh matters to stay offer-ready, and offer to connect them with their lender",
      facts: [plan.buyerOutreach],
      channel: "portal",
      persona: { ...persona, audience: "buyer", situation: "buyer's mortgage pre-approval is stale" },
      words: 85,
    },
    { body: plan.buyerOutreach },
    { generator: args.copyGenerator },
  )

  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const proposed = await proposeClientMessage(
    {
      brokerageId: args.brokerageId,
      agentKind: "shopping_agent",
      entityType: "contact",
      entityId: args.contactId,
      recipientContactId: args.contactId,
      audience: "buyer",
      subject: "Let's keep you offer-ready — quick financing refresh",
      body: draft.body,
      rationale: `${dedupeKey} — ${plan.daysToExpiry}d to expiry. ${plan.agentBrief}`,
      channel: "portal",
    },
    svc,
  )

  let callRouted = false
  if (plan.recommendCall) {
    try {
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      const sig = await publishManagerSignal({
        brokerageId: args.brokerageId, fromManager: "shopping_agent", toManager: "ai_isa",
        signalType: "stale_preapproval_reengage",
        message: `${plan.agentBrief} Recommend a re-qualification call.`,
        entityType: "contact", entityId: args.contactId,
        payload: { urgency: plan.urgency, daysToExpiry: plan.daysToExpiry },
      }, svc)
      callRouted = sig.ok
    } catch { /* best-effort */ }
  }

  return { proposed: proposed.ok, callRouted }
}
