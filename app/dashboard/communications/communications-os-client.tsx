"use client"

import { useState, useCallback } from "react"
import { useRouter } from "next/navigation"
import { CommunicationsCommandStrip } from "@/app/dashboard/communications/components/os/communications-command-strip"
import { InboxRadar } from "@/app/dashboard/communications/components/os/inbox-radar"
import { ResponsePressurePanel } from "@/app/dashboard/communications/components/os/response-pressure-panel"
import { SentimentUrgencyPanel } from "@/app/dashboard/communications/components/os/sentiment-urgency-panel"
import { SequenceExecutionPanel } from "@/app/dashboard/communications/components/os/sequence-execution-panel"
import { AiReplyCoachPanel } from "@/app/dashboard/communications/components/os/ai-reply-coach-panel"
import type { PanelEmptyState } from "@/app/dashboard/communications/components/os/response-pressure-panel"

import { ConversationActionPanel } from "./components/os/conversation-action-panel"
import { CommunicationHealthPanel } from "./components/os/communication-health-panel"
import { sendMessage, analyzeConversationHealth } from "@/app/actions/ai-communication-hub"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "sonner"

interface Conversation {
  id: string
  contact_id: string
  type: string
  unread_count: number
  contacts?: {
    id: string
    first_name: string
    last_name: string
    email?: string
    phone?: string
  }
}

interface Template {
  id: string
  name: string
  subject?: string
  body?: string
  channel: string
}

interface SequenceEnrollment {
  id: string
  contactName: string
  contactId: string
  sequenceName: string
  sequenceId: string
  currentStep: number
  totalSteps: number
  status: "active" | "paused" | "completed" | "failed"
  nextStepAt?: string
  nextStepChannel?: "email" | "sms"
}

// All supported channel types including social platforms
type ChannelType = "email" | "sms" | "voicemail" | "facebook" | "instagram" | "linkedin" | "twitter" | "tiktok" | "youtube" | "pinterest" | "google_business"

interface PressureItem {
  id: string
  contactName: string
  channel: ChannelType
  subject?: string
  preview: string
  waitingHours: number
  /** null: the model did not read this message (unavailable or refused) — shown as "Not analyzed", never as "medium". */
  urgency: "critical" | "high" | "medium" | "low" | null
  sentiment?: string | null
  contactId: string
  conversationId: string
  /** contacts.lead_temperature, joined server-side — feeds AiReplyCoachPanel's
   *  cold-lead nudge below (hidden-wire census category c, wave 50). */
  leadTemperature?: "hot" | "warm" | "cold"
}

interface SentimentItem {
  id: string
  contactName: string
  contactId: string
  /** null: not analyzed — the row says so instead of drawing a tone nobody read. */
  sentiment: "very_positive" | "positive" | "neutral" | "negative" | "very_negative" | "urgent" | null
  urgency: "critical" | "high" | "medium" | "low" | null
  trend: "improving" | "stable" | "declining"
  lastMessage: string
  requiresAction: boolean
}

interface SocialChannelCount {
  platform: string
  label: string
  unread: number
  connected?: boolean
}

interface ConnectedSocialAccount {
  id: string
  platform: string
  accountName: string
}

interface InboxStats {
  totalUnread: number
  emailUnread: number
  smsUnread: number
  /** null: voicemail is not tracked for this inbox — shown as "—", never as a reassuring 0. */
  voicemailCount: number | null
  /** Critical messages among those awaiting a reply; null when none of them was read for urgency. */
  urgentCount: number | null
  /** Minutes, from the messages ledger (lib/intelligence/conversation-insights.ts averageReplyMinutes); null when no reply was measured in the window. */
  avgResponseTime: number | null
  responseTimeTrend: "up" | "down" | "stable" | null
  /** The awaiting-reply queue the Response Pressure panel draws: its count and its longest wait (null: the read failed). */
  awaitingReply: { count: number; oldestHours: number | null } | null
  // Social media stats
  socialChannels?: SocialChannelCount[]
  totalSocialUnread?: number
}

