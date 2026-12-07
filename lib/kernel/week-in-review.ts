import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { storedImpact } from "@/lib/finance/commission-leak-policy"
import { projectionNoteFromDiagnostics } from "@/lib/lifetime-customer-npv/current"
// lib/kernel/week-in-review.ts
// ─────────────────────────────────────────────────────────────────────────────
// VOICE WEEK-IN-REVIEW — the voice admin's OUTBOUND direction. The admin takes
// commands; this is it reporting BACK: a Monday spoken brief per agent built
// from the SAME persisted Income Truth the email digest uses (income_forecast_
// gap_analysis + income_gap_recommended_actions — read, never recomputed), then
// closing the loop with a gated "want me to start on this?" proposal so the
// brief turns into DELEGATION, not just reporting. Audio is honest: ElevenLabs
// creds-gated (no key → text-only notification, never a fake link); the top
// action lands on the agent_client_messages rail (audience 'agent', rationale
// [WEEKLY_REVIEW] [isoWeek] dedupe — the equity-trigger pattern) so NOTHING
// auto-sends. Rides the cron dispatcher Mondays after the digest persists.

export interface WeekReviewNumbers {
  firstName: string | null
  ytdGciCents: number | null
  annualGoalCents: number | null
  projectedYearEndCents: number | null
  gapToGoalCents: number | null
  weighted30Cents: number | null
  /** What the projection leaves out (the persisted gap's diagnostics.sphere_note), said right after it. */
  projectionNote?: string | null
  actions: Array<{ title: string; description: string | null; impactCents: number | null }>
  /** Optional call-intelligence paragraph (lib/kernel/call-intelligence) — "" when no calls. */
  callIntelBrief?: string
  /** Optional voice-lane work report (what the AI DID on the phones) — "" on a silent week. */
  voiceActivityBrief?: string
  /** Optional draft-flywheel line (adoption + edit rate) — "" when nothing drafted. */
  draftQualityBrief?: string
  /** Optional self-heal line (repairs + open exceptions for brokers) — "" on a quiet week. */
  selfHealBrief?: string
}

const dollars = (cents: number | null | undefined): string =>
  cents == null ? "unknown" : `$${Math.round(cents / 100).toLocaleString("en-US")}`

/** PURE: the spoken script — plain sentences, honest numbers (unknowns said
 *  plainly, never invented), top 3 actions, delegation close. */
export function composeWeekInReviewScript(n: WeekReviewNumbers): string {
  const hello = n.firstName ? `Good morning, ${n.firstName}.` : "Good morning."
  const lines: string[] = [hello, "Here's your week in review from your AI team."]

  if (n.ytdGciCents != null && n.annualGoalCents != null) {
    lines.push(`You're at ${dollars(n.ytdGciCents)} of your ${dollars(n.annualGoalCents)} goal this year.`)
    if (n.projectedYearEndCents != null) {
      const gap = n.gapToGoalCents ?? 0
      lines.push(gap > 0
        ? `On the current pace you'd finish near ${dollars(n.projectedYearEndCents)} — about ${dollars(gap)} short, so this week matters.`
        : `On the current pace you'd finish near ${dollars(n.projectedYearEndCents)} — ahead of goal. Keep the foot down.`)
      if (n.projectionNote) lines.push(n.projectionNote)
    }
  } else {
    lines.push("You haven't set an annual income goal yet — set one in Income Truth and I can coach against it.")
  }
  if (n.weighted30Cents != null && n.weighted30Cents > 0) {
    lines.push(`Your weighted thirty-day pipeline is ${dollars(n.weighted30Cents)}.`)
  }

  if (n.voiceActivityBrief) lines.push(n.voiceActivityBrief)
  if (n.callIntelBrief) lines.push(n.callIntelBrief)
  if (n.draftQualityBrief) lines.push(n.draftQualityBrief)
  if (n.selfHealBrief) lines.push(n.selfHealBrief)

  const top = n.actions.slice(0, 3)
  if (top.length > 0) {
    lines.push(top.length === 1 ? "One move stands out this week:" : `Top ${top.length} moves this week:`)
    top.forEach((a, i) => {
      // The ONE reader (storedImpact): a figure is said WITH its basis ("based on your 4 closed deals"); a row with
      // no figure says "Impact not estimated — no commission recorded" instead of going quiet about the money.
      const impact = storedImpact(a.impactCents, a.description)
      lines.push(`${i + 1}. ${a.title} — ${impact.dollars != null ? `worth ${impact.words}` : impact.words}.`)
    })
    lines.push("I've queued the first one as a proposal — approve it in your command center and the team starts on it.")
  } else {
    lines.push("No stacked-up moves this week — your pipeline actions are clear.")
  }
  return lines.join(" ")
}

