/**
 * scripts/preview/review.ts — the FUNCTIONAL reviewer's judgements on the running-app captures (wave 159, round Z, lane ZP).
 *
 * The manifests carry the measurements; this file carries what a reviewer concluded from them and from the images, so the
 * generated doc (generate-doc.ts) can put both side by side. Every "measured" sentence names what was seen on the running app.
 */

export const RUBRIC_CATEGORIES = ["identity", "task clarity", "substantive content", "responsive / a11y", "output correctness"] as const

export interface RubricRow {
  screen: string
  /** identity, task clarity, substantive content, responsiveness/accessibility, production output correctness — 0..5 each */
  scores: [number, number, number, number, number]
  /** a template or gallery exemplar must reach ≥22/25 with no category below 4 */
  exemplar?: boolean
  images: string[]
  notes: string
}

export const RUBRIC: RubricRow[] = [
  {
    screen: "Sign in (/login)", scores: [4, 5, 4, 5, 5], images: ["login@390.png", "login@1440.png"],
    notes: "One clear task, two sign-in modes, forgot-password and the privacy notice; 200 at five widths, no console error, no sideways scroll; every field has a bound label. After the tab-panel fix all seven Tab stops show a ring at every width (before it, the sign-in panel was a ringless stop — the first walk's \"24% show none\" was the dev overlay diluting the share).",
  },
  {
    screen: "Command Center — broker owner", scores: [5, 5, 5, 4, 3], images: ["command-center-owner@390.png", "command-center-owner@1440.png", "command-center-owner--empty@1440.png"],
    notes: "Whose view it is (\"Multi-office owner · Brokerage — all locations\"), the one thing to do first (an approval past its SLA, with source, wait and money), the decision rail, workspaces. Every Tab stop shows a ring at all five widths, nothing scrolls sideways, and after the fix every coverage, missions and announcement control has a name. Responsive/a11y 4, not 5: the walk did not reach the end of the order in 60 presses (57 stops on a phone), so focus past that point is unmeasured. Output correctness 3: the next best action names a different manager from the decision card for the same approval.",
  },
  {
    screen: "Command Center — office broker", scores: [4, 4, 3, 4, 2], images: ["command-center-office@390.png", "command-center-office@1440.png"],
    notes: "The one-office banner and chip are right, and after the fix the empty card says nothing could be checked instead of \"all clear\". Output correctness 2: the tenant-wide quarterly review (naming an agent of another office), the tenant-wide setup checklist, and raw office ids in the \"Showing:\" line. Responsive/a11y 4: ring on every stop, no sideways scroll; like the owner's, the order runs past the walk's 60 presses.",
  },
  {
    screen: "Command Center — team lead", scores: [2, 4, 3, 4, 2], images: ["command-center-teamlead@390.png", "command-center-teamlead@1440.png"],
    notes: "Identity 2: a team lead is labelled \"This location\" and scoped to the whole office (the office-admin pin rule applies to the roster, team_lead included). Raw ids in the \"Showing:\" line; the tenant setup checklist. The all-clear wording is fixed.",
  },
  {
    screen: "Command Center — agent", scores: [4, 4, 2, 4, 5], images: ["command-center-agent@390.png", "command-center-agent@1440.png"],
    notes: "Correctly refused: \"The Command Center is a brokerage-level surface · It is visible to brokerage admins and team leads. Your own work is on your dashboard.\" — with \"dashboard\" a link. Substantive content is low by design — it is a gate.",
  },
  {
    screen: "Agent home (/dashboard/agent)", scores: [4, 4, 4, 4, 3], images: ["agent-home@390.png", "agent-home@1280.png", "agent-home--empty@1440.png"],
    notes: "Today's focus, the next best action, approvals waiting, a plain empty state for the empty tenant; the weekly plan now says when it could not be written and the briefing pluralises. Output correctness 3: two setup meters that disagree (1/6 vs 1 of 9), and the daily game plan action answers 500 twice per load with no AI.",
  },
  {
    screen: "Coaching (/dashboard/coaching)", scores: [4, 4, 5, 4, 4], images: ["coaching@390.png", "coaching@1440.png", "coaching--empty@1440.png"],
    notes: "Weekly report with one thing to fix, stage playbooks, interventions, call behavior and suggestions — and after the fix the badges read \"Objection Handling\" and \"High\". Identity loses one to the truncated top-bar title (\"Training & C…\").",
  },
  {
    screen: "Marketing Studio (command center tab)", scores: [4, 3, 4, 4, 3], images: ["studio@390.png", "studio@1440.png", "studio--empty@1440.png"],
    notes: "The content command center below is strong (counts by state, artifacts kept apart by channel). The hero above it contradicts it: \"Your studio is ready for launch · Total Assets 0\" over four listed pieces of work.",
  },
  {
    screen: "Design Studio — template gallery", exemplar: true, scores: [5, 5, 5, 4, 4], images: ["studio-gallery@390.png", "studio-gallery@1440.png"],
    notes: "Thirty original templates, each a FINISHED thumbnail drawn in the tenant's own brand colors with its sample tag under the piece, in a fixed 4:5 frame per card; purpose chips (aria-pressed) put the chosen purpose's templates first and then \"Everything else\"; opened for a listing, a banner names it and only listing-type pieces preview that listing; reachable from five places in the app; a clear Close; no sideways scroll at 390 (round QZ, lane QT — rescored on QT's component render, 23/25). Responsive/a11y 4: the floating AI launcher paints over the dialog's bottom-right corner (CROSS-LANE ZS); the 24 px band the dialog used to leave at the bottom is fixed here (4.1). The two images are the round-Z captures of the OLD gallery and wait for the integrator's running-app re-capture. Exemplar bar met: 23/25, no category below 4.",
  },
  {
    screen: "Design Studio — editor, trifold open", exemplar: true, scores: [5, 4, 5, 4, 3], images: ["studio-editor@390.png", "studio-editor@1440.png"],
    notes: "Saved/revision/draft state, Versions, Request approval, Export; the trifold's folded and opened previews and the panel measurements; on a phone a review mode instead of a cramped editor. Output correctness 3 and task clarity 4: \"Ready to export · Every check the export runs passes\" directly above \"Print check · 6 to fix before export\" (CROSS-LANE ZS + ZT). Exemplar bar NOT met: 21/25 with a 3.",
  },
  {
    screen: "Design Studio — save conflict", scores: [5, 5, 5, 4, 5], images: ["studio-editor-conflict@1440.png"],
    notes: "Driven for real: an edit after another save bumped the revision. \"This design was saved somewhere else first\" — yours / theirs / merged previews, what the other save changed, the one field both changed with a Yours/Theirs choice, and three exits (reload theirs, keep mine with theirs kept as a version, merge). At 390 the editor is review-only, so the conflict is not reachable there by design.",
  },
  {
    screen: "Design Studio — restore conflict", scores: [5, 5, 5, 4, 5], images: ["studio-editor-restore@1440.png"],
    notes: "A named version, then another save, then Restore: \"Nothing was restored — the design changed first\", the latest save previewed, and the three steps a safe restore takes. Nothing is silently overwritten.",
  },
  {
    screen: "Create → presentation: meeting copy or seller copy", scores: [4, 5, 5, 4, 4], images: ["studio-create-choice@1440.png", "studio-create-choice@390.png"],
    notes: "\"My meeting copy (private — net sheet and value range) · Shown in the listing meeting. Never sent.\" against \"Seller copy (can be sent) · None of the seller's figures.\" — the choice is explicit and the consequence is stated. Output correctness 4: the stored presentation is labelled with a raw ISO date (\"built 2026-12-10\").",
  },
  {
    screen: "Buyer portal — Properties", scores: [5, 4, 4, 4, 5], images: ["buyer-portal-properties@360.png", "buyer-portal-properties@390.png", "buyer-portal-properties@1440.png"],
    notes: "Before this lane: 500 for every buyer. Now: compare finalists, coming-soon homes, search — and 0 of 8 seller-private canaries in the rendered text AND in every byte sent, at five widths. Responsive/a11y 4 after the header wraps at 360/390.",
  },
  {
    screen: "Seller portal — home", scores: [5, 5, 5, 4, 4], images: ["seller-portal@390.png", "seller-portal@1440.png"],
    notes: "Before this lane: 500. Now: the plan to sell in plain English, a glossary, the listing card with the right listed day, what happens next, a price-review request. Output correctness 4: \"0 days on market\" when the go-live date is unrecorded.",
  },
  {
    screen: "Newsletter preview", scores: [4, 4, 2, 4, 3], images: ["newsletter-preview@390.png", "newsletter-preview@1440.png", "newsletters@1440.png"],
    notes: "The wizard is clear (six named steps), but the preview is step 4 and only an AI draft reaches it; with no AI the agent gets a generic toast whose next step (\"try again\") cannot succeed. There is no preview of a saved issue.",
  },
]

