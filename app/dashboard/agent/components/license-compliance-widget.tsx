"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ShieldCheck, ShieldAlert, AlertTriangle, ExternalLink, Loader2 } from "lucide-react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"

interface Props {
  agentId: string
}

interface ComplianceRow {
  label: string
  expiry: string | null
  reference?: string | null
  /** What to say when there is no expiry date on file (default "Not on file"). */
  missingLabel?: string
  /** Where to fix a missing row (one link, in place of a second "Next:" elsewhere on the page). */
  fixHref?: string
  fixLabel?: string
}

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null
  const ms = new Date(dateStr).getTime() - Date.now()
  return Math.floor(ms / (1000 * 60 * 60 * 24))
}

function rowVariant(days: number | null, missingLabel = "Not on file"): {
  variant: "ok" | "warn" | "alert" | "missing"
  className: string
  label: string
} {
  if (days == null) return { variant: "missing", className: "text-muted-foreground", label: missingLabel }
  if (days < 0) return { variant: "alert", className: "text-red-700", label: `Expired ${Math.abs(days)}d ago` }
  if (days <= 30) return { variant: "alert", className: "text-red-700", label: `Expires in ${days}d` }
  if (days <= 90) return { variant: "warn", className: "text-amber-700", label: `Expires in ${days}d` }
  return { variant: "ok", className: "text-emerald-700", label: `${days}d until renewal` }
}

const LICENSE_HREF = "/dashboard/onboarding/license"

/**
 * WAVE 159 (lane FB): ONE license state. The widget fell back to agents.license_number when no agent_licenses row existed, so
 * it showed "License #SL-000004" with a "Not on file" badge while the setup card said "Next: Add your real-estate license" —
 * three answers to one question. "On file" now means exactly what the setup detector and the signature gate read
 * (lib/onboarding/setup-readiness.ts: an agent_licenses row carrying a license_number). With none, one row says "Not on file"
 * with no reference number beside it, and links to where it is added.
 */
export function licenseRows(
  licenses: Array<{ license_type?: string | null; license_state?: string | null; license_number?: string | null; expiration_date?: string | null; eo_carrier?: string | null; eo_expiration_date?: string | null }> | null | undefined,
): ComplianceRow[] {
  const onFile = (licenses ?? []).filter((l) => !!l.license_number)
  const collected: ComplianceRow[] = []
  if (onFile.length === 0) {
    collected.push({ label: "Real-estate license", expiry: null, missingLabel: "Not on file", fixHref: LICENSE_HREF, fixLabel: "Add your license" })
  }
  for (const l of onFile) {
    collected.push({
      label: `${(l.license_type ?? "License").toString()} (${l.license_state ?? "—"})`,
      expiry: l.expiration_date ?? null,
      reference: l.license_number,
      missingLabel: "No expiry date on file",
    })
    if (l.eo_expiration_date) {
      collected.push({ label: `E&O Insurance${l.eo_carrier ? ` — ${l.eo_carrier}` : ""}`, expiry: l.eo_expiration_date })
    }
  }
  // Ethics training has no schema yet — shown so the agent sees what is not tracked here, never as a confirmed gap.
  collected.push({ label: "NAR Ethics Training (3-year cycle)", expiry: null, missingLabel: "Not tracked here yet" })
  return collected
}

export function LicenseComplianceWidget({ agentId }: Props) {
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<ComplianceRow[]>([])
  const [readError, setReadError] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const supabase = createClient()
        const { data: licenses, error } = await supabase
          .from("agent_licenses")
          .select("license_type, license_state, license_number, expiration_date, eo_carrier:eo_insurance_carrier, eo_expiration_date")
          .eq("agent_id", agentId)
          .order("expiration_date", { ascending: true })
          .limit(5)
        // A refused read is "could not be checked", never "not on file" (CLAUDE.md §3).
        if (error) {
          if (!cancelled) setReadError(true)
          return
        }
        if (!cancelled) setRows(licenseRows(licenses as any))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [agentId])

  const anyAlert = rows.some((r) => {
    const d = daysUntil(r.expiry)
    return d != null && d <= 30
  })
  const anyWarn = rows.some((r) => {
    const d = daysUntil(r.expiry)
    return d != null && d > 30 && d <= 90
  })

  return (
    <Card className="gap-2 py-4">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {anyAlert ? (
              <ShieldAlert className="h-4 w-4 text-red-600" />
            ) : anyWarn ? (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            )}
            License &amp; Compliance
          </span>
          <Button asChild size="sm" variant="ghost" className="h-7 gap-1 text-xs">
            <Link href="/dashboard/onboarding/license">
              Manage
              <ExternalLink className="h-3 w-3" />
            </Link>
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking…
          </div>
        ) : readError ? (
          <p role="status" className="text-sm text-muted-foreground">Your license records could not be checked just now.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r, i) => {
              const days = daysUntil(r.expiry)
              const variant = rowVariant(days, r.missingLabel)
              return (
                // The requirement's name wraps instead of ending in "…" (wave 159 round QZ, fix lane FQ1: "NAR Ethics Traini…" at
                // 360 / 390); the status drops under it when the row cannot hold both.
                <li key={i} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{r.label}</p>
                    {r.reference && (
                      <p className="text-xs text-muted-foreground truncate">#{r.reference}</p>
                    )}
                    {r.fixHref && (
                      <Link href={r.fixHref} className="inline-flex min-h-touch items-center text-xs text-primary underline-offset-2 hover:underline">
                        {r.fixLabel ?? "Add it"}
                      </Link>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-xs whitespace-nowrap ${variant.className}`}
                  >
                    {variant.label}
                  </Badge>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
