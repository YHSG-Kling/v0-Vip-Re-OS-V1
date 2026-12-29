'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { MessageSquare, X, Send, Minimize2, ChevronDown, AlertCircle } from 'lucide-react'

// ── Types ────────────────────────────────────────────────────────────────────

interface Contact {
  id: string
  first_name?: string | null
  brokerage_id?: string | null
  agent_id?: string | null
  contact_persona?: string | null
}

interface PortalAIAssistantProps {
  contact: Contact
  contactId: string
  isBuyer: boolean
  isSeller: boolean
  persona: string
  /** wave 60 (§3.3 "fail over to text") — a NEW value (any change, including
   *  Date.now()) opens this panel programmatically. Set by PortalChatLauncher
   *  when the Live Agent's D-ID session fails so the visitor lands in a real,
   *  working conversation instead of a closed overlay. */
  openSignal?: number
  /** One-line banner shown once at the top of the chat when openSignal fires
   *  it open — "why am I suddenly looking at text chat". Cleared on the
   *  visitor's next send so it never lingers into an unrelated conversation. */
  fallbackNotice?: string | null
  /** Below sm the CLOSED launcher lives in the portal header (PortalAssistantHeaderButton, PortalChatLauncher.tsx), not over the
   *  page (wave 159 round QZ, lane SC1 — the review, buyer Properties at 360: the floating button covered "84/100", the fit score
   *  in "Compare your finalists", on the first screen). Set only by a caller that renders that header button, so a phone is never
   *  left without a way in. From sm up the floating button is unchanged. */
  dockedBelowSm?: boolean
  /** Told the unread count (below) each time it changes, so the caller can keep its own floating button (the "Live" button,
   *  PortalChatLauncher.tsx) clear of the labelled reply button, which then shows at every width. */
  onUnreadChange?: (count: number) => void
}

/** The window event the header button sends to open this assistant (one name, both sides read it here). */
export const PORTAL_ASSISTANT_OPEN_EVENT = 'portal-assistant:open'

/**
 * THE words for the launcher's count (wave 159 round QZ, lane AB). The count is the assistant's replies that finished while its
 * panel was out of view (closed or minimized) and that the person has not seen since — the only thing this launcher counts,
 * and the thing it opens. It is never the agent's Messages, showing feedback or a notification. Nothing unread → null: no badge.
 * The launcher used to draw a red "1" whenever it had not been opened yet on this page, which counted nothing — on the seller's
 * home it sat beside "Nothing new yet in showing feedback or messages". Callers: AssistantClosedButton and the minimized bar below,
 * and PortalChatLauncher (whether the labelled button is drawn).
 */
export function assistantUnreadLabel(count: number): { badge: string; words: string; full: string; short: string } | null {
  if (!Number.isFinite(count) || count < 1) return null
  const n = Math.floor(count)
  const replies = n === 1 ? 'new reply' : 'new replies'
  const words = `${replies} from your AI assistant`
  return { badge: n > 9 ? '9+' : String(n), words, full: `${n} ${words}`, short: `${n} ${replies}` }
}

/**
 * The CLOSED launcher. With nothing unread it is the round chat button and carries no badge (below sm, when the header holds
 * the assistant's door, it is not drawn at all). With an unread reply it says so in words beside its count — "1 new reply from
 * your AI assistant" — at every width, so a person can tell what the number is and opens it right here. Whether it is labelled is
 * assistantUnreadLabel's one rule, which PortalChatLauncher also reads to keep its Live button clear of the labelled button.
 */
