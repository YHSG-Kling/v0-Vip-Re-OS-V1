"use client"

import { useEffect, useState, useTransition } from "react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  previewRuleRouting,
  routingStepsInForce,
  stepListWords,
  RULE_TYPES,
  RULE_TYPE_LABELS,
  RULE_TYPE_HELP,
  type MatchableRule,
  type RuleType as MatcherRuleType,
} from "@/lib/lead-assignment/rule-matcher"
import {
  saveAssignmentRuleAction,
  toggleAssignmentRuleAction,
  deleteAssignmentRuleAction,
  previewFallbackAssigneeAction,
} from "@/app/actions/admin/assignment-rules"
import { LEAD_SOURCE_LABELS, normalizeLeadSource } from "@/lib/constants"

// The five methods a broker can choose, from the routing module — the same
// values assignment_rules.rule_type admits. 'manual' was admitted by the column
// and offered by no picker, so a broker could not choose to hold leads for a
// person at all.
type RuleType = MatcherRuleType

interface AssignmentRule {
  id: string
  name: string
  rule_type: RuleType
  conditions: Record<string, unknown>
  agent_ids: string[]
  team_id: string | null
  priority: number
  is_active: boolean
  times_triggered: number
}

interface TeamOption {
  id: string
  name: string
}

interface AgentOption {
  id: string
  full_name: string | null
  users?: { first_name: string | null; last_name: string | null } | null
}

// Labels and help come from the routing module, so what the picker PROMISES and
// what the engine DOES cannot drift. They did: until this change every method
// except round_robin fell through to pool[0], so "Load Balance" and
// "Specialization" both meant "always the first agent in the list".

function conditionsSummary(conditions: Record<string, unknown>): string {
  const parts: string[] = []
  if (conditions.min_score !== undefined) parts.push(`Score ≥ ${conditions.min_score}`)
  if (conditions.max_score !== undefined) parts.push(`Score ≤ ${conditions.max_score}`)
  if (Array.isArray(conditions.zip_codes) && conditions.zip_codes.length > 0)
    parts.push(`ZIPs: ${(conditions.zip_codes as string[]).join(", ")}`)
  if (Array.isArray(conditions.sources) && conditions.sources.length > 0)
    parts.push(`Sources: ${(conditions.sources as string[]).join(", ")}`)
  if (Array.isArray(conditions.urgency_levels) && conditions.urgency_levels.length > 0)
    parts.push(`Urgency: ${(conditions.urgency_levels as string[]).join(", ")}`)
  if (Array.isArray(conditions.motivation_types) && conditions.motivation_types.length > 0)
    parts.push(`Motivation: ${(conditions.motivation_types as string[]).join(", ")}`)
  if (Array.isArray(conditions.contact_personas) && conditions.contact_personas.length > 0)
    parts.push(`Personas: ${(conditions.contact_personas as string[]).join(", ")}`)
  return parts.length > 0 ? parts.join(" · ") : "All contacts"
}

// The urgency vocabulary leads.urgency_level admits (CHECK: cold, cool, hot,
// warm — scripts/check-vocabularies.ts), hottest first. The preview offers
// exactly these, so it can never test a value the column cannot hold.
const URGENCY_OPTIONS = [
  { value: "hot", label: "Hot" },
  { value: "warm", label: "Warm" },
  { value: "cool", label: "Cool" },
  { value: "cold", label: "Cold" },
] as const

// Radix Select cannot carry an empty value, so "any" is a sentinel that the
// preview turns back into null before it reaches the matcher.
const ANY = "__any__"

/** A raw lead source, worded with the one lead-source vocabulary. */
function sourceLabel(raw: string): string {
  const canonical = normalizeLeadSource(raw)
  if (canonical) return LEAD_SOURCE_LABELS[canonical]
  return raw.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase())
}

function agentDisplayName(a: AgentOption): string | null {
  return (a.full_name ?? [a.users?.first_name, a.users?.last_name].filter(Boolean).join(" ")) || null
}

const EMPTY_FORM = {
  name: "",
  rule_type: "round_robin" as RuleType,
  priority: 10,
  agent_ids: [] as string[],
  min_score: "",
  max_score: "",
  zip_codes: "",
  sources: "",
  urgency_levels: "",
  motivation_types: "",
  contact_personas: "",
  team_id: "" as string,
}

