"use client"

/**
 * app/dashboard/videos/create/teammate-explainer-card.tsx
 *
 * TEAMMATE VIDEO lane — the video studio entry for avatar explainer videos
 * (D-ID avatar + ElevenLabs voice + Remotion brand frames; no HeyGen).
 *
 * The agent picks a TOPIC preset (topics only — the script is always
 * AI-authored in the brand voice and compliance-gated server-side) plus an
 * audience, and the commission rides the EXISTING pipeline: the project rows
 * land in the unified approval queue at pending_review before anything can
 * publish. Provider state is shown honestly: no D-ID key → the job parks at
 * "awaiting provider"; no voice clone → the stock-voice fallback is labeled.
 */

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Users, Sparkles, Loader2, AlertTriangle, CheckCircle2, Clock, Mic } from "lucide-react"
import { cn } from "@/lib/utils"
import { AVATAR_EXPLAINER_PRESETS, type AvatarExplainerPreset } from "@/lib/video/avatar-explainer-presets"
import {
  createTeammateExplainerVideo,
  getTeammateExplainerReadiness,
  type TeammateExplainerReadinessResult,
} from "@/app/actions/avatar-video"

// Capability words, never a vendor name (wave 159 round QZ, lane R4): what the agent will HEAR, and what can render.
// The voice line is the voice the render will actually use (getAvatarExplainerReadiness's cascade), so the card's
// description below is built from it too — it never promises "your voice clone" while a stock voice is what renders.
const VOICE_LABELS: Record<string, string> = {
  agent_clone: "Voice: your own cloned voice",
  brokerage_assistant: "Voice: your brokerage's assistant voice",
  stock_elevenlabs: "Voice: a stock AI voice (no clone on file)",
  did_default: "Voice: the video service's standard voice",
}
const VOICE_PHRASE: Record<string, string> = {
  agent_clone: "narrated in your own cloned voice",
  brokerage_assistant: "narrated in your brokerage's assistant voice",
  stock_elevenlabs: "narrated by a stock AI voice",
  did_default: "narrated by the video service's standard voice",
}

const STATUS_LABELS: Record<string, string> = {
  remotion_pending: "Queued for rendering",
  rendering: "Rendering",
  generating: "Rendering on camera",
  completed: "Rendered — in approval queue",
  failed: "Failed",
  awaiting_provider: "Waiting for video rendering to be connected",
  awaiting_presenter_setup: "Waiting for your twin to be set up",
}

