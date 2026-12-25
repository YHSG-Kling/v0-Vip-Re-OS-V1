"use client"

/**
 * ShellContext — global state for the universal shell.
 *
 * Exposes open/close state for the unified inbox slide-out, the AI Copilot
 * panel toggle, and voice/chat assistant triggers. Wired into AppShell so
 * any descendant page or component can call `useShell()` to open these
 * surfaces from anywhere — header buttons, ⌘K verbs, contextual CTAs.
 *
 * Keyboard shortcuts registered globally:
 *   `U`       — toggle unified inbox slide-out
 *   `Cmd+K`   — command palette (already registered elsewhere)
 *   `?`       — keyboard help (future)
 */

import { createContext, useContext, useEffect, useState, useCallback } from "react"
import { useRouter } from "next/navigation"

interface ShellContextValue {
  inboxOpen: boolean
  setInboxOpen: (open: boolean) => void
  toggleInbox: () => void

  aiAssistantOpen: boolean
  setAiAssistantOpen: (open: boolean) => void
  toggleAiAssistant: () => void

  voiceListening: boolean
  setVoiceListening: (listening: boolean) => void

  // Track B — on-the-go ElevenLabs Conversational AI overlay (separate from
  // the typed-chat AI panel above). Opens when the FAB is short-tapped.
  voiceOverlayOpen: boolean
  setVoiceOverlayOpen: (open: boolean) => void

  // The typed-chat panel's open state lives in InternalAIAssistant; aiAssistantOpen
  // above MIRRORS it and toggle/set dispatch the window events the panel listens
  // for (`vip:toggle-ai-assistant` / `vip:open-ai-assistant` /
  // `vip:close-ai-assistant`). The visual D-ID
  // avatar widget is mounted only in the contact PORTAL (PortalChatLauncher);
  // staff users get text-only because seeing/hearing their own cloned face is
  // uncanny-valley territory.

  mobileSidebarOpen: boolean
  setMobileSidebarOpen: (open: boolean) => void
  toggleMobileSidebar: () => void

  /** Opens the ⌘K command palette — the header's search button and the `F` shortcut share this one path (wave 159, 159K1). */
  openCommandPalette: () => void
}

const ShellContext = createContext<ShellContextValue | null>(null)

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const [inboxOpen, setInboxOpen] = useState(false)
  const [aiAssistantOpen, setAiAssistantOpenMirror] = useState(false)
  const [voiceListening, setVoiceListening] = useState(false)
  const [voiceOverlayOpen, setVoiceOverlayOpen] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const toggleInbox = useCallback(() => setInboxOpen((prev) => !prev), [])
  // THE ASSISTANT PANEL OWNS ITS OPEN STATE (app/components/shared/internal-ai-assistant.tsx). Wave 159 round QZ, lane FC: this
  // provider used to keep a SECOND `aiAssistantOpen` that only it flipped — the header's "Open AI assistant" button and the
  // voice launcher's long press toggled a boolean no panel read (a writer with no reader, CLAUDE.md §1), so both did nothing.
  // Now they ask the panel through the window events it already listens for, and this value MIRRORS the panel's own state
  // (`vip:ai-assistant-state`), so the voice launcher can step beside the open panel.
  const toggleAiAssistant = useCallback(() => { window.dispatchEvent(new Event("vip:toggle-ai-assistant")) }, [])
  const setAiAssistantOpen = useCallback((open: boolean) => {
    window.dispatchEvent(new Event(open ? "vip:open-ai-assistant" : "vip:close-ai-assistant"))
  }, [])
  useEffect(() => {
    const onState = (e: Event) => setAiAssistantOpenMirror(!!(e as CustomEvent<{ open?: boolean }>).detail?.open)
    window.addEventListener("vip:ai-assistant-state", onState)
    return () => window.removeEventListener("vip:ai-assistant-state", onState)
  }, [])
  const toggleMobileSidebar = useCallback(() => setMobileSidebarOpen((prev) => !prev), [])
  // The palette listens for ⌘K on DOCUMENT (app/components/command-palette.tsx) — 149Z: an event dispatched on window never
  // reaches a document listener. One dispatcher, so the header button and the `F` shortcut cannot drift apart.
  const openCommandPalette = useCallback(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }))
  }, [])

  const router = useRouter()

  // Register global keyboard shortcuts. Bare-key shortcuts (no modifier) are
  // ignored when typing in an input/textarea/contenteditable.
  //
  // Shortcuts:
  //   U → toggle unified inbox
  //   N → new contact (CRM with create dialog)
  //   F → find — open command palette focused on search
  //   G → gameplan — agent dashboard with brief in focus
  //   C → call queue — AI ISA console
  //   ? → keyboard help (future)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const isTyping =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      if (isTyping) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const key = e.key.toLowerCase()
      switch (key) {
        case "u":
          e.preventDefault()
          toggleInbox()
          break
        case "n":
          e.preventDefault()
          router.push("/crm?action=new_contact")
          break
        case "f":
          e.preventDefault()
          // Trigger the Cmd+K palette through the one shared dispatcher above (on DOCUMENT, per 149Z).
          openCommandPalette()
          break
        case "g":
          e.preventDefault()
          router.push("/dashboard/agent")
          break
        case "c":
          e.preventDefault()
          router.push("/dashboard/isa")
          break
      }
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [toggleInbox, openCommandPalette, router])

  return (
    <ShellContext.Provider
      value={{
        inboxOpen,
        setInboxOpen,
        toggleInbox,
        aiAssistantOpen,
        setAiAssistantOpen,
        toggleAiAssistant,
        voiceListening,
        setVoiceListening,
        voiceOverlayOpen,
        setVoiceOverlayOpen,
        mobileSidebarOpen,
        setMobileSidebarOpen,
        toggleMobileSidebar,
        openCommandPalette,
      }}
    >
      {children}
    </ShellContext.Provider>
  )
}

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext)
  if (!ctx) {
    throw new Error("useShell must be used within <ShellProvider>")
  }
  return ctx
}

/**
 * THE TOP BAR'S ICON CONTROLS NAME THEMSELVES (wave 159 round QZ pass 9, lane WS — the review at 390: "the header icons are
 * unlabeled"). One rule for every icon-only control in the top bar (header.tsx, floating-voice-fab.tsx, user-menu.tsx,
 * app/components/notifications/notification-bell.tsx): the control carries its name in `data-tip` — the words of its accessible
 * name — and these classes draw that name under it on hover (where the pointer can hover; Tailwind 4's hover) and on KEYBOARD
 * focus (:focus-visible), and never while the menu it opens is open (aria-expanded). The drawn name is decoration: the
 * accessible name stays the control's own (aria-label or its text). `align` keeps the name on screen: 'start' for a control at
 * the row's left edge, 'end' at its right edge; each alignment resets the others, so a later one overrides an earlier one
 * through the Button's class merge.
 */
export function shellTip(align: "start" | "center" | "end" = "center"): string {
  const at = align === "start"
    ? "after:left-0 after:right-auto after:translate-x-0"
    : align === "end"
      ? "after:left-auto after:right-0 after:translate-x-0"
      : "after:left-1/2 after:right-auto after:-translate-x-1/2"
  return `relative after:pointer-events-none after:absolute after:top-full after:z-50 after:mt-1.5 after:hidden after:whitespace-nowrap after:rounded-md after:bg-foreground after:px-2 after:py-1 after:text-xs after:font-medium after:leading-tight after:text-background after:shadow-panel after:content-[attr(data-tip)] ${at} hover:after:block focus-visible:after:block aria-expanded:after:hidden!`
}
