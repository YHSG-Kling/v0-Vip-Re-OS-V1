/**
 * scripts/preview/pages.ts — WHICH real pages the preview captures, as WHOM, at which widths (wave 159, round Z, lane ZP).
 * Paths are the app's own routes (app/**); a persona is a fixture seat (./fixtures.ts PERSONAS). `primary` names the
 * page's primary actions by accessible text — the keyboard check asks whether Tab reaches them with a visible focus ring.
 * `steps` drive an interactive state (open the Design Studio, choose a template…) before the screenshot.
 * NEVER imported by app/ or lib/.
 */

import { fx, PERSONAS, SELLER_PRIVATE_CANARIES, TENANT } from "./fixtures"

/** The label every image carries (stamped above the app's pixels) and every manifest and doc repeats — one spelling. */
export const SCREEN_LABEL = "running app · fixture backend (not the live database)"

export interface PagePlan {
  id: string
  title: string
  path: string
  persona: string | null
  /** the empty-tenant persona for the empty-state render (null = no empty render) */
  emptyPersona?: string | null
  /** capture 360 / 768 / 1280 too */
  extraWidths?: boolean
  /** capture ONLY at these widths, in place of 390 / 1440 and the extra widths (`widthsFor` below). For a plan whose step
   *  drives the Design Studio editor's EDITING (EDITOR_EDIT_STEPS): the editor edits at 1024 px and up and is a read / review
   *  view below (design-studio-editor.tsx `setWide(window.innerWidth >= 1024)`), so at 390 the step waited for a control
   *  that is not there and timed out (independent reviewer B, round QZ). */
  widths?: readonly number[]
  critical?: boolean
  /** shoot only once the data is in: a shot with a skeleton, spinner or "Reading…" line still showing is refused (wave 160) */
  settled?: boolean
  primary?: string[]
  /** a named interactive state the driver runs before the screenshot */
  steps?: string
  /** what the reviewer should look for */
  note?: string
  /** tokens that must NOT appear in the rendered text or the server payload of this page (a hit is a measured leak) */
  canaries?: readonly string[]
  /** shoot at the viewport (a full-viewport app such as the Design Studio editor), not the content's full height */
  fitViewport?: boolean
  /** "present" marks a POSITIVE CONTROL: the canaries are expected on this (agent-side) page, proving the scan can see them */
  canaryExpect?: "absent" | "present"
  /** THE ERROR STATE (wave 159 round QZ, lane QU0): capture this plan once more (1440 and 390) with every read of these
   *  tables refused the way PostgREST refuses one (403 · 42501) — the fixture backend's /__preview/fail. The page must SAY
   *  what it could not read; a blank or an all-clear is the defect. */
  errorTables?: readonly string[]
  /** what this plan proves about access: "denied" marks a seat the page must turn away in words (the denied state). */
  state?: "denied"
}

/** the steps that EDIT in the Design Studio editor — a plan running one is captured at EDITOR_MIN_WIDTH px and up only */
export const EDITOR_EDIT_STEPS: readonly string[] = ["drive-save-conflict", "drive-restore-conflict"]
/** design-studio-editor.tsx: `setWide(window.innerWidth >= 1024)` — below it the editor is the read / review view */
export const EDITOR_MIN_WIDTH = 1024

/** The widths a plan is captured at: its own `widths` when it names them, else the base widths plus (for `extraWidths`) the extra. */
export function widthsFor(plan: Pick<PagePlan, "widths" | "extraWidths">, base: readonly number[], extra: readonly number[]): number[] {
  if (plan.widths?.length) return [...plan.widths]
  return [...base, ...(plan.extraWidths ? extra : [])]
}

const buyer = PERSONAS.buyer.contactId!
const seller = PERSONAS.seller.contactId!

