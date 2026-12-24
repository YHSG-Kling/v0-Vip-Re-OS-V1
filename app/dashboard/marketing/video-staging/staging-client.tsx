"use client"

import { useState, useTransition } from "react"
import { stageVideoAction, approveStagedVideoAction, recordOnCameraReleaseAction, withdrawOnCameraReleaseAction, packageVideoAdAction, openVideoStudioAction, saveVideoStudioCutAction, requestStudioFormatRendersAction } from "./actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Check, AlertTriangle, Play } from "lucide-react"
import { ASSISTANT_EXPRESSIVE_AVATARS, ASSISTANT_VOICE_OPTIONS } from "@/lib/video/assistant-options"
import type { OpenVideoStudioResult } from "@/lib/video/video-staging"

interface StagedVideo {
  id: string
  title: string | null
  videoType: string | null
  stage: string
  blockers: string[]
  channels: string[]
  approverUserIds: string[]
  approvalStatus: string | null
  /** Who is on camera and which releases are named on this video (lane ZV). */
  onCamera?: { required: boolean; subjects: Array<{ releaseId: string | null; name: string | null }> }
  /** The video-ad layout this video was rendered from, when the Video Director made it (lane ZV). */
  composition?: string | null
}

/** One of the seven video-ad formats, as the page offers it (lib/video/script-structure.ts VIDEO_AD_FORMAT_SPECS). */
interface AdFormatChoice { format: string; label: string; compositionId: string; proofKind: string; beats: { hook: string; hold: string; proof: string; ask: string } }
interface AdCampaignChoice { id: string; name: string }

/** The release text in force — shown in full before anyone signs; its version travels with the signature. */
interface ReleaseText { text: string; version: string }

const EMPTY_RELEASE_FORM = { subjectName: "", isMinor: false, signedName: "", guardianName: "", guardianRelationship: "", guardianSignedName: "", usesOrganic: true, usesPaid: false }

/**
 * THE ON-THE-SPOT RELEASE (lane ZV). The person on camera reads the release text and signs with their typed name; a minor's
 * parent or guardian signs for them. The server records it in the session's brokerage and names it on this video, or refuses
 * in words (an older text, no use ticked, a signature that does not match the name, a minor with no guardian).
 */
function OnCameraReleaseForm({ videoId, release, pending, onDone }: { videoId: string; release: ReleaseText; pending: boolean; onDone: (message: string) => void }) {
  const [form, setForm] = useState(EMPTY_RELEASE_FORM)
  const [busy, startSign] = useTransition()
  const set = <K extends keyof typeof EMPTY_RELEASE_FORM>(k: K, v: (typeof EMPTY_RELEASE_FORM)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const id = (k: string) => `release-${videoId}-${k}`
  const sign = () => startSign(async () => {
    const r = await recordOnCameraReleaseAction(videoId, { ...form, releaseTextVersion: release.version })
    if (r.success) { setForm(EMPTY_RELEASE_FORM); onDone(`Release recorded for ${form.subjectName.trim()} and named on this video. Re-run the staging checks to clear the hold.`) }
    else onDone(`Release not recorded: ${r.error}`)
  })
  return (
    <form className="space-y-3 rounded-md border border-border p-3" onSubmit={(e) => { e.preventDefault(); sign() }}>
      <p className="text-sm font-medium text-foreground">Record an on-camera release</p>
      <div className="max-h-40 overflow-y-auto rounded bg-muted p-2 text-xs text-foreground whitespace-pre-line" aria-label="Release text">{release.text}</div>
      <p className="text-xs text-muted-foreground">Release text version {release.version}. Hand the screen to the person on camera to read it before they sign.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={id("name")}>Full name of the person on camera</Label>
          <Input id={id("name")} value={form.subjectName} onChange={(e) => set("subjectName", e.target.value)} required autoComplete="off" />
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground sm:pt-6">
          <input type="checkbox" className="h-4 w-4" checked={form.isMinor} onChange={(e) => set("isMinor", e.target.checked)} />
          This person is under 18 — their parent or guardian signs
        </label>
      </div>
      {form.isMinor ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={id("guardian")}>Parent or guardian&apos;s full name</Label>
            <Input id={id("guardian")} value={form.guardianName} onChange={(e) => set("guardianName", e.target.value)} required autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={id("relationship")}>Relationship</Label>
            <Input id={id("relationship")} value={form.guardianRelationship} onChange={(e) => set("guardianRelationship", e.target.value)} placeholder="Parent" required autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={id("guardian-sign")}>Parent or guardian signs (type their full name)</Label>
            <Input id={id("guardian-sign")} value={form.guardianSignedName} onChange={(e) => set("guardianSignedName", e.target.value)} required autoComplete="off" />
          </div>
        </div>
      ) : (
        <div className="space-y-1 sm:max-w-sm">
          <Label htmlFor={id("sign")}>The person signs (type their full name)</Label>
          <Input id={id("sign")} value={form.signedName} onChange={(e) => set("signedName", e.target.value)} required autoComplete="off" />
        </div>
      )}
      <fieldset className="space-y-1">
        <legend className="text-sm text-foreground">They agree to these uses</legend>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" className="h-4 w-4" checked={form.usesOrganic} onChange={(e) => set("usesOrganic", e.target.checked)} />
          Posts on the brokerage&apos;s and its agents&apos; own pages and channels
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" className="h-4 w-4" checked={form.usesPaid} onChange={(e) => set("usesPaid", e.target.checked)} />
          Paid advertisements, including ones run from an agent&apos;s or a partner&apos;s account with permission
        </label>
      </fieldset>
      <Button type="submit" size="sm" className="h-9" disabled={pending || busy}>Sign and record the release</Button>
    </form>
  )
}

