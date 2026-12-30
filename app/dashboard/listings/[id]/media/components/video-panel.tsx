"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { deleteVideoProject } from "@/app/actions/listing-media"
// createVideoProject: the CANONICAL creator (fair-housing render hold before the row
// exists) — the listing-media copy was merged onto it and deleted (wave 56).
import { createVideoProject } from "@/app/actions/video/create-video-project"
import { createClient } from "@/lib/supabase/client"
import { manuallyTriggerListingPromo } from "@/app/actions/listing-promo-manual-trigger"
import { NarrationRecordingUpload } from "@/app/components/video/narration-recording-upload"
import {
  PlusIcon,
  VideoIcon,
  Trash2Icon,
  ExternalLinkIcon,
  ClockIcon,
  SparklesIcon,
} from "lucide-react"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/hooks/use-toast"

// Wave 27 — the 7 lifecycle promo moments. Mirrors the LISTING_PROMO_EVENT_TYPES
// the reactor templates support; kept as a local label map so the panel offers
// the agent an explicit, human-readable promo to generate on demand.
const PROMO_EVENTS: { value: string; label: string }[] = [
  { value: "coming_soon",         label: "Coming Soon" },
  { value: "just_listed",         label: "Just Listed" },
  { value: "open_house_announce", label: "Open House — Announce" },
  { value: "open_house_reminder", label: "Open House — Reminder" },
  { value: "price_reduction",     label: "Price Reduction" },
  { value: "under_contract",      label: "Under Contract" },
  { value: "just_sold",           label: "Just Sold" },
]

interface VideoProject {
  id: string
  title: string | null
  script_content: string | null
  status: string | null
  video_url: string | null
  provider_status: string | null
  provider_avatar_id: string | null
  provider_voice_id: string | null
  provider_template_id: string | null
  video_type: string | null
  duration_seconds: number | null
  error_message: string | null
  created_at: string
}

interface VideoTemplate {
  id: string
  template_name: string
  category: string
  description: string | null
  thumbnail_url: string | null
  default_script: string | null
  duration_seconds: number | null
  recommended_for: string[] | null
}

interface VideoPanelProps {
  listingId: string
  brokerageId: string
  videos: VideoProject[]
  templates: VideoTemplate[]
  onVideosChange: (videos: VideoProject[]) => void
}

const STATUS_COLORS: Record<string, string> = {
  planning:    "bg-muted text-muted-foreground",
  processing:  "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  completed:   "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  failed:      "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
}

