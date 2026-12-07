/**
 * app/api/unsubscribe/route.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * THE LEGACY EMAIL-FOOTER OPT-OUT. Kept alive, repaired, and honestly labelled.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT WAS ACTUALLY WRONG — measured against the live database, in the order the
 * defects bite. The first one is worse than the one this file was opened to fix.
 *
 * 1. THIS ENDPOINT COULD NOT UNSUBSCRIBE ANYONE. NOT ONE PERSON. EVER.
 *
 *    `contacts` carries TWO distinct unique uuid columns, both defaulting to
 *    gen_random_uuid(): the primary key `id`, and a second identifier
 *    `contact_id` (constraint `contacts_contact_id_key`). They are NEVER equal —
 *    verified live: 4 contact rows, 4 non-null `contact_id` values, 0 where
 *    `contact_id = id`.
 *
 *    The link that is actually sent carries `id`.
 *    `lib/kernel/communications/assemble-email.ts:126` builds
 *    `/unsubscribe?contactId=${params.contactId}`, and `params.contactId` comes
 *    from `lib/providers/dispatch.ts:414-419`, which is the same value
 *    `checkSuppression` uses as `.eq('id', …)`. So the footer emits `contacts.id`.
 *
 *    This route looked it up with `.eq('contact_id', contactId)` — the OTHER
 *    column. Every real click therefore missed, returned 404 "Contact not found",
 *    and the person was shown "Something went wrong". A functioning opt-out
 *    mechanism is not optional under CAN-SPAM; there wasn't one.
 *
 * 2. AND IF THE LOOKUP HAD SOMEHOW MATCHED, THE WRITE WOULD HAVE BEEN REFUSED
 *    AND THE REFUSAL SWALLOWED.
 *
 *    The old code passed `contact.contact_id` into `addSuppression({ contactId })`.
 *    `contact_suppression_list.contact_id` is a FOREIGN KEY onto `contacts(id)`
 *    (live: `contact_suppression_list_contact_id_fkey`), so inserting the OTHER
 *    uuid is a foreign-key violation. `addSuppression` returns Promise<void> and
 *    destructures none of its three writes — supabase-js RESOLVES a refusal, so
 *    the violation vanished and the route returned `{ success: true }`. Its
 *    `contacts` update had the same fault in mirror image: `.eq('id', <contact_id>)`
 *    matches zero rows, which supabase-js also reports as success.
 *
 *    So the best case for this endpoint was: tell the person they are
 *    unsubscribed, write nothing, keep emailing them.
 *
 * 3. A LEAD'S FOOTER LINK POINTED AT A TABLE THAT COULD NOT CONTAIN THEM.
 *    When `dispatchEmail` is called with `leadId` and no `contactId`,
 *    dispatch.ts:398 sets `recipientId = params.leadId` and the footer is stamped
 *    with a LEAD id — pointed at a route that only ever queried `contacts`.
 *
 * 4. THE IDOR. Real, and worth stating precisely rather than loosely.
 *
 *    It is NOT an enumeration attack. `contacts.id` defaults to
 *    gen_random_uuid() — 122 bits — so ids cannot be walked. (The four seeded
 *    rows in this database carry hand-written sequential uuids, which is a
 *    seeding artefact, not the production shape.)
 *
 *    It IS an unauthenticated, untenanted, state-changing write whose only
 *    credential is an ENTITY ID — and an entity id is a lookup key, so it is in
 *    dashboard URLs, CSV exports, webhook payloads, logs, and the email footer
 *    itself. The concrete attack needs no guessing at all: FORWARD ONE MARKETING
 *    EMAIL. Whoever receives it holds a permanent working suppression capability
 *    for the original addressee, and the compliance ledger will record the result
 *    as that person's own request. An id also cannot be rotated (rotating it
 *    breaks every FK) and cannot be scoped to one channel or one send.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HARDEN, NOT REMOVE — and why that is not the comfortable answer.
 *
 * The comfortable answer is to delete this shape and serve only the m493 token.
 * It is the wrong answer, for one decisive reason: THE LINK IS ALREADY IN
 * PEOPLE'S INBOXES. `assemble-email.ts` stamps it into the footer of every
 * non-transactional email this product has ever sent, and delivered mail cannot
 * be recalled. Removing the route turns every one of those footers into a 404 —
 * replacing a broken opt-out with an absent one, which is worse both for the
 * person and under CAN-SPAM.
 *
 * Repointing the sender is also not this lane's to do: `assemble-email.ts` is
 * owned elsewhere. The exact change it needs is reported rather than made.
 *
 * So: this route is repaired, given the lead support it never had, rate-limited,
 * made to verify that its writes actually landed, and made to LABEL ITS OWN
 * PROVENANCE. Every suppression it writes carries source `email_footer_unverified`
 * — the ledger says plainly that this request arrived on a path whose credential
 * was an identifier and not a proof of possession. The compliance record should
 * not claim more certainty than the mechanism earned.
 *
 * The m493 token surface (`/unsubscribe/{token}`, app/api/unsubscribe/token) is
 * the shape that does not have any of these properties, and is what new senders
 * should emit.
 *
 * WAVE 159 (lane 159E2) — ONE NO-LOGIN DOOR FOR EVERY MARKETING EMAIL'S OPT-OUT (CAN-SPAM: no fee, nothing beyond one page;
 * RFC 8058 one-click, retrieved 2026-12-04). Three credentials reach it: the contact token (`c` + `t`, wave 148), the SIGNED
 * link (`s` — a lead, an address-only subscriber, or a token-less contact; lib/kernel/compliance/unsubscribe-link.ts
 * verifyUnsubscribeLink), and the legacy id link above (kept, still labelled unverified). Added here: GET never writes (it
 * sends the scanner / the person to the confirmation page); the page's choices (`channels`: email, and optionally texts and
 * postal mail) each land with their own provenance (`email_preference_center`); a second click writes nothing new
 * (idempotent); and every link that does not verify gets the SAME 404, so the route no longer says whether an id is a person.
 */

