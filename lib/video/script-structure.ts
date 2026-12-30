/**
 * lib/video/script-structure.ts
 *
 * Pure, deterministic helpers for AI video-script generation. Extracted from the
 * "use server" action app/actions/video/generate-script.ts so they can be unit-tested
 * without an LLM call, a DB, or any session context.
 *
 * A "use server" file may only export async functions, so these constants/pure
 * functions live here and are imported by the action.
 */

/** Canonical video types the script generator supports. */
export type VideoScriptType =
  | "property_tour"
  | "market_update"
  | "agent_intro"
  | "listing_presentation"
  | "buyer_education"
  | "seller_update"
  | "testimonial"
  | "tips"
  | "custom"

/** Delivery tones the script generator supports. */
export type VideoScriptTone = "professional" | "friendly" | "luxury" | "educational"

/** Input shape for the generateVideoScript server action. */
export interface GenerateVideoScriptParams {
  brokerageId: string
  agentId: string
  userId: string
  /** What the video is about — free-text brief from the user */
  description: string
  /** Canonical video type */
  videoType: VideoScriptType
  /** Delivery tone */
  tone: VideoScriptTone
  /** Target duration in seconds — controls word-count target */
  targetDurationSeconds?: number
  /** Optional listing context pre-fill */
  listingContext?: {
    address: string
    city: string
    state: string
    listPrice: number
    bedrooms?: number
    bathrooms?: number
    sqft?: number
    features?: string[]
  }
  /** Optional brand voice tone from ai_identity_profiles */
  brandVoiceTone?: string
  saveToLibrary?: boolean
}

/** Result shape returned by the generateVideoScript server action. */
export interface GenerateVideoScriptResult {
  success: boolean
  script?: string
  wordCount?: number
  estimatedDurationSeconds?: number
  savedScriptId?: string
  error?: string
  complianceBlocked?: boolean
  /** Advisory compliance notes from post-generation check — not a hard block */
  complianceWarnings?: string[]
}

/** Average speaking pace used to convert between duration and word count. */
export const WORDS_PER_MINUTE = 150

/** Tone → system-prompt directive. */
export const TONE_INSTRUCTIONS: Record<VideoScriptTone, string> = {
  professional: "Use a polished, authoritative tone. Speak with confidence and expertise. Avoid slang.",
  friendly:
    "Use a warm, conversational tone. Speak as if talking to a friend. Be approachable and genuine.",
  luxury:
    "Use elevated, aspirational language. Evoke exclusivity and lifestyle. Focus on the experience, not just facts.",
  educational:
    "Use a clear, informative tone. Explain concepts simply. Use structure (numbered points where helpful).",
}

/**
 * Map a video type to the synthetic broadcast contact_type. This determines the
 * audience/journey context the compliance gate evaluates the script against.
 * Seller-facing content → "seller"; everything else defaults to "buyer".
 */
export function videoTypeToContactType(videoType: VideoScriptType): "buyer" | "seller" {
  switch (videoType) {
    case "seller_update":
    case "listing_presentation":
      return "seller"
    default:
      return "buyer"
  }
}

/**
 * Target word count for a given spoken duration, at WORDS_PER_MINUTE pace.
 * 150 words ≈ 60 seconds (2.5 words/second).
 */
export function targetWordCount(durationSeconds: number): number {
  return Math.round((durationSeconds / 60) * WORDS_PER_MINUTE)
}

/**
 * Estimate spoken duration (seconds) for a written word count, at WORDS_PER_MINUTE pace.
 * Inverse of targetWordCount.
 */
export function estimateDurationSeconds(wordCount: number): number {
  return Math.round((wordCount / WORDS_PER_MINUTE) * 60)
}

// ═══════════════════════════════════════════════════════════════════════════
// CAPPING A SCRIPT TO THE COMPOSITION THAT WILL SPEAK IT
// ═══════════════════════════════════════════════════════════════════════════
//
// THE DEFECT THIS CLOSES. There are TWO narration keys in a render's
// input_props and only one of them is protected:
//
//   · `voiceover_url` (snake) is muxed by ffmpeg AFTER the render, and m313's
//     tpad HOLDS THE FINAL FRAME for any overrun — the sentence finishes.
//     (lib/remotion/voiceover-mixer.ts paddingSecondsFor.)
//   · `voiceoverUrl` (camel) is an <Audio> INSIDE the composition, baked into a
//     FIXED durationInFrames. Nothing pads it. THE OVERRUN IS CUT — the agent
//     is silenced mid-word in a video already sent to a client.
//
// The distinction is deliberate (lib/remotion/composition-cache.ts:55 separates
// them), so the fix cannot be "pad the camel key too". It is to size the SCRIPT
// to the composition BEFORE it is written and to refuse to let an overrun pass
// unseen — which is what these three functions do.
//
// They live HERE, beside WORDS_PER_MINUTE / targetWordCount, rather than in a
// new module: a second words-per-minute constant or a second duration
// computation is the §6 defect. The composition half of the arithmetic is
// lib/remotion/composition-geometry.ts compositionSeconds().

/**
 * Fraction of a composition's runtime left UNCLAIMED by the script.
 *
 * WHY THERE IS ANY. WORDS_PER_MINUTE is an AVERAGE, not a bound. A script sized
 * to exactly 150 wpm overruns whenever the read is faster than average, which
 * for an energetic listing promo is most of the time; ElevenLabs also brackets
 * a clip with a little lead-in and tail silence, and both land inside the same
 * fixed frame count. At 0.20 the script may claim 80% of the runtime, so the
 * narration still fits at up to 150 / 0.8 = 187.5 wpm — a read 25% faster than
 * average. Slower reads simply end early against the composition's outro, which
 * is the harmless direction.
 */
export const NARRATION_HEADROOM = 0.20

/** What one composition's geometry permits a narration script to be. */
export interface NarrationBudget {
  compositionId: string
  /** duration_frames / fps — the composition's real runtime. */
  compositionSeconds: number
  /** Seconds the script may claim, after headroom. */
  budgetSeconds: number
  /** Word ceiling at WORDS_PER_MINUTE over budgetSeconds. */
  maxWords: number
  /** The headroom fraction this budget was derived with. */
  headroom: number
  /**
   * PURPOSE FLOOR (wave 78, lib/video/duration-model.ts purposeBudgetFor).
   * Present only on a purpose-derived budget: the fewest words the video's
   * purpose needs to be worth watching, and the count the writer should aim
   * for. narrationLengthDirective speaks them when present; a whole-runtime
   * budget from narrationBudget() carries neither and reads exactly as before.
   */
  minWords?: number
  idealWords?: number
  purpose?: string
}

/**
 * The word budget a composition's geometry allows.
 *
 * DERIVED, never a literal: pass the composition's real seconds
 * (compositionSeconds of its geometry) and the ceiling moves when the geometry
 * moves. A composition with no runtime (a still card, or an unregistered id
 * resolving to 0) yields maxWords 0 — the caller must treat that as "this
 * composition cannot carry narration", not as "no limit".
 */
export function narrationBudget(
  compositionId: string,
  compositionSeconds: number,
  headroom: number = NARRATION_HEADROOM,
): NarrationBudget {
  const secs = Number.isFinite(compositionSeconds) && compositionSeconds > 0 ? compositionSeconds : 0
  const h = Number.isFinite(headroom) && headroom >= 0 && headroom < 1 ? headroom : NARRATION_HEADROOM
  const budgetSeconds = Number((secs * (1 - h)).toFixed(3))
  return {
    compositionId,
    compositionSeconds: secs,
    budgetSeconds,
    maxWords: targetWordCount(budgetSeconds),
    headroom: h,
  }
}

