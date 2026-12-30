"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Loader2, CheckCircle } from "lucide-react"
import { getListingConsentBrand, submitShowingRequest, trackCtaClick } from "@/app/actions/listing-landing"
// C15 (wave 148, lane 148B): the ONE consent component — this form no longer renders its own consent checkbox.
import { ConsentBoxes, useConsentBoxes } from "@/app/components/forms/ConsentBoxes"
import { PublicInfoForm } from "./public-info-form"

interface Props {
  listingId: string
  /** The page view's analytics session (logLandingSession), so a request is credited to the visit that made it. */
  sessionToken?: string
}

/** The page's "Request a showing" link: counts the click on this visit (trackCtaClick) and scrolls to the form. One verb on the
 *  page (§6, wave 159 round QZ lane SE): the link, the card's switch and the submit button all say "Request a showing" — the
 *  portal's verb too (app/components/features/portal/portal-facts.ts SHOWING_REQUEST_VERB) — not "Schedule Showing" and
 *  "Request Showing". */
export function ScheduleShowingAnchor({ listingId, sessionToken, underContract = false, sold = false }: { listingId: string; sessionToken: string; underContract?: boolean; sold?: boolean }) {
  // UNDER CONTRACT (wave 159 QZ, lane YD — OI-P10-1): the home is not offered as available, so the link asks about it instead.
  // SOLD (lane YI — owner ruling 2026-12-26): never a showing; the link asks about homes like it.
  return (
    <Button asChild size="sm" className="bg-[var(--tenant)] hover:bg-[var(--tenant)] hover:opacity-90 text-[var(--on-tenant)] text-xs px-3 h-11 sm:h-8">
      <a href="#schedule" onClick={() => { void trackCtaClick(listingId, sessionToken) }}>{sold ? "Ask about homes like this" : underContract ? "Ask about this home" : "Request a showing"}</a>
    </Button>
  )
}

type ContactRequest = "showing" | "question" | "backup" | "similar"

/**
 * WAVE 159 ROUND QZ (lane SE): THE LISTING'S ONE CONTACT CARD. The page carried two competing forms — "Request More Information"
 * in the main column and "Schedule a Showing" beside it — each with the WHOLE consent block, so a phone scrolled through two
 * walls of the same legal text. Now one card asks which request this is and shows THAT form: the showing request (door
 * `showing_request`, this file) or the question (door `listing_inquiry`, ./public-info-form.tsx). Each form is unchanged —
 * its fields, its server door, its consent wording and what it records — only one is on the page at a time.
 */
