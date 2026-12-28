"use client"

import { useState } from "react"
import { Video, Phone, X, MessageSquare } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { toast } from "sonner"
import PortalAIAssistant, { PORTAL_ASSISTANT_OPEN_EVENT, assistantUnreadLabel } from "./PortalAIAssistant"
import { AgentsWidget } from "@/app/components/features/ai-avatar-chat/AgentsWidget"

interface Contact {
  id: string
  first_name?: string | null
  brokerage_id?: string | null
  agent_id?: string | null
  contact_persona?: string | null
  phone?: string | null
}

interface PortalChatLauncherProps {
  contact: Contact
  contactId: string
  isBuyer: boolean
  isSeller: boolean
  persona: string
  agentFirstName: string
  /** True when the assigned agent has an avatar set up (gates the Live button).
   *  The widget itself resolves presenter/voice server-side via /api/did/agents/session. */
  agentHasDIDAvatar: boolean
  /** The caller renders PortalAssistantHeaderButton in its header: below sm the closed chat button lives there (lane SC1), and
   *  the "Live" button takes the chat button's corner. */
  headerDock?: boolean
}

/**
 * "Call me back" — THE callback request, now INLINE beside "Your agent: …" in the portal header (app/portal/[contactId]/
 * layout.tsx). Wave 159 round QZ (lane FQ3, measured on the running app): as a pill fixed at bottom-24 right-6 it covered the
 * property-tax field at 390, its label at 360, "$758,000" at 768 and "77/100" at 1280 on the buyer's Properties page and the
 * "Next for you" line on the seller's home. Beside the agent's name it covers nothing and says whom it calls.
 *
 * It also says what happened. The pill reported success only (`if (res.ok)`) and was silent on a refusal, and "No agent
 * assigned" came back `ok: true` — so a request that reached nobody read "Callback requested ✓". Now: delivered → the
 * confirmation; no agent → that, plainly; refused or unreachable → an error with the next move.
 */
export function CallMeBackButton({ contactId, agentFirstName }: { contactId: string; agentFirstName: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")

  async function sendCallback() {
    setState("sending")
    try {
      const res = await fetch("/api/portal/escalate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId, requestType: "callback" }),
      })
      const body = (await res.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string } | null
      if (!res.ok || body?.ok !== true) {
        toast.error(body?.error ?? "Your callback request didn't go through. Please try again, or send your agent a message.")
        setState("idle")
        return
      }
      if (body.note === "No agent assigned") {
        toast.error("No agent is assigned to you yet, so there is no one to call you back. Send a message and the office will pick it up.")
        setState("idle")
        return
      }
      setState("sent")
      toast.success(`Callback requested. ${agentFirstName} will reach out shortly.`)
    } catch {
      toast.error("Your callback request didn't go through. Check your connection and try again.")
      setState("idle")
    }
  }

  if (state === "sent") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-800" role="status">
        <Phone className="h-3.5 w-3.5" aria-hidden="true" />Callback requested
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={sendCallback}
      disabled={state === "sending"}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50"
      data-call-me-back=""
    >
      <Phone className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      {state === "sending" ? "Sending…" : "Call me back"}
    </button>
  )
}

/**
 * The assistant's door in the portal HEADER below sm (wave 159 round QZ, lane SC1 — the review, buyer Properties at 360: the
 * floating chat button covered "84/100", the fit score in "Compare your finalists", on the first screen a phone user sees; lane
 * FR-D's 8 px move did not clear it). On a phone the closed launcher is this button beside the bell, and nothing floats over the
 * page; from sm up it is hidden and the floating button is unchanged. It opens the SAME assistant (PortalAIAssistant listens for
 * PORTAL_ASSISTANT_OPEN_EVENT), so the layout renders it only together with a PortalChatLauncher told `headerDock`.
 * It carries no count (lane AB): a bare number on a chat icon read as unread Messages. An unread assistant reply is said in words
 * by the floating AssistantClosedButton (PortalAIAssistant.tsx), which shows at every width while one is unread.
 */
