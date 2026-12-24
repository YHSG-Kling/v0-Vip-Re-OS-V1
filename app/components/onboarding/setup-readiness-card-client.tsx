"use client"

import { useEffect, useState, type ReactNode } from "react"
import { getMySetupReadiness } from "@/app/actions/setup-readiness"
import { SetupReadinessCardView } from "./setup-readiness-view"
import type { SetupReadiness } from "@/lib/onboarding/setup-readiness"

/**
 * Client setup-readiness card — fetches readiness via the server action on mount. For CLIENT dashboards.
 *
 * WAVE 159 (lane FB): ONE SETUP METER AT A TIME. The agent home stacked two meters with two numbers — "Critical setup 17% ·
 * 1/6" (CriticalSetupMeterClient) above "Complete your setup 11% · 1 of 9" (this card). This personal checklist is the
 * survivor while its REQUIRED steps are unfinished (it names the next one). `whenRequiredDone` is what takes over once they are
 * done — the agent home passes the compact critical meter, which itself renders nothing when every critical item is in place.
 */
export function SetupReadinessCardClient({ whenRequiredDone, footer }: {
  whenRequiredDone?: ReactNode
  /** Drawn INSIDE the checklist card, from the same readiness read (wave 159 round QZ pass 7, lane UA: the agent home's
   *  "System Readiness" card repeated this checklist beside it with hard-coded statuses; it is now this card's one-line
   *  connections footer, app/dashboard/agent/components/agent-system-readiness.tsx). */
  footer?: (readiness: SetupReadiness) => ReactNode
} = {}) {
  const [readiness, setReadiness] = useState<SetupReadiness | null>(null)
  useEffect(() => { getMySetupReadiness().then(setReadiness).catch(() => setReadiness(null)) }, [])
  if (!readiness) return null
  // Required steps done → the meter that takes over, ALONE ("Finish polishing" stays on /dashboard/getting-started).
  if (readiness.isComplete && whenRequiredDone) return <>{whenRequiredDone}</>
  return <SetupReadinessCardView readiness={readiness} footer={footer?.(readiness)} />
}