import { NextRequest, NextResponse } from "next/server"
import { timingSafeEqual } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { addSuppression, UNSUBSCRIBE_LINK_SOURCES, type SuppressionChannel } from "@/lib/kernel/compliance/check-suppression"
import { verifyUnsubscribeLink } from "@/lib/kernel/compliance/unsubscribe-link"
import { applyLeadOptOut, type LeadOptOutChannel } from "@/lib/lead-intent/lead-opt-out"
import { checkPublicRateLimit, publicCallerIp } from "@/lib/security/public-rate-limit"

/**
 * The ledger marker for this path. Written to `contact_suppression_list.source`
 * and, through addSuppression, to `contact_consent_events.consent_source`.
 * Greppable: it is how you find every suppression whose only credential was a
 * leakable identifier, on the day the signed/tokenised link replaces this one.
 */
const UNVERIFIED_SOURCE = "email_footer_unverified"

const APPLY_LIMIT = { limit: 10, windowMs: 60_000 }

/**
 * WAVE 148 (lane 148B — C16, owner ruling 3: "follow up that has an easy way to unsubscribe"). THE VERIFIED SHAPE: the email
 * footer and the List-Unsubscribe header now carry `?c=<contacts.id>&t=<contacts.unsubscribe_token>` (m910: the row by its key, the token as the secret) — a per-contact random credential
 * that is NOT an entity id (it appears nowhere but the unsubscribe link and rotates by updating one column). Suppressions
 * written through it carry source `email_footer` (verified) / `email_one_click` (RFC 8058 List-Unsubscribe-Post).
 * ONE-CLICK (RFC 8058): a mailbox provider POSTs `List-Unsubscribe=One-Click` (application/x-www-form-urlencoded) to the
 * header's URL with no page and no JavaScript — this route accepts that body and the query-string token.
 */
