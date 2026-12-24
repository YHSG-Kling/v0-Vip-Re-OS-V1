'use client'

// Persistent "you are acting as {tenant}" banner. Renders on every page whenever the
// signed-in platform-staff member has an active impersonation session, with a one-click
// Exit. Non-staff users never see it (the action returns { active:false }).
//
// WAVE 159 ROUND Y (lane Y6, G159-N25): the banner also carries the SUPPORT GRANT — the staff member on a full session sees in
// words whether they may change this tenant's seller decisions (another staff member's approval, or a bounded break-glass they can
// declare here once), and an impersonate-capable staff member sees the OTHER staff sessions waiting on them to approve, or to
// review a break-glass. The rules are the server's (lib/platform/impersonation.ts decideSupportGrant); this only asks and shows.
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, LogOut } from 'lucide-react'
import { toast } from 'sonner'
import {
  getActiveImpersonationAction, exitTenantAction, declareBreakGlassAction, decideSupportGrantAction,
  type ActiveImpersonation, type SupportGrantQueueItem,
} from '@/app/actions/superadmin/impersonation'

const AUDIENCES: Array<[string, string]> = [
  ['listing_agent', "The listing's agent"],
  ['tenant_admins', "The tenant's owner and admins"],
  ['compliance_officer', "The tenant's compliance officer"],
]

export function ImpersonationBanner() {
  const router = useRouter()
  const [state, setState] = useState<ActiveImpersonation>({ active: false })
  const [pending, startTransition] = useTransition()
  const [glassOpen, setGlassOpen] = useState(false)
  const [glassReason, setGlassReason] = useState('')
  const [glassAudience, setGlassAudience] = useState('listing_agent')

  async function refresh() {
    try { setState(await getActiveImpersonationAction()) } catch { /* not staff / signed out */ }
  }
  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 30_000) // reflect auto-expiry
    return () => clearInterval(t)
  }, [])

  const queue = state.queue ?? []
  if (!state.active && queue.length === 0) return null

  // exitTenantAction RESOLVES a refusal ({ ok:false, error:"…it is still active." }). The result
  // was dropped, so a session that could not be ended gave the staff member no word that the
  // impersonation was still live (the banner re-read below was the only, silent, signal).
  const exit = () =>
    startTransition(async () => {
      const ended = await exitTenantAction()
      if (!ended.ok) toast.error(ended.error ?? 'Could not end the impersonation session — it is still active.')
      await refresh()
      router.refresh()
    })

  const declare = () =>
    startTransition(async () => {
      const r = await declareBreakGlassAction({ reason: glassReason, audience: glassAudience })
      if (!r.ok) { toast.error(r.error ?? 'The break-glass was not recorded.'); return }
      toast.success('Break-glass recorded. Another staff member will review it.')
      setGlassOpen(false)
      setGlassReason('')
      await refresh()
    })

  const expires = state.expiresAt ? new Date(state.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null
  const grant = state.grant

  return (
    <div>
      {state.active ? (
        <div className="flex flex-col gap-1 bg-amber-500 px-4 py-2 text-sm font-medium text-amber-950">
          <div className="flex items-center gap-3">
            <Eye className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">
              {/* User-granular sessions name the target USER; tenant-wide sessions name the brokerage. */}
              {state.targetUserName ? (
                <>Acting as <strong>{state.targetUserName}</strong> at <strong>{state.targetBrokerageName ?? 'tenant'}</strong></>
              ) : (
                <>Acting as <strong>{state.targetBrokerageName ?? 'tenant'}</strong></>
              )}
              {state.mode === 'read_only' && <span className="ml-1 rounded bg-amber-700/20 px-1.5 py-0.5 text-[11px]">read-only</span>}
              {expires && <span className="ml-2 text-amber-900/80">· session ends {expires}</span>}
            </span>
            <button
              onClick={exit}
              disabled={pending}
              className="inline-flex items-center gap-1 rounded bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5" /> {pending ? 'Exiting…' : 'Exit tenant'}
            </button>
          </div>
          {state.mode === 'full' && grant ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-normal">
              <span>Seller decisions: {grant.words}</span>
              {!grant.canWrite && !grant.breakGlassUsed && !glassOpen ? (
                <button type="button" onClick={() => setGlassOpen(true)} className="underline">Declare a break-glass (emergency)</button>
              ) : null}
            </div>
          ) : null}
          {glassOpen ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-normal">
              <input value={glassReason} onChange={(e) => setGlassReason(e.target.value)} placeholder="Why this cannot wait for an approval" className="min-w-[16rem] flex-1 rounded border border-amber-900/40 bg-amber-50 px-1.5 py-0.5 text-amber-950" />
              <select value={glassAudience} onChange={(e) => setGlassAudience(e.target.value)} className="rounded border border-amber-900/40 bg-amber-50 px-1 py-0.5 text-amber-950">
                {AUDIENCES.map(([v, label]) => <option key={v} value={v}>Tell: {label}</option>)}
              </select>
              <button type="button" disabled={pending} onClick={declare} className="rounded bg-amber-950 px-2 py-0.5 text-amber-50 disabled:opacity-60">Record break-glass</button>
              <button type="button" disabled={pending} onClick={() => setGlassOpen(false)} className="underline">Cancel</button>
            </div>
          ) : null}
        </div>
      ) : null}
      {queue.length > 0 ? <SupportGrantQueue items={queue} onDone={refresh} /> : null}
    </div>
  )
}

