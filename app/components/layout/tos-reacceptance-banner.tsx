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

export function TosReacceptanceBanner() {
  const [needsAcceptance, setNeedsAcceptance] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('')
  const [documents, setDocuments] = useState<ChangedDocument[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  async function refresh() {
    try {
      const result = await checkCurrentUserTosStatusAction()
      if (result.ok) {
        setNeedsAcceptance(result.needsAcceptance)
        setCurrentVersion(result.currentVersion)
        setDocuments(result.documents ?? [])
      }
    } catch { /* signed out */ }
  }

  useEffect(() => { refresh() }, [])

  if (!needsAcceptance) return null

  const accept = () =>
    startTransition(async () => {
      const r = await acceptCurrentTosAsCurrentUserAction()
      setError(r.ok ? null : r.error ?? 'Your acknowledgment was not recorded — please try again.')
      await refresh()
    })

  return (
    <div className="bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
      <div className="flex items-center gap-3">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <span className="flex-1">
          Our Terms of Service have been updated{currentVersion ? ` (${currentVersion})` : ''}. Please review and re-accept to continue.
        </span>
        <button
          onClick={accept}
          disabled={pending}
          className="inline-flex items-center gap-1 rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-60"
        >
          {pending ? 'Accepting…' : 'I accept'}
        </button>
      </div>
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
