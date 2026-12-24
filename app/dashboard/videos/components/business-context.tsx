"use client"

// TOMBSTONE (orphan doctrine §1, wave 53): the sibling directory
// app/dashboard/videos/components/business-context/ (index.ts,
// video-business-purpose-picker.tsx, video-context-picker.tsx,
// listing-video-mode-card.tsx, seller-update-video-mode-card.tsx) is DELETED.
// It was UNREACHABLE — every `from "../components/business-context"` import
// in the tree (app/dashboard/videos/create/video-create-client.tsx) resolves
// to THIS file, not that directory's index.ts, by Node/webpack's
// file-before-directory-index rule; its RepurposeDestinationsCard half was
// already merged here in wave 52 (see that component's own header below).
// This wave merges the rest:
//   · VideoBusinessPurposePicker / VideoContextPicker / ListingVideoModeCard /
//     SellerUpdateVideoModeCard below are the SURVIVORS — this file already
//     had live, wired versions of all four (video-create-client.tsx imports
//     them from "../components/business-context" and its purposeToVideoType
//     map at video-create-client.tsx:944-953 matches this file's VIDEO_PURPOSES
//     ids exactly; the duplicate directory's VideoPurpose vocabulary
//     (buyer_education / referral_ask / social_cutdown / …) matched nothing
//     downstream and was never wired).
//   · The duplicate's VideoContextPicker had one real fix this file lacked:
//     its homeowner search filtered contacts by the CANONICAL "past client"
//     type (lib/contact-types.ts LIFETIME_CUSTOMER_TYPE = "lifetime_customer")
//     instead of "seller". Merged onto handleSearch's homeowner branch below.
//   · listingVideoMode / sellerUpdateMode were selected in the wizard but
//     never reached the script description — merged into
//     video-create-client.tsx handleGenerateScript so the chosen mode
//     actually shapes the generated script.
// Everything else in the duplicate directory (mode/purpose label sets) was a
// second, never-live vocabulary with no downstream reader — nothing else to
// carry over.

import { useState, type ElementType } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LIFETIME_CUSTOMER_TYPE } from "@/lib/contact-types"
import {
  Home,
  TrendingUp,
  User,
  Building2,
  MessageCircle,
  MapPin,
  Search,
  Sparkles,
  Loader2,
  CheckCircle2,
  BarChart3,
} from "lucide-react"
import { cn } from "@/lib/utils"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type VideoPurpose =
  | "listing_launch"
  | "seller_update"
  | "market_update"
  | "agent_brand"
  | "portal_video"
  | "homeowner_update"
  | "just_sold"
  | "farming"

export type RepurposeDestination =
  | "instagram_reels"
  | "tiktok"
  | "youtube_shorts"
  | "facebook"
  | "linkedin"
  | "email"
  | "portal"
  | "sms"

export type ListingVideoMode =
  | "full_tour"
  | "highlight_reel"
  | "neighborhood"
  | "market_context"

export type SellerUpdateMode =
  | "activity_update"
  | "price_strategy"
  | "market_comparison"
  | "offer_review"

// ─── PURPOSE DEFINITIONS ──────────────────────────────────────────────────────

const VIDEO_PURPOSES: {
  id: VideoPurpose
  label: string
  icon: React.ElementType
  description: string
  badge?: string
  requiresContext: boolean
  contextType?: "listing" | "contact" | "homeowner" | "market"
}[] = [
  {
    id: "listing_launch",
    label: "New Listing Launch",
    icon: Home,
    description: "Launch a new listing with an AI avatar video",
    badge: "Popular",
    requiresContext: true,
    contextType: "listing",
  },
  {
    id: "seller_update",
    label: "Seller Update",
    icon: BarChart3,
    description: "Send a personal video update to a seller",
    requiresContext: true,
    contextType: "listing",
  },
  {
    id: "market_update",
    label: "Market Update",
    icon: TrendingUp,
    description: "Share local market stats with your sphere",
    requiresContext: false,
    contextType: "market",
  },
  {
    id: "agent_brand",
    label: "Agent Introduction",
    icon: User,
    description: "Personal brand intro video for new contacts",
    requiresContext: false,
  },
  {
    id: "portal_video",
    label: "Portal Welcome Video",
    icon: Building2,
    description: "Welcome video for your client portal",
    requiresContext: false,
  },
  {
    id: "homeowner_update",
    label: "Homeowner Update",
    icon: MessageCircle,
    description: "Equity or market update for a homeowner",
    requiresContext: true,
    contextType: "homeowner",
  },
  {
    id: "just_sold",
    label: "Just Sold Announcement",
    icon: CheckCircle2,
    description: "Celebrate a closed deal and build social proof",
    requiresContext: false,
  },
  {
    id: "farming",
    label: "Neighborhood Farming",
    icon: MapPin,
    description: "Hyper-local market video for a farm area",
    requiresContext: false,
  },
]

