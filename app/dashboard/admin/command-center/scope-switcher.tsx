"use client"

// Scope switcher — lets a brokerage-wide viewer (broker / broker_admin / admin / superadmin) drill the
// Command Center down to one office, team, or agent and back. The egress scope plumbing already filters
// the data server-side; this just drives the ?view= param the page reads. A narrower viewer (a location
// admin, team lead, or agent) sees only the static scope label (no switcher) — they can't widen scope.

import { useRouter, useSearchParams, usePathname } from "next/navigation"
import { useTransition } from "react"

export interface ScopeOption {
  /** "all" | "location:<id>" | "team:<id>" | "agent:<userId>" */
  value: string
  label: string
}

export function ScopeSwitcher({
  label,
  canSwitch,
  options,
  current,
}: {
  label: string
  canSwitch: boolean
  options: ScopeOption[]
  current: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function onChange(value: string) {
    const next = new URLSearchParams(Array.from(params.entries()))
    if (value === "all") next.delete("view")
    else next.set("view", value)
    startTransition(() => router.push(`${pathname}${next.toString() ? `?${next}` : ""}`))
  }

  if (!canSwitch) {
    return (
      <span className="inline-flex max-w-full items-center rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground break-words">
        {label}
      </span>
    )
  }

  return (
    // Stacks under the heading on a phone and fills the row (wave 159 round QZ, lane FA: at 360 / 390 the select was cut off).
    <div className="flex w-full flex-col gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
      <span className="text-xs text-muted-foreground">Viewing</span>
      <select
        aria-label="Command Center scope"
        className="min-h-touch w-full max-w-full rounded-md border bg-background px-2 py-1 text-sm sm:w-auto"
        value={current}
        disabled={isPending}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}
