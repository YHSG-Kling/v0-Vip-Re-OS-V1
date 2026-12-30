import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Building2, ArrowLeft, Clock, KeyRound, ShieldCheck, Users, Briefcase, CreditCard, PlugZap, AlertTriangle, Eye, History } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { redirect } from "next/navigation"
import {
  getBrokerageDetailAction, compareTenantUserViewAction, openTenantSupportGrantFormAction, endTenantSupportGrantFormAction,
  type TenantUserViewComparison, type BrokerageListRow,
} from "@/app/actions/superadmin/brokerage-management"
import {
  TENANT_ACCESS_PURPOSES, TENANT_ACCESS_PURPOSE_LABELS, TENANT_ACCESS_CASE_LABELS, TENANT_ACCESS_NOTE_MIN, TENANT_ACCESS_TTL_MINUTES,
  TENANT_ACCESS_SECTION_LABELS, TENANT_ACCESS_SECTIONS, SUPPORT_VIEW_ROW_CAP, TENANT_HEALTH_LABELS,
} from "@/lib/platform/impersonation"
import { TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
import { RoleGateNotice, SurfaceState } from "@/app/components/shared/role-gate-notice"
import { BrokerageActions } from "./brokerage-actions"
import { TenantUsersPanel } from "./tenant-users-panel"
import { TenantSetupPanel } from "./tenant-setup-panel"
import { TenantReadinessPanel } from "./tenant-readiness-panel"
import { EnterTenantButton } from "./enter-tenant-button"
import { TenantEntitlementsPanel } from "./tenant-entitlements-panel"
import { TenantAutonomyPanel } from "./tenant-autonomy-panel"
import { TenantSnapshotsPanel } from "./tenant-snapshots-panel"
import { TenantImportPanel } from "./tenant-import-panel"
import { TenantCrmPullPanel } from "./tenant-crm-pull-panel"
import { PortalClientsPanel } from "./portal-clients-panel"
import { ListingSourcesPanel } from "./listing-sources-panel"
import { SeatAccountSupervision } from "@/app/dashboard/admin/phone-settings/twilio-byo-card"

export const dynamic = "force-dynamic"

function statusBadge(s: string | null | undefined) {
  switch (s) {
    case "active":    return <Badge className="bg-emerald-100 text-emerald-800">Active</Badge>
    case "suspended": return <Badge className="bg-amber-100 text-amber-800">Suspended</Badge>
    case "cancelled": return <Badge className="bg-red-100 text-red-800">Cancelled</Badge>
    case "archived":  return <Badge className="bg-slate-100 text-slate-700">Archived</Badge>
    default:          return <Badge variant="outline">Status not recorded</Badge>
  }
}

// ── Plain words for stored values (a person never reads snake_case, an enum or an id on this page) ─────────────────────────
const words = (v: unknown) => {
  const s = String(v ?? "").replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""
}
const VALUE_WORDS: Record<string, string> = {
  pending: "Not started", in_progress: "In progress", completed: "Finished", abandoned: "Abandoned",
  active: "Active", trialing: "On trial", past_due: "Payment past due", paused: "Paused", cancelled: "Cancelled", suspended: "Suspended",
  open: "Open", investigating: "Being investigated", proposed: "Proposed", approved: "Approved", resolved: "Resolved",
  paid: "Paid", unpaid: "Unpaid", failed: "Failed", draft: "Draft", void: "Void",
  ok: "Within allowance", warning: "Nearly used", blocked: "Used up", unlimited: "Unlimited",
  healthy: "Healthy", degraded: "Degraded", down: "Down", verified: "Verified", critical: "Critical", warn: "Warning", info: "Information",
  high: "High", medium: "Medium", low: "Low", urgent: "Urgent", inactive: "Inactive",
  broker_owner: "Broker owner", broker_admin: "Broker admin", team_lead: "Team lead", compliance_officer: "Compliance officer",
  tc: "Transaction coordinator", isa: "Inside sales", agent: "Agent", admin: "Admin", broker: "Broker", vendor: "Vendor", contact: "Portal client",
  self_serve: "Signed up online", superadmin: "Added by staff", partner: "Partner", import: "Imported",
}
const say = (v: unknown, fallback = "Not recorded") => (v === null || v === undefined || v === "" ? fallback : VALUE_WORDS[String(v)] ?? words(v))
const when = (iso: string | null | undefined, withTime = false) =>
  iso ? new Date(iso).toLocaleString("en-US", withTime ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" }) : "Not recorded"
const money = (cents: number | null | undefined) => (typeof cents === "number" ? `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Not recorded")
const AUDIT_WORDS: Record<string, string> = {
  "tenant_access.grant": "Opened support access", "tenant_access.view": "Viewed records under support access", "tenant_access.end": "Closed support access",
  "impersonation.enter": "Started acting in this workspace", "impersonation.exit": "Stopped acting in this workspace", tenant_data_export: "Downloaded the data export",
  "brokerage.tier_changed": "Changed the plan", "brokerage.suspended": "Suspended the account", "brokerage.reactivated": "Reactivated the account",
  "brokerage.cancelled": "Cancelled the account", "brokerage.refund_issued": "Issued a refund", "subscription.trial_extended": "Extended the trial",
}
/** One audit row's details, in a sentence — never the raw JSON (it named ids and enum values to a person). */
function auditSummary(details: Record<string, any> | null | undefined): string {
  const d = details ?? {}
  const parts: string[] = []
  if (typeof d.purpose === "string" && d.purpose in TENANT_ACCESS_PURPOSE_LABELS) parts.push(TENANT_ACCESS_PURPOSE_LABELS[d.purpose as keyof typeof TENANT_ACCESS_PURPOSE_LABELS])
  if (typeof d.case_label === "string") parts.push(d.case_label)
  else if (typeof d.case_kind === "string" && d.case_kind in TENANT_ACCESS_CASE_LABELS) parts.push(TENANT_ACCESS_CASE_LABELS[d.case_kind as keyof typeof TENANT_ACCESS_CASE_LABELS])
  if (typeof d.note === "string" && d.note) parts.push(`"${d.note}"`)
  if (typeof d.reason === "string" && d.reason) parts.push(`Reason: ${d.reason}`)
  if (Array.isArray(d.sections)) parts.push(`Sections: ${d.sections.map((x: string) => (TENANT_ACCESS_SECTION_LABELS as Record<string, string>)[x] ?? words(x)).join(", ")}`)
  if (typeof d.compared_user_id === "string") parts.push("Compared what one user sees")
  if (typeof d.mode === "string") parts.push(d.mode === "read_only" ? "View only" : "Full access")
  if (typeof d.from_tier === "string" || typeof d.to_tier === "string") parts.push(`${say(d.from_tier)} to ${say(d.to_tier)}`)
  return parts.length ? parts.join(" · ") : "Details are on the record"
}
function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold">{value === null ? <span className="text-sm font-normal text-amber-800">Could not be read</span> : value.toLocaleString("en-US")}</div>
    </div>
  )
}
function Section({ title, icon, children, note, id }: { title: string; icon: ReactNode; children: ReactNode; note?: string; id?: string }) {
  return (
    <Card id={id} className="scroll-mt-4">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">{icon}{title}</CardTitle>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

/**
 * THE CUSTOMER AT A GLANCE, ABOVE THE CASE GATE (wave 159 round QZ, lane FJ). The review: "the drill-down shows only the tenant
 * name and a support-case form — none of the non-secret facts the list already shows". This is the directory's OWN row for the
 * customer (getBrokerageDetailAction → buildDirectoryRows, narrowed to one id), so the two can never disagree; records stay
 * behind the grant. When the row could not be read or its view recorded, it says so instead of showing nothing.
 */
function GateSummary({ row, error }: { row: BrokerageListRow | null; error: string | null }) {
  if (!row) return <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{error ?? "This customer's summary could not be read just now."}</p>
  const healthTone = row.health === "at_risk" ? "bg-red-100 text-red-800" : row.health === "attention" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"
  const facts: Array<[string, string]> = [
    ["Plan", TIER_LABELS[row.plan_tier] ?? "Plan not set"],
    ["Account", say(row.status)],
    ["Billing", row.subscription_status ? say(row.subscription_status) : "No subscription"],
    ["Monthly revenue", row.price_on_record ? money(row.mrr_cents) : "No price on record"],
    ["People", `${row.team_member_count.toLocaleString("en-US")}${row.pending_invites > 0 ? ` (+${row.pending_invites} invited)` : ""}`],
    ["Offices", row.offices.toLocaleString("en-US")],
    ["Open incidents", row.open_incidents.toLocaleString("en-US")],
    ["Setup", say(row.onboarding_status)],
    ["AI usage", say(row.quota_status, "No allowance on record")],
    ["Customer since", when(row.created_at)],
  ]
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2 flex-wrap">
          At a glance <Badge className={`${healthTone} text-xs`}>{TENANT_HEALTH_LABELS[row.health]}</Badge>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {row.health_reasons.length ? row.health_reasons.join(" · ") : "Nothing open and nothing overdue."}
          {row.city || row.state ? ` · ${[row.city, row.state].filter(Boolean).join(", ")}` : ""}
        </p>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">The same facts the all-brokerages list shows. This view is recorded.</p>
      </CardContent>
    </Card>
  )
}

/** "WHAT THIS USER SEES" — computed by the server from the user's seat, no impersonation (compareTenantUserViewAction). */
function ComparePanel({ cmp, error }: { cmp: TenantUserViewComparison | null; error: string | null }) {
  if (error) return <p className="text-sm text-red-700">{error}</p>
  if (!cmp) return null
  return (
    <div className="space-y-3 rounded-md border bg-muted/10 p-3" aria-live="polite">
      <div>
        <div className="font-medium">{cmp.user.name} <span className="text-xs text-muted-foreground">· {say(cmp.user.userType)} · {say(cmp.user.status)}{cmp.user.office ? ` · ${cmp.user.office}` : ""}</span></div>
        <div className="text-xs text-muted-foreground">Computed from their seat with the product&apos;s own access rules. Nobody signed in as them and no session was started.</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="text-xs font-medium text-muted-foreground">Their reach</div>
          <p className="text-sm">{cmp.scope.words}</p>
          {cmp.memberships.length > 0 && <p className="text-xs text-muted-foreground">Reach grants: {cmp.memberships.map((m) => `${m.reach}${m.level ? ` (${m.level})` : ""}`).join(", ")}</p>}
          <p className="text-xs text-muted-foreground">Roles: {cmp.roles.map((r) => say(r)).join(", ") || "None recorded"}</p>
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground">What they can open</div>
          <table className="w-full text-sm">
            <caption className="sr-only">Records this user sees beside the brokerage total</caption>
            <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="text-left font-normal">Book</th><th scope="col" className="text-right font-normal">They see</th><th scope="col" className="text-right font-normal">Brokerage total</th></tr></thead>
            <tbody>
              {[...cmp.visible, { book: "Leads", sees: cmp.leads.sees, tenantTotal: cmp.leads.tenantTotal }].map((v) => (
                <tr key={v.book}><td>{v.book}</td><td className="text-right">{v.sees ?? "Could not be read"}</td><td className="text-right text-muted-foreground">{v.tenantTotal ?? "Could not be read"}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground mt-1">{cmp.leads.words}</p>
        </div>
      </div>
      {cmp.menu.length > 0 && (
        <div>
          <div className="text-xs font-medium text-muted-foreground">Their menu</div>
          <p className="text-xs">{cmp.menu.join(" · ")}</p>
        </div>
      )}
      {cmp.diagnosis.length > 0 && (
        <div>
          <div className="text-xs font-medium text-muted-foreground">Likely answers</div>
          <ul className="list-disc pl-5 text-sm space-y-0.5">{cmp.diagnosis.map((d) => <li key={d}>{d}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

export default async function SuperadminBrokerageDetailPage(
  { params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ grant?: string; grantError?: string; people?: string; compare?: string }> },
) {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) {
    return <RoleGateNotice surface="A customer's page" audience="platform staff whose role includes customer accounts" fallbackHref="/dashboard/superadmin/home" fallbackLabel="platform home" />
  }

  const { id } = await params
  const sp = (await searchParams) ?? {}
  const r = await getBrokerageDetailAction(id, { grantId: sp.grant ?? null, peoplePage: Number(sp.people ?? 1) || 1 })

  // ── NO GRANT, NO RECORDS (QZ06): open a support case first — purpose, case, note — and it is recorded. ──────────────────
  if (!r.ok) {
    if (!r.needsGrant || !r.gate) {
      return (
        <div className="p-4 sm:p-6 max-w-3xl mx-auto">
          <SurfaceState kind="error" title={r.error} detail="Nothing was shown and nothing was changed." next={{ label: "Back to all brokerages", href: "/dashboard/superadmin/brokerages" }} />
        </div>
      )
    }
    const g = r.gate
    return (
      <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-5">
        <Link href="/dashboard/superadmin/brokerages" className="text-xs text-muted-foreground hover:underline flex items-center gap-1">
          <ArrowLeft className="h-3 w-3" aria-hidden /> All brokerages
        </Link>
        <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap"><Building2 className="h-5 w-5 text-primary" aria-hidden />{g.brokerageName ?? "Unnamed brokerage"}</h1>
        <GateSummary row={g.summary} error={g.summaryError} />
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden />Open a support case to see this customer&apos;s records</CardTitle>
            <p className="text-sm text-muted-foreground">
              Their people, deals, billing and settings are shown only under a recorded case. What you choose here is kept with every
              page you open for the next {TENANT_ACCESS_TTL_MINUTES} minutes, and each of those pages is recorded on the platform audit log under your name. Nobody is signed in as anyone.
            </p>
          </CardHeader>
          <CardContent>
            {/* A notice only when something the person did failed: a refused case, or a grant link that no longer opens. */}
            {(sp.grantError || sp.grant) && (
              <p role="alert" className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{sp.grantError ?? r.error}</p>
            )}
            {/* WAVE 159 round QZ (lane FJ): which fields are required is said, and an empty case list is a sentence, not a
                select whose chosen "value" is that sentence (it clipped at 390). Placeholders are short enough to show whole. */}
            <form action={openTenantSupportGrantFormAction} className="space-y-3">
              <input type="hidden" name="brokerageId" value={id} />
              <p className="text-xs text-muted-foreground">Fields marked <span aria-hidden>*</span><span className="sr-only">with a star</span> are required. Give an open case or an outside reference.</p>
              <label className="block text-sm">
                <span className="font-medium">Why do you need to look? <span aria-hidden className="text-red-700">*</span></span>
                <select name="purpose" required aria-required="true" defaultValue="" className="mt-1 w-full rounded-md border px-2 py-2 text-sm bg-background">
                  <option value="" disabled>Choose a purpose</option>
                  {TENANT_ACCESS_PURPOSES.map((p) => <option key={p} value={p}>{TENANT_ACCESS_PURPOSE_LABELS[p]}</option>)}
                </select>
              </label>
              {g.cases.length > 0 ? (
                <label className="block text-sm">
                  <span className="font-medium">Which case are you working? <span aria-hidden className="text-red-700">*</span></span>
                  <span className="block text-xs text-muted-foreground">Or give an outside reference below instead.</span>
                  <select name="case" defaultValue="" className="mt-1 w-full rounded-md border px-2 py-2 text-sm bg-background">
                    <option value="">Choose an open case</option>
                    {g.cases.map((c) => <option key={`${c.kind}:${c.id}`} value={`${c.kind}:${c.id}`}>{c.label}{c.openedAt ? ` (opened ${when(c.openedAt)})` : ""}</option>)}
                  </select>
                  {g.casesError && <span className="mt-1 block text-xs text-amber-800">{g.casesError}</span>}
                </label>
              ) : (
                <div className="text-sm">
                  <span className="font-medium">Which case are you working?</span>
                  <p className="mt-1 rounded-md border border-dashed p-2 text-sm text-muted-foreground">
                    {g.casesError ?? "This customer has no open case on the platform."} Give an outside reference below.
                  </p>
                </div>
              )}
              <label className="block text-sm">
                <span className="font-medium">{g.cases.length > 0 ? "Or an outside reference" : "Outside reference"}{g.cases.length === 0 && <span aria-hidden className="text-red-700"> *</span>}</span>
                <span className="block text-xs text-muted-foreground">A call log or e-mail reference, when the case did not start on the platform. It is recorded as not verified.</span>
                <input name="outsideRef" maxLength={80} required={g.cases.length === 0} aria-required={g.cases.length === 0 ? "true" : undefined} className="mt-1 w-full rounded-md border px-2 py-2 text-sm bg-background" placeholder="e.g. Call 2291" />
              </label>
              <label className="block text-sm">
                <span className="font-medium">What are you checking? <span aria-hidden className="text-red-700">*</span></span>
                <span className="block text-xs text-muted-foreground">At least {TENANT_ACCESS_NOTE_MIN} characters.</span>
                <textarea name="note" required aria-required="true" minLength={TENANT_ACCESS_NOTE_MIN} maxLength={500} rows={3} className="mt-1 w-full rounded-md border px-2 py-2 text-sm bg-background" placeholder="e.g. A listing vanished after the office move" />
              </label>
              <Button type="submit" className="min-h-touch">Open support access</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    )
  }

  const { brokerage, subscriptions, auditEntries, accessSessions, aiEntitlement, support } = r
  const grantQ = `grant=${encodeURIComponent(support.grant.id)}`
  const pageHref = (extra: string) => `/dashboard/superadmin/brokerages/${id}?${grantQ}${extra}`
  let comparison: TenantUserViewComparison | null = null
  let compareError: string | null = null
  if (sp.compare && support.sections.includes("compare")) {
    const c = await compareTenantUserViewAction({ brokerageId: id, grantId: support.grant.id, userId: sp.compare })
    if (c.ok) comparison = c.comparison
    else compareError = c.error
  }
  const hidden = TENANT_ACCESS_SECTIONS.filter((x) => !support.sections.includes(x))
  const comparedUser = comparison?.user ?? null

  // AI ENTITLEMENT TENURE (ai_subscription_tier.subscribed_at). Whole months only, and
  // only when there IS a date — an entitlement whose start was never recorded says so
  // rather than reporting "0 months", which would read as "signed up today".
  const aiTenureLabel = (() => {
    if (!aiEntitlement) return "no AI entitlement row on record"
    const tier = aiEntitlement.tierName ?? "unnamed tier"
    const state = aiEntitlement.cancelledAt
      ? `cancelled ${new Date(aiEntitlement.cancelledAt).toLocaleDateString()}`
      : aiEntitlement.isActive ? "active" : "inactive"
    if (!aiEntitlement.subscribedAt) return `${tier} · ${state} · start date not recorded`
    const started = new Date(aiEntitlement.subscribedAt)
    const months = Math.max(
      0,
      (new Date().getFullYear() - started.getFullYear()) * 12 + (new Date().getMonth() - started.getMonth()),
    )
    return `${tier} · ${state} · since ${started.toLocaleDateString()} (${months} month${months === 1 ? "" : "s"})`
  })()

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <Link href="/dashboard/superadmin/brokerages" className="text-xs text-muted-foreground hover:underline flex items-center gap-1">
          <ArrowLeft className="h-3 w-3" aria-hidden /> All brokerages
        </Link>
        <div className="flex items-end justify-between flex-wrap gap-3 mt-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" aria-hidden />
              {brokerage.name ?? "Unnamed brokerage"}
            </h1>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground flex-wrap">
              {brokerage.city && brokerage.state ? `${brokerage.city}, ${brokerage.state}` : "Location not set"} ·
              joined {when(brokerage.created_at)} · {say(brokerage.signup_source, "Source not recorded")}
            </div>
            {/* AI ENTITLEMENT — the tier the AI gates read, and how long this tenant has
                held it. §5: AI is platform-covered with per-tier overage, so this is the
                tenure behind every overage number on this account. */}
            <div className="mt-1 text-xs text-muted-foreground">
              AI entitlement: <span className="font-medium">{aiTenureLabel}</span>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              {statusBadge(brokerage.status)}
              <Badge variant="outline">{(TIER_LABELS as Record<string, string>)[brokerage.plan_tier] ?? "Plan not set"}</Badge>
            </div>
            {/* GoHighLevel-style "act as tenant" — operate the app as this brokerage. QZ06: it carries the support case below,
                never a hard-coded reason; diagnosing needs none of it (everything on this page is read without acting as anyone). */}
            <EnterTenantButton brokerageId={brokerage.id} grantId={support.grant.id} />
          </div>
        </div>
      </div>

      {/* ── THE SUPPORT CASE THIS PAGE IS OPEN UNDER (QZ06) ── */}
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm flex items-start justify-between gap-3 flex-wrap" role="status">
        <div className="min-w-0 space-y-0.5">
          <div className="font-medium flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden />Support access is open until {when(support.grant.expiresAt, true)}</div>
          <div>{support.grant.purposeLabel} · {support.grant.caseLabel}</div>
          <div className="text-xs text-muted-foreground">&ldquo;{support.grant.note}&rdquo; · every page you open here is recorded with this case. Nothing on this page needs acting as anyone.</div>
          {support.redactedFields.length > 0 && (
            <div className="text-xs text-muted-foreground">{support.redactedFields.length} stored {support.redactedFields.length === 1 ? "value is" : "values are"} hidden here because {support.redactedFields.length === 1 ? "it is" : "they are"} a provider secret or payment detail.</div>
          )}
          {hidden.length > 0 && <div className="text-xs text-muted-foreground">Not part of your role: {hidden.map((x) => TENANT_ACCESS_SECTION_LABELS[x]).join(", ")}.</div>}
          {support.unreadable.length > 0 && <div className="text-xs text-amber-800">Could not be read just now: {support.unreadable.join(", ")}. Those parts are left blank, not shown as zero.</div>}
        </div>
        <form action={endTenantSupportGrantFormAction}>
          <input type="hidden" name="brokerageId" value={id} />
          <input type="hidden" name="grantId" value={support.grant.id} />
          <Button type="submit" size="sm" variant="outline">Close support access</Button>
        </form>
      </div>

      {/* ── THE BUSINESS AT A GLANCE ── */}
      <section aria-label="The business at a glance" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        <Stat label="People" value={support.counts.people} />
        <Stat label="Reach grants" value={support.counts.memberships} />
        <Stat label="Offices" value={support.counts.offices} />
        <Stat label="Teams" value={support.counts.teams} />
        <Stat label="Deals" value={support.counts.deals} />
        <Stat label="Listings" value={support.counts.listings} />
        <Stat label="Contacts" value={support.counts.contacts} />
        <Stat label="Leads" value={support.counts.leads} />
        <Stat label="Campaigns" value={support.counts.campaigns} />
        <div className="rounded-md border p-3">
          <div className="text-xs text-muted-foreground">Setup</div>
          <div className="text-sm font-semibold">{say(support.setup.onboardingStatus)}</div>
        </div>
      </section>

      {/* ── ON THIS PAGE — the support view first, then the existing management panels ── */}
      <nav aria-label="On this page" className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {([
          ["what-they-see", "What a user sees", support.sections.includes("compare")],
          ["people", "People", true], ["offices", "Offices and teams", true],
          ["billing", "Billing", !!support.billing], ["services", "Connected services", !!support.providers],
          ["errors", "Errors and incidents", !!support.errors], ["seller-decisions", "Seller decisions", true],
          ["manage", "Manage this brokerage", true],
        ] as Array<[string, string, boolean]>).filter(([, , shown]) => shown).map(([anchor, text]) => (
          <a key={anchor} href={`#${anchor}`} className="text-primary hover:underline">{text}</a>
        ))}
      </nav>

      {/* ── WHAT THIS USER SEES — no impersonation ── */}
      {support.sections.includes("compare") && (
        <Section id="what-they-see" title="What a user sees" icon={<Eye className="h-4 w-4 text-primary" aria-hidden />}
          note="Pick a person to see their reach, what they can open beside the brokerage's totals, and their menu. It is worked out from their seat; nobody signs in as them.">
          <form method="get" className="flex items-end gap-2 flex-wrap mb-3">
            <input type="hidden" name="grant" value={support.grant.id} />
            {sp.people && <input type="hidden" name="people" value={sp.people} />}
            <label className="text-sm min-w-[16rem] flex-1">
              <span className="block text-xs text-muted-foreground mb-1">Person</span>
              <select name="compare" defaultValue={sp.compare ?? ""} className="w-full rounded-md border px-2 py-2 text-sm bg-background">
                <option value="" disabled>Choose a person on this page of the people list</option>
                {support.people.rows.map((u) => <option key={u.id} value={u.id}>{u.name} · {say(u.userType)}</option>)}
                {/* The person being compared stays selected even when they sit on another page of the people list. */}
                {comparedUser && !support.people.rows.some((u) => u.id === comparedUser.id) && (
                  <option value={comparedUser.id}>{comparedUser.name} · {say(comparedUser.userType)}</option>
                )}
              </select>
            </label>
            <Button type="submit" size="sm" variant="outline">Show what they see</Button>
          </form>
          <ComparePanel cmp={comparison} error={compareError} />
        </Section>
      )}

      {/* ── PEOPLE (paged; never more than SUPPORT_VIEW_ROW_CAP at a time — there is no bulk export here) ── */}
      <Section id="people" title={`People (${support.people.total})`} icon={<Users className="h-4 w-4 text-primary" aria-hidden />}
        note={`Shown ${SUPPORT_VIEW_ROW_CAP} at a time.`}>
        {support.people.rows.length === 0 ? <Empty>No one has joined this brokerage yet.</Empty> : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">People in this brokerage, page {support.people.page} of {support.people.pageCount}</caption>
              <thead><tr className="border-b text-xs text-muted-foreground"><th scope="col" className="text-left py-1.5 pr-3 font-medium">Name</th><th scope="col" className="text-left py-1.5 pr-3 font-medium">Role</th><th scope="col" className="hidden sm:table-cell text-left py-1.5 pr-3 font-medium">Status</th><th scope="col" className="hidden sm:table-cell text-left py-1.5 pr-3 font-medium">Office</th><th scope="col" className="hidden sm:table-cell text-left py-1.5 pr-3 font-medium">Joined</th><th scope="col" className="py-1.5"><span className="sr-only">Compare</span></th></tr></thead>
              <tbody>
                {support.people.rows.map((u) => (
                  <tr key={u.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 min-w-0"><div>{u.name}</div><div className="text-xs text-muted-foreground break-words">{u.email ?? "No e-mail on record"}</div>
                      <div className="sm:hidden text-xs text-muted-foreground">{say(u.status, "Active")} · {u.office ?? "No office"} · Joined {when(u.joinedAt)}</div></td>
                    <td className="py-2 pr-3 text-xs">{say(u.userType)}</td>
                    <td className="hidden sm:table-cell py-2 pr-3 text-xs">{say(u.status, "Active")}</td>
                    <td className="hidden sm:table-cell py-2 pr-3 text-xs">{u.office ?? "No office"}</td>
                    <td className="hidden sm:table-cell py-2 pr-3 text-xs text-muted-foreground">{when(u.joinedAt)}</td>
                    <td className="py-2 text-right">{support.sections.includes("compare") && <Link className="text-xs text-primary hover:underline whitespace-nowrap" href={pageHref(`${sp.people ? `&people=${sp.people}` : ""}&compare=${u.id}`)}>What they see</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {support.people.pageCount > 1 && (
          <nav className="mt-2 flex items-center justify-between text-sm" aria-label="People pages">
            {support.people.page > 1 ? <Link className="text-primary hover:underline" href={pageHref(`&people=${support.people.page - 1}`)}>Previous</Link> : <span className="text-muted-foreground">Previous</span>}
            <span className="text-muted-foreground">Page {support.people.page} of {support.people.pageCount}</span>
            {support.people.page < support.people.pageCount ? <Link className="text-primary hover:underline" href={pageHref(`&people=${support.people.page + 1}`)}>Next</Link> : <span className="text-muted-foreground">Next</span>}
          </nav>
        )}
      </Section>

      {/* ── OFFICES AND TEAMS ── */}
      <Section id="offices" title="Offices and teams" icon={<Briefcase className="h-4 w-4 text-primary" aria-hidden />}>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-1">Offices</div>
            {support.offices.length === 0 ? <Empty>No office is set up.</Empty> : (
              <ul className="text-sm space-y-1">{support.offices.map((o) => <li key={o.id}>{o.name}{o.place ? ` · ${o.place}` : ""} <span className="text-xs text-muted-foreground">· {say(o.status, "Active")}{o.seatCap !== null ? ` · ${o.seatCap} seats` : ""}</span></li>)}</ul>
            )}
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground mb-1">Teams</div>
            {support.teams.length === 0 ? <Empty>No team is set up.</Empty> : (
              <ul className="text-sm space-y-1">{support.teams.map((t) => <li key={t.id}>{t.name} <span className="text-xs text-muted-foreground">· led by {t.lead ?? "nobody yet"}{t.office ? ` · ${t.office}` : ""}</span></li>)}</ul>
            )}
          </div>
        </div>
        {support.setup.steps.length > 0 && (
          <div className="mt-3">
            <div className="text-xs font-medium text-muted-foreground mb-1">Account setup steps</div>
            <ul className="text-xs grid sm:grid-cols-2 gap-x-4">{support.setup.steps.map((st) => <li key={st.step}>{words(st.step)}: {say(st.state)}</li>)}</ul>
          </div>
        )}
      </Section>

      {/* ── BILLING (billing or support role; no payment instrument, no processor id) ── */}
      {support.billing && (
        <Section id="billing" title="Billing" icon={<CreditCard className="h-4 w-4 text-primary" aria-hidden />} note="Card and bank details are never shown here.">
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Subscription</dt><dd>{support.billing.subscription ? say(support.billing.subscription.status) : "No subscription"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Current period ends</dt><dd>{when(support.billing.subscription?.periodEnd)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Seats used</dt><dd>{support.billing.seats.used ?? "Could not be read"}{support.billing.seats.limit !== null ? ` of ${support.billing.seats.limit}` : support.billing.seats.used !== null ? " (no limit)" : ""}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Monthly revenue</dt><dd>{money(support.billing.mrrCents)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">AI cost this month</dt><dd>{money(support.billing.aiCostCents)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">AI allowance</dt><dd>{say(support.billing.quotaStatus)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Trial ends</dt><dd>{when(support.billing.subscription?.trialEnd)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Cancels on</dt><dd>{support.billing.subscription?.cancelAt ? when(support.billing.subscription.cancelAt) : "Not set to cancel"}</dd></div>
          </dl>
          <div className="mt-3 text-xs font-medium text-muted-foreground">Recent invoices</div>
          {support.billing.invoices.length === 0 ? <Empty>No invoice on record.</Empty> : (
            <ul className="text-sm">{support.billing.invoices.map((i, n) => <li key={n}>{when(i.date)} · {money(i.amountCents)} · {say(i.status)}{i.paidAt ? ` · paid ${when(i.paidAt)}` : ""}</li>)}</ul>
          )}
        </Section>
      )}

      {/* ── CONNECTED SERVICES (support, providers or AI operations role; never a key) ── */}
      {support.providers && (
        <Section id="services" title="Connected services" icon={<PlugZap className="h-4 w-4 text-primary" aria-hidden />} note="Which services are connected and how they last answered. Keys and passwords are never read for this page.">
          <div className="grid gap-4 md:grid-cols-2 text-sm">
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1">Service checks</div>
              {support.providers.connectors.length === 0 ? <Empty>No service has been checked yet.</Empty> : (
                <ul className="space-y-1">{support.providers.connectors.map((c) => <li key={c.provider}>{c.provider}: {say(c.status)} <span className="text-xs text-muted-foreground">· {when(c.checkedAt, true)}</span>{c.problem && <div className="text-xs text-amber-800">{c.problem}</div>}</li>)}</ul>
              )}
            </div>
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1">Web addresses and phone numbers</div>
              {support.providers.domains.length === 0 && support.providers.phoneNumbers.length === 0 ? <Empty>None set up.</Empty> : (
                <ul className="space-y-1">
                  {support.providers.domains.map((d) => <li key={d.domain}>{d.domain}: {say(d.status)}{d.problem && <div className="text-xs text-amber-800">{d.problem}</div>}</li>)}
                  {support.providers.phoneNumbers.map((ph, n) => <li key={n}>{ph.number ?? "Number not recorded"}{ph.department ? ` · ${ph.department}` : ""} · {ph.active ? "In use" : "Not in use"}</li>)}
                </ul>
              )}
              <div className="text-xs font-medium text-muted-foreground mt-3 mb-1">Saved sign-ins</div>
              {support.providers.savedConnections.length === 0 ? <Empty>None saved.</Empty> : (
                <ul className="space-y-1">{support.providers.savedConnections.map((c, n) => <li key={n}>{c.provider} · {c.active ? "On" : "Off"}</li>)}</ul>
              )}
            </div>
          </div>
        </Section>
      )}

      {/* ── ERRORS AND INCIDENTS ── */}
      {support.errors && (
        <Section id="errors" title="Errors and incidents" icon={<AlertTriangle className="h-4 w-4 text-primary" aria-hidden />}>
          {support.errors.tickets.length + support.errors.findings.length + support.errors.systemErrors.length === 0 ? <Empty>Nothing is open for this customer.</Empty> : (
            <ul className="text-sm space-y-1.5">
              {support.errors.tickets.map((t) => <li key={t.id}><span className="font-medium">Ticket:</span> {t.subject} <span className="text-xs text-muted-foreground">· {say(t.status)} · {say(t.priority, "No priority")} · {when(t.openedAt)}</span></li>)}
              {support.errors.findings.map((f) => <li key={f.id}><span className="font-medium">Finding:</span> {f.title} <span className="text-xs text-muted-foreground">· {say(f.severity)} · {say(f.status)}</span></li>)}
              {support.errors.systemErrors.map((e) => <li key={e.id}><span className="font-medium">Error in {e.where}:</span> {e.message ?? "No message recorded"} <span className="text-xs text-muted-foreground">· {say(e.status)} · {when(e.at, true)}</span></li>)}
            </ul>
          )}
        </Section>
      )}

      {/* Platform staff lift a hold or a pending approval the tenant has nobody to give (ledgered by the actions). */}
      <Section id="seat-accounts" title="Agent and team accounts" icon={<PlugZap className="h-4 w-4 text-primary" aria-hidden />}>
        <SeatAccountSupervision brokerageId={brokerage.id} />
      </Section>

      {/* ── SELLER DECISION LOG — by listing ADDRESS, never an anonymous id ── */}
      <Section id="seller-decisions" title="Seller decision log" icon={<History className="h-4 w-4 text-primary" aria-hidden />} note="The latest decisions recorded on this customer's listings, by address.">
        {support.sellerDecisions.length === 0 ? <Empty>No seller decision is recorded yet.</Empty> : (
          <ul className="text-sm space-y-1">{support.sellerDecisions.map((d, n) => <li key={n}><span className="font-medium">{d.listing}</span> · {d.what}{d.detail ? ` · ${d.detail}` : ""} <span className="text-xs text-muted-foreground">· {when(d.at, true)}</span></li>)}</ul>
        )}
      </Section>

      <h2 id="manage" className="scroll-mt-4 pt-2 text-lg font-semibold">Manage this brokerage</h2>

      {/* Staff-assisted onboarding — the tenant's setup readiness, worked on their behalf */}
      <TenantSetupPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* The tenant readiness CONTRACT — provisioned and ready to operate? (wave 140B+K; repairs via self-healing) */}
      <TenantReadinessPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Admin actions card (QZ06: every change here also needs a fresh sign-in — step-up) */}
      <BrokerageActions brokerage={brokerage} />

      {/* Per-tenant autonomy halt — pause this tenant's autonomous AI (staff-only lever) */}
      <TenantAutonomyPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Team members — actionable cross-tenant user management */}
      <TenantUsersPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Portal clients — accepted/pending portal access + users-row backfill
          (portal clients ARE users: user_type='contact', impersonable) */}
      <PortalClientsPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Per-tenant entitlements — feature flags + AI-token quota overrides */}
      <TenantEntitlementsPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Platform-managed active-listing sources — the billed BatchData on-market opt-in
          (wave 69: idx/rentcast is derived, never a tenant or superadmin choice) */}
      <ListingSourcesPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Config snapshots — capture this tenant as a template / apply a template here */}
      <TenantSnapshotsPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Onboarding — white-glove data migration: land the subscriber's old-CRM
          CSV (contacts / draft listings) in THIS tenant. Inbound mirror of the
          export card below. */}
      <TenantImportPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* The API half of the same white-glove migration — CSV above, vendor pull here. */}
      <TenantCrmPullPanel brokerageId={brokerage.id} grantId={support.grant.id} />

      {/* Offboarding — the tenant's data, downloadable. Export never deletes;
          retention-law records stay put regardless of tenancy. */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Offboarding &amp; data export</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-muted-foreground max-w-xl">
            One file of this customer&apos;s core business records (contacts, deals, communications,
            billing, support). Every export is recorded. Offboarding order: export, then cancel the
            subscription (above), then archive. Nothing is deleted by exporting; deal and communication
            records stay for their legal retention period. Support access never exports anything.
          </p>
          {/* This page admits the 'tenants' capability (all four staff roles);
              the export route is superadmin-only — a tenant's whole book leaving
              the platform as a file is not marketing's or support's authority.
              Show the link only to the role the route will actually serve. */}
          {gate.role === "superadmin" ? (
            <a href={`/api/superadmin/tenant-export/${brokerage.id}`} className="rounded-md border px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50">
              Download tenant export
            </a>
          ) : (
            <span className="rounded-md border px-3 py-1.5 text-sm text-muted-foreground">
              Export is for the superadmin only
            </span>
          )}
        </CardContent>
      </Card>

      {/* Subscriptions history */}
      {subscriptions.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Subscriptions</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/10">
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Status</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Period start</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Period end</th>
                    <th className="text-right px-4 py-2 font-medium text-muted-foreground">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {subscriptions.map((s: any) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="px-4 py-2.5"><Badge variant="outline" className="text-xs">{say(s.status)}</Badge></td>
                      <td className="px-4 py-2.5 text-xs">{when(s.current_period_start)}</td>
                      <td className="px-4 py-2.5 text-xs">{when(s.current_period_end)}</td>
                      <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">{when(s.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Staff account access — the impersonation grant ledger for THIS tenant.
          Reads platform_impersonation_sessions: who entered, under what stated
          reason, in which mode, from where, and whether they exited or the
          grant simply expired. A grant walks the account and never exceeds it
          (CLAUDE.md §5); this is where that is checked after the fact. */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary" aria-hidden />
            Staff who acted in this workspace
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {accessSessions.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No platform staff has acted in this workspace.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/10">
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Staff</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Mode</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Stated reason</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Origin</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Started</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Ended</th>
                  </tr>
                </thead>
                <tbody>
                  {accessSessions.map((s: any) => (
                    <tr key={s.id} className="border-b last:border-0 align-top">
                      <td className="px-4 py-2.5 text-xs">{s.actor_email ?? "Staff member not recorded"}</td>
                      <td className="px-4 py-2.5 text-xs">
                        <Badge variant={s.mode === "read_only" ? "secondary" : "destructive"}>{s.mode === "read_only" ? "View only" : s.mode === "full" ? "Full access" : "Not recorded"}</Badge>
                        {s.target_user_id ? <span className="ml-2 text-[10px] text-muted-foreground">as one user</span> : null}
                      </td>
                      {/* An entry with NO stated reason is shown as exactly that
                          — never blanked into looking routine. */}
                      <td className="px-4 py-2.5 text-xs max-w-xs">
                        {s.reason ? s.reason : <span className="text-amber-800">no reason recorded</span>}
                      </td>
                      <td className="px-4 py-2.5 text-[10px] text-muted-foreground font-mono max-w-[14rem] truncate" title={s.user_agent ?? ""}>
                        {s.ip_address ?? "address not recorded"}
                        {s.user_agent ? ` · ${s.user_agent}` : ""}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">
                        {s.started_at ? when(s.started_at, true) : "Not recorded"}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">
                        {s.ended_at
                          ? when(s.ended_at, true)
                          : s.expires_at && Date.parse(s.expires_at) < Date.now()
                          ? `expired ${when(s.expires_at, true)}`
                          : "Active now"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Audit log — in sentences (QZ06): the raw JSON of each row's details used to be printed here. */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" aria-hidden />
            Audit trail
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {auditEntries.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No platform action is recorded on this customer yet.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/10">
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">What happened</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Who</th>
                    <th className="text-left px-4 py-2 font-medium text-muted-foreground">Details</th>
                    <th className="text-right px-4 py-2 font-medium text-muted-foreground">When</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEntries.map((a: any) => (
                    <tr key={a.id} className="border-b last:border-0 align-top">
                      <td className="px-4 py-2.5 text-xs">{AUDIT_WORDS[a.action] ?? words(a.action)}</td>
                      <td className="px-4 py-2.5 text-xs break-all">{a.actor_email ?? "Not recorded"}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground max-w-md">{auditSummary(a.details)}</td>
                      <td className="px-4 py-2.5 text-right text-xs text-muted-foreground whitespace-nowrap">{when(a.created_at, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
