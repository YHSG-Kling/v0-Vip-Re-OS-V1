import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getPhoneStatusAction } from "@/app/actions/phone-connect"
import { getWebsiteTelephoneBoardAction } from "@/app/actions/settings/public-site-links"
import { WebsiteTelephoneBoard } from "@/app/components/settings/YourWebsiteCard"
import { getTelephoneControlsAction } from "@/app/actions/voice-tenancy"
// The phone-connection cards live in ONE module (TwilioByoCard's): Twilio Connect and Telnyx / Bandwidth for texts.
import { TelephoneConnectCard, PhoneConnectForm } from "@/app/dashboard/admin/phone-settings/twilio-byo-card"

export const dynamic = "force-dynamic"

// SETTINGS → WEBSITE AND TELEPHONE (wave 159 round QZ, lane QC2 — gate QZ08; owner: "an area for their website that gets
// created when they purchase the subscription and numbers. their users (agents or team leads) get websites and number options
// and each branch location too."). The existing personal phone page, extended rather than a new route: the board of every
// website, number and domain the viewer may see (app/actions/settings/public-site-links.ts getWebsiteTelephoneBoardAction),
// and below it the viewer's own phone connection, unchanged.
export default async function PhoneSettingsPage({ searchParams }: { searchParams?: Promise<{ telephone?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  // Lane TW: the agent's own Twilio account (and, for a team lead, the team's) connects here through Twilio Connect. The
  // brokerage's account is managed on Phone & ISA Voice (the admin page renders the same card for it), so it is left out here.
  const [board, status, telephone, sp] = await Promise.all([
    getWebsiteTelephoneBoardAction(), getPhoneStatusAction(), getTelephoneControlsAction(), searchParams ?? Promise.resolve(undefined),
  ])

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-6">
      {/* Wave 159 (lane R4): the viewer's own connection sits in the column beside the Brokerage card (the board places it),
          instead of below 30-odd rows with an empty column at its side. */}
      <WebsiteTelephoneBoard
        view={board}
        beside={
          <section aria-labelledby="own-phone" className="space-y-3 rounded-lg border border-vip-sand bg-white p-4">
            <div>
              <h2 id="own-phone" className="font-display text-lg font-semibold text-vip-midnight">Your phone connection</h2>
              <p className="text-sm text-muted-foreground">
                {!status.ok
                  ? "Optional: use a phone provider account you already have."
                  : status.scope === "agent"
                    ? "Optional: connect your own Twilio account (Telephone, below), or use your own Telnyx or Bandwidth account for texts. When connected, your texts go out on it instead of the brokerage's line."
                    : "Optional: use the brokerage's own Telnyx or Bandwidth account for texts. When connected, it replaces the platform-provided line for texts across the brokerage."}
              </p>
            </div>
            {telephone.ok ? (
              <TelephoneConnectCard
                views={telephone.views.filter((v) => v.owner !== "brokerage")}
                connectConfigured={telephone.connectConfigured} notSetUpMessage={telephone.notSetUpMessage}
                outcome={sp?.telephone ?? null}
              />
            ) : (
              <div role="alert" className="text-sm text-vip-caution">{telephone.error}</div>
            )}
            {!status.ok ? (
              <div role="alert" className="text-sm text-vip-caution">{status.error}</div>
            ) : (
              <PhoneConnectForm connected={status.connected} scope={status.scope} />
            )}
          </section>
        }
      />
    </div>
  )
}