export interface FixedDefect { title: string; measured: string; fix: string; guard: string }

export const DEFECTS_FIXED: FixedDefect[] = [
  {
    title: "Every contact portal page answered 500",
    measured: "`/portal/<contact>` and `/portal/<contact>/properties` returned \"This page hit a snag\" for the buyer and the seller. next-dev.log: `ReferenceError: window is not defined` at module evaluation of `@d-id/client-sdk` (AgentsWidget.tsx:59), imported by PortalChatLauncher, which app/portal/[contactId]/layout.tsx renders on every portal page. `node -e \"import('@d-id/client-sdk')\"` throws the same error, so a static import is fatal wherever the component is server-rendered. The embed widget (/embed/[publicId], and through PlatformLiveAgent /get-started and /demo) imported it the same way (that route was not captured).",
    fix: "loadDidSdk (lib/did/agent-presenter.ts — the module both widgets already import for the presenter capabilities, so the fix adds no module to the app graph) loads the SDK with a dynamic import() in the browser only; AgentsWidget and EmbedWidget call it in the effect that builds the AgentManager and keep only `import type` at module scope. After: both portal pages 200.",
    guard: "P8a — no file under app/, lib/, components/, hooks/ value-imports the SDK at module scope (5,471 files; positive control on five import shapes; negative control on type-only, dynamic and commented imports, and on an import clause that would run on into the next line — the first cut of the finder did exactly that and accused the fixed files).",
  },
  {
    title: "The portal tab bar had no icons, and the browser logged \"The tag <home> is unrecognized\"",
    measured: "lib/kernel/portal.ts names each nav icon as a string; the layout passed the items `as any`; PortalNav rendered the string as a component, producing DOM elements <home>, <route>, <file-text>… (the hyphenated ones fail silently as custom elements).",
    fix: "PortalNav maps the 20 names to lucide icons (PORTAL_NAV_ICONS) and renders nothing for an unknown name; the layout's `as any` is gone.",
    guard: "P8b — every icon name portal.ts writes is a key of the map (the guard found `share-2`, which the first cut of the map missed); a specimen of rendering the name itself is detected and absent from PortalNav.",
  },
  {
    title: "The buyer's Properties page answered 500 for every buyer",
    measured: "With the SDK fixed, /portal/<buyer>/properties still 500ed: `Functions cannot be passed directly to Client Components … {$$typeof, render: function House}`. The page passed the whole PersonaConfig (LucideIcon components in icon, quickActions, tabs…) into the client PersonaPropertiesDashboard, which reads only two keys of it.",
    fix: "Only plain strings cross (id, label, title). After: 200 at 360, 390, 768, 1280 and 1440, 0 console errors.",
    guard: "P8c — passing `personaConfig={personaConfig}` is detected in a specimen and absent from the page.",
  },
  {
    title: "The buyer's Properties page shipped the seller's net figure and negotiating note to the buyer's browser",
    measured: "The canary scan found `387654` (offers.seller_net_estimate) and `515k if closing` (offers.seller_presentation_note) in the payload of the buyer page — not rendered, but sent. The offers read was `select(\"*\")`. The positive control (the agent's own listing-showings page) found the lockbox canary `KX-4417`, so the scan sees what it hunts. After: 0/8 canaries in text and payload at every width.",
    fix: "The offers read names its columns (id, listing_id, property_address, offer_price, offer_type, status, submitted_at, response_deadline, closing_date, created_at).",
    guard: "P8c — an offers read of `*` or of any seller_* column is leaky (specimens) and the page's read is neither; P9 — every canary is seeded, the buyer plan scans for all eight, a positive-control plan expects them, and scanCanaries tells text from payload from a miss.",
  },
  {
    title: "The weekly plan threw an unhandled rejection and then said \"No plan generated for this week yet\"",
    measured: "Agent home: pageerror `AI_GATEWAY_API_KEY is not configured` from WeeklyPlanWidget → generateWeeklyPlan; the widget had try/finally with no catch, and a refused plan fell through to the empty state — \"nobody could write it\" read as \"nothing was asked for\".",
    fix: "A catch sets a failed state, which says \"This week's plan could not be written right now. Nothing was changed.\" with Try again (role=status).",
    guard: "P8d — a catch that sets the failed state is required (specimen with and without it).",
  },
  {
    title: "The briefing said \"You have 1 pending tasks\"",
    measured: "Agent home, the briefing fallback summary.",
    fix: "Each count chooses its own noun (task/tasks, deal/deals, task is/tasks are).",
    guard: "P8e — the fixed-plural sentence is detected in a specimen and absent from the generator.",
  },
  {
    title: "Coaching badges printed stored keys: \"Objection_handling\" and \"Phigh\"",
    measured: "Coaching page, call-coaching tips (insight_type) and smart-assistant suggestions (`P{priority}` with priority = high).",
    fix: "Underscores become spaces; the priority badge shows the word (High), or nothing when there is none.",
    guard: "P8f — both raw-key shapes are detected in specimens and absent from the client.",
  },
  {
    title: "The seller portal showed the listing date a day early, and React threw a hydration error over it",
    measured: "Seller home: `Hydration failed because the server rendered text didn't match the client` — ListingStatsCard, server \"Nov 4, 2026\", browser \"Nov 3, 2026\". listings.listing_date is a DATE column (m796); `new Date(\"2026-11-04\")` is UTC midnight, which is the evening of Nov 3 in every US time zone.",
    fix: "Formatted with `timeZone: \"UTC\"` — the stored calendar day, identical on the server and in the browser (the pattern stage-timeline.tsx and tax-setaside-panel.tsx already use).",
    guard: "P8g — formatting the column without a zone is detected in a specimen; the card's call carries timeZone UTC.",
  },
  {
    title: "The Command Center told the office broker and the team lead \"All clear\" when it had checked nothing",
    measured: "command-center-office and command-center-teamlead (390, 1440): every exception area read \"not shown in this view — it covers the whole brokerage\", and above them the panel said \"All clear where it was checked · Nothing needs you right now · All 0 areas that could be read are clear\" with a \"Needs you 0\" tile — nobody checked, rendered as checked and fine (CLAUDE.md §4).",
    fix: "exceptions-first-panel.tsx: when no area could be read, the card says \"Not checked · No area in this view could be checked · None of the N exception areas could be read for this view, so none is counted as clear\", the headline says so, and the tile reads \"Not checked\". A view with at least one readable area is unchanged.",
    guard: "P8h — the panel is RENDERED (react-dom/server) with an all-withheld view and must not say all clear; positive control: a view with one readable area still renders the all-clear card (the wave159-k1 guard's own control, which this keeps green).",
  },
  {
    title: "Every contact portal page scrolled sideways on a phone",
    measured: "buyer-portal-properties and seller-portal at 360 and 390: document scrollWidth 429 px. Offenders: the header's action row and the account button (right edge 429) — the greeting and the website / bell / account actions shared one line that cannot wrap.",
    fix: "app/portal/[contactId]/layout.tsx: the header row wraps (flex-wrap, min-w-0 on the greeting, the actions right-aligned on their own line).",
    guard: "P8i — the one-line header row is detected in a specimen and absent from the layout.",
  },
  {
    title: "The Design Studio stopped 24 px short of the bottom of the screen",
    measured: "studio-gallery / -editor / -conflict / -restore at 1440×900 and 390: the `fixed inset-0` dialog's box was (0,0)–(1440,876) and the dashboard's sidebar and the studio's section heading showed through underneath. A probe walked every ancestor — none is a containing block — and found the dialog's computed margin \"0px 0px 24px\": it was a direct, non-last child of content-command-center.tsx's `space-y-6` column, and Tailwind v4's space-y gives every child but the last a bottom margin.",
    fix: "content-command-center.tsx mounts the editor inside a `display: contents` wrapper, which has no box — the margin lands nowhere and the dialog is no longer a child of the column. (design-studio-editor.tsx, ZS's file, is untouched.)",
    guard: "P8j — the bare mount is detected in a specimen; the wrapped mount is required.",
  },
  {
    title: "Five Command Center form controls had no name, and four labels were bound to nothing",
    measured: "command-center-owner at 390, every form field with its accessible-name sources: Coverage mode's two selects and its date (the first option \"Who's away…\" is a value, not a label) and the Missions card's two selects had NO name — no aria-label, no bound label, no title. The announcement composer's four Labels had no htmlFor, so its Subject and Message were named only by their placeholders and its two selects by their current value (\"Medium, combobox\"). The Missions card's two text inputs were placeholder-only.",
    fix: "coverage-card.tsx and missions-card.tsx: an aria-label on each of the seven controls. team-announcement-composer.tsx: useId() and htmlFor → id on Subject, Message, Priority and Audience.",
    guard: "P8k — a tag scanner (braces balanced, so a `${id}` value is read whole) finds every select/input/textarea/Input/Textarea/SelectTrigger in the three cards and requires an aria-label or an id a Label's htmlFor names; positive control: an unnamed select, a placeholder-only Textarea under an unbound Label and a trigger whose id no Label names are all found.",
  },
  {
    title: "A tab panel is a Tab stop that showed no focus — on /login, one of the page's seven",
    measured: "login, every width: 7 stops, 6 with a ring (the first walk's \"a quarter show none\" was the dev overlay diluting the share). A probe named the seventh: the sign-in TabsContent — Radix gives every tab panel tabIndex 0, and the shared component's class was `flex-1 outline-none`, so the second Tab press landed on the panel and nothing on screen moved. The same panel is in coaching, the Marketing Studio and the buyer's properties page (each 97–98% before the fix).",
    fix: "app/components/ui/tabs.tsx: TabsContent takes the triggers' own `focus-visible:ring-[3px] focus-visible:ring-ring/50` — keyboard focus only, no change for a mouse. After: login 7 of 7 stops ringed; the probe finds no ringless stop on coaching or the buyer page.",
    guard: "P8l — the panel's class is read from the component and must carry a focus-visible ring; positive control: the old `flex-1 outline-none` is read and judged to show no focus.",
  },
  {
    title: "A team lead on a multi-office tenant was scoped to their whole OFFICE, not their team",
    measured: "command-center-teamlead (round Z): the chip read \"Team leader · This location\" and the page \"Showing: This location — office admin pinned to <office id>; leads team <team id>\". resolveHierarchyScope applied \"office admin pinned to <office>\" to every member of TENANT_ADMIN_USER_TYPES, and team_lead is on that roster, so the pin won and one team widened to the office.",
    fix: "lib/kernel/resolve-user-office.ts: the office pin applies to OFFICE_PIN_USER_TYPES — the tenant-admin roster minus team_lead, by named subtraction (never a restated list). A pinned team lead who leads a team is scoped to that team; one who leads none falls to their own work (fail closed); an office admin pinned to an office still gets exactly that office. (Wave 159 round QZ, lane QU0.)",
    guard: "test:wave159-qu0 C2 — resolveHierarchyScope driven for a pinned team lead (team), a pinned team lead with no team (own) and a pinned broker (the office — positive control); describeScope reads \"My team\".",
  },
  {
    title: "The next best action named one manager and the decision card beside it named another",
    measured: "command-center-owner (round Z): the dark card for the one overdue newsletter approval said \"Assigned manager · Deal Coordinator\" (managerOf(category)); the decision rail's card for the same approval said \"Campaign Orchestrator\".",
    fix: "lib/kernel/exceptions-first.ts: an exception built from drafted actions (an overdue approval, a compliance preflight, an overspend) carries the managers who drafted them, most actions first. exceptions-first-panel.tsx managerOf prints that drafter (\"X + n more\" for several) and falls back to the category's owner only when nothing drafted it.",
    guard: "test:wave159-qu0 C4 — humanInterventionItems over real-shaped drafts, rendered through ExceptionsFirstPanel and DecisionRail: both name the same manager.",
  },
  {
    title: "The office broker saw the tenant-wide quarterly review, including an agent of ANOTHER office",
    measured: "command-center-office@1440 (round Z): \"Your quarter … 4 closings ($1,783,900 in volume)\" — the whole brokerage's figures — and \"Who needs a hand this week\" naming an agent of a different office, under a banner saying the view covers one office.",
    fix: "app/dashboard/admin/command-center/page.tsx: the quarterly review card renders only for a tenant principal viewing the whole brokerage (seesTenantSetupChecklist). An office broker and a team lead no longer see the brokerage's quarter. A per-office quarter is not built — that is a new capability, not this fix.",
    guard: "test:wave159-qu0 C3 — the page's stripped source gates the card on tenantPrincipalView; the predicate is driven seat by seat.",
  },
  {
    title: "The office broker and the team lead were shown the tenant-wide setup checklist",
    measured: "command-center-office and -teamlead (round Z): \"Finish your setup 33% · 5 of 15 critical items configured\" with brokerage-level steps (Billing, Seats & team, Territory, QuickBooks, Zoom, the AI autonomy posture) that neither seat can complete.",
    fix: "lib/onboarding/critical-setup.ts seesTenantSetupChecklist: the commerce-admin roster minus team_lead (named subtraction), at brokerage scope only, never platform staff. page.tsx loads the setup facts only for that view.",
    guard: "test:wave159-qu0 C3 — owner, broker admin and a single-office broker see it; an office broker, a team lead, a compliance officer, an agent, platform staff and an unresolved scope do not.",
  },
  {
    title: "The \"Showing:\" line printed raw office and team ids",
    measured: "command-center-office (round Z): \"Showing: This location — office leadership grant 0000c101-…; managing broker of 0000c101-…\"; -teamlead: \"— office admin pinned to 0000c101-…; leads team 0000c201-…\".",
    fix: "app/components/layout/plain-label.ts plainScopeBasis turns each basis line into words with the office or team NAME (read for the tenant), \"an office\" / \"a team\" when no name is found, and scrubs any id left over; the page prints at most two lines, and the refusal line goes through the same words.",
    guard: "test:wave159-qu0 C1 — no UUID survives with names, without names, or in a line it has no words for (positive control: the raw basis carries UUIDs); the page no longer joins the raw basis.",
  },
  {
    title: "The page title in the top bar was truncated or hidden at desktop widths",
    measured: "agent-home@1280 (round Z): no page title at all; coaching@1440: title \"Training & C…\"; studio@1440: \"Marketing S…\". The search box and the action buttons took the row first.",
    fix: "app/components/layout/header.tsx: from 1280px the title keeps at least 8rem (below it, no floor — a floor pushed the account menu off a 390 px screen); below 1280px the decisions link is its icon and count (the name stays for screen readers) and the primary action waits for 1280px (the Command Center is in the menu); the search is narrower at md and xl but never removed; the labelled Transactions shortcut waits for 2xl; the title row clips, so the scope chip no longer paints over the search. Measured on the real Header (lane QU0 renders, \"Monthly Intelligence Report\"): title width 0 → 114 px at 1280, 57 → 216 px (whole) at 1440, 0 → 116 px at 1024, 0 → 92 px at 768; no width scrolls sideways.",
    guard: "test:wave159-qu0 C8 (class contract) and scripts/wave159-qu0-screens.ts (the real AppShell and Header at 390–1536, base and branch).",
  },
  {
    title: "An avatar with no photo was an empty grey circle",
    measured: "seller-portal@1440 (round Z): the user menu's avatar was a blank disc. PortalUserMenu passes `contact.avatar_url || \"/placeholder.svg\"`; the stock placeholder LOADS, so the fallback never showed.",
    fix: "app/components/ui/avatar.tsx: a stock placeholder or an empty src is not a photo (isRealAvatarSrc) — the image is not rendered and the fallback shows; an empty fallback draws a neutral person glyph. One rule in the primitive, so every avatar in the app benefits.",
    guard: "test:wave159-qu0 C7 — the rendered fallback with and without initials; AvatarImage draws no stock placeholder or empty src (a real photo URL is drawn — positive control).",
  },
  {
    title: "A floating launcher painted over the page and over full-screen dialogs",
    measured: "studio-gallery@1440 (round Z): the assistant's launcher (z-index 9999) sat on the last template card's caption inside the full-screen gallery dialog; on ordinary pages the last row finished its scroll underneath the launcher.",
    fix: "app/globals.css: while an aria-modal dialog or a dialog / sheet / alert-dialog / drawer overlay is open, every element marked data-floating-launcher is hidden (five launchers carry the marker). app-shell.tsx: the rights-notice footer and a launcher-clearance block now sit INSIDE the h-full page wrapper, after the page — as siblings after the wrapper they were laid out at main's first-screen height, so on any page taller than the screen the \"Copyright and licensing notice\" was drawn across the page's cards and nothing added room at the end. Measured (lane QU0 renders, a 16-card grid scrolled to its end, 1440): last card bottom 868 under a launcher whose top is 824 (covered), footer at 533 across the cards → last card bottom 747, launcher top 824 (77 px clear), footer below the cards; at 390, −56 px → 49 px clear. main keeps its bottom-nav padding.",
    guard: "test:wave159-qu0 C6 (the rule survives the Tailwind build; every launcher is marked) and C8 (footer and clearance after the page — the round-Z shape refused as a positive control); scripts/wave159-qu0-screens.ts measures the launcher's computed display (flex → none with an aria-modal dialog open) and the gap.",
  },
]

