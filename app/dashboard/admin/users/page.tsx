import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Users, AlertTriangle, Building2, ArrowRight, UserPlus } from "lucide-react"
import { InviteUserButton } from "./invite-user-button"
import { EditUserButton } from "./edit-user-button"
import { CreateAgentRecordButton } from "./create-agent-record-button"
import { seatCheck, parseSeatOverride, tierLabel, userTypeLabel, WORKSPACE_STAFF_ROLES } from "@/lib/kernel/tier-role-matrix"
import { VENDOR_CATEGORY_LABELS, type VendorCategory } from "@/lib/kernel/vendor-categories"
import { vendorSeatsForUser } from "@/lib/kernel/lender-linkage"
import { CHECK_VOCABULARIES } from "@/scripts/check-vocabularies"
import { resolveSeatUsage, resolveCatalogSeatLimits } from "@/lib/kernel/seat-usage"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { RoleGateNotice, SurfaceState } from "@/app/components/shared/role-gate-notice"
import { pluralize } from "@/lib/utils"
// The portal-client seat type — the SAME constant the contacts book counts portal logins against (lane SC).
import { PORTAL_CLIENT_USER_TYPE } from "@/lib/portal/portal-clients-read"

export const dynamic = "force-dynamic"

const ROLE_COLOR: Record<string, string> = {
  agent:               "bg-blue-100 text-blue-700",
  broker:              "bg-purple-100 text-purple-700",
  broker_owner:        "bg-purple-100 text-purple-800",
  broker_admin:        "bg-purple-50 text-purple-700",
  admin:               "bg-red-100 text-red-700",
  tc:                  "bg-orange-100 text-orange-800",
  isa:                 "bg-green-100 text-green-700",
  team_lead:           "bg-indigo-100 text-indigo-700",
  compliance_officer:  "bg-yellow-100 text-yellow-800",
  vendor:              "bg-gray-100 text-gray-700",
  contact:             "bg-slate-100 text-slate-700",
}

// Roles that require an agents domain record
const REQUIRES_AGENTS_ROW = new Set(["agent", "isa", "team_lead"])
// Roles that require a transaction_coordinators record
const REQUIRES_TC_ROW = new Set(["tc"])

/** The coordinator roster's own page — where an admin creates the coordinator profile a TC needs. */
const COORDINATOR_SETUP_HREF = "/dashboard/settings/team/tc"

const STAFF_TYPES = new Set<string>(WORKSPACE_STAFF_ROLES as readonly string[])

type Group = "staff" | "clients" | "vendors"
const GROUP_TITLE: Record<Group, string> = { staff: "Staff", clients: "Portal clients", vendors: "Vendors" }
const GROUP_NOTE: Record<Group, string> = {
  staff: "People who work in the brokerage. Producers hold a paid seat; coordinators, compliance and admin staff do not.",
  clients: "Buyers and sellers with a client portal. They never hold a seat and never see brokerage financials.",
  vendors: "Lenders, title companies and other partners with a vendor login. They never hold a seat.",
}

function groupOf(userType: string | null): Group {
  if (userType === PORTAL_CLIENT_USER_TYPE) return "clients"
  if (userType === "vendor") return "vendors"
  return "staff"
}

