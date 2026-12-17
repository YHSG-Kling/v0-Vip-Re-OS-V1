"use client"

/**
 * PageContextAssistant — thin client wrapper that derives `pageContext`
 * from the current URL and threads it into `InternalAIAssistant`.
 *
 * The InternalAIAssistant already accepts a pageContext prop with
 * { contactId, listingId, transactionId, offerId, pageLabel }; this
 * wrapper is the single canonical place that knows the URL → context
 * mapping so every page instantly inherits the right copilot context
 * without touching individual layouts.
 *
 * URL patterns recognized:
 *   /crm?contact=:contactId                          → contactId
 *   /dashboard/listings/[listingId]/...              → listingId
 *   /dashboard/listings/presentations/[id]           → presentationId (as listingId proxy)
 *   /dashboard/transactions/[transactionId]/...      → transactionId
 *   /dashboard/transactions/[txId]/offers/[offerId]  → transactionId + offerId
 *   /dashboard/listings/[id]/offers/[offerId]        → listingId + offerId
 *   /crm/contacts/[contactId]/offers/[offerId]   → contactId + offerId
 *   /crm/contacts/[contactId]/...                → contactId (legacy)
 *   /crm/contacts/[contactId]/...              → contactId
 *   /portal/[contactId]/...                          → contactId
 *
 * Falls back to a `pageLabel` derived from the path for non-entity pages
 * (calendar, marketing, settings, etc.) so the copilot still says "I'm on
 * the calendar page" instead of nothing.
 *
 * PURELY ADDITIVE: when no pattern matches, pageContext is undefined and
 * InternalAIAssistant behaves exactly as before.
 */

import { usePathname, useSearchParams } from "next/navigation"
import { useMemo } from "react"
import { InternalAIAssistant } from "@/app/components/shared/internal-ai-assistant"
import { IntentAffordance } from "@/app/components/shared/intent-affordance"

interface Props {
  role: string
  userId?: string
  wakeWord?: string
  /** Forwarded to InternalAIAssistant — the app shell passes "header" (its header's button opens the panel). */
  launcher?: "floating" | "header"
}

interface ResolvedContext {
  contactId?:     string
  listingId?:     string
  transactionId?: string
  offerId?:       string
  pageLabel?:     string
}

function resolveContext(pathname: string, searchParams: URLSearchParams): ResolvedContext {
  const ctx: ResolvedContext = {}

  // /crm?contact=:contactId
  if (pathname === "/crm" || pathname.startsWith("/crm/")) {
    const contactId = searchParams.get("contact") ?? searchParams.get("contactId")
    if (contactId) ctx.contactId = contactId
    ctx.pageLabel = "crm"
  }

  // /dashboard/transactions/[txId]/offers/[offerId]
  let m = pathname.match(/^\/dashboard\/transactions\/([^/]+)\/offers\/([^/]+)/)
  if (m) {
    ctx.transactionId = m[1]
    ctx.offerId = m[2]
    return { ...ctx, pageLabel: "transaction-offer" }
  }
  // /dashboard/transactions/[transactionId]/...
  m = pathname.match(/^\/dashboard\/transactions\/([^/]+)/)
  if (m) {
    ctx.transactionId = m[1]
    return { ...ctx, pageLabel: "transaction" }
  }

  // /dashboard/listings/[id]/offers/[offerId]
  m = pathname.match(/^\/dashboard\/listings\/([^/]+)\/offers\/([^/]+)/)
  if (m && m[1] !== "presentations") {
    ctx.listingId = m[1]
    ctx.offerId = m[2]
    return { ...ctx, pageLabel: "listing-offer" }
  }
  // /dashboard/listings/presentations/[id]  → treat presentation id as a listingId proxy
  m = pathname.match(/^\/dashboard\/listings\/presentations\/([^/]+)/)
  if (m) {
    ctx.listingId = m[1]
    return { ...ctx, pageLabel: "listing-presentation" }
  }
  // /dashboard/listings/[listingId]/...
  m = pathname.match(/^\/dashboard\/listings\/([^/]+)/)
  if (m && m[1] !== "presentations") {
    ctx.listingId = m[1]
    return { ...ctx, pageLabel: "listing" }
  }

  // /crm/contacts/[contactId]/offers/[offerId]
  m = pathname.match(/^\/dashboard\/buyers\/([^/]+)\/offers\/([^/]+)/)
  if (m) {
    ctx.contactId = m[1]
    ctx.offerId = m[2]
    return { ...ctx, pageLabel: "buyer-offer" }
  }
  // /crm/contacts/[contactId]/...
  m = pathname.match(/^\/dashboard\/buyers\/([^/]+)/)
  if (m) {
    ctx.contactId = m[1]
    return { ...ctx, pageLabel: "buyer" }
  }

  // /crm/contacts/[contactId]/...
  m = pathname.match(/^\/dashboard\/contacts\/([^/]+)/)
  if (m) {
    ctx.contactId = m[1]
    return { ...ctx, pageLabel: "contact" }
  }

  // /portal/[contactId]/...
  m = pathname.match(/^\/portal\/([^/]+)/)
  if (m) {
    ctx.contactId = m[1]
    return { ...ctx, pageLabel: "portal" }
  }

  // Generic page label fallback for non-entity pages
  if (!ctx.pageLabel) {
    const seg = pathname.split("/").filter(Boolean)[1] ?? pathname.split("/").filter(Boolean)[0] ?? "dashboard"
    ctx.pageLabel = seg
  }

  return ctx
}

