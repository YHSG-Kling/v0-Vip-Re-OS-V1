// lib/portal/client-action-dispatch.ts
//
// Executes a routed client request against the REAL primitives — reusing requestShowing (BBA gate
// internal) and proposeClientMessage (the gated approval path). Nothing here sends to a client
// autonomously: a seller action becomes a PROPOSAL in the agent's queue; a showing that lacks a
// signed BBA becomes a PROPOSED signing-link nudge to the agent (the request is never silently
// dropped). Search stays open. Honest conservatism: ambiguous → ask, never half-execute.
//
// A CLIENT'S MESSAGE ALWAYS REACHES THEIR AGENT (wave 159 round QZ, lane YH; the integrator's business rule under the owner's
// 2026-12-26 delegation). Where a route files nothing for the agent (a question or other advisory message, a search refine, a
// request for more detail, a showing or proposal that could not be filed) the client's own words go to the agent through THE
// portal message door (app/actions/portal-messages.ts sendPortalMessage: the thread row and the agent's bell). Nothing is ever
// answered to the client on the agent's behalf.

import "server-only"
import { classifyClientIntent, routeClientIntent } from "./client-action-router"
import { generatePersonaCopy, loadContactPersona, type CopyGenerator } from "@/lib/kernel/ai-copy"
import type { createServiceClient } from "@/lib/supabase/service"

type Svc = ReturnType<typeof createServiceClient>

export interface ClientActionInput {
  brokerageId: string
  contactId: string
  contactType: string | null
  message: string
  /** Structured params the portal/AI layer extracts (kept out of the pure classifier). */
  propertyAddress?: string
  preferredDates?: { date: string; time: string }[]
  newPrice?: number
  /** False when the signed-in caller is NOT the contact (staff viewing the portal): their words are not the client's, so no
   *  message is written to the thread in the client's name. Absent = the contact themselves. */
  clientIsSender?: boolean
  /** Injectable copy generator (tests pass a deterministic one; prod uses the AI gateway). */
  copyGenerator?: CopyGenerator
}

export interface ClientActionResult {
  ok: boolean
  outcome: "showing_requested" | "bba_required_proposed" | "proposed_to_agent" | "search" | "advisory" | "needs_detail"
  /** What the concierge says back to the client. */
  spoken: string
  /** The client's own words were put in their agent's Messages thread (or, with no assigned agent, the brokerage's desk). */
  delivered?: boolean
  /** No assigned agent: the words went to the brokerage's lead desk, so there is no thread to open. */
  desk?: boolean
  proposalId?: string
  showingId?: string
}

