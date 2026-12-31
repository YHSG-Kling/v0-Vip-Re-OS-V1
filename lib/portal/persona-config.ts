// ============================================================================
// COMPREHENSIVE PERSONA CONFIGURATION SYSTEM
// ============================================================================
// This file contains ALL persona-specific configurations for the client portal
// including journey stages, widgets, resources, messaging, and UI styling

import { PERSONA_JOURNEY_TOOLS, type PersonaJourneyTool, type Persona } from "@/lib/kernel/types"
import { Home, Shield, Sparkles, TrendingUp, Plane, Heart, Users, Building, ArrowUpRight, ArrowDownRight, Clock, FileText, Video, Calculator, DollarSign, MapPin, School, Briefcase, Key, Scale, Gavel, Camera, Package, Truck, Phone, Star, Award, Target, PiggyBank, CreditCard, Percent, BarChart3, LineChart, Type as type, LucideIcon } from "lucide-react"

// ============================================================================
// TYPES
// ============================================================================

export interface PersonaWidget {
  id: string
  title: string
  description: string
  icon: LucideIcon
  dataKey: string // Key in contact.metadata to display
  format?: "currency" | "percent" | "number" | "text" | "date" | "boolean"
  emptyMessage?: string
  action?: { label: string; href: string }
  /**
   * THE RESOLVED VALUE — filled in by getPersonaWidgets from the contact's
   * metadata, undefined when that key is absent.
   *
   * §1.2 — THIS FIELD WAS THE MISSING HALF. getPersonaWidgets has always
   * produced it (`value: customFields?.[widget.dataKey]`) and the interface has
   * never declared it, so a renderer could not read the one thing the reader
   * exists to compute without casting the type away. That is why every
   * `dataKey` in this file read as writerless: the mechanism was complete
   * except for the two ends — a declared value and a render site — and the
   * render site is now app/components/portal/PersonaPropertiesDashboard.tsx
   * ("At a glance"). Absent stays UNDEFINED rather than defaulting to 0 or "":
   * the strip must be able to tell "not set" from "set to nothing", because it
   * shows `emptyMessage` for the first and the value for the second.
   */
  value?: unknown
}

export interface JourneyStage {
  id: string
  name: string
  description: string
  tasks: { id: string; title: string; description?: string; required?: boolean }[]
  resources: { title: string; type: "pdf" | "video" | "tool" | "guide" | "checklist" | "calculator"; url?: string }[]
  tips?: string[]
  estimatedDays?: number
}

export interface PersonaResource {
  title: string
  description: string
  type: "pdf" | "video" | "tool" | "guide" | "checklist" | "calculator"
  url?: string
  icon: LucideIcon
  stage?: string // Which stage this is most relevant to
}

export interface PersonaTabConfig {
  overview: { label: string; icon: LucideIcon }
  journey: { label: string; icon: LucideIcon }
  activity: { label: string; icon: LucideIcon }
  messages: { label: string; icon: LucideIcon }
}

export interface PersonaConfig {
  id: string
  label: string
  icon: LucideIcon
  color: string
  bgColor: string
  borderColor: string
  title: string
  greeting: string
  supportMessage?: string
  sensitiveContext?: boolean // For divorce, probate, etc.
  isBuyer: boolean
  isSeller: boolean
  features: string[]
  widgets: PersonaWidget[]
  journeyStages: JourneyStage[]
  resources: PersonaResource[]
  aiContext: string // Context for AI assistant
  quickActions: { label: string; href: string; icon: LucideIcon }[]
  tabs?: PersonaTabConfig // Persona-specific tab labels and icons
  /** Wave 153 (lane 153N — owner ruling B6): the POST-CONTACT journey tools this layout carries, read from THE kernel persona
   *  map (lib/kernel/types.ts PERSONA_JOURNEY_TOOLS) — never restated here. The journey page renders each tool's island. */
  journeyTools?: readonly PersonaJourneyTool[]
}

// ============================================================================
// INVESTOR CRITERIA — ONE SPELLING OF THE metadata ACCESS (§6 / §1.1)
// ============================================================================
//
// The investor persona's criteria live on contacts.metadata under three keys
// that used to be spelled TWICE: once here as widget dataKeys (display, via
// getPersonaWidgets) and once hand-picked inside
// app/components/portal/PersonaPropertiesDashboard.tsx feeding the cap-rate
// ARITHMETIC (meetsTarget, the deal analyzer's target line). Two spellings of
// one access meant a renamed key would split display from arithmetic silently.
// Both features are real and both stay — what merged is the ACCESS: the keys
// are declared once below, the widget defs reference them, and
// getInvestorCriteria() is the one accessor the dashboard's arithmetic reads.
// WAVE 159 round Z (lane ZD3, punch-list P11): THE DEFAULTS ARE GONE. They used to live here (`|| 7`, `|| "Buy and Hold"`,
// `|| 0`), so an investor who had told us NOTHING was shown "7% Target Cap" and "Strategy: Buy and Hold" as their own goal —
// an invented answer presented as the client's. A criterion the investor has not stated is now null and named in `missing`;
// the dashboard ASKS it (INVESTOR_CRITERIA_ASKS) through the investment-criteria form the journey already carries
// (app/actions/journey-tasks.ts getTaskFormFields "investment_criteria"), whose answers now land on these same keys
// (statedInvestorCriteriaFromForm). Arithmetic that needs a target (meetsTarget, the deal analyzer's target line) runs only
// when one was stated, and says "no target stated yet" otherwise.

export const INVESTOR_CRITERIA_KEYS = {
  portfolioSize:      "portfolio_size",
  targetCapRate:      "target_cap_rate",
  investmentStrategy: "investment_strategy",
} as const

export type InvestorCriterion = keyof typeof INVESTOR_CRITERIA_KEYS

/** The strategies an investor may state — ONE list (CLAUDE.md §6): the journey form's options read it too. */
export const INVESTOR_STRATEGY_OPTIONS = ["Buy and Hold", "Fix and Flip", "BRRRR", "Wholesale", "House Hacking"] as const

/** The question the portal asks for each criterion the investor has not stated (one question per missing criterion). */
export const INVESTOR_CRITERIA_ASKS: Readonly<Record<InvestorCriterion, string>> = Object.freeze({
  targetCapRate: "What cap rate does a deal need to clear for you?",
  investmentStrategy: "Which strategy are you pursuing: buy and hold, fix and flip, BRRRR, wholesale or house hacking?",
  portfolioSize: "How many investment properties do you own today?",
})

/**
 * PURE. The questions for the criteria an investor has not stated, STRATEGY FIRST: the strategy decides how her homes are
 * ordered (planPersonaRecommendations), so it is the first thing asked. The criteria card and the recommendation plan both
 * read this, so the portal asks in one order.
 */
export function investorCriteriaAsks(missing: readonly InvestorCriterion[]): string[] {
  const order: InvestorCriterion[] = ["investmentStrategy", "targetCapRate", "portfolioSize"]
  return order.filter((m) => missing.includes(m)).map((m) => INVESTOR_CRITERIA_ASKS[m])
}

/** A cap-rate target outside this band is not a target anyone states — it is a typo, and is read as not stated. */
const CAP_RATE_STATED_MIN = 0
const CAP_RATE_STATED_MAX = 30

export interface InvestorCriteria {
  /** % — the cap-rate bar a deal must clear (meetsTarget). null = NOT STATED: ask, never assume. */
  targetCapRate: number | null
  /** null = not stated. */
  investmentStrategy: string | null
  /** Properties currently owned. null = not stated (0 is a stated answer). */
  portfolioSize: number | null
  /** The criteria the investor has NOT stated, in the order the portal asks them. Empty = everything stated. */
  missing: InvestorCriterion[]
}

function statedCapRate(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null
  const n = Number(v)
  return Number.isFinite(n) && n > CAP_RATE_STATED_MIN && n <= CAP_RATE_STATED_MAX ? n : null
}
function statedStrategy(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : ""
  return t.length > 0 ? t : null
}
function statedCount(v: unknown): number | null {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && Number.isInteger(n) ? n : null
}

/** The ONE reader of the investor criteria off contacts.metadata (customFields). Nothing is defaulted. */
export function getInvestorCriteria(customFields?: Record<string, any> | null): InvestorCriteria {
  const targetCapRate = statedCapRate(customFields?.[INVESTOR_CRITERIA_KEYS.targetCapRate])
  const investmentStrategy = statedStrategy(customFields?.[INVESTOR_CRITERIA_KEYS.investmentStrategy])
  const portfolioSize = statedCount(customFields?.[INVESTOR_CRITERIA_KEYS.portfolioSize])
  const missing: InvestorCriterion[] = []
  if (targetCapRate === null) missing.push("targetCapRate")
  if (investmentStrategy === null) missing.push("investmentStrategy")
  if (portfolioSize === null) missing.push("portfolioSize")
  return { targetCapRate, investmentStrategy, portfolioSize, missing }
}

/**
 * PURE. The investor criteria a submitted investment-criteria form STATES, keyed for contacts.metadata — only values that
 * pass the same reading getInvestorCriteria applies (a cap rate in band, a strategy from the one list). Anything else is left
 * out, so a blank or garbled field never overwrites a stated answer and never becomes one.
 */
export function statedInvestorCriteriaFromForm(form: Record<string, unknown> | null | undefined): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  const cap = statedCapRate(form?.[INVESTOR_CRITERIA_KEYS.targetCapRate])
  if (cap !== null) out[INVESTOR_CRITERIA_KEYS.targetCapRate] = cap
  const strategy = statedStrategy(form?.[INVESTOR_CRITERIA_KEYS.investmentStrategy])
  if (strategy !== null && (INVESTOR_STRATEGY_OPTIONS as readonly string[]).includes(strategy)) out[INVESTOR_CRITERIA_KEYS.investmentStrategy] = strategy
  const owned = statedCount(form?.[INVESTOR_CRITERIA_KEYS.portfolioSize])
  if (owned !== null) out[INVESTOR_CRITERIA_KEYS.portfolioSize] = owned
  return out
}

/**
 * F7 (wave 160): the buyer journey forms' answers, keyed by the widget dataKeys the portal reads off contacts.metadata. They
 * only rode the activity row, so the form "saved" and every widget went on asking. Client-STATED figures: never written to
 * buyer_financial_profiles (the verified record). A blank or non-positive figure is left out — unknown stays unset.
 */
export function statedBuyerAnswersFromForm(taskType: string, form: Record<string, unknown> | null | undefined): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  const money = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null }
  const words = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null)
  if (taskType === "pre_approval") {
    const amount = money(form?.loan_amount)
    if (amount !== null) out.pre_approval_amount = amount
  } else if (taskType === "budget_setup") {
    const max = money(form?.max_budget)
    if (max !== null) out.budget_display = `Up to $${Math.round(max).toLocaleString("en-US")}`
  } else if (taskType === "criteria_setup") {
    const areas = words(form?.preferred_areas)
    if (areas) out.preferred_areas = areas
  }
  return out
}

// ============================================================================
// PERSONA CONFIGURATIONS
// ============================================================================

