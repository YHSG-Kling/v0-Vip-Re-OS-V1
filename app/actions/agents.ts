"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// resolveUserOffice / pickUserOffice / isBrokerageFinanceAdmin / resolveTenantPrincipalTeamLead were imported here for
// addAgentCommission and addAgentExpense only. Both were retired in wave 27 (tombstones below); their survivors import
// what they need themselves, so the imports went with them.
import { ensureAgentCapWindow } from "@/lib/commission/cap-resolver"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
// A new `agents` row invalidates any memoized "this user has no agent record" answer.
import { invalidateAgentIdentity } from "@/lib/kernel/agent-identity-resolver"
import { TRANSACTION_STATUSES, isInEscrow } from "@/lib/transactions/transaction-status"
import { loadOwnCommissionTotals, type OwnCommissionTotals } from "@/lib/finance/commission-leak-policy"

/** The live "in escrow" status set, derived through the canonical predicate rather than a
 *  second hand-copy of the array — isInEscrow stays the one place that decision is made. */
const IN_ESCROW_STATUSES = TRANSACTION_STATUSES.filter(isInEscrow)

/** Roles allowed to administer OTHER people's agent records / brokerage rollups. */
// ==================== AGENT CRUD ====================

/**
 * THE BROKERAGE ROSTER.
 *
 * MERGE from the dashboard-data lane (wave 13). `hooks/use-dashboard-data.ts`
 * names this function as the survivor for the `agents` type, and the endpoint it
 * replaces held two properties this one lacked. Both are carried here BEFORE
 * that lane is removed, because a deletion that drops capability is the mistake
 * this whole burn-down exists to avoid.
 *
 *   · THE TENANT IS DERIVED, NOT ACCEPTED. `brokerageId` was an OPTIONAL
 *     CALLER-SUPPLIED argument, and omitting it dropped the filter entirely.
 *     RLS on `agents` confines the read to the caller's brokerage
 *     (`agents_read_brokerage`), so this was never the cross-tenant leak it
 *     looks like — verified against the live policy rather than assumed. It was
 *     still a filter the caller could choose not to apply, and a tenant boundary
 *     that depends on the caller passing an argument is not a boundary. It is
 *     now resolved from the session and the parameter is gone.
 *   · A ROSTER IS NOT PUBLIC WITHIN THE TENANT. The endpoint restricted it to
 *     broker / admin / superadmin; this had no role gate at all. The one real
 *     caller is an ADMIN page (app/dashboard/admin/phone-settings), so the gate
 *     costs no working surface — checked before adding it.
 *
 * Returns a discriminated result rather than a bare array: `[]` had to mean
 * "no agents", "you may not see this" and "the read was refused" all at once,
 * and supabase-js resolves a refused query, so the caller could not tell them
 * apart even in principle.
 */
export async function getAgents(): Promise<
  { ok: true; agents: unknown[] } | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Not authenticated" }
  if (!ctx.brokerageId) return { ok: false, error: "Your account is not linked to a brokerage yet." }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { ok: false, error: "Only brokers / admins / team leads can view the full agent roster." }
  }

  const supabase = await createClient()
  // `users` HAS NO `name` AND NO `avatar_url` (verified against
  // information_schema), so PostgREST rejected this ENTIRE query and the roster
  // has never rendered — the port-in picker on /dashboard/admin/phone-settings
  // looked like a brokerage with no agents. A person's name lives on `users` as
  // first_name/last_name; agents_user_id_fkey is the ONLY FK from agents to
  // users, so the embed is an OBJECT.
  const { data, error } = await supabase
    .from("agents")
    .select(`
      *,
      user:users(id, first_name, last_name, email, phone)
    `)
    .eq("brokerage_id", ctx.brokerageId)
    .eq("is_active", true)
    .order("created_at", { ascending: false })

  if (error) {
    console.error("[getAgents] roster read refused:", error.message)
    return { ok: false, error: `Could not load the agent roster: ${error.message}` }
  }

  // Flattened to the shape the caller already consumes (`user.name`), so no
  // consumer changes — but the value is now real. There is no live equivalent of
  // the old `user.avatar_url`: an agent's photo is `agents.photo_url` (what the
  // profile editor writes) falling back to `profile_image_url`, and `*` already
  // returns both, so the key is dropped rather than faked.
  const agents = (data ?? []).map((row: any) => {
    const u = row?.user ?? null
    return {
      ...row,
      user: u
        ? { ...u, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || null }
        : null,
    }
  })

  return { ok: true, agents }
}

/**
 * MAY THE CALLER READ THIS AGENT'S MONEY?
 *
 * Their own, always. Anyone else's, only as a broker / admin / team lead in the
 * SAME brokerage. `agent_commissions` and `business_expenses` are both
 * brokerage-scoped by RLS (verified against the live policies), so the exposure
 * was never cross-tenant — but INSIDE a brokerage the agent id came straight
 * from the caller with no ownership check, so one agent could read a colleague's
 * commission and expense ledgers by passing their id. Pay is not team-readable.
 *
 * ── TWO ANSWERS OVER ONE TABLE: REPORTED, DELIBERATELY NOT RESOLVED HERE ─────
 *
 * This gate asks isAdminOrBroker (TENANT_ADMIN_USER_TYPES — team_lead INCLUDED),
 * while every MONEY path over business_expenses asks isBrokerageFinanceAdmin
 * (the same roster MINUS team_lead): app/actions/financials.ts#exportCommissionsCSV,
 * #exportExpensesCSV, #attachExpenseReceipt, and #logScopedExpense — which is
 * where the retired addAgentExpense's other-agent branch now lives. Two
 * spellings of "who may touch this table" is normally the §6 defect, so the
 * mismatch was checked against the live database rather than reconciled on sight.
 *
 * MEASURED, live (policy `business_expenses_tenant`, 2026-08-21):
 *   USING (can_read_tenant_financials()
 *          OR (has_brokerage_access(brokerage_id) AND can_read_agent_books(agent_id)))
 *
 * public.can_read_agent_books(target_agent_id), quoted IN FULL — an earlier draft
 * of this note quoted only the last disjunct and presented it as the definition,
 * which made the comparison below look tidier than the database actually is:
 *   select can_read_tenant_financials()
 *       or can_read_brokerage_books()
 *       or (target_agent_id is not null and target_agent_id = current_user_agent_id())
 *       or (target_agent_id is not null
 *           and current_user_led_team_id() is not null
 *           and agent_team_id(target_agent_id) = current_user_led_team_id());
 * and public.can_read_brokerage_books() is user_type/grant in
 *   ('admin','broker','broker_owner','broker_admin','compliance_officer').
 *
 * So the DATABASE does already admit a team lead to expense READS — but only for
 * the members of the team they actually LEAD. The two sets DIVERGE IN BOTH
 * DIRECTIONS, and saying "this gate agrees with RLS" would be an overstatement:
 *
 *   · THIS GATE IS WIDER for one shape: isAdminOrBroker admits a team_lead for
 *     ANY agent in the brokerage, while RLS admits them only for their own team.
 *     That is CONTAINED, not open — both readers on this rail run on the RLS
 *     client AND pin the tenant (getAgentExpenses:829, getAgentCommissions), so a
 *     team lead naming a non-team colleague gets an empty result, not a ledger.
 *     It is a false success over an empty set, which is ugly, not a leak.
 *   · RLS IS WIDER for another: can_read_brokerage_books admits
 *     `compliance_officer`, which isAdminOrBroker does not. The app refuses
 *     someone the database would allow — the fail-closed direction (CLAUDE.md §4).
 *
 * The narrower finance roster is correct where it is used — those are WRITES and
 * EXPORTS, and the RLS WITH CHECK on the same policy is `is_brokerage_finance_admin()
 * OR agent_id = current_user_agent_id()`, which is exactly the narrower set. One
 * table, two questions, two answers ON PURPOSE: read-with-your-team vs.
 * write-and-extract.
 *
 * The owner's wave-15 ruling names EXPORT ("user should only be able to export
 * their own expenses; brokerages' admins and owner can export their brokerages'
 * expenses") and is enforced at app/actions/financials.ts#exportExpensesCSV.
 * Narrowing THIS function to the finance roster would revoke a team lead's
 * existing in-app VIEW of their own team's books — behaviour the ruling does not
 * reach, and behaviour RLS would still permit — so it is REPORTED to the wave and
 * left as it stands rather than changed under cover of an export fix.
 */
