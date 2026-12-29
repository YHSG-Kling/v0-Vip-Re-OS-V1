import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { UsersManagementClient, BusinessAdminHub } from "./users-management-client"; import { resolveSessionSeatWords } from "@/lib/kernel/resolve-user-office"
import { getSeatLedgerAction, getBillingAdminAction } from "@/app/actions/billing"
import { getResponsibilityBoardAction } from "@/app/dashboard/settings/offices/actions"
import { SsoConnectionCard } from "./sso-connection-card"
import { BrokerageAdoptionCard, DealMobilityCard } from "./brokerage-adoption-card"
import { listDealMobilityChoicesAction } from "@/app/actions/brokerage-transfer"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isNotCountedRow } from "@/lib/kernel/seat-usage"
// Read on the SERVER so the ~1600-line generated vocabulary cache stays out of
// the client bundle; only the ~15 admissible user_type strings cross.
import { CHECK_VOCABULARIES } from "@/scripts/check-vocabularies"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

/**
 * WAVE 159 round QZ (lane FI — the review's settings-users--error: "the broker OWNER's read was refused … the page shows the
 * role-denial copy … a read failure is presented as a role refusal"). A refused read of the caller's own row is NOT evidence of
 * their role: `profile?.user_type ?? "agent"` turned "we could not read you" into "you are an agent" and told an owner the page
 * was not open to them. Now the two states are distinct: a refusal renders this page's own header with "we couldn't load" and a
 * way to try again; RoleGateNotice is said only to a role that was READ and is not on the tenant-admin roster. Nothing is shown
 * from the roster either way (fail closed).
 */
function BusinessAdminUnavailable({ tenantName, detail }: { tenantName: string | null; detail: string }) {
  return (
    <div className="space-y-6" data-testid="business-admin-unavailable">
      <header className="rounded-xl bg-vip-midnight px-5 py-5 text-vip-porcelain sm:px-6">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-vip-champagne">Settings{tenantName ? ` · ${tenantName}` : ""}</p>
        <h1 className="font-display mt-1 text-2xl font-semibold sm:text-3xl">Business administration</h1>
        <p className="mt-1 max-w-3xl text-sm text-vip-porcelain/80">People, roles, seats and billing{tenantName ? ` for ${tenantName}` : ""}.</p>
      </header>
      <section role="alert" aria-labelledby="admin-unavailable-title" className="mx-auto max-w-xl space-y-3 rounded-lg border border-vip-sand bg-white p-6 text-center">
        <h2 id="admin-unavailable-title" className="text-base font-semibold text-vip-midnight">We couldn&apos;t load your people and seats right now.</h2>
        <p className="text-sm text-muted-foreground">Nothing was changed. {detail}</p>
        <div className="flex flex-col items-center justify-center gap-2 pt-1 sm:flex-row">
          <a href="/settings/users" className="inline-flex min-h-touch items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Try again</a>
          <a href="/support" className="inline-flex min-h-touch items-center justify-center rounded-xl px-4 text-sm font-medium text-vip-blue underline-offset-2 hover:underline">Contact support</a>
        </div>
      </section>
    </div>
  )
}