/**
 * Split spoken text into words. One spelling for the whole video lane (§6) —
 * lib/video/caption-plan.ts's private splitWords now calls this.
 */
export function spokenWords(text: string | null | undefined): string[] {
  return (text ?? "").trim().split(/\s+/).filter(Boolean)
}

/** What happened when a generated script met its composition's budget. */
export interface NarrationFit {
  /** The script as it should actually be spoken. */
  script: string
  wordCount: number
  /** Spoken seconds of `script` at WORDS_PER_MINUTE. */
  estimatedSeconds: number
  /** The model's draft exceeded maxWords. True whenever anything was dropped. */
  overran: boolean
  /** Words dropped from the draft. 0 when it fit as written. */
  droppedWords: number
  /**
   * The trim could not get under budget — the FIRST sentence alone is longer
   * than the composition. The clean cut is kept anyway (an empty narration is
   * worse than a long one, and the mux is the same either way), but the caller
   * must surface this rather than treat it as a pass.
   */
  stillOverBudget: boolean
  /** Quotable one-liner for the log. Empty string when the draft fit. */
  note: string
}

/**
 * Split a script into sentences, keeping terminal punctuation with its sentence.
 *
 * EXPORTED, and the export is load-bearing rather than convenience (§6). This is
 * the boundary `fitNarrationToBudget` cuts on, so anything that reasons about
 * what SURVIVES a trim must agree with it exactly — a second splitter would
 * inspect different sentences than the trim actually produced and could clear a
 * script whose qualifier the trim then dropped. `lib/video/anniversary-script.ts`
 * (`unqualifiedFinancialSentences`) is the caller that needs that agreement: it
 * checks that every spoken dollar figure carries its "estimate, not an
 * appraisal" qualifier IN THE SAME SENTENCE, which is only a meaningful
 * statement if "sentence" means the same thing to both functions.
 */
