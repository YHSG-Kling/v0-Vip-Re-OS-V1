"use client"

/**
 * The "managers talking" hero feed — the inter-manager bus made visible.
 *
 * This is the product's signature differentiator: a real-estate team of AI managers
 * coordinating out loud (who told whom what, and what the addressed manager DID about
 * it), rendered as a live negotiation rather than a flat log. Every line is a real
 * row on manager_signals (publishManagerSignal → loadRecentManagerTalk); nothing here
 * is decorative mock data.
 *
 * Manager identity colors come from the canonical MANAGERS registry (single source of
 * truth) and the coordination KIND is computed by classifyCoordination — so the visual
 * vocabulary can't drift from the governed bus.
 */

import { useState, useTransition } from "react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Loader2 } from "lucide-react"
import type { ManagerTalkLine } from "@/lib/kernel/manager-signals"
import {
  resolveDeadlineConflictAction,
  approveStageAdvanceAction,
  dismissStageCandidateAction,
  resolveAutonomyRatchetAction,
} from "@/app/actions/document-kernel-review"
import { ManagerChip, relTime } from "@/app/components/shared/ManagerChip"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { SERVER_UNREACHABLE_LINE } from "@/lib/errors/error-classifier"

// Coordination-kind visual vocabulary so the feed reads as a negotiation, not a log.
const KIND_STYLE: Record<
  string,
  { border: string; chip: string; icon: string; label: string }
> = {
  escalation: { border: "border-l-red-500",    chip: "bg-red-100 text-red-800",      icon: "🚨", label: "Escalation" },
  alert:      { border: "border-l-amber-500",  chip: "bg-amber-100 text-amber-900",  icon: "⚠️", label: "Alert" },
  handoff:    { border: "border-l-sky-500",    chip: "bg-sky-100 text-sky-800",      icon: "🤝", label: "Hand-off" },
  deferral:   { border: "border-l-slate-400",  chip: "bg-slate-100 text-slate-700",  icon: "↩︎", label: "Deferral" },
  update:     { border: "border-l-indigo-400", chip: "bg-indigo-50 text-indigo-700", icon: "•",  label: "Update" },
}

// `accentFor`/`domainFor`/`initials`/`relTime`/`ManagerChip` — same-body
// census, round 4 (2026-09-09, lane FC): DELETED, byte-identical to
// app/components/shared/ManagerChip.tsx (imported above).

/** The one-click human decisions on the kernel's amber proposals — the
 *  approve/decline happens ON the feed line, lands in policy_decisions +
 *  consumed_action, so the negotiation resolves where it's read. */
