/**
 * THE ONE bucketing of a title company's files (wave 159 round QZ, lane R5) — PURE, no I/O.
 *
 * The title dashboard stated one fact four ways from three sources: the KPI tiles counted an UNSCOPED `transactions`
 * read (every deal the seat's row security let it see: "16 Total Orders"), the Operations Overview and the banner each
 * ran their own client-side `title_orders` read keyed on the vendor and DISCARDED its error ("0 Clear · 0 In Progress ·
 * 0 Issues", "All orders on track — no pending issues" beside "1 Pending"), and 4 of the 16 fell in no bucket at all.
 *
 * Now the page reads ONE set — the transactions this title vendor is assigned to (vendor_assignments, the rule
 * lib/kernel/portal-auth.ts requireTitleVendorActor holds for each file) — and every widget is drawn from these buckets.
 * Each file lands in EXACTLY ONE bucket, so the buckets always sum to the total.
 */
// The buckets live in THIS module (beside the panel that draws them) rather than a file of their own: the app import
// graph's union budget (scripts/proxy-graph-budget-guard.ts APP_UNION_GRAPH_BUDGET) stood at exactly its cap.
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Clock, CheckCircle, AlertTriangle, Calendar, Hourglass, BadgeCheck, Archive } from "lucide-react"
import { TRANSACTION_STATUSES_TERMINAL } from "@/lib/transactions/transaction-status"
import { titleVendorTransactionIds } from "@/lib/kernel/lender-linkage"

export type TitleFileBucket = "issue" | "pending" | "ready" | "in_progress" | "closed" | "inactive"

export interface TitleFileFacts {
  /** transactions.status */
  status: string | null | undefined
  /** a title order on this file stands at issue / exception (title_orders.status) */
  hasTitleIssue?: boolean
}

export interface TitleFileBuckets {
  total: number
  issue: number
  pending: number
  ready: number
  inProgress: number
  closed: number
  inactive: number
}

/** Title-order statuses that mean the title is NOT clear (the same pair the dashboard banner always looked for). */
export const TITLE_ORDER_ISSUE_STATUSES: readonly string[] = ["issue", "exception"]

/** The one bucket a file falls in. Terminal first (a closed deal's old title issue is history), then the open states. */
export function titleFileBucket(f: TitleFileFacts): TitleFileBucket {
  const s = String(f.status ?? "")
  if (s === "closed" || s === "funded") return "closed"
  if ((TRANSACTION_STATUSES_TERMINAL as readonly string[]).includes(s)) return "inactive"
  if (f.hasTitleIssue) return "issue"
  if (s === "pending") return "pending"
  if (s === "clear_to_close") return "ready"
  return "in_progress"
}

export function titleFileBuckets(files: readonly TitleFileFacts[]): TitleFileBuckets {
  const b: TitleFileBuckets = { total: files.length, issue: 0, pending: 0, ready: 0, inProgress: 0, closed: 0, inactive: 0 }
  for (const f of files) {
    const k = titleFileBucket(f)
    if (k === "in_progress") b.inProgress++
    else b[k]++
  }
  return b
}

/** Files still being worked — every bucket that is not closed or inactive. */
/** @proofSeam scripts/wave159-sf-guard.ts drives it on fixture files; production caller: TitleOperationsPanel (this file). */
export const openFileCount = (b: TitleFileBuckets) => b.issue + b.pending + b.ready + b.inProgress

/**
 * THE files that need the title company's action, and WHAT each needs (wave 159 round QZ, lane TG). The sidebar's red
 * "Title Orders" badge counted every file assigned to the company, the closed one included ("5"), while the page said
 * "4 open" and "2 need action"; and a pending file was tagged "Action" with no reason. A file needs action when its title
 * order stands at issue or exception, or the deal is pending (contingencies clearing) — the two buckets the banner above
 * the page asks the company to act on. The badge (app/api/dashboard/badge-counts/route.ts), the Active Files tags and the
 * "N need action" count all ask these two functions.
 */
const TITLE_NEEDED_ACTION: Partial<Record<TitleFileBucket, string>> = {
  issue: "Resolve the title issue",
  pending: "Confirm the title work",
}

export function titleNeededAction(f: TitleFileFacts): string | null {
  return TITLE_NEEDED_ACTION[titleFileBucket(f)] ?? null
}

