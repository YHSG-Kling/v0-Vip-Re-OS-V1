// app/dashboard/superadmin/connector-healing/page.tsx
// Superadmin / support queue for AI-generated connector-healing proposals — the queue grows
// whenever connector-health (or any future trigger) detects a vendor connector failing (4xx/5xx,
// shape drift, auth failure). Each row is a proposed fix grounded in fresh vendor docs the healer
// pulled via Exa; an admin can approve (records the human go-ahead and is the gate before any
// auto-applier rolls out the change) or reject. Raw leads depend on these connectors continuing to
// work, so a stale queue == stalled lead acquisition — this is the surface for support to keep it
// healthy.
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { requirePlatformCapability } from "@/lib/platform/require-capability"
// The queue reads live in ONE place — the gated actions in
// app/actions/superadmin/connector-healing.ts, which the approve/reject buttons on this page
// already use. This page used to re-inline both SELECTs against the service client, which is
// how the two drifted: the action's "recent" list had no `.neq("status","pending")` and so
// echoed the pending queue back a second time. Same reads, same gate, one definition.
import {
  listPendingProposalsAction,
  listRecentProposalsAction,
} from "@/app/actions/superadmin/connector-healing"
import { getConnectorSpec } from "@/lib/agentic-os/connector-registry"
import { ProposalActions, RevertProposal, ApplyConfigAlternate, FieldPilotRun } from "./proposal-actions"
import { CONNECTOR_REGISTRY, PROVIDER_OPERATIONS, MCP_SPEC_LATEST, connectionState } from "@/lib/agentic-os/connector-registry"
import { loadProviderHealth } from "@/lib/agentic-os/connector-gateway"
import { HEALING_PROPOSAL_STATUSES, type HealingProposalStatus } from "@/lib/kernel/provider-config-healing"
// Wave 150 (lane 150HIAB, owner ruling R9 / C39): the provider stack's activation state and field gaps sit beside the healing
// queue, because activating a provider is the one provider-config change the healer may NEVER make (classifyProviderConfigChange).
import { PROVIDER_ACTIVATION, PROVIDER_FIELD_SCORECARD, PROVIDER_RECOMMENDATION, PROVIDER_SELECTION_STATUS, activationVerdict, providerFieldMatrix, providerGapMatrix, type ScorecardProvider } from "@/lib/providers/provider-scorecard"
import { MATCHED_COHORT_DESIGN, projectMonthlyWaterfall } from "@/lib/providers/provider-pilot"
import { ONLINE_HUNTING_WORKFLOWS, acquisitionDecisionSupport, providerCapabilityMatrix } from "@/lib/providers/provider-capability-matrix"
import { simulateProviderPilot, simulateFieldArbitration, FIELD_PILOT_DESIGN, authorizeFieldPilot } from "@/lib/providers/provider-pilot"
// Wave 158 (158C): the field catalog + arbiter — already on this page's graph through provider-scorecard.ts (no new module).
import { PROVIDER_FIELD_CATALOG, PROVIDER_PUBLIC_LICENSE, PROVIDER_CONTRACTED_RIGHTS, PROVIDER_FIELD_SAMPLE_PROOF, PROVIDER_HELD_ADD_ONS, LIEN_STATUS_FIELDS, decideFieldProvider, effectiveCostPerUsableRecord, measuredFieldYield, type CatalogField } from "@/lib/ai-isa/property-lookup-rail"
// Wave 159 (159H): the per-field waterfall, the three mortgage figures and the 2026-12-04 price re-check — the same module.
import { planFieldWaterfall, OWNER_FIELD_LIST_159, MORTGAGE_FIGURE_RULE, PROVIDER_PRICE_RECHECK, FIELD_QUOTE_CANDIDATES } from "@/lib/ai-isa/property-lookup-rail"
// Wave 151 (lane 151F): the owner's platform acquisition caps (null = stop before spend), the internal acquisition economics and
// each provider's TENANT-connectability (route B) sit beside the provider stack — one console for what the platform may spend,
// what it has spent, and what a tenant may bring of its own.
import { deriveTenantProviderConnectionState } from "@/lib/providers/tenant-provider-connections"
import { loadAcquisitionEconomics, PROVIDER_COMMITMENT_TERMS, costUnderCommitment } from "@/lib/vendor-governance/acquisition-economics"
import { getAcquisitionCapsAction, getRentcastRequestCapAction } from "@/app/actions/superadmin/platform-controls"
import { AcquisitionCapsPanel } from "./acquisition-caps-panel"
import { RentcastCapPanel } from "./rentcast-cap-panel"
import { createServiceClient } from "@/lib/supabase/service"
import { redirect } from "next/navigation"
import { AlertTriangle, CheckCircle2, XCircle, ExternalLink } from "lucide-react"
import { agoOrDash } from "@/lib/format/dates"

export const dynamic = "force-dynamic"

// LLM-produced or doc-search URLs land in docs_evidence verbatim — sanitize to http/https before
// rendering as a clickable href so a prompt-injected `javascript:` URL can't fire same-origin code
// when a superadmin clicks. React does NOT block these schemes natively (warning only).
/** Wave 158 (lane 158K): the arbiter's outcome codes in words. A hold is not a fault and not a connection — "held — the owner
 *  has not recorded the License" must never read as an error or as "connected"; "unknown" is never a value. */
const ARBITER_OUTCOME_WORDS: Record<string, string> = {
  buy: "bought (one charge)", free_call: "looked up at no charge", reuse_cache: "already on file", first_party: "public record / IDX fact",
  unknown: "unknown — left blank, no verified source", held_budget: "held — no spending approval recorded", held_license: "held — the owner has not recorded the License",
  no_provider: "no source offers this field", refused: "refused (tenant or rights check)",
}

function safeHref(url: unknown): string | null {
  if (typeof url !== "string") return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null
  } catch { return null }
}

// `fmtAgo` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to lib/format/dates.ts `agoOrDash` (imported above).

// ONE VOCABULARY, EVERY VALUE SHOWN (wave 148, lane 148I — CLAUDE.md §6 + owner ruling 14). Typed over
// lib/kernel/provider-config-healing.ts HEALING_PROPOSAL_STATUSES (the m928 CHECK). TOMBSTONE: `superseded` stood here — no
// writer ever produced it; C25's `reverted` (a configuration version taken back) had no badge.
const STATUS_BADGE: Record<HealingProposalStatus, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  pending:    { label: "Pending review",  variant: "secondary"   },
  applied:    { label: "Applied",         variant: "default"     },
  rejected:   { label: "Rejected",        variant: "outline"     },
  reverted:   { label: "Reverted",        variant: "outline"     },
}
const HEALING_STATUS_BADGES = HEALING_PROPOSAL_STATUSES.map((s) => ({ value: s, ...STATUS_BADGE[s] }))

const KIND_BADGE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  endpoint_change:   { label: "Endpoint change",   variant: "destructive" },
  param_rename:      { label: "Param rename",      variant: "secondary"   },
  auth_change:       { label: "Auth change",       variant: "destructive" },
  shape_update:      { label: "Shape update",      variant: "secondary"   },
  retry_other_actor: { label: "Retry other actor", variant: "default"     },
  rotate_key:        { label: "Rotate key",        variant: "default"     },
  no_evidence:       { label: "No evidence yet",   variant: "outline"     },
}

