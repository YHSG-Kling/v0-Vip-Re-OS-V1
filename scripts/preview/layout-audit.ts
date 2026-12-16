/**
 * scripts/preview/layout-audit.ts — the LAYOUT AUDIT the running-app capture records beside each screenshot (wave 159, round
 * QZ, lane FC).
 *
 * WHY: the round-QZ reviewer saw clipping on screen after screen ("AI Com…", a launcher sitting on the "More" tab, a purple mic
 * over the page, a sidebar label cut mid-word) while the manifest said `clipped: []` and `horizontalScroll: null`. Both
 * measurements were blind by construction: `clipped` asks only whether an element's OWN text overflows its OWN box, and
 * `horizontalScroll` asks only whether the DOCUMENT scrolls sideways — but the app shell scrolls inside `<main>`, so the
 * document never does. This audit adds what they could not see:
 *   1. clippedByAncestor   — a text-bearing or interactive element whose box runs past an ANCESTOR with overflow hidden/clip
 *                            (the part past the edge is cut off), measured only up to the element's nearest scroll container
 *                            (content inside a scroller is scrolled, not cut) and honoring the containing-block rule for
 *                            absolutely positioned and fixed elements;
 *   2. pastViewportRight   — a text-bearing or interactive element whose right edge is past the screen's right edge while
 *                            nothing but the page (the document, <main>, a full-screen scroller) would scroll it into view;
 *   3. textOverlaps        — two visible text runs whose LINE BOXES intersect by more than a few pixels (decorations — an
 *                            absolute/fixed element that is aria-hidden or takes no pointer events — and text a full-width bar
 *                            scrolls over, are excluded);
 *   4. occluded            — a control or a text whose centre, on the first screen, is covered by a FLOATING layer (a fixed or
 *                            sticky element narrower than half the screen, e.g. a launcher) or, inside a fixed bar, by another
 *                            fixed layer (the launcher on the bottom nav's "More");
 * plus the truncated texts themselves (`ellipsisTexts`, which the old `ellipsis` only counted) and the page-level scrollers
 * that scroll SIDEWAYS (`innerHorizontalScroll` — the shell's <main> included).
 *
 * TWO HALVES, so the geometry is testable without a browser:
 *   · collectLayout(opts) runs IN THE PAGE (self-contained: no import, no closure) and returns a JSON snapshot of boxes,
 *     line boxes, clip rects, layers and centre-point hits. capture.ts hands it to page.evaluate through
 *     layoutAuditExpression(), which also defines the `__name` identity tsx's keepNames injects.
 *   · analyzeLayout(snapshot) is PURE (node): it decides what is a finding. scripts/preview-harness-guard.ts P11 drives it
 *     with specimens — each detector's positive control and the exclusions that keep it from accusing deliberate design.
 *
 * BLIND SPOTS (published with the numbers): SVG text (charts) is not read; occlusion is sampled at one point (the centre) on
 * the first screen only, before the capture grows the viewport; a canvas or an image is not text; a node cap (default 6,000
 * elements) is reported when hit.
 */

export interface LayoutRect { l: number; t: number; r: number; b: number }

export interface LayoutNode {
  sel: string
  /** the element's OWN text (its text-node children), whitespace-collapsed, ≤ 80 chars; "" for a control with none */
  text: string
  rect: LayoutRect
  /** the own text's line boxes, already cut to every clip that hides them (own overflow, ancestors, element scrollers) */
  textRects: LayoutRect[]
  interactive: boolean
  textBearing: boolean
  /** absolute/fixed AND (aria-hidden or pointer-events: none) — a decoration, never an overlap */
  decoration: boolean
  /** index into snapshot.layers of the nearest fixed/sticky ancestor-or-self; null when in the page's flow */
  layer: number | null
  /** the intersection of every overflow hidden/clip ancestor below the nearest scroller (per axis); null when none */
  clip: LayoutRect | null
  clipBy: string | null
  /** a clipping box on the way truncates with an ellipsis or a line clamp — deliberate truncation, listed in ellipsisTexts */
  clipEllipsis: boolean
  /** the nearest ancestor that scrolls sideways: the page (document, <main>, a full-screen scroller), an element, or none */
  xScroller: "page" | "element" | "none"
}