export function TeammateExplainerCard() {
  const [readinessResult, setReadinessResult] = useState<TeammateExplainerReadinessResult | null>(null)
  const [loadingReadiness, setLoadingReadiness] = useState(true)
  const [presetId, setPresetId] = useState<AvatarExplainerPreset["id"] | null>(null)
  const [topic, setTopic] = useState("")
  const [audience, setAudience] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [violations, setViolations] = useState<string[]>([])
  const [success, setSuccess] = useState<{ status: string; warnings: string[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    getTeammateExplainerReadiness().then((r) => {
      if (!cancelled) {
        setReadinessResult(r)
        setLoadingReadiness(false)
      }
    })
    return () => { cancelled = true }
  }, [])

  const readiness = readinessResult?.readiness
  // The twin presents this video, so it is offered only under a live recorded consent (the server refuses it otherwise).
  const twin = readinessResult?.twin ?? null

  const selectPreset = (p: AvatarExplainerPreset) => {
    setPresetId(p.id)
    setTopic(p.topicSeed)
    setAudience((prev) => prev || p.defaultAudience)
    setSuccess(null)
    setError(null)
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    setError(null)
    setViolations([])
    setSuccess(null)
    try {
      const res = await createTeammateExplainerVideo({ presetId, topic, audience })
      if (!res.success) {
        setError(res.error ?? "Could not create the video")
        setViolations(res.violations ?? [])
      } else {
        setSuccess({ status: res.status ?? "staged", warnings: res.warnings ?? [] })
        // Refresh the recent list so the new project shows immediately.
        getTeammateExplainerReadiness().then(setReadinessResult)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card className="border-primary/30">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" />
          <CardTitle>Teammate explainer video</CardTitle>
        </div>
        <CardDescription>
          Your twin presents a short explainer on camera — the script written in your brand voice,
          {" "}{readiness ? VOICE_PHRASE[readiness.voiceSource] ?? "narrated by a stock AI voice" : "narrated by the voice shown below"},
          framed with your brand kit. Every video waits in the approval queue for your review before it can be published.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Provider posture — honest, never implied. */}
        {loadingReadiness ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking your twin and voice…
          </div>
        ) : readiness ? (
          <div className="flex flex-wrap gap-2">
            <Badge variant={readiness.didConfigured ? "default" : "secondary"} className="h-auto whitespace-normal text-left">
              {readiness.didConfigured ? "Video rendering: ready" : "Video rendering: not available yet"}
            </Badge>
            <Badge variant={twin?.ready ? "default" : "secondary"} className="h-auto whitespace-normal text-left">
              {twin?.ready
                ? (readiness.hasAvatar ? "On camera: your twin" : "On camera: your photo, animated")
                : "On camera: your twin is not set up yet"}
            </Badge>
            <Badge variant={readiness.voiceSource === "agent_clone" ? "default" : "secondary"} className="h-auto whitespace-normal text-left">
              <Mic className="h-3 w-3 mr-1 shrink-0" />
              {VOICE_LABELS[readiness.voiceSource] ?? "Voice: a stock AI voice"}
            </Badge>
          </div>
        ) : (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{readinessResult?.error ?? "Your twin and voice could not be checked — nothing is queued until they can be."}</AlertDescription>
          </Alert>
        )}

        {readiness && !readiness.didConfigured && (
          <Alert>
            <Clock className="h-4 w-4" />
            <AlertTitle>On-camera rendering is not available yet</AlertTitle>
            <AlertDescription>
              You can still queue this video — it waits, clearly marked, and starts rendering
              automatically once rendering is connected. Nothing is faked in the meantime.
            </AlertDescription>
          </Alert>
        )}
        {readinessResult?.success && twin && !twin.ready && (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Your twin presents this video</AlertTitle>
            <AlertDescription>
              {twin.reason}{" "}
              <a href="/dashboard/settings/twin-studio" className="underline font-medium">Open Twin Studio</a>.
              Until then, use another start on this page — most videos use a stock AI voice or presenter.
            </AlertDescription>
          </Alert>
        )}
        {/* Photo on file but no real talking-head avatar → the video will animate
            the still photo. Nudge the agent to set up the D-ID avatar. */}
        {twin?.ready && readiness && readiness.didConfigured && readiness.presenterReady && !readiness.hasAvatar && (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Using your photo, not a talking-head avatar</AlertTitle>
            <AlertDescription>
              Only a still photo is on file, so this explainer will animate the photo. For a true
              talking-head avatar, set it up in{" "}
              <a href="/dashboard/settings/twin-studio" className="underline font-medium">Twin Studio</a>{" "}
              (upload a short video or photo and we build it).
            </AlertDescription>
          </Alert>
        )}

        {/* Topic presets — TOPICS only; content is AI-authored per tenant. */}
        <div className="space-y-2">
          <Label>What should your teammate explain?</Label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {AVATAR_EXPLAINER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPreset(p)}
                className={cn(
                  "rounded-md border p-3 text-left text-sm transition-colors",
                  presetId === p.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
                )}
              >
                <div className="font-medium">{p.label}</div>
                <div className="text-xs text-muted-foreground mt-1 sm:line-clamp-2">{p.topicSeed}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="teammate-topic">Topic</Label>
          <Textarea
            id="teammate-topic"
            value={topic}
            onChange={(e) => { setTopic(e.target.value); setSuccess(null) }}
            placeholder="e.g. What an escalation clause actually does in a competitive offer"
            rows={2}
            maxLength={300}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="teammate-audience">Audience</Label>
          <Input
            id="teammate-audience"
            value={audience}
            onChange={(e) => { setAudience(e.target.value); setSuccess(null) }}
            placeholder="e.g. first-time buyers"
            maxLength={120}
          />
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Not created</AlertTitle>
            <AlertDescription>
              {error}
              {violations.length > 0 && (
                <ul className="list-disc pl-4 mt-2">
                  {violations.map((v, i) => (<li key={i}>{v}</li>))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}

        {success && (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>
              {success.status === "awaiting_provider"
                ? "Queued — awaiting provider"
                : "Queued — your teammate is on it"}
            </AlertTitle>
            <AlertDescription>
              {success.status === "awaiting_provider"
                ? "The script was written and staged. Rendering starts as soon as on-camera rendering is connected."
                : "The script was written in your brand voice. The avatar render and brand-kit framing run next; the finished video appears in your approval queue for review before anything can publish."}
              {success.warnings.length > 0 && (
                <ul className="list-disc pl-4 mt-2">
                  {success.warnings.map((w, i) => (<li key={i}>{w}</li>))}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}

        <Button onClick={handleSubmit} disabled={submitting || topic.trim().length < 3 || !twin?.ready} className="w-full">
          {submitting ? (
            <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Writing script + queueing…</>
          ) : (
            <><Sparkles className="h-4 w-4 mr-2" /> Create teammate explainer</>
          )}
        </Button>

        {/* Recent lane projects — honest status per row. */}
        {(readinessResult?.recent?.length ?? 0) > 0 && (
          <div className="space-y-1 pt-1">
            <Label className="text-xs text-muted-foreground">Recent teammate videos</Label>
            {readinessResult!.recent!.map((r) => (
              <div key={r.id} className="flex items-center justify-between text-sm border-b border-border/50 py-1.5 last:border-0">
                <span className="truncate mr-3">{r.title ?? "Untitled"}</span>
                <Badge variant="outline" className="shrink-0">
                  {STATUS_LABELS[r.status ?? ""] ?? r.status ?? "—"}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
