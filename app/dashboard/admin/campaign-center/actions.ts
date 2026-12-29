"use server"
import { approveCampaignItem, approveCampaignPlay, type CampaignChannel, type CampaignDoors, type CampaignRefusal, type CampaignSeat } from "@/lib/kernel/campaign-center"
import { revalidatePath } from "next/cache"
import { authTenantAdminBrokerage, requireCaller } from "@/lib/auth/require-caller"

// TOMBSTONE: local authBrokerage merged onto lib/auth/require-caller.ts
// authTenantAdminBrokerage — §1/§6 SAME BODY census round 3, 2026-09-09.
//
// THE FIFTH APPROVAL DOOR (wave 159 round QZ pass 11, lane YM — the ruling in force: ONE approver list at every door,
// decideContentPieceApproval). TOMBSTONE: both actions admitted a seat by authTenantAdminBrokerage — the tenant-admin roster,
// tenant-wide — for every channel. The door now resolves the SESSION seat (requireCaller: the person and the tenant, no role list)
// and each channel decides by its own kernel rule (lib/kernel/campaign-center.ts approveCampaignItem): a newsletter, blog post,
// podcast episode or mailer by THE ONE function; a social post and an email campaign at their own doors, handed in below; a
// paid-ad campaign — for which no kernel decision exists — by today's gate, the tenant-wide desk (authTenantAdminBrokerage),
// kept and named.

/** The session seat and the channels' own doors. Fail closed: a machine session or no seat decides nothing, and says why. */
async function campaignDoor(): Promise<{ seat: CampaignSeat; doors: CampaignDoors } | { refused: string }> {
  const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession()
  if (machine) return { refused: machine } // a machine never approves (MN2 P2-3)
  const caller = await requireCaller()
  if (!caller.ok) return { refused: "Not authorized — nothing was approved." }
  const seat: CampaignSeat = { brokerageId: caller.brokerageId, userId: caller.userId, userType: caller.userType ?? null }
  let desk: Promise<boolean> | null = null
  const doors: CampaignDoors = {
    social: async (id) => {
      const { approveSocialPost } = await import("@/app/actions/social-media-automation")
      const r = (await approveSocialPost(id)) as unknown as { success?: boolean; error?: unknown } | null
      return { success: r?.success === true, error: typeof r?.error === "string" ? r.error : undefined }
    },
    email: async (id) => {
      const { updateEmailCampaign } = await import("@/app/actions/email-campaigns")
      const r = (await updateEmailCampaign(id, "", { approvalStatus: "approved" })) as unknown as { success?: boolean; error?: unknown } | null
      return { success: r?.success === true, error: typeof r?.error === "string" ? r.error : undefined }
    },
    // Asked once per call, and only when an ad campaign is in front of it: the same seat, the same tenant.
    adDesk: () => (desk ??= authTenantAdminBrokerage().then((d) => !!d && d.userId === seat.userId && d.brokerageId === seat.brokerageId)),
  }
  return { seat, doors }
}

export async function approveCampaignItemAction(channel: CampaignChannel, id: string): Promise<{ ok: boolean; note?: string }> {
  const door = await campaignDoor()
  if ("refused" in door) return { ok: false, note: door.refused }
  const r = await approveCampaignItem(door.seat, channel, id, door.doors)
  revalidatePath("/dashboard/admin/campaign-center")
  return r
}

// MN2b (review B P2-3): a refusal comes back WITH its reason — never a silent "0 approved" that reads as "nothing to approve".
// Lane YM: every item of the play takes the SAME per-item decision as its own button, and each one not approved comes back with
// its reason (`refusals`), never a bare count.
export async function approveCampaignPlayAction(play: string): Promise<{ approved: number; needsAttention: number; refused?: string; refusals?: CampaignRefusal[] }> {
  const door = await campaignDoor()
  if ("refused" in door) return { approved: 0, needsAttention: 0, refused: door.refused }
  const r = await approveCampaignPlay(door.seat, play, door.doors)
  revalidatePath("/dashboard/admin/campaign-center")
  return r
}
