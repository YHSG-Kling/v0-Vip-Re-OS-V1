"use server"

import { generateTextRouted as generateText } from "@/lib/ai/models"
// THE SPEND ACTOR. Every export in this "use server" file is a public HTTP
// endpoint, so the AI cost ledger's tenant can only come from the SESSION
// (CLAUDE.md §4) — never from an id the caller supplied.
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

/**
 * Generic AI insight generator for page-level context.
 * Uses AI SDK directly — no contactId required.
 * Called from client components via server action.
 */
export async function generatePageInsight({
  context,
  question,
}: {
  context: string
  question: string
}): Promise<{ success: boolean; insight?: string; error?: string }> {
  try {
    // Tenant for the AI cost ledger — SESSION (§4). This action takes no id at
    // all, so the session is the only honest payer.
    const spendActor = await getStaffAgentContext()
    // wave 159 (159F6): a brokerage staff tool — a refused or signed-out seat spends nothing
    if (!spendActor.isAuthenticated || !spendActor.brokerageId) return { success: false, error: "Page insights are for brokerage staff. Sign in with a staff account." }
    return await ledgered(spendActor, { action: "ai.page_insight.generate", subject: { type: "user", id: spendActor.userId }, riskClass: "LOW_RISK_WRITE" }, async () => {
    const { text } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      system:
        "You are a concise real estate business coach. Respond in 2-3 sentences maximum. Be specific and actionable. No bullet points.",
      messages: [
        {
          role: "user",
          content: `Context:\n${context}\n\nQuestion: ${question}`,
        },
      ],
    })
    return { success: true, insight: text.trim() }
    })
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Failed to generate insight" }
  }
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