function fullName(u: { first_name: string | null; last_name: string | null; email: string | null }): string {
  return [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Unnamed person"
}

function joined(iso: string | null): string {
  if (!iso) return "Join date not recorded"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "Join date not recorded" : `Joined ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
}

export default async function AdminUsersPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  // Auth gate — use user_type (canonical), check maybeSingle to avoid throwing
  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  // A REFUSED profile read is not "you are an agent" (FP2 residual): the role is unknown, so the page shows nothing it gates
  // (fail closed) and SAYS it could not check, instead of telling an admin they lack access.
  if (profileError) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <SurfaceState
          kind="error"
          title="We couldn't check your access to User administration just now."
          detail="Nothing was changed and nothing is shown until your role can be read. This is not a refusal — reload to try again."
          next={{ label: "Try again", href: "/dashboard/admin/users" }}
        />
      </div>
    )
  }

  const callerType = profile?.user_type ?? "agent"
  if (!isAdminOrBroker({ user_type: callerType })) {
    return <RoleGateNotice surface="User administration" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  // SPLIT (console consolidation): the cross-tenant user listing belongs to the
  // god console. Platform staff get a link-out to the per-tenant user panels
  // instead of a cross-tenant directory here.
  if (callerType === "superadmin") {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card>
          <CardContent className="p-8 text-center space-y-4">
            <Building2 className="w-10 h-10 mx-auto text-muted-foreground" />
            <div>
              <h1 className="text-xl font-bold">Cross-tenant user management lives in the platform console</h1>
              <p className="text-sm text-muted-foreground mt-2">
                This page is the brokerage-scoped user directory for tenant admins.
                As platform staff, manage users per brokerage from the god console.
              </p>
            </div>
            <Link
              href="/dashboard/superadmin/brokerages"
              className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:underline"
            >
              Open Brokerages console
              <ArrowRight className="w-4 h-4" />
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Kernel guard: tenant admins must be anchored to a brokerage.
  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  // Load users — always scoped to the caller's brokerage (tenant anchor)
  const service = createServiceClient()

  // Tenant plan tier — drives the tier-aware invitable-role list (matrix in
  // lib/kernel/tier-role-matrix.ts; the invite server action enforces the same).
  // The name is the page's identity: whose people these are.
  const { data: tenant } = await service
    .from("brokerages")
    .select("name, plan_tier, billing_metadata")
    .eq("id", profile.brokerage_id)
    .maybeSingle()
  const planTier: string | null = tenant?.plan_tier ?? null
  const brokerageName: string | null = (tenant as { name?: string | null } | null)?.name?.trim() || null

  const { data: users, error: usersError } = await service
    .from("users")
    .select("id, first_name, last_name, email, user_type, status, brokerage_id, created_at, location_id, team_id")
    .is("deleted_at", null)
    .eq("brokerage_id", profile.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(200)
  const userList = (users ?? []) as Array<{
    id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null
    status: string | null; brokerage_id: string | null; created_at: string | null; location_id: string | null; team_id: string | null
  }>

  // Load domain record status for quick health check
  // agents rows and TC rows in a single query each
  const userIds = userList.map(u => u.id)

  // tenant anchor (scope burn-down): userIds come from the brokerage-scoped users
  // query above; additionally pin the agents lookup to the caller's brokerage
  // (superadmin never reaches this listing — it links out to the god console).
  const agentsQuery = service
    .from("agents")
    .select("user_id")
    .in("user_id", userIds)
    .eq("brokerage_id", profile.brokerage_id)

  const vendorUserIds = userList.filter((u) => u.user_type === "vendor").map((u) => u.id)
  const [agentRes, tcRes, locationsRes, teamsRes, vendorSeats] = await Promise.all([
    userIds.length ? agentsQuery : Promise.resolve({ data: [], error: null }),
    userIds.length
      ? service.from("transaction_coordinators").select("user_id").in("user_id", userIds).eq("brokerage_id", profile.brokerage_id)
      : Promise.resolve({ data: [], error: null }),
    service.from("locations").select("id, name").eq("brokerage_id", profile.brokerage_id),
    service.from("teams").select("id, name").eq("brokerage_id", profile.brokerage_id).is("deleted_at", null),
    Promise.all(vendorUserIds.map(async (id) => [id, await vendorSeatsForUser(service, id)] as const)),
  ])

  // A refused read is not "every account is complete" (CLAUDE.md §3, fail closed): the setup check says it could not run.
  const setupCheckRefused = !!(agentRes as { error: unknown }).error || !!(tcRes as { error: unknown }).error
  const agentUserIds = new Set(((agentRes.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))
  const tcUserIds    = new Set(((tcRes.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))
  // A refused office or team read is said (wave 159 QZ, lane FP2 — review C P2-7): it used to draw every placed person as unplaced.
  const placementRefused = !!(locationsRes as { error: unknown }).error || !!(teamsRes as { error: unknown }).error
  const officeName = new Map(((locationsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((l) => [l.id, l.name?.trim() || "Unnamed office"]))
  const teamName = new Map(((teamsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((t) => [t.id, t.name?.trim() || "Unnamed team"]))
  const vendorCategory = new Map<string, string | null>()
  for (const [id, seats] of vendorSeats) {
    const here = seats.find((s) => s.brokerageId === profile.brokerage_id) ?? null
    vendorCategory.set(id, here?.category ?? null)
  }

  function isDomainRecordMissing(u: { id: string; user_type: string | null }) {
    if (setupCheckRefused) return false
    const role = u.user_type ?? ""
    if (REQUIRES_AGENTS_ROW.has(role) && !agentUserIds.has(u.id)) return true
    if (REQUIRES_TC_ROW.has(role)     && !tcUserIds.has(u.id))    return true
    return false
  }

  /** Specifically the AGENTS-row gap — the one an admin can now repair in place.
   *  A missing transaction_coordinators row is a different record with a
   *  different writer and must not get this button. */
  function isAgentRecordMissing(u: { id: string; user_type: string | null }) {
    return !setupCheckRefused && REQUIRES_AGENTS_ROW.has(u.user_type ?? "") && !agentUserIds.has(u.id)
  }

  /** The coordinator-profile gap: its writer is the coordinator roster page, so the row links there. */
  function isCoordinatorProfileMissing(u: { id: string; user_type: string | null }) {
    return !setupCheckRefused && REQUIRES_TC_ROW.has(u.user_type ?? "") && !tcUserIds.has(u.id)
  }

  const incompleteCount = userList.filter(u => isDomainRecordMissing(u)).length
  const agentGaps = userList.filter((u) => isAgentRecordMissing(u))
  const coordinatorGaps = userList.filter((u) => isCoordinatorProfileMissing(u))

  // SEAT METER — the same math the invite gate enforces (Solo 2 · Team 5 ·
  // Brokerage/Multi unlimited; a seat = active SEAT_ROLES user, partners and
  // suspended users never count).
  // ONE resolver with Settings and the setup meter. Counting only user_type
  // under-counts: a user may hold a seat role by user_role_assignments without
  // their primary type being one, and a user with several roles is still ONE seat.
  // Its seatHolderIds are the people the count counted, so every row can say whether it holds a seat and the header
  // number reconciles row by row.
  const seatUsage = await resolveSeatUsage(service, profile.brokerage_id)
  const { seatCount } = seatUsage
  const seatHolders = new Set(seatUsage.ok ? seatUsage.seatHolderIds : [])
  // ONE resolution with the invite gate: the PLAN CATALOGUE
  // (subscription_tiers.max_agents) is the number, with the staff-set per-tenant
  // override on top of it. Reading the same catalogue the gate reads is what
  // keeps this meter from showing a limit the gate does not enforce.
  const catalogSeats = await resolveCatalogSeatLimits(service)
  // ── "IS THIS TENANT AT ITS LIMIT?" IS ASKED ONCE, NOT SPELLED TWICE ────────
  // seatCheck answers limit + at-capacity + "is this a staff override" in ONE
  // call, and it is computed BY seatDecision, so the number on this page and the
  // number the gate enforces cannot drift apart.
  const seats = seatCheck(planTier, seatCount, parseSeatOverride(tenant?.billing_metadata), catalogSeats.limits)
  const { limit: seatLimit, overridden: seatOverridden } = seats
  const openSeats = seatLimit === null ? null : Math.max(0, seatLimit - seatCount)

  /** The role a person READS — never a user_type key. A vendor is a vendor CATEGORY (CLAUDE.md §4), so it says which. */
  function roleLabel(u: { id: string; user_type: string | null }): string {
    if (u.user_type === "vendor") {
      const c = vendorCategory.get(u.id)
      const label = c ? VENDOR_CATEGORY_LABELS[c as VendorCategory] ?? userTypeLabel(c) : null
      return label ? `Vendor · ${label}` : "Vendor"
    }
    return userTypeLabel(u.user_type)
  }

  /** Whether this person holds one of the seats the header counts — from the SAME resolver's holder list. */
  function seatChip(u: { id: string; user_type: string | null; status: string | null }): { text: string; tone: string } {
    if (!seatUsage.ok) return { text: "Seat not confirmed", tone: "bg-amber-50 text-amber-800 border-amber-200" }
    if (seatHolders.has(u.id)) return { text: "Holds a seat", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" }
    if (u.status === "suspended" || u.status === "inactive") return { text: "No seat · access off", tone: "bg-slate-50 text-slate-700 border-slate-200" }
    if (u.user_type === "contact") return { text: "No seat · portal client", tone: "bg-slate-50 text-slate-700 border-slate-200" }
    if (u.user_type === "vendor") return { text: "No seat · vendor", tone: "bg-slate-50 text-slate-700 border-slate-200" }
    if (STAFF_TYPES.has(u.user_type ?? "")) return { text: "No seat · staff", tone: "bg-slate-50 text-slate-700 border-slate-200" }
    return { text: "No seat", tone: "bg-slate-50 text-slate-700 border-slate-200" }
  }

  function placeOf(u: { location_id: string | null; team_id: string | null }): string | null {
    if (placementRefused && (u.location_id || u.team_id)) return "Placement could not be loaded"
    const parts = [u.location_id ? officeName.get(u.location_id) : null, u.team_id ? teamName.get(u.team_id) : null].filter(Boolean)
    return parts.length ? parts.join(" · ") : null
  }

  const groups = (["staff", "clients", "vendors"] as const)
    .map((g) => ({ group: g, rows: userList.filter((u) => groupOf(u.user_type) === g) }))
    .filter((g) => g.rows.length > 0)

  // A brand-new tenant: say what is missing and what to do, rather than two rows and a blank page.
  const heldTypes = new Set(userList.map((u) => u.user_type ?? ""))
  const missingHelpers = [
    ["team_lead", "a team lead"],
    ["tc", "a transaction coordinator"],
    ["compliance_officer", "a compliance officer"],
  ].filter(([t]) => !heldTypes.has(t)).map(([, words]) => words)
  const showBuildTeam = !usersError && userList.length <= 3 && missingHelpers.length > 0

  const inviteButton = (
    <InviteUserButton
      callerRole={callerType}
      brokerageId={profile?.brokerage_id}
      tier={planTier}
      // What the COLUMN can store, so the menu never offers a user type the
      // CHECK would refuse (an INSERT naming one is refused entirely —
      // CLAUDE.md §3). Read here, on the server, so the ~1600-line generated
      // vocabulary cache stays out of the client bundle.
      storableUserTypes={CHECK_VOCABULARIES.users?.user_type}
    />
  )

  return (
    // TOMBSTONE (wave 159 round QZ, lane SH — SH4): the page's own pb-24 for the floating launcher is gone; the last row's Edit
    // scrolls clear through the shell's clearance, equal to the dock (app/components/layout/app-shell.tsx data-launcher-clearance).
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl">
      {/* Header — whose people these are, how many, and how many seats they hold */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {brokerageName && <p className="text-sm font-medium text-muted-foreground">{brokerageName}</p>}
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" aria-hidden />
            User Management
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {usersError ? "The member list could not be read." : pluralize(userList.length, "person", "people")}
            <span className={`ml-1 font-medium ${seats.allowed ? "text-slate-700" : "text-red-600"}`}>
              · {!seatUsage.ok
                ? "seats could not be counted"
                : seatLimit === null
                  ? `${pluralize(seatCount, "seat")} in use (unlimited on ${tierLabel(planTier)})`
                  : `${seatCount} of ${seatLimit} seats used${seatOverridden ? " (custom limit)" : ""}`}
            </span>
            {incompleteCount > 0 && (
              <span className="ml-1 text-amber-700 font-medium">
                · {pluralize(incompleteCount, "account")} not fully set up
              </span>
            )}
          </p>
        </div>
        <div className="shrink-0">{inviteButton}</div>
      </div>

      {/* Setup gaps — one sentence per kind of gap, each with the action that closes it */}
      {placementRefused && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
          <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" aria-hidden />
          <p className="text-sm text-amber-800">
            Office and team names could not be loaded, so no one is shown as placed or unplaced. Nothing was changed — reload to try again.
          </p>
        </div>
      )}
      {setupCheckRefused && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
          <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" aria-hidden />
          <p className="text-sm text-amber-800">
            We couldn&apos;t check whether every account is fully set up, so no account is marked complete or incomplete. Reload to try again.
          </p>
        </div>
      )}
      {incompleteCount > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
          <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" aria-hidden />
          <div className="space-y-2 min-w-0">
            <p className="text-sm font-medium text-amber-900">
              {incompleteCount === 1 ? "1 account isn't fully set up yet." : `${incompleteCount} accounts aren't fully set up yet.`}
            </p>
            {coordinatorGaps.map((u) => (
              <div key={`tc-${u.id}`} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                {/* One string, not "{name} can&apos;t …": a JSX text run that holds an entity lost its leading space in the
                    production build and the banner read "Lena Brandtcan't" (wave 159 round QZ, lane FQ5). The fix for a
                    missing coordinator profile is the most urgent thing here, so its button is the primary one. */}
                <p className="text-sm text-amber-800">
                  {`${fullName(u)} can't open the coordinator workspace yet — the coordinator profile is missing.`}
                </p>
                <Button asChild size="sm" className="shrink-0">
                  <Link href={COORDINATOR_SETUP_HREF} aria-label={`Set up a coordinator profile for ${fullName(u)}`}>Set up coordinator profile</Link>
                </Button>
              </div>
            ))}
            {agentGaps.length > 0 && (
              <p className="text-sm text-amber-800">
                {/* One string for the names and the sentence after them, as above (lane R3-FQ5). */}
                {`${agentGaps.map((u) => fullName(u)).join(", ")} can't own contacts, deals or commissions until an agent record exists. Use `}
                <strong>Create agent record</strong>
                {` on ${agentGaps.length === 1 ? "that row" : "each of those rows"}.`}
              </p>
            )}
          </div>
        </div>
      )}

      {/* User list, grouped: staff, portal clients, vendors — roles, seats and memberships kept apart */}
      {usersError ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-red-700" role="alert">
            We couldn&apos;t load this brokerage&apos;s people. Nothing is shown rather than a partial list — reload to try again.
          </CardContent>
        </Card>
      ) : userList.length === 0 ? (
        <Card>
          <CardContent className="text-center py-12 text-muted-foreground">
            Nobody has joined yet. Invite your first team member to get started.
          </CardContent>
        </Card>
      ) : (
        groups.map(({ group, rows }) => (
          <section key={group} aria-labelledby={`group-${group}`} className="space-y-2">
            <div>
              <h2 id={`group-${group}`} className="text-base font-semibold">
                {GROUP_TITLE[group]} <span className="text-muted-foreground font-normal">({rows.length})</span>
              </h2>
              <p className="text-xs text-muted-foreground">{GROUP_NOTE[group]}</p>
            </div>
            {/* py-0 gap-0: the Card's own vertical padding left ~30px of dead space above the first row (lane FQ5). */}
            <Card className="py-0 gap-0 overflow-hidden">
              <ul className="divide-y">
                {rows.map((u) => {
                  const missing = isDomainRecordMissing(u)
                  const name = fullName(u)
                  const seat = seatChip(u)
                  const place = placeOf(u)
                  return (
                    // Below md the row stacks; Edit is pinned to the row's top-right so it sits in the same place on every
                    // row instead of wrapping onto its own line after the chips (lane FQ5).
                    <li key={u.id} className={`relative flex flex-col gap-2 px-4 py-3 pr-16 md:pr-4 md:flex-row md:items-center md:gap-4 ${missing ? "bg-amber-50/40" : ""}`}>
                      <div className="min-w-0 md:flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="font-medium break-words">{name}</p>
                          {missing && (
                            <span className="inline-flex items-center gap-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                              <AlertTriangle className="w-3 h-3" aria-hidden />
                              Setup incomplete
                            </span>
                          )}
                          {u.status === "suspended" && (
                            <span className="inline-flex items-center text-xs text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                              Suspended
                            </span>
                          )}
                          {u.status === "inactive" && (
                            <span className="inline-flex items-center text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                              Inactive
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground break-all">{u.email ?? "No email on file"}</p>
                        <p className="text-xs text-muted-foreground">
                          {place ? `${place} · ` : ""}{joined(u.created_at)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 md:justify-end md:shrink-0">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${ROLE_COLOR[u.user_type ?? ""] ?? "bg-gray-100 text-gray-700"}`}>
                          {roleLabel(u)}
                        </span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded border text-xs ${seat.tone}`}>
                          {seat.text}
                        </span>
                        {isCoordinatorProfileMissing(u) && (
                          <Button asChild size="sm" variant="outline">
                            <Link href={COORDINATOR_SETUP_HREF} aria-label={`Set up a coordinator profile for ${name}`}>Set up coordinator profile</Link>
                          </Button>
                        )}
                    {isAgentRecordMissing(u) && (
                          <CreateAgentRecordButton userId={u.id} userName={name} />
                        )}
                        <span className="absolute right-2 top-2 md:static">
                          <EditUserButton userId={u.id} userName={name} />
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Card>
          </section>
        ))
      )}

      {showBuildTeam && (
        <Card className="border-dashed">
          <CardContent className="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 min-w-0">
              <UserPlus className="h-5 w-5 text-primary mt-0.5 shrink-0" aria-hidden />
              <div>
                <p className="font-medium">Build your team</p>
                {/* One string — "{helpers} so approvals …" lost the space before "so" in the production build ("officerso"). */}
                <p className="text-sm text-muted-foreground">
                  {`${openSeats !== null ? `You have ${pluralize(openSeats, "open seat")}. ` : ""}Invite ${
                    missingHelpers.length > 1 ? `${missingHelpers.slice(0, -1).join(", ")} or ${missingHelpers[missingHelpers.length - 1]}` : missingHelpers[0]
                  } so approvals and closings don't all wait on you. Coordinators and compliance officers don't use a seat.`}
                </p>
              </div>
            </div>
            <div className="shrink-0">{inviteButton}</div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
