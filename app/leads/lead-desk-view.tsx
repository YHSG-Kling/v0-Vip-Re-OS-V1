/**
 * app/leads/lead-desk-view.tsx — the Lead Desk's header, scope line, empty state and score words (wave 159 round QZ, lane FF).
 *
 * WHY THIS FILE EXISTS. The Lead Desk (app/leads/page.tsx) printed three different "unassigned" numbers on one screen:
 *   · the Assign button's badge came from `listUnassignedLeads({ limit: 1 })` and fell back to the length of that one-row
 *     probe, so it read 1;
 *   · the scope bar's "N awaiting assignment" counted the CURRENT PAGE's ten rows;
 *   · the Unassigned card counted the tenant.
 * The SURVIVOR is the tenant-wide pipeline stat (`readLeadDeskStats` below, which the page's stats bar already
 * rendered). Every unassigned number on the desk now reads that one value, handed in as `unassigned`; nothing here
 * counts rows on screen. A null stat (unread, or refused) prints no number at all — never 0, never a guess.
 *
 * WHAT IT COUNTS (wave 159 round QZ pass 11, lane YC — OI-P10-3): "the Lead Desk counts what a desk seat can act on now".
 * The Assign button counts the unassigned leads the assignment gate takes NOW (ready_to_assign), and the scope strip splits
 * the unassigned total into ready / AI qualifying / not qualified yet — the three readiness labels an unassigned row can
 * carry, by the same rule (READY_TO_ASSIGN_FILTER below). The button used to count every unassigned lead, including the ones
 * the gate refuses (on the preview desk: 24 on the button, 6 the gate would take).
 *
 * The page renders these; nothing here reads the session or the tenant. The tenant is the SESSION's, resolved by the page
 * (users.brokerage_id of the signed-in user) and handed to `readLeadDeskStats`, whose every count is pinned to it.
 */
import { LEAD_NOT_REJECTED_FILTER } from "@/app/types/lead-management"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Users } from "lucide-react"
import type { LeadRowScope } from "@/lib/auth/lead-visibility"
// THE assignment gate's positive-intent arm, and the words a row's readiness badge prints — so the desk's counts are the
// database spelling of the row labels' one rule (lib/lead-readiness/readiness-labels.ts unassignedReadinessState).
import { POSITIVE_INTENT_LIFECYCLE_STATES } from "@/lib/lead-assignment/rule-matcher"
import { readinessPhrase } from "@/lib/lead-readiness/readiness-labels"

/** The one name of this screen — in the H1 here and on the nav entry for /leads (app/config/navigation-config.ts). */
export const LEAD_DESK_NAME = "Lead Desk"

export interface LeadDeskStats {
  unassigned: number
  /** Of the unassigned: the assignment gate takes them NOW — their rows read "Ready to assign". */
  ready_to_assign: number
  /** Of the unassigned: the gate refuses them and the ISA is working them — "AI qualifying". */
  ai_qualifying: number
  /** Of the unassigned: neither — "Not qualified yet". unassigned − ready_to_assign − ai_qualifying. */
  not_qualified: number
  assigned: number
  isa_working: number
  stale: number
  ghost_recovery: number
}

const NO_AGENT = "00000000-0000-0000-0000-000000000000"

/**
 * THE COUNT RULE (wave 159 round QZ pass 11, lane YC — OI-P10-3, the integrator's ruling: "the Lead Desk counts what a desk
 * seat can act on now"). The PostgREST spelling of unassignedReadinessState (lib/lead-readiness/readiness-labels.ts), the rule
 * every unassigned row's readiness badge reads:
 *   · READY — evaluateAssignmentEligibility's OR: lead_stage = 'qualified', or lifecycle_state in the positive-intent states;
 *   · AI QUALIFYING — not ready, and lifecycle_state = 'isa_qualifying' (isa_qualifying is not a positive-intent state, so
 *     "not ready" there is only "lead_stage is not 'qualified'" — NULL included, which `neq` alone would drop).
 * test:wave159-yc proves both filters against the pure gate over every (lead_stage, lifecycle_state) pair it can name.
 */
