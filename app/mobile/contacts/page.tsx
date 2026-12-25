import { redirect } from "next/navigation"
import Link from "next/link"
import { Search, Phone, MessageSquare, Mail, UserPlus } from "lucide-react"
import { createClient } from "@/lib/supabase/server"
import { getContacts } from "@/app/actions/contacts"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
import { plainLabel, WORDS_ONLY } from "@/app/components/layout/plain-label"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { pluralize } from "@/lib/utils"

export const dynamic = "force-dynamic"

/**
 * Field contact lookup (wave 159 round QZ, lane R5).
 *
 * ONE SOURCE. This page was a client component with its own `contacts` read scoped ONLY to the brokerage — so an agent
 * listed every contact in the tenant (16 names twice: their own and another agent's), including rows the CRM never
 * shows them. It now reads the CRM's own list, app/actions/contacts.ts getContacts: tenant from the SESSION, an agent's
 * own contacts only (contacts.agent_id), a team lead's current teams, deleted rows out, and a refused read said as
 * one — never an empty list. Leads stay with the brokerage (CLAUDE.md §5).
 *
 * SERVER-RENDERED, search included: the search box is a GET form (`?q=`), so the list, its A–Z groups and its
 * call / text / email buttons need no client code at all, and a search survives Back and a reload. (It is not a client
 * component of its own because the app import graph's union budget — scripts/proxy-graph-budget-guard.ts
 * APP_UNION_GRAPH_BUDGET — stood at exactly its cap.)
 */

/** One row the field list shows — already in words, never a raw key. */
interface MobileContact {
  id: string
  name: string
  email: string | null
  phone: string | null
  phoneSecondary: string | null
  /** The contact's type in words ("Buyer", "Seller") — the pill; absent when nothing is recorded, so no blank band. */
  typeLabel: string | null
  /** contacts.last_contacted_at as the CRM loader reads it (app/actions/contacts.ts getContacts); null when none is logged. */
  lastContactedAt: string | null
  /** Do-not-contact or opted out of calls / texts / email: the matching button is not offered. */
  noCall: boolean
  noText: boolean
  noEmail: boolean
}

/** PURE — the letter a contact files under: the first letter of the name, "#" for anything else. */
function contactLetter(name: string): string {
  const c = name.trim().charAt(0).toUpperCase()
  return c >= "A" && c <= "Z" ? c : "#"
}

/** PURE — A–Z by name, grouped by first letter (the list arrives de-duplicated by id). */
function groupContactsAZ(contacts: readonly MobileContact[]): Array<{ letter: string; rows: MobileContact[] }> {
  const sorted = [...contacts].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
  const groups: Array<{ letter: string; rows: MobileContact[] }> = []
  for (const c of sorted) {
    const letter = contactLetter(c.name)
    const last = groups[groups.length - 1]
    if (last && last.letter === letter) last.rows.push(c)
    else groups.push({ letter, rows: [c] })
  }
  return groups
}

/** PURE — a search hit: the name or email contains the words, or a phone contains the digits typed. */
function matchesQuery(c: MobileContact, query: string): boolean {
  const q = query.toLowerCase()
  const digits = q.replace(/\D/g, "")
  return (
    c.name.toLowerCase().includes(q) ||
    (c.email ?? "").toLowerCase().includes(q) ||
    (digits.length > 0 && [c.phone, c.phoneSecondary].some((p) => (p ?? "").replace(/\D/g, "").includes(digits)))
  )
}

/** PURE — the "Last contact" line, in whole days since the stored stamp. No stamp is said as such, never guessed. */
function lastContactLine(at: string | null, now: number): string {
  const then = at ? Date.parse(at) : NaN
  if (!Number.isFinite(then)) return "No contact logged yet"
  const days = Math.floor((now - then) / 86_400_000)
  return days < 1 ? "Last contact: within the last day" : `Last contact: ${pluralize(days, "day")} ago`
}

/** tel:/sms: want digits (and a leading +) only. */
function dialable(phone: string): string {
  return phone.replace(/[^\d+]/g, "")
}