// ─── "Describe what you want" on every domain screen (wave 159 round QZ, lane QX — QZ22) ─────────────────────────────
// Owner, verbatim: "Canva-like AI assistant behavior throughout the app". NOT a second assistant: the page's screen is derived
// HERE (the one URL → context map) and the ONE affordance (intent-affordance.tsx → /api/agentic-os/voice → C17) is bound to it
// inside the shell assistant's panel. The pages themselves are untouched. A route here must be a real page (guard-held:
// scripts/wave159-qx-guard.ts) and each screen a key of INTENT_SCREENS (scripts/intent-interface-guard.ts 6a/6b).

type CreationScreen = "design" | "video" | "marketing" | "contacts" | "deal" | "academy" | "settings"

/** PURE: the creation screen a page is (null = none — the panel is exactly as before). Module-private: the guard drives it
 *  through PageContextAssistant itself (scripts/wave159-qx-guard.ts §2 renders the component and reads the panel it builds). */
function creationScreenFor(pathname: string, searchParams: URLSearchParams): CreationScreen | null {
  if (/^\/dashboard\/marketing\/studio(\/|$)/.test(pathname)) return searchParams.get("tab") === "command" ? "design" : "marketing"
  if (/^\/dashboard\/marketing\/blog(\/|$)/.test(pathname)) return null // the blog screen mounts its own affordance
  if (/^\/dashboard\/marketing(\/|$)/.test(pathname)) return "marketing"
  if (/^\/dashboard\/videos(\/|$)/.test(pathname)) return "video"
  if (/^\/crm\/contacts\/[^/]+/.test(pathname)) return "contacts"
  if (/^\/dashboard\/transactions\/[^/]+/.test(pathname)) return "deal"
  if (/^\/academy(\/|$)/.test(pathname)) return "academy"
  if (/^\/dashboard\/settings(\/|$)/.test(pathname)) return "settings"
  return null
}

const CREATION_LABEL: Record<CreationScreen, string> = {
  design: "the Design Studio", video: "the Video Studio", marketing: "the Marketing Studio", contacts: "this contact",
  deal: "this deal", academy: "the Academy", settings: "Settings",
}

/** The one affordance, bound to the page's screen — each mount literal, so the census sees every screen it serves. */
function ContextualCreate({ screen, context }: { screen: CreationScreen; context: { contactId: string | null; listingId: string | null; transactionId: string | null } }) {
  const title = "Describe what you want"
  switch (screen) {
    case "design": return <IntentAffordance screen="design" compact title={title} context={context} />
    case "video": return <IntentAffordance screen="video" compact title={title} context={context} />
    case "marketing": return <IntentAffordance screen="marketing" compact title={title} context={context} />
    case "contacts": return <IntentAffordance screen="contacts" compact title={title} context={context} />
    case "deal": return <IntentAffordance screen="deal" compact title={title} context={context} />
    case "academy": return <IntentAffordance screen="academy" compact title={title} context={context} />
    case "settings": return <IntentAffordance screen="settings" compact title={title} context={context} />
  }
}

export function PageContextAssistant({ role, userId, wakeWord, launcher }: Props) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const pageContext = useMemo(() => {
    const sp = new URLSearchParams(searchParams?.toString() ?? "")
    return resolveContext(pathname ?? "/", sp)
  }, [pathname, searchParams])

  const contextualCreate = useMemo(() => {
    const sp = new URLSearchParams(searchParams?.toString() ?? "")
    const path = pathname ?? "/"
    const screen = creationScreenFor(path, sp)
    if (!screen) return null
    const contactId = pageContext.contactId ?? path.match(/^\/crm\/contacts\/([^/]+)/)?.[1] ?? null
    const context = { contactId, listingId: pageContext.listingId ?? null, transactionId: pageContext.transactionId ?? null }
    return { label: CREATION_LABEL[screen], node: <ContextualCreate key={`${screen}:${path}`} screen={screen} context={context} /> }
  }, [pathname, searchParams, pageContext])

  return (
    <InternalAIAssistant
      role={role}
      userId={userId}
      wakeWord={wakeWord}
      pageContext={pageContext}
      contextualCreate={contextualCreate}
      launcher={launcher}
    />
  )
}