/** Other staff members' sessions waiting on this viewer — approve one, or review its break-glass. Never their own (the server refuses). */
function SupportGrantQueue({ items, onDone }: { items: SupportGrantQueueItem[]; onDone: () => Promise<void> }) {
  const [pending, startTransition] = useTransition()
  const [reason, setReason] = useState<Record<string, string>>({})
  const [audience, setAudience] = useState<Record<string, string>>({})
  const act = (item: SupportGrantQueueItem, decision: 'approve' | 'uphold' | 'reject') =>
    startTransition(async () => {
      const r = await decideSupportGrantAction({ sessionId: item.sessionId, decision, reason: reason[item.sessionId] ?? '', audience: audience[item.sessionId] ?? 'listing_agent' })
      if (!r.ok) { toast.error(r.error ?? 'Your decision was not recorded.'); return }
      toast.success(decision === 'approve' ? 'Approved.' : decision === 'uphold' ? 'Break-glass upheld.' : 'Break-glass rejected — the session was ended.')
      await onDone()
    })
  return (
    <div className="space-y-1 bg-sky-100 px-4 py-2 text-xs text-sky-950">
      <p className="font-medium">Support sessions waiting on you</p>
      {items.map((item) => (
        <div key={item.sessionId} className="flex flex-wrap items-center gap-2">
          <span className="flex-1">
            {item.actorEmail ?? 'A staff member'} in <strong>{item.tenantName ?? 'a tenant'}</strong>
            {item.waitingFor === 'needs_review' ? <> declared a break-glass: “{item.breakGlassReason ?? 'no reason given'}”</> : <> asks to change seller decisions: “{item.sessionReason ?? 'no reason given'}”</>}
          </span>
          <input value={reason[item.sessionId] ?? ''} onChange={(e) => setReason((m) => ({ ...m, [item.sessionId]: e.target.value }))} placeholder="Your reason" className="rounded border px-1.5 py-0.5" />
          {item.waitingFor === 'needs_approval' ? (
            <>
              <select value={audience[item.sessionId] ?? 'listing_agent'} onChange={(e) => setAudience((m) => ({ ...m, [item.sessionId]: e.target.value }))} className="rounded border px-1 py-0.5">
                {AUDIENCES.map(([v, label]) => <option key={v} value={v}>Tell: {label}</option>)}
              </select>
              <button type="button" disabled={pending} onClick={() => act(item, 'approve')} className="rounded bg-sky-900 px-2 py-0.5 text-sky-50 disabled:opacity-60">Approve</button>
            </>
          ) : (
            <>
              <button type="button" disabled={pending} onClick={() => act(item, 'uphold')} className="rounded bg-sky-900 px-2 py-0.5 text-sky-50 disabled:opacity-60">Uphold</button>
              <button type="button" disabled={pending} onClick={() => act(item, 'reject')} className="rounded bg-red-800 px-2 py-0.5 text-red-50 disabled:opacity-60">Reject and end it</button>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
