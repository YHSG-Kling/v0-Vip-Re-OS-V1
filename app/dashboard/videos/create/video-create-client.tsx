"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { useRouter } from "next/navigation"
import { StagedDraftBanner } from "@/app/components/shared/staged-draft-banner"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Video,
  Home,
  User,
  TrendingUp,
  Users,
  FileText,
  Sparkles,
  Wand2,
  Loader2,
  ArrowLeft,
  ArrowRight,
  Check,
  RefreshCw,
  Save,
  AlertTriangle,
  CheckCircle2,
  Shield,
  Mic,
  Palette,
  Monitor,
  Smartphone,
  Square,
  Upload,
  Camera,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth/useAuth"
import { createClient } from "@/lib/supabase/client"
import {
  VideoBusinessPurposePicker,
  VideoContextPicker,
  RepurposeDestinationsCard,
  ListingVideoModeCard,
  SellerUpdateVideoModeCard,
} from "../components/business-context"
import type { VideoPurpose, RepurposeDestination, ListingVideoMode, SellerUpdateMode } from "../components/business-context"
import { generateVideoScript } from "@/app/actions/video/generate-script"
import { improveScript, type ScriptImprovement } from "@/app/actions/video/create-video-project"
import { saveVideoScript, getAgentVideoProfile } from "@/app/actions/video-generation"
import { savePrivateScript, generateScriptContent } from "@/app/actions/workflows"
import { getVoiceOptionsForGeneration } from "@/app/actions/video-voice"
import type { GenerationVoiceOption } from "@/app/actions/video-voice.types"
import { toLibraryScriptType } from "@/app/types/video-generation"
import { BrollPicker } from "../components/BrollPicker"
import { listImageLibraryAction, type LibraryAssetRow } from "@/app/actions/marketing/image-library"
import { TeammateExplainerCard } from "./teammate-explainer-card"
import { DescribeVideoCard } from "./describe-video-card"
import { bestEffort } from "@/lib/db/best-effort"

// ─── CONSTANTS ────────────────────────────────────────────────────────────────

/** ai_video_projects.video_type — exactly the column's CHECK. */
const VIDEO_TYPES = [
  { value: "listing_tour",         label: "Listing Tour" },
  { value: "listing_promo",        label: "Listing Promo" },
  { value: "just_listed",          label: "Just Listed" },
  { value: "coming_soon",          label: "Coming Soon" },
  { value: "just_sold",            label: "Just Sold" },
  { value: "open_house_promo",     label: "Open House Promo" },
  { value: "market_update",        label: "Market Update" },
  { value: "agent_intro",          label: "Agent Intro" },
  { value: "education",            label: "Education" },
  { value: "avatar_explainer",     label: "Avatar Explainer" },
  { value: "social_reel",          label: "Social Reel" },
  { value: "testimonial",          label: "Testimonial" },
  { value: "welcome",              label: "Welcome" },
  { value: "pre_appointment",      label: "Pre-Appointment" },
  { value: "presentation_chapter", label: "Presentation Chapter" },
  // TOMBSTONE (orphan doctrine §1.3) — REMOVED from this menu: "memory_video".
  //
  // This wizard's whole job is to have a MODEL write the script: the chosen
  // video type is handed straight to generateVideoScript (app/actions/video/
  // generate-script.ts) below. The owner's ruling makes that the one thing a
  // memory video may never be — "a seller dictated video going over the history
  // of the house so the family has it". A model that writes a family's history
  // is inventing it, and offering the option here is what would let that happen
  // by accident.
  //
  // WHERE THE FUNCTIONALITY WENT (it is BUILT, not dropped):
  //   · lib/video/memory-video-gate.ts     — eligibility (>20 years in the home)
  //                                          + the seller-dictated boundary and
  //                                          the pure assembler of the seller's
  //                                          own captured words.
  //   · lib/video/memory-video.ts          — the offer and the capture rail.
  //   · app/actions/video/memory-video.ts  — the agent-facing surface.
  // 'home_anniversary' is deliberately absent too: that value is stamped by
  // lib/video/intro-video-reactor.ts and the Director, never chosen by hand.
] as const

const SCRIPT_TYPES = [
  {
    id: "property_tour",
    label: "Property Tour",
    icon: Home,
    description: "Showcase a listing with engaging narration",
    requiresListing: true,
  },
  {
    id: "buyer_education",
    label: "Buyer Education",
    icon: Users,
    description: "Educational content for home buyers",
    requiresListing: false,
  },
  {
    id: "market_update",
    label: "Market Update",
    icon: TrendingUp,
    description: "Local market analysis and trends",
    requiresListing: false,
  },
  {
    id: "agent_intro",
    label: "Agent Introduction",
    icon: User,
    description: "Personal brand introduction video",
    requiresListing: false,
  },
  {
    id: "listing_presentation",
    label: "Listing Presentation",
    icon: FileText,
    description: "Seller presentation for listing appointments",
    requiresListing: true,
  },
]

const QUALITY_PRESETS = [
  { id: "720p", label: "720p HD", description: "Good quality, faster render" },
  { id: "1080p", label: "1080p Full HD", description: "Recommended for most uses" },
  { id: "4k", label: "4K Ultra HD", description: "Highest quality, slower render" },
]

const OUTPUT_ORIENTATIONS = [
  { id: "landscape", label: "Landscape", icon: Monitor, aspect: "16:9", description: "YouTube, Website" },
  { id: "portrait", label: "Portrait", icon: Smartphone, aspect: "9:16", description: "TikTok, Reels, Stories" },
  { id: "square", label: "Square", icon: Square, aspect: "1:1", description: "Instagram, Facebook" },
]

