// lib/kernel/board-packet.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE BROKER BOARD PACKET — the owner's monthly one-pager, composed from the
// SAME ledgers the command center reads (no parallel metrics): production,
// pipeline, the AI team's measurable work, and where attention is needed.
// Delivered as PDF (owner rule — see board-packet-pdf.ts); stored to the
// documents bucket; broker admins notified with the link. Honest numbers only
// — every figure traces to rows in the month window; thin months say so.
// The markdown composer below is the pure, testable spec for that same data —
// see its own header for why it stays exported.

import { issueBucketObjectUrl } from "@/lib/storage/document-buckets"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

export interface BoardPacketData {
  brokerageName: string
  monthLabel: string
  newContacts: number
  activeListings: number
  closedCount: number
  closedVolumeCents: number
  showings: number
  openHouses: number
  aiCallsAnswered: number
  aiOutboundConnects: number
  aiBookings: number
  draftsUsed: number
  optOutsHonored: number
  /** Attribution-weighted marketing credit on closed deals (the existing
   *  marketing_attribution_credits engine — measured, never re-modeled here). */
  attributedGciCents: number
  attributedDeals: number
  /** AI TEAM INTELLIGENCE — the monthly learning-loop proof, composed by the
   *  ONE composer (lib/kernel/intelligence-report.ts). Only earned sections
   *  arrive here; absent/empty months render nothing (honest omission). */
  intelligence?: import("./intelligence-report").IntelligenceSection[]
  /** QUICKBOOKS RECONCILIATION (round 37) — OS ledgers vs OS-recorded exports
   *  for the packet month (lib/finance/qb-reconciliation). Present ONLY when
   *  the brokerage has QuickBooks connected AND the month had ledger rows —
   *  omit-when-empty, and the statement carries the not-a-live-pull honesty. */
  qbReconciliation?: {
    coveragePct: number | null
    totalRows: number
    exportedRows: number
    unexportedRows: number
    totalAmountUsd: number
    statement: string
  }
}

