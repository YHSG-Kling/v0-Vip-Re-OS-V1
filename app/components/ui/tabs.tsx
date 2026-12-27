'use client'

import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'

import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'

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
  // data-value: the tab's value, so a strip that folds tabs into its "More" menu (useTabStripFit below) can name and open it
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-value={props.value}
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

/*
 * TOMBSTONE (round QZ pass 6, lane TB): `useActiveTabStrip` + `TabStripCues` (lane SB's one sideways-scroll behaviour, merged
 * from the portal nav's and the studio's copies) are RETIRED. A sideways strip with chevron cues still cut a label under each
 * chevron at 360/390 ("Documents", "Smart Search" in the buyer portal; a studio label under the left arrow — reviewer S2), and
 * from md the portal nav wrapped its fifteen tabs into two or three rows. The survivor is `useTabStripFit` + `TabStripMore`
 * below (this file): ONE row at every width, every tab that fits shown whole, the active one ALWAYS shown, the rest in a
 * "More" menu. Its users are the same two: app/components/features/portal/base/PortalNav.tsx and
 * app/dashboard/marketing/studio/marketing-studio-client.tsx.
 */

/**
 * PURE. Which items of a ONE-ROW strip are shown (round QZ pass 6, lane TB). Everything shows when it all fits in `available`;
 * otherwise the strip keeps room for the "More" button (`moreWidth`, its own gap included) and shows items IN ORDER until the
 * next one would not fit — and the ACTIVE item is always shown (the reader is never left on a tab they cannot see). An item is
 * never shown cut. Widths in px; `activeIndex` -1 = none active.
 */
function fitStripItems(widths: readonly number[], gap: number, available: number, moreWidth: number, activeIndex = -1): { visible: number[]; hidden: number[] } {
  const n = widths.length
  const all = widths.reduce((a, w) => a + w, 0) + Math.max(0, n - 1) * gap
  const every = Array.from({ length: n }, (_, i) => i)
  if (all <= available) return { visible: every, hidden: [] }
  const budget = available - moreWidth
  const keep = new Set<number>()
  let used = 0
  if (activeIndex >= 0 && activeIndex < n) { keep.add(activeIndex); used = widths[activeIndex] }
  for (let i = 0; i < n; i++) {
    if (i === activeIndex) continue
    const add = (keep.size ? gap : 0) + widths[i]
    if (used + add > budget) break
    keep.add(i); used += add
  }
  return { visible: every.filter((i) => keep.has(i)), hidden: every.filter((i) => !keep.has(i)) }
}

// Not exported (round QZ, 2026-12-27): no module imports it. It is the item shape of useTabStripFit's `hidden`, which every
// caller receives by inference from the hook's return type below and maps into TabStripMore's items.
interface StripOverflowItem { index: number; value: string | null; label: string }

/**
 * THE ONE narrow-strip behaviour (round QZ pass 6, lane TB — survivor of useActiveTabStrip, tombstone above). `ref` goes on the
 * strip's WRAPPER, which holds the items' row and the `TabStripMore` button. It measures every item (selector `items`, default
 * `[data-strip-item]`), hides with the `hidden` attribute those `fitStripItems` cannot show, and returns them for the More menu.
 * It re-measures when the wrapper's size changes, when web fonts land and whenever `activeKey` changes. With `below` (px) it
 * runs only under that viewport width (the studio is a grid from md). Before it runs (server render, first paint) nothing is
 * hidden and the row (which keeps `overflow-x-auto`) scrolls sideways — never a cut row with no way past it; once fitted, what
 * is shown fits, so nothing is left to scroll. `fitted` says which of the two the row is in.
 */
