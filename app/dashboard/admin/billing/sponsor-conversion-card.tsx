"use client"

// app/dashboard/admin/billing/sponsor-conversion-card.tsx — wave 157, lane 157E.
// THE PERSON'S SURFACE: the offer their former payer's cancellation produced (plan, price, effective date, what continues, what
// stays with the brokerage), ONE call to action at a time (accept with explicit agreement → start on the effective date; or
// decline), and the read-only custody plan of their seat. THE PAYER'S SURFACE: who was offered and whether they decided — never
// their plan, price or billing. Mounted on /dashboard/admin/billing, the page the paywall sends a lapsed seat to.
// Payment is taken on Stripe's own hosted page; in this wave's proof Stripe is SIMULATED.
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { respondToSponsorConversionOfferAction, startSponsorConversionAction } from "@/app/actions/sponsor-conversion"
import type { SponsorCustodyPlanRow, SponsorOfferRow, PayerOfferView } from "@/lib/kernel/sponsor-conversion"

const date = (s: string) => new Date(Date.parse(s)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
const money = (c: number | null) => (c === null ? "—" : `$${(c / 100).toFixed(2)}`)
const CUSTODIAN_LABEL = { agent: "Yours", both_parties: "Needs both your and the brokerage's permission", former_brokerage: "Stays with the brokerage" } as const

export function SponsorConversionOfferCard({ offers, custody }: { offers: SponsorOfferRow[]; custody: SponsorCustodyPlanRow[] | null }) {
  const offer = offers.find((o) => o.status === "offered" || o.status === "accepted") ?? offers[0]
  const [status, setStatus] = useState(offer?.status)
  const [agreed, setAgreed] = useState(false)
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly")
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!offer) return null
  const t = offer.terms
  const decide = (decision: "accept" | "decline") => start(async () => {
    const r = await respondToSponsorConversionOfferAction({ offerId: offer.id, decision, termsDigest: offer.terms_digest, billingCycle: cycle })
    if (r.ok) { setStatus(r.status as typeof status); setMessage(decision === "accept" ? `Agreed. Nothing has been charged. Your plan can start on ${date(t.effective_at)}.` : "Declined. Nothing will be charged.") }
    else setMessage(r.error ?? "That did not work — try again.")
  })
  const begin = () => start(async () => {
    const r = await startSponsorConversionAction(offer.id)
    if (r.ok && r.checkoutUrl) window.location.assign(r.checkoutUrl)
    else if (r.ok) setMessage(r.joinedTeam ? "You joined your team's account. Your team's plan covers your seat." : "Your account is ready.")
    else setMessage(r.error ?? "Your plan could not be started yet.")
  })
  return (
    <section className="rounded-lg border p-6 space-y-4" aria-labelledby="sponsor-offer-title">
      <h2 id="sponsor-offer-title" className="text-xl font-semibold">
        {t.kind === "team" ? `Keep ${t.subject_name} running on your own plan` : "Keep your account on your own plan"}
      </h2>
      <p className="text-sm">{t.sponsor.name ?? "Your brokerage"} is ending its payment for your {t.kind === "team" ? "team's seats" : "seat"} on <strong>{date(t.effective_at)}</strong>.</p>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-muted-foreground">Plan</dt><dd>{t.tier_label} · {t.seats} seat{t.seats === 1 ? "" : "s"}{t.seat_cap !== null ? ` (up to ${t.seat_cap})` : ""}</dd>
        <dt className="text-muted-foreground">Price</dt><dd>{t.price.custom_priced ? "Custom — a person will quote it" : t.price.configured ? `${money(t.price.monthly_cents)}/month or ${money(t.price.annual_cents)}/year${t.price.setup_fee_cents ? ` + ${money(t.price.setup_fee_cents)} one-time setup` : ""}` : "Not set yet — this plan cannot be agreed to until it is"}</dd>
        <dt className="text-muted-foreground">Starts</dt><dd>{date(t.effective_at)}</dd>
        <dt className="text-muted-foreground">Decide by</dt><dd>{date(t.window_ends_at)}</dd>
      </dl>
      <p className="text-sm">{t.charge_statement}</p>
      {t.licence_note && <p className="text-sm text-muted-foreground">{t.licence_note}</p>}
      <details className="text-sm"><summary className="cursor-pointer font-medium">What continues and what stays with the brokerage</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr><th className="py-1">Item</th><th>Who keeps it</th><th>Yours now</th></tr></thead>
          <tbody>
            {(custody ?? []).map((r) => (
              <tr key={r.item} className="border-t align-top"><td className="py-1 pr-2">{r.item}<div className="text-xs text-muted-foreground">{r.movesWhen}</div></td><td className="pr-2">{CUSTODIAN_LABEL[r.custodian]}</td><td>{r.count === null ? "—" : r.count}</td></tr>
            ))}
          </tbody>
        </table>
        {!custody && <ul className="mt-2 list-disc pl-5">{[...t.continues.map((i) => `Yours: ${i}`), ...t.needs_permission.map((i) => `Needs permission: ${i}`), ...t.stays_with_brokerage.map((i) => `Stays with the brokerage: ${i}`)].map((l) => <li key={l}>{l}</li>)}</ul>}
      </details>
      {status === "offered" && (
        <div className="space-y-3">
          <fieldset className="flex gap-4 text-sm"><legend className="sr-only">Billing cycle</legend>
            <label><input type="radio" name="cycle" checked={cycle === "monthly"} onChange={() => setCycle("monthly")} /> Monthly</label>
            <label><input type="radio" name="cycle" checked={cycle === "annual"} onChange={() => setCycle("annual")} /> Annual</label>
          </fieldset>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I agree to continue on my own plan on the terms above, starting {date(t.effective_at)}. I understand nothing is charged until I complete payment myself.</label>
          <div className="flex gap-2">
            <Button disabled={pending || !agreed || !t.price.configured} onClick={() => decide("accept")}>Agree to these terms</Button>
            <Button variant="ghost" disabled={pending} onClick={() => decide("decline")}>No thanks</Button>
          </div>
        </div>
      )}
      {status === "accepted" && <Button disabled={pending} onClick={begin}>Start my plan</Button>}
      {status && !["offered", "accepted"].includes(status) && <p className="text-sm">This offer is {status}.</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </section>
  )
}

export function SponsorConversionPayerCard({ offers }: { offers: Array<PayerOfferView & { name: string }> }) {
  if (!offers.length) return null
  return (
    <section className="rounded-lg border p-6 space-y-3" aria-labelledby="sponsor-payer-title">
      <h2 id="sponsor-payer-title" className="text-xl font-semibold">Members offered their own plan</h2>
      <p className="text-sm text-muted-foreground">Each person decides for themselves. You see whether they decided — never their plan or billing. Pending deals and client records stay under your control.</p>
      <ul className="text-sm divide-y">
        {offers.map((o) => (
          <li key={o.id} className="py-1 flex justify-between gap-2"><span>{o.name} ({o.subject_kind})</span><span>{o.status}{o.held ? " · waiting on you to hand over open work" : ""}</span></li>
        ))}
      </ul>
    </section>
  )
}
