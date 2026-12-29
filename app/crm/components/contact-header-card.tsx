"use client"

/**
 * ContactHeaderCard — single canonical header for the contact detail surface.
 *
 * Replaces ContactCommandStrip (gradient banner) + the redundant sidebar
 * identity area. Single home for:
 *   - Avatar, name, persona, type, status badges
 *   - Contact info (email / phone / location) with click-to-tel/mail
 *   - Source + last-touch + churn risk callouts
 *   - Action row (Call / SMS / Email / Portal / Note + More menu)
 *   - AI Pilot dropdown (single source of truth)
 *   - Channel suppression toggles (collapsible)
 *
 * All call/SMS/email actions log to activities so the audit trail is
 * consistent regardless of which surface the agent uses.
 */

import { useCallback, useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Phone, Mail, MessageSquare, MessageCircle, Globe, MapPin, AlertTriangle,
  ChevronDown, MoreHorizontal, Share2, FileText, Loader2, ChevronUp, X,
  UserCog, GitMerge, Moon, Sun, ShieldCheck, RefreshCw,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { logActivity } from "@/app/actions/activities"
import { getContactEditAccess, setContactDormancy, updateContact } from "@/app/actions/contacts"
import type { ContactStatus } from "@/lib/contact-promotion/qualification"
import { personaLabel } from "@/constants/crm-standards"
import { AIPilotControl } from "@/app/crm/components/ai-pilot-control"
import { ReassignContactDialog, ContactHelpersDialog } from "@/app/crm/components/reassign-contact-dialog"
import { MergeContactsDialog } from "@/app/crm/components/merge-contacts-dialog"
import { cn } from "@/lib/utils"
import type { AIPilotLevel } from "@/app/actions/contact-intelligence"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
// PURE exports only (§6 — the ONE vocabulary; no SCHEMA_SNAPSHOT at module
// scope, see the file's own header note) — safe to import into this client
// component. The agent-side counterpart to the contact's own portal
// preference (app/components/portal/PortalSettingsPage.tsx).
// LANGUAGE_OPTIONS / DEFAULT_LANGUAGE: the ONE vocabulary (lib/video/language-vocabulary.ts,
// re-exported by lib/video/multilingual-reel.ts) — imported from the PURE module because this
// is a "use client" file and multilingual-reel.ts reaches server-only code via dynamic imports.
import { LANGUAGE_OPTIONS, DEFAULT_LANGUAGE } from "@/lib/video/language-vocabulary"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

interface ContactBasic {
  id: string
  first_name: string | null
  last_name: string | null
  email?: string | null
  phone?: string | null
  /** The second phone (contacts.phone_secondary) — on the detail row (getContactById select("*")). Owner ruling: a contact
   *  shows BOTH phones when both are listed (wave 159 round QZ, lane FH). */
  phone_secondary?: string | null
  city?: string | null
  state?: string | null
  contact_type?: string | null
  contact_persona?: string | null
  buyer_stage?: string | null
  status?: string | null
  lead_source?: string | null
  /** agents.id of the owning agent — present on the raw contacts row; used to
   *  filter the current owner out of the reassign picker when available. */
  agent_id?: string | null
  dnc_status?: boolean | null
  email_opt_out?: boolean | null
  sms_opt_out?: boolean | null
  phone_opt_out?: boolean | null
  direct_mail_opt_out?: boolean | null
  /** m620 — the ONE resolver's tier 1 (lib/video/multilingual-reel.ts
   *  resolveContactLanguage). Null/unset means DEFAULT_LANGUAGE ("en"). */
  preferred_language?: string | null
}

/**
 * PURE. The phones a contact has LISTED, primary first — the ONE rule the contact header and the CRM list row both print
 * (wave 159 QZ, lane FL; owner: "phones should be included if they both are listed"). A second number that is the first
 * one again (same digits, however it is punctuated) is shown once; a blank one is absent.
 */
export function contactPhoneNumbers(c: { phone?: string | null; phone_secondary?: string | null }): { primary: string | null; secondary: string | null } {
  const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null)
  const digits = (v: string) => v.replace(/\D/g, "")
  const primary = clean(c.phone)
  const second = clean(c.phone_secondary)
  const secondary = second && (!primary || digits(second) !== digits(primary)) ? second : null
  return { primary, secondary }
}

