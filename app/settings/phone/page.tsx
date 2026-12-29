import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getPhoneStatusAction } from "@/app/actions/phone-connect"
import { getWebsiteTelephoneBoardAction } from "@/app/actions/settings/public-site-links"
import { WebsiteTelephoneBoard } from "@/app/components/settings/YourWebsiteCard"
import { getTelephoneControlsAction } from "@/app/actions/voice-tenancy"
import { phoneConnectionIntro } from "@/lib/voice/twilio-tenancy"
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
          <section aria-labelledby="own-phone" className="space-y-3 rounded-lg border border-border bg-white p-4 shadow-sm">
            {/* Wave 159 round QZ (lane SD): the column said Telnyx / Bandwidth, Twilio and "platform-managed" in one breath. It now
                says the default first (nothing to set up), then the one main option (your own Twilio account, through Twilio
                Connect), and keeps the other text providers behind one disclosure — open whenever one is connected.
                ONE LINE, THE REST ON DEMAND (lane WG): the review still read a dense paragraph (the routing ladder, Twilio Connect,
                its token, Telnyx, Bandwidth) and "Telephone — your own Twilio account" over "Your own account". The column is now its
                heading and one line; the routing order and each provider sit behind their own disclosure, every word kept. The edge
                is the board's card edge (the sibling settings pages' Card), not the faint sand rule. */}
            <div>
              <h2 id="own-phone" className="font-display text-lg font-semibold text-vip-midnight">Your phone connection</h2>
              <p className="text-sm text-vip-ink" data-testid="own-phone-line">Optional: use your own phone or text provider account.</p>
            </div>
            {/* Wave 159 round QZ (lane TF): the intro promised "connect a Twilio account of your own below" while the card under it
                said the platform still has to finish that step. phoneConnectionIntro (lib/voice/twilio-tenancy.ts, beside that
                message) promises the button only when Connect can start; otherwise the card's line is the one statement.
                Lane WE: the intro also hears how many numbers the brokerage holds (the board's own count) — it said calls and texts
                "use the brokerage's platform-managed number" beside "0 of 100 included numbers in use". */}
            <details className="rounded-lg border border-border" data-testid="own-phone-routing">
              <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-vip-midnight">Without one: how calls and texts go out</summary>
              <p className="px-3 pb-3 text-sm text-slate-600">
                {phoneConnectionIntro({ statusOk: status.ok, scope: status.ok ? status.scope : null, connectReady: telephone.ok && telephone.connectConfigured, numbers: board.ok ? board.board.telephone.activeNumbers : null })}
              </p>
            </details>
            {telephone.ok ? (
              <TelephoneConnectCard
                views={telephone.views.filter((v) => v.owner !== "brokerage")}
                connectConfigured={telephone.connectConfigured} notSetUpMessage={telephone.notSetUpMessage}
                outcome={sp?.telephone ?? null} bare
              />
            ) : (
              <div role="alert" className="text-sm text-vip-caution">{telephone.error}</div>
            )}
            {!status.ok ? (
              <div role="alert" className="text-sm text-vip-caution">{status.error}</div>
            ) : (
              <details className="rounded-lg border border-border" open={status.connected.length > 0}>
                <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-vip-midnight">
                  Other text providers — Telnyx or Bandwidth{status.connected.length > 0 ? " (connected)" : ""}
                </summary>
                <div className="p-2">
                  <PhoneConnectForm connected={status.connected} scope={status.scope} />
                </div>
              </details>
            )}
          </section>
        }
      />
    </div>
  )
}
