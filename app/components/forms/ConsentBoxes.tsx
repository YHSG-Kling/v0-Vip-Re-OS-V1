"use client"

/**
 * app/components/forms/ConsentBoxes.tsx — CONTRACT C15, THE ONE CONSENT COMPONENT (wave 148, lane 148B).
 *
 * Every public form that creates a contact renders THIS — no form renders its own consent checkbox
 * (scripts/one-door-consent-guard.ts holds the census). The words come from the pure contract
 * lib/kernel/compliance/consent-component.ts, the same function the server re-renders when it records what was ticked, so
 * what a person reads and what the ledger stores cannot drift.
 *
 *   · a NOTICE (since c15:2026-12-07; owner ruling G159-14) — sending the form is the request, and the reply about it uses the
 *     details given. There is no box for it: c15:2026-11-01's one required box naming email, phone call and text is retired;
 *   · OPTIONAL marketing, one explicit box per channel the form offers (email · text · phone call · direct mail);
 *   · nothing pre-checked; the way out (unsubscribe link, reply STOP) stated under the boxes.
 *
 * Accessible: native checkboxes with real <label>s, a fieldset/legend for the optional group, keyboard-operable, and the
 * required box marked aria-required. Palette tokens only (foreground / muted-foreground / border / primary).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Analytics } from "@vercel/analytics/next"
import {
  CONSENT_COMPONENT_CHANNELS,
  CONSENT_COUNSEL_REVIEW_LABEL,
  CONSENT_TERMS_HREF,
  CONSENT_WORDING_HELD_LABEL,
  DEFAULT_OFFERED_CHANNELS,
  EMPTY_CONSENT_VALUE,
  PLATFORM_CONTROLLER_NAME,
  PRIVACY_NOTICE_HREF,
  SITE_CHOICES_COOKIE,
  SITE_CHOICES_HASH,
  SITE_CHOICES_MAX_AGE_DAYS,
  SITE_NOTICE_CATEGORIES,
  consentComponentWording,
  consentSubmissionFor,
  consentWordingEntry,
  controllerStatementKey,
  isOptInRegionTimeZone,
  renderSiteWording,
  serializeSiteChoices,
  siteAcknowledgmentVersion,
  siteAnalyticsMayLoad,
  siteChoicesFromCookieHeader,
  siteTrackingChoices,
  type ConsentComponentChannel,
  type ConsentComponentSubmission,
  type ConsentComponentValue,
  type ConsentDoorKey,
  type ConsentTickBox,
  type ConsentTickEvent,
  type SiteTrackingChoices,
} from "@/lib/kernel/compliance/consent-component"

const CHANNEL_LABEL: Record<ConsentComponentChannel, string> = {
  email: "Email",
  sms: "Text messages",
  voice: "Phone calls",
  direct_mail: "Mail",
}

export interface ConsentBoxesProps {
  door: ConsentDoorKey
  /** The brokerage / agent the person is giving consent to — the server reads the same name off the form owner. */
  brandName: string
  value: ConsentComponentValue
  onChange: (next: ConsentComponentValue) => void
  /** The marketing channels this form offers (default email · text · phone). Offer direct_mail where an address is collected. */
  offered?: readonly ConsentComponentChannel[]
  /** Unique per page when a page renders more than one form. */
  idPrefix?: string
  className?: string
  /** Smaller type for compact widgets (chat, embed, kiosk side panel). */
  compact?: boolean
  /** WAVE 159 (159I): the notice this form links — the consumer notice unless the door names another (the recruiting page). */
  noticeHref?: string
  /** WAVE 159 ROUND Y (Y9): told of every box the PERSON changes — the unchecked → checked evidence (useConsentBoxes keeps it). */
  onTick?: (t: ConsentTickEvent) => void
}

/** One optional box of the c15:2026-12-09 structure: a native checkbox inside its label (the whole label is the target). */
function ConsentCheck({ id, box, title, text, checked, onToggle }: { id: string; box: ConsentTickBox; title: string; text: string; checked: boolean; onToggle: (next: boolean, via: ConsentTickEvent["via"]) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-6 cursor-pointer items-start gap-2.5 rounded-md p-1.5 hover:bg-muted/50" data-consent-box={box}>
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        checked={checked}
        onChange={(e) => onToggle(e.target.checked, (e.nativeEvent as MouseEvent).detail > 0 ? "pointer" : "keyboard")}
      />
      <span><span className="font-semibold text-foreground">{title}</span> {text}</span>
    </label>
  )
}

