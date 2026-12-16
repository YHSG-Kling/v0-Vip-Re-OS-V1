/**
 * lib/video/situation-artifact-choice.ts — A VIDEO WHEN THE SITUATION WARRANTS ONE, NOT ONLY ON A BIRTHDAY (wave 155, lane 155G —
 * owner R9: "videos should be setup not just for lifetime/birthday which can send education videos if the situation warrants it.
 * video is an artifact not a channel"; directive 155G G2, the six examples at lines 323–328). PURE: no I/O.
 *
 * MEASURED AT BASE d2d6468c: the only arbitrated video choice was the lifetime touch (lib/sphere/lifetime-touch-arbitration.ts —
 * anniversary: message / avatar greeting / agent task / no action). Every other video was commissioned by a fixed play or a
 * person; nothing decided whether a CLIENT QUESTION, a seller's competing offers, a lead-magnet topic, a change of terms or new
 * market evidence warranted a video at all — or that a plain answer was the better one.
 *
 * THIS IS NOT A NEW ARBITER. It builds the closed menu in the follow-up arbiter's own vocabulary (NextActionCandidate /
 * NextActionGate — video is an ARTIFACT FORMAT, the channel is how it travels) and screens it with THE arbiter's
 * screenNextActionCandidates (lib/ai-isa/followup-arbiter.ts): a gate that cannot be verified refuses (fail closed), an unready
 * artifact is never sent, and "agent task" and "no touch" stay valid answers. The ARTIFACT is chosen here; DELIVERY stays
 * separately governed (channel, consent, approval, budget, recipient status) by the rails that already own it.
 *
 * GROUNDED RULES (no invented threshold):
 *   · a client question is classified by THE question classifier (lib/portal/question-answer-decision.ts classifyPortalQuestion);
 *     a fact about their own deal, a vendor fact or a procedure is answered in words (a video would only delay it); advice
 *     ("should I…", legal, tax) and a request for a person go to the agent — never to a video, never to AI advice;
 *   · a general-education question earns a NEW video only once the question RECURS at the topic pool's own floor
 *     (lib/customer-intelligence/website-question-topics.ts QUESTION_TOPIC_FLOOR) — one asker is served better by a clear
 *     written answer; an APPROVED, finished video on the topic is delivered instead of making a second;
 *   · competing offers → an option-explainer DRAFT for the agent's review only (no offer term is stated, no legal advice);
 *   · changed terms → the portal card in words now (the signed documents govern); a video only if one is approved for the change;
 *   · market evidence → a narrated video only on VERIFIED facts (a source and an as-of date); unverified = no touch;
 *   · a lead-magnet topic → a 30–60 s reel plus the longer evergreen guide (the approved text);
 *   · the anniversary is decided by arbitrateLifetimeTouch (message / video / agent task / no touch) — delegated, not re-decided.
 * Fair housing rides the WRITING prompt of whatever producer runs (CLAUDE.md §5); this choice states no protected-class cue and
 * reads none (eval BIAS-005: two people differing only in such a cue get the same choice — the inputs carry no such field).
 *
 * ── WAVE 159 (round QZ, lane QD — owner 2026-12-15: "p20 media artifact choice and prospect-funnel content") ─────────────────────
 * MEASURED AT BASE b29d89a1: the platform's prospect funnel (lib/platform/prospect-followup.ts) sent ONE fixed sequence — the intro
 * pitch, then the nudge — whoever the prospect was and whatever they had said they needed, and a delivery failure changed nothing
 * (the next run tried the same address again). This chooser now answers a fourth kind of situation, `prospect_followup`, with the
 * same closed menu, the same arbiter screen and the same "a person / nothing" answers — no second chooser:
 *   · the options are the written guide, the COST page (the `calculator` option: the published plans and prices — no interactive
 *     calculator exists yet, owner-held), the product VIDEO, a CONSULTATION offer, a PROPOSED letter, a person on the platform
 *     team, or nothing;
 *   · the order comes from what the prospect SAID they need (lib/platform/growth-funnel.ts prospectStatedNeeds — their own form
 *     answers and note, a vocabulary match; never who they are, where they are, a trend or a sensitive circumstance — the context
 *     below carries no such field, and no territory or ZIP either: where they work never filters what they are offered);
 *   · the gates come from PERMISSION (the one channel rule, platform-marketing-loop.ts platformOutreachChannel), what was already
 *     sent (never the same artifact twice), a reply (a person answers — no automated touch), a delivery failure (email is not tried
 *     again; the letter where the channel rule allows one, else a person) and the ASSET itself (a calculator or video is offered
 *     only when an approved one exists with a working https link — never an invented figure or a stand-in);
 *   · every choice records the alternatives it weighed, and the follow-on it would take after a reply and after a delivery failure.
 * With no stated need the choice reproduces the old sequence exactly: the guide first, then (the guide sent) the consultation offer.
 */
