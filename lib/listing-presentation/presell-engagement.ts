/**
 * lib/listing-presentation/presell-engagement.ts — WAVE 157 (lane 157M.3, owner ruling 6).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * WHAT THE SELLER ACTUALLY DID WITH THE PRESELL — read only from what a provider or the product RECORDED, each at its real
 * confidence, for the agent's appointment desk (app/actions/listing-appointment-copilot.ts → the co-pilot panel).
 *
 *   accepted  — our sender receipt: the provider took the message (presentation_sections.body.email_delivery.ok + message_id).
 *               "Accepted" is not "delivered" and is never shown as such.
 *   delivered — the provider REPORTED delivery to the mailbox (email_tracking 'delivered' keyed on our message id). Not "read".
 *   opened    — the provider reported an open. WEAK evidence (image proxies and privacy features fire it) and labelled so.
 *   clicked   — the provider reported a click on a link in THAT email: a video click when the URL is the reel's link, a portal
 *               click when it is the plan page. STRONGER evidence.
 *   portal    — the seller's own portal view of the section (presentation_sections.viewed_at, written by the plan page).
 *   replied   — an inbound message from the seller after the first part went. The questions are QUOTED from their own words
 *               (sentences ending in "?"); nothing is inferred about mood or intent.
 * No reach number is fabricated: a figure nobody recorded is absent, and a refused read makes the whole answer "not measured"
 * (null), never zero.
 */
type Client = { from: (t: string) => any }

export type EngagementConfidence = "sender_receipt" | "provider_reported" | "weak" | "strong" | "observed"

export interface SectionEngagement {
  sectionKey: string
  title: string
  status: string
  accepted: { at: string; messageId: string | null; confidence: "sender_receipt" } | null
  delivered: { at: string; confidence: "provider_reported" } | null
  opened: { at: string; confidence: "weak" } | null
  clicked: { at: string; kind: "video" | "portal" | "link"; confidence: "strong" } | null
  portalViewedAt: string | null
  /** What rode the touch: the reel, an authorized alternate (and which), or nothing recorded. */
  video: { state: string; alternate: string | null } | null
}

export interface SellerQuestion { at: string; question: string }

export interface PresellEngagement {
  sections: SectionEngagement[]
  /** Counts over the sections, each at its own confidence — never summed into one "reach" figure. */
  counts: { accepted: number; providerDelivered: number; opened: number; clicked: number; videoClicks: number; portalViewed: number; replies: number }
  questions: SellerQuestion[]
  blindSpots: string[]
}

interface SectionRow { section_key: string; title: string | null; status: string; viewed_at: string | null; body: Record<string, unknown> | null }
interface TrackingRow { event_type: string; event_at: string | null; url: string | null; metadata: Record<string, unknown> | null }
interface InboundRow { created_at: string; body: string | null }

const providerId = (id: string | null | undefined) => (id ? String(id).split(".")[0] : null)

/** PURE — the seller's own questions, quoted. A sentence counts only when the seller ended it with "?". */
export function quoteSellerQuestions(inbound: InboundRow[], max = 6): SellerQuestion[] {
  const out: SellerQuestion[] = []
  for (const m of inbound) {
    // Drop quoted history (lines starting with ">") and an "On … wrote:" tail, so we quote THEIR words, not ours.
    const own = String(m.body ?? "").split(/\nOn .{0,200}wrote:/)[0].split("\n").filter((l) => !l.trim().startsWith(">")).join(" ")
    for (const q of own.match(/[^.!?\n]{3,280}\?/g) ?? []) {
      const t = q.trim()
      if (t && !out.some((x) => x.question === t)) out.push({ at: m.created_at, question: t })
      if (out.length >= max) return out
    }
  }
  return out
}

