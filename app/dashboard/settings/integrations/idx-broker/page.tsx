"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Separator } from "@/components/ui/separator"
import { createClient } from "@/lib/supabase/client"
import type { IdxBrokerCredentialView } from "@/app/actions/settings/integrations"

/** The IDX credential AS THIS BROWSER PAGE MAY SEE IT (wave 159, lane 159A4 — SM-2). The page no longer reads
 *  platform_credentials itself: the server door getIdxBrokerCredentialView checks the session's credential-admin seat and
 *  returns presence bits and the masked partner key only. Both key boxes start EMPTY — empty keeps the stored key, a new
 *  value replaces it — and the stored keys never reach this browser. */
type IDXCred = IdxBrokerCredentialView

interface UsageRow {
  date: string
  alerts_run: number
  properties_matched: number
  emails_sent: number
  /** Sum of property_alert_delivery_log.properties_checked — the denominator behind "Matched". */
  properties_checked: number
  /** Mean idx_response_time_ms over rows where the IDX API was actually called. */
  avg_response_ms: number | null
}

/** A delivery-log row that recorded a provider/delivery error — the failure
 *  half of the ledger the alert engine writes on every run. */
interface FailureRow {
  id: string
  created_at: string
  alert_id: string | null
  contact_id: string | null
  batch_id: string | null
  run_triggered_by: string | null
  channels_used: string[] | null
  error_message: string
}

const DEFAULT_DEFAULTS = {
  frequency: "daily",
  max_results: "10",
  include_coming_soon: true,
  include_price_reductions: true,
  price_reduction_min_percent: "2",
  delivery_channels: ["email", "in_app"] as string[],
}