export const PERSONA_CONFIGS: Record<string, PersonaConfig> = {
  // -------------------------------------------------------------------------
  // BUYER PERSONAS
  // -------------------------------------------------------------------------
  first_time_buyer: {
    id: "first_time_buyer",
    label: "First-Time Buyer",
    icon: Home,
    color: "text-blue-600",
    bgColor: "bg-blue-50",
    borderColor: "border-blue-200",
    title: "First-Time Buyer Journey",
    greeting: "Welcome to homeownership!",
    supportMessage: "Buying your first home is exciting! We're here to guide you through every step.",
    isBuyer: true,
    isSeller: false,
    features: ["Journey Guide", "Mortgage Calculator", "Homebuying Checklist", "Down Payment Tracker"],
    widgets: [
      {
        id: "pre_approval",
        title: "Pre-Approval Amount",
        description: "Your maximum purchase price",
        icon: DollarSign,
        dataKey: "pre_approval_amount",
        format: "currency",
        emptyMessage: "Get pre-approved to see your buying power",
        action: { label: "Get Pre-Approved", href: "/portal/{contactId}/journey" },
      },
      {
        id: "down_payment",
        title: "Down Payment Saved",
        description: "Your savings progress",
        icon: PiggyBank,
        dataKey: "down_payment_saved",
        format: "currency",
        emptyMessage: "Track your down payment savings",
      },
      {
        id: "budget_range",
        title: "Target Budget",
        description: "Your home search range",
        icon: Target,
        dataKey: "budget_display",
        format: "text",
        emptyMessage: "Set your budget range",
      },
      {
        id: "preferred_areas",
        title: "Preferred Areas",
        description: "Neighborhoods you're interested in",
        icon: MapPin,
        dataKey: "preferred_areas",
        format: "text",
        emptyMessage: "Tell us your preferred neighborhoods",
      },
    ],
    journeyStages: [
      {
        id: "education",
        name: "Homebuying Education",
        description: "Learn the basics of buying your first home",
        estimatedDays: 7,
        tasks: [
          { id: "course", title: "Complete first-time homebuyer course", required: true },
          { id: "process", title: "Understand the buying process timeline" },
          { id: "dpa", title: "Research down payment assistance programs" },
          { id: "costs", title: "Learn about closing costs and what to expect" },
        ],
        resources: [
          { title: "First-Time Buyer Complete Guide", type: "pdf" },
          { title: "Homebuying 101 Video Series", type: "video" },
          { title: "Down Payment Assistance Finder", type: "tool" },
        ],
        tips: [
          "Many states offer down payment assistance for first-time buyers",
          "Your credit score significantly impacts your interest rate",
        ],
      },
      {
        id: "financial_prep",
        name: "Financial Preparation",
        description: "Get your finances in order for the purchase",
        estimatedDays: 14,
        tasks: [
          { id: "credit", title: "Check and improve your credit score", required: true },
          { id: "budget", title: "Calculate comfortable monthly payment" },
          { id: "savings", title: "Save for down payment and closing costs" },
          { id: "docs", title: "Gather financial documents (pay stubs, tax returns, bank statements)" },
        ],
        resources: [
          { title: "Credit Score Improvement Guide", type: "guide" },
          { title: "Affordability Calculator", type: "calculator" },
          { title: "Document Checklist", type: "checklist" },
        ],
      },
      {
        id: "pre_approval",
        name: "Mortgage Pre-Approval",
        description: "Get officially approved to buy",
        estimatedDays: 7,
        tasks: [
          { id: "research", title: "Research loan types (FHA, Conventional, VA)", required: true },
          { id: "compare", title: "Compare lender rates and fees" },
          { id: "apply", title: "Submit mortgage application" },
          { id: "letter", title: "Receive pre-approval letter", required: true },
        ],
        resources: [
          { title: "FHA vs. Conventional Comparison", type: "guide" },
          { title: "Lender Comparison Tool", type: "tool" },
        ],
      },
      {
        id: "home_search",
        name: "Home Search",
        description: "Find your perfect first home",
        estimatedDays: 30,
        tasks: [
          { id: "criteria", title: "Define must-haves vs. nice-to-haves" },
          { id: "tour", title: "Tour properties with your agent" },
          { id: "research", title: "Research neighborhoods and schools" },
          { id: "open_houses", title: "Attend open houses" },
        ],
        resources: [
          { title: "Home Search Checklist", type: "checklist" },
          { title: "Neighborhood Research Guide", type: "guide" },
          { title: "First Home Must-Haves Worksheet", type: "pdf" },
        ],
      },
      {
        id: "offer",
        name: "Making an Offer",
        description: "Submit your offer on the perfect home",
        estimatedDays: 3,
        tasks: [
          { id: "comps", title: "Review comparable sales with your agent" },
          { id: "price", title: "Determine offer price strategy" },
          { id: "contingencies", title: "Include appropriate contingencies" },
          { id: "submit", title: "Submit your offer", required: true },
        ],
        resources: [
          { title: "How to Make a Competitive Offer", type: "video" },
          { title: "Contingencies Explained", type: "guide" },
        ],
        tips: [
          "Earnest money shows the seller you're serious - typically 1-3% of purchase price",
          "Common contingencies: inspection, financing, appraisal",
        ],
      },
      {
        id: "under_contract",
        name: "Under Contract",
        description: "Complete due diligence and inspections",
        estimatedDays: 21,
        tasks: [
          { id: "inspection", title: "Schedule and attend home inspection", required: true },
          { id: "review", title: "Review inspection report and negotiate repairs" },
          { id: "appraisal", title: "Complete appraisal", required: true },
          { id: "final_approval", title: "Finalize mortgage approval", required: true },
        ],
        resources: [
          { title: "What to Expect at Your Inspection", type: "video" },
          { title: "Inspection Red Flags Guide", type: "pdf" },
          { title: "Repair Negotiation Tips", type: "guide" },
        ],
      },
      {
        id: "closing",
        name: "Closing Day",
        description: "Finalize your purchase and get your keys!",
        estimatedDays: 3,
        tasks: [
          { id: "disclosure", title: "Review closing disclosure (3 days before)", required: true },
          { id: "walkthrough", title: "Complete final walkthrough" },
          { id: "funds", title: "Wire closing funds" },
          { id: "sign", title: "Sign closing documents", required: true },
          { id: "keys", title: "Receive your keys!", required: true },
        ],
        resources: [
          { title: "Closing Day Checklist", type: "checklist" },
          { title: "Understanding Your Closing Disclosure", type: "guide" },
          { title: "New Homeowner Checklist", type: "pdf" },
        ],
        tips: [
          "Bring a valid photo ID to closing",
          "Don't make any large purchases before closing - it can affect your loan",
        ],
      },
    ],
    resources: [
      {
        title: "First-Time Buyer Complete Guide",
        description: "Everything you need to know",
        type: "pdf",
        icon: FileText,
      },
      {
        title: "Affordability Calculator",
        description: "See what you can afford",
        type: "calculator",
        icon: Calculator,
      },
      { title: "Homebuying 101 Video Series", description: "Watch and learn", type: "video", icon: Video },
    ],
    aiContext:
      "First-time homebuyer who may not be familiar with real estate terminology. Explain concepts clearly and avoid jargon. Focus on education and reassurance.",
    quickActions: [
      { label: "View Properties", href: "/portal/{contactId}/properties", icon: Home },
      { label: "My Journey", href: "/portal/{contactId}/journey", icon: Target },
      { label: "Schedule Showing", href: "/portal/{contactId}/showings", icon: Clock },
      { label: "Calculator", href: "/portal/{contactId}/properties", icon: Calculator },
    ],
  },

  military_buyer: {
    id: "military_buyer",
    label: "Military Buyer",
    icon: Shield,
    color: "text-green-600",
    bgColor: "bg-green-50",
    borderColor: "border-green-200",
    title: "Military Buyer Portal",
    greeting: "Thank you for your service!",
    supportMessage:
      "We're honored to help you find your next home. Your VA benefits make homeownership more accessible.",
    isBuyer: true,
    isSeller: false,
    features: ["VA Loan Calculator", "BAH Comparison", "Base Proximity Search", "PCS Timeline"],
    journeyTools: PERSONA_JOURNEY_TOOLS.military,
    widgets: [
      {
        id: "va_entitlement",
        title: "VA Entitlement",
        description: "Your VA loan status",
        icon: Shield,
        dataKey: "va_entitlement",
        format: "text",
        emptyMessage: "Check your VA entitlement status",
      },
      {
        id: "bah_amount",
        title: "Monthly BAH",
        description: "Basic Allowance for Housing",
        icon: DollarSign,
        dataKey: "bah_amount",
        format: "currency",
        emptyMessage: "Enter your BAH amount",
      },
      {
        id: "military_branch",
        title: "Branch & Rank",
        description: "Your military service",
        icon: Award,
        dataKey: "military_branch_rank",
        format: "text",
      },
      {
        id: "pcs_date",
        title: "PCS Date",
        description: "Permanent Change of Station",
        icon: Plane,
        dataKey: "pcs_date",
        format: "date",
        emptyMessage: "Add your PCS date",
      },
    ],
    journeyStages: [
      {
        id: "va_education",
        name: "VA Loan Education",
        description: "Understand your VA loan benefits",
        estimatedDays: 5,
        tasks: [
          { id: "benefits", title: "Review VA loan benefits (0% down, no PMI)", required: true },
          { id: "coe", title: "Obtain Certificate of Eligibility (COE)", required: true },
          { id: "funding_fee", title: "Understand VA funding fee and exemptions" },
          { id: "limits", title: "Review VA loan limits for your area" },
        ],
        resources: [
          { title: "VA Loan Complete Guide", type: "pdf" },
          { title: "COE Request Tutorial", type: "video" },
          { title: "VA Funding Fee Calculator", type: "calculator" },
        ],
        tips: [
          "Disabled veterans may be exempt from the VA funding fee",
          "VA loans have no private mortgage insurance (PMI)",
        ],
      },
      {
        id: "pcs_planning",
        name: "PCS Planning",
        description: "Coordinate your move with your home purchase",
        estimatedDays: 14,
        tasks: [
          { id: "orders", title: "Confirm PCS orders and report date", required: true },
          { id: "research", title: "Research duty station area and housing" },
          { id: "bah", title: "Calculate BAH for new location" },
          { id: "installation", title: "Connect with receiving installation housing office" },
        ],
        resources: [
          { title: "PCS Move Checklist", type: "checklist" },
          { title: "BAH Calculator", type: "calculator" },
          { title: "Base Housing Guide", type: "guide" },
        ],
      },
      {
        id: "va_pre_approval",
        name: "VA Pre-Approval",
        description: "Get pre-approved with a VA-experienced lender",
        estimatedDays: 7,
        tasks: [
          { id: "lender", title: "Select VA-approved lender", required: true },
          { id: "docs", title: "Submit LES, orders, and military documents" },
          { id: "approval", title: "Receive VA pre-approval letter", required: true },
          { id: "entitlement", title: "Verify entitlement usage" },
        ],
        resources: [
          { title: "VA Lender Comparison", type: "tool" },
          { title: "Military Documents Checklist", type: "checklist" },
        ],
      },
      {
        id: "home_search",
        name: "Home Search",
        description: "Find a home near your duty station",
        estimatedDays: 21,
        tasks: [
          { id: "proximity", title: "Search within commute distance of base" },
          { id: "dodea", title: "Evaluate school districts (DODEA if applicable)" },
          { id: "virtual", title: "Tour properties virtually if still at current station" },
          { id: "compare", title: "Compare on-base vs. off-base options" },
        ],
        resources: [
          { title: "Military-Friendly Neighborhoods Guide", type: "guide" },
          { title: "Virtual Tour Tips", type: "video" },
        ],
      },
      {
        id: "offer",
        name: "Making an Offer",
        description: "Submit a VA-compliant offer",
        estimatedDays: 3,
        tasks: [
          { id: "addendum", title: "Include VA addendum in offer" },
          { id: "escape", title: "Include VA escape clause" },
          { id: "concessions", title: "Negotiate seller concessions (up to 4%)" },
          { id: "submit", title: "Submit offer", required: true },
        ],
        resources: [
          { title: "VA Offer Strategy Guide", type: "pdf" },
          { title: "VA Escape Clause Explained", type: "guide" },
        ],
      },
      {
        id: "va_appraisal",
        name: "VA Appraisal & Inspection",
        description: "Complete VA-required appraisal and inspection",
        estimatedDays: 14,
        tasks: [
          { id: "appraisal", title: "Schedule VA appraisal", required: true },
          { id: "inspection", title: "Complete home inspection" },
          { id: "mpr", title: "Ensure property meets Minimum Property Requirements (MPR)" },
          { id: "repairs", title: "Address any required repairs" },
        ],
        resources: [
          { title: "VA Appraisal Process", type: "video" },
          { title: "MPR Requirements Guide", type: "pdf" },
        ],
      },
      {
        id: "closing",
        name: "Closing",
        description: "Close on your new home",
        estimatedDays: 7,
        tasks: [
          { id: "disclosure", title: "Review closing disclosure" },
          { id: "finance", title: "Coordinate with finance office if needed" },
          { id: "sign", title: "Sign closing documents", required: true },
          { id: "keys", title: "Welcome to your new home!", required: true },
        ],
        resources: [
          { title: "VA Closing Checklist", type: "checklist" },
          { title: "Post-Closing Guide", type: "guide" },
        ],
      },
    ],
    resources: [
      { title: "VA Loan Benefits Guide", description: "Complete overview", type: "pdf", icon: FileText },
      { title: "BAH Calculator", description: "Plan your budget", type: "calculator", icon: Calculator },
      { title: "PCS Timeline Planner", description: "Coordinate your move", type: "tool", icon: Clock },
    ],
    aiContext:
      "Military service member using VA loan benefits. Familiar with military terms like BAH, PCS, LES. Provide specific VA loan guidance and understand time constraints of military moves.",
    quickActions: [
      { label: "VA Calculator", href: "/portal/{contactId}/properties", icon: Calculator },
      { label: "Search Near Base", href: "/portal/{contactId}/properties", icon: MapPin },
      { label: "PCS Timeline", href: "/portal/{contactId}/journey", icon: Clock },
      { label: "VA Resources", href: "/portal/{contactId}/journey", icon: Shield },
    ],
  },

  luxury_buyer: {
    id: "luxury_buyer",
    label: "Luxury Buyer",
    icon: Sparkles,
    color: "text-purple-600",
    bgColor: "bg-purple-50",
    borderColor: "border-purple-200",
    title: "Luxury Property Concierge",
    greeting: "Discover extraordinary properties",
    isBuyer: true,
    isSeller: false,
    features: ["Private Listings", "Concierge Services", "Investment Analysis", "Privacy Protection"],
    widgets: [
      {
        id: "budget_range",
        title: "Investment Range",
        description: "Your property budget",
        icon: DollarSign,
        dataKey: "budget_display",
        format: "text",
      },
      {
        id: "payment_method",
        title: "Payment Method",
        description: "How you plan to purchase",
        icon: CreditCard,
        dataKey: "payment_method",
        format: "text",
      },
      {
        id: "privacy",
        title: "Privacy Level",
        description: "Your confidentiality preferences",
        icon: Shield,
        dataKey: "privacy_requirements",
        format: "text",
      },
      {
        id: "concierge",
        title: "Concierge Status",
        description: "White-glove services",
        icon: Star,
        dataKey: "concierge_services",
        format: "boolean",
      },
    ],
    journeyStages: [
      {
        id: "consultation",
        name: "Private Consultation",
        description: "Understand your lifestyle and property requirements",
        estimatedDays: 3,
        tasks: [
          { id: "meeting", title: "Schedule private consultation", required: true },
          { id: "requirements", title: "Define property requirements and lifestyle needs" },
          { id: "privacy", title: "Establish privacy and confidentiality protocols" },
          { id: "team", title: "Introduce your dedicated concierge team" },
        ],
        resources: [
          { title: "Luxury Property Guide", type: "pdf" },
          { title: "Concierge Services Overview", type: "guide" },
        ],
      },
      {
        id: "financial_planning",
        name: "Financial Planning",
        description: "Structure the optimal purchase",
        estimatedDays: 7,
        tasks: [
          { id: "structure", title: "Determine purchase structure (cash, financing, trust)" },
          { id: "wealth", title: "Coordinate with wealth advisor" },
          { id: "entity", title: "Establish purchasing entity if desired" },
          { id: "proof", title: "Prepare proof of funds" },
        ],
        resources: [
          { title: "Purchase Structure Options", type: "guide" },
          { title: "Trust & Entity Overview", type: "pdf" },
        ],
      },
      {
        id: "curated_search",
        name: "Curated Property Search",
        description: "Access exclusive and off-market properties",
        estimatedDays: 30,
        tasks: [
          { id: "off_market", title: "Review off-market opportunities" },
          { id: "private", title: "Attend private showings" },
          { id: "comparison", title: "Compare properties against criteria" },
          { id: "due_diligence", title: "Conduct preliminary due diligence" },
        ],
        resources: [
          { title: "Property Comparison Tool", type: "tool" },
          { title: "Due Diligence Checklist", type: "checklist" },
        ],
      },
      {
        id: "negotiation",
        name: "Discreet Negotiation",
        description: "Negotiate with discretion and strategy",
        estimatedDays: 7,
        tasks: [
          { id: "strategy", title: "Develop negotiation strategy" },
          { id: "offer", title: "Present offer through appropriate channels" },
          { id: "terms", title: "Negotiate terms and timeline" },
          { id: "agreement", title: "Execute purchase agreement" },
        ],
        resources: [{ title: "Luxury Negotiation Strategies", type: "guide" }],
      },
      {
        id: "due_diligence",
        name: "Comprehensive Due Diligence",
        description: "Thorough property and title examination",
        estimatedDays: 21,
        tasks: [
          { id: "inspection", title: "Premium property inspection" },
          { id: "specialists", title: "Engage specialized consultants as needed" },
          { id: "title", title: "Complete title and lien search" },
          { id: "insurance", title: "Arrange appropriate insurance coverage" },
        ],
        resources: [{ title: "Luxury Inspection Guide", type: "pdf" }],
      },
      {
        id: "closing",
        name: "Private Closing",
        description: "Complete your purchase with full confidentiality",
        estimatedDays: 7,
        tasks: [
          { id: "review", title: "Review all closing documents" },
          { id: "walkthrough", title: "Final property walkthrough" },
          { id: "close", title: "Execute closing", required: true },
          { id: "transition", title: "Coordinate property transition" },
        ],
        resources: [{ title: "Closing Preparation Guide", type: "checklist" }],
      },
    ],
    resources: [
      { title: "Luxury Market Report", description: "Market insights", type: "pdf", icon: BarChart3 },
      { title: "Privacy Protection Guide", description: "Confidentiality options", type: "guide", icon: Shield },
    ],
    aiContext:
      "Luxury property buyer expecting white-glove service. Values privacy, discretion, and expertise. Communicate with sophistication and attention to detail.",
    quickActions: [
      { label: "Private Listings", href: "/portal/{contactId}/properties", icon: Sparkles },
      { label: "Concierge Request", href: "/portal/{contactId}/documents", icon: Star },
      { label: "Schedule Private Tour", href: "/portal/{contactId}/showings", icon: Key },
    ],
  },

  investor: {
    id: "investor",
    label: "Investor",
    icon: TrendingUp,
    color: "text-indigo-600",
    bgColor: "bg-indigo-50",
    borderColor: "border-indigo-200",
    title: "Investment Dashboard",
    greeting: "Grow your portfolio",
    isBuyer: true,
    isSeller: false,
    features: ["ROI Calculator", "Deal Analysis", "Portfolio Tracker", "Market Intelligence"],
    widgets: [
      {
        id: "portfolio_size",
        title: "Portfolio Size",
        description: "Properties owned",
        icon: Building,
        dataKey: INVESTOR_CRITERIA_KEYS.portfolioSize,
        format: "number",
        emptyMessage: INVESTOR_CRITERIA_ASKS.portfolioSize,
      },
      {
        id: "target_cap",
        title: "Target Cap Rate",
        description: "Your investment criteria",
        icon: Percent,
        dataKey: INVESTOR_CRITERIA_KEYS.targetCapRate,
        format: "percent",
        emptyMessage: INVESTOR_CRITERIA_ASKS.targetCapRate,
      },
      {
        id: "strategy",
        title: "Strategy",
        description: "Investment approach",
        icon: Target,
        dataKey: INVESTOR_CRITERIA_KEYS.investmentStrategy,
        format: "text",
        emptyMessage: INVESTOR_CRITERIA_ASKS.investmentStrategy,
      },
      {
        id: "budget",
        title: "Deal Size Range",
        description: "Investment budget",
        icon: DollarSign,
        dataKey: "budget_display",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "strategy",
        name: "Investment Strategy",
        description: "Define your investment criteria",
        estimatedDays: 3,
        tasks: [
          { id: "goals", title: "Define investment goals (cash flow, appreciation, both)" },
          { id: "criteria", title: "Set property criteria (type, size, location)" },
          { id: "returns", title: "Establish target returns (cap rate, CoC)" },
          { id: "financing", title: "Determine financing strategy" },
        ],
        resources: [
          { title: "Investment Strategy Guide", type: "pdf" },
          { title: "Cap Rate Calculator", type: "calculator" },
          { title: "Cash-on-Cash Calculator", type: "calculator" },
        ],
      },
      {
        id: "deal_sourcing",
        name: "Deal Sourcing",
        description: "Find properties that meet your criteria",
        estimatedDays: 30,
        tasks: [
          { id: "pipeline", title: "Build deal pipeline" },
          { id: "analyze", title: "Analyze potential properties" },
          { id: "compare", title: "Compare investment opportunities" },
          { id: "shortlist", title: "Create shortlist of targets" },
        ],
        resources: [
          { title: "Deal Analysis Spreadsheet", type: "tool" },
          { title: "Market Analysis Report", type: "pdf" },
        ],
      },
      {
        id: "due_diligence",
        name: "Due Diligence",
        description: "Verify the numbers and property condition",
        estimatedDays: 14,
        tasks: [
          { id: "financials", title: "Verify income and expenses" },
          { id: "inspection", title: "Complete property inspection" },
          { id: "rent_analysis", title: "Analyze rent comparables" },
          { id: "capex", title: "Estimate capital expenditures" },
        ],
        resources: [
          { title: "Due Diligence Checklist", type: "checklist" },
          { title: "CapEx Calculator", type: "calculator" },
        ],
      },
      {
        id: "acquisition",
        name: "Acquisition",
        description: "Close on your investment property",
        estimatedDays: 21,
        tasks: [
          { id: "negotiate", title: "Negotiate purchase terms" },
          { id: "financing", title: "Finalize investment financing" },
          { id: "close", title: "Close on property", required: true },
          { id: "transition", title: "Transition property management" },
        ],
        resources: [{ title: "Investment Closing Checklist", type: "checklist" }],
      },
    ],
    resources: [
      { title: "ROI Calculator", description: "Analyze returns", type: "calculator", icon: Calculator },
      { title: "Market Intelligence Report", description: "Local market data", type: "pdf", icon: BarChart3 },
      { title: "Portfolio Tracker", description: "Manage investments", type: "tool", icon: LineChart },
    ],
    aiContext:
      "Real estate investor focused on returns and numbers. Communicate with data-driven insights. Familiar with investment terminology like cap rates, CoC, NOI.",
    quickActions: [
      { label: "Analyze Deal", href: "/portal/{contactId}/properties", icon: Calculator },
      { label: "View Pipeline", href: "/portal/{contactId}/properties", icon: TrendingUp },
      { label: "Market Data", href: "/portal/{contactId}/insights", icon: BarChart3 },
    ],
  },

  // -------------------------------------------------------------------------
  // SELLER PERSONAS
  // -------------------------------------------------------------------------
  first_time_seller: {
    id: "first_time_seller",
    label: "First-Time Seller",
    icon: Home,
    color: "text-emerald-600",
    bgColor: "bg-emerald-50",
    borderColor: "border-emerald-200",
    title: "First-Time Seller Guide",
    greeting: "Selling made simple",
    supportMessage: "Selling your first home can feel overwhelming. We'll guide you through every step.",
    isBuyer: false,
    isSeller: true,
    features: ["Selling Timeline", "Home Prep Guide", "Pricing Strategy", "Offer Comparison"],
    widgets: [
      {
        id: "estimated_value",
        title: "Estimated Value",
        description: "Your home's market value",
        icon: DollarSign,
        dataKey: "estimated_value",
        format: "currency",
      },
      {
        id: "years_owned",
        title: "Years Owned",
        description: "Time in your home",
        icon: Clock,
        dataKey: "years_owned",
        format: "number",
      },
      {
        id: "property_address",
        title: "Property",
        description: "Address being sold",
        icon: MapPin,
        dataKey: "property_address",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "preparation",
        name: "Preparation",
        description: "Get your home ready to sell",
        estimatedDays: 14,
        tasks: [
          { id: "consultation", title: "Initial consultation with your agent", required: true },
          { id: "valuation", title: "Receive comparative market analysis (CMA)" },
          { id: "repairs", title: "Complete recommended repairs and updates" },
          { id: "declutter", title: "Declutter and depersonalize" },
          { id: "staging", title: "Consider professional staging" },
        ],
        resources: [
          { title: "Home Prep Checklist", type: "checklist" },
          { title: "Decluttering Guide", type: "pdf" },
          { title: "Staging Tips Video", type: "video" },
        ],
      },
      {
        id: "listing",
        name: "Going Live",
        description: "List your home on the market",
        estimatedDays: 3,
        tasks: [
          { id: "photos", title: "Professional photography session", required: true },
          { id: "pricing", title: "Finalize listing price strategy" },
          { id: "listing", title: "Launch listing on MLS", required: true },
          { id: "marketing", title: "Begin marketing campaign" },
        ],
        resources: [
          { title: "Pricing Strategy Guide", type: "guide" },
          { title: "Photo Day Preparation", type: "checklist" },
        ],
      },
      {
        id: "showings",
        name: "Showings",
        description: "Show your home to potential buyers",
        estimatedDays: 21,
        tasks: [
          { id: "schedule", title: "Manage showing schedule" },
          { id: "feedback", title: "Review showing feedback" },
          { id: "open_house", title: "Host open houses" },
          { id: "adjust", title: "Adjust strategy based on feedback" },
        ],
        resources: [
          { title: "Showing Preparation Tips", type: "pdf" },
          { title: "Understanding Feedback", type: "guide" },
        ],
      },
      {
        id: "offers",
        name: "Reviewing Offers",
        description: "Evaluate and respond to offers",
        estimatedDays: 7,
        tasks: [
          { id: "review", title: "Review offer terms with your agent" },
          { id: "compare", title: "Compare multiple offers" },
          { id: "counter", title: "Counter or accept offer", required: true },
          { id: "contract", title: "Execute purchase contract" },
        ],
        resources: [
          { title: "Offer Comparison Guide", type: "guide" },
          { title: "Understanding Contract Terms", type: "pdf" },
        ],
      },
      {
        id: "under_contract",
        name: "Under Contract",
        description: "Navigate the closing process",
        estimatedDays: 30,
        tasks: [
          { id: "inspection", title: "Buyer's inspection period" },
          { id: "repairs", title: "Negotiate and complete any repairs" },
          { id: "appraisal", title: "Buyer's appraisal" },
          { id: "title", title: "Title and lender clearance" },
        ],
        resources: [
          { title: "Under Contract Timeline", type: "guide" },
          { title: "Repair Negotiation Tips", type: "pdf" },
        ],
      },
      {
        id: "closing",
        name: "Closing",
        description: "Complete the sale",
        estimatedDays: 3,
        tasks: [
          { id: "walkthrough", title: "Allow buyer final walkthrough" },
          { id: "moving", title: "Complete your move-out" },
          { id: "close", title: "Sign closing documents", required: true },
          { id: "keys", title: "Hand over keys" },
        ],
        resources: [
          { title: "Closing Day Checklist", type: "checklist" },
          { title: "Moving Timeline", type: "pdf" },
        ],
      },
    ],
    resources: [
      { title: "Seller's Complete Guide", description: "Step-by-step overview", type: "pdf", icon: FileText },
      { title: "Home Prep Video", description: "Get your home ready", type: "video", icon: Video },
    ],
    aiContext:
      "First-time home seller unfamiliar with the selling process. Explain concepts clearly and provide reassurance. Focus on what to expect at each step.",
    quickActions: [
      { label: "My Listing", href: "/portal/{contactId}/listing", icon: Home },
      { label: "View Offers", href: "/portal/{contactId}/offers", icon: FileText },
      { label: "Showing Schedule", href: "/portal/{contactId}/showings", icon: Clock },
    ],
  },

  motivated_seller: {
    id: "motivated_seller",
    label: "Motivated Seller",
    icon: Clock,
    color: "text-orange-600",
    bgColor: "bg-orange-50",
    borderColor: "border-orange-200",
    title: "Fast-Track Sale Portal",
    greeting: "Moving quickly for you",
    supportMessage: "We understand time is critical. Our team is dedicated to selling your home fast.",
    isBuyer: false,
    isSeller: true,
    features: ["Quick Sale Options", "Daily Updates", "Instant Offers", "Expedited Timeline"],
    widgets: [
      {
        id: "urgency",
        title: "Timeline",
        description: "Your sale urgency",
        icon: Clock,
        dataKey: "urgency_level",
        format: "text",
      },
      {
        id: "flexibility",
        title: "Price Flexibility",
        description: "Negotiation room",
        icon: Percent,
        dataKey: "price_flexibility",
        format: "text",
      },
      {
        id: "property",
        title: "Property",
        description: "Address",
        icon: MapPin,
        dataKey: "property_address",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "rapid_assessment",
        name: "Rapid Assessment",
        description: "Quick evaluation of your property",
        estimatedDays: 1,
        tasks: [
          { id: "consultation", title: "Urgent consultation", required: true },
          { id: "valuation", title: "Rapid property valuation" },
          { id: "options", title: "Review quick-sale options" },
          { id: "strategy", title: "Choose optimal strategy" },
        ],
        resources: [{ title: "Quick Sale Options Explained", type: "pdf" }],
      },
      {
        id: "fast_prep",
        name: "Fast Preparation",
        description: "Minimal prep, maximum impact",
        estimatedDays: 3,
        tasks: [
          { id: "essentials", title: "Complete essential repairs only" },
          { id: "photos", title: "Same-day photography" },
          { id: "pricing", title: "Aggressive pricing strategy" },
        ],
        resources: [{ title: "Quick Prep Checklist", type: "checklist" }],
      },
      {
        id: "aggressive_marketing",
        name: "Aggressive Marketing",
        description: "Maximum exposure, fast results",
        estimatedDays: 7,
        tasks: [
          { id: "list", title: "List immediately", required: true },
          { id: "blitz", title: "Marketing blitz" },
          { id: "broker_tour", title: "Rush broker tour" },
          { id: "open_house", title: "Immediate open house" },
        ],
        resources: [{ title: "Quick Sale Marketing Guide", type: "guide" }],
      },
      {
        id: "offer_review",
        name: "Offer Review",
        description: "Review and accept offers quickly",
        estimatedDays: 3,
        tasks: [
          { id: "review", title: "Daily offer review", required: true },
          { id: "respond", title: "24-hour response guarantee" },
          { id: "accept", title: "Accept best offer", required: true },
        ],
        resources: [],
      },
      {
        id: "fast_close",
        name: "Expedited Closing",
        description: "Close as quickly as possible",
        estimatedDays: 14,
        tasks: [
          { id: "title", title: "Rush title work" },
          { id: "inspection", title: "Shortened inspection period" },
          { id: "close", title: "Expedited closing", required: true },
        ],
        resources: [{ title: "Fast Closing Timeline", type: "pdf" }],
      },
    ],
    resources: [{ title: "Quick Sale Options", description: "All your options", type: "pdf", icon: Clock }],
    aiContext:
      "Motivated seller who needs to sell quickly. Prioritize speed in all recommendations. Be direct and efficient in communication.",
    quickActions: [
      { label: "View Offers", href: "/portal/{contactId}/offers", icon: FileText },
      { label: "Listing Status", href: "/portal/{contactId}/listing", icon: TrendingUp },
      { label: "Price Update", href: "/portal/{contactId}/listing", icon: DollarSign },
    ],
  },

  // -------------------------------------------------------------------------
  // LIFE SITUATION PERSONAS
  // -------------------------------------------------------------------------
  divorce: {
    id: "divorce",
    label: "Divorce",
    icon: Users,
    color: "text-slate-600",
    bgColor: "bg-slate-50",
    borderColor: "border-slate-200",
    title: "Confidential Sale Support",
    greeting: "Private, professional support",
    supportMessage:
      "Your privacy is our priority. We'll help navigate this transition with discretion and fairness to all parties.",
    sensitiveContext: true,
    isBuyer: false,
    isSeller: true,
    features: ["Neutral Communication", "Equity Calculator", "Confidential Process", "Mediator Network"],
    widgets: [
      {
        id: "situation",
        title: "Situation",
        description: "Divorce status",
        icon: Scale,
        dataKey: "situation",
        format: "text",
      },
      {
        id: "agreement",
        title: "Sale Agreement",
        description: "Both parties agree",
        icon: Users,
        dataKey: "both_parties_agree_to_sell",
        format: "boolean",
      },
      {
        id: "property",
        title: "Property",
        description: "Marital home address",
        icon: Home,
        dataKey: "property_address",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "initial_consult",
        name: "Confidential Consultation",
        description: "Understand your situation privately",
        estimatedDays: 3,
        tasks: [
          { id: "meet", title: "Private consultation", required: true },
          { id: "parties", title: "Confirm all parties' agreement to sell" },
          { id: "communication", title: "Establish communication protocols" },
          { id: "legal", title: "Confirm any legal requirements" },
        ],
        resources: [
          { title: "Divorce Sale Guide", type: "pdf" },
          { title: "Equity Split Calculator", type: "calculator" },
        ],
        tips: ["We can communicate separately with each party if needed", "All communications are kept confidential"],
      },
      {
        id: "preparation",
        name: "Property Preparation",
        description: "Prepare the home for sale neutrally",
        estimatedDays: 14,
        tasks: [
          { id: "valuation", title: "Independent market valuation" },
          { id: "repairs", title: "Agree on necessary repairs" },
          { id: "staging", title: "Neutral staging approach" },
          { id: "photos", title: "Professional photography" },
        ],
        resources: [{ title: "Neutral Preparation Guide", type: "pdf" }],
      },
      {
        id: "listing",
        name: "Listing",
        description: "List the property",
        estimatedDays: 3,
        tasks: [
          { id: "pricing", title: "Agree on list price" },
          { id: "list", title: "List on MLS", required: true },
          { id: "showing", title: "Establish showing protocols" },
        ],
        resources: [],
      },
      {
        id: "showings_offers",
        name: "Showings & Offers",
        description: "Manage showings and review offers",
        estimatedDays: 21,
        tasks: [
          { id: "showings", title: "Coordinate showings" },
          { id: "feedback", title: "Share feedback with both parties" },
          { id: "offers", title: "Present all offers neutrally" },
          { id: "acceptance", title: "Both parties accept offer", required: true },
        ],
        resources: [{ title: "Offer Review Protocol", type: "guide" }],
      },
      {
        id: "closing",
        name: "Closing & Division",
        description: "Close and divide proceeds",
        estimatedDays: 30,
        tasks: [
          { id: "escrow", title: "Manage escrow process" },
          { id: "title", title: "Clear title issues" },
          { id: "close", title: "Complete closing", required: true },
          { id: "distribute", title: "Distribute proceeds per agreement" },
        ],
        resources: [{ title: "Closing & Proceeds Guide", type: "pdf" }],
      },
    ],
    resources: [
      { title: "Divorce Sale Guide", description: "Process overview", type: "pdf", icon: FileText },
      { title: "Equity Calculator", description: "Calculate split", type: "calculator", icon: Calculator },
    ],
    aiContext:
      "Client going through divorce. Be sensitive, neutral, and maintain confidentiality. Do not take sides. Focus on practical process information.",
    quickActions: [
      { label: "My Listing", href: "/portal/{contactId}/listing", icon: Home },
      { label: "Documents", href: "/portal/{contactId}/documents", icon: FileText },
      { label: "Message Agent", href: "/portal/{contactId}/documents", icon: Phone },
    ],
  },

  probate: {
    id: "probate",
    label: "Probate",
    icon: Heart,
    color: "text-amber-600",
    bgColor: "bg-amber-50",
    borderColor: "border-amber-200",
    title: "Estate Sale Guidance",
    greeting: "We're here to support you",
    supportMessage:
      "We understand this is a difficult time. Our team will handle the details with care and respect for your family's wishes.",
    sensitiveContext: true,
    isBuyer: false,
    isSeller: true,
    features: ["Probate Timeline", "Estate Resources", "Court Requirements", "Compassionate Support"],
    widgets: [
      {
        id: "relationship",
        title: "Relationship",
        description: "To the deceased",
        icon: Heart,
        dataKey: "relationship_to_deceased",
        format: "text",
      },
      {
        id: "probate_status",
        title: "Probate Status",
        description: "Court process",
        icon: Gavel,
        dataKey: "probate_status",
        format: "text",
      },
      {
        id: "property",
        title: "Estate Property",
        description: "Property address",
        icon: Home,
        dataKey: "property_address",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "initial",
        name: "Initial Consultation",
        description: "Understand the estate situation",
        estimatedDays: 7,
        tasks: [
          { id: "meeting", title: "Compassionate consultation", required: true },
          { id: "probate", title: "Review probate status and requirements" },
          { id: "authority", title: "Confirm authority to sell" },
          { id: "timeline", title: "Establish realistic timeline" },
        ],
        resources: [
          { title: "Probate Sale Overview", type: "pdf" },
          { title: "Required Documents Checklist", type: "checklist" },
        ],
      },
      {
        id: "property_assessment",
        name: "Property Assessment",
        description: "Evaluate the estate property",
        estimatedDays: 14,
        tasks: [
          { id: "condition", title: "Assess property condition" },
          { id: "valuation", title: "Independent appraisal if required" },
          { id: "belongings", title: "Coordinate personal property removal" },
          { id: "cleaning", title: "Professional cleaning and prep" },
        ],
        resources: [
          { title: "Estate Cleanout Guide", type: "pdf" },
          { title: "Estate Sale Company Referrals", type: "guide" },
        ],
      },
      {
        id: "listing",
        name: "Listing the Estate",
        description: "List the property appropriately",
        estimatedDays: 7,
        tasks: [
          { id: "pricing", title: "Determine appropriate price" },
          { id: "disclosure", title: "Prepare required disclosures" },
          { id: "list", title: "List property", required: true },
        ],
        resources: [{ title: "Probate Disclosure Requirements", type: "guide" }],
      },
      {
        id: "offers_court",
        name: "Offers & Court Approval",
        description: "Review offers and obtain court approval if needed",
        estimatedDays: 30,
        tasks: [
          { id: "offers", title: "Review offers with heirs" },
          { id: "court", title: "Submit to court if required" },
          { id: "overbid", title: "Handle overbid process if applicable" },
          { id: "approval", title: "Obtain court confirmation", required: true },
        ],
        resources: [{ title: "Court Confirmation Guide", type: "pdf" }],
      },
      {
        id: "closing",
        name: "Closing",
        description: "Complete the estate sale",
        estimatedDays: 30,
        tasks: [
          { id: "title", title: "Clear title issues" },
          { id: "close", title: "Complete closing", required: true },
          { id: "distribute", title: "Distribute proceeds per estate" },
        ],
        resources: [{ title: "Estate Closing Guide", type: "pdf" }],
      },
    ],
    resources: [
      { title: "Probate Process Guide", description: "Step by step", type: "pdf", icon: FileText },
      { title: "Estate Sale Resources", description: "Professional help", type: "guide", icon: Package },
    ],
    aiContext:
      "Client handling estate/probate sale after losing a loved one. Be compassionate, patient, and supportive. Understand the emotional weight of the situation.",
    quickActions: [
      { label: "My Listing", href: "/portal/{contactId}/listing", icon: Home },
      { label: "Documents", href: "/portal/{contactId}/documents", icon: FileText },
      { label: "Resources", href: "/portal/{contactId}/journey", icon: Heart },
    ],
  },

  senior: {
    id: "senior",
    label: "Senior",
    icon: Heart,
    color: "text-rose-600",
    bgColor: "bg-rose-50",
    borderColor: "border-rose-200",
    title: "Thoughtful Transition",
    greeting: "Your comfort is our priority",
    supportMessage:
      "We're here to make this transition as smooth as possible. Take your time - we'll handle everything.",
    sensitiveContext: true,
    isBuyer: false,
    isSeller: true,
    features: ["Memory Video", "Senior Move Managers", "Downsizing Support", "Estate Coordination"],
    widgets: [
      {
        id: "years",
        title: "Years in Home",
        description: "Memories made here",
        icon: Heart,
        dataKey: "years_in_home",
        format: "number",
      },
      {
        id: "memory_video",
        title: "Memory Video",
        description: "Capture your home's story",
        icon: Camera,
        dataKey: "memory_video_requested",
        format: "boolean",
        action: { label: "Learn More", href: "/portal/{contactId}/journey" },
      },
      {
        id: "property",
        title: "Your Home",
        description: "Property address",
        icon: Home,
        dataKey: "property_address",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "consultation",
        name: "Comfortable Consultation",
        description: "We'll come to you and answer all your questions",
        estimatedDays: 7,
        tasks: [
          { id: "meeting", title: "In-home consultation at your pace", required: true },
          { id: "family", title: "Include family members if desired" },
          { id: "options", title: "Review all your options" },
          { id: "timeline", title: "Create a comfortable timeline" },
        ],
        resources: [
          { title: "Downsizing Made Simple", type: "pdf" },
          { title: "Questions to Ask", type: "checklist" },
        ],
        tips: ["There's no rush - we work at your pace", "Family can be involved at any level you choose"],
      },
      {
        id: "downsizing",
        name: "Thoughtful Downsizing",
        description: "Sort through belongings with support",
        estimatedDays: 30,
        tasks: [
          { id: "senior_mover", title: "Connect with senior move manager", required: true },
          { id: "sort", title: "Sort belongings room by room" },
          { id: "memories", title: "Preserve important memories and photos" },
          { id: "estate_sale", title: "Coordinate estate sale if needed" },
        ],
        resources: [
          { title: "Room-by-Room Downsizing Guide", type: "pdf" },
          { title: "Memory Preservation Ideas", type: "guide" },
          { title: "Senior Move Manager Directory", type: "tool" },
        ],
      },
      {
        id: "memory_video",
        name: "Memory Video",
        description: "Capture your home's story forever",
        estimatedDays: 7,
        tasks: [
          { id: "schedule", title: "Schedule memory video filming" },
          { id: "stories", title: "Share stories and memories of your home" },
          { id: "receive", title: "Receive your keepsake video" },
        ],
        resources: [{ title: "Memory Video Examples", type: "video" }],
        tips: ["This video is yours to keep forever", "Share it with family and future generations"],
      },
      {
        id: "preparation",
        name: "Gentle Preparation",
        description: "Prepare your home at a comfortable pace",
        estimatedDays: 21,
        tasks: [
          { id: "repairs", title: "Handle any necessary repairs" },
          { id: "photos", title: "Professional photography" },
          { id: "pricing", title: "Review pricing together" },
        ],
        resources: [{ title: "Simple Prep Checklist", type: "checklist" }],
      },
      {
        id: "listing_sale",
        name: "Listing & Sale",
        description: "We handle everything",
        estimatedDays: 30,
        tasks: [
          { id: "list", title: "List your home", required: true },
          { id: "showings", title: "Manage all showings" },
          { id: "offers", title: "Review offers together" },
          { id: "accept", title: "Accept an offer", required: true },
        ],
        resources: [{ title: "What to Expect During Showings", type: "pdf" }],
      },
      {
        id: "transition",
        name: "Smooth Transition",
        description: "Move to your new chapter",
        estimatedDays: 30,
        tasks: [
          { id: "coordination", title: "Move coordination" },
          { id: "utilities", title: "Transfer utilities" },
          { id: "close", title: "Complete sale", required: true },
          { id: "settle", title: "Settle into new home" },
        ],
        resources: [
          { title: "Moving Day Guide", type: "checklist" },
          { title: "New Home Checklist", type: "pdf" },
        ],
      },
    ],
    resources: [
      { title: "Memory Video", description: "Preserve your home's story", type: "video", icon: Camera },
      { title: "Downsizing Guide", description: "Take it step by step", type: "pdf", icon: Package },
      { title: "Senior Move Managers", description: "Professional help", type: "guide", icon: Truck },
    ],
    aiContext:
      "Senior client downsizing after many years in their home. Be patient, use clear simple language, be respectful of emotional attachment to the home. Offer reassurance and support.",
    quickActions: [
      { label: "My Journey", href: "/portal/{contactId}/journey", icon: Heart },
      { label: "Memory Video", href: "/portal/{contactId}/journey", icon: Camera },
      { label: "Call My Agent", href: "/portal/{contactId}/help", icon: Phone },
    ],
  },

  relocating: {
    id: "relocating",
    label: "Relocating",
    icon: Plane,
    color: "text-teal-600",
    bgColor: "bg-teal-50",
    borderColor: "border-teal-200",
    title: "Relocation Portal",
    greeting: "Making your move seamless",
    isBuyer: true,
    isSeller: false,
    features: ["Area Comparison", "Moving Checklist", "School Districts", "Cost of Living"],
    widgets: [
      {
        id: "relocating_from",
        title: "Moving From",
        description: "Your current location",
        icon: MapPin,
        dataKey: "relocating_from",
        format: "text",
      },
      {
        id: "reason",
        title: "Relocation Reason",
        description: "Why you're moving",
        icon: Briefcase,
        dataKey: "relocation_reason",
        format: "text",
      },
      {
        id: "package",
        title: "Relo Package",
        description: "Employer assistance",
        icon: Package,
        dataKey: "relocation_package",
        format: "boolean",
      },
    ],
    journeyStages: [
      {
        id: "planning",
        name: "Relocation Planning",
        description: "Coordinate your move",
        estimatedDays: 7,
        tasks: [
          { id: "timeline", title: "Establish move timeline", required: true },
          { id: "benefits", title: "Review relocation benefits" },
          { id: "research", title: "Research destination area" },
          { id: "connect", title: "Connect with destination agent" },
        ],
        resources: [
          { title: "Relocation Planning Guide", type: "pdf" },
          { title: "Area Comparison Tool", type: "tool" },
        ],
      },
      {
        id: "area_research",
        name: "Area Research",
        description: "Learn about your new community",
        estimatedDays: 14,
        tasks: [
          { id: "neighborhoods", title: "Research neighborhoods" },
          { id: "schools", title: "Evaluate school districts" },
          { id: "commute", title: "Calculate commute options" },
          { id: "cost", title: "Compare cost of living" },
        ],
        resources: [
          { title: "Neighborhood Guide", type: "guide" },
          { title: "School Ratings Tool", type: "tool" },
          { title: "Cost of Living Calculator", type: "calculator" },
        ],
      },
      {
        id: "home_search",
        name: "Remote Home Search",
        description: "Find your new home from a distance",
        estimatedDays: 21,
        tasks: [
          { id: "virtual", title: "Virtual home tours" },
          { id: "visit", title: "Schedule house hunting trip" },
          { id: "shortlist", title: "Narrow down options" },
          { id: "offer", title: "Submit offer", required: true },
        ],
        resources: [
          { title: "Remote Buying Guide", type: "pdf" },
          { title: "Virtual Tour Tips", type: "video" },
        ],
      },
      {
        id: "closing_moving",
        name: "Closing & Moving",
        description: "Finalize purchase and coordinate move",
        estimatedDays: 30,
        tasks: [
          { id: "close", title: "Close on new home", required: true },
          { id: "movers", title: "Coordinate movers" },
          { id: "utilities", title: "Set up utilities" },
          { id: "move", title: "Complete your move" },
        ],
        resources: [
          { title: "Moving Checklist", type: "checklist" },
          { title: "New City Essentials", type: "guide" },
        ],
      },
    ],
    resources: [
      { title: "Area Comparison Tool", description: "Compare locations", type: "tool", icon: MapPin },
      { title: "Moving Checklist", description: "Stay organized", type: "checklist", icon: Truck },
    ],
    aiContext:
      "Client relocating to a new area, possibly for work. Help with area information, logistics, and remote buying process. Understand time constraints.",
    quickActions: [
      { label: "Search Properties", href: "/portal/{contactId}/properties", icon: Home },
      { label: "Area Info", href: "/portal/{contactId}/properties", icon: MapPin },
      { label: "Schools", href: "/portal/{contactId}/properties", icon: School },
    ],
  },

  // -------------------------------------------------------------------------
  // ADDITIONAL PERSONAS (with default configurations)
  // -------------------------------------------------------------------------
  luxury_seller: {
    id: "luxury_seller",
    label: "Luxury Seller",
    icon: Sparkles,
    color: "text-violet-600",
    bgColor: "bg-violet-50",
    borderColor: "border-violet-200",
    title: "Premium Marketing Portal",
    greeting: "Showcase your exceptional property",
    isBuyer: false,
    isSeller: true,
    features: ["Global Marketing", "Private Showings", "Luxury Network", "Concierge Services"],
    widgets: [
      {
        id: "list_price",
        title: "List Price",
        description: "Property listing price",
        icon: DollarSign,
        dataKey: "list_price",
        format: "currency",
      },
      {
        id: "privacy",
        title: "Privacy Level",
        description: "Marketing discretion",
        icon: Shield,
        dataKey: "privacy_level",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "preparation",
        name: "Property Preparation",
        description: "Prepare your luxury property for market",
        tasks: [
          { id: "staging", title: "Professional staging consultation", required: true },
          { id: "photography", title: "Luxury photography and video shoot", required: true },
          { id: "repairs", title: "Complete any needed repairs/upgrades" },
          { id: "disclosure", title: "Prepare property disclosures" },
        ],
        resources: [{ title: "Luxury Staging Guide", type: "pdf" }],
        tips: ["First impressions matter immensely in luxury real estate"],
      },
      {
        id: "marketing",
        name: "Exclusive Marketing",
        description: "Launch premium marketing campaign",
        tasks: [
          { id: "materials", title: "Review marketing materials", required: true },
          { id: "network", title: "Private network outreach" },
          { id: "international", title: "International buyer marketing" },
          { id: "events", title: "Plan exclusive showing events" },
        ],
        resources: [{ title: "Marketing Plan", type: "pdf" }],
      },
      {
        id: "showings",
        name: "Private Showings",
        description: "Manage qualified buyer showings",
        tasks: [
          { id: "qualify", title: "Review buyer qualifications" },
          { id: "schedule", title: "Coordinate private showings" },
          { id: "feedback", title: "Review showing feedback" },
        ],
        resources: [{ title: "Showing Reports", type: "pdf" }],
      },
      {
        id: "negotiation",
        name: "Offer Negotiation",
        description: "Navigate premium offer negotiations",
        tasks: [
          { id: "review", title: "Review and compare offers", required: true },
          { id: "negotiate", title: "Negotiate terms and conditions" },
          { id: "accept", title: "Accept best offer", required: true },
        ],
        resources: [{ title: "Offer Comparison", type: "tool" }],
      },
      {
        id: "closing",
        name: "Discreet Closing",
        description: "Complete transaction with privacy",
        tasks: [
          { id: "escrow", title: "Open escrow with trusted title company", required: true },
          { id: "inspections", title: "Coordinate inspections" },
          { id: "documents", title: "Sign closing documents", required: true },
          { id: "transfer", title: "Complete transfer", required: true },
        ],
        resources: [{ title: "Closing Checklist", type: "checklist" }],
      },
    ],
    resources: [
      { title: "Luxury Marketing Guide", description: "Premium marketing strategies", type: "pdf", icon: Camera },
      { title: "International Buyer Reach", description: "Global exposure options", type: "guide", icon: Plane },
    ],
    aiContext: "Luxury property seller expecting premium service and global reach. Communicate with sophistication.",
    quickActions: [
      { label: "My Listing", href: "/portal/{contactId}/listing", icon: Sparkles },
      { label: "Marketing", href: "/portal/{contactId}/listing", icon: Camera },
    ],
  },

  fsbo: {
    id: "fsbo",
    label: "FSBO",
    icon: Building,
    color: "text-lime-600",
    bgColor: "bg-lime-50",
    borderColor: "border-lime-200",
    title: "Professional Support Portal",
    greeting: "Maximize your home's value",
    isBuyer: false,
    isSeller: true,
    features: ["Net Proceeds Comparison", "MLS Exposure", "Professional Marketing", "Contract Support"],
    widgets: [
      {
        id: "days_fsbo",
        title: "Days on Market",
        description: "As FSBO",
        icon: Clock,
        dataKey: "days_on_market_fsbo",
        format: "number",
      },
      {
        id: "asking",
        title: "Asking Price",
        description: "Your listed price",
        icon: DollarSign,
        dataKey: "asking_price",
        format: "currency",
      },
    ],
    journeyStages: [
      {
        id: "evaluation",
        name: "Market Evaluation",
        description: "Understand your home's true market value",
        tasks: [
          { id: "cma", title: "Review comparative market analysis", required: true },
          { id: "net", title: "Compare net proceeds: FSBO vs. agent representation", required: true },
          { id: "pricing", title: "Analyze your current pricing strategy" },
          { id: "feedback", title: "Discuss buyer feedback you've received" },
        ],
        resources: [{ title: "Net Proceeds Calculator", type: "tool" }],
        tips: ["Most FSBOs net less even without commission due to lower sale prices"],
      },
      {
        id: "decision",
        name: "Partnership Decision",
        description: "Decide on the best path forward",
        tasks: [
          { id: "review", title: "Review our marketing plan", required: true },
          { id: "exposure", title: "Understand MLS exposure benefits" },
          { id: "sign", title: "Sign listing agreement", required: true },
        ],
        resources: [{ title: "Marketing Plan Preview", type: "pdf" }],
      },
      {
        id: "preparation",
        name: "Property Preparation",
        description: "Prepare your home for maximum appeal",
        tasks: [
          { id: "staging", title: "Professional staging consultation" },
          { id: "photos", title: "Professional photography", required: true },
          { id: "repairs", title: "Complete any needed repairs" },
        ],
        resources: [{ title: "Staging Tips", type: "guide" }],
      },
      {
        id: "active",
        name: "Active Marketing",
        description: "Full exposure marketing campaign",
        tasks: [
          { id: "mls", title: "MLS listing active", required: true },
          { id: "syndication", title: "Confirm syndication to all major sites" },
          { id: "showings", title: "Coordinate professional showings" },
        ],
        resources: [{ title: "Marketing Dashboard", type: "tool" }],
      },
      {
        id: "closing",
        name: "Successful Closing",
        description: "Navigate to a successful sale",
        tasks: [
          { id: "offers", title: "Review and negotiate offers", required: true },
          { id: "contract", title: "Professional contract management" },
          { id: "close", title: "Close the sale", required: true },
        ],
        resources: [{ title: "Closing Checklist", type: "checklist" }],
      },
    ],
    resources: [
      { title: "Net Proceeds Calculator", description: "Compare FSBO vs agent sale", type: "calculator", icon: Calculator },
      { title: "Market Analysis Report", description: "Your home's true value", type: "pdf", icon: BarChart3 },
    ],
    aiContext:
      "For Sale By Owner seller who may be skeptical of agents. Focus on value proposition and net proceeds comparison.",
    quickActions: [
      { label: "Net Proceeds Calculator", href: "/portal/{contactId}/listing", icon: Calculator },
      { label: "Market Analysis", href: "/portal/{contactId}/listing", icon: BarChart3 },
    ],
  },

  expired: {
    id: "expired",
    label: "Expired Listing",
    icon: ArrowUpRight,
    color: "text-slate-600",
    bgColor: "bg-slate-50",
    borderColor: "border-slate-200",
    title: "Fresh Start Portal",
    greeting: "A new approach awaits",
    isBuyer: false,
    isSeller: true,
    features: ["Market Analysis", "New Strategy", "Enhanced Marketing", "Pricing Optimization"],
    widgets: [
      {
        id: "previous_price",
        title: "Previous List Price",
        description: "Prior listing",
        icon: DollarSign,
        dataKey: "previous_list_price",
        format: "currency",
      },
      {
        id: "days",
        title: "Days on Market",
        description: "Previous listing",
        icon: Clock,
        dataKey: "days_on_market",
        format: "number",
      },
    ],
    journeyStages: [
      {
        id: "analysis",
        name: "Fresh Analysis",
        description: "Understand what went wrong and how to fix it",
        tasks: [
          { id: "review", title: "Review previous listing history", required: true },
          { id: "feedback", title: "Analyze buyer feedback from previous showings" },
          { id: "market", title: "Updated market analysis", required: true },
          { id: "competition", title: "Review current competition" },
        ],
        resources: [{ title: "Market Update Report", type: "pdf" }],
        tips: ["A fresh approach often makes all the difference"],
      },
      {
        id: "strategy",
        name: "New Strategy",
        description: "Develop a winning approach",
        tasks: [
          { id: "pricing", title: "Determine optimal pricing strategy", required: true },
          { id: "improvements", title: "Identify high-impact improvements" },
          { id: "staging", title: "Consider staging updates" },
          { id: "plan", title: "Agree on new marketing plan", required: true },
        ],
        resources: [{ title: "Pricing Strategy Guide", type: "guide" }],
      },
      {
        id: "refresh",
        name: "Property Refresh",
        description: "Make strategic updates",
        tasks: [
          { id: "photos", title: "New professional photography", required: true },
          { id: "updates", title: "Complete recommended updates" },
          { id: "staging", title: "Stage for maximum appeal" },
        ],
        resources: [{ title: "High-Impact Updates", type: "checklist" }],
      },
      {
        id: "relaunch",
        name: "Strategic Relaunch",
        description: "Launch with new momentum",
        tasks: [
          { id: "timing", title: "Choose optimal launch timing" },
          { id: "mls", title: "Relist on MLS with new approach", required: true },
          { id: "marketing", title: "Execute enhanced marketing campaign" },
        ],
        resources: [{ title: "Marketing Campaign", type: "tool" }],
      },
      {
        id: "success",
        name: "Successful Sale",
        description: "Navigate to closing",
        tasks: [
          { id: "offers", title: "Review and negotiate offers", required: true },
          { id: "contract", title: "Execute contract" },
          { id: "close", title: "Close successfully", required: true },
        ],
        resources: [{ title: "Closing Guide", type: "guide" }],
      },
    ],
    resources: [
      { title: "What Went Wrong Analysis", description: "Understanding the past listing", type: "pdf", icon: Target },
      { title: "Fresh Start Marketing", description: "New approach to selling", type: "guide", icon: Camera },
    ],
    aiContext:
      "Seller whose previous listing expired. Be sympathetic but solution-focused. Emphasize what will be different this time.",
    quickActions: [
      { label: "New Strategy", href: "/portal/{contactId}/listing", icon: Target },
      { label: "Market Update", href: "/portal/{contactId}/listing", icon: BarChart3 },
    ],
  },

  upsizers: {
    id: "upsizers",
    label: "Upsizer",
    icon: ArrowUpRight,
    color: "text-emerald-600",
    bgColor: "bg-emerald-50",
    borderColor: "border-emerald-200",
    title: "Growing Family Portal",
    greeting: "More space for your growing family",
    isBuyer: true,
    isSeller: true,
    features: ["School Districts", "Coordinated Buy/Sell", "Space Comparison", "Family Amenities"],
    widgets: [
      {
        id: "current_value",
        title: "Current Home Value",
        description: "Estimated equity",
        icon: Home,
        dataKey: "current_home_value",
        format: "currency",
      },
      {
        id: "reason",
        title: "Reason for Upsizing",
        description: "Growing needs",
        icon: Users,
        dataKey: "reason_for_upsizing",
        format: "text",
      },
      {
        id: "bedrooms",
        title: "Target Bedrooms",
        description: "Minimum needed",
        icon: Key,
        dataKey: "must_have_bedrooms",
        format: "number",
      },
    ],
    journeyStages: [
      {
        id: "planning",
        name: "Family Planning",
        description: "Plan your move to a larger home",
        tasks: [
          { id: "needs", title: "Define space needs (bedrooms, bathrooms, yard)", required: true },
          { id: "schools", title: "Research school districts", required: true },
          { id: "budget", title: "Determine budget using current home equity" },
          { id: "timeline", title: "Set ideal timeline for move" },
        ],
        resources: [{ title: "Space Needs Calculator", type: "tool" }],
        tips: ["Think about your needs 5 years from now, not just today"],
      },
      {
        id: "search",
        name: "Home Search",
        description: "Find your larger family home",
        tasks: [
          { id: "criteria", title: "Set search criteria", required: true },
          { id: "tour", title: "Tour potential homes" },
          { id: "schools", title: "Visit school districts of interest" },
          { id: "commute", title: "Evaluate commute times" },
        ],
        resources: [{ title: "School Ratings Guide", type: "guide" }],
      },
      {
        id: "current_home",
        name: "Prepare Current Home",
        description: "Get your current home ready to sell",
        tasks: [
          { id: "valuation", title: "Get home valuation", required: true },
          { id: "repairs", title: "Complete necessary repairs" },
          { id: "staging", title: "Stage for sale" },
          { id: "photos", title: "Professional photography", required: true },
        ],
        resources: [{ title: "Selling Checklist", type: "checklist" }],
      },
      {
        id: "coordination",
        name: "Coordinated Buy/Sell",
        description: "Manage both transactions",
        tasks: [
          { id: "offer", title: "Make offer on new home", required: true },
          { id: "contingency", title: "Negotiate sale contingency if needed" },
          { id: "timing", title: "Coordinate closing dates" },
          { id: "bridge", title: "Arrange bridge financing if needed" },
        ],
        resources: [{ title: "Bridge Loan Guide", type: "pdf" }],
      },
      {
        id: "move",
        name: "Family Move",
        description: "Complete your move",
        tasks: [
          { id: "close_sell", title: "Close on current home", required: true },
          { id: "close_buy", title: "Close on new home", required: true },
          { id: "moving", title: "Coordinate moving logistics" },
          { id: "settle", title: "Settle into your new home" },
        ],
        resources: [{ title: "Moving Day Checklist", type: "checklist" }],
      },
    ],
    resources: [
      { title: "School District Ratings", description: "Compare local schools", type: "tool", icon: School },
      { title: "Space Needs Calculator", description: "Right-size your next home", type: "calculator", icon: Home },
      { title: "Buy/Sell Coordination Guide", description: "Managing both transactions", type: "guide", icon: Target },
    ],
    aiContext:
      "Family upsizing to a larger home, likely with children. Focus on schools, space, and coordinating the buy/sell process.",
    quickActions: [
      { label: "Search Larger Homes", href: "/portal/{contactId}/properties", icon: Home },
      { label: "School Ratings", href: "/portal/{contactId}/properties", icon: School },
    ],
  },

  empty_nester: {
    id: "empty_nester",
    label: "Empty Nester",
    icon: ArrowDownRight,
    color: "text-purple-600",
    bgColor: "bg-purple-50",
    borderColor: "border-purple-200",
    title: "Right-Sizing Portal",
    greeting: "Simplify your lifestyle",
    supportMessage: "This is an exciting new chapter. We'll help you find the perfect space for this stage of life.",
    isBuyer: true,
    isSeller: true,
    features: ["Downsizing Support", "Right-Sized Homes", "Storage Solutions", "Lifestyle Options"],
    widgets: [
      {
        id: "current_sqft",
        title: "Current Size",
        description: "Square feet",
        icon: Home,
        dataKey: "current_sqft",
        format: "number",
      },
      {
        id: "desired_sqft",
        title: "Desired Size",
        description: "Target square feet",
        icon: Target,
        dataKey: "desired_sqft",
        format: "number",
      },
      {
        id: "reason",
        title: "Reason",
        description: "Why downsizing",
        icon: Heart,
        dataKey: "reason",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "lifestyle",
        name: "Lifestyle Planning",
        description: "Envision your next chapter",
        tasks: [
          { id: "goals", title: "Define lifestyle goals for this chapter", required: true },
          { id: "size", title: "Determine ideal home size" },
          { id: "location", title: "Consider location priorities (near family, amenities)" },
          { id: "budget", title: "Review financial goals and budget" },
        ],
        resources: [{ title: "Lifestyle Planning Guide", type: "guide" }],
        tips: ["This is an exciting new chapter - focus on what you want, not just what you're leaving"],
      },
      {
        id: "search",
        name: "Right-Sized Home Search",
        description: "Find your perfect next home",
        tasks: [
          { id: "criteria", title: "Set search criteria", required: true },
          { id: "types", title: "Explore property types (condo, single-level, 55+)" },
          { id: "tour", title: "Tour potential homes" },
          { id: "amenities", title: "Evaluate amenities and maintenance" },
        ],
        resources: [{ title: "55+ Community Guide", type: "guide" }],
      },
      {
        id: "declutter",
        name: "Thoughtful Decluttering",
        description: "Prepare to right-size your belongings",
        tasks: [
          { id: "inventory", title: "Inventory belongings" },
          { id: "keep", title: "Decide what to keep" },
          { id: "family", title: "Distribute items to family" },
          { id: "donate", title: "Arrange donations or estate sale" },
        ],
        resources: [{ title: "Decluttering Guide", type: "checklist" }],
        tips: ["Take your time with sentimental items - this process is emotional"],
      },
      {
        id: "sell",
        name: "Sell Current Home",
        description: "Market your current home",
        tasks: [
          { id: "prep", title: "Prepare home for sale", required: true },
          { id: "list", title: "List on market", required: true },
          { id: "showings", title: "Manage showings" },
          { id: "negotiate", title: "Review and negotiate offers" },
        ],
        resources: [{ title: "Selling Checklist", type: "checklist" }],
      },
      {
        id: "transition",
        name: "Smooth Transition",
        description: "Complete your move",
        tasks: [
          { id: "close_both", title: "Coordinate both closings", required: true },
          { id: "movers", title: "Hire senior-friendly movers" },
          { id: "utilities", title: "Transfer utilities and services" },
          { id: "settle", title: "Settle into your new lifestyle", required: true },
        ],
        resources: [{ title: "Moving Checklist", type: "checklist" }],
      },
    ],
    resources: [
      { title: "Right-Sizing Guide", description: "Tips for downsizing successfully", type: "guide", icon: Home },
      { title: "55+ Communities", description: "Active adult community options", type: "guide", icon: Heart },
      { title: "Decluttering Checklist", description: "Thoughtful approach to belongings", type: "checklist", icon: Package },
    ],
    aiContext:
      "Empty nester downsizing now that children have moved out. Be positive about this life transition. Focus on lifestyle benefits of right-sizing.",
    quickActions: [
      { label: "Right-Sized Homes", href: "/portal/{contactId}/properties", icon: Home },
      { label: "Selling My Home", href: "/portal/{contactId}/listing", icon: DollarSign },
    ],
  },

  remote_seller: {
    id: "remote_seller",
    label: "Remote Seller",
    icon: Plane,
    color: "text-cyan-600",
    bgColor: "bg-cyan-50",
    borderColor: "border-cyan-200",
    title: "Remote Sale Portal",
    greeting: "Sell from anywhere",
    isBuyer: false,
    isSeller: true,
    features: ["Virtual Updates", "Digital Signing", "Property Monitoring", "Video Tours"],
    widgets: [
      {
        id: "location",
        title: "Your Location",
        description: "Where you are now",
        icon: MapPin,
        dataKey: "current_location",
        format: "text",
      },
      {
        id: "timezone",
        title: "Timezone",
        description: "For scheduling",
        icon: Clock,
        dataKey: "timezone",
        format: "text",
      },
    ],
    journeyStages: [
      {
        id: "setup",
        name: "Remote Setup",
        description: "Establish remote management systems",
        tasks: [
          { id: "communication", title: "Set up communication preferences and schedule", required: true },
          { id: "access", title: "Arrange property access (lockbox, key holder)" },
          { id: "contacts", title: "Provide local emergency contacts" },
          { id: "timezone", title: "Confirm timezone for scheduling" },
        ],
        resources: [{ title: "Remote Sale Guide", type: "guide" }],
        tips: ["Clear communication is key to a successful remote sale"],
      },
      {
        id: "preparation",
        name: "Property Preparation",
        description: "Prepare home for sale remotely",
        tasks: [
          { id: "inspection", title: "Pre-listing inspection" },
          { id: "repairs", title: "Coordinate repairs via trusted contractors" },
          { id: "staging", title: "Arrange staging", required: true },
          { id: "photos", title: "Professional photography", required: true },
        ],
        resources: [{ title: "Vendor Network", type: "guide" }],
      },
      {
        id: "active",
        name: "Active Marketing",
        description: "Monitor your listing remotely",
        tasks: [
          { id: "list", title: "Property listed", required: true },
          { id: "updates", title: "Receive regular video updates" },
          { id: "showings", title: "Review showing feedback" },
          { id: "virtual", title: "Offer virtual showing option for you" },
        ],
        resources: [{ title: "Showing Reports", type: "pdf" }],
      },
      {
        id: "offers",
        name: "Offer Management",
        description: "Review and negotiate offers",
        tasks: [
          { id: "review", title: "Review offers via video call", required: true },
          { id: "negotiate", title: "Negotiate terms" },
          { id: "accept", title: "Accept best offer", required: true },
        ],
        resources: [{ title: "Offer Comparison Tool", type: "tool" }],
      },
      {
        id: "closing",
        name: "Remote Closing",
        description: "Complete sale from anywhere",
        tasks: [
          { id: "inspections", title: "Coordinate buyer inspections" },
          { id: "documents", title: "Sign documents via digital notary", required: true },
          { id: "utilities", title: "Transfer utilities" },
          { id: "close", title: "Complete closing remotely", required: true },
        ],
        resources: [{ title: "Digital Closing Guide", type: "guide" }],
        tips: ["Digital notary services make remote closings simple and secure"],
      },
    ],
    resources: [
      { title: "Remote Sale Guide", description: "Managing your sale from afar", type: "guide", icon: Plane },
      { title: "Digital Signing Guide", description: "How remote closings work", type: "pdf", icon: FileText },
      { title: "Video Update System", description: "Stay connected to your property", type: "tool", icon: Video },
    ],
    aiContext:
      "Seller managing sale remotely from another location. Focus on communication tools and keeping them informed despite the distance.",
    quickActions: [
      { label: "My Listing", href: "/portal/{contactId}/listing", icon: Home },
      { label: "Video Updates", href: "/portal/{contactId}/documents", icon: Video },
    ],
  },
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * WAVE 149 (lane 149B — owner ruling 2: "the kernel portal view determines the contact's layout by persona … the
 * portals are geared toward the persona's situation"). THE STORED PERSONA → ITS LAYOUT.
 *
 * DEFECT FIXED (CLAUDE.md §6, one vocabulary): `contacts.contact_persona` is CHECK-constrained to the STORED
 * vocabulary (scripts/check-vocabularies.ts: divorce, downsize, expired, first_time, foreclosure, fsbo, investor,
 * luxury, military, other, probate, relocated, senior, upsize), but the layouts above are keyed first_time_buyer,
 * military_buyer, luxury_buyer, relocating, upsizers, empty_nester … . getPersonaConfig looked the stored value up
 * directly, so FIVE stored personas (military, luxury, relocated, upsize, downsize) silently rendered the first-time
 * buyer's layout, and offersFamilySearch("first_time") — the commonest buyer persona — read false. Every stored
 * persona now resolves to its own layout; a layout key passed directly still resolves to itself; an unknown or empty
 * value takes the side's default. Every persona keeps its layout — none is removed, none is refused.
 */
const STORED_PERSONA_LAYOUT: Readonly<Record<string, { buyer: string; seller: string }>> = {
  first_time: { buyer: "first_time_buyer", seller: "first_time_seller" },
  military: { buyer: "military_buyer", seller: "military_buyer" },
  luxury: { buyer: "luxury_buyer", seller: "luxury_seller" },
  relocated: { buyer: "relocating", seller: "relocating" },
  upsize: { buyer: "upsizers", seller: "upsizers" },
  downsize: { buyer: "empty_nester", seller: "empty_nester" },
  // A homeowner facing foreclosure has no layout of their own yet; the motivated-seller layout (time-sensitive sale,
  // options, plain next steps) is the closest situation the portal already speaks to.
  foreclosure: { buyer: "motivated_seller", seller: "motivated_seller" },
  other: { buyer: "first_time_buyer", seller: "first_time_seller" },
}

/** PURE. The layout key for a contact's persona (stored vocabulary or a layout key), on the buyer or seller side. */
function resolvePortalPersonaKey(persona: string | null | undefined, side: "buyer" | "seller" = "buyer"): string {
  const raw = String(persona ?? "").trim()
  if (raw && PERSONA_CONFIGS[raw]) return raw
  const mapped = raw ? STORED_PERSONA_LAYOUT[raw]?.[side] : undefined
  if (mapped && PERSONA_CONFIGS[mapped]) return mapped
  return side === "seller" ? "first_time_seller" : "first_time_buyer"
}

export function getPersonaConfig(persona: string, side: "buyer" | "seller" = "buyer"): PersonaConfig {
  return PERSONA_CONFIGS[resolvePortalPersonaKey(persona, side)] || PERSONA_CONFIGS.first_time_buyer
}

/**
 * Wave 153 (lane 153N — owner ruling B6): the post-Contact journey tools a contact's persona carries — the STORED persona
 * ("military") and its layout key ("military_buyer") both resolve. Fixes the journey page's literal `persona ===
 * "military_buyer"` test, which a stored "military" Contact (contacts.contact_persona's CHECK vocabulary) never matched, so
 * the PCS planner never rendered for the persona it was built for.
 */
export function getPersonaJourneyTools(persona: string | null | undefined): readonly PersonaJourneyTool[] {
  const raw = String(persona ?? "").trim()
  if (!raw || (!PERSONA_CONFIGS[raw] && !STORED_PERSONA_LAYOUT[raw])) return []
  return getPersonaConfig(raw).journeyTools ?? []
}

/**
 * The portal's default persona when a contact has none — the same fallback getPersonaConfig applies.
 * WAVE 148 (lane 148K, closing lane 147H Outside-lane 5 — one persona vocabulary, CLAUDE.md §6): the family /
 * collaborative-search persona list lived twice, a const in app/portal/[contactId]/search/page.tsx and an inline
 * array in app/components/portal/PortalSettingsPage.tsx, and the two read a missing persona differently (the search
 * page defaulted it and OFFERED shared search; settings did not and hid its visibility control). Both now ask this.
 */
export const DEFAULT_PORTAL_PERSONA = "first_time_buyer"

/** Personas the portal offers a family / collaborative search to (search page) and whose visibility control the
 *  portal settings page shows — one list, one reading of a missing persona. */
// Wave 149 (149B): "upsizing" / "repeat_buyer" were not layout keys (the upsizers layout is `upsizers`), so an
// upsizing buyer never saw the board; the stored persona is resolved first (resolvePortalPersonaKey).
// NOTE — this list chooses the LAYOUT (the fuller family-consensus board on the search page and its settings control).
// It is NOT a gate on sharing: C28's "ask family what they think" card is on every buyer's search page.
const FAMILY_SEARCH_PERSONAS: readonly string[] = [
  "first_time_buyer",
  "military_buyer",
  "upsizers",
  "relocating",
]

export function offersFamilySearch(persona: string | null | undefined): boolean {
  return FAMILY_SEARCH_PERSONAS.includes(resolvePortalPersonaKey(persona || DEFAULT_PORTAL_PERSONA, "buyer"))
}

export function getPersonaWidgets(persona: string, customFields?: Record<string, any>): PersonaWidget[] {
  const config = getPersonaConfig(persona)
  return config.widgets.map((widget) => ({
    ...widget,
    value: customFields?.[widget.dataKey],
  }))
}

// ============================================================================
// PERSONA RECOMMENDATION PLAN (wave 159 round Z, lane ZD3 — punch-list P11; phase 2 item 4, gate PF)
// ============================================================================
// An investor and a first-time buyer looking in the SAME ZIP used to get the same homes in the same order (newest first) and
// no next step: getRecommendedProperties (app/actions/ai-client-portal.ts) knew only the budget. The persona layouts here
// already say what each one is shopping for, so the order and the next step are decided HERE, beside them — one persona
// system, no second one.
//
// PHASE 2 (item 4, "ranked by the persona's STATED goals and constraints; ask when unknown; never a default goal"): the
// phase-1 order still CHOSE a goal for a client who had stated none — an investor with no strategy was ranked as a bargain
// hunter (lowest price per square foot) and a first-time buyer as a monthly-cost minimiser (lowest HOA dues first). Now:
//   · the ORDER comes from what the client STATED — the investor's strategy (the one list, INVESTOR_STRATEGY_OPTIONS) picks
//     the measure; a stated target cap rate and a stated budget / minimum are CONSTRAINTS that partition (meets / cannot
//     tell / does not); nothing stated → newest first, said plainly, and the question that would order them is asked;
//   · a CAP RATE is never computed here. It arrives per home as a CapRateFigure the caller built from a provider-sourced
//     rent (lib/property/rent-estimate.ts — the one place a monthly rent may come from) or as HELD with the reason; a home
//     with no figure is held as "not looked up". No rent is ever estimated, here or by the caller.
//
// FAIR HOUSING: the order reads PROPERTY facts (price, size, HOA dues, year built, time on market, a sourced rent) and the
// client's OWN stated criteria — never a neighbourhood's people, schools or demographics.

export type PersonaRecommendationLens = "investor_income" | "investor_value_add" | "investor_wholesale" | "first_home_fit" | "awaiting_goal" | "newest_first"

export interface PersonaRecommendationListing {
  id: string
  list_price?: number | null
  sqft?: number | null
  bedrooms?: number | null
  bathrooms?: number | null
  hoa_dues?: number | null
  year_built?: number | null
  days_on_market?: number | null
  last_price_change_at?: string | null
  created_at?: string | null
}

/** A cap rate for ONE home, as the CALLER sourced it — the planner never computes one. `sourced` only from a provider rent
 *  (lib/property/rent-estimate.ts capRateFromProviderRent); `held` carries the reason in words. */
export type CapRateFigure =
  | { status: "sourced"; percent: number; monthlyRent: number; sampleSize: number; basis: string; label: string }
  | { status: "held"; reason: string }

export interface PersonaRecommendationPlan {
  lens: PersonaRecommendationLens
  /** The goal the order serves, in words, as the client stated it. null = none stated (the order serves no goal). */
  goal: string | null
  /** True only when something the client STATED shaped the order (a strategy, a budget, a minimum). A newest-first list is
   *  not personalized and must not be labelled so. */
  personalized: boolean
  /** One person-facing sentence: how these homes were ordered, and what was NOT estimated. */
  orderedBy: string
  /** The listings in order, each with the facts that put it there (person-facing, no codes) and, for an investor, its cap
   *  rate as sourced or held (null for any other persona: no cap rate is shown to them). */
  ranked: Array<{ id: string; reasons: string[]; capRate: CapRateFigure | null }>
  /** True when the stated goal is measured by a cap rate (rental income): the caller may source rents for the homes shown. */
  wantsCapRates: boolean
  /** For an investor: how the cap rates on this list were sourced or why they are held (one sentence). null otherwise. */
  capRateNote: string | null
  /** ONE next step (one call to action), with why it is the next one. */
  nextStep: { label: string; why: string; href: string | null }
  /** What we would ask, because a criterion that changes the order has not been stated. */
  asks: string[]
}

/** Days on market at or past which a listing is described as leaving room to negotiate. */
const NEGOTIATING_ROOM_DAYS = 45
/** The measure each stated strategy is ranked on — ONE map over the ONE strategy list (CLAUDE.md §6). */
const STRATEGY_LENS: Readonly<Record<(typeof INVESTOR_STRATEGY_OPTIONS)[number], { lens: PersonaRecommendationLens; aim: string }>> = Object.freeze({
  "Buy and Hold": { lens: "investor_income", aim: "rental income" },
  "House Hacking": { lens: "investor_income", aim: "rental income from the part you do not live in" },
  "Fix and Flip": { lens: "investor_value_add", aim: "buying below value and adding value" },
  "BRRRR": { lens: "investor_value_add", aim: "buying below value, adding value, then renting and refinancing" },
  "Wholesale": { lens: "investor_wholesale", aim: "a motivated seller and room between price and value" },
})
const NOT_LOOKED_UP = "Cap rate held. No rent was looked up for this home on this list, and none is estimated."
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`
const num = (v: unknown): number | null => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n }
const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) => (a === null && b === null ? 0 : a === null ? 1 : b === null ? -1 : (a - b) * dir)
const newestFirst = (a: { l: PersonaRecommendationListing }, b: { l: PersonaRecommendationListing }) =>
  String(b.l.created_at ?? "").localeCompare(String(a.l.created_at ?? "")) || a.l.id.localeCompare(b.l.id)

/**
 * PURE + deterministic. Order a pool of listings for THIS persona by what the client STATED, and pick its one next step.
 * The persona is resolved through resolvePortalPersonaKey (a stored "investor" / "first_time" and a layout key both
 * resolve); anything that is neither an investor nor a first-time buyer keeps the newest-first order it had.
 *
 * `budgetMax`, `statedMinBeds` and `statedMinBaths` are passed ONLY when the client stated them (the caller reads the
 * provenance); an inferred value is not a statement and must not be passed. `capRates` are the caller's sourced or held
 * figures per listing id — never computed here.
 */
export function planPersonaRecommendations(input: {
  persona: string | null | undefined
  listings: readonly PersonaRecommendationListing[]
  customFields?: Record<string, unknown> | null
  budgetMax?: number | null
  statedMinBeds?: number | null
  statedMinBaths?: number | null
  capRates?: Readonly<Record<string, CapRateFigure>> | null
  contactId: string
}): PersonaRecommendationPlan {
  const key = resolvePortalPersonaKey(String(input.persona ?? ""), "buyer")
  const journeyHref = `/portal/${input.contactId}/journey`
  const searchHref = `/portal/${input.contactId}/search`
  const homeHref = (id: string | undefined) => (id ? `/portal/${input.contactId}/properties/${id}` : null)
  const rows = input.listings.map((l) => {
    const price = num(l.list_price), sqft = num(l.sqft)
    return { l, price, ppsf: price !== null && sqft !== null && sqft > 0 && price > 0 ? price / sqft : null, hoa: num(l.hoa_dues), built: num(l.year_built), dom: num(l.days_on_market), beds: num(l.bedrooms), baths: num(l.bathrooms) }
  })
  type Row = (typeof rows)[number]
  const hoaReason = (hoa: number | null) => (hoa === null ? null : hoa === 0 ? "No HOA dues" : `HOA dues ${usd0(hoa)} a month`)
  const ppsfReason = (r: Row, lowest: number | null) => r.ppsf !== null ? `${usd0(r.ppsf)} per square foot${lowest !== null && r.ppsf === lowest ? " (the lowest here)" : ""}` : "Price per square foot unknown (size not on file)"

  if (key === "investor") {
    const c = getInvestorCriteria(input.customFields as Record<string, any> | null)
    const asks = investorCriteriaAsks(c.missing)
    const lensOf = c.investmentStrategy ? (STRATEGY_LENS as Record<string, { lens: PersonaRecommendationLens; aim: string } | undefined>)[c.investmentStrategy] : undefined
    if (!lensOf) {
      // NO STATED GOAL (or one outside the list): no measure is chosen for her. Newest first, said, and the strategy asked.
      rows.sort(newestFirst)
      const strategyAsk = INVESTOR_CRITERIA_ASKS.investmentStrategy
      return {
        lens: "awaiting_goal", goal: null, personalized: false,
        orderedBy: c.investmentStrategy
          ? `Newest listings first. You told us "${c.investmentStrategy}", which is not one of the strategies we rank for, so these homes are not ranked for a goal and no cap rate is shown.`
          : "Newest listings first. You have not told us your strategy yet, so these homes are not ranked for a goal and no cap rate is shown.",
        ranked: rows.map((r) => ({ id: r.l.id, reasons: [hoaReason(r.hoa)].filter((x): x is string => !!x), capRate: { status: "held" as const, reason: "Cap rate held. Your strategy is not stated, so no rent was looked up, and none is estimated." } })),
        wantsCapRates: false,
        capRateNote: "No cap rate is shown: your strategy is not stated yet. A cap rate needs a sourced rent, and we look one up only when rental income is the goal.",
        nextStep: { label: "Tell us your investment strategy", why: "The order depends on it: a rental is judged on its income, a flip on its purchase price. We will not assume one for you.", href: journeyHref },
        asks: asks.includes(strategyAsk) ? asks : [strategyAsk, ...asks],
      }
    }
    const strategy = c.investmentStrategy as string
    const goal = `${strategy} (${lensOf.aim})`
    const target = c.targetCapRate
    const lowest = () => rows.reduce<number | null>((m, r) => (r.ppsf !== null && (m === null || r.ppsf < m) ? r.ppsf : m), null)
    const nextStep = target === null
      ? { label: "Tell us your target cap rate", why: "Without it we cannot say which of these deals clears your bar, and we will not assume one for you.", href: journeyHref }
      : { label: `Run the numbers on the top deal against your ${target}% target`, why: "The deal analyzer compares the cap rate you work out, from your own rent and costs, to the target you stated.", href: homeHref(undefined) }

    if (lensOf.lens === "investor_income") {
      const cap = (r: Row): CapRateFigure => input.capRates?.[r.l.id] ?? { status: "held", reason: NOT_LOOKED_UP }
      const capPct = (r: Row) => { const f = cap(r); return f.status === "sourced" ? f.percent : null }
      // A stated target is a CONSTRAINT: 0 = clears it, 1 = cannot tell (held), 2 = below it. No target → no partition.
      const fit = (r: Row) => { if (target === null) return 0; const p = capPct(r); return p === null ? 1 : p >= target ? 0 : 2 }
      rows.sort((a, b) => fit(a) - fit(b) || nullsLast(capPct(a), capPct(b), -1) || nullsLast(a.hoa, b.hoa, 1) || nullsLast(a.ppsf, b.ppsf, 1) || a.l.id.localeCompare(b.l.id))
      const lo = lowest()
      const ranked = rows.map((r) => {
        const f = cap(r)
        // The cap rate itself rides on `capRate` (the card shows it on its own line, with its basis or its held reason).
        const reasons: string[] = []
        if (target !== null) reasons.push(f.status === "sourced" ? (f.percent >= target ? `Clears your ${target}% target` : `Below your ${target}% target`) : `Whether it clears your ${target}% target cannot be checked without a sourced rent`)
        if (r.hoa !== null) reasons.push(r.hoa === 0 ? "No HOA dues coming out of the rent" : `HOA dues ${usd0(r.hoa)} a month, which come out of the rent`)
        reasons.push(ppsfReason(r, lo))
        return { id: r.l.id, reasons, capRate: f }
      })
      const sourced = ranked.filter((x) => x.capRate.status === "sourced").length
      const label = ranked.map((x) => x.capRate).find((f): f is Extract<CapRateFigure, { status: "sourced" }> => f.status === "sourced")?.label ?? null
      return {
        lens: "investor_income", goal, personalized: true,
        orderedBy: `Ordered for your stated strategy, ${goal}: ${target !== null ? `homes that clear your ${target}% target first, then ` : ""}the highest cap rate from a sourced rent, then the lowest HOA dues, then the lowest price per square foot. A cap rate is shown only where a provider-sourced rent was found; otherwise it is held with the reason. No rent is estimated.`,
        ranked, wantsCapRates: true,
        capRateNote: sourced > 0
          ? `${sourced} of these homes ${sourced === 1 ? "has" : "have"} a cap rate from a sourced rent. ${label ?? ""}`.trim()
          : "No home here has a sourced rent yet, so every cap rate is held with its reason. Nothing is estimated in its place.",
        nextStep: target === null ? nextStep : { ...nextStep, href: homeHref(ranked[0]?.id) }, asks,
      }
    }

    const heldWhy = `Cap rate not looked up: a ${strategy} is ranked on the purchase price and what you can add, not on today's rent.`
    if (lensOf.lens === "investor_value_add") {
      rows.sort((a, b) => nullsLast(a.ppsf, b.ppsf, 1) || nullsLast(a.built, b.built, 1) || nullsLast(a.dom, b.dom, -1) || a.l.id.localeCompare(b.l.id))
    } else {
      rows.sort((a, b) => nullsLast(a.dom, b.dom, -1) || (b.l.last_price_change_at ? 1 : 0) - (a.l.last_price_change_at ? 1 : 0) || nullsLast(a.ppsf, b.ppsf, 1) || a.l.id.localeCompare(b.l.id))
    }
    const lo = lowest()
    const oldest = rows.reduce<number | null>((m, r) => (r.built !== null && (m === null || r.built < m) ? r.built : m), null)
    const ranked = rows.map((r) => {
      const reasons: string[] = []
      if (lensOf.lens === "investor_value_add") {
        reasons.push(ppsfReason(r, lo))
        if (r.built !== null) reasons.push(r.built === oldest ? `Built ${r.built}: the oldest here, the most room to add value` : `Built ${r.built}`)
        if (r.dom !== null && r.dom >= NEGOTIATING_ROOM_DAYS) reasons.push(`On the market ${r.dom} days, which leaves room to negotiate`)
      } else {
        if (r.dom !== null) reasons.push(r.dom >= NEGOTIATING_ROOM_DAYS ? `On the market ${r.dom} days: the seller may be motivated` : `On the market ${r.dom} days`)
        if (r.l.last_price_change_at) reasons.push("The price has changed since it was listed")
        reasons.push(ppsfReason(r, lo))
      }
      return { id: r.l.id, reasons, capRate: { status: "held" as const, reason: heldWhy } }
    })
    return {
      lens: lensOf.lens, goal, personalized: true,
      orderedBy: lensOf.lens === "investor_value_add"
        ? `Ordered for your stated strategy, ${goal}: lowest price per square foot first, then the oldest construction (room to add value), then the longest time on the market.`
        : `Ordered for your stated strategy, ${goal}: the longest time on the market first, then homes whose price has changed, then the lowest price per square foot.`,
      ranked, wantsCapRates: false,
      capRateNote: `No cap rate is looked up: a ${strategy} is not judged on today's rent, and none is estimated.`,
      nextStep: target === null ? nextStep : { ...nextStep, href: homeHref(ranked[0]?.id) }, asks,
    }
  }

  if (key === "first_time_buyer") {
    const budget = num(input.budgetMax), minBeds = num(input.statedMinBeds), minBaths = num(input.statedMinBaths)
    // STATED CONSTRAINTS ONLY, each a partition: 0 = meets it, 1 = cannot tell (not on the listing), 2 = does not.
    const meets = (v: number | null, floor: number | null, ceiling = false) => (floor === null ? 0 : v === null ? 1 : (ceiling ? v <= floor : v >= floor) ? 0 : 2)
    const misses = (r: Row) => Math.max(meets(r.price, budget, true), meets(r.beds, minBeds), meets(r.baths, minBaths))
    rows.sort((a, b) => misses(a) - misses(b) || newestFirst(a, b))
    const ranked = rows.map((r) => {
      const reasons: string[] = []
      if (budget !== null && r.price !== null) reasons.push(r.price <= budget ? `${usd0(budget - r.price)} under your ${usd0(budget)} budget` : `Over your ${usd0(budget)} budget by ${usd0(r.price - budget)}`)
      const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
      if (minBeds !== null) reasons.push(r.beds === null ? "Bedrooms not on file" : r.beds >= minBeds ? `${count(r.beds, "bedroom")} (you asked for at least ${minBeds})` : `Only ${count(r.beds, "bedroom")} (you asked for at least ${minBeds})`)
      if (minBaths !== null) reasons.push(r.baths === null ? "Bathrooms not on file" : r.baths >= minBaths ? `${count(r.baths, "bathroom")} (you asked for at least ${minBaths})` : `Only ${count(r.baths, "bathroom")} (you asked for at least ${minBaths})`)
      const h = hoaReason(r.hoa); if (h) reasons.push(h)
      return { id: r.l.id, reasons, capRate: null }
    })
    const stated = [budget !== null ? "your budget" : null, minBeds !== null ? "your minimum bedrooms" : null, minBaths !== null ? "your minimum bathrooms" : null].filter((x): x is string => !!x)
    const orderedBy = stated.length > 0
      ? `Homes that meet what you told us (${stated.join(", ")}) first, then the newest listings. Nothing else was assumed about what you want.`
      : "Newest listings first. You have not told us your budget yet, so these homes are not checked against one, and nothing else was assumed about what you want."
    const nextStep = budget === null
      ? { label: "Tell us your budget", why: "Your budget decides which homes fit; until you tell us, none are checked against one. What you say in Search is saved as your own criteria.", href: searchHref }
      : { label: "Schedule a tour of the top home", why: "It meets what you told us and is the newest listing that does.", href: homeHref(ranked[0]?.id) }
    return { lens: "first_home_fit", goal: null, personalized: stated.length > 0, orderedBy, ranked, wantsCapRates: false, capRateNote: null, nextStep, asks: budget === null ? ["What is the most you want to spend? A lender pre-approval answers this."] : [] }
  }

  rows.sort(newestFirst)
  const first = getPersonaJourneyStages(key)[0]?.tasks?.[0]
  return {
    lens: "newest_first", goal: null, personalized: false,
    orderedBy: "Newest listings first.",
    ranked: rows.map((r) => ({ id: r.l.id, reasons: [], capRate: null })),
    wantsCapRates: false, capRateNote: null,
    nextStep: first ? { label: first.title, why: "It is the first step of your journey.", href: journeyHref } : { label: "Tell your agent what matters most to you", why: "Nothing on file yet changes the order.", href: null },
    asks: [],
  }
}

