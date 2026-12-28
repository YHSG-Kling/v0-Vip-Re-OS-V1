"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import type { AccountingWriteResult } from "@/lib/providers/accounting/quickbooks"

// ─── GET PROVIDER CONNECTION STATUS ──────────────────────────────────────────
export async function getProviderConnectionStatus(claimedBrokerageId: string) {
  // TENANT FROM THE SESSION (lane 91D2, CLAUDE.md §4). This was an UNGATED public
  // action reading platform_credentials (QuickBooks account name/id) for whatever
  // brokerage id the caller named, on the service client. The argument is now only
  // asserted: a different brokerage is refused.
  const caller = await requireCallerTenant(claimedBrokerageId)
  if (!caller.ok) throw new Error(caller.error)
  const brokerageId = caller.brokerageId
  const supabase = await createClient()

  // Wave 140 (lane 140P): the NON-secret projection (credential-projection.ts) — this export's
  // return is derived from these rows; the sealed api_key/api_secret were never needed here.
  const { publicCredentialSelect, CREDENTIAL_STORES } = await import("@/lib/security/credential-projection")
  const { data: credentialRows } = await supabase
    .from("integration_credentials")
    .select(publicCredentialSelect("id, brokerage_id, provider_name, webhook_url, is_active, created_at, updated_at", CREDENTIAL_STORES.integration_credentials))
    .eq("brokerage_id", brokerageId)
    .in("provider_name", ["quickbooks", "xero"])
  const credentials = (credentialRows ?? null) as Array<{ id: string; provider_name: string; is_active: boolean | null; webhook_url: string | null }> | null

  const quickbooks = credentials?.find((c) => c.provider_name === "quickbooks")
  const xero = credentials?.find((c) => c.provider_name === "xero")

  // The OAuth callback stores tokens OWNER-SCOPED in platform_credentials
  // (owner_type='brokerage'), not integration_credentials — read that row too so the
  // card reflects the connection the flow actually writes (exact owner match; the
  // status shown is this brokerage's own connection, never an inherited one).
  //
  // QUICKBOOKS ONLY. Xero is deliberately absent from this list: it is not a
  // connectable provider in the Connection OS (lib/connections/scope.ts —
  // CONNECTOR_PROVIDERS.financial is [quickbooks, stripe]) and so it is not an
  // admitted platform_credentials.platform value either. Asking for it here
  // returned nothing every single time; it read like "not connected yet" when it
  // was in fact unaskable. The Xero half of the card below still reads
  // integration_credentials, whose provider_name is free text and CAN hold it —
  // so nothing is lost by dropping the impossible half of this query.
  const svc = createServiceClient()
  const { data: ownerRows } = await svc
    .from("platform_credentials")
    .select("platform, account_name, account_id, is_active")
    .eq("owner_type", "brokerage")
    .eq("owner_id", brokerageId)
    .eq("platform", "quickbooks")
    .eq("is_active", true)
  const qbOwnerRow = ownerRows?.find((r) => r.platform === "quickbooks")

  // Get last sync for each provider
  const { data: lastSyncs } = await supabase
    .from("accounting_sync_log")
    .select("*")
    .eq("brokerage_id", brokerageId)
    .in("provider", ["quickbooks", "xero"])
    .eq("status", "completed")
    .order("completed_at", { ascending: false })
    .limit(2)

  const qbLastSync = lastSyncs?.find((s) => s.provider === "quickbooks")
  const xeroLastSync = lastSyncs?.find((s) => s.provider === "xero")

  return {
    quickbooks: {
      connected: (quickbooks?.is_active ?? false) || !!qbOwnerRow,
      companyName: (qbOwnerRow?.account_name ?? quickbooks?.webhook_url) ?? null, // legacy rows kept company name in webhook_url
      lastSyncedAt: qbLastSync?.completed_at ?? null,
      credentialId: quickbooks?.id ?? null,
    },
    xero: {
      // integration_credentials only — see the owner-row note above.
      connected: xero?.is_active ?? false,
      companyName: xero?.webhook_url ?? null,
      lastSyncedAt: xeroLastSync?.completed_at ?? null,
      credentialId: xero?.id ?? null,
    },
  }
}

