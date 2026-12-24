import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { getConversations, prioritizeInbox } from "@/app/actions/ai-communication-hub"
// Lane E2 2026-08-28: getCommunicationStats WIRED — 30-day outbound volume
// for the OS header strip (session-tenanted inside the action).
import { getCommunicationStats } from "@/app/actions/communications"
import { CommunicationsOSClient } from "./communications-os-client"
import { pluralize } from "@/lib/utils"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"

export const metadata = {
  title: "All communications",
  description: "Unified communications command center — inbox, outreach, AI-assisted messaging across all channels including social media",
}

// Supported social platforms for DM tracking
/** A person's name in words — "Unnamed contact" when neither part is recorded (it printed "Unknown" / "undefined undefined"). */
function personName(p: { first_name?: string | null; last_name?: string | null }): string {
  return [p.first_name, p.last_name].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ") || "Unnamed contact"
}

const SOCIAL_PLATFORMS = [
  { platform: "facebook", label: "Facebook" },
  { platform: "instagram", label: "Instagram" },
  { platform: "linkedin", label: "LinkedIn" },
  { platform: "twitter", label: "Twitter/X" },
  { platform: "tiktok", label: "TikTok" },
  { platform: "youtube", label: "YouTube" },
  { platform: "pinterest", label: "Pinterest" },
  { platform: "google_business", label: "Google Business" },
]

