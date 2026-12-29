import type { Metadata } from "next"
import { tenantPageMetadata } from "@/lib/platform/product-brand"
import { EventRegistrationView, loadRegistrationEvent } from "./registration-view"

/**
 * THE PLATFORM-ORIGIN REGISTRATION ADDRESS (C22 — wave 148, lane 148H). Since wave 149 (lane 149F, rulings 11 + 12) the canonical
 * address is INSIDE the tenant's own website (app/site/[slug]/events/[eventId]); this one stays for a tenant with no site slug and
 * for links already sent. Both render THE one view (./registration-view.tsx — tenant brand, situation questions, C15 consent).
 */
/** The host's own tab (wave 159 round QZ, lane SC1d — tenantPageMetadata): the event's brand, read by the view's own public read. */
export async function generateMetadata({ params }: { params: Promise<{ eventId: string }> }): Promise<Metadata> {
  const { eventId } = await params
  const loaded = await loadRegistrationEvent(eventId) // an event the page refuses is the same notFound() here
  return tenantPageMetadata(`Register for ${loaded.title}`, loaded.brand.displayName)
}

export default async function EventRegistrationPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  return <EventRegistrationView eventId={eventId} />
}