// ─── DISCONNECT PROVIDER ─────────────────────────────────────────────────────
export async function disconnectProvider(data: {
  provider: "quickbooks" | "xero"
  brokerageId: string
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  // Verify user has broker/admin role
  const { data: profile } = await supabase
    .from("users")
    .select("user_type, role, brokerage_id")
    .eq("id", user.id)
    .single()

  // Same finance-roster gate as the write path above (accounting-sync is a
  // brokerage-wide MONEY surface; the predicate is case-insensitive and takes
  // the legacy `role` spelling on input only).
  if (!profile || !isBrokerageFinanceAdmin({ user_type: profile.user_type ?? profile.role })) {
    throw new Error("Unauthorized: broker or admin role required")
  }
  // The finance admin acts on THEIR brokerage (lane 91D2): the body id used to go
  // straight to a service-client credential deactivation for any tenant.
  if (!profile.brokerage_id || !decideClaimedTenant({ actingBrokerageId: profile.brokerage_id, claimedBrokerageId: data.brokerageId }).ok) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
    throw new Error("Forbidden: that brokerage is not yours.")
  }
  const brokerageId: string = profile.brokerage_id

  // Deactivate the credential
  const { error } = await supabase
    .from("integration_credentials")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("brokerage_id", brokerageId)
    .eq("provider_name", data.provider)

  if (error) throw error

  // Also deactivate the OWNER-SCOPED row the OAuth callback writes (exact owner
  // match — only this brokerage's own connection is touched).
  // This is the ACCESS REVOCATION half. The integration_credentials row above
  // is error-checked and throws; this one was not, so a refusal left the
  // OAuth token on the owner-scoped row still active while the action reported
  // the integration disconnected.
  const { error: ownerCredError } = await createServiceClient()
    .from("platform_credentials")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("owner_type", "brokerage")
    .eq("owner_id", brokerageId)
    .eq("platform", data.provider)
  if (ownerCredError) throw new Error(`Integration deactivated, but the stored credential is still active: ${ownerCredError.message}`)

  // Kernel event — audit row + reactor (was a bare insert nobody downstream heard).
  await emitKernelEvent({
    brokerageId,
    event: KernelEvent.INTEGRATION_DEACTIVATED,
    entityType: "integration_credentials",
    entityId: brokerageId,
    actorUserId: user.id,
    metadata: {
      provider: data.provider,
      disconnected_by: user.id,
    },
  })

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return { success: true }
}

// ─── GET SYNC HISTORY ────────────────────────────────────────────────────────
export async function getSyncHistory(data: {
  brokerageId: string
  provider?: string
  status?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
  offset?: number
}) {
  const supabase = await createClient()

  let query = supabase
    .from("accounting_sync_log")
    .select("*", { count: "exact" })
    .eq("brokerage_id", data.brokerageId)
    .order("started_at", { ascending: false })

  if (data.provider) {
    query = query.eq("provider", data.provider)
  }

  if (data.status) {
    query = query.eq("status", data.status)
  }

  if (data.dateFrom) {
    query = query.gte("started_at", data.dateFrom)
  }

  if (data.dateTo) {
    query = query.lte("started_at", data.dateTo)
  }

  query = query.range(data.offset ?? 0, (data.offset ?? 0) + (data.limit ?? 20) - 1)

  const { data: logs, count, error } = await query

  if (error) throw error

  return { logs: logs || [], count: count ?? 0 }
}

// ─── GET SYNC ERRORS ─────────────────────────────────────────────────────────
export async function getSyncErrors(data: {
  brokerageId: string
  syncLogId?: string
  limit?: number
  offset?: number
}) {
  const supabase = await createClient()

  let query = supabase
    .from("sync_errors")
    .select("*", { count: "exact" })
    .eq("brokerage_id", data.brokerageId)
    .order("created_at", { ascending: false })

  if (data.syncLogId) {
    query = query.eq("sync_log_id", data.syncLogId)
  }

  query = query.range(data.offset ?? 0, (data.offset ?? 0) + (data.limit ?? 50) - 1)

  const { data: errors, count, error } = await query

  if (error) throw error

  return { errors: errors || [], count: count ?? 0 }
}