async function requireAgentLedgerAccess(
  agentId: string,
): Promise<{ ok: true; brokerageId: string } | { ok: false; error: string }> {
  if (!isValidUUID(agentId)) return { ok: false, error: "Invalid agent ID" }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Not authenticated" }
  if (!ctx.brokerageId) return { ok: false, error: "Your account is not linked to a brokerage yet." }
  if (ctx.agentId === agentId) return { ok: true, brokerageId: ctx.brokerageId }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { ok: false, error: "You can only view your own commissions and expenses." }
  }
  // A broker/admin may look at their OWN brokerage's agents, not an id from
  // anywhere. The agents row is the thing that carries the tenant.
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  if (error) return { ok: false, error: `Could not verify that agent: ${error.message}` }
  if (!data || data.brokerage_id !== ctx.brokerageId) {
    return { ok: false, error: "That agent is not in your brokerage." }
  }
  return { ok: true, brokerageId: ctx.brokerageId }
}

// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `getAgentById` deleted.
// SURVIVORS: app/actions/admin/agent-360.ts:getAgent360Action and
// app/actions/admin/agent-profile.ts:getAgentProfileForUserAction — the
// admin-gated agent detail reads wired at
// app/dashboard/admin/users/[userId]/page.tsx:7-8. This twin returned the
// full agent row WITH commissions and expenses embeds to any authenticated
// caller holding an agents.id (commission is off agent-facing display, §5),
// and a stripped-source census found zero callers outside the
// the actions barrel (app/actions/index, deleted this wave) barrel, which itself has zero importers. Nothing
// merged: the survivors carry richer, gated versions of every embed.

/**
 * Provision the missing `agents` domain record for a user who already exists in
 * the brokerage. This is the writer behind the "Domain record missing" banner on
 * /dashboard/admin/users — until now that banner told an admin to "edit and save
 * to trigger automatic repair", and nothing on the page could actually create the
 * row for SOMEONE ELSE (ensureAgentContextInPlace only ever heals the CALLER).
 *
 * Verified against the live schema and policies before this was wired:
 *   • agents.brokerage_id is NOT NULL — it is stamped AT the insert, from the
 *     caller's SESSION. It was previously accepted from the caller
 *     (`agentData.brokerage_id ?? ctx.brokerageId`), which let any caller plant a
 *     row in another tenant.
 *   • RLS policy `agents_insert_own` is WITH CHECK (user_id = auth.uid()), so an
 *     admin creating a record for a DIFFERENT user is refused outright by the
 *     request-scoped client. The insert therefore runs on the service client —
 *     and because the service client bypasses RLS, the tenant + role checks below
 *     are the boundary, done explicitly and before the write.
 *   • agents_user_id_key is UNIQUE (user_id) — a second call is refused with a
 *     sentence rather than a raw 23505.
 */
