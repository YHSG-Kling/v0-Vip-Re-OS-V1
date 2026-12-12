"use server"

/**
 * app/actions/admin/tenant-policy.ts — the tenant-admin surface of the VERSIONED TENANT OPERATING
 * CONSTITUTION (wave 101, lane 101A; m696; gap map rows 21/22).
 *
 * Three doors, all tenant-admin only (TENANT_ADMIN_USER_TYPES via isTenantAdminGrantRole), tenant
 * from the SESSION (requireCallerTenant — no argument names a brokerage), gate first, then the
 * service client (CLAUDE.md §4):
 *   getTenantOperatingConstitution()   every policy key's live value + version / changer / date
 *   policyHistory(policyKey)           that key's immutable versions, newest first
 *   revertPolicy(policyKey, version)   re-apply version N's value THROUGH THE KEY'S SURVIVOR WRITER,
 *                                      which appends a NEW version (history is never rewritten)
 * The derivations live in lib/kernel/tenant-policy.ts; nothing here writes a policy value itself.
 */

import { revalidatePath } from "next/cache"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { isTenantAdminGrantRole } from "@/lib/auth/resolve-user-role"
import { createServiceClient } from "@/lib/supabase/service"
import {
  buildTenantOperatingConstitution,
  loadPolicyHistory,
  parsePolicyKey,
  samePolicyValue,
  type ConstitutionResult,
  type PolicyHistoryResult,
  type PolicyActor,
} from "@/lib/kernel/tenant-policy"
import type { AIISASettings } from "@/lib/ai-isa/settings-types"

type AdminGate = { ok: true; brokerageId: string; userId: string; userType: string } | { ok: false; error: string }

async function requirePolicyAdmin(): Promise<AdminGate> {
  const caller = await requireCallerTenant()
  if (!caller.ok) return { ok: false, error: caller.error }
  if (!isTenantAdminGrantRole(caller.userType)) {
    return { ok: false, error: "Only a broker, owner, admin, team lead or compliance officer can see or revert operating policy." }
  }
  return { ok: true, brokerageId: caller.brokerageId, userId: caller.userId, userType: String(caller.userType ?? "") }
}

// ── WAVE 159 (lane 159A4, reach audit — 3 rows) ────────────────────────────────────────────────────────────────────────────
// The roster gate above is a list of user types, not a reach. A team lead read and REVERTED another team's (or another team's
// agent's) AI ISA settings — `ai_isa_settings:agent:<id>` went straight to writeIsaSettings on the service client — and any roster
// seat, a compliance officer included, re-applied brokerage-wide settings. Now, from the ONE list scope
// (lib/auth/agent-work-oversight.ts, Q33):
//   · a key that names a TEAM or an AGENT (ISA settings, a cadence policy, a routing rule's team and agents) is in reach when that
//     team / agent is (its lead; the broker of its office; the tenant owner) — to read its history and to revert it;
//   · a TENANT key (settings, columns, managers, the brokerage's ISA, the brokerage cadence) stays readable to the roster, and is
//     REVERTED only by a tenant-wide seat that may write (a compliance officer reads, never re-applies — Q31);
//   · a routing-rule or required-document revert still runs through its own writer's gate as well.
type PolicyReach = { scope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope; teamIn: (teamId: string | null | undefined) => boolean }
async function policyReach(gate: { userId: string; brokerageId: string; userType: string }): Promise<{ ok: true; reach: PolicyReach } | { ok: false; error: string }> {
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const svc = createServiceClient()
  const ls = await resolveAgentWorkListScope(svc, gate)
  if (!ls.ok) return { ok: false, error: ls.error }
  const { data, error } = await svc.from("teams").select("id, location_id").eq("brokerage_id", gate.brokerageId)
  if (error) return { ok: false, error: "Your brokerage's teams could not be read — operating policy is held until they can." }
  const office = new Map(((data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null]))
  const scope = ls.scope
  return { ok: true, reach: { scope, teamIn: (teamId) => scope.kind === "tenant" || (!!teamId && agentWorkInListScope(scope, { teamId, locationId: office.get(teamId) ?? null })) } }
}
/** Is a key (and, for a routing rule, the value it carries) in reach? `write` also needs a seat that may write. */
function keyInReach(r: PolicyReach, policyKey: string, value: unknown, mode: "read" | "write"): boolean {
  if (mode === "write" && !r.scope.canWrite) return false
  if (r.scope.kind === "tenant") return true
  const p = parsePolicyKey(policyKey)
  if (!p) return false
  const agentIn = (id: string | null | undefined) => !!id && (r.scope.agentIds.includes(id) || r.scope.userIds.includes(id))
  if (p.kind === "isa" && p.ownerType !== "brokerage") return p.ownerType === "team" ? r.teamIn(p.ownerId) : agentIn(p.ownerId)
  if (p.kind === "cadence" && p.scopeType !== "brokerage") return p.scopeType === "team" ? r.teamIn(p.scopeId) : agentIn(p.scopeId)
  if (p.kind === "rule") {
    const v = (value ?? null) as { team_id?: string | null; agent_ids?: unknown } | null
    if (!v) return mode === "read" ? false : true // a deleted rule's revert re-runs the writer's own reach gate
    const ids = Array.isArray(v.agent_ids) ? (v.agent_ids as unknown[]).filter((x): x is string => typeof x === "string") : []
    return !!v.team_id && r.teamIn(v.team_id) && ids.every((a) => r.scope.agentIds.includes(a))
  }
  // A tenant key: the roster reads it; only a tenant-wide seat re-applies it.
  return mode === "read"
}

