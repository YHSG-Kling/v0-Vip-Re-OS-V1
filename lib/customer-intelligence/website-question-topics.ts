// lib/customer-intelligence/website-question-topics.ts
// ─────────────────────────────────────────────────────────────────────────────
// CUSTOMER QUESTIONS → ONE ANONYMIZED LOCAL FAQ / EDUCATION TOPIC (wave 154, lane 154I — directive I4 example 2, I1;
// widened wave 155, lane 155F — directive F2, owner R10: "if a question is consistently being asked whether in website chat,
// etc, then that should become a topic").
//
// "Tenant website receives three consented questions about new construction warranties → local FAQ and educational magnet,
// not three invented marketing identities without consent."
//
// WHAT WAS THERE (CLAUDE.md §1 — a write with no reader for this purpose): the tenant's website chat widget stores every
// question a visitor types (app/api/widget/message/route.ts → chat_messages, role 'user', under a chat_sessions row with
// session_type 'website_widget' and the tenant's brokerage_id). The only reader of those rows was the STAFF curriculum miner
// (lib/education/curriculum-author.ts → lib/education/question-gap.ts buildQuestionSignals — lessons for agents). Nothing
// turned a question several visitors asked into something the TENANT can publish for its customers.
//
// WAVE 155 (155F) — THE SOURCES, ONE FEEDER. The portal assistants log the same way: the client education tutor
// (lib/education/client-tutor.ts — session_type 'portal_widget', one session per turn, contact_id set). Both are read here, in
// ONE window, and an asker is counted ONCE across both: a signed-in Contact by contact id (the tutor opens a session per turn, so
// a session count would turn one person into many), an anonymous visitor by session. Support tickets, inbound email / SMS and
// listing inquiries already reach the pool through lib/content-intel/topic-intelligence.ts customerQuestionThemes (wave 154G1) —
// not re-read here. Voice: voice_calls.transcription exists but carries no per-utterance consent for topic use — NOT read
// (owner decision in the lane notes).
//
// SURVIVORS, EXTENDED — nothing here is a second engine:
//   · the ONE question lexicon: lib/education/question-gap.ts classifyQuestion (wave 154 adds new_construction_warranty);
//   · the ONE answer classifier: lib/portal/question-answer-decision.ts classifyPortalQuestion — an INDIVIDUAL question (this
//     person's deal, money, address, a human preference) or a guarded one (injection, steering, forecast) is never counted:
//     one private case never becomes a topic (PRIV-003); the arbiter's one-to-one answer is the portal answer itself;
//   · the ONE privacy floor for first-party demand: lib/content-intel/search-demand.ts FIRST_PARTY_MIN_CONTACTS /
//     FIRST_PARTY_WINDOW_DAYS (a theme is published only once that many DISTINCT askers raised it in the window);
//   · the ONE topic producer: lib/content-intel/topic-intake.ts intakeTopicIdeas (dedup, exclusions, personal-data refusal);
//   · the F3 hold: a theme with an open knowledge-repair task (lib/portal/question-answer-decision.ts markKnowledgeForRepair) is
//     not published until a person verifies the answer.
//
// STAGE DISCIPLINE (directive I1): an aggregate of questions is a TOPIC EVENT ONLY. What is stored is an authored, reworded
// consumer question (never an asker's words), the count of distinct askers and the observation window. No session id, no
// visitor, no contact, no lead, no persona field is written — the only table this path writes is content_topic_bank (through
// the intake). A question with no authored consumer FAQ is not a topic; a theme under the floor stays unpublished and is said.

import { classifyQuestion } from "@/lib/education/question-gap"
import { FIRST_PARTY_MIN_CONTACTS, FIRST_PARTY_WINDOW_DAYS } from "@/lib/content-intel/search-demand"
import { classifyPortalQuestion, knowledgeIsConfident, KNOWLEDGE_REPAIR_TASK_SOURCE } from "@/lib/portal/question-answer-decision"
import type { TopicIdea, TopicIntakeResult } from "@/lib/content-intel/topic-intake"

type Db = { from: (t: string) => any }

/** The sourceKind every idea from this module carries (one spelling — kept from wave 154 so existing topics keep merging). */
const WEBSITE_QUESTION_SOURCE_KIND = "website_question"
/** The chat session types whose user turns are customer questions (website widget + portal assistants). */
const CUSTOMER_QUESTION_SESSION_TYPES = ["website_widget", "portal_widget"] as const
/** The named, configurable privacy floor (F2): the existing first-party floor — distinct askers within the window. */
export const QUESTION_TOPIC_FLOOR = { minDistinctAskers: FIRST_PARTY_MIN_CONTACTS, windowDays: FIRST_PARTY_WINDOW_DAYS } as const

/**
 * The consumer FAQ each classifiable theme becomes — the REWORDED question the tenant answers, authored here once. A theme
 * not listed is not published (a staff-only topic such as underwriting stays on the curriculum rail).
 */
const CONSUMER_FAQ_TITLES: Readonly<Record<string, string>> = Object.freeze({
  new_construction_warranty: "What does a new-construction builder warranty cover, for how long, and what should I check before closing?",
  closing_costs: "What closing costs should I expect, and which ones are usually the buyer's or the seller's?",
  title_insurance: "What does title insurance protect, and who usually orders it?",
  insurance: "How do I shop for homeowners insurance before closing?",
  escrow: "How does escrow work from accepted offer to closing day?",
  earnest_money: "How much earnest money is typical, and when can I get it back?",
  appraisal: "What happens if the appraisal comes in low?",
  inspection: "What does a home inspection cover, and what happens after it?",
  contingency: "Which contingencies protect a buyer, and how long do they last?",
  pre_approval: "What is the difference between pre-qualification and pre-approval?",
  hoa: "What should I ask about an HOA before I buy?",
  property_tax: "How are property taxes set, and can I appeal my assessment?",
  wire_fraud: "How do I wire closing funds safely?",
  clear_to_close: "What does \"clear to close\" mean, and what happens in the final week before closing?",
})

// ── ONE VOCABULARY FOR ONE SUBJECT (wave 155, lane 155F2 — CLAUDE.md §6) ────────────────────────────────────────────────────
// Two spellings named the same subject: this feeder keyed `website_question:<lexicon topic>` while the wave-154 customer-question
// themes (lib/content-intel/topic-intelligence.ts, 154G1) key `ti:customer_question:<theme>` — so "closing costs" asked on the
// website and "closing costs" read from inbound messages became TWO topics. THE ONE KEY is the theme vocabulary's
// (lib/content-intel/topic-themes.ts THEME_RULES — the one producer of theme labels): NEW topics from this feeder key
// `ti:customer_question:<theme>`, and a live row still carrying the old key is ADOPTED (the idea merges into it) instead of
// duplicated. Live rows are never re-keyed here — that is owner SQL (lane 155F2 notes). The reader below treats both as one subject.

/** The theme vocabulary's prefix for a customer question (topic-intelligence.ts themeDedupKey(`customer_question:<key>`)). */
export const CUSTOMER_QUESTION_SUBJECT_PREFIX = "ti:customer_question:"
/** The retired spelling — read and adopted, never written for a new topic. */
export const LEGACY_QUESTION_KEY_PREFIX = `${WEBSITE_QUESTION_SOURCE_KIND}:`
/** Each lexicon topic (lib/education/question-gap.ts) → its theme key in topic-themes.ts. Every CONSUMER_FAQ_TITLES key is mapped
 *  (scripts/portal-answer-guard.ts checks each value is a real theme key — a mapping onto a name that does not exist reads as
 *  "one subject" while merging nothing). */