export interface ListedDefect { title: string; measured: string; where?: string }

export const DEFECTS_LISTED: ListedDefect[] = [
  {
    title: "The announcement card offers an office broker and a team lead \"Whole brokerage\" as its audience",
    measured: "command-center-office and -teamlead: \"Announce to my team\" defaults its audience to \"Whole brokerage\". (The tenant-wide setup checklist that sat beside it is fixed — 4.1.) Whether the send would reach the whole brokerage is decided by the announcement action, which this capture did not drive.",
    where: "app/dashboard/admin/command-center/team-announcement-composer.tsx (canChooseScope) — CROSS-LANE (QC1 / QA)",
  },
  {
    title: "The agent home shows two setup meters that disagree",
    measured: "agent-home@1280: \"Critical setup — 17% · 1/6 configured\" and, directly under it, \"Complete your setup 11% · 1 of 9 required steps done\" — two readiness systems for one function (CLAUDE.md §6).",
    where: "app/components/onboarding/critical-setup-meter.tsx and the setup-readiness card (getMySetupReadiness)",
  },
  {
    title: "The Marketing Studio hero says the studio is empty while the page lists four pieces of work",
    measured: "studio@1440: \"Your studio is ready for launch · Create your first campaign\" and \"Total Assets 0\" above a Command Center showing \"Everything 4\" (three newsletters and a slide deck, one awaiting approval).",
    where: "app/dashboard/marketing/studio (the hero counts campaigns/assets; the command center counts marketing_assets)",
  },
  {
    title: "AI actions on the dashboard throw instead of degrading",
    measured: "next-dev.log for one agent-home load: `generateDailyGameplan` 500 twice (copilot.ts → lib/ai/models.ts:46 \"AI_GATEWAY_API_KEY is not configured\"), `generateWeeklyPlan` 500 (the widget now says so — fixed above), and the newsletter wizard's Generate Content. With no gateway the server action throws; the client sees a 500 and the browser logs \"Failed to load resource\".",
    where: "app/actions/copilot.ts, app/actions/ai-calendar-management.ts, lib/ai/models.ts",
  },
  {
    title: "A newsletter can be previewed only after an AI draft; without AI the failure is a 4-second toast",
    measured: "newsletters / newsletter-preview: Create Newsletter → Next → Next → Generate Content; with no AI the only feedback is a toast (held on screen by hovering it for the picture). A saved issue has no preview view on this page.",
    where: "app/newsletters (wizard) — aiWriteNewsletterContent",
  },
  {
    title: "\"0 days on market\" for an active listing whose go-live date is unrecorded",
    measured: "seller-portal: \"Active · Listed Nov 4, 2026 · 0 days on market\" on Dec 14. Days on market is computed from listings.go_live_date, which the fixture leaves null, and computeDaysOnMarket turns null into 0 — an unmeasured figure shown as zero. Whether live active listings carry go_live_date is unresolved.",
    where: "lib/portal/resolve-seller-context.ts:52, app/components/portal/ListingStatsCard.tsx:80",
  },
  {
    title: "The buyer's properties dashboard reads two persona fields nothing writes, and takes an offers prop it never uses",
    measured: "PersonaPropertiesDashboard reads personaConfig.propertySearchTitle / propertySearchDescription (absent from every PersonaConfig, so it always falls back) and accepts `offers`, which it never renders — the read that carried the seller's figures to the buyer existed for no visible purpose.",
    where: "app/components/portal/PersonaPropertiesDashboard.tsx:60, :306, :1350",
  },
  {
    title: "One slide with an unknown layout takes down the whole presentation page",
    measured: "presentation (first run, 390 and 1440): \"This page hit a snag\" — `Element type is invalid … got: undefined. Check the render method of PresentationViewer`. The first fixture seeded slides with NO layout; `layoutIcons[slide.layout]` is then undefined and is rendered as a component. That fixture shape was MINE — listing-presentation-builder.ts writes only the seven known layouts — so this is not counted as a production defect; the fixture now carries the builder's shape and the page was re-captured. What remains true: the viewer has no fallback, so any slide it does not know (an older row, a layout added to the writer first) blanks every slide.",
    where: "app/dashboard/listings/presentations/[id]/presentation-viewer.tsx:104 and :140 (`layoutIcons[slide.layout] ?? FileText`, and a default case in SlideContent)",
  },
  {
    title: "The listing showings page logs an error on load",
    measured: "canary-control (agent, /dashboard/listings/<id>/showings), 390 and 1440: one console error, `[getAIShowingInsights] Error … AI_GATEWAY_API_KEY` — the server logs the missing gateway as an error to the browser console instead of degrading quietly.",
    where: "app/actions/ai-showing-management.ts:1151",
  },
  {
    title: "The help page's telephone and email contacts are buttons nested inside links",
    measured: "support (/support → /dashboard/help), 390 and 1440: the dead-control check flagged \"(555) 010-2200\" and \"hello@larkhaven.example\" — each is a <button> with no handler inside an <a href=\"tel:…\"> / <a href=\"mailto:…\">. A click works (it bubbles to the link), so the check over-counts them as dead; but a button inside a link is interactive content inside interactive content: two Tab stops for one action, and a screen reader announces a button that does nothing by itself.",
    where: "app/dashboard/help/help-client.tsx:163–168 (`<Button asChild variant=\"outline\"><a href=…>` gives one element)",
  },
]

