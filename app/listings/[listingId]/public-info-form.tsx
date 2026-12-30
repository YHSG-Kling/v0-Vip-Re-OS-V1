"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Loader2, CheckCircle } from "lucide-react"
// WAVE 158 (158J): this form used to INSERT into listing_inquiries from the browser with the public client — no consent, no
// tenant pin, no evidence. It now posts to the server door submitListingInquiry (app/actions/listing-landing.ts), which pins the
// tenant to the listing row and records the ticks through captureConsentedContact. The consent boxes are THE one component
// (door `listing_inquiry`), the same module the showing form beside it already loads.
import { getListingConsentBrand, submitListingInquiry } from "@/app/actions/listing-landing"
import { ConsentBoxes, useConsentBoxes } from "@/app/components/forms/ConsentBoxes"

interface Props {
  listingId: string
  /** A home UNDER CONTRACT, asked about a backup offer (wave 159 QZ, lane YD — OI-P10-1): the message starts with that request,
   *  so the agent knows what is asked. The same door, fields and consent as every question. */
  backupOffer?: boolean
  /** A SOLD home, asked about homes like it (wave 159 QZ, lane YI — owner ruling 2026-12-26): the message starts with that
   *  request. The same door, fields and consent as every question. */
  similarHomes?: boolean
}

/** The words a backup-offer question starts with — the visitor can change them before sending. */
const BACKUP_OFFER_MESSAGE = "I'd like to make a backup offer on this home. Please tell me how."
/** The words a question about a sold home starts with. */
const SIMILAR_HOMES_MESSAGE = "This home has sold. I'd like to hear about homes like it that are for sale."

export function PublicInfoForm({ listingId, backupOffer = false, similarHomes = false }: Props) {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [consentBrand, setConsentBrand] = useState("our brokerage")
  const consent = useConsentBoxes("listing_inquiry", consentBrand)
  useEffect(() => { getListingConsentBrand(listingId).then((b) => setConsentBrand(b.brandName)).catch(() => null) }, [listingId])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!consent.serviceGiven) {
      setErrorMsg("Please tick the first box so the agent can answer your question.")
      setStatus("error")
      return
    }
    setStatus("submitting")
    setErrorMsg(null)

    const fd = new FormData(e.currentTarget)
    const name = String(fd.get("name") ?? "").trim()
    const email = String(fd.get("email") ?? "").trim()
    const phone = String(fd.get("phone") ?? "").trim()
    const message = String(fd.get("message") ?? "").trim()

    try {
      const result = await submitListingInquiry({ listingId, name, email, phone: phone || null, message: message || null, consent: consent.submission, pageQuery: window.location.search })
      if (!result.success) {
        setErrorMsg(result.error ?? "Something went wrong. Please try again or contact us directly.")
        setStatus("error")
        return
      }
      setStatus("success")
    } catch {
      setErrorMsg("Something went wrong. Please try again or contact us directly.")
      setStatus("error")
    }
  }

  if (status === "success") {
    return (
      <div className="text-center py-4">
        <CheckCircle className="h-10 w-10 text-green-600 mx-auto mb-3" />
        <p className="font-semibold text-gray-900 text-sm">Message Received!</p>
        <p className="text-xs text-gray-600 mt-1">
          Your question is on its way. The listing agent will reply by email or phone.
        </p>
      </div>
    )
  }

  // ONE LAYOUT, like the showing request (./public-showing-form.tsx, lane WJ): fields in two columns at lg, then consent and button.
  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8 lg:space-y-0" data-contact-form-fields="">
      <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label htmlFor="info-name" className="mb-1.5 text-xs text-gray-600">
            Full Name
          </Label>
          <Input
            id="info-name"
            name="name"
            required
            placeholder="Your name"
            className="h-11 sm:h-9 text-sm"
          />
        </div>
        <div>
          <Label htmlFor="info-email" className="mb-1.5 text-xs text-gray-600">
            Email
          </Label>
          <Input
            id="info-email"
            name="email"
            type="email"
            required
            placeholder="you@email.com"
            className="h-11 sm:h-9 text-sm"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="info-phone" className="mb-1.5 text-xs text-gray-600">
          Phone (optional)
        </Label>
        <Input
          id="info-phone"
          name="phone"
          type="tel"
          placeholder="(555) 000-0000"
          className="h-11 sm:h-9 text-sm"
        />
      </div>

      </div>

      <div>
        <Label htmlFor="info-message" className="mb-1.5 text-xs text-gray-600">
          Message (optional)
        </Label>
        <Textarea
          id="info-message"
          name="message"
          rows={5}
          defaultValue={backupOffer ? BACKUP_OFFER_MESSAGE : similarHomes ? SIMILAR_HOMES_MESSAGE : undefined}
          placeholder="I'm interested in this property and would like more information…"
          className="text-sm resize-none"
        />
      </div>
      </div>

      <ConsentBoxes {...consent.boxProps} idPrefix="public-info-consent" className="[&_[data-privacy-notice-link]]:rounded-md [&_[data-privacy-notice-link]]:border [&_[data-privacy-notice-link]]:border-border [&_[data-privacy-notice-link]]:px-3 [&_[data-terms-link]]:min-w-11 [&_[data-terms-link]]:justify-center [&_[data-terms-link]]:rounded-md [&_[data-terms-link]]:border [&_[data-terms-link]]:border-border [&_[data-terms-link]]:px-3" />

      {errorMsg && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5">
          {errorMsg}
        </p>
      )}

      <Button
        type="submit"
        variant="outline"
        className="w-full text-sm h-11 sm:h-9"
        disabled={status === "submitting"}
      >
        {status === "submitting" ? (
          <>
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            Sending…
          </>
        ) : (
          "Send Message"
        )}
      </Button>
      {/* TOMBSTONE (wave 159 round QZ, lane SE): a second "Privacy notice and requests" link stood here (158J). The notice at
          collection is the one the consent component above renders (ConsentBoxes: "Privacy Notice and requests", beside
          "Terms") — the same /privacy/request#notice — so the form printed the same link twice. */}
    </form>
  )
}
