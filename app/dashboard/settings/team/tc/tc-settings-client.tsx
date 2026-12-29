"use client"

import { useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "sonner"
import {
  Plus,
  UserCog,
  Trash2,
  Edit,
  AlertTriangle,
  ClipboardList,
  MapPin,
} from "lucide-react"
import {
  createTransactionCoordinator,
  updateTransactionCoordinator,
  deleteTransactionCoordinator,
  assignTransactionToCoordinator,
  unassignTransactionFromCoordinator,
  saveTcAssignmentPool,
  applyTcAssignmentPool,
} from "./tc-actions"

interface Coordinator {
  id: string
  user_id: string | null
  brokerage_id: string
  display_name: string | null
  is_active: boolean
  max_active_deals: number
  created_at: string
}

interface User {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  role: string | null
}

interface Transaction {
  id: string
  property_address: string | null
  status: string | null
  stage: string | null
  close_date: string | null
  agent_id: string | null
}

interface Assignment {
  id: string
  transaction_id: string
  coordinator_id: string
  is_primary: boolean
  assigned_at: string
}

/** An assignment whose access was ended (m1415 ended_at / ended_by): history, never a current assignment. */
interface EndedAssignment {
  id: string
  transaction_id: string
  coordinator_id: string
  ended_at: string
  ended_by: string | null
}

/** The page's pool read (page.tsx readPoolSettings): labels arrive from the server, so this file restates no vocabulary. */
interface PoolSettings {
  canEdit: boolean
  note: string
  /** The scope value meaning "every office without its own pool". */
  tenantScope: string
  scopes: Array<{ value: string; label: string }>
  agents: Array<{ id: string; name: string; officeId: string | null }>
  methods: Array<{ value: string; label: string }>
  sides: Array<{ value: string; label: string }>
  current: Record<string, { method: string; fallbackCoordinatorId: string | null; members: Array<{ coordinatorId: string; weight: number; agentIds: string[]; dealTypes: string[]; unavailable: Array<{ from: string; to: string }> }> }>
  invalid: Array<{ scope: string; error: string }>
}

interface TCSettingsClientProps {
  coordinators: Coordinator[]
  users: User[]
  transactions: Transaction[]
  assignments: Assignment[]
  endedAssignments: EndedAssignment[]
  brokerageId: string
  pools: PoolSettings
}

export function TCSettingsClient({
  coordinators: initialCoordinators,
  users,
  transactions,
  assignments: initialAssignments,
  endedAssignments,
  brokerageId,
  pools,
}: TCSettingsClientProps) {
  const [coordinators, setCoordinators] = useState(initialCoordinators)
  const [assignments, setAssignments] = useState(initialAssignments)
  const [isPending, startTransition] = useTransition()

  // Create/Edit Dialog State
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingCoordinator, setEditingCoordinator] = useState<Coordinator | null>(null)
  const [formData, setFormData] = useState({
    userId: "",
    displayName: "",
    maxActiveDeals: 25,
    isActive: true,
  })

  // Assignment Dialog State
  const [isAssignOpen, setIsAssignOpen] = useState(false)
  const [selectedCoordinator, setSelectedCoordinator] = useState<Coordinator | null>(null)
  const [selectedTransactionId, setSelectedTransactionId] = useState("")

  const resetForm = () => {
    setFormData({
      userId: "",
      displayName: "",
      maxActiveDeals: 25,
      isActive: true,
    })
    setEditingCoordinator(null)
  }

  const handleCreateOrUpdate = () => {
    startTransition(async () => {
      try {
        if (editingCoordinator) {
          const result = await updateTransactionCoordinator(editingCoordinator.id, {
            displayName: formData.displayName,
            maxActiveDeals: formData.maxActiveDeals,
            isActive: formData.isActive,
          })
          if (result.success) {
            setCoordinators((prev) =>
              prev.map((c) =>
                c.id === editingCoordinator.id
                  ? {
                      ...c,
                      display_name: formData.displayName,
                      max_active_deals: formData.maxActiveDeals,
                      is_active: formData.isActive,
                    }
                  : c
              )
            )
            toast.success("Coordinator updated successfully")
          } else {
            toast.error(result.error || "Failed to update coordinator")
          }
        } else {
          const result = await createTransactionCoordinator({
            userId: formData.userId || null,
            displayName: formData.displayName,
            maxActiveDeals: formData.maxActiveDeals,
            brokerageId,
          })
          if (result.success && result.coordinator) {
            setCoordinators((prev) => [...prev, result.coordinator!])
            toast.success("Coordinator created successfully")
          } else {
            toast.error(result.error || "Failed to create coordinator")
          }
        }
        setIsCreateOpen(false)
        resetForm()
      } catch (error) {
        toast.error("An unexpected error occurred")
      }
    })
  }

  const handleDelete = (coordinatorId: string) => {
    if (!confirm("Are you sure you want to delete this coordinator? All their assignments will also be removed.")) {
      return
    }
    startTransition(async () => {
      const result = await deleteTransactionCoordinator(coordinatorId)
      if (result.success) {
        setCoordinators((prev) => prev.filter((c) => c.id !== coordinatorId))
        setAssignments((prev) => prev.filter((a) => a.coordinator_id !== coordinatorId))
        toast.success("Coordinator deleted")
      } else {
        toast.error(result.error || "Failed to delete coordinator")
      }
    })
  }

  const handleAssign = () => {
    if (!selectedCoordinator || !selectedTransactionId) return

    startTransition(async () => {
      const result = await assignTransactionToCoordinator({
        transactionId: selectedTransactionId,
        coordinatorId: selectedCoordinator.id,
        brokerageId,
      })
      if (result.success && result.assignment) {
        // The writer ENDS the deal's previous primary coordinator (tc-pool.ts writeCoordinatorAssignment; this dialog keeps no
        // helper), so that row leaves the current list here too instead of showing two coordinators on one deal.
        const txnId = selectedTransactionId
        setAssignments((prev) => [...prev.filter((a) => !(a.transaction_id === txnId && a.is_primary)), result.assignment!])
        toast.success("Transaction assigned successfully")
        setIsAssignOpen(false)
        setSelectedTransactionId("")
      } else {
        toast.error(result.error || "Failed to assign transaction")
      }
    })
  }

  const handleUnassign = (assignmentId: string) => {
    startTransition(async () => {
      const result = await unassignTransactionFromCoordinator(assignmentId)
      if (result.success) {
        setAssignments((prev) => prev.filter((a) => a.id !== assignmentId))
        toast.success("Assignment removed")
      } else {
        toast.error(result.error || "Failed to remove assignment")
      }
    })
  }

  const getCoordinatorAssignments = (coordinatorId: string) => {
    return assignments.filter((a) => a.coordinator_id === coordinatorId)
  }

  const getUnassignedTransactions = () => {
    const assignedIds = new Set(assignments.map((a) => a.transaction_id))
    return transactions.filter((t) => !assignedIds.has(t.id))
  }

  const getUserName = (userId: string | null) => {
    if (!userId) return null
    const user = users.find((u) => u.id === userId)
    return user ? `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.email : null
  }

  const getTransactionById = (id: string) => transactions.find((t) => t.id === id)

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Transaction Coordinators</h1>
          <p className="text-muted-foreground">Manage TC profiles and transaction assignments</p>
        </div>
        <Dialog open={isCreateOpen} onOpenChange={(open) => { setIsCreateOpen(open); if (!open) resetForm() }}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              Add Coordinator
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingCoordinator ? "Edit Coordinator" : "Add Transaction Coordinator"}</DialogTitle>
              <DialogDescription>
                {editingCoordinator
                  ? "Update the coordinator profile settings."
                  : "Create a new TC profile. You can optionally link it to an existing user account."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {!editingCoordinator && (
                <div className="space-y-2">
                  <Label htmlFor="userId">Link to User (Optional)</Label>
                  <Select
                    value={formData.userId || "__none__"}
                    onValueChange={(raw) => {
                      const value = raw === "__none__" ? "" : raw
                      setFormData((prev) => ({ ...prev, userId: value }))
                      if (value) {
                        const user = users.find((u) => u.id === value)
                        if (user && !formData.displayName) {
                          setFormData((prev) => ({
                            ...prev,
                            displayName: `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.email || "",
                          }))
                        }
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select a user or leave blank" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No linked user</SelectItem>
                      {users.map((user) => (
                        <SelectItem key={user.id} value={user.id}>
                          {user.first_name || user.last_name
                            ? `${user.first_name || ""} ${user.last_name || ""}`.trim()
                            : user.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="displayName">Display Name</Label>
                <Input
                  id="displayName"
                  value={formData.displayName}
                  onChange={(e) => setFormData((prev) => ({ ...prev, displayName: e.target.value }))}
                  placeholder="e.g., Jane Smith"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="maxActiveDeals">Max Active Deals</Label>
                <Input
                  id="maxActiveDeals"
                  type="number"
                  min={1}
                  max={100}
                  value={formData.maxActiveDeals}
                  onChange={(e) => setFormData((prev) => ({ ...prev, maxActiveDeals: parseInt(e.target.value) || 25 }))}
                />
                <p className="text-xs text-muted-foreground">
                  Maximum number of transactions this TC can handle at once
                </p>
              </div>
              {editingCoordinator && (
                <div className="flex items-center justify-between">
                  <Label htmlFor="isActive">Active</Label>
                  <Switch
                    id="isActive"
                    checked={formData.isActive}
                    onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, isActive: checked }))}
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setIsCreateOpen(false); resetForm() }}>
                Cancel
              </Button>
              <Button onClick={handleCreateOrUpdate} disabled={isPending || !formData.displayName}>
                {editingCoordinator ? "Save Changes" : "Create Coordinator"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <CoordinatorPoolsCard pools={pools} coordinators={coordinators} />

      {/* Coordinators List */}
      <div className="grid gap-4">
        {coordinators.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <UserCog className="h-12 w-12 mx-auto mb-3 opacity-20" />
              <p className="text-muted-foreground">No transaction coordinators configured yet.</p>
              <p className="text-sm text-muted-foreground mt-1">
                Click "Add Coordinator" to create your first TC profile.
              </p>
            </CardContent>
          </Card>
        ) : (
          coordinators.map((coordinator) => {
            const tcAssignments = getCoordinatorAssignments(coordinator.id)
            const activeCount = tcAssignments.length
            const capacityUsed = (activeCount / coordinator.max_active_deals) * 100
            const isAtCapacity = activeCount >= coordinator.max_active_deals

            return (
              <Card key={coordinator.id} className={!coordinator.is_active ? "opacity-60" : ""}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center">
                        <UserCog className="h-5 w-5 text-blue-600" />
                      </div>
                      <div>
                        <CardTitle className="text-lg flex items-center gap-2">
                          {coordinator.display_name || "Unnamed Coordinator"}
                          {!coordinator.is_active && (
                            <Badge variant="secondary">Inactive</Badge>
                          )}
                          {isAtCapacity && coordinator.is_active && (
                            <Badge variant="destructive" className="gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              At Capacity
                            </Badge>
                          )}
                        </CardTitle>
                        <CardDescription>
                          {getUserName(coordinator.user_id) || "No linked user"}
                          {" | "}
                          {activeCount} / {coordinator.max_active_deals} deals
                        </CardDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingCoordinator(coordinator)
                          setFormData({
                            userId: coordinator.user_id || "",
                            displayName: coordinator.display_name || "",
                            maxActiveDeals: coordinator.max_active_deals,
                            isActive: coordinator.is_active,
                          })
                          setIsCreateOpen(true)
                        }}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-red-600 hover:text-red-700"
                        onClick={() => handleDelete(coordinator.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {/* Capacity Warning */}
                  {capacityUsed > 80 && (
                    <div className="flex items-center gap-2 mb-4 p-2 bg-amber-50 border border-amber-200 rounded-md">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span className="text-sm text-amber-700">
                        This coordinator is at {capacityUsed.toFixed(0)}% capacity. Consider reassigning transactions.
                      </span>
                    </div>
                  )}

                  {/* Assignments */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium flex items-center gap-2">
                        <ClipboardList className="h-4 w-4" />
                        Assigned Transactions ({tcAssignments.length})
                      </h4>
                      <Dialog
                        open={isAssignOpen && selectedCoordinator?.id === coordinator.id}
                        onOpenChange={(open) => {
                          setIsAssignOpen(open)
                          if (open) setSelectedCoordinator(coordinator)
                          else setSelectedTransactionId("")
                        }}
                      >
                        <DialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isAtCapacity || !coordinator.is_active}
                          >
                            <Plus className="h-3 w-3 mr-1" />
                            Assign
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Assign Transaction</DialogTitle>
                            <DialogDescription>
                              Select a transaction to assign to {coordinator.display_name}
                            </DialogDescription>
                          </DialogHeader>
                          <div className="py-4">
                            <Select
                              value={selectedTransactionId}
                              onValueChange={setSelectedTransactionId}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Select a transaction" />
                              </SelectTrigger>
                              <SelectContent>
                                {getUnassignedTransactions().length === 0 ? (
                                  <div className="p-2 text-center text-sm text-muted-foreground">
                                    All transactions are already assigned
                                  </div>
                                ) : (
                                  getUnassignedTransactions().map((txn) => (
                                    <SelectItem key={txn.id} value={txn.id}>
                                      {txn.property_address || "Unknown Address"}
                                    </SelectItem>
                                  ))
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                          <DialogFooter>
                            <Button variant="outline" onClick={() => setIsAssignOpen(false)}>
                              Cancel
                            </Button>
                            <Button onClick={handleAssign} disabled={isPending || !selectedTransactionId}>
                              Assign Transaction
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                    </div>

                    {tcAssignments.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No transactions assigned yet</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Property</TableHead>
                            <TableHead>Stage</TableHead>
                            <TableHead>Close Date</TableHead>
                            <TableHead className="w-20"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {tcAssignments.map((assignment) => {
                            const txn = getTransactionById(assignment.transaction_id)
                            if (!txn) return null
                            return (
                              <TableRow key={assignment.id}>
                                <TableCell className="flex items-center gap-2">
                                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                                  <span className="truncate max-w-48">{txn.property_address || "Unknown"}</span>
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline">{txn.stage || txn.status || "Unknown"}</Badge>
                                </TableCell>
                                <TableCell>
                                  {txn.close_date
                                    ? new Date(txn.close_date).toLocaleDateString()
                                    : "TBD"}
                                </TableCell>
                                <TableCell>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-red-600 hover:text-red-700"
                                    onClick={() => handleUnassign(assignment.id)}
                                    disabled={isPending}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    )}
                    {(() => {
                      // History, not a current assignment: the deals this coordinator's access was ended on (open deals only,
                      // newest first), with who ended it and when. Shown only when there is one.
                      const ended = endedAssignments.filter((e) => e.coordinator_id === coordinator.id && getTransactionById(e.transaction_id)).slice(0, 5)
                      if (ended.length === 0) return null
                      return (
                        <div className="pt-2">
                          <h5 className="text-xs font-medium text-muted-foreground">Access ended</h5>
                          <ul className="mt-1 space-y-1">
                            {ended.map((e) => (
                              <li key={e.id} className="text-xs text-muted-foreground">
                                {getTransactionById(e.transaction_id)?.property_address || "A deal"}: ended {new Date(e.ended_at).toLocaleDateString()}
                                {e.ended_by ? ` by ${getUserName(e.ended_by) ?? "a teammate"}` : ""}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )
                    })()}
                  </div>
                </CardContent>
              </Card>
            )
          })
        )}
      </div>
    </div>
  )
}

// ─── COORDINATOR POOLS (wave 159 round Y, lane Y5, G159-N12) ─────────────────────────────────────────────────────────────────
// The editor for the tenant's TC pool policy (lib/transactions/tc-pool.ts). It sends what a person chose; the save door
// (tc-actions.ts saveTcAssignmentPool) validates every field again, gated, and refuses with plain words. "Half an office" is the
// agent list a person ticks here for each coordinator — nothing reads a name to split an office.

type DraftMember = { coordinatorId: string; weight: number; agentIds: string[]; dealTypes: string[]; leaveText: string }

function draftOf(pool: PoolSettings["current"][string] | undefined) {
  return {
    method: pool?.method ?? "weighted_round_robin",
    fallback: pool?.fallbackCoordinatorId ?? "",
    members: (pool?.members ?? []).map((m) => ({
      coordinatorId: m.coordinatorId,
      weight: m.weight,
      agentIds: [...m.agentIds],
      dealTypes: [...m.dealTypes],
      leaveText: m.unavailable.map((l) => `${l.from} to ${l.to}`).join("\n"),
    })) as DraftMember[],
  }
}

/** "2026-12-24 to 2026-12-31" per line. A line that is not two dates is sent as written, so the door names it. */
function leavesOf(text: string) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(\S+)\s+to\s+(\S+)$/i)
    return m ? { from: m[1], to: m[2] } : { from: l, to: l }
  })
}

function CoordinatorPoolsCard({ pools, coordinators }: { pools: PoolSettings; coordinators: Coordinator[] }) {
  const [scope, setScope] = useState(pools.scopes[0]?.value ?? "")
  const [draft, setDraft] = useState(() => draftOf(pools.current[pools.scopes[0]?.value ?? ""]))
  const [reason, setReason] = useState("")
  const [lastRun, setLastRun] = useState<string[]>([])
  const [isPending, startTransition] = useTransition()
  const nameOf = (id: string) => coordinators.find((c) => c.id === id)?.display_name || "Unnamed coordinator"
  const agentsHere = pools.agents.filter((a) => scope === pools.tenantScope || a.officeId === scope)
  const brokenHere = pools.invalid.find((i) => i.scope === scope)
  const scopeLabel = (value: string) => pools.scopes.find((s) => s.value === value)?.label ?? "An office you do not manage"

  const pickScope = (value: string) => { setScope(value); setDraft(draftOf(pools.current[value])); setReason("") }
  const setMember = (i: number, patch: Partial<DraftMember>) =>
    setDraft((d) => ({ ...d, members: d.members.map((m, j) => (j === i ? { ...m, ...patch } : m)) }))
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  const save = (remove: boolean) => {
    startTransition(async () => {
      const pool = remove ? null : {
        method: draft.method,
        fallbackCoordinatorId: draft.fallback || null,
        members: draft.members.map((m) => ({ coordinatorId: m.coordinatorId, weight: m.weight, agentIds: m.agentIds, dealTypes: m.dealTypes, unavailable: leavesOf(m.leaveText) })),
      }
      const result = await saveTcAssignmentPool({ scope, pool, reason })
      if (result.success) { toast.success(remove ? "Pool turned off" : "Pool saved"); setReason("") }
      else toast.error(result.error || "The pool was not saved")
    })
  }
  const runNow = () => {
    startTransition(async () => {
      const result = await applyTcAssignmentPool()
      if (!result.success) { toast.error(result.error || "The pools did not run"); return }
      const lines = [...(result.assigned ?? []), ...(result.held ?? []), ...(result.failed ?? [])]
      setLastRun(lines.length ? lines : ["Every live deal in your offices already has a coordinator."])
      toast.success(`${result.assigned?.length ?? 0} assigned, ${result.held?.length ?? 0} waiting for a person`)
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ClipboardList className="h-5 w-5" />Coordinator pools</CardTitle>
        <CardDescription>
          Decide who coordinates new deals in each office. A coordinator who is inactive, on leave or at their deal limit is skipped,
          then the fallback coordinator; if nobody can take a deal it waits and your office broker is told.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pools.note && <p className="text-sm text-muted-foreground">{pools.note}</p>}
        {pools.invalid.length > 0 && (
          <div className="text-sm text-amber-700 space-y-1">
            {pools.invalid.map((i) => (
              <p key={i.scope} className="flex items-center gap-1"><AlertTriangle className="h-4 w-4" />{scopeLabel(i.scope)}: this pool could not be read ({i.error}). Its deals wait for a person until it is saved again.</p>
            ))}
          </div>
        )}
        {!pools.canEdit ? (
          <p className="text-sm text-muted-foreground">
            {Object.keys(pools.current).length === 0 ? "No pool is set up." : `Pools are set up for: ${Object.keys(pools.current).map(scopeLabel).join(", ")}.`}
          </p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Office</Label>
                <Select value={scope} onValueChange={pickScope}>
                  <SelectTrigger><SelectValue placeholder="Choose an office" /></SelectTrigger>
                  <SelectContent>
                    {pools.scopes.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}{pools.current[s.value] ? " (pool on)" : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>How deals are shared</Label>
                <Select value={draft.method} onValueChange={(v) => setDraft((d) => ({ ...d, method: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {pools.methods.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {brokenHere && <p className="text-sm text-amber-700">The saved pool for this office could not be read; saving replaces it.</p>}

            <div className="space-y-3">
              {draft.members.map((m, i) => (
                <div key={m.coordinatorId} className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{nameOf(m.coordinatorId)}</span>
                    <Button variant="ghost" size="sm" onClick={() => setDraft((d) => ({ ...d, members: d.members.filter((_, j) => j !== i), fallback: d.fallback === m.coordinatorId ? "" : d.fallback }))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {draft.method === "weighted_round_robin" && (
                    <div className="flex items-center gap-2">
                      <Label className="text-xs">Share of turns (1–100)</Label>
                      <Input className="w-24" type="number" min={1} max={100} value={m.weight} onChange={(e) => setMember(i, { weight: parseInt(e.target.value) || 1 })} />
                    </div>
                  )}
                  {draft.method === "transaction_type" && (
                    <div className="flex flex-wrap gap-3 text-sm">
                      {pools.sides.map((s) => (
                        <label key={s.value} className="flex items-center gap-1">
                          <input type="checkbox" checked={m.dealTypes.includes(s.value)} onChange={() => setMember(i, { dealTypes: toggle(m.dealTypes, s.value) })} />
                          Takes {s.label} deals
                        </label>
                      ))}
                    </div>
                  )}
                  {draft.method === "agent_roster" && (
                    <div className="space-y-1 text-sm">
                      <p className="text-xs text-muted-foreground">The agents whose deals this coordinator works:</p>
                      <div className="grid gap-1 md:grid-cols-2">
                        {agentsHere.map((a) => {
                          const elsewhere = draft.members.find((o, j) => j !== i && o.agentIds.includes(a.id))
                          return (
                            <label key={a.id} className={`flex items-center gap-1 ${elsewhere ? "opacity-50" : ""}`}>
                              <input type="checkbox" disabled={!!elsewhere} checked={m.agentIds.includes(a.id)} onChange={() => setMember(i, { agentIds: toggle(m.agentIds, a.id) })} />
                              {a.name}{elsewhere ? ` (on ${nameOf(elsewhere.coordinatorId)}'s list)` : ""}
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label className="text-xs">Leave (one period per line, e.g. 2026-12-24 to 2026-12-31)</Label>
                    <textarea className="w-full rounded-md border p-2 text-sm" rows={2} value={m.leaveText} onChange={(e) => setMember(i, { leaveText: e.target.value })} />
                  </div>
                </div>
              ))}
              <Select value="" onValueChange={(id) => setDraft((d) => ({ ...d, members: [...d.members, { coordinatorId: id, weight: 1, agentIds: [], dealTypes: [], leaveText: "" }] }))}>
                <SelectTrigger><SelectValue placeholder="Add a coordinator to this pool" /></SelectTrigger>
                <SelectContent>
                  {coordinators.filter((c) => !draft.members.some((m) => m.coordinatorId === c.id)).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.display_name || "Unnamed coordinator"}{c.is_active ? "" : " (inactive)"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Fallback coordinator</Label>
                <Select value={draft.fallback || "__none__"} onValueChange={(v) => setDraft((d) => ({ ...d, fallback: v === "__none__" ? "" : v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None — the deal waits for a person</SelectItem>
                    {coordinators.map((c) => <SelectItem key={c.id} value={c.id}>{c.display_name || "Unnamed coordinator"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Why this change? (kept on the record)</Label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => save(false)} disabled={isPending || !scope || draft.members.length === 0}>Save pool</Button>
              {pools.current[scope] && <Button variant="outline" onClick={() => save(true)} disabled={isPending}>Turn this pool off</Button>}
              <Button variant="secondary" onClick={runNow} disabled={isPending}>Assign waiting deals now</Button>
            </div>
            {lastRun.length > 0 && (
              <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">{lastRun.map((l, i) => <li key={i}>{l}</li>)}</ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