export const QUESTION_TOPIC_THEME: Readonly<Record<string, string>> = Object.freeze({
  new_construction_warranty: "new_construction", closing_costs: "closing_costs", title_insurance: "escrow_title", insurance: "insurance",
  escrow: "escrow_title", earnest_money: "escrow_title", appraisal: "appraisal", inspection: "home_inspection", contingency: "offers_negotiation",
  pre_approval: "pre_approval", hoa: "hoa", property_tax: "property_taxes", wire_fraud: "escrow_title", clear_to_close: "buying_process",
})
/** PURE — the ONE key a NEW topic for this lexicon topic carries. */
export function questionSubjectKey(topic: string): string {
  const theme = QUESTION_TOPIC_THEME[topic]
  return theme ? `${CUSTOMER_QUESTION_SUBJECT_PREFIX}${theme}` : `${LEGACY_QUESTION_KEY_PREFIX}${topic}`
}
/** PURE — the SUBJECT (theme key) a stored topic key names, whichever spelling it carries; null = not a customer-question topic. */
export function subjectOfTopicKey(key: string | null | undefined): string | null {
  const k = String(key ?? "")
  if (k.startsWith(CUSTOMER_QUESTION_SUBJECT_PREFIX)) return k.slice(CUSTOMER_QUESTION_SUBJECT_PREFIX.length) || null
  if (k.startsWith(LEGACY_QUESTION_KEY_PREFIX)) { const t = k.slice(LEGACY_QUESTION_KEY_PREFIX.length); return QUESTION_TOPIC_THEME[t] ?? t }
  return null
}
/** PURE — every stored key that names this subject (the new one first, then each retired lexicon spelling that maps to it). */
function keysForSubject(theme: string): string[] {
  return [`${CUSTOMER_QUESTION_SUBJECT_PREFIX}${theme}`, ...Object.keys(QUESTION_TOPIC_THEME).filter((t) => QUESTION_TOPIC_THEME[t] === theme).map((t) => `${LEGACY_QUESTION_KEY_PREFIX}${t}`)]
}

/** One customer question in the window. `askerKey` is a contact (`c:`) when signed in, else the session (`s:`). */
interface CustomerQuestionRow { askerKey: string; content: string; createdAt: string; channel?: "website" | "portal" }

interface ThemeCount { topic: string; askers: number; lastAt: string | null }

/**
 * PURE — classify each question with the ONE lexicon and count DISTINCT askers per theme. An individual or guarded question is
 * never counted. A theme becomes an idea only at or above the floor; below it, it is reported, never stored. The idea carries no
 * session, no words, no identity.
 */
function customerQuestionTopicIdeas(rows: readonly CustomerQuestionRow[], a: { now: Date; minAskers?: number }): { ideas: TopicIdea[]; belowFloor: ThemeCount[]; unclassified: number; individual: number } {
  const floor = a.minAskers ?? QUESTION_TOPIC_FLOOR.minDistinctAskers
  const byTopic = new Map<string, { askers: Set<string>; lastAt: string | null; channels: Set<string> }>()
  let unclassified = 0
  let individual = 0
  for (const r of rows) {
    const cls = classifyQuestion(r.content)
    if (!cls || !CONSUMER_FAQ_TITLES[cls.topic] || !r.askerKey) { unclassified++; continue }
    if (!classifyPortalQuestion(r.content).topicEligible) { individual++; continue }
    const e = byTopic.get(cls.topic) ?? { askers: new Set<string>(), lastAt: null, channels: new Set<string>() }
    e.askers.add(r.askerKey)
    e.channels.add(r.channel ?? "website")
    if (r.createdAt && (!e.lastAt || r.createdAt > e.lastAt)) e.lastAt = r.createdAt
    byTopic.set(cls.topic, e)
  }
  const ideas: TopicIdea[] = []
  const belowFloor: ThemeCount[] = []
  for (const [topic, e] of byTopic) {
    const askers = e.askers.size
    if (askers < floor) { belowFloor.push({ topic, askers, lastAt: e.lastAt }); continue }
    const title = CONSUMER_FAQ_TITLES[topic]
    const where = [...e.channels].sort().map((c) => (c === "portal" ? "portal assistant" : "website chat")).join(" + ")
    ideas.push({
      sourceKind: WEBSITE_QUESTION_SOURCE_KIND,
      title,
      angle: "A local FAQ and an education piece answering a question several of the tenant's own customers asked.",
      categories: ["faq", "education"],
      geo: null,
      sourceUrl: null,
      observedAt: e.lastAt ?? a.now.toISOString(),
      evidence: { kind: "measured", metric: "distinct_askers", value: askers, unit: "askers", note: `${askers} distinct askers (${where}) in ${QUESTION_TOPIC_FLOOR.windowDays} days; no asker identity or wording stored` },
      rights: "first_party",
      brief: { consumer_question: title, suggested_original_formats: ["local_faq", "education_magnet"], observation_key: `${WEBSITE_QUESTION_SOURCE_KIND}:${topic}:n${askers}` },
      dedupKey: questionSubjectKey(topic),
    })
  }
  return { ideas, belowFloor, unclassified, individual }
}

type CustomerQuestionOutcome =
  | { status: "not_a_topic" }
  | { status: "individual"; reason: string }
  | { status: "below_floor"; topic: string; askers: number }
  | { status: "held_for_repair"; topic: string; askers: number; repairTaskId: string }
  | { status: "submitted"; topic: string; askers: number; inserted: number; merged: number; excluded: number; faqDraft: FaqDraftOutcome }
  | { status: "refused"; reason: string }
/** Phase 2: a question on a topic whose FAQ answer is published also re-measures that answer (see measureFaqAnswer). */
type CustomerQuestionResult = CustomerQuestionOutcome & { faqAnswer?: FaqAnswerReview | null }

/**
 * WAVE 159 round Z (lane ZD3, punch list P15 / gate RA11) — what became of the FAQ DRAFT for a theme that crossed the floor.
 * `created` = drafted now; `existing` = the tenant already has the draft (or a later state of it — idempotent per tenant + topic);
 * `refused` = the draft was not written and the reason is said (the topic itself is still submitted).
 */
type FaqDraftOutcome =
  | { status: "created"; id: string; answered?: FaqVerifiedSource | null; asked?: FaqAsked }
  | { status: "existing"; id: string; articleStatus: string | null }
  | { status: "refused"; reason: string }

/** The gap tag one FAQ draft carries, per lexicon topic — the idempotency key (one draft per tenant per question). */
function faqDraftTag(topic: string): string { return `faq:${topic}` }

