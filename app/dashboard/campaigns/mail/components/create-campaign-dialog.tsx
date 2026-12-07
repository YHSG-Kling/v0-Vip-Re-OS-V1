"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { toast } from "sonner"
import { Loader2, TrendingUp, Palette, Users, FileText, QrCode } from "lucide-react"
import { Switch } from "@/components/ui/switch"
import {
  aiWritePostcardCopy,
  aiSuggestDesign,
  aiSelectTargetAudience,
  aiPredictCampaignROI,
  createDirectMailCampaign,
} from "@/app/actions/ai-direct-mail"
import { MailPiecePreview, type DirectMailPieceType } from "./mail-piece-preview"
import { campaignReturn, type CampaignReturnBasis } from "@/lib/finance/commission-leak-policy"

import { createClient } from "@/lib/supabase/client"

interface CreateCampaignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
  /** The seat's OWN commission history and recorded mail responses, read on the server with the agent and tenant from
   *  the session (app/dashboard/campaigns/mail/page.tsx). The estimated return is built from these and nothing else. */
  returnBasis: CampaignReturnBasis
}

const TEMPLATE_TYPE_OPTIONS = [
  { value: "just_listed", label: "Just Listed" },
  { value: "just_sold", label: "Just Sold" },
  { value: "market_update", label: "Market Update" },
  { value: "open_house", label: "Open House" },
  { value: "farming", label: "Farming" },
  { value: "brand_awareness", label: "Brand Awareness" },
]

// Expanded audience types for all real estate use cases
const TARGET_AUDIENCE_OPTIONS = [
  { value: "homeowners", label: "Homeowners in Target Area" },
  { value: "renters", label: "Renters (First-Time Buyer Prospects)" },
  { value: "fsbo", label: "FSBO (For Sale By Owner)" },
  { value: "expired", label: "Expired Listings" },
  { value: "divorce_probate", label: "Divorce / Probate Prospects" },
  { value: "investors", label: "Investor Prospects" },
  { value: "lifetime_customers", label: "Lifetime Customers (Sphere of Influence)" },
  { value: "geographic_farm", label: "Geographic Farm (Neighborhood)" },
  { value: "new_movers", label: "New Movers" },
]

export type AudienceSegment =
  | "homeowners"
  | "renters"
  | "fsbo"
  | "expired"
  | "divorce_probate"
  | "investors"
  | "lifetime_customers"
  | "geographic_farm"
  | "new_movers"

// TOMBSTONE (§1 orphan doctrine; owner ruling, wave 159 lane 159C follow-up 4, 2026-12-07: no money figure nobody
// entered is shown to an agent). Two hard-coded tables stood here and priced this dialog's ROI preview:
//   · AVG_COMMISSION_BY_SEGMENT — an invented "average commission" per audience segment ($10,000 to $18,000), read
//     with a further `?? 12000` fallback;
//   · EST_RESPONSE_RATE_BY_SEGMENT — an invented response rate per segment (0.8 % to 3.5 %), read with `?? 0.01`.
// From them the preview printed a "projected revenue" (responses × that average) and an ROI. Nobody entered any of it.
// Both tables, both fallbacks and that arithmetic are DELETED, and so is the model-authored "Est. GCI" / "AI ROI" /
// "Total cost" the AI panel printed beside them (a model's figures on a home value nobody entered). What a response is
// counted at is now the agent's OWN median recorded commission, and the rate is the one recorded on their OWN past
// mail — both read on the server (app/dashboard/campaigns/mail/page.tsx) and handed in as `returnBasis`. Either one
// missing → no revenue and no return on cost, and the reason in words.
// SURVIVOR: campaignReturn at lib/finance/commission-leak-policy.ts:345

// TOMBSTONE (§1 orphan doctrine, wave 58 carried item, 2026-09-11):
// sanitizeCssColor used to live here — never called, since this dialog has
// no color-valued field. MOUNTED at the real brand-color acceptance points
// instead: lib/format/style.ts::sanitizeCssColor, called from
// app/actions/onboarding/brand.ts::saveBrandColors and
// app/actions/settings/update-global-settings.ts, which is where an
// unvalidated color string was actually being accepted and written.