// ─── RETRY SYNC ERROR ────────────────────────────────────────────────────────
// WAVE 152 (integrator). This used to DELETE the error row and toast "re-queued for sync" while nothing re-sent anything
// (the kernel event it emitted only hands a manager signal to Finance Manager). It was unreachable while the fake bulk
// route was the only sync_errors writer; once lib/finance/accounting-egress.ts began filing REAL failures (logSync), the
// fake retry became reachable — so it now re-sends for real, through the SAME egress the automatic push used:
//   · the record is RE-READ from its source table under the session tenant (business_expenses / agent_commissions) —
//     the amount posted is the record's own, never a figure from the error row or the browser;
//   · the account / customer refs come from the tenant's mapping inside the egress (unchanged honest refusal);
//   · QuickBooks not connected → nothing attempted, the error row is KEPT and the caller is told;
//   · attempted → the old row is removed (the new attempt either landed, or filed its own fresh sync_errors row).
// Pushing into the brokerage's books is brokerage-wide MONEY: the finance roster only (isBrokerageFinanceAdmin), the
// tenant from the SESSION (the argument is only asserted — requireCallerTenant).
export async function retrySyncError(data: {
  errorId: string
  brokerageId: string
}): Promise<{ success: true; resent: boolean; landed: boolean; message: string } | { success: false; error: string }> {
  const caller = await requireCallerTenant(data.brokerageId)
  if (!caller.ok) return { success: false, error: caller.error }
  if (!isBrokerageFinanceAdmin({ user_type: caller.userType })) return { success: false, error: "Only a broker or brokerage admin can re-send items to your accounting books." }
  const brokerageId = caller.brokerageId
  const svc = createServiceClient()

  const { data: errorRecord, error: fetchError } = await svc
    .from("sync_errors")
    .select("id, brokerage_id, record_type, record_id")
    .eq("id", data.errorId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (fetchError) return { success: false, error: `We couldn't read that sync error (${fetchError.message}).` }
  if (!errorRecord) return { success: false, error: "That sync error is no longer listed." }
  const recordType = String(errorRecord.record_type ?? "")
  const recordId = (errorRecord.record_id as string | null) ?? null
  if (!recordId || (recordType !== "expense" && recordType !== "commission")) {
    return { success: false, error: "This item can't be re-sent automatically. Post it with Manual entry instead." }
  }

  const egress = await import("@/lib/finance/accounting-egress")
  let outcome: { attempted: boolean; success: boolean; error?: string }
  if (recordType === "expense") {
    const { data: exp, error: expErr } = await svc
      .from("business_expenses")
      .select("id, amount, category, description, expense_date, agent_id, team_id, location_id")
      .eq("id", recordId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (expErr) return { success: false, error: `We couldn't read the expense (${expErr.message}).` }
    if (!exp) return { success: false, error: "The expense this error refers to no longer exists." }
    if (exp.agent_id || exp.team_id) return { success: false, error: "Agent and team expenses stay off the brokerage books, so this one is not re-sent." }
    const amount = Number(exp.amount)
    if (!(amount > 0)) return { success: false, error: "A refund or zero-amount expense is not sent to QuickBooks; reconcile it in your books." }
    outcome = await egress.pushExpenseToAccounting(svc, {
      brokerageId, amount, category: String(exp.category ?? ""), description: (exp.description as string | null) ?? null,
      expenseDate: (exp.expense_date as string | null) ?? null, expenseId: exp.id as string,
      // wave 153 (153A): a re-send keeps the office that owns the expense (business unit), never re-posts it as the company's.
      locationId: (exp.location_id as string | null) ?? null,
    })
  } else {
    const { data: com, error: comErr } = await svc
      .from("agent_commissions")
      .select("id, gross_commission")
      .eq("id", recordId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (comErr) return { success: false, error: `We couldn't read the commission (${comErr.message}).` }
    if (!com) return { success: false, error: "The commission this error refers to no longer exists." }
    outcome = await egress.pushCommissionToAccounting(svc, {
      brokerageId, grossCommission: Number(com.gross_commission) || 0, description: `Commission ${com.id as string}`,
      qbCustomerRef: null, commissionId: com.id as string,
    })
  }

  if (!outcome.attempted) {
    return { success: false, error: "QuickBooks isn't connected, so nothing was sent. Connect it, then try again." }
  }
  // The new attempt either landed or filed its own sync_errors row — remove the one being retried. A delete that
  // matches nothing also resolves (CLAUDE.md §3): count what came back.
  const { data: removed, error: deleteError } = await svc
    .from("sync_errors")
    .delete()
    .eq("id", data.errorId)
    .eq("brokerage_id", brokerageId)
    .select("id")
  if (deleteError) console.error("[accounting-sync] retried sync error row not removed:", deleteError.message)
  else if ((removed ?? []).length === 0) console.error("[accounting-sync] retried sync error row was already gone:", data.errorId)

  await emitKernelEvent({
    brokerageId,
    event: KernelEvent.SYSTEM_SYNC_TRIGGERED,
    entityType: "sync_errors",
    entityId: data.errorId,
    actorUserId: caller.userId,
    metadata: { record_type: recordType, record_id: recordId, retried_by: caller.userId, landed: outcome.success },
  })

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return outcome.success
    ? { success: true, resent: true, landed: true, message: "Sent to QuickBooks." }
    : { success: true, resent: true, landed: false, message: `QuickBooks still didn't accept it: ${outcome.error ?? "no reason given"}. It is listed again under Sync errors.` }
}

// ─── PUSH AN ENTRY TO QUICKBOOKS (the real write) ────────────────────────────
// The connection/sync-log/tax-category scaffolding above tracked QuickBooks but never
// called it. This dispatches a real invoice/journal write through QuickBooksProvider,
// resolving the brokerage's OAuth creds via connection-manager (any of the three stores),
// refreshing the token if near expiry, and recording the outcome in accounting_sync_log.

// Financial cascade: agent → team → brokerage → platform (most-specific QuickBooks
// connection wins). The build logic moved to lib/finance/accounting-egress.ts
// (keep-one) so logScopedExpense and the commission path share ONE egress.
// TOMBSTONE (wave 155, lane 155R8 — CLAUDE.md §1.3): the local `buildQuickBooks` delegate lived here; its one caller (the manual
// push below) now goes through the sink. SURVIVOR: lib/finance/accounting-egress.ts buildQuickBooksForBrokerage.

/**
 * Post a real invoice / journal / expense into the BROKERAGE'S QuickBooks company.
 *
 * ─── THE TENANT COMES FROM THE SESSION (§4 fix, wave 26) ────────────────────
 * This used to take `brokerageId` in `params`, gate on the caller's ROLE only,
 * and then hand that caller-supplied id to a SERVICE client (RLS bypassed) and
 * to buildQuickBooks. The role gate read `profile.brokerage_id` and never
 * compared it to `params.brokerageId`. So any broker or brokerage admin of ANY
 * tenant could post entries into ANOTHER tenant's QuickBooks company and write
 * accounting_sync_log rows under that tenant's id — verbatim the shape CLAUDE.md
 * §4 names ("Body-supplied brokerageId on a service client is the IDOR shape
 * found repeatedly here"), on the accounting egress. It was unexploited only
 * because nothing called it; wiring it as it stood would have shipped the hole.
 *
 * The parameter is GONE rather than validated: a field that must always equal
 * the session's value is not an input, and leaving it accepted-but-checked
 * invites the next caller to pass one.
 *
 * WAVE 152 UPDATE: the blocker recorded below is gone. The fake bulk route was retired (lane 152K) and the ONE egress
 * (lib/finance/accounting-egress.ts logSync) now files every REAL failed push into sync_errors with record_id and a
 * payload_snapshot; the per-error re-send is retrySyncError above, which re-reads the SOURCE record (no figure is taken
 * from the error row) and re-sends through the same egress. The history below is kept as the record of why this
 * function was not used for that job — it still is not: the re-send keeps the egress's honest unmapped refusal.
 *
 * WAS UNCALLED (wave 26); WIRED THIS LANE — orphan doctrine §1.2, category A.
 * The obvious wire was blocked as wave 26 recorded: the proposed
 * home was a "push this record" control on the sync-error row
 * (app/settings/accounting/error-log-table.tsx), and it still cannot be built
 * honestly from there — `sync_errors` carries only record_type / record_id /
 * error_code / error_message / payload_snapshot, and
 *   · payload_snapshot is NEVER WRITTEN — the sole writer,
 *     app/api/accounting/sync/route.ts:150, omits the column entirely; and
 *   · that writer is a stub. Its expense/commission loops increment
 *     recordsSynced without calling any provider ("Simulate sync to accounting
 *     provider // In production, this would call QuickBooks/Xero API"), so the
 *     catch that would produce an error row is unreachable.
 * A push needs an amount and an account/customer ref. Nothing on that row
 * carries them, so a per-error push would have to INVENT the figures it posts
 * to the brokerage's books — which this repo does not do.
 *
 * NOT A DUPLICATE OF THE TWO AUTOMATIC PUSHES, RESEARCHED THIS LANE: this is
 * NOT the same job as lib/finance/accounting-egress.ts:pushExpenseToAccounting /
 * pushCommissionToAccounting (already wired autonomously — the former off
 * app/actions/financials.ts:logScopedExpense at the moment a brokerage expense
 * is logged, the latter off commission creation in
 * app/actions/ai-financial-management.ts). Those two resolve their account/
 * customer refs from tax_categories.provider_account_id and refuse honestly on
 * an unmapped category — they never trust a caller-supplied ref. This function
 * is the one place that DOES accept an exact caller-supplied ref, which is
 * exactly what makes it unsuitable to have those two call it (they would lose
 * their honest-refusal-on-unmapped-category behaviour) and exactly what makes
 * it the right generic core for a human-in-the-loop manual entry — the "commit
 * an ad-hoc entry with the exact QuickBooks reference I already have" case
 * neither automatic path covers. All three already share ONE connection
 * builder (buildQuickBooksForBrokerage, lib/finance/accounting-egress.ts —
 * this file's local `buildQuickBooks` is a one-line delegate to it) and ONE
 * accounting_sync_log lifecycle, so there is no second dispatch path to the
 * provider, only a second CALLER of the shared one.
 *
 * Also NOT a duplicate of pushTeamPnlToQuickBooksAction /
 * pushAgentCommissionToQuickBooksAction below: those post into the TEAM's or
 * AGENT's own connected QuickBooks company (lib/finance/scoped-accounting-
 * export.ts, EXACT scope-owner credential, deliberately isolated from the
 * brokerage's — see that file's header) via raw qboRequest calls, never this
 * function's buildQuickBooksForBrokerage. Routing them through this function
 * would cross a scope boundary the owner's ruling on team/agent books
 * deliberately keeps separate.
 *
 * WIRED: app/settings/accounting/manual-entry-card.tsx, mounted on the same
 * page this file's own gate already protects (app/settings/accounting/
 * page.tsx checks isBrokerageFinanceAdmin before rendering ANY tab), picking
 * the account/customer ref from a REAL tax_categories mapping this brokerage
 * configured (or a typed QuickBooks customer id for an invoice) — nothing
 * invented, same honesty contract as the two automatic pushes.
 */
export async function pushAccountingEntry(
  params: (
    | { kind: "invoice"; customerRef: string; amount: number; description?: string; currency?: string }
    | { kind: "journal"; lines: Array<{ amount: number; accountRef: string; postingType: "Debit" | "Credit" }>; description?: string }
    | { kind: "expense"; amount: number; expenseAccountRef: string; paymentAccountRef: string; description?: string; txnDate?: string }
  ) & { submissionId?: string },
): Promise<{ ok: true; result: AccountingWriteResult } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }
  const { data: profile, error: profileError } = await supabase
    .from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  // supabase-js RESOLVES refusals. An unreadable profile must REFUSE, not fall
  // through to an undefined user_type that the roster would reject for the wrong
  // reason — "nobody checked" must never render as "checked and fine" (§4).
  if (profileError) {
    console.error("[accounting-sync] caller profile read refused — refusing the push:", profileError.message)
    return { ok: false, error: "Could not verify your account." }
  }
  // TRUE ADMIN GATE, brokerage-wide MONEY (accounting-sync): repointed to THE
  // finance roster (mirrors public.is_brokerage_finance_admin, m472).
  // 'superadmin' was dead — 0 live rows store that users.user_type.
  if (!isBrokerageFinanceAdmin({ user_type: profile?.user_type })) {
    return { ok: false, error: "Broker/admin role required" }
  }
  // THE TENANT, from the session and nowhere else. Fails closed when unlinked:
  // an unlinked user has no books to post into.
  const brokerageId = profile?.brokerage_id as string | null | undefined
  if (!brokerageId) {
    return { ok: false, error: "Your account is not linked to a brokerage yet." }
  }

  // TOMBSTONE (wave 155, lane 155R8 — 155B2 request 7): the inline QuickBooks build, the three provider calls and two hand-written
  // accounting_sync_log inserts lived here. SURVIVOR: lib/finance/accounting-egress.ts pushManualAccountingEntry — the books sink's
  // own connection gate and logSync (sync_errors row on failure, SYSTEM_SYNC_COMPLETED on success) and its decision record.
  const { pushManualAccountingEntry } = await import("@/lib/finance/accounting-egress")
  const pushed = await pushManualAccountingEntry(createServiceClient(), brokerageId, params, { actorUserId: user.id })
  if (!pushed.ok) return { ok: false, error: pushed.error }
  const result = pushed.result

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return { ok: true, result }
}

// ─── GET TAX CATEGORIES ──────────────────────────────────────────────────────
export async function getTaxCategories(brokerageId: string) {
  const supabase = await createClient()

  const { data: categories, error } = await supabase
    .from("tax_categories")
    .select("*")
    .eq("brokerage_id", brokerageId)
    .order("category_name", { ascending: true })

  if (error) throw error

  return categories || []
}

// ─── UPDATE TAX CATEGORY ──────────────────────────────��──────────────────────
export async function updateTaxCategory(data: {
  categoryId: string
  brokerageId: string
  taxCode?: string
  providerAccountId?: string
  isActive?: boolean
}) {
  // WAVE 155 (lane 155R15): the tenant is the SESSION's — the argument is only asserted (requireCallerTenant), and the books
  // roster gates it, exactly as this file's retrySyncError does. This was any signed-in user, tenant from the argument.
  const caller = await requireCallerTenant(data.brokerageId)
  if (!caller.ok) throw new Error(caller.error)
  if (!isBrokerageFinanceAdmin({ user_type: caller.userType })) throw new Error("Only a broker or brokerage admin can change your accounting tax categories.")
  const supabase = await createClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "finance.tax_category.update", actor: { type: "user", userId: caller.userId }, subject: { type: "tax_category", id: data.categoryId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const updates: Record<string, unknown> = {}
  if (data.taxCode !== undefined) updates.tax_code = data.taxCode
  if (data.providerAccountId !== undefined) updates.provider_account_id = data.providerAccountId
  if (data.isActive !== undefined) updates.is_active = data.isActive

  const { error } = await supabase
    .from("tax_categories")
    .update(updates)
    .eq("id", data.categoryId)
    .eq("brokerage_id", caller.brokerageId)

  if (error) throw error

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return { success: true }
  })
}