interface CustomerQuestionDeps {
  /** The tenant's customer questions in the window. Default: chat_messages ⋈ chat_sessions (tenant + website / portal). */
  readQuestions?: (db: Db, a: { brokerageId: string; since: string; until?: string }) => Promise<{ rows: CustomerQuestionRow[] } | { error: string }>
  /** THE topic intake. Default: lib/content-intel/topic-intake.ts intakeTopicIdeas. */
  intake?: (db: Db, a: { brokerageId: string; ideas: TopicIdea[]; now?: Date }) => Promise<Pick<TopicIntakeResult, "ok" | "inserted" | "merged" | "excluded">>
  /** The F3 hold. Default: the open knowledge-repair task for the theme in this tenant (tasks). */
  openRepair?: (db: Db, brokerageId: string, topic: string) => Promise<{ id: string } | { error: string } | null>
  /** The FAQ draft (P15). Default: draftFaqArticle — one learning_modules draft per tenant + topic. */
  draftFaq?: (db: Db, a: { brokerageId: string; topic: string; title: string; askers: number; now: Date; askerContactIds?: string[] }) => Promise<FaqDraftOutcome>
  /** Phase 2: the knowledge-repair task a revise / retire verdict opens. Default: markKnowledgeForRepair (the F3 rail). */
  markRepair?: (db: Db, a: { brokerageId: string; agentId: string | null; theme: string; reason: string; sources: string[]; now?: Date }) => Promise<{ filed: boolean; deduped: boolean; taskId: string | null; error?: string }>
}

// ── PHASE 2 (wave 159 round Z, lane ZD3): THE FAQ LOOP MEASURES ──────────────────────────────────────────────────────────────
// A published FAQ answer is judged by the one thing it is for: do fewer customers ask the question afterwards? The count is the
// topic's own (the same lexicon, the same individual-question exclusion, distinct askers), in EQUAL windows either side of the
// article's published_at. The verdict — keep, revise, retire — is shown with its sample, and below the baseline floor it is
// "no claim". A revise or retire verdict opens the existing knowledge-repair task (the F3 rail: it also holds new topics on the
// theme until a person verifies the answer), assigned to the person who approved or wrote the answer. RETIRE NEVER TAKES THE
// ANSWER DOWN BY ITSELF: un-publishing a reviewed article is a publisher's decision (lib/knowledge/article-publication.ts), and
// the counts include anonymous website visitors, so automatic takedown would let unsigned traffic remove a reviewed answer.
/** The FAQ answer measurement: window length (days, each side of publication), the baseline floor, and the two cut points. */
const FAQ_MEASURE = Object.freeze({ windowDays: 30, minBaselineAskers: 5, keepAtOrBelow: 0.5, retireAtOrAbove: 1.5 })
export type FaqVerdict = "too_early" | "no_claim" | "keep" | "revise" | "retire"
export interface FaqAnswerMeasurement {
  articleId: string
  topic: string
  /** The consumer question the article answers (person-facing). */
  title: string
  publishedAt: string | null
  /** Distinct askers of the topic in the window before / after publication (null = not counted). */
  before: number | null
  after: number | null
  verdict: FaqVerdict
  /** Person-facing, with the sample. */
  explanation: string
}
export type FaqAnswerReview = FaqAnswerMeasurement & { action: { kind: "none" } | { kind: "repair_task"; taskId: string | null; deduped: boolean } | { kind: "not_routed"; reason: string } }

/** PURE — the verdict for a closed comparison, said with its sample. */
function faqAnswerVerdict(c: { before: number; after: number }): { verdict: Exclude<FaqVerdict, "too_early">; explanation: string } {
  const W = FAQ_MEASURE.windowDays
  const sample = `${c.before} different customer${c.before === 1 ? "" : "s"} asked in the ${W} days before it was published, ${c.after} in the ${W} days after`
  if (c.before < FAQ_MEASURE.minBaselineAskers) return { verdict: "no_claim", explanation: `No claim: ${sample}. At least ${FAQ_MEASURE.minBaselineAskers} before are needed to judge the answer.` }
  const ratio = c.after / c.before
  if (ratio <= FAQ_MEASURE.keepAtOrBelow) return { verdict: "keep", explanation: `Keep: ${sample}. Repeat questions fell by ${Math.round((1 - ratio) * 100)}%, so the answer is settling the question.` }
  if (ratio >= FAQ_MEASURE.retireAtOrAbove) return { verdict: "retire", explanation: `Retire: ${sample}. Repeat questions rose after it was published, so a person should take it down and rewrite it.` }
  return { verdict: "revise", explanation: `Revise: ${sample}. Repeat questions did not fall by half, so the answer is not settling the question yet.` }
}

/** Distinct askers of one lexicon topic in [from, to), with the topic's own counting rules. */
function askersOnTopic(rows: readonly CustomerQuestionRow[], topic: string, from: number, to: number): number {
  const askers = new Set<string>()
  for (const r of rows) {
    const t = Date.parse(r.createdAt)
    if (!Number.isFinite(t) || t < from || t >= to || !r.askerKey) continue
    if (classifyQuestion(r.content)?.topic !== topic || !classifyPortalQuestion(r.content).topicEligible) continue
    askers.add(r.askerKey)
  }
  return askers.size
}

type FaqArticleRow = { id: string; title: string | null; gap_tags: string[] | null; published_at: string | null; approved_by?: string | null; authored_by?: string | null }
const FAQ_ARTICLE_COLUMNS = "id, title, gap_tags, published_at, approved_by, authored_by"
const topicOfFaqArticle = (a: FaqArticleRow) => (a.gap_tags ?? []).find((g) => g.startsWith("faq:"))?.slice("faq:".length) ?? null

/** One published FAQ article, measured. A refused question read is an error, never zero askers. */
async function measureFaqArticle(db: Db, a: { brokerageId: string; article: FaqArticleRow; now: Date }, deps: Pick<CustomerQuestionDeps, "readQuestions">): Promise<FaqAnswerMeasurement | { error: string }> {
  const topic = topicOfFaqArticle(a.article)
  if (!topic) return { error: "the article carries no FAQ topic" }
  const base = { articleId: a.article.id, topic, title: a.article.title ?? CONSUMER_FAQ_TITLES[topic] ?? "FAQ answer", publishedAt: a.article.published_at ?? null }
  const W = FAQ_MEASURE.windowDays * 86_400_000
  const pub = a.article.published_at ? Date.parse(a.article.published_at) : NaN
  if (!Number.isFinite(pub)) return { ...base, before: null, after: null, verdict: "no_claim", explanation: "No claim: the publication date is not recorded, so there is no before and after to compare." }
  if (a.now.getTime() - pub < W) {
    const ready = new Date(pub + W).toISOString().slice(0, 10)
    return { ...base, before: null, after: null, verdict: "too_early", explanation: `Not measurable yet: published ${Math.floor((a.now.getTime() - pub) / 86_400_000)} days ago; the ${FAQ_MEASURE.windowDays}-day comparison is ready on ${ready}.` }
  }
  const read = await (deps.readQuestions ?? defaultReadQuestions)(db, { brokerageId: a.brokerageId, since: new Date(pub - W).toISOString(), until: new Date(pub + W).toISOString() })
  if ("error" in read) return { error: `customer questions read refused: ${read.error}` }
  const before = askersOnTopic(read.rows, topic, pub - W, pub)
  const after = askersOnTopic(read.rows, topic, pub, pub + W)
  return { ...base, before, after, ...faqAnswerVerdict({ before, after }) }
}

/** The tenant's published customer FAQ answers (optionally one topic's), tenant-pinned. */
async function publishedFaqArticles(db: Db, brokerageId: string, topic?: string): Promise<FaqArticleRow[] | { error: string }> {
  const { data, error } = await db.from("learning_modules").select(FAQ_ARTICLE_COLUMNS).eq("brokerage_id", brokerageId).eq("status", "published")
    .contains("gap_tags", topic ? [faqDraftTag(topic)] : ["source:customer_questions"]).limit(200)
  if (error) return { error: error.message }
  return ((data ?? []) as FaqArticleRow[]).filter((r) => topicOfFaqArticle(r) !== null)
}

