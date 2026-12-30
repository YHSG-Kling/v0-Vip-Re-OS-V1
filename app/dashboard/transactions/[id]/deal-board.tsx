/**
 * THE SIGNED DEAL AT A GLANCE (wave 160, pilot A). While a deal is under contract this board leads the page: every contingency
 * with its deadline, owner, status and evidence; the next action for each party; the money timeline; and the documents with who
 * has signed. Read-only: a signed deal offers no showing and no new-contract action. Server component; every read is pinned to
 * the deal's brokerage, and a read that fails says so instead of showing an empty list as "nothing open".
 */
import { createClient } from "@/lib/supabase/server"
import { DEAL_CONTINGENCY_COLUMNS, dealContingencyStates, underContractLabel } from "@/lib/transactions/contingency-deadlines"
import type { ReactNode } from "react"

type Row = Record<string, any>
type Tone = "late" | "soon" | "open" | "done" | "gap"

const day = (v: string | null | undefined) => (v ? new Date(`${v.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null)
const money = (v: unknown) => (v === null || v === undefined || v === "" ? null : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(v)))
const words = (v: string) => v.replace(/^contingency_/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()).replace(/\bHoa\b|\bhoa\b/i, "HOA")
const daysTo = (v: string, today: string) => Math.round((Date.parse(v.slice(0, 10)) - Date.parse(today)) / 86_400_000)
const when = (v: string, today: string) => { const n = daysTo(v, today); return n < 0 ? `${-n} ${n === -1 ? "day" : "days"} overdue` : n === 0 ? "due today" : `${n} ${n === 1 ? "day" : "days"} left` }

const TONE: Record<Tone, string> = {
  late: "bg-red-50 text-red-800 border-red-300",
  soon: "bg-amber-50 text-amber-900 border-amber-300",
  open: "bg-blue-50 text-blue-800 border-blue-200",
  done: "bg-green-50 text-green-800 border-green-300",
  gap: "bg-muted text-foreground border-border",
}
const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[tone]}`}>{children}</span>

const OWNER: Record<string, string> = {
  inspection: "Buyer and buyer's agent", appraisal: "Lender", financing: "Buyer and lender",
  home_sale: "Buyer", hoa_review: "Buyer", title_review: "Title company", insurance: "Buyer", survey: "Title company",
  lead_paint: "Buyer", well_septic: "Buyer and buyer's agent", attorney_review: "Buyer's attorney",
}
const EVIDENCE: Record<string, RegExp> = { inspection: /inspection/, appraisal: /appraisal/, financing: /commitment|loan_approval|clear_to_close/, title_review: /title/, hoa_review: /hoa|estoppel/, insurance: /insurance/, survey: /survey/ }

/** While a deal is under contract the working sections below the board are folded away, one tap from view. */
export function DealTools({ folded, children }: { folded: boolean; children: ReactNode }) {
  if (!folded) return <>{children}</>
  return (
    <details className="mx-4 sm:mx-6 mb-3 rounded-lg border border-border" data-deal-tools="">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Deal tools: closing team, insurance, disclosures, amendments, checklist and coordinator</summary>
      <div className="space-y-3 pb-3">{children}</div>
    </details>
  )
}

export async function DealBoard({ transactionId, brokerageId }: { transactionId: string; brokerageId: string }) {
  const db = await createClient()
  const [deal, deadlines, escrow, lender, documents] = await Promise.all([
    db.from("transactions").select(`id, offer_id, property_address, purchase_price, earnest_money, contract_date, close_date, contract_closing_date, estimated_close_date, ${DEAL_CONTINGENCY_COLUMNS}`).eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
    db.from("transaction_deadlines").select("id, deadline_type, deadline_date, extension_date, completed_at, status, source_document_id").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId),
    db.from("transaction_title_escrow").select("earnest_money_amount, earnest_money_held_by, earnest_money_received_date, title_company_name, escrow_company_name, title_commitment_date").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
    db.from("transaction_lenders").select("lender_name, appraisal_ordered_date, appraisal_completed_date, appraisal_value, clear_to_close_date, underwriting_status").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
    db.from("documents").select("id, classification, document_type, signature_completeness, created_at").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(30),
  ])
  const unread = [["the deal", deal], ["its dates", deadlines], ["escrow", escrow], ["the lender file", lender], ["documents", documents]].filter(([, r]) => (r as { error: unknown }).error).map(([n]) => n as string)
  const d = deal.data as unknown as Row | null
  if (!d) return <p role="alert" className="mx-4 sm:mx-6 my-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm">The deal could not be read, so no deadline on it is confirmed clear. Reload, or check the contract by hand.</p>

  const offer = d.offer_id ? await db.from("offers").select("earnest_money_due_at").eq("id", d.offer_id).eq("brokerage_id", brokerageId).maybeSingle() : null
  const today = new Date().toISOString().slice(0, 10)
  const title = (escrow.data ?? {}) as Row
  const loan = (lender.data ?? {}) as Row
  const docs = (documents.data ?? []) as Row[]
  const docName = (x: Row) => words(String(x.classification ?? x.document_type ?? "document"))

  const standard = dealContingencyStates(d).filter((c) => c.inContract || c.waived).map((c) => ({ key: c.kind as string, label: words(c.label), deadline: c.deadline, removedAt: c.removedAt, waived: c.waived, sourceId: null as string | null }))
  const extra = ((deadlines.data ?? []) as Row[]).filter((r) => String(r.deadline_type).startsWith("contingency_")).map((r) => ({ key: String(r.deadline_type).slice("contingency_".length), label: words(String(r.deadline_type)), deadline: (r.extension_date ?? r.deadline_date) as string | null, removedAt: (r.completed_at ?? null) as string | null, waived: r.status === "waived", sourceId: (r.source_document_id ?? null) as string | null }))
  const rows = [...standard, ...extra].map((c) => {
    const open = !c.removedAt && !c.waived
    const late = open && !!c.deadline && daysTo(c.deadline, today) < 0
    const tone: Tone = !open ? "done" : late ? "late" : !c.deadline ? "gap" : daysTo(c.deadline, today) <= 3 ? "soon" : "open"
    const proof = docs.find((x) => x.id === c.sourceId) ?? docs.find((x) => EVIDENCE[c.key]?.test(String(x.classification ?? x.document_type ?? "")))
    return { ...c, open, tone, proof, owner: OWNER[c.key] ?? "Your side", status: c.waived ? "Waived" : c.removedAt ? "Cleared" : late ? "Overdue" : "Open" }
  }).sort((a, b) => Number(b.open) - Number(a.open) || String(a.deadline ?? "9999").localeCompare(String(b.deadline ?? "9999")))

  const signatures = docs.map((x) => {
    const list = ((x.signature_completeness as { signatures?: Array<{ signer_name?: string | null; signer_role?: string | null; signed?: boolean }> } | null)?.signatures ?? [])
    const who = (s: { signer_name?: string | null; signer_role?: string | null }) => s.signer_name || s.signer_role || "a signer"
    const owed = list.filter((s) => s.signed !== true).map(who)
    return { id: x.id as string, name: docName(x), tone: (!list.length ? "gap" : owed.length ? "soon" : "done") as Tone, state: !list.length ? "Signatures not read" : owed.length ? `Waiting for ${owed.join(" and ")}` : `Signed by ${list.map(who).join(" and ")}` }
  })

  const closing = (d.contract_closing_date ?? d.close_date ?? d.estimated_close_date ?? null) as string | null
  const openRows = rows.filter((r) => r.open)
  const first = openRows[0]
  const of = (k: string) => openRows.find((r) => r.key === k)
  const by = (v: string | null | undefined) => (v ? ` by ${day(v)}` : "")
  const deposited = !!title.earnest_money_received_date
  const owedDocs = signatures.filter((s) => s.tone === "soon")
  const next: Array<[string, string]> = [
    ["You", first ? `${first.status === "Overdue" ? "File an extension or notice for" : "Record the removal of"} the ${first.label.toLowerCase()} contingency${by(first.deadline)}` : owedDocs.length ? `Collect signatures on the ${owedDocs[0].name.toLowerCase()}` : "Get the file ready for closing"],
    ["Buyer", !deposited ? `Deliver the earnest money${by(offer?.data?.earnest_money_due_at as string | undefined)}` : of("inspection") ? `Finish inspections and decide${by(of("inspection")!.deadline)}` : of("financing") ? "Send the lender what they ask for" : "Arrange funds and insurance for closing"],
    ["Seller", of("inspection") ? "Answer any repair request after the inspection" : of("appraisal") ? "Give the appraiser access" : "Prepare to sign and hand over at closing"],
    ["Lender", !loan.lender_name ? "No lender is on the file yet" : !loan.appraisal_completed_date && of("appraisal") ? `Deliver the appraisal${by(of("appraisal")!.deadline)}` : of("financing") ? `Issue the loan commitment${by(of("financing")!.deadline)}` : !loan.clear_to_close_date ? "Issue clear to close" : "Send closing instructions"],
    ["Title", !(title.title_company_name ?? title.escrow_company_name) ? "No title company is on the file yet" : !title.title_commitment_date ? "Issue the title commitment" : "Prepare the settlement statement"],
  ]

  const emDue = offer?.data?.earnest_money_due_at as string | undefined
  const cash: Array<{ label: string; main: string; note: string; tone: Tone }> = [
    { label: "Earnest money", main: money(title.earnest_money_amount ?? d.earnest_money) ?? "Amount not recorded", tone: deposited ? "done" : emDue && daysTo(emDue, today) < 0 ? "late" : "soon",
      note: deposited ? `Held by ${title.earnest_money_held_by ?? "an unnamed holder"}, received ${day(title.earnest_money_received_date)}` : emDue ? `Due ${day(emDue)}, not recorded as received` : "Not recorded as received" },
    { label: "Appraisal", main: money(loan.appraisal_value) ?? (loan.appraisal_completed_date ? "Completed" : loan.appraisal_ordered_date ? "Ordered" : "Not ordered"), tone: loan.appraisal_completed_date || d.appraisal_contingency_removed_at ? "done" : of("appraisal")?.tone ?? "gap",
      note: loan.appraisal_completed_date ? `Completed ${day(loan.appraisal_completed_date)}` : loan.appraisal_ordered_date ? `Ordered ${day(loan.appraisal_ordered_date)}` : of("appraisal")?.deadline ? `Contingency ends ${day(of("appraisal")!.deadline)}` : "No order recorded" },
    { label: "Financing", main: loan.clear_to_close_date ? "Clear to close" : d.financing_contingency_removed_at ? "Committed" : "Not committed", tone: loan.clear_to_close_date || d.financing_contingency_removed_at ? "done" : of("financing")?.tone ?? "gap",
      note: [loan.lender_name, loan.underwriting_status ? `underwriting ${words(String(loan.underwriting_status)).toLowerCase()}` : null, of("financing")?.deadline ? `commitment due ${day(of("financing")!.deadline)}` : null].filter(Boolean).join(", ") || "No lender recorded" },
    { label: "Closing", main: day(closing) ?? "No date", note: closing ? when(closing, today) : "Record the closing date", tone: closing ? (daysTo(closing, today) < 0 ? "late" : "open") : "gap" },
  ]

  const head = first ? `${first.status === "Overdue" ? "Overdue" : "Next"}: ${first.label.toLowerCase()} contingency${first.deadline ? `, ${day(first.deadline)} (${when(first.deadline, today)})` : ", no date recorded"}` : rows.length ? "Every contingency is cleared. Next: closing." : "No contingencies are recorded on this deal."
  const label = underContractLabel(d as never)

  return (
    <section aria-label="Deal status" data-deal-board="" className="px-4 sm:px-6 py-4 space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-balance">{d.property_address ?? "This deal"}</h1>
            {label && <Pill tone="open">{label}</Pill>}
          </div>
          <p className="text-sm text-muted-foreground">{[money(d.purchase_price), d.contract_date ? `signed ${day(d.contract_date)}` : null, closing ? `closing ${day(closing)}` : null].filter(Boolean).join(" · ")}</p>
        </div>
        <p className={`rounded-lg border-2 px-3 py-2 text-sm font-semibold ${TONE[first?.tone ?? "done"]}`}>{head}</p>
      </header>
      {unread.length > 0 && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">Could not read {unread.join(", ")}. What is missing below is unknown, not clear.</p>}

      <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="rounded-lg border border-border overflow-hidden min-w-0">
          <h2 className="border-b border-border px-3 py-2 text-sm font-semibold">Contingencies ({openRows.length} open)</h2>
          {rows.length === 0 ? <p className="p-3 text-sm text-muted-foreground">None recorded.</p> : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={`${r.key}-${r.deadline}`} data-contingency={r.key} className="grid gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-center sm:gap-3">
                  <div><p className="text-sm font-semibold">{r.label}</p><p className="text-xs text-muted-foreground">{r.owner}</p></div>
                  <p className="text-sm">{r.removedAt ? `Cleared ${day(r.removedAt)}` : r.deadline ? <>{day(r.deadline)} <span className="text-muted-foreground">{r.open ? when(r.deadline, today) : ""}</span></> : "No date recorded"}</p>
                  <p className="text-sm text-muted-foreground">{r.proof ? `Evidence: ${docName(r.proof).toLowerCase()} on file` : r.removedAt ? "Removal recorded, no document" : "No evidence on file"}</p>
                  <div className="justify-self-start sm:justify-self-end"><Pill tone={r.tone}>{r.status}</Pill></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-lg border border-border min-w-0">
          <h2 className="border-b border-border px-3 py-2 text-sm font-semibold">Next action, by party</h2>
          <dl className="divide-y divide-border">
            {next.map(([who, what]) => <div key={who} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 px-3 py-2 text-sm"><dt className="font-semibold">{who}</dt><dd>{what}</dd></div>)}
          </dl>
        </div>
      </div>

      <div className="rounded-lg border border-border">
        <h2 className="border-b border-border px-3 py-2 text-sm font-semibold">Money</h2>
        <ol className="grid divide-y divide-border sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
          {cash.map((m) => (
            <li key={m.label} className="px-3 py-2.5">
              <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{m.label}</p><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full border ${TONE[m.tone]}`} /></div>
              <p className="text-base font-semibold">{m.main}</p>
              <p className="text-xs text-muted-foreground">{m.note}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="rounded-lg border border-border">
        <h2 className="border-b border-border px-3 py-2 text-sm font-semibold">Documents and signatures</h2>
        {signatures.length === 0 ? <p className="p-3 text-sm text-muted-foreground">No documents are filed on this deal.</p> : (
          <ul className="divide-y divide-border">
            {signatures.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span className="font-medium">{s.name}</span><Pill tone={s.tone}>{s.state}</Pill></li>)}
          </ul>
        )}
      </div>
    </section>
  )
}
