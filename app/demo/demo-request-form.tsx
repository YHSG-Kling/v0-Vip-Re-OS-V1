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
// WAVE 159 (159E1): the optional phone number every capture form carries, validated by the ONE check.
// WAVE 159 ROUND Y (Y9, addendum §4): Box A and Box B from the ONE consent component, the platform company as the one sender (see
// app/get-started/get-started-form.tsx); the marketing-email preference stays its own server-worded box.
import { PLATFORM_CONTROLLER_NAME, phoneFieldProblem } from '@/lib/kernel/compliance/consent-component'
import { ConsentBoxes, useConsentBoxes } from '@/app/components/forms/ConsentBoxes'

const PLATFORM_PHONE_CHANNELS = ['sms', 'voice'] as const
const NOTICE_HREF = '/privacy/request#notice'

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
  const consent = useConsentBoxes('platform_inquiry', PLATFORM_CONTROLLER_NAME, PLATFORM_PHONE_CHANNELS)

  function submit() {
    const phoneProblem = phoneFieldProblem(phone)
    if (phoneProblem) { setErr(phoneProblem); return }
    setErr(null)
    startTransition(async () => {
      const r = await requestPlatformDemoAction({ name, email, phone, company, roleInterest: role, preferredTimes: times, marketingConsent: mkt ? { given: mktGiven, version: mkt.version } : null, consent: consent.submission })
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
            <Input id="demo-phone" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="305 555 0123" aria-describedby="demo-consent-phone-note" />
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
        <ConsentBoxes {...consent.boxProps} idPrefix="demo-consent" noticeHref={NOTICE_HREF} />
        {mkt && (
          <label htmlFor="demo-marketing-consent" className="flex min-h-6 items-start gap-2.5 text-sm leading-relaxed text-muted-foreground" data-consent-wording={mkt.key} data-consent-version={mkt.version}>
            <input id="demo-marketing-consent" type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={mktGiven} onChange={(e) => setMktGiven(e.target.checked)} />
            <span><span className="font-semibold text-foreground">Marketing email (optional).</span> {mkt.text}{mkt.heldLabel ? <span className="block font-medium">{mkt.heldLabel}</span> : null}</span>
          </label>
        )}
        {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
        <Button disabled={pending || !email} onClick={submit} className="w-full">
          {pending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}Request the demo
        </Button>
        <p className="text-[11px] text-muted-foreground text-center">A human follows up to schedule — no auto-booking, no credit card.</p>
      </CardContent>
    </Card>
  )
}
