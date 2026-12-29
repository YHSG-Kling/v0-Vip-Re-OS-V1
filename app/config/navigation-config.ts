'use strict'

import type { UserRole } from '@/app/types/roles'
import type { NavigationConfig, NavItem } from '@/app/types/navigation'; import { pluralize, pluralNoun } from '@/lib/utils'; import { platformStaffCan, isPlatformStaffRole, isResolvedPlatformSuperadmin, type PlatformCapability, type PlatformStaffRole } from '@/lib/platform/platform-staff-roster' // one line on purpose: navigation-config.ts is line-cited

// ─── CROSS-ROLE SURFACE GROUPS ───────────────────────────────────────────────
//
// OWNER RULING, verbatim: "a tc needs to see compliance and marketing;
// compliance officer needs to see transactions and marketing… the compliance
// manager is the one that deals with marketing."
//
// Neither of those was true. MEASURED before this change:
//   tc                 7 sidebar items — transactions only. NO compliance, NO marketing.
//   compliance_officer 14 sidebar items — compliance only. NO transactions, NO marketing.
//
// These three consts exist so the shared surfaces have ONE definition. The
// alternative — pasting the items into each role's array — is how the same link
// ends up with two hrefs and one of them rots; this file already carries scars
// from that (several `Nav-parity:` and `Orphan-route sweep:` comments below mark
// links that had gone missing from one role and not another).
//
// Every href here is COPIED VERBATIM from the role that already owned it, not
// invented: the transaction items from `tc`, the compliance items from
// `compliance_officer`, the marketing group from the broker/admin `content`
// group. A new href would be a route nobody has built.
//
// getNavigationForRole() dedupes by `id || href` when it merges several roles, so
// a user holding BOTH tc and compliance_officer sees each of these once, not twice.

/** Deal-coordination surfaces. Source of truth: the `tc` role's own sidebar. */
const TRANSACTION_ITEMS: readonly NavItem[] = [
  { id: 'deals', label: 'Active Deals', href: '/transaction/deals', icon: 'Handshake', badgeKey: 'active_deals' },
  { id: 'checklists', label: 'Checklists', href: '/transaction/checklists', icon: 'CheckSquare' },
  { id: 'documents', label: 'Documents', href: '/transaction/documents', icon: 'Folder' },
  { id: 'vendors', label: 'Vendor Coordination', href: '/transaction/vendors', icon: 'Users' },
] as const

/**
 * Compliance surfaces a NON-compliance-officer role needs in order to do its own
 * job — deliberately NARROWER than the compliance officer's own sidebar.
 *
 * A TC needs to know what is BLOCKING a file: the queue, and the violations
 * raised against it. A TC does not need Policies, Audit Logs, AI Quality or Comm
 * Intelligence — those are the officer's instruments, not a coordinator's, and
 * handing them over would make the two roles identical.
 *
 * "Required Documents" is deliberately ABSENT. The only route of that name is
 * /dashboard/settings/required-documents, which is where a BROKERAGE CONFIGURES
 * which documents it demands — an admin surface, not a per-deal one. The
 * coordinator's per-deal equivalent is Checklists, which they already have. (I
 * first wrote this const with a /compliance/required-documents entry; that route
 * does not exist. Checking every href against app/ before shipping is why it is
 * not in here.)
 */
const COMPLIANCE_ITEMS_FOR_COORDINATION: readonly NavItem[] = [
  { id: 'compliance-queue', label: 'Compliance Queue', href: '/dashboard/compliance/queue', icon: 'ListChecks' },
  { id: 'violations', label: 'Violations', href: '/compliance/violations', icon: 'AlertTriangle', badgeKey: 'compliance_violations' },
] as const; /** 156J: ONE definition of the Fraud & Trust Network entry, spread into every participating staff seat's sidebar and the platform-staff menu (written on this line: the file is line-cited). */ const FRAUD_NETWORK_ITEM: NavItem = { id: 'fraud-network', label: 'Fraud & Trust Network', href: '/dashboard/fraud-network', icon: 'ShieldAlert' }

/**
 * The marketing group, verbatim from the broker/admin `content` group.
 *
 * Given to BOTH tc and compliance_officer by the ruling. For the compliance
 * officer it is not a courtesy: they are "the one that deals with marketing", so
 * Review Queue is their approval surface — the place brand/fair-housing review
 * actually happens — and it was unreachable for them before this.
 */
