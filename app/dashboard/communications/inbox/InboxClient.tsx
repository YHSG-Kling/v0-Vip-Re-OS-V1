"use client"

import { useState, useCallback, useTransition, useEffect, useRef } from "react"
import { ChevronLeft, Mail, Phone, MessageSquare, Radio, AtSign } from "lucide-react"
import ConversationList from "./components/ConversationList"
import { cn } from "@/lib/utils" // for MessageThread, defined at the end of this file (MOVED from ./components/MessageThread.tsx, wave 159 QZ lane FK)
import ComposeBar from "./components/ComposeBar"
import ContactDetailPane from "./components/ContactDetailPane"
import {
  getMessageThread,
  sendMessage,
  markConversationRead,
  analyzeMessageSentiment,
  generateSmartResponse,
} from "@/app/actions/ai-communication-hub"
import { getLeadThreadMessages, convertLeadFromInbox, markInboxRead } from "@/app/actions/inbox"
import { sendSocialDmReply } from "@/app/actions/social-dm"
import { recordDraftSent } from "@/app/actions/ai-reply-coach"
import { socialDmSupport } from "@/lib/social/dm-support"
import { analyzeConversation } from "@/app/actions/ai-predictions"
import { Sparkles, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import AIReplyCoachPanel from "./components/AIReplyCoachPanel"
import { toast } from "sonner"

type Conversation = {
  id: string
  type: string
  unread_count: number
  last_message_at: string
  sentiment?: string
  urgency_score?: number
  contacts?: {
    id: string
    first_name: string
    last_name: string
    email?: string
    phone?: string
    lifecycle_state: string
    lead_score?: number
    tcpa_consent?: boolean | null
    call_stop_flag?: boolean | null
  } | null
  last_message_preview?: string
  /** Social threads: {page_id, sender_id, platform} stamped by the DM webhooks. */
  context_data?: any
  // AI-ISA LEAD threads (leads are NOT contacts): id is `lead:<leads.id>`
  party?: "lead"
  lead_id?: string
  lead_name?: string
  /** Wave 159 round Z (ZD3, P7): whether this thread was answered, and the owning manager's explanation (getConversations). */
  outcome?: { status: string; label: string; owner: string | null; explanation: string; evidence: string[] } | null
  /** Wave 159 round Z (ZD3 phase 2): a LEAD thread's next action as the arbiter PROPOSES it — words only; nothing is sent by it. */
  proposal?: { action: string; why: string[]; when: string; notChosen: Array<{ option: string; why: string }> } | null
}

/** The outcome box's left edge, in the same tones as the list's outcome chip (ConversationList OUTCOME_TONE). */
const OUTCOME_ACCENT: Record<string, string> = {
  verified: "border-l-emerald-500",
  open: "border-l-sky-500",
  overdue: "border-l-red-500",
  unknown: "border-l-amber-500",
}

const PLATFORM_NICE: Record<string, string> = {
  instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn",
  twitter: "X / Twitter", x: "X / Twitter", whatsapp: "WhatsApp",
}

/** Platform slug for a social thread — context_data.platform (meta-dm webhook
 *  threads are generic 'social_dm') wins over the type suffix. */
function socialPlatformOf(type?: string, contextData?: any): string {
  const t = (type ?? "").toLowerCase()
  if (!t.startsWith("social")) return ""
  const fromCtx = String(contextData?.platform ?? "").toLowerCase()
  if (fromCtx) return fromCtx
  return t.replace(/^social_dm_?/, "").replace(/^social_?/, "")
}

/** Humanize a conversation type for the thread header (social_dm_instagram → "Instagram DM"). */
function channelLabel(type?: string, contextData?: any): string {
  const t = (type ?? "email").toLowerCase()
  if (t.startsWith("social")) {
    const platform = socialPlatformOf(type, contextData)
    return platform ? `${PLATFORM_NICE[platform] ?? platform} DM` : "Social DM"
  }
  if (t === "in_app" || t === "in-app") return "In-App"
  if (t === "sms") return "SMS"
  if (t === "voice" || t === "call") return "Voice"
  return t.charAt(0).toUpperCase() + t.slice(1)
}

type EmailTemplate = {
  id: string
  name: string
  subject?: string
  body?: string
  channel?: string
}

interface InboxClientProps {
  conversations: Conversation[]
  emailTemplates: EmailTemplate[]
  brokerageId: string
  agentId: string
  userId: string
  role: string
  assistantName: string
  /** Optional: show AI Reply Coach panel. Defaults to true. */
  showReplyCoach?: boolean
  /** Wave 159 round Z (ZD3 phase 2): why this seat's lead threads could not be shown (an empty lead lane was NOT checked). */
  leadLaneNotice?: string | null
}

export default function InboxClient({
  conversations: initialConversations,
  emailTemplates,
  brokerageId,
  agentId,
  userId,
  role,
  assistantName,
  showReplyCoach = true,
  leadLaneNotice = null,
}: InboxClientProps) {
  const [conversations, setConversations] = useState<Conversation[]>(initialConversations)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [sentiment, setSentiment] = useState<any | null>(null)
  const [mobileView, setMobileView] = useState<"list" | "thread">("list")
  const [, startTransition] = useTransition()
  const realtimeRef = useRef<ReturnType<typeof createClient> | null>(null)
  // AI Reply Coach — track latest inbound message
  const [lastInboundId, setLastInboundId]     = useState<string | undefined>(undefined)
  const [lastInboundBody, setLastInboundBody] = useState<string | undefined>(undefined)
  // ComposeBar controlled body — lets AIReplyCoachPanel inject accepted drafts
  const [composePrefill, setComposePrefill]   = useState<{ body: string; subject?: string } | null>(null)
  // The draft an accepted AI reply came from, so the NEXT successful send in
  // this conversation reconciles ai_message_drafts.sent_message_id back onto
  // it (AIReplyCoachPanel's "Recent AI drafts" outcome strip reads this).
  // Cleared on send (success or not) and on conversation switch so a send
  // unrelated to the accepted draft is never mis-attributed to it.
  const [pendingDraftId, setPendingDraftId]   = useState<string | null>(null)
  const [conversationInsight, setConversationInsight] = useState<any>(null)
  const [analyzingConversation, setAnalyzingConversation] = useState(false)

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unread_count ?? 0), 0)
  const selectedConvo = conversations.find(c => c.id === selectedId) ?? null
  const contact = selectedConvo?.contacts ?? null
  const isLeadThread = selectedConvo?.party === "lead"
  const [convertingLead, setConvertingLead] = useState(false)

  // Social thread send posture: FB/IG/WhatsApp replies dispatch through the
  // tenant's connected account; LinkedIn/X stay log-only (no DM API access).
  const isSocialThread = (selectedConvo?.type ?? "").toLowerCase().startsWith("social")
  const socialPlatform = isSocialThread
    ? socialPlatformOf(selectedConvo?.type, selectedConvo?.context_data)
    : ""
  const socialDispatchable = isSocialThread && !!socialPlatform && socialDmSupport(socialPlatform).supported

  const didInitialSelect = useRef(false)

  // handleSelect runs inside startTransition and must read the CURRENT list to
  // resolve the thread's contact id; closing over `conversations` would capture a
  // stale array (the same class the loadThread comment above already records).
  const conversationsRef = useRef<Conversation[]>(conversations)
  useEffect(() => { conversationsRef.current = conversations }, [conversations])

  // ── Supabase Realtime — subscribe to new messages in selected conversation ──
  useEffect(() => {
    const supabase = createClient()
    realtimeRef.current = supabase

    const channel = supabase
      .channel("inbox-messages")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload: any) => {
          const newMsg = payload.new
          // If it belongs to the currently selected conversation, append it
          if (newMsg.conversation_id === selectedId) {
            setMessages(prev => {
              const already = prev.some(m => m.id === newMsg.id)
              if (already) return prev
              return [...prev, newMsg]
            })
            // Update AI Reply Coach trigger if new inbound message arrives
            if (newMsg.direction === "inbound" && newMsg.id && (newMsg.body || newMsg.content)) {
              setLastInboundId(newMsg.id)
              setLastInboundBody(newMsg.body ?? newMsg.content ?? "")
            }
          }
          // Bump unread count on list row for other conversations
          setConversations(prev =>
            prev.map(c => {
              if (c.id !== newMsg.conversation_id) return c
              const isSelected = c.id === selectedId
              return {
                ...c,
                last_message_at: newMsg.created_at ?? c.last_message_at,
                last_message_preview: newMsg.body ?? newMsg.content ?? c.last_message_preview,
                unread_count: isSelected ? 0 : (c.unread_count ?? 0) + 1,
              }
            })
          )
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [selectedId])

  const loadThread = useCallback(async (convoId: string) => {
    setMessagesLoading(true)
    setSentiment(null)
    setLastInboundId(undefined)
    setLastInboundBody(undefined)
    try {
      const result = await getMessageThread(convoId)
      if (result.success && result.messages) {
        setMessages(result.messages)
        const lastInbound = [...result.messages]
          .reverse()
          .find(m => m.direction === "inbound")
        const msgText = lastInbound?.body ?? lastInbound?.content ?? lastInbound?.message_content ?? ""
        // Populate AI Reply Coach trigger
        if (lastInbound?.id && msgText) {
          setLastInboundId(lastInbound.id)
          setLastInboundBody(msgText)
        }
        if (msgText) {
          // Resolve contactId directly from the conversation being loaded, not from
          // the stale `contact` closure (which still points at the previous conversation
          // because React state hasn't flushed yet at this point in the call).
          setConversations(prev => {
            const convoContact = prev.find(c => c.id === convoId)?.contacts ?? null
            analyzeMessageSentiment({
              message: msgText,
              contactId: convoContact?.id,
              agentId,
            }).then(r => {
              if (r.success) setSentiment(r.analysis ?? null)
            })
            return prev
          })
        }
      }
    } finally {
      setMessagesLoading(false)
    }
  }, [agentId])

  // LEAD threads (id `lead:<leads.id>`): timeline from isa_outreach_log +
  // lead voice_calls — no conversations row, no read-state to mark.
  const loadLeadThread = useCallback(async (leadId: string) => {
    setMessagesLoading(true)
    setSentiment(null)
    setLastInboundId(undefined)
    setLastInboundBody(undefined)
    try {
      const result = await getLeadThreadMessages({ leadId })
      if (result.success && result.messages) {
        setMessages(result.messages.map(m => ({
          id: m.id,
          body: m.body,
          direction: m.direction,
          created_at: m.created_at,
          channel: m.channel,
          sender_type: m.direction === "outbound" ? "ai_assistant" : undefined,
        })))
      } else {
        setMessages([])
      }
    } finally {
      setMessagesLoading(false)
    }
  }, [])

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id)
    setMobileView("thread")
    setPendingDraftId(null) // a send in the NEW thread must never reconcile onto the old one's draft
    if (id.startsWith("lead:")) {
      loadLeadThread(id.slice(5))
      return
    }
    loadThread(id)
    startTransition(async () => {
      await markConversationRead(id)

      // TWO LEDGERS, NOT ONE. `markConversationRead` zeroes
      // `conversations.unread_count` — the thread BADGE — and nothing else. The
      // underlying rows stay unread: `messages.status = 'unread'` and
      // `client_portal_messages.read = false`. Every surface that counts those
      // directly (the kernel's `loadUniversalInbox` totalUnread, the client
      // portal's own unread state) therefore kept reporting messages the agent
      // had already opened. `markInboxRead` is the function that clears them, and
      // it had no caller anywhere — so it never ran.
      //
      // Contact-keyed, so it only applies to contact threads (lead threads return
      // above; they have no conversations row and no read state).
      const contactId = conversationsRef.current.find(c => c.id === id)?.contacts?.id
      if (contactId) {
        // Best-effort: it re-verifies the contact's tenant server-side and returns
        // a reason rather than throwing, and the badge above must not depend on it.
        const res = await markInboxRead({ contactId })
        if (!res.success) console.error("[inbox] markInboxRead failed:", res.error)
      }

      setConversations(prev =>
        prev.map(c => c.id === id ? { ...c, unread_count: 0 } : c)
      )
    })
  }, [loadThread, loadLeadThread])

  // Auto-select the first conversation once on load so the reply composer is visible
  // immediately (the walkthrough's "no window to type"). Must LOAD the thread too —
  // setting selectedId alone left the thread blank (VADE). No mobileView change (mobile
  // still lands on the list) and no auto mark-read (don't mutate read state unopened).
  useEffect(() => {
    if (didInitialSelect.current || selectedId || conversations.length === 0) return
    didInitialSelect.current = true
    const firstId = conversations[0].id
    setSelectedId(firstId)
    if (firstId.startsWith("lead:")) loadLeadThread(firstId.slice(5))
    else loadThread(firstId)
  }, [conversations, selectedId, loadThread, loadLeadThread])

  const handleConvertLead = useCallback(async () => {
    if (!selectedConvo?.lead_id) return
    setConvertingLead(true)
    try {
      const res = await convertLeadFromInbox({ leadId: selectedConvo.lead_id })
      if (res.success) {
        toast.success("Lead converted to contact", {
          description: "The AI ISA hands off — this conversation now lives on the contact's thread.",
        })
        // The lead thread is done — remove it from the list.
        setConversations(prev => prev.filter(c => c.id !== selectedConvo.id))
        setSelectedId(null)
        setMessages([])
        setMobileView("list")
      } else {
        toast.error("Conversion failed", { description: res.error })
      }
    } finally {
      setConvertingLead(false)
    }
  }, [selectedConvo])

  const handleSend = useCallback(async (
    body: string,
    subject?: string,
    channel?: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!selectedId) return { success: false, error: "No conversation selected" }

    // Social threads with a dispatch-capable platform send through the tenant's
    // connected account (works even without a contact — the thread carries the
    // platform recipient). A failed dispatch shows the honest platform reason.
    if (isSocialThread && socialDispatchable) {
      const res = await sendSocialDmReply({ conversationId: selectedId, body })
      if (res.success) {
        setMessages(prev => [...prev, res.message ?? {
          id:          crypto.randomUUID(),
          body,
          content:     body,
          direction:   "outbound",
          sender_type: "agent",
          created_at:  new Date().toISOString(),
          type:        selectedConvo?.type ?? "social_dm",
          channel:     "social_dm",
        }])
        return { success: true }
      }
      toast.error("DM not delivered", {
        description: res.error ?? "The platform rejected the message.",
      })
      return { success: false, error: res.error }
    }

    if (!contact?.id) return { success: false, error: "Contact record missing — cannot send message" }

    const resolvedChannel = (channel ?? selectedConvo?.type ?? "email") as "email" | "sms" | "in_app"

    const result = await sendMessage({
      conversationId: selectedId,
      contactId:      contact.id,
      agentId,
      channel:        resolvedChannel,
      body,
      subject:        subject || undefined,
    }) as { success: boolean; error?: string; tcpaBlocked?: boolean; suppressed?: boolean; message?: { id: string } }

    if (result.success) {
      setMessages(prev => [...prev, {
        id:          crypto.randomUUID(),
        body,
        content:     body,
        direction:   "outbound",
        sender_type: "agent",
        created_at:  new Date().toISOString(),
        type:        resolvedChannel,
        channel:     resolvedChannel,
      }])
      // Reconcile the accepted AI draft (if this send followed one) to the
      // real message it produced — best-effort, never blocks the send.
      if (pendingDraftId && result.message?.id) {
        void recordDraftSent({ draftId: pendingDraftId, messageId: result.message.id })
      }
      setPendingDraftId(null)
    } else if (result.tcpaBlocked) {
      toast.error("TCPA Consent Required", {
        description: result.error ?? "This contact has not opted in to SMS. Obtain written consent first.",
      })
    } else if (result.suppressed) {
      toast.error("Contact Suppressed", {
        description: result.error ?? "This contact is on a suppression list (DNC or opted out).",
      })
    } else if (result.error) {
      toast.error("Send Failed", { description: result.error })
    }

    return { success: result.success, error: result.error }
  }, [selectedId, contact?.id, agentId, selectedConvo?.type, isSocialThread, socialDispatchable, pendingDraftId])

  const handleDraft = useCallback(async (currentText: string): Promise<string> => {
    // If the AI Reply Coach has injected an accepted draft, consume it first
    if (composePrefill) {
      const body = composePrefill.body
      setComposePrefill(null)
      return body
    }
    if (!contact) return currentText
    const lastInbound = [...messages].reverse().find(m => m.direction === "inbound")
    // generateSmartResponse accepts "email" | "sms" | "chat" — map in_app → chat
    const rawChannel  = selectedConvo?.type ?? "email"
    const draftChannel: "email" | "sms" | "chat" =
      rawChannel === "sms" ? "sms" : rawChannel === "email" ? "email" : "chat"
    const result = await generateSmartResponse({
      incomingMessage: lastInbound?.body ?? lastInbound?.content ?? lastInbound?.message_content ?? currentText,
      contactId:  contact.id,
      agentId,
      brokerageId,
      channel: draftChannel,
      tone: "professional",
      includeNextSteps: true,
    })
    return result.success ? (result as any).draft ?? currentText : currentText
  }, [contact, messages, agentId, brokerageId, selectedConvo?.type, composePrefill])

  const handleAnalyzeConversation = useCallback(async () => {
    if (!selectedId || !contact?.id) return
    setAnalyzingConversation(true)
    try {
      const transcript = messages
        .map(m => `[${m.direction === "inbound" ? "Contact" : "Agent"}]: ${m.body ?? m.content ?? ""}`)
        .join("\n")
      const result = await analyzeConversation({
        leadId: contact.id,
        agentId,
        conversationType: (selectedConvo?.type ?? "email") as "call" | "email" | "sms" | "chat",
        conversationId: selectedId,
        transcript,
      })
      if (result?.success) {
        setConversationInsight((result as any).analysis ?? result)
        toast.success("Conversation analyzed")
      } else {
        toast.error("Analysis failed")
      }
    } catch {
      toast.error("Analysis failed")
    } finally {
      setAnalyzingConversation(false)
    }
  }, [selectedId, contact?.id, agentId, messages, selectedConvo?.type])

  const contactName = isLeadThread
    ? (selectedConvo?.lead_name || "New lead")
    : `${contact?.first_name ?? ""} ${contact?.last_name ?? ""}`.trim() || "Contact"

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden bg-background">

      {/* PANEL 1 — Conversation List */}
      <div className={`
        flex-col border-r border-border
        md:flex md:w-[300px] lg:w-[340px] shrink-0
        ${mobileView === "list" ? "flex w-full" : "hidden"}
      `}>
        {leadLaneNotice && (
          <p className="mx-3 mt-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            Lead threads are not shown: {leadLaneNotice}
          </p>
        )}
        <ConversationList
          conversations={conversations}
          selectedId={selectedId}
          onSelect={handleSelect}
          totalUnread={totalUnread}
          assistantName={assistantName}
        />
      </div>

      {/* PANEL 2 — Message Thread */}
      <div className={`
        flex-col flex-1 min-w-0
        md:flex
        ${mobileView === "thread" ? "flex" : "hidden"}
      `}>
        {selectedConvo ? (
          <>
            {/* Thread header */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-background shrink-0">
              <button
                className="md:hidden -ml-1 text-muted-foreground"
                onClick={() => setMobileView("list")}
                aria-label="Back to inbox"
              >
                <ChevronLeft size={20} />
              </button>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm text-foreground truncate">{contactName}</p>
                <p className="text-xs text-muted-foreground">
                  {isLeadThread
                    ? "Lead · AI ISA nurturing"
                    : `${channelLabel(selectedConvo.type, selectedConvo.context_data)} · ${contact?.lifecycle_state?.replace(/_/g, " ") ?? ""}`}
                </p>
              </div>
              {isLeadThread && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1 text-xs"
                  onClick={handleConvertLead}
                  disabled={convertingLead}
                >
                  {convertingLead ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  Convert to contact
                </Button>
              )}
              {/* Role badge for broker/admin */}
              {(role === "broker" || role === "admin") && (
                <span className="hidden sm:inline-block text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">
                  Broker View
                </span>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="gap-1 text-xs"
                onClick={handleAnalyzeConversation}
                disabled={analyzingConversation || messages.length === 0}
              >
                {analyzingConversation ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                Analyze
              </Button>
            </div>

            {/* WAVE 159 round Z (ZD3, P7): the thread's verified outcome and why — read from the obligation the inbound path opened.
                Phase 2: a LEAD thread carries one too (the same rule, over the obligation the lead door opens). */}
            {selectedConvo.outcome && (
              <div className={`mx-4 mt-2 rounded-md border border-border border-l-4 bg-muted/30 p-2 text-xs space-y-1 ${OUTCOME_ACCENT[selectedConvo.outcome.status] ?? "border-l-border"}`}>
                <p className="text-foreground"><span className="font-medium">{selectedConvo.outcome.label}</span>{selectedConvo.outcome.owner ? ` · ${selectedConvo.outcome.owner}` : ""}</p>
                <p className="text-muted-foreground">{selectedConvo.outcome.explanation}</p>
                {selectedConvo.outcome.evidence.length > 0 && (
                  <ul className="list-disc pl-4 text-muted-foreground">{selectedConvo.outcome.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
                )}
              </div>
            )}
            {/* Phase 2: the arbiter's PROPOSED next action for a lead thread — a proposal a person acts on; the inbox sends nothing. */}
            {isLeadThread && selectedConvo.proposal && (
              <div className="mx-4 mt-2 rounded-md border border-dashed border-border bg-background p-2 text-xs space-y-1">
                <p className="text-foreground"><span className="text-muted-foreground">Proposed next action:</span> <span className="font-medium">{selectedConvo.proposal.action}</span></p>
                <p className="text-muted-foreground">Why: {selectedConvo.proposal.why.join("; ")}. When: {selectedConvo.proposal.when}.</p>
                {selectedConvo.proposal.notChosen.length > 0 && (
                  <details className="text-muted-foreground">
                    <summary className="cursor-pointer">Not proposed ({selectedConvo.proposal.notChosen.length})</summary>
                    <ul className="list-disc pl-4">{selectedConvo.proposal.notChosen.map((n) => <li key={n.option}>{n.option}: {n.why}</li>)}</ul>
                  </details>
                )}
                <p className="text-muted-foreground italic">Nothing is sent until a person acts on it.</p>
              </div>
            )}

            <MessageThread
              messages={messages}
              contactName={contactName}
              loading={messagesLoading}
            />

            {conversationInsight && (
              <div className="mx-4 mb-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-xs space-y-1">
                <p className="font-semibold text-blue-800 flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  Conversation Intelligence
                </p>
                {conversationInsight.sentiment && (
                  <p className="text-blue-900">Sentiment: <span className="font-medium capitalize">{conversationInsight.sentiment}</span></p>
                )}
                {conversationInsight.intent && (
                  <p className="text-blue-900">Intent: <span className="font-medium">{conversationInsight.intent}</span></p>
                )}
                {conversationInsight.urgency && (
                  <p className="text-blue-900">Urgency: <span className="font-medium capitalize">{conversationInsight.urgency}</span></p>
                )}
                {conversationInsight.nextBestAction && (
                  <p className="text-blue-900 border-t border-blue-200 pt-1">Next action: <span className="font-medium">{conversationInsight.nextBestAction}</span></p>
                )}
              </div>
            )}

            {isLeadThread ? (
              // Leads have no reply channel here — the AI ISA owns the nurture
              // (email + direct mail; calls come in). Positive direction converts.
              <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground bg-muted/30">
                Your AI ISA is nurturing this lead by email and direct mail. When the lead replies or
                calls in with positive intent, it converts to a contact automatically — or use
                <span className="font-medium text-foreground"> Convert to contact</span> above if
                you&apos;ve judged the direction positive yourself.
              </div>
            ) : (
              <ComposeBar
                conversationId={selectedId!}
                agentId={agentId}
                contactId={contact?.id ?? ""}
                channel={(["email", "sms", "in_app"].includes(selectedConvo.type ?? "")
                  ? selectedConvo.type
                  : "email") as "email" | "sms" | "in_app"}
                conversationType={selectedConvo.type}
                socialDispatchable={socialDispatchable}
                socialPlatformName={socialPlatform ? (PLATFORM_NICE[socialPlatform] ?? socialPlatform) : undefined}
                lifecycleState={contact?.lifecycle_state}
                tcpaConsent={contact?.tcpa_consent ?? null}
                emailTemplates={emailTemplates}
                onSend={handleSend}
                onDraft={handleDraft}
              />
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
            <p className="font-medium">Select a conversation to start</p>
            <p className="text-xs">
              Your assistant: <span className="font-medium text-foreground">{assistantName}</span>
            </p>
          </div>
        )}
      </div>

      {/* PANEL 3 — Contact Detail (desktop only) */}
      <div className="hidden lg:flex">
        <ContactDetailPane
          contact={contact as any}
          sentimentSummary={sentiment}
          agentId={agentId}
        />
      </div>

      {/* PANEL 4 — AI Reply Coach (desktop only, toggled via showReplyCoach) */}
      {showReplyCoach && (
        <div className="hidden xl:flex">
          <AIReplyCoachPanel
            brokerageId={brokerageId}
            agentUserId={agentId}
            conversationId={isLeadThread ? null : selectedId}
            contactId={contact?.id ?? null}
            lastInboundId={lastInboundId}
            lastInboundBody={lastInboundBody}
            channel={(selectedConvo?.type ?? "email") as "email" | "sms" | "in_app"}
            onAccepted={(body, subject, draftId) => {
              setComposePrefill({ body, subject })
              setPendingDraftId(draftId)
            }}
          />
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/communications/inbox/components/MessageThread.tsx (wave 159 QZ lane FK, import budget) — the
// inbox's message thread (one bubble per message, a channel icon each, call transcripts folded in, scrolled to the newest).
// Its only importer was this file; it is a local component now (was the file's default export), otherwise byte-for-byte.
// useEffect / useRef, its icons and cn are imported above. Appended here so the lines cited above do not move.
type Message = {
  id: string
  body?: string
  content?: string
  message_content?: string
  direction?: "inbound" | "outbound"
  sender_type?: string
  created_at: string
  channel?: string
  type?: string
  /** true for synthetic call-transcript rows folded into the thread (getMessageThread) */
  is_call_transcript?: boolean
}

interface MessageThreadProps {
  messages: Message[]
  contactName: string
  loading: boolean
}

/** Per-message channel icon — folds social_dm_* and in_app/in-app spellings. */
function channelIcon(channel?: string): React.ReactNode {
  const c = (channel ?? "").toLowerCase()
  if (c.startsWith("social")) return <AtSign size={12} />
  if (c === "voice" || c === "call") return <Phone size={12} />
  if (c === "sms") return <MessageSquare size={12} />
  if (c === "in_app" || c === "in-app" || c === "chat") return <Radio size={12} />
  if (c === "email") return <Mail size={12} />
  return null
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function formatDate(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return "Today"
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday"
  return d.toLocaleDateString([], { month: "short", day: "numeric" })
}

function MessageThread({ messages, contactName, loading }: MessageThreadProps) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
        Loading messages...
      </div>
    )
  }

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
        No messages in this conversation yet.
      </div>
    )
  }

  // Group by date
  const grouped: { date: string; msgs: Message[] }[] = []
  let lastDate = ""
  for (const msg of messages) {
    const d = formatDate(msg.created_at)
    if (d !== lastDate) {
      grouped.push({ date: d, msgs: [] })
      lastDate = d
    }
    grouped[grouped.length - 1].msgs.push(msg)
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
      {grouped.map(group => (
        <div key={group.date}>
          {/* Date divider */}
          <div className="flex items-center gap-2 my-3">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground font-medium">{group.date}</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          <div className="space-y-2">
            {group.msgs.map(msg => {
              // Call transcript — render as a distinct full-width call card, not a
              // chat bubble, so the unified thread reads "here's the call" at a glance.
              if (msg.is_call_transcript || msg.type === "voice") {
                return (
                  <div key={msg.id} className="my-1">
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 mb-1">
                        <Phone className="h-3.5 w-3.5" />
                        Call transcript
                        <span className="ml-auto font-normal text-[10px] text-muted-foreground">
                          {formatTime(msg.created_at)}
                        </span>
                      </div>
                      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                        {msg.body ?? msg.content ?? ""}
                      </p>
                    </div>
                  </div>
                )
              }
              const isOutbound = msg.direction === "outbound" || msg.sender_type === "agent" || msg.sender_type === "ai_assistant"
              // body is the primary column written by sendMessage; content/message_content are fallbacks
              const text = msg.body ?? msg.content ?? msg.message_content ?? ""
              const isAI = msg.sender_type === "ai_assistant"
              // Resolve channel for icon: prefer msg.channel, fall back to msg.type
              const msgChannel = msg.channel ?? msg.type

              return (
                <div key={msg.id} className={cn("flex gap-2", isOutbound ? "justify-end" : "justify-start")}>
                  {/* Inbound avatar */}
                  {!isOutbound && (
                    <div className="shrink-0 w-7 h-7 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                      {(contactName[0] ?? "?").toUpperCase()}
                    </div>
                  )}

                  <div className={cn("max-w-[70%] space-y-1", isOutbound ? "items-end" : "items-start")}>
                    <div
                      className={cn(
                        "px-3 py-2 rounded-2xl text-sm leading-relaxed",
                        isOutbound
                          ? isAI
                            ? "bg-indigo-600 text-white rounded-br-sm"
                            : "bg-primary text-primary-foreground rounded-br-sm"
                          : "bg-muted text-foreground rounded-bl-sm"
                      )}
                    >
                      {text || <em className="opacity-50">Empty message</em>}
                    </div>
                    <div className={cn("flex items-center gap-1 text-[10px] text-muted-foreground", isOutbound ? "flex-row-reverse" : "flex-row")}>
                      <span>{formatTime(msg.created_at)}</span>
                      {isAI && <span className="bg-indigo-100 text-indigo-700 px-1 rounded text-[9px] font-medium">AI</span>}
                      {channelIcon(msgChannel)}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  )
}