// ─── REPURPOSE DESTINATIONS ──────────────────────────────────────────────────

const REPURPOSE_DESTINATIONS: {
  id: RepurposeDestination
  label: string
  description: string
}[] = [
  { id: "instagram_reels", label: "Instagram Reels", description: "9:16 vertical" },
  { id: "tiktok", label: "TikTok", description: "9:16 vertical" },
  { id: "youtube_shorts", label: "YouTube Shorts", description: "9:16 vertical" },
  { id: "facebook", label: "Facebook", description: "16:9 or square" },
  { id: "linkedin", label: "LinkedIn", description: "16:9 horizontal" },
  { id: "email", label: "Email Campaign", description: "Embedded thumbnail" },
  { id: "portal", label: "Client Portal", description: "Pinned welcome" },
  { id: "sms", label: "SMS / Text", description: "Link preview" },
]

// ─── LISTING VIDEO MODES ─────────────────────────────────────────────────────

const LISTING_VIDEO_MODES: {
  id: ListingVideoMode
  label: string
  description: string
}[] = [
  { id: "full_tour", label: "Full Property Tour", description: "Walk through every room" },
  { id: "highlight_reel", label: "Highlight Reel", description: "Best features in 30s" },
  { id: "neighborhood", label: "Neighborhood Spotlight", description: "Lifestyle and location" },
  { id: "market_context", label: "Market Context", description: "How this listing fits the market" },
]

// ─── SELLER UPDATE MODES ─────────────────────────────────────────────────────

const SELLER_UPDATE_MODES: {
  id: SellerUpdateMode
  label: string
  description: string
}[] = [
  { id: "activity_update", label: "Activity Update", description: "Showings, inquiries, feedback" },
  { id: "price_strategy", label: "Price Strategy", description: "Pricing discussion and recommendations" },
  { id: "market_comparison", label: "Market Comparison", description: "How comp sales affect your listing" },
  { id: "offer_review", label: "Offer Review", description: "Walk through an offer together" },
]

// ─── VideoBusinessPurposePicker ────────────────────────────────────────────────

interface VideoBusinessPurposePickerProps {
  selectedPurpose: VideoPurpose | null
  onSelectPurpose: (purpose: VideoPurpose) => void
  /** More starts shown as tiles in the SAME grid (wave 159 round QZ, lane R4 — one place to start, not three). */
  extraTiles?: Array<{ id: string; label: string; description: string; icon: ElementType; selected: boolean; onSelect: () => void }>
}

export function VideoBusinessPurposePicker({
  selectedPurpose,
  onSelectPurpose,
  extraTiles = [],
}: VideoBusinessPurposePickerProps) {
  // Every tile is a real button (keyboard reachable, aria-pressed) — they were clickable <div>s.
  const tile = (key: string, label: string, description: string, Icon: ElementType, selected: boolean, onSelect: () => void, badge?: string) => (
    <button
      type="button"
      key={key}
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative p-4 rounded-lg border-2 text-left transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
        selected ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/30"
      )}
    >
      {badge && (
        <Badge variant="secondary" className="absolute top-2 right-2 text-xs">
          {badge}
        </Badge>
      )}
      <Icon className="h-6 w-6 mb-2 text-muted-foreground" />
      <p className="font-medium text-sm pr-6">{label}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      {selected && (
        <CheckCircle2 className="h-4 w-4 text-primary absolute bottom-2 right-2" />
      )}
    </button>
  )
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {VIDEO_PURPOSES.map((purpose) => tile(purpose.id, purpose.label, purpose.description, purpose.icon, selectedPurpose === purpose.id, () => onSelectPurpose(purpose.id), purpose.badge))}
      {extraTiles.map((t) => tile(`extra-${t.id}`, t.label, t.description, t.icon, t.selected, t.onSelect))}
    </div>
  )
}

// ─── VideoContextPicker ────────────────────────────────────────────────────────

