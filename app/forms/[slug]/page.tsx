// TRACK B: Public form page — server component fetches form by slug
// Form fill = TCPA consent. No lead created.

import { createServiceClient } from '@/lib/supabase/service'
import { notFound } from 'next/navigation'
import FormRenderer from './FormRenderer'
import { tenantPageMetadata } from "@/lib/platform/product-brand"

interface PageProps {
  params: Promise<{ slug: string }>
}

/** The tab names the form and whose it is (wave 159 round QZ, lane SC3 — it carried the platform's default title). */
export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params
  const supabase = createServiceClient()
  const { data: form } = await supabase
    .from('lead_capture_forms')
    .select('name, brokerage_id, agent_id')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()
  // The one tenant-page shape (wave 159 round QZ, lane SC1d — lib/platform/product-brand.ts tenantPageMetadata): absolute.
  if (!form) return tenantPageMetadata('Form not found', null)
  const { leadMagnetConsentBrand } = await import('@/lib/kernel/lead-magnets')
  const brandName = await leadMagnetConsentBrand(supabase, form.brokerage_id, (form as { agent_id?: string | null }).agent_id ?? null)
  return tenantPageMetadata(form.name, brandName === 'our brokerage' ? null : brandName)
}

export default async function FormPage({ params }: PageProps) {
  const { slug } = await params
  const supabase = createServiceClient()

  const { data: form } = await supabase
    .from('lead_capture_forms')
    .select('id, name, slug, fields, tcpa_disclosure_text, thank_you_message, redirect_url, brokerage_id, agent_id')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()

  if (!form) notFound()
  // C15 (wave 148, lane 148B): the consent names the form's agent / brokerage — THE one rule the kernel re-renders it with.
  const { leadMagnetConsentBrand } = await import('@/lib/kernel/lead-magnets')
  const consentBrandName = await leadMagnetConsentBrand(supabase, form.brokerage_id, (form as { agent_id?: string | null }).agent_id ?? null)

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-lg">
        {/* Whose form this is — the same name the consent words carry. */}
        {consentBrandName !== 'our brokerage' && <p className="mb-1 text-sm font-semibold text-muted-foreground" data-form-brand>{consentBrandName}</p>}
        <h1 className="text-2xl font-semibold text-foreground mb-6 text-balance">{form.name}</h1>
        <FormRenderer form={form} consentBrandName={consentBrandName} />
      </div>
    </main>
  )
}
