import { redirect } from "next/navigation"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { createServiceClient } from "@/lib/supabase/service"
import { OsSentinelBoard } from "./os-sentinel-board"
import { SentinelActionQueue } from "./sentinel-action-queue"
import { listHaltedFinancialWritersAction } from "@/app/actions/superadmin/financial-halts"
import { FinancialHaltRelease } from "./financial-halt-release"
import { getHealingConsoleAction } from "@/app/actions/superadmin/platform-controls"
import { HealingCeilingsEditor } from "./healing-ceilings-editor"
import { runSaasOperations, listPlatformSupportMissions, CAUSE_LABEL, type SaasSignalKey } from "@/lib/platform/saas-operations"
import { SupportMissionDecision } from "./support-mission-decision"

// TOMBSTONE: app/dashboard/superadmin/sentinel/saas-operations-board.tsx merged here (its one importer); this file is the survivor.
// PLATFORM SELF-OPERATION board (wave 108B) — per-tenant SaaS health signals, each with the reader
// it came from, the blind spots beside them, and the support missions the platform-sentinel cron
// opened for diagnosed anomalies. Rendered inside the gated Sentinel page
// (requirePlatformCapability("sentinel")); read-only here — the board never opens a mission.

const SIGNAL_ORDER: SaasSignalKey[] = ["usage", "churn_risk", "billing", "trial_conversion", "onboarding", "ai_spend", "provider_performance", "support", "feature_adoption", "seats"]
const TONE: Record<string, string> = { ok: "bg-emerald-50 text-emerald-800", watch: "bg-amber-50 text-amber-800", alert: "bg-red-50 text-red-800", unknown: "bg-slate-100 text-slate-600" }

