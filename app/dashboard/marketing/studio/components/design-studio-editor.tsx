"use client"

// THE DESIGN STUDIO EDITOR (wave 159, lane 159S — OC-29, G159-11). A first-party, Canva-like editor for every marketing piece:
// pages → ordered layers (text, data field, photo, shape, QR code, and the locked compliance imprint). Loaded ONLY by dynamic
// import from its one mount point (content-command-center.tsx). It reads and writes ONLY through the session doors in
// app/actions/marketing-studio.ts (loadDesignStudioAction … exportDesignAction); the server re-checks every rule, so nothing
// here is trusted — the checks shown live are a preview of the server's.
//
// The page is drawn by the SAME SVG builder the PNG export rasterises (lib/design-studio/design-document.ts pageSvg), so what you
// see is what exports. Every control on this screen works; a control that is not built is not shown.
//
// ROUND Z (lane ZS) — THE PROFESSIONAL EDITOR. A dark creative workspace (platform tokens: midnight surround, ink panels,
// champagne accents) around the tenant's own page: a tool rail and panels on the left (add, layers, photos, data, brand), the
// canvas with direct manipulation (click / shift-click / marquee selection, drag with snapping to the page, its margins and centre
// and every other layer, VISIBLE guides and equal-spacing hints, eight resize handles with aspect lock, a rotate handle), a floating
// context toolbar, inline rich-text editing on the canvas (per-run bold, italic, size, colour, letter-spacing), and an inspector
// (Design / Arrange / Effects) on the right. Every gesture is one of design-document.ts's pure operations — the same functions the
// lane's guard drives — and one undo step (a drag coalesces). A save refused because another tab saved first opens a MERGE dialog
// (merge, keep mine, reload theirs; never a silent overwrite); named versions can be listed, compared and restored. Below 1024 px
// the studio becomes a read / review view (read every page, check it, export it, send it for approval).

import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  loadDesignStudioAction, createDesignAction, readDesignAction, saveDesignAction, saveDesignVersionAction, readDesignVersionAction,
  requestDesignApprovalAction, saveDesignAsTemplateAction, placeDesignQrAction, exportDesignAction, restoreDesignVersionAction,
} from "@/app/actions/marketing-studio"
import {
  DESIGN_SIZES, DESIGN_TEMPLATES, DESIGN_FIELDS, DESIGN_SOURCED_FIELDS, DESIGN_ICONS, DESIGN_ARTIFACT_TYPES, BRAND_COLOR_TOKENS, COLOR_TOKEN_LABEL, DESIGN_LIMITS,
  DESIGN_BLEND_MODES, BLEND_LABEL, IMAGE_MASKS, MASK_LABEL, SHAPE_LABEL, DESIGN_FACES, FACE_LABEL,
  pageSvg, mapLayer, reorderLayer, removeLayer, snapBox, alignToPage, applyBrandKit, newLayer, validateDesignStructure, isDesignColor, designFolds, printQaPanelHtml, printQaBlockerCount, printQaBlockerList, resolveColor, resolveField, faceFamily,
  textFit, fitTextToBox, styleTextRange, retextRuns, textRunsOf, layerBounds, boundsOf, resizeBox, rotateByPointer, expandToGroups, groupLayers,
  ungroupLayers, renameLayer, moveLayersTo, moveLayers, nudgeLayers, transformLayers, rotateLayers, setRotation, alignLayers, distributeLayers,
  duplicateLayers, toggleLayerFlag, historyInit, historyPush, historyUndo, historyRedo, mergeDesignDocuments, diffDesignDocuments,
  type DesignDocument, type DesignLayer, type DesignBrand, type DesignListingFacts, type DesignBoundFacts, type DesignColor, type DesignFieldKey, type DesignIcon,
  type DesignHistory, type SnapGuide, type SpacingHint, type ResizeHandle, type DesignGradient, type DesignMask, type DesignBlend, type MergeConflict,
  type AlignHow, type NewLayerKind,
  // round QZ (lane QT): the gallery in the app — one link, one reader, the purposes and the finished thumbnail
  DESIGN_GALLERY_PURPOSES, designGalleryOrder, designGalleryThumbnail, readDesignGalleryRequest, type DesignGalleryPurpose,
  // round QZ (lane FD): the sample photographs' files, made into data URIs in the browser so a preview never claims an undrawn photo
  DESIGN_GALLERY_SAMPLE,
} from "@/lib/design-studio/design-document"
import { Button } from "@/components/ui/button"
import {
  Loader2, Undo2, Redo2, X, Download, Type, Image as ImageIcon, Square, Circle, QrCode, Database, Trash2, ChevronUp, ChevronDown,
  ChevronsUp, ChevronsDown, Lock, LockOpen, Plus, Copy, Send, Palette, History, LayoutTemplate, AlignLeft, AlignCenter, AlignRight, Waves, Star,
  Eye, EyeOff, Layers, Group, Ungroup, Keyboard, ZoomIn, ZoomOut, Maximize, Triangle, Hexagon, Minus, Frame, GitMerge, Check, TriangleAlert,
  Bold, Italic, Sparkles, Images, GripVertical, ChevronRight, Folder, Clock, ShieldCheck, AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, ChartColumn,
  Link2, RefreshCw, Smartphone, BadgeCheck, Scan, CaseUpper, Diamond, Info,
} from "lucide-react"

type MediaItem = { table: "marketing_assets" | "listing_media"; id: string; label: string; url: string; thumbUrl: string | null; rights: { basis: string; holder: string; credit?: string | null; licenseRef?: string | null }; listingId: string | null }
type Studio = { brand: DesignBrand; context?: { listing: DesignListingFacts | null }
  /** round QZ (lane FD): the seat's listings (the one scoped read), the one the gallery suggests, and a refused read stated */
  listings?: DesignListingFacts[]; suggestedListingId?: string | null; listingsError?: string | null; templates: Array<{ id: string; label: string; description: string; artifactType: string; size: string; origin: string; author: string }>; tenantTemplates: Array<{ id: string; label: string; artifactType: string; shared: boolean; doc: DesignDocument }>; designs: Array<{ id: string; title: string; artifactType: string; revision: number; updatedAt: string | null; approval: string }> }
type VersionRow = { n: number; name: string; at: string; revision: number; auto?: boolean; byYou?: boolean }
type Opened = {
  id: string; revision: number; savedAt: string | null; versions: VersionRow[]; exports: Array<{ format: string; revision: number; sha256: string; at: string; byteSize: number }>
  approval: string; brand: DesignBrand; media: MediaItem[]; listings: DesignListingFacts[]; issues: Array<{ id: string; label: string }>
  /** ZT2: the bound listing's market reading and recent sales as the export reads them (null = nothing bound reads them). */
  preview: { listingId: string; market: DesignBoundFacts["market"]; cma: DesignBoundFacts["cma"]; marketSeries?: DesignBoundFacts["marketSeries"] } | null
  restoredFrom: { n: number; name: string; revision: number; at: string; byYou: boolean } | null
  lastMerge: { mode: "merge" | "keep_mine"; revision: number; theirsRevision: number; conflicts: number; at: string; byYou: boolean } | null
}
type SaveState = "saved" | "unsaved" | "saving" | "refused" | "conflict"
/** The server's saved design a conflict refusal carries (design-store.ts DesignConflictCurrent, restated here so this client
 *  module imports nothing from the server store). */
type ConflictCurrent = { revision: number; doc: DesignDocument; savedAt: string | null; savedByYou: boolean }
/** `restore` is set when the refused write was a version RESTORE (a restore is not a merge: it has no edit of this tab's to combine). */
/** `restore.at` is when that version was named, and `restore.doc` its saved page once read (round QZ, lane FD: the dialog previews
 *  what the restore would bring back beside the latest save). */
type ConflictState = { current: ConflictCurrent | null; base: DesignDocument | null; startedFrom: number; choices: Record<string, "mine" | "theirs">; message: string; restore?: { n: number; name: string; at?: string | null; doc?: DesignDocument | null } | null }
type ConflictChoice = "reload" | "keep_mine" | "merge" | "latest" | "latest_then_restore"
type Box = { x: number; y: number; w: number; h: number }
type Pt = { x: number; y: number }
type TextL = Extract<DesignLayer, { kind: "text" }>
type FieldL = Extract<DesignLayer, { kind: "field" }>
type ShapeL = Extract<DesignLayer, { kind: "shape" }>
type Panel = "add" | "layers" | "photos" | "data" | "brand"
type Gesture =
  | { kind: "move"; ids: string[]; start: Pt; before: DesignDocument; bounds: Box; key: string; moved: boolean }
  | { kind: "resize"; ids: string[]; handle: ResizeHandle; before: DesignDocument; box: Box; rotation: number; single: boolean; key: string }
  | { kind: "rotate"; ids: string[]; before: DesignDocument; center: Pt; from: Pt; startRotation: number; single: boolean; key: string }
  | { kind: "marquee"; start: Pt; additive: boolean; base: string[] }
type TextStyle = { bold?: boolean; italic?: boolean; size?: number; color?: DesignColor; tracking?: number }

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
const APPROVAL_LABEL: Record<string, string> = { draft: "Draft", awaiting_approval: "Awaiting approval", approved: "Approved", rejected: "Changes requested", reopened: "Edited after approval — re-approval needed" }
const KIND_LABEL: Record<DesignLayer["kind"], string> = { text: "Text", field: "Data field", image: "Image", shape: "Shape", qr: "QR code", imprint: "Compliance imprint" }
const AUTOSAVE_MS = 1500
/** The one print face, loaded for the canvas so the screen draws the same glyphs the PDF embeds (public/fonts/inter, SIL OFL). */
// ZT2: the display serif beside Inter — the SAME committed file the PDF embeds (artifact-pdf DISPLAY_FONT_PATH), so the canvas shows
// the face that prints
const INTER_FACE = `@font-face{font-family:"Inter";src:url("/fonts/inter/inter-latin-wght-normal.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}@font-face{font-family:"Newsreader";src:url("/fonts/newsreader/newsreader-latin-wght-normal.woff2") format("woff2");font-weight:200 800;font-style:normal;font-display:swap}[data-ds-page] svg{text-rendering:geometricPrecision}`
// geometricPrecision: at a small zoom the browser otherwise rounds each glyph's advance to whole pixels, so a run of words drifts
// wider than the layout measured and swallows the space before the next styled run — the export rasteriser never does
const STAGE_PAD = 72
const HANDLES: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]
const HANDLE_POS: Record<ResizeHandle, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] }
const CURSORS = ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"]
const handleCursor = (h: ResizeHandle, rot: number) => { const base: Record<ResizeHandle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }; const a = (((base[h] + rot) % 180) + 180) % 180; return CURSORS[Math.round(a / 45) % 4] }
const GRADIENT_PRESETS: Array<{ label: string; g: DesignGradient }> = [
  { label: "Brand scrim", g: { type: "linear", angle: 90, stops: [{ at: 0, color: "brand:primary", opacity: 0 }, { at: 1, color: "brand:primary", opacity: 0.92 }] } },
  { label: "Primary to accent", g: { type: "linear", angle: 35, stops: [{ at: 0, color: "brand:primary" }, { at: 1, color: "brand:accent" }] } },
  { label: "Accent glow", g: { type: "radial", cx: 0.5, cy: 0.45, r: 1, stops: [{ at: 0, color: "brand:accent", opacity: 0.85 }, { at: 1, color: "brand:accent", opacity: 0 }] } },
  { label: "Secondary wash", g: { type: "linear", angle: 0, stops: [{ at: 0, color: "brand:secondary" }, { at: 1, color: "white" }] } },
]
const SHORTCUTS: Array<[string, Array<[string, string[]]>]> = [
  ["Edit", [["Undo", ["Ctrl", "Z"]], ["Redo", ["Ctrl", "Shift", "Z"]], ["Save now", ["Ctrl", "S"]], ["Duplicate", ["Ctrl", "D"]], ["Delete", ["Del"]], ["Edit the words on the page", ["Enter"]], ["Bold / italic while editing", ["Ctrl", "B / I"]], ["Stop editing, deselect", ["Esc"]]]],
  ["Arrange", [["Select the top layer", ["Enter"]], ["Next layer (Shift: previous)", ["Tab"]], ["Select all", ["Ctrl", "A"]], ["Choose several", ["Shift", "click"]], ["Group", ["Ctrl", "G"]], ["Ungroup", ["Ctrl", "Shift", "G"]], ["Lock / unlock", ["Ctrl", "L"]], ["Hide / show", ["Ctrl", "Shift", "H"]], ["Forward / backward", ["Ctrl", "] / ["]], ["To front / to back", ["Ctrl", "Shift", "] / ["]]]],
  ["Move and size", [["Nudge 1 pt (Shift: 10)", ["Arrows"]], ["Resize 1 pt (Shift: 10)", ["Alt", "Arrows"]], ["Keep proportions", ["Shift", "drag"]], ["Resize from the center", ["Alt", "drag"]], ["Turn in 15° steps", ["Shift", "rotate"]], ["Move without snapping", ["Ctrl", "drag"]], ["Zoom in / out / fit", ["+", "−", "0"]], ["This list", ["?"]]]],
]

function downloadBase64(base64: string, mime: string, fileName: string) {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
  const a = document.createElement("a")
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "unknown")
const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "unknown")
/** PURE — how long ago, to the second while it is recent (round QZ, lane FR-B: the restore dialog stamped both saves "8:54 AM", in two
 *  formats, so the time could not say which was newer — reviewer S2). Older than a day falls back to the date and time. */
function ago(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "at an unknown time"
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return "at an unknown time"
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return s <= 1 ? "just now" : `${s} seconds ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} h ${m % 60} min ago`
  return when(iso)
}
/** PURE — the Layers list's names, each one TELLING ITS LAYER APART (round QZ, lane FR-B: the tri-fold listed "Accent rule" twice and
 *  "Section label" twice with nothing to say which was which — reviewer S2). A name used once is shown as it is; a repeated text
 *  layer adds its own words, any other repeated layer its place in the list ("Accent rule 2 of 2"). The stored name never changes. */
function layerListNames(layers: ReadonlyArray<Pick<DesignLayer, "id" | "name" | "kind"> & { text?: unknown }>): Map<string, string> {
  const count = new Map<string, number>()
  for (const l of layers) count.set(l.name, (count.get(l.name) ?? 0) + 1)
  const seen = new Map<string, number>()
  const out = new Map<string, string>()
  for (const l of layers) {
    const n = count.get(l.name) ?? 0
    if (n < 2) { out.set(l.id, l.name); continue }
    const k = (seen.get(l.name) ?? 0) + 1
    seen.set(l.name, k)
    const words = l.kind === "text" && typeof l.text === "string" ? l.text.replace(/\s+/g, " ").trim() : ""
    out.set(l.id, words ? `${l.name} · “${words.length > 28 ? `${words.slice(0, 27)}…` : words}”` : `${l.name} ${k} of ${n}`)
  }
  // two text layers with the same words still need telling apart
  const shown = new Map<string, number>()
  for (const v of out.values()) shown.set(v, (shown.get(v) ?? 0) + 1)
  const again = new Map<string, number>()
  for (const [id, v] of out) if ((shown.get(v) ?? 0) > 1) { const k = (again.get(v) ?? 0) + 1; again.set(v, k); out.set(id, `${v} (${k} of ${shown.get(v)})`) }
  return out
}
/** PURE — one side of a merge choice in words a person can compare (round QZ, lane FR-B: the row "its background · Yours | Theirs"
 *  showed neither value — reviewer S2): a color by its brand label or its hex, a number, short words; null when it cannot be said. */
