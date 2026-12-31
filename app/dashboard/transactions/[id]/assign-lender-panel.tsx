"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Loader2, Building2, CheckCircle2 } from "lucide-react"
import { assignLenderToTransaction } from "@/app/actions/multi-persona"
import { useToast } from "@/hooks/use-toast"
import { useRouter } from "next/navigation"

interface LenderUser {
  userId: string
  label: string
}

interface AssignLenderPanelProps {
  transactionId: string
  currentLenderUserId: string | null
  availableLenderUsers: LenderUser[]
  userType: string
}

import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { MailQuestion } from "lucide-react"
import { requestLenderStatusUpdateAction } from "@/app/actions/lender-status-request"
import { REQUESTABLE_ITEMS, ITEM_LABEL, type RequestableItem } from "@/lib/lenders/status-request-items"

// TOMBSTONE: app/dashboard/transactions/[id]/lender-status-request-button.tsx merged here (its one importer); this file is the survivor.
/**
 * Agent → loan-officer "request a status update". B2B-transactional: the action is on the
 * egress-send-guard allowlist (gated-inline) and asks the lender to log into the existing
 * lender portal to update the loan — it does not reach a consumer.
 */
export function LenderStatusRequestButton({ transactionId }: { transactionId: string }) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<RequestableItem[]>(["clear_to_close_eta"])
  const [note, setNote] = useState("")
  const [channel, setChannel] = useState<"email" | "sms" | "both">("email")
  const [busy, setBusy] = useState(false)

  function toggle(i: RequestableItem) {
    setItems((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]))
  }

  async function submit() {
    if (items.length === 0) { toast({ title: "Pick at least one item", variant: "destructive" }); return }
    setBusy(true)
    try {
      const r = await requestLenderStatusUpdateAction({ transactionId, items, note: note.trim() || undefined, channel })
      if (r.success) {
        toast({ title: "Status request sent to the lender", description: "They'll update the loan via the lender portal." })
        setOpen(false)
      } else {
        const why: Record<string, string> = {
          no_lender_contact_on_file: "No loan-officer email/phone on file for this transaction.",
          transaction_not_found: "Transaction not found.",
          no_items: "Pick at least one item.",
          unauthenticated: "Please sign in again.",
        }
        toast({ title: "Could not send request", description: why[r.error] ?? r.error, variant: "destructive" })
      }
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="w-full">
          <MailQuestion className="h-4 w-4 mr-1" />Request Status Update
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a Loan Status Update</DialogTitle>
          <DialogDescription>Ask the loan officer to update the items below via the lender portal.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>What do you need?</Label>
            {REQUESTABLE_ITEMS.map((i) => (
              <label key={i} className="flex items-center gap-2 text-sm capitalize">
                <Checkbox checked={items.includes(i)} onCheckedChange={() => toggle(i)} />
                {ITEM_LABEL[i]}
              </label>
            ))}
          </div>
          <div className="space-y-1">
            <Label>Channel</Label>
            <Select value={channel} onValueChange={(v) => setChannel(v as "email" | "sms" | "both")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="email">Email</SelectItem>
                <SelectItem value="sms">SMS</SelectItem>
                <SelectItem value="both">Email + SMS</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="lsr-note">Note (optional)</Label>
            <Textarea id="lsr-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. closing is Friday — need the CTC ETA today" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Send Request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}


export function AssignLenderPanel({
  transactionId,
  currentLenderUserId,
  availableLenderUsers,
  userType,
}: AssignLenderPanelProps) {
  const [open, setOpen] = useState(false)
  const [selectedLender, setSelectedLender] = useState<string>("")
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()
  const router = useRouter()

  // SCOPE LADDER (kept inline — mirrors the assignLender action in
  // app/actions/multi-persona.ts): 'superadmin' removed — dead as
  // users.user_type (0 live rows); broker_owner added.
  const canAssign = ["broker", "broker_owner", "broker_admin", "admin", "tc", "agent", "team_lead"].includes(userType)
  if (!canAssign) return null

  const currentLender = availableLenderUsers.find((l) => l.userId === currentLenderUserId)

  const handleAssign = () => {
    if (!selectedLender) return
    startTransition(async () => {
      const res = await assignLenderToTransaction({ transactionId, lenderUserId: selectedLender })
      if (res?.success) {
        toast({ title: "Lender assigned", description: "Lender has been assigned to this transaction." })
        setOpen(false)
        router.refresh()
      } else {
        toast({ title: "Error", description: res?.error || "Failed to assign lender.", variant: "destructive" })
      }
    })
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Building2 className="h-4 w-4" />
          Lender
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {currentLender ? (
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <p className="text-sm font-medium">{currentLender.label}</p>
          </div>
        ) : (
          <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">
            No lender assigned
          </Badge>
        )}

        {currentLender && <LenderStatusRequestButton transactionId={transactionId} />}

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" className="w-full">
              {currentLender ? "Reassign Lender" : "Assign Lender"}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Assign Lender</DialogTitle>
              <DialogDescription>
                Select a lender portal user to assign to this transaction.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <Select value={selectedLender} onValueChange={setSelectedLender}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a lender..." />
                </SelectTrigger>
                <SelectContent>
                  {availableLenderUsers.map((lender) => (
                    <SelectItem key={lender.userId} value={lender.userId}>
                      {lender.label}
                    </SelectItem>
                  ))}
                  {availableLenderUsers.length === 0 && (
                    <SelectItem value="__none" disabled>
                      No lenders available
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleAssign} disabled={!selectedLender || isPending}>
                {isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Assign
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
