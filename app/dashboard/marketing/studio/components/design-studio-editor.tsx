"use client"

// THE DESIGN STUDIO EDITOR (wave 159, lane 159S — OC-29, G159-11). A first-party, Canva-like editor for every marketing piece:
// pages → ordered layers (text, data field, photo, shape, QR code, and the locked compliance imprint). Loaded ONLY by dynamic
// import from its one mount point (content-command-center.tsx). It reads and writes ONLY through the session doors in
// app/actions/marketing-studio.ts (loadDesignStudioAction … exportDesignAction); the server re-checks every rule, so nothing
// here is trusted — the checks shown live are a preview of the server's.
//
// The page is drawn by the SAME SVG builder the PNG export rasterises (lib/design-studio/design-document.ts pageSvg), so what you
// see is what exports. Every control on this screen works; a control that is not built is not shown.

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import {
  loadDesignStudioAction, createDesignAction, readDesignAction, saveDesignAction, saveDesignVersionAction, readDesignVersionAction,
  requestDesignApprovalAction, saveDesignAsTemplateAction, placeDesignQrAction, exportDesignAction,
} from "@/app/actions/marketing-studio"
import {
  DESIGN_SIZES, DESIGN_TEMPLATES, DESIGN_FIELDS, DESIGN_ICONS, DESIGN_ARTIFACT_TYPES, BRAND_COLOR_TOKENS, COLOR_TOKEN_LABEL, DESIGN_LIMITS,
  pageSvg, mapLayer, reorderLayer, removeLayer, snapBox, alignToPage, applyBrandKit, newLayer, validateDesignStructure, isDesignColor, designFolds, printQaPanelHtml,
  type DesignDocument, type DesignLayer, type DesignBrand, type DesignListingFacts, type DesignColor, type DesignFieldKey, type DesignIcon,
} from "@/lib/design-studio/design-document"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Loader2, Undo2, Redo2, Save, X, Download, Type, Image as ImageIcon, Square, Circle, QrCode, Database, Trash2, ChevronUp, ChevronDown,
  ChevronsUp, ChevronsDown, Lock, Plus, Copy, Send, Palette, History, LayoutTemplate, AlignLeft, AlignCenter, AlignRight, Waves, Star,
} from "lucide-react"

type MediaItem = { table: "marketing_assets" | "listing_media"; id: string; label: string; url: string; thumbUrl: string | null; rights: { basis: string; holder: string; credit?: string | null; licenseRef?: string | null }; listingId: string | null }
type Studio = { brand: DesignBrand; templates: Array<{ id: string; label: string; description: string; artifactType: string; size: string; origin: string; author: string }>; tenantTemplates: Array<{ id: string; label: string; artifactType: string; shared: boolean; doc: DesignDocument }>; designs: Array<{ id: string; title: string; artifactType: string; revision: number; updatedAt: string | null; approval: string }> }
type Opened = { id: string; revision: number; versions: Array<{ n: number; name: string; at: string; revision: number }>; exports: Array<{ format: string; revision: number; sha256: string; at: string; byteSize: number }>; approval: string; brand: DesignBrand; media: MediaItem[]; listings: DesignListingFacts[]; issues: Array<{ id: string; label: string }> }
type SaveState = "saved" | "unsaved" | "saving" | "refused" | "conflict"

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
const APPROVAL_LABEL: Record<string, string> = { draft: "Draft", awaiting_approval: "Awaiting approval", approved: "Approved", rejected: "Changes requested", reopened: "Edited after approval — re-approval needed" }
const KIND_LABEL: Record<DesignLayer["kind"], string> = { text: "Text", field: "Data field", image: "Image", shape: "Shape", qr: "QR code", imprint: "Compliance imprint" }
const AUTOSAVE_MS = 1500
const HISTORY_MAX = 80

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