// ─── CREATE TAX CATEGORY ─────────────────────────────────────────────────────
export async function createTaxCategory(data: {
  brokerageId: string
  categoryName: string
  taxCode?: string
  providerAccountId?: string
  appliesTo?: string[]
}) {
  // WAVE 155 (lane 155R15): the tenant is the SESSION's — the argument is only asserted (requireCallerTenant), and the books
  // roster gates it, exactly as this file's retrySyncError does. This was any signed-in user, tenant from the argument.
  const caller = await requireCallerTenant(data.brokerageId)
  if (!caller.ok) throw new Error(caller.error)
  if (!isBrokerageFinanceAdmin({ user_type: caller.userType })) throw new Error("Only a broker or brokerage admin can add accounting tax categories.")
  const supabase = await createClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "finance.tax_category.create", actor: { type: "user", userId: caller.userId }, subject: { type: "tax_category", id: null }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const { data: category, error } = await supabase
    .from("tax_categories")
    .insert({
      brokerage_id: caller.brokerageId,
      category_name: data.categoryName,
      tax_code: data.taxCode,
      provider_account_id: data.providerAccountId,
      applies_to: data.appliesTo || [],
      is_active: true,
      created_at: new Date().toISOString(),
    })
    .select()
    .single()

  if (error) throw error

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return category
  })
}