/** PER TENANT — every published FAQ answer, measured (the results reader; no writes). */
async function measureFaqAnswers(db: Db, a: { brokerageId: string; now?: Date }, deps: Pick<CustomerQuestionDeps, "readQuestions"> = {}): Promise<{ answers: FaqAnswerMeasurement[]; errors: string[] }> {
  const now = a.now ?? new Date()
  const list = await publishedFaqArticles(db, a.brokerageId)
  if ("error" in list) return { answers: [], errors: [`FAQ answers not read (${list.error})`] }
  const answers: FaqAnswerMeasurement[] = [], errors: string[] = []
  for (const article of list) {
    const m = await measureFaqArticle(db, { brokerageId: a.brokerageId, article, now }, deps)
    if ("error" in m) errors.push(`"${article.title ?? "FAQ answer"}" not measured (${m.error})`); else answers.push(m)
  }
  return { answers, errors }
}

/** The agent seat of the person who approved (else wrote) the answer — the one a revise / retire task goes to. */
async function faqAnswerOwner(db: Db, brokerageId: string, article: FaqArticleRow): Promise<{ agentId: string } | { reason: string }> {
  for (const userId of [article.approved_by, article.authored_by]) {
    if (!userId) continue
    const { data, error } = await db.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { reason: `the reviewer's seat could not be read (${error.message})` }
    const id = (data as { id?: string } | null)?.id
    if (id) return { agentId: id }
  }
  return { reason: "nobody with an agent seat approved or wrote this answer, so the verdict is shown on the results page only" }
}

/**
 * THE EVENT (phase 2): a question on a topic whose FAQ answer is published re-measures that answer and, on a revise or retire
 * verdict, opens the knowledge-repair task with the verdict and its sample (deduplicated per theme by the repair rail). Keep,
 * no claim and too early write nothing. Never throws; a refused read is said, never a verdict.
 */
async function reviewFaqAnswerOnQuestion(db: Db, a: { brokerageId: string; topic: string; now: Date }, deps: CustomerQuestionDeps): Promise<FaqAnswerReview | { error: string } | null> {
  const list = await publishedFaqArticles(db, a.brokerageId, a.topic)
  if ("error" in list) return { error: `FAQ answer read refused (${list.error})` }
  const article = list[0]
  if (!article) return null
  const m = await measureFaqArticle(db, { brokerageId: a.brokerageId, article, now: a.now }, deps)
  if ("error" in m) return m
  if (m.verdict !== "revise" && m.verdict !== "retire") return { ...m, action: { kind: "none" } }
  const owner = await faqAnswerOwner(db, a.brokerageId, article)
  if ("reason" in owner) return { ...m, action: { kind: "not_routed", reason: owner.reason } }
  const mark = deps.markRepair ?? (await import("@/lib/portal/question-answer-decision")).markKnowledgeForRepair
  const r = await mark(db, { brokerageId: a.brokerageId, agentId: owner.agentId, theme: a.topic, reason: `the published FAQ answer "${m.title}" was measured: ${m.explanation}`, sources: [`FAQ answer: ${m.title}`], now: a.now })
  if (!r.filed && !r.deduped) return { ...m, action: { kind: "not_routed", reason: r.error ?? "the repair task was not written" } }
  return { ...m, action: { kind: "repair_task", taskId: r.taskId, deduped: r.deduped } }
}

/** WAVE 159 round QZ (lane QE, RA11): the verified help-base row an FAQ draft's answer was quoted from (its version recorded). */
type FaqVerifiedSource = { source: "article" | "kb"; id: string; title: string; version: string | null; scope: "brokerage" | "platform" }
/** Who was asked to write or review the answer: tasks for the agents whose own contacts asked, in-app notices for the reviewers. */
type FaqAsked = { tasks: number; notices: number; note: string | null }
/** The task an agent gets when their own customers keep asking a question the help base cannot answer (one per agent + topic). */
const FAQ_ANSWER_TASK_SOURCE = "faq_answer_request"
const FAQ_ANSWER_REVIEW_NOTICE = "knowledge.faq_answer_review"
const FAQ_ANSWER_NEEDED_NOTICE = "knowledge.faq_answer_needed"
/** Where an agent writes scoped knowledge (app/dashboard/coaching, "Your articles" — createKnowledgeDraftAction) and where a reviewer
 *  decides, by the names the navigation shows (app/config/navigation-config.ts): a task or notice is read by a person, so it names
 *  the page rather than printing its path. */
const KNOWLEDGE_WRITE_PAGE = "Training & Coaching (under Your articles)"
const KNOWLEDGE_REVIEW_PAGE = "Learning Module Approvals"

/** PURE — a verified answer quoted whole when it is short, else cut at a sentence end (never mid-word), marked as cut. */
function quoteVerified(text: string, max = 2400): string {
  const t = text.trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"))
  return `${end > max / 2 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")} (continued in the source)`
}

/**
 * RA11 — the VERIFIED answer to a consumer FAQ, if the tenant's help base already holds one: the ONE ranker
 * (lib/support/ticket-triage.ts findHelpCandidates — published articles and active help topics, the tenant's own or the
 * platform's), CONFIDENT only when a row's title carries every word of the question (knowledgeIsConfident, the portal answer's own
 * bar), then that row re-read whole. A refused read is an ERROR, never "no answer".
 */
async function verifiedFaqAnswer(db: Db, brokerageId: string, question: string): Promise<{ answer: (FaqVerifiedSource & { text: string }) | null } | { error: string }> {
  const { findHelpCandidates, rankHelpCandidates } = await import("@/lib/support/ticket-triage")
  const refusals: string[] = []
  const found = await findHelpCandidates(db as never, brokerageId, question, 3, refusals)
  if (refusals.length > 0) return { error: refusals.join("; ") }
  const maxScore = rankHelpCandidates(question, [{ id: "self", source: "kb", title: question, body: "" }], 1)[0]?.score ?? 0
  const best = found.find((c) => knowledgeIsConfident({ id: c.id, source: c.source, title: c.title, excerpt: c.excerpt, version: c.version ?? null, score: c.score, maxScore }))
  if (!best) return { answer: null }
  const scope = `brokerage_id.is.null,brokerage_id.eq.${brokerageId}`
  const { data, error } = best.source === "article"
    ? await db.from("knowledge_articles").select("id, title, content, excerpt, updated_at, brokerage_id, status").eq("id", best.id).eq("status", "published").or(scope).maybeSingle()
    : await db.from("help_topics_kb").select("id, title, content, updated_at, brokerage_id, is_active").eq("id", best.id).eq("is_active", true).or(scope).maybeSingle()
  if (error) return { error: error.message }
  const row = data as { id: string; title?: string | null; content?: string | null; excerpt?: string | null; updated_at?: string | null; brokerage_id?: string | null } | null
  const text = String(row?.content ?? row?.excerpt ?? "").trim()
  if (!row || !text) return { answer: null }
  return { answer: { source: best.source, id: row.id, title: row.title ?? best.title, version: row.updated_at ?? null, scope: row.brokerage_id ? "brokerage" : "platform", text: quoteVerified(text) } }
}

