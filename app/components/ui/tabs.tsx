'use client'

import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '@/lib/utils'

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'bg-muted text-muted-foreground inline-flex h-9 w-fit items-center justify-center rounded-lg p-[3px]',
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "data-[state=active]:bg-background dark:data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-foreground dark:text-muted-foreground inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:shadow-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  // Radix makes every tab panel a Tab stop (tabIndex 0). With `outline-none` alone that stop drew nothing: on /login the
  // second Tab press landed on the sign-in panel and the page showed no focus at all (measured on the running app, wave 159
  // lane ZP — 1 of the page's 7 stops). The ring is the triggers' own, shown to keyboard focus only.
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}
      {...props}
    />
  )
}

/**
 * THE ONE sideways-strip behaviour (wave 159 round QZ, lane SB): a strip that scrolls sideways brings its ACTIVE item into
 * view (centred, the strip only — never the page) and says when more sits past an edge. Merged from the two copies that had
 * grown apart: app/components/features/portal/base/PortalNav.tsx (instant scroll, next frame, web fonts, chevron cues) and
 * app/dashboard/marketing/studio/marketing-studio-client.tsx (a fade and no control). `ref` goes on the scroller, or on a
 * wrapper with `scroller` naming it; `activeKey` changes whenever the active item (or the strip's presence) does.
 */
function useActiveTabStrip(opts: { active: string; activeKey: unknown; scroller?: string; moreAtStart?: boolean }) {
  const { active, activeKey, scroller } = opts
  const ref = React.useRef<HTMLDivElement | null>(null)
  const [edges, setEdges] = React.useState({ left: false, right: !!opts.moreAtStart })
  const strip = React.useCallback(() => (scroller ? (ref.current?.querySelector<HTMLElement>(scroller) ?? null) : ref.current), [scroller])
  React.useEffect(() => {
    const el = strip()
    if (!el) return
    const measure = () => setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
    // INSTANT: under `scroll-smooth` an assigned position starts an animation that a font swap can leave at 0.
    const center = () => {
      const on = el.querySelector<HTMLElement>(active)
      if (on && el.scrollWidth > el.clientWidth) {
        const box = el.getBoundingClientRect()
        el.scrollTo({ left: Math.max(0, el.scrollLeft + on.getBoundingClientRect().left - box.left - (box.width - on.offsetWidth) / 2), behavior: 'instant' })
      }
      measure()
    }
    center()
    const frame = requestAnimationFrame(center)
    let live = true
    document.fonts?.ready.then(() => { if (live) center() }).catch(() => {})
    el.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => { live = false; cancelAnimationFrame(frame); el.removeEventListener('scroll', measure); window.removeEventListener('resize', measure) }
  }, [strip, active, activeKey])
  const nudge = (dir: 1 | -1) => strip()?.scrollBy({ left: dir * Math.round((strip()?.clientWidth ?? 240) * 0.7), behavior: 'smooth' })
  return { ref, edges, nudge }
}

/** The visible overflow cue of that behaviour, phones only (from md the strips wrap). The parent is `relative`. */
function TabStripCues({ edges, nudge, attr = 'data-tab-cue', from = 'from-background via-background/90' }: {
  edges: { left: boolean; right: boolean }; nudge: (dir: 1 | -1) => void; attr?: string; from?: string
}) {
  return (
    <>
      {edges.left && (
        <button type="button" onClick={() => nudge(-1)} aria-label="Show earlier tabs" {...{ [attr]: 'left' }}
          className={cn('absolute inset-y-0 left-0 flex w-10 items-center justify-start bg-gradient-to-r to-transparent pl-1 text-muted-foreground md:hidden', from)}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      {edges.right && (
        <button type="button" onClick={() => nudge(1)} aria-label="Show more tabs" {...{ [attr]: 'right' }}
          className={cn('absolute inset-y-0 right-0 flex w-12 items-center justify-end bg-gradient-to-l to-transparent pr-1 text-muted-foreground md:hidden', from)}>
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, useActiveTabStrip, TabStripCues }
