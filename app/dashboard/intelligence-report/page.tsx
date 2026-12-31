import { redirect } from "next/navigation"
import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isTenancyPrincipal, PRINCIPAL_ROLES } from "@/lib/kernel/tenancy-principal"
import {
  composeIntelligenceReport,
  lastMonthKeys,
  loadIntelligenceFacts,
  monthWindow,
} from "@/lib/kernel/intelligence-report"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"
import { loadDealContinuity, type ContinuityReceipt } from "@/lib/kernel/continuity-receipt"
import { Badge } from "@/components/ui/badge"

// TOMBSTONE: app/dashboard/intelligence-report/trust-receipts-card.tsx merged here (its one importer); this file is the survivor.
/**
 * TRUST RECEIPTS — the broker-visible half of the Continuity Engine. The
 * client portal already shows each party "your paperwork, loan milestones,
 * and timeline were verified in sync just now"; until this card, no broker
 * surface showed the same proof. It lives HERE (the Monthly Intelligence
 * Report) because this page is the principal's proof surface — "measured,
 * not claimed", already reading self-heal events — and it is gated by the
 * exact tier-parity principal idiom (isTenancyPrincipal) in page.tsx; this
 * card renders only behind that gate.
 *
 * ONE implementation: every receipt below is loadDealContinuity — the SAME
 * live per-deal contract checks the portal runs (never a parallel compute),
 * so what the broker sees can never disagree with what the client sees.
 * Live at read: "verified just now" is literally true. Read-only.
 */

interface DealReceiptRow {
  id: string
  label: string
  /** parties (buyer/seller/primary contact on the deal) whose portal shows this same receipt */
  partiesInformed: number
  /** the deal's last recorded update */
  updatedAt: string | null
  receipt: ContinuityReceipt
}

/** PURE: the honest rollup line over the shown receipts. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function composeTrustRollup(receipts: Array<Pick<ContinuityReceipt, "status" | "repairedLast30d">>): string {
  if (receipts.length === 0) {
    return "No active deals right now — trust receipts appear here the moment a deal is under way."
  }
  const attention = receipts.filter((r) => r.status === "attention").length
  const repaired = receipts.reduce((s, r) => s + r.repairedLast30d, 0)
  if (attention > 0) {
    return `${attention} of ${receipts.length} active deal${receipts.length === 1 ? "" : "s"} ${attention === 1 ? "has" : "have"} an item getting a closer look — the rest verified in sync just now.`
  }
  const base = `Every active deal shown (${receipts.length}) verified in sync just now`
  return repaired > 0
    ? `${base} — ${repaired} sync hiccup${repaired === 1 ? " was" : "s were"} caught and repaired automatically in the last 30 days.`
    : `${base}.`
}

const STATUS_STYLE: Record<ContinuityReceipt["status"], { label: string; className: string }> = {
  verified: { label: "Verified", className: "bg-emerald-100 text-emerald-800" },
  repaired: { label: "Verified · repaired", className: "bg-sky-100 text-sky-800" },
  attention: { label: "Closer look", className: "bg-amber-100 text-amber-800" },
}

const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"

async function TrustReceiptsCard({ brokerageId }: { brokerageId: string }) {
  const svc = createServiceClient()

  // Recent active deals — the same active-deal shape the QBR loader counts.
  const { data: deals } = await svc.from("transactions")
    .select("id, deal_name, client_name, property_address, updated_at, contact_id, buyer_contact_id, seller_contact_id")
    .eq("brokerage_id", brokerageId).is("deleted_at", null)
    .not("status", "in", '("closed","cancelled")')
    .order("updated_at", { ascending: false })
    .limit(8)

  const rows: DealReceiptRow[] = await Promise.all(
    ((deals ?? []) as any[]).map(async (d) => ({
      id: d.id as string,
      label: (d.deal_name || d.property_address || d.client_name || `Deal ${String(d.id).slice(0, 8)}`) as string,
      partiesInformed: [d.contact_id, d.buyer_contact_id, d.seller_contact_id].filter(Boolean).length,
      updatedAt: (d.updated_at ?? null) as string | null,
      receipt: await loadDealContinuity(svc, { brokerageId, transactionId: d.id }),
    })),
  )

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Trust receipts — deal continuity</CardTitle>
        <p className="text-sm font-medium leading-snug">{composeTrustRollup(rows.map((r) => r.receipt))}</p>
        <p className="text-xs text-muted-foreground">
          The same live verification each client sees on their portal — paperwork, loan milestones, and
          follow-through checked against the real ledgers at this moment, per deal.
        </p>
      </CardHeader>
      {rows.length > 0 && (
        <CardContent>
          <dl className="divide-y">
            {rows.map((r) => (
              <div key={r.id} className="flex items-baseline justify-between gap-4 py-1.5">
                <dt className="min-w-0 text-sm">
                  <span className="block truncate">{r.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.partiesInformed} {r.partiesInformed === 1 ? "party" : "parties"} informed · last deal update {fmtDay(r.updatedAt)}
                    {r.receipt.repairedLast30d > 0 ? ` · ${r.receipt.repairedLast30d} auto-repair${r.receipt.repairedLast30d === 1 ? "" : "s"} (30d)` : ""}
                  </span>
                </dt>
                <dd className="shrink-0 text-right">
                  <Badge className={`text-[10px] ${STATUS_STYLE[r.receipt.status].className}`}>
                    {STATUS_STYLE[r.receipt.status].label}
                  </Badge>
                  {r.receipt.openItems > 0 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {r.receipt.openItems} open item{r.receipt.openItems === 1 ? "" : "s"}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      )}
    </Card>
  )
}


export const dynamic = "force-dynamic"

export const metadata = {
  title: "Monthly Intelligence Report | Kernel OS",
  description:
    "Proof your AI team got measurably better this month — draft quality, earned autonomy, attribution, activity, and trust, every number from a ledger.",
}

/**
 * THE MONTHLY INTELLIGENCE REPORT — the owner's proof surface over the OS's
 * closed learning loops. Tenant-principal gated (same tier-parity rule as the
 * QBR / earned-autonomy actions). All numbers via the ONE pure composer in
 * lib/kernel/intelligence-report.ts — the board packet renders the same
 * sections. Sections with no data this month are omitted, never zero-padded.
 */
