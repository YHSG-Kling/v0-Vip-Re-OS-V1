'use client'

// Public demo-request capture → platform growth funnel (source 'demo_request').
// Honest confirmation: a human follows up to schedule — nothing is auto-booked.
import { useEffect, useState, useTransition } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { requestPlatformDemoAction, getPlatformMarketingConsent } from '@/app/actions/superadmin/platform-growth'
// WAVE 159 (159E1): the optional phone number every capture form carries, validated by the ONE check, and the note that says
// a phone number is never a marketing consent (the store's phone_field_note).
import { CONSENT_WORDING_HELD_LABEL, PLATFORM_CONTROLLER_NAME, controllerStatementKey, phoneFieldProblem, renderSiteWording } from '@/lib/kernel/compliance/consent-component'

const PHONE_NOTE = renderSiteWording('phone_field_note', { brandName: 'our team' })
// Wave 159 resume (159E1, G159-14 item 4): on the platform's own funnel the platform is the controller.
const CONTROLLER = renderSiteWording(controllerStatementKey(PLATFORM_CONTROLLER_NAME), { brandName: PLATFORM_CONTROLLER_NAME })

type PlatformMarketingConsent = Awaited<ReturnType<typeof getPlatformMarketingConsent>>

const ROLES = [
  { v: 'solo_agent', l: 'Solo agent' }, { v: 'team', l: 'Team' },
  { v: 'brokerage', l: 'Brokerage' }, { v: 'multi_location', l: 'Multi-location' },
]

export function DemoRequestForm() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState('brokerage')
  const [times, setTimes] = useState('')
  const [done, setDone] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  // WAVE 158 (158J): the OPTIONAL marketing-email box (see app/get-started/get-started-form.tsx) — server-worded, never pre-checked,
  // shown with its held label while the wording is held.
  const [mkt, setMkt] = useState<PlatformMarketingConsent>(null)
  const [mktGiven, setMktGiven] = useState(false)
  useEffect(() => { getPlatformMarketingConsent().then(setMkt).catch(() => null) }, [])

  function submit() {
    const phoneProblem = phoneFieldProblem(phone)
    if (phoneProblem) { setErr(phoneProblem); return }
    setErr(null)
    startTransition(async () => {
      const r = await requestPlatformDemoAction({ name, email, phone, company, roleInterest: role, preferredTimes: times, marketingConsent: mkt ? { given: mktGiven, version: mkt.version } : null })
      if (r.ok) setDone(true)
      else setErr(r.error)
    })
  }

  if (done) {
    return (
      <Card><CardContent className="p-8 text-center">
        <CheckCircle2 className="h-10 w-10 mx-auto mb-3 text-emerald-600" />
        <p className="font-medium">Request received.</p>
        <p className="text-sm text-muted-foreground mt-1">
          A real person on our team will email you{times.trim() ? ' about the times you suggested' : ''} to confirm a
          15-minute slot — usually within one business day. Nothing has been scheduled automatically.
        </p>
      </CardContent></Card>
    )
  }

  return (
    <Card>
      <CardContent className="p-6 space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div><Label className="text-xs">Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label className="text-xs">Work email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@brokerage.com" /></div>
          <div>
            <Label htmlFor="demo-phone" className="text-xs">Phone (optional)</Label>
            <Input id="demo-phone" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="305 555 0123" aria-describedby={PHONE_NOTE ? 'demo-phone-note' : undefined} />
          </div>
          <div><Label className="text-xs">Brokerage / company</Label><Input value={company} onChange={(e) => setCompany(e.target.value)} /></div>
          <div><Label className="text-xs">You&apos;re a…</Label>
            <select className="w-full rounded border p-2 text-sm" value={role} onChange={(e) => setRole(e.target.value)}>
              {ROLES.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}
            </select>
          </div>
        </div>
        <div>
          <Label className="text-xs">Times that work for you (free-form)</Label>
          <Textarea rows={3} value={times} onChange={(e) => setTimes(e.target.value)}
            placeholder="e.g. weekday mornings ET, or Tue/Thu after 3pm" />
        </div>
        {mkt && (
          <label htmlFor="demo-marketing-consent" className="flex items-start gap-2 text-[11px] text-muted-foreground" data-consent-wording={mkt.key} data-consent-version={mkt.version}>
            <input id="demo-marketing-consent" type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={mktGiven} onChange={(e) => setMktGiven(e.target.checked)} />
            <span>Optional. {mkt.text}{mkt.heldLabel ? <span className="block font-medium">{mkt.heldLabel}</span> : null}</span>
          </label>
        )}
        {PHONE_NOTE && (
          <p id="demo-phone-note" className="text-[11px] text-muted-foreground" data-consent-wording={PHONE_NOTE.key} data-consent-version={PHONE_NOTE.version}>
            {PHONE_NOTE.text}{PHONE_NOTE.held ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
          </p>
        )}
        {CONTROLLER && (
          <p className="text-[11px] text-muted-foreground" data-consent-wording={CONTROLLER.key} data-consent-version={CONTROLLER.version}>
            {CONTROLLER.text}{CONTROLLER.held ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
          </p>
        )}
        {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
        <Button disabled={pending || !email} onClick={submit} className="w-full">
          {pending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}Request the demo
        </Button>
        <p className="text-[11px] text-muted-foreground text-center">A human follows up to schedule — no auto-booking, no credit card.</p>
        {/* WAVE 158 (158J): the notice at collection. */}
        <p className="text-[11px] text-muted-foreground text-center"><a href="/privacy/request#notice" className="underline underline-offset-2" data-privacy-notice-link="platform_prospect">Privacy notice and requests</a></p>
      </CardContent>
    </Card>
  )
}
