"use client"

/**
 * "Command your team" bar — the One Command Center capstone. Type a plain-language instruction
 * ("what should I do today", "what do you know about the Hendersons", "cut a reel for 44 Birch")
 * and it routes through the SAME dispatcher the voice admin uses (runTeamCommand → the shared
 * dispatchTeamCommand). Read-only commands answer inline; acting verbs propose governed work into
 * the approval gate (nothing sends autonomously). Text and voice share one brain.
 */

import { useState, useTransition } from "react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { runTeamCommand } from "@/app/actions/command-center"
import { SERVER_UNREACHABLE_LINE } from "@/lib/errors/error-classifier"

// Every example is GENERIC (wave 159 round QZ, fix lane FQ1): the chips named "the Hendersons", "44 Birch" and "12 Oak Street"
// on every tenant — an empty brokerage included — so they read as records this brokerage holds. A chip is a shape of question,
// never a client or an address the tenant does not have; the person types their own names.
const EXAMPLES = [
  "What should I do today?",
  "Which deals are at risk this week?",
  "Which past clients haven't we talked to lately?",
  "Draft a reel for my newest listing",
]

export function CommandBar() {
  const [text, setText] = useState("")
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ ok: boolean; spoken: string; acting?: boolean } | null>(null)

  function submit() {
    const q = text.trim()
    if (!q || pending) return
    setResult(null)
    start(async () => {
      try {
        const r = await runTeamCommand(q)
        setResult(r)
      } catch {
        setResult({ ok: false, spoken: SERVER_UNREACHABLE_LINE })
      }
    })
  }

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Command your team</h2>
      <Card className="space-y-3 p-4">
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") submit() }}
            disabled={pending}
            placeholder="Tell the team what to do…"
            aria-label="Command your AI team"
            aria-describedby="command-bar-hint"
            className="min-h-touch min-w-0 flex-1 rounded-md border border-slate-300 bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-60"
          />
          <Button onClick={submit} disabled={pending || !text.trim()} className="min-h-touch">
            {pending ? "Working…" : "Send"}
          </Button>
        </div>
        {/* WHY SEND IS OFF (wave 159 round QZ pass 9, lane WC — the review: "Send" looked disabled and gave no hint). It is off
            until there is something to send, and says so; the input points to this line (aria-describedby). */}
        <p id="command-bar-hint" className="text-xs text-muted-foreground" data-command-hint={text.trim() ? "ready" : "empty"}>
          {pending
            ? "Working on it — the answer appears below."
            : text.trim()
              ? "Press Send or Enter. A request that acts is proposed into the approval queue first — nothing sends on its own."
              : "Type an instruction or pick an example below — Send turns on once there is text."}
        </p>

        {!result && !pending && (
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              // 44 px at EVERY width, 14 px text (wave 159 round QZ pass 9i, lane WK — the review at 1440: the chips were ~24px tall
              // with 12px words; lane FR-A's 44px stopped at lg). The same chips, the same examples.
              <button
                key={ex}
                type="button"
                onClick={() => setText(ex)}
                className="inline-flex min-h-touch items-center rounded-full bg-slate-100 px-3.5 py-1 text-sm text-slate-700 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {result && (
          <div className={`rounded-md px-3 py-2 text-sm ${result.ok ? "bg-slate-50 text-foreground" : "bg-amber-50 text-amber-800"}`}>
            <p>{result.spoken}</p>
            {result.ok && result.acting && (
              <p className="mt-1 text-xs text-green-700">✓ Proposed into the approval gate — review it below before it sends.</p>
            )}
          </div>
        )}
      </Card>
    </section>
  )
}
