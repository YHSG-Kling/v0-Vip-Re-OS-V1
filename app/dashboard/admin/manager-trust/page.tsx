import { redirect } from "next/navigation"
import { getAgentContext } from "@/lib/identity"
import {
  getManagerTrustScorecard, getLearnedAdjustmentsForBrokerage,
  getCrossManagerReferrals, getStandingReviews, getTeamworkMetrics,
} from "@/app/actions/admin/manager-evals"
import { composeTeamArgumentMap } from "@/lib/managers/team-argument-map"
import { reaperCoverage } from "@/lib/intelligence/reaper-net"
import { ManagerTrustClient, type OwnedProofSeat } from "./manager-trust-client"
import { AUTHORITY_LEVEL_LABELS } from "@/lib/ai-isa/persona-tool-policy"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { MAINTENANCE_DOMAINS, MANAGERS, resolveMaintenanceManager, type ManagerKey } from "@/lib/kernel/manager-registry"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"
import { getWorkforceThresholdsEditor } from "@/app/actions/admin/improvement-proposals"
import { WorkforceThresholdsForm } from "./workforce-thresholds-form"
import { getSelfOptimizationAutonomy, setSelfOptimizationAutonomyFormAction } from "@/app/actions/admin/improvement-proposals"
import { activateLibraryStrategyFormAction, listStrategyLibraryAction } from "@/app/actions/admin/strategy-library"
import { getAutonomyEnvelopeEditor } from "@/app/actions/admin/improvement-proposals"
import { AutonomyEnvelopesForm } from "./autonomy-envelopes-form"
import { revalidatePath } from "next/cache"
import { decideProposalAction, listProposals, promoteProposalAction, rollbackProposalAction } from "@/app/actions/admin/improvement-proposals"
import type { ImprovementProposalRow } from "@/lib/kernel/improvement-proposals"
import Link from "next/link"
import { getTenantOperatingConstitution, policyHistory } from "@/app/actions/admin/tenant-policy"
import { getDirectMailExplorationPolicy, getTenantExperimentPolicy, setDirectMailExplorationFrozen, setExperimentKillSwitch } from "@/app/actions/flight-recorder"
import { RevertPolicyButton } from "./revert-policy-button"

// TOMBSTONE: app/dashboard/admin/manager-trust/tenant-constitution-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * The TENANT OPERATING CONSTITUTION, read-only, on the existing manager-trust governance page
 * (wave 101, lane 101A; m696). Server component: the derived read is
 * app/actions/admin/tenant-policy.ts getTenantOperatingConstitution (tenant admin, session tenant).
 * Each key links to its History (?policy=<key>), shown inline with a Revert per version — a
 * revert writes a NEW version through the key's own survivor writer. No value is edited here.
 */

/**
 * The two per-tenant KILL SWITCHES, toggled HERE beside their constitution rows (wave 102C, owner
 * answer 4): `experiments` (lib/kernel/experiments.ts) and `direct_mail_exploration` (the direct-mail
 * Thompson bandit, lib/direct-mail/variant-bandit.ts). Each write goes through its ONE server action
 * in app/actions/flight-recorder.ts → mergeBrokerageSettings → appendTenantPolicyVersion, so the row
 * it sits beside shows the new version and actor after the revalidate.
 */
