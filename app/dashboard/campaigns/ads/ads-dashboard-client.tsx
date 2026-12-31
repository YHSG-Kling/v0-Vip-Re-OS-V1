"use client"

// app/dashboard/campaigns/ads/ads-dashboard-client.tsx
// Layer 9.5 — Full Ads Dashboard with Campaigns, Audiences, and Performance Tabs

import { useEffect, useState, type ReactNode } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { CONNECTION_TRUTH_LABEL, type ConnectionTruth } from "@/lib/connections/connection-truth"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Plus,
  RefreshCw,
  TrendingUp,
  DollarSign,
  MousePointer,
  Eye,
  Target,
  BarChart3,
  Megaphone,
  Image,
  Play,
  Pause,
  Pencil,
  CheckCircle,
  Clock,
  AlertCircle,
  Users,
  Sparkles,
  Check,
  X,
  Info,
  Loader2,
  Rocket,
  LayoutTemplate,
  Tv,
} from "lucide-react"
import { predictPerformanceAction } from "@/app/actions/content-prediction"
import { PredictionWidget, type PredictionData } from "@/app/components/prediction-widget"
import { toast } from "sonner"
import {
  createAdCampaign,
  generateAdCreative,
  approveCreativeVariation,
  rejectCreativeVariation,
  launchAdCampaign,
  updateCampaignStatus,
} from "@/lib/ads/ad-creator"
import { adCallToActionLabel, adCampaignAccountNotice, adCampaignFilterKey, adCampaignStatusTabs, adObjectiveLabel, adPlatformLabel, adReadingStaleNotice, adReadingWindowLabel, adResultsScopeLine, adSpendLabel, adStatusLabel, type TargetingConfig } from "@/lib/ads/ad-creator-types"
import {
  createAudience,
  approveAudience,
  deleteAudience,
  getAudienceSyncHistory,
  previewAudienceReach,
} from "@/lib/ads/facebook-audience-sync"
import type { AudienceResolutionPreview } from "@/lib/kernel/ads"
import { updateAdCampaignAction, chooseAdPayerAction, adPayerOptionsAction, adLoopItemsAction, approveAdLoopItemAction, remindAdSpendApproverAction } from "./ads-campaign-actions"
import { AdPlanPanel } from "./ad-plan-panel"
import type { AdPlan } from "@/lib/ads/ad-plan"
import type { AudienceType, SourceRule } from "@/lib/ads/facebook-audience-sync-types"
import { templateAudienceUse, type AudienceTemplate } from "@/lib/ads/fb-audience-templates"
import {
  EXCLUDED_AUDIENCE_IDS_KEY,
  INCLUDED_AUDIENCE_IDS_KEY,
  resolveExclusionSlot,
} from "@/lib/ads/audience-exclusion"
import { CtvLane, type CtvEligibleVideo, type CtvCampaignRow } from "./ctv-lane"
import { ChatgptLane, type ChatgptEligibleListing, type ChatgptCampaignRow } from "./chatgpt-lane"
import type { AdsKpiKey, AdsKpiTile, AdsWorkspaceData } from "@/lib/kernel/ads"

// ─── TYPES ────────────────────────────────────────────────────────────────────

interface AdCampaign {
  id: string
  campaign_name: string
  platform: string
  objective: string
  status: string
  daily_budget: number | null
  lifetime_budget: number | null
  /** Set when this seat may not see the money (who sees ad spend, ruling 2026-12-30): the words printed instead. */
  amount_withheld?: string
  start_date: string | null
  end_date: string | null
  targeting_config: TargetingConfig | null
  created_at: string
  marketing_campaigns?: { campaign_name: string }
  ad_creative_variations?: AdCreative[]
}

interface AdCreative {
  id: string
  variation_name: string
  headline: string
  primary_text: string
  description: string | null
  call_to_action: string | null
  media_asset_url: string | null
  destination_url: string | null
  approval_status: string
}

interface AdPerformance {
  id: string
  ad_campaign_id: string
  creative_variation_id: string | null
  impressions: number
  clicks: number
  ctr: number
  spend: number
  conversions: number
  leads: number
  cost_per_lead: number | null
  revenue_attributed: number | null
  captured_at: string
}

interface Audience {
  id: string
  audience_name: string
  audience_type: AudienceType
  status: string
  source_rule: SourceRule | null
  consent_basis: string | null
  last_synced_at: string | null
  created_at: string
  /**
   * THE SUPPRESSION-USE AUDIT (migration m538). Optional because the columns do
   * not exist until the integrator applies it — `loadAdsWorkspace` selects `*`,
   * so they simply arrive undefined until then and this surface says nothing
   * rather than saying something false.
   */
  used_as_suppression_at?: string | null
  used_as_suppression_by_campaign_id?: string | null
  audience_sync_runs?: Array<{
    id: string
    run_status: string
    records_synced: number
    records_rejected: number
    completed_at: string | null
  }>
}

interface AdsDashboardClientProps {
  userId: string
  brokerageId: string
  userRole: string
  agentName: string
  campaigns: AdCampaign[]
  /** ONE row per campaign — its newest reading (lib/kernel/ads.ts loadAdsWorkspace → newestAdReadingPerCampaign). */
  performanceData: AdPerformance[]
  /** Set when loadAdsWorkspace's bounded read was cut (lib/kernel/ads.ts performanceReadCut); its note is printed as-is. */
  performanceReadCut?: { note: string } | null
  /**
   * Which readings are CURRENT (lib/kernel/ads.ts loadAdsWorkspace readingCurrency — wave 159 round QZ, lane YE, OI-P10-7): the
   * campaigns whose newest reading is older than 48 hours at the page's clock. They keep their figures here, say "Not updated
   * since …", and are left out of the KPI totals. The client reads no clock of its own; absent, nothing is marked stale.
   */
  readingCurrency?: { asOf: string; staleAfterHours: number; staleCampaigns: Array<{ campaignId: string; capturedAt: string | null }> } | null
  /** The KPI tiles, worded on the server from the kernel's ONE summary (lib/kernel/ads.ts presentAdsKpis) — printed, never recomputed. */
  kpis?: { tiles: AdsKpiTile[]; note: string | null } | null
  /** Who paid (OI-W160-12) — lib/kernel/ads.ts loadAdsWorkspace `paidBy`; the viewer's own figures are only ever the viewer's. */
  paidBy?: AdsWorkspaceData["paidBy"] | null
  /** The "tell me the ad you want" prompt, rendered under the page title (the title comes first). */
  assistant?: ReactNode
  audiences: Audience[]
  adConnections?: Array<{ platform: string; connected: boolean; truth?: ConnectionTruth; accountId: string | null }>
  /** Campaign id → the connection truth of the account it runs on (page.tsx, lib/ads/connection-status.ts adConnectionForCampaign). */
  campaignAccountTruth?: Record<string, ConnectionTruth>
  audienceTemplates?: AudienceTemplate[]
  /** Streaming-TV lane (Vibe.co): honest connector posture + TV-eligible creative. */
  vibeConnected?: boolean
  ctvEligibleVideos?: CtvEligibleVideo[]
  /** ChatGPT Ads lane (OpenAI Ads Manager): active listings eligible to stage a campaign for. */
  chatgptEligibleListings?: ChatgptEligibleListing[]
  /** ChatGPT Ads lane: honest posture for the OpenAI Advertiser API credential. */
  openaiAdsConnected?: boolean
  /**
   * Paid-vs-organic CTR per platform, from loadAdsWorkspace. The organic side
   * comes from the brokerage's own trailing-28d social results — this is the
   * floor paid spend has to beat. `hasBaseline: false` means the brokerage has
   * no measured organic activity on that platform, which is a real answer and
   * is rendered as such rather than as a zero.
   */
  organicLift?: Array<{
    platform: string
    hasBaseline: boolean
    organicCtr: number | null
    paidCtr: number
    liftRatio: number | null
  }>
}

// ─── AUDIENCE-TEMPLATE CATEGORY STYLING ─────────────────────────────────────

const TEMPLATE_CATEGORY_META: Record<
  AudienceTemplate["category"],
  { label: string; badge: string }
> = {
  remarketing: { label: "Remarketing", badge: "bg-blue-100 text-blue-700" },
  lookalike: { label: "Lookalike", badge: "bg-purple-100 text-purple-700" },
  // `exclusion` WAS A MEMBER HERE. It is gone with the category union member it
  // rendered — SURVIVOR: `templateAudienceUse(template)`
  // (lib/ads/fb-audience-templates.ts), derived from the source rule, which is
  // what every gate reads. The red Exclusion badge below is now driven by that
  // instead, so the shelf can no longer disagree with the rule the way
  // `exclude_lifetime_customers` did.
  geo: { label: "Geo", badge: "bg-amber-100 text-amber-700" },
  lifecycle: { label: "Lifecycle / Sphere", badge: "bg-green-100 text-green-700" },
  // The owner's persona basis ("audience should be segmented on persona"). This
  // Record is EXHAUSTIVE over the category union on purpose — the lookup below is
  // unguarded (`TEMPLATE_CATEGORY_META[template.category].badge`), so a category
  // added to the union without an entry here is a runtime crash on the audience
  // shelf, not a missing badge. Keeping it exhaustive makes that a compile error.
  persona: { label: "Persona", badge: "bg-teal-100 text-teal-700" },
}

/**
 * The source rules the MANUAL create-audience dialog can build — a subset of
 * `SourceRule["type"]`, so the compiler refuses a picker option that is not a
 * real rule type. Every member here has a narrowing in
 * lib/ads/audience-source-rules.ts and a required-input control in the dialog.
 *
 * `website_visitors` and `engagement` are deliberately ABSENT: they are built on
 * the ad platform from its own pixel, this product holds no per-contact web-visit
 * record, and offering them here meant an operator could create an audience whose
 * name promised site visitors and whose contents were the entire consented CRM.
 */
type ManualSourceRuleType = Extract<
  SourceRule["type"],
  | "contact_list"
  | "investor_contacts"
  | "lifetime_customers"
  | "high_engagement_contacts"
  | "active_buyers"
  | "exclusion_active_pipeline"
>

// ─── STATUS CONFIG ────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { icon: React.ReactNode; color: string; bgColor: string }> = {
  draft: { icon: <Clock className="h-3 w-3" />, color: "text-gray-600", bgColor: "bg-gray-100" },
  pending_review: { icon: <Clock className="h-3 w-3" />, color: "text-yellow-700", bgColor: "bg-yellow-100" },
  approved: { icon: <CheckCircle className="h-3 w-3" />, color: "text-green-700", bgColor: "bg-green-100" },
  launching: { icon: <Rocket className="h-3 w-3" />, color: "text-blue-600", bgColor: "bg-blue-100" },
  active: { icon: <Play className="h-3 w-3" />, color: "text-green-700", bgColor: "bg-green-100" },
  paused: { icon: <Pause className="h-3 w-3" />, color: "text-yellow-700", bgColor: "bg-yellow-100" },
  completed: { icon: <CheckCircle className="h-3 w-3" />, color: "text-blue-600", bgColor: "bg-blue-100" },
  error: { icon: <AlertCircle className="h-3 w-3" />, color: "text-red-600", bgColor: "bg-red-100" },
  synced: { icon: <CheckCircle className="h-3 w-3" />, color: "text-green-700", bgColor: "bg-green-100" },
  running: { icon: <Loader2 className="h-3 w-3 animate-spin" />, color: "text-blue-600", bgColor: "bg-blue-100" },
  // 'live' = human-confirmed launched on the provider (CTV lane; also the
  // social publisher's post-provider-success status in launch-assembler).
  live: { icon: <Play className="h-3 w-3" />, color: "text-green-700", bgColor: "bg-green-100" },
  // The two end states ad_campaigns_status_check allows; without them an ended or failed campaign fell back to the
  // draft style and read as not started.
  ended: { icon: <CheckCircle className="h-3 w-3" />, color: "text-gray-700", bgColor: "bg-gray-100" },
  failed: { icon: <AlertCircle className="h-3 w-3" />, color: "text-red-600", bgColor: "bg-red-100" },
}

