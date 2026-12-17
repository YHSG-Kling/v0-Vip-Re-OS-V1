/**
 * scripts/preview/rpc.ts — how the preview fixture backend answers `/rest/v1/rpc/<fn>` (wave 159, round Z, lane ZP).
 *
 * The default is a SAFE EMPTY answer (JSON null → supabase-js `data: null, error: null`): a page that calls an RPC the
 * fixture does not model renders its "nothing yet" state, never a fabricated figure. The handful of identity helpers the
 * pages and policies lean on answer from the fixture rows. No RPC ever writes, sends or calls a provider.
 * NEVER imported by app/ or lib/.
 */

import type { Db } from "./postgrest"

export interface RpcCtx { db: Db; userId: string | null; role: "service" | "user" | "anon" }

const userRow = (ctx: RpcCtx) => (ctx.userId ? (ctx.db.users ?? []).find((u) => u.id === ctx.userId) : undefined)

const HANDLERS: Record<string, (args: Record<string, any>, ctx: RpcCtx) => unknown> = {
  current_user_type: (_a, ctx) => userRow(ctx)?.user_type ?? null,
  current_user_brokerage_id: (_a, ctx) => userRow(ctx)?.brokerage_id ?? null,
  get_user_brokerage_id: (_a, ctx) => userRow(ctx)?.brokerage_id ?? null,
  is_platform_admin: (_a, ctx) => ["superadmin", "admin"].includes(String(userRow(ctx)?.platform_role ?? "")),
  is_lead_visible_role: (_a, ctx) => ["broker", "broker_admin", "broker_owner", "team_lead", "admin", "isa"].includes(String(userRow(ctx)?.user_type ?? "")),
}

/** Functions whose callers read `data` as a LIST — answered `[]` rather than null. Extended as pages show the need. */
const LIST_RPCS = new Set<string>([])

export function rpcAnswer(fn: string, args: Record<string, any>, ctx: RpcCtx): { status: number; body: unknown } {
  const h = HANDLERS[fn]
  if (h) return { status: 200, body: h(args, ctx) ?? null }
  return { status: 200, body: LIST_RPCS.has(fn) ? [] : null }
}