export function spokenSentences(script: string | null | undefined): string[] {
  const flat = (script ?? "").trim().replace(/\s+/g, " ")
  if (!flat) return []
  return flat.split(/(?<=[.!?]["'”’)\]]?)\s+/).filter((s) => s.trim().length > 0)
}

/**
 * Hold a generated script to its composition's budget.
 *
 * THE OVERRUN POLICY IS **TRIM TO A SENTENCE BOUNDARY**, and the reasoning is
 * that the two alternatives are both worse here:
 *
 *   · REGENERATE ONCE costs a second paid model call and guarantees nothing —
 *     the model already ignored an explicit word ceiling, and the two producers
 *     that draft through runWithComplianceRedraft would then owe the compliance
 *     gate a second pass on the re-draft. An unbounded retry loop to enforce a
 *     bound is the wrong shape.
 *   · REFUSE throws away a compliance-cleared script over a length the code can
 *     fix deterministically, and turns "slightly long" into no narration at all
 *     — against the standing "voice on every video" rule.
 *
 * Trimming at a SENTENCE boundary (never mid-word, never mid-clause) is the one
 * option that is free, deterministic, and keeps the result compliance-safe: a
 * prefix of cleared sentences carries no claim the gate did not already clear.
 * What it costs is the closing CTA when the draft runs long, which is a real
 * content loss — so it is REPORTED, never silent. That is the whole point: the
 * defect being fixed is not that scripts are long, it is that nothing ever
 * looked.
 */
export function fitNarrationToBudget(
  script: string | null | undefined,
  budget: NarrationBudget,
): NarrationFit {
  const draftWords = spokenWords(script)
  const draftCount = draftWords.length

  const fitted = (text: string, dropped: number, stillOver: boolean, note: string): NarrationFit => {
    const words = spokenWords(text)
    return {
      script: text,
      wordCount: words.length,
      estimatedSeconds: estimateDurationSeconds(words.length),
      overran: dropped > 0 || stillOver,
      droppedWords: dropped,
      stillOverBudget: stillOver,
      note,
    }
  }

  if (draftCount === 0) return fitted("", 0, false, "")

  // A composition with no runtime cannot carry narration at all. Say so; do not
  // silently treat "no budget" as "no limit".
  if (budget.maxWords <= 0) {
    return fitted("", draftCount, true,
      `${budget.compositionId} has no runtime to narrate (${budget.compositionSeconds}s): `
      + `dropped all ${draftCount} words rather than baking a track nothing can play.`)
  }

  if (draftCount <= budget.maxWords) return fitted((script ?? "").trim(), 0, false, "")

  const sentences = spokenSentences(script ?? "")
  const kept: string[] = []
  let keptWords = 0
  for (const s of sentences) {
    const n = spokenWords(s).length
    if (keptWords + n > budget.maxWords) break
    kept.push(s)
    keptWords += n
  }

  if (kept.length === 0) {
    // Not one whole sentence fits. Keep the first — a clean sentence that runs
    // long is still better than an empty track — and flag it hard.
    const first = sentences[0] ?? (script ?? "").trim()
    const firstWords = spokenWords(first).length
    return fitted(first, draftCount - firstWords, true,
      `${budget.compositionId}: the first sentence alone is ${firstWords} words `
      + `(~${estimateDurationSeconds(firstWords)}s) against a ${budget.maxWords}-word / `
      + `${budget.budgetSeconds}s budget on a ${budget.compositionSeconds}s composition — `
      + `it WILL be cut off. The composition is too short for this narration.`)
  }

  const text = kept.join(" ")
  return fitted(text, draftCount - keptWords, false,
    `${budget.compositionId}: script came back ${draftCount} words `
    + `(~${estimateDurationSeconds(draftCount)}s) against a ${budget.maxWords}-word / `
    + `${budget.budgetSeconds}s budget on a ${budget.compositionSeconds}s composition; `
    + `trimmed to ${keptWords} words at a sentence boundary (${draftCount - keptWords} dropped).`)
}

/**
 * How many seconds a MEASURED avatar-track duration ran past the
 * pre-synthesis narration budget — the reader for
 * `ai_video_projects.video_metadata.narration_budget_seconds`
 * (lib/video/intro-video-reactor.ts).
 *
 * WHY THIS EXISTS. `fitNarrationToBudget` trims the SCRIPT to a word-count
 * ceiling at WORDS_PER_MINUTE=150 — one English speaking-rate ESTIMATE,
 * applied identically to a script this reactor may have just written in
 * Spanish, French, or any other language (draftScript's languageLine, wave
 * 52). AgentTalkingHeadReel's BODY window is a hard
 * `<Video trimBefore={0} trimAfter={BODY}>` crop with no TPAD — unlike the
 * separate voiceover_url (snake) lane, nothing extends this composition when
 * the avatar track runs long, so an estimate that undershoots for a
 * particular language's cadence is a SILENT mid-sentence crop. This turns the
 * silence into a measurement once D-ID reports the render's own actual
 * duration (poll-did-videos `data.duration`), so it moves — §2, "a count
 * that moves is the finding" — instead of vanishing.
 *
 * PURE. `toleranceSeconds` absorbs D-ID's own lead-in/tail silence and
 * rounding — the same reasoning NARRATION_HEADROOM already gives the
 * pre-synthesis budget, applied here to the post-render comparison.
 * Null/non-finite inputs (no budget recorded, or a project this reactor never
 * touched) return 0 — "not measurable" is not "overran".
 */
export function avatarDurationOverrunSeconds(
  actualSeconds: number | null | undefined,
  budgetSeconds: number | null | undefined,
  toleranceSeconds = 1,
): number {
  if (typeof actualSeconds !== "number" || !Number.isFinite(actualSeconds)) return 0
  if (typeof budgetSeconds !== "number" || !Number.isFinite(budgetSeconds)) return 0
  const over = actualSeconds - budgetSeconds - toleranceSeconds
  return over > 0 ? Number(over.toFixed(1)) : 0
}

/**
 * The UNDERRUN twin of `avatarDurationOverrunSeconds` (wave 55 — owner ruling:
 * "the video product needs to look and appear real... the person viewing the
 * video must not think it was made with ai"). `avatarDurationOverrunSeconds`
 * measures D-ID rendering LONGER than the narration budget assumed; nothing
 * measured the opposite case, which NARRATION_HEADROOM (20% by design, see
 * above) makes the COMMON one — a script that fits comfortably under budget
 * leaves the composition's avatar window unclaimed. AgentTalkingHeadReel's
 * `<Video trimBefore={0} trimAfter={BODY}>` has no tpad on that lane (only
 * the separate voiceover_url/snake mux does): a `<Video>` played past its own
 * source duration holds the LAST rendered frame — a visibly frozen face —
 * for every remaining frame in the window, which is exactly the "looks like
 * a fake AI creation" tell the ruling names.
 *
 * PURE. Returns the frame at which the avatar visual should start fading OUT
 * so playback never sits on a frozen last frame; null when no fade is needed
 * (the source fills or exceeds the window, or the actual duration is not
 * known — a caller with no measurement renders EXACTLY as before, additive/
 * opt-in). See lib/video/realism-profile.ts (re-exported there as the one
 * realism front door) for the Remotion-side wiring.
 */
export function avatarFadeOutFrame(
  actualDurationSeconds: number | null | undefined,
  windowFrames: number,
  fps: number,
  fadeFrames = 12,
): number | null {
  if (typeof actualDurationSeconds !== "number" || !Number.isFinite(actualDurationSeconds) || actualDurationSeconds <= 0) return null
  if (!Number.isFinite(windowFrames) || windowFrames <= 0 || !Number.isFinite(fps) || fps <= 0) return null
  const actualFrames = Math.round(actualDurationSeconds * fps)
  if (actualFrames >= windowFrames) return null
  return Math.max(0, actualFrames - Math.max(0, fadeFrames))
}

// ═══════════════════════════════════════════════════════════════════════════
// THE READER FOR `stillOverBudget` (§1 — build the missing half)
// ═══════════════════════════════════════════════════════════════════════════
//
// `fitNarrationToBudget` has reported `stillOverBudget` since it was written and
// scripts/remotion-setup-guard.ts asserts the flag is set — but NO producer in
// lib/** or app/** ever read it. Three of them (`draftAndClearScript` in
// render-just-listed, `draft()` in render-newsletter-video, and
// `generateSectionNarration`) logged `fit.note` with console.warn and shipped
// the script anyway. A warn is not a reader: for the camel-key producers the
// narration is an <Audio> INSIDE a fixed durationInFrames, so that sentence IS
// cut mid-word in a video already sent to a client.
//
// WHY ONE HELPER AND NOT THREE COPIES (§6). The policy — re-draft ONCE, then
// fall back to authored copy, then refuse — is one rule about one failure, and
// three inline copies is the drift this repo keeps paying for. It is shaped
// deliberately like lib/kernel/compliance-redraft.ts runWithComplianceRedraft:
// caller-supplied callbacks, ONE retry, the caller keeps its own prompt. That
// is also why this is not a second retry LOOP — the compliance loop retries on
// what a script SAYS, this retries on how LONG it is, and each producer nests
// this inside its compliance draft so a re-drafted script is still gated.
//
// PURE in the sense this module means it: it performs no I/O of its own, makes
// no model call, and touches no database. It sequences what the caller hands it.

/** One drafting attempt. `attempt` is 0 for the first draft, 1 for the redraft. */
export type NarrationDraftFn = (args: {
  attempt: number
  /** The previous attempt's fit — null on the first. Feed its note back to the model. */
  previous: NarrationFit | null
}) => Promise<NarrationFit>

/** How a narration finally came to be, and everything worth recording about it. */
export interface NarrationBudgetOutcome {
  /** The script to speak. EMPTY when `outcome` is "refused" — nothing may be baked. */
  script: string
  /** The fit that produced `script`. */
  fit: NarrationFit
  /**
   * · fit           — the first draft fitted as written.
   * · trimmed       — the first draft overran and was cut at a sentence boundary.
   * · redrafted     — the first draft's own first sentence overran; the redraft fits.
   * · deterministic — both drafts overran; authored copy is being spoken instead.
   * · refused       — nothing fits this composition. The caller MUST refuse.
   */
  outcome: "fit" | "trimmed" | "redrafted" | "deterministic" | "refused"
  /** Model drafts actually paid for (1 or 2). */
  attempts: number
  /**
   * Every note, in order, INCLUDING the ones fitNarrationToBudget produced.
   * Quote these into whatever the lane records — the defect being closed is that
   * this event was only ever warned to a log nobody reads.
   */
  notes: string[]
}

/**
 * Draft → fit → (re-draft once) → fall back to authored copy → refuse.
 *
 * WHY REDRAFT ONCE AND NOT NEVER. fitNarrationToBudget's own header argues
 * against regenerating, and it is right about the case it is arguing about: a
 * draft that runs LONG is trimmed at a sentence boundary for free, and paying
 * for a second model call to fix that would be waste. `stillOverBudget` is the
 * other case entirely — the trim could not get under budget because the FIRST
 * SENTENCE alone is longer than the composition, so there is no clean cut to
 * make and the trim's own output is the thing that gets truncated. One retry,
 * fed the measurement, is the cheapest thing that can actually change the answer.
 *
 * WHY THE FALLBACK IS DETERMINISTIC COPY AND NOT A SECOND RETRY. An unbounded
 * loop to enforce a bound is the wrong shape (same reasoning as the trim
 * policy). Authored copy is short by construction, carries no claim a gate has
 * not seen, and is available with no network — so it is the honest last thing to
 * speak before refusing outright.
 *
 * WHY REFUSING IS A REAL OUTCOME. `budget.maxWords <= 0` means the composition
 * has no runtime at all (a still, or an id that is not registered). NOTHING fits
 * that, authored copy included, and baking a track nothing can play is worse
 * than a failed render that says why.
 */
export async function fitNarrationWithOneRedraft(args: {
  budget: NarrationBudget
  /** Prefix for the notes, e.g. "[render-just-listed] just_sold". */
  label: string
  draft: NarrationDraftFn
  /** The authored, model-free script for this subject. Optional — absent means refuse instead. */
  deterministic?: () => string | null | undefined
}): Promise<NarrationBudgetOutcome> {
  const notes: string[] = []
  const record = (f: NarrationFit) => { if (f.note) notes.push(`${args.label} — ${f.note}`) }

  const first = await args.draft({ attempt: 0, previous: null })
  record(first)
  if (!first.stillOverBudget) {
    return { script: first.script, fit: first, outcome: first.overran ? "trimmed" : "fit", attempts: 1, notes }
  }

  notes.push(
    `${args.label} — the draft's FIRST SENTENCE alone overruns ${args.budget.compositionId}, so there is no `
    + `sentence boundary to trim at and the track would be cut mid-word. Re-drafting ONCE against the same budget.`,
  )
  const second = await args.draft({ attempt: 1, previous: first })
  record(second)
  if (!second.stillOverBudget) {
    return { script: second.script, fit: second, outcome: "redrafted", attempts: 2, notes }
  }

  const authored = (args.deterministic?.() ?? "").trim()
  if (authored) {
    const fitted = fitNarrationToBudget(authored, args.budget)
    record(fitted)
    if (!fitted.stillOverBudget && fitted.script) {
      notes.push(
        `${args.label} — the re-draft ALSO overran; speaking the DETERMINISTIC script `
        + `(${fitted.wordCount}w / ~${fitted.estimatedSeconds}s) instead of baking a sentence the composition cuts.`,
      )
      return { script: fitted.script, fit: fitted, outcome: "deterministic", attempts: 2, notes }
    }
  }

  notes.push(
    `${args.label} — REFUSED: neither draft nor the deterministic script fits `
    + `${args.budget.compositionId} (${args.budget.maxWords}-word / ${args.budget.budgetSeconds}s budget on a `
    + `${args.budget.compositionSeconds}s composition). Nothing was baked; only a geometry change fixes this.`,
  )
  return { script: "", fit: second, outcome: "refused", attempts: 2, notes }
}

/**
 * The line a re-draft prompt adds so the model knows WHY it is being asked
 * again. ONE spelling (§6) — all three producers say it the same way, and the
 * measurement in it is the one fitNarrationToBudget actually made.
 */
export function narrationOverrunRedraftDirective(previous: NarrationFit | null, budget: NarrationBudget): string {
  if (!previous) return ""
  return `\nYOUR PREVIOUS DRAFT DID NOT FIT. Its first sentence alone ran `
    + `${spokenWords(spokenSentences(previous.script)[0] ?? previous.script).length} words `
    + `against a ${budget.maxWords}-word budget, so it cannot be trimmed — it would be cut off mid-word. `
    + `Write SHORT sentences. No sentence may exceed ${Math.max(4, Math.floor(budget.maxWords / 2))} words.\n`
}

/**
 * The sentence a prompt uses to ask for a script that fits. ONE spelling, so
 * every producer asks in the same words and a reader can tell at a glance that
 * the number came from the geometry rather than from someone's guess.
 */
/**
 * A model token budget sized to the word budget.
 *
 * Not a second cap — the WORD budget is the cap, and fitNarrationToBudget
 * enforces it. This just stops a producer paying for (and waiting on) three
 * times the text it is going to throw away. Deliberately LOOSE: ~3 tokens per
 * word plus a fixed 32, because a token cut lands mid-sentence and the trim then
 * discards that whole partial sentence — a tight token budget would silently
 * shorten the script below its real budget.
 */
export function narrationMaxTokens(budget: NarrationBudget): number {
  return Math.max(64, Math.ceil(budget.maxWords * 3) + 32)
}

export function narrationLengthDirective(budget: NarrationBudget): string {
  const ceiling = `Hard length limit: AT MOST ${budget.maxWords} words total `
    + `(this is spoken over a ${budget.compositionSeconds}-second video — anything longer is cut off). `
    + `Finish your final sentence within that budget.`
  // THE FLOOR (wave 78 — owner: "the video needs to be long enough to achieve
  // the reason for making the video"). A purpose-derived budget carries the
  // fewest words its purpose needs; a script under it is extended by the
  // WRITER, here, never by silence in the composition (lib/video/
  // duration-model.ts planCompositionDuration never pads a body past its
  // narration). A budget with no floor reads byte-for-byte as before.
  if (typeof budget.minWords === "number" && budget.minWords > 0) {
    const purpose = budget.purpose ? `This is a ${budget.purpose.replace(/_/g, " ")} video and it` : "This video"
    return `${ceiling} ${purpose} needs AT LEAST ${budget.minWords} words to do its job — aim for about `
      + `${budget.idealWords ?? budget.minWords} words. Do not pad with filler; add the specific fact or next step the viewer came for.`
  }
  return ceiling
}

// ═══════════════════════════════════════════════════════════════════════════
// SHORT-FORM STRUCTURE — HOOK ≤ 2 s, ONE VALUE, ONE ASK (wave 87, lane 87D)
// ═══════════════════════════════════════════════════════════════════════════
//
// OWNER (2026-09-28): "all scripts/avatar use/video creation at an advanced
// level." The writers already carry the compliance blocks, the quality charter
// (lib/ai/script-standards.ts) and the spoken-realism directive
// (lib/video/realism-profile.ts); none of them carried the SHAPE a short-form
// video is judged on in its first two seconds. Research (Exa, 2026):
//   · dunphy.typito.com 2026-07 — "Hook (0-2s). The first frame is doing 80%
//     of the work"; one clear CTA in the last 3-5 s, text on screen for all 5;
//   · reel-e.ai 2026-03 — "the majority of skip decisions happen before the
//     2-second mark";
//   · velisto.ai 2026-09 — hook 0-3 s, a one-line promise, 3-5 beats, one CTA;
//     ~35 spoken words per 15 s (150 wpm); write the screen text separately;
//   · procontentai.com 2026-04 — value: ONE idea, three items max; the CTA is
//     one specific next step (never "link in bio").
// One number, derived from the ONE words-per-minute constant above — never a
// second pace table.

/** The spoken hook must land inside this many seconds (owner: "hook ≤2s"). */
export const SHORT_FORM_HOOK_MAX_SECONDS = 2

/** Words a speaker says inside the hook window at WORDS_PER_MINUTE (5 at 150 wpm). */
export function hookWordBudget(seconds: number = SHORT_FORM_HOOK_MAX_SECONDS): number {
  return Math.max(1, Math.floor((seconds / 60) * WORDS_PER_MINUTE))
}

/** Words an ON-SCREEN hook may carry and still be read inside the hook window. */
export const ON_SCREEN_HOOK_MAX_WORDS = 6

/** Words per on-screen beat (the bullet the screen shows while the voice explains). */
export const ON_SCREEN_BEAT_MAX_WORDS = 6

/**
 * The CTA cue set — a closing line that asks for ONE next step. Lower-case
 * stems matched on word boundaries; a question also counts (a soft ask:
 * "want the checklist?").
 */
const CTA_CUES = [
  "call", "text", "message", "reach out", "book", "schedule", "comment", "dm", "send",
  "ask", "reply", "tap", "visit", "save this", "let's talk", "let me know", "grab",
  "download", "join", "rsvp", "stop by", "email",
]

function firstClause(sentence: string): string {
  // The HOOK is the first beat a listener hears, which ends at the first strong
  // pause — a sentence end, or a dash / colon / semicolon inside it.
  const cut = sentence.split(/\s[—–-]\s|[:;]/)[0] ?? sentence
  return cut.trim()
}

export interface ScriptStructureAssessment {
  /** The first spoken beat (first clause of the first sentence). */
  hook: string
  hookWords: number
  hookSeconds: number
  hookWithinBudget: boolean
  /** Sentences between the hook sentence and the closing ask. */
  valueBeats: number
  /** The closing sentence asks for one next step. */
  ctaPresent: boolean
  cta: string | null
  /** ADVISORY lines — a human-approved script is never rewritten by this. */
  warnings: string[]
}

/**
 * PURE. Read a script's short-form shape — hook ≤ SHORT_FORM_HOOK_MAX_SECONDS,
 * one to five value beats, one closing ask. Advisory by construction (§5:
 * warnings pass through); the writers put the same rule in the PROMPT
 * (shortFormStructureDirective) so this is the backstop, not the gate.
 */
export function assessScriptStructure(script: string | null | undefined): ScriptStructureAssessment {
  const sentences = spokenSentences(script)
  const hook = sentences.length > 0 ? firstClause(sentences[0]) : ""
  const hookWords = spokenWords(hook).length
  const hookSeconds = Number(((hookWords / WORDS_PER_MINUTE) * 60).toFixed(2))
  const hookWithinBudget = hookWords > 0 && hookWords <= hookWordBudget()
  const last = sentences.length > 1 ? sentences[sentences.length - 1] : null
  const lastLower = (last ?? "").toLowerCase()
  const ctaPresent = !!last && (lastLower.trim().endsWith("?")
    || CTA_CUES.some((c) => new RegExp(`(^|[^a-z'])${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(lastLower)))
  const valueBeats = Math.max(0, sentences.length - 1 - (ctaPresent ? 1 : 0))
  const warnings: string[] = []
  if (hookWords === 0) warnings.push("structure: the script is empty — no hook")
  else if (!hookWithinBudget) warnings.push(`structure: the spoken hook is ${hookWords} words (~${hookSeconds}s) — lead with a line of ${hookWordBudget()} words or fewer so it lands inside ${SHORT_FORM_HOOK_MAX_SECONDS}s`)
  if (valueBeats === 0 && sentences.length > 0) warnings.push("structure: no value beat between the hook and the close")
  if (valueBeats > 5) warnings.push(`structure: ${valueBeats} value beats — short-form holds one idea in three to five beats`)
  if (!ctaPresent && sentences.length > 1) warnings.push("structure: the close asks for nothing — end on ONE specific next step")
  return { hook, hookWords, hookSeconds, hookWithinBudget, valueBeats, ctaPresent, cta: ctaPresent ? last : null, warnings }
}

/**
 * The structure directive every short-form WRITER carries in its prompt
 * (compliance-first's twin: the shape is asked for, then checked). The
 * persona names who the ask is for, never who the viewer "is" (Fair Housing:
 * speak to the situation, not a group).
 */
export function shortFormStructureDirective(args: { durationSeconds: number; persona?: "buyer" | "seller" | null }): string {
  const hookWords = hookWordBudget()
  const ask = args.persona === "seller"
    ? "a no-pressure next step for a homeowner (a quick call about their plans, a no-obligation walkthrough)"
    : args.persona === "buyer"
      ? "a no-pressure next step for someone shopping for a home (a question they can send, a list of matching homes)"
      : "one specific, no-pressure next step"
  return [
    `SHORT-FORM STRUCTURE (${args.durationSeconds}-second video):`,
    `1. HOOK — the first spoken line is ${hookWords} words or fewer so it lands inside ${SHORT_FORM_HOOK_MAX_SECONDS} seconds: the viewer's situation, a specific fact, or a question. Never a greeting or self-introduction.`,
    "2. VALUE — one idea in three short beats, one sentence each; specifics over adjectives; no numbers you were not given.",
    `3. CLOSE — the last sentence asks for ${ask}. One ask only; never "link in bio", never urgency or guarantees.`,
  ].join("\n")
}

/**
 * PURE. The excerpt a script CARD shows in the video library (wave 159 round QZ, lane FQ6). The card printed the first 150
 * characters plus "..." — and a script that opens by restating its title showed the title twice and only then its hook, so
 * every card read alike. The excerpt now starts at the script's own opening: a first sentence that only restates the title
 * is skipped (compared on letters and digits; sentences are the one splitter, spokenSentences, above). It is cut at a word
 * boundary and carries "…" only when something was cut.
 */
export function scriptCardExcerpt(title: string | null | undefined, script: string | null | undefined, maxChars = 150): string {
  const norm = (t: string | null | undefined) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const sentences = spokenSentences(script)
  const t = norm(title)
  const body = (sentences.length > 1 && t && norm(sentences[0]) === t ? sentences.slice(1) : sentences).join(" ")
  if (body.length <= maxChars) return body
  const cut = body.slice(0, maxChars)
  const space = cut.lastIndexOf(" ")
  return `${(space > maxChars * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.—–-]+$/, "")}…`
}

/** What the screen shows for a script: a short on-screen hook, a title, three beats. */
export interface OnScreenCopy { script: string; title: string; hook: string; bullets: string[] }

function clipWords(text: string, max: number): string {
  const words = spokenWords(text.replace(/[.!?]+$/, ""))
  return words.length <= max ? words.join(" ") : `${words.slice(0, max).join(" ")}…`
}

/**
 * PURE. The on-screen copy for a script a HUMAN already approved — cut VERBATIM
 * from its own sentences (a model-authored overlay would put words on screen
 * nobody approved). Hook = the first clause clipped to ON_SCREEN_HOOK_MAX_WORDS;
 * beats = the value sentences, each clipped to ON_SCREEN_BEAT_MAX_WORDS (at most
 * three); title = the library title, else the hook.
 */
export function onScreenCopyFromScript(script: string, title: string | null | undefined): OnScreenCopy {
  const flat = (script ?? "").trim()
  const shape = assessScriptStructure(flat)
  const sentences = spokenSentences(flat)
  const hook = clipWords(shape.hook || sentences[0] || "", ON_SCREEN_HOOK_MAX_WORDS)
  const valueSentences = sentences.slice(1, shape.ctaPresent ? -1 : undefined)
  const beats = (valueSentences.length > 0 ? valueSentences : sentences.slice(1)).slice(0, 3)
    .map((s) => clipWords(s, ON_SCREEN_BEAT_MAX_WORDS)).filter(Boolean)
  const t = (title ?? "").trim()
  return { script: flat, title: t ? clipWords(t, 8) : hook, hook, bullets: beats.length > 0 ? beats : [hook] }
}

// ═══════════════════════════════════════════════════════════════════════════
// THE HOOK STING — how long the brand + hook headline ride OVER the first
// spoken words of a hook-first film (wave 87, lane 87D2 — owner: "hook first").
// ═══════════════════════════════════════════════════════════════════════════
//
// A hook-first composition (lib/video/duration-model.ts COMPOSITION_DURATION_RULES
// `hookFirst`, read by compositionKeepsBrandIntro)
// has no cover card: the presenter speaks from frame 0 and the brand sting sits
// over the hook. The sting must last exactly as long as the HOOK is being said
// — too short and the headline flashes, too long and it covers the value beat
// — so its length is DERIVED FROM THE REAL MEDIA (86B/86E rule), in order:
//   1. word-timed caption cues (the TTS alignment) — the frame the hook's last
//      word ends;
//   2. the measured avatar clip — the hook's share of the words × the clip's
//      measured seconds;
//   3. only then the avatar pace estimate.
// Clamped to [HOOK_STING_MIN_SECONDS, HOOK_STING_MAX_SECONDS] and never past
// the body. PURE.

export const HOOK_STING_MIN_SECONDS = 1.2
export const HOOK_STING_MAX_SECONDS = 3

export function hookStingFrames(args: {
  script: string | null | undefined
  cues?: ReadonlyArray<{ fromFrame: number; durationFrames: number; words?: ReadonlyArray<{ fromFrame: number }> ; text: string }> | null
  avatarDurationSeconds?: number | null
  bodyFrames: number
  fps: number
  /** The host's pace, from lib/video/duration-model.ts hostWordsPerMinute (the estimate rung only). */
  wordsPerMinute: number
}): { frames: number; source: "cues" | "measured_clip" | "estimate" } {
  const fps = args.fps > 0 ? args.fps : 30
  const clamp = (f: number) => Math.max(1, Math.min(Math.max(1, args.bodyFrames), Math.round(Math.min(HOOK_STING_MAX_SECONDS * fps, Math.max(HOOK_STING_MIN_SECONDS * fps, f)))))
  const shape = assessScriptStructure(args.script)
  const hookWords = Math.max(1, shape.hookWords)
  const cues = (args.cues ?? []).filter((c) => Number.isFinite(c.fromFrame) && Number.isFinite(c.durationFrames))
  if (cues.length > 0) {
    let seen = 0
    for (const c of cues) {
      const n = spokenWords(c.text).length
      if (seen + n >= hookWords) return { frames: clamp(c.fromFrame + c.durationFrames), source: "cues" }
      seen += n
    }
  }
  const total = spokenWords(args.script).length
  const measured = Number(args.avatarDurationSeconds)
  if (total > 0 && Number.isFinite(measured) && measured > 0) {
    return { frames: clamp((hookWords / total) * measured * fps), source: "measured_clip" }
  }
  // The host pace is the caller's (duration-model hostWordsPerMinute — one number, §6).
  return { frames: clamp((hookWords / Math.max(1, args.wordsPerMinute)) * 60 * fps), source: "estimate" }
}

// ─────────────────────────────────────────────────────────────────────────────
// § VIDEO AD BEAT SHEET — Hook → Hold → Proof → Ask (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────
//
// The owner asked for professional video posts and ads — the format and the
// quality bar of a produced local-interest spot, never its name, people,
// footage or look. That bar is a BEAT SHEET, and it lives here, inside the one
// script-structure module, because it is the same short-form shape above with
// two things added: several hooks per creative (so the platform can tell which
// one stops people) and a PROOF beat whose every claim carries where it came
// from. The spoken hook still obeys SHORT_FORM_HOOK_MAX_SECONDS; the hook BEAT
// is the first VIDEO_AD_HOOK_WINDOW_SECONDS, where the on-screen hook holds.
//
// THE PROOF RULE. A figure carries its source and its date; a result names
// the record it came from; a person's words name the person and their recorded
// on-camera release; a listing fact names the listing. A beat sheet that
// cannot say where its proof came from is HELD, not softened — the product
// never invents a statistic, a testimonial or a result (CLAUDE.md §5).
//
// PURE. No I/O. Fair Housing is judged by the writer's caller
// (lib/video/video-director.ts planVideoAd → detectFairHousingRedFlags), which
// escalates a hard finding to a person; this module never imports the
// compliance stack, because Remotion bundles it (caption-plan imports it).

/** The four beats, in order. */
export const VIDEO_AD_BEATS = ["hook", "hold", "proof", "ask"] as const
export type VideoAdBeat = (typeof VIDEO_AD_BEATS)[number]

/** The hook BEAT — what the screen holds before the viewer decides to stay. */
export const VIDEO_AD_HOOK_WINDOW_SECONDS = 3

/** Alternative hooks every creative carries, so the winner is measured, not guessed. */
export const VIDEO_AD_MIN_HOOKS = 3

export const VIDEO_AD_FORMATS = [
  "local_voices", "client_testimonial", "market_update", "listing_tour", "myth_or_tip", "neighborhood_spotlight", "just_sold",
] as const
export type VideoAdFormat = (typeof VIDEO_AD_FORMATS)[number]

/** Where a proof beat's claim comes from. */
export type VideoAdProofKind = "sourced_figure" | "recorded_result" | "own_words" | "listing_record"
/** Who appears on camera. A third party needs a recorded on-camera release before ANY render or post. */
export type VideoAdOnCamera = "none" | "agent" | "third_party"

export interface VideoAdFormatSpec {
  format: VideoAdFormat
  /** What a person reads. */
  label: string
  /** The director's situation (lib/video/video-director.ts SituationKind) this format is commissioned as. */
  situation: string
  /** The registered composition the master renders through — one composition, every placement. */
  compositionId: string
  onCamera: VideoAdOnCamera
  proofKinds: readonly VideoAdProofKind[]
  durationSeconds: 15 | 30
  /** The writer's brief, beat by beat. */
  beats: Record<VideoAdBeat, string>
}

export const VIDEO_AD_FORMAT_SPECS: Record<VideoAdFormat, VideoAdFormatSpec> = {
  local_voices: {
    format: "local_voices", label: "Local voices interview", situation: "testimonial", compositionId: "TestimonialReel",
    onCamera: "third_party", proofKinds: ["own_words"], durationSeconds: 30,
    beats: {
      hook: "A real local's most surprising line about the place, shown before anyone is introduced.",
      hold: "The question they were asked, in plain words, so the viewer knows what they are about to hear.",
      proof: "Their own recorded words — named, released on camera, never re-written or voiced by anyone else.",
      ask: "One no-pressure next step about the area (a guide, a question to send).",
    },
  },
  client_testimonial: {
    format: "client_testimonial", label: "Client testimonial", situation: "testimonial", compositionId: "TestimonialReel",
    onCamera: "third_party", proofKinds: ["own_words"], durationSeconds: 30,
    beats: {
      hook: "The client's own strongest sentence, first.",
      hold: "What they were trying to do (sell, buy, move) — the situation, never who they are.",
      proof: "Their recorded words, named, with their on-camera release on record.",
      ask: "One next step for someone in the same situation.",
    },
  },
  market_update: {
    format: "market_update", label: "Market update", situation: "market_update", compositionId: "MarketUpdateReel",
    onCamera: "agent", proofKinds: ["sourced_figure"], durationSeconds: 30,
    beats: {
      hook: "The one number that changed, as a question or a plain fact.",
      hold: "Why that number matters to someone deciding this season.",
      proof: "The figure with its source and its date, on screen.",
      ask: "One next step (ask for the full report, a quick call about their plans).",
    },
  },
  listing_tour: {
    // JustListedReelSquare, not PhotoWalkthroughReel: the walkthrough's 3 s end card is longer than the 2 s brand outro an ad
    // allows (lib/video/media-variant-contract.ts planPlacementSet refuses it); the square listing reel's bookends are 2 s each.
    format: "listing_tour", label: "Listing tour", situation: "new_listing", compositionId: "JustListedReelSquare",
    onCamera: "none", proofKinds: ["listing_record"], durationSeconds: 30,
    beats: {
      hook: "The home's single most specific feature, before the address.",
      hold: "Three rooms, one detail each — the property, never who should live there.",
      proof: "The facts from the listing record (price, beds, baths, square feet) and nothing beyond it.",
      ask: "Book a showing or ask a question.",
    },
  },
  myth_or_tip: {
    format: "myth_or_tip", label: "Myth or tip explainer", situation: "explainer", compositionId: "AgentTalkingHeadReel",
    onCamera: "agent", proofKinds: ["sourced_figure"], durationSeconds: 30,
    beats: {
      hook: "The myth stated plainly, or the mistake named.",
      hold: "What actually happens, in one or two sentences.",
      proof: "The rule or figure with where it comes from and its date.",
      ask: "One question the viewer can send.",
    },
  },
  neighborhood_spotlight: {
    format: "neighborhood_spotlight", label: "Neighborhood spotlight", situation: "neighborhood", compositionId: "NeighborhoodSpotlightReel",
    onCamera: "none", proofKinds: ["sourced_figure"], durationSeconds: 30,
    beats: {
      hook: "A specific place or fact about the area, never a claim about who lives there.",
      hold: "Two or three places worth knowing — parks, transit, the market.",
      proof: "A sourced figure about the housing (median price, days on market) with its source and date.",
      ask: "Ask for the area guide or the homes available now.",
    },
  },
  just_sold: {
    format: "just_sold", label: "Just sold proof", situation: "just_sold", compositionId: "JustSoldReelSquare",
    onCamera: "none", proofKinds: ["recorded_result"], durationSeconds: 15,
    beats: {
      hook: "The result in one line (sold, how it went) — only what the closed record shows.",
      hold: "The home in two or three photos.",
      proof: "The recorded result (the closed transaction it came from).",
      ask: "One next step for a homeowner thinking about their plans.",
    },
  },
}

export function isVideoAdFormat(raw: unknown): raw is VideoAdFormat {
  return typeof raw === "string" && (VIDEO_AD_FORMATS as readonly string[]).includes(raw)
}

export interface VideoAdProof {
  kind: VideoAdProofKind
  /** What the screen / voice says. */
  text: string
  /** A sourced figure: who published it ("county recorder", "the MLS"). */
  source?: string | null
  /** A sourced figure: the date the figure is as of (ISO date). */
  asOf?: string | null
  /** A recorded result or a listing fact: the record id it came from. */
  recordId?: string | null
  /** A person's own words: their recorded on-camera release (lib/video/video-staging.ts verifyOnCameraReleases). */
  releaseId?: string | null
  speakerName?: string | null
}

export interface VideoAdBeatSheetInput {
  format: VideoAdFormat
  durationSeconds?: number
  hooks: string[]
  hold: string
  proof: VideoAdProof
  ask: string
}

export interface VideoAdBeatSlot { beat: VideoAdBeat; fromSeconds: number; toSeconds: number; text: string }

export interface VideoAdBeatSheet {
  format: VideoAdFormat
  durationSeconds: number
  /** The distinct hooks, in the order given. */
  hooks: string[]
  beats: VideoAdBeatSlot[]
  /** HARD reasons this sheet may not be produced (missing provenance, fewer than three hooks, urgency in the ask). */
  held: string[]
  /** ADVISORY — passed through, never a hold (CLAUDE.md §5). */
  warnings: string[]
  ready: boolean
}

/** The beat windows for a runtime: the hook beat is fixed; the rest split the remainder. PURE. */
function videoAdBeatWindows(durationSeconds: number): Record<VideoAdBeat, { from: number; to: number }> {
  const total = Math.max(VIDEO_AD_HOOK_WINDOW_SECONDS + 3, Math.round(durationSeconds))
  const rest = total - VIDEO_AD_HOOK_WINDOW_SECONDS
  const holdTo = VIDEO_AD_HOOK_WINDOW_SECONDS + Math.round(rest * 0.35)
  const proofTo = VIDEO_AD_HOOK_WINDOW_SECONDS + Math.round(rest * 0.8)
  return {
    hook: { from: 0, to: VIDEO_AD_HOOK_WINDOW_SECONDS },
    hold: { from: VIDEO_AD_HOOK_WINDOW_SECONDS, to: holdTo },
    proof: { from: holdTo, to: proofTo },
    ask: { from: proofTo, to: total },
  }
}

const normHook = (h: string) => h.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()

/**
 * Numbers that read as a CLAIM: a money amount, a percentage, or any figure of
 * 10 or more ("3 things buyers miss" counts items; "$412,000" and "12%" claim).
 */
function claimNumbers(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\$\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]?|\d[\d,]*(?:\.\d+)?\s?%|\b\d[\d,]*(?:\.\d+)?\b/g)) {
    const raw = m[0]
    const n = Number(raw.replace(/[^\d.]/g, ""))
    if (raw.includes("$") || raw.includes("%") || (Number.isFinite(n) && n >= 10)) out.push(raw.replace(/\s+/g, ""))
  }
  return out
}
const digitsOf = (s: string) => s.replace(/[^\d.]/g, "")

/** Urgency, scarcity and guarantees — never in an ask (no fake scarcity; a guarantee is a regulated promise). */
const PRESSURE_ASK = /\b(act now|hurry|last chance|only \d+ (left|spots?)|limited time|don'?t miss|before it'?s gone|guarantee[ds]?|risk[- ]free)\b/i
/** A superlative nobody substantiated. */
const UNSUBSTANTIATED_SUPERLATIVE = /(#\s?1\b|\bnumber one\b|\bbest agent\b|\btop[- ]rated\b|\beveryone (wants|is)\b|\bthe best in\b)/i

/**
 * PURE. Judge a video ad's beat sheet: ≥ VIDEO_AD_MIN_HOOKS different hooks,
 * a proof whose provenance is on record for its kind, no claim-number the proof
 * does not carry, one restrained ask. HARD findings hold the sheet; structure
 * advice passes through as warnings.
 */
export function assessVideoAdBeatSheet(input: VideoAdBeatSheetInput): VideoAdBeatSheet {
  const spec = VIDEO_AD_FORMAT_SPECS[input.format]
  const durationSeconds = Math.round(input.durationSeconds ?? spec?.durationSeconds ?? 30)
  const held: string[] = []
  const warnings: string[] = []
  if (!spec) {
    return { format: input.format, durationSeconds, hooks: [], beats: [], held: [`"${String(input.format)}" is not a video ad format`], warnings, ready: false }
  }

  // HOOKS — distinct after normalisation; each short enough to land in the hook beat.
  const seen = new Set<string>()
  const hooks: string[] = []
  for (const h of input.hooks ?? []) {
    const t = (h ?? "").trim()
    const k = normHook(t)
    if (!k || seen.has(k)) continue
    seen.add(k)
    hooks.push(t)
  }
  if (hooks.length < VIDEO_AD_MIN_HOOKS) held.push(`a video ad carries at least ${VIDEO_AD_MIN_HOOKS} different hooks so the one that stops people can be measured — this one has ${hooks.length}`)
  const hookBudget = hookWordBudget(VIDEO_AD_HOOK_WINDOW_SECONDS)
  for (const h of hooks) {
    const n = spokenWords(h).length
    if (n > hookBudget) warnings.push(`structure: the hook "${h}" is ${n} words — ${hookBudget} or fewer lands inside the first ${VIDEO_AD_HOOK_WINDOW_SECONDS} seconds`)
  }

  // PROOF — provenance by kind, and the kind must belong to the format.
  const proof = input.proof ?? ({ kind: "sourced_figure", text: "" } as VideoAdProof)
  if (!spec.proofKinds.includes(proof.kind)) held.push(`a ${spec.label.toLowerCase()} proves itself with ${spec.proofKinds.map((k) => k.replace(/_/g, " ")).join(" or ")}, not ${proof.kind.replace(/_/g, " ")}`)
  if (!proof.text?.trim()) held.push("the proof beat is empty — a video ad proves what its hook says")
  if (proof.kind === "sourced_figure") {
    if (claimNumbers(proof.text ?? "").length === 0 && !/\d/.test(proof.text ?? "")) held.push("a sourced-figure proof shows a figure — there is no number in it")
    if (!proof.source?.trim()) held.push("the figure on screen has no source — say who published it")
    if (!proof.asOf?.trim() || Number.isNaN(Date.parse(proof.asOf))) held.push("the figure on screen has no as-of date — a figure without its date is not shown")
  }
  if (proof.kind === "recorded_result" && !proof.recordId?.trim()) held.push("a result is shown only from the closed record it came from — no record is named, so this result would be invented")
  if (proof.kind === "listing_record" && !proof.recordId?.trim()) held.push("listing facts come from the listing record — no listing is named")
  if (proof.kind === "own_words") {
    if (!proof.speakerName?.trim()) held.push("a real person's words name the person who said them")
    if (!proof.releaseId?.trim()) held.push("a real person on camera needs their recorded on-camera release before anything is rendered or posted — no release is on this sheet")
  }

  // NO INVENTED STATISTIC — a claim-number anywhere must be one the proof carries.
  const proofDigits = new Set(claimNumbers(proof.text ?? "").map(digitsOf))
  for (const [beat, text] of [["hook", hooks.join(" | ")], ["hold", input.hold ?? ""], ["ask", input.ask ?? ""]] as const) {
    for (const n of claimNumbers(text)) {
      if (!proofDigits.has(digitsOf(n))) held.push(`the ${beat} says "${n}", which the proof does not carry — a number that is not sourced is not shown`)
    }
  }
  for (const [beat, text] of [["hook", hooks.join(" | ")], ["hold", input.hold ?? ""], ["proof", proof.text ?? ""], ["ask", input.ask ?? ""]] as const) {
    const m = UNSUBSTANTIATED_SUPERLATIVE.exec(text)
    if (m) held.push(`the ${beat} claims "${m[0]}" — a superlative needs a record behind it, and none is on this sheet`)
  }

  // ASK — one, restrained.
  const ask = (input.ask ?? "").trim()
  if (!ask) held.push("the ask is empty — end on one specific next step")
  else {
    const p = PRESSURE_ASK.exec(ask)
    if (p) held.push(`the ask uses "${p[0]}" — no urgency, scarcity or guarantees; one calm next step`)
    if (spokenSentences(ask).length > 1) warnings.push("structure: the ask is more than one sentence — one ask only")
    const shape = assessScriptStructure(`${hooks[0] ?? "Hook."} ${input.hold ?? ""} ${ask}`)
    if (!shape.ctaPresent) warnings.push("structure: the ask does not ask for anything — name the one next step")
  }
  if (!(input.hold ?? "").trim()) warnings.push("structure: the hold beat is empty — say why the hook matters before the proof")

  const w = videoAdBeatWindows(durationSeconds)
  const beats: VideoAdBeatSlot[] = [
    { beat: "hook", fromSeconds: w.hook.from, toSeconds: w.hook.to, text: hooks[0] ?? "" },
    { beat: "hold", fromSeconds: w.hold.from, toSeconds: w.hold.to, text: (input.hold ?? "").trim() },
    { beat: "proof", fromSeconds: w.proof.from, toSeconds: w.proof.to, text: (proof.text ?? "").trim() },
    { beat: "ask", fromSeconds: w.ask.from, toSeconds: w.ask.to, text: ask },
  ]
  return { format: input.format, durationSeconds, hooks, beats, held, warnings, ready: held.length === 0 }
}

/**
 * The writer's prompt block for a video ad — COMPLIANCE FIRST: the Fair Housing
 * rule is in the writing instruction, not only in the scan afterwards
 * (CLAUDE.md §5). The writer returns several hooks and a proof it can source.
 */
export function videoAdWritingDirective(args: { format: VideoAdFormat; durationSeconds?: number }): string {
  const spec = VIDEO_AD_FORMAT_SPECS[args.format]
  const seconds = Math.round(args.durationSeconds ?? spec.durationSeconds)
  return [
    `VIDEO AD BEAT SHEET — ${spec.label} (${seconds} seconds):`,
    "FAIR HOUSING FIRST: describe the property, the market and the place — never the people who live there or who \"should\" buy; no wording about race, color, religion, sex, disability, familial status, national origin or any group; no schools-as-demographics, no \"safe\" or \"exclusive\" neighborhood language.",
    `1. HOOK (first ${VIDEO_AD_HOOK_WINDOW_SECONDS} seconds) — write ${VIDEO_AD_MIN_HOOKS} DIFFERENT hooks of ${hookWordBudget(VIDEO_AD_HOOK_WINDOW_SECONDS)} words or fewer, each from a different angle (a question, a specific fact, a myth). ${spec.beats.hook}`,
    `2. HOLD — ${spec.beats.hold}`,
    `3. PROOF — ${spec.beats.proof} Use ONLY the figures, results and quotes you were given, each with its source and date; never invent a number, a result or a testimonial.`,
    `4. ASK — ${spec.beats.ask} One ask, calm: no urgency, no scarcity, no guarantees.`,
  ].join("\n")
}

// ── THE AUTHORED NARRATION, ONE LINE PER SHOT (wave 160 pilot B) ─────────────
// What the two video routes speak when no model draft fits. Facts only: a room is named only when the listing photo
// carries that label (listings.photos[].label), and a market change only when the source measured one.

export interface ShotFacts { address: string; city_state: string; price: string; bedrooms: string; bathrooms: string; sqft: string }

/** PURE — `shots` are the toured photos in order (the cover is the first line): a label, plus the listing's own fact about it. */
export function listingShotLines(f: ShotFacts, opening: string, shots: Array<string | { label: string; detail?: string }>, close: string, priceVerb = "Offered at"): string[] {
  const lines = [`${opening}${f.address ? ` at ${f.address}` : ""}${f.city_state ? ` in ${f.city_state}` : ""}.`]
  const spec = { beds: f.bedrooms ? `${f.bedrooms} bedrooms` : "", baths: f.bathrooms ? `${f.bathrooms} baths` : "", sqft: f.sqft ? `${f.sqft} square feet` : "" }
  const said = new Set<string>()
  const take = (k: keyof typeof spec) => (spec[k] && !said.has(k) ? (said.add(k), spec[k]) : "")
  for (const shot of shots) {
    const { label, detail } = typeof shot === "string" ? { label: shot, detail: "" } : shot
    if (!label) continue
    if (detail) { lines.push(`The ${label} ${detail}.`); continue }
    const fact = /bedroom/.test(label) ? take("beds") : /bath/.test(label) ? take("baths") : /great room|living/.test(label) ? take("sqft") : ""
    lines.push(fact ? `The ${label}. ${fact} in all.` : `The ${label}.`)
  }
  const rest = [take("beds"), take("baths"), take("sqft")].filter(Boolean)
  if (rest.length) lines.push(`${rest.join(", ")}.`)
  if (f.price) lines.push(`${priceVerb} ${f.price}.`)
  lines.push(close)
  return lines
}

/** PURE — the market video's lines: each figure exactly as measured, the change only when both periods exist. */
export function marketShotLines(m: { area: string; figures: Array<{ key: string; value: string }> }): string[] {
  const v = (k: string) => m.figures.find((x) => x.key === k)?.value
  const change = v("price_12m")
  return [
    `Here is the latest market read for ${m.area}.`,
    v("median_sale_price") ? `The median sale price was ${v("median_sale_price")}.` : "",
    change ? `That is ${change.startsWith("-") ? "down" : "up"} ${change.replace(/^[+-]/, "")} from a year earlier.` : "",
    v("dom") ? `The average home spent ${v("dom")} days on the market.` : "",
    v("active") ? `${v("active")} homes are listed right now.` : "",
    "Open the email for the full picture.",
  ].filter(Boolean)
}
