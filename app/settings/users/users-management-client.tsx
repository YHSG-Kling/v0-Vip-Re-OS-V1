"use client"

import { useState, useTransition, type ReactNode } from "react"
import { updateUser, revokeMemberAccess } from "@/app/actions/admin/update-user"
import { seatableUserTypes, userTypeLabel } from "@/lib/kernel/tier-role-matrix"
import { assignResponsibilityAction, endResponsibilityAction, type ResponsibilityBoard } from "@/app/dashboard/settings/offices/actions"
import { setSeatSpendCapAction, type SeatLedgerView, type BillingAdminView } from "@/app/actions/billing"
import { SeatPurchasePanel } from "@/app/dashboard/admin/billing/seat-door-card"
import { InviteUserButton } from "@/app/dashboard/admin/users/invite-user-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Search, Pencil, Trash2, Loader2, User } from "lucide-react"
import { useRouter } from "next/navigation"

type UserRow = {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  user_type: string | null
  created_at: string
  brokerage_id: string | null
}

const ROLE_COLORS: Record<string, string> = {
  admin: "bg-red-100 text-red-800",
  superadmin: "bg-red-100 text-red-800",
  broker: "bg-purple-100 text-purple-800",
  broker_admin: "bg-purple-100 text-purple-800",
  agent: "bg-blue-100 text-blue-800",
  tc: "bg-green-100 text-green-800",
  isa: "bg-orange-100 text-orange-800",
  compliance_officer: "bg-yellow-100 text-yellow-800",
  lender: "bg-cyan-100 text-cyan-800",
  vendor: "bg-gray-100 text-gray-800",
  contact: "bg-slate-100 text-slate-800",
}

interface Props {
  users: UserRow[]
  currentUserId: string
  brokerageId: string | null | undefined
  /** Caller's user_type — forwarded to the tier-aware invite dialog. */
  callerRole: string
  /** brokerages.plan_tier — drives the invitable/assignable role menu. */
  tier: string | null
  /**
   * The user_type values users_user_type_check actually admits, read server-side.
   * The menu is intersected with it so it can never offer a value the column
   * would refuse — an INSERT/UPDATE naming one is refused ENTIRELY (CLAUDE.md §3).
   * Omitted ⇒ the full product menu (the pre-existing behaviour).
   */
  storableUserTypes?: readonly string[] | null; /** wave 156Q: the session tenant's noun, resolved once by the server page. */ words?: { payer: string }
}

