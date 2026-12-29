"use server"

/**
 * Public-facing server action for property valuation.
 *
 * Two consumers:
 *   - Public Home Value page (homeowner submits address → gets evaluation)
 *   - Agent CRM "Run CMA" button (agent submits → gets agent-mode evaluation)
 *
 * The underlying engine in lib/property/property-evaluation.ts is the same;
 * this file just exposes it as a server action.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { HOME_VALUE_PUBLIC_CAP, decidePublicDoor, homeValuePageOptIn, publicCallerIp } from "@/lib/security/public-rate-limit"
import {
  evaluatePropertyValue,
  type PropertyEvaluation,
  type EvaluationAudience,
} from "@/lib/property/property-evaluation"

// The `from` form: a local `export type { X }` in a "use server" file is listed as an action export (scripts/use-server-export-guard.ts check 1b).
export type { PropertyEvaluation, EvaluationAudience } from "@/lib/property/property-evaluation"

/**
 * WHY THE TENANT IS RESOLVED HERE AND NOT ACCEPTED FROM THE CALLER.
 *
 * An evaluation runs a model narrative and, in investor mode, REAL rental comparables — both metered against a brokerage.
 * This file is a `"use server"` module, so every export is a public HTTP endpoint and every argument is attacker-
 * controlled. Wave 159 (lane SC3e): the one caller is the agent's public home value page, so it takes the same public door
 * as the other home-value forms — a per-connection cap, then the tenant from what that tenant published under the agent's
 * public slug (homeValuePageOptIn). No opt-in → refused, nothing is generated.
 * TOMBSTONE (§1.1): `resolveAgentTenant(agentId)` read a tenant off any agents.id a caller sent, uncapped, and ran the
 * evaluation tenant-less when it found none. Survivor: lib/security/public-rate-limit.ts homeValuePageOptIn.
 */
export async function evaluatePropertyAction(params: {
  address: string
  city: string
  state: string
  zip?: string
  audience?: EvaluationAudience
  /** The public agent whose branded page this evaluation was requested from (agents.public_slug). */
  agentSlug?: string | null
}): Promise<PropertyEvaluation> {
  let owner: Awaited<ReturnType<typeof homeValuePageOptIn>> = null
  const door = await decidePublicDoor({
    surface: "home-value-evaluation",
    callerKey: await publicCallerIp(),
    cap: HOME_VALUE_PUBLIC_CAP,
    optIn: async () => (owner = await homeValuePageOptIn(createServiceClient(), params.agentSlug)),
  })
  const opted = owner as Awaited<ReturnType<typeof homeValuePageOptIn>>
  if (!door.allowed || !opted) {
    throw new Error(!door.allowed && door.reason === "rate_limited" ? "Too many requests from this connection. Please try again in a few minutes." : "This home value page is not available.")
  }
  const brokerageId: string = opted.brokerageId
  const agentUserId = opted.agentUserId
  const run = () => evaluatePropertyValue({
    address: params.address,
    city: params.city,
    state: params.state,
    zip: params.zip,
    audience: params.audience,
    brokerageId,
    agentUserId,
    systemSource: "home_value_investor_report",
  })
  // RECEIPT (wave 155, lane 155R5 — G11): a visitor on an agent's public page asked; the tenant is that agent's row (never the
  // body).
  const { ledgerToolCall } = await import("@/lib/kernel/action-ledger")
  return await ledgerToolCall({ brokerageId, action: "ai.property_evaluation.generate", actor: agentUserId ? { type: "user", userId: agentUserId } : { type: "system" }, subject: { type: "property_address", ref: [params.address, params.city, params.state].join(", ").slice(0, 200) }, reasonCode: "HUMAN_REQUESTED", riskClass: "READ", systemSource: "home_value_investor_report", detail: { audience: params.audience ?? null, requested_by: "public_visitor" } }, run) as PropertyEvaluation
}
