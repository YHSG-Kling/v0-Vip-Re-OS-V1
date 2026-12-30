/**
 * lib/listing-presentation/prelisting-delivery.ts
 *
 * Wave 39 — GATE 2 (RELEASE). Producing the pre-listing presentation is
 * automatic (gate 1); RELEASING it to the seller is the single human gate. Once
 * every section render reaches a terminal state, the marketing manager surfaces
 * the ACTUAL finished product — the rendered avatar/voice videos + the
 * announcement email — into the Command Center. A human reviews what will really
 * go out and releases it ONCE per presentation. Nothing drips to the seller
 * until listing_presentations.delivery_approved_at is stamped.
 *
 * Control model (ai-compliance eval skill): an autonomous agent that speaks in
 * the agent's cloned voice + face may PRODUCE autonomously but must never
 * PUBLISH autonomously — the finished artifact is a release-blocker until a
 * human reviews it. Deadline behavior: escalate louder as the appointment nears,
 * but always HOLD — never auto-publish unreviewed creative.
 *
 * WAVE 157 (157M.3, owner ruling 5): that control now follows the tenant's RECORDED
 * mode (presell-policy.ts) and is split the way the owner split it — the BASE
 * programme (price-withheld copy, non-likeness branded cards) is released once,
 * by a person or by the recorded autonomous mode; every video carrying the agent's
 * cloned face or voice is released ON ITS OWN. A pending or unapproved video never
 * blocks the rest of the programme, an approval is an assigned task that gets
 * louder as time runs out, and a release nobody decides closes on the record.
 *
 * The compose + readiness logic is pure (unit-tested); the proposer/sweep use
 * the service client. Not server-only.
 */
import { createServiceClient } from "@/lib/supabase/service"

// ── Pure: render readiness ──────────────────────────────────────────────────

export interface SectionRenderRow {
  section_key:   string
  title:         string | null
  render_status: string | null   // null = no render attached (e.g. text-only)
  output_url:    string | null
  thumbnail_url: string | null
}

export interface ReadinessResult {
  ready:     boolean          // every attached render is terminal (none queued/rendering)
  succeeded: number
  pending:   number           // queued | rendering — gate must keep waiting
  failed:    number
  videos:    Array<{ section_key: string; title: string; output_url: string; thumbnail_url: string | null }>
}

const TERMINAL = new Set(["succeeded", "failed", "cancelled"])

/**
 * Pure: is the finished product ready for a human to review? Ready when no
 * attached render is still queued/rendering. We propose once renders settle and
 * at least one succeeded — the human reviews the real videos, not placeholders.
 */
export function evaluateRenderReadiness(rows: SectionRenderRow[]): ReadinessResult {
  let succeeded = 0, pending = 0, failed = 0
  const videos: ReadinessResult["videos"] = []
  for (const r of rows) {
    if (!r.render_status) continue                       // text-only section — nothing to wait on
    if (!TERMINAL.has(r.render_status)) { pending++; continue }
    if (r.render_status === "succeeded") {
      succeeded++
      if (r.output_url) videos.push({ section_key: r.section_key, title: r.title ?? r.section_key, output_url: r.output_url, thumbnail_url: r.thumbnail_url })
    } else { failed++ }
  }
  return { ready: pending === 0 && succeeded > 0, succeeded, pending, failed, videos }
}

// ── Pure: the announcement email the seller will receive on release ─────────

export interface EmailComposeInput {
  agentName:       string
  brokerageName:   string
  propertyAddress: string
  sectionTitles:   string[]
  portalUrl:       string
  /**
   * 'buyer' switches the copy to the buyer-consultation deck — a buyer has no
   * property being sold, so the seller wording ("plan to sell your home",
   * "your home's numbers") would make wrong claims to a client. Absent ⇒ the
   * seller copy, unchanged.
   */
  audience?:       "seller" | "buyer"
}
export interface ComposedEmail { subject: string; previewText: string; html: string; text: string }

/**
 * Pure: compose the client-facing announcement email. SELLER-SAFE on the seller
 * path — it sells the relationship + the market and points to the portal; the
 * home's value is deferred to the meeting (no price anywhere). The buyer path
 * announces the home-buying plan ahead of the consultation. Either way this is
 * the "email" a human reviews at gate 2 before it is ever sent.
 */