export function PortalAssistantHeaderButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(PORTAL_ASSISTANT_OPEN_EVENT))}
      className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:hidden"
      aria-label="Open AI assistant"
      data-portal-assistant-header=""
    >
      <MessageSquare className="h-5 w-5" aria-hidden="true" />
    </button>
  )
}

export default function PortalChatLauncher({
  contact,
  contactId,
  isBuyer,
  isSeller,
  persona,
  agentFirstName,
  agentHasDIDAvatar,
  headerDock = false,
}: PortalChatLauncherProps) {
  const [liveAgentOpen, setLiveAgentOpen] = useState(false)
  // wave 60 (§3.3 "fail over to text") — bumped when AgentsWidget's D-ID
  // session fails to mint or drops; PortalAIAssistant opens itself and shows
  // fallbackNotice once. Never a dead closed overlay.
  const [textFailoverSignal, setTextFailoverSignal] = useState<number | undefined>(undefined)
  const [textFailoverNotice, setTextFailoverNotice] = useState<string | null>(null)
  // The assistant's unread replies (PortalAIAssistant's one count). While one is unread its labelled button shows at every width,
  // in the corner the "Live" button takes below sm — so the Live button then keeps its place above it (lane AB). "Is the labelled
  // button drawn" is assistantUnreadLabel's rule, read here rather than restated.
  const [assistantUnread, setAssistantUnread] = useState(0)
  const liveInCorner = headerDock && !assistantUnreadLabel(assistantUnread)

  return (
    <>
      {/* Text AI chat — existing autonomous widget. Also the D-ID failover
          surface (wave 60 §3.3): the SAME brain, so a visitor who never
          notices the Live Agent failed still gets a full conversation. */}
      <PortalAIAssistant
        contact={contact}
        contactId={contactId}
        isBuyer={isBuyer}
        isSeller={isSeller}
        persona={persona}
        openSignal={textFailoverSignal}
        fallbackNotice={textFailoverNotice}
        dockedBelowSm={headerDock}
        onUnreadChange={setAssistantUnread}
      />

      {/* The "Live: <agent>" button above the chat FAB — only when the agent's video twin is ready (the gate in the layout).
          "Call me back" LEFT this stack (lane FQ3): it now sits beside "Your agent: …" in the portal header — the survivor is
          CallMeBackButton above, rendered by app/portal/[contactId]/layout.tsx. */}
      {agentHasDIDAvatar && !liveAgentOpen && (
        <div data-floating-launcher="" className={`fixed right-6 z-50 flex flex-col items-end gap-2 ${liveInCorner ? "bottom-4 sm:bottom-24" : "bottom-24"}`}>
          <button
            onClick={() => setLiveAgentOpen(true)}
            className="flex items-center gap-2 bg-background border shadow-md rounded-full px-3 py-2 text-sm hover:bg-muted transition-colors"
            aria-label="Live Agent video"
          >
            <Video className="h-4 w-4 text-primary" />
            <span>Live: {agentFirstName}</span>
          </button>
        </div>
      )}

      {/* Live Agent overlay */}
      {liveAgentOpen && (
        <div className="fixed bottom-6 right-6 z-[60] w-80 sm:w-96">
          <Card className="shadow-2xl border">
            <div className="flex items-center justify-between px-4 py-3 border-b bg-primary text-primary-foreground rounded-t-lg">
              <div className="flex items-center gap-2">
                <Video className="h-4 w-4" />
                <span className="text-sm font-semibold">Live — {agentFirstName}</span>
              </div>
              <button onClick={() => setLiveAgentOpen(false)} className="hover:opacity-70">
                <X className="h-4 w-4" />
              </button>
            </div>
            <CardContent className="p-0">
              <AgentsWidget
                contactId={contactId}
                agentFirstName={agentFirstName}
                onFallbackToText={() => {
                  setLiveAgentOpen(false)
                  setTextFailoverNotice(`Live video isn't available right now — you're still talking to ${agentFirstName}'s AI assistant here in chat.`)
                  setTextFailoverSignal(Date.now())
                }}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  )
}
