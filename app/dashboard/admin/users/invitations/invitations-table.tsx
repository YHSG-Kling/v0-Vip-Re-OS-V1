"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Loader2, X, Clock, CheckCircle2, AlertTriangle, RefreshCw, Unlock } from "lucide-react"
import { revokeInvitationAction, resendInvitationAction, type InvitationRow } from "@/app/actions/admin/invitations"

function defaultStatusBadge(s: string) {
  switch (s) {
    case "pending":  return <Badge className="bg-amber-100 text-amber-800"><Clock className="h-3 w-3 mr-1" />Pending</Badge>
    case "accepted": return <Badge className="bg-emerald-100 text-emerald-800"><CheckCircle2 className="h-3 w-3 mr-1" />Accepted</Badge>
    case "expired":  return <Badge className="bg-slate-100 text-slate-700"><AlertTriangle className="h-3 w-3 mr-1" />Expired</Badge>
    case "revoked":  return <Badge className="bg-red-100 text-red-800"><X className="h-3 w-3 mr-1" />Revoked</Badge>
    // The invite email could not be sent in the creating request (wave 141B) — Resend re-attempts it.
    case "failed":   return <Badge className="bg-red-100 text-red-800"><AlertTriangle className="h-3 w-3 mr-1" />Email failed</Badge>
    default:         return <Badge variant="outline">{s}</Badge>
  }
}

/**
 * WHAT A REVOKE ANSWER MEANS FOR THE ROW (wave 159 round QZ, lane FP2 — review C P2-2). revokeInvitationAction is two writes: the
 * invitation goes to `revoked`, THEN its seat is released. When the second refuses, the answer is ok:false with revoked:true — the
 * invitation IS revoked and only the seat is still held (still billed). Reading every ok:false as "Revoke failed" left the row
 * pending and the seat billed with nothing to finish it. Now: a refusal that revoked nothing keeps the row; a revoked-but-seated
 * answer marks the row revoked, says so, and leaves a Release seat step (handleReleaseSeat — the same door, which completes the
 * release on an already-revoked invitation).
 */
function revokeOutcome(r: { ok: boolean; error?: string; revoked?: boolean; seatReleased?: boolean; note?: string }): {
  rowStatus: "revoked" | null
  seatReleasePending: boolean
  message: string
} {
  if (r.ok) return { rowStatus: "revoked", seatReleasePending: false, message: r.note ?? "Invitation revoked." }
  if (r.revoked) {
    return {
      rowStatus: "revoked",
      seatReleasePending: true,
      message: `${r.error ?? "The invitation is revoked, but the seat it held was not released."} The seat is still counted — use Release seat to free it.`,
    }
  }
  return { rowStatus: null, seatReleasePending: false, message: `Revoke failed: ${r.error}` }
}

