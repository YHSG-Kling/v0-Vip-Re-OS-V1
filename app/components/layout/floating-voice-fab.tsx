"use client"

/**
 * <FloatingVoiceFAB> — global mic button on every staff page.
 *
 * Vision: "drives their entire day with voice". Tap from anywhere; the
 * assistant opens in voice mode with the current page's context (contactId /
 * listingId / transactionId derived from the URL) pre-injected so commands
 * like "send Sarah the new listing" work without naming Sarah.
 *
 * Tap behavior (Track B):
 *   - Short tap: opens the ElevenLabs Conversational AI voice overlay
 *     (real-time turn-taking, agent's cloned voice, kernel-validated tools).
 *   - Long press (>500ms): opens the typed-chat AI Copilot panel for noisy
 *     environments where voice isn't practical.
 *
 * Hidden on portal routes (contacts have their own DID widget).
 *
 * WAVE 159 ROUND QZ (lane SE): THE MIC LIVES IN THE HEADER AT EVERY WIDTH. Below lg it floated in the launcher dock (slot 1,
 * above the bottom navigation) and, wherever a page was scrolled, sat on its cards — the round-QZ screen review found it over
 * the right edge of the outside-listing card on Shopping at 390, after earlier rounds had found it over "Owner", "Edit" and the
 * coaching chips. From lg it had already moved into the header beside the assistant's button for that reason; the header has
 * room for it at 360 too, so the same button serves every width. TOMBSTONE: the floating branch (`placement="floating"`, the
 * dock's slot 1, the keyboard-up dimming) is gone — survivor: the header button below, mounted once by header.tsx.
 */

import { Mic, MicOff } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { useShell, shellTip } from "./shell-context"
import { getVoiceAssistantAccess } from "@/app/actions/voice-access"

const LONG_PRESS_MS = 500

export function FloatingVoiceFAB() {
  const {
    voiceOverlayOpen, setVoiceOverlayOpen,
    setAiAssistantOpen,
  } = useShell()
  const pathname = usePathname()

  // VOICE ACCESS POLICY (owner): principal/agent-scoped by default, expandable
  // to staff roles by the principal (Settings → Voice Assistant Access), and
  // platform staff always. The mic renders only for allowed users — honest
  // visibility; the /api/agent-assistant/session route re-enforces the same
  // policy server-side.
  const [voiceAllowed, setVoiceAllowed] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    getVoiceAssistantAccess()
      .then((r) => { if (!cancelled) setVoiceAllowed(r.allowed) })
      .catch(() => { if (!cancelled) setVoiceAllowed(false) })
    return () => { cancelled = true }
  }, [])
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFiredRef = useRef(false)

  // Hide on portal routes (those have a DID widget instead) + auth pages
  const hidden =
    pathname.startsWith("/portal") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/p/") ||                 // public agent profile
    pathname.startsWith("/home-value") ||         // public home-value page
    pathname.startsWith("/forms") ||              // public forms
    pathname.startsWith("/lm/") ||                // lead magnet landing pages
    pathname.startsWith("/listings/") ||          // public listing pages
    pathname.startsWith("/listing/")

  if (hidden) return null
  if (voiceAllowed !== true) return null

  function startPress() {
    longPressFiredRef.current = false
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true
      // Long press → typed AI Copilot panel
      setAiAssistantOpen(true)
    }, LONG_PRESS_MS)
  }

  function endPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    if (!longPressFiredRef.current) {
      // Short tap → ElevenLabs Conv-AI voice overlay (Track B primary)
      setVoiceOverlayOpen(!voiceOverlayOpen)
    }
  }

  function cancelPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  // The header bar's mic, at every width: tap to talk, long-press to type, an icon button beside the assistant's. A keyboard's
  // Enter / Space fires no pointer events, so its click (detail 0) is the tap. It names itself on hover and on keyboard focus
  // like every icon control in the bar (shellTip; the native title it carried is gone, or a pointer would read the name twice).
  const name = voiceOverlayOpen ? "Voice assistant active" : "Tap to talk; long-press to type"
  return (
    <button
      type="button"
      onPointerDown={startPress}
      onPointerUp={endPress}
      onPointerLeave={cancelPress}
      onPointerCancel={cancelPress}
      onClick={(e) => { if (e.detail === 0) setVoiceOverlayOpen(!voiceOverlayOpen) }}
      aria-label={name}
      aria-pressed={voiceOverlayOpen}
      data-tip={name}
      data-voice-launcher="header"
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${shellTip()} ${
        voiceOverlayOpen ? "bg-red-600 text-white hover:bg-red-700" : "text-foreground hover:bg-muted"}`}
    >
      {voiceOverlayOpen ? <Mic className="h-5 w-5" aria-hidden="true" /> : <MicOff className="h-5 w-5" aria-hidden="true" />}
    </button>
  )
}