export function titleFileNeedsAction(f: TitleFileFacts): boolean {
  return titleNeededAction(f) !== null
}

/** One file on the title company's desk, as THE ONE read below returns it. */
export interface TitleDeskFile {
  id: string
  property_address: string | null
  status: string | null
  close_date: string | null
  client_name: string | null
  transaction_type: string | null
  /** a title order on this file stands at issue / exception */
  hasTitleIssue: boolean
}

export type TitleDesk =
  | { ok: true; files: TitleDeskFile[]; /** false when the title_orders read was refused — no issue can be ruled out */ issuesChecked: boolean }
  | { ok: false; error: string }

/**
 * THE ONE read of a title company's desk (wave 159 round QZ, lane TG — lifted out of app/title/dashboard/page.tsx so the
 * sidebar badge counts the SAME files the page lists): the transactions this title vendor is ASSIGNED to in its own tenant
 * (lib/kernel/lender-linkage.ts titleVendorTransactionIds — vendor_assignments, the rule requireTitleVendorActor holds for
 * each file), each flagged when a title order on it stands at issue or exception. Every error is READ (§3): a refused
 * assignment or transaction read is `ok: false`; a refused title-order read keeps the files and says `issuesChecked: false`,
 * so nobody is told "no issue" by a check that never ran. The caller passes its own session client and the vendor and
 * tenant from the session's title seat (lib/kernel/portal-auth.ts resolveTitleVendorActor) — never a parameter.
 */
export async function readTitleDesk(client: any, vendorId: string, brokerageId: string): Promise<TitleDesk> {
  const own = await titleVendorTransactionIds(client, vendorId, brokerageId)
  if (!own.ok) return { ok: false, error: own.error }
  if (own.ids.length === 0) return { ok: true, files: [], issuesChecked: true }
  const { data, error } = await client
    .from("transactions")
    .select("id, property_address, status, close_date, client_name, transaction_type:deal_type")
    .in("id", own.ids)
    .order("close_date", { ascending: true })
    .limit(200)
  if (error) return { ok: false, error: `transactions read refused: ${error.message}` }
  const rows = (data ?? []) as Array<Omit<TitleDeskFile, "hasTitleIssue">>
  const issueFiles = new Set<string>()
  let issuesChecked = true
  if (rows.length > 0) {
    const { data: orders, error: ordersError } = await client
      .from("title_orders")
      .select("transaction_id, status")
      .eq("vendor_id", vendorId)
      .eq("brokerage_id", brokerageId)
      .in("transaction_id", rows.map((t) => t.id))
    if (ordersError) {
      issuesChecked = false
      console.error("[title desk] title orders unreadable:", ordersError.message)
    } else {
      for (const o of (orders ?? []) as Array<{ transaction_id: string | null; status: string | null }>) {
        if (o.transaction_id && TITLE_ORDER_ISSUE_STATUSES.includes(String(o.status ?? ""))) issueFiles.add(o.transaction_id)
      }
    }
  }
  return {
    ok: true,
    issuesChecked,
    files: rows.map((t) => ({
      id: t.id,
      property_address: t.property_address ?? null,
      status: t.status ?? null,
      close_date: t.close_date ?? null,
      client_name: t.client_name ?? null,
      transaction_type: t.transaction_type ?? null,
      hasTitleIssue: issueFiles.has(t.id),
    })),
  }
}

const pluralFiles = (n: number) => `${n} ${n === 1 ? "file" : "files"}`

export interface TitleBanner {
  tone: "urgent" | "warning" | "info" | "clear" | "unknown"
  title: string
  detail: string
  cta?: { label: string; href: string }
}

/**
 * The banner over the dashboard, from the SAME buckets as the tiles. It says "on track" only when the title-order check
 * actually ran (`issuesChecked`); an unreadable check is said as such, never as an all-clear.
 */
/**
 * Wave 159 round QZ (lane SF): the alert said "these files" over ONE file and named none. `issueAddresses` /
 * `pendingAddresses` (the addresses of the files in those buckets, as the page read them) are named in the detail — up to
 * three, then "and N more" — and the noun follows the count.
 */
