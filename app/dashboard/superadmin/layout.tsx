import type React from "react"
import { redirect } from "next/navigation"
import { requirePlatformStaff } from "@/lib/auth/platform-guard"
import { createClient } from "@/lib/supabase/server"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

/**
 * ONE subtree gate for the god console. Previously every superadmin/** page self-gated with
 * a copy-pasted `user_type !== 'superadmin'` check (which drifted — some read platform_role,
 * some didn't). This is the single baseline: you must be platform staff to see the subtree.
 * Destructive actions still enforce superadmin at the action layer (requireSuperadmin), so
 * support keeps read/assist access without gaining config power.
 *
 * WAVE 159 round QZ (lane FJ): a signed-in person who is not platform staff is no longer bounced to /dashboard. The review
 * caught the broker owner asking for the all-tenants directory and landing, with no word of why, on the AGENT dashboard
 * (/dashboard routes by role, and the bounce threw the request away). The answer is now in place: what the area is, who it is
 * for, and one button to the person's own work — Business administration for a tenant admin (their brokerage's own people and
 * billing), their dashboard otherwise. Signed out still goes to sign-in. Nothing below the gate renders for a non-staff seat.
 */
export default async function SuperadminLayout({ children }: { children: React.ReactNode }) {
  const gate = await requirePlatformStaff()
  if (gate.ok) return <>{children}</>
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")
  // The seat's own row decides where the button goes; a refused read falls back to the dashboard (it only picks a link).
  const { data: seat, error } = await supabase.from("users").select("user_type").eq("id", user.id).maybeSingle()
  const tenantAdmin = !error && isAdminOrBroker({ user_type: (seat as { user_type?: string | null } | null)?.user_type ?? null })
  return (
    <RoleGateNotice
      surface="The platform's all-tenants area"
      audience="platform staff"
      fallbackHref={tenantAdmin ? "/settings/users" : "/dashboard"}
      fallbackLabel={tenantAdmin ? "business administration page" : "dashboard"}
    />
  )
}