export function composePrelistingEmail(input: EmailComposeInput): ComposedEmail {
  const buyer = input.audience === "buyer"
  const addr = input.propertyAddress || "your home"
  const subject = buyer
    ? "Your personalized home-buying plan"
    : `Your personalized listing plan for ${addr}`
  const previewText = buyer
    ? `${input.agentName} built your home-buying plan — see it before our consultation.`
    : `${input.agentName} built a custom plan to sell ${addr} — see it before our meeting.`
  const items = input.sectionTitles.map((t) => `<li style="margin:4px 0">${escapeHtml(t)}</li>`).join("")
  const opening = buyer
    ? `Ahead of our consultation, I put together a personalized plan for your home search — financing, the homes that fit, offer strategy, and the path to closing — with a short video walking you through each part.`
    : `Ahead of our listing appointment, I put together a personalized plan to position and market <strong>${escapeHtml(addr)}</strong> in today's market — with a short video walking you through each part.`
  const closing = buyer
    ? `Bring your questions — we'll map the whole search together when we meet. Looking forward to it.`
    : `I'll walk you through your home's specific numbers when we meet. Looking forward to it.`
  const cta = buyer ? "Open your plan" : "Open your listing plan"
  const html = `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;color:#0F172A;line-height:1.5">
  <p>Hi,</p>
  <p>${opening}</p>
  <p>Inside your portal you'll find:</p>
  <ul>${items}</ul>
  <p><a href="${escapeAttr(input.portalUrl)}" style="display:inline-block;background:#F59E0B;color:#0F172A;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${cta}</a></p>
  <p>${closing}</p>
  <p>— ${escapeHtml(input.agentName)}<br/>${escapeHtml(input.brokerageName)}</p>
  </body></html>`
  const textOpening = buyer
    ? `Ahead of our consultation, I put together a personalized home-buying plan for you, with a short video for each part:`
    : `Ahead of our listing appointment, I put together a personalized plan to sell ${addr}, with a short video for each part:`
  const textClosing = buyer
    ? `Bring your questions — we'll map the whole search together when we meet.`
    : `I'll walk you through your home's specific numbers when we meet.`
  const text = `Hi,\n\n${textOpening}\n${input.sectionTitles.map((t) => ` • ${t}`).join("\n")}\n\n${cta}: ${input.portalUrl}\n\n${textClosing}\n\n— ${input.agentName}\n${input.brokerageName}`
  return { subject, previewText, html, text }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))
}
function escapeAttr(s: string): string { return escapeHtml(s) }

// ── Proposer: surface the finished product for release ───────────────────────

export interface ProposeDeliveryResult {
  proposed: boolean
  ready?: boolean
  actionId?: string
  reason?: string
  /** WAVE 157 (157M.3): released by the tenant's recorded mode (base_programme 'autonomous'), with the policy on the receipt. */
  released?: boolean
  /** The release window closed with no decision (157R.2's expiry rule) — closed on the record, outstanding touches withdrawn. */
  expired?: boolean
  /** The assigned approval task (presell-approvals) this proposal is carried by, and how loud it is. */
  taskId?: string | null
  escalation?: string
}

/**
 * THE BASE-PROGRAMME RELEASE (gate 2), decided by the tenant's RECORDED mode (lib/listing-presentation/presell-policy.ts).
 *
 * WAVE 157 (157M.3, owner ruling 5 / F8 / W157-52). At 968ce599 this proposed only once EVERY section render had settled and at
 * least one had succeeded — so one render stuck in 'rendering' meant the programme was never offered for release and the
 * seller's seven-day runway evaporated behind a video. And the reviewed list held the Remotion cards only, while the drip later
 * sent the D-ID chapter reels nobody was shown. Now:
 *   · the BASE programme (price-withheld copy + non-likeness branded cards) is offered as soon as its sections exist — a pending
 *     render no longer blocks it, and each video is released on its own (decideArtifactRelease at send time);
 *   · base_programme 'autonomous' → released here by the deterministic gates, the policy named on a receipt row; 'human_release'
 *     → a Command Center proposal PLUS a real assigned task, louder as the first touch / the meeting nears;
 *   · a proposal nobody decides is CLOSED ON THE RECORD when its window ends — the meeting, or lane 157R.2's held-message window
 *     (lib/kernel/held-send-expiry.ts), whichever is first — with the outstanding touches withdrawn: never sent late, never
 *     silently left open. Idempotent: one open release proposal per presentation.
 */
