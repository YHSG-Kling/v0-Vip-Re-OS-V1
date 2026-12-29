// lib/recruit-pipeline/recruit-processor.ts
// Recruiting sourcing pipeline — the recruiting analogue of
// lib/lead-pipeline/pipeline-processor.ts. Promotes a platform-owned
// raw_recruit_prospects row (an agent/team showing intent to switch brokerages,
// scraped from social/forum or job-board/review sources) into the
// brokerage-owned `recruits` table.
//
// Like the lead pipeline: raw records are platform-owned (brokerage_id NULL)
// and carry market_id (the active-subscriber territory). The owning brokerage is
// resolved from the market at promotion — brokerages never see raw prospects.

import "server-only"
// SERVICE CLIENT (lane 88F, sessionless). This module built the COOKIE client
// (`await createClient()` from @/lib/supabase/server), and its ONLY caller is the
// lead-scraping cron — no session, so every read of the platform-owned
// raw_recruit_prospects row ran as anon and every promotion write was refused.
// The owning brokerage is resolved from the scraped market row, never a request.
import { createServiceClient } from "@/lib/supabase/service"

type RecruitProcessingStatus =
  | "pending"
  | "processing"
  | "territory_mismatch"
  | "insufficient_identity"
  | "duplicate"
  | "existing_member"
  | "unassigned_no_market"
  | "promoted"
  | "error"

export interface RecruitPipelineResult {
  success: boolean
  action: "created" | "skipped" | "error"
  recruitId?: string
  reason: string
  stage: string
}

interface RawRecruitPreview {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  phone?: string | null
  licenseState?: string | null
  currentBrokerage?: string | null
  yearsExperience?: number | null
  annualVolume?: number | null
  city?: string | null
  state?: string | null
  /** Wave 159 Dec 22 (lane SP2): what the intake knows that has no column — a referral partner's id ("Added from referral partner
   *  <id>") rides into recruits.notes, because recruits has no partner link column (raw_recruit_prospects.source_record_id holds
   *  the partner id on the raw row). */
  notes?: string | null
}

async function setStatus(
  supabase: ReturnType<typeof createServiceClient>,
  id: string,
  status: RecruitProcessingStatus,
): Promise<boolean> {
  const { error } = await supabase
    .from("raw_recruit_prospects")
    .update({
      processing_status: status,
      ...(status === "promoted" || status === "error" ? { processed_at: new Date().toISOString() } : {}),
    })
    .eq("id", id)
  if (error) {
    console.error(`[recruit-processor] raw_recruit_prospects ${id} status '${status}' refused:`, error.message)
    return false
  }
  return true
}

/**
 * Promote one raw recruiting prospect into `recruits`.
 * @param brokerageId optional — falls back to the scraped market's brokerage
 *   (platform-scraped prospects leave raw_recruit_prospects.brokerage_id NULL).
 */
