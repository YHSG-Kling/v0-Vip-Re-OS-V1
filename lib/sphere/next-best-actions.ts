/**
 * lib/sphere/next-best-actions.ts
 *
 * THE RANKED SPHERE LIST — program item #4: one evidence-backed
 * "work my sphere today" list instead of signals scattered across
 * surfaces. Every entry names WHO, WHY (the actual ledger evidence), and
 * WHAT to do — never a generic "reach out".
 *
 * Signals (all real columns, no inference):
 *   · LIFE EVENT   — contacts.last_life_event_detected in the last 14d
 *                    (the Resonance engine's detection; this list is the
 *                    human-facing view of the same ledger)
 *   · VALUE CHECK  — a home_value_estimates row generated in the last 14d
 *                    (they looked — the warmest seller signal there is)
 *   · ANNIVERSARY  — contacts.home_anniversary within the next 21 days
 *   · GONE QUIET   — a lifetime/past client with no contact in 90+ days
 *
 * Pure scorer exported for the sim; the reader composes per agent scope.
 *
 * WAVE 143 (lane 143E): the four signal WINDOWS (14d / 14d / 21d / 90d) were literals here. They are now the tenant's
 * versioned followup_policy.sphere (lib/ai-isa/followup-policy.ts; the platform defaults are the same four numbers), read
 * through loadFollowupPolicy. The `action` lines are agent-facing evidence labels for a human reading the list — NOT a message
 * sent to anyone; what actually goes to a client is decided by the follow-up arbiter (lib/ai-isa/followup-arbiter.ts).
 */
import { createServiceClient } from "@/lib/supabase/service"
import { SPHERE_MANAGER_ROSTER, SPHERE_PARTNER_TYPE, SPHERE_AGENT_YOU_KNOW_NOTE, contactRosterOrFilter } from "@/lib/contact-types"
import { loadFollowupPolicy, type FollowupPolicy } from "@/lib/ai-isa/followup-policy"

type Svc = ReturnType<typeof createServiceClient>

export type SphereSignal = "life_event" | "value_check" | "anniversary" | "gone_quiet"

export interface SphereAction {
  contactId: string
  name: string
  signal: SphereSignal
  /** The evidence line the agent reads — real facts, never invented. */
  why: string
  /** The suggested move, in plain language. */
  action: string
  score: number
}

/** PURE: signal → base score. Life events and value checks outrank
 *  calendar signals; quiet is the floor (important, never urgent). */
export function scoreSignal(signal: SphereSignal, daysSince: number): number {
  const recency = Math.max(0, 14 - Math.min(daysSince, 14)) // fresher = higher
  switch (signal) {
    case "value_check": return 80 + recency
    case "life_event": return 70 + recency
    case "anniversary": return 50 + recency
    case "gone_quiet": return 20 + Math.min(Math.floor(daysSince / 30), 10) // quieter = slightly higher
  }
}

const days = (iso: string | null | undefined): number =>
  iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : 9999

/** Compose the ranked list for an agent (or a whole brokerage when
 *  agentId is null). Deduped per contact — the strongest signal wins. */