interface VideoContextPickerProps {
  purpose: VideoPurpose
  brokerageId: string
  agentId: string
  selectedContextId: string
  selectedContextType: "listing" | "contact" | "homeowner" | "market" | "none"
  onSelectContext: (id: string, type: "listing" | "contact" | "homeowner" | "market" | "none", data: any) => void
}

export function VideoContextPicker({
  purpose,
  brokerageId,
  agentId,
  selectedContextId,
  selectedContextType,
  onSelectContext,
}: VideoContextPickerProps) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const supabase = createClient()

  const purposeDef = VIDEO_PURPOSES.find((p) => p.id === purpose)
  const contextType = purposeDef?.contextType

  // Market area doesn't need search — let user type it in directly
  if (contextType === "market" || !contextType) {
    if (contextType === "market") {
      return (
        <div className="space-y-2">
          <Label>Market Area</Label>
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              onSelectContext(e.target.value, "market", { area: e.target.value })
            }}
            placeholder="e.g. Downtown Austin, Zip 78701, Travis County"
            className="max-w-md"
          />
          {query && (
            <p className="text-xs text-muted-foreground">
              Market update will be generated for: <strong>{query}</strong>
            </p>
          )}
        </div>
      )
    }
    return null
  }

  async function handleSearch(value: string) {
    setQuery(value)
    if (!value.trim() || !brokerageId) return

    setLoading(true)
    try {
      if (contextType === "listing") {
        const { data } = await supabase
          .from("listings")
          .select("id, address, city, state, list_price, bedrooms, bathrooms, sqft, status, listing_photos:photos")
          .eq("brokerage_id", brokerageId)
          .or(`address.ilike.%${value}%,city.ilike.%${value}%`)
          .in("status", ["active", "pending"])
          .order("created_at", { ascending: false })
          .limit(8)

        setResults(data ?? [])
      } else if (contextType === "homeowner") {
        const { data } = await supabase
          .from("contacts")
          .select("id, first_name, last_name, email, phone, contact_type, address")
          .eq("brokerage_id", brokerageId)
          // contacts.contact_type has no "homeowner" — the canonical spelling
          // for "already closed, now owns the home" is LIFETIME_CUSTOMER_TYPE
          // (lib/contact-types.ts). Fixed wave 53 (orphan doctrine §1 merge
          // from the deleted business-context/video-context-picker.tsx
          // duplicate, which had this filter right); "seller" was wrong — a
          // seller is mid-transaction, not a past client to send a homeowner
          // equity/market update to.
          .eq("contact_type", LIFETIME_CUSTOMER_TYPE)
          .or(`first_name.ilike.%${value}%,last_name.ilike.%${value}%,address.ilike.%${value}%`)
          .order("created_at", { ascending: false })
          .limit(8)

        setResults(data ?? [])
      } else {
        // Generic contact search
        const { data } = await supabase
          .from("contacts")
          .select("id, first_name, last_name, email, phone, contact_type")
          .eq("brokerage_id", brokerageId)
          .or(`first_name.ilike.%${value}%,last_name.ilike.%${value}%,email.ilike.%${value}%`)
          .order("created_at", { ascending: false })
          .limit(8)

        setResults(data ?? [])
      }
    } catch (err) {
      console.error("Context search error:", err)
    } finally {
      setLoading(false)
    }
  }

  const placeholder =
    contextType === "listing"
      ? "Search listings by address or city..."
      : contextType === "homeowner"
        ? "Search homeowners by name or address..."
        : "Search contacts..."

  const labelText =
    contextType === "listing"
      ? "Select Listing"
      : contextType === "homeowner"
        ? "Select Homeowner"
        : "Select Contact"

  return (
    <div className="space-y-3">
      <Label>{labelText}</Label>
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder={placeholder}
          className="pl-9"
        />
        {loading && <Loader2 className="absolute right-3 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Selected Item */}
      {selectedContextId && selectedContextType !== "none" && (
        <div className="flex items-center gap-2 p-2 bg-primary/5 border border-primary/20 rounded-lg max-w-md">
          <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-sm font-medium truncate">Context selected</span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 text-xs"
            onClick={() => {
              setQuery("")
              setResults([])
              onSelectContext("", "none", null)
            }}
          >
            Clear
          </Button>
        </div>
      )}

      {/* Results */}
      {results.length > 0 && !selectedContextId && (
        <div className="space-y-2 max-w-md">
          {results.map((item) => {
            if (contextType === "listing") {
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelectContext(item.id, "listing", item)
                    setQuery(item.address)
                    setResults([])
                  }}
                  className="flex items-start gap-3 p-3 rounded-lg border cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <Home className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{item.address}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.city}, {item.state} &bull;{" "}
                      {item.list_price ? `$${Number(item.list_price).toLocaleString()}` : "Price TBD"}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      {item.bedrooms && <Badge variant="outline" className="text-xs">{item.bedrooms}bd</Badge>}
                      {item.bathrooms && <Badge variant="outline" className="text-xs">{item.bathrooms}ba</Badge>}
                      <Badge variant="secondary" className="text-xs">{item.status}</Badge>
                    </div>
                  </div>
                </div>
              )
            } else {
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelectContext(item.id, contextType === "homeowner" ? "homeowner" : "contact", item)
                    setQuery(`${item.first_name} ${item.last_name}`)
                    setResults([])
                  }}
                  className="flex items-start gap-3 p-3 rounded-lg border cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <User className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="font-medium text-sm">
                      {item.first_name} {item.last_name}
                    </p>
                    <p className="text-xs text-muted-foreground">{item.email}</p>
                    {item.address && (
                      <p className="text-xs text-muted-foreground">{item.address}</p>
                    )}
                  </div>
                </div>
              )
            }
          })}
        </div>
      )}

      {query.length > 2 && results.length === 0 && !loading && (
        <p className="text-sm text-muted-foreground">No results found for &ldquo;{query}&rdquo;</p>
      )}
    </div>
  )
}

