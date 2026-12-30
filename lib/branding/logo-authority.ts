/** OI-W160-13 — the brokerage's brand is the brokerage's. A team lead may set the BROKERAGE logo only where the team IS the
 *  business (team or solo plan tier, read by the one payer helper); an unread tier refuses. Other admin seats are unaffected. */
import { resolveTenantPayer } from "@/lib/errors"

export const BROKERAGE_LOGO_REFUSAL = "The brokerage logo is set by your broker. You can set your own team's logo."

export async function brokerageLogoRefusal(db: { from: (table: string) => any }, brokerageId: string, userType: string | null | undefined): Promise<string | null> {
  if (userType !== "team_lead") return null
  const { kind } = await resolveTenantPayer(db, brokerageId)
  return kind === "team" || kind === "solo" ? null : BROKERAGE_LOGO_REFUSAL
}
