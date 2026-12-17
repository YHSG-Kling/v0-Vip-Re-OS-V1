// NOT a server-action module (wave 155, lane 155R17 — CLAUDE.md §4). The module-level "use server" that stood here made this
// GATE a public HTTP door taking a `Request` (which a server-action call cannot even carry). Its only callers are route
// handlers — app/api/seed/users/route.ts and app/api/migrate/verify/route.ts — which pass their own request. The
// maintenance.access activities row it writes is the access EVIDENCE of those routes, not a user's act.
import "server-only"
import { createClient } from "@/lib/supabase/server"
import { NextResponse } from "next/server"
// (wave 159: the tenant-roster import isAdminOrBroker left with the tenant gate — survivor: requireSuperadmin, below.)

export async function requireAdminMaintenanceAccess(request: Request): Promise<
  { authorized: true } | { authorized: false; response: NextResponse }
> {
  // Block in production unless explicitly enabled
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_PROD_MAINTENANCE_ROUTES !== "true"
  ) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Not found" }, { status: 404 }),
    }
  }

  // Require maintenance secret header when key is configured
  const maintenanceKey = request.headers.get("x-admin-maintenance-key")
  const expectedKey = process.env.ADMIN_MAINTENANCE_KEY
  if (expectedKey && maintenanceKey !== expectedKey) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    }
  }

  // Require authenticated session
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    }
  }

  // WAVE 159 (lane 159A0b, §7.2 — "requireAdminMaintenanceAccess admits tenant roster seats to platform maintenance"). This
  // gate asked the TENANT roster (isAdminOrBroker: broker, broker_owner, admin, team_lead, compliance_officer…), so any
  // tenant's team lead or compliance officer reached PLATFORM maintenance: app/api/migrate/verify counts every tenant's
  // contacts, users, deals, listings, agents and vendors on a service client, and app/api/seed/users upserts GLOBAL users
  // rows typed admin / broker. Neither is a tenant's business. Now only PLATFORM STAFF pass — the superadmin identity decided
  // from both identity columns by the ONE platform gate (lib/auth/platform-guard.ts requireSuperadmin →
  // lib/platform/platform-staff-roster.ts isPlatformSuperadminIdentity; CLAUDE.md §4: platform staff live in platform_role,
  // never user_type='superadmin'). A seat that cannot be read refuses (fail closed).
  const { requireSuperadmin } = await import("@/lib/auth/platform-guard")
  const staff = await requireSuperadmin()
  if (!staff.ok || staff.userId !== user.id) {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    }
  }

  // Audit log to activities table. This is the record of WHO reached an
  // operational maintenance endpoint and from where — the row a security
  // review would ask for. Non-blocking, but not unobserved.
  const { error: maintenanceAuditError } = await supabase
    .from("activities")
    .insert({
      activity_type: "maintenance.access",
      agent_user_id: user.id,
      metadata: {
        endpoint: "maintenance",
        timestamp: new Date().toISOString(),
        ip: request.headers.get("x-forwarded-for") || "unknown",
      },
    })
  if (maintenanceAuditError) {
    console.error("[require-admin-maintenance-access] maintenance.access audit REJECTED — this admin's access is unlogged:", maintenanceAuditError.message)
  }

  return { authorized: true }
}