/** The tenant's reviewers (lib/kernel/approval-authority.ts approverFor — a brokerage publication), each told once per draft. */
async function noticeReviewers(db: Db, a: { brokerageId: string; moduleId: string; type: string; title: string; body: string }): Promise<{ notices: number; note: string | null }> {
  const { approverFor } = await import("@/lib/kernel/approval-authority")
  const who = await approverFor({ brokerageId: a.brokerageId, assetKind: "publication", scope: {}, client: db as never })
  if (!who.ok) return { notices: 0, note: `nobody could be told yet: ${who.reason}` }
  const { data: had, error: hadErr } = await db.from("notifications").select("user_id").eq("brokerage_id", a.brokerageId).eq("type", a.type).eq("entity_id", a.moduleId).limit(500)
  if (hadErr) return { notices: 0, note: "whether the reviewers were already told could not be checked, so nobody was told twice" }
  const already = new Set(((had ?? []) as Array<{ user_id: string | null }>).map((r) => r.user_id))
  let notices = 0
  for (const userId of who.permittedUserIds) {
    if (already.has(userId)) continue
    const { error } = await db.from("notifications").insert({ brokerage_id: a.brokerageId, user_id: userId, type: a.type, title: a.title, body: a.body, entity_type: "learning_module", entity_id: a.moduleId, channel: "in_app", priority: "medium", is_read: false })
    if (error) console.error(`[website-question-topics] reviewer notice NOT saved: ${error.message}`)
    else notices++
  }
  return { notices, note: null }
}

/**
 * RA11 — NOTIFY THE AGENT: no verified answer exists, so the agents whose OWN contacts asked are each given one task to write it
 * (deduped per agent + topic while open). The task carries the question, the count and the window — never which customer asked,
 * nor their words. Anonymous askers (website visitors) and contacts with no agent go to the tenant's reviewers instead.
 */
async function askForAnswer(db: Db, a: { brokerageId: string; moduleId: string; topic: string; title: string; askers: number; now: Date; askerContactIds: string[]; helpBaseUnread: boolean }): Promise<FaqAsked> {
  const why = a.helpBaseUnread ? "your help base could not be checked for a verified answer just now" : "your help base has no verified answer yet"
  const tag = `faq_answer:${a.topic}`
  let tasks = 0
  const notes: string[] = []
  const ids = [...new Set(a.askerContactIds)].slice(0, 200)
  let agentIds: string[] = []
  let unrouted = ids.length === 0 || a.askers > ids.length
  if (ids.length > 0) {
    const { data: cs, error: cErr } = await db.from("contacts").select("id, agent_id").eq("brokerage_id", a.brokerageId).in("id", ids)
    if (cErr) { notes.push("the asking contacts' agents could not be read"); unrouted = true }
    else {
      const owners = ((cs ?? []) as Array<{ agent_id: string | null }>).map((c) => c.agent_id)
      if (owners.some((x) => !x) || owners.length < ids.length) unrouted = true
      const wanted = [...new Set(owners.filter((x): x is string => !!x))]
      if (wanted.length > 0) {
        const { data: ag, error: aErr } = await db.from("agents").select("id").eq("brokerage_id", a.brokerageId).in("id", wanted)
        if (aErr) { notes.push("the agents could not be confirmed in this brokerage"); unrouted = true }
        else agentIds = ((ag ?? []) as Array<{ id: string }>).map((r) => r.id)
        if (!aErr && agentIds.length < wanted.length) unrouted = true
      }
    }
  }
  if (agentIds.length > 0) {
    const { data: open, error: oErr } = await db.from("tasks").select("assigned_to_agent_id").eq("brokerage_id", a.brokerageId).eq("source", FAQ_ANSWER_TASK_SOURCE).contains("tags", [tag]).neq("status", "completed").limit(500)
    if (oErr) notes.push("open answer requests could not be checked, so no agent was asked twice")
    else {
      const have = new Set(((open ?? []) as Array<{ assigned_to_agent_id: string | null }>).map((r) => r.assigned_to_agent_id))
      for (const agentId of agentIds) {
        if (have.has(agentId)) continue
        // WAVE 159 (lane AL — RA11): the help THIS agent has for writing it — their mentor, a course with a quiz, a proven template, or
        // an ask — by the coaching ladder (lib/kernel/agent-coaching.ts helpForCustomerQuestion), linked on the task by id in its tags
        // so the help is a real record, never a recommendation string. An unreadable help lookup is said on the task; the ask stands.
        let helpLine = ""
        const helpTags: string[] = []
        try {
          const h = await (await import("@/lib/kernel/agent-coaching")).helpForCustomerQuestion(db as never, { brokerageId: a.brokerageId, agentId, topic: a.topic, title: a.title, now: a.now })
          if (!h.ok) helpLine = ` Help for writing it could not be looked up just now (${h.error}).`
          else {
            helpLine = ` Help: ${h.leadReason}${h.ask ? ` ${h.ask}` : ""}`
            helpTags.push(`help_lead:${h.lead}`)
            if (h.mentor) helpTags.push(`help_mentor:${h.mentor.agentId}`)
            if (h.course && !h.course.alreadyCompleted) helpTags.push(`help_course:${h.course.id}`)
            if (h.template) helpTags.push(`help_template:${h.template.id}`)
          }
        } catch (e) { helpLine = ` Help for writing it could not be looked up just now (${e instanceof Error ? e.message : String(e)}).` }
        const { data: t, error } = await db.from("tasks").insert({
          brokerage_id: a.brokerageId, assigned_to_agent_id: agentId, assignee_type: "agent", auto_generated: true, source: FAQ_ANSWER_TASK_SOURCE,
          status: "pending", priority: "medium", tags: [FAQ_ANSWER_TASK_SOURCE, tag, ...helpTags], due_date: new Date(a.now.getTime() + 72 * 3_600_000).toISOString(),
          title: `Customers keep asking: ${a.title}`.slice(0, 200),
          description: `${a.askers} different customers asked this in the last ${QUESTION_TOPIC_FLOOR.windowDays} days, including some of your own contacts, and ${why}. Write the answer as a knowledge article on ${KNOWLEDGE_WRITE_PAGE} and submit it; a reviewer approves it before customers see it. No customer's name or words are attached.${helpLine}`.slice(0, 2000),
        }).select("id")
        if (error) notes.push(`a task was not saved (${error.message})`)
        else if ((t ?? []).length > 0) tasks++
      }
    }
  }
  let notices = 0
  if (unrouted || agentIds.length === 0) {
    const r = await noticeReviewers(db, { brokerageId: a.brokerageId, moduleId: a.moduleId, type: FAQ_ANSWER_NEEDED_NOTICE, title: `Customers keep asking: ${a.title}`, body: `${a.askers} different customers asked this in the last ${QUESTION_TOPIC_FLOOR.windowDays} days and ${why}. A draft is waiting in your Academy modules: write the answer, or ask an agent to, then approve it on ${KNOWLEDGE_REVIEW_PAGE}. No customer's name or words are attached.` })
    notices = r.notices
    if (r.note) notes.push(r.note)
  }
  return { tasks, notices, note: notes.length > 0 ? notes.join("; ") : null }
}

