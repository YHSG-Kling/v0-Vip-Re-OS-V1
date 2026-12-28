"use client"

/**
 * app/crm/components/contacts-analytics-strip.tsx
 *
 * THE READER app/actions/contacts.ts:64-67 RULED HAD TO BE BUILT.
 *
 * That tombstone retired five /api/contacts HTTP twins and then said, of the
 * sixth: "NOT retired: app/api/contacts/analytics/route.ts. It has no duplicate
 * here — no function in this file computes by_type / by_persona / by_status /
 * by_timeline / conversion_rate, and nothing else in the tree does either. Per
 * the orphan doctrine that is a BUILD (give it a reader), not a delete."
 * This is that reader. The route stays the implementation; this only calls it.
 *
 * WHY /crm AND NOT A NEW PAGE — the endpoint answers "what does my book look
 * like", and /crm ("My Contacts (CRM)", app/components/command-palette.tsx:29)
 * is the one surface where a broker or agent reads their book. A separate
 * analytics page would have been a second door onto the same question.
 *
 * WHAT THE NUMBERS ARE, AND ARE NOT — the route computes over the SESSION's
 * tenant (CLAUDE.md §4: never a body, never a param): the whole brokerage for a
 * broker/admin, the caller's own contacts for an agent. It knows nothing about
 * the search box or the type tabs on the page below it, so this strip says so
 * rather than letting a filtered list and an unfiltered total silently disagree.
 *
 * THREE DISTINCT STATES, none of them a lie:
 *   · loading  — skeleton, no numbers at all
 *   · refused  — the reason, and NO numbers (a failed read is not "0 contacts")
 *   · loaded   — the counts, including an honest empty book
 * The response is READ before anything renders: `res.ok`, then the parsed
 * `success` flag, then the payload. Nothing here reports a total it did not
 * receive.
 */

import { useCallback, useEffect, useState } from "react"
import { AlertTriangle, BarChart3, Loader2, RefreshCw } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
// §6 — ONE contact-type vocabulary: the book's "by type" keys are shown with the same label the row chip and the type
// tabs use (lib/contact-types.ts), never the raw key ("Both" beside "Buyer and Seller" was one idea spelled two ways).
import { contactTypeLabel } from "@/lib/contact-types"
// §6 — ONE VOCABULARY. types/contact.ts already declares the exact shape
// /api/contacts/analytics returns, and it sat orphaned for the same reason the
// route did: nothing read either half. Declaring a local twin here would have
// been a second spelling of one payload, and the two would drift the first time
// the route gained a field. Imported, not re-declared.
import type { ContactAnalytics } from "@/types/contact"

/** Breakdown keys are rendered as the route returned them — this strip does not
 *  invent a second spelling of any vocabulary (CLAUDE.md §6), it only softens
 *  the underscores for display. */
function humanize(key: string): string {
  return key.replace(/_/g, " ")
}

// ─── THE CONTACTS READ STATES (wave 159 · round QZ · lane FH) ────────────────────────────────────────────────────────
// Shared by the contact list (app/crm/page.tsx) and this strip, so a refused read says the same plain sentence in both
// places. They live in this module — already on the CRM page's graph — rather than a new one.
//
// A refused read is NOT a count: the list header used to keep printing "0 contacts" under two red failure panels, and both
// panels printed the raw database message ("permission denied for table contacts"). The count line now names the failure,
// and the card says what is true in plain words with a real "Try again" button.

/** PURE — the line under the H1: a count only when the read SUCCEEDED. */
export function contactsCountLabel(s: { loading: boolean; error: string | null; count: number }): string {
  if (s.loading) return "Loading…"
  if (s.error) return "Couldn't load contacts"
  return `${s.count} contact${s.count !== 1 ? "s" : ""}`
}

/** The failure card: what failed, that nothing changed, and one real button. The raw reason is never shown. */
export function ContactsReadFailure({ title, onRetry, retrying = false }: { title: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <Alert variant="destructive" data-read-failure="contacts">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      <AlertDescription>
        <p>Nothing has been changed. Try again, or tell your broker if it keeps happening.</p>
        <Button size="sm" variant="outline" className="mt-2 min-h-touch sm:min-h-0" onClick={onRetry} disabled={retrying}>
          {retrying ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  )
}

function Breakdown({ label, counts, labelFor = humanize }: { label: string; counts: Record<string, number>; labelFor?: (key: string) => string }) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1])
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">Not recorded on any contact yet</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {entries.map(([key, n]) => (
            <Badge key={key} variant="secondary" className={`text-[11px] font-normal ${labelFor === humanize ? "capitalize" : ""}`}>
              {labelFor(key)} · {n}
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}

