cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; python3 - <<'PYEOF'
A='app/dashboard/campaigns/ads/ads-campaign-actions.ts'
s=open(A).read()
s=s.replace('''/** What the watch loop is waiting on''','''async function adLoopSeat() {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return null
  const { createServiceClient } = await import("@/lib/supabase/service")
  return { brokerageId: session.brokerageId, userId: session.userId, svc: createServiceClient() }
}

/** What the watch loop is waiting on''')
s=s.replace('''  const { executeAdManagerAction } = await import("@/lib/ads/ad-manager")
  const out = await executeAdManagerAction(actionId, who.userId)
  const r = out.result as { reason?: string; error?: string }
  return out.status === "succeeded" ? { success: true } : { success: false, error: r.reason ?? r.error ?? "It was not done." }
}''','''  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string }>({ brokerageId: who.brokerageId, action: "ads.proposal.approve", actor: { type: "user", userId: who.userId }, subject: { type: "ad_manager_action", id: actionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { kind } }, async () => {
    const { executeAdManagerAction } = await import("@/lib/ads/ad-manager")
    const out = await executeAdManagerAction(actionId, who.userId)
    const r = out.result as { reason?: string; error?: string }
    revalidatePath("/dashboard/campaigns/ads")
    return out.status === "succeeded" ? { success: true } : { success: false, error: r.reason ?? r.error ?? "It was not done." }
  })
}''')
open(A,'w').write(s)
PYEOF
F=app/dashboard/campaigns/ads/ads-dashboard-client.tsx; grep -n "See status\|data-ad-status\|^function AdAccountConnectCard\|^function \|chooseAdPayerAction\|<AdPlanPanel\|key={campaign.id}\|campaigns.map" $F | head -40; sed -n 1595,1680p $F