"use client"

import { useState, useTransition } from "react"
import { stageVideoAction, approveStagedVideoAction, recordOnCameraReleaseAction, withdrawOnCameraReleaseAction, packageVideoAdAction } from "./actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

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
            <Input id={id("relationship")} value={form.guardianRelationship} onChange={(e) => set("guardianRelationship", e.target.value)} placeholder="Parent" autoComplete="off" />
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
                    {adFor === v.id && formatsFor(v).length > 0 && (
                      <VideoAdPackageForm videoId={v.id} formats={formatsFor(v)} campaigns={adCampaigns} campaignsNote={adCampaignsNote} pending={pending} onDone={(m, ok) => { setNote(m); if (ok) setAdFor(null) }} />
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" className="h-9" disabled={pending} onClick={() => stage(v.id)}>Re-run staging checks</Button>
                      {mayApprove && <Button size="sm" className="h-9" disabled={pending} onClick={() => approve(v.id)}>Approve for publication</Button>}
                      {v.onCamera?.required && releaseFor !== v.id && (
                        <Button size="sm" variant="outline" className="h-9" disabled={pending} onClick={() => setReleaseFor(v.id)}>Record an on-camera release</Button>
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