async function SaasOperationsBoard() {
  const svc = createServiceClient()
  const [report, missions] = await Promise.all([runSaasOperations(svc, new Date(), { write: false }), listPlatformSupportMissions(svc)])
  const nameOf = new Map(report.tenants.map((t) => [t.brokerageId, t.name]))
  const flagged = report.tenants.filter((t) => SIGNAL_ORDER.some((k) => t.signals[k].status === "alert" || t.signals[k].status === "watch"))

  return (
    <section className="rounded-lg border p-4 space-y-4">
      <div>
        <h2 className="text-base font-semibold">SaaS operations — the platform running itself</h2>
        <p className="text-xs text-muted-foreground">
          Per-tenant onboarding, trial conversion, usage (7 days vs the trailing 4-week baseline; −70% is an anomaly), churn risk,
          billing, AI spend vs plan, provider performance, support and feature adoption. A diagnosed anomaly becomes a support
          mission for staff to approve — the tenant is never contacted automatically.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Support missions</h3>
        {missions.refused ? (
          <p className="text-sm text-red-600">Support missions could not be read: {missions.refused}</p>
        ) : missions.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No support missions yet — the daily sweep opens one when a tenant&apos;s usage falls 70% or more below its baseline.</p>
        ) : (
          <ul className="space-y-1.5">
            {missions.rows.map((m) => {
              const dx = (m.evidence as Array<Record<string, unknown>>).filter((e) => e?.kind === "platform_diagnosis").pop()
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[11px] font-medium text-stone-800">{m.state}</span>
                  <span className="text-xs font-medium">{nameOf.get(m.brokerage_id) ?? m.brokerage_id}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={m.objective}>{m.objective}</span>
                  {dx ? <span className="text-[11px] text-muted-foreground">{CAUSE_LABEL[dx.cause as keyof typeof CAUSE_LABEL] ?? String(dx.cause)} · {String(dx.confidence)}</span> : null}
                  {m.state === "PROPOSED" ? <SupportMissionDecision missionId={m.id} /> : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Tenants needing attention ({flagged.length} of {report.counts.tenants}; {report.counts.anomalies} usage anomal{report.counts.anomalies === 1 ? "y" : "ies"})</h3>
        {flagged.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tenant has a watch or alert signal right now.</p>
        ) : (
          <ul className="space-y-2">
            {flagged.map((t) => (
              <li key={t.brokerageId} className="space-y-1">
                <div className="text-sm font-medium">{t.name}{t.diagnosis ? <span className="ml-2 text-xs font-normal text-red-700">diagnosis: {CAUSE_LABEL[t.diagnosis.cause]} ({t.diagnosis.confidence})</span> : null}</div>
                <div className="flex flex-wrap gap-1">
                  {SIGNAL_ORDER.filter((k) => t.signals[k].status !== "ok").map((k) => (
                    <span key={k} className={`rounded px-1.5 py-0.5 text-[11px] ${TONE[t.signals[k].status]}`} title={`${t.signals[k].value} — reader: ${t.signals[k].readers.join(", ")}`}>
                      {k.replace(/_/g, " ")}: {t.signals[k].status}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-medium">Readers and blind spots</h3>
        <ul className="text-[11px] text-muted-foreground space-y-0.5">
          {report.readers.map((r) => (
            <li key={r.reader}>{r.ok ? "✓" : "✗"} {r.reader}: {r.source} — {r.ok ? `${r.rows} row(s)${r.truncated ? " (capped)" : ""}` : `refused: ${r.refused}`}</li>
          ))}
        </ul>
        {report.blindSpots.length > 0 ? (
          <ul className="text-[11px] text-amber-700 space-y-0.5">{report.blindSpots.map((b) => <li key={b}>{b}</li>)}</ul>
        ) : (
          <p className="text-[11px] text-muted-foreground">No blind spots this read.</p>
        )}
      </div>
    </section>
  )
}


// TOMBSTONE: app/dashboard/superadmin/sentinel/healing-console.tsx merged here (its one importer); this file is the survivor.
/**
 * THE HEALING CONSOLE — platform staff (wave 139, lane 139F). Server component on the OS Sentinel page.
 * Read: app/actions/superadmin/platform-controls.ts getHealingConsoleAction (platform 'sentinel' capability) —
 * one line per incident from the healers' OWN rows (agent_action_ledger os_health / provider_self_heal /
 * law_rule_healing, self_heal_events, connector_healing_proposals, improvement_proposals). Structured
 * diagnosis + cited evidence only — there is no reasoning text to show (the model contract carries none).
 * The ceiling editor writes the platform self-healing ceiling no tenant policy can exceed (superadmin).
 * A tenant admin sees only their own incidents on the brokerage command center (BrokerSelfHealPanel).
 */

const STATE_BADGE: Record<string, string> = {
  healed: "bg-emerald-100 text-emerald-800", verified: "bg-emerald-100 text-emerald-800",
  proposed: "bg-blue-100 text-blue-800", escalated: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800", in_progress: "bg-slate-100 text-slate-700",
}

async function HealingConsole() {
  const res = await getHealingConsoleAction()
  return (
    <section className="rounded-lg border p-4 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Healing console</h2>
        <p className="text-xs text-muted-foreground">
          Every self-healing incident across tenants: what it was, who owns it, the structured diagnosis, the cited research,
          the playbook, attempts, cost, the result and where it ended. Money, cross-tenant and security incidents never act —
          they show the diagnosis and the human they went to.
        </p>
      </div>
      {!res.ok ? (
        <p className="text-sm text-red-700">The healing console could not be read: {res.error}</p>
      ) : (
        <>
          <HealingCeilingsEditor ceiling={res.ceiling} defaults={res.defaults} applied={res.ceilingApplied} actingClasses={res.actingClasses} />
          {res.incidents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No healing incident in the last {res.windowDays} days.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="p-1">Tenant / subject</th><th className="p-1">Class</th><th className="p-1">Manager · domain</th>
                    <th className="p-1">Provider · capability</th><th className="p-1">Diagnosis</th><th className="p-1">Evidence</th>
                    <th className="p-1">Playbook · attempts</th><th className="p-1">Cost</th><th className="p-1">Action · verification</th>
                    <th className="p-1">Escalation / proposal</th><th className="p-1">State</th>
                  </tr>
                </thead>
                <tbody>
                  {res.incidents.map((i) => (
                    <tr key={i.key} className="border-t align-top">
                      <td className="p-1"><div className="font-mono">{i.brokerageId?.slice(0, 8) ?? "platform"}</div><div className="text-muted-foreground">{i.source} · {i.subject}</div></td>
                      <td className="p-1">{i.classification ?? "—"}</td>
                      <td className="p-1">{i.manager ?? "—"}{i.domain ? ` · ${i.domain}` : ""}</td>
                      <td className="p-1">{i.provider ?? "—"}{i.capability ? ` · ${i.capability}` : ""}</td>
                      <td className="p-1 max-w-xs">{i.diagnosis ? <><div>{i.diagnosis.summary}</div><div className="text-muted-foreground">{i.diagnosis.rootCause ?? "?"}{i.diagnosis.confidence != null ? ` · ${Math.round(i.diagnosis.confidence * 100)}%` : ""}{i.diagnosis.flags.length ? ` · flags ${i.diagnosis.flags.join(", ")}` : ""}</div></> : "—"}</td>
                      <td className="p-1">{i.evidence.length ? i.evidence.map((c) => <div key={c.url}><a className="underline" href={c.url} target="_blank" rel="noreferrer">{c.title ?? c.url}</a></div>) : "—"}</td>
                      <td className="p-1">{i.playbook ?? "—"} · {i.attempts}</td>
                      <td className="p-1 tabular-nums">${i.costUsd.toFixed(4)}</td>
                      <td className="p-1">{i.action ?? "—"}{i.verification ? <div className="text-muted-foreground">{i.verification}</div> : null}</td>
                      <td className="p-1">{i.escalation ? <>{i.escalation.reason ?? ""}{i.escalation.proposalId ? <div className="text-muted-foreground">proposal {i.escalation.proposalId.slice(0, 8)} · {i.escalation.proposalStatus ?? "?"}</div> : null}</> : "—"}</td>
                      <td className="p-1"><span className={`rounded px-1.5 py-0.5 ${STATE_BADGE[i.finalState] ?? ""}`}>{i.finalState}</span>{i.policyRef ? <div className="text-muted-foreground">{i.policyRef}</div> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}


// TOMBSTONE: app/dashboard/superadmin/sentinel/financial-halts-board.tsx merged here (its one importer); this file is the survivor.
/**
 * FINANCIAL-WRITER HALTS — the platform view (wave 137, owner "approve all": platform staff may release a
 * financial halt WITH EVIDENCE). Server component: the read is app/actions/superadmin/financial-halts.ts
 * listHaltedFinancialWritersAction (platform 'billing' capability); each row's release form submits
 * releaseFinancialWriterHaltAsPlatformAction (billing WRITE + evidence, through the one release writer).
 * The tenant's own finance admins keep their door on the brokerage command center (BrokerSelfHealPanel).
 */

async function FinancialHaltsBoard() {
  const res = await listHaltedFinancialWritersAction()
  return (
    <section className="rounded-lg border p-4 space-y-3">
      <div>
        <h2 className="text-base font-semibold">Halted financial writers</h2>
        <p className="text-xs text-muted-foreground">
          Money writers the OS health supervisor halted on a financial discrepancy. A release needs a reason and
          evidence of what reconciled it; it is a versioned policy change attributed to you.
        </p>
      </div>
      {!res.ok ? (
        <p className="text-sm text-red-700">Halts could not be read: {res.error}</p>
      ) : res.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No financial writer is halted on any tenant.</p>
      ) : (
        <ul className="space-y-2">
          {res.rows.map((h) => (
            <li key={`${h.brokerageId}:${h.writer}`} className="rounded border p-2 text-sm">
              <div className="font-medium">{h.brokerageName ?? h.brokerageId} — {h.label}</div>
              <div className="text-xs text-muted-foreground">
                {h.reason ?? "no reason recorded"}{h.setAt ? ` · halted ${new Date(h.setAt).toLocaleString()}` : ""}{h.incident ? ` · incident ${h.incident}` : ""}
              </div>
              <FinancialHaltRelease brokerageId={h.brokerageId} writer={h.writer} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}


export const dynamic = "force-dynamic"

// The platform-rail manager-bus signal types that are FEED-ONLY (no consumer
// picks them up — they exist so a human sees them). Without this panel they
// only live in each tenant's own feed and scroll away unseen by staff.
const PLATFORM_RAIL_SIGNAL_TYPES = [
  "webhook_endpoint_dead",
  "affiliate_commission_accrued",
  "custom_domain_verified",
  "custom_domain_error",
] as const

const SIGNAL_BADGE: Record<string, string> = {
  webhook_endpoint_dead: "bg-red-100 text-red-800",
  custom_domain_error: "bg-red-100 text-red-800",
  custom_domain_verified: "bg-emerald-100 text-emerald-800",
  affiliate_commission_accrued: "bg-blue-100 text-blue-800",
}

function fmtAge(iso: string | null): string {
  if (!iso) return "—"
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))}m`
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h`
  return `${Math.round(ms / 86_400_000)}d`
}

/** Read-only cross-tenant view of the platform-rail bus signals (manager_signals). */
async function PlatformRailSignals() {
  const svc = createServiceClient()
  const { data: signals, error } = await svc
    .from("manager_signals")
    .select("id, brokerage_id, signal_type, message, status, created_at")
    .in("signal_type", PLATFORM_RAIL_SIGNAL_TYPES as unknown as string[])
    .order("created_at", { ascending: false })
    .limit(30)
  if (error) {
    return <p className="text-sm text-red-600">Failed to load platform-rail signals: {error.message}</p>
  }
  const rows = (signals ?? []) as Array<{ id: string; brokerage_id: string | null; signal_type: string; message: string | null; status: string | null; created_at: string | null }>

  const brokerageIds = [...new Set(rows.map((r) => r.brokerage_id).filter(Boolean))] as string[]
  const nameById = new Map<string, string>()
  if (brokerageIds.length > 0) {
    const { data: brks } = await svc.from("brokerages").select("id, name").in("id", brokerageIds)
    for (const b of (brks ?? []) as Array<{ id: string; name: string | null }>) nameById.set(b.id, b.name ?? "(unnamed)")
  }

  return rows.length === 0 ? (
    <p className="text-sm text-muted-foreground">No platform-rail signals yet — dead webhook endpoints, affiliate accruals, and custom-domain outcomes will land here.</p>
  ) : (
    <ul className="space-y-1.5">
      {rows.map((s) => (
        <li key={s.id} className="flex items-center gap-2 text-sm">
          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${SIGNAL_BADGE[s.signal_type] ?? "bg-slate-100 text-slate-700"}`}>
            {s.signal_type}
          </span>
          <span className="shrink-0 text-xs font-medium">
            {s.brokerage_id ? (nameById.get(s.brokerage_id) ?? "(unknown tenant)") : "(platform)"}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={s.message ?? undefined}>{s.message ?? ""}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums" title={s.created_at ?? undefined}>{fmtAge(s.created_at)}</span>
        </li>
      ))}
    </ul>
  )
}

// TOMBSTONE: the SharedStateRules list that lived here is retired. A waiting state rule is an exception item, shown and
// decided on app/dashboard/superadmin/continuity/page.tsx ("State rules waiting on platform staff"), raised by
// lib/kernel/law-rule-healing.ts raiseSharedRuleItem.

// Platform-staff "state of the whole agentic OS" board + the Platform Sentinel
// Manager's proposed-action queue (daily fleet watch → drafted outreach that
// staff approve or dismiss — app/api/cron/platform-sentinel fills it).
export default async function OsSentinelPage() {
  const gate = await requirePlatformCapability("sentinel")
  if (!gate.userId) redirect("/login")
  // Lane 90D (89D P3-11): refuse IN PLACE like every other superadmin page
  // (audit-trail, plans, usage-reports) instead of a silent bounce to /dashboard.
  if (!gate.ok) return <div className="p-6 text-red-600">Forbidden: requires platform sentinel capability</div>

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">OS Sentinel</h1>
        <p className="text-muted-foreground text-sm">One view of the whole agentic OS — every subsystem, the top open incidents, and the self-healing that keeps it running. Below it: the sentinel&apos;s daily proposed actions for the subscriber fleet, drafted and waiting on your approval.</p>
      </div>
      <SentinelActionQueue />
      {/* Wave 108B: platform self-operation — per-tenant SaaS signals + support missions */}
      <SaasOperationsBoard />
      {/* Wave 137: halted financial writers across tenants — platform release with evidence */}
      <FinancialHaltsBoard />
      {/* Wave 139F: the healing console — per-incident self-healing evidence + the platform policy ceiling */}
      <HealingConsole />
      {/* Platform-rail bus signals — feed-only manager_signals staff must see */}
      <section className="rounded-lg border p-4 space-y-3">
        <div>
          <h2 className="text-base font-semibold">Platform-rail signals</h2>
          <p className="text-xs text-muted-foreground">
            Cross-tenant, read-only view of the feed-only bus signals on the platform rail — dead webhook
            endpoints, affiliate commission accruals, and custom-domain verify/error outcomes — so they can&apos;t
            scroll away unseen in a tenant feed.
          </p>
        </div>
        <PlatformRailSignals />
      </section>
      <OsSentinelBoard />
    </div>
  )
}