export default function DesignStudioEditor({ initialDesignId, onClose }: { initialDesignId?: string | null; onClose: () => void }) {
  const [studio, setStudio] = useState<Studio | null>(null)
  const [studioError, setStudioError] = useState<string | null>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [doc, setDoc] = useState<DesignDocument | null>(null)
  const [past, setPast] = useState<DesignDocument[]>([])
  const [future, setFuture] = useState<DesignDocument[]>([])
  const [pageIndex, setPageIndex] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [serverErrors, setServerErrors] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [guides, setGuides] = useState<Array<{ axis: "x" | "y"; at: number }>>([])
  const [versionName, setVersionName] = useState("")
  const [templateName, setTemplateName] = useState("")
  const [qrDest, setQrDest] = useState("")
  const [hex, setHex] = useState("")
  const [canvasWidth, setCanvasWidth] = useState(640)
  /** On a wide screen the whole page fits the window's height (the toolbar stays in view); on a phone it fits the width. */
  const [fitHeight, setFitHeight] = useState<number>(Infinity)

  const docRef = useRef<DesignDocument | null>(null)
  const revisionRef = useRef(0)
  const savedJsonRef = useRef("")
  const savingRef = useRef<Promise<boolean> | null>(null)
  const dragRef = useRef<{ mode: "move" | "resize"; corner?: "nw" | "ne" | "sw" | "se"; startX: number; startY: number; box: { x: number; y: number; w: number; h: number }; before: DesignDocument; moved: boolean } | null>(null)
  const canvasBoxRef = useRef<HTMLDivElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  docRef.current = doc

  // ── load the studio (brand kit, gallery, my designs) ──────────────────────────────────────────────────────────────────────
  const loadStudio = useCallback(async () => {
    const r = await loadDesignStudioAction()
    if (!r.ok) { setStudioError(r.error); return }
    setStudio(r as unknown as Studio); setStudioError(null)
  }, [])
  useEffect(() => { void loadStudio() }, [loadStudio])

  const openDesign = useCallback(async (id: string) => {
    setBusy("open"); setMessage(null); setServerErrors([])
    const r = await readDesignAction(id)
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    const o = r as unknown as Opened & { doc: DesignDocument }
    setOpened({ id: o.id, revision: o.revision, versions: o.versions, exports: o.exports, approval: o.approval, brand: o.brand, media: o.media, listings: o.listings, issues: o.issues ?? [] })
    revisionRef.current = o.revision
    savedJsonRef.current = JSON.stringify(o.doc)
    setDoc(o.doc); setPast([]); setFuture([]); setPageIndex(0); setSelectedId(null); setSaveState("saved")
  }, [])
  useEffect(() => { if (initialDesignId) void openDesign(initialDesignId) }, [initialDesignId, openDesign])

  const createFrom = async (templateId: string) => {
    setBusy("create"); setMessage(null)
    const r = await createDesignAction(templateId)
    setBusy(null)
    if (!r.ok) { setMessage(r.error); return }
    await openDesign(r.id)
    void loadStudio()
  }

  // ── canvas width (the page scales to the space it has) ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver((es) => { const w = es[0]?.contentRect.width; if (w) setCanvasWidth(Math.max(240, Math.floor(w))) })
    ro.observe(el)
    const onResize = () => setFitHeight(window.innerWidth >= 1024 ? Math.max(320, window.innerHeight - 190) : Infinity)
    onResize()
    window.addEventListener("resize", onResize)
    return () => { ro.disconnect(); window.removeEventListener("resize", onResize) }
  }, [opened?.id])

  // ── edits (every edit is one undo step) ───────────────────────────────────────────────────────────────────────────────────
  const commit = useCallback((next: DesignDocument, before?: DesignDocument) => {
    const prev = before ?? docRef.current
    if (prev) { setPast((p) => [...p.slice(-(HISTORY_MAX - 1)), prev]); setFuture([]) }
    setDoc(next)
  }, [])
  const undo = () => { if (!past.length || !doc) return; setFuture((f) => [doc, ...f]); setDoc(past[past.length - 1]); setPast((p) => p.slice(0, -1)) }
  const redo = () => { if (!future.length || !doc) return; setPast((p) => [...p, doc]); setDoc(future[0]); setFuture((f) => f.slice(1)) }

  // ── save (autosave and the Save button are the same door; the server refuses anything it cannot prove) ───────────────────
  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) await savingRef.current
    const id = opened?.id, cur = docRef.current
    if (!id || !cur) return false
    const json = JSON.stringify(cur)
    if (json === savedJsonRef.current) return true
    const run = (async () => {
      setSaveState("saving")
      const r = await saveDesignAction(id, cur, revisionRef.current)
      if (!r.ok) {
        setSaveState(r.conflict ? "conflict" : "refused")
        setServerErrors(r.errors?.length ? r.errors : [r.error])
        return false
      }
      revisionRef.current = r.revision
      setOpened((o) => (o ? { ...o, revision: r.revision, approval: o.approval === "approved" ? "reopened" : o.approval } : o))
      setServerErrors(r.warnings ?? [])
      // the server stamps each photo's URL and rights from the media record; adopt its copy only if nothing changed meanwhile
      if (JSON.stringify(docRef.current) === json) { savedJsonRef.current = JSON.stringify(r.doc); setDoc(r.doc as DesignDocument) } else savedJsonRef.current = json
      setSaveState(JSON.stringify(docRef.current) === savedJsonRef.current || JSON.stringify(docRef.current) === json ? "saved" : "unsaved")
      return true
    })()
    savingRef.current = run
    try { return await run } finally { savingRef.current = null }
  }, [opened?.id])

  useEffect(() => {
    if (!doc || !opened) return
    if (JSON.stringify(doc) === savedJsonRef.current) return
    if (saveState !== "saving") setSaveState("unsaved")
    if (dragRef.current) return
    const t = setTimeout(() => { void save() }, AUTOSAVE_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, opened?.id])

  const flush = async () => {
    const ok = await save()
    if (!ok) setMessage("Your latest edit is not saved — fix what is listed, then try again.")
    return ok
  }

  // ── derived ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const brand = opened?.brand ?? studio?.brand ?? null
  const size = doc ? DESIGN_SIZES[doc.size] : null
  const page = doc?.pages[pageIndex] ?? null
  const selected = page?.layers.find((l) => l.id === selectedId) ?? null
  const listing = useMemo(() => (doc?.bindings.listingId ? opened?.listings.find((l) => l.id === doc.bindings.listingId) ?? null : null), [doc?.bindings.listingId, opened?.listings])
  const scale = size ? Math.min(canvasWidth / size.width, fitHeight / size.height, 1.6) : 1
  const images = useMemo(() => {
    const m: Record<string, { href: string; width: number; height: number }> = {}
    for (const l of page?.layers ?? []) {
      if (l.kind !== "image") continue
      if (l.role === "logo" && brand?.logoUrl) m[l.id] = { href: brand.logoUrl, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
      if (l.role === "photo" && l.src && /^https:\/\//.test(l.src)) m[l.id] = { href: l.src, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
    }
    return m
  }, [page, brand?.logoUrl])
  // The issue line previews the chosen issue's label (the export re-reads it from the issue's send record).
  const issue = useMemo(() => (doc?.bindings.issueId ? opened?.issues.find((x) => x.id === doc.bindings.issueId) ?? null : null), [doc?.bindings.issueId, opened?.issues])
  const printsIssue = useMemo(() => !!doc?.pages.some((p) => p.layers.some((l) => l.kind === "field" && l.field === "issue.label")), [doc])
  const svg = useMemo(() => (doc && brand && size ? pageSvg(doc, pageIndex, { brand, listing, facts: { issue }, images, mode: "editor" }, { pixelWidth: Math.round(size.width * scale) }) : ""), [doc, brand, listing, issue, images, pageIndex, scale, size])
  const check = useMemo(() => (doc && brand ? validateDesignStructure(doc, brand) : null), [doc, brand])

  // ── layer operations ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const patch = (id: string, f: (l: DesignLayer) => DesignLayer) => { if (doc) commit(mapLayer(doc, pageIndex, id, f)) }
  const addLayer = (kind: Parameters<typeof newLayer>[0]) => {
    if (!doc || !size || !page) return
    if (page.layers.length >= DESIGN_LIMITS.layersPerPage) { setMessage(`A page holds at most ${DESIGN_LIMITS.layersPerPage} layers.`); return }
    const ids = new Set(doc.pages.flatMap((p) => p.layers.map((l) => l.id)))
    const l = newLayer(kind, size, ids)
    const at = page.layers.findIndex((x) => x.kind === "imprint")
    const layers = [...page.layers]
    layers.splice(at < 0 ? layers.length : at, 0, l) // below the imprint, so nothing new covers it
    commit({ ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...p, layers } : p)) })
    setSelectedId(l.id)
  }
  const nudge = (dx: number, dy: number, resize = false) => {
    if (!selected || selected.locked) return
    patch(selected.id, (l) => (resize ? { ...l, w: Math.max(4, l.w + dx), h: Math.max(4, l.h + dy) } : { ...l, x: l.x + dx, y: l.y + dy }))
  }
  const addPage = (duplicate: boolean) => {
    if (!doc || !page) return
    if (doc.pages.length >= DESIGN_LIMITS.pages) { setMessage(`A design holds at most ${DESIGN_LIMITS.pages} pages.`); return }
    const ids = new Set(doc.pages.flatMap((p) => p.layers.map((l) => l.id)))
    const fresh = (base: string) => { let id = ""; do { id = `${base}${Math.random().toString(36).slice(2, 8)}` } while (ids.has(id)); ids.add(id); return id }
    const imprint = page.layers.find((l) => l.kind === "imprint")
    const layers = duplicate ? page.layers.map((l) => ({ ...l, id: fresh(l.id.slice(0, 2)) })) : imprint ? [{ ...imprint, id: fresh("im") }] : []
    const np = { id: fresh("pg"), name: duplicate ? `${page.name} (copy)` : `Page ${doc.pages.length + 1}`, background: page.background, layers }
    const pages = [...doc.pages]
    pages.splice(pageIndex + 1, 0, np)
    commit({ ...doc, pages }); setPageIndex(pageIndex + 1); setSelectedId(null)
  }
  const deletePage = () => {
    if (!doc || doc.pages.length < 2) return
    commit({ ...doc, pages: doc.pages.filter((_, i) => i !== pageIndex) }); setPageIndex(Math.max(0, pageIndex - 1)); setSelectedId(null)
  }

  // ── pointer: select, drag (with snapping), resize ─────────────────────────────────────────────────────────────────────────
  const toDoc = (e: { clientX: number; clientY: number }) => {
    const r = canvasBoxRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }
  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!page || !doc) return
    const p = toDoc(e)
    const corner = (e.target as HTMLElement).dataset?.corner as "nw" | "ne" | "sw" | "se" | undefined
    let target = corner && selected ? selected : null
    if (!target) for (let i = page.layers.length - 1; i >= 0; i--) { const l = page.layers[i]; if (l.hidden) continue; if (p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h) { target = l; break } }
    setSelectedId(target?.id ?? null)
    canvasBoxRef.current?.focus()
    if (!target || target.locked) return
    dragRef.current = { mode: corner ? "resize" : "move", corner, startX: p.x, startY: p.y, box: { x: target.x, y: target.y, w: target.w, h: target.h }, before: doc, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || !selected || !size || !doc || !page) return
    const p = toDoc(e)
    const dx = p.x - d.startX, dy = p.y - d.startY
    if (!d.moved && Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    d.moved = true
    let box = { ...d.box }
    if (d.mode === "move") {
      const others = page.layers.filter((l) => l.id !== selected.id && !l.hidden).map((l) => ({ x: l.x, y: l.y, w: l.w, h: l.h }))
      const s = snapBox({ ...box, x: box.x + dx, y: box.y + dy }, others, size, 6 / scale)
      box = { ...box, x: s.x, y: s.y }; setGuides(s.guides)
    } else {
      const c = d.corner!
      if (c.includes("e")) box.w = Math.max(6, d.box.w + dx)
      if (c.includes("s")) box.h = Math.max(6, d.box.h + dy)
      if (c.includes("w")) { box.w = Math.max(6, d.box.w - dx); box.x = d.box.x + d.box.w - box.w }
      if (c.includes("n")) { box.h = Math.max(6, d.box.h - dy); box.y = d.box.y + d.box.h - box.h }
    }
    setDoc(mapLayer(d.before, pageIndex, selected.id, (l) => ({ ...l, ...box })))
  }
  const onCanvasPointerUp = () => {
    const d = dragRef.current
    dragRef.current = null
    setGuides([])
    if (d?.moved && docRef.current) { setPast((p) => [...p.slice(-(HISTORY_MAX - 1)), d.before]); setFuture([]); setDoc({ ...docRef.current }) }
  }
  const onCanvasKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return }
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void flush(); return }
    if (!selected) return
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (arrows[e.key]) { e.preventDefault(); nudge(arrows[e.key][0], arrows[e.key][1], e.altKey); return }
    if ((e.key === "Delete" || e.key === "Backspace") && selected.kind !== "imprint") { e.preventDefault(); commit(removeLayer(doc!, pageIndex, selected.id)); setSelectedId(null) }
    if (e.key === "Escape") setSelectedId(null)
  }

  // ── server actions on the saved design ────────────────────────────────────────────────────────────────────────────────────
  const doExport = async (format: "pdf" | "png") => {
    if (!opened) return
    setBusy(format); setMessage(null)
    if (!(await flush())) { setBusy(null); return }
    const r = await exportDesignAction(opened.id, format, revisionRef.current, pageIndex)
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
    setOpened((o) => (o ? { ...o, versions: [...o.versions, { n: r.n, name: versionName.trim(), at: new Date().toISOString(), revision: revisionRef.current }] } : o))
    setVersionName(""); setMessage(`Version ${r.n} saved.`)
  }
  const loadVersion = async (n: number) => {
    if (!opened) return
    const r = await readDesignVersionAction(opened.id, n)
    if (!r.ok) { setMessage(r.error); return }
    commit(r.doc as DesignDocument); setPageIndex(0); setSelectedId(null)
    setMessage(`Loaded "${r.name}". It becomes the current design when it saves — undo brings back what you had.`)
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
    const keep = selected.id
    await openDesign(opened.id)
    setSelectedId(keep)
    setMessage(`QR code placed. It scans to ${r.scanUrl} and is tracked for this design.`)
  }
  const pickPhoto = (m: MediaItem) => {
    if (!selected || selected.kind !== "image" || selected.role !== "photo") return
    const id = selected.id
    const apply = (w: number | null, h: number | null) => patch(id, (l) => (l.kind === "image" ? { ...l, assetRef: { table: m.table, id: m.id }, src: m.url, rights: null, naturalWidth: w, naturalHeight: h, alt: l.alt || m.label } : l))
    const img = new window.Image()
    img.onload = () => apply(img.naturalWidth, img.naturalHeight)
    img.onerror = () => apply(null, null)
    img.src = m.url
  }

  // ── gallery (no design open) ──────────────────────────────────────────────────────────────────────────────────────────────
  if (!opened || !doc || !size || !page || !brand) {
    return (
      <Shell onClose={onClose} title="Design Studio">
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
                <TemplateGrid brand={studio.brand} busy={!!busy} onPick={createFrom} items={studio.tenantTemplates.map((t) => ({ id: t.id, label: t.label, sub: `${t.shared ? "Shared with the workspace" : "Yours"} · ${DESIGN_ARTIFACT_TYPES[t.artifactType as keyof typeof DESIGN_ARTIFACT_TYPES]?.label ?? t.artifactType}`, doc: t.doc }))} />
              </section>
            ) : null}
            <section aria-labelledby="ds-gallery">
              <h3 id="ds-gallery" className="text-base font-semibold">Start from an original template</h3>
              <p className="text-sm text-muted-foreground">Each one is drawn in your brand kit&apos;s colours. Every template is original to this platform (first-party) — none is copied from a marketplace.</p>
              <TemplateGrid brand={studio.brand} busy={!!busy} onPick={createFrom} items={DESIGN_TEMPLATES.map((t) => ({ id: t.id, label: t.label, sub: `${DESIGN_ARTIFACT_TYPES[t.artifactType].label} · ${DESIGN_SIZES[t.size].label} · original (${t.author})`, doc: t.build() }))} />
            </section>
          </div>
        )}
      </Shell>
    )
  }

  // ── the editor ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const sizeLabel = `${size.label}${size.print ? " · 0.125 in bleed" : ""}`
  const saveWords: Record<SaveState, string> = { saved: `Saved · revision ${opened.revision}`, unsaved: "Unsaved changes…", saving: "Saving…", refused: "Not saved — see below", conflict: "Changed elsewhere — reload" }
  const colorField = (label: string, value: DesignColor | null | undefined, set: (c: DesignColor | null) => void, allowNone = false) => (
    <label className="block text-xs">
      <span className="text-muted-foreground">{label}</span>
      <select className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`} value={value ?? ""} onChange={(e) => set(e.target.value === "" ? null : (e.target.value as DesignColor))}>
        {allowNone ? <option value="">None</option> : null}
        {BRAND_COLOR_TOKENS.map((t) => <option key={t} value={t}>{COLOR_TOKEN_LABEL[t]}</option>)}
        {value && !(BRAND_COLOR_TOKENS as readonly string[]).includes(value) ? <option value={value}>Custom {value}</option> : null}
      </select>
    </label>
  )
  const boxFields = selected ? (
    <div className="grid grid-cols-4 gap-2">
      {(["x", "y", "w", "h"] as const).map((k) => (
        <label key={k} className="text-xs"><span className="text-muted-foreground">{k === "w" ? "Width" : k === "h" ? "Height" : k.toUpperCase()}</span>
          <Input type="number" disabled={!!selected.locked} value={Math.round(selected[k])} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) patch(selected.id, (l) => ({ ...l, [k]: k === "w" || k === "h" ? Math.max(4, v) : v })) }} className="h-9 px-2" />
        </label>
      ))}
    </div>
  ) : null

  return (
    <Shell onClose={onClose} title={doc.title}>
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3" role="toolbar" aria-label="Design tools">
        <label className="sr-only" htmlFor="ds-title">Design title</label>
        <Input id="ds-title" value={doc.title} maxLength={DESIGN_LIMITS.title} onChange={(e) => commit({ ...doc, title: e.target.value })} className="h-9 w-full min-w-0 sm:w-64" />
        <Button type="button" variant="outline" size="sm" onClick={undo} disabled={!past.length} aria-label="Undo" className="min-h-touch"><Undo2 className="h-4 w-4" aria-hidden /></Button>
        <Button type="button" variant="outline" size="sm" onClick={redo} disabled={!future.length} aria-label="Redo" className="min-h-touch"><Redo2 className="h-4 w-4" aria-hidden /></Button>
        <Button type="button" variant="outline" size="sm" onClick={() => void flush()} disabled={saveState === "saving" || saveState === "saved"} className="min-h-touch"><Save className="mr-1 h-4 w-4" aria-hidden />Save</Button>
        <span role="status" aria-live="polite" className={`text-xs ${saveState === "refused" || saveState === "conflict" ? "text-destructive" : "text-muted-foreground"}`}>{saveWords[saveState]}</span>
        {saveState === "conflict" ? <Button type="button" size="sm" variant="outline" onClick={() => void openDesign(opened.id)} className="min-h-touch">Reload</Button> : null}
        <span className="ml-auto flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void doExport("png")} disabled={!!busy} className="min-h-touch">{busy === "png" ? <Loader2 className="mr-1 h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Download className="mr-1 h-4 w-4" aria-hidden />}PNG (this page)</Button>
          <Button type="button" size="sm" onClick={() => void doExport("pdf")} disabled={!!busy} className="min-h-touch">{busy === "pdf" ? <Loader2 className="mr-1 h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <Download className="mr-1 h-4 w-4" aria-hidden />}{size.print ? "Print PDF" : "PDF"}</Button>
        </span>
      </div>

      {message ? <p role="status" className="mt-3 rounded-xl border border-border bg-muted/50 p-3 text-sm">{message}</p> : null}
      {serverErrors.length > 0 ? (
        <ul role="alert" className={`mt-3 space-y-1 rounded-xl border p-3 text-sm ${saveState === "refused" || saveState === "conflict" || message?.includes("not") ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-warning/30 bg-warning/5 text-foreground"}`}>
          {serverErrors.map((e, i) => <li key={i}>{e.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}
        </ul>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
        {/* left: pages, add, layers */}
        <aside className="order-2 space-y-4 lg:order-1" aria-label="Pages and layers">
          <section aria-labelledby="ds-pages" className="rounded-xl border border-border p-3">
            <h4 id="ds-pages" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pages · {sizeLabel}</h4>
            <ol className="mt-2 flex flex-wrap gap-1">
              {doc.pages.map((p, i) => (
                <li key={p.id}><button type="button" aria-current={i === pageIndex ? "page" : undefined} onClick={() => { setPageIndex(i); setSelectedId(null) }} className={`min-h-touch rounded-md border px-2 text-xs ${i === pageIndex ? "border-primary bg-primary/10 font-semibold" : "border-border"} ${focusRing}`}>{i + 1}. {p.name}</button></li>
              ))}
            </ol>
            <div className="mt-2 flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => addPage(false)} className="min-h-touch"><Plus className="mr-1 h-3 w-3" aria-hidden />Page</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => addPage(true)} className="min-h-touch"><Copy className="mr-1 h-3 w-3" aria-hidden />Duplicate</Button>
              {doc.pages.length > 1 ? <Button type="button" size="sm" variant="outline" onClick={deletePage} className="min-h-touch"><Trash2 className="mr-1 h-3 w-3" aria-hidden />Delete page</Button> : null}
            </div>
            <div className="mt-2">{colorField("Page background", page.background, (c) => commit({ ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...p, background: c ?? "white" } : p)) }))}</div>
          </section>

          <section aria-labelledby="ds-add" className="rounded-xl border border-border p-3">
            <h4 id="ds-add" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Add</h4>
            <div className="mt-2 grid grid-cols-2 gap-1">
              <AddBtn icon={<Type className="h-3 w-3" aria-hidden />} label="Text" onClick={() => addLayer("text")} />
              <AddBtn icon={<Database className="h-3 w-3" aria-hidden />} label="Data field" onClick={() => addLayer("field")} />
              <AddBtn icon={<ImageIcon className="h-3 w-3" aria-hidden />} label="Photo" onClick={() => addLayer("photo")} />
              <AddBtn icon={<Square className="h-3 w-3" aria-hidden />} label="Rectangle" onClick={() => addLayer("shape")} />
              <AddBtn icon={<Circle className="h-3 w-3" aria-hidden />} label="Ellipse" onClick={() => addLayer("ellipse")} />
              <AddBtn icon={<Waves className="h-3 w-3" aria-hidden />} label="Curved band" onClick={() => addLayer("band")} />
              <AddBtn icon={<Star className="h-3 w-3" aria-hidden />} label="Icon" onClick={() => addLayer("icon")} />
              <AddBtn icon={<QrCode className="h-3 w-3" aria-hidden />} label="QR code" onClick={() => addLayer("qr")} />
            </div>
          </section>

          <section aria-labelledby="ds-layers" className="rounded-xl border border-border p-3">
            <h4 id="ds-layers" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Layers (top first)</h4>
            <ul className="mt-2 max-h-72 space-y-1 overflow-auto">
              {[...page.layers].reverse().map((l) => (
                <li key={l.id}>
                  <button type="button" aria-pressed={l.id === selectedId} onClick={() => setSelectedId(l.id)} className={`flex min-h-[36px] w-full items-center gap-2 rounded-md border px-2 text-left text-xs ${l.id === selectedId ? "border-primary bg-primary/10" : "border-transparent hover:border-border"} ${focusRing}`}>
                    {l.locked ? <Lock className="h-3 w-3 shrink-0" aria-label="Locked" /> : null}
                    <span className="truncate">{l.name}</span><span className="ml-auto shrink-0 text-muted-foreground">{KIND_LABEL[l.kind]}{l.hidden ? " · hidden" : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        {/* centre: the canvas */}
        <div className="order-1 min-w-0 lg:order-2">
          <div ref={wrapRef} className="w-full">
            <div
              ref={canvasBoxRef}
              role="application"
              tabIndex={0}
              aria-roledescription="design canvas"
              aria-label={`Page ${pageIndex + 1} of ${doc.pages.length}. ${selected ? `Selected: ${selected.name}. Arrow keys move it, Shift moves 10, Alt with an arrow resizes, Delete removes.` : "Choose a layer in the list or click on the page."} Ctrl+Z undoes, Ctrl+Y redoes, Ctrl+S saves.`}
              onKeyDown={onCanvasKey}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onPointerCancel={onCanvasPointerUp}
              className={`relative mx-auto touch-none select-none overflow-hidden rounded-md shadow-md ring-1 ring-border ${focusRing}`}
              style={{ width: Math.round(size.width * scale), height: Math.round(size.height * scale) }}
            >
              <div aria-hidden className="pointer-events-none absolute inset-0" dangerouslySetInnerHTML={{ __html: svg }} />
              {/* folds (a tri-fold's creases): no words and no fine print may cross one — the save refuses it */}
              {designFolds(doc.size).map((f) => <div key={`fold-${f}`} aria-hidden title="Fold" className="pointer-events-none absolute top-0 h-full border-l border-dashed border-amber-500/70" style={{ left: f * scale }} />)}
              {/* safe area */}
              <div aria-hidden className="pointer-events-none absolute border border-dashed border-sky-400/50" style={{ left: size.safe * scale, top: size.safe * scale, width: (size.width - 2 * size.safe) * scale, height: (size.height - 2 * size.safe) * scale }} />
              {guides.map((g, i) => <div key={i} aria-hidden className="pointer-events-none absolute bg-fuchsia-500" style={g.axis === "x" ? { left: g.at * scale, top: 0, width: 1, height: "100%" } : { top: g.at * scale, left: 0, height: 1, width: "100%" }} />)}
              {selected ? (
                <div aria-hidden className={`absolute border-2 ${selected.locked ? "border-amber-500" : "border-primary"}`} style={{ left: selected.x * scale - 1, top: selected.y * scale - 1, width: selected.w * scale + 2, height: selected.h * scale + 2 }}>
                  {!selected.locked ? (["nw", "ne", "sw", "se"] as const).map((c) => (
                    <span key={c} data-corner={c} className="absolute h-3 w-3 rounded-sm border border-primary bg-background" style={{ left: c.includes("w") ? -7 : undefined, right: c.includes("e") ? -7 : undefined, top: c.includes("n") ? -7 : undefined, bottom: c.includes("s") ? -7 : undefined, cursor: c === "nw" || c === "se" ? "nwse-resize" : "nesw-resize" }} />
                  )) : null}
                </div>
              ) : null}
            </div>
          </div>
          {check && (check.errors.length || check.warnings.length) ? (
            <div className="mt-3 rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs">
              <p className="font-semibold">Before this can save or export</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{[...check.errors, ...check.warnings].slice(0, 8).map((e, i) => <li key={i}>{e.replace(/^FAIR_HOUSING: /, "Fair housing: ")}</li>)}</ul>
            </div>
          ) : null}
          {doc && brand ? <div className="mt-3" onClick={(e) => { const b = (e.target as HTMLElement).closest("[data-qa-page]"); if (b) { setPageIndex(Number(b.getAttribute("data-qa-page")) || 0); setSelectedId(b.getAttribute("data-qa-layer") || null) } }} dangerouslySetInnerHTML={{ __html: printQaPanelHtml(doc, brand, { pageIndex, listing }) }} /> : null}
        </div>

        {/* right: properties, data, brand, versions, approval */}
        <aside className="order-3 space-y-4" aria-label="Properties">
          <section aria-labelledby="ds-props" className="rounded-xl border border-border p-3 text-sm">
            <h4 id="ds-props" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{selected ? `${KIND_LABEL[selected.kind]} · ${selected.name}` : "Nothing selected"}</h4>
            {!selected ? <p className="mt-2 text-xs text-muted-foreground">Choose a layer to change it.</p> : (
              <div className="mt-2 space-y-3">
                {selected.kind === "imprint" ? (
                  <p className="flex gap-2 rounded-md bg-muted p-2 text-xs"><Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />The compliance imprint is locked: your brokerage, License #, the Equal Housing Opportunity mark and the disclaimers this piece type needs. It cannot be hidden, moved, covered or removed.</p>
                ) : null}
                {selected.kind !== "imprint" ? (
                  <label className="block text-xs"><span className="text-muted-foreground">Layer name</span><Input value={selected.name} onChange={(e) => patch(selected.id, (l) => ({ ...l, name: e.target.value }))} className="mt-1 h-9" /></label>
                ) : null}
                {selected.kind === "text" ? (
                  <>
                    <label className="block text-xs"><span className="text-muted-foreground">Text</span>
                      <textarea value={selected.text} maxLength={DESIGN_LIMITS.textChars} onChange={(e) => patch(selected.id, (l) => (l.kind === "text" ? { ...l, text: e.target.value } : l))} rows={4} className={`mt-1 w-full rounded-md border border-input bg-background p-2 text-sm ${focusRing}`} />
                    </label>
                    <TypeControls l={selected} set={(f) => patch(selected.id, f)} />
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!selected.caps} onChange={(e) => patch(selected.id, (l) => (l.kind === "text" ? { ...l, caps: e.target.checked } : l))} /> All capitals</label>
                    {colorField("Colour", selected.color, (c) => patch(selected.id, (l) => (l.kind === "text" ? { ...l, color: c ?? "ink" } : l)))}
                  </>
                ) : null}
                {selected.kind === "field" ? (
                  <>
                    <label className="block text-xs"><span className="text-muted-foreground">Shows the record&apos;s</span>
                      <select value={selected.field} onChange={(e) => patch(selected.id, (l) => (l.kind === "field" ? { ...l, field: e.target.value as DesignFieldKey } : l))} className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
                        {Object.entries(DESIGN_FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                    <label className="block text-xs"><span className="text-muted-foreground">Words before it (optional)</span><Input value={selected.prefix ?? ""} maxLength={40} onChange={(e) => patch(selected.id, (l) => (l.kind === "field" ? { ...l, prefix: e.target.value } : l))} className="mt-1 h-9" /></label>
                    <TypeControls l={selected} set={(f) => patch(selected.id, f)} />
                    {colorField("Colour", selected.color, (c) => patch(selected.id, (l) => (l.kind === "field" ? { ...l, color: c ?? "ink" } : l)))}
                  </>
                ) : null}
                {selected.kind === "image" && selected.role === "logo" ? (
                  <p className="rounded-md bg-muted p-2 text-xs">{brand.logoUrl ? "This is your brand kit's approved logo. Another logo cannot be placed here." : "Your brand kit has no logo yet — add one in brand settings, or hide this layer."}</p>
                ) : null}
                {selected.kind === "image" && selected.role === "photo" ? (
                  <>
                    <div>
                      <p className="text-xs text-muted-foreground">Replace with one of your own photos (each has a recorded right to use it)</p>
                      {opened.media.length === 0 ? <p className="mt-1 text-xs">No photo in your library has a recorded right yet. Upload one in the studio with its rights, or use an attested listing photo.</p> : (
                        <ul className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-auto sm:grid-cols-3">
                          {opened.media.map((m) => (
                            <li key={`${m.table}:${m.id}`}>
                              <button type="button" onClick={() => pickPhoto(m)} aria-pressed={selected.assetRef?.id === m.id} aria-label={`${m.label} — ${m.rights.basis.replace(/_/g, " ")}, ${m.rights.holder}`} className={`block aspect-square w-full overflow-hidden rounded border ${selected.assetRef?.id === m.id ? "border-primary ring-2 ring-primary" : "border-border"} ${focusRing}`}>
                                <img src={m.thumbUrl ?? m.url} alt="" className="h-full w-full object-cover" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">Source and rights: {selected.rights ? `${selected.rights.basis.replace(/_/g, " ")} · ${selected.rights.holder}` : selected.assetRef ? "recorded on your media record (confirmed when saved)" : "no photo chosen"}</p>
                    </div>
                    <label className="block text-xs"><span className="text-muted-foreground">Fit</span>
                      <select value={selected.fit} onChange={(e) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, fit: e.target.value as "cover" | "contain" } : l))} className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
                        <option value="cover">Fill the frame (crop)</option><option value="contain">Show the whole photo</option>
                      </select>
                    </label>
                    {selected.fit === "cover" ? (
                      <>
                        <Range label="Zoom" min={1} max={4} step={0.05} value={selected.zoom ?? 1} set={(v) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, zoom: v } : l))} />
                        <Range label="Crop left ↔ right" min={0} max={1} step={0.01} value={selected.focusX ?? 0.5} set={(v) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, focusX: v } : l))} />
                        <Range label="Crop top ↕ bottom" min={0} max={1} step={0.01} value={selected.focusY ?? 0.5} set={(v) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, focusY: v } : l))} />
                      </>
                    ) : null}
                    <label className="block text-xs"><span className="text-muted-foreground">Frame</span>
                      <select value={selected.mask ?? "rect"} onChange={(e) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, mask: e.target.value as "rect" | "circle" } : l))} className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
                        <option value="rect">Rectangle</option><option value="circle">Circle</option>
                      </select>
                    </label>
                    <label className="block text-xs"><span className="text-muted-foreground">Description for screen readers</span><Input value={selected.alt ?? ""} maxLength={160} onChange={(e) => patch(selected.id, (l) => (l.kind === "image" ? { ...l, alt: e.target.value } : l))} className="mt-1 h-9" /></label>
                  </>
                ) : null}
                {selected.kind === "shape" ? (
                  <>
                    {selected.shape === "icon" ? (
                      <label className="block text-xs"><span className="text-muted-foreground">Icon</span>
                        <select value={selected.icon ?? "home"} onChange={(e) => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, icon: e.target.value as DesignIcon } : l))} className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
                          {DESIGN_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
                        </select>
                      </label>
                    ) : null}
                    {selected.shape === "icon" ? colorField("Line colour", selected.stroke, (c) => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, stroke: c } : l))) : colorField("Fill", selected.fill, (c) => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, fill: c } : l)), true)}
                    {selected.shape !== "icon" ? <Range label="Opacity" min={0.1} max={1} step={0.05} value={selected.opacity ?? 1} set={(v) => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, opacity: v } : l))} /> : null}
                    {selected.shape === "band" ? <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!selected.flip} onChange={(e) => patch(selected.id, (l) => (l.kind === "shape" ? { ...l, flip: e.target.checked } : l))} /> Curve on top</label> : null}
                    <div className="flex gap-1">
                      <Input value={hex} onChange={(e) => setHex(e.target.value)} placeholder="#1a2b3c" aria-label="Custom colour (hex)" className="h-9" />
                      <Button type="button" size="sm" variant="outline" className="min-h-touch" disabled={!isDesignColor(hex.trim())} onClick={() => patch(selected.id, (l) => (l.kind === "shape" ? (l.shape === "icon" ? { ...l, stroke: hex.trim() as DesignColor } : { ...l, fill: hex.trim() as DesignColor }) : l))}>Use</Button>
                    </div>
                  </>
                ) : null}
                {selected.kind === "qr" ? (
                  <>
                    <p className="text-xs text-muted-foreground">{selected.scanUrl ? `Placed: scans to ${selected.scanUrl} → ${selected.destinationUrl ?? "unknown"}` : "Not placed yet. A QR code is minted for this design and tracked — never a pasted image."}</p>
                    <label className="block text-xs"><span className="text-muted-foreground">Where it should go (https)</span><Input value={qrDest} onChange={(e) => setQrDest(e.target.value)} placeholder="https://" className="mt-1 h-9" /></label>
                    <Button type="button" size="sm" onClick={() => void doQr()} disabled={!!busy || !/^https:\/\//.test(qrDest.trim())} className="min-h-touch">{busy === "qr" ? <Loader2 className="mr-1 h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <QrCode className="mr-1 h-4 w-4" aria-hidden />}{selected.scanUrl ? "Place a new code" : "Place QR code"}</Button>
                  </>
                ) : null}
                {boxFields}
                {!selected.locked ? (
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Arrange">
                    <IconBtn label="Bring forward" onClick={() => commit(reorderLayer(doc, pageIndex, selected.id, "up"))}><ChevronUp className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Send backward" onClick={() => commit(reorderLayer(doc, pageIndex, selected.id, "down"))}><ChevronDown className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Bring to front" onClick={() => commit(reorderLayer(doc, pageIndex, selected.id, "front"))}><ChevronsUp className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Send to back" onClick={() => commit(reorderLayer(doc, pageIndex, selected.id, "back"))}><ChevronsDown className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Align left" onClick={() => patch(selected.id, (l) => alignToPage(l, size, "left"))}><AlignLeft className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Centre on page" onClick={() => patch(selected.id, (l) => alignToPage(l, size, "center"))}><AlignCenter className="h-4 w-4" aria-hidden /></IconBtn>
                    <IconBtn label="Align right" onClick={() => patch(selected.id, (l) => alignToPage(l, size, "right"))}><AlignRight className="h-4 w-4" aria-hidden /></IconBtn>
                    <Button type="button" size="sm" variant="outline" className="min-h-touch" onClick={() => patch(selected.id, (l) => ({ ...l, hidden: !l.hidden }))}>{selected.hidden ? "Show" : "Hide"}</Button>
                    <Button type="button" size="sm" variant="outline" className="min-h-touch text-destructive" onClick={() => { commit(removeLayer(doc, pageIndex, selected.id)); setSelectedId(null) }}><Trash2 className="mr-1 h-3 w-3" aria-hidden />Delete</Button>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          <section aria-labelledby="ds-data" className="rounded-xl border border-border p-3 text-sm">
            <h4 id="ds-data" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Data fields come from</h4>
            <select aria-label="Listing the data fields use" value={doc.bindings.listingId ?? ""} onChange={(e) => commit({ ...doc, bindings: { ...doc.bindings, listingId: e.target.value || null } })} className={`mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
              <option value="">No listing (agent and brand fields only)</option>
              {opened.listings.map((l) => <option key={l.id} value={l.id}>{[l.address, l.city].filter(Boolean).join(", ") || "Listing without an address"}</option>)}
            </select>
            {printsIssue ? (
              <>
                <select aria-label="Newsletter issue this design is for" value={doc.bindings.issueId ?? ""} onChange={(e) => commit({ ...doc, bindings: { ...doc.bindings, issueId: e.target.value || null } })} className={`mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${focusRing}`}>
                  <option value="">Choose the newsletter issue</option>
                  {opened.issues.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">{opened.issues.length ? "The issue line prints from the issue's own record." : "No newsletter issue yet. Create the issue first, then choose it here."}</p>
              </>
            ) : null}
          </section>

          <section aria-labelledby="ds-brand" className="rounded-xl border border-border p-3 text-sm">
            <h4 id="ds-brand" className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Palette className="h-3 w-3" aria-hidden />Brand kit</h4>
            <p className="mt-1 font-medium">{brand.displayName}</p>
            <div className="mt-2 flex gap-2" aria-label="Brand colours">
              {[brand.primary, brand.secondary, brand.accent].map((c, i) => <span key={i} title={c} className="h-6 w-6 rounded-full ring-1 ring-border" style={{ background: c }} />)}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{brand.licenseLine ?? brand.brokerageLicenseLine ?? "No License # on file — a print piece will not export until one is added."} · Logo: {brand.logoUrl ? "on file" : "none"}</p>
            <Button type="button" size="sm" variant="outline" className="mt-2 min-h-touch" onClick={() => commit(applyBrandKit(doc))}>Apply my brand colours</Button>
          </section>

          <section aria-labelledby="ds-versions" className="rounded-xl border border-border p-3 text-sm">
            <h4 id="ds-versions" className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><History className="h-3 w-3" aria-hidden />Versions</h4>
            <div className="mt-2 flex gap-1">
              <Input value={versionName} onChange={(e) => setVersionName(e.target.value)} maxLength={80} placeholder="Name this version" aria-label="Version name" className="h-9" />
              <Button type="button" size="sm" onClick={() => void doVersion()} disabled={!versionName.trim() || !!busy} className="min-h-touch">Save</Button>
            </div>
            {opened.versions.length ? (
              <ul className="mt-2 space-y-1 text-xs">{[...opened.versions].reverse().map((v) => (
                <li key={v.n} className="flex items-center gap-2"><span className="truncate">{v.n}. {v.name} · rev {v.revision} · {when(v.at)}</span><Button type="button" size="sm" variant="outline" className="ml-auto min-h-[32px]" onClick={() => void loadVersion(v.n)}>Load</Button></li>
              ))}</ul>
            ) : <p className="mt-2 text-xs text-muted-foreground">No named versions yet.</p>}
            {opened.exports.length ? <p className="mt-2 text-xs text-muted-foreground">Last export: {opened.exports[opened.exports.length - 1].format.toUpperCase()} of revision {opened.exports[opened.exports.length - 1].revision} · {when(opened.exports[opened.exports.length - 1].at)}</p> : null}
          </section>

          <section aria-labelledby="ds-approval" className="rounded-xl border border-border p-3 text-sm">
            <h4 id="ds-approval" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Approval</h4>
            <p className="mt-1">{APPROVAL_LABEL[opened.approval] ?? opened.approval}</p>
            <Button type="button" size="sm" onClick={() => void doApproval()} disabled={!!busy || opened.approval === "awaiting_approval"} className="mt-2 min-h-touch"><Send className="mr-1 h-4 w-4" aria-hidden />Request approval</Button>
            <h4 className="mt-4 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><LayoutTemplate className="h-3 w-3" aria-hidden />Save as a template</h4>
            <div className="mt-2 flex gap-1">
              <Input value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={80} placeholder="Template name" aria-label="Template name" className="h-9" />
              <Button type="button" size="sm" variant="outline" onClick={() => void doTemplate()} disabled={!templateName.trim() || !!busy} className="min-h-touch">Save</Button>
            </div>
          </section>
        </aside>
      </div>
    </Shell>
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

function TemplateGrid({ items, brand, busy, onPick }: { items: Array<{ id: string; label: string; sub: string; doc: DesignDocument }>; brand: DesignBrand; busy: boolean; onPick: (id: string) => void }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((t) => (
        <li key={t.id}>
          <button type="button" disabled={busy} onClick={() => onPick(t.id)} className={`flex w-full flex-col gap-2 rounded-xl border border-border bg-card p-2 text-left hover:border-primary ${focusRing}`} aria-label={`Start from ${t.label}`}>
            <span aria-hidden className="block overflow-hidden rounded-md bg-muted ring-1 ring-border [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: pageSvg(t.doc, 0, { brand, listing: null, images: {}, mode: "editor" }, { pixelWidth: 240 }) }} />
            <span className="text-sm font-medium leading-tight">{t.label}</span>
            <span className="text-xs text-muted-foreground">{t.sub}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function TypeControls({ l, set }: { l: Extract<DesignLayer, { kind: "text" | "field" }>; set: (f: (l: DesignLayer) => DesignLayer) => void }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <label className="text-xs"><span className="text-muted-foreground">Size</span><Input type="number" min={4} max={400} value={l.fontSize} onChange={(e) => { const v = Number(e.target.value); if (v >= 4 && v <= 400) set((x) => (x.kind === "text" || x.kind === "field" ? { ...x, fontSize: v } : x)) }} className="mt-1 h-9" /></label>
      <label className="flex h-9 items-center gap-1 text-xs"><input type="checkbox" checked={!!l.bold} onChange={(e) => set((x) => (x.kind === "text" || x.kind === "field" ? { ...x, bold: e.target.checked } : x))} /> Bold</label>
      <div className="col-span-2 flex gap-1" role="group" aria-label="Text alignment">
        {(["left", "center", "right"] as const).map((a) => (
          <Button key={a} type="button" size="sm" variant={(l.align ?? "left") === a ? "default" : "outline"} aria-pressed={(l.align ?? "left") === a} onClick={() => set((x) => (x.kind === "text" || x.kind === "field" ? { ...x, align: a } : x))} className="min-h-[36px] flex-1" aria-label={`Align ${a}`}>
            {a === "left" ? <AlignLeft className="h-4 w-4" aria-hidden /> : a === "center" ? <AlignCenter className="h-4 w-4" aria-hidden /> : <AlignRight className="h-4 w-4" aria-hidden />}
          </Button>
        ))}
      </div>
      <p className="col-span-2 text-xs text-muted-foreground">Typeface: Inter (embedded in the PDF).</p>
    </div>
  )
}

function Range({ label, min, max, step, value, set }: { label: string; min: number; max: number; step: number; value: number; set: (v: number) => void }) {
  return <label className="block text-xs"><span className="text-muted-foreground">{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} className="mt-1 w-full" /></label>
}
function AddBtn({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return <Button type="button" size="sm" variant="outline" onClick={onClick} className="min-h-touch justify-start px-2 text-xs">{icon}<span className="ml-1 truncate">{label}</span></Button>
}
function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <Button type="button" size="sm" variant="outline" onClick={onClick} aria-label={label} title={label} className="min-h-touch">{children}</Button>
}
