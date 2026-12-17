/**
 * lib/external/rentcast-ai-tools.ts
 *
 * AI-SDK tool surface over RentCast's public MCP server (lib/external/rentcast-mcp.ts) — wave
 * 69, owner: "we are trying to keep the cost down for tenant subscription... try to use an sdk
 * or mcp if it is provided but keeping pricing in mind." Mirrors lib/external/
 * batchdata-ai-tools.ts exactly: dynamic tool-catalogue discovery (no hardcoded RentCast tool
 * names — the account's MCP tool set is RentCast's to define), every returned tool keyed
 * `rentcast_<mcp tool name>`, each call meters its own spend before returning.
 *
 * AGENT-COPILOT ONLY, NEVER A PRODUCTION PULL PATH — see lib/external/rentcast-mcp.ts's header
 * for why (RentCast bills an MCP call at the same per-request rate as REST, plus LLM token
 * overhead). Scheduled/bulk pulls (buyer search, CMA comps, AVM, market stats) stay on
 * lib/property/rentcast.ts. This file exists so the in-app agent copilot
 * (app/api/internal/ai-chat/route.ts, spread in beside batchDataMcpTools) can answer an ad-hoc
 * "what's this address worth" / "pull comps for this listing" question without a bespoke tool
 * per RentCast endpoint.
 *
 * GATING: rentCastMcpTools() returns `{}` when RENTCAST_API_KEY is unset — an agent surface that
 * spreads this into its tool registry gets nothing extra when RentCast is unconfigured, never a
 * tool that errors on every call.
 *
 * METERING (wave 158): every tool call walks governProviderToolCall — the grant, the row's per-call
 * ceiling (refused BEFORE the call), an idempotency key per tool call, an action-ledger receipt, and
 * the spend booked on the vendor cost ledger only on success, usageType `mcp_<tool name>`, cost
 * RENTCAST_USD_PER_REQUEST per call — the SAME constant the REST client uses (RentCast bills MCP
 * and REST at the identical per-request rate). A timeout is outcome_unknown and never re-sent. TENANT: brokerageId/userId come from the
 * CALLER's already-resolved session context (CLAUDE.md §4 — never a request body), passed in as
 * `ctx`.
 */

import { tool, jsonSchema, type Tool } from "ai"
import { listRentcastMcpTools, callRentcastMcp } from "@/lib/external/rentcast-mcp"
import { RENTCAST_USD_PER_REQUEST } from "@/lib/property/rentcast"
// Wave 158 (lane 158D): the registry row `rentcast:copilot_adhoc` decides whether this surface exists, and every call walks the
// ONE governed door (lib/ai-isa/property-lookup-rail.ts governProviderToolCall, loaded on call). The direct spend booking that
// stood here moved INTO that door — it books RENTCAST_USD_PER_REQUEST through the paid-egress door on success (survivor
// lib/vendor-governance/paid-egress.ts runPaidEgress: budget → receipt → call → spend, one idempotency key per tool call).
import { providerOperation, connectionState, type CopilotRegistryProof } from "@/lib/agentic-os/connector-registry"

const RENTCAST_COPILOT_OPERATION = "rentcast:copilot_adhoc"

export interface RentcastAiToolsContext {
  brokerageId: string
  userId?: string | null
}

// Tool catalogue discovery is a network round-trip (client.listTools()) — cached briefly so a
// burst of chat turns in the same warm process doesn't re-discover the catalogue on every turn.
let cachedTools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }> | null = null
let cachedAt = 0
const CATALOGUE_TTL_MS = 5 * 60 * 1000

async function discoverTools() {
  const now = Date.now()
  if (cachedTools && now - cachedAt < CATALOGUE_TTL_MS) return cachedTools
  const r = await listRentcastMcpTools()
  if (r.ok) {
    cachedTools = r.tools
    cachedAt = now
    return cachedTools
  }
  // Discovery failed (network, or genuinely unconfigured) — serve the last known-good catalogue
  // rather than going dark on a transient blip; empty on a true cold start.
  return cachedTools ?? []
}

/**
 * rentCastMcpTools — the AI-SDK tool map to spread into an agent's tool registry:
 *
 *   tools: { ...agentTools, ...batchDataTools, ...(await rentCastMcpTools({ brokerageId, userId })) }
 *
 * Returns `{}` when RentCast's MCP is not configured (no RENTCAST_API_KEY) or when discovery
 * finds no tools and no cached catalogue exists. Every returned tool's `execute` meters its own
 * spend before returning — the caller's tool registry needs no RentCast-specific glue.
 */
export async function rentCastMcpTools(ctx: RentcastAiToolsContext, proof?: CopilotRegistryProof): Promise<Record<string, Tool>> {
  // `proof` is a guard's seam (fixture rows / activations); every production caller passes nothing.
  // Wave 158: built only while the registry row derives `activated`. TODAY it is PROPOSED — the adapter
  // (lib/external/rentcast-mcp.ts, official SDK) speaks the 2025-11-25 session model and the specification is 2026-07-28, so it
  // stays proposed until a person re-checks it. This returns `{}` BEFORE any discovery: zero calls, zero tools. The copilot keeps
  // the REST lookup (lib/ai-isa/property-lookup-tools.ts lookup_property_facts).
  const op = providerOperation(RENTCAST_COPILOT_OPERATION, proof?.operations)
  if (!op || connectionState(op, proof?.activations).state !== "activated") return {}
  if (!process.env.RENTCAST_API_KEY) return {}
  if (!ctx.brokerageId) return {} // §4: never build a tenant-less tool surface

  const catalogue = await discoverTools()
  if (!catalogue.length) return {}

  const registry: Record<string, Tool> = {}
  for (const t of catalogue) {
    if (!(op.mcpTools ?? []).includes(t.name)) continue // not on the row's allowlist — a proposal, never a tool
    registry[`rentcast_${t.name}`] = tool({
      description: t.description || `RentCast MCP tool: ${t.name}`,
      inputSchema: jsonSchema(t.inputSchema as any),
      execute: async (args: Record<string, unknown>, options?: { toolCallId?: string }) => {
        const { runGovernedCopilotTool } = await import("@/lib/ai-isa/property-lookup-rail")
        return runGovernedCopilotTool({
          operationId: RENTCAST_COPILOT_OPERATION, brokerageId: ctx.brokerageId, userId: ctx.userId ?? null,
          tool: t.name, args, toolCallId: options?.toolCallId ?? null, unitUsd: RENTCAST_USD_PER_REQUEST, proof,
          // Wave 156 (156G): an MCP call is billed as an API request — it reserves against the platform's own RentCast hard
          // cutoff first (RentCast has none), and the slot settles on the call's own outcome. Inside the transport, so the
          // governed call's grant, ceiling and License have already passed before a slot is taken.
          transport: async (name, a) => {
            const slot = await (await import("@/lib/property/rentcast-eligibility")).reserveRentcastPlatformRequest()
            if (!slot.allowed) return { ok: false, data: null, error: slot.verdict.reason }
            const result = await callRentcastMcp(name, a)
            slot.settle(result.ok)
            return result
          },
        })
      },
    })
  }
  return registry
}