export async function processRawRecruit(
  rawId: string,
  brokerageId?: string | null,
): Promise<RecruitPipelineResult> {
  const supabase = createServiceClient()

  if (!(await setStatus(supabase, rawId, "processing"))) {
    return { success: false, action: "error", reason: "Could not claim the raw recruit prospect (status write refused)", stage: "claim" }
  }

  const { data: raw, error: fetchError } = await supabase
    .from("raw_recruit_prospects")
    .select("*")
    .eq("id", rawId)
    .single()

  if (fetchError || !raw) {
    return { success: false, action: "skipped", reason: "Raw recruit prospect not found", stage: "fetch" }
  }

  const preview = (raw.normalized_preview ?? {}) as RawRecruitPreview
  const firstName = (preview.firstName ?? "").trim()
  const lastName = (preview.lastName ?? "").trim()
  const email = preview.email?.trim() || null

  // ── Territory gate + brokerage resolution ──────────────────────────────────
  let marketBrokerageId: string | null = null
  if (raw.market_id) {
    const { data: market } = await supabase
      .from("lead_scraping_markets")
      .select("state, brokerage_id")
      .eq("id", raw.market_id)
      .single()
    if (market) {
      marketBrokerageId = (market as { brokerage_id?: string | null }).brokerage_id ?? null
      // Recruiting territory is license-state based: the prospect's license_state
      // (or geo state) must match the market's state when both are known.
      const recruitState = (preview.licenseState ?? preview.state ?? "").trim().toUpperCase()
      const marketState = ((market as { state?: string | null }).state ?? "").trim().toUpperCase()
      if (recruitState && marketState && recruitState !== marketState) {
        await setStatus(supabase, rawId, "territory_mismatch")
        return {
          success: false,
          action: "skipped",
          reason: `Territory mismatch: ${recruitState} not in market state ${marketState}`,
          stage: "territory_gate",
        }
      }
    }
  }

  const effectiveBrokerageId = brokerageId ?? marketBrokerageId
  if (!effectiveBrokerageId) {
    // PLATFORM PROSPECT CAPTURE (2026-07 growth directive) — a switch-intent
    // agent in a territory NO subscriber owns isn't waste: nobody can recruit
    // them in-app, which makes them OUR prospect (a solo-tier OS customer).
    // Idempotent by email (the growth funnel's own upsert key); platform
    // staff work the funnel — nothing auto-sends to the prospect.
    const fullName = [firstName, lastName].filter(Boolean).join(" ").trim()
    if (email && fullName) {
      try {
        const { error: prospectErr } = await supabase.from("platform_prospects").upsert({
          name: fullName,
          email,
          company: preview.currentBrokerage ?? null,
          role_interest: "solo_agent",
          source: "recruit_scrape_unclaimed_territory",
          interest_note: `Switch-intent signal scraped in an unclaimed territory${preview.licenseState ? ` (${preview.licenseState})` : ""} — no subscribing brokerage can work them; a direct solo-tier OS prospect.`,
          updated_at: new Date().toISOString(),
        }, { onConflict: "email" })
        if (prospectErr) console.error("[recruit-processor] platform_prospects capture refused:", prospectErr.message)
      } catch { /* capture is additive — the recruit pipeline verdict stands */ }
    }
    await setStatus(supabase, rawId, "unassigned_no_market")
    return {
      success: false,
      action: "skipped",
      reason: "Cannot resolve owning brokerage (no brokerageId and no market territory)" + (email && fullName ? " — captured as a PLATFORM prospect (solo-tier)" : ""),
      stage: "brokerage_resolution",
    }
  }

  // ── Identity gate — need a full name plus one anchor (email or current brokerage) ──
  const hasAnchor = !!email || !!preview.currentBrokerage
  if (!firstName || !lastName || !hasAnchor) {
    await setStatus(supabase, rawId, "insufficient_identity")
    return {
      success: false,
      action: "skipped",
      reason: "Requires full name + (email or current brokerage) to promote a recruit",
      stage: "identity_gate",
    }
  }

  // ── Intake gate + dedup (wave 156, lane 156K) — lib/recruiting/stale-recruit-policy.ts recruitIntakeVerdict ───────────────
  // A suspended or current member of the owning brokerage is never filed as a prospect; a recruit who DECLINED is not re-opened;
  // a person already in the pipeline links to their row. A refused read FAILS CLOSED (it used to read as "no duplicate").
  const intake = await readRecruitIntake(supabase, { brokerageId: effectiveBrokerageId, email, firstName, lastName })
  if (!intake.ok) {
    await setStatus(supabase, rawId, "error")
    return { success: false, action: "error", reason: intake.error, stage: "dedup" }
  }
  if (!intake.verdict.admit) {
    const v = intake.verdict
    if (!v.recruitId) {
      await setStatus(supabase, rawId, "existing_member")
      return { success: false, action: "skipped", reason: v.reason === "suspended_member" ? "A suspended member of this brokerage is never re-filed as a recruiting prospect" : "Already a member of this brokerage — not a recruit", stage: "member_gate" }
    }
    const { error: dupErr } = await supabase
      .from("raw_recruit_prospects")
      .update({ recruit_id: v.recruitId, processing_status: "duplicate", processed_at: new Date().toISOString() })
      .eq("id", rawId)
    if (dupErr) console.error(`[recruit-processor] raw ${rawId} duplicate link refused:`, dupErr.message)
    const what = v.reason === "declined_recruit" ? "Recruit previously DECLINED — not re-opened" : "Duplicate of existing recruit"
    return { success: true, action: "skipped", recruitId: v.recruitId, reason: dupErr ? `${what} (link refused: ${dupErr.message})` : what, stage: "dedup" }
  }

  // ── Promote → recruits (brokerage-owned) ────────────────────────────────────
  const { data: recruit, error: createError } = await supabase
    .from("recruits")
    .insert({
      brokerage_id:     effectiveBrokerageId,
      first_name:       firstName,
      last_name:        lastName,
      email,
      phone:            preview.phone ?? null,
      license_state:    preview.licenseState ?? null,
      current_brokerage: preview.currentBrokerage ?? null,
      years_experience: preview.yearsExperience ?? null,
      annual_volume:    preview.annualVolume ?? null,
      status:           "prospect",
      referral_source:  raw.source,
      notes:            preview.notes?.trim() || null,
    })
    .select("id")
    .single()

  if (createError || !recruit) {
    await setStatus(supabase, rawId, "error")
    return { success: false, action: "error", reason: `Failed to create recruit: ${createError?.message}`, stage: "promotion" }
  }

  const { error: promoteErr } = await supabase
    .from("raw_recruit_prospects")
    .update({ recruit_id: recruit.id, processing_status: "promoted", processed_at: new Date().toISOString() })
    .eq("id", rawId)
  if (promoteErr) console.error(`[recruit-processor] raw ${rawId} → recruit ${recruit.id} link refused:`, promoteErr.message)

  return { success: true, action: "created", recruitId: recruit.id, reason: promoteErr ? `New recruit created (raw link refused: ${promoteErr.message})` : "New recruit created", stage: "promotion" }
}