const BACKGROUND_STYLES = [
  { id: "white", label: "Clean White", color: "#ffffff", previewStyle: { backgroundColor: "#ffffff" } },
  { id: "light_gray", label: "Light Gray", color: "#f5f5f5", previewStyle: { backgroundColor: "#f5f5f5" } },
  { id: "dark", label: "Dark", color: "#1a1a1a", previewStyle: { backgroundColor: "#1a1a1a" } },
  {
    id: "gradient_blue",
    label: "Blue Gradient",
    color: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
    previewStyle: { background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)" },
  },
  {
    id: "office",
    label: "Office Background",
    color: "office",
    previewStyle: { background: "linear-gradient(135deg, #8B7355 0%, #A0956B 40%, #C4B48A 100%)" },
  },
  {
    id: "modern",
    label: "Modern Interior",
    color: "modern",
    previewStyle: { background: "linear-gradient(135deg, #e8e0d5 0%, #d4c5b0 50%, #b8a898 100%)" },
  },
  {
    id: "custom",
    label: "Custom Upload",
    color: "#e8f4fd",
    previewStyle: { background: "repeating-conic-gradient(#e8f4fd 0% 25%, #c7e1f5 0% 50%) 0 0 / 10px 10px" },
  },
]

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function VideoCreatePage() {
  const router = useRouter()
  const { user, userContext } = useAuth()
  // useAuth does not return a `brokerage` object — derive it from userContext
  const brokerage = userContext?.brokerageId ? { id: userContext.brokerageId } : null
  const supabase = createClient()

  // Wizard state
  const [currentStep, setCurrentStep] = useState(0) // Start at step 0 (business context)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Business context state (Step 0)
  const [selectedPurpose, setSelectedPurpose] = useState<VideoPurpose | null>(null)
  // ONE start on step 1 (wave 159 round QZ, lane R4): the purpose tiles, plus two more tiles in the same grid — "Describe
  // your own video" and "Teammate explainer". Each of those is a whole flow of its own (it plans, checks and sends for
  // approval itself), so picking one shows its card in place of the steps below; picking a purpose goes back to the steps.
  const [startWith, setStartWith] = useState<"purpose" | "describe" | "teammate">("purpose")
  const [selectedContextId, setSelectedContextId] = useState<string>("")
  const [selectedContextType, setSelectedContextType] = useState<"listing" | "contact" | "homeowner" | "market" | "none">("none")
  const [selectedContextData, setSelectedContextData] = useState<any>(null)
  const [repurposeDestinations, setRepurposeDestinations] = useState<RepurposeDestination[]>([])
  const [listingVideoMode, setListingVideoMode] = useState<ListingVideoMode | null>(null)
  const [sellerUpdateMode, setSellerUpdateMode] = useState<SellerUpdateMode | null>(null)

  // Step 1: Script Selection
  const [scriptSource, setScriptSource] = useState<"library" | "custom">("library")
  const [selectedScript, setSelectedScript] = useState<string>("")
  const [customScript, setCustomScript] = useState<string>("")
  const [scriptTitle, setScriptTitle] = useState<string>("")

  // AI Script generation (Step 1 custom tab)
  const [aiScriptDescription, setAiScriptDescription] = useState<string>("")
  // ai_video_projects.video_type and video_scripts_library.script_type are TWO
  // DIFFERENT vocabularies, and the library branch used to pipe one straight
  // into the other — wrong for three of its five values. "custom" and "tips"
  // were offered here too and the column accepts neither, so the form's own
  // DEFAULT ("custom") made every AI-script video fail to insert.
  const SCRIPT_TYPE_TO_VIDEO_TYPE: Record<string, string> = {
    property_tour:        "listing_tour",
    buyer_education:      "education",
    market_update:        "market_update",
    agent_intro:          "agent_intro",
    listing_presentation: "presentation_chapter",
  }
  const toVideoType = (v: string | null | undefined): string =>
    (v && SCRIPT_TYPE_TO_VIDEO_TYPE[v]) || (v && VIDEO_TYPES.some((t) => t.value === v) ? v : "listing_tour")

  const [aiScriptVideoType, setAiScriptVideoType] = useState<string>("listing_tour")
  const [aiScriptTone, setAiScriptTone] = useState<"professional" | "friendly" | "luxury" | "educational">("professional")
  const [aiScriptDuration, setAiScriptDuration] = useState<number>(60)
  const [isAiGenerating, setIsAiGenerating] = useState(false)
  const [aiScriptError, setAiScriptError] = useState<string | null>(null)
  // Advisory compliance notes from the post-generation gate. The action has
  // always returned these; nothing displayed them, so a script that tripped
  // brand voice or Fair Housing reached the render with no warning at all.
  const [scriptComplianceWarnings, setScriptComplianceWarnings] = useState<string[]>([])

  // "Save to library" — the library's empty state sends the agent here to
  // "create your first AI-generated script", but nothing on this page ever wrote
  // one back to video_scripts_library.
  const [isSavingScript, setIsSavingScript] = useState(false)
  const [saveScriptMessage, setSaveScriptMessage] = useState<string | null>(null)
  const [saveScriptError, setSaveScriptError] = useState<string | null>(null)

  // "Save as my private script" — the OTHER save door (#186, m429): the agent's
  // own `public.scripts` row, visibility 'private'. No approval queue — it is
  // immediately selectable in the Library tab's saved-scripts picker above, and
  // lib/video/viral-script-share.ts shares it to the whole brokerage only if a
  // video rendered from it goes viral.
  const [isSavingPrivate, setIsSavingPrivate] = useState(false)
  const [savePrivateMessage, setSavePrivateMessage] = useState<string | null>(null)
  const [savePrivateError, setSavePrivateError] = useState<string | null>(null)

  // "Generate new private script" — the generate-and-store composite of the
  // same m429 private lane (app/actions/workflows.ts:generateScriptContent).
  // Unlike the wizard's Generate Script above (generateVideoScript — text only,
  // stored only when the agent presses a save door), this one writes AND stores
  // in one step through the same fused compliance gate + `scripts` INSERT
  // (gateAndStorePrivateScript), so the result lands in the saved-scripts
  // picker immediately.
  const [isGeneratingPrivate, setIsGeneratingPrivate] = useState(false)
  const [generatePrivateMessage, setGeneratePrivateMessage] = useState<string | null>(null)
  const [generatePrivateError, setGeneratePrivateError] = useState<string | null>(null)

  // "Improve this script" — rewrites the script already in the box. The wizard
  // could only ever generate a script FROM SCRATCH; there was no way to nudge
  // one that was nearly right, so agents regenerated and lost their edits.
  const [improvingAs, setImprovingAs] = useState<ScriptImprovement | null>(null)
  const [improveError, setImproveError] = useState<string | null>(null)
  // Keeps the previous draft so an unwanted rewrite is one click away from
  // being undone — the rewrite replaces the textarea in place.
  const [scriptBeforeImprove, setScriptBeforeImprove] = useState<string | null>(null)

  // Step 2: Avatar & Voice
  // TOMBSTONE (orphan doctrine §1.3) — `selectedAvatar` / `setSelectedAvatar`
  // stood here and were never set and never read: one occurrence each in the
  // whole file. SURVIVOR: `selectedDidAssetId` (video-create-client.tsx:302) is
  // what the avatar picker that actually runs writes and reads — the picker
  // itself is the "Ready library avatars" grid at video-create-client.tsx:1671,
  // which maps over `readyAssets`. Nothing merged: the deleted pair carried no
  // value the D-ID asset-row selection does not.
  //
  // TOMBSTONE (orphan doctrine §1.3, unread-state-census) — `selectedVoice` /
  // setSelectedVoice stood here too, read nowhere. Its one writer
  // (agentSettings.voiceId, below) directly contradicted the documented
  // decision on the real picker's own default-selection comment a few lines
  // down ("No clone yet -> left unset so the assistant-voice picker below is
  // a real choice rather than a silent substitution of someone else's
  // voice"). SURVIVOR: `selectedElevenLabsVoiceId` (this file) is the value
  // every generation call actually sends (elevenlabs_voice_id).
  // D-ID-specific selections
  const [selectedElevenLabsVoiceId, setSelectedElevenLabsVoiceId] = useState<string | null>(null)
  const [selectedDIDAvatarSource, setSelectedDIDAvatarSource] = useState<"photo" | "video" | null>(null)
  // D-ID avatar library (agent_avatar_assets rows) — "photo" fallback is not an asset row
  const [didAvatarAssets, setDidAvatarAssets] = useState<Array<{
    id: string
    label: string
    source_type: "photo" | "video"
    did_avatar_id: string | null
    status: string
    thumbnail_url: string | null
    is_default: boolean
  }>>([])
  // Which asset row (or "photo" for the legacy photo fallback) the agent selected
  const [selectedDidAssetId, setSelectedDidAssetId] = useState<string | "photo" | null>(null)
  // (the inline "add avatar" state went with the uploader — avatars are
  //  created in Twin Studio, and this step only picks one)

  // Step 3: Style & Output
  const [backgroundStyle, setBackgroundStyle] = useState<string>("white")
  const [qualityPreset, setQualityPreset] = useState<string>("1080p")
  const [outputOrientation, setOutputOrientation] = useState<string>("landscape")
  // Cinematic touches — brokerage-curated bookend clips + b-roll the agent
  // picks from a card grid. Post-render compositing in poll-did-videos cron.
  const [brollSelection, setBrollSelection] = useState<{
    introVideoUrl: string | null
    outroVideoUrl: string | null
    bRollUrls:     string[]
  }>({ introVideoUrl: null, outroVideoUrl: null, bRollUrls: [] })
  const [brandingPresetId, setBrandingPresetId] = useState<string>("")

  // Step 3: Shared image library backgrounds (platform-curated marketing_assets
  // + this tenant's saved images). Selecting one sets backgroundStyle="library"
  // + libraryBgUrl. Merged here 2026-09-01 from the deleted BackgroundPicker
  // (see tombstone at the Background Style section below).
  const [bgLibrary, setBgLibrary] = useState<LibraryAssetRow[] | null>(null)
  const [libraryBgUrl, setLibraryBgUrl] = useState<string>("")
  useEffect(() => {
    listImageLibraryAction().then((r) => setBgLibrary(r.ok ? r.assets : []))
  }, [])

  // Step 3: Custom background upload / webcam capture
  const [customBgUrl, setCustomBgUrl] = useState<string>("")
  const [isUploadingBg, setIsUploadingBg] = useState(false)
  const [showWebcamCapture, setShowWebcamCapture] = useState(false)
  const [webcamStream, setWebcamStream] = useState<MediaStream | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const bgFileInputRef = useRef<HTMLInputElement>(null)

  // Platform provider (loaded once from global_settings)
  const [platformProvider, setPlatformProvider] = useState<"did">("did")
  // "Voiceover slideshow (no avatar)" — the cheapest listing video: ElevenLabs
  // narration over the listing's own photos, no D-ID avatar spend at all. Only
  // offered when a listing is the video's context (the composition needs the
  // listing's photos + address). POSTs to /api/videos/listing-voiceover instead
  // of /api/did/generate-video — see handleGenerateVideo below.
  const [useVoiceoverSlideshow, setUseVoiceoverSlideshow] = useState(false)
  const [agentDIDProfile, setAgentDIDProfile] = useState<{
    elevenlabs_voice_id: string | null
    did_photo_url: string | null
    did_video_url: string | null
  } | null>(null)

  // Data from DB
  const [scripts, setScripts] = useState<any[]>([])
  // TOMBSTONE (orphan doctrine §1.3) — `avatars` / `setAvatars` stood here,
  // never filled and never rendered (one occurrence each in the file). SURVIVOR:
  // `didAvatarAssets` (loaded from agent_avatar_assets) and the `readyAssets`
  // slice of it the picker renders at video-create-client.tsx:1671; selection
  // lands in `selectedDidAssetId` (video-create-client.tsx:302). Nothing merged
  // — this list was never populated, so it held nothing to carry over.
  // Every voice the agent can present with — their own clones AND the curated
  // ElevenLabs assistant voices. Both are real ElevenLabs voice ids down the
  // same TTS path, so having no clone yet is not a reason to be locked out.
  const [voiceOptions, setVoiceOptions] = useState<{
    standardVoices: GenerationVoiceOption[]
    voiceClones: GenerationVoiceOption[]
    defaultVoiceClone: GenerationVoiceOption | null
  }>({ standardVoices: [], voiceClones: [], defaultVoiceClone: null })
  const [brandingPresets, setBrandingPresets] = useState<any[]>([])
  const [connectedPlatforms, setConnectedPlatforms] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  // Resolved agents.id (FK) — distinct from auth users.id
  const [resolvedAgentId, setResolvedAgentId] = useState<string | null>(null)

  // Word count helpers
  const activeScript = scriptSource === "library" 
    ? scripts.find(s => s.id === selectedScript)?.script_content || ""
    : customScript
  const wordCount = activeScript.split(/\s+/).filter(Boolean).length
  const estimatedDuration = Math.ceil(wordCount / 2.5)

  // ─── Load Data ──────────────────────────────────────────────────────────────

  useEffect(() => {
    async function loadData() {
      // The whole wizard is gated on `loading` (initialised true). If we return
      // here WITHOUT clearing it, the page hangs on the spinner forever — which is
      // exactly what happened when brokerage.id hadn't resolved yet or the account
      // was brokerage-less ("New Video → infinite spinner" from the walkthrough).
      // Clear the gate on every early exit; the effect re-runs (dep: brokerage?.id)
      // and loads the real data once the brokerage resolves.
      if (!brokerage?.id) {
        setLoading(false)
        return
      }

      try {
        // Platform video engine is D-ID + ElevenLabs ONLY (HeyGen removed).
        // platformProvider is pinned to "did" — the only avatar engine.
        setPlatformProvider("did")

        // Load approved scripts from library
        const { data: scriptsData } = await supabase
          .from("video_scripts_library")
          .select("id, title, script_content, script_type, approval_status, duration_target_seconds")
          .eq("brokerage_id", brokerage.id)
          .eq("is_active", true)
          .eq("approval_status", "approved")
          .order("created_at", { ascending: false })
          .limit(50)

        // ALSO the agent's SAVED scripts (#186). The owner ruled agent-authored
        // scripts save to `scripts` — but this picker only read the curated
        // video_scripts_library, so nothing an agent saved was ever renderable.
        // RLS scopes this read (own + brokerage-shared + platform catalogue);
        // rows are NORMALIZED into the library shape so every downstream
        // consumer (preview, validation, submit) works unchanged, and marked
        // __saved so the submit can stamp source_script_id lineage.
        const { data: savedScripts, error: savedErr } = await supabase
          .from("scripts")
          .select("id, title, content, category")
          .order("created_at", { ascending: false })
          .limit(50)
        if (savedErr) console.error("[video-create] saved scripts read refused:", savedErr.message)

        setScripts([
          ...(scriptsData || []),
          ...((savedScripts || []).map((r: any) => ({
            id: r.id,
            title: r.title,
            script_content: r.content,
            script_type: r.category,
            duration_target_seconds: null,
            __saved: true,
          }))),
        ])

        // Load agent voice profiles (maps to agents.id, not users.id)
        // First get agent record for current user
        const { data: agentData } = await supabase
          .from("agents")
          .select("id")
          .eq("user_id", user?.id)
          .maybeSingle()

        if (agentData?.id) {
          setResolvedAgentId(agentData.id)

          // ONE source for what this agent can speak with: their ready clones
          // plus the curated ElevenLabs assistant voices. The raw select this
          // replaced knew only about clones, which is why an agent without one
          // could not reach step 3 at all.
          const options = await getVoiceOptionsForGeneration(agentData.id)
          setVoiceOptions(options)

          // Load D-ID profile for the agent (used when platform provider = "did").
          // Server action rather than a client select: it also scopes the row to
          // the caller's brokerage, which the raw agent_id-only read did not.
          const didProfileData = (await getAgentVideoProfile(agentData.id)) as {
            elevenlabs_voice_id: string | null
            did_photo_url: string | null
            did_video_url: string | null
          } | null
          setAgentDIDProfile(didProfileData ?? null)

          // Load avatar library for this agent
          const { data: assetRows } = await supabase
            .from("agent_avatar_assets")
            .select("id, label, source_type, did_avatar_id, status, thumbnail_url, is_default")
            .eq("agent_id", agentData.id)
            .order("is_default", { ascending: false })
            .order("created_at", { ascending: false })

          const assets = assetRows ?? []
          setDidAvatarAssets(assets)

          // Auto-select defaults for D-ID path
          // Voice: the agent's default clone, else any clone. No clone yet ->
          // left unset so the assistant-voice picker below is a real choice
          // rather than a silent substitution of someone else's voice.
          const defaultVoice = options.defaultVoiceClone ?? options.voiceClones[0] ?? null
          if (defaultVoice) {
            setSelectedElevenLabsVoiceId(defaultVoice.id)
          }

          // Avatar: prefer default ready video avatar from library, then photo fallback
          type AssetRow = typeof assets[number]
          const defaultReadyAsset = assets.find((a: AssetRow) => a.is_default && a.status === "ready")
            ?? assets.find((a: AssetRow) => a.status === "ready")
          if (defaultReadyAsset) {
            setSelectedDidAssetId(defaultReadyAsset.id)
            setSelectedDIDAvatarSource("video")
          } else if (didProfileData?.did_video_url) {
            // No library asset yet — fall back to raw video URL (legacy)
            setSelectedDIDAvatarSource("video")
          } else if (didProfileData?.did_photo_url) {
            setSelectedDIDAvatarSource("photo")
            setSelectedDidAssetId("photo")
          }
        }

        // video_branding_presets was DROPPED live (l38-s01, HeyGen purge) but this
        // read survived and errored on every page load. resolveReelBrand is the ONE
        // brand source (manager-registry: assistant_wardrobe); the legacy preset
        // picker renders empty honestly.
        setBrandingPresets([])

        // Load per-user voice configured during onboarding + social platforms.
        // Avatar selection for the D-ID engine is driven by didAvatarAssets below;
        // the legacy avatar list is no longer fetched (HeyGen removed).
        if (user?.id) {
          // Load connected social platforms for repurpose destination indicators
          const { data: socialData } = await supabase
            .from("social_media_accounts")
            .select("platform")
            .eq("user_id", user.id)
            .eq("is_active", true)

          const platforms = (socialData ?? []).map((a: any) => a.platform as string)
          setConnectedPlatforms(platforms)
        }
      } catch (err) {
        console.error("Error loading data:", err)
      } finally {
        setLoading(false)
      }
    }

    loadData()
  }, [brokerage?.id, user?.id, supabase])

  // ─── Generate Video ─────────────────────────────────────────────────────────

  async function handleGenerateVideo() {
    if (!brokerage?.id || !user?.id) return

    setIsSubmitting(true)
    setError(null)

    try {
      const script = scriptSource === "library"
        ? scripts.find(s => s.id === selectedScript)?.script_content
        : customScript

      if (!script) {
        throw new Error("Script content is required")
      }

      // ─── Setup guard ────────────────────────────────────────────────────────
      // Block generation if the agent hasn't completed Voice & Avatar setup.
      // Surfaces a clear, actionable error instead of silently failing downstream.
      if (platformProvider === "did") {
        if (!selectedElevenLabsVoiceId) {
          throw new Error(
            "No voice selected. Pick an assistant voice in step 2, or record your own under Avatar & Voice Setup."
          )
        }
        // The slideshow lane needs the voice above but NEVER an avatar — it is
        // the "no avatar" option precisely so an agent who hasn't finished Twin
        // Studio can still ship a listing video today.
        if (!useVoiceoverSlideshow) {
          const selectedAsset = didAvatarAssets.find((a) => a.id === selectedDidAssetId)
          const hasReadyAvatar =
            (selectedAsset?.status === "ready") ||
            (selectedDidAssetId === "photo" && agentDIDProfile?.did_photo_url)
          if (!hasReadyAvatar) {
            throw new Error(
              "No avatar selected. Choose an avatar from the gallery or upload a new video clip."
            )
          }
        }
      }

      // The slideshow needs a listing to source photos + address/city from —
      // the composition's content contract requires all three (m221 /
      // lib/remotion/content-contract.ts PhotoWalkthroughReel).
      if (useVoiceoverSlideshow && !(selectedContextType === "listing" && selectedContextId)) {
        throw new Error("Voiceover slideshow needs a listing selected as the video's context (step 0).")
      }

      // 1. Create ai_video_projects record
      const { data: project, error: projectError } = await supabase
        .from("ai_video_projects")
        .insert({
          agent_id: resolvedAgentId,
          brokerage_id: brokerage.id,
          title: scriptTitle || `Video — ${new Date().toLocaleDateString()}`,
          // Lineage (#186): when the pick came from the agent's SAVED scripts,
          // the project records which script it renders — the same
          // source_script_id create-video-project stamps on its path.
          source_script_id:
            scriptSource === "library" && scripts.find((s) => s.id === selectedScript)?.__saved
              ? selectedScript
              : null,
          script_content: script,
          video_type: toVideoType(
            scriptSource === "library"
              ? scripts.find((s: any) => s.id === selectedScript)?.script_type
              : aiScriptVideoType,
          ),
          status: "draft",
          provider_status: "pending",
          provider_avatar_id: null,
          provider_voice_id: null,
          // video_provider's CHECK is ('did', 'upload') — there is no 'remotion'
          // spelling in that vocabulary (§6), and the slideshow lane submits no
          // D-ID job at all, so writing "did" here would be a false claim about
          // which vendor rendered it. NULL, same as every other pure-Remotion
          // Director reel (lib/video/video-director.ts never sets this column).
          video_provider: useVoiceoverSlideshow ? null : platformProvider,
          // listing_id is only relevant when the user explicitly selected a listing as the
          // video context. Other context types (contact, homeowner, market, none) do not
          // involve a listing and must leave this null.
          listing_id: selectedContextType === "listing" && selectedContextId
            ? selectedContextId
            : null,
          provider_metadata: {
            quality_preset: qualityPreset,
            output_orientation: outputOrientation,
            background_style: backgroundStyle,
            branding_preset_id: brandingPresetId || null,
            aspect_ratio: OUTPUT_ORIENTATIONS.find(o => o.id === outputOrientation)?.aspect ?? "16:9",
          },
        })
        .select()
        .maybeSingle()

      if (projectError || !project) throw projectError ?? new Error("Failed to create video project")

      // ── VOICEOVER SLIDESHOW — the "no avatar" lane ──────────────────────────
      // Same TWO-STEP shape as the D-ID lane below (project already created
      // above; this branch just submits to the OTHER generation route), but
      // with no D-ID payload at all: /api/videos/listing-voiceover synthesizes
      // the ElevenLabs narration then queues the PhotoWalkthroughReel Remotion
      // composition directly — no avatar, no background, no b-roll.
      if (useVoiceoverSlideshow) {
        // listings.photos / primary_photo_url — the SAME two columns
        // lib/video/director-content.ts photoUrlsOf() reads for every other
        // listing composition. Read here (not server-side) because the route
        // takes property_image_urls as a caller-supplied ordered list, same as
        // every other field on this request.
        const { data: listingPhotoRow, error: listingPhotoError } = await supabase
          .from("listings")
          .select("photos, primary_photo_url")
          .eq("id", selectedContextId)
          .maybeSingle()
        if (listingPhotoError) {
          throw new Error(`Could not read the listing's photos — ${listingPhotoError.message}`)
        }
        const rawPhotos = Array.isArray(listingPhotoRow?.photos) ? (listingPhotoRow!.photos as unknown[]) : []
        const propertyImageUrls = Array.from(new Set(
          [
            listingPhotoRow?.primary_photo_url,
            ...rawPhotos.map((p) => (typeof p === "string" ? p : (p as { url?: string } | null)?.url)),
          ].filter((u): u is string => typeof u === "string" && u.startsWith("http")),
        ))
        if (propertyImageUrls.length === 0) {
          throw new Error("This listing has no photos to build a slideshow from.")
        }

        const response = await fetch("/api/videos/listing-voiceover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            video_project_id: project.id,
            script,
            elevenlabs_voice_id: selectedElevenLabsVoiceId,
            property_image_urls: propertyImageUrls,
          }),
        })
        const result = await response.json()
        if (!response.ok) {
          // A Fair-Housing refusal here is the SAME hard gate the D-ID lane's
          // compliance_hold branch guards above (§5) — nothing was generated,
          // no TTS spend happened, so the project is genuinely failed rather
          // than held for review (there is no review queue on this lane).
          const lines: string[] = Array.isArray(result?.violations) ? result.violations : []
          const message = [result?.error, ...lines].filter(Boolean).join("\n") || "Failed to generate video"
          await bestEffort(supabase.from("ai_video_projects")
            .update({ status: "failed", error_message: message.slice(0, 800) })
            .eq("id", project.id), "failure stamp; the error is thrown to the form right below")
          throw new Error(message)
        }
        router.push("/dashboard/videos/board")
        return
      }

      // 2. Submit to video generation API — D-ID is the only avatar engine.
      const endpoint = "/api/did/generate-video"

      // Resolve background payload (color hex or image URL) for the D-ID API.
      // D-ID requires a valid color (hex) or an image URL. The "office" and
      // "modern" presets are stylised gradients with no image asset behind
      // them — they were silently passing the literal word "office" as the
      // background value, which D-ID rejects. Fall back to a neutral hex
      // for any preset whose color isn't a usable hex or http(s) URL.
      const didBackground = backgroundStyle === "custom" && customBgUrl
        ? { type: "image" as const, value: customBgUrl }
        : backgroundStyle === "library" && libraryBgUrl
        ? { type: "image" as const, value: libraryBgUrl }
        : (() => {
            const bgPreset = BACKGROUND_STYLES.find(b => b.id === backgroundStyle)
            const bgColorValue = bgPreset?.color
            if (!bgColorValue) return undefined
            // Hex color → pass through as color
            if (/^#[0-9a-f]{3,8}$/i.test(bgColorValue)) {
              return { type: "color" as const, value: bgColorValue }
            }
            // http(s) URL → pass through as image
            if (/^https?:\/\//i.test(bgColorValue)) {
              return { type: "image" as const, value: bgColorValue }
            }
            // Gradients, patterns, or named presets without an asset →
            // fall back to neutral white so D-ID still renders.
            return { type: "color" as const, value: "#ffffff" }
          })()

      // Resolve the did_avatar_id for the selected asset (null for photo fallback)
      const selectedAssetRow = didAvatarAssets.find((a) => a.id === selectedDidAssetId)
      const resolvedDidAvatarId = selectedAssetRow?.did_avatar_id ?? null

      // D-ID is the only video engine.
      const body = {
        video_project_id: project.id,
        script,
        elevenlabs_voice_id: selectedElevenLabsVoiceId,
        // Pass avatar_id when available (faster, consistent renders via D-ID avatar library)
        ...(resolvedDidAvatarId ? { did_avatar_id: resolvedDidAvatarId } : {}),
        // Source URL fallbacks for photo mode and legacy profiles without avatar_id
        agent_photo_url: selectedDIDAvatarSource === "photo" ? agentDIDProfile?.did_photo_url : null,
        agent_video_url:
          selectedDIDAvatarSource === "video" && !resolvedDidAvatarId
            ? agentDIDProfile?.did_video_url
            : null,
        background: didBackground,
        // Cinematic touches — picked from the brokerage stock library in
        // step 3. All optional. The poll cron concatenates intro→main→outro
        // after the brand overlay.
        ...(brollSelection.introVideoUrl ? { intro_video_url: brollSelection.introVideoUrl } : {}),
        ...(brollSelection.outroVideoUrl ? { outro_video_url: brollSelection.outroVideoUrl } : {}),
        ...(brollSelection.bRollUrls.length > 0 ? { b_roll_urls: brollSelection.bRollUrls } : {}),
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })

      const result = await response.json()

      if (!response.ok) {
        // ── A COMPLIANCE HOLD IS NOT A RENDER FAILURE ───────────────────────
        // /api/did/generate-video answers 422 + compliance_hold when a hard
        // Fair Housing finding (or a script that could not be checked at all)
        // holds the video for a human. The route has already stamped the
        // project compliance_status='needs_review' / approval_status=
        // 'pending_review', which is what puts it in Marketing Approvals —
        // overwriting status='failed' here would dress a hold up as a broken
        // render and tell the agent to retry something a person has to clear.
        if (result?.compliance_hold) {
          const lines: string[] = Array.isArray(result.violations) ? result.violations : []
          throw new Error(
            [result.error, ...lines.slice(1)].filter(Boolean).join("\n") ||
              "This video is held for human compliance review.",
          )
        }
        // Update project status on failure
        await bestEffort(supabase
          .from("ai_video_projects")
          .update({ status: "failed", error_message: result.error })
          .eq("id", project.id), "failure stamp; the error is thrown to the form right below")
        throw new Error(result.error || "Failed to generate video")
      }

      // Redirect to board
      router.push("/dashboard/videos/board")
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  // ─── Steps Configuration ────────────────────────────────────────────────────

  const steps = [
    { number: 0, label: "Purpose" },
    { number: 1, label: "Script" },
    { number: 2, label: "Avatar & Voice" },
    { number: 3, label: "Style & Quality" },
    { number: 4, label: "Review & Generate" },
  ]

  const canProceed = () => {
    switch (currentStep) {
      case 0:
        // Purpose step - need purpose selected, and context if required
        if (!selectedPurpose) return false
        const needsContext = ["listing_launch", "seller_update", "portal_video", "homeowner_update", "market_update"].includes(selectedPurpose)
        if (needsContext && !selectedContextId) return false
        // For listing purposes, also need mode selected
        if (selectedPurpose === "listing_launch" && !listingVideoMode) return false
        if (selectedPurpose === "seller_update" && !sellerUpdateMode) return false
        return true
      case 1:
        return scriptSource === "library" ? !!selectedScript : customScript.trim().length > 20
      case 2: {
        // D-ID is the only video engine — require a ready avatar + ElevenLabs voice.
        const asset = didAvatarAssets.find((a) => a.id === selectedDidAssetId)
        const hasReadyAvatar =
          (asset?.status === "ready") ||
          (selectedDidAssetId === "photo" && !!agentDIDProfile?.did_photo_url)
        return !!(selectedElevenLabsVoiceId && hasReadyAvatar)
      }
      case 3:
        return !!backgroundStyle && !!qualityPreset && !!outputOrientation &&
          (backgroundStyle !== "custom" || !!customBgUrl) &&
          (backgroundStyle !== "library" || !!libraryBgUrl)
      default:
        return true
    }
  }

  // Handle context selection
  const handleSelectContext = (id: string, type: "listing" | "contact" | "homeowner" | "market" | "none", data: any) => {
    setSelectedContextId(id)
    setSelectedContextType(type)
    setSelectedContextData(data)
  }

  // Toggle repurpose destination
  const handleToggleDestination = (dest: RepurposeDestination) => {
    setRepurposeDestinations((prev) =>
      prev.includes(dest) ? prev.filter((d) => d !== dest) : [...prev, dest]
    )
  }

  // ─── Custom Background Handlers ────────────────────────────────────────────

  const stopWebcam = useCallback(() => {
    if (webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop())
      setWebcamStream(null)
    }
    setShowWebcamCapture(false)
  }, [webcamStream])

  // Cleanup webcam on unmount
  useEffect(() => () => { webcamStream?.getTracks().forEach((t) => t.stop()) }, [webcamStream])

  // Stop webcam tracks when leaving the style step (step 3)
  useEffect(() => {
    if (currentStep !== 3 && webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop())
      setWebcamStream(null)
      setShowWebcamCapture(false)
    }
  }, [currentStep, webcamStream])

  const handleBgFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, WebP)")
      return
    }
    setIsUploadingBg(true)
    try {
      const ext = file.name.split(".").pop() ?? "jpg"
      const path = `video-backgrounds/${user?.id ?? "anon"}/${Date.now()}.${ext}`
      const { error: uploadError } = await supabase.storage
        .from("listing-media")
        .upload(path, file, { upsert: true, contentType: file.type })
      if (uploadError) throw uploadError
      const { data: { publicUrl } } = supabase.storage.from("listing-media").getPublicUrl(path)
      setCustomBgUrl(publicUrl)
      setBackgroundStyle("custom")
    } catch (err: any) {
      setError(`Background upload failed: ${err.message}`)
    } finally {
      setIsUploadingBg(false)
      if (bgFileInputRef.current) bgFileInputRef.current.value = ""
    }
  }

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } })
      setWebcamStream(stream)
      setShowWebcamCapture(true)
      // Assign stream after state update so the video element is rendered
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream
      }, 50)
    } catch {
      setError("Camera access denied. Allow camera access to capture a background photo.")
    }
  }

  const captureWebcamPhoto = async () => {
    if (!videoRef.current || !canvasRef.current) return
    const video = videoRef.current
    const canvas = canvasRef.current
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.drawImage(video, 0, 0)
    stopWebcam()
    setIsUploadingBg(true)
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Capture failed"))), "image/jpeg", 0.92)
      })
      const path = `video-backgrounds/${user?.id ?? "anon"}/${Date.now()}.jpg`
      const { error: uploadError } = await supabase.storage
        .from("listing-media")
        .upload(path, blob, { upsert: true, contentType: "image/jpeg" })
      if (uploadError) throw uploadError
      const { data: { publicUrl } } = supabase.storage.from("listing-media").getPublicUrl(path)
      setCustomBgUrl(publicUrl)
      setBackgroundStyle("custom")
    } catch (err: any) {
      setError(`Background capture failed: ${err.message}`)
    } finally {
      setIsUploadingBg(false)
    }
  }

  // Generate script from Step 0 context — calls Claude via server action
  const handleGenerateScript = async () => {
    if (!selectedPurpose || !brokerage?.id || !user?.id) return
    setIsGenerating(true)
    setError(null)
    try {
      const purposeToVideoType: Record<string, string> = {
        listing_launch: "property_tour",
        seller_update: "seller_update",
        market_update: "market_update",
        agent_brand: "agent_intro",
        portal_video: "tips",
        homeowner_update: "seller_update",
        just_sold: "tips",
        farming: "tips",
      }
      const videoType = (purposeToVideoType[selectedPurpose] ?? "custom") as any

      let description = `Create a ${selectedPurpose.replace(/_/g, " ")} video`
      if (selectedContextData?.address) {
        description += ` for the property at ${selectedContextData.address}, ${selectedContextData.city ?? ""}`
      }
      if (selectedContextId && selectedContextType === "market") {
        description += ` covering the ${selectedContextId} market area`
      }
      // listingVideoMode / sellerUpdateMode (business-context.tsx) were selected
      // in step 0 (canProceed gates on them at line ~810) but never reached the
      // description handed to the model — the chosen mode changed nothing about
      // the script. BUILT wave 53 (orphan doctrine merge from the deleted
      // business-context/ duplicate directory, whose SellerUpdateMode carried a
      // "dataNeeded" hint per mode that made the gap obvious).
      if (selectedPurpose === "listing_launch" && listingVideoMode) {
        description += ` — style: ${listingVideoMode.replace(/_/g, " ")}`
      }
      if (selectedPurpose === "seller_update" && sellerUpdateMode) {
        description += ` — focus: ${sellerUpdateMode.replace(/_/g, " ")}`
      }

      const result = await generateVideoScript({
        brokerageId: brokerage.id,
        agentId: user.id,
        userId: user.id,
        description,
        videoType,
        tone: "professional",
        targetDurationSeconds: 60,
        // listingContext is only injected when the user actually selected a listing —
        // other context types (contact, homeowner, market) don't carry listing data.
        listingContext: selectedContextType === "listing" && selectedContextData?.address
          ? {
              address: selectedContextData.address,
              city: selectedContextData.city ?? "",
              state: selectedContextData.state ?? "",
              listPrice: selectedContextData.list_price ?? 0,
              bedrooms: selectedContextData.bedrooms,
              bathrooms: selectedContextData.bathrooms,
              sqft: selectedContextData.sqft,
            }
          : undefined,
      })

      if (!result.success) {
        setError(result.error ?? "Failed to generate script")
        return
      }

      setCustomScript(result.script!)
      setScriptComplianceWarnings(result.complianceWarnings ?? [])
      setScriptSource("custom")
      setScriptTitle(`${selectedPurpose.replace(/_/g, " ")} — ${new Date().toLocaleDateString()}`)
      setCurrentStep(1)
    } catch (err: any) {
      setError(err.message ?? "Script generation failed")
    } finally {
      setIsGenerating(false)
    }
  }

  // Generate AI script from Step 1 custom tab inputs
  const handleAiGenerateFromStep1 = async () => {
    if (!brokerage?.id || !user?.id || !aiScriptDescription.trim()) return
    setIsAiGenerating(true)
    setAiScriptError(null)
    try {
      const result = await generateVideoScript({
        brokerageId: brokerage.id,
        agentId: user.id,
        userId: user.id,
        description: aiScriptDescription,
        videoType: aiScriptVideoType as any,
        tone: aiScriptTone,
        targetDurationSeconds: aiScriptDuration,
        // Only pass listing context if the Step 0 context was a listing selection
        listingContext: selectedContextType === "listing" && selectedContextData?.address
          ? {
              address: selectedContextData.address,
              city: selectedContextData.city ?? "",
              state: selectedContextData.state ?? "",
              listPrice: selectedContextData.list_price ?? 0,
              bedrooms: selectedContextData.bedrooms,
              bathrooms: selectedContextData.bathrooms,
              sqft: selectedContextData.sqft,
            }
          : undefined,
        saveToLibrary: false,
      })

      if (!result.success) {
        setAiScriptError(result.error ?? "Generation failed")
        return
      }

      setCustomScript(result.script!)
      setScriptComplianceWarnings(result.complianceWarnings ?? [])
      if (!scriptTitle) {
        setScriptTitle(`AI Script — ${aiScriptVideoType.replace(/_/g, " ")} — ${new Date().toLocaleDateString()}`)
      }
    } catch (err: any) {
      setAiScriptError(err.message ?? "Script generation failed")
    } finally {
      setIsAiGenerating(false)
    }
  }

  // Rewrite the working script through improveScript. The action derives the
  // brokerage and the (users-class) actor from the session — nothing here is
  // trusted to name a tenant — and returns an explicit verdict, so a refusal or
  // an empty model response is reported rather than silently blanking the box.
  const handleImproveScript = async (improvement: ScriptImprovement) => {
    if (!customScript.trim()) return
    setImprovingAs(improvement)
    setImproveError(null)
    try {
      const result = await improveScript({
        currentScript: customScript,
        improvement,
      })
      if (!result.success || !result.script) {
        setImproveError(result.error ?? "Could not improve this script.")
        return
      }
      setScriptBeforeImprove(customScript)
      setCustomScript(result.script)
    } catch (err: any) {
      setImproveError(err?.message ?? "Could not improve this script.")
    } finally {
      setImprovingAs(null)
    }
  }

  const handleUndoImprove = () => {
    if (scriptBeforeImprove === null) return
    setCustomScript(scriptBeforeImprove)
    setScriptBeforeImprove(null)
  }

  // Save the working custom script into the shared script library so it can be
  // approved and reused. Enters as `pending_review` — the library's approval
  // control decides whether it becomes selectable in this wizard.
  const handleSaveScriptToLibrary = async () => {
    if (!customScript.trim()) return
    setIsSavingScript(true)
    setSaveScriptError(null)
    setSaveScriptMessage(null)
    try {
      await saveVideoScript({
        // agentId is agents.id (resolved on load) — never the auth user id.
        agentId: resolvedAgentId ?? undefined,
        listingId: selectedContextType === "listing" && selectedContextId ? selectedContextId : undefined,
        scriptType: toLibraryScriptType(aiScriptVideoType),
        title: scriptTitle || `Script — ${new Date().toLocaleDateString()}`,
        scriptContent: customScript,
        durationTargetSeconds: aiScriptDuration,
        brandVoiceTone: aiScriptTone,
        approvalStatus: "pending_review",
        aiGenerated: true,
      })
      setSaveScriptMessage("Saved to your script library — approve it there to reuse it.")
    } catch (err: any) {
      setSaveScriptError(err?.message ?? "Could not save this script to the library")
    } finally {
      setIsSavingScript(false)
    }
  }

  // Save the working script as the agent's OWN private script — the m429 lane
  // (`public.scripts`, visibility 'private'), NOT the curated approval queue.
  // The action post-checks the text through the shared compliance gate: advisory
  // findings come back in complianceWarnings (surfaced in the alert above) and
  // the save proceeds; a hard fair-housing red flag refuses the save and the
  // refusal is shown, never swallowed.
  const handleSavePrivateScript = async () => {
    if (!customScript.trim()) return
    setIsSavingPrivate(true)
    setSavePrivateError(null)
    setSavePrivateMessage(null)
    try {
      const savedTitle = scriptTitle || `My script — ${new Date().toLocaleDateString()}`
      const savedType = toLibraryScriptType(aiScriptVideoType)
      const result = await savePrivateScript({
        title: savedTitle,
        scriptType: savedType,
        content: customScript,
      })
      if (result.complianceWarnings?.length) {
        setScriptComplianceWarnings(result.complianceWarnings)
      }
      if (!result.success || !result.scriptId) {
        setSavePrivateError(result.error ?? "Could not save this as a private script")
        return
      }
      // Immediately selectable from the Library tab — same normalized shape the
      // loader gives rows read back from `scripts`.
      setScripts((prev) => [
        {
          id: result.scriptId,
          title: savedTitle,
          script_content: customScript,
          script_type: savedType,
          duration_target_seconds: null,
          __saved: true,
        },
        ...prev,
      ])
      setSavePrivateMessage(
        "Saved as your private script — it's in the Library tab now. It stays yours unless a video made from it goes viral, which shares it with your brokerage.",
      )
    } catch (err: any) {
      setSavePrivateError(err?.message ?? "Could not save this as a private script")
    } finally {
      setIsSavingPrivate(false)
    }
  }

  // Generate a NEW private script from the wizard's current inputs, in one step.
  // generateScriptContent derives the tenant and the actor from the session,
  // pre-checks the description for Fair Housing before spending tokens, writes
  // with the compliance blocks in the prompt, post-checks the result, and stores
  // it through the same fused gate as savePrivateScript. The working script is
  // REPLACED with the returned content; the previous text is backed up through
  // the same scriptBeforeImprove slot the Improve buttons use, so "Undo rewrite"
  // restores it. Advisory warnings and errors surface exactly like the
  // savePrivateScript handler's; a hard red flag means NOT saved — the flagged
  // text is still shown so the agent can see what tripped it and fix it.
  const handleGeneratePrivateScript = async () => {
    if (!aiScriptDescription.trim()) return
    setIsGeneratingPrivate(true)
    setGeneratePrivateError(null)
    setGeneratePrivateMessage(null)
    try {
      const savedType = toLibraryScriptType(aiScriptVideoType)
      const result = await generateScriptContent(savedType, {
        description: aiScriptDescription,
        tone: aiScriptTone,
        targetDurationSeconds: aiScriptDuration,
      })
      if (result.complianceWarnings?.length) {
        setScriptComplianceWarnings(result.complianceWarnings)
      }
      if (result.content) {
        if (customScript.trim()) setScriptBeforeImprove(customScript)
        setCustomScript(result.content)
        setScriptSource("custom")
        if (!scriptTitle) {
          setScriptTitle(`${savedType.replace(/_/g, " ")} script — ${new Date().toLocaleDateString()}`)
        }
      }
      if (!result.success) {
        // Hard compliance flag (text returned, store refused) or generation
        // failure — either way, not saved, and the agent is told why.
        setGeneratePrivateError(result.error ?? "Could not generate a private script")
        return
      }
      if (!result.scriptId) {
        // Generated but the store was refused — the text is in the box, the
        // refusal is shown, and nothing pretends a script row exists.
        setGeneratePrivateError(result.error ?? "Script generated but not saved")
        return
      }
      // Immediately selectable from the Library tab — same normalized shape the
      // loader gives rows read back from `scripts`.
      setScripts((prev) => [
        {
          id: result.scriptId,
          title: scriptTitle || `${savedType.replace(/_/g, " ")} script — ${new Date().toLocaleDateString()}`,
          script_content: result.content,
          script_type: savedType,
          duration_target_seconds: null,
          __saved: true,
        },
        ...prev,
      ])
      setGeneratePrivateMessage(
        "Generated and saved as your private script — it's in the Library tab now. It stays yours unless a video made from it goes viral, which shares it with your brokerage.",
      )
    } catch (err: any) {
      setGeneratePrivateError(err?.message ?? "Could not generate a private script")
    } finally {
      setIsGeneratingPrivate(false)
    }
  }

  // ─── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto py-8 px-4 max-w-4xl">
        {/* Banner — surfaces a fresh video project staged via voice/Copilot
            stage_video_project tool. Reads `?project=<uuid>`. */}
        <StagedDraftBanner
          paramKey="project"
          label="Video project draft"
          hint="Find your new project in the videos list — refine the script and generate the video."
        />
        {/* Header */}
        <div className="mb-8">
          <Button variant="outline" onClick={() => router.back()} className="mb-4">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back
          </Button>
          <h1 className="text-3xl font-bold text-foreground">Create AI Video</h1>
          <p className="text-muted-foreground mt-1">
            Every video is checked and approved before it&apos;s posted.
          </p>
        </div>

        {/* Progress Steps — numbered 1–5 for people (the state stays 0-based). Below sm a single line replaces the
            five circles, which ran off a 390 px screen (lane R4). Hidden while a self-contained start is open. */}
        {startWith === "purpose" && (
        <div className="mb-8">
          <p className="text-sm font-medium sm:hidden" aria-live="polite">
            Step {currentStep + 1} of {steps.length} · {steps[currentStep]?.label}
          </p>
          <div className="hidden sm:block">
          <div className="flex items-center justify-between">
            {steps.map((step, index) => (
              <div key={step.number} className="flex items-center">
                <div
                  className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-colors",
                    currentStep > step.number
                      ? "bg-green-600 text-white"
                      : currentStep === step.number
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                  )}
                >
                  {currentStep > step.number ? <Check className="h-5 w-5" /> : step.number + 1}
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={cn(
                      "w-8 md:w-24 h-1 mx-2",
                      currentStep > step.number ? "bg-green-600" : "bg-muted"
                    )}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-between mt-2 px-1">
            {steps.map((step) => (
              <span
                key={step.number}
                className={cn(
                  "text-xs",
                  currentStep >= step.number ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {step.label}
              </span>
            ))}
          </div>
          </div>
        </div>
        )}

        {/* Error Alert */}
        {error && (
          <Alert variant="destructive" className="mb-6">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Step Content */}
        <Card className="mb-6">
          <CardContent className="p-6">
            {/* Step 0: Business Purpose & Context */}
            {currentStep === 0 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-2">What video do you want to create?</h2>
                  <p className="text-muted-foreground">
                    Pick one. A purpose video is presented by you or your twin; &ldquo;Describe your own&rdquo; uses a stock AI voice unless you choose your twin.
                  </p>
                </div>

                {/* Purpose Picker — the ONE start. The two self-contained flows are tiles in the same grid. */}
                <VideoBusinessPurposePicker
                  selectedPurpose={startWith === "purpose" ? selectedPurpose : null}
                  onSelectPurpose={(p) => { setStartWith("purpose"); setSelectedPurpose(p) }}
                  extraTiles={[
                    { id: "describe", label: "Describe your own", description: "Any real-estate video, in your words", icon: Wand2, selected: startWith === "describe", onSelect: () => { setStartWith("describe"); setSelectedPurpose(null) } },
                    { id: "teammate", label: "Teammate explainer", description: "Your twin explains one topic on camera", icon: Users, selected: startWith === "teammate", onSelect: () => { setStartWith("teammate"); setSelectedPurpose(null) } },
                  ]}
                />

                {/* DESCRIBE A VIDEO (wave 81C) — any real-estate video, planned by archetype rule and commissioned through
                    the Director rail (app/actions/custom-video). */}
                {startWith === "describe" && <DescribeVideoCard />}

                {/* TEAMMATE VIDEO lane — the twin's explainer, commissioned via app/actions/avatar-video onto the
                    existing Director rail + unified approval queue. */}
                {startWith === "teammate" && <TeammateExplainerCard />}

                {/* Context Picker (shows based on purpose) */}
                {selectedPurpose && (
                  <VideoContextPicker
                    purpose={selectedPurpose}
                    brokerageId={brokerage?.id || ""}
                    agentId={user?.id || ""}
                    selectedContextId={selectedContextId}
                    selectedContextType={selectedContextType}
                    onSelectContext={handleSelectContext}
                  />
                )}

                {/* Listing Video Mode (if listing purpose) */}
                {selectedPurpose === "listing_launch" && selectedContextData && (
                  <ListingVideoModeCard
                    listingData={selectedContextData}
                    selectedMode={listingVideoMode}
                    onSelectMode={setListingVideoMode}
                    onGenerateScript={handleGenerateScript}
                    isGenerating={isGenerating}
                  />
                )}

                {/* Seller Update Mode (if seller update purpose) */}
                {selectedPurpose === "seller_update" && selectedContextData && (
                  <SellerUpdateVideoModeCard
                    listingData={selectedContextData}
                    selectedMode={sellerUpdateMode}
                    onSelectMode={setSellerUpdateMode}
                    onGenerateScript={handleGenerateScript}
                    isGenerating={isGenerating}
                  />
                )}

                {/* Repurpose Destinations */}
                {selectedPurpose && (
                  <RepurposeDestinationsCard
                    purpose={selectedPurpose}
                    selectedDestinations={repurposeDestinations}
                    onToggleDestination={handleToggleDestination}
                    connectedPlatforms={connectedPlatforms}
                    listingId={selectedContextType === "listing" ? selectedContextId : undefined}
                    contactId={selectedContextType === "contact" || selectedContextType === "homeowner" ? selectedContextId : undefined}
                  />
                )}

                {/* Quick Generate for non-listing purposes */}
                {selectedPurpose && !["listing_launch", "seller_update"].includes(selectedPurpose) && selectedContextId && (
                  <Button onClick={handleGenerateScript} disabled={isGenerating} className="w-full">
                    <Sparkles className="h-4 w-4 mr-2" />
                    {isGenerating ? "Generating..." : "Generate Script for Me"}
                  </Button>
                )}
              </div>
            )}

            {/* Step 1: Script Selection */}
            {currentStep === 1 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-2">Select Your Script</h2>
                  <p className="text-muted-foreground">
                    Choose an approved script from your library or write a custom one
                  </p>
                </div>

                <Tabs value={scriptSource} onValueChange={(v) => setScriptSource(v as "library" | "custom")}>
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="library">
                      <FileText className="h-4 w-4 mr-2" />
                      Script Library
                    </TabsTrigger>
                    <TabsTrigger value="custom">
                      <Wand2 className="h-4 w-4 mr-2" />
                      Custom Script
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="library" className="mt-4 space-y-4">
                    {scripts.length === 0 ? (
                      <Alert>
                        <AlertTriangle className="h-4 w-4" />
                        <AlertTitle>No Scripts Yet</AlertTitle>
                        <AlertDescription>
                          Approve a library script or save one of your own to generate a video.
                          <Button variant="link" className="p-0 h-auto ml-1" onClick={() => router.push("/dashboard/videos/library")}>
                            Go to Script Library
                          </Button>
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <Select value={selectedScript} onValueChange={setSelectedScript}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select an approved script" />
                        </SelectTrigger>
                        <SelectContent>
                          {scripts.map((script) => (
                            <SelectItem key={script.id} value={script.id}>
                              <div className="flex items-center gap-2">
                                {script.__saved
                                  ? <FileText className="h-4 w-4 text-blue-600" />
                                  : <CheckCircle2 className="h-4 w-4 text-green-600" />}
                                {script.title}
                                <span className="text-muted-foreground text-xs">
                                  {script.__saved ? "(my saved script)" : `(${script.duration_target_seconds || "~"}s)`}
                                </span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    {selectedScript && (
                      <div className="p-4 bg-muted rounded-lg">
                        <Label className="text-sm mb-2 block">Script Preview</Label>
                        <p className="text-sm whitespace-pre-wrap line-clamp-6">
                          {scripts.find(s => s.id === selectedScript)?.script_content}
                        </p>
                        <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
                          <span>{wordCount} words</span>
                          <span>~{estimatedDuration}s duration</span>
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="custom" className="mt-4 space-y-4">
                    {/* AI Script Generation Panel */}
                    <Card className="border border-primary/20 bg-primary/5">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-center gap-2 mb-1">
                          <Sparkles className="h-4 w-4 text-primary" />
                          <span className="font-medium text-sm">Generate Script with AI</span>
                        </div>

                        <div className="space-y-2">
                          <Label className="text-xs text-muted-foreground">What is this video about?</Label>
                          <Textarea
                            value={aiScriptDescription}
                            onChange={(e) => setAiScriptDescription(e.target.value)}
                            placeholder="e.g. Introduce myself to first-time buyers, explain the offer process, and invite them to schedule a call"
                            rows={2}
                            className="text-sm"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Video type</Label>
                            <Select value={aiScriptVideoType} onValueChange={setAiScriptVideoType}>
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {VIDEO_TYPES.map(t => (
                                  <SelectItem key={t.value} value={t.value} className="text-xs">{t.label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Tone</Label>
                            <Select value={aiScriptTone} onValueChange={(v) => setAiScriptTone(v as any)}>
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="professional" className="text-xs">Professional</SelectItem>
                                <SelectItem value="friendly" className="text-xs">Friendly</SelectItem>
                                <SelectItem value="luxury" className="text-xs">Luxury</SelectItem>
                                <SelectItem value="educational" className="text-xs">Educational</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">Duration</Label>
                            <Select
                              value={String(aiScriptDuration)}
                              onValueChange={(v) => setAiScriptDuration(Number(v))}
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="15" className="text-xs">15 sec</SelectItem>
                                <SelectItem value="30" className="text-xs">30 sec</SelectItem>
                                <SelectItem value="60" className="text-xs">60 sec</SelectItem>
                                <SelectItem value="90" className="text-xs">90 sec</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {aiScriptError && (
                          <p className="text-xs text-destructive">{aiScriptError}</p>
                        )}

                        <Button
                          onClick={handleAiGenerateFromStep1}
                          disabled={isAiGenerating || isGeneratingPrivate || !aiScriptDescription.trim()}
                          size="sm"
                          className="w-full"
                        >
                          {isAiGenerating ? (
                            <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Generating with Claude...</>
                          ) : (
                            <><Sparkles className="h-3 w-3 mr-2" />Generate Script</>
                          )}
                        </Button>

                        {/* The OTHER generate door: writes AND saves in one step
                            as the agent's own private script (m429 lane), through
                            the same fused compliance gate as "Save as my private
                            script" below. Replaces the working script; the prior
                            text is one "Undo rewrite" away. */}
                        <Button
                          onClick={handleGeneratePrivateScript}
                          disabled={isGeneratingPrivate || isAiGenerating || !aiScriptDescription.trim()}
                          size="sm"
                          variant="outline"
                          className="w-full"
                        >
                          {isGeneratingPrivate ? (
                            <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Generating &amp; saving…</>
                          ) : (
                            <><Sparkles className="h-3 w-3 mr-2" />Generate new private script</>
                          )}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          Generate new private script writes a script from the description above and
                          saves it straight to your own private scripts — no approval queue. It
                          replaces the script in the box below (Undo rewrite brings the old one back).
                        </p>
                        {generatePrivateMessage && (
                          <p className="text-xs text-muted-foreground">{generatePrivateMessage}</p>
                        )}
                        {generatePrivateError && (
                          <p className="text-xs text-destructive">{generatePrivateError}</p>
                        )}
                      </CardContent>
                    </Card>

                    {scriptComplianceWarnings.length > 0 ? (
                      <Alert variant="destructive">
                        <Shield className="h-4 w-4" />
                        <AlertTitle>
                          Compliance notes on this script ({scriptComplianceWarnings.length})
                        </AlertTitle>
                        <AlertDescription>
                          <p className="mb-2">
                            The script generated, but the compliance gate flagged the following.
                            Edit the script below or regenerate before continuing.
                          </p>
                          <ul className="list-disc space-y-1 pl-4 text-xs">
                            {scriptComplianceWarnings.map((warning, i) => (
                              <li key={i}>{warning}</li>
                            ))}
                          </ul>
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <Alert>
                        <Shield className="h-4 w-4" />
                        <AlertTitle>Script Compliance</AlertTitle>
                        <AlertDescription>
                          All scripts (AI and manual) are checked against Fair Housing and brand compliance before video generation.
                        </AlertDescription>
                      </Alert>
                    )}

                    <div className="space-y-2">
                      <Label>Script Title</Label>
                      <Input
                        value={scriptTitle}
                        onChange={(e) => setScriptTitle(e.target.value)}
                        placeholder="Enter a title for this video"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label>Script Content</Label>
                        <span className="text-xs text-muted-foreground">
                          {wordCount} words / ~{estimatedDuration}s
                        </span>
                      </div>
                      <Textarea
                        value={customScript}
                        onChange={(e) => setCustomScript(e.target.value)}
                        placeholder="Write your video script here... or generate one above."
                        rows={10}
                        className="font-mono text-sm"
                      />
                    </div>

                    {/* Improve the script that is already written, in place. */}
                    <div className="space-y-2 rounded-lg border p-3">
                      <div className="flex items-center gap-2">
                        <Wand2 className="h-4 w-4 text-primary" />
                        <span className="text-sm font-medium">Improve this script</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {([
                          { id: "flow",          label: "Better flow" },
                          { id: "shorter",       label: "Make it shorter" },
                          { id: "more_engaging", label: "More engaging" },
                          { id: "luxury",        label: "Luxury tone" },
                          { id: "friendly",      label: "Friendlier" },
                        ] as { id: ScriptImprovement; label: string }[]).map((opt) => (
                          <Button
                            key={opt.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!!improvingAs || customScript.trim().length < 20}
                            onClick={() => handleImproveScript(opt.id)}
                          >
                            {improvingAs === opt.id ? (
                              <><Loader2 className="h-3 w-3 mr-2 animate-spin" />{opt.label}…</>
                            ) : (
                              opt.label
                            )}
                          </Button>
                        ))}
                        {scriptBeforeImprove !== null && !improvingAs && (
                          <Button type="button" variant="ghost" size="sm" onClick={handleUndoImprove}>
                            <RefreshCw className="h-3 w-3 mr-2" />
                            Undo rewrite
                          </Button>
                        )}
                      </div>
                      {customScript.trim().length < 20 && (
                        <p className="text-xs text-muted-foreground">
                          Write or generate a script first — there is nothing to improve yet.
                        </p>
                      )}
                      {improveError && <p className="text-xs text-destructive">{improveError}</p>}
                    </div>

                    {/* Two save doors, honest about the difference:
                        · Library — the brokerage's CURATED queue: enters
                          pending_review and a reviewer approves it before it
                          becomes selectable for anyone.
                        · Private — the agent's OWN scripts (m429 lane): saved
                          immediately, no queue, selectable right away in the
                          Library tab picker; shared to the whole brokerage
                          ONLY if a video made from it goes viral. */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isSavingScript || customScript.trim().length < 20}
                          onClick={handleSaveScriptToLibrary}
                        >
                          {isSavingScript ? (
                            <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Saving…</>
                          ) : (
                            <><Save className="h-3 w-3 mr-2" />Save to Script Library</>
                          )}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isSavingPrivate || customScript.trim().length < 20}
                          onClick={handleSavePrivateScript}
                        >
                          {isSavingPrivate ? (
                            <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Saving…</>
                          ) : (
                            <><Save className="h-3 w-3 mr-2" />Save as my private script</>
                          )}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Library sends this script to your brokerage&apos;s approval queue for everyone to
                        reuse once approved. A private script is yours alone and usable right away —
                        it&apos;s shared with the brokerage only if a video made from it goes viral.
                      </p>
                      {saveScriptMessage && (
                        <p className="text-xs text-muted-foreground">{saveScriptMessage}</p>
                      )}
                      {saveScriptError && (
                        <p className="text-xs text-destructive">{saveScriptError}</p>
                      )}
                      {savePrivateMessage && (
                        <p className="text-xs text-muted-foreground">{savePrivateMessage}</p>
                      )}
                      {savePrivateError && (
                        <p className="text-xs text-destructive">{savePrivateError}</p>
                      )}
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            )}

            {/* Step 2: Avatar & Voice */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-2">Choose Avatar & Voice</h2>
                  <p className="text-muted-foreground">
                    {platformProvider === "did"
                      ? "Your video uses your own face, and your own voice or an assistant voice"
                      : "Select who will present your video and which voice to use"}
                  </p>
                </div>

                {/* D-ID: Voice clone + avatar gallery */}
                {platformProvider === "did" && (() => {
                  const elVoiceProfiles = voiceOptions.voiceClones
                  const assistantVoices = voiceOptions.standardVoices
                  const hasPhoto = !!agentDIDProfile?.did_photo_url
                  const readyAssets = didAvatarAssets.filter((a) => a.status === "ready")
                  const pendingAssets = didAvatarAssets.filter((a) => a.status === "pending" || a.status === "processing")
                  const hasAnyAvatar = readyAssets.length > 0 || hasPhoto
                  const hasAnyVoice = elVoiceProfiles.length > 0

                  // handleAddAvatar was REMOVED here (Wave 3, criterion 1:
                  // "twin studio is supposed to be where the user creates their
                  // avatar for video").
                  //
                  // SURVIVOR: app/dashboard/settings/twin-studio/components/twin-wizard.tsx
                  //
                  // It was not merely a duplicate, it was a broken one. It
                  // POSTed /api/did/create-avatar with NO `source_type`, and the
                  // route defaults that to "video" — so the upload was always
                  // submitted as a V3 Instant Avatar and always refused 428 by
                  // the consent gate, on a page with no consent recorder. The
                  // affordance could not succeed for anybody. The survivor
                  // sends source_type, records consent first for a video
                  // source, ties the job to a twin row, and applies the
                  // brokerage approval gate. Nothing was lost: the avatar
                  // PICKER below (choose which ready twin presents this video)
                  // is selection, not creation, and is untouched.

                  return (
                    <div className="space-y-6">
                      {/* Voice Selection — the agent's own clone, or an assistant voice */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <Label>Voice</Label>
                          <a href="/dashboard/videos/voice" className="text-xs text-muted-foreground underline hover:text-foreground">
                            Manage voice setup
                          </a>
                        </div>

                        {hasAnyVoice && (
                          <div className="space-y-2">
                            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                              Your voice
                            </p>
                            {elVoiceProfiles.map((voice) => (
                              <div
                                key={voice.profileId ?? voice.id}
                                onClick={() => setSelectedElevenLabsVoiceId(voice.id)}
                                className={cn(
                                  "p-4 rounded-lg border-2 cursor-pointer transition-all flex items-center gap-4",
                                  selectedElevenLabsVoiceId === voice.id
                                    ? "border-primary bg-primary/5"
                                    : "border-border hover:border-primary/50"
                                )}
                              >
                                <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                                  <Mic className="h-5 w-5 text-muted-foreground" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium">{voice.name}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    {voice.isDefault && (
                                      <Badge variant="secondary" className="text-xs">Default</Badge>
                                    )}
                                    {voice.qualityScore != null && (
                                      <span className="text-xs text-muted-foreground">
                                        Quality: {Number(voice.qualityScore).toFixed(0)}%
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {selectedElevenLabsVoiceId === voice.id && (
                                  <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Assistant voices — always offered. An agent who has not
                            recorded a clone still gets to publish video today. */}
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                            {hasAnyVoice ? "Or use an assistant voice" : "Assistant voices"}
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {assistantVoices.map((voice) => (
                              <div
                                key={voice.id}
                                onClick={() => setSelectedElevenLabsVoiceId(voice.id)}
                                className={cn(
                                  "p-3 rounded-lg border-2 cursor-pointer transition-all flex items-start gap-3",
                                  selectedElevenLabsVoiceId === voice.id
                                    ? "border-primary bg-primary/5"
                                    : "border-border hover:border-primary/50"
                                )}
                              >
                                <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                                  <Sparkles className="h-4 w-4 text-muted-foreground" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium">{voice.name}</p>
                                  {voice.style && (
                                    <p className="text-xs text-muted-foreground">{voice.style}</p>
                                  )}
                                </div>
                                {selectedElevenLabsVoiceId === voice.id && (
                                  <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {!hasAnyVoice && (
                          <Alert>
                            <Mic className="h-4 w-4" />
                            <AlertTitle>Want the video in your own voice?</AlertTitle>
                            <AlertDescription className="flex items-center justify-between gap-4 flex-wrap">
                              <span>Record a few short phrases and we'll clone your voice — it takes a couple of minutes.</span>
                              <Button size="sm" variant="outline" className="shrink-0" onClick={() => router.push("/dashboard/videos/voice")}>
                                Set Up My Voice
                              </Button>
                            </AlertDescription>
                          </Alert>
                        )}
                      </div>

                      {/* Voiceover slideshow — the "no avatar" option. Only
                          offered when the video's context is a listing (the
                          composition needs that listing's photos + address);
                          gated identically wherever handleGenerateVideo checks
                          it, so this checkbox is never able to promise a mode
                          the submit path would then refuse. */}
                      {selectedContextType === "listing" && selectedContextId && (
                        <div
                          onClick={() => setUseVoiceoverSlideshow((v) => !v)}
                          className={cn(
                            "p-4 rounded-lg border-2 cursor-pointer transition-all flex items-start gap-3",
                            useVoiceoverSlideshow ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
                          )}
                        >
                          <div
                            className={cn(
                              "mt-0.5 h-5 w-5 shrink-0 rounded border-2 flex items-center justify-center",
                              useVoiceoverSlideshow ? "border-primary bg-primary" : "border-muted-foreground/40",
                            )}
                          >
                            {useVoiceoverSlideshow && <Check className="h-3.5 w-3.5 text-primary-foreground" />}
                          </div>
                          <div>
                            <p className="font-medium text-sm">Voiceover slideshow (no avatar)</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Skip the avatar entirely — your narration plays over a Ken Burns tour of this
                              listing&apos;s own photos. The cheapest option, and nothing to set up in Twin Studio.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Avatar Gallery — skipped entirely for the voiceover slideshow. */}
                      {!useVoiceoverSlideshow && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <Label>Avatar</Label>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-7 gap-1"
                            onClick={() => router.push("/dashboard/settings/twin-studio")}
                          >
                            <Upload className="h-3 w-3" />
                            Add Avatar in Twin Studio
                          </Button>
                        </div>

                        {/* Processing avatars banner */}
                        {pendingAssets.length > 0 && (
                          <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">
                            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                            {pendingAssets.length === 1
                              ? `"${pendingAssets[0].label}" is being processed by D-ID (1–3 min)…`
                              : `${pendingAssets.length} avatars are being processed…`}
                          </div>
                        )}

                        {hasAnyAvatar ? (
                          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                            {/* Ready library avatars */}
                            {readyAssets.map((asset) => (
                              <div
                                key={asset.id}
                                onClick={() => {
                                  setSelectedDidAssetId(asset.id)
                                  setSelectedDIDAvatarSource("video")
                                }}
                                className={cn(
                                  "p-3 rounded-lg border-2 cursor-pointer transition-all text-center space-y-2",
                                  selectedDidAssetId === asset.id
                                    ? "border-primary bg-primary/5"
                                    : "border-border hover:border-primary/50"
                                )}
                              >
                                <div className="w-16 h-16 rounded-full bg-muted mx-auto flex items-center justify-center overflow-hidden">
                                  {asset.thumbnail_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={asset.thumbnail_url} alt={asset.label} className="w-full h-full object-cover" />
                                  ) : (
                                    <Video className="h-6 w-6 text-muted-foreground" />
                                  )}
                                </div>
                                <p className="font-medium text-xs truncate">{asset.label}</p>
                                {asset.is_default && (
                                  <Badge variant="secondary" className="text-xs">Default</Badge>
                                )}
                                {selectedDidAssetId === asset.id && (
                                  <CheckCircle2 className="h-4 w-4 text-primary mx-auto" />
                                )}
                              </div>
                            ))}

                            {/* Legacy photo fallback — shown when no library video avatars yet */}
                            {hasPhoto && readyAssets.filter((a) => a.source_type === "video").length === 0 && (
                              <div
                                onClick={() => {
                                  setSelectedDidAssetId("photo")
                                  setSelectedDIDAvatarSource("photo")
                                }}
                                className={cn(
                                  "p-3 rounded-lg border-2 cursor-pointer transition-all text-center space-y-2",
                                  selectedDidAssetId === "photo"
                                    ? "border-primary bg-primary/5"
                                    : "border-border hover:border-primary/50"
                                )}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={agentDIDProfile!.did_photo_url!}
                                  alt="Your photo"
                                  className="w-16 h-16 rounded-full object-cover mx-auto"
                                />
                                <p className="font-medium text-xs">Photo</p>
                                <p className="text-xs text-muted-foreground">Best for social</p>
                                {selectedDidAssetId === "photo" && (
                                  <CheckCircle2 className="h-4 w-4 text-primary mx-auto" />
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <Alert variant="destructive">
                            <AlertTriangle className="h-4 w-4" />
                            <AlertTitle>You don&apos;t have an avatar yet</AlertTitle>
                            <AlertDescription className="flex items-center justify-between gap-4 flex-wrap">
                              <span>
                                Build one in Twin Studio from a photo or a short video — it takes a
                                few minutes and you only do it once.
                              </span>
                              <Button size="sm" variant="outline" className="shrink-0" onClick={() => router.push("/dashboard/settings/twin-studio")}>
                                Open Twin Studio
                              </Button>
                            </AlertDescription>
                          </Alert>
                        )}
                      </div>
                      )}
                    </div>
                  )
                })()}

              </div>
            )}

            {/* Step 3: Style & Quality */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-2">Style & Output Settings</h2>
                  <p className="text-muted-foreground">
                    Configure the look and quality of your video
                  </p>
                </div>

                {/* Background Style */}
                {/* TOMBSTONE (orphan doctrine §1.1, 2026-09-01):
                    app/dashboard/videos/components/BackgroundPicker.tsx (+ its
                    BackgroundValue type) deleted — it was never imported by any
                    rendered surface. Its one capability the live flow lacked,
                    loading virtual backgrounds from the SHARED IMAGE LIBRARY
                    (listImageLibraryAction: platform-curated marketing_assets +
                    the tenant's own saved images), was merged HERE first: the
                    bgLibrary state above, the "From your image library" grid
                    below, the "library" arm of didBackground, and the step-3
                    validation. Its solid-color swatches and upload lane already
                    existed here (BACKGROUND_STYLES presets + the custom
                    upload/webcam lane below), so nothing else moved. */}
                <div className="space-y-3">
                  <Label>Background Style</Label>
                  <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                    {BACKGROUND_STYLES.map((bg) => (
                      <div
                        key={bg.id}
                        onClick={() => { if (bg.id !== "custom") stopWebcam(); setLibraryBgUrl(""); setBackgroundStyle(bg.id) }}
                        className={cn(
                          "p-3 rounded-lg border-2 cursor-pointer transition-all text-center",
                          backgroundStyle === bg.id
                            ? "border-primary"
                            : "border-border hover:border-primary/50"
                        )}
                      >
                        <div
                          className="w-full h-12 rounded mb-2"
                          style={bg.previewStyle}
                        />
                        <p className="text-xs font-medium truncate">{bg.label}</p>
                      </div>
                    ))}
                  </div>

                  {/* Virtual backgrounds from the shared image library */}
                  {bgLibrary !== null && bgLibrary.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <Label className="text-sm font-normal text-muted-foreground">
                        From your image library
                      </Label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {bgLibrary.map((bg) => (
                          <div
                            key={bg.id}
                            onClick={() => { stopWebcam(); setBackgroundStyle("library"); setLibraryBgUrl(bg.url) }}
                            className={cn(
                              "relative overflow-hidden rounded-lg border-2 aspect-video cursor-pointer transition-all",
                              backgroundStyle === "library" && libraryBgUrl === bg.url
                                ? "border-primary"
                                : "border-border hover:border-primary/50"
                            )}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={bg.thumbnailUrl ?? bg.url}
                              alt={bg.name}
                              className="h-full w-full object-cover"
                            />
                            <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-2 py-1 text-xs text-white truncate">
                              {bg.name}
                            </div>
                            {backgroundStyle === "library" && libraryBgUrl === bg.url && (
                              <div className="absolute top-1 right-1 rounded-full bg-primary p-0.5">
                                <Check className="h-3 w-3 text-primary-foreground" />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Custom Background Upload (shown when "Custom Upload" is selected) */}
                {backgroundStyle === "custom" && (
                  <div className="space-y-3 p-4 rounded-lg border bg-muted/30">
                    <Label className="text-sm font-medium">Upload or Capture Your Background</Label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => bgFileInputRef.current?.click()}
                        disabled={isUploadingBg}
                        className="gap-2"
                      >
                        {isUploadingBg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        Upload Image
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={showWebcamCapture ? stopWebcam : startWebcam}
                        disabled={isUploadingBg}
                        className="gap-2"
                      >
                        {showWebcamCapture ? <X className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                        {showWebcamCapture ? "Cancel Webcam" : "Use Webcam"}
                      </Button>
                      {customBgUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => { setCustomBgUrl(""); setBackgroundStyle("white") }}
                          className="gap-2 text-destructive hover:text-destructive"
                        >
                          <X className="h-4 w-4" /> Clear
                        </Button>
                      )}
                    </div>

                    {/* Hidden file input */}
                    <input
                      ref={bgFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleBgFileUpload}
                    />

                    {/* Live webcam feed */}
                    {showWebcamCapture && (
                      <div className="space-y-2">
                        <video
                          ref={videoRef}
                          autoPlay
                          muted
                          playsInline
                          className="w-full max-h-52 rounded-lg object-cover border"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={captureWebcamPhoto}
                          disabled={isUploadingBg}
                          className="w-full gap-2"
                        >
                          {isUploadingBg ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                          Capture as Background
                        </Button>
                      </div>
                    )}

                    {/* Off-screen canvas for frame capture */}
                    <canvas ref={canvasRef} className="hidden" />

                    {/* Preview uploaded/captured image */}
                    {customBgUrl && (
                      <div className="relative w-full h-28 rounded-lg overflow-hidden border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={customBgUrl} alt="Custom background preview" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                          <Badge className="bg-primary text-primary-foreground">Custom Background Active</Badge>
                        </div>
                      </div>
                    )}

                    {!customBgUrl && !showWebcamCapture && !isUploadingBg && (
                      <p className="text-xs text-muted-foreground">
                        Upload a JPG, PNG, or WebP image to use as your video background, or use your webcam to capture a photo.
                      </p>
                    )}
                  </div>
                )}

                {/* Output Orientation */}
                <div className="space-y-3">
                  <Label>Output Orientation</Label>
                  <div className="grid grid-cols-3 gap-3">
                    {OUTPUT_ORIENTATIONS.map((orientation) => {
                      const Icon = orientation.icon
                      return (
                        <div
                          key={orientation.id}
                          onClick={() => setOutputOrientation(orientation.id)}
                          className={cn(
                            "p-4 rounded-lg border-2 cursor-pointer transition-all text-center",
                            outputOrientation === orientation.id
                              ? "border-primary bg-primary/5"
                              : "border-border hover:border-primary/50"
                          )}
                        >
                          <Icon className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                          <p className="font-medium">{orientation.label}</p>
                          <p className="text-xs text-muted-foreground">{orientation.aspect}</p>
                          <p className="text-xs text-muted-foreground">{orientation.description}</p>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Quality Preset */}
                <div className="space-y-3">
                  <Label>Quality Preset</Label>
                  <RadioGroup value={qualityPreset} onValueChange={setQualityPreset}>
                    {QUALITY_PRESETS.map((preset) => (
                      <Label
                        key={preset.id}
                        htmlFor={preset.id}
                        className={cn(
                          "flex items-center gap-4 p-4 rounded-lg border-2 cursor-pointer transition-colors",
                          qualityPreset === preset.id
                            ? "border-primary bg-primary/5"
                            : "border-border hover:border-primary/50"
                        )}
                      >
                        <RadioGroupItem value={preset.id} id={preset.id} />
                        <div>
                          <p className="font-medium">{preset.label}</p>
                          <p className="text-sm text-muted-foreground">{preset.description}</p>
                        </div>
                        {preset.id === "1080p" && (
                          <Badge variant="secondary" className="ml-auto">Recommended</Badge>
                        )}
                      </Label>
                    ))}
                  </RadioGroup>
                </div>

                {/* Branding Preset (optional) */}
                {brandingPresets.length > 0 && (
                  <div className="space-y-3">
                    <Label>Branding Preset (Optional)</Label>
                    <Select
                      value={brandingPresetId || "__none__"}
                      onValueChange={(v) => setBrandingPresetId(v === "__none__" ? "" : v)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select a branding preset" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">No branding</SelectItem>
                        {brandingPresets.map((preset) => (
                          <SelectItem key={preset.id} value={preset.id}>
                            <div className="flex items-center gap-2">
                              <Palette className="h-4 w-4" />
                              {preset.preset_name}
                              {preset.is_default && <Badge variant="outline" className="text-xs">Default</Badge>}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Cinematic touches — intro / outro / b-roll from the brokerage
                    stock library. Entirely optional. */}
                {brokerage?.id && (
                  <div className="pt-4 border-t">
                    <BrollPicker
                      brokerageId={brokerage.id}
                      videoType={aiScriptVideoType}
                      value={brollSelection}
                      onChange={setBrollSelection}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Step 4: Review & Generate */}
            {currentStep === 4 && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-semibold mb-2">Review & Generate</h2>
                  <p className="text-muted-foreground">
                    Review your settings and generate your video
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Script Summary */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        Script
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm line-clamp-4">{activeScript}</p>
                      <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
                        <span>{wordCount} words</span>
                        <span>~{estimatedDuration}s</span>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Avatar & Voice Summary */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <User className="h-4 w-4" />
                        Presenter
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm">
                        <strong>Avatar:</strong>{" "}
                        {selectedDidAssetId === "photo"
                          ? "Photo avatar"
                          : didAvatarAssets.find(a => a.id === selectedDidAssetId)?.label || "Selected avatar"}
                      </p>
                      <p className="text-sm">
                        <strong>Voice:</strong>{" "}
                        {(() => {
                          const chosen = [...voiceOptions.voiceClones, ...voiceOptions.standardVoices]
                            .find(v => v.id === selectedElevenLabsVoiceId)
                          if (!chosen) return "No voice selected"
                          return chosen.type === "clone" ? `${chosen.name} (your voice)` : `${chosen.name} (assistant voice)`
                        })()}
                      </p>
                    </CardContent>
                  </Card>

                  {/* Style Summary */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Palette className="h-4 w-4" />
                        Style
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm">
                        <strong>Background:</strong> {backgroundStyle === "library"
                          ? (bgLibrary?.find(b => b.url === libraryBgUrl)?.name ?? "Library Image")
                          : BACKGROUND_STYLES.find(b => b.id === backgroundStyle)?.label}
                      </p>
                      <p className="text-sm">
                        <strong>Orientation:</strong> {OUTPUT_ORIENTATIONS.find(o => o.id === outputOrientation)?.label} ({OUTPUT_ORIENTATIONS.find(o => o.id === outputOrientation)?.aspect})
                      </p>
                    </CardContent>
                  </Card>

                  {/* Quality Summary */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <Monitor className="h-4 w-4" />
                        Output
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm">
                        <strong>Quality:</strong> {QUALITY_PRESETS.find(q => q.id === qualityPreset)?.label}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Estimated render time: 5-15 minutes
                      </p>
                    </CardContent>
                  </Card>
                </div>

                {/* Compliance Notice */}
                <Alert>
                  <Shield className="h-4 w-4" />
                  <AlertTitle>Checked before it&apos;s posted</AlertTitle>
                  <AlertDescription>
                    Your script is checked for compliance and the finished video waits in the approval queue. Nothing is posted until it is approved.
                  </AlertDescription>
                </Alert>

                {/* Generate Button */}
                <Button
                  onClick={handleGenerateVideo}
                  disabled={isSubmitting}
                  className="w-full"
                  size="lg"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                      Submitting…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-5 w-5 mr-2" />
                      Generate Video
                    </>
                  )}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Navigation — not shown while a self-contained start (describe / teammate) is open: each has its own button. */}
        {currentStep < 4 && startWith === "purpose" && (
          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              onClick={() => setCurrentStep((s) => Math.max(0, s - 1))}
              disabled={currentStep === 0}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Button>

            <Button onClick={() => setCurrentStep((s) => s + 1)} disabled={!canProceed()}>
              {currentStep === 0 ? "Continue to script" : "Next"}
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        )}

        {currentStep === 4 && (
          <div className="flex items-center justify-start">
            <Button
              variant="outline"
              onClick={() => setCurrentStep((s) => Math.max(0, s - 1))}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