const money = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`

/**
 * PURE: the packet — plain markdown, honest with zeros.
 *
 * SUPERSEDED FOR PRODUCTION DELIVERY (owner rule: brokers get a PDF, not
 * markdown — see lib/kernel/board-packet-pdf.ts header). runBoardPackets below
 * builds BoardPacketData and hands it ONLY to renderBoardPacketPdf; this
 * function is never called on that path. It renders the identical section set
 * (Production, Pipeline, AI team month, AI Team Intelligence, QB
 * reconciliation, footer) — the survivor is missing nothing this composes.
 *
 * KEPT, NOT DELETED: scripts/intelligence-report-simulator.ts and
 * scripts/session-rails-simulator.ts assert the packet-composition RULES
 * (intelligence fusion, QB-reconciliation fields, honest-zero sections)
 * against this function's TEXT output — a markdown string is inspectable by
 * substring; a PDF is bytes from pdf-lib with no live text-extraction path
 * here. Deleting this and repointing those proofs at renderBoardPacketPdf
 * would trade an exact content assertion for a byte-length guess, which is a
 * proof getting blinder, not smaller (CLAUDE.md §2). So the pure composer
 * stays as the testable specification; the PDF renderer stays the sole
 * production consumer of the data it both describe.
 * @proofSeam pure spec kept for scripts/intelligence-report-simulator.ts and scripts/session-rails-simulator.ts; production path is renderBoardPacketPdf (lib/kernel/board-packet-pdf.ts)
 */
export function composeBoardPacketMarkdown(d: BoardPacketData): string {
  return [
    `# ${d.brokerageName} — Board Packet, ${d.monthLabel}`,
    ``,
    `## Production`,
    `- Closed: **${d.closedCount}** transaction${d.closedCount === 1 ? "" : "s"} · **${money(d.closedVolumeCents)}** volume`,
    `- Active listings: **${d.activeListings}**`,
    `- Showings: **${d.showings}** · Open houses held: **${d.openHouses}**`,
    ``,
    `## Pipeline`,
    `- New contacts this month: **${d.newContacts}**`,
    ``,
    `## The AI team's month (measured, not claimed)`,
    `- Inbound calls answered by the AI: **${d.aiCallsAnswered}**`,
    `- Outbound follow-up connects: **${d.aiOutboundConnects}**`,
    `- Appointments booked live on calls: **${d.aiBookings}**`,
    `- AI reply drafts your agents sent: **${d.draftsUsed}**`,
    `- Opt-outs honored immediately: **${d.optOutsHonored}** (compliance is a feature)`,
    `- Marketing-attributed closed commission: **${money(d.attributedGciCents)}** across **${d.attributedDeals}** deal${d.attributedDeals === 1 ? "" : "s"} (attribution-weighted)`,
    ...(d.intelligence && d.intelligence.length > 0
      ? [
          ``,
          `## AI Team Intelligence (proof the team is learning)`,
          // Promoter quotes are the payload, not the headline — the section's
          // lines carry the verbatims, quoted as written.
          ...d.intelligence.flatMap((s) => [
            `- **${s.title}** — ${s.headline}`,
            ...(s.id === "promoter_quotes" ? s.lines.map((l) => `  - ${l.value}`) : []),
          ]),
        ]
      : []),
    ...(d.qbReconciliation
      ? [
          ``,
          `## QuickBooks reconciliation (OS-recorded exports vs OS ledgers)`,
          `- Export coverage: **${d.qbReconciliation.coveragePct === null ? "—" : `${d.qbReconciliation.coveragePct}%`}** — ${d.qbReconciliation.exportedRows}/${d.qbReconciliation.totalRows} ledger rows, $${Math.round(d.qbReconciliation.totalAmountUsd).toLocaleString("en-US")} on the OS side${d.qbReconciliation.unexportedRows > 0 ? ` · **${d.qbReconciliation.unexportedRows} unexported**` : ""}`,
          `- ${d.qbReconciliation.statement}`,
        ]
      : []),
    ``,
    `---`,
    `*Composed automatically from the operating ledgers — every number traces to records in the ${d.monthLabel} window.*`,
  ].join("\n")
}

export interface BoardPacketResult { brokerages: number; packets: number; errors: number }

/** Monthly runner: one packet per active brokerage → documents bucket +
 *  broker-admin notification. Deduped per brokerage per month. */
