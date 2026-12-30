/**
 * lib/home-value/calendar-gate.ts — THE ONE CALENDAR RULE FOR HOME-VALUE PAGES (owner, OI-W160-5: "the user shouldn't be able to
 * create a home value lead magnet until they connect their calendar"). Asked by every door that creates, publishes or resumes a
 * page that takes a home-value request, BEFORE anything is spent. "Readable" means the receiving agent's linked Google or
 * Microsoft calendar answered just now; anything else — no link, a refused read, an unreadable agent row — is a refusal.
 */
export const CALENDAR_CONNECT_HREF = "/settings/connections"
export const CALENDAR_REQUIRED = `Connect your Google or Microsoft calendar first so homeowners can book a time with you. The agent who receives this page's appointments does it in Settings → Connections (${CALENDAR_CONNECT_HREF}).`

/** @proofSeam the shape of the linked-calendar read; production is linkedCalendarReadable. */
export type CalendarReadable = (agentUserId: string | null, brokerageId: string) => Promise<boolean>

export const linkedCalendarReadable: CalendarReadable = async (agentUserId) => {
  if (!agentUserId) return false
  try {
    const { getBusyViaPersonal } = await import("@/lib/providers/calendar/personal-calendar")
    const now = Date.now()
    const read = await getBusyViaPersonal(agentUserId, { startDate: new Date(now).toISOString(), endDate: new Date(now + 86_400_000).toISOString() })
    return !!read?.success
  } catch (e) {
    console.error("[calendar-gate] calendar read threw:", e instanceof Error ? e.message : String(e))
    return false
  }
}

/** A custom form that asks for a property address IS a home-value page: every submission becomes a valuation request. */
export const asksForAnAddress = (fields: unknown): boolean => Array.isArray(fields) && fields.some((f) => (f as { name?: unknown } | null)?.name === "property_address")

export async function homeValueCalendarGate(
  db: { from: (t: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any -- any supabase client
  owner: { brokerageId: string; agentId: string | null },
  readable: CalendarReadable = linkedCalendarReadable,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!owner.agentId) return { ok: false, error: CALENDAR_REQUIRED }
  const { data, error } = await db.from("agents").select("user_id, is_active").eq("id", owner.agentId).eq("brokerage_id", owner.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The calendar connection could not be checked, so nothing was changed. Try again in a moment." }
  const agent = data as { user_id: string | null; is_active: boolean | null } | null
  if (!agent || agent.is_active === false) return { ok: false, error: CALENDAR_REQUIRED }
  return (await readable(agent.user_id, owner.brokerageId)) ? { ok: true } : { ok: false, error: CALENDAR_REQUIRED }
}
