"use client"

// ROOT error boundary — every segment that has no boundary of its own.
//
// Lane 89D (wave 89 production walkthrough). Measured on base 1e4fac17: the
// tree carried exactly four error.tsx files (app/dashboard, app/dashboard/agent,
// app/settings, app/crm/contacts/[contactId]) and NO root boundary, so a throw
// anywhere under /crm, /leads, /portal/**, /vendor/**, /lender/**, /title/**,
// /transaction/**, /compliance/**, /lifetime-customers, /referrals, /offers,
// /analytics, /academy, /workflows, /notifications, /approvals and the public
// pages rendered the App Router's default BLANK screen — the same "blank page"
// symptom app/dashboard/error.tsx was written to end for /dashboard/**.
//
// This mirrors that boundary (the survivor for the copy and the retry shape)
// rather than a new design. More specific boundaries still win for their own
// segments. It never bounces to /login: the user is still signed in.

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { AlertTriangle } from "lucide-react"
import { reportBoundaryError } from "@/lib/errors/error-classifier"

/** A client portal's own segment under /portal/<contactId> — the words after /portal/ that are routes, not a person. */
const PORTAL_ROUTES = new Set(["invite", "login", "listing-plan", "lender", "title", "vendor"])

/**
 * PURE — the second door, chosen by WHICH portal the failing page belongs to, read from the PATH only (wave 159 round QZ, lane
 * SH — SH8: "Back to Dashboard" sent a vendor, a lender, a title officer and a client to the staff dashboard, and on a failing
 * portal home it looped). Never a query parameter. Where the failing page IS that home, the door is the portal's working list.
 */
function recoveryDoorFor(pathname: string | null): { href: string; label: string } {
  const path = (pathname ?? "/").split("?")[0].replace(/\/+$/, "") || "/"
  const seg = path.split("/").filter(Boolean)
  const away = (home: { href: string; label: string }, list: { href: string; label: string }) =>
    path === home.href ? list : home
  if (seg[0] === "vendor" || (seg[0] === "portal" && seg[1] === "vendor")) {
    return away({ href: "/vendor/jobs", label: "Open my jobs" }, { href: "/vendor/dashboard", label: "Back to the vendor portal" })
  }
  if (seg[0] === "lender" || (seg[0] === "portal" && seg[1] === "lender")) {
    return away({ href: "/lender/dashboard", label: "Back to the lender portal" }, { href: "/lender/pipeline", label: "Open the loan pipeline" })
  }
  if (seg[0] === "title" || (seg[0] === "portal" && seg[1] === "title")) {
    return away({ href: "/title/dashboard", label: "Back to the title portal" }, { href: "/title/orders", label: "Open title orders" })
  }
  if (seg[0] === "portal" && seg[1] && !PORTAL_ROUTES.has(seg[1]) && /^[A-Za-z0-9-]{1,64}$/.test(seg[1])) {
    const home = `/portal/${seg[1]}`
    return path === home ? { href: "/support", label: "Get help" } : { href: home, label: "Back to your portal" }
  }
  return { href: "/dashboard", label: "Back to Dashboard" }
}

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const door = recoveryDoorFor(usePathname())
  useEffect(() => {
    console.error("[Root] Error boundary:", error)
    reportBoundaryError("root", error) // a client-only error (no digest) reaches POST /api/errors/collect under the session
  }, [error])

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-4">
      <AlertTriangle className="h-10 w-10 text-destructive" />
      <h2 className="text-lg font-semibold">This page hit a snag</h2>
      <p className="text-sm text-muted-foreground max-w-sm">
        Something went wrong loading this page. Try again, or take the way out below.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={reset} variant="outline">Try Again</Button>
        <Button asChild variant="ghost">
          <a href={door.href}>{door.label}</a>
        </Button>
      </div>
    </div>
  )
}