export interface LayoutSnapshot {
  viewport: { width: number; height: number }
  nodes: LayoutNode[]
  layers: Array<{ sel: string; width: number }>
  /** scrollers (and the document) whose content is wider than their box */
  scrollers: Array<{ sel: string; scrollWidth: number; clientWidth: number; page: boolean }>
  ellipsisTexts: Array<{ sel: string; text: string }>
  /** centre-point samples on the first screen whose top element belongs to another layer */
  hits: Array<{ node: number; by: number }>
  nodeCapHit: boolean
}

export interface LayoutFindings {
  clippedByAncestor: Array<{ sel: string; text: string; by: string; px: number }>
  pastViewportRight: Array<{ sel: string; text: string; right: number }>
  textOverlaps: Array<{ a: string; aText: string; b: string; bText: string; w: number; h: number }>
  occluded: Array<{ sel: string; text: string; by: string }>
  ellipsisTexts: Array<{ sel: string; text: string }>
  innerHorizontalScroll: Array<{ sel: string; scrollWidth: number; clientWidth: number }>
  counts: { nodes: number; nodeCapHit: boolean; clippedByAncestor: number; pastViewportRight: number; textOverlaps: number; occluded: number; ellipsisTexts: number; innerHorizontalScroll: number }
}

/**
 * IN-PAGE collector. Self-contained on purpose (it is serialized into the page): every helper is declared inside.
 */
