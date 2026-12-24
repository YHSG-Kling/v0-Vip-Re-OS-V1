"use server"

// app/actions/superadmin/config-snapshots.ts
// ─────────────────────────────────────────────────────────────────────────────
// GoHighLevel-style tenant config snapshots from the god console — capture a tenant's
// brand + voice + feature enablement as a reusable template, apply it to other tenants.
// requireSuperadmin-gated, audited (superadmin_audit_log), service-client writes. The
// capture layer is allow-list-based, so a snapshot can never carry a secret.
//
// APPLY (wave 140N): a tenant that already exists may already hold customizations, so a
// re-apply fills ABSENT keys only (lib/platform/config-snapshots.ts applySnapshotPayload,
// mode fill_absent — the same rule provisioning and the readiness repair use). Only an
// EXPLICIT boolean `overwrite: true` from the staff actor selects replace mode, and that
// apply is audited twice: the INTENT before the write (a refused audit row refuses the
// overwrite — fail closed) and the RESULT after it, naming every `<table>.<key>` overwritten.

import { createServiceClient } from "@/lib/supabase/service"
import { requireSuperadmin, requireTenantSupportGrant } from "@/lib/auth/platform-guard"
import { buildSnapshotPayload, applySnapshotPayload, payloadLeaksSecret, type SnapshotPayload, type SnapshotApplyMode } from "@/lib/platform/config-snapshots"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

/** One superadmin_audit_log row. The insert is READ: a refused row is returned, never swallowed. */
async function audit(actorUserId: string, actorEmail: string, action: string, targetId: string, details: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const svc = createServiceClient()
    const h = await headers()
    const { error } = await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId, actor_email: actorEmail, action, target_type: "brokerage", target_id: targetId,
      details, ip_address: h.get("x-forwarded-for") ?? h.get("x-real-ip"), user_agent: h.get("user-agent"),
    })
    if (error) { console.error("[config-snapshots audit] refused:", error.message); return { ok: false, error: error.message } }
    return { ok: true }
  } catch (err) {
    console.error("[config-snapshots audit] failed:", err)
    return { ok: false, error: (err as Error)?.message ?? "audit insert threw" }
  }
}

export interface SnapshotRow {
  id: string
  name: string
  description: string | null
  sourceBrokerageId: string | null
  createdAt: string
  /** Tier hint for "provision new subscriber from this snapshot" (payload metadata). */
  recommendedTier: string | null
  counts: { global: number; brand: number; voice: number; site: number; features: number }
  /**
   * WHO CAPTURED IT. `captured_by` FKs users(id) (scripts/schema-fk-map.ts) and
   * is stamped from the superadmin gate's userId on every capture; it was read
   * by nothing. This is a PLATFORM surface (requireSuperadmin, which honours
   * `platform_role`), so the name is resolved platform-wide — there is no tenant
   * to anchor on, and "unresolved" here means the users row is no longer on
   * file, not "another brokerage". Never "the system".
   */
  capturedByUserId: string | null
  capturedByName: string | null
  capturedByState: "resolved" | "unresolved" | "not_recorded" | "lookup_refused"
}

function counts(payload: SnapshotPayload) {
  return {
    global: Object.keys(payload.global ?? {}).length,
    brand: Object.keys(payload.brand ?? {}).length,
    voice: Object.keys(payload.voice ?? {}).length,
    site: Object.keys(payload.site ?? {}).length,
    features: (payload.features ?? []).length,
  }
}

// WAVE 159 QZ (lane QP, QZ06): the snapshot panel lives on the support view, so every door it calls runs under that view's
// recorded grant (lib/auth/platform-guard.ts:requireTenantSupportGrant) — capture READS the customer's configuration, apply
// WRITES it, delete removes a library entry from inside that view; all three are writes with step-up. The library LIST is the
// one door with a second caller: the add-subscriber form (app/dashboard/superadmin/brokerages/new/manual-subscriber-form.tsx)
// lists templates before any customer exists, so the list takes the grant when the support view sends it and reads only the
// platform's own template library when it does not.