export default async function ConnectorHealingPage() {
  // Auth gate — same pattern as the existing superadmin/connectors page.
  const gate = await requirePlatformCapability("providers")
  if (!gate.userId) redirect("/login")
  // Lane 90D (89D P3-11): refuse IN PLACE like the sibling superadmin pages.
  if (!gate.ok) return <div className="p-6 text-red-600">Forbidden: requires platform providers capability</div>

  // Wave 151 (151F): the owner's acquisition caps + month-to-date platform spend (gated action), and the measured economics
  // over the last 90 days — a refused read is a caveat on the page, never a zero.
  const [capsRes, rentcastCap, economics] = await Promise.all([
    getAcquisitionCapsAction(), getRentcastRequestCapAction(),
    loadAcquisitionEconomics(createServiceClient(), {
      sinceIso: new Date(Date.now() - 90 * 86_400_000).toISOString(),
      duplicateUnitUsd: PROVIDER_FIELD_SCORECARD.find((r) => r.provider === "batchdata" && r.capability === "motivated_seller_list")?.unitUsd ?? null,
    }),
  ])
  // Wave 151 (151D, integrator): the provider monitors registry — every delivery resolves (provider, monitor id) to a row here,
  // so platform staff must be able to READ what is registered, where it posts, which secret NAME signs it and when it last fired.
  const { data: monitorRows, error: monitorsErr } = await createServiceClient()
    .from("provider_monitors")
    .select("id, brokerage_id, market_id, provider, provider_monitor_id, play_key, status, cadence, search, webhook_path, secret_env, deliveries, last_delivery_at, last_delivery_event_id, created_by_user_id, created_at")
    .order("created_at", { ascending: false })
    .limit(200)
  const monitors = (monitorRows ?? []) as Array<{ id: string; brokerage_id: string; market_id: string | null; provider: string; provider_monitor_id: string; play_key: string; status: string; cadence: string | null; search: Record<string, unknown> | null; webhook_path: string; secret_env: string; deliveries: number; last_delivery_at: string | null; last_delivery_event_id: string | null; created_by_user_id: string | null; created_at: string }>

  // Pending queue (the actionable list) + the recent-history strip for context.
  const [pendingRes, recentRes] = await Promise.all([
    listPendingProposalsAction(),
    listRecentProposalsAction(25),
  ])
  const pending = (pendingRes.proposals ?? []) as any[]
  const recent = (recentRes.proposals ?? []) as any[]
  // C25 — every CONFIG-level alternate a connector declares in code (the registry is the declaration survivor).
  // R9 — pure data from the ONE scorecard (no vendor call): who may be called live, what blocks the rest, which fields no
  // active provider documents.
  const providerStack = (Object.keys(PROVIDER_ACTIVATION) as ScorecardProvider[]).map((p) => ({ provider: p, state: PROVIDER_ACTIVATION[p].state, recommendation: PROVIDER_RECOMMENDATION[p], ...activationVerdict(p) }))
  const fieldGaps = providerFieldMatrix().filter((m) => m.gap)
  // Wave 151 (151G): the commercial selection as the code states it — nothing selected, nothing activated, nothing bought — the
  // field-by-field gap matrix and the matched-cohort DESIGN with its labelled-variable waterfall (a projection, never a quote).
  const selection = PROVIDER_SELECTION_STATUS
  const gapMatrix = providerGapMatrix()
  const capabilityMatrix = providerCapabilityMatrix()
  // Wave 154 (154J): J5 source status (Google / Nextdoor / Meta as ruled) + the J6 pilot PROPOSAL — authorizes nothing.
  const decisionSupport = acquisitionDecisionSupport()
  const cohortDesign = MATCHED_COHORT_DESIGN
  const waterfall = projectMonthlyWaterfall({ field: "owner_email" })
  // C39 — the matched pilot is a DESIGN. After the platform gate above, the design check runs over whatever cohort rows
  // carry evidence.pilot (none until the owner loads one) with EMPTY provider answers — no provider is activated, so
  // nothing is called and nothing is spent. It reports the design's validity and each arm's activation blockers; it can
  // never produce a figure that justifies a purchase.
  const pilot = await simulateProviderPilot(createServiceClient(), { simulate: () => ({ hit: false }), now: new Date() })
  // Wave 158 (158C): the field-level arbiter as it decides TODAY (public terms + whatever the owner has recorded), the measured
  // yield the field legs booked on the vendor ledger (metadata.arbitration), and the deterministic 50,000-contact SIMULATION.
  const { data: arbRows, error: arbErr } = await createServiceClient()
    .from("vendor_usage_tracking")
    .select("vendor_name, request_metadata")
    .gte("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString())
    .not("request_metadata->arbitration", "is", null)
    .limit(5000)
  const fieldYield = arbErr ? null : measuredFieldYield((arbRows ?? []) as Array<{ vendor_name: string | null; request_metadata: Record<string, unknown> | null }>)
  const arbiterFields: Array<{ field: CatalogField; purpose: "tenant_record_enrichment" | "valuation" }> = [...LIEN_STATUS_FIELDS.map((field) => ({ field, purpose: "tenant_record_enrichment" as const })), { field: "home_value", purpose: "valuation" }, { field: "record_count", purpose: "tenant_record_enrichment" }]
  const arbiterToday = arbiterFields.map(({ field, purpose }) => decideFieldProvider({ field, purpose, requestTenantId: "platform-preview", measured: fieldYield?.[field] }))
  const fieldSim = simulateFieldArbitration({ scenarios: [
    { name: "today (public terms + owner records)" },
    { name: "if the owner records BatchData SaaS rights + a foreclosure sample proof (SIMULATED)", overrides: { contractedRights: { batchdata: { embeddedSaas: "permitted" } }, sampleProof: { "batchdata:property.search:foreclosure_status": { attempts: 200, usable: 8, provenOn: "simulated", source: "simulated pilot" } } } },
  ] })
  // Wave 159 (159H): the owner's field list as a per-field waterfall (own record → tenant feed / servicer → public record → paid
  // sources by effective cost per usable record), and the bounded pilot's gate — REFUSED until the owner writes a cap, records the
  // decision, and each vendor's rights and credential are on record. Nothing here calls a provider.
  const fieldWaterfalls = OWNER_FIELD_LIST_159.map((q) => ({ q, plans: q.fields.map((field) => planFieldWaterfall(field, { purpose: q.purpose, measured: fieldYield?.[field] })) }))
  const pilotGate = authorizeFieldPilot()
  // Wave 158 (158D): the provider CONNECTIONS — one row per provider operation (MCP vs REST decided per operation, as data), its
  // DERIVED state (proposed → verified → activated → suspended) and why, who authorized it, this month's spend on the vendor
  // ledger against the per-call ceiling, and the gateway's health verdict. An unreadable ledger says so — never "$0".
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
  const { data: spendRows, error: spendErr } = await createServiceClient()
    .from("vendor_usage_tracking")
    .select("vendor_name, total_cost")
    .gte("created_at", monthStart)
    .limit(20000)
  const spendByVendor = new Map<string, number>()
  for (const r of (spendRows ?? []) as Array<{ vendor_name: string | null; total_cost: number | string | null }>) {
    const v = (r.vendor_name ?? "").toLowerCase()
    spendByVendor.set(v, (spendByVendor.get(v) ?? 0) + (Number(r.total_cost) || 0))
  }
  const connectionProviders = [...new Set(PROVIDER_OPERATIONS.map((o) => o.provider))]
  const connectionHealth = new Map(await Promise.all(connectionProviders.map(async (p) => [p, await loadProviderHealth(p).catch(() => null)] as const)))
  const connectionRows = PROVIDER_OPERATIONS.map((o) => ({ o, s: connectionState(o) }))
  const configAlternates = Object.values(CONNECTOR_REGISTRY).flatMap((spec) => (spec.alternates ?? []).filter((a) => a.level === "config").map((a) => ({ connector: spec.connector, id: a.id, version: a.version ?? null, reason: a.reason })))

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">AI Connector Healing</h1>
          <p className="text-sm text-muted-foreground">
            Proposed fixes generated when a vendor connector starts failing — grounded in fresh docs
            the healer fetched from the provider's site / GitHub. Raw leads depend on these
            connectors, so the queue must stay short.
          </p>
        </div>
        <Badge variant={pending && pending.length > 0 ? "destructive" : "outline"}>
          {pending?.length ?? 0} pending
        </Badge>
      </header>

      {/* ── PENDING QUEUE ─────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600" /> Pending review
        </h2>
        {(!pending || pending.length === 0) ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">No pending proposals — every connector is currently in a healthy state, or no failure has been detected recently.</CardContent></Card>
        ) : (
          <div className="grid gap-3">
            {pending.map((p: any) => {
              const spec = getConnectorSpec(p.connector)
              const kind = KIND_BADGE[p.proposal_kind] ?? { label: p.proposal_kind, variant: "outline" as const }
              const docs = Array.isArray(p.docs_evidence) ? p.docs_evidence : []
              return (
                <Card key={p.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-base font-medium">{p.connector}</CardTitle>
                        {spec?.category && <Badge variant="outline">{spec.category}</Badge>}
                        <Badge variant={kind.variant}>{kind.label}</Badge>
                        <Badge variant="outline">
                          confidence {Math.round((Number(p.confidence) || 0) * 100)}%
                        </Badge>
                        <span className="text-xs text-muted-foreground">detected {agoOrDash(p.detected_at)}</span>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm">{p.proposal_summary}</p>
                    <div className="text-xs text-muted-foreground space-y-1">
                      <div><strong>Failure signature:</strong> <code className="text-xs">{p.failure_signature}</code></div>
                      {safeHref(spec?.docsUrl) && (
                        <div className="flex items-center gap-2">
                          <strong>Vendor docs:</strong>
                          <a className="underline inline-flex items-center gap-1" href={safeHref(spec?.docsUrl)!} target="_blank" rel="noreferrer">
                            {spec?.docsUrl} <ExternalLink className="h-3 w-3" />
                          </a>
                          {safeHref(spec?.githubUrl) && (
                            <a className="underline inline-flex items-center gap-1" href={safeHref(spec?.githubUrl)!} target="_blank" rel="noreferrer">
                              GitHub <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {p.proposal_payload && Object.keys(p.proposal_payload).length > 0 && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground">Proposed change diff</summary>
                        <pre className="mt-2 bg-muted/50 p-3 rounded overflow-auto max-h-48">
                          {JSON.stringify(p.proposal_payload, null, 2)}
                        </pre>
                      </details>
                    )}

                    {docs.length > 0 && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-muted-foreground">Docs evidence ({docs.length})</summary>
                        <ul className="mt-2 space-y-2">
                          {docs.map((d: any, i: number) => {
                            const href = safeHref(d?.url)
                            return (
                              <li key={i} className="border-l-2 pl-2">
                                {href
                                  ? <a className="underline text-xs" href={href} target="_blank" rel="noreferrer">{href}</a>
                                  : <span className="text-xs text-muted-foreground line-clamp-1">{String(d?.url ?? "")} (blocked: non-http URL)</span>}
                                <p className="text-xs text-muted-foreground line-clamp-3">{String(d?.snippet ?? "")}</p>
                              </li>
                            )
                          })}
                        </ul>
                      </details>
                    )}

                    <ProposalActions proposalId={p.id} />
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      {/* ── C25 — DECLARED CONFIGURATION ALTERNATES (wave 148, lane 148I) ─────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Declared configuration alternates</h2>
        <p className="text-sm text-muted-foreground">A connection-method change the adapter already declares in code (an API version, a declared endpoint). Applying one is versioned, tested by the connector&apos;s live probe and reverted at once if the probe fails; anything not declared here is a code change (a change request).</p>
        {configAlternates.length === 0 ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">No configuration alternates are declared right now — every connector speaks its declared version.</CardContent></Card>
        ) : (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground border-b"><tr><th className="text-left p-3">Connector</th><th className="text-left p-3">Alternate</th><th className="text-left p-3">Why it exists</th><th className="text-left p-3">Apply</th></tr></thead>
                <tbody>
                  {configAlternates.map((a) => (
                    <tr key={`${a.connector}:${a.id}`} className="border-b last:border-0">
                      <td className="p-3">{a.connector}</td>
                      <td className="p-3">{a.id}{a.version ? ` (${a.version})` : ""}</td>
                      <td className="p-3 text-muted-foreground">{a.reason}</td>
                      <td className="p-3"><ApplyConfigAlternate connector={a.connector} alternateId={a.id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </section>

      {/* ── RECENT HISTORY ────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Recent (last 25)</h2>
        {!recent || recent.length === 0 ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">No recent proposals.</CardContent></Card>
        ) : (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground border-b">
                  <tr><th className="text-left p-3">Connector</th><th className="text-left p-3">Kind</th><th className="text-left p-3">Summary</th><th className="text-left p-3">Status</th><th className="text-left p-3">When</th></tr>
                </thead>
                <tbody>
                  {recent.map((r: any) => {
                    const s = HEALING_STATUS_BADGES.find((b) => b.value === r.status) ?? { label: r.status, variant: "outline" as const }
                    const k = KIND_BADGE[r.proposal_kind] ?? { label: r.proposal_kind, variant: "outline" as const }
                    return (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="p-3">{r.connector}</td>
                        <td className="p-3"><Badge variant={k.variant}>{k.label}</Badge></td>
                        <td className="p-3 text-muted-foreground line-clamp-1 max-w-[480px]">{r.proposal_summary}</td>
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1">
                            {r.status === "applied"  && <CheckCircle2 className="h-3 w-3 text-emerald-600" />}
                            {r.status === "rejected" && <XCircle      className="h-3 w-3 text-red-600" />}
                            <Badge variant={s.variant}>{s.label}</Badge>
                          </span>
                          {/* C25 — an applied configuration version is reversible by a person too (reason required). */}
                          {r.status === "applied" && <RevertProposal proposalId={r.id} />}
                        </td>
                        <td className="p-3 text-xs text-muted-foreground">{agoOrDash(r.applied_at ?? r.detected_at)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </section>

      {/* ── PROVIDER STACK (R9) — activation is a reviewed change, never a heal ─────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Provider stack (owner ruling R9)</h2>
        <p className="text-sm text-muted-foreground">
          Commercial selection: {selection.status} — selected: {selection.selected ?? "none"}; activated: {selection.activatedForProduction ? "yes" : "no"}; purchases: 0; credentials requested: 0; paid pilot approved: {cohortDesign.spend.approved ? "yes" : "no"}.
        </p>
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="p-3">Provider</th><th className="p-3">State</th><th className="p-3">Recommendation</th><th className="p-3">Live calls</th><th className="p-3">What blocks activation</th><th className="p-3">Tenant-owned connection (route B)</th></tr>
              </thead>
              <tbody>
                {providerStack.map((r) => {
                  // Wave 151F: what a TENANT may bring of its own for this provider — derived from the catalogue + activation state,
                  // never from a tenant's row (this is the platform console; no tenant credential is read here).
                  const tenant = deriveTenantProviderConnectionState(r.provider, null)
                  return (
                    <tr key={r.provider} className="border-t">
                      <td className="p-3">{r.provider}</td>
                      <td className="p-3"><Badge variant={r.state === "active" ? "default" : "outline"}>{r.state.replace(/_/g, " ")}</Badge></td>
                      <td className="p-3 text-xs"><span className="font-medium">{r.recommendation.tier.replace(/_/g, " ")}</span> <span className="text-muted-foreground">({r.recommendation.decision.replace(/_/g, " ")})</span></td>
                      <td className="p-3">{r.mayActivate ? "allowed" : "blocked (offline simulation only)"}</td>
                      <td className="p-3 text-xs text-muted-foreground">{r.blockers.length === 0 ? "nothing" : r.blockers.join("; ")}</td>
                      <td className="p-3 text-xs text-muted-foreground">{tenant.state === "unconfigured" ? "connectable (tenant's own account, tenant-paid)" : tenant.state.replace(/_/g, " ")}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
        <p className="text-sm text-muted-foreground">
          {fieldGaps.length === 0
            ? "No field gaps — every field has an active, documented provider."
            : `Fields no active provider documents: ${fieldGaps.map((g) => g.field).join(", ")}. Only an activation after the matched pilot closes a gap.`}
        </p>
        {/* Wave 151 (151G): the field-by-field GAP MATRIX — the same constants docs/operations/PROVIDER-SELECTION-WAVE151.md is rendered from. */}
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <h3 className="p-3 font-medium">Gap matrix — source / field, recency, permitted use, grain, key, cost, payer, stability, attribution, retention, consumer rights, consuming survivor</h3>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr><th className="p-2">Source · field</th><th className="p-2">Tier</th><th className="p-2">Recency</th><th className="p-2">Permitted use</th><th className="p-2">Grain</th><th className="p-2">Matching key</th><th className="p-2">Cost per call</th><th className="p-2">Cost per usable person</th><th className="p-2">Who pays</th><th className="p-2">API stability</th><th className="p-2">Attribution</th><th className="p-2">Retention</th><th className="p-2">Consumer display rights</th><th className="p-2">Consuming survivor</th></tr>
              </thead>
              <tbody>
                {gapMatrix.map((g) => (
                  <tr key={`${g.provider}:${g.field}`} className="border-t align-top">
                    <td className="p-2">{g.source} · {g.field}</td>
                    <td className="p-2">{g.recommendation.replace(/_/g, " ")}</td>
                    <td className="p-2">{g.recency}</td>
                    <td className="p-2">{g.permittedUse}</td>
                    <td className="p-2">{g.grain}</td>
                    <td className="p-2">{g.matchingKey}</td>
                    <td className="p-2">{g.costPerCall}</td>
                    <td className="p-2">{g.costPerUsablePerson}</td>
                    <td className="p-2">{g.whoPays}</td>
                    <td className="p-2">{g.apiStability}</td>
                    <td className="p-2">{g.attribution}</td>
                    <td className="p-2">{g.retention}</td>
                    <td className="p-2">{g.consumerDisplayRights}</td>
                    <td className="p-2 text-muted-foreground">{g.consumer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        {/* Wave 153 (153G): THE PROVIDER CHOICES — every provider the owner can choose, its connector routes, producer door,
            preview, documented incremental support and honest state per route (the same function §9 of the doc renders). */}
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <h3 className="p-3 font-medium">Provider choices — connector, producer door, preview, incremental support, validation and honest state (no provider is selected)</h3>
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr><th className="p-2">Provider</th><th className="p-2">Connector</th><th className="p-2">Acquisition</th><th className="p-2">Producer door</th><th className="p-2">Preview before paid pull</th><th className="p-2">Incremental (documented)</th><th className="p-2">Validation</th><th className="p-2">Honest state</th><th className="p-2">Provides · status · stack</th></tr>
              </thead>
              <tbody>
                {capabilityMatrix.map((r) => (
                  <tr key={r.provider} className="border-t align-top">
                    <td className="p-2 font-medium">{r.label}</td>
                    <td className="p-2">{r.connector}</td>
                    <td className="p-2">{r.kinds.join(", ")}</td>
                    <td className="p-2">{r.producer.door.replace(/_/g, " ")} — {r.producer.path}</td>
                    <td className="p-2">{r.preview.kind.replace(/_/g, " ")}: {r.preview.note}</td>
                    <td className="p-2">{r.incremental}</td>
                    <td className="p-2 text-muted-foreground">{r.validation}</td>
                    <td className="p-2"><Badge variant={r.states.platform === "simulated" || r.states.tenant === "simulated" ? "secondary" : "outline"}>{r.honestState}</Badge></td>
                    <td className="p-2">{r.business?.provides.join(", ").replace(/_/g, " ")} · <span className="font-medium">{r.businessStatus.replace(/_/g, " ")}</span> · {r.stack.tier?.replace(/_/g, " ") ?? "no decision"}{r.stack.tenantOption && r.stack.tier !== "TENANT_OWNED_OPTION" ? " + tenant-owned option" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 p-3 text-xs">
              <p className="font-medium">Online hunting workflows (each run by an existing survivor, with its real search)</p>
              {ONLINE_HUNTING_WORKFLOWS.map((p) => (
                <p key={p.key}><span className="font-medium">{p.key}</span> ({p.providers.join(", ")}) — {p.query}. Evidence: {p.evidenceFields}. Window: {p.freshness}. Cost: {p.cost}. → {p.output}. <span className="text-muted-foreground">Never: {p.neverClaims}.</span></p>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Google, Nextdoor and Meta — as the owner ruled them</h3>
            <ul className="text-xs">
              {decisionSupport.sourceStatus.map((s) => <li key={s.key}><span className="font-medium">{s.source}</span> — {s.yields}. Identity: {s.identity.replace(/_/g, " ")}. {s.status} ({s.ruling}).</li>)}
            </ul>
            <h3 className="font-medium">Acquisition pilot — {decisionSupport.pilot.status}</h3>
            <p className="text-xs text-muted-foreground">Paid pilot approved: {decisionSupport.pilot.approved ? "yes" : "no"} · paid calls {decisionSupport.pilot.paidCalls} · about {decisionSupport.pilot.monthlyConsumers.toLocaleString("en-US")} consumers a month · {decisionSupport.pilot.note}.</p>
            <ul className="text-xs">
              {decisionSupport.pilot.tracks.map((t) => <li key={t.track}><span className="font-medium">{t.track.replace(/_/g, " ")}</span> — {t.arms.length ? t.arms.map((a) => `${a.provider} ${a.monthlyUsd === null ? "UNKNOWN" : `$${a.monthlyUsd.toLocaleString("en-US")} (${a.basis === "ceiling_at_full_match" ? "ceiling at full match" : "every record attempted"})`}`).join(" · ") : t.what}</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">Metrics (all unmeasured until a live pull is on record): {decisionSupport.pilot.metrics.map((m) => m.metric).join(" · ")}.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Matched-cohort evaluation (design) — {cohortDesign.status}</h3>
            <p className="text-xs text-muted-foreground">Cohorts (non-overlapping): {cohortDesign.cohorts.map((c) => `${c.cohort} ${c.size}`).join(" · ")}. Paid calls: {cohortDesign.spend.paidCalls}; paid pilot approved: {cohortDesign.spend.approved ? "yes" : "no"} — {cohortDesign.spend.note}</p>
            <p className="text-xs">Monthly waterfall projection for <span className="font-medium">{waterfall.variables.field}</span> at the ASSUMED defaults (h = {waterfall.variables.hitRate}, u = {waterfall.variables.usableShare}, {waterfall.variables.monthlyRecords.toLocaleString("en-US")} records):</p>
            <ul className="text-xs">
              {waterfall.stages.map((s) => (
                <li key={`${s.stage}:${s.provider}`}>stage {s.stage} · {s.provider} ({s.recommendation}) · attempted {s.attempted.toLocaleString("en-US")} · expected hits {s.expectedHits.toLocaleString("en-US")} · {s.costUsd === null ? `cost UNKNOWN (${s.unit})` : `$${Math.round(s.costUsd).toLocaleString("en-US")}`}{s.note ? ` — ${s.note}` : ""}</li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Total: {waterfall.totalUsd === null ? `UNKNOWN — ${waterfall.unknownStages.join("; ")}` : `$${Math.round(waterfall.totalUsd).toLocaleString("en-US")}`}. {waterfall.disclaimer}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Matched pilot — design check (simulation, nothing called, nothing spent)</h3>
            <p>
              {pilot.cohort.candidates === 0
                ? "No pilot cohort loaded yet. The 2,400-candidate matched design waits for the owner's no-cost sandbox decision."
                : `${pilot.cohort.candidates} deduplicated candidates (${pilot.cohort.duplicatesDropped} duplicates dropped) · paid calls ${pilot.paidCalls} · live calls ${pilot.liveCalls}`}
            </p>
            {pilot.designProblems.length > 0 ? (
              <ul className="list-disc pl-5 text-xs text-muted-foreground">{pilot.designProblems.slice(0, 6).map((d) => <li key={d}>{d}</li>)}</ul>
            ) : <p className="text-xs text-muted-foreground">The matched design is complete.</p>}
            <ul className="text-xs">
              {pilot.activation.map((a) => <li key={a.provider}>{a.provider}: {a.mayActivate ? "may activate" : `may not activate — ${a.blockers.join("; ")}`}</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">Projection basis: {pilot.projection.basis} — {pilot.projection.monthlyRecords.toLocaleString("en-US")} records a month is arithmetic, never a request size.</p>
          </CardContent>
        </Card>
      </section>

      {/* ── FIELD-LEVEL PROVIDER ARBITER (wave 158, lane 158C) — ranked on capability and cost, per FIELD ─────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Field-level provider arbiter (capability × License × cost per usable record)</h2>
        <Card>
          <CardContent className="space-y-3 p-4 text-sm">
            <p className="text-xs text-muted-foreground">Each field is decided on its own: the provider whose documentation names the exact field, at a quality that answers the question, under a License that permits the use, at the lowest cost per USABLE record. A dataset-level claim waits for a sample test; an unpublished price is never bought; nothing is manufactured.</p>
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-muted-foreground"><th>Field</th><th>Decision today</th><th>Chosen</th><th>Cost / usable</th><th>Why the others lost</th></tr></thead>
              <tbody>
                {arbiterToday.map((d) => (
                  <tr key={d.field} className="border-t align-top">
                    <td className="py-1 pr-2">{d.field.replace(/_/g, " ")}<div className="text-muted-foreground">{d.purpose.replace(/_/g, " ")}</div></td>
                    <td className="py-1 pr-2"><Badge variant={d.outcome === "buy" || d.outcome === "free_call" ? "default" : d.outcome.startsWith("held") ? "secondary" : "outline"} className={d.outcome.startsWith("held") ? "text-held" : d.outcome === "unknown" ? "text-unknown" : undefined}>{ARBITER_OUTCOME_WORDS[d.outcome] ?? d.outcome.replace(/_/g, " ")}</Badge></td>
                    <td className="py-1 pr-2">{d.chosen ? `${d.chosen.provider} (${d.chosen.provenance} provenance)` : "—"}</td>
                    <td className="py-1 pr-2">{d.chosen?.effectiveCostPerUsableUsd == null ? "—" : `$${d.chosen.effectiveCostPerUsableUsd} (${d.chosen.costBasis})`}<div className="text-muted-foreground">{d.chosen?.priceVersion ?? ""}</div></td>
                    <td className="py-1"><ul className="list-disc pl-4">{d.candidates.filter((c) => c.verdict !== "chosen").map((c) => <li key={c.recordId}>{c.provider}: {c.lostBecause}</li>)}</ul>{d.outcome !== "buy" && d.outcome !== "free_call" ? <div className="text-muted-foreground">{d.reasons.join(" · ")}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs">{arbErr ? `Measured field yield unreadable: ${arbErr.message} — every cost above is the documented price (a lower bound).` : `Measured field yield: ${(arbRows ?? []).length} ledger rows with an arbitration block in 90 days (a yield is used only at ≥ 30 attempts per provider × field; a miss that cost $0 is not on the ledger, so a hit rate read here is an upper bound).`}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">The catalog — one record per provider operation × field ({PROVIDER_FIELD_CATALOG.length} rows, evidence of 2026-12-03)</h3>
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-muted-foreground"><th>Provider · operation</th><th>Field</th><th>Documented as</th><th>Evidence</th><th>Price (version)</th><th>Cost / usable</th><th>Adapter</th></tr></thead>
              <tbody>
                {PROVIDER_FIELD_CATALOG.map((r) => { const c = effectiveCostPerUsableRecord(r, { measured: fieldYield?.[r.field]?.[r.provider] ?? null }); return (
                  <tr key={r.id} className="border-t align-top">
                    <td className="py-1 pr-2">{r.provider}<div className="font-mono text-muted-foreground">{r.operation}</div></td>
                    <td className="py-1 pr-2">{r.field.replace(/_/g, " ")}</td>
                    <td className="py-1 pr-2">{r.documentedFieldName}<div className="text-muted-foreground">{r.quality.replace(/_/g, " ")} · {r.provenance} provenance</div></td>
                    <td className="py-1 pr-2"><Badge variant={r.evidence.status === "verified" ? "default" : r.evidence.status === "partial" ? "secondary" : "outline"}>{r.evidence.status}</Badge>{r.evidence.status === "partial" && PROVIDER_FIELD_SAMPLE_PROOF[r.id] ? <div>sample-proven</div> : null}</td>
                    <td className="py-1 pr-2">{r.price.amountUsd === null ? "unknown" : `$${r.price.amountUsd} / ${r.price.unit.replace(/_/g, " ")} × ${r.price.unitsPerRecord} (charged on ${r.price.chargedOn.replace(/_/g, " ")})`}{r.price.addOn ? <div>add-on {r.price.addOn.name}{r.price.addOn.monthlyUsd ? ` $${r.price.addOn.monthlyUsd}/mo` : ""} — {(PROVIDER_HELD_ADD_ONS[r.provider] ?? []).includes(r.price.addOn.name) ? "held" : "not held"}</div> : null}<div className="text-muted-foreground">{r.price.priceVersion}</div></td>
                    <td className="py-1 pr-2">{c.usd === null ? "unknown" : `$${c.usd}`} <span className="text-muted-foreground">({c.basis})</span></td>
                    <td className="py-1">{r.adapter} · {r.connection.replace(/_/g, " ")}</td>
                  </tr>) })}
              </tbody>
            </table>
            <h4 className="text-xs font-medium">License flags (public terms, then what the owner has recorded)</h4>
            <ul className="list-disc pl-5 text-[11px]">
              {(["versium", "batchdata", "rentcast", "datafiniti"] as const).map((p) => { const l = { ...PROVIDER_PUBLIC_LICENSE[p], ...(PROVIDER_CONTRACTED_RIGHTS[p] ?? {}) }; return <li key={p}><strong>{p}</strong>: tenant display {l.embeddedSaas} · resale {l.resale} · AI processing {l.aiProcessing} · cross-tenant cache {l.crossTenantCache} · retention after termination {l.retentionAfterTermination}<div className="text-muted-foreground">{l.source}{PROVIDER_CONTRACTED_RIGHTS[p] ? " · owner-recorded rights on file" : ""}</div></li> })}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">50,000-contact simulation — cost per USABLE match (SIMULATED; seed {fieldSim.seed}; network calls {fieldSim.networkCalls})</h3>
            <p className="text-xs text-muted-foreground">{fieldSim.label}</p>
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-muted-foreground"><th>Scenario</th><th>Decisions</th><th>Provider calls</th><th>Spend</th><th>Usable matches</th><th>Cost / usable match</th></tr></thead>
              <tbody>
                {fieldSim.scenarios.map((sc) => (
                  <tr key={sc.name} className="border-t align-top">
                    <td className="py-1 pr-2">{sc.name}</td>
                    <td className="py-1 pr-2">{Object.entries(sc.decisions).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ")}</td>
                    <td className="py-1 pr-2">{Object.entries(sc.providerCalls).map(([k, v]) => `${k} ${v}`).join(" · ") || "none"}</td>
                    <td className="py-1 pr-2">${sc.spendUsd.toFixed(2)}</td>
                    <td className="py-1 pr-2">{sc.usableMatches.toLocaleString("en-US")}</td>
                    <td className="py-1">{sc.costPerUsableMatchUsd === null ? "n/a" : `$${sc.costPerUsableMatchUsd.toFixed(4)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="list-disc pl-5 text-[11px] text-muted-foreground">{fieldSim.blindSpots.map((b) => <li key={b}>{b}</li>)}</ul>
            <h4 className="text-xs font-medium">Bounded field pilot — {FIELD_PILOT_DESIGN.status}</h4>
            <p className="text-xs">Dollar cap: <strong>{FIELD_PILOT_DESIGN.dollarCapUsd === null ? "blank — the owner writes it; the pilot cannot start without it" : `$${FIELD_PILOT_DESIGN.dollarCapUsd}`}</strong> · sample {FIELD_PILOT_DESIGN.sample.perProviderPerField} per provider × field</p>
            <ul className="list-disc pl-5 text-[11px]">{FIELD_PILOT_DESIGN.ownerActionsBefore.map((a) => <li key={a}>{a}</li>)}</ul>
          </CardContent>
        </Card>
        {/* ── Wave 159 (159H): the field waterfall, the three mortgage figures, the price re-check and the pilot gate ── */}
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Mortgage figures — three different numbers, never one for another</h3>
            <ul className="list-disc pl-5 text-[11px]">
              {Object.values(MORTGAGE_FIGURE_RULE).map((r) => <li key={r.name}><strong>{r.name}</strong>: {r.sources} — {r.never}.</li>)}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Field waterfall — the cheapest adequate source per field ({OWNER_FIELD_LIST_159.length} questions; {FIELD_QUOTE_CANDIDATES.length} researched sources never integrated, zero calls)</h3>
            <p className="text-xs text-muted-foreground">Order: a value already on file, then the tenant&apos;s own feed or the servicer, then free public records, then paid sources by effective cost per usable record — (price + fixed + failed lookups) ÷ (match × fill × accuracy × freshness × legally usable). Without a measurement every rate is ASSUMED at 1, so a cost is a lower bound. Every source says whether its price is published (the vendor&apos;s own page), unknown, or no charge (a value on file, or the tenant&apos;s own feed), and whether its coverage is measured (30 or more recorded attempts) or assumed; a measured price comes only from the pilot below. Only the decision in the Today column may spend.</p>
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-muted-foreground"><th>Question · field</th><th>Today</th><th>Cheapest callable</th><th>Cheapest if integrated</th><th>Every source, in order</th></tr></thead>
              <tbody>
                {fieldWaterfalls.flatMap(({ q, plans }) => plans.map((w) => (
                  <tr key={w.field} className="border-t align-top">
                    <td className="py-1 pr-2">{q.question}<div className="text-muted-foreground">{w.field.replace(/_/g, " ")}{w.figure ? ` — ${w.figure.label}` : ""}</div></td>
                    <td className="py-1 pr-2">{w.today.outcome.replace(/_/g, " ")}{w.today.provider ? ` (${w.today.provider})` : ""}</td>
                    <td className="py-1 pr-2">{w.cheapestCallable ? `${w.cheapestCallable.source} — ${w.cheapestCallable.cost.usd === null ? "unknown" : `$${w.cheapestCallable.cost.usd}`}` : "none today"}</td>
                    <td className="py-1 pr-2">{w.cheapestIfIntegrated ? `${w.cheapestIfIntegrated.source} — $${w.cheapestIfIntegrated.cost.usd} (${w.cheapestIfIntegrated.status.replace(/_/g, " ")})` : "—"}</td>
                    <td className="py-1"><details><summary>{w.steps.length} sources</summary><ol className="list-decimal pl-4">{w.steps.map((s) => <li key={`${w.field}-${s.rank}`}>{s.source} — <strong>{s.status.replace(/_/g, " ")}</strong> · {s.cost.usd === null ? `cost unknown (${s.cost.unknown.join(", ")})` : `$${s.cost.usd} per usable record (${s.cost.basis})`} · price {s.priceEvidence.toLowerCase()} · coverage {s.coverageEvidence.toLowerCase()}{s.figure ? <div>{s.figure.label}</div> : null}<div className="text-muted-foreground">{s.priceNote} · {s.why}</div></li>)}</ol></details></td>
                  </tr>
                )))}
              </tbody>
            </table>
            <h4 className="text-xs font-medium">Prices re-checked 2026-12-04</h4>
            <ul className="list-disc pl-5 text-[11px]">{PROVIDER_PRICE_RECHECK.map((p) => <li key={p.provider}><strong>{p.provider}</strong> — {p.unchanged === null ? "not readable" : p.unchanged ? "unchanged" : "changed"}: {p.observed}</li>)}</ul>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Provider pilot gate — {pilotGate.authorized ? `authorized up to $${pilotGate.capUsd}` : "REFUSED — nothing runs"}</h3>
            <ul className="list-disc pl-5 text-[11px]">{pilotGate.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <FieldPilotRun authorized={pilotGate.authorized} />
            <p className="text-xs">Design: {FIELD_PILOT_DESIGN.cohortDesign.matchedRecordsPerProviderCohort.min}–{FIELD_PILOT_DESIGN.cohortDesign.matchedRecordsPerProviderCohort.max} matched records per provider cohort · {FIELD_PILOT_DESIGN.cohortDesign.sameInputSet}</p>
            <ul className="list-disc pl-5 text-[11px]">{FIELD_PILOT_DESIGN.cohortDesign.strata.map((c) => <li key={c.id}>{c.id.replace(/_/g, " ")}: {c.definition}</li>)}</ul>
            <p className="text-xs">Ground truth: {FIELD_PILOT_DESIGN.cohortDesign.groundTruth}</p>
            <h4 className="text-xs font-medium">Measured on</h4>
            <ul className="list-disc pl-5 text-[11px]">{FIELD_PILOT_DESIGN.successMetrics.map((m) => <li key={m.metric}>{m.metric}: {m.measuredAs}</li>)}</ul>
            <h4 className="text-xs font-medium">Compared on paper only (no adapter — zero calls)</h4>
            <ul className="list-disc pl-5 text-[11px]">{FIELD_PILOT_DESIGN.quoteArms.map((q) => <li key={q.candidateId}>{q.vendor}: {q.role} — held until {q.heldUntil}</li>)}</ul>
            <h4 className="text-xs font-medium">The owner signs</h4>
            <ul className="list-disc pl-5 text-[11px]">{FIELD_PILOT_DESIGN.ownerSignatures.map((s) => <li key={s}>{s}</li>)}</ul>
          </CardContent>
        </Card>
      </section>

      {/* ── PROVIDER CONNECTIONS (wave 158D) — MCP vs REST per operation, derived state, authorization, spend vs ceiling, health ── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Provider connections (MCP vs REST, per operation)</h2>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {connectionRows.filter((r) => r.s.state === "activated").length} activated · {connectionRows.filter((r) => r.s.state === "verified").length} verified ·{" "}
              {connectionRows.filter((r) => r.s.state === "proposed").length} proposed · {connectionRows.filter((r) => r.s.state === "suspended").length} suspended — MCP specification {MCP_SPEC_LATEST}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 overflow-x-auto">
            <p className="text-xs text-muted-foreground">
              Only an official server can be verified; a community package stays proposed and cannot be activated by code; a tool found
              by discovery is only a proposal; activation is a recorded human decision. Every model-reachable call runs through the governed
              call (session tenant grant, ceiling before the call, receipt, an unknown outcome never re-sent). A dormant contract makes zero calls.
            </p>
            {spendErr ? <p className="text-xs text-destructive">Vendor ledger unreadable ({spendErr.message}) — spend is not shown, never shown as $0.</p> : null}
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-2">Provider · operation</th>
                  <th className="py-1 pr-2">Chosen (wired today)</th>
                  <th className="py-1 pr-2">Effect</th>
                  <th className="py-1 pr-2">State</th>
                  <th className="py-1 pr-2">Last verified</th>
                  <th className="py-1 pr-2">Authorized by</th>
                  <th className="py-1 pr-2">Spend this month / per-call ceiling</th>
                  <th className="py-1">Health</th>
                </tr>
              </thead>
              <tbody>
                {connectionRows.map(({ o, s }) => {
                  const h = connectionHealth.get(o.provider)
                  const spent = spendByVendor.get(o.provider)
                  return (
                    <tr key={o.id} className="border-t align-top">
                      <td className="py-1 pr-2"><strong>{o.provider}</strong> · {o.label}<div className="text-[11px] text-muted-foreground">{o.decision.reason}</div></td>
                      <td className="py-1 pr-2">{o.chosen.replace(/_/g, " ")} ({o.wired ? o.wired.kind.replace(/_/g, " ") : "dormant — zero calls"})</td>
                      <td className="py-1 pr-2">{o.effect.replace(/_/g, " ")}{o.modelReachable ? " · model-reachable" : ""}</td>
                      <td className="py-1 pr-2"><Badge variant={s.state === "activated" ? "default" : s.state === "suspended" ? "destructive" : "outline"}>{s.state}</Badge><div className="text-[11px] text-muted-foreground">{s.reason}</div></td>
                      <td className="py-1 pr-2">{o.retrieved}{o.specRevision ? ` · MCP ${o.specRevision}` : ""}<div className="text-[11px]"><a className="underline" href={o.docsUrl} target="_blank" rel="noreferrer">docs</a></div></td>
                      <td className="py-1 pr-2">{s.activation ? `${s.activation.decidedBy.replace(/_/g, " ")} · ${s.activation.decidedOn}` : "not authorized"}</td>
                      <td className="py-1 pr-2">{spendErr ? "unreadable" : `$${(spent ?? 0).toFixed(2)}`} / {o.maxSpendUsdPerCall === null ? "owner-held" : `$${o.maxSpendUsdPerCall}`}</td>
                      <td className="py-1">{h ? `${h.state}${h.routeAround ? " (routed around)" : ""}` : "unknown"}<div className="text-[11px] text-muted-foreground">{h?.reason ?? "health not read"}</div></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="text-[11px] text-muted-foreground">
              Spend is this month&apos;s vendor ledger total for the provider (every operation together). A License hold suspends the operation;
              lifting it is the owner&apos;s recorded decision, never a runtime switch.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* ── PROVIDER MONITORS (wave 151D) — what is registered at Exa, where it posts, which secret NAME signs it, when it last fired ── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Provider monitors (signed delta webhooks)</h2>
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            {monitorsErr ? (
              <p className="p-4 text-sm text-destructive">Monitor registry unreadable: {monitorsErr.message} — deliveries cannot be attributed while this cannot be read.</p>
            ) : monitors.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No provider monitors registered yet. A monitor is created by the acquisition-plays runner for an Exa-hunted play once EXA_API_KEY and EXA_WEBHOOK_SECRET are set by name; nothing is created without them.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="p-3">Tenant</th><th className="p-3">Play</th><th className="p-3">Status</th><th className="p-3">Cadence</th><th className="p-3">Posts to</th><th className="p-3">Signed by</th><th className="p-3">Deliveries</th><th className="p-3">Last delivery</th><th className="p-3">Created by</th><th className="p-3">Search</th></tr>
                </thead>
                <tbody>
                  {monitors.map((m) => (
                    <tr key={m.id} className="border-t align-top">
                      <td className="p-3 font-mono text-xs">{m.brokerage_id.slice(0, 8)}…{m.market_id ? ` · market ${m.market_id.slice(0, 8)}…` : ""}</td>
                      <td className="p-3">{m.play_key.replace(/_/g, " ")}<div className="text-xs text-muted-foreground">{m.provider} · {m.provider_monitor_id}</div></td>
                      <td className="p-3"><Badge variant={m.status === "active" ? "default" : m.status === "paused" ? "secondary" : "destructive"}>{m.status}</Badge></td>
                      <td className="p-3 text-xs">{m.cadence ?? "—"}</td>
                      <td className="p-3 font-mono text-xs">{m.webhook_path}</td>
                      <td className="p-3 text-xs">{m.secret_env} <span className="text-muted-foreground">(name only{m.deliveries > 0 ? ", sealed per monitor" : ""})</span></td>
                      <td className="p-3 text-xs">{m.deliveries}</td>
                      <td className="p-3 text-xs">{agoOrDash(m.last_delivery_at)}{m.last_delivery_event_id ? <div className="font-mono text-[11px] text-muted-foreground">event {m.last_delivery_event_id.slice(0, 16)}</div> : null}</td>
                      <td className="p-3 font-mono text-xs">{m.created_by_user_id ? `${m.created_by_user_id.slice(0, 8)}…` : "runner"}</td>
                      <td className="p-3 text-[11px] text-muted-foreground max-w-[18rem] truncate" title={JSON.stringify(m.search ?? {})}>{JSON.stringify(m.search ?? {}).slice(0, 80)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* ── PLATFORM ACQUISITION BUDGET (wave 151F) — the owner's caps; null = stop before spend, no default ─────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Platform acquisition budget (owner caps)</h2>
        {/* Wave 156 (156G round 2): the platform's own RentCast ceiling — RentCast has no hard cap of its own. */}
        <Card>
          <CardContent className="space-y-2 p-4">
            <h3 className="text-sm font-medium">RentCast request ceiling (the platform&apos;s own hard cutoff)</h3>
            {rentcastCap.ok
              ? <RentcastCapPanel applied={rentcastCap.applied} setting={rentcastCap.setting} verdict={rentcastCap.verdict} windowStart={rentcastCap.windowStart} windowEnd={rentcastCap.windowEnd} planIncludedRequests={rentcastCap.planIncludedRequests} />
              : <p className="text-sm text-destructive">RentCast ceiling unreadable: {rentcastCap.error} — every RentCast request refuses while it cannot be read.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            {capsRes.ok
              ? <AcquisitionCapsPanel caps={capsRes.caps} applied={capsRes.applied} spend={capsRes.spend} verdict={capsRes.verdict} />
              : <p className="text-sm text-destructive">Caps unreadable: {capsRes.error} — every platform-paid acquisition pull refuses while this cannot be read.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h3 className="font-medium">Internal acquisition economics — last 90 days (measured, never projected)</h3>
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <div>Platform-covered acquisition spend: <strong>${economics.platformSpendUsd.toFixed(2)}</strong></div>
              <div>Tenant-paid provider spend (tenants&apos; own accounts): <strong>${economics.tenantSpendUsd.toFixed(2)}</strong></div>
              <div>Ledger rows / API units: {economics.ledgerRows} / {economics.apiUnits}</div>
              <div>Duplicate rows avoided at intake: {economics.duplicateRows}{economics.duplicateAvoidanceSavingsUsd === null ? " (savings unpriced)" : ` (≈ $${economics.duplicateAvoidanceSavingsUsd.toFixed(2)} not re-bought)`}</div>
              <div>Cost per usable raw record: {economics.costPerUsableRecordUsd === null ? "n/a" : `$${economics.costPerUsableRecordUsd.toFixed(4)}`}</div>
              <div>Raw Lead gate yield: {economics.rawLeadGateYield === null ? "n/a" : `${(economics.rawLeadGateYield * 100).toFixed(1)}%`}</div>
              <div>Contact conversion (leads from raw): {economics.contactConversion === null ? "n/a" : `${(economics.contactConversion * 100).toFixed(1)}%`}</div>
              <div>Appointments / accepted relationships / attributed transactions: {economics.appointments ?? "—"} / {economics.acceptedRelationships ?? "—"} / {economics.attributedTransactions ?? "—"}</div>
            </div>
            {/* Wave 156 (156G): cohort finance — the fully loaded cost per USABLE PERSON; an unmeasured part is shown as unknown. */}
            {economics.cohort && (
              <div className="grid gap-2 sm:grid-cols-3 text-xs">
                <div>Known cost (person data + acquisition): <strong>${economics.cohort.knownCostUsd.toFixed(2)}</strong>{economics.cohort.complete ? "" : " — incomplete: every figure below is a LOWER BOUND"}</div>
                <div>Cost per usable person: {economics.cohort.costPerUsablePersonUsd === null ? "unknown (no blinded match verification)" : `$${economics.cohort.costPerUsablePersonUsd.toFixed(4)}`}</div>
                <div>Cost per promoted Lead: {economics.cohort.costPerPromotedLeadUsd === null ? "n/a" : `$${economics.cohort.costPerPromotedLeadUsd.toFixed(4)}`}</div>
                <div>Cost per AI-ISA-qualified Contact: {economics.cohort.costPerQualifiedContactUsd === null ? "n/a" : `$${economics.cohort.costPerQualifiedContactUsd.toFixed(4)}`}</div>
                <div>Cost per closed opportunity: {economics.cohort.costPerClosedOpportunityUsd === null ? "unknown (roi-ledger attribution)" : `$${economics.cohort.costPerClosedOpportunityUsd.toFixed(2)}`}</div>
                <ul className="list-disc pl-5 text-[11px] text-muted-foreground sm:col-span-3">{economics.cohort.unknowns.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            )}
            {/* Wave 156 (156G): published plans modeled WITH their minimums — indications, never executed quotes (docs/operations/WAVE156-PROVIDER-DECISION-PACKET.md). */}
            <div className="text-xs">
              <h4 className="font-medium">Plan minimums, modeled (public indications — not quotes)</h4>
              <table className="mt-1 w-full text-[11px]">
                <thead><tr className="text-left text-muted-foreground"><th>Provider / plan</th><th>10,000 units / month</th><th>50,000 units / month</th></tr></thead>
                <tbody>
                  {PROVIDER_COMMITMENT_TERMS.map((t) => {
                    const cell = (u: number) => { const c = costUnderCommitment(t, u); return c.monthlyUsd === null ? "unknown (no published overage)" : `$${c.monthlyUsd.toFixed(2)} ($${(c.effectiveUnitUsd ?? 0).toFixed(4)}/${t.unit})${c.minimumBinding ? " — minimum binds" : ""}` }
                    return <tr key={`${t.provider}:${t.plan}`}><td>{t.provider} — {t.plan}</td><td>{cell(10_000)}</td><td>{cell(50_000)}</td></tr>
                  })}
                </tbody>
              </table>
            </div>
            <ul className="list-disc pl-5 text-[11px] text-muted-foreground">{economics.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
