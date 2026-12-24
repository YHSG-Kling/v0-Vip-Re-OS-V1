'use client'

import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Bot, Send, X, MessageCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getMessageText } from '@/lib/ai/get-message-text'

interface AISetupAssistantProps {
  brokerageId: string
  agentId: string
}

export function AISetupAssistant({ brokerageId, agentId }: AISetupAssistantProps) {
  const [isOpen, setIsOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [inputValue, setInputValue] = useState('')

  const { messages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({
      api: '/api/onboarding/assistant',
      body: { brokerageId, agentId },
    }),
  })

  const isLoading = status === 'streaming' || status === 'submitted'

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages])

  // Auto-resize textarea (max 3 lines)
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      const lineHeight = 20
      const maxHeight = lineHeight * 3 + 16 // 3 lines + padding
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, maxHeight)}px`
    }
  }, [inputValue])

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputValue.trim() || isLoading) return
    void sendMessage({ role: 'user', parts: [{ type: 'text', text: inputValue.trim() }] })
    setInputValue('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSubmit(e)
    }
  }

  return (
    <>
      {/* THE TRIGGER IS IN FLOW, at the top of every onboarding page (wave 159 round QZ, lane TE). It floated in the launcher
          dock's slot 3 (app/globals.css) — mid-screen above the phone's bottom navigation once the mic left for the header — and at
          390 the "Setup Help" pill sat on the agents' "100% complete · day 30" rows, covering whichever row scrolled under it; an
          end-of-page clearance cannot help a button that floats MID-scroll (the mic's lesson, lane SE). It is now a button in the
          page's own flow, right-aligned above the page, so it covers nothing at any width. The PANEL it opens still floats (the
          person opened it), in slot 1, and steps behind a modal like every floating layer (data-floating-launcher).
          INSET (wave 159 round QZ, lane UD): the row had no padding of its own, so the button sat flush on the viewport's right edge
          (its right border cut off) and on the header's bottom rule. It takes the onboarding pages' own gutter now — 16 px, 24 px
          from sm — from the right edge and from the header; the page's own top padding is the gap beneath it. */}
      <div className="flex justify-end px-4 pt-4 sm:px-6" data-setup-help="">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          aria-controls="setup-assistant-panel"
          className="gap-2"
        >
          <Bot className="w-4 h-4" aria-hidden="true" />
          Setup help
        </Button>
      </div>

      {/* Expanded State - Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ y: 600, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 600, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            id="setup-assistant-panel"
            role="region"
            aria-label="Setup assistant"
            data-floating-launcher=""
            className="launcher-slot-1 z-[10000] w-[380px] h-[520px] max-w-[calc(100vw_-_2rem)] max-h-[calc(100dvh_-_var(--launcher-base)_-_1rem)] flex flex-col bg-background border border-border rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-primary text-white">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5" />
                <span className="font-semibold text-sm">Setup Assistant</span>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close the setup assistant"
                className="p-1 rounded-full hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Messages */}
            <ScrollArea className="flex-1 p-4" ref={scrollRef}>
              <div className="space-y-4">
                {messages.length === 0 && (
                  <div className="text-center py-8 px-4">
                    <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-3">
                      <MessageCircle className="w-6 h-6 text-primary" />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Hi! I'm here to help you get set up. Ask me anything about the platform.
                    </p>
                  </div>
                )}

                {messages.map((message, i) => (
                  <div
                    key={message.id || i}
                    className={cn(
                      'flex',
                      message.role === 'user' ? 'justify-end' : 'justify-start'
                    )}
                  >
                    {message.role === 'assistant' && (
                      <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center mr-2 flex-shrink-0 mt-0.5">
                        <Bot className="w-4 h-4 text-white" />
                      </div>
                    )}
                    <div
                      className={cn(
                        'max-w-[75%] px-3 py-2 rounded-2xl text-sm',
                        message.role === 'user'
                          ? 'bg-primary text-white rounded-br-md'
                          : 'bg-white border border-border text-foreground rounded-bl-md shadow-sm'
                      )}
                    >
                      {getMessageText(message)}
                    </div>
                  </div>
                ))}

                {/* Typing Indicator */}
                {isLoading && (
                  <div className="flex justify-start">
                    <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center mr-2 flex-shrink-0">
                      <Bot className="w-4 h-4 text-white" />
                    </div>
                    <div className="bg-white border border-border px-4 py-3 rounded-2xl rounded-bl-md shadow-sm">
                      <div className="flex gap-1">
                        <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-pulse" style={{ animationDelay: '0ms' }} />
                        <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-pulse" style={{ animationDelay: '150ms' }} />
                        <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-pulse" style={{ animationDelay: '300ms' }} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>

            {/* Input Area */}
            <div className="px-4 py-3 border-t border-border bg-muted/30">
              <form onSubmit={onSubmit} className="flex gap-2 items-end">
                <textarea
                  ref={textareaRef}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask a question..."
                  disabled={isLoading}
                  rows={1}
                  className="flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ minHeight: '36px', maxHeight: '76px' }}
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Send" disabled={isLoading || !inputValue.trim()}
                  className="h-9 w-9 rounded-xl bg-primary hover:bg-primary/90 flex-shrink-0"
                >
                  <Send className="w-4 h-4" />
                </Button>
              </form>
            </div>

            {/* Disclaimer Footer */}
            <div className="px-4 py-2 border-t border-border bg-muted/50">
              <p className="text-[10px] text-muted-foreground text-center leading-tight">
                This is AI assistance — verify important decisions with your broker
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