export function ConsentBoxes({ door, brandName, value, onChange, offered = DEFAULT_OFFERED_CHANNELS, idPrefix = "consent", className, compact, noticeHref = PRIVACY_NOTICE_HREF, onTick }: ConsentBoxesProps) {
  const wording = useMemo(() => consentComponentWording({ door, brandName }), [door, brandName])
  const phoneNote = useMemo(() => renderSiteWording("phone_field_note", { brandName }), [brandName])
  // WAVE 159 RESUME (159E1, G159-14 item 4): the form names who is responsible for what it collects — the brokerage as controller
  // and the platform as its processor (or the platform alone on its own forms).
  const controller = useMemo(() => renderSiteWording(controllerStatementKey(brandName), { brandName }), [brandName])
  // Wave 159 round Y (Y9): the two boxes are legal text a person must be able to read — never below 12px, even in a widget.
  const text = wording.boxA !== null ? (compact ? "text-xs leading-relaxed" : "text-sm leading-relaxed") : compact ? "text-[11px]" : "text-xs"
  const channels = CONSENT_COMPONENT_CHANNELS.filter((c) => offered.includes(c))
  // C15 c15:2026-12-07 (owner ruling G159-14): the words are drafts pending counsel, so they carry the held label; the structure
  // (a notice, then separate unchecked optional boxes) is live.
  const wordsHeld = consentWordingEntry("c15_form_consent")?.status !== "live_predates_store"
  const tick = (box: ConsentTickBox, next: boolean, via: ConsentTickEvent["via"]) =>
    onTick?.({ box, from: next ? "unchecked" : "checked", to: next ? "checked" : "unchecked", client_at_ms: Date.now(), via })
  if (wording.boxA !== null) {
    // WAVE 159 ROUND Y (Y9, addendum §4): THE TWO BOXES — Box A (service messages) and Box B (marketing calls and texts), each
    // unchecked and optional, then the separate marketing-email choice; one named sender; the legal links beside them; the
    // product-draft words labelled COUNSEL REVIEW REQUIRED. Box B is ONE box: its text and call rows tick together.
    const phoneBox = offered.includes("sms") || offered.includes("voice")
    // Wave 159 round Y review: Box B is ticked when every OFFERED phone channel is ticked. It required BOTH sms and voice, but
    // onToggle writes false for a channel that is not offered, so a form offering only texts (or only calls) could never show
    // the box as checked.
    const boxB = phoneBox && (!offered.includes("sms") || value.marketing.sms === true) && (!offered.includes("voice") || value.marketing.voice === true)
    return (
      // READABLE, AND TAPPABLE (wave 159 round QZ, lane WB): the words and notes were the muted grey at 12 px over a long block,
      // and the two legal links were ~18 px tall tap targets. The block's text is the full foreground (lane YB: 80% still read as
      // small grey type; the words, boxes and attributes are unchanged — the owner's), and each legal link is a 44 px target.
      <div className={`space-y-2 ${text} text-foreground ${className ?? ""}`} data-consent-component={wording.version} data-consent-sender={wording.brandName}>
        {/* THE LABEL LEADS THE WORDS IT QUALIFIES (wave 159 round QZ, lane UG). The owner's label is a statement about the
            WORDING — "the label every C15 two-box form shows beside its words until licensed counsel approves this exact version"
            (consent-component.ts CONSENT_COUNSEL_REVIEW_LABEL, addendum §4). It was the block's LAST line, so it sat between the
            Terms link and each form's submit button, where a visitor read "HELD" as their message being held. It now heads the
            words, the same element, words and attributes; the block ends with the legal links and the button follows them. */}
        <p className="font-medium text-foreground" data-consent-counsel-review={wording.version}>
          {CONSENT_COUNSEL_REVIEW_LABEL}{wordsHeld ? ` — ${CONSENT_WORDING_HELD_LABEL}` : ""}
        </p>
        <p className="text-foreground" data-consent-service-notice={wording.version}>{wording.serviceDelivery}</p>
        {/* ONE BOX LESS ON A PHONE (wave 159 round QZ, lane XF): inside a form card that is itself boxed (the lead form, the
            kiosk), this outline was the third box deep at 390 and left the words a ~195 px column, its legend astride the line.
            Below sm the boxes stand under their legend with no outline; from sm the outline is as it was. The words, the legend,
            the boxes and every attribute are unchanged. */}
        {/* A LEGEND THAT WRAPS SAT ON THE BORDER (wave 159 round QZ, lane YB): at 1440 the lead form's and the kiosk's two-line
            legend straddled the outline. Floated, it is an ordinary first line inside the box, and the boxes clear it. */}
        <fieldset className="space-y-1 sm:rounded-md sm:border sm:border-border sm:p-2 [&>label]:clear-left" data-consent-two-box={wording.version}>
          <legend className="float-left w-full font-medium text-foreground sm:px-1">{wording.marketingLead}</legend>
          <ConsentCheck id={`${idPrefix}-box-a`} box="box_a" title="Service and appointment messages." text={wording.boxA}
            checked={value.serviceUpdates === true}
            onToggle={(next, via) => { tick("box_a", next, via); onChange({ ...value, serviceUpdates: next }) }} />
          {phoneBox && (
            <ConsentCheck id={`${idPrefix}-box-b`} box="box_b" title="Marketing calls and texts." text={wording.marketing.sms}
              checked={boxB}
              onToggle={(next, via) => { tick("box_b", next, via); onChange({ ...value, marketing: { ...value.marketing, sms: next && offered.includes("sms"), voice: next && offered.includes("voice") } }) }} />
          )}
          {offered.includes("email") && (
            <ConsentCheck id={`${idPrefix}-marketing-email`} box="marketing_email" title="Marketing email." text={wording.marketing.email.replace(/^Marketing email: /, "")}
              checked={value.marketing.email === true}
              onToggle={(next, via) => { tick("marketing_email", next, via); onChange({ ...value, marketing: { ...value.marketing, email: next } }) }} />
          )}
          {offered.includes("direct_mail") && (
            <ConsentCheck id={`${idPrefix}-direct-mail`} box="direct_mail" title="Mail." text={wording.marketing.direct_mail.replace(/^By mail: /, "")}
              checked={value.marketing.direct_mail === true}
              onToggle={(next, via) => { tick("direct_mail", next, via); onChange({ ...value, marketing: { ...value.marketing, direct_mail: next } }) }} />
          )}
        </fieldset>
        <p>{wording.footer}</p>
        {phoneNote && (
          <p id={`${idPrefix}-phone-note`} data-consent-wording={phoneNote.key} data-consent-version={phoneNote.version}>{phoneNote.text}</p>
        )}
        {controller && <p data-consent-wording={controller.key} data-consent-version={controller.version}>{controller.text}</p>}
        <p className="flex flex-wrap gap-x-5">
          <a href={noticeHref} className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground" data-privacy-notice-link={door}>Privacy Notice and requests</a>
          <a href={CONSENT_TERMS_HREF} className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground" data-terms-link={door}>Terms</a>
        </p>
      </div>
    )
  }
  return (
    <div className={`space-y-2 ${text} text-muted-foreground ${className ?? ""}`} data-consent-component={wording.version}>
      {wording.serviceIsNotice ? (
        // WAVE 159 (159E1, G159-14): a NOTICE, not a box — sending the form is the request it covers. Nothing to tick.
        <p className="text-foreground" data-consent-service-notice={wording.version}>
          {wording.serviceDelivery}
          {wordsHeld ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
        </p>
      ) : (
        <label htmlFor={`${idPrefix}-service`} className="flex items-start gap-2 text-foreground">
          <input
            id={`${idPrefix}-service`}
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            checked={value.serviceDelivery}
            aria-required="true"
            onChange={(e) => onChange({ ...value, serviceDelivery: e.target.checked })}
          />
          <span>{wording.serviceDelivery} <span aria-hidden="true">*</span></span>
        </label>
      )}
      {channels.length > 0 && (
        <fieldset className="space-y-1.5 rounded-md border border-border p-2">
          <legend className="px-1">{wording.marketingLead}</legend>
          {channels.map((c) => (
            <label key={c} htmlFor={`${idPrefix}-${c}`} className="flex items-start gap-2">
              <input
                id={`${idPrefix}-${c}`}
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                checked={value.marketing[c]}
                onChange={(e) => onChange({ ...value, marketing: { ...value.marketing, [c]: e.target.checked } })}
              />
              <span><span className="font-medium text-foreground">{CHANNEL_LABEL[c]}.</span> {wording.marketing[c]}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p>
        {wording.footer}
        {wordsHeld && wording.serviceIsNotice ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
      </p>
      {/* WAVE 159 (159E1): every capture form asks for a phone number, and THIS line, beside the boxes, says what that number is
          for — the reply about the request. It is never the marketing consent: only a ticked optional box above is. */}
      {phoneNote && (
        <p data-consent-wording={phoneNote.key} data-consent-version={phoneNote.version}>
          {phoneNote.text}
          {phoneNote.held ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
        </p>
      )}
      {controller && <ControllerLine line={controller} />}
      {/* WAVE 158 (158J): every form that renders the ONE component links the privacy notice — the server page shows the approved
          notice version, or says plainly that it is still pending approval. The link carries no wording of its own. */}
      <p>
        <a href={noticeHref} className="underline underline-offset-2 hover:text-foreground" data-privacy-notice-link={door}>
          Privacy notice and requests
        </a>
      </p>
    </div>
  )
}

function ControllerLine({ line, className }: { line: { key: string; version: string; text: string; held: boolean }; className?: string }) {
  return (
    <p className={className} data-consent-wording={line.key} data-consent-version={line.version}>
      {line.text}
      {line.held ? <span className="ml-1 font-medium">({CONSENT_WORDING_HELD_LABEL})</span> : null}
    </p>
  )
}

/**
 * The state + submission a form needs, in one hook: `serviceGiven` gates the submit button, `submission` is what the form
 * posts (the server re-renders the words from it — it never posts text or a hash).
 */
export function useConsentBoxes(door: ConsentDoorKey, brandName: string, offered: readonly ConsentComponentChannel[] = DEFAULT_OFFERED_CHANNELS): {
  value: ConsentComponentValue
  setValue: (v: ConsentComponentValue) => void
  serviceGiven: boolean
  submission: ConsentComponentSubmission
  boxProps: Pick<ConsentBoxesProps, "door" | "brandName" | "value" | "onChange" | "offered" | "onTick">
} {
  const [value, setValue] = useState<ConsentComponentValue>(EMPTY_CONSENT_VALUE)
  // Wave 159 round Y (Y9): every box change the person makes, in order — the unchecked → checked evidence the server stores.
  const [ticks, setTicks] = useState<ConsentTickEvent[]>([])
  const onTick = useCallback((t: ConsentTickEvent) => setTicks((prev) => [...prev, t].slice(-40)), [])
  const submission = useMemo(() => consentSubmissionFor(value, { door, brandName, offered, ticks }), [value, door, brandName, offered, ticks])
  // c15:2026-12-07: the service line is a notice, so there is no box to wait for — the submission records the request itself.
  return { value, setValue, serviceGiven: submission.service_delivery, submission, boxProps: { door, brandName, value, onChange: setValue, offered, onTick } }
}

/** The wording-store key of the line every chat widget shows when it opens (wave 159, 159E1). */
const AUTOMATED_ASSISTANT_NOTICE_KEY = "ai_chat_assistant_disclosure"

/**
 * WAVE 159 (lane 159E1): THE AUTOMATED-ASSISTANT NOTICE. Both chat widgets (the brokerage widget and the lead-magnet embed)
 * showed the assistant's chosen name and picture and never said it was automated. They render THIS, under their header, from the
 * ONE wording store — a draft reads with the held label until it is approved. It lives here because both widgets already load
 * this module for their consent boxes, so it adds nothing to the import graph. A missing entry renders the plain fallback: the
 * notice is never silently dropped.
 */
export function AutomatedAssistantNotice({ brandName, className }: { brandName: string; className?: string }) {
  const notice = useMemo(() => renderSiteWording(AUTOMATED_ASSISTANT_NOTICE_KEY, { brandName }), [brandName])
  return (
    <p
      role="note"
      className={className}
      data-consent-wording={notice?.key ?? AUTOMATED_ASSISTANT_NOTICE_KEY}
      data-consent-version={notice?.version ?? "missing"}
    >
      {notice?.text ?? "This chat is answered by an automated assistant, not a person."}
      {!notice || notice.held ? <span> ({CONSENT_WORDING_HELD_LABEL})</span> : null}
    </p>
  )
}

// ─── WAVE 159 (lane 159E1) — THE WEBSITE ACKNOWLEDGMENT AND COOKIE CHOICES ────────────────────────────────────────────────────
//
// OWNER (2026-12-04): "leave ip address and cookies for tracking and add the disclosures and website acknowledgement." The root
// layout renders THIS banner on every page (public pages included), and it lives in this module on purpose: the C15 forms already
// load it, so the banner adds no module to the import graph. What it decides it decides through the ONE pure function the server
// writers call too (siteTrackingChoices), from the ONE wording store (CONSENT_WORDING_STORE) — never a text of its own.
//
//   · LAYERED: the short acknowledgment first; "Choose" opens the three categories; links go to the privacy notice, the terms and
//     the privacy-requests page (the rights-request entry point).
//   · GRANULAR: analytics and marketing are separate switches; necessary is stated, never a box. "Accept all" and "Necessary
//     only" are the SAME size and style — declining is never the harder button.
//   · GPC: a browser that sends Global Privacy Control is treated as having said no to analytics and marketing, and the banner says
//     the signal is honored (11 CCR § 7025(c)(6)); a person may still turn a category on here (§ 7025(c)(3)).
//   · ANALYTICS ARE GATED: Vercel Web Analytics loads only while analytics is on, and its beforeSend drops every event the moment
//     the choice changes to off — the script cannot be unloaded, so the gate, not the unmount, is what stops the counting.
//   · NOT IN A FRAME: an embedded widget on another site shows no banner, and runs analytics only on a choice actually made.
//   · ACCESSIBLE: a labelled, non-modal region (never a wall), native checkboxes with real labels, buttons at least 36 px tall
//     with a visible focus ring, and a polite live region that announces a saved choice.

const SITE_BRAND = "This website"
const TERMS_HREF = "/legal"
const PRIVACY_REQUESTS_HREF = "/privacy/request"
const BUTTON =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"

interface BrowserSiteState {
  choices: SiteTrackingChoices
  framed: boolean
  reopenable: boolean
}

function readBrowserSiteState(): BrowserSiteState {
  let cookieValue: string | null = null
  try { cookieValue = siteChoicesFromCookieHeader(document.cookie) } catch { cookieValue = null }
  let gpc = false
  try { gpc = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true } catch { gpc = false }
  let timeZone: string | null = null
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone } catch { timeZone = null }
  // A frame we cannot inspect is treated as framed — the conservative reading.
  let framed = true
  try { framed = window.self !== window.top } catch { framed = true }
  let reopenable = false
  try { reopenable = /^\/(privacy|legal)(\/|$)/.test(window.location.pathname) } catch { reopenable = false }
  // An unreadable time zone is an unknown region, which counts as opt-in.
  return { choices: siteTrackingChoices({ cookieValue, gpc, optInRegion: !timeZone || isOptInRegionTimeZone(timeZone) }), framed, reopenable }
}

/** PURE read of this browser's Functional choice — what keeps an identifier in browser storage asks it first (wave 160 LP2). */
export function browserAllowsFunctional(): boolean {
  if (typeof window === "undefined") return false
  return readBrowserSiteState().choices.functional
}

/** The banner's one writer: the choice itself is a strictly necessary cookie, set whatever was chosen.
 *  @proofSeam the banner below is its runtime caller; scripts/wave159-e1-guard.ts drives it with Functional off. */
export function writeSiteChoices(analytics: boolean, marketing: boolean, functional: boolean, gpcSeen: boolean): void {
  const value = serializeSiteChoices({ ackVersion: siteAcknowledgmentVersion(), analytics, marketing, functional, gpcSeen, chosenAtMs: Date.now() })
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : ""
  document.cookie = `${SITE_CHOICES_COOKIE}=${value}; Path=/; Max-Age=${SITE_CHOICES_MAX_AGE_DAYS * 86_400}; SameSite=Lax${secure}`
}

export function SiteConsentBanner() {
  const [site, setSite] = useState<BrowserSiteState | null>(null)
  const [open, setOpen] = useState(false)
  const [managing, setManaging] = useState(false)
  const [draft, setDraft] = useState<{ analytics: boolean; marketing: boolean; functional: boolean }>({ analytics: false, marketing: false, functional: false })
  const [announcement, setAnnouncement] = useState("")
  const analyticsAllowed = useRef(false)

  const refresh = useCallback(() => {
    const next = readBrowserSiteState()
    setSite(next)
    return next
  }, [])

  const reopen = useCallback(() => {
    const now = refresh()
    // The panel starts from what is IN FORCE for this browser right now, so it never shows a state that is not the real one.
    setDraft({ analytics: now.choices.analytics, marketing: now.choices.marketing, functional: now.choices.functional })
    setManaging(true)
    setOpen(true)
  }, [refresh])

  useEffect(() => {
    const now = refresh()
    if (now.choices.needsAcknowledgment && !now.framed) setOpen(true)
    if (window.location.hash === SITE_CHOICES_HASH) reopen()
    const onHash = () => { if (window.location.hash === SITE_CHOICES_HASH) reopen() }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [refresh, reopen])

  const choices = site?.choices ?? null
  // In a frame the visitor never saw this banner, so only a choice actually made counts there.
  const analyticsOn = siteAnalyticsMayLoad(choices, site?.framed ?? true)
  useEffect(() => { analyticsAllowed.current = analyticsOn }, [analyticsOn])
  const beforeSend = useCallback(<E,>(event: E): E | null => (analyticsAllowed.current ? event : null), [])

  const save = useCallback((analytics: boolean, marketing: boolean, functional: boolean) => {
    // Off takes effect at once (the gate), before the re-render; on waits for the re-render that loads the script.
    if (!analytics) analyticsAllowed.current = false
    try {
      writeSiteChoices(analytics, marketing, functional, choices?.gpc === true)
      // Off removes what Functional kept in this browser; the partner-link cookie is httpOnly and is ignored server-side.
      if (!functional) { window.localStorage.removeItem("vip_visitor_id"); window.sessionStorage.removeItem("vip_widget_session") }
    } catch {
      setAnnouncement("Your browser blocked saving this choice. Nothing beyond necessary cookies is used until it can be saved.")
      analyticsAllowed.current = false
      setSite((s) => (s ? { ...s, choices: { ...s.choices, analytics: false, marketing: false } } : s))
      return
    }
    refresh()
    setManaging(false)
    setOpen(false)
    setAnnouncement(
      analytics || marketing || functional
        ? `Your choices are saved: functional ${functional ? "on" : "off"}, analytics ${analytics ? "on" : "off"}, visit linking ${marketing ? "on" : "off"}.`
        : "Your choices are saved: only necessary cookies are used.",
    )
  }, [choices?.gpc, refresh])

  const ack = useMemo(() => renderSiteWording("website_acknowledgment", { brandName: SITE_BRAND }), [])
  const gpcNote = useMemo(() => renderSiteWording("gpc_signal_honored", { brandName: SITE_BRAND }), [])
  // The brand sits mid-sentence here ("How long this website keeps it"), so it is written in lower case. The rendered banner
  // read "How long This website keeps it" when the screenshot was looked at (G159-14).
  const retention = useMemo(() => renderSiteWording("tracking_retention_notice", { brandName: SITE_BRAND.toLowerCase() }), [])
  // WAVE 159 RESUME (159E1, G159-14 item 4): who is responsible — the platform runs the site; each form names its own controller.
  const controller = useMemo(() => renderSiteWording("controller_statement_site", { brandName: PLATFORM_CONTROLLER_NAME }), [])
  // WAVE 159 RESUME (159E1, OC-23): the four categories of lane 159L's draft 05 §3.1, in its order and under its names.
  const categories = useMemo(
    () => SITE_NOTICE_CATEGORIES.map((c) => ({ ...c, text: renderSiteWording(c.wording, { brandName: SITE_BRAND }) })),
    [],
  )
  // WAVE 159 ROUND Y (Y9, addendum §4): where a choice reaches — this browser and this site; a widget inside another business's site
  // counts only a choice made here (siteAnalyticsMayLoad); a cookie, a QR scan or an anonymous visit is never an identity.
  const embedScope = useMemo(() => renderSiteWording("cookie_embed_scope", { brandName: SITE_BRAND.toLowerCase() }), [])
  const held = [ack, gpcNote, retention, controller, embedScope, ...categories.map((c) => c.text)].some((w) => w?.held)

  return (
    <>
      {analyticsOn && <Analytics beforeSend={beforeSend} />}
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      {site && !site.framed && !open && site.reopenable && (
        <button type="button" className={`${BUTTON} fixed bottom-4 left-4 z-40 shadow`} onClick={reopen} data-site-choices-reopen="true">
          Privacy choices
        </button>
      )}
      {site && !site.framed && open && ack && (
        <section
          role="region"
          aria-labelledby="site-consent-title"
          data-site-consent-banner={ack.version}
          className="fixed inset-x-2 bottom-2 z-50 mx-auto max-w-3xl rounded-lg border border-border bg-background p-4 text-sm text-foreground shadow-lg sm:inset-x-4 sm:bottom-4"
        >
          <h2 id="site-consent-title" className="text-base font-semibold">Your privacy choices</h2>
          <p className="mt-1 text-muted-foreground">{ack.text}</p>
          {choices?.gpc && gpcNote && (
            <p className="mt-2 rounded-md border border-border p-2" data-gpc-honored="true">{gpcNote.text}</p>
          )}
          {controller && <p className="mt-2 text-muted-foreground" data-consent-wording={controller.key}>{controller.text}</p>}
          {managing && (
            <div className="mt-3 space-y-2" id="site-consent-categories">
              {categories.map((c) =>
                c.switchId === null ? (
                  <p key={c.wording} data-site-category={c.wording}><span className="font-medium">On.</span> {c.text?.text}</p>
                ) : (
                  <label key={c.wording} htmlFor={`site-consent-${c.switchId}`} className="flex items-start gap-2" data-site-category={c.wording}>
                    <input
                      id={`site-consent-${c.switchId}`}
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
                      checked={draft[c.switchId as "analytics" | "marketing" | "functional"]}
                      onChange={(e) => setDraft({ ...draft, [c.switchId as "analytics" | "marketing" | "functional"]: e.target.checked })}
                    />
                    <span>{c.text?.text}</span>
                  </label>
                ),
              )}
              {retention && <p className="text-muted-foreground">{retention.text}</p>}
              {embedScope && <p className="text-muted-foreground" data-consent-wording={embedScope.key}>{embedScope.text}</p>}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={() => save(true, true, true)}>Accept all</button>
            <button type="button" className={BUTTON} onClick={() => save(false, false, false)}>Necessary only</button>
            {managing ? (
              <button type="button" className={BUTTON} onClick={() => save(draft.analytics, draft.marketing, draft.functional)}>Save my choices</button>
            ) : (
              <button type="button" className={BUTTON} aria-expanded={false} onClick={reopen}>Choose</button>
            )}
          </div>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <a href={PRIVACY_NOTICE_HREF} className="underline underline-offset-2 hover:text-foreground">Privacy notice</a>
            <a href={TERMS_HREF} className="underline underline-offset-2 hover:text-foreground">Terms</a>
            <a href={PRIVACY_REQUESTS_HREF} className="underline underline-offset-2 hover:text-foreground">Privacy requests (see, correct or delete your information)</a>
            {held && <span className="font-medium">{CONSENT_WORDING_HELD_LABEL}</span>}
          </p>
        </section>
      )}
    </>
  )
}
