"use client"

import { useEffect, useState, useTransition } from "react"
import {
  listPartnersWithReferrals,
  createReferral,
  createPartner,
  deletePartner,
  updateReferralStatus,
  promotePartnerToVendor,
  addPartnerToRecruiting,
  recordSpherePartnerIntentAction,
  type ReferralPartnerRow,
  type ReferralRow,
  type CreateReferralParams,
} from "@/app/actions/referrals/referral-actions"
import { getReferralPartnerStats } from "@/app/actions/multi-persona"
// Lane SP2: a vendor partner reaches the EXISTING vendor seat invite from its partner card (owner: "a partner can become a vendor
// and part of the vendor marketplace and a user of the platform").
import { inviteVendorToPlatformAction } from "@/app/actions/vendor-invite"

// ─── TYPES ────────────────────────────────────────────────────────────────────

// This list used to be spelled out here with 5 of the 7 storable statuses —
// `assigned` and `lost` were missing, so a referral in either state matched no
// column and disappeared from the board entirely. It now comes from the one
// module that mirrors referrals_status_check.
import { REFERRAL_STATUSES, type ReferralStatus } from "@/lib/referrals/referral-status"

type PipelineStage = ReferralStatus

const PIPELINE_STAGES: { key: PipelineStage; label: string }[] = REFERRAL_STATUSES.map(
  (s) => ({ key: s.value, label: s.label }),
)

// These were DISPLAY labels — "Lender", "Commission Split" — stored straight into
// CHECK-constrained columns, so every Add Partner on this screen threw
// `violates check constraint "referral_partners_agreement_type_check"`. The
// canonical lists store a value and show a label; see the module for the proof.
import {
  REFERRAL_PARTNER_TYPES, REFERRAL_AGREEMENT_TYPES,
  referralPartnerTypeLabel, referralAgreementTypeLabel, agreementTypesForPartnerType,
  type ReferralPartnerType, type ReferralAgreementType,
} from "@/lib/referrals/partner-vocabulary"
// Lane FX-B — THE sphere KIND (partner_type 'sphere'): one predicate decides it; a sphere partner is never offered money fields.
import { isSpherePartner, SPHERE_PARTNER_WRITTEN_AGREEMENT } from "@/lib/contact-types"