export async function runBoardPackets(svc: any, now: Date = new Date()): Promise<BoardPacketResult> {
  const r: BoardPacketResult = { brokerages: 0, packets: 0, errors: 0 }
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1))
  const monthLabel = start.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
  const sISO = start.toISOString(), eISO = end.toISOString()

  const { data: brokerages } = await svc.from("brokerages").select("id, name").limit(2000)
  for (const b of (brokerages ?? []) as any[]) {
    r.brokerages += 1
    try {
      // Delivered as PDF (owner rule) — pdf-lib composition, serverless-safe.
      const path = `board-packets/${b.id}/${sISO.slice(0, 7)}.pdf`
      const { data: existing } = await svc.storage.from("documents").list(`board-packets/${b.id}`, { search: `${sISO.slice(0, 7)}.pdf` })
      if ((existing ?? []).some((f: any) => f.name === `${sISO.slice(0, 7)}.pdf`)) continue

      const cnt = async (q: any) => ((await q) as any)?.count ?? 0
      const [newContacts, activeListings, showings, openHouses, aiCalls, aiOut, aiBookings, draftsUsed, optOuts, closedRows, creditRows] = await Promise.all([
        cnt(svc.from("contacts").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).gte("created_at", sISO).lt("created_at", eISO)),
        cnt(svc.from("listings").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).is("deleted_at", null).in("lifecycle_stage", ["COMING_SOON_ACTIVE", "MLS_ACTIVE", "OPEN_HOUSE_MARKETING", "OPEN_HOUSE_EVENT", "SHOWINGS_ACTIVE", "OFFERS_RECEIVED", "NEGOTIATION"])),
        cnt(svc.from("showings").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).gte("created_at", sISO).lt("created_at", eISO)),
        cnt(svc.from("open_house_events").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).gte("event_date", sISO.slice(0, 10)).lt("event_date", eISO.slice(0, 10))),
        cnt(svc.from("voice_calls").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).eq("direction", "inbound").gte("started_at", sISO).lt("started_at", eISO)),
        cnt(svc.from("voice_calls").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).eq("direction", "outbound").eq("status", "completed").gte("started_at", sISO).lt("started_at", eISO)),
        cnt(svc.from("showings").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).ilike("notes", "%AI receptionist%").gte("created_at", sISO).lt("created_at", eISO)),
        cnt(svc.from("ai_message_drafts").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).in("status", ["accepted", "sent", "edited"]).gte("created_at", sISO).lt("created_at", eISO)),
        cnt(svc.from("voice_calls").select("id", { count: "exact", head: true }).eq("brokerage_id", b.id).eq("outcome", "opt_out").gte("started_at", sISO).lt("started_at", eISO)),
        svc.from("listings").select("sold_price").eq("brokerage_id", b.id).not("sold_date", "is", null).gte("sold_date", sISO.slice(0, 10)).lt("sold_date", eISO.slice(0, 10)).limit(1000),
        // REALIZED commission, ONE model (wave 152, lane 152K — 152B outside-lane 2): this read summed every model's
        // rows (4× per deal) and in-escrow deals credited at the estimate. THE read: roi-ledger loadRealizedAttributionCredits.
        import("@/lib/intelligence/roi-ledger").then((m) => m.loadRealizedAttributionCredits(svc, b.id, { sinceIso: sISO, beforeIso: eISO })),
      ])
      const closed = ((closedRows as any)?.data ?? []) as Array<{ sold_price: number | null }>
      if (!creditRows.ok) console.error("[board-packet]", creditRows.error)
      const credits = creditRows.ok ? creditRows.rows : []
      const packetData: BoardPacketData = {
        brokerageName: b.name ?? "Brokerage", monthLabel,
        newContacts, activeListings, showings, openHouses,
        aiCallsAnswered: aiCalls, aiOutboundConnects: aiOut, aiBookings, draftsUsed, optOutsHonored: optOuts,
        closedCount: closed.length,
        closedVolumeCents: closed.reduce((a, l) => a + Math.round(Number(l.sold_price ?? 0) * 100), 0),
        attributedGciCents: credits.reduce((a, c) => a + Math.round(Number(c.credit_dollars ?? 0) * 100), 0),
        attributedDeals: new Set(credits.map((c) => c.transaction_id).filter(Boolean)).size,
      }
      // AI TEAM INTELLIGENCE — the SAME pure composer the owner page renders
      // (one implementation, two surfaces). Best-effort: a hiccup here never
      // blocks the packet; empty months simply omit the section.
      try {
        const { loadIntelligenceFacts, composeIntelligenceReport } = await import("./intelligence-report")
        const report = composeIntelligenceReport(await loadIntelligenceFacts(svc, b.id, sISO.slice(0, 7)))
        if (report.sections.length > 0) packetData.intelligence = report.sections
      } catch { /* intelligence section is additive */ }
      // QUICKBOOKS RECONCILIATION (round 37) — the packet month's OS ledgers vs
      // the OS-recorded export log. OMIT-WHEN-EMPTY: only a brokerage with
      // QuickBooks connected AND ledger rows in the month gets the section; the
      // statement carries the "not a live QuickBooks pull" honesty. Best-effort.
      try {
        const { loadBrokerageQbReconciliation } = await import("@/lib/finance/qb-reconciliation")
        const recon = await loadBrokerageQbReconciliation(svc, {
          brokerageId: b.id, periodStart: sISO, periodEnd: eISO, periodLabel: monthLabel,
        })
        if (recon.connected === true && recon.totals.totalRows > 0) {
          packetData.qbReconciliation = {
            coveragePct: recon.totals.coveragePct,
            totalRows: recon.totals.totalRows,
            exportedRows: recon.totals.exportedRows,
            unexportedRows: recon.totals.unexportedRows,
            totalAmountUsd: recon.totals.totalAmount,
            statement: recon.statement,
          }
        }
      } catch { /* reconciliation section is additive */ }
      const { renderBoardPacketPdf } = await import("./board-packet-pdf")
      const pdf = await renderBoardPacketPdf(packetData)
      const { error: upErr } = await svc.storage.from("documents")
        .upload(path, Buffer.from(pdf), { contentType: "application/pdf", upsert: false })
      if (upErr) { r.errors += 1; continue }
      // THE PACKET IS BROKERAGE FINANCIALS — production, pipeline, attributed GCI
      // and a QuickBooks reconciliation — and this URL is MAILED into an admin
      // notification. getPublicUrl would put a permanent, unauthenticated,
      // never-expiring link to that in a notification body. One issuer, and it
      // FAILS CLOSED: no signed URL → the packet is an error, not a public link.
      const issued = await issueBucketObjectUrl(svc as any, { bucket: "documents", objectPath: path })
      if (!issued.ok) {
        console.error(`[board-packet] ${b.id}: ${issued.reason}`)
        r.errors += 1
        continue
      }
      // Wave 154 (lane 154M): issued.url is the packet's `docref://` REFERENCE, not a bearer link. The notification carries
      // the session-gated open door (sign-in, tenant admin roster — lib/storage/signed-doc-url.ts DOCUMENT_DOOR_PATH_KINDS).
      const { documentOpenHref } = await import("@/lib/storage/signed-doc-url")
      const packetUrl = documentOpenHref(issued.url) ?? issued.url

      // WAVE 159 (lane 159A1 — reach audit §7.2 "the board packet goes tenant-wide to office brokers"; Q33 "owners tenant wide,
      // brokers per location"): the packet is the WHOLE tenant's production, attributed GCI and reconciliation, and it was
      // announced to the first five finance-tier user types — office brokers of a multi-office tenant included. It is announced
      // now only to those whose reach is the whole tenant (lane 159A0's list scope, kind "tenant"). A roster that cannot be read
      // rings nobody's bell (the packet is stored; the error is counted), never the wrong people's.
      const { data: admins, error: adminsErr } = await svc.from("users").select("id, user_type")
        .eq("brokerage_id", b.id).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(50)
      if (adminsErr) { console.error(`[board-packet] ${b.id}: the leadership roster could not be read — no one was notified`); r.errors += 1 }
      const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
      const readers: Array<{ id: string }> = []
      for (const u of (adminsErr ? [] : admins ?? []) as Array<{ id: string; user_type: string | null }>) {
        if (readers.length >= 5) break
        const reach = await resolveAgentWorkListScope(svc, { userId: u.id, brokerageId: b.id, userType: u.user_type })
        if (reach.ok && reach.scope.kind === "tenant") readers.push({ id: u.id })
      }
      for (const u of readers) {
        const { error: notifyError } = await svc.from("notifications").insert({
          user_id: u.id, brokerage_id: b.id, type: "board_packet_ready",
          title: `Your ${monthLabel} board packet is ready`,
          body: `Production, pipeline, and the AI team's measurable month — ${packetUrl}`,
          priority: "medium", channel: "in_app", is_read: false,
        }).then(undefined, () => {})
        if (notifyError) console.warn("[board-packet.ts] notifications insert refused — the bell will not ring:", notifyError.message)
      }
      // The packet as a VIDEO — the AI team presents the month (PartnersMeetingReel
      // composition reused; earned cards + attribution receipts). Best-effort:
      // a render-queue hiccup never blocks the PDF.
      try {
        const { queueBoardPacketReel } = await import("./board-packet-reel")
        await queueBoardPacketReel(svc, { brokerageId: b.id, monthStartIso: eISO, data: packetData })
      } catch { /* reel is additive */ }
      r.packets += 1
    } catch { r.errors += 1 }
  }
  return r
}
