"use server"

/**
 * app/actions/quarterly-review.ts — thin principal-gated wrapper over the
 * ONE QBR loader (lib/intelligence/quarterly-review-loader.ts) shared with
 * the spoken quarterly_review verb. Tier-parity principal access.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isTenancyPrincipal } from "@/lib/kernel/tenancy-principal"
import { loadQuarterlyReview } from "@/lib/intelligence/quarterly-review-loader"
import type { QuarterlyReview } from "@/lib/intelligence/quarterly-review"
import type { PulseEntry } from "@/lib/intelligence/adoption-pulse"

export async function getQuarterlyReviewAction(): Promise<
  | { ok: true; review: QuarterlyReview; pulse: PulseEntry[] }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }
  // user_type, never legacy users.role — PRINCIPAL_ROLES is user_type vocabulary.
  const { data: me } = await supabase.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  const brokerageId = (me as any)?.brokerage_id as string | null
  if (!brokerageId) return { ok: false, error: "No brokerage" }
  const svc = createServiceClient()
  const principal = await isTenancyPrincipal(svc, { userId: user.id, brokerageId, role: String((me as any)?.user_type ?? "") })
  if (!principal) return { ok: false, error: "Principals only" }
  // Z01 (wave 159 round QZ, lane AU — "the office broker sees tenant-wide items (the quarterly review …)"). The review is the
  // TENANT's: every closing, every agent's adoption pulse, the whole brokerage's quarter. A roster seat is a principal by seat,
  // but on a tenant of two or more active offices an office broker's reach is their offices (owner, 2026-12-03: "owners should be
  // tenant wide and brokers should be per location"). The ONE scope rule the record gates ask (lib/kernel/resolve-user-office.ts
  // resolveRecordGateScope) decides HERE, at the data source — the Command Center's card was hidden for them, but this public
  // endpoint still answered with the tenant's figures. A narrowed scope refuses; a scope that cannot be read refuses (fail closed).
  // Single-office, team and solo tenants have nothing to narrow and keep the review. The Command Center hangs the coverage card and
  // the acting-as log on this answer, so they follow it.
  const { resolveRecordGateScope } = await import("@/lib/kernel/resolve-user-office")
  const reach = await resolveRecordGateScope(svc, { userId: user.id, brokerageId })
  if (!reach.ok) return { ok: false, error: `Your reach in this brokerage could not be confirmed (${reach.error})` }
  if (reach.narrowed) return { ok: false, error: "The quarterly review covers the whole brokerage; your view is your own offices or teams" }

  const { review, pulse } = await loadQuarterlyReview(svc, brokerageId)
  return { ok: true, review, pulse }
}
