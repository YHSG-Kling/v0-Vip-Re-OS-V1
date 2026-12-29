/**
 * RoleGateNotice — the honest in-place answer to "this seat may not open this
 * surface", for a page a role's NAVIGATION links to.
 *
 * Lane 89D (wave 89 production walkthrough). The pattern is the one the
 * walkthrough already ruled for /dashboard/settings/usage: a nav entry that
 * lands on `redirect("/dashboard")` is "a click that appeared to do nothing"
 * (app/dashboard/settings/usage/page.tsx:31-53). Bouncing without saying why
 * was the defect there; this component is that page's notice generalised so
 * the next surface does not inline a fifth copy of the same three sentences.
 *
 * Server-safe (no hooks) — a server page returns it in place of the redirect.
 * It never widens access: the page's gate decides, this only says so.
 *
 * WAVE 159 round QZ (lane FC — the review: "two small <p> lines in the top-left of an otherwise blank page; no heading; the next
 * step is a small inline underlined word"). It is now the centred card SurfaceState below already draws: the page's <h1>, one
 * sentence saying who the surface is for, and ONE primary button at least 44 px tall to the person's own work. It marks itself
 * `data-role-gate`, and app/globals.css hides the header's scope chip while one is on the page — a chip reading "Your own work"
 * above a page that shows none of it was the second half of the finding.
 */
import Link from "next/link"
import type { ReactNode } from "react"

export function RoleGateNotice({
  surface,
  audience,
  fallbackHref = "/dashboard",
  fallbackLabel = "dashboard",
  viewerRole = null,
  elsewhere = null,
}: {
  /** What the page is, in the user's words ("the Intelligence Center"). */
  surface: string
  /** Who the surface is for ("your broker, brokerage admins and compliance officer"). */
  audience: string
  fallbackHref?: string
  /** The destination's name, as the button says it: "Go to your {fallbackLabel}". */
  fallbackLabel?: string
  /** The viewer's role in words ("Agent"), from the SESSION — the heading names it (wave 159 round QZ, lane FR-A — the review:
   *  "the denial says not open to your role but never names the role"). Omitted: "your role", as before. */
  viewerRole?: string | null
  /** Where the viewer's own version of this surface's work lives, one clause ("your approvals are under Approvals in the menu")
   *  — said in the same sentence, never a second button. */
  elsewhere?: string | null
}) {
  return (
    // Anchored near the top of the page, not centred in it (wave 159 round QZ, fix lane FQ1): inside a main stretched to the
    // sidebar's height (2,788px on the agent's Command Center at 1440) a vertically centred card landed at y≈840–1100, below the
    // first screen, so the page read as blank.
    <div data-role-gate="" className="flex items-start justify-center px-4 pb-10 pt-12 sm:pt-20">
      <section
        aria-labelledby="role-gate-title"
        className="mx-auto w-full max-w-lg space-y-3 rounded-panel border border-border bg-card p-6 text-center shadow-panel sm:p-8"
      >
        <h1 id="role-gate-title" className="text-title font-semibold text-foreground">
          {surface} is not open to {viewerRole ? `the ${viewerRole} role` : "your role"}
        </h1>
        <p className="text-sm text-muted-foreground">It is open to {audience}. Your own work is on your {fallbackLabel}{elsewhere ? `, and ${elsewhere}` : ""}.</p>
        <div className="pt-2">
          <Link
            href={fallbackHref}
            className="inline-flex min-h-touch items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Go to your {fallbackLabel}
          </Link>
        </div>
      </section>
    </div>
  )
}

// ─── THE FIVE SHARED STATES (wave 158, lane 158K) ────────────────────────────────────────────────────────────────────
//
// Directive 158K: "coherent empty / loading / error / held / unknown states". There was no shared state component —
// six pages each carried a private `EmptyState` (briefing, operations, twin studio, embeds, neighborhood report, portal
// messages) and every other page inlined its own sentence. This module already holds the platform's ONE honest
// in-place notice (RoleGateNotice above), is server-safe (no hooks) and sits on ~30 app entries' graphs, so the states
// live HERE rather than in a new module (the app import budget is full — COMMON-BRIEF §1.9).
//
// The rules the type enforces, so a page cannot ship the defects the directive names:
//   · every state except `loading` names the NEXT ACTION (`next`) — a dead end is not a state;
//   · `held` and `unknown` are their own kinds, never `error` and never `empty`: "an owner has not recorded the License"
//     and "we could not read it" must not look like "there is nothing here" or like a fault;
//   · colours come from the semantic tokens in app/globals.css (text-held, text-unknown, …), never a hard-coded value;
//   · the action is a real link at least 44 px tall (min-h-touch).
export type SurfaceStateKind = "empty" | "loading" | "error" | "held" | "unknown"

