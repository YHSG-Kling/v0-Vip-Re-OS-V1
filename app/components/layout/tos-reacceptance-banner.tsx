'use client'

// Persistent "terms have changed, please re-accept" banner — the re-prompt gate
// for platform_tos_acceptances (readerless-write-census: tos_version/email were
// written at signup and nothing ever checked them again against a later version
// bump). Same slot/pattern as ImpersonationBanner. Silent for a user who has
// already accepted the current version, or who isn't signed in.
// Wave 159 (lane 159L resumed): it also names each legal document whose version changed since this person's receipt, linked to
// the exact version, with its draft label while counsel has not approved it — and a refused acknowledgment is said, not swallowed.
import { useEffect, useState, useTransition } from 'react'
import { ShieldAlert } from 'lucide-react'
import { checkCurrentUserTosStatusAction, acceptCurrentTosAsCurrentUserAction } from '@/app/actions/public/tos-acceptance'

type ChangedDocument = { title: string; href: string; versionLabel: string; binding: boolean }
type AgreementToSign = { title: string; href: string; versionLabel: string; canSign: boolean }

export function TosReacceptanceBanner() {
  const [needsAcceptance, setNeedsAcceptance] = useState(false)
  // Legal r4 (P2.4): the person's own click acknowledges only their own documents. When the brokerage's agreement is all that is
  // outstanding there is no button (a click could never clear it, so the banner would loop); a seat that may sign it is sent to
  // Billing, and everyone else is told who signs it.
  const [personalAcceptance, setPersonalAcceptance] = useState(false)
  const [agreement, setAgreement] = useState<AgreementToSign | null>(null)
  const [currentVersion, setCurrentVersion] = useState('')
  const [documents, setDocuments] = useState<ChangedDocument[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  async function refresh() {
    try {
      const result = await checkCurrentUserTosStatusAction()
      if (result.ok) {
        setNeedsAcceptance(result.needsAcceptance)
        setPersonalAcceptance(result.personalAcceptance ?? result.needsAcceptance)
        setAgreement(result.agreement ?? null)
        setCurrentVersion(result.currentVersion)
        setDocuments(result.documents ?? [])
      }
    } catch { /* signed out */ }
  }

  useEffect(() => { refresh() }, [])

  if (!needsAcceptance) return null

  // A refused acknowledgment is shown and stays shown: the status is read again only after a click that was recorded, and nothing
  // retries on its own.
  const accept = () =>
    startTransition(async () => {
      const r = await acceptCurrentTosAsCurrentUserAction()
      if (!r.ok) { setError(r.error ?? 'Your acknowledgment was not recorded — please try again.'); return }
      setError(null)
      await refresh()
    })

  return (
    <div className="bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
      {personalAcceptance && (
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            Our Terms of Service have been updated{currentVersion ? ` (${currentVersion})` : ''}. Please review and re-accept to continue.
          </span>
          <button
            onClick={accept}
            disabled={pending}
            data-legal-reprompt="accept"
            className="inline-flex items-center gap-1 rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-60"
          >
            {pending ? 'Accepting…' : 'I accept'}
          </button>
        </div>
      )}
      {agreement && (
        <div className="flex items-center gap-3" data-legal-reprompt="agreement">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {agreement.canSign
              ? `${agreement.title}.`
              : "Your brokerage's legal name has changed, so its Subscription Agreement must be signed again by an owner or administrator who can sign for the brokerage. Nothing is needed from you."}
          </span>
          {agreement.canSign && (
            <a href={agreement.href} data-legal-reprompt="sign-on-billing"
              className="inline-flex items-center gap-1 rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900">
              Sign on Billing
            </a>
          )}
        </div>
      )}
      {documents.length > 0 && (
        <ul className="mt-1 ml-7 flex flex-wrap gap-x-4 gap-y-1 text-xs" data-legal-reprompt="changed-documents">
          {documents.map((d) => (
            <li key={d.href}>
              <a href={d.href} target="_blank" rel="noreferrer" className="underline">{d.title}</a>
              {' '}— version {d.versionLabel}{d.binding ? '' : ' (not yet in force — this version binds no one until VIPAgents.ai records its approval)'}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-1 ml-7 text-xs font-semibold">{error}</p>}
    </div>
  )
}