// The return type is written out (round QZ, 2026-12-27): `hidden` is the hook's public contract, so the signature names its item shape.
function useTabStripFit(opts: { activeKey: unknown; active: string; items?: string; below?: number }): {
  ref: React.RefObject<HTMLDivElement | null>; hidden: StripOverflowItem[]; fitted: boolean
} {
  const { activeKey, active, items = '[data-strip-item]', below } = opts
  const ref = React.useRef<HTMLDivElement | null>(null)
  const [state, setState] = React.useState<{ hidden: StripOverflowItem[]; fitted: boolean }>({ hidden: [], fitted: false })
  const measure = React.useCallback(() => {
    const wrap = ref.current
    if (!wrap) return
    const els = Array.from(wrap.querySelectorAll<HTMLElement>(items))
    els.forEach((el) => { el.hidden = false })
    const commit = (hidden: StripOverflowItem[], fitted: boolean) => setState((prev) =>
      prev.fitted === fitted && prev.hidden.length === hidden.length && prev.hidden.every((h, i) => h.index === hidden[i].index && h.label === hidden[i].label) ? prev : { hidden, fitted })
    if (els.length === 0 || (below !== undefined && window.innerWidth >= below)) { commit([], false); return }
    const row = els[0].parentElement ?? wrap
    const px = (cs: CSSStyleDeclaration) => (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
    const rowCs = getComputedStyle(row), wrapCs = getComputedStyle(wrap)
    const more = wrap.querySelector<HTMLElement>('[data-strip-more]')
    let moreWidth = 0
    if (more) { const was = more.hidden; more.hidden = false; moreWidth = more.getBoundingClientRect().width; more.hidden = was }
    moreWidth += row === wrap ? (parseFloat(rowCs.columnGap) || 0) : (parseFloat(wrapCs.columnGap) || 0)
    // whole pixels, rounded DOWN: a row that overflows by a fraction would still scroll
    const available = Math.floor(wrap.clientWidth - px(wrapCs) - (row === wrap ? 0 : px(rowCs)))
    const { hidden } = fitStripItems(els.map((el) => el.getBoundingClientRect().width), parseFloat(rowCs.columnGap) || 0, available, moreWidth, els.findIndex((el) => el.matches(active)))
    const off = new Set(hidden)
    els.forEach((el, i) => { el.hidden = off.has(i) })
    commit(hidden.map((i) => ({ index: i, value: els[i].dataset.value ?? els[i].getAttribute('href'), label: (els[i].textContent ?? '').trim() })), true)
  }, [items, active, below])
  React.useEffect(() => {
    if (!ref.current) return
    let live = true
    const run = () => { if (live) measure() }
    run()
    const frame = requestAnimationFrame(run)
    document.fonts?.ready.then(run).catch(() => {})
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(run) : null
    ro?.observe(ref.current)
    window.addEventListener('resize', run)
    return () => { live = false; cancelAnimationFrame(frame); ro?.disconnect(); window.removeEventListener('resize', run) }
  }, [measure, activeKey])
  return { ref, hidden: state.hidden, fitted: state.fitted }
}

/** The "More" menu of that behaviour: the tabs that did not fit, each a link (`href`) or a pick (`onSelect`). It is rendered
 *  always (the hook measures it) and `hidden` while nothing is folded into it. It sits OUTSIDE a `role="tablist"`. */
function TabStripMore({ items, className, label = 'More' }: {
  items: Array<{ key: string; label: React.ReactNode; href?: string; icon?: React.ReactNode; onSelect?: () => void }>
  className?: string
  label?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" data-strip-more="" hidden={items.length === 0} aria-label={`${label}: ${items.length} more ${items.length === 1 ? 'tab' : 'tabs'}`}
          className={cn('flex shrink-0 items-center justify-center gap-1 whitespace-nowrap text-sm font-medium text-muted-foreground hover:text-foreground', className)}>
          {label} <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {items.map((it) => it.href ? (
          <DropdownMenuItem key={it.key} asChild>
            <Link href={it.href} className="flex items-center gap-2">{it.icon}{it.label}</Link>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem key={it.key} onSelect={() => it.onSelect?.()} className="flex items-center gap-2">{it.icon}{it.label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, fitStripItems, useTabStripFit, TabStripMore }
