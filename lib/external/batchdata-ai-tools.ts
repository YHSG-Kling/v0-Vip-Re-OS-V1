/**
 * lib/external/batchdata-ai-tools.ts
 *
 * AI-SDK tool surface over BatchData's official MCP server (lib/external/
 * batchdata-mcp.ts) — wave 67, owner-directed research: "AI SDK path
 * experimental_createMCPClient from @ai-sdk/mcp (transport:{type:'http',url,headers}
 * → mcpClient.tools() into generateText/streamText)."
 *
 * PACKAGE CHECK (do this before adding a dependency): `@ai-sdk/mcp` on the npm
 * registry tops out at 2.0.x, which targets the AI SDK 4/5 tool-calling shape
 * (`experimental_createMCPClient` lived on the `ai` package itself in that era).
 * This repo is pinned to `ai@6.0.16` (lib/ai/models.ts, wave-59 ruling), whose
 * exports were checked directly (`Object.keys(require('ai'))`) and carry NO
 * `experimental_createMCPClient` / MCP export at all — `@ai-sdk/mcp@2.x` was not
 * installed here because nothing confirms it is compatible with `ai@6`, and adding
 * an unverified major-version-mismatched dependency risks a broken build across
 * every AI-SDK surface, not just this one. Per the lane's own fallback instruction,
 * this file instead wraps the OFFICIAL `@modelcontextprotocol/sdk` client's
 * `listTools()` / `callTool()` (already rebuilt in batchdata-mcp.ts) into AI-SDK
 * `tool({inputSchema: jsonSchema(...), execute})` objects from the `ai` package that
 * IS installed — same external capability (BatchData's MCP tool catalogue exposed to
 * an agent's tool-calling loop), no unverified dependency.
 *
 * GATING: `batchDataMcpTools()` returns `{}` (no tools) when no "mcp" purpose token
 * is resolvable (lib/external/batchdata-tokens.ts) — an agent surface that spreads
 * this into its tool registry gets nothing extra when BatchData is unconfigured,
 * never a tool that errors on every call.
 *
 * WAVE 158 (lane 158D) — REGISTRY-GATED. The surface is built only while the registry row
 * `batchdata:copilot_tools` (lib/agentic-os/connector-registry.ts) derives `activated`. It does
 * NOT today: the row is SUSPENDED by the License (BatchData ToS §32 / §6.25 forbid feeding its data
 * to a hosted AI or agent without written approval), so this returns `{}` BEFORE discovery — zero
 * calls, zero tools. When the owner records the written approval (PROVIDER_CONTRACTED_RIGHTS) and
 * the hold is lifted, only tools on the row's allowlist are built; any other discovered tool is a
 * PROPOSAL (proposeDiscoveredTool), never a callable tool.
 *
 * METERING: every call walks governProviderToolCall — grant (the session tenant + the row's scopes),
 * the row's per-call ceiling refused BEFORE the call, an idempotency key per tool call, an
 * action-ledger receipt with cost, the spend booked on vendor_usage_tracking on success (usageType
 * `mcp_<tool name>`), a timeout settled outcome_unknown and never re-sent, and the result handed
 * back as untrusted data with every key redacted.
 * TENANT: brokerageId/userId come from the CALLER's already-resolved session context
 * (CLAUDE.md §4 — never a request body), passed in as `ctx`.
 */

import { isBatchDataPropertyLookupTool } from "@/lib/ai-isa/persona-tool-policy"
import { tool, jsonSchema, type Tool } from "ai"
import { listBatchDataMcpTools, callBatchDataMcp } from "@/lib/external/batchdata-mcp"
import { batchDataTokenConfigured } from "@/lib/external/batchdata-tokens"
// Wave 158 (lane 158D): the registry row decides whether this surface exists at all, and every call walks the ONE governed door
// (lib/ai-isa/property-lookup-rail.ts governProviderToolCall — loaded on call, the rail imports this file's price constant).
// The direct fire-and-forget spend booking that stood here moved INTO that door: it books through the paid-egress door
// (budget → action-ledger receipt → call → spend on success, one idempotency key) — survivor lib/vendor-governance/paid-egress.ts.
import { providerOperation, connectionState, type CopilotRegistryProof } from "@/lib/agentic-os/connector-registry"

export interface BatchDataAiToolsContext {
  brokerageId: string
  userId?: string | null
}

