// lib/intelligence/health-lifecycle-runner.ts
//
// Live side of HEALTH-TRIGGERED LIFECYCLE PLAYS — find the agent's/brokerage's relationships that
// have decayed to at-risk/dormant and hand the matched manager the right re-engagement play via the
// inter-manager bus (so it shows on the coordination feed and the manager's inbox acts on it).
// Idempotent per (contact, play) within the window. Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getHealthPrioritizedContacts } from "./health-prioritizer-runner"
import type { HealthBand } from "./relationship-health"
import type { SituationKind } from "@/lib/video/commission-situation"
import type { ManagerKey } from "@/lib/kernel/manager-registry"

// TOMBSTONE: lib/intelligence/health-lifecycle-play.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/health-lifecycle-play.ts
//
// HEALTH-TRIGGERED LIFECYCLE PLAYS (pure). The relationship-health score shouldn't just sit on a
// dashboard — when a relationship DECAYS to at-risk/dormant, the right manager should be handed the
// right re-engagement play automatically, matched to who the person IS (a slipping past client is
// the Sphere manager's warm check-in; a stalling buyer is the Shopping Agent's job; a quiet seller
// is the Listing Concierge's). Healthy/cooling relationships need no intervention (the cadence has
// them). Turns the health score into ACTION. Pure (no I/O), unit-tested directly.

interface LifecyclePlay {
  /** the play to run, or null when no intervention is warranted. */
  play: string | null
  manager: ManagerKey | null
  urgency: "none" | "soon" | "now"
  reason: string
}

function managerForType(contactType: string | null | undefined): ManagerKey {
  const t = (contactType ?? "").toLowerCase()
  if (/past|closed|sphere|repeat/.test(t)) return "sphere_of_influence"
  if (t === "seller" || t === "listing") return "listing_concierge"
  if (t === "buyer" || t === "both" || t === "investor") return "shopping_agent"
  return "ai_isa" // unconverted lead / unknown
}

/** Decide the lifecycle play (and owning manager) for a decaying relationship. Pure. */
export function lifecyclePlayForHealth(band: HealthBand, contactType: string | null | undefined): LifecyclePlay {
  if (band === "thriving" || band === "warm" || band === "cooling") {
    return { play: null, manager: null, urgency: "none", reason: `${band} — the cadence has this; no special play` }
  }
  const manager = managerForType(contactType)
  const urgency = band === "dormant" ? "now" : "soon"
  // play name reflects WHO they are + how far gone they are.
  const base = manager === "sphere_of_influence" ? "sphere_winback"
    : manager === "listing_concierge" ? "seller_reengage"
    : manager === "shopping_agent" ? "buyer_reengage"
    : "lead_reengage"
  const play = band === "dormant" ? `${base}_last_attempt` : base
  return { play, manager, urgency, reason: `relationship decayed to ${band} — hand ${manager} the ${play} play` }
}


// TOMBSTONE: lib/intelligence/winback-video.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/winback-video.ts
//
// MULTIMODAL WIN-BACK (pure). For a relationship that has gone DORMANT, a text nudge rarely
// reignites it — but a PERSONAL video ("Hey Pat, you crossed my mind today…") in the agent's own
// face + ElevenLabs-cloned voice is the highest-emotion re-engagement there is. This decides when a
// win-back warrants the Video Director (commissionVideo) and which situation kind fits who they are.
// Only DORMANT triggers it (at-risk gets the lighter email/text plays first); routine/healthy never.
// Pure (no I/O), unit-tested directly; the runner stages it via the existing Video Director.

interface WinbackVideoPlan {
  commission: boolean
  kind: SituationKind | null
  reason: string
}

/** Decide whether a dormant relationship warrants a personal win-back video, and its kind. Pure. */
export function winbackVideoPlan(contactType: string | null | undefined, band: HealthBand): WinbackVideoPlan {
  if (band !== "dormant") {
    return { commission: false, kind: null, reason: `${band} — a win-back video is reserved for dormant relationships` }
  }
  const t = (contactType ?? "").toLowerCase()
  // A past client gets an anniversary-style warm personal note; everyone else a personal explainer.
  const kind: SituationKind = /past|closed|sphere|repeat/.test(t) ? "anniversary" : "explainer"
  return { commission: true, kind, reason: `dormant — stage a personal ${kind} win-back video (highest-emotion re-engagement)` }
}


type Svc = ReturnType<typeof createServiceClient>

export interface HealthLifecycleResult {
  scanned: number
  playsHandedOff: number
  winbackVideosStaged: number
}

