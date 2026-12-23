"use client"

/**
 * THE TWIN GRANT (wave 159, round Y, lane Y8 — DG-02).
 *
 * TwinGrantPanel — on the owner's own twin card: what the grant ledger holds for this twin (where it may be used, which
 * websites, who may hear it, which kinds of words, until when, and the receipt), the form to grant it, and the button to
 * withdraw it. The person grants it themselves (app/actions/twin-studio.ts confirmMyTwinGrant).
 *
 * TwinEvidenceForm — on the approval queue, for staff: records what staff WITNESSED (a signed release, an in-person
 * recording). It is evidence, never consent — nothing it records lets the twin be used until the agent confirms
 * (recordTwinGrantEvidenceForAgent writes a row with no consenter).
 *
 * The vocabulary arrives as a PROP from the server page (lib/did/contract.ts is never imported into a browser bundle; only its
 * wording TYPE is named here, a type-only import that is erased at build).
 */

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ShieldCheck, ShieldAlert } from "lucide-react"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Textarea } from "@/app/components/ui/textarea"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/app/components/ui/dialog"
import { toast } from "sonner"
import type { TwinGrantWording } from "@/lib/did/contract"
import { confirmMyTwinGrant, withdrawMyTwinGrant, recordTwinGrantEvidenceForAgent, type Twin } from "@/app/actions/twin-studio"

export interface TwinGrantVocabulary {
  wording: TwinGrantWording
  consentVersion: string
  channels: Array<{ value: string; label: string }>
  recipients: Array<{ value: string; label: string }>
  scripts: Array<{ value: string; label: string }>
  purposes: Array<{ key: string; label: string; uses: string[]; channels: string[] }>
}

type Choice = { purposes: string[]; channels: string[]; domains: string; recipient: string; scripts: string[]; expiresAt: string }

function emptyChoice(v: TwinGrantVocabulary): Choice {
  return { purposes: [], channels: [], domains: "", recipient: v.recipients[2]?.value ?? "", scripts: [v.scripts[0]?.value ?? ""].filter(Boolean), expiresAt: "" }
}

/** The grant the form sends: uses from the purposes ticked; a recipient choice covers every narrower audience (ordered). */
function toGrant(v: TwinGrantVocabulary, c: Choice) {
  const uses = [...new Set(v.purposes.filter((p) => c.purposes.includes(p.key)).flatMap((p) => p.uses))]
  return {
    grantVersion: v.wording.version,
    uses,
    channels: c.channels,
    domains: c.channels.includes("website_embed") ? c.domains.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean) : [],
    recipientClasses: c.recipient ? [c.recipient] : [],
    scriptClasses: c.scripts,
    expiresAt: c.expiresAt ? new Date(`${c.expiresAt}T23:59:59`).toISOString() : null,
  }
}