/** PURE — fold the recorded facts into the desk's view. */
export function summarizePresellEngagement(sections: SectionRow[], tracking: TrackingRow[], inbound: InboundRow[], portalBase: string | null): PresellEngagement {
  const out: SectionEngagement[] = sections.map((s) => {
    const ed = (s.body?.email_delivery ?? null) as { ok?: boolean; attempted_at?: string; message_id?: string | null; video?: { state?: string; alternate?: string | null } | null } | null
    const mid = providerId(ed?.message_id ?? null)
    const mine = mid ? tracking.filter((t) => providerId(String(t.metadata?.sg_message_id ?? "")) === mid) : []
    const first = (type: string) => mine.filter((t) => t.event_type === type && t.event_at).map((t) => t.event_at as string).sort()[0] ?? null
    const click = mine.filter((t) => t.event_type === "click" && t.event_at).sort((a, b) => String(a.event_at).localeCompare(String(b.event_at)))[0] ?? null
    const kind: "video" | "portal" | "link" = !click?.url ? "link" : portalBase && click.url.startsWith(portalBase) ? "portal" : ed?.video?.state === "reel_sent" ? "video" : "link"
    return {
      sectionKey: s.section_key, title: s.title ?? s.section_key, status: s.status,
      accepted: ed?.ok && ed.attempted_at ? { at: ed.attempted_at, messageId: ed.message_id ?? null, confidence: "sender_receipt" } : null,
      delivered: first("delivered") ? { at: first("delivered")!, confidence: "provider_reported" } : null,
      opened: first("open") ? { at: first("open")!, confidence: "weak" } : null,
      clicked: click?.event_at ? { at: click.event_at, kind, confidence: "strong" } : null,
      portalViewedAt: s.viewed_at,
      video: ed?.video ? { state: String(ed.video.state ?? ""), alternate: ed.video.alternate ?? null } : null,
    }
  })
  const questions = quoteSellerQuestions(inbound)
  return {
    sections: out,
    counts: {
      accepted: out.filter((s) => s.accepted).length,
      providerDelivered: out.filter((s) => s.delivered).length,
      opened: out.filter((s) => s.opened).length,
      clicked: out.filter((s) => s.clicked).length,
      videoClicks: out.filter((s) => s.clicked?.kind === "video").length,
      portalViewed: out.filter((s) => s.portalViewedAt).length,
      replies: inbound.length,
    },
    questions,
    blindSpots: [
      "an open is weak evidence (mail privacy features and image proxies fire it); it is shown, never counted as read",
      "delivered means the provider reported it reached the mailbox — not that it was read",
      ...(out.some((s) => s.accepted && !s.accepted.messageId) ? ["a part sent without a provider id cannot be matched to its opens or clicks"] : []),
    ],
  }
}

/**
 * The desk's read, through the CALLER's client (the agent's session client in the co-pilot — RLS decides what they may see).
 * Returns null when any read is refused: "not measured" is never rendered as "the seller ignored you".
 */
export async function readPresellEngagement(client: Client, presentationId: string): Promise<PresellEngagement | null> {
  const { data: pres, error: pErr } = await client.from("listing_presentations").select("id, brokerage_id, contact_id").eq("id", presentationId).maybeSingle()
  if (pErr || !pres) return null
  const { data: secs, error: sErr } = await client.from("presentation_sections").select("section_key, title, status, viewed_at, body").eq("presentation_id", presentationId).order("section_order")
  if (sErr) return null
  const sections = (secs ?? []) as SectionRow[]
  const sentAts = sections.map((s) => (s.body?.email_delivery as { attempted_at?: string } | undefined)?.attempted_at).filter((x): x is string => !!x).sort()
  let tracking: TrackingRow[] = []
  let inbound: InboundRow[] = []
  const contactId = (pres as { contact_id?: string | null }).contact_id ?? null
  const brokerageId = (pres as { brokerage_id?: string | null }).brokerage_id ?? null
  if (contactId && brokerageId && sentAts.length) {
    const { data: t, error: tErr } = await client.from("email_tracking").select("event_type, event_at, url, metadata").eq("brokerage_id", brokerageId).eq("contact_id", contactId).gte("event_at", sentAts[0])
    if (tErr) return null
    tracking = (t ?? []) as TrackingRow[]
    const { data: m, error: mErr } = await client.from("messages").select("created_at, body").eq("brokerage_id", brokerageId).eq("contact_id", contactId).eq("direction", "inbound").gte("created_at", sentAts[0]).order("created_at", { ascending: true }).limit(50)
    if (mErr) return null
    inbound = (m ?? []) as InboundRow[]
  }
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/portal/` : null
  return summarizePresellEngagement(sections, tracking, inbound, appUrl)
}
