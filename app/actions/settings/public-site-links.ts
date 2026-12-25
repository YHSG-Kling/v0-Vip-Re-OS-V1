"use server"

// The DISCOVERABILITY fix for the zero-hosting website system (round-16
// archaeology: the /site, /team and /p public surfaces were fully built and
// intact — b74cdbc8, 0f312e46, 86651e07 — but no dashboard surface ever showed
// the tenant their own live URL). This action resolves the caller's public
// site links from the SAME slug columns the routes key on.

import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import type { PresenceActor, PresenceBoard, PresenceOwnerKind } from "@/lib/kernel/tenant-creation"

export interface PublicSiteLinks {
  brokerageSite: { url: string; name: string } | null
  /** What the brokerage website renders its header from (brokerages.primary_color / logo_url — the columns app/site/[slug] reads),
   *  so the branding settings show the website's own color and logo, never a form default (wave 159 round QZ, lane TD). */
  siteBrand?: { storedColor: string | null; logoUrl: string | null; name: string | null } | null
  teamSite: { url: string; name: string } | null
  agentProfile: { url: string; name: string } | null
}

export async function getMyPublicSiteLinks(): Promise<
  { ok: true; links: PublicSiteLinks } | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const base = process.env.NEXT_PUBLIC_APP_URL ?? ""
  const svc = createServiceClient()

  const links: PublicSiteLinks = { brokerageSite: null, teamSite: null, agentProfile: null, siteBrand: null }

  // Every read checks its error (CLAUDE.md §3 — supabase-js RESOLVES refusals): a refused read is said, never shown as "no site".
  const { data: brk, error: bErr } = await svc
    .from("brokerages").select("slug, name, primary_color, logo_url").eq("id", ctx.brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `Your website could not be read (${bErr.message}).` }
  if (brk?.slug) links.brokerageSite = { url: `${base}/site/${brk.slug}`, name: brk.name ?? "Your brokerage" }
  if (brk) links.siteBrand = { storedColor: (brk as { primary_color?: string | null }).primary_color ?? null, logoUrl: (brk as { logo_url?: string | null }).logo_url ?? null, name: brk.name ?? null }

  if (ctx.agentId) {
    const { data: ag, error: aErr } = await svc
      .from("agents").select("public_slug, team_id").eq("id", ctx.agentId).maybeSingle()
    if (aErr) return { ok: false, error: `Your profile website could not be read (${aErr.message}).` }
    if (ag?.public_slug) {
      links.agentProfile = { url: `${base}/p/${ag.public_slug}`, name: "Your agent profile" }
    }
    if (ag?.team_id) {
      const { data: team, error: tErr } = await svc
        .from("teams").select("public_slug, name").eq("id", ag.team_id).maybeSingle()
      if (tErr) return { ok: false, error: `Your team website could not be read (${tErr.message}).` }
      if (team?.public_slug) links.teamSite = { url: `${base}/team/${team.public_slug}`, name: team.name ?? "Your team" }
    }
  }

  return { ok: true, links }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WEBSITE AND TELEPHONE (wave 159 round QZ, lane QC2 — gate QZ08). The doors of Settings → Website and telephone
// (app/settings/phone/page.tsx), over the ONE presence kernel in lib/kernel/tenant-creation.ts (readPresenceFacts →
// buildPresenceBoard, mintPresenceWebsite, requestPresenceNumber). The viewer is the SESSION's user; the brokerage is that user's own row; what they
// see and may do is their hierarchy reach (lib/kernel/resolve-user-office.ts) — never a body field. Nothing here buys a number,
// changes DNS or calls a provider: a website is an address on our own storefront, a number request is RECORDED pending (the
// finance seat buys it on Telephone settings, under the telephone spending cap), and the texting registration is READ only.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface PresenceTextingView {
  /** AVAILABLE / PENDING_REGISTRATION / ACTION_REQUIRED / RESTRICTED — kept for the chip's tone, never printed. */
  tone: "good" | "waiting" | "action" | "stopped"
  label: string
  reason: string
  needs: string[]
  stepOwner: string | null
  /** Where the missing details are added — to the seat that form admits (the finance roster: saveBusinessRegistrationAction). */
  nextHref: string | null
}

export type WebsiteTelephoneView =
  | { ok: true; board: PresenceBoard; texting: PresenceTextingView | null; textingError: string | null }
  | { ok: false; error: string }

