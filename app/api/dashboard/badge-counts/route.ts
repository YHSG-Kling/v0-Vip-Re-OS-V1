import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { resolvePlatformRoleIdentity } from "@/lib/platform/platform-staff-roster"
import { toCanonicalRole } from "@/lib/security/types"

/**
 * GET /api/dashboard/badge-counts
 *
 * Returns real counts for every badgeKey used in navigation-config.ts.
 * Called once per session from AppShell and refreshed on navigation.
 * All queries are scoped to the authenticated user's brokerage.
 *
 * ─── TOMBSTONE ───────────────────────────────────────────────────────────────
 *
 * `app/api/notifications/unread-count/route.ts` was DELETED into this route. It
 * was a GET returning `{ unread }` and nothing else — a third door onto the one
 * number `unread_notifications` below already serves, and nothing in the tree
 * addressed it (no fetch, no SWR key, no config entry, no cron, and no database
 * caller — checked live on `hrvaqgvukzxfskkcrwbt`: zero edge functions, zero
 * pg_proc bodies naming an `/api/` path). Deleting it removed the whole
 * `app/api/notifications/` directory.
 *
 * Nothing needed merging: it was a two-line wrapper over
 * `countUnreadNotifications`, strictly less than either survivor.
 *
 * WHERE THE CAPABILITY LIVES:
 *   · the HTTP surface, i.e. the unread badge → this route, read by
 *     app/components/layout/app-shell.tsx:62 through SWR.
 *   · the in-process count → lib/kernel/notification-center.ts:60
 *     `countUnreadNotifications`, read by app/notifications/page.tsx:34.
 *
 * ONE HONEST DIVERGENCE, LEFT STANDING AND WRITTEN DOWN RATHER THAN GUESSED AT
 * (§6): the two survivors spell "unread" differently. This route filters
 * `brokerage_id` AND `user_id`; `countUnreadNotifications` filters `user_id`
 * only. For a single-brokerage user they agree; for anyone whose notifications
 * span tenants the bell and the /notifications page would show different
 * numbers. It is NOT collapsed here because `public.notifications` currently
 * holds 0 rows (live count, 2026-08-26), so there is no evidence which way the
 * live data would break, and tightening the page's count on a guess could take
 * a working list to zero. Whoever gets rows into that table owns the merge.
 */