export async function getTenantOperatingConstitution(): Promise<ConstitutionResult> {
  const gate = await requirePolicyAdmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const pr = await policyReach(gate)
  if (!pr.ok) return { ok: false, error: pr.error }
  const built = await buildTenantOperatingConstitution(createServiceClient(), gate.brokerageId)
  if (!built.ok || pr.reach.scope.kind === "tenant") return built
  return { ...built, entries: built.entries.filter((e) => keyInReach(pr.reach, e.policyKey, e.value, "read")) }
}

export async function policyHistory(policyKey: string): Promise<PolicyHistoryResult> {
  const gate = await requirePolicyAdmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const pr = await policyReach(gate)
  if (!pr.ok) return { ok: false, error: pr.error }
  const key = String(policyKey ?? "")
  const hist = await loadPolicyHistory(createServiceClient(), gate.brokerageId, key)
  if (!hist.ok || pr.reach.scope.kind === "tenant") return hist
  // A routing rule is judged on every version it ever held (a rule once pointed at another team stays out of reach).
  const p = parsePolicyKey(key)
  const visible = p?.kind === "rule" ? hist.rows.every((row) => row.value === null || keyInReach(pr.reach, key, row.value, "read")) && hist.rows.some((row) => row.value !== null) : keyInReach(pr.reach, key, null, "read")
  if (!visible) return { ok: false, error: "That policy belongs to a team or agent outside your oversight." }
  return hist
}

