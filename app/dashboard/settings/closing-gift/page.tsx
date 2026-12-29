/**
 * app/dashboard/settings/closing-gift/page.tsx — WHERE EVERY PRINCIPAL SETS THE CLOSING-GIFT POLICY (wave 157, lane 157N r2).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * Owner D30: the setting is offered to the solo agent, a team with authority, the brokerage, and a location when delegated.
 * The Settings control centre (/dashboard/settings) is broker/admin only, so a solo agent or a team lead whose onboarding
 * item pointed there landed on a page they could not open. This page has NO seat gate, on purpose — the same pattern as
 * /dashboard/settings/teams: the authority test lives in app/actions/closing-gift-policy.ts, applied to the FACTS (the
 * session seat, teams.team_lead_id, users.location_id, the plan tier) on every read and every write. A seat with no scope
 * sees the server's own plain-language refusal; nothing else on the Settings control centre is widened.
 */

import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { ClosingGiftPolicyPanel } from "../components/closing-gift-policy-panel"

export const metadata = { title: "Closing Gift Policy | Settings" }

export default async function ClosingGiftPolicyPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")
  return (
    <div className="container mx-auto p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Closing Gift Policy</h1>
        <p className="text-muted-foreground mt-1">
          Choose how closing gifts happen when a deal&apos;s final walkthrough is scheduled: a budgeted provider or a manual
          reminder. You change only the scope you are responsible for — your account, your office, or your team.
        </p>
      </div>
      <ClosingGiftPolicyPanel />
    </div>
  )
}