const VERIFIED_SOURCE = "email_footer"
const ONE_CLICK_SOURCE = "email_one_click"
/** 159E2: a channel the person ALSO chose on the preference page reached from an email (texts, postal mail). */
const PREFERENCE_SOURCE = "email_preference_center"
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The legacy shape only ever emitted 'email'; 'sms' was already accepted, and
 *  'mail' is admitted now that both suppression writers can express it. */
const ALLOWED: SuppressionChannel[] = ["email", "sms", "mail"]

/** contact_suppression_list.channel vocabulary → the lead row's own spelling. */
const LEAD_CHANNEL: Record<"email" | "sms" | "mail", LeadOptOutChannel> = {
  email: "email",
  sms: "sms",
  mail: "direct_mail",
}

/**
 * WAVE 159 (lane 159E2) — a page load never unsubscribes anyone. A mailbox's link scanner (and a person's preview pane) FETCHES
 * the List-Unsubscribe / footer URL; only a POST changes state (RFC 8058 §3.2: the receiver POSTs; a GET is not consent). A
 * GET here is sent, without a write, to the confirmation page that carries the same credential.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  return NextResponse.redirect(new URL(`/unsubscribe${url.search}`, url.origin), 303)
}

/** The one answer to a link that does not verify — a forged token, a bad signature, an id that matches nobody. One shape and
 *  one status for every case, so the response never tells a prober whether a person exists (159E2: the legacy "Contact not
 *  found" did). */
function invalidLink() {
  return NextResponse.json({ error: "This unsubscribe link is invalid." }, { status: 404 })
}

/** A CREDENTIALED request (token / signed link) — a mailbox provider's one-click POSTs arrive many-per-IP from its servers, so
 *  this limit is wider than the legacy id path's; the credential (122 / 128 random bits) is what stops a forger. */
const VERIFIED_LIMIT = { limit: 120, windowMs: 60_000 }

/**
 * 159E2 — THE PREFERENCE CHOICE. The page sends `channels` (email always — it is the link's own channel — plus, by the person's
 * choice, "also stop texts" / "also stop postal mail"); the one-click POST and an old page send one `channel`. Only the
 * channels this route can write are kept, email first.
 */
function requestedChannels(body: Record<string, unknown>, single: string | undefined): Array<"email" | "sms" | "mail"> {
  const raw = Array.isArray(body.channels) ? body.channels.map(String) : single ? [single] : []
  return (["email", "sms", "mail"] as const).filter((ch) => raw.includes(ch))
}

/**
 * 159E2 — IDEMPOTENT: a second click (a person double-clicking, a scanner, a provider retrying a one-click POST) finds the
 * opt-out already recorded for that identity on that channel and writes nothing new. Fails closed to "not yet recorded" (null
 * → the caller writes; a refused read is never "already done").
 */
async function alreadyOptedOut(
  supabase: ReturnType<typeof createServiceClient>,
  k: { brokerageId: string; contactId?: string | null; email?: string | null; channel: SuppressionChannel },
): Promise<boolean> {
  let q = supabase.from("contact_suppression_list").select("id, source").eq("brokerage_id", k.brokerageId).eq("channel", k.channel)
  if (k.contactId) q = q.eq("contact_id", k.contactId)
  else if (k.email) q = q.is("contact_id", null).eq("email", k.email)
  else return false
  const { data, error } = await q.limit(20)
  if (error) return false
  return ((data ?? []) as Array<{ source?: string | null }>).some((r) => UNSUBSCRIBE_LINK_SOURCES.has(String(r.source ?? "")))
}