const PLATFORM_COLORS: Record<string, string> = {
  facebook: "bg-blue-100 text-blue-700",
  instagram: "bg-pink-100 text-pink-700",
  google: "bg-green-100 text-green-700",
  linkedin: "bg-blue-100 text-blue-800",
  tiktok: "bg-gray-100 text-gray-800",
  vibe_ctv: "bg-violet-100 text-violet-700",
}

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────

/**
 * Connect-ad-account card. Surfaces which ad platforms are connected and links to
 * the OAuth initiate route (the existing integrations OAuth framework). The Ads
 * Manager refuses to launch on a platform that isn't connected here.
 */
const AD_PLATFORM_META: Record<string, { label: string; provider: string }> = {
  facebook: { label: "Meta Ads (Facebook & Instagram)", provider: "meta_ads" },
  google:   { label: "Google Ads", provider: "google_ads" },
}
// Wave 157 (lane 157L — provider truth): the badge reads the ONE three-way truth (lib/connections/connection-truth.ts);
// "Connected" only for an account the provider confirmed, "Waiting for confirmation" for one saved but unconfirmed.
const KPI_ICON: Record<AdsKpiKey, typeof DollarSign> = {
  spend: DollarSign, impressions: Eye, clicks: MousePointer, ctr: BarChart3, leads: Target, cpl: DollarSign,
}

// Wave 159 round QZ (lane R4): the Connect control IS the link to the OAuth start route (Button asChild → one <a>). It was
// a <button> with no handler inside an <a>, which a keyboard user (and the capture's dead-control probe) reached as a
// button that does nothing. The label names the platform, so two "Connect" links are told apart by a screen reader.
function adAccountConnectHref(platform: string): string | null {
  const meta = AD_PLATFORM_META[platform]
  return meta ? `/api/integrations/oauth/${meta.provider}` : null
}

/** Is any ad account the provider CONFIRMED connected? (Same three-way truth the badges read.) */
function anyAdAccountConnected(connections: Array<{ platform: string; connected: boolean; truth?: ConnectionTruth }>): boolean {
  return connections.some((c) => (c.truth ?? (c.connected ? "confirmed" : "not_configured")) === "confirmed")
}

