import type React from "react"
import { Suspense } from "react"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import {
  resolvePortalLayouts,
  determinePortalModulesForLayouts,
  portalShowsLayout,
  logPortalAccess,
  buildPortalNavForLayouts,
  type PortalView,
} from "@/lib/kernel/portal"
import { resolveContactOwnerAgent } from "@/lib/identity/resolve-contact-owner"
import { ensureContactPortalUser } from "@/lib/portal/portal-invite-core"
// THE ONE resolver (§6) — same one app/api/forms/submit/route.ts and
// app/api/open-house/attend/route.ts use.
import { resolveCapturedLanguage } from "@/lib/contact-pipeline/contact-capture"
import { recordPortalFirstAccess } from "@/lib/portal/portal-first-access"
import { headers } from "next/headers"
import { resolveActiveImpersonation } from "@/lib/platform/impersonation"
import PortalNav from "@/app/components/features/portal/base/PortalNav"
import PortalUserMenu from "@/app/components/features/portal/base/PortalUserMenu"
import PortalChatLauncher, { CallMeBackButton, PortalAssistantHeaderButton } from "@/app/components/features/portal/ai/PortalChatLauncher"
import { TenantMarkBadge } from "@/app/components/portal/HomeCover"
import { tenantMarkFrom } from "@/lib/platform/product-brand"
import { PortalNotificationBell } from "./components/PortalNotificationBell"
import { VisitWebsiteButton } from "./components/VisitWebsiteButton"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { portalDisplayFor, readAccessibilityPreferences } from "@/lib/contacts/accessibility-preferences"

// View badge labels
const VIEW_LABELS: Record<PortalView, string> = {
  buyer: "Buyer",
  seller: "Seller",
  lifetime: "Homeowner",
}

// View badge colors
const VIEW_COLORS: Record<PortalView, string> = {
  buyer: "bg-blue-100 text-blue-800",
  seller: "bg-green-100 text-green-800",
  lifetime: "bg-purple-100 text-purple-800",
}

// Loading skeleton for nav
function NavSkeleton() {
  return (
    <div className="flex gap-2 p-4 border-b">
      {[...Array(6)].map((_, i) => (
        <Skeleton key={i} className="h-10 w-24" />
      ))}
    </div>
  )
}