// ─── CLEAR RESOLVED ERRORS ───────────────────────────────────────────────────
export async function clearResolvedErrors(brokerageId: string) {
  // WAVE 155 (lane 155R15): the tenant is the SESSION's — the argument is only asserted (requireCallerTenant), and the books
  // roster gates it, exactly as this file's retrySyncError does. This was any signed-in user, tenant from the argument.
  const caller = await requireCallerTenant(brokerageId)
  if (!caller.ok) throw new Error(caller.error)
  if (!isBrokerageFinanceAdmin({ user_type: caller.userType })) throw new Error("Only a broker or brokerage admin can clear accounting sync errors.")
  const supabase = await createClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "finance.sync_error.clear", actor: { type: "user", userId: caller.userId }, subject: { type: "brokerage", id: caller.brokerageId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  // Delete all errors for this brokerage (they can retry individually if needed)
  const { error } = await supabase
    .from("sync_errors")
    .delete()
    .eq("brokerage_id", caller.brokerageId)

  if (error) throw error

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/accounting")
  return { success: true }
  })
}

// ─── SCOPED BOOKS EXPORT (team P&L / agent commission → their OWN QuickBooks) ─
//
// WAVE 26 WIRE. lib/finance/scoped-accounting-export.ts had ZERO importers: the
// team and agent QuickBooks export lanes were fully built — scope-isolated
// credentials (EXACT owner match, no cascade), idempotent through the
// quickbooks_export_id marker, honest { attempted:false } when not connected —
// and nothing could reach them. The module's header also still claimed its
// marker-column migration was unapplied; it is applied (corrected there).
//
// Both underlying functions verify OWNERSHIP themselves (the team row must be
// the caller's led team; the commission must belong to the caller's own agent
// row), so these wrappers resolve identity from the SESSION and pass it in —
// never a caller-supplied owner.

