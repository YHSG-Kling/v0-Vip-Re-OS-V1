"use client"

import { useState } from "react"
import { CheckCircle, User } from "lucide-react"
import { Button } from "@/components/ui/button"
// C15 (wave 148, lane 148B): the ONE consent component (app/components/forms/ConsentBoxes.tsx).
import { ConsentBoxes, useConsentBoxes } from "@/app/components/forms/ConsentBoxes"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

// TOMBSTONE (wave 148, lane 148B — owner ruling 3, "all forms need to have the same consent boxes"): the kiosk's own one-box
// TCPA_CONSENT_TEXT(brokerageName) wording lived here. The kiosk now renders the ONE consent component (C15) named for the same
// party (consentPartyName below); the server keeps this wording only to record a cached pre-148 kiosk's submission
// (app/api/open-house/attend/route.ts, through lib/kernel/compliance/require-contact-consent.ts buildConsentText since wave 159).

/**
 * The public payload, exactly as getOpenHouseEventPublic returns it.
 *
 * This is a PUBLIC page: everything in these props ships to the browser of
 * whoever picks up the tablet. It deliberately carries no ids beyond the event
 * being signed into — no brokerage_id, no listing_id, no agent id, no agent
 * email — because the previous version of this component received all of them
 * and rendered none of them.
 */
interface PublicOpenHouseEvent {
  eventId: string
  eventDate: string
  startTime: string | null
  endTime: string | null
  listing: { address: string; city: string | null; state: string | null } | null
  brokerageName: string | null
  branding: { appName: string | null; logoUrl: string | null; primaryColor: string | null } | null
  agent: { displayName: string | null; photoUrl: string | null } | null
  /** A broker open (wave 147, lane 147Z): the visitors are cooperating agents — no consumer consent is asked of them. */
  brokerOpen?: boolean
}

interface Props {
  event: PublicOpenHouseEvent
}

const HEAR_ABOUT_OPTIONS = [
  { value: "yard_sign", label: "Yard Sign" },
  { value: "online", label: "Online" },
  { value: "agent_invitation", label: "Agent Invitation" },
  { value: "friend_family", label: "Friend / Family" },
  { value: "postcard", label: "Postcard" },
  { value: "other", label: "Other" },
]

type Step = "form" | "success"