export function ListingContactCard({ listingId, sessionToken, agentName, underContract = false, takesBackups = false, backupShowings = false, holdLine = "This home is under contract", sold = false }: Props & { sessionToken: string; agentName?: string | null; underContract?: boolean; takesBackups?: boolean; backupShowings?: boolean; holdLine?: string; sold?: boolean }) {
  // UNDER CONTRACT (wave 159 QZ, lane YD — owner, OI-P10-1): a home under contract is never offered as if open — no showing
  // request. The card offers the two questions instead, both through the inquiry door (`listing_inquiry`, ./public-info-form.tsx)
  // with its own consent wording, unchanged: about the home, or about a backup offer.
  // SOLD (wave 159 QZ, lane YI — owner ruling 2026-12-26): a sold home is never offered for a showing. The card offers ONE
  // request, "Ask about homes like this", through the same inquiry door and consent wording.
  // Showings stay closed under contract (owner, 2026-12-29) unless the agent opened them for backup offers.
  const held = underContract && !backupShowings
  const [request, setRequest] = useState<ContactRequest>(sold ? "similar" : underContract ? "question" : "showing")
  const options: Array<{ key: ContactRequest; label: string }> = sold
    ? [{ key: "similar", label: "Ask about homes like this" }]
    : underContract
    ? [{ key: "question" as const, label: "Ask about this home" }, ...(takesBackups ? [{ key: "backup" as const, label: "Ask about backup offers" }] : []), ...(backupShowings ? [{ key: "showing" as const, label: "Request a backup showing" }] : [])]
    : [{ key: "showing", label: "Request a showing" }, { key: "question", label: "Ask a question" }]
  const agent = agentName ? agentName : "the listing agent"
  return (
    <div className="space-y-4" data-listing-contact={request} data-listing-under-contract={underContract ? "" : undefined} data-listing-sold={sold ? "" : undefined}>
      <div>
        <h2 className="text-base font-semibold text-gray-900">{sold ? "This home has sold" : underContract ? holdLine : "Interested in this home?"}</h2>
        <p className="text-xs text-gray-700 mt-0.5">
          {sold
            ? `It is no longer for sale. Ask ${agent} about homes like this one.`
            : held
            ? `It is not open for showings. Ask ${agent} where it stands${takesBackups ? ", or about making a backup offer" : ""}.`
            : underContract
            ? `A contract is in place. ${agent} is showing it for backup offers only.`
            : `Book a private tour, or ask ${agent} anything about it.`}
        </p>
      </div>
      <div role="group" aria-label="What would you like to do?" className={`grid ${options.length === 1 ? "grid-cols-1" : "grid-cols-2"} gap-1 rounded-lg bg-white p-1 ring-1 ring-gray-200`}>
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            aria-pressed={request === o.key}
            onClick={() => setRequest(o.key)}
            className={`min-h-11 sm:min-h-9 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 ${
              request === o.key ? "bg-[var(--tenant)] text-[var(--on-tenant)]" : "text-gray-800 hover:bg-gray-100"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {request === "showing" && !held && !sold ? (
        <PublicShowingForm listingId={listingId} sessionToken={sessionToken} />
      ) : (
        <PublicInfoForm key={request} listingId={listingId} backupOffer={request === "backup"} similarHomes={request === "similar"} />
      )}
    </div>
  )
}

// TOMBSTONE (§1, wave 159 round QZ, lane SC3c): app/components/listing-landing/ShowingRequestForm.tsx deleted with the
// duplicate /listing/[slug] page; this form is its survivor (the same door, consent component and Article 16 question).

type RepresentationStatus = "unrepresented" | "represented" | "prefer_not_to_say"

/** @proofSeam scripts/wave159-se-guard.ts and wave159-te-guard.ts render it alone; production caller: ListingContactCard (this file), mounted by app/listings/[listingId]/page.tsx. */
export function PublicShowingForm({ listingId, sessionToken }: Props) {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle")
  const [agentName, setAgentName] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  // NAR Code of Ethics Article 16 — captured here so the listing agent doesn't auto-take
  // a buyer who already has another agent. Server side blocks conversion when "represented".
  const [representation, setRepresentation] = useState<RepresentationStatus | "">("")
  const [consentBrand, setConsentBrand] = useState("our brokerage")
  const consent = useConsentBoxes("showing_request", consentBrand)
  useEffect(() => { getListingConsentBrand(listingId).then((b) => setConsentBrand(b.brandName)).catch(() => null) }, [listingId])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!representation) {
      setErrorMsg("Please tell us whether you're currently working with another real estate agent.")
      setStatus("error")
      return
    }
    if (!consent.serviceGiven) {
      setErrorMsg("Please tick the first consent box (the service follow-up) so the agent can confirm your showing.")
      setStatus("error")
      return
    }
    setStatus("submitting")
    setErrorMsg(null)

    const fd = new FormData(e.currentTarget)

    try {
      const result = await submitShowingRequest({
        listingId,
        firstName: String(fd.get("first_name") ?? ""),
        lastName: String(fd.get("last_name") ?? ""),
        phone: String(fd.get("phone") ?? "").trim(),
        email: String(fd.get("email") ?? ""),
        preferredDateTime: String(fd.get("preferred_date") ?? ""),
        notes: String(fd.get("notes") ?? "") || undefined,
        sessionToken,
        consent: consent.submission,
        representationStatus: representation,
      })

      if (result.success) {
        setAgentName(result.agentName ?? null)
        setStatus("success")
      } else {
        setErrorMsg(result.error ?? "Something went wrong. Please try again.")
        setStatus("error")
      }
    } catch {
      setErrorMsg("Something went wrong. Please try again.")
      setStatus("error")
    }
  }

  if (status === "success") {
    return (
      <div className="text-center py-4">
        <CheckCircle className="h-10 w-10 text-green-600 mx-auto mb-3" />
        <p className="font-semibold text-gray-900 text-sm">Showing Request Submitted!</p>
        <p className="text-xs text-gray-600 mt-1">
          {agentName ? `${agentName} will` : "The listing agent will"} be in touch shortly to
          confirm your showing.
        </p>
      </div>
    )
  }

  // ONE way to say which fields are needed (wave 159 round QZ, lane TE): this form and the question form beside it mark the
  // OPTIONAL fields — "Phone (optional)", "Notes (optional)", as every public form here does — and the browser requires the rest.
  // The representation question alone carried a "*" while the required name, email and date carried nothing.
  // ONE LAYOUT (wave 159 round QZ, lane WJ): the fields in two columns at lg, then the consent block and the button the full width
  // of the card beneath them. Lane WB's side-by-side panels left ~450 px empty beside the consent column and put the button away
  // from the fields. Order is unchanged (fields, consent, button). Fields, rows and button are 44 px tall on a phone.
  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8 lg:space-y-0" data-contact-form-fields="">
      <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="showing-first-name" className="mb-1.5 text-xs text-gray-700">
            First Name
          </Label>
          <Input
            id="showing-first-name"
            name="first_name"
            required
            placeholder="Jane"
            className="h-11 sm:h-9 text-sm bg-white border-input"
          />
        </div>
        <div>
          <Label htmlFor="showing-last-name" className="mb-1.5 text-xs text-gray-700">
            Last Name
          </Label>
          <Input
            id="showing-last-name"
            name="last_name"
            required
            placeholder="Smith"
            className="h-11 sm:h-9 text-sm bg-white border-input"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="showing-email" className="mb-1.5 text-xs text-gray-700">
          Email
        </Label>
        <Input
          id="showing-email"
          name="email"
          type="email"
          required
          placeholder="jane@email.com"
          className="h-11 sm:h-9 text-sm bg-white border-input"
        />
      </div>

      <div>
        <Label htmlFor="showing-phone" className="mb-1.5 text-xs text-gray-700">
          Phone (optional)
        </Label>
        <Input
          id="showing-phone"
          name="phone"
          type="tel"
          placeholder="(555) 000-0000"
          className="h-11 sm:h-9 text-sm bg-white border-input"
        />
      </div>

      </div>

      <div className="space-y-3">
      <div>
        <Label htmlFor="showing-date" className="mb-1.5 text-xs text-gray-700">
          Preferred Date &amp; Time
        </Label>
        <Input
          id="showing-date"
          name="preferred_date"
          type="datetime-local"
          required
          className="h-11 sm:h-9 text-sm bg-white border-input"
        />
      </div>

      <div>
        <Label htmlFor="showing-notes" className="mb-1.5 text-xs text-gray-700">
          Notes (optional)
        </Label>
        <Textarea
          id="showing-notes"
          name="notes"
          rows={2}
          placeholder="Any special requests or questions?"
          className="text-sm bg-white border-input resize-none"
        />
      </div>

      {/* Tight on a phone (lane XF): each row is already a 44 px target, so the 6 px between them read as loose spacing at 390. */}
      <fieldset className="space-y-0 sm:space-y-1.5">
        <legend className="text-xs font-medium text-gray-900">
          Are you currently working with another real estate agent?
        </legend>
        {[
          { value: "unrepresented",     label: "No, I'm not working with an agent" },
          { value: "represented",       label: "Yes, I have an agent already" },
          { value: "prefer_not_to_say", label: "Prefer not to say" },
        ].map(opt => (
          <label key={opt.value} className="flex min-h-11 sm:min-h-6 items-center gap-2 cursor-pointer text-xs text-gray-700">
            <input
              type="radio"
              name="representation"
              value={opt.value}
              checked={representation === opt.value}
              onChange={() => setRepresentation(opt.value as RepresentationStatus)}
              required
              className="h-4 w-4 shrink-0"
            />
            <span>{opt.label}</span>
          </label>
        ))}
        {representation === "represented" && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 leading-snug">
            Thanks — we'll forward your showing request without taking you on as a buyer,
            so your existing agent can coordinate the tour.
          </p>
        )}
      </fieldset>
      </div>
      </div>

      {/* C15 — the ONE consent component (service delivery required; marketing optional, per channel). */}
      <ConsentBoxes {...consent.boxProps} idPrefix="public-showing-consent" className="[&_[data-privacy-notice-link]]:rounded-md [&_[data-privacy-notice-link]]:border [&_[data-privacy-notice-link]]:border-border [&_[data-privacy-notice-link]]:px-3 [&_[data-terms-link]]:min-w-11 [&_[data-terms-link]]:justify-center [&_[data-terms-link]]:rounded-md [&_[data-terms-link]]:border [&_[data-terms-link]]:border-border [&_[data-terms-link]]:px-3" />

      {errorMsg && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5">
          {errorMsg}
        </p>
      )}

      <Button
        type="submit"
        className="w-full bg-[var(--tenant)] hover:bg-[var(--tenant)] hover:opacity-90 text-[var(--on-tenant)] text-sm h-11 sm:h-9"
        disabled={status === "submitting"}
      >
        {status === "submitting" ? (
          <>
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            Submitting…
          </>
        ) : (
          "Request a showing"
        )}
      </Button>
    </form>
  )
}