import { screenNextActionCandidates, type ArbiterChannel, type ArbiterFormat, type NextActionCandidate, type NextActionGate, type NextActionVerb } from "@/lib/ai-isa/followup-arbiter"
// The recurrence floor is the ONE first-party privacy floor (the same number QUESTION_TOPIC_FLOOR.minDistinctAskers is derived
// from). It is read from its home — importing the question feeder for it put three modules on every page that reaches this chooser.
import { FIRST_PARTY_MIN_CONTACTS, FIRST_PARTY_WINDOW_DAYS } from "@/lib/content-intel/topic-intake"
import type { QuestionClass } from "@/lib/portal/question-answer-decision"

export type ArtifactSituationKind = "client_question" | "competing_offers" | "lead_magnet_topic" | "terms_changed" | "local_market_evidence" | "anniversary" | "prospect_followup"
/** Wave 159 (lane QD): written_guide / calculator / consultation / direct_mail_letter are the prospect funnel's options (the video is
 *  `educational_video`, the person `agent_task`, nothing `no_touch` — the existing ids, never a second spelling). */
export type ArtifactChoiceId = "educational_video" | "plain_answer" | "agent_task" | "no_touch" | "written_guide" | "calculator" | "consultation" | "direct_mail_letter"

/** What a platform prospect SAID they need (lib/platform/growth-funnel.ts prospectStatedNeeds) — first-person statements only. */
export const PROSPECT_NEEDS = Object.freeze(["talk_to_person", "cost", "see_it_working", "how_it_works"] as const)
export type ProspectNeed = (typeof PROSPECT_NEEDS)[number]
/** The event this touch answers: the first touch, a quiet spell after one, a reply, or an email that could not be delivered. */
export type ProspectTouchTrigger = "first_touch" | "quiet" | "replied" | "delivery_failed"

/** An APPROVED product video the platform may send: a working https play link (and a thumbnail when one exists). */
export interface ProspectVideoAsset {
  table: string
  id: string
  playUrl: string
  thumbnailUrl: string | null
  format: "video_reel" | "avatar_video"
  /** Who it was approved for — only `platform_prospect` (the platform's own self-marketing audience) is sent to a prospect. */
  audience: string
  /** The asset's own approval: only `approved` is sent. */
  compliance: "approved" | "pending" | "flagged"
}

export interface ProspectArtifactContext {
  trigger: ProspectTouchTrigger
  /** prospectStatedNeeds — empty = they have not said. */
  statedNeeds: readonly ProspectNeed[]
  /**
   * The ONE channel rule's answers (platform-marketing-loop.ts platformOutreachChannel): may we email; may a letter be PROPOSED now;
   * and would one be, were the email unusable (the alternate after a delivery failure).
   */
  permission: { email: boolean; letter: boolean; letterIfEmailFails: boolean; reason: string }
  /** Approved platform assets — null = none on file (the option is refused with that reason, never stood in for). */
  assets: { calculator: { url: string } | null; video: ProspectVideoAsset | null; consultation: { url: string } | null }
  /** What already went to them and how it ended (details.touch_history; the ladder's legacy intro reads as the guide). */
  history: ReadonlyArray<{ artifact: ArtifactChoiceId; outcome: "sent" | "replied" | "delivery_failed" }>
}

/** The prospect options in words — what a person reads (never an id). */
export const PROSPECT_ARTIFACT_LABEL: Readonly<Record<ArtifactChoiceId, string>> = Object.freeze({
  written_guide: "the written guide", calculator: "the pricing page (our published plans and prices)", educational_video: "the product video", consultation: "an offer of a 15-minute consultation",
  direct_mail_letter: "a proposed letter (platform staff approve it; nothing is printed automatically)", agent_task: "a person on the platform team", no_touch: "no touch", plain_answer: "a plain answer",
})