async function KillSwitchToggle({ policyKey }: { policyKey: string }) {
  if (policyKey === "experiments") {
    const p = await getTenantExperimentPolicy()
    if (!p.ok) return <span className="text-xs text-red-700">{p.error}</span>
    if (!p.readable) return <span className="text-xs text-amber-700">policy unreadable — every experiment assigns control</span>
    return (
      <form action={async () => { "use server"; await setExperimentKillSwitch({ on: !p.killSwitch }); revalidatePath("/dashboard/admin/manager-trust") }}>
        <button type="submit" className="rounded border px-2 py-1 text-xs">{p.killSwitch ? "Resume experiments" : "Stop all experiments"}</button>
      </form>
    )
  }
  if (policyKey === "direct_mail_exploration") {
    const p = await getDirectMailExplorationPolicy()
    if (!p.ok) return <span className="text-xs text-red-700">{p.error}</span>
    if (!p.readable) return <span className="text-xs text-amber-700">policy unreadable — the bandit exploits only (fail closed)</span>
    return (
      <form action={async () => { "use server"; await setDirectMailExplorationFrozen({ frozen: !p.frozen }); revalidatePath("/dashboard/admin/manager-trust") }}>
        <button type="submit" className="rounded border px-2 py-1 text-xs">{p.frozen ? "Resume direct-mail exploration" : "Freeze direct-mail exploration"}</button>
      </form>
    )
  }
  return null
}

function TenantConstitutionPanelpreview(v: unknown): string {
  if (v === null || v === undefined) return "—"
  const s = typeof v === "string" ? v : JSON.stringify(v)
  return s.length > 120 ? `${s.slice(0, 117)}…` : s
}