function conflictSideWords(v: unknown): string | null {
  if (typeof v === "string" && isDesignColor(v)) return Object.prototype.hasOwnProperty.call(COLOR_TOKEN_LABEL, v) ? COLOR_TOKEN_LABEL[v as keyof typeof COLOR_TOKEN_LABEL] : v.toUpperCase()
  if (typeof v === "number" && Number.isFinite(v)) return String(Math.round(v * 10) / 10)
  if (typeof v === "boolean") return v ? "yes" : "no"
  if (typeof v === "string" && v.trim()) { const t = v.replace(/\s+/g, " ").trim(); return `“${t.length > 24 ? `${t.slice(0, 23)}…` : t}”` }
  return null
}
/** Several SVGs share one HTML document: give each one's clip and gradient ids their own prefix so no SVG paints with another's. */
const scopeIds = (svg: string, prefix: string) => svg.replace(/ id="([^"]+)"/g, ` id="${prefix}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` }
function gradientCss(g: DesignGradient, brand: DesignBrand): string {
  const stops = [...g.stops].sort((a, b) => a.at - b.at).map((s) => `${rgba(resolveColor(s.color, brand) ?? "#000000", s.opacity ?? 1)} ${Math.round(s.at * 100)}%`).join(", ")
  return g.type === "radial" ? `radial-gradient(circle at ${Math.round((g.cx ?? 0.5) * 100)}% ${Math.round((g.cy ?? 0.5) * 100)}%, ${stops})` : `linear-gradient(${(g.angle ?? 0) + 90}deg, ${stops})`
}
const inside = (l: Box & { rotation?: number }, p: Pt, slack: number) => {
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2, t = (-(l.rotation ?? 0) * Math.PI) / 180
  const dx = p.x - cx, dy = p.y - cy
  const lx = dx * Math.cos(t) - dy * Math.sin(t), ly = dx * Math.sin(t) + dy * Math.cos(t)
  return Math.abs(lx) <= l.w / 2 + slack && Math.abs(ly) <= l.h / 2 + slack
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** The style a text layer's character at `at` carries (its run's override, else the layer's own). */
function styleAt(l: TextL, at: number): Required<TextStyle> {
  let pos = 0
  for (const r of textRunsOf(l)) {
    const len = String(r.text ?? "").length
    if (at < pos + len || pos + len === l.text.length) return { bold: r.bold ?? !!l.bold, italic: r.italic ?? !!l.italic, size: typeof r.size === "number" ? r.size : l.fontSize, color: r.color ?? l.color, tracking: r.tracking ?? l.tracking ?? 0 }
    pos += len
  }
  return { bold: !!l.bold, italic: !!l.italic, size: l.fontSize, color: l.color, tracking: l.tracking ?? 0 }
}
/** A text layer's runs as the inline editor's spans (the canvas hides the layer while it is edited in place). */
function runsHtml(l: TextL, brand: DesignBrand, scale: number): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return textRunsOf(l).map((r) => {
    const size = (typeof r.size === "number" ? r.size : l.fontSize) * scale
    const color = resolveColor(r.color ?? l.color, brand) ?? "#12223a"
    return `<span style="font-size:${size}px;color:${color};font-weight:${(r.bold ?? l.bold) ? 700 : 400};font-style:${(r.italic ?? l.italic) ? "italic" : "normal"};letter-spacing:${(r.tracking ?? l.tracking ?? 0) / 1000}em">${esc(String(r.text ?? ""))}</span>`
  }).join("")
}
// ── the conflict rules (PURE: the dialog previews and the save sends the SAME merge — test:wave159-zrc drives them) ─────────────
/** PURE — the three-way merge a conflict resolves to: base = the common ancestor this tab's edit started from, mine = this tab's
 *  edit (still unsaved), theirs = the newest save. A conflict the person has not chosen keeps theirs. */
function mergeForConflict(c: ConflictState, mine: DesignDocument): { doc: DesignDocument; conflicts: MergeConflict[]; choseMine: number } | null {
  if (!c.current) return null
  const choose = (x: MergeConflict) => c.choices[x.key] ?? "theirs"
  const m = mergeDesignDocuments(c.base ?? c.current.doc, mine, c.current.doc, choose)
  return { doc: m.doc, conflicts: m.conflicts, choseMine: m.conflicts.filter((x) => choose(x) === "mine").length }
}
/** PURE — the conflict left when a merge or keep-mine save is refused because ANOTHER save landed first. Only "theirs" moves to the
 *  newest save; the BASE stays the common ancestor (and startedFrom its revision). Nothing of this tab's edit was saved, so the
 *  previous "theirs" is not its ancestor: taken as the base (round Z review, finding C2), every change the other tab made in the
 *  first round read as one this tab had reverted, and the next merge silently dropped it. */
function conflictAfterRefusal(c: ConflictState, current: ConflictCurrent, message: string): ConflictState {
  return { ...c, current, message }
}
/** PURE — the conflict a version RESTORE meets when the design moved after this tab loaded it. It carries the version, and no base:
 *  there is nothing of this tab's to merge, only a version to put back on top of what is saved now. */
function restoreConflict(n: number, name: string, startedFrom: number, current: ConflictCurrent | null, message: string, at: string | null = null): ConflictState {
  return { current, base: null, startedFrom, choices: {}, message, restore: { n, name, at } }
}
/** PURE — the choices a conflict offers, in order (the last of several is the primary). A restore offers "load the latest" and "load
 *  the latest, then restore" — never merge or keep-mine, which would save this tab's PRE-restore copy over the other save and
 *  restore nothing (round Z review, finding C4). */
function conflictChoices(c: Pick<ConflictState, "current" | "restore">): ConflictChoice[] {
  if (c.restore) return ["latest", "latest_then_restore"]
  return c.current ? ["reload", "keep_mine", "merge"] : ["reload"]
}
const CHOICE_LABEL: Record<ConflictChoice, string> = { reload: "Reload other tab’s", keep_mine: "Keep this tab’s", merge: "Merge and save", latest: "Load the latest save", latest_then_restore: "Load latest, then restore" }
/** PURE — how the two sides of a save conflict are named (round QZ, lane WD). All the store says about the other save is whether THIS
 *  user made it (savedByYou): then it is their other tab; otherwise "a colleague" — it carries no name, so none is shown. */
function conflictSides(savedByYou: boolean): { mine: string; theirs: string; both: string } {
  return savedByYou ? { mine: "This tab’s", theirs: "Other tab’s", both: "changed in both tabs" } : { mine: "This tab’s", theirs: "Colleague’s", both: "changed by both you and your colleague" }
}
/** PURE — a choice's button words for who saved the other side (undefined = the other save could not be read). */
function conflictChoiceLabel(choice: ConflictChoice, savedByYou: boolean | undefined): string {
  if (choice !== "reload" || savedByYou === true) return CHOICE_LABEL[choice]
  return savedByYou === false ? "Reload colleague’s" : "Reload the saved design"
}
/** PURE — the two colors a "color changed from X to Y" compare line names, each with the value that paints its swatch (a brand
 *  token, or the hex itself); null for any other line, so a layer that happens to be called "Ink" gets no swatch. */
function conflictColorLine(line: string): { lead: string; from: { words: string; color: string | null }; to: { words: string; color: string | null } } | null {
  const m = /^(.*color changed from )(.+?) to (.+?)\.$/.exec(line)
  if (!m) return null
  const side = (words: string) => ({ words, color: BRAND_COLOR_TOKENS.find((t) => COLOR_TOKEN_LABEL[t] === words) ?? (/^#[0-9a-f]{3,8}$/i.test(words) ? words : null) })
  return { lead: m[1], from: side(m[2]), to: side(m[3]) }
}
/** A color as a person reads it: its swatch, then its brand name — a color with no brand name is a "custom color" and its code. */
function ColorValue({ color, words, brand }: { color: string | null; words: string; brand: DesignBrand | null }) {
  const paint = color && brand && isDesignColor(color) ? resolveColor(color, brand) : null
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {paint ? <span data-conflict-swatch aria-hidden className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-white/50" style={{ background: paint }} /> : null}
      {words.startsWith("#") ? `custom color ${words}` : words}
    </span>
  )
}
/** The ARIA radio-group keys — the pattern app/components/ui/radio-group.tsx gets from Radix, written here because this editor adds
 *  no module to the app's import graph: ONE tab stop per group (rovingStop: the checked option, else the first), and the arrow keys
 *  (and Home / End) move to AND choose the next option, wrapping at the ends. The key stops here, so an arrow on a control never also
 *  nudges the selected layer through the canvas's own keys (round Z review, finding C8). True when it handled the key. */
function radioKeyDown(e: ReactKeyboardEvent<HTMLElement>, i: number, n: number, choose: (j: number) => void): boolean {
  const j = n < 1 ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1
  if (j < 0) return false
  e.preventDefault(); e.stopPropagation()
  choose(j)
  e.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]')[j]?.focus()
  return true
}
const rovingStop = (checked: number, i: number) => (i === (checked < 0 ? 0 : checked) ? 0 : -1)
function caretOffsets(el: HTMLElement): { start: number; end: number } | null {
  const s = window.getSelection()
  if (!s || !s.rangeCount) return null
  const r = s.getRangeAt(0)
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null
  const pre = document.createRange()
  pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset)
  const start = pre.toString().length
  pre.setEnd(r.endContainer, r.endOffset)
  return { start, end: pre.toString().length }
}
function setCaret(el: HTMLElement, start: number, end: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let pos = 0, sNode: Node | null = null, sOff = 0, eNode: Node | null = null, eOff = 0
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0
    if (!sNode && start <= pos + len) { sNode = n; sOff = start - pos }
    if (!eNode && end <= pos + len) { eNode = n; eOff = end - pos; break }
    pos += len
  }
  if (!sNode || !eNode) return
  const r = document.createRange()
  r.setStart(sNode, sOff); r.setEnd(eNode, eOff)
  const s = window.getSelection()
  s?.removeAllRanges(); s?.addRange(r)
}

export default function DesignStudioEditor({ initialDesignId, initialGallery = null, onClose }: { initialDesignId?: string | null; initialGallery?: { purpose: string | null; listingId: string | null } | null; onClose: () => void }) {
  // round QZ (lane QT): the gallery link's purpose and listing, read by the gallery's one reader (a word outside the vocabulary
  // or a malformed id reads as none)
  const galleryRequest = useMemo(() => readDesignGalleryRequest(initialGallery), [initialGallery])
  const [purpose, setPurpose] = useState<DesignGalleryPurpose | null>(galleryRequest.purpose)
  const [studio, setStudio] = useState<Studio | null>(null)
  const [studioError, setStudioError] = useState<string | null>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [doc, setDoc] = useState<DesignDocument | null>(null)
  const [hist, setHist] = useState<DesignHistory>(() => historyInit())
  const [pageIndex, setPageIndex] = useState(0)
  const [sel, setSel] = useState<string[]>([])
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [serverErrors, setServerErrors] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [guides, setGuides] = useState<SnapGuide[]>([])
  const [gaps, setGaps] = useState<SpacingHint[]>([])
  const [marquee, setMarquee] = useState<Box | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [readout, setReadout] = useState<{ x: number; y: number; text: string } | null>(null)
  const [gesturing, setGesturing] = useState(false)
  const [panel, setPanel] = useState<Panel>("layers")
  const [tab, setTab] = useState<"design" | "arrange" | "effects">("design")
  const [zoom, setZoom] = useState<number | null>(null)
  const [viewport, setViewport] = useState({ w: 900, h: 700 })
  const [wide, setWide] = useState(true)
  const [conflict, setConflict] = useState<ConflictState | null>(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [compare, setCompare] = useState<{ n: number; name: string; doc: DesignDocument } | null>(null)
  const [cheat, setCheat] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [exportMenu, setExportMenu] = useState(false)
  const [aspectLock, setAspectLock] = useState(false)
  const [showSafe, setShowSafe] = useState(true)
  const [versionName, setVersionName] = useState("")
  const [templateName, setTemplateName] = useState("")
  /** round QZ (lane WD): which of the conflict dialog's three previews is enlarged (null = all three side by side). */
  const [enlarged, setEnlarged] = useState<number | null>(null)
  const [qrDest, setQrDest] = useState("")
  const [readAt, setReadAt] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<{ key: string; above: boolean } | null>(null)
  const [textRange, setTextRange] = useState<{ start: number; end: number } | null>(null)
  const [readPage, setReadPage] = useState(0)
  /** The canvas shows its focus ring only when it was reached from the keyboard — a click focuses it too, and a ring around the
   *  whole page on every click would read as a selection. */
  const [kbFocus, setKbFocus] = useState(false)

  const docRef = useRef<DesignDocument | null>(null)
  const histRef = useRef<DesignHistory>(hist)
  const revisionRef = useRef(0)
  const savedJsonRef = useRef("")
  /** What the server holds as of this tab's last load or save — the BASE a conflict's three-way merge starts from. */
  const baseDocRef = useRef<DesignDocument | null>(null)
  const savingRef = useRef<Promise<boolean> | null>(null)
  const conflictRef = useRef(false)
  const gestureRef = useRef<Gesture | null>(null)
  const gestureSeq = useRef(0)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const canvasBoxRef = useRef<HTMLDivElement | null>(null)
  const editRef = useRef<HTMLDivElement | null>(null)
  const rangeRef = useRef<{ start: number; end: number } | null>(null)
  const repaintRef = useRef<{ start: number; end: number } | null>(null)
  const dragIdsRef = useRef<string[]>([])
  const pointerFocusRef = useRef(false)
  docRef.current = doc
  histRef.current = hist

  // ── load the studio (brand kit, gallery, my designs) ──────────────────────────────────────────────────────────────────────
  const loadStudio = useCallback(async () => {
    const r = await loadDesignStudioAction(galleryRequest.listingId)
    if (!r.ok && galleryRequest.listingId) {
      // the listing the link named is refused (out of scope, gone, or unreadable): say so, and open the gallery WITHOUT it
      const r2 = await loadDesignStudioAction(null)
      if (!r2.ok) { setStudioError(r2.error); return }
      setStudio(r2 as unknown as Studio); setStudioError(null); setMessage(`${r.error} The gallery opened without it.`)
      return
    }
    if (!r.ok) { setStudioError(r.error); return }
    setStudio(r as unknown as Studio); setStudioError(null)
  }, [galleryRequest.listingId])
  useEffect(() => { void loadStudio() }, [loadStudio])

  const openDesign = useCallback(async (id: string) => {
    setBusy("open"); setMessage(null); setServerErrors([])
    const r = await readDesignAction(id)
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    const o = r as unknown as Opened & { doc: DesignDocument }
    setOpened({ id: o.id, revision: o.revision, savedAt: o.savedAt ?? null, versions: o.versions ?? [], exports: o.exports, approval: o.approval, brand: o.brand, media: o.media, listings: o.listings, issues: o.issues ?? [], preview: o.preview ?? null, restoredFrom: o.restoredFrom ?? null, lastMerge: o.lastMerge ?? null })
    revisionRef.current = o.revision
    savedJsonRef.current = JSON.stringify(o.doc)
    baseDocRef.current = o.doc
    // the ref moves NOW, not at the next render: a step awaited right after this load (load the latest, then restore) must save
    // from the design just loaded, never from the copy it replaced
    docRef.current = o.doc
    conflictRef.current = false
    const h = historyInit()
    histRef.current = h
    setDoc(o.doc); setHist(h); setPageIndex(0); setSel([]); setSaveState("saved"); setConflict(null); setEditing(null); setReadAt(new Date().toISOString())
  }, [])
  useEffect(() => { if (initialDesignId) void openDesign(initialDesignId) }, [initialDesignId, openDesign])

  // ── which listing the gallery previews and binds (round QZ, lane FD — reviewer B: the tri-fold previewed "3 beds · 24 Sample Lane"
  // and opened on "[Bedrooms] [Listing address]"). The link's listing when it named one, else the store's suggestion (the seat's
  // newest active listing), else none; the agent changes it with "Which listing?". `undefined` = not chosen yet.
  const [listingChoice, setListingChoice] = useState<string | null | undefined>(undefined)
  const galleryListing = useMemo<DesignListingFacts | null>(() => {
    if (!studio) return null
    const id = listingChoice === undefined ? (studio.context?.listing?.id ?? studio.suggestedListingId ?? null) : listingChoice
    if (!id) return null
    return studio.context?.listing?.id === id ? studio.context.listing : studio.listings?.find((l) => l.id === id) ?? null
  }, [studio, listingChoice])
  const samplePhotos = useSampleGalleryPhotos(!opened)

  const createFrom = async (templateId: string) => {
    setBusy("create"); setMessage(null)
    // a piece about a listing starts bound to the gallery's chosen listing (the store re-reads it through the scope)
    const type = DESIGN_TEMPLATES.find((t) => t.id === templateId)?.artifactType ?? studio?.tenantTemplates.find((t) => t.id === templateId)?.artifactType
    const bindTo = galleryListing && type && DESIGN_ARTIFACT_TYPES[type as keyof typeof DESIGN_ARTIFACT_TYPES]?.listing ? galleryListing.id : null
    const r = await createDesignAction(templateId, bindTo)
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    await openDesign(r.id)
    void loadStudio()
  }

  // ── the window: the studio needs 1024 px; below that it is the read / review view ─────────────────────────────────────────
  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= 1024)
    onResize()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])
  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver((es) => { const r = es[0]?.contentRect; if (r) setViewport({ w: Math.max(320, Math.floor(r.width)), h: Math.max(320, Math.floor(r.height)) }) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [opened?.id, wide])

  // ── edits: every change is one undo step; a gesture's changes share a key and coalesce into ONE ──────────────────────────
  const apply = useCallback((next: DesignDocument, key: string | null = null, windowMs?: number) => {
    const cur = docRef.current
    if (!cur || next === cur) return
    const h = historyPush(histRef.current, cur, key, Date.now(), windowMs)
    histRef.current = h; setHist(h)
    docRef.current = next; setDoc(next)
  }, [])
  const pruneSel = (d: DesignDocument, pi: number) => { const ids = new Set((d.pages[pi]?.layers ?? []).map((l) => l.id)); setSel((s) => s.filter((id) => ids.has(id))) }
  const undo = () => {
    const cur = docRef.current
    const r = cur ? historyUndo(histRef.current, cur) : null
    if (!r) return
    histRef.current = r.h; setHist(r.h); docRef.current = r.doc; setDoc(r.doc); setEditing(null)
    const pi = Math.min(pageIndex, r.doc.pages.length - 1); setPageIndex(pi); pruneSel(r.doc, pi)
  }
  const redo = () => {
    const cur = docRef.current
    const r = cur ? historyRedo(histRef.current, cur) : null
    if (!r) return
    histRef.current = r.h; setHist(r.h); docRef.current = r.doc; setDoc(r.doc); setEditing(null)
    const pi = Math.min(pageIndex, r.doc.pages.length - 1); setPageIndex(pi); pruneSel(r.doc, pi)
  }

  // ── save (autosave and the Save button are the same door; the server refuses anything it cannot prove) ───────────────────
  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) await savingRef.current
    const id = opened?.id, cur = docRef.current
    if (!id || !cur) return false
    if (conflictRef.current) return false // a refused save waits for the person's choice — it is never retried over theirs
    const json = JSON.stringify(cur)
    if (json === savedJsonRef.current) return true
    const run = (async () => {
      setSaveState("saving")
      const startedFrom = revisionRef.current
      const r = await saveDesignAction(id, cur, startedFrom)
      if (!r.ok) {
        if (r.conflict) {
          conflictRef.current = true
          setConflict({ current: r.current ?? null, base: baseDocRef.current, startedFrom, choices: {}, message: r.error })
          setSaveState("conflict"); setServerErrors([])
          return false
        }
        setSaveState("refused")
        setServerErrors(r.errors?.length ? r.errors : [r.error])
        return false
      }
      revisionRef.current = r.revision
      baseDocRef.current = r.doc as DesignDocument
      setOpened((o) => (o ? { ...o, revision: r.revision, savedAt: new Date().toISOString(), approval: o.approval === "approved" ? "reopened" : o.approval } : o))
      setServerErrors(r.warnings ?? [])
      // the server stamps each photo's URL and rights from the media record; adopt its copy only if nothing changed meanwhile
      if (JSON.stringify(docRef.current) === json) { savedJsonRef.current = JSON.stringify(r.doc); docRef.current = r.doc as DesignDocument; setDoc(r.doc as DesignDocument) } else savedJsonRef.current = json
      setSaveState(JSON.stringify(docRef.current) === savedJsonRef.current || JSON.stringify(docRef.current) === json ? "saved" : "unsaved")
      return true
    })()
    savingRef.current = run
    try { return await run } finally { savingRef.current = null }
  }, [opened?.id])

  useEffect(() => {
    if (!doc || !opened) return
    if (JSON.stringify(doc) === savedJsonRef.current) return
    if (saveState !== "saving" && saveState !== "conflict") setSaveState("unsaved")
    if (gestureRef.current || conflictRef.current) return
    const t = setTimeout(() => { void save() }, AUTOSAVE_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, opened?.id, gesturing])

  const flush = async () => {
    const ok = await save()
    if (!ok) setMessage(conflictRef.current ? "Another save landed first — choose how to combine the two below; nothing was overwritten." : "Your latest edit is not saved — fix what is listed, then try again.")
    return ok
  }

  // ── a conflict: merge, keep mine (theirs is kept as a version), or reload theirs — never a silent overwrite ──────────────
  // A RESTORE that met a newer save is not a merge: load the latest, and (if asked) restore the version on top of it.
  /** round QZ (lane FR-B): call off a restore that met a newer save. Nothing was restored and nothing of this tab's is unsaved (doRestore
   *  flushed first), so closing changes nothing; the next save of an edit made here meets the newer save as an ordinary conflict. */
  const cancelRestore = () => {
    const c = conflict
    if (!c?.restore) return
    conflictRef.current = false; setConflict(null)
    setMessage(`Nothing was restored. The design was saved again since you opened it, so your next save will ask how to combine the two.`)
  }
  const resolveConflict = async (mode: ConflictChoice) => {
    const c = conflict
    if (!c || !opened) return
    if (c.restore) {
      const { n, name } = c.restore
      conflictRef.current = false; setConflict(null)
      await openDesign(opened.id)
      if (mode === "latest_then_restore") { await doRestore(n); return }
      setMessage(`Loaded the latest save. Version ${n} (“${name}”) was not restored — restore it from Versions when you are ready.`)
      return
    }
    if ((mode !== "merge" && mode !== "keep_mine") || !c.current) {
      conflictRef.current = false; setConflict(null)
      await openDesign(opened.id)
      setMessage("Reloaded the saved design. Your unsaved edits were set aside; undo is cleared.")
      return
    }
    const cur = docRef.current
    const m = cur ? mergeForConflict(c, cur) : null
    if (!cur || !m) return
    const theirs = c.current
    const toSave = mode === "merge" ? m.doc : cur
    const choseMine = mode === "merge" ? m.choseMine : m.conflicts.length
    setBusy("merge")
    const r = await saveDesignAction(opened.id, toSave, theirs.revision, { mode, startedFrom: c.startedFrom, theirsRevision: theirs.revision, conflicts: m.conflicts.length, choseMine })
    setBusy(null)
    if (!r.ok) {
      // another save landed while this one was in flight: only "theirs" moves — the merge base stays this edit's common ancestor
      if (r.conflict && r.current) { setConflict(conflictAfterRefusal(c, r.current, r.error)); return }
      setConflict({ ...c, message: r.errors?.length ? r.errors.join(" ") : r.error })
      return
    }
    conflictRef.current = false; setConflict(null)
    revisionRef.current = r.revision
    baseDocRef.current = r.doc as DesignDocument
    savedJsonRef.current = JSON.stringify(r.doc)
    apply(r.doc as DesignDocument, null)
    setSaveState("saved"); setServerErrors(r.warnings ?? [])
    const at = new Date().toISOString()
    setOpened((o) => (o ? {
      ...o, revision: r.revision, savedAt: at, approval: o.approval === "approved" ? "reopened" : o.approval,
      versions: r.snapshot ? [...o.versions, { n: r.snapshot, name: `The other save (revision ${theirs.revision}), kept before yours replaced it`, at, revision: theirs.revision, auto: true, byYou: true }] : o.versions,
      lastMerge: { mode: mode === "keep_mine" ? "keep_mine" : "merge", revision: r.revision, theirsRevision: theirs.revision, conflicts: m.conflicts.length, at, byYou: true },
    } : o))
    setMessage(mode === "merge" ? `Merged with revision ${theirs.revision} and saved as revision ${r.revision}.` : `Your version is saved as revision ${r.revision}. The other save is kept as version ${r.snapshot ?? "—"}.`)
  }

  // ── derived ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const brand = opened?.brand ?? studio?.brand ?? null
  const size = doc ? DESIGN_SIZES[doc.size] : null
  const page = doc?.pages[pageIndex] ?? null
  const layersById = useMemo(() => new Map((page?.layers ?? []).map((l) => [l.id, l])), [page])
  const selected = sel.length === 1 ? layersById.get(sel[0]) ?? null : null
  const selLayers = useMemo(() => sel.map((id) => layersById.get(id)).filter((l): l is DesignLayer => !!l), [sel, layersById])
  const selBounds = useMemo(() => boundsOf(selLayers), [selLayers])
  const selGroup = useMemo(() => { const g = selLayers[0]?.groupId; return g && selLayers.every((l) => l.groupId === g) && page?.layers.filter((l) => l.groupId === g).length === selLayers.length ? g : null }, [selLayers, page])
  const listing = useMemo(() => (doc?.bindings.listingId ? opened?.listings.find((l) => l.id === doc.bindings.listingId) ?? null : null), [doc?.bindings.listingId, opened?.listings])
  const fit = size ? Math.min((viewport.w - 2 * STAGE_PAD) / size.width, (viewport.h - 2 * STAGE_PAD) / size.height) : 1
  const scale = Math.max(0.1, zoom ?? Math.max(0.2, Math.min(fit, 2)))
  const imagesFor = useCallback((d: DesignDocument, pi: number) => {
    const m: Record<string, { href: string; width: number; height: number }> = {}
    for (const l of d.pages[pi]?.layers ?? []) {
      if (l.kind !== "image") continue
      if (l.role === "logo" && brand?.logoUrl) m[l.id] = { href: brand.logoUrl, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
      if (l.role === "photo" && l.src && /^https:\/\//.test(l.src)) m[l.id] = { href: l.src, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
    }
    return m
  }, [brand?.logoUrl])
  // The issue line previews the chosen issue's label (the export re-reads it from the issue's send record).
  const issue = useMemo(() => (doc?.bindings.issueId ? opened?.issues.find((x) => x.id === doc.bindings.issueId) ?? null : null), [doc?.bindings.issueId, opened?.issues])
  const printsIssue = useMemo(() => !!doc?.pages.some((p) => p.layers.some((l) => l.kind === "field" && l.field === "issue.label")), [doc])
  // ZT2: the facts the canvas AND the print check measure — the issue, plus the market reading and recent sales read for THIS
  // listing at open (a piece re-bound to another listing previews them blank until it is reopened, as the export would re-read)
  const facts = useMemo<DesignBoundFacts>(() => {
    const pv = opened?.preview && listing && opened.preview.listingId === listing.id ? opened.preview : null
    return { issue, ...(pv ? { market: pv.market, cma: pv.cma, marketSeries: pv.marketSeries ?? null } : {}) }
  }, [issue, listing, opened?.preview])
  const qaHtml = useMemo(() => (doc && brand ? printQaPanelHtml(doc, brand, { pageIndex, listing, facts }) : ""), [doc, brand, pageIndex, listing, facts])
  // The export verdict and the print-check pill read ONE count (printQaBlockerCount): "Ready to export" never sits above "N to fix".
  const printBlockers = useMemo(() => (doc && brand ? printQaBlockerCount(doc, brand, { listing, facts }) : 0), [doc, brand, listing, facts])
  const svgOf = useCallback((d: DesignDocument, pi: number, px: number, prefix?: string) => {
    if (!brand) return ""
    const s = pageSvg(d, pi, { brand, listing, facts, images: imagesFor(d, pi), mode: "editor" }, { pixelWidth: Math.max(16, Math.round(px)) })
    return prefix ? scopeIds(s, prefix) : s
  }, [brand, listing, facts, imagesFor])
  const svg = useMemo(() => {
    if (!doc || !size) return ""
    const shown = editing ? mapLayer(doc, pageIndex, editing, (l) => ({ ...l, hidden: true })) : doc
    return svgOf(shown, pageIndex, size.width * scale)
  }, [doc, size, editing, pageIndex, scale, svgOf])
  const deferredDoc = useDeferredValue(doc)
  const thumbs = useMemo(() => (deferredDoc && size ? deferredDoc.pages.map((_, i) => svgOf(deferredDoc, i, 120, `t${i}-`)) : []), [deferredDoc, size, svgOf])
  const check = useMemo(() => (doc && brand ? validateDesignStructure(doc, brand) : null), [doc, brand])
  // Round QZ (lane FD): the ONE number the export controls gate on — the same one the "Before it can export" verdict prints (the
  // structure rule's errors first, else the print check's blockers), so "Fix N issues" and the list below it say the same N.
  const exportBlockers = (check?.errors.length ?? 0) || printBlockers
  // The review view (below 1024 px) LISTS the print check's blockers instead of a bare count (computed only there).
  const printBlockerList = useMemo(() => (!wide && doc && brand ? printQaBlockerList(doc, brand, { listing, facts }) : []), [wide, doc, brand, listing, facts])
  const overflowing = useMemo(() => (page?.layers ?? []).flatMap((l) => (l.kind === "text" && !l.hidden ? [{ l, f: textFit(l) }] : [])).filter((x) => !x.f.fits), [page])

  // ── layer operations ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const patch = (id: string, f: (l: DesignLayer) => DesignLayer, key: string | null = null) => { if (doc) apply(mapLayer(doc, pageIndex, id, f), key) }
  const patchSel = (f: (l: DesignLayer) => DesignLayer, key: string | null = null) => {
    if (!doc) return
    let next = doc
    for (const id of sel) next = mapLayer(next, pageIndex, id, f)
    apply(next, key)
  }
  const movable = (ids: string[]) => ids.filter((id) => { const l = layersById.get(id); return !!l && l.kind !== "imprint" && !l.locked })
  const insertLayer = (l: DesignLayer) => {
    const cur = docRef.current, pg = cur?.pages[pageIndex]
    if (!cur || !pg) return
    if (pg.layers.length >= DESIGN_LIMITS.layersPerPage) { setMessage(`A page holds at most ${DESIGN_LIMITS.layersPerPage} layers.`); return }
    const at = pg.layers.findIndex((x) => x.kind === "imprint")
    const layers = [...pg.layers]
    layers.splice(at < 0 ? layers.length : at, 0, l) // below the imprint, so nothing new covers it
    apply({ ...cur, pages: cur.pages.map((p, i) => (i === pageIndex ? { ...p, layers } : p)) })
    setSel([l.id])
  }
  const freshLayer = (kind: NewLayerKind) => (doc && size ? newLayer(kind, size, new Set(doc.pages.flatMap((p) => p.layers.map((l) => l.id)))) : null)
  const addLayer = (kind: NewLayerKind) => { const l = freshLayer(kind); if (l) { insertLayer(l); setTab("design") } }
  const addField = (field: DesignFieldKey) => { const l = freshLayer("field"); if (l && l.kind === "field") insertLayer({ ...l, field, name: DESIGN_FIELDS[field] }) }
  const addPage = (duplicate: boolean) => {
    if (!doc || !page) return
    if (doc.pages.length >= DESIGN_LIMITS.pages) { setMessage(`A design holds at most ${DESIGN_LIMITS.pages} pages.`); return }
    const ids = new Set(doc.pages.flatMap((p) => p.layers.map((l) => l.id)))
    const fresh = (base: string) => { let id = ""; do { id = `${base}${Math.random().toString(36).slice(2, 8)}` } while (ids.has(id)); ids.add(id); return id }
    const imprint = page.layers.find((l) => l.kind === "imprint")
    const layers = duplicate ? page.layers.map((l) => ({ ...l, id: fresh(l.id.slice(0, 2)) })) : imprint ? [{ ...imprint, id: fresh("im") }] : []
    const np = { id: fresh("pg"), name: duplicate ? `${page.name} (copy)` : `Page ${doc.pages.length + 1}`, background: page.background, layers, ...(duplicate && page.groups ? { groups: page.groups } : {}) }
    const pages = [...doc.pages]
    pages.splice(pageIndex + 1, 0, np)
    apply({ ...doc, pages }); setPageIndex(pageIndex + 1); setSel([])
  }
  const deletePage = () => {
    if (!doc || doc.pages.length < 2) return
    apply({ ...doc, pages: doc.pages.filter((_, i) => i !== pageIndex) }); setPageIndex(Math.max(0, pageIndex - 1)); setSel([])
  }
  const doGroup = () => {
    if (!doc) return
    if (selGroup) { apply(ungroupLayers(doc, pageIndex, selGroup)); return }
    const r = groupLayers(doc, pageIndex, sel)
    if (!r.ok) { setMessage(r.error); return }
    apply(r.doc)
  }
  const doDuplicate = () => { if (!doc || !sel.length) return; const r = duplicateLayers(doc, pageIndex, sel); if (r.ids.length) { apply(r.doc); setSel(r.ids) } }
  const doDelete = () => { if (!doc || !sel.length) return; apply(removeLayer(doc, pageIndex, sel)); setSel([]); setEditing(null) }
  const doLock = () => { if (!doc || !sel.length) return; let next = doc; for (const id of sel) next = toggleLayerFlag(next, pageIndex, id, "locked"); apply(next) }
  const doHide = () => { if (!doc || !sel.length) return; let next = doc; for (const id of sel) next = toggleLayerFlag(next, pageIndex, id, "hidden"); apply(next) }
  const doOrder = (how: "up" | "down" | "front" | "back") => {
    if (!doc || !page || !sel.length) return
    if (sel.length === 1 && !selGroup) { apply(reorderLayer(doc, pageIndex, sel[0], how)); return }
    const ids = expandToGroups(page, sel)
    const rest = page.layers.filter((l) => !ids.includes(l.id))
    const lo = page.layers.findIndex((l) => ids.includes(l.id))
    const below = page.layers.slice(0, lo).filter((l) => !ids.includes(l.id)).length
    const to = how === "front" ? rest.length : how === "back" ? 0 : how === "up" ? Math.min(rest.length, below + 1) : Math.max(0, below - 1)
    apply(moveLayersTo(doc, pageIndex, ids, to))
  }
  // As doOrder: one loose layer takes the per-layer op (the page-align rule itself), a group or several the selection op — and a
  // locked layer in a mixed selection stays where it is.
  const doAlign = (how: AlignHow) => {
    const ids = movable(sel)
    if (!doc || !size || !ids.length) return
    if (selected && !selected.groupId && ids.length === 1) { apply(mapLayer(doc, pageIndex, selected.id, (l) => alignToPage(l, size, how))); return }
    apply(alignLayers(doc, pageIndex, ids, how))
  }
  const doDistribute = (axis: "x" | "y") => { const ids = movable(sel); if (doc && ids.length) apply(distributeLayers(doc, pageIndex, ids, axis)) }
  const setBox = (k: "x" | "y" | "w" | "h", v: number) => {
    if (!doc || !Number.isFinite(v)) return
    if (selected) { patch(selected.id, (l) => ({ ...l, [k]: k === "w" || k === "h" ? Math.max(4, v) : v }), `box:${selected.id}:${k}`); return }
    if (!selBounds) return
    const to = { ...selBounds, [k]: k === "w" || k === "h" ? Math.max(4, v) : v }
    apply(k === "x" || k === "y" ? moveLayers(doc, pageIndex, movable(sel), to.x - selBounds.x, to.y - selBounds.y) : transformLayers(doc, pageIndex, movable(sel), selBounds, to, { scaleText: true }), `box:sel:${k}`)
  }

  // ── rich text: a style applies to the characters chosen while editing in place, else to the whole box ───────────────────
  const singleText = selected && selected.kind === "text" ? selected : null
  const styleText = (l: TextL, style: TextStyle) => {
    if (!doc) return
    const r = editing === l.id ? rangeRef.current : null
    let next: TextL
    if (r && r.end > r.start) next = styleTextRange(l, r.start, r.end, style)
    else {
      const clear: { bold?: null; italic?: null; size?: null; color?: null; tracking?: null } = {}
      for (const k of Object.keys(style) as Array<keyof TextStyle>) clear[k] = null
      const cleared = styleTextRange(l, 0, l.text.length, clear)
      next = { ...cleared, ...(style.bold !== undefined ? { bold: style.bold } : {}), ...(style.italic !== undefined ? { italic: style.italic } : {}), ...(style.size !== undefined ? { fontSize: style.size } : {}), ...(style.color !== undefined ? { color: style.color } : {}), ...(style.tracking !== undefined ? { tracking: style.tracking } : {}) }
    }
    if (editing === l.id) repaintRef.current = r ?? { start: l.text.length, end: l.text.length }
    apply(mapLayer(doc, pageIndex, l.id, () => next), `style:${l.id}:${Object.keys(style).join(",")}`)
  }
  const styleField = (l: FieldL, style: TextStyle) => patch(l.id, (x) => (x.kind === "field" ? { ...x, ...(style.bold !== undefined ? { bold: style.bold } : {}), ...(style.italic !== undefined ? { italic: style.italic } : {}), ...(style.size !== undefined ? { fontSize: style.size } : {}), ...(style.color !== undefined ? { color: style.color } : {}), ...(style.tracking !== undefined ? { tracking: style.tracking } : {}) } : x), `style:${l.id}:${Object.keys(style).join(",")}`)
  const currentStyle = (l: TextL | FieldL): Required<TextStyle> => {
    if (l.kind === "field") return { bold: !!l.bold, italic: !!l.italic, size: l.fontSize, color: l.color, tracking: l.tracking ?? 0 }
    const r = editing === l.id ? textRange : null
    return r && r.end > r.start ? styleAt(l, r.start) : { bold: !!l.bold, italic: !!l.italic, size: l.fontSize, color: l.color, tracking: l.tracking ?? 0 }
  }
  const beginEdit = (id: string) => { const l = layersById.get(id); if (!l || l.kind !== "text" || l.locked) return; setSel([id]); setEditing(id); setTab("design") }
  const endEdit = () => { setEditing(null); setTextRange(null); rangeRef.current = null; canvasBoxRef.current?.focus() }
  const editLayer = editing ? layersById.get(editing) ?? null : null
  const mountEditor = useCallback((el: HTMLDivElement | null) => {
    editRef.current = el
    const l = el && editing ? docRef.current?.pages[pageIndex]?.layers.find((x) => x.id === editing) : null
    if (!el || !l || l.kind !== "text" || !brand) return
    el.innerHTML = runsHtml(l, brand, scale)
    el.focus()
    setCaret(el, 0, l.text.length)
    rangeRef.current = { start: 0, end: l.text.length }; setTextRange(rangeRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])
  useLayoutEffect(() => {
    const el = editRef.current, r = repaintRef.current
    if (!el || !r || !editLayer || editLayer.kind !== "text" || !brand) return
    repaintRef.current = null
    el.innerHTML = runsHtml(editLayer, brand, scale)
    setCaret(el, r.start, r.end)
  }, [editLayer, brand, scale])
  useEffect(() => {
    if (!editing) return
    const onSel = () => { const el = editRef.current; if (!el) return; const r = caretOffsets(el); if (r) { rangeRef.current = r; setTextRange(r) } }
    document.addEventListener("selectionchange", onSel)
    return () => document.removeEventListener("selectionchange", onSel)
  }, [editing])
  const onEditInput = () => {
    const el = editRef.current, l = editLayer
    if (!el || !l || l.kind !== "text" || !doc) return
    const text = (el.textContent ?? "").replace(/ /g, " ").slice(0, DESIGN_LIMITS.textChars)
    apply(mapLayer(doc, pageIndex, l.id, (x) => (x.kind === "text" ? retextRuns(x, text) : x)), `type:${l.id}`)
  }
  const onEditKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const l = editLayer
    if (!l || l.kind !== "text") return
    const mod = e.ctrlKey || e.metaKey
    if (e.key === "Escape") { e.preventDefault(); endEdit(); return }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); document.execCommand("insertText", false, "\n"); return }
    if (mod && (e.key.toLowerCase() === "b" || e.key.toLowerCase() === "i")) {
      e.preventDefault()
      const st = currentStyle(l)
      styleText(l, e.key.toLowerCase() === "b" ? { bold: !st.bold } : { italic: !st.italic })
      return
    }
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void flush() }
  }

  // ── pointer: select, marquee, drag (with snapping), resize, rotate ───────────────────────────────────────────────────────
  const toDoc = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvasBoxRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }
  const hitAt = (p: Pt): DesignLayer | null => {
    const ls = page?.layers ?? []
    for (let i = ls.length - 1; i >= 0; i--) { const l = ls[i]; if (l.hidden || l.locked) continue; if (inside(l, p, Math.max(0, 4 / scale - Math.min(l.w, l.h) / 2))) return l }
    return null
  }
  const startGesture = (g: Gesture, e: ReactPointerEvent<HTMLDivElement>) => {
    gestureRef.current = g; setGesturing(true)
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!page || !doc || e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest("[data-chrome]") || (editRef.current && editRef.current.contains(t))) return
    pointerFocusRef.current = true
    if (editing) endEdit()
    setExportMenu(false)
    const p = toDoc(e)
    const handle = t.dataset?.handle as ResizeHandle | "rotate" | undefined
    const ids = movable(sel)
    if (handle && ids.length) {
      const key = `g${++gestureSeq.current}`
      const single = ids.length === 1 ? layersById.get(ids[0]) ?? null : null
      if (handle === "rotate") {
        const b = single ? { x: single.x, y: single.y, w: single.w, h: single.h } : boundsOf(ids.map((id) => layersById.get(id)!).filter(Boolean))!
        startGesture({ kind: "rotate", ids, before: doc, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, from: p, startRotation: single?.rotation ?? 0, single: !!single, key }, e)
      } else {
        const box = single ? { x: single.x, y: single.y, w: single.w, h: single.h } : boundsOf(ids.map((id) => layersById.get(id)!).filter(Boolean))!
        startGesture({ kind: "resize", ids, handle, before: doc, box, rotation: single?.rotation ?? 0, single: !!single, key }, e)
      }
      canvasBoxRef.current?.focus()
      return
    }
    const hit = hitAt(p)
    canvasBoxRef.current?.focus()
    if (!hit) {
      if (!e.shiftKey) setSel([])
      startGesture({ kind: "marquee", start: p, additive: e.shiftKey, base: e.shiftKey ? sel : [] }, e)
      return
    }
    const unit = expandToGroups(page, [hit.id])
    let next = sel
    if (e.shiftKey) { const allIn = unit.every((id) => sel.includes(id)); next = allIn ? sel.filter((id) => !unit.includes(id)) : [...sel, ...unit.filter((id) => !sel.includes(id))]; setSel(next); return }
    if (!sel.includes(hit.id)) { next = unit; setSel(unit) }
    const moving = movable(next)
    if (!moving.length) return
    const b = boundsOf(moving.map((id) => layersById.get(id)!).filter(Boolean))
    if (!b) return
    startGesture({ kind: "move", ids: moving, start: p, before: doc, bounds: b, key: `g${++gestureSeq.current}`, moved: false }, e)
  }
  const onStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (!page || !size || !doc) return
    const p = toDoc(e)
    if (!g) { const h = hitAt(p); setHoverId(h?.id ?? null); return }
    if (g.kind === "marquee") {
      const box = { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), w: Math.abs(p.x - g.start.x), h: Math.abs(p.y - g.start.y) }
      setMarquee(box)
      const hits = page.layers.filter((l) => !l.hidden && l.kind !== "imprint" && !l.locked && overlaps(layerBounds(l), box)).map((l) => l.id)
      const ids = expandToGroups(page, hits)
      setSel([...g.base, ...ids.filter((id) => !g.base.includes(id))])
      return
    }
    if (g.kind === "move") {
      let dx = p.x - g.start.x, dy = p.y - g.start.y
      if (!g.moved && Math.hypot(dx, dy) * scale < 3) return
      g.moved = true
      if (e.shiftKey) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0 }
      if (!(e.ctrlKey || e.metaKey)) {
        const others = page.layers.filter((l) => !g.ids.includes(l.id) && !l.hidden).map((l) => layerBounds(l))
        const s = snapBox({ ...g.bounds, x: g.bounds.x + dx, y: g.bounds.y + dy }, others, size, 6 / scale)
        if (!(e.shiftKey && dx === 0)) dx = s.x - g.bounds.x
        if (!(e.shiftKey && dy === 0)) dy = s.y - g.bounds.y
        setGuides(s.guides); setGaps(s.gaps)
      } else { setGuides([]); setGaps([]) }
      apply(moveLayers(g.before, pageIndex, g.ids, dx, dy), g.key, Infinity)
      setReadout({ x: (g.bounds.x + dx) * scale, y: (g.bounds.y + dy) * scale - 30, text: `X ${Math.round(g.bounds.x + dx)}  Y ${Math.round(g.bounds.y + dy)}` })
      return
    }
    if (g.kind === "resize") {
      const corner = g.handle.length === 2
      if (g.single) {
        const l0 = g.before.pages[pageIndex]?.layers.find((l) => l.id === g.ids[0])
        if (!l0) return
        const proportional = aspectLock || e.shiftKey || l0.kind === "qr" || (corner && (l0.kind === "image" || l0.kind === "text" || l0.kind === "field"))
        const nb = resizeBox(g.box, g.rotation, g.handle, p, { lockAspect: proportional, fromCenter: e.altKey, min: 4 })
        const f = nb.w / g.box.w
        const scaleType = corner && (l0.kind === "text" || l0.kind === "field")
        apply(mapLayer(g.before, pageIndex, l0.id, (l) => {
          const moved = { ...l, ...nb }
          if (scaleType && moved.kind === "text") return { ...moved, fontSize: Math.max(4, Math.min(400, Math.round(moved.fontSize * f * 10) / 10)), runs: moved.runs?.map((r) => (typeof r.size === "number" ? { ...r, size: Math.max(4, Math.min(400, Math.round(r.size * f * 10) / 10)) } : r)) }
          if (scaleType && moved.kind === "field") return { ...moved, fontSize: Math.max(4, Math.min(400, Math.round(moved.fontSize * f * 10) / 10)) }
          return moved
        }), g.key, Infinity)
        setReadout({ x: (nb.x + nb.w / 2) * scale - 40, y: (nb.y + nb.h) * scale + 14, text: `${Math.round(nb.w)} × ${Math.round(nb.h)}` })
      } else {
        const nb = resizeBox(g.box, 0, g.handle, p, { lockAspect: aspectLock || e.shiftKey || corner, fromCenter: e.altKey, min: 4 })
        apply(transformLayers(g.before, pageIndex, g.ids, g.box, nb, { scaleText: true }), g.key, Infinity)
        setReadout({ x: (nb.x + nb.w / 2) * scale - 40, y: (nb.y + nb.h) * scale + 14, text: `${Math.round(nb.w)} × ${Math.round(nb.h)}` })
      }
      return
    }
    if (g.kind === "rotate") {
      if (g.single) {
        const r = rotateByPointer(g.center, g.from, p, g.startRotation, { step: e.shiftKey })
        apply(setRotation(g.before, pageIndex, g.ids[0], r), g.key, Infinity)
        setReadout({ x: p.x * scale + 16, y: p.y * scale + 10, text: `${Math.round(r)}°` })
      } else {
        const d = rotateByPointer(g.center, g.from, p, 0, { step: e.shiftKey })
        apply(rotateLayers(g.before, pageIndex, g.ids, d, g.center), g.key, Infinity)
        setReadout({ x: p.x * scale + 16, y: p.y * scale + 10, text: `${Math.round(d)}°` })
      }
    }
  }
  const onStagePointerUp = () => {
    gestureRef.current = null; setGesturing(false); pointerFocusRef.current = false
    setGuides([]); setGaps([]); setMarquee(null); setReadout(null)
  }
  const onStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-chrome]")) return
    const hit = hitAt(toDoc(e))
    if (!hit) return
    if (hit.kind === "text") { beginEdit(hit.id); return }
    setSel([hit.id])
  }

  // a layer chosen on the canvas is brought into view in the Layers panel
  useEffect(() => {
    if (panel !== "layers" || !sel.length) return
    document.getElementById(`ds-row-${sel[sel.length - 1]}`)?.scrollIntoView?.({ block: "nearest" })
  }, [sel, panel])

  // ── keyboard (the canvas is focusable; the studio's shortcuts work wherever focus is not in a field) ─────────────────────
  const onCanvasKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && k === "s") { e.preventDefault(); void flush(); return }
    if (t.closest("input,textarea,select,[contenteditable]")) return
    if (e.key === "?") { e.preventDefault(); setCheat(true); return }
    if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
    if (mod && k === "y") { e.preventDefault(); redo(); return }
    if (!doc || !page) return
    if (mod && k === "a") { e.preventDefault(); setSel(page.layers.filter((l) => !l.hidden && l.kind !== "imprint" && !l.locked).map((l) => l.id)); return }
    if (!mod && (e.key === "=" || e.key === "+")) { setZoom(Math.min(4, scale * 1.25)); return }
    if (!mod && (e.key === "-" || e.key === "_")) { setZoom(Math.max(0.15, scale / 1.25)); return }
    if (!mod && e.key === "0") { setZoom(null); return }
    // keyboard selection (WCAG 2.1.1): Enter picks the top layer, Tab / Shift+Tab walk the layers in the Layers panel's order; past
    // either end the selection clears and Tab leaves the canvas as it always does — the canvas never traps focus
    if (!mod && !e.altKey && (e.key === "Tab" || (e.key === "Enter" && !sel.length))) {
      const order = [...page.layers].reverse().filter((l) => !l.hidden).map((l) => l.id)
      if (!order.length) return
      if (e.key === "Enter") { e.preventDefault(); setSel([order[0]]); return }
      if (!sel.length) return
      const at = order.indexOf(sel[sel.length - 1])
      const next = at + (e.shiftKey ? -1 : 1)
      if (at < 0 || next < 0 || next >= order.length) { setSel([]); return }
      e.preventDefault(); setSel([order[next]]); return
    }
    if (!sel.length) return
    if (mod && k === "d") { e.preventDefault(); doDuplicate(); return }
    if (mod && k === "g") { e.preventDefault(); if (e.shiftKey && selGroup) apply(ungroupLayers(doc, pageIndex, selGroup)); else doGroup(); return }
    if (mod && k === "l") { e.preventDefault(); doLock(); return }
    if (mod && e.shiftKey && k === "h") { e.preventDefault(); doHide(); return }
    if (mod && (e.key === "]" || e.key === "}")) { e.preventDefault(); doOrder(e.shiftKey ? "front" : "up"); return }
    if (mod && (e.key === "[" || e.key === "{")) { e.preventDefault(); doOrder(e.shiftKey ? "back" : "down"); return }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (arrows[e.key]) {
      e.preventDefault()
      const ids = movable(sel)
      if (!ids.length) return
      const step = e.shiftKey ? 10 : 1
      if (e.altKey) {
        let next = doc
        for (const id of ids) next = mapLayer(next, pageIndex, id, (l) => ({ ...l, w: Math.max(4, l.w + arrows[e.key][0] * step), h: Math.max(4, l.h + arrows[e.key][1] * step) }))
        apply(next, `size:${ids.join()}`)
      } else apply(nudgeLayers(doc, pageIndex, ids, e.key as "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown", e.shiftKey), `nudge:${ids.join()}`)
      return
    }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); doDelete(); return }
    if (e.key === "Enter" && singleText) { e.preventDefault(); beginEdit(singleText.id); return }
    if (e.key === "Escape") setSel([])
  }

  // ── server actions on the saved design ────────────────────────────────────────────────────────────────────────────────────
  const doExport = async (format: "pdf" | "png") => {
    if (!opened) return
    setBusy(format); setMessage(null); setExportMenu(false)
    if (!(await flush())) { setBusy(null); return }
    const r = await exportDesignAction(opened.id, format, revisionRef.current, wide ? pageIndex : readPage)
    setBusy(null)
    if (!r.ok) { setServerErrors(r.errors?.length ? r.errors : [r.error]); setMessage(`The ${format.toUpperCase()} was not produced.`); return }
    downloadBase64(r.base64, r.mime, r.fileName)
    setServerErrors(r.warnings ?? [])
    setOpened((o) => (o ? { ...o, exports: [...o.exports, { format: r.format, revision: r.revision, sha256: r.sha256, at: new Date().toISOString(), byteSize: Math.round((r.base64.length * 3) / 4) }] } : o))
    setMessage(`${format.toUpperCase()} of saved revision ${r.revision} downloaded (${r.pageCount} page${r.pageCount === 1 ? "" : "s"}) and stored with this design.`)
  }
  const doVersion = async () => {
    if (!opened || !versionName.trim()) return
    setBusy("version")
    if (!(await flush())) { setBusy(null); return }
    const r = await saveDesignVersionAction(opened.id, versionName.trim())
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    setOpened((o) => (o ? { ...o, versions: [...o.versions, { n: r.n, name: versionName.trim(), at: new Date().toISOString(), revision: revisionRef.current, auto: false, byYou: true }] } : o))
    setVersionName(""); setMessage(`Version ${r.n} saved.`)
  }
  const doCompare = async (n: number) => {
    if (!opened) return
    setBusy(`compare:${n}`)
    const r = await readDesignVersionAction(opened.id, n)
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    setCompare({ n, name: r.name, doc: r.doc as DesignDocument })
  }
  const doRestore = async (n: number) => {
    if (!opened) return
    setBusy(`restore:${n}`)
    if (!(await flush())) { setBusy(null); return }
    const before = revisionRef.current
    const r = await restoreDesignVersionAction(opened.id, n, before)
    setBusy(null)
    if (!r.ok) {
      // the design moved since this tab loaded it: nothing was restored, and nothing of this tab's is unsaved (flush ran above) —
      // the dialog offers "load the latest, then restore", never a merge over a restore
      if (r.conflict) {
        conflictRef.current = true
        const named = opened.versions.find((x) => x.n === n)
        setConflict(restoreConflict(n, named?.name ?? `Version ${n}`, before, r.current ?? null, r.error, named?.at ?? null))
        // the dialog previews the version beside the latest save — read it (a refused read leaves the name, never a wrong page)
        void readDesignVersionAction(opened.id, n).then((v) => setConflict((c) => (c && c.restore && c.restore.n === n ? { ...c, restore: { ...c.restore, doc: v.ok ? (v.doc as DesignDocument) : null } } : c)))
        return
      }
      setServerErrors(r.errors?.length ? r.errors : [r.error]); setMessage(`Version ${n} was not restored.`); return
    }
    revisionRef.current = r.revision
    baseDocRef.current = r.doc as DesignDocument
    savedJsonRef.current = JSON.stringify(r.doc)
    apply(r.doc as DesignDocument, null)
    setPageIndex(0); setSel([]); setCompare(null); setSaveState("saved"); setServerErrors(r.warnings ?? [])
    const at = new Date().toISOString()
    const v = opened.versions.find((x) => x.n === n)
    setOpened((o) => (o ? { ...o, revision: r.revision, savedAt: at, approval: o.approval === "approved" ? "reopened" : o.approval, versions: [...o.versions, { n: r.snapshot, name: `Before restoring version ${n}`, at, revision: before, auto: true, byYou: true }], restoredFrom: { n, name: v?.name ?? `Version ${n}`, revision: v?.revision ?? 0, at, byYou: true } } : o))
    setMessage(`Restored version ${n} as revision ${r.revision}. What you had is kept as version ${r.snapshot} — undo also brings it back.`)
  }
  // "Fix N issues": show the document inspector (nothing selected) and bring its export list into view, focused
  const fixIssues = () => {
    setSel([]); setEditing(null); setExportMenu(false)
    window.setTimeout(() => { const el = document.getElementById("ds-export-check"); el?.scrollIntoView({ block: "start" }); el?.focus() }, 30)
  }
  const doApproval = async () => {
    if (!opened) return
    setBusy("approval")
    if (!(await flush())) { setBusy(null); return }
    const r = await requestDesignApprovalAction(opened.id)
    setBusy(null)
    if (!r.ok) { setServerErrors(r.errors?.length ? r.errors : [r.error]); setMessage("Approval was not requested."); return }
    setOpened((o) => (o ? { ...o, approval: "awaiting_approval" } : o))
    setMessage("Approval requested. Your approver decides it in the Command Center; an edit after approval re-opens it.")
  }
  const doTemplate = async () => {
    if (!opened || !templateName.trim()) return
    setBusy("template")
    if (!(await flush())) { setBusy(null); return }
    const r = await saveDesignAsTemplateAction(opened.id, templateName.trim())
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    setTemplateName(""); setMessage(r.shared ? "Saved as a template for your whole workspace." : "Saved as one of your templates.")
    void loadStudio()
  }
  const doQr = async () => {
    if (!opened || !selected || selected.kind !== "qr") return
    setBusy("qr")
    if (!(await flush())) { setBusy(null); return }
    const r = await placeDesignQrAction(opened.id, pageIndex, selected.id, qrDest.trim())
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    const keep = selected.id, pi = pageIndex
    await openDesign(opened.id)
    setPageIndex(pi); setSel([keep])
    setMessage(`QR code placed. It scans to ${r.scanUrl} and is tracked for this design.`)
  }
  const pickPhoto = (m: MediaItem) => {
    const target = selected && selected.kind === "image" && selected.role === "photo" ? selected : null
    const fresh = target ? null : freshLayer("photo")
    const id = target?.id ?? fresh?.id
    if (!id) return
    const apply1 = (w: number | null, h: number | null) => {
      const set = (l: DesignLayer): DesignLayer => (l.kind === "image" ? { ...l, assetRef: { table: m.table, id: m.id }, src: m.url, rights: null, naturalWidth: w, naturalHeight: h, alt: l.alt && l.alt !== "Photo" ? l.alt : m.label } : l)
      if (fresh) { insertLayer(set(fresh)); return }
      const cur = docRef.current // the photo loads after the click: apply to the design as it is NOW
      if (cur) apply(mapLayer(cur, pageIndex, id, set))
    }
    const img = new window.Image()
    img.onload = () => apply1(img.naturalWidth, img.naturalHeight)
    img.onerror = () => apply1(null, null)
    img.src = m.url
  }

  // ── gallery (no design open) ──────────────────────────────────────────────────────────────────────────────────────────────
  if (!opened || !doc || !size || !page || !brand) {
    return (
      <Shell onClose={onClose} title="Start a design">
        {studioError ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{studioError}</p> : null}
        {message ? <p role="status" className="rounded-xl border border-border bg-muted/50 p-3 text-sm">{message}</p> : null}
        {!studio ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Loading your brand kit and templates…</p>
        ) : (
          <div className="space-y-8">
            {studio.designs.length > 0 ? (
              <section aria-labelledby="ds-mine">
                <h3 id="ds-mine" className="text-base font-semibold">Your designs</h3>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {studio.designs.map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => void openDesign(d.id)} disabled={!!busy} className={`flex min-h-touch w-full flex-col items-start rounded-xl border border-border bg-card p-3 text-left hover:border-primary ${focusRing}`}>
                        <span className="font-medium">{d.title}</span>
                        <span className="text-xs text-muted-foreground">{DESIGN_ARTIFACT_TYPES[d.artifactType as keyof typeof DESIGN_ARTIFACT_TYPES]?.label ?? d.artifactType} · revision {d.revision} · {APPROVAL_LABEL[d.approval] ?? d.approval} · {when(d.updatedAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {studio.tenantTemplates.length > 0 ? (
              <section aria-labelledby="ds-tenant">
                <h3 id="ds-tenant" className="text-base font-semibold">Your workspace&apos;s templates</h3>
                <TemplateGrid brand={studio.brand} listing={galleryListing} samplePhotos={samplePhotos} busy={!!busy} onPick={createFrom} items={studio.tenantTemplates.map((t) => ({ id: t.id, label: t.label, sub: `${t.shared ? "Shared with the workspace" : "Yours"} · ${DESIGN_ARTIFACT_TYPES[t.artifactType as keyof typeof DESIGN_ARTIFACT_TYPES]?.label ?? t.artifactType}`, doc: t.doc }))} />
              </section>
            ) : null}
            <GalleryView brand={studio.brand} listing={galleryListing} purpose={purpose} onPurpose={setPurpose} busy={!!busy} onPick={createFrom}
              listings={studio.listings ?? []} onListing={(id) => setListingChoice(id)} listingsError={studio.listingsError ?? null} samplePhotos={samplePhotos} />
          </div>
        )}
      </Shell>
    )
  }

  // ── shared pieces of the open design ─────────────────────────────────────────────────────────────────────────────────────
  const issues = check ? [...check.errors, ...check.warnings] : []
  const errorCount = check?.errors.length ?? 0
  const approvalWord = APPROVAL_LABEL[opened.approval] ?? opened.approval
  const pill: Record<SaveState, { dot: string; text: string }> = {
    saved: { dot: "bg-vip-success", text: `Saved · revision ${opened.revision}` },
    unsaved: { dot: "bg-vip-champagne", text: "Unsaved changes" },
    saving: { dot: "bg-vip-champagne motion-safe:animate-pulse", text: "Saving…" },
    refused: { dot: "bg-red-400", text: "Not saved — see the list" },
    conflict: { dot: "bg-vip-caution", text: "Changed elsewhere — choose a merge" },
  }
  const fieldSource = (f: DesignFieldKey): string => f.startsWith("listing.") ? (listing ? "Listing record" : "Listing record · none chosen") : f === "issue.label" ? "Newsletter issue record" : DESIGN_SOURCED_FIELDS.has(f) ? "Market reading for the ZIP" : f === "brokerage.postal_address" ? "Brokerage record" : f.startsWith("agent.") ? "Agent and License record" : "Brand kit"
  const conflictView = conflict && !conflict.restore ? (() => {
    const theirs = conflict.current
    const cur = docRef.current
    const merged = theirs && cur ? mergeForConflict(conflict, cur) : null
    return { theirs, merged, diff: theirs && merged ? diffDesignDocuments(conflict.base ?? theirs.doc, theirs.doc, 8) : [] as string[] }
  })() : null
  const restoring = conflict?.restore ?? null
  const sides = conflictSides(conflict?.current?.savedByYou ?? false)
  const keepsTheirs = !!conflict && conflictChoices(conflict).includes("keep_mine")
  const choiceIcon: Partial<Record<ConflictChoice, ReactNode>> = {
    reload: <RefreshCw className="h-4 w-4" aria-hidden />, latest: <RefreshCw className="h-4 w-4" aria-hidden />,
    merge: busy === "merge" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <GitMerge className="h-4 w-4" aria-hidden />,
    latest_then_restore: <History className="h-4 w-4" aria-hidden />,
  }

  const conflictDialog = conflict ? (
    <Modal label={restoring ? "A restore met a newer save" : "Resolve a save conflict"} onClose={restoring ? cancelRestore : () => undefined} size="lg" focusFirst={false}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-vip-caution/20 text-vip-champagne">{restoring ? <History className="h-4 w-4" aria-hidden /> : <GitMerge className="h-4 w-4" aria-hidden />}</span>
        <div className="min-w-0">
          <h2 className="font-display text-xl text-vip-porcelain">{restoring ? "Nothing was restored — the design changed first" : "This design was saved somewhere else first"}</h2>
          {doc ? <p className="mt-1 break-words text-sm font-medium text-vip-champagne" data-conflict-design>Design: “{doc.title}”</p> : null}
          <p className="mt-1 text-sm text-white/80">{restoring
            // round QZ (lane FD): one word per thing — the named version by its NAME (and when it was named), "save" and
            // "revision" only for the automatic saves; the old sentence put "revision 1" and "version 1" side by side
            ? (conflict.current ? `The design was saved again ${conflict.current.savedByYou ? "by you in another tab" : "by a colleague"} ${ago(conflict.current.savedAt)}, after you opened it. Restoring “${restoring.name}”${restoring.at ? ` (saved ${ago(restoring.at)})` : ""} now would replace that save before you have seen it.` : conflict.message)
            : conflict.current ? `Revision ${conflict.current.revision} was saved ${conflict.current.savedByYou ? "by you in another tab" : "by a colleague"} at ${clock(conflict.current.savedAt)}, after you started from revision ${conflict.startedFrom}. Nothing was overwritten — choose how to combine the two.` : conflict.message}</p>
        </div>
      </div>
      {restoring ? (
        <div className="mt-5 space-y-3">
          {/* round QZ (lane FD): BOTH pages side by side — what is saved now, and what the restore would bring back */}
          <div className="grid gap-3 sm:grid-cols-2">
            {conflict.current ? (
              <figure className="rounded-lg border border-white/10 bg-black/25 p-2">
                <div aria-hidden className="flex h-44 items-center justify-center overflow-hidden rounded bg-white/5 [&>svg]:h-full [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: svgOf(conflict.current.doc, Math.min(pageIndex, conflict.current.doc.pages.length - 1), 220, "rs-") }} />
                <figcaption className="mt-2 text-xs font-medium text-white/85">The latest save · revision {conflict.current.revision} · saved {ago(conflict.current.savedAt)}</figcaption>
              </figure>
            ) : null}
            <figure className="rounded-lg border border-vip-champagne/30 bg-black/25 p-2">
              {restoring.doc && restoring.doc.pages.length ? (
                <div aria-hidden className="flex h-44 items-center justify-center overflow-hidden rounded bg-white/5 [&>svg]:h-full [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: svgOf(restoring.doc, Math.min(pageIndex, restoring.doc.pages.length - 1), 220, "rv-") }} />
              ) : restoring.doc === null ? (
                <div className="flex h-44 items-center justify-center rounded bg-white/5 p-3 text-center text-xs text-white/80">Its preview could not be read — the restore still brings back exactly what was named.</div>
              ) : (
                <div className="flex h-44 items-center justify-center rounded bg-white/5 text-xs text-white/80"><Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" aria-hidden />Reading its preview…</div>
              )}
              <figcaption className="mt-2 text-xs font-medium text-white/85">What the restore brings back · “{restoring.name}”{restoring.at ? ` · saved ${ago(restoring.at)}` : ""}</figcaption>
            </figure>
          </div>
          {/* round QZ (lane FR-B): what the restore would replace, in words — the dialog showed two pictures and no difference (reviewer S2) */}
          {conflict.current && restoring.doc ? (() => {
            const lines = diffDesignDocuments(restoring.doc, conflict.current.doc, 4)
            return lines.length ? (
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3" data-restore-diff>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/80">Revision {conflict.current.revision} changed, since “{restoring.name}”</p>
                <ul className="mt-1.5 space-y-0.5 text-sm text-white/85">{lines.map((d, i) => <li key={i}>{d}</li>)}</ul>
              </div>
            ) : null
          })() : null}
          <div className="rounded-lg border border-vip-champagne/25 bg-vip-champagne/[0.06] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-vip-champagne">A restore is not a merge</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-sm text-white/80">
              <li>Load the latest save{conflict.current ? ` (revision ${conflict.current.revision})` : ""}, so you see what is there now.</li>
              <li>“{restoring.name}” then goes back on top as a new save.</li>
              <li>What is there now is kept in Versions first, and undo brings it back.</li>
            </ol>
          </div>
        </div>
      ) : null}
      {conflictView?.theirs && conflictView.merged ? (
        <>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[{ t: `${sides.mine} (not saved)`, d: docRef.current }, { t: `${sides.theirs} · revision ${conflictView.theirs.revision}`, d: conflictView.theirs.doc }, { t: "Merged result", d: conflictView.merged.doc }].map((x, i) => (
              <figure key={i} className={`rounded-lg border bg-black/25 p-2 ${enlarged === i ? "order-first border-vip-champagne/50 sm:col-span-3" : "border-white/10"}`}>
                <button type="button" data-conflict-preview aria-expanded={enlarged === i} aria-label={`${enlarged === i ? "Shrink" : "Enlarge"} the preview: ${x.t}`} onClick={() => setEnlarged(enlarged === i ? null : i)} className={`block min-h-11 w-full rounded ${ringCls}`}>
                  <span aria-hidden className={`flex items-center justify-center overflow-hidden rounded bg-white/5 ${enlarged === i ? "[&>svg]:h-auto [&>svg]:w-full" : "h-44 [&>svg]:h-full [&>svg]:w-auto"}`} dangerouslySetInnerHTML={{ __html: x.d ? svgOf(x.d, Math.min(pageIndex, x.d.pages.length - 1), enlarged === i ? 720 : 220, `cf${i}-`) : "" }} />
                  <span aria-hidden className="mt-1 flex items-center justify-center gap-1 text-xs text-vip-champagne"><Maximize className="h-3.5 w-3.5" />{enlarged === i ? "Shrink" : "Enlarge"}</span>
                </button>
                <figcaption className="mt-1 text-center text-sm font-medium text-white/90">{x.t}</figcaption>
              </figure>
            ))}
          </div>
          {conflictView.diff.length ? (
            <div className="mt-4 rounded-lg border border-white/10 bg-white/[0.03] p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/80">What the other save changed</p>
              <ul className="mt-1.5 space-y-1 text-sm text-white/85">{conflictView.diff.map((d, i) => { const c = conflictColorLine(d); return <li key={i}>{c ? <>{c.lead}<ColorValue {...c.from} brand={brand} /> to <ColorValue {...c.to} brand={brand} />.</> : d}</li> })}</ul>
            </div>
          ) : null}
          <div className="mt-4">
            <p className="text-sm font-medium text-vip-porcelain">{conflictView.merged.conflicts.length ? `${conflictView.merged.conflicts.length} thing${conflictView.merged.conflicts.length === 1 ? "" : "s"} ${sides.both} — choose which to keep` : "No edit collides: every change from both saves is kept in the merge."}</p>
            {conflictView.merged.conflicts.length ? (
              <ul className="mt-2 max-h-48 space-y-1.5 overflow-auto pr-1">
                {conflictView.merged.conflicts.map((x) => {
                  const v = conflict.choices[x.key] ?? "theirs"
                  // round QZ (lane FR-B): each side SAYS its value — a swatch and a name for a color — so the choice is made from the
                  // row, not by spotting the difference in two 210 px thumbnails (reviewer S2)
                  const mineW = conflictSideWords(x.mine), theirsW = conflictSideWords(x.theirs)
                  const chip = (c: unknown) => (typeof c === "string" && isDesignColor(c) && brand ? <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm border border-white/30" style={{ background: resolveColor(c, brand) ?? "transparent" }} /> : null)
                  const side = (who: string, c: unknown, w: string | null) => <span className="inline-flex items-center gap-1.5">{chip(c)}{who}{w ? <span className="sr-only">: {w}</span> : null}</span>
                  const said = (c: unknown, w: string | null) => <ColorValue color={typeof c === "string" && isDesignColor(c) ? c : null} words={w ?? "something else"} brand={brand} />
                  return (
                    <li key={x.key} className="flex flex-wrap items-center gap-3 rounded-md border border-white/10 bg-black/20 px-3 py-2">
                      <span className="min-w-0 flex-1 text-sm text-white/90">
                        {x.label}
                        {mineW || theirsW ? <span className="mt-0.5 block text-white/80" data-conflict-sides>{sides.mine}: {said(x.mine, mineW)} · {sides.theirs}: {said(x.theirs, theirsW)}</span> : null}
                      </span>
                      <Seg tall label={`Keep for ${x.label}`} value={v} options={[["mine", side(sides.mine, x.mine, mineW)], ["theirs", side(sides.theirs, x.theirs, theirsW)]]} onChange={(nv) => setConflict({ ...conflict, choices: { ...conflict.choices, [x.key]: nv as "mine" | "theirs" } })} />
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        </>
      ) : null}
      {conflict.current && conflict.message && !/changed elsewhere/i.test(conflict.message) ? <p role="alert" className="mt-3 rounded-md border border-red-400/30 bg-red-400/10 p-2 text-xs text-red-200">{conflict.message}</p> : null}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
        {/* round QZ (lane FR-B): a restore can be called off — nothing was restored and nothing of this tab's is unsaved (reviewer S2:
            two stops and no way back to editing). A save conflict has no Cancel: this tab's edit is unsaved until it is resolved. */}
        {restoring ? <button type="button" onClick={cancelRestore} disabled={!!busy} className={`${btnGhost} mr-auto min-h-11`}>Cancel — keep editing</button> : null}
        {conflictChoices(conflict).map((choice, i, all) => (
          <button key={choice} type="button" onClick={() => void resolveConflict(choice)} disabled={!!busy} aria-describedby={choice === "keep_mine" ? "ds-conflict-kept" : undefined} className={`${all.length > 1 && i === all.length - 1 ? btnPrimary : btnGhost} min-h-11`}>
            {choiceIcon[choice] ?? null}{conflictChoiceLabel(choice, conflict.current?.savedByYou)}
          </button>
        ))}
      </div>
      {keepsTheirs ? <p id="ds-conflict-kept" className="mt-3 flex items-start justify-end gap-2 text-sm text-white/85" data-conflict-kept><Info className="mt-0.5 h-4 w-4 shrink-0 text-vip-champagne" aria-hidden />“{CHOICE_LABEL.keep_mine}” keeps the {sides.theirs.toLowerCase()} save as a version.</p> : null}
    </Modal>
  ) : null

  // ── the read / review view (below 1024 px): read every page, check it, export it, send it for approval ─────────────────
  if (!wide) {
    const rp = Math.min(readPage, doc.pages.length - 1)
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="ds-read-title" className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-vip-midnight text-vip-porcelain" onKeyDown={(e) => { if (e.key === "Escape") onClose() }}>
        <style>{INTER_FACE}</style>
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/10 bg-vip-ink/95 px-4 py-3 backdrop-blur">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-vip-champagne">Design Studio · review</p>
            {brand?.brokerageName ? <p className="text-xs text-white/65">{brand.brokerageName}</p> : null}
            <h2 id="ds-read-title" className="truncate font-display text-lg leading-tight">{doc.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close the Design Studio" className={btnIcon}><X className="h-5 w-5" aria-hidden /></button>
        </header>
        <div className="space-y-4 p-4">
          {/* round QZ (lane FD): the width rule FIRST — it was the last line, below the fold, so nobody learned why nothing here edits */}
          {/* round QZ pass 2 (lane FQ2): the banner said "export it" directly above "6 to fix before it can export" (reviewer S2) —
              what this screen can do now follows the export gate's own number (exportBlockers, the one ExportControls reads) */}
          <p className="flex items-start gap-2 rounded-lg border border-vip-champagne/30 bg-vip-champagne/[0.07] p-3 text-xs text-white/85"><Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-vip-champagne" aria-hidden /><span>{REVIEW_WIDTH_RULE} {reviewCanDo(exportBlockers)}</span></p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1"><span className={`h-2 w-2 rounded-full ${pill[saveState].dot}`} aria-hidden />{pill[saveState].text}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1"><BadgeCheck className="h-3.5 w-3.5 text-vip-champagne" aria-hidden />{approvalWord}</span>
            <span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-white/70">{size.label}</span>
          </div>
          <figure className="rounded-xl bg-black/30 p-3 shadow-2xl shadow-black/40">
            <div aria-label={`Page ${rp + 1} of ${doc.pages.length}: ${doc.pages[rp].name}`} role="img" data-ds-page className="overflow-hidden rounded [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svgOf(doc, rp, 720, "rd-") }} />
            <figcaption className="mt-3 flex items-center justify-between gap-2 text-sm">
              <button type="button" disabled={rp === 0} onClick={() => setReadPage(rp - 1)} className={btnGhost}>Previous</button>
              <span className="text-white/75">Page {rp + 1} of {doc.pages.length} · {doc.pages[rp].name}</span>
              <button type="button" disabled={rp >= doc.pages.length - 1} onClick={() => setReadPage(rp + 1)} className={btnGhost}>Next</button>
            </figcaption>
          </figure>
          {message ? <p role="status" className="rounded-lg border border-white/10 bg-white/[0.05] p-3 text-sm">{message}</p> : null}
          {serverErrors.length ? <ul role="alert" className="space-y-1 rounded-lg border border-vip-caution/40 bg-vip-caution/10 p-3 text-sm">{serverErrors.map((x, i) => <li key={i}>{x.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}</ul> : null}
          <section aria-labelledby="ds-read-review" className="rounded-xl border border-white/10 bg-vip-ink p-4">
            <h3 id="ds-read-review" className="font-display text-base">Review</h3>
            {issues.length ? <ul className="mt-2 space-y-1 text-sm text-white/80">{issues.slice(0, 8).map((x, i) => <li key={i} className="flex gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-vip-champagne" aria-hidden />{x.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}</ul> : printBlockers ? <p className="mt-2 flex items-center gap-2 text-sm text-white/80"><TriangleAlert className="h-4 w-4 shrink-0 text-red-300" aria-hidden />The print check lists {printBlockers} to fix before it can export:</p> : <p className="mt-2 flex items-center gap-2 text-sm text-white/80"><ShieldCheck className="h-4 w-4 text-vip-success" aria-hidden />Every check the export runs passes on this screen.</p>}
            {/* round QZ (lane FD): the blockers themselves (the same printQa findings the editor's panel lists), not a bare count */}
            {/* (shown whenever the print check is what gates the export — also under warnings, which do not block it) */}
            {/* round QZ pass 2 (lane FQ2): "Page 1: Page 1 (outside), …" — the list prefixed the page the message already names;
                each line now names its side once, as a label, then says what to do */}
            {!check?.errors.length && printBlockerList.length ? <>{issues.length ? <p className="mt-3 text-sm text-white/80">The print check lists {printBlockers} to fix before it can export:</p> : null}<ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-white/80">{printBlockerList.map((f, i) => { const b = blockerLine(f.message, doc.pages.length > 1); return <li key={i}>{b.where ? <><span className="font-semibold text-white/90">{b.where}</span> · </> : null}{b.text}</li> })}</ol></> : null}
            <div className="mt-4 grid gap-2">
              {/* not the gold primary while the export has blockers: there is nothing to approve that could be produced */}
              <button type="button" onClick={() => void doApproval()} disabled={!!busy || opened.approval === "awaiting_approval"} className={`${exportBlockers ? btnGhost : btnPrimary} min-h-touch justify-center`}><Send className="h-4 w-4" aria-hidden />Request approval</button>
              <ExportControls layout="review" blockers={exportBlockers} busy={busy} print={!!size.print} pageNumber={rp + 1} onExport={(f) => void doExport(f)} />
            </div>
          </section>
          <section aria-labelledby="ds-read-versions" className="rounded-xl border border-white/10 bg-vip-ink p-4">
            <h3 id="ds-read-versions" className="font-display text-base">Versions</h3>
            {opened.versions.length ? <ul className="mt-2 space-y-1.5 text-sm">{[...opened.versions].reverse().slice(0, 6).map((v) => <li key={v.n} className="flex justify-between gap-2"><span className="truncate">{v.n}. {v.name}</span><span className="shrink-0 text-white/60">{when(v.at)}</span></li>)}</ul> : <p className="mt-2 text-sm text-white/70">No named versions yet.</p>}
          </section>
        </div>
        {conflictDialog}
      </div>
    )
  }

  // ── the studio ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const W = size.width * scale, H = size.height * scale
  const contentW = Math.max(viewport.w, W + 2 * STAGE_PAD), contentH = Math.max(viewport.h, H + 2 * STAGE_PAD)
  const pageLeft = (contentW - W) / 2, pageTop = (contentH - H) / 2
  const editable = movable(sel)
  const showHandles = !gesturing && editable.length > 0 && editable.length === sel.length && !editing
  const single = selected
  const frameBox = single ? { x: single.x, y: single.y, w: single.w, h: single.h, r: single.rotation ?? 0 } : selBounds ? { ...selBounds, r: 0 } : null
  const layerIcon = (l: DesignLayer) => l.kind === "text" ? <Type className="h-3.5 w-3.5" aria-hidden /> : l.kind === "field" ? <Database className="h-3.5 w-3.5" aria-hidden /> : l.kind === "image" ? <ImageIcon className="h-3.5 w-3.5" aria-hidden /> : l.kind === "qr" ? <QrCode className="h-3.5 w-3.5" aria-hidden /> : l.kind === "imprint" ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> : l.shape === "ellipse" ? <Circle className="h-3.5 w-3.5" aria-hidden /> : l.shape === "star" ? <Star className="h-3.5 w-3.5" aria-hidden /> : l.shape === "triangle" ? <Triangle className="h-3.5 w-3.5" aria-hidden /> : l.shape === "polygon" ? <Hexagon className="h-3.5 w-3.5" aria-hidden /> : l.shape === "line" || l.shape === "rule" ? <Minus className="h-3.5 w-3.5" aria-hidden /> : l.shape === "frame" ? <Frame className="h-3.5 w-3.5" aria-hidden /> : l.shape === "band" ? <Waves className="h-3.5 w-3.5" aria-hidden /> : l.shape === "icon" ? <Sparkles className="h-3.5 w-3.5" aria-hidden /> : <Square className="h-3.5 w-3.5" aria-hidden />
  const rowClick = (e: React.MouseEvent, ids: string[]) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) { const allIn = ids.every((id) => sel.includes(id)); setSel(allIn ? sel.filter((id) => !ids.includes(id)) : [...sel, ...ids.filter((id) => !sel.includes(id))]) }
    else setSel(ids)
    setEditing(null)
  }
  const onRowDrop = (key: string, target: DesignLayer[], above: boolean) => {
    const ids = dragIdsRef.current
    setDropAt(null)
    if (!ids.length || target.some((l) => ids.includes(l.id))) return
    const rest = page.layers.filter((l) => !ids.includes(l.id))
    const anchor = above ? target[target.length - 1] : target[0]
    const at = rest.findIndex((l) => l.id === anchor.id)
    if (at < 0) return
    apply(moveLayersTo(doc, pageIndex, ids, above ? at + 1 : at))
    void key
  }
  // the layer tree, top first: a group is a header row with its members (contiguous by construction) beneath it
  const treeRows: Array<{ kind: "group"; id: string; name: string; members: DesignLayer[] } | { kind: "layer"; l: DesignLayer; depth: number }> = []
  {
    const seen = new Set<string>()
    for (const l of [...page.layers].reverse()) {
      if (l.groupId) {
        if (seen.has(l.groupId)) continue
        seen.add(l.groupId)
        const members = [...page.layers].reverse().filter((x) => x.groupId === l.groupId)
        treeRows.push({ kind: "group", id: l.groupId, name: page.groups?.find((g) => g.id === l.groupId)?.name ?? "Group", members })
        if (!collapsed[l.groupId]) for (const m of members) treeRows.push({ kind: "layer", l: m, depth: 1 })
      } else treeRows.push({ kind: "layer", l, depth: 0 })
    }
  }

  const listName = layerListNames([...page.layers].reverse())
  const layerRow = (l: DesignLayer, depth: number) => {
    // the s-guard reads this literal: each row says whether it is part of the selection
    const selectedId = sel.includes(l.id) ? l.id : null
    const key = `l:${l.id}`
    return (
      <li key={l.id} id={`ds-row-${l.id}`} className="relative"
        onDragOver={(e) => { if (!dragIdsRef.current.length || l.kind === "imprint") return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDropAt({ key, above: e.clientY < r.top + r.height / 2 }) }}
        onDragLeave={() => setDropAt((d) => (d?.key === key ? null : d))}
        onDrop={(e) => { e.preventDefault(); onRowDrop(key, [l], dropAt?.key === key ? dropAt.above : true) }}>
        {dropAt?.key === key ? <span aria-hidden className={`pointer-events-none absolute inset-x-1 h-0.5 rounded bg-vip-champagne ${dropAt.above ? "-top-px" : "-bottom-px"}`} /> : null}
        {depth ? <span aria-hidden className="pointer-events-none absolute bottom-0 left-[31px] top-0 w-px bg-white/10" /> : null}
        {/* round QZ (lane FD): a long name WRAPS to a second line instead of truncating ("Compliance im…" at 1440 beside a
            "Required" badge) — the row grows from h-8, and the imprint's "required" rides on its lock's label, not a badge */}
        <div className={`group/row flex min-h-8 items-center gap-1 rounded-md pr-1 text-[13px] ${selectedId ? "bg-vip-champagne/15 text-vip-porcelain" : hoverId === l.id ? "bg-white/[0.05]" : "hover:bg-white/[0.04]"}`} style={{ paddingLeft: 4 + depth * 14 }}>
          <span draggable={l.kind !== "imprint"} onDragStart={(e) => { dragIdsRef.current = [l.id]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.name) }} onDragEnd={() => { dragIdsRef.current = []; setDropAt(null) }} className={`flex h-6 w-4 items-center justify-center text-white/50 ${l.kind === "imprint" ? "invisible" : "cursor-grab opacity-0 group-hover/row:opacity-100 hover:text-white/75"}`} aria-hidden><GripVertical className="h-3.5 w-3.5" /></span>
          {renaming === l.id ? (
            <input autoFocus defaultValue={l.name} aria-label={`Rename ${l.name}`} maxLength={60} className={`${inputCls} h-6`} onBlur={(e) => { apply(renameLayer(doc, pageIndex, l.id, e.currentTarget.value)); setRenaming(null) }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setRenaming(null) }} />
          ) : (
            <button type="button" aria-pressed={l.id === selectedId} onClick={(e) => rowClick(e, [l.id])} onDoubleClick={() => l.kind !== "imprint" && setRenaming(l.id)} onMouseEnter={() => setHoverId(l.id)} onMouseLeave={() => setHoverId(null)} title={l.kind === "imprint" ? "The compliance imprint — locked" : "Double-click to rename"} className={`flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left ${ringCls} ${l.hidden ? "text-white/55" : "text-white/85"}`}>
              <span className={selectedId ? "text-vip-champagne" : "text-white/55"}>{layerIcon(l)}</span>
              <span className="min-w-0 break-words leading-snug">{listName.get(l.id) ?? l.name}</span>
            </button>
          )}
          {l.kind !== "imprint" ? (
            <>
              <button type="button" onClick={() => apply(toggleLayerFlag(doc, pageIndex, l.id, "hidden"))} aria-label={`${l.hidden ? "Show" : "Hide"} ${listName.get(l.id) ?? l.name}`} aria-pressed={!!l.hidden} className={`${btnTiny} ${l.hidden ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"}`}>{l.hidden ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}</button>
              <button type="button" onClick={() => apply(toggleLayerFlag(doc, pageIndex, l.id, "locked"))} aria-label={`${l.locked ? "Unlock" : "Lock"} ${listName.get(l.id) ?? l.name}`} aria-pressed={!!l.locked} className={`${btnTiny} ${l.locked ? "opacity-100 text-vip-champagne" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"}`}>{l.locked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}</button>
            </>
          ) : <span className="flex h-6 w-6 shrink-0 items-center justify-center text-vip-champagne/80" role="img" aria-label="Required and locked" title="Required on every piece — locked"><Lock className="h-3.5 w-3.5" aria-hidden /></span>}
        </div>
      </li>
    )
  }

  // ── left panels ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const tile = (label: string, glyph: ReactNode, onClick: () => void) => (
    <button key={label} type="button" onClick={onClick} className={`group flex flex-col items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 pb-1.5 text-[11px] text-white/75 transition hover:border-vip-champagne/50 hover:bg-white/[0.06] hover:text-vip-porcelain ${ringCls}`}>
      <span className="flex h-11 w-full items-center justify-center rounded-md bg-black/20" aria-hidden>{glyph}</span>{label}
    </button>
  )
  const P = resolveColor("brand:primary", brand) ?? "#0b3d5c", A = resolveColor("brand:accent", brand) ?? "#2f8f83", Sx = resolveColor("brand:secondary", brand) ?? "#c2a060"
  const glyph = (d: ReactNode) => <svg viewBox="0 0 40 28" className="h-9 w-12">{d}</svg>
  const addPanel = (
    <div className="space-y-5">
      <PanelSection title="Text">
        <div className="grid grid-cols-1 gap-1.5">
          <button type="button" onClick={() => addLayer("heading")} className={`rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 text-left hover:border-vip-champagne/50 ${ringCls}`}><span className="block font-display text-xl leading-tight text-vip-porcelain">Add a headline</span><span className="text-[11px] text-white/60">Brand primary, display size</span></button>
          <button type="button" onClick={() => addLayer("text")} className={`rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-left hover:border-vip-champagne/50 ${ringCls}`}><span className="block text-sm text-vip-porcelain">Add body text</span><span className="text-[11px] text-white/60">Inter — the print face every PDF embeds</span></button>
          <button type="button" onClick={() => setPanel("data")} className={`flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-left text-sm text-vip-porcelain hover:border-vip-champagne/50 ${ringCls}`}><Database className="h-4 w-4 text-vip-champagne" aria-hidden />Add a verified data field<ChevronRight className="ml-auto h-4 w-4 text-white/40" aria-hidden /></button>
        </div>
      </PanelSection>
      <PanelSection title="Shapes and frames">
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-3">
          {tile("Rectangle", glyph(<rect x="6" y="5" width="28" height="18" rx="2" fill={P} />), () => addLayer("shape"))}
          {tile("Ellipse", glyph(<ellipse cx="20" cy="14" rx="12" ry="9" fill={A} />), () => addLayer("ellipse"))}
          {tile("Triangle", glyph(<path d="M20 4 L33 24 H7 Z" fill={A} />), () => addLayer("triangle"))}
          {tile("Polygon", glyph(<path d="M20 3 L30 9 V19 L20 25 L10 19 V9 Z" fill={Sx} />), () => addLayer("polygon"))}
          {tile("Star", glyph(<path d="M20 3 L23.2 10.6 L31.4 11.3 L25.2 16.7 L27.1 24.7 L20 20.5 L12.9 24.7 L14.8 16.7 L8.6 11.3 L16.8 10.6 Z" fill={A} />), () => addLayer("star"))}
          {tile("Arch", glyph(<path d="M12 25 V13 A8 8 0 0 1 28 13 V25 Z" fill={P} />), () => addLayer("arch"))}
          {tile("Line", glyph(<path d="M6 14 H34" stroke={A} strokeWidth="2.5" strokeLinecap="round" />), () => addLayer("line"))}
          {tile("Frame", glyph(<g fill="none" stroke={A}><rect x="5" y="4" width="30" height="20" strokeWidth="1.4" /><rect x="8" y="7" width="24" height="14" strokeWidth="0.8" /></g>), () => addLayer("frame"))}
          {tile("Band", glyph(<path d="M4 12 Q20 4 36 12 V24 H4 Z" fill={P} />), () => addLayer("band"))}
          {tile("Icon", glyph(<path d="M20 6 L31 15 H28 V24 H12 V15 H9 Z" fill="none" stroke={A} strokeWidth="1.6" strokeLinejoin="round" />), () => addLayer("icon"))}
        </div>
      </PanelSection>
      <PanelSection title="Photo, code and overlay">
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-3">
          {tile("Photo", <ImageIcon className="h-5 w-5 text-white/70" />, () => setPanel("photos"))}
          {tile("QR code", <QrCode className="h-5 w-5 text-white/70" />, () => addLayer("qr"))}
          {tile("Gradient", <span className="h-6 w-10 rounded" style={{ background: gradientCss(GRADIENT_PRESETS[1].g, brand) }} />, () => addLayer("gradient"))}
        </div>
      </PanelSection>
      <PanelSection title="Data visual">
        {/* Z03 (wave 159, lane MD): the market chart is a record-shaped field drawn ONLY from a dated, sourced series (the listing
            ZIP's stored readings), held to marketSeriesVerdict before a bar is drawn — it replaced the held card that stood here. */}
        <button type="button" onClick={() => addField("market.chart")} className="w-full rounded-lg border border-white/15 p-3 text-left hover:border-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vip-blue/60">
          <span className="flex items-center gap-2 text-sm text-white/80"><ChartColumn className="h-4 w-4 text-white/50" aria-hidden />Market chart <span className="ml-auto rounded bg-vip-blue/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">Dated series</span></span>
          <span className="mt-1.5 block text-xs leading-relaxed text-white/60">One bar per stored reading for the listing&apos;s ZIP, each with its date and its source. A reading with no date or a future date, or readings from two sources with no labels, are refused before anything is drawn — the chart then prints its held line and the export says why.</span>
        </button>
      </PanelSection>
    </div>
  )
  const layersPanel = (
    <div>
      <div className="mb-2 flex items-center gap-1">
        <button type="button" onClick={doGroup} disabled={!selGroup && sel.length < 2} className={btnSmall}>{selGroup ? <Ungroup className="h-3.5 w-3.5" aria-hidden /> : <Group className="h-3.5 w-3.5" aria-hidden />}{selGroup ? "Ungroup" : "Group"}</button>
        <button type="button" onClick={doDuplicate} disabled={!sel.length} className={btnSmall}><Copy className="h-3.5 w-3.5" aria-hidden />Duplicate</button>
        <button type="button" onClick={doDelete} disabled={!editable.length} className={`${btnSmall} ml-auto`} aria-label="Delete the selection"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
      </div>
      <ul aria-label="Layers, top first" className="space-y-px">
        {treeRows.map((row) => {
          if (row.kind === "layer") return layerRow(row.l, row.depth)
          const ids = row.members.map((m) => m.id)
          const allSel = ids.every((id) => sel.includes(id))
          const key = `g:${row.id}`
          const anyShown = row.members.some((m) => !m.hidden), allLocked = row.members.every((m) => m.locked)
          return (
            <li key={key} className="relative"
              onDragOver={(e) => { if (!dragIdsRef.current.length) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDropAt({ key, above: e.clientY < r.top + 16 }) }}
              onDragLeave={() => setDropAt((d) => (d?.key === key ? null : d))}
              onDrop={(e) => { e.preventDefault(); onRowDrop(key, row.members, dropAt?.key === key ? dropAt.above : true) }}>
              {dropAt?.key === key ? <span aria-hidden className={`pointer-events-none absolute inset-x-1 h-0.5 rounded bg-vip-champagne ${dropAt.above ? "-top-px" : "top-8"}`} /> : null}
              <div className={`group/row flex h-8 items-center gap-1 rounded-md pr-1 text-[13px] ${allSel ? "bg-vip-champagne/15" : "hover:bg-white/[0.04]"}`}>
                <span draggable onDragStart={(e) => { dragIdsRef.current = ids; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", row.name) }} onDragEnd={() => { dragIdsRef.current = []; setDropAt(null) }} className="flex h-6 w-4 cursor-grab items-center justify-center text-white/50 opacity-0 hover:text-white/75 group-hover/row:opacity-100" aria-hidden><GripVertical className="h-3.5 w-3.5" /></span>
                <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [row.id]: !c[row.id] }))} aria-label={`${collapsed[row.id] ? "Expand" : "Collapse"} ${row.name}`} aria-expanded={!collapsed[row.id]} className={btnTiny}><ChevronRight className={`h-3.5 w-3.5 transition-transform ${collapsed[row.id] ? "" : "rotate-90"}`} aria-hidden /></button>
                {renaming === row.id ? (
                  <input autoFocus defaultValue={row.name} aria-label={`Rename ${row.name}`} maxLength={60} className={`${inputCls} h-6`} onBlur={(e) => { apply(renameLayer(doc, pageIndex, row.id, e.currentTarget.value)); setRenaming(null) }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setRenaming(null) }} />
                ) : (
                  <button type="button" aria-pressed={allSel} onClick={(e) => rowClick(e, ids)} onDoubleClick={() => setRenaming(row.id)} title="Double-click to rename" className={`flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left text-white/90 ${ringCls}`}>
                    <Folder className={`h-3.5 w-3.5 ${allSel ? "text-vip-champagne" : "text-white/55"}`} aria-hidden /><span className="truncate font-medium">{row.name}</span><span className="ml-auto shrink-0 text-[11px] text-white/60">{row.members.length}</span>
                  </button>
                )}
                <button type="button" onClick={() => { let next = doc; for (const m of row.members) next = mapLayer(next, pageIndex, m.id, (l) => (anyShown ? { ...l, hidden: true } : (() => { const { hidden: _h, ...rest } = l; void _h; return rest as DesignLayer })())); apply(next) }} aria-label={`${anyShown ? "Hide" : "Show"} ${row.name}`} className={`${btnTiny} ${anyShown ? "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100" : ""}`}>{anyShown ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}</button>
                <button type="button" onClick={() => { let next = doc; for (const m of row.members) if (!!m.locked === allLocked) next = toggleLayerFlag(next, pageIndex, m.id, "locked"); apply(next) }} aria-label={`${allLocked ? "Unlock" : "Lock"} ${row.name}`} className={`${btnTiny} ${allLocked ? "text-vip-champagne" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"}`}>{allLocked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}</button>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-[11px] leading-relaxed text-white/50">Drag a row to restack it. Double-click a name to rename it. Shift-click to choose several.</p>
    </div>
  )
  const photosPanel = (
    <div>
      <p className="text-xs leading-relaxed text-white/65">{selected?.kind === "image" && selected.role === "photo" ? "Choose a photo to replace the selected one." : "Choose a photo to add it to the page."} Each one has a recorded right to use it.</p>
      {opened.media.length === 0 ? <p className="mt-3 rounded-lg border border-dashed border-white/15 p-3 text-xs text-white/70">No photo in your library has a recorded right yet. Upload one in the studio with its rights, or use an attested listing photo.</p> : (
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {opened.media.map((m) => {
            const on = selected?.kind === "image" && selected.assetRef?.id === m.id
            return (
              <li key={`${m.table}:${m.id}`}>
                <button type="button" onClick={() => pickPhoto(m)} aria-pressed={on} aria-label={`${m.label} — ${m.rights.basis.replace(/_/g, " ")}, ${m.rights.holder}`} className={`group block w-full overflow-hidden rounded-lg border text-left ${on ? "border-vip-champagne ring-1 ring-vip-champagne" : "border-white/10 hover:border-white/30"} ${ringCls}`}>
                  <span className="block aspect-[4/3] w-full overflow-hidden bg-black/30"><img src={m.thumbUrl ?? m.url} alt="" className="h-full w-full object-cover transition group-hover:scale-[1.03]" /></span>
                  <span className="flex items-center gap-1 px-2 py-1.5 text-[10px] text-white/65"><BadgeCheck className="h-3 w-3 shrink-0 text-vip-success" aria-hidden /><span className="truncate">{m.rights.holder}</span></span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
  const usedFields = [...new Set(doc.pages.flatMap((p) => p.layers.flatMap((l) => (l.kind === "field" ? [l.field] : []))))]
  const fieldCard = (f: DesignFieldKey, insert: boolean) => {
    const v = resolveField(f, brand, listing, { issue })
    const sourced = DESIGN_SOURCED_FIELDS.has(f)
    const state = v ? "verified" : sourced ? "export" : "held"
    return (
      <li key={`${insert ? "i" : "u"}:${f}`} className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-vip-porcelain">{DESIGN_FIELDS[f]}</span>
          <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${state === "verified" ? "bg-vip-success/25 text-emerald-200" : state === "export" ? "bg-vip-blue/25 text-sky-200" : "bg-vip-caution/25 text-vip-champagne"}`}>{state === "verified" ? "Verified" : state === "export" ? "Read at export" : "Held"}</span>
        </div>
        <p className={`mt-1 text-xs ${v ? "text-white/85" : "text-white/55"}`}>{v ?? (sourced ? "Printed only from a dated, sourced reading — blank if there is none." : "No value on file. Nothing is printed in its place; the export waits until the record has it.")}</p>
        <p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[10px] text-white/50"><Link2 className="h-3 w-3 shrink-0" aria-hidden /><span className="truncate">{fieldSource(f)}</span>{v && readAt ? <><Clock className="ml-1.5 h-3 w-3 shrink-0" aria-hidden />read {clock(readAt)}</> : null}</p>
        {insert ? <button type="button" onClick={() => addField(f)} className={`${btnSmall} mt-2`}><Plus className="h-3.5 w-3.5" aria-hidden />Place on the page</button> : null}
      </li>
    )
  }
  const dataPanel = (
    <div className="space-y-5">
      <PanelSection title="Records this design reads">
        <label className="block text-xs text-white/65">Listing
          <select aria-label="Listing the data fields use" value={doc.bindings.listingId ?? ""} onChange={(e) => apply({ ...doc, bindings: { ...doc.bindings, listingId: e.target.value || null } })} className={`${inputCls} mt-1`}>
            <option value="">No listing (agent and brand fields only)</option>
            {opened.listings.map((l) => <option key={l.id} value={l.id}>{[l.address, l.city].filter(Boolean).join(", ") || "Listing without an address"}</option>)}
          </select>
        </label>
        {printsIssue ? (
          <label className="mt-2 block text-xs text-white/65">Newsletter issue
            <select aria-label="Newsletter issue this design is for" value={doc.bindings.issueId ?? ""} onChange={(e) => apply({ ...doc, bindings: { ...doc.bindings, issueId: e.target.value || null } })} className={`${inputCls} mt-1`}>
              <option value="">Choose the newsletter issue</option>
              {opened.issues.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
            <span className="mt-1 block text-[11px] text-white/50">{opened.issues.length ? "The issue line prints from the issue's own record." : "No newsletter issue yet. Create the issue first, then choose it here."}</span>
          </label>
        ) : null}
      </PanelSection>
      {usedFields.length ? (() => {
        const verified = usedFields.filter((f) => resolveField(f, brand, listing, { issue })).length
        const atExport = usedFields.filter((f) => !resolveField(f, brand, listing, { issue }) && DESIGN_SOURCED_FIELDS.has(f)).length
        const held = usedFields.length - verified - atExport
        return (
          <PanelSection title={`Fields on this design (${usedFields.length})`}>
            <div className="mb-2 rounded-lg border border-white/[0.07] bg-black/20 p-2.5">
              <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
                <span className="bg-vip-success" style={{ width: `${(verified / usedFields.length) * 100}%` }} />
                <span className="bg-vip-blue" style={{ width: `${(atExport / usedFields.length) * 100}%` }} />
                <span className="bg-vip-caution" style={{ width: `${(held / usedFields.length) * 100}%` }} />
              </div>
              <p className="mt-2 text-[11px] text-white/70">{verified} verified · {atExport} read at export · {held} held{held ? " — a held field prints nothing until its record has a value" : ""}</p>
            </div>
            <ul className="space-y-1.5">{usedFields.map((f) => fieldCard(f, false))}</ul>
          </PanelSection>
        )
      })() : null}
      <PanelSection title="Place a field">
        <ul className="space-y-1.5">{(Object.keys(DESIGN_FIELDS) as DesignFieldKey[]).filter((f) => !usedFields.includes(f)).map((f) => fieldCard(f, true))}</ul>
      </PanelSection>
    </div>
  )
  const brandPanel = (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-gradient-to-br from-white/[0.06] to-transparent p-3">
        <p className="font-display text-lg leading-tight text-vip-porcelain">{brand.displayName}</p>
        <p className="text-xs text-white/60">{brand.brokerageName}</p>
        <div className="mt-3 flex items-center gap-3">
          {brand.logoUrl ? <img src={brand.logoUrl} alt={`${brand.displayName} logo`} className="h-10 max-w-[140px] rounded bg-white object-contain p-1" /> : <span className="rounded border border-dashed border-white/20 px-2 py-1.5 text-[11px] text-white/60">No logo on file — add one in brand settings</span>}
        </div>
      </div>
      <PanelSection title="Colors">
        <ul className="grid grid-cols-3 gap-2">
          {(["brand:primary", "brand:secondary", "brand:accent"] as const).map((t) => (
            <li key={t}>
              <button type="button" disabled={!sel.length} onClick={() => patchSel((l) => (l.kind === "shape" ? (l.shape === "icon" || l.shape === "line" || l.shape === "frame" ? { ...l, stroke: t } : { ...l, fill: t, gradient: null }) : l.kind === "text" || l.kind === "field" ? { ...l, color: t } : l))} title={sel.length ? `Use ${COLOR_TOKEN_LABEL[t]} on the selection` : COLOR_TOKEN_LABEL[t]} className={`block w-full rounded-lg border border-white/10 p-1.5 text-left disabled:cursor-default ${ringCls}`}>
                <span className="block h-10 rounded-md" style={{ background: resolveColor(t, brand) ?? "#000" }} />
                <span className="mt-1 block text-[11px] capitalize text-white/80">{COLOR_TOKEN_LABEL[t].replace("Brand ", "")}</span>
                <span className="block text-[10px] tabular-nums tracking-wide text-white/50">{(resolveColor(t, brand) ?? "").toUpperCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      </PanelSection>
      <PanelSection title="Brand gradients">
        <ul className="grid grid-cols-2 gap-2">
          {GRADIENT_PRESETS.map((g) => (
            <li key={g.label}>
              <button type="button" onClick={() => { if (sel.some((id) => layersById.get(id)?.kind === "shape")) patchSel((l) => (l.kind === "shape" && l.shape !== "icon" && l.shape !== "line" ? { ...l, gradient: g.g } : l)); else { const l = freshLayer("gradient"); if (l && l.kind === "shape") insertLayer({ ...l, gradient: g.g, name: g.label }) } }} className={`block w-full rounded-lg border border-white/10 p-1.5 text-left hover:border-vip-champagne/50 ${ringCls}`}>
                <span className="block h-9 rounded-md ring-1 ring-inset ring-white/10" style={{ background: `${gradientCss(g.g, brand)}, repeating-conic-gradient(#ffffff14 0 25%, transparent 0 50%) 0 0 / 10px 10px` }} />
                <span className="mt-1 block text-[11px] text-white/80">{g.label}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-white/50">Applies to the selected shape, or adds an overlay when none is selected.</p>
      </PanelSection>
      <PanelSection title="Type">
        <div className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-white/[0.03] p-3" style={{ fontFamily: "Inter, sans-serif" }}>
          <span className="text-4xl font-semibold leading-none text-vip-porcelain" aria-hidden>Aa</span>
          <span><span className="block text-sm font-medium text-vip-porcelain">Inter</span><span className="block text-[11px] text-white/55">Regular, bold and italic — embedded in every PDF, so print matches the screen</span></span>
        </div>
        {brand.fontFamily ? <p className="mt-1 text-xs text-white/60">Your brand kit names {brand.fontFamily}; printed pieces set in Inter with the Newsreader serif for display lines, so the PDF carries the fonts it shows.</p> : null}
      </PanelSection>
      <PanelSection title="Compliance imprint">
        <p className="text-xs leading-relaxed text-white/70">{brand.licenseLine ?? brand.brokerageLicenseLine ?? "No License # on file — a print piece will not export until one is added."}</p>
        <p className="mt-1 text-xs text-white/55">{brand.fairHousing}</p>
      </PanelSection>
      <button type="button" onClick={() => apply(applyBrandKit(doc))} className={`${btnPrimary} w-full justify-center`}><Palette className="h-4 w-4" aria-hidden />Apply the brand kit to every page</button>
    </div>
  )

  // ── the inspector ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const swatchRow = (value: DesignColor | null | undefined, set: (c: DesignColor | null) => void, allowNone = false, label = "Color") => <Swatches label={label} value={value ?? null} brand={brand} allowNone={allowNone} onChange={set} />
  const textControls = (l: TextL | FieldL) => {
    const st = currentStyle(l)
    const set = (s: TextStyle) => (l.kind === "text" ? styleText(l, s) : styleField(l, s))
    const ranged = l.kind === "text" && editing === l.id && !!textRange && textRange.end > textRange.start
    return (
      <div className="space-y-3">
        {l.kind === "text" ? <p className="rounded-md bg-white/[0.04] px-2 py-1.5 text-[11px] text-white/65">{ranged ? `Styling ${textRange!.end - textRange!.start} selected character${textRange!.end - textRange!.start === 1 ? "" : "s"}` : editing === l.id ? "Select words on the page to style just those" : "Double-click the words on the page to edit them in place"}</p> : null}
        <div className="flex items-center gap-1.5">
          <NumberField label="Size" value={st.size} min={4} max={400} step={0.5} onChange={(v) => set({ size: v })} />
          <button type="button" aria-label="Bold" aria-pressed={st.bold} onClick={() => set({ bold: !st.bold })} className={`${btnToggle} ${st.bold ? toggleOn : ""}`}><Bold className="h-4 w-4" aria-hidden /></button>
          <button type="button" aria-label="Italic" aria-pressed={st.italic} onClick={() => set({ italic: !st.italic })} className={`${btnToggle} ${st.italic ? toggleOn : ""}`}><Italic className="h-4 w-4" aria-hidden /></button>
          {l.kind === "text" ? <button type="button" aria-label="All capitals" aria-pressed={!!l.caps} onClick={() => patch(l.id, (x) => (x.kind === "text" ? { ...x, caps: !x.caps } : x))} className={`${btnToggle} ${l.caps ? toggleOn : ""}`}><CaseUpper className="h-4 w-4" aria-hidden /></button> : null}
        </div>
        {swatchRow(st.color, (c) => set({ color: c ?? "ink" }))}
        <Slider label="Letter spacing" value={st.tracking} min={-50} max={400} step={5} unit="" onChange={(v) => set({ tracking: v })} />
        {l.kind === "text" ? <Slider label="Line height" value={l.lineHeight ?? 1.25} min={0.9} max={2.2} step={0.05} unit="×" onChange={(v) => patch(l.id, (x) => (x.kind === "text" ? { ...x, lineHeight: v } : x), `lh:${l.id}`)} /> : null}
        {/* ZT2: the face — Inter for words and facts, the Newsreader serif (regular weight) for display lines; both print embedded */}
        <Seg label="Typeface" value={l.face === "display" ? "display" : "text"} options={DESIGN_FACES.map((f): [string, string] => [f, FACE_LABEL[f]])} onChange={(v) => patch(l.id, (x) => (x.kind === "text" || x.kind === "field" ? (v === "display" ? { ...x, face: "display" as const, bold: false } : (() => { const { face: _f, ...rest } = x; void _f; return rest as typeof x })()) : x))} />
        <Seg label="Alignment" value={l.align ?? "left"} options={[["left", <AlignLeft key="l" className="h-4 w-4" aria-label="Left" />], ["center", <AlignCenter key="c" className="h-4 w-4" aria-label="Center" />], ["right", <AlignRight key="r" className="h-4 w-4" aria-label="Right" />]]} onChange={(a) => patch(l.id, (x) => (x.kind === "text" || x.kind === "field" ? { ...x, align: a as "left" | "center" | "right" } : x))} />
      </div>
    )
  }
  const designTab = !single ? null : (
    <div className="space-y-5">
      {single.kind === "imprint" ? <p className="flex gap-2 rounded-lg border border-vip-champagne/25 bg-vip-champagne/10 p-3 text-xs leading-relaxed text-white/80"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vip-champagne" aria-hidden />The compliance imprint is locked: your brokerage, License #, the Equal Housing Opportunity mark and the disclaimers this piece type needs. It cannot be hidden, moved, covered or removed.</p> : null}
      {single.kind === "text" ? (
        <>
          <PanelSection title="Words">
            <textarea value={single.text} maxLength={DESIGN_LIMITS.textChars} aria-label="Text" onChange={(e) => patch(single.id, (l) => (l.kind === "text" ? retextRuns(l, e.target.value) : l), `type:${single.id}`)} rows={4} className={`${inputCls} h-auto py-1.5 leading-snug`} />
          </PanelSection>
          <PanelSection title="Type">{textControls(single)}</PanelSection>
          {(() => {
            const f = textFit(single)
            return f.fits ? <p className="flex items-center gap-2 text-xs text-white/60"><Check className="h-3.5 w-3.5 text-vip-success" aria-hidden />The words fit their box ({f.lines} line{f.lines === 1 ? "" : "s"}).</p> : (
              <div role="status" className="rounded-lg border border-vip-caution/40 bg-vip-caution/15 p-3">
                <p className="flex items-center gap-2 text-xs font-medium text-vip-porcelain"><TriangleAlert className="h-3.5 w-3.5 text-vip-champagne" aria-hidden />The words run {Math.ceil(f.over)} pt past the bottom of the box</p>
                <div className="mt-2 flex gap-1.5">
                  <button type="button" onClick={() => patch(single.id, (l) => (l.kind === "text" ? fitTextToBox(l) : l))} className={btnSmall}>Fit text</button>
                  <button type="button" onClick={() => patch(single.id, (l) => ({ ...l, h: Math.ceil(f.needed + 1) }))} className={btnSmall}>Grow the box</button>
                </div>
              </div>
            )
          })()}
        </>
      ) : null}
      {single.kind === "field" ? (
        <>
          <PanelSection title="Data">
            <label className="block text-xs text-white/65">Shows the record&apos;s
              <select value={single.field} onChange={(e) => patch(single.id, (l) => (l.kind === "field" ? { ...l, field: e.target.value as DesignFieldKey } : l))} className={`${inputCls} mt-1`}>
                {Object.entries(DESIGN_FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <ul className="mt-2">{fieldCard(single.field, false)}</ul>
            <label className="mt-2 block text-xs text-white/65">Words before it (optional)<input value={single.prefix ?? ""} maxLength={40} onChange={(e) => patch(single.id, (l) => (l.kind === "field" ? { ...l, prefix: e.target.value } : l), `prefix:${single.id}`)} className={`${inputCls} mt-1`} /></label>
          </PanelSection>
          <PanelSection title="Type">{textControls(single)}</PanelSection>
        </>
      ) : null}
      {single.kind === "image" && single.role === "logo" ? <p className="rounded-lg bg-white/[0.04] p-3 text-xs text-white/75">{brand.logoUrl ? "This is your brand kit's approved logo. Another logo cannot be placed here." : "Your brand kit has no logo yet — add one in brand settings, or hide this layer."}</p> : null}
      {single.kind === "image" && single.role === "photo" ? (
        <>
          <PanelSection title="Photo">
            <button type="button" onClick={() => setPanel("photos")} className={`${btnSmall} w-full justify-center`}><Images className="h-3.5 w-3.5" aria-hidden />Replace from your library</button>
            <p className="mt-2 text-[11px] text-white/55">Source and rights: {single.rights ? `${single.rights.basis.replace(/_/g, " ")} · ${single.rights.holder}` : single.assetRef ? "recorded on your media record (confirmed when saved)" : "no photo chosen"}</p>
          </PanelSection>
          <PanelSection title="Crop and frame">
            <Seg label="Fit" value={single.fit} options={[["cover", "Fill the frame"], ["contain", "Whole photo"]]} onChange={(v) => patch(single.id, (l) => (l.kind === "image" ? { ...l, fit: v as "cover" | "contain" } : l))} />
            {single.fit === "cover" ? (
              <div className="mt-3 space-y-3">
                <Slider label="Zoom" value={single.zoom ?? 1} min={1} max={4} step={0.05} unit="×" onChange={(v) => patch(single.id, (l) => (l.kind === "image" ? { ...l, zoom: v } : l), `zoom:${single.id}`)} />
                <FocalPoint src={single.src} x={single.focusX ?? 0.5} y={single.focusY ?? 0.5} onChange={(x, y) => patch(single.id, (l) => (l.kind === "image" ? { ...l, focusX: x, focusY: y } : l), `focus:${single.id}`)} />
              </div>
            ) : null}
            <p className="mb-1.5 mt-3 text-xs text-white/65">Frame</p>
            <div role="group" aria-label="Frame" className="flex gap-1">
              {IMAGE_MASKS.map((m) => (
                <button key={m} type="button" aria-pressed={(single.mask ?? "rect") === m} title={MASK_LABEL[m]} aria-label={MASK_LABEL[m]} onClick={() => patch(single.id, (l) => (l.kind === "image" ? { ...l, mask: m as DesignMask } : l))} className={`${btnToggle} h-10 min-w-0 flex-1 ${(single.mask ?? "rect") === m ? toggleOn : ""}`}>
                  <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden><path d={m === "rect" ? "M3 4h14v12H3z" : m === "rounded" ? "M7 4h6a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" : m === "circle" ? "M10 3a7 7 0 1 1 0 14a7 7 0 1 1 0-14z" : m === "ellipse" ? "M10 5c4.4 0 8 2.2 8 5s-3.6 5-8 5s-8-2.2-8-5s3.6-5 8-5z" : "M4 17V9a6 6 0 0 1 12 0v8z"} fill="currentColor" /></svg>
                </button>
              ))}
            </div>
            {single.mask === "rounded" ? <div className="mt-3"><Slider label="Corner" value={single.maskRadius ?? Math.round(Math.min(single.w, single.h) * 0.12)} min={0} max={Math.round(Math.min(single.w, single.h) / 2)} step={1} unit=" pt" onChange={(v) => patch(single.id, (l) => (l.kind === "image" ? { ...l, maskRadius: v } : l), `radius:${single.id}`)} /></div> : null}
          </PanelSection>
          <PanelSection title="Description for screen readers"><input value={single.alt ?? ""} maxLength={160} aria-label="Description for screen readers" onChange={(e) => patch(single.id, (l) => (l.kind === "image" ? { ...l, alt: e.target.value } : l), `alt:${single.id}`)} className={inputCls} /></PanelSection>
        </>
      ) : null}
      {single.kind === "shape" ? <ShapeControls l={single} brand={brand} set={(f, key) => patch(single.id, (l) => (l.kind === "shape" ? f(l) : l), key ?? null)} /> : null}
      {single.kind === "qr" ? (
        <PanelSection title="QR code">
          <p className="text-xs leading-relaxed text-white/70">{single.scanUrl ? `Placed: scans to ${single.scanUrl} → ${single.destinationUrl ?? "unknown"}` : "Not placed yet. A QR code is minted for this design by the platform's one QR registry and tracked — never a pasted image."}</p>
          <label className="mt-2 block text-xs text-white/65">Where it should go (https)<input value={qrDest} onChange={(e) => setQrDest(e.target.value)} placeholder="https://" className={`${inputCls} mt-1`} /></label>
          <button type="button" onClick={() => void doQr()} disabled={!!busy || !/^https:\/\//.test(qrDest.trim())} className={`${btnPrimary} mt-2 w-full justify-center`}>{busy === "qr" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <QrCode className="h-4 w-4" aria-hidden />}{single.scanUrl ? "Place a new code" : "Place QR code"}</button>
        </PanelSection>
      ) : null}
      {single.kind !== "imprint" ? <PanelSection title="Layer name"><input value={single.name} maxLength={60} aria-label="Layer name" onChange={(e) => patch(single.id, (l) => ({ ...l, name: e.target.value }), `name:${single.id}`)} className={inputCls} /></PanelSection> : null}
    </div>
  )
  const box = single ? { x: single.x, y: single.y, w: single.w, h: single.h } : selBounds
  const lockedSel = sel.length > 0 && editable.length === 0
  // what align and distribute act on: a whole group counts once, as alignLayers moves it (one unit aligns to the page)
  const selUnits = new Set(editable.map((id) => { const l = layersById.get(id); return l?.groupId ? `g:${l.groupId}` : id })).size
  const arrangeTab = !box ? null : (
    <div className="space-y-5">
      <PanelSection title={single ? "Position and size" : `Selection · ${sel.length} layers`}>
        <div className="grid grid-cols-2 gap-2">
          {(["x", "y", "w", "h"] as const).map((k) => <NumberField key={k} label={k === "w" ? "W" : k === "h" ? "H" : k.toUpperCase()} value={Math.round(box[k] * 10) / 10} step={1} disabled={lockedSel} onChange={(v) => setBox(k, v)} wide />)}
          {single && single.kind !== "qr" && single.kind !== "imprint" ? <NumberField label="Turn" value={Math.round((single.rotation ?? 0) * 10) / 10} step={1} min={-180} max={180} unit="°" disabled={lockedSel} onChange={(v) => apply(setRotation(doc, pageIndex, single.id, v), `rot:${single.id}`)} wide /> : null}
          <button type="button" aria-pressed={aspectLock} onClick={() => setAspectLock(!aspectLock)} className={`${btnToggle} h-8 w-full gap-1.5 text-xs ${aspectLock ? toggleOn : ""}`}>{aspectLock ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}Keep proportions</button>
        </div>
      </PanelSection>
      <PanelSection title={selUnits > 1 ? "Align to the selection" : "Align to the page"}>
        <div role="group" aria-label="Align" className="flex gap-1">
          {([["left", AlignStartVertical, "Align left"], ["center", AlignCenterVertical, "Align centers"], ["right", AlignEndVertical, "Align right"], ["top", AlignStartHorizontal, "Align top"], ["middle", AlignCenterHorizontal, "Align middles"], ["bottom", AlignEndHorizontal, "Align bottom"]] as const).map(([how, Icon, label]) => (
            <button key={how} type="button" onClick={() => doAlign(how)} disabled={lockedSel} aria-label={label} title={label} className={`${btnToggle} min-w-0 flex-1 max-lg:h-10`}><Icon className="h-4 w-4" aria-hidden /></button>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1">
          <button type="button" onClick={() => doDistribute("x")} disabled={selUnits < 3 || lockedSel} className={btnSmall}><AlignHorizontalDistributeCenter className="h-3.5 w-3.5" aria-hidden />Space across</button>
          <button type="button" onClick={() => doDistribute("y")} disabled={selUnits < 3 || lockedSel} className={btnSmall}><AlignVerticalDistributeCenter className="h-3.5 w-3.5" aria-hidden />Space down</button>
        </div>
      </PanelSection>
      <PanelSection title="Stacking">
        <div role="group" aria-label="Arrange" className="flex gap-1">
          <button type="button" onClick={() => doOrder("up")} aria-label="Bring forward" title="Bring forward" className={`${btnToggle} min-w-0 flex-1 max-lg:h-10`}><ChevronUp className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => doOrder("down")} aria-label="Send backward" title="Send backward" className={`${btnToggle} min-w-0 flex-1 max-lg:h-10`}><ChevronDown className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => doOrder("front")} aria-label="Bring to front" title="Bring to front" className={`${btnToggle} min-w-0 flex-1 max-lg:h-10`}><ChevronsUp className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => doOrder("back")} aria-label="Send to back" title="Send to back" className={`${btnToggle} min-w-0 flex-1 max-lg:h-10`}><ChevronsDown className="h-4 w-4" aria-hidden /></button>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1">
          <button type="button" onClick={doGroup} disabled={!selGroup && sel.length < 2} className={btnSmall}>{selGroup ? <Ungroup className="h-3.5 w-3.5" aria-hidden /> : <Group className="h-3.5 w-3.5" aria-hidden />}{selGroup ? "Ungroup" : "Group"}</button>
          <button type="button" onClick={doDuplicate} className={btnSmall}><Copy className="h-3.5 w-3.5" aria-hidden />Duplicate</button>
          <button type="button" onClick={doLock} disabled={selLayers.some((l) => l.kind === "imprint")} className={btnSmall}>{selLayers.every((l) => l.locked) ? <LockOpen className="h-3.5 w-3.5" aria-hidden /> : <Lock className="h-3.5 w-3.5" aria-hidden />}{selLayers.every((l) => l.locked) ? "Unlock" : "Lock"}</button>
          <button type="button" onClick={doHide} disabled={selLayers.some((l) => l.kind === "imprint")} className={btnSmall}>{selLayers.every((l) => l.hidden) ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}{selLayers.every((l) => l.hidden) ? "Show" : "Hide"}</button>
          <button type="button" onClick={doDelete} disabled={!editable.length} className={`${btnSmall} col-span-2 text-red-200 hover:bg-red-400/10`}><Trash2 className="h-3.5 w-3.5" aria-hidden />Delete</button>
        </div>
      </PanelSection>
    </div>
  )
  // several layers share position, order, opacity and blend — their words and colours are each layer's own
  const inspectorTabs: ReadonlyArray<"design" | "arrange" | "effects"> = single ? ["design", "arrange", "effects"] : ["arrange", "effects"]
  const shownTab = inspectorTabs.includes(tab) ? tab : "arrange"
  const fadeable = selLayers.filter((l) => l.kind !== "qr" && l.kind !== "imprint")
  const effectsTab = !fadeable.length ? <p className="text-xs text-white/60">A QR code and the compliance imprint always print full strength and unblended — a scanner and a regulator both need them plain.</p> : (
    <div className="space-y-5">
      <PanelSection title="Opacity">
        <Slider label="Opacity" value={Math.round((fadeable[0].opacity ?? 1) * 100)} min={5} max={100} step={1} unit="%" onChange={(v) => patchSel((l) => { if (l.kind === "qr" || l.kind === "imprint") return l; if (v >= 100) { const { opacity: _o, ...rest } = l; void _o; return rest as DesignLayer } return { ...l, opacity: v / 100 } }, "opacity:sel")} />
      </PanelSection>
      <PanelSection title="Blend">
        <div role="radiogroup" aria-label="Blend mode" className="grid grid-cols-3 gap-1.5">
          {DESIGN_BLEND_MODES.map((b, i, all) => {
            const on = (fadeable[0].blend ?? "normal") === b
            const blendTo = (nb: DesignBlend) => patchSel((l) => { if (l.kind === "qr" || l.kind === "imprint") return l; if (nb === "normal") { const { blend: _b, ...rest } = l; void _b; return rest as DesignLayer } return { ...l, blend: nb } })
            return (
              <button key={b} type="button" role="radio" aria-checked={on} tabIndex={rovingStop(all.indexOf(fadeable[0].blend ?? "normal"), i)} onKeyDown={(e) => radioKeyDown(e, i, all.length, (j) => blendTo(all[j]))} onClick={() => blendTo(b)} className={`rounded-lg border p-1.5 text-left ${on ? "border-vip-champagne/70 bg-vip-champagne/10" : "border-white/10 bg-white/[0.02] hover:border-white/25"} ${ringCls}`}>
                <span aria-hidden className="relative block h-10 overflow-hidden rounded-md" style={{ background: `linear-gradient(135deg, ${resolveColor("brand:secondary", brand) ?? "#c2a060"} 0%, ${resolveColor("brand:primary", brand) ?? "#0b3d5c"} 100%)` }}>
                  <span className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: resolveColor("brand:accent", brand) ?? "#2f8f83", mixBlendMode: b === "normal" ? undefined : b }} />
                </span>
                <span className={`mt-1 block text-[11px] ${on ? "text-vip-champagne" : "text-white/75"}`}>{BLEND_LABEL[b]}</span>
              </button>
            )
          })}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">Only the modes the PDF and the PNG both draw the same way are offered.</p>
      </PanelSection>
    </div>
  )
  const documentInspector = (
    <div className="space-y-5">
      {/* round QZ (lane FD): "Fix N issues" in the top bar scrolls here and focuses it */}
      <div id="ds-export-check" tabIndex={-1} className="scroll-mt-4 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-vip-champagne">
      {/* round QZ pass 2 (lane FQ2): the blocker count was said four times at 1440 ("Fix 6 issues", this heading, this sentence and
          the print check's pill — reviewer S2). It is said by the top bar's Fix button and the print check's pill; here the heading
          and the sentence point to the list */}
      <PanelSection title={errorCount ? `Before it can export · ${errorCount}` : printBlockers ? "Before it can export" : issues.length ? `Notes · ${issues.length}` : "Ready to export"}>
        {issues.length ? <ul className="space-y-1.5">{issues.slice(0, 10).map((x, i) => <li key={i} className="flex gap-2 text-xs leading-relaxed text-white/80"><TriangleAlert className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${i < errorCount ? "text-red-300" : "text-vip-champagne"}`} aria-hidden />{x.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}</ul> : printBlockers ? <p className="flex items-center gap-2 text-xs text-white/75"><TriangleAlert className="h-3.5 w-3.5 shrink-0 text-red-300" aria-hidden />The print check below lists what to fix before it can export.</p> : <p className="flex items-center gap-2 text-xs text-white/75"><ShieldCheck className="h-4 w-4 text-vip-success" aria-hidden />Every check the export runs passes on this screen.</p>}
        {/* PRINT QA (round Z, lane ZT): the same findings the save, the approval and the export read; a click jumps to the layer. */}
        {doc && brand ? <div className="mt-3" onClick={(e) => { const b = (e.target as HTMLElement).closest("[data-qa-page]"); if (b) { setPageIndex(Number(b.getAttribute("data-qa-page")) || 0); const lid = b.getAttribute("data-qa-layer"); setSel(lid ? [lid] : []) } }} dangerouslySetInnerHTML={{ __html: qaHtml }} /> : null}
      </PanelSection>
      </div>
      <PanelSection title="Page">
        <p className="text-sm text-vip-porcelain">{page.name}</p>
        <p className="text-xs text-white/55">{size.label}{size.print ? " · 0.125 in bleed" : ""}{designFolds(doc.size, pageIndex).length ? ` · ${designFolds(doc.size, pageIndex).length} folds` : ""}</p>
        <div className="mt-2">{swatchRow(page.background, (c) => apply({ ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...p, background: c ?? "white" } : p)) }), false, "Background")}</div>
      </PanelSection>
      <PanelSection title="Approval">
        <p className="flex items-center gap-2 text-sm text-vip-porcelain"><BadgeCheck className="h-4 w-4 text-vip-champagne" aria-hidden />{approvalWord}</p>
        {/* not gold while the export has blockers — "Fix N issues" is the one primary then */}
        <button type="button" onClick={() => void doApproval()} disabled={!!busy || opened.approval === "awaiting_approval"} className={`${exportBlockers ? btnGhost : btnPrimary} mt-2 w-full justify-center`}>{busy === "approval" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Request approval</button>
        <p className="mt-1.5 text-[11px] text-white/50">Your approver decides it in the Command Center; an edit after approval re-opens it.</p>
      </PanelSection>
      <PanelSection title="History">
        <ul className="space-y-2 text-xs text-white/75">
          <li className="flex gap-2"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/45" aria-hidden />Saved as revision {opened.revision}{opened.savedAt ? ` · ${when(opened.savedAt)}` : ""}</li>
          {opened.exports.length ? <li className="flex gap-2"><Download className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/45" aria-hidden />Last export: {opened.exports[opened.exports.length - 1].format.toUpperCase()} of revision {opened.exports[opened.exports.length - 1].revision} · {when(opened.exports[opened.exports.length - 1].at)}</li> : null}
          {opened.lastMerge ? <li className="flex gap-2"><GitMerge className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/45" aria-hidden />{opened.lastMerge.mode === "merge" ? "Merged" : "Kept one save over"} revision {opened.lastMerge.theirsRevision} · {when(opened.lastMerge.at)}</li> : null}
        </ul>
        <button type="button" onClick={() => setVersionsOpen(true)} className={`${btnSmall} mt-3 w-full justify-center`}><History className="h-3.5 w-3.5" aria-hidden />{opened.versions.length ? `${opened.versions.length} version${opened.versions.length === 1 ? "" : "s"} — compare or restore` : "Name a version"}</button>
      </PanelSection>
      <PanelSection title="Save as a template">
        <div className="flex gap-1.5">
          <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={80} placeholder="Template name" aria-label="Template name" className={inputCls} />
          <button type="button" onClick={() => void doTemplate()} disabled={!templateName.trim() || !!busy} className={btnSmall}><LayoutTemplate className="h-3.5 w-3.5" aria-hidden />Save</button>
        </div>
      </PanelSection>
    </div>
  )

  // ── the floating context toolbar ─────────────────────────────────────────────────────────────────────────────────────────
  const tbText = singleText ?? (selected && selected.kind === "field" ? selected : null)
  // the context toolbar floats at the foot of the canvas, over the dark surround — it never covers the layer it acts on, nor the
  // rotate handle above a selection
  const contextBar = sel.length && !gesturing ? (
    <div data-chrome role="toolbar" aria-label="Selection tools" className="absolute bottom-[116px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-white/10 bg-vip-ink/95 p-1 shadow-2xl shadow-black/50 backdrop-blur" onPointerDown={(e) => e.preventDefault()}>
      {tbText ? (() => {
        const st = currentStyle(tbText)
        const set = (s: TextStyle) => (tbText.kind === "text" ? styleText(tbText, s) : styleField(tbText, s))
        return (
          <>
            <button type="button" aria-label="Smaller type" onClick={() => set({ size: Math.max(4, Math.round((st.size - 1) * 2) / 2) })} className={btnTb}><Minus className="h-3.5 w-3.5" aria-hidden /></button>
            <span className="w-9 text-center text-xs tabular-nums text-white/85">{Math.round(st.size * 10) / 10}</span>
            <button type="button" aria-label="Larger type" onClick={() => set({ size: Math.min(400, Math.round((st.size + 1) * 2) / 2) })} className={btnTb}><Plus className="h-3.5 w-3.5" aria-hidden /></button>
            <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
            <button type="button" aria-label="Bold" aria-pressed={st.bold} onClick={() => set({ bold: !st.bold })} className={`${btnTb} ${st.bold ? "bg-white/10 text-vip-champagne" : ""}`}><Bold className="h-4 w-4" aria-hidden /></button>
            <button type="button" aria-label="Italic" aria-pressed={st.italic} onClick={() => set({ italic: !st.italic })} className={`${btnTb} ${st.italic ? "bg-white/10 text-vip-champagne" : ""}`}><Italic className="h-4 w-4" aria-hidden /></button>
            {(["brand:primary", "brand:accent", "ink", "white"] as const).map((c) => <button key={c} type="button" aria-label={`Color: ${COLOR_TOKEN_LABEL[c]}`} aria-pressed={st.color === c} onClick={() => set({ color: c })} className={`${btnTb}`}><span className={`h-4 w-4 rounded-full ring-1 ring-white/25 ${st.color === c ? "outline outline-2 outline-offset-1 outline-vip-champagne" : ""}`} style={{ background: resolveColor(c, brand) ?? "#000" }} /></button>)}
            {tbText.kind === "text" ? <button type="button" onClick={() => (editing === tbText.id ? endEdit() : beginEdit(tbText.id))} className={`${btnTb} w-auto px-2 text-xs`}>{editing === tbText.id ? "Done" : "Edit"}</button> : null}
            <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
          </>
        )
      })() : null}
      {selected && selected.kind === "image" && selected.role === "photo" ? <><button type="button" onClick={() => { setTab("design"); setPanel("photos") }} className={`${btnTb} w-auto gap-1 px-2 text-xs`}><Images className="h-3.5 w-3.5" aria-hidden />Replace</button><button type="button" onClick={() => patch(selected.id, (l) => (l.kind === "image" ? { ...l, mask: IMAGE_MASKS[(IMAGE_MASKS.indexOf(l.mask ?? "rect") + 1) % IMAGE_MASKS.length] } : l))} className={`${btnTb} w-auto gap-1 px-2 text-xs`}><Scan className="h-3.5 w-3.5" aria-hidden />{MASK_LABEL[selected.mask ?? "rect"]}</button><span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden /></> : null}
      {selected && selected.kind === "shape" && selected.shape !== "icon" && selected.shape !== "line" ? <><button type="button" onClick={() => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, gradient: l.gradient ? null : GRADIENT_PRESETS[1].g } : l))} aria-pressed={!!selected.gradient} className={`${btnTb} w-auto gap-1 px-2 text-xs ${selected.gradient ? "text-vip-champagne" : ""}`}><Diamond className="h-3.5 w-3.5" aria-hidden />Gradient</button><span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden /></> : null}
      <button type="button" onClick={doGroup} disabled={!selGroup && sel.length < 2} aria-label={selGroup ? "Ungroup" : "Group"} title={selGroup ? "Ungroup (Ctrl+Shift+G)" : "Group (Ctrl+G)"} className={btnTb}>{selGroup ? <Ungroup className="h-4 w-4" aria-hidden /> : <Group className="h-4 w-4" aria-hidden />}</button>
      <button type="button" onClick={doDuplicate} aria-label="Duplicate" title="Duplicate (Ctrl+D)" className={btnTb}><Copy className="h-4 w-4" aria-hidden /></button>
      <button type="button" onClick={doLock} disabled={selLayers.some((l) => l.kind === "imprint")} aria-label={lockedSel ? "Unlock" : "Lock"} title="Lock (Ctrl+L)" className={btnTb}>{lockedSel ? <LockOpen className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}</button>
      <button type="button" onClick={doDelete} disabled={!editable.length} aria-label="Delete" title="Delete" className={`${btnTb} hover:text-red-300`}><Trash2 className="h-4 w-4" aria-hidden /></button>
    </div>
  ) : null

  const rail: Array<[Panel, string, ReactNode]> = [["add", "Add", <Plus key="a" className="h-5 w-5" aria-hidden />], ["layers", "Layers", <Layers key="l" className="h-5 w-5" aria-hidden />], ["photos", "Photos", <Images key="p" className="h-5 w-5" aria-hidden />], ["data", "Data", <Database key="d" className="h-5 w-5" aria-hidden />], ["brand", "Brand", <Palette key="b" className="h-5 w-5" aria-hidden />]]
  const panelTitle: Record<Panel, string> = { add: "Add to the page", layers: "Layers", photos: "Your photos", data: "Verified data", brand: "Brand kit" }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ds-dialog-title" className="fixed inset-0 z-50 flex flex-col bg-vip-midnight text-vip-porcelain antialiased" onKeyDown={onCanvasKey}>
      <style>{INTER_FACE}</style>
      {/* top bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-white/[0.08] bg-vip-ink px-3 py-2 sm:h-14 sm:flex-nowrap sm:py-0">
        <button type="button" onClick={onClose} aria-label="Close the Design Studio" className={btnIcon}><X className="h-5 w-5" aria-hidden /></button>
        <span className="mx-1 h-6 w-px bg-white/10" aria-hidden />
        <span className="flex items-center gap-2 pr-1">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-vip-champagne to-vip-champagne/75 text-vip-midnight shadow-inner" aria-hidden><Sparkles className="h-4 w-4" /></span>
          <span className="hidden min-[1400px]:block"><span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-vip-champagne">Design Studio</span>{brand?.brokerageName ? <span className="block max-w-[14rem] truncate text-[11px] text-white/65">{brand.brokerageName}</span> : null}</span>
        </span>
        <label className="sr-only" htmlFor="ds-title">Design title</label>
        <h2 id="ds-dialog-title" className="sr-only">{doc.title}</h2>
        <p className="sr-only" aria-live="polite">{kbFocus ? (sel.length === 1 && selected ? `Selected: ${selected.name}` : sel.length > 1 ? `${sel.length} layers selected` : "") : ""}</p>
        <input id="ds-title" value={doc.title} maxLength={DESIGN_LIMITS.title} onChange={(e) => apply({ ...doc, title: e.target.value }, "title")} className={`h-9 w-[min(24vw,340px)] min-w-0 truncate rounded-md border border-transparent bg-transparent px-2 font-display text-[17px] text-vip-porcelain hover:border-white/10 focus:border-vip-champagne/60 focus:bg-black/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-vip-champagne`} />
        <span className="hidden rounded-md bg-white/[0.06] px-2 py-1 text-[11px] text-white/65 2xl:inline">{DESIGN_ARTIFACT_TYPES[doc.artifactType]?.label ?? doc.artifactType} · {size.label}</span>
        <span className="mx-1 h-6 w-px bg-white/10" aria-hidden />
        <button type="button" onClick={undo} disabled={!hist.past.length} aria-label="Undo" title="Undo (Ctrl+Z)" className={btnIcon}><Undo2 className="h-4 w-4" aria-hidden /></button>
        <button type="button" onClick={redo} disabled={!hist.future.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" className={btnIcon}><Redo2 className="h-4 w-4" aria-hidden /></button>
        <span role="status" aria-live="polite" className="ml-1 inline-flex max-w-full shrink-0 items-center gap-2 truncate rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-white/80">
          <span className={`h-2 w-2 rounded-full ${pill[saveState].dot}`} aria-hidden />{pill[saveState].text}
          {saveState === "unsaved" || saveState === "refused" ? <button type="button" onClick={() => void flush()} className="font-medium text-vip-champagne hover:underline">Save now</button> : null}
          {saveState === "conflict" && !conflict ? <button type="button" onClick={() => void openDesign(opened.id)} className="font-medium text-vip-champagne hover:underline">Reload</button> : null}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <span className="hidden items-center gap-1.5 truncate rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-white/75 min-[1400px]:inline-flex"><BadgeCheck className="h-3.5 w-3.5 text-vip-champagne" aria-hidden />{approvalWord}</span>
          <button type="button" onClick={() => setCheat(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className={btnIcon}><Keyboard className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => { setVersionsOpen(!versionsOpen); setCompare(null) }} aria-pressed={versionsOpen} className={`${btnGhost} ${versionsOpen ? "border-vip-champagne/50 text-vip-champagne" : ""}`}><History className="h-4 w-4" aria-hidden />Versions</button>
          <button type="button" onClick={() => void doApproval()} disabled={!!busy || opened.approval === "awaiting_approval"} className={btnGhost}>{busy === "approval" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Request approval</button>
          <ExportControls layout="bar" blockers={exportBlockers} busy={busy} print={!!size.print} pageNumber={pageIndex + 1} onFix={fixIssues} onExport={(f) => void doExport(f)} menuOpen={exportMenu} onMenu={setExportMenu}
            last={opened.exports.length ? `Last: ${opened.exports[opened.exports.length - 1].format.toUpperCase()} of revision ${opened.exports[opened.exports.length - 1].revision} · ${when(opened.exports[opened.exports.length - 1].at)}` : null} />
        </span>
      </header>

      {message || serverErrors.length ? (
        <div className="shrink-0 border-b border-white/[0.06] bg-vip-ink/60 px-4 py-2 text-sm">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              {message ? <p role="status" className="text-white/85">{message}</p> : null}
              {serverErrors.length ? <ul role="alert" className={`space-y-0.5 text-xs ${saveState === "refused" || message?.includes("not") ? "text-red-200" : "text-vip-champagne"}`}>{serverErrors.map((x, i) => <li key={i}>{x.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}</ul> : null}
            </div>
            <button type="button" onClick={() => { setMessage(null); setServerErrors([]) }} aria-label="Dismiss" className={btnTiny}><X className="h-3.5 w-3.5" aria-hidden /></button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-visible">
        {/* tool rail — a strip across the top below lg (the stacked touch layout), a column from lg */}
        <nav aria-label="Studio panels" className="order-1 flex w-full shrink-0 flex-row items-center justify-around gap-1 border-b border-white/[0.08] bg-vip-ink py-1 lg:order-none lg:w-16 lg:flex-col lg:justify-start lg:border-b-0 lg:border-r lg:py-3">
          {rail.map(([id, label, icon]) => (
            <button key={id} type="button" onClick={() => setPanel(id)} aria-pressed={panel === id} className={`relative flex w-14 flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium ${panel === id ? "bg-white/[0.08] text-vip-champagne" : "text-white/60 hover:bg-white/[0.04] hover:text-vip-porcelain"} ${ringCls}`}>
              {panel === id ? <span aria-hidden className="absolute -left-1 top-2 bottom-2 w-0.5 rounded bg-vip-champagne" /> : null}
              {icon}{label}
            </button>
          ))}
        </nav>
        {/* left panel */}
        <aside aria-label={panelTitle[panel]} className="order-3 flex max-h-[70vh] w-full flex-col border-t border-white/[0.08] bg-vip-ink/70 lg:order-none lg:max-h-none lg:w-72 lg:shrink-0 lg:border-r lg:border-t-0">
          <h3 className="px-4 pb-2 pt-4 font-display text-base text-vip-porcelain">{panelTitle[panel]}</h3>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">{panel === "add" ? addPanel : panel === "layers" ? layersPanel : panel === "photos" ? photosPanel : panel === "data" ? dataPanel : brandPanel}</div>
        </aside>

        {/* canvas */}
        <main className="relative order-2 flex min-h-[60vh] min-w-0 flex-1 flex-col lg:order-none lg:min-h-0">
          <div ref={stageRef} className="relative min-h-0 flex-1 overflow-auto bg-vip-midnight [background-image:radial-gradient(rgba(255,255,255,0.07)_1px,transparent_1px)] [background-size:22px_22px]"
            onPointerDown={onStagePointerDown} onPointerMove={onStagePointerMove} onPointerUp={onStagePointerUp} onPointerCancel={onStagePointerUp} onPointerLeave={() => !gestureRef.current && setHoverId(null)} onDoubleClick={onStageDoubleClick}
            onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(Math.max(0.15, Math.min(4, scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))) } }}>
            <div className="relative touch-none select-none" style={{ width: contentW, height: contentH }}>
              <div className="absolute" style={{ left: pageLeft, top: pageTop, width: W, height: H }}>
                <div aria-hidden className="pointer-events-none absolute -inset-px rounded-[3px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.75),0_0_0_1px_rgba(255,255,255,0.06)]" />
                <div
                  ref={canvasBoxRef}
                  role="application"
                  tabIndex={0}
                  aria-roledescription="design canvas"
                  aria-label={`Page ${pageIndex + 1} of ${doc.pages.length}. ${sel.length === 1 && selected ? `Selected: ${selected.name}. Arrow keys move it, Shift moves 10, Alt with an arrow resizes, Enter edits words, Delete removes.` : sel.length > 1 ? `${sel.length} layers selected. Arrow keys move them; Ctrl+G groups them.` : "Enter selects the top layer and Tab the next one; or click a layer, or drag a box around several."} Ctrl+Z undoes, Ctrl+Shift+Z redoes, Ctrl+S saves, question mark lists every shortcut.`}
                  onFocus={() => setKbFocus(!pointerFocusRef.current)}
                  onBlur={() => setKbFocus(false)}
                  className={`absolute inset-0 overflow-hidden rounded-[2px] outline-none ${kbFocus ? "ring-2 ring-vip-champagne ring-offset-4 ring-offset-vip-midnight" : ""}`}
                >
                  <div aria-hidden data-ds-page className="pointer-events-none absolute inset-0" dangerouslySetInnerHTML={{ __html: svg }} />
                </div>
                {/* round QZ (lane SB): an empty photo slot offers its own step — it opens Your photos with the slot selected */}
                {page.layers.map((l) => (l.kind === "image" && l.role === "photo" && !l.src && !l.hidden && !sel.includes(l.id) ? (
                  <button key={`slot-${l.id}`} data-chrome type="button" onClick={() => { setSel([l.id]); setPanel("photos") }} className={`${btnPrimary} absolute z-10 -translate-x-1/2 whitespace-nowrap`} style={{ left: (l.x + l.w / 2) * scale, top: (l.y + l.h * 0.18) * scale }}><Images className="h-4 w-4" aria-hidden />Add photo</button>
                ) : null))}
                {/* folds (a tri-fold's creases): no words and no fine print may cross one — the save refuses it */}
                {designFolds(doc.size, pageIndex).map((f) => <div key={`fold-${f}`} aria-hidden title="Fold" className="pointer-events-none absolute top-0 h-full border-l border-dashed border-vip-caution/80" style={{ left: f * scale }} />)}
                {/* safe area */}
                {showSafe ? <div aria-hidden className="pointer-events-none absolute border border-dashed border-vip-blue/60" style={{ left: size.safe * scale, top: size.safe * scale, width: (size.width - 2 * size.safe) * scale, height: (size.height - 2 * size.safe) * scale }} /> : null}
                {/* words that run past their box */}
                {overflowing.map(({ l, f }) => (
                  <div key={`of-${l.id}`} aria-hidden className="pointer-events-none absolute" style={{ left: l.x * scale, top: l.y * scale, width: l.w * scale, height: l.h * scale, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }}>
                    <div className="absolute inset-x-0 bottom-0 border-b-2 border-dashed border-vip-caution" />
                    <span className="absolute -bottom-6 left-0 whitespace-nowrap rounded bg-vip-caution px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">+{Math.ceil(f.over)} pt overflow</span>
                  </div>
                ))}
                {/* hover outline */}
                {hoverId && !sel.includes(hoverId) && !gesturing && layersById.get(hoverId) ? (() => { const l = layersById.get(hoverId)!; return <div aria-hidden className="pointer-events-none absolute ring-1 ring-vip-champagne/70" style={{ left: l.x * scale, top: l.y * scale, width: l.w * scale, height: l.h * scale, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }} /> })() : null}
                {/* each selected layer's own outline when several are selected */}
                {sel.length > 1 ? selLayers.map((l) => <div key={`so-${l.id}`} aria-hidden className="pointer-events-none absolute ring-1 ring-vip-champagne/60" style={{ left: l.x * scale, top: l.y * scale, width: l.w * scale, height: l.h * scale, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }} />) : null}
                {/* the selection frame: eight handles and the rotate handle */}
                {frameBox && !editing ? (
                  <div aria-hidden className="pointer-events-none absolute" style={{ left: frameBox.x * scale, top: frameBox.y * scale, width: frameBox.w * scale, height: frameBox.h * scale, transform: frameBox.r ? `rotate(${frameBox.r}deg)` : undefined }}>
                    <div className={`absolute -inset-px ${lockedSel ? "ring-[1.5px] ring-white/50" : "ring-[1.5px] ring-vip-champagne"}`} />
                    {lockedSel ? <span className="absolute -top-6 left-0 flex items-center gap-1 rounded bg-vip-ink px-1.5 py-0.5 text-[10px] text-white/80"><Lock className="h-3 w-3" />Locked</span> : null}
                    {showHandles ? (
                      <>
                        {HANDLES.filter((h) => !(single?.kind === "qr" && h.length === 1)).map((h) => (
                          <span key={h} data-handle={h} className="pointer-events-auto absolute h-[9px] w-[9px] rounded-[2px] border border-vip-champagne bg-white shadow-sm" style={{ left: `calc(${HANDLE_POS[h][0] * 100}% - 4.5px)`, top: `calc(${HANDLE_POS[h][1] * 100}% - 4.5px)`, cursor: handleCursor(h, frameBox.r) }} />
                        ))}
                        {!(single && (single.kind === "qr" || single.kind === "imprint")) ? (
                          <>
                            <span className="absolute left-1/2 top-[-22px] h-[18px] w-px -translate-x-1/2 bg-vip-champagne/80" />
                            <span data-handle="rotate" title="Rotate (Shift: 15° steps)" className="pointer-events-auto absolute left-1/2 top-[-30px] flex h-3.5 w-3.5 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-vip-champagne bg-vip-ink" />
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
                {/* snapping guides and equal-spacing hints */}
                {guides.map((g, i) => <div key={`g${i}`} aria-hidden className="pointer-events-none absolute bg-rose-500" style={g.axis === "x" ? { left: g.at * scale - 0.5, top: (g.from ?? 0) * scale, width: 1, height: ((g.to ?? size.height) - (g.from ?? 0)) * scale } : { top: g.at * scale - 0.5, left: (g.from ?? 0) * scale, height: 1, width: ((g.to ?? size.width) - (g.from ?? 0)) * scale }} />)}
                {gaps.map((g, i) => (
                  <div key={`s${i}`} aria-hidden className="pointer-events-none absolute" style={g.axis === "x" ? { left: g.from * scale, top: g.at * scale - 5, width: (g.to - g.from) * scale, height: 10 } : { top: g.from * scale, left: g.at * scale - 5, height: (g.to - g.from) * scale, width: 10 }}>
                    <div className={`absolute bg-rose-500 ${g.axis === "x" ? "inset-x-0 top-1/2 h-px" : "inset-y-0 left-1/2 w-px"}`} />
                    <div className={`absolute bg-rose-500 ${g.axis === "x" ? "left-0 inset-y-0 w-px" : "top-0 inset-x-0 h-px"}`} />
                    <div className={`absolute bg-rose-500 ${g.axis === "x" ? "right-0 inset-y-0 w-px" : "bottom-0 inset-x-0 h-px"}`} />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-rose-600 px-1 text-[10px] font-semibold leading-4 text-white">{Math.round(g.size)}</span>
                  </div>
                ))}
                {marquee ? <div aria-hidden className="pointer-events-none absolute border border-vip-champagne bg-vip-champagne/10" style={{ left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale }} /> : null}
                {readout ? <span aria-hidden className="pointer-events-none absolute z-30 whitespace-nowrap rounded-md bg-black/80 px-2 py-1 text-[11px] font-medium tabular-nums text-white" style={{ left: readout.x, top: readout.y }}>{readout.text}</span> : null}
                {/* the words, edited in place (the canvas hides the layer while it is open here) */}
                {editLayer && editLayer.kind === "text" ? (
                  <div
                    ref={mountEditor}
                    contentEditable="plaintext-only"
                    suppressContentEditableWarning
                    role="textbox"
                    aria-multiline="true"
                    aria-label={`Edit the words of ${editLayer.name}`}
                    spellCheck
                    onInput={onEditInput}
                    onKeyDown={onEditKey}
                    onBlur={(e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest("[data-chrome],[data-inspector]")) endEdit() }}
                    className="absolute z-10 whitespace-pre-wrap break-words outline outline-2 outline-offset-2 outline-vip-champagne caret-vip-champagne"
                    style={{ left: editLayer.x * scale, top: editLayer.y * scale, width: editLayer.w * scale, minHeight: editLayer.h * scale, fontFamily: faceFamily(editLayer.face), fontSize: editLayer.fontSize * scale, lineHeight: editLayer.lineHeight ?? 1.25, textAlign: editLayer.align ?? "left", textTransform: editLayer.caps ? "uppercase" : undefined, transform: editLayer.rotation ? `rotate(${editLayer.rotation}deg)` : undefined, background: "rgba(199,166,107,0.06)" }}
                  />
                ) : null}
              </div>
            </div>
          </div>
          {contextBar}
          {/* the page strip */}
          <div className="flex h-[104px] shrink-0 items-center gap-3 border-t border-white/[0.08] bg-vip-ink px-3">
            <ol aria-label="Pages" className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-2">
              {doc.pages.map((p, i) => (
                <li key={p.id} className="shrink-0">
                  <button type="button" aria-current={i === pageIndex ? "page" : undefined} aria-label={`Page ${i + 1}: ${p.name}`} onClick={() => { setPageIndex(i); setSel([]); setEditing(null) }} className={`group flex flex-col items-center gap-1 ${ringCls} rounded-md`}>
                    <span aria-hidden className={`flex h-[64px] items-center overflow-hidden rounded-[3px] bg-white/5 shadow-md transition [&>svg]:h-full [&>svg]:w-auto ${i === pageIndex ? "ring-2 ring-vip-champagne" : "ring-1 ring-white/10 group-hover:ring-white/30"}`} dangerouslySetInnerHTML={{ __html: thumbs[i] ?? "" }} />
                    <span className={`text-[10px] ${i === pageIndex ? "text-vip-champagne" : "text-white/55"}`}>{i + 1}</span>
                  </button>
                </li>
              ))}
              <li className="shrink-0">
                <button type="button" onClick={() => addPage(false)} className={`flex flex-col items-center gap-1 rounded-md ${ringCls}`}>
                  <span className="flex h-[64px] w-[50px] items-center justify-center rounded-[3px] border border-dashed border-white/20 text-white/55 transition hover:border-vip-champagne/60 hover:text-vip-champagne"><Plus className="h-5 w-5" aria-hidden /></span>
                  <span className="text-[10px] text-white/55">Add page</span>
                </button>
              </li>
              <li className="flex shrink-0 flex-col gap-1 pb-4">
                <button type="button" onClick={() => addPage(true)} aria-label={`Duplicate page ${pageIndex + 1}`} title="Duplicate this page" className={btnTb}><Copy className="h-4 w-4" aria-hidden /></button>
                <button type="button" onClick={deletePage} disabled={doc.pages.length < 2} aria-label={`Delete page ${pageIndex + 1}`} title="Delete this page" className={`${btnTb} hover:text-red-300`}><Trash2 className="h-4 w-4" aria-hidden /></button>
              </li>
            </ol>
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-black/20 p-1">
              <button type="button" onClick={() => setShowSafe(!showSafe)} aria-pressed={showSafe} title="Show the safe area" className={`${btnTb} w-auto px-2 text-[11px] ${showSafe ? "text-vip-champagne" : ""}`}>Safe area</button>
              <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
              <button type="button" onClick={() => setZoom(Math.max(0.15, scale / 1.25))} aria-label="Zoom out" className={btnTb}><ZoomOut className="h-4 w-4" aria-hidden /></button>
              <span className="w-12 text-center text-xs tabular-nums text-white/80">{Math.round(scale * 100)}%</span>
              <button type="button" onClick={() => setZoom(Math.min(4, scale * 1.25))} aria-label="Zoom in" className={btnTb}><ZoomIn className="h-4 w-4" aria-hidden /></button>
              <button type="button" onClick={() => setZoom(null)} aria-label="Fit the page" title="Fit (0)" className={`${btnTb} ${zoom == null ? "text-vip-champagne" : ""}`}><Maximize className="h-4 w-4" aria-hidden /></button>
            </div>
          </div>
        </main>

        {/* inspector */}
        <aside data-inspector aria-label="Inspector" className="order-4 flex max-h-[80vh] w-full flex-col border-t border-white/[0.08] bg-vip-ink lg:order-none lg:max-h-none lg:w-80 lg:shrink-0 lg:border-l lg:border-t-0">
          {sel.length ? (
            <>
              <div className="border-b border-white/[0.08] px-4 pb-3 pt-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">{single ? (single.kind === "shape" ? SHAPE_LABEL[single.shape] : KIND_LABEL[single.kind]) : selGroup ? "Group" : "Selection"}</p>
                <p className="truncate font-display text-lg leading-tight text-vip-porcelain">{single ? single.name : selGroup ? page.groups?.find((g) => g.id === selGroup)?.name ?? "Group" : `${sel.length} layers`}</p>
                <div role="tablist" aria-label="Inspector sections" className={`mt-3 grid gap-1 rounded-lg bg-black/25 p-1 ${single ? "grid-cols-3" : "grid-cols-2"}`}>
                  {inspectorTabs.map((t) => <button key={t} id={`ds-tab-${t}`} type="button" role="tab" aria-selected={shownTab === t} aria-controls="ds-tabpanel" onClick={() => setTab(t)} className={`h-10 rounded-md text-xs font-medium capitalize lg:h-7 ${shownTab === t ? "bg-white/[0.1] text-vip-porcelain shadow" : "text-white/60 hover:text-vip-porcelain"} ${ringCls}`}>{t}</button>)}
                </div>
              </div>
              <div id="ds-tabpanel" role="tabpanel" aria-labelledby={`ds-tab-${shownTab}`} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{shownTab === "design" ? designTab : shownTab === "arrange" ? arrangeTab : effectsTab}</div>
            </>
          ) : (
            <>
              <div className="border-b border-white/[0.08] px-4 pb-3 pt-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/55">Document</p>
                <p className="truncate font-display text-lg leading-tight text-vip-porcelain">{doc.title}</p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{documentInspector}</div>
            </>
          )}
        </aside>

        {/* versions drawer */}
        {versionsOpen ? (
          <aside aria-label="Versions" className="absolute bottom-0 right-0 top-0 z-30 flex w-full flex-col sm:top-14 sm:w-[420px] border-l border-white/10 bg-vip-ink shadow-[-30px_0_60px_-20px_rgba(0,0,0,0.6)]">
            <div className="flex items-center gap-2 border-b border-white/[0.08] px-4 py-3">
              <History className="h-4 w-4 text-vip-champagne" aria-hidden />
              <h3 className="font-display text-lg">Versions</h3>
              <button type="button" onClick={() => { setVersionsOpen(false); setCompare(null) }} aria-label="Close versions" className={`${btnIcon} ml-auto`}><X className="h-4 w-4" aria-hidden /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="flex gap-1.5">
                <input value={versionName} onChange={(e) => setVersionName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doVersion() }} maxLength={80} placeholder="Name this moment, e.g. Proof for the seller" aria-label="Version name" className={inputCls} />
                <button type="button" onClick={() => void doVersion()} disabled={!versionName.trim() || !!busy} className={btnPrimary}>{busy === "version" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}Save</button>
              </div>
              {opened.restoredFrom || opened.lastMerge ? (
                <div className="mt-3 space-y-1 rounded-lg border border-white/10 bg-white/[0.03] p-2.5 text-[11px] text-white/65">
                  {opened.restoredFrom ? <p>Restored from version {opened.restoredFrom.n} (“{opened.restoredFrom.name}”) {opened.restoredFrom.byYou ? "by you" : "by a colleague"} · {when(opened.restoredFrom.at)}</p> : null}
                  {opened.lastMerge ? <p>{opened.lastMerge.mode === "merge" ? "Merged" : "Kept one save over"} revision {opened.lastMerge.theirsRevision} into revision {opened.lastMerge.revision} ({opened.lastMerge.conflicts} conflict{opened.lastMerge.conflicts === 1 ? "" : "s"}) {opened.lastMerge.byYou ? "by you" : "by a colleague"} · {when(opened.lastMerge.at)}</p> : null}
                </div>
              ) : null}
              {compare ? (
                <div className="mt-4 rounded-xl border border-vip-champagne/30 bg-black/20 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-vip-champagne">Compare version {compare.n} · {compare.name}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[{ t: `Version ${compare.n}`, d: compare.doc }, { t: "Now", d: doc }].map((x, i) => (
                      <figure key={x.t}><div aria-hidden className="flex h-40 items-center justify-center overflow-hidden rounded bg-white/5 [&>svg]:h-full [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: svgOf(x.d, Math.min(pageIndex, x.d.pages.length - 1), 180, `vc${i}-`) }} /><figcaption className="mt-1 text-[11px] text-white/70">{x.t}</figcaption></figure>
                    ))}
                  </div>
                  <p className="mt-3 text-xs font-medium text-white/80">Since “{compare.name}”</p>
                  {(() => { const d = diffDesignDocuments(compare.doc, doc, 14); return d.length ? <ul className="mt-1 space-y-0.5 text-xs text-white/70">{d.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="mt-1 text-xs text-white/60">Nothing has changed since this version.</p> })()}
                  <div className="mt-3 flex gap-1.5">
                    <button type="button" onClick={() => void doRestore(compare.n)} disabled={!!busy} className={btnPrimary}>{busy === `restore:${compare.n}` ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <History className="h-4 w-4" aria-hidden />}Restore this version</button>
                    <button type="button" onClick={() => setCompare(null)} className={btnGhost}>Close</button>
                  </div>
                </div>
              ) : null}
              <ol className="mt-4 space-y-1.5">
                {[...opened.versions].reverse().map((v) => (
                  <li key={v.n} className={`rounded-lg border p-2.5 ${compare?.n === v.n ? "border-vip-champagne/50 bg-white/[0.05]" : "border-white/[0.07] bg-white/[0.02]"}`}>
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[11px] tabular-nums text-white/75">{v.n}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-vip-porcelain">{v.name}</span>
                      {v.auto ? <span className="rounded bg-white/[0.07] px-1.5 text-[10px] uppercase tracking-wider text-white/55">Automatic</span> : null}
                    </div>
                    <p className="mt-1 pl-8 text-[11px] text-white/50">Revision {v.revision} · {v.byYou === false ? "a colleague" : "you"} · {when(v.at)}</p>
                    <div className="mt-2 flex gap-1.5 pl-8">
                      <button type="button" onClick={() => void doCompare(v.n)} disabled={!!busy} className={btnSmall}>{busy === `compare:${v.n}` ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden /> : null}Compare</button>
                      <button type="button" onClick={() => void doRestore(v.n)} disabled={!!busy} className={btnSmall}>Restore</button>
                    </div>
                  </li>
                ))}
              </ol>
              {!opened.versions.length ? <p className="mt-6 text-center text-sm text-white/55">No versions yet. Name one before you send a proof — you can compare against it and bring it back later.</p> : null}
            </div>
          </aside>
        ) : null}
      </div>

      {cheat ? (
        <Modal label="Keyboard shortcuts" onClose={() => setCheat(false)} size="xl">
          <div className="flex items-center gap-2"><Keyboard className="h-5 w-5 text-vip-champagne" aria-hidden /><h2 className="font-display text-xl">Keyboard shortcuts</h2><button type="button" onClick={() => setCheat(false)} aria-label="Close" className={`${btnIcon} ml-auto`}><X className="h-4 w-4" aria-hidden /></button></div>
          <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-3 sm:gap-y-0">
            {SHORTCUTS.map(([group, rows]) => (
              <section key={group} aria-label={group}>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-vip-champagne">{group}</h3>
                <dl className="space-y-0">
                  {rows.map(([what, keys]) => (
                    <div key={what} className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2">
                      <dt className="text-[13px] text-white/80">{what}</dt>
                      <dd className="flex shrink-0 gap-1">{keys.map((k) => <kbd key={k} className="min-w-[22px] rounded-md border border-white/15 border-b-white/30 bg-white/[0.06] px-1.5 py-0.5 text-center font-sans text-[11px] font-medium text-vip-porcelain shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)]">{k}</kbd>)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <p className="mt-4 text-xs text-white/55">On a Mac, Cmd works wherever Ctrl is shown.</p>
        </Modal>
      ) : null}
      {conflictDialog}
    </div>
  )
}

// ── chrome primitives (one file — the editor adds no module to the app's import graph) ──────────────────────────────────────
const ringCls = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vip-champagne focus-visible:ring-offset-1 focus-visible:ring-offset-vip-ink"
const btnIcon = `inline-flex h-9 w-9 items-center justify-center rounded-md text-white/75 hover:bg-white/[0.07] hover:text-vip-porcelain disabled:pointer-events-none disabled:opacity-35 ${ringCls}`
const btnTiny = `inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-white/60 hover:bg-white/[0.08] hover:text-vip-porcelain ${ringCls}`
const btnTb = `inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 hover:bg-white/[0.08] hover:text-vip-porcelain disabled:pointer-events-none disabled:opacity-35 ${ringCls}`
const btnGhost = `inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 px-3 text-[13px] font-medium text-white/85 hover:border-white/25 hover:bg-white/[0.05] hover:text-vip-porcelain disabled:pointer-events-none disabled:opacity-40 ${ringCls}`
const btnPrimary = `inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-vip-champagne px-3.5 text-[13px] font-semibold text-vip-midnight shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] hover:brightness-105 disabled:pointer-events-none disabled:opacity-45 ${ringCls}`
const btnSmall = `inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 text-xs font-medium text-white/85 hover:border-white/25 hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-35 ${ringCls}`
const btnToggle = `inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-white/[0.03] text-white/80 hover:bg-white/[0.07] disabled:pointer-events-none disabled:opacity-35 ${ringCls}`
const toggleOn = "border-vip-champagne/60 bg-vip-champagne/15 text-vip-champagne"
const inputCls = "h-8 w-full min-w-0 rounded-md border border-white/10 bg-black/25 px-2 text-[13px] text-vip-porcelain placeholder:text-white/50 focus:border-vip-champagne/70 focus:outline-none focus:ring-1 focus:ring-vip-champagne/40"
const menuItem = `flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left text-vip-porcelain hover:bg-white/[0.06] ${ringCls}`

/** THE EXPORT CONTROLS (round QZ, lane FD — reviewer B: the gold "Export" sat in the top bar while the same screen said "6 to fix
 *  before export", and the review view's "Print PDF" looked enabled while its status said it could not export). While the export
 *  has blockers the primary is "Fix N issues" (it opens the list), and every export control is DISABLED, with the reason as its
 *  description; the export door refuses the same blockers (design-store prepareExport), so this only stops a click that would be
 *  refused. With none, Export is the primary. ONE component for the top bar and the review view, so the two cannot disagree.
 *  The review view (below 1024 px) has no "Fix" — nothing can be edited there — and says where it can be. */
/** The review view's width rule (below 1024 px), said first and once. */
const REVIEW_WIDTH_RULE = "Editing needs a screen at least 1024 px wide."
/** PURE — what the review view can do NOW (round QZ pass 2, lane FQ2; reviewer S2 at 390: "Here you can read the design, check it,
 *  export it and send it for approval" sat directly above "The print check lists 6 to fix before it can export", and the fixes need
 *  the editor). It reads the export gate's own number, so it can never offer an export the gate refuses; the count itself is said
 *  once, by the Review list below. */
function reviewCanDo(exportBlockers: number): string {
  return exportBlockers > 0
    ? "Here you can read the design, check it and send it for approval. Export unlocks once the items under Review are fixed on a wider screen."
    : "Here you can read the design, check it, export it and send it for approval."
}
/** PURE — one print-check blocker as the review list shows it: the side (or page) named ONCE as a label, then what to do. The print
 *  check's message begins with its own place ("Page 1 (outside), "QR code": …"), so the list's old "Page 1: " prefix printed the page
 *  twice (reviewer S2: "Page 1: Page 1 (outside), …"). A message with no place (the License # line) is shown as it is. */
function blockerLine(message: string, multiPage: boolean): { where: string | null; text: string } {
  const m = /^Page (\d+)(?: \((outside|inside)\))?, ([\s\S]+)$/.exec(message)
  if (!m) return { where: null, text: message }
  const where = m[2] ? `${m[2] === "outside" ? "Outside" : "Inside"} (page ${m[1]})` : multiPage ? `Page ${m[1]}` : null
  return { where, text: m[3] }
}
function ExportControls({ layout, blockers, busy, print, pageNumber, onFix, onExport, menuOpen = false, onMenu, last = null }: {
  layout: "bar" | "review"; blockers: number; busy: string | null; print: boolean; pageNumber: number; onFix?: () => void
  onExport: (format: "pdf" | "png") => void; menuOpen?: boolean; onMenu?: (open: boolean) => void; last?: string | null
}) {
  const blocked = blockers > 0
  const issues = `${blockers} ${blockers === 1 ? "issue" : "issues"}`
  const whyId = `ds-export-why-${layout}`
  // (round QZ pass 2, lane FQ2: the review view's reason no longer repeats the width rule — its banner says it first, once)
  const why = blocked ? (layout === "review" ? `Export is off until the ${issues} below ${blockers === 1 ? "is" : "are"} fixed.` : `Export is off until the ${issues} in the print check ${blockers === 1 ? "is" : "are"} fixed.`) : null
  const spin = busy === "pdf" || busy === "png" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />
  if (layout === "review") {
    return (
      <div className="grid gap-2">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onExport("pdf")} disabled={blocked || !!busy} aria-describedby={why ? whyId : undefined} className={`${btnGhost} min-h-touch justify-center`}><Download className="h-4 w-4" aria-hidden />{print ? "Print PDF" : "PDF"}</button>
          <button type="button" onClick={() => onExport("png")} disabled={blocked || !!busy} aria-describedby={why ? whyId : undefined} className={`${btnGhost} min-h-touch justify-center`}><Download className="h-4 w-4" aria-hidden />PNG (this page)</button>
        </div>
        {why ? <p id={whyId} className="text-xs text-white/70">{why}</p> : null}
      </div>
    )
  }
  return (
    <span className="relative flex items-center gap-1.5">
      {blocked && onFix ? <button type="button" onClick={onFix} className={btnPrimary}><TriangleAlert className="h-4 w-4" aria-hidden />Fix {issues}</button> : null}
      <span title={why ?? undefined}>
        <button type="button" onClick={() => onMenu?.(!menuOpen)} disabled={blocked} aria-expanded={blocked ? undefined : menuOpen} aria-haspopup="menu" aria-describedby={why ? whyId : undefined} className={blocked ? btnGhost : btnPrimary}>{spin}Export<ChevronDown className="h-3.5 w-3.5" aria-hidden /></button>
      </span>
      {why ? <span id={whyId} className="sr-only">{why}</span> : null}
      {menuOpen && !blocked ? (
        <span role="menu" className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-white/10 bg-vip-ink p-1.5 shadow-2xl shadow-black/60">
          <button type="button" role="menuitem" onClick={() => onExport("pdf")} className={menuItem}><Download className="h-4 w-4 text-vip-champagne" aria-hidden /><span><span className="block text-sm">{print ? "Print PDF" : "PDF"}</span><span className="block text-[11px] text-white/55">Every page{print ? ", with bleed" : ""} · Inter embedded</span></span></button>
          <button type="button" role="menuitem" onClick={() => onExport("png")} className={menuItem}><ImageIcon className="h-4 w-4 text-vip-champagne" aria-hidden /><span><span className="block text-sm">PNG of this page</span><span className="block text-[11px] text-white/55">Page {pageNumber} at print resolution</span></span></button>
          {last ? <span className="block border-t border-white/10 px-2 pb-1 pt-2 text-[11px] text-white/50">{last}</span> : null}
        </span>
      ) : null}
    </span>
  )
}
function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/55">{title}</h4>
      {children}
    </section>
  )
}
/** A segmented choice — an ARIA radio group: one tab stop, the arrow keys move and choose (radioKeyDown). */
function Seg({ label, value, options, onChange, tall = false }: { label: string; value: string; options: Array<[string, ReactNode]>; onChange: (v: string) => void; tall?: boolean }) {
  const at = options.findIndex(([v]) => v === value)
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-md border border-white/10 bg-black/25 p-0.5">
      {options.map(([v, node], i) => <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={rovingStop(at, i)} onKeyDown={(e) => radioKeyDown(e, i, options.length, (j) => onChange(options[j][0]))} onClick={() => onChange(v)} className={`flex flex-1 items-center justify-center rounded font-medium ${tall ? "min-h-11 whitespace-nowrap px-3 text-sm" : "h-10 px-2 text-xs lg:h-7"} ${value === v ? "bg-white/[0.12] text-vip-porcelain shadow" : `${tall ? "text-white/85" : "text-white/60"} hover:text-vip-porcelain`} ${ringCls}`}>{node}</button>)}
    </div>
  )
}
function NumberField({ label, value, onChange, min, max, step = 1, unit, disabled, wide }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean; wide?: boolean }) {
  return (
    <label className={`flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-black/25 pl-2 pr-1 focus-within:border-vip-champagne/70 ${wide ? "w-full" : "w-24"} ${disabled ? "opacity-50" : ""}`}>
      <span className="text-[11px] font-medium text-white/55">{label}</span>
      <input type="number" value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} disabled={disabled} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && (min == null || v >= min) && (max == null || v <= max)) onChange(v) }} className="h-full w-full min-w-0 bg-transparent text-right text-[13px] tabular-nums text-vip-porcelain focus:outline-none" />
      {unit ? <span className="text-[11px] text-white/50">{unit}</span> : null}
    </label>
  )
}
function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-xs text-white/65"><span>{label}</span><span className="tabular-nums text-white/85">{Math.round(value * 100) / 100}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-vip-champagne" />
    </label>
  )
}
function Swatches({ label, value, brand, allowNone, onChange }: { label: string; value: DesignColor | null; brand: DesignBrand; allowNone?: boolean; onChange: (c: DesignColor | null) => void }) {
  const [hex, setHex] = useState("")
  const custom = value && !(BRAND_COLOR_TOKENS as readonly string[]).includes(value) ? value : null
  // the radio order on screen: None (when allowed), the brand tokens, then the custom colour in use — one tab stop for the group
  const opts: Array<DesignColor | null> = [...(allowNone ? [null] : []), ...BRAND_COLOR_TOKENS, ...(custom ? [custom] : [])]
  const at = opts.indexOf(value)
  const keys = (i: number) => (e: ReactKeyboardEvent<HTMLElement>) => radioKeyDown(e, i, opts.length, (j) => onChange(opts[j]))
  const off = allowNone ? 1 : 0
  return (
    <div>
      <p className="mb-1.5 text-xs text-white/65">{label}{value ? <span className="ml-1 text-white/60">· {(BRAND_COLOR_TOKENS as readonly string[]).includes(value) ? COLOR_TOKEN_LABEL[value as (typeof BRAND_COLOR_TOKENS)[number]] : value.toUpperCase()}</span> : null}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
        {allowNone ? <button type="button" role="radio" aria-checked={value === null} aria-label="None" tabIndex={rovingStop(at, 0)} onKeyDown={keys(0)} onClick={() => onChange(null)} className={`relative h-9 w-9 overflow-hidden rounded-full border border-white/25 bg-transparent lg:h-6 lg:w-6 ${value === null ? "outline outline-2 outline-offset-2 outline-vip-champagne" : ""} ${ringCls}`}><span className="absolute left-1/2 top-[-2px] h-10 w-px -translate-x-1/2 rotate-45 bg-red-400 lg:h-7" aria-hidden /></button> : null}
        {BRAND_COLOR_TOKENS.map((t, k) => <button key={t} type="button" role="radio" aria-checked={value === t} aria-label={COLOR_TOKEN_LABEL[t]} title={COLOR_TOKEN_LABEL[t]} tabIndex={rovingStop(at, k + off)} onKeyDown={keys(k + off)} onClick={() => onChange(t)} className={`h-9 w-9 rounded-full ring-1 ring-inset ring-white/20 lg:h-6 lg:w-6 ${value === t ? "outline outline-2 outline-offset-2 outline-vip-champagne" : ""} ${ringCls}`} style={{ background: resolveColor(t, brand) ?? "#000" }} />)}
        {custom ? <span role="radio" aria-checked="true" aria-label={`Custom ${custom}`} tabIndex={rovingStop(at, opts.length - 1)} onKeyDown={keys(opts.length - 1)} className={`h-6 w-6 rounded-full outline outline-2 outline-offset-2 outline-vip-champagne ${ringCls}`} style={{ background: custom }} /> : null}
      </div>
      <div className="mt-1.5 flex gap-1">
        {/* round QZ pass 2 (lane FQ2): the field's hint was a fixed "#1a2b3c" beside "Background · White", read as the color in use
            (reviewer S2) — it now shows the chosen color's own hex, so the row says one color */}
        <input value={hex} onChange={(e) => setHex(e.target.value)} placeholder={(value ? resolveColor(value, brand) : null)?.toUpperCase() ?? "#RRGGBB"} aria-label={`${label}: custom color (hex)`} className={`${inputCls} h-7 font-mono text-xs`} />
        <button type="button" disabled={!isDesignColor(hex.trim())} onClick={() => onChange(hex.trim().toLowerCase() as DesignColor)} className={`${btnSmall} max-lg:h-10`}>Use</button>
      </div>
    </div>
  )
}
function FocalPoint({ src, x, y, onChange }: { src: string | null; x: number; y: number; onChange: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const set = (e: { clientX: number; clientY: number }) => { const r = ref.current?.getBoundingClientRect(); if (!r) return; onChange(Math.max(0, Math.min(1, Math.round(((e.clientX - r.left) / r.width) * 100) / 100)), Math.max(0, Math.min(1, Math.round(((e.clientY - r.top) / r.height) * 100) / 100))) }
  return (
    <div>
      <p className="mb-1.5 flex justify-between text-xs text-white/65"><span>Focal point — the crop keeps it in view</span><span className="tabular-nums text-white/85">{Math.round(x * 100)}%, {Math.round(y * 100)}%</span></p>
      <div ref={ref} role="slider" tabIndex={0} aria-label="Focal point" aria-valuetext={`${Math.round(x * 100)} percent across, ${Math.round(y * 100)} percent down`} aria-valuenow={Math.round(x * 100)} aria-valuemin={0} aria-valuemax={100}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); set(e) }} onPointerMove={(e) => { if (e.buttons) set(e) }}
        onKeyDown={(e) => { const d = e.shiftKey ? 0.1 : 0.02; const m: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }; if (m[e.key]) { e.preventDefault(); e.stopPropagation(); onChange(Math.max(0, Math.min(1, x + m[e.key][0])), Math.max(0, Math.min(1, y + m[e.key][1]))) } }}
        className={`relative h-28 w-full cursor-crosshair overflow-hidden rounded-md bg-black/30 ring-1 ring-white/10 ${ringCls}`}>
        {src ? <img src={src} alt="" className="h-full w-full object-cover opacity-80" draggable={false} /> : <span className="flex h-full items-center justify-center text-[11px] text-white/60">Choose a photo first</span>}
        <span aria-hidden className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
      </div>
    </div>
  )
}
function ShapeControls({ l, brand, set }: { l: ShapeL; brand: DesignBrand; set: (f: (l: ShapeL) => ShapeL, key?: string) => void }) {
  const outlineOnly = l.shape === "icon" || l.shape === "line" || l.shape === "frame"
  const g = l.gradient ?? null
  const setG = (ng: DesignGradient | null, key?: string) => set((x) => ({ ...x, gradient: ng }), key)
  return (
    <div className="space-y-5">
      {l.shape === "icon" ? (
        <PanelSection title="Icon">
          <div role="radiogroup" aria-label="Icon" className="grid grid-cols-8 gap-1 sm:grid-cols-12 lg:grid-cols-7">
            {DESIGN_ICONS.map((i, k) => <button key={i} type="button" role="radio" aria-checked={(l.icon ?? "home") === i} aria-label={i} title={i} tabIndex={rovingStop(DESIGN_ICONS.indexOf(l.icon ?? "home"), k)} onKeyDown={(e) => radioKeyDown(e, k, DESIGN_ICONS.length, (j) => set((x) => ({ ...x, icon: DESIGN_ICONS[j] as DesignIcon })))} onClick={() => set((x) => ({ ...x, icon: i as DesignIcon }))} className={`${btnToggle} h-8 w-full text-[10px] capitalize ${(l.icon ?? "home") === i ? toggleOn : ""}`}>{i.slice(0, 4)}</button>)}
          </div>
        </PanelSection>
      ) : null}
      {l.shape === "polygon" ? <PanelSection title="Sides"><Slider label="Sides" value={l.sides ?? 6} min={3} max={12} step={1} unit="" onChange={(v) => set((x) => ({ ...x, sides: v }), "sides")} /></PanelSection> : null}
      {l.shape === "star" ? <PanelSection title="Star"><div className="space-y-3"><Slider label="Points" value={l.points ?? 5} min={4} max={24} step={1} unit="" onChange={(v) => set((x) => ({ ...x, points: v }), "points")} /><Slider label="Inner depth" value={l.inner ?? 0.45} min={0.15} max={0.9} step={0.01} unit="" onChange={(v) => set((x) => ({ ...x, inner: v }), "inner")} /></div></PanelSection> : null}
      {l.shape === "rect" ? <PanelSection title="Corners"><Slider label="Radius" value={l.radius ?? 0} min={0} max={Math.round(Math.min(l.w, l.h) / 2)} step={1} unit=" pt" onChange={(v) => set((x) => ({ ...x, radius: v }), "radius")} /></PanelSection> : null}
      {l.shape === "band" ? <PanelSection title="Curve"><Seg label="Curve" value={l.flip ? "top" : "bottom"} options={[["bottom", "Rises into the page"], ["top", "Curve on top"]]} onChange={(v) => set((x) => ({ ...x, flip: v === "top" }))} /></PanelSection> : null}
      {!outlineOnly ? (
        <PanelSection title="Fill">
          <Seg label="Fill type" value={g ? g.type : "solid"} options={[["solid", "Solid"], ["linear", "Linear"], ["radial", "Radial"]]} onChange={(v) => (v === "solid" ? setG(null) : setG({ ...(g ?? GRADIENT_PRESETS[1].g), type: v as "linear" | "radial", ...(v === "radial" ? { cx: g?.cx ?? 0.5, cy: g?.cy ?? 0.5, r: g?.r ?? 1 } : { angle: g?.angle ?? 90 }) }))} />
          <div className="mt-3">
            {!g ? <Swatches label="Color" value={l.fill} brand={brand} allowNone onChange={(c) => set((x) => ({ ...x, fill: c }))} /> : (
              <div className="space-y-3">
                <GradientStops g={g} brand={brand} onChange={setG} />
                {g.type === "linear" ? <Slider label="Angle" value={g.angle ?? 0} min={0} max={360} step={1} unit="°" onChange={(v) => setG({ ...g, angle: v }, "angle")} /> : (
                  <>
                    <Slider label="Center across" value={g.cx ?? 0.5} min={0} max={1} step={0.01} unit="" onChange={(v) => setG({ ...g, cx: v }, "cx")} />
                    <Slider label="Center down" value={g.cy ?? 0.5} min={0} max={1} step={0.01} unit="" onChange={(v) => setG({ ...g, cy: v }, "cy")} />
                    <Slider label="Reach" value={g.r ?? 1} min={0.1} max={2} step={0.05} unit="×" onChange={(v) => setG({ ...g, r: v }, "r")} />
                  </>
                )}
              </div>
            )}
          </div>
        </PanelSection>
      ) : null}
      <PanelSection title={outlineOnly ? "Line" : "Outline"}>
        <Swatches label="Color" value={l.stroke ?? null} brand={brand} allowNone={!outlineOnly} onChange={(c) => set((x) => ({ ...x, stroke: c }))} />
        {l.stroke ? (
          <div className="mt-3 space-y-3">
            <Slider label="Weight" value={l.strokeWidth ?? 1} min={0.25} max={24} step={0.25} unit=" pt" onChange={(v) => set((x) => ({ ...x, strokeWidth: v }), "sw")} />
            {l.shape !== "icon" ? <Seg label="Line style" value={l.dash ?? "solid"} options={[["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]]} onChange={(v) => set((x) => (v === "solid" ? (() => { const { dash: _d, ...rest } = x; void _d; return rest as ShapeL })() : { ...x, dash: v as "dashed" | "dotted" }))} /> : null}
          </div>
        ) : null}
      </PanelSection>
    </div>
  )
}
/** A gradient as a bar: each stop is a handle on it — drag a stop to move it, click the bar to add one, choose a stop to set its
 *  colour (the brand's tokens first) and strength. The stops keep their stored order, so the handle being dragged never changes. */
function GradientStops({ g, brand, onChange }: { g: DesignGradient; brand: DesignBrand; onChange: (g: DesignGradient, key?: string) => void }) {
  const [active, setActive] = useState(0)
  const barRef = useRef<HTMLDivElement | null>(null)
  const i = Math.min(active, g.stops.length - 1)
  const s = g.stops[i]
  const setStop = (j: number, p: Partial<DesignGradient["stops"][number]>, key?: string) => onChange({ ...g, stops: g.stops.map((x, k) => (k === j ? { ...x, ...p } : x)) }, key)
  const posOf = (e: { clientX: number }) => { const r = barRef.current?.getBoundingClientRect(); return r ? Math.max(0, Math.min(1, Math.round(((e.clientX - r.left) / r.width) * 100) / 100)) : 0 }
  const name = (c: DesignColor) => ((BRAND_COLOR_TOKENS as readonly string[]).includes(c) ? COLOR_TOKEN_LABEL[c as (typeof BRAND_COLOR_TOKENS)[number]] : c.toUpperCase())
  return (
    <div>
      <div ref={barRef} className={`relative mx-2 h-9 rounded-md ring-1 ring-inset ring-white/15 ${g.stops.length < DESIGN_LIMITS.gradientStops ? "cursor-copy" : ""}`} style={{ background: `${gradientCss({ ...g, type: "linear", angle: 0 }, brand)}, repeating-conic-gradient(#ffffff14 0 25%, transparent 0 50%) 0 0 / 10px 10px` }}
        onPointerDown={(e) => { if ((e.target as HTMLElement).closest("[data-stop]") || g.stops.length >= DESIGN_LIMITS.gradientStops) return; onChange({ ...g, stops: [...g.stops, { at: posOf(e), color: s?.color ?? "brand:secondary" }] }); setActive(g.stops.length) }}>
        {g.stops.map((x, j) => (
          <button key={j} data-stop type="button" aria-label={`Stop ${j + 1}: ${name(x.color)} at ${Math.round(x.at * 100)}%`} aria-pressed={j === i}
            onPointerDown={(e) => { e.stopPropagation(); setActive(j); e.currentTarget.setPointerCapture(e.pointerId) }}
            onPointerMove={(e) => { if (e.buttons === 1) setStop(j, { at: posOf(e) }, `stop-at:${j}`) }}
            onKeyDown={(e) => { const d = (e.shiftKey ? 0.1 : 0.01) * (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0); if (d) { e.preventDefault(); e.stopPropagation(); setStop(j, { at: Math.max(0, Math.min(1, Math.round((x.at + d) * 100) / 100)) }, `stop-at:${j}`) } }}
            className={`absolute top-1/2 h-9 w-6 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize lg:h-7 lg:w-4 rounded-[5px] border-2 shadow-[0_1px_4px_rgba(0,0,0,0.6)] ${j === i ? "z-10 border-vip-champagne" : "border-white"} ${ringCls}`}
            style={{ left: `${x.at * 100}%`, background: rgba(resolveColor(x.color, brand) ?? "#000000", x.opacity ?? 1) }} />
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-white/50">Drag a stop to move it · click the bar to add one</p>
      {s ? (
        <div className="mt-3 space-y-3 rounded-lg border border-white/10 bg-black/20 p-2.5">
          <div className="flex items-center justify-between text-xs"><span className="font-medium text-vip-porcelain">Stop {i + 1} · {Math.round(s.at * 100)}%</span>{g.stops.length > 2 ? <button type="button" onClick={() => { onChange({ ...g, stops: g.stops.filter((_, k) => k !== i) }); setActive(0) }} className={`${btnSmall} max-lg:h-10`}><Trash2 className="h-3.5 w-3.5" aria-hidden />Remove</button> : null}</div>
          <Swatches label={`Stop ${i + 1} color`} value={s.color} brand={brand} onChange={(c) => { if (c) setStop(i, { color: c }) }} />
          <Slider label="Strength" value={Math.round((s.opacity ?? 1) * 100)} min={0} max={100} step={1} unit="%" onChange={(v) => setStop(i, { opacity: v / 100 }, `stop-op:${i}`)} />
        </div>
      ) : null}
    </div>
  )
}
/** The slice of a DOM element inertOutside touches — so its guard (scripts/wave159-fd-guard.ts) drives it on a plain object tree. */
type InertNode = { tagName: string; parentElement: InertNode | null; children: ArrayLike<InertNode>; hasAttribute(n: string): boolean; setAttribute(n: string, v: string): void; removeAttribute(n: string): void }
/** Make EVERYTHING outside `node` inert while a modal is open (round QZ, lane FD — reviewer B's keyboard walk ran 60 Tab stops out
 *  of the conflict and restore dialogs into the blurred editor behind them and never came back: the old trap was an onKeyDown on
 *  the overlay, so it ran only while focus was already inside, and a click on the backdrop dropped focus to <body>). Every sibling
 *  of the node and of each of its ancestors up to <body> gets `inert` — not focusable, not clickable, out of the accessibility tree.
 *  Returns the undo, which clears ONLY the `inert` this call set: an element inert before the modal opened stays inert after. */
function inertOutside(node: InertNode): () => void {
  const set: InertNode[] = []
  for (let cur: InertNode = node; cur.parentElement; cur = cur.parentElement) {
    for (const sib of Array.from(cur.parentElement.children)) {
      if (sib === cur || sib.hasAttribute("inert")) continue
      sib.setAttribute("inert", "")
      set.push(sib)
    }
    if (cur.parentElement.tagName.toUpperCase() === "BODY") break
  }
  return () => { for (const s of set) s.removeAttribute("inert") }
}
/** HOLD the inert walk for as long as a modal is open (round QZ pass 2, lane FQ2 — reviewer S2 left the conflict and restore
 *  dialogs' focus trap UNRESOLVED: the keyboard walk hit its 60-stop cap). inertOutside marks what is outside the dialog WHEN it opens;
 *  anything the page adds outside it afterwards (a status line, a toast, a launcher that mounts late) would be focusable. `opened` is
 *  the release of the walk made at open; `watch` calls back on every change to the page (watchPageChanges in the browser) and each
 *  change re-applies the walk to what is new — inertOutside skips what is already inert, so nothing is marked twice and every
 *  release clears only its own. Returns the release of all of them. */
function holdInertOutside(node: InertNode, opened: () => void, watch: (onChange: () => void) => () => void): () => void {
  const releases: Array<() => void> = [opened]
  const stop = watch(() => { releases.push(inertOutside(node)) })
  return () => { stop(); for (const r of releases.splice(0)) r() }
}
/** The browser's page watch for holdInertOutside: every node added or removed anywhere under <body> (attribute changes — the inert
 *  marks themselves — are not watched, so a re-walk never wakes the watch). */
function watchPageChanges(onChange: () => void): () => void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => undefined
  const mo = new MutationObserver(onChange)
  mo.observe(document.body, { childList: true, subtree: true })
  return () => mo.disconnect()
}
/** The modals open now, oldest first — only the topmost one moves Tab (a second dialog opened over the first owns the keyboard). */
const openModals: object[] = []
/** The slice of an element the dialog's Tab order reads (so its guard, scripts/wave159-fq2-guard.ts, drives it on plain objects). */
type TabCandidate = { tabIndex: number; hidden?: boolean; disabled?: boolean; closest(sel: string): unknown; getClientRects(): ArrayLike<unknown> }
/** PURE over the dialog's subtree — its SEQUENTIAL focus stops, in document order: tabIndex 0 or more (a roving radio group's
 *  unselected radios, tabindex -1, are not stops), not disabled, not inside anything inert or hidden, and laid out. */
function dialogTabStops<T extends TabCandidate>(dialog: { querySelectorAll(sel: string): ArrayLike<T> }): T[] {
  return Array.from(dialog.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex], [contenteditable='true']"))
    .filter((el) => el.tabIndex >= 0 && !el.disabled && !el.hidden && !el.closest("[inert], [hidden], [aria-hidden='true']") && el.getClientRects().length > 0)
}
/** PURE — where Tab (or Shift+Tab) goes in a dialog whose stops are `stops`: the next (previous) stop, wrapping at either end. From
 *  focus OUTSIDE the stops — the page behind, <body>, the dialog's own container — it goes to the first stop that FOLLOWS the
 *  focused element (`follows(a, b)`: b comes after a in the document), else the first stop (Shift+Tab: the last that precedes it,
 *  else the last stop). null only when the dialog has no stop at all. */
function nextDialogStop<T>(stops: readonly T[], active: T | null, back: boolean, follows: (a: T, b: T) => boolean): T | null {
  if (!stops.length) return null
  const i = active ? stops.indexOf(active) : -1
  if (i >= 0) return stops[(i + (back ? stops.length - 1 : 1)) % stops.length]
  if (active) {
    if (!back) { const after = stops.find((s) => follows(active, s)); if (after) return after }
    else { const before = [...stops].reverse().find((s) => follows(s, active)); if (before) return before }
  }
  return back ? stops[stops.length - 1] : stops[0]
}
function Modal({ label, onClose, size = "md", focusFirst = true, children }: { label: string; onClose: () => void; size?: "md" | "lg" | "xl"; focusFirst?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    // focus moves in, and goes back to whatever opened the dialog when it closes (WCAG 2.4.3)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const el = ref.current
    // everything behind the dialog is inert while it is open, so Tab can only cycle the dialog's own controls
    // (round QZ pass 2: and HELD — whatever the page adds outside the dialog while it is open is made inert too)
    const release = overlayRef.current ? holdInertOutside(overlayRef.current as unknown as InertNode, inertOutside(overlayRef.current as unknown as InertNode), watchPageChanges) : () => undefined
    const first = focusFirst ? el?.querySelector<HTMLElement>("button, input, select, textarea") : null
    ;(first ?? el)?.focus()
    // THE TAB ORDER IS THE DIALOG'S OWN (round QZ pass 2, lane FQ2). The trap used to be an onKeyDown on the overlay: it acted only
    // while focus was ALREADY inside, only on the last control, and its list counted every <button> — a roving radio's
    // tabindex="-1" buttons too. A Tab pressed from anywhere outside (a node mounted outside after the dialog opened, focus
    // parked at the top of the page) went wherever the browser's order went. The capture's keyboard walk on both editor dialogs
    // (after-07e7: 60 distinct stops, never wrapping, against a dialog of 2–4 stops) is that leak. Every Tab now goes to the
    // dialog's next stop (nextDialogStop over dialogTabStops), from wherever focus is, and wraps — the topmost modal only.
    const token = {}
    openModals.push(token)
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || openModals[openModals.length - 1] !== token || !ref.current) return
      e.preventDefault()
      const stops = dialogTabStops<HTMLElement>(ref.current)
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const next = nextDialogStop(stops, active, e.shiftKey, (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING))
      ;(next ?? ref.current).focus()
    }
    document.addEventListener("keydown", onTab, true)
    return () => {
      document.removeEventListener("keydown", onTab, true)
      const at = openModals.indexOf(token)
      if (at >= 0) openModals.splice(at, 1)
      release()
      if (opener?.isConnected) opener.focus()
    }
  }, [focusFirst])
  return (
    <div ref={overlayRef} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose() }}
      // a press on the backdrop keeps focus in the dialog (it used to fall to <body>, and Tab then left for the editor behind)
      onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); ref.current?.focus() } }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-white/10 bg-vip-ink p-6 text-vip-porcelain shadow-2xl shadow-black/60 focus:outline-none ${size === "xl" ? "max-w-5xl" : size === "lg" ? "max-w-3xl" : "max-w-2xl"}`}>{children}</div>
    </div>
  )
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ds-dialog-title" className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div ref={ref} tabIndex={-1} className="mx-auto max-w-[1500px] p-4 focus:outline-none sm:p-6" onKeyDown={(e) => { if (e.key === "Escape" && e.target === e.currentTarget) onClose() }}>
        <div className="mb-4 flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Design Studio</p>
            <h2 id="ds-dialog-title" className="truncate text-xl font-bold">{title}</h2>
          </div>
          <Button type="button" variant="outline" onClick={onClose} className="ml-auto min-h-touch" aria-label="Close the Design Studio"><X className="h-4 w-4" aria-hidden /><span className="ml-1 hidden sm:inline">Close</span></Button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** THE GALLERY (round QZ, lane QT): every first-party template, grouped by the purpose the gallery was opened for (that purpose's
 *  templates first, then everything else — nothing hidden), with a filter to change purpose, and each thumbnail drawn FINISHED in
 *  the tenant's brand kit (designGalleryThumbnail: the logo, the listing's facts or a labeled sample listing, sample photographs,
 *  a sample code) instead of the editor's placeholders. */
type SamplePhotos = { photos: string[]; portrait: string | null }
/** The gallery's sample photographs as small data URIs, made in the browser from the same three files DESIGN_GALLERY_SAMPLE names
 *  (round QZ, lane FD — reviewer B: "Previews use … sample photos" over blank photo slots; the thumbnail draws a photo only from an
 *  https origin or a data URI, so a page served over http showed none). Each is drawn once to a 360 px canvas and kept as a JPEG;
 *  null until all are ready (or when any fails), and the gallery then claims no sample photos. Same-origin files only. */
function useSampleGalleryPhotos(enabled: boolean): SamplePhotos | null {
  const [made, setMade] = useState<SamplePhotos | null>(null)
  useEffect(() => sampleGalleryPhotosEffect(enabled, loadSampleGalleryPhotos, setMade), [enabled])
  return made
}
/** The sample photographs, made ONCE per page load and shared by every mount (a failed attempt is forgotten, so the next mount tries
 *  again). */
let sampleGalleryPhotosOnce: Promise<SamplePhotos | null> | null = null
function loadSampleGalleryPhotos(): Promise<SamplePhotos | null> {
  if (typeof document === "undefined") return Promise.resolve(null)
  if (sampleGalleryPhotosOnce) return sampleGalleryPhotosOnce
  const toData = (path: string) => new Promise<string | null>((resolve) => {
    const img = new window.Image()
    img.onload = () => {
      try {
        const w = 360, h = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w))
        const c = document.createElement("canvas"); c.width = w; c.height = h
        const g = c.getContext("2d")
        if (!g) return resolve(null)
        g.drawImage(img, 0, 0, w, h)
        resolve(c.toDataURL("image/jpeg", 0.72))
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = path
  })
  const made = Promise.all([...DESIGN_GALLERY_SAMPLE.photos.map((p) => toData(p.path)), toData(DESIGN_GALLERY_SAMPLE.portrait.path)]).then((r): SamplePhotos | null => {
    const photos = r.slice(0, -1)
    return photos.every((x): x is string => typeof x === "string") ? { photos, portrait: r[r.length - 1] ?? null } : null
  })
  sampleGalleryPhotosOnce = made
  void made.then((r) => { if (!r && sampleGalleryPhotosOnce === made) sampleGalleryPhotosOnce = null })
  return made
}
/** THE EFFECT BODY of useSampleGalleryPhotos, pure over its three inputs (round QZ pass 2, lane FQ2). The gallery's previews showed
 *  bare white-to-teal gradients where every photograph belonged (reviewer S2, studio-gallery): the old effect set a `started` ref
 *  on its first run and returned early on any later one, and React's development double-run (reactStrictMode: true — mount, cleanup,
 *  mount) cancelled the first run's result in its cleanup and then skipped the second, so the photographs never arrived. Every run
 *  now asks the shared loader again (it loads once) and only a run that is still mounted sets the state. Returns the cleanup.
 *  @proofSeam test:wave159-fq2 drives it through mount → cleanup → mount (designStudioEditorProofSeam.sampleGalleryPhotosEffect). */
function sampleGalleryPhotosEffect(enabled: boolean, load: () => Promise<SamplePhotos | null>, set: (v: SamplePhotos) => void): (() => void) | undefined {
  if (!enabled) return undefined
  let live = true
  void load().then((r) => { if (live && r) set(r) })
  return () => { live = false }
}
function GalleryView({ brand, listing, purpose, onPurpose, busy, onPick, listings, onListing, listingsError = null, samplePhotos = null }: { brand: DesignBrand; listing: DesignListingFacts | null; purpose: DesignGalleryPurpose | null; onPurpose: (p: DesignGalleryPurpose | null) => void; busy: boolean; onPick: (id: string) => void
  /** round QZ (lane FD): "Which listing?" — shown when the studio passes the seat's listings and a chooser */
  listings?: DesignListingFacts[]; onListing?: (id: string | null) => void; listingsError?: string | null; samplePhotos?: SamplePhotos | null }) {
  const items = (ts: typeof DESIGN_TEMPLATES) => ts.map((t) => ({ id: t.id, label: t.label, sub: galleryCardSub(DESIGN_ARTIFACT_TYPES[t.artifactType].label, DESIGN_SIZES[t.size].label), doc: t.build() }))
  const { first, rest } = designGalleryOrder(DESIGN_TEMPLATES, purpose)
  const chips: Array<[DesignGalleryPurpose | null, string]> = [[null, "All templates"], ...(Object.entries(DESIGN_GALLERY_PURPOSES) as Array<[DesignGalleryPurpose, { label: string }]>).map(([k, v]) => [k, v.label] as [DesignGalleryPurpose, string])]
  // the copy claims sample photographs only where they are drawn: a data URI made here, or an https page (designGalleryThumbnail)
  const origin = typeof window === "undefined" ? "" : window.location.origin
  const photosShown = !!samplePhotos || /^https:\/\//.test(origin)
  const choices = listings ?? []
  const where = (l: DesignListingFacts) => [l.address, l.city].filter(Boolean).join(", ") || "Unnamed listing"
  return (
    <section aria-labelledby="ds-gallery" className="space-y-4">
      <div>
        <h3 id="ds-gallery" className="text-base font-semibold">Start from a template</h3>
        {/* round QZ (lane FR-B): a reading measure — at 1440 the line ran the modal's full 1,370 px (reviewer S2) */}
        <p className="max-w-3xl text-sm text-muted-foreground">Every template is drawn in your brand kit&apos;s colors and fonts, and every one is original to this platform. {photosShown
          ? <>Previews use {listing ? "this listing's facts" : "a sample listing"} with sample photos; your design starts from the template, and you choose its photos.</>
          : <>Previews use {listing ? "this listing's facts" : "a sample listing"}; photo spaces stay empty until you choose your photos in the design.</>}</p>
      </div>
      {onListing ? (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium sm:max-w-md">
            Which listing?
            <select value={listing?.id ?? ""} onChange={(e) => onListing(e.target.value || null)} disabled={busy} className={`min-h-touch w-full min-w-0 rounded-md border border-border bg-card px-3 text-sm font-normal ${focusRing}`}>
              <option value="">No listing — preview a sample listing</option>
              {listing && !choices.some((l) => l.id === listing.id) ? <option value={listing.id}>{where(listing)}</option> : null}
              {choices.map((l) => <option key={l.id} value={l.id}>{where(l)}{l.price ? ` · $${Math.round(l.price).toLocaleString("en-US")}` : ""}</option>)}
            </select>
          </label>
          {listingsError ? <p role="alert" className="text-sm text-destructive">{listingsError} Pick a sample, or try again later.</p> : !choices.length ? <p className="text-sm text-muted-foreground">You have no listings to design for yet.</p> : listing ? <p role="status" className="min-h-touch flex items-center text-sm text-muted-foreground">Listing pieces start filled in with its address, price and facts.</p> : null}
        </div>
      ) : null}
      {/* round QZ (lane FR-B): with the select above, the banner only repeated the listing it names (reviewer S2) — the select carries
          the one line beside it; the banner stays where there is no select to name the listing */}
      {listing && !onListing ? (
        <p role="status" className="rounded-xl border border-border bg-muted/40 p-3 text-sm">Listing pieces start filled in with <span className="font-semibold">{[listing.address, listing.city].filter(Boolean).join(", ") || "this listing"}</span>: its address, price and facts.</p>
      ) : null}
      {/* one horizontal scroller below sm (seven chips took three rows at 390), wrapping from sm up. Round QZ pass 2 (lane FQ2):
          the row ran off the right edge at 390 with no cue that it scrolls (reviewer S2) — the last chip now fades out under the
          edge, the cue a phone reader knows, and the fade goes where the row wraps */}
      <div role="group" aria-label="Show templates for" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 pr-8 [-webkit-mask-image:linear-gradient(to_right,#000_calc(100%_-_3rem),transparent)] [mask-image:linear-gradient(to_right,#000_calc(100%_-_3rem),transparent)] sm:flex-wrap sm:overflow-visible sm:pr-1 sm:[-webkit-mask-image:none] sm:[mask-image:none]">
        {chips.map(([k, label]) => (
          <button key={k ?? "all"} type="button" aria-pressed={purpose === k} onClick={() => onPurpose(k)} className={`min-h-touch shrink-0 whitespace-nowrap rounded-full border px-3 text-sm ${purpose === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary"} ${focusRing}`}>{label}</button>
        ))}
      </div>
      {purpose ? (
        <>
          <div>
            <h4 className="text-sm font-semibold">{DESIGN_GALLERY_PURPOSES[purpose].label}</h4>
            <p className="text-xs text-muted-foreground">{DESIGN_GALLERY_PURPOSES[purpose].line}</p>
            <TemplateGrid brand={brand} listing={listing} samplePhotos={samplePhotos} busy={busy} onPick={onPick} items={items(first)} />
          </div>
          <div>
            <h4 className="text-sm font-semibold">Everything else</h4>
            <TemplateGrid brand={brand} listing={listing} samplePhotos={samplePhotos} busy={busy} onPick={onPick} items={items(rest)} />
          </div>
        </>
      ) : <TemplateGrid brand={brand} listing={listing} samplePhotos={samplePhotos} busy={busy} onPick={onPick} items={items(rest)} />}
    </section>
  )
}

/** PURE — a gallery card's second line (round QZ pass 2, lane FQ2; reviewer S2: "Story or reel cover · Story / reel cover 1080×1920"
 *  said the same thing twice, and "Tri-fold on Letter landscape (roll fold, 3.625 in tuck panel)" was printer jargon on a
 *  choose-a-template card). The piece's type, then its size without the printer's parenthesis; where the size's own words repeat
 *  the type's, only its measurements. The fold geometry stays where it is used: the editor's fold map and print check. */
function galleryCardSub(typeLabel: string, sizeLabel: string): string {
  const size = sizeLabel.replace(/\s*\([^)]*\)\s*/g, " ").trim()
  const dims = /\d[\d.]*\s*[×:x]\s*\d[\d.]*(\s*in)?$/.exec(size)?.[0] ?? null
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4)
  const typeWords = new Set(words(typeLabel))
  const repeats = words(size.replace(dims ?? "", "")).some((w) => typeWords.has(w))
  return `${typeLabel} · ${repeats && dims ? dims.trim() : size}`
}
/** PURE — the card's sample tag: every sample the thumbnail DREW, named once ("Sample listing and photos"); none drawn, no tag. */
function galleryTag(t: { sampleListing: boolean; sampleFigures?: boolean; samplePhotos: boolean }): string | null {
  const parts = [t.sampleListing ? "listing" : null, t.sampleFigures ? "figures" : null, t.samplePhotos ? "photos" : null].filter((x): x is string => !!x)
  if (!parts.length) return null
  return `Sample ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`}`
}
function TemplateGrid({ items, brand, listing, busy, onPick, samplePhotos = null }: { items: Array<{ id: string; label: string; sub: string; doc: DesignDocument }>; brand: DesignBrand; listing: DesignListingFacts | null; busy: boolean; onPick: (id: string) => void; samplePhotos?: SamplePhotos | null }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((t) => {
        // Only a piece ABOUT a listing previews the listing's facts — the one createFrom binds; any other piece previews the
        // labeled sample, so no card shows a listing its design would not carry.
        const ownListing = listing && DESIGN_ARTIFACT_TYPES[t.doc.artifactType as keyof typeof DESIGN_ARTIFACT_TYPES]?.listing ? listing : null
        const thumb = designGalleryThumbnail(t.doc, brand, { listing: ownListing, origin, pixelWidth: 240, samplePhotos })
        // Every card's SVG is inlined into ONE page, and templates reuse layer ids ("p1"), so an unscoped url(#c-p1) clips
        // a card's photo by ANOTHER card's clip path — the photo vanished from one card of the seller view. Scoped the way
        // the page strip scopes its thumbnails (scopeIds above).
        const svg = scopeIds(thumb.svg, `g-${t.id}-`)
        return (
          <li key={t.id}>
            <button type="button" disabled={busy} onClick={() => onPick(t.id)} className={`flex h-full w-full flex-col gap-2 rounded-xl border border-border bg-card p-2 text-left hover:border-primary ${focusRing}`} aria-label={`Start from ${t.label}`}>
              {/* one frame per card so every row lines up, whatever the piece's shape; the piece sits whole inside it */}
              <span aria-hidden className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-md bg-muted p-2 [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:w-auto [&>svg]:max-w-full [&>svg]:shadow-sm [&>svg]:ring-1 [&>svg]:ring-border" dangerouslySetInnerHTML={{ __html: svg }} />
              <span className="text-sm font-medium leading-tight">{t.label}</span>
              <span className="text-xs text-muted-foreground">{t.sub}</span>
              {/* the tag sits under the piece, never over it, so it cannot hide a heading */}
              {/* round QZ (lane FD): the tag says "Sample photos" only when a sample photograph was drawn in this card */}
              {/* round QZ pass 2 (lane FQ2): it names EVERY sample the card draws and nothing it does not — the newsletter, which prints
                  no listing, was tagged "Sample listing" under a banner naming the real one (reviewer S2) */}
              {galleryTag(thumb) ? <span className="mt-auto w-fit rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{galleryTag(thumb)}</span> : null}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// ── the round Z review repairs, driven by their guard (C2 merge base, C4 restore conflict, C8 radio keys, C7 slider token) ──────
/** The conflict rules and two controls this editor renders, handed to scripts/wave159-zrc-guard.ts so it drives the SAME code.
 *  @proofSeam test:wave159-zrc (wave 159 round Z review repair), test:wave159-qt (round QZ, the gallery) and test:wave159-fd (round QZ, the export gate and the modal) and test:wave159-fq2 (round QZ pass 2, the gallery photos, tags and review banner) drive designStudioEditorProofSeam directly on fixture inputs; its production caller is in this file. */
export const designStudioEditorProofSeam = { mergeForConflict, conflictAfterRefusal, restoreConflict, conflictChoices, CHOICE_LABEL, radioKeyDown, rovingStop, Seg, Slider, Swatches,
  // round QZ (lane QT): the gallery as the studio shows it — test:wave159-qt renders it to static markup and reads its thumbnails
  GalleryView,
  // round QZ (lane FD): test:wave159-fd renders the export controls with and without blockers, and drives the modal's inert walk
  // on a plain object tree
  ExportControls, inertOutside,
  // round QZ pass 2 (lane FQ2): test:wave159-fq2 drives the sample-photo effect through React's development double-run, the card's
  // second line and sample tag, the review view's width banner and its blocker lines, and the dialogs' own Tab order
  sampleGalleryPhotosEffect, galleryCardSub, galleryTag, reviewCanDo, blockerLine, holdInertOutside, dialogTabStops, nextDialogStop,
  // round QZ (lane FR-B): the Layers list's telling-apart names, a merge choice's side in words, and the restore dialog's "how long ago"
  layerListNames, conflictSideWords, ago, conflictSides, conflictChoiceLabel, conflictColorLine, ColorValue }