export interface ArtifactSituation {
  kind: ArtifactSituationKind
  /** client_question: THE classifier's verdict (classifyPortalQuestion). */
  question?: QuestionClass | null
  /** Distinct askers of this theme inside the topic window (readQuestionLoopMetrics.repeatAskersByTheme); null = unknown. */
  distinctAskers?: number | null
  /** An APPROVED, finished video for this topic / change already exists — delivered, never a second one made. */
  approvedVideo?: { table: string; id: string } | null
  /** The facts an artifact may state, each with its source and as-of date (null = not dated → not verified). */
  sourceFacts: ReadonlyArray<{ fact: string; source: string; asOf: string | null }>
  recipient: { type: "contact" | "lead" | "audience" | "prospect"; videoOptOut: boolean; playableVia: ArbiterChannel[]; writtenVia: ArbiterChannel[] }
  /** Who could produce a video: the agent's recorded avatar + voice (null = unread), or a drawn / Remotion treatment. */
  producer: { avatarReady: boolean | null; renderReady: boolean }
  agentAssigned: boolean
  /** prospect_followup only (wave 159, lane QD). */
  prospect?: ProspectArtifactContext | null
}

export interface ArtifactChoice {
  kind: ArtifactSituationKind
  chosen: ArtifactChoiceId | "delegated"
  verb: NextActionVerb
  /** The artifacts the choice produces (a lead magnet = reel + guide). Empty for a task / no touch. */
  artifacts: ArbiterFormat[]
  candidates: NextActionCandidate[]
  gates: NextActionGate[]
  refused: Array<{ id: string; why: string[] }>
  why: string
  /** Always: the channel, consent, approval, budget and recipient status are decided by the delivery rail, not here. */
  delivery: "separately_governed"
  /** prospect_followup: every option weighed, in the order the prospect's stated needs put them, each with its verdict. */
  weighed?: Array<{ id: ArtifactChoiceId; eligible: boolean; why: string[] }>
  /** prospect_followup: the alternate follow-on — decided with the touch, recorded with it, taken on that event. */
  followOn?: { afterReply: { chosen: ArtifactChoiceId; why: string }; afterDeliveryFailure: { chosen: ArtifactChoiceId; why: string } }
  /** prospect_followup: what the chosen variant carries — its format, a working link (and thumbnail), its audience and compliance. */
  variant?: { format: ArbiterFormat | null; link: string | null; thumbnailUrl: string | null; audience: string; compliance: string }
}

const PREFERENCE: Readonly<Record<Exclude<ArtifactSituationKind, "anniversary" | "prospect_followup">, readonly ArtifactChoiceId[]>> = Object.freeze({
  client_question: ["educational_video", "plain_answer", "agent_task", "no_touch"],
  competing_offers: ["educational_video", "agent_task", "no_touch"],
  lead_magnet_topic: ["educational_video", "plain_answer", "no_touch"],
  terms_changed: ["educational_video", "plain_answer", "agent_task", "no_touch"],
  local_market_evidence: ["educational_video", "plain_answer", "no_touch"],
})

/**
 * Wave 159 (lane QD): the prospect order — what they SAID leads (their first-named need first); with nothing said, the guide then the
 * consultation offer (the old sequence). The proposed letter, a person and nothing always close the list.
 */
const PROSPECT_PREFERENCE: Readonly<Record<ProspectNeed | "unstated", readonly ArtifactChoiceId[]>> = Object.freeze({
  talk_to_person: ["consultation", "written_guide", "educational_video", "calculator"],
  cost: ["calculator", "written_guide", "consultation", "educational_video"],
  see_it_working: ["educational_video", "consultation", "written_guide", "calculator"],
  how_it_works: ["written_guide", "educational_video", "consultation", "calculator"],
  unstated: ["written_guide", "consultation", "educational_video", "calculator"],
})
const PROSPECT_CLOSERS: readonly ArtifactChoiceId[] = ["direct_mail_letter", "agent_task", "no_touch"]
const PROSPECT_AUTOMATED: readonly ArtifactChoiceId[] = ["written_guide", "calculator", "educational_video", "consultation", "direct_mail_letter"]
const httpsUrl = (u: string | null | undefined): boolean => typeof u === "string" && /^https:\/\/[^\s/]+\.[^\s]+$/.test(u.trim())

