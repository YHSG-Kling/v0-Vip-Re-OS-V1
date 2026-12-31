import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { redirect } from "next/navigation"
import {
  getConnectorAttentionFeedAction,
  getConnectorHealthSummaryAction,
  getInvocationAnalyticsAction,
} from "@/app/actions/superadmin/connector-health"
import { Activity, AlertTriangle, Clock, PlugZap, Cpu } from "lucide-react"
import { PlatformReceptionPanel } from "./platform-reception-panel"
import { A2pVerifyCard } from "./a2p-verify-card"
import { GoLiveCard, LaunchChecklistCard } from "./go-live-card"
import { buildLaunchChecklist } from "@/lib/platform/launch-checklist"
import { TwilioFleetPostureCard, SendgridPostureCard, FullProviderRegistryCard } from "./provider-posture-cards"
import { CapabilityResolverCard } from "./capability-resolver-card"
import { agoOrDash } from "@/lib/format/dates"
import { Webhook } from "lucide-react"
import { WEBHOOK_CONTRACT, canonicalWebhookUrl } from "@/lib/providers/webhook-contract"
import { siteUrl } from "@/lib/platform/site-url"

// TOMBSTONE: app/dashboard/superadmin/connectors/webhook-contract-card.tsx merged here (its one importer); this file is the survivor.
/**
 * WEBHOOK CONTRACT CARD — the self-heal read surface the owner named:
 * "any webhook url needs to be researched to find the latest path which is
 * part of the connection self heal". When a provider console needs re-pointing
 * (providers change their connection methods), THIS is the one place a human
 * reads the canonical URL, the verification scheme the route implements, and
 * the env vars its secrets live in. Rows come verbatim from
 * lib/providers/webhook-contract.ts, which scripts/webhook-contract-guard.ts
 * holds in agreement with the actual route files.
 *
 * Server component, platform-staff page only (the page gates on
 * requirePlatformCapability("providers") before rendering this).
 */
