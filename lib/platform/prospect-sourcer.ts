/**
 * lib/platform/prospect-sourcer.ts
 *
 * THE PLATFORM HUNTS ITS OWN CUSTOMERS (owner correction: the platform
 * does no real-estate deals — it looks for agents/teams/brokerages to
 * SELL THE OS TO). This is the growth funnel's missing SOURCING loop:
 * the same scraping muscle the tenants get, pointed at OS-BUYING intent
 * — people publicly shopping for real-estate tech ("best CRM for
 * realtors", "<competitor> alternative", "AI assistant for real estate")
 * or running teams/brokerages and asking for tooling.
 *
 * HONEST + provider-gated like every scraper: rides the same Apify
 * Reddit lane the recruit-sourcer uses (unconfigured = clean zero, never
 * fabricated prospects); pseudonymous handles are captured with their
 * source URL so platform staff can engage IN THE THREAD — nothing
 * auto-sends, and no prospect is ever invented from a keyword alone.
 * Tier interest is INFERRED from the language (team/brokerage terms) and
 * defaults to solo_agent. Idempotent by email when present, else by
 * source-record dedupe key in interest_note.
 *
 * Each weekly pass ends with ONE platform-staff digest (deduped per ISO
 * week) carrying the new prospects + a composed outreach draft each
 * (composeProspectOutreach — the funnel's own composer). Rides the daily
 * lead-scraping cron behind an ISO-week gate; platform staff work the
 * funnel from /dashboard/superadmin (platform_prospects CRUD already
 * exists). NOT server-only (simulator-driven).
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { composeProspectOutreach, type ProspectRole } from "@/lib/platform/growth-funnel"
// The ONE way a notifications row gets its tenant — the recipient's
// users.brokerage_id, the exact value badge-counts compares against.
import { resolveRecipientBrokerageIds } from "@/lib/notifications/recipient-tenant"

type Svc = SupabaseClient<any, any, any>

/** OS-buying intent — tech-shopping language, NOT deal/switch language
 *  (that belongs to the tenants' recruit pipeline). */
export const OS_INTENT_TERMS: string[] = [
  "best crm for real estate",
  "best crm for realtors",
  "real estate crm recommendation",
  "lofty alternative",
  "moxiworks alternative",
  "realscout alternative",
  "follow up boss alternative",
  "kvcore alternative",
  "ai assistant for real estate",
  "ai for realtors",
  "automate my real estate business",
  "transaction management software",
  "brokerage software recommendation",
  "team crm real estate",
]

/** PURE: infer the tier a prospect is shopping for from their language. */
export function inferProspectRole(text: string): ProspectRole {
  const t = text.toLowerCase()
  if (/\b(brokerage|broker owner|my brokerage|our office|multi.?office|franchise)\b/.test(t)) return "brokerage"
  if (/\b(my team|our team|team lead|team of \d+|team crm)\b/.test(t)) return "team"
  return "solo_agent"
}

/** PURE: the stable dedupe key for a pseudonymous prospect (no email). */
export function prospectDedupeKey(source: string, recordId: string): string {
  return `src:${source}:${recordId}`
}

export interface ProspectSourceResult {
  scanned: number
  captured: number
  digestSent: boolean
  errors: string[]
}

// isoWeekOf DELETED (duplicates round 5, lane 59C) — byte-identical to
// lib/format/dates.ts:isoWeekOf. Survivor: lib/format/dates.ts. Re-exported
// (not folded into a bare `export … from`) because
// scripts/orphan-export-guard.ts is blind to re-export specifiers.
export { isoWeekOf } from "@/lib/format/dates"
import { isoWeekOf } from "@/lib/format/dates"

/**
 * The weekly platform hunt. Idempotent per ISO week (digest-notification
 * keyed); provider-gated (no Apify = clean zero).
 */
