"use server"

// app/actions/superadmin/platform-social.ts
// ─────────────────────────────────────────────────────────────────────────────
// COMPANY-CHANNEL ACTIONS — connect/verify/disconnect the platform's OWN social
// accounts, and dispatch approved product drafts through the real publisher when
// (and only when) the channel is connected AND the publisher supports it with
// the tokens we actually hold. Gated by the platform 'marketing' capability
// (requirePlatformCapability — override-aware); every connect start, disconnect,
// and auto-publish is audited. NO fake sends: a channel that can't dispatch says
// exactly why, and the manual copy-&-post flow stays.

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import {
  getPlatformSocialAccounts,
  startPlatformSocialConnect,
  disconnectPlatformChannel,
  verifyPlatformChannel,
  getChannelPublishCredential,
  channelDispatchSupport,
  fetchChannelProfile,
  completePlatformFacebookPageSelection,
  fetchMetaPostPermalink,
  isPlatformSocialChannel,
  CHANNEL_LABELS,
  type PlatformSocialAccountView,
} from "@/lib/platform/platform-social"
import { canTransitionDraft } from "@/lib/platform/product-content"
import { publishToSocialPlatform } from "@/lib/social/publisher"
import { getPublishedPostUrl } from "@/lib/social/get-published-post-url"

type Gate = { ok: true; userId: string; email: string } | { ok: false; error: string }

async function gate(opts: { requireWrite?: boolean } = {}): Promise<Gate> {
  const g = await requirePlatformCapability("marketing", opts)
  if (!g.ok || !g.userId) return { ok: false, error: g.error ?? "Forbidden" }
  const svc = createServiceClient()
  const { data } = await svc.from("users").select("email").eq("id", g.userId).maybeSingle()
  return { ok: true, userId: g.userId, email: (data as any)?.email ?? "" }
}

async function audit(actorUserId: string, actorEmail: string, action: string, targetId: string, details: Record<string, unknown>, targetType = "platform_social_account") {
  try {
    const svc = createServiceClient(); const hdrs = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId, actor_email: actorEmail, action, target_type: targetType, target_id: targetId,
      details, ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"), user_agent: hdrs.get("user-agent"),
    })
  } catch (err) { console.error("[platform-social audit] failed:", err) }
}

// ── List / status ─────────────────────────────────────────────────────────────

export async function listPlatformSocialAccountsAction(): Promise<
  { ok: true; accounts: PlatformSocialAccountView[] } | { ok: false; error: string }
> {
  const auth = await gate()
  if (!auth.ok) return auth
  try {
    const accounts = await getPlatformSocialAccounts(createServiceClient())
    return { ok: true, accounts }
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Failed to load company channels" }
  }
}

// ── Connect (start) ───────────────────────────────────────────────────────────

export async function startPlatformSocialConnectAction(channel: string): Promise<
  | { ok: true; url: string }
  | { ok: true; needsCreds: true; missingEnv: string[] }
  | { ok: false; error: string }
> {
  const auth = await gate({ requireWrite: true })
  if (!auth.ok) return auth
  if (!isPlatformSocialChannel(channel)) return { ok: false, error: `Unknown channel: ${channel}` }
  // D22 (wave 157, lane 157O.2): connecting a platform social account is PRIVILEGED_HUMAN_CONTROLLED — this staff member's own session
  // holding 'marketing' with WRITE access, re-read at execution (lib/kernel/approval-tiers.ts).
  const ch = channel // the narrowed channel, held as a const for the closure below
  const { governPlatformSessionAct } = await import("@/lib/platform/approval-tiers-platform")
  const governed = await governPlatformSessionAct(
    "server_action:app/actions/superadmin/platform-social.ts#startPlatformSocialConnectAction", { type: "platform_social_channel", id: ch },
    async () => startPlatformSocialConnect(ch),
    { summarize: (s) => ("needsCreds" in s ? { channel, needsCreds: true } : { channel, started: true }) },
  )
  if (!governed.ok) return { ok: false, error: governed.error }
  const start = governed.result
  if ("needsCreds" in start) {
    // Honest: the OAuth app isn't configured — name the exact env vars.
    return { ok: true, needsCreds: true, missingEnv: start.missingEnv }
  }
  await audit(auth.userId, auth.email, "platform_social.connect_started", channel, { url: start.url })
  return { ok: true, url: start.url }
}

// ── Facebook Page selection (multi-Page Meta connect) ─────────────────────────
// The Meta callback parks the managed-Page list (pending_pages) when the login
// controls SEVERAL Pages; the growth card's picker calls this to finish — it
// exchanges the stored user token for the chosen Page's token, connects
// facebook, and connects instagram too when the Page has a linked IG business
// account (IG rides the FB Page).

export async function selectPlatformFacebookPageAction(pageId: string): Promise<
  { ok: true; accountName: string | null } | { ok: false; error: string }
