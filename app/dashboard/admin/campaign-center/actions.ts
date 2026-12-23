"use server"
import { approveCampaignItem, approveCampaignPlay, type CampaignChannel } from "@/lib/kernel/campaign-center"
import { revalidatePath } from "next/cache"
import { authTenantAdminBrokerage as authBrokerage } from "@/lib/auth/require-caller"

// TOMBSTONE: local authBrokerage merged onto lib/auth/require-caller.ts
// authTenantAdminBrokerage (imported above as `authBrokerage`) — §1/§6 SAME
// BODY census round 3, 2026-09-09.

export async function approveCampaignItemAction(channel: CampaignChannel, id: string): Promise<{ ok: boolean; note?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, note: machine } } // a machine never approves (MN2 P2-3)
  const ctx = await authBrokerage()
  if (!ctx) return { ok: false, note: "Not authorized." }
  const r = await approveCampaignItem(ctx.brokerageId, channel, id, ctx.userId)
  revalidatePath("/dashboard/admin/campaign-center")
  return r
}

// MN2b (review B P2-3): a refusal comes back WITH its reason — never a silent "0 approved" that reads as "nothing to approve".
export async function approveCampaignPlayAction(play: string): Promise<{ approved: number; needsAttention: number; refused?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { approved: 0, needsAttention: 0, refused: machine } } // a machine never approves (MN2 P2-3)
  const ctx = await authBrokerage()
  if (!ctx) return { approved: 0, needsAttention: 0, refused: "Not authorized — nothing was approved." }
  const r = await approveCampaignPlay(ctx.brokerageId, play, ctx.userId)
  revalidatePath("/dashboard/admin/campaign-center")
  return r
}
