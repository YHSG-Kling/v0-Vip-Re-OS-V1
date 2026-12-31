"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
// TOMBSTONE (orphan doctrine §1.3): `ExternalLink` was imported here and rendered
// NOWHERE. It had nothing to point at — `billing_invoices` carries exactly one URL
// column, `pdf_url` (verified live against hrvaqgvukzxfskkcrwbt; there is no
// hosted_invoice_url), and that link is already rendered by the SURVIVOR at
// invoice-history-table.tsx:135, the `Download` anchor with target="_blank". A second
// icon for the same single destination would be two spellings of one action (§6).
import { FileText, Download } from "lucide-react"

interface Invoice {
  id: string
  invoice_date: string
  amount_cents: number
  status: string
  pdf_url?: string | null
  /** The discount Stripe applied on this invoice (billing_invoices.discount_cents, m777 —
   *  written by the billing webhook from Stripe's own total_discount_amounts). amount_cents
   *  is already the discounted amount paid; this is shown beside it, never subtracted again. */
  discount_cents?: number | null
  /** Refunded and credited on this invoice (billing_invoices.refunded_cents, m1613 — recomputed by the billing webhook from the
   *  booked refunds). Shown beside the amount paid with the net it leaves, so the tenant sees what it actually paid. */
  refunded_cents?: number | null
}

/** "Refunded $X · net $Y", or nothing when nothing was refunded. */
function refundedNote(invoice: Invoice): string | null {
  const r = typeof invoice.refunded_cents === "number" ? invoice.refunded_cents : 0
  if (!(r > 0)) return null
  return `Refunded $${(r / 100).toFixed(2)} · net $${(Math.max(0, invoice.amount_cents - r) / 100).toFixed(2)}`
}

interface InvoiceHistoryTableProps {
  invoices: Invoice[]
  /** What an EMPTY history says (lib/billing/plan-catalog.ts noInvoicesYetWords — why there are none and when the first one
   *  comes). WAVE 159 round QZ (lane FQ7): "No invoices found for this period." answered a filter nobody had set. */
  emptyWords?: string
}

export function InvoiceHistoryTable({ invoices, emptyWords }: InvoiceHistoryTableProps) {
  const currentYear = new Date().getFullYear()
  const [selectedYear, setSelectedYear] = useState<string>("all")

  // Get unique years from invoices
  const years = [...new Set(invoices.map(inv => 
    new Date(inv.invoice_date).getFullYear()
  ))].sort((a, b) => b - a)

  // Filter invoices by selected year
  const filteredInvoices = selectedYear === "all"
    ? invoices
    : invoices.filter(inv => 
        new Date(inv.invoice_date).getFullYear() === parseInt(selectedYear)
      )

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "paid":
        return <Badge className="bg-green-100 text-green-800">Paid</Badge>
      case "open":
        return <Badge className="bg-amber-100 text-amber-800">Pending</Badge>
      case "void":
        return <Badge className="bg-gray-100 text-gray-800">Void</Badge>
      case "uncollectible":
        return <Badge className="bg-red-100 text-red-800">Uncollectible</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  return (
    <Card>
      <CardHeader>
        {/* Wraps, and the year filter never shrinks: at 360–390 px it was squeezed to "All yea" (wave 159 round QZ, lane SD). */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Invoice History
            </CardTitle>
            <CardDescription>View and download past invoices</CardDescription>
          </div>
          <Select value={selectedYear} onValueChange={setSelectedYear}>
            <SelectTrigger className="w-[140px] shrink-0" aria-label="Filter invoices by year">
              <SelectValue placeholder="Filter year" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              {years.map(year => (
                <SelectItem key={year} value={year.toString()}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {filteredInvoices.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground" role="status">
            {invoices.length === 0
              ? (emptyWords ?? "No invoices yet — your first one is issued when your plan renews.")
              : `No invoices in ${selectedYear}. Choose "All years" to see every invoice.`}
          </div>
        ) : (
          <>
          {/* MOBILE ADAPTS, never merely shrinks (owner, wave 141; lane 141I): one row per invoice as a
              card below md — date, amount, status and the same PDF link; the table renders from md up. */}
          <div className="md:hidden divide-y">
            {filteredInvoices.map((invoice) => (
              <div key={invoice.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium">
                    {new Date(invoice.invoice_date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm">${(invoice.amount_cents / 100).toFixed(2)}</span>
                    {getStatusBadge(invoice.status)}
                    {refundedNote(invoice) && <span className="text-xs text-muted-foreground">{refundedNote(invoice)}</span>}
                  </div>
                </div>
                {invoice.pdf_url ? (
                  <Button variant="outline" size="sm" asChild>
                    <a href={invoice.pdf_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1">
                      <Download className="h-4 w-4" />
                      PDF
                    </a>
                  </Button>
                ) : (
                  <span className="text-sm text-muted-foreground">-</span>
                )}
              </div>
            ))}
          </div>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredInvoices.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell>
                    {new Date(invoice.invoice_date).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </TableCell>
                  <TableCell className="font-medium">
                    ${(invoice.amount_cents / 100).toFixed(2)}
                    {typeof invoice.discount_cents === "number" && invoice.discount_cents > 0 && (
                      <span className="ml-2 text-xs font-normal text-emerald-700">
                        (includes ${(invoice.discount_cents / 100).toFixed(2)} discount)
                      </span>
                    )}
                    {refundedNote(invoice) && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">({refundedNote(invoice)})</span>
                    )}
                  </TableCell>
                  <TableCell>{getStatusBadge(invoice.status)}</TableCell>
                  <TableCell className="text-right">
                    {invoice.pdf_url ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        asChild
                      >
                        <a
                          href={invoice.pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1"
                        >
                          <Download className="h-4 w-4" />
                          PDF
                        </a>
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">-</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
