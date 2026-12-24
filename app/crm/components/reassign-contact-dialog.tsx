"use client"

/**
 * ReassignContactDialog — the per-contact "Reassign" affordance on the contact
 * workspace header. Principal/manager-gated server-side
 * (app/actions/contact-reassignment.ts); a regular agent opening this sees the
 * server's Forbidden message rather than a fake picker.
 *
 * What moves (mirrors the bulk successor flow, scoped to one contact): the
 * contact row, their leads, their IN-FLIGHT deal roles, their open tasks, and
 * their active property alerts. Portal linkage is contact-scoped and follows
 * automatically. The result line reports exactly what moved — honest counters.
 */

import { useCallback, useEffect, useState } from "react"
import {
  listReassignTargetsAction,
  reassignContactAction,
  contactHelperAssignmentAction,
  type ReassignTarget,
  type ContactHelpersResult,
  type ContactHelperChoice,
} from "@/app/actions/contact-reassignment"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"

export function ReassignContactDialog({
  open,
  onOpenChange,
  contactId,
  contactName,
  currentAgentId,
  onReassigned,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contactId: string
  contactName: string
  /** agents.id currently on the contact — filtered out of the picker. */
  currentAgentId: string | null
  onReassigned?: () => void
}) {
  const [targets, setTargets] = useState<ReassignTarget[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [toAgentId, setToAgentId] = useState<string>("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setLoadError(null)
    setToAgentId("")
    listReassignTargetsAction()
      .then((r) => {
        if (r.ok) setTargets(r.targets.filter((t) => t.agentId !== currentAgentId))
        else setLoadError(r.error)
      })
      .catch(() => setLoadError("Could not load agents"))
      .finally(() => setLoading(false))
  }, [open, currentAgentId])

  async function handleReassign() {
    if (!toAgentId) return
    setSubmitting(true)
    try {
      const r = await reassignContactAction({ contactId, toAgentId })
      if (r.ok) {
        const parts = [
          "contact moved",
          r.leadsMoved > 0 ? `${r.leadsMoved} lead(s)` : null,
          r.dealRolesMoved > 0 ? `${r.dealRolesMoved} in-flight deal role(s)` : null,
          r.openTasksMoved > 0 ? `${r.openTasksMoved} open task(s)` : null,
          r.alertsMoved > 0 ? `${r.alertsMoved} property alert(s)` : null,
        ].filter(Boolean)
        toast.success(`Reassigned: ${parts.join(", ")}. Portal access follows the contact.`)
        onOpenChange(false)
        onReassigned?.()
      } else {
        toast.error(r.error ?? "Reassignment failed")
      }
    } catch {
      toast.error("Reassignment failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reassign {contactName}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : (
          <div className="space-y-3">
            <div>
              <Label className="text-xs">New agent</Label>
              <Select value={toAgentId} onValueChange={setToAgentId}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Pick an active agent" />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((t) => (
                    <SelectItem key={t.agentId} value={t.agentId}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Moves the contact plus their leads, in-flight deal roles, open tasks, and
              active property alerts. Closed deals and completed tasks keep their history
              with the current agent. Portal access follows the contact automatically.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!toAgentId || submitting || loading || !!loadError} onClick={handleReassign}>
            {submitting && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
            Reassign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * ContactHelpersDialog — the contact's transaction coordinator and inside-sales (ISA) seat (wave 159, owner ruling OC-5: a
 * coordinator / human ISA works only the contacts assigned to them). Opened beside "Reassign to another agent". The door gates
 * itself (app/actions/contact-reassignment.ts contactHelperAssignmentAction — the contact's own agent, or a broker / team lead
 * whose reach covers the contact's agent); a refusal is shown in its own words. The ISA choice appears only when the workspace
 * records ISA assignment (OWNER SQL m1350) — the server's probe says so; until then the dialog says why, with no inert control.
 */
const NO_ONE = "__no_one__"

function withCurrent(choices: ContactHelperChoice[], current: string | null, label: string): ContactHelperChoice[] {
  if (!current || choices.some((c) => c.userId === current)) return choices
  return [{ userId: current, name: label }, ...choices]
}

export function ContactHelpersDialog({
  open,
  onOpenChange,
  contactId,
  contactName,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contactId: string
  contactName: string
  onChanged?: () => void
}) {
  const [state, setState] = useState<ContactHelpersResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [tcPick, setTcPick] = useState<string>(NO_ONE)
  const [isaPick, setIsaPick] = useState<string>(NO_ONE)
  const [saving, setSaving] = useState<"tc" | "isa" | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await contactHelperAssignmentAction({ contactId })
      if (r.ok) {
        setState(r)
        setTcPick(r.coordinatorUserId ?? NO_ONE)
        setIsaPick(r.isaUserId ?? NO_ONE)
      } else {
        setState(null)
        setRefusal(r.error ?? "The contact's coordinator and ISA could not be loaded.")
      }
    } catch {
      setState(null)
      setRefusal("The contact's coordinator and ISA could not be loaded.")
    } finally {
      setLoading(false)
    }
  }, [contactId])

  useEffect(() => {
    if (!open) return
    setRefusal(null)
    void load()
  }, [open, load])

  async function save(seat: "tc" | "isa") {
    const pick = seat === "tc" ? tcPick : isaPick
    setSaving(seat)
    setRefusal(null)
    try {
      const r = await contactHelperAssignmentAction({ contactId, set: { seat, assigneeUserId: pick === NO_ONE ? null : pick } })
      if (r.ok) {
        const who = seat === "tc" ? "Transaction coordinator" : "Inside sales (ISA)"
        toast.success(r.changed === false ? `${who} was already set that way.` : pick === NO_ONE ? `${who} cleared.` : `${who} assigned.`)
        await load()
        onChanged?.()
      } else {
        setRefusal(r.error ?? "The assignment was not made.")
        toast.error(r.error ?? "The assignment was not made.")
      }
    } catch {
      setRefusal("The assignment was not made.")
      toast.error("The assignment was not made.")
    } finally {
      setSaving(null)
    }
  }

  const coordinators = state ? withCurrent(state.coordinators, state.coordinatorUserId, "Current coordinator (no longer a coordinator seat)") : []
  const isas = state ? withCurrent(state.isas, state.isaUserId, "Current ISA (no longer an ISA seat)") : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Coordinator and ISA for {contactName}</DialogTitle>
        </DialogHeader>
        {loading && !state ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : state ? (
          <div className="space-y-4">
            <div>
              <Label htmlFor="contact-helper-tc" className="text-xs">Transaction coordinator</Label>
              <div className="mt-1 flex items-center gap-2">
                <Select value={tcPick} onValueChange={setTcPick}>
                  <SelectTrigger id="contact-helper-tc" aria-label="Transaction coordinator" className="flex-1">
                    <SelectValue placeholder="No coordinator" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_ONE}>No coordinator</SelectItem>
                    {coordinators.map((c) => (
                      <SelectItem key={c.userId} value={c.userId}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving !== null || tcPick === (state.coordinatorUserId ?? NO_ONE)}
                  onClick={() => save("tc")}
                >
                  {saving === "tc" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                  Save
                </Button>
              </div>
              {state.coordinators.length === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Your brokerage has no transaction coordinator seats yet.</p>
              )}
            </div>
            {state.isaRecorded ? (
              <div>
                <Label htmlFor="contact-helper-isa" className="text-xs">Inside sales (ISA)</Label>
                <div className="mt-1 flex items-center gap-2">
                  <Select value={isaPick} onValueChange={setIsaPick}>
                    <SelectTrigger id="contact-helper-isa" aria-label="Inside sales (ISA)" className="flex-1">
                      <SelectValue placeholder="No ISA" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ONE}>No ISA</SelectItem>
                      {isas.map((c) => (
                        <SelectItem key={c.userId} value={c.userId}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving !== null || isaPick === (state.isaUserId ?? NO_ONE)}
                    onClick={() => save("isa")}
                  >
                    {saving === "isa" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Inside sales (ISA) assignment is not recorded yet in this workspace — owner action pending.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              A coordinator or ISA works only the contacts assigned to them. The contact&apos;s agent, or a broker or team lead
              who oversees that agent, can assign or clear them.
            </p>
          </div>
        ) : null}
        {refusal && <p role="alert" className="text-sm text-red-600">{refusal}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