interface Props {
  contact: ContactBasic
  agentId: string
  brokerageId: string
  /** Days since last touch — derived in parent */
  daysSinceContact?: number | null
  /** Optional churn risk badge */
  churnRisk?: { churning: boolean; daysInactive?: number; reason?: string } | null
  /** AI Pilot current level */
  aiPilotLevel: AIPilotLevel | null | undefined
  /** Called when AI Pilot level changes (parent updates state) */
  onAIPilotChange: (level: AIPilotLevel) => void
  /** Action handlers — parent wires these to dialogs / routes */
  onAddNote: () => void
  onSendSMS: () => void
  onSendEmail: () => void
  onShareSocialPost?: () => void
  /** Called when an opt-out toggle changes — parent persists */
  onChannelToggle: (channel: "email" | "sms" | "phone" | "direct_mail", optOut: boolean) => Promise<void>
  /** Called after Mark dormant / Reactivate succeeds — parent reloads the contact */
  onStatusChanged?: () => void
}

export function ContactHeaderCard({
  contact,
  agentId,
  brokerageId,
  daysSinceContact,
  churnRisk,
  aiPilotLevel,
  onAIPilotChange,
  onAddNote,
  onSendSMS,
  onSendEmail,
  onShareSocialPost,
  onChannelToggle,
  onStatusChanged,
}: Props) {
  const router = useRouter()
  const [channelsOpen, setChannelsOpen] = useState(false)
  const [dormancyPending, setDormancyPending] = useState(false)
  const [, startTransition] = useTransition()
  const [channelLoading, setChannelLoading] = useState<string | null>(null)
  // Reassign + Merge/Dedupe affordances (dialogs enforce their own server-side
  // gates: reassign is principal/manager-only; merge is owner-or-manager).
  const [reassignOpen, setReassignOpen] = useState(false)
  // The contact's coordinator / ISA (wave 159 OC-5) — beside the agent assignment; the door gates itself (the contact's agent or
  // a broker in reach), app/actions/contact-reassignment.ts contactHelperAssignmentAction.
  const [helpersOpen, setHelpersOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)

  // WAVE 159 (lane 159A0): WHICH edit control this seat gets is the SERVER's answer (app/actions/contacts.ts getContactEditAccess —
  // the same reach and field rules the writes use). Until it answers no edit control shows (fail closed), and a seat that cannot
  // edit a field never sees its control (no inert control). A compliance officer gets "Correct record" — never the plain edit.
  const [editAccess, setEditAccess] = useState<EditAccess | null>(null)
  const [correctOpen, setCorrectOpen] = useState(false)
  const loadEditAccess = useCallback(async () => {
    try { setEditAccess(await getContactEditAccess(contact.id)) }
    catch { setEditAccess({ success: false, error: "The edit controls could not be checked." }) }
  }, [contact.id])
  useEffect(() => { void loadEditAccess() }, [loadEditAccess, contact.status, contact.preferred_language])
  const editFields: readonly string[] = editAccess?.success && editAccess.mode === "edit" ? editAccess.fields : []
  const correction = editAccess?.success && editAccess.mode === "correct" ? editAccess : null

  const initials = [contact.first_name?.[0], contact.last_name?.[0]]
    .filter(Boolean).join("").toUpperCase() || "?"
  const fullName = `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || "Contact"
  const location = [contact.city, contact.state].filter(Boolean).join(", ")
  const phones = contactPhoneNumbers(contact)

  // Type-keyed avatar color (matches contact list card)
  const typeKey = (contact.contact_type ?? "other").toLowerCase()
  const avatarColors = AVATAR_COLORS[typeKey] ?? AVATAR_COLORS.other

  // Recency tone
  const recencyClass =
    daysSinceContact == null            ? "text-muted-foreground" :
    daysSinceContact > 30               ? "text-red-600 font-medium" :
    daysSinceContact > 14               ? "text-amber-700" :
                                          "text-muted-foreground"

  function handleCall() {
    if (!contact.phone) return
    logActivity({
      brokerageId, agentId, contactId: contact.id,
      activityType: "call_initiated",
      title: `Call initiated with ${fullName}`,
      status: "completed",
    }).catch(() => {})
    window.location.href = `tel:${contact.phone}`
  }

  // 'inactive' = dormancy (automation stops, contact stays visible — read by
  // reengagement-policy, reactivation-enroller, stale-preapproval). This was a
  // reader-only status reachable only through the free-form edit path; this is
  // its dedicated setter. The SERVER decides tenancy/ownership and counts the
  // update (app/actions/contacts.ts:setContactDormancy), so a refusal is
  // reported honestly rather than assumed.
  // Pinned to the canonical vocabulary — compile breaks if 'inactive' leaves it.
  const isDormant = contact.status === ("inactive" satisfies ContactStatus)
  async function handleDormancyToggle() {
    setDormancyPending(true)
    try {
      const res = await setContactDormancy(contact.id, !isDormant)
      if (!res.success) {
        toast.error(res.error ?? "Could not update this contact's status")
        return
      }
      toast.success(isDormant ? `${fullName} reactivated` : `${fullName} marked dormant — automation paused`)
      onStatusChanged?.()
      router.refresh()
    } finally {
      setDormancyPending(false)
    }
  }

  // AGENT-SIDE COUNTERPART (owner ruling, wave 51/52) to the contact's own
  // portal preference (app/components/portal/PortalSettingsPage.tsx) — an
  // agent who learns a client's preferred language over the phone sets it
  // here, and every avatar video / reel / persona-copy send for this contact
  // picks it up through resolveContactLanguageFromDb. Same action as every
  // other field on this card (updateContact), so tenancy/ownership are gated
  // server-side, never trusted from this component.
  const [languagePending, setLanguagePending] = useState(false)
  async function handleLanguageChange(code: string) {
    setLanguagePending(true)
    try {
      const res = await updateContact(contact.id, { preferred_language: code })
      if (!res.success) {
        toast.error(res.error ?? "Could not update preferred language")
        return
      }
      toast.success("Preferred language updated")
      onStatusChanged?.()
      router.refresh()
    } finally {
      setLanguagePending(false)
    }
  }

  async function handleChannelToggle(channel: "email" | "sms" | "phone" | "direct_mail") {
    const isOptedOut =
      channel === "email"       ? !!contact.email_opt_out
      : channel === "sms"       ? !!contact.sms_opt_out
      : channel === "phone"     ? !!contact.phone_opt_out
      :                           !!contact.direct_mail_opt_out
    setChannelLoading(channel)
    try {
      await onChannelToggle(channel, !isOptedOut)
    } finally {
      setChannelLoading(null)
    }
  }

  return (
    <Card className={cn("border-l-4", avatarColors.border)}>
      <CardContent className="p-4 space-y-3">
        {/* Identity row */}
        <div className="flex items-start gap-3">
          {/* Avatar */}
          <div className={cn(
            "h-12 w-12 rounded-full flex items-center justify-center text-base font-bold shrink-0",
            avatarColors.bg, avatarColors.text
          )}>
            {initials}
          </div>

          {/* Name + badges + meta */}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold leading-none">{fullName}</h2>
              {contact.contact_type && (
                <Badge className={cn("text-[10px] px-1.5 py-0 h-[18px] leading-none", BADGE_COLORS[typeKey] ?? BADGE_COLORS.other)}>
                  {contact.contact_type === "lifetime_customer" ? "Lifetime" : contact.contact_type}
                </Badge>
              )}
              {contact.status && (
                <Badge className="text-[10px] px-1.5 py-0 h-[18px] leading-none bg-slate-100 text-slate-700">
                  {contact.status.replace(/_/g, " ")}
                </Badge>
              )}
              {contact.dnc_status && (
                <Badge className="text-[10px] px-1.5 py-0 h-[18px] leading-none bg-red-100 text-red-700">
                  DNC
                </Badge>
              )}
              {churnRisk?.churning && (
                <Badge className="text-[10px] px-1.5 py-0 h-[18px] leading-none bg-red-100 text-red-700 gap-0.5">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {churnRisk.daysInactive}d inactive
                </Badge>
              )}
            </div>

            {/* Persona / buyer-stage subtle line */}
            {(contact.contact_persona || contact.buyer_stage) && (
              <p className="text-xs text-muted-foreground capitalize">
                {/* Persona through the canonical label map (constants/crm-standards.ts) instead
                    of an inline de-snake; buyer_stage keeps its own transform (different vocab). */}
                {[personaLabel(contact.contact_persona), contact.buyer_stage?.replace(/[_-]/g, " ")]
                  .filter(Boolean).join(" · ")}
              </p>
            )}

            {/* Contact info */}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
              {contact.email && (
                <a href={`mailto:${contact.email}`}
                   className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors truncate max-w-[260px]">
                  <Mail className="h-3 w-3 shrink-0" />
                  {contact.email}
                </a>
              )}
              {contact.phone && (
                <a href={`tel:${contact.phone}`}
                   className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
                  <Phone className="h-3 w-3 shrink-0" />
                  {contact.phone}
                </a>
              )}
              {phones.secondary && (
                <a href={`tel:${phones.secondary}`}
                   data-second-phone
                   className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
                  <Phone className="h-3 w-3 shrink-0" />
                  {phones.secondary}
                  <span className="text-[10px] text-muted-foreground/80">(2nd)</span>
                </a>
              )}
              {location && (
                <span className="flex items-center gap-1 text-muted-foreground">
                  <MapPin className="h-3 w-3 shrink-0" />
                  {location}
                </span>
              )}
            </div>

            {/* Source + last touch ribbon */}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
              {contact.lead_source && (
                <span className="text-muted-foreground">Source: <span className="text-foreground">{contact.lead_source}</span></span>
              )}
              {daysSinceContact != null && (
                <span className={recencyClass}>
                  {daysSinceContact === 0 ? "Touched today"
                   : daysSinceContact === 1 ? "Last touch: yesterday"
                   : `Last touch: ${daysSinceContact}d ago`}
                </span>
              )}
            </div>
          </div>

          {/* AI Pilot — top-right */}
          <div className="shrink-0">
            <AIPilotControl
              contactId={contact.id}
              initialLevel={aiPilotLevel}
              onChange={onAIPilotChange}
              compact
            />
          </div>
        </div>

        {/* Action row */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t">
          {contact.phone && !contact.phone_opt_out && (
            <ActionBtn icon={Phone} label="Call" onClick={handleCall} tone="green" />
          )}
          {contact.phone && !contact.sms_opt_out && (
            <ActionBtn icon={MessageCircle} label="SMS" onClick={onSendSMS} tone="purple" />
          )}
          {contact.email && !contact.email_opt_out && (
            <ActionBtn icon={Mail} label="Email" onClick={onSendEmail} tone="blue" />
          )}
          <Link href={`/portal/${contact.id}`} target="_blank" className="contents">
            <ActionBtn icon={Globe} label="Portal" tone="indigo" />
          </Link>
          <ActionBtn icon={FileText} label="Note" onClick={onAddNote} />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 px-2 gap-1 text-xs">
                <MoreHorizontal className="h-3.5 w-3.5" />
                More
                <ChevronDown className="h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {onShareSocialPost && (
                <DropdownMenuItem onClick={onShareSocialPost} className="gap-2 text-xs">
                  <Share2 className="h-3.5 w-3.5" />
                  Share Social Post
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {/* A compliance officer's ONE write on this record: a correction with a written reason and the version they read. */}
              {correction && (
                <DropdownMenuItem onClick={() => setCorrectOpen(true)} className="gap-2 text-xs">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Correct record
                </DropdownMenuItem>
              )}
              {/* Dormancy toggle — the dedicated 'inactive' setter (see
                  handleDormancyToggle). Distinct from Archive: a dormant
                  contact stays on working lists; only automation stops.
                  Shown only to a seat that may set this contact's status. */}
              {editFields.includes("status") && (
              <DropdownMenuItem onClick={handleDormancyToggle} disabled={dormancyPending} className="gap-2 text-xs">
                {dormancyPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isDormant ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
                {isDormant ? "Reactivate contact" : "Mark dormant"}
              </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setReassignOpen(true)} className="gap-2 text-xs">
                <UserCog className="h-3.5 w-3.5" />
                Reassign to another agent
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setHelpersOpen(true)} className="gap-2 text-xs">
                <UserCog className="h-3.5 w-3.5" />
                Coordinator and ISA
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMergeOpen(true)} className="gap-2 text-xs">
                <GitMerge className="h-3.5 w-3.5" />
                Find duplicates / Merge
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setChannelsOpen(o => !o)} className="gap-2 text-xs">
                <MessageSquare className="h-3.5 w-3.5" />
                {channelsOpen ? "Hide channel preferences" : "Channel preferences"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <ReassignContactDialog
            open={reassignOpen}
            onOpenChange={setReassignOpen}
            contactId={contact.id}
            contactName={fullName}
            currentAgentId={contact.agent_id ?? null}
            onReassigned={() => router.refresh()}
          />
          <ContactHelpersDialog
            open={helpersOpen}
            onOpenChange={setHelpersOpen}
            contactId={contact.id}
            contactName={fullName}
            onChanged={() => router.refresh()}
          />
          <MergeContactsDialog
            open={mergeOpen}
            onOpenChange={setMergeOpen}
            contactId={contact.id}
            contactName={fullName}
            agentId={agentId}
          />
          {correction && (
            <ComplianceCorrectionDialog
              open={correctOpen}
              onOpenChange={setCorrectOpen}
              contactId={contact.id}
              contactName={fullName}
              access={correction}
              onReload={async () => { await loadEditAccess(); router.refresh() }}
              onSaved={() => { void loadEditAccess(); onStatusChanged?.(); router.refresh() }}
            />
          )}

          <button
            type="button"
            onClick={() => setChannelsOpen(o => !o)}
            className="ml-auto flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
          >
            Channels
            {channelsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>

        {/* Channel suppression — collapsible */}
        {channelsOpen && (
          <div className="rounded-md border bg-muted/30 px-3 py-2 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Communication channels
              </p>
              <button
                type="button"
                onClick={() => setChannelsOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            {/* Shown only to a seat that may set the language through the ordinary edit (a compliance officer corrects it through Correct record). */}
            {editFields.includes("preferred_language") && (
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-xs text-muted-foreground">Preferred language</span>
              <Select
                value={contact.preferred_language ?? DEFAULT_LANGUAGE}
                onValueChange={handleLanguageChange}
                disabled={languagePending}
              >
                <SelectTrigger className="h-7 w-40 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.code} value={opt.code}>{opt.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <ChannelToggle
                label="Email"
                allowed={!contact.email_opt_out}
                disabled={!!contact.dnc_status || channelLoading === "email"}
                loading={channelLoading === "email"}
                onChange={() => handleChannelToggle("email")}
              />
              <ChannelToggle
                label="SMS"
                allowed={!contact.sms_opt_out}
                disabled={!!contact.dnc_status || channelLoading === "sms"}
                loading={channelLoading === "sms"}
                onChange={() => handleChannelToggle("sms")}
              />
              <ChannelToggle
                label="Phone"
                allowed={!contact.phone_opt_out}
                disabled={!!contact.dnc_status || channelLoading === "phone"}
                loading={channelLoading === "phone"}
                onChange={() => handleChannelToggle("phone")}
              />
              <ChannelToggle
                label="Direct Mail"
                allowed={!contact.direct_mail_opt_out}
                disabled={channelLoading === "direct_mail"}
                loading={channelLoading === "direct_mail"}
                onChange={() => handleChannelToggle("direct_mail")}
              />
            </div>
            {contact.dnc_status && (
              <p className="text-[11px] text-red-600">
                Contact is on the Do Not Contact list — phone/SMS/email channels suppressed.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type EditAccess = Awaited<ReturnType<typeof getContactEditAccess>>
type CorrectAccess = Extract<EditAccess, { mode: "correct" }>

/** The correction's fields in words (the server's list decides WHICH show; this only names them). */
const CORRECTION_FIELD_LABELS: Record<string, string> = {
  first_name: "First name", last_name: "Last name", preferred_name: "Preferred name",
  legal_first_name: "Legal first name", legal_middle_name: "Legal middle name", legal_last_name: "Legal last name",
  email: "E-mail", phone: "Phone", phone_secondary: "Second phone",
  mailing_address: "Mailing address", mailing_city: "City", mailing_state: "State", mailing_zip: "ZIP code",
  preferred_language: "Preferred language",
}
const fieldLabel = (f: string) => CORRECTION_FIELD_LABELS[f] ?? "Another field"
const languageName = (code: string | null | undefined) => LANGUAGE_OPTIONS.find((o) => o.code === code)?.name ?? (code || "—")

/**
 * WAVE 159 (lane 159A0, owner OC-4 "compliance needs to also have write capabilities to fix"): the compliance officer's CORRECTION.
 * It asks for the reason in the officer's own words (required), carries the record version it read (the server compares-and-sets
 * on it — a record saved since is refused, and this says "This record changed — reload"), sends ONLY the fields that changed, and
 * shows the receipt the record's audit trail keeps: who, why, what changed, which rule permitted it under which grant.
 */
function ComplianceCorrectionDialog({ open, onOpenChange, contactId, contactName, access, onReload, onSaved }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  contactId: string
  contactName: string
  access: CorrectAccess
  onReload: () => Promise<void>
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [reason, setReason] = useState("")
  const [pending, setPending] = useState(false)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<null | { policy: string; grant: string; reason: string; changes: Array<{ label: string; from: string; to: string }> }>(null)
  const current = (f: string) => access.values[f] ?? ""
  // A fresh open (or a reload that brought a newer version) starts from the record as it is now; the typed reason is kept on a reload.
  useEffect(() => {
    if (!open) return
    setDraft(Object.fromEntries(access.fields.map((f) => [f, access.values[f] ?? ""])))
    setStale(false); setError(null)
  }, [open, access.version, access.fields, access.values])
  useEffect(() => { if (open) { setReason(""); setReceipt(null) } }, [open])

  const changed = access.fields.filter((f) => (draft[f] ?? "").trim() !== current(f).trim())
  const canSave = reason.trim().length > 0 && changed.length > 0 && !pending && !stale
  const shown = (f: string, v: string) => (f === "preferred_language" ? languageName(v) : v.trim() || "(blank)")

  async function save() {
    if (!canSave) return
    setPending(true); setError(null)
    try {
      // Only what changed; a cleared field is sent as empty (null). The SERVER judges every key against the act's list.
      const updates = Object.fromEntries(changed.map((f) => [f, (draft[f] ?? "").trim() || null])) as unknown as Parameters<typeof updateContact>[1]
      const res = await updateContact(contactId, updates, { expectedVersion: access.version, reason: reason.trim() })
      if (!res.success) {
        // The server compared the version this screen read: a record saved since is refused, never overwritten.
        if (/changed since you opened it/i.test(String(res.error ?? ""))) setStale(true)
        else setError(res.error ?? "The correction was not saved.")
        return
      }
      const r = (res as { receipt?: { policy?: string; grant?: string } }).receipt
      setReceipt({
        policy: r?.policy ?? "Compliance correction of a contact record", grant: r?.grant ?? "", reason: reason.trim(),
        changes: changed.map((f) => ({ label: fieldLabel(f), from: shown(f, current(f)), to: shown(f, draft[f] ?? "") })),
      })
      onSaved()
    } finally {
      setPending(false)
    }
  }

  const savedAt = (() => { const d = new Date(access.version); return Number.isNaN(d.getTime()) ? null : d.toLocaleString() })()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="compliance-correction-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-indigo-600" />Correct {contactName}&apos;s record</DialogTitle>
          <DialogDescription>
            A compliance correction. Your reason and what you change are kept on this contact&apos;s audit trail.
            {savedAt && !receipt ? ` You are correcting the record as it was saved on ${savedAt}.` : ""}
          </DialogDescription>
        </DialogHeader>

        {receipt ? (
          <div className="space-y-3 text-sm" data-testid="compliance-correction-receipt">
            <p className="flex items-center gap-2 font-medium text-emerald-700"><ShieldCheck className="h-4 w-4" />Correction saved</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
              <dt className="text-muted-foreground">Who</dt><dd>You, as this brokerage&apos;s compliance officer</dd>
              <dt className="text-muted-foreground">Why</dt><dd>&ldquo;{receipt.reason}&rdquo;</dd>
              <dt className="text-muted-foreground">Changed</dt>
              <dd><ul className="space-y-0.5">{receipt.changes.map((c) => <li key={c.label}><span className="font-medium">{c.label}</span>: {c.from} → {c.to}</li>)}</ul></dd>
              <dt className="text-muted-foreground">Permitted by</dt><dd>{receipt.policy}{receipt.grant ? ` — your grant: ${receipt.grant}` : ""}</dd>
            </dl>
            <Link href={`/dashboard/admin/ai-audit?entityType=contact&entityId=${contactId}`} className="inline-flex min-h-[24px] items-center text-indigo-700 underline underline-offset-2">
              See it on this contact&apos;s audit trail
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {stale && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="compliance-correction-stale">
                <span><span className="font-semibold">This record changed — reload.</span> Someone saved this contact after you opened it, so nothing was changed. Reload to see it as it is now, then make your correction again.</span>
                <Button size="sm" variant="outline" className="gap-1" onClick={() => { void onReload() }}><RefreshCw className="h-3.5 w-3.5" />Reload</Button>
              </div>
            )}
            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {access.fields.map((f) => (
                <div key={f} className="space-y-1">
                  <Label htmlFor={`cc-${f}`} className="text-xs">{fieldLabel(f)}{changed.includes(f) ? " · changed" : ""}</Label>
                  {f === "preferred_language" ? (
                    <Select value={draft[f] || DEFAULT_LANGUAGE} onValueChange={(v) => setDraft((d) => ({ ...d, [f]: v }))}>
                      <SelectTrigger id={`cc-${f}`} className="h-9 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{LANGUAGE_OPTIONS.map((o) => <SelectItem key={o.code} value={o.code}>{o.name}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : (
                    <Input id={`cc-${f}`} value={draft[f] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))} className="h-9 text-sm" />
                  )}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor="cc-reason" className="block text-xs leading-snug">Why is this correction needed? <span className="text-red-600">(required — in your own words)</span></Label>
              <Textarea id="cc-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="For example: the buyer's legal name on the signed agreement is spelled differently." />
            </div>
            <p className="text-xs text-muted-foreground">
              A correction changes only this record&apos;s name, contact details, mailing address and language. Who works the contact, its consent and opt-out choices, its stage and its type stay with the people who own them.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          {receipt ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={save} disabled={!canSave} className="gap-1">
                {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save correction{changed.length > 0 ? ` (${changed.length})` : ""}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const AVATAR_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  buyer:             { bg: "bg-blue-100",    text: "text-blue-700",    border: "border-l-blue-500" },
  seller:            { bg: "bg-green-100",   text: "text-green-700",   border: "border-l-green-500" },
  investor:          { bg: "bg-purple-100",  text: "text-purple-700",  border: "border-l-purple-500" },
  lifetime_customer: { bg: "bg-emerald-100", text: "text-emerald-700", border: "border-l-emerald-500" },
  other:             { bg: "bg-gray-100",    text: "text-gray-600",    border: "border-l-gray-400" },
}

const BADGE_COLORS: Record<string, string> = {
  buyer:             "bg-blue-50 text-blue-700",
  seller:            "bg-green-50 text-green-700",
  investor:          "bg-purple-50 text-purple-700",
  lifetime_customer: "bg-emerald-50 text-emerald-700",
  other:             "bg-gray-50 text-gray-600",
}

function ActionBtn({
  icon: Icon,
  label,
  onClick,
  tone,
}: {
  icon: any
  label: string
  onClick?: () => void
  tone?: "green" | "purple" | "blue" | "indigo"
}) {
  const toneClass =
    tone === "green"   ? "hover:text-green-600 hover:border-green-400"
    : tone === "purple" ? "hover:text-purple-600 hover:border-purple-400"
    : tone === "blue"   ? "hover:text-blue-600 hover:border-blue-400"
    : tone === "indigo" ? "hover:text-indigo-600 hover:border-indigo-400"
    : "hover:text-foreground hover:border-foreground"
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-7 px-2 rounded-md border bg-background text-xs font-medium",
        "flex items-center gap-1 text-muted-foreground transition-colors",
        toneClass,
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  )
}

function ChannelToggle({
  label,
  allowed,
  disabled,
  loading,
  onChange,
}: {
  label: string
  allowed: boolean
  disabled?: boolean
  loading?: boolean
  onChange: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-2 py-1.5">
      <span className="text-xs font-medium">{label}</span>
      <div className="flex items-center gap-1.5">
        {loading && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
        <Switch checked={allowed} disabled={disabled} onCheckedChange={onChange} />
      </div>
    </div>
  )
}