export interface CrossLane { lane: string; file: string; title: string; measured: string; proposed: string }

export const CROSS_LANE: CrossLane[] = [
  {
    lane: "ZS + ZT",
    file: "app/dashboard/marketing/studio/components/design-studio-editor.tsx:1600 (and :1115); lib/design-studio/design-document.ts:2005",
    title: "The editor says \"Ready to export · Every check the export runs passes\" directly above \"Print check · 6 to fix before export\"",
    measured: "studio-editor@1440 (trifold): the READY TO EXPORT block reads the editor's export check (`issues` = check.errors + check.warnings, line 986), which is empty; the PRINT CHECK pill counts printQa(doc).blockers = 6. The export check does not consult the print check, so one of the two sentences is false on every design with a print blocker.",
    proposed: "One verdict: fold printQa blockers into the export check (or have the export refuse on them) so the READY line and the pill are computed from the same list; until then the READY line must not say \"every check passes\" while the pill shows blockers. (Closed after round Z: the editor's verdict now reads printQaBlockerCount — preview-harness-guard P8m; re-asserted by test:wave159-qu0 C5.)",
  },
  {
    lane: "ZS",
    file: "app/dashboard/marketing/studio/components/design-studio-editor.tsx:1662 and :2156",
    title: "The dialog's full-screen cover depends on where it is mounted, and a floating launcher paints over it",
    measured: "Fixed here in the MOUNTING file (content-command-center.tsx — see 4.1): the `fixed inset-0` dialog took a 24 px bottom margin from its parent's `space-y-6`. The editor itself still carries no guard against it, so any other mount inside a spaced column would cut it short again.",
    proposed: "Optional hardening in the editor: `m-0` on both dialog roots (lines 1662 and 2156), or portal them to document.body. Seen in the same captures: the app's floating AI launcher (also z-50, later in the DOM) paints OVER the full-screen dialog's bottom-right corner and covers a template card's caption (studio-gallery@1440) — the dialog at :1662 could take the z-[60] its own inner dialog at :2146 already uses. (Round QZ, lane QU0: the launcher half is closed app-wide — app/globals.css hides every marked launcher while an aria-modal dialog is open — so the z-index change is no longer needed for it.)",
  },
  {
    lane: "ZS",
    file: "app/dashboard/marketing/studio/components/design-studio-editor.tsx:947–949",
    title: "The gallery shows its loading spinner beside its error",
    measured: "With the studio read refused, `{!studio ? (… Loading your brand kit and templates…` still renders next to the studioError message at line 947 — \"loading\" and \"could not load\" at once.",
    proposed: "`!studio && !studioError`.",
  },
]