export function getPersonaJourneyStages(persona: string): JourneyStage[] {
  const config = getPersonaConfig(persona)
  if (config.journeyStages.length > 0) {
    return config.journeyStages
  }
  // Return default stages if none defined
  return PERSONA_CONFIGS.first_time_buyer.journeyStages
}

export function formatWidgetValue(value: any, format?: string): string {
  if (value === undefined || value === null) return ""

  switch (format) {
    case "currency":
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(value)
    case "percent":
      return `${value}%`
    case "number":
      return new Intl.NumberFormat("en-US").format(value)
    case "date":
      return new Date(value).toLocaleDateString()
    case "boolean":
      return value ? "Yes" : "No"
    default:
      if (Array.isArray(value)) {
        return value.join(", ")
      }
      return String(value)
  }
}

// ─── Persona labels as an AUDIENCE vocabulary (owner ruling 1, wave 149) ─────────────────────────────────────────────────────
import { LIFE_EVENT_TYPES, LIFE_EVENT_VOCAB } from "@/lib/enrichment/life-event-vocabulary"
import { personaLabelSet } from "@/lib/compliance-rules/audience-compliance"
// CONVERGENCE ROW 66 (wave 152, lane 152K): R7's three persona sources folded in HERE (both modules were already in the CRM
// page's module graph — measured with $S/reach-set.ts — so the fold adds no module to the proxy-graph budget).
import { CAMPAIGN_PERSONAS, rawSpellingsForPersona } from "@/lib/campaigns/contact-sources"
import { MARKETING_NEEDS } from "@/lib/contacts/persona-layers"