function ProposalActions({
  line,
  onResolved,
}: {
  line: ManagerTalkLine
  onResolved: (id: string, actionText: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const run = (key: string, fn: () => Promise<{ ok: boolean; message?: string; error?: string; blockers?: string[] }>) => {
    setBusy(key)
    setError(null)
    startTransition(async () => {
      try {
        const r = await fn()
        if (r.ok) onResolved(line.id, r.message ?? "resolved")
        else setError(r.blockers?.length ? `Blocked: ${r.blockers.join("; ")}` : r.error ?? "Failed")
      } catch {
        setError(SERVER_UNREACHABLE_LINE)
      } finally {
        setBusy(null)
      }
    })
  }

  if (line.signalType === "deadline_conflict_finding") {
    const proposed = String(line.payload?.proposed_date ?? "")
    const current = line.payload?.current_date ? String(line.payload.current_date) : null
    return (
      <div className="space-y-1 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("adopt", () => resolveDeadlineConflictAction({ signalId: line.id, adopt: true }))}>
            {busy === "adopt" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            {current ? `Adopt the document's ${proposed}` : `Track ${proposed}`}
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("keep", () => resolveDeadlineConflictAction({ signalId: line.id, adopt: false }))}>
            {busy === "keep" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            {current ? `Keep ${current}` : "Don't track it"}
          </Button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>
    )
  }

  if (line.signalType === "stage_advance_candidate") {
    // WAVE 159 (159K1): the stage in words (the shell's status vocabulary), never the stored key with its underscores dropped.
    const toStage = plainLabel(STATUS_LABEL, String(line.payload?.to_stage ?? ""), "the next stage").toLowerCase()
    return (
      <div className="space-y-1 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("advance", () => approveStageAdvanceAction({ signalId: line.id }))}>
            {busy === "advance" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Advance to {toStage}
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("dismiss", () => dismissStageCandidateAction({ signalId: line.id }))}>
            {busy === "dismiss" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Not yet
          </Button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>
    )
  }

  if (line.signalType === "autonomy_ratchet_proposal") {
    const shape = plainLabel({}, String(line.payload?.deadline_type ?? line.payload?.shape ?? "this move")).toLowerCase()
    return (
      <div className="space-y-1 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("grant", () => resolveAutonomyRatchetAction({ signalId: line.id, grant: true }))}>
            {busy === "grant" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Grant it — run {shape} green
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null}
            onClick={() => run("decline", () => resolveAutonomyRatchetAction({ signalId: line.id, grant: false }))}>
            {busy === "decline" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Keep it human
          </Button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>
    )
  }

  return null
}

const ACTIONABLE_TYPES = new Set(["deadline_conflict_finding", "stage_advance_candidate", "autonomy_ratchet_proposal"])

export function ManagerTalkFeed({ talk: initialTalk }: { talk: ManagerTalkLine[] }) {
  const [talk, setTalk] = useState<ManagerTalkLine[]>(initialTalk ?? [])
  const markResolved = (id: string, actionText: string) =>
    setTalk((prev) => prev.map((t) => (t.id === id ? { ...t, status: "consumed", consumedAction: actionText } : t)))
  // Wave 150 (lane 150DAC): an empty feed SAYS so — a section that vanished read as "not built".
  if (!talk || talk.length === 0) {
    return (
      // ONE line when there is nothing to list (wave 159 round QZ, fix lane FQ1).
      <section aria-label="Managers talking">
        {/* The label and the sentence are two parts of one line ("Managers talking · No … yet"), so the empty state is said in the
            vocabulary scripts/command-center-surface-guard.ts recognises (lane R1). */}
        <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Managers talking</span> · No manager-to-manager messages yet in this view.</p>
      </section>
    )
  }
  const open = talk.filter((t) => t.status === "open").length

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative flex h-2.5 w-2.5" aria-hidden>
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
        </span>
        {/* h3: a part of "Your AI managers" (command-center-client.tsx, lane WF). */}
        <h3 className="text-lg font-semibold">Managers talking</h3>
        <span className="text-xs text-muted-foreground">
          {talk.length} recent{open > 0 ? ` · ${open} awaiting` : ""}
        </span>
      </div>

      <ol className="space-y-2">
        {talk.map((t) => {
          const k = KIND_STYLE[t.kind] ?? KIND_STYLE.update
          return (
            <li key={t.id}>
              <Card className={`border-l-4 ${k.border} px-4 py-2.5`}>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ManagerChip mkey={t.fromKey} label={t.fromLabel} />
                    <span className="text-xs text-muted-foreground">→</span>
                    <ManagerChip mkey={t.toKey} label={t.toLabel} />
                    <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${k.chip}`}>
                      {k.icon} {k.label}
                    </span>
                    <span className="ml-auto text-[11px] text-muted-foreground">{relTime(t.createdAt)}</span>
                  </div>
                  <p className="text-sm text-foreground">{t.message}</p>
                  {t.status === "consumed" && t.consumedAction ? (
                    <div className="flex items-start gap-1.5 rounded-md bg-green-50 px-2 py-1">
                      <span className="shrink-0 text-xs font-medium text-green-700">
                        {ACTIONABLE_TYPES.has(t.signalType) ? "Resolved" : `${t.toLabel} acted`}
                      </span>
                      <span className="text-xs text-green-800">— {t.consumedAction}</span>
                    </div>
                  ) : t.status === "open" && ACTIONABLE_TYPES.has(t.signalType) ? (
                    <ProposalActions line={t} onResolved={markResolved} />
                  ) : t.status === "open" ? (
                    <p className="text-xs text-amber-700">⏳ awaiting {t.toLabel}</p>
                  ) : null}
                </div>
              </Card>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