/** Capture a snapshot from a source tenant. */
export async function captureSnapshotAction(params: { sourceBrokerageId: string; name: string; description?: string; recommendedTier?: string; grantId: string }): Promise<{ ok: boolean; id?: string; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (!params.sourceBrokerageId || !params.name?.trim()) return { ok: false, error: "Source brokerage + name required" }
  const access = await requireTenantSupportGrant(auth, { brokerageId: params.sourceBrokerageId, grantId: params.grantId, door: "snapshots.capture", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  const svc = createServiceClient()

  const payload = await buildSnapshotPayload(params.sourceBrokerageId, svc)
  if (params.recommendedTier?.trim()) payload.recommendedTier = params.recommendedTier.trim()
  // Defence-in-depth: refuse to persist if a secret ever slipped past the allow-list.
  if (payloadLeaksSecret(payload)) return { ok: false, error: "Refused: snapshot would contain a secret field" }

  const { data, error } = await svc.from("platform_config_snapshots").insert({
    name: params.name.trim(), description: params.description ?? null,
    source_brokerage_id: params.sourceBrokerageId, captured_by: auth.userId, payload,
  }).select("id").single()
  if (error || !data) return { ok: false, error: error?.message ?? "Capture failed" }

  await audit(auth.userId, auth.email, "snapshot.capture", params.sourceBrokerageId, { snapshot_id: (data as any).id, name: params.name.trim(), recommended_tier: payload.recommendedTier ?? null, counts: counts(payload) })
  return { ok: true, id: (data as any).id }
}

/** List all snapshots (with a per-layer field count). `scope` = the support view's brokerage and grant (see above). */
export async function listSnapshotsAction(scope?: { brokerageId: string; grantId: string }): Promise<{ ok: true; snapshots: SnapshotRow[] } | { ok: false; error: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (scope !== undefined) {
    const access = await requireTenantSupportGrant(auth, { brokerageId: scope?.brokerageId, grantId: scope?.grantId, door: "snapshots.list" })
    if (!access.ok) return { ok: false, error: access.error }
  }
  const svc = createServiceClient()
  // `error` is read — a refused list used to resolve as "No snapshots yet".
  const { data, error } = await svc.from("platform_config_snapshots").select("id, name, description, source_brokerage_id, payload, captured_by, created_at").order("created_at", { ascending: false }).limit(100)
  if (error) return { ok: false, error: error.message }
  const rows = (data ?? []) as any[]

  // One batched name read for every distinct capturer on the page.
  const capturerIds = Array.from(new Set(rows.map((s) => s.captured_by).filter((id): id is string => !!id)))
  const capturerNameById = new Map<string, string>()
  let capturerLookupRefused = false
  if (capturerIds.length > 0) {
    const { data: capturers, error: capturersErr } = await svc.from("users").select("id, first_name, last_name, email").in("id", capturerIds)
    if (capturersErr) {
      capturerLookupRefused = true
      console.error("[config-snapshots] capturer name lookup refused:", capturersErr.message)
    }
    for (const u of (capturers ?? []) as any[]) {
      const label = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email
      if (label) capturerNameById.set(u.id as string, label as string)
    }
  }

  return {
    ok: true,
    snapshots: rows.map((s) => {
      const capturedByUserId = (s.captured_by as string | null) ?? null
      const capturedByName = capturedByUserId ? capturerNameById.get(capturedByUserId) ?? null : null
      const capturedByState: SnapshotRow["capturedByState"] =
        !capturedByUserId ? "not_recorded"
        : capturedByName ? "resolved"
        : capturerLookupRefused ? "lookup_refused"
        : "unresolved"
      return {
        id: s.id, name: s.name, description: s.description, sourceBrokerageId: s.source_brokerage_id, createdAt: s.created_at,
        recommendedTier: ((s.payload ?? {}) as SnapshotPayload).recommendedTier ?? null,
        counts: counts((s.payload ?? {}) as SnapshotPayload),
        capturedByUserId, capturedByName, capturedByState,
      }
    }),
  }
}

/**
 * Apply a snapshot to a target tenant. DEFAULT = fill absent keys only (a re-apply never overwrites
 * a customization). `overwrite: true` (an explicit boolean from the staff actor, never a truthy string)
 * selects replace mode, audited as snapshot.apply.overwrite — intent before, result after, naming the
 * keys overwritten. FAIL CLOSED: an overwrite whose intent row cannot be written does not run.
 */
export async function applySnapshotAction(params: { snapshotId: string; targetBrokerageId: string; overwrite?: boolean; grantId: string }): Promise<{ ok: boolean; mode?: SnapshotApplyMode; applied?: string[]; preserved?: string[]; overwritten?: string[]; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (!params.snapshotId || !params.targetBrokerageId) return { ok: false, error: "Snapshot + target brokerage required" }
  const access = await requireTenantSupportGrant(auth, { brokerageId: params.targetBrokerageId, grantId: params.grantId, door: "snapshots.apply", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  const overwrite = params.overwrite === true
  const mode: SnapshotApplyMode = overwrite ? "replace" : "fill_absent"
  const svc = createServiceClient()

  const { data: snap, error: snapErr } = await svc.from("platform_config_snapshots").select("payload, name").eq("id", params.snapshotId).maybeSingle()
  if (snapErr) return { ok: false, error: `Snapshot read refused: ${snapErr.message}` }
  if (!snap) return { ok: false, error: "Snapshot not found" }
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("id").eq("id", params.targetBrokerageId).maybeSingle()
  if (brkErr) return { ok: false, error: `Target brokerage read refused: ${brkErr.message}` }
  if (!brk) return { ok: false, error: "Target brokerage not found" }
  const name = (snap as { name: string }).name

  if (overwrite) {
    // INTENT first — an overwrite the audit log cannot record does not run (LAW 5: evidence before consequence).
    const intent = await audit(auth.userId, auth.email, "snapshot.apply.overwrite", params.targetBrokerageId, { snapshot_id: params.snapshotId, name, mode, phase: "intent" })
    if (!intent.ok) return { ok: false, mode, error: `Overwrite refused: the audit row could not be written (${intent.error}) — nothing was applied` }
  }
  const { applied, refused, preserved, filled, overwritten } = await applySnapshotPayload((snap as any).payload as SnapshotPayload, params.targetBrokerageId, auth.userId, svc, { mode })
  const result = await audit(auth.userId, auth.email, overwrite ? "snapshot.apply.overwrite" : "snapshot.apply", params.targetBrokerageId, { snapshot_id: params.snapshotId, name, mode, phase: "result", applied, refused, preserved, filled, overwritten })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.targetBrokerageId}`)
  const auditNote = result.ok ? "" : ` (the result audit row was refused: ${result.error})`
  if (refused.length > 0) return { ok: false, mode, applied, preserved, overwritten, error: `Snapshot partly applied — refused: ${refused.join("; ")}${auditNote}` }
  if (!result.ok) return { ok: false, mode, applied, preserved, overwritten, error: `Applied, but the audit row was refused: ${result.error}` }
  return { ok: true, mode, applied, preserved, overwritten }
}

/** Delete a snapshot (a library entry) from inside the support view — under its grant, with step-up. */
export async function deleteSnapshotAction(snapshotId: string, scope: { brokerageId: string; grantId: string }): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  const access = await requireTenantSupportGrant(auth, { brokerageId: scope?.brokerageId, grantId: scope?.grantId, door: "snapshots.delete", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  const svc = createServiceClient()
  // A delete that matches nothing also resolves (CLAUDE.md §3): select what was removed and count it.
  const { data: removed, error } = await svc.from("platform_config_snapshots").delete().eq("id", snapshotId).select("id")
  if (error) return { ok: false, error: error.message }
  if (!removed || (removed as unknown[]).length === 0) return { ok: false, error: "That snapshot was not found, so nothing was deleted." }
  await audit(auth.userId, auth.email, "snapshot.delete", snapshotId, {})
  return { ok: true }
}