/**
 * Every persona label the OS speaks to — the kernel-portal personas above (ruling 2: "the kernel portal layout has the personas
 * we use") and the C20 life-event situations with every spelling the map reads — normalised for `audienceProxyHits`. A typed ad
 * audience that names one of these ("empty nesters", "retirement", "newlyweds", "probate") is a lawful audience BASIS and is never
 * refused as a protected-class proxy; what still drops an audience is the ad platform's own housing rule (age / gender / ZIP /
 * lookalike narrowing) and words that are only a protected class ("women", "church goers"). Memoised: the sources are frozen.
 */
let personaAudienceLabelsMemo: ReadonlySet<string> | null = null
/**
 * THE persona label set — every persona source the OS speaks from (owner R7, wave 150: "extend the label set to every persona
 * source"). Since convergence row 66 (wave 152, lane 152K) it carries all five sources in ONE place:
 *   · the kernel-portal personas (PERSONA_CONFIGS) and the C20 life-event situations with every alias (wave 149);
 *   · the canonical Persona union (lib/campaigns/contact-sources.ts CAMPAIGN_PERSONAS — what contacts.contact_persona and every
 *     persona audience are segmented on) and its drifted stored spellings (rawSpellingsForPersona);
 *   · the marketing-persona NEEDS the persona study writes (lib/contacts/persona-layers.ts MARKETING_NEEDS — key and label).
 * `other` is excluded: it names no situation. The last three lived in a second composition
 * (lib/voice-admin/intent-interface.ts everyPersonaAudienceLabel — tombstoned there).
 */
