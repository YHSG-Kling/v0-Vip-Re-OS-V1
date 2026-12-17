/**
 * lib/kernel/command-center-entry.ts — WHO THE COMMAND CENTER ADMITS: the ONE rule (wave 159 round QZ, lane FC).
 *
 * The rule is the Command Center page's own entry gate (app/dashboard/admin/command-center/page.tsx, the `mayEnter` block),
 * carried here (verbatim but for ONE fail-closed correction, marked below) so a second reader can ask it without restating
 * it (CLAUDE.md §1 law 2, one canonical path):
 *   · every seat on the tenant admin roster enters (isAdminOrBroker — TENANT_ADMIN_USER_TYPES, platform staff included, whose
 *     seat is user_type 'admin');
 *   · on a MULTI-LOCATION tenant, a seat whose hierarchy scope is wider than its own work (an office head, a team lead by the
 *     C34 facts) enters (resolveEgressScopeForViewer → multiLocation && scope.kind !== "agent");
 *   · otherwise the TIER decides: a solo_agent tenant's seat enters (tier parity — a solo agent IS their own broker), a team
 *     tenant's team lead (teams.team_lead_id = the session's users.id) enters; a REFUSED tier read grants nothing by tier
 *     (fail closed — it once decayed to "solo_agent" and let anyone in), and here neither does a missing or NULL tier.
 *
 * Readers: the badge route (app/api/dashboard/badge-counts/route.ts → `command_center`, which the shell's menu reads through
 * navigation-config.ts withoutRefusedCommandCenter — the agent's menu stops offering a page that refuses them). The page keeps
 * its inline copy until the Command Center lane swaps it for a call to this function (CROSS-LANE, wave 159 round QZ report
 * 159FC): the function returns the facts the page reuses below its gate (viewerScope, planTier, planTierRefused) for that swap.
 *
 * Every id comes from the SESSION (the caller's auth user and their users row) — never a parameter a client chose. Every read's
 * `{ error }` is read; a read that cannot run refuses (fail closed).
 */
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { resolveEgressScopeForViewer } from "@/lib/kernel/egress-scope"

type Svc = any

interface CommandCenterEntry {
  /** May this seat open the Command Center? */
  mayEnter: boolean
  /** Platform staff (both identity columns — isPlatformSuperadminIdentity). */
  isPlatform: boolean
  /** The viewer's egress scope, when it was resolved (a tenant seat that is not platform staff); null otherwise. */
  viewerScope: Awaited<ReturnType<typeof resolveEgressScopeForViewer>> | null
  /** brokerages.plan_tier, when read. */
  planTier: string | null
  /** True when the plan-tier read was refused (the tier then grants nothing). */
  planTierRefused: boolean
}

/**
 * Resolve the entry verdict from the session's facts.
 *
 * `quick` (the badge route): a roster seat answers YES without reading the tenant — the page needs the facts below its gate, a
 * menu does not. The verdict is the same either way; only the facts returned beside it differ.
 */
export async function resolveCommandCenterEntry(
  svc: Svc,
  viewer: { userId: string; userType: string | null | undefined; platformRole: string | null | undefined; brokerageId: string | null | undefined },
  opts: { quick?: boolean } = {},
): Promise<CommandCenterEntry> {
  const userType = String(viewer.userType ?? "agent")
  const brokerageId = viewer.brokerageId ?? null
  const isPlatform = isPlatformSuperadminIdentity(userType, viewer.platformRole ?? null)
  let mayEnter = isAdminOrBroker({ user_type: userType })
  const out: CommandCenterEntry = { mayEnter, isPlatform, viewerScope: null, planTier: null, planTierRefused: false }
  if (mayEnter && opts.quick) return out
  if (!isPlatform && brokerageId) {
    out.viewerScope = await resolveEgressScopeForViewer(svc, { userType, userId: viewer.userId, brokerageId })
    if (!mayEnter && out.viewerScope.multiLocation && out.viewerScope.scope.kind !== "agent") mayEnter = true
    const { data: brk, error: brkErr } = await svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
    if (brkErr) { out.planTierRefused = true; console.error(`[command-center-entry] plan tier read refused: ${brkErr.message}`) }
    out.planTier = (brk as { plan_tier?: string | null } | null)?.plan_tier ?? null
  }
  if (!mayEnter && brokerageId) {
    // ONE CORRECTION to the page's copy: there a missing tenant row or a NULL plan_tier still decayed to "solo_agent" and
    // admitted any seat (only a REFUSED read was closed). An unknown tier grants nothing here — the same rule
    // lib/kernel/tenancy-principal.ts isTenancyPrincipal adopted in wave 159 (lane 159A0b, "tenancy-principal fails open").
    const tier = out.planTierRefused ? "" : String(out.planTier ?? "")
    if (tier === "solo_agent") mayEnter = true
    else if (tier === "team") {
      // teams.team_lead_id is users.id (FK auth.users(id)) — compared against the session's auth user id directly.
      const { data: lead, error: leadErr } = await svc.from("teams").select("id")
        .eq("brokerage_id", brokerageId).eq("team_lead_id", viewer.userId)
        .is("deleted_at", null).limit(1).maybeSingle()
      if (leadErr) console.error(`[command-center-entry] team-lead read refused: ${leadErr.message}`)
      else if (lead) mayEnter = true
    }
  }
  out.mayEnter = mayEnter
  return out
}