/** PURE: the [WEEKLY_REVIEW] rationale tag — the per-agent-per-ISO-week dedupe key. */
export function weekReviewTag(agentId: string, isoWeek: string): string {
  return `[WEEKLY_REVIEW] [${agentId}] [${isoWeek}]`
}

// isoWeekOf DELETED (duplicates round 5, lane 59C) — byte-identical to
// lib/format/dates.ts:isoWeekOf. Survivor: lib/format/dates.ts. Re-exported
// (not folded into a bare `export … from`) because
// scripts/orphan-export-guard.ts is blind to re-export specifiers.
export { isoWeekOf } from "@/lib/format/dates"
import { isoWeekOf } from "@/lib/format/dates"

export interface WeekReviewResult { agents: number; briefed: number; audioRendered: number; proposalsQueued: number; skipped: number; errors: number }

/** Monday runner: per active agent — read persisted Income Truth → script →
 *  creds-gated TTS → notification → ONE gated proposal (deduped per ISO week). */
export async function runWeekInReview(svc: any, now: Date = new Date()): Promise<WeekReviewResult> {
  const r: WeekReviewResult = { agents: 0, briefed: 0, audioRendered: 0, proposalsQueued: 0, skipped: 0, errors: 0 }
  const isoWeek = isoWeekOf(now)

  const { data: agents } = await svc.from("agents")
    .select("id, user_id, brokerage_id, is_active, user:users!inner(first_name, user_type)")
    .eq("is_active", true).limit(5000)

  // Self-heal facts once per brokerage (the loop below reuses them): the
  // week's repair count for everyone, open exceptions for broker voices only.
  const selfHealByBrokerage = new Map<string, { healed: number; openExceptions: number }>()

  for (const a of (agents ?? []) as any[]) {
    r.agents += 1
    try {
      if (!a.user_id || !a.brokerage_id) { r.skipped += 1; continue }
      const u = Array.isArray(a.user) ? a.user[0] : a.user

      // READ the persisted Income Truth (the digest cron computes it an hour before).
      const { data: gap } = await svc.from("income_forecast_gap_analysis")
        .select("id, ytd_gci_cents, annual_goal_cents, projected_year_end_cents, gap_to_goal_cents, weighted_30_cents, diagnostics")
        .eq("agent_id", a.id).eq("brokerage_id", a.brokerage_id)
        .order("computed_at", { ascending: false }).limit(1).maybeSingle()
      if (!gap) { r.skipped += 1; continue }
      const { data: actions } = await svc.from("income_gap_recommended_actions")
        .select("action_title, action_description, estimated_gci_impact_cents, action_rank")
        .eq("gap_analysis_id", (gap as any).id).order("action_rank", { ascending: true }).limit(5)

      // Call intelligence — what the AI heard on this agent's calls this week
      // (objections, urgency, sentiment) + what it DID on the phones (answered,
      // booked, voicemails, opt-outs honored). Best-effort; "" when silent.
      let callIntelBrief = ""
      let voiceActivityBrief = ""
      let draftQualityBrief = ""
      try {
        const { loadCallIntelligence, composeCallIntelBrief, loadVoiceActivity, composeVoiceActivityBrief } = await import("@/lib/kernel/call-intelligence")
        const { loadDraftQuality, composeDraftQualityBrief } = await import("@/lib/kernel/draft-quality")
        const [intel, activity, drafts] = await Promise.all([
          loadCallIntelligence(svc, a.brokerage_id, a.user_id),
          loadVoiceActivity(svc, a.brokerage_id, a.user_id),
          loadDraftQuality(svc, a.brokerage_id, a.user_id),
        ])
        callIntelBrief = composeCallIntelBrief(intel)
        voiceActivityBrief = composeVoiceActivityBrief(activity)
        draftQualityBrief = composeDraftQualityBrief(drafts)
      } catch { /* the income brief still lands */ }

      // Self-heal line — the voice admin reports the OS's own maintenance.
      // Repairs for everyone; open exceptions spoken only to broker voices.
      let selfHealBrief = ""
      try {
        let facts = selfHealByBrokerage.get(a.brokerage_id)
        if (!facts) {
          const { loadSelfHealRollup } = await import("@/lib/kernel/self-heal-ledger")
          const { composeExceptionCenter } = await import("@/lib/kernel/exception-center")
          const rollup = await loadSelfHealRollup(svc, a.brokerage_id)
          const { data: ledger } = await svc.from("self_heal_events")
            .select("id, subject, action, outcome, detail, created_at")
            .eq("domain", "data_flow").eq("brokerage_id", a.brokerage_id)
            .gte("created_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
            .order("created_at", { ascending: true }).limit(1000)
          const fold = composeExceptionCenter(((ledger ?? []) as any[]).map((r) => ({
            id: r.id, subject: r.subject, action: r.action ?? null, outcome: r.outcome,
            detail: (r.detail as any) ?? null, createdAt: r.created_at,
          })))
          facts = { healed: rollup.healed, openExceptions: fold.open.length }
          selfHealByBrokerage.set(a.brokerage_id, facts)
        }
        const { composeSelfHealBrief } = await import("@/lib/kernel/repair-digest")
        const isBrokerVoice = isAdminOrBroker({ user_type: String(u?.user_type ?? "") })
        selfHealBrief = composeSelfHealBrief({ healed: facts.healed, openExceptions: facts.openExceptions, isBrokerVoice })
      } catch { /* the income brief still lands */ }

      const script = composeWeekInReviewScript({
        firstName: u?.first_name ?? null,
        ytdGciCents: (gap as any).ytd_gci_cents,
        annualGoalCents: (gap as any).annual_goal_cents,
        projectedYearEndCents: (gap as any).projected_year_end_cents,
        gapToGoalCents: (gap as any).gap_to_goal_cents,
        weighted30Cents: (gap as any).weighted_30_cents,
        projectionNote: projectionNoteFromDiagnostics((gap as any).diagnostics),
        actions: ((actions ?? []) as any[]).map((x) => ({ title: x.action_title, description: x.action_description, impactCents: x.estimated_gci_impact_cents })),
        callIntelBrief,
        voiceActivityBrief,
        draftQualityBrief,
        selfHealBrief,
      })

      // Idempotency: one brief per agent per ISO week (notification as the key).
      const { data: already } = await svc.from("notifications").select("id")
        .eq("user_id", a.user_id).eq("type", "week_in_review")
        .ilike("body", `%[${isoWeek}]%`).limit(1).maybeSingle()
      if (already) { r.skipped += 1; continue }

      // Audio — honest creds gate: no ELEVENLABS_API_KEY → text-only brief.
      let audioUrl: string | null = null
      if (process.env.ELEVENLABS_API_KEY) {
        try {
          const { synthesizeSpeech } = await import("@/lib/voice/elevenlabs-tts")
          // MODEL + PACING through the ONE selector (lane 77C): a week-in-
          // review is a scripted brief — the narration lane, never the
          // primitive's old monolingual_v1 default.
          const { elevenLabsModelForLane, withNaturalPauses } = await import("@/lib/video/realism-profile")
          const reviewModel = elevenLabsModelForLane("brief_narration")
          const tts = await synthesizeSpeech({ text: withNaturalPauses(script, reviewModel), modelId: reviewModel, brokerageId: a.brokerage_id })
          if (tts.success && tts.audioBuffer) {
            // WAVE 159 (lane 159A0b, §7.2 — "runWeekInReview puts audio of an agent's GCI in a public bucket"). The brief speaks
            // the agent's year-to-date GCI, goal, projected year-end and gap, and it was uploaded to the PUBLIC `video-assets`
            // bucket under a guessable path (tts/<brokerage>/week-review-<agent>-<week>.mp3) and linked by getPublicUrl — a
            // permanent, unauthenticated URL to a person's income. It now goes to the PRIVATE document lane
            // (lib/storage/document-buckets.ts GENERATED_DOCUMENT_BUCKET, `documents`, public=false live) and the notification
            // carries a SIGNED link from the ONE issuer (lib/storage/buckets.ts uploadBufferToBucket → issueBucketObjectUrl),
            // whose lifetime is the document-link ceiling (lib/storage/signed-doc-url.ts DOC_LINK_TTL_CEILING_SECONDS). If it
            // cannot be signed there is no link — never a public fallback; the text brief still lands.
            //
            // WAVE 159 RESUME (owner ruling OC-9, 2026-12-07): the link lives 48 HOURS, revocation kills it at once, and it is
            // never a permanent public URL. A storage signed link cannot be revoked and may not outlive the one-hour ceiling, so
            // the object is now stored WITHOUT a link (`url` is its docref:// reference) and REGISTERED as a generated_documents
            // row (agent_id = the recipient, metadata.issued_at = this run). The notification carries the same-origin OPEN DOOR
            // (lib/storage/signed-doc-url.ts documentOpenHref → /api/documents/open, sign-in required), which on every click
            // re-reads the row and opens it only for the recipient, only while weekReviewAudioLinkState says "open"
            // (WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS from issued_at, never after metadata.revoked_at — revokeWeekReviewAudioLink
            // below). Replaces this lane's one-hour signed link.
            //
            // R-12 (wave 159 independent review): ONE OBJECT PER ISSUE. The object used to be named by tenant / agent / week
            // and overwritten (upsert), and registerWeekReviewAudio then RE-ISSUED its record — `revoked_at: null`, a fresh
            // `issued_at` — so a re-run of the week (its notification missing: insert refused, or deleted) brought a REVOKED
            // link back for another 48 hours. Now each issue stores a NEW object, named with its own 128-bit random token and
            // never overwritten (upsert off), and registers a NEW record with its own window. A revoked or expired link names
            // the old object and stays dead, and no link can be derived from the tenant, the agent and the week.
            const { uploadBufferToBucket } = await import("@/lib/storage/buckets")
            const { GENERATED_DOCUMENT_BUCKET } = await import("@/lib/storage/document-buckets")
            const issueToken = crypto.randomUUID().replace(/-/g, "")
            const put = await uploadBufferToBucket({
              bucket: GENERATED_DOCUMENT_BUCKET,
              path: `week-review/${a.brokerage_id}/${a.id}-${isoWeek}-${issueToken}.mp3`,
              buffer: tts.audioBuffer,
              contentType: "audio/mpeg",
              upsert: false,
            })
            if (put.ok) {
              const issued = await registerWeekReviewAudio(svc, { brokerageId: a.brokerage_id, agentId: a.id, ref: put.url, isoWeek, now, byteSize: tts.audioBuffer.length })
              if (issued.ok) {
                audioUrl = issued.href
                r.audioRendered += 1
              } else {
                console.warn("[week-in-review.ts] the brief's audio was stored but could not be registered — sending the text brief only:", issued.reason)
              }
            } else {
              console.warn("[week-in-review.ts] the brief's audio was not stored privately — sending the text brief only:", put.error)
            }
          }
        } catch { /* audio is best-effort — the text brief still lands */ }
      }

      const { error: notifyError } = await svc.from("notifications").insert({
        user_id: a.user_id, brokerage_id: a.brokerage_id, type: "week_in_review",
        title: "Your week in review — from your AI team",
        // The door link follows the script instead of eating its 480; its window is said from the ONE constant.
        body: script.slice(0, 480) + (audioUrl ? ` ▶ Listen (for you only, for ${await weekReviewAudioWindowHours()} hours): ${audioUrl}` : "") + ` [${isoWeek}]`,
        priority: "medium", channel: "in_app", is_read: false,
      })
      if (notifyError) console.warn("[week-in-review.ts] notifications insert refused — the bell will not ring:", notifyError.message)
      r.briefed += 1

      // Delegation close: the TOP action as ONE gated proposal (deduped per week).
      const top = ((actions ?? []) as any[])[0]
      if (top) {
        const tag = weekReviewTag(a.id, isoWeek)
        const { data: dup } = await svc.from("agent_client_messages").select("id")
          .ilike("rationale", `${tag}%`).limit(1).maybeSingle()
        if (!dup) {
          const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
          // The money rides with its basis, or the words — the ONE reader, never a bare "$X impact".
          const impact = storedImpact(top.estimated_gci_impact_cents, top.action_description)
          const p = await proposeClientMessage({
            brokerageId: a.brokerage_id, agentKind: "sphere_of_influence",
            entityType: "agent", entityId: a.id, audience: "agent",
            subject: `This week's #1 move: ${top.action_title}`,
            body: `${top.action_title}${impact.description ? ` — ${impact.description}` : ""}. ${impact.dollars != null ? `Impact ${impact.words}` : impact.words}. Approve and the team starts on it.`,
            rationale: `${tag} — Week-in-review top move (${impact.words})`,
          }, svc)
          if ((p as any)?.ok !== false) r.proposalsQueued += 1
        }
      }
    } catch {
      r.errors += 1
    }
  }
  return r
}

// ─── WAVE 159 RESUME (lane 159A0b — owner ruling OC-9): the weekly brief's 48-hour, revocable link ──────────────────────────
// The window is ONE constant (lib/storage/signed-doc-url.ts WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS) and ONE rule
// (weekReviewAudioLinkState), applied by the ONE open door (openDocumentReference). These two helpers are its writer and its
// revoker. The door is the reader.

/** The listening window in whole hours, as the notification says it — derived from the one constant, never restated. Module-private: the run above is its one caller. */
async function weekReviewAudioWindowHours(): Promise<number> {
  const { WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS } = await import("@/lib/storage/signed-doc-url")
  return Math.round(WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS / 3600)
}

/**
 * REGISTER a stored brief: one generated_documents row per (tenant, agent, object), issued NOW, INSERT ONLY. Returns the
 * same-origin door href, which is the only link that ever leaves. A refusal means no link (the text brief still lands).
 *
 * R-12 (wave 159 independent review; owner ruling OC-9 — "a revoked or expired link never works again"): an issued record is
 * never re-issued. This used to UPDATE an existing row's metadata to `revoked_at: null` and a fresh `issued_at`, so a re-run
 * of the week reopened a revoked link for another 48 hours. If ANY record already names this object — open, expired or
 * revoked — the register is refused and nothing is written: no write here ever clears `revoked_at` or moves `issued_at`. A
 * re-issue is a NEW object (runWeekInReview names each one with its own token) and so a NEW record with its own window.
 * Module-private: runWeekInReview is its one caller, and the proofs drive it through the run.
 */
async function registerWeekReviewAudio(
  svc: any,
  input: { brokerageId: string; agentId: string; ref: string; isoWeek: string; now: Date; byteSize?: number | null },
): Promise<{ ok: true; href: string; documentId: string } | { ok: false; reason: string }> {
  const { parseDocumentRef, toDocumentRef, documentOpenHref, WEEK_REVIEW_AUDIO_DOCUMENT_TYPE, WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS } = await import("@/lib/storage/signed-doc-url")
  const parsed = parseDocumentRef(input.ref)
  if (!parsed || parsed.legacy || !input.brokerageId || !input.agentId) return { ok: false, reason: "the stored audio has no private reference" }
  const canonical = toDocumentRef(parsed.bucket, parsed.path)
  const href = documentOpenHref(canonical)
  if (!href) return { ok: false, reason: "the door link could not be built" }
  const metadata = { source: "week_in_review", iso_week: input.isoWeek, issued_at: input.now.toISOString(), link_window_seconds: WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS, revoked_at: null }
  // ANY record of this tenant naming this object counts (whatever its agent or type): the door judges every row that names it.
  const { data: existing, error: readErr } = await svc.from("generated_documents").select("id")
    .eq("brokerage_id", input.brokerageId).eq("blob_url", canonical).limit(1)
  if (readErr) return { ok: false, reason: `generated_documents could not be read: ${readErr.message}` }
  if (((existing ?? []) as Array<{ id: string }>).length > 0) {
    return { ok: false, reason: "this brief's link was already issued; an issued link is never re-issued (a revoked or expired one stays closed)" }
  }
  const { data: ins, error: insErr } = await svc.from("generated_documents").insert({
    brokerage_id: input.brokerageId, agent_id: input.agentId, document_type: WEEK_REVIEW_AUDIO_DOCUMENT_TYPE, blob_url: canonical,
    file_name: `week-review-${input.isoWeek}.mp3`, file_size: input.byteSize ?? null, metadata,
  }).select("id").single()
  if (insErr || !ins) return { ok: false, reason: `the brief could not be registered: ${insErr?.message ?? "no row"}` }
  return { ok: true, href, documentId: String((ins as { id: string }).id) }
}

/**
 * REVOKE the link at once: stamp `metadata.revoked_at` on the recipient's own brief. The door reads it on the very next click,
 * and a storage link it minted earlier lives DOC_VIEW_TTL_SECONDS at most. Only the RECIPIENT (the agent the row names, held by
 * this session in this tenant) may revoke it. A row that is not theirs, or not in their tenant, gets the same answer as a
 * missing one (no oracle). Idempotent: an already-revoked brief stays revoked. The write is counted (CLAUDE.md §3).
 */
export async function revokeWeekReviewAudioLink(
  db: any,
  actor: { userId: string; actorUserId?: string | null; brokerageId: string | null },
  rawRef: string,
  now: Date = new Date(),
): Promise<{ ok: true; revokedAt: string; already: boolean } | { ok: false; error: string }> {
  const { parseDocumentRef, toDocumentRef, WEEK_REVIEW_AUDIO_DOCUMENT_TYPE } = await import("@/lib/storage/signed-doc-url")
  if (!actor.userId || !actor.brokerageId) return { ok: false, error: "Your seat could not be confirmed, so nothing was changed." }
  const ref = parseDocumentRef(rawRef)
  if (!ref) return { ok: false, error: "That isn't a weekly brief link." }
  const canonical = toDocumentRef(ref.bucket, ref.path)
  const NOT_YOURS = "That weekly brief isn't one you can revoke."
  const { data: rows, error } = await db.from("generated_documents").select("id, agent_id, metadata")
    .eq("brokerage_id", actor.brokerageId).eq("document_type", WEEK_REVIEW_AUDIO_DOCUMENT_TYPE).eq("blob_url", canonical).limit(5)
  if (error) return { ok: false, error: "The brief could not be read, so nothing was changed — try again in a moment." }
  const found = (rows ?? []) as Array<{ id: string; agent_id: string | null; metadata: Record<string, unknown> | null }>
  if (found.length === 0) return { ok: false, error: NOT_YOURS }
  const agentIds = [...new Set(found.map((r) => r.agent_id).filter((x): x is string => !!x))]
  if (agentIds.length === 0) return { ok: false, error: NOT_YOURS }
  const { data: mine, error: mineErr } = await db.from("agents").select("id").in("id", agentIds).eq("user_id", actor.userId).eq("brokerage_id", actor.brokerageId)
  if (mineErr) return { ok: false, error: "Your seat could not be read, so nothing was changed — try again in a moment." }
  const myAgents = new Set(((mine ?? []) as Array<{ id: string }>).map((a) => a.id))
  const own = found.filter((r) => !!r.agent_id && myAgents.has(r.agent_id))
  if (own.length === 0) return { ok: false, error: NOT_YOURS }
  const open = own.filter((r) => !(r.metadata && r.metadata.revoked_at))
  if (open.length === 0) return { ok: true, revokedAt: String(own[0].metadata?.revoked_at ?? ""), already: true }
  const revokedAt = now.toISOString()
  for (const r of open) {
    const { data: upd, error: updErr } = await db.from("generated_documents")
      .update({ metadata: { ...(r.metadata ?? {}), revoked_at: revokedAt, revoked_by: actor.actorUserId ?? actor.userId } })
      .eq("id", r.id).eq("brokerage_id", actor.brokerageId).select("id")
    if (updErr) return { ok: false, error: "The link could not be revoked — try again in a moment." }
    if (!upd || upd.length !== 1) return { ok: false, error: "The link was not revoked — try again in a moment." }
  }
  return { ok: true, revokedAt, already: false }
}
