/**
 * scripts/preview/harness-probes.ts — four probes the capture harness (./capture.ts) runs, kept apart from it so
 * scripts/preview-harness-guard.ts (P12) can drive each one against a specimen (wave 159, round QZ, lane FC; the four
 * measurement defects independent reviewer B found in the round-QZ capture).
 *
 *  1. WHERE THE KEYBOARD WALK STARTS — `focusStartAtDocumentTop`. The walk clicked (1, 1) and then pressed Tab. In Chromium a
 *     click on a non-focusable box moves the sequential-focus starting point to that box, and at 1440 px (1, 1) is the
 *     sidebar's brand block — so the first Tab landed on the first sidebar link, the shell's "Skip to main content" link (the
 *     first focusable in the document) was never offered, and the 60-press walk spent itself in the sidebar: on the studio
 *     page the primary action was "not reached". The probe puts a programmatically focusable mark at the top of <body> and
 *     focuses it, so the next Tab goes to the document's FIRST stop, as it does for a person who has just loaded the page; the
 *     mark removes itself when focus leaves it.
 *  2. DEAD CONTROLS — `collectControlChains` (in the page) + `deadControlsFrom` (here). The finder walked three levels (the
 *     control and two ancestors) for a React handler, so a control whose click is DELEGATED to a list or row container further
 *     up read as dead (the Print-check panel's 14 finding rows: one onClick four levels up). The walk now reads
 *     DEAD_CONTROL_WALK levels; beyond the first three only an `onClick` counts, because an outer key or pointer handler (a
 *     dialog's Escape onKeyDown, a canvas's drag onPointerDown) handles no click on the controls inside it.
 *  3. THE EDITOR'S DIALOG — `EDITOR_DIALOG_SELECTOR`. The coverage check found the editor only by
 *     `aria-labelledby="ds-dialog-title"`; below 1024 px the editor is its read / review view, labelled `ds-read-title`, and
 *     the check said nothing.
 *  4. CONSOLE TEXT — `keepFirstLine`. Messages were collapsed and cut at 300 characters, so a server error read "AI_GAT…"
 *     and its cause was lost. The first line is kept whole (up to FIRST_LINE_MAX), the rest trimmed to REST_MAX.
 * NEVER imported by app/ or lib/.
 */

// ─── 1. where the keyboard walk starts ─────────────────────────────────────────
/** RUNS IN THE PAGE (self-contained: no closure). Returns true when the mark took focus. */
export function focusStartAtDocumentTop(): boolean {
  const mark = document.createElement("span")
  mark.tabIndex = -1
  mark.setAttribute("data-harness-focus-start", "")
  mark.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;overflow:hidden;outline:none"
  document.body.insertBefore(mark, document.body.firstChild)
  mark.focus({ preventScroll: true })
  // removed once focus has moved on (a timer, so the Tab that leaves it has already chosen its next stop)
  mark.addEventListener("blur", () => { setTimeout(() => mark.remove(), 0) }, { once: true })
  return document.activeElement === mark
}

/** `page.evaluate(focusStartExpression())` — a string, so tsx's `__name` wrapper needs the identity shim, as layout-audit's. */
export function focusStartExpression(): string {
  return `(() => { const __name = (f) => f; return (${focusStartAtDocumentTop.toString()})() })()`
}

// ─── 2. dead controls ──────────────────────────────────────────────────────────
/** One candidate control: its label, and for each level from the control (0) up its ancestors, the React handler names. */
export interface ControlChain {
  label: string
  levels: string[][]
  /** level 0 is a Radix-style `asChild` / `data-state` element (its handler is composed, not in its own props) */
  composed: boolean
  /** inside label / summary / details: the browser itself gives the click a meaning */
  inNativeActivator: boolean
}

/** the handlers that make a control live at levels 0–2 (the finder's original list) */
export const NEAR_HANDLERS: readonly string[] = ["onClick", "onPointerDown", "onPointerUp", "onMouseDown", "onMouseUp", "onKeyDown", "onKeyUp", "onSelect", "onChange", "onTouchStart"]
/** levels 0..NEAR_LEVELS-1 accept any NEAR_HANDLERS; the round-QZ finder stopped there */
export const NEAR_LEVELS = 3
/** how far up a delegated onClick is looked for (the control and six ancestors) */
export const DEAD_CONTROL_WALK = 7