/**
 * WAVE 156 (lane 156K) — the READS behind recruitIntakeVerdict (lib/recruiting/stale-recruit-policy.ts), shared by the two doors
 * that file a prospect on their own: processRawRecruit above and the public recruiting page
 * (app/recruiting/[brokerageSlug]/actions.ts submitRecruitInquiry). The client is HANDED in (both doors pass the service client
 * after resolving the tenant themselves — the market row, or the page's own live slug); the tenant is a parameter only because
 * those callers established it. Either read refused ⇒ { ok: false }: "could not tell" is never "admit".
 */
export async function readRecruitIntake(
  db: { from: (table: string) => any },
  p: { brokerageId: string; email: string | null; firstName: string; lastName: string },
): Promise<{ ok: true; verdict: import("@/lib/recruiting/stale-recruit-policy").RecruitIntakeVerdict } | { ok: false; error: string }> {
  const { recruitIntakeVerdict } = await import("@/lib/recruiting/stale-recruit-policy")
  const email = (p.email ?? "").trim().toLowerCase() || null
  // ILIKE with the wildcards escaped: case-insensitive equality (an address may carry "_").
  const exact = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)
  let member: { brokerageId: string | null; status: string | null; userType: string | null } | null = null
  if (email) {
    const { data, error } = await db.from("users").select("id, brokerage_id, status, user_type").ilike("email", exact(email)).limit(1).maybeSingle()
    if (error) return { ok: false, error: `Could not check whether this person is already a member (${error.message}); nothing was filed` }
    const u = data as { brokerage_id?: string | null; status?: string | null; user_type?: string | null } | null
    member = u ? { brokerageId: u.brokerage_id ?? null, status: u.status ?? null, userType: u.user_type ?? null } : null
  }
  let q = db.from("recruits").select("id, status").eq("brokerage_id", p.brokerageId)
  q = email ? q.ilike("email", exact(email)) : q.ilike("first_name", exact(p.firstName)).ilike("last_name", exact(p.lastName))
  const { data: rows, error: recErr } = await q.limit(20)
  if (recErr) return { ok: false, error: `Could not check the recruiting pipeline for this person (${recErr.message}); nothing was filed` }
  return { ok: true, verdict: recruitIntakeVerdict({ brokerageId: p.brokerageId, member, recruits: (rows ?? []) as Array<{ id: string; status: string | null }> }) }
}
