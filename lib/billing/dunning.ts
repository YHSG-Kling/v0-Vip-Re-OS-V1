// lib/billing/dunning.ts
// ─────────────────────────────────────────────────────────────────────────────
// DUNNING — past-due payment RECOVERY, the half of the money loop the paywall
// alone can't close. Today a failed payment produced ONE webhook notification
// and then silence: the tenant hit the paywall at next login and nobody followed
// up. This is the follow-up: a pure escalation ladder (day 0 → 3 → 7 → 14) that
// nudges the tenant admin toward the billing page, each step sent EXACTLY ONCE
// per past-due episode (platform_dunning_events is the dedupe + audit spine).
// Honest mechanics: in-app notification always; email only when SendGrid creds
// exist (creds-gated, never faked). Nothing here suspends an account — the
// paywall (billing-access) already gates access; dunning is the communication.

import { TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
// The grace length, the day count and the episode anchor are PURE and also read
// by the paywall; they live in the leaf lib/billing/past-due-clock.ts so the
// paywall (and through it proxy.ts) never imports this file's sweep — whose
// lazy @/lib/providers/messaging import webpack compiles into every bundle that
// reaches here. Re-exported so every existing importer keeps asking dunning.
import { PAST_DUE_GRACE_DAYS, daysBetween, episodeAnchor } from "./past-due-clock"
export { PAST_DUE_GRACE_DAYS, daysBetween, episodeAnchor }

export interface DunningStep {
  step: number
  /** Days past due before this step fires. */
  afterDays: number
  subject: string
  /** Body template — {brokerage} and {amount} substituted. */
  body: string
}

// TOMBSTONE (wave 100D): PAST_DUE_GRACE_DAYS moved verbatim, doc included —
// survivor lib/billing/past-due-clock.ts:36 (imported + re-exported above).

// The ladder. Tone escalates but stays factual — no fabricated deadlines; the
// day-14 step states the real consequence (access already restricted + Stripe
// retries eventually cancel).
export const DUNNING_LADDER: DunningStep[] = [
  {
    step: 1, afterDays: 0,
    subject: "Payment issue on your {brokerage} subscription",
    body: "A recent payment for {brokerage} didn't go through{amount}. This is usually an expired or declined card — you can update your payment method in a minute from your billing page. Your data is safe and nothing has been deleted.",
  },
  {
    step: 2, afterDays: 3,
    subject: "Reminder: {brokerage} subscription payment still failing",
    body: "We still couldn't collect payment for {brokerage}{amount}. Stripe retries automatically, but the fastest fix is updating the card on your billing page. If something looks wrong on our side, reply and platform support will dig in.",
  },
  {
    step: 3, afterDays: PAST_DUE_GRACE_DAYS,
    subject: "One week past due — {brokerage} access is restricted",
    body: "It's been a week since the payment for {brokerage} failed{amount}. Sign-ins now route to the billing page until payment is restored. Everything — contacts, deals, history — is intact and waiting.",
  },
  {
    step: 4, afterDays: 14,
    subject: "Final notice: {brokerage} subscription will cancel",
    body: "Payment for {brokerage} has been failing for two weeks{amount}. When Stripe exhausts its retries the subscription cancels automatically. Update the payment method today to keep the account active — or contact support if you're winding down and want a data export.",
  },
]

// TOMBSTONE (wave 100D): daysBetween moved verbatim — survivor
// lib/billing/past-due-clock.ts:43 (imported + re-exported above).

/**
 * PURE: given how many days a subscription has been past due and which steps
 * were already sent THIS episode, the single next step due — or null. Never
 * skips a rung mid-episode is deliberately NOT enforced: if a sweep was down
 * for days, the highest due unsent step fires (the tenant gets the current
 * truth, not a stale drip backlog).
 */
export function planNextDunningStep(daysPastDue: number, sentSteps: number[]): DunningStep | null {
  const due = DUNNING_LADDER.filter((s) => daysPastDue >= s.afterDays && !sentSteps.includes(s.step))
  if (due.length === 0) return null
  return due[due.length - 1]
}

/** PURE: render a step's subject/body for a tenant. amountCents null → clause omitted. */
export function composeDunningMessage(
  step: DunningStep, brokerageName: string, amountCents: number | null,
): { subject: string; body: string } {
  const amount = amountCents && amountCents > 0
    ? ` (${"$" + (amountCents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })})`
    : ""
  const sub = (t: string) => t.split("{brokerage}").join(brokerageName).split("{amount}").join(amount)
  return { subject: sub(step.subject), body: sub(step.body) }
}

// TOMBSTONE (wave 100D): episodeAnchor moved verbatim — survivor
// lib/billing/past-due-clock.ts:52 (imported + re-exported above).

export interface DunningSweepResult {
  pastDueCount: number
  stepsSent: number
  emailed: number
  errors: number
}

/**
 * Sweep every past-due subscription: compute the episode anchor, dedupe against
 * platform_dunning_events since the anchor, send the next due step (in-app to
 * the tenant's billing admins always; email best-effort via the canonical
 * provider sender when creds exist), and record the event.
 */
export async function runDunningSweep(svc: any, now: Date = new Date()): Promise<DunningSweepResult> {
  const result: DunningSweepResult = { pastDueCount: 0, stepsSent: 0, emailed: 0, errors: 0 }
  const { data: subs, error: subsError } = await svc
    .from("subscriptions")
    .select("id, brokerage_id, status, updated_at")
    // 'unpaid' was a rider here: subscriptions.status admits
    // active|past_due|cancelled|trialing|paused, and lib/billing/stripe-status.ts
    // normalizes Stripe's 'unpaid' to 'past_due' before anything is stored — so no
    // row has ever carried it. Harmless inside an .in(), and exactly the kind of
    // dead literal that teaches the next reader a state exists when it cannot.
    .eq("status", "past_due")
    .limit(500)
  if (subsError) {
    console.error("[dunning] past-due read refused — nothing swept:", subsError.message)
    result.errors += 1
    return result
  }

  for (const sub of (subs ?? []) as Array<{ id: string; brokerage_id: string; status: string; updated_at: string | null }>) {
    result.pastDueCount += 1
    try {
      // Every read is read (wave 160 F2c): a refused prior-events read looks like "nothing sent yet" and re-sends a step.
      const [{ data: invoices, error: invoicesError }, { data: brk, error: brkError }] = await Promise.all([
        svc.from("billing_invoices").select("invoice_date, due_date, amount_cents, status")
          .eq("brokerage_id", sub.brokerage_id).eq("status", "open")
          .order("invoice_date", { ascending: true }).limit(10),
        svc.from("brokerages").select("name, email").eq("id", sub.brokerage_id).maybeSingle(),
      ])
      if (invoicesError || brkError) throw new Error(`read refused: ${(invoicesError ?? brkError)!.message}`)
      const open = (invoices ?? []) as Array<{ invoice_date: string | null; due_date: string | null; amount_cents: number | null }>
      const anchor = episodeAnchor(sub, open)
      if (!anchor) continue
      const daysPastDue = daysBetween(anchor, now.toISOString())

      const { data: priorEvents, error: priorError } = await svc
        .from("platform_dunning_events").select("step, created_at")
        .eq("subscription_id", sub.id).gte("created_at", anchor)
      if (priorError) throw new Error(`sent-step read refused: ${priorError.message}`)
      const sentSteps = ((priorEvents ?? []) as Array<{ step: number }>).map((e) => e.step)

      const step = planNextDunningStep(daysPastDue, sentSteps)
      if (!step) continue

      const brokerageName = (brk as any)?.name ?? "your brokerage"
      const amountCents = open[0]?.amount_cents ?? null
      const msg = composeDunningMessage(step, brokerageName, amountCents)

      // In-app to the tenant's billing admins — THE roster of who may obligate the brokerage to pay
      // (subscription, seats): TENANT_COMMERCE_ADMIN_USER_TYPES (lib/auth/resolve-user-role.ts, CLAUDE.md
      // §4 — spread the Set, never retype it). Wave 100 (lane 100C, 99A open item 2): this was the literal
      // ["broker","admin"], so a broker_owner / broker_admin / team_lead billing owner was never told the
      // card failed. compliance_officer is excluded by the roster itself (reads the books, never pays).
      const { data: admins, error: adminsError } = await svc
        .from("users").select("id, email")
        .eq("brokerage_id", sub.brokerage_id)
        .in("user_type", [...TENANT_COMMERCE_ADMIN_USER_TYPES]).limit(20)
      if (adminsError) throw new Error(`billing-admin read refused: ${adminsError.message}`)
      const adminRows = (admins ?? []) as Array<{ id: string; email: string | null }>
      if (adminRows.length > 0) {
        const { error: notifyError } = await svc.from("notifications").insert(adminRows.map((a) => ({
          user_id: a.id, brokerage_id: sub.brokerage_id, type: "billing_dunning",
          title: msg.subject.slice(0, 200), body: msg.body.slice(0, 480),
          entity_type: "subscription", entity_id: sub.id, priority: "high",
          channel: "in_app", is_read: false,
        })))
        if (notifyError) console.warn("[dunning.ts] notifications insert refused — the bell will not ring:", notifyError.message)
      }

      // Email best-effort — canonical provider sender, SendGrid-gated (honest no-op without creds).
      let channel = "in_app"
      if (process.env.SENDGRID_API_KEY) {
        try {
          const { sendEmail } = await import("@/lib/providers/messaging")
          const to = adminRows.map((a) => a.email).filter(Boolean) as string[]
          const target = to[0] ?? (brk as any)?.email
          if (target) {
            const sent = await sendEmail({ to: target, subject: msg.subject, html: `<p>${msg.body}</p>` })
            if (sent.success) { channel = "email"; result.emailed += 1 }
          }
        } catch { /* best-effort — the in-app notification already landed */ }
      }

      // The dunning event row is what marks this step SENT; a refused insert means
      // the next run re-sends the same step. Count it as an error, never as sent.
      const { error: dunningErr } = await svc.from("platform_dunning_events").insert({
        brokerage_id: sub.brokerage_id, subscription_id: sub.id,
        step: step.step, channel, detail: msg.subject.slice(0, 300),
      })
      if (dunningErr) {
        console.error(`[dunning] platform_dunning_events insert refused for subscription ${sub.id} step ${step.step}: ${dunningErr.message}`)
        result.errors += 1
        continue
      }
      result.stepsSent += 1
    } catch (err) {
      console.error(`[dunning] subscription ${sub.id} skipped this run:`, (err as Error)?.message)
      result.errors += 1
    }
  }
  return result
}
