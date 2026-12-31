"use client"

import { useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import { CampaignCard } from "./CampaignCard"
import { CreateCampaignDrawer } from "./CreateCampaignDrawer"
import { EngagementFeed } from "./EngagementFeed"
import { QualificationOutcomes } from "./QualificationOutcomes"
import { GhostRecoveryQueue } from "./GhostRecoveryQueue"
import {
  listISACampaigns,
  type ISACampaignRow,
  type ISACampaignStats,
  type EngagementFeedItem,
  type QualificationOutcome,
  type QualificationStats,
  type GhostContact,
} from "@/app/actions/ai-isa"

// TOMBSTONE: app/dashboard/isa/campaigns/components/CampaignStatsBar.tsx merged here (its one importer); this file is the survivor.
interface CampaignStatsBarProps {
  stats: ISACampaignStats
}

export function CampaignStatsBar({ stats }: CampaignStatsBarProps) {
  const items = [
    { label: "Active Campaigns", value: stats.activeCampaigns },
    { label: "Leads Targeted",   value: stats.leadsTargeted.toLocaleString() },
    { label: "Touches Sent",     value: stats.touchesSent.toLocaleString() },
    { label: "Conversion Rate",  value: `${stats.conversionRate}%` },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-lg border border-border bg-card p-4 text-center"
        >
          <p className="text-2xl font-bold text-foreground">{item.value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{item.label}</p>
        </div>
      ))}
    </div>
  )
}


type MainTab = "campaigns" | "engagement" | "qualifications" | "ghost_recovery"

interface Props {
  brokerageId:        string
  initialCampaigns:   ISACampaignRow[]
  initialStats:       ISACampaignStats
  videoEnabled:       boolean
  directMailEnabled:  boolean
  initialEngagement:  EngagementFeedItem[]
  initialOutcomes:    QualificationOutcome[]
  initialQualStats:   QualificationStats
  initialChartData:   { result: string; count: number }[]
  initialGhosts:      GhostContact[]
}

/**
 * The ISA authority rule, always on screen (NON-DISMISSIBLE — do not add close/hide logic). Moved here VERBATIM in rule from
 * app/dashboard/isa/campaigns/components/AuthorityBanner.tsx (deleted, wave 159 round QZ — its one importer was this file, and
 * the app's module union stood one over its 5,300 budget: consolidate, never raise). The words are now plain English: the
 * old banner printed the stored contact-state keys (REPRESENTATION, ACTIVE_TRANSACTION, LEAD, PROSPECT, NEW_CONTACT).
 */
function AuthorityBanner() {
  return (
    <div role="note" aria-label="ISA outreach rule" className="w-full rounded-lg border border-warning/40 bg-warning/10 px-4 py-3">
      <p className="text-sm text-foreground">
        <span className="font-semibold">Who automated outreach can reach: </span>
        only leads, prospects and new contacts. It is blocked for anyone the brokerage already represents and for anyone in
        an active deal — their agent talks to them directly.
      </p>
    </div>
  )
}

const MAIN_TABS: { key: MainTab; label: string }[] = [
  { key: "campaigns",      label: "Campaigns" },
  { key: "engagement",     label: "Engagement Feed" },
  { key: "qualifications", label: "Qualification Outcomes" },
  { key: "ghost_recovery", label: "Ghost Recovery Queue" },
]

export function ISACampaignsClient({
  brokerageId,
  initialCampaigns,
  initialStats,
  videoEnabled,
  directMailEnabled,
  initialEngagement,
  initialOutcomes,
  initialQualStats,
  initialChartData,
  initialGhosts,
}: Props) {
  const [mainTab, setMainTab]       = useState<MainTab>("campaigns")
  const [campaigns, setCampaigns]   = useState<ISACampaignRow[]>(initialCampaigns)
  const [stats, setStats]           = useState<ISACampaignStats>(initialStats)
  const [showCreate, setShowCreate] = useState(false)
  // The row being edited — the drawer opens in edit mode while this is set
  // (CampaignCard's Edit button / channel icons hand the row off here).
  const [editing, setEditing]       = useState<ISACampaignRow | null>(null)
  const [cardFilter, setCardFilter] = useState<"all" | "active" | "paused" | "draft">("all")

  const refresh = useCallback(async () => {
    const result = await listISACampaigns(brokerageId)
    if (result.success) {
      setCampaigns(result.campaigns)
      setStats(result.stats)
    }
  }, [brokerageId])

  const filteredCampaigns = cardFilter === "all"
    ? campaigns
    : campaigns.filter(c => c.status === cardFilter)

  const cardFilterTabs = [
    { key: "all",    label: "All"    },
    { key: "active", label: "Active" },
    { key: "paused", label: "Paused" },
    { key: "draft",  label: "Draft"  },
  ] as const

  return (
    <div className="flex flex-col gap-6">
      {/* NON-DISMISSIBLE authority banner — always visible on all tabs */}
      <AuthorityBanner />

      {/* Main tab nav */}
      <div className="flex gap-0 border-b border-border overflow-x-auto">
        {MAIN_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setMainTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap ${
              mainTab === tab.key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── TAB 1: CAMPAIGNS ── */}
      {mainTab === "campaigns" && (
        <>
          <CampaignStatsBar stats={stats} />

          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex gap-1 rounded-lg border border-border bg-muted p-1">
              {cardFilterTabs.map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setCardFilter(tab.key)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    cardFilter === tab.key
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <Button onClick={() => setShowCreate(true)} className="gap-1.5">
              <Plus className="h-4 w-4" />
              New Campaign
            </Button>
          </div>

          {filteredCampaigns.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
              No campaigns found.{cardFilter !== "all" && " Try a different filter."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredCampaigns.map(campaign => (
                <CampaignCard
                  key={campaign.id}
                  campaign={campaign}
                  onStatusChange={refresh}
                  onEdit={setEditing}
                />
              ))}
            </div>
          )}

          <CreateCampaignDrawer
            open={showCreate || editing !== null}
            onClose={() => { setShowCreate(false); setEditing(null) }}
            brokerageId={brokerageId}
            directMailEnabled={directMailEnabled}
            onSaved={refresh}
            campaign={editing}
          />
        </>
      )}

      {/* ── TAB 2: ENGAGEMENT FEED ── */}
      {mainTab === "engagement" && (
        <EngagementFeed
          brokerageId={brokerageId}
          campaigns={campaigns}
          initialItems={initialEngagement}
        />
      )}

      {/* ── TAB 3: QUALIFICATION OUTCOMES ── */}
      {mainTab === "qualifications" && (
        <QualificationOutcomes
          outcomes={initialOutcomes}
          stats={initialQualStats}
          chartData={initialChartData}
        />
      )}

      {/* ── TAB 4: GHOST RECOVERY QUEUE ── */}
      {mainTab === "ghost_recovery" && (
        <GhostRecoveryQueue
          brokerageId={brokerageId}
          initialGhosts={initialGhosts}
        />
      )}
    </div>
  )
}
