// app/own-plan/[token]/page.tsx — THE OWN-PLAN OFFER LINK'S LANDING PAGE (wave 159 round QZ, lane QM2).
//
// Integrator ruling on the 157E open item: a departing agent's offer to continue on their own plan is not tenant data, so it is
// reachable WITHOUT a seat. This page sits OUTSIDE the tenant shell (no /dashboard layout, public by name in app/constants/auth.ts,
// no session read) and does exactly two things: show the offer's terms and let the person accept or decline them, then — on the
// 'accepted' link, on or after the start date — start their own plan (Stripe's hosted checkout). The signed link in the URL is the
// only credential (lib/kernel/sponsor-conversion.ts verifySponsorOfferLink); every read and write goes through
// app/actions/sponsor-conversion.ts …ByLinkAction, which reads ONE row — the offer — and returns a projection of its terms. Nothing
// of the former brokerage (contacts, deals, listings, documents, reports) is read or shown here.

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { getSponsorOfferByLinkAction, respondToSponsorOfferByLinkAction, startSponsorOwnPlanByLinkAction } from "@/app/actions/sponsor-conversion"

export const dynamic = "force-dynamic"
// The link is a credential: never indexed, never sent on as a referrer (the checkout page it leads to must not receive it).
export const metadata = { title: "Your own plan", robots: { index: false, follow: false }, referrer: "no-referrer" as const }

const date = (s: string) => new Date(Date.parse(s)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
const dollars = (c: number | null) => (c === null ? null : `$${(c / 100).toFixed(2)}`)

/** The refusal codes the doors return, in words a person reads (never the code itself). */
const WORDS: Record<string, string> = {
  link_invalid: "This link has expired or is not valid. Ask your former brokerage or support to send you a new one.",
  link_used: "This link was already used.",
  not_your_offer: "This link is addressed to someone else.",
  not_found: "That offer no longer exists.",
  read_refused: "The offer could not be loaded just now. Try again in a minute.",
  choose: "Choose accept or decline.",
  terms_changed: "The terms changed since this page loaded. Review them again before agreeing.",
  expired: "This offer has closed.",
  not_open: "This offer was already decided.",
  price_not_configured: "This plan's price is not set yet, so it cannot be agreed to. Nothing has been charged.",
  custom_priced: "This plan is custom-priced. A person will quote it before anything can be agreed.",
  already_covered: "You already accepted a plan for this seat.",
  write_refused: "Your answer could not be saved just now. Nothing was charged. Try again in a minute.",
  not_accepted: "Accept the offer first.",
  withdrawn: "Your brokerage reinstated its plan, so your seat continues as before and nothing is charged.",
  already_paying: "This account already belongs to a paying workspace.",
  seat_gate: "The plan you are joining has no free seat right now.",
  team_not_converted: "Your team lead accepted the team plan but has not started it yet. You will join it once they do.",
  membership_refused: "Your seat could not be moved to your new account. Nothing was charged. Contact support.",
  tenant_refused: "Your new account could not be created. Nothing was charged. Try again, or contact support.",
}
const STATUS_WORDS: Record<string, string> = {
  accepted: "You already accepted this offer. Use the start link we e-mailed you to start your plan on its start date.",
  declined: "You declined this offer. Nothing is charged.",
  converted: "Your own plan has started. Sign in with your e-mail address to open your new account.",
  expired: "This offer has closed. Nothing was charged.",
  withdrawn: "Your brokerage kept paying for your seat, so this offer was withdrawn. Nothing was charged.",
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-muted/30 flex items-center justify-center p-6">
      <Card className="max-w-xl w-full">
        <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">{children}</CardContent>
      </Card>
    </main>
  )
}

