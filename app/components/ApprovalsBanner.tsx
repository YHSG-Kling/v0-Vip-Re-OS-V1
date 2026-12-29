"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ArrowRight } from "lucide-react"

/**
 * The approvals waiting on this viewer — /api/approvals/pending, which reads THE SAME helper the agent's Today's focus brief
 * reads (lib/kernel/approval-queue-aggregator.ts pendingApprovalsForViewer), so the banner and "What needs your judgment" can
 * no longer disagree (wave 159, lane FB).
 *
 * At ZERO it renders nothing: the brief's "What needs your judgment" already says "Nothing is waiting on your decision", and a
 * second, louder "All caught up!" card was the same sentence twice. While it loads it renders nothing too (no layout jump for a
 * banner that will usually be absent). A queue that could not be read says so in one line — never silence that reads as zero.
 *
 * Layout (wave 159, lane FB): at 360/390 px the heading wrapped one word per line and "Review them" ran out of the card. The
 * row stacks below `sm` and the button goes full width there.
 */
export function ApprovalsBanner() {
  const [count, setCount] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  const fetchPendingCount = async () => {
    try {
      const response = await fetch("/api/approvals/pending")
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        setCount(typeof data.total === "number" ? data.total : 0)
        setFailed(false)
      } else {
        console.error("[approvals] Failed to fetch approval count:", data.error)
        setFailed(true)
      }
    } catch (error) {
      console.error("[approvals] Failed to fetch approval count:", error)
      setFailed(true)
    }
  }

  useEffect(() => {
    fetchPendingCount()
    // Auto-refresh every 5 minutes
    const interval = setInterval(fetchPendingCount, 5 * 60 * 1000)
    return () => clearInterval(interval)
  }, [])

  return <ApprovalsBannerView count={count} failed={failed} />
}

/** PURE view of the count. */
function ApprovalsBannerView({ count, failed }: { count: number | null; failed: boolean }) {
  if (failed && count === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Your approval queue could not be checked just now.{" "}
        <Link href="/approvals" className="text-primary underline-offset-2 hover:underline">Open approvals</Link>
      </p>
    )
  }
  if (!count) return null

  return (
    <div className="flex flex-col gap-3 rounded-lg border-2 border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-4 shadow-md sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xl sm:h-14 sm:w-14 sm:text-3xl" aria-hidden="true">
          🎯
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-amber-900 sm:text-xl">
            {count} {count === 1 ? "item" : "items"} waiting for your approval
          </h3>
          <p className="mt-1 text-sm text-amber-700">Review and take action on pending items</p>
        </div>
      </div>
      <Button asChild size="lg" className="w-full shrink-0 bg-amber-700 font-semibold text-white shadow-md hover:bg-amber-800 sm:w-auto">
        <Link href="/approvals">
          Review them
          <ArrowRight className="ml-2 h-5 w-5" />
        </Link>
      </Button>
    </div>
  )
}