export const PAGES: PagePlan[] = [
  { id: "login", title: "Sign in", path: "/login", persona: null, extraWidths: true, critical: true, primary: ["Sign in"] },
  { id: "command-center-owner", title: "Command Center — broker owner", path: "/dashboard/admin/command-center", persona: "owner", emptyPersona: "emptyOwner", extraWidths: true, critical: true, note: "tenant-wide scope; office/team drill-down offered" },
  { id: "command-center-office", title: "Command Center — office broker", path: "/dashboard/admin/command-center", persona: "officeBroker", critical: true, note: "Harbor office only; no Cedar Hills detail" },
  { id: "command-center-teamlead", title: "Command Center — team lead", path: "/dashboard/admin/command-center", persona: "teamLead", critical: true, note: "own team only" },
  { id: "command-center-agent", title: "Command Center — agent (gate)", path: "/dashboard/admin/command-center", persona: "agent", critical: true, state: "denied", note: "an agent is not admitted; the gate says so in words" },
  { id: "agent-home", title: "Agent home (the agent's command surface)", path: "/dashboard/agent", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true, critical: true },
  { id: "coaching", title: "Coaching", path: "/dashboard/coaching", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true, critical: true },
  { id: "studio", title: "Marketing Studio — Content & Channel Command Center", path: "/dashboard/marketing/studio?tab=command", persona: "agent", emptyPersona: "emptyAgent", critical: true, primary: ["Design Studio"] },
  { id: "studio-gallery", title: "Design Studio — template gallery", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-design-studio-gallery", fitViewport: true },
  { id: "studio-editor", title: "Design Studio editor — trifold (unfolded + folded preview + print check)", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-design-studio", fitViewport: true },
  { id: "studio-editor-conflict", title: "Design Studio editor — a save conflict (merge dialog)", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "drive-save-conflict", fitViewport: true, widths: [EDITOR_MIN_WIDTH, 1440] },
  { id: "studio-editor-restore", title: "Design Studio editor — a restore that met a newer save", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "drive-restore-conflict", fitViewport: true, widths: [EDITOR_MIN_WIDTH, 1440] },
  { id: "studio-create-choice", title: "Studio Create — meeting copy or seller copy", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-create-presentation" },
  { id: "buyer-portal-properties", title: "Buyer portal — properties", path: `/portal/${buyer}/properties`, persona: "buyer", extraWidths: true, critical: true, note: "no seller-private field (walk-away price, net sheet, seller notes) may appear", canaries: SELLER_PRIVATE_CANARIES },
  { id: "canary-control", title: "Listing showings (agent) — canary positive control", path: `/dashboard/listings/${fx("f1", 2)}/showings`, persona: "agent", canaries: SELLER_PRIVATE_CANARIES, canaryExpect: "present", note: "the agent's own listing carries the lockbox instructions; the scan must find them here or its zero on the buyer portal means nothing" },
  { id: "seller-portal", title: "Seller portal — home", path: `/portal/${seller}`, persona: "seller", critical: true },
  { id: "newsletters", title: "Newsletters", path: "/newsletters", persona: "agent", emptyPersona: "emptyAgent", critical: true },
  { id: "newsletter-preview", title: "Newsletter wizard — Step 3 generation (the preview's only source)", path: "/newsletters", persona: "agent", critical: true, steps: "newsletter-generate", note: "Step 4's preview renders only what Step 3's AI generation wrote; there is no stored-issue preview" },
  { id: "shopping", title: "Shopping — offers", path: "/dashboard/offers", persona: "agent", emptyPersona: "emptyAgent" },
  { id: "presentation", title: "Listing presentation (seller meeting deck)", path: `/dashboard/listings/presentations/${fx("fe", 1)}`, persona: "agent" },
  { id: "leads", title: "Lead Desk", path: "/leads", persona: "owner", emptyPersona: "emptyOwner" },
  { id: "contacts", title: "Contacts (CRM)", path: "/crm", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true, errorTables: ["contacts"] },
  { id: "listings", title: "Listings", path: "/dashboard/listings", persona: "agent", emptyPersona: "emptyAgent", errorTables: ["listings"] },
  { id: "transactions", title: "Deals", path: "/dashboard/transactions", persona: "agent", emptyPersona: "emptyAgent", errorTables: ["transactions"] },
  { id: "offer-countered", title: "Offer — signed deal: next step, backup setting, counter timeline", path: `/crm/contacts/${buyer}/offers/${fx("f9", 12)}`, persona: "agent", settled: true, widths: [360, 768, 1280], critical: true },
  { id: "offer-backup", title: "Offer — executed backup at position 2", path: `/crm/contacts/${buyer}/offers/${fx("f9", 13)}`, persona: "agent", settled: true, widths: [360, 768, 1280], critical: true },
  { id: "offer-held-fl", title: "Accepted offer held for the spouse's signature (Florida homestead)", path: `/crm/contacts/${buyer}/offers/${fx("f9", 20)}`, persona: "agent", settled: true, widths: [360, 768, 1280] },
  { id: "offer-held-oh", title: "Accepted offer held for the dower release (Ohio)", path: `/crm/contacts/${buyer}/offers/${fx("f9", 21)}`, persona: "agent", settled: true, widths: [360, 768, 1280] },
  { id: "public-under-contract", title: "Public listing — under contract, no showings", path: `/listings/${fx("f1", 1)}`, persona: null, widths: [360, 768, 1280] },
  { id: "transaction-countered", title: "Deal from the countered offer", path: `/dashboard/transactions/${fx("f2", 1)}`, persona: "agent", settled: true, widths: [360, 768, 1280] },
  { id: "academy", title: "Academy", path: "/academy", persona: "agent" },
  // the video library — the routable video surface (no presell player route exists under app/)
  { id: "videos", title: "Videos", path: "/dashboard/videos", persona: "agent", emptyPersona: "emptyAgent" },
  { id: "financials", title: "Financials", path: "/dashboard/financials", persona: "owner", emptyPersona: "emptyOwner" },
  { id: "support", title: "Support", path: "/support", persona: "agent" },
  { id: "users-settings", title: "Settings — Users", path: "/dashboard/admin/users", persona: "owner", emptyPersona: "emptyOwner" },
  { id: "assignment-rules", title: "Settings — contact assignment rules", path: "/dashboard/admin/assignment-rules", persona: "owner" },
  { id: "coordinator", title: "Transaction coordinator home", path: "/dashboard/coordinator", persona: "tc" },
  { id: "compliance", title: "Compliance home", path: "/dashboard/compliance", persona: "compliance" },
  { id: "platform-support", title: "Platform staff — support home", path: "/dashboard/support", persona: "platform" },

  // ── wave 159 round QZ (lane QU0): every family of the route manifest (scripts/preview/route-manifest.ts) has a plan, and
  //    the screens the round-Z review named as never captured are planned by name (MUST_CAPTURE). Persona = a seat whose
  //    own menu reaches the page; "state: denied" = a seat the page must turn away in words.
  // Platform staff — the tenant directory and its drill-down (superadmin only)
  { id: "superadmin-brokerages", title: "Platform — tenant directory", path: "/dashboard/superadmin/brokerages", persona: "platformAdmin", extraWidths: true, critical: true, errorTables: ["brokerages"], note: "every tenant with plan, seats and health; no tenant's private records" },
  { id: "superadmin-brokerage-detail", title: "Platform — one tenant's drill-down", path: `/dashboard/superadmin/brokerages/${TENANT}`, persona: "platformAdmin", critical: true, note: "Larkhaven Realty Group: offices, seats, plan; act-as is audited, never silent" },
  { id: "superadmin-brokerages-denied", title: "Platform tenant directory — a tenant owner (denied)", path: "/dashboard/superadmin/brokerages", persona: "owner", state: "denied", note: "a tenant seat never reaches the platform directory" },
  // Billing, plan and seats — the tenant's billing, the admin billing board, the platform's subscriptions
  { id: "settings-billing", title: "Settings — billing and plan", path: "/settings/billing", persona: "owner", emptyPersona: "emptyOwner", extraWidths: true, critical: true },
  { id: "admin-billing", title: "Administration — billing and seats", path: "/dashboard/admin/billing", persona: "owner", critical: true },
  { id: "superadmin-subscriptions", title: "Platform — subscriptions", path: "/dashboard/superadmin/subscriptions", persona: "platformAdmin" },
  { id: "settings-billing-denied", title: "Settings — billing (agent, denied)", path: "/settings/billing", persona: "agent", state: "denied", note: "an agent never sees the brokerage's invoices or card" },
  // Settings and tenant administration — users and roles
  { id: "settings-users", title: "Settings — users and roles", path: "/settings/users", persona: "owner", emptyPersona: "emptyOwner", extraWidths: true, critical: true, errorTables: ["users"] },
  { id: "settings-users-teamlead", title: "Settings — users (team lead: own team only)", path: "/settings/users", persona: "teamLead", critical: true, note: "a team lead manages their own team, never the tenant roster" },
  { id: "twin-studio", title: "Settings — Twin Studio", path: "/dashboard/settings/twin-studio", persona: "agent", critical: true },
  // Website — the tenant's website settings and the public site it publishes
  { id: "website-settings", title: "Settings — website and branding", path: "/settings/branding", persona: "owner", critical: true },
  { id: "public-site", title: "Public website — Larkhaven Realty Group", path: "/site/larkhaven-realty", persona: null, extraWidths: true, critical: true, note: "public: no sign-in, the tenant's brand, no internal wording" },
  // ── the public visitor pages (wave 159 round QZ, lane SC3): no sign-in; the tenant's own name, never internal wording ──
  { id: "public-site-empty", title: "Public website — a tenant with nothing listed yet", path: "/site/quietwater-realty", persona: null, note: "public: no sign-in; no listings, agents or articles, so those blocks are absent, not blank" },
  { id: "public-agent", title: "Public agent page — Jordan Reyes", path: "/p/jordan-reyes", persona: null, critical: true, note: "public: the agent, their brokerage, their active listings and the contact form" },
  { id: "public-listing", title: "Public listing page", path: `/listings/${fx("f1", 7)}`, persona: null, critical: true, note: "public: no seller-private field may appear", canaries: SELLER_PRIVATE_CANARIES },
  { id: "public-listing-slug", title: "Public listing page reached by its old /listing/<key> address", path: `/listing/PW${2400000 + 6 * 173}`, persona: null, critical: true, note: "public: redirects to /listings/<id>; no seller-private field may appear", canaries: SELLER_PRIVATE_CANARIES },
  { id: "open-house-signin", title: "Open house — visitor sign-in", path: `/open-house/${fx("eb", 1)}/signin`, persona: null, critical: true, primary: ["Sign In"], note: "public kiosk: the home, the host business, the consent boxes" },
  { id: "public-lead-form", title: "Public lead form", path: "/forms/larkhaven-ask", persona: null, critical: true, note: "public: names whose form it is; phone optional" },
  // Telephone
  { id: "telephone-settings", title: "Settings — telephone", path: "/settings/phone", persona: "owner", critical: true },
  { id: "admin-phone-settings", title: "Administration — telephone numbers and routing", path: "/dashboard/admin/phone-settings", persona: "owner", critical: true },
  // Video, campaigns, onboarding, communications, intelligence
  { id: "videos-create", title: "Videos — create a video", path: "/dashboard/videos/create", persona: "agent", critical: true },
  { id: "campaigns-ads", title: "Campaigns — ads", path: "/dashboard/campaigns/ads", persona: "owner", emptyPersona: "emptyOwner", critical: true },
  { id: "onboarding", title: "Onboarding — setup", path: "/dashboard/onboarding", persona: "owner", emptyPersona: "emptyOwner" },
  { id: "communications", title: "Communications", path: "/dashboard/communications", persona: "agent", emptyPersona: "emptyAgent" },
  { id: "intelligence", title: "Intelligence", path: "/dashboard/intelligence", persona: "owner" },
  // The vendor portals — a lender and a title agent are vendor CATEGORIES on a 'vendor' seat (CLAUDE.md §4)
  { id: "vendor-portal", title: "Vendor portal — photographer", path: "/vendor/dashboard", persona: "vendor", note: "own jobs and own invoices only; no deal financials" },
  { id: "lender-portal", title: "Lender portal", path: "/lender/dashboard", persona: "lender", note: "assigned files only; no commission or another party's figures" },
  { id: "title-portal", title: "Title portal", path: "/title/dashboard", persona: "titleAgent", note: "assigned orders only" },
  // Mobile
  { id: "mobile-contacts", title: "Mobile — contacts", path: "/mobile/contacts", persona: "agent" },
]