function GrantFields({ v, c, set, idPrefix }: { v: TwinGrantVocabulary; c: Choice; set: (c: Choice) => void; idPrefix: string }) {
  const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])
  const choosePurpose = (key: string) => {
    const purposes = toggle(c.purposes, key)
    // Ticking a purpose ticks the places it is used; unticking leaves the channels as the person set them.
    const added = v.purposes.find((p) => p.key === key && purposes.includes(key))?.channels ?? []
    set({ ...c, purposes, channels: [...new Set([...c.channels, ...added])] })
  }
  return (
    <div className="space-y-4 text-sm">
      <fieldset className="space-y-1.5">
        <legend className="font-medium">What your twin may be used for</legend>
        {v.purposes.map((p) => (
          <label key={p.key} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={c.purposes.includes(p.key)} onChange={() => choosePurpose(p.key)} />
            <span>{p.label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-1.5">
        <legend className="font-medium">Where it may be used</legend>
        {v.channels.map((ch) => (
          <label key={ch.value} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={c.channels.includes(ch.value)} onChange={() => set({ ...c, channels: toggle(c.channels, ch.value) })} />
            <span>{ch.label}</span>
          </label>
        ))}
      </fieldset>
      {c.channels.includes("website_embed") && (
        <div>
          <Label htmlFor={`${idPrefix}-domains`}>Websites it may appear on</Label>
          <Input id={`${idPrefix}-domains`} className="mt-1.5" placeholder="example.com, www.mysite.com" value={c.domains} onChange={(e) => set({ ...c, domains: e.target.value })} />
          <p className="text-xs text-muted-foreground mt-1">Only these exact websites. Separate several with commas.</p>
        </div>
      )}
      <div>
        <Label htmlFor={`${idPrefix}-recipients`}>Who may hear or see it</Label>
        <select id={`${idPrefix}-recipients`} className="mt-1.5 block w-full rounded-md border bg-background px-2 py-1.5" value={c.recipient} onChange={(e) => set({ ...c, recipient: e.target.value })}>
          {v.recipients.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <p className="text-xs text-muted-foreground mt-1">Each choice includes everyone listed above it.</p>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="font-medium">What kind of words it may say</legend>
        {v.scripts.map((s) => (
          <label key={s.value} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={c.scripts.includes(s.value)} onChange={() => set({ ...c, scripts: toggle(c.scripts, s.value) })} />
            <span>{s.label}</span>
          </label>
        ))}
      </fieldset>
      <div>
        <Label htmlFor={`${idPrefix}-expires`}>End date (optional)</Label>
        <Input id={`${idPrefix}-expires`} type="date" className="mt-1.5" value={c.expiresAt} onChange={(e) => set({ ...c, expiresAt: e.target.value })} />
      </div>
    </div>
  )
}

function describeTerms(v: TwinGrantVocabulary, t: NonNullable<Twin["likenessGrant"]>["terms"]): string {
  if (!t) return ""
  const label = (list: Array<{ value: string; label: string }>, x: string) => list.find((i) => i.value === x)?.label ?? x
  const places = t.channels.map((c) => label(v.channels, c)).join("; ")
  const sites = t.domains.length ? ` Websites: ${t.domains.join(", ")}.` : ""
  const who = t.recipientClasses.map((r) => label(v.recipients, r)).join("; ")
  const words = t.scriptClasses.map((s) => label(v.scripts, s)).join("; ")
  return `Where: ${places}.${sites} Who: ${who}. Words: ${words}.`
}

export function TwinGrantPanel({ twin, vocabulary: v }: { twin: Twin; vocabulary: TwinGrantVocabulary }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<Choice>(() => emptyChoice(v))
  const voiceGrant = twin.voiceConsentRecord?.twinGrant ?? null
  const face = twin.likenessGrant ?? null
  const terms = voiceGrant?.terms ?? face?.terms ?? null
  const receipt = voiceGrant?.evidenceSha256 ?? face?.evidenceSha256 ?? null
  const notSwitchedOn = voiceGrant?.ledger === "not_applied" || face?.state === "not_switched_on"
  const awaiting = !!voiceGrant?.awaitingYou || face?.state === "awaiting_you"
  const granted = !!terms && (twin.voiceConsent === "live" || face?.state === "granted")
  const hasSomething = !!twin.voiceId || !!twin.didAvatarId
  const grant = useMemo(() => toGrant(v, choice), [v, choice])
  if (!hasSomething) return null

  function submit() {
    startTransition(async () => {
      const res = await confirmMyTwinGrant({ twinId: twin.id, version: v.consentVersion, ...grant })
      if (res.ok) { toast.success("Your twin grant is recorded"); setOpen(false); router.refresh() }
      else toast.error(res.error ?? "Not recorded")
    })
  }
  function withdraw() {
    startTransition(async () => {
      const res = await withdrawMyTwinGrant({ twinId: twin.id })
      if (res.ok) { toast.success(res.message ?? "Your twin grant is withdrawn everywhere"); router.refresh() }
      else toast.error(res.error ?? "Not withdrawn")
    })
  }

  return (
    <div className="mt-2 rounded border px-2 py-1.5 text-xs space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 font-medium">
          {granted ? <ShieldCheck className="h-3 w-3 text-emerald-600" /> : <ShieldAlert className="h-3 w-3 text-amber-600" />}
          {granted ? "Twin grant recorded" : "Where your twin may be used"}
        </span>
        {granted && <button type="button" className="text-muted-foreground hover:text-foreground underline" disabled={pending} onClick={withdraw}>Withdraw</button>}
      </div>
      {granted && <p className="text-muted-foreground">{describeTerms(v, terms)}{receipt ? ` Receipt ${receipt.slice(0, 12)}.` : ""}</p>}
      {notSwitchedOn && <p className="text-muted-foreground">Choosing channels, websites and audiences for your twin isn&apos;t switched on yet (a platform update is pending). Until then your twin is used only where it already was, and never on a website.</p>}
      {awaiting && <p>Staff recorded evidence for your twin. It isn&apos;t used on that basis — confirm the grant yourself below.</p>}
      {!notSwitchedOn && (
        <Button variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={pending} onClick={() => setOpen(true)}>
          {granted ? "Change where it may be used" : "Grant where it may be used"}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Where your twin may be used</DialogTitle>
            <DialogDescription>Your twin is used only where you allow it here, and you can withdraw this at any time.</DialogDescription>
          </DialogHeader>
          <GrantFields v={v} c={choice} set={setChoice} idPrefix={`grant-${twin.id}`} />
          <p className="text-xs text-muted-foreground">&ldquo;{v.wording.attestation}&rdquo; <span className="italic">(Wording {v.wording.version}: {v.wording.approval})</span></p>
          <p className="text-xs text-muted-foreground">{v.wording.deviceNotice}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} disabled={pending || grant.uses.length === 0 || grant.channels.length === 0 || grant.scriptClasses.length === 0}>I agree — record my grant</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function TwinEvidenceForm({ twin, vocabulary: v }: { twin: Twin; vocabulary: TwinGrantVocabulary }) {
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")
  const [choice, setChoice] = useState<Choice>(() => emptyChoice(v))
  const grant = useMemo(() => toGrant(v, choice), [v, choice])
  function submit() {
    startTransition(async () => {
      const res = await recordTwinGrantEvidenceForAgent({ twinId: twin.id, evidenceNote: note, ...grant })
      if (res.ok) { toast.success("Evidence recorded. The agent still confirms the grant themselves."); setOpen(false) }
      else toast.error(res.error ?? "Not recorded")
    })
  }
  return (
    <>
      <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => setOpen(true)}>Record grant evidence</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Record evidence for this twin</DialogTitle>
            <DialogDescription>
              This records what you witnessed. It is not consent: the twin is not used on the strength of it. The agent confirms
              the grant themselves in Twin Studio.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor={`evidence-${twin.id}`}>What was witnessed</Label>
            <Textarea id={`evidence-${twin.id}`} className="mt-1.5" rows={3} maxLength={2000} placeholder="For example: signed likeness release dated …, kept in the agent's file." value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <GrantFields v={v} c={choice} set={setChoice} idPrefix={`evidence-${twin.id}`} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button onClick={submit} disabled={pending || !note.trim() || grant.uses.length === 0 || grant.channels.length === 0}>Record evidence</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
