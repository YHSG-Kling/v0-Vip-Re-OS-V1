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
 */
import Link from "next/link"

export function RoleGateNotice({
  surface,
  audience,
  fallbackHref = "/dashboard",
  fallbackLabel = "dashboard",
}: {
  /** What the page is, in the user's words ("the Intelligence Center"). */
  surface: string
  /** Who the surface is for ("your broker, brokerage admins and compliance officer"). */
  audience: string
  fallbackHref?: string
  fallbackLabel?: string
}) {
  return (
    <div className="p-6 max-w-lg space-y-2">
      <p className="text-sm font-medium">{surface} is a brokerage-level surface</p>
      <p className="text-sm text-muted-foreground">
        It is visible to {audience}. Your own work is on your{" "}
        <Link href={fallbackHref} className="text-primary underline underline-offset-2">
          {fallbackLabel}
        </Link>
        .
      </p>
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