/** The kind's plain label (screen readers and the small caption above the sentence). */
export const SURFACE_STATE_LABEL: Record<SurfaceStateKind, string> = {
  empty: "Nothing here yet",
  loading: "Loading",
  error: "Something went wrong",
  held: "On hold",
  unknown: "Not known yet",
}

/** The semantic token each kind is drawn with (app/globals.css). */
export const SURFACE_STATE_TONE_CLASS: Record<SurfaceStateKind, string> = {
  empty: "text-muted-foreground",
  loading: "text-muted-foreground",
  error: "text-destructive",
  held: "text-held",
  unknown: "text-unknown",
}

type SurfaceStateNext = { label: string; href: string }
export type SurfaceStateProps =
  | { kind: "loading"; title?: string; detail?: string; next?: never }
  | { kind: Exclude<SurfaceStateKind, "loading">; title: string; detail?: string; next: SurfaceStateNext }

export function SurfaceState(props: SurfaceStateProps) {
  const { kind } = props
  const title = props.title ?? SURFACE_STATE_LABEL[kind]
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      aria-busy={kind === "loading" ? true : undefined}
      data-surface-state={kind}
      className="mx-auto max-w-lg space-y-2 rounded-lg border border-border p-6 text-center"
    >
      <p className={`text-caption font-medium uppercase tracking-wide ${SURFACE_STATE_TONE_CLASS[kind]}`}>{SURFACE_STATE_LABEL[kind]}</p>
      {kind === "loading" && !props.title ? null : <p className="text-body font-medium text-foreground">{title}</p>}
      {props.detail ? <p className="text-sm text-muted-foreground">{props.detail}</p> : null}
      {props.next ? (
        <Link href={props.next.href} className="inline-flex min-h-touch items-center justify-center rounded-md px-3 font-medium text-primary underline underline-offset-2">
          {props.next.label}
        </Link>
      ) : null}
    </div>
  )
}

// ─── NOTHING TO SHOW YET — the one compact strip (wave 159 round QZ pass 7, lane UA) ──────────────────────────────────
//
// The review of the agent home (scores-p6, S1): about 7 of its ~20 cards carried no fact — a whole card each for "Run first
// scan", "Run first forecast", an empty check-circle, an empty person icon and "No upcoming events", and the AI-planning-off
// sentence said twice. The rule is the rules-2 one: a card that would hold one line of "nothing" collapses to a ROW. Those
// rows sit together in ONE strip — the thing's name, one plain line saying why there is nothing, and its one step where there
// is one. Server-safe like the states above (no hooks). The rules the callers keep:
//   · a card that HAS something renders as itself, never here;
//   · a read that was REFUSED is never a row here — it stays a card of its own that says it could not be read ("nobody
//     checked" must not read as "nothing to show");
//   · every capability the card offered is still offered: its one step is on its row.

/** One row of the strip: what it is, the one line saying why there is nothing yet, and at most one step. */
export interface QuietRow {
  title: string
  line: string
  action?: { label: string; href: string }
}

/** One row. `actionNode` is a step that is not a link (a card's own "Run first scan" button, with its handler). */
export function NotRunningRow({ title, line, action, actionNode }: QuietRow & { actionNode?: ReactNode }) {
  return (
    <li data-quiet-row="" className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <p className="min-w-0 text-sm leading-snug">
        <span className="font-medium text-foreground">{title}</span>
        <span className="text-muted-foreground"> — {line}</span>
      </p>
      {action ? (
        <Link href={action.href} className="inline-flex min-h-touch shrink-0 items-center self-start text-sm font-medium text-primary underline-offset-2 hover:underline sm:self-auto">
          {action.label} →
        </Link>
      ) : null}
      {actionNode ? <div className="shrink-0 self-start sm:self-auto">{actionNode}</div> : null}
    </li>
  )
}

/** The strip the rows sit in. The caller draws it only when it holds at least one row. */
export function NothingToShowYetStrip({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="nothing-to-show-yet" data-nothing-to-show-yet="" className="rounded-panel border border-border bg-card p-4 shadow-panel sm:p-5">
      <h2 id="nothing-to-show-yet" className="text-base font-semibold text-foreground">Nothing to show yet</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">These fill in on their own once they have something to show.</p>
      <ul className="mt-3 divide-y divide-border">{children}</ul>
    </section>
  )
}
