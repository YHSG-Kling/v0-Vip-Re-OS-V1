// lib/social/assemble-disclosures.ts
// Resolves the legally-required real-estate advertising disclosures for a social
// post / ad from the settings cascade (author agent → brokerage) and appends
// them to outbound content. Analogous to assembleEmail's footer for email.
//
// Disclosures included (most US state advertising rules + Fair Housing):
//   - Brokerage name (state license law requires brokerage identification in ads)
//   - Broker/agent license number + state (agent's own, else brokerage's)
//   - "Equal Housing Opportunity" (Fair Housing Act)
//
// Sourced from: agents.license_number/license_state (by author user_id) with a
// brokerages.license_number/license_state fallback, and brokerages.name.

import type { SupabaseClient } from "@supabase/supabase-js"
import { advertisingRulesFor } from "@/lib/compliance-rules/law-rule-registry"

/** Where the firm name goes, by the tenant's state rows; `advisory` names a state no row covers. */
export interface DisclosurePlacement { besideContact?: boolean; advisory?: string | null }

export async function assembleSocialDisclosures(
  supabase: SupabaseClient,
  params: { brokerageId: string | null; userId?: string | null; placement?: DisclosurePlacement },
): Promise<string> {
  // LV-COMMS: no post leaves without the brokerage's name. A read that fails, or a brokerage with no name, HOLDS the post —
  // the "Held: " opening is what the publish cron reads to keep the post queued.
  if (!params.brokerageId) throw new Error("Held: this post names no brokerage, so it cannot carry the brokerage's name.")

  const [brokerageRes, agentRes] = await Promise.all([
    supabase
      .from("brokerages")
      .select("name, license_number, license_state, state")
      .eq("id", params.brokerageId)
      .maybeSingle(),
    params.userId
      ? supabase
          .from("agents")
          .select("license_number, license_state")
          .eq("user_id", params.userId)
          .eq("brokerage_id", params.brokerageId)
          .maybeSingle()
      : Promise.resolve({ data: null as any, error: null }),
  ])

  const refused = brokerageRes.error ?? (agentRes as { error?: { message: string } | null }).error
  if (refused) throw new Error(`Held: the brokerage's name and license could not be read (${refused.message}).`)
  const brokerage = brokerageRes.data as { name?: string | null; license_number?: string | null; license_state?: string | null; state?: string | null } | null
  const agent = (agentRes as { data: { license_number?: string | null; license_state?: string | null } | null }).data
  const name = (brokerage?.name ?? "").trim()
  if (!name) throw new Error("Held: the brokerage has no name on file, so the post cannot identify it.")

  const license = agent?.license_number ?? brokerage?.license_number ?? null
  const licenseState = agent?.license_state ?? brokerage?.license_state ?? null
  // Name placement is a state rule read from the law-rule registry, decided from THIS tenant's rows. A state with no row is
  // recorded as such on the placement, never as "allowed". TOMBSTONE: the single-state branch lived here; survivor: the
  // <state>.advertising.brokerage_name_beside_contact rows (lib/compliance-rules/state-advertising-rules.json).
  if (params.placement) Object.assign(params.placement, placementFor([licenseState, brokerage?.state]))

  const parts: string[] = [name]
  if (license) parts.push(`Lic# ${license}${licenseState ? ` (${licenseState})` : ""}`)
  parts.push(EHO)

  return parts.join(" · ")
}

const EHO = "Equal Housing Opportunity"
function placementFor(states: ReadonlyArray<string | null | undefined>): DisclosurePlacement {
  const { rules, advisory } = advertisingRulesFor(states, "brokerageNameBesideContact")
  return { besideContact: rules.some((r) => r.requirement?.brokerageNameBesideContact), advisory }
}
const CONTACT_LINE = /\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b|[\w.+-]+@[\w-]+\.[\w.]+/
const escaped = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const names = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, "iu").test(text)

/**
 * Append disclosures to content. EACH part is checked on its own (G3): a caption that already says "Equal Housing" still gets
 * the brokerage's name and license. Idempotent — a part already there is not repeated.
 */
export function appendDisclosures(content: string, disclosures: string, placement?: DisclosurePlacement): string {
  if (!disclosures) return content
  const [name, ...rest] = disclosures.split(" · ")
  let body = content.trimEnd()
  // A caller that passes no placement still honours the state printed beside the licence number.
  const licensed = /\bLic# \S+ \(([^)]+)\)/.exec(disclosures)?.[1]
  if (placement?.besideContact ?? placementFor([licensed]).besideContact) {
    const lines = body.split("\n")
    const i = lines.findIndex((l) => CONTACT_LINE.test(l))
    if (i >= 0 && !names(lines[i], name)) { lines[i] = `${lines[i].trimEnd()} · ${name}`; body = lines.join("\n") }
  }
  const present = (part: string) => {
    if (part === EHO) return /equal housing/i.test(body)
    const lic = /^Lic# (\S+)/.exec(part)?.[1]
    if (lic) return new RegExp(`(lic(ense)?\\.?\\s*(#|no\\.?|number)?\\s*:?)\\s*${escaped(lic)}(?![\\p{L}\\p{N}])`, "iu").test(body)
    return names(body, part)
  }
  const missing = [name, ...rest].filter((p) => !present(p))
  return missing.length ? `${body}\n\n${missing.join(" · ")}` : body
}