const EMPTY_AD_FORM = { campaignId: "", format: "", hook1: "", hook2: "", hook3: "", hold: "", proofText: "", proofSource: "", proofAsOf: "", ask: "", partnershipMode: "none" as "none" | "partnership" | "whitelisted", partnerHandle: "", partnerPermissionRecordedAt: "" }

/**
 * THE PAID-AD PACKAGE (lane ZV). The person writes the beat sheet for the format the video was made as — three different
 * hooks, the hold, the proof, the ask — and picks one of their ad campaigns. The server judges it compliance-first, checks the
 * releases of everyone on camera cover paid ads, and files one DRAFT creative per hook (every placement planned) in the
 * approval queue, or says in words why not. Nothing is launched or spent from here.
 */
function VideoAdPackageForm({ videoId, formats, campaigns, campaignsNote, pending, onDone }: { videoId: string; formats: AdFormatChoice[]; campaigns: AdCampaignChoice[]; campaignsNote: string | null; pending: boolean; onDone: (message: string, ok: boolean) => void }) {
  const [form, setForm] = useState({ ...EMPTY_AD_FORM, format: formats[0]?.format ?? "", campaignId: campaigns[0]?.id ?? "" })
  const [busy, startPackage] = useTransition()
  const set = <K extends keyof typeof EMPTY_AD_FORM>(k: K, v: (typeof EMPTY_AD_FORM)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const id = (k: string) => `ad-${videoId}-${k}`
  const chosen = formats.find((f) => f.format === form.format) ?? formats[0]
  const sourced = chosen?.proofKind === "sourced_figure"
  const submit = () => startPackage(async () => {
    const r = await packageVideoAdAction(videoId, {
      campaignId: form.campaignId, format: form.format, hooks: [form.hook1, form.hook2, form.hook3], hold: form.hold,
      proofText: form.proofText, proofSource: sourced ? form.proofSource : null, proofAsOf: sourced ? form.proofAsOf : null, ask: form.ask,
      partnershipMode: form.partnershipMode, partnerHandle: form.partnershipMode === "none" ? null : form.partnerHandle,
      partnerPermissionRecordedAt: form.partnershipMode === "none" ? null : form.partnerPermissionRecordedAt,
    })
    if (r.success) onDone(`${r.creatives} draft ${r.creatives === 1 ? "ad" : "ads"} filed for approval, each planned at ${r.placementsPerCreative} sizes (vertical, portrait, square, wide).${r.notes.length ? ` Note: ${r.notes.join(" ")}` : ""}`, true)
    else onDone(`Ad not packaged — ${r.error}`, false)
  })
  if (campaigns.length === 0) return <p className="text-xs text-muted-foreground">{campaignsNote ?? "You have no ad campaign to package this video into yet — create one in Marketing Studio first."}</p>
  return (
    <form className="space-y-3 rounded-md border border-border p-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <p className="text-sm font-medium text-foreground">Package as a paid ad</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={id("format")}>Format</Label>
          <select id={id("format")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground" value={form.format} onChange={(e) => set("format", e.target.value)}>
            {formats.map((f) => <option key={f.format} value={f.format}>{f.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={id("campaign")}>Ad campaign</Label>
          <select id={id("campaign")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground" value={form.campaignId} onChange={(e) => set("campaignId", e.target.value)}>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm text-foreground">Three different hooks — the first three seconds{chosen ? `: ${chosen.beats.hook}` : ""}</legend>
        {(["hook1", "hook2", "hook3"] as const).map((k, i) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={id(k)}>Hook {i + 1}</Label>
            <Input id={id(k)} value={form[k]} onChange={(e) => set(k, e.target.value)} required autoComplete="off" />
          </div>
        ))}
      </fieldset>
      <div className="space-y-1">
        <Label htmlFor={id("hold")}>Hold{chosen ? ` — ${chosen.beats.hold}` : ""}</Label>
        <Input id={id("hold")} value={form.hold} onChange={(e) => set("hold", e.target.value)} required autoComplete="off" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={id("proof")}>Proof{chosen ? ` — ${chosen.beats.proof}` : ""}</Label>
        <Input id={id("proof")} value={form.proofText} onChange={(e) => set("proofText", e.target.value)} required autoComplete="off" />
      </div>
      {sourced && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={id("source")}>Where the figure comes from</Label>
            <Input id={id("source")} value={form.proofSource} onChange={(e) => set("proofSource", e.target.value)} required placeholder="The MLS closed sales" autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={id("asof")}>The date the figure is as of</Label>
            <Input id={id("asof")} type="date" value={form.proofAsOf} onChange={(e) => set("proofAsOf", e.target.value)} required />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor={id("ask")}>Ask{chosen ? ` — ${chosen.beats.ask}` : ""}</Label>
        <Input id={id("ask")} value={form.ask} onChange={(e) => set("ask", e.target.value)} required autoComplete="off" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={id("partner-mode")}>Run it from</Label>
          <select id={id("partner-mode")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground" value={form.partnershipMode} onChange={(e) => set("partnershipMode", e.target.value as typeof EMPTY_AD_FORM.partnershipMode)}>
            <option value="none">The brokerage&apos;s own account</option>
            <option value="partnership">A partnership post with another account</option>
            <option value="whitelisted">A partner&apos;s account, with their permission</option>
          </select>
        </div>
        {form.partnershipMode !== "none" && (
          <>
            <div className="space-y-1">
              <Label htmlFor={id("partner")}>Partner account name</Label>
              <Input id={id("partner")} value={form.partnerHandle} onChange={(e) => set("partnerHandle", e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label htmlFor={id("partner-date")}>Date their permission was given</Label>
              <Input id={id("partner-date")} type="date" value={form.partnerPermissionRecordedAt} onChange={(e) => set("partnerPermissionRecordedAt", e.target.value)} />
            </div>
          </>
        )}
      </div>
      <Button type="submit" size="sm" className="h-9" disabled={pending || busy}>File the drafts for approval</Button>
    </form>
  )
}


// ── THE VIDEO STUDIO (wave 159 round QZ, lane QV — gate QZ26) ─────────────────────────────────────────────────────────────────
// One staged video edited like the Design Studio edits a page: the timeline, the storyboard, the burned-in captions, the four
// frames with their safe zones and thumbnails, who presents it, and the visual score. Every fact shown is read from the server
// plan (lib/video/media-variant-contract.ts planVideoStudio via openVideoStudioAction); this panel only edits the cut.

type VideoStudio = Extract<OpenVideoStudioResult, { ok: true }>
type StudioCutDraft = { presenter: { mode: string; faceId: string | null; voiceId: string | null }; hook: string; captionEdits: Record<string, string>; thumbnailSeconds: Record<string, number> }

const RENDER_STATE_LABEL: Record<string, string> = {
  not_requested: "Not rendered yet",
  queued: "Queued to render",
  rendering: "Rendering",
  ready: "Ready to play",
  unplayable: "Rendered, but the file does not play",
  failed: "The render failed",
}
const TIMELINE_TONE: Record<string, string> = { brand_intro: "bg-muted-foreground/40", story: "bg-vip-marine", end_card: "bg-vip-champagne" }
const BEAT_LABEL: Record<string, string> = { hook: "Hook", point: "Point", ask: "Ask" }
const HOOK_MAX_WORDS = 12

/** 0:03.5 — a time a person reads, never raw seconds. */
function clock(seconds: number): string {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return `${m}:${rest < 10 ? "0" : ""}${rest.toFixed(1)}`
}

function draftOf(st: VideoStudio): StudioCutDraft {
  const c = st.cut
  const thumbs: Record<string, number> = {}
  for (const f of st.plan.formats) thumbs[f.placement] = f.thumbnailSeconds
  return {
    presenter: { mode: c?.presenter.mode ?? st.presenter.mode, faceId: c?.presenter.faceId ?? st.presenter.faceId, voiceId: c?.presenter.voiceId ?? st.presenter.voiceId },
    hook: c?.hook ?? st.plan.hook ?? "",
    captionEdits: { ...(c?.captionEdits ?? {}) },
    thumbnailSeconds: thumbs,
  }
}

/** One frame drawn to scale: the safe zone the platform's buttons leave free, the caption box inside it, the hook on the cover.
 *  Type is sized to the FRAME (container units), so a small 16:9 tile and a tall 9:16 tile read alike. The brokerage chip sits
 *  where the render puts it (remotion/components/AdPlacementChrome.tsx: on the safe top inset, every frame before the end card),
 *  above the hook and never on the caption band. */
function FramePreview({ f, hook, caption, brokerage }: { f: VideoStudio["plan"]["formats"][number]; hook: string; caption: string; brokerage: string }) {
  const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`
  return (
    <div className="@container relative w-full overflow-hidden rounded-lg bg-vip-midnight text-white shadow-sm" style={{ aspectRatio: `${f.width} / ${f.height}` }} role="img" aria-label={`${f.ratio} frame preview: the safe zone, the brokerage line, the hook and the caption area`}>
      <div className="absolute border border-dashed border-white/50" style={{ left: pct(f.safe.left, f.width), right: pct(f.safe.right, f.width), top: pct(f.safe.top, f.height), bottom: pct(f.safe.bottom, f.height) }} aria-hidden="true" />
      <div className="absolute flex flex-col items-start gap-[1.5cqw]" style={{ left: pct(f.safe.left + f.width * 0.03, f.width), right: pct(f.safe.right + f.width * 0.03, f.width), top: pct(f.safe.top + f.height * 0.02, f.height) }}>
        <span className="inline-flex max-w-full items-center gap-[1cqw] rounded bg-black/55 px-[1.5cqw] py-[0.6cqw] text-[clamp(0.4rem,3cqw,0.6rem)] font-semibold leading-tight">
          <span className="h-[1.4cqw] w-[1.4cqw] shrink-0 rounded-full bg-vip-champagne" aria-hidden="true" />
          <span className="truncate">{brokerage} · Equal Housing Opportunity</span>
        </span>
        <p className="line-clamp-3 font-display text-[clamp(0.6rem,7cqw,1rem)] font-semibold leading-tight">{hook || "Your hook"}</p>
      </div>
      <div className="absolute flex items-center justify-center rounded bg-black/70 px-1 text-center text-[clamp(0.5rem,4.6cqw,0.75rem)] font-medium leading-tight" style={{ left: pct(f.captionBox.x, f.width), top: pct(f.captionBox.y, f.height), width: pct(f.captionBox.w, f.width), height: pct(f.captionBox.h, f.height) }}>
        <span className="line-clamp-2">{caption || "Captions appear here"}</span>
      </div>
    </div>
  )
}

/** Notes arrive as clauses; the screen shows them as sentences. */
const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

// Module-private: the staging list below (:573) is its one caller.
function VideoStudioPanel({ studio, pending, onSave, onRender, onClose }: { studio: VideoStudio; pending: boolean; onSave: (cut: StudioCutDraft) => void; onRender: () => void; onClose?: () => void }) {
  const [draft, setDraft] = useState<StudioCutDraft>(() => draftOf(studio))
  const { plan, video } = studio
  const total = Math.max(plan.durationSeconds, 0.1)
  const hookWords = draft.hook.trim() ? draft.hook.trim().split(/\s+/).length : 0
  const brokerage = plan.brandName || "Your brokerage"
  const firstCaption = plan.captions.cues[0]?.text ?? ""
  const scoreTone = plan.score.passed === plan.score.total ? "bg-vip-success text-white" : plan.score.passed >= plan.score.total - 2 ? "bg-vip-caution text-white" : "bg-destructive text-white"
  const chosen = studio.presenterOptions.find((o) => o.mode === draft.presenter.mode) ?? studio.presenter
  const hookBeat = plan.storyboard[0]
  const setThumb = (placement: string, v: number) => setDraft((d) => ({ ...d, thumbnailSeconds: { ...d.thumbnailSeconds, [placement]: v } }))
  const id = (k: string) => `studio-${video.id}-${k}`
  return (
    <section aria-labelledby={id("title")} className="rounded-xl border border-border bg-card text-card-foreground">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Video Studio</p>
          <h2 id={id("title")} className="font-display text-xl font-semibold text-foreground">{video.title}</h2>
          <p className="text-xs text-muted-foreground">
            {plan.durationSeconds} seconds · captions {plan.captions.source === "word_cues" ? "timed to the recorded voice" : plan.captions.source === "script_estimate" ? "timed from the script (estimated)" : "missing"} · cut {studio.revision ? `revision ${studio.revision}` : "not saved yet"}{video.locked ? " · approved, cut locked" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex min-h-9 items-center rounded-full px-3 text-sm font-semibold ${scoreTone}`} aria-label={`Visual score ${plan.score.passed} of ${plan.score.total}`}>Visual score {plan.score.passed}/{plan.score.total}</span>
          {onClose && <Button size="sm" variant="ghost" className="h-9" onClick={onClose}>Close studio</Button>}
        </div>
      </header>

      {plan.refused.length > 0 && (
        <div role="alert" className="mx-4 mt-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="font-medium">Not ready to render:</p>
          <ul className="list-disc pl-5">{plan.refused.map((r) => <li key={r}>{sentence(r)}</li>)}</ul>
        </div>
      )}

      <div className="grid gap-5 p-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby={id("timeline")}>
            <h3 id={id("timeline")} className="text-sm font-semibold text-foreground">Timeline</h3>
            <div className="mt-2 flex h-8 w-full overflow-hidden rounded-md" aria-hidden="true">
              {plan.timeline.map((t) => {
                const share = (t.toSeconds - t.fromSeconds) / total
                return (
                  <div key={t.kind} className={`flex items-center justify-center px-1 text-[0.7rem] font-medium text-white ${TIMELINE_TONE[t.kind] ?? "bg-muted"}`} style={{ width: `${share * 100}%` }} title={`${t.label}: ${clock(t.fromSeconds)} to ${clock(t.toSeconds)}`}>
                    {share >= 0.15 && <span className="truncate">{t.label}{share >= 0.3 ? ` ${clock(t.fromSeconds)}–${clock(t.toSeconds)}` : ""}</span>}
                  </div>
                )
              })}
            </div>
            <div className="mt-1 flex h-6 w-full overflow-hidden rounded-md border border-border" aria-hidden="true">
              {plan.storyboard.map((b) => (
                <div key={b.index} className={`flex items-center justify-center border-r border-border text-[0.65rem] text-muted-foreground last:border-r-0 ${b.role === "hook" ? "bg-vip-champagne/20 font-semibold text-foreground" : ""}`} style={{ marginLeft: b.index === 0 ? `${(b.fromSeconds / total) * 100}%` : undefined, width: `${((b.toSeconds - b.fromSeconds) / total) * 100}%` }}>
                  <span className="truncate px-1">{BEAT_LABEL[b.role]}{b.role === "point" ? ` ${b.index}` : ""}</span>
                </div>
              ))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Brand open, story and end card">
              {plan.timeline.map((t) => (
                <li key={t.kind} className="flex items-center gap-1.5"><span className={`inline-block h-2.5 w-2.5 rounded-sm ${TIMELINE_TONE[t.kind] ?? "bg-muted"}`} aria-hidden="true" /><span className="font-medium text-foreground">{t.label}</span> {clock(t.fromSeconds)}–{clock(t.toSeconds)}</li>
              ))}
            </ul>
          </section>

          <section aria-labelledby={id("storyboard")}>
            <h3 id={id("storyboard")} className="text-sm font-semibold text-foreground">Storyboard</h3>
            <ol className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {plan.storyboard.map((b) => (
                <li key={b.index} className="rounded-lg border border-border bg-background p-3">
                  <p className="flex items-center justify-between text-xs font-medium text-muted-foreground"><span>{BEAT_LABEL[b.role]}{b.role === "point" ? ` ${b.index}` : ""}</span><span>{clock(b.fromSeconds)}–{clock(b.toSeconds)}</span></p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{b.role === "hook" ? (draft.hook || b.onScreen) : b.onScreen || "—"}</p>
                  {b.voiceover && <p className="mt-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">Voice:</span> {b.voiceover}</p>}
                  <p className="mt-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">Shot:</span> {b.shot}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby={id("frames")}>
            <h3 id={id("frames")} className="text-sm font-semibold text-foreground">Four frames, one video</h3>
            <p className="text-xs text-muted-foreground">The dashed line is the safe zone each platform&apos;s buttons leave free; captions and the hook stay inside it. Each thumbnail is taken from the hook. {brokerage} and the Equal Housing Opportunity line ride the top of every frame; the end card carries the full disclosure.</p>
            <ul className="mt-3 grid grid-cols-2 gap-4 xl:grid-cols-4">
              {plan.formats.map((f) => {
                const r = studio.renders.find((x) => x.placement === f.placement)
                return (
                  <li key={f.placement} className="flex flex-col gap-2">
                    <div className="mx-auto w-full" style={{ maxWidth: f.height > f.width ? "11rem" : "16rem" }}>
                      <FramePreview f={f} hook={draft.hook || plan.hook} caption={firstCaption} brokerage={brokerage} />
                    </div>
                    <p className="text-sm font-semibold text-foreground">{f.ratio} <span className="font-normal text-muted-foreground">· {f.width}×{f.height}</span></p>
                    <p className="text-xs text-muted-foreground">{f.surfaces}</p>
                    <div className="space-y-1">
                      <Label htmlFor={id(`thumb-${f.placement}`)} className="text-xs">Thumbnail at (seconds, inside the hook)</Label>
                      <Input id={id(`thumb-${f.placement}`)} type="number" inputMode="decimal" step={0.1} min={hookBeat?.fromSeconds ?? 0} max={hookBeat?.toSeconds ?? 3} className="h-9" value={draft.thumbnailSeconds[f.placement] ?? f.thumbnailSeconds} onChange={(e) => setThumb(f.placement, Number(e.target.value))} disabled={video.locked} />
                    </div>
                    <p className="text-xs" role="status">
                      <span className={r?.state === "ready" ? "font-medium text-vip-success" : r?.state === "failed" || r?.state === "unplayable" ? "font-medium text-destructive" : "text-muted-foreground"}>{RENDER_STATE_LABEL[r?.state ?? "not_requested"]}</span>
                      {r && r.state !== "not_requested" && !r.current ? <span className="text-muted-foreground"> · from an earlier cut</span> : null}
                      {r?.measured?.width ? <span className="text-muted-foreground"> · measured {r.measured.width}×{r.measured.height}</span> : null}
                    </p>
                    {r?.reason && <p className="text-xs text-destructive">{sentence(r.reason)}</p>}
                    {r?.thumbnailUrl && (
                      <figure className="space-y-1">
                        <img src={r.thumbnailUrl} alt={`Thumbnail of the rendered ${f.ratio} frame`} className="max-h-24 w-auto max-w-full rounded border border-border" />
                        <figcaption className="text-xs text-muted-foreground">Thumbnail, from the hook</figcaption>
                      </figure>
                    )}
                    {r?.playUrl && (
                      <a href={r.playUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border px-3 text-sm font-medium text-foreground hover:bg-muted">
                        <Play className="h-4 w-4" aria-hidden="true" /> Play {f.ratio}
                      </a>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby={id("captions")}>
            <h3 id={id("captions")} className="text-sm font-semibold text-foreground">Burned-in captions</h3>
            <p className="text-xs text-muted-foreground">Most feed video plays with the sound off. Correct any caption; keep each one to a phone line.</p>
            {plan.captions.cues.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No captions — this video has no script to caption.</p>
            ) : (
              <ol className="mt-2 space-y-2">
                {plan.captions.cues.map((c) => {
                  const value = draft.captionEdits[String(c.index)] ?? c.text
                  const long = value.length > 42
                  return (
                    <li key={c.index} className="grid items-center gap-2 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
                      <Label htmlFor={id(`cue-${c.index}`)} className="text-xs tabular-nums text-muted-foreground">{clock(c.startMs / 1000)}–{clock(c.endMs / 1000)}</Label>
                      <div>
                        <Input id={id(`cue-${c.index}`)} className="h-9" value={value} maxLength={120} disabled={video.locked} aria-describedby={long ? id(`cue-${c.index}-long`) : undefined} onChange={(e) => setDraft((d) => ({ ...d, captionEdits: { ...d.captionEdits, [String(c.index)]: e.target.value } }))} />
                        {long && <p id={id(`cue-${c.index}-long`)} className="mt-1 text-xs text-vip-caution">Longer than one phone line (42 characters) — shorten it.</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-5" aria-label="Presenter, hook and score">
          <fieldset className="min-w-0 space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold text-foreground">Who presents it</legend>
            {studio.presenterOptions.map((o) => (
              <label key={o.mode} className={`flex cursor-pointer gap-2 rounded-md border p-2 text-sm ${draft.presenter.mode === o.mode ? "border-vip-champagne bg-vip-champagne/10" : "border-border"}`}>
                <input type="radio" name={id("presenter")} className="mt-1 h-4 w-4" checked={draft.presenter.mode === o.mode} disabled={video.locked} onChange={() => setDraft((d) => ({ ...d, presenter: { mode: o.mode, faceId: o.faceId, voiceId: o.voiceId } }))} />
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">{o.label}</span>
                  <span className={`block text-xs ${o.ready ? "text-vip-success" : "text-muted-foreground"}`}>{o.ready ? "Ready" : "Not available"} — {o.reason}</span>
                </span>
              </label>
            ))}
            {draft.presenter.mode === "ai_stock" && (
              <div className="grid gap-2">
                <Label htmlFor={id("face")} className="text-xs">Presenter face</Label>
                <select id={id("face")} className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm" value={draft.presenter.faceId ?? ""} disabled={video.locked} onChange={(e) => setDraft((d) => ({ ...d, presenter: { ...d.presenter, faceId: e.target.value } }))}>
                  {ASSISTANT_EXPRESSIVE_AVATARS.map((a) => <option key={a.avatarId} value={a.avatarId}>{a.label} — {a.style}</option>)}
                </select>
                <Label htmlFor={id("voice")} className="text-xs">Presenter voice</Label>
                <select id={id("voice")} className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm" value={draft.presenter.voiceId ?? ""} disabled={video.locked} onChange={(e) => setDraft((d) => ({ ...d, presenter: { ...d.presenter, voiceId: e.target.value } }))}>
                  {ASSISTANT_VOICE_OPTIONS.map((v) => <option key={v.voiceId} value={v.voiceId}>{v.label} — {v.style}</option>)}
                </select>
              </div>
            )}
            {chosen.disclosure && <p className="rounded-md bg-muted p-2 text-xs text-foreground"><span className="font-medium">Shown with the video:</span> {chosen.disclosure}</p>}
          </fieldset>

          <div className="space-y-1">
            <Label htmlFor={id("hook")} className="text-sm font-semibold">Hook — the first 3 seconds</Label>
            <Input id={id("hook")} className="h-10" value={draft.hook} maxLength={90} disabled={video.locked} aria-describedby={id("hook-help")} onChange={(e) => setDraft((d) => ({ ...d, hook: e.target.value }))} />
            <p id={id("hook-help")} className={`text-xs ${hookWords > HOOK_MAX_WORDS ? "text-destructive" : "text-muted-foreground"}`}>{hookWords} of {HOOK_MAX_WORDS} words. No logo first — the hook is the cover.</p>
          </div>

          <section aria-labelledby={id("score")} className="rounded-lg border border-border p-3">
            <h3 id={id("score")} className="text-sm font-semibold text-foreground">Visual score</h3>
            <ul className="mt-2 space-y-2">
              {plan.score.checks.map((c) => (
                <li key={c.key} className="flex gap-2 text-xs">
                  {c.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-vip-success" aria-label="Passed" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-vip-caution" aria-label="Needs work" />}
                  <span><span className="block font-medium text-foreground">{c.label}</span><span className="block text-muted-foreground">{c.detail}</span></span>
                </li>
              ))}
            </ul>
          </section>

          <div className="space-y-2">
            <Button className="h-10 w-full" disabled={pending || video.locked} onClick={() => onSave(draft)}>Save cut</Button>
            <Button className="h-10 w-full" variant="outline" disabled={pending || !studio.revision || !plan.ok} onClick={onRender}>Render the four frames</Button>
            <p className="text-xs text-muted-foreground">{!studio.revision ? "Save the cut first — the frames render from a saved cut. " : ""}Rendered frames are files for you to review: nothing is posted and no ad runs.</p>
            {studio.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{sentence(n)}</p>)}
            {plan.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{sentence(n)}</p>)}
          </div>
        </aside>
      </div>
    </section>
  )
}

const STAGE_LABEL: Record<string, string> = {
  generated: "Generated",
  playable: "Playable",
  rights_branding_checked: "Rights & branding checked",
  audience_channel_chosen: "Audience & channel chosen",
  approver_assigned: "Awaiting the assigned approver",
  approved: "Approved",
  published: "Published",
}

export function VideoStagingClient({ videos, userId, release, adFormats = [], adCampaigns = [], adCampaignsNote = null }: { videos: StagedVideo[]; userId: string; release: ReleaseText; adFormats?: AdFormatChoice[]; adCampaigns?: AdCampaignChoice[]; adCampaignsNote?: string | null }) {
  const [note, setNote] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [releaseFor, setReleaseFor] = useState<string | null>(null)
  const [adFor, setAdFor] = useState<string | null>(null)
  const [studio, setStudio] = useState<VideoStudio | null>(null)
  const openStudio = (id: string) => startTransition(async () => {
    const r = await openVideoStudioAction(id)
    if (r.success) setStudio(r.studio)
    else setNote(`The studio could not open this video: ${r.error}`)
  })
  const saveCut = (cut: StudioCutDraft) => startTransition(async () => {
    if (!studio) return
    const r = await saveVideoStudioCutAction(studio.video.id, studio.revision, cut)
    setNote(r.success ? `Cut saved (revision ${r.revision}).` : `Cut not saved: ${r.error}`)
    if (r.success || ("conflict" in r && r.conflict)) { const again = await openVideoStudioAction(studio.video.id); if (again.success) setStudio(again.studio) }
  })
  const renderFrames = () => startTransition(async () => {
    if (!studio) return
    const r = await requestStudioFormatRendersAction(studio.video.id)
    setNote(r.success ? `${r.queued} frame${r.queued === 1 ? "" : "s"} queued to render${r.already ? `, ${r.already} already rendered from this cut` : ""}.` : `Frames not queued: ${r.error}`)
    const again = await openVideoStudioAction(studio.video.id)
    if (again.success) setStudio(again.studio)
  })
  const formatsFor = (v: StagedVideo) => adFormats.filter((f) => !!v.composition && f.compositionId === v.composition)
  const withdraw = (releaseId: string, name: string | null) => startTransition(async () => {
    const r = await withdrawOnCameraReleaseAction(releaseId, "withdrawn by the person on camera")
    setNote(r.success ? `Withdrawal recorded${name ? ` for ${name}` : ""} — no new render, post or ad of them goes out.` : `Withdrawal not recorded: ${r.error}`)
  })

  const stage = (id: string) => startTransition(async () => {
    const r = await stageVideoAction(id)
    setNote(r.success ? `Staged: ${r.stage ? STAGE_LABEL[r.stage] ?? r.stage : "not staged"}${r.blockers.length ? ` — ${r.blockers.join("; ")}` : ""}` : `Not staged: ${r.error}`)
  })
  const approve = (id: string) => startTransition(async () => {
    const r = await approveStagedVideoAction(id)
    setNote(r.success ? "Approved — it publishes on the channels its staging chose, under your brokerage's policy." : `Not approved: ${r.error}`)
  })

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Video staging</h1>
        <p className="text-sm text-muted-foreground">Non-listing videos are checked for rights and branding, given an audience and channels, and approved by the person your authority settings assign before anything is published.</p>
      </div>
      {note && <p role="status" className="text-sm text-foreground">{note}</p>}
      {videos.length === 0 ? (
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Nothing staged yet — no non-listing video is waiting for its checks or its approver.</p></CardContent></Card>
      ) : (
        <ul className="space-y-3">
          {videos.map((v) => {
            const mayApprove = v.stage === "approver_assigned" && v.approverUserIds.includes(userId)
            return (
              <li key={v.id}>
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{v.title ?? (v.videoType ?? "video").replace(/_/g, " ")}</span>
                      <span className="text-xs font-medium text-muted-foreground">{STAGE_LABEL[v.stage] ?? v.stage}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {(v.videoType ?? "video").replace(/_/g, " ")} · channels: {v.channels.length ? v.channels.join(", ").replace("landing_page", "landing page") : "none chosen"}
                    </p>
                    {v.blockers.length > 0 && (
                      <ul className="list-disc pl-5 text-xs text-destructive">
                        {v.blockers.map((b) => <li key={b}>{b}</li>)}
                      </ul>
                    )}
                    {(v.onCamera?.required || (v.onCamera?.subjects.length ?? 0) > 0) && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-foreground">People on camera</p>
                        {(v.onCamera?.subjects ?? []).filter((p) => p.releaseId).length === 0 ? (
                          <p className="text-xs text-muted-foreground">No release is named on this video yet — it is held until the person on camera signs one.</p>
                        ) : (
                          <ul className="space-y-1">
                            {(v.onCamera?.subjects ?? []).filter((p) => p.releaseId).map((p) => (
                              <li key={p.releaseId as string} className="flex flex-wrap items-center gap-2 text-xs text-foreground">
                                <span>{p.name ?? "Person on camera"} — release on record</span>
                                <Button size="sm" variant="ghost" className="h-8" disabled={pending} onClick={() => withdraw(p.releaseId as string, p.name)}>Record their withdrawal</Button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                    {releaseFor === v.id && (
                      <OnCameraReleaseForm videoId={v.id} release={release} pending={pending} onDone={(m) => { setNote(m); if (!m.startsWith("Release not recorded")) setReleaseFor(null) }} />
                    )}
                    {studio?.video.id === v.id && (
                      <VideoStudioPanel key={`${v.id}-${studio.revision}`} studio={studio} pending={pending} onSave={saveCut} onRender={renderFrames} onClose={() => setStudio(null)} />
                    )}
                    {adFor === v.id && formatsFor(v).length > 0 && (
                      <VideoAdPackageForm videoId={v.id} formats={formatsFor(v)} campaigns={adCampaigns} campaignsNote={adCampaignsNote} pending={pending} onDone={(m, ok) => { setNote(m); if (ok) setAdFor(null) }} />
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" className="h-9" disabled={pending} onClick={() => stage(v.id)}>Re-run staging checks</Button>
                      {mayApprove && <Button size="sm" className="h-9" disabled={pending} onClick={() => approve(v.id)}>Approve for publication</Button>}
                      {v.onCamera?.required && releaseFor !== v.id && (
                        <Button size="sm" variant="outline" className="h-9" disabled={pending} onClick={() => setReleaseFor(v.id)}>Record an on-camera release</Button>
                      )}
                      {v.composition && studio?.video.id !== v.id && (
                        <Button size="sm" className="h-9" disabled={pending} onClick={() => openStudio(v.id)}>Open in Video Studio</Button>
                      )}
                      {formatsFor(v).length > 0 && adFor !== v.id && (
                        <Button size="sm" variant="outline" className="h-9" disabled={pending} onClick={() => setAdFor(v.id)}>Package as a paid ad</Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