export default function IDXBrokerSettingsPage() {
  const supabase = createClient()

  const [role, setRole]           = useState<string | null>(null)
  const [brokerageId, setBrokerageId] = useState<string | null>(null)
  const [cred, setCred]           = useState<IDXCred | null>(null)
  const [apiKey, setApiKey]       = useState("")
  const [partnerKey, setPartnerKey] = useState("")
  const [accountLabel, setAccountLabel] = useState("")
  const [saving, setSaving]       = useState(false)
  const [testing, setTesting]     = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)

  const [defaults, setDefaults]   = useState(DEFAULT_DEFAULTS)
  const [savingDefaults, setSavingDefaults] = useState(false)

  const [usage, setUsage]         = useState<{ activeAlerts: number; todayApiCalls: number; monthSent: number; rows: UsageRow[]; failures: FailureRow[] } | null>(null)
  const [loadingUsage, setLoadingUsage] = useState(false)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // Get role + brokerage_id from users table
      const { data: profile } = await supabase
        .from("users")
        .select("user_type, brokerage_id")
        .eq("id", user.id)
        .maybeSingle()

      setRole(profile?.user_type ?? null)
      setBrokerageId(profile?.brokerage_id ?? null)

      if (!profile?.brokerage_id) return

      // Load the existing connection through the SERVER door — never a browser read of the credential row.
      await loadCred()

      // Load global settings defaults
      const { data: gs } = await supabase
        .from("global_settings")
        .select("additional_settings")
        .eq("brokerage_id", profile.brokerage_id)
        .maybeSingle()

      if (gs?.additional_settings?.idx_alert_defaults) {
        setDefaults({ ...DEFAULT_DEFAULTS, ...gs.additional_settings.idx_alert_defaults })
      }

      loadUsage(profile.brokerage_id)
    }
    init()
  }, [])

  /** The connection as the server door returns it: presence bits and the masked partner key. The key boxes are cleared —
   *  what the person typed has been saved or abandoned, and the stored keys are never put back into them. */
  const loadCred = async () => {
    const { getIdxBrokerCredentialView } = await import("@/app/actions/settings/integrations")
    const res = await getIdxBrokerCredentialView()
    if (!res.ok) {
      setTestResult({ ok: false, message: `The IDX Broker connection could not be loaded: ${res.error}` })
      return
    }
    setCred(res.view)
    setApiKey("")
    setPartnerKey("")
    setAccountLabel(res.view?.account_name ?? "")
  }

  const loadUsage = async (bid: string) => {
    setLoadingUsage(true)
    const { count: activeAlerts } = await supabase
      .from("property_alerts")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", bid)
      .eq("is_active", true)

    const today = new Date().toISOString().slice(0, 10)
    const { count: todayApiCalls } = await supabase
      .from("property_alert_delivery_log")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", bid)
      .eq("idx_api_called", true)
      .gte("created_at", `${today}T00:00:00Z`)

    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0,0,0,0)
    const { data: monthRows } = await supabase
      .from("property_alert_delivery_log")
      .select("properties_sent")
      .eq("brokerage_id", bid)
      .gte("created_at", monthStart.toISOString())

    const monthSent = (monthRows ?? []).reduce((s: number, r: any) => s + (r.properties_sent ?? 0), 0)

    // 7-day rows — the full delivery ledger the alert engine writes: how many
    // properties each run CHECKED (the denominator behind "Matched"), how the
    // IDX API responded (idx_response_time_ms), which channels carried the
    // delivery, what triggered the run, and — for failures — the error plus
    // the alert/contact/batch it belongs to. The card's own footer has always
    // said "if you see API errors in the delivery log"; this read is what makes
    // those errors visible anywhere.
    const sevenDaysAgo = new Date(); sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
    const { data: logRows, error: logError } = await supabase
      .from("property_alert_delivery_log")
      .select("id, created_at, properties_checked, properties_matched, properties_sent, idx_api_called, idx_response_time_ms, channels_used, run_triggered_by, alert_id, contact_id, batch_id, error_message")
      .eq("brokerage_id", bid)
      .gte("created_at", sevenDaysAgo.toISOString())
      .order("created_at", { ascending: false })
    // supabase-js RESOLVES a refused read — surface it instead of "no activity".
    if (logError) console.error("[idx-broker] delivery log read failed:", logError.message)

    const dayMap = new Map<string, UsageRow & { _responseTimes: number[] }>()
    const failures: FailureRow[] = []
    for (const row of logRows ?? []) {
      const d = row.created_at.slice(0, 10)
      const existing = dayMap.get(d) ?? {
        date: d, alerts_run: 0, properties_matched: 0, emails_sent: 0,
        properties_checked: 0, avg_response_ms: null, _responseTimes: [] as number[],
      }
      existing.alerts_run++
      existing.properties_matched += row.properties_matched ?? 0
      existing.emails_sent        += row.properties_sent    ?? 0
      existing.properties_checked += row.properties_checked ?? 0
      if (row.idx_api_called && typeof row.idx_response_time_ms === "number") {
        existing._responseTimes.push(row.idx_response_time_ms)
      }
      dayMap.set(d, existing)
      if (row.error_message) {
        failures.push({
          id: row.id,
          created_at: row.created_at,
          alert_id: row.alert_id ?? null,
          contact_id: row.contact_id ?? null,
          batch_id: row.batch_id ?? null,
          run_triggered_by: row.run_triggered_by ?? null,
          channels_used: Array.isArray(row.channels_used) ? row.channels_used : null,
          error_message: row.error_message,
        })
      }
    }

    setUsage({
      activeAlerts:  activeAlerts ?? 0,
      todayApiCalls: todayApiCalls ?? 0,
      monthSent,
      rows: Array.from(dayMap.values()).map(({ _responseTimes, ...row }) => ({
        ...row,
        avg_response_ms: _responseTimes.length > 0
          ? Math.round(_responseTimes.reduce((a, b) => a + b, 0) / _responseTimes.length)
          : null,
      })),
      failures: failures.slice(0, 10),
    })
    setLoadingUsage(false)
  }

  const handleSave = async () => {
    if (!brokerageId) return
    setSaving(true)
    // Only a NEW partner key is sent; an empty box keeps the stored one (upsertPlatformCredential merges a given config onto
    // the stored row and leaves it alone when none is given).
    const config = partnerKey ? { partner_key: partnerKey } : undefined

    // The save's refusal is READ (lane 87E, swallowed-refusal census). It used to
    // be dropped, so a refused credential (RLS, a CHECK, the pass-10 unique) left
    // the page looking saved while the alert engine kept reading nothing.
    // Wave 140H — the key is written by the SERVER action (encrypt-on-write through
    // lib/security/secret-crypto.ts, owner-keyed update-or-insert on the same (owner_type, owner_id,
    // platform) identity). A browser client has no encryption key and must never write a credential
    // column in plaintext; the tenant comes from the action's session, never from this page.
    const { upsertPlatformCredential } = await import("@/app/actions/settings/integrations")
    const saved = await upsertPlatformCredential({ platform: "idxbroker", scope: "brokerage", ...(apiKey ? { api_key: apiKey } : {}), account_name: accountLabel || "IDX Broker", ...(config ? { config } : {}) })
    setSaving(false)
    setTestResult(saved.success ? null : { ok: false, message: `The IDX Broker credential was not saved: ${saved.error ?? "refused"}` })
    if (saved.success) await loadCred()
  }

  const handleTest = async () => {
    if (!brokerageId) return
    setTesting(true)
    setTestResult(null)
    const { testIdxConnection } = await import("@/app/actions/property-alerts/alert-actions")
    const res = await testIdxConnection(brokerageId)
    setTestResult({
      ok: res.success,
      message: res.success
        ? `Connected. ${res.resultCount ?? 0} test results returned.`
        : res.error ?? "Connection failed",
    })
    setTesting(false)
  }

  const handleDisconnect = async () => {
    if (!brokerageId || !confirm("Disconnect IDX Broker? All active alerts will be paused.")) return
    setDisconnecting(true)
    // Both halves of the disconnect READ their refusal (lane 87E). The dialog
    // promises the feed is off AND the alerts are paused; either one refused used
    // to clear the form as if both had happened.
    const { error: deactivateError } = await supabase
      .from("platform_credentials")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("brokerage_id", brokerageId)
      .eq("platform", "idxbroker")
    if (deactivateError) {
      setDisconnecting(false)
      setTestResult({ ok: false, message: `IDX Broker was not disconnected: ${deactivateError.message}` })
      return
    }

    // Pause all brokerage alerts.
    //
    // paused_by is an ACTOR CLASS (agent | buyer | system) — it previously got
    // 'admin_disconnect', an EVENT name, which the CHECK rejects. Because this
    // is one bulk UPDATE, that rejection took the whole statement with it: the
    // confirm dialog promised "All active alerts will be paused" and not one
    // alert was ever paused. The actor is the system (a cascade of losing the
    // feed, not a per-alert human decision); the event moves to paused_reason.
    //
    // Scoped to is_active=true so the cascade only touches LIVE alerts. The
    // inactive rows are the conversation-criteria proposals awaiting approval,
    // and paused_reason is where their [VOICE_PROPOSAL]/[TEXT_PROPOSAL] evidence
    // lives — overwriting it would drop them off the approval rail.
    const { error: pauseError } = await supabase
      .from("property_alerts")
      .update({
        is_active: false,
        paused_by: "system",
        paused_reason: "IDX Broker integration disconnected",
        updated_at: new Date().toISOString(),
      })
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)

    setDisconnecting(false)
    setCred(null)
    setApiKey("")
    if (pauseError) {
      setTestResult({ ok: false, message: `Disconnected, but the brokerage's live alerts were NOT paused: ${pauseError.message}` })
    }
  }

  const handleSaveDefaults = async () => {
    if (!brokerageId) return
    setSavingDefaults(true)
    const { data: gs } = await supabase
      .from("global_settings")
      .select("id, additional_settings")
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    const merged = { ...(gs?.additional_settings ?? {}), idx_alert_defaults: defaults }
    if (gs?.id) {
      const { error: defaultsError } = await supabase.from("global_settings").update({ additional_settings: merged }).eq("id", gs.id)
      if (defaultsError) setTestResult({ ok: false, message: `Alert defaults were not saved: ${defaultsError.message}` })
    }
    setSavingDefaults(false)
  }

  const toggleDefaultChannel = (ch: string) => {
    setDefaults(prev => ({
      ...prev,
      delivery_channels: prev.delivery_channels.includes(ch)
        ? prev.delivery_channels.filter(c => c !== ch)
        : [...prev.delivery_channels, ch],
    }))
  }

  // Role gate (presentation only — reads users.user_type).
  // 'superadmin' removed: dead as users.user_type (0 live rows); broker_owner
  // added — storable seat that owns the brokerage.
  const canManage = role && ["admin", "broker", "broker_owner"].includes(role)

  if (role && !canManage) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-muted-foreground">
              This setting is managed by your brokerage admin.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">IDX Broker Integration</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Configure IDX Broker for property alert searches across your brokerage.</p>
      </div>

      {/* Connection card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Connection</CardTitle>
            <Badge variant={cred?.is_active ? "default" : "secondary"}>
              {cred?.is_active ? "Connected" : "Not Connected"}
            </Badge>
          </div>
          <CardDescription>Enter your IDX Broker API credentials.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label>API Key</Label>
            <Input
              type="password"
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              placeholder={cred?.api_key_configured ? "Saved — type a new key to replace it" : "Enter your IDX Broker API key"}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label>Partner Key <span className="text-muted-foreground font-normal">(optional)</span></Label>
            {/* The saved partner key is shown only as its mask (the last four characters); typing replaces it. */}
            <Input
              type="password"
              value={partnerKey}
              onChange={e => setPartnerKey(e.target.value)}
              placeholder={cred?.partner_key_masked ? `${cred.partner_key_masked} — type a new key to replace it` : "Enter your partner key"}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label>Account Label</Label>
            <Input
              value={accountLabel}
              onChange={e => setAccountLabel(e.target.value)}
              placeholder="e.g. Main Brokerage IDX"
            />
          </div>

          {testResult && (
            <div className={`rounded-md px-3 py-2 text-sm ${testResult.ok ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
              {testResult.message}
            </div>
          )}

          <div className="flex gap-2">
            <Button onClick={handleSave} disabled={saving || !(apiKey || cred?.api_key_configured)}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button variant="outline" onClick={handleTest} disabled={testing || !(apiKey || cred?.api_key_configured)}>
              {testing ? "Testing…" : "Test Connection"}
            </Button>
            {cred?.is_active && (
              <Button variant="ghost" className="text-destructive ml-auto" onClick={handleDisconnect} disabled={disconnecting}>
                {disconnecting ? "Disconnecting…" : "Disconnect"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Alert engine defaults */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Alert Engine Defaults</CardTitle>
          <CardDescription>Default settings applied when agents create new alerts.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Default Frequency</Label>
              <Select value={defaults.frequency} onValueChange={v => setDefaults(p => ({...p, frequency: v}))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="instant">Every 15 min</SelectItem>
                  <SelectItem value="twice_daily">Twice Daily</SelectItem>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Max Results per Alert</Label>
              <Input type="number" value={defaults.max_results} onChange={e => setDefaults(p => ({...p, max_results: e.target.value}))} className="w-24" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id="d-cs" checked={defaults.include_coming_soon} onCheckedChange={v => setDefaults(p => ({...p, include_coming_soon: !!v}))} />
              <Label htmlFor="d-cs">Include Coming Soon by default</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="d-pr" checked={defaults.include_price_reductions} onCheckedChange={v => setDefaults(p => ({...p, include_price_reductions: !!v}))} />
              <Label htmlFor="d-pr">Include Price Reductions by default</Label>
            </div>
          </div>

          {defaults.include_price_reductions && (
            <div className="space-y-1">
              <Label>Min Price Reduction %</Label>
              <Input type="number" value={defaults.price_reduction_min_percent} onChange={e => setDefaults(p => ({...p, price_reduction_min_percent: e.target.value}))} className="w-24" />
            </div>
          )}

          <div className="space-y-2">
            <Label>Default Delivery Channels</Label>
            {(["email", "sms", "in_app"] as const).map(ch => (
              <div key={ch} className="flex items-center gap-2">
                <Checkbox id={`dc-${ch}`} checked={defaults.delivery_channels.includes(ch)} onCheckedChange={() => toggleDefaultChannel(ch)} />
                <Label htmlFor={`dc-${ch}`} className="capitalize">{ch.replace("_", "-")}</Label>
              </div>
            ))}
          </div>

          <Button onClick={handleSaveDefaults} disabled={savingDefaults} size="sm">
            {savingDefaults ? "Saving…" : "Save Defaults"}
          </Button>
        </CardContent>
      </Card>

      {/* Usage stats */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Usage</CardTitle>
          <CardDescription>Read-only. Based on delivery log data.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loadingUsage ? (
            <div className="h-16 bg-muted/40 rounded animate-pulse" />
          ) : usage ? (
            <>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { label: "Active Alerts",     value: usage.activeAlerts },
                  { label: "Today's API Calls",  value: usage.todayApiCalls },
                  { label: "This Month Sent",    value: usage.monthSent },
                ].map(({ label, value }) => (
                  <div key={label} className="border rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold tabular-nums">{value}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
                  </div>
                ))}
              </div>

              <Separator />

              <div>
                <p className="text-sm font-medium mb-2">7-Day Activity</p>
                {usage.rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No activity in the last 7 days.</p>
                ) : (
                  <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground border-b">
                        <th className="py-1.5 pr-4">Date</th>
                        <th className="py-1.5 pr-4">Alerts Run</th>
                        <th className="py-1.5 pr-4">Checked</th>
                        <th className="py-1.5 pr-4">Matched</th>
                        <th className="py-1.5 pr-4">Emails Sent</th>
                        <th className="py-1.5">Avg IDX Response</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usage.rows.map(row => (
                        <tr key={row.date} className="border-b last:border-0">
                          <td className="py-1.5 pr-4 font-mono text-xs">{row.date}</td>
                          <td className="py-1.5 pr-4">{row.alerts_run}</td>
                          <td className="py-1.5 pr-4">{row.properties_checked}</td>
                          <td className="py-1.5 pr-4">{row.properties_matched}</td>
                          <td className="py-1.5 pr-4">{row.emails_sent}</td>
                          <td className="py-1.5">{row.avg_response_ms != null ? `${row.avg_response_ms}ms` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>

              {/* The delivery log's ERRORS — the rows the footer note has always
                  pointed at. Each failure names its alert, contact and batch so
                  a support conversation can cite the exact run. */}
              {usage.failures.length > 0 && (
                <div>
                  <p className="text-sm font-medium mb-2">Recent delivery errors</p>
                  <ul className="space-y-2">
                    {usage.failures.map(f => (
                      <li key={f.id} className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
                        <p className="text-destructive">{f.error_message}</p>
                        <p className="text-muted-foreground mt-0.5 font-mono">
                          {new Date(f.created_at).toLocaleString()}
                          {f.run_triggered_by ? ` · via ${f.run_triggered_by}` : ""}
                          {f.channels_used?.length ? ` · channels ${f.channels_used.join(", ")}` : ""}
                          {f.alert_id ? ` · alert ${f.alert_id.slice(0, 8)}` : ""}
                          {f.contact_id ? ` · contact ${f.contact_id.slice(0, 8)}` : ""}
                          {f.batch_id ? ` · batch ${f.batch_id.slice(0, 8)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-md bg-muted/40 border px-3 py-2 text-xs text-muted-foreground">
                IDX Broker rate limits vary by tier. Contact IDX Broker support if you see API errors above.
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