export function UsersManagementClient({ users: initialUsers, currentUserId, brokerageId, callerRole, tier, storableUserTypes, words }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [users, setUsers] = useState<UserRow[]>(initialUsers)
  const [search, setSearch] = useState("")
  const [editingUser, setEditingUser] = useState<UserRow | null>(null)
  const [deletingUser, setDeletingUser] = useState<UserRow | null>(null)
  const [editRole, setEditRole] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The SAME matrix as the invite path. A tier no longer withholds any user type
  // (owner, 2026-08-22 — it caps HOW MANY seats, not which), so what this filter
  // still removes is a value the DATABASE cannot store.
  const assignableRoles = seatableUserTypes(tier, storableUserTypes)

  const filtered = users.filter(u => {
    const q = search.toLowerCase()
    return (
      u.email?.toLowerCase().includes(q) ||
      u.first_name?.toLowerCase().includes(q) ||
      u.last_name?.toLowerCase().includes(q) ||
      u.user_type?.toLowerCase().includes(q)
    )
  })

  // Role changes ride the guarded server action (tier matrix + brokerage scope +
  // RBAC sync + audit ledger) — never a raw client-side users update, which
  // bypassed tierAllowsRole/seatCheck and left no audit trail.
  async function handleUpdateRole() {
    if (!editingUser || !editRole) return
    setSaving(true)
    setError(null)

    const result = await updateUser({ userId: editingUser.id, updates: { user_type: editRole } })
    if (!result.success) {
      setError(result.error ?? "Could not update role")
      setSaving(false)
      return
    }

    setUsers(prev => prev.map(u => u.id === editingUser.id ? { ...u, user_type: editRole } : u))
    setEditingUser(null)
    setSaving(false)
  }

  // Deactivation is the honest offboarding rail: it frees the seat (the ONE count
  // excludes suspended users), keeps the user's records for reassignment, and lands
  // in the action ledger. WAVE 159 QZ (QC1): through the ONE removal door
  // (revokeMemberAccess) — the status flip alone left the person's office / team
  // placements and any pending invitation active.
  async function handleDelete() {
    if (!deletingUser) return
    setSaving(true)
    setError(null)

    const result = await revokeMemberAccess({ userId: deletingUser.id, reason: "deactivated from People and roles" })
    if (!result.success) {
      setError(result.error ?? "Could not deactivate user")
      setSaving(false)
      return
    }

    setUsers(prev => prev.filter(u => u.id !== deletingUser.id))
    setDeletingUser(null)
    setSaving(false)
    startTransition(() => router.refresh())
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">People and roles</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage roles and access for {users.length} user{users.length !== 1 ? "s" : ""} in {words?.payer ?? "your account"}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Pending invites live on the admin console's invitations list —
              linked here so the invite lifecycle is one click away. */}
          <Button variant="outline" size="sm" asChild>
            <a href="/dashboard/admin/users/invitations">Pending invitations</a>
          </Button>
          {/* Tier-aware invite — the same seat-gated dialog as /dashboard/admin/users.
              This surface previously had NO invite path at all. */}
          <InviteUserButton callerRole={callerRole} brokerageId={brokerageId} tier={tier} />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search users..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {/* MOBILE ADAPTS, never merely shrinks (owner, wave 141; lane 141I): below md the seat list is a
              card list with the same two actions; the table below is the ≥ md rendering. One data source,
              one pair of handlers, two layouts. */}
          <div className="md:hidden divide-y">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No users found</p>
            ) : (
              filtered.map(u => (
                <div key={u.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium truncate">
                        {[u.first_name, u.last_name].filter(Boolean).join(" ") || "—"}
                      </span>
                      {u.id === currentUserId && (
                        <Badge variant="outline" className="text-xs">You</Badge>
                      )}
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${ROLE_COLORS[u.user_type ?? "agent"] ?? "bg-gray-100 text-gray-800"}`}>
                        {userTypeLabel(u.user_type ?? "agent")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{u.email}</p>
                    <p className="text-xs text-muted-foreground">
                      Joined {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setEditingUser(u)
                        setEditRole(u.user_type ?? "agent")
                        setError(null)
                      }}
                      disabled={u.id === currentUserId}
                      title="Edit role"
                      aria-label="Edit role"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setDeletingUser(u)
                        setError(null)
                      }}
                      disabled={u.id === currentUserId}
                      className="text-destructive hover:text-destructive"
                      title="Remove user"
                      aria-label="Remove user"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                    No users found
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map(u => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center">
                          <User className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <span className="font-medium">
                          {[u.first_name, u.last_name].filter(Boolean).join(" ") || "—"}
                        </span>
                        {u.id === currentUserId && (
                          <Badge variant="outline" className="text-xs">You</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{u.email}</TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${ROLE_COLORS[u.user_type ?? "agent"] ?? "bg-gray-100 text-gray-800"}`}>
                        {userTypeLabel(u.user_type ?? "agent")}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setEditingUser(u)
                            setEditRole(u.user_type ?? "agent")
                            setError(null)
                          }}
                          disabled={u.id === currentUserId}
                          title="Edit role"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setDeletingUser(u)
                            setError(null)
                          }}
                          disabled={u.id === currentUserId}
                          className="text-destructive hover:text-destructive"
                          title="Remove user"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </CardContent>
      </Card>

      {/* Edit Role Dialog */}
      <Dialog open={!!editingUser} onOpenChange={open => !open && setEditingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User Role</DialogTitle>
            <DialogDescription>
              Change the role for {editingUser?.email}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={editRole} onValueChange={setEditRole}>
                <SelectTrigger>
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map(t => (
                    <SelectItem key={t} value={t}>{userTypeLabel(t)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingUser(null)} disabled={saving}>Cancel</Button>
            <Button onClick={handleUpdateRole} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deletingUser} onOpenChange={open => !open && setDeletingUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate User</DialogTitle>
            <DialogDescription>
              Deactivate {deletingUser?.email}? They lose access immediately and their seat is freed.
              Their contacts, deals, and history are kept so you can reassign them.
            </DialogDescription>
          </DialogHeader>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingUser(null)} disabled={saving}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Deactivate User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// BUSINESS ADMINISTRATION (wave 159 round QZ, lane QC1 — gates QZ07, QZ35 and the users/seat half of QZ31). ONE tenant hub that
// links and upgrades the settings routes it sits over: who is in the workspace and in what state (invited, active, suspended,
// removed), which seat each person holds and who pays for it, who covers which desk in which office or team (several people per
// role, primary and backup, with dates), the plan, the revenue seats the bill is based on, buying seats with the proration and
// renewal shown before any charge, invoices, the payer, and the routes for offices, teams, territories, routing and the TC desk.
// Every number comes from a server door (getSeatLedgerAction / getBillingAdminAction / getResponsibilityBoardAction) — none is
// computed here — and every write is a guarded server action. Nothing on this screen prints an id or a raw role key.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const usdLabel = (cents: number | null | undefined) => (typeof cents === "number" ? `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—")
const dateLabel = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—")

type LedgerRow = NonNullable<SeatLedgerView["ledger"]>["rows"][number]

const STATE_COPY: Record<string, { label: string; tone: string }> = {
  active:         { label: "Active", tone: "bg-vip-success/10 text-vip-success" },
  invited:        { label: "Invited", tone: "bg-vip-blue/10 text-vip-marine" },
  invite_expired: { label: "Invite expired", tone: "bg-vip-caution/10 text-vip-ink" },
  invite_revoked: { label: "Invite revoked", tone: "bg-vip-caution/10 text-vip-ink" },
  suspended:      { label: "Access removed", tone: "bg-muted text-muted-foreground" },
  inactive:       { label: "Inactive", tone: "bg-muted text-muted-foreground" },
  removed:        { label: "Removed", tone: "bg-muted text-muted-foreground" },
}

function seatCopy(r: LedgerRow, payerName: string): string {
  if (r.seatClass === "revenue") {
    if (r.payer === "sponsored") return `Revenue seat · sponsored by ${payerName}`
    if (r.payer === "account_holder") return "Revenue seat · account holder"
    return `Revenue seat · billed to ${payerName}`
  }
  if (r.seatClass === "account") return "Account holder · covered by the plan"
  if (r.seatClass === "staff") return "Staff · never billed"
  if (r.seatClass === "partner") return "Partner · no seat"
  if (r.state === "invite_revoked") return "Seat released · not billed"
  return "Not counted"
}

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "caution" }) {
  return (
    <div className="min-w-0 rounded-lg border border-vip-sand bg-white p-3 sm:p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone === "caution" ? "text-vip-caution" : "text-vip-midnight"}`}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  )
}

function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <h2 id={id} className="font-display text-lg font-semibold text-vip-midnight">{title}</h2>
      {children}
    </div>
  )
}

