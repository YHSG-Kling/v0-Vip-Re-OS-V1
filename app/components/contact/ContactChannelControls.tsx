"use client"

/**
 * app/components/contact/ContactChannelControls.tsx
 *
 * Contact-level channel preference panel rendered on the contact/lead record.
 * Controls:
 *   - Preferred outreach channel (email, sms, phone, direct_mail, social platforms)
 *   - Social handles (facebook, instagram, linkedin, twitter)
 *   - Call stop flag — kill switch blocking all inbound + outbound calls
 *
 * Persists via updateChannelControls server action.
 * Renders as a compact panel suitable for sidebar or tab use.
 */

import { useEffect, useState, useTransition } from "react"
import { PhoneOff, Phone, Mail, MessageSquare, MapPin, Facebook, Instagram, Linkedin, Twitter, ChevronDown, Save, Loader2, AlertTriangle } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  updateChannelControls,
  getContactChannelControls,
  type PreferredChannel,
  type SocialHandles,
} from "@/app/actions/contacts/update-channel-controls"

// ─── CHANNEL OPTIONS ──────────────────────────────────────────────────────────

const CHANNEL_OPTIONS: {
  value: PreferredChannel
  label: string
  icon: React.ReactNode
  description: string
}[] = [
  {
    value: "email",
    label: "Email",
    icon: <Mail size={14} />,
    description: "Send AI-personalized email first",
  },
  {
    value: "sms",
    label: "SMS",
    icon: <MessageSquare size={14} />,
    description: "Text message outreach (requires TCPA consent)",
  },
  {
    value: "phone",
    label: "Phone call",
    icon: <Phone size={14} />,
    description: "AI ISA voice call",
  },
  {
    value: "direct_mail",
    label: "Direct mail",
    icon: <MapPin size={14} />,
    description: "Physical mailer — requires address on file",
  },
  {
    value: "facebook",
    label: "Facebook",
    icon: <Facebook size={14} />,
    description: "Facebook DM or Messenger",
  },
  {
    value: "instagram",
    label: "Instagram",
    icon: <Instagram size={14} />,
    description: "Instagram DM",
  },
  {
    value: "linkedin",
    label: "LinkedIn",
    icon: <Linkedin size={14} />,
    description: "LinkedIn message",
  },
]

// ─── PROPS ────────────────────────────────────────────────────────────────────