export async function createAgent(agentData: {
  user_id: string
  license_number?: string
  license_state?: string
  license_expiry?: string
  commission_split?: number
  cap_amount?: number
  team_id?: string
}) {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { error: "Not authenticated" }
  if (!ctx.brokerageId) return { error: "Your account is not linked to a brokerage yet." }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { error: "Only brokers / admins / team leads can create agent records." }
  }
  if (!isValidUUID(agentData.user_id)) return { error: "A valid user is required." }

  const svc = createServiceClient()

  // The target user must already exist AND live in the CALLER's brokerage.
  // users.id and agents.id are distinct id spaces — this resolves between them,
  // it never substitutes one for the other.
  const { data: targetUser, error: userErr } = await svc
    .from("users")
    .select("id, brokerage_id")
    .eq("id", agentData.user_id)
    .maybeSingle()
  if (userErr) {
    console.error("Error resolving target user:", userErr)
    return { error: userErr.message }
  }
  if (!targetUser) return { error: "That user does not exist." }
  if (targetUser.brokerage_id !== ctx.brokerageId) {
    return { error: "That user is not in your brokerage." }
  }

  // REACH (wave 159, lane 159A4). The roster gate above admits a team lead and an office broker to the whole tenant; the seat
  // they create an agent record for must be one they oversee (a team lead's own team, an office broker's offices — the users.id
  // form of the one record rule, which reads the person's own team and office pin), and the team the record is pinned to must
  // be one they may change. Asked BEFORE the existing-record probe, the team read and the write.
  const { assertOverseesAgentWork, resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const viewer = { userId: ctx.userId ?? "", brokerageId: ctx.brokerageId, userType: ctx.userType }
  const reach = await assertOverseesAgentWork(svc, viewer, agentData.user_id, "agent record")
  if (!reach.ok) return { error: reach.error }

  // TENANT-SCOPED PROBE. The check above already proves this user belongs to the
  // caller's brokerage, so an unscoped read here could not actually leak — but
  // that safety lives in a DIFFERENT statement, and a reader (or a scanner)
  // cannot see it from here. Cross-tenant reads have to be impossible by
  // construction, not by the continued presence of an earlier guard.
  const { data: existing, error: existingErr } = await svc
    .from("agents")
    .select("id")
    .eq("user_id", agentData.user_id)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (existingErr) {
    console.error("Error checking for an existing agent record:", existingErr)
    return { error: existingErr.message }
  }
  if (existing) return { error: "That user already has an agent record." }

  // A team, if named, must belong to the same brokerage.
  if (agentData.team_id) {
    if (!isValidUUID(agentData.team_id)) return { error: "That team id is not valid." }
    const { data: team, error: teamErr } = await svc
      .from("teams")
      .select("id, brokerage_id, location_id")
      .eq("id", agentData.team_id)
      .maybeSingle()
    if (teamErr) return { error: teamErr.message }
    if (!team || team.brokerage_id !== ctx.brokerageId) {
      return { error: "That team is not in your brokerage." }
    }
    const listed = await resolveAgentWorkListScope(svc, viewer)
    if (!listed.ok) return { error: "Your reach could not be confirmed — no agent record was created." }
    const teamOk =
      listed.scope.canWrite &&
      (listed.scope.kind === "tenant" ||
        agentWorkInListScope(listed.scope, { teamId: team.id, locationId: (team as { location_id?: string | null }).location_id ?? null }))
    if (!teamOk) return { error: "That team is outside the teams you manage." }
  }

  const { data, error } = await svc
    .from("agents")
    .insert({
      // TENANT ANCHOR FIRST, deliberately. It was stamped correctly but sat
      // eight fields down, past the 500 characters the tenant-scope scanner
      // reads after a .from(), so the write looked unscoped to CI. The fix is
      // to make the anchor visible AT the write rather than to widen the
      // window: if a scanner cannot see the tenant on a write, neither can the
      // next person to read it.
      brokerage_id: ctx.brokerageId,
      user_id: agentData.user_id,
      // agents.anniversary_date: the seat's start date (wave 104, lane 104E) — read by work-anniversaries.
      anniversary_date: new Date().toISOString().slice(0, 10),
      license_number: agentData.license_number?.trim() || null,
      license_state: agentData.license_state?.trim() || null,
      license_expiry: agentData.license_expiry?.trim() || null,
      commission_split: agentData.commission_split ?? null,
      // NEITHER `cap_amount` NOR `cap_progress` IS WRITTEN HERE ANY MORE, and
      // that is the fix, not an omission.
      //
      // The commission engine reads exactly one table for a cap:
      // `agent_cap_tracking` (lib/commission/waterfall/07-apply-cap.ts). Writing
      // the number onto the `agents` row put it somewhere nothing enforces —
      // measured on the live database before m461, four agents carried
      // `agents.cap_amount` and THREE of them had no ledger row at all, so
      // stage 07 found nothing, returned capStatus 'n/a', and never capped them.
      // A broker set a cap, this screen showed it back, and it had never once
      // been applied to a cheque.
      //
      // The cap the caller named is materialised into the LEDGER below, by
      // `ensureAgentCapWindow`, along with the brokerage's default for a caller
      // who named none. Both columns stay on the table until m463 drops them,
      // because other surfaces still read them; nothing here adds to them.
      team_id: agentData.team_id ?? null,
      gamification_points: 0,
      ytd_gci: 0,
      ytd_transactions: 0,
      is_active: true,
    })
    .select("id, user_id, brokerage_id")
    .single()

  if (error) {
    console.error("Error creating agent:", error)
    // agents_user_id_key is UNIQUE on user_id GLOBALLY, not per brokerage. The
    // probe above is deliberately tenant-scoped, so it cannot see a record this
    // user still holds under a brokerage they have since left — that case
    // arrives here as 23505. Answer it in words rather than handing back a raw
    // Postgres string, and without disclosing which brokerage holds the row.
    if ((error as { code?: string }).code === "23505") {
      return {
        error:
          "That user already has an agent record on the platform, held under a different brokerage. It has to be released there before a new one can be created here.",
      }
    }
    return { error: error.message }
  }

  // ── DROP THE STALE "NO SUCH AGENT" ANSWER ─────────────────────────────────
  // lib/kernel/agent-identity-resolver.ts memoizes NEGATIVE lookups for the
  // process lifetime. If anything asked "does this user have an agents row in
  // this brokerage?" before this insert — the duplicate probe above does exactly
  // that shape of question — a `null` is sitting in that map, and on a warm
  // serverless instance the agent we just created stays unresolvable until the
  // instance recycles. Invalidate the two keys this row can have poisoned, and
  // only those; the rest of the map is other tenants' warm mappings.
  if (data?.id) {
    invalidateAgentIdentity({
      agentRecordId: data.id,
      userId: agentData.user_id,
      brokerageId: ctx.brokerageId,
    })
  }

  // ── SEED THE CAP LEDGER — THIS IS WHAT MAKES THE CAP REAL ─────────────────
  //
  // A cap that is only CONFIGURED is not a cap. `07-apply-cap.ts` reads
  // `agent_cap_tracking` and nothing else, so a number that never reaches that
  // table is a number the engine cannot see. `ensureAgentCapWindow` resolves
  // which cap applies — the cap named on this form, else
  // `agent_commission_profiles.cap_amount` (honouring is_active / effective_date),
  // else `brokerages.default_cap_amount`, else none — and writes it into the
  // anniversary window that CONTAINS TODAY, which is the only window stage 07's
  // `anniversary_start <= today <= anniversary_end` filter will ever match.
  //
  // Calling it here is what lets a brokerage state its cap ONCE in settings and
  // have every new agent inherit it, instead of a broker re-typing the number
  // into a field that nothing enforced.
  //
  // BEST EFFORT, and reported. The agent record is committed and is the point of
  // this action; a failure to seed must not reverse it. But it is never silent —
  // an agent with no ledger row is exactly the state that hid this defect for as
  // long as it hid, so the caller is told the cap is not yet in force.
  let capSeeding: { capAmount?: number | null; source?: string; error?: string } | undefined
  if (data?.id) {
    const seeded = await ensureAgentCapWindow(svc, {
      agentId: data.id,
      brokerageId: ctx.brokerageId,
      explicitCapAmount: agentData.cap_amount ?? null,
    })
    if (!seeded.ok) {
      // Logged as well as returned. The one UI that calls this action today
      // surfaces `phoneProvisioning` and not yet `capSeeding`, and an
      // unenforced cap that nobody is told about is precisely the silence this
      // whole change exists to end.
      console.error(`[agents] cap ledger not seeded for agent ${data.id}: ${seeded.error}`)
      capSeeding = {
        error: `Agent created, but their commission cap was not put into the ledger the payout engine reads, so it is not yet enforced: ${seeded.error}`,
      }
    } else if (seeded.result.outcome === "seeded") {
      capSeeding = { capAmount: seeded.result.capAmount, source: seeded.result.source }
    } else if (seeded.result.outcome === "no_cap_configured") {
      capSeeding = { capAmount: null, source: "none" }
    }
  }

  // ── AUTO-PROVISION THE AGENT'S PHONE NUMBER ────────────────────────────────
  // `brokerages.auto_provision_phone_numbers` was a control that did nothing:
  // the phone-settings toggle told the broker "new agents get a phone number
  // automatically", and NOTHING in the tree read the flag. This is that reader.
  //
  //  • Only when the flag is ON. This purchases a real Twilio number and bills
  //    the tenant, so it never runs on a brokerage that did not ask for it.
  //  • BEST EFFORT. The agent record is already committed and is the point of
  //    this action; a provisioning failure is REPORTED, never allowed to
  //    reverse or fail the creation.
  //  • autoProvisionAgentPhone re-derives the caller's own context and role —
  //    no identity is forged here, and it re-checks that the agent belongs to
  //    this brokerage.
  //  • The plan's phone allowance is enforced inside it (metered overage,
  //    blocked only at the hard cap).
  let phoneProvisioning: { phoneNumber?: string; error?: string } | undefined
  if (data?.id) {
    // Destructure error: a refused settings read must not read as "toggle off"
    // — but it must also not be treated as "toggle on" and spend money. A
    // failure here simply skips provisioning and says so.
    const { data: brkSettings, error: settingsErr } = await svc
      .from("brokerages")
      .select("auto_provision_phone_numbers")
      .eq("id", ctx.brokerageId)
      .maybeSingle()

    if (settingsErr) {
      phoneProvisioning = {
        error: `Agent created. Could not check your auto-provisioning setting, so no number was purchased: ${settingsErr.message}`,
      }
    } else if (brkSettings?.auto_provision_phone_numbers === true) {
      try {
        const { autoProvisionAgentPhone } = await import("@/app/actions/phone-provisioning")
        const prov = await autoProvisionAgentPhone({ agentId: data.id })
        phoneProvisioning = prov.success
          ? { phoneNumber: prov.phoneNumber }
          : { error: `Agent created, but no phone number was provisioned: ${prov.error}` }
      } catch (err) {
        phoneProvisioning = {
          error: `Agent created, but phone provisioning failed: ${err instanceof Error ? err.message : "unknown error"}`,
        }
      }
    }
  }

  revalidatePath("/dashboard/admin/users")
  return { data, phoneProvisioning, capSeeding }
}