/** Apply a verified contact's choice: one addSuppression per channel not already recorded. null = every write landed. */
async function optOutContact(
  supabase: ReturnType<typeof createServiceClient>,
  c: { id: string; brokerage_id: string; email: string | null; phone: string | null },
  channels: Array<"email" | "sms" | "mail">, how: { oneClick: boolean; signed: boolean },
): Promise<NextResponse | null> {
  for (const ch of channels) {
    if (await alreadyOptedOut(supabase, { brokerageId: c.brokerage_id, contactId: c.id, channel: ch })) continue
    const applied = await addSuppression({
      brokerageId: c.brokerage_id, contactId: c.id,
      email: ch === "email" ? c.email : null, phone: ch === "sms" ? c.phone : null,
      channel: ch,
      reason: how.oneClick ? "One-click unsubscribe (List-Unsubscribe-Post)"
        : ch === "email" ? `Unsubscribed via email footer link${how.signed ? " (signed link)" : ""}`
        : ch === "sms" ? "Chose \"also stop texts\" on the email preferences page" : "Chose \"also stop postal mail\" on the email preferences page",
      source: how.oneClick ? ONE_CLICK_SOURCE : ch === "email" ? VERIFIED_SOURCE : PREFERENCE_SOURCE,
    })
    if (!applied.suppressed || applied.contactFlagsUpdated === false) {
      console.error(`[/api/unsubscribe] suppression for contact ${c.id} channel ${ch} was REFUSED:`, applied.errors.join(" | ") || "(no error reported)")
      return NextResponse.json({ error: "We could not record that right now. Please try again." }, { status: 503 })
    }
  }
  return null
}