async function TenantConstitutionPanel({ historyKey }: { historyKey: string | null }) {
  const res = await getTenantOperatingConstitution()
  if (!res.ok) {
    return (
      <section id="tenant-constitution" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">
        Operating constitution could not be loaded: {res.error}
      </section>
    )
  }
  const history = historyKey ? await policyHistory(historyKey) : null
  return (
    <section id="tenant-constitution" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Operating constitution</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Every operating policy this brokerage runs on, where it lives, and who last changed it. Read-only here —
        each policy is changed on its own settings screen; every change is kept as a version. The two kill
        switches (experiments, direct-mail exploration) toggle in place.
        {/* Wave 147 (lane 147H): m696 is APPLIED LIVE (tenant_policy_versions is live) — this is the fallback for a database
            missing it, said as such (it read "not available yet (pending migration m696)"). */}
        {!res.versionsAvailable && " Version history (tenant_policy_versions) is missing from this database — values shown are live; platform staff apply migration m696 to restore history."}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-muted-foreground">
              <th className="py-2 pr-3">Policy</th>
              <th className="py-2 pr-3">Current value</th>
              <th className="py-2 pr-3">Version</th>
              <th className="py-2 pr-3">Last changed</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {res.entries.map((e) => (
              <tr key={e.policyKey} className="border-b align-top">
                <td className="py-2 pr-3">
                  <div className="font-medium">{e.label}</div>
                  <div className="font-mono text-xs text-muted-foreground">{e.policyKey}</div>
                </td>
                <td className="py-2 pr-3 font-mono text-xs break-all">
                  {e.isDefault ? <span className="text-muted-foreground">default — {e.defaultNote}</span> : TenantConstitutionPanelpreview(e.value)}
                </td>
                <td className="py-2 pr-3">{e.version === 0 ? <span className="text-muted-foreground">never changed</span> : `v${e.version}`}</td>
                <td className="py-2 pr-3 text-xs">
                  {e.changedAt ? `${new Date(e.changedAt).toLocaleString()} · ${e.changedByName ?? e.actorType ?? "—"}` : "—"}
                </td>
                <td className="py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="text-xs underline" href={`?policy=${encodeURIComponent(e.policyKey)}#tenant-constitution`}>History</Link>
                    <KillSwitchToggle policyKey={e.policyKey} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {historyKey && history && (
        <div className="mt-4 rounded border p-3">
          <h3 className="mb-2 font-medium">History — <span className="font-mono text-sm">{historyKey}</span></h3>
          {!history.ok ? (
            <p className="text-sm text-red-700">{history.error}</p>
          ) : history.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {history.available ? "No versions yet — this policy has not been changed since history began." : "History (tenant_policy_versions) is missing from this database — platform staff apply migration m696 to restore it."}
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {history.rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 border-b pb-2">
                  <div>
                    <div><strong>v{r.version}</strong> · {new Date(r.created_at).toLocaleString()} · {r.actor_type}{r.reason ? ` · ${r.reason}` : ""}</div>
                    <div className="font-mono text-xs break-all">value: {TenantConstitutionPanelpreview(r.value)}</div>
                    <div className="font-mono text-xs break-all text-muted-foreground">previous: {TenantConstitutionPanelpreview(r.previous)}</div>
                  </div>
                  {r.version !== history.rows[0].version && <RevertPolicyButton policyKey={historyKey} version={r.version} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/manager-trust/improvement-proposals-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * IMPROVEMENT PROPOSALS — controlled learning on the existing manager-trust governance page
 * (wave 104, lane 104C; m709). Server component: the derived read is
 * app/actions/admin/improvement-proposals.ts listProposals (tenant admin, session tenant). Each
 * proposal shows what the OS wants to change, the evidence it rests on, the deterministic
 * evaluation and who decided; the approve / reject / promote / roll back buttons are the human
 * authority the kernel requires for owner-level and inconclusive changes. No value is edited here —
 * a promotion writes through the subject's own survivor writer and appends a policy version.
 */

function preview(v: unknown, max = 160): string {
  if (v === null || v === undefined) return "—"
  const s = typeof v === "string" ? v : JSON.stringify(v)
  return s.length > max ? `${s.slice(0, max - 3)}…` : s
}

function StatusBadge({ status }: { status: ImprovementProposalRow["status"] }) {
  const tone: Record<ImprovementProposalRow["status"], string> = {
    PROPOSED: "bg-slate-100 text-slate-700", EVALUATED: "bg-amber-100 text-amber-800", APPROVED: "bg-blue-100 text-blue-800",
    REJECTED: "bg-red-100 text-red-800", PROMOTED: "bg-emerald-100 text-emerald-800", ROLLED_BACK: "bg-zinc-200 text-zinc-800",
  }
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${tone[status] ?? ""}`}>{status}</span>
}

function ActionButton({ label, action }: { label: string; action: () => Promise<unknown> }) {
  return (
    <form action={async () => { "use server"; await action(); revalidatePath("/dashboard/admin/manager-trust") }}>
      <button type="submit" className="rounded border px-2 py-1 text-xs">{label}</button>
    </form>
  )
}

async function ImprovementProposalsPanel() {
  const res = await listProposals()
  if (!res.ok) {
    return (
      <section id="improvement-proposals" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">
        Improvement proposals could not be loaded: {res.error}
      </section>
    )
  }
  return (
    <section id="improvement-proposals" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Improvement proposals</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        What the OS proposes to change about itself — copy winners, predictor thresholds, prompt calibrations, policy
        values — each scored by replay or experiment results, never by a model. A manager promotes only what its
        autonomy gate and authority rung allow; owner-level and inconclusive proposals wait here for you. Every
        promotion writes a policy version and a ledger row; roll back restores the previous value as a new version.
        {/* Wave 147 (lane 147H, ruling 9): this read "not available yet (pending migration m709)" — but m709 is APPLIED
            LIVE and improvement_proposals is a live table, so the branch only fires on a deployment whose database is
            missing the store. It now says exactly that, and who fixes it, instead of calling a built capability unbuilt. */}
        {!res.available && " The proposal store (improvement_proposals) is missing from this database — platform staff apply migration m709 to restore it."}
      </p>
      {res.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No proposals yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-3">Subject</th>
                <th className="py-2 pr-3">Proposed change</th>
                <th className="py-2 pr-3">Evaluation</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {res.rows.map((p) => (
                <tr key={p.id} className="border-b align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{p.subject_kind}</div>
                    <div className="font-mono text-xs text-muted-foreground break-all">{p.subject_key}</div>
                    <div className="text-xs text-muted-foreground">by {p.proposer} · {new Date(p.created_at).toLocaleString()} · needs level {p.authority_required}</div>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs break-all">
                    {preview(p.proposed_change)}
                    <div className="mt-1 text-muted-foreground">evidence: {preview(p.evidence_refs, 120)}</div>
                  </td>
                  <td className="py-2 pr-3 text-xs">
                    {p.evaluation ? (
                      <>
                        <div><strong>{p.evaluation.verdict}</strong> · {p.evaluation.evaluator}{p.evaluation.score !== null && p.evaluation.score !== undefined ? ` · ${(p.evaluation.score * 100).toFixed(0)}%` : ""}</div>
                        <div className="text-muted-foreground">{p.evaluation.why}</div>
                      </>
                    ) : <span className="text-muted-foreground">not evaluated yet</span>}
                    {p.decision_reason && <div className="mt-1">decision: {p.decision_reason}</div>}
                    {p.policy_version_ref && <div className="font-mono">promoted → {p.policy_version_ref}</div>}
                    {p.rollback_policy_version_ref && <div className="font-mono">rolled back → {p.rollback_policy_version_ref}</div>}
                  </td>
                  <td className="py-2 pr-3"><StatusBadge status={p.status} /></td>
                  <td className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {p.status === "EVALUATED" && <ActionButton label="Approve" action={() => decideProposalAction(p.id, "approve")} />}
                      {(p.status === "PROPOSED" || p.status === "EVALUATED" || p.status === "APPROVED") && <ActionButton label="Reject" action={() => decideProposalAction(p.id, "reject")} />}
                      {p.status === "APPROVED" && <ActionButton label="Promote" action={() => promoteProposalAction(p.id)} />}
                      {p.status === "PROMOTED" && <ActionButton label="Roll back" action={() => rollbackProposalAction(p.id)} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/manager-trust/autonomy-envelopes-editor.tsx merged here (its one importer); this file is the survivor.
/**
 * AUTONOMY ENVELOPES — the tenant-admin envelope screen (wave 137; owner "approve all": "an envelope admin
 * screen is approved"). Server component on the Manager Trust governance page. The read is
 * app/actions/admin/improvement-proposals.ts getAutonomyEnvelopeEditor (tenant-admin roster, session tenant):
 * the `autonomy_budgets` policy key's current values vs the all-zero default, plus this period's caps and
 * consumption from autonomy_budget_consumptions (the Finance report's own read). The form submits
 * submitAutonomyEnvelopesAction — a `policy` proposal on the ONE versioned path; money envelopes need a
 * commerce-admin seat (TENANT_COMMERCE_ADMIN_USER_TYPES). Nothing here writes the setting directly.
 */

async function AutonomyEnvelopesEditor() {
  const res = await getAutonomyEnvelopeEditor()
  if (!res.ok) {
    return (
      <section id="autonomy-envelopes" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">
        Autonomy envelopes could not be loaded: {res.error}
      </section>
    )
  }
  const d = res.data
  return (
    <section id="autonomy-envelopes" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Autonomy envelopes</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        How much each manager may spend without asking — per month, per decision or per campaign. Zero means
        recommendation only: every spend waits for a person.
        {d.source === "policy" ? ` Brokerage policy v${d.version}${d.changedAt ? ` (changed ${new Date(d.changedAt).toLocaleString()})` : ""}.` : " Running on the default (all zero)."}
        {!d.mayEditMoney && " Your seat can change the render cap and the Finance alarms; money envelopes need a broker, owner, admin or team lead."}
      </p>
      {d.openProposal && (
        <p className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          An open proposal ({d.openProposal.status}, {new Date(d.openProposal.createdAt).toLocaleString()}) is waiting in Improvement proposals below.
        </p>
      )}
      <div className="mb-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-muted-foreground">
              <th className="py-2 pr-3">Envelope ({d.period})</th>
              <th className="py-2 pr-3">Manager</th>
              <th className="py-2 pr-3">Used</th>
              <th className="py-2 pr-3">Today</th>
              <th className="py-2">Refused today</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.envelope} className="border-b">
                <td className="py-2 pr-3 font-mono text-xs">{l.envelope}</td>
                <td className="py-2 pr-3 text-xs">{l.manager}</td>
                <td className="py-2 pr-3 text-xs">
                  {l.unit === "usd" ? `$${l.consumedPeriod.toLocaleString()}` : `${l.consumedPeriod} ${l.unit}`}
                  {l.cap !== null ? ` of ${l.unit === "usd" ? `$${l.cap.toLocaleString()}` : l.cap}` : ""}
                  {l.utilisation !== null ? ` (${Math.round(l.utilisation * 100)}%)` : ""}
                </td>
                <td className="py-2 pr-3 text-xs">{l.consumedToday}</td>
                <td className="py-2 text-xs">{l.refusalsToday}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.anomalies.length > 0 && (
        <ul className="mb-3 list-disc pl-5 text-xs text-amber-800">{d.anomalies.map((a) => <li key={a}>{a}</li>)}</ul>
      )}
      <AutonomyEnvelopesForm fields={d.fields} mayEditMoney={d.mayEditMoney} />
      <p className="mt-2 text-xs text-muted-foreground">Blind spots: {d.blindSpots.join("; ")}.</p>
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/manager-trust/strategy-library-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * STRATEGY LIBRARY — the platform library card on the Manager Trust governance page (wave 107, lane 107E; m725).
 * Server component: the read is app/actions/admin/strategy-library.ts listStrategyLibraryAction (tenant admin,
 * session tenant). Each card shows the versioned platform strategy (audience, market suitability, average cost,
 * the conversion benchmark from 107F's seam — "unlearned" when none is registered, never a fake number — and the
 * recommended authority), the managers + capabilities it composes, its named gaps, and this brokerage's
 * activation with the RECORDED local adaptation. "Activate" adopts the version; the platform version never changes.
 */

async function StrategyLibraryPanel() {
  const res = await listStrategyLibraryAction()
  if (!res.ok) {
    return <section id="strategy-library" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">Strategy library unavailable: {res.error}</section>
  }
  return (
    <section id="strategy-library" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Strategy library{"edition" in res ? ` · edition ${res.edition}` : ""}</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Reusable plans your managers select instead of inventing one. Benchmarks: {res.learning === "learned" ? "learned (network, privacy-safe)" : `${res.learning}${res.learningReason ? ` — ${res.learningReason}` : ""}`}.
        {res.readRefused ? ` Activations unreadable: ${res.readRefused}.` : ""}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {res.entries.map((e) => (
          <article key={`${e.key}@${e.version}`} className="rounded border p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-medium">{e.label}</h3>
              {e.activation ? <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Active v{e.activation.version}</span> : null}
            </div>
            <p className="text-muted-foreground">{e.objective}</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <dt>Audience</dt><dd>{e.audience}</dd>
              <dt>Domains</dt><dd>{e.domains.length ? e.domains.map((d) => d.replace(/_/g, " ")).join(", ") : "untagged"}</dd>
              <dt>Markets</dt><dd>{e.marketSuitability.join(", ")}</dd>
              <dt>Average cost</dt><dd>${e.averageCostUsd}</dd>
              <dt>Benchmark</dt><dd>{e.benchmark && e.benchmark.conversionRate !== null ? `${(e.benchmark.conversionRate * 100).toFixed(1)}% (n=${e.benchmark.sample})` : "no benchmark yet"}</dd>
              <dt>Authority</dt><dd>{AUTHORITY_LEVEL_LABELS[e.recommendedAuthority]}{e.approval === "always" ? " · always approved by a human" : ""}</dd>
              <dt>Managers</dt><dd>{e.managers.map((m) => MANAGERS[m].label).join(" → ")}</dd>
            </dl>
            {e.gaps.length ? <p className="mt-2 text-xs text-amber-700">Gaps: {e.gaps.map((g) => `${MANAGERS[g.manager].label} — ${g.gap}`).join("; ")}</p> : null}
            {e.activation && e.activation.changes.length ? (
              <ul className="mt-2 list-disc pl-4 text-xs">
                {e.activation.changes.map((c, i) => <li key={i}>{c.field}: {String(c.from)} → {String(c.to)} ({c.source}: {c.reason})</li>)}
              </ul>
            ) : null}
            {e.latest && e.activation?.version !== e.version ? (
              <form action={activateLibraryStrategyFormAction} className="mt-2">
                <input type="hidden" name="key" value={e.key} />
                <input type="hidden" name="version" value={e.version} />
                <button type="submit" className="rounded border px-2 py-1 text-xs">{e.activation ? `Move to v${e.version}` : "Activate"}</button>
              </form>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/manager-trust/self-optimization-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * SELF-OPTIMIZING MANAGER TEAMS (wave 108G) — the Manager Trust page's control over which optimization classes the
 * weekly team cycle may promote WITHOUT a human. Server component: the read is
 * app/actions/admin/improvement-proposals.ts getSelfOptimizationAutonomy (tenant admin, session tenant); the form
 * submits setSelfOptimizationAutonomyFormAction — a human `policy` proposal on the ONE policy path. Authority
 * policies, financial rules and compliance boundaries are never optimizable and are not listed here.
 */

async function SelfOptimizationPanel() {
  const res = await getSelfOptimizationAutonomy()
  if (!res.ok) {
    return (
      <section id="self-optimization" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">
        Self-optimization settings could not be loaded: {res.error}
      </section>
    )
  }
  const d = res.data
  return (
    <section id="self-optimization" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Self-optimizing manager teams</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Each week the managers pool their evidence and co-propose bounded improvements. A checked class may be promoted
        automatically when its evaluation passes and its owner manager&apos;s autonomy and authority allow; an unchecked
        class always waits for you in Improvement proposals below. Authority, financial and compliance settings are never
        optimized. {d.openTeamProposals > 0 ? `${d.openTeamProposals} team proposal(s) are open.` : "No team proposal is open."}
      </p>
      <form action={setSelfOptimizationAutonomyFormAction} className="space-y-2">
        {d.classes.length === 0 && <p className="text-sm text-muted-foreground">No optimization class is defined yet.</p>}
        {d.classes.map((c) => (
          <label key={c.key} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="autonomous_classes" value={c.key} defaultChecked={c.autonomous} className="mt-1" />
            <span>
              <span className="font-medium">{c.label}</span>
              <span className="block text-xs text-muted-foreground">
                Owner {c.owner} with {c.coProposers.join(", ")} · evaluated by {c.evaluator}
              </span>
            </span>
          </label>
        ))}
        <button type="submit" className="mt-2 rounded border px-3 py-1 text-sm">Save autonomous classes</button>
      </form>
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/manager-trust/workforce-thresholds-editor.tsx merged here (its one importer); this file is the survivor.
/**
 * WORKFORCE THRESHOLDS — the DEDICATED editor (wave 107G; owner: "create dedicated editor") on the
 * Manager Trust governance page, beside the operating constitution that lists the key. Server
 * component: the read is app/actions/admin/improvement-proposals.ts getWorkforceThresholdsEditor
 * (tenant admin, session tenant); the form submits submitWorkforceThresholdsAction — a `policy`
 * proposal on the ONE policy path (improvement_proposals → promoteProposal → mergeBrokerageSettings →
 * appendTenantPolicyVersion). Nothing on this surface writes the setting directly.
 */

async function WorkforceThresholdsEditor() {
  const res = await getWorkforceThresholdsEditor()
  if (!res.ok) {
    return (
      <section id="workforce-thresholds" className="mx-6 mb-8 rounded-lg border border-red-200 p-4 text-sm text-red-700">
        Workforce thresholds could not be loaded: {res.error}
      </section>
    )
  }
  const d = res.data
  return (
    <section id="workforce-thresholds" className="mx-6 mb-8 rounded-lg border p-4">
      <h2 className="text-lg font-semibold">Workforce thresholds</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        What makes an agent a strong listing / buyer / investor agent, bilingual, a luxury specialist, overwhelmed,
        underutilized or in development — and when a territory&apos;s rising seller demand becomes a recruiting need.
        {d.source === "policy" ? ` Brokerage policy v${d.version}${d.changedAt ? ` (changed ${new Date(d.changedAt).toLocaleString()})` : ""}.` : " Running on the platform defaults."}
        {" "}A change is a policy proposal: propose it for review, or apply it now (approved and promoted in one step, versioned and ledgered).
        {/* Wave 147 (lane 147H): a fallback for a database missing the APPLIED m709 store — said as such (was "not available yet"). */}
        {!d.proposalsAvailable && " The proposal store (improvement_proposals) is missing from this database, so nothing can be proposed — platform staff apply migration m709 to restore it."}
      </p>
      {d.openProposal && (
        <p className="mb-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          An open proposal ({d.openProposal.status}, {new Date(d.openProposal.createdAt).toLocaleString()}) is waiting in Improvement proposals below:
          <span className="ml-1 font-mono break-all">{JSON.stringify(d.openProposal.value)}</span>
        </p>
      )}
      <WorkforceThresholdsForm current={d.current} defaults={d.defaults} fields={d.fields} bands={d.bands} />
    </section>
  )
}


/**
 * OWNED PROOFS — every maintenance/burn domain in the registry, grouped by the manager
 * that resolveMaintenanceManager holds ACCOUNTABLE for it, with the proof (npm script)
 * that keeps it green. Pure registry data, computed server-side so the surface can never
 * drift from the law. resolveMaintenanceManager had no product reader before this — the
 * ownership simulator was the only caller — so maintenance ownership was enforced in a
 * test and shown nowhere a broker could see it.
 */
function composeOwnedProofs(): OwnedProofSeat[] {
  const byManager = new Map<ManagerKey, OwnedProofSeat>()
  for (const key of Object.keys(MANAGERS) as ManagerKey[]) {
    byManager.set(key, { key, label: MANAGERS[key].label, accent: MANAGERS[key].accent, domains: [], proofs: [] })
  }
  for (const domain of Object.keys(MAINTENANCE_DOMAINS)) {
    const mgr = resolveMaintenanceManager(domain)
    const seat = byManager.get(mgr.key)
    if (!seat) continue
    const proof = MAINTENANCE_DOMAINS[domain].proof
    seat.domains.push({ domain, proof })
    if (!seat.proofs.includes(proof)) seat.proofs.push(proof)
  }
  return Array.from(byManager.values())
    .map((s) => ({ ...s, proofs: s.proofs.sort(), domains: s.domains.sort((a, b) => a.domain.localeCompare(b.domain)) }))
    .sort((a, b) => b.domains.length - a.domains.length)
}

export const dynamic = "force-dynamic"

export default async function ManagerTrustPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) redirect("/login")
  if (!isAdminOrBroker({ user_type: ctx.userType })) return <RoleGateNotice surface="Manager trust" audience="your broker, brokerage admins, team leads and the compliance officer" />

  const res = await getManagerTrustScorecard()
  if (!res.ok) {
    return <div className="p-6 text-red-600">Failed to load manager trust: {res.error}</div>
  }
  const learnedRes = await getLearnedAdjustmentsForBrokerage()
  const learned = learnedRes.ok ? learnedRes.rows : []
  // CROSS-MANAGEMENT (round 34): referral lifecycle + standing reviews on the governance surface.
  // TEAMWORK (round 35): the referral + deliberation ledgers rolled up for the compact card.
  const [referralsRes, reviewsRes, teamworkRes] = await Promise.all([
    getCrossManagerReferrals(), getStandingReviews(), getTeamworkMetrics(),
  ])
  const referrals = referralsRes.ok ? referralsRes.referrals : []
  const standingReviews = reviewsRes.ok ? reviewsRes.reviews : []
  const teamwork = teamworkRes.ok ? teamworkRes.metrics : null
  // ACCURACY GATE (round 36): per-domain accuracy-driven-autonomy verdicts — the exact
  // policy dispatch enforces for an 'autonomous' posture, shown with its measured reason.
  let accuracyGates: Awaited<ReturnType<typeof import("@/lib/managers/accuracy-gate").loadAccuracyGateReport>> = []
  // HOLD TELEMETRY (round 37): sends actually HELD by the accuracy gate, rolled up
  // per manager/domain from the self-heal ledger (the same rows the Exception
  // Center folds). null ⇒ the ledger couldn't be read — rendered as unavailable.
  let accuracyHolds: Awaited<ReturnType<typeof import("@/lib/managers/accuracy-gate").loadAccuracyHoldRollup>> = null
  if (ctx.brokerageId) {
    try {
      const { loadAccuracyGateReport, loadAccuracyHoldRollup } = await import("@/lib/managers/accuracy-gate")
      ;[accuracyGates, accuracyHolds] = await Promise.all([
        loadAccuracyGateReport(ctx.brokerageId),
        loadAccuracyHoldRollup(ctx.brokerageId, 30),
      ])
    } catch { accuracyGates = []; accuracyHolds = null }
  }
  // THE TEAM ARGUMENT MAP (round 41): who argues with whom — derived PURELY from the
  // registry (collaborations + emitters + loaders), computed server-side and handed to
  // the client as plain data so the surface can never drift from the law.
  const teamMap = composeTeamArgumentMap()
  const ownedProofs = composeOwnedProofs()
  // REAPER COVERAGE — the honest "how much of the team is reaped" map
  // (lib/intelligence/reaper-net.ts:reaperCoverage): which managers have a dedicated
  // reaper in the net, which are covered by a predictor → handler chain instead, and
  // which are covered by NOTHING. Pure registry data (no I/O), same idiom as the
  // argument map above; it had no product reader before this — only test:reaper-net —
  // so the coverage gaps were enforced in a proof and shown nowhere a broker could see.
  const reaper = reaperCoverage()
  // OPERATING CONSTITUTION (wave 101, lane 101A, m696): every tenant policy key, read-only, with
  // its version / last changer and a History link (?policy=<key>) — no new page.
  const policyParam = (await searchParams)?.policy
  const historyKey = typeof policyParam === "string" && policyParam ? policyParam : null
  return (
    <>
    <ManagerTrustClient
      managers={res.managers}
      team={res.team}
      teamMap={teamMap}
      ownedProofs={ownedProofs}
      reaperCoverage={reaper}
      learned={learned}
      referrals={referrals}
      standingReviews={standingReviews}
      teamwork={teamwork}
      accuracyGates={accuracyGates}
      accuracyHolds={accuracyHolds}
      authorityLadder={AUTHORITY_LEVEL_LABELS}
    />
    <TenantConstitutionPanel historyKey={historyKey} />
    {/* WORKFORCE THRESHOLDS (wave 107G): the dedicated editor for policy key workforce_thresholds — submits a
        `policy` proposal (or applies it now through the same promotion) into the panel below. */}
    <WorkforceThresholdsEditor />
    {/* AUTONOMY ENVELOPES (wave 137): the tenant-admin envelope screen for policy key autonomy_budgets — caps and
        consumption, edits as a `policy` proposal on the one versioned path (money envelopes: commerce admins). */}
    <AutonomyEnvelopesEditor />
    {/* CONTROLLED LEARNING (wave 104, lane 104C, m709): what the OS proposes to change about itself, with
        the evidence, the deterministic evaluation and the human approve / reject / promote / roll back. */}
    <ImprovementProposalsPanel />
    {/* SELF-OPTIMIZING MANAGER TEAMS (wave 108G): which optimization classes the weekly team cycle may promote
        without a human (policy key self_optimization, set through a human policy proposal). */}
    <SelfOptimizationPanel />
    {/* STRATEGY LIBRARY (wave 107, lane 107E, m725): the platform's versioned strategies — activate a version,
        see the benchmark and the recorded local adaptation. */}
    <StrategyLibraryPanel />
    </>
  )
}