/**
 * `cap_amount` IS NO LONGER ACCEPTED HERE. It used to be spread straight onto
 * the `agents` row, which is the copy the commission engine never reads —
 * `07-apply-cap.ts` reads `agent_cap_tracking` and nothing else. A cap changed
 * through this function would have been shown back on every screen and applied
 * to no cheque.
 *
 * A cap now has two honest homes and both reach the engine: the brokerage
 * default at /dashboard/settings (`brokerages.default_cap_amount`), and the
 * per-agent override on the agent profile form
 * (`agent_commission_profiles.cap_amount`, written by
 * app/actions/admin/agent-profile.ts). `lib/commission/cap-resolver.ts` resolves
 * between them and materialises the answer into the ledger.
 */
// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `updateAgent` deleted. Every
// field it accepted has a live, gated home:
//   · license_number / license_state / license_expiry / commission_split →
//     app/actions/admin/agent-profile.ts:updateAgentProfileAction (admin-gated,
//     brokerage-pinned; wired at
//     app/dashboard/admin/users/[userId]/user-edit-form.tsx:135);
//   · bio / specializations → app/actions/user-profile.ts:updateMyAgentIdentity
//     (self-service, session-scoped);
//   · is_active → app/actions/agent-deactivation.ts:deactivateAgent (the
//     governed off-boarding path);
//   · team_id → team management (teams anchor on teams.team_lead_id, §4).
// This twin took an arbitrary agents.id with no role/tenant gate beyond RLS
// and a stripped-source census found zero callers outside the
// the actions barrel (app/actions/index, deleted this wave) barrel, which itself has zero importers. Nothing
// merged.

// ==================== GAMIFICATION ====================

// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 27)
// the module-private `awardPoints` wrapper deleted.
//
// SURVIVOR: lib/gamification/award-points.ts:awardAgentPoints — the ONE atomic
// award path (public.award_agent_points(), m484: the increment and the ledger
// row in one transaction, tenant derived from the agents row).
//
// It is deleted rather than kept because BOTH its call sites went in this same
// change — they were the two duplicates retired above — leaving a private
// function nothing can reach. Nothing was lost with it: its one job beyond the
// survivor was proving the target agent is in the CALLER'S tenant, and every
// remaining path to the survivor proves exactly that before awarding. The
// reassignment that inherited this file's award says so in place
// (app/actions/contact-reassignment.ts, the CONTACT_ASSIGNED award: "this action
// already proved exactly that above"), and the commission rail resolves its
// agent through the session-anchored kernel context.
//
// WAVE 153 (lane 153I): there is no longer a PUBLIC point-award path at all — `addPoints` in
// app/actions/gamification.ts was retired (an agent could credit itself any reason on a click). Points come only from
// the event reactor on the canonical event that proves the outcome (lib/gamification/lifecycle-awards.ts).

/**
 * THE SECOND LEADERBOARD READER IS GONE.
 *
 * `getLeaderboard(brokerageId?, period?)` used to live here alongside
 * app/actions/gamification.ts:getLeaderboard — two readers of one table with two
 * different vocabularies over the same three columns. This one asked for
 * scope 'agent' (a value the populator has never written and the scope CHECK no
 * longer admits), invented its own period labels — a bare year "2026" for
 * 'yearly', and a week number computed as `ceil((date - day + 1) / 7)`, which is a
 * week-of-MONTH, not the ISO week the writer stamps — and took `brokerageId` as an
 * optional caller argument, so omitting it dropped the tenant filter entirely.
 *
 * It had ZERO callers (verified across the tree before removal). The survivor is
 * app/actions/gamification.ts:getLeaderboard, which validates scope / metric /
 * period against lib/gamification/leaderboard-vocabulary.ts — the same module the
 * populator writes from — and resolves the tenant from the session.
 *
 * ── AND SO IS THE SECOND REWARD LEDGER ──────────────────────────────────────
 *
 * `achievements` + `agent_achievements` and `gamification_badges` + `agent_badges`
 * were the same idea twice: a catalog of named rewards unlocked at a points
 * threshold, plus a per-agent award ledger. Both catalogs held ZERO live rows, so
 * nothing had ever been awarded from either. m484 keeps the badges pair — it is
 * tenant-scoped (brokerage_id, with platform defaults at brokerage_id IS NULL),
 * tiered against the live badge_tier CHECK, and already read by Agent 360 — merges
 * the achievements pair's one distinct idea onto it (`category`, now
 * gamification_badges.badge_category), migrates any rows, and drops the duplicate
 * tables.
 *
 * `checkAndAwardAchievements` went with them, and it could never have worked:
 * it passed a SQL subquery string to a PostgREST `.not("id", "in", ...)` filter,
 * which PostgREST does not parse as SQL, and it raw-interpolated `agentId` into
 * that string. Badges are awarded by app/actions/gamification.ts:checkAndAwardBadges.
 */


// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 27)
// `getAgentAchievements` deleted.
//
// SURVIVOR: app/actions/admin/agent-360.ts:getAgent360Action — the same badge
// ledger read, joined to the badge catalog, GATED on the caller's own brokerage
// and rendered on the agent 360 card. This twin had no gate at all: it took an
// agents.id straight from the caller and would read any agent's award ledger in
// any tenant.
//
// MERGED FIRST, both halves:
//   · `awarded_reason` on the survivor's select, surfaced as
//     Agent360Badge.awardedReason (wave 26);
//   · the REFUSED-READ REPORT (wave 27) — the survivor mapped its result with
//     `?? []`, so a refusal and an agent who has earned nothing rendered
//     identically. It now logs the refusal, in the same idiom the cap read
//     beside it already used.
//
// PROOF MOVED WITH IT: assertion A6 in
// scripts/people-vendor-education-wiring-simulator.ts now slices
// getAgent360Action, with its mutation control re-anchored there.

// ==================== COMMISSION TRACKING ====================