const MARKETING_GROUP: NavItem = {
  id: 'content',
  label: 'Marketing & Content',
  icon: 'Palette',
  children: [
    { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
    // Content OS: the AI content workspace (drafts, SEO, experiments, plan). Was a nav orphan — the page existed, the palette deep-linked it (guarded by test:ai-content-wiring), and NO role's navigation carried it, so the role-filtered palette correctly hid it from everyone. The nav entry is the fix; the palette inherits it.
    { id: 'content-os', label: 'Content OS', href: '/dashboard/content' },
    { id: 'marketing-review', label: 'Review Queue', href: '/dashboard/marketing/review' },
    { id: 'social-dashboard', label: 'Social Dashboard', href: '/dashboard/social' },
    { id: 'newsletter-templates', label: 'Newsletters', href: '/newsletters' },
    { id: 'lead-magnets', label: 'Lead Magnets', href: '/dashboard/marketing/lead-magnets' },
    { id: 'blog', label: 'Blog Posts', href: '/dashboard/marketing/studio?tab=blog' },
    { id: 'podcast', label: 'Podcast Studio', href: '/dashboard/marketing/podcast' },
    { id: 'seo', label: 'SEO / GEO', href: '/dashboard/marketing/seo' },
    { id: 'video-pages', label: 'Video Pages', href: '/dashboard/marketing/video-pages' },
  ],
}

export const NAVIGATION_BY_ROLE: Record<UserRole, NavigationConfig> = {
  agent: {
    sidebarItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing', icon: 'Sparkles' },
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/agent', icon: 'LayoutGrid' },
      { id: 'first-deal', label: 'First Deal', href: '/dashboard/agent/first-deal', icon: 'Target' },
      { id: 'ai-roi', label: 'AI ROI', href: '/dashboard/agent/roi', icon: 'TrendingUp' },
      { id: 'refer-agent', label: 'Refer an Agent', href: '/dashboard/agent/refer', icon: 'Share2' },
      // Orphan-route sweep: built client-referral surface no nav linked — now discoverable.
      { id: 'referral-network', label: 'Referral Network', href: '/dashboard/agent/referral-network', icon: 'Share2' },
      { id: 'operations', label: 'Operations', href: '/dashboard/operations', icon: 'Activity' },
      // NOTE: agents work contacts — "My Leads", "Lead Acquisition", and "Lead Intelligence"
      // are intentionally excluded. Lead intake is admin/system; ISA qualification is system.
      { id: 'contacts', label: 'My Contacts', href: '/crm', icon: 'Users' },
      // Tenant mirror of the round-31 staff portal-clients view: which of my
      // contacts have client-portal access + pending invites.
      { id: 'portal-clients', label: 'Portal Clients', href: '/crm/portal-clients', icon: 'DoorOpen' },
      { id: 'listings', label: 'My Listings', href: '/dashboard/listings', icon: 'Home' },
      { id: 'listing-health', label: 'Listing Health', href: '/dashboard/listings/health', icon: 'ShieldCheck' },
      { id: 'open-houses', label: 'Open Houses', href: '/dashboard/open-houses', icon: 'CalendarDays' },
      // Calendar OS: unified working-day schedule (showings, tours, transaction
      // milestones, open houses — CalendarShell with per-domain role filters).
      // Was the last deliberate nav orphan from L3's sweep: the page existed,
      // three palette "Today's …" entries deep-linked it, and NO role's nav
      // carried it — so the role-filtered palette correctly hid all three
      // (same fail-closed collision as Content OS, commit 0e932214). The nav
      // entry is the fix; the palette inherits it, zero palette-local change.
      // Working-day roles only (agent / broker / team_lead — the page anchors
      // on the caller's agents row and redirects to onboarding without one).
      { id: 'calendar', label: 'Calendar', href: '/dashboard/calendar', icon: 'Calendar' },
      { id: 'showing-prep', label: 'Showing Prep', href: '/dashboard/showings/prep', icon: 'Sparkles' },
      { id: 'transactions', label: 'Transactions', href: '/dashboard/transactions', icon: 'FileText' },
      // Orphan-route sweep (lane G): the STAGE BOARD (TransactionPipelineView —
      // under contract / inspection / appraisal / financing / closing prep /
      // closed, with overdue milestones surfaced per card) was reachable from
      // nothing. It is NOT a duplicate of Transactions above it: that page is a
      // status-grouped LIST, this is the per-stage board, and each answers a
      // different question.
      //
      // Lane 90A (89D P1-2): the page used to live in the route GROUP
      // app/(dashboard)/transactions/pipeline (href `/transactions/pipeline`),
      // which had no layout.tsx, so the board rendered OUTSIDE the dashboard
      // shell. It is MOVED to app/dashboard/transactions/pipeline/page.tsx and
      // the group is deleted; this href follows it.
      { id: 'transaction-pipeline', label: 'Transaction Pipeline', href: '/dashboard/transactions/pipeline', icon: 'Columns' },
      { id: 'closing-concierge', label: 'Closing Concierge', href: '/dashboard/transactions/closing-concierge', icon: 'ShieldCheck' },
      // Wave 146 (lane 146H, owner ruling 18 — "vendor marketplace" at every level): the vendor
      // directory serves agents explicitly (app/dashboard/vendors/page.tsx scopes an agent to the
      // vendors they or their team invited, for charging), yet no agent nav entry reached it —
      // scripts/ui-capability-surface-audit.ts measured `agents × vendor marketplace` as the one
      // expected-coverage gap on the agent seat. Same href and id as the broker's entry, so a
      // multi-role user still sees it once (getNavigationForRole dedupes by id).
      { id: 'vendors', label: 'Vendor Directory', href: '/dashboard/vendors', icon: 'Users' },
      { id: 'documents', label: 'Document Center', href: '/dashboard/documents', icon: 'FolderOpen' },
      // Orphan-route sweep: AI contract review existed with zero inbound links.
      { id: 'contract-review', label: 'Contract Review', href: '/dashboard/documents/contract-review', icon: 'FileSearch' },
      { id: 'overdue', label: 'Overdue', href: '/dashboard/overdue', icon: 'AlertCircle', badgeKey: 'overdue_count' },
      { id: 'weekly-insights', label: 'Weekly Insights', href: '/dashboard/insights/weekly', icon: 'Sparkles' },
      { id: 'forms-library', label: 'Forms Library', href: '/dashboard/forms', icon: 'ClipboardList' },
      { id: 'divider1', divider: true },
      { id: 'offers', label: 'Offers Pipeline', href: '/offers', icon: 'FileText' },
      // m619 offer_intents reader (this lane, wave 52): buyers' portal "submit
      // an offer" clicks land here as a durable, actionable queue — the agent
      // acknowledges/dismisses/starts the real offer. See
      // app/actions/offer-intents.ts + app/dashboard/offers/page.tsx.
      { id: 'buyer-offer-requests', label: 'Buyer Offer Requests', href: '/dashboard/offers', icon: 'Inbox' },
      {
        id: 'video-tools',
        label: 'Video Tools',
        icon: 'Video',
        children: [
          { id: 'create-video', label: 'Create Video', href: '/dashboard/videos/create' },
          { id: 'twin-studio', label: 'Twin Studio', href: '/dashboard/settings/twin-studio' },
          { id: 'my-videos', label: 'My Videos', href: '/dashboard/videos/library' },
          { id: 'education', label: 'Education', href: '/dashboard/videos/education' },
        ],
      },
      {
        id: 'content',
        label: 'Marketing & Content',
        icon: 'Palette',
        children: [
          { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
          { id: 'content-os', label: 'Content OS', href: '/dashboard/content' },
          { id: 'marketing-review', label: 'Review Queue', href: '/dashboard/marketing/review' },
          { id: 'brand-voice', label: 'BrandVoice Profile', href: '/dashboard/marketing/studio/brand-voice' },
          { id: 'newsletter-templates', label: 'Newsletters', href: '/newsletters' },
          { id: 'social-dashboard', label: 'Social Dashboard', href: '/dashboard/social' },
          { id: 'lead-magnets', label: 'Lead Magnets', href: '/dashboard/marketing/lead-magnets' },
          { id: 'blog', label: 'Blog Posts', href: '/dashboard/marketing/studio?tab=blog' },
          { id: 'podcast', label: 'Podcast Studio', href: '/dashboard/marketing/podcast' },
          { id: 'seo', label: 'SEO / GEO', href: '/dashboard/marketing/seo' },
          { id: 'video-pages', label: 'Video Pages', href: '/dashboard/marketing/video-pages' },
        ],
      },
      {
        id: 'campaigns',
        label: 'Campaigns',
        icon: 'Megaphone',
        children: [
          { id: 'sequences', label: 'Automation Sequences', href: '/dashboard/campaigns/sequences' },
          { id: 'workflow-reports', label: 'Workflow Reports', href: '/dashboard/campaigns/workflow-reports' },
          { id: 'ads', label: 'Ad Campaigns', href: '/dashboard/campaigns/ads' },
          { id: 'direct-mail', label: 'Direct Mail', href: '/dashboard/campaigns/mail' },
          { id: 'repurpose', label: 'Repurpose Content', href: '/dashboard/campaigns/repurpose' },
          { id: 'competitive', label: 'Competitive Intel', href: '/dashboard/campaigns/competitive' },
          { id: 'roi', label: 'Campaign ROI', href: '/dashboard/campaigns/roi' },
        ],
      },
      {
        id: 'communications',
        label: 'Communications',
        icon: 'MessageCircle',
        children: [
          // Orphan-route sweep (lane G): every CHILD of /dashboard/communications
          // was in this menu and the HUB ITSELF was not — the unified inbox +
          // AI-prioritised queue across email, SMS and the eight social DM
          // channels (getConversations + prioritizeInbox) was reachable from
          // nothing. Listed first because it is the parent of the four below it.
          { id: 'communications-os', label: 'All communications', href: '/dashboard/communications' },
          { id: 'inbox', label: 'Inbox', href: '/dashboard/communications/inbox', badgeKey: 'unread_notifications' },
          { id: 'outreach', label: 'AI Outreach', href: '/dashboard/communications/outreach' },
          { id: 'intelligence', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence' },
          { id: 'handoff-cockpit', label: 'Handoff Cockpit', href: '/dashboard/communications/handoffs' },
        ],
      },
      { id: 'market-insights', label: 'Market Insights', href: '/dashboard/market-insights', icon: 'TrendingUp' },
      { id: 'patterns', label: 'Behavioral Patterns', href: '/dashboard/patterns', icon: 'Activity' },
      { id: 'stale', label: 'Stale Queue', href: '/dashboard/stale', icon: 'AlertCircle' },
      // One "Financials" umbrella — earnings/commissions and the fees you owe the
      // brokerage were two separate top-level items; grouped so money lives in one place.
      {
        id: 'financials',
        label: 'Financials',
        icon: 'DollarSign',
        href: '/dashboard/financials/agent',
        children: [
          { id: 'my-financials', label: 'Earnings & Commissions', href: '/dashboard/financials/agent' },
          // Orphan-route sweep: open brokerage-fee charges page must stay reachable.
          { id: 'financials-fees', label: 'My Fees', href: '/dashboard/financials/agent/fees' },
        ],
      },
      { id: 'credit-pipeline', label: 'Credit Pipeline', href: '/credit-pipeline', icon: 'CreditCard' },
      {
        id: 'sphere',
        label: 'Sphere of Influence',
        icon: 'Users',
        href: '/lifetime-customers',
        children: [
          { id: 'sphere-all', label: 'All Sphere Contacts', href: '/lifetime-customers' },
          { id: 'sphere-resonance', label: 'Resonance — Life Events', href: '/dashboard/sphere' },
          { id: 'sphere-wealth', label: 'Wealth Opportunities', href: '/dashboard/wealth' },
          // The Referral & Advocacy Engine (/referrals) was the target here all along.
          // This pointed at the lifetime-customers `radar` tab, which carries none of
          // the ROI rollup, referrer leaderboard, review-request, gifting or anniversary
          // flows — so the whole engine was unreachable from every nav in the product.
          { id: 'sphere-referrals', label: 'Referrals', href: '/referrals' },
          { id: 'sphere-reviews', label: 'Reviews & Reputation', href: '/lifetime-customers?tab=reviews' },
          { id: 'sphere-gifting', label: 'Gifting & Milestones', href: '/lifetime-customers?tab=gifting' },
          // Orphan-route sweep: the Gift Studio command center had no inbound nav link.
          { id: 'sphere-gift-studio', label: 'Gift Studio', href: '/dashboard/gifts' },
        ],
      },
      { id: 'academy', label: 'Academy', href: '/academy', icon: 'BookOpen' },
      { id: 'help-support', label: 'Help & Support', href: '/dashboard/help', icon: 'LifeBuoy' }, FRAUD_NETWORK_ITEM, // 156J: same line on purpose (line-cited file)
      { id: 'approvals', label: 'Approvals', href: '/approvals', icon: 'CheckSquare' },
      // Tier-parity: a solo-tier principal signs in as an agent — the Command Center
      // (AI-teammate roster, earned autonomy, trust meter, QBR) is their room too.
      // The page itself gates: non-principal staff agents are redirected to /dashboard.
      { id: 'command-center', label: 'AI Command Center', href: '/dashboard/admin/command-center', icon: 'Bot' },
      { id: 'intelligence-report', label: 'Monthly Intelligence Report', href: '/dashboard/intelligence-report', icon: 'Sparkles' },
      { id: 'divider2', divider: true },
      {
        id: 'ai-tools',
        label: 'AI Tools',
        icon: 'Sparkles',
        children: [
          { id: 'ai-tools-hub', label: 'AI Toolkit', href: '/dashboard/ai-tools' },
          { id: 'ai-chat', label: 'AI Chat', href: '/dashboard/chat' },
          { id: 'voice-command', label: 'Voice Assistant', href: '/dashboard/voice' },
          { id: 'ai-briefing', label: 'Daily Briefing', href: '/dashboard/briefing' },
        ],
      },
      { id: 'reporting-center', label: 'Pipeline Analytics', href: '/dashboard/reporting', icon: 'BarChart3' },
      { id: 'coaching', label: 'Training & Coaching', href: '/dashboard/coaching', icon: 'Award' },
      { id: 'practice', label: 'Objection Practice', href: '/dashboard/coaching/practice', icon: 'Sparkles' },
      // Orphan-route sweep (lane G): /dashboard/coaching/sessions is the surface
      // the two coaching handlers in app/actions/copilot.ts were written for —
      // `handleCoachingSessionBooked` (the ONLY writer of a coaching booking) and
      // `handleSuggestionAccepted` (the ONLY writer of the `accepted` status on
      // smart_assistant_suggestions). The page exists and was reachable from
      // nothing, so neither verb had ever been exercisable by a human. Its own
      // docblock said the missing piece was one nav line; this is that line.
      { id: 'coaching-sessions', label: 'Coaching Sessions', href: '/dashboard/coaching/sessions', icon: 'CalendarCheck' },
      { id: 'goals', label: 'My Goals', href: '/dashboard/goals', icon: 'Target' },
      // Orphan-route sweep (lane G): the Income Truth surface — the income-engine
      // gap projection plus its per-action disposition verbs
      // (computeAndPersistGapAction / getLatestGapAction) — had no nav entry.
      // Filed beside My Goals: it is the same question ("am I going to make it?")
      // answered from the ledger rather than from a target.
      { id: 'income-truth', label: 'Income Truth', href: '/dashboard/income-truth', icon: 'DollarSign' },
      { id: 'voice-intelligence', label: 'Voice Intelligence', href: '/dashboard/voice-intelligence', icon: 'Mic' },
      { id: 'motivation', label: 'Motivation', href: '/dashboard/motivation', icon: 'Trophy' },
      // Orphan-route sweep: challenges gamification surface was unreachable.
      { id: 'challenges', label: 'Challenges', href: '/dashboard/challenges', icon: 'Trophy' },
      { id: 'diagnosis', label: 'Business Diagnosis', href: '/dashboard/diagnosis', icon: 'Stethoscope' },
      { id: 'reports', label: 'Reports', href: '/dashboard/reports', icon: 'BarChart3' },
      {
        id: 'agent-tools',
        label: 'Agent Tools',
        icon: 'Wrench',
        children: [
          { id: 'business-cards', label: 'Business Cards', href: '/dashboard/agent/business-cards' },
          { id: 'qr-codes', label: 'QR Codes', href: '/dashboard/agent/qr-codes' },
          { id: 'home-value', label: 'Home Value Tool', href: '/dashboard/tools/home-value' },
          // Orphan-route sweep: calculators dashboard existed with zero inbound links.
          { id: 'calculators', label: 'Calculators', href: '/dashboard/calculators' },
        ],
      },
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell' },
      { id: 'divider3', divider: true },
      // Walkthrough [44/45] "Profile goes settings / Settings goes to settings" — My
      // Profile was filed INSIDE the Settings group, so both nav paths landed in
      // settings and the agent had no distinct place that was about them. Their
      // identity (name, license, bio, photo, voice) is not app configuration, so it
      // sits at the top level beside Settings rather than inside it.
      { id: 'my-profile', label: 'My Profile', href: '/dashboard/profile', icon: 'User' },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'Settings',
        children: [
          { id: 'settings-general', label: 'General', href: '/dashboard/settings/general' },
          { id: 'settings-calendar', label: 'Calendar Sync', href: '/dashboard/settings/calendar' },
          { id: 'settings-branding', label: 'Branding', href: '/dashboard/settings/branding' },
          // Owner: "settings sets territories covered." subscriber_service_areas — the
          // per-zip roster lib/platform/distribution-engine.ts routes platform leads
          // through — had no settings surface at all; its only writer was a side effect
          // of creating a lead-SCRAPING market. It is listed HERE as well as under
          // Brokerage Settings because the table's grain is brokerage / team / agent and
          // an agent may set their own coverage: one destination, and the page itself
          // decides from the SESSION which grains that particular viewer may write.
          { id: 'settings-territories', label: 'Territories', href: '/dashboard/settings/territories' },
          // Walkthrough [28]: this AGENT entry pointed at the brokerage's provider
          // CREDENTIAL surface (platform_credentials API keys, provider overrides) — a
          // broker/admin responsibility, not an individual agent's. Agents connect their
          // own accounts in the Connection Center; the credential surface stays in the
          // admin navigation, where it is reached by roles that may actually manage it.
          { id: 'settings-connections', label: 'Connections', href: '/settings/connections' },
          { id: 'settings-isa-calling', label: 'ISA Calling', href: '/dashboard/settings/isa-calling' },
          { id: 'settings-notification-rules', label: 'Notification Rules', href: '/dashboard/settings/notification-rules' },
          { id: 'settings-assistant', label: 'Assistant Voice', href: '/dashboard/settings/assistant' },
          { id: 'settings-embeds', label: 'Embeds', href: '/dashboard/settings/embeds' },
          { id: 'settings-usage', label: 'Usage', href: '/dashboard/settings/usage' },
          { id: 'settings-license-ce', label: 'License & CE', href: '/dashboard/settings/license-ce' },
          { id: 'widget-settings', label: 'Widget & AI Setup', href: '/dashboard/settings/widget' },
          { id: 'podcast-channels', label: 'Podcast Channels', href: '/dashboard/settings/podcast-channels' },
          { id: 'knowledge-base', label: 'Knowledge Base', href: '/dashboard/settings/knowledge-base' },
          { id: 'listing-templates', label: 'Listing Templates', href: '/dashboard/settings/listing-task-templates' },
        ],
      },
    ],
    topNavItems: [
      { id: 'search', label: 'Search', icon: 'Search' },
      { id: 'notifications', label: 'Notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/agent', icon: 'LayoutGrid' },
      { id: 'contacts', label: 'Contacts', href: '/crm', icon: 'Users' },
      { id: 'listings', label: 'Listings', href: '/dashboard/listings', icon: 'Home' },
      { id: 'more', label: 'More', href: '/dashboard', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'quick-contact', label: 'Create Contact', href: '/crm/contacts/new' },
      { id: 'video-studio', label: 'Create AI Video', href: '/dashboard/videos/create' },
      { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
      // ACCESS POLICY (owner): LEADS = BROKERAGE + PLATFORM ONLY — the '/leads'
      // command-palette entry was removed; agents work contacts (post-promotion).
      { id: 'briefing', label: 'AI Daily Briefing', href: '/dashboard/briefing' },
      { id: 'voice', label: 'Voice Command', href: '/dashboard/voice' },
      { id: 'outreach', label: 'AI Outreach', href: '/dashboard/communications/outreach' },
      { id: 'market', label: 'Market Insights', href: '/dashboard/market-insights' },
    ],
  },

  broker: {
    sidebarItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing', icon: 'Sparkles' },
      { id: 'dashboard', label: 'Broker Dashboard', href: '/dashboard/brokerage', icon: 'LayoutGrid' },
      { id: 'operations', label: 'Operations', href: '/dashboard/operations', icon: 'Activity' },
      { id: 'team', label: 'My Team', href: '/dashboard/team', icon: 'Users' },
      { id: 'portal-clients', label: 'Portal Clients', href: '/crm/portal-clients', icon: 'DoorOpen' },
      { id: 'help-support', label: 'Help & Support', href: '/dashboard/help', icon: 'LifeBuoy' },
      { id: 'lead-intel', label: 'Lead Desk', href: '/leads', icon: 'Brain' },
      // Wave 147 (lane 147Z): the lead desk's C9 movement records + source freshness (owner ruling 3) — lead-desk seats only.
      { id: 'movement-signals', label: 'Movement Signals', href: '/dashboard/intelligence/movement-signals', icon: 'Activity' },
      // The funnel cockpit (raw→gate→promoted aggregates + hot seller-intent). The
      // page shows funnel + promoted leads to broker/broker_admin but withholds the
      // RAW review bench (platform-staff only via its isPlatform gate), so this is
      // a "view the leads, not the raw" surface for the brokerage-admin family.
      { id: 'lead-funnel', label: 'Lead Funnel', href: '/dashboard/admin/lead-intake', icon: 'Filter' },
      { id: 'acquisition', label: 'Lead Acquisition', href: '/dashboard/acquisition', icon: 'Zap' },
      { id: 'analytics', label: 'Analytics', href: '/analytics', icon: 'BarChart3' },
      // Calendar OS — working-day surface (see the agent block's entry for the
      // orphan history). A broker runs a day too; the page anchors on their
      // agents row and self-gates (redirects to onboarding without one).
      { id: 'calendar', label: 'Calendar', href: '/dashboard/calendar', icon: 'Calendar' },
      { id: 'transactions', label: 'All Transactions', href: '/dashboard/transactions', icon: 'FileText' },
      { id: 'documents', label: 'Document Center', href: '/dashboard/documents', icon: 'FolderOpen' },
      { id: 'overdue', label: 'Overdue', href: '/dashboard/overdue', icon: 'AlertCircle' },
      { id: 'forms-library', label: 'Forms Library', href: '/dashboard/forms', icon: 'ClipboardList' },
      { id: 'approvals', label: 'Approvals', href: '/approvals', icon: 'CheckSquare', badgeKey: 'pending_approvals' },
      // WAVE 159 QZ: the broker owner is who approverFor asks to review a coaching course or an
      // agent's article, and the review notice names this page; it had no entry in their menu.
      { id: 'learning-module-approvals', label: 'Learning Module Approvals', href: '/dashboard/admin/learning-modules/approvals', icon: 'CheckSquare' },
      // Tenant-parity: the Command Center (AI-teammate roster, earned autonomy, trust
      // meter, QBR, autonomy-halt banner) had no nav entry for ANY role — reachable
      // only from QBR email deep-links. It is the principal's room; link it.
      { id: 'command-center', label: 'AI Command Center', href: '/dashboard/admin/command-center', icon: 'Bot' },
      { id: 'voice-command', label: 'Voice Assistant', href: '/dashboard/voice', icon: 'Mic' },
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'divider1', divider: true },
      {
        id: 'intel',
        label: 'Intelligence',
        icon: 'Brain',
        children: [
          { id: 'intelligence-center', label: 'Intelligence Center', href: '/dashboard/brokerage/intelligence' },
          // Orphan-route sweep: the monthly intelligence report page (principal-gated) had no nav entry.
          { id: 'intelligence-report', label: 'Monthly Intelligence Report', href: '/dashboard/intelligence-report' },
          { id: 'deal-health', label: 'Deal Health', href: '/dashboard/brokerage/deal-health' },
          { id: 'fatigue', label: 'Agent Fatigue', href: '/dashboard/brokerage/fatigue' },
          { id: 'team-heatmap', label: 'Team Heatmap', href: '/dashboard/team-heatmap' },
          { id: 'patterns', label: 'Behavioral Patterns', href: '/dashboard/patterns' },
          { id: 'stale', label: 'Stale Queue', href: '/dashboard/stale' },
          { id: 'market-insights', label: 'Market Insights', href: '/dashboard/market-insights' },
          { id: 'coordination', label: 'AI Coordination', href: '/dashboard/coordination' },
          { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality' },
          { id: 'recruiting-roi', label: 'Recruiting ROI', href: '/dashboard/recruiting-roi' },
        ],
      },
      {
        id: 'video-tools',
        label: 'Video Tools',
        icon: 'Video',
        children: [
          { id: 'create-video', label: 'Create Video', href: '/dashboard/videos/create' },
          { id: 'twin-studio', label: 'Twin Studio', href: '/dashboard/settings/twin-studio' },
          { id: 'my-videos', label: 'My Videos', href: '/dashboard/videos/library' },
          { id: 'education', label: 'Education', href: '/dashboard/videos/education' },
        ],
      },
      {
        id: 'content',
        label: 'Marketing & Content',
        icon: 'Palette',
        children: [
          { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
          { id: 'content-os', label: 'Content OS', href: '/dashboard/content' },
          { id: 'marketing-review', label: 'Review Queue', href: '/dashboard/marketing/review' },
          { id: 'social-dashboard', label: 'Social Dashboard', href: '/dashboard/social' },
          // Nav-parity: the QR manager was in the AGENT sidebar only, so a broker
          // had no way to see the codes their brokerage prints. Same page, same
          // href — it scopes its own data to the caller (see
          // app/actions/qr-management.ts), so a broker lands on the whole
          // brokerage's board rather than an empty personal one.
          { id: 'qr-codes', label: 'QR Codes', href: '/dashboard/agent/qr-codes' },
          // Nav-parity: agents and team leads could reach Newsletters; the broker could not.
          { id: 'newsletter-templates', label: 'Newsletters', href: '/newsletters' },
          { id: 'lead-magnets', label: 'Lead Magnets', href: '/dashboard/marketing/lead-magnets' },
          { id: 'blog', label: 'Blog Posts', href: '/dashboard/marketing/studio?tab=blog' },
          { id: 'podcast', label: 'Podcast Studio', href: '/dashboard/marketing/podcast' },
          { id: 'seo', label: 'SEO / GEO', href: '/dashboard/marketing/seo' },
          { id: 'video-pages', label: 'Video Pages', href: '/dashboard/marketing/video-pages' },
        ],
      },
      {
        id: 'communications',
        label: 'Communications',
        icon: 'MessageCircle',
        children: [
          // Nav-parity with the agent block (orphan-route sweep, lane G): the
          // Communications OS hub itself, not just its four children.
          { id: 'communications-os', label: 'All communications', href: '/dashboard/communications' },
          { id: 'broker-inbox', label: 'Inbox', href: '/dashboard/communications/inbox' },
          { id: 'intelligence', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence' },
          { id: 'outreach', label: 'AI Outreach', href: '/dashboard/communications/outreach' },
          { id: 'sequences', label: 'Automation Sequences', href: '/dashboard/campaigns/sequences' },
          { id: 'handoff-cockpit', label: 'Handoff Cockpit', href: '/dashboard/communications/handoffs' },
        ],
      },
      {
        id: 'financials',
        label: 'Financials',
        icon: 'DollarSign',
        children: [
          { id: 'brokerage-pl', label: 'Brokerage P&L', href: '/dashboard/financials/brokerage' },
          { id: 'revenue-pipeline', label: 'Revenue Pipeline', href: '/dashboard/financials/pipeline' },
          { id: 'team-financials', label: 'Team Financials', href: '/dashboard/financials/team' },
          { id: 'commissions', label: 'Commissions', href: '/dashboard/financials/commissions' },
          { id: 'expenses', label: 'Expenses', href: '/dashboard/financials/expenses' },
          { id: 'payouts', label: 'Agent Payouts', href: '/dashboard/financials/payouts' },
          { id: 'credit-pipeline', label: 'Credit Pipeline', href: '/credit-pipeline' },
        ],
      },
      { id: 'education', label: 'Education Library', href: '/dashboard/education', icon: 'GraduationCap' },
      { id: 'compliance', label: 'Compliance', href: '/dashboard/compliance', icon: 'Shield' },
      { id: 'vendors', label: 'Partner Portal', href: '/dashboard/vendors', icon: 'Users' },
      { id: 'system-intel', label: 'System Intelligence', href: '/dashboard/system', icon: 'Radar' },
      {
        id: 'sphere',
        label: 'Sphere of Influence',
        icon: 'Users',
        href: '/lifetime-customers',
        children: [
          { id: 'sphere-all', label: 'All Sphere Contacts', href: '/lifetime-customers' },
          { id: 'sphere-resonance', label: 'Resonance — Life Events', href: '/dashboard/sphere' },
          { id: 'sphere-wealth', label: 'Wealth Opportunities', href: '/dashboard/wealth' },
          { id: 'sphere-referrals', label: 'Referrals', href: '/referrals' },
          { id: 'sphere-reviews', label: 'Reviews & Reputation', href: '/lifetime-customers?tab=reviews' },
          { id: 'sphere-gifting', label: 'Gifting & Milestones', href: '/lifetime-customers?tab=gifting' },
          // Orphan-route sweep: the Gift Studio command center had no inbound nav link.
          { id: 'sphere-gift-studio', label: 'Gift Studio', href: '/dashboard/gifts' },
        ],
      },
      { id: 'leaderboard', label: 'Leaderboard', href: '/dashboard/motivation', icon: 'Award' },
      { id: 'workflows', label: 'Workflow Monitor', href: '/workflows', icon: 'Workflow' },
      { id: 'usage-metrics', label: 'Usage Metrics', href: '/dashboard/admin/usage', icon: 'Activity' },
      { id: 'assignment-rules', label: 'Assignment Rules', href: '/dashboard/admin/assignment-rules', icon: 'GitBranch' },
      { id: 'reports', label: 'Reports', href: '/dashboard/reports', icon: 'BarChart3' },
      { id: 'divider2', divider: true },
      {
        id: 'settings',
        label: 'Brokerage Settings',
        icon: 'Settings',
        children: [
          { id: 'general', label: 'General', href: '/dashboard/settings/general' },
          { id: 'branding', label: 'Branding', href: '/dashboard/settings/branding' },
          // Owner's ruling: "command strip is fine but you should still be able to find
          // it on navigation." The Prohibited Words panel shipped reachable only from the
          // settings command strip (settings-command-strip.tsx → /compliance/settings).
          // It is a SETTINGS surface, so it is filed with the other per-area settings
          // pages rather than under the Compliance dashboard entry above (which points at
          // the violations/monitoring surface, /dashboard/compliance — a different page).
          // The destination is /compliance/settings and NOT /dashboard/settings: that page
          // redirects any user_type outside broker/admin, and it is the whole-settings
          // Control Center, not a compliance surface. One destination, one entry — the
          // compliance_officer block's own Settings item already points here and is not
          // duplicated.
          { id: 'compliance-settings', label: 'Compliance & Prohibited Words', href: '/compliance/settings' },
          { id: 'team-mgmt', label: 'Team Management', href: '/dashboard/settings/teams' },
          // The brokerage-wide grain — the ONLY grain the platform lead rotation reads
          // (distribution-engine filters .is(agent_user_id,null).is(team_id,null)) — is
          // settable only by a brokerage admin, so this entry is the primary one.
          { id: 'territories', label: 'Territories', href: '/dashboard/settings/territories' },
          { id: 'integrations', label: 'Integrations', href: '/dashboard/settings/integrations' },
          { id: 'isa-calling', label: 'ISA Calling', href: '/dashboard/settings/isa-calling' },
          { id: 'widget-settings', label: 'Widget & AI Setup', href: '/dashboard/settings/widget' },
          { id: 'knowledge-base', label: 'Knowledge Base', href: '/dashboard/settings/knowledge-base' },
        ],
      },
    ],
    topNavItems: [
      { id: 'search', label: 'Search', icon: 'Search' },
      { id: 'alerts', label: 'Alerts', icon: 'AlertCircle', badgeKey: 'pending_approvals' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/brokerage', icon: 'LayoutGrid' },
      { id: 'team', label: 'Team', href: '/dashboard/team', icon: 'Users' },
      { id: 'analytics', label: 'Analytics', href: '/analytics', icon: 'BarChart3' },
      { id: 'financials', label: 'Financials', href: '/dashboard/financials/brokerage', icon: 'DollarSign' },
      { id: 'more', label: 'More', href: '/dashboard', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing' },
      { id: 'deal-health', label: 'Deal Health Dashboard', href: '/dashboard/brokerage/deal-health' },
      { id: 'team-heatmap', label: 'Team Heatmap', href: '/dashboard/team-heatmap' },
      { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality' },
      { id: 'compliance', label: 'Compliance Dashboard', href: '/dashboard/compliance' },
      { id: 'marketing', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
    ],
  },

  isa: {
    sidebarItems: [
      { id: 'dashboard', label: 'AI-ISA Console', href: '/dashboard/isa', icon: 'LayoutGrid' },
      { id: 'calling', label: 'Calling Queue', href: '/dashboard/isa/calling', icon: 'Phone', badgeKey: 'isa_queue_count' },
      // ACCESS POLICY (owner): LEADS = BROKERAGE + PLATFORM ONLY — the '/leads'
      // entry was removed from the ISA block; the ISA works its own console.
      { id: 'outreach', label: 'AI Outreach', href: '/dashboard/communications/outreach', icon: 'Send' },
      { id: 'sequences', label: 'Automation Sequences', href: '/dashboard/campaigns/sequences', icon: 'Repeat' },
      { id: 'campaigns', label: 'Campaigns', href: '/dashboard/isa/campaigns', icon: 'Megaphone' },
      { id: 'scripts', label: 'Scripts', href: '/dashboard/isa/scripts', icon: 'FileText' },
      { id: 'analytics', label: 'My Stats', href: '/dashboard/isa/analytics', icon: 'BarChart3' },
      { id: 'isa-settings', label: 'ISA Settings', href: '/dashboard/ai-isa/settings', icon: 'Settings' },
      { id: 'intelligence', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence', icon: 'Brain' },
      { id: 'movement-signals', label: 'Movement Signals', href: '/dashboard/intelligence/movement-signals', icon: 'Activity' },
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'divider1', divider: true },
      {
        id: 'video-tools',
        label: 'Video Tools',
        icon: 'Video',
        children: [
          { id: 'create-video', label: 'Create Video', href: '/dashboard/videos/create' },
          { id: 'twin-studio', label: 'Twin Studio', href: '/dashboard/settings/twin-studio' },
          { id: 'my-videos', label: 'My Videos', href: '/dashboard/videos/library' },
        ],
      },
      { id: 'settings', label: 'Settings', href: '/dashboard/settings/general', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'notifications', label: 'Notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'calling', label: 'Calling', href: '/dashboard/isa/calling', icon: 'Phone' },
      // LEADS = BROKERAGE + PLATFORM ONLY — '/leads' removed (see sidebar note).
      { id: 'outreach', label: 'Outreach', href: '/dashboard/communications/outreach', icon: 'Send' },
      { id: 'analytics', label: 'Stats', href: '/dashboard/isa/analytics', icon: 'BarChart3' },
      { id: 'more', label: 'More', href: '/dashboard', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'dial-number', label: 'Open Calling Queue', href: '/dashboard/isa/calling' },
      { id: 'outreach', label: 'AI Outreach Center', href: '/dashboard/communications/outreach' },
      { id: 'new-campaign', label: 'ISA Campaigns', href: '/dashboard/isa/campaigns' },
      { id: 'voice-isa', label: 'Voice ISA Dashboard', href: '/dashboard/voice/isa' },
    ],
  },

  admin: {
    sidebarItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing', icon: 'Sparkles' },
      { id: 'dashboard', label: 'Admin Dashboard', href: '/dashboard/admin', icon: 'LayoutGrid' },
      { id: 'leads', label: 'Lead Desk', href: '/leads', icon: 'Brain' },
      { id: 'movement-signals', label: 'Movement Signals', href: '/dashboard/intelligence/movement-signals', icon: 'Activity' },
      { id: 'portal-clients', label: 'Portal Clients', href: '/crm/portal-clients', icon: 'DoorOpen' },
      // WAVE 151 (lane 151B — directive §151B: the header / global navigation must expose Transactions to authorized roles).
      // The tenant admin reads the brokerage's deals at the database (transactions_brokerage_staff_read admits
      // can_read_brokerage_books(), which names 'admin') and had NO navigation entry for them — only Transaction Propensity.
      // Same id / href as the broker's entry, so a multi-role user sees it once (getNavigationForRole dedupes by id), and the
      // header shortcut (app/components/layout/header.tsx findTransactionsNavItem) derives from this row.
      { id: 'transactions', label: 'All Transactions', href: '/dashboard/transactions', icon: 'FileText' },
      { id: 'onboarding', label: 'Agent Onboarding', href: '/dashboard/admin/onboarding', icon: 'UserPlus' },
      // Orphan-route sweep: the agent roster's ONLY link lived in RootRoleShortcuts,
      // a component that was never rendered — so the page was already unreachable
      // and the dead file was merely hiding it from the orphan-route guard. The
      // per-agent detail route IS linked (revenue-protection-rollup-widget), so
      // the index was the one surface with no way in.
      { id: 'agent-roster', label: 'Agent Roster', href: '/dashboard/admin/agents', icon: 'Users' },
      // Orphan-route sweep: onboarding-step editor was unreachable from any nav.
      { id: 'onboarding-steps', label: 'Onboarding Steps', href: '/dashboard/admin/onboarding-steps', icon: 'ListChecks' },
      { id: 'education-content', label: 'Education Content', href: '/dashboard/admin/education', icon: 'GraduationCap' }, // FQ7: was id 'education', the SAME id as 'Education Library' below — the sidebar keys each row by id (React duplicate key on every admin page)
      // Orphan-route sweep (lane G): the multi-channel learning-module AUTHOR
      // (listLearningModulesForBrokerageAction) and its AI-draft APPROVAL queue
      // (listPendingApprovalModulesAction) were both built, both admin-gated and
      // both unreachable from any nav. Filed beside Education Content — the same
      // subject, one seat.
      { id: 'learning-modules', label: 'Learning Modules', href: '/dashboard/admin/learning-modules', icon: 'BookOpen' },
      { id: 'learning-module-approvals', label: 'Learning Module Approvals', href: '/dashboard/admin/learning-modules/approvals', icon: 'CheckSquare' },
      { id: 'brokerage-fees', label: 'Brokerage Fees', href: '/dashboard/admin/fees', icon: 'DollarSign' },
      { id: 'phone-settings', label: 'Phone & ISA Voice', href: '/dashboard/admin/phone-settings', icon: 'Phone' },
      { id: 'ai-call-setup', label: 'AI Call Handling', href: '/dashboard/onboarding/ai-call-setup', icon: 'PhoneCall' },
      { id: 'assignment-rules', label: 'Assignment Rules', href: '/dashboard/admin/assignment-rules', icon: 'GitBranch' },
      { id: 'forms', label: 'Forms Manager', href: '/dashboard/admin/forms', icon: 'FileText' },
      { id: 'knowledge', label: 'Knowledge Base', href: '/dashboard/settings/knowledge-base', icon: 'BookOpen' },
      { id: 'lead-lineage', label: 'Lead Lineage', href: '/dashboard/admin/lead-lineage', icon: 'GitBranch' },
      { id: 'locations', label: 'Office Locations', href: '/dashboard/admin/locations', icon: 'Building2' },
      { id: 'manager-trust', label: 'Manager Trust', href: '/dashboard/admin/manager-trust', icon: 'ShieldCheck' },
      { id: 'support-tickets', label: 'Support Tickets', href: '/dashboard/admin/support-tickets', icon: 'LifeBuoy' },
      { id: 'approvals', label: 'Approvals', href: '/approvals', icon: 'CheckSquare', badgeKey: 'pending_approvals' },
      // Tenant-parity: the Command Center had no nav entry for any role (see broker block).
      { id: 'command-center', label: 'AI Command Center', href: '/dashboard/admin/command-center', icon: 'Bot' },
      { id: 'voice-command', label: 'Voice Assistant', href: '/dashboard/voice', icon: 'Mic' },
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'divider1', divider: true },
      {
        id: 'intelligence',
        label: 'Intelligence Suite',
        icon: 'Brain',
        children: [
          { id: 'intelligence-center', label: 'Intelligence Center', href: '/dashboard/brokerage/intelligence' },
          // Orphan-route sweep: the monthly intelligence report page (principal-gated) had no nav entry.
          { id: 'intelligence-report', label: 'Monthly Intelligence Report', href: '/dashboard/intelligence-report' },
          { id: 'deal-health', label: 'Deal Health', href: '/dashboard/brokerage/deal-health' },
          { id: 'team-heatmap', label: 'Team Heatmap', href: '/dashboard/team-heatmap' },
          { id: 'patterns', label: 'Behavioral Patterns', href: '/dashboard/patterns' },
          { id: 'stale', label: 'Stale Queue', href: '/dashboard/stale' },
          { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality' },
          // Orphan-route sweep: the FINRA-2026 manager eval harness UI was unreachable from any nav.
          { id: 'compliance-eval', label: 'Compliance Eval', href: '/dashboard/admin/compliance-eval' },
          { id: 'coordination', label: 'AI Coordination', href: '/dashboard/coordination' },
          { id: 'comm-intel', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence' },
          { id: 'farm-intel', label: 'Farm Intelligence', href: '/dashboard/admin/farm-intelligence' },
          { id: 'provider-intel', label: 'Provider Intelligence', href: '/dashboard/admin/provider-intelligence' },
        ],
      },
      {
        // Built admin surfaces that were unreachable from any nav (UI-wiring audit) — now discoverable.
        id: 'ops-insights',
        label: 'Brokerage Ops & Insights',
        icon: 'Gauge',
        children: [
          { id: 'brokerage-pnl', label: 'Brokerage P&L', href: '/dashboard/financials/brokerage', icon: 'TrendingUp' },
          { id: 'agent-scorecard', label: 'Agent Scorecard', href: '/dashboard/admin/agent-scorecard', icon: 'Award' },
          { id: 'transaction-propensity', label: 'Transaction Propensity', href: '/dashboard/admin/transaction-propensity', icon: 'Target' },
          { id: 'strategy-insights', label: 'Strategy Insights', href: '/dashboard/admin/strategy-insights', icon: 'Lightbulb' },
          { id: 'direct-mail-performance', label: 'Direct Mail Performance', href: '/dashboard/admin/direct-mail-performance', icon: 'Mail' },
          // Lead Intake, Scrape Diagnostics, Cron Health are PLATFORM-only (the
          // scraping/cron machinery is platform-owned infrastructure, not a
          // tenant concern) — they live in the superadmin tree, not here.
          { id: 'ai-identity', label: 'AI Identity', href: '/dashboard/admin/ai-identity', icon: 'Bot' },
          { id: 'ai-disclosures', label: 'AI Disclosures', href: '/dashboard/admin/compliance/ai-disclosures', icon: 'FileCheck' },
          // Orphan-route sweep: vendor approval queue was unreachable from any nav.
          { id: 'vendor-approvals', label: 'Vendor Approvals', href: '/dashboard/admin/vendor-approvals', icon: 'ShieldCheck' },
        ],
      },
      {
        // Tenant-parity: the admin persona is the OWNER seat for solo and brokerage
        // tenants, yet had zero advertising nav — every marketing page exists and every
        // tier's flag grants access, they were simply unreachable from this sidebar.
        id: 'content',
        label: 'Marketing & Content',
        icon: 'Palette',
        children: [
          { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
          { id: 'content-os', label: 'Content OS', href: '/dashboard/content' },
          { id: 'marketing-review', label: 'Review Queue', href: '/dashboard/marketing/review' },
          { id: 'social-dashboard', label: 'Social Dashboard', href: '/dashboard/social' },
          { id: 'newsletter-templates', label: 'Newsletters', href: '/newsletters' },
          // Nav-parity: the QR manager was agent-only. Same page, scoped by the
          // caller's role — the admin seat sees the whole brokerage's codes.
          { id: 'qr-codes', label: 'QR Codes', href: '/dashboard/agent/qr-codes' },
          { id: 'lead-magnets', label: 'Lead Magnets', href: '/dashboard/marketing/lead-magnets' },
          { id: 'blog', label: 'Blog Posts', href: '/dashboard/marketing/studio?tab=blog' },
          { id: 'podcast', label: 'Podcast Studio', href: '/dashboard/marketing/podcast' },
          { id: 'seo', label: 'SEO / GEO', href: '/dashboard/marketing/seo' },
          { id: 'video-pages', label: 'Video Pages', href: '/dashboard/marketing/video-pages' },
          // ── Orphan-route sweep (lane G) ────────────────────────────────────
          // Four BUILT admin marketing surfaces with no nav entry anywhere. Each
          // page gates on `isAdminOrBroker` (or getAgentContext) and each has a
          // live server action behind it, so this is a wire, not a new feature:
          //   · content-studio        → loadContentStudio + ApproveReelButton
          //   · marketing-approvals   → listPendingMarketingAssetsAction
          //   · marketing-agent-actions → getPendingMarketingActions
          //   · content-intel         → listContentSources (brokerage-scoped)
          // Filed under Marketing & Content because all four are the APPROVAL /
          // SOURCE half of the studio above them; the two CAMPAIGN surfaces went
          // to the Campaigns group instead.
          { id: 'content-studio', label: 'Content Studio', href: '/dashboard/admin/content-studio' },
          { id: 'marketing-approvals', label: 'Asset Approvals', href: '/dashboard/admin/marketing-approvals' },
          { id: 'marketing-agent-actions', label: 'Marketing Agent Actions', href: '/dashboard/admin/marketing-agent-actions' },
          { id: 'content-intel', label: 'Content Intelligence', href: '/dashboard/marketing/content-intel' },
        ],
      },
      {
        id: 'campaigns',
        label: 'Campaigns',
        icon: 'Megaphone',
        children: [
          { id: 'sequences', label: 'Automation Sequences', href: '/dashboard/campaigns/sequences' },
          { id: 'workflow-reports', label: 'Workflow Reports', href: '/dashboard/campaigns/workflow-reports' },
          { id: 'ads', label: 'Ad Campaigns', href: '/dashboard/campaigns/ads' },
          { id: 'direct-mail', label: 'Direct Mail', href: '/dashboard/campaigns/mail' },
          { id: 'repurpose', label: 'Repurpose Content', href: '/dashboard/campaigns/repurpose' },
          { id: 'competitive', label: 'Competitive Intel', href: '/dashboard/campaigns/competitive' },
          { id: 'roi', label: 'Campaign ROI', href: '/dashboard/campaigns/roi' },
          // Orphan-route sweep (lane G): the campaign AUTHORING page
          // (listMarketingCampaignsAction) and the cross-channel APPROVAL feed
          // (loadCampaignCenter) were both unreachable from any nav.
          { id: 'marketing-campaigns', label: 'Marketing Campaigns', href: '/dashboard/admin/marketing-campaigns' },
          { id: 'campaign-center', label: 'Campaign Command Center', href: '/dashboard/admin/campaign-center' },
        ],
      },
      { id: 'analytics', label: 'Analytics', href: '/analytics', icon: 'BarChart3' },
      { id: 'reports', label: 'Reports', href: '/dashboard/reports', icon: 'FileText' },
      { id: 'team-financials', label: 'Team Financials', href: '/dashboard/financials/team', icon: 'DollarSign' },
      { id: 'compliance', label: 'Compliance', href: '/dashboard/compliance', icon: 'Shield' },
      { id: 'education', label: 'Education Library', href: '/dashboard/education', icon: 'GraduationCap' },
      { id: 'brand-compliance', label: 'Brand & Compliance', href: '/dashboard/admin/brand', icon: 'Shield' },
      // Markets are part of the BRAND: a brokerage's target markets decide where
      // the platform-owned scrapers hunt leads FOR that brand — so the tenant's
      // market/territory setup lives here, beside Brand, not in the platform ops group.
      { id: 'brand-markets', label: 'Markets', href: '/dashboard/admin/markets', icon: 'Map' },
      { id: 'tcpa-compliance', label: 'TCPA Compliance', href: '/dashboard/admin/compliance/tcpa', icon: 'Shield' },
      // Orphan-route sweep (lane G): the DSAR queue — the surface a brokerage
      // works its statutory data-subject requests on (listDSARQueueAction, with
      // per-row accept/fulfil/deny verbs and an OVERDUE badge) — had no nav entry
      // at all, which for a privacy obligation with a legal clock on it is the
      // worst place for a page to be invisible. Filed with the compliance items.
      { id: 'privacy-requests', label: 'Privacy Requests (DSAR)', href: '/dashboard/admin/privacy/requests', icon: 'ShieldCheck' },
      // Owner's ruling: "command strip is fine but you should still be able to find it on
      // navigation." Same entry as the broker's (see the Brokerage Settings group there);
      // this sidebar has no settings group — its settings-shaped pages sit at the top
      // level beside the compliance items (cf. 'required-documents' below) — so it is
      // filed with the other compliance entries. Destination /compliance/settings, the one
      // surface every role that may write a phrase can reach.
      { id: 'compliance-settings', label: 'Compliance & Prohibited Words', href: '/compliance/settings', icon: 'ShieldAlert' },
      // Orphan-route sweep: per-state required-document settings were unreachable from any nav.
      { id: 'required-documents', label: 'Required Documents', href: '/dashboard/settings/required-documents', icon: 'FileCheck' },
      // Feature Governance is PLATFORM-owned (enrollment flags aren't tenant-editable) —
      // it lives in the superadmin tree, not the brokerage admin's sidebar. (2026-07 walkthrough)
      { id: 'workflows', label: 'Workflow Monitor', href: '/workflows', icon: 'Workflow' },
      { id: 'video-analytics', label: 'Video Analytics', href: '/dashboard/videos/analytics', icon: 'Video' },
      // Orphan-route sweep (lane G): the brokerage's video TEMPLATE library
      // (getVideoTemplates, admin/broker-gated) sat beside Video Analytics in the
      // tree and beside nothing in the nav.
      { id: 'video-templates', label: 'Video Templates', href: '/dashboard/videos/templates', icon: 'Video' },
      { id: 'sla-monitor', label: 'SLA Monitor', href: '/dashboard/admin/sla-monitor', icon: 'Clock' },
      { id: 'visitor-tracking', label: 'Visitor Tracking', href: '/dashboard/admin/visitor-tracking', icon: 'Eye' },
      { id: 'divider2', divider: true },
      // Tenant-parity fix: Billing pointed at the platform-gated superadmin console
      // ("Forbidden" for every tenant principal). The tenant billing home is /dashboard/admin/billing.
      { id: 'billing', label: 'Billing', href: '/dashboard/admin/billing', icon: 'CreditCard' },
      { id: 'usage-metrics', label: 'Usage Metrics', href: '/dashboard/admin/usage', icon: 'Activity' },
      { id: 'system-intel', label: 'System Intelligence', href: '/dashboard/system', icon: 'Radar' },
      // Tenant-parity fix: System Health + Audit Trail pointed at platform-gated superadmin
      // consoles (dead "Forbidden" links for tenant admins). System Intelligence
      // (/dashboard/system, admin/broker-gated) already covers system health above;
      // the tenant audit surface is /compliance/audits.
      { id: 'logs', label: 'Audit Trail', href: '/compliance/audits', icon: 'Eye' },
      { id: 'ai-audit', label: 'AI Audit', href: '/dashboard/admin/ai-audit', icon: 'Sparkles' },
      { id: 'error-handler', label: 'Error Handler', href: '/dashboard/admin/error-handler', icon: 'AlertTriangle' },
      // "What's New & Status" is a PLATFORM release/status surface — held out of the tenant
      // admin nav until the OS launches; it lives in the superadmin tree. (2026-07 walkthrough)
      { id: 'settings', label: 'Settings', href: '/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'AlertTriangle', badgeKey: 'pending_approvals' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/admin', icon: 'LayoutGrid' },
      { id: 'onboarding', label: 'Onboarding', href: '/dashboard/admin/onboarding', icon: 'UserPlus' },
      { id: 'system', label: 'System', href: '/dashboard/system', icon: 'Activity' },
      { id: 'settings', label: 'Settings', href: '/settings', icon: 'Settings' },
    ],
    commandPaletteItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing' },
      { id: 'view-logs', label: 'View Audit Trail', href: '/compliance/audits' },
      { id: 'system-status', label: 'System Health', href: '/dashboard/system' },
      { id: 'deal-health', label: 'Deal Health', href: '/dashboard/brokerage/deal-health' },
      { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality' },
      { id: 'workflows', label: 'Workflow Monitor', href: '/workflows' },
      { id: 'onboarding', label: 'Agent Onboarding', href: '/dashboard/admin/onboarding' },
    ],
  },

  vendor: {
    sidebarItems: [
      { id: 'dashboard', label: 'Dashboard', href: '/vendor/dashboard', icon: 'LayoutGrid' },
      { id: 'jobs', label: 'Jobs', href: '/vendor/jobs', icon: 'Briefcase', badgeKey: 'vendor_pending_jobs' },
      { id: 'portfolio', label: 'Portfolio', href: '/vendor/portfolio', icon: 'Image' },
      { id: 'earnings', label: 'Earnings', href: '/vendor/earnings', icon: 'DollarSign' },
      { id: 'documents', label: 'Documents', href: '/vendor/documents', icon: 'FolderOpen' },
      // Round 35 missed-loop sweep: vendor invoicing (round 34) was reachable only
      // from a dashboard link — first-class nav entry for the money surface.
      { id: 'invoices', label: 'Invoices', href: '/vendor/invoices', icon: 'Receipt' },
      // Orphan-route sweep: the vendor connection center was unreachable from any nav.
      { id: 'connections', label: 'Connections', href: '/vendor/connections', icon: 'Plug' },
      // DIRECTION CORRECTED (m497). This comment used to read "the vendor's OWN plan catalogue
      // (vendor_plans) — what brokerages subscribe to", which had the money running backwards.
      // A vendor package is a BROKERAGE charging a VENDOR for marketplace access and placement:
      // money flows VENDOR → BROKERAGE. So this page is the PAYER's read-only view of the
      // packages a brokerage offers and what this vendor is enrolled in — the catalogue is
      // authored on the brokerage side (/dashboard/vendors). Still distinct from /vendor/billing,
      // which is the platform tier the vendor pays US; the difference between the two is the
      // PAYEE, not the direction. Label says Packages so the surface does not re-teach the
      // inverted model. See lib/vendors/vendor-money-directions.ts.
      { id: 'plans', label: 'Packages', href: '/vendor/plans', icon: 'Layers' },
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'settings', label: 'Settings', href: '/vendor/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'notifications', label: 'Notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'jobs', label: 'Jobs', href: '/vendor/jobs', icon: 'Briefcase' },
      { id: 'earnings', label: 'Earnings', href: '/vendor/earnings', icon: 'DollarSign' },
      { id: 'portfolio', label: 'Portfolio', href: '/vendor/portfolio', icon: 'Image' },
      { id: 'profile', label: 'Profile', href: '/vendor/settings', icon: 'User' },
    ],
    commandPaletteItems: [
      { id: 'accept-job', label: 'Accept Job', href: '/vendor/jobs' },
      { id: 'upload-photos', label: 'Upload Photos', href: '/vendor/portfolio/upload' },
    ],
  },

  contact: {
    // Contact users live in /portal/[contactId] (the app shell bypasses /portal and the portal draws
    // its own tabs). These are the FALLBACK links a contact sees on a shared page (e.g. /notifications).
    // Wave 146 (lane 146H, ruling 16 — "no dead controls or misleading statuses"): four entries labelled
    // Overview / My Transaction / Documents / Messages all pointed at '/portal', which resolves the
    // contact and lands on the portal OVERVIEW — three of the four labels promised a page they never
    // opened. ONE honest entry until /portal forwards a tab (Outside-lane → 146C, app/portal/page.tsx).
    sidebarItems: [
      { id: 'my-portal', label: 'My Portal', href: '/portal', icon: 'Home' },
    ],
    topNavItems: [
      { id: 'notifications', label: 'Notifications', icon: 'Bell' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'my-portal', label: 'My Portal', href: '/portal', icon: 'Home' },
    ],
    commandPaletteItems: [
      { id: 'my-portal', label: 'Open my portal', href: '/portal' },
    ],
  },

  compliance_officer: {
    sidebarItems: [
      { id: 'dashboard', label: 'Compliance Command', href: '/dashboard/compliance', icon: 'LayoutGrid' },
      { id: 'violations', label: 'Violations', href: '/compliance/violations', icon: 'AlertTriangle', badgeKey: 'compliance_violations' },
      { id: 'audits', label: 'Audit Logs', href: '/compliance/audits', icon: 'Eye' },
      { id: 'policies', label: 'Policies', href: '/compliance/policies', icon: 'FileText' },
      { id: 'reports', label: 'Reports', href: '/compliance/reports', icon: 'BarChart3' },
      { id: 'compliance-queue', label: 'Compliance Queue', href: '/dashboard/compliance/queue', icon: 'ListChecks' },
      { id: 'comm-intel', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence', icon: 'Brain' },
      { id: 'approvals', label: 'Approvals Queue', href: '/approvals', icon: 'CheckSquare' },
      { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality', icon: 'Sparkles' },
      // Tenant-parity fix: "Platform Audit Trail" pointed at the superadmin-gated console —
      // a dead "Forbidden" link for tenant compliance officers. AI Audit is their tenant-scoped
      // audit surface (page allows compliance_officer); /compliance/audits covers the rest above.
      { id: 'ai-audit', label: 'AI Audit', href: '/dashboard/admin/ai-audit', icon: 'Database' },
      // OWNER RULING: "compliance officer needs to see transactions and marketing…
      // the compliance manager is the one that deals with marketing." Both were
      // missing entirely — the officer could audit a deal's paperwork without ever
      // being able to open the deal, and Review Queue, which IS their approval
      // surface for brand and fair-housing review, was unreachable.
      ...TRANSACTION_ITEMS,
      MARKETING_GROUP,
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'settings', label: 'Settings', href: '/compliance/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'AlertTriangle', badgeKey: 'compliance_violations' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/compliance', icon: 'LayoutGrid' },
      { id: 'violations', label: 'Violations', href: '/compliance/violations', icon: 'AlertTriangle' },
      { id: 'audits', label: 'Audits', href: '/compliance/audits', icon: 'Eye' },
      { id: 'reports', label: 'Reports', href: '/compliance/reports', icon: 'BarChart3' },
      { id: 'more', label: 'More', href: '/dashboard/compliance', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'flag-violation', label: 'Flag Violation', href: '/compliance/violations/new' },
      { id: 'generate-report', label: 'Generate Report', href: '/compliance/reports/new' },
      { id: 'comm-intel', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence' },
    ],
  },

  tc: {
    sidebarItems: [
      { id: 'dashboard', label: 'Coordinator Command', href: '/dashboard/coordinator', icon: 'LayoutGrid' },
      { id: 'deals', label: 'Active Deals', href: '/transaction/deals', icon: 'Handshake', badgeKey: 'active_deals' },
      { id: 'checklists', label: 'Checklists', href: '/transaction/checklists', icon: 'CheckSquare' },
      { id: 'documents', label: 'Documents', href: '/transaction/documents', icon: 'Folder' },
      { id: 'vendors', label: 'Vendor Coordination', href: '/transaction/vendors', icon: 'Users' },
      // OWNER RULING: "a tc needs to see compliance and marketing". Neither was
      // reachable. A coordinator whose whole job is clearing what blocks a file
      // could not see the compliance queue that holds the blocks, and could not
      // see the listing marketing they are coordinating.
      // Narrower than the officer's own compliance sidebar on purpose — see
      // COMPLIANCE_ITEMS_FOR_COORDINATION.
      ...COMPLIANCE_ITEMS_FOR_COORDINATION,
      MARKETING_GROUP,
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'settings', label: 'Settings', href: '/transaction/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/coordinator', icon: 'LayoutGrid' },
      { id: 'deals', label: 'Deals', href: '/transaction/deals', icon: 'Handshake' },
      { id: 'checklists', label: 'Checklists', href: '/transaction/checklists', icon: 'CheckSquare' },
      { id: 'vendors', label: 'Vendors', href: '/transaction/vendors', icon: 'Users' },
      { id: 'more', label: 'More', href: '/dashboard/coordinator', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'new-deal', label: 'New Deal', href: '/transaction/deals/new' },
      { id: 'contact-vendor', label: 'Contact Vendor', href: '/transaction/vendors/contact' },
    ],
  },

  lender: {
    sidebarItems: [
      { id: 'dashboard', label: 'Lender Dashboard', href: '/lender/dashboard', icon: 'LayoutGrid' },
      { id: 'pipeline', label: 'Loan Pipeline', href: '/lender/pipeline', icon: 'TrendingUp', badgeKey: 'lender_pipeline_count' },
      // Orphan-route sweep: the assigned-transaction milestone board was unreachable from any nav.
      { id: 'transactions', label: 'Assigned Transactions', href: '/lender/transactions', icon: 'Handshake' },
      { id: 'approvals', label: 'Approvals', href: '/lender/approvals', icon: 'CheckCircle' },
      { id: 'underwriting', label: 'Underwriting', href: '/lender/underwriting', icon: 'FileCheck' },
      { id: 'documents', label: 'Documents', href: '/lender/documents', icon: 'Folder' },
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'settings', label: 'Settings', href: '/lender/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/lender/dashboard', icon: 'LayoutGrid' },
      { id: 'pipeline', label: 'Pipeline', href: '/lender/pipeline', icon: 'TrendingUp' },
      { id: 'approvals', label: 'Approvals', href: '/lender/approvals', icon: 'CheckCircle' },
      { id: 'underwriting', label: 'UW', href: '/lender/underwriting', icon: 'FileCheck' },
      { id: 'more', label: 'More', href: '/lender/menu', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'approve-loan', label: 'Approve Loan', href: '/lender/approvals' },
      { id: 'send-to-uw', label: 'Send to UW', href: '/lender/underwriting' },
    ],
  },

  title_agent: {
    sidebarItems: [
      { id: 'dashboard', label: 'Title Dashboard', href: '/title/dashboard', icon: 'LayoutGrid' },
      { id: 'orders', label: 'Title Orders', href: '/title/orders', icon: 'Package', badgeKey: 'title_files_need_action' },
      { id: 'status', label: 'Order Status', href: '/title/status', icon: 'Clock' },
      { id: 'documents', label: 'Title Documents', href: '/title/documents', icon: 'FileText' },
      { id: 'closing', label: 'Closing Schedule', href: '/title/closing', icon: 'Calendar' },
      // Notification-rail parity: every tenant user type gets the /notifications home.
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'settings', label: 'Settings', href: '/title/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/title/dashboard', icon: 'LayoutGrid' },
      { id: 'orders', label: 'Orders', href: '/title/orders', icon: 'Package' },
      { id: 'status', label: 'Status', href: '/title/status', icon: 'Clock' },
      { id: 'closing', label: 'Closing', href: '/title/closing', icon: 'Calendar' },
      { id: 'more', label: 'More', href: '/title/menu', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'new-order', label: 'New Title Order', href: '/title/orders/new' },
      { id: 'schedule-closing', label: 'Schedule Closing', href: '/title/closing/new' },
    ],
  },

  // superadmin — same full access as admin + platform management
  superadmin: {
    sidebarItems: [
      // Wave 158 (lane 158K, one menu entry per destination): 'platform-overview' ("Platform Overview", the same
      // /dashboard/superadmin/platform href) MERGED here — the label now carries both names. Survivor: this item.
      { id: 'platform-home', label: 'Platform home', href: '/dashboard/superadmin/home', icon: 'LayoutGrid' }, { id: 'platform', label: 'Platform Admin & Overview', href: '/dashboard/superadmin/platform', icon: 'ShieldAlert' }, FRAUD_NETWORK_ITEM, // FQ7: 'platform-home' is every staff role's landing (each role sees the tools its capabilities open) — see PLATFORM_NAV_CAPABILITY
      // Wave 150 (lane 150DAC — 150AC "one command center for platform / office / team / solo"): the command center
      // already serves platform staff platform-wide (isPlatformSuperadminIdentity → loadCommandCenter({ platform })),
      // but the platform menu never linked it — the platform tier's door was unreachable. Same href every other
      // principal tier uses; nothing new built.
      { id: 'command-center', label: 'AI Command Center', href: '/dashboard/admin/command-center', icon: 'Bot' },
      // Cross-tenant user management lives in the god console's per-brokerage panels. Wave 158 (lane 158K): the
      // separate 'users' item ("Users by Brokerage", the SAME href) MERGED here — survivor: this item, label names both.
      { id: 'brokerages', label: 'Brokerages & Users', href: '/dashboard/superadmin/brokerages', icon: 'Building2' }, { id: 'support-console', label: 'Platform support', href: '/dashboard/support', icon: 'LifeBuoy' }, { id: 'platform-support-tickets', label: 'Support tickets — every tenant', href: '/dashboard/superadmin/support', icon: 'Ticket' }, { id: 'tenant-calls', label: 'Tenant call logs', href: '/dashboard/superadmin/tenant-calls', icon: 'PhoneCall' }, { id: 'platform-audit-trail', label: 'Audit trail', href: '/dashboard/superadmin/audit-trail', icon: 'ScrollText' }, // FQ7: the support desk's own pages, each gated by its page (support / support / support / staff)
      { id: 'divider1', divider: true },
      // Wave 158 (lane 158K): the sidebar's 'system-health' item ("System Health", the SAME href, lower in this list)
      // MERGED here — survivor: this item. The mobile bar and command palette keep their System Health entries.
      { id: 'observability', label: 'Observability & System Health', href: '/dashboard/superadmin/observability', icon: 'Radar' },
      { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality', icon: 'Sparkles' },
      { id: 'patterns', label: 'Behavioral Patterns', href: '/dashboard/patterns', icon: 'Activity' },
      { id: 'stale', label: 'Stale Queue', href: '/dashboard/stale', icon: 'AlertCircle' },
      { id: 'coordination', label: 'AI Coordination', href: '/dashboard/coordination', icon: 'Network' },
      { id: 'divider2', divider: true },
      // One name for one page (wave 159 round QZ, lane SD): the nav and the header said "Billing Administration" over an H1 reading
      // "Subscriptions — every tenant" (the platform home's tile already said "Subscriptions").
      { id: 'billing', label: 'Subscriptions', href: '/dashboard/superadmin/subscriptions', icon: 'CreditCard' },
      // Orphan-route sweep (lane G): the subscription-CONTRACT console — where
      // platform staff author the agreement a tenant signs to activate their
      // subscription (m481; listSubscriptionContractTemplatesAction +
      // listTenantContractSignaturesAction, read-gated on the 'billing'
      // capability) — had no nav entry. It belongs beside Subscriptions (billing):
      // same capability, and a tenant cannot activate until it is used.
      { id: 'subscription-contracts', label: 'Subscription Contracts', href: '/dashboard/superadmin/contracts', icon: 'FileSignature' },
      // Orphan-route sweep (lane G): the Deal Room — the presenter's runbook for
      // the flagship sales demo on the sanctioned demo tenant, gated by the
      // superadmin layout plus the 'tenants' capability on both its mutations.
      { id: 'demo-room', label: 'Demo Deal Room', href: '/dashboard/superadmin/demo-room', icon: 'Presentation' },
      { id: 'usage-metrics', label: 'Usage Metrics', href: '/dashboard/admin/usage', icon: 'Activity' },
      { id: 'assignment-rules', label: 'Assignment Rules', href: '/dashboard/admin/assignment-rules', icon: 'GitBranch' },
      { id: 'feature-governance', label: 'Feature Governance', href: '/dashboard/admin/feature-governance', icon: 'Shield' },
      { id: 'workflows', label: 'Workflow Monitor', href: '/workflows', icon: 'Workflow' },
      { id: 'divider3', divider: true },
      // Platform-owned scraping/cron infrastructure — moved off the tenant admin
      // tree; these are the platform's machinery, not a brokerage's concern.
      { id: 'lead-intake', label: 'Lead Intake', href: '/dashboard/admin/lead-intake', icon: 'Inbox' },
      { id: 'scrape-diagnostics', label: 'Scrape Diagnostics', href: '/dashboard/admin/scrape-diagnostics', icon: 'Radar' },
      { id: 'cron-health', label: 'Cron Health', href: '/dashboard/admin/cron-health', icon: 'HeartPulse' },
      { id: 'ai-audit', label: 'AI Audit', href: '/dashboard/admin/ai-audit', icon: 'Eye' },
      // Platform release/status surface — relocated out of the tenant admin nav (kept reachable here).
      { id: 'whats-new', label: "What's New & Status", href: '/dashboard/whats-new', icon: 'Megaphone' },
      { id: 'system-providers', label: 'API Providers', href: '/dashboard/admin/system/providers', icon: 'Server' },
      { id: 'integrations', label: 'Integrations', href: '/dashboard/superadmin/connectors', icon: 'Plug' },
      { id: 'settings', label: 'Settings', href: '/admin/settings', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'Bell' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'platform', label: 'Platform', href: '/dashboard/superadmin/platform', icon: 'ShieldAlert' },
      { id: 'brokerages', label: 'Brokerages', href: '/dashboard/superadmin/brokerages', icon: 'Building2' },
      { id: 'system-health', label: 'System', href: '/dashboard/superadmin/observability', icon: 'Activity' },
      { id: 'settings', label: 'Settings', href: '/admin/settings', icon: 'Settings' },
      { id: 'more', label: 'More', href: '/dashboard/admin', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'observability', label: 'Observability Dashboard', href: '/dashboard/superadmin/observability' },
      { id: 'manage-brokerages', label: 'Manage Brokerages', href: '/dashboard/superadmin/brokerages' },
      { id: 'system-health', label: 'View System Health', href: '/dashboard/superadmin/observability' },
      { id: 'ai-quality', label: 'AI Quality', href: '/dashboard/ai-quality' },
      { id: 'patterns', label: 'Behavioral Patterns', href: '/dashboard/patterns' },
    ],
  },

  // team_lead — agent capabilities + team management overlay
  team_lead: {
    sidebarItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing', icon: 'Sparkles' },
      { id: 'dashboard', label: 'Team Dashboard', href: '/dashboard/agent', icon: 'LayoutGrid' },
      { id: 'crm', label: 'CRM', href: '/crm', icon: 'Users' },
      { id: 'portal-clients', label: 'Portal Clients', href: '/crm/portal-clients', icon: 'DoorOpen' },
      // ACCESS POLICY (owner): LEADS = BROKERAGE + PLATFORM ONLY — the '/leads'
      // entry was removed from the team_lead block; team leads oversee their
      // team's CONTACTS, the lead desk is broker/admin + platform staff only.
      { id: 'transactions', label: 'Transactions', href: '/dashboard/transactions', icon: 'FileText' },
      { id: 'agent-roster', label: 'My Team', href: '/dashboard/team', icon: 'UserCheck' },
      // WAVE 159 round QZ (lane QE, QZ20). Owner: team leads "should have access to ... academy/education, support and any other
      // areas that their team/agents work so they can step in". The coaching page shows a lead their team's coaching; the Academy
      // and Help & Support are where their agents learn and ask; the approvals queue is where a lead decides their team's articles.
      // All four pages already admitted a team lead; none was in this sidebar, so a lead reached them only by typing the address.
      { id: 'coaching', label: 'Training & Coaching', href: '/dashboard/coaching', icon: 'Award' },
      { id: 'academy', label: 'Academy', href: '/academy', icon: 'BookOpen' },
      { id: 'learning-module-approvals', label: 'Learning Module Approvals', href: '/dashboard/admin/learning-modules/approvals', icon: 'CheckSquare' },
      { id: 'help-support', label: 'Help & Support', href: '/dashboard/help', icon: 'LifeBuoy' },
      // Orphan-route sweep (lane G): the TEAM-scope AI Identity Studio was
      // reachable from nothing. It is not a duplicate of the admin block's
      // 'ai-identity' (/dashboard/admin/ai-identity): that one edits the
      // BROKERAGE profile, this one edits the team's override of it (scope="team",
      // scopeId=teams.team_id, with the brokerage profile shown as the parent).
      // Its gate demands a team_id, so this sidebar is the only one it belongs in.
      { id: 'team-ai-identity', label: 'Team AI Identity', href: '/dashboard/team/ai-identity', icon: 'Bot' },
      // Calendar OS — working-day surface (see the agent block's entry for the
      // orphan history). Team leads produce as agents; same self-gating page.
      { id: 'calendar', label: 'Calendar', href: '/dashboard/calendar', icon: 'Calendar' },
      { id: 'team-heatmap', label: 'Team Heatmap', href: '/dashboard/team-heatmap', icon: 'Map' },
      { id: 'leaderboard', label: 'Leaderboard', href: '/dashboard/motivation', icon: 'Award' },
      { id: 'approvals', label: 'Approvals', href: '/approvals', icon: 'CheckSquare' },
      // Tenant-parity: a team-tier principal (team lead) owns the subscription's
      // operations — Command Center + Monthly Intelligence Report are their surfaces
      // too (both pages already admit team leads via isTenancyPrincipal).
      { id: 'command-center', label: 'AI Command Center', href: '/dashboard/admin/command-center', icon: 'Bot' },
      { id: 'intelligence-report', label: 'Monthly Intelligence Report', href: '/dashboard/intelligence-report', icon: 'Sparkles' },
      { id: 'notifications', label: 'Notifications', href: '/notifications', icon: 'Bell', badgeKey: 'unread_notifications' }, FRAUD_NETWORK_ITEM,
      { id: 'market-insights', label: 'Market Insights', href: '/dashboard/market-insights', icon: 'TrendingUp' },
      { id: 'divider1', divider: true },
      {
        id: 'video-tools',
        label: 'Video Tools',
        icon: 'Video',
        children: [
          { id: 'create-video', label: 'Create Video', href: '/dashboard/videos/create' },
          { id: 'twin-studio', label: 'Twin Studio', href: '/dashboard/settings/twin-studio' },
          { id: 'my-videos', label: 'My Videos', href: '/dashboard/videos/library' },
          { id: 'education', label: 'Education', href: '/dashboard/videos/education' },
        ],
      },
      {
        id: 'content',
        label: 'Content Studio',
        icon: 'Palette',
        children: [
          { id: 'marketing-studio', label: 'Marketing Studio', href: '/dashboard/marketing/studio' },
          { id: 'content-os', label: 'Content OS', href: '/dashboard/content' },
          // Nav-parity: these marketing pages exist and are open to the team tier,
          // but were unreachable from the team_lead sidebar.
          { id: 'marketing-review', label: 'Review Queue', href: '/dashboard/marketing/review' },
          { id: 'social-dashboard', label: 'Social Dashboard', href: '/dashboard/social' },
          // Nav-parity: the QR manager was agent-only. The same page narrows a
          // team lead to their OWN team's codes (#191 — teams see only their own
          // board), so this is the team's QR board, not the brokerage's.
          { id: 'qr-codes', label: 'QR Codes', href: '/dashboard/agent/qr-codes' },
          { id: 'newsletters', label: 'Newsletters', href: '/newsletters/templates' },
          { id: 'blog', label: 'Blog Posts', href: '/dashboard/marketing/studio?tab=blog' },
          { id: 'podcast', label: 'Podcast Studio', href: '/dashboard/marketing/podcast' },
          { id: 'seo', label: 'SEO / GEO', href: '/dashboard/marketing/seo' },
          { id: 'video-pages', label: 'Video Pages', href: '/dashboard/marketing/video-pages' },
        ],
      },
      {
        id: 'campaigns',
        label: 'Campaigns',
        icon: 'Megaphone',
        children: [
          { id: 'ads', label: 'Ad Campaigns', href: '/dashboard/campaigns/ads' },
          { id: 'direct-mail', label: 'Direct Mail', href: '/dashboard/campaigns/mail' },
          { id: 'repurpose', label: 'Repurpose Content', href: '/dashboard/campaigns/repurpose' },
          { id: 'roi', label: 'Campaign ROI', href: '/dashboard/campaigns/roi' },
        ],
      },
      {
        id: 'communications',
        label: 'Communications',
        icon: 'MessageCircle',
        children: [
          { id: 'outreach', label: 'AI Outreach', href: '/dashboard/communications/outreach' },
          { id: 'sequences', label: 'Automation Sequences', href: '/dashboard/campaigns/sequences' },
          { id: 'intelligence', label: 'Comm Intelligence', href: '/dashboard/communications/intelligence' },
          { id: 'voice-command', label: 'Voice Assistant', href: '/dashboard/voice' },
        ],
      },
      {
        id: 'financials',
        label: 'Financials',
        icon: 'DollarSign',
        children: [
          { id: 'my-financials', label: 'My Financials', href: '/dashboard/financials/agent' },
          { id: 'team-financials', label: 'Team Financials', href: '/dashboard/financials/team' },
        ],
      },
      { id: 'compliance', label: 'Compliance', href: '/dashboard/compliance', icon: 'Shield' },
      { id: 'reports', label: 'Reports', href: '/dashboard/reports', icon: 'BarChart3' },
      {
        id: 'sphere',
        label: 'Sphere of Influence',
        icon: 'Users',
        href: '/lifetime-customers',
        children: [
          { id: 'sphere-all', label: 'All Sphere Contacts', href: '/lifetime-customers' },
          { id: 'sphere-resonance', label: 'Resonance — Life Events', href: '/dashboard/sphere' },
          { id: 'sphere-wealth', label: 'Wealth Opportunities', href: '/dashboard/wealth' },
          { id: 'sphere-referrals', label: 'Referrals', href: '/referrals' },
          { id: 'sphere-reviews', label: 'Reviews & Reputation', href: '/lifetime-customers?tab=reviews' },
          { id: 'sphere-gifting', label: 'Gifting & Milestones', href: '/lifetime-customers?tab=gifting' },
          // Orphan-route sweep: the Gift Studio command center had no inbound nav link.
          { id: 'sphere-gift-studio', label: 'Gift Studio', href: '/dashboard/gifts' },
        ],
      },
      { id: 'settings', label: 'Settings', href: '/dashboard/settings/general', icon: 'Settings' },
    ],
    topNavItems: [
      { id: 'alerts', label: 'Alerts', icon: 'Bell', badgeKey: 'unread_notifications' },
      { id: 'profile', label: 'Profile', icon: 'User' },
    ],
    mobileBottomNav: [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard/agent', icon: 'LayoutGrid' },
      { id: 'crm', label: 'CRM', href: '/crm', icon: 'Users' },
      { id: 'transactions', label: 'Deals', href: '/dashboard/transactions', icon: 'FileText' },
      { id: 'team', label: 'Team', href: '/dashboard/team', icon: 'UserCheck' },
      { id: 'more', label: 'More', href: '/dashboard', icon: 'Menu' },
    ],
    commandPaletteItems: [
      { id: 'briefing', label: 'AI Briefing', href: '/dashboard/briefing' },
      { id: 'view-team', label: 'View Team', href: '/dashboard/team' },
      { id: 'team-heatmap', label: 'Team Heatmap', href: '/dashboard/team-heatmap' },
      { id: 'new-contact', label: 'New Contact', href: '/crm/contacts/new' },
      { id: 'video-studio', label: 'Create AI Video', href: '/dashboard/videos/create' },
    ],
  },
}

/**
 * STAFF roles, in the order their navigation is merged.
 *
 * THIS ORDER IS THE POINT. A user's roles arrive from user_role_assignments with
 * NO ordering — the table is UNIQUE on (user_id, role), so the rows come back in
 * whatever order the planner produced. The old resolver took `roles[0]` from that
 * unordered set, which meant the sidebar a multi-role user saw could differ
 * between two logins. Merging in a FIXED precedence removes the arbitrariness:
 * the same role set always produces the same navigation.
 *
 * Widest-governing first, so when two roles both define an item the more
 * responsible role's label/href wins the dedupe.
 */
const STAFF_NAV_PRECEDENCE: readonly UserRole[] = [
  'broker', 'admin', 'team_lead', 'compliance_officer', 'tc', 'isa', 'agent',
] as unknown as readonly UserRole[]

/**
 * EXTERNAL personas. These are people the brokerage works WITH, not staff of it,
 * and their navigation is a portal rather than a workspace.
 *
 * They are deliberately NOT merged into a staff union. Measured on the live
 * database, one account holds BOTH `contact` and `team_lead` — a client who is
 * also a team lead. Merging those would put the staff workspace and the client
 * portal in one sidebar, which is not "one person wearing several business
 * hats"; it is two different relationships to the brokerage in one nav. If a
 * user holds ANY staff role, staff navigation is what they get.
 */
const EXTERNAL_NAV_ROLES: ReadonlySet<string> = new Set([
  'contact', 'vendor', 'lender', 'title_agent',
])

/**
 * The single role to name when a surface genuinely needs ONE (a page-context
 * label, an analytics tag). Resolved by the SAME fixed precedence the navigation
 * merge uses, so "which role am I acting as" and "what can I see" never disagree.
 *
 * Callers must not hand-roll `roles[0]` for this — that is the arbitrary pick
 * this module exists to remove.
 */
export function resolvePrimaryRole(roles: string[] | undefined | null): string {
  const held = new Set(roles ?? [])
  const staff = STAFF_NAV_PRECEDENCE.find((r) => held.has(r as string))
  if (staff) return staff as string
  for (const r of held) if (NAVIGATION_BY_ROLE[r as UserRole]) return r
  return 'contact'
}

/** Merge nav item lists, first occurrence wins. Keyed on id, falling back to
 *  href so two roles listing the same destination under different ids collapse. */
function mergeNavItems(lists: NavItem[][]): NavItem[] {
  const seen = new Set<string>()
  const out: NavItem[] = []
  for (const list of lists) {
    for (const item of list ?? []) {
      const key = item.id || item.href
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
  }
  return out
}

/**
 * The navigation for everything this person is.
 *
 * OWNER'S RULING, which this implements: a solo tenant has two seats — the
 * producing agent, and a second user who carries everything else the business
 * needs (transactions, compliance, support, admin, marketing). Business roles
 * are ASSIGNED to a user, so ONE USER HOLDING SEVERAL ROLES IS THE DESIGNED
 * CASE. The signature already accepted an array; it then read `roles[0]` and
 * threw the rest away, so that second user only ever saw one role's surfaces —
 * the exact capability the seat model exists to provide was unreachable.
 *
 * Unknown role strings are ignored rather than defaulting, so a typo cannot
 * silently widen somebody. A user with no recognised role still lands on the
 * contact portal, as before.
 */
export function getNavigationForRole(role: string | string[]): NavigationConfig {
  const held = new Set(Array.isArray(role) ? role : [role])

  const staff = STAFF_NAV_PRECEDENCE.filter((r) => held.has(r as string))
  if (staff.length > 0) {
    const configs = staff.map((r) => NAVIGATION_BY_ROLE[r]).filter(Boolean)
    if (configs.length === 1) return configs[0]
    return {
      sidebarItems:        mergeNavItems(configs.map((c) => c.sidebarItems)),
      topNavItems:         mergeNavItems(configs.map((c) => c.topNavItems)),
      mobileBottomNav:     mergeNavItems(configs.map((c) => c.mobileBottomNav)),
      commandPaletteItems: mergeNavItems(configs.map((c) => c.commandPaletteItems)),
    }
  }

  // No staff role: a single external persona, unmerged.
  for (const r of held) {
    if (EXTERNAL_NAV_ROLES.has(r) && NAVIGATION_BY_ROLE[r as UserRole]) {
      return NAVIGATION_BY_ROLE[r as UserRole]
    }
  }
  // superadmin and any other non-staff, non-external role still resolve directly.
  for (const r of held) {
    if (NAVIGATION_BY_ROLE[r as UserRole]) return NAVIGATION_BY_ROLE[r as UserRole]
  }
  return NAVIGATION_BY_ROLE.contact
}

// ─── OFFICE SCOPE (wave 158, lane 158K) ───────────────────────────────────────
//
// OWNER, 2026-12-03, verbatim: "owners should be tenant wide and brokers should be per location."
//
// `broker_owner`, `broker` and `broker_admin` all canonicalise to the ONE nav role `broker` (lib/security/types.ts), so
// the role alone cannot tell the tenant owner from an office broker. The difference is the RECORDED scope — the C34
// hierarchy (lib/kernel/resolve-user-office.ts resolveViewerHierarchy, lane 158A's resolver), read server-side from the
// session by /api/dashboard/badge-counts and handed to the shell as `nav_scope`. This is not a second navigation: it is
// a filter over the one definition above.
//
// An item a seat cannot use is ABSENT, not dead: Office Locations lists and edits every office, and its own gate
// (app/actions/admin/locations.ts requireAdmin) refuses anyone without the all-office view — so it is shown only when the
// recorded scope is `tenant`. Unknown scope (still loading, unreadable, or the route failed) hides it: fail closed.
// When a roster admin is narrowed, the shell SAYS so and names where the brokerage owner grants all-office access —
// "nobody granted it" must never read as "there is nothing here".

/** Items that need the all-office (tenant) view: their page refuses everyone else. Read only by the filter below. */
const TENANT_WIDE_NAV_ITEM_IDS: ReadonlySet<string> = new Set(['locations'])

export type NavScopeKind = 'tenant' | 'offices' | 'teams' | 'own' | 'unknown' | 'platform' // 'platform': the SESSION's users.platform_role names a staff role (badge route) — see platformScopedNavigation
export interface NavScope {
  kind: NavScopeKind
  /** True when a roster admin sees less than the whole tenant (or the scope could not be confirmed). */
  narrowed: boolean
  /** How many offices the recorded scope names (never their names — the shell shows counts only). */
  officeCount?: number
  /** True when the scope is unknown for a reason the reader cannot act on (the route failed) — hide, but say nothing. */
  silent?: boolean; /** kind 'platform' only: the resolved staff role, whether the person also holds a seat in a tenant, and that seat's own scope. */ platformRole?: PlatformStaffRole | null; tenantSeat?: boolean; tenant?: NavScope | null
}

/** Where the brokerage owner grants office and all-office access (Settings → Offices, lane 150C). */
export const OFFICE_ACCESS_HREF = '/dashboard/settings/offices'

/** PURE — the scope the shell applies, from the hierarchy the server resolved. Null = not a tenant roster admin. */
export function navScopeFromHierarchy(
  h: { ok: true; scope: { kind: 'tenant' | 'offices' | 'teams' | 'own'; locationIds: string[] } } | { ok: false } | null,
): NavScope | null {
  if (!h) return null
  if (!h.ok) return { kind: 'unknown', narrowed: true }
  return { kind: h.scope.kind, narrowed: h.scope.kind !== 'tenant', officeCount: h.scope.locationIds.length }
}

/** PURE — the plain sentence a narrowed roster admin reads above their work: what they see, ONE reason, and who can widen it.
 *  Null when there is nothing to say. Plain words (wave 159 round QZ pass 9, lane WS — the review, office broker: "recorded
 *  access" and "tenant owner" are the hierarchy's words, and the "own" sentence gave two reasons): "your access", "the brokerage
 *  owner" — the same words the Command Center's lens uses (exceptions-first-panel.tsx, lane WF). */
function navScopeNotice(scope: NavScope | null | undefined): string | null {
  if (!scope || !scope.narrowed || scope.silent) return null
  const widen = (what: string) => `The brokerage owner can give you ${what} in Settings → Offices.`
  switch (scope.kind) {
    case 'offices': {
      const n = scope.officeCount ?? 0
      return `You are seeing ${n === 1 ? 'one office' : pluralize(n, 'office')} — the ${pluralNoun(n, 'office')} your access covers, not the whole brokerage. ${widen('all-office access')}`
    }
    case 'teams':
      return `You are seeing your team's work only — your access covers your team, not an office. ${widen('office access')}`
    case 'own':
      return `You are seeing your own work only — your access does not cover an office yet. ${widen('office access')}`
    case 'unknown':
      return 'Your access could not be confirmed just now, so items that cover every office are hidden. Reload the page; if this stays, ask the brokerage owner to check Settings → Offices.'
    default:
      return null
  }
}

function withoutTenantWide(items: NavItem[]): NavItem[] {
  const out: NavItem[] = []
  for (const item of items) {
    if (item.id && TENANT_WIDE_NAV_ITEM_IDS.has(item.id)) continue
    if (item.children) {
      const children = withoutTenantWide(item.children)
      if (children.length === 0 && !item.href) continue
      out.push({ ...item, children })
    } else out.push(item)
  }
  return out
}

/** PURE — the one navigation, narrowed to the recorded scope. Only `tenant` keeps the all-office items. */
export function scopeNavigation(nav: NavigationConfig, scope: NavScope | null | undefined): { navigation: NavigationConfig; notice: string | null } {
  if (scope?.kind === 'platform') return platformScopedNavigation(nav, scope); const notice = navScopeNotice(scope)
  if (scope?.kind === 'tenant') return { navigation: nav, notice }
  return {
    navigation: {
      sidebarItems: withoutTenantWide(nav.sidebarItems),
      topNavItems: withoutTenantWide(nav.topNavItems),
      mobileBottomNav: withoutTenantWide(nav.mobileBottomNav),
      commandPaletteItems: withoutTenantWide(nav.commandPaletteItems),
    },
    notice,
  }
}

// ─── THE SEVEN JOURNEYS (wave 159, lane 159K1) ────────────────────────────────────────────────────────────────────────
//
// Directive 159K: "Seven navigation journeys must be visually coherent: Platform Control/health; Tenant/office
// administration; Acquisition & Signals; Unified Marketing Content/Channel Studio; Seller & Buyer Experiences; Deal
// Desk/Compliance/Finance; People/Recruiting/Support/Education."
//
// This is a GROUPING of the one NAVIGATION_BY_ROLE above, never a second navigation: every role keeps exactly the items it
// had (same ids, hrefs, labels, order inside a group), and the sidebar shows them under the journey each belongs to, with
// "Home" first and "Your account" last. Who may see an item is still decided above (the role's own list, then
// scopeNavigation for the office scope); a journey with no item for this person is simply not drawn. External personas
// (a customer, a vendor, a lender, a title partner) keep their short flat portal menu — the journeys are the staff
// workspace's. scripts/wave159-k1-guard.ts proves the grouping is LOSSLESS for every role and that no item falls outside a
// named journey; the "More" section below exists only so an unclassified item is never hidden at run time.

export type NavSectionKey =
  | 'home' | 'platform' | 'administration' | 'acquisition' | 'marketing' | 'clients' | 'deals' | 'people' | 'account' | 'other'

/** The seven journeys, in the directive's order — plain-English labels a person reads as sidebar headings. */
export const NAV_JOURNEYS: ReadonlyArray<{ key: Exclude<NavSectionKey, 'home' | 'account' | 'other'>; label: string; description: string }> = [
  { key: 'platform', label: 'Platform control', description: 'Platform health, tenants, providers and subscriptions. Platform staff only.' },
  { key: 'administration', label: 'Tenant & office administration', description: 'Offices, access, routing, brand, usage and how the AI managers are running.' },
  { key: 'acquisition', label: 'Acquisition & signals', description: 'Where new business comes from: leads, signals, market data and the calling desk.' },
  { key: 'marketing', label: 'Marketing content & channels', description: 'Content, campaigns, video and print, and the channels that carry them.' },
  { key: 'clients', label: 'Seller & buyer experiences', description: 'Your clients, listings, showings, offers, portals and conversations.' },
  { key: 'deals', label: 'Deal desk, compliance & finance', description: 'Transactions, documents, compliance review, commissions and fees.' },
  { key: 'people', label: 'People, recruiting & learning', description: 'Your team, recruiting, coaching, education and help.' },
]

/** Every section the sidebar can draw, in order. Home and Your account bracket the seven journeys. */
export const NAV_SECTIONS: ReadonlyArray<{ key: NavSectionKey; label: string }> = [
  { key: 'home', label: 'Home' },
  ...NAV_JOURNEYS.map((j) => ({ key: j.key, label: j.label })),
  { key: 'account', label: 'Your account' },
  { key: 'other', label: 'More' },
]

/** Which section a top-level item belongs to, by its id. Read only by navSectionOf below. */
const NAV_SECTION_BY_ID: Readonly<Record<string, NavSectionKey>> = {
  // Home — your dashboards, decisions, schedule and your own numbers.
  dashboard: 'home', briefing: 'home', 'command-center': 'home', approvals: 'home', notifications: 'home', calendar: 'home',
  overdue: 'home', operations: 'home', 'weekly-insights': 'home', 'ai-tools': 'home', 'voice-command': 'home',
  'intelligence-report': 'home', reports: 'home', 'reporting-center': 'home', analytics: 'home',
  // What the AI returned against what it cost is the books; a business diagnosis feeds coaching; the stale queue is leads.
  'ai-roi': 'deals', diagnosis: 'people', stale: 'acquisition',
  // Platform control — platform staff's console.
  platform: 'platform', brokerages: 'platform', observability: 'platform', 'cron-health': 'platform', 'feature-governance': 'platform',
  integrations: 'platform', 'system-providers': 'platform', 'scrape-diagnostics': 'platform', 'subscription-contracts': 'platform',
  'demo-room': 'platform', 'whats-new': 'platform', coordination: 'platform', 'platform-home': 'home', 'support-console': 'platform', 'platform-support-tickets': 'platform', 'tenant-calls': 'platform', 'platform-audit-trail': 'platform',
  // Tenant & office administration.
  locations: 'administration', billing: 'administration', 'usage-metrics': 'administration', 'assignment-rules': 'administration',
  'phone-settings': 'administration', 'ai-call-setup': 'administration', 'brand-compliance': 'administration', 'brand-markets': 'administration',
  knowledge: 'administration', 'required-documents': 'administration', 'error-handler': 'administration', 'sla-monitor': 'administration',
  'manager-trust': 'administration', 'system-intel': 'administration', workflows: 'administration', 'privacy-requests': 'administration',
  'ops-insights': 'administration', intel: 'administration', intelligence: 'administration', 'team-ai-identity': 'administration',
  // Acquisition & signals.
  acquisition: 'acquisition', 'lead-intel': 'acquisition', leads: 'acquisition', 'lead-funnel': 'acquisition', 'lead-lineage': 'acquisition',
  'lead-intake': 'acquisition', 'movement-signals': 'acquisition', 'market-insights': 'acquisition', patterns: 'acquisition',
  'visitor-tracking': 'acquisition', calling: 'acquisition', outreach: 'acquisition', scripts: 'acquisition', 'isa-settings': 'acquisition',
  'voice-intelligence': 'acquisition',
  // Marketing content & channels.
  content: 'marketing', campaigns: 'marketing', 'video-tools': 'marketing', 'video-analytics': 'marketing', 'video-templates': 'marketing',
  'agent-tools': 'marketing', sequences: 'marketing',
  // Seller & buyer experiences.
  contacts: 'clients', crm: 'clients', 'portal-clients': 'clients', listings: 'clients', 'listing-health': 'clients', 'open-houses': 'clients',
  'showing-prep': 'clients', offers: 'clients', 'buyer-offer-requests': 'clients', sphere: 'clients', 'referral-network': 'clients',
  'credit-pipeline': 'clients', communications: 'clients', 'my-portal': 'clients',
  // Deal desk, compliance & finance (and the partner portals' deal work).
  transactions: 'deals', 'transaction-pipeline': 'deals', 'closing-concierge': 'deals', deals: 'deals', checklists: 'deals', documents: 'deals',
  'contract-review': 'deals', 'forms-library': 'deals', forms: 'deals', compliance: 'deals', 'compliance-queue': 'deals', violations: 'deals',
  policies: 'deals', audits: 'deals', logs: 'deals', 'compliance-settings': 'deals', 'tcpa-compliance': 'deals', 'ai-audit': 'deals',
  'ai-quality': 'deals', 'comm-intel': 'deals', financials: 'deals', 'team-financials': 'deals', 'brokerage-fees': 'deals', 'income-truth': 'deals',
  vendors: 'deals', 'fraud-network': 'deals', pipeline: 'deals', underwriting: 'deals', orders: 'deals', status: 'deals', closing: 'deals',
  jobs: 'deals', earnings: 'deals', invoices: 'deals', plans: 'deals', portfolio: 'deals', connections: 'deals',
  // People, recruiting & learning (support and help included).
  academy: 'people', coaching: 'people', 'coaching-sessions': 'people', practice: 'people', challenges: 'people', goals: 'people',
  motivation: 'people', leaderboard: 'people', education: 'people', 'education-content': 'people', 'learning-modules': 'people', 'learning-module-approvals': 'people',
  'refer-agent': 'people', 'first-deal': 'people', 'help-support': 'people', 'support-tickets': 'people', onboarding: 'people',
  'onboarding-steps': 'people', 'agent-roster': 'people', team: 'people', 'team-heatmap': 'people',
  // Your account.
  settings: 'account', 'my-profile': 'account',
}

/** The few ids that mean different things on different seats, settled by their destination (`id href`). */
const NAV_SECTION_BY_ID_AND_HREF: Readonly<Record<string, NavSectionKey>> = {
  'billing /dashboard/superadmin/subscriptions': 'platform',
  'settings /admin/settings': 'platform',
  'campaigns /dashboard/isa/campaigns': 'acquisition',
  'analytics /dashboard/isa/analytics': 'acquisition',
  'intelligence /dashboard/communications/intelligence': 'acquisition',
  'reports /compliance/reports': 'deals',
}

/**
 * PURE — the section one top-level item belongs to; null when it is not classified (the guard holds that at zero).
 *
 * @proofSeam scripts/wave159-k1-guard.ts asserts every top-level item lands in exactly one section; the production callers are the grouping and breadcrumb builders in this file.
 */
export function navSectionOf(item: Pick<NavItem, 'id' | 'href'>): NavSectionKey | null {
  if (item.href) {
    const pair = NAV_SECTION_BY_ID_AND_HREF[`${item.id} ${item.href}`]
    if (pair) return pair
  }
  return NAV_SECTION_BY_ID[item.id] ?? null
}

export interface NavSectionGroup { key: NavSectionKey; label: string; items: NavItem[] }

/** PURE — the person's sidebar grouped into Home, the journeys they have and Your account; null for an external persona
 *  (no staff role and not platform staff), whose short portal menu stays flat. Lossless: every item appears exactly once,
 *  in its original order inside its section. Dividers are dropped — the section headings replace them. */
export function groupNavigationByJourney(items: readonly NavItem[], roles: readonly string[] | undefined | null): NavSectionGroup[] | null {
  const held = new Set((roles ?? []).map((r) => String(r)))
  const staff = STAFF_NAV_PRECEDENCE.some((r) => held.has(r as string)) || held.has('superadmin')
  if (!staff) return null
  const buckets = new Map<NavSectionKey, NavItem[]>()
  for (const item of items) {
    if (item.divider) continue
    const key = navSectionOf(item) ?? 'other'
    const list = buckets.get(key) ?? []
    list.push(item)
    buckets.set(key, list)
  }
  return NAV_SECTIONS.filter((s) => (buckets.get(s.key)?.length ?? 0) > 0).map((s) => ({ key: s.key, label: s.label, items: buckets.get(s.key)! }))
}

/** One step of the breadcrumb trail. `href` is absent on the current page and on a heading that is not a page. */
export interface NavCrumb { label: string; href?: string }

const pathOf = (href: string) => (href.split('?')[0].replace(/\/+$/, '') || '/')

/** PURE — where the person is, in the words of their own menu: journey › group › page. The deepest menu item whose
 *  destination is the current path (or an ancestor of it) wins; nothing outside the person's own menu is named, so a
 *  breadcrumb can never reveal a page their role does not have. An unmatched path yields no trail (no invented crumbs). */
function menuTrailFor(pathname: string, items: readonly NavItem[]): NavItem[] | null {
  const here = pathOf(pathname || '/')
  let best: NavItem[] | null = null
  let bestLen = -1
  const visit = (list: readonly NavItem[] | undefined, trail: NavItem[]) => {
    for (const item of list ?? []) {
      if (item.divider) continue
      const nextTrail = [...trail, item]
      if (item.href) {
        const p = pathOf(item.href)
        if ((here === p || (p !== '/' && here.startsWith(p + '/'))) && p.length > bestLen) { best = nextTrail; bestLen = p.length }
      }
      visit(item.children, nextTrail)
    }
  }
  visit(items, [])
  return best
}

/** Pages that open from INSIDE another page — a record, a sub-view, a page a hub or a settings hub links to — and so are no
 *  menu's destination. Their names, by path (wave 159 round QZ, lane SH — SH1 / SH7: the header read "Workspace" on the
 *  intelligence, onboarding and mobile contacts pages, and "My Listings" on a listing presentation). This EXTENDS the one
 *  route → label source (the menus above); it is not a second navigation: nothing here is ever drawn as a link, and a path a
 *  menu names is named by the menu unless the page sits deeper than every menu item that holds it. */
const PAGES_WITHIN_THE_MENU: ReadonlyArray<{ href: string; label: string }> = [
  { href: '/dashboard/listings/presentations', label: 'Listing presentations' },
  // A `*` segment is ONE record id (round QZ pass 6, lane TB: a listing's Showings page was titled "My Listings" in the top bar).
  // The record's own name is the page's in-page trail (showings-client.tsx); the shell names the page, never the record.
  { href: '/dashboard/listings/*/showings', label: 'Showings' },
  { href: '/dashboard/intelligence', label: 'Intelligence' },
  { href: '/dashboard/onboarding', label: 'Onboarding' },
  { href: '/dashboard/onboarding/admin', label: 'Agent onboarding progress' },
  { href: '/dashboard/admin/users', label: 'User management' },
  { href: '/mobile/contacts', label: 'Contacts' },
  { href: '/mobile/approvals', label: 'Approvals' },
  { href: '/mobile/assistant', label: 'Assistant' },
  { href: '/mobile/voice', label: 'Voice' },
  { href: '/mobile/activity', label: 'Activity' },
]

/** True when `p` is `here` or an ancestor of it. A `*` segment in `p` stands for exactly one segment of `here` (page-within
 *  entries only — a menu href never holds one). */
function pathCovers(p: string, here: string): boolean {
  if (!p.includes('*')) return here === p || (p !== '/' && here.startsWith(p + '/'))
  const want = p.split('/'), have = here.split('/')
  return have.length >= want.length && want.every((seg, i) => seg === '*' ? have[i] !== '' : seg === have[i])
}

/** The deepest entry whose path is the current path or an ancestor of it (the same rule menuTrailFor applies). */
function deepestPathMatch<T extends { href?: string }>(here: string, entries: Iterable<T>): T | null {
  let best: T | null = null
  let bestLen = -1
  for (const e of entries) {
    if (!e.href) continue
    const p = pathOf(e.href)
    const depth = p.split('/').length * 1000 + p.length // deeper first; a `*` segment is as deep as the id it stands for
    if (pathCovers(p, here) && depth > bestLen) { best = e; bestLen = depth }
  }
  return best
}

/** Every menu item of every role's sidebar, children included — the one route → label source, read only to NAME the page a
 *  person is already on (never to offer a link). Palette entries are verbs ("Create Contact") and bottom-nav ones are tabs
 *  ("More"), so neither names a page. */
function* everyMenuItem(): Generator<NavItem> {
  const walk = function* (list: readonly NavItem[] | undefined): Generator<NavItem> {
    for (const item of list ?? []) { if (!item.divider) yield item; yield* walk(item.children) }
  }
  for (const nav of Object.values(NAVIGATION_BY_ROLE)) yield* walk(nav?.sidebarItems)
}

/** The page-within entry for this path when it sits DEEPER than the person's own deepest menu item (or when no menu item holds
 *  it): /dashboard/listings/presentations/<id> under "My Listings" is "Listing presentations", not "My Listings". */
function pageWithinFor(here: string, trail: readonly NavItem[] | null): { href: string; label: string } | null {
  const within = deepestPathMatch(here, PAGES_WITHIN_THE_MENU)
  if (!within) return null
  const menuHref = trail?.[trail.length - 1]?.href
  return !menuHref || pathOf(within.href).length > pathOf(menuHref).length ? within : null
}

/** @proofSeam scripts/wave159-k1-guard.ts drives the breadcrumb trail on fixture routes; the production caller is the shell model builder below in this file. */
export function breadcrumbsFor(pathname: string, items: readonly NavItem[], roles: readonly string[] | undefined | null): NavCrumb[] {
  const trail = menuTrailFor(pathname, items)
  if (!trail) return []
  const grouped = groupNavigationByJourney(items, roles) !== null
  const top = trail[0]
  const section = grouped ? NAV_SECTIONS.find((s) => s.key === (navSectionOf(top) ?? 'other')) : undefined
  const crumbs: NavCrumb[] = section && section.key !== 'home' ? [{ label: section.label }] : []
  // A page that opens inside the deepest menu item (a listing presentation inside "My Listings") is the LAST crumb, and the menu
  // item becomes the link one level up (wave 159 round QZ, lane SH — SH7).
  const within = pageWithinFor(pathOf(pathname || '/'), trail)
  trail.forEach((item, i) => {
    const last = i === trail.length - 1 && !within
    crumbs.push(last || !item.href ? { label: item.label ?? '' } : { label: item.label ?? '', href: item.href })
  })
  if (within) crumbs.push({ label: within.label })
  return crumbs.filter((c) => c.label)
}

/** PURE — the name of the page the person is on, for the header's title (wave 159 round QZ, lane SH — SH1: the top bar read
 *  "Workspace" on pages in no menu of this person's, a REFUSED page included). Read through shellPageContext's `title`. In
 *  order: the last crumb of their own trail (breadcrumbsFor, page-within entries included); else the page-within entry, or
 *  the page's name in ANY role's menu — the page itself or the menu item that holds it, never a portal's root ("Dashboard" is
 *  not the name of every page under /dashboard). Only a TITLE: the trail still never shows another role's menu. Null when no
 *  source names the path (the header then says the neutral word). */
function pageTitleFor(pathname: string, crumbs: readonly NavCrumb[]): string | null {
  if (crumbs.length > 0) return crumbs[crumbs.length - 1].label
  const here = pathOf(pathname || '/')
  const named = [...everyMenuItem()].filter((i) => !!i.href && (pathOf(i.href) === here || pathOf(i.href).split('/').filter(Boolean).length >= 2))
  const anyMenu = deepestPathMatch(here, named)
  const within = pageWithinFor(here, anyMenu ? [anyMenu] : null)
  return within?.label ?? anyMenu?.label ?? null
}

/** PURE — THE ONE SCOPE VOCABULARY (CLAUDE.md §6; round QZ, lane QU0 CROSS-LANE 3). How much of the business a person is
 *  looking at, in words and counts only (never an office or team name). The header chip below and the Command Center's
 *  "Showing:" line (lib/kernel/egress-scope.ts describeScope) both speak these words: one screen once said "Your team" in the
 *  top bar and "My team" in the panel, and "One office" beside "This location". */
export function scopeWords(kind: 'tenant' | 'offices' | 'teams' | 'own', count?: number | null): { label: string; detail: string } {
  switch (kind) {
    case 'tenant': return { label: 'Whole brokerage', detail: 'You see every office in this brokerage.' }
    case 'offices': {
      const n = count ?? 0
      return { label: n === 1 ? 'One office' : pluralize(n, 'office'), detail: `You see the ${pluralNoun(n, 'office')} your access covers.` }
    }
    case 'teams': {
      const n = count ?? 1
      return n > 1 ? { label: `Your ${n} teams`, detail: 'You see your teams’ work.' } : { label: 'Your team', detail: 'You see your team’s work.' }
    }
    case 'own': return { label: 'Your own work', detail: 'Your access does not cover an office yet, so you see your own work.' }
  }
}

/** How much platform staff see, in words — the header chip (navScopeChip) and the platform pages' own badge (the all-brokerages
 *  directory) read this one definition, so the two can never name the same scope differently (CLAUDE.md §6). */
export const PLATFORM_SCOPE_WORDS: Readonly<{ label: string; detail: string }> = {
  label: 'Platform staff · all tenants',
  detail: 'Platform staff view: every tenant, in totals — never a customer’s private records outside an audited support case.',
}

/** PURE — the scope chip the header shows: how much of the business this person is looking at, in words. From the RECORDED
 *  scope the server resolved (nav_scope); for a seat with no roster scope it is the plain fact of the seat. Null when there is
 *  nothing honest to say. Unknown never reads as "everything".
 *
 *  `names.scope` (wave 159 round QZ, lane FC — the review: the office broker's chip said "One office" and the team lead had no
 *  chip at all, while "Harbor Office" / "Coastline Collective" first appeared thousands of pixels down): the NAME of the ONE
 *  office or team the scope covers, read by the badge route from the SESSION's own hierarchy (never a parameter, never an id).
 *  Without it the chip says how much in counts, exactly as before; with several offices or teams it still counts. */
export function navScopeChip(
  scope: NavScope | null | undefined,
  roles: readonly string[] | undefined | null,
  names?: { scope?: string | null } | null,
): { label: string; detail: string; state: 'known' | 'unknown' } | null {
  const held = new Set((roles ?? []).map((r) => String(r)))
  const named = typeof names?.scope === 'string' && names.scope.trim() ? names.scope.trim() : null
  // Platform staff (wave 159 round QZ, lane FQ7 — the review: a support staffer's header read "Your own work" on a page listing
  // every tenant). Recognised by the platform scope the badge route resolves from the SESSION's users.platform_role (never
  // user_type, CLAUDE.md §4), or by a 'superadmin' role. ONE set of words, PLATFORM_SCOPE_WORDS, also on the platform pages.
  if (held.has('superadmin') || scope?.kind === 'platform') return { ...PLATFORM_SCOPE_WORDS, state: 'known' }
  if (scope) {
    switch (scope.kind) {
      case 'tenant': case 'own': return { ...scopeWords(scope.kind), state: 'known' }
      case 'teams': return named ? { label: named, detail: `You see ${named}’s work.`, state: 'known' } : { ...scopeWords('teams'), state: 'known' }
      case 'offices': return named && scope.officeCount === 1
        ? { label: named, detail: `You see ${named} — the office your access covers.`, state: 'known' }
        : { ...scopeWords('offices', scope.officeCount ?? 0), state: 'known' }
      default: return { label: 'Access not confirmed', detail: 'Your access could not be confirmed yet, so office-wide items stay hidden.', state: 'unknown' }
    }
  }
  // A team lead has no roster scope to narrow (their scope IS their team): the chip names the team they lead, once the server
  // has read exactly one; with none read it says nothing rather than guess.
  if (held.has('team_lead') && named) return { label: named, detail: `You lead ${named}; you see your team’s work.`, state: 'known' }
  if (held.has('agent')) return { label: 'Your own work', detail: 'You see your own clients and deals.', state: 'known' }
  if (held.has('isa')) return { label: 'Lead desk', detail: 'You see the leads routed to the lead desk.', state: 'known' }
  return null
}

/** The Command Center's menu item — the one destination whose page admits fewer seats than the menus that list it. The rail
 *  reads it too (sidebar.tsx: the current Command Center item steps aside on a denial). */
export const COMMAND_CENTER_NAV_ID = 'command-center'

/**
 * PURE — the navigation without the Command Center when the server says this seat's Command Center refuses it (wave 159 round
 * QZ, lane FC — the review: "AI Command Center is shown to the agent as a highlighted, active navigation item, so the menu leads
 * the agent to a page they cannot use").
 *
 * The agent's menu lists the Command Center on purpose (tier parity: a solo shop's agent IS its principal), so WHO may open it is
 * not a menu question — it is the page's own entry rule, lib/kernel/command-center-entry.ts resolveCommandCenterEntry, which the
 * badge route runs from the SESSION and hands the shell as `command_center`. No second list of seats lives here.
 *   true       → the menu is unchanged;
 *   false      → the item is absent from every list (sidebar, top, bottom, palette), children included;
 *   null/undef → not answered yet, or the route failed: absent too (FAIL CLOSED, the same rule scopeNavigation applies to the
 *                all-office items) — the page itself still gates, so an admin loses nothing but a moment's link —
 *                EXCEPT on the Command Center's own page (`pathname`): there the item is not a door but the page the person is
 *                already on, and that page's own entry rule ran on the server before it rendered (wave 159 round QZ pass 9,
 *                lane WS — the review, owner at 1280/1440: the rail had no current item, and the header's "What needs you",
 *                whose target is this item (shellPageContext), fell back to the dashboard and rendered on the page that is
 *                itself "What needs you right now"; those shots were taken before the badge route answered). A refused seat
 *                on that page reads the page's denial, and the rail hides the current item there (sidebar.tsx, the
 *                [data-role-gate] marker); `false` still drops it from every list on every page.
 */
export function withoutRefusedCommandCenter(nav: NavigationConfig, commandCenter: boolean | null | undefined, pathname?: string | null): NavigationConfig {
  if (commandCenter === true) return nav
  const here = commandCenter === false || !pathname ? null : pathOf(pathname)
  const isCurrentPage = (item: NavItem) => !!here && !!item.href && (here === pathOf(item.href) || here.startsWith(`${pathOf(item.href)}/`))
  const drop = (items: NavItem[]): NavItem[] => {
    const out: NavItem[] = []
    for (const item of items ?? []) {
      if (item.id === COMMAND_CENTER_NAV_ID && !isCurrentPage(item)) continue
      if (item.children) {
        const children = drop(item.children)
        if (children.length === 0 && !item.href) continue
        out.push({ ...item, children })
      } else out.push(item)
    }
    return out
  }
  return {
    ...nav,
    sidebarItems: drop(nav.sidebarItems),
    topNavItems: drop(nav.topNavItems),
    mobileBottomNav: drop(nav.mobileBottomNav),
    commandPaletteItems: drop(nav.commandPaletteItems),
  }
}

/** The shell's context for the page the person is on — everything derived from their OWN menu, so the header can never
 *  offer a page their role does not have:
 *    crumbs     where they are (breadcrumbsFor);
 *    section    the journey this page belongs to, with its one-line description (the contextual help);
 *    decisions  their decisions queue (the menu's `approvals` item) and the RESOLVED pending count — null while unknown,
 *               never a guessed zero;
 *    primary    the one primary next action: "What needs you" → the Command Center when the menu has one, else the
 *               person's own dashboard; absent on that page itself;
 *    help       the Help & Support page from their menu (null for a seat whose menu has none). */
export interface ShellPageContext {
  crumbs: NavCrumb[]
  /** The page's name for the header title (pageTitleFor) — null only when no menu and no page-within entry names the path. */
  title: string | null
  section: { key: NavSectionKey; label: string; description: string } | null
  decisions: { href: string; label: string; count: number | null } | null
  primary: { href: string; label: string } | null
  help: { href: string; label: string } | null
}

const SECTION_HELP: Readonly<Record<'home' | 'account' | 'other', string>> = {
  home: 'Your day: what needs you, what the AI managers did, and what is waiting on your decision.',
  account: 'Your profile, preferences and settings.',
  other: 'More tools available to your role.',
}

function findNavItem(items: readonly NavItem[] | undefined, match: (i: NavItem) => boolean): NavItem | null {
  for (const item of items ?? []) {
    if (item.href && match(item)) return item
    const inner = findNavItem(item.children, match)
    if (inner) return inner
  }
  return null
}

/** PURE — see ShellPageContext. `pendingDecisions` is the badge route's resolved count (undefined/null while unknown). */
export function shellPageContext(
  pathname: string,
  items: readonly NavItem[],
  roles: readonly string[] | undefined | null,
  pendingDecisions?: number | null,
): ShellPageContext {
  const here = pathOf(pathname || '/')
  const crumbs = breadcrumbsFor(pathname, items, roles)
  let section: ShellPageContext['section'] = null
  if (groupNavigationByJourney(items, roles) !== null) {
    const top = menuTrailFor(pathname, items)?.[0]
    const key = top ? navSectionOf(top) ?? 'other' : null
    if (key) {
      const journey = NAV_JOURNEYS.find((j) => j.key === key)
      const meta = NAV_SECTIONS.find((s) => s.key === key)!
      section = { key, label: meta.label, description: journey?.description ?? SECTION_HELP[key as 'home' | 'account' | 'other'] }
    }
  }
  const approvals = findNavItem(items, (i) => i.id === 'approvals')
  const decisions = approvals?.href
    ? { href: approvals.href, label: 'Decisions', count: typeof pendingDecisions === 'number' && Number.isFinite(pendingDecisions) ? Math.max(0, Math.floor(pendingDecisions)) : null }
    : null
  const target = findNavItem(items, (i) => i.id === 'command-center') ?? findNavItem(items, (i) => i.id === 'dashboard')
  const primary = target?.href && pathOf(target.href) !== here ? { href: target.href, label: 'What needs you' } : null
  const helpItem = findNavItem(items, (i) => i.id === 'help-support')
  const help = helpItem?.href ? { href: helpItem.href, label: 'Help & Support' } : null
  return { crumbs, title: pageTitleFor(pathname, crumbs), section, decisions, primary, help }
}

// ─── THE COMMAND CENTER'S WORKSPACES (wave 159 round Z, lane ZC — DIRECTIVE §2A) ──────────────────────────────────────
//
// OWNER, 2026-12-12: "a unified Command Center with role-dependent workflow focus; clear tabs for Leads/ISA (only
// authorized), Contacts, Listings, Shopping, Deals, Marketing Studio, Academy, Financials, Support and Settings. Preserve
// existing information architecture behind a carefully tested nav consolidation; no dead controls."
//
// Not a second navigation: each workspace is a LENS over the menu above. Its tile links to the first of its candidate pages
// that is IN THIS SEAT'S OWN MENU (every list of the role's NavigationConfig, nested groups included), so a tile can only
// open a page the seat's own sidebar already offers — never a page the seat cannot use, never a duplicate page. A workspace
// with no candidate in the menu is ABSENT and named as absent (never a disabled control). Leads & ISA additionally needs the
// lead-desk seat (lib/auth/lead-visibility.ts LEAD_DESK_USER_TYPES — leads belong to the brokerage, CLAUDE.md §5), which the
// caller resolves from the session. Platform staff get no tenant workspace at all: they enter a tenant through audited act-as.

export type CommandCenterWorkspaceKey = 'leads' | 'contacts' | 'listings' | 'shopping' | 'deals' | 'marketing' | 'academy' | 'financials' | 'support' | 'settings'

/** The ten workspaces, in the owner's order. `candidates` are existing pages, most specific first. */
export const COMMAND_CENTER_WORKSPACES: ReadonlyArray<{ key: CommandCenterWorkspaceKey; label: string; blurb: string; candidates: readonly string[]; leadDesk?: true }> = [
  { key: 'leads', label: 'Leads & ISA', blurb: 'The lead desk and the AI ISA’s qualification work', candidates: ['/leads', '/dashboard/isa', '/dashboard/admin/lead-intake'], leadDesk: true },
  { key: 'contacts', label: 'Contacts', blurb: 'Assigned clients and their next step', candidates: ['/crm', '/lifetime-customers', '/crm/portal-clients'] },
  { key: 'listings', label: 'Listings', blurb: 'Sellers, listing health and launches', candidates: ['/dashboard/listings'] },
  { key: 'shopping', label: 'Shopping', blurb: 'Buyers, showings and offers', candidates: ['/dashboard/showings/prep', '/offers', '/dashboard/offers'] },
  { key: 'deals', label: 'Deals', blurb: 'Signed contracts through closing', candidates: ['/dashboard/transactions', '/transaction/deals'] },
  { key: 'marketing', label: 'Marketing Studio', blurb: 'Designs, campaigns and their approvals', candidates: ['/dashboard/marketing/studio'] },
  { key: 'academy', label: 'Academy', blurb: 'Training, coaching and courses', candidates: ['/academy', '/dashboard/education', '/dashboard/admin/education'] },
  { key: 'financials', label: 'Financials', blurb: 'The figures your role may see', candidates: ['/dashboard/financials/brokerage', '/dashboard/financials/team', '/dashboard/financials/agent'] },
  { key: 'support', label: 'Support', blurb: 'Help, answers and tickets', candidates: ['/dashboard/help', '/dashboard/admin/support-tickets'] },
  { key: 'settings', label: 'Settings', blurb: 'Your account, offices and connections', candidates: ['/dashboard/settings/general', '/settings', '/transaction/settings', '/compliance/settings'] },
]

export interface CommandCenterWorkspaceLink { key: CommandCenterWorkspaceKey; label: string; blurb: string; href: string; destination: string }

/** PURE — the workspaces this seat may open from the Command Center, and the ones it may not (by label). `nav` is the seat's
 *  OWN navigation (getNavigationForRole over its canonical roles); `leadDesk` is the session's lead-desk answer; `platform`
 *  is platform staff (no tenant workspace — act-as only). FAIL CLOSED: an empty or unreadable menu offers nothing. */
export function commandCenterWorkspaces(nav: NavigationConfig | null | undefined, opts: { leadDesk: boolean; platform: boolean }): { offered: CommandCenterWorkspaceLink[]; absent: string[] } {
  if (opts.platform || !nav) return { offered: [], absent: COMMAND_CENTER_WORKSPACES.map((w) => w.label) }
  const lists = [nav.sidebarItems, nav.topNavItems, nav.mobileBottomNav, nav.commandPaletteItems]
  const offered: CommandCenterWorkspaceLink[] = []
  const absent: string[] = []
  for (const w of COMMAND_CENTER_WORKSPACES) {
    let hit: NavItem | null = null
    if (!w.leadDesk || opts.leadDesk) {
      for (const c of w.candidates) {
        for (const list of lists) { hit = findNavItem(list, (i) => !!i.href && pathOf(i.href) === c); if (hit) break }
        if (hit) break
      }
    }
    if (hit?.href) offered.push({ key: w.key, label: w.label, blurb: w.blurb, href: pathOf(hit.href), destination: hit.label ?? w.label })
    else absent.push(w.label)
  }
  return { offered, absent }
}

// ─── PLATFORM STAFF NAVIGATION (wave 159 round QZ, lane FQ7) ──────────────────────────────────────────────────────────
//
// The review (platform-support, identity 3): a platform SUPPORT staffer got a real-estate agent's sidebar (My Listings, First
// Deal, Refer an Agent, Income Truth) and the agent's bottom tabs, with no way back to the support console, and the header chip
// read "Your own work" on a page listing every tenant. Cause: staff are recognised by users.platform_role (CLAUDE.md §4), which
// useAuth deliberately keeps OUT of roles, while the menu was chosen from roles alone — and user_type 'support' is no canonical
// role, so it fell to 'agent'. A platform administrator with no tenant seat got a tenant ADMIN's menu the same way.
//
// The badge route now resolves the platform role from the SESSION (resolvePlatformRoleIdentity over the caller's own users
// row) and hands the shell a `platform` scope; scopeNavigation then serves this menu. It is a FILTER over the ONE platform menu
// (NAVIGATION_BY_ROLE.superadmin), never a second menu: an item is offered to a staff role only when the capability its PAGE's
// own gate asks for is one the role holds (platformStaffCan — the map the gates read). A destination not listed below is
// superadmin-only: FAIL CLOSED, so a new platform page stays out of admin/support/marketing menus until someone names the
// capability its page checks. The page gates are unchanged and remain the authority; this only stops the menu offering a door
// that will refuse. (Blind spot: per-role capability OVERRIDES live in the database and are read by the gates, not here.)

/** The capability each platform destination's PAGE gate requires; 'any' = every staff role (the superadmin layout's
 *  requirePlatformStaff alone). Keyed by path, so the sidebar, the bottom tabs and the palette agree for one destination. */
const PLATFORM_NAV_CAPABILITY_BY_PATH: Readonly<Record<string, PlatformCapability | 'any'>> = {
  '/dashboard/superadmin/home': 'any', // its cards are filtered by the same capabilities
  '/dashboard/support': 'support',
  '/dashboard/superadmin/brokerages': 'tenants',
  '/dashboard/superadmin/support': 'support',
  '/dashboard/superadmin/tenant-calls': 'support',
  '/dashboard/superadmin/audit-trail': 'staff',
  '/dashboard/superadmin/observability': 'sentinel',
  '/dashboard/superadmin/subscriptions': 'billing',
  '/dashboard/superadmin/contracts': 'billing',
  '/dashboard/superadmin/demo-room': 'tenants',
  '/dashboard/superadmin/connectors': 'providers',
}

/** The two tabs every platform seat's bottom bar starts with (its home and the support desk), ahead of the platform menu's own. */
const PLATFORM_HOME_TABS: readonly NavItem[] = [
  { id: 'platform-home', label: 'Home', href: '/dashboard/superadmin/home', icon: 'LayoutGrid' },
  { id: 'support-console', label: 'Support', href: '/dashboard/support', icon: 'LifeBuoy' },
]

/** PURE — may this RESOLVED platform role be offered this destination? Superadmin: every platform page. Others: only a listed
 *  page whose gate capability they hold. A non-staff role: nothing. */
function platformStaffMayOpen(role: string | null | undefined, href: string | null | undefined): boolean {
  if (!isPlatformStaffRole(role) || !href) return false
  if (isResolvedPlatformSuperadmin(role)) return true // total control: every platform page
  const cap = PLATFORM_NAV_CAPABILITY_BY_PATH[pathOf(href)]
  return cap === 'any' || (!!cap && platformStaffCan(role, cap))
}

/** Drop leading, trailing and doubled dividers (a filtered list must not draw a rule over nothing). */
function tidyDividers(items: NavItem[]): NavItem[] {
  const out: NavItem[] = []
  for (const item of items) {
    if (item.divider && (out.length === 0 || out[out.length - 1].divider)) continue
    out.push(item)
  }
  while (out.length > 0 && out[out.length - 1].divider) out.pop()
  return out
}

function forPlatformRole(role: PlatformStaffRole, items: readonly NavItem[] | undefined): NavItem[] {
  const out: NavItem[] = []
  for (const item of items ?? []) {
    if (item.divider || !item.href) { out.push(item); continue } // rules and the href-less top bar (alerts, profile)
    if (platformStaffMayOpen(role, item.href)) out.push(item)
  }
  return tidyDividers(out)
}

/** PURE — the platform menu for one resolved staff role (see the block comment above). Empty for anything that is not a staff
 *  role, so a caller can tell "not platform staff" from "platform staff". */
function platformStaffNavigation(role: string | null | undefined): NavigationConfig {
  if (!isPlatformStaffRole(role)) return { sidebarItems: [], topNavItems: [], mobileBottomNav: [], commandPaletteItems: [] }
  const base = NAVIGATION_BY_ROLE.superadmin
  return {
    sidebarItems: forPlatformRole(role, base.sidebarItems),
    topNavItems: forPlatformRole(role, base.topNavItems),
    // At most five tabs (the bar's measured limit): home and support first, then the platform menu's own, each only if its page admits the role.
    mobileBottomNav: forPlatformRole(role, mergeNavItems([[...PLATFORM_HOME_TABS], base.mobileBottomNav])).filter((i) => !i.divider).slice(0, 5),
    commandPaletteItems: forPlatformRole(role, mergeNavItems([[...PLATFORM_HOME_TABS], base.commandPaletteItems])),
  }
}

/** PURE — the scope the badge route hands the shell for platform staff: null when the resolved role is not a staff role (the
 *  person's tenant scope then stands alone, exactly as before). `tenantSeat` = the session's own users row also names a tenant,
 *  whose recorded scope rides along in `tenant`. */
export function platformNavScope(platformRole: string | null | undefined, tenantSeat: boolean, tenant: NavScope | null | undefined): NavScope | null {
  if (!isPlatformStaffRole(platformRole)) return null
  return { kind: 'platform', narrowed: false, platformRole, tenantSeat, tenant: tenant && tenant.kind !== 'platform' ? tenant : null }
}

/** Merge by destination (dividers dropped — the journey headings replace them): the platform menu and a tenant seat's menu
 *  may both name an id like 'billing' or 'settings' for DIFFERENT pages, and both must stay. */
function mergeByDestination(lists: NavItem[][]): NavItem[] {
  const seen = new Set<string>()
  const out: NavItem[] = []
  for (const list of lists) for (const item of list ?? []) {
    if (item.divider) continue
    const key = item.href ? pathOf(item.href) : item.id
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** Read only by scopeNavigation (kind 'platform'). A staff role with no tenant seat gets the platform menu alone; one who also
 *  holds a seat in a tenant keeps that seat's menu, narrowed by its own recorded scope, with the platform pages added. A role
 *  that does not resolve to staff gets the seat's own menu (fail closed: no platform page is offered on a guess). */
function platformScopedNavigation(nav: NavigationConfig, scope: NavScope): { navigation: NavigationConfig; notice: string | null } {
  const platform = platformStaffNavigation(scope.platformRole)
  const tenantScope = scope.tenant && scope.tenant.kind !== 'platform' ? scope.tenant : null
  if (platform.sidebarItems.length === 0) return scopeNavigation(nav, tenantScope)
  if (!scope.tenantSeat) return { navigation: platform, notice: null }
  const tenant = scopeNavigation(nav, tenantScope)
  return {
    navigation: {
      sidebarItems: mergeByDestination([platform.sidebarItems, tenant.navigation.sidebarItems]),
      topNavItems: tenant.navigation.topNavItems,
      mobileBottomNav: tenant.navigation.mobileBottomNav,
      commandPaletteItems: mergeByDestination([tenant.navigation.commandPaletteItems, platform.commandPaletteItems]),
    },
    notice: tenant.notice,
  }
}

// TOMBSTONE (orphan burn-down, lane E): `filterNavItemsByPermissions` DELETED.
//
// It filtered nav items on `NavItem.requiredPermissions`. MEASURED: not one item
// in NAVIGATION_BY_ROLE — 1,100+ lines across every role — ever sets that field.
// The only two occurrences of `requiredPermissions` in this file were inside the
// function itself. So the filter's predicate was `if (!item.requiredPermissions)
// return true` for every item on every call: a no-op by construction, which is
// worse than unwired, because a reviewer reading a call to it would reasonably
// believe navigation was being permission-gated when nothing was being filtered.
//
// SURVIVOR: navigation is gated by ROLE, and that gate is live —
// `getNavigationForRole` (:1175 above), called by
// app/components/layout/app-shell.tsx:145 and rendered by Sidebar, Header and
// MobileBottomNav. It merges every STAFF role a multi-role user holds, deduped
// by id then href in a fixed STAFF_NAV_PRECEDENCE, and holds external personas
// (contact / vendor / lender / title_agent) out of the staff union. That rule,
// its order-independence and the external-persona boundary are proven by
// `npm run test:role-union-nav`.
//
// Nothing merged: the deleted function enforced nothing to carry over. Adding a
// SECOND, permission-based vocabulary over the same surface is also what the
// owner ruling quoted at lib/auth/resolve-user-role.ts:107 forbids — "having
// more than one vocab over the same function or feature is dangerous". If
// per-item permissions are ever genuinely wanted, the work is to author them on
// the items first, against the `Permission` union in lib/security/types.ts:347
// rather than the bare `string[]` this took; a filter with nothing to filter is
// not a head start on that.
//
// `NavItem.requiredPermissions` is left declared in app/types/navigation.ts:22:
// it is an optional field, costs nothing, and removing it belongs with whoever
// decides that question rather than with a burn-down pass.