async function sessionPresenceActor(): Promise<{ ok: true; actor: PresenceActor; svc: ReturnType<typeof createServiceClient> } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Please sign in again." }
  const svc = createServiceClient()
  const { resolvePresenceActor } = await import("@/lib/kernel/tenant-creation")
  const a = await resolvePresenceActor(svc, user.id)
  return a.ok ? { ok: true, actor: a.actor, svc } : a
}

/** The board the viewer may see, and the brokerage's business-texting registration (A2P 10DLC) read — never advanced. */
export async function getWebsiteTelephoneBoardAction(): Promise<WebsiteTelephoneView> {
  const s = await sessionPresenceActor()
  if (!s.ok) return s
  // The live facts of the SESSION user's own brokerage, then the board narrowed to what this viewer may see and do.
  const { readPresenceFacts, buildPresenceBoard } = await import("@/lib/kernel/tenant-creation")
  const facts = await readPresenceFacts(s.svc, s.actor.brokerageId)
  if (!facts.ok) return facts
  const board = buildPresenceBoard(facts.facts, s.actor)
  let texting: PresenceTextingView | null = null
  let textingError: string | null = null
  try {
    // probeOnly: the registration is READ (no filing, no provider call); the plan's allowance is not re-evaluated here.
    const { syncA2pStatus } = await import("@/lib/voice/carrier-registration-loop")
    const a = await syncA2pStatus(s.svc, s.actor.brokerageId, { probeOnly: true, deps: { numbersAllowed: async () => null } })
    const tone = a.uiState === "AVAILABLE" ? "good" : a.uiState === "PENDING_REGISTRATION" ? "waiting" : a.uiState === "ACTION_REQUIRED" ? "action" : "stopped"
    // "Business profile: EIN (federal tax ID)" × N reads as one sentence: a count, then the items without their shared prefix.
    const prefix = a.needs.length > 1 && a.needs.every((n) => n.startsWith(a.needs[0].split(": ")[0] + ": ")) ? a.needs[0].split(": ")[0] + ": " : ""
    const { BUSINESS_REGISTRATION_SETTINGS_PATH, registrationBlockers, REGISTRATION_NUMBER_BLOCKER } = await import("@/lib/branding/business-registration")
    // Wave 159 (lane R4): with no number the carrier loop never reads the business profile, so this card named ONE blocker
    // while the branding card named four. Read the profile here (read-only — nothing is filed) and print the ONE list the
    // phone settings' registration card prints too. A refused read is said, never counted as "nothing missing".
    let blockers: string[] | null = null
    if (a.phase === "no_numbers") {
      const { resolveA2pProfile } = await import("@/lib/voice/a2p-registration")
      const p = await resolveA2pProfile(s.svc, s.actor.brokerageId).catch(() => null)
      blockers = registrationBlockers({ hasNumber: false, profileMissing: p ? (p.ok ? [] : p.missing) : null })
    }
    const rest = blockers ? blockers.filter((b) => b !== REGISTRATION_NUMBER_BLOCKER) : []
    // WHO ACTS NEXT is the door's own gate (wave 159 round QZ, lane WE). The step said "Compliance officer or brokerage owner",
    // but the business-registration door (app/actions/settings/business-registration.ts gate) admits the brokerage's FINANCE
    // seat only — resolveBrokerageFinanceAdmin, which leaves the compliance officer out — and the number the registration also
    // needs is bought through the same seat (purchaseBrokerageNumberAction). One phrase for that seat, the one Phone & ISA Voice
    // uses for it ("Only the brokerage owner, a broker or an admin can change the calling voice").
    const TENANT_STEP_OWNER = "The brokerage owner, a broker or an admin"
    const CARRIERS_STEP_OWNER = "The phone carriers — nothing for you to do"
    const restForAll = rest.length === 1 && /could not be checked/.test(rest[0]) ? rest : rest.length ? [`${rest.length} business registration ${rest.length === 1 ? "detail" : "details"}`] : []
    if (blockers) {
      texting = {
        tone, label: a.uiLabel,
        reason: `Nothing can be filed with the carriers yet — ${blockers.length} ${blockers.length === 1 ? "thing is" : "things are"} missing.`,
        // The detail names go to the seat that may add them (as below); everyone else sees the number and a count.
        needs: s.actor.finance ? blockers : [REGISTRATION_NUMBER_BLOCKER, ...restForAll],
        stepOwner: a.readiness.owner === "platform" ? "Platform support" : TENANT_STEP_OWNER,
        nextHref: s.actor.finance && rest.length ? BUSINESS_REGISTRATION_SETTINGS_PATH : null,
      }
      return { ok: true, board, texting, textingError }
    }
    texting = {
      tone, label: a.uiLabel,
      reason: a.needs.length ? `The business registration is missing ${a.needs.length} ${a.needs.length === 1 ? "detail" : "details"}${prefix ? ` in the ${prefix.slice(0, -2).toLowerCase()}` : ""} — nothing can be filed with the carriers until they are added.` : a.reason,
      needs: s.actor.finance ? a.needs.map((n) => n.slice(prefix.length)) : [],
      stepOwner: a.uiState === "AVAILABLE" ? null : a.readiness.owner === "platform" ? "Platform support" : a.uiState === "PENDING_REGISTRATION" ? CARRIERS_STEP_OWNER : TENANT_STEP_OWNER,
      nextHref: s.actor.finance && a.needs.length ? BUSINESS_REGISTRATION_SETTINGS_PATH : null,
    }
  } catch (e) {
    textingError = `The texting registration could not be read (${String((e as Error)?.message ?? e).slice(0, 160)}) — it is not shown as ready.`
  }
  return { ok: true, board, texting, textingError }
}

