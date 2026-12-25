"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react"
import { captureProfileLead } from "@/app/actions/agent-public-profile"
// C15 (wave 148): the ONE consent component + the situation fields every intake form carries (ruling 12).
import { ConsentBoxes, useConsentBoxes } from "@/app/components/forms/ConsentBoxes"
import { EMPTY_SITUATION, SituationFields, type SituationValue } from "@/app/components/forms/SituationFields"

interface Props {
  agentId: string
  agentUserId: string
  brokerageId: string
  agentName: string
  brand: string
  /** The brokerage name the consent names (THE one brand rule). */
  consentBrandName?: string | null
}

export function ProfileLeadCaptureForm({
  agentId,
  agentUserId,
  brokerageId,
  agentName,
  brand,
  consentBrandName,
}: Props) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [message, setMessage] = useState("")
  // THE one brand rule (resolveConsentBrand): the brokerage by name, else the agent — what captureProfileLead re-renders.
  const consent = useConsentBoxes("agent_profile", consentBrandName?.trim() || agentName)
  const [situation, setSituation] = useState<SituationValue>(EMPTY_SITUATION)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim() || (!email.trim() && !phone.trim()) || !consent.serviceGiven) {
      // The server's own rule, in its words (app/actions/agent-public-profile.ts captureProfileLead: "Email or phone required";
      // "Please add your name and an email or phone."). There is no required consent box: the service notice is not a box and
      // useConsentBoxes' serviceGiven is the submission's service_delivery, which consentSubmissionFor always sets (lane XF).
      setError("Please add your name and an email or a phone number.")
      return
    }
    setSubmitting(true)
    const result = await captureProfileLead({
      agentId,
      agentUserId,
      brokerageId,
      fullName: name.trim(),
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      message: message.trim() || undefined,
      consent: consent.submission,
      situation: { intent: situation.intent || null, timeline: situation.timeline || null },
    })
    setSubmitting(false)
    if (result.success) {
      setSubmitted(true)
    } else {
      setError(result.error ?? "Submission failed")
    }
  }

  if (submitted) {
    return (
      <div className="text-center py-3 space-y-2">
        <CheckCircle2 className="h-8 w-8 text-green-600 mx-auto" />
        <p className="text-sm font-medium">Thanks, {name.split(" ")[0]}!</p>
        <p className="text-xs text-gray-600">
          {agentName.split(" ")[0]} will reach out shortly.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* TWO ACROSS FROM md (wave 159 round QZ, lane XF): the form now takes the page's whole width (page.tsx), as the listing
          page's request form does from lg. "Phone" said nothing about whether it was needed: the rule is the server's — an email
          OR a phone number (captureProfileLead refuses only when both are blank) — so the pair says so once, above both. */}
      <div className="grid gap-3 md:grid-cols-2" data-profile-form-fields="">
        <div className="md:col-span-2">
          <Label htmlFor="profile-name" className="text-xs">Full Name</Label>
          <Input
            id="profile-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="mt-1 h-9"
          />
        </div>
        <p className="text-xs text-gray-700 md:col-span-2" id="profile-reach-hint" data-profile-reach-hint="">
          How should {agentName.split(" ")[0]} reach you? An email or a phone number — one is enough.
        </p>
        <div>
          <Label htmlFor="profile-email" className="text-xs">Email</Label>
          <Input
            id="profile-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby="profile-reach-hint"
            className="mt-1 h-9"
          />
        </div>
        <div>
          <Label htmlFor="profile-phone" className="text-xs">Phone</Label>
          <Input
            id="profile-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-describedby="profile-reach-hint"
            className="mt-1 h-9"
          />
        </div>
        <div className="md:col-span-2">
          {/* A MESSAGE IS A FEW LINES (lane XF): a one-line input cut a visitor's question off at ~40 characters. The native
              element wears app/components/ui/input.tsx's border, radius and type. */}
          <Label htmlFor="profile-msg" className="text-xs">Message (optional)</Label>
          <textarea
            id="profile-msg"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="What can I help with?"
            rows={3}
            className="mt-1 block w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
          />
        </div>
      </div>

      {/* The two situation questions side by side from md, like the fields above (the component's own grid, two columns). */}
      <div className="md:[&>[data-situation-fields]]:grid-cols-2">
        <SituationFields value={situation} onChange={setSituation} idPrefix="profile-situation" compact />
      </div>

      {/* The words at 14 px from sm (lane XF), as the listing page's forms set them: 12 px is the widget floor (Y9) and this page
          has the room. The two legal links wear the listing page's outlined 44 px style (./public-showing-form.tsx), so the
          brokerage's two public pages draw them one way. The words, label and boxes are the component's, unchanged. */}
      <ConsentBoxes {...consent.boxProps} idPrefix="profile-consent" compact className="pt-1 sm:text-sm [&_[data-privacy-notice-link]]:rounded-md [&_[data-privacy-notice-link]]:border [&_[data-privacy-notice-link]]:border-border [&_[data-privacy-notice-link]]:px-3 [&_[data-terms-link]]:min-w-11 [&_[data-terms-link]]:justify-center [&_[data-terms-link]]:rounded-md [&_[data-terms-link]]:border [&_[data-terms-link]]:border-border [&_[data-terms-link]]:px-3" />

      {error && (
        <p className="text-xs text-red-600 flex items-center gap-1">
          <AlertCircle className="h-3 w-3" />
          {error}
        </p>
      )}

      <Button
        type="submit"
        disabled={submitting}
        className="w-full text-white gap-1.5"
        style={{ backgroundColor: brand }}
      >
        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Send Message
      </Button>
    </form>
  )
}