export default async function IntelligenceReportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: me } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  const brokerageId = (me as any)?.brokerage_id as string | null
  if (!brokerageId) redirect("/dashboard/onboarding")

  // TIER PARITY (same rule as the QBR / autonomy grant actions): broker/admin
  // always; solo agent IS the principal; team tier → the team lead.
  const svc = createServiceClient()
  const principal =
    PRINCIPAL_ROLES.has(String((me as any)?.user_type ?? "")) ||
    (await isTenancyPrincipal(svc, {
      userId: user.id,
      brokerageId,
      // user_type, never legacy users.role — PRINCIPAL_ROLES is user_type vocabulary.
      role: String((me as any)?.user_type ?? ""),
    }))
  if (!principal) return <RoleGateNotice surface="The intelligence report" audience="the brokerage's principal — broker, owner or admin" />

  // Month picker — the last 6 months; default to the current month.
  const months = lastMonthKeys(6)
  const { month } = await searchParams
  const monthKey = month && months.includes(month) ? month : months[0]

  const facts = await loadIntelligenceFacts(svc, brokerageId, monthKey)
  const report = composeIntelligenceReport(facts)

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Monthly Intelligence Report</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Proof your AI team got measurably better — every number below traces to a ledger row in the{" "}
          {report.monthLabel} window. Loops with nothing to show this month are omitted, never zero-padded.
        </p>
      </div>

      {/* Month picker — last 6 months, newest first */}
      <div className="flex flex-wrap gap-2">
        {months.map((key) => {
          const active = key === monthKey
          return (
            <Link
              key={key}
              href={`/dashboard/intelligence-report?month=${key}`}
              className={
                active
                  ? "rounded-full border border-primary bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
                  : "rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-muted"
              }
            >
              {monthWindow(key).label}
            </Link>
          )
        })}
      </div>

      {report.empty ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium">Nothing measurable yet for {report.monthLabel}.</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              This report only shows numbers with ledger rows behind them. As your AI team drafts replies,
              earns autonomy grants, attributes closings, and works deals, the proof appears here month by
              month — measured, not claimed.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {report.sections.map((s) => (
            <Card key={s.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{s.title}</CardTitle>
                <p className="text-sm font-medium leading-snug">{s.headline}</p>
              </CardHeader>
              <CardContent>
                {s.id === "promoter_quotes" ? (
                  // Verbatims read as quotes, not metric rows — their words, as written.
                  <div className="space-y-3">
                    {s.lines.map((l, i) => (
                      <blockquote key={i} className="border-l-2 border-primary/40 pl-3 text-sm italic leading-snug">
                        {l.value}
                      </blockquote>
                    ))}
                  </div>
                ) : (
                  <dl className="divide-y">
                    {s.lines.map((l, i) => (
                      <div key={i} className="flex items-baseline justify-between gap-4 py-1.5">
                        <dt className="text-sm text-muted-foreground">{l.label}</dt>
                        <dd className="text-right text-sm">
                          <span className="font-medium">{l.value}</span>
                          {l.delta ? <span className="ml-2 text-xs text-muted-foreground">{l.delta}</span> : null}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </CardContent>
            </Card>
          ))}
          <p className="text-xs text-muted-foreground">
            Composed from the operating ledgers (drafts, policy decisions, attribution credits, voice calls,
            transactions, manager signals, self-heal events, your team&apos;s NPS verbatims) — the same composer
            feeds your monthly board packet PDF.
          </p>
        </div>
      )}

      {/* TRUST RECEIPTS — live (not month-keyed): the broker-visible continuity receipts. */}
      <TrustReceiptsCard brokerageId={brokerageId} />
    </div>
  )
}