export async function getAgentCommissions(agentId: string, year?: number, opts?: { limit?: number }) {
  // Their own ledger, or a broker/admin looking at their own brokerage's agent.
  // See requireAgentLedgerAccess — the id used to come straight from the caller.
  const access = await requireAgentLedgerAccess(agentId)
  if (!access.ok) return { ok: false as const, error: access.error, commissions: [] }

  const supabase = await createClient()

  const currentYear = year || new Date().getFullYear()
  const startDate = `${currentYear}-01-01`
  // MERGED from the Commission Tracker page's inline read (lane E6 2026-08-28,
  // wiring this survivor to the screen it was hardened for): the year window
  // pins on created_at, not close_date. A commission record exists from deposit
  // tracking onward — before the deal's close_date is stamped — so a close_date
  // window silently dropped every pending row with a NULL close_date, which is
  // exactly the money an agent checks this screen for. `limit` is the page's
  // existing render cap, offered as an option rather than baked in.
  const { data, error } = await (() => {
    let q = supabase
      .from("agent_commissions")
      .select(`
        *,
        transaction:transactions(id, property_address, purchase_price, status)
      `)
      .eq("brokerage_id", access.brokerageId)
      .eq("agent_id", agentId)
      .gte("created_at", startDate)
      .lt("created_at", `${currentYear + 1}-01-01`)
      .order("created_at", { ascending: false })
    if (opts?.limit) q = q.limit(opts.limit)
    return q
  })()

  // A refused read is NOT an empty ledger. supabase-js resolves a denied query,
  // so returning [] here rendered "you earned nothing this year" for a
  // permission failure — on the one screen where that is least acceptable.
  if (error) {
    console.error("[getAgentCommissions] read refused:", error.message)
    return { ok: false as const, error: `Could not load commissions: ${error.message}`, commissions: [] }
  }

  // THE DERIVED PAYMENT STATE rides on every row (wave 142, lane 142C): expected · preliminary ·
  // approved_final · payment_initiated · payment_recorded · payment_received · reconciled — ONE
  // derivation (lib/commission/ledger-sync.ts) over status + the stamps the row carries, so the
  // tracker shows the owner's seven states without a fifth status column.
  const { deriveCommissionPaymentState } = await import("@/lib/commission/ledger-sync")
  const commissions = (data ?? []).map((c: Record<string, unknown>) => ({
    ...c,
    payment_state: deriveCommissionPaymentState({
      status: c.status as string | null,
      deposit_received_at: (c.deposit_received_at as string | null) ?? null,
      payment_initiated_at: (c.payment_initiated_at as string | null) ?? null,
      paid_at: (c.paid_at as string | null) ?? null,
      payment_received_at: (c.payment_received_at as string | null) ?? null,
      reconciled_at: (c.reconciled_at as string | null) ?? null,
    }),
  }))
  return { ok: true as const, error: null, commissions }
}


// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 27)
// `addAgentCommission` deleted.
//
// SURVIVOR: lib/kernel/financial.ts:createCommissionRecord — the canonical
// commission creator on this rail (exposed as
// app/actions/financial-kernel.ts:createCommissionRecordAction and wired at
// app/dashboard/financials/agent/agent-financials-client.tsx). It applies the
// cap, the fee schedule and the splits ledger, and it takes its tenant from the
// SESSION rather than re-deriving it from a body-supplied agent id.
//
// MERGED FIRST (wave 26): the two things this twin carried and the survivor did
// not — the caller's real close date and the deal side — are on
// CreateCommissionRecordInput.closeDate / .side and written at the survivor's
// ledger insert.
//
// It could never have run as written: the ledger's brokerage anchor is NOT NULL
// and was never supplied (23502), and the two split columns it wrote are
// GENERATED ALWAYS, which Postgres rejects outright. Every call returned an
// error.
//
// PROOFS MOVED WITH IT: the ledger layer of
// scripts/cda-financial-wiring-simulator.ts now slices createCommissionRecord,
// keeps all four of its checks, and gains the single-writer assertion this
// retirement establishes.

// TOMBSTONE (orphan doctrine §1.1 — duplicates round 7, wave 61C)
// `updateCommissionStatus` deleted. SURVIVOR: app/actions/financials.ts:
// updateCommissionStatus.
//
// Neither had a live caller (both sat in scripts/orphan-export-baseline.json),
// but this twin was the WORSE of the two and there was nothing on it worth
// merging onto the survivor:
//   · NO GATE — no session check at all (not even `auth.getUser()`), where the
//     survivor requires isFinanceAdmin(context.userType).
//   · NO TENANT SCOPE — `.eq("id", commissionId)` alone, so any caller who knew
//     or guessed an id could flip another brokerage's commission row (CLAUDE.md
//     §4); the survivor pins `.eq("brokerage_id", context.brokerageId!)`.
//   · WRONG COLUMN — `paid_date` does not exist on agent_commissions (verified
//     against scripts/schema-snapshot.ts: agent_commissions has `paid_at`, not
//     `paid_date`), so any call passing paidDate was refused ENTIRELY (§3
//     PGRST204), never partially. The survivor stamps the real column,
//     `paid_at`, from a KEEP-ONE (m283) comment already on it.
//   · "cancelled" is not a storable status either — verified against
//     scripts/check-vocabularies.ts, agent_commissions.status admits exactly
//     approved | disputed | paid | pending. (The survivor's own "deferred"
//     value is ALSO outside that vocabulary — a pre-existing defect on the
//     survivor, not fixed here; flagged, not silently carried forward.)
// So this twin could never have run a real status change without the schema
// refusing it outright; deleting it loses no working capability.

// TOMBSTONE (§1, wave 56 dead-code sweep): `updateAgentYTDStats` stood here,
// never called by anything (not exported, no in-file caller) — agents.ytd_gci
// and ytd_transactions were seeded 0/0 at agent creation (line ~323 above)
// and never touched again, despite being read live on agent-360, admin
// stats, mentorship matching, the brokerage roster and the CDA. Survivor:
// lib/commission/payment-tracker.ts:syncAgentYtdStats — same computation,
// now called from markCommissionPaid so every payment-marking caller gets
// the refresh instead of relying on this file to remember to invoke it.

// ==================== EXPENSES ====================

export async function getAgentExpenses(agentId: string, year?: number, opts?: { limit?: number }) {
  // Same rule as commissions: your own, or your brokerage's if you administer it.
  const access = await requireAgentLedgerAccess(agentId)
  if (!access.ok) return { ok: false as const, error: access.error, expenses: [] }

  const supabase = await createClient()

  const currentYear = year || new Date().getFullYear()
  const startDate = `${currentYear}-01-01`
  const endDate = `${currentYear}-12-31`

  // `limit` MERGED from the Expenses page's inline read (lane E6 2026-08-28,
  // wiring this survivor to that page): its table renders the 100 most recent
  // rows while getExpenseSummary carries the untruncated totals beside them.
  const { data, error } = await (() => {
    let q = supabase
      .from("business_expenses")
      .select("*")
      .eq("brokerage_id", access.brokerageId)
      .eq("agent_id", agentId)
      .gte("expense_date", startDate)
      .lte("expense_date", endDate)
      .order("expense_date", { ascending: false })
    if (opts?.limit) q = q.limit(opts.limit)
    return q
  })()

  if (error) {
    console.error("[getAgentExpenses] read refused:", error.message)
    return { ok: false as const, error: `Could not load expenses: ${error.message}`, expenses: [] }
  }

  return { ok: true as const, error: null, expenses: data ?? [] }
}


// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 27)
// `addAgentExpense` deleted.
//
// SURVIVOR: app/actions/financials.ts:logScopedExpense — the wired expense
// writer (surfaced at
// app/dashboard/financials/brokerage/scoped-expense-entry.tsx). It resolves both
// the actor and the tenant from the session, validates the amount and the date
// shape, carries agent / team / brokerage scope, and pushes brokerage-scoped
// rows to the ONE accounting egress. The same ruling already retired
// app/api/financial/expenses/route.ts onto it (lane N3a, tombstone in
// scripts/opposite-missing-census.ts).
//
// MERGED FIRST: the one thing this twin could do that the survivor could not —
// a brokerage finance admin booking a cost against ANOTHER agent's ledger — is
// now an optional `agentId` on the survivor's agent scope, behind the SAME
// narrower roster (isBrokerageFinanceAdmin, which holds team_lead out, mirroring
// public.is_brokerage_finance_admin() from m472) and the same tenant check.
// Omitting it changes nothing: the cost lands on the caller's own book.
//
// PROOFS MOVED WITH IT: assertions A7 and A8 in
// scripts/people-vendor-education-wiring-simulator.ts now slice
// logScopedExpense, with their mutation controls re-anchored there.