// ─── RepurposeDestinationsCard ────────────────────────────────────────────────

// Maps social_accounts.platform values to RepurposeDestination IDs
// Non-social destinations (email, portal, sms) are always available
const ALWAYS_CONNECTED: RepurposeDestination[] = ["email", "portal", "sms"]
const PLATFORM_TO_DESTINATION: Record<string, RepurposeDestination> = {
  instagram: "instagram_reels",
  tiktok: "tiktok",
  facebook: "facebook",
  linkedin: "linkedin",
}

interface RepurposeDestinationsCardProps {
  purpose: VideoPurpose
  selectedDestinations: RepurposeDestination[]
  onToggleDestination: (dest: RepurposeDestination) => void
  connectedPlatforms?: string[]
  // BUILD (wave 52, hidden-wire-census category c passed-never-read): every
  // caller passed these and nothing read them. "Client Portal" is the one
  // destination in REPURPOSE_DESTINATIONS that names a SPECIFIC person's
  // portal — it cannot be "connected" the way a social platform is, it needs
  // to know WHOSE portal, so it is gated on contactId below the same way a
  // disconnected social platform is gated on connectedPlatforms. listingId
  // surfaces a quick jump to the listing this video is about, when there is
  // one — this card otherwise has no way back to the context it was opened
  // from. (The duplicate implementation this card's props were copied from,
  // app/dashboard/videos/components/business-context/repurpose-destinations-card.tsx,
  // is UNREACHABLE — nothing imports the `business-context/` directory path;
  // `"../components/business-context"` resolves to THIS file, not that
  // directory's index.ts, so its listing/contact gating never ran for anyone.
  // Merged onto this survivor; the duplicate directory is deleted.)
  listingId?: string
  contactId?: string
}