/**
 * WAVE 159 round Z (lane ZD3, P15 / RA11) — A RECURRING QUESTION BECOMES ONE KNOWLEDGE-ARTICLE DRAFT, idempotent per tenant +
 * topic, on the existing learning_modules rail (the same table the Academy and client education read). Wave 159 round QZ (lane
 * QE, RA11) completes the directive's "answer from verified memory or notify the agent":
 *   · VERIFIED ANSWER: when the tenant's help base (its own published articles and active help topics, or the platform's) holds a
 *     row the ONE ranker is confident answers this exact question (verifiedFaqAnswer), the draft QUOTES it, names the source and
 *     its version, and goes to 'pending_review' — the tenant's reviewers are told (approverFor) and decide it through the existing
 *     door, which applies the regulated-text reviewer rule. Nothing is paraphrased and no model is called;
 *   · NO VERIFIED ANSWER (or the help base could not be read — said so, never taken as "none"): the draft keeps a BLANK answer
 *     section (status 'draft'), and the agents whose OWN contacts asked each get one task to write it (askForAnswer); anonymous
 *     askers route to the reviewers. Nothing is invented;
 *   · authored_by is null (a system draft), is_ai_generated false; no asker's words, session or identity is stored — the count
 *     and the window only, the same discipline as the topic. The FQ measurement (measureFaqAnswers) later judges whether the
 *     published answer reduced repeat askers and opens a repair task to update it when it did not.
 * A refused read or insert drafts nothing and says so; the topic is still submitted (one failure never hides the other).
 */
async function draftFaqArticle(db: Db, a: { brokerageId: string; topic: string; title: string; askers: number; now: Date; askerContactIds?: string[] }): Promise<FaqDraftOutcome> {
  const tag = faqDraftTag(a.topic)
  const { data: found, error: readErr } = await db.from("learning_modules").select("id, status").eq("brokerage_id", a.brokerageId).contains("gap_tags", [tag]).limit(1)
  if (readErr) return { status: "refused", reason: `knowledge drafts read refused (${readErr.message}) — no draft written` }
  const prior = ((found ?? []) as Array<{ id: string; status: string | null }>)[0]
  if (prior) return { status: "existing", id: prior.id, articleStatus: prior.status ?? null }
  let verified: (FaqVerifiedSource & { text: string }) | null = null
  let helpBaseUnread = false
  try {
    const v = await verifiedFaqAnswer(db, a.brokerageId, a.title)
    if ("error" in v) { helpBaseUnread = true; console.error(`[website-question-topics] help base not checked for ${a.topic}: ${v.error}`) }
    else verified = v.answer
  } catch (e) { helpBaseUnread = true; console.error(`[website-question-topics] help base check threw for ${a.topic}:`, e instanceof Error ? e.message : e) }
  const drafted = `Drafted ${a.now.toISOString().slice(0, 10)} because ${a.askers} different customers asked this within ${QUESTION_TOPIC_FLOOR.windowDays} days. No customer's words or identity are kept.`
  const body = verified
    ? [
        `# ${a.title}`, "",
        `_FAQ draft — answered from your ${verified.scope === "brokerage" ? "brokerage's" : "platform"} verified help base. ${drafted} A reviewer in your brokerage approves it before customers see it._`, "",
        "## The answer", verified.text, "",
        "## Where the answer comes from", `- "${verified.title}", a ${verified.source === "article" ? "published help article" : "help topic"} in the ${verified.scope === "brokerage" ? "brokerage's" : "platform's"} help base${verified.version ? `, version of ${verified.version.slice(0, 10)}` : ""}.`,
      ].join("\n")
    : [
        `# ${a.title}`, "",
        `_FAQ draft — the answer is not written yet. ${drafted} Nothing here is published until a person writes the answer and a reviewer approves it._`, "",
        "## The answer", "_Write the answer in plain language, for your market. Answer about the home and the process — never about who lives in a neighborhood._", "",
        "## Where the answer comes from", "_Name the source: the contract form, the state rule, the lender or the title company._",
      ].join("\n")
  const { data, error } = await db.from("learning_modules").insert({
    brokerage_id: a.brokerageId, title: a.title, body,
    summary: verified ? `A question ${a.askers} of your customers asked, answered from your verified help base. Review it, then approve it.` : `A question ${a.askers} of your customers asked. Write the answer, then submit it for review.`,
    status: verified ? "pending_review" : "draft", is_ai_generated: false, authored_by: null, required: false, audience_roles: ["customer"], channels: ["portal"],
    gap_tags: [tag, "source:customer_questions"],
  }).select("id").single()
  if (error || !data) return { status: "refused", reason: `knowledge draft not written (${error?.message ?? "no row returned"})` }
  const id = (data as { id: string }).id
  const source = verified ? { source: verified.source, id: verified.id, title: verified.title, version: verified.version, scope: verified.scope } : null
  let asked: FaqAsked = { tasks: 0, notices: 0, note: null }
  try {
    if (verified) {
      const r = await noticeReviewers(db, { brokerageId: a.brokerageId, moduleId: id, type: FAQ_ANSWER_REVIEW_NOTICE, title: `An answer is ready for review: ${a.title}`, body: `${a.askers} different customers asked this in the last ${QUESTION_TOPIC_FLOOR.windowDays} days. The draft quotes "${verified.title}" from the verified help base. Check it fits your market, then approve or decline it on ${KNOWLEDGE_REVIEW_PAGE}.` })
      asked = { tasks: 0, notices: r.notices, note: r.note }
    } else {
      asked = await askForAnswer(db, { brokerageId: a.brokerageId, moduleId: id, topic: a.topic, title: a.title, askers: a.askers, now: a.now, askerContactIds: a.askerContactIds ?? [], helpBaseUnread })
    }
  } catch (e) { asked = { tasks: 0, notices: 0, note: e instanceof Error ? e.message : String(e) } }
  if (asked.note) console.error(`[website-question-topics] FAQ ${a.topic}: ${asked.note}`)
  return { status: "created", id, answered: source, asked }
}

/**
 * THE intake, behind ONE SUBJECT, ONE TOPIC (lane 155F2): before an idea goes to lib/content-intel/topic-intake.ts, a live row for
 * its subject under either spelling is ADOPTED — the idea takes that row's key and merges into it — so a retired-key row is never
 * duplicated by its new spelling. A refused read stores nothing (fail closed: a second topic for one subject is worse than a late
 * one). An injected intake owns its own dedup.
 */
const defaultIntake: NonNullable<CustomerQuestionDeps["intake"]> = async (db, x) => {
  const { ideas } = await adoptLiveSubjectKeys(db, x.brokerageId, x.ideas)
  if (ideas.length === 0) return { ok: false, inserted: 0, merged: 0, excluded: [] }
  return (await import("@/lib/content-intel/topic-intake")).intakeTopicIdeas(db as never, { ...x, ideas })
}

/**
 * ONE SUBJECT, ONE TOPIC — the adoption step, exported for every customer-question producer (this feeder's intake, and the wave-154
 * theme pass in lib/content-intel/topic-intelligence.ts — lane 155F2 Outside-lane request to 155H). Each idea whose key names a
 * customer-question subject takes the key of a LIVE row for that subject under either spelling (new key first); `adopted` maps the
 * idea's original key → the adopted one so a caller matching intake rows by key can follow it. An idea whose read was refused is
 * HELD (left out, said) — never filed under a possibly-duplicate key. Tenant-pinned; never throws.
 */