/** Evidence for a presence change: who, what, which owner (LAW 5 — withActionLedger). */
async function ledgeredPresence<T extends { ok: boolean; error?: string }>(actor: PresenceActor, action: string, subject: { type: string; id: string }, detail: Record<string, unknown>, run: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<T | { ok: false; error: string }>({
    brokerageId: actor.brokerageId, action, actor: { type: "user", userId: actor.userId }, subject,
    riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail,
  }, run, {
    settle: (r) => r.ok ? { status: "executed", outcome: "recorded", error: null } : { status: "failed", outcome: "refused", error: r.error ?? null },
    replay: (claim) => ({ ok: false, error: `This change could not be evidenced (${claim.kind === "refused" ? claim.error : claim.kind}) — nothing was changed.` }),
  })
}

/** Create a team's or an agent's website (its public address) — the people who run it only. No charge, nothing bought. */
export async function createPresenceWebsiteAction(input: { owner: string; ownerId: string }): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const s = await sessionPresenceActor()
  if (!s.ok) return s
  const raw = String(input?.owner ?? "")
  if (raw !== "team" && raw !== "agent") return { ok: false, error: "Only a team or an agent website is created here." }
  const owner = raw as "team" | "agent"
  const { mintPresenceWebsite } = await import("@/lib/kernel/tenant-creation")
  const r = await ledgeredPresence(s.actor, "presence.website.create", { type: owner, id: String(input.ownerId ?? "") }, { owner }, () => mintPresenceWebsite(s.svc, s.actor, { owner, ownerId: String(input.ownerId ?? "") }))
  if (r.ok) revalidatePath("/settings/phone")
  return r
}

/** Ask for a number for an office, team or agent — RECORDED pending (an office: held until switched on). Nothing is bought. */
export async function requestPresenceNumberAction(input: { owner: string; ownerId: string; areaCode?: string | null }): Promise<{ ok: true; status: string; spend: string } | { ok: false; error: string }> {
  const s = await sessionPresenceActor()
  if (!s.ok) return s
  const owner = String(input?.owner ?? "") as PresenceOwnerKind
  const { requestPresenceNumber } = await import("@/lib/kernel/tenant-creation")
  const r = await ledgeredPresence(s.actor, "presence.telephone.request", { type: owner, id: String(input?.ownerId ?? "") }, { owner, area_code: input?.areaCode ?? null, purchases: 0 }, () => requestPresenceNumber(s.svc, s.actor, { owner, ownerId: String(input?.ownerId ?? ""), areaCode: input?.areaCode ?? null }))
  if (!r.ok) return { ok: false, error: r.error ?? "The request was not recorded." }
  revalidatePath("/settings/phone")
  const line = "line" in r ? r.line : null
  return { ok: true, status: line?.status ?? "Requested — not bought yet.", spend: line?.spend ?? "" }
}
