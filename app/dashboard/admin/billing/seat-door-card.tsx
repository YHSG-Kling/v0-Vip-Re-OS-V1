"use client"

// app/dashboard/admin/billing/seat-door-card.tsx
// ─────────────────────────────────────────────────────────────────────────────
// THE SEAT DOOR's tenant-facing surface (wave 79 integration). Lane 79A built
// the door — getSeatDoorAction / buySeatPackagesAction / changePlanTierAction
// in app/actions/billing.ts, the paths computed by seatDecision in
// lib/kernel/tier-role-matrix.ts — but mounted no page, so no-orphan-actions /
// wired-surface flagged three actions imported by nothing. OWNER (2026-09-23):
// "if the tenant hits a limit they will be able to either upgrade to a higher
// tier (or lower tier if their business changes) or buy more seats." Every
// button here is one of those three paths, offered ONLY when the door offers
// it (a package is never sold unpriced; a downgrade only when today's
// producers fit). Stripe is written first; the row follows.
//
// WAVE 81A — the MANAGING BROKER block (owner: "there can only be one managing
// broker per brokerage location" … "has to be producing"): one select per
// office (a single-office tenant sees its principal office), the licensed row
// of a managing broker reads "managing broker · <office>" and loses the
// non-producing toggle (the writer refuses it anyway; the card does not offer
// a button that can only fail).
import { useEffect, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import {
  buySeatPackagesAction,
  changePlanTierAction,
  getSeatDoorAction,
  previewSeatPurchaseAction,
  setLicensedProducerAction,
  type SeatDoor,
  type SeatPurchasePreview,
} from "@/app/actions/billing"
import { listManagingBrokerSlotsAction, setManagingBrokerAction } from "@/app/actions/managing-broker"
import type { ManagingBrokerRoster } from "@/lib/kernel/managing-broker"
import { TIER_LABELS, isCanonicalTier, userTypeLabel } from "@/lib/kernel/tier-role-matrix"

export function SeatDoorCard() {
  const [door, setDoor] = useState<SeatDoor | null>(null)
  const [offices, setOffices] = useState<ManagingBrokerRoster | null>(null)
  const [pending, start] = useTransition()
  const { toast } = useToast()

  const load = async () => {
    await Promise.all([
      getSeatDoorAction().then(setDoor).catch((e) => setDoor({ ok: false, error: e instanceof Error ? e.message : "Could not read the seat door", tier: null, seatCount: null, decision: null, message: null, paths: [], licensed: [] })),
      listManagingBrokerSlotsAction().then(setOffices).catch((e) => setOffices({ ok: false, error: e instanceof Error ? e.message : "Could not read the offices", slots: [], eligible: [] })),
    ])
  }
  useEffect(() => { void load() }, [])

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    start(async () => {
      const r = await fn()
      if (r.ok) { toast({ title: done }); await load() }
      else toast({ title: "Not applied", description: r.error ?? "The change was refused", variant: "destructive" })
    })
  }

  if (!door) return null
  if (!door.ok) return <section className="rounded-lg border p-4 text-xs text-destructive">{door.error ?? "Seat door unavailable"}</section>

  const d = door.decision
  // The one item on this card that needs a person (wave 159 round QZ, lane SD): an office with no managing broker. It sat at
  // the bottom, under a long seat-rules paragraph; it is now named first, and the rules sit behind a disclosure.
  const unmanaged = offices?.ok ? offices.slots.filter((s) => !s.managingBrokerLabel) : []
  return (
    <section className="rounded-lg border p-4 space-y-3">
      <div>
        {/* WAVE 159 round QZ (lane FQ7): ONE seat term across the three billing surfaces — "revenue seats", the words
            /settings/billing and Business administration print for the same 9 (this card said "producers seated"). */}
        <h2 className="text-base font-semibold">Revenue seats</h2>
        <p className="text-sm text-muted-foreground">
          {/* WAVE 159 round QZ (lane FJ): the plan is named in words (it printed "multi_location" and "band custom"). */}
          {door.seatCount ?? 0} revenue seat{door.seatCount === 1 ? "" : "s"} in use on the {isCanonicalTier(door.tier) ? TIER_LABELS[door.tier] : "current"} plan
          {d ? (d.limit === null
            ? " · no seat cap on this plan"
            : ` · ${d.bandLimit === null || d.overridden ? `${d.limit - d.extraSeats} on your agreed terms` : `${d.bandLimit} included`}${d.extraSeats ? ` + ${d.extraSeats} purchased` : ""}${d.remaining !== null ? ` · ${d.remaining} remaining` : ""}`) : ""}.
        </p>
        {door.message && <p className="text-xs mt-1">{door.message}</p>}
      </div>
      {unmanaged.length > 0 && (
        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-seat-door="needs-you">
          <p className="font-medium">Needs you: {unmanaged.length === 1 ? "an office has" : `${unmanaged.length} offices have`} no managing broker</p>
          <p className="mt-0.5">{unmanaged.map((s) => s.locationName).join(", ")} — choose one under Managing broker per office, below.</p>
        </div>
      )}
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">How revenue seats are counted</summary>
        <p className="mt-1">
          Agents, team leads, brokers and broker owners are producer seats — the revenue seats your plan counts; staff never take one.
          A broker who runs the shop and does not sell can be marked non-producing below — except an office&apos;s managing broker, who manages that office&apos;s agents and always holds a producing seat.
        </p>
      </details>
      {door.licensed.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Licensed brokers</h3>
          <ul className="space-y-1">
            {door.licensed.map((p) => (
              <li key={p.userId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {p.label} <span className="text-muted-foreground">({userTypeLabel(p.role)})</span>
                  {" — "}
                  {p.managingBrokerOf.length > 0
                    ? <span className="font-medium">managing broker · {p.managingBrokerOf.join(", ")} (seat)</span>
                    : p.producing ? "producing (seat)" : "non-producing (free)"}
                </span>
                {p.managingBrokerOf.length === 0 && (
                  <Button size="sm" variant="outline" className="min-h-touch" disabled={pending}
                    onClick={() => act(() => setLicensedProducerAction(p.userId, !p.producing), p.producing ? `${p.label} marked non-producing` : `${p.label} marked producing`)}>
                    {p.producing ? "Mark non-producing" : "Mark producing"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {offices && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Managing broker per office</h3>
          {!offices.ok && <p className="text-xs text-destructive">{offices.error ?? "Offices unavailable"}</p>}
          {offices.ok && offices.eligible.length === 0 && (
            <p className="text-xs text-muted-foreground">No broker or broker owner is seated yet — invite one to name an office&apos;s managing broker.</p>
          )}
          {offices.ok && (
            <ul className="space-y-1">
              {offices.slots.map((s) => (
                <li key={s.locationId ?? "principal"} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {s.locationName}
                    {s.locationId === null && <span className="text-muted-foreground"> (principal office)</span>}
                    {" — "}
                    {s.managingBrokerLabel ? <span>{s.managingBrokerLabel}{s.assignedAt ? <span className="text-muted-foreground"> · since {s.assignedAt.slice(0, 10)}{s.assignedBy ? " (assigned by an admin)" : ""}</span> : null}</span> : <span className="text-amber-700">no managing broker assigned</span>}
                  </span>
                  <select
                    aria-label={`Managing broker for ${s.locationName}`}
                    className="min-h-touch max-w-full rounded border bg-background px-2 text-sm"
                    disabled={pending || offices.eligible.length === 0}
                    value={s.managingBrokerUserId ?? ""}
                    onChange={(e) => {
                      const userId = e.target.value || null
                      act(() => setManagingBrokerAction({ locationId: s.locationId, userId }), userId ? `Managing broker set for ${s.locationName}` : `Managing broker cleared for ${s.locationName}`)
                    }}
                  >
                    <option value="">— none —</option>
                    {offices.eligible.map((p) => <option key={p.userId} value={p.userId}>{p.label} ({userTypeLabel(p.role)})</option>)}
                  </select>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {door.paths.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {door.paths.map((p, i) => {
            if (p.kind === "upgrade") return (
              <Button key={i} size="sm" variant="outline" disabled={pending} onClick={() => act(() => changePlanTierAction(p.tier), `Moved up to ${p.tier}`)}>
                Upgrade to {p.tier}{p.seats !== null ? ` (${p.seats} seats)` : " (custom seats)"}
              </Button>
            )
            if (p.kind === "downgrade") return (
              <Button key={i} size="sm" variant="outline" disabled={pending} onClick={() => act(() => changePlanTierAction(p.tier), `Moved down to ${p.tier}`)}>
                Downgrade to {p.tier}{p.seats !== null ? ` (${p.seats} seats)` : ""}
              </Button>
            )
            // WAVE 159 QZ (QC1): a buy is PREVIEWED first (proration, renewal, payer, mode, cap) and confirmed against that
            // preview. `packages` is how many MORE the door needs; the purchase takes the new TOTAL (it was sent as the total).
            if (p.kind === "buy_seats") return (
              <SeatPurchasePanel key={i} currentPackages={d?.extraSeats && p.size ? Math.round(d.extraSeats / p.size) : 0} suggestedAdd={p.packages}
                packageSize={p.size} priceCents={p.priceCents} onDone={load} />
            )
            return <span key={i} className="text-xs text-muted-foreground self-center">Contact us for custom seating</span>
          })}
        </div>
      )}
    </section>
  )
}

const money = (cents: number | null | undefined) => (typeof cents === "number" ? `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}` : "—")
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—")

/**
 * BUY SEATS — PREVIEW, THEN CONFIRM (wave 159 round QZ, lane QC1 — gate QZ07). The tenant picks how many seat packages they
 * want in TOTAL; "Preview" asks the server what that costs (previewSeatPurchaseAction: the proration on the next invoice, the
 * renewal, the seats it adds, who pays, test or live, the cap); "Confirm" sends back the preview's seal and nothing else — the
 * server re-checks every fact and refuses when anything moved. One call to action at a time.
 */
export function SeatPurchasePanel({ currentPackages, suggestedAdd = 1, packageSize, priceCents, onDone }: {
  currentPackages: number; suggestedAdd?: number; packageSize: number; priceCents: number; onDone?: () => void | Promise<void>
}) {
  const [target, setTarget] = useState(currentPackages + Math.max(1, suggestedAdd))
  const [preview, setPreview] = useState<SeatPurchasePreview | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const p = preview?.preview ?? null
  const blocked = !!preview && (!preview.ok || preview.blockers.length > 0)
  return (
    <div className="w-full rounded-md border border-vip-sand bg-white p-3 space-y-2" data-testid="seat-purchase-panel">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium" htmlFor="seat-packages-total">Seat packages in total</label>
        <input id="seat-packages-total" type="number" min={0} max={500} value={target} disabled={pending}
          onChange={(e) => { setTarget(Math.max(0, Math.min(500, Math.floor(Number(e.target.value) || 0)))); setPreview(null); setReceipt(null) }}
          className="h-9 w-20 rounded border px-2 text-sm" />
        <span className="text-xs text-muted-foreground">You have {currentPackages} now · {packageSize} seats each · {money(priceCents)} a month per package</span>
        <Button size="sm" variant="outline" disabled={pending || target === currentPackages}
          onClick={() => start(async () => { setError(null); setReceipt(null); setPreview(await previewSeatPurchaseAction(target)) })}>
          Preview the charge
        </Button>
      </div>
      {preview && !preview.ok && <p role="alert" className="text-xs text-destructive">{preview.error ?? "The change could not be priced."}</p>}
      {preview?.ok && p && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4" aria-label="What this change costs">
          <div><dt className="text-muted-foreground">Seats</dt><dd className="font-medium">{p.seatDelta >= 0 ? "+" : ""}{p.seatDelta} ({preview.limitBefore ?? "custom"} → {preview.limitAfter ?? "custom"})</dd></div>
          <div><dt className="text-muted-foreground">{p.trialing ? "Charged when the trial ends" : "On your next invoice"}</dt><dd className="font-medium">{p.trialing ? money(p.seatPackagesRenewalCents) : money(p.proratedNetCents)}</dd></div>
          <div><dt className="text-muted-foreground">Seat packages at renewal</dt><dd className="font-medium">{money(p.seatPackagesRenewalCents)} / period · {day(p.periodEnd)}</dd></div>
          <div><dt className="text-muted-foreground">Paid by</dt><dd className="font-medium">{preview.payerName ?? "This account"}</dd></div>
          <div><dt className="text-muted-foreground">Payment mode</dt><dd className="font-medium">{preview.mode === "sandbox" ? "Test (sandbox) — no money moves" : preview.mode === "live" ? "Live" : "Off in this environment — nothing can be bought"}</dd></div>
          <div><dt className="text-muted-foreground">Monthly seat-spend cap</dt><dd className="font-medium">{preview.capCents === null ? "None recorded" : money(preview.capCents)}</dd></div>
          {p.renewalTotalCents !== null && <div><dt className="text-muted-foreground">Plan + seats at renewal</dt><dd className="font-medium">{money(p.renewalTotalCents)}</dd></div>}
          {p.fractionRemaining !== null && !p.trialing && <div><dt className="text-muted-foreground">Period left</dt><dd className="font-medium">{Math.round(p.fractionRemaining * 100)}%</dd></div>}
        </dl>
      )}
      {preview?.ok && preview.blockers.length > 0 && (
        <ul className="list-disc pl-4 text-xs text-vip-caution">{preview.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
      )}
      {preview?.ok && !blocked && (
        <Button size="sm" disabled={pending}
          onClick={() => start(async () => {
            const r = await buySeatPackagesAction(target, { digest: preview.digest, prorationAt: preview.prorationAt })
            if (r.ok) { setReceipt(`Receipt ${r.receipt.reference ? r.receipt.reference.slice(0, 8).toUpperCase() : "not recorded"} · ${r.receipt.mode === "sandbox" ? "test purchase" : "live purchase"} · ${money(r.receipt.proratedNetCents)} on the next invoice`); setPreview(null); await onDone?.() }
            else setError(r.error)
          })}>
          Confirm — {p && p.deltaPackages >= 0 ? `buy ${p.deltaPackages} package${p.deltaPackages === 1 ? "" : "s"}` : `remove ${Math.abs(p?.deltaPackages ?? 0)} package${Math.abs(p?.deltaPackages ?? 0) === 1 ? "" : "s"}`}
        </Button>
      )}
      {receipt && <p role="status" className="text-xs text-vip-success">{receipt}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
