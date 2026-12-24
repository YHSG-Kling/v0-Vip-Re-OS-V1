'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { CheckCircle, AlertTriangle, Mail, MessageSquare } from 'lucide-react'
// WAVE 159 (159I, owner OC-27): the software company is VIPAgents.ai — its ONE spelling is the consent kernel's, never a retired one.
import { PLATFORM_CONTROLLER_NAME } from '@/lib/kernel/compliance/consent-component'

type Stage = 'confirm' | 'processing' | 'done' | 'error' | 'invalid'
type Channel = 'email' | 'sms' | 'mail'

/**
 * WAVE 159 (159E2): which kind of recipient a signed link names — read from the link's own (unsecret) payload only to decide
 * which choices to OFFER. The route verifies the signature; nothing here is trusted for the write.
 */
function signedKind(s: string | null): 'c' | 'l' | 'e' | 'p' | null {
  if (!s) return null
  try {
    const payload = s.slice(0, s.lastIndexOf('.')).replace(/-/g, '+').replace(/_/g, '/')
    const k = (JSON.parse(atob(payload)) as { k?: unknown }).k
    // 'p' (159E2 resume): the platform's own email to a prospective subscriber — an address, so email is the only choice offered.
    return k === 'c' || k === 'l' || k === 'e' || k === 'p' ? k : null
  } catch {
    return null
  }
}

export function UnsubscribeClient() {
  const params = useSearchParams()
  const contactId = params.get('contactId')
  // Wave 148 (C16): the per-contact unsubscribe TOKEN the email footer now carries (m910 contacts.unsubscribe_token) — the
  // credential that is not an entity id. The legacy contactId shape still works for links already delivered.
  const token     = params.get('t')
  const tokenContact = params.get('c')
  // Wave 159 (159E2): the SIGNED link — a lead, an address-only subscriber, or a contact with no token.
  const signed    = params.get('s')
  const channel   = (params.get('channel') ?? (token || signed ? 'email' : null)) as Channel | null
  const kind      = signedKind(signed)
  // The PREFERENCE choices: an email link may also stop texts and postal mail — for a person we can name (a contact or a lead).
  // An address-only link names only the address, so it offers email alone; the legacy id link keeps its one channel.
  const offersMore = channel === 'email' && (!!token || kind === 'c' || kind === 'l')

  const [stage, setStage]   = useState<Stage>(() => {
    if ((!contactId && !token && !signed) || !channel) return 'invalid'
    if (signed && !kind) return 'invalid'
    // 'mail' is admitted now that both suppression writers can express it and
    // dispatchDirectMail reads it back. The route's ALLOWED set is the authority;
    // this list must not be narrower or a valid link renders as "invalid link".
    if (channel !== 'email' && channel !== 'sms' && channel !== 'mail') return 'invalid'
    return 'confirm'
  })
  const [alsoSms, setAlsoSms]   = useState(false)
  const [alsoMail, setAlsoMail] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const channelLabel =
    channel === 'sms' ? 'text messages (SMS)' : channel === 'mail' ? 'physical mail' : 'marketing emails'
  const Icon = channel === 'sms' ? MessageSquare : Mail
  const chosen: Channel[] = channel === 'email' ? ['email', ...(offersMore && alsoSms ? ['sms' as const] : []), ...(offersMore && alsoMail ? ['mail' as const] : [])] : channel ? [channel] : []
  const doneLabel = chosen.map((c) => (c === 'sms' ? 'text messages' : c === 'mail' ? 'postal mail' : 'marketing emails')).join(' and ')

  async function handleConfirm() {
    setStage('processing')
    try {
      const credential = signed ? { s: signed } : token ? { token, c: tokenContact } : { contactId }
      const res = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...credential, channel, channels: chosen }),
      })
      const data = await res.json()
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Something went wrong. Please try again.')
        setStage('error')
      } else {
        setStage('done')
      }
    } catch {
      setErrorMsg('Network error. Please try again.')
      setStage('error')
    }
  }

  if (stage === 'invalid') {
    return (
      <PageShell>
        <AlertTriangle className="h-12 w-12 text-amber-600 mx-auto mb-4" />
        <h1 className="text-xl font-semibold text-foreground mb-2">Invalid link</h1>
        <p className="text-muted-foreground text-sm">
          This unsubscribe link is invalid or has expired. Please use the link from your most recent email.
        </p>
      </PageShell>
    )
  }

  if (stage === 'done') {
    return (
      <PageShell>
        <CheckCircle className="h-12 w-12 text-green-600 mx-auto mb-4" />
        <h1 className="text-xl font-semibold text-foreground mb-2">You have been unsubscribed</h1>
        <p className="text-muted-foreground text-sm">
          You will no longer receive {doneLabel} from us. This takes effect immediately.
        </p>
        <p className="text-muted-foreground text-xs mt-4">
          You may still receive messages about an active transaction or a service you asked for, such as a closing update or
          an appointment confirmation.
        </p>
      </PageShell>
    )
  }

  if (stage === 'error') {
    return (
      <PageShell>
        <AlertTriangle className="h-12 w-12 text-destructive mx-auto mb-4" />
        <h1 className="text-xl font-semibold text-foreground mb-2">Something went wrong</h1>
        <p className="text-muted-foreground text-sm mb-6">{errorMsg}</p>
        <Button variant="outline" onClick={() => setStage('confirm')}>Try again</Button>
      </PageShell>
    )
  }

  return (
    <PageShell>
      <Icon className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
      <h1 className="text-xl font-semibold text-foreground mb-2">
        {channel === 'email' ? 'Your email preferences' : `Unsubscribe from ${channelLabel}?`}
      </h1>
      <p className="text-muted-foreground text-sm mb-6 max-w-sm text-center leading-relaxed">
        {channel === 'email'
          ? 'Confirm below to stop all marketing emails from us. No login is needed.'
          : `Clicking confirm will stop all ${channelLabel} immediately.`}
        {' '}You may still receive messages about an active transaction or a service you asked for.
      </p>
      {offersMore && (
        <fieldset className="mb-6 w-full max-w-sm text-left text-sm">
          <legend className="font-medium text-foreground mb-2">Also stop:</legend>
          <label className="flex items-center gap-2 py-1">
            <input type="checkbox" checked={alsoSms} onChange={(e) => setAlsoSms(e.target.checked)} />
            <span>Text messages from us</span>
          </label>
          <label className="flex items-center gap-2 py-1">
            <input type="checkbox" checked={alsoMail} onChange={(e) => setAlsoMail(e.target.checked)} />
            <span>Postal mail from us</span>
          </label>
        </fieldset>
      )}
      <div className="flex gap-3">
        <Button
          variant="destructive"
          onClick={handleConfirm}
          disabled={stage === 'processing'}
        >
          {stage === 'processing' ? 'Processing...' : channel === 'email' ? 'Unsubscribe from marketing emails' : 'Confirm unsubscribe'}
        </Button>
      </div>
    </PageShell>
  )
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-12 bg-background">
      <div className="w-full max-w-md flex flex-col items-center text-center gap-2">
        {children}
      </div>
      <p className="mt-12 text-xs text-muted-foreground">
        Equal Housing Opportunity &mdash; Powered by {PLATFORM_CONTROLLER_NAME}
      </p>
    </main>
  )
}
