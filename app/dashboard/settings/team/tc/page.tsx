import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { TCSettingsClient } from "./tc-settings-client"

export const metadata = { title: "Transaction Coordinators | Team Settings" }

export default async function TCSettingsPage() {
  // Kernel OS: getAgentContext — canonical identity resolution
  // Self-healing identity: an agent who reached this page without a brokerage/agents row is
  // PROVISIONED in place rather than bounced to onboarding (the "bounce" class in the live
  // walkthrough). The redirect below now only fires for an account that genuinely cannot
  // self-provision — a pending brokerage invite, or a staff user whose brokerage comes from
  // their org. Idempotent: a no-op for an already-anchored user.
  const ctx = await ensureAgentContextInPlace()
  if (!ctx.isAuthenticated) redirect("/login")

  if (!ctx.brokerageId) return (
    <div className="p-6 text-red-600 text-sm">No brokerage found. Please contact your administrator.</div>
  )
  // TRUE ADMIN GATE (operational: team/TC settings) — repointed to the ONE
  // tenant roster (it accepts every legacy input spelling the canonicalizer
  // does). 'superadmin' was dead: 0 live rows store that users.user_type.
  if (!isAdminOrBroker({ user_type: ctx.userType })) return (
    <div className="p-6 text-red-600 text-sm">
      You do not have permission to access this page. Only brokers and admins can manage TC settings.
    </div>
  )

  const supabase = await createClient()
  // alias for downstream usage
  const userData = { brokerage_id: ctx.brokerageId }

  // Fetch all transaction coordinators for this brokerage
  const { data: coordinators } = await supabase
    .from("transaction_coordinators")
    .select("*")
    .eq("brokerage_id", userData.brokerage_id)
    .order("display_name")

  // Fetch users who could be TCs (for the dropdown)
  const { data: users } = await supabase
    .from("users")
    .select("id, first_name, last_name, email, role")
    .eq("brokerage_id", userData.brokerage_id)
    .order("first_name")

  // Fetch all transactions for assignment
  const { data: transactions } = await supabase
    .from("transactions")
    .select("id, property_address, status, stage, close_date, agent_id")
    .eq("brokerage_id", userData.brokerage_id)
    .not("status", "in", "(closed,cancelled)")
    .order("close_date")

  // Fetch the assignments. An assignment whose access was ENDED (m1415 ended_at / ended_by — a reassignment ends the previous
  // primary's row and keeps it as history) is not a current one: it used to be read as current here, so the old coordinator
  // still showed the deal and the deal never showed as unassigned. Live rows are the current list; ended rows are shown as
  // history with who ended them and when. Before m1415 there is no ended_at: the bare read keeps primaries only, as the
  // live read in lib/auth/agent-work-oversight.ts readLiveAssignmentRows does (fail closed).
  const withEnded = await supabase
    .from("transaction_assignments")
    .select("id, transaction_id, coordinator_id, is_primary, assigned_at, ended_at, ended_by")
    .eq("brokerage_id", userData.brokerage_id)
  const bare = withEnded.error
    ? await supabase
        .from("transaction_assignments")
        .select("id, transaction_id, coordinator_id, is_primary, assigned_at")
        .eq("brokerage_id", userData.brokerage_id)
    : null
  if (withEnded.error) console.error("[tc-settings] assignment read with ended_at refused:", withEnded.error.message)
  if (bare?.error) console.error("[tc-settings] assignment read refused:", bare.error.message)
  type AssignmentRow = { id: string; transaction_id: string; coordinator_id: string; is_primary: boolean; assigned_at: string; ended_at?: string | null; ended_by?: string | null }
  const assignmentRows = ((bare ? bare.data : withEnded.data) ?? []) as AssignmentRow[]
  const assignments = bare ? assignmentRows.filter((a) => a.is_primary === true) : assignmentRows.filter((a) => !a.ended_at)
  const endedAssignments = bare
    ? []
    : assignmentRows
        .filter((a) => !!a.ended_at)
        .sort((x, y) => String(y.ended_at).localeCompare(String(x.ended_at)))
        .map((a) => ({ id: a.id, transaction_id: a.transaction_id, coordinator_id: a.coordinator_id, ended_at: String(a.ended_at), ended_by: a.ended_by ?? null }))

  // COORDINATOR POOLS (wave 159 round Y, lane Y5, G159-N12). Who may set a pool, and over which offices and agents, is the ONE
  // assignment seat gate (lib/transactions/tc-pool.ts authorizeTcAssigner → resolveAgentWorkListScope) — the same gate the save
  // door runs, so the editor offers exactly what the door accepts. A seat it refuses (the compliance officer's read-only scope)
  // sees the pools and cannot change them. Gate passed above; the scope read runs on the service client, tenant-pinned.
  const pools = await readPoolSettings(ctx.userId, ctx.brokerageId, ctx.userType ?? null)

  return (
    <TCSettingsClient
      coordinators={coordinators || []}
      users={users || []}
      transactions={transactions || []}
      assignments={assignments}
      endedAssignments={endedAssignments}
      brokerageId={userData.brokerage_id}
      pools={pools}
    />
  )
}

