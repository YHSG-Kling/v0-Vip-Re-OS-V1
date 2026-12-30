/**
 * WAVE 160 TZC — what a held piece's ORIGINAL caller required, persisted on the send and asked again before the automatic
 * re-send (replaying the dispatch alone would skip it). A send that persisted none is never re-sent automatically.
 */
export type MailRetryPrecondition =
  | { kind: "agent_client_message"; messageId: string }
  | { kind: "pre_listing_kit"; bookingId: string | null; contactId: string }
  | { kind: "campaign_bundle"; bundleId: string; presetId: string }
  /** The caller re-runs the send itself (a bundle follow-on task): the recovery pass leaves it alone. */
  | { kind: "caller_retries" }

export type StillWanted = { ok: true } | { ok: false; why: string } | { ok: false; unread: string }

export const retryPreconditionOf = (metadata: unknown): MailRetryPrecondition | null =>
  ((metadata as { retry_precondition?: MailRetryPrecondition } | undefined)?.retry_precondition) ?? null

type Svc = { from: (table: string) => any }

export async function mailStillWanted(svc: Svc, brokerageId: string, p: MailRetryPrecondition): Promise<StillWanted> {
  const read = (table: string, columns: string, id: string) => svc.from(table).select(columns).eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
  if (p.kind === "agent_client_message") {
    const { data, error } = await read("agent_client_messages", "status", p.messageId)
    if (error) return { ok: false, unread: error.message }
    return (data as { status?: string } | null)?.status === "failed" ? { ok: true } : { ok: false, why: "the message it belongs to was withdrawn or already handled" }
  }
  if (p.kind === "pre_listing_kit") {
    const [bk, ct] = await Promise.all([
      p.bookingId ? read("calendar_events", "status, metadata", p.bookingId) : Promise.resolve({ data: null, error: null }),
      read("contacts", "direct_mail_opt_out, opted_out_at", p.contactId),
    ])
    if (bk.error || ct.error) return { ok: false, unread: (bk.error ?? ct.error).message }
    const b = bk.data as { status?: string | null; metadata?: Record<string, unknown> | null } | null
    const c = ct.data as { direct_mail_opt_out?: boolean | null; opted_out_at?: string | null } | null
    const { preListingKitStillWanted } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
    const wanted = preListingKitStillWanted({ bookingFound: !!b, bookingStatus: b?.status ?? null, bookingCancelledFlag: (b?.metadata ?? {}).cancelled === true, contactDirectMailOptOut: c?.direct_mail_opt_out === true, contactOptedOutAt: c?.opted_out_at ?? null })
    return wanted.ok ? { ok: true } : { ok: false, why: wanted.reason.replace(/_/g, " ") }
  }
  if (p.kind === "campaign_bundle") {
    const [bundle, preset] = await Promise.all([read("campaign_bundles", "is_active", p.bundleId), read("direct_mail_presets", "is_active", p.presetId)])
    if (bundle.error || preset.error) return { ok: false, unread: (bundle.error ?? preset.error).message }
    if (!(bundle.data as { is_active?: boolean } | null)?.is_active) return { ok: false, why: "the bundle was turned off" }
    return (preset.data as { is_active?: boolean } | null)?.is_active ? { ok: true } : { ok: false, why: "the piece was turned off" }
  }
  return { ok: false, why: "its caller re-runs it" }
}