export function InvitationsTable({
  initialRows,
  statusBadge = defaultStatusBadge,
}: {
  initialRows: InvitationRow[]
  statusBadge?: (s: string) => React.ReactNode
}) {
  const [rows, setRows] = useState<InvitationRow[]>(initialRows)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  // Revoked invitations whose seat is still held (revokeOutcome) — each offers a Release seat step.
  const [seatReleasePending, setSeatReleasePending] = useState<Record<string, boolean>>({})
  const [isPending, startTransition] = useTransition()

  function applyRevoke(id: string, r: Parameters<typeof revokeOutcome>[0]) {
    const o = revokeOutcome(r)
    const status = o.rowStatus
    if (status) {
      setRows(prev => prev.map(row => row.id === id ? { ...row, status } : row))
      setSeatReleasePending(prev => ({ ...prev, [id]: o.seatReleasePending }))
    }
    setFeedback(o.message)
  }

  function handleRevoke(id: string) {
    setFeedback(null)
    setPendingId(id)
    startTransition(async () => {
      const r = await revokeInvitationAction(id)
      setPendingId(null)
      applyRevoke(id, r)
    })
  }

  // Finishes a release the revoke could not complete: the ONE revoke door again (on an already-revoked invitation it re-runs only
  // the seat release — app/actions/admin/invitations.ts), never a second release path.
  function handleReleaseSeat(id: string) {
    setFeedback(null)
    setPendingId(id)
    startTransition(async () => {
      const r = await revokeInvitationAction(id)
      setPendingId(null)
      applyRevoke(id, r)
    })
  }

  function releaseSeatButton(r: InvitationRow, variant: "outline" | "ghost") {
    if (!(r.status === "revoked" && seatReleasePending[r.id])) return null
    const name = [r.first_name, r.last_name].filter(Boolean).join(" ") || r.email
    return (
      <Button
        size="sm"
        variant={variant}
        aria-label={`Release the seat ${name}'s invitation held`}
        disabled={isPending && pendingId === r.id}
        onClick={() => handleReleaseSeat(r.id)}
      >
        {isPending && pendingId === r.id
          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
          : <><Unlock className="h-3.5 w-3.5 mr-1" />Release seat</>}
      </Button>
    )
  }

  function handleResend(id: string) {
    setFeedback(null)
    setPendingId(id)
    startTransition(async () => {
      const r = await resendInvitationAction(id)
      setPendingId(null)
      if (!r.ok) {
        // A refused DISPATCH leaves the row FAILED (the email did not leave) — the row says so. A seat-gate or role refusal sent
        // nothing and changed nothing (status null), so the row keeps its state.
        if (r.status === "failed") setRows(prev => prev.map(row => row.id === id ? { ...row, status: "failed", days_until_expiry: null } : row))
        setFeedback(`Resend failed: ${r.error}`)
        return
      }
      setRows(prev => prev.map(row =>
        row.id === id ? { ...row, status: "pending", days_until_expiry: 7 } : row
      ))
      setFeedback(r.note ?? "Invitation email sent; window re-opened for 7 days.")
    })
  }

  if (rows.length === 0) {
    return <p className="p-6 text-center text-sm text-muted-foreground">No invitations issued yet.</p>
  }

  return (
    <div>
      {feedback && (
        <div className="mx-4 my-3 text-xs rounded border bg-muted/30 px-3 py-1.5">{feedback}</div>
      )}
      {/* MOBILE ADAPTS, never merely shrinks (owner, wave 141; lane 141I): the invite list is a card
          list below md with the same resend / revoke handlers; the six-column table renders from md up. */}
      <div className="md:hidden divide-y">
        {rows.map(r => (
          <div key={r.id} className="px-4 py-3 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium truncate">{[r.first_name, r.last_name].filter(Boolean).join(" ") || "—"}</div>
                <div className="text-xs text-muted-foreground truncate">{r.email}</div>
              </div>
              <div className="shrink-0">{statusBadge(r.status)}</div>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
              <Badge variant="outline">{r.user_type}</Badge>
              <span>Invited by {r.invited_by_name ?? "—"}</span>
              <span>
                {r.status === "pending"
                  ? `Expires in ${r.days_until_expiry ?? 0}d`
                  : r.accepted_at
                  ? <span className="text-emerald-700">Accepted {new Date(r.accepted_at).toLocaleDateString()}</span>
                  : null}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {(r.status === "pending" || r.status === "expired" || r.status === "revoked") && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPending && pendingId === r.id}
                  onClick={() => handleResend(r.id)}
                >
                  {isPending && pendingId === r.id
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <><RefreshCw className="h-3.5 w-3.5 mr-1" />Resend</>}
                </Button>
              )}
              {r.status === "pending" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPending && pendingId === r.id}
                  onClick={() => handleRevoke(r.id)}
                >
                  {isPending && pendingId === r.id
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <><X className="h-3.5 w-3.5 mr-1" />Revoke</>}
                </Button>
              )}
              {releaseSeatButton(r, "outline")}
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/10">
              <th className="text-left px-4 py-2 font-medium text-muted-foreground">User</th>
              <th className="text-left px-4 py-2 font-medium text-muted-foreground">Role</th>
              <th className="text-left px-4 py-2 font-medium text-muted-foreground">Invited by</th>
              <th className="text-center px-4 py-2 font-medium text-muted-foreground">Status</th>
              <th className="text-right px-4 py-2 font-medium text-muted-foreground">Expires</th>
              <th className="text-right px-4 py-2 font-medium text-muted-foreground"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-b last:border-0 hover:bg-muted/10">
                <td className="px-4 py-2.5">
                  <div className="font-medium">{[r.first_name, r.last_name].filter(Boolean).join(" ") || "—"}</div>
                  <div className="text-xs text-muted-foreground">{r.email}</div>
                </td>
                <td className="px-4 py-2.5 text-xs">
                  <Badge variant="outline">{r.user_type}</Badge>
                </td>
                <td className="px-4 py-2.5 text-xs">{r.invited_by_name ?? "—"}</td>
                <td className="px-4 py-2.5 text-center">{statusBadge(r.status)}</td>
                <td className="px-4 py-2.5 text-right text-xs">
                  {r.status === "pending"
                    ? `${r.days_until_expiry ?? 0}d`
                    : r.accepted_at
                    ? <span className="text-emerald-700">{new Date(r.accepted_at).toLocaleDateString()}</span>
                    : "—"}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="flex items-center justify-end gap-1">
                    {/* Expired/revoked/failed invites can be re-sent; pending can be re-sent or revoked */}
                    {(r.status === "pending" || r.status === "expired" || r.status === "revoked" || r.status === "failed") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isPending && pendingId === r.id}
                        onClick={() => handleResend(r.id)}
                      >
                        {isPending && pendingId === r.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <><RefreshCw className="h-3.5 w-3.5 mr-1" />Resend</>}
                      </Button>
                    )}
                    {r.status === "pending" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isPending && pendingId === r.id}
                        onClick={() => handleRevoke(r.id)}
                      >
                        {isPending && pendingId === r.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <><X className="h-3.5 w-3.5 mr-1" />Revoke</>}
                      </Button>
                    )}
                    {releaseSeatButton(r, "ghost")}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