export function VideoPanel({ listingId, brokerageId, videos, templates, onVideosChange }: VideoPanelProps) {
  const [isPending, startTransition] = useTransition()
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedTemplate, setSelectedTemplate] = useState<VideoTemplate | null>(null)
  const [promoEvent, setPromoEvent] = useState<string>("just_listed")
  const [promoPending, startPromoTransition] = useTransition()
  // The promo just created, so its own recording can be attached before it renders.
  const [promoId, setPromoId] = useState<string | null>(null)
  const [form, setForm] = useState({
    title:           "",
    scriptContent:   "",
    videoType:       "listing_tour",
    avatarId:  "",
    voiceId:   "",
    templateId: "",
  })

  const applyTemplate = (template: VideoTemplate) => {
    setSelectedTemplate(template)
    setForm(f => ({
      ...f,
      title:            template.template_name,
      scriptContent:    template.default_script ?? "",
      templateId: f.templateId,
    }))
  }

  const handleCreate = () => {
    if (!form.title.trim() || !form.scriptContent.trim()) return
    startTransition(async () => {
      // agentUserId is the SESSION user (users.id); the canonical creator resolves
      // users→agents itself and refuses when the user holds no agent row here.
      const { data: { user } } = await createClient().auth.getUser()
      if (!user) {
        toast({ title: "Not signed in", description: "Sign in again to create a video project.", variant: "destructive" })
        return
      }
      const result = await createVideoProject({
        brokerageId,
        agentUserId: user.id,
        listingId,
        title:       form.title.trim(),
        script:      form.scriptContent.trim(),
        videoType:   form.videoType,
        avatarId:    form.avatarId.trim() || undefined,
        voiceId:     form.voiceId.trim() || undefined,
        templateId:  form.templateId.trim() || undefined,
        // Listing-video defaults (the panel collects title/script/type/avatar/voice
        // only): the property is the background, horizontal for MLS/YouTube, a
        // 60-second listing tour, captions on for sound-off viewing.
        backgroundType:  "property",
        format:          "horizontal",
        durationSeconds: 60,
        captionsEnabled: true,
        audienceType:    "customer_facing",
        brandComplianceCheck: true,
      })
      if (result.complianceHold) {
        toast({
          title: "Held for compliance review",
          description: result.complianceReasons?.[0] ?? "This script needs a human look before a video is made.",
          variant: "destructive",
        })
        return
      }
      if (!result.success) {
        toast({ title: "Error creating project", description: result.error ?? "Unknown error", variant: "destructive" })
        return
      }
      const updated = await import("@/app/actions/listing-media").then(m => m.getVideoProjects(listingId))
      onVideosChange(updated.data ?? [])
      setCreateOpen(false)
      setForm({ title: "", scriptContent: "", videoType: "listing_tour", avatarId: "", voiceId: "", templateId: "" })
      setSelectedTemplate(null)
      toast({ title: "Video project created", description: "Brand compliance check queued." })
    })
  }

  const handleGeneratePromo = () => {
    startPromoTransition(async () => {
      const result = await manuallyTriggerListingPromo({
        listingId,
        eventType: promoEvent as
          | "coming_soon"
          | "just_listed"
          | "open_house_announce"
          | "open_house_reminder"
          | "price_reduction"
          | "under_contract"
          | "just_sold",
      })
      const label = PROMO_EVENTS.find(e => e.value === promoEvent)?.label ?? promoEvent
      setPromoId(result.ledgerId ?? null)
      if (result.status === "awaiting_approval") {
        toast({ title: `${label} script ready to approve`, description: result.reason })
        return
      }
      if (result.status === "remotion_pending") {
        toast({
          title: `${label} promo queued`,
          description: result.reason ?? "Staged for the listing-promo render pipeline.",
        })
        return
      }
      if (result.status === "already_queued") {
        toast({
          title: "Already queued",
          description: result.reason ?? "A promo for this event is already in flight.",
        })
        return
      }
      // skipped / failed
      toast({
        title: result.status === "skipped" ? "Promo not generated" : "Promo failed",
        description: result.reason ?? "Unable to generate this promo.",
        variant: "destructive",
      })
    })
  }

  const handleDelete = (id: string) => {
    startTransition(async () => {
      const result = await deleteVideoProject(id)
      if (!result.success) { toast({ title: "Error", description: result.error, variant: "destructive" }); return }
      onVideosChange(videos.filter(v => v.id !== id))
      toast({ title: "Project deleted" })
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {/* On-demand listing promo — Wave 27 manual trigger. Stages a row in the
          governed listing-promo render pipeline (no direct egress). */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-medium flex items-center gap-2">
            <SparklesIcon className="w-4 h-4 text-primary" />
            Generate Listing Promo
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <p className="text-sm text-muted-foreground mb-3">
            Kick off an AI promo video for a specific lifecycle moment. It runs
            through the same compliance + render pipeline as auto-generated
            promos.
          </p>
          <div className="flex items-end gap-3 flex-wrap">
            <div className="flex flex-col gap-1.5 min-w-48">
              <Label htmlFor="promoEvent">Moment</Label>
              <Select value={promoEvent} onValueChange={setPromoEvent}>
                <SelectTrigger id="promoEvent">
                  <SelectValue placeholder="Select a moment" />
                </SelectTrigger>
                <SelectContent>
                  {PROMO_EVENTS.map(e => (
                    <SelectItem key={e.value} value={e.value}>
                      {e.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              onClick={handleGeneratePromo}
              disabled={promoPending}
              className="flex items-center gap-2"
            >
              <SparklesIcon className="w-4 h-4" />
              {promoPending ? "Generating..." : "Generate Promo"}
            </Button>
          </div>
          {promoId && <NarrationRecordingUpload target="listing_promo" targetId={promoId} />}
        </CardContent>
      </Card>

      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {videos.length} project{videos.length !== 1 ? "s" : ""}
        </p>
        <Button size="sm" onClick={() => setCreateOpen(true)} className="flex items-center gap-2">
          <PlusIcon className="w-4 h-4" />
          New Video Project
        </Button>
      </div>

      {/* Project list */}
      {videos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 border-2 border-dashed border-border rounded-lg gap-3">
          <VideoIcon className="w-8 h-8 text-muted-foreground/50" />
          <p className="text-muted-foreground text-sm">No video projects yet.</p>
          <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
            Create first project
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {videos.map(v => (
            <Card key={v.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
                <div className="flex flex-col gap-1 min-w-0">
                  <CardTitle className="text-base font-medium truncate">
                    {v.title ?? "Untitled Project"}
                  </CardTitle>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[v.status ?? "planning"] ?? STATUS_COLORS.planning}`}>
                      {v.status ?? "planning"}
                    </span>
                    {v.provider_status && v.provider_status !== v.status && (
                      <Badge variant="outline" className="text-xs">
                        Render: {v.provider_status}
                      </Badge>
                    )}
                    {v.duration_seconds && (
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <ClockIcon className="w-3 h-3" />
                        {Math.ceil(v.duration_seconds / 60)}m
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {v.video_url && (
                    <Button size="icon" variant="ghost" className="h-8 w-8" asChild>
                      <a href={v.video_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLinkIcon className="w-4 h-4" />
                        <span className="sr-only">Open video</span>
                      </a>
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => handleDelete(v.id)}
                    disabled={isPending}
                  >
                    <Trash2Icon className="w-4 h-4" />
                    <span className="sr-only">Delete</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {v.script_content && (
                  <p className="text-sm text-muted-foreground line-clamp-2">{v.script_content}</p>
                )}
                {v.error_message && (
                  <p className="text-xs text-destructive mt-1">{v.error_message}</p>
                )}
                <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground flex-wrap">
                  {v.provider_avatar_id && <span>Avatar: {v.provider_avatar_id}</span>}
                  {v.provider_voice_id && <span>Voice: {v.provider_voice_id}</span>}
                  {v.provider_template_id && <span>Template: {v.provider_template_id}</span>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New AI Video Project</DialogTitle>
          </DialogHeader>

          {/* Template picker */}
          {templates.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label className="text-sm font-medium">Start from template</Label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {templates.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => applyTemplate(t)}
                    className={`text-left border rounded-md p-3 text-sm transition-colors hover:bg-accent ${
                      selectedTemplate?.id === t.id
                        ? "border-primary bg-accent"
                        : "border-border"
                    }`}
                  >
                    <p className="font-medium truncate">{t.template_name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{t.category}</p>
                    {t.duration_seconds && (
                      <p className="text-xs text-muted-foreground">{Math.ceil(t.duration_seconds / 60)}m</p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4 mt-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="vTitle">Title <span className="text-destructive">*</span></Label>
              <Input
                id="vTitle"
                value={form.title}
                onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Listing Tour — 123 Main St"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="vScript">Script <span className="text-destructive">*</span></Label>
              <Textarea
                id="vScript"
                value={form.scriptContent}
                onChange={e => setForm(f => ({ ...f, scriptContent: e.target.value }))}
                placeholder="Write the video script..."
                rows={5}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="avatarId">D-ID Avatar ID</Label>
                <Input
                  id="avatarId"
                  value={form.avatarId}
                  onChange={e => setForm(f => ({ ...f, avatarId: e.target.value }))}
                  placeholder="avatar_..."
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="voiceId">ElevenLabs Voice ID</Label>
                <Input
                  id="voiceId"
                  value={form.voiceId}
                  onChange={e => setForm(f => ({ ...f, voiceId: e.target.value }))}
                  placeholder="voice_..."
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              onClick={handleCreate}
              disabled={isPending || !form.title.trim() || !form.scriptContent.trim()}
            >
              {isPending ? "Creating..." : "Create Project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
