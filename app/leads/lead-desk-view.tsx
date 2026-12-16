/**
 * app/leads/lead-desk-view.tsx — the Lead Desk's header, scope line, empty state and score words (wave 159 round QZ, lane FF).
 *
 * WHY THIS FILE EXISTS. The Lead Desk (app/leads/page.tsx) printed three different "unassigned" numbers on one screen:
 *   · the Assign button's badge came from `listUnassignedLeads({ limit: 1 })` and fell back to the length of that one-row
 *     probe, so it read 1;
 *   · the scope bar's "N awaiting assignment" counted the CURRENT PAGE's ten rows;
 *   · the Unassigned card counted the tenant.
 * The SURVIVOR is the tenant-wide pipeline stat (`readLeadPipelineStats` below, which the page's stats bar already
 * rendered). Every unassigned number on the desk now reads that one value, handed in as `unassigned`; nothing here
 * counts rows on screen. A null stat (unread, or refused) prints no number at all — never 0, never a guess.
 *
 * The page renders these; nothing here reads the session or the tenant. The tenant is the SESSION's, resolved by the page
 * (users.brokerage_id of the signed-in user) and handed to `readLeadPipelineStats`, whose every count is pinned to it.
 */
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Users } from "lucide-react"
import type { LeadRowScope } from "@/lib/auth/lead-visibility"

/** The one name of this screen — in the H1 here and on the nav entry for /leads (app/config/navigation-config.ts). */
export const LEAD_DESK_NAME = "Lead Desk"

export interface LeadPipelineStats {
  unassigned: number
  assigned: number
  isa_working: number
  stale: number
  ghost_recovery: number
}

const NO_AGENT = "00000000-0000-0000-0000-000000000000"

/**
 * THE TENANT-WIDE PIPELINE STAT — one exact count per bucket over the session tenant's active leads (a true team scope
 * narrows it to the team's agents). Counted by the database (`count: "exact", head: true`), so it is not capped at the
 * page size or at the API's row limit, which the old select-every-row-and-filter read was.
 *
 * FAIL CLOSED: any refused count returns `{ ok: false }` and the caller shows no numbers — a refused read must never
 * render as "0 unassigned".
 */
export async function readLeadPipelineStats(
  supabase: any,
  args: { brokerageId: string; scope: LeadRowScope | null },
): Promise<{ ok: true; stats: LeadPipelineStats } | { ok: false; error: string }> {
  if (!args.brokerageId) return { ok: false, error: "No brokerage on this session." }
  const base = () => {
    let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("brokerage_id", args.brokerageId).eq("is_active", true)
    if (args.scope?.kind === "team") {
      const ids = args.scope.agentIds
      q = q.in("agent_id", ids.length ? ids : [NO_AGENT])
    }
    return q
  }
  const reads = await Promise.all([
    base().is("agent_id", null),
    base().not("agent_id", "is", null),
    base().eq("lifecycle_state", "isa_qualifying"),
    base().eq("lead_stage", "stale"),
    base().eq("reengagement_status", "active"),
  ])
  const refused = reads.find((r: any) => r?.error || typeof r?.count !== "number")
  if (refused) return { ok: false, error: String((refused as any)?.error?.message ?? "The lead counts could not be read.") }
  const [u, a, isa, stale, ghost] = reads.map((r: any) => r.count as number)
  return { ok: true, stats: { unassigned: u, assigned: a, isa_working: isa, stale, ghost_recovery: ghost } }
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
 * THE HEADER. One primary action: while leads wait for assignment, "Assign leads (N)" is the filled button and Import is
 * secondary; with nothing to assign, Assign is disabled and Import is the primary. Stacks below `sm` so nothing runs
 * off a phone screen.
 */
export function LeadDeskHeader(props: {
  total: number
  page: number
  totalPages: number
  /** The tenant-wide pipeline stat's unassigned count; null when it has not been read (or was refused). */
  unassigned: number | null
  onAssign: () => void
  /** The import control, rendered as the primary (filled) or secondary (outline) action. */
  renderImport: (primary: boolean) => ReactNode
}) {
  const clause = leadPageClause(props)
  const waiting = typeof props.unassigned === "number" && props.unassigned > 0
  const nothingToAssign = props.unassigned === 0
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
          variant={waiting ? "default" : "outline"}
          onClick={props.onAssign}
          disabled={nothingToAssign}
          title={nothingToAssign ? "No leads are waiting for assignment." : undefined}
          data-assign-leads
        >
          <Users className="h-4 w-4 mr-2" />
          {waiting ? `Assign leads (${props.unassigned})` : "Assign leads"}
        </Button>
        {props.renderImport(!waiting)}
      </div>
    </div>
  )
}

/** The scope strip's count — the same tenant-wide stat as the badge and the Unassigned card. */
export function awaitingAssignmentLine(unassigned: number | null): string | null {
  return typeof unassigned === "number" && unassigned > 0 ? `${unassigned} awaiting assignment` : null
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