export function collectLayout(opts: { maxNodes?: number } = {}): LayoutSnapshot {
  const maxNodes = opts.maxNodes ?? 6000
  const vw = window.innerWidth
  const vh = window.innerHeight
  const FAR = 1e9
  const round = (n: number) => Math.round(n)
  const R = (r: DOMRect | { left: number; top: number; right: number; bottom: number }): LayoutRect => ({ l: round(r.left), t: round(r.top), r: round(r.right), b: round(r.bottom) })
  const describe = (el: Element) => {
    const id = (el as HTMLElement).id ? `#${(el as HTMLElement).id}` : ""
    const cls = typeof (el as HTMLElement).className === "string" && (el as HTMLElement).className.trim() ? "." + (el as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join(".") : ""
    const aria = el.getAttribute("aria-label") ? `[aria-label="${String(el.getAttribute("aria-label")).slice(0, 30)}"]` : ""
    return `${el.tagName.toLowerCase()}${id}${cls}${aria}`.slice(0, 100)
  }
  const styleOf = new Map<Element, CSSStyleDeclaration>()
  const cs = (el: Element) => { let s = styleOf.get(el); if (!s) { s = getComputedStyle(el); styleOf.set(el, s) } return s }
  const hides = (v: string) => v === "hidden" || v === "clip"
  const scrolls = (v: string) => v === "auto" || v === "scroll"
  const isPageScroller = (el: Element) => {
    if (el === document.documentElement || el === document.body || el.tagName === "MAIN") return true
    const he = el as HTMLElement
    return he.clientWidth >= vw * 0.6 && he.clientHeight >= vh * 0.6
  }
  const hiddenMemo = new Map<Element, boolean>()
  /** visually hidden: the sr-only pattern (clip rect 0 / a 1px box that clips), aria-hidden, or not rendered */
  const visuallyHidden = (el: Element | null): boolean => {
    if (!el || el === document.body || el === document.documentElement) return false
    const m = hiddenMemo.get(el)
    if (m !== undefined) return m
    const s = cs(el)
    const r = el.getBoundingClientRect()
    let v = s.display === "none" || s.visibility === "hidden" || s.visibility === "collapse" || Number(s.opacity) === 0
      || el.getAttribute("aria-hidden") === "true"
      || s.clip === "rect(0px, 0px, 0px, 0px)" || /inset\(50%\)/.test(s.clipPath)
      || ((r.width <= 1 || r.height <= 1) && (hides(s.overflowX) || hides(s.overflowY)))
    if (!v) v = visuallyHidden(el.parentElement)
    hiddenMemo.set(el, v)
    return v
  }
  const INTERACTIVE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"])'
  const ownText = (el: Element) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").replace(/\s+/g, " ").trim()
  const layers: Array<{ sel: string; width: number }> = []
  const layerIndex = new Map<Element, number>()
  const layerOf = (el: Element): number | null => {
    for (let p: Element | null = el; p && p !== document.documentElement; p = p.parentElement) {
      const pos = cs(p).position
      if (pos === "fixed" || pos === "sticky") {
        let i = layerIndex.get(p)
        if (i === undefined) { i = layers.length; layers.push({ sel: describe(p), width: round(p.getBoundingClientRect().width) }); layerIndex.set(p, i) }
        return i
      }
    }
    return null
  }
  const intersect = (a: LayoutRect, b: LayoutRect): LayoutRect | null => {
    const l = Math.max(a.l, b.l), t = Math.max(a.t, b.t), r = Math.min(a.r, b.r), bt = Math.min(a.b, b.b)
    return r > l && bt > t ? { l, t, r, b: bt } : null
  }
  const paddingBox = (el: Element): LayoutRect => {
    const he = el as HTMLElement
    const r = el.getBoundingClientRect()
    const l = r.left + (he.clientLeft || 0), t = r.top + (he.clientTop || 0)
    return { l: round(l), t: round(t), r: round(l + (he.clientWidth || r.width)), b: round(t + (he.clientHeight || r.height)) }
  }

  const nodes: LayoutNode[] = []
  const nodeEls: Element[] = []
  const ellipsisTexts: Array<{ sel: string; text: string }> = []
  let nodeCapHit = false
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    if (el instanceof SVGElement || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR)$/.test(el.tagName)) continue
    if (visuallyHidden(el)) continue
    const box = el.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) continue
    const s = cs(el)
    const he = el as HTMLElement
    // deliberate truncation, listed by its full text (the old manifest only counted it)
    const clamp = s.webkitLineClamp && s.webkitLineClamp !== "none"
    if ((s.textOverflow === "ellipsis" && he.scrollWidth > he.clientWidth + 1) || (clamp && he.scrollHeight > he.clientHeight + 1)) {
      const full = (el.textContent ?? "").replace(/\s+/g, " ").trim()
      if (full) ellipsisTexts.push({ sel: describe(el), text: full.slice(0, 80) })
    }
    const text = ownText(el)
    const interactive = el.matches(INTERACTIVE)
    if (!text && !interactive) continue
    if (nodes.length >= maxNodes) { nodeCapHit = true; break }
    // clips: per axis, every overflow hidden/clip ancestor up to the nearest scroller on that axis (the defect clip), and the
    // visual clip for line boxes (the same, plus element scrollers' boxes — but never a page scroller's, so text below the
    // fold still counts)
    let clip: LayoutRect = { l: -FAR, t: -FAR, r: FAR, b: FAR }
    let visual: LayoutRect = { l: -FAR, t: -FAR, r: FAR, b: FAR }
    let clipBy: string | null = null
    // only an ANCESTOR's truncation excuses a cut (an inline child of a `truncate` box); the element's own truncation is
    // listed in ellipsisTexts and never excuses an ancestor cutting the element itself
    let clipEllipsis = false
    let xScroller: LayoutNode["xScroller"] = "none"
    let stopX = false, stopY = false
    const selfPos = s.position
    if (hides(s.overflowX) || hides(s.overflowY)) {
      const pb = paddingBox(el)
      visual = { l: hides(s.overflowX) ? pb.l : visual.l, r: hides(s.overflowX) ? pb.r : visual.r, t: hides(s.overflowY) ? pb.t : visual.t, b: hides(s.overflowY) ? pb.b : visual.b }
    }
    let skipUntilPositioned = selfPos === "absolute"
    let escapedAll = selfPos === "fixed"
    for (let p: Element | null = el.parentElement; p && !escapedAll && p !== document.documentElement; p = p.parentElement) {
      const ps = cs(p)
      const positioned = ps.position !== "static" || ps.transform !== "none"
      if (skipUntilPositioned) { if (!positioned) continue; skipUntilPositioned = false }
      const pb = paddingBox(p)
      if (!stopX) {
        if (scrolls(ps.overflowX)) {
          stopX = true
          const page = isPageScroller(p)
          xScroller = page ? "page" : "element"
          if (!page) visual = { ...visual, l: Math.max(visual.l, pb.l), r: Math.min(visual.r, pb.r) }
        } else if (hides(ps.overflowX)) {
          clip = { ...clip, l: Math.max(clip.l, pb.l), r: Math.min(clip.r, pb.r) }
          visual = { ...visual, l: Math.max(visual.l, pb.l), r: Math.min(visual.r, pb.r) }
          clipBy = clipBy ?? describe(p)
          if (ps.textOverflow === "ellipsis" || (ps.webkitLineClamp && ps.webkitLineClamp !== "none")) clipEllipsis = true
        }
      }
      if (!stopY) {
        if (scrolls(ps.overflowY)) {
          stopY = true
          if (!isPageScroller(p)) visual = { ...visual, t: Math.max(visual.t, pb.t), b: Math.min(visual.b, pb.b) }
        } else if (hides(ps.overflowY)) {
          clip = { ...clip, t: Math.max(clip.t, pb.t), b: Math.min(clip.b, pb.b) }
          visual = { ...visual, t: Math.max(visual.t, pb.t), b: Math.min(visual.b, pb.b) }
          clipBy = clipBy ?? describe(p)
          if (ps.webkitLineClamp && ps.webkitLineClamp !== "none") clipEllipsis = true
        }
      }
      if (ps.position === "fixed") escapedAll = true
      else if (ps.position === "absolute") skipUntilPositioned = true
    }
    const textRects: LayoutRect[] = []
    if (text) {
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType !== 3 || !(n.textContent ?? "").trim()) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const tr of Array.from(range.getClientRects())) {
          if (tr.width < 1 || tr.height < 1) continue
          const cut = intersect(R(tr), visual)
          if (cut) textRects.push(cut)
          if (textRects.length >= 8) break
        }
        if (textRects.length >= 8) break
      }
    }
    const hasClip = clip.l > -FAR || clip.r < FAR || clip.t > -FAR || clip.b < FAR
    nodes.push({
      sel: describe(el), text: (text || (el.getAttribute("aria-label") ?? (el.textContent ?? "").replace(/\s+/g, " ").trim())).slice(0, 80),
      rect: R(box), textRects, interactive, textBearing: !!text,
      decoration: (selfPos === "absolute" || selfPos === "fixed") && (el.closest("[aria-hidden='true']") !== null || s.pointerEvents === "none"),
      layer: layerOf(el), clip: hasClip ? clip : null, clipBy: hasClip ? clipBy : null, clipEllipsis, xScroller,
    })
    nodeEls.push(el)
  }
  // occlusion: on the first screen, the top element at each node's centre
  const hits: Array<{ node: number; by: number }> = []
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i], el = nodeEls[i]
    const cx = (n.rect.l + n.rect.r) / 2, cy = (n.rect.t + n.rect.b) / 2
    if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) continue
    const top = document.elementFromPoint(cx, cy)
    if (!top || top === el || el.contains(top) || top.contains(el)) continue
    const by = layerOf(top)
    if (by === null || by === n.layer) continue
    hits.push({ node: i, by })
  }
  // scrollers that scroll sideways (the document included)
  const scrollers: LayoutSnapshot["scrollers"] = []
  const doc = document.documentElement
  if (doc.scrollWidth > doc.clientWidth + 1) scrollers.push({ sel: "html", scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, page: true })
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    if (el instanceof SVGElement) continue
    const s = cs(el)
    if (!scrolls(s.overflowX)) continue
    const he = el as HTMLElement
    if (he.scrollWidth > he.clientWidth + 1 && he.clientWidth > 0) scrollers.push({ sel: describe(el), scrollWidth: he.scrollWidth, clientWidth: he.clientWidth, page: isPageScroller(el) })
    if (scrollers.length >= 40) break
  }
  return { viewport: { width: vw, height: vh }, nodes, layers, scrollers, ellipsisTexts: ellipsisTexts.slice(0, 60), hits, nodeCapHit }
}