/** RUNS IN THE PAGE (self-contained). Every visible, enabled button / role=button / href-less <a> that submits no form. */
export function collectControlChains(opts: { levels: number }): ControlChain[] {
  const describe = (el: Element) => {
    const id = (el as HTMLElement).id ? `#${(el as HTMLElement).id}` : ""
    const cls = typeof (el as HTMLElement).className === "string" ? "." + (el as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join(".") : ""
    return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 80)
  }
  const visible = (el: Element) => {
    const cs = getComputedStyle(el)
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const reactProps = (el: Element): Record<string, unknown> | null => {
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"))
    return k ? ((el as unknown as Record<string, Record<string, unknown>>)[k] ?? null) : null
  }
  const out: ControlChain[] = []
  for (const el of Array.from(document.querySelectorAll("button, [role=button], a"))) {
    if (!visible(el)) continue
    const he = el as HTMLButtonElement
    if (he.disabled || el.getAttribute("aria-disabled") === "true") continue
    if (el.tagName === "A" && (el as HTMLAnchorElement).getAttribute("href")) continue
    if (el.tagName === "BUTTON" && (he.type === "submit" || he.type === "reset") && he.form) continue
    const levels: string[][] = []
    let node: Element | null = el
    for (let depth = 0; node && depth < opts.levels; depth++, node = node.parentElement) {
      const p = reactProps(node)
      levels.push(p ? Object.keys(p).filter((k) => /^on[A-Z]/.test(k) && typeof p[k] === "function") : [])
    }
    const own = reactProps(el)
    out.push({
      label: `${describe(el)} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().replace(/\s+/g, " ").slice(0, 50)}"`,
      levels,
      composed: !!(own && (own["asChild"] || own["data-state"] !== undefined)),
      inNativeActivator: !!el.closest("label, summary, details"),
    })
  }
  return out
}

export function controlChainsExpression(levels = DEAD_CONTROL_WALK): string {
  return `(() => { const __name = (f) => f; return (${collectControlChains.toString()})(${JSON.stringify({ levels })}) })()`
}

/** Is this control handled? `walk` = how many levels are read (the round-QZ finder is `{ walk: NEAR_LEVELS }`). */
export function controlIsHandled(c: ControlChain, opts: { walk?: number } = {}): boolean {
  const walk = opts.walk ?? DEAD_CONTROL_WALK
  if (c.composed || c.inNativeActivator) return true
  for (let depth = 0; depth < c.levels.length && depth < walk; depth++) {
    const names = c.levels[depth] ?? []
    if (depth < NEAR_LEVELS ? names.some((h) => NEAR_HANDLERS.includes(h)) : names.includes("onClick")) return true
  }
  return false
}

export function deadControlsFrom(chains: readonly ControlChain[], opts: { walk?: number } = {}): string[] {
  return chains.filter((c) => !controlIsHandled(c, opts)).map((c) => c.label)
}

// ─── 3. the editor's full-screen dialog ────────────────────────────────────────
/** The Design Studio editor (≥ 1024 px) and its read / review view (below 1024 px) — design-studio-editor.tsx. */
export const EDITOR_DIALOG_SELECTOR = '[aria-labelledby="ds-dialog-title"], [aria-labelledby="ds-read-title"]'

// ─── 4. console and page-error text ────────────────────────────────────────────
export const FIRST_LINE_MAX = 2000
export const REST_MAX = 300

/** The first line whole (a server error's cause is on it), whitespace collapsed; the rest, if any, cut to REST_MAX. */
export function keepFirstLine(text: unknown, rest = REST_MAX, firstLineMax = FIRST_LINE_MAX): string {
  const s = String(text ?? "").replace(/^\s+/, "")
  const nl = s.search(/\r?\n/)
  const first = (nl === -1 ? s : s.slice(0, nl)).replace(/\s+/g, " ").trim()
  const tail = nl === -1 ? "" : s.slice(nl).replace(/\s+/g, " ").trim()
  const head = first.length > firstLineMax ? `${first.slice(0, firstLineMax)}…` : first
  if (!tail) return head
  return `${head} ⏎ ${tail.length > rest ? `${tail.slice(0, rest)}…` : tail}`
}
