import Link from "next/link"
import { redirect } from "next/navigation"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { createServiceClient } from "@/lib/supabase/service"
import { getSubscriptionOversightAction } from "@/app/actions/superadmin/subscription-oversight"
import { emptyStatesToName, type SubscriptionState, type SubscriptionOversightRow } from "@/lib/platform/subscription-oversight"
import { loadRevenueAnalytics } from "@/lib/platform/revenue-analytics"
import { DUNNING_LADDER } from "@/lib/billing/dunning"
import { RoleGateNotice, SurfaceState } from "@/app/components/shared/role-gate-notice"
import { pluralize } from "@/lib/utils"
import { NO_PRICE_ON_RECORD, SUBSCRIPTION_STATUS_WORDS, formatPlanCents } from "@/lib/billing/plan-catalog"

export const dynamic = "force-dynamic"

function fmtCents(c: number) { return `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}` }

const STATE_BADGE: Record<SubscriptionState, string> = {
  past_due: "bg-red-100 text-red-800", trial_expiring: "bg-amber-100 text-amber-800",
  renewal_due: "bg-blue-100 text-blue-800", no_subscription: "bg-slate-100 text-slate-700",
  trialing: "bg-violet-100 text-violet-800", active: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-100 text-slate-600",
}
// WAVE 159 round QZ (lane FQ7): the five stored statuses read the ONE status vocabulary (SUBSCRIPTION_STATUS_WORDS — "On trial",
// "Payment past due"); the console said "In trial" and "Past due" where the tenant's own page said otherwise (CLAUDE.md §6). The
// two console-only states (a trial about to lapse, a renewal coming up) keep their own words.
const STATE_LABEL: Record<SubscriptionState, string> = {
  // The two console-only states name the stored state they belong to (lane SD): a renewal-due subscription is ACTIVE.
  past_due: SUBSCRIPTION_STATUS_WORDS.past_due, trial_expiring: `${SUBSCRIPTION_STATUS_WORDS.trialing} · ending soon`, renewal_due: `${SUBSCRIPTION_STATUS_WORDS.active} · renewal due`,
  no_subscription: SUBSCRIPTION_STATUS_WORDS.none, trialing: SUBSCRIPTION_STATUS_WORDS.trialing, active: SUBSCRIPTION_STATUS_WORDS.active, cancelled: SUBSCRIPTION_STATUS_WORDS.cancelled,
}
/** Where a plan's monthly price is set — the plan catalogue (app/dashboard/superadmin/plans). The console names the missing price;
 *  this is the door to fix it (it named the problem and offered no control). */
const SET_PRICE_HREF = "/dashboard/superadmin/plans"
const ORDER: SubscriptionState[] = ["past_due", "trial_expiring", "renewal_due", "trialing", "active", "no_subscription", "cancelled"]
/** States in which a subscription should carry a price — where a missing price is an anomaly, not a fact. */
const CHARGED: ReadonlySet<SubscriptionState> = new Set<SubscriptionState>(["active", "renewal_due", "past_due"])
const CHANNEL_WORDS: Record<string, string> = { in_app: "In app", email: "Email", sms: "Text message" }
/** "2026-07" → "Jul 2026": a month a reader can place (the chart labelled bars "07"–"12" with no year). */
const monthWords = (ym: string) => {
  const [y, m] = ym.split("-").map(Number)
  return Number.isFinite(y) && Number.isFinite(m) ? new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : ym
}
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
/** The roster's "Renews" column — what is NEXT for the subscription (the old Detail column only repeated the state). */
function nextDate(r: SubscriptionOversightRow): string {
  if ((r.state === "trialing" || r.state === "trial_expiring") && r.trialEndsOn) return `Trial ends ${shortDate(r.trialEndsOn)}`
  if (r.state === "cancelled") return "Not renewing"
  if (r.state === "no_subscription") return "No subscription to renew"
  return r.renewsOn ? `Renews ${shortDate(r.renewsOn)}` : "Renewal date not on record"
}
/** PURE — the read's one sentence about subscriptions with no price on record (wave 159 round QZ, lane TD). It says what the
 *  records support: no monthly revenue can be calculated for them, and — only when other subscriptions ARE priced — that the
 *  total above leaves them out. It never says they are "being charged": nothing on the page shows a charge. */