export function personaAudienceLabels(): ReadonlySet<string> {
  if (personaAudienceLabelsMemo) return personaAudienceLabelsMemo
  const raw: string[] = [...Object.keys(PERSONA_CONFIGS), ...LIFE_EVENT_TYPES]
  for (const t of LIFE_EVENT_TYPES) raw.push(...LIFE_EVENT_VOCAB[t].aliases)
  for (const p of CAMPAIGN_PERSONAS) {
    if (p === "other") continue
    raw.push(p, ...rawSpellingsForPersona(p))
  }
  for (const [key, spec] of Object.entries(MARKETING_NEEDS)) raw.push(key, spec.label)
  personaAudienceLabelsMemo = personaLabelSet(raw)
  return personaAudienceLabelsMemo
}

// ============================================================================
// WAVE 159 (lane 159K3 — owner OC-19 / ADDENDUM §D, §K): THE CONTACT PORTAL'S LAYOUT AND EDUCATION, BY KERNEL PERSONA
// ============================================================================
// Owner, 2026-12-07: "make sure that the contact portals layout and education is by the kernel personas listed." A Contact has
// exactly ONE type (Buyer · Seller · Buyer and Seller · Lifetime Customer — contacts.contact_type 'buyer' / 'seller' / 'both' /
// 'lifetime_customer'); everything else (investor, military / PCS, relocation, first-time, senior, divorce …) is a PERSONA from the
// kernel union (lib/kernel/types.ts Persona = contacts.contact_persona's CHECK vocabulary). This section EXTENDS that registry —
// it adds no second persona list: PERSONA_PORTAL_GUIDE is a Record<Persona, …>, so the compiler owes every kernel persona a key
// and refuses a persona the kernel does not have.
//
// A persona SHAPES what the portal shows and teaches; it NEVER WIDENS ACCESS. resolvePortalExperience returns words only —
// a title, the person's situation needs and plain-English meanings of the jargon they will hear. It returns no layout list, no
// module, no record scope and no data key: which layouts a contact sees stays the kernel's answer from the contact's TYPE and
// deals (lib/kernel/portal.ts resolvePortalLayouts), which never reads a persona. (Proof: scripts/wave159-k3-guard.ts.)
//
// Nationwide (OC-26): every meaning is true in all states, and where the rule differs by state or county it says so and points
// the person at their agent, never at one state's rule.