const PARTNER_TYPES = REFERRAL_PARTNER_TYPES
const AGREEMENT_TYPES = REFERRAL_AGREEMENT_TYPES

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function fmt(n: number | null | undefined, prefix = "$") {
  if (n == null) return "—"
  return `${prefix}${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

function calcCommission(
  dealValue: number,
  partner: ReferralPartnerRow | null
): number {
  if (!partner) return 0
  if (partner.referral_fee_flat) return partner.referral_fee_flat
  if (partner.commission_split_percentage)
    return dealValue * (partner.commission_split_percentage / 100)
  return 0
}

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function ReferralsPage() {
  const [partners, setPartners]           = useState<ReferralPartnerRow[]>([])
  const [referrals, setReferrals]         = useState<ReferralRow[]>([])
  const [activePartner, setActivePartner] = useState<ReferralPartnerRow | null>(null)
  const [loading, setLoading]             = useState(true)
  const [error, setError]                 = useState<string | null>(null)
  const [isPending, startTransition]      = useTransition()

  // Modals
  const [showAddPartner, setShowAddPartner]     = useState(false)
  const [showAddReferral, setShowAddReferral]   = useState(false)
  const [showCalculator, setShowCalculator]     = useState(false)

  // Add partner form
  const [pName, setPName]               = useState("")
  const [pType, setPType]               = useState(PARTNER_TYPES[0].value)
  const [pAgreement, setPAgreement]     = useState(AGREEMENT_TYPES[0].value)
  const [pEmail, setPEmail]             = useState("")
  const [pPhone, setPPhone]             = useState("")
  const [pAgreementDate, setPAgreementDate] = useState("")
  const [pSplit, setPSplit]             = useState<string>("")
  const [pFlat, setPFlat]               = useState<string>("")

  // Add referral form
  const [rPartnerId, setRPartnerId]     = useState("")
  const [rSource, setRSource]           = useState("")
  const [rCommission, setRCommission]   = useState<string>("")
  const [rFirstName, setRFirstName]     = useState("")
  const [rLastName, setRLastName]       = useState("")
  const [rEmail, setREmail]             = useState("")
  const [rPhone, setRPhone]             = useState("")

  // Calculator
  const [calcDeal, setCalcDeal]         = useState<string>("")
  const [calcPartner, setCalcPartner]   = useState<ReferralPartnerRow | null>(null)

  // Lane SP2 — partner promotions (vendor / platform user / recruiting / a sphere friend who wants to buy or sell)
  const [notice, setNotice]                       = useState<string | null>(null)
  const [vendorChoices, setVendorChoices]         = useState<Array<{ value: string; label: string }> | null>(null)
  const [vendorCategory, setVendorCategory]       = useState("")
  const [intentChannel, setIntentChannel]         = useState("")
  const [recruitLinkError, setRecruitLinkError]   = useState<string | null>(null)
  // A retired partner (carried onto a contact, or removed) stays on the list, marked — it is never offered in a picker.
  const activePartners = partners.filter((p) => p.active !== false)

  // Load
  useEffect(() => {
    listPartnersWithReferrals()
      .then(({ partners, referrals, recruitLinkError }) => {
        setPartners(partners)
        setReferrals(referrals)
        setRecruitLinkError(recruitLinkError ?? null)
        if (partners.length > 0) setActivePartner(partners[0])
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => setLoading(false))
  }, [])

  function reload() {
    setLoading(true)
    listPartnersWithReferrals()
      .then(({ partners, referrals, recruitLinkError }) => {
        setPartners(partners)
        setReferrals(referrals)
        setRecruitLinkError(recruitLinkError ?? null)
        // Keep the selected partner's card in step with what the server now says (a promotion changes its links).
        setActivePartner((cur) => (cur ? partners.find((p) => p.id === cur.id) ?? null : cur))
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to reload"))
      .finally(() => setLoading(false))
  }

  // BROKERAGE-WIDE PARTNER SCORECARD.
  // Everything else on this page is derived from `referrals`, which
  // listPartnersWithReferrals scopes to THIS AGENT (and caps at 200). So the
  // partner card could only ever answer "how has this partner done for me".
  // getReferralPartnerStats answers the question the agent actually asks before
  // sending business — how does this partner convert for the BROKERAGE — and it
  // had no caller. Loaded for the selected partner only.
  const [partnerStats, setPartnerStats] = useState<{
    totalReferrals: number
    convertedReferrals: number
    totalCommission: number
    conversionRate: number
  } | null>(null)
  const [partnerStatsLoading, setPartnerStatsLoading] = useState(false)

  useEffect(() => {
    if (!activePartner) { setPartnerStats(null); return }
    let cancelled = false
    setPartnerStatsLoading(true)
    setPartnerStats(null)
    getReferralPartnerStats(activePartner.id)
      .then((s) => { if (!cancelled) setPartnerStats(s) })
      .catch(() => { if (!cancelled) setPartnerStats(null) })
      .finally(() => { if (!cancelled) setPartnerStatsLoading(false) })
    return () => { cancelled = true }
  }, [activePartner])

  // Derived
  const partnerReferrals = activePartner
    ? referrals.filter((r) => r.partner_id === activePartner.id)
    : referrals

  const totalCommission = referrals
    .filter((r) => r.status === "closed")
    .reduce((sum, r) => sum + (r.commission_amount ?? 0), 0)

  const closedCount = referrals.filter((r) => r.status === "closed").length

  // Handlers
  // Lane FX-B: a SPHERE partner (friend, family or neighbor) has no standing arrangement and never carries money — the form
  // offers no agreement, date, split or fee for one, and sends none (createPartner refuses them in words; m1591 at the DB).
  const pSphere = isSpherePartner({ partner_type: pType })

  function handleAddPartner(e: React.FormEvent) {
    e.preventDefault()
    startTransition(() => {
      createPartner({
        partnerName: pName,
        partnerType: pType,
        agreementType: pSphere ? SPHERE_PARTNER_WRITTEN_AGREEMENT : pAgreement,
        // These three used to be dropped on the floor: the only code that wrote
        // them lived in an orphaned function nothing called. A partner you cannot
        // email or phone is a name in a list.
        email: pEmail.trim() || undefined,
        phone: pPhone.trim() || undefined,
        agreementDate: pSphere ? undefined : pAgreementDate || undefined,
        commissionSplitPercentage: !pSphere && pSplit ? parseFloat(pSplit) : undefined,
        referralFeeFlat: !pSphere && pFlat ? parseFloat(pFlat) : undefined,
      })
        .then(() => {
          setShowAddPartner(false)
          setPName(""); setPType(PARTNER_TYPES[0].value); setPAgreement(AGREEMENT_TYPES[0].value)
          setPSplit(""); setPFlat(""); setPEmail(""); setPPhone(""); setPAgreementDate("")
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to add partner"))
    })
  }

  function handleAddReferral(e: React.FormEvent) {
    e.preventDefault()
    const params: CreateReferralParams = {
      partnerId: rPartnerId,
      referralSource: rSource || undefined,
      commissionAmount: rCommission ? parseFloat(rCommission) : undefined,
      referredPerson: (rFirstName || rLastName || rEmail || rPhone)
        ? { firstName: rFirstName, lastName: rLastName, email: rEmail, phone: rPhone }
        : undefined,
    }
    startTransition(() => {
      createReferral(params)
        .then(() => {
          setShowAddReferral(false)
          setRPartnerId(""); setRSource(""); setRCommission("")
          setRFirstName(""); setRLastName(""); setREmail(""); setRPhone("")
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to add referral"))
    })
  }

  function handleRemovePartner(partner: ReferralPartnerRow) {
    const referralCount = referrals.filter((r) => r.partner_id === partner.id).length
    if (referralCount > 0) {
      setError(
        `${partner.partner_name} has ${referralCount} referral${referralCount === 1 ? "" : "s"} recorded against it and cannot be removed.`,
      )
      return
    }
    if (!window.confirm(`Remove ${partner.partner_name} from your referral partners?`)) return
    setError(null)
    startTransition(() => {
      deletePartner(partner.id)
        .then(() => {
          if (activePartner?.id === partner.id) setActivePartner(null)
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to remove partner"))
    })
  }

  // ── Lane SP2: promotions, each through its EXISTING door; nothing happens without this click ─────────────────────
  function handleMakeVendor(partner: ReferralPartnerRow) {
    setError(null); setNotice(null)
    startTransition(() => {
      promotePartnerToVendor({ partnerId: partner.id, category: vendorChoices ? vendorCategory || null : null })
        .then((r) => {
          if (r.chooseCategory && r.chooseCategory.length > 0) {
            setVendorChoices(r.chooseCategory); setVendorCategory(r.chooseCategory[0].value)
            setNotice(r.error ?? "Choose the vendor category.")
            return
          }
          // Lane FX-C: a vendor with this partner's name already exists — OFFERED, never linked without this confirmation.
          if (!r.success && r.linkOffer) {
            const offer = r.linkOffer
            if (!window.confirm(`A vendor named "${offer.vendorName}" is already in your directory.\n\nLink ${partner.partner_name} to that vendor? No new vendor is created.`)) { setNotice(r.error ?? "Nothing was created."); return }
            promotePartnerToVendor({ partnerId: partner.id, linkVendorId: offer.vendorId })
              .then((l) => {
                if (!l.success) { setError(l.error ?? "The partner was not linked."); return }
                setNotice(`${partner.partner_name} is linked to the vendor "${offer.vendorName}" — no second vendor was created.`)
                reload()
              })
              .catch((e: unknown) => setError(e instanceof Error ? e.message : "The partner was not linked"))
            return
          }
          if (!r.success) { setError(r.error ?? "The vendor was not created."); if (r.alreadyLinked) reload(); return }
          setVendorChoices(null); setVendorCategory("")
          setNotice(`${partner.partner_name} is now a vendor on your bench — it goes through the same verification as any vendor you add.${r.warning ? ` ${r.warning}` : ""}`)
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "The vendor was not created"))
    })
  }

  function handleInviteVendor(partner: ReferralPartnerRow) {
    if (!partner.vendor_id) return
    setError(null); setNotice(null)
    startTransition(() => {
      inviteVendorToPlatformAction({ vendorId: partner.vendor_id as string })
        .then((r) => {
          if (!r.ok) { setError(r.error ?? "The invitation was not created."); return }
          setNotice(r.emailSent === false
            ? `Invitation created, but the email did not go out (${r.emailError ?? "unknown"}). Share this link yourself: ${r.inviteUrl ?? ""}`
            : `Invitation ${r.reused ? "re-sent" : "sent"} to ${partner.partner_name}.`)
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "The invitation was not created"))
    })
  }

  function handleAddToRecruiting(partner: ReferralPartnerRow) {
    setError(null); setNotice(null)
    startTransition(() => {
      addPartnerToRecruiting({ partnerId: partner.id })
        .then((r) => {
          if (!r.success) { setError(r.error ?? "Not added to recruiting."); return }
          setNotice(r.warning ?? `${partner.partner_name} is in your recruiting pipeline.`)
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Not added to recruiting"))
    })
  }

  function handleSphereIntent(partner: ReferralPartnerRow, intent: "buyer" | "seller" | "both") {
    const said = intent === "both" ? "buy and sell" : intent === "seller" ? "sell" : "buy"
    if (!window.confirm(`${partner.partner_name} wants to ${said}? They become a contact of the agent who keeps them, right away.`)) return
    setError(null); setNotice(null)
    startTransition(() => {
      recordSpherePartnerIntentAction({ partnerId: partner.id, intent, inquiryChannel: intentChannel || null })
        .then((r) => {
          if (!r.success) { setError(r.error ?? "Not recorded."); return }
          setNotice(`${partner.partner_name} is now a contact of their agent (they want to ${said}).${r.warning ? ` ${r.warning}` : ""}`)
          setIntentChannel("")
          reload()
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Not recorded"))
    })
  }

  function handleStatusChange(referralId: string, status: PipelineStage) {
    startTransition(() => {
      updateReferralStatus(referralId, status)
        .then(() => reload())
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed to update status"))
    })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground font-sans">
        Loading referrals...
      </div>
    )
  }

  return (
    <div className="font-sans min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-4 py-8">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Referral Intelligence</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage partners, track pipeline, and analyze commissions.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setShowCalculator(true)}
              className="px-3 py-2 text-sm border border-border rounded-md bg-background hover:bg-muted transition-colors"
            >
              Commission Calculator
            </button>
            <button
              onClick={() => setShowAddReferral(true)}
              disabled={activePartners.length === 0}
              className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              + New Referral
            </button>
            <button
              onClick={() => setShowAddPartner(true)}
              className="px-3 py-2 text-sm border border-border rounded-md bg-background hover:bg-muted transition-colors"
            >
              + Add Partner
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-destructive/10 text-destructive rounded-md text-sm">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 p-3 bg-primary/10 text-foreground rounded-md text-sm" role="status">
            {notice}
          </div>
        )}
        {recruitLinkError && (
          <div className="mb-4 p-3 bg-muted text-muted-foreground rounded-md text-sm">
            {recruitLinkError}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: "Partners",           value: activePartners.length },
            { label: "Total Referrals",    value: referrals.length },
            { label: "Closed Deals",       value: closedCount },
            { label: "Commission Earned",  value: fmt(totalCommission) },
          ].map((s) => (
            <div key={s.label} className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className="text-2xl font-bold mt-1">{s.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

          {/* Partner List */}
          <div className="lg:col-span-1">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Partners
            </h2>
            {partners.length === 0 ? (
              <p className="text-sm text-muted-foreground">No partners yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {partners.map((p) => {
                  const count = referrals.filter((r) => r.partner_id === p.id).length
                  return (
                    <div
                      key={p.id}
                      className={`w-full rounded-lg border transition-colors ${
                        activePartner?.id === p.id
                          ? "border-primary bg-primary/5"
                          : "border-border bg-card hover:bg-muted"
                      }`}
                    >
                      <button
                        onClick={() => { setActivePartner(p); setVendorChoices(null); setNotice(null) }}
                        className="w-full text-left p-3"
                      >
                        <p className="font-medium text-sm truncate">
                          {p.partner_name}
                          {p.active === false && (
                            <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">Inactive</span>
                          )}
                        </p>
                        {/* partner_type is a stored VALUE ("mortgage_broker"); this
                            was printing it raw at the agent. */}
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {referralPartnerTypeLabel(p.partner_type)} · {count} referrals
                        </p>
                        {/* Written by createPartner and by the business-card scan, and
                            shown nowhere until now. */}
                        {p.email && (
                          <p className="text-xs text-muted-foreground truncate">{p.email}</p>
                        )}
                        {p.phone && (
                          <p className="text-xs text-muted-foreground truncate">{p.phone}</p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {referralAgreementTypeLabel(p.agreement_type)}
                          {p.agreement_date
                            ? ` · since ${new Date(p.agreement_date).toLocaleDateString()}`
                            : ""}
                        </p>
                        {p.commission_split_percentage != null && (
                          <p className="text-xs text-muted-foreground">
                            {p.commission_split_percentage}% split
                          </p>
                        )}
                        {p.referral_fee_flat != null && (
                          <p className="text-xs text-muted-foreground">
                            {fmt(p.referral_fee_flat)} flat fee
                          </p>
                        )}
                      </button>
                      {/* deletePartner existed as a real, tenant-scoped server action and
                          had no surface — its only caller was a compensating-transaction
                          rollback inside the referral pipeline panel, which no longer
                          creates throwaway partners. A partner with referrals against it
                          is not removable: the rows would be orphaned. */}
                      <div className="px-3 pb-2">
                        <button
                          type="button"
                          onClick={() => handleRemovePartner(p)}
                          disabled={isPending || count > 0}
                          title={
                            count > 0
                              ? "This partner has referrals recorded against it and cannot be removed."
                              : "Remove this partner"
                          }
                          className="text-xs text-muted-foreground hover:text-destructive disabled:opacity-40 disabled:hover:text-muted-foreground"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Brokerage-wide scorecard for the selected partner */}
            {activePartner && (
              <div className="mt-4 rounded-lg border border-border bg-card p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {activePartner.partner_name} — brokerage-wide
                </p>
                {partnerStatsLoading ? (
                  <p className="text-xs text-muted-foreground mt-2">Loading…</p>
                ) : partnerStats ? (
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-muted-foreground">Referrals</p>
                      <p className="font-semibold text-sm">{partnerStats.totalReferrals}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Converted</p>
                      <p className="font-semibold text-sm">{partnerStats.convertedReferrals}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Conversion</p>
                      <p className="font-semibold text-sm">{partnerStats.conversionRate.toFixed(0)}%</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Commission</p>
                      <p className="font-semibold text-sm">{fmt(partnerStats.totalCommission)}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground mt-2">
                    Brokerage-wide stats unavailable.
                  </p>
                )}
              </div>
            )}

            {/* Lane SP2 — WHAT THIS PARTNER CAN BECOME, each through the existing door, only on this click. */}
            {activePartner && (
              <div className="mt-4 rounded-lg border border-border bg-card p-3 text-xs">
                <p className="font-semibold text-muted-foreground uppercase tracking-wide">Next step for this partner</p>
                {activePartner.active === false ? (
                  <p className="mt-2 text-muted-foreground">
                    Inactive — kept for the record{activePartner.notes ? `: ${activePartner.notes.split("\n").slice(-1)[0]}` : "."} Not offered in any picker.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-2">
                    {isSpherePartner(activePartner) && (
                      <div className="rounded-md border border-border p-2">
                        <p className="font-medium">In your sphere. They want to…</p>
                        <p className="text-muted-foreground mt-0.5">They become a contact of the agent who keeps them, right away — no Lead Desk.</p>
                        <label className="mt-1 block text-muted-foreground">
                          How they told you
                          <select
                            value={intentChannel}
                            onChange={(e) => setIntentChannel(e.target.value)}
                            className="mt-1 w-full rounded border border-border bg-background px-2 py-1"
                          >
                            <option value="">In person / not said</option>
                            <option value="voice">Phone call</option>
                            <option value="sms">Text message</option>
                            <option value="email">Email</option>
                          </select>
                        </label>
                        <div className="mt-2 flex gap-1">
                          {([["buyer", "Buy"], ["seller", "Sell"], ["both", "Both"]] as const).map(([v, label]) => (
                            <button
                              key={v}
                              type="button"
                              disabled={isPending}
                              onClick={() => handleSphereIntent(activePartner, v)}
                              className="flex-1 rounded border border-border px-2 py-1 hover:bg-muted disabled:opacity-50"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {activePartner.vendor_id ? (
                      <div className="rounded-md border border-border p-2">
                        <p className="font-medium">A vendor on your bench</p>
                        <div className="mt-1 flex gap-2">
                          <a href={`/dashboard/vendors?vendor=${activePartner.vendor_id}`} className="underline">Open vendor</a>
                          <button type="button" disabled={isPending} onClick={() => handleInviteVendor(activePartner)} className="underline disabled:opacity-50">
                            Invite to the platform
                          </button>
                        </div>
                      </div>
                    ) : activePartner.partner_type !== "real_estate_agent" && !isSpherePartner(activePartner) ? (
                      <div className="rounded-md border border-border p-2">
                        <p className="font-medium">Make them a vendor</p>
                        {vendorChoices && (
                          <select
                            value={vendorCategory}
                            onChange={(e) => setVendorCategory(e.target.value)}
                            className="mt-1 w-full rounded border border-border bg-background px-2 py-1"
                          >
                            {vendorChoices.map((c) => (
                              <option key={c.value} value={c.value}>{c.label}</option>
                            ))}
                          </select>
                        )}
                        <button type="button" disabled={isPending} onClick={() => handleMakeVendor(activePartner)} className="mt-1 underline disabled:opacity-50">
                          {vendorChoices ? "Create vendor" : "Make vendor"}
                        </button>
                      </div>
                    ) : null}
                    {activePartner.partner_type === "real_estate_agent" && (
                      <div className="rounded-md border border-border p-2">
                        <p className="font-medium">An agent</p>
                        {activePartner.user_id ? (
                          <p className="text-muted-foreground mt-0.5">Already a user of the platform.</p>
                        ) : activePartner.recruit_id ? (
                          <p className="text-muted-foreground mt-0.5">In your recruiting pipeline.</p>
                        ) : (
                          <button type="button" disabled={isPending} onClick={() => handleAddToRecruiting(activePartner)} className="mt-1 underline disabled:opacity-50">
                            Add to recruiting
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Pipeline */}
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Pipeline{activePartner ? ` — ${activePartner.partner_name}` : " (All)"}
              </h2>
              {activePartner && (
                <button
                  onClick={() => setActivePartner(null)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Show all
                </button>
              )}
            </div>

            {/* Kanban */}
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
              {PIPELINE_STAGES.map((stage) => {
                const stageReferrals = partnerReferrals.filter(
                  (r) => r.status === stage.key
                )
                return (
                  <div key={stage.key} className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      {stage.label}
                      <span className="ml-1 text-foreground">({stageReferrals.length})</span>
                    </div>
                    {stageReferrals.map((r) => (
                      <div
                        key={r.id}
                        className="bg-card border border-border rounded-md p-2 text-xs"
                      >
                        {/* partner_id is nullable — a referral does not have to come
                            from a partner record. This read "Unknown" for those, which
                            said the data was missing rather than that there is no
                            partner. The referred person's name is the honest fallback. */}
                        <p className="font-medium truncate">
                          {r.referral_partners?.partner_name ?? r.referral_name ?? "Direct referral"}
                        </p>
                        <p className="text-muted-foreground truncate">
                          {r.referral_source ?? "No source"}
                        </p>
                        {r.commission_amount != null && (
                          <p className="text-foreground font-medium mt-1">
                            {fmt(r.commission_amount)}
                          </p>
                        )}
                        <p className="text-muted-foreground mt-1">
                          {new Date(r.created_at).toLocaleDateString()}
                        </p>
                        {/* Stage advance — hidden on the terminal states (closed, lost). */}
                        {!REFERRAL_STATUSES.find((s) => s.value === stage.key)?.terminal && (
                          <select
                            value={r.status}
                            onChange={(e) =>
                              handleStatusChange(r.id, e.target.value as PipelineStage)
                            }
                            disabled={isPending}
                            className="mt-1 w-full text-xs bg-background border border-border rounded p-0.5"
                          >
                            {PIPELINE_STAGES.map((s) => (
                              <option key={s.key} value={s.key}>{s.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                    {stageReferrals.length === 0 && (
                      <div className="bg-muted/40 border border-dashed border-border rounded-md p-2 text-xs text-muted-foreground text-center">
                        Empty
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ── ADD PARTNER MODAL ─────────────────────────────────────────────── */}
      {showAddPartner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold mb-4">Add Referral Partner</h2>
            <form onSubmit={handleAddPartner} className="flex flex-col gap-3">
              <input
                required
                placeholder="Partner Name"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Type</label>
                  <select
                    value={pType}
                    onChange={(e) => setPType(e.target.value as ReferralPartnerType)}
                    className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                  >
                    {PARTNER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                {pSphere ? (
                  <p className="text-xs text-muted-foreground self-end pb-2">
                    Sphere of influence — no agreement, no referral fee.
                  </p>
                ) : (
                <div>
                  <label className="text-xs text-muted-foreground">Agreement</label>
                  <select
                    value={pAgreement}
                    onChange={(e) => setPAgreement(e.target.value as ReferralAgreementType)}
                    className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                  >
                    {agreementTypesForPartnerType(pType).map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Email</label>
                  <input
                    type="email"
                    value={pEmail}
                    onChange={(e) => setPEmail(e.target.value)}
                    placeholder="partner@example.com"
                    className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Phone</label>
                  <input
                    type="tel"
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    placeholder="(512) 555-0134"
                    className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                  />
                </div>
              </div>
              {!pSphere && (<>
              <div>
                <label className="text-xs text-muted-foreground">Agreement signed</label>
                <input
                  type="date"
                  value={pAgreementDate}
                  onChange={(e) => setPAgreementDate(e.target.value)}
                  className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Split %</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    placeholder="e.g. 25"
                    value={pSplit}
                    onChange={(e) => setPSplit(e.target.value)}
                    className="w-full mt-1 px-3 py-2 text-sm border border-border rounded-md bg-background"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Flat Fee $</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    placeholder="e.g. 500"
                    value={pFlat}
                    onChange={(e) => setPFlat(e.target.value)}
                    className="w-full mt-1 px-3 py-2 text-sm border border-border rounded-md bg-background"
                  />
                </div>
              </div>
              </>)}
              <div className="flex justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPartner(false)}
                  className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                >
                  {isPending ? "Saving..." : "Add Partner"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── ADD REFERRAL MODAL ────────────────────────────────────────────── */}
      {showAddReferral && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold mb-4">New Referral</h2>
            <form onSubmit={handleAddReferral} className="flex flex-col gap-3">
              <div>
                <label className="text-xs text-muted-foreground">Partner *</label>
                <select
                  required
                  value={rPartnerId}
                  onChange={(e) => setRPartnerId(e.target.value)}
                  className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                >
                  <option value="">Select partner...</option>
                  {activePartners.map((p) => (
                    <option key={p.id} value={p.id}>{p.partner_name}</option>
                  ))}
                </select>
              </div>
              <input
                placeholder="Source (e.g. open house, event)"
                value={rSource}
                onChange={(e) => setRSource(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Expected Commission $"
                value={rCommission}
                onChange={(e) => setRCommission(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background"
              />
              <p className="text-xs text-muted-foreground font-medium">
                Referred Person (optional — creates contact if email/phone provided)
              </p>
              <div className="grid grid-cols-2 gap-3">
                <input
                  placeholder="First Name"
                  value={rFirstName}
                  onChange={(e) => setRFirstName(e.target.value)}
                  className="px-3 py-2 text-sm border border-border rounded-md bg-background"
                />
                <input
                  placeholder="Last Name"
                  value={rLastName}
                  onChange={(e) => setRLastName(e.target.value)}
                  className="px-3 py-2 text-sm border border-border rounded-md bg-background"
                />
              </div>
              <input
                type="email"
                placeholder="Email"
                value={rEmail}
                onChange={(e) => setREmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background"
              />
              <input
                type="tel"
                placeholder="Phone"
                value={rPhone}
                onChange={(e) => setRPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-md bg-background"
              />
              <div className="flex justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setShowAddReferral(false)}
                  className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                >
                  {isPending ? "Saving..." : "Add Referral"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── COMMISSION CALCULATOR MODAL ───────────────────────────────────── */}
      {showCalculator && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-sm p-6">
            <h2 className="text-lg font-semibold mb-4">Commission Calculator</h2>
            <div className="flex flex-col gap-3">
              <div>
                <label className="text-xs text-muted-foreground">Deal Value $</label>
                <input
                  type="number"
                  step="1000"
                  min="0"
                  placeholder="e.g. 500000"
                  value={calcDeal}
                  onChange={(e) => setCalcDeal(e.target.value)}
                  className="w-full mt-1 px-3 py-2 text-sm border border-border rounded-md bg-background"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Partner</label>
                <select
                  value={calcPartner?.id ?? ""}
                  onChange={(e) =>
                    setCalcPartner(activePartners.find((p) => p.id === e.target.value) ?? null)
                  }
                  className="w-full mt-1 px-2 py-2 text-sm border border-border rounded-md bg-background"
                >
                  <option value="">Select partner...</option>
                  {activePartners.map((p) => (
                    <option key={p.id} value={p.id}>{p.partner_name}</option>
                  ))}
                </select>
              </div>
              {calcDeal && calcPartner && (
                <div className="bg-muted rounded-md p-4 mt-2">
                  <p className="text-sm text-muted-foreground">Estimated Commission</p>
                  <p className="text-3xl font-bold mt-1 text-foreground">
                    {fmt(calcCommission(parseFloat(calcDeal), calcPartner))}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {calcPartner.referral_fee_flat != null
                      ? `Flat fee: ${fmt(calcPartner.referral_fee_flat)}`
                      : `${calcPartner.commission_split_percentage ?? 0}% of deal value`}
                  </p>
                </div>
              )}
              <button
                onClick={() => setShowCalculator(false)}
                className="mt-2 px-4 py-2 text-sm border border-border rounded-md hover:bg-muted w-full"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
