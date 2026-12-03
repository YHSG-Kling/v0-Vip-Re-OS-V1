import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { UsersManagementClient } from "./users-management-client"; import { resolveSessionSeatWords } from "@/lib/kernel/resolve-user-office"
import { SsoConnectionCard } from "./sso-connection-card"
import { BrokerageAdoptionCard, DealMobilityCard } from "./brokerage-adoption-card"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
// Read on the SERVER so the ~1600-line generated vocabulary cache stays out of
// the client bundle; only the ~15 admissible user_type strings cross.
import { CHECK_VOCABULARIES } from "@/scripts/check-vocabularies"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

export default async function SettingsUsersPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect("/login")

  const { data: profile } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const userType = profile?.user_type ?? "agent"

  // Only admin/broker/superadmin can manage users
  if (!isAdminOrBroker({ user_type: userType })) {
    return <RoleGateNotice surface="User management" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  const brokerageId = profile?.brokerage_id

  // Tenant tier — drives the tier-aware role menu + invite dialog (same matrix
  // the canonical /dashboard/admin/users surface uses; no drift).
  const { data: tenant } = brokerageId
    ? await supabase.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
    : { data: null }
  const planTier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null

  // Fetch all users in the brokerage.
  //
  // ── THE FALSE ARM USED TO BE THE SAME QUERY WITHOUT THE TENANT PREDICATE ────
  // This read:
  //
  //     brokerageId ? …select(…).eq("brokerage_id", brokerageId)… : …select(…)…
  //
  // so an admin/broker whose users.brokerage_id is NULL — the entry gate above is
  // isAdminOrBroker(user_type), which never consults brokerage_id — was handed the
  // name, email and role of EVERY user on the platform, on a user-management screen
  // that also offers role edits. The two arms were the same query; only the tenant
  // boundary differed. CLAUDE.md §4: "a gate that cannot run must refuse, not pass".
  //
  // Fail closed: no tenant, no roster. Nothing here changes identity semantics on
  // public.users — the absent brokerage_id simply stops meaning "every tenant".
  const { data: users } = brokerageId
    ? await supabase
        .from("users")
        .select("id, email, first_name, last_name, user_type, created_at, brokerage_id")
        .eq("brokerage_id", brokerageId)
        .order("created_at", { ascending: false })
    : { data: null }

  return (
    <div className="space-y-6">
      <UsersManagementClient
        users={users ?? []}
        currentUserId={user.id}
        brokerageId={brokerageId}
        callerRole={userType}
        tier={planTier} words={await resolveSessionSeatWords()}
        storableUserTypes={CHECK_VOCABULARIES.users?.user_type}
      />
      {/* Adoption of an independent agent / team — roster work (wave 141A); hidden on a solo plan. */}
      <BrokerageAdoptionCard />
      <DealMobilityCard />
      {/* SSO / SAML — team access policy lives with team management. */}
      <SsoConnectionCard />
    </div>
  )
}