export async function sourcePlatformProspects(
  svc: Svc,
  opts: { now?: Date; redditPlatform?: { licenses: any[]; readError: string | null } } = {},
): Promise<ProspectSourceResult> {
  const out: ProspectSourceResult = { scanned: 0, captured: 0, digestSent: false, errors: [] }
  const now = opts.now ?? new Date()
  const week = isoWeekOf(now)

  // ISO-week idempotency — one hunt per week, keyed on the digest marker.
  const { data: already } = await svc.from("notifications")
    .select("id")
    .eq("type", "platform_prospect_digest")
    .ilike("body", `%[week:${week}]%`)
    .limit(1)
    .maybeSingle()
  if (already) return out

  const captured: Array<{ name: string; role: ProspectRole; note: string; sourceUrl: string | null }> = []

  try {
    // WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06; the integrator: "ZERO automated Reddit calls and no handle→person
    // resolution"): THE PLATFORM'S REDDIT AUTHORIZATION first (lib/content-intel/reddit-scraper.ts decideRedditAccess — purpose
    // "Platform prospect signals", the post-search endpoint). None covering = ZERO calls and the refusal is named. And a prospect
    // is never NAMED by a Reddit handle: the row this used to write ("u/<handle>", engage in-thread) was an identifiable outbound
    // lead built from a handle — the thread is now recorded as an anonymous interest signal, keyed by the post, never the poster.
    const REDDIT_PROSPECT_SUBS = ["realtors", "RealEstate", "realestateinvesting"]
    // Wave 159 round Y review (B3): authorizeRedditCall (license + rate slot), never the pure decideRedditAccess alone.
    const { loadRedditLicenseState, authorizeRedditCall } = await import("@/lib/content-intel/reddit-scraper")
    const platformState = opts.redditPlatform ?? await loadRedditLicenseState(svc as never)
    const decisions: Array<{ s: string; d: Awaited<ReturnType<typeof authorizeRedditCall>> }> = []
    for (const s of REDDIT_PROSPECT_SUBS) decisions.push({ s, d: await authorizeRedditCall({ state: platformState as never, now, endpoint: "subreddit_post_search", purpose: "prospect_signal", subreddit: s }) })
    const covered = decisions.filter((x) => x.d.allowed).map((x) => x.s)
    const firstRefusal = decisions.find((x) => !x.d.allowed)?.d
    if (covered.length === 0) throw new Error(`held: ${firstRefusal && !firstRefusal.allowed ? firstRefusal.reason : "no community to search"}`)
    const { scrapeRedditPosts } = await import("@/lib/external/apify-client")
    const reddit = await scrapeRedditPosts({
      subreddits: covered,
      keywords: OS_INTENT_TERMS,
      limit: 60,
    }).catch(() => ({ posts: [] as Array<Record<string, any>> }))

    for (const post of (reddit.posts ?? [])) {
      out.scanned++
      const text = `${post.title ?? ""} ${post.body ?? ""}`
      const matched = OS_INTENT_TERMS.find((t) => text.toLowerCase().includes(t))
      if (!matched) continue
      // Y10: keyed by the POST — never the poster (no handle is read).
      const recordId = String(post.post_id ?? post.id ?? post.url ?? "")
      if (!recordId) continue
      const dedupe = prospectDedupeKey("reddit_os_intent", recordId)

      // Idempotent by dedupe key (pseudonymous — no email to conflict on).
      const { data: dup } = await svc.from("platform_prospects")
        .select("id").ilike("interest_note", `%${dedupe}%`).limit(1).maybeSingle()
      if (dup) continue

      const role = inferProspectRole(text)
      const note = `OS-buying interest ("${matched}") in a public r/${post.subreddit ?? "realtors"} discussion: ${post.url ?? "(no url)"} [${dedupe}]`
      const label = `Anonymous r/${post.subreddit ?? "realtors"} discussion`
      const { error } = await svc.from("platform_prospects").insert({
        name: label,
        email: null,
        company: null,
        role_interest: role,
        source: "reddit_os_intent",
        status: "new",
        interest_note: note,
      })
      if (!error) {
        out.captured++
        captured.push({ name: label, role, note: `"${matched}"`, sourceUrl: post.url ?? null })
      }
    }
  } catch (e: any) {
    out.errors.push(`reddit_os_intent: ${e?.message ?? String(e)}`)
  }

  // ONE weekly digest to platform staff — the new prospects + a composed
  // outreach draft each. Human-sent, never automated to the prospect.
  try {
    const { data: brandRow } = await svc.from("platform_settings").select("product_brand").limit(1).maybeSingle()
    const brandName = ((brandRow as any)?.product_brand?.name as string | null) ?? null
    // `error` is destructured: a refused staff read would otherwise report as
    // "there is no platform staff", and the digest would silently reach nobody
    // while `digestSent` stayed false for a reason nobody could see.
    //
    // TENANT — the RECIPIENT's `users.brokerage_id`, resolved ONCE for the whole
    // digest. Platform staff read this digest through the same badge-count route
    // as everyone else, and that route ANDs `.eq("brokerage_id", …)` against
    // their own users row, so an untenanted digest is invisible to exactly the
    // people it is written for. See lib/notifications/platform-staff.ts for the
    // measurement behind that.
    const { data: staff, error: staffError } = await svc.from("users")
      .select("id")
      .in("platform_role", ["superadmin", "marketing", "support"])
      .limit(10)
    if (staffError) out.errors.push(`digest staff read refused: ${staffError.message}`)
    const staffRows = (staff ?? []) as Array<{ id: string }>
    const digestTenants = await resolveRecipientBrokerageIds(svc, staffRows.map((s) => s.id))
    if (!digestTenants.ok) out.errors.push(`digest: ${digestTenants.reason}`)
    if (staffRows.length > 0 && digestTenants.ok) {
      const lines = captured.length > 0
        ? captured.slice(0, 10).map((c) => {
            const draft = composeProspectOutreach({ name: c.name, roleInterest: c.role, company: null, brandName })
            return `· ${c.name} (${c.role}) — ${c.note}${c.sourceUrl ? ` — ${c.sourceUrl}` : ""}\n  Draft: ${draft.subject}`
          }).join("\n")
        : "No new OS-intent prospects captured this week (provider-gated: zero also means the scrape lane isn't configured)."
      let digestDelivered = 0
      for (const s of staffRows) {
        const digestBrokerageId = digestTenants.brokerageIds.get(s.id) ?? null
        if (!digestBrokerageId) {
          out.errors.push(`digest: staff ${s.id} has no brokerage — digest NOT written rather than written where the bell cannot count it`)
          continue
        }
        const { error: digestError } = await svc.from("notifications").insert({
          user_id: s.id,
          brokerage_id: digestBrokerageId,
          type: "platform_prospect_digest",
          title: `🎯 Platform prospects — week ${week}: ${captured.length} new`,
          body: `${lines}\n\nWork the funnel in the superadmin growth board. Nothing auto-sends. [week:${week}]`,
          priority: "medium",
          is_read: false,
        })
        if (digestError) out.errors.push(`digest ${s.id}: ${digestError.message}`)
        else digestDelivered++
      }
      // `digestSent` used to be true whenever staff EXISTED, because the insert
      // was `.then(() => {}, () => {})` — a fire-and-forget that discarded both
      // outcomes. It now means what it says.
      out.digestSent = digestDelivered > 0
    }
  } catch (e: any) {
    out.errors.push(`digest: ${e?.message ?? String(e)}`)
  }

  return out
}