export async function GET() {
  try {
    const supabase = await createClient()

    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // Resolve brokerage + role from users row (source of truth per spec).
    //
    // `error` is destructured: supabase-js RESOLVES a refused read, so without it
    // a refusal arrives as `data: null`, `brokerageId` falls to null, and EVERY
    // badge on the page silently reports zero — indistinguishable from a quiet
    // day. This one value is also the tenant every notification writer must stamp
    // (see lib/notifications/recipient-tenant.ts): `.eq("brokerage_id", …)` below
    // compares against exactly this, and `NULL = <uuid>` is NULL, never true.
    const { data: userData, error: userLookupError } = await supabase
      .from("users")
      .select("id, brokerage_id, user_type, platform_role")
      .eq("id", user.id)
      .maybeSingle()
    if (userLookupError) {
      console.error("[badge-counts] users lookup refused:", userLookupError.message)
    }

    const brokerageId = userData?.brokerage_id ?? null
    const userType: string = userData?.user_type ?? "agent"

    // WHETHER THE COMMAND CENTER ADMITS THIS SEAT (wave 159 round QZ, lane FC — the reviewer saw an agent's menu offer "AI
    // Command Center" as an active link to a page that refuses them). The verdict is the page's own entry rule, asked through
    // lib/kernel/command-center-entry.ts (never a second list), from the SESSION's ids. null = it could not be answered, and
    // the shell then hides the link (fail closed) rather than offering a door that may not open.
    const commandCenterPromise = (async (): Promise<boolean | null> => {
      if (userLookupError || !userData) return null
      try {
        const [{ resolveCommandCenterEntry }, { createServiceClient }] = await Promise.all([
          import("@/lib/kernel/command-center-entry"),
          import("@/lib/supabase/service"),
        ])
        const entry = await resolveCommandCenterEntry(
          createServiceClient(),
          { userId: user.id, userType, platformRole: (userData as { platform_role?: string | null }).platform_role ?? null, brokerageId },
          { quick: true },
        )
        return entry.mayEnter
      } catch (e) {
        console.error("[badge-counts] command center entry unreadable:", e instanceof Error ? e.message : e)
        return null
      }
    })()

    // PLATFORM STAFF (wave 159 round QZ, lane FQ7 — the review: a support staffer got an agent's menu and a "Your own work" chip
    // on a page listing every tenant). Staff are recognised by users.platform_role, never user_type (CLAUDE.md §4), read here
    // from the SESSION's own row through the one resolver the server gates use (resolvePlatformRoleIdentity — it refuses the
    // ai_isa_system service seat). A refused users read resolves no role: the person keeps their seat's own menu (fail closed —
    // no platform page is offered on a guess). The shell serves the platform menu for this scope (navigation-config.ts
    // platformNavScope / scopeNavigation); every platform page keeps its own capability gate.
    const platformRole = userLookupError || !userData
      ? null
      : resolvePlatformRoleIdentity(userType, (userData as { platform_role?: string | null }).platform_role ?? null)
    const withPlatform = async (tenant: unknown): Promise<unknown> => {
      if (!platformRole) return tenant
      const { platformNavScope } = await import("@/app/config/navigation-config")
      return platformNavScope(platformRole, !!brokerageId, (tenant ?? null) as Parameters<typeof platformNavScope>[2])
    }

    if (!brokerageId) {
      // New user with no brokerage — all counts are zero (platform staff included: their menu still comes from nav_scope)
      return NextResponse.json({
        unread_notifications: 0,
        pending_approvals: 0,
        isa_queue_count: 0,
        compliance_violations: 0,
        active_deals: 0,
        vendor_pending_jobs: 0,
        lender_pipeline_count: 0,
        title_files_need_action: 0,
        nav_scope: await withPlatform(null),
        tenant_name: null,
        tenant_logo_url: null,
        portal_persona: null,
        scope_name: null,
        command_center: await commandCenterPromise,
      })
    }

    // THE OFFICE SCOPE the shell narrows the one navigation by (wave 158, lane 158K — owner: "owners should be tenant wide
    // and brokers should be per location"). Only a tenant roster admin has anything to narrow; their scope is the C34
    // hierarchy (lib/kernel/resolve-user-office.ts resolveViewerHierarchy) from the SESSION's ids — never a parameter.
    // A refused read is `unknown` (the all-office items stay hidden, and the shell says why), never "tenant".
    const navScopePromise = (async (): Promise<{ nav: unknown; kind: string | null; locationIds: string[]; teamIds: string[] }> => {
      const [{ TENANT_ADMIN_USER_TYPES }, { navScopeFromHierarchy }] = await Promise.all([
        import("@/lib/auth/resolve-user-role"),
        import("@/app/config/navigation-config"),
      ])
      // The roster the record gates narrow (lane 158A): TENANT_ADMIN_USER_TYPES minus team_lead (a team lead's scope IS their
      // team) minus compliance_officer (tenant-wide reviewer, the documented exception) — named subtraction, never a copy.
      const narrowable = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))
      if (!narrowable.has(userType)) return { nav: null, kind: null, locationIds: [], teamIds: [] }
      try {
        const [{ resolveViewerHierarchy }, { createServiceClient }] = await Promise.all([
          import("@/lib/kernel/resolve-user-office"),
          import("@/lib/supabase/service"),
        ])
        const h = await resolveViewerHierarchy(createServiceClient() as never, { userId: user.id, brokerageId })
        if (!h.ok) console.error("[badge-counts] office scope refused:", h.error)
        return {
          nav: navScopeFromHierarchy(h.ok ? { ok: true, scope: h.scope } : { ok: false }),
          kind: h.ok ? h.scope.kind : null,
          locationIds: h.ok ? h.scope.locationIds : [],
          teamIds: h.ok ? h.scope.teamIds : [],
        }
      } catch (e) {
        console.error("[badge-counts] office scope unreadable:", e instanceof Error ? e.message : e)
        return { nav: navScopeFromHierarchy({ ok: false }), kind: null, locationIds: [], teamIds: [] }
      }
    })()

    // WHOSE WORKSPACE THIS IS (wave 159 round QZ, lane FC — the reviewer found the brokerage's name nowhere on screen, and the
    // office or team a narrowed seat sees only as a count). Every id is the SESSION's: the tenant is the caller's own
    // users.brokerage_id, the office/team ids are the hierarchy resolved above from the caller's own id. Each read goes
    // through the caller's own RLS client and its `{ error }` is read; a refused or empty read is null and the shell falls
    // back to the words it showed before (a name is a label, never a grant — nothing is gated on it).
    // The same read carries the tenant's logo for the rail's brand tile (the reviewer saw the product's "R" on every tenant's
    // rail, wave 159 round QZ screen loop). Only an https URL or a same-origin path is handed on — anything else is null and
    // the tile shows the tenant's initials instead.
    const tenantPromise = (async (): Promise<{ name: string | null; logoUrl: string | null }> => {
      const { data, error } = await supabase.from("brokerages").select("name, logo_url").eq("id", brokerageId).maybeSingle()
      if (error) { console.error("[badge-counts] tenant name read refused:", error.message); return { name: null, logoUrl: null } }
      const row = data as { name?: string | null; logo_url?: string | null } | null
      const name = String(row?.name ?? "").trim()
      const logo = String(row?.logo_url ?? "").trim()
      return { name: name || null, logoUrl: /^https:\/\/|^\/(?!\/)/.test(logo) ? logo : null }
    })()
    const tenantNamePromise = tenantPromise.then((t) => t.name)
    // WHICH PORTAL a vendor seat works in (wave 159 round QZ screen loop — the reviewer saw a lender's rail and bottom nav hold
    // the photographer vendor menu). A lender and a title company are VENDOR CATEGORIES, not user types (CLAUDE.md §4): the seat
    // is users.user_type='vendor' and the category comes from the one user → vendor resolver (lib/kernel/lender-linkage.ts
    // vendorSeatsForUser, isLenderVendorCategory / isTitleVendorCategory), read for the SESSION's own id and tenant. Only when
    // every seat this person holds in the session's tenant is a lender (or every one is title) does the menu become that
    // portal's; a mixed or unread answer is null and the vendor menu stays. A menu is a label, never a grant — every lender and
    // title page gates on lib/kernel/portal-auth.ts itself.
    const portalPersonaPromise = (async (): Promise<"lender" | "title" | null> => {
      if (userType !== "vendor") return null
      try {
        const { vendorSeatsForUser, isLenderVendorCategory, isTitleVendorCategory } = await import("@/lib/kernel/lender-linkage")
        const seats = (await vendorSeatsForUser(supabase, user.id)).filter((seat) => seat.brokerageId === brokerageId)
        if (!seats.length) return null
        if (seats.every((seat) => isLenderVendorCategory(seat.category))) return "lender"
        if (seats.every((seat) => isTitleVendorCategory(seat.category))) return "title"
        return null
      } catch (e) {
        console.error("[badge-counts] vendor portal persona unreadable:", e instanceof Error ? e.message : e)
        return null
      }
    })()
    const scopeNamePromise = (async (): Promise<string | null> => {
      const { kind, locationIds, teamIds } = await navScopePromise
      // One office or one team only: a list of names is the notice's job, the header has room for one.
      if (kind === "offices" && locationIds.length === 1) {
        const { data, error } = await supabase.from("locations").select("name").eq("brokerage_id", brokerageId).eq("id", locationIds[0]).maybeSingle()
        if (error) { console.error("[badge-counts] office name read refused:", error.message); return null }
        return String((data as { name?: string | null } | null)?.name ?? "").trim() || null
      }
      let q = supabase.from("teams").select("name").eq("brokerage_id", brokerageId).is("deleted_at", null)
      if (kind === "teams" && teamIds.length === 1) q = q.eq("id", teamIds[0])
      else if (userType === "team_lead") q = q.eq("team_lead_id", user.id) // teams.team_lead_id is users.id (the session's)
      else return null
      const { data, error } = await q.limit(2)
      if (error) { console.error("[badge-counts] team name read refused:", error.message); return null }
      const rows = (data ?? []) as Array<{ name?: string | null }>
      return rows.length === 1 ? String(rows[0].name ?? "").trim() || null : null
    })()

    // A TRANSACTION COORDINATOR'S counts are of the work ASSIGNED to them (OC-5: resolveAssignedWork, the one meaning of
    // "assigned" their Deals list, their home and their approvals queue already read) — never the brokerage's. Wave 159
    // round QZ, lane FQ5: the coordinator's sidebar said "5 active deals" (every open deal in the tenant) while their home
    // and their Deals list, both scoped to their assignments, showed none. A refused read logs and counts nothing.
    const isCoordinator = toCanonicalRole(userType) === "tc"
    const tenantAdminSeat = (await import("@/lib/auth/resolve-user-role")).TENANT_ADMIN_USER_TYPES.has(userType)
    const coordinatorDeals = async (): Promise<{ count: number | null; error?: { message: string } | null }> => {
      const [{ resolveAssignedWork }, { createServiceClient }] = await Promise.all([
        import("@/lib/auth/agent-work-oversight"),
        import("@/lib/supabase/service"),
      ])
      const svc = createServiceClient()
      const a = await resolveAssignedWork(svc as never, { userId: user.id, brokerageId, userType })
      if (!a.ok) return { count: 0, error: { message: a.error } }
      if (a.scope.dealIds.length === 0) return { count: 0 }
      return svc
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", brokerageId)
        .in("id", a.scope.dealIds)
        .in("status", [...TRANSACTION_STATUSES_OPEN])
    }
    const coordinatorApprovals = async (): Promise<{ count: number | null; error?: { message: string } | null }> => {
      const { pendingApprovalsForViewer } = await import("@/lib/kernel/approval-queue-aggregator")
      const r = await pendingApprovalsForViewer({ userId: user.id, brokerageId, userType })
      return r.ok ? { count: r.items.length } : { count: 0, error: { message: r.error } }
    }

    // THE VENDOR'S OWN JOBS (wave 159 round QZ, integrator, from lane TG's cross-lane note). The Jobs badge counted every
    // `vendor_jobs` row with status 'pending' and no vendor filter; vendor_jobs' only policy admits the whole brokerage
    // (and rows with no brokerage), so a photographer's badge counted the lender's and the title company's jobs. The badge
    // sits on /vendor/jobs, whose list is the vendor's own `vendor_bookings`, so it counts the same rows the page lists: this
    // vendor's bookings still awaiting its reply ('booked'), resolved through the one vendor grant the brief and the
    // dashboard read (lib/auth/role-grants.ts selectVendorGrant). No grant, or a refused read, counts nothing.
    const vendorOwnAwaitingReply = async (): Promise<{ count: number | null; error?: { message: string } | null }> => {
      const { readRoleGrants, selectVendorGrant } = await import("@/lib/auth/role-grants")
      const grants = await readRoleGrants(supabase, user.id)
      if (!grants.ok) return { count: 0, error: { message: grants.error } }
      const vendorId = (selectVendorGrant(grants.grants).grant?.vendor_id as string | null | undefined) ?? null
      if (!vendorId) return { count: 0 }
      return supabase
        .from("vendor_bookings")
        .select("id", { count: "exact", head: true })
        .eq("vendor_id", vendorId)
        .eq("brokerage_id", brokerageId)
        .eq("status", "booked")
    }

    // Run all count queries in parallel
    const [
      notificationsResult,
      approvalsResult,
      violationsResult,
      dealsResult,
      vendorJobsResult,
      lenderPipelineResult,
      titleOrdersResult,
      isaQueueResult,
    ] = await Promise.all([
      // Unread notifications for this user
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", brokerageId)
        .eq("user_id", user.id)
        .eq("is_read", false),

      // Pending approvals for this brokerage (a coordinator: the queue scoped to their assigned work, as /approvals shows it)
      isCoordinator
        ? coordinatorApprovals()
        : supabase
            .from("approval_items")
            .select("id", { count: "exact", head: true })
            .eq("brokerage_id", brokerageId)
            .eq("status", "pending"),

      // Open compliance flags (unresolved) for this brokerage
      supabase
        .from("compliance_flags")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        // compliance_flags.status is flagged|reviewed|resolved|overridden — neither
        // "open" nor "pending" exists, so this badge count was always 0.
        .in("status", ["flagged"]),

      // Active deals. A coordinator counts the deals assigned to them; the tenant roster (TENANT_ADMIN_USER_TYPES, the one
      // list — CLAUDE.md §4) counts what its own session may read. The inline ["broker", "admin", "team_lead"] this replaces
      // left broker_admin, broker_owner and compliance_officer at 0. The read is the session's client, so RLS bounds it.
      isCoordinator
        ? coordinatorDeals()
        : tenantAdminSeat
        ? supabase
            .from("transactions")
            .select("id", { count: "exact", head: true })
            .eq("brokerage_id", brokerageId)
            // THE ONE VOCABULARY (§6) — this hand-rolled pair missed "pending" and
            // "clear_to_close", undercounting the badge for deals already past under_contract.
            .in("status", [...TRANSACTION_STATUSES_OPEN])
        : Promise.resolve({ count: 0 }),

      // Vendor jobs awaiting this vendor's reply (vendor role only) — its own bookings, never the brokerage's.
      userType === "vendor" ? vendorOwnAwaitingReply() : Promise.resolve({ count: 0 }),

      // Lenders are vendors — a lender's pipeline counts under the vendor branch.
      Promise.resolve({ count: 0 }),

      // Title files that need action. TITLE IS A VENDOR CATEGORY (CLAUDE.md §4): 'title_agent' left the
      // users.user_type CHECK in m307, so the old `userType === "title_agent"` branch could never
      // match and every title seat's badge read 0 (wave 153, lane 153Q). The title seat is a vendor
      // seat; the count is THIS user's title vendor's files (lib/kernel/portal-auth.ts resolveTitleVendorActor →
      // vendor_assignments in its tenant), so a non-title vendor counts 0. TOMBSTONE (lane 155T3): this counted
      // title_company_users rows (0 rows, no writer) — every title badge read 0.
      // WAVE 159 ROUND QZ (lane TG): the red badge counted EVERY assigned file, the closed one included ("5"), beside a page
      // that said "4 open · 2 need action". It now counts the files that NEED ACTION, read by the title dashboard's own read
      // (readTitleDesk — the same vendor_assignments, transactions and title_orders) and judged by its own rule
      // (titleFileNeedsAction): a title issue to resolve, or title work to confirm on a pending deal.
      userType === "vendor"
        ? (async (): Promise<{ count: number | null; error?: { message: string } | null }> => {
            const { resolveTitleVendorActor } = await import("@/lib/kernel/portal-auth")
            const seat = await resolveTitleVendorActor(supabase, null)
            if (!seat.ok) return seat.reason === "refused" ? { count: 0, error: { message: seat.detail } } : { count: 0 }
            if (seat.actor.brokerageId !== brokerageId) return { count: 0 }
            const { readTitleDesk, titleFileNeedsAction } = await import("@/app/title/components/os/title-operations-panel")
            const desk = await readTitleDesk(supabase, seat.actor.vendorId, brokerageId)
            if (!desk.ok) return { count: 0, error: { message: desk.error } }
            const count = desk.files.filter((f) => titleFileNeedsAction(f)).length
            // A refused title-order read cannot rule an issue out: the pending files are counted, and the refusal is said.
            return desk.issuesChecked ? { count } : { count, error: { message: "title orders unreadable — title issues not counted" } }
          })()
        : Promise.resolve({ count: 0 }),

      // ISA calling queue — ai_isa_qualifications awaiting outreach
      userType === "isa"
        ? supabase
            .from("ai_isa_qualifications")
            .select("id", { count: "exact", head: true })
            .eq("brokerage_id", brokerageId)
            .is("assigned_to_agent_id", null)
            .is("assigned_at", null)
        : Promise.resolve({ count: 0 }),
    ])

    // A COUNT query carries its refusal in `error` too, and `count` comes back
    // null — which `?? 0` then renders as "no unread notifications". The response
    // contract is deliberately unchanged (this route never fails navigation), but
    // the refusal is no longer silent.
    for (const [what, r] of [["coordinator approvals", approvalsResult], ["coordinator deals", dealsResult]] as const) {
      const e = (r as { error?: { message: string } | null }).error
      if (isCoordinator && e) console.error(`[badge-counts] ${what} count refused:`, e.message)
    }
    const titleError = (titleOrdersResult as { error?: { message: string } | null }).error
    if (titleError) console.error("[badge-counts] title files count refused:", titleError.message)
    if ((notificationsResult as { error?: { message: string } | null }).error) {
      console.error(
        "[badge-counts] unread notifications count refused:",
        (notificationsResult as { error: { message: string } }).error.message,
      )
    }

    return NextResponse.json({
      unread_notifications: notificationsResult.count ?? 0,
      pending_approvals: approvalsResult.count ?? 0,
      compliance_violations: violationsResult.count ?? 0,
      active_deals: dealsResult.count ?? 0,
      vendor_pending_jobs: vendorJobsResult.count ?? 0,
      lender_pipeline_count: lenderPipelineResult.count ?? 0,
      title_files_need_action: titleOrdersResult.count ?? 0,
      isa_queue_count: isaQueueResult.count ?? 0,
      nav_scope: await withPlatform((await navScopePromise).nav),
      tenant_name: await tenantNamePromise,
      tenant_logo_url: (await tenantPromise).logoUrl,
      portal_persona: await portalPersonaPromise,
      scope_name: await scopeNamePromise,
      command_center: await commandCenterPromise,
    })
  } catch (error) {
    console.error("[badge-counts] Error:", error)
    return NextResponse.json(
      {
        unread_notifications: 0,
        pending_approvals: 0,
        isa_queue_count: 0,
        compliance_violations: 0,
        active_deals: 0,
        vendor_pending_jobs: 0,
        lender_pipeline_count: 0,
        title_files_need_action: 0,
        // Fail closed for the all-office nav items without a sentence the reader cannot act on.
        nav_scope: { kind: "unknown", narrowed: true, silent: true },
        tenant_name: null,
        tenant_logo_url: null,
        portal_persona: null,
        scope_name: null,
        // Unknown — the shell hides the Command Center link (fail closed).
        command_center: null,
      },
      { status: 200 } // Return zeros on error — never fail navigation
    )
  }
}
