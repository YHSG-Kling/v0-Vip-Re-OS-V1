/**
 * scripts/wave160-pilot-a-packet.ts — SAMPLE forms and fictional parties for Pilot A.
 *
 * These are NOT state association forms (those are licensed and are not in this repo). Each is a small AcroForm PDF with the
 * field names such a form carries, so the FormWizard's own fill path can be run and read back. Every page says so.
 */
import { PDFDocument, StandardFonts } from "pdf-lib"

export interface SampleField { name: string; required?: boolean }
export async function sampleForm(title: string, fields: SampleField[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText(title, { x: 40, y: 752, size: 15, font })
  page.drawText("SAMPLE FORM - fictional parties - not a state association form - not for signature", { x: 40, y: 736, size: 9, font })
  const form = doc.getForm()
  let y = 706
  for (const f of fields) {
    page.drawText(`${f.name}${f.required ? " *" : ""}`, { x: 40, y: y + 5, size: 9, font })
    const t = form.createTextField(f.name)
    if (f.required) t.enableRequired()
    t.addToPage(page, { x: 220, y, width: 350, height: 18, font })
    y -= 26
  }
  return doc.save()
}

const F = (name: string, required = true): SampleField => ({ name, required })
export const LISTING_FIELDS = [F("Seller Name"), F("Property Address"), F("Property City"), F("Property State"), F("Property Zip"), F("Legal Description"), F("List Price"), F("Listing Start Date"), F("Listing Expiration Date"), F("Representation"), F("Listing Agent Name"), F("Special Terms", false)]
export const OFFER_FIELDS = [F("Buyer Name"), F("Seller Name"), F("Property Address"), F("Property City"), F("Property State"), F("Property Zip"), F("Offer Price"), F("Earnest Money"), F("Financing Type"), F("Closing Date"), F("Inspection Period Days"), F("Financing Contingency Days"), F("Buyer Agent Name")]
export const COUNTER_FIELDS = [F("Buyer Name"), F("Seller Name"), F("Property Address"), F("Original Offer Price"), F("Counter Price"), F("Counter Closing Date"), F("Counter Response Deadline"), F("Counter Terms", false), F("Listing Agent Name", false)]