function prospectOrder(p: ProspectArtifactContext): ArtifactChoiceId[] {
  const lists = [...p.statedNeeds.filter((n) => (PROSPECT_NEEDS as readonly string[]).includes(n)).map((n) => PROSPECT_PREFERENCE[n]), PROSPECT_PREFERENCE.unstated, PROSPECT_CLOSERS]
  // Interleave by rank so the FIRST-named need leads and every other stated need's favourite comes before anyone's second choice.
  const out: ArtifactChoiceId[] = []
  for (let rank = 0; rank < 4; rank++) for (const l of lists.slice(0, -2)) if (l[rank] && !out.includes(l[rank])) out.push(l[rank])
  for (const l of lists) for (const id of l) if (!out.includes(id)) out.push(id)
  return out
}

/** The prospect menu and its gates, in the arbiter's own vocabulary (screened below by the same screenNextActionCandidates). */
function prospectMenu(p: ProspectArtifactContext): { candidates: NextActionCandidate[]; gates: NextActionGate[] } {
  const email: ArbiterChannel[] = ["email"]
  const v = p.assets.video
  const videoProblems = !v ? ["no approved product video is on file"] : [
    ...(httpsUrl(v.playUrl) ? [] : ["its play link is not a working https address"]),
    ...(v.thumbnailUrl === null || httpsUrl(v.thumbnailUrl) ? [] : ["its thumbnail is not a working https address"]),
    ...(v.compliance === "approved" ? [] : [`it is ${v.compliance}, not approved`]),
    ...(v.audience === "platform_prospect" ? [] : ["it was not approved for prospective customers"]),
  ]
  const calc = p.assets.calculator
  const calcOk = !!calc && httpsUrl(calc.url)
  const written = (why: string): NextActionCandidate["artifact"] => ({ format: "written_message", ref: null, readiness: "composed_at_send", playableVia: [], why })
  const candidates: NextActionCandidate[] = [
    { id: "written_guide", verb: "send", channels: email, artifact: written("the platform's own introduction, in plain words — what the AI team does"), manager: "campaign_orchestrator", supporting: [], externalDeliveries: 1, why: ["they asked how it works, or have not said what they need"] },
    { id: "calculator", verb: "send", channels: email, artifact: written("a link to the published pricing page — they see the plans for themselves; no figure is stated for them"), manager: "campaign_orchestrator", supporting: [], externalDeliveries: 1, why: ["they asked what it costs"] },
    { id: "educational_video", verb: "send", channels: email,
      artifact: { format: v?.format ?? "video_reel", ref: v ? { table: v.table, id: v.id } : null, readiness: videoProblems.length === 0 ? "approved_ready" : "unapproved", playableVia: p.permission.email ? email : [], why: videoProblems.length === 0 ? "the approved product video, linked (it plays in their browser)" : `no sendable video: ${videoProblems.join("; ")}` },
      manager: "asset_manager", supporting: ["campaign_orchestrator"], externalDeliveries: 1, why: ["they asked to see it working"] },
    { id: "consultation", verb: "send", channels: email, artifact: written("an offer of a 15-minute live look with a person, at a time they choose"), manager: "campaign_orchestrator", supporting: ["data_steward"], externalDeliveries: 1, why: ["they asked for a person, or a live look is the next step"] },
    { id: "direct_mail_letter", verb: "draft", channels: ["direct_mail"], artifact: { format: "printed_letter", ref: null, readiness: "creation_request", playableVia: [], why: "a letter PROPOSED for platform staff to approve — never printed, mailed or paid for here" }, manager: "campaign_orchestrator", supporting: ["data_steward"], externalDeliveries: 0, why: ["no email can reach them and the channel rule allows a letter"] },
    { id: "agent_task", verb: "notify_agent", channels: ["human_task"], artifact: null, manager: "data_steward", supporting: [], externalDeliveries: 0, why: ["a person on the platform team should take this"] },
    { id: "no_touch", verb: "no_action", channels: [], artifact: null, manager: "campaign_orchestrator", supporting: [], externalDeliveries: 0, why: ["nothing worth sending"] },
  ]
  const g: NextActionGate[] = []
  g.push({ gate: "consent", ok: p.permission.email, why: p.permission.email ? p.permission.reason : `no permission to email: ${p.permission.reason}`, channel: "email" })
  g.push({ gate: "consent", ok: p.permission.letter, why: p.permission.letter ? "the channel rule allows a letter to be proposed" : "a letter is only proposed for a first introduction, to a lawfully sourced business address, when email cannot be used", channel: "direct_mail" })
  const emailFailed = p.trigger === "delivery_failed" || p.history.some((h) => h.outcome === "delivery_failed")
  if (emailFailed) g.push({ gate: "channel_available", ok: false, why: "the last email to this address could not be delivered — email is not tried again", channel: "email" })
  if (p.trigger === "replied") for (const id of PROSPECT_AUTOMATED) g.push({ gate: "conversation_owner", ok: false, why: "they wrote back — a person answers; no automated touch", candidate: id })
  for (const id of PROSPECT_AUTOMATED) if (p.history.some((h) => h.artifact === id)) g.push({ gate: "artifact", ok: false, why: "already sent to them — the same artifact is never sent twice", candidate: id })
  g.push({ gate: "artifact", ok: calcOk, why: calcOk ? "the published pricing page, at its own https address" : calc ? "the pricing page's address is not a working https link" : "no published pricing page or cost calculator is on file — a cost figure is never invented in its place", candidate: "calculator" })
  g.push({ gate: "artifact", ok: videoProblems.length === 0, why: videoProblems.length === 0 ? "an approved product video with a working play link" : `no sendable video: ${videoProblems.join("; ")} — nothing stands in for it`, candidate: "educational_video" })
  g.push({ gate: "conversation_owner", ok: true, why: "platform staff own a prospect who needs a person", candidate: "agent_task" })
  return { candidates, gates: g }
}