export default async function MobileContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const sp = (await searchParams) ?? {}
  const query = String((Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "").trim().slice(0, 100)

  const result = await getContacts({ limit: 500 })

  // A contact appears once, by its id, whatever the read returns (the CRM list is one query, so this is a backstop).
  const seen = new Set<string>()
  const contacts: MobileContact[] = []
  for (const c of (result.success ? result.contacts : []) as any[]) {
    if (!c?.id || seen.has(c.id)) continue
    seen.add(c.id)
    const name = [c.first_name, c.last_name].map((s: unknown) => String(s ?? "").trim()).filter(Boolean).join(" ")
    const dnc = c.dnc_status === true
    contacts.push({
      id: c.id,
      name: name || "Unnamed contact",
      email: c.email || null,
      phone: c.phone || null,
      phoneSecondary: c.phone_secondary || null,
      typeLabel: c.contact_type ? plainLabel(WORDS_ONLY, c.contact_type, "") || null : null,
      lastContactedAt: c.last_contacted_at ?? null,
      noCall: dnc || c.phone_opt_out === true,
      noText: dnc || c.sms_opt_out === true,
      noEmail: dnc || c.email_opt_out === true,
    })
  }

  const hits = query ? contacts.filter((c) => matchesQuery(c, query)) : contacts
  const groups = groupContactsAZ(hits)
  const now = Date.now()

  return (
    <div className="mx-auto w-full max-w-6xl p-4 space-y-4 pb-24">
      <div>
        <h1 className="text-2xl font-bold">Contacts</h1>
        <p className="text-sm text-muted-foreground">Quick contact lookup for field use</p>
      </div>
      {!result.success ? (
        <SurfaceState kind="unknown" title="Your contacts could not be read just now"
          detail={`${result.error ?? "The list did not load."} Nothing is listed because the read failed, not because you have no contacts.`}
          next={{ label: "Open the full CRM", href: "/crm" }} />
      ) : contacts.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center space-y-3" data-mobile-contacts="empty">
          <p className="font-medium">No contacts yet</p>
          <p className="text-sm text-muted-foreground">
            Add your first contact in the CRM. Contacts assigned to you appear here for quick calls and texts in the field.
          </p>
          <Button asChild className="min-h-11">
            <Link href="/crm">
              <UserPlus className="h-4 w-4 mr-2" aria-hidden="true" />
              Add a contact in the CRM
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <form action="/mobile/contacts" method="get" role="search" className="flex gap-2 md:max-w-xl">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                name="q"
                defaultValue={query}
                placeholder="Name, phone or email"
                aria-label="Search contacts"
                enterKeyHint="search"
                className="pl-9 h-11"
              />
            </div>
            <Button type="submit" className="min-h-11">
              Search
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            {query ? `${pluralize(hits.length, "contact")} of ${contacts.length} match “${query}”` : pluralize(contacts.length, "contact")}
          </p>

          {hits.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center space-y-3" data-mobile-contacts="no-match">
              <p className="text-sm text-muted-foreground">No contact matches “{query}”.</p>
              <Button asChild variant="outline" className="min-h-11">
                <Link href="/mobile/contacts">Clear search</Link>
              </Button>
            </div>
          ) : (
            // One column on a phone; from md the letter groups sit side by side, so a card is never a stretched phone row.
            <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3" data-mobile-contact-grid>
            {groups.map((g) => (
              <section key={g.letter} aria-labelledby={`letter-${g.letter}`} className="space-y-2">
                <h2 id={`letter-${g.letter}`} className="text-xs font-semibold text-muted-foreground px-1">
                  {g.letter}
                </h2>
                <ul className="space-y-2">
                  {g.rows.map((c) => {
                    const phone = c.phone ?? c.phoneSecondary
                    const withheld = [
                      phone && c.noCall ? "calls" : null,
                      phone && c.noText ? "texts" : null,
                      c.email && c.noEmail ? "email" : null,
                    ].filter(Boolean) as string[]
                    return (
                      <li key={c.id} className="rounded-lg border bg-card p-3" data-mobile-contact={c.id}>
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/crm?contact=${encodeURIComponent(c.id)}`}
                            className="font-medium leading-tight underline-offset-2 hover:underline min-h-11 flex items-center"
                          >
                            {c.name}
                          </Link>
                          {c.typeLabel ? (
                            <Badge variant="secondary" className="shrink-0">
                              {c.typeLabel}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-1 space-y-0.5 text-sm text-muted-foreground break-words">
                          {c.phone ? <p>{c.phone}</p> : null}
                          {c.phoneSecondary ? <p>{c.phoneSecondary} (second)</p> : null}
                          {c.email ? <p>{c.email}</p> : null}
                          {!c.phone && !c.phoneSecondary && !c.email ? <p>No phone or email on file</p> : null}
                          <p className="text-xs" data-last-contact>{lastContactLine(c.lastContactedAt, now)}</p>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {phone && !c.noCall ? (
                            <Button asChild variant="outline" size="sm" className="min-h-11 min-w-11 flex-1">
                              <a href={`tel:${dialable(phone)}`} aria-label={`Call ${c.name}`}>
                                <Phone className="h-4 w-4 mr-1.5" aria-hidden="true" />
                                Call
                              </a>
                            </Button>
                          ) : null}
                          {phone && !c.noText ? (
                            <Button asChild variant="outline" size="sm" className="min-h-11 min-w-11 flex-1">
                              <a href={`sms:${dialable(phone)}`} aria-label={`Text ${c.name}`}>
                                <MessageSquare className="h-4 w-4 mr-1.5" aria-hidden="true" />
                                Text
                              </a>
                            </Button>
                          ) : null}
                          {c.email && !c.noEmail ? (
                            <Button asChild variant="outline" size="sm" className="min-h-11 min-w-11 flex-1">
                              <a href={`mailto:${c.email}`} aria-label={`Email ${c.name}`}>
                                <Mail className="h-4 w-4 mr-1.5" aria-hidden="true" />
                                Email
                              </a>
                            </Button>
                          ) : null}
                        </div>
                        {withheld.length > 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {withheld.join(", ").replace(/^./, (s) => s.toUpperCase())} not offered — this contact opted out or
                            is on do-not-contact.
                          </p>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
