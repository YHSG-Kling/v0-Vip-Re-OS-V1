/**
 * ACTING-AS LOG (concierge §1.2, visibility half) — the audit trail made
 * VISIBLE governance: who assumed whose view, when. Rendered for the
 * principal on the Command Center beside the QBR; empty state is honest.
 * Server component; rows come from the lifecycle ledger.
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Eye } from "lucide-react"

export interface ActingAsRow {
  actorName: string
  targetLabel: string
  at: string
}

export function ActingAsLog({ rows, refused = false }: { rows: ActingAsRow[]; refused?: boolean }) {
  // Nothing to show collapses to ONE line (wave 159 round QZ, fix lane FQ1 — "if there is nothing new, then dont show those
  // sections"): a full card for "no one did anything" pushed the page's real work down. A refused read is said, never "no one".
  if (refused || rows.length === 0) {
    return (
      // ONE text block beside the icon (wave 159 round QZ, lane FR-A — the review: the label and its sentence were two cramped
      // flex columns at 360, 390, 1280 and 1440). The label leads its own line, the sentence wraps under it.
      <div className="flex min-h-touch items-start gap-2 rounded-lg border px-3 py-2 text-sm text-muted-foreground" data-acting-as-empty="">
        <Eye aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="min-w-0 flex-1">
          {refused
            ? "Assumed views could not be read right now, so they are not shown as none."
            : <><span className="block font-medium text-foreground">Assumed views</span>No one viewed the workspace as another member in the last 14 days.</>}
        </p>
      </div>
    )
  }
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Eye aria-hidden="true" className="h-4 w-4 text-slate-600" /> Assumed views (last 14 days)
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-0.5 text-xs">
          {rows.map((r, i) => (
            <li key={i}>
              <span className="font-medium">{r.actorName}</span> viewed as {r.targetLabel}
              <span className="text-muted-foreground"> · {new Date(r.at).toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
