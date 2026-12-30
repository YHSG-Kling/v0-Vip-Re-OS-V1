// TRACK B: Public form page — server component fetches form by slug
// Form fill = TCPA consent. No lead created.

import { logoFileReadable } from "@/lib/branding/logo-readable"
import { LogoHeld } from "@/components/branding/logo-held"
import { createServiceClient } from '@/lib/supabase/service'
import { notFound } from 'next/navigation'
import FormRenderer from './FormRenderer'
import { siteBrandColor, tenantMarkFrom, tenantPageMetadata } from "@/lib/platform/product-brand"
import { resolveBrandLogo } from "@/lib/branding/resolve-brand-context"
import { BrokerageBrand, EqualHousingFooter } from "@/app/components/portal/HomeCover"
import { tenantWebsitePath } from "@/lib/kernel/tenant-creation"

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
  // WHO REPLIES, AND HOW TO REACH THEM NOW (wave 159 round QZ, lane SE): the page was a bare form. It names who answers (the
  // same name the consent carries) and the brokerage's own phone and email when the tenant entered them — read by the FORM's
  // brokerage, never a parameter. No reply-time promise: nothing configured backs one.
  const { data: office, error: officeError } = await supabase
    .from('brokerages')
    .select('name, phone, email, logo_url, primary_color, slug, status, deleted_at')
    .eq('id', form.brokerage_id)
    .maybeSingle()
  if (officeError) console.warn('[forms] brokerage contact not read — the contact line is hidden:', officeError.message)
  const officeRow = (officeError ? null : office) as { name: string | null; phone: string | null; email: string | null; logo_url?: string | null; primary_color?: string | null; slug?: string | null; status?: string | null; deleted_at?: string | null } | null
  const replier = consentBrandName !== 'our brokerage' ? consentBrandName : officeRow?.name ?? null

  // THE BROKERAGE'S HEADER, AS ON ITS OTHER PUBLIC PAGES (wave 159 round QZ, lane YB): this page named the brand in one small
  // grey line. It now carries the same bar as the listing and agent pages — the mark, the name, the brokerage's color, and its
  // website when it serves one — and the button is painted in that color.
  const branded = consentBrandName !== 'our brokerage'
  const brand = siteBrandColor(officeRow?.primary_color)
  const brandLogo = branded ? await resolveBrandLogo({ brokerageId: form.brokerage_id }) : null
  const mark = tenantMarkFrom(branded ? { displayName: consentBrandName, visual: { logoUrl: brandLogo ?? officeRow?.logo_url ?? null, primaryColor: officeRow?.primary_color ?? null } } : null)
  const logo = brandLogo ?? officeRow?.logo_url ?? null
  if (branded) if (!logo) return <LogoHeld />
  if (branded) if (!(await logoFileReadable(logo, form.brokerage_id))) return <LogoHeld unreadable />
  const siteHref = officeRow?.slug && !officeRow.deleted_at && officeRow.status !== 'archived' ? tenantWebsitePath(officeRow.slug) : null

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Whose form this is — the same name the consent words carry. */}
      {branded && (
        <header className="border-b border-border bg-white shadow-sm" style={{ borderTopColor: brand.color, borderTopWidth: 4 }} data-form-brand>
          <div className="mx-auto flex h-14 w-full max-w-lg items-center px-4 sm:px-0">
            <BrokerageBrand name={consentBrandName} mark={mark} href={siteHref} siteAttr="data-form-brokerage-site" />
          </div>
        </header>
      )}
    <main className="flex flex-1 justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg">
        <h1 className="text-2xl font-semibold text-foreground mb-2 text-balance">{form.name}</h1>
        <div className="mb-6 space-y-1 text-sm text-muted-foreground" data-form-reply-line>
          <p>{replier ? `${replier} will reply to you by email or phone.` : 'We will reply to you by email or phone.'}</p>
          {(officeRow?.phone || officeRow?.email) && (
            <p>
              Prefer to talk now?{' '}
              {officeRow?.phone && <>Call{officeRow.name && officeRow.name !== replier ? ` ${officeRow.name} at` : ''} <a href={`tel:${officeRow.phone}`} className="font-medium text-foreground underline underline-offset-2">{officeRow.phone}</a></>}
              {officeRow?.phone && officeRow?.email ? ' or ' : ''}
              {officeRow?.email && <>{officeRow?.phone ? 'email' : 'Email'} <a href={`mailto:${officeRow.email}`} className="font-medium text-foreground underline underline-offset-2">{officeRow.email}</a></>}
              .
            </p>
          )}
        </div>
        <FormRenderer form={form} consentBrandName={consentBrandName} brandColor={brand.isSet ? brand.color : undefined} />
      </div>
    </main>
      <EqualHousingFooter brokerageName={replier ?? officeRow?.name} />
    </div>
  )
}