export default async function PortalLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ contactId: string }>
}) {
  const { contactId } = await params
  const supabase = await createClient()

  // ── Auth check ────────────────────────────────────────────────────
  const { data: { user } } = await supabase.auth.getUser()

  // Fetch contact (without broken embedded join)
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, brokerage_id, contact_type, buyer_stage, agent_id, created_at, contact_persona, email, metadata")
    .eq("id", contactId)
    .maybeSingle()

  if (contactError || !contact) {
    redirect("/portal?error=contact_not_found")
  }

  // ── Access gate: 5 rules ─────────────────────────────────────────
  let accessGranted = false

  if (user) {
    // Rule 1: Contact's own email (client self-service)
    if (user.email?.toLowerCase() === contact.email?.toLowerCase()) {
      accessGranted = true
    }

    // Rule 2: Assigned agent — match on agents.id (canonical FK)
    if (!accessGranted && contact.agent_id) {
      const { data: ag } = await supabase
        .from("agents")
        .select("id")
        .eq("user_id", user.id)
        .eq("id", contact.agent_id)
        .maybeSingle()
      if (ag) accessGranted = true
    }

    // Rule 2b: Same-brokerage staff fallback — many agent users live only in
    // `users` (no `agents` row), so Rule 2 misses them. Allow any agent /
    // team_lead / TC / admin / broker / superadmin in the same brokerage to
    // preview their org's contact portal. This is the canonical preview path.
    if (!accessGranted) {
      const { data: ur } = await supabase
        .from("users")
        .select("user_type, brokerage_id, platform_role")
        .eq("id", user.id)
        .maybeSingle()
      // SCOPE LADDER (staff roster): 'superadmin' removed — dead as users.user_type
      // (0 live rows); broker_owner added — storable same-tenant seat that owns the brokerage.
      const STAFF_TYPES = ["agent", "team_lead", "tc", "admin", "broker", "broker_owner"]
      if (
        ur?.brokerage_id === contact.brokerage_id &&
        STAFF_TYPES.includes(ur?.user_type ?? "")
      ) {
        accessGranted = true
      }

      // Rule 2c: Platform staff with an ACTIVE impersonation session into this
      // contact's brokerage ("Enter as" a portal client from the god console).
      // resolveActiveImpersonation is defence-in-depth: it returns null unless
      // the caller is genuinely platform staff AND holds a live, unexpired session.
      if (!accessGranted) {
        const staffRole = ur?.platform_role ?? ur?.user_type ?? ""
        const imp = await resolveActiveImpersonation(user.id, staffRole).catch(() => null)
        if (imp && imp.brokerageId === contact.brokerage_id) {
          accessGranted = true
        }
      }
    }

    // Rule 3 (legacy): kept for compatibility — same logic as 2b for non-agent staff
    // if it didn't match above (e.g. cross-brokerage admin). No-op when 2b passes.

    // Rule 4: Accepted portal invite for this contact.
    //
    // `error` is destructured. supabase-js RESOLVES a refused query, so the
    // previous `const { data: invite }` turned "this read was denied" into "there
    // is no invite" and bounced a legitimate buyer to the login page with no way
    // to tell an outage from a decision. The redirect still happens — failing
    // CLOSED on an unreadable invite is right — but it is now logged as the
    // refusal it is, so the buyer support ticket has something behind it.
    //
    // lib/portal/require-contact-access.ts applies the SAME rule (accepted AND
    // unexpired) so an action can never refuse a buyer this page just admitted.
    if (!accessGranted) {
      const { data: invite, error: inviteError } = await supabase
        .from("portal_contact_invites")
        .select("status, expires_at")
        .eq("contact_id", contactId)
        .eq("email", user.email ?? "")
        .maybeSingle()
      if (inviteError) {
        console.error(
          `[portal] invite check REFUSED for contact ${contactId} (${inviteError.message}) — ` +
          "denying access, but this is an unreadable invite, not a missing one.",
        )
      }
      if (invite?.status === "accepted" && new Date(invite.expires_at) > new Date()) {
        accessGranted = true
      }
    }
  }

  if (!accessGranted) {
    redirect(`/portal/login?contactId=${contactId}`)
  }

  // ── First-access: mark invite accepted + notify agent (non-blocking) ──
  if (user && user.email?.toLowerCase() === contact.email?.toLowerCase()) {
    // ENSURE HOOK — portal clients ARE users. The OTP magic link created a real
    // auth user; on the Rule-1 match make them first-class: idempotent, best-effort
    // creation of the public.users row (user_type 'contact', id = auth uid) +
    // contacts.contact_user_id link-back. Never blocks portal access.
    await ensureContactPortalUser({
      authUserId: user.id,
      authEmail:  user.email ?? null,
      contact: {
        id:           contact.id,
        email:        contact.email ?? null,
        first_name:   contact.first_name ?? null,
        last_name:    contact.last_name ?? null,
        brokerage_id: contact.brokerage_id ?? null,
      },
    }).catch(() => {})

    // FIRST ACCESS — mark the invite accepted, capture the browser language, tell
    // the agent. Recorded through lib/portal/portal-first-access.ts on the SERVICE
    // client, pinned to the tenant of the contact row read above (lane 87E): on
    // this caller's own session every step was refused in silence — a portal
    // client cannot read its invite (pci_agent_manage is agent-scoped) nor update
    // its own contact row — so none of it had ever happened from this door.
    //
    // TIER 3 OF resolveContactLanguage (owner ruling, wave 51/52 — task item
    // 4: "only forms capture Accept-Language"): portal invite ACCEPTANCE is
    // the client's own browser hitting this page for the first time, so its
    // Accept-Language header is a real signal — captured exactly once,
    // fill-if-empty (never overwrites a language the contact or an agent
    // already set explicitly, and never overwrites an earlier capture).
    // Best-effort: never blocks portal access.
    let capturedLanguage: string | null = null
    const firstAccessMetadata = (contact as { metadata?: Record<string, unknown> | null }).metadata ?? null
    try {
      const existingMetadata = firstAccessMetadata
      if (!(existingMetadata as any)?.captured_language) {
        const h = await headers()
        capturedLanguage = resolveCapturedLanguage(null, h.get("accept-language"))
      }
    } catch { /* best-effort — never blocks portal access */ }

    await recordPortalFirstAccess({
      contactId,
      brokerageId: contact.brokerage_id ?? null,
      agentId: contact.agent_id ?? null,
      contactFirstName: contact.first_name ?? null,
      existingMetadata: firstAccessMetadata,
      capturedLanguage,
    }).catch((e: unknown) => {
      console.warn("[portal] first-access record failed:", e instanceof Error ? e.message : e)
    })
  }

  // Resolve agent via kernel identity function
  const agentData = contact?.agent_id
    ? await resolveContactOwnerAgent(supabase, contact.agent_id)
    : null

  // Whether the "Live: <agent>" button is offered — a REAL, setting-derived
  // gate, not "any row exists" (CLAUDE.md §4 — no fabricated flag). Twin
  // Studio twins (agent_avatar_assets) go through the brokerage's OWN
  // approval workflow (brokerages.twins_require_approval → each twin's
  // approval_status), the exact gate /api/did/agents/session already
  // enforces at call time with a 409 — this used to just check "does ANY
  // did_avatar_id/photo/video exist" on the LEGACY agent_voice_profiles
  // table, so a portal client could see a live-looking button for a twin
  // that was still training or awaiting brokerage sign-off, tap it, and get
  // a 409 — an affordance describing a capability the session route was
  // about to refuse. Prefer the default twin's real readiness; fall back to
  // the legacy table's existence check ONLY for agents who have not migrated
  // to Twin Studio at all (that table carries no separate approval column).
  let agentHasDIDAvatar = false
  if (contact?.agent_id) {
    const { data: defaultTwin } = await supabase
      .from("agent_avatar_assets")
      .select("status, approval_status")
      .eq("agent_id", contact.agent_id)
      .eq("is_default", true)
      .maybeSingle()
    if (defaultTwin) {
      agentHasDIDAvatar = defaultTwin.status === "ready" && defaultTwin.approval_status === "approved"
    } else {
      const { data: voiceProfile } = await supabase
        .from("agent_voice_profiles")
        .select("did_photo_url, did_video_url, did_avatar_id")
        .eq("agent_id", contact.agent_id)
        .maybeSingle()
      agentHasDIDAvatar = !!(voiceProfile?.did_avatar_id || voiceProfile?.did_photo_url || voiceProfile?.did_video_url)
    }
  }

  // ACCESSIBILITY DISPLAY (wave 145, owner ruling 18) — the text size / contrast / reduced motion THE PERSON stated,
  // read through THE reader (contract C3) on this request's session client, pinned to the contact's own brokerage.
  // Nothing stated, or a refused read → the portal renders exactly as before (no class, no style); nothing is inferred.
  const accessibilityRead = contact.brokerage_id
    ? await readAccessibilityPreferences(supabase, contact.brokerage_id as string, contactId)
    : null
  const display = portalDisplayFor(accessibilityRead?.ok ? accessibilityRead.preferences : null)

  // Unread notification count for bell badge
  const { count: unreadNotifications } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("contact_id", contactId)
    .eq("is_read", false)

  // Kernel-driven portal LAYOUTS (wave 94 — "the kernel determines the portal layout").
  // A dual client's shell carries BOTH journeys' modules and nav, seller first; a
  // single-journey client's shell is exactly the one layout it always was.
  const portalLayouts = await resolvePortalLayouts(supabase, { contactId })
  const modules = await determinePortalModulesForLayouts(supabase, { contactId, layouts: portalLayouts.layouts })

  // The primary layout leads the label, the badge and the chat persona.
  const view = portalLayouts.primary

  // Build nav from kernel function — every layout's destinations, one entry each.
  const navItems = buildPortalNavForLayouts(portalLayouts.layouts, modules, contactId)

  // Portal access logged below after view is derived

  // Derive display values
  const contactName = contact.first_name || "Guest"
  const agentName = agentData?.full_name || "Your Agent"
  const isBuyer = portalShowsLayout(portalLayouts, "buyer")
  const isSeller = portalShowsLayout(portalLayouts, "seller")
  const persona = contact.contact_persona || "other"
  // Lane 90D (89D P2-9): an INVESTOR is a contact_persona riding the buyer VIEW
  // (determinePortalView returns buyer/seller/lifetime only — correct per the
  // rulings), so the badge said "Buyer" to an investor. The label reads the
  // persona; the view, the nav and every gate are unchanged.
  const viewLabel = portalLayouts.layouts.length > 1
    ? portalLayouts.layouts.map((v) => VIEW_LABELS[v]).join(" + ")
    : view === "buyer" && persona === "investor" ? "Investor" : VIEW_LABELS[view]
  // Log access with resolved view for tracing
  logPortalAccess(supabase, contactId, "layout", `view:${view}`, agentData?.id).catch(() => {})

  // THE TENANT'S BRAND on its contact portal (wave 146, lane 146Z on lane 146H's Outside-lane 9 — ruling 16 "consistent
  // portal branding"): THE one brand cascade (lib/branding/resolve-brand-context.ts resolveBrandContext — brokerage name +
  // logo the brand wizard wrote), read only AFTER the access gate above, for the contact's OWN brokerage. A brand read that
  // fails renders the portal unbranded (the palette defaults), never another tenant's mark. Wave 158 (lane 158K, T57): the
  // contact's own agent is passed so the agent's OFFICE identity heads the portal in a multi-office tenant; the cascade reads
  // that agent and office under the contact's brokerage only.
  const brand = contact.brokerage_id
    ? await (await import("@/lib/branding/resolve-brand-context")).resolveBrandContext({ brokerageId: contact.brokerage_id as string, agentUserId: agentData?.user_id ?? null }).catch(() => null)
    : null
  // The tenant's MARK beside its name (wave 159 round QZ, lane FQ3): its logo when the brand wizard stored a safe one, else its
  // initials on its brand color — the reviewer read the brokerage as grey text with no mark at all (lib/platform/product-brand.ts tenantMarkFrom).
  const brandMark = tenantMarkFrom(brand)

  return (
    <div className={`min-h-screen bg-background ${display.className}`.trim()} style={display.style}>
      <header className="border-b">
        {/* The row WRAPS: on a phone the greeting and the actions (website, bell, account) did not fit one line, and the
            account button sat 39 px past the right edge at 390 and 69 px at 360 — the whole portal scrolled sideways
            (measured on the running app, wave 159 lane ZP). The actions now drop under the greeting and stay right-aligned. */}
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            {brand ? (
              <div className="flex items-center gap-2" data-portal-brand="">
                {brandMark ? <TenantMarkBadge brand={brandMark} size="md" /> : null}
                <span className="text-sm font-semibold text-foreground">{brand.displayName}</span>
              </div>
            ) : null}
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">
                Welcome, {contactName}
              </h1>
              <Badge className={VIEW_COLORS[view]} variant="secondary">
                {viewLabel}
              </Badge>
            </div>
            {/* "Call me back" sits beside the agent it calls (lane FQ3) — as a pill fixed over the page it covered a form field,
                a price and a fit score on the buyer's Properties page and the "Next for you" line on the seller's home. Offered
                only when an agent is assigned: with none, the request reached nobody. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm text-muted-foreground">
                Your agent: {agentName}
              </p>
              {agentData ? <CallMeBackButton contactId={contactId} agentFirstName={agentData.full_name?.split(" ")[0] ?? agentName} /> : null}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <VisitWebsiteButton contactId={contactId} />
            {/* Below sm the assistant's closed button is HERE, not floating over the page (lane SC1 — it covered the buyer's
                fit score at 360). Paired with headerDock on the launcher below; from sm up it hides and the launcher floats. */}
            <PortalAssistantHeaderButton />
            <PortalNotificationBell
              contactId={contactId}
              initialUnread={unreadNotifications ?? 0}
            />
            <PortalUserMenu contact={contact} contactId={contactId} />
          </div>
        </div>
      </header>

      <Suspense fallback={<NavSkeleton />}>
        <PortalNav items={navItems} />
      </Suspense>

      <main className="container mx-auto px-4 py-8">{children}</main>

      {/* Launcher clearance (wave 159 round QZ, lane FE — the portal twin of app-shell.tsx's block): the floating launchers (the
          chat button, and the "Live" button above it when the agent's twin is ready) sit fixed over the bottom-right corner,
          and at the end of the page they covered the last card's "View Details" (buyer) and "View Documents" (seller). In flow
          after main, this block lets the end of every portal page scroll clear of them. ("Call me back" left the floating
          stack in lane FQ3 — it is in the header above, beside the agent's name.) */}
      <div aria-hidden="true" data-launcher-clearance="" className={agentHasDIDAvatar ? "h-40" : "h-28"} />

      <PortalChatLauncher
        contact={contact}
        contactId={contactId}
        isBuyer={isBuyer}
        isSeller={isSeller}
        persona={persona}
        agentFirstName={agentData?.full_name?.split(" ")[0] ?? agentName}
        agentHasDIDAvatar={agentHasDIDAvatar}
        headerDock
      />
    </div>
  )
}
