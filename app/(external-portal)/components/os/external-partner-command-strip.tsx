"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  LayoutDashboard,
  FileText,
  DollarSign,
  Settings,
  RefreshCw,
  Bell,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

const PORTAL_WORD: Record<ExternalPartnerCommandStripProps["partnerType"], string> = {
  vendor: "Vendor portal",
  lender: "Lender portal",
  title: "Title portal",
}

interface ExternalPartnerCommandStripProps {
  partnerType: "vendor" | "lender" | "title"
  partnerId: string
  partnerName?: string
  pendingActions?: number
}

export function ExternalPartnerCommandStrip({
  partnerType,
  partnerId,
  partnerName,
  pendingActions = 0,
}: ExternalPartnerCommandStripProps) {
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)

  // partnerId scopes all routes to this specific partner per Kernel OS contract
  const baseRoutes = {
    vendor: {
      dashboard: `/vendor/dashboard`,
      jobs: `/vendor/jobs`,
      earnings: `/vendor/earnings`,
      portfolio: `/vendor/portfolio`,
      settings: `/vendor/settings?partnerId=${partnerId}`,
    },
    lender: {
      dashboard: `/lender/dashboard`,
      pipeline: `/lender/pipeline`,
      documents: `/lender/documents`,
      approvals: `/lender/approvals`,
      settings: `/lender/settings?partnerId=${partnerId}`,
    },
    title: {
      dashboard: `/title/dashboard`,
      orders: `/title/orders`,
      documents: `/title/documents`,
      closing: `/title/closing`,
      settings: `/title/settings?partnerId=${partnerId}`,
    },
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    router.refresh()
    setTimeout(() => setRefreshing(false), 1000)
  }

  // Below 640 px the strip STACKS and its buttons WRAP inside the card: at 390 px the one-line row pushed Pipeline /
  // Documents / the icon buttons past the viewport (main scrolled sideways). The "Dashboard" button is gone — the strip
  // is mounted only on the dashboard, so it linked to the page it sat on.
  return (
    <div className="flex flex-col gap-2 p-3 bg-card border rounded-lg sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <LayoutDashboard className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="text-sm font-medium">{PORTAL_WORD[partnerType]}</span>
        {partnerName && (
          <Badge variant="outline" className="text-xs">
            {partnerName}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">

        {partnerType === "vendor" && (
          <Link href={baseRoutes.vendor.jobs}>
            <Button variant="ghost" size="sm" className="h-8">
              <FileText className="h-4 w-4 mr-1" />
              Jobs
              {pendingActions > 0 && (
                <Badge className="ml-1 h-5 px-1.5 bg-orange-500">{pendingActions}</Badge>
              )}
            </Button>
          </Link>
        )}

        {partnerType === "lender" && (
          <Link href={baseRoutes.lender.pipeline}>
            <Button variant="ghost" size="sm" className="h-8">
              <FileText className="h-4 w-4 mr-1" />
              Pipeline
            </Button>
          </Link>
        )}

        {partnerType === "title" && (
          <Link href={baseRoutes.title.orders}>
            <Button variant="ghost" size="sm" className="h-8">
              <FileText className="h-4 w-4 mr-1" />
              Orders
            </Button>
          </Link>
        )}

        {partnerType === "vendor" && (
          <Link href={baseRoutes.vendor.earnings}>
            <Button variant="ghost" size="sm" className="h-8">
              <DollarSign className="h-4 w-4 mr-1" />
              Earnings
            </Button>
          </Link>
        )}

        {(partnerType === "lender" || partnerType === "title") && (
          <Link href={baseRoutes[partnerType].documents}>
            <Button variant="ghost" size="sm" className="h-8">
              <FileText className="h-4 w-4 mr-1" />
              Documents
            </Button>
          </Link>
        )}

        {/* /notifications is user-scoped (listNotifications keys on the signed-in
            user id), so it is the partner's own notification centre — no partner
            role gate to add, and it already exists. */}
        <Link href="/notifications" aria-label="Notifications">
          <Button variant="ghost" size="sm" className="h-8 relative" title="Notifications" tabIndex={-1}>
            <Bell className="h-4 w-4" aria-hidden="true" />
            {/* No count on the bell: pendingActions is the partner's PENDING WORK (closings /
                jobs / orders — badged on the dashboard button above), not unread notifications,
                and a "3" that opens an empty notification centre is a false signal. */}
          </Button>
        </Link>

        {/* REMOVED: a "Messages" button with an unread badge. There is no
            messages surface in any of the three partner portals — /vendor,
            /lender and /title have no messages route, and the only partner
            messaging component (ExternalCommunicationPanel) is rendered on one
            dashboard with messages={[]} and no onSendMessage. The control
            advertised an inbox the product does not have. */}

        <Button variant="ghost" size="sm" className="h-8" onClick={handleRefresh} disabled={refreshing} aria-label="Refresh">
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
        </Button>

        <Link href={baseRoutes[partnerType].settings} aria-label="Portal settings">
          <Button variant="ghost" size="sm" className="h-8" tabIndex={-1}>
            <Settings className="h-4 w-4" aria-hidden="true" />
          </Button>
        </Link>
      </div>
    </div>
  )
}
