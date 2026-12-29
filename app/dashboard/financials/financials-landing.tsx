import Link from "next/link"
import { AlertTriangle, Building2, FileSignature, Handshake, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

/**
 * WHERE /dashboard/financials SENDS A SEAT, WHOSE MONEY IT MAY PRINT, AND WHAT EACH LANDING SHOWS FIRST — wave 159 ·
 * round QZ · lane FG. One module, not three: the app's first-party module union sits at its cap
 * (scripts/wave159-qb-guard.ts QB-CAP), so the router, the two no-figures notices and the books header live together.
 * Server-safe (no "use client"): the server pages CALL resolveFinancialsLanding / ownSplitOf / brokerageBooksState.
 *
 * WHAT WAS WRONG. The page returned "Finishing your account setup — refresh in a moment" whenever the session had no
 * `agents` row, BEFORE it asked the kernel who the seat is (loadFinancialWorkspaceAction). A broker owner has no agents
 * row by design, so the owner of an established brokerage with closed deals got that one grey line on every refresh —
 * a dead end that also told them something untrue about their account. And once the workspace did run, the books
 * roster was spelled `broker || admin` in the kernel, so the same owner read as "personal".
 *
 * THE RULE, decided from the kernel's answer and nothing before it:
 *   · the workspace could not be read       → "unavailable": an honest could-not-load, no figures (fail closed, §4);
 *   · brokerage / system access             → the brokerage's books, /dashboard/financials/brokerage (the existing view);
 *   · team access (a lead, on the FACT)     → the team's books, /dashboard/financials/team (the existing view);
 *   · personal access with no agent record  → "no_agent_record": the one case where there are no earnings to show;
 *   · personal access with an agent record  → the agent's OWN financials.
 * Nothing here computes money. The two destinations re-authorize on their own; this only stops the router lying.
 */

export type FinancialAccessLevel = "personal" | "team" | "brokerage" | "system"

/** The shape loadFinancialWorkspaceAction resolves to (lib/kernel/financial.ts FinancialWorkspace), as far as routing reads it. */
export interface FinancialWorkspaceResultLike {
  success: boolean
  data?: { agentId: string | null; brokerageId: string; accessLevel: FinancialAccessLevel | string } | null
  error?: string
}

export const BROKERAGE_FINANCIALS_HREF = "/dashboard/financials/brokerage"
export const TEAM_FINANCIALS_HREF = "/dashboard/financials/team"

export type FinancialsLanding =
  | { kind: "redirect"; to: typeof BROKERAGE_FINANCIALS_HREF | typeof TEAM_FINANCIALS_HREF }
  | { kind: "unavailable"; reason: string }
  | { kind: "no_agent_record" }
  | { kind: "personal"; agentId: string; brokerageId: string }

/** PURE — the landing for one resolved (or refused) financial workspace. */
export function resolveFinancialsLanding(ws: FinancialWorkspaceResultLike | null | undefined): FinancialsLanding {
  if (!ws || ws.success !== true || !ws.data) {
    return { kind: "unavailable", reason: (ws && ws.error) || "The financial workspace could not be read." }
  }
  const { accessLevel, agentId, brokerageId } = ws.data
  if (accessLevel === "brokerage" || accessLevel === "system") return { kind: "redirect", to: BROKERAGE_FINANCIALS_HREF }
  if (accessLevel === "team") return { kind: "redirect", to: TEAM_FINANCIALS_HREF }
  // An access level this router does not know is not "personal" by default — it is refused (§4, fail closed).
  if (accessLevel !== "personal") return { kind: "unavailable", reason: `Unrecognized financial access level "${String(accessLevel)}".` }
  // The tenant predicate every read below needs. Without it nothing is read, and nothing is shown as $0.
  if (!brokerageId) return { kind: "unavailable", reason: "Your brokerage could not be confirmed." }
  if (!agentId) return { kind: "no_agent_record" }
  return { kind: "personal", agentId, brokerageId }
}

/**
 * THE AGENT'S OWN SPLIT ON A DEAL — never another agent's payout (CLAUDE.md §5: commission amounts are shown to the agent,
 * their own; never another agent's private payout). A deal carries one split PER PARTICIPANT (co-listing, a team member, a
 * referral), and the page used to print `commission_splits[0]` — whichever participant the database returned first. The
 * read now filters the embed to the caller's agent id AND this picks by agent id, so a deal where the caller has no split
 * shows no amount at all rather than somebody else's.
 */
export function ownSplitOf<T extends { agent_id?: string | null }>(splits: readonly T[] | null | undefined, agentId: string | null | undefined): T | null {
  if (!agentId) return null
  for (const s of splits ?? []) if (s && s.agent_id === agentId) return s
  return null
}

// ── the two landings that print no money; both carry the page's h1, so the screen always says where it is ─────────────

/** The financial workspace could not be read. Fail closed: no figures, and never the account-setup line — "we could not
 *  check" is a different fact from "your account is still being set up". */
export function FinancialsUnavailable({ reason }: { reason: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Financials</h1>
      <Card className="border-amber-500/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            We couldn&rsquo;t load your financials
          </CardTitle>
          <CardDescription>
            Nothing is shown rather than figures we could not attribute to you. Reload in a moment; if it keeps
            happening, tell your brokerage admin what it says here: {reason}
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}

/** Personal access with no agent record — the ONE case where there are no earnings to show, said as it is. */
export function NoAgentRecordNotice() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Financials</h1>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            No earnings to show for your account
          </CardTitle>
          <CardDescription>
            This page shows an agent&rsquo;s own commissions, splits and payouts, and your account isn&rsquo;t linked to
            an agent record. If you sell, ask your brokerage admin to add you to the agent roster — your earnings appear
            here once they do. <Link href="/dashboard/help" className="underline underline-offset-2">Ask support</Link>
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}

// ── the brokerage books (/dashboard/financials/brokerage): its header and its empty state ───────────────────────────────
//
// The page said "Brokerage P&L" and never named whose books these were; and a brokerage with no closed deal got a wall of
// "$0" tiles, which reads as "earned nothing" rather than "nothing has closed yet". The header now names the brokerage and
// the scope, and a tenant with no closed transaction gets one intentional empty state with the two next steps instead of
// the tiles (the page's own no-invented-zero rule).

export type BrokerageBooksState = "empty" | "books" | "unknown"

/**
 * PURE — what the books page shows, from the count of the tenant's CLOSED transactions (PIPELINE_COLUMN_STATUSES.closed).
 * Fail closed: a refused or missing count is "unknown" — the page then shows its figures from their own reads and never
 * claims "no closed transactions" it could not check (CLAUDE.md §3: supabase-js resolves refusals).
 */
export function brokerageBooksState(closed: { count: number | null | undefined; error?: unknown }): BrokerageBooksState {
  if (closed.error) return "unknown"
  if (typeof closed.count !== "number" || !Number.isFinite(closed.count)) return "unknown"
  return closed.count === 0 ? "empty" : "books"
}

export const WHOLE_BROKERAGE_SCOPE = "Whole brokerage: company dollar, agent payouts, pending splits"
export const OFFICE_BOOKS_SCOPE = "Your office's books: the expenses you keep and their rollup"
export const UNCONFIRMED_BOOKS_SCOPE = "Which books you keep could not be confirmed, so no figures are shown"

export function BrokerageBooksHeader({
  brokerageName,
  scope,
  activeAgents,
}: {
  brokerageName: string | null
  scope: "whole" | "office" | "unconfirmed"
  activeAgents?: number | null
}) {
  const title = scope === "office" ? "Office books" : "Financials"
  const line = scope === "whole" ? WHOLE_BROKERAGE_SCOPE : scope === "office" ? OFFICE_BOOKS_SCOPE : UNCONFIRMED_BOOKS_SCOPE
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {title}
          {brokerageName ? <span className="text-muted-foreground font-semibold"> — {brokerageName}</span> : null}
        </h1>
        <p className="mt-1 text-muted-foreground">{line}</p>
      </div>
      {typeof activeAgents === "number" && (
        <span className="inline-flex w-fit shrink-0 items-center rounded-md border px-2.5 py-0.5 text-sm">
          {activeAgents} active {activeAgents === 1 ? "agent" : "agents"}
        </span>
      )}
    </div>
  )
}

/** A brokerage with no closed transaction: what appears here, and the two things to do first. Never a $0 tile. */
export function BrokerageNoClosingsYet({ brokerageName }: { brokerageName: string | null }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-4 py-12 text-center sm:px-6">
        <div className="rounded-full bg-muted p-3">
          <Building2 className="h-6 w-6 text-muted-foreground" aria-hidden />
        </div>
        <div className="max-w-lg space-y-1">
          <h2 className="text-lg font-semibold">No closed transactions yet at {brokerageName || "your brokerage"}</h2>
          <p className="text-sm text-muted-foreground">
            Commissions, splits and payouts appear here as soon as a deal closes.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Button asChild>
            <Link href="/dashboard/transactions">
              <Handshake className="mr-2 h-4 w-4" aria-hidden />
              Open a transaction
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard/financials/agreements">
              <FileSignature className="mr-2 h-4 w-4" aria-hidden />
              Set up commission plans
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