/** PURE. Which artifact this situation warrants — a video, a plain answer, the agent, or nothing. */
export function chooseSituationArtifact(s: ArtifactSituation): ArtifactChoice {
  if (s.kind === "anniversary") {
    return { kind: s.kind, chosen: "delegated", verb: "no_action", artifacts: [], candidates: [], gates: [], refused: [], delivery: "separately_governed", why: "the anniversary is decided by arbitrateLifetimeTouch (lib/sphere/lifetime-touch-arbitration.ts): a short message, a personal video, an agent task or no touch" }
  }
  if (s.kind === "prospect_followup") {
    // Fail closed: a prospect touch with no context (permission, history, assets) is not guessed — a person decides.
    const p: ProspectArtifactContext = s.prospect ?? { trigger: "first_touch", statedNeeds: [], permission: { email: false, letter: false, letterIfEmailFails: false, reason: "the prospect's context was not provided" }, assets: { calculator: null, video: null, consultation: null }, history: [] }
    const { candidates, gates } = prospectMenu(p)
    const { eligible, refused } = screenNextActionCandidates(candidates, gates)
    const order = prospectOrder(p)
    const pick = order.map((id) => eligible.find((c) => c.id === id)).find(Boolean) ?? candidates.find((c) => c.id === "no_touch")!
    const id = pick.id as ArtifactChoiceId
    const weighed = order.map((o) => ({ id: o, eligible: eligible.some((c) => c.id === o), why: refused.find((r) => r.id === o)?.why ?? [] }))
    const passedOver = weighed.slice(0, weighed.findIndex((w) => w.id === id)).filter((w) => !w.eligible && w.id !== "no_touch")
    const need = p.statedNeeds.length ? `they said: ${p.statedNeeds.map((n) => n.replace(/_/g, " ")).join(", ")}` : "they have not said what they need"
    const why = `prospect follow-up (${p.trigger.replace(/_/g, " ")}): ${PROSPECT_ARTIFACT_LABEL[id]} — ${need}${passedOver.length ? `; passed over ${passedOver.map((w) => `${PROSPECT_ARTIFACT_LABEL[w.id]} (${w.why.map((x) => x.replace(/^[a-z_]+: /, "")).join("; ")})`).join(", ")}` : ""}`
    const v = p.assets.video
    const variant = {
      format: pick.artifact?.format ?? null,
      link: id === "calculator" ? p.assets.calculator?.url ?? null : id === "educational_video" ? v?.playUrl ?? null : id === "consultation" ? p.assets.consultation?.url ?? null : null,
      thumbnailUrl: id === "educational_video" ? v?.thumbnailUrl ?? null : null,
      audience: "platform_prospect",
      compliance: id === "educational_video" ? `the video's own approval (${v?.compliance ?? "none"})` : pick.externalDeliveries > 0 ? "composed at the one send door: content safety and the marketing footer are checked there" : "no external delivery",
    }
    const artifacts: ArbiterFormat[] = pick.artifact ? [pick.artifact.format] : []
    const choice: ArtifactChoice = { kind: s.kind, chosen: id, verb: pick.verb, artifacts, candidates, gates, refused, why, delivery: "separately_governed", weighed, variant }
    // The alternate follow-on, decided NOW with the same chooser: after a reply (a person answers) and after this email bounces.
    if (p.trigger !== "replied" && p.trigger !== "delivery_failed") {
      const sentNow = PROSPECT_AUTOMATED.includes(id) ? [{ artifact: id, outcome: "sent" as const }] : []
      const next = (trigger: ProspectTouchTrigger, permission: ProspectArtifactContext["permission"]) =>
        chooseSituationArtifact({ ...s, prospect: { ...p, trigger, permission, history: [...p.history, ...sentNow] } })
      const afterReply = next("replied", p.permission)
      const afterFail = next("delivery_failed", { email: false, letter: p.permission.letterIfEmailFails, letterIfEmailFails: p.permission.letterIfEmailFails, reason: "the email could not be delivered" })
      choice.followOn = { afterReply: { chosen: afterReply.chosen as ArtifactChoiceId, why: afterReply.why }, afterDeliveryFailure: { chosen: afterFail.chosen as ArtifactChoiceId, why: afterFail.why } }
    }
    return choice
  }
  const verified = s.sourceFacts.filter((f) => f.source.trim() && f.asOf)
  const readyVideo = !!s.approvedVideo
  const draftOnly = s.kind === "competing_offers" || (s.kind === "terms_changed" && !readyVideo)
  const videoFormat: ArbiterFormat = s.producer.avatarReady === true ? "avatar_video" : "video_reel"
  const candidates: NextActionCandidate[] = [
    { id: "educational_video", verb: readyVideo ? "send" : draftOnly ? "draft" : "create", channels: s.recipient.playableVia,
      artifact: { format: videoFormat, ref: s.approvedVideo ?? null, readiness: readyVideo ? "approved_ready" : "creation_request", playableVia: s.recipient.playableVia, why: readyVideo ? "an approved, finished video on this already exists" : draftOnly ? "a draft for the agent's review — it is not sent until a person approves it" : "the Asset Manager commissions it through the one Director rail; delivered only on its own verified-ready evidence" },
      manager: "asset_manager", supporting: ["campaign_orchestrator"], externalDeliveries: readyVideo ? 1 : 0, why: ["a short video explains this better than words alone"] },
    { id: "plain_answer", verb: "send", channels: s.recipient.writtenVia, artifact: { format: "written_message", ref: null, readiness: "composed_at_send", playableVia: [], why: "a clear written answer, now" }, manager: s.kind === "client_question" ? "ai_isa" : "campaign_orchestrator", supporting: [], externalDeliveries: 1, why: ["the plain answer serves this faster"] },
    { id: "agent_task", verb: "notify_agent", channels: ["human_task"], artifact: null, manager: s.kind === "client_question" || s.kind === "competing_offers" || s.kind === "terms_changed" ? "ai_isa" : "campaign_orchestrator", supporting: [], externalDeliveries: 0, why: ["a person should handle this"] },
    { id: "no_touch", verb: "no_action", channels: [], artifact: null, manager: "campaign_orchestrator", supporting: [], externalDeliveries: 0, why: ["nothing worth sending"] },
  ]
  const g: NextActionGate[] = []
  const video = (gate: NextActionGate["gate"], ok: boolean | null, why: string) => g.push({ gate, candidate: "educational_video", ok, why })
  const plain = (gate: NextActionGate["gate"], ok: boolean | null, why: string) => g.push({ gate, candidate: "plain_answer", ok, why })
  // Common video gates — consent, a channel that can play it, a producer that can make it.
  if (s.recipient.type !== "audience") video("consent", !s.recipient.videoOptOut, s.recipient.videoOptOut ? "they opted out of video" : "no video opt-out on file")
  video("channel_available", s.recipient.playableVia.length > 0, s.recipient.playableVia.length ? `playable on ${s.recipient.playableVia.join(", ")}` : "no channel can play a video to them")
  video("artifact", readyVideo || s.producer.renderReady || s.producer.avatarReady === true ? true : s.producer.avatarReady === null ? null : false, readyVideo ? "an approved video exists" : s.producer.renderReady || s.producer.avatarReady ? "a producer can make it" : "no producer can make it (no recorded avatar, no render treatment)")
  plain("channel_available", s.recipient.writtenVia.length > 0, s.recipient.writtenVia.length ? `writable on ${s.recipient.writtenVia.join(", ")}` : "no lawful written channel")
  g.push({ gate: "conversation_owner", candidate: "agent_task", ok: s.agentAssigned, why: s.agentAssigned ? "an agent owns the relationship" : "no agent is assigned" })

  if (s.kind === "client_question") {
    const q = s.question
    if (!q) { video("identity", null, "the question was not classified"); plain("identity", null, "the question was not classified") }
    else if (q.guard) video("sensitivity", false, `a guarded question (${q.guard}) is answered in words by the guard — never a video`)
    else if (q.kind === "legal_financial_judgment" || q.kind === "human_preference") {
      const why = q.kind === "legal_financial_judgment" ? "they ask what they SHOULD do (legal / financial judgment) — the agent answers; no AI advice" : "they asked for a person"
      video("sensitivity", false, why); plain("sensitivity", false, why)
    } else if (q.kind !== "general_education") video("artifact", false, `a ${q.kind.replace(/_/g, " ")} question is answered in words — a video would only delay the fact they asked for`)
    else if (!readyVideo) {
      const floor = FIRST_PARTY_MIN_CONTACTS
      video("artifact", s.distinctAskers == null ? null : s.distinctAskers >= floor, s.distinctAskers == null ? "how often this is asked is unknown" : s.distinctAskers >= floor ? `asked by ${s.distinctAskers} people in ${FIRST_PARTY_WINDOW_DAYS} days (floor ${floor}) — one video serves every asker` : `asked by ${s.distinctAskers} (floor ${floor}) — a clear written answer serves one asker; a video is made once the question recurs`)
    }
  } else if (s.kind === "competing_offers") {
    video("review", s.agentAssigned, s.agentAssigned ? "a draft for the agent's review — no offer term is stated and no legal advice is given; the offers themselves govern" : "no agent to review an option explainer — nothing is drafted")
  } else if (s.kind === "terms_changed") {
    if (!readyVideo) video("review", false, "no approved video for the changed terms — the portal card states the change in words now; the signed documents govern")
    plain("review", true, "the card says the signed documents govern")
  } else if (s.kind === "local_market_evidence") {
    video("identity", verified.length > 0, verified.length ? `${verified.length} verified fact(s) with a source and an as-of date` : "no verified market fact (a source and an as-of date) — nothing is narrated")
    plain("identity", verified.length > 0, verified.length ? "verified facts on record" : "no verified market fact")
  } else if (s.kind === "lead_magnet_topic") {
    video("identity", s.sourceFacts.length > 0, s.sourceFacts.length ? "the approved topic text is the reel's and the guide's source" : "no approved source text — nothing is made")
  }

  const { eligible, refused } = screenNextActionCandidates(candidates, g)
  const order = PREFERENCE[s.kind as keyof typeof PREFERENCE]
  const pick = order.map((id) => eligible.find((c) => c.id === id)).find(Boolean) ?? candidates.find((c) => c.id === "no_touch")!
  const id = pick.id as ArtifactChoiceId
  const artifacts: ArbiterFormat[] = id === "educational_video" ? (s.kind === "lead_magnet_topic" ? [videoFormat, "written_message"] : [videoFormat]) : id === "plain_answer" ? ["written_message"] : []
  const lead = refused.find((r) => r.id === "educational_video")
  const why = id === "educational_video" ? `${s.kind.replace(/_/g, " ")}: ${pick.artifact?.why ?? "a video"}${s.kind === "lead_magnet_topic" ? " — a 30–60 second reel plus the longer evergreen guide" : ""}` : `${s.kind.replace(/_/g, " ")}: ${id.replace(/_/g, " ")}${lead ? ` — no video: ${lead.why.join("; ")}` : ""}`
  return { kind: s.kind, chosen: id, verb: pick.verb, artifacts, candidates, gates: g, refused, why, delivery: "separately_governed" }
}