export function RepurposeDestinationsCard({
  purpose,
  selectedDestinations,
  onToggleDestination,
  connectedPlatforms = [],
  listingId,
  contactId,
}: RepurposeDestinationsCardProps) {
  // Build a set of destinations that have an active social account
  const connectedDestinations = new Set<RepurposeDestination>([
    ...ALWAYS_CONNECTED.filter((d) => d !== "portal" || !!contactId),
    ...connectedPlatforms
      .map((p) => PLATFORM_TO_DESTINATION[p])
      .filter((d): d is RepurposeDestination => !!d),
  ])

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Label className="text-base">Where will you share this video?</Label>
          <p className="text-xs text-muted-foreground mt-0.5">
            Select all channels — we will format the output accordingly
          </p>
        </div>
        {(listingId || contactId) && (
          <div className="flex flex-col items-end gap-0.5 text-xs shrink-0">
            {listingId && (
              <Link href={`/dashboard/listings/${listingId}`} target="_blank" className="text-primary hover:underline">
                View listing
              </Link>
            )}
            {contactId && (
              <Link href={`/crm/contacts/${contactId}`} target="_blank" className="text-primary hover:underline">
                View contact
              </Link>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {REPURPOSE_DESTINATIONS.map((dest) => {
          const selected = selectedDestinations.includes(dest.id)
          const isConnected = connectedDestinations.has(dest.id)
          const needsContact = dest.id === "portal" && !contactId
          return (
            <button
              key={dest.id}
              type="button"
              onClick={() => onToggleDestination(dest.id)}
              title={
                needsContact
                  ? "Open this from a contact's video request to publish to their portal"
                  : !isConnected
                    ? `Connect ${dest.label} in Profile Settings to publish here`
                    : undefined
              }
              className={cn(
                "flex flex-col items-start px-3 py-1.5 rounded-full border text-sm transition-all",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : isConnected
                    ? "border-border hover:border-primary/50"
                    : "border-dashed border-border text-muted-foreground hover:border-primary/40"
              )}
            >
              <span className="flex items-center gap-1.5">
                {selected && <CheckCircle2 className="h-3 w-3" />}
                {dest.label}
              </span>
              {!isConnected && (
                <span className="text-[10px] leading-none mt-0.5 opacity-70">
                  {needsContact ? "No contact selected" : "Not connected"}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {selectedDestinations.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Output will be optimized for: {selectedDestinations.join(", ")}
        </p>
      )}
    </div>
  )
}

// ─── ListingVideoModeCard ──────────────────────────────────────────────────────

interface ListingVideoModeCardProps {
  listingData: any
  selectedMode: ListingVideoMode | null
  onSelectMode: (mode: ListingVideoMode) => void
  onGenerateScript: () => void
  isGenerating: boolean
}

export function ListingVideoModeCard({
  listingData,
  selectedMode,
  onSelectMode,
  onGenerateScript,
  isGenerating,
}: ListingVideoModeCardProps) {
  return (
    <Card className="border border-primary/20">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Home className="h-4 w-4" />
          Listing Video Style
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {listingData?.address} &bull; {listingData?.list_price ? `$${Number(listingData.list_price).toLocaleString()}` : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {LISTING_VIDEO_MODES.map((mode) => (
            <div
              key={mode.id}
              onClick={() => onSelectMode(mode.id)}
              className={cn(
                "p-3 rounded-lg border cursor-pointer transition-all",
                selectedMode === mode.id
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40"
              )}
            >
              <p className="font-medium text-sm">{mode.label}</p>
              <p className="text-xs text-muted-foreground">{mode.description}</p>
            </div>
          ))}
        </div>

        {selectedMode && (
          <Button
            onClick={onGenerateScript}
            disabled={isGenerating}
            className="w-full"
            size="sm"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                Generating Script...
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3 mr-2" />
                Generate Script for This Listing
              </>
            )}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

// ─── SellerUpdateVideoModeCard ────────────────────────────────────────────────

interface SellerUpdateVideoModeCardProps {
  listingData: any
  selectedMode: SellerUpdateMode | null
  onSelectMode: (mode: SellerUpdateMode) => void
  onGenerateScript: () => void
  isGenerating: boolean
}

export function SellerUpdateVideoModeCard({
  listingData,
  selectedMode,
  onSelectMode,
  onGenerateScript,
  isGenerating,
}: SellerUpdateVideoModeCardProps) {
  return (
    <Card className="border border-primary/20">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <BarChart3 className="h-4 w-4" />
          Seller Update Type
        </CardTitle>
        {listingData?.address && (
          <p className="text-xs text-muted-foreground">{listingData.address}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {SELLER_UPDATE_MODES.map((mode) => (
            <div
              key={mode.id}
              onClick={() => onSelectMode(mode.id)}
              className={cn(
                "p-3 rounded-lg border cursor-pointer transition-all",
                selectedMode === mode.id
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40"
              )}
            >
              <p className="font-medium text-sm">{mode.label}</p>
              <p className="text-xs text-muted-foreground">{mode.description}</p>
            </div>
          ))}
        </div>

        {selectedMode && (
          <Button
            onClick={onGenerateScript}
            disabled={isGenerating}
            className="w-full"
            size="sm"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-3 w-3 mr-2 animate-spin" />
                Generating Script...
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3 mr-2" />
                Generate Seller Update Script
              </>
            )}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
