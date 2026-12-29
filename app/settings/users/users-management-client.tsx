"use client"

import { useState, useTransition, type ReactNode } from "react"
import { updateUser, revokeMemberAccess } from "@/app/actions/admin/update-user"
import { seatableUserTypes, userTypeLabel, NO_SEAT_CAP_WORDS } from "@/lib/kernel/tier-role-matrix"
import { assignResponsibilityAction, endResponsibilityAction, type ResponsibilityBoard } from "@/app/dashboard/settings/offices/actions"
import { setSeatSpendCapAction, type SeatLedgerView, type BillingAdminView } from "@/app/actions/billing"
import { SeatPurchasePanel } from "@/app/dashboard/admin/billing/seat-door-card"
import { InviteUserButton } from "@/app/dashboard/admin/users/invite-user-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
import { Search, Pencil, Loader2, AlertTriangle } from "lucide-react"
import { useRouter } from "next/navigation"
import { pluralize } from "@/lib/utils"

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE ONE PEOPLE LIST (wave 159 round QZ, lane FI — the review: "the page shows the same 16 people twice … which list to act in
// is unclear, and they disagree"). Settings → Business administration listed everyone TWICE: the hub's "People and seats" (seat,
// state, payer, Remove access) and, further down, "People and roles" (role edit, a trash icon) read from a SECOND, unscoped
// `users` query — so a team lead, whose seat ledger the door already narrows to the teams they lead, was handed the WHOLE tenant
// roster with edit and delete buttons (owner ruling: a team lead sees and manages only their own team, never the tenant roster).
//
// MERGED (CLAUDE.md §1.1): this component is the survivor. Its rows are the seat ledger's rows (app/actions/billing.ts
// getSeatLedgerAction — tenant from the SESSION, scoped by resolveViewerHierarchy, fail closed), and it carries BOTH action sets:
// the role change (updateUser — the guarded tier-matrix door) and Remove access (revokeMemberAccess — the ONE revocation door).
// TOMBSTONE: the hub's own list that stood in BusinessAdminHub below is deleted — its rows, chips and seat words live here; the
// page's second roster read (`users` … `.eq("brokerage_id", brokerageId)`) is deleted from app/settings/users/page.tsx.
// Below lg the list is stacked cards (a four-column row cut names to "Bianca Or…" at 768); from lg it is a table.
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

const isClientRow = (r: LedgerRow) => r.seatClass === "none" && r.roles.includes("contact")

/** What the seat line says. "Not counted" is said ONLY of the rows the "Not counted" tile counts (`notCounted`, computed on the
 *  server with lib/kernel/seat-usage.ts isNotCountedRow) — a client with portal access is a client, not "not counted". */
function seatCopy(r: LedgerRow, payerName: string, notCounted: boolean): string {
  if (notCounted) return r.state === "invite_revoked" ? "Not counted · seat released" : "Not counted · access removed"
  if (r.seatClass === "revenue") {
    if (r.payer === "sponsored") return `Revenue seat · sponsored by ${payerName}`
    if (r.payer === "account_holder") return "Revenue seat · account holder"
    return `Revenue seat · billed to ${payerName}`
  }
  if (r.seatClass === "account") return "Account holder · covered by the plan"
  if (r.seatClass === "staff") return "Staff · never billed"
  if (r.seatClass === "partner") return "Partner · no seat"
  if (isClientRow(r)) return "Client · portal access, no seat"
  return "No seat"
}

/** The roster's headcount, in the words the review asked for: members, partners and clients are different kinds of access. */
function rosterSummary(rows: LedgerRow[], notCountedIds: ReadonlySet<string>): { listed: number; members: number; partners: number; clients: number; notCounted: number; sentence: string } {
  const notCounted = rows.filter((r) => notCountedIds.has(r.userId)).length
  const live = rows.filter((r) => !notCountedIds.has(r.userId))
  const partners = live.filter((r) => r.seatClass === "partner").length
  const clients = live.filter(isClientRow).length
  const members = live.length - partners - clients
  const parts = [pluralize(members, "brokerage member"), pluralize(partners, "partner"), pluralize(clients, "client")]
  const sentence = `${pluralize(live.length, "person", "people")} with access: ${parts.join(", ")}${notCounted ? ` · ${notCounted} no longer active` : ""}`
  return { listed: rows.length, members, partners, clients, notCounted, sentence }
}

interface Props {
  /** The seat ledger's rows for this viewer — already narrowed to their scope by the door (a team lead: their own team). */
  ledger: SeatLedgerView
  /** userIds the "Not counted" tile counts (server-side isNotCountedRow), so the rows and the tile say the same thing. */
  notCountedIds: string[]
  currentUserId: string
  /** brokerages.plan_tier — drives the assignable role menu. */
  tier: string | null
  /**
   * The user_type values users_user_type_check actually admits, read server-side.
   * The menu is intersected with it so it can never offer a value the column
   * would refuse — an INSERT/UPDATE naming one is refused ENTIRELY (CLAUDE.md §3).
   * Omitted ⇒ the full product menu (the pre-existing behaviour).
   */
  storableUserTypes?: readonly string[] | null
  /** wave 156Q: the session tenant's noun, resolved once by the server page. */
  words?: { payer: string }
}

export function UsersManagementClient({ ledger, notCountedIds, currentUserId, tier, storableUserTypes, words }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<LedgerRow | null>(null)
  const [removing, setRemoving] = useState<LedgerRow | null>(null)
  const [editRole, setEditRole] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const payerName = words?.payer ?? "your account"
  const L = ledger.ledger
  const notCounted = new Set(notCountedIds)
  // Role changes and removals are made from the WHOLE-tenant view only. A scoped viewer (a team lead, an office's broker) is
  // shown their people and who makes those changes — the doors (updateUser / revokeMemberAccess) refuse them anyway, and a
  // button that can only be refused is not an action.
  const canManage = rolesChangeableIn(ledger)

  // The SAME matrix as the invite path. A tier no longer withholds any user type
  // (owner, 2026-08-22 — it caps HOW MANY seats, not which), so what this filter
  // still removes is a value the DATABASE cannot store.
  const assignableRoles = seatableUserTypes(tier, storableUserTypes)

  if (!ledger.ok || !L) {
    return (
      <section aria-labelledby="people" className="space-y-3">
        <h2 id="people" className="font-display text-lg font-semibold text-vip-midnight">People and seats</h2>
        <div role="alert" className="rounded-lg border border-vip-sand bg-white p-4 text-sm">
          <p className="font-medium text-vip-ink">We couldn&apos;t load your people and seats right now. Nothing was changed.</p>
          <p className="mt-1 text-muted-foreground">{ledger.error ?? "The seat ledger could not be read."}</p>
          {/* Its own line, so the withheld count is stated on its own (wave 159 QZ, lane FP2 — rendered-empty-states census). */}
          <p className="mt-1 text-muted-foreground">No count is shown until it can be.</p>
          <a href="/settings/users" className="mt-3 inline-flex min-h-touch items-center rounded-md border border-vip-sand px-4 font-medium text-vip-midnight hover:bg-vip-porcelain">Try again</a>
        </div>
      </section>
    )
  }

  const q = search.trim().toLowerCase()
  const filtered = L.rows.filter((r) => !q || r.name.toLowerCase().includes(q) || (r.email ?? "").toLowerCase().includes(q) || r.roles.some((role) => userTypeLabel(role).toLowerCase().includes(q)))
  const summary = rosterSummary(L.rows, notCounted)
  const placeOf = (r: LedgerRow) => [r.locationId ? ledger.officeNames[r.locationId] : null, r.teamId ? ledger.teamNames[r.teamId] : null].filter(Boolean).join(" · ")
  const canActOn = (r: LedgerRow) => canManage && r.userId !== currentUserId && r.state !== "suspended" && r.state !== "removed" && r.state !== "inactive"

  // Role changes ride the guarded server action (tier matrix + brokerage scope +
  // RBAC sync + audit ledger) — never a raw client-side users update, which
  // bypassed tierAllowsRole/seatCheck and left no audit trail.
  async function handleUpdateRole() {
    if (!editing || !editRole) return
    setSaving(true)
    setError(null)
    const result = await updateUser({ userId: editing.userId, updates: { user_type: editRole } })
    setSaving(false)
    if (!result.success) {
      setError(result.error ?? "The role could not be changed.")
      return
    }
    setNotice(`${editing.name} is now ${userTypeLabel(editRole)}.`)
    setEditing(null)
    startTransition(() => router.refresh())
  }

  // Removing access is the honest offboarding rail through the ONE removal door (revokeMemberAccess): the person is signed out,
  // their office and team placements end, any pending invitation is revoked and a revenue seat is freed; their records are kept
  // for reassignment, and it lands in the action ledger. Never the bare status flip.
  async function handleRemove() {
    if (!removing) return
    setSaving(true)
    setError(null)
    const result = await revokeMemberAccess({ userId: removing.userId, reason: "removed from Business administration" })
    setSaving(false)
    if (!result.success) {
      setError(result.error ?? "Access was not removed.")
      return
    }
    setNotice(`${removing.name}'s access was removed.`)
    setRemoving(null)
    startTransition(() => router.refresh())
  }

  const stateChip = (r: LedgerRow) => {
    const st = STATE_COPY[r.state] ?? STATE_COPY.active
    return (
      <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${st.tone}`}>
        {st.label}{r.invite?.status === "pending" && r.invite.expiresAt ? ` · expires ${dateLabel(r.invite.expiresAt)}` : ""}
      </span>
    )
  }
  const warnings = (r: LedgerRow) => (
    <>
      {r.state === "invite_revoked" && r.countsTowardLimit && <p className="text-xs text-vip-caution">The invitation was revoked but the seat is still held — remove access to free it.</p>}
      {r.deactivatedProducerStillSeated && <p className="text-xs text-vip-caution">Agent record switched off — still billed until access is removed.</p>}
    </>
  )
  // WHO CANNOT OPEN THEIR WORKSPACE YET (wave 159 round QZ, lane UF — the review: User Management flags Lena Brandt "Setup
  // incomplete — the coordinator profile is missing" while this list showed her a plain green "Active"). The flag, its sentence and
  // the step that closes it come from the seat ledger door, which reads the ONE setup check User Management reads
  // (lib/kernel/seat-usage.ts readAccountSetupGaps). Nothing here decides who is set up.
  const setupGap = (r: LedgerRow) => ledger.setupGaps?.[r.userId] ?? null
  const setupChip = (r: LedgerRow) => setupGap(r) ? (
    <span className="inline-flex items-center gap-1 rounded border border-vip-caution/40 bg-vip-caution/10 px-2 py-0.5 text-xs font-medium text-vip-ink" data-setup-incomplete="">
      <AlertTriangle className="h-3 w-3 text-vip-caution" aria-hidden="true" />Setup incomplete
    </span>
  ) : null
  const setupLine = (r: LedgerRow) => {
    const g = setupGap(r)
    return g ? (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-xs text-vip-ink">{g.sentence}</p>
        <a href={g.action.href} className="inline-flex min-h-touch items-center text-xs font-medium text-vip-blue underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue lg:min-h-0">{g.action.label}</a>
      </div>
    ) : null
  }
  const rolesText = (r: LedgerRow) => (r.roles.length ? r.roles.map(userTypeLabel).join(", ") : "No role")
  const actions = (r: LedgerRow) => canActOn(r) ? (
    // One line at lg (wave 159 round QZ, lane TD): at 1280 the two buttons stacked and nearly doubled every row's height.
    <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap lg:justify-end">
      <Button
        variant="outline"
        size="sm"
        className="min-h-touch lg:min-h-0"
        onClick={() => { setEditing(r); setEditRole(r.primaryRole ?? r.roles[0] ?? ""); setError(null) }}
        aria-label={`Change role for ${r.name}`}
      >
        <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />Change role
      </Button>
      <Button variant="outline" size="sm" className="min-h-touch lg:min-h-0" disabled={isPending} onClick={() => { setRemoving(r); setError(null) }} aria-label={`Remove access for ${r.name}`}>
        Remove access
      </Button>
    </div>
  ) : null

  return (
    <section aria-labelledby="people" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="people" className="font-display text-lg font-semibold text-vip-midnight">People and seats</h2>
          <p className="text-sm text-muted-foreground" data-testid="roster-summary">{summary.sentence}.</p>
        </div>
        <a href="/dashboard/admin/users/invitations" className="text-sm font-medium text-vip-blue underline-offset-2 hover:underline">Pending invitations</a>
      </div>
      {!canManage && (
        <p className="text-xs text-muted-foreground">
          {ledger.scope === "scoped" ? "You see the people in the offices and teams you lead. " : ""}
          Role changes and removing access are made by your broker or a brokerage admin; you can invite people with Invite someone above.
        </p>
      )}
      {notice && <p role="status" className="rounded-md bg-vip-success/10 px-3 py-2 text-sm text-vip-success">{notice}</p>}
      {ledger.setupCheckError && (
        <p role="status" className="text-xs text-vip-caution">We couldn&apos;t check whether every account is fully set up, so no account is marked complete or incomplete. Reload to try again.</p>
      )}

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input placeholder="Search people" aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
      </div>

      <div className="overflow-hidden rounded-lg border border-vip-sand bg-white">
        {filtered.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{L.rows.length === 0 ? "Nobody is listed in your scope yet. Invite your first teammate with Invite someone above." : "Nobody matches that search."}</p>
        ) : (
          <>
            {/* Below lg: stacked cards — every word of the row on its own line, nothing cut. */}
            <ul className="divide-y divide-vip-sand lg:hidden" aria-label="People">
              {filtered.map((r) => {
                const place = placeOf(r)
                return (
                  <li key={r.userId} className="space-y-1.5 px-4 py-3">
                    <p className="break-words font-medium text-vip-ink">{r.name}{r.userId === currentUserId ? <span className="ml-2 rounded border border-vip-sand px-1.5 text-xs text-muted-foreground">You</span> : null}</p>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.email ?? "No email on file"}</p>
                    {place && <p className="text-xs text-muted-foreground">{place}</p>}
                    <p className="text-sm text-vip-ink">{rolesText(r)}{r.seatClass === "revenue" && r.roles.length > 1 ? <span className="text-xs text-muted-foreground"> · {r.roles.length} roles, still one seat</span> : null}</p>
                    <div className="flex flex-wrap items-center gap-2">{stateChip(r)}{setupChip(r)}<span className="text-xs text-muted-foreground">{seatCopy(r, payerName, notCounted.has(r.userId))}</span></div>
                    {setupLine(r)}
                    {warnings(r)}
                    {actions(r)}
                  </li>
                )
              })}
            </ul>
            {/* The table's text cells wrap (wave 159 round QZ, lane UF): TableCell is whitespace-nowrap by default, so at 1280 the
                unwrapped email, place and seat line made the table 1083px in a 958px card and pushed "Actions" and every
                "Remove access" past the viewport. Only the actions cell stays on one line (lane TD). */}
            <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status and seat</TableHead>
                    <TableHead className="text-right">{canManage ? "Actions" : ""}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => {
                    const place = placeOf(r)
                    return (
                      <TableRow key={r.userId}>
                        <TableCell className="whitespace-normal align-top">
                          {/* wave 159 round QZ, lane VC: break-all on "email · office · team" let auto table layout squeeze this column and cut
                              words ("larkhaven.exampl / e"). The width is held by a block INSIDE the cell (auto layout ignores max-width on a td);
                              18rem only from xl, where the card is 958px — at lg (about 702px) 11rem keeps "Remove access" on screen. */}
                          <div className="min-w-[11rem] xl:min-w-[18rem]">
                          <p className="break-words font-medium text-vip-ink">{r.name}{r.userId === currentUserId ? <span className="ml-2 rounded border border-vip-sand px-1.5 text-xs text-muted-foreground">You</span> : null}</p>
                          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.email ?? "No email on file"}</p>
                          {place && <p className="text-xs text-muted-foreground">{place}</p>}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-normal align-top text-sm text-vip-ink">
                          {rolesText(r)}
                          {r.seatClass === "revenue" && r.roles.length > 1 && <p className="text-xs text-muted-foreground">{r.roles.length} roles · still one seat</p>}
                        </TableCell>
                        <TableCell className="whitespace-normal align-top">
                          <div className="space-y-1"><div className="flex flex-wrap items-center gap-1.5">{stateChip(r)}{setupChip(r)}</div><p className="text-xs text-muted-foreground">{seatCopy(r, payerName, notCounted.has(r.userId))}</p>{setupLine(r)}{warnings(r)}</div>
                        </TableCell>
                        <TableCell className="w-px whitespace-nowrap align-top text-right">{actions(r)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      {/* Change role */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change {editing?.name}&apos;s role</DialogTitle>
            <DialogDescription>A role is what a person is. Where they cover it is set under Roles and assignments.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="space-y-2">
              <Label htmlFor="edit-role">Role</Label>
              <Select value={editRole} onValueChange={setEditRole}>
                <SelectTrigger id="edit-role">
                  <SelectValue placeholder="Choose a role" />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map((t) => (
                    <SelectItem key={t} value={t}>{userTypeLabel(t)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
            <Button onClick={handleUpdateRole} disabled={saving || !editRole}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove access */}
      <Dialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove access for {removing?.name}?</DialogTitle>
            <DialogDescription>
              They are signed out of the workspace, their office and team placements end, any pending invitation is revoked{removing?.seatClass === "revenue" ? ", and their revenue seat is freed" : ""}. Their contacts, deals and history are kept so you can reassign them.
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)} disabled={saving}>Keep access</Button>
            <Button variant="destructive" onClick={handleRemove} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Remove access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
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

// (The row types, state chips and seat words the hub's people list used now live with the one people list above.)

function Stat({ label, value, note, tone, className = "" }: { label: string; value: string; note: string; tone?: "caution"; className?: string }) {
  return (
    <div className={`min-w-0 rounded-lg border border-vip-sand bg-white p-3 sm:p-4 ${className}`}>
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

interface BusinessAdminInvite {
  callerRole: string
  brokerageId: string | null | undefined
  tier: string | null
  storableUserTypes?: readonly string[] | null
}

export function BusinessAdminHub({ ledger, billing, board, viewerId, tenantName, notCountedIds = [], invite, moreSections = [], children }: {
  ledger: SeatLedgerView; billing: BillingAdminView; board: ResponsibilityBoard; viewerId: string
  /** brokerages.name, read by the server page — the hero names the tenant even when billing is not this viewer's to read. */
  tenantName?: string | null
  /** The rows the "Not counted" tile counts (server-side isNotCountedRow). */
  notCountedIds?: string[]
  /** The tier-aware invite door, offered as the hero's primary action. */
  invite?: BusinessAdminInvite
  /** Sections the server page renders below the hub ([anchor id, chip label]); only the ones it actually mounts. */
  moreSections?: Array<[string, string]>
  /** The ONE people list (UsersManagementClient), placed right under the seat tiles. */
  children?: ReactNode
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const L = ledger.ledger
  const payerName = billing.payerName ?? tenantName ?? "this account"
  const limit = billing.ok ? billing.seatLimit : null
  // WAVE 159 round QZ (lane FQ5 — settings-users-teamlead; started by R3, finished by lane SH — SH12): a SCOPED viewer (a team lead, an office head) sees their own people
  // and the BROKERAGE's plan. The page put the team's "Revenue seats 3" beside the plan's "9 (custom)" with nothing saying which
  // was which. Now every brokerage-wide figure is labelled as the brokerage's, and the scope is named from the same resolver
  // that narrowed the rows and the assignment editor (getResponsibilityBoardAction → resolveViewerHierarchy): the offices and
  // teams it returns are the viewer's. Nothing here decides a role; the doors already did.
  const scoped = ledger.scope === "scoped"
  const scopeNames = board.ok && !board.aggregate ? [...board.offices.map((o) => o.name), ...board.teams.map((t) => t.name)] : []
  const ownTeam = L?.rows.find((r) => r.userId === viewerId)?.teamId ?? null
  const scopeLabel = scopeNames.length > 0
    ? scopeNames.join(" and ")
    : ownTeam && ledger.teamNames[ownTeam] ? ledger.teamNames[ownTeam] : null
  const leadsTeamsOnly = board.ok && !board.aggregate && board.offices.length === 0 && board.teams.length > 0
  // The brokerage's revenue seats in use — the SAME meter the plan card prints (getBillingAdminAction seatsInUse, from
  // resolveSeatUsage), and the seat ledger's own copy of it when billing is not this viewer's to read. One source per number.
  const planSeatsInUse = billing.ok && billing.seatsInUse !== null ? billing.seatsInUse : L?.usage?.ok ? L.usage.seatCount : null
  // A seat count against the plan's limit means something for the WHOLE account only; a team's 3 is not "3 of 10".
  const over = !scoped && L && limit !== null && L.revenueSeats > limit
  // Office structure (Offices, Office billing, Lead routing) is for whoever reaches an office: the whole-tenant view, or an
  // office the resolver says this viewer leads. A team lead's page is their team.
  const officeReach = ledger.scope === "tenant" || (board.ok && (board.aggregate || board.offices.length > 0))
  const planTitle = scoped ? `${payerName}'s plan` : "Subscription and seats"
  const invoicesTitle = scoped ? `${payerName}'s invoices` : "Invoices"
  const structureTitle = officeReach ? "Offices, teams and routing" : "Teams and desks"
  // THE ONE SEAT-PURCHASE RULE (wave 159 round QZ, lane UF — the review: "9 · no seat cap on this plan", "live seat purchases are
  // refused until one is set" and "Seat packages for this plan are not on sale yet — contact us to add seats" read as three
  // contradicting rules). The card now states the rule the purchase door (app/actions/billing.ts loadSeatPurchase) applies, once:
  //   · a custom-priced plan (billing.seatsCustomPriced — the door's own isCustomPricedTier) sells no seat package at all, so no
  //     purchase sentence about packages or the spend cap is shown — the cap is read only by a seat-package purchase;
  //   · a plan whose package is not on sale says so, and that the cap is needed once it is;
  //   · a plan that sells packages shows the purchase panel, and the cap line says what the cap is for.
  const customPriced = billing.ok && billing.seatsCustomPriced === true
  const packagesSell = billing.ok && !customPriced && billing.packagesOnSale && !!billing.packageSize && billing.packagePriceCents !== null
  const purchaseRule = !billing.ok || packagesSell ? null
    : customPriced ? `Seats on this plan are priced for ${scoped ? payerName : "you"}, so there are no seat packages to buy here${billing.seatLimit === null ? "" : " — contact us to add more"}.`
    : "Seat packages for this plan are not on sale yet — contact us to add seats; once they are, a live purchase needs the seat-spend cap set first."
  const run = (fn: () => Promise<{ ok?: boolean; success?: boolean; error?: string }>, done: string) => start(async () => {
    const r = await fn()
    const ok = r.ok === true || r.success === true
    setNotice({ ok, text: ok ? done : r.error ?? "That change was refused." })
    if (ok) router.refresh()
  })
  // The roles nobody holds (the human ISA aside: nobody holding it is the AI ISA's normal state, said in its own card).
  const emptyRoleLabels = board.ok ? board.roles.filter((r) => r.role !== "isa" && r.eligible.length === 0).map((r) => userTypeLabel(r.role)) : []
  const rolesInUse = new Map<string, number>()
  for (const r of L?.rows ?? []) if (r.state !== "removed" && r.state !== "suspended" && r.state !== "inactive") for (const role of r.roles) rolesInUse.set(role, (rolesInUse.get(role) ?? 0) + 1)
  const notCounted = new Set(notCountedIds)
  const summary = L ? rosterSummary(L.rows, notCounted) : null
  // A workspace with nobody but its owner and one producer: the first job is to invite people, so it is said first.
  const sparse = !!summary && ledger.scope === "tenant" && summary.members <= 2
  const inviteButton = invite ? (
    <InviteUserButton callerRole={invite.callerRole} brokerageId={invite.brokerageId} tier={invite.tier} storableUserTypes={invite.storableUserTypes} label="Invite someone" className="bg-blue-600 hover:bg-blue-700 text-white" />
  ) : null

  return (
    <div className="space-y-8" data-testid="business-admin-hub">
      <header className="rounded-xl bg-vip-midnight px-5 py-5 text-vip-porcelain sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-vip-champagne" data-testid="hub-eyebrow">
              {scoped && scopeLabel ? `Settings · ${scopeLabel}${tenantName ? ` (${tenantName})` : ""}` : `Settings${tenantName ? ` · ${tenantName}` : ""}`}
            </p>
            <h1 className="font-display mt-1 text-2xl font-semibold sm:text-3xl">Business administration</h1>
            <p className="mt-1 max-w-3xl text-sm text-vip-porcelain/80" data-testid="hub-subtitle">
              {scoped
                ? `People and seats on ${scopeLabel ?? "the offices and teams you lead"}${leadsTeamsOnly && scopeNames.length === 1 ? ", the team you lead" : ""}.${billing.ok ? (billing.invoicesWithheld ? ` The plan below is ${payerName}'s.` : ` The plan and invoices below are ${payerName}'s.`) : ""}`
                : `People, roles, seats${billing.ok ? " and billing" : ""} for ${payerName}. You see everyone in this account.`}
            </p>
          </div>
          {/* One Invite someone (lane TD): when the "Add your team" banner below leads with it, the hero does not repeat it. */}
          {inviteButton && !sparse && <div className="shrink-0">{inviteButton}</div>}
        </div>
        <nav aria-label="Business administration sections" className="mt-4 flex flex-wrap gap-2 text-xs">
          {[["people", "People and seats"], ["assignments", "Roles and assignments"], ["subscription", planTitle], ["invoices", invoicesTitle], ["structure", structureTitle], ...moreSections].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-full border border-vip-blue px-3 py-1 text-vip-porcelain hover:bg-vip-marine focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-champagne">{label}</a>
          ))}
        </nav>
      </header>

      {notice && <p role={notice.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-sm ${notice.ok ? "bg-vip-success/10 text-vip-success" : "bg-vip-caution/10 text-vip-ink"}`}>{notice.text}</p>}

      {sparse && (
        <section aria-labelledby="add-your-team" className="flex flex-col gap-3 rounded-lg border border-vip-blue/30 bg-vip-blue/5 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="add-your-team">
          <div className="min-w-0">
            <h2 id="add-your-team" className="font-medium text-vip-midnight">Add your team</h2>
            <p className="text-sm text-muted-foreground">Invite agents, a transaction coordinator or a compliance officer. Producing agents and account holders use a revenue seat.</p>
          </div>
          {inviteButton && <div className="shrink-0">{inviteButton}</div>}
        </section>
      )}

      {ledger.ok && L && summary ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Seats at a glance">
          <Stat label={scoped ? "Revenue seats here" : "Revenue seats"} value={!scoped && limit !== null ? `${L.revenueSeats} of ${limit}` : String(L.revenueSeats)} tone={over ? "caution" : undefined}
            note={scoped
              ? `${L.revenueActive} active · ${L.revenueInvited} invited. ${planSeatsInUse !== null ? `${payerName}'s plan has ${planSeatsInUse} in use in all.` : "Each person counts once."}`
              : `${L.revenueActive} active · ${L.revenueInvited} invited and holding a seat. Each person counts once, however many roles they hold.`} />
          <Stat label="Sponsored seats" value={String(L.sponsoredSeats)} note={`Paid by ${payerName} for its agents · ${L.accountHolderSeats} account holder seat${L.accountHolderSeats === 1 ? "" : "s"}.`} />
          <Stat label="Staff" value={String(L.staffSeats)} note="Admins, coordinators, compliance and ISA staff are never billed." />
          <Stat label="Partners and clients" value={String(summary.partners + summary.clients)} note={`${pluralize(summary.partners, "partner")} (vendors) and ${pluralize(summary.clients, "client")} with portal access. Neither uses a seat.`} />
          {/* "0 extra roles on seated people added no charge" (lane UF — the review: hard to parse, and not about this tile): that a
              person with several roles is still one seat is said on the Revenue seats tile, where it belongs. */}
          <Stat label="Not counted" value={String(summary.notCounted)} className="col-span-2 lg:col-span-1" note="Access removed, inactive, or invitation revoked." />
        </div>
      ) : null}

      {children}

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
          <>
            {/* Said once (wave 159 round QZ, lane TD): three role cards each repeated "Nobody holds this role yet — invite one with
                Invite someone at the top of this page, or change a person's role in People and seats." With two or more roles
                nobody holds, the next step is one line here and each card says only that nobody holds it. */}
            {emptyRoleLabels.length > 1 && (
              <p className="text-sm text-muted-foreground" data-testid="roles-nobody-holds">
                {`Nobody holds ${listWords(emptyRoleLabels)} yet — ${rolesChangeableIn(ledger) ? "invite them with Invite someone at the top of this page, or change a person's role in People and seats." : "your broker or a brokerage admin gives a person these roles."}`}
              </p>
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {board.roles.map((r) => <ResponsibilityCard key={r.role} role={r} board={board} pending={pending} run={run} canChangeRoles={rolesChangeableIn(ledger)} nextStepSaidAbove={emptyRoleLabels.length > 1} />)}
            </div>
          </>
        )}
        {board.ok && !board.aggregate && (
          <p className="text-xs text-muted-foreground" data-testid="assignments-scope-note">
            {`Counts are of everyone in ${payerName} who holds each role; ${board.offices.length + board.teams.length > 0 ? `you assign them to cover ${scopeLabel ?? "the offices and teams you lead"}` : "assignments here are made by your broker or a brokerage admin"}.`}
          </p>
        )}
      </section>

      <section aria-labelledby="subscription" className="space-y-4">
        <SectionHeading id="subscription" title={planTitle}>
          <a href="/settings/billing" className="text-sm font-medium text-vip-blue underline-offset-2 hover:underline">Plans, usage and payment method</a>
        </SectionHeading>
        {scoped && billing.ok && L && (
          <p className="text-sm text-muted-foreground" data-testid="plan-scope-line">
            {`This is ${payerName}'s plan, not your ${leadsTeamsOnly ? "team's" : "offices'"} own${planSeatsInUse !== null ? ` — ${scopeLabel ?? "your people"} hold${scopeLabel && !scopeLabel.includes(" and ") ? "s" : ""} ${L.revenueSeats} of the ${planSeatsInUse} revenue seats in use` : ""}.`}
          </p>
        )}
        {!billing.ok ? (
          <p className="rounded-md border border-vip-sand bg-white p-4 text-sm text-muted-foreground">{billing.error ?? "Billing is managed by this account's owner or billing admin."}</p>
        ) : (
          <div className="space-y-4 rounded-lg border border-vip-sand bg-white p-4">
            {/* Four columns only from xl (lane UF): at 768 four columns broke each value into 1–2-word lines. */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm xl:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Plan</dt><dd className="font-medium text-vip-ink">{billing.tierLabel ?? "Not set"}{billing.status ? ` · ${billing.status === "trialing" ? "trial" : billing.status === "past_due" ? "payment past due" : billing.status}` : ""}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Renews</dt><dd className="font-medium text-vip-ink">{billing.cancelAt ? `Ends ${dateLabel(billing.cancelAt)}` : dateLabel(billing.renewsOn)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Paid by</dt><dd className="font-medium text-vip-ink">{payerName} (sponsor of record)</dd></div>
              <div><dt className="text-xs text-muted-foreground">Card payments</dt><dd className="font-medium text-vip-ink">{billing.mode === "sandbox" ? "Test mode" : billing.mode === "live" ? "Live" : "Not set up yet"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Revenue seats in use</dt><dd className="font-medium text-vip-ink">{billing.seatsInUse ?? "—"}{billing.seatLimit !== null ? ` of ${billing.seatLimit}` : ` · ${NO_SEAT_CAP_WORDS}`}</dd></div>
              {(!customPriced || billing.seatPackages > 0) && <div><dt className="text-xs text-muted-foreground">Seat packages</dt><dd className="font-medium text-vip-ink">{billing.seatPackages}{billing.packageSize ? ` × ${billing.packageSize} seats` : ""}{billing.packagePriceCents !== null ? ` · ${usdLabel(billing.packagePriceCents)} a month each` : ""}</dd></div>}
              {!customPriced && <div className="col-span-2"><dt className="text-xs text-muted-foreground">Monthly seat-spend cap</dt><dd className="font-medium text-vip-ink">{billing.capCents === null ? "None recorded — a live seat purchase needs one first" : `${usdLabel(billing.capCents)} a month`}</dd></div>}
            </dl>
            {billing.canSetCap && !customPriced && <SpendCapForm current={billing.capCents} pending={pending} run={run} />}
            {packagesSell && billing.packageSize && billing.packagePriceCents !== null ? (
              <SeatPurchasePanel currentPackages={billing.seatPackages} packageSize={billing.packageSize} priceCents={billing.packagePriceCents} onDone={() => router.refresh()} />
            ) : purchaseRule ? (
              <p className="text-sm text-muted-foreground" data-testid="seat-purchase-rule">{purchaseRule}</p>
            ) : null}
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
        <SectionHeading id="invoices" title={invoicesTitle} />
        {/* A commerce-only seat (a team lead) is not sent the brokerage's invoices at all — getBillingAdminAction withholds them
            (wave 159 round QZ, lane SH — SH12) — so the page says who keeps them instead of "No invoices yet". */}
        {!billing.ok || billing.invoicesWithheld ? <p className="text-sm text-muted-foreground">{`Invoices are kept by ${payerName}'s owner or billing admin.`}</p> : billing.invoices.length === 0 ? (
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
        <SectionHeading id="structure" title={structureTitle} />
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {([
            ["/dashboard/settings/offices", "Offices", "Place people in an office and name each office's head.", "office"],
            ["/dashboard/settings/teams", "Teams", "Team rosters and each team's lead.", "any"],
            ["/dashboard/settings/territories", "Territories", "The areas each office and agent covers.", "any"],
            ["/dashboard/admin/assignment-rules", "Lead routing", "How new leads reach the right person.", "office"],
            ["/dashboard/settings/team/tc", "Transaction coordinator desk", "Coordinators, their capacity and their deals.", "any"],
            ["/dashboard/admin/billing", "Office billing", "Each office's seats and the vendors it sponsors.", "office"],
            ["/settings/phone", "Website and telephone", "Each office's, team's and agent's website, number and domain — what is live, pending or on hold, and who does the next step.", "any"],
          ] as const).filter(([, , , reach]) => reach === "any" || officeReach).map(([href, title, note]) => (
            <li key={href}><a href={href} className="block h-full rounded-lg border border-vip-sand bg-white p-4 hover:border-vip-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue"><span className="font-medium text-vip-midnight">{title}</span><span className="mt-1 block text-xs text-muted-foreground">{note}</span></a></li>
          ))}
        </ul>
      </section>

    </div>
  )
}

function SpendCapForm({ current, pending, run }: { current: number | null; pending: boolean; run: (fn: () => Promise<{ ok?: boolean; error?: string }>, done: string) => void }) {
  const [dollars, setDollars] = useState(current === null ? "" : String(Math.round(current / 100)))
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const v = dollars.trim(); run(() => setSeatSpendCapAction(v === "" ? null : Math.round(Number(v) * 100)), v === "" ? "The seat-spend cap was cleared." : `The seat-spend cap is now $${v} a month.`) }}>
      <div>
        <Label htmlFor="seat-cap" className="text-xs">Monthly seat-spend cap (dollars)</Label>
        {/* w-56 (lane UF): at w-36 the box cut its own placeholder to "Set a cap, e.g. 50" at every width. */}
        <Input id="seat-cap" inputMode="numeric" className="h-8 w-56" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Set a cap, e.g. 500" />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>Save cap</Button>
    </form>
  )
}

/** WHO MAY CHANGE A PERSON'S ROLE on this page — ONE answer, read by the people list (its Actions column) and by every role card
 *  (wave 159 round QZ, lane SD). Role changes and removals are made from the WHOLE-tenant view only (the seat ledger's scope,
 *  resolved by getSeatLedgerAction from the session); a scoped viewer — a team lead, an office's broker — is told who makes them.
 *  This does not change who may do what: it is the rule the people list already applied, now also read by the role cards, which
 *  told a team lead to "change a person's role in People and seats" where the page itself said they cannot. */
function rolesChangeableIn(ledger: SeatLedgerView): boolean {
  return ledger.ok && ledger.scope === "tenant"
}

/** "A", "A and B", "A, B and C". */
function listWords(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

function ResponsibilityCard({ role, board, pending, run, canChangeRoles = false, nextStepSaidAbove = false }: { role: ResponsibilityBoard["roles"][number]; board: ResponsibilityBoard; pending: boolean; run: (fn: () => Promise<{ ok?: boolean; error?: string }>, done: string) => void; canChangeRoles?: boolean; nextStepSaidAbove?: boolean }) {
  const [userId, setUserId] = useState("")
  const [where, setWhere] = useState(board.aggregate ? "tenant:" : board.offices[0] ? `location:${board.offices[0].id}` : board.teams[0] ? `team:${board.teams[0].id}` : "")
  const [standing, setStanding] = useState("primary")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  // A human ISA (owner ruling OC-5) is a person typed isa; the AI ISA is the platform's system identity and is never assigned here.
  const label = role.role === "isa" ? "Human ISA" : userTypeLabel(role.role)
  const lower = role.role === "isa" ? "human ISA" : label.toLowerCase()
  const people = role.eligible.length
  // WAVE 159 round QZ (lane FQ5): `eligible` is everyone in the BROKERAGE who holds the role (a scoped viewer may assign any of
  // them to cover their team), so for a scoped viewer the count says "in the brokerage" — beside a team roster, a bare "1 person
  // holds this role" read as a member of the team. And the assign form is offered only where the authority resolver that built
  // this board (resolveViewerHierarchy, the same rule assignResponsibilityAction's scopeRefusal applies) admits somewhere to
  // assign: the whole brokerage, or an office or team in the viewer's scope. No role is named here.
  const inBrokerage = board.aggregate ? "" : " in the brokerage"
  const canAssignSomewhere = board.aggregate || board.offices.length > 0 || board.teams.length > 0
  return (
    <div className="space-y-3 rounded-lg border border-vip-sand bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium text-vip-midnight">{label}</h3>
        <span className="text-xs text-muted-foreground">{`${people} ${people === 1 ? "person holds" : "people hold"} this role${inBrokerage}`}</span>
      </div>
      {/* With nobody holding the role, "no office or team has one assigned" is implied — the line below says it once. */}
      {role.holders.length === 0 ? (people === 0 ? null : <p className="text-xs text-muted-foreground">No office or team has a {lower} assigned yet.</p>) : (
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
      {people === 0 ? <p className="text-xs text-muted-foreground">{role.role === "isa" ? "Nobody here is a human ISA. The AI ISA works every lead on its own and needs no assignment." : nextStepSaidAbove ? "Nobody holds this role yet." : canChangeRoles ? "Nobody holds this role yet — invite one with Invite someone at the top of this page, or change a person's role in People and seats." : "Nobody holds this role yet. Your broker or a brokerage admin gives a person this role."}</p> : !canAssignSomewhere ? (
        <p className="text-xs text-muted-foreground">{`Your broker or a brokerage admin assigns who covers ${lower} work.`}</p>
      ) : (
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