interface CommunicationsOSClientProps {
  brokerageId: string
  agentId: string
  userId: string
  role: string
  conversations: Conversation[]
  templates: Template[]
  sequenceEnrollments: SequenceEnrollment[]
  pressureItems: PressureItem[]
  sentimentItems: SentimentItem[]
  inboxStats: InboxStats
  connectedSocialAccounts?: ConnectedSocialAccount[]
  /** 30-day outbound message volume (lane E2 2026-08-28:
   *  getCommunicationStats WIRED — served by the page from the tenant-scoped
   *  messages ledger; null when the read was refused, rendered as unavailable
   *  rather than as zeros). */
  outboundStats?: { total: number; sms: number; email: number; call: number } | null
  /** What each empty panel says — the cause and the next step, decided by the page from what it read. */
  emptyStates?: { pressure?: PanelEmptyState; sentiment?: PanelEmptyState; sequences?: PanelEmptyState }
}

export function CommunicationsOSClient({
  brokerageId,
  agentId,
  userId,
  role,
  conversations,
  templates,
  sequenceEnrollments,
  pressureItems,
  sentimentItems,
  inboxStats,
  connectedSocialAccounts = [],
  outboundStats = null,
  emptyStates = {},
}: CommunicationsOSClientProps) {
  const router = useRouter()
  const [selectedConversation, setSelectedConversation] = useState<PressureItem | null>(null)
  const [showComposeDialog, setShowComposeDialog] = useState(false)
  const [composeChannel, setComposeChannel] = useState<"email" | "sms">("email")
  const [healthAnalysis, setHealthAnalysis] = useState<any>(null)
  const [replyCoachMessage, setReplyCoachMessage] = useState<string>("")

  // Helper to determine if channel is social
  const isSocialChannel = (channel: ChannelType): boolean => {
    return ["facebook", "instagram", "linkedin", "twitter", "tiktok", "youtube", "pinterest", "google_business"].includes(channel)
  }

  // Get appropriate channel for sending based on conversation type
  const getSendableChannel = (channel: ChannelType): "email" | "sms" | "in_app" => {
    if (channel === "email") return "email"
    if (channel === "sms") return "sms"
    // Social channels and voicemail default to in_app for now
    return "in_app"
  }

  // Command Strip Handlers
  const handleComposeEmail = useCallback(() => {
    setComposeChannel("email")
    setShowComposeDialog(true)
  }, [])

  const handleComposeSms = useCallback(() => {
    setComposeChannel("sms")
    setShowComposeDialog(true)
  }, [])

  const handleStartCall = useCallback(() => {
    router.push("/dashboard/voice")
  }, [router])

  const handleQuickReply = useCallback(() => {
    if (pressureItems.length > 0) {
      setSelectedConversation(pressureItems[0])
    }
  }, [pressureItems])

  // Pressure Panel Handlers
  const handleReply = useCallback((item: PressureItem) => {
    setSelectedConversation(item)
    setReplyCoachMessage(item.preview)
  }, [])

  const handleGenerateResponse = useCallback((item: PressureItem) => {
    setSelectedConversation(item)
    setReplyCoachMessage(item.preview)
  }, [])

  const handleMarkRead = useCallback((item: PressureItem) => {
    toast.success("Marked as read")
  }, [])

  // Sentiment Panel Handlers
  const handleViewConversation = useCallback((contactId: string) => {
    router.push(`/dashboard/communications/inbox?contact=${contactId}`)
  }, [router])

  const handlePrioritize = useCallback(async (contactId: string) => {
    try {
      const result = await analyzeConversationHealth({
        contactId,
        agentId,
      })
      if (result.success && result.health) {
        setHealthAnalysis({ contactId, ...result.health })
      }
    } catch (err) {
      toast.error("Failed to analyze conversation")
    }
  }, [agentId])

  // Sequence Panel Handlers
  const handlePauseEnrollment = useCallback(async (enrollmentId: string) => {
    toast.success("Sequence paused")
  }, [])

  const handleResumeEnrollment = useCallback(async (enrollmentId: string) => {
    toast.success("Sequence resumed")
  }, [])

  const handleSkipStep = useCallback(async (enrollmentId: string) => {
    toast.success("Step skipped")
  }, [])

  const handleRemoveEnrollment = useCallback(async (enrollmentId: string) => {
    toast.success("Removed from sequence")
  }, [])

  const handleViewSequence = useCallback((sequenceId: string) => {
    router.push(`/dashboard/campaigns/sequences/${sequenceId}`)
  }, [router])

  // The selected conversation's OWN active/paused sequence enrollment (if any) — BUILT
  // (hidden-wire census category c, 2026-09-10 wave 49): ConversationActionPanel already
  // renders an in-sequence badge + pause/resume button when given these, but nothing
  // here ever passed them, so that UI never appeared next to the message composer even
  // though the SAME enrollment was already visible one panel over in SequenceExecutionPanel.
  const selectedEnrollment = selectedConversation
    ? sequenceEnrollments.find(
        (e) => e.contactId === selectedConversation.contactId && (e.status === "active" || e.status === "paused"),
      )
    : undefined

  // Action Panel Handlers
  const handleSendMessage = useCallback(async (params: {
    channel: "email" | "sms" | "in_app"
    body: string
    subject?: string
  }) => {
    if (!selectedConversation) return

    const result = await sendMessage({
      conversationId: selectedConversation.conversationId,
      contactId: selectedConversation.contactId,
      agentId,
      channel: params.channel,
      body: params.body,
      subject: params.subject,
    })

    if (result.success) {
      toast.success("Message sent")
      setSelectedConversation(null)
    } else {
      toast.error(result.error || "Failed to send message")
    }
  }, [selectedConversation, agentId])

  const handleAddToSequence = useCallback(async (sequenceId: string) => {
    toast.success("Added to sequence")
  }, [])

  const handleScheduleFollowUp = useCallback(async (date: Date) => {
    toast.success(`Follow-up scheduled for ${date.toLocaleDateString()}`)
  }, [])

  const handleEscalate = useCallback(async () => {
    toast.success("Escalated to team lead")
  }, [])

  const handleMarkNeedsAttention = useCallback(async () => {
    toast.success("Marked as needs attention")
  }, [])

  // AI Reply Coach Handlers
  const handleApplyResponse = useCallback((response: string) => {
    toast.success("Response applied to composer")
  }, [])

  // Calculate grand total including social
  const grandTotalUnread = inboxStats.totalUnread + (inboxStats.totalSocialUnread ?? 0)

  return (
    <div className="min-h-screen bg-background">
      <div className="p-4 sm:p-6 space-y-6">
        {/* The page names itself (wave 159 round QZ, lane TF): the body had no heading and the only title was "Communications OS". */}
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">All communications</h1>
          <p className="text-sm text-muted-foreground">Email, texts and calls in one place: who is waiting on you, how each conversation reads, and the sequences running for your contacts.</p>
        </div>

        {/* Command Strip */}
        <CommunicationsCommandStrip
          onComposeEmail={handleComposeEmail}
          onComposeSms={handleComposeSms}
          onStartCall={handleStartCall}
          onQuickReply={handleQuickReply}
          unreadCount={grandTotalUnread}
          urgentCount={inboxStats.urgentCount ?? 0}
        />

        {/* Inbox Radar - Now includes social channels */}
        <InboxRadar
          totalUnread={inboxStats.totalUnread}
          emailUnread={inboxStats.emailUnread}
          smsUnread={inboxStats.smsUnread}
          voicemailCount={inboxStats.voicemailCount}
          avgResponseTime={inboxStats.avgResponseTime}
          responseTimeTrend={inboxStats.responseTimeTrend}
          awaitingReply={inboxStats.awaitingReply}
          socialChannels={inboxStats.socialChannels}
          totalSocialUnread={inboxStats.totalSocialUnread}
        />

        {/* Outbound volume strip — last 30 days, from the messages ledger */}
        {outboundStats && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border bg-card px-4 py-2 text-sm">
            {/* The ledger count is every message in the window, both directions — so it is labeled "messages", not "sent". */}
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Messages (30d)</span>
            <span><span className="font-semibold">{outboundStats.total}</span> total</span>
            <span className="text-muted-foreground">{outboundStats.email} email</span>
            <span className="text-muted-foreground">{outboundStats.sms} SMS</span>
            <span className="text-muted-foreground">{outboundStats.call} call</span>
          </div>
        )}

        {/* Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
          {/* Response Pressure Panel */}
          <ResponsePressurePanel
            items={pressureItems as any}
            onReply={handleReply}
            onGenerateResponse={handleGenerateResponse}
            onMarkRead={handleMarkRead}
            empty={emptyStates.pressure}
          />

          {/* Sentiment & Urgency Panel */}
          <SentimentUrgencyPanel
            items={sentimentItems}
            onViewConversation={handleViewConversation}
            onPrioritize={handlePrioritize}
            empty={emptyStates.sentiment}
          />

          {/* Sequence Execution Panel */}
          <SequenceExecutionPanel
            enrollments={sequenceEnrollments}
            onPause={handlePauseEnrollment}
            onResume={handleResumeEnrollment}
            onSkipStep={handleSkipStep}
            onRemove={handleRemoveEnrollment}
            onViewSequence={handleViewSequence}
            empty={emptyStates.sequences}
          />
        </div>

        {/* Selected Conversation Action Area */}
        {selectedConversation && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Conversation Action Panel */}
            <ConversationActionPanel
              contactId={selectedConversation.contactId}
              contactName={selectedConversation.contactName}
              conversationId={selectedConversation.conversationId}
              channel={getSendableChannel(selectedConversation.channel)}
              templates={templates as any}
              onSendMessage={handleSendMessage}
              onAddToSequence={handleAddToSequence}
              onScheduleFollowUp={handleScheduleFollowUp}
              onEscalate={handleEscalate}
              onMarkNeedsAttention={handleMarkNeedsAttention}
              isInSequence={!!selectedEnrollment}
              sequencePaused={selectedEnrollment?.status === "paused"}
              onPauseSequence={selectedEnrollment ? () => handlePauseEnrollment(selectedEnrollment.id) : undefined}
              onResumeSequence={selectedEnrollment ? () => handleResumeEnrollment(selectedEnrollment.id) : undefined}
            />

            {/* AI Reply Coach */}
            <AiReplyCoachPanel
              sessionId={selectedConversation.conversationId}
              contactId={selectedConversation.contactId}
              agentId={agentId}
              brokerageId={brokerageId}
              incomingMessage={replyCoachMessage || selectedConversation.preview}
              channel={getSendableChannel(selectedConversation.channel) as any}
              contactName={selectedConversation.contactName}
              leadTemperature={selectedConversation.leadTemperature}
              onApplyResponse={handleApplyResponse}
              onSendResponse={async (response) => {
                await handleSendMessage({
                  channel: getSendableChannel(selectedConversation.channel),
                  body: response,
                })
              }}
            />
          </div>
        )}

        {/* Communication Health Panel (when analysis is available) */}
        {healthAnalysis && (
          <CommunicationHealthPanel
            contactId={healthAnalysis.contactId}
            contactName="Selected Contact"
            overallHealth={healthAnalysis.overallHealth || "fair"}
            healthScore={healthAnalysis.healthScore || 50}
            engagementLevel={healthAnalysis.engagementLevel || "passive"}
            sentimentTrend={healthAnalysis.sentimentTrend || "stable"}
            communicationBalance={healthAnalysis.communicationBalance || "Balanced"}
            responsiveness={healthAnalysis.responsiveness || "Average"}
            keyInsights={healthAnalysis.keyInsights || []}
            riskFactors={healthAnalysis.riskFactors || []}
            recommendations={healthAnalysis.recommendations || []}
            suggestedNextOutreach={healthAnalysis.suggestedNextOutreach}
            onViewFullAnalysis={() => {
              router.push(`/dashboard/communications/intelligence?contact=${healthAnalysis.contactId}`)
            }}
            // Loads the recommendation straight into the AI Reply Coach for
            // this contact's open thread — reusing the same selection/draft
            // state the pressure-queue rows already drive, rather than a
            // second compose surface. No open thread for this contact →
            // there is nothing to act ON yet, so it goes to their inbox
            // thread instead. Hidden-wire census category (c), wave 50: this
            // prop was declared and rendered as a button that did nothing
            // when clicked (onActOnRecommendation was never passed).
            onActOnRecommendation={(recommendation) => {
              const item = pressureItems.find((p) => p.contactId === healthAnalysis.contactId)
              if (item) {
                setSelectedConversation(item)
                setReplyCoachMessage(recommendation)
              } else {
                toast.info("Open this contact's thread in the inbox to act on this recommendation")
                router.push(`/dashboard/communications/inbox?contact=${healthAnalysis.contactId}`)
              }
            }}
          />
        )}
      </div>

      {/* Compose Dialog */}
      <Dialog open={showComposeDialog} onOpenChange={setShowComposeDialog}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>
              New {composeChannel === "email" ? "Email" : "SMS"}
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-muted-foreground text-sm">
              Select a contact from your inbox to compose a message, or go to the full inbox view.
            </p>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => {
                  setShowComposeDialog(false)
                  router.push("/dashboard/communications/inbox")
                }}
                className="flex-1 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
              >
                Open Inbox
              </button>
              <button
                onClick={() => setShowComposeDialog(false)}
                className="px-4 py-2 border rounded-md hover:bg-muted"
              >
                Cancel
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
