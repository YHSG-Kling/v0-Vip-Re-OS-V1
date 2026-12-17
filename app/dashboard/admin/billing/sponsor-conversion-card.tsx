"use client"

// app/dashboard/admin/billing/sponsor-conversion-card.tsx — wave 157, lane 157E.
// THE PERSON'S SURFACE: the offer their former payer's cancellation produced (plan, price, effective date, what continues, what
// stays with the brokerage), the choices the owner named (own plan · join a brokerage that invited them · decline; joining their
// team's accepted plan is automatic), ONE call to action at a time, the honest state of their billing, a download of what is theirs
// and a recorded request for what needs the brokerage's permission. THE PAYER'S SURFACE: who was offered and whether they decided —
// never their plan, price or billing — the controller work a departed agent's open deals created, and "stop sponsoring a team".
// Mounted on /dashboard/admin/billing, the page the paywall sends a lapsed seat to. Payment is on Stripe's own hosted page.
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import {
  decideDepartedDealCustodyAction, exportMySponsorItemsAction, offerSponsorConversionForSeatAction, requestSponsorItemsReleaseAction,
  respondToSponsorConversionOfferAction, startSponsorConversionAction, type MySponsorOffersView, type PayerSponsorView,
} from "@/app/actions/sponsor-conversion"