function AdAccountConnectCard({ connections }: { connections: Array<{ platform: string; connected: boolean; truth?: ConnectionTruth; accountId: string | null; accountName?: string | null }> }) {
  const all = ["facebook", "google"].map((p) => {
    const c = connections.find((x) => x.platform === p) ?? { platform: p, connected: false, accountId: null }
    const truth: ConnectionTruth = c.truth ?? (c.connected ? "confirmed" : "not_configured")
    return { ...c, connected: truth === "confirmed", truth }
  })
  return (
    <Card className="mb-6">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Ad accounts</CardTitle>
        <CardDescription>Connect Meta &amp; Google so the Ads Manager can publish, sync audiences, and pull performance. Campaigns can&apos;t launch on a disconnected platform.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {all.map((c) => {
          const meta = AD_PLATFORM_META[c.platform]
          const href = adAccountConnectHref(c.platform) as string
          return (
            // Wave 159 round QZ (lane SF): the platform name on its own line, then status and Connect on the row under it.
            // Badge, name and button side by side left the name a ~70px column at 390, so "Meta Ads (Facebook & Instagram)"
            // broke mid-word.
            <div key={c.platform} className="flex w-full min-w-0 flex-col gap-2 rounded-md border p-3 sm:w-auto sm:min-w-[280px]">
              <div className="min-w-0">
                <div className="text-sm font-medium">{meta.label}</div>
                {c.connected && c.accountId && <div className="text-[11px] text-muted-foreground truncate">{c.accountName || `Account ${c.accountId}`}</div>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge className={c.connected ? "bg-green-100 text-green-800" : c.truth === "saved_unconfirmed" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}>
                  {CONNECTION_TRUTH_LABEL[c.truth]}
                </Badge>
                <Button asChild size="sm" variant={c.connected ? "outline" : "default"}>
                  <a href={href} aria-label={`${c.connected ? "Reconnect" : "Connect"} ${meta.label}`}>{c.connected ? "Reconnect" : "Connect"}</a>
                </Button>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

/** What the watch loop proposes (better searches, resume a paused ad): read, then one press. */
function AdLoopItems({ campaignId }: { campaignId: string }) {
  const router = useRouter()
  const [items, setItems] = useState<Array<{ id: string; kind: string; text: string }>>([])
  useEffect(() => { void adLoopItemsAction(campaignId).then(setItems).catch(() => {}) }, [campaignId])
  return (
    <>
      {items.map((i) => (
        <div key={i.id} className="mb-4 rounded-lg border border-amber-300 p-3 text-sm" data-ad-loop-item>
          <p className="break-words">{i.text}</p>
          <Button className="mt-2 min-h-11" onClick={async () => {
            const r = await approveAdLoopItemAction(campaignId, i.id)
            if (!r.success) return void toast.error(r.error || "Nothing changed.")
            toast.success(i.kind === "resume" ? "Resumed" : "Searches updated")
            setItems((all) => all.filter((x) => x.id !== i.id))
            router.refresh()
          }}>{i.kind === "resume" ? "Resume the ad" : "Approve the change"}</Button>
        </div>
      ))}
    </>
  )
}

/** Who pays, and a reminder to the approver. The server refuses what this seat may not do and says why. */
function AdPayerControl({ campaignId, status }: { campaignId: string; status: string }) {
  const router = useRouter()
  const [may, setMay] = useState({ own: false, team: false })
  useEffect(() => { void adPayerOptionsAction(campaignId).then(setMay).catch(() => {}) }, [campaignId])
  const run = async (work: Promise<{ success: boolean; error?: string }>, done: string) => {
    const r = await work
    if (!r.success) return void toast.error(r.error || "Operation failed")
    toast.success(done)
    router.refresh()
  }
  return (
    <div className="flex flex-wrap gap-2">
      {may.own && <Button size="sm" variant="link" className="min-h-11 px-0" onClick={() => run(chooseAdPayerAction(campaignId, true), "Paid from your own ad account")}>Pay from my own ad account</Button>}
      {may.team && <Button size="sm" variant="link" className="min-h-11 px-0" onClick={() => run(chooseAdPayerAction(campaignId, true, "team"), "Paid from the team's ad account")}>Put on the team&apos;s account</Button>}
      {(may.own || may.team) && <Button size="sm" variant="link" className="min-h-11 px-0" onClick={() => run(chooseAdPayerAction(campaignId, false), "Paid by the default account")}>Use the default account</Button>}
      {status === "approved" && <Button size="sm" variant="link" className="min-h-11 px-0" onClick={() => run(remindAdSpendApproverAction(campaignId), "Reminder sent")}>Remind the approver</Button>}
    </div>
  )
}

export function AdsDashboardClient({
  userId,
  brokerageId,
  userRole,
  agentName,
  campaigns: initialCampaigns,
  performanceData,
  performanceReadCut = null,
  readingCurrency = null,
  audiences: initialAudiences,
  adConnections = [],
  campaignAccountTruth = {},
  audienceTemplates = [],
  vibeConnected = false,
  ctvEligibleVideos = [],
  chatgptEligibleListings = [],
  openaiAdsConnected = false,
  organicLift = [],
  kpis: kpisProp = null,
  paidBy = null,
  assistant = null,
}: AdsDashboardClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [mainTab, setMainTab] = useState("campaigns")
  const [statusFilter, setStatusFilter] = useState("all")
  const [platformFilter, setPlatformFilter] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  // Highlights the matching ad campaign row when arriving via the
  // voice/Copilot stage_ad_campaign tool's open_url (`?campaign=<uuid>`).
  // The dashboard is a list view; we light up the matching row + ensure
  // the Campaigns tab is active so the agent's new draft is impossible
  // to miss.
  const [highlightCampaignId, setHighlightCampaignId] = useState<string | null>(null)
  useEffect(() => {
    const id = searchParams?.get("campaign") ?? null
    if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      setHighlightCampaignId(id)
      setMainTab("campaigns")
      setStatusFilter("all")
    }
  }, [searchParams])

  // Campaign state — the SERVER PROP IS THE STATE. This was
  // `useState(initialCampaigns)` with no setter call anywhere and no effect
  // re-syncing the prop, so `useState` kept the mount-time array forever: every
  // mutation below calls router.refresh(), the server tree re-rendered with a
  // fresh `campaigns` prop, and this component ignored it. Approving, pausing
  // or launching a campaign left the list, the tab counts and the filter counts
  // showing pre-mutation data until a hard reload. Nothing here mutates the
  // list locally, so rendering the prop directly is the whole fix and it makes
  // router.refresh() do what it promises.
  const campaigns = initialCampaigns
  const [isCreateCampaignOpen, setIsCreateCampaignOpen] = useState(false)
  const [isGeneratingCreatives, setIsGeneratingCreatives] = useState(false)
  const [selectedCampaignForCreatives, setSelectedCampaignForCreatives] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  // Wizard state
  const [wizardStep, setWizardStep] = useState(1)
  const [newCampaign, setNewCampaign] = useState({
    campaignName: "",
    platform: "facebook" as "facebook" | "instagram" | "google" | "linkedin" | "tiktok",
    objective: "leads" as "awareness" | "traffic" | "leads" | "conversions",
    dailyBudget: "",
    lifetimeBudget: "",
    startDate: "",
    endDate: "",
    // WAVE 148 (148Z, owner ruling 1): a HOUSING ad never narrows by age — the default was 25 (a familial-status / age proxy).
    // A narrowed range typed below is refused at launch by validateAdReadiness (lib/ads/launch-assembler.ts carries it).
    ageMin: 18,
    ageMax: 65,
    locations: [{ city: "", state: "", radius_miles: 25 }],
    interests: ["real estate", "home buying"],
    incomePercentile: "any" as "top_25" | "top_50" | "any",
    homeownerStatus: "any" as "renter" | "owner" | "any",
    // ── THE TWO AUDIENCE SLOTS ────────────────────────────────────────────────
    // `custom_audience_ids` was written as `[]` by this handler for its whole
    // life and read by NOTHING (CLAUDE.md §1). Both halves are wired now: this
    // picker writes them, and lib/ads/launch-assembler.ts resolves them into the
    // Meta payload at launch.
    includedAudienceIds: [] as string[],
    // The exclusion slot the owner ruled must exist ("capability is vital to this
    // os to have not exclude"). Every id an operator puts here is gated server
    // side before the campaign is written — a protected-characteristic persona
    // audience is REFUSED, and the refusal is shown in the toast below.
    excludedAudienceIds: [] as string[],
    listingAddress: "",
    listingPrice: "",
  })

  // Audience state
  const [audiences, setAudiences] = useState(initialAudiences)
  // Wave 144 (lane 144Z): the synced audience a LOOKALIKE is modelled on (the kernel verifies it is this brokerage's own, non-lookalike).
  const [lookalikeSeedId, setLookalikeSeedId] = useState<string>("")
  const [isCreateAudienceOpen, setIsCreateAudienceOpen] = useState(false)
  const [newAudience, setNewAudience] = useState({
    audienceName: "",
    audienceType: "custom" as AudienceType,
    sourceRuleType: "contact_list" as ManualSourceRuleType,
    daysLookback: 30,
    minEngagementScore: 70,
    contactTags: "",
    consentBasis: "",
  })
  // When the agent launches the Create Audience dialog from a prebuilt
  // template, we stash the template's full SourceRule + audienceType here so
  // it flows straight to createAudience (the dialog's own source picker only
  // covers the generic source types).
  const [templateOverride, setTemplateOverride] = useState<{
    sourceRule: SourceRule
    audienceType: AudienceType
  } | null>(null)
  // Edit-before-launch (see handleSaveCampaignEdits).
  const [editingCampaign, setEditingCampaign] = useState<AdCampaign | null>(null)
  const [editCampaignForm, setEditCampaignForm] = useState({
    campaignName: "",
    dailyBudget: "",
    lifetimeBudget: "",
    startDate: "",
    endDate: "",
  })
  // Per-audience sync ledger (see loadSyncHistory).
  const [openSyncHistoryId, setOpenSyncHistoryId] = useState<string | null>(null)
  const [syncHistory, setSyncHistory] = useState<Array<{
    id: string
    run_status: string
    records_synced: number | null
    records_rejected: number | null
    error_message: string | null
    completed_at: string | null
  }> | null>(null)
  const [syncHistoryError, setSyncHistoryError] = useState<string | null>(null)

  // ── RESOLVED REACH, per audience (see handlePreviewReach) ────────────────────
  // The delivered set, shown against the promised one, BEFORE a sync leaves. This
  // is the thing whose absence let an audience named "Investors" upload the whole
  // consented contact book: the card could show a name, a status and an after-the
  // -fact "N records synced", and nothing anywhere compared N to the total.
  const [reachByAudience, setReachByAudience] = useState<
    Record<string, { loading: boolean; error?: string; resolution?: AudienceResolutionPreview }>
  >({})

  // Prediction state
  const [predictionDialogOpen, setPredictionDialogOpen] = useState(false)
  const [selectedCreative, setSelectedCreative] = useState<AdCreative | null>(null)
  const [selectedCampaign, setSelectedCampaign] = useState<AdCampaign | null>(null)
  const [currentPrediction, setCurrentPrediction] = useState<PredictionData | null>(null)
  const [isPredicting, setIsPredicting] = useState(false)

  // The KPI row prints the tiles the page worded from the kernel's one summary (lib/kernel/ads.ts presentAdsKpis) — "—"
  // when nothing has been measured yet, never a computed 0.00% / $0.00 (wave 159 round QZ, lane R4). The second in-client
  // reduce of the same rows is gone. With no tiles handed down (a caller that passed none) the row says it was not read.
  const kpis = kpisProp ?? { tiles: [] as AdsKpiTile[], note: "Ad results could not be read." }
  const accountConnected = anyAdAccountConnected(adConnections)

  // Filter campaigns
  // The tab a campaign is counted under is the badge its card shows (adCampaignFilterKey, lib/ads/ad-creator-types.ts), so the
  // filter, the tab counts and the cards agree (wave 159 round QZ, lane TF).
  const filterKeyOf = (c: AdCampaign) => adCampaignFilterKey({ status: c.status, platform: c.platform, accountTruth: campaignAccountTruth[c.id] })
  const filteredCampaigns = campaigns.filter((c) => {
    if (statusFilter !== "all" && filterKeyOf(c) !== statusFilter) return false
    if (platformFilter && c.platform !== platformFilter) return false
    if (searchQuery && !c.campaign_name.toLowerCase().includes(searchQuery.toLowerCase())) return false
    return true
  })

  // A campaign's results: its NEWEST reading — the ad platform's own last-30-days total as of that sync (wave 159 round QZ, lane
  // XG). The server already reduced performanceData to ONE row per campaign (lib/kernel/ads.ts newestAdReadingPerCampaign,
  // inside loadAdsWorkspace), so this finds that row; it never adds rows together — every row is a snapshot of the same 30
  // days, and the card and the table used to sum them (one campaign that synced 120 times read as 120 × its spend).
  const getCampaignReading = (campaignId: string): AdPerformance | null =>
    performanceData.find((p) => p.ad_campaign_id === campaignId) ?? null
  const campaignById = new Map(campaigns.map((c) => [c.id, c]))
  const readingWindowOf = (r: AdPerformance | null): string | null =>
    r ? adReadingWindowLabel({ capturedAt: r.captured_at, targetingConfig: campaignById.get(r.ad_campaign_id)?.targeting_config }) : null
  // A STALE campaign (lane YE, OI-P10-7): the server listed it in readingCurrency; its figures still show, with this line.
  const staleReadingAt = new Map((readingCurrency?.staleCampaigns ?? []).map((x) => [x.campaignId, x.capturedAt] as const))
  const staleNoticeOf = (campaign: AdCampaign): string | null =>
    staleReadingAt.has(campaign.id)
      ? adReadingStaleNotice({ status: campaign.status, capturedAt: staleReadingAt.get(campaign.id), targetingConfig: campaign.targeting_config })
      : null

  // ── MAY THIS AUDIENCE BE USED AS AN EXCLUSION? ────────────────────────────
  // THE SAME PURE GATE THE SERVER RUNS (lib/ads/audience-exclusion.ts), asked
  // here so the operator is told WHY before they save rather than after. This is
  // an EXPLANATION, never the enforcement: the server refuses again at the define
  // door and again at launch, and a client that skipped this call changes
  // nothing about whether the exclusion is allowed (CLAUDE.md §4).
  const exclusionVerdictFor = (a: Audience) =>
    resolveExclusionSlot(
      [a.id],
      [{ id: a.id, audience_name: a.audience_name, source_rule: a.source_rule }],
      newCampaign.campaignName || "this campaign",
    )

  // ─── HANDLERS ───────────────────────────────────────────────────────────────

  const handleCreateCampaign = async () => {
    setIsLoading(true)

    const targetingConfig: TargetingConfig = {
      age_min: newCampaign.ageMin,
      age_max: newCampaign.ageMax,
      locations: newCampaign.locations.filter((l) => l.city || l.state),
      interests: newCampaign.interests,
      [INCLUDED_AUDIENCE_IDS_KEY]: newCampaign.includedAudienceIds,
      // DECLARED IN THE PRODUCT, so the gate can see it. An operator who instead
      // exports an audience and pastes it into Meta's own Exclude box is doing
      // something this system cannot check — that is the gap this field closes.
      [EXCLUDED_AUDIENCE_IDS_KEY]: newCampaign.excludedAudienceIds,
      lookalike_source_audience_id: null,
      income_percentile: newCampaign.incomePercentile,
      homeowner_status: newCampaign.homeownerStatus,
    }

    const result = await createAdCampaign(userId, {
      brokerageId,
      agentUserId: userId,
      campaignName: newCampaign.campaignName,
      platform: newCampaign.platform,
      objective: newCampaign.objective,
      dailyBudget: newCampaign.dailyBudget ? parseFloat(newCampaign.dailyBudget) : undefined,
      lifetimeBudget: newCampaign.lifetimeBudget ? parseFloat(newCampaign.lifetimeBudget) : undefined,
      startDate: newCampaign.startDate || undefined,
      endDate: newCampaign.endDate || undefined,
      targetingConfig,
    })

    if (result.success) {
      // THE AUDIT REFUSAL IS SHOWN, NOT SWALLOWED. The campaign was created and
      // its exclusion list WAS gated; what failed is the m538 stamp that records
      // the suppression on the audience. "Not yet auditable" is a different
      // sentence from "not checked", and the operator gets the true one.
      if (result.suppressionAuditWarning) toast.warning(result.suppressionAuditWarning)
      setIsCreateCampaignOpen(false)
      setWizardStep(1)
      setNewCampaign({
        campaignName: "",
        platform: "facebook",
        objective: "leads",
        dailyBudget: "",
        lifetimeBudget: "",
        startDate: "",
        endDate: "",
        ageMin: 18,
        ageMax: 65,
        locations: [{ city: "", state: "", radius_miles: 25 }],
        interests: ["real estate", "home buying"],
        incomePercentile: "any",
        homeownerStatus: "any",
        includedAudienceIds: [],
        excludedAudienceIds: [],
        listingAddress: "",
        listingPrice: "",
      })
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }

    setIsLoading(false)
  }

  const handleGenerateCreatives = async (campaignId: string) => {
    setIsGeneratingCreatives(true)
    setSelectedCampaignForCreatives(campaignId)

    const result = await generateAdCreative(userId, {
      adCampaignId: campaignId,
      context: {
        brokerageId,
        agentName,
        listingAddress: newCampaign.listingAddress || undefined,
        listingPrice: newCampaign.listingPrice ? parseFloat(newCampaign.listingPrice) : undefined,
      },
    })

    if (result.success) {
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }

    setIsGeneratingCreatives(false)
    setSelectedCampaignForCreatives(null)
  }

  const handleApproveCreative = async (variationId: string) => {
    setIsLoading(true)
    const result = await approveCreativeVariation(userId, variationId, brokerageId)
    if (result.success) {
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }
    setIsLoading(false)
  }

  const handleRejectCreative = async (variationId: string) => {
    setIsLoading(true)
    const result = await rejectCreativeVariation(userId, variationId, brokerageId)
    if (result.success) {
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }
    setIsLoading(false)
  }

  const handleLaunchCampaign = async (campaignId: string) => {
    setIsLoading(true)
    const result = await launchAdCampaign(userId, campaignId, brokerageId)
    if (result.success) {
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }
    setIsLoading(false)
  }

  // ── EDIT A CAMPAIGN THAT HAS NOT LAUNCHED ───────────────────────────────────
  // Name, budget and flight dates were write-once: a campaign created with the
  // wrong daily budget could only be approved, launched, or abandoned. The
  // kernel command behind this refuses `live` and `launching` campaigns, so a
  // campaign that is already spending can never have its budget rewritten
  // underneath it — which is why the control is only drawn before launch.
  const handleSaveCampaignEdits = async () => {
    if (!editingCampaign) return
    setIsLoading(true)
    const daily = editCampaignForm.dailyBudget.trim()
    const lifetime = editCampaignForm.lifetimeBudget.trim()
    const result = await updateAdCampaignAction(editingCampaign.id, {
      campaignName: editCampaignForm.campaignName,
      ...(daily !== "" ? { dailyBudget: Number(daily) } : {}),
      ...(lifetime !== "" ? { lifetimeBudget: Number(lifetime) } : {}),
      ...(editCampaignForm.startDate ? { startDate: editCampaignForm.startDate } : {}),
      ...(editCampaignForm.endDate ? { endDate: editCampaignForm.endDate } : {}),
    })
    setIsLoading(false)
    if (result.success) {
      setEditingCampaign(null)
      router.refresh()
      toast.success("Campaign updated")
    } else {
      toast.error(result.error || "Update failed")
    }
  }

  // ── THE SYNC LEDGER, NOT JUST THE LAST GOOD RUN ─────────────────────────────
  // Business rule 2 of the ads kernel is "audience sync failures must be
  // VISIBLE". The card above shows only the most recent run and only when it
  // completed, so a failed upload — the case that matters — rendered as nothing
  // at all. This reads every run for one audience, including error_message,
  // which the workspace embed does not carry.
  const loadSyncHistory = async (audienceId: string) => {
    if (openSyncHistoryId === audienceId) {
      setOpenSyncHistoryId(null)
      return
    }
    setOpenSyncHistoryId(audienceId)
    setSyncHistory(null)
    setSyncHistoryError(null)
    const res = await getAudienceSyncHistory(userId, { brokerageId, agentId: userId, audienceId })
    if (!res.success) {
      setSyncHistoryError(res.error || "Could not load sync history")
      return
    }
    setSyncHistory(res.runs ?? [])
  }

  const handleApproveCampaign = async (campaignId: string) => {
    setIsLoading(true)
    const result = await updateCampaignStatus(userId, campaignId, brokerageId, "approved")
    if (result.success) {
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }
    setIsLoading(false)
  }

  // Audience handlers
  const handleCreateAudience = async () => {
    if (!newAudience.consentBasis.trim()) {
      toast.error("Consent basis required for legal compliance")
      return
    }

    setIsLoading(true)

    // A template-sourced audience carries its own SourceRule + type; a
    // manually-built one is assembled from the dialog's generic source picker.
    //
    // ONLY THE FILTERS THE CHOSEN RULE ACTUALLY USES ARE SENT. This used to post
    // `days_lookback` AND `contact_tags: []` on every rule regardless — an empty
    // tag array on a `contact_list` rule, which the old populate code read as
    // "no tag filter" and turned into the whole consented contact book. An
    // unused filter is not harmless when the reader treats absence as "all".
    const manualFilters: SourceRule["filters"] = {}
    if (newAudience.sourceRuleType === "contact_list") {
      manualFilters.contact_tags = newAudience.contactTags
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
    }
    if (newAudience.sourceRuleType === "active_buyers") {
      manualFilters.days_lookback = newAudience.daysLookback
    }
    if (newAudience.sourceRuleType === "high_engagement_contacts") {
      manualFilters.min_engagement_score = newAudience.minEngagementScore
    }

    const sourceRule: SourceRule = templateOverride
      ? templateOverride.sourceRule
      : { type: newAudience.sourceRuleType, filters: manualFilters }

    const result = await createAudience(userId, {
      brokerageId,
      agentId: userId,
      audienceName: newAudience.audienceName,
      audienceType: templateOverride ? templateOverride.audienceType : newAudience.audienceType,
      sourceRule,
      consentBasis: newAudience.consentBasis,
      lookalikeSeedAudienceId: (templateOverride ? templateOverride.audienceType : newAudience.audienceType) === "lookalike" ? (lookalikeSeedId || null) : null,
    })

    if (result.success) {
      setIsCreateAudienceOpen(false)
      setTemplateOverride(null)
      setLookalikeSeedId("")
      setNewAudience({
        audienceName: "",
        audienceType: "custom",
        sourceRuleType: "contact_list",
        daysLookback: 30,
        minEngagementScore: 70,
        contactTags: "",
        consentBasis: "",
      })
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }

    setIsLoading(false)
  }

  // Pre-fill the Create Audience dialog from a prebuilt template and open it.
  const handleUseTemplate = (template: AudienceTemplate) => {
    setTemplateOverride({
      sourceRule: template.sourceRule,
      audienceType: template.audienceType,
    })
    setNewAudience((prev) => ({
      ...prev,
      audienceName: template.name,
      audienceType: template.audienceType,
      consentBasis: template.consentBasis,
    }))
    setIsCreateAudienceOpen(true)
  }

  // TOMBSTONE (wave 150, lane 150QTV — owner ruling R4, 2026-11-06: "no extra final 'Sync' button"): handleSyncAudience and the
  // "Sync Now" button stood here. The upload now runs automatically on approval (lib/ads/facebook-audience-sync.ts
  // approveAudience → the kernel syncAudience) and eligibility changes / revocations re-sync through the existing unattended door
  // (app/api/cron/sync-facebook-audiences, evidence-selected by lib/ads/persona-audience.ts audiencesNeedingResync).

  // Resolve WHO this audience actually contains — without uploading anything.
  // Runs the same kernel resolution the sync runs, so what it reports is what
  // would leave; a preview that resolved differently would be worse than none.
  const handlePreviewReach = async (audienceId: string) => {
    setReachByAudience((prev) => ({ ...prev, [audienceId]: { loading: true } }))
    const result = await previewAudienceReach(userId, { brokerageId, agentId: userId, audienceId })
    setReachByAudience((prev) => ({
      ...prev,
      [audienceId]: result.success
        ? { loading: false, resolution: result.resolution }
        : { loading: false, error: result.error || "Could not resolve this audience" },
    }))
  }

  const handleApproveAudience = async (audienceId: string) => {
    setIsLoading(true)
    const result = await approveAudience(userId, audienceId, brokerageId)
    if (result.success) {
      // R4: approval uploads at once — say what the provider answered, in words.
      if (result.synced) toast.success("Approved — the audience is uploading to the ad platform now.")
      else if (result.syncError) toast.error(`Approved, but the upload did not go through yet: ${result.syncError}. It will try again on its own.`)
      router.refresh()
    } else {
      toast.error(result.error || "Operation failed")
    }
    setIsLoading(false)
  }

  // THE ONLY WAY TO RETIRE AN AUDIENCE. deleteAudience
  // (lib/ads/facebook-audience-sync.ts:295) was imported by this file and called
  // by nothing, so a mis-built audience — including one whose reach check just
  // showed it resolves to EVERY consented contact in the brokerage — could be
  // approved and synced but never withdrawn from the board. The action itself
  // refuses to remove an audience attached to a live or launching campaign and
  // soft-deletes (status → 'deleted') rather than dropping the row, so the sync
  // history stays auditable; the confirm below exists because an operator who
  // clicks this on the wrong row loses the definition from the list.
  const handleDeleteAudience = async (audienceId: string, audienceName: string) => {
    if (!window.confirm(`Retire the audience "${audienceName}"? It stops appearing on this board; its sync history is kept.`)) {
      return
    }
    setIsLoading(true)
    const result = await deleteAudience(userId, audienceId, brokerageId)
    if (result.success) {
      // Drop it locally too — `audiences` is component state seeded from the
      // server prop, so a refresh alone would leave the row on screen until the
      // server round-trip lands.
      setAudiences((prev) => prev.filter((a) => a.id !== audienceId))
      router.refresh()
    } else {
      toast.error(result.error || "Could not retire this audience")
    }
    setIsLoading(false)
  }

  // Prediction handler
  const handlePredictCreative = async (campaign: AdCampaign, creative: AdCreative) => {
    setSelectedCampaign(campaign)
    setSelectedCreative(creative)
    setPredictionDialogOpen(true)
    setIsPredicting(true)
    setCurrentPrediction(null)

    const contentText = `${creative.headline || ""}\n${creative.primary_text || ""}\n${creative.description || ""}`

    const result = await predictPerformanceAction({
      brokerageId,
      userId,
      contentType: "ad_creative",
      sourceTable: "ad_creative_variations",
      sourceId: creative.id,
      contentText,
      platform: campaign.platform,
    })

    if (result.success && result.prediction) {
      setCurrentPrediction(result.prediction)
    }
    setIsPredicting(false)
  }

  // Status tabs — one per badge a card can show, each campaign counted once, so they always sum to All (an Ended campaign had
  // no tab, and "Live" counted campaigns whose cards said "Account disconnected"). Empty tabs are left out. Wave 159 QZ, lane TF.
  const resultsScope = adResultsScopeLine({ campaigns, rows: performanceData.filter((p) => !paidBy?.excludedCampaignIds.includes(p.ad_campaign_id)), accountTruth: campaignAccountTruth, staleness: readingCurrency })

  const statusTabs = adCampaignStatusTabs(
    campaigns.map((c) => ({ status: c.status, platform: c.platform, accountTruth: campaignAccountTruth[c.id] })),
    statusFilter,
  )

  const accountMissing = !campaigns.length || campaigns.some((c) => ["facebook", "instagram", "google"].includes(c.platform)
    && !adConnections.some((x) => x.platform === (c.platform === "google" ? "google" : "facebook") && x.connected))

  return (
    <TooltipProvider>
      <div className="container mx-auto py-6 px-4 max-w-7xl">
        {/* Header — the page title comes first (wave 159 round QZ, lane R4); the assistant prompt and the account
            connections sit under it. */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-foreground">Ad campaigns</h1>
            <p className="text-muted-foreground">Plan ads, audiences and results. Nothing spends or goes live until you approve it.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => router.refresh()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
        {assistant ? <div className="mb-4">{assistant}</div> : null}
        {/* The accounts card leads only while a campaign still waits on a connection; otherwise it follows the work. */}
        {accountMissing && <AdAccountConnectCard connections={adConnections} />}

        {/* Results — the kernel's summary, worded by presentAdsKpis: "—" until an ad has produced a result. */}
        <section aria-label="Ad results" className="mb-6">
          {/* WHAT THE TILES ADD UP, AND AS OF WHEN (wave 159 round QZ, lanes XD and XG) — lib/ads/ad-creator-types.ts
              adResultsScopeLine: each campaign's last 30 days as of its own latest reading, added across the campaigns, the
              newest reading's date, and the campaigns whose account stopped syncing — the same rule and date as each card's
              notice below. When the server's bounded read was cut, its note says so (lib/kernel/ads.ts performanceReadCut). */}
          {(resultsScope || performanceReadCut) && (
            <div className="mb-3 space-y-1 text-sm text-muted-foreground" data-ads-results-scope>
              {/* The totals say how many campaigns they leave out (lane YE, OI-P10-7): a stale campaign is not in them. */}
              {resultsScope && <p>{resultsScope.totals}{resultsScope.leftOut && <> <span data-ads-left-out>{resultsScope.leftOut}</span></>}</p>}
              {resultsScope?.stale && <p className="text-amber-800">{resultsScope.stale}</p>}
              {performanceReadCut && <p data-ads-read-cut>{performanceReadCut.note}</p>}
            </div>
          )}
          {/* Compact tiles (lane XD): the Card's own py-6 + gap-6 under a pt-4 left each one number in a tall empty box. */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.tiles.map((t) => {
              const Icon = KPI_ICON[t.key]
              return (
                <Card key={t.key} className="gap-0 py-0">
                  <CardContent className="space-y-1 p-4">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="text-sm text-muted-foreground">{t.label}</span>
                    </div>
                    <div className={`text-2xl font-bold ${t.measured ? "" : "text-muted-foreground"}`}>
                      {t.value}
                      {!t.measured && <span className="sr-only"> (not measured yet)</span>}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
          {kpis.note && <p className="mt-2 text-xs text-muted-foreground">{kpis.note}</p>}
          {paidBy && !paidBy.seesBrokerageSpend && (
            <p className="mt-2 text-xs text-muted-foreground" data-ads-own-only>These totals cover only ads you paid for.</p>
          )}
          {!!paidBy?.seesBrokerageSpend && !!paidBy.excludedCampaignIds.length && (
            <p className="mt-2 text-xs text-muted-foreground" data-ads-paid-excluded>{paidBy.excludedCampaignIds.length === 1 ? "1 campaign" : `${paidBy.excludedCampaignIds.length} campaigns`} paid by an agent or a team {paidBy.excludedCampaignIds.length === 1 ? "is" : "are"} not in these totals.</p>
          )}
          {paidBy?.own && (
            <p className="mt-2 rounded-md border px-3 py-2 text-sm text-foreground" data-ads-own-paid>
              Ads you paid for (your own or your team&apos;s): ${paidBy.own.spend.toFixed(2)} spent, {paidBy.own.leads} lead{paidBy.own.leads === 1 ? "" : "s"}, {paidBy.own.cpl === null ? "cost per lead not measured yet" : `$${paidBy.own.cpl.toFixed(2)} per lead`}.
            </p>
          )}
        </section>

        {/* Main Tabs */}
        <Tabs value={mainTab} onValueChange={setMainTab}>
          {/* At 390 the tabs WRAP onto a second row (lane SF): an inner scroller hid "Audiences" and "Performance" with no
              cue that they existed. The page never scrolls sideways. */}
          <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start sm:w-auto">
            <TabsTrigger value="campaigns">
              <Megaphone className="h-4 w-4 mr-2" />
              Ad Campaigns ({campaigns.length})
            </TabsTrigger>
            <TabsTrigger value="streaming-tv">
              <Tv className="h-4 w-4 mr-2" />
              Streaming TV ({campaigns.filter((c) => c.platform === "vibe_ctv").length})
            </TabsTrigger>
            <TabsTrigger value="audiences">
              <Users className="h-4 w-4 mr-2" />
              Audiences ({audiences.length})
            </TabsTrigger>
            <TabsTrigger value="performance">
              <BarChart3 className="h-4 w-4 mr-2" />
              Performance
            </TabsTrigger>
          </TabsList>

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* CAMPAIGNS TAB */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          <TabsContent value="campaigns" className="space-y-4">
            {/* Campaign Actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Input
                  placeholder="Search campaigns..."
                  aria-label="Search campaigns"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full sm:w-64"
                />
                <Select value={platformFilter || "all"} onValueChange={(v) => setPlatformFilter(v === "all" ? null : v)}>
                  <SelectTrigger className="w-full sm:w-40" aria-label="Platform">
                    <SelectValue placeholder="All Platforms" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Platforms</SelectItem>
                    <SelectItem value="facebook">Facebook</SelectItem>
                    <SelectItem value="instagram">Instagram</SelectItem>
                    <SelectItem value="google">Google</SelectItem>
                    <SelectItem value="linkedin">LinkedIn</SelectItem>
                    <SelectItem value="tiktok">TikTok</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {/* No ad account connected → connecting is the first step (the primary buttons above); a new campaign
                  is still allowed (it is a draft, nothing spends), so it stays — as the secondary action, with the hint. */}
              <div className="flex flex-col items-start gap-1 sm:items-end">
                <Button variant={accountConnected ? "default" : "outline"} onClick={() => setIsCreateCampaignOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  New campaign
                </Button>
                {!accountConnected && <span className="text-xs text-muted-foreground">Connect an ad account first to launch one.</span>}
              </div>
            </div>

            {/* Status Tabs */}
            <Tabs value={statusFilter} onValueChange={setStatusFilter}>
              {/* An even grid on a phone (two per row) instead of a wrapping strip that left one tab alone on a second row. The
                  phone size is text-xs so "Account disconnected (3)" holds one line in its half (lane XD). */}
              <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:flex sm:w-auto sm:flex-wrap sm:justify-start">
                {statusTabs.map((t) => (
                  <TabsTrigger key={t.key} value={t.key} className="whitespace-normal text-xs sm:text-sm">{t.label} ({t.count})</TabsTrigger>
                ))}
              </TabsList>

              <TabsContent value={statusFilter} className="mt-4 space-y-4">
                {filteredCampaigns.length === 0 ? (
                  <Card>
                    <CardContent className="py-8 text-center text-muted-foreground">
                      <Megaphone className="h-12 w-12 mx-auto mb-4 opacity-30" aria-hidden />
                      {/* One start per state (lane R4): the empty workspace states the next step instead of a third
                          "create" button; a filter that matches nothing says so. */}
                      {campaigns.length === 0 ? (
                        <p className="mx-auto max-w-md">
                          No ad campaigns yet. {accountConnected ? "Describe the ad above, or start a new campaign." : "Connect Meta or Google, then describe the ad."} Nothing spends or goes live until you approve it.
                        </p>
                      ) : (
                        <p>No campaigns match this filter.</p>
                      )}
                    </CardContent>
                  </Card>
                ) : (
                  filteredCampaigns.map((campaign) => {
                    const isHighlighted = highlightCampaignId === campaign.id
                    // The campaign's newest reading (its last 30 days as of that sync) — never its readings added together.
                    const reading = getCampaignReading(campaign.id)
                    const campaignSpend = reading?.spend || 0
                    const campaignClicks = reading?.clicks || 0
                    const campaignImpressions = reading?.impressions || 0
                    const campaignCtr = campaignImpressions > 0 ? (campaignClicks / campaignImpressions) * 100 : 0
                    const readingWindow = readingWindowOf(reading)
                    const statusConfig = STATUS_CONFIG[campaign.status] || STATUS_CONFIG.draft
                    const hasApprovedCreatives = campaign.ad_creative_variations?.some(
                      (c) => c.approval_status === "approved"
                    )
                    // The latest result synced for this campaign — the "as of" of everything this card says it did.
                    const lastResultAt = reading?.captured_at ?? null
                    const accountNotice = adCampaignAccountNotice({
                      status: campaign.status, platform: campaign.platform,
                      accountTruth: campaignAccountTruth[campaign.id], lastResultAt,
                    })
                    const objectiveLabel = adObjectiveLabel(campaign.objective)
                    const staleNotice = staleNoticeOf(campaign)
                    const resultsPrivate = paidBy?.privateCampaignIds.includes(campaign.id) ?? false

                    return (
                      <Card
                        key={campaign.id}
                        ref={isHighlighted ? (el) => el?.scrollIntoView({ behavior: "smooth", block: "center" }) : undefined}
                        // gap-3 (lane TF): the Card's default gap-6 plus the header padding left a blank band under every title.
                        className={isHighlighted ? "gap-3 ring-2 ring-emerald-500 shadow-lg" : "gap-3"}
                      >
                        <CardHeader className="pb-2">
                          {/* Wave 159 round QZ (lane SF): below 640px the header STACKS — title, then badges, then a
                              wrapping action row. Side by side, the three draft actions (~330px) squeezed the title to a
                              word per line and pushed the row 270px past a 390 screen (the page scrolled to 657px). */}
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="mb-1 flex flex-wrap items-center gap-2">
                                <CardTitle className="text-lg break-words">{campaign.campaign_name}</CardTitle>
                                {accountNotice ? (
                                  <Badge className="bg-amber-100 text-amber-800">
                                    <AlertCircle className="h-3 w-3" aria-hidden />
                                    <span className="ml-1">{accountNotice.badge}</span>
                                  </Badge>
                                ) : (
                                  <Badge className={`${statusConfig.bgColor} ${statusConfig.color}`}>
                                    {statusConfig.icon}
                                    <span className="ml-1">{adStatusLabel(campaign.status)}</span>
                                  </Badge>
                                )}
                                <Badge className={PLATFORM_COLORS[campaign.platform] || "bg-gray-100 text-gray-700"}>
                                  {adPlatformLabel(campaign.platform)}
                                </Badge>
                              </div>
                              <CardDescription>
                                {objectiveLabel && <>{objectiveLabel} · </>}
                                {campaign.amount_withheld ?? `Budget: $${(campaign.daily_budget || campaign.lifetime_budget || 0).toLocaleString()}${campaign.daily_budget ? "/day" : " lifetime"}`}
                              </CardDescription>
                              {accountNotice && <p className="mt-1 text-xs text-amber-800">{accountNotice.detail}</p>}
                              {resultsPrivate && <p className="mt-1 text-xs text-muted-foreground" data-ads-results-private>Someone else paid for this ad, so its results are shown only to them and the broker.</p>}
                              {/* The notice says "reconnect the account"; the control is right here (lane XD) — the same OAuth start
                                  route the Ad accounts card links to (adAccountConnectHref), for the provider the notice names. */}
                              {accountNotice && (() => {
                                const connectPlatform = campaign.platform === "google" ? "google" : "facebook"
                                const href = adAccountConnectHref(connectPlatform)
                                const provider = connectPlatform === "google" ? "Google Ads" : "Meta"
                                return href ? (
                                  <Button asChild size="sm" variant="outline" className="mt-2 border-amber-300 text-amber-900">
                                    <a href={href} data-campaign-reconnect aria-label={`Reconnect ${provider} for ${campaign.campaign_name}`}>Reconnect {provider}</a>
                                  </Button>
                                ) : null
                              })()}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                              {campaign.platform !== "google" && campaign.status === "draft" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleGenerateCreatives(campaign.id)}
                                    disabled={isGeneratingCreatives && selectedCampaignForCreatives === campaign.id}
                                  >
                                    {isGeneratingCreatives && selectedCampaignForCreatives === campaign.id ? (
                                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                                    ) : (
                                      <Sparkles className="h-4 w-4 mr-1" />
                                    )}
                                    Generate AI Creatives
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="default"
                                    onClick={() => handleApproveCampaign(campaign.id)}
                                    disabled={isLoading || !hasApprovedCreatives}
                                    aria-describedby={!hasApprovedCreatives ? `approve-why-${campaign.id}` : undefined}
                                  >
                                    <Check className="h-4 w-4 mr-1" />
                                    Approve
                                  </Button>
                                </>
                              )}
                              {campaign.status === "approved" && (
                                <Button
                                  size="sm"
                                  variant="default"
                                  onClick={() => handleLaunchCampaign(campaign.id)}
                                  disabled={isLoading}
                                >
                                  <Rocket className="h-4 w-4 mr-1" />
                                  Launch Campaign
                                </Button>
                              )}
                              {/* Not live and not launching — the two states the
                                  kernel refuses to edit. Anything else is still
                                  a plan, and a plan can be corrected. */}
                              {campaign.status !== "live" && campaign.status !== "launching" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingCampaign(campaign)
                                    setEditCampaignForm({
                                      campaignName: campaign.campaign_name,
                                      dailyBudget: campaign.daily_budget != null ? String(campaign.daily_budget) : "",
                                      lifetimeBudget:
                                        campaign.lifetime_budget != null ? String(campaign.lifetime_budget) : "",
                                      startDate: campaign.start_date ?? "",
                                      endDate: campaign.end_date ?? "",
                                    })
                                  }}
                                  disabled={isLoading}
                                >
                                  <Pencil className="h-4 w-4 mr-1" />
                                  Edit
                                </Button>
                              )}
                            </div>
                          </div>
                          {/* Why Approve is off, in words on the screen (it was a hover-only title): a campaign is approved only once
                              one of its variations is (wave 159 round QZ, lane TF). */}
                          {campaign.platform !== "google" && campaign.status === "draft" && !hasApprovedCreatives && (
                            <p id={`approve-why-${campaign.id}`} className="mt-2 text-xs text-muted-foreground" data-approve-reason>
                              {campaign.ad_creative_variations?.length
                                ? "Approve is off until one of the variations below is approved (✓)."
                                : "Approve is off until the campaign has ad variations and one of them is approved."}
                            </p>
                          )}
                        </CardHeader>
                        <CardContent>
                          {["draft", "pending_review", "approved"].includes(campaign.status) && ["facebook", "instagram", "google"].includes(campaign.platform) && (
                            <AdPayerControl campaignId={campaign.id} status={campaign.status} />
                          )}
                          {["facebook", "instagram", "google"].includes(campaign.platform) && ["live", "paused"].includes(campaign.status) && <AdLoopItems campaignId={campaign.id} />}
                          {campaign.platform === "google" && !campaign.amount_withheld && (
                            <AdPlanPanel campaignId={campaign.id} stored={(campaign.targeting_config as { ad_plan?: AdPlan } | null)?.ad_plan ?? null} status={campaign.status} dailyBudget={campaign.daily_budget}
                              sent={["launching", "live", "ended"].includes(campaign.status) || !!(campaign.targeting_config as { external_campaign_id?: string } | null)?.external_campaign_id} />
                          )}
                          {/* Performance Summary */}
                          {reading && (
                            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" data-ad-reading-window>
                              {readingWindow && <span className="font-medium text-foreground">{readingWindow}:</span>}
                              <span>{campaign.amount_withheld ?? `${adSpendLabel(campaignSpend)} spent`}</span>
                              <span>{campaignImpressions.toLocaleString()} impressions</span>
                              <span>{campaignClicks.toLocaleString()} clicks</span>
                              <span>{campaignCtr.toFixed(2)}% CTR</span>
                              {campaign.amount_withheld && <span>{(reading.leads || 0).toLocaleString()} reported leads</span>}
                            </div>
                          )}
                          {staleNotice && <p className="-mt-2 mb-4 text-xs text-amber-800" data-ad-reading-stale>{staleNotice}</p>}

                          {/* Creative Variations */}
                          {campaign.ad_creative_variations && campaign.ad_creative_variations.length > 0 ? (
                            <div className="space-y-3">
                              <h4 className="text-sm font-medium text-muted-foreground">Creative Variations (A/B/C)</h4>
                              {/* The variations fill the card's width (auto-fit), so two of them do not leave its right third empty at
                                  1440 (wave 159 round QZ, lane TF); one per row below about 600 px. */}
                              <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
                                {campaign.ad_creative_variations.map((creative) => {
                                  const creativeStatusConfig =
                                    STATUS_CONFIG[creative.approval_status] || STATUS_CONFIG.draft

                                  return (
                                    <Card key={creative.id} className="gap-0 bg-muted/30 py-0">
                                      <CardContent className="p-3">
                                        <div className="flex items-start justify-between mb-2">
                                          <span className="text-sm font-medium line-clamp-1">
                                            {creative.variation_name || "Variation"}
                                          </span>
                                          <Badge
                                            className={`${creativeStatusConfig.bgColor} ${creativeStatusConfig.color}`}
                                          >
                                            {adStatusLabel(creative.approval_status)}
                                          </Badge>
                                        </div>
                                        {creative.headline && (
                                          <p className="text-sm font-medium mb-1">{creative.headline}</p>
                                        )}
                                        {creative.primary_text && (
                                          // The whole ad copy — the owner reads what is (or will be) running; it was cut at two lines.
                                          <p className="text-xs text-muted-foreground mb-2 whitespace-pre-line">
                                            {creative.primary_text}
                                          </p>
                                        )}
                                        {adCallToActionLabel(creative.call_to_action) && (
                                          <Badge variant="outline" className="text-xs mb-2">
                                            {adCallToActionLabel(creative.call_to_action)}
                                          </Badge>
                                        )}
                                        <div className="flex flex-wrap items-center gap-2 mt-2">
                                          {creative.approval_status === "draft" && (
                                            <>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => handleApproveCreative(creative.id)}
                                                disabled={isLoading}
                                                aria-label={`Approve ${creative.variation_name || "this variation"}`}
                                              >
                                                {/* A word beside the mark (lane XD): ✓ and ✕ alone were two unlabeled squares at 390. */}
                                                <Check className="h-4 w-4 mr-1" aria-hidden />
                                                Approve
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => handleRejectCreative(creative.id)}
                                                disabled={isLoading}
                                                aria-label={`Reject ${creative.variation_name || "this variation"}`}
                                              >
                                                <X className="h-4 w-4 mr-1" aria-hidden />
                                                Reject
                                              </Button>
                                            </>
                                          )}
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handlePredictCreative(campaign, creative)}
                                            className="ml-auto"
                                          >
                                            <TrendingUp className="h-4 w-4 mr-1" />
                                            Predict
                                          </Button>
                                        </div>
                                      </CardContent>
                                    </Card>
                                  )
                                })}
                              </div>
                            </div>
                          ) : campaign.platform === "google" ? null : (
                            <div className="text-center py-4 text-muted-foreground">
                              <Image className="h-8 w-8 mx-auto mb-2 opacity-50" />
                              <p className="text-sm">No creative variations yet</p>
                              <Button
                                variant="outline"
                                size="sm"
                                className="mt-2"
                                onClick={() => handleGenerateCreatives(campaign.id)}
                                disabled={isGeneratingCreatives}
                              >
                                <Sparkles className="h-4 w-4 mr-1" />
                                Generate AI Creatives
                              </Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    )
                  })
                )}
              </TabsContent>
            </Tabs>
          </TabsContent>

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* STREAMING TV TAB — Vibe.co CTV lane (staged launch packages) */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          <TabsContent value="streaming-tv" className="space-y-4">
            <CtvLane
              vibeConnected={vibeConnected}
              eligibleVideos={ctvEligibleVideos}
              ctvCampaigns={campaigns
                .filter((c) => c.platform === "vibe_ctv")
                .map(
                  (c): CtvCampaignRow => ({
                    id: c.id,
                    campaign_name: c.campaign_name,
                    status: c.status,
                    daily_budget: c.daily_budget,
                    targeting_config: (c.targeting_config ?? null) as unknown as Record<string, unknown> | null,
                    created_at: c.created_at,
                  }),
                )}
            />

            <ChatgptLane
              openaiAdsConnected={openaiAdsConnected}
              listings={chatgptEligibleListings}
              chatgptCampaigns={campaigns
                .filter((c) => c.platform === "chatgpt")
                .map(
                  (c): ChatgptCampaignRow => ({
                    id: c.id,
                    campaign_name: c.campaign_name,
                    status: c.status,
                    daily_budget: c.daily_budget,
                    targeting_config: (c.targeting_config ?? null) as unknown as Record<string, unknown> | null,
                    created_at: c.created_at,
                  }),
                )}
            />
          </TabsContent>

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* AUDIENCES TAB */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          <TabsContent value="audiences" className="space-y-4">
            {/* ─── PREBUILT AUDIENCE TEMPLATES GALLERY ─────────────────────── */}
            {audienceTemplates.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <LayoutTemplate className="h-5 w-5 text-muted-foreground" />
                    <CardTitle className="text-base">Prebuilt Audience Templates</CardTitle>
                  </div>
                  <CardDescription>
                    One-click, real-estate-tuned targeting recipes. Pick one to pre-fill the
                    Create Audience form with a curated source rule and consent basis.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {audienceTemplates.map((template) => {
                      const categoryMeta = TEMPLATE_CATEGORY_META[template.category]
                      // DERIVED FROM THE RULE, not from a shelf label (§6).
                      const subtracts = templateAudienceUse(template) === "exclusion"
                      return (
                        <Card key={template.id} className="flex flex-col bg-muted/30">
                          <CardContent className="flex flex-1 flex-col p-4">
                            <div className="mb-2 flex items-start justify-between gap-2">
                              <span className="text-sm font-medium leading-tight">{template.name}</span>
                              <Badge
                                className={`${subtracts ? "bg-red-100 text-red-700" : categoryMeta.badge} shrink-0`}
                                title={subtracts
                                  ? "This audience's source rule declares that it SUBTRACTS people. Put it in a campaign's Exclude list."
                                  : undefined}
                              >
                                {subtracts ? "Exclusion" : categoryMeta.label}
                              </Badge>
                            </div>
                            <p className="mb-3 text-xs text-muted-foreground line-clamp-3">
                              {template.description}
                            </p>
                            <div className="mb-3 space-y-1.5 text-[11px] text-muted-foreground">
                              <div className="flex items-center gap-1.5">
                                <Target className="h-3 w-3 shrink-0" />
                                <span className="capitalize">
                                  {template.audienceType.replace("_", " ")} &middot; {template.sourceRule.type.replace(/_/g, " ")}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Users className="h-3 w-3 shrink-0" />
                                <span>Est. reach: {template.estimatedSizeLabel}</span>
                              </div>
                            </div>
                            {template.recommendedFor.length > 0 && (
                              <div className="mb-3 flex flex-wrap gap-1">
                                {template.recommendedFor.slice(0, 3).map((rec) => (
                                  <Badge key={rec} variant="outline" className="text-[10px] font-normal">
                                    {rec}
                                  </Badge>
                                ))}
                              </div>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-auto w-full"
                              onClick={() => handleUseTemplate(template)}
                            >
                              <Plus className="mr-1 h-4 w-4" />
                              Use Template
                            </Button>
                          </CardContent>
                        </Card>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex items-center justify-between">
              <p className="text-muted-foreground">
                Custom audiences for Facebook ad targeting and retargeting
              </p>
              <Button onClick={() => setIsCreateAudienceOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Create Audience
              </Button>
            </div>

            {audiences.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                  <Users className="h-12 w-12 mx-auto mb-4 opacity-30" />
                  <p>No audiences created yet</p>
                  <Button variant="outline" className="mt-4" onClick={() => setIsCreateAudienceOpen(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    Create Your First Audience
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {audiences.map((audience) => {
                  const statusConfig = STATUS_CONFIG[audience.status] || STATUS_CONFIG.pending_review
                  const latestRun = audience.audience_sync_runs?.[0]

                  return (
                    <Card key={audience.id}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <h3 className="font-medium">{audience.audience_name}</h3>
                              <Badge className={`${statusConfig.bgColor} ${statusConfig.color}`}>
                                {statusConfig.icon}
                                <span className="ml-1 capitalize">{audience.status.replace("_", " ")}</span>
                              </Badge>
                              <Badge variant="outline" className="capitalize">
                                {audience.audience_type.replace("_", " ")}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">
                              {audience.last_synced_at
                                ? `Last synced: ${new Date(audience.last_synced_at).toLocaleDateString()}`
                                : "Never synced"}
                              {latestRun && latestRun.run_status === "completed" && (
                                <span className="ml-2">
                                  ({latestRun.records_synced} records synced)
                                </span>
                              )}
                            </p>
                            {audience.consent_basis && (
                              <p className="text-xs text-muted-foreground mt-1">
                                Consent basis: {audience.consent_basis}
                              </p>
                            )}

                            {/* ── HAS THIS AUDIENCE BEEN USED TO SUPPRESS? ──────
                                The reader for m538. Before this, an audience used
                                as a suppression list left no trace on itself: the
                                fact lived inside one campaign's targeting_config
                                jsonb and vanished with that campaign. Withholding
                                a housing ad is the regulated operation, so the
                                record has to outlive the campaign that did it. */}
                            {audience.used_as_suppression_at && (
                              <p className="text-xs text-red-700 mt-1">
                                Used as an EXCLUSION (suppression list) on{" "}
                                {new Date(audience.used_as_suppression_at).toLocaleDateString()}
                                {audience.used_as_suppression_by_campaign_id
                                  ? ""
                                  : " — by a campaign that has since been deleted"}
                              </p>
                            )}

                            {/* ── WHO THIS AUDIENCE ACTUALLY CONTAINS ──────────
                                The count AND its denominator (CLAUDE.md §2), plus
                                the rule that produced it. When the two numbers are
                                equal the audience is not a slice whatever its name
                                says, and that is stated in those words rather than
                                left for the operator to notice. */}
                            {(() => {
                              const reach = reachByAudience[audience.id]
                              if (!reach) return null
                              if (reach.loading) {
                                return (
                                  <p className="text-xs text-muted-foreground mt-2">
                                    Resolving who this audience contains…
                                  </p>
                                )
                              }
                              if (reach.error) {
                                return (
                                  <p className="text-xs text-destructive mt-2">{reach.error}</p>
                                )
                              }
                              const r = reach.resolution
                              if (!r) return null
                              if (r.refusal) {
                                return (
                                  <div className="mt-2 rounded-md border border-destructive/40 bg-destructive/5 p-2">
                                    <p className="text-xs font-medium text-destructive">
                                      This audience will NOT sync
                                    </p>
                                    <p className="text-xs text-destructive/90 mt-0.5">{r.refusal}</p>
                                  </div>
                                )
                              }
                              const everybody =
                                r.resolvedCount !== null &&
                                r.totalConsented !== null &&
                                r.totalConsented > 0 &&
                                r.resolvedCount === r.totalConsented
                              return (
                                <div
                                  className={`mt-2 rounded-md border p-2 ${
                                    everybody ? "border-amber-400 bg-amber-50" : "bg-muted/40"
                                  }`}
                                >
                                  <p className="text-xs font-medium">
                                    {r.uploadsContacts
                                      ? `Resolves to ${r.resolvedCount} of ${r.totalConsented} consented contacts`
                                      : "Uploads no contacts — platform-seeded audience"}
                                  </p>
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    Rule{r.ruleType ? ` (${r.ruleType})` : ""}: {r.ruleLabel}
                                  </p>
                                  {everybody && (
                                    <p className="text-xs text-amber-800 mt-1">
                                      That is EVERY consented contact in the brokerage — this audience is
                                      not a slice. Check the rule before syncing.
                                    </p>
                                  )}
                                </div>
                              )
                            })()}
                          </div>
                          <div className="flex items-center gap-2">
                            {audience.status === "pending_review" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleApproveAudience(audience.id)}
                                disabled={isLoading}
                              >
                                <Check className="h-4 w-4 mr-1" />
                                Approve
                              </Button>
                            )}
                            {(audience.status === "approved" || audience.status === "synced") && (
                              <span className="text-xs text-gray-700" aria-live="polite">
                                Syncs on its own — new eligible people join and anyone who opts out leaves
                              </span>
                            )}
                            {/* BEFORE the sync leaves, not after. This is an
                                egress path with no undo, so the operator gets the
                                delivered count and the rule that produced it while
                                the decision is still reversible. */}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handlePreviewReach(audience.id)}
                              disabled={reachByAudience[audience.id]?.loading}
                              title="Resolve who this audience actually contains — uploads nothing"
                            >
                              <Users className="h-4 w-4 mr-1" />
                              Check reach
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => loadSyncHistory(audience.id)}
                              title="Every sync run for this audience, including failures"
                            >
                              <Clock className="h-4 w-4 mr-1" />
                              Sync history
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              onClick={() => handleDeleteAudience(audience.id, audience.audience_name)}
                              disabled={isLoading}
                              title="Retire this audience — refused while it is attached to a live campaign"
                            >
                              <X className="h-4 w-4 mr-1" />
                              Retire
                            </Button>
                          </div>
                        </div>

                        {openSyncHistoryId === audience.id && (
                          <div className="mt-3 rounded-md border bg-muted/40 p-3">
                            {syncHistoryError && (
                              <p className="text-sm text-destructive">{syncHistoryError}</p>
                            )}
                            {!syncHistoryError && syncHistory === null && (
                              <p className="text-sm text-muted-foreground">Loading sync runs…</p>
                            )}
                            {!syncHistoryError && syncHistory?.length === 0 && (
                              <p className="text-sm text-muted-foreground">
                                This audience has never been synced.
                              </p>
                            )}
                            {!syncHistoryError && syncHistory && syncHistory.length > 0 && (
                              <ul className="space-y-2">
                                {syncHistory.map((run) => (
                                  <li key={run.id} className="text-sm">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <Badge
                                        className={
                                          run.run_status === "completed"
                                            ? "bg-green-100 text-green-700"
                                            : run.run_status === "failed"
                                              ? "bg-red-100 text-red-700"
                                              : "bg-gray-100 text-gray-700"
                                        }
                                      >
                                        {run.run_status}
                                      </Badge>
                                      <span className="text-muted-foreground">
                                        {run.completed_at
                                          ? new Date(run.completed_at).toLocaleString()
                                          : "not finished"}
                                      </span>
                                      <span className="text-muted-foreground">
                                        {run.records_synced ?? 0} synced
                                        {run.records_rejected ? ` · ${run.records_rejected} rejected` : ""}
                                      </span>
                                    </div>
                                    {/* The reason a sync failed is the whole point of
                                        keeping the ledger — it is shown, not swallowed. */}
                                    {run.error_message && (
                                      <p className="text-xs text-destructive mt-0.5">{run.error_message}</p>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </TabsContent>

          {/* ═══════════════════════════════════════════════════════════════════ */}
          {/* PERFORMANCE TAB */}
          {/* ═══════════════════════════════════════════════════════════════════ */}
          <TabsContent value="performance" className="space-y-4">
            {/* ── Paid vs. organic floor ────────────────────────────────────
                A campaign CTR on its own says nothing about whether the spend
                was worth it. This row is the brokerage's OWN trailing-28d
                organic click-through on the same platform — the result it gets
                for free — so "0.9% CTR" can be read as beating or trailing it.
                Rendered only where there is paid data to compare; a platform
                with no measured organic history says so instead of showing a
                lift computed against zero. */}
            {organicLift.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Paid vs. Organic</CardTitle>
                  <CardDescription>
                    Your paid click-through against your own organic click-through on the same
                    platform over the last 28 days
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {organicLift.map((lift) => (
                      <div key={lift.platform} className="rounded-lg border p-3">
                        <Badge
                          className={PLATFORM_COLORS[lift.platform] || "bg-gray-100 text-gray-700"}
                        >
                          {adPlatformLabel(lift.platform)}
                        </Badge>
                        <div className="mt-2 flex items-baseline gap-2">
                          <span className="text-2xl font-semibold">
                            {(lift.paidCtr * 100).toFixed(2)}%
                          </span>
                          <span className="text-xs text-muted-foreground">paid CTR</span>
                        </div>
                        {!lift.hasBaseline ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No organic posts measured on {adPlatformLabel(lift.platform)} in the last 28 days — no
                            floor to compare against yet.
                          </p>
                        ) : lift.liftRatio === null ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Organic posts were measured but recorded no clicks, so there is no rate
                            to divide by.
                          </p>
                        ) : (
                          <p
                            className={`mt-1 text-xs font-medium ${
                              lift.liftRatio >= 1 ? "text-green-700" : "text-amber-700"
                            }`}
                          >
                            {lift.liftRatio.toFixed(2)}x organic (
                            {((lift.organicCtr || 0) * 100).toFixed(2)}%)
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Campaign Performance</CardTitle>
                <CardDescription>
                  Detailed performance metrics grouped by campaign
                </CardDescription>
              </CardHeader>
              <CardContent>
                {performanceData.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <BarChart3 className="h-12 w-12 mx-auto mb-4 opacity-30" />
                    <p>No performance data available yet</p>
                    <p className="text-sm mt-2">
                      Launch a campaign to start tracking performance
                    </p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Campaign</TableHead>
                        <TableHead className="text-right">Spend</TableHead>
                        <TableHead className="text-right">Impressions</TableHead>
                        <TableHead className="text-right">Clicks</TableHead>
                        <TableHead className="text-right">CTR</TableHead>
                        <TableHead className="text-right">Leads</TableHead>
                        <TableHead className="text-right">Conversions</TableHead>
                        <TableHead className="text-right">CPL</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {campaigns.map((campaign) => {
                        // The campaign's newest reading — its last 30 days as of that sync, never its readings added together.
                        const reading = getCampaignReading(campaign.id)
                        if (!reading) return null

                        const spend = reading.spend || 0
                        const impressions = reading.impressions || 0
                        const clicks = reading.clicks || 0
                        const leads = reading.leads || 0
                        const conversions = reading.conversions || 0
                        const revenue = reading.revenue_attributed || 0
                        const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0
                        const cpl = leads > 0 ? spend / leads : 0
                        const readingWindow = readingWindowOf(reading)

                        return (
                          <TableRow key={campaign.id}>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                {campaign.campaign_name}
                                <Badge
                                  className={
                                    PLATFORM_COLORS[campaign.platform] || "bg-gray-100 text-gray-700"
                                  }
                                >
                                  {adPlatformLabel(campaign.platform)}
                                </Badge>
                              </div>
                              {readingWindow && <div className="text-xs text-muted-foreground" data-ad-reading-window>{readingWindow}</div>}
                              {staleNoticeOf(campaign) && <div className="text-xs text-amber-800" data-ad-reading-stale>{staleNoticeOf(campaign)}</div>}
                            </TableCell>
                            <TableCell className="text-right">{campaign.amount_withheld ?? adSpendLabel(spend)}</TableCell>
                            <TableCell className="text-right">{impressions.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{clicks.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{ctr.toFixed(2)}%</TableCell>
                            <TableCell className="text-right">{leads.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{conversions.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{leads > 0 && !campaign.amount_withheld ? adSpendLabel(cpl) : "—"}</TableCell>
                            <TableCell className="text-right">{campaign.amount_withheld ? "—" : `$${revenue.toLocaleString()}`}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
        {!accountMissing && <div className="mt-6"><AdAccountConnectCard connections={adConnections} /></div>}

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* CREATE CAMPAIGN WIZARD DIALOG */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        <Dialog open={isCreateCampaignOpen} onOpenChange={setIsCreateCampaignOpen}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create New Ad Campaign</DialogTitle>
              <DialogDescription>
                Step {wizardStep} of 5 - {["Platform & Objective", "Budget & Schedule", "Targeting", "Creative Context", "Review"][wizardStep - 1]}
              </DialogDescription>
            </DialogHeader>

            {/* Step Indicators */}
            <div className="flex items-center justify-between mb-6">
              {[1, 2, 3, 4, 5].map((step) => (
                <div key={step} className="flex items-center">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                      step === wizardStep
                        ? "bg-primary text-primary-foreground"
                        : step < wizardStep
                        ? "bg-green-700 text-white"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {step < wizardStep ? <Check className="h-4 w-4" /> : step}
                  </div>
                  {step < 5 && <div className="w-12 h-1 bg-muted mx-2" />}
                </div>
              ))}
            </div>

            {/* Step 1: Platform & Objective */}
            {wizardStep === 1 && (
              <div className="space-y-4">
                <div>
                  <Label>Campaign Name</Label>
                  <Input
                    value={newCampaign.campaignName}
                    onChange={(e) => setNewCampaign({ ...newCampaign, campaignName: e.target.value })}
                    placeholder="Spring Listings Campaign"
                  />
                </div>
                <div>
                  <Label>Platform</Label>
                  <Select
                    value={newCampaign.platform}
                    onValueChange={(v) => setNewCampaign({ ...newCampaign, platform: v as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="facebook">Facebook</SelectItem>
                      <SelectItem value="instagram">Instagram</SelectItem>
                      <SelectItem value="google">Google Ads</SelectItem>
                      <SelectItem value="linkedin">LinkedIn</SelectItem>
                      <SelectItem value="tiktok">TikTok</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Objective</Label>
                  <Select
                    value={newCampaign.objective}
                    onValueChange={(v) => setNewCampaign({ ...newCampaign, objective: v as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="awareness">Brand Awareness</SelectItem>
                      <SelectItem value="traffic">Website Traffic</SelectItem>
                      <SelectItem value="leads">Lead Generation</SelectItem>
                      <SelectItem value="conversions">Conversions</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* Step 2: Budget & Schedule */}
            {wizardStep === 2 && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Daily Budget ($)</Label>
                    <Input
                      type="number"
                      value={newCampaign.dailyBudget}
                      onChange={(e) => setNewCampaign({ ...newCampaign, dailyBudget: e.target.value })}
                      placeholder="50"
                    />
                  </div>
                  <div>
                    <Label>Lifetime Budget ($)</Label>
                    <Input
                      type="number"
                      value={newCampaign.lifetimeBudget}
                      onChange={(e) => setNewCampaign({ ...newCampaign, lifetimeBudget: e.target.value })}
                      placeholder="1000"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Start Date</Label>
                    <Input
                      type="date"
                      value={newCampaign.startDate}
                      onChange={(e) => setNewCampaign({ ...newCampaign, startDate: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>End Date</Label>
                    <Input
                      type="date"
                      value={newCampaign.endDate}
                      onChange={(e) => setNewCampaign({ ...newCampaign, endDate: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Targeting */}
            {wizardStep === 3 && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Age Range (Min)</Label>
                    <Input
                      type="number"
                      value={newCampaign.ageMin}
                      onChange={(e) => setNewCampaign({ ...newCampaign, ageMin: parseInt(e.target.value) || 18 })}
                      min={18}
                      max={65}
                    />
                  </div>
                  <div>
                    <Label>Age Range (Max)</Label>
                    <Input
                      type="number"
                      value={newCampaign.ageMax}
                      onChange={(e) => setNewCampaign({ ...newCampaign, ageMax: parseInt(e.target.value) || 65 })}
                      min={18}
                      max={65}
                    />
                  </div>
                </div>
                <div>
                  <Label>Homeowner Status</Label>
                  <Select
                    value={newCampaign.homeownerStatus}
                    onValueChange={(v) => setNewCampaign({ ...newCampaign, homeownerStatus: v as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Any</SelectItem>
                      <SelectItem value="owner">Homeowner</SelectItem>
                      <SelectItem value="renter">Renter</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Income Percentile</Label>
                  <Select
                    value={newCampaign.incomePercentile}
                    onValueChange={(v) => setNewCampaign({ ...newCampaign, incomePercentile: v as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Any Income</SelectItem>
                      <SelectItem value="top_50">Top 50%</SelectItem>
                      <SelectItem value="top_25">Top 25%</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {/* ── AUDIENCES: WHO THIS CAMPAIGN REACHES, AND WHO IT SUBTRACTS ──
                    The exclusion half is the owner's ruling made real ("capability
                    is vital to this os to have not exclude"): an exclusion the
                    operator intends is DECLARED here, where the fair-housing gate
                    can see and refuse it, instead of being performed in Meta's own
                    Exclude box where nothing in this product could. A
                    protected-characteristic persona audience placed here is
                    refused server-side and the reason is shown. */}
                <div className="rounded-md border p-3 space-y-3">
                  <div>
                    <Label className="text-sm">Audiences to target</Label>
                    <p className="text-[11px] text-muted-foreground">
                      Your synced custom audiences. Leave empty to target the location only.
                    </p>
                    {audiences.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        No audiences yet — build one on the Audiences tab.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1">
                        {audiences.map((a) => (
                          <label key={`inc-${a.id}`} className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={newCampaign.includedAudienceIds.includes(a.id)}
                              disabled={newCampaign.excludedAudienceIds.includes(a.id)}
                              onChange={(e) =>
                                setNewCampaign({
                                  ...newCampaign,
                                  includedAudienceIds: e.target.checked
                                    ? [...newCampaign.includedAudienceIds, a.id]
                                    : newCampaign.includedAudienceIds.filter((x) => x !== a.id),
                                })
                              }
                            />
                            <span>{a.audience_name}</span>
                            <span className="text-muted-foreground">
                              ({a.source_rule?.type?.replace(/_/g, " ") ?? "no rule"})
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <Label className="text-sm">Audiences to exclude</Label>
                    <p className="text-[11px] text-muted-foreground">
                      People in these audiences will not be shown this ad. Fair housing: an
                      audience built on a protected characteristic (senior, probate, divorce,
                      military) may be TARGETED so the wording fits their situation, and may
                      NOT be excluded — that is refused when you save.
                    </p>
                    {audiences.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        No audiences yet — build one on the Audiences tab.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1">
                        {audiences.map((a) => {
                          const verdict = exclusionVerdictFor(a)
                          return (
                            <div key={`exc-${a.id}`}>
                              <label className="flex items-center gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  checked={newCampaign.excludedAudienceIds.includes(a.id)}
                                  disabled={
                                    newCampaign.includedAudienceIds.includes(a.id) || !verdict.ok
                                  }
                                  onChange={(e) =>
                                    setNewCampaign({
                                      ...newCampaign,
                                      excludedAudienceIds: e.target.checked
                                        ? [...newCampaign.excludedAudienceIds, a.id]
                                        : newCampaign.excludedAudienceIds.filter((x) => x !== a.id),
                                    })
                                  }
                                />
                                <span className={verdict.ok ? "" : "text-muted-foreground line-through"}>
                                  {a.audience_name}
                                </span>
                                <span className="text-muted-foreground">
                                  ({a.source_rule?.type?.replace(/_/g, " ") ?? "no rule"})
                                </span>
                              </label>
                              {!verdict.ok && (
                                <p className="ml-6 text-[11px] text-red-700">
                                  Cannot be used as an exclusion — {verdict.refusal.replace(/^\[audience-exclusion\] REFUSED: /, "")}
                                </p>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <Label>Location (City, State)</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="City"
                      value={newCampaign.locations[0]?.city || ""}
                      onChange={(e) =>
                        setNewCampaign({
                          ...newCampaign,
                          locations: [{ ...newCampaign.locations[0], city: e.target.value }],
                        })
                      }
                    />
                    <Input
                      placeholder="State"
                      value={newCampaign.locations[0]?.state || ""}
                      onChange={(e) =>
                        setNewCampaign({
                          ...newCampaign,
                          locations: [{ ...newCampaign.locations[0], state: e.target.value }],
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Creative Context */}
            {wizardStep === 4 && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Provide context for AI to generate personalized ad creatives
                </p>
                <div>
                  <Label>Listing Address (optional)</Label>
                  <Input
                    value={newCampaign.listingAddress}
                    onChange={(e) => setNewCampaign({ ...newCampaign, listingAddress: e.target.value })}
                    placeholder="123 Main St, Austin, TX 78701"
                  />
                </div>
                <div>
                  <Label>Listing Price (optional)</Label>
                  <Input
                    type="number"
                    value={newCampaign.listingPrice}
                    onChange={(e) => setNewCampaign({ ...newCampaign, listingPrice: e.target.value })}
                    placeholder="450000"
                  />
                </div>
              </div>
            )}

            {/* Step 5: Review */}
            {wizardStep === 5 && (
              <div className="space-y-4">
                <div className="bg-muted p-4 rounded-lg space-y-2">
                  <p><strong>Campaign Name:</strong> {newCampaign.campaignName}</p>
                  <p><strong>Platform:</strong> {newCampaign.platform}</p>
                  <p><strong>Objective:</strong> {newCampaign.objective}</p>
                  <p>
                    <strong>Budget:</strong>{" "}
                    {newCampaign.dailyBudget ? `$${newCampaign.dailyBudget}/day` : ""}
                    {newCampaign.lifetimeBudget ? ` $${newCampaign.lifetimeBudget} lifetime` : ""}
                  </p>
                  <p><strong>Age Range:</strong> {newCampaign.ageMin} - {newCampaign.ageMax}</p>
                  <p><strong>Homeowner Status:</strong> {newCampaign.homeownerStatus}</p>
                </div>
              </div>
            )}

            <DialogFooter className="flex justify-between">
              <Button
                variant="outline"
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                disabled={wizardStep === 1}
              >
                Back
              </Button>
              {wizardStep < 5 ? (
                <Button
                  onClick={() => setWizardStep((s) => s + 1)}
                  disabled={wizardStep === 1 && !newCampaign.campaignName}
                >
                  Next
                </Button>
              ) : (
                <Button onClick={handleCreateCampaign} disabled={isLoading}>
                  {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Create Campaign
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* CREATE AUDIENCE DIALOG */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        <Dialog
          open={isCreateAudienceOpen}
          onOpenChange={(open) => {
            setIsCreateAudienceOpen(open)
            if (!open) setTemplateOverride(null)
          }}
        >
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Create Custom Audience</DialogTitle>
              <DialogDescription>
                {templateOverride
                  ? "Prefilled from a prebuilt template. Review the consent basis, then create."
                  : "Create a Facebook custom audience for ad targeting"}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div>
                <Label>Audience Name</Label>
                <Input
                  value={newAudience.audienceName}
                  onChange={(e) => setNewAudience({ ...newAudience, audienceName: e.target.value })}
                  placeholder="High-Intent Buyers"
                />
              </div>

              {templateOverride ? (
                <div className="rounded-md border bg-muted/40 p-3">
                  <Label className="text-xs text-muted-foreground">Source (from template)</Label>
                  <p className="mt-1 text-sm font-medium capitalize">
                    {templateOverride.audienceType.replace("_", " ")} &middot;{" "}
                    {templateOverride.sourceRule.type.replace(/_/g, " ")}
                  </p>
                </div>
              ) : (
                <>
                  {/* ── THE PICKER NOW OFFERS ONLY RULES THAT RESOLVE ──────────
                      It used to offer three: "Contact List", "Website Visitors"
                      and "Engaged Contacts". The last two were NAMES ONLY — no
                      branch in syncAudience narrowed for them, so either one
                      uploaded every consented contact in the brokerage to
                      Meta/Google under a name promising site visitors. They are
                      built on the ad platform from its own pixel and cannot be
                      reproduced from this CRM, so they are gone from here and the
                      note below says where they live instead. Everything offered
                      now has a real narrowing in lib/ads/audience-source-rules.ts,
                      and each one's required input is rendered beneath it. */}
                  <div>
                    <Label>Source</Label>
                    <Select
                      value={newAudience.sourceRuleType}
                      onValueChange={(v) =>
                        setNewAudience({ ...newAudience, sourceRuleType: v as ManualSourceRuleType })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="contact_list">Contact List — by tag</SelectItem>
                        <SelectItem value="investor_contacts">Investors</SelectItem>
                        <SelectItem value="lifetime_customers">Past clients (lifetime)</SelectItem>
                        <SelectItem value="high_engagement_contacts">High-engagement contacts</SelectItem>
                        <SelectItem value="active_buyers">Active buyers</SelectItem>
                        <SelectItem value="exclusion_active_pipeline">Active pipeline (use as EXCLUSION)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground mt-1">
                      Website-visitor and page-engagement audiences are built in Meta or Google Ads from
                      their own pixel — this product holds no per-contact web-visit record, so it cannot
                      reproduce them here.
                    </p>
                  </div>

                  {newAudience.sourceRuleType === "active_buyers" && (
                    <div>
                      <Label>Days Lookback (required — “active” is a recency claim)</Label>
                      <Input
                        type="number"
                        value={newAudience.daysLookback}
                        onChange={(e) => setNewAudience({ ...newAudience, daysLookback: parseInt(e.target.value) || 30 })}
                        min={1}
                        max={180}
                      />
                    </div>
                  )}

                  {newAudience.sourceRuleType === "high_engagement_contacts" && (
                    <div>
                      <Label>Minimum engagement score (required, above 0)</Label>
                      <Input
                        type="number"
                        value={newAudience.minEngagementScore}
                        onChange={(e) =>
                          setNewAudience({ ...newAudience, minEngagementScore: parseInt(e.target.value) || 0 })
                        }
                        min={1}
                        max={100}
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        engagement_score defaults to 0, so a threshold of 0 would match every contact
                        while still calling itself “high engagement”.
                      </p>
                    </div>
                  )}

                  {newAudience.sourceRuleType === "contact_list" && (
                    <div>
                      <Label>Contact Tags (comma-separated, REQUIRED)</Label>
                      <Input
                        value={newAudience.contactTags}
                        onChange={(e) => setNewAudience({ ...newAudience, contactTags: e.target.value })}
                        placeholder="buyer, hot-lead"
                      />
                      <p className="text-xs text-muted-foreground mt-1">
                        An empty tag list is not “every tag” — it is no basis at all, and it would upload
                        every consented contact in the brokerage.
                      </p>
                    </div>
                  )}
                </>
              )}

              <div>
                <div className="flex items-center gap-2">
                  <Label>Consent Basis (REQUIRED)</Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs">
                      <p>
                        Required for legal compliance. Example: GDPR Article 6(a) — explicit consent,
                        or CCPA — opt-in consent collected at signup
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Textarea
                  value={newAudience.consentBasis}
                  onChange={(e) => setNewAudience({ ...newAudience, consentBasis: e.target.value })}
                  placeholder="GDPR Article 6(a) — explicit consent collected at property inquiry form submission"
                  className="mt-1"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  This field is legally required. Audiences cannot be created without a valid consent basis.
                </p>
              </div>
              {(templateOverride ? templateOverride.audienceType : newAudience.audienceType) === "lookalike" && (
                <div>
                  <Label>Seed audience</Label>
                  <Select value={lookalikeSeedId} onValueChange={setLookalikeSeedId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose the audience to model" />
                    </SelectTrigger>
                    <SelectContent>
                      {audiences.filter((a) => a.audience_type !== "lookalike").map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.audience_name}{a.last_synced_at ? "" : " (not synced yet)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground mt-1">
                    A lookalike is built by the ad platform from one of your own synced customer-list audiences. Sync the seed
                    first — a seed that has not synced yet is refused at sync, never guessed.
                  </p>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsCreateAudienceOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleCreateAudience}
                disabled={isLoading || !newAudience.audienceName || !newAudience.consentBasis}
              >
                {isLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Create Audience
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* PREDICTION DIALOG */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        <Dialog open={predictionDialogOpen} onOpenChange={setPredictionDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Ad Creative Performance Prediction</DialogTitle>
              <DialogDescription>
                AI-powered analysis of your ad creative&apos;s potential performance
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              {selectedCreative && selectedCampaign && (
                <div className="mb-4 p-3 bg-muted rounded-lg">
                  <div className="flex items-center gap-2 mb-2">
                    <Badge className={PLATFORM_COLORS[selectedCampaign.platform] || "bg-gray-100"}>
                      {selectedCampaign.platform}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {selectedCreative.approval_status}
                    </Badge>
                  </div>
                  {selectedCreative.headline && (
                    <p className="font-medium text-sm">{selectedCreative.headline}</p>
                  )}
                  {selectedCreative.primary_text && (
                    <p className="text-sm text-muted-foreground line-clamp-2 mt-1">
                      {selectedCreative.primary_text}
                    </p>
                  )}
                </div>
              )}
              <PredictionWidget
                prediction={currentPrediction}
                isLoading={isPredicting}
                onPredict={() =>
                  selectedCampaign &&
                  selectedCreative &&
                  handlePredictCreative(selectedCampaign, selectedCreative)
                }
                showPredictButton={!!currentPrediction}
              />
            </div>
          </DialogContent>
        </Dialog>

        {/* ── EDIT CAMPAIGN (pre-launch only) ───────────────────────────────── */}
        <Dialog open={!!editingCampaign} onOpenChange={(open) => !open && setEditingCampaign(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit campaign</DialogTitle>
              <DialogDescription>
                Name, budget and flight dates. A campaign that is live or launching cannot be edited —
                its spend is already committed.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Campaign name</Label>
                <Input
                  value={editCampaignForm.campaignName}
                  onChange={(e) =>
                    setEditCampaignForm((prev) => ({ ...prev, campaignName: e.target.value }))
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Daily budget ($)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={editCampaignForm.dailyBudget}
                    onChange={(e) =>
                      setEditCampaignForm((prev) => ({ ...prev, dailyBudget: e.target.value }))
                    }
                    placeholder="Leave blank to keep as is"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Lifetime budget ($)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={editCampaignForm.lifetimeBudget}
                    onChange={(e) =>
                      setEditCampaignForm((prev) => ({ ...prev, lifetimeBudget: e.target.value }))
                    }
                    placeholder="Leave blank to keep as is"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Start date</Label>
                  <Input
                    type="date"
                    value={editCampaignForm.startDate}
                    onChange={(e) =>
                      setEditCampaignForm((prev) => ({ ...prev, startDate: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>End date</Label>
                  <Input
                    type="date"
                    value={editCampaignForm.endDate}
                    onChange={(e) =>
                      setEditCampaignForm((prev) => ({ ...prev, endDate: e.target.value }))
                    }
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingCampaign(null)} disabled={isLoading}>
                Cancel
              </Button>
              <Button onClick={handleSaveCampaignEdits} disabled={isLoading}>
                {isLoading && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
                Save changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  )
}