export async function adoptLiveSubjectKeys(db: Db, brokerageId: string, input: readonly TopicIdea[]): Promise<{ ideas: TopicIdea[]; adopted: Map<string, string>; held: string[] }> {
  const ideas: TopicIdea[] = []
  const adopted = new Map<string, string>()
  const held: string[] = []
  for (const idea of input) {
    const subject = subjectOfTopicKey(idea.dedupKey)
    if (!subject) { ideas.push(idea); continue }
    try {
      const keys = keysForSubject(subject)
      const { data: live, error } = await db.from("content_topic_bank").select("id, raw_data").eq("brokerage_id", brokerageId).in("raw_data->>dedup_key", keys).limit(10)
      if (error) { held.push(String(idea.dedupKey)); console.error(`[website-question-topics] topic pool read refused (${error.message}) — ${idea.dedupKey} held, nothing stored`); continue }
      const liveKeys = new Set(((live ?? []) as Array<{ raw_data: { dedup_key?: string } | null }>).map((r) => String(r.raw_data?.dedup_key ?? "")))
      const adopt = keys.find((k) => liveKeys.has(k))
      if (adopt && adopt !== idea.dedupKey) adopted.set(String(idea.dedupKey), adopt)
      ideas.push(adopt ? { ...idea, dedupKey: adopt } : idea)
    } catch (e) {
      held.push(String(idea.dedupKey)); console.error(`[website-question-topics] subject adoption threw — ${idea.dedupKey} held:`, e instanceof Error ? e.message : e)
    }
  }
  return { ideas, adopted, held }
}

const defaultReadQuestions: NonNullable<CustomerQuestionDeps["readQuestions"]> = async (db, a) => {
  let q = db.from("chat_messages")
    .select("session_id, content, created_at, chat_sessions!inner(brokerage_id, session_type, contact_id)")
    .eq("role", "user").eq("chat_sessions.brokerage_id", a.brokerageId).in("chat_sessions.session_type", [...CUSTOMER_QUESTION_SESSION_TYPES])
    .gte("created_at", a.since)
  if (a.until) q = q.lt("created_at", a.until)
  const { data, error } = await q.order("created_at", { ascending: false }).limit(2000)
  if (error) return { error: error.message }
  return {
    rows: ((data ?? []) as Array<{ session_id: string; content: string | null; created_at: string; chat_sessions?: { contact_id?: string | null; session_type?: string | null } | null }>).map((r) => ({
      askerKey: r.chat_sessions?.contact_id ? `c:${r.chat_sessions.contact_id}` : `s:${r.session_id}`,
      content: r.content ?? "", createdAt: r.created_at,
      channel: r.chat_sessions?.session_type === "portal_widget" ? "portal" as const : "website" as const,
    })),
  }
}

/** The open knowledge-repair task for a theme (F3), tenant-pinned; a refused read holds the theme (fail closed). */
async function openRepairFor(db: Db, brokerageId: string, topic: string): Promise<{ id: string } | { error: string } | null> {
  const { data, error } = await db.from("tasks").select("id").eq("brokerage_id", brokerageId).eq("source", KNOWLEDGE_REPAIR_TASK_SOURCE).contains("tags", [`kb_repair:${topic}`]).neq("status", "completed").limit(1)
  if (error) return { error: error.message }
  const row = ((data ?? []) as Array<{ id: string }>)[0]
  return row ? { id: row.id } : null
}

/**
 * The door the website widget and the portal tutor call after they store a question. A question with no consumer FAQ costs
 * nothing (no read); an individual one is never counted. Otherwise the tenant's own window is read, the floor applied, an open
 * knowledge repair holds the theme, and — at or above the floor — ONE anonymized idea goes to the intake (a re-ask merges into
 * the same topic by its dedup key). Never throws; a refused read stores nothing and says so.
 * TOMBSTONE (wave 155, lane 155F — CLAUDE.md §1): `considerWebsiteQuestion` was this function's name while the widget was its
 * only caller. RENAMED, not removed — the survivor is considerCustomerQuestion (this declaration), now also the portal tutor's door.
 */
export async function considerCustomerQuestion(db: Db, a: { brokerageId: string | null; text: string; now?: Date }, deps: CustomerQuestionDeps = {}): Promise<CustomerQuestionResult> {
  try {
    const cls = classifyQuestion(a.text)
    if (!cls || !CONSUMER_FAQ_TITLES[cls.topic]) return { status: "not_a_topic" }
    if (!classifyPortalQuestion(a.text).topicEligible) return { status: "individual", reason: "a question about one person's own deal, money or a preference is answered one-to-one, never published" }
    if (!a.brokerageId) return { status: "refused", reason: "no tenant on the session — nothing is published" }
    const now = a.now ?? new Date()
    // Phase 2: a published answer on this topic is re-measured first (independent of the floor below); its result rides along.
    let faqAnswer: FaqAnswerReview | null = null
    try {
      const review = await reviewFaqAnswerOnQuestion(db, { brokerageId: a.brokerageId, topic: cls.topic, now }, deps)
      if (review && "error" in review) console.error(`[website-question-topics] FAQ answer for ${cls.topic} not re-measured: ${review.error}`)
      else faqAnswer = review
    } catch (e) { console.error(`[website-question-topics] FAQ answer review threw for ${cls.topic}:`, e instanceof Error ? e.message : e) }
    const outcome = await considerTopicCrossing(db, { brokerageId: a.brokerageId, topic: cls.topic, now }, deps)
    return { ...outcome, faqAnswer }
  } catch (e) {
    return { status: "refused", reason: e instanceof Error ? e.message : String(e) }
  }
}

/** The floor, the F3 hold, the intake and the FAQ draft for one classified, eligible, tenant-scoped question. */
async function considerTopicCrossing(db: Db, a: { brokerageId: string; topic: string; now: Date }, deps: CustomerQuestionDeps): Promise<CustomerQuestionOutcome> {
  const { topic, now } = a
  try {
    const since = new Date(now.getTime() - QUESTION_TOPIC_FLOOR.windowDays * 86_400_000).toISOString()
    const read = await (deps.readQuestions ?? defaultReadQuestions)(db, { brokerageId: a.brokerageId, since })
    if ("error" in read) return { status: "refused", reason: `customer questions read refused: ${read.error}` }
    const { ideas, belowFloor } = customerQuestionTopicIdeas(read.rows, { now })
    // Two lexicon topics may share a subject (escrow / earnest money), so the idea is found by its own FAQ, not by the shared key.
    const idea = ideas.find((i) => i.title === CONSUMER_FAQ_TITLES[topic])
    if (!idea) return { status: "below_floor", topic: topic, askers: belowFloor.find((b) => b.topic === topic)?.askers ?? 0 }
    const askers = idea.evidence.value ?? 0
    const repair = await (deps.openRepair ?? openRepairFor)(db, a.brokerageId, topic)
    if (repair && "error" in repair) return { status: "refused", reason: `knowledge-repair read refused (${repair.error}) — held, nothing published` }
    if (repair) return { status: "held_for_repair", topic: topic, askers, repairTaskId: repair.id }
    const intake = deps.intake ?? defaultIntake
    const r = await intake(db, { brokerageId: a.brokerageId, ideas: [idea], now })
    if (!r.ok && r.inserted === 0 && r.merged === 0 && r.excluded.length === 0) return { status: "refused", reason: "the topic intake stored nothing" }
    // P15 / RA11 (wave 159 ZD3): the same crossing hands a person the article to write (draft only; see draftFaqArticle).
    // RA11 (wave 159 QZ): the contacts who asked (signed-in askers only), so the draft can ask THEIR agents for an answer.
    const askerContactIds = [...new Set(read.rows.filter((r) => r.askerKey?.startsWith("c:") && classifyQuestion(r.content)?.topic === topic && classifyPortalQuestion(r.content).topicEligible).map((r) => r.askerKey.slice(2)))]
    let faqDraft: FaqDraftOutcome
    try { faqDraft = await (deps.draftFaq ?? draftFaqArticle)(db, { brokerageId: a.brokerageId, topic: topic, title: CONSUMER_FAQ_TITLES[topic], askers, now, askerContactIds }) }
    catch (e) { faqDraft = { status: "refused", reason: e instanceof Error ? e.message : String(e) } }
    if (faqDraft.status === "refused") console.error(`[website-question-topics] FAQ draft not written for ${topic}: ${faqDraft.reason}`)
    return { status: "submitted", topic: topic, askers, inserted: r.inserted, merged: r.merged, excluded: r.excluded.length, faqDraft }
  } catch (e) {
    return { status: "refused", reason: e instanceof Error ? e.message : String(e) }
  }
}