/** Mirrors lib/kernel/sponsor-conversion.ts CONTROLLER_DECISION_DAYS (a client component cannot import the kernel module). */
const DECISION_DAYS = 3
const date = (s: string) => new Date(Date.parse(s)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
const money = (c: number | null) => (c === null ? "—" : `$${(c / 100).toFixed(2)}`)
const CUSTODIAN_LABEL = { agent: "Yours — download below", both_parties: "Needs the brokerage's permission — request below", former_brokerage: "Stays with the brokerage" } as const
const BILLING_LABEL: Record<string, string> = {
  not_started: "", awaiting_payment: "Your account is ready but locked until your payment is confirmed on the checkout page.",
  active: "Your plan is active.", payment_failed: "Your payment did not go through — your account stays locked until it does. Nothing else was charged.",
  covered_by_other_plan: "Your seat is covered by the plan of the account you joined; nothing is charged to you.", unreadable: "We could not read your billing state right now.",
}

export function SponsorConversionOfferCard({ view }: { view: MySponsorOffersView }) {
  const offers = view.offers
  const offer = offers.find((o) => o.status === "offered" || o.status === "accepted") ?? offers[0]
  const [status, setStatus] = useState(offer?.status)
  const [agreed, setAgreed] = useState(false)
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly")
  const [choice, setChoice] = useState<"own_plan" | "join_other">("own_plan")
  const [invitationId, setInvitationId] = useState<string>(view.invitations[0]?.id ?? "")
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!offer) return null
  const t = offer.terms
  const decide = (decision: "accept" | "decline") => start(async () => {
    const r = await respondToSponsorConversionOfferAction({ offerId: offer.id, decision, termsDigest: offer.terms_digest, billingCycle: cycle, choice, invitationId: choice === "join_other" ? invitationId : null })
    if (r.ok) { setStatus(r.status as typeof status); setMessage(decision === "accept" ? `Agreed. Nothing has been charged. This starts on ${date(t.effective_at)}.` : "Declined. Nothing will be charged.") }
    else setMessage(r.error ?? "That did not work — try again.")
  })
  const begin = () => start(async () => {
    const r = await startSponsorConversionAction(offer.id)
    if (r.ok && r.checkoutUrl) window.location.assign(r.checkoutUrl)
    else if (r.ok) setMessage(r.joinedTeam ? "You joined the account that covers your seat. Nothing is charged to you." : "Your account is ready.")
    else setMessage(r.error ?? "Your plan could not be started yet.")
  })
  const download = () => start(async () => {
    const r = await exportMySponsorItemsAction(offer.id)
    if (!r.ok || !r.bundle) { setMessage(r.error ?? "The download could not be prepared."); return }
    const blob = new Blob([JSON.stringify(r.bundle, null, 2)], { type: "application/json" })
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "my-items.json"; a.click(); URL.revokeObjectURL(a.href)
    setMessage("Downloaded. The download contains only your own items — never client records or account passwords.")
  })
  const askRelease = () => start(async () => {
    const keys = (view.custody ?? []).filter((r) => r.custodian === "both_parties").map((r) => r.key)
    const r = await requestSponsorItemsReleaseAction({ offerId: offer.id, items: keys })
    setMessage(r.ok ? `Your request went to the brokerage (${r.requested ?? 0} item group(s)). Nothing has been copied.` : r.error ?? "The request could not be sent.")
  })
  const billing = BILLING_LABEL[offer.billing_state] ?? ""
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
      {t.controller_deadline_note && <p className="text-sm text-muted-foreground">{t.controller_deadline_note} If your brokerage keeps you as agent of record on a deal, that is its record only — you will not have sign-in access to that deal; its staff work it.</p>}
      {billing && <p role="status" className="text-sm font-medium">{billing}</p>}
      <details className="text-sm"><summary className="cursor-pointer font-medium">What is yours, what needs permission, what stays with the brokerage</summary>
        {/* Small screens: one stacked entry per item. Wider screens: the table (in a scroll container). */}
        <ul className="mt-2 divide-y md:hidden">
          {(view.custody ?? []).map((r) => (
            <li key={r.key} className="py-2">
              <div className="font-medium">{r.item}</div>
              <div className="text-xs text-muted-foreground">{r.movesWhen}</div>
              <div>Who keeps it: {CUSTODIAN_LABEL[r.custodian]}{r.count === null ? "" : ` · ${r.count}`}</div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block overflow-x-auto">
          <table className="mt-2 w-full text-left">
            <thead><tr><th className="py-1">Item</th><th>Who keeps it</th><th>Count</th></tr></thead>
            <tbody>
              {(view.custody ?? []).map((r) => (
                <tr key={r.key} className="border-t align-top"><td className="py-1 pr-2">{r.item}<div className="text-xs text-muted-foreground">{r.movesWhen}</div></td><td className="pr-2">{CUSTODIAN_LABEL[r.custodian]}</td><td>{r.count === null ? "—" : r.count}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex gap-2">
          <Button variant="outline" size="sm" disabled={pending} onClick={download}>Download my own items</Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={askRelease}>Ask the brokerage to release the rest that is mine</Button>
        </div>
      </details>
      {status === "offered" && (
        <div className="space-y-3">
          <fieldset className="space-y-1 text-sm"><legend className="font-medium">Your choice</legend>
            <label className="block"><input type="radio" name="choice" checked={choice === "own_plan"} onChange={() => setChoice("own_plan")} /> Continue on my own plan</label>
            {view.invitations.length > 0 && (
              <label className="block"><input type="radio" name="choice" checked={choice === "join_other"} onChange={() => setChoice("join_other")} /> Join a brokerage that invited me{" "}
                <select aria-label="Invitation" value={invitationId} onChange={(e) => setInvitationId(e.target.value)} disabled={choice !== "join_other"}>
                  {view.invitations.map((i) => <option key={i.id} value={i.id}>{i.brokerage_name ?? "A brokerage"}</option>)}
                </select>
              </label>
            )}
          </fieldset>
          {choice === "own_plan" && (
            <fieldset className="flex gap-4 text-sm"><legend className="sr-only">Billing cycle</legend>
              <label><input type="radio" name="cycle" checked={cycle === "monthly"} onChange={() => setCycle("monthly")} /> Monthly</label>
              <label><input type="radio" name="cycle" checked={cycle === "annual"} onChange={() => setCycle("annual")} /> Annual</label>
            </fieldset>
          )}
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {choice === "own_plan" ? ` I agree to continue on my own plan on the terms above, starting ${date(t.effective_at)}. I understand nothing is charged until I complete payment myself.` : ` I accept this brokerage's invitation, starting ${date(t.effective_at)}. Its plan pays for my seat; nothing is charged to me.`}
          </label>
          <div className="flex gap-2">
            <Button disabled={pending || !agreed || (choice === "own_plan" && !t.price.configured)} onClick={() => decide("accept")}>Agree</Button>
            <Button variant="ghost" disabled={pending} onClick={() => decide("decline")}>No thanks</Button>
          </div>
        </div>
      )}
      {status === "accepted" && <Button disabled={pending} onClick={begin}>Start</Button>}
      {status && !["offered", "accepted"].includes(status) && <p className="text-sm">This offer is {status}.</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </section>
  )
}

/** A stored value in words ("seat_holder" → "Seat holder"): the payer never reads a key. */
const inWords = (v: unknown) => { const t = String(v ?? "").replace(/[_.]+/g, " ").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Not recorded" }

export function SponsorConversionPayerCard({ view }: { view: PayerSponsorView }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [successor, setSuccessor] = useState<Record<string, string>>({})
  const [team, setTeam] = useState(view.teams[0]?.id ?? "")
  const decide = (taskId: string, decision: "successor" | "retain_agent_of_record") => start(async () => {
    const r = await decideDepartedDealCustodyAction({ taskId, decision, successorAgentId: successor[taskId] ?? null })
    setMessage(r.ok ? (decision === "retain_agent_of_record" ? "Recorded: they stay the agent of record on this deal. Your staff work it in the system; they have no sign-in access to it." : "Recorded. The deal stays with your brokerage.") : r.error ?? "That did not work.")
  })
  const stopTeam = () => {
    const name = view.teams.find((t) => t.id === team)?.name ?? "this team"
    if (!window.confirm(`Stop paying for ${name}? Each of its people will be offered their own plan on an existing tier (and the team its own team plan), starting when your current payment ends, with 30 days to decide. Nothing is charged to them unless they agree and pay. Your clients and deals stay with you.`)) return
    start(async () => { const r = await offerSponsorConversionForSeatAction({ teamId: team }); setMessage(r.ok ? `${r.issued ?? 0} offer(s) sent.` : r.error ?? "That did not work.") })
  }
  return (
    <section className="rounded-lg border p-6 space-y-3" aria-labelledby="sponsor-payer-title">
      <h2 id="sponsor-payer-title" className="text-xl font-semibold">Sponsored seats</h2>
      {view.offers.length > 0 && (<>
        <p className="text-sm text-muted-foreground">People offered their own plan. You see whether they decided — never their plan or billing.</p>
        <ul className="text-sm divide-y">
          {view.offers.map((o) => (<li key={o.id} className="py-1 flex flex-wrap justify-between gap-2"><span>{o.name} ({inWords(o.subject_kind).toLowerCase()})</span><span>{inWords(o.status)}</span></li>))}
        </ul>
      </>)}
      {view.custodyTasks.length > 0 && (<>
        <h3 className="font-medium">Open work from departed agents</h3>
        <ul className="text-sm space-y-2">
          {view.custodyTasks.map((t) => (
            <li key={t.id} className="border rounded p-2">
              <div>{t.title}{t.escalated ? " · ESCALATED" : ""}{t.due_date ? ` · decide by ${date(t.due_date)}` : ""}</div>
              {t.transaction_id && view.canDecideCustody && (
                <div className="mt-1 flex flex-wrap gap-2 items-center">
                  <select aria-label="Successor agent" value={successor[t.id] ?? ""} onChange={(e) => setSuccessor({ ...successor, [t.id]: e.target.value })}>
                    <option value="">Choose a successor…</option>
                    {view.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <Button size="sm" disabled={pending || !successor[t.id]} onClick={() => decide(t.id, "successor")}>Name successor</Button>
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => decide(t.id, "retain_agent_of_record")}>Keep them as agent of record (our staff work it)</Button>
                  <p className="w-full text-xs text-muted-foreground">Keeping them as agent of record is a record only — they get no sign-in access to this deal; your staff work it. Decide within {DECISION_DAYS} days (a working reminder for your staff, not a legal period).</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </>)}
      {view.teams.length > 0 && (
        // WAVE 159 round QZ (lane FJ): the review found a bare select and a truncated button with no word of what is sponsored.
        // The count and the teams' names come first; the row wraps and the button's label wraps with it.
        <div className="space-y-2 text-sm">
          <p>
            {view.teams.length === 1 ? "1 team sponsored" : `${view.teams.length} teams sponsored`}: {view.teams.map((t) => t.name).join(", ")}.
            <span className="block text-xs text-muted-foreground">You pay for their seats. Stopping offers each person their own plan; nothing is charged to them unless they agree.</span>
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
              Team
              <select aria-label="Team" className="rounded-md border bg-background px-2 py-2 text-sm text-foreground" value={team} onChange={(e) => setTeam(e.target.value)}>{view.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
            <Button size="sm" variant="outline" className="h-auto min-h-touch whitespace-normal self-end" disabled={pending || !team} onClick={stopTeam}>Stop sponsoring this team…</Button>
          </div>
        </div>
      )}
      {message && <p role="status" className="text-sm">{message}</p>}
    </section>
  )
}