function AssistantClosedButton({ unread, dockedBelowSm, onOpen }: { unread: number; dockedBelowSm: boolean; onOpen: () => void }) {
  const label = assistantUnreadLabel(unread)
  if (!label) {
    return (
      <button
        onClick={onOpen}
        className={`relative w-14 h-14 rounded-full bg-foreground text-background shadow-lg hover:bg-foreground/90 active:scale-95 transition-all items-center justify-center ${dockedBelowSm ? 'hidden sm:flex' : 'flex'}`}
        aria-label="Open AI assistant"
      >
        <MessageSquare className="h-6 w-6" />
      </button>
    )
  }
  return (
    <button
      onClick={onOpen}
      className="flex min-h-14 max-w-[calc(100vw-3rem)] items-center gap-2 rounded-full bg-foreground py-2 pl-4 pr-5 text-left text-background shadow-lg hover:bg-foreground/90 active:scale-95 transition-all"
      aria-label={`Open AI assistant — ${label.full}`}
      data-assistant-unread={label.badge}
    >
      <MessageSquare className="h-6 w-6 shrink-0" aria-hidden="true" />
      <span aria-hidden="true" className="min-w-[20px] h-5 shrink-0 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center px-1">
        {label.badge}
      </span>
      <span aria-hidden="true" className="text-sm font-medium leading-tight">{label.words}</span>
    </button>
  )
}

// ── Suggested questions per portal view ──────────────────────────────────────

const SUGGESTED_QUESTIONS: Record<'buyer' | 'seller' | 'lifetime', string[]> = {
  buyer:    ['What happens next?', 'What is earnest money?', 'When do I get keys?'],
  seller:   ['How is my listing doing?', 'When will I get paid?', 'What does under contract mean?'],
  lifetime: ['What is my home worth now?', 'When should I sell?', 'How are my neighbors doing?'],
}

// PERSONA-SPECIFIC STARTERS (BUILD, wave 52) — `persona` (contacts.contact_persona,
// the SAME vocabulary scripts/check-vocabularies.ts snapshots, never a second list)
// was threaded down from app/portal/[contactId]/layout.tsx through
// PortalChatLauncher and reached this component with no reader. Only personas
// where a materially different opening question exists get an override; every
// other value (including "other") falls through to the buyer/seller/lifetime
// default — no invented specialization for a persona this wasn't written for.
const PERSONA_QUESTION_OVERRIDES: Partial<Record<string, string[]>> = {
  investor:   ['What is the estimated cap rate?', 'What are comparable rents nearby?', 'What repairs affect ROI?'],
  first_time: ['What does earnest money mean?', 'What should I budget for closing costs?', 'What is a home inspection?'],
  luxury:     ['What discretion/privacy protections are in place?', 'How is this property marketed to qualified buyers?', 'What concierge services are available?'],
  senior:     ['What does downsizing timeline look like?', 'Are there age-restricted community options?', 'How does this affect my current home sale?'],
  relocated:  ['What should I know about this area?', 'How do school districts compare nearby?', 'What is the commute like from here?'],
}

// SESSION_KEY prefix for sessionStorage persistence
const SESSION_KEY_PREFIX = 'portal_ai_session_'
const MESSAGES_KEY_PREFIX = 'portal_ai_messages_'
const UNREAD_KEY_PREFIX   = 'portal_ai_unread_'

// ── Helper to get text from UIMessage parts ──────────────────────────────────

function getMessageText(msg: { parts?: { type: string; text?: string }[] }): string {
  if (!msg.parts?.length) return ''
  return msg.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map(p => p.text)
    .join('')
}

// ── Component ────────────────────────────────────────────────────────────────