export async function rankSphereActions(
  svc: Svc,
  input: { brokerageId: string; agentId?: string | null; limit?: number; policy?: FollowupPolicy["sphere"] },
): Promise<SphereAction[]> {
  const limit = input.limit ?? 8
  const W = input.policy ?? (await loadFollowupPolicy(svc, input.brokerageId)).policy.sphere
  const byContact = new Map<string, SphereAction>()
  const consider = (a: SphereAction) => {
    const existing = byContact.get(a.contactId)
    if (!existing || a.score > existing.score) byContact.set(a.contactId, a)
  }
  const scope = <T extends { eq: any }>(q: T): T =>
    input.agentId ? q.eq("agent_id", input.agentId) : q

  // LIFE EVENTS (the policy's life-event window)
  const since14 = new Date(Date.now() - W.lifeEventWindowDays * 86_400_000).toISOString()
  const { data: events } = await scope(
    svc.from("contacts")
      .select("id, first_name, last_name, last_life_event_detected, life_events")
      .eq("brokerage_id", input.brokerageId)
      .gte("last_life_event_detected", since14) as any,
  ).limit(50)
  for (const c of ((events ?? []) as any[])) {
    const d = days(c.last_life_event_detected)
    const eventName = Array.isArray(c.life_events) && c.life_events.length
      ? String(c.life_events[c.life_events.length - 1]?.type ?? c.life_events[c.life_events.length - 1] ?? "life event").replace(/_/g, " ")
      : "life event"
    consider({
      contactId: c.id,
      name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Contact",
      signal: "life_event",
      why: `A ${eventName} was detected ${d === 0 ? "today" : `${d}d ago`}.`,
      action: "A personal call beats a drip here — congratulate or check in, no pitch.",
      score: scoreSignal("life_event", d),
    })
  }

  // VALUE CHECKS (the policy's value-check window)
  const sinceValue = new Date(Date.now() - W.valueCheckWindowDays * 86_400_000).toISOString()
  const { data: checks } = await svc.from("home_value_estimates")
    .select("contact_id, generated_at, estimated_value_mid")
    .eq("brokerage_id", input.brokerageId)
    .gte("generated_at", sinceValue)
    .not("contact_id", "is", null)
    .limit(50)
  const checkRows = (checks ?? []) as any[]
  if (checkRows.length > 0) {
    const ids = Array.from(new Set(checkRows.map((r) => r.contact_id)))
    const { data: checkContacts } = await scope(
      svc.from("contacts").select("id, first_name, last_name")
        .eq("brokerage_id", input.brokerageId).in("id", ids) as any,
    )
    const nameById = new Map(((checkContacts ?? []) as any[]).map((c) => [c.id, [c.first_name, c.last_name].filter(Boolean).join(" ") || "Contact"]))
    for (const r of checkRows) {
      if (!nameById.has(r.contact_id)) continue // out of scope
      const d = days(r.generated_at)
      consider({
        contactId: r.contact_id,
        name: nameById.get(r.contact_id) as string,
        signal: "value_check",
        why: `Checked their home's value ${d === 0 ? "today" : `${d}d ago`}${r.estimated_value_mid ? ` (est. $${Math.round(Number(r.estimated_value_mid)).toLocaleString("en-US")})` : ""}.`,
        action: "Offer the full CMA conversation — they're already curious.",
        score: scoreSignal("value_check", d),
      })
    }
  }

  // ANNIVERSARIES (the policy's look-ahead — month/day match)
  const { data: annivContacts } = await scope(
    svc.from("contacts").select("id, first_name, last_name, home_anniversary")
      .eq("brokerage_id", input.brokerageId).not("home_anniversary", "is", null) as any,
  ).limit(500)
  const now = new Date()
  for (const c of ((annivContacts ?? []) as any[])) {
    const ann = new Date(c.home_anniversary)
    if (isNaN(ann.getTime())) continue
    const next = new Date(now.getFullYear(), ann.getMonth(), ann.getDate())
    if (next < now) next.setFullYear(next.getFullYear() + 1)
    const inDays = Math.floor((next.getTime() - now.getTime()) / 86_400_000)
    if (inDays > W.anniversaryLookaheadDays) continue
    const years = now.getFullYear() - ann.getFullYear() + (next.getFullYear() > now.getFullYear() ? 1 : 0)
    consider({
      contactId: c.id,
      name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Contact",
      signal: "anniversary",
      why: `${years} year${years === 1 ? "" : "s"} in their home ${inDays === 0 ? "today" : `in ${inDays}d`}.`,
      action: "The anniversary equity video + a note lands perfectly this week.",
      score: scoreSignal("anniversary", inDays),
    })
  }

  // GONE QUIET (the Sphere Manager's book silent past the policy's window): this is the "work my sphere" list — the SPHERE
  // MANAGER'S BOOK, lifetime_customer by type or tagged 'sphere' (lib/contact-types.ts SPHERE_MANAGER_ROSTER). Since m1361 the
  // sphere is a TAG, so a type-only filter would never surface a quiet sphere contact. Wave 159 (lane CV — owner §3): this is
  // an OWNERSHIP read, not a history claim — the action below asks nothing of a deal, and the lifetime roster no longer
  // carries the tag, so this list names the roster that means "who the Sphere Manager looks after".
  const quietCutoff = new Date(Date.now() - W.goneQuietDays * 86_400_000).toISOString()
  const { data: quiet, error: quietErr } = await scope(
    svc.from("contacts").select("id, first_name, last_name, last_contacted_at")
      .eq("brokerage_id", input.brokerageId)
      .or(contactRosterOrFilter(SPHERE_MANAGER_ROSTER))
      .lt("last_contacted_at", quietCutoff) as any,
  ).limit(30)
  // CLAUDE.md §3 — a refused read is said; the list still ranks the signals it could read.
  if (quietErr) console.error("[sphere/next-best-actions] gone-quiet roster read refused:", (quietErr as { message?: string }).message)
  for (const c of ((quiet ?? []) as any[])) {
    const d = days(c.last_contacted_at)
    consider({
      contactId: c.id,
      name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Contact",
      signal: "gone_quiet",
      why: `No touch in ${d} days.`,
      action: "A light value touch — market note or neighborhood update, not a check-in that asks for something.",
      score: scoreSignal("gone_quiet", d),
    })
  }

  return [...byContact.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}

/**
 * SPHERE PARTNERS — NOT CONTACTS (wave 159 Dec 22, lane SP — owner: "sphere is only a contact if they buy or sell with us,
 * otherwise they are a partner"). A sphere member with no business lives in the partner store (public.referral_partners,
 * partner_type 'sphere' — lib/contact-types.ts SPHERE_PARTNER_TYPE / isSpherePartner, lane FX-B), never on the contact book, so rankSphereActions
 * above (a CONTACTS read) cannot see them and no contact or lead count includes them. The Sphere Manager still keeps in touch:
 * this reader selects them EXPLICITLY from the partner store, tenant-pinned (and agent-scoped when an agent asks), longest
 * untouched first. Its rows carry a partnerId, never a contactId — a consumer cannot mistake one for a contact. A refused read
 * THROWS (CLAUDE.md §3 — "nobody checked" never renders as "no partners"); the caller says so.
 */
export interface SpherePartnerTouch {
  partnerId: string
  name: string
  /** The evidence line — what the store records, never invented. */
  why: string
  action: string
}

export async function listSpherePartners(
  svc: Pick<Svc, "from">,
  input: { brokerageId: string; agentId?: string | null; limit?: number },
): Promise<SpherePartnerTouch[]> {
  let q = svc.from("referral_partners").select("id, partner_name, partner_type, notes, updated_at, created_at")
    .eq("brokerage_id", input.brokerageId).eq("active", true).eq("partner_type", SPHERE_PARTNER_TYPE)
  if (input.agentId) q = q.eq("agent_id", input.agentId)
  const { data, error } = await q.order("updated_at", { ascending: true }).limit(input.limit ?? 6)
  if (error) throw new Error(`Sphere partners could not be read: ${error.message}`)
  return ((data ?? []) as Array<{ id: string; partner_name?: string | null; partner_type?: string | null; notes?: string | null; updated_at?: string | null; created_at?: string | null }>).map((p) => {
    const d = days(p.updated_at ?? p.created_at ?? null)
    return {
      partnerId: p.id,
      name: String(p.partner_name ?? "").trim() || "Sphere partner",
      // The KIND is 'sphere' for every row here; an agent the person knows is said by the note the capture writes (lane FX-B).
      why: `${String(p.notes ?? "").includes(SPHERE_AGENT_YOU_KNOW_NOTE) ? "An agent you know" : "Someone you know"} — a sphere partner, not a client${d < 9999 ? `; last updated ${d === 0 ? "today" : `${d}d ago`}` : ""}.`,
      action: "Stay in touch, no pitch. They become a contact when they buy or sell with you.",
    }
  })
}
