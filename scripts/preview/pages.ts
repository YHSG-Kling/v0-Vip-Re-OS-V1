/**
 * scripts/preview/pages.ts — WHICH real pages the preview captures, as WHOM, at which widths (wave 159, round Z, lane ZP).
 * Paths are the app's own routes (app/**); a persona is a fixture seat (./fixtures.ts PERSONAS). `primary` names the
 * page's primary actions by accessible text — the keyboard check asks whether Tab reaches them with a visible focus ring.
 * `steps` drive an interactive state (open the Design Studio, choose a template…) before the screenshot.
 * NEVER imported by app/ or lib/.
 */

import { fx, PERSONAS, SELLER_PRIVATE_CANARIES } from "./fixtures"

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
  critical?: boolean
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
}

const buyer = PERSONAS.buyer.contactId!
const seller = PERSONAS.seller.contactId!

export const PAGES: PagePlan[] = [
  { id: "login", title: "Sign in", path: "/login", persona: null, extraWidths: true, critical: true, primary: ["Sign in"] },
  { id: "command-center-owner", title: "Command Center — broker owner", path: "/dashboard/admin/command-center", persona: "owner", emptyPersona: "emptyOwner", extraWidths: true, critical: true, note: "tenant-wide scope; office/team drill-down offered" },
  { id: "command-center-office", title: "Command Center — office broker", path: "/dashboard/admin/command-center", persona: "officeBroker", critical: true, note: "Harbor office only; no Cedar Hills detail" },
  { id: "command-center-teamlead", title: "Command Center — team lead", path: "/dashboard/admin/command-center", persona: "teamLead", critical: true, note: "own team only" },
  { id: "command-center-agent", title: "Command Center — agent (gate)", path: "/dashboard/admin/command-center", persona: "agent", critical: true, note: "an agent is not admitted; the gate says so in words" },
  { id: "agent-home", title: "Agent home (the agent's command surface)", path: "/dashboard/agent", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true, critical: true },
  { id: "coaching", title: "Coaching", path: "/dashboard/coaching", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true, critical: true },
  { id: "studio", title: "Marketing Studio — Content & Channel Command Center", path: "/dashboard/marketing/studio?tab=command", persona: "agent", emptyPersona: "emptyAgent", critical: true, primary: ["Design Studio"] },
  { id: "studio-gallery", title: "Design Studio — template gallery", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-design-studio-gallery", fitViewport: true },
  { id: "studio-editor", title: "Design Studio editor — trifold (unfolded + folded preview + print check)", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-design-studio", fitViewport: true },
  { id: "studio-editor-conflict", title: "Design Studio editor — a save conflict (merge dialog)", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "drive-save-conflict", fitViewport: true },
  { id: "studio-editor-restore", title: "Design Studio editor — a restore that met a newer save", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "drive-restore-conflict", fitViewport: true },
  { id: "studio-create-choice", title: "Studio Create — meeting copy or seller copy", path: "/dashboard/marketing/studio?tab=command", persona: "agent", critical: true, steps: "open-create-presentation" },
  { id: "buyer-portal-properties", title: "Buyer portal — properties", path: `/portal/${buyer}/properties`, persona: "buyer", extraWidths: true, critical: true, note: "no seller-private field (walk-away price, net sheet, seller notes) may appear", canaries: SELLER_PRIVATE_CANARIES },
  { id: "canary-control", title: "Listing showings (agent) — canary positive control", path: `/dashboard/listings/${fx("f1", 2)}/showings`, persona: "agent", canaries: SELLER_PRIVATE_CANARIES, canaryExpect: "present", note: "the agent's own listing carries the lockbox instructions; the scan must find them here or its zero on the buyer portal means nothing" },
  { id: "seller-portal", title: "Seller portal — home", path: `/portal/${seller}`, persona: "seller", critical: true },
  { id: "newsletters", title: "Newsletters", path: "/newsletters", persona: "agent", emptyPersona: "emptyAgent", critical: true },
  { id: "newsletter-preview", title: "Newsletter wizard — Step 3 generation (the preview's only source)", path: "/newsletters", persona: "agent", critical: true, steps: "newsletter-generate", note: "Step 4's preview renders only what Step 3's AI generation wrote; there is no stored-issue preview" },
  { id: "shopping", title: "Shopping — offers", path: "/dashboard/offers", persona: "agent", emptyPersona: "emptyAgent" },
  { id: "presentation", title: "Listing presentation (seller meeting deck)", path: `/dashboard/listings/presentations/${fx("fe", 1)}`, persona: "agent" },
  { id: "leads", title: "Lead Desk", path: "/leads", persona: "owner", emptyPersona: "emptyOwner" },
  { id: "contacts", title: "Contacts (CRM)", path: "/crm", persona: "agent", emptyPersona: "emptyAgent", extraWidths: true },
  { id: "listings", title: "Listings", path: "/dashboard/listings", persona: "agent", emptyPersona: "emptyAgent" },
  { id: "transactions", title: "Deals", path: "/dashboard/transactions", persona: "agent", emptyPersona: "emptyAgent" },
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
]