function WebhookContractCard() {
  const base = siteUrl()
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Webhook className="h-4 w-4" /> Inbound webhook contract
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Canonical callback URLs this deployment serves — paste these when re-pointing a provider console.
          Console-side drift is invisible from here (blind spot): a provider still pointed at an old path shows up
          only as missing deliveries on the per-row failure surface, or not at all where none exists.
        </p>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground border-b">
                <th className="py-1 pr-3 font-medium">Provider · event</th>
                <th className="py-1 pr-3 font-medium">Canonical URL</th>
                <th className="py-1 pr-3 font-medium">Verification</th>
                <th className="py-1 pr-3 font-medium">Secret env</th>
                <th className="py-1 font-medium">Where it's pasted</th>
              </tr>
            </thead>
            <tbody>
              {WEBHOOK_CONTRACT.map((e) => (
                <tr key={e.path} className="border-b last:border-0 align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    <span className="font-medium">{e.provider}</span>
                    <span className="text-muted-foreground"> · {e.eventKind}</span>
                    {e.compat ? (
                      <Badge variant="outline" className="ml-1">compat → {e.compat.survivorPath}</Badge>
                    ) : null}
                    {e.scheme === "hub-verify-token-only" || e.scheme === "none" ? (
                      <Badge variant="destructive" className="ml-1">payload unverified</Badge>
                    ) : null}
                  </td>
                  <td className="py-1.5 pr-3">
                    <code className="font-mono">{base ? canonicalWebhookUrl(base, e) : e.path}</code>
                    {e.protocolVersion ? (
                      <div className="text-muted-foreground">{e.protocolVersion}</div>
                    ) : null}
                  </td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {e.scheme}
                    {e.verificationHeaders.length > 0 ? (
                      <div className="text-muted-foreground font-mono">{e.verificationHeaders.join(", ")}</div>
                    ) : null}
                  </td>
                  <td className="py-1.5 pr-3 font-mono">
                    {e.secretEnv.length > 0 ? e.secretEnv.join(", ") : "—"}
                  </td>
                  <td className="py-1.5 text-muted-foreground">
                    {e.consoleField}
                    <div>{e.failureVisibility ? `Failures: ${e.failureVisibility}` : "Failures: no repo-side visibility (blind)"}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}


export const dynamic = "force-dynamic"

// `fmtAgo` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to lib/format/dates.ts `agoOrDash` (imported above).

const STATUS_STYLE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  expired: { label: "Expired", variant: "destructive" },
  auth_failed: { label: "Auth failed", variant: "destructive" },
  shape_drift: { label: "Shape drift", variant: "destructive" },
  expiring_soon: { label: "Expiring soon", variant: "secondary" },
  disconnected: { label: "Disconnected", variant: "outline" },
  connected: { label: "Connected", variant: "default" },
  platform_managed: { label: "Platform", variant: "outline" },
}

export default async function SuperadminConnectorsPage() {
  const gate = await requirePlatformCapability("providers")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) {
    return <div className="p-6 text-red-600">Forbidden: platform staff access only</div>
  }

  const [feedRes, summaryRes, invRes] = await Promise.all([
    getConnectorAttentionFeedAction(150),
    getConnectorHealthSummaryAction(),
    getInvocationAnalyticsAction(168),
  ])
  const rows = feedRes.ok ? feedRes.rows : []
  const byStatus = summaryRes.ok ? summaryRes.byStatus : {}
  const lastRunAt = summaryRes.ok ? summaryRes.lastRunAt : null
  const inv = invRes.ok ? invRes.analytics : null

  const count = (k: string) => byStatus[k] ?? 0
  const attentionTotal = count("expired") + count("auth_failed") + count("shape_drift") + count("expiring_soon")

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <PlugZap className="h-6 w-6" /> Connector Connectivity
          </h1>
          <p className="text-sm text-muted-foreground">
            Live api / oauth / mcp connection health across all brokerages. Last scan {agoOrDash(lastRunAt)}.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Activity className="h-4 w-4" /> Connected</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-green-600">{count("connected")}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Clock className="h-4 w-4" /> Expiring soon</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-amber-600">{count("expiring_soon")}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> Needs action</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-red-600">{count("expired") + count("auth_failed") + count("shape_drift")}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Platform-managed</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{count("platform_managed")}</div></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Attention feed ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {!feedRes.ok ? (
            <div className="text-sm text-red-600">Failed to load: {feedRes.error}</div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              {attentionTotal === 0 ? "All connectors healthy — nothing needs attention." : "No attention rows in the latest scan."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b">
                    <th className="py-2 pr-4">Brokerage</th>
                    <th className="py-2 pr-4">Connector</th>
                    <th className="py-2 pr-4">Transport</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">HTTP</th>
                    <th className="py-2 pr-4">Detail</th>
                    <th className="py-2 pr-4">Checked</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const style = STATUS_STYLE[r.status] ?? { label: r.status, variant: "outline" as const }
                    return (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">{r.brokerageName ?? r.brokerageId.slice(0, 8)}</td>
                        <td className="py-2 pr-4 font-medium">{r.provider}</td>
                        <td className="py-2 pr-4 text-muted-foreground">{r.transport}</td>
                        <td className="py-2 pr-4">
                          <Badge variant={style.variant}>{style.label}</Badge>
                          {r.drifted && <Badge variant="outline" className="ml-1">drift</Badge>}
                        </td>
                        <td className="py-2 pr-4">{r.httpStatus ?? "—"}</td>
                        <td className="py-2 pr-4 text-muted-foreground max-w-xs truncate">{r.error ?? "—"}</td>
                        <td className="py-2 pr-4 text-muted-foreground">{agoOrDash(r.checkedAt)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Agentic invocation analytics (audit + learning corpus) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Cpu className="h-4 w-4" /> Agentic invocations
            {inv && <span className="text-xs font-normal text-muted-foreground">last {Math.round(inv.windowHours / 24)}d · {inv.total} calls</span>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!invRes.ok ? (
            <div className="text-sm text-red-600">Failed to load: {invRes.error}</div>
          ) : !inv || inv.total === 0 ? (
            <div className="text-sm text-muted-foreground">No agentic invocations recorded yet.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {Object.entries(inv.byOutcome).map(([k, v]) => (
                  <Badge key={k} variant={k === "error" ? "destructive" : k === "denied" ? "secondary" : "outline"}>
                    {k}: {v}
                  </Badge>
                ))}
              </div>
              <div className="overflow-x-auto">
                <div className="text-xs font-medium text-muted-foreground mb-1">Top capabilities</div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted-foreground border-b">
                      <th className="py-1 pr-4">Capability</th>
                      <th className="py-1 pr-4">Calls</th>
                      <th className="py-1 pr-4">Denied</th>
                      <th className="py-1 pr-4">Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.topCapabilities.map((c) => (
                      <tr key={c.capability} className="border-b last:border-0">
                        <td className="py-1 pr-4 font-medium">{c.capability}</td>
                        <td className="py-1 pr-4">{c.count}</td>
                        <td className="py-1 pr-4 text-amber-700">{c.denied || ""}</td>
                        <td className="py-1 pr-4 text-red-600">{c.errors || ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {inv.recent.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">Recent denials / errors</div>
                  <ul className="text-xs text-muted-foreground space-y-1">
                    {inv.recent.map((r, i) => (
                      <li key={i}>
                        <span className="font-medium">{r.capability}</span> · {r.decision}
                        {r.error ? ` — ${r.error}` : ""} <span className="opacity-60">({agoOrDash(r.createdAt)})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* LAUNCH CHECKLIST — env-gate presence map (server-computed, values never
          serialized), companion to the on-demand go-live probes below */}
      <LaunchChecklistCard checklist={buildLaunchChecklist()} />

      <GoLiveCard />

      {/* FULL-REGISTRY provider posture — every provider the platform manages,
          derived from the code's own vocabularies (DB-only sweep, no vendor calls) */}
      <FullProviderRegistryCard />

      {/* INBOUND WEBHOOK CONTRACT — canonical callback URLs + verification schemes
          (the connection self-heal read surface; lib/providers/webhook-contract.ts) */}
      <WebhookContractCard />

      {/* WHICH CONNECTOR SERVES A CAPABILITY RIGHT NOW — the platform door onto
          /api/agentic-os/resolve-capability (staff-gated; the tenant-facing manifest
          stays vendor-anonymous). */}
      <CapabilityResolverCard />

      {/* Deep-dive drill-downs (real vendor calls, on-demand): Twilio fleet + SendGrid */}
      <TwilioFleetPostureCard />
      <SendgridPostureCard />

      <PlatformReceptionPanel />

      <A2pVerifyCard />
    </div>
  )
}