export const READY_TO_ASSIGN_FILTER = `lead_stage.eq.qualified,lifecycle_state.in.(${POSITIVE_INTENT_LIFECYCLE_STATES.join(",")})`
export const NOT_QUALIFIED_STAGE_FILTER = "lead_stage.is.null,lead_stage.neq.qualified"

/**
 * THE TENANT-WIDE PIPELINE STAT — one exact count per bucket over the session tenant's active leads (a true team scope
 * narrows it to the team's agents). Counted by the database (`count: "exact", head: true`), so it is not capped at the
 * page size or at the API's row limit, which the old select-every-row-and-filter read was.
 *
 * FAIL CLOSED: any refused count returns `{ ok: false }` and the caller shows no numbers — a refused read must never
 * render as "0 unassigned".
 */
export async function readLeadDeskStats(
  supabase: any,
  args: { brokerageId: string; scope: LeadRowScope | null },
): Promise<{ ok: true; stats: LeadDeskStats } | { ok: false; error: string }> {
  if (!args.brokerageId) return { ok: false, error: "No brokerage on this session." }
  const base = () => {
    let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("brokerage_id", args.brokerageId).eq("is_active", true)
      // A REJECTED lead is closed: in no desk count (wave 159 QZ pass 11, lane YK).
      .or(LEAD_NOT_REJECTED_FILTER)
    if (args.scope?.kind === "team") {
      const ids = args.scope.agentIds
      q = q.in("agent_id", ids.length ? ids : [NO_AGENT])
    }
    return q
  }
  const reads = await Promise.all([
    base().is("agent_id", null),
    base().is("agent_id", null).or(READY_TO_ASSIGN_FILTER),
    base().is("agent_id", null).eq("lifecycle_state", "isa_qualifying").or(NOT_QUALIFIED_STAGE_FILTER),
    base().not("agent_id", "is", null),
    base().eq("lifecycle_state", "isa_qualifying"),
    base().eq("lead_stage", "stale"),
    base().eq("reengagement_status", "active"),
  ])
  const refused = reads.find((r: any) => r?.error || typeof r?.count !== "number")
  if (refused) return { ok: false, error: String((refused as any)?.error?.message ?? "The lead counts could not be read.") }
  const [u, ready, aiq, a, isa, stale, ghost] = reads.map((r: any) => r.count as number)
  // The split is three reads of one moment that is not one transaction: a lead changing between them could make the parts
  // overrun the whole. That is not a number to print — fail closed, as for a refusal.
  const notQualified = u - ready - aiq
  if (notQualified < 0) return { ok: false, error: "The lead counts changed while they were read. Reload the Lead Desk." }
  return {
    ok: true,
    stats: { unassigned: u, ready_to_assign: ready, ai_qualifying: aiq, not_qualified: notQualified, assigned: a, isa_working: isa, stale, ghost_recovery: ghost },
  }
}

/** "Page 2 of 3" — or nothing at all when there are no leads (never "Page 1 of 0"). */
export function leadPageClause(args: { total: number; page: number; totalPages: number }): string {
  if (!(args.total > 0)) return ""
  return `Page ${args.page} of ${Math.max(1, args.totalPages)}`
}

/** An AI score in words: "3/5", or "Not scored" when the lead has none (never a bare "/5"). */
export function formatAiScore(score: number | null | undefined): { scored: boolean; text: string } {
  return typeof score === "number" && Number.isFinite(score) ? { scored: true, text: `${score}/5` } : { scored: false, text: "Not scored" }
}

/**
 * Which empty state the lead table shows. A tenant with no leads at all, and no filter set, is told so and given the
 * first action (import, or connect a source) — "No leads match your filters" is only for a filtered view. A refused
 * list is neither: the page shows the refusal instead.
 */
export function leadDeskEmptyKind(args: { total: number; filtersActive: boolean; error: string | null }): "no-leads" | "no-match" | null {
  if (args.error) return null
  if (args.total > 0) return null
  return args.filtersActive ? "no-match" : "no-leads"
}

