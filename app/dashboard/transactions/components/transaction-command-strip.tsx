"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Plus, Calendar, BarChart3, Sparkles } from "lucide-react"
import { CreateTransactionSheet } from "./create-transaction-sheet"

export function TransactionCommandStrip() {
  const [sheetOpen, setSheetOpen] = useState(false)

  return (
    <>
      {/* Command strip: wraps cleanly on mobile, no horizontal scroll */}
      <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-3 border-b border-border bg-muted/30">
        <Button size="sm" className="gap-2 min-h-touch sm:min-h-0" onClick={() => setSheetOpen(true)}>
          <Plus className="h-4 w-4" />
          New transaction
        </Button>
        <Link href="/dashboard/transactions?view=timeline">
          <Button variant="outline" size="sm" className="gap-2 min-h-touch sm:min-h-0">
            <Calendar className="h-4 w-4" />
            {/* A word on every width — an icon-only button at 390 left a person guessing (wave 159 round QZ, lane FQ4). */}
            <span className="hidden sm:inline">Timeline View</span>
            <span className="sm:hidden">Timeline</span>
          </Button>
        </Link>
        <Link href="/dashboard/financials/reports">
          <Button variant="outline" size="sm" className="gap-2 min-h-touch sm:min-h-0">
            <BarChart3 className="h-4 w-4" />
            <span>Reports</span>
          </Button>
        </Link>
        <div className="flex-1 hidden sm:block" />
        <Link href="/dashboard/brokerage/deal-health">
          <Button variant="ghost" size="sm" className="gap-2 text-primary min-h-touch sm:min-h-0">
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">Deal Health AI</span>
            <span className="sm:hidden">Deal health</span>
          </Button>
        </Link>
      </div>

      <CreateTransactionSheet open={sheetOpen} onOpenChange={setSheetOpen} />
    </>
  )
}