/**
 * The string capture.ts hands to page.evaluate: the collector's own source, run with an identity `__name` (tsx's keepNames
 * wraps every named function in `__name(...)`, which does not exist in the page).
 */
export function layoutAuditExpression(opts: { maxNodes?: number } = {}): string {
  return `(() => { const __name = (f) => f; return (${collectLayout.toString()})(${JSON.stringify(opts)}) })()`
}

/** PURE. Decide the findings from a snapshot. `tol` is the pixel slack; `cap` bounds each list (the counts stay exact). */
export function analyzeLayout(snap: LayoutSnapshot, opts: { tol?: number; cap?: number } = {}): LayoutFindings {
  const tol = opts.tol ?? 4
  const cap = opts.cap ?? 25
  const vw = snap.viewport.width
  const wideLayer = (i: number | null) => i !== null && (snap.layers[i]?.width ?? 0) >= vw * 0.5

  // 1 — cut by an ancestor that clips
  const clippedAll: LayoutFindings["clippedByAncestor"] = []
  for (const n of snap.nodes) {
    if (!n.clip || n.clipEllipsis || n.decoration) continue
    const c = n.clip, r = n.rect
    if (r.r <= c.l || r.l >= c.r || r.b <= c.t || r.t >= c.b) continue // wholly outside: hidden on purpose (collapsed, off-canvas)
    const px = Math.max(c.l - r.l, r.r - c.r, c.t - r.t, r.b - c.b, 0)
    if (px > tol) clippedAll.push({ sel: n.sel, text: n.text, by: n.clipBy ?? "?", px: Math.round(px) })
  }

  // 2 — past the screen's right edge, where only the page would scroll it into view
  const pastAll: LayoutFindings["pastViewportRight"] = []
  for (const n of snap.nodes) {
    if (n.decoration || n.xScroller === "element") continue
    if (n.rect.r <= vw + 2 || n.rect.l >= vw) continue // inside, or wholly off-screen (an off-canvas drawer)
    if (n.clip && n.clip.r <= vw + 2) continue // an ancestor cuts it at or before the edge — detector 1's finding
    pastAll.push({ sel: n.sel, text: n.text, right: n.rect.r })
  }

  // 3 — overlapping text runs (sweep by top edge)
  const runs: Array<{ owner: number; r: { l: number; t: number; r: number; b: number } }> = []
  snap.nodes.forEach((n, owner) => { if (n.textBearing && !n.decoration) for (const r of n.textRects) runs.push({ owner, r }) })
  runs.sort((a, b) => a.r.t - b.r.t)
  const overlapAll: LayoutFindings["textOverlaps"] = []
  const seen = new Set<string>()
  for (let i = 0; i < runs.length; i++) {
    const A = runs[i]
    for (let j = i + 1; j < runs.length && runs[j].r.t < A.r.b; j++) {
      const B = runs[j]
      if (A.owner === B.owner) continue
      const key = A.owner < B.owner ? `${A.owner}:${B.owner}` : `${B.owner}:${A.owner}`
      if (seen.has(key)) continue
      const w = Math.min(A.r.r, B.r.r) - Math.max(A.r.l, B.r.l)
      const h = Math.min(A.r.b, B.r.b) - Math.max(A.r.t, B.r.t)
      const minH = Math.min(A.r.b - A.r.t, B.r.b - B.r.t)
      if (w <= tol - 1 || h <= Math.max(tol - 1, minH * 0.3)) continue
      const a = snap.nodes[A.owner], b = snap.nodes[B.owner]
      // a full-width bar (the header, the bottom nav) scrolls over the page's text by design
      if (a.layer !== b.layer && ((a.layer === null && wideLayer(b.layer)) || (b.layer === null && wideLayer(a.layer)))) continue
      seen.add(key)
      overlapAll.push({ a: a.sel, aText: a.text, b: b.sel, bText: b.text, w: Math.round(w), h: Math.round(h) })
    }
  }

  // 4 — covered by a floating layer
  const occludedAll: LayoutFindings["occluded"] = []
  for (const hit of snap.hits) {
    const n = snap.nodes[hit.node]
    if (!n || n.decoration) continue
    const narrow = !wideLayer(hit.by)
    if (n.layer !== null || narrow) occludedAll.push({ sel: n.sel, text: n.text, by: snap.layers[hit.by]?.sel ?? "?" })
  }

  const innerAll = snap.scrollers.filter((s) => s.page).map(({ sel, scrollWidth, clientWidth }) => ({ sel, scrollWidth, clientWidth }))
  return {
    clippedByAncestor: clippedAll.slice(0, cap),
    pastViewportRight: pastAll.slice(0, cap),
    textOverlaps: overlapAll.slice(0, cap),
    occluded: occludedAll.slice(0, cap),
    ellipsisTexts: snap.ellipsisTexts.slice(0, cap),
    innerHorizontalScroll: innerAll.slice(0, cap),
    counts: {
      nodes: snap.nodes.length, nodeCapHit: snap.nodeCapHit,
      clippedByAncestor: clippedAll.length, pastViewportRight: pastAll.length, textOverlaps: overlapAll.length,
      occluded: occludedAll.length, ellipsisTexts: snap.ellipsisTexts.length, innerHorizontalScroll: innerAll.length,
    },
  }
}

/**
 * The capture's height verdict (pure): Chromium shoots at most ~16k device pixels in one dimension, so a page taller than the
 * cap is cut. The manifest records the content height beside what was captured — "truncated at N px", never silent.
 */
export function captureHeightVerdict(contentPx: number, capturedPx: number): { contentPx: number; capturedPx: number; truncatedAtPx: number | null } {
  return { contentPx, capturedPx, truncatedAtPx: contentPx > capturedPx + 1 ? capturedPx : null }
}
