"use client"

/**
 * SiteChatLauncher — the LIVE AI on the tenant website (owner rule: the
 * site doesn't just show the business, it ANSWERS questions). A floating
 * launcher that opens the brokerage's assistant, so /site and /team
 * visitors talk to the tenant's named assistant without any tenant setup.
 *
 * TWO BACKENDS, one launcher, chosen server-side (never a second launcher
 * per surface, §6): when the tenant has an ACTIVE embed_widgets row
 * (lib/embed/resolve-site-embed.ts resolves it — a real, already-existing
 * setting, never fabricated), `livePublicId` is set and this opens
 * /embed/[publicId] — the FULL D-ID Express v4 Agents SDK experience
 * (text/voice/live avatar, lead capture), the same system that already
 * backs the embeddable widget on third-party sites (owner ruling, wave 58:
 * "d-id express v4 for live agent for website, widget, in portal as
 * options"). Otherwise it falls back to the text-only
 * /widget/[brokerageSlug] door exactly as before — no capability lost, no
 * live avatar promised where nothing is configured for it.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"

/** The page-level request to open THIS launcher (wave 159 round QZ, lane SE): an empty storefront's "Tell us what you're
 *  looking for" opens the tenant's assistant — the one door it has — instead of a second chat. */
const OPEN_EVENT = "site-chat:open"

/** A button anywhere on the page that opens the site's chat launcher (it renders only where the page mounts the launcher). */
export function OpenSiteChatButton({ children, className, accentColor }: { children: ReactNode; className?: string; accentColor?: string }) {
  return (
    <button type="button" className={className} style={accentColor ? { backgroundColor: accentColor } : undefined} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      {children}
    </button>
  )
}

/*
 * WAVE 159 ROUND Y (lane Y9, addendum §4 / gate N24): THE BUBBLE NEVER COVERS A CONSENT BOX. The owner's screenshot showed this
 * floating button sitting on the marketing-consent paragraph of a form. While the button's own corner overlaps any consent
 * component on the page (`[data-consent-component]`, the ONE component every capture form renders), the closed button steps
 * aside: it is hidden (`visibility: hidden` — out of the pointer and accessibility trees, still measurable) and comes back as soon
 * as the person scrolls the form out from under it. An OPEN chat panel is the person's own choice and is never hidden.
 */
const CONSENT_SELECTOR = "[data-consent-component]"
const CONSENT_GAP_PX = 8

type Box = { left: number; top: number; right: number; bottom: number }
function overlaps(a: Box, b: Box, gap: number): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap
}

/** Does the launcher's corner sit on any consent component in view? Re-measured on scroll, resize and new content. */
function useYieldsToConsent(ref: RefObject<HTMLElement | null>): boolean {
  const [yields, setYields] = useState(false)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const mine = el.getBoundingClientRect()
      const hit = Array.from(document.querySelectorAll(CONSENT_SELECTOR)).some((c) => {
        const r = c.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && overlaps(mine, r, CONSENT_GAP_PX)
      })
      setYields(hit)
    }
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(check) }
    schedule()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null
    mo?.observe(document.body, { childList: true, subtree: true })
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      mo?.disconnect()
    }
  }, [ref])
  return yields
}

export function SiteChatLauncher({
  brokerageSlug,
  accentColor,
  assistantLabel,
  widgetQuery,
  livePublicId,
}: {
  brokerageSlug: string
  accentColor: string
  assistantLabel?: string | null
  /** Tier scope for the widget identity ("team=<slug>" | "agent=<slug>"). */
  widgetQuery?: string | null
  /** embed_widgets.public_id for an ACTIVE, tenant-configured live-agent
   *  embed — resolveSiteLiveAgentEmbed's result. Omit/null for text-only. */
  livePublicId?: string | null
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [])
  const buttonRef = useRef<HTMLButtonElement>(null)
  const yieldsToConsent = useYieldsToConsent(buttonRef)
  const stepAside = yieldsToConsent && !open
  // A fresh per-mount visitor id for the embed session mint — the embed
  // system's own dedupe/resume lives on the session token it issues, not on
  // this id staying stable across visits, so a per-open id is sufficient and
  // needs no localStorage dependency.
  const visitorId = useMemo(
    () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`),
    [],
  )
  const iframeSrc = livePublicId
    ? `/embed/${livePublicId}?v=${encodeURIComponent(visitorId)}`
    : `/widget/${brokerageSlug}${widgetQuery ? `?${widgetQuery}` : ""}`
  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-5 z-50 w-[min(400px,calc(100vw-2.5rem))] h-[min(600px,70vh)] rounded-2xl shadow-2xl border overflow-hidden bg-background">
          <iframe
            src={iframeSrc}
            title={assistantLabel ?? "AI assistant"}
            className="w-full h-full border-0"
          />
        </div>
      )}
      {/* WAVE 159 ROUND QZ (lane TE): THE BUBBLE IS A ROUND ICON. As a labelled pill ("Ask us anything", ~220 px wide) it sat over
          listing text on the FIRST screen — the agent page's first price and address at 390, a listing's street and facts at 768,
          its facts line at 1280 — where no end-of-page clearance can help. The 56 px circle in the corner keeps its name for a
          screen reader (aria-label) and a pointer (title); the words live in flow where a page has room for them (the site's
          hero: "Ask … a question", which opens this same launcher). */}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close chat" : `Chat with ${assistantLabel ?? "our AI assistant"}`}
        title={open ? "Close chat" : `Ask ${assistantLabel ?? "us"} anything`}
        aria-expanded={open}
        aria-hidden={stepAside ? true : undefined}
        tabIndex={stepAside ? -1 : undefined}
        data-chat-launcher={stepAside ? "stepped-aside" : "shown"}
        className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl hover:opacity-90 transition-opacity"
        style={{ backgroundColor: accentColor, visibility: stepAside ? "hidden" : undefined }}
      >
        {open ? (
          <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        ) : (
          <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        )}
      </button>
      {/* WAVE 159 ROUND QZ (lane SE): THE END OF THE PAGE CLEARS THE BUBBLE. The button floats 1.25rem above the bottom edge and
          is 3.5rem tall (lane TE's round icon; the pill was ~3.25rem), so the last lines of every page that mounts it — the
          site's "Privacy request" and "Site software" links, the agent page's Equal Housing line — sat under it at 360 / 390
          with nowhere left to scroll. Every host mounts this launcher as the LAST thing on the page, so this in-flow block is
          the page's own bottom margin: one launcher tall plus the gap, on every host at once, and never on a page that has no
          launcher. */}
      <div aria-hidden="true" data-launcher-clearance="" className="h-24" />
    </>
  )
}
