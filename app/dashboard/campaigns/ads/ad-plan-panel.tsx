"use client"

// The Google keyword plan on the campaign card (lib/ads/ad-plan.ts). It is written for the person: they read why and press once.
// Editing is there and never required.
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AdPlan, AdPlanEdit } from "@/lib/ads/ad-plan"
import { adDecisionBriefAction, approveAdPlanAction, editAdPlanAction, proposeAdPlanAction } from "./ads-campaign-actions"
import type { AdDecisionBrief } from "@/lib/ads/ad-manager"

const MATCH = { EXACT: "This exact search", PHRASE: "Searches containing this" } as const

export function AdPlanPanel({ campaignId, stored, dailyBudget, status, sent }: { campaignId: string; stored: AdPlan | null; dailyBudget: number | null; status: string; sent: boolean }) {
  const router = useRouter()
  const [plan, setPlan] = useState<AdPlan | null>(stored)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [adding, setAdding] = useState("")
  const [line, setLine] = useState<{ kind: "headlines" | "descriptions"; from: string; text: string } | null>(null)
  const asked = useRef(false)
  const [brief, setBrief] = useState<AdDecisionBrief | null>(null)
  useEffect(() => { void adDecisionBriefAction(campaignId).then(setBrief).catch(() => {}) }, [campaignId, status, plan?.version, plan?.approved_at])

  const take = (r: { ok: boolean; plan?: AdPlan; error?: string }) => {
    if (r.plan) setPlan(r.plan)
    setProblem(r.ok ? null : r.error ?? "That did not work.")
    return r.ok
  }
  const work = async <T,>(job: () => Promise<T>) => { setBusy(true); try { return await job() } catch { setProblem("That did not work. Try again.") } finally { setBusy(false) } }

  // The AI writes it on first view: nothing to press, nothing to figure out.
  useEffect(() => {
    if (plan || sent || asked.current) return
    asked.current = true
    void work(async () => take(await proposeAdPlanAction(campaignId)))
  }, [campaignId, plan, sent])

  const edit = (change: AdPlanEdit) => work(async () => take(await editAdPlanAction(campaignId, plan!.version, change)))
  const approve = () => work(async () => {
    const r = await approveAdPlanAction(campaignId, plan!.version)
    if (!r.success) return setProblem(r.error ?? "That did not work.")
    toast.success(r.message ?? "Approved")
    router.refresh()
  })

  if (!plan) {
    if (sent) return null
    return <p className="mb-4 text-sm text-muted-foreground" role="status">{problem ?? "Writing your search keywords and ad…"}</p>
  }
  const locked = sent
  const approved = !!plan.approved_at
  const total = plan.channel.groups.reduce((n, g) => n + g.keywords.length, 0)

  const go = !locked && ["draft", "pending_review", "approved"].includes(status) ? (
    <Button className="min-h-12 w-full whitespace-normal" disabled={busy || !!brief?.problem} onClick={approve}>
      {busy ? "Working…" : `${brief && !brief.mayApprove ? "Send for approval" : "Approve and start"}${dailyBudget ? ` · up to $${Number(dailyBudget).toFixed(0)}/day` : ""}`}
    </Button>
  ) : null

  return (
    <section className="mb-4 space-y-4 rounded-lg border p-3 sm:p-4" aria-label="Search ad plan" data-ad-plan>
      {brief?.home && (
        <div className="flex items-center gap-3">
          {brief.home.photo && <img src={brief.home.photo} alt={`Photo of ${brief.home.address}`} className="h-20 w-28 shrink-0 rounded-md object-cover sm:h-28 sm:w-44" />}
          <p className="min-w-0 text-sm font-medium break-words">{brief.home.address}{brief.home.city ? `, ${brief.home.city}` : ""}</p>
        </div>
      )}
      <div>
        <h3 className="text-base font-semibold">{locked ? "Your search ad" : approved ? "Approved search ad" : "Your search ad is ready to approve"}</h3>
        <p className="text-sm text-muted-foreground">{total} searches, ranked by how close the person is to booking. You do not need to change anything.</p>
        {plan.ai_note && <p className="mt-1 text-sm text-amber-800">{plan.ai_note}</p>}
      </div>

      <div className="lg:grid lg:grid-cols-[1fr_18rem] lg:items-start lg:gap-4">
        <div className="rounded-md border bg-background p-3" data-ad-preview>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            {brief?.logo && <img src={brief.logo} alt="" className="h-5 w-5 rounded-full object-contain" />}
            <span><span className="font-semibold text-foreground">Sponsored</span> · {brief?.brokerageName ?? "how it can look on Google"}</span>
          </p>
          <p className="mt-1 text-lg leading-snug text-blue-800 dark:text-blue-300 break-words">{plan.copy.headlines.slice(0, 3).join(" | ")}</p>
          <p className="text-sm break-words">{plan.copy.descriptions.slice(0, 2).join(" ")}</p>
        </div>
        <aside className="mt-3 space-y-2 rounded-md border p-3 text-sm lg:sticky lg:top-4 lg:mt-0" data-ad-decision>
          <p className="text-base font-semibold">Up to ${Number(dailyBudget ?? 0).toFixed(0)} a day</p>
          {brief?.accountName && <p className="break-words">Charged to {brief.payerWord} Google Ads account: {brief.accountName}.</p>}
          {brief?.problem && <p className="text-amber-800">{brief.problem}</p>}
          {brief && (approved
            ? <p>Approved{brief.approvedBy ? ` by ${brief.approvedBy}` : ""}.</p>
            : !brief.mayApprove && <p>{brief.waitingSince ? "Waiting for" : "Needs approval from"} {brief.approver ? `${brief.approver.name}, your ${brief.approver.role}` : "your broker"}{brief.waitingSince ? ", who is reminded every day" : ""}.</p>)}
          <div className="hidden sm:block">{go}</div>
          <p className="text-xs text-muted-foreground">Pause any time from this card. Spend stops once Google confirms it.</p>
          {brief && <p className="text-xs text-muted-foreground">{brief.estimate}</p>}
        </aside>
      </div>
      <ol className="space-y-2">
        {[...plan.channel.groups].sort((a, b) => a.rank - b.rank).map((g, i) => (
          <li key={g.tier}>
            <details className="rounded-md border" open={i === 0}>
              <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm">
                <span className="font-medium">{i + 1}. {g.name}</span> <span className="text-muted-foreground">({g.keywords.length}) — {g.intent}</span>
              </summary>
              <ul className="divide-y border-t">
                {g.keywords.map((k) => (
                  <li key={k.text} className="flex items-start justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{k.text}</p>
                      <p className="text-xs text-muted-foreground">{MATCH[k.match]} · {k.reason}</p>
                    </div>
                    {!locked && <Button size="sm" variant="ghost" className="min-h-11 shrink-0" disabled={busy} aria-label={`Remove ${k.text}`} onClick={() => edit({ remove: k.text })}>Remove</Button>}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ol>

      {!locked && (
        <details className="rounded-md border">
          <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm font-medium">Change something (optional)</summary>
          <div className="space-y-3 border-t p-3">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) void edit({ add: adding }).then((ok) => ok && setAdding("")) }}>
              <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a search" aria-label="Add a search" className="min-h-11" />
              <Button type="submit" variant="outline" className="min-h-11" disabled={busy}>Add</Button>
            </form>
            {(["headlines", "descriptions"] as const).map((kind) => (
              <ul key={kind} className="space-y-1">
                {plan.copy[kind].filter((t) => !t.startsWith("Presented by ")).map((t) => (
                  <li key={t} className="flex items-center justify-between gap-2 text-sm">
                    {line?.from === t && line.kind === kind ? (
                      <form className="flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); void edit({ line: { kind, from: t, to: line.text } }).then((ok) => ok && setLine(null)) }}>
                        <Input autoFocus value={line.text} onChange={(e) => setLine({ ...line, text: e.target.value })} aria-label="Ad line" className="min-h-11" />
                        <Button type="submit" size="sm" className="min-h-11" disabled={busy}>Save</Button>
                      </form>
                    ) : (
                      <>
                        <span className="min-w-0 break-words">{t}</span>
                        <Button size="sm" variant="ghost" className="min-h-11 shrink-0" aria-label={`Edit ${t}`} onClick={() => setLine({ kind, from: t, text: t })}>Edit</Button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ))}
            <Button variant="link" className="min-h-11 px-0" disabled={busy} onClick={() => work(async () => take(await proposeAdPlanAction(campaignId, true)))}>Write it again</Button>
          </div>
        </details>
      )}

      <details className="rounded-md border">
        <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm font-medium">What you will not pay for</summary>
        <div className="space-y-1 border-t p-3 text-sm text-muted-foreground">
          <p>Searches we always skip: {plan.channel.negatives.join(", ")}.</p>
          <p>Names we never bid on: {plan.channel.neverBid.join(", ")}.</p>
        </div>
      </details>

      {brief && (
        <ul className="space-y-0.5 text-xs text-muted-foreground" data-ad-checks>
          {brief.checks.map((c) => <li key={c.label} className={c.ok ? "" : "text-amber-800"}>{c.ok ? "Checked" : "Needs attention"}: {c.label}</li>)}
        </ul>
      )}

      {problem && <p className="text-sm text-red-700" role="alert">{problem}</p>}
      {go && <div className="sticky bottom-0 z-10 -mx-3 border-t bg-background p-3 sm:hidden" data-ad-phone-action>{go}</div>}
    </section>
  )
}