/** The four contact types the owner names, as the portal speaks of them. */
export const PORTAL_CONTACT_TYPES = ["buyer", "seller", "buyer_and_seller", "lifetime_customer"] as const
export type PortalContactType = (typeof PORTAL_CONTACT_TYPES)[number]

/** PURE. contacts.contact_type (stored vocabulary) → the portal's contact type; a non-consumer type (vendor, sphere, referral
 *  partner, other) or an unknown value is null — it is not one of the four and gets no consumer journey from its type.
 *
 *  @proofSeam scripts/wave159-k3-guard.ts drives the four-contact-type mapping directly; the production callers are the portal persona resolvers in this file. */
export function portalContactTypeOf(stored: string | null | undefined): PortalContactType | null {
  const v = String(stored ?? "").trim().toLowerCase()
  if (v === "buyer") return "buyer"
  if (v === "seller") return "seller"
  if (v === "both" || v === "buyer_and_seller") return "buyer_and_seller"
  if (v === "lifetime_customer" || v === "lifetime") return "lifetime_customer"
  return null
}

/** One piece of jargon and what it means, in plain words. */
export interface PlainTerm { term: string; plain: string }

interface JourneyGuide { title: string; intro: string; terms: readonly PlainTerm[] }

/** The journey each contact TYPE is on — its welcome and the words that journey uses. */
export const JOURNEY_PORTAL_GUIDE: Readonly<Record<PortalContactType, JourneyGuide>> = Object.freeze({
  buyer: {
    title: "Your home search",
    intro: "Everything about finding and buying your next home, in one place — what is happening now and what comes next.",
    terms: [
      { term: "Pre-approval", plain: "A lender has checked your income and credit and says how much they would likely lend. Sellers take your offer more seriously with one." },
      { term: "Earnest money", plain: "A good-faith deposit you make when your offer is accepted. It is held by a neutral party and counts toward your purchase at closing." },
      { term: "Contingency", plain: "A condition in your contract — like a satisfactory inspection or loan approval — that lets you step back without losing your deposit if it is not met by its deadline." },
      { term: "Appraisal", plain: "An independent estimate of the home's value that your lender orders to make sure the loan matches what the home is worth." },
      { term: "Closing Disclosure", plain: "The final statement of your loan terms and costs. You get it at least three business days before closing so you can compare it with your estimate." },
    ],
  },
  seller: {
    title: "Your home sale",
    // Wave 159 round QZ (lane XB, F09 substance note): it promised "your plan to sell, step by step" over a panel that holds
    // the situation's focus list and a folded glossary — no steps. It now says what the panel holds; the steps and the stage
    // are the status card and "What this means" at the top of the seller home.
    intro: "Plain answers for your sale — the terms you will hear, explained.",
    terms: [
      { term: "CMA (comparative market analysis)", plain: "A look at similar nearby homes that sold, are for sale or did not sell, used to talk through where your home fits." },
      { term: "Net proceeds", plain: "What you keep after the sale: the price, minus your mortgage payoff, closing costs and any agreed fees. Your agent's estimate is an estimate until closing." },
      { term: "Listing agreement", plain: "Your written agreement with the brokerage to market your home — how long it lasts, what is included and what it costs." },
      { term: "Seller disclosure", plain: "The form where you share what you know about the home's condition. What is required differs by state; your agent will give you the right form." },
      { term: "Contingency", plain: "A condition in the buyer's offer, like an inspection or loan approval, with a deadline. Until those deadlines pass, the sale is not final." },
    ],
  },
  buyer_and_seller: {
    title: "Your sale and your next home",
    intro: "Selling one home and buying the next, side by side — how the two timelines fit together and what each step means.",
    terms: [
      { term: "Sale contingency", plain: "A condition in your purchase offer that it depends on your current home selling first. It protects you, though some sellers accept it less readily." },
      { term: "Bridge loan", plain: "A short-term loan that uses your current home's equity to help you buy before it sells. Ask your lender whether it fits your situation." },
      { term: "Rent-back", plain: "An agreement to stay in the home you sold for a short time after closing, so you are not moving twice." },
      { term: "Net proceeds", plain: "What you keep from your sale after payoff, closing costs and agreed fees — the money that often funds your next down payment." },
    ],
  },
  lifetime_customer: {
    title: "Your home, after closing",
    intro: "Your home's value, upkeep and the moments that matter — we are still here after the keys change hands.",
    terms: [
      { term: "Equity", plain: "The part of your home you own outright: its value minus what you still owe on it." },
      { term: "Homestead exemption", plain: "In many states, a reduction in property tax for the home you live in. Whether and how you apply depends on your state and county — your agent can point you to the right office." },
      { term: "Property tax reassessment", plain: "When your county updates the taxable value of your home. Timing and rules differ by county; a notice usually explains how to appeal." },
      { term: "Refinance", plain: "Replacing your mortgage with a new one, often for a better rate or term. Whether it saves money depends on the costs and how long you stay." },
    ],
  },
})