export async function dispatchClientAction(input: ClientActionInput, client?: Svc): Promise<ClientActionResult> {
  const intent = classifyClientIntent(input.message, input.contactType)
  const route = routeClientIntent(intent, input.contactType)

  // Persona-aware copy — NEVER hardcoded. The AI gateway personalizes; the deterministic fallback
  // guarantees real copy. The generator is injectable so proofs run without a live model.
  const persona = client ? await loadContactPersona(client, input.contactId) : { audience: input.contactType ?? "audience" }
  const gen = (goal: string, facts: string[], fallback: string, words = 40) =>
    generatePersonaCopy({ goal, facts, channel: "portal", persona, words }, { body: fallback }, { generator: input.copyGenerator })

  // NO ASSIGNED AGENT (lane YJ): nothing is proposed "to your agent" and nothing claims one. The words go to the brokerage's
  // lead desk through the same message door, which says so. An unread contact row is treated as assigned: the door decides.
  let unassigned = false
  if (client) {
    const { data: own, error: ownErr } = await client.from("contacts").select("agent_id").eq("id", input.contactId).eq("brokerage_id", input.brokerageId).maybeSingle()
    unassigned = !ownErr && !!own && !(own as { agent_id?: string | null }).agent_id
  }

  // The client's words into their agent's thread (or the desk), with the bell. A refused write is returned and SAID — never a
  // "sent" over nothing.
  const toAgent = async (): Promise<{ delivered: boolean; desk?: boolean; notice?: string; refusal?: string }> => {
    if (input.clientIsSender === false) return { delivered: false }
    const body = `${input.message}${input.newPrice ? ` (suggested new price: $${input.newPrice.toLocaleString()})` : ""}`
    try {
      const { sendPortalMessage } = await import("@/app/actions/portal-messages")
      const sent = await sendPortalMessage({ contactId: input.contactId, messageBody: body, direction: "client_to_agent" })
      if (!sent.success) console.error(`[client-action] the client's message did not reach anyone: ${sent.error}`)
      return { delivered: sent.success, desk: sent.deskDelivered, notice: sent.notice, refusal: sent.undeliverable ? sent.error : undefined }
    } catch (err) {
      console.error("[client-action] the client's message did not reach the agent:", err instanceof Error ? err.message : err)
      return { delivered: false }
    }
  }
  const NOT_SENT = input.clientIsSender === false
    ? "Nothing was sent: only the client's own sign-in sends a message to their agent."
    : "Your message didn't reach your agent — please call or text them."
  const handToAgent = async (outcome: ClientActionResult["outcome"], said: string): Promise<ClientActionResult> => {
    const t = await toAgent()
    return { ok: t.delivered, outcome, delivered: t.delivered, desk: t.desk, spoken: t.delivered ? (t.notice ?? said) : (t.refusal ?? NOT_SENT) }
  }

  switch (route.kind) {
    case "create_showing": {
      if (!input.propertyAddress) {
        return handToAgent("needs_detail", "I've sent your message to your agent. To book a showing here, choose “Request a showing” and give the address and a time that works.")
      }
      const { requestShowing } = await import("@/app/actions/showings")
      const r = await requestShowing({
        contactId:       input.contactId,
        propertyAddress: input.propertyAddress,
        source:          "message",
        preferredDates:  input.preferredDates ?? [],
        clientNotes:     `Requested via portal concierge: "${input.message}"`,
      })
      if (r.success) {
        const showingId = (r as { showing?: { id?: string } }).showing?.id
        if (unassigned) {
          const told = await handToAgent("showing_requested", "")
          return { ...told, ok: true, showingId, spoken: `I've put in that showing request. ${told.spoken}` }
        }
        const say = await gen("a one-sentence concierge reply confirming the showing request was placed and the agent will confirm a time",
          [`Property: ${input.propertyAddress}`], "Done — I've put in that showing request and your agent will confirm the time.")
        return { ok: true, outcome: "showing_requested", spoken: say.body, showingId }
      }
      // BBA gate blocked it (NAR 2024) — propose a signing-link nudge to the agent, don't drop it.
      if ((r as { errorCode?: string }).errorCode === "bba_required") {
        if (unassigned) return handToAgent("needs_detail", "I've sent your message to your agent.")
        const note = await gen("a short note to the AGENT that the buyer asked to tour this property and needs the representation agreement sent so it can be scheduled",
          [`Buyer wants to tour ${input.propertyAddress}`, `Client said: "${input.message}"`], `Your buyer asked to tour ${input.propertyAddress}. Send the Buyer Representation Agreement so we can schedule it.`)
        const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
        const p = await proposeClientMessage({
          brokerageId:        input.brokerageId,
          agentKind:          "shopping_agent",
          entityType:         "contact",
          entityId:           input.contactId,
          recipientContactId: input.contactId,
          audience:           "agent", // written to the agent: approving it never reaches the client (lane YJ)
          subject:            note.subject ?? "Buyer wants a showing — agreement needed",
          body:               note.body,
          rationale:          `Client portal request: "${input.message}" — showing blocked, BBA not on file (NAR 2024)`,
          channel:            "portal",
        }, client)
        if (!p.ok) return handToAgent("needs_detail", "I've sent your message to your agent. A representation agreement is needed before a tour, so they will follow up about it.")
        const say = await gen("a warm one-sentence reply telling the client a quick representation agreement is needed before touring and their agent has been notified",
          [], "Before we tour, there's a quick representation agreement to sign — I've flagged it for your agent to send over.")
        return { ok: true, outcome: "bba_required_proposed", spoken: say.body, proposalId: p.id }
      }
      return handToAgent("needs_detail", "I couldn't book that showing just yet, so I've sent your message to your agent.")
    }

    case "propose_to_agent": {
      if (unassigned) return handToAgent("proposed_to_agent", "I've sent your message to your agent.")
      const facts = [`Client request: "${input.message}"`, ...(input.newPrice ? [`Requested new price: $${input.newPrice.toLocaleString()}`] : [])]
      const note = await gen("a short note to the AGENT summarizing the seller's request so they can review and approve it",
        facts, `Your seller requested: "${input.message}"${input.newPrice ? ` (new price $${input.newPrice.toLocaleString()})` : ""}. Review and approve to action it.`)
      const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
      const p = await proposeClientMessage({
        brokerageId:        input.brokerageId,
        agentKind:          "listing_concierge",
        entityType:         "contact",
        entityId:           input.contactId,
        recipientContactId: input.contactId,
        audience:           "agent",
        subject:            note.subject ?? "Seller request from the portal",
        body:               note.body,
        rationale:          `Client portal request: "${input.message}" — seller action, awaiting agent approval`,
        channel:            "portal",
      }, client)
      if (!p.ok) return handToAgent("proposed_to_agent", "I've sent your message to your agent in Messages.")
      const say = await gen("a warm one-sentence reply telling the seller their request was passed to their agent to review and confirm",
        [], "I've passed that to your agent to review — they'll confirm with you shortly.")
      return { ok: true, outcome: "proposed_to_agent", spoken: say.body, proposalId: p.id }
    }

    case "open_search":
      // Search is open (no BBA, no gate). The portal surface runs smartSearch; the concierge acks.
      return handToAgent("search", "I've sent what you're looking for to your agent.")

    case "advisory":
    default:
      return handToAgent("advisory", "I've sent your message to your agent — their reply will show in Messages.")
  }
}
