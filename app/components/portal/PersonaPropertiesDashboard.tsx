"use client"

import { useRef, useState, useTransition, type ReactNode } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Home, Heart, Calendar, MapPin, TrendingUp, DollarSign, Building, Search,
  Sparkles, Filter, Calculator, CheckCircle2, X,
  Users, MessageSquare, ThumbsUp, ThumbsDown, Minus, Loader2, Target, BarChart3, Mic, Bed, Bath, Square, CheckCircle,
  Lightbulb, AlertCircle, User, Pencil, Save
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { FitBadge } from "@/app/components/portal/FitBadge"
import { HomeCover, type TenantMark } from "@/app/components/portal/HomeCover"
// `unsaveProperty` MERGED IN from the deleted /properties/saved duplicate — see
// the tombstone above the Saved tab below. It was that page's only caller.
import { smartSearch, saveProperty, unsaveProperty } from "@/app/actions/idx-search"
import { requestShowing } from "@/app/actions/showings"
import { updatePropertyAlert } from "@/app/actions/property-alerts/alert-actions"
import { submitPropertyFeedback } from "@/app/actions/portal-lifetime"
import { analyzeInvestmentProperty, compareMortgageScenarios } from "@/app/actions/calculators"
import Link from "next/link"
import {
  interestBandLabel,
  withFeedback,
  type PortalInterestBand,
  type PortalShowingRow,
} from "@/lib/portal/portal-showing-feed"
// ── §1.2 — THE MISSING HALF OF THE `dataKey` MECHANISM ───────────────────────
// getPersonaWidgets resolves every persona widget's `dataKey` against the
// contact's metadata and formatWidgetValue renders it. Both have existed since
// the persona config was written, both are exported from lib/portal/index.ts —
// and until this import NOTHING IN THE TREE CALLED EITHER. The consequence was
// not "two keys look writerless": it was that not one of the 48 widgets across
// all 16 personas had ever rendered, on any portal, for any client. The two keys
// a census flagged (`memory_video_requested`, `years_in_home`) are both the
// `senior` persona's; they were not special, they were two of forty-eight.
// (Counts are DERIVED and printed by test:persona-widget-render, not pinned.)
// The inputs were already here — app/portal/[contactId]/properties/page.tsx has
// been computing `customFields` off contacts.metadata and passing it in beside
// `personaConfig` for exactly this. Only the render site was missing.
import { getPersonaWidgets, formatWidgetValue, getInvestorCriteria, investorCriteriaAsks } from "@/lib/portal/persona-config"
// WAVE 159 round QZ (lanes FE, FQ3): the facts this page prints, each read in ONE place — beds/baths under either spelling, the
// one showing-request verb, the budget / areas the buyer already gave, and every fit judged against them (portal-facts.ts).
import { bedsBathsOf, buyerCriteria, buyerSearchFacts, buyerSearchSuggestions, fillWidgetsFromSearchFacts, homeFitForBuyer, SHOWING_REQUEST_VERB } from "@/app/components/features/portal/portal-facts"

/** Tab-strip columns by tab count — literal classes (so Tailwind sees them); 4 tabs take two rows on a phone instead of
 *  squeezing "Smart Matches" into "Saved Homes" at 390 px (wave 159 round QZ, lane FE). */
const TAB_GRID: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-2 sm:grid-cols-4" }

interface PersonaPropertiesDashboardProps {
  contact: any
  customFields: Record<string, any>
  persona: string
  personaConfig: any
  savedProperties: any[]
  /** THE ONE portal showing shape — lib/portal/portal-showing-feed.ts:88. Typed
   *  (not `any[]`) precisely because `any[]` is what let three tabs read five
   *  fields that no row has ever carried. */
  showings: PortalShowingRow[]
  offers: any[]
  propertyAlerts: any[]
  propertyInterests: any[]
  contactId: string
  comingSoonListings?: Array<{
    id: string
    address: string
    city: string
    state: string
    list_price: number | null
    bedrooms: number | null
    bathrooms: number | null
    sqft: number | null
    lifecycle_stage?: string | null
    zip?: string | null
    /** A deal is in escrow on it (lib/kernel/portal.ts portalListingsInEscrow — the stage lags the deal). Lane XB. */
    under_contract?: boolean
  }>
  recommendedProperties?: Array<{
    id: string
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    list_price: number | null
    bedrooms: number | null
    bathrooms: number | null
    sqft: number | null
    status: string | null
  }>
  /** The persona's order for recommendedProperties and its ONE next step (lib/portal/persona-config.ts
   *  planPersonaRecommendations — wave 159 round Z, lane ZD3, P11). null when there were no recommendations. */
  recommendationPlan?: { lens: string; goal?: string | null; personalized?: boolean; orderedBy: string; nextStep: { label: string; why: string; href: string | null }; asks: string[]; capRateNote?: string | null } | null
  portalView?: string
  buyerSmartSearches?: Array<{
    id: string
    alert_name: string | null
    bedrooms_min: number | null
    bathrooms_min: number | null
    min_price: number | null
    max_price: number | null
    zip_codes: string[] | null
    cities: string[] | null
    property_types: string[] | null
    frequency: string | null
    is_active: boolean
    last_run_at: string | null
    last_match_count: number | null
  }>
  buyerInferredPrefs?: {
    inferred_min_price: number | null
    inferred_max_price: number | null
    inferred_beds_min: number | null
    inferred_baths_min: number | null
    inferred_cities: string[] | null
    inferred_zip_codes: string[] | null
    inferred_property_types: string[] | null
    inferred_must_have_features: string[] | null
    confidence_score: number | null
  } | null
  sellerListing?: {
    id: string
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    list_price: number | null
    bedrooms: number | null
    bathrooms: number | null
    sqft: number | null
    lifecycle_stage: string | null
    status: string | null
    showing_count: number | null
    mls_number: string | null
    listing_date: string | null
  } | null
  brand?: TenantMark | null // the tenant's mark for a home with no photo (a titled cover, HomeCover.tsx) — plain data
  /** The contact's own agent's first name — whom a match card with no photo says to ask ("Photos coming — ask Jordan"). */
  agentFirstName?: string | null
  /** The page's "Compare your finalists" card (properties/page.tsx). Drawn UNDER the matched homes it compares, in the matches
   *  tab (wave 159 round QZ, lane XB — F09: it sat above them); a persona with no matches tab gets it above the tabs, as before. */
  compareSlot?: ReactNode
}

// Persona-specific tab configurations
const PERSONA_TAB_CONFIG: Record<string, { tabs: string[]; labels: Record<string, string> }> = {
  investor: {
    tabs: ["deals", "analysis", "portfolio", "pipeline"],
    labels: {
      deals: "Deal Flow",
      analysis: "Investment Analysis", 
      portfolio: "My Portfolio",
      pipeline: "Deal Pipeline"
    }
  },
  first_time_buyer: {
    tabs: ["matches", "saved", "family", "mortgage"],
    labels: {
      matches: "Smart Matches",
      saved: "Saved Homes",
      family: "Family Search",
      mortgage: "Affordability"
    }
  },
  military_buyer: {
    tabs: ["matches", "saved", "va_homes", "relocation"],
    labels: {
      matches: "Smart Matches",
      saved: "Saved Homes",
      va_homes: "VA-Approved",
      relocation: "PCS Relocation"
    }
  },
  luxury_buyer: {
    tabs: ["exclusive", "saved", "showings", "lifestyle"],
    labels: {
      exclusive: "Exclusive Listings",
      saved: "Curated Collection",
      showings: "Private Viewings",
      lifestyle: "Lifestyle Match"
    }
  },
  relocating_buyer: {
    tabs: ["matches", "saved", "virtual", "neighborhood"],
    labels: {
      matches: "Smart Matches",
      saved: "Saved Homes",
      virtual: "Virtual Tours",
      neighborhood: "Area Explorer"
    }
  },
  empty_nester: {
    tabs: ["matches", "saved", "downsizing", "communities"],
    labels: {
      matches: "Right-Size Homes",
      saved: "Saved Homes",
      downsizing: "Downsizing Tools",
      communities: "55+ Communities"
    }
  },
  divorce: {
    tabs: ["matches", "saved", "showings", "activity"],
    labels: {
      matches: "Property Options",
      saved: "Saved Properties",
      showings: "Scheduled Viewings",
      activity: "Activity"
    }
  },
  probate: {
    tabs: ["matches", "saved", "showings", "activity"],
    labels: {
      matches: "Estate Properties",
      saved: "Saved",
      showings: "Viewings",
      activity: "Activity"
    }
  },
  senior: {
    tabs: ["matches", "saved", "communities", "activity"],
    labels: {
      matches: "Suitable Homes",
      saved: "Favorites",
      communities: "Senior Communities",
      activity: "Activity"
    }
  },
  motivated_seller: {
    tabs: ["listing_showings", "feedback", "activity"],
    labels: {
      listing_showings: "My Showings",
      feedback: "Buyer Feedback",
      activity: "Activity"
    }
  },
  upsizing: {
    tabs: ["matches", "saved", "family", "mortgage"],
    labels: {
      matches: "Larger Homes",
      saved: "Saved",
      family: "Family Planning",
      mortgage: "Affordability"
    }
  },
  downsizing: {
    tabs: ["matches", "saved", "downsizing", "communities"],
    labels: {
      matches: "Right-Size Homes",
      saved: "Saved",
      downsizing: "Downsizing Tools",
      communities: "Communities"
    }
  },
  luxury_seller: {
    tabs: ["listing_showings", "feedback", "marketing", "activity"],
    labels: {
      listing_showings: "Private Viewings",
      feedback: "Buyer Feedback",
      marketing: "Marketing Performance",
      activity: "Activity"
    }
  },
  fsbo: {
    tabs: ["listing_showings", "feedback", "activity"],
    labels: {
      listing_showings: "My Showings",
      feedback: "Buyer Feedback",
      activity: "Activity"
    }
  },
  expired: {
    tabs: ["listing_showings", "feedback", "activity"],
    labels: {
      listing_showings: "My Showings",
      feedback: "Buyer Feedback",
      activity: "Activity"
    }
  },
  remote_seller: {
    tabs: ["listing_showings", "feedback", "virtual", "activity"],
    labels: {
      listing_showings: "Scheduled Showings",
      feedback: "Buyer Feedback",
      virtual: "Virtual Tours",
      activity: "Activity"
    }
  },
  repeat_buyer: {
    tabs: ["matches", "saved", "showings", "mortgage"],
    labels: {
      matches: "Smart Matches",
      saved: "Favorites",
      showings: "Showings",
      mortgage: "Financing"
    }
  },
  default: {
    tabs: ["matches", "saved", "showings", "activity"],
    labels: {
      matches: "Smart Matches",
      saved: "Saved Homes",
      showings: "Showings",
      activity: "Activity"
    }
  }
}

