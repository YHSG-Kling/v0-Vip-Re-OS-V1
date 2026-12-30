/**
 * lib/intelligence/coaching-view.ts — ONE receipt per coaching page view (wave 160, lane F7). The page loads up to ten buyer
 * cards through the session door, and each left its own receipt. A view now claims one receipt naming every card once; inside
 * it the door (app/actions/buyer-coaching.ts) records nothing of its own. Server-only state: nothing a caller sends can put a
 * request "inside a view", and a card not named on the view's receipt still gets its own.
 */
import { AsyncLocalStorage } from "node:async_hooks"
import { randomUUID } from "node:crypto"
import { ledgerSessionAction } from "@/lib/kernel/action-ledger"
import type { LedgerClient } from "@/lib/kernel/action-ledger"

const view = new AsyncLocalStorage<{ key: string; items: Set<string> }>()
const viewKey = (brokerageId: string, userId: string) => `${brokerageId}:${userId}`

export function coveredByCoachingView(brokerageId: string, userId: string, item: string): boolean {
  const v = view.getStore()
  return !!v && v.key === viewKey(brokerageId, userId) && v.items.has(item)
}

/** `items` is "kind:id" per card. No items, no receipt. A receipt that cannot be claimed loads nothing (ok: false). */
export async function withCoachingViewReceipt<T>(
  who: { brokerageId: string; userId: string },
  items: string[],
  load: () => Promise<T>,
  opts?: { client?: LedgerClient },
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  const named = [...new Set(items)]
  if (named.length === 0) return { ok: true, value: await load() }
  const run = async () => ({ success: true as const, value: await view.run({ key: viewKey(who.brokerageId, who.userId), items: new Set(named) }, load) })
  const out = (await ledgerSessionAction(
    { brokerageId: who.brokerageId, action: "coaching.page.view", actor: { type: "user", userId: who.userId }, subject: { type: "user", id: who.userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", idempotencyKey: `coaching.view:${viewKey(who.brokerageId, who.userId)}:${randomUUID()}`, detail: { items: named } },
    run, opts,
  )) as { success: boolean; value?: T; error?: string }
  return out.success ? { ok: true, value: out.value as T } : { ok: false, error: out.error ?? "the view could not be recorded" }
}
