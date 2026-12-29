"use client"

import Link from "next/link"
import type { SetupReadiness } from "@/lib/onboarding/setup-readiness"

/**
 * <AgentSystemReadiness> — the agent's connections, as ONE line inside "Complete your setup".
 *
 * WAVE 159 round QZ pass 7 (lane UA) — the review of the agent home: "System Readiness: five rows of 'Not confirmed',
 * repeating the 'Complete your setup' checklist above", and "fold System Readiness into 'Complete your setup'". It was a card
 * of its own whose five statuses were HARD-CODED to "Not confirmed" ("show gray 'Not confirmed' unless parent passes live
 * status" — no parent ever did), so it could never say what was connected. Folded onto the survivor:
 *   · the statuses are now the setup checklist's OWN live detections — its `integrations` items
 *     (lib/onboarding/setup-readiness.ts SETUP_ITEMS: email or phone, payout, calendar, MLS / IDX, CRM, transaction & e-sign,
 *     finance), the same reads that card's percentage is built from, never a second guess;
 *   · it renders inside that card (app/components/onboarding/setup-readiness-view.tsx `footer`, handed in by
 *     app/components/onboarding/setup-readiness-card-client.tsx), never as a second card beside it;
 *   · its door is the one every one of those items opens: the Connections page (/settings/connections). The old card's other
 *     doors are all still one tap away — calendar settings, IDX and the integrations list from Settings
 *     (app/components/settings/SettingsSidebar.tsx), the video avatar as the checklist's own "Set up your video avatar"
 *     step, and portal clients from the sidebar.
 * Renders nothing when the role has no integration items (nothing to say is not "Not confirmed").
 */
export function AgentSystemReadiness({ readiness }: { readiness: SetupReadiness }) {
  const items = readiness.items.filter((i) => i.category === "integrations")
  if (items.length === 0) return null
  const done = items.filter((i) => i.done).length
  const notYet = items.filter((i) => !i.done).map((i) => i.label.replace(/^Connect (your )?/, ""))
  const named = notYet.slice(0, 3).join(", ")
  const more = notYet.length > 3 ? ` and ${notYet.length - 3} more` : ""
  return (
    <div data-system-readiness="" className="mt-3 flex flex-col gap-1 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <p className="min-w-0 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Connections: {done} of {items.length} connected</span>
        {notYet.length > 0 ? <> — not yet: {named}{more}.</> : <> — all connected.</>}
      </p>
      <Link href="/settings/connections" className="inline-flex min-h-touch shrink-0 items-center self-start text-xs font-medium text-primary underline-offset-2 hover:underline sm:self-auto">
        Open connections →
      </Link>
    </div>
  )
}