export function BusinessAdminHub({ ledger, billing, board, viewerId }: { ledger: SeatLedgerView; billing: BillingAdminView; board: ResponsibilityBoard; viewerId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [removing, setRemoving] = useState<LedgerRow | null>(null)
  const L = ledger.ledger
  const payerName = billing.payerName ?? "this account"
  const limit = billing.ok ? billing.seatLimit : null
  const over = L && limit !== null && L.revenueSeats > limit
  const run = (fn: () => Promise<{ ok?: boolean; success?: boolean; error?: string }>, done: string) => start(async () => {
    const r = await fn()
    const ok = r.ok === true || r.success === true
    setNotice({ ok, text: ok ? done : r.error ?? "That change was refused." })
    if (ok) router.refresh()
  })
  const rolesInUse = new Map<string, number>()
  for (const r of L?.rows ?? []) if (r.state !== "removed" && r.state !== "suspended" && r.state !== "inactive") for (const role of r.roles) rolesInUse.set(role, (rolesInUse.get(role) ?? 0) + 1)

  return (
    <div className="space-y-8" data-testid="business-admin-hub">
      <header className="rounded-xl bg-vip-midnight px-5 py-5 text-vip-porcelain sm:px-6">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-vip-champagne">Settings</p>
        <h1 className="font-display mt-1 text-2xl font-semibold sm:text-3xl">Business administration</h1>
        <p className="mt-1 max-w-3xl text-sm text-vip-porcelain/80">
          People, roles, seats and billing for {payerName}. {ledger.scope === "scoped" ? "You see the offices and teams you lead." : "You see everyone in this account."}
        </p>
        <nav aria-label="Business administration sections" className="mt-4 flex flex-wrap gap-2 text-xs">
          {[["people", "People and seats"], ["assignments", "Roles and assignments"], ["subscription", "Subscription and seats"], ["invoices", "Invoices"], ["structure", "Offices, teams and routing"]].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-full border border-vip-blue px-3 py-1 text-vip-porcelain hover:bg-vip-marine focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-champagne">{label}</a>
          ))}
        </nav>
      </header>

      {notice && <p role={notice.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-sm ${notice.ok ? "bg-vip-success/10 text-vip-success" : "bg-vip-caution/10 text-vip-ink"}`}>{notice.text}</p>}

      {!ledger.ok || !L ? (
        <p role="alert" className="rounded-md border border-vip-sand bg-white p-4 text-sm text-vip-caution">Seats could not be shown: {ledger.error ?? "the seat ledger could not be read"}. Nothing below is a count until it can be.</p>
      ) : (
        <section aria-labelledby="people" className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Revenue seats" value={limit !== null ? `${L.revenueSeats} of ${limit}` : String(L.revenueSeats)} tone={over ? "caution" : undefined}
              note={`${L.revenueActive} active · ${L.revenueInvited} invited and holding a seat. Each person counts once.`} />
            <Stat label="Sponsored seats" value={String(L.sponsoredSeats)} note={`Paid by ${payerName} for its agents · ${L.accountHolderSeats} account holder seat${L.accountHolderSeats === 1 ? "" : "s"}.`} />
            <Stat label="Staff" value={String(L.staffSeats)} note="Admins, coordinators, compliance and ISA staff are never billed." />
            <Stat label="Not counted" value={String(L.notCounted)} note={`Access removed, inactive, or invitation revoked. ${L.extraAssignmentsAbsorbed} extra role${L.extraAssignmentsAbsorbed === 1 ? "" : "s"} on seated people added no charge.`} />
          </div>
          <SectionHeading id="people" title="People and seats">
            <a href="/dashboard/admin/users/invitations" className="text-sm font-medium text-vip-blue underline-offset-2 hover:underline">Invitations</a>
          </SectionHeading>
          <div className="overflow-hidden rounded-lg border border-vip-sand bg-white">
            <ul className="divide-y divide-vip-sand">
              {L.rows.length === 0 && <li className="p-4 text-sm text-muted-foreground">Nobody is seated in your scope yet. Invite your first teammate from People and roles below.</li>}
              {L.rows.map((r) => {
                const st = STATE_COPY[r.state] ?? STATE_COPY.active
                const place = [r.locationId ? ledger.officeNames[r.locationId] : null, r.teamId ? ledger.teamNames[r.teamId] : null].filter(Boolean).join(" · ")
                const canRemove = r.userId !== viewerId && r.state !== "suspended" && r.state !== "removed" && r.state !== "inactive" && r.seatClass !== "none"
                return (
                  <li key={r.userId} className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,2fr)_9rem] sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-vip-ink">{r.name}{r.userId === viewerId ? <span className="ml-2 rounded border border-vip-sand px-1.5 text-xs text-muted-foreground">You</span> : null}</p>
                      <p className="truncate text-xs text-muted-foreground">{r.email ?? "No email on file"}{place ? ` · ${place}` : ""}</p>
                    </div>
                    <div className="min-w-0 text-sm text-vip-ink">
                      {r.roles.length ? r.roles.map(userTypeLabel).join(", ") : "No role"}
                      {r.seatClass === "revenue" && r.roles.length > 1 && <p className="text-xs text-muted-foreground">{r.roles.length} roles · still one seat</p>}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${st.tone}`}>
                        {st.label}{r.invite?.status === "pending" && r.invite.expiresAt ? ` · expires ${dateLabel(r.invite.expiresAt)}` : ""}
                      </span>
                      <p className="text-xs text-muted-foreground">{seatCopy(r, payerName)}</p>
                      {r.state === "invite_revoked" && r.countsTowardLimit && <p className="text-xs text-vip-caution">The invitation was revoked but the seat is still held — remove access to free it.</p>}
                      {r.deactivatedProducerStillSeated && <p className="text-xs text-vip-caution">Agent record switched off — still billed until access is removed.</p>}
                    </div>
                    <div className="sm:text-right">
                      {canRemove && (
                        <Button variant="outline" size="sm" disabled={pending} onClick={() => setRemoving(r)} aria-label={`Remove access for ${r.name}`}>Remove access</Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}

      <section aria-labelledby="assignments" className="space-y-4">
        <SectionHeading id="assignments" title="Roles and assignments">
          <span className="text-xs text-muted-foreground">A role is what a person is; an assignment is where they cover it. Several people may hold one role.</span>
        </SectionHeading>
        {rolesInUse.size > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Roles in use">
            {[...rolesInUse.entries()].sort((a, b) => b[1] - a[1]).map(([role, n]) => (
              <li key={role} className="rounded-full border border-vip-sand bg-white px-3 py-1 text-xs text-vip-ink">{userTypeLabel(role)} <span className="font-semibold">{n}</span></li>
            ))}
          </ul>
        )}
        {!board.ok ? (
          <p role="alert" className="rounded-md border border-vip-sand bg-white p-4 text-sm text-vip-caution">Assignments could not be shown: {board.error ?? "they could not be read"}.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {board.roles.map((r) => <ResponsibilityCard key={r.role} role={r} board={board} pending={pending} run={run} />)}
          </div>
        )}
      </section>

      <section aria-labelledby="subscription" className="space-y-4">
        <SectionHeading id="subscription" title="Subscription and seats">
          <a href="/settings/billing" className="text-sm font-medium text-vip-blue underline-offset-2 hover:underline">Plans, usage and payment method</a>
        </SectionHeading>
        {!billing.ok ? (
          <p className="rounded-md border border-vip-sand bg-white p-4 text-sm text-muted-foreground">{billing.error ?? "Billing is managed by this account's owner or billing admin."}</p>
        ) : (
          <div className="space-y-4 rounded-lg border border-vip-sand bg-white p-4">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Plan</dt><dd className="font-medium text-vip-ink">{billing.tierLabel ?? "Not set"}{billing.status ? ` · ${billing.status === "trialing" ? "trial" : billing.status === "past_due" ? "payment past due" : billing.status}` : ""}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Renews</dt><dd className="font-medium text-vip-ink">{billing.cancelAt ? `Ends ${dateLabel(billing.cancelAt)}` : dateLabel(billing.renewsOn)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Paid by</dt><dd className="font-medium text-vip-ink">{payerName} (sponsor of record)</dd></div>
              <div><dt className="text-xs text-muted-foreground">Payment mode</dt><dd className="font-medium text-vip-ink">{billing.mode === "sandbox" ? "Test (sandbox)" : billing.mode === "live" ? "Live" : "Off in this environment"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Revenue seats in use</dt><dd className="font-medium text-vip-ink">{billing.seatsInUse ?? "—"}{billing.seatLimit !== null ? ` of ${billing.seatLimit}` : " (custom)"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Seat packages</dt><dd className="font-medium text-vip-ink">{billing.seatPackages}{billing.packageSize ? ` × ${billing.packageSize} seats` : ""}{billing.packagePriceCents !== null ? ` · ${usdLabel(billing.packagePriceCents)} a month each` : ""}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-muted-foreground">Monthly seat-spend cap</dt><dd className="font-medium text-vip-ink">{billing.capCents === null ? "None recorded — live seat purchases are refused until one is set" : usdLabel(billing.capCents)}</dd></div>
            </dl>
            {billing.canSetCap && <SpendCapForm current={billing.capCents} pending={pending} run={run} />}
            {billing.packagesOnSale && billing.packageSize && billing.packagePriceCents !== null ? (
              <SeatPurchasePanel currentPackages={billing.seatPackages} packageSize={billing.packageSize} priceCents={billing.packagePriceCents} onDone={() => router.refresh()} />
            ) : (
              <p className="text-xs text-muted-foreground">Seat packages for this plan are not on sale yet — contact us to add seats.</p>
            )}
            <div>
              <h3 className="text-sm font-semibold text-vip-ink">Seat purchase receipts</h3>
              {billing.receipts.length === 0 ? <p className="text-xs text-muted-foreground">No seat purchases yet.</p> : (
                <ul className="mt-1 divide-y divide-vip-sand text-sm">
                  {billing.receipts.map((x) => (
                    <li key={x.reference} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span>{dateLabel(x.at)} · seat packages {x.fromPackages ?? "—"} → {x.toPackages ?? "—"} · {x.mode === "sandbox" ? "test purchase" : x.mode === "live" ? "live purchase" : "purchase"}</span>
                      <span className="text-muted-foreground">{x.status === "executed" ? `${usdLabel(x.proratedNetCents)} on the next invoice` : "not completed"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="invoices" className="space-y-3">
        <SectionHeading id="invoices" title="Invoices" />
        {!billing.ok ? <p className="text-sm text-muted-foreground">Invoices are shown to this account's owner or billing admin.</p> : billing.invoices.length === 0 ? (
          <p className="rounded-md border border-vip-sand bg-white p-4 text-sm text-muted-foreground">No invoices yet — your first one is issued when your plan renews.</p>
        ) : (
          <ul className="divide-y divide-vip-sand rounded-lg border border-vip-sand bg-white text-sm">
            {billing.invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="text-vip-ink">{dateLabel(i.date)}</span>
                <span className="font-medium text-vip-ink">{usdLabel(i.amountCents)}</span>
                <span className="text-muted-foreground">{i.status === "paid" ? "Paid" : i.status === "open" ? "Due" : i.status === "void" ? "Voided" : i.status === "uncollectible" ? "Uncollectible" : i.status === "draft" ? "Draft" : "—"}</span>
                {i.pdfUrl ? <a href={i.pdfUrl} className="text-vip-blue underline-offset-2 hover:underline" target="_blank" rel="noreferrer">Download PDF</a> : <span className="text-muted-foreground">No PDF yet</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="structure" className="space-y-3">
        <SectionHeading id="structure" title="Offices, teams and routing" />
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["/dashboard/settings/offices", "Offices", "Place people in an office and name each office's head."],
            ["/dashboard/settings/teams", "Teams", "Team rosters and each team's lead."],
            ["/dashboard/settings/territories", "Territories", "The areas each office and agent covers."],
            ["/dashboard/admin/assignment-rules", "Lead routing", "How new leads reach the right person."],
            ["/dashboard/settings/team/tc", "Transaction coordinator desk", "Coordinators, their capacity and their deals."],
            ["/dashboard/admin/billing", "Office billing", "Each office's seats and the vendors it sponsors."],
            ["/settings/phone", "Website and telephone", "Each office's, team's and agent's website, number and domain — what is live, pending or on hold, and who does the next step."],
          ].map(([href, title, note]) => (
            <li key={href}><a href={href} className="block h-full rounded-lg border border-vip-sand bg-white p-4 hover:border-vip-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"><span className="font-medium text-vip-midnight">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{note}</span></a></li>
          ))}
        </ul>
      </section>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove access for {removing?.name}?</DialogTitle>
            <DialogDescription>
              They are signed out of the workspace, their office and team placements end, any pending invitation is revoked{removing?.seatClass === "revenue" ? ", and their revenue seat is freed" : ""}. Their contacts, deals and history are kept so you can reassign them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={pending}>Keep access</Button>
            <Button variant="destructive" disabled={pending} onClick={() => { const r = removing; setRemoving(null); if (r) run(() => revokeMemberAccess({ userId: r.userId, reason: "removed from Business administration" }), `${r.name}'s access was removed.`) }}>Remove access</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SpendCapForm({ current, pending, run }: { current: number | null; pending: boolean; run: (fn: () => Promise<{ ok?: boolean; error?: string }>, done: string) => void }) {
  const [dollars, setDollars] = useState(current === null ? "" : String(Math.round(current / 100)))
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const v = dollars.trim(); run(() => setSeatSpendCapAction(v === "" ? null : Math.round(Number(v) * 100)), v === "" ? "The seat-spend cap was cleared." : `The seat-spend cap is now $${v} a month.`) }}>
      <div>
        <Label htmlFor="seat-cap" className="text-xs">Monthly seat-spend cap (dollars)</Label>
        <Input id="seat-cap" inputMode="numeric" className="h-8 w-36" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="No cap" />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>Save cap</Button>
    </form>
  )
}

function ResponsibilityCard({ role, board, pending, run }: { role: ResponsibilityBoard["roles"][number]; board: ResponsibilityBoard; pending: boolean; run: (fn: () => Promise<{ ok?: boolean; error?: string }>, done: string) => void }) {
  const [userId, setUserId] = useState("")
  const [where, setWhere] = useState(board.aggregate ? "tenant:" : board.offices[0] ? `location:${board.offices[0].id}` : board.teams[0] ? `team:${board.teams[0].id}` : "")
  const [standing, setStanding] = useState("primary")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  // A human ISA (owner ruling OC-5) is a person typed isa; the AI ISA is the platform's system identity and is never assigned here.
  const label = role.role === "isa" ? "Human ISA" : userTypeLabel(role.role)
  const lower = role.role === "isa" ? "human ISA" : label.toLowerCase()
  const people = role.eligible.length
  return (
    <div className="space-y-3 rounded-lg border border-vip-sand bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium text-vip-midnight">{label}</h3>
        <span className="text-xs text-muted-foreground">{people} {people === 1 ? "person holds" : "people hold"} this role</span>
      </div>
      {role.holders.length === 0 ? <p className="text-xs text-muted-foreground">No office or team has a {lower} assigned yet.</p> : (
        <ul className="divide-y divide-vip-sand text-sm">
          {role.holders.map((h) => (
            <li key={`${h.membershipId}-${h.standing}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="text-vip-ink">{h.name} <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${h.standing === "primary" ? "bg-vip-blue/10 text-vip-marine" : "bg-vip-sand/60 text-vip-ink"}`}>{h.standing === "primary" ? "Primary" : "Backup"}</span></span>
              <span className="text-xs text-muted-foreground">{h.scopeLabel} · from {dateLabel(h.effectiveFrom)}{h.effectiveTo ? ` to ${dateLabel(h.effectiveTo)}` : ""}</span>
              <Button variant="ghost" size="sm" className="h-9 px-3 text-xs" disabled={pending} onClick={() => run(() => endResponsibilityAction({ membershipId: h.membershipId, role: role.role }), `${h.name} no longer covers ${lower} for ${h.scopeLabel}.`)}>End</Button>
            </li>
          ))}
        </ul>
      )}
      {people === 0 ? <p className="text-xs text-muted-foreground">{role.role === "isa" ? "Nobody here is a human ISA. The AI ISA works every lead on its own and needs no assignment." : "Nobody holds this role yet — invite one from People and roles, or change a person's role first."}</p> : (
        <form className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-6" onSubmit={(e) => {
          e.preventDefault()
          const [scope, id] = where.split(":")
          run(() => assignResponsibilityAction({ userId, role: role.role, standing, scope, locationId: scope === "location" ? id : null, teamId: scope === "team" ? id : null, effectiveFrom: from || null, effectiveTo: to || null }), `${label} assigned.`)
        }}>
          <label className="col-span-2 flex flex-col gap-1 sm:col-span-3"><span className="text-muted-foreground">Person</span>
            <select className="h-9 rounded border bg-white px-2" value={userId} onChange={(e) => setUserId(e.target.value)} required>
              <option value="">Choose…</option>
              {role.eligible.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
            </select></label>
          <label className="col-span-2 flex flex-col gap-1 sm:col-span-3"><span className="text-muted-foreground">Covers</span>
            <select className="h-9 rounded border bg-white px-2" value={where} onChange={(e) => setWhere(e.target.value)} required>
              {board.aggregate && <option value="tenant:">Every office and team</option>}
              {board.offices.map((o) => <option key={o.id} value={`location:${o.id}`}>{o.name}</option>)}
              {board.teams.map((t) => <option key={t.id} value={`team:${t.id}`}>{t.name}</option>)}
            </select></label>
          <label className="col-span-2 flex flex-col gap-1 sm:col-span-2"><span className="text-muted-foreground">Standing</span>
            <select className="h-9 rounded border bg-white px-2" value={standing} onChange={(e) => setStanding(e.target.value)}>
              <option value="primary">Primary</option><option value="backup">Backup</option>
            </select></label>
          <label className="flex flex-col gap-1 sm:col-span-2"><span className="text-muted-foreground">From</span><input type="date" className="h-9 rounded border px-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex flex-col gap-1 sm:col-span-2"><span className="text-muted-foreground">Until</span><input type="date" className="h-9 rounded border px-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <div className="col-span-2 flex items-end sm:col-span-6"><Button type="submit" size="sm" disabled={pending || !userId || !where}>Assign {lower}</Button></div>
        </form>
      )}
    </div>
  )
}
