/**
 * app/newsletters/newsletter-view.ts — pure words and shapes for the newsletter screen (wave 159 round QZ, lane FF).
 *
 * Nothing here reads a session, a tenant or the database. The screen (app/newsletters/newsletters-client.tsx) calls these
 * so that what it SAYS about an issue follows from the issue's own fields:
 *   · campaignTimingLine — a sent issue says "Sent <date>", never the future tense "Sends <date>";
 *   · storedIssueSections — the held issue's stored sections, opened for fixing (or a plain refusal, never an empty editor);
 *   · aiWritingUnavailableWords — the writer's typed "unavailable" result, in the server's words, so the wizard can say
 *     what happened and what the agent can do instead of a generic "problem on our side, try again".
 */
import { format } from "date-fns"

/** The one name of this screen — in the H1 and on the nav entry for /newsletters (app/config/navigation-config.ts). */
export const NEWSLETTERS_NAME = "Newsletters"

/** What a newsletter section carries on this screen (the writer's section shape, as the wizard edits it). */
export interface IssueSection {
  type: string
  title: string
  content: string
  ctaText?: string
  ctaUrl?: string
}

/**
 * The send clause of a campaign row, in the right tense: "Sent Dec 5, 2026 at 10:00 AM" for a sent issue, "Sends …" for
 * one still due, "Was due …" for one whose time has passed without a send. Null when no send time is recorded.
 */
export function campaignTimingLine(
  campaign: { status: string; send_date: string | null | undefined },
  now: Date = new Date(),
): string | null {
  if (!campaign.send_date) return null
  const at = new Date(campaign.send_date)
  if (Number.isNaN(at.getTime())) return null
  const when = format(at, "MMM d, yyyy 'at' h:mm a")
  if (campaign.status === "sent") return `Sent ${when}`
  return at.getTime() > now.getTime() ? `Sends ${when}` : `Was due ${when}`
}

/**
 * The sections of a STORED issue (newsletter_campaigns.content — the writer stores the section list as JSON), for the
 * "Open issue to fix" path. FAIL CLOSED: content that is not a readable section list is refused in words, so the editor
 * never opens empty over an issue that has content.
 */
export function storedIssueSections(content: unknown): { ok: true; sections: IssueSection[] } | { ok: false; reason: string } {
  let value: unknown = content
  if (typeof value === "string") {
    const text = value.trim()
    if (!text) return { ok: false, reason: "This issue has no stored content to open." }
    try {
      value = JSON.parse(text)
    } catch {
      return { ok: false, reason: "This issue's content is not stored as sections, so it cannot be opened for editing here." }
    }
  }
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { sections?: unknown }).sections)
      ? (value as { sections: unknown[] }).sections
      : null
  if (!list) return { ok: false, reason: "This issue's content is not stored as sections, so it cannot be opened for editing here." }
  const sections: IssueSection[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue
    const r = raw as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" ? v : "")
    const type = str(r.type) || str(r.section_type) || "Section"
    const section: IssueSection = { type, title: str(r.title), content: str(r.content) }
    if (str(r.ctaText)) section.ctaText = str(r.ctaText)
    if (str(r.ctaUrl)) section.ctaUrl = str(r.ctaUrl)
    sections.push(section)
  }
  if (sections.length === 0) return { ok: false, reason: "This issue has no sections stored, so there is nothing to open." }
  return { ok: true, sections }
}

/**
 * The writer's typed "AI writing is unavailable" result (app/actions/ai-newsletter.ts aiWriteNewsletterContent), as the
 * words to show. Null for any other result — including a success, which is never mistaken for this.
 */
export function aiWritingUnavailableWords(result: unknown): string | null {
  if (!result || typeof result !== "object") return null
  const r = result as { success?: unknown; unavailable?: unknown; error?: unknown }
  if (r.success !== false || r.unavailable !== true) return null
  return typeof r.error === "string" && r.error.trim()
    ? r.error
    : "AI writing isn't available on this workspace right now. Write the sections yourself, or try again later."
}

/** Sections the agent writes by hand, one per section picked in Step 2 — empty, so nothing pretends to be written. */
export function handWrittenSectionSeeds(sectionNames: readonly string[]): IssueSection[] {
  return sectionNames.map((name) => ({ type: name, title: name, content: "" }))
}

/** Step 3 is complete when every section has words in it and a subject line is set (a blank section is never sent). */
export function contentStepComplete(sections: readonly IssueSection[], subjectLine: string): boolean {
  return sections.length > 0 && sections.every((s) => s.content.trim().length > 0) && subjectLine.trim().length > 0
}