async function readPoolSettings(userId: string, brokerageId: string, userType: string | null) {
  const tc = await import("@/lib/transactions/tc-pool")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const methods = tc.TC_POOL_METHODS.map((value) => ({ value, label: tc.TC_POOL_METHOD_LABELS[value] }))
  const sides = tc.TC_DEAL_TYPES.map((value) => ({ value, label: tc.TC_DEAL_TYPE_LABELS[value] }))
  const empty = { canEdit: false, note: "", tenantScope: tc.TC_POOL_TENANT_SCOPE, scopes: [] as Array<{ value: string; label: string }>, agents: [] as Array<{ id: string; name: string; officeId: string | null }>, methods, sides, current: {} as Record<string, import("@/lib/transactions/tc-pool").TcPool>, invalid: [] as Array<{ scope: string; error: string }> }
  const policy = await tc.readTcPoolPolicy(svc, brokerageId)
  if (!policy.ok) return { ...empty, note: policy.error }
  const assigner = await tc.authorizeTcAssigner(svc, { userId, brokerageId, userType })
  if (!assigner.ok) return { ...empty, current: policy.policy.pools, invalid: policy.invalid, note: assigner.error }
  const s = assigner.scope
  const scopes = [
    ...(s.kind === "tenant" ? [{ value: tc.TC_POOL_TENANT_SCOPE, label: "Whole brokerage (every office without its own pool)" }] : []),
    ...s.locationIds.map((id) => ({ value: id, label: s.officeNames[id] ?? "Unnamed office" })),
  ]
  const agentRows = s.agentIds.length
    ? await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", s.agentIds)
    : { data: [], error: null }
  if (agentRows.error) return { ...empty, current: policy.policy.pools, invalid: policy.invalid, note: `Your agents could not be read: ${agentRows.error.message}` }
  const userIds = ((agentRows.data ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((u): u is string => !!u)
  const people = userIds.length
    ? await svc.from("users").select("id, first_name, last_name").eq("brokerage_id", brokerageId).in("id", userIds)
    : { data: [], error: null }
  if (people.error) return { ...empty, current: policy.policy.pools, invalid: policy.invalid, note: `Your agents could not be read: ${people.error.message}` }
  const nameOf = new Map(((people.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).map((u) => [u.id, `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim()]))
  const agents = ((agentRows.data ?? []) as Array<{ id: string; user_id: string | null }>)
    .map((a) => ({ id: a.id, name: (a.user_id && nameOf.get(a.user_id)) || "Unnamed agent", officeId: s.agentOffice[a.id] ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { ...empty, canEdit: true, scopes, agents, current: policy.policy.pools, invalid: policy.invalid }
}