export async function revertPolicy(
  policyKey: string,
  version: number,
): Promise<{ ok: true; newVersion: number | null; unchanged?: true; restoredAs?: { policyKey: string; ruleId: string } } | { ok: false; error: string }> {
  const gate = await requirePolicyAdmin()
  if (!gate.ok) return { ok: false, error: gate.error }
  const parsed = parsePolicyKey(String(policyKey ?? ""))
  if (!parsed) return { ok: false, error: "Unknown policy key." }
  // A consent (an outside accountant's statement share) is never re-applied from history: only its own writer, on a person's
  // explicit choice, may grant it (lib/kernel/tenant-policy.ts revertRefused).
  if (parsed.def.revertRefused) return { ok: false, error: parsed.def.revertRefused }
  if (!Number.isInteger(version) || version < 1) return { ok: false, error: "Pick a version to revert to." }

  const svc = createServiceClient()
  // The target is read IN THIS TENANT ONLY — another tenant's version id/number is simply absent.
  const { data: target, error: readErr } = await svc
    .from("tenant_policy_versions")
    .select("value, version")
    .eq("brokerage_id", gate.brokerageId)
    .eq("policy_key", policyKey)
    .eq("version", version)
    .maybeSingle()
  if (readErr) return { ok: false, error: `Policy history could not be read: ${readErr.message}` }
  if (!target) return { ok: false, error: `Version ${version} of ${policyKey} does not exist for this brokerage.` }

  const value = (target as { value: unknown }).value
  {
    const pr = await policyReach(gate)
    if (!pr.ok) return { ok: false, error: pr.error }
    if (!keyInReach(pr.reach, policyKey, value, "write")) {
      return { ok: false, error: pr.reach.scope.canWrite ? "That policy reaches a team or agent outside your oversight — the tenant owner can revert it." : "Your seat can read operating policy but not revert it." }
    }
  }
  // Already the latest version's value → nothing to re-apply (every policy writer is versioned,
  // so the latest version IS the live value; the survivor writer would append nothing anyway).
  const before = await loadPolicyHistory(svc, gate.brokerageId, policyKey)
  if (!before.ok) return { ok: false, error: before.error }
  if (before.rows[0] && samePolicyValue(before.rows[0].value, value)) {
    return { ok: true, newVersion: before.rows[0].version, unchanged: true }
  }
  const reason = `revert ${policyKey} to v${version}`
  const actor: PolicyActor = { type: "user", userId: gate.userId, reason }

  let wrote: { ok: boolean; error?: string }
  // R5 — a DELETED rule restored as a NEW rule: the new key's v1 is the version this revert wrote.
  let restoredAs: { policyKey: string; ruleId: string } | null = null
  switch (parsed.kind) {
    case "settings": {
      const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
      const w = await mergeBrokerageSettings(svc, gate.brokerageId, { [parsed.key]: value === null ? undefined : value }, { policy: actor })
      wrote = w.ok ? { ok: true } : { ok: false, error: w.error }
      break
    }
    case "column": {
      if (parsed.key === "default_assignment_method") {
        const { setDefaultAssignmentMethod } = await import("@/app/actions/admin/lead-routing-settings")
        const w = await setDefaultAssignmentMethod(String(value ?? "load_balance"), reason)
        wrote = { ok: w.success, error: w.error }
      } else if (parsed.key === "farm_mail") {
        // 102D — through the survivor writer (its own validation + scope gate + version append).
        const { saveFarmMailConfig } = await import("@/app/actions/direct-mail-settings")
        const fm = (value ?? {}) as { farm_mail_enabled?: boolean; farm_mail_max_per_week?: number | null; lob_fallback_template_id?: string | null }
        const w = await saveFarmMailConfig({ farm_mail_enabled: fm.farm_mail_enabled === true, farm_mail_max_per_week: fm.farm_mail_max_per_week ?? null, lob_fallback_template_id: fm.lob_fallback_template_id ?? null })
        wrote = { ok: w.success, error: w.error }
      } else if (parsed.key === "commission_payout_policy") {
        // Wave 144 (144D) — through the survivor writer: its own finance-admin gate (a tenant admin who may not keep
        // the books is refused there), its validation (closing-time payout needs a CDA), its ledger row and version append.
        const v = (value ?? null) as { payout_timing?: string; agent_concession_approval?: string } | null
        if (!v?.payout_timing || !v?.agent_concession_approval) {
          wrote = { ok: false, error: `Version ${version} of commission_payout_policy carries no complete value to re-apply.` }
        } else {
          const { setCommissionPayoutPolicyAction } = await import("@/app/actions/commission-policy/commission-policy")
          type PayoutInput = Parameters<typeof setCommissionPayoutPolicyAction>[0]
          const w = await setCommissionPayoutPolicyAction({
            payoutTiming: v.payout_timing as PayoutInput["payoutTiming"],
            agentConcessionApproval: v.agent_concession_approval as PayoutInput["agentConcessionApproval"],
            reason,
          })
          wrote = w.success ? { ok: true } : { ok: false, error: w.error }
        }
      } else if (parsed.key === "cda_policy") {
        // Wave 152 (152H) — through the survivor writer: its finance-admin + brokerage-wide gate, its reason rule, its ledger row and
        // version append. A revert is a NEW version effective now: deals opened before it keep the policy they opened under.
        // A version whose value is "not answered" cannot be re-applied — the setting is never un-declared.
        const v = (value ?? null) as { offers_cda?: boolean | null; non_cda_payout_default?: string | null } | null
        if (typeof v?.offers_cda !== "boolean") {
          wrote = { ok: false, error: `Version ${version} of cda_policy is the unanswered setting — choose CDA or no CDA in CDA settings instead.` }
        } else {
          const { setBrokerageCdaSettingAction } = await import("@/app/actions/brokerage-cda-setup")
          const w = await setBrokerageCdaSettingAction({
            offersCda: v.offers_cda,
            nonCdaPayoutDefault: v.non_cda_payout_default === "check" ? "check" : v.non_cda_payout_default === "direct_deposit" ? "direct_deposit" : null,
            reason,
          })
          wrote = w.success ? { ok: true } : { ok: false, error: w.error }
        }
      } else if (parsed.key === "review_request_delay_days" || parsed.key === "live_agent_face_provider_order") {
        const cols = await import("@/lib/settings/brokerage-settings-columns")
        const w = parsed.key === "review_request_delay_days"
          ? await cols.saveReviewRequestDelayDays(svc, gate.brokerageId, (value as number | null) ?? null, actor)
          : await cols.saveLiveFaceProviderOrder(svc, gate.brokerageId, value ?? ["did", "simli"], actor)
        wrote = w.ok ? { ok: true } : { ok: false, error: w.error }
      } else {
        // FAIL CLOSED: a registered column key with no survivor writer here is refused — it must never fall through to
        // another key's writer (before wave 144 every unnamed column key landed in saveLiveFaceProviderOrder).
        wrote = { ok: false, error: `No survivor writer is registered to revert ${parsed.key}.` }
      }
      break
    }
    case "manager": {
      const evals = await import("@/app/actions/admin/manager-evals")
      const w = parsed.field === "authority_level"
        ? await evals.setManagerAuthorityLevel(parsed.agentKind, (value ?? null) as Parameters<typeof evals.setManagerAuthorityLevel>[1], reason)
        : await evals.setManagerAutonomy(parsed.agentKind, (value ?? null) as Parameters<typeof evals.setManagerAutonomy>[1], reason)
      wrote = w.ok ? { ok: true } : { ok: false, error: w.error }
      break
    }
    case "isa": {
      const { writeIsaSettings } = await import("@/lib/ai-isa/resolve-isa-settings")
      const { DEFAULT_AISA_SETTINGS } = await import("@/lib/ai-isa/settings-types")
      const ownerId = parsed.ownerType === "brokerage" ? gate.brokerageId : parsed.ownerId
      const w = await writeIsaSettings({
        owner: { ownerType: parsed.ownerType, ownerId },
        brokerageId: gate.brokerageId,
        updates: (value ?? DEFAULT_AISA_SETTINGS) as Partial<AIISASettings>,
        actor,
      })
      wrote = { ok: w.success, error: w.error }
      break
    }
    // 102D — row policies revert through their own server actions (session tenant, admin gate, version append).
    case "rule": {
      const rules = await import("@/app/actions/admin/assignment-rules")
      if (value === null) {
        const w = await rules.deleteAssignmentRuleAction(parsed.ruleId)
        wrote = w.ok ? { ok: true } : { ok: false, error: w.error }
      } else {
        const r = value as { name?: string; rule_type?: string; conditions?: Record<string, unknown>; agent_ids?: string[]; team_id?: string | null; priority?: number; is_active?: boolean }
        const fields = {
          name: String(r.name ?? ""), ruleType: String(r.rule_type ?? ""), conditions: r.conditions ?? {},
          agentIds: Array.isArray(r.agent_ids) ? r.agent_ids : [], teamId: r.team_id ?? null, priority: Number(r.priority ?? 10), isActive: r.is_active !== false,
        }
        const w = await rules.saveAssignmentRuleAction({ id: parsed.ruleId, ...fields })
        if (w.ok) {
          wrote = { ok: true }
        } else if (/not found/i.test(w.error)) {
          // R5 (wave 102.1, owner ruling): the rule was DELETED since — restore it as a NEW rule (new
          // id) through the same writer; its v1 `previous` names this deleted key + version. The old
          // id is never resurrected (its history ends at the deletion, value null).
          const made = await rules.saveAssignmentRuleAction({ id: null, ...fields, restoredFrom: { policyKey, version } })
          if (made.ok) restoredAs = { policyKey: `assignment_rule:${made.id}`, ruleId: made.id }
          wrote = made.ok ? { ok: true } : { ok: false, error: made.error }
        } else {
          wrote = { ok: false, error: w.error }
        }
      }
      break
    }
    // Wave 144 (lane 144Z): a required-document RULE reverts through its OWN writers (app/actions/compliance/manage-required-docs.ts —
    // session tenant, scope / role gate, the team-packet rule), never a direct row write. An edit changes a rule's blocking or its
    // template; a version whose value is null is the rule removed. A rule removed SINCE is not resurrected here: its dimensions and
    // legal basis must pass the add path's vocabulary and compliance gates again, so the remedy is named instead.
    case "required_document": {
      const docs = await import("@/app/actions/compliance/manage-required-docs")
      const v = (value ?? null) as { block_on_missing?: unknown; template_form_id?: unknown } | null
      if (v === null) {
        const w = await docs.removeRequiredDoc({ id: parsed.ruleId })
        wrote = w.ok ? { ok: true } : { ok: false, error: w.error }
        break
      }
      const b = await docs.setRequiredDocBlocking({ id: parsed.ruleId, blockOnMissing: v.block_on_missing !== false })
      if (!b.ok) {
        wrote = { ok: false, error: /not found/i.test(b.error ?? "") ? "That rule was removed since — re-add it on the Required Documents settings screen (its scope, vocabulary and compliance gates run there); its history stays here." : (b.error ?? "The revert was not saved.") }
        break
      }
      const t = await docs.setRequiredDocTemplate({ id: parsed.ruleId, formId: typeof v.template_form_id === "string" ? v.template_form_id : null })
      wrote = t.ok ? { ok: true } : { ok: false, error: t.error }
      break
    }
    case "cadence": {
      const c = (value ?? {}) as { cadence?: string; fire_day?: number | null; preferred_categories?: string[] | null; preferred_persona?: string | null; preferred_post_types?: string[] | null }
      const cadence = (c.cadence ?? "off") as "weekly" | "biweekly" | "monthly" | "off"
      if (parsed.table === "blog_cadence_policy") {
        const { upsertBlogCadencePolicy } = await import("@/app/actions/blog-cadence-policy")
        const w = await upsertBlogCadencePolicy({ cadence, fireDay: c.fire_day ?? null, preferredCategories: c.preferred_categories ?? null, preferredPersona: c.preferred_persona ?? null, scopeType: parsed.scopeType, scopeId: parsed.scopeId })
        wrote = { ok: w.success, error: w.error }
      } else {
        const { upsertMarketingCadencePolicy } = await import("@/app/actions/marketing-cadence-policy")
        const w = await upsertMarketingCadencePolicy({
          channel: parsed.table === "social_cadence_policy" ? "social" : "newsletter", cadence, fireDay: c.fire_day ?? null,
          preferredCategories: c.preferred_categories ?? null, preferredPersona: c.preferred_persona ?? null, preferredPostTypes: c.preferred_post_types ?? null,
          scopeType: parsed.scopeType, scopeId: parsed.scopeId,
        })
        wrote = { ok: w.success, error: w.error }
      }
      break
    }
  }
  if (!wrote.ok) return { ok: false, error: wrote.error ?? "The revert was not saved." }

  revalidatePath("/dashboard/admin/manager-trust")
  if (restoredAs) {
    // The version this revert wrote lives under the NEW rule's key (v1, previous = the deleted key).
    const restored = await loadPolicyHistory(svc, gate.brokerageId, restoredAs.policyKey)
    return { ok: true, newVersion: restored.ok ? (restored.rows[0]?.version ?? null) : null, restoredAs }
  }
  const after = await loadPolicyHistory(svc, gate.brokerageId, policyKey)
  if (!after.ok) return { ok: true, newVersion: null }
  const top = after.rows[0]
  // A required-document rule's writers stamp their OWN reason on the version (they take no revert actor) — the newest version
  // after a successful write IS this revert's (wave 144, lane 144Z).
  if (parsed.kind === "required_document") return { ok: true, newVersion: top?.version ?? null }
  // The survivor writer appends nothing when the live value already equals the target.
  if (!top || top.reason !== reason) return { ok: true, newVersion: top?.version ?? null, unchanged: true }
  return { ok: true, newVersion: top.version }
}
