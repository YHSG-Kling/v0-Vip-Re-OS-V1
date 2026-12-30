cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; python3 - <<'PYEOF'
F='app/dashboard/campaigns/ads/ads-dashboard-client.tsx'
s=open(F).read()
s=s.replace("chooseAdPayerAction, type AdPlanBrief }","chooseAdPayerAction, adLoopItemsAction, approveAdLoopItemAction, type AdPlanBrief }")
s=s.replace('''function AdAccountConnectCard(''','''/** Why we paused it, and what is waiting for one press (the after-launch watch loop). */
function AdLoopBlock({ campaignId }: { campaignId: string }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof adLoopItemsAction>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => adLoopItemsAction(campaignId).then(setItems).catch(() => setItems({ pausedWhy: null, open: [], error: "Could not check what is waiting on this ad." })), [campaignId])
  useEffect(() => { void load() }, [load])
  if (!items || (!items.pausedWhy && !items.open.length && !items.error)) return null
  return (
    <div className="mb-4 space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-ad-loop>
      {items.pausedWhy && <p className="font-medium">We paused this ad because {items.pausedWhy}. Nothing is being spent.</p>}
      {items.open.map((i) => (
        <div key={i.id} className="space-y-2">
          <p>{i.text}</p>
          <Button size="sm" className="min-h-11" disabled={busy} onClick={async () => {
            setBusy(true); setError(null)
            const r = await approveAdLoopItemAction(i.id)
            if (!r.success) setError(r.error ?? "It was not done.")
            setBusy(false); void load()
          }}>{i.kind === "resume" ? "Resume the ad" : "Approve the keyword changes"}</Button>
        </div>
      ))}
      {(error || items.error) && <p role="alert">{error ?? items.error}</p>}
    </div>
  )
}

function AdAccountConnectCard(''')
s=s.replace('''                          {staleNotice && <p className="-mt-2 mb-4 text-xs text-amber-800" data-ad-reading-stale>{staleNotice}</p>}
''','''                          {staleNotice && <p className="-mt-2 mb-4 text-xs text-amber-800" data-ad-reading-stale>{staleNotice}</p>}
                          {!!(campaign.targeting_config as { external_campaign_id?: string } | null)?.external_campaign_id && <AdLoopBlock campaignId={campaign.id} />}
''')
open(F,'w').write(s)
PYEOF
grep -n "^import.*from \"react\"" app/dashboard/campaigns/ads/ads-dashboard-client.tsx