function unpricedReadWords(names: readonly string[], totalMrrCents: number): string {
  const n = names.length
  const listed = `${names.slice(0, 3).join(", ")}${n > 3 ? ", …" : ""}`
  return `${pluralize(n, "active subscription")} ${n === 1 ? "has" : "have"} no price on record (${listed}), so no monthly revenue can be calculated for ${n === 1 ? "it" : "them"}.${totalMrrCents > 0 ? ` The monthly recurring revenue above leaves ${n === 1 ? "it" : "them"} out.` : ""}`
}

/** A monthly price the page says out loud: no price on record is said, never printed as $0. */
function priceOf(r: SubscriptionOversightRow): string {
  return r.priceOnRecord === false ? NO_PRICE_ON_RECORD : `${formatPlanCents(r.mrrCents)}/mo`
}

export default async function SuperadminSubscriptionsPage() {
  const gate = await requirePlatformCapability("billing")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) return <RoleGateNotice surface="Subscriptions for every tenant" audience="platform staff whose role includes billing" fallbackHref="/dashboard/superadmin/home" fallbackLabel="platform home" />

  const svc = createServiceClient()
  const [res, revenue, dunningRes] = await Promise.all([
    getSubscriptionOversightAction(),
    loadRevenueAnalytics(svc).catch(() => null),
    // DUNNING LEDGER — the billing-dunning cron's audit spine (platform_dunning_events).
    // Written daily by lib/billing/dunning.ts; this is the staff read.
    svc.from("platform_dunning_events")
      .select("id, brokerage_id, subscription_id, step, channel, detail, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ])
  if (!res.ok) {
    return (
      <div className="p-4 sm:p-6 max-w-3xl mx-auto">
        <SurfaceState kind="error" title={res.error} next={{ label: "Try again", href: "/dashboard/superadmin/subscriptions" }} />
      </div>
    )
  }
  const { rows, queue, counts, totalMrrCents, attentionCount } = res.data
  // WAVE 159 round QZ (lane FJ): a customer being charged with no price on record is the anomaly the read must raise — the page
  // said "$0 MRR is collecting cleanly" while two subscriptions were active at $0.
  const chargedWithoutPrice = rows.filter((r) => CHARGED.has(r.state) && r.priceOnRecord === false)
  const maxMonth = Math.max(1, ...(revenue?.months ?? []).map((m) => m.paidCents))

  // Dunning rollup: recent events (newest first) + each tenant's CURRENT ladder
  // step (the latest event per brokerage — rows already arrive newest-first).
  const dunningEvents = (dunningRes.data ?? []) as Array<{
    id: string; brokerage_id: string; subscription_id: string | null
    step: number; channel: string | null; detail: string | null; created_at: string
  }>
  const tenantNameById = new Map<string, string>(rows.map((r) => [r.brokerageId, r.name]))
  const latestStepByTenant = new Map<string, { step: number; at: string; channel: string | null }>()
  for (const e of dunningEvents) {
    if (!latestStepByTenant.has(e.brokerage_id)) {
      latestStepByTenant.set(e.brokerage_id, { step: e.step, at: e.created_at, channel: e.channel })
    }
  }
  const ladderStepLabel = (step: number) => {
    const rung = DUNNING_LADDER.find((s) => s.step === step)
    return rung ? `Step ${rung.step}/${DUNNING_LADDER.length} (day ${rung.afterDays})` : `Step ${step}`
  }
  const fmtAgo = (iso: string) => {
    const ms = Date.now() - new Date(iso).getTime()
    if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))}m ago`
    if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h ago`
    return `${Math.round(ms / 86_400_000)}d ago`
  }

  return (
    // Bottom padding: the floating launchers sat over the roster's last row (wave 159 round QZ, lane FQ7).
    <div className="p-4 pb-28 sm:p-6 sm:pb-28 max-w-7xl mx-auto space-y-6">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div className="min-w-0">
          {/* TOMBSTONE (wave 159 round QZ, lane TD): an in-page "Platform staff · all tenants" chip stood here, the same words
              directly under the header's scope chip at every width. The survivor is the header's chip — navScopeChip
              (app/config/navigation-config.ts:1736, the platform branch that returns PLATFORM_SCOPE_WORDS), drawn by the shell on
              every platform page (app/components/layout/header.tsx:72). */}
          <h1 className="text-2xl font-bold">Subscriptions — every tenant</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Oversee and manage every subscription: trials expiring, payments past due, renewals due, churn.
          </p>
          {/* The revenue figure is a fact about the book, not a link: it sits with the title, not in the row of links. */}
          <p className="mt-2 text-sm">
            {totalMrrCents > 0 ? (
              <>
                <span className="text-lg font-semibold tabular-nums">{fmtCents(totalMrrCents)}</span>{" "}
                <span className="text-muted-foreground">monthly recurring revenue on record</span>
              </>
            ) : (
              <span className="font-semibold">No monthly recurring revenue on record</span>
            )}
            {/* The "leaves out N with no price on record" line that stood here is said ONCE, in the read below (lane TD). */}
          </p>
        </div>
        <nav aria-label="Related platform pages" className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/superadmin/affiliates" className="rounded-md border px-3 py-1 text-sm">Affiliates</Link>
          <Link href="/dashboard/superadmin/coupons" className="rounded-md border px-3 py-1 text-sm">Coupons</Link>
          {/* "Platform" did not say where it went: it is the platform's money and margin console. */}
          <Link href="/dashboard/superadmin/platform" className="rounded-md border px-3 py-1 text-sm">Margins and platform costs</Link>
        </nav>
      </div>

      {/* ── Your AI team's read ──────────────────────────────────────────────
          A master console's job is to run the tenant base BY EXCEPTION: which
          dollars are actively failing to collect, which are about to walk, and
          where the book is fragile. Deterministic over the same oversight rows
          the table below lists — no new queries. Signal ownership: subscription
          + dunning oversight is the platform_sentinel domain
          (lib/kernel/manager-registry.ts). */}
      {(() => {
        const reads: Array<{ severity: "urgent" | "warn" | "good"; text: string }> = []
        const pastDue = rows.filter((r) => r.state === "past_due")
        const pastDueMrr = pastDue.reduce((s, r) => s + (r.mrrCents ?? 0), 0)
        const expiring = rows.filter((r) => r.state === "trial_expiring")
        const noSub = rows.filter((r) => r.state === "no_subscription")

        if (pastDue.length > 0) {
          reads.push({
            severity: "urgent",
            text: `${fmtCents(pastDueMrr)} of MRR is past due across ${pastDue.length} tenant${pastDue.length === 1 ? "" : "s"} — this is billed revenue actively failing to collect, not forecast. Every day in dunning lowers the odds it lands.`,
          })
        }
        if (expiring.length > 0) {
          const expiringMrr = expiring.reduce((s, r) => s + (r.mrrCents ?? 0), 0)
          const soonest = expiring.reduce((a, b) =>
            (a.daysToTrialEnd ?? 99) <= (b.daysToTrialEnd ?? 99) ? a : b)
          reads.push({
            severity: "warn",
            text: `${expiring.length} trial${expiring.length === 1 ? "" : "s"} expiring${expiringMrr > 0 ? ` (${fmtCents(expiringMrr)} at stake)` : ""} — soonest is ${soonest.name} in ${soonest.daysToTrialEnd ?? 0} day${soonest.daysToTrialEnd === 1 ? "" : "s"}. A trial that ends without a conversation converts by accident, not by design.`,
          })
        }
        if (chargedWithoutPrice.length > 0) {
          reads.push({
            severity: "warn",
            // What the records support, and no more (wave 159 round QZ, lane TD): "lower than what is being charged" claimed a charge
            // the page itself showed never happened ($0 collected, no invoice paid). A missing price means the monthly revenue cannot
            // be calculated for these subscriptions; where other subscriptions are priced, the total above leaves these out.
            text: unpricedReadWords(chargedWithoutPrice.map((r) => r.name), totalMrrCents),
          })
        }
        if (noSub.length > 0) {
          reads.push({
            severity: "warn",
            text: `${noSub.length} tenant${noSub.length === 1 ? " has" : "s have"} no subscription attached — they're on the platform without a billing relationship. That's either intentional (comp/pilot) or silent leakage; either way it should be a decision, not a default.`,
          })
        }
        // Concentration: how exposed is the book to its largest account?
        if (totalMrrCents > 0 && rows.length > 1) {
          const top = rows.reduce((a, b) => ((a.mrrCents ?? 0) >= (b.mrrCents ?? 0) ? a : b))
          const share = Math.round(((top.mrrCents ?? 0) / totalMrrCents) * 100)
          if (share >= 40) {
            reads.push({
              severity: "warn",
              text: `${top.name} is ${share}% of total MRR — the book is concentrated. Losing one account would move the whole number, so treat their health as a platform metric.`,
            })
          }
        }
        if (reads.length === 0) {
          reads.push({
            severity: "good",
            text: `Nothing needs intervention — no past-due balances, no trials about to lapse, every tenant on a subscription with a price on record.${totalMrrCents > 0 ? ` ${fmtCents(totalMrrCents)} MRR is collecting cleanly.` : ""}`,
          })
        }

        const STYLE: Record<string, string> = {
          urgent: "border-red-200 bg-red-50/60", warn: "border-amber-200 bg-amber-50/60", good: "border-emerald-200 bg-emerald-50/60",
        }
        const DOT: Record<string, string> = { urgent: "bg-red-500", warn: "bg-amber-500", good: "bg-emerald-500" }

        return (
          <section className="rounded-lg border border-indigo-200 p-4 space-y-2">
            <h2 className="text-sm font-semibold">Your AI team&apos;s read</h2>
            {reads.map((r, i) => (
              <div key={i} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 ${STYLE[r.severity]}`}>
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${DOT[r.severity]}`} />
                <p className="text-sm leading-relaxed">{r.text}</p>
              </div>
            ))}
            {chargedWithoutPrice.length > 0 && (
              <Link href={SET_PRICE_HREF} className="inline-flex min-h-touch items-center rounded-md bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700">
                Set plan prices
              </Link>
            )}
          </section>
        )
      })()}

      {/* Nothing collected in the window (wave 159 round QZ, lane TD): no trend to draw, so no "Revenue trend" card of zeros and
          "not measured" — one line saying what was collected, over which months, and the churn that IS measured. The price that
          is missing is said once, in the read above, with its one "Set plan prices" door. */}
      {revenue && revenue.months.every((m) => m.paidCents === 0) && (
        <section className="rounded-lg border p-4 space-y-1" aria-labelledby="revenue-this-month" data-testid="revenue-this-month">
          <h2 id="revenue-this-month" className="text-lg font-semibold">Revenue this month</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-bold tabular-nums text-foreground">{fmtCents(revenue.currentMrrCents)}</span>. No revenue was collected in the last {revenue.months.length} months{revenue.months.length > 0 ? ` (${monthWords(revenue.months[0].month)} to ${monthWords(revenue.months[revenue.months.length - 1].month)})` : ""} — no invoice was paid.
            {revenue.churnMeasured ? ` Churn ${(revenue.churnRate * 100).toFixed(1)}% (${revenue.cancelledInWindow} cancelled of ${revenue.activeCount + revenue.cancelledInWindow} in ${revenue.months.length} months).` : " Churn: not measured yet (no subscriptions to measure)."}
          </p>
        </section>
      )}

      {/* Revenue trend — collected (paid) revenue by month + churn, from billing_invoices */}
      {revenue && revenue.months.some((m) => m.paidCents > 0) && (
        <section className="rounded-lg border p-4 space-y-3">
          <div className="flex items-end justify-between flex-wrap gap-2">
            <h2 className="text-lg font-semibold">Revenue trend</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span><span className="font-bold tabular-nums">{fmtCents(revenue.currentMrrCents)}</span> <span className="text-muted-foreground">collected this month</span></span>
              {/* An up-arrow for no change was misleading: flat reads flat. And growth from a month that collected nothing is not
                  measured — it read "No change month over month" over six $0 months (wave 159 round QZ, lane SD). */}
              {!revenue.momMeasured ? (
                <span className="text-muted-foreground">Month-over-month change: not measured yet (nothing was collected the month before)</span>
              ) : Math.round(revenue.momGrowth * 100) === 0 ? (
                <span className="text-muted-foreground">No change month over month</span>
              ) : (
                <span className={revenue.momGrowth > 0 ? "text-emerald-700" : "text-red-700"}>
                  <span aria-hidden>{revenue.momGrowth > 0 ? "▲" : "▼"} </span>{revenue.momGrowth > 0 ? "Up" : "Down"} {(Math.abs(revenue.momGrowth) * 100).toFixed(0)}% month over month
                </span>
              )}
              {revenue.churnMeasured ? (
                <span><span className="font-bold tabular-nums">{(revenue.churnRate * 100).toFixed(1)}%</span> <span className="text-muted-foreground">churn ({revenue.cancelledInWindow} cancelled of {revenue.activeCount + revenue.cancelledInWindow} in {revenue.months.length} months)</span></span>
              ) : (
                <span className="text-muted-foreground">Churn: not measured yet (no subscriptions to measure)</span>
              )}
              <span className="text-muted-foreground">{revenue.activeCount} active · {revenue.trialingCount} trialing · {revenue.cancelledInWindow} cancelled</span>
            </div>
          </div>
          {/* WAVE 159 round QZ (lane FQ7): six flat $0 bars labelled 07–12 with no year were a chart of nothing — placeholder art.
              The window with nothing collected is the one-line "Revenue this month" above (lane TD); this card draws only money. */}
          <div className="flex items-end gap-2 h-24">
            {revenue.months.map((m) => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full rounded-t bg-emerald-500/70" style={{ height: `${Math.max(3, Math.round((m.paidCents / maxMonth) * 80))}px` }} title={`${monthWords(m.month)}: ${fmtCents(m.paidCents)} (${m.invoices} invoices)`} />
                <span className="text-[11px] text-muted-foreground">{monthWords(m.month)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* State counts */}
      {/* WAVE 159 round QZ (lane FQ7): seven tiles, six of them reading 0, were space spent on nothing. A state with subscriptions
          in it gets a tile; the empty ones are named on one line, so the reader still knows they were counted. */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2">
          {ORDER.filter((s) => counts[s] > 0).map((s) => (
            <div key={s} className="rounded-lg border p-3">
              <div className="text-2xl font-bold tabular-nums">{counts[s]}</div>
              <div className={"mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium " + STATE_BADGE[s]}>{STATE_LABEL[s]}</div>
            </div>
          ))}
        </div>
        {/* A sub-state's parent is not named as empty while the sub-state holds subscriptions (lane SD): "None … Active" sat under
            "2 active" because both were bucketed "Renewal due" — which IS active. lib/platform/subscription-oversight.ts decides. */}
        {emptyStatesToName(counts, ORDER).length > 0 && (
          <p className="text-sm text-muted-foreground">
            None in these states: {emptyStatesToName(counts, ORDER).map((s) => STATE_LABEL[s]).join(", ")}.
          </p>
        )}
      </div>

      {/* Attention queue — needs a human */}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Needs attention ({attentionCount})</h2>
        {queue.length === 0 ? (
          <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
            Nothing needs attention — no payment is past due and no trial is about to lapse.
            {chargedWithoutPrice.length > 0 ? " Plan pricing still needs a look (see the read above)." : ""}
          </div>
        ) : (
          <div className="space-y-2">
            {queue.map((r) => (
              <Link key={r.brokerageId} href={`/dashboard/superadmin/brokerages/${r.brokerageId}`} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 hover:bg-muted/50">
                <span className={"shrink-0 rounded px-2 py-0.5 text-xs font-semibold " + STATE_BADGE[r.state]}>{STATE_LABEL[r.state]}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{r.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{r.reason}</p>
                  {/* THE DUNNING CONTACT. Merged from the deleted
                      app/actions/billing.ts:getDelinquentAccounts, whose only
                      advantage over this queue was carrying the brokerage email
                      — an attention row that says a tenant is past due without
                      saying who to reach is half an alert. */}
                  {r.email ? (
                    <p className="text-xs text-muted-foreground/80 truncate">{r.email}</p>
                  ) : (
                    <p className="text-xs italic text-muted-foreground/60 truncate">No billing email on file</p>
                  )}
                </div>
                <span className="shrink-0 text-sm font-semibold">{priceOf(r)}</span>
                <span className="shrink-0 text-xs font-medium text-indigo-600">Manage →</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Dunning ledger — platform_dunning_events (written by the billing-dunning cron) */}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Dunning — recovery ladder</h2>
        {dunningRes.error ? (
          <div role="alert" className="rounded-lg border p-4 text-sm text-red-700">The payment reminders could not be read just now. Nothing was changed.</div>
        ) : dunningEvents.length === 0 ? (
          <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
            No payment reminders yet — no past-due subscription has needed one. Each reminder step will appear here.
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {/* Per-tenant current ladder step */}
            <div className="rounded-lg border p-4 space-y-2">
              <h3 className="text-sm font-semibold">Tenants on the ladder ({latestStepByTenant.size})</h3>
              <p className="text-xs text-muted-foreground">Latest step sent per tenant (day 0 → 3 → 7 → 14; each step sent once per past-due episode).</p>
              <ul className="space-y-1.5">
                {[...latestStepByTenant.entries()].map(([brokerageId, s]) => (
                  <li key={brokerageId} className="flex items-center gap-2 text-sm">
                    <span className={"shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold " + (s.step >= 4 ? "bg-red-100 text-red-800" : s.step >= 3 ? "bg-orange-100 text-orange-800" : "bg-amber-100 text-amber-800")}>
                      {ladderStepLabel(s.step)}
                    </span>
                    <Link href={`/dashboard/superadmin/brokerages/${brokerageId}`} className="min-w-0 flex-1 truncate text-sm font-medium text-indigo-600">
                      {tenantNameById.get(brokerageId) ?? "A customer not on this list"}
                    </Link>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{CHANNEL_WORDS[s.channel ?? "in_app"] ?? "Other channel"} · {fmtAgo(s.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
            {/* Recent events */}
            <div className="rounded-lg border p-4 space-y-2">
              <h3 className="text-sm font-semibold">Recent dunning events</h3>
              <ul className="space-y-1.5">
                {dunningEvents.slice(0, 12).map((e) => (
                  <li key={e.id} className="flex items-center gap-2 text-xs">
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">step {e.step}</span>
                    <span className="shrink-0 font-medium">{tenantNameById.get(e.brokerage_id) ?? "A customer not on this list"}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground" title={e.detail ?? undefined}>{e.detail ?? ""}</span>
                    <span className="shrink-0 text-muted-foreground">{CHANNEL_WORDS[e.channel ?? "in_app"] ?? "Other channel"} · {fmtAgo(e.created_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Full roster */}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">All subscriptions ({rows.length})</h2>
        {/* Phone: one card per tenant, its Manage link always in view (the table cut it off at 390 with no scroll cue). */}
        <ul className="md:hidden space-y-2" aria-label="All subscriptions">
          {rows.map((r) => (
            <li key={r.brokerageId} className="rounded-lg border p-3 space-y-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 font-medium break-words">{r.name}</p>
                <span className={"rounded px-1.5 py-0.5 text-[11px] font-medium " + STATE_BADGE[r.state]}>{STATE_LABEL[r.state]}</span>
              </div>
              <p className="text-xs text-muted-foreground">{r.tier} · {priceOf(r)} · {nextDate(r)}</p>
              <div className="flex flex-wrap gap-x-4">
                <Link href={`/dashboard/superadmin/brokerages/${r.brokerageId}`} className="inline-flex min-h-touch items-center text-sm font-medium text-indigo-700">Manage {r.name} →</Link>
                {r.priceOnRecord === false && (
                  <Link href={SET_PRICE_HREF} className="inline-flex min-h-touch items-center text-sm font-medium text-amber-900 underline underline-offset-2">Set the {r.tier} price</Link>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Every tenant&apos;s subscription: plan, state, monthly price and what is next</caption>
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th scope="col" className="p-2">Tenant</th><th scope="col" className="p-2">Plan</th><th scope="col" className="p-2">State</th><th scope="col" className="p-2">Monthly price</th><th scope="col" className="p-2">Next</th><th scope="col" className="p-2"><span className="sr-only">Manage</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.brokerageId} className="border-t">
                  <td className="p-2 font-medium">{r.name}</td>
                  <td className="p-2">{r.tier}</td>
                  <td className="p-2"><span className={"rounded px-1.5 py-0.5 text-[11px] font-medium " + STATE_BADGE[r.state]}>{STATE_LABEL[r.state]}</span></td>
                  <td className={`p-2 tabular-nums ${r.priceOnRecord === false ? "text-xs text-amber-900" : ""}`}>
                    {priceOf(r)}
                    {r.priceOnRecord === false && (
                      <Link href={SET_PRICE_HREF} className="ml-2 font-medium underline underline-offset-2" aria-label={`Set the ${r.tier} plan's price`}>Set price</Link>
                    )}
                  </td>
                  <td className="p-2 text-xs text-muted-foreground">{nextDate(r)}</td>
                  <td className="p-2 text-right"><Link href={`/dashboard/superadmin/brokerages/${r.brokerageId}`} className="text-xs font-medium text-indigo-700" aria-label={`Manage ${r.name}`}>Manage →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
