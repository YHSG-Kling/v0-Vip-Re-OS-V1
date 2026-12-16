"use client"

// app/dashboard/offers/start-offer-button.tsx — WAVE 159 round QZ (lane FF).
//
// "START AN OFFER" FROM THE BUYER OFFERS DESK. The desk's subtitle said "start the offer yourself" and offered no button.
// There is ONE offer flow — the buyer's new-offer page, app/crm/contacts/[contactId]/offers/new (the same page the
// "Start Offer" action on a buyer's request opens) — and it starts from a buyer. So this is only a PICKER in front of that
// flow: choose the buyer, land on their new-offer page. No second flow, no offer written here.
//
// The buyer list is the agent's own CRM through getContacts (app/actions/contacts.ts): tenant and reach come from the
// SESSION (an agent sees their own contacts, a team lead their teams', a broker the brokerage's). A refused read says so;
// it never renders as "you have no buyers".

import { useEffect, useState } from "react"
import Link from "next/link"
import { getContacts } from "@/app/actions/contacts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { FileEdit, Loader2 } from "lucide-react"

type Buyer = { id: string; first_name: string | null; last_name: string | null; email: string | null }

/** The new-offer page for one buyer — the one offer flow. */
function newOfferHref(contactId: string): string {
  return `/crm/contacts/${encodeURIComponent(contactId)}/offers/new`
}

/** Buyers are contacts typed "buyer" or "both" (lib/contact-types.ts CONTACT_TYPE_CHOICES). */
const isBuyer = (t: unknown) => {
  const v = String(t ?? "").trim().toLowerCase()
  return v === "buyer" || v === "both"
}

export function StartOfferButton({ label = "Start an offer", variant = "default" }: { label?: string; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(false)
  const [buyers, setBuyers] = useState<Buyer[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")

  useEffect(() => {
    if (!open || buyers !== null || loading) return
    setLoading(true)
    getContacts({ limit: 500 })
      .then((res) => {
        if (!res.success) {
          setError(res.error ?? "Your contacts could not be loaded.")
          setBuyers([])
          return
        }
        setError(null)
        setBuyers(((res.contacts ?? []) as Array<Buyer & { contact_type?: string | null }>).filter((c) => isBuyer(c.contact_type)))
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Your contacts could not be loaded.")
        setBuyers([])
      })
      .finally(() => setLoading(false))
  }, [open, buyers, loading])

  const q = search.trim().toLowerCase()
  const shown = (buyers ?? [])
    .filter((b) => !q || `${b.first_name ?? ""} ${b.last_name ?? ""} ${b.email ?? ""}`.toLowerCase().includes(q))
    .slice(0, 50)

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} className="gap-1.5" data-start-offer>
        <FileEdit className="h-4 w-4" />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start an offer</DialogTitle>
            <DialogDescription>
              Pick the buyer. Their offer page opens next, where you name the property (listed here or elsewhere) and draft the offer.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="start-offer-search" className="sr-only">Search your buyers</label>
          <Input
            id="start-offer-search"
            placeholder="Search your buyers by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{error}</p>
          )}
          <div className="max-h-72 overflow-y-auto rounded-md border divide-y">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : shown.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                {error
                  ? "No buyers can be shown until your contacts load."
                  : (buyers ?? []).length === 0
                    ? <>No buyers in your contacts yet. <Link href="/crm/contacts/new" className="font-medium text-primary underline underline-offset-2">Add a buyer</Link> first.</>
                    : "No buyer matches that search."}
              </div>
            ) : (
              shown.map((b) => (
                <Link
                  key={b.id}
                  href={newOfferHref(b.id)}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="block font-medium truncate">{[b.first_name, b.last_name].filter(Boolean).join(" ") || "Unnamed buyer"}</span>
                    {b.email && <span className="block text-xs text-muted-foreground truncate">{b.email}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-primary">Start offer</span>
                </Link>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