export default async function OwnPlanOfferPage({ params, searchParams }: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ e?: string; done?: string; emailed?: string }>
}) {
  const { token } = await params
  const q = await searchParams
  const view = await getSponsorOfferByLinkAction(String(token ?? ""))

  if (!view.ok || !view.terms) {
    // QZ FP2 (review C P2-4): the words come from the VERIFIED link's own answer only. `?done=` is a query string anyone can append —
    // it used to override an invalid, expired or unreadable link with "Your own plan has started" / "You declined". A decided
    // offer already reads link_used with its stored status, which says the same thing truthfully.
    const words = view.code === "link_used" ? (STATUS_WORDS[view.status ?? ""] ?? WORDS.link_used)
      : (WORDS[view.code ?? ""] ?? WORDS.link_invalid)
    return <Shell title="Your own plan"><p>{words}</p></Shell>
  }

  const t = view.terms
  const monthly = dollars(t.price.monthlyCents)
  const annual = dollars(t.price.annualCents)
  const refusal = q.e ? (q.e === "wait" ? `Your own plan starts on ${date(t.startsAt)}. Open this link again on that date.` : (WORDS[q.e] ?? WORDS.write_refused)) : null

  if (t.state === "accepted") {
    return (
      <Shell title={`Your ${t.tierLabel} plan`}>
        {q.done === "accepted" && <p className="font-medium">You accepted. {q.emailed === "1" ? "We e-mailed you this link so you can come back to it." : "Keep this link — it is how you start your plan."}</p>}
        {refusal && <p className="text-destructive">{refusal}</p>}
        <p>Your own plan starts on {date(t.startsAt)}. Start it on or after that date and before {date(t.windowEndsAt)}. You pay on the secure checkout page; nothing is charged before that.</p>
        {t.canStart
          ? (
            <form action={startSponsorOwnPlanByLinkAction}>
              <input type="hidden" name="token" value={token} />
              <Button type="submit">Start my plan</Button>
            </form>
          )
          : <p className="text-muted-foreground">Come back to this link on {date(t.startsAt)} to start it.</p>}
      </Shell>
    )
  }

  return (
    <Shell title={t.kind === "team" ? `Keep ${t.subjectName} running on your own plan` : "Keep your account on your own plan"}>
      <CardDescription>
        {t.sponsorName ?? "Your brokerage"} is ending its payment for your {t.kind === "team" ? "team's seats" : "seat"}. You can continue on the {t.tierLabel} plan starting {date(t.startsAt)}, or decline. Decide by {date(t.windowEndsAt)}.
      </CardDescription>
      {refusal && <p className="text-destructive">{refusal}</p>}
      <p>
        {t.price.customPriced ? "Custom pricing — a person will quote it."
          : !t.price.configured ? "The price of this plan is not set yet."
          : [monthly && `${monthly} a month`, annual && `${annual} a year`].filter(Boolean).join(" or ")}
      </p>
      <p>{t.chargeStatement}</p>
      {t.continues.length > 0 && <div><p className="font-medium">Comes with you</p><ul className="list-disc pl-5">{t.continues.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {t.staysWithBrokerage.length > 0 && <div><p className="font-medium">Stays with the brokerage</p><ul className="list-disc pl-5">{t.staysWithBrokerage.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {t.licenceNote && <p className="text-muted-foreground">{t.licenceNote}</p>}
      <form action={respondToSponsorOfferByLinkAction} className="space-y-3">
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="termsDigest" value={t.termsDigest} />
        <input type="hidden" name="decision" value="accept" />
        {monthly && annual
          ? (
            <fieldset className="flex gap-4">
              <label className="flex items-center gap-2"><input type="radio" name="billingCycle" value="monthly" defaultChecked /> Monthly</label>
              <label className="flex items-center gap-2"><input type="radio" name="billingCycle" value="annual" /> Yearly</label>
            </fieldset>
          )
          : <input type="hidden" name="billingCycle" value={annual && !monthly ? "annual" : "monthly"} />}
        <Button type="submit">I accept these terms</Button>
      </form>
      <form action={respondToSponsorOfferByLinkAction}>
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="decision" value="decline" />
        <Button type="submit" variant="outline">Decline</Button>
      </form>
    </Shell>
  )
}
