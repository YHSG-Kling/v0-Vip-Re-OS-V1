"use client"

/**
 * POLICY DECISIONS — the kernel's amber/red verdict ledger, beside Earned
 * Autonomy. Every decision the document kernel and the marketing/policy lanes
 * recorded that was NOT a clean green: what it judged, why, and who has to
 * approve. Grouped by deal; the no-transaction rows (newsletter / social_post
 * / autonomy_grant / ai_identity) share the "unattached" bucket.
 *
 * READ-ONLY BY DESIGN — no resolve buttons here. Resolution lives on the
 * Command Center signals feed, keyed by manager_signals ids; a
 * policy_decisions.id is a ledger entry, not a resolvable signal, so a button
 * on this panel would have nothing to act on.
 */

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Scale } from "lucide-react"
import type { PolicyDecisionGroup } from "@/app/actions/document-kernel-review"
import { plainLabel } from "@/app/components/layout/plain-label"

// WAVE 159 (159K1, COPY-AUDIT): what was judged, the recommended move, the verdict and the approver, in words — never the
// stored key. policy_decisions.target_type / document_type / recommended_action carry no CHECK, so a value not listed here
// reads as a sentence of its own words (plainLabel), never with underscores.
const SUBJECT_LABEL: Record<string, string> = {
  newsletter: "Newsletter", social_post: "Social post", autonomy_grant: "Autonomy grant", ai_identity: "AI identity disclosure",
  purchase_agreement: "Purchase agreement", listing_agreement: "Listing agreement", buyer_agreement: "Buyer agreement",
  addendum: "Addendum", amendment: "Amendment", disclosure: "Disclosure", counter_offer: "Counter-offer", offer: "Offer",
}
const DECISION_LABEL: Record<string, string> = { amber: "Needs a look", red: "Blocked", green: "Clear" }
const APPROVER_LABEL: Record<string, string> = {
  broker: "Broker", broker_admin: "Broker admin", broker_owner: "Brokerage owner", team_lead: "Team lead", admin: "Admin",
  compliance_officer: "Compliance officer", agent: "Agent",
}

// Verdict colors — the compliance-ledger palette (SEV_BADGE in
// app/dashboard/admin/compliance-ledger/page.tsx): amber = advisory, red = blocked.
const DECISION_BADGE: Record<string, string> = {
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
}

/** `whole`: the reader's list scope is the whole brokerage. A narrower seat (an office, a team, assigned deals) is shown only the
 *  decisions on its own deals — so its empty state never says the brokerage "came back clean" (wave 159 round QZ, fix lane FQ1:
 *  the office broker read that sentence under a hero that said nothing in the view was counted as clear). */
export function PolicyDecisionsPanel({ groups, whole = false }: { groups: PolicyDecisionGroup[]; whole?: boolean }) {
  const total = groups.reduce((n, g) => n + g.rows.length, 0)

  // ONE LINE WHEN NOTHING IS FLAGGED (wave 159 round QZ pass 9, lane WC — the review, office broker: a large empty "Policy
  // decisions" card, and "amber or red verdict on the policy ledger" — the system's own colors and table name). The empty state is
  // one bordered line with the same scope rule (a narrower seat is told what is not checked here, never "came back clean"); the
  // subtitle says what the list holds in the words its rows use ("Needs a look", "Blocked" — DECISION_LABEL above).
  // THE WARNING EDGE FOLLOWS THE STATE (wave 159 round QZ pass 9i, lane WK — the review, office broker: an orange edge on a card
  // that said nothing was flagged). The amber edge marks a card that holds something flagged; the empty line is drawn plain.
  if (total === 0) {
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-panel border border-border bg-card px-4 py-3" data-policy-card="empty">
        <h2 className="text-sm font-semibold">Policy decisions</h2>
        <p className="text-sm text-muted-foreground" data-policy-empty={whole ? "whole" : "scoped"}>
          {whole
            ? "Nothing the rules flagged for a look or blocked right now."
            : "Nothing the rules flagged on the deals in your view. Decisions that are not tied to a deal cover the whole brokerage and are not checked here."}
        </p>
      </div>
    )
  }

  return (
    // Flagged work needs a person, so this card never folds away on a narrow screen (exceptions-first-panel.tsx LOWER_FOLD reads
    // data-needs-person — lane WK).
    <Card className="border-l-4 border-l-amber-500" data-policy-card="flagged" data-needs-person="">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg">Policy decisions</CardTitle>
            <CardDescription>
              What the rules flagged for a look or blocked — the reasons, the suggested next step, and who has to approve
            </CardDescription>
          </div>
          <Scale aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-600" />
        </div>
      </CardHeader>
      <CardContent>
        {(
          <div className="space-y-4">
            {groups.map((g) => (
              <div key={g.transactionId ?? "__unattached__"}>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {g.label}
                </p>
                <ul className="space-y-2">
                  {g.rows.map((r) => (
                    <li key={r.id} className="rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {plainLabel(SUBJECT_LABEL, r.documentType ?? r.targetType)}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {new Date(r.createdAt).toLocaleString()}
                            {r.recommendedAction ? ` · Recommended: ${plainLabel({}, r.recommendedAction).toLowerCase()}` : ""}
                            {r.documentCreatedAt ? ` · document ${new Date(r.documentCreatedAt).toLocaleDateString()}` : ""}
                          </p>
                          {r.reasons.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                              {r.reasons.map((reason, i) => (
                                <li key={i}>· {reason}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <Badge className={DECISION_BADGE[r.decision] ?? "bg-slate-100 text-slate-700"}>
                            {plainLabel(DECISION_LABEL, r.decision)}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">
                            {r.requiredApproverRole
                              ? `Approver: ${plainLabel(APPROVER_LABEL, r.requiredApproverRole)}`
                              : "No approval required"}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