/**
 * Category totals across the WHOLE tax year.
 *
 * /dashboard/financials/expenses used to compute its own breakdown inline from
 * the same 100-row page it renders (`.limit(100)`), so an agent past a hundred
 * receipts was shown a category chart that silently omitted the rest of the year
 * and a category count that was simply wrong. This aggregates every row in the
 * window, and reports a refused read instead of returning an empty object that
 * reads as "you spent nothing".
 */
export async function getExpenseSummary(
  agentId: string,
  year?: number,
): Promise<{
  ok: boolean
  summary: Record<string, { total: number; count: number }>
  total: number
  count: number
  error?: string
}> {
  const empty = { summary: {}, total: 0, count: 0 }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, ...empty, error: "Not authenticated" }
  if (!ctx.brokerageId) return { ok: false, ...empty, error: "No brokerage on your account" }
  if (!isValidUUID(agentId)) return { ok: false, ...empty, error: "Invalid agent id" }

  const svc = createServiceClient()

  // agentId is an agents.id. Anyone may read their OWN book; reading someone
  // else's requires a broker/admin role AND that agent being in this tenant.
  if (agentId !== ctx.agentId) {
    if (!isAdminOrBroker({ user_type: ctx.userType })) {
      return { ok: false, ...empty, error: "Forbidden" }
    }
    const { data: target, error: targetErr } = await svc
      .from("agents")
      .select("id, brokerage_id")
      .eq("id", agentId)
      .maybeSingle()
    if (targetErr) return { ok: false, ...empty, error: targetErr.message }
    if (!target || target.brokerage_id !== ctx.brokerageId) {
      return { ok: false, ...empty, error: "That agent is not in your brokerage." }
    }
    // REACH (wave 159, lane 159A4): the roster gate admits a team lead and an office broker to every agent's expenses. The
    // agent must be one the caller oversees — a team lead's own team, an office broker's offices — before the book is read.
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId ?? "", brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId }, "expense summary")
    if (!reach.ok) return { ok: false, ...empty, error: reach.error }
  }

  const currentYear = year || new Date().getFullYear()
  const startDate = `${currentYear}-01-01`
  const endDate = `${currentYear}-12-31`

  const { data, error } = await svc
    .from("business_expenses")
    .select("category, amount")
    .eq("agent_id", agentId)
    .gte("expense_date", startDate)
    .lte("expense_date", endDate)

  if (error) {
    console.error("Error fetching expense summary:", error)
    return { ok: false, ...empty, error: error.message }
  }

  // Group by category over EVERY row in the year — no page cap.
  const summary: Record<string, { total: number; count: number }> = {}
  let total = 0
  for (const expense of data ?? []) {
    const category = (expense.category as string | null) || "other"
    const amount = Number(expense.amount ?? 0)
    if (!summary[category]) summary[category] = { total: 0, count: 0 }
    summary[category].total += amount
    summary[category].count += 1
    total += amount
  }

  return { ok: true, summary, total, count: (data ?? []).length }
}

// ==================== GOALS ====================

// TOMBSTONE (wave 144, lane 144I — the 43 duplicate action names, triaged).
// `getAgentGoals(agentId, year?)` stood here: a second, UNGATED reader of agent_goals (no session, no tenant
// check — every "use server" export is a public endpoint, CLAUDE.md §4) that nothing imported.
// SURVIVOR: app/actions/ai-agent-goals.ts:36 getAgentGoals — the wired reader (app/dashboard/goals/page.tsx);
// it validates both ids, refuses a foreign tenant (refuseForeignTenant) and returns the same rows. Nothing was
// missing from it, so nothing was merged.


// TOMBSTONE (orphan doctrine §1.1 and §6 one-vocabulary; wave 27)
// `setAgentGoal`, and the file-local goal-type vocabulary that existed only to
// serve it, deleted.
//
// SURVIVOR (writer): app/actions/ai-agent-goals.ts:upsertAgentGoal — the wired
// goal writer (surfaced at app/dashboard/goals/goals-client.tsx). It upserts on
// the real unique constraint (agent_id, year, goal_type), preserves
// current_value across edits, carries `notes`, and validates the vocabulary
// before the write. Nothing here was missing from it.
//
// SURVIVOR (vocabulary): lib/goals/goal-types.ts:AGENT_GOAL_TYPES — the ONE list
// the picker, the validator and the live-value sync all read. The copy that
// stood here was a second spelling of the same idea and had already drifted:
// it held seven members while the live constraint has admitted NINE since m373
// (referrals_generated, reviews_requested). Two spellings of one vocabulary
// cannot both be right, and this one was the wrong one.
//
// PROOFS MOVED WITH IT: assertions A11, A12, A13 and A14 in
// scripts/people-vendor-education-wiring-simulator.ts now slice upsertAgentGoal
// and lib/goals/goal-types.ts, with their mutation controls re-anchored there.
// A13's expectation is now DERIVED from scripts/check-vocabularies.ts (the
// generated cache of the live CHECKs) instead of a hand-typed list, because the
// hand-typed list was the seven-member one.

// TOMBSTONE (wave 144, lane 144I — duplicate action names). `updateGoalProgress(goalId, currentValue)` stood
// here: a second, UNGATED writer of agent_goals.current_value (any goal by id), imported by nothing.
// SURVIVOR: app/actions/ai-agent-goals.ts:171 updateGoalProgress — gated (requireCaller), owner-pinned, and it
// records the new value on the goal's mission (recordMissionProgress — scripts/missions-guard.ts G7). MERGED
// onto it first: this copy's /dashboard/admin/users revalidation (the Agent 360 panel reads agent_goals through
// app/actions/admin/agent-360.ts), as a subtree revalidation so /dashboard/admin/users/[userId] refreshes too.

// ==================== AGENT ASSIGNMENT ====================


// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 27)
// `assignAgentToContact` deleted.
//
// SURVIVOR: app/actions/contact-reassignment.ts:reassignContactAction — the
// wired reassignment (surfaced at app/crm/components/reassign-contact-dialog.tsx
// and re-used by the voice rail at lib/voice/broker-commands.ts). It is strictly
// more complete: it moves the contact AND the work that follows the client —
// their leads, their in-flight deal roles, their open tasks, their active
// property alerts — validates that the receiving agent is ACTIVE and in the same
// brokerage, and writes a CONTACT_REASSIGNED audit event. This twin only ever
// re-pointed the contact's owning agent and left every downstream row with the
// previous agent.
//
// MERGED FIRST, both halves, before this delete:
//   · the 10-point gamification award for a new assignment (wave 26 —
//     app/actions/contact-reassignment.ts, through the canonical
//     awardAgentPoints RPC; a refused award is logged and never rolls the move
//     back);
//   · the COUNTED move (wave 27 — the survivor's contact update is now
//     { count: "exact" } and refuses a zero-row match, which is the one
//     discipline this twin had and the survivor lacked).
//
// PROOFS MOVED WITH IT, not dropped: assertions A15 and A16 in
// scripts/people-vendor-education-wiring-simulator.ts now slice
// reassignContactAction, with their mutation controls re-anchored there.

// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `getAgentContacts` deleted.
// SURVIVOR: app/actions/contacts.ts:getContacts — the session-scoped contact
// list (tenant from getAgentContext, refuses when unlinked; wired at
// app/crm/page.tsx:6). This twin listed any agent's full contact book by a
// caller-supplied agents.id with `select("*")` and no tenant anchor beyond
// RLS, and a stripped-source census found zero callers outside the
// the actions barrel (app/actions/index, deleted this wave) barrel, which itself has zero importers. Nothing
// merged.

/**
 * The agent dashboard's own numbers.
 *
 * WAVE 159 QZ09 (lane QM1) — "lead counts are platform/brokerage only": LEADS BELONG TO THE BROKERAGE, and an agent sees
 * CONTACTS only (CLAUDE.md §5). The tile this fed was labelled "New Leads Today" and linked to the lead desk, while the number
 * was already a count of the agent's CONTACTS created today — an agent lead KPI in words over a contact count in fact. It is
 * now named for what it counts (`newContactsToday`); a converted lead is counted ONCE, as the contact it became.
 *
 * WHOSE NUMBERS: the SESSION's. This took a caller-supplied users.id OR agents.id and counted whatever agent it named — every
 * export of a "use server" file is a public endpoint, so any signed-in seat could read another agent's book size. The id the
 * page passes is now only CHECKED against the session (its users.id or its agents.id); anything else reads nothing. Every
 * count's error is READ: a refused count is named in `degraded`, never shown as a confident zero.
 */
export async function getAgentStats(userIdOrAgentId: string) {
  const empty = {
    activeDeals: 0,
    pendingGCI: null as number | null,
    pendingGCINote: null as string | null,
    pendingDeals: [] as OwnCommissionTotals["pendingDeals"],
    ytdGCI: null as number | null,
    ytdGCINote: null as string | null,
    ytdClosings: null as number | null,
    newContactsToday: 0,
    contactCount: 0,
    activeTransactions: 0,
    pendingTasks: 0,
    degraded: [] as string[],
  }
  // Return empty stats for invalid UUIDs - production apps should require valid auth
  if (!isValidUUID(userIdOrAgentId)) {
    console.warn("[agents.ts] getAgentStats called with invalid UUID:", userIdOrAgentId)
    return empty
  }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.agentId || !ctx.brokerageId) return { ...empty, degraded: ["no agent on this session"] }
  if (userIdOrAgentId !== ctx.userId && userIdOrAgentId !== ctx.agentId) {
    console.warn("[agents.ts] getAgentStats: the id asked for is not this session's — nothing read")
    return { ...empty, degraded: ["not your numbers"] }
  }
  const agentId = ctx.agentId
  const brokerageId = ctx.brokerageId
  const supabase = await createClient()
  const degraded: string[] = []
  const counted = async (what: string, q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await q
    if (error) {
      console.error(`[agents.ts] getAgentStats: ${what} count refused: ${error.message}`)
      degraded.push(what)
      return 0
    }
    return count ?? 0
  }

  const today = new Date().toISOString().split("T")[0]
  const [contactCount, activeTransactions, pendingTasks, newContactsToday] = await Promise.all([
    counted("contacts", supabase.from("contacts").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("agent_id", agentId)),
    // THE ONE VOCABULARY (§6): "active transaction" = a live contract, not yet closed
    // (isInEscrow's own set) — a hand-rolled single value silently dropped "pending"
    // and "clear_to_close" deals from an agent's own active-transaction count.
    counted("transactions", supabase.from("transactions").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("agent_id", agentId).in("status", IN_ESCROW_STATUSES)),
    counted("tasks", supabase.from("tasks").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("assigned_to_agent_id", agentId).eq("status", "pending")),
    // New CONTACTS today — a lead the brokerage converted to this agent today is one of these, counted once.
    counted("new contacts today", supabase.from("contacts").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("agent_id", agentId).gte("created_at", today)),
  ])

  // WAVE 159 (lane FB): THE MONEY TILES READ THE ONE FOLD. These were hard-coded 0 ("Would need commissions table"), so the
  // home said "YTD Gross $0" while Coaching said "$22,572 GCI year-to-date" for the same agent. Now both read
  // lib/finance/commission-leak-policy.ts foldOwnCommission over the SESSION agent's own deals: year-to-date gross is the
  // RECORDED commission on this year's closed deals, pending is the deal ladder over the deals in escrow. A figure nobody
  // recorded is null with its reason (the tile shows "—"), never $0; a refused read is null with "could not be read".
  const money = await loadOwnCommissionTotals(supabase, { agentId, brokerageId })
  if (!money.ok) {
    console.error(`[agents.ts] getAgentStats: commission read refused: ${money.error}`)
    degraded.push("commission")
  }
  const unread = "Your deals could not be read just now."
  return {
    activeDeals: activeTransactions,
    pendingGCI: money.ok ? money.totals.pending : null,
    pendingGCINote: money.ok ? money.totals.pendingNote : unread,
    pendingDeals: money.ok ? money.totals.pendingDeals : [],
    ytdGCI: money.ok ? money.totals.ytdGross : null,
    ytdGCINote: money.ok ? money.totals.ytdNote : unread,
    ytdClosings: money.ok ? money.totals.ytdClosings : null,
    newContactsToday,
    contactCount,
    activeTransactions,
    pendingTasks,
    degraded,
  }
}

// ============================================
// BROKERAGE STATS (for Broker Dashboard)
// ============================================

/**
 * Month-over-month brokerage money + compliance risk for the broker command centre.
 *
 * This is NOT a duplicate of app/actions/multi-persona.ts:getBrokerageDashboard,
 * which is the other loader on this page: that one reports headcount, open deal
 * volume and `compliance_events` (the gate ledger). Nothing else on the platform
 * computes THIS month's GCI against LAST month's, and nothing else reads
 * `compliance_flags` (a different table from compliance_events) for a risk level.
 *
 * Three defects fixed before wiring:
 *   • brokerageId came FROM THE CALLER. It is resolved from the session now — a
 *     "use server" action that accepts its own tenant boundary as an argument is
 *     not a boundary.
 *   • Every read discarded `error`. A read refused by RLS was rendered as $0 GCI
 *     and a "Normal" risk level — a broker would have been told their month was
 *     empty and their compliance clean when in fact nothing had been read. Each
 *     read now reports its verdict, and anything that failed is named in
 *     `degraded` so the surface can say so out loud.
 *   • agentCount counted deactivated agents. It is scoped to is_active now, which
 *     is what "how many agents do I have" means and what the seat meter and
 *     getBrokerageDashboard already mean by it.
 */