export default function PortalAIAssistant({
  contact,
  contactId,
  isBuyer,
  isSeller,
  persona,
  openSignal,
  fallbackNotice,
  dockedBelowSm = false,
  onUnreadChange,
}: PortalAIAssistantProps) {
  const portalView: 'buyer' | 'seller' | 'lifetime' = isSeller
    ? 'seller'
    : isBuyer
    ? 'buyer'
    : 'lifetime'

  const suggestedQuestions = PERSONA_QUESTION_OVERRIDES[persona] ?? SUGGESTED_QUESTIONS[portalView]

  // ── Local state ────────────────────────────────────────────────────────────
  const [isOpen,      setIsOpen]      = useState(false)
  const [isMinimized, setIsMinimized] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [input,       setInput]       = useState('')
  const [sessionId,   setSessionId]   = useState<string | null>(null)
  // WHO the contact is talking to (owner rule: the portal shows THEIR AGENT;
  // the assistant is disclosed as the AI doing the typing).
  const [chatIdentity, setChatIdentity] = useState<{ agentName: string | null; agentPhotoUrl: string | null; assistantName: string } | null>(null)
  useEffect(() => {
    if (!isOpen || chatIdentity) return
    fetch('/api/portal/ai-chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId, identityOnly: true, messages: [{ role: 'user', content: 'hi' }] }),
    }).then((r) => r.json()).then((d) => { if (d?.identity) setChatIdentity(d.identity) }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])
  // TOMBSTONE (wave 159 round QZ, lane AB): `hasOpened` drew a red "1" on the closed launcher until it was first opened on
  // this page — a count of nothing. Its one reader was that badge; the survivor is the real count, `unreadCount`, said in words
  // by AssistantClosedButton (above).
  const [error,       setError]       = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef       = useRef<HTMLInputElement>(null)

  const sessionStorageKey  = SESSION_KEY_PREFIX + contactId
  const messagesStorageKey = MESSAGES_KEY_PREFIX + contactId
  const unreadStorageKey   = UNREAD_KEY_PREFIX  + contactId

  // ── Restore session from sessionStorage on mount ───────────────────────────
  useEffect(() => {
    try {
      const savedSession = sessionStorage.getItem(sessionStorageKey)
      if (savedSession) setSessionId(savedSession)
      const savedUnread = sessionStorage.getItem(unreadStorageKey)
      if (savedUnread) setUnreadCount(parseInt(savedUnread, 10) || 0)
    } catch {
      // sessionStorage unavailable (e.g. private mode) — silent fail
    }
  }, [sessionStorageKey, unreadStorageKey])

  // ── useChat via AI SDK 6 ───────────────────────────────────────────────────
  const { messages, sendMessage, status, setMessages } = useChat({
    transport: new DefaultChatTransport({
      api: '/api/portal/ai-chat',
      prepareSendMessagesRequest: ({ messages: msgs }) => ({
        body: {
          messages:  msgs,
          contactId,
          sessionId,
        },
      }),
    }),
    onFinish: () => {
      // Increment unread badge when widget is closed/minimized
      if (!isOpen || isMinimized) {
        setUnreadCount(prev => {
          const next = prev + 1
          try { sessionStorage.setItem(unreadStorageKey, String(next)) } catch { /* noop */ }
          return next
        })
      }
    },
    onError: () => {
      setError('Something went wrong. Please try again.')
    },
  })

  // ── Restore messages from sessionStorage ──────────────────────────────────
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(messagesStorageKey)
      if (saved && messages.length === 0) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed)
        }
      }
    } catch { /* noop */ }
  // Only run on mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messagesStorageKey])

  // Persist messages to sessionStorage whenever they change
  useEffect(() => {
    if (messages.length > 0) {
      try {
        sessionStorage.setItem(messagesStorageKey, JSON.stringify(messages))
      } catch { /* noop */ }
    }
  }, [messages, messagesStorageKey])

  // ── Scroll to bottom on new messages ──────────────────────────────────────
  useEffect(() => {
    if (isOpen && !isMinimized) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, isOpen, isMinimized])

  // ── Clear unread whenever the panel is IN VIEW ─────────────────────────────
  // Not only on handleOpen: restoring a minimized panel (the bar's own button) shows the replies too, and the count then kept
  // them — closing the panel afterwards drew a count of replies already read (lane AB). In view = open and not minimized.
  useEffect(() => {
    if (!isOpen || isMinimized) return
    setUnreadCount(0)
    try { sessionStorage.removeItem(unreadStorageKey) } catch { /* noop */ }
  }, [isOpen, isMinimized, unreadStorageKey])

  // The caller hears the count (PortalChatLauncher keeps its "Live" button clear of the labelled reply button).
  useEffect(() => { onUnreadChange?.(unreadCount) }, [unreadCount, onUnreadChange])

  const handleOpen = useCallback(() => {
    setIsOpen(true)
    setIsMinimized(false)
    setError(null)
    setTimeout(() => inputRef.current?.focus(), 150)
  }, [])

  const handleClose = useCallback(() => {
    setIsOpen(false)
    setIsMinimized(false)
  }, [])

  // ── D-ID FAILOVER (wave 60 §3.3) — never a dead button ─────────────────────
  // A caller (PortalChatLauncher) bumps openSignal when the Live Agent's D-ID
  // session fails to mint or drops mid-conversation; this panel opens itself
  // rather than leaving the visitor looking at a closed overlay with nowhere
  // to go. Skips the initial mount (openSignal starts undefined).
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (openSignal === undefined) return
    handleOpen()
    setNotice(fallbackNotice ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal])

  // The header button (below sm) opens the same panel the floating button opens.
  useEffect(() => {
    const open = () => handleOpen()
    window.addEventListener(PORTAL_ASSISTANT_OPEN_EVENT, open)
    return () => window.removeEventListener(PORTAL_ASSISTANT_OPEN_EVENT, open)
  }, [handleOpen])

  const handleMinimize = useCallback(() => {
    setIsMinimized(true)
  }, [])

  // ── Send message ──────────────────────────────────────────────────────────
  const handleSend = useCallback(() => {
    const text = input.trim()
    if (!text || status === 'streaming' || status === 'submitted') return
    setError(null)
    setNotice(null)
    sendMessage({ text })
    setInput('')
  }, [input, status, sendMessage])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }, [handleSend])

  const handleSuggestedQuestion = useCallback((q: string) => {
    if (status === 'streaming' || status === 'submitted') return
    setError(null)
    sendMessage({ text: q })
  }, [status, sendMessage])

  const isLoading = status === 'streaming' || status === 'submitted'

  // ── First-time greeting message (injected visually, not via API) ───────────
  const greetingName = contact.first_name || 'there'
  const greetingText = portalView === 'seller'
    ? `Hi ${greetingName}! I can help you understand your listing status, what's happening next, and any real estate terms. What can I help you with?`
    : portalView === 'lifetime'
    ? `Hi ${greetingName}! I can help you understand your home's status, market trends, and what homeownership milestones look like. What would you like to know?`
    : `Hi ${greetingName}! I can help you understand what's happening in your home purchase, explain real estate terms, and tell you what to expect next. What can I help you with?`

  const showGreeting = isOpen && !isMinimized && messages.length === 0
  const unreadLabel = assistantUnreadLabel(unreadCount)

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    // Below sm the launcher sits 16 px off the bottom edge, not 24 (wave 159 round QZ, lane FR-D): at 360 its box reached up
    // over "84/100", the last value of the buyer's compare table on the first screen. The phone's standard corner margin; the
    // end-of-page clearance in app/portal/[contactId]/layout.tsx (h-28) still covers it. Moving it 8 px did not clear the score, so
    // (lane SC1) a docked launcher draws NO closed button below sm — the header's button opens it — and this box is then empty there.
    // The one exception (lane AB): an unread reply, said in words, shows at every width until it is read — the header's plain icon
    // has no room for the words, and a bare number there read as unread Messages.
    <div data-floating-launcher="" className="fixed bottom-4 right-6 z-50 flex flex-col items-end gap-3 sm:bottom-6">

      {/* Chat window */}
      {isOpen && !isMinimized && (
        <div
          className="flex flex-col bg-background border border-border rounded-2xl shadow-2xl overflow-hidden"
          style={{ width: 'min(380px, calc(100vw - 32px))', height: 'min(540px, calc(100vh - 120px))' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-foreground text-background">
            <div className="flex items-center gap-2">
              {chatIdentity?.agentPhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={chatIdentity.agentPhotoUrl} alt={chatIdentity.agentName ?? 'Your agent'} className="w-8 h-8 rounded-full object-cover ring-2 ring-background/30" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-background/20 flex items-center justify-center">
                  <MessageSquare className="h-4 w-4" />
                </div>
              )}
              <div>
                <p className="text-sm font-semibold leading-tight">{chatIdentity?.agentName ?? 'Your Agent'}&apos;s team</p>
                <p className="text-xs text-background/60 leading-tight">
                  {chatIdentity?.assistantName ?? 'AI assistant'} · AI, reviewed by your agent
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={handleMinimize}
                className="p-1.5 rounded-lg hover:bg-background/10 transition-colors"
                aria-label="Minimize"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
              <button
                onClick={handleClose}
                className="p-1.5 rounded-lg hover:bg-background/10 transition-colors"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Failover notice (wave 60 §3.3) — the one-line "why text now" */}
          {notice && (
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-start gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {/* Greeting */}
            {showGreeting && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0 mt-0.5">
                  <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                </div>
                <div className="bg-muted rounded-2xl rounded-tl-none px-3 py-2.5 max-w-[82%]">
                  <p className="text-sm text-foreground leading-relaxed">{greetingText}</p>
                </div>
              </div>
            )}

            {/* Conversation */}
            {messages.map((msg) => {
              const text = getMessageText(msg)
              if (!text) return null
              return (
                <div
                  key={msg.id}
                  className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0 mt-0.5">
                      <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  )}
                  <div
                    className={`rounded-2xl px-3 py-2.5 max-w-[82%] text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-foreground text-background rounded-tr-none'
                        : 'bg-muted text-foreground rounded-tl-none'
                    }`}
                  >
                    {text}
                  </div>
                </div>
              )
            })}

            {/* Typing indicator */}
            {isLoading && (
              <div className="flex gap-2">
                <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                  <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                </div>
                <div className="bg-muted rounded-2xl rounded-tl-none px-3 py-2.5">
                  <div className="flex gap-1 items-center h-4">
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}

            {/* Error */}
            {error && (
              <div className="flex gap-2 items-start">
                <AlertCircle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
                <p className="text-xs text-destructive">{error}</p>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Suggested questions — shown after greeting, before any messages */}
          {showGreeting && !isLoading && (
            <div className="px-4 pb-3 flex flex-wrap gap-1.5">
              {suggestedQuestions.map((q) => (
                <button
                  key={q}
                  onClick={() => handleSuggestedQuestion(q)}
                  className="text-xs border border-border rounded-full px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors text-left"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <div className="px-4 pb-4 pt-2 border-t border-border">
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a question..."
                disabled={isLoading}
                className="flex-1 text-sm bg-muted border-0 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-foreground/20 placeholder:text-muted-foreground disabled:opacity-50"
              />
              <button
                onClick={handleSend}
                disabled={isLoading || !input.trim()}
                className="w-9 h-9 rounded-xl bg-foreground text-background flex items-center justify-center flex-shrink-0 hover:bg-foreground/80 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Send"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1.5 text-center">
              AI can make mistakes — your agent has the final word.
            </p>
          </div>
        </div>
      )}

      {/* Minimized bar — a reply that lands while it is minimized is said here in the same words as on the closed button. */}
      {isOpen && isMinimized && (
        <button
          onClick={() => setIsMinimized(false)}
          className="flex items-center gap-2 bg-foreground text-background rounded-full px-4 py-2.5 shadow-lg hover:bg-foreground/90 transition-colors"
          aria-label={unreadLabel ? `Your Agent Assistant — ${unreadLabel.full}` : undefined}
        >
          <MessageSquare className="h-4 w-4" />
          <span className="text-sm font-medium">Your Agent Assistant</span>
          {unreadLabel && (
            <span className="text-xs font-semibold text-background/80" data-assistant-unread={unreadLabel.badge}>· {unreadLabel.short}</span>
          )}
          <ChevronDown className="h-3.5 w-3.5 ml-1" />
        </button>
      )}

      {/* FAB — closed state: no badge unless a reply is unread, and then the count in words (AssistantClosedButton). */}
      {!isOpen && <AssistantClosedButton unread={unreadCount} dockedBelowSm={dockedBelowSm} onOpen={handleOpen} />}
    </div>
  )
}