export async function proposePrelistingDeliveryWhenReady(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
  opts: { now?: Date } = {},
): Promise<ProposeDeliveryResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()

  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, contact_id, agent_id, agent_user_id, property_address, appointment_at, delivery_approved_at, presentation_type")
    .eq("id", presentationId)
    .maybeSingle()
  if (presErr) return { proposed: false, reason: `presentation unreadable: ${presErr.message}` }
  if (!pres?.brokerage_id) return { proposed: false, reason: "presentation not found" }
  if (pres.delivery_approved_at) return { proposed: false, reason: "already released" }
  // Buyer-consultation decks ride the SAME gate: produce autonomously, release by the recorded mode. Only the reviewed copy differs.
  const buyerDeck = (pres as { presentation_type?: string | null }).presentation_type === "buyer_consultation"
  const brokerageId = pres.brokerage_id as string

  const { data: sections, error: secErr } = await supabase
    .from("presentation_sections")
    .select("section_key, title, render_id, status, scheduled_for")
    .eq("presentation_id", presentationId)
    .order("section_order")
  if (secErr) return { proposed: false, reason: `sections unreadable: ${secErr.message}` }
  const secList = (sections ?? []) as Array<{ section_key: string; title: string | null; render_id: string | null; status: string; scheduled_for: string | null }>
  if (secList.length === 0) return { proposed: false, reason: "no sections" }
  const firstDue = secList.filter((s) => s.status === "scheduled" && s.scheduled_for).map((s) => s.scheduled_for as string).sort()[0] ?? null

  const { approvalDeadline, loadPresellPolicy, artifactCarriesLikeness } = await import("./presell-policy")
  const { ensurePresellApprovalTask, closePresellApprovalTask } = await import("./presell-approvals")
  const deadlineIso = approvalDeadline(firstDue, pres.appointment_at ?? null)

  // Idempotent — an open/done release for this presentation is escalated (or expired), never re-proposed.
  const { data: existing, error: exErr } = await supabase
    .from("marketing_agent_actions")
    .select("id, status, proposed_at, action_input")
    .eq("brokerage_id", brokerageId)
    .eq("action_type", "approve_prelisting_delivery")
    .contains("action_input", { presentation_id: presentationId })
    .in("status", ["proposed", "approved", "executing", "succeeded"])
    .limit(1)
  if (exErr) return { proposed: false, reason: `release proposals unreadable: ${exErr.message}` }
  const open = ((existing ?? []) as Array<{ id: string; status: string; proposed_at: string | null; action_input: Record<string, unknown> | null }>)[0] ?? null
  const apptMs = pres.appointment_at ? Date.parse(pres.appointment_at) : NaN

  if (open) {
    if (open.status !== "proposed") return { proposed: false, ready: true, actionId: open.id, reason: "already proposed" }
    // THE WINDOW (157R.2's held-message rule, bounded by the meeting): a proposal nobody decided closes on the record.
    const { loadHeldSendExpiryPolicy, heldSendExpiryState, HELD_SEND_EXPIRED_UNREVIEWED } = await import("@/lib/kernel/held-send-expiry")
    const win = await loadHeldSendExpiryPolicy(supabase, brokerageId)
    const aged = heldSendExpiryState(open.proposed_at, now, win.days)
    const meetingPassed = Number.isFinite(apptMs) && apptMs <= now.getTime()
    if (aged.expired || meetingPassed) {
      const why = meetingPassed ? "the listing appointment has passed" : `the release waited ${aged.ageDays} days, past the ${win.days}-day review window`
      const { data: closed, error: clErr } = await supabase.from("marketing_agent_actions")
        .update({ status: "skipped", result: { closure: HELD_SEND_EXPIRED_UNREVIEWED, reason: why, closed_at: now.toISOString(), closed_by: "deterministic_rule", policy_days: win.days, policy_source: win.source } })
        .eq("id", open.id).eq("status", "proposed").select("id")
      if (clErr) return { proposed: false, actionId: open.id, reason: `expired release not closed: ${clErr.message}` }
      const { withdrawOutstandingSections } = await import("./section-drip")
      const w = await withdrawOutstandingSections(presentationId, `release_expired_unreviewed: ${why}`, supabase, { now })
      await closePresellApprovalTask(supabase, { brokerageId, kind: "programme_release", ref: presentationId, outcome: "cancelled", note: why, now })
      return { proposed: false, expired: Array.isArray(closed) && closed.length === 1, actionId: open.id, reason: `release expired unreviewed — ${why}; ${w.withdrawn} outstanding touch(es) withdrawn, nothing sent` }
    }
    const task = await ensurePresellApprovalTask(supabase, {
      brokerageId, presentationId, contactId: pres.contact_id ?? null, agentId: (pres as { agent_id?: string | null }).agent_id ?? null, agentUserId: pres.agent_user_id ?? null,
      kind: "programme_release", ref: presentationId, deadlineIso: (open.action_input?.release_deadline_at as string | null | undefined) ?? deadlineIso, proposedAt: open.proposed_at, now,
      title: `Release the pre-listing programme for ${pres.property_address ?? "your seller"}`,
      detail: "The seller's pre-listing touches are waiting for your release in the Command Center. Nothing reaches the seller until it is released.",
    })
    return { proposed: false, ready: true, actionId: open.id, reason: "already proposed", taskId: task.taskId, escalation: task.escalation.level }
  }
  // Nothing is proposed for a meeting that has already happened.
  if (Number.isFinite(apptMs) && apptMs <= now.getTime()) return { proposed: false, reason: "the listing appointment has passed — nothing is proposed" }

  // What will go, with each video's state and whether it carries the agent's likeness (each such video is released on its own).
  const renderIds = secList.map((s) => s.render_id).filter((x): x is string => !!x)
  const renderById = new Map<string, { render_status: string | null; output_url: string | null; thumbnail_url: string | null; likeness: boolean }>()
  if (renderIds.length) {
    const { data: renders, error: rErr } = await supabase
      .from("remotion_composition_renders")
      .select("id, render_status, output_url, thumbnail_url, used_did_avatar, used_voiceover, input_props")
      .in("id", renderIds)
    if (rErr) return { proposed: false, reason: `renders unreadable: ${rErr.message}` }
    for (const r of (renders ?? []) as Array<{ id: string; render_status: string | null; output_url: string | null; thumbnail_url: string | null; used_did_avatar: boolean | null; used_voiceover: boolean | null; input_props: Record<string, unknown> | null }>) {
      renderById.set(r.id, { render_status: r.render_status, output_url: r.output_url, thumbnail_url: r.thumbnail_url, likeness: artifactCarriesLikeness({ source: "remotion_render", usedDidAvatar: r.used_did_avatar, usedVoiceover: r.used_voiceover, voiceoverUrl: typeof r.input_props?.voiceoverUrl === "string" ? (r.input_props.voiceoverUrl as string) : null }) })
    }
  }
  const rows: SectionRenderRow[] = secList.map((s) => {
    const r = s.render_id ? renderById.get(s.render_id) : undefined
    return { section_key: s.section_key, title: s.title, render_status: r?.render_status ?? null, output_url: r?.output_url ?? null, thumbnail_url: r?.thumbnail_url ?? null }
  })
  const readiness = evaluateRenderReadiness(rows)
  const videoRenders = secList.flatMap((s) => {
    const r = s.render_id ? renderById.get(s.render_id) : undefined
    return r && r.render_status === "succeeded" && r.output_url ? [{ section_key: s.section_key, title: s.title ?? s.section_key, render_id: s.render_id, output_url: r.output_url, thumbnail_url: r.thumbnail_url, likeness: r.likeness }] : []
  })

  const { policy, source: policySource } = await loadPresellPolicy(supabase, brokerageId)
  // OI-W160-13: a plan with no logo is never released. It waits for a person, whose task says what to do first.
  const { publicPageLogoHold } = await import("@/lib/kernel/marketing/real-estate-compliance-gate")
  const noLogo = buyerDeck ? null : await publicPageLogoHold(brokerageId, "presell_chapter", pres.agent_user_id ?? null)
  if (policy.baseProgramme === "autonomous" && !noLogo) {
    // RELEASED BY THE RECORDED MODE — the deterministic gates (consent, the price guard, fair housing) still run at the one send
    // door on every touch, and each likeness video still needs its own authority. The receipt names the policy, never a person.
    const { data: rel, error: relErr } = await supabase.from("listing_presentations")
      .update({ delivery_approved_at: now.toISOString(), delivery_approved_by: null })
      .eq("id", presentationId).is("delivery_approved_at", null).select("id")
    if (relErr) return { proposed: false, reason: `release not recorded: ${relErr.message}` }
    if (!Array.isArray(rel) || rel.length !== 1) return { proposed: false, reason: "already released" }
    const { data: receipt, error: rcErr } = await supabase.from("marketing_agent_actions").insert({
      brokerage_id: brokerageId, action_type: "approve_prelisting_delivery", status: "succeeded",
      action_input: { presentation_id: presentationId, appointment_at: pres.appointment_at ?? null, release_deadline_at: deadlineIso, video_renders: videoRenders, pending_renders: readiness.pending, audience: buyerDeck ? "buyer" : "seller" },
      rationale: "Released by the brokerage's recorded pre-listing release mode (base programme: autonomous). Each video with the agent's cloned face or voice is released on its own.",
      result: { released: true, released_by: "tenant_policy", policy_key: "prelisting_presell", policy_source: policySource, released_at: now.toISOString() },
      approved_at: now.toISOString(), executed_at: now.toISOString(),
    }).select("id").single()
    if (rcErr) console.error(`[prelisting-delivery] presentation ${presentationId} released by policy but the receipt row was refused: ${rcErr.message}`)
    return { proposed: false, released: true, ready: true, actionId: (receipt as { id?: string } | null)?.id, reason: "released by the tenant's recorded mode (base programme autonomous)" }
  }

  // Compose the announcement email the human will review.
  let agentName = "Your Agent", brokerageName = "Your Brokerage"
  if (pres.agent_user_id) {
    const { data: u } = await supabase.from("users").select("first_name, last_name").eq("id", pres.agent_user_id).maybeSingle()
    const full = [(u as { first_name?: string } | null)?.first_name, (u as { last_name?: string } | null)?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
  }
  const { data: brk } = await supabase.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  brokerageName = (brk as { name?: string } | null)?.name ?? brokerageName
  const appBase = (process.env.NEXT_PUBLIC_APP_URL ?? "https://app.example.com").replace(/\/$/, "")
  // WAVE 159 (159D): the seller's link is THE packet address (presell-policy sellerDigitalPacketUrl) — the same page the chapter
  // emails, the printed booklet's QR and the box kit's QR open.
  const { sellerDigitalPacketUrl } = await import("./presell-policy")
  const portalUrl = buyerDeck && pres.contact_id
    ? `${appBase}/portal/${pres.contact_id}/journey`
    : (sellerDigitalPacketUrl(appBase, presentationId) ?? `${appBase}/portal/listing-plan/${presentationId}`)
  const email = composePrelistingEmail({
    agentName, brokerageName,
    propertyAddress: pres.property_address ?? "your home",
    sectionTitles:   secList.map((s) => s.title ?? s.section_key),
    portalUrl,
    audience:        buyerDeck ? "buyer" : "seller",
  })

  const pendingNote = readiness.pending > 0 ? ` ${readiness.pending} video${readiness.pending === 1 ? " is" : "s are"} still rendering — releasing now does not wait for them; each video with your cloned face or voice is released on its own when it is ready.` : ""
  const { data: action, error } = await supabase
    .from("marketing_agent_actions")
    .insert({
      brokerage_id: brokerageId,
      action_type:  "approve_prelisting_delivery",
      action_input: {
        presentation_id: presentationId,
        appointment_at:  pres.appointment_at ?? null,
        // The deadline the Command Center escalates against: the first touch, or the meeting, whichever comes first.
        release_deadline_at: deadlineIso,
        property_address: pres.property_address ?? null,
        // Same key the email composer takes ("audience", not presentation_type) —
        // the Command Center reads it to label a buyer-consultation release as
        // such instead of showing seller wording for both deck types.
        audience:        buyerDeck ? "buyer" : "seller",
        video_renders:   videoRenders,
        pending_renders: readiness.pending,
        email:           { subject: email.subject, preview_text: email.previewText, preview_html: email.html },
      },
      rationale: buyerDeck
        ? `The buyer-consultation deck for this buyer is ready to release (${readiness.succeeded} video${readiness.succeeded === 1 ? "" : "s"} finished) and the announcement email is drafted. Review it below, then RELEASE — the buyer sees nothing until you do.${pendingNote}`
        : `The pre-listing programme for ${pres.property_address ?? "this seller"} is ready to release (${readiness.succeeded} video${readiness.succeeded === 1 ? "" : "s"} finished) and the announcement email is drafted. Review it below, then RELEASE — the seller sees nothing until you do.${pendingNote}`,
      status: "proposed",
      proposed_at: now.toISOString(),
    })
    .select("id")
    .single()
  if (error || !action) return { proposed: false, ready: true, reason: error?.message ?? "insert failed" }
  const task = await ensurePresellApprovalTask(supabase, {
    brokerageId, presentationId, contactId: pres.contact_id ?? null, agentId: (pres as { agent_id?: string | null }).agent_id ?? null, agentUserId: pres.agent_user_id ?? null,
    kind: "programme_release", ref: presentationId, deadlineIso, proposedAt: now.toISOString(), now,
    title: `${noLogo ? "Add your logo, then release" : "Release"} the pre-listing programme for ${pres.property_address ?? "your seller"}`,
    detail: (noLogo ? `${noLogo} ` : "") + "The seller's pre-listing touches are waiting for your release in the Command Center. Nothing reaches the seller until it is released.",
  })
  return { proposed: true, ready: readiness.ready, actionId: (action as { id: string }).id, taskId: task.taskId, escalation: task.escalation.level }
}


