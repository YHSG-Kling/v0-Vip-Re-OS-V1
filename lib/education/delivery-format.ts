// lib/education/delivery-format.ts
//
// DELIVERY FORMAT — baked into the business process: not every lesson should be a video. The FORMAT is
// chosen by the MATERIAL (an emotional/complex explainer earns a video; a procedural step-list is a
// checklist; a comparative decision is a guide), and for CONTACTS a format the PERSON STATED then wins
// (wave 145, owner ruling 18 — never their age group; the band→format DELIVERY_MATRIX is tombstoned in
// lib/kernel/education.ts). The VOICE follows the audience: a contact-facing video speaks in the AGENT's own
// voice; an agent-facing video in their ASSISTANT's voice. All pure — the authors set the channel from the
// material format; the delivery layer honours the person's stated format; the video renderer reads the voice.

import type { EducationFormat } from "@/lib/kernel/types"

/** Which authored materials genuinely warrant an explainer VIDEO — emotional, complex, or reassurance
 *  moments where a face + voice lands better than text. Everything else stays lighter-weight. */
const VIDEO_WORTHY = new Set<string>([
  // client — high-anxiety / emotional moments
  "buyer_offer_accepted", "buyer_appraisal_low", "persona_first_time", "persona_senior_downsizing", "persona_lifetime_equity", "seller_listing_live",
  // agent — orientation + skill demonstration
  "platform_tour", "working_with_managers", "negotiation_tactics", "persona_playbook",
])
/** Materials that are inherently a step-list. */
const CHECKLIST_WORTHY = new Set<string>([
  "buyer_closed", "seller_repairs", "buyer_inspection",
])

/**
 * PURE: the format a MATERIAL warrants, from its topic. Video for the emotional/complex moments,
 * checklist for procedural step-lists, guide for everything else (comparative/analytical prose).
 */
export function resolveMaterialFormat(input: { topicKey?: string | null; source?: string | null }): EducationFormat {
  // Wave 142 (lane 142G): a piece authored from repeated SUPPORT questions is a written answer — a guide (article channel),
  // never a video — whatever the topic key would otherwise say.
  if (input.source === "support") return "guide"
  const key = (input.topicKey ?? "").split(":").pop() ?? input.topicKey ?? ""
  if (VIDEO_WORTHY.has(key)) return "video"
  if (CHECKLIST_WORTHY.has(key)) return "checklist"
  return "guide"
}

/** PURE: learning_modules.channels for a format — only a video format renders on the video channel. */
export function channelsForFormat(fmt: EducationFormat): string[] {
  return fmt === "video" ? ["video"] : ["article"]
}

/**
 * PURE: the Academy's resource type for a module — the old academy_content `type` the /academy page counts ("sop" = SOPs &
 * Guides, "loom_link" = Video Training, "case_study" = Scripts & Templates) — read from the channels the writers above
 * produce. The inverse of app/actions/academy.ts getAcademyContent's own type filter (loom_link → video, the rest →
 * article). Wave 159 round QZ, lane FL: getAcademyContent returned channels[0] raw ("article" / "video"), a vocabulary the
 * page's three category counts never match, so every category read "Course being prepared" over published modules
 * (CLAUDE.md §6). A legacy value already in the old vocabulary passes through; no writer produces "case_study".
 */
export function academyResourceType(channels: readonly string[] | null | undefined): string {
  const first = (channels ?? [])[0]
  if (first === "video") return "loom_link"
  if (first === undefined || first === null || first === "article") return "sop"
  return first
}

/** Every EducationFormat as a value. A Record over the union, so a format added to lib/kernel/types.ts that is missing here
 *  fails the type check instead of silently leaving its Academy category out of isAuthoredAcademyType below. */
const EVERY_EDUCATION_FORMAT: Record<EducationFormat, true> = { video: true, guide: true, checklist: true, quiz: true }

/**
 * PURE: can a WRITER fill this Academy resource type? Derived from the writers' own channel rule (channelsForFormat over every
 * format, read back through academyResourceType), never listed by hand. Wave 159 round QZ, lane FP2 (review C P2-1): the
 * /academy "Scripts & Templates" card counted "case_study", which no writer produces, and told the agent a course was "being
 * prepared … once a manager publishes it" — a promise nothing could keep. A type no writer fills is not "being prepared".
 */
export function isAuthoredAcademyType(type: string | null | undefined): boolean {
  return (Object.keys(EVERY_EDUCATION_FORMAT) as EducationFormat[]).some((f) => academyResourceType(channelsForFormat(f)) === type)
}

/** PURE: the word a learner reads for an Academy resource type (the meta line under a resource's title), in the same vocabulary
 *  as academyResourceType above: "sop" is a guide, "loom_link" a video, "case_study" a script. */
export function academyResourceTypeWord(type: string | null | undefined): string {
  if (type === "loom_link" || type === "video") return "Video"
  if (type === "case_study") return "Script"
  if (type === "sop" || type === "article") return "Guide"
  return "Resource"
}

/**
 * PURE: WHO a learner is told wrote an Academy resource (wave 159 round QZ, lane FQ6). The /academy list printed
 * `created_by_name || "System"`, a field getAcademyContent never returned, so every resource read "by System", which is not an
 * author. In order: the authoring person's name (learning_modules.authored_by → users); else, for a module the brokerage owns
 * (learning_modules.brokerage_id set), the brokerage's own name, or "Your brokerage" when the name was not read; else the
 * platform's shared library. Never an invented person.
 */
export function academyAuthorLine(input: { authorName?: string | null; brokerageScoped?: boolean | null; tenantName?: string | null }): string {
  const person = String(input.authorName ?? "").trim()
  if (person) return person
  if (input.brokerageScoped) return String(input.tenantName ?? "").trim() || "Your brokerage"
  return "Platform library"
}

/** PURE: an image address the Academy may draw (a course cover, the tenant's logo): an https URL or a same-origin path, else
 *  null — the same rule the rail's brand tile applies to brokerages.logo_url (app/api/dashboard/badge-counts/route.ts). */
export function academyImageSrc(url: string | null | undefined): string | null {
  const u = String(url ?? "").trim()
  return /^https:\/\/|^\/(?!\/)/.test(u) ? u : null
}

/** PURE: is this a video-format module (the explainer-render pipeline consumes these). */
export function isVideoFormat(fmt: EducationFormat | null | undefined): boolean {
  return fmt === "video"
}

export type EduVoice = "agent_own" | "assistant"

/**
 * PURE: whose voice a video should speak in. A CONTACT-facing video (audience 'customer') uses the
 * AGENT's own cloned voice — it's their relationship; an AGENT-facing video uses the ASSISTANT voice.
 */
export function voiceForAudience(audienceRoles: string[] | null | undefined): EduVoice {
  return (audienceRoles ?? []).includes("customer") ? "agent_own" : "assistant"
}

/**
 * PURE: the DELIVERED format for a contact. A format the PERSON STATED (their channel-preference word, or their
 * accessibility preference — lib/contacts/accessibility-preferences.ts) wins; otherwise the material keeps its own
 * format. Wave 145 (owner ruling 18): this used to ADAPT the format to the contact's AGE BAND ("a video explainer
 * becomes a checklist for a 65+ contact") — an assumption about a person made from their birth year. No age is read.
 */
export function resolveContactDeliveryFormat(statedFormat: EducationFormat | null | undefined, materialFmt: EducationFormat): EducationFormat {
  return statedFormat ?? materialFmt
}