export default async function CommunicationsOSPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const service = createServiceClient()

  // Resolve user profile
  const [profileRes, agentRes] = await Promise.all([
    service
      .from("users")
      .select("id, brokerage_id, user_type, assistant_wake_name")
      .eq("id", user.id)
      .single(),
    service
      .from("agents")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle(),
  ])

  const profile = profileRes.data
  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  const brokerageId: string = profile.brokerage_id
  const role: string = profile.user_type ?? "agent"
  const agentId = await resolveAgentId(service, user.id)
  if (!agentId) redirect("/dashboard/onboarding")

  // Fetch data in parallel
  const [
    conversationsResult,
    prioritizedResult,
    templatesRes,
    sequenceEnrollmentsRes,
    unreadCountRes,
    socialAccountsRes,
    socialMessagesRes,
    commStatsResult,
  ] = await Promise.all([
    // All conversations
    getConversations({ brokerageId, limit: 100 }),
    // Prioritized inbox messages
    agentId ? prioritizeInbox({ agentId, limit: 50 }) : Promise.resolve({ success: true, prioritizedMessages: [], summary: null }),
    // Email templates
    service
      .from("email_templates")
      .select("id, name, subject, body, template_type")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("name"),
    // Active sequence enrollments — TENANT-SCOPED (wave 159 QZ, lane R5). This read ran on the SERVICE client with no
    // brokerage predicate, so the panel listed the 20 newest active enrollments of EVERY tenant, contact names included.
    // An agent sees the enrollments of their own contacts only (contacts.agent_id — agents see contacts, CLAUDE.md §5);
    // the one contacts FK on sequence_enrollments makes the inner embed unambiguous (no PGRST201).
    (() => {
      const agentOnly = role === "agent"
      let q = service
        .from("sequence_enrollments")
        .select(`
        id,
        status,
        current_step,
        enrolled_at,
        sequence_id,
        contact_id,
        ${agentOnly ? "contacts!inner" : "contacts"}(first_name, last_name, agent_id),
        campaign_sequences(name, id, 
          campaign_sequence_steps(count)
        )
      `)
        .eq("brokerage_id", brokerageId)
        .eq("status", "active")
      if (agentOnly) q = q.eq("contacts.agent_id", agentId)
      return q.order("enrolled_at", { ascending: false }).limit(20)
    })(),
    // Unread count by channel (traditional channels)
    service
      .from("conversations")
      .select("type, unread_count")
      .eq("brokerage_id", brokerageId)
      .gt("unread_count", 0),
    // Connected social media accounts
    service
      .from("social_media_accounts")
      .select("id, platform, account_name, is_active")
      .or(`brokerage_id.eq.${brokerageId},agent_id.eq.${agentId}`)
      .eq("is_active", true),
    // Social DM conversations (using conversations table with social types)
    service
      .from("conversations")
      .select("type, unread_count")
      .eq("brokerage_id", brokerageId)
      .in("type", ["facebook", "instagram", "linkedin", "twitter", "tiktok", "youtube", "pinterest", "google_business", "social_dm"])
      .gt("unread_count", 0),
    // 30-day outbound message volume (session-tenanted inside the action)
    // An agent's numbers are their own messages (messages.agent_id → agents.id); a lead or admin sees the brokerage's.
    getCommunicationStats({
      startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      ...(role === "agent" ? { agentId } : {}),
    }),
  ])

  // The 30-day messages ledger read (null when refused — rendered as unavailable, never as zeros).
  const commStats =
    commStatsResult.success && "stats" in commStatsResult && commStatsResult.stats ? commStatsResult.stats : null

  // Process conversations
  const conversations = conversationsResult.success
    ? (conversationsResult as any).conversations ?? []
    : []

  // Process prioritized messages
  const prioritizedMessages = prioritizedResult.success
    ? (prioritizedResult as any).prioritizedMessages ?? []
    : []

  const inboxSummary = prioritizedResult.success
    ? (prioritizedResult as any).summary ?? { total: 0, critical: 0, highPriority: 0, requiresAction: 0, analyzed: 0 }
    : { total: 0, critical: 0, highPriority: 0, requiresAction: 0, analyzed: 0 }
  if (!prioritizedResult.success) console.error("[communications] awaiting-reply queue read failed:", (prioritizedResult as any).error)

  // Process templates
  const templates = (templatesRes.data ?? []).map((t: any) => ({
    id: t.id,
    name: t.name,
    subject: t.subject ?? undefined,
    body: t.body ?? undefined,
    channel: t.template_type ?? "all",
  }))

  // Process sequence enrollments (a refused read is logged and said in the panel, never shown as "nobody enrolled")
  if (sequenceEnrollmentsRes.error) console.error("[communications] sequence enrollments read failed:", sequenceEnrollmentsRes.error.message)
  const sequenceEnrollments = (sequenceEnrollmentsRes.data ?? []).map((e: any) => ({
    id: e.id,
    contactName: e.contacts ? personName(e.contacts) : "Unnamed contact",
    contactId: e.contact_id,
    sequenceName: e.campaign_sequences?.name ?? "Unknown Sequence",
    sequenceId: e.sequence_id,
    currentStep: e.current_step ?? 1,
    totalSteps: e.campaign_sequences?.campaign_sequence_steps?.[0]?.count ?? 1,
    status: e.status as "active" | "paused" | "completed" | "failed",
    nextStepAt: undefined, // Would need to calculate from steps
    nextStepChannel: "email" as const,
  }))

  // Calculate unread counts by channel (traditional)
  const unreadData = unreadCountRes.data ?? []
  const emailUnread = unreadData
    .filter((c: any) => c.type === "email")
    .reduce((sum: number, c: any) => sum + (c.unread_count || 0), 0)
  const smsUnread = unreadData
    .filter((c: any) => c.type === "sms")
    .reduce((sum: number, c: any) => sum + (c.unread_count || 0), 0)
  const totalUnread = unreadData
    .filter((c: any) => !["facebook", "instagram", "linkedin", "twitter", "tiktok", "youtube", "pinterest", "google_business", "social_dm"].includes(c.type))
    .reduce((sum: number, c: any) => sum + (c.unread_count || 0), 0)

  // Calculate social media DM counts
  const socialMessagesData = socialMessagesRes.data ?? []
  const connectedAccounts = socialAccountsRes.data ?? []
  
  // Build social channel counts
  const socialChannels = SOCIAL_PLATFORMS.map((p) => {
    const platformUnread = socialMessagesData
      .filter((c: any) => c.type === p.platform || c.type === `${p.platform}_dm`)
      .reduce((sum: number, c: any) => sum + (c.unread_count || 0), 0)
    
    const isConnected = connectedAccounts.some((a: any) => a.platform === p.platform)
    
    return {
      platform: p.platform,
      label: p.label,
      unread: platformUnread,
      connected: isConnected,
    }
  }).filter((p) => p.connected || p.unread > 0) // Only show connected or those with messages

  const totalSocialUnread = socialChannels.reduce((sum, c) => sum + c.unread, 0)

  // Build pressure items from the AWAITING-REPLY queue (one row per thread whose last word is the contact's —
  // app/actions/ai-communication-hub.ts prioritizeInbox → lib/intelligence/conversation-insights.ts threadsAwaitingReply).
  // Wave 159 round QZ (lane SF): the wait is measured from `waiting_since` (the first unanswered message), the ONE age the
  // list and the "Awaiting your reply" tile both print; the preview is messages.BODY (it read `content`, a column messages
  // does not have, so every preview was blank); and an urgency or tone the model never produced is null — "Not analyzed" —
  // never the "medium" a failed analysis used to default to.
  const hoursSince = (iso: string | null | undefined) =>
    iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60))) : 0
  const urgencyOf = (msg: any) =>
    !msg.analysis ? null :
    msg.analysis.urgency === "critical" ? "critical" as const :
    msg.priority <= 2 ? "high" as const :
    msg.priority <= 3 ? "medium" as const : "low" as const
  const pressureItems = prioritizedMessages.map((msg: any) => ({
    id: msg.id,
    contactName: msg.contacts ? personName(msg.contacts) : "Unnamed contact",
    channel: msg.type as "email" | "sms" | "voicemail" | "facebook" | "instagram" | "linkedin" | "twitter",
    subject: msg.subject,
    preview: String(msg.body ?? "").slice(0, 140),
    waitingHours: hoursSince(msg.waiting_since ?? msg.created_at),
    urgency: urgencyOf(msg),
    sentiment: msg.analysis?.sentiment ?? null,
    contactId: msg.contact_id,
    conversationId: msg.conversation_id,
    // contacts.lead_temperature — already on the row via prioritizeInbox's
    // `contacts(*)` join. Feeds AiReplyCoachPanel's cold-lead compliance nudge
    // (hidden-wire census category c, 2026-09-10 wave 50: the panel already read
    // leadTemperature, no caller ever passed it).
    leadTemperature: msg.contacts?.lead_temperature as "hot" | "warm" | "cold" | undefined,
  }))

  // Build sentiment items — ONE row per contact (a contact with an SMS and an email thread waiting was listed twice), the
  // tone the model read or null ("Not analyzed"; it defaulted to "neutral" and drew a half-full bar for a message nobody
  // read), and the message itself so the row says what the tone is about.
  const seenContacts = new Set<string>()
  const sentimentItems = prioritizedMessages
    .filter((msg: any) => {
      const key = msg.contact_id ?? msg.id
      if (seenContacts.has(key)) return false
      seenContacts.add(key)
      return true
    })
    .slice(0, 15)
    .map((msg: any) => ({
      id: msg.id,
      contactName: msg.contacts ? personName(msg.contacts) : "Unnamed contact",
      contactId: msg.contact_id,
      sentiment: (msg.analysis?.sentiment ?? null) as any,
      urgency: urgencyOf(msg),
      trend: "stable" as const,
      lastMessage: String(msg.body ?? "").slice(0, 140),
      requiresAction: msg.analysis?.requiresImmediateAction ?? false,
    }))

  // EMPTY STATES THAT NAME THE CAUSE (wave 159 QZ, lane R5). "All caught up!" / "No sentiment data available yet" were said
  // identically to an agent with a busy inbox and to a tenant with no mailbox connected — three blank cards, no next step.
  // The cause is read from what this page loaded: no messages at all in 30 days → connect an inbox; messages but none
  // waiting → genuinely caught up; a refused read → said as one.
  const messagesInWindow = commStats ? commStats.total : null
  const connectInbox = { label: "Connect inbox", href: "/settings/connections" }
  const emptyStates = {
    pressure:
      messagesInWindow === null
        ? { line: "Your messages could not be read just now, so nothing waiting is shown — refresh in a moment.", action: { label: "Open inbox", href: "/dashboard/communications/inbox" } }
        : messagesInWindow === 0
          ? { line: "No messages in the last 30 days. Connect your mailbox or phone number to see replies here.", action: connectInbox }
          : { line: `No message is waiting on your reply (${pluralize(messagesInWindow, "message")} in the last 30 days).`, action: { label: "Open inbox", href: "/dashboard/communications/inbox" } },
    sentiment:
      messagesInWindow === 0
        ? { line: "Tone is read from incoming messages. None arrived in the last 30 days — connect an inbox to start.", action: connectInbox }
        : { line: "No incoming message needs a tone check right now." },
    sequences: sequenceEnrollmentsRes.error
      ? { line: "Sequence enrollments could not be read just now — this is not an empty list.", action: { label: "Open sequences", href: "/dashboard/campaigns/sequences" } }
      : { line: "No contact is in an active sequence. Enroll a contact in a sequence to see each step here.", action: { label: "Browse sequences", href: "/dashboard/campaigns/sequences" } },
  }

  return (
    <CommunicationsOSClient
      brokerageId={brokerageId}
      agentId={agentId}
      userId={user.id}
      role={role}
      conversations={conversations}
      templates={templates}
      sequenceEnrollments={sequenceEnrollments}
      pressureItems={pressureItems}
      sentimentItems={sentimentItems}
      inboxStats={{
        totalUnread,
        emailUnread,
        smsUnread,
        // Voicemail is not a channel this inbox reads yet: "—", never a reassuring 0.
        voicemailCount: null,
        // null when no awaiting message was read for urgency — the strip then claims nothing, never "0 urgent".
        urgentCount: inboxSummary.analyzed > 0 ? inboxSummary.critical : null,
        // Computed from the messages ledger by THE ONE reply-gap rule (lib/intelligence/conversation-insights.ts averageReplyMinutes) — it was the
        // constant 45, shown identically to a busy agent and to a tenant with no messages at all. null = none measured.
        avgResponseTime: commStats?.avgResponseMinutes ?? null,
        // No earlier window is read, so there is no trend to show.
        responseTimeTrend: null,
        // THE AWAITING-REPLY TILE reads the SAME list the Response Pressure panel draws — its count and its oldest wait —
        // so the tile and the list cannot disagree (it printed the wait of the FIRST row after an urgency sort as "Oldest").
        awaitingReply: prioritizedResult.success
          ? { count: pressureItems.length, oldestHours: pressureItems.length ? Math.max(...pressureItems.map((p: { waitingHours: number }) => p.waitingHours)) : null }
          : null,
        // Social media stats
        socialChannels,
        totalSocialUnread,
      }}
      connectedSocialAccounts={connectedAccounts.map((a: any) => ({
        id: a.id,
        platform: a.platform,
        accountName: a.account_name,
      }))}
      outboundStats={
        commStats
          ? {
              total: commStats.total,
              sms: commStats.sms,
              email: commStats.email,
              call: commStats.call,
            }
          : null
      }
      emptyStates={emptyStates}
    />
  )
}
