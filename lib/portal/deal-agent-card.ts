/**
 * THE DEAL'S AGENT CARD ON A VENDOR PORTAL (wave 159 round QZ — the independent review of packet m1585, P1).
 *
 * The lender and title deal pages show the deal agent's name, email and phone. They used to read that card as an
 * `agents:agent_id(…)` embed on the SIGNED-IN client. Packet m1585 takes a vendor seat's row-level read of `agents` away
 * (a vendor portal seat reads no agents row), and supabase-js answers an embed the seat may not read with `null` and NO
 * error — so the card would have vanished silently, never failing.
 *
 * GATE FIRST, THEN THE SERVICE CLIENT (CLAUDE.md §4), the pattern app/actions/title-portal.ts getTitleDashboard already uses:
 * call this ONLY after requireLenderVendorActor / requireTitleVendorActor (lib/kernel/portal-auth.ts) admitted the seat to
 * the deal. The read is pinned to the seat's own tenant and to the deal's own agent_id, and selects the four card fields
 * and nothing else. A refused read THROWS — "could not read" must never render as "this deal has no agent".
 */

export interface DealAgentCard {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  /** The agent's own client-facing numbers first; the account phone is the fallback. */
  phone: string | null
}

type AgentCardRow = {
  id: string
  phone_mobile: string | null
  phone_office: string | null
  users: { first_name: string | null; last_name: string | null; email: string | null; phone: string | null } | null
}

type AgentCardReader = {
  from: (t: "agents") => {
    select: (c: string) => {
      eq: (col: "id", v: string) => {
        eq: (col: "brokerage_id", v: string) => {
          maybeSingle: () => PromiseLike<{ data: AgentCardRow | null; error: { message: string } | null }>
        }
      }
    }
  }
}

export async function readDealAgentCard(
  svc: unknown,
  brokerageId: string,
  agentId: string | null | undefined,
): Promise<DealAgentCard | null> {
  if (!agentId) return null
  if (!brokerageId) throw new Error("Could not read the deal's agent: the portal seat carries no tenant")
  const { data, error } = await (svc as AgentCardReader)
    .from("agents")
    .select("id, phone_mobile, phone_office, users:user_id(first_name, last_name, email, phone)")
    .eq("id", agentId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error) throw new Error(`Could not read the deal's agent: ${error.message}`)
  if (!data) return null
  const u = data.users ?? null
  return {
    id: data.id,
    first_name: u?.first_name ?? null,
    last_name: u?.last_name ?? null,
    email: u?.email ?? null,
    phone: data.phone_mobile ?? data.phone_office ?? u?.phone ?? null,
  }
}