export async function POST(req: NextRequest) {
  try {
    const ip = await publicCallerIp()

    // JSON (the unsubscribe page) OR the RFC 8058 one-click form body; the token / channel may ride the query string.
    const url = new URL(req.url)
    const contentType = req.headers.get("content-type") ?? ""
    let body: Record<string, unknown> = {}
    if (contentType.includes("application/json")) body = await req.json().catch(() => ({}))
    else { const form = await req.formData().catch(() => null); if (form) body = Object.fromEntries(form.entries()) }
    const oneClick = String(body["List-Unsubscribe"] ?? "") === "One-Click"
    const token = String(body.token ?? url.searchParams.get("t") ?? "").trim()
    const tokenContact = String(body.c ?? url.searchParams.get("c") ?? "").trim()
    const signedLink = String(body.s ?? url.searchParams.get("s") ?? "").trim()
    const contactId = (body.contactId ?? url.searchParams.get("contactId")) as string | undefined
    const channel = (body.channel ?? url.searchParams.get("channel") ?? (token || signedLink ? "email" : undefined)) as string | undefined

    const verdict = token || signedLink ? checkPublicRateLimit("unsub-verified", ip, VERIFIED_LIMIT) : checkPublicRateLimit("unsub-legacy", ip, APPLY_LIMIT)
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(verdict.retryAfterSeconds) } },
      )
    }

    // ── 159E2 — THE SIGNED LINK: a lead, an address-only subscriber, or a token-less contact (unsubscribe-link.ts) ───────────
    if (signedLink) {
      const claim = verifyUnsubscribeLink(signedLink)
      if (!claim) return invalidLink()
      const channels: Array<"email" | "sms" | "mail"> = oneClick ? ["email"] : requestedChannels(body, channel)
      if (channels.length === 0) return NextResponse.json({ error: "channel must be email, sms or mail" }, { status: 400 })
      const supabaseS = createServiceClient()
      // WAVE 159 (159I merge) — TOMBSTONE: lane 159I's own k === 'p' branch stood here (claim = a prospect id under the platform
      // scope id, written by platform-marketing-loop.ts recordPlatformMarketingOptOut). ONE opt-out writer survives: 159E2's branch
      // below (k === 'p', claim = the address, markProspectEmailOptOut in lib/platform/prospect-capture.ts), where 159I's evidence
      // row (a `system:` actor, as the live CHECK requires) now lives. The scope check is the link's own (unsubscribe-link.ts).
      if (claim.kind === "c") {
        // The claim names its tenant; the row must be that tenant's (a claim for another tenant's id matches nothing).
        const { data: row, error: rowErr } = await supabaseS.from("contacts").select("id, brokerage_id, email, phone").eq("id", claim.id).eq("brokerage_id", claim.brokerageId).maybeSingle()
        if (rowErr) return unreadable("contacts.id (signed link)", rowErr.message)
        if (!row) return invalidLink()
        const refused = await optOutContact(supabaseS, row as { id: string; brokerage_id: string; email: string | null; phone: string | null }, channels, { oneClick, signed: true })
        return refused ?? NextResponse.json({ success: true })
      }
      if (claim.kind === "l") {
        for (const ch of channels) {
          const result = await applyLeadOptOut({
            brokerageId: claim.brokerageId, leadId: claim.id, channel: LEAD_CHANNEL[ch],
            source: ch === "mail" ? "inbound_direct_mail" : "inbound_email",
            rawMessage: oneClick ? "One-click unsubscribe (List-Unsubscribe-Post, signed link)" : `Opted out of ${ch} via the email preferences page (signed link)`,
          })
          if (!result.applied) {
            console.error(`[/api/unsubscribe] signed lead opt-out refused for ${claim.id}:`, result.error)
            return /not found|no lead/i.test(String(result.error ?? "")) ? invalidLink() : NextResponse.json({ error: "We could not record that right now. Please try again." }, { status: 503 })
          }
        }
        return NextResponse.json({ success: true })
      }
      // k === 'p' (159E2 resume — OC-21) — the PLATFORM's own email to a prospective subscriber. Recorded on the platform's prospect
      // record for that address (lib/platform/prospect-capture.ts markProspectEmailOptOut), which the follow-up ladder and the
      // dispatcher read before any platform marketing email. Never a tenant's list, never the cross-tenant platform list (that
      // would stop every brokerage from reaching the person — not what they asked). Email is the only channel the link names.
      if (claim.kind === "p") {
        if (channels.some((ch) => ch !== "email")) return NextResponse.json({ error: "This link can stop the platform's marketing emails only." }, { status: 400 })
        const { markProspectEmailOptOut } = await import("@/lib/platform/prospect-capture")
        // The platform's evidence door is handed in here (this route is not on a tenant page's graph; prospect-capture is).
        const { recordPlatformEvidence } = await import("@/lib/platform/platform-evidence")
        const stamped = await markProspectEmailOptOut(supabaseS, { email: claim.id, how: oneClick ? "One-click unsubscribe (List-Unsubscribe-Post, signed link)" : "Unsubscribed via email footer link (signed link)" }, recordPlatformEvidence)
        if (stamped === null) return NextResponse.json({ error: "We could not record that right now. Please try again." }, { status: 503 })
        // 0 rows: the platform holds no record for the address, so nothing the platform sends reaches it — the person's wish stands.
        if (stamped === 0) console.warn("[/api/unsubscribe] platform opt-out for an address with no platform record (nothing to mail)")
        return NextResponse.json({ success: true })
      }
      // k === 'e' — an ADDRESS with no contact row (an address-only newsletter subscriber): the row is keyed by the address,
      // which the dispatcher's by-address check (dispatch.ts C16) reads before every email to it. Email is the only channel
      // an address can name.
      if (await alreadyOptedOut(supabaseS, { brokerageId: claim.brokerageId, email: claim.id, channel: "email" })) return NextResponse.json({ success: true })
      const applied = await addSuppression({
        brokerageId: claim.brokerageId, contactId: null, email: claim.id, phone: null, channel: "email",
        reason: oneClick ? "One-click unsubscribe (List-Unsubscribe-Post, signed link)" : "Unsubscribed via email footer link (signed link)",
        source: oneClick ? ONE_CLICK_SOURCE : VERIFIED_SOURCE,
      })
      if (!applied.suppressed) {
        console.error(`[/api/unsubscribe] address suppression was REFUSED:`, applied.errors.join(" | ") || "(no error reported)")
        return NextResponse.json({ error: "We could not record that right now. Please try again." }, { status: 503 })
      }
      return NextResponse.json({ success: true })
    }

    if (token) {
      if (!TOKEN_RE.test(token) || !TOKEN_RE.test(tokenContact)) return NextResponse.json({ error: "This unsubscribe link is invalid." }, { status: 400 })
      const channels = oneClick ? requestedChannels({}, channel ?? "email") : requestedChannels(body, channel)
      if (channels.length === 0) return NextResponse.json({ error: "channel must be email, sms or mail" }, { status: 400 })
      const supabaseT = createServiceClient()
      // The row by its PRIMARY KEY (which row), then the SECRET compared in constant time (the credential). `*`, not a column
      // list: before m910 is applied the token column is absent from the row — every token then fails the compare (404),
      // never a refused query that reads as an outage.
      const { data: row, error: rowErr } = await supabaseT.from("contacts").select("*").eq("id", tokenContact).maybeSingle()
      if (rowErr) return unreadable("contacts.id (unsubscribe token)", rowErr.message)
      const c = row as { id: string; brokerage_id: string; email: string | null; phone: string | null; unsubscribe_token?: string | null } | null
      const stored = String(c?.unsubscribe_token ?? "")
      const matches = !!c && stored.length === token.length && timingSafeEqual(Buffer.from(stored.toLowerCase()), Buffer.from(token.toLowerCase()))
      if (!c || !matches) return invalidLink()
      const refused = await optOutContact(supabaseT, c, channels, { oneClick, signed: false })
      return refused ?? NextResponse.json({ success: true })
    }

    if (!contactId || !channel) {
      return NextResponse.json({ error: "contactId and channel are required" }, { status: 400 })
    }
    if (typeof contactId !== "string" || !ALLOWED.includes(channel as SuppressionChannel)) {
      return NextResponse.json({ error: "channel must be email, sms or mail" }, { status: 400 })
    }
    const ch = channel as "email" | "sms" | "mail"

    const supabase = createServiceClient()

    // ── RESOLVE THE ID ACROSS THE THREE SPACES IT MAY BE IN ──────────────────
    // Defect 1 above is that this route assumed one and the sender emits another.
    // Rather than swap one guess for another, resolve across all three shapes the
    // footer can actually carry, most likely first. Each read is destructured;
    // a refused read must never be reported as "no such contact", because that
    // sends a real person away believing their link is dead.

    // (a) contacts.id — what assemble-email actually stamps today.
    const { data: byId, error: byIdErr } = await supabase
      .from("contacts")
      .select("id, brokerage_id, email, phone")
      .eq("id", contactId)
      .maybeSingle()
    if (byIdErr) return unreadable("contacts.id", byIdErr.message)

    // (b) contacts.contact_id — the secondary unique uuid this route used to
    //     query. Nothing is known to emit it, but it costs one indexed read and
    //     removes the possibility that some caller elsewhere does.
    let contact = byId as { id: string; brokerage_id: string; email: string | null; phone: string | null } | null
    if (!contact) {
      const { data: bySecondary, error: bySecondaryErr } = await supabase
        .from("contacts")
        .select("id, brokerage_id, email, phone")
        .eq("contact_id", contactId)
        .maybeSingle()
      if (bySecondaryErr) return unreadable("contacts.contact_id", bySecondaryErr.message)
      contact = bySecondary as typeof contact
    }

    if (contact) {
      // 159E2: a repeat click writes nothing new (idempotent) — the first one's row already binds.
      if (await alreadyOptedOut(supabase, { brokerageId: contact.brokerage_id, contactId: contact.id, channel: ch })) return NextResponse.json({ success: true })
      // NOTE THE VALUE PASSED: `contact.id`, never `contact.contact_id`. That
      // substitution is defect 2 — the FK target is contacts(id), so the other
      // uuid is a foreign-key violation that addSuppression swallows.
      const applied = await addSuppression({
        brokerageId: contact.brokerage_id,
        contactId: contact.id,
        email: ch === "email" ? contact.email : null,
        phone: ch === "sms" ? contact.phone : null,
        channel: ch,
        reason:
          ch === "email"
            ? "Unsubscribed via email footer link"
            : ch === "sms"
              ? "Opted out via unsubscribe page"
              : "Opted out of mail via unsubscribe page",
        source: UNVERIFIED_SOURCE,
      })

      // addSuppression NOW REPORTS. It used to return void, which is why the
      // read-back below had to exist at all. Check the reported result first —
      // it carries the REAL refusal (the FK violation, the zero-row contact
      // update), which a read-back can only ever render as "absent".
      if (!applied.suppressed || applied.contactFlagsUpdated === false) {
        console.error(
          `[/api/unsubscribe] suppression for contact ${contact.id} channel ${ch} was REFUSED:`,
          applied.errors.join(" | ") || "(no error reported)",
        )
        return NextResponse.json(
          { error: "We could not record that right now. Please try again." },
          { status: 503 },
        )
      }

      // The read-back is KEPT as the independent confirmation: the result above
      // is this process's account of its own writes; this is the database's.
      const landed = await suppressionLanded(supabase, contact.brokerage_id, contact.id, ch)
      if (landed !== true) {
        console.error(
          `[/api/unsubscribe] suppression for contact ${contact.id} channel ${ch} ${landed === false ? "was NOT written" : "could not be confirmed"}`,
        )
        return NextResponse.json(
          { error: "We could not record that right now. Please try again." },
          { status: 503 },
        )
      }

      return NextResponse.json({ success: true })
    }

    // (c) leads.id — defect 3. When dispatchEmail is given a leadId and no
    //     contactId, the footer carries a LEAD id, and this route used to point
    //     it at `contacts` where it can never be found. applyLeadOptOut is the
    //     lead-side authority and writes both the flags and the bridge rows.
    const { data: lead, error: leadErr } = await supabase
      .from("leads")
      .select("id, brokerage_id")
      .eq("id", contactId)
      .maybeSingle()
    if (leadErr) return unreadable("leads.id", leadErr.message)

    if (lead) {
      const l = lead as { id: string; brokerage_id: string }
      const result = await applyLeadOptOut({
        brokerageId: l.brokerage_id,
        leadId: l.id,
        channel: LEAD_CHANNEL[ch],
        // The closest honest member of the source union: the request arrived
        // through the footer of a message we sent, not through a session.
        source: ch === "mail" ? "inbound_direct_mail" : "inbound_email",
        rawMessage: `Unsubscribed via ${ch} footer link (unverified identifier path)`,
      })
      if (!result.applied) {
        console.error(`[/api/unsubscribe] lead opt-out refused for ${l.id}:`, result.error)
        return NextResponse.json(
          { error: "We could not record that right now. Please try again." },
          { status: 503 },
        )
      }
      return NextResponse.json({ success: true })
    }

    // 159E2: the same answer a forged token gets — never "Contact not found", which told a prober the id was not a person.
    return invalidLink()
  } catch (err: any) {
    console.error("[v0] /api/unsubscribe error:", err)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

/** A refused read is OUR failure, never "we don't know you". 503, so it is retryable. */
function unreadable(where: string, message: string) {
  console.error(`[/api/unsubscribe] ${where} read refused:`, message)
  return NextResponse.json({ error: "We could not look that up right now. Please try again." }, { status: 503 })
}

/**
 * true / false / null — `null` means the check itself was refused, and is kept
 * distinct from `false` on purpose. We report success only on a definite `true`.
 */
async function suppressionLanded(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  contactId: string,
  channel: SuppressionChannel,
): Promise<boolean | null> {
  const { data, error } = await supabase
    .from("contact_suppression_list")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("contact_id", contactId)
    .eq("channel", channel)
    .limit(1)
  if (error) {
    console.error("[/api/unsubscribe] suppression read-back refused:", error.message)
    return null
  }
  return Array.isArray(data) && data.length > 0
}