> {
  const auth = await gate({ requireWrite: true })
  if (!auth.ok) return auth
  const cleanPageId = (pageId ?? "").trim()
  if (!/^\d+$/.test(cleanPageId)) return { ok: false, error: "Invalid Facebook Page id" }
  const res = await completePlatformFacebookPageSelection(createServiceClient(), cleanPageId, auth.userId)
  if (!res.ok) return res
  await audit(auth.userId, auth.email, "platform_social.page_selected", res.channel, {
    pageId: cleanPageId, accountName: res.accountName,
  })
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true, accountName: res.accountName }
}

// ── Disconnect ────────────────────────────────────────────────────────────────

export async function disconnectPlatformSocialAction(channel: string): Promise<{ ok: boolean; error?: string }> {
  const auth = await gate({ requireWrite: true })
  if (!auth.ok) return auth
  if (!isPlatformSocialChannel(channel)) return { ok: false, error: `Unknown channel: ${channel}` }
  const res = await disconnectPlatformChannel(createServiceClient(), channel)
  if (res.ok) {
    await audit(auth.userId, auth.email, "platform_social.disconnected", channel, {})
    revalidatePath("/dashboard/superadmin/growth")
  }
  return res
}

// ── Verify (honest provider ping) ─────────────────────────────────────────────

export async function verifyPlatformSocialAction(channel: string): Promise<
  { ok: boolean; status?: string; accountName?: string | null; error?: string }
> {
  const auth = await gate()
  if (!auth.ok) return auth
  if (!isPlatformSocialChannel(channel)) return { ok: false, error: `Unknown channel: ${channel}` }
  const res = await verifyPlatformChannel(createServiceClient(), channel)
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: res.ok, status: res.status, accountName: res.accountName ?? null, error: res.error }
}

// ── Auto-publish an approved product draft through the real publisher ─────────

export async function publishProductDraftAction(input: { id: string; imageUrl?: string }): Promise<
  { ok: true; permalink: string } | { ok: false; error: string }