/** Export the caller's LED TEAM's monthly P&L into the TEAM's own QuickBooks. */
export async function pushTeamPnlToQuickBooksAction(periodLabel: string): Promise<
  { ok: true; attempted: boolean; success: boolean; externalId?: string; error?: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }

  // Period is a caller input and reaches a query — pin its shape.
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodLabel ?? "")) {
    return { ok: false, error: "Period must be YYYY-MM." }
  }

  // THE TEAM COMES FROM THE SESSION. resolveLedTeamId answers "which team does
  // this user LEAD", so a member cannot export their team's books and nobody can
  // name someone else's team.
  const { resolveLedTeamId } = await import("@/lib/kernel/resolve-user-team")
  const led = await resolveLedTeamId(supabase as never, user.id)
  if (!led.ok) return { ok: false, error: led.error }
  const teamId = led.teamId
  if (!teamId) return { ok: false, error: "Only a team lead can export the team's books." }

  const { pushTeamPnlToQuickBooks } = await import("@/lib/finance/scoped-accounting-export")
  const outcome = await pushTeamPnlToQuickBooks(createServiceClient(), { teamId, periodLabel })

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/dashboard/financials/team")
  return { ok: true, ...outcome }
}

/** Export ONE of the caller's OWN closed commission records into their own QuickBooks. */
export async function pushAgentCommissionToQuickBooksAction(commissionId: string): Promise<
  { ok: true; attempted: boolean; success: boolean; externalId?: string; error?: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }
  if (!commissionId) return { ok: false, error: "A commission id is required." }

  // agentUserId is the SESSION's auth user id — the agent-scope owner key. The
  // export re-derives the agents row from it and refuses a commission that is
  // not that agent's, so one agent can never export another's record.
  const { pushAgentCommissionToQuickBooks } = await import("@/lib/finance/scoped-accounting-export")
  const outcome = await pushAgentCommissionToQuickBooks(createServiceClient(), {
    agentUserId: user.id,
    commissionId,
  })

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/dashboard/financials/agent")
  return { ok: true, ...outcome }
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