/** PURE — the line under "Book at a glance": WHOSE totals these are, in words (wave 159 round QZ, lane SC — it read "counted
 *  server-side — brokerage-wide for a broker or admin, your own contacts as an agent", implementation wording that left the
 *  reader to work out which applied). The scope comes from the route, which decides it from the SESSION. */
function bookScopeLine(scope: "own" | "brokerage" | undefined | null): string {
  if (scope === "own") return "Totals for your own contacts. Search and tabs below don't change them."
  if (scope === "brokerage") return "Totals for every contact in your brokerage. Search and tabs below don't change them."
  return "Search and tabs below don't change these totals."
}

/** `onRefresh` — the page's own list reload, run with the book's: ONE refresh control for the screen (wave 159 round QZ,
 *  lane FQ4 — the CRM header carried a second "Refresh" beside this one). */
export function ContactsAnalyticsStrip({ onRefresh }: { onRefresh?: () => void } = {}) {
  const [analytics, setAnalytics] = useState<ContactAnalytics | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // Phones show the headline figures first and keep the four breakdowns behind one button, so the first contact is on the
  // first screen (wave 159 round QZ pass 12, lane AC); from 640px they are always open.
  const [showBreakdown, setShowBreakdown] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/contacts/analytics", { cache: "no-store" })
      // EVERY ARM OF THE RESPONSE IS READ. A 401/403/500 carries a JSON body
      // with the reason on this route; showing the strip's numbers over an
      // unread response is the defect this repo has shipped before.
      const payload = await res.json().catch(() => null)
      if (!res.ok || !payload?.success || !payload?.analytics) {
        setAnalytics(null)
        // The reason is kept for the console, not shown: it is the database's own words, not the agent's.
        const reason = (payload && typeof payload.error === "string" && payload.error) || `HTTP ${res.status}`
        console.warn("[contacts-analytics] book read refused:", reason)
        setError(reason)
        return
      }
      setAnalytics(payload.analytics as ContactAnalytics)
    } catch (err: unknown) {
      setAnalytics(null)
      setError(err instanceof Error ? err.message : "Your book could not be read.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4" />
              Book at a glance
            </CardTitle>
            {/* No totals, no sentence about totals: under a refused read the line named totals that were not there. */}
            {!error && (
              <CardDescription className="text-xs" data-book-scope={analytics?.scope ?? "unknown"}>
                {bookScopeLine(analytics?.scope)}
              </CardDescription>
            )}
          </div>
          <Button variant="ghost" size="sm" className="min-h-touch sm:min-h-0" onClick={() => { void load(); onRefresh?.() }} disabled={loading}>
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span className="sr-only">{onRefresh ? "Refresh your contacts and book analytics" : "Refresh book analytics"}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Counting your book…</p>
        ) : error ? (
          <ContactsReadFailure title="We couldn't count your book just now." onRetry={() => void load()} retrying={loading} />
        ) : !analytics ? null : analytics.total === 0 ? (
          <p className="text-sm text-muted-foreground">
            No contacts yet. Your totals appear here once you add your first contact.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <p className="text-2xl font-semibold tabular-nums">{analytics.total}</p>
                <p className="text-xs text-muted-foreground">Contacts</p>
              </div>
              <div>
                <p className="text-2xl font-semibold tabular-nums">
                  {analytics.conversion_rate.toFixed(1)}%
                </p>
                <p className="text-xs text-muted-foreground">Qualified or beyond</p>
              </div>
              <div data-with-login>
                <p className="text-2xl font-semibold tabular-nums">{analytics.with_login ?? "—"}</p>
                <p className="text-xs text-muted-foreground">
                  {analytics.with_login == null ? "Portal logins couldn't be counted just now" : "With a portal login"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              // h-auto + whitespace-normal (pass 12 rescore): the Button's own nowrap ran this label past the card and both screen
              // edges at 360 / 390 ("ow the breakdown by type, status, persona and timeli"; main scrolled sideways 379 > 360).
              className="min-h-touch h-auto w-full justify-center whitespace-normal py-2 text-center sm:hidden"
              aria-expanded={showBreakdown}
              aria-controls="book-breakdown"
              onClick={() => setShowBreakdown((v) => !v)}
              data-book-breakdown-toggle=""
            >
              {showBreakdown ? "Hide the breakdown" : "Show the breakdown by type, status, persona and timeline"}
            </Button>
            <div id="book-breakdown" className={`${showBreakdown ? "grid" : "hidden"} gap-3 sm:grid sm:grid-cols-2`}>
              <Breakdown label="By type" counts={analytics.by_type} labelFor={contactTypeLabel} />
              <Breakdown label="By status" counts={analytics.by_status} />
              <Breakdown label="By persona" counts={analytics.by_persona} />
              <Breakdown label="By timeline" counts={analytics.by_timeline} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
