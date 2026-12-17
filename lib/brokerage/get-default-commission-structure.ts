import { createServiceClient } from "@/lib/supabase/service"

export interface CommissionStructureResolved {
  grossRateDecimal: number
  resolvedFrom: "deal_override" | "agent_profile" | "brokerage_default"
  resolvedGrossRateDecimal: number

  agentBuyerSideRate: number
  agentListingSideRate: number
  brokerageBuyerSideRate: number
  brokerageListingSideRate: number

  splitDecimal: number
  capAmount: number

  transactionFeeType: "flat" | "percent"
  transactionFeeValue: number

  deskFeeType: "flat" | "percent"
  deskFeeValue: number

  technologyFeeType: "flat" | "percent"
  technologyFeeValue: number

  eoFeeType: "flat" | "percent"
  eoFeeValue: number

  royaltyType: "flat" | "percent"
  royaltyValue: number

  referralType: "flat" | "percent"
  referralValue: number

  residualType: "flat" | "percent"
  residualValue: number
}

export async function getDefaultCommissionStructure(
  brokerageId: string,
  agentId?: string,
  dealCommissionRate?: number,
  /**
   * WAVE 143 (lane 143C) — the agent's terms for the DEAL'S PERIOD, resolved by
   * lib/commission/agreement-terms.ts (the version in force on the transaction's date). When this is
   * passed (an object, or null = "no agreement terms in force"), the live profile is NOT read: today's
   * percentage never prices a historic deal. Omitted (undefined) = the live profile, which is what every
   * estimate / forecast / calculator caller wants. Only the commission engine passes it.
   */
  termsForPeriod?: Record<string, unknown> | null
): Promise<CommissionStructureResolved> {

  const supabase = createServiceClient()

  // 1️⃣ Get brokerage default gross commission structure
  const { data: structure, error: structureError } = await supabase
    .from("commission_structures")
    .select("*")
    .eq("brokerage_id", brokerageId)
    .eq("is_default", true)
    .eq("is_active", true)
    .maybeSingle()

  // WAVE 157 (lane 157R.1, CLAUDE.md §3): a REFUSED read is not "none configured". The two used to share one message, so a caller
  // that treats "nothing on file" as a reason to ask for a labelled scenario figure (lib/calculators/artifact.ts
  // agreedCommissionOnFile) could not tell a permission / network refusal from an empty result. The refusal now says so.
  if (structureError) {
    throw new Error(
      `[commission-resolver] The default commission structure for brokerage ${brokerageId} could not be read: ${structureError.message ?? String(structureError)}`
    )
  }
  if (!structure) {
    throw new Error(
      `[commission-resolver] No default commission structure found for brokerage ${brokerageId}. ` +
      `Configure a default commission structure before running commission calculations.`
    )
  }

  // 2️⃣ Get agent commission profile (optional). termsForPeriod (wave 143) replaces the LIVE read with the
  // agreement in force on the deal's date.
  let profile: any = null

  if (termsForPeriod !== undefined) {
    profile = termsForPeriod
  } else if (agentId) {
    const { data } = await supabase
      .from("agent_commission_profiles")
      .select("*")
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .maybeSingle()

    profile = data
  }

  // 3️⃣ Resolve the GROSS commission rate: deal override > brokerage default.
  // CRITICAL: the gross commission RATE (total % earned on the sale) is a property of
  // the DEAL or the brokerage — NEVER the agent's split_percent. split_percent is the
  // agent↔brokerage SPLIT of that commission (applied via splitDecimal below). The
  // former code fell back to profile.split_percent as the gross rate, so an agent on
  // an 85% split produced an ~85%-of-sale-price gross commission (and split it 85%
  // again). Fixed: the split only splits; it never sets the gross rate.
  let resolvedGrossRateDecimal: number
  let resolvedFrom: "deal_override" | "agent_profile" | "brokerage_default"

  if (dealCommissionRate != null) {
    resolvedGrossRateDecimal = dealCommissionRate / 100
    resolvedFrom = "deal_override"
  } else if (structure?.base_percentage != null) {
    resolvedGrossRateDecimal = structure.base_percentage / 100
    resolvedFrom = "brokerage_default"
  } else {
    throw new Error(
      `[commission-resolver] No commission rate configured for brokerage ${brokerageId}`
    )
  }

  const splitDecimal = profile?.split_percent != null ? Number(profile.split_percent) / 100 : 0

  const agentSide = resolvedGrossRateDecimal * splitDecimal
  const brokerageSide = resolvedGrossRateDecimal - agentSide

  // Fee/cap fields come from the agent profile when present; a profile-less agent
  // (gross rate from the brokerage default) must NOT crash — every access is null-safe.
  return {
    grossRateDecimal: resolvedGrossRateDecimal,
    resolvedFrom,
    resolvedGrossRateDecimal,

    agentBuyerSideRate: agentSide,
    agentListingSideRate: agentSide,
    brokerageBuyerSideRate: brokerageSide,
    brokerageListingSideRate: brokerageSide,

    splitDecimal,
    capAmount: Number(profile?.cap_amount ?? 0),

    transactionFeeType: profile?.transaction_fee_type ?? "flat",
    transactionFeeValue: Number(profile?.transaction_fee_value ?? profile?.transaction_fee ?? 0),

    deskFeeType: profile?.desk_fee_type ?? "flat",
    deskFeeValue: Number(profile?.desk_fee_value ?? 0),

    technologyFeeType: profile?.technology_fee_type ?? "flat",
    technologyFeeValue: Number(profile?.technology_fee_value ?? 0),

    eoFeeType: profile?.eo_fee_type ?? "flat",
    eoFeeValue: Number(profile?.eo_fee_value ?? 0),

    royaltyType: profile?.royalty_type ?? "flat",
    royaltyValue: Number(profile?.royalty_value ?? 0),

    referralType: profile?.referral_type ?? "percent",
    referralValue: Number(profile?.referral_value ?? 0),

    residualType: profile?.residual_type ?? "percent",
    residualValue: Number(profile?.residual_value ?? 0),
  }
}