/**
 * THE HEADER. One primary action: while leads are READY to assign, "Assign leads (N)" is the filled button and Import is
 * secondary; with none ready, Assign is disabled — its title says why — and Import is the primary. N is the count of leads
 * the assignment gate takes now (OI-P10-3), the same leads whose rows read "Ready to assign"; a lead still qualifying is
 * counted in the awaiting line beside it, never on the button that cannot assign it. Stacks below `sm` so nothing runs off
 * a phone screen.
 */
export function LeadDeskHeader(props: {
  total: number
  page: number
  totalPages: number
  /** The tenant-wide pipeline stat's unassigned count; null when it has not been read (or was refused). */
  unassigned: number | null
  /** Of those, the ones the assignment gate takes now (LeadDeskStats.ready_to_assign); null when unread or refused. */
  assignable: number | null
  onAssign: () => void
  /** The import control, rendered as the primary (filled) or secondary (outline) action. */
  renderImport: (primary: boolean) => ReactNode
}) {
  const clause = leadPageClause(props)
  const ready = typeof props.assignable === "number" && props.assignable > 0
  const noneReady = props.assignable === 0
  const why = !noneReady
    ? undefined
    : typeof props.unassigned === "number" && props.unassigned > 0
      ? `None of the ${props.unassigned} unassigned ${props.unassigned === 1 ? "lead is" : "leads are"} ready to assign yet.`
      : "No leads are waiting for assignment."
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-lead-desk-header>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{LEAD_DESK_NAME}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {props.total} total {props.total === 1 ? "lead" : "leads"}
          {clause ? ` · ${clause}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={ready ? "default" : "outline"}
          onClick={props.onAssign}
          disabled={noneReady}
          title={why}
          data-assign-leads
        >
          <Users className="h-4 w-4 mr-2" />
          {ready ? `Assign leads (${props.assignable})` : "Assign leads"}
        </Button>
        {props.renderImport(!ready)}
      </div>
    </div>
  )
}

/**
 * The scope strip's count — the same tenant-wide stat as the badge and the Unassigned card, split by what a desk seat can do
 * with each lead now, in the row badges' own words: "24 unassigned: 6 ready to assign, 13 AI qualifying, 5 not qualified
 * yet". A part that is zero is left out; a lone part is still named ("3 unassigned: 3 ready to assign"). Null when unread.
 */
export function awaitingAssignmentLine(stats: Pick<LeadDeskStats, "unassigned" | "ready_to_assign" | "ai_qualifying" | "not_qualified"> | null): string | null {
  if (!stats || !(typeof stats.unassigned === "number" && stats.unassigned > 0)) return null
  const parts = ([
    [stats.ready_to_assign, "ready_for_assignment"],
    [stats.ai_qualifying, "ai_qualifying"],
    [stats.not_qualified, "not_yet_qualified"],
  ] as const).filter(([n]) => typeof n === "number" && n > 0).map(([n, state]) => `${n} ${readinessPhrase(state)}`)
  return parts.length ? `${stats.unassigned} unassigned: ${parts.join(", ")}` : `${stats.unassigned} unassigned`
}

/** The lead table's empty state, by kind. */
export function LeadDeskEmptyState(props: {
  kind: "no-leads" | "no-match"
  onClearFilters: () => void
  importControl: ReactNode
}) {
  if (props.kind === "no-leads") {
    return (
      <div className="text-center" data-lead-desk-empty="no-leads">
        <p className="text-sm font-medium text-foreground mb-1">No leads yet — import a CSV or connect a lead source</p>
        <p className="text-xs text-muted-foreground mb-4">
          Leads belong to the brokerage. Once they arrive you assign them here, and an agent sees them as contacts.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {props.importControl}
          <a
            href="/dashboard/settings/integrations/lead-sources"
            className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-muted transition-colors"
          >
            Connect a lead source
          </a>
        </div>
      </div>
    )
  }
  return (
    <div className="text-center" data-lead-desk-empty="no-match">
      <p className="text-sm font-medium text-foreground mb-1">No leads match your filters</p>
      <p className="text-xs text-muted-foreground mb-4">Clear the filters to see every lead on the desk.</p>
      <button
        type="button"
        onClick={props.onClearFilters}
        className="text-xs text-primary underline underline-offset-2 hover:no-underline"
      >
        Clear all filters
      </button>
    </div>
  )
}