// ── F3 — THE EDUCATION LOOP'S NUMBERS (per tenant; measured or null, never invented) ─────────────

export interface QuestionLoopMetrics {
  windowDays: number
  /** Distinct askers per theme in the window (counted with the same rules as the topic). */
  repeatAskersByTheme: Record<string, number>
  /** Median hours from a portal question's task to its authoritative close; null when none closed. */
  medianHoursToAuthoritativeAnswer: number | null
  openQuestionTasks: number
  reopenedQuestionTasks: number
  openKnowledgeRepairs: number
  /** Per published theme: distinct askers in the 30 days before vs after the topic's first use. null = not measurable yet. */
  repeatsAroundPublication: Array<{ theme: string; before: number; after: number | null; firstUsedAt: string }>
  /** Phase 2 (wave 159 ZD3): each published FAQ answer, measured in equal windows around its publication (measureFaqAnswers). */
  faqAnswers: FaqAnswerMeasurement[]
  blindSpots: string[]
}

/**
 * The per-tenant reader F3 asks for. Reads only this tenant's rows; every unmeasurable number is null with a blind spot.
 * Mounted on no new dashboard: the integrator wires it into the Command Center results field (lane notes, Outside-lane).
 */
export async function readQuestionLoopMetrics(db: Db, a: { brokerageId: string; now?: Date }, deps: Pick<CustomerQuestionDeps, "readQuestions"> = {}): Promise<QuestionLoopMetrics> {
  const now = a.now ?? new Date()
  const out: QuestionLoopMetrics = { windowDays: QUESTION_TOPIC_FLOOR.windowDays, repeatAskersByTheme: {}, medianHoursToAuthoritativeAnswer: null, openQuestionTasks: 0, reopenedQuestionTasks: 0, openKnowledgeRepairs: 0, repeatsAroundPublication: [], faqAnswers: [], blindSpots: [] }
  const since = new Date(now.getTime() - QUESTION_TOPIC_FLOOR.windowDays * 86_400_000).toISOString()
  const read = await (deps.readQuestions ?? defaultReadQuestions)(db, { brokerageId: a.brokerageId, since })
  const rows = "error" in read ? [] : read.rows
  if ("error" in read) out.blindSpots.push(`questions not read (${read.error})`)
  const byTheme = new Map<string, Array<{ askerKey: string; at: string }>>()
  for (const r of rows) {
    const t = classifyQuestion(r.content)?.topic
    if (!t || !classifyPortalQuestion(r.content).topicEligible) continue
    byTheme.set(t, [...(byTheme.get(t) ?? []), { askerKey: r.askerKey, at: r.createdAt }])
  }
  for (const [t, list] of byTheme) out.repeatAskersByTheme[t] = new Set(list.map((x) => x.askerKey)).size
  const { data: tasks, error: tErr } = await db.from("tasks").select("status, tags, created_at, completed_at, source").eq("brokerage_id", a.brokerageId).in("source", ["portal_question", KNOWLEDGE_REPAIR_TASK_SOURCE]).gte("created_at", since).limit(2000)
  if (tErr) out.blindSpots.push(`question tasks not read (${tErr.message})`)
  const hours: number[] = []
  for (const t of (tasks ?? []) as Array<{ status: string | null; tags: string[] | null; created_at: string; completed_at: string | null; source: string }>) {
    if (t.source === KNOWLEDGE_REPAIR_TASK_SOURCE) { if (t.status !== "completed") out.openKnowledgeRepairs++; continue }
    if (t.status !== "completed") out.openQuestionTasks++
    if ((t.tags ?? []).includes("pq_reopened")) out.reopenedQuestionTasks++
    if (t.status === "completed" && t.completed_at) { const h = (Date.parse(t.completed_at) - Date.parse(t.created_at)) / 3_600_000; if (Number.isFinite(h) && h >= 0) hours.push(h) }
  }
  if (hours.length) { const s = hours.sort((x, y) => x - y); out.medianHoursToAuthoritativeAnswer = Math.round((s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) * 10) / 10 }
  const { data: bank, error: bErr } = await db.from("content_topic_bank").select("id, raw_data").eq("brokerage_id", a.brokerageId).limit(500)
  if (bErr) out.blindSpots.push(`topic pool not read (${bErr.message})`)
  // BOTH SPELLINGS ARE ONE SUBJECT (lane 155F2, CLAUDE.md §6): a topic keyed `website_question:<lexicon>` (retired) and one keyed
  // `ti:customer_question:<theme>` (the one key) are read as the same subject; its first use is the earliest across them, and its
  // askers are every lexicon topic that maps to it.
  const ours = ((bank ?? []) as Array<{ id: string; raw_data: { dedup_key?: string } | null }>).filter((b) => subjectOfTopicKey(b.raw_data?.dedup_key) !== null)
  if (ours.length) {
    const { data: uses, error: uErr } = await db.from("content_topic_uses").select("topic_id, used_at").eq("brokerage_id", a.brokerageId).in("topic_id", ours.map((b) => b.id)).limit(2000)
    if (uErr) out.blindSpots.push(`topic uses not read (${uErr.message})`)
    const firstBySubject = new Map<string, string>()
    for (const b of ours) {
      const first = ((uses ?? []) as Array<{ topic_id: string; used_at: string | null }>).filter((u) => u.topic_id === b.id && u.used_at).map((u) => u.used_at as string).sort()[0]
      const subject = subjectOfTopicKey(b.raw_data?.dedup_key) as string
      if (first && (!firstBySubject.has(subject) || first < (firstBySubject.get(subject) as string))) firstBySubject.set(subject, first)
    }
    for (const [theme, first] of firstBySubject) {
      const list = [...byTheme.entries()].filter(([t]) => (QUESTION_TOPIC_THEME[t] ?? t) === theme).flatMap(([, l]) => l)
      const f = Date.parse(first)
      const before = new Set(list.filter((x) => Date.parse(x.at) < f && Date.parse(x.at) >= f - 30 * 86_400_000).map((x) => x.askerKey)).size
      const afterWindowClosed = now.getTime() - f >= 30 * 86_400_000
      const after = afterWindowClosed ? new Set(list.filter((x) => Date.parse(x.at) >= f && Date.parse(x.at) < f + 30 * 86_400_000).map((x) => x.askerKey)).size : null
      out.repeatsAroundPublication.push({ theme, before, after, firstUsedAt: first })
    }
  }
  const faq = await measureFaqAnswers(db, { brokerageId: a.brokerageId, now }, deps)
  out.faqAnswers = faq.answers
  out.blindSpots.push(...faq.errors)
  return out
}
