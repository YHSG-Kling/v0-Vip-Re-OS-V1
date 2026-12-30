"use client"

/** Apply or roll back one shared state rule — platform staff only (the action gates; these are just its buttons). */
import { useState } from "react"
import { applyStateRuleAsPlatformStaffAction } from "@/app/actions/superadmin/state-rules"

export function StateRuleDecision(props: { brokerageId: string; proposalId: string; direction: "promote" | "rollback" }) {
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <span className="shrink-0">
      <button
        type="button"
        disabled={busy}
        className="rounded border px-2 py-0.5 text-xs"
        onClick={async () => {
          setBusy(true)
          const r = await applyStateRuleAsPlatformStaffAction(props.brokerageId, props.proposalId, props.direction)
          setBusy(false)
          setNote(r.ok ? "Done." : r.error)
        }}
      >
        {busy ? "Working…" : props.direction === "promote" ? "Apply to every brokerage in the state" : "Roll back"}
      </button>
      {note ? <span className="ml-2 text-xs text-muted-foreground">{note}</span> : null}
    </span>
  )
}
