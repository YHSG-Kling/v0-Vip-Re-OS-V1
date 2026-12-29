"use client"

import { useState, useTransition } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { canProceedToClosingPrep } from "@/app/actions/transaction-compliance"
import { NextStepRouter } from "@/app/components/action-framework/next-step-router"
import {
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldCheck,
  Send,
} from "lucide-react"
import { requestCoordinatorProfileSetup } from "@/app/actions/multi-persona"
import { pluralize } from "@/lib/utils"

interface ClosingReadinessGateProps {
  transactionId: string
  transactionStage: string
  brokerageId?: string
}

interface ReadinessResult {
  canProceed: boolean
  blockers: string[]
  missingItems: string[]
}

export function ClosingReadinessGate({
  transactionId,
  transactionStage,
  brokerageId = "",
}: ClosingReadinessGateProps) {
  const [result, setResult] = useState<ReadinessResult | null>(null)
  const [blockersOpen, setBlockersOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  function handleCheck() {
    startTransition(async () => {
      const res = await canProceedToClosingPrep(transactionId, brokerageId)
      const normalized: ReadinessResult = {
        canProceed: res.allowed,
        blockers: res.blockers,
        missingItems: [],
      }
      setResult(normalized)
      if (!normalized.canProceed) setBlockersOpen(true)
    })
  }

  if (!result) {
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={handleCheck}
        disabled={isPending}
        className="text-xs h-7"
      >
        {isPending ? (
          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
        ) : (
          <ShieldCheck className="h-3 w-3 mr-1" />
        )}
        Check Closing Readiness
      </Button>
    )
  }

  if (result.canProceed) {
    return (
      <Badge className="bg-emerald-700 text-white gap-1 text-xs">
        <CheckCircle2 className="h-3 w-3" />
        Ready to Close
      </Badge>
    )
  }

  const totalIssues = result.blockers.length + result.missingItems.length

  return (
    <Collapsible open={blockersOpen} onOpenChange={setBlockersOpen}>
      <CollapsibleTrigger asChild>
        <button className="flex items-center gap-1">
          <Badge variant="destructive" className="gap-1 text-xs cursor-pointer">
            <XCircle className="h-3 w-3" />
            Blocked — {totalIssues} item{totalIssues !== 1 ? "s" : ""}
            {blockersOpen ? (
              <ChevronDown className="h-3 w-3 ml-1" />
            ) : (
              <ChevronRight className="h-3 w-3 ml-1" />
            )}
          </Badge>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-1">
        {result.blockers.map((blocker, i) => (
          <div key={i} className="flex items-start justify-between gap-2 bg-red-50 border border-red-100 rounded p-2 text-xs">
            <span className="text-red-700 leading-snug">{blocker}</span>
            <NextStepRouter
              context={{ type: "transaction", id: transactionId, stage: transactionStage }}
              size="sm"
            />
          </div>
        ))}
        {result.missingItems.map((item, i) => (
          <div key={i} className="flex items-start justify-between gap-2 bg-amber-50 border border-amber-100 rounded p-2 text-xs">
            <span className="text-amber-700 leading-snug">{item}</span>
            <NextStepRouter
              context={{ type: "compliance", id: transactionId, stage: transactionStage }}
              size="sm"
            />
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The coordinator home's missing-profile card's primary action (wave 159 round QZ, lane FI): tell this tenant's admins the
 * coordinator needs a profile. Lives beside the closing-readiness gate because both are the coordinator home's client
 * actions and the app's module budget admits no new file. The server action reads the person, the tenant and the role from
 * the session; this button only reports what it answered — a refusal is shown as a refusal, never as "sent".
 */
export function AskAdminSetupButton() {
  const [pending, start] = useTransition()
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const ask = () => {
    setError(null)
    start(async () => {
      try {
        const res = await requestCoordinatorProfileSetup()
        if (!res.ok) { setError(res.error); return }
        setDone(res.alreadyAsked
          ? "You already asked — your admins have an unread request. Nothing new was sent."
          : `Sent. ${pluralize(res.notified, "admin")} ${res.notified === 1 ? "was" : "were"} notified.`)
      } catch {
        setError("The request could not be sent. Try again.")
      }
    })
  }

  if (done) {
    return (
      <p className="flex items-center gap-2 text-sm text-emerald-800" role="status">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
        {done}
      </p>
    )
  }
  return (
    <div className="space-y-2">
      <Button type="button" onClick={ask} disabled={pending}>
        {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
        Ask an admin to set me up
      </Button>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  )
}