// No confirmed per-MCP-call price exists (the MCP server bills the same underlying
// per-record datasets as REST, per the account's token provisioning) — priced the
// same as the property-enrichment dataset pull elsewhere in this repo (the retired
// BATCHDATA_COMPS_COST_CENTS carried the same 5¢ — wave 92 deleted it with the BatchData comps
// supplement) rather than inventing a different number for the same class of call.
//
// EXPORTED (wave 71) so lib/ai-isa/batchdata-isa-tools.ts's hand-authored ISA/investor
// tool set prices its own full "page"/lookup/scrub calls at the SAME estimate rather
// than inventing a second number for the same class of call (CLAUDE.md §6).
export const MCP_TOOL_CALL_COST_USD = 0.05

// Tool catalogue discovery is a network round-trip (client.listTools()) — cached
// briefly so a burst of chat turns in the same warm process doesn't re-discover the
// catalogue on every turn. A cold start (or a catalogue change on BatchData's side,
// e.g. the account's MCP OAuth dataset config was widened) picks up the fresh list
// after the TTL expires.
let cachedTools: Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }> | null = null
let cachedAt = 0
const CATALOGUE_TTL_MS = 5 * 60 * 1000

async function discoverTools() {
  const now = Date.now()
  if (cachedTools && now - cachedAt < CATALOGUE_TTL_MS) return cachedTools
  const r = await listBatchDataMcpTools()
  if (r.ok) {
    cachedTools = r.tools
    cachedAt = now
    return cachedTools
  }
  // Discovery failed (network, or genuinely unconfigured) — serve the last known-good
  // catalogue rather than going dark on a transient blip; empty on a true cold start.
  return cachedTools ?? []
}

/**
 * batchDataMcpTools — the AI-SDK tool map to spread into an agent's tool registry:
 *
 *   tools: { ...agentTools, ...(await batchDataMcpTools({ brokerageId, userId })) }
 *
 * Returns `{}` when BatchData's MCP is not configured for this deployment, or when
 * the account's server currently exposes no tools (discovery failure with no cached
 * catalogue). Every returned tool is keyed `batchdata_<mcp tool name>` so it never
 * collides with an existing agent-tool name, and its `execute` walks the governed call
 * — the caller's tool registry needs no BatchData-specific glue.
 *
 * Wave 158: returns `{}` BEFORE any discovery unless the registry row is `activated` (today it is
 * SUSPENDED — see the header), and builds only the row's allowlisted tools.
 */
const BATCHDATA_COPILOT_OPERATION = "batchdata:copilot_tools"

export async function batchDataMcpTools(ctx: BatchDataAiToolsContext, proof?: CopilotRegistryProof): Promise<Record<string, Tool>> {
  // `proof` is a guard's seam (fixture rows / activations); every production caller passes nothing.
  const op = providerOperation(BATCHDATA_COPILOT_OPERATION, proof?.operations)
  if (!op || connectionState(op, proof?.activations).state !== "activated") return {} // suspended / proposed / verified: zero calls, zero tools
  if (!batchDataTokenConfigured("mcp")) return {} // presence only; each tool call asks the one rule (callBatchDataMcp)
  if (!ctx.brokerageId) return {} // §4: never build a tenant-less tool surface

  const catalogue = await discoverTools()
  if (!catalogue.length) return {}

  const registry: Record<string, Tool> = {}
  for (const t of catalogue) {
    if (!(op.mcpTools ?? []).includes(t.name)) continue // not on the row's allowlist — a proposal, never a tool
    // Wave 92 (lane 92B2): a BatchData PROPERTY-LOOKUP tool (lookup_property, comparable_property_*,
    // verify_address, geocode_*) is never built for an agent — the survivor is the ONE RentCast
    // client through lib/ai-isa/property-lookup-tools.ts::buildLookupPropertyFactsTool (the staff
    // copilot's lookup_property_facts: facts, and for staff RentCast's value + comparables).
    // Lead work (skip trace, DNC/TCPA, motivated-list search, buy box) is built as before.
    if (isBatchDataPropertyLookupTool(t.name)) continue
    registry[`batchdata_${t.name}`] = tool({
      description: t.description || `BatchData MCP tool: ${t.name}`,
      inputSchema: jsonSchema(t.inputSchema as any),
      execute: async (args: Record<string, unknown>, options?: { toolCallId?: string }) => {
        const { runGovernedCopilotTool } = await import("@/lib/ai-isa/property-lookup-rail")
        return runGovernedCopilotTool({
          operationId: BATCHDATA_COPILOT_OPERATION, brokerageId: ctx.brokerageId, userId: ctx.userId ?? null,
          tool: t.name, args, toolCallId: options?.toolCallId ?? null, unitUsd: MCP_TOOL_CALL_COST_USD, proof,
          transport: (name, a) => callBatchDataMcp(name, a),
        })
      },
    })
  }
  return registry
}