interface PersonaPortalGuide { label: string; needs: readonly string[]; terms: readonly PlainTerm[] }

/**
 * EVERY KERNEL PERSONA'S PORTAL EDUCATION — the situation needs the portal speaks to and the jargon that situation brings.
 * Record<Persona, …>: a persona added to the kernel union is a compile error here until it is given its own words.
 * Fair housing: each entry describes a SITUATION the person is in and the words it brings — never who they are, never where
 * they should live, never which neighbourhood "suits" them.
 */
export const PERSONA_PORTAL_GUIDE: Readonly<Record<Persona, PersonaPortalGuide>> = Object.freeze({
  first_time: {
    label: "First home",
    needs: ["Knowing what you can comfortably afford before you look", "Understanding every step and deadline in plain words", "Programs that may help with a down payment where you live"],
    terms: [
      { term: "Down payment assistance", plain: "Grants or low-cost loans some states, counties and cities offer to help with a down payment. Rules and amounts vary by place." },
      { term: "PMI (private mortgage insurance)", plain: "Insurance some lenders require when the down payment is under 20%. It protects the lender, and it can usually be removed later." },
    ],
  },
  relocated: {
    label: "Moving from another area",
    needs: ["Getting to know a new area from a distance", "Fitting the move around your start date", "Signing and closing remotely where allowed"],
    terms: [
      { term: "Remote online notarization", plain: "Signing closing documents by video with a notary. Whether it is allowed depends on the state and the title company." },
      { term: "Relocation package", plain: "Help some employers give with moving costs or selling your old home. Check what yours covers before you commit to dates." },
    ],
  },
  luxury: {
    label: "Higher-value home",
    needs: ["Privacy and discretion through the process", "Marketing that reaches the right buyers", "Careful handling of showings and access"],
    terms: [
      { term: "Jumbo loan", plain: "A mortgage above the conforming loan limit for the county. It often has different down payment and reserve requirements." },
      { term: "Proof of funds", plain: "A statement showing a buyer has the money to close, which sellers of higher-value homes often ask for before showings or offers." },
    ],
  },
  fsbo: {
    label: "Tried selling on your own",
    needs: ["A clear picture of what full-service marketing adds", "Handling buyer agents and their offers", "Getting the paperwork right"],
    terms: [
      { term: "MLS", plain: "The shared database most agents use to find homes for their buyers. Being listed there puts your home in front of them." },
      { term: "Buyer-agent compensation", plain: "What, if anything, is offered to the agent who brings the buyer. It is negotiable and is agreed in writing." },
    ],
  },
  probate: {
    label: "Selling an inherited home",
    needs: ["Knowing who has authority to sign", "Court timelines and approvals where they apply", "Gentle, patient communication"],
    terms: [
      { term: "Personal representative (executor)", plain: "The person the court or the will names to handle the estate, including selling the home. Titles and steps differ by state." },
      { term: "Letters testamentary / of administration", plain: "The court document that shows who may act for the estate. The title company will ask for it before closing." },
    ],
  },
  upsize: {
    label: "Moving up to more space",
    needs: ["Timing the sale and the purchase together", "Using your current equity toward the next home", "Knowing what the next payment will be"],
    terms: [
      { term: "Sale contingency", plain: "A condition that your purchase depends on your current home selling first." },
      { term: "Equity", plain: "Your home's value minus what you still owe — often the start of your next down payment." },
    ],
  },
  downsize: {
    label: "Moving to something smaller",
    needs: ["Deciding what to keep, sell or give away", "Timing the move at a comfortable pace", "Understanding the money left after the sale"],
    terms: [
      { term: "Capital gains exclusion", plain: "Federal tax rules let many owners keep part of the profit from selling their main home tax-free. Ask a tax professional how it applies to you." },
      { term: "Rent-back", plain: "Staying in the home for a short time after closing so you can move on your schedule." },
    ],
  },
  military: {
    label: "Military move (PCS)",
    needs: ["Fitting the move around your report date", "VA home loan benefits", "Buying or selling while you are away"],
    terms: [
      { term: "PCS (permanent change of station)", plain: "Orders to move to a new duty station. Your report date anchors the whole home timeline." },
      { term: "VA loan", plain: "A home loan backed by the Department of Veterans Affairs for eligible service members, veterans and some spouses, often with no down payment." },
      { term: "BAH (basic allowance for housing)", plain: "The housing allowance set for your rank and new duty station. It helps size a comfortable payment." },
    ],
  },
  divorce: {
    label: "Selling during a separation",
    needs: ["Both owners informed and in agreement", "Following any court order about the home", "Neutral, even-handed communication"],
    terms: [
      { term: "Both signatures", plain: "When two people own the home, both usually need to sign the listing and the sale documents." },
      { term: "Court order", plain: "If a court has ruled on the home, its terms come first. Share it with your agent so the plan follows it." },
    ],
  },
  senior: {
    label: "Planning a later-life move",
    needs: ["A pace that feels comfortable", "Help with moving and clearing out", "Including family or advisers you trust, if you wish"],
    terms: [
      { term: "Rent-back", plain: "Staying in the home for a short time after closing so the move happens on your schedule." },
      { term: "Power of attorney", plain: "A legal document that lets someone you trust sign for you. The title company will need to see it if it is used." },
    ],
  },
  expired: {
    label: "Relisting after a listing ended",
    needs: ["An honest look at why it did not sell", "A fresh plan for price, presentation and marketing", "Clear updates you can count on"],
    terms: [
      { term: "Days on market", plain: "How long a home has been listed. A fresh plan can change how buyers see it." },
      { term: "Price reduction", plain: "Lowering the asking price. Timing and size matter more than whether you do it at all." },
    ],
  },
  foreclosure: {
    label: "Facing a time-sensitive sale",
    needs: ["Knowing every option and its deadline", "Talking with your lender early", "Plain answers without judgment"],
    terms: [
      { term: "Short sale", plain: "Selling for less than you owe, with your lender's approval. The lender decides whether to accept the offer." },
      { term: "Loan modification", plain: "A change your lender agrees to in your loan terms to make payments workable. Ask your lender directly about it." },
    ],
  },
  investor: {
    label: "Buying as an investment",
    needs: ["Numbers first: income, costs and return", "Off-market and value-add opportunities", "Rules for renting where the property is"],
    terms: [
      { term: "Cap rate", plain: "A property's yearly net operating income divided by its price — a quick way to compare returns before financing." },
      { term: "Cash flow", plain: "What is left each month after rent comes in and all costs, including the mortgage, go out." },
      { term: "1031 exchange", plain: "A federal tax rule that can defer tax when you sell an investment property and buy another within set deadlines. Use a qualified intermediary and a tax adviser." },
    ],
  },
  other: { label: "", needs: [], terms: [] },
})