export default function PersonaPropertiesDashboard({
  contact,
  customFields,
  persona,
  personaConfig,
  savedProperties,
  showings,
  offers,
  propertyAlerts,
  propertyInterests,
  contactId,
  comingSoonListings = [],
  recommendedProperties = [],
  recommendationPlan = null,
  portalView,
  buyerSmartSearches = [],
  buyerInferredPrefs = null,
  sellerListing = null,
  brand = null,
  agentFirstName = null,
  compareSlot = null,
}: PersonaPropertiesDashboardProps) {
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()

  // The showings a seller's feedback surfaces are about: somebody left prose OR a
  // verdict rung. Computed once — three tabs used to recompute
  // `showings.filter((s) => s.buyer_feedback)`, on a field no row carried.
  const showingsWithFeedback = withFeedback(showings ?? [])
  /** Share of rated showings in one band, as a whole percent. 0 when none are rated. */
  const feedbackShare = (band: PortalInterestBand) => {
    const rated = showingsWithFeedback.filter((s) => s.interestBand !== null)
    if (rated.length === 0) return 0
    return Math.round((rated.filter((s) => s.interestBand === band).length / rated.length) * 100)
  }


  // ── REMOVE-FROM-SAVED (merged from the deleted /properties/saved) ──────────
  // The server hands `savedProperties` down as a prop, so a removal is reflected
  // by hiding the row locally until the server component re-renders. A SET of
  // removed keys (rather than a copy of the list in state) is deliberate: it
  // composes with the fresh prop that arrives after `unsaveProperty`'s
  // revalidatePath, instead of pinning a stale snapshot.
  //
  // The key is the mls_number, because that is the column `unsaveProperty`
  // deletes on. A saved row with no mls_number cannot be removed by that action
  // at all, so its button is not rendered rather than shown and broken.
  const [removedSavedMls, setRemovedSavedMls] = useState<Set<string>>(new Set())
  const [removingMls, setRemovingMls] = useState<string | null>(null)
  const visibleSavedProperties = (savedProperties ?? []).filter(
    (p: any) => !(p?.mls_number && removedSavedMls.has(String(p.mls_number))),
  )
  // Lane FQ3: the buyer's budget and areas read ONCE (buyerCriteria, as the page does for the compare card); minus homes passed on.
  const criteria = buyerCriteria({ smartSearches: buyerSmartSearches, inferredPrefs: buyerInferredPrefs })
  const matchHomes = visibleSavedProperties.filter((p: any) => p?.dismissed !== true)
  // Lane XB: how many of them the board shows under contract (each card says so; the banner above them counts them).
  const underContractCount = matchHomes.filter((p: any) => p?.market?.underContract === true).length

  const handleUnsave = (mlsNumber: string) => {
    setRemovingMls(mlsNumber)
    startTransition(async () => {
      // supabase-js RESOLVES a refusal — `unsaveProperty` already destructures
      // { data, error } and refuses a zero-row delete rather than reporting
      // success, so the ONLY correct thing to do here is read result.success.
      // Dropping the card unconditionally is the exact bug its docblock records.
      const result = await unsaveProperty({ contactId, mlsNumber })
      setRemovingMls(null)
      if (!result.success) {
        toast({
          title: "Could not remove",
          description: result.error ?? "That property is still in your saved list.",
          variant: "destructive",
        })
        return
      }
      setRemovedSavedMls((prev) => new Set(prev).add(mlsNumber))
      toast({ title: "Removed", description: result.message ?? "Property removed from saved" })
    })
  }

  // Get persona-specific tabs
  const tabConfig = PERSONA_TAB_CONFIG[persona] || PERSONA_TAB_CONFIG.default
  const [activeTab, setActiveTab] = useState(tabConfig.tabs[0])
  // The "N Saved" / "N Showings" counts open their own tab: the tab bar sits half way down the page, and a count that
  // looked like a chip and did nothing read as a third, dead way to reach showings (wave 159 round QZ, lane SC3).
  const tabsRef = useRef<HTMLDivElement>(null)
  const openTab = (tab: string) => {
    setActiveTab(tab)
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  
  // Search state
  const [naturalQuery, setNaturalQuery] = useState("")
  const [searchResults, setSearchResults] = useState<any[]>([])
  const [extractedFilters, setExtractedFilters] = useState<any>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [voiceListening, setVoiceListening] = useState(false)
  

  
  // Property rating state
  const [showRatingDialog, setShowRatingDialog] = useState(false)
  const [selectedProperty, setSelectedProperty] = useState<any>(null)
  // TOMBSTONE (orphan doctrine §1.3, unread-state-census) — a separate 1-5
  // `propertyRating` star input was declared here but never rendered or read.
  // The functionality already lives at the vote buttons below: submitting
  // "love"/"like"/"neutral"/"dislike"/"pass" is converted to the same 1-5
  // scale server-side by the INTEREST map in the survivor,
  // app/actions/portal-lifetime.ts::submitPropertyFeedback (~line 914), so a
  // second numeric rating would duplicate what the vote already records.
  const [propertyVote, setPropertyVote] = useState<string>("neutral")
  const [ratingComments, setRatingComments] = useState("")
  
  // Showing request state
  const [showShowingDialog, setShowShowingDialog] = useState(false)
  const [showingDate, setShowingDate] = useState("")
  const [showingTime, setShowingTime] = useState("")
  const [showingNotes, setShowingNotes] = useState("")

  // Edit search criteria state
  const [editingAlertId, setEditingAlertId] = useState<string | null>(null)
  const [editAlertForm, setEditAlertForm] = useState<{
    min_price: string; max_price: string; bedrooms_min: string; bathrooms_min: string; cities: string
  }>({ min_price: "", max_price: "", bedrooms_min: "", bathrooms_min: "", cities: "" })
  const [savingAlert, setSavingAlert] = useState(false)

  // Refine state — "Refine" beside the result count had no handler at all, so
  // the only way to narrow a result set was to retype the whole sentence.
  // smartSearch takes one natural-language string, so a refinement is expressed
  // the way the interpreter actually accepts it: appended to the query and
  // re-run. The AI-interpreted filter chips below then show the REAL filters
  // the action extracted.
  const [showRefine, setShowRefine] = useState(false)
  const [refineForm, setRefineForm] = useState({ maxPrice: "", minBeds: "", mustHave: "" })
  const [isRefining, setIsRefining] = useState(false)

  // Investment analysis state — both calculators below printed HARDCODED
  // percentages ("5.04%", "6.72%") beside UNCONTROLLED inputs. Nothing the
  // investor typed reached anything, and the number on screen was invented
  // financial advice. One analysis now feeds both cards, because
  // analyzeInvestmentProperty returns cap rate AND cash-on-cash from the same
  // inputs — they are two views of one deal, not two calculators.
  const [dealForm, setDealForm] = useState({
    purchasePrice: "",
    monthlyRent: "",
    monthlyExpenses: "",
    downPaymentPercent: "",
    interestRate: "",
    termYears: "",
  })
  const [dealMetrics, setDealMetrics] = useState<any>(null)
  const [dealAnalysis, setDealAnalysis] = useState<any>(null)
  const [dealError, setDealError] = useState<string | null>(null)
  const [capPending, setCapPending] = useState(false)
  const [cocPending, setCocPending] = useState(false)

  // Affordability/payment state — "Calculate Monthly Payment" had no handler
  // and the four inputs were uncontrolled, so the form collected nothing.
  const [mortgageForm, setMortgageForm] = useState({
    homePrice: "",
    downPaymentPercent: "",
    interestRate: "",
    termYears: "",
  })
  const [mortgageResult, setMortgageResult] = useState<any>(null)
  const [mortgageError, setMortgageError] = useState<string | null>(null)
  const [mortgagePending, setMortgagePending] = useState(false)

  // Investor-specific: investment criteria — sourced from contacts.metadata
  // (passed in as customFields), through the ONE accessor.
  // TOMBSTONE (§1.1, spelling merge): three hand-picked reads of
  // customFields?.target_cap_rate / investment_strategy / portfolio_size lived
  // here — a second spelling of the same three dataKeys getPersonaWidgets
  // resolves for the "At a glance" strip. Survivor:
  // lib/portal/persona-config.ts getInvestorCriteria (+ INVESTOR_CRITERIA_KEYS),
  // so the widget strip and the cap-rate arithmetic below can never read
  // different keys. The arithmetic itself (meetsTarget etc.) stays HERE — it
  // was never a duplicate of the display strip.
  // WAVE 159 round Z (lane ZD3, P11): a criterion the investor has not stated is null and ASKED — never shown as a
  // defaulted 7% / "Buy and Hold" goal of theirs. The ask goes to the journey's investment-criteria form.
  const { targetCapRate, investmentStrategy, portfolioSize, missing: investorMissing } = getInvestorCriteria(customFields)
  const investorAskHref = `/portal/${contactId}/journey`

  // AI Smart Search handler
  // `spokenQuery` lets the voice control run the search with the transcript it
  // just captured — setNaturalQuery() has not flushed yet at that point, so
  // reading state here would search the PREVIOUS query.
  const handleSmartSearch = async (spokenQuery?: string) => {
    const query = (spokenQuery ?? naturalQuery).trim()
    if (!query) return

    setIsSearching(true)
    try {
      const result = await smartSearch({
        naturalLanguageQuery: query,
        contactId: contactId,
      })
      
      if (result.success) {
        setSearchResults(result.properties || [])
        setExtractedFilters(result.filters)
        toast({
          title: "Search Complete",
          description: `Found ${result.properties?.length || 0} properties matching your criteria`,
        })
      } else {
        toast({
          title: "Search Failed",
          description: result.error,
          variant: "destructive",
        })
      }
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to search properties",
        variant: "destructive",
      })
    } finally {
      setIsSearching(false)
    }
  }

  // Voice search — the mic button in the search box had no handler at all, so
  // the one control the persona dashboard advertises as "Voice search" did
  // nothing. Uses the browser's Web Speech API (the same API the internal AI
  // assistant already drives) and feeds the transcript straight into the same
  // smartSearch capability the typed box uses. No new backend: the capability
  // is the browser's, and it either exists or is reported as missing.
  const handleVoiceSearch = () => {
    if (typeof window === "undefined") return
    const SR: any =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!SR) {
      toast({
        title: "Voice search is not available in this browser",
        description: "This browser does not expose the Web Speech API. Type your search instead.",
        variant: "destructive",
      })
      return
    }

    const recognition = new SR()
    recognition.continuous = false
    recognition.interimResults = false
    recognition.lang = "en-US"

    setVoiceListening(true)
    recognition.onresult = (e: any) => {
      const transcript = Array.from(e.results ?? [])
        .map((r: any) => r[0]?.transcript ?? "")
        .join(" ")
        .trim()
      setVoiceListening(false)
      if (!transcript) return
      setNaturalQuery(transcript)
      void handleSmartSearch(transcript)
    }
    // Report what the browser actually said went wrong — do not guess a cause
    // (no microphone / permission denied / no speech are all possible here).
    recognition.onerror = (e: any) => {
      setVoiceListening(false)
      toast({
        title: "Voice search stopped",
        description: e?.error
          ? `The browser reported: ${e.error}`
          : "The browser ended the recording before anything was captured.",
        variant: "destructive",
      })
    }
    recognition.onend = () => setVoiceListening(false)
    recognition.start()
  }

  // Handle saving property
  const handleSaveProperty = async (property: any) => {
    startTransition(async () => {
      const result = await saveProperty({
        contactId,
        mlsNumber: property.mlsNumber,
        propertyData: property,
      })
      
      if (result.success) {
        toast({
          title: result.alreadySaved ? "Already Saved" : "Property Saved",
          description: result.message,
        })
      } else {
        toast({
          title: "Error",
          description: result.error,
          variant: "destructive",
        })
      }
    })
  }

  // Handle showing request
  const handleRequestShowing = async () => {
    if (!selectedProperty || !showingDate || !showingTime) return
    
    startTransition(async () => {
      try {
        const result = await requestShowing({
          contactId,
          mlsNumber:       selectedProperty.mlsNumber,
          propertyAddress: selectedProperty.address,
          propertyCity:    (selectedProperty as any).city,
          propertyState:   (selectedProperty as any).state,
          listPrice:       (selectedProperty as any).list_price ?? (selectedProperty as any).price,
          primaryPhotoUrl: (selectedProperty as any).primary_photo_url ?? (selectedProperty as any).photo_url,
          source:          'buyer_portal',
          preferredDates:  [{ date: showingDate, time: showingTime }],
          clientNotes:     showingNotes,
        })
        
        if (result.success) {
          toast({
            title: "Showing Requested",
            description: "Your agent will confirm the showing time shortly.",
          })
          setShowShowingDialog(false)
          setShowingDate("")
          setShowingTime("")
          setShowingNotes("")
        }
      } catch (error) {
        toast({
          title: "Error",
          description: "Failed to request showing",
          variant: "destructive",
        })
      }
    })
  }

  const handleSaveAlertCriteria = async () => {
    if (!editingAlertId) return
    setSavingAlert(true)
    try {
      const updates: Record<string, any> = {}
      if (editAlertForm.min_price) updates.min_price = Number(editAlertForm.min_price.replace(/\D/g, ""))
      if (editAlertForm.max_price) updates.max_price = Number(editAlertForm.max_price.replace(/\D/g, ""))
      if (editAlertForm.bedrooms_min) updates.bedrooms_min = Number(editAlertForm.bedrooms_min)
      if (editAlertForm.bathrooms_min) updates.bathrooms_min = Number(editAlertForm.bathrooms_min)
      if (editAlertForm.cities) updates.cities = editAlertForm.cities.split(",").map((s) => s.trim()).filter(Boolean)

      const result = await updatePropertyAlert(editingAlertId, updates)
      if (result.success) {
        toast({ title: "Search Updated", description: "Your search criteria have been saved." })
        setEditingAlertId(null)
      } else {
        toast({ title: "Error", description: result.error ?? "Failed to save", variant: "destructive" })
      }
    } finally {
      setSavingAlert(false)
    }
  }

  // Open the criteria editor on the buyer's saved search. The investor tab set
  // has no "matches" tab, so "Adjust Criteria" on the Deal Flow header was the
  // ONLY route an investor had to this editor — and it was wired to nothing.
  const openAlertEditor = (alert: any) => {
    setEditingAlertId(editingAlertId === alert.id ? null : alert.id)
    setEditAlertForm({
      min_price: alert.min_price ? String(alert.min_price) : "",
      max_price: alert.max_price ? String(alert.max_price) : "",
      bedrooms_min: alert.bedrooms_min ? String(alert.bedrooms_min) : "",
      bathrooms_min: alert.bathrooms_min ? String(alert.bathrooms_min) : "",
      cities: (alert.cities ?? []).join(", "),
    })
  }

  // The investor's saved search — prefer an active one, else the most recent.
  const investorAlert =
    propertyAlerts.find((a: any) => a.is_active) ?? propertyAlerts[0] ?? null

  // Re-run the search with the refinement appended to the buyer's own words.
  const handleRefineSearch = async () => {
    const clauses: string[] = []
    const maxPrice = Number(refineForm.maxPrice.replace(/[^0-9.]/g, ""))
    const minBeds = Number(refineForm.minBeds)
    if (Number.isFinite(maxPrice) && maxPrice > 0) clauses.push(`under $${Math.round(maxPrice).toLocaleString()}`)
    if (Number.isFinite(minBeds) && minBeds > 0) clauses.push(`at least ${minBeds} bedrooms`)
    if (refineForm.mustHave.trim()) clauses.push(`must have ${refineForm.mustHave.trim()}`)

    if (clauses.length === 0) {
      toast({
        title: "Nothing to refine",
        description: "Add a price cap, a bedroom minimum, or a must-have first.",
      })
      return
    }

    const refinedQuery = [naturalQuery.trim(), clauses.join(", ")].filter(Boolean).join(", ")
    setIsRefining(true)
    try {
      const result = await smartSearch({
        naturalLanguageQuery: refinedQuery,
        contactId: contactId,
      })
      if (result.success) {
        setNaturalQuery(refinedQuery)
        setSearchResults(result.properties || [])
        setExtractedFilters(result.filters)
        setShowRefine(false)
        toast({
          title: "Search Refined",
          description: `${result.properties?.length || 0} properties match the narrowed criteria`,
        })
      } else {
        toast({ title: "Refine Failed", description: result.error, variant: "destructive" })
      }
    } catch {
      toast({ title: "Error", description: "Failed to refine your search", variant: "destructive" })
    } finally {
      setIsRefining(false)
    }
  }

  // Run the real investment analysis. Both Calculate buttons call this — the
  // flag argument only decides which button shows the spinner.
  const runInvestmentAnalysis = async (setPending: (v: boolean) => void) => {
    const purchasePrice = Number(dealForm.purchasePrice.replace(/[^0-9.]/g, ""))
    const monthlyRent = Number(dealForm.monthlyRent.replace(/[^0-9.]/g, ""))
    const monthlyExpenses = Number(dealForm.monthlyExpenses.replace(/[^0-9.]/g, ""))
    const downPaymentPercent = Number(dealForm.downPaymentPercent)
    const interestRate = Number(dealForm.interestRate)
    const loanTermYears = Number(dealForm.termYears)

    if (!(purchasePrice > 0) || !(monthlyRent > 0) || !(monthlyExpenses >= 0)) {
      setDealError("Enter a purchase price, gross monthly rent, and monthly expenses.")
      return
    }
    if (!(downPaymentPercent > 0) || !(interestRate > 0) || !(loanTermYears > 0)) {
      setDealError("Enter your down payment percentage, interest rate and loan term — all three drive the return.")
      return
    }

    setPending(true)
    setDealError(null)
    try {
      const result = await analyzeInvestmentProperty({
        purchasePrice,
        downPaymentPercent,
        interestRate,
        estimatedRent: monthlyRent,
        // The form collects ONE monthly operating-expense figure. hoaFees is the
        // analyzer's only monthly-denominated expense slot, so the figure goes
        // there whole and the itemized slots stay at zero — nothing is split,
        // guessed, or padded on the investor's behalf.
        propertyTaxes: 0,
        insurance: 0,
        hoaFees: monthlyExpenses,
        maintenanceReserve: 0,
        vacancyRate: 0,
        loanTermYears,
      })
      if (!result.success || !result.financial_metrics) {
        setDealError("The analysis could not be completed. Please try again.")
        return
      }
      setDealMetrics(result.financial_metrics)
      setDealAnalysis((result as any).analysis ?? null)
    } catch {
      setDealError("The analysis could not be completed. Please try again.")
    } finally {
      setPending(false)
    }
  }

  // Monthly payment on the terms the buyer actually entered. compareMortgageScenarios
  // is the action whose inputs match this form (price, down payment, rate, term);
  // calculateAffordability works backwards from income, which this form never asks for.
  const handleCalculateMonthlyPayment = async () => {
    const homePrice = Number(mortgageForm.homePrice.replace(/[^0-9.]/g, ""))
    const downPaymentPercent = Number(mortgageForm.downPaymentPercent)
    const interestRate = Number(mortgageForm.interestRate)
    const termYears = Number(mortgageForm.termYears)

    if (!(homePrice > 0) || !(downPaymentPercent >= 0) || !(interestRate > 0) || !(termYears > 0)) {
      setMortgageError("Enter a home price, down payment %, interest rate, and loan term.")
      return
    }
    if (downPaymentPercent >= 100) {
      setMortgageError("A 100% down payment leaves no loan to calculate.")
      return
    }

    setMortgagePending(true)
    setMortgageError(null)
    try {
      const result = await compareMortgageScenarios({
        loanAmount: homePrice,
        scenarios: [
          {
            name: `${termYears}-year fixed`,
            term: termYears,
            interestRate,
            downPayment: homePrice * (downPaymentPercent / 100),
            loanType: "fixed",
          },
        ],
      })
      if (!result.success || !result.comparisons?.length) {
        setMortgageError("The payment could not be calculated. Please try again.")
        return
      }
      setMortgageResult(result.comparisons[0])
    } catch {
      setMortgageError("The payment could not be calculated. Please try again.")
    } finally {
      setMortgagePending(false)
    }
  }

  // Handle property rating (placeholder - functionality to be implemented)
  const handleRateProperty = async () => {
    if (!selectedProperty) return

    // This used to toast "Your feedback has been recorded" and close, calling
    // nothing at all — the buyer's vote AND their comment were both discarded.
    // It now writes property_feedback, which is the same table the agent-side
    // preference learner reads, so a portal rating actually teaches the match
    // engine instead of evaporating.
    startTransition(async () => {
      const result = await submitPropertyFeedback({
        contactId,
        propertyId: selectedProperty.id,
        vote: propertyVote as "love" | "like" | "neutral" | "dislike" | "pass",
        comments: ratingComments,
      })
      if (!result.success) {
        toast({
          title: "Rating not saved",
          description: result.error ?? "Please try again.",
          variant: "destructive",
        })
        return
      }
      toast({ title: "Rating saved", description: "Your agent can see this now." })
      setRatingComments("")
      setPropertyVote("neutral")
      setShowRatingDialog(false)
    })
  }

  // TOMBSTONE (wave 156, lane 156H, round 2) — `calculateInvestmentMetrics` stood here: every listing card showed a cap rate,
  // cash-on-cash and cash flow computed from an invented rent (0.7% of price), a 40% expense ratio, 25% down, a 6.5% rate and —
  // when the listing had no price — a $500,000 price. None of it was the investor's or the property's. SURVIVOR: the deal analyzer
  // on this page (analyzeInvestmentProperty, the investor's own rent / expenses / rate / term) and the engine's
  // "investor_cash_flow" (lib/calculators/engine.ts). A card shows no investment figure it cannot source.
  const calculateInvestmentMetrics = (_property: unknown): { estimatedRent: number; capRate: string; cashOnCash: string; monthlyCashFlow: number; meetsTarget: boolean } | null => null

  // The "Picked for you" block — ONE rendering for every layout that shows recommendations (the Saved tab and, for an
  // investor, the Deal Flow tab). The order is the persona's rule (planPersonaRecommendations), not a model's choice.
  const renderPickedForYou = () => recommendedProperties.length === 0 ? null : (
      <section className="mb-2">
        <div className="flex items-center gap-2 mb-4">
          <Sparkles className="h-5 w-5 text-primary" />
          <h2 className="text-base font-semibold">Picked for you</h2>
          {/* Only when something she STATED shaped the order (gate PF): a newest-first list is not personalized. */}
          {recommendationPlan?.personalized && <Badge className="bg-primary/10 text-primary text-xs border-0">Personalized</Badge>}
        </div>
        {recommendationPlan && (
          <div className="mb-4 rounded-lg border border-border bg-muted/40 p-3 text-sm">
            <p className="text-muted-foreground">{recommendationPlan.orderedBy}</p>
            <p className="mt-2 font-medium">
              Your next step:{" "}
              {recommendationPlan.nextStep.href
                ? <Link href={recommendationPlan.nextStep.href} className="text-primary underline">{recommendationPlan.nextStep.label}</Link>
                : recommendationPlan.nextStep.label}
            </p>
            <p className="text-xs text-muted-foreground">{recommendationPlan.nextStep.why}</p>
            {/* Gate PF (ZD3 phase 2): what the order could not use because it was never stated is ASKED, and how
                the cap rates were sourced (or why they are held) is said once, above the cards. */}
            {/* The investor's criteria card above already lists her unstated criteria with the link to answer them. */}
          {recommendationPlan.asks.length > 0 && persona !== "investor" && (
              <div className="mt-2">
                <p className="text-xs font-medium">To rank these for you, we need to know:</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground">
                  {recommendationPlan.asks.map((a) => <li key={a}>{a}</li>)}
                </ul>
              </div>
            )}
            {recommendationPlan.capRateNote && <p className="mt-2 text-xs text-muted-foreground">{recommendationPlan.capRateNote}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {recommendedProperties.map((prop: any, i: number) => (
            <div key={prop.id} className="rounded-xl border border-border overflow-hidden hover:shadow-md transition-shadow bg-card">
              {/* The photo, else a TITLED cover — the address over the brokerage's color with its mark (wave 159 round QZ,
                  lane FQ3). It was a grey box with a house glyph; a buyer could not tell one recommended home from the next. */}
              <HomeCover
                photoUrl={prop.primary_image_url ?? null}
                title={prop.address ?? "Recommended home"}
                subtitle={prop.city ?? null}
                brand={brand}
                className="aspect-[4/3]">
                <div className="absolute top-2 left-2">
                  {/* The rank comes from the persona's ordering rule above, so the badge names the rank, not a model. */}
                  <Badge className="bg-primary text-primary-foreground text-xs">{i === 0 ? "Top pick" : `Pick ${i + 1}`}</Badge>
                </div>
              </HomeCover>
              <div className="p-4">
                <p className="font-semibold truncate">{prop.address}</p>
                <p className="text-xl font-bold text-primary">
                  ${prop.list_price?.toLocaleString()}
                </p>
                <p className="text-xs text-muted-foreground">
                  {(() => {
                    const { beds, baths } = bedsBathsOf(prop)
                    return [beds !== null ? `${beds} bd` : null, baths !== null ? `${baths} ba` : null, prop.sqft ? `${prop.sqft.toLocaleString()} sqft` : null].filter(Boolean).join(" · ")
                  })()}
                </p>
                {prop.cap_rate?.status === "sourced" && (
                  <p className="text-xs mt-2"><span className="font-semibold">Cap rate {prop.cap_rate.percent}%</span> <span className="text-muted-foreground">from {prop.cap_rate.basis}</span></p>
                )}
                {/* A held reason differs home by home only when rental income is the stated goal (each home's rent
                    lookup has its own outcome); otherwise the one note above the cards says why none is shown. */}
                {prop.cap_rate?.status === "held" && recommendationPlan?.lens === "investor_income" && (
                  <p className="text-xs mt-2 text-muted-foreground">{prop.cap_rate.reason}</p>
                )}
                {prop.match_reason && (
                  <p className="text-xs text-primary mt-2 font-medium border-l-2 border-primary/40 pl-2">
                    {prop.match_reason}
                  </p>
                )}
                <div className="flex gap-2 mt-3">
                  <Button size="sm" className="flex-1 text-xs" asChild>
                    <Link href={`/portal/${contactId}/properties/${prop.id}`}>View</Link>
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
  )

  // Round QZ pass 6 (lane TB): the "Try:" chips are the buyer's OWN searches first, then price-free, steering-free examples —
  // portal-facts.ts buyerSearchSuggestions. (The inline persona list here offered "3 bedroom near good schools under $400k" beside
  // a $380k–$640k budget: a school-quality steer, and a figure the buyer never gave.)
  const getSearchSuggestions = () => buyerSearchSuggestions({ persona, searches: buyerSmartSearches, targetCapRate })

  // The saved-search criteria editor. Extracted so the investor Deal Flow
  // header can open the SAME editor the matches tab uses — both write through
  // updatePropertyAlert.
  const renderAlertCriteriaEditor = () => (
    <div className="border rounded-lg p-3 space-y-2 bg-muted/30">
      <p className="text-xs font-medium text-muted-foreground">Edit Search Criteria</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs">Min Price</Label>
          <Input
            className="h-7 text-xs"
            value={editAlertForm.min_price}
            onChange={(e) => setEditAlertForm(f => ({ ...f, min_price: e.target.value }))}
            placeholder="$400,000"
          />
        </div>
        <div>
          <Label className="text-xs">Max Price</Label>
          <Input
            className="h-7 text-xs"
            value={editAlertForm.max_price}
            onChange={(e) => setEditAlertForm(f => ({ ...f, max_price: e.target.value }))}
            placeholder="$600,000"
          />
        </div>
        <div>
          <Label className="text-xs">Min Beds</Label>
          <Input
            className="h-7 text-xs"
            type="number"
            min={0}
            value={editAlertForm.bedrooms_min}
            onChange={(e) => setEditAlertForm(f => ({ ...f, bedrooms_min: e.target.value }))}
          />
        </div>
        <div>
          <Label className="text-xs">Min Baths</Label>
          <Input
            className="h-7 text-xs"
            type="number"
            min={0}
            value={editAlertForm.bathrooms_min}
            onChange={(e) => setEditAlertForm(f => ({ ...f, bathrooms_min: e.target.value }))}
          />
        </div>
      </div>
      <div>
        <Label className="text-xs">Cities (comma-separated)</Label>
        <Input
          className="h-7 text-xs"
          value={editAlertForm.cities}
          onChange={(e) => setEditAlertForm(f => ({ ...f, cities: e.target.value }))}
          placeholder="Austin, Cedar Park"
        />
      </div>
      <div className="flex gap-2 pt-1">
        <Button size="sm" className="h-7 text-xs" onClick={handleSaveAlertCriteria} disabled={savingAlert}>
          {savingAlert ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Save className="h-3 w-3 mr-1" />}
          Save
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditingAlertId(null)}>
          Cancel
        </Button>
      </div>
    </div>
  )

  // Render property card based on persona
  const renderPropertyCard = (property: any, showInvestmentMetrics = false) => {
    const investmentMetrics = showInvestmentMetrics ? calculateInvestmentMetrics(property) : null
    // The home against the buyer's OWN budget and areas (lane FQ3): a $758,000 home was badged "77 · Good fit" under a
    // $640,000 budget card. Outside them the stored score is withheld and the card says why ("Over your budget by $118k").
    const fit = homeFitForBuyer({ price: property.list_price ?? property.price, city: property.city, score: property.matchScore ?? property.ai_match_score }, criteria)
    const stored = [property.match_reasons, property.matchReasons].flatMap((r) => (Array.isArray(r) ? r : [])).filter((r): r is string => typeof r === "string" && !/price|budget|afford/i.test(r))
    const reasons = [...new Set([...fit.reasons, ...stored])].slice(0, 3)
    // The card's badges, drawn OVER a photo or IN the compact header row when there is none (wave 159 round QZ, lane FR-D:
    // with no photo the card opened on a ~190 px band of brand color, under a white strip, saying only the address the body
    // repeats). The fit notes and the save / rate buttons sit in the body in both cases.
    const statusBadge = property.daysOnMarket !== undefined ? (
      <Badge className={property.daysOnMarket <= 3 ? 'bg-green-500' : property.daysOnMarket > 30 ? 'bg-amber-500' : 'bg-blue-500'}>
        {property.daysOnMarket <= 3 ? 'New' : property.daysOnMarket > 30 ? 'Motivated' : `${property.daysOnMarket}d`}
      </Badge>
    ) : null
    const capRateBadge = investmentMetrics ? (
      <div className={`rounded-full px-3 py-1 flex items-center gap-1 ${investmentMetrics.meetsTarget ? 'bg-green-700 text-white' : 'bg-amber-700 text-white'}`}>
        <TrendingUp className="w-4 h-4" aria-hidden="true" />
        <span className="font-bold text-sm">{investmentMetrics.capRate}% Cap</span>
      </div>
    ) : null
    const fitScoreBadge = fit.score != null && !investmentMetrics ? <FitBadge score={fit.score} size="sm" /> : null
    // WHAT THE BOARD SAYS (wave 159 round QZ, lane XB): the page hands each saved tenant home its market state
    // (lib/portal/saved-homes.ts savedHomeMarketState — the listing's own status, or under contract when a deal is in escrow on
    // it). 157 Tidewater Drive read "Request a showing" with nothing saying otherwise while the title and lender portals showed it
    // under contract. Anything but "still listed" is now said on the card, and an under-contract home leads with asking the agent.
    const market = property.market as { status: string; words: string; underContract: boolean; takesBackups?: boolean; showingsOpen?: boolean } | null | undefined
    const marketBadge = market && market.status !== "active" && market.words !== "status not reported" ? (
      <Badge className={market.underContract ? "border-amber-200 bg-amber-100 text-amber-900" : "border-slate-200 bg-slate-100 text-slate-700"} data-market-status={market.status}>
        {market.words.charAt(0).toUpperCase() + market.words.slice(1)}
      </Badge>
    ) : null
    const agentName = agentFirstName?.trim() || "your agent"
    return (
      <Card key={property.id || property.mlsNumber} className="gap-0 overflow-hidden py-0 hover:shadow-lg transition-shadow">
        <HomeCover photoUrl={property.listing_photos?.[0] || property.photos?.[0] || property.primary_photo_url || property.image || null}
          title={property.property_address || property.address || "Saved home"} subtitle={property.city ?? null} brand={brand} className="h-48"
          compact={{
            note: `Photos coming — ask ${agentFirstName?.trim() || "your agent"}`,
            aside: marketBadge || fitScoreBadge || capRateBadge || statusBadge ? <div className="flex shrink-0 flex-col items-end gap-1">{marketBadge}{fitScoreBadge}{capRateBadge}{statusBadge}</div> : null,
          }}>
          {fitScoreBadge && <div className="absolute top-3 left-3 bg-white/95 rounded-full shadow-md px-1 py-0.5">{fitScoreBadge}</div>}
          {capRateBadge && <div className="absolute top-3 left-3 shadow-md rounded-full">{capRateBadge}</div>}
          {(marketBadge || statusBadge) && <div className="absolute top-3 right-3 flex flex-col items-end gap-1">{marketBadge}{statusBadge}</div>}
        </HomeCover>
        {/* Pass 12 rescore 3: the body fills the card and the action row (below) sits on its floor, so cards side by side in a
            row line their buttons up — at 1280 the three rows sat at different heights with 150 px of blank under one. */}
        <CardContent className="flex flex-1 flex-col p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xl font-bold">${(property.list_price || property.price || 0).toLocaleString()}</p>
              <p className="text-sm text-muted-foreground flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" />
                {[property.property_address || property.address, property.city].filter(Boolean).join(", ")}
              </p>
            </div>
            {/* Quick Actions */}
            <div className="flex shrink-0 gap-2">
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-full"
                aria-label="Save property" onClick={() => handleSaveProperty(property)}
              >
                <Heart className="w-4 h-4" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-full"
                aria-label="Rate property"
                onClick={() => {
                  setSelectedProperty(property)
                  setShowRatingDialog(true)
                }}
              >
                <ThumbsUp className="w-4 h-4" />
              </Button>
            </div>
          </div>
          {/* Under contract (lane XB): the fact, and the two things the buyer can still do — the agent's word on a backup offer
              (an offer still open on a listing under contract IS a backup offer: app/dashboard/listings/page.tsx, lane TC) or
              similar homes (the saved-home watch's own under-contract notice, lib/property-alerts/saved-home-watch.ts). */}
          {market?.underContract && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-under-contract-note="">
              A buyer&apos;s offer on this home was accepted{market.showingsOpen ? "; it is shown for backup offers only" : " and it is not open for showings while the contract is cleared"}. Ask {agentName} {market.takesBackups ? "about making a backup offer, or about similar homes." : "about similar homes."}
            </p>
          )}
          {/* What rules the home out, named ("Over your budget by $118k", "$13.5k over “Port Wren 3-bed under $560k”"). */}
          {fit.notes.length > 0 && !investmentMetrics && (
            <div className="flex flex-wrap gap-1.5">{fit.notes.map((note) => <span key={note} className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900" data-fit-note="">{note}</span>)}</div>
          )}
          {/* Why it fits — what the buyer's own criteria say for it, then the matcher's reasons (a stored price claim is left
              out: "inside your price range" rode on the $758,000 home). It was one identical "✨ 3+ bedrooms" on every card. */}
          {reasons.length > 0 && !investmentMetrics && (
            <ul className="flex flex-wrap gap-1" aria-label="Why it fits">
              {reasons.map((reason) => <li key={reason} className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"><CheckCircle2 className="h-3 w-3 text-green-600" aria-hidden="true" />{reason}</li>)}
            </ul>
          )}

          {/* WAVE 159 round QZ (lane FE, measured on the running app): every match card printed "bd" and "ba" with NO number
              — it read property.beds / property.baths, and these rows (saved_properties) carry bedrooms / bathrooms. Read through
              the ONE reader (either spelling); an unknown count is left out, never printed bare or as 0. */}
          {(() => {
            const { beds, baths } = bedsBathsOf(property)
            const sqft = Number(property.sqft ?? property.square_feet)
            return (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {beds !== null && (
                  <span className="flex items-center gap-1">
                    <Bed className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    {beds} bd
                  </span>
                )}
                {baths !== null && (
                  <span className="flex items-center gap-1">
                    <Bath className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    {baths} ba
                  </span>
                )}
                {Number.isFinite(sqft) && sqft > 0 && (
                  <span className="flex items-center gap-1">
                    <Square className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    {sqft.toLocaleString()} sqft
                  </span>
                )}
              </div>
            )
          })()}

          {/* Investment Metrics for Investors */}
          {investmentMetrics && (
            <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 rounded-lg">
              <div className="text-center">
                <p className="text-xs text-muted-foreground">Est. Rent</p>
                <p className="font-semibold text-green-600">${investmentMetrics.estimatedRent}/mo</p>
              </div>
              <div className="text-center">
                <p className="text-xs text-muted-foreground">Cash-on-Cash</p>
                <p className={`font-semibold ${Number(investmentMetrics.cashOnCash) > 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {investmentMetrics.cashOnCash}%
                </p>
              </div>
              <div className="text-center">
                <p className="text-xs text-muted-foreground">Cash Flow</p>
                <p className={`font-semibold ${investmentMetrics.monthlyCashFlow > 0 ? 'text-green-600' : 'text-red-600'}`}>
                  ${investmentMetrics.monthlyCashFlow}/mo
                </p>
              </div>
            </div>
          )}

          <div className="mt-auto flex gap-2 pt-2" data-home-card-actions="">
            {market?.underContract && !market.showingsOpen ? (
              // Under contract: the conversation with the agent is the one action. No showing is offered (owner, 2026-12-29);
              // requestShowing refuses one too (lib/transactions/contingency-deadlines.ts readShowingHold).
              <Button className="flex-1" size="sm" asChild>
                <Link href={`/portal/${contactId}/messages`} data-under-contract-ask="">
                  <MessageSquare className="w-4 h-4 mr-2 max-[379px]:hidden" aria-hidden="true" />
                  Ask {agentName}
                </Link>
              </Button>
            ) : (
            <Button
              className="flex-1"
              size="sm"
              onClick={() => {
                setSelectedProperty(property)
                setShowShowingDialog(true)
              }}
            >
              {/* The icon steps aside below 380 px, where it crowded the label against the edge (lane XB, F09 360 note). */}
              <Calendar className="w-4 h-4 mr-2 max-[379px]:hidden" aria-hidden="true" />
              {/* ONE verb for the one action (it opens the showing-request dialog for every persona) — it was "Schedule Tour"
                  here beside "Request Showing" on the Coming Soon cards above. */}
              {SHOWING_REQUEST_VERB}
            </Button>
            )}
            <Button variant="outline" size="sm" asChild className="bg-transparent">
              {/*
                The detail route resolves its row with .eq("id", propertyId)
                against a uuid column. `property.mlsNumber ||` put an MLS number
                there first whenever one existed — which fails the uuid cast, so
                the page found nothing and rendered with the MLS number printed
                where the address belongs and an otherwise empty property. The
                sibling link further down this same file already uses the id;
                this one just had a fallback in the wrong order.
              */}
              <Link href={`/portal/${contactId}/properties/${property.id}`}>
                View Details
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Seller Listing Card — only for brokerage-represented sellers */}
      {sellerListing && (
        <Card className="border-2 border-primary/20 bg-gradient-to-r from-slate-50 to-blue-50/40">
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-4 flex-1 min-w-0">
                <div className="p-3 rounded-xl bg-primary/10 shrink-0">
                  <Home className="w-6 h-6 text-primary" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <h2 className="font-semibold text-base">Your Listing</h2>
                    <Badge
                      className={
                        sellerListing.status === "active"
                          ? "bg-green-100 text-green-700 border-green-200"
                          : sellerListing.status === "pending" || sellerListing.status === "under_contract"
                          ? "bg-amber-100 text-amber-700 border-amber-200"
                          : "bg-blue-100 text-blue-700 border-blue-200"
                      }
                    >
                      {sellerListing.lifecycle_stage || sellerListing.status || "Listed"}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">
                    {[sellerListing.address, sellerListing.city, sellerListing.state]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  <div className="flex flex-wrap items-center gap-4 mt-2 text-sm">
                    {sellerListing.list_price && (
                      <span className="font-bold text-lg">
                        ${sellerListing.list_price.toLocaleString()}
                      </span>
                    )}
                    {sellerListing.bedrooms && (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Bed className="h-3.5 w-3.5" />
                        {sellerListing.bedrooms} bd
                      </span>
                    )}
                    {sellerListing.bathrooms && (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Bath className="h-3.5 w-3.5" />
                        {sellerListing.bathrooms} ba
                      </span>
                    )}
                    {sellerListing.sqft && (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Square className="h-3.5 w-3.5" />
                        {sellerListing.sqft.toLocaleString()} sqft
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-2xl font-bold text-primary">
                  {sellerListing.showing_count ?? 0}
                </p>
                <p className="text-xs text-muted-foreground">Showings</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Tabs - Persona Specific. Round QZ pass 6 (lane TB): THE HOMES FIRST — the matched homes sat under the compare panel,
          the coming-soon row, the budget cards and the search box, a full screen down at every width. They lead the dashboard now
          (under the seller's own listing card, which stays first for a seller); the coming-soon row and the search follow. */}
      {!tabConfig.tabs.includes("matches") && compareSlot}
      <Tabs ref={tabsRef} value={activeTab} onValueChange={setActiveTab} className="space-y-4 scroll-mt-20">
        <TabsList className={`grid h-auto w-full gap-1 ${TAB_GRID[tabConfig.tabs.length] ?? "grid-cols-2 sm:grid-cols-4"}`}>
          {tabConfig.tabs.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="min-h-8 whitespace-normal text-center leading-tight">
              {tabConfig.labels[tab]}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Deals Tab - Investor */}
        {persona === "investor" && (
          <TabsContent value="deals" className="space-y-6">
            {/* Investment Criteria Summary */}
            <Card className="bg-gradient-to-r from-green-50 to-emerald-50 border-green-200">
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    <div className="p-3 rounded-xl bg-white shadow-md">
                      <Target className="w-6 h-6 text-green-600" />
                    </div>
                    <div>
                      <h3 className="font-semibold">Investment Criteria</h3>
                      <p className="text-sm text-muted-foreground">
                        Strategy: {investmentStrategy ?? "not stated"} | Target Cap Rate: {targetCapRate !== null ? `${targetCapRate}%` : "not stated"} | Portfolio: {portfolioSize !== null ? `${portfolioSize} ${portfolioSize === 1 ? "property" : "properties"}` : "not stated"}
                      </p>
                      {investorMissing.length > 0 && (
                        <div className="mt-2 text-xs text-muted-foreground">
                          <p>We will not assume these for you:</p>
                          <ul className="list-disc pl-4">
                            {investorCriteriaAsks(investorMissing).map((q) => (<li key={q}>{q}</li>))}
                          </ul>
                          <Link href={investorAskHref} className="text-green-700 underline font-medium">Tell us your criteria</Link>
                        </div>
                      )}
                      {investorAlert && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Deal alerts: {investorAlert.alert_name || "Saved search"}
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="bg-transparent"
                    onClick={() => {
                      // No saved search means there is nothing to adjust — say so
                      // rather than opening an editor that would write nowhere.
                      if (!investorAlert) {
                        toast({
                          title: "No saved search yet",
                          description: "Your agent sets up deal alerts — ask them to add one and it will be editable here.",
                        })
                        return
                      }
                      openAlertEditor(investorAlert)
                    }}
                  >
                    <Filter className="w-4 h-4 mr-2" /> Adjust Criteria
                  </Button>
                </div>
                {investorAlert && editingAlertId === investorAlert.id && renderAlertCriteriaEditor()}
              </CardContent>
            </Card>

            {renderPickedForYou()}

            {/* Deal Flow Cards */}
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {visibleSavedProperties.length > 0 ? (
                visibleSavedProperties.map((property: any) => renderPropertyCard(property, true))
              ) : (
                <Card className="col-span-full">
                  <CardContent className="py-12 text-center">
                    <BarChart3 className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
                    <h3 className="text-xl font-semibold mb-2">Start Building Your Deal Pipeline</h3>
                    <p className="text-muted-foreground mb-4">
                      {targetCapRate !== null
                        ? `Use AI search above to find investment properties matching your ${targetCapRate}% cap rate target.`
                        : "Use AI search above to find investment properties. Tell us your target cap rate and we will screen deals against it."}
                    </p>
                    <Button onClick={() => setNaturalQuery(targetCapRate !== null ? `Investment property with ${targetCapRate}% cap rate` : "Investment property")}>
                      <Search className="w-4 h-4 mr-2" /> Find Investment Deals
                    </Button>
                  </CardContent>
                </Card>
              )}
            </div>
          </TabsContent>
        )}

        {/* Investment Analysis Tab - Investor */}
        {persona === "investor" && (
          <TabsContent value="analysis" className="space-y-6">
            <div className="grid md:grid-cols-2 gap-6">
              {/* Cap Rate Calculator */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Calculator className="w-5 h-5" />
                    Cap Rate Calculator
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Purchase Price</Label>
                    <Input
                      type="number"
                      placeholder="500000"
                      value={dealForm.purchasePrice}
                      onChange={(e) => setDealForm((f) => ({ ...f, purchasePrice: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Gross Monthly Rent</Label>
                    <Input
                      type="number"
                      placeholder="3500"
                      value={dealForm.monthlyRent}
                      onChange={(e) => setDealForm((f) => ({ ...f, monthlyRent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Monthly Expenses (taxes, insurance, HOA, upkeep)</Label>
                    <Input
                      type="number"
                      placeholder="1400"
                      value={dealForm.monthlyExpenses}
                      onChange={(e) => setDealForm((f) => ({ ...f, monthlyExpenses: e.target.value }))}
                    />
                  </div>
                  <div className="p-4 bg-green-50 rounded-lg">
                    <p className="text-sm text-green-700">Calculated Cap Rate</p>
                    <p className="text-3xl font-bold text-green-700">
                      {dealMetrics?.cap_rate != null ? `${dealMetrics.cap_rate}%` : "—"}
                    </p>
                    {dealMetrics?.cap_rate != null ? (
                      <p className="text-xs text-green-700 mt-1">
                        {targetCapRate === null
                          ? "No target cap rate stated yet, so this is not compared to one."
                          : Number(dealMetrics.cap_rate) >= targetCapRate
                            ? `At or above your ${targetCapRate}% target.`
                            : `Below your ${targetCapRate}% target.`}
                      </p>
                    ) : (
                      <p className="text-xs text-green-700/80 mt-1">
                        Enter your numbers below and press Calculate.
                      </p>
                    )}
                  </div>
                  <Button
                    className="w-full"
                    onClick={() => runInvestmentAnalysis(setCapPending)}
                    disabled={capPending || cocPending}
                  >
                    {capPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculating...
                      </>
                    ) : (
                      "Calculate"
                    )}
                  </Button>
                  {dealError && <p className="text-sm text-red-600">{dealError}</p>}
                </CardContent>
              </Card>

              {/* Cash-on-Cash Calculator */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <DollarSign className="w-5 h-5" />
                    Cash-on-Cash Return
                  </CardTitle>
                </CardHeader>
                {/* The down payment and the annual cash flow used to be typed in
                    and thrown away. They are OUTPUTS of the analysis, not inputs —
                    what the analyzer needs is the financing terms, so that is what
                    this card now asks for. It shares the deal above; both cards
                    read one analysis. */}
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Down Payment (%)</Label>
                    <Input
                      type="number"
                      placeholder="25"
                      value={dealForm.downPaymentPercent}
                      onChange={(e) => setDealForm((f) => ({ ...f, downPaymentPercent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Interest Rate (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="lender's rate"
                      value={dealForm.interestRate}
                      onChange={(e) => setDealForm((f) => ({ ...f, interestRate: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Loan Term (years)</Label>
                    <Input
                      type="number"
                      placeholder="years"
                      value={dealForm.termYears}
                      onChange={(e) => setDealForm((f) => ({ ...f, termYears: e.target.value }))}
                    />
                  </div>
                  <div className="p-4 bg-blue-50 rounded-lg">
                    <p className="text-sm text-blue-700">Cash-on-Cash Return</p>
                    <p className="text-3xl font-bold text-blue-700">
                      {dealMetrics?.cash_on_cash_return != null ? `${dealMetrics.cash_on_cash_return}%` : "—"}
                    </p>
                    {dealMetrics && (
                      <div className="mt-2 space-y-0.5 text-xs text-blue-800">
                        {dealMetrics.down_payment != null && (
                          <p>Down payment: ${Math.round(dealMetrics.down_payment).toLocaleString()}</p>
                        )}
                        {dealMetrics.monthly_mortgage != null && (
                          <p>Monthly mortgage: ${Math.round(dealMetrics.monthly_mortgage).toLocaleString()}</p>
                        )}
                        {dealMetrics.annual_cash_flow != null && (
                          <p>Annual cash flow: ${Math.round(dealMetrics.annual_cash_flow).toLocaleString()}</p>
                        )}
                        {dealMetrics.monthly_cash_flow != null && (
                          <p>Monthly cash flow: ${Math.round(dealMetrics.monthly_cash_flow).toLocaleString()}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <Button
                    className="w-full"
                    onClick={() => runInvestmentAnalysis(setCocPending)}
                    disabled={capPending || cocPending}
                  >
                    {cocPending ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculating...
                      </>
                    ) : (
                      "Calculate"
                    )}
                  </Button>
                  {/* One analysis, one error — shown on whichever card the
                      investor is looking at. */}
                  {dealError && <p className="text-sm text-red-600">{dealError}</p>}
                  {typeof dealAnalysis?.recommendation === "string" && (
                    <div className="p-3 rounded-lg border bg-muted/30">
                      <p className="text-xs font-medium mb-1 flex items-center gap-1">
                        <Lightbulb className="w-3 h-3 text-amber-500" />
                        Analyst note
                      </p>
                      <p className="text-xs text-muted-foreground">{dealAnalysis.recommendation}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}

        {/* Smart Matches Tab - Most Personas */}
        <TabsContent value="matches" className="space-y-6">

          {/* AI Recommendation Banner. WAVE 159 round QZ (lane FE): "we're analyzing properties for you" stayed above the
              finished results; with results on screen the banner says what they are instead. Pass 12 rescore: these cards are the
              buyer's SAVED homes (matchHomes = savedProperties), not what a saved search found — "3 homes matched to your saved
              searches" sat above searches counting 2 and 6 new matches, each of which opens its own last check's homes. */}
          {/* Lane FQ3: one accent (the brand's primary), the homes the buyer passed on left out (a dismissed home sat first in
              the compare row), and the score said to be withheld where a home falls outside the buyer's own criteria. */}
          <Card className="border-primary/20 py-0">
            <CardContent className="p-4">
              <div className="flex items-start gap-4">
                <div className="p-3 rounded-xl bg-primary/10">
                  <Sparkles className="w-6 h-6 text-primary" />
                </div>
                <div>
                  {/* Pass 12 rescore 3: the heading names what the cards ARE (the buyer's saved homes, matchHomes) — "AI Property
                      Matches" sat over saved homes while the saved searches below reported matches of their own. */}
                  <h3 className="font-semibold">Your saved homes</h3>
                  <p className="text-sm text-muted-foreground">
                    {matchHomes.length > 0
                      ? `${matchHomes.length} saved ${matchHomes.length === 1 ? "home" : "homes"}, each checked against your budget and areas.${matchHomes.some((p: any) => !homeFitForBuyer({ price: p.list_price ?? p.price, city: p.city }, criteria).withinCriteria) ? " A home inside them gets a fit score; one outside them says why instead." : " Each is scored for how well it fits."}${underContractCount > 0 ? ` ${underContractCount === matchHomes.length ? (underContractCount === 1 ? "It is" : "All of them are") : `${underContractCount} of them ${underContractCount === 1 ? "is" : "are"}`} under contract — ${underContractCount === 1 ? "its card says" : "each card says"} so.` : ""}`
                      : "Based on your search history and preferences, we're analyzing properties for you."}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* The last card of an odd row at 768 (two columns): lane SB made it span the row (it sat alone beside an empty half);
              F09 then read it stretched alone to full width. It now spans the row at HALF its width, centred (lane XB) — neither
              a hole on the right nor a card twice as wide as its neighbours. Three columns from lg, as before. */}
          {matchHomes.length > 0 ? (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 md:[&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:w-[calc(50%-0.75rem)] md:[&>*:last-child:nth-child(odd)]:justify-self-center lg:[&>*:last-child:nth-child(odd)]:col-span-1 lg:[&>*:last-child:nth-child(odd)]:w-auto lg:[&>*:last-child:nth-child(odd)]:justify-self-stretch">
              {matchHomes.map((property: any) => renderPropertyCard(property))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <Sparkles className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-xl font-semibold mb-2">No Matches Yet</h3>
                <p className="text-muted-foreground mb-4">
                  Use the AI search above to find your perfect home.
                </p>
              </CardContent>
            </Card>
          )}

          {/* Compare your finalists — under the homes it compares (lane XB; the page renders it, properties/page.tsx). */}
          {tabConfig.tabs.includes("matches") && compareSlot}

          {/* Buyer Smart Searches — active property alert subscriptions. Round QZ (lane SB, reviewer S2: the homes came LAST, under
              the searches and the learned preferences): the matched homes lead the tab and these follow them. */}
          {buyerSmartSearches.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-5 w-5 text-primary" />
                <h2 className="font-semibold text-base">Your Saved Searches</h2>
                <Badge variant="secondary" className="text-xs">
                  {buyerSmartSearches.length} active
                </Badge>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {buyerSmartSearches.map((search) => (
                  <Card key={search.id} className="hover:shadow-md transition-shadow py-0">
                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold leading-snug">
                          {search.alert_name || "Property Search"}
                        </p>
                        <div className="flex items-center gap-1 shrink-0">
                          <Badge
                            className={
                              search.is_active
                                ? "bg-green-100 text-green-700 border-green-200 text-xs"
                                : "bg-slate-100 text-slate-600 border-slate-200 text-xs"
                            }
                          >
                            {search.is_active ? "Active" : "Paused"}
                          </Badge>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            aria-label="Edit alert" onClick={() => openAlertEditor(search)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      {editingAlertId === search.id && renderAlertCriteriaEditor()}
                      <div className="flex flex-wrap gap-2">
                        {search.min_price && (
                          <Badge variant="outline" className="text-xs">
                            From ${search.min_price.toLocaleString()}
                          </Badge>
                        )}
                        {search.max_price && (
                          <Badge variant="outline" className="text-xs">
                            Up to ${search.max_price.toLocaleString()}
                          </Badge>
                        )}
                        {search.bedrooms_min && (
                          <Badge variant="outline" className="text-xs flex items-center gap-1">
                            <Bed className="h-3 w-3" />
                            {search.bedrooms_min}+ bd
                          </Badge>
                        )}
                        {search.bathrooms_min && (
                          <Badge variant="outline" className="text-xs flex items-center gap-1">
                            <Bath className="h-3 w-3" />
                            {search.bathrooms_min}+ ba
                          </Badge>
                        )}
                        {(search.cities ?? []).map((city) => (
                          <Badge key={city} variant="outline" className="text-xs flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {city}
                          </Badge>
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                        <span>
                          {search.frequency ? `${search.frequency} alerts` : "Instant alerts"}
                        </span>
                        {/* Round QZ pass 6 (lane TB): the count OPENS those homes — "6 new matches" sat beside a list of three with
                            no way to the other three. The alert's own page (app/portal/[contactId]/alerts/[alertId]) lists every
                            home the last check matched. */}
                        {search.last_match_count != null && (
                          <Link href={`/portal/${contactId}/alerts/${search.id}`} className="font-medium text-primary underline underline-offset-2" data-alert-matches-link="">
                            {search.last_match_count} new {search.last_match_count === 1 ? "match" : "matches"} at the last check
                          </Link>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* AI-Inferred Preference Summary */}
          {buyerInferredPrefs && (buyerInferredPrefs.confidence_score ?? 0) > 0.4 && (
            <Card className="border-primary/20 bg-primary/5 py-0">
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <Sparkles className="w-5 h-5 text-primary mt-0.5 shrink-0" />
                  <div className="space-y-2 flex-1">
                    <p className="font-medium text-sm">AI Learned Your Preferences</p>
                    <div className="flex flex-wrap gap-2">
                      {buyerInferredPrefs.inferred_min_price && (
                        <Badge variant="secondary" className="text-xs">
                          ${buyerInferredPrefs.inferred_min_price.toLocaleString()}+
                        </Badge>
                      )}
                      {buyerInferredPrefs.inferred_max_price && (
                        <Badge variant="secondary" className="text-xs">
                          Usually up to ${buyerInferredPrefs.inferred_max_price.toLocaleString()}
                        </Badge>
                      )}
                      {buyerInferredPrefs.inferred_beds_min && (
                        <Badge variant="secondary" className="text-xs">
                          {buyerInferredPrefs.inferred_beds_min}+ beds
                        </Badge>
                      )}
                      {(buyerInferredPrefs.inferred_cities ?? []).map((c) => (
                        <Badge key={c} variant="secondary" className="text-xs">{c}</Badge>
                      ))}
                      {(buyerInferredPrefs.inferred_must_have_features ?? []).slice(0, 3).map((f) => (
                        <Badge key={f} variant="secondary" className="text-xs">{f}</Badge>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Confidence: {Math.round((buyerInferredPrefs.confidence_score ?? 0) * 100)}% — based on your search and viewing history.
                      {buyerSmartSearches.some((s) => s.max_price) ? " Your saved searches, not these, set the budget shown on each home." : ""}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Saved Homes Tab */}
        {tabConfig.tabs.includes("saved") && (
          <TabsContent value="saved" className="space-y-6">

            {/* Picked for you — the persona's order (planPersonaRecommendations), rendered by renderPickedForYou (defined above) so the
                investor's Deal Flow tab shows the same block (gate PF: before it, an investor's layout had no Saved tab and the
                investor's ranking reached no screen at all). */}
            {renderPickedForYou()}

            {/* ── TOMBSTONE (orphan-route sweep, lane G) ─────────────────────
                `/properties/saved` — app/properties/saved/{page,saved-content}.tsx
                — IS DELETED. THIS TAB IS THE SURVIVOR.

                That route rendered the same `saved_properties` list and was
                reachable from nothing (test:orphan-routes listed it; its only
                "references" were two revalidatePath calls, which the sweep
                itself no longer counts as reachability). It also took the
                contact's identity from a QUERY STRING with the literal fallback
                `"demo-contact-id"` — this tab takes it from the portal route the
                server already resolved.

                MERGED FIRST, then deleted, per the orphan doctrine: the one
                thing that page had and this tab did not was the REMOVE verb, and
                it was `unsaveProperty`'s only caller in the tree. Deleting the
                page without moving the button would have traded an orphan route
                for an orphan export. `handleUnsave` above is that merge. */}
            {visibleSavedProperties.length > 0 ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleSavedProperties.map((property: any) => (
                  <Card key={property.id} className="overflow-hidden hover:shadow-lg transition-shadow">
                    {/* The photo, else the titled cover (lane FQ3) — it was a grey box with a house glyph. */}
                    <HomeCover photoUrl={property.images?.[0] || property.primary_photo_url || null} title={property.address || property.property_address || "Saved home"}
                      subtitle={property.city ?? null} brand={brand} className="aspect-video">
                      {/* The board's word for the home when the page read it (lane XB: savedHomeMarketState — "Under contract", "Sold" …),
                          so this tab never says less than the Smart Matches card for the same home. */}
                      <Badge className="absolute top-2 right-2" data-market-status={property.market?.status ?? undefined}>
                        {property.market && property.market.status !== "active" && property.market.words !== "status not reported"
                          ? `${String(property.market.words).charAt(0).toUpperCase()}${String(property.market.words).slice(1)}`
                          : (property.status || "Saved")}
                      </Badge>
                    </HomeCover>
                    <CardContent className="p-4">
                      <p className="font-semibold truncate">{property.address || property.property_address}</p>
                      <p className="text-lg font-bold text-green-600">
                        ${(property.price || property.list_price || 0).toLocaleString()}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {(() => {
                          const { beds, baths } = bedsBathsOf(property)
                          const sqft = Number(property.sqft ?? property.square_feet)
                          return [beds !== null ? `${beds} bed` : null, baths !== null ? `${baths} bath` : null, Number.isFinite(sqft) && sqft > 0 ? `${sqft.toLocaleString()} sqft` : null].filter(Boolean).join(" | ")
                        })()}
                      </p>
                      {property.mls_number && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-3 w-full text-destructive hover:text-destructive"
                          disabled={removingMls === String(property.mls_number)}
                          onClick={() => handleUnsave(String(property.mls_number))}
                        >
                          {removingMls === String(property.mls_number) ? (
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          ) : (
                            <X className="w-4 h-4 mr-2" />
                          )}
                          Remove from saved
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <CardContent className="py-12 text-center">
                  <Heart className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-xl font-semibold mb-2">No Saved Properties</h3>
                  <p className="text-muted-foreground">Save properties you like to review them later.</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}

        {/* Property Alerts Tab - Only for family-focused personas */}
        {tabConfig.tabs.includes("family") && (
          <TabsContent value="family" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Target className="w-5 h-5" />
                  Property Alerts
                </CardTitle>
                <CardDescription>
                  Get notified when new properties match your criteria
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {propertyAlerts.length > 0 ? (
                  <div className="space-y-3">
                    {propertyAlerts.map((alert: any) => (
                      <div key={alert.id} className="flex items-center justify-between p-3 border rounded-lg">
                        <div className="flex items-center gap-3">
                          <div className={`w-2 h-2 rounded-full ${alert.is_active ? 'bg-green-500' : 'bg-gray-300'}`} />
                          <div>
                            <p className="font-medium text-sm">
                              {typeof alert.search_criteria === 'object' 
                                ? `${alert.search_criteria.beds || 'Any'} bed, ${alert.search_criteria.city || 'Any location'}`
                                : 'Custom Search'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {alert.frequency} alerts
                            </p>
                          </div>
                        </div>
                        <Badge variant={alert.is_active ? "default" : "secondary"}>
                          {alert.is_active ? "Active" : "Paused"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <Target className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
                    <h3 className="font-semibold mb-2">No Property Alerts</h3>
                    <p className="text-muted-foreground mb-4">Set up alerts to get notified about new listings.</p>
                    <p className="text-sm text-muted-foreground">Contact your agent to set up property alerts.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Mortgage/Affordability Tab */}
        {tabConfig.tabs.includes("mortgage") && (
          <TabsContent value="mortgage" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calculator className="w-5 h-5" />
                  Affordability Calculator
                </CardTitle>
                <CardDescription>
                  Estimate your monthly payments and affordability
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Home Price</Label>
                    <Input
                      type="number"
                      placeholder="400000"
                      value={mortgageForm.homePrice}
                      onChange={(e) => setMortgageForm((f) => ({ ...f, homePrice: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Down Payment (%)</Label>
                    <Input
                      type="number"
                      placeholder="20"
                      value={mortgageForm.downPaymentPercent}
                      onChange={(e) => setMortgageForm((f) => ({ ...f, downPaymentPercent: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Interest Rate (%)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="6.5"
                      value={mortgageForm.interestRate}
                      onChange={(e) => setMortgageForm((f) => ({ ...f, interestRate: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Loan Term (years)</Label>
                    <Input
                      type="number"
                      placeholder="30"
                      value={mortgageForm.termYears}
                      onChange={(e) => setMortgageForm((f) => ({ ...f, termYears: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Real figures off compareMortgageScenarios — principal and
                    interest only, which is exactly what the action returns. */}
                {mortgageResult && (
                  <div className="p-4 bg-blue-50 rounded-lg space-y-1">
                    <p className="text-sm text-blue-700">Monthly Principal &amp; Interest</p>
                    <p className="text-3xl font-bold text-blue-700">
                      ${Number(mortgageResult.monthly_payment).toLocaleString()}
                    </p>
                    <div className="text-xs text-blue-800 pt-1 space-y-0.5">
                      <p>Loan amount: ${Number(mortgageResult.loan_amount).toLocaleString()}</p>
                      <p>Down payment: ${Number(mortgageResult.down_payment).toLocaleString()}</p>
                      <p>Total interest over {mortgageResult.term_years} years: ${Number(mortgageResult.total_interest).toLocaleString()}</p>
                      <p>Total paid: ${Number(mortgageResult.total_paid).toLocaleString()}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground pt-1">
                      Property taxes, insurance, HOA dues and PMI are not included — your lender's
                      estimate is the authority.
                    </p>
                  </div>
                )}

                <Button className="w-full" onClick={handleCalculateMonthlyPayment} disabled={mortgagePending}>
                  {mortgagePending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Calculating...
                    </>
                  ) : (
                    "Calculate Monthly Payment"
                  )}
                </Button>
                {mortgageError && <p className="text-sm text-red-600">{mortgageError}</p>}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Showings Tab - For Buyers */}
        {tabConfig.tabs.includes("showings") && (
          <TabsContent value="showings" className="space-y-6">
            {showings.length > 0 ? (
              <div className="space-y-4">
                {showings.map((showing) => (
                  <Card key={showing.id}>
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold">{showing.propertyAddress ?? "Address on file with your agent"}</p>
                          <p className="text-sm text-muted-foreground">
                            {showing.showingAt
                              ? new Date(showing.showingAt).toLocaleDateString()
                              : "Pending confirmation"}
                          </p>
                        </div>
                        <Badge variant={showing.status === "confirmed" ? "default" : "secondary"}>
                          {showing.status}
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <CardContent className="py-12 text-center">
                  <Calendar className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-xl font-semibold mb-2">No Scheduled Showings</h3>
                  <p className="text-muted-foreground">{SHOWING_REQUEST_VERB} on any home you like and it appears here.</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}

        {/* Listing Showings Tab - For Sellers */}
        {tabConfig.tabs.includes("listing_showings") && (
          <TabsContent value="listing_showings" className="space-y-6">
            {/* Showing Stats Summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card>
                <CardContent className="p-4 text-center">
                  <p className="text-3xl font-bold text-primary">{showings.length}</p>
                  <p className="text-sm text-muted-foreground">Total Showings</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 text-center">
                  <p className="text-3xl font-bold text-green-600">
                    {showings.filter((s) => s.status === "completed").length}
                  </p>
                  <p className="text-sm text-muted-foreground">Completed</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 text-center">
                  <p className="text-3xl font-bold text-blue-600">
                    {showings.filter((s) => s.status === "scheduled" || s.status === "confirmed").length}
                  </p>
                  <p className="text-sm text-muted-foreground">Upcoming</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4 text-center">
                  <p className="text-3xl font-bold text-amber-600">{showingsWithFeedback.length}</p>
                  <p className="text-sm text-muted-foreground">With Feedback</p>
                </CardContent>
              </Card>
            </div>

            {/* Upcoming Showings */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="w-5 h-5" />
                  Upcoming Showings
                </CardTitle>
              </CardHeader>
              <CardContent>
                {showings.filter((s) => s.status === "scheduled" || s.status === "confirmed").length > 0 ? (
                  <div className="space-y-3">
                    {showings
                      .filter((s) => s.status === "scheduled" || s.status === "confirmed")
                      .map((showing) => (
                        <div key={showing.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-lg">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center">
                              <Users className="w-6 h-6 text-primary" />
                            </div>
                            <div>
                              <p className="font-medium">{showing.buyerName || "Prospective Buyer"}</p>
                              <p className="text-sm text-muted-foreground">
                                {showing.showingAt
                                  ? new Date(showing.showingAt).toLocaleDateString("en-US", {
                                      weekday: "long",
                                      month: "short",
                                      day: "numeric",
                                      hour: "numeric",
                                      minute: "2-digit"
                                    })
                                  : "Time TBD"}
                              </p>
                            </div>
                          </div>
                          <Badge variant={showing.status === "confirmed" ? "default" : "secondary"}>
                            {showing.status === "confirmed" ? "Confirmed" : "Pending"}
                          </Badge>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-center text-muted-foreground py-6">No upcoming showings scheduled</p>
                )}
              </CardContent>
            </Card>

            {/* Completed Showings */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CheckCircle className="w-5 h-5" />
                  Completed Showings
                </CardTitle>
              </CardHeader>
              <CardContent>
                {showings.filter((s) => s.status === "completed").length > 0 ? (
                  <div className="space-y-3">
                    {showings
                      .filter((s) => s.status === "completed")
                      .map((showing) => (
                        <div key={showing.id} className="p-4 bg-slate-50 rounded-lg">
                          <div className="flex items-center justify-between mb-2">
                            <div>
                              <p className="font-medium">{showing.buyerName || "Buyer"}</p>
                              <p className="text-sm text-muted-foreground">
                                {showing.showingAt
                                  ? new Date(showing.showingAt).toLocaleDateString()
                                  : "Date not recorded"}
                              </p>
                            </div>
                            {showing.buyerFeedback && (
                              <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                                Feedback Received
                              </Badge>
                            )}
                          </div>
                          {showing.buyerFeedback && (
                            <div className="mt-3 p-3 bg-white rounded border">
                              <p className="text-sm italic">"{showing.buyerFeedback}"</p>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-center text-muted-foreground py-6">No completed showings yet</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Buyer Feedback Tab - For Sellers with AI Analysis */}
        {tabConfig.tabs.includes("feedback") && (
          <TabsContent value="feedback" className="space-y-6">
            {/* AI Feedback Summary */}
            <Card className="border-primary/20 bg-primary/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-primary" />
                  AI Feedback Analysis
                </CardTitle>
                <CardDescription>
                  Insights from buyer feedback to help you optimize your listing
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {showingsWithFeedback.length > 0 ? (
                  <>
                    {/* Sentiment Summary — REAL verdicts, on the one ladder.
                        Was `s.feedback_sentiment`, a column no table has, so all
                        three figures were 0% whenever the card managed to render at
                        all. The verdict the OS actually records is
                        showings.buyer_interest_level (love_it|like_it|maybe|no),
                        banded by lib/portal/portal-showing-feed.ts:112. A showing
                        with prose but no rung is counted in the denominator and in
                        none of the three bands — a comment is not a verdict. */}
                    <div className="grid md:grid-cols-3 gap-4">
                      <div className="p-4 bg-white rounded-lg border">
                        <div className="flex items-center gap-2 mb-2">
                          <ThumbsUp className="w-4 h-4 text-green-600" />
                          <span className="font-medium text-green-700">Positive</span>
                        </div>
                        <p className="text-2xl font-bold">{feedbackShare("high")}%</p>
                      </div>
                      <div className="p-4 bg-white rounded-lg border">
                        <div className="flex items-center gap-2 mb-2">
                          <Minus className="w-4 h-4 text-amber-600" />
                          <span className="font-medium text-amber-700">Neutral</span>
                        </div>
                        <p className="text-2xl font-bold">{feedbackShare("medium")}%</p>
                      </div>
                      <div className="p-4 bg-white rounded-lg border">
                        <div className="flex items-center gap-2 mb-2">
                          <ThumbsDown className="w-4 h-4 text-red-600" />
                          <span className="font-medium text-red-700">Concerns</span>
                        </div>
                        <p className="text-2xl font-bold">{feedbackShare("low")}%</p>
                      </div>
                    </div>

                    {/* WHAT BUYERS ACTUALLY SAID.
                        TOMBSTONE — two blocks were deleted here, not moved:
                        · "Common Buyer Feedback Themes" rendered four hardcoded
                          badges (Great location / Well-maintained / Price
                          consideration / Good natural light) to EVERY seller on
                          EVERY listing, regardless of what any buyer said.
                        · "AI Recommendations" rendered three hardcoded sentences
                          ("Buyers consistently praise the natural lighting…") the
                          same way.
                        Neither read a single row. Both were seller-facing claims
                        about buyers that the OS had not observed, which this repo
                        refuses on principle ("never narrate a day the OS didn't
                        see" — MAINTENANCE_DOMAINS.client_story_drafts). The REAL
                        versions of both already exist and are owned elsewhere:
                        listing feedback analysis in lib/listing-health/health-scorer.ts
                        (the FEEDBACK category + listing_health_interventions), and the
                        seller-facing narrative in app/actions/seller-updates.ts.
                        What stays here is only what a buyer actually left. */}
                    {showingsWithFeedback.some((s) => s.buyerConcerns) && (
                      <div className="p-4 bg-white rounded-lg border">
                        <h4 className="font-medium mb-3 flex items-center gap-2">
                          <Lightbulb className="w-4 h-4 text-amber-500" />
                          Concerns Buyers Raised
                        </h4>
                        <ul className="space-y-2 text-sm">
                          {showingsWithFeedback
                            .filter((s) => s.buyerConcerns)
                            .slice(0, 5)
                            .map((s) => (
                              <li key={s.id} className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                                <span>{s.buyerConcerns}</span>
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-8">
                    <MessageSquare className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
                    <h3 className="font-semibold mb-2">No Feedback Yet</h3>
                    <p className="text-muted-foreground">
                      AI analysis will appear here once buyers provide feedback after showings.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* All Feedback */}
            <Card>
              <CardHeader>
                <CardTitle>All Buyer Feedback</CardTitle>
              </CardHeader>
              <CardContent>
                {showingsWithFeedback.length > 0 ? (
                  <div className="space-y-4">
                    {showingsWithFeedback
                      .map((showing) => (
                        <div key={showing.id} className="p-4 border rounded-lg">
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center">
                                <User className="w-5 h-5 text-slate-600" />
                              </div>
                              <div>
                                <p className="font-medium">{showing.buyerName || "Anonymous Buyer"}</p>
                                <p className="text-xs text-muted-foreground">
                                  {showing.showingAt
                                    ? new Date(showing.showingAt).toLocaleDateString()
                                    : ""}
                                </p>
                              </div>
                            </div>
                            {/* THE NAMED FINDING. This badge compared
                                showing.buyer_interest_level against "high"/"medium"
                                on a row sourced from `showing_requests`, which has no
                                such column — so it never rendered once. The value now
                                comes from showings.buyer_interest_level and is banded
                                by the ONE ladder (lib/portal/portal-showing-feed.ts:112);
                                `maybe` bands to medium and an unrated showing gets no
                                badge rather than a fabricated one. */}
                            {showing.interestBand && (
                              <Badge
                                variant="outline"
                                className={
                                  showing.interestBand === "high"
                                    ? "bg-green-50 text-green-700 border-green-200"
                                    : showing.interestBand === "medium"
                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                    : "bg-slate-50 text-slate-700 border-slate-200"
                                }
                              >
                                {interestBandLabel(showing.interestBand)}
                              </Badge>
                            )}
                          </div>
                          {showing.buyerFeedback && (
                            <p className="text-sm bg-slate-50 p-3 rounded italic">
                              "{showing.buyerFeedback}"
                            </p>
                          )}
                          {showing.buyerConcerns && (
                            <div className="mt-3 flex items-start gap-2 text-sm text-amber-700">
                              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                              <span>Concerns: {showing.buyerConcerns}</span>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-center text-muted-foreground py-8">
                    No buyer feedback has been submitted yet.
                  </p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Activity Tab - Property Interests */}
        {tabConfig.tabs.includes("activity") && (
          <TabsContent value="activity" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Property Interests</CardTitle>
                <CardDescription>Properties you've expressed interest in</CardDescription>
              </CardHeader>
              <CardContent>
                {propertyInterests.length > 0 ? (
                  <div className="space-y-3">
                    {propertyInterests.slice(0, 10).map((interest: any) => (
                      <div key={interest.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                        <div className="flex items-center gap-3">
                          <Home className="w-4 h-4 text-muted-foreground" />
                          <div>
                            <p className="text-sm font-medium">{interest.property_address}</p>
                            <p className="text-xs text-muted-foreground">
                              {new Date(interest.created_at).toLocaleDateString()}
                              {interest.notes && ` - ${interest.notes}`}
                            </p>
                          </div>
                        </div>
                        <Badge variant={
                          interest.interest_level === 'high' ? 'default' : 
                          interest.interest_level === 'medium' ? 'secondary' : 'outline'
                        }>
                          {interest.interest_level || 'interested'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-center text-muted-foreground py-8">No property interests recorded yet</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* COMING SOON (wave 159 round QZ, lane FQ3). The brokerage's homes before the MLS, judged against the buyer's OWN budget
          and areas (homeFitForBuyer) like every other card here: the reviewer read an $819,500 Cedar Hills home offered under a
          pulsing purple "Your Exclusive Preview" to a buyer capped at $640,000 in three other towns. Homes that fit lead; the
          rest sit one tap away, each saying why it falls outside. A lone card lies flat instead of leaving the row empty. */}
      {comingSoonListings.length > 0 && (() => {
        const judged = comingSoonListings.map((listing) => ({ listing, fit: homeFitForBuyer({ price: listing.list_price, city: listing.city }, criteria) }))
        const fitting = judged.filter((j) => j.fit.withinCriteria), outside = judged.filter((j) => !j.fit.withinCriteria)
        const grid = (n: number) => (n <= 1 ? "grid gap-4" : n === 2 || n === 4 ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3")
        const comingSoonCard = ({ listing, fit }: (typeof judged)[number], flat: boolean) => { const { beds, baths } = bedsBathsOf(listing); return (
          <Card key={listing.id} className={`overflow-hidden ${flat ? "sm:flex" : ""}`} data-coming-soon-home="">
            <HomeCover title={listing.address} subtitle={listing.city} brand={brand} className={flat ? "h-40 sm:h-auto sm:min-h-44 sm:w-72 sm:shrink-0" : "h-40"}>
              <div className="absolute top-2 left-2 right-2 flex flex-wrap items-start gap-1.5">
                {/* Lane XB: a coming-soon listing with a deal in escrow on it is under contract, whatever its stage still says. */}
                {listing.under_contract
                  ? <Badge className="border-amber-200 bg-amber-100 text-xs text-amber-900" data-market-status="pending">Under contract</Badge>
                  : <Badge className="text-xs">Coming soon</Badge>}
                {fit.notes.map((note) => (
                  <span key={note} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 shadow-sm" data-fit-note="">{note}</span>
                ))}
              </div>
            </HomeCover>
            <CardContent className="flex-1 p-4 space-y-3">
              <div>
                <p className="font-bold text-lg">{listing.list_price ? `$${listing.list_price.toLocaleString()}` : "Price on request"}</p>
                <p className="text-sm text-muted-foreground flex items-start gap-1">
                  <MapPin className="h-3 w-3 shrink-0 mt-1" />
                  {[listing.address, listing.city].filter(Boolean).join(", ")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {beds !== null && <span>{beds} bd</span>}
                {baths !== null && <span>{baths} ba</span>}
                {listing.sqft ? <span>{listing.sqft.toLocaleString()} sqft</span> : null}
              </div>
              {listing.under_contract ? (
                // Under contract (lane XB): the early-showing ask would read as "still coming"; the agent can say what is left.
                <Button size="sm" className="w-full" asChild>
                  <Link href={`/portal/${contactId}/messages`} data-under-contract-ask="">
                    <MessageSquare className="h-3 w-3 mr-2" aria-hidden="true" />
                    Ask {agentFirstName?.trim() || "your agent"}
                  </Link>
                </Button>
              ) : (
              <Button
                size="sm"
                className="w-full"
                onClick={() => {
                  startTransition(async () => {
                    try {
                      // requestShowing RESOLVES a refusal ({ success:false, error }) — the
                      // buyer-agreement gate, an unreadable contact, a refused insert. The
                      // result was dropped and the catch ALSO said "Request sent", so the
                      // buyer was told their agent would follow up on a request that was
                      // never created (wave 143J).
                      const requested = await requestShowing({
                        listingId:        listing.id,
                        contactId,
                        propertyAddress:  `${listing.address}, ${listing.city}`,
                        propertyCity:     listing.city,
                        source:           'buyer_portal',
                        preferredDates:   [{ date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), time: "10:00" }],
                        clientNotes:      "Coming soon interest — requesting early showing access.",
                      })
                      if (!requested?.success) {
                        toast({ title: "Showing not requested", description: (requested as { error?: string } | undefined)?.error ?? "We could not send your request. Please try again or message your agent.", variant: "destructive" })
                        return
                      }
                      toast({ title: "Showing requested!", description: "Your agent will confirm timing." })
                    } catch {
                      toast({ title: "Showing not requested", description: "We could not send your request. Please try again or message your agent.", variant: "destructive" })
                    }
                  })
                }}
                disabled={isPending}
              >
                <Calendar className="h-3 w-3 mr-2" />
                {SHOWING_REQUEST_VERB}
              </Button>
              )}
            </CardContent>
          </Card>
        ) }
        return (
          <section className="space-y-3" aria-labelledby="coming-soon-heading" data-coming-soon="">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="coming-soon-heading" className="text-base font-semibold text-foreground">Coming soon — not on the MLS yet</h2>
              <Badge variant="secondary" className="text-xs">{comingSoonListings.length} upcoming</Badge>
            </div>
            {fitting.length > 0 ? (
              <>
                <p className="text-sm text-muted-foreground">Inside your budget and areas, and listed by your brokerage soon. Ask for a showing before they go public.</p>
                <div className={grid(fitting.length)}>{fitting.map((j) => comingSoonCard(j, fitting.length === 1))}</div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">None of them is inside your budget and areas yet. Your agent will tell you when one is.</p>
            )}
            {outside.length > 0 && (
              <details className="rounded-lg border p-3" data-coming-soon-outside="">
                <summary className="cursor-pointer text-sm font-medium">
                  {outside.length === 1 ? "1 upcoming home is" : `${outside.length} upcoming homes are`} outside your budget or areas — show {outside.length === 1 ? "it" : "them"}
                </summary>
                <div className={`pt-3 ${grid(outside.length)}`}>{outside.map((j) => comingSoonCard(j, outside.length === 1))}</div>
              </details>
            )}
          </section>
        )
      })()}


      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          {/* The page's heading ("Properties") is the h1 (properties/page.tsx); this SECTION is an h2 named for what it holds (FQ3). */}
          <h2 className="text-xl font-semibold">{personaConfig.propertySearchTitle || "Your home search"}</h2>
          {/* Lane XB (F09 substance note): it promised "the homes scored against them", and no home follows it — the scored homes
              are the Smart Matches above. It now names what this section holds. */}
          <p className="text-muted-foreground">{personaConfig.propertySearchDescription || "Your budget and areas, and a search in your own words."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {([["saved", Heart, `${matchHomes.length} Saved`], ["showings", Calendar, `${showings.length} Showings`]] as const).map(([tab, Icon, label]) =>
            tabConfig.tabs.includes(tab) ? (
              <Button key={tab} type="button" variant="outline" size="sm" className="min-h-9" onClick={() => openTab(tab)} data-opens-tab={tab}>
                <Icon className="w-4 h-4 mr-2 text-muted-foreground" aria-hidden="true" />
                {label}
              </Button>
            ) : (
              <Badge key={tab} variant="outline" className="py-2 px-3">
                <Icon className="w-4 h-4 mr-2 text-muted-foreground" aria-hidden="true" />
                {label}
              </Badge>
            ),
          )}
          {persona === "investor" && (
            <Badge variant="outline" className="py-2 px-3">
              <Target className="w-4 h-4 mr-2 text-green-500" />
              {targetCapRate !== null ? `${targetCapRate}% Target Cap` : "Target cap rate not stated"}
            </Badge>
          )}
        </div>
      </div>

      {/* ── AT A GLANCE — the persona's own widgets ───────────────────────────
          The render site the dataKey mechanism never had. Driven entirely by
          PERSONA_CONFIGS[persona].widgets, so a first-time buyer sees their
          pre-approval and down payment, a VA buyer their entitlement and BAH, a
          downsizing seller their years in the home — with no per-persona branch
          in this component.

          WHAT IT WILL NOT DO: invent a value. A widget whose dataKey is absent
          from contacts.metadata renders its own authored `emptyMessage`, and a
          widget with neither a value nor an emptyMessage is DROPPED rather than
          rendered blank — "never narrate a day the OS didn't see". If a persona
          has nothing to show at all, the whole strip disappears instead of
          leaving an empty card. */}
      {(() => {
        // WAVE 159 round QZ (lane FE, measured on the running app): "Target budget — Set your budget range" and "Preferred
        // areas — Tell us your preferred neighborhoods" were ASKED on a page that already showed this buyer's saved searches
        // ($380,000–$640,000 · Larkhaven Beach, Port Wren, Bayhollow) and learned preferences. An unstated widget is now
        // filled from those facts (saved searches first, then what was learned) and says where the value came from; a value
        // the buyer stated in their profile always wins (portal-facts.ts fillWidgetsFromSearchFacts).
        const searchFacts = buyerSearchFacts({ smartSearches: buyerSmartSearches, inferredPrefs: buyerInferredPrefs })
        const widgets = fillWidgetsFromSearchFacts(getPersonaWidgets(persona, customFields), searchFacts).filter(
          (w) => w.value !== undefined && w.value !== null && w.value !== "" ? true : !!w.emptyMessage,
        )
        if (widgets.length === 0) return null
        // Lane FQ3: an UNSTATED widget is one line, not a card — "Down payment saved / Track your down payment savings" stood
        // as a full card with no figure and no way to act. Each line names its next step: its own action, else Messages.
        const has = (w: (typeof widgets)[number]) => w.value !== undefined && w.value !== null && w.value !== ""
        const stated = widgets.filter(has), asked = widgets.filter((w) => !has(w))
        const cols = stated.length === 2 ? "sm:grid-cols-2" : stated.length === 3 ? "sm:grid-cols-3" : stated.length > 3 ? "sm:grid-cols-2 lg:grid-cols-4" : ""
        return (
          <div className="space-y-3" data-at-a-glance="">
            {stated.length > 0 && (
              <div className={`grid gap-3 ${cols}`}>
                {stated.map((w) => (
                  <Card key={w.id} className="border-muted py-0">
                    <CardContent className="py-4 space-y-1">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <w.icon className="w-4 h-4" />
                        <span className="text-xs font-medium uppercase tracking-wide">{w.title}</span>
                      </div>
                      <p className="text-xl font-semibold break-words">{formatWidgetValue(w.value, w.format)}</p>
                      <p className="text-xs text-muted-foreground">{w.source ?? w.description}</p>
                      {w.action && <Link href={w.action.href.replace("{contactId}", contactId)} className="inline-block text-xs font-medium text-primary hover:underline pt-1">{w.action.label}</Link>}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
            {asked.length > 0 && (
              <ul className="divide-y rounded-lg border text-sm" aria-label="Not on file yet" data-widgets-asked="">
                {asked.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <w.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium">{w.title}</span>
                    <span className="text-muted-foreground">{w.emptyMessage}</span>
                    <Link href={w.action ? w.action.href.replace("{contactId}", contactId) : `/portal/${contactId}/messages`} className="ml-auto text-xs font-medium text-primary hover:underline">
                      {w.action?.label ?? "Tell your agent"}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })()}

      {/* Search in the buyer's own words (one accent: the brand's primary — lane FQ3 retired the blue/purple wash). */}
      <Card className="border-primary/20 py-0">
        <CardContent className="py-5">
          <div className="flex flex-col space-y-4">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Search className="w-5 h-5 text-primary" aria-hidden="true" />
              <h3 className="font-semibold">Search in your own words</h3>
              <Badge variant="secondary">{persona === "investor" ? "Investment mode" : "Reads beds, baths, price and town"}</Badge>
            </div>
            
            {/* Stacks below sm: at 390 the input was squeezed to "Describe you" beside a 140 px button. */}
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                {/* A placeholder that fits (wave 159 round QZ, lane FR-D): the example ran past the box and was cut mid-word at
                    360 / 390 / 768 ("…under $4"). The examples are the "Try:" chips below; the box is named for screen readers. */}
                <Input
                  type="text"
                  aria-label="Search in your own words"
                  placeholder={persona === "investor" ? "Describe your ideal investment" : "Describe your dream home"}
                  value={naturalQuery}
                  onChange={(e) => setNaturalQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSmartSearch()}
                  className="text-lg h-12 pr-10"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className={`absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 ${voiceListening ? "text-red-600" : ""}`}
                  title={voiceListening ? "Listening…" : "Voice search"}
                  onClick={handleVoiceSearch}
                  disabled={voiceListening || isSearching}
                >
                  <Mic className={`w-4 h-4 ${voiceListening ? "animate-pulse" : ""}`} />
                </Button>
              </div>
              <Button onClick={() => handleSmartSearch()} disabled={isSearching} size="lg" className="w-full sm:w-auto sm:min-w-[140px]">
                {isSearching ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Searching...
                  </>
                ) : (
                  <>
                    <Search className="mr-2 h-5 w-5" />
                    Search
                  </>
                )}
              </Button>
            </div>

            {/* Quick Suggestions */}
            <div className="flex flex-wrap gap-2">
              <span className="text-sm text-muted-foreground">Try:</span>
              {getSearchSuggestions().map((suggestion, idx) => (
                <Badge
                  key={idx}
                  variant="outline"
                  className="cursor-pointer hover:bg-primary/10"
                  onClick={() => setNaturalQuery(suggestion)}
                >
                  {suggestion}
                </Badge>
              ))}
            </div>

            {/* Said plainly (lane FQ3: "our AI will interpret it perfectly!" promised what no search can). */}
            <div className="pt-2 border-t">
              <p className="text-xs text-muted-foreground mb-2">
                Tip: paste the wish list you sent your agent. The search picks out the price, beds, baths and town, and shows you what it read.
              </p>
            </div>

            {/* AI Interpreted Filters */}
            {extractedFilters && (
              <div className="pt-4 border-t">
                <p className="text-sm font-medium mb-2 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                  We read your search as:
                </p>
                <div className="flex flex-wrap gap-2">
                  {extractedFilters.minPrice && (
                    <Badge variant="secondary">Min: ${extractedFilters.minPrice.toLocaleString()}</Badge>
                  )}
                  {extractedFilters.maxPrice && (
                    <Badge variant="secondary">Max: ${extractedFilters.maxPrice.toLocaleString()}</Badge>
                  )}
                  {extractedFilters.beds && <Badge variant="secondary">{extractedFilters.beds}+ beds</Badge>}
                  {extractedFilters.baths && <Badge variant="secondary">{extractedFilters.baths}+ baths</Badge>}
                  {extractedFilters.city && <Badge variant="secondary">{extractedFilters.city}</Badge>}
                  {extractedFilters.keywords && <Badge variant="secondary">{extractedFilters.keywords}</Badge>}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Search Results */}
      {searchResults.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">{searchResults.length} Properties Found</h2>
            <Button
              variant="outline"
              size="sm"
              className="bg-transparent"
              onClick={() => setShowRefine((v) => !v)}
            >
              <Filter className="w-4 h-4 mr-2" /> Refine
            </Button>
          </div>

          {/* Refinement narrows the SAME search: the clauses are appended to the
              buyer's own sentence and re-interpreted, so the filter chips above
              keep showing what the AI actually extracted. */}
          {showRefine && (
            <Card className="border-primary/20">
              <CardContent className="p-4 space-y-3">
                <p className="text-sm font-medium">Narrow these results</p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Max Price</Label>
                    <Input
                      className="h-8"
                      value={refineForm.maxPrice}
                      onChange={(e) => setRefineForm((f) => ({ ...f, maxPrice: e.target.value }))}
                      placeholder="$600,000"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Min Beds</Label>
                    <Input
                      className="h-8"
                      type="number"
                      min={0}
                      value={refineForm.minBeds}
                      onChange={(e) => setRefineForm((f) => ({ ...f, minBeds: e.target.value }))}
                      placeholder="3"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Must Have</Label>
                    <Input
                      className="h-8"
                      value={refineForm.mustHave}
                      onChange={(e) => setRefineForm((f) => ({ ...f, mustHave: e.target.value }))}
                      placeholder="garage, big yard"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleRefineSearch} disabled={isRefining}>
                    {isRefining ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Refining...
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4 mr-2" /> Apply Refinement
                      </>
                    )}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowRefine(false)}>
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {searchResults.map((property) => renderPropertyCard(property, persona === "investor"))}
          </div>
        </div>
      )}


      {/* Rating Dialog */}
      <Dialog open={showRatingDialog} onOpenChange={setShowRatingDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rate This Property</DialogTitle>
            <DialogDescription>
              {selectedProperty?.property_address || selectedProperty?.address}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Your Vote</Label>
              <div className="flex gap-2">
                {[
                  { value: "love", icon: Heart, label: "Love It", color: "text-red-500" },
                  { value: "like", icon: ThumbsUp, label: "Like", color: "text-green-500" },
                  { value: "neutral", icon: Minus, label: "Neutral", color: "text-gray-500" },
                  { value: "dislike", icon: ThumbsDown, label: "Dislike", color: "text-orange-500" },
                  { value: "pass", icon: X, label: "Pass", color: "text-red-500" },
                ].map((option) => (
                  <Button
                    key={option.value}
                    variant={propertyVote === option.value ? "default" : "outline"}
                    size="sm"
                    onClick={() => setPropertyVote(option.value)}
                    className={propertyVote !== option.value ? "bg-transparent" : ""}
                  >
                    <option.icon className={`w-4 h-4 mr-1 ${option.color}`} />
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Comments</Label>
              <Textarea 
                placeholder="What do you think about this property?"
                value={ratingComments}
                onChange={(e) => setRatingComments(e.target.value)}
              />
            </div>
            <Button onClick={handleRateProperty} disabled={isPending} className="w-full">
              {isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Save Rating
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Showing Request Dialog */}
      <Dialog open={showShowingDialog} onOpenChange={setShowShowingDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {SHOWING_REQUEST_VERB}
            </DialogTitle>
            <DialogDescription>
              {selectedProperty?.property_address || selectedProperty?.address}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Preferred Date</Label>
              <Input 
                type="date"
                value={showingDate}
                onChange={(e) => setShowingDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Preferred Time</Label>
              <Select value={showingTime} onValueChange={setShowingTime}>
                <SelectTrigger>
                  <SelectValue placeholder="Select time" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="9:00 AM">9:00 AM</SelectItem>
                  <SelectItem value="10:00 AM">10:00 AM</SelectItem>
                  <SelectItem value="11:00 AM">11:00 AM</SelectItem>
                  <SelectItem value="1:00 PM">1:00 PM</SelectItem>
                  <SelectItem value="2:00 PM">2:00 PM</SelectItem>
                  <SelectItem value="3:00 PM">3:00 PM</SelectItem>
                  <SelectItem value="4:00 PM">4:00 PM</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Notes for Agent</Label>
              <Textarea 
                placeholder={persona === "investor" 
                  ? "I'd like to analyze the property condition, discuss rental potential, and review any existing tenant leases."
                  : "Any special requests or questions?"
                }
                value={showingNotes}
                onChange={(e) => setShowingNotes(e.target.value)}
              />
            </div>
            <Button onClick={handleRequestShowing} disabled={isPending} className="w-full">
              {isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Calendar className="w-4 h-4 mr-2" />}
              {SHOWING_REQUEST_VERB}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
