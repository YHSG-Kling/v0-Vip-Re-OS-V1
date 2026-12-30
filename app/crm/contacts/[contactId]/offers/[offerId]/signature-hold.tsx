/**
 * SIGNED BY SOME, NOT YET A CONTRACT (wave 160, pilot A). An accepted offer with no deal says what blocks it, who has to sign and
 * what each person does next. Read-only: the required signers and the hold wording are the survivor's
 * (lib/compliance/signature-completeness.ts partySigners), the same rule the transaction gate refuses on.
 */
import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { partySigners, missingSigners } from "@/lib/compliance/signature-completeness"

export async function SignatureHold({ offerId, brokerageId, listingId }: { offerId: string; brokerageId: string; listingId: string | null }) {
  const db = await createClient()
  const [seller, buyer] = await Promise.all((["seller", "buyer"] as const).map((side) => partySigners(db, { brokerageId, offerId, side })))
  if (!seller.ok || !buyer.ok) return <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm">Who still has to sign could not be read, so do not treat this offer as fully signed. Reload the page.</p>
  const people = [seller, buyer].flatMap((party, i) => {
    const side = i === 0 ? "Seller" : "Buyer"
    const owed = new Set(missingSigners(party.required, party.signed))
    return party.required.map((name) => ({ name, side, signed: !owed.has(name) }))
  })
  const owed = people.filter((p) => !p.signed)
  if (owed.length === 0 && !seller.hold) return null

  const unsure = seller.hold?.startsWith("Confirm the seller's marital status")
  const dower = !!seller.hold?.includes("releases dower")
  const spouseOf = seller.hold ? seller.required[0] ?? "the seller" : null
  const blocker = owed.length ? `${owed.map((p) => p.name).join(" and ")} has not signed` : unsure ? "the seller's marital status is not confirmed" : dower ? "the spouse's dower release" : "the spouse's signature"
  const next: Array<[string, string]> = [
    ["You", unsure ? "Ask the seller whether they are married, and record the answer on the listing" : seller.hold ? `Get the spouse's name and email, add them as a signer with the role Spouse, and send ${dower ? "the dower release" : "the contract"} to them` : `Send the signature request again to ${owed.map((p) => p.name).join(" and ")}`],
    ["Seller", seller.hold ? (unsure ? "Say whether they are married" : "Give you the spouse's name and email") : "Nothing until the missing signature is in"],
    ...(spouseOf && !unsure ? [["Spouse", dower ? "Sign the release of dower" : "Sign the contract"] as [string, string]] : []),
    ["Buyer", owed.some((p) => p.side === "Buyer") ? "Sign the contract" : "Wait: the contract is not formed yet"],
  ]
  return (
    <section aria-label="Held for a signature" data-signature-hold="" className="rounded-lg border-2 border-red-300 overflow-hidden">
      <div className="bg-red-50 px-3 py-2.5 text-red-900">
        <h2 className="text-base font-bold text-balance">Not a contract yet: held for {blocker}</h2>
        {seller.hold && <p className="mt-1 text-sm">{seller.hold}</p>}
      </div>
      <h3 className="border-t border-border px-3 pt-2 text-sm font-semibold">Who must sign</h3>
      <ul className="divide-y divide-border">
        {people.map((p) => (
          <li key={`${p.side}-${p.name}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span><span className="font-medium">{p.name}</span> <span className="text-muted-foreground">{p.side}</span></span>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${p.signed ? "border-green-300 bg-green-50 text-green-800" : "border-red-300 bg-red-50 text-red-800"}`}>{p.signed ? "Signed" : "Waiting"}</span>
          </li>
        ))}
        {spouseOf && (
          <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span><span className="font-medium">Spouse of {spouseOf}</span> <span className="text-muted-foreground">name not recorded</span></span>
            <span className="rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800">{unsure ? "To confirm" : "Waiting"}</span>
          </li>
        )}
      </ul>
      <h3 className="border-t border-border px-3 pt-2 text-sm font-semibold">Next action, by party</h3>
      <dl className="divide-y divide-border">
        {next.map(([who, what]) => <div key={who} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 px-3 py-2 text-sm"><dt className="font-semibold">{who}</dt><dd>{what}</dd></div>)}
      </dl>
      {listingId && <div className="border-t border-border p-3"><Link href={`/dashboard/listings/${listingId}`} className="flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground">Open the listing</Link></div>}
    </section>
  )
}