const LAYOUT_KEY_TO_PERSONA: Readonly<Record<string, Persona>> = Object.freeze({
  first_time_buyer: "first_time", first_time_seller: "first_time", military_buyer: "military", luxury_buyer: "luxury", luxury_seller: "luxury",
  relocating: "relocated", upsizers: "upsize", empty_nester: "downsize",
})

/** PURE. A stored persona (contacts.contact_persona) or a layout key → the kernel persona, or null (unknown / none). */
function kernelPersonaOf(raw: string | null | undefined): Persona | null {
  const v = String(raw ?? "").trim()
  if (!v) return null
  if (Object.prototype.hasOwnProperty.call(PERSONA_PORTAL_GUIDE, v)) return v as Persona
  return LAYOUT_KEY_TO_PERSONA[v] ?? null
}

/** What the portal shows and teaches this contact — WORDS ONLY (no layouts, modules or record scope: a persona never widens). */
export interface PortalExperience {
  contactType: PortalContactType
  persona: Persona | null
  personaLabel: string | null
  /** The persona-config layout key this contact's persona widgets and journey use (getPersonaConfig), on their side. */
  layoutKey: string
  title: string
  intro: string
  needs: readonly string[]
  /** Persona terms first (the situation's own words), then the journey's — one entry per term. */
  terms: readonly PlainTerm[]
  journeyTools: readonly PersonaJourneyTool[]
}

/**
 * PURE. THE CONTACT PORTAL'S EXPERIENCE from the contact's ONE type and its kernel persona.
 * `view` is the kernel's resolved layout for the page being drawn (resolvePortalLayouts) — used only to pick the side of a
 * Buyer-and-Seller contact, and as the journey when the stored type is not one of the four (it is never guessed wider).
 */
export function resolvePortalExperience(input: { contactType: string | null | undefined; persona: string | null | undefined; view?: "buyer" | "seller" | "lifetime" | null }): PortalExperience {
  const fromView: PortalContactType = input.view === "seller" ? "seller" : input.view === "lifetime" ? "lifetime_customer" : "buyer"
  const contactType = portalContactTypeOf(input.contactType) ?? fromView
  const persona = kernelPersonaOf(input.persona)
  const guide = persona && persona !== "other" ? PERSONA_PORTAL_GUIDE[persona] : null
  const journey = JOURNEY_PORTAL_GUIDE[contactType]
  const side: "buyer" | "seller" = contactType === "seller" || (contactType === "buyer_and_seller" && input.view === "seller") ? "seller" : "buyer"
  const seen = new Set<string>()
  const terms: PlainTerm[] = []
  for (const t of [...(guide?.terms ?? []), ...journey.terms]) {
    const k = t.term.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    terms.push(t)
  }
  return {
    contactType,
    persona,
    personaLabel: guide?.label || null,
    layoutKey: resolvePortalPersonaKey(persona ?? "", side),
    title: journey.title,
    intro: journey.intro,
    needs: guide?.needs ?? [],
    terms,
    journeyTools: persona ? getPersonaJourneyTools(persona) : [],
  }
}