export function SignInKiosk({ event }: Props) {
  const { agent, branding } = event
  const [step, setStep] = useState<Step>("form")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [workingWithAgent, setWorkingWithAgent] = useState<boolean | null>(null)
  const [hearAboutUs, setHearAboutUs] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const primaryColor = branding?.primaryColor ?? "#2563eb"
  const agentName = agent?.displayName ?? "Your Agent"
  /**
   * The TCPA disclosure names the party the visitor is consenting to hear from,
   * so it prefers brokerages.name — the actual entity — over the white-label
   * app name, and only falls back to a generic phrase when neither is known.
   */
  const consentPartyName = event.brokerageName ?? branding?.appName ?? "our brokerage"
  // C15 (wave 148, lane 148B): the ONE consent component — the kiosk no longer renders its own consent checkbox.
  const kioskConsent = useConsentBoxes("open_house_kiosk", consentPartyName)

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })

  const resetForm = () => {
    setStep("form")
    setFirstName("")
    setLastName("")
    setEmail("")
    setPhone("")
    setWorkingWithAgent(null)
    setHearAboutUs(null)
    kioskConsent.setValue({ serviceDelivery: false, marketing: { email: false, sms: false, voice: false, direct_mail: false } })
    setError(null)
  }

  // Success screen shows a "Check In Next Person" button instead of auto-reset

  async function handleSubmit() {
    if (!firstName.trim() || !lastName.trim() || !email.trim() || workingWithAgent === null) {
      setError("Please fill in all required fields.")
      return
    }
    if (!kioskConsent.serviceGiven && !event.brokerOpen) {
      setError("Consent is required before we can contact you across all communication channels.")
      return
    }
    setError(null)
    setSubmitting(true)

    try {
      const res = await fetch("/api/open-house/attend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.eventId,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          workingWithAgent,
          hearAboutUs: hearAboutUs ?? undefined,
          ...(event.brokerOpen
            ? { tcpaConsent: false }
            : { consent: kioskConsent.submission, tcpaConsentSource: "/open-house/sign-in" }),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? "Failed to submit. Please try again.")
      } else {
        setStep("success")
      }
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="min-h-screen w-full flex flex-col"
      style={{ backgroundColor: "#f8fafc" }}
    >
      {/* Branded header */}
      <header
        className="flex flex-col items-center gap-2 px-6 py-6 text-white"
        style={{ backgroundColor: primaryColor }}
      >
        {/* The hosting business is named even with no logo on file (wave 159 round QZ, lane SC3). */}
        {branding?.logoUrl ? (
          <img src={branding.logoUrl} alt={consentPartyName} className="h-10 object-contain" />
        ) : event.brokerageName ? (
          <p className="text-sm font-semibold">{event.brokerageName}</p>
        ) : null}
        {event.listing && (
          <div className="text-center">
            <p className="text-sm font-medium opacity-90">Open House</p>
            <h1 className="text-xl font-bold leading-tight">{event.listing.address}</h1>
            {(event.listing.city || event.listing.state) && (
              <p className="text-sm opacity-80">
                {[event.listing.city, event.listing.state].filter(Boolean).join(", ")}
              </p>
            )}
            <p className="text-sm font-medium mt-1 opacity-90">
              {fmtDate(event.eventDate)}
              {event.startTime && event.endTime && ` · ${event.startTime} – ${event.endTime}`}
            </p>
          </div>
        )}
        {agent && (
          <div className="flex items-center gap-2 mt-2">
            {agent.photoUrl ? (
              <img src={agent.photoUrl} alt={agentName} className="h-8 w-8 rounded-full object-cover" />
            ) : (
              <div className="h-8 w-8 rounded-full bg-white/20 flex items-center justify-center">
                <User className="h-4 w-4 text-white" />
              </div>
            )}
            <span className="text-sm font-medium">{agentName}</span>
          </div>
        )}
      </header>

      {/* Main content */}
      <main className="flex-1 flex flex-col items-center justify-start px-4 py-8 max-w-xl mx-auto w-full">
        {step === "success" ? (
          <div className="flex flex-col items-center gap-6">
            <SuccessScreen agentName={agentName} />
            <Button
              size="lg"
              className="w-full max-w-xs h-14 text-base"
              onClick={resetForm}
            >
              Check In Next Person
            </Button>
          </div>
        ) : (
          <div className="w-full flex flex-col gap-6">
            {/* The page always has one h1: the address above, else this heading. */}
            {event.listing ? (
              <h2 className="text-center text-lg font-semibold text-foreground">Sign In to Our Open House</h2>
            ) : (
              <h1 className="text-center text-lg font-semibold text-foreground">Sign In to Our Open House</h1>
            )}

            {/* Name row — side-by-side on tablet */}
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="flex-1 flex flex-col gap-2">
                <Label htmlFor="first-name" className="text-base">First Name *</Label>
                <Input
                  id="first-name"
                  className="h-14 text-lg"
                  placeholder="Jane"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                />
              </div>
              <div className="flex-1 flex flex-col gap-2">
                <Label htmlFor="last-name" className="text-base">Last Name *</Label>
                <Input
                  id="last-name"
                  className="h-14 text-lg"
                  placeholder="Smith"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                />
              </div>
            </div>

            {/* Email */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="email" className="text-base">Email *</Label>
              <Input
                id="email"
                type="email"
                className="h-14 text-lg"
                placeholder="jane@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                inputMode="email"
                autoComplete="email"
              />
            </div>

            {/* Phone */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="phone" className="text-base">Phone</Label>
              <Input
                id="phone"
                type="tel"
                className="h-14 text-lg"
                placeholder="(555) 000-0000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                inputMode="tel"
                autoComplete="tel"
              />
            </div>

            {/* Working with agent */}
            <div className="flex flex-col gap-3">
              <Label className="text-base">Are you working with a real estate agent? *</Label>
              <div className="flex gap-3">
                <BigToggle
                  label="Yes"
                  active={workingWithAgent === true}
                  onClick={() => setWorkingWithAgent(true)}
                  color={primaryColor}
                />
                <BigToggle
                  label="No"
                  active={workingWithAgent === false}
                  onClick={() => setWorkingWithAgent(false)}
                  color={primaryColor}
                />
              </div>
            </div>

            {/* How did you hear */}
            <div className="flex flex-col gap-3">
              <Label className="text-base">How did you hear about us?</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {HEAR_ABOUT_OPTIONS.map((opt) => (
                  <BigToggle
                    key={opt.value}
                    label={opt.label}
                    active={hearAboutUs === opt.value}
                    onClick={() => setHearAboutUs(hearAboutUs === opt.value ? null : opt.value)}
                    color={primaryColor}
                    small
                  />
                ))}
              </div>
            </div>

            {/* TCPA consent — unchecked by default per spec. A broker open asks none: its visitors are agents. */}
            {event.brokerOpen ? (
              <p className="rounded-lg border border-border bg-muted/40 p-4 text-xs text-foreground leading-relaxed">
                Broker open: agent sign-in. Your visit is recorded for the listing agent. You are not added to any consumer list.
              </p>
            ) : (
            <ConsentBoxes {...kioskConsent.boxProps} idPrefix="kiosk-consent" className="rounded-lg border border-border bg-muted/40 p-4" />
            )}

            {error && (
              <p className="text-sm text-destructive text-center" role="alert">{error}</p>
            )}

            <Button
              className="h-16 text-lg w-full rounded-xl font-semibold"
              style={{ backgroundColor: primaryColor, color: "#fff" }}
              onClick={handleSubmit}
              disabled={submitting}
            >
              {submitting ? "Submitting..." : "Sign In"}
            </Button>

            <p className="text-center text-xs text-muted-foreground leading-relaxed">
              {/* Leads belong to the brokerage (CLAUDE.md §5): the line names who the record goes to, as the consent does. */}
              Your details go to {consentPartyName}{agent?.displayName ? ` and its agent ${agent.displayName}` : ""}.
            </p>
          </div>
        )}
      </main>
    </div>
  )
}

function BigToggle({
  label,
  active,
  onClick,
  color,
  small = false,
}: {
  label: string
  active: boolean
  onClick: () => void
  color: string
  small?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex-1 rounded-xl border-2 font-semibold transition-all select-none ${
        small ? "h-12 text-sm" : "h-16 text-lg"
      } ${active ? "text-white" : "bg-background text-foreground border-border hover:bg-muted/50"}`}
      style={active ? { backgroundColor: color, borderColor: color } : {}}
    >
      {label}
    </button>
  )
}

function SuccessScreen({ agentName }: { agentName: string }) {
  return (
    <div className="flex flex-col items-center gap-6 py-16 text-center animate-in fade-in duration-300">
      <div className="flex h-24 w-24 items-center justify-center rounded-full bg-green-100">
        <CheckCircle className="h-14 w-14 text-green-600" />
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-bold text-foreground">Welcome!</h2>
        <p className="text-lg text-muted-foreground">Thank you for visiting.</p>
        <p className="text-sm text-muted-foreground mt-2">{agentName} will be in touch soon.</p>
      </div>
    </div>
  )
}