export default async function SettingsUsersPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect("/login")

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  if (profileError) {
    // The tenant's NAME only, for the heading — through the caller's own role grant (a self read), never used to admit anyone.
    console.error(`[settings/users] own profile read refused for ${user.id}: ${profileError.message}`)
    let tenantName: string | null = null
    // A seat can hold several grants (CLAUDE.md §4: roles, memberships and seats stay distinct). Picking one with .limit(1)
    // and no order named an arbitrary tenant; the heading names a tenant only when every grant names the same one.
    const { data: grants, error: grantError } = await supabase.from("user_role_assignments").select("brokerage_id").eq("user_id", user.id).not("brokerage_id", "is", null)
    if (grantError) console.error(`[settings/users] role grant read refused for ${user.id}: ${grantError.message}`)
    const grantTenants = [...new Set(((grants ?? []) as Array<{ brokerage_id?: string | null }>).map((g) => g.brokerage_id).filter((b): b is string => !!b))]
    const grantBrokerageId = grantTenants.length === 1 ? grantTenants[0] : null
    if (grantBrokerageId) {
      const { data: b, error: bError } = await supabase.from("brokerages").select("name").eq("id", grantBrokerageId).maybeSingle()
      if (bError) console.error(`[settings/users] brokerage name read refused: ${bError.message}`)
      tenantName = (b as { name?: string | null } | null)?.name ?? null
    }
    return <BusinessAdminUnavailable tenantName={tenantName} detail="Your account details could not be read, so your access could not be confirmed. Try again in a moment; if it keeps happening, contact support." />
  }

  // A MISSING row (not a refused read) is a seat with no tenant role: the role gate below says so.
  const userType = profile?.user_type ?? "agent"

  // Only admin/broker/superadmin can manage users
  if (!isAdminOrBroker({ user_type: userType })) {
    return <RoleGateNotice surface="Business administration" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  const brokerageId = profile?.brokerage_id

  // Tenant tier — drives the tier-aware role menu + invite dialog (same matrix
  // the canonical /dashboard/admin/users surface uses; no drift) — and the
  // tenant's name for the hero.
  const { data: tenant, error: tenantError } = brokerageId
    ? await supabase.from("brokerages").select("plan_tier, name").eq("id", brokerageId).maybeSingle()
    : { data: null, error: null }
  if (tenantError) console.error(`[settings/users] brokerage read refused: ${tenantError.message}`)
  const planTier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null
  const tenantName = (tenant as { name?: string | null } | null)?.name ?? null

  // TOMBSTONE (wave 159 round QZ, lane FI): the page's own roster read — `users` … `.eq("brokerage_id", brokerageId)`, which an
  // earlier round had already made fail closed when the caller had no tenant — is deleted. It fed a SECOND people list that read
  // the WHOLE tenant for every admin-class seat, a team lead included (owner ruling: a team lead sees and manages only their own
  // team). The one people list (app/settings/users/users-management-client.tsx UsersManagementClient) now reads the seat ledger
  // door below, which anchors the tenant on the SESSION and narrows a scoped viewer to the offices and teams they lead.

  // THE BUSINESS ADMINISTRATION HUB (wave 159 round QZ, lane QC1): seats and who pays, roles and assignments, subscription, seat
  // purchase, invoices — each read through its own gated server door (tenant from the SESSION; each refuses in words).
  const [ledger, billing, board] = await Promise.all([getSeatLedgerAction(), getBillingAdminAction(), getResponsibilityBoardAction()])
  // The "Not counted" tile and the rows that say "Not counted" are the same people, decided once (isNotCountedRow).
  const notCountedIds = (ledger.ledger?.rows ?? []).filter(isNotCountedRow).map((r) => r.userId)
  // Brokerage-wide work (adopting a workspace, a departing agent's deals, single sign-on) is for the whole-tenant view only;
  // a scoped viewer — a team lead — manages their own team here and nothing tenant-wide.
  const tenantWide = ledger.ok && ledger.scope === "tenant"
  const storableUserTypes = CHECK_VOCABULARIES.users?.user_type
  // The departing-agent card's pickers (lane TD): read through the gated door, on the server, only for the whole-tenant view.
  const mobilityChoices = tenantWide ? await listDealMobilityChoicesAction() : null

  // The header's jump chips reach the tenant-wide cards below the hub too (lane VC). Adoption is offered on the adoption door's
  // own predicate (getBrokerageAdoptionPanelAction: canManage is planTier !== "solo_agent"), so no chip points at a hidden card.
  const offersAdoption = tenantWide && planTier !== "solo_agent"
  const moreSections: Array<[string, string]> = !tenantWide ? [] : [
    ...(offersAdoption ? [["adoption", "Adopt an agent or team"] as [string, string]] : []),
    ["departing-deals", "Departing agents' deals"],
    ["sso", "Single sign-on"],
  ]

  return (
    <div className="space-y-6">
      <BusinessAdminHub
        ledger={ledger} billing={billing} board={board} viewerId={user.id} tenantName={tenantName} notCountedIds={notCountedIds}
        invite={{ callerRole: userType, brokerageId, tier: planTier, storableUserTypes }}
        moreSections={moreSections}
      >
        <UsersManagementClient
          ledger={ledger}
          notCountedIds={notCountedIds}
          currentUserId={user.id}
          tier={planTier} words={await resolveSessionSeatWords()}
          storableUserTypes={storableUserTypes}
        />
      </BusinessAdminHub>
      {tenantWide && (
        <>
          {/* Adoption of an independent agent / team — roster work (wave 141A); hidden on a solo plan. */}
          <div id="adoption"><BrokerageAdoptionCard /></div>
          <div id="departing-deals"><DealMobilityCard choices={mobilityChoices} /></div>
          {/* SSO / SAML — team access policy lives with team management. */}
          <div id="sso"><SsoConnectionCard /></div>
        </>
      )}
    </div>
  )
}