export async function getBrokerageStats(): Promise<{
  ok: boolean
  brokerageId: string | null
  monthlyGCI: number
  lastMonthGCI: number
  gciChange: number
  activeDeals: number
  agentCount: number
  riskLevel: "Normal" | "Elevated" | "Critical" | "Unknown"
  openComplianceFlags: number
  /**
   * WAVE 159 (lane 159X2, X2-13): how many of this tenant's deals that CLOSED this month have no commission recorded
   * (no agent_commissions row) — `monthlyGCI` is the sum of RECORDED commissions only, so these are not in it. Null when the count
   * could not be read (degraded "closedWithoutCommission"): "nobody checked" never renders as "none missing".
   */
  closedWithoutCommission: number | null
  /** The words shown beside the total (lib/finance/commission-leak-policy.ts closedWithoutCommissionNote — the ONE sentence); null when none. */
  closedWithoutCommissionNote: string | null
  /** Names of the reads that FAILED — never silently folded into a zero. */
  degraded: string[]
  error?: string
}> {
  const ctx = await getAgentContext()
  const blank = {
    brokerageId: null,
    monthlyGCI: 0,
    lastMonthGCI: 0,
    gciChange: 0,
    activeDeals: 0,
    agentCount: 0,
    riskLevel: "Unknown" as const,
    openComplianceFlags: 0,
    closedWithoutCommission: null,
    closedWithoutCommissionNote: null,
    degraded: [] as string[],
  }
  if (!ctx.isAuthenticated) return { ok: false, ...blank, error: "Not authenticated" }
  if (!ctx.brokerageId) return { ok: false, ...blank, error: "No brokerage on your account" }

  const brokerageId = ctx.brokerageId
  const supabase = await createClient()
  const degraded: string[] = []

  const startOfMonth = new Date()
  startOfMonth.setDate(1)
  startOfMonth.setHours(0, 0, 0, 0)
  const lastMonthStart = new Date(startOfMonth)
  lastMonthStart.setMonth(lastMonthStart.getMonth() - 1)

  const thisMonthDate = startOfMonth.toISOString().split("T")[0]
  const lastMonthDate = lastMonthStart.toISOString().split("T")[0]

  const [gciRes, lastGciRes, dealsRes, agentsRes, riskRes] = await Promise.all([
    supabase
      .from("agent_commissions")
      .select("gross_commission")
      .eq("brokerage_id", brokerageId)
      .gte("close_date", thisMonthDate),
    supabase
      .from("agent_commissions")
      .select("gross_commission")
      .eq("brokerage_id", brokerageId)
      .gte("close_date", lastMonthDate)
      .lt("close_date", thisMonthDate),
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      // THE ONE VOCABULARY (§6) — same fix as above: a live contract, not yet closed.
      .in("status", IN_ESCROW_STATUSES),
    supabase
      .from("agents")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true),
    supabase
      .from("compliance_flags")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      // compliance_flags has no "open" — the live CHECK is
      // flagged | reviewed | resolved | overridden, and unresolved IS "flagged".
      .eq("status", "flagged"),
  ])

  let monthlyGCI = 0
  if (gciRes.error) {
    console.error("Error reading this month's GCI:", gciRes.error)
    degraded.push("monthlyGCI")
  } else {
    monthlyGCI = (gciRes.data ?? []).reduce((sum, c) => sum + Number(c.gross_commission ?? 0), 0)
  }

  let lastMonthGCI = 0
  if (lastGciRes.error) {
    console.error("Error reading last month's GCI:", lastGciRes.error)
    degraded.push("lastMonthGCI")
  } else {
    lastMonthGCI = (lastGciRes.data ?? []).reduce((sum, c) => sum + Number(c.gross_commission ?? 0), 0)
  }

  let activeDeals = 0
  if (dealsRes.error) {
    console.error("Error counting active deals:", dealsRes.error)
    degraded.push("activeDeals")
  } else {
    activeDeals = dealsRes.count ?? 0
  }

  let agentCount = 0
  if (agentsRes.error) {
    console.error("Error counting agents:", agentsRes.error)
    degraded.push("agentCount")
  } else {
    agentCount = agentsRes.count ?? 0
  }

  let openFlags = 0
  let riskLevel: "Normal" | "Elevated" | "Critical" | "Unknown" = "Unknown"
  if (riskRes.error) {
    console.error("Error counting compliance flags:", riskRes.error)
    degraded.push("openComplianceFlags")
  } else {
    openFlags = riskRes.count ?? 0
    riskLevel = openFlags > 5 ? "Critical" : openFlags > 2 ? "Elevated" : "Normal"
  }

  // WAVE 159 (lane 159X2, X2-13): THE TOTAL IS RECORDED COMMISSIONS ONLY — SAY WHAT IS NOT IN IT. This page's GCI (now the survivor
  // of the deleted lib/data/brokerKPIs.ts) summed agent_commissions.gross_commission and nothing else, so a deal that closed this
  // month with no commission recorded silently counted as $0 and the total said nothing. The total is unchanged (never an invented
  // figure — no price × rate stands in); the closed deals of this tenant and month with NO agent_commissions row are COUNTED and
  // worded by the ONE sentence (lib/finance/commission-leak-policy.ts closedWithoutCommissionNote, lane 159C). "Closed" is the one
  // closed column (PIPELINE_COLUMN_STATUSES.closed). Either read refused → degraded, the count null, no sentence (never "0 missing").
  let closedWithoutCommission: number | null = null
  let closedWithoutCommissionNote: string | null = null
  {
    const { closedWithoutCommissionNote: noteFor } = await import("@/lib/finance/commission-leak-policy")
    const { PIPELINE_COLUMN_STATUSES } = await import("@/lib/transactions/transaction-status")
    const { data: closedDeals, error: closedErr } = await supabase
      .from("transactions")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .in("status", [...PIPELINE_COLUMN_STATUSES.closed] as string[])
      .gte("close_date", thisMonthDate)
    if (closedErr) {
      console.error("Error reading this month's closed deals:", closedErr)
      degraded.push("closedWithoutCommission")
    } else {
      const closedIds: string[] = ((closedDeals ?? []) as Array<{ id: string }>).map((d) => d.id)
      let recorded = new Set<string>()
      let recordedErr: { message: string } | null = null
      if (closedIds.length > 0) {
        const { data: recRows, error: recErr } = await supabase
          .from("agent_commissions")
          .select("transaction_id")
          .eq("brokerage_id", brokerageId)
          .in("transaction_id", closedIds)
        recordedErr = recErr
        recorded = new Set(((recRows ?? []) as Array<{ transaction_id: string | null }>).map((r) => String(r.transaction_id ?? "")))
      }
      if (recordedErr) {
        console.error("Error reading the commissions recorded on this month's closed deals:", recordedErr)
        degraded.push("closedWithoutCommission")
      } else {
        closedWithoutCommission = closedIds.filter((dealId) => !recorded.has(dealId)).length
        closedWithoutCommissionNote = noteFor(closedWithoutCommission)
      }
    }
  }

  // Only claim a trend when BOTH sides of the comparison were actually read.
  const gciChange =
    degraded.includes("monthlyGCI") || degraded.includes("lastMonthGCI") || lastMonthGCI <= 0
      ? 0
      : Math.round(((monthlyGCI - lastMonthGCI) / lastMonthGCI) * 100)

  return {
    ok: degraded.length === 0,
    brokerageId,
    monthlyGCI,
    lastMonthGCI,
    gciChange,
    activeDeals,
    agentCount,
    riskLevel,
    openComplianceFlags: openFlags,
    closedWithoutCommission,
    closedWithoutCommissionNote,
    degraded,
  }
}
