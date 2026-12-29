"use client"

/**
 * EARNED AUTONOMY — the broker's grant ledger, beside the Trust Meter.
 * Every standing autonomy the AI team has EARNED (10 deal-file / 20
 * marketing consecutive approvals, zero declines), with the evidence it
 * was earned on, every act it has taken since, and a one-click revoke.
 * You can't fully trust what you can't see and take back — this is the
 * visibility half of the graduated-autonomy story.
 */

import { useState, useTransition } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ShieldCheck, Loader2, Undo2 } from "lucide-react"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"
import { revokeAutonomyGrantAction, type EarnedGrant } from "@/app/actions/document-kernel-review"
import { plainLabel } from "@/app/components/layout/plain-label"
import { SERVER_UNREACHABLE_LINE } from "@/lib/errors/error-classifier"

// WAVE 159 (159K1): the part after the colon is a stored key (a platform, a deadline type) — said in words via the shell's one
// display vocabulary (plainLabel), never with its underscores swapped for spaces.
const words = (key: string | undefined) => plainLabel({}, key, "this").toLowerCase()
function describeShape(shape: string): string {
  if (shape.startsWith("social_post:")) return `Publish ${words(shape.split(":")[1])} social posts on schedule`
  if (shape.startsWith("newsletter:")) return "Send AI newsletters on schedule"
  if (shape.startsWith("blog:")) return "Publish AI blog posts on schedule"
  if (shape.startsWith("deadline_correction:")) return `Correct the ${words(shape.split(":")[1])} deadline from scanned documents`
  if (shape.startsWith("deadline_propose:")) return `Track the ${words(shape.split(":")[1])} deadline from scanned documents`
  return plainLabel({}, shape.replace(/:/g, " "))
}

export function EarnedAutonomyPanel({ grants: initial }: { grants: EarnedGrant[] }) {
  const [grants, setGrants] = useState<EarnedGrant[]>(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const revoke = (shape: string) => {
    setBusy(shape)
    setError(null)
    startTransition(async () => {
      try {
        const r = await revokeAutonomyGrantAction({ shape })
        if (r.ok) setGrants((prev) => prev.filter((g) => g.shape !== shape))
      } catch {
        setError(SERVER_UNREACHABLE_LINE)
      } finally {
        setBusy(null)
      }
    })
  }

  // Nothing granted collapses to ONE line (wave 159 round QZ, fix lane FQ1 — "if there is nothing new, then dont show those
  // sections"; at 390 the empty card's icon shrank to a dot beside its description).
  if (grants.length === 0) {
    return (
      // A PART OF THE ONE "Manager trust" CARD (lane WF): no border of its own. Plain words for what the code does
      // (lib/documents/autonomy-ratchet.ts: past the approval streak the kernel PROPOSES the grant to the broker, who grants or
      // declines it) — "proposes the grant on the feed" named the plumbing, not what the person sees.
      <p className="flex items-start gap-2 text-sm text-muted-foreground" data-earned-autonomy-empty="">
        <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        <span><span className="font-medium text-foreground">Standing permissions:</span> nothing granted yet. When the AI team earns one (10 deal-file approvals in a row, or 20 marketing approvals in a row, with none declined), it asks you first — you grant or decline it; nothing is granted on its own.</span>
      </p>
    )
  }

  return (
    // A PART OF THE ONE "Manager trust" CARD (lane WF): the card chrome is the parent's; the heading is a part's (h3).
    <div data-earned-autonomy="">
      <div className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Standing permissions you granted</h3>
            <p className="text-sm text-muted-foreground">
              Granted from your own approval history — every act they take is recorded, and you can revoke any of them at any time.
            </p>
          </div>
          <ShieldCheck aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" />
        </div>
      </div>
      <div>
        {grants.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nothing granted yet. When the AI team earns one (10 deal-file approvals in a row, or 20 marketing approvals in a row, with none declined), it asks you first.
          </p>
        ) : (
          <ul className="space-y-2">
            {grants.map((g) => {
              const label = g.managerKey in MANAGERS ? MANAGERS[g.managerKey as ManagerKey].label : g.managerKey
              return (
                <li key={g.shape} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{describeShape(g.shape)}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {label}
                      {g.grantedAt ? ` · granted ${new Date(g.grantedAt).toLocaleDateString()}` : ""}
                      {g.earnedOn != null ? ` · earned on ${g.earnedOn}/${g.earnedOn} approvals` : ""}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                        {g.actsSince} autonomous act{g.actsSince === 1 ? "" : "s"} since
                      </Badge>
                    </div>
                  </div>
                  <Button
                    size="sm" variant="outline" className="h-7 shrink-0 text-xs gap-1"
                    disabled={busy !== null}
                    onClick={() => revoke(g.shape)}
                  >
                    {busy === g.shape ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
                    Revoke
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        {error && <p role="status" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}