const EMPTY_PREVIEW = { lead_score: "75", property_zip_code: "", source: ANY, urgency_level: ANY }

export default function AssignmentRulesPage() {
  const supabase = createClient()
  const [rules, setRules] = useState<AssignmentRule[]>([])
  const [agents, setAgents] = useState<AgentOption[]>([])
  const [brokerageId, setBrokerageId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<AssignmentRule | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [isPending, startTransition] = useTransition()
  const [planTier, setPlanTier] = useState<string | null>(null)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [teamMembers, setTeamMembers] = useState<Record<string, string[]>>({})
  const [preview, setPreview] = useState(EMPTY_PREVIEW)
  const [leadSources, setLeadSources] = useState<string[]>([])
  // The NAMED answer when no rule matches the test contact (lane FQ5): the server asks the engine's own default-method
  // resolver (previewFallbackAssigneeAction → assignByDefaultMethod, read only) who would receive it.
  const [fallback, setFallback] = useState<
    | { state: "loading" }
    | { state: "done"; agentName: string | null; method: string; reason: string | null; held: boolean }
    | { state: "error"; error: string }
    | null
  >(null)

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (loading || planTier === "solo_agent") return
    const hints = {
      lead_score: preview.lead_score === "" ? null : Number(preview.lead_score),
      property_zip_code: preview.property_zip_code || null,
      source: preview.source === ANY ? null : preview.source,
      urgency_level: preview.urgency_level === ANY ? null : preview.urgency_level,
    }
    if (previewRuleRouting(rules as unknown as MatchableRule[], hints, { teamMembers }).rule) return
    let live = true
    setFallback({ state: "loading" })
    const t = setTimeout(async () => {
      try {
        const res = await previewFallbackAssigneeAction({ leadScore: hints.lead_score, zip: hints.property_zip_code, source: hints.source, urgency: hints.urgency_level })
        if (!live) return
        setFallback(res.ok ? { state: "done", agentName: res.agentName, method: res.method, reason: res.reason, held: res.held } : { state: "error", error: res.error })
      } catch {
        if (live) setFallback({ state: "error", error: "The default assignment could not be worked out right now." })
      }
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [loading, planTier, rules, teamMembers, preview.lead_score, preview.property_zip_code, preview.source, preview.urgency_level])

  async function load() {
    setLoading(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: profile } = await supabase
        .from("users")
        .select("brokerage_id")
        .eq("id", user.id)
        .single()

      if (!profile?.brokerage_id) return
      setBrokerageId(profile.brokerage_id)

      const [{ data: rulesData }, { data: agentsData }, { data: brokerageRow }, { data: teamsData }, sourcesRes] = await Promise.all([
        supabase
          .from("assignment_rules")
          .select("id, name, rule_type, conditions, agent_ids, team_id, priority, is_active, times_triggered")
          .eq("brokerage_id", profile.brokerage_id)
          .order("priority", { ascending: false }),
        supabase
          .from("agents")
          .select("id, team_id, users!user_id ( first_name, last_name )")
          .eq("brokerage_id", profile.brokerage_id)
          .eq("is_active", true),
        supabase
          .from("brokerages")
          .select("plan_tier")
          .eq("id", profile.brokerage_id)
          .maybeSingle(),
        supabase
          .from("teams")
          .select("id, name")
          .eq("brokerage_id", profile.brokerage_id)
          .is("deleted_at", null),
        // The tenant's real lead sources, so the preview offers what this
        // brokerage actually receives instead of a free-text guess.
        supabase
          .from("leads")
          .select("source")
          .eq("brokerage_id", profile.brokerage_id)
          .not("source", "is", null)
          .limit(1000),
      ])

      setRules((rulesData ?? []) as AssignmentRule[])
      setAgents((agentsData ?? []) as AgentOption[])
      setPlanTier((brokerageRow as { plan_tier?: string } | null)?.plan_tier ?? null)
      setTeams((teamsData ?? []) as TeamOption[])
      // Sources named by a rule are always offered; the leads read only adds to
      // them, so a refused read narrows the list instead of emptying it.
      const sourceSet = new Set<string>()
      for (const r of (rulesData ?? []) as AssignmentRule[]) {
        const named = (r.conditions ?? {}).sources
        if (Array.isArray(named)) for (const v of named) if (typeof v === "string" && v) sourceSet.add(v)
      }
      if (sourcesRes.error) {
        console.error("[assignment-rules] lead sources read refused:", sourcesRes.error.message)
      } else {
        for (const row of (sourcesRes.data ?? []) as Array<{ source: string | null }>) if (row.source) sourceSet.add(row.source)
      }
      setLeadSources([...sourceSet].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b))))
      // teams.id -> member agents.id, for team-scoped rules without explicit agents
      const members: Record<string, string[]> = {}
      for (const a of (agentsData ?? []) as Array<{ id: string; team_id?: string | null }>) {
        if (a.team_id) (members[a.team_id] ??= []).push(a.id)
      }
      setTeamMembers(members)
    } finally {
      setLoading(false)
    }
  }

  function openCreate() {
    setEditingRule(null)
    setForm(EMPTY_FORM)
    setModalOpen(true)
  }

  function openEdit(rule: AssignmentRule) {
    setEditingRule(rule)
    const cond = rule.conditions ?? {}
    setForm({
      name: rule.name,
      rule_type: rule.rule_type,
      priority: rule.priority,
      agent_ids: rule.agent_ids ?? [],
      min_score: cond.min_score !== undefined ? String(cond.min_score) : "",
      max_score: cond.max_score !== undefined ? String(cond.max_score) : "",
      zip_codes: Array.isArray(cond.zip_codes) ? (cond.zip_codes as string[]).join(", ") : "",
      sources: Array.isArray(cond.sources) ? (cond.sources as string[]).join(", ") : "",
      urgency_levels: Array.isArray(cond.urgency_levels)
        ? (cond.urgency_levels as string[]).join(", ")
        : "",
      motivation_types: Array.isArray(cond.motivation_types)
        ? (cond.motivation_types as string[]).join(", ")
        : "",
      contact_personas: Array.isArray(cond.contact_personas)
        ? (cond.contact_personas as string[]).join(", ")
        : "",
      team_id: rule.team_id ?? "",
    })
    setModalOpen(true)
  }

  function buildConditions(): Record<string, unknown> {
    const cond: Record<string, unknown> = {}
    if (form.min_score !== "") cond.min_score = Number(form.min_score)
    if (form.max_score !== "") cond.max_score = Number(form.max_score)
    if (form.zip_codes.trim() !== "")
      cond.zip_codes = form.zip_codes.split(",").map((z) => z.trim()).filter(Boolean)
    if (form.sources.trim() !== "")
      cond.sources = form.sources.split(",").map((s) => s.trim()).filter(Boolean)
    if (form.urgency_levels.trim() !== "")
      cond.urgency_levels = form.urgency_levels.split(",").map((u) => u.trim()).filter(Boolean)
    if (form.motivation_types.trim() !== "")
      cond.motivation_types = form.motivation_types.split(",").map((m) => m.trim()).filter(Boolean)
    if (form.contact_personas.trim() !== "")
      cond.contact_personas = form.contact_personas.split(",").map((c) => c.trim()).filter(Boolean)
    return cond
  }

  function handleSave() {
    if (!brokerageId) return
    startTransition(async () => {
      // Privileged write routes through the admin-gated server action (brokerage
      // pinned server-side) — never a direct client write to assignment_rules.
      const res = await saveAssignmentRuleAction({
        id: editingRule?.id ?? null,
        name: form.name,
        ruleType: form.rule_type,
        conditions: buildConditions(),
        agentIds: form.agent_ids,
        teamId: form.team_id || null,
        priority: form.priority,
        isActive: editingRule?.is_active ?? true,
      })
      if (!res.ok) {
        window.alert(res.error)
        return
      }
      setModalOpen(false)
      await load()
    })
  }

  function handleToggleActive(rule: AssignmentRule) {
    startTransition(async () => {
      const res = await toggleAssignmentRuleAction(rule.id, !rule.is_active)
      if (!res.ok) window.alert(res.error)
      await load()
    })
  }

  function handleDelete(rule: AssignmentRule) {
    if (!window.confirm(`Delete rule "${rule.name}"? Contacts it would have routed fall through to lower-priority rules, then the brokerage's default method.`)) return
    startTransition(async () => {
      const res = await deleteAssignmentRuleAction(rule.id)
      if (!res.ok) window.alert(res.error)
      await load()
    })
  }

  function toggleAgentId(agentId: string) {
    setForm((prev) => ({
      ...prev,
      agent_ids: prev.agent_ids.includes(agentId)
        ? prev.agent_ids.filter((id) => id !== agentId)
        : [...prev.agent_ids, agentId],
    }))
  }

  if (loading) {
    return (
      <main className="p-6">
        <p className="text-muted-foreground">Loading assignment rules...</p>
      </main>
    )
  }

  return (
    <main className="p-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Assignment Rules</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Choose which agent receives a contact once a lead is qualified or shows buying intent. Unqualified leads stay with the brokerage&apos;s lead desk.
          </p>
        </div>
        <Button onClick={openCreate} className="self-start shrink-0">+ Add Rule</Button>
      </div>

      {/* HOW ASSIGNMENT RESOLVES — the canonical precedence chain, shown truthfully.
          Same order resolveAgentForContact / Engine 2 run: a contact created from a
          qualified lead (or captured from a form) is routed by the FIRST step that
          produces an agent. Behind a disclosure (lane FQ5): ~330px of rule prose sat above
          Preview and Active Rules, pushing the rules list below the fold at 1440. */}
      <Card className="py-0 gap-0">
        <details className="group">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-6 py-4 text-base font-semibold leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
            <span aria-hidden className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
            How routing works
            <span className="ml-2 text-sm font-normal text-muted-foreground">— the five steps every qualified contact passes through</span>
          </summary>
        <CardContent className="pb-5">
          <ol className="space-y-2 text-sm">
            <li className="flex gap-3">
              <Badge variant="outline" className="shrink-0 self-start">1</Badge>
              <div>
                <span className="font-medium">Capture owner</span>
                <span className="text-muted-foreground"> — a form, QR code, or ad tagged to a specific agent keeps that agent, regardless of rules below.</span>
              </div>
            </li>
            <li className="flex gap-3">
              <Badge variant="outline" className="shrink-0 self-start">2</Badge>
              <div>
                <span className="font-medium">Solo-agent shortcut</span>
                <span className="text-muted-foreground"> — on a solo plan every contact goes to the solo agent. </span>
                {planTier === "solo_agent" ? (
                  <Badge className="ml-1">ACTIVE for this brokerage — rules below are bypassed</Badge>
                ) : (
                  <Badge variant="secondary" className="ml-1">not a solo plan — skipped</Badge>
                )}
              </div>
            </li>
            <li className="flex gap-3">
              <Badge variant="outline" className="shrink-0 self-start">3</Badge>
              <div>
                <span className="font-medium">Your rules below</span>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
                  <li>Highest priority wins: the first rule whose conditions all match the contact picks the agent (Round Robin rotates; the other types take the first agent).</li>
                  <li>Team rules stay inside the team: they outrank brokerage-wide rules at equal priority, never fire for a contact that belongs to a different team, and choose among the team&apos;s members when no agents are hand-picked. That is how a team plan or a multi-location brokerage (each office is a team) keeps its contacts in-house.</li>
                </ul>
              </div>
            </li>
            <li className="flex gap-3">
              <Badge variant="outline" className="shrink-0 self-start">4</Badge>
              <div>
                <span className="font-medium">Team fallback</span>
                <span className="text-muted-foreground"> — a contact with a team affinity (its capture owner's team) is placed by the brokerage's default method among that team's agents first, then goes to the team lead, before ever leaving the team.</span>
              </div>
            </li>
            <li className="flex gap-3">
              <Badge variant="outline" className="shrink-0 self-start">5</Badge>
              <div>
                <span className="font-medium">Default method</span>
                <span className="text-muted-foreground"> — when nothing above fires, the brokerage's default assignment method (set in Settings) picks among the active agents. No qualified contact is ever left without an agent unless that method is Manual.</span>
              </div>
            </li>
          </ol>
        </CardContent>
        </details>
      </Card>

      {/* ROUTING PREVIEW — dry-runs step 3 with the EXACT matcher the engine uses
          (lib/lead-assignment/rule-matcher.ts). Pure client-side, no writes. */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Preview routing</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label htmlFor="pv-score" className="text-xs text-muted-foreground">Lead score</Label>
              <Input id="pv-score" type="number" value={preview.lead_score}
                onChange={(e) => setPreview((p) => ({ ...p, lead_score: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pv-zip" className="text-xs text-muted-foreground">ZIP</Label>
              <Input id="pv-zip" inputMode="numeric" placeholder="Any ZIP" value={preview.property_zip_code}
                onChange={(e) => setPreview((p) => ({ ...p, property_zip_code: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pv-source" className="text-xs text-muted-foreground">Source</Label>
              <Select value={preview.source} onValueChange={(v) => setPreview((p) => ({ ...p, source: v }))}>
                <SelectTrigger id="pv-source"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Any source</SelectItem>
                  {leadSources.map((src) => (
                    <SelectItem key={src} value={src}>{sourceLabel(src)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pv-urgency" className="text-xs text-muted-foreground">Urgency</Label>
              <Select value={preview.urgency_level} onValueChange={(v) => setPreview((p) => ({ ...p, urgency_level: v }))}>
                <SelectTrigger id="pv-urgency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Any urgency</SelectItem>
                  {URGENCY_OPTIONS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground" data-testid="preview-tested">
            Testing a contact with score {preview.lead_score === "" ? "not set" : preview.lead_score}
            {" · "}{preview.property_zip_code ? `ZIP ${preview.property_zip_code}` : "any ZIP"}
            {" · "}{preview.source === ANY ? "any source" : sourceLabel(preview.source)}
            {" · "}{preview.urgency_level === ANY ? "any urgency" : `${preview.urgency_level} urgency`}
          </p>
          {(() => {
            if (planTier === "solo_agent") {
              return (
                <p className="text-sm">
                  <Badge>Solo-agent shortcut</Badge>
                  <span className="text-muted-foreground ml-2">This brokerage is on a solo plan — every contact routes to the solo agent before rules are consulted.</span>
                </p>
              )
            }
            const result = previewRuleRouting(rules as unknown as MatchableRule[], {
              lead_score: preview.lead_score === "" ? null : Number(preview.lead_score),
              property_zip_code: preview.property_zip_code || null,
              source: preview.source === ANY ? null : preview.source,
              urgency_level: preview.urgency_level === ANY ? null : preview.urgency_level,
            }, { teamMembers })
            if (result.rule) {
              // Three honest outcomes: one named agent, a capacity shortlist the
              // database settles at assignment time, or a manual rule that
              // deliberately assigns nobody. Never a raw id.
              const nameOf = (id: string) => {
                const a = agents.find((x) => x.id === id)
                return a ? agentDisplayName(a) ?? "an unnamed agent" : "an agent no longer on the active roster"
              }
              const agentName = result.agentId
                ? nameOf(result.agentId)
                : result.strategy === "manual"
                  ? "held for a person to assign (manual rule)"
                  : result.candidates && result.candidates.length > 0
                    ? `whichever of ${result.candidates.map(nameOf).join(", ")} has the most room`
                    : "an agent chosen by working load at assignment time"
              const ruleTeam = teams.find((t) => t.id === (result.rule as { team_id?: string | null }).team_id)
              return (
                <p className="text-sm">
                  <Badge>rule: {result.rule.name ?? "Unnamed rule"}</Badge>
                  {ruleTeam && <Badge variant="secondary" className="ml-1">team: {ruleTeam.name}</Badge>}
                  <span className="ml-2">→ <span className="font-medium">{agentName}</span></span>
                  <span className="text-muted-foreground ml-2">(this exact matcher runs in the assignment engine)</span>
                </p>
              )
            }
            // No rule matched: say so plainly, then NAME who the engine's default method would pick (never a code token).
            const methodKey = fallback?.state === "done" ? fallback.method.replace(/^default_/, "") : null
            const methodWords = methodKey && methodKey in RULE_TYPE_LABELS ? RULE_TYPE_LABELS[methodKey as RuleType] : null
            return (
              <div className="space-y-1 text-sm" data-testid="preview-fallback" aria-live="polite">
                <p className="font-medium">
                  {methodWords
                    ? `No rule matched, so the brokerage's default method (${methodWords}) picks the agent.`
                    : "No rule matched, so the brokerage's default method picks the agent."}
                </p>
                {fallback?.state === "done" && fallback.agentName ? (
                  <p>
                    → <span className="font-medium">{fallback.agentName}</span>
                    {fallback.reason ? <span className="text-muted-foreground">{` (${fallback.reason})`}</span> : null}
                  </p>
                ) : fallback?.state === "done" && fallback.held ? (
                  <p className="text-muted-foreground">Nobody is picked: the default method is Manual, so the contact waits for a person to assign it.</p>
                ) : fallback?.state === "done" ? (
                  <p className="text-muted-foreground">There is no active agent to receive it — add or reactivate an agent first.</p>
                ) : fallback?.state === "error" ? (
                  <p className="text-red-700" role="alert">{fallback.error}</p>
                ) : (
                  <p className="text-muted-foreground">Working out who would receive it…</p>
                )}
              </div>
            )
          })()}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Rules</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {rules.length === 0 ? (
            // Outside the table, so the sentence wraps at any width instead of
            // being clipped by a nine-column row.
            // The step list is DERIVED from the steps in force (lane FQ5: it said "steps 1, 2, 4 and 5" while step 2 read
            // "not a solo plan — skipped" on the same screen).
            <div className="px-6 pb-2 text-center text-sm text-muted-foreground">
              <p>{`No rules yet, so every qualified contact follows ${stepListWords(routingStepsInForce({ soloPlan: planTier === "solo_agent", activeRuleCount: 0 }))} in “How routing works” above.`}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={openCreate}>+ Add your first rule</Button>
            </div>
          ) : (
            <>
              {/* Below md: one stacked card per rule — nine columns do not fit a phone. */}
              <ul className="divide-y md:hidden" aria-label="Assignment rules">
                {rules.map((rule) => {
                  const ruleAgents = agents.filter((a) => rule.agent_ids?.includes(a.id))
                  const ruleTeamName = rule.team_id ? teams.find((t) => t.id === rule.team_id)?.name ?? "Team" : null
                  return (
                    <li key={rule.id} className={`space-y-2 p-4 ${rule.is_active ? "" : "opacity-60"}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium break-words">{rule.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Priority {rule.priority} · {RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type} · {ruleTeamName ?? "Brokerage-wide"}
                          </p>
                        </div>
                        <Switch
                          checked={rule.is_active}
                          onCheckedChange={() => handleToggleActive(rule)}
                          disabled={isPending}
                          aria-label={`Turn ${rule.name} ${rule.is_active ? "off" : "on"}`}
                        />
                      </div>
                      <p className="text-sm text-muted-foreground break-words">{conditionsSummary(rule.conditions ?? {})}</p>
                      <p className="text-sm">
                        <span className="text-muted-foreground">Agents: </span>
                        {ruleAgents.length === 0
                          ? (rule.team_id ? "the team's members" : "none picked")
                          : ruleAgents.map((a) => agentDisplayName(a) ?? "Unnamed agent").join(", ")}
                        <span className="text-muted-foreground"> · used {rule.times_triggered ?? 0} {(rule.times_triggered ?? 0) === 1 ? "time" : "times"}</span>
                      </p>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => openEdit(rule)} aria-label={`Edit ${rule.name}`}>Edit</Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleDelete(rule)}
                          disabled={isPending}
                          aria-label={`Delete ${rule.name}`}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Priority</TableHead>
                      <TableHead>Rule Name</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Scope</TableHead>
                      <TableHead>Conditions</TableHead>
                      <TableHead>Agents</TableHead>
                      <TableHead>Triggered</TableHead>
                      <TableHead>Active</TableHead>
                      <TableHead className="w-16" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rules.map((rule) => {
                      const ruleAgents = agents.filter((a) => rule.agent_ids?.includes(a.id))
                      return (
                        <TableRow key={rule.id} className={rule.is_active ? "" : "opacity-50"}>
                          <TableCell>
                            <Badge variant="outline">{rule.priority}</Badge>
                          </TableCell>
                          <TableCell className="font-medium">{rule.name}</TableCell>
                          <TableCell>
                            <Badge variant="secondary">
                              {RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {rule.team_id ? (
                              <Badge variant="outline" className="text-xs">
                                {teams.find((t) => t.id === rule.team_id)?.name ?? "Team"}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">Brokerage-wide</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground max-w-xs truncate">
                            {conditionsSummary(rule.conditions ?? {})}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {ruleAgents.length === 0 ? (
                                <span className="text-muted-foreground text-sm">None</span>
                              ) : (
                                ruleAgents.slice(0, 3).map((a) => (
                                  <Badge key={a.id} variant="outline" className="text-xs">
                                    {agentDisplayName(a) ?? "Unnamed agent"}
                                  </Badge>
                                ))
                              )}
                              {ruleAgents.length > 3 && (
                                <Badge variant="outline" className="text-xs">
                                  +{ruleAgents.length - 3}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{rule.times_triggered ?? 0}</TableCell>
                          <TableCell>
                            <Switch
                              checked={rule.is_active}
                              onCheckedChange={() => handleToggleActive(rule)}
                              disabled={isPending}
                              aria-label={`Toggle ${rule.name}`}
                            />
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openEdit(rule)}
                              >
                                Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                onClick={() => handleDelete(rule)}
                                disabled={isPending}
                              >
                                Delete
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Rule Form Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRule ? "Edit Rule" : "Add Assignment Rule"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label htmlFor="rule-name">Rule Name</Label>
              <Input
                id="rule-name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. High-Score Leads"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label>Rule Type</Label>
                <Select
                  value={form.rule_type}
                  onValueChange={(v) => setForm((p) => ({ ...p, rule_type: v as RuleType }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RULE_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>{RULE_TYPE_LABELS[t]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {RULE_TYPE_HELP[form.rule_type]}
                </p>
              </div>

              <div className="space-y-1">
                <Label htmlFor="priority">Priority</Label>
                <Input
                  id="priority"
                  type="number"
                  min={1}
                  value={form.priority}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, priority: Number(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Conditions</Label>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="min-score" className="text-xs text-muted-foreground">
                    Min Score
                  </Label>
                  <Input
                    id="min-score"
                    type="number"
                    placeholder="0"
                    value={form.min_score}
                    onChange={(e) => setForm((p) => ({ ...p, min_score: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="max-score" className="text-xs text-muted-foreground">
                    Max Score
                  </Label>
                  <Input
                    id="max-score"
                    type="number"
                    placeholder="100"
                    value={form.max_score}
                    onChange={(e) => setForm((p) => ({ ...p, max_score: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="zip-codes" className="text-xs text-muted-foreground">
                  ZIP Codes (comma-separated)
                </Label>
                <Input
                  id="zip-codes"
                  placeholder="90210, 10001"
                  value={form.zip_codes}
                  onChange={(e) => setForm((p) => ({ ...p, zip_codes: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sources" className="text-xs text-muted-foreground">
                  Sources (comma-separated)
                </Label>
                <Input
                  id="sources"
                  placeholder="zillow, realtor, referral"
                  value={form.sources}
                  onChange={(e) => setForm((p) => ({ ...p, sources: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="urgency" className="text-xs text-muted-foreground">
                  Urgency Levels (comma-separated: hot, warm, cool, cold)
                </Label>
                <Input
                  id="urgency"
                  placeholder="hot, warm"
                  value={form.urgency_levels}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, urgency_levels: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="motivations" className="text-xs text-muted-foreground">
                  Motivation Types (comma-separated, e.g. seller_motivated, buyer_motivated)
                </Label>
                <Input
                  id="motivations"
                  placeholder="seller_motivated"
                  value={form.motivation_types}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, motivation_types: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="personas" className="text-xs text-muted-foreground">
                  Contact Personas (comma-separated, e.g. first_time_buyer, investor_flipper)
                </Label>
                <Input
                  id="personas"
                  placeholder="first_time_buyer"
                  value={form.contact_personas}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, contact_personas: e.target.value }))
                  }
                />
              </div>
            </div>

            {teams.length > 0 && (
              <div className="space-y-1">
                <Label>Team scope</Label>
                <Select
                  value={form.team_id || "brokerage_wide"}
                  onValueChange={(v) => setForm((p) => ({ ...p, team_id: v === "brokerage_wide" ? "" : v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="brokerage_wide">Brokerage-wide</SelectItem>
                    {teams.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Team-scoped rules route within the team (its members when no agents are picked below) and never fire for another team's contacts.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label>Assign to Agents{form.team_id ? " (optional — defaults to the team's members)" : ""}</Label>
              <div className="border rounded-md p-3 max-h-40 overflow-y-auto space-y-2">
                {agents.length === 0 && (
                  <p className="text-sm text-muted-foreground">No active agents found.</p>
                )}
                {agents.map((agent) => (
                  <label
                    key={agent.id}
                    className="flex items-center gap-2 cursor-pointer text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={form.agent_ids.includes(agent.id)}
                      onChange={() => toggleAgentId(agent.id)}
                      className="rounded"
                    />
                    {(agent.full_name ?? [agent.users?.first_name, agent.users?.last_name].filter(Boolean).join(" ")) || agent.id.slice(0, 12)}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isPending || !form.name.trim()}>
              {editingRule ? "Save Changes" : "Create Rule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