export const HARNESS_NOTES: string[] = [
  "**Two scratch copies of the app, never the repository.** `after` = this branch's working tree (the fixes synced in before the final run); `before` = `base-z` (4f156289a). `next dev` (Next 16.2.7, Turbopack) ran from each copy on 127.0.0.1:3111, one at a time, killed between trees.",
  "**Two config lines changed in each SCRATCH copy's next.config.ts, not in the repository:** `turbopackMemoryLimit` lowered to 3 GB, and `turbopackFileSystemCacheForDev: false` — the on-disk dev cache reached 3.7 GB on a disk with 3 GB free, and an OOM-killed write left it serving /login as 404 until the cache was deleted.",
  "**The launcher (`scripts/preview/start-dev.sh`) builds the environment from nothing (`env -i`):** `NEXT_PUBLIC_SUPABASE_URL` points at the fixture backend on 127.0.0.1:54399, the two Supabase keys are the literal stubs `preview-anon-stub` / `preview-service-stub`, no `.env.local` exists (the launcher refuses to start if one does), and `WORKFLOW_NEXT_PRIVATE_BUILT=1` stops @workflow/next from starting its esbuild watch service (1.3–1.9 GB beside a server that peaks near 10.5 GB — it was running each of the three times the box OOM-killed next-server).",
  "**The fixture backend (`scripts/preview/fixture-server.ts`) answers PostgREST from the committed schema caches:** a select or write naming a column the live table lacks is refused (42703 / PGRST204), an unhinted embed across two FKs is refused (PGRST201), a table the live cache lacks is PGRST205, single() over nothing is PGRST116, and a write outside a live CHECK vocabulary is refused 23514. Its seed is an invented multi-office brokerage, \"Larkhaven Realty Group\", plus an empty tenant, \"Quietwater Realty\", for the empty-state renders.",
  "**Row security is emulated for the TENANT only** (a session's reads are confined to its brokerage_id); the service key reads everything, as live. Finer live policies are not emulated — see the blind spots.",
  "**Memory policy, measured on a 14.3 GB cgroup:** next-server reaches ~10 GB compiling one dashboard route from cold, and stays flat across widths of a route it has compiled. The driver restarts it before every NEW route once it holds ≥ 8 GB, and between widths of a compiled route only at ≥ 11.5 GB. One headless Chromium at a time; it is relaunched if it dies.",
  "**The keyboard walk was corrected twice mid-lane, and a count moved.** The first walk reported focus \"stuck\" (one element four presses running) on command-center-owner at 360/390/768, command-center-office, studio, newsletters and studio-create-choice at 390. Two probes walked the owner's page Tab by Tab and found two causes, neither a trap: (1) past the page's last control Tab reaches the Next dev overlay (`<nextjs-portal>`, dev only) and the document, alternating; (2) the Coverage card's `<input type=\"date\">` takes FOUR presses — month, day, year, picker — with one activeElement (stops 56–59 at 390). A third flaw sat under both: the walk keyed a stop by label + tag + top, so four distinct same-row controls with the same label would also read as one. The walk now keys the ELEMENT (a WeakMap, no DOM change), ends at the overlay or a wrap, counts one element's consecutive presses as one stop and calls focus stuck only after eight, and records `walk: 2`. Every critical screen was re-captured with it; first-walk figures on the other pages are marked † (stop count an upper bound, ring share a lower bound) and their \"stuck\" flag is not reported. Fewer findings: the flag was accusing live code. The same probe found the unnamed controls fixed in 4.1.",
  "**Every image is stamped** with the label, the tree, the page, the width and the persona in a strip ADDED above the screenshot (the app's own pixels are not covered). The strip WRAPS (scripts/preview/stamp.ts): the first cut drew one line, which ran off a 360/390 image and cut the label to \"running app · fixture backend (not the live databa…\"; every capture taken with it was re-stamped (scripts/preview/restamp.ts cut the old 30 px strip and drew the wrapped one; the manifest records each strip's height as `labelPx`). The Next dev-mode issue badge is hidden before each picture — it is the dev server's, not the app's.",
]