interface ContactChannelControlsProps {
  contactId: string
  initialPreferredChannel?: PreferredChannel | null
  initialSocialHandles?: SocialHandles | null
  initialCallStopFlag?: boolean
  onSaved?: () => void
}

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function ContactChannelControls({
  contactId,
  initialPreferredChannel,
  initialSocialHandles,
  initialCallStopFlag = false,
  onSaved,
}: ContactChannelControlsProps) {
  const [preferredChannel, setPreferredChannel] = useState<PreferredChannel>(
    initialPreferredChannel ?? "email"
  )
  const [socialHandles, setSocialHandles] = useState<SocialHandles>(
    initialSocialHandles ?? {}
  )
  const [callStopFlag, setCallStopFlag] = useState(initialCallStopFlag)
  // THE CALL-STOP RULE (wave 159 follow-up 2, lane 159A0): the switch used to toggle freely and "Toggle off to resume calling"
  // cleared a stop the PERSON asked for. Now the record says WHO put the stop on; only a staff hold can come off here, and only
  // with a written reason (lib/lead-intent/lead-opt-out.ts liftCallStopHold) — a person's own stop is lifted by their reply.
  const [storedCallStop, setStoredCallStop] = useState(initialCallStopFlag)
  const [callStopOrigin, setCallStopOrigin] = useState<"person" | "staff_hold" | "unknown" | null>(initialCallStopFlag ? "unknown" : null)
  const [liftReason, setLiftReason] = useState("")
  const stopLocked = storedCallStop && callStopOrigin !== "staff_hold"
  const lifting = storedCallStop && callStopOrigin === "staff_hold" && !callStopFlag
  const [showSocialForm, setShowSocialForm] = useState(false)
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [isPending, startTransition] = useTransition()

  const isSocialChannel = ["facebook", "instagram", "linkedin", "twitter"].includes(
    preferredChannel
  )

  // ── HYDRATE FROM THE RECORD ────────────────────────────────────────────────
  //
  // THE WRITE HALF OF THIS PANEL WAS LIVE AND THE READ HALF WAS NOT.
  // `getContactChannelControls` — the read written for exactly this component —
  // had no caller, and the only mount (the inbox ContactDetailPane) feeds
  // `initialPreferredChannel` / `initialSocialHandles` from a `conversations`
  // query that selects NEITHER column. So both props arrived undefined on every
  // render and the panel opened on its "email" / no-handles defaults for every
  // contact, whatever was actually stored — and pressing Save then WROTE those
  // defaults back over the contact's real preference.
  //
  // The server read is the authority. The initial* props are kept as the
  // pre-hydration paint only. Hydration runs once per contactId — Save is
  // disabled until it lands, so the defaults can no longer be written back
  // over a real preference by someone who clicked before the read returned.
  const [hydrated, setHydrated] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setHydrated(false)
    setLoadError(null)
    void (async () => {
      const current = await getContactChannelControls(contactId)
      if (cancelled) return
      // A REFUSED READ IS NOT A HYDRATION. `ok: false` means the record was
      // never read — forbidden, or the ownership check itself was refused. The
      // old shape could not say that: it returned `callStopFlag: false` for a
      // refusal, so an outage painted the call-suppression switch OFF and then
      // ARMED Save, offering to write that "calls are allowed" back. Leaving
      // `hydrated` false keeps Save disabled and says why, which is the only
      // honest thing a panel can do when it does not know the record's state.
      if (!current.ok) {
        setLoadError(current.error ?? "Could not load channel preferences.")
        return
      }
      setLoadError(null)
      // A null field is "no such preference" — not a reason to overwrite what
      // the caller passed in, so it leaves the prop-derived value standing.
      if (current.preferredChannel) setPreferredChannel(current.preferredChannel)
      if (current.socialHandles) setSocialHandles(current.socialHandles)
      setCallStopFlag(current.callStopFlag)
      setStoredCallStop(current.callStopFlag)
      setCallStopOrigin(current.callStopFlag ? (current.callStopOrigin ?? "unknown") : null)
      setLiftReason("")
      setHydrated(true)
    })()
    return () => {
      cancelled = true
    }
    // `dirty` is deliberately NOT a dependency — re-running on every keystroke
    // is what would clobber the edit this guard exists to protect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId])

  function handleSave() {
    startTransition(async () => {
      const result = await updateChannelControls({
        contactId,
        preferredChannel,
        socialHandles,
        callStopFlag,
        ...(lifting ? { callStopReason: liftReason.trim() } : {}),
      })
      setSaveMsg(
        result.success
          ? { ok: true, text: "Channel preferences saved." }
          : { ok: false, text: result.error ?? "Save failed." }
      )
      // A refusal's words stay up until read; a success clears itself.
      if (result.success) setTimeout(() => setSaveMsg(null), 3000)
      if (result.success) {
        // What the record now holds — read back, never assumed (another door may have stopped calls meanwhile).
        const now = await getContactChannelControls(contactId)
        if (now.ok) {
          setCallStopFlag(now.callStopFlag)
          setStoredCallStop(now.callStopFlag)
          setCallStopOrigin(now.callStopFlag ? (now.callStopOrigin ?? "unknown") : null)
        }
        setLiftReason("")
        onSaved?.()
      }
    })
  }

  return (
    <div className="space-y-4 font-sans">
      {/* ── Call Stop Toggle ─────────────────────────────────────────────── */}
      <div
        className={cn(
          "flex items-start gap-3 rounded-lg border p-3 transition-colors",
          callStopFlag
            ? "border-destructive/40 bg-destructive/5"
            : "border-border bg-muted/30"
        )}
      >
        <button
          type="button"
          role="switch"
          aria-checked={callStopFlag}
          disabled={stopLocked}
          aria-describedby={`call-stop-why-${contactId}`}
          onClick={() => { if (!stopLocked) setCallStopFlag((v) => !v) }}
          className={cn(
            "mt-0.5 relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70",
            callStopFlag
              ? "border-destructive bg-destructive"
              : "border-border bg-background"
          )}
        >
          <span
            className={cn(
              "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-md transition-transform",
              callStopFlag ? "translate-x-4" : "translate-x-0"
            )}
          />
          <span className="sr-only">Toggle call stop</span>
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            {callStopFlag ? (
              <PhoneOff size={13} className="text-destructive shrink-0" />
            ) : (
              <Phone size={13} className="text-muted-foreground shrink-0" />
            )}
            <p className="text-xs font-semibold text-foreground">
              {callStopFlag ? "Calls stopped" : "Calls allowed"}
            </p>
          </div>
          <p id={`call-stop-why-${contactId}`} className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">
            {!callStopFlag && lifting
              ? "Lifting this staff hold lets AI calls resume. Say why below — the reason is kept with the contact's record."
              : !callStopFlag
                ? "AI ISA can place and receive calls with this contact."
                : callStopOrigin === "person"
                  ? "This person asked us to stop calling, so only they can lift it: when they text or e-mail back asking to hear from us, the stop reopens from their own message."
                  : callStopOrigin === "staff_hold"
                    ? "A staff hold blocks all inbound and outbound AI calls. Someone who can work this contact may lift it, with a written reason."
                    : storedCallStop
                      ? "We cannot tell who put this call stop on, so it is treated as the person's own request and stays on — only their own reply can lift it."
                      : "Saving puts a staff hold on: all inbound and outbound AI calls are blocked for this contact."}
          </p>
          {lifting && (
            <label className="mt-2 block text-[11px] text-foreground">
              <span className="block font-medium">Why is this hold being lifted?</span>
              <input
                type="text"
                value={liftReason}
                onChange={(e) => setLiftReason(e.target.value)}
                placeholder="For example: the hold was put on the wrong contact"
                className="mt-1 w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </label>
          )}
          {callStopFlag && (
            <div className="flex items-center gap-1 mt-1.5">
              <AlertTriangle size={11} className="text-destructive shrink-0" />
              <span className="text-[10px] text-destructive font-medium">
                TCPA / DNC compliance: call stop is logged to the audit trail.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Preferred Channel Selector ───────────────────────────────────── */}
      <div>
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Preferred outreach channel
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {CHANNEL_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setPreferredChannel(opt.value)
                if (["facebook", "instagram", "linkedin", "twitter"].includes(opt.value)) {
                  setShowSocialForm(true)
                }
              }}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors",
                preferredChannel === opt.value
                  ? "border-primary/60 bg-primary/8 text-primary font-medium"
                  : "border-border bg-background text-foreground hover:bg-muted"
              )}
            >
              <span
                className={cn(
                  "shrink-0",
                  preferredChannel === opt.value
                    ? "text-primary"
                    : "text-muted-foreground"
                )}
              >
                {opt.icon}
              </span>
              <span className="truncate">{opt.label}</span>
            </button>
          ))}
        </div>
        {CHANNEL_OPTIONS.find((o) => o.value === preferredChannel) && (
          <p className="text-[10px] text-muted-foreground mt-1.5 leading-relaxed">
            {CHANNEL_OPTIONS.find((o) => o.value === preferredChannel)!.description}
          </p>
        )}
      </div>

      {/* ── Social Handles Form ──────────────────────────────────────────── */}
      {(isSocialChannel || showSocialForm) && (
        <div>
          <button
            type="button"
            onClick={() => setShowSocialForm((v) => !v)}
            className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2"
          >
            Social handles
            <ChevronDown
              size={11}
              className={cn("transition-transform", showSocialForm ? "rotate-180" : "")}
            />
          </button>

          {showSocialForm && (
            <div className="space-y-2">
              {(
                [
                  { key: "facebook", icon: <Facebook size={12} />, placeholder: "facebook.com/username" },
                  { key: "instagram", icon: <Instagram size={12} />, placeholder: "@username" },
                  { key: "linkedin", icon: <Linkedin size={12} />, placeholder: "linkedin.com/in/username" },
                  { key: "twitter", icon: <Twitter size={12} />, placeholder: "@username" },
                ] as const
              ).map((item) => (
                <div key={item.key} className="flex items-center gap-2">
                  <span className="shrink-0 text-muted-foreground w-4">{item.icon}</span>
                  <input
                    type="text"
                    value={socialHandles[item.key] ?? ""}
                    onChange={(e) =>
                      setSocialHandles((prev) => ({
                        ...prev,
                        [item.key]: e.target.value,
                      }))
                    }
                    placeholder={item.placeholder}
                    className="flex-1 min-w-0 rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Save Button + Status ─────────────────────────────────────────── */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={isPending || !hydrated || (lifting && !liftReason.trim())}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
        >
          {isPending || !hydrated ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <Save size={12} />
          )}
          {hydrated ? "Save preferences" : loadError ? "Unavailable" : "Loading preferences…"}
        </button>

        {loadError && !hydrated && (
          <p className="text-[11px] font-medium text-destructive">{loadError}</p>
        )}

        {saveMsg && (
          <p
            className={cn(
              "text-[11px] font-medium",
              saveMsg.ok ? "text-green-700" : "text-destructive"
            )}
          >
            {saveMsg.text}
          </p>
        )}
      </div>
    </div>
  )
}