export function CreateCampaignDialog({
  open,
  onOpenChange,
  onCreated,
  returnBasis,
}: CreateCampaignDialogProps) {
  const [creating, setCreating] = useState(false)
  const [agentId, setAgentId] = useState("")
  const [brokerageId, setBrokerageId] = useState("")

  // AI state
  const [aiCopyLoading, setAiCopyLoading] = useState(false)
  const [aiDesignLoading, setAiDesignLoading] = useState(false)
  const [aiAudienceLoading, setAiAudienceLoading] = useState(false)
  const [aiRoiLoading, setAiRoiLoading] = useState(false)
  const [aiCopyGenerated, setAiCopyGenerated] = useState(false)
  const [aiDesignSuggestion, setAiDesignSuggestion] = useState<any>(null)
  // The model's response forecast. ONLY its counts are kept — the action also returns a GCI, an ROI and a cost built on
  // figures nobody entered, and none of those is held here or shown (the return is campaignReturn's, below).
  const [aiForecast, setAiForecast] = useState<{ estimatedResponseRate: number; estimatedLeads: number; confidenceLevel: string | null } | null>(null)
  // Print-ready render (the real Lob-bound front/back images).
  const [printLoading, setPrintLoading] = useState(false)
  const [printPreview, setPrintPreview] = useState<{ frontUrl?: string; backUrl?: string } | null>(null)

  const [formData, setFormData] = useState({
    campaignName: "",
    targetAudience: "",
    copyText: "",
    templateType: "just_listed",
    audienceSegment: "homeowners" as AudienceSegment,
    pieceType: "postcard" as DirectMailPieceType,
    trackingEnabled: true,
    designUrl: "",
    quantity: 500,
    mailingDate: "",
    perPieceCost: 0.79,
    campaignGoal: "brand_awareness" as "listings" | "buyers" | "farming" | "brand_awareness" | "lifetime_customers",
    area: "",
    budget: 500,
  })

  // Load session IDs on mount
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }: { data: { user: any } }) => {
      if (!user) return
      setAgentId(user.id)
      const { data } = await supabase
        .from("users")
        .select("brokerage_id")
        .eq("id", user.id)
        .maybeSingle()
      if (data?.brokerage_id) setBrokerageId(data.brokerage_id)
    })
  }, [])

  async function handleAiWriteCopy() {
    if (!agentId || !brokerageId) {
      toast.error("Session not loaded yet, please wait.")
      return
    }
    setAiCopyLoading(true)
    try {
      const result = await aiWritePostcardCopy({
        agentId,
        brokerageId,
        templateType: formData.templateType,
        targetAudience: formData.audienceSegment,
        callToAction: "call",
      })
      if (result.success && result.copy) {
        const { copy } = result
        const generated = `${copy.headline}\n\n${copy.bodyText}\n\n${copy.callToAction}`
        setFormData((f) => ({ ...f, copyText: generated }))
        setAiCopyGenerated(true)
        toast.success("AI copy generated")
      } else {
        toast.error((result as any).error ?? "Failed to generate copy")
      }
    } catch {
      toast.error("Copy generation failed")
    } finally {
      setAiCopyLoading(false)
    }
  }

  async function handleAiSuggestDesign() {
    setAiDesignLoading(true)
    try {
      const result = await aiSuggestDesign({
        templateType: formData.templateType,
        targetDemo: formData.audienceSegment,
      })
      if (result.success && result.design) {
        setAiDesignSuggestion(result.design)
        toast.success("Design suggestion ready")
      } else {
        toast.error((result as any).error ?? "Failed to suggest design")
      }
    } catch {
      toast.error("Design suggestion failed")
    } finally {
      setAiDesignLoading(false)
    }
  }

  async function handleGeneratePrintPreview() {
    setPrintLoading(true)
    setPrintPreview(null)
    try {
      const { renderPostcardPreviewAction } = await import("@/app/actions/direct-mail-preview")
      const result = await renderPostcardPreviewAction({
        templateType: formData.templateType,
        audienceSegment: formData.audienceSegment,
      })
      if (result.success) {
        setPrintPreview({ frontUrl: result.frontUrl, backUrl: result.backUrl })
        toast.success("Print-ready preview rendered — this is what Lob mails")
      } else {
        toast.error(result.error ?? "Could not render print preview")
      }
    } catch {
      toast.error("Print preview render failed")
    } finally {
      setPrintLoading(false)
    }
  }

  async function handleAiSelectAudience() {
    if (!agentId || !brokerageId) {
      toast.error("Session not loaded yet, please wait.")
      return
    }
    if (!formData.area) {
      toast.error("Please enter a target area first")
      return
    }
    setAiAudienceLoading(true)
    try {
      const result = await aiSelectTargetAudience({
        agentId,
        brokerageId,
        campaignGoal: formData.campaignGoal,
        budget: formData.budget,
        area: formData.area,
      })
      if (result.success && result.targeting) {
        const { targeting } = result
        const primary = targeting.primarySegment
        const description = `${primary.name}: ${primary.reasoning} (Est. ${primary.estimatedCount.toLocaleString()} contacts, ${(primary.estimatedResponseRate * 100).toFixed(1)}% response rate)`
        setFormData((f) => ({ ...f, targetAudience: description }))
        toast.success("Target audience selected")
      } else {
        toast.error((result as any).error ?? "Audience selection failed")
      }
    } catch {
      toast.error("Audience selection failed")
    } finally {
      setAiAudienceLoading(false)
    }
  }

  async function handleAiForecast() {
    if (!agentId || !brokerageId) {
      toast.error("Session not loaded yet, please wait.")
      return
    }
    setAiRoiLoading(true)
    try {
      const result = await aiPredictCampaignROI({
        agentId,
        brokerageId,
        mailType: "postcard_4x6",
        quantity: formData.quantity,
        targetSegment: formData.audienceSegment,
        avgHomeValue: 500000,
      })
      // A model wrote this object: read the two counts by name and check they are numbers, and take nothing else from it.
      const guess = (result.success ? result.prediction : null) as { estimatedResponseRate?: unknown; estimatedLeads?: unknown; confidenceLevel?: unknown } | null | undefined
      if (guess && typeof guess.estimatedResponseRate === "number" && typeof guess.estimatedLeads === "number") {
        setAiForecast({
          estimatedResponseRate: guess.estimatedResponseRate,
          estimatedLeads: guess.estimatedLeads,
          confidenceLevel: typeof guess.confidenceLevel === "string" ? guess.confidenceLevel : null,
        })
        toast.success("Response forecast ready")
      } else {
        toast.error((result as any).error ?? "Response forecast failed")
      }
    } catch {
      toast.error("Response forecast failed")
    } finally {
      setAiRoiLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!agentId || !brokerageId) {
      toast.error("Session not loaded yet, please wait.")
      return
    }
    if (!formData.campaignName.trim()) {
      toast.error("Campaign name is required")
      return
    }
    if (!formData.targetAudience.trim()) {
      toast.error("Target audience is required")
      return
    }
    setCreating(true)
    try {
      // Identity is the SESSION's inside the action (users.id for the gate/created_by,
      // agents.id crossed via agents.user_id for agent_id). `agentId` here is user.id,
      // which is why it is no longer handed over — it 23503'd the agents FK.
      const result = await createDirectMailCampaign({
        brokerageId,
        campaignName: formData.campaignName.trim(),
        targetAudience: formData.targetAudience.trim(),
        mailingType: "postcard",
        pieceType: formData.pieceType,
        designTemplate: formData.designUrl || undefined,
        budget: formData.budget,
        sendDate: formData.mailingDate || undefined,
        trackingEnabled: formData.trackingEnabled,
        appOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
      })

      if (result.success) {
        const qrMsg = result.qrImageUrl ? " · QR tracking enabled" : ""
        toast.success(`Campaign created${qrMsg}`)
        setFormData({
          campaignName: "",
          targetAudience: "",
          copyText: "",
          templateType: "just_listed",
          audienceSegment: "homeowners",
          pieceType: "postcard",
          trackingEnabled: true,
          designUrl: "",
          quantity: 500,
          mailingDate: "",
          perPieceCost: 0.79,
          campaignGoal: "brand_awareness",
          area: "",
          budget: 500,
        })
        setAiCopyGenerated(false)
        setAiDesignSuggestion(null)
        setAiForecast(null)
        onCreated()
      } else {
        toast.error((result as any).error ?? "Failed to create campaign")
      }
    } catch {
      toast.error("Failed to create campaign")
    } finally {
      setCreating(false)
    }
  }

  // ── The estimated return: THE ONE estimator (lib/finance/commission-leak-policy.ts campaignReturn) ─────────────────
  // The send cost is the quantity × the cost per piece in the field above. Revenue and return on cost exist only when
  // the agent's own commission history AND their own recorded response rate do; otherwise `projection.words` says why.
  const totalCost = formData.quantity * formData.perPieceCost
  const projection = campaignReturn({
    pieces: formData.quantity,
    sendCost: totalCost,
    history: returnBasis?.history ?? null,
    responseRate: returnBasis?.responseRate ?? null,
  })
  const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create Mail Campaign</DialogTitle>
            <DialogDescription>
              Set up a new direct mail campaign. Use AI to write copy, suggest design, and select your audience.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 py-4">
            {/* Campaign Name */}
            <div className="grid gap-2">
              <Label htmlFor="campaignName">Campaign Name</Label>
              <Input
                id="campaignName"
                placeholder="e.g., Spring 2026 Farm Postcards"
                value={formData.campaignName}
                onChange={(e) => setFormData({ ...formData, campaignName: e.target.value })}
                required
              />
            </div>

            {/* Piece Type selector */}
            <div className="grid gap-2">
              <Label>Mail Piece Type</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { value: "postcard", label: "Postcard (4×6)", sub: "Highest deliverability" },
                    { value: "letter", label: "Letter", sub: "#10 envelope" },
                    { value: "handwritten_letter", label: "Handwriting-style note", sub: "Printed typeface, not pen" },
                    { value: "thank_you_note", label: "Thank-You", sub: "Handwriting-style, printed" },
                  ] as { value: DirectMailPieceType; label: string; sub: string }[]
                ).map(({ value, label, sub }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFormData({ ...formData, pieceType: value })}
                    className={`rounded-lg border p-2 text-left text-xs transition-colors ${
                      formData.pieceType === value
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border hover:border-muted-foreground"
                    }`}
                  >
                    <p className="font-medium">{label}</p>
                    <p className="text-muted-foreground text-[10px] mt-0.5">{sub}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Template Type + Audience Segment */}
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Campaign Type</Label>
                <Select
                  value={formData.templateType}
                  onValueChange={(v) => setFormData({ ...formData, templateType: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TEMPLATE_TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Audience Type</Label>
                <Select
                  value={formData.audienceSegment}
                  onValueChange={(v) =>
                    setFormData({ ...formData, audienceSegment: v as AudienceSegment })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TARGET_AUDIENCE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* QR Tracking toggle */}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-primary" />
                <div>
                  <p className="text-sm font-medium">Add a QR code (optional)</p>
                  <p className="text-xs text-muted-foreground">
                    Prints this campaign&apos;s own unique code in the piece&apos;s QR area — letters and notes too — and counts scans
                    (never who scanned). If the code can&apos;t be printed, the piece still mails without it.
                  </p>
                </div>
              </div>
              <Switch
                checked={formData.trackingEnabled}
                onCheckedChange={(v) => setFormData({ ...formData, trackingEnabled: v })}
              />
            </div>

            <Separator />

            {/* AI SECTION — Copy */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="copyText">Postcard Copy</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAiWriteCopy}
                  disabled={aiCopyLoading}
                >
                  {aiCopyLoading ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  AI Write Copy
                </Button>
              </div>
              <div className="relative">
                <Textarea
                  id="copyText"
                  placeholder="Headline, body copy, and call to action..."
                  value={formData.copyText}
                  onChange={(e) => setFormData({ ...formData, copyText: e.target.value })}
                  rows={4}
                  className={aiCopyGenerated ? "border-primary ring-1 ring-primary" : ""}
                />
                {aiCopyGenerated && (
                  <Badge className="absolute top-2 right-2 text-[10px] bg-primary/10 text-primary border-0">
                    AI Generated
                  </Badge>
                )}
              </div>
            </div>

            {/* AI SECTION — Design */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label>Design</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAiSuggestDesign}
                  disabled={aiDesignLoading}
                >
                  {aiDesignLoading ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Palette className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  AI Suggest Design
                </Button>
              </div>
              <Input
                type="url"
                placeholder="https://example.com/design.pdf (or use AI suggestion below)"
                value={formData.designUrl}
                onChange={(e) => setFormData({ ...formData, designUrl: e.target.value })}
              />
              {aiDesignSuggestion && (
                <div className="rounded-lg border bg-muted/50 p-3 text-sm space-y-2">
                  <p className="font-medium text-xs uppercase tracking-wide text-muted-foreground">AI Design Suggestion</p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Layout: </span>
                      <span className="font-medium capitalize">{aiDesignSuggestion.layout?.style?.replace(/_/g, " ")}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Finish: </span>
                      <span className="font-medium capitalize">{aiDesignSuggestion.printSpecs?.finish}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Headline font: </span>
                      <span className="font-medium">{aiDesignSuggestion.typography?.headlineFont}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">Colors: </span>
                      {aiDesignSuggestion.colorScheme && (
                        <div className="flex gap-0.5">
                          {[aiDesignSuggestion.colorScheme.primary, aiDesignSuggestion.colorScheme.secondary, aiDesignSuggestion.colorScheme.accent].map((c: string, i: number) => (
                            <span key={i} className="inline-block h-3.5 w-3.5 rounded-sm border" style={{ background: c }} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Mail Piece Preview */}
            {(formData.copyText || formData.campaignName) && (
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Preview</Label>
                  {formData.pieceType === "postcard" && (
                    <Button type="button" variant="outline" size="sm" onClick={handleGeneratePrintPreview} disabled={printLoading}>
                      {printLoading ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <FileText className="h-3.5 w-3.5 mr-1.5" />}
                      {printLoading ? "Rendering…" : "Generate print preview"}
                    </Button>
                  )}
                </div>

                {printPreview?.frontUrl ? (
                  // The REAL front/back images Lob will mail (Remotion render on Blob).
                  <div className="space-y-2">
                    <p className="text-[11px] text-muted-foreground">Print-ready — this is exactly what Lob mails (front &amp; back).</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Front</p>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={printPreview.frontUrl} alt="Postcard front" className="w-full rounded-md border" />
                      </div>
                      {printPreview.backUrl && (
                        <div className="space-y-1">
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Back</p>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={printPreview.backUrl} alt="Postcard back" className="w-full rounded-md border" />
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <MailPiecePreview
                    pieceType={formData.pieceType}
                    headline={formData.campaignName || "Your Campaign Headline"}
                    body={formData.copyText || "Body copy will appear here…"}
                    cta="Scan to learn more"
                    qrImageUrl={null}
                    colors={aiDesignSuggestion?.colorScheme}
                  />
                )}
              </div>
            )}

            {/* AI SECTION — Audience */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="targetAudience">Target Audience Description</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAiSelectAudience}
                  disabled={aiAudienceLoading}
                >
                  {aiAudienceLoading ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Users className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  AI Select Audience
                </Button>
              </div>
              <Textarea
                id="targetAudience"
                placeholder="Describe your target audience, or click AI Select Audience to auto-fill"
                value={formData.targetAudience}
                onChange={(e) => setFormData({ ...formData, targetAudience: e.target.value })}
                required
                rows={2}
              />
              <div className="grid grid-cols-3 gap-2">
                <div className="grid gap-1">
                  <Label className="text-xs text-muted-foreground">Area / City</Label>
                  <Input
                    placeholder="e.g., Austin, TX"
                    value={formData.area}
                    onChange={(e) => setFormData({ ...formData, area: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs text-muted-foreground">Campaign Goal</Label>
                  <Select
                    value={formData.campaignGoal}
                    onValueChange={(v) => setFormData({ ...formData, campaignGoal: v as typeof formData.campaignGoal })}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="listings">Get Listings</SelectItem>
                      <SelectItem value="buyers">Find Buyers</SelectItem>
                      <SelectItem value="farming">Farming</SelectItem>
                      <SelectItem value="brand_awareness">Brand Awareness</SelectItem>
                      <SelectItem value="lifetime_customers">Lifetime Customers</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs text-muted-foreground">Budget ($)</Label>
                  <Input
                    type="number"
                    min="100"
                    value={formData.budget}
                    onChange={(e) => setFormData({ ...formData, budget: parseInt(e.target.value) || 500 })}
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Quantity, date, cost */}
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label>Quantity</Label>
                <Select
                  value={formData.quantity.toString()}
                  onValueChange={(v) => setFormData({ ...formData, quantity: parseInt(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[100, 250, 500, 1000, 2500, 5000, 10000].map((n) => (
                      <SelectItem key={n} value={n.toString()}>
                        {n.toLocaleString()} pieces
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>Mailing Date (Optional)</Label>
                <Input
                  type="date"
                  value={formData.mailingDate}
                  onChange={(e) => setFormData({ ...formData, mailingDate: e.target.value })}
                  min={new Date().toISOString().split("T")[0]}
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Cost Per Piece ($)</Label>
              <Input
                type="number"
                step="0.01"
                min="0.10"
                value={formData.perPieceCost}
                onChange={(e) => setFormData({ ...formData, perPieceCost: parseFloat(e.target.value) || 0 })}
              />
            </div>

            {/* Estimated return — a figure only from what is on record for this agent; otherwise the reason, in words */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">Estimated Return</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAiForecast}
                  disabled={aiRoiLoading}
                >
                  {aiRoiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <TrendingUp className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  AI Response Forecast
                </Button>
              </div>
              <div className="rounded-lg border bg-muted/50 p-3 space-y-2">
                {projection.revenue !== null && projection.responseRate !== null ? (
                  <>
                    <div className={`grid gap-3 text-center ${projection.roiPercent !== null ? "grid-cols-3" : "grid-cols-2"}`}>
                      <div>
                        <p className="text-base font-bold text-primary">{percent(projection.responseRate)}</p>
                        <p className="text-xs text-muted-foreground">Your recorded response rate</p>
                      </div>
                      <div>
                        <p className="text-base font-bold">{projection.expectedResponses?.toLocaleString()}</p>
                        <p className="text-xs text-muted-foreground">Expected responses</p>
                      </div>
                      {projection.roiPercent !== null && (
                        <div>
                          <p className={`text-base font-bold ${projection.roiPercent >= 0 ? "text-green-700" : "text-destructive"}`}>
                            {projection.roiPercent > 0 ? "+" : ""}{projection.roiPercent.toFixed(0)}%
                          </p>
                          <p className="text-xs text-muted-foreground">Return on cost</p>
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground text-center">{projection.words}</p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium">{projection.words}</p>
                    {projection.why.map((reason) => (
                      <p key={reason} className="text-xs text-muted-foreground">{reason}</p>
                    ))}
                    {projection.responseRate !== null && (projection.expectedResponses ?? 0) > 0 && (
                      <p className="text-xs text-muted-foreground">
                        At your recorded response rate ({percent(projection.responseRate)}) this send expects about{" "}
                        {projection.expectedResponses?.toLocaleString()} {projection.expectedResponses === 1 ? "response" : "responses"}.
                      </p>
                    )}
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Send cost ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} —{" "}
                  {formData.quantity.toLocaleString()} pieces at the cost per piece above.
                </p>
              </div>
              {aiForecast && (
                <div className="rounded-lg border bg-muted/50 p-3 space-y-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">AI response forecast</p>
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div>
                      <p className="text-lg font-bold text-primary">{percent(aiForecast.estimatedResponseRate)}</p>
                      <p className="text-xs text-muted-foreground">Response rate (AI guess)</p>
                    </div>
                    <div>
                      <p className="text-lg font-bold">{aiForecast.estimatedLeads}</p>
                      <p className="text-xs text-muted-foreground">Leads (AI guess)</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground text-center">
                    A model&apos;s guess from general direct-mail benchmarks — not your recorded results, and not used for the
                    estimated return above.
                  </p>
                  {aiForecast.confidenceLevel && (
                    <Badge variant="outline" className="text-xs">
                      Confidence: {aiForecast.confidenceLevel}
                    </Badge>
                  )}
                </div>
              )}
            </div>

            {/* Cost summary */}
            <div className="rounded-lg bg-muted p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Estimated Total Cost</span>
                <span className="text-lg font-bold">
                  ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {formData.quantity.toLocaleString()} pieces × ${formData.perPieceCost.toFixed(2)}/piece
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={creating || !formData.campaignName || !formData.targetAudience}
            >
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Creating...
                </>
              ) : (
                "Create Campaign"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