export const BLIND_SPOTS: string[] = [
  "**Not the live database.** The figures on every page are fixture figures; a screen that is right here can still be wrong against live rows (missing columns are refused, so a page that reads a column the live table lacks DOES fail here as it would live).",
  "**Live row-level security is not emulated beyond the tenant.** A page that relies on a finer policy (an agent seeing only their own contacts, a team lead their team) shows what the APP filters, not what Postgres would also refuse. The role differences in the Command Center captures are therefore the application's gates, which is what they claim to be.",
  "**No AI, no provider.** Every model call fails closed (no gateway key); every provider call is refused by the egress tripwire. Screens are graded on what they show when those are absent — which is the honest state of this harness, not of production.",
  "**Dev mode, not a production build.** Hydration warnings and the Next dev overlay exist only in dev; a production build may differ in timing and in what it logs. The browser runs in America/New_York while the server runs in UTC (as on Vercel), so a date rendered on both sides can mismatch — the seller portal's listing date was that class (fixed, P8g).",
  "**The keyboard check presses Tab at most 60 times from the top** (\"57 stops+\" means the order is longer — a date input's segments take presses but count as one stop) and looks for the plan's named primary actions; a primary action deeper than that, or not named in the plan, is not judged. Pages with no named primary action report \"—\". A visible ring is `:focus-visible` with an outline or a box-shadow; a focus style drawn some other way (a background change only) reads as no ring, and a resting box-shadow that does not change on focus reads as a ring (so for such elements the share is an upper bound). **The walk never measured the shell's skip link:** it clicks at (1,1) to drop any focus first, which moves Chrome's focus starting point past the first element — so on dashboard pages it starts at the sidebar or the header, not at \"Skip to main content\" (app/components/layout/app-shell.tsx:218), and a primary action reported \"not reached\" (the Studio's \"Design Studio\" at 1440) may be one Enter on the skip link away.",
  "**Dead-control detection** flags a button with no click handler React exposes, no href and no form; controls wired by delegation can read as dead (the Design Studio print-check \"Fix:\" rows are buttons rendered into an HTML string and wired by delegation — they are counted, and are not dead). A button inside a link also reads as dead though a click reaches the link (the help page's telephone and email contacts — listed for the nesting itself).",
]
