import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { QUALIFIED_CONTACT_STATUS } from "@/lib/contact-promotion/qualification"
import { createServiceClient } from "@/lib/supabase/service"
import { contactsWithPortalLogin, PORTAL_CLIENT_USER_TYPE } from "@/lib/portal/portal-clients-read"

// TOMBSTONE — this handler took the framework's Request object and read NOTHING
// from it: no query string, no body, no header. Every input it uses comes from the
// SESSION (CLAUDE.md §4 — the tenant is never a request field). A route handler
// may be declared with no parameters at all, and leaving an unread `request` in the
// signature advertises a filter this endpoint does not honour.
export async function GET() {
  // Auth guard — agentId and brokerageId always from session
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return auth.response

  try {
    // Agents see only their own contacts; brokers/admins see all in the brokerage
    let query = supabase
      .from("contacts")
      .select("*")
      .eq("brokerage_id", auth.brokerageId)
      .is("deleted_at", null)

    // contacts.agent_id → agents.id (FK corrected in migration 114)
    const ownBook = !!auth.agentId && !isAdminOrBroker({ user_type: auth.userType })
    if (ownBook) {
      query = query.eq("agent_id", auth.agentId)
    }

    const { data: contacts, error } = await query

    if (error) {
      console.error("[Analytics] Error:", error)
      return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    }

    // PORTAL LOGINS — the SAME source User Management lists as "Portal clients": the brokerage's users rows of the portal-client
    // type (wave 159 round QZ, lane SC; lib/portal/portal-clients-read.ts contactsWithPortalLogin says why `has_login` alone
    // read 0 beside "Portal clients (2)"). Read on the service client AFTER the session gate above, pinned to the SESSION's
    // tenant, and only ids and emails travel; what is returned is a count over the caller's own book. The ERROR is read: a
    // refused read is `null` ("not counted"), never 0.
    const { data: portalUsers, error: portalUsersError } = await createServiceClient()
      .from("users")
      .select("id, email")
      .eq("brokerage_id", auth.brokerageId)
      .eq("user_type", PORTAL_CLIENT_USER_TYPE)
    if (portalUsersError) console.error("[Analytics] portal-client users read refused:", portalUsersError.message)
    const withLogin = portalUsersError ? null : contactsWithPortalLogin(contacts ?? [], portalUsers ?? []).size

    const analytics = {
      total: contacts?.length || 0,
      with_login: withLogin,
      // WHOSE book these totals are — the strip says it in words (an agent's own contacts, or the whole brokerage).
      scope: (ownBook ? "own" : "brokerage") as "own" | "brokerage",
      by_type: {} as Record<string, number>,
      by_persona: {} as Record<string, number>,
      by_status: {} as Record<string, number>,
      by_timeline: {} as Record<string, number>,
      conversion_rate: 0,
    }

    contacts?.forEach((contact) => {
      if (contact.contact_type)
        analytics.by_type[contact.contact_type] = (analytics.by_type[contact.contact_type] || 0) + 1
      if (contact.contact_persona)
        analytics.by_persona[contact.contact_persona] = (analytics.by_persona[contact.contact_persona] || 0) + 1
      if (contact.status)
        analytics.by_status[contact.status] = (analytics.by_status[contact.status] || 0) + 1
      if (contact.timeline)
        analytics.by_timeline[contact.timeline] = (analytics.by_timeline[contact.timeline] || 0) + 1
    })

    // 2026-08-31: was 'qualified' plus eight journey-ladder spellings
    // (appointment_booked … lifetime_customer) that no writer has ever stored on
    // contacts.status and that the m587 CHECK does not admit — dead members that
    // could only ever inflate this rate if bad data crept in. 'qualified' is the
    // EARNED status (lib/contact-promotion/qualification.ts) and is the whole
    // conversion fact this metric measures. Count unchanged on real data.
    const qualifiedCount = contacts?.filter((c) => c.status === QUALIFIED_CONTACT_STATUS).length || 0
    analytics.conversion_rate = analytics.total > 0 ? (qualifiedCount / analytics.total) * 100 : 0

    return NextResponse.json({ success: true, analytics })
  } catch (error: any) {
    console.error("[Analytics] Error:", error)
    return NextResponse.json({ success: false, error: error.message || "Internal server error" }, { status: 500 })
  }
}