> {
  const auth = await gate({ requireWrite: true })
  if (!auth.ok) return auth
  const svc = createServiceClient()

  const { data: draft } = await svc.from("platform_social_drafts")
    .select("id, channel, angle, content, hashtags, status, media_type, video_url")
    .eq("id", input.id).maybeSingle()
  if (!draft) return { ok: false, error: "Draft not found" }
  if ((draft as any).status !== "approved") return { ok: false, error: "Approve the draft before publishing" }

  const channel = (draft as any).channel as string
  if (!isPlatformSocialChannel(channel)) return { ok: false, error: `Unknown channel: ${channel}` }
  const support = channelDispatchSupport(channel)
  if (!support.supported || !support.publisherPlatform) {
    return { ok: false, error: support.reason ?? `${CHANNEL_LABELS[channel]} auto-publish is not supported — copy & post manually` }
  }

  // Wave 142 (lane 142F): a VIDEO draft publishes only on a channel that takes video (YouTube), and
  // only once its render has landed on the draft (the render route attaches video_url). A video
  // draft on a text channel, or a text draft on YouTube, is refused with the honest reason — the
  // old blanket "auto-publish covers text posts only" is gone for the one channel that can take it.
  const isVideoDraft = (draft as any).media_type === "video"
  const draftVideoUrl = String((draft as any).video_url ?? "").trim()
  if (isVideoDraft && !support.requiresVideo) {
    return { ok: false, error: `${CHANNEL_LABELS[channel]} auto-publish covers text posts — upload the rendered video on the channel and record the permalink manually` }
  }
  if (support.requiresVideo && !isVideoDraft) {
    return { ok: false, error: support.reason ?? `${CHANNEL_LABELS[channel]} takes video uploads only` }
  }
  if (support.requiresVideo && !/^https?:\/\/.+/.test(draftVideoUrl)) {
    return { ok: false, error: `${CHANNEL_LABELS[channel]} needs the rendered video — this draft has no video_url yet (the ProductPromoReel render attaches it when it finishes)` }
  }

  // Instagram Graph refuses text-only posts — an image URL is REQUIRED (the
  // drafts are text; the caller supplies one from the shared Image library).
  const imageUrl = (input.imageUrl ?? "").trim()
  if (support.requiresImage && !/^https?:\/\/.+/.test(imageUrl)) {
    return { ok: false, error: `${CHANNEL_LABELS[channel]} needs an image — attach one from the Image library (text-only posts are impossible via the API)` }
  }

  const cred = await getChannelPublishCredential(svc, channel)
  if (!cred.ok) return cred

  // Meta channels post AS an account by id: facebook as the Page, instagram as
  // the IG business account. Those ids land at connect time — absence means the
  // page-selection leg never finished.
  if ((channel === "facebook" || channel === "instagram") && !cred.accountId) {
    return { ok: false, error: `${CHANNEL_LABELS[channel]} has no ${channel === "facebook" ? "Page" : "Instagram business-account"} id on file — Reconnect the channel (and pick the company Page)` }
  }

  // LinkedIn posts as the member — the author URN needs the person id. If the
  // connect-time profile ping didn't capture it, fetch it now (and persist).
  let accountId = cred.accountId
  if (support.publisherPlatform === "linkedin" && !accountId) {
    const profile = await fetchChannelProfile(channel, cred.accessToken)
    if (!profile.ok || !profile.accountId) {
      return { ok: false, error: "LinkedIn did not return the member id — run Verify on the channel, or copy & post manually" }
    }
    accountId = profile.accountId
    const { data: acct } = await svc.from("platform_social_accounts").select("credential_ref").eq("platform", channel).maybeSingle()
    if (acct?.credential_ref) {
      // Persisting the LinkedIn member id is what stops every subsequent post
      // re-fetching it. Written silently, a refusal is invisible — this post
      // still goes out with the id in hand, and the next call pays the same
      // profile ping again forever.
      const { error: persistError } = await svc.from("platform_credentials").update({ account_id: accountId, updated_at: new Date().toISOString() }).eq("id", acct.credential_ref)
      if (persistError) {
        console.error(
          `[platform-social] platform_credentials account_id persist REFUSED for credential ${acct.credential_ref} — the LinkedIn member id will be re-fetched on every post:`,
          persistError.message,
        )
      }
    }
  }

  // Hashtags are stored as one string ("#RealEstate #AI …"); the publisher
  // re-prefixes '#', so strip it here.
  const hashtags = String((draft as any).hashtags ?? "")
    .split(/\s+/).map((t) => t.replace(/^#/, "")).filter(Boolean)

  // THE CLAIM, BEFORE THE PROVIDER (wave 160, lane PUB): a second click or a second staff member matches nothing. The status
  // CHECK has no 'publishing', so the claim rides the permalink an approved draft does not have yet.
  const { data: claimed, error: claimError } = await svc.from("platform_social_drafts")
    .update({ permalink: `publishing:${new Date().toISOString()}`, updated_at: new Date().toISOString() })
    .eq("id", input.id).eq("status", "approved").is("permalink", null)
    .select("id")
  if (claimError) return { ok: false, error: `Not published — the draft could not be claimed: ${claimError.message}` }
  if (!claimed?.length) return { ok: false, error: "Not published — this draft is already being published, or an earlier attempt was not confirmed. Check the channel; if it is there, mark it posted with its link, otherwise move it back to draft and approve it again." }

  const result = await publishToSocialPlatform(support.publisherPlatform, {
    content: (draft as any).content,
    accessToken: cred.accessToken,
    accountId: accountId ?? "",
    hashtags,
    // Instagram: the container flow's image (validated above). Facebook stays a
    // text feed post — any link in the content gets Meta's own preview.
    ...(support.requiresImage ? { mediaUrls: [imageUrl] } : {}),
    // YouTube: the draft's rendered product video, uploaded public — the platform's own marketing.
    ...(support.requiresVideo ? { mediaUrls: [draftVideoUrl], privacyStatus: "public" as const } : {}),
  })
  if (!result.success) {
    // Released only when nothing can be live; an unknown outcome keeps the claim.
    if (!result.outcomeUnknown) {
      const { error: releaseError } = await svc.from("platform_social_drafts").update({ permalink: null }).eq("id", input.id).eq("status", "approved")
      if (releaseError) console.error(`[platform-social] draft ${input.id} claim not released: ${releaseError.message}`)
    }
    return { ok: false, error: result.error ?? `Publish to ${CHANNEL_LABELS[channel]} failed` }
  }

  // The REAL permalink. Meta posts: ask Graph (IG media ids don't map to a URL
  // pattern — never guess one; a Page-post URL can be derived as a fallback).
  let permalink: string | null = null
  if (result.externalPostId) {
    if (channel === "facebook" || channel === "instagram") {
      permalink = await fetchMetaPostPermalink(channel, result.externalPostId, cred.accessToken)
      if (!permalink && channel === "facebook") {
        permalink = getPublishedPostUrl("facebook", result.externalPostId)
      }
    } else {
      permalink = getPublishedPostUrl(support.publisherPlatform, result.externalPostId)
    }
  }
  if (!permalink) {
    // The post DID go out but the provider returned no id — never invent a link.
    await audit(auth.userId, auth.email, "platform_content.auto_published_unlinked", input.id, { channel }, "platform_social_draft")
    return { ok: false, error: `Posted to ${CHANNEL_LABELS[channel]}, but the provider returned no post id — find the post on the channel and mark it posted with the permalink (do NOT publish again)` }
  }

  const check = canTransitionDraft("approved", "posted", permalink)
  if (!check.ok) return { ok: false, error: check.reason ?? "Invalid transition" }
  const { error: updateError } = await svc.from("platform_social_drafts")
    .update({ status: "posted", permalink, updated_at: new Date().toISOString() })
    .eq("id", input.id).eq("status", "approved")
  if (updateError) {
    return { ok: false, error: `Posted (${permalink}) but recording it failed: ${updateError.message} — mark posted manually with that permalink` }
  }

  await audit(auth.userId, auth.email, "platform_content.auto_published", input.id, {
    channel, permalink, externalPostId: result.externalPostId,
    ...(support.requiresImage ? { imageUrl } : {}),
  }, "platform_social_draft")
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true, permalink }
}
