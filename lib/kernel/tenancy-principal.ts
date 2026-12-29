/**
 * lib/kernel/tenancy-principal.ts
 *
 * WHO GOVERNS THIS TENANCY — the ONE tier-parity rule (owner directive:
 * every tenancy shape gets the same trust system; governance never
 * belongs to an org chart the tenant doesn't have):
 *
 *   · broker / broker_admin / broker_owner / admin — always principals.
 *   · solo_agent tier — the agent IS the principal (their own shop).
 *   · team tier — the team lead (teams.team_lead_id → their agents row).
 *   · brokerage / multi_location tiers — broker/admin only.
 *
 * Shared by the Earned Autonomy grant actions and every onboarding /
 * governance surface that needs "may this user decide for the tenancy?"
 * — one rule, no drift. NOT server-only (simulator-driven).
 */

import type { SupabaseClient } from "@supabase/supabase-js"

type Svc = SupabaseClient<any, any, any>

// Role input must be users.user_type (case-insensitive): the legacy users.role
// column holds title-cased junk live ('Admin', 'Lender') and never feeds this.
// broker_admin is a legacy INPUT spelling (canonicalizes to broker, never stored).
// super_admin/superadmin are dropped — neither is storable as users.user_type
// (0 live rows), and platform staff is a platform_role question, not a tenancy one.
// team_lead is deliberately NOT here: team-tier leads pass via the
// teams.team_lead_id FK fallback below (tenancy grain, m472/m473).
export const PRINCIPAL_ROLES = new Set(["broker", "broker_admin", "broker_owner", "admin"])

// WAVE 159 (lane 159A0b, §7.1 item 10): the seats a SOLO shop's principal can hold — the agent who IS the shop (and a lead,
// should the one person be typed so). Every other seat of a solo tenant (a contact, a vendor, the AI ISA seat, a coordinator,
// a system seat) is NOT the principal of the shop it sits in.
const SOLO_PRINCIPAL_SEATS: ReadonlySet<string> = new Set(["agent", "team_lead", "team_leader"])

/**
 * WAVE 159 (lane 159A0b, §7.1 item 10 — "tenancy-principal fails open"). Three ways this answered YES without knowing:
 *   · a REFUSED brokerages read resolved as no row, and no row defaulted the tier to 'solo_agent';
 *   · a missing or null plan_tier defaulted to 'solo_agent' too;
 *   · on a solo tier EVERY seat was the principal — a contact or a vendor seat of a solo shop governed it (autonomy grants,
 *     onboarding decisions, tenant webhooks, contact reassignment, the quarterly review…).
 * Now a refused read, a missing tenant row and an unknown tier each answer NO (fail closed — "nobody checked" is never
 * "checked and fine"); the solo tier admits only the shop's agent seat; the team tier's lead read is error-checked. The
 * roster seats (PRINCIPAL_ROLES) are unchanged.
 */
export async function isTenancyPrincipal(
  svc: Svc,
  input: { userId: string; brokerageId: string; role: string },
): Promise<boolean> {
  if (!input?.userId || !input?.brokerageId) return false
  const role = String(input.role ?? "").toLowerCase()
  if (PRINCIPAL_ROLES.has(role)) return true
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("plan_tier").eq("id", input.brokerageId).maybeSingle()
  if (brkErr || !brk) return false
  const tier = String((brk as { plan_tier?: string | null }).plan_tier ?? "")
  if (tier === "solo_agent") return SOLO_PRINCIPAL_SEATS.has(role)
  if (tier === "team") {
    // team_lead_id is users.id (FK auth.users(id) per scripts/230; written as
    // authUserId in lib/kernel/users.ts, read as .eq(team_lead_id, userId) by the
    // team-lead brief). The prior code matched it against the caller's agents.id,
    // which never equals a users.id — so a team lead was silently denied principal
    // status and locked out of governing their own team. Compare against userId.
    const { data: lead, error: leadErr } = await svc.from("teams").select("id")
      .eq("brokerage_id", input.brokerageId).eq("team_lead_id", input.userId)
      .is("deleted_at", null).limit(1).maybeSingle()
    if (leadErr) return false
    return !!lead
  }
  return false
}