export interface SendEmailResult { sent: boolean; reason?: string }

/**
 * Send the seller-facing announcement email on RELEASE. Routes through the
 * canonical dispatchEmail so it passes the same suppression + de-conflict +
 * compliance gates as every other outbound. Seller-safe (no price). Best-effort:
 * a missing recipient/provider returns { sent:false } rather than throwing — the
 * presentation is already released and the portal drip still runs.
 */
export async function sendPrelistingAnnouncementEmail(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<SendEmailResult> {
  const supabase = client ?? createServiceClient()
  const { data: pres } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, contact_id, agent_user_id, property_address, presentation_type")
    .eq("id", presentationId)
    .maybeSingle()
  if (!pres?.brokerage_id || !pres.contact_id) return { sent: false, reason: "no contact" }
  const buyerDeck = (pres as { presentation_type?: string | null }).presentation_type === "buyer_consultation"

  const { data: contact } = await supabase.from("contacts").select("email").eq("id", pres.contact_id).maybeSingle()
  const to = (contact as { email?: string | null } | null)?.email ?? null
  if (!to) return { sent: false, reason: "contact has no email" }

  let agentName = "Your Agent", from: string | null = null
  if (pres.agent_user_id) {
    const { data: u } = await supabase.from("users").select("first_name, last_name, email").eq("id", pres.agent_user_id).maybeSingle()
    const uu = u as { first_name?: string; last_name?: string; email?: string | null } | null
    const full = [uu?.first_name, uu?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
    from = uu?.email ?? null
  }
  if (!from) return { sent: false, reason: "no from address" }

  const { data: brk } = await supabase.from("brokerages").select("name").eq("id", pres.brokerage_id).maybeSingle()
  const appBase2 = (process.env.NEXT_PUBLIC_APP_URL ?? "https://app.example.com").replace(/\/$/, "")
  const { sellerDigitalPacketUrl: packetUrl } = await import("./presell-policy")
  const portalUrl = buyerDeck
    ? `${appBase2}/portal/${pres.contact_id}/journey`
    : (packetUrl(appBase2, presentationId) ?? `${appBase2}/portal/listing-plan/${presentationId}`)
  const { data: sections } = await supabase
    .from("presentation_sections").select("section_key, title").eq("presentation_id", presentationId).order("section_order")
  const email = composePrelistingEmail({
    agentName,
    brokerageName:   (brk as { name?: string } | null)?.name ?? "Your Brokerage",
    propertyAddress: pres.property_address ?? "your home",
    sectionTitles:   ((sections ?? []) as Array<{ section_key: string; title: string | null }>).map((s) => s.title ?? s.section_key),
    portalUrl,
    audience:        buyerDeck ? "buyer" : "seller",
  })

  try {
    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const res = await dispatchEmail({
      brokerageId:    pres.brokerage_id,
      contactId:      pres.contact_id,
      from, to,
      subject:        email.subject,
      html:           email.html,
      text:           email.text,
      channelPurpose: "update",
      systemSource:   "prelisting_drip",
      metadata:       { presentation_id: presentationId },
    })
    return { sent: !!res.success, reason: res.success ? undefined : res.error }
  } catch (e) {
    return { sent: false, reason: (e as Error).message }
  }
}

export interface SweepResult {
  scanned: number
  proposed: number
  waiting: number
  /** WAVE 157 (157M.3): released by the tenant's recorded mode this tick. */
  released: number
  /** Release proposals closed on the record because their window ended (never sent late). */
  expired: number
  /** Likeness videos found ready-and-unreleased ahead of their touch, with a person told (assigned task + notification). */
  likenessApprovalsRaised: number
}

/**
 * Drip-cron sweep: for every held presentation (delivery_approved_at IS NULL) that has materialized sections, raise the release
 * (or release it, under an autonomous recorded mode), escalate an open one by the time left, or close it when its window ended.
 * THEN, for released presentations, look AHEAD: a chapter video carrying the agent's cloned face or voice that has finished
 * rendering and is not released gets its approval NOW (into the existing video approval queue, plus an assigned task) — when the
 * artifact is ready, not when its touch is already due. Idempotent across ticks. Best-effort per presentation.
 */
export async function sweepPrelistingDeliveryGate(
  opts: { limit?: number; now?: Date } = {},
  client?: ReturnType<typeof createServiceClient>,
): Promise<SweepResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const out: SweepResult = { scanned: 0, proposed: 0, waiting: 0, released: 0, expired: 0, likenessApprovalsRaised: 0 }
  // Presentations that have at least one outstanding scheduled section.
  const { data: held, error: heldErr } = await supabase
    .from("presentation_sections")
    .select("presentation_id")
    .eq("status", "scheduled")
    .limit(500)
  if (heldErr) { console.error(`[prelisting-delivery] sweep read refused: ${heldErr.message}`); return out }
  const ids = Array.from(new Set((held ?? []).map((r: { presentation_id: string }) => r.presentation_id)))

  for (const pid of ids.slice(0, opts.limit ?? 50)) {
    const { data: p, error: pErr } = await supabase.from("listing_presentations").select("delivery_approved_at").eq("id", pid).maybeSingle()
    if (pErr) { console.error(`[prelisting-delivery] presentation ${pid} unreadable: ${pErr.message}`); continue }
    try {
      if ((p as { delivery_approved_at?: string | null } | null)?.delivery_approved_at) {
        out.likenessApprovalsRaised += await raiseLikenessApprovalsAhead(pid, supabase, now)
        continue
      }
      out.scanned++
      const res = await proposePrelistingDeliveryWhenReady(pid, supabase, { now })
      if (res.proposed) out.proposed++
      else if (res.released) out.released++
      else if (res.expired) out.expired++
      else if (res.ready === false) out.waiting++
    } catch (e) {
      console.error(`[prelisting-delivery] presentation ${pid} sweep failed: ${(e as Error).message}`)
    }
  }
  return out
}

/**
 * For one RELEASED presentation: every scheduled section whose chapter video has FINISHED, carries the agent's likeness and is not
 * released under the tenant's recorded mode → the video enters the existing approval queue (approval_status 'pending_review', so
 * app/actions/marketing-ai-approvals.ts shows it and approveMarketingAssetAction releases it) and an assigned task races the touch.
 * A video already approved closes its task. Returns how many approvals were raised or escalated this tick.
 */
async function raiseLikenessApprovalsAhead(presentationId: string, supabase: ReturnType<typeof createServiceClient>, now: Date): Promise<number> {
  const { loadPresellPolicy, artifactCarriesLikeness, decideArtifactRelease, approvalDeadline } = await import("./presell-policy")
  const { ensurePresellApprovalTask, closePresellApprovalTask } = await import("./presell-approvals")
  const { data: pres, error } = await supabase.from("listing_presentations").select("id, brokerage_id, contact_id, agent_id, agent_user_id, appointment_at, property_address").eq("id", presentationId).maybeSingle()
  if (error || !pres?.brokerage_id) return 0
  const { policy } = await loadPresellPolicy(supabase, pres.brokerage_id)
  if (policy.likeness !== "human_release") return 0
  const { data: secs, error: sErr } = await supabase.from("presentation_sections").select("id, section_key, title, scheduled_for, body").eq("presentation_id", presentationId).eq("status", "scheduled")
  if (sErr) return 0
  let raised = 0
  for (const s of (secs ?? []) as Array<{ id: string; section_key: string; title: string | null; scheduled_for: string | null; body: Record<string, unknown> | null }>) {
    const cv = (s.body?.chapter_video ?? null) as { ai_video_project_id?: string } | null
    const vid = cv?.ai_video_project_id
    if (!vid) continue
    const { data: v, error: vErr } = await supabase.from("ai_video_projects").select("id, brokerage_id, status, video_url, approval_status, video_provider, provider_avatar_id, provider_voice_id").eq("id", vid).maybeSingle()
    if (vErr || !v || (v as { brokerage_id?: string }).brokerage_id !== pres.brokerage_id) continue
    const row = v as { id: string; status: string | null; video_url: string | null; approval_status: string | null; video_provider: string | null; provider_avatar_id: string | null; provider_voice_id: string | null }
    const likeness = artifactCarriesLikeness({ source: "ai_video_project", videoProvider: row.video_provider, providerAvatarId: row.provider_avatar_id, providerVoiceId: row.provider_voice_id })
    const verdict = decideArtifactRelease({ likeness, approvalStatus: row.approval_status, policy })
    if (verdict.approved) {
      await closePresellApprovalTask(supabase, { brokerageId: pres.brokerage_id, kind: "likeness_release", ref: row.id, outcome: "completed", note: verdict.reason, now })
      continue
    }
    if (row.approval_status === "rejected" || !row.video_url || !["completed", "published"].includes(row.status ?? "")) continue
    if (row.approval_status !== "pending_review") {
      const { error: qErr } = await supabase.from("ai_video_projects").update({ approval_status: "pending_review" }).eq("id", row.id).eq("brokerage_id", pres.brokerage_id)
      if (qErr) console.error(`[prelisting-delivery] video ${row.id} not queued for approval: ${qErr.message}`)
    }
    const t = await ensurePresellApprovalTask(supabase, {
      brokerageId: pres.brokerage_id, presentationId, contactId: pres.contact_id ?? null, agentId: pres.agent_id ?? null, agentUserId: pres.agent_user_id ?? null,
      kind: "likeness_release", ref: row.id, deadlineIso: approvalDeadline(s.scheduled_for, pres.appointment_at ?? null), proposedAt: now.toISOString(), now,
      title: `Approve the "${s.title ?? s.section_key}" video for ${pres.property_address ?? "your seller"}`,
      detail: "This pre-listing video uses your cloned face or voice, and your brokerage's mode needs a person to release it. Approve it in Marketing approvals; until then the touch goes with a branded card or as text — the video is never sent unapproved.",
    })
    if (t.created || t.escalated) raised++
  }
  return raised
}