const namedFiles = (addresses: readonly string[] | undefined): string | null => {
  const list = (addresses ?? []).map((a) => a.trim()).filter(Boolean)
  if (list.length === 0) return null
  const shown = list.slice(0, 3).join("; ")
  return list.length > 3 ? `${shown} and ${list.length - 3} more` : shown
}

export function titleBanner(
  b: TitleFileBuckets,
  opts: { issuesChecked: boolean; closingSoon: number; issueAddresses?: readonly string[]; pendingAddresses?: readonly string[] },
): TitleBanner {
  if (b.issue > 0) {
    const where = namedFiles(opts.issueAddresses)
    const subject = b.issue === 1 ? "The title order on this file" : "A title order on each of these files"
    return { tone: "urgent", title: `${pluralFiles(b.issue)} with a title issue`, detail: `${subject} stands at issue or exception${where ? `: ${where}` : ""}.`, cta: { label: "Resolve now", href: "/title/orders" } }
  }
  if (!opts.issuesChecked) {
    return { tone: "unknown", title: "Title issues could not be checked", detail: "Your title orders did not load, so this is not an all-clear. Refresh in a moment.", cta: { label: "Open title orders", href: "/title/orders" } }
  }
  if (b.pending > 0) {
    const where = namedFiles(opts.pendingAddresses)
    const detail = b.pending === 1
      ? `Contingencies are clearing on this file${where ? ` (${where})` : ""} — confirm the title work it still needs.`
      : `Contingencies are clearing on these files${where ? ` (${where})` : ""} — confirm the title work each one still needs.`
    return { tone: "warning", title: `${pluralFiles(b.pending)} pending`, detail, cta: { label: "Open documents", href: "/title/documents" } }
  }
  if (opts.closingSoon > 0) {
    return { tone: "info", title: `${opts.closingSoon} ${opts.closingSoon === 1 ? "closing" : "closings"} in the next 14 days`, detail: "Confirm the closing appointment and the settlement figures.", cta: { label: "View schedule", href: "/title/closing" } }
  }
  const open = openFileCount(b)
  if (open === 0) {
    return { tone: "clear", title: "No open files", detail: b.closed > 0 ? `${pluralFiles(b.closed)} closed.` : "Nothing is being worked right now." }
  }
  return { tone: "clear", title: `All ${pluralFiles(open)} on track`, detail: "No title issue and nothing pending." }
}

// Operations Overview. It ran its own client-side `title_orders` read, discarded the error, and printed "0 Clear · 0 In
// Progress · 0 Issues · Clear Rate 0%" beside tiles that counted 16 orders from another table. It now draws the SAME
// buckets as the tiles above it (titleFileBuckets above): every file in exactly one row, the rows summing to the total.
// The "clear rate" is gone — it divided clear by clear + issue over a table the tiles never read.

export function TitleOperationsPanel({ buckets, closingSoon }: { buckets: TitleFileBuckets; closingSoon: number }) {
  const rows = [
    { key: "issue", label: "Title issue", value: buckets.issue, icon: AlertTriangle, tone: "text-red-600" },
    { key: "pending", label: "Pending", value: buckets.pending, icon: Hourglass, tone: "text-yellow-700" },
    { key: "ready", label: "Clear to close", value: buckets.ready, icon: BadgeCheck, tone: "text-green-700" },
    { key: "in_progress", label: "In progress", value: buckets.inProgress, icon: Clock, tone: "text-blue-600" },
    { key: "closed", label: "Closed", value: buckets.closed, icon: CheckCircle, tone: "text-green-700" },
    { key: "inactive", label: "Lost or archived", value: buckets.inactive, icon: Archive, tone: "text-muted-foreground" },
  ]
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Operations overview</CardTitle>
        <CardDescription>
          {buckets.total} {buckets.total === 1 ? "file" : "files"} assigned to you · {openFileCount(buckets)} open
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <ul className="space-y-1" aria-label="Files by status">
          {rows.map((r) => (
            <li key={r.key} data-bucket={r.key} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <r.icon className={`h-4 w-4 ${r.tone}`} aria-hidden="true" />
                {r.label}
              </span>
              <span className="font-semibold tabular-nums">{r.value}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t pt-2 text-sm">
          <span className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Closing in 14 days
          </span>
          <Badge variant={closingSoon > 0 ? "default" : "secondary"}>{closingSoon}</Badge>
        </div>
      </CardContent>
    </Card>
  )
}