export async function runHealthLifecyclePlays(brokerageId: string, client?: Svc, opts?: { limit?: number }): Promise<HealthLifecycleResult> {
  const svc = client ?? createServiceClient()
  const out: HealthLifecycleResult = { scanned: 0, playsHandedOff: 0, winbackVideosStaged: 0 }

  const ranked = await getHealthPrioritizedContacts(svc, brokerageId, { limit: opts?.limit ?? 300 })
  const decaying = ranked.filter((r) => r.priority >= 3) // at_risk or dormant
  if (decaying.length === 0) return out

  // Need contact_type + agent to match the play to who they are and to attribute a win-back video;
  // first_name + home_anniversary + city personalize the win-back script (their last positive moment).
  const ids = decaying.map((d) => d.contactId)
  const { data: contacts } = await svc.from("contacts").select("id, contact_type, agent_id, first_name, home_anniversary, city").in("id", ids)
  const byId = new Map<string, { type: string | null; agentId: string | null; firstName: string | null; homeAnniversary: string | null; city: string | null }>(
    ((contacts ?? []) as any[]).map((c) => [c.id, { type: c.contact_type ?? null, agentId: c.agent_id ?? null, firstName: c.first_name ?? null, homeAnniversary: c.home_anniversary ?? null, city: c.city ?? null }]),
  )
  const typeById = new Map<string, string | null>([...byId.entries()].map(([k, v]) => [k, v.type]))

  // Resolve a valid sender users.id: the contact's agent (agents.user_id) or the brokerage system user.
  let brokerageSender: string | null = null
  const senderFor = async (agentId: string | null): Promise<string | null> => {
    if (agentId) {
      const { data: a } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
      if ((a as any)?.user_id) return (a as any).user_id
    }
    if (brokerageSender === null) {
      const { data: bk } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).maybeSingle()
      brokerageSender = (bk as any)?.ai_isa_system_user_id ?? ""
    }
    return brokerageSender || null
  }

  const since = new Date(Date.now() - 14 * 86_400_000).toISOString()
  const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")

  for (const d of decaying) {
    out.scanned++
    const plan = lifecyclePlayForHealth(d.band, typeById.get(d.contactId) ?? null)
    if (!plan.play || !plan.manager) continue

    // Idempotent: don't re-hand the same play for the same contact within the window.
    const { data: prior } = await svc
      .from("manager_signals")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("signal_type", "health_lifecycle_play")
      .eq("contact_id", d.contactId)
      .gte("created_at", since)
      .ilike("message", `%${plan.play}%`)
      .limit(1)
      .maybeSingle()
    if (prior) continue

    const sig = await publishManagerSignal({
      brokerageId, fromManager: "sphere_of_influence", toManager: plan.manager as any,
      signalType: "health_lifecycle_play",
      message: `${plan.reason} (health ${d.band}, ${d.score}/100). Run the ${plan.play} play${plan.urgency === "now" ? " — urgent" : ""}.`,
      entityType: "contact", entityId: d.contactId, contactId: d.contactId,
      payload: { play: plan.play, band: d.band, score: d.score, urgency: plan.urgency },
    }, svc).catch(() => ({ ok: false }))
    if ((sig as any).ok) out.playsHandedOff++

    // MULTIMODAL WIN-BACK — a DORMANT relationship gets a personal Video Director win-back
    // (highest-emotion re-engagement). commissionVideo is idempotent per (entity, kind), so this is
    // safe to call each run; Asset Manager → Video Director stages it for approval.
    const wb = winbackVideoPlan(typeById.get(d.contactId) ?? null, d.band)
    if (wb.commission && wb.kind) {
      try {
        const sender = await senderFor(byId.get(d.contactId)?.agentId ?? null)
        if (sender) {
          // Personalize the win-back script to who they are + their last positive moment (the home
          // anniversary) so the D-ID/ElevenLabs note reads one-to-one, not generic. Fair-Housing-safe.
          const c = byId.get(d.contactId)
          const { winbackPersonalization } = await import("./winback-personalization")
          const pers = winbackPersonalization({
            firstName: c?.firstName ?? null,
            contactType: c?.type ?? null,
            homeAnniversary: c?.homeAnniversary ?? null,
            city: c?.city ?? null,
          })
          const { commissionVideo } = await import("@/lib/video/video-director")
          const r = await commissionVideo(
            { kind: wb.kind as any, tier: "solo_agent", targetChannel: "email", facts: { contact_id: d.contactId } } as any,
            { brokerageId, agentUserId: sender, contactId: d.contactId, persona: pers.persona, extraFacts: pers.facts },
            svc,
          )
          if ((r as any).ok) out.winbackVideosStaged++
        }
      } catch { /* best-effort — the manager play still went out */ }
    }
  }

  return out
}
