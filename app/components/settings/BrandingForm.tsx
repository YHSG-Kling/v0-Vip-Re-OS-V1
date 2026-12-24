'use client';

import React, { useState } from 'react';
import { updateGlobalSettings } from '@/app/actions/settings/update-global-settings';
import { uploadLogo } from '@/app/actions/onboarding/brand';
import { SettingsCard } from './SettingsCard';
import { useFormChange } from '@/hooks/use-form-change';
import { siteBrandColor, readableTextOn } from '@/lib/platform/product-brand';

/** What the brokerage website renders its header from today (getMyPublicSiteLinks → siteBrand); null when it could not be read. */
export interface SiteBrand {
  storedColor: string | null;
  logoUrl: string | null;
  name: string | null;
}

interface BrandingFormProps {
  initialData: any;
  site?: SiteBrand | null;
}

const HEX6 = /^#[0-9a-f]{6}$/i;

/** PURE — the form's starting values (wave 159 round QZ, lane TD). The form pre-filled "#3B82F6" and "#10B981" — defaults no
 *  record held — under "The branding you save here updates it", while the live website was the tenant's dark teal. Now:
 *  · primary: the color the WEBSITE renders (brokerages.primary_color, the website's own rule — siteBrandColor); when the tenant
 *    never chose one it starts EMPTY and the form says which color the website uses meanwhile. Only when the website's brand
 *    could not be read does it fall back to the saved settings value — and then it never claims to be the website's.
 *  · secondary: the saved value, or empty ("Not set") — never an invented green.
 *  · logo: the website's logo, else the saved one. */
export function brandingFormStart(initialData: any, site: SiteBrand | null | undefined) {
  const saved = (v: unknown) => (typeof v === 'string' && HEX6.test(v.trim()) ? v.trim() : '');
  const siteColor = site ? siteBrandColor(site.storedColor) : null;
  return {
    primary_color: siteColor ? (siteColor.isSet ? siteColor.color : '') : saved(initialData?.primary_color),
    secondary_color: saved(initialData?.secondary_color),
    font_family: initialData?.font_family || 'Inter',
    // Wave 159 (lane R4): the column is global_settings.app_logo_url — the one the writer's allow-list admits and the
    // logo upload writes. This form read and wrote `logo_url`, which is no column: it always showed empty and every save
    // dropped the logo silently.
    app_logo_url: (site?.logoUrl ?? '').trim() || initialData?.app_logo_url || '',
  };
}

export function BrandingForm({ initialData, site = null }: BrandingFormProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [start] = useState(() => brandingFormStart(initialData, site));
  // The fields this form submits — each one the settings writer admits (ALLOWED_FIELDS; test:wave159-r4 F1 reads this literal).
  const [formData, setFormData] = useState({
    primary_color: start.primary_color,
    secondary_color: start.secondary_color,
    font_family: start.font_family,
    app_logo_url: start.app_logo_url,
  });
  const [uploading, setUploading] = useState(false);
  // The website's own color today — what the header shows while the field is empty.
  const siteColor = site ? siteBrandColor(site.storedColor) : null;
  const previewColor = HEX6.test(formData.primary_color) ? formData.primary_color : (siteColor?.color ?? siteBrandColor(null).color);
  const previewName = (site?.name ?? initialData?.app_name ?? '').trim() || 'Your brokerage';
  const dirty = (Object.keys(start) as Array<keyof typeof start>).some((k) => start[k] !== formData[k]);

  const onLogoFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await uploadLogo(fd);
      if (r.success && r.logoUrl) setFormData((f) => ({ ...f, app_logo_url: r.logoUrl as string }));
      else setError(r.error ?? 'The logo could not be uploaded.');
    } catch {
      setError('The logo could not be uploaded.');
    } finally {
      setUploading(false);
    }
  };

  // `handleChange` — same-body census, round 4 (2026-09-09, lane FC):
  // DELETED, byte-identical to hooks/use-form-change.ts `useFormChange`
  // (used below).
  const handleChange = useFormChange(setFormData);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    // A color is saved only as #RRGGBB — the one form the website paints (anything else it would ignore). An empty field saves
    // nothing: an unset color stays unset rather than becoming black.
    for (const [key, label] of [['primary_color', 'Primary color'], ['secondary_color', 'Secondary color']] as const) {
      if (formData[key] && !HEX6.test(formData[key])) { setError(`${label}: enter a color as #RRGGBB, or leave it empty.`); return; }
    }
    setLoading(true);

    try {
      const result = await updateGlobalSettings({
        id: initialData.id,
        font_family: formData.font_family,
        ...(formData.primary_color ? { primary_color: formData.primary_color } : {}),
        ...(formData.secondary_color ? { secondary_color: formData.secondary_color } : {}),
        // The website's logo is carried with the save (lib/kernel/global-settings.ts brandMirrorFor). When the website's brand could
        // not be read the form does not know its logo, so an untouched logo field is not sent — it would clear the website's.
        ...(site || formData.app_logo_url !== start.app_logo_url ? { app_logo_url: formData.app_logo_url } : {}),
      });

      if (result.error) {
        setError(result.error);
      } else {
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      }
    } catch (err) {
      setError('An error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SettingsCard title="Colors, font & logo">
      <form onSubmit={handleSubmit} className="space-y-4">
      {/* Fields on the left, the website's header on the right (wave 159 round QZ, lane TD): at 1440 the fields sat in a narrow
          column with the card's right half blank, and nothing showed what the website looks like. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="min-w-0 space-y-4">
        <div>
          <label htmlFor="brand-primary-hex" className="block text-sm font-medium text-gray-700 mb-2">Primary color</label>
          <div className="flex gap-2">
            <input
              type="color"
              name="primary_color"
              value={formData.primary_color || previewColor}
              onChange={handleChange}
              aria-label="Pick the primary color"
              className="h-10 w-20 rounded border border-gray-300"
            />
            <input
              id="brand-primary-hex"
              type="text"
              value={formData.primary_color}
              onChange={handleChange}
              name="primary_color"
              placeholder={siteColor ? siteColor.color : 'Not set'}
              aria-label="Primary color hex value"
              className="w-36 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
          <p className="mt-1 text-sm text-gray-600" data-testid="brand-primary-note">
            {!siteColor
              ? "Your website's current color could not be read."
              : formData.primary_color
                ? formData.primary_color === start.primary_color ? 'Your website uses this color now.' : 'Not saved yet — your website changes when you save.'
                : <>Not set — your website currently uses <span className="inline-block h-3 w-3 rounded-sm border border-gray-300 align-middle" style={{ backgroundColor: siteColor.color }} aria-hidden="true" /> {siteColor.color}, the default.</>}
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Secondary color</label>
          <div className="flex gap-2">
            <input
              type="color"
              name="secondary_color"
              value={formData.secondary_color || '#ffffff'}
              onChange={handleChange}
              aria-label="Pick the secondary color"
              className="h-10 w-20 rounded border border-gray-300"
            />
            <input
              type="text"
              value={formData.secondary_color}
              onChange={handleChange}
              name="secondary_color"
              placeholder="Not set"
              aria-label="Secondary color hex value"
              className="w-36 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
          <p className="mt-1 text-sm text-gray-600">
            {formData.secondary_color ? 'The accent on templates and marketing pieces.' : 'Not set — templates and marketing pieces use your primary color alone. Your website uses only the primary color.'}
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Font</label>
          <select
            name="font_family"
            value={formData.font_family}
            onChange={handleChange}
            className="w-full max-w-xs px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
          >
            <option value="Inter">Inter</option>
            <option value="Roboto">Roboto</option>
            <option value="Open Sans">Open Sans</option>
            <option value="Lato">Lato</option>
          </select>
        </div>

        <div>
          <p className="block text-sm font-medium text-gray-700 mb-2">Logo</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="flex h-20 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50 sm:w-40">
              {formData.app_logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- a tenant-supplied URL, previewed as given
                <img src={formData.app_logo_url} alt="Your logo" className="max-h-16 max-w-full object-contain" />
              ) : (
                <span className="px-2 text-center text-xs text-gray-600">No logo yet — your website shows your name</span>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              {/* A real button (wave 159 round QZ, lane SD): the bare browser "Choose File  No file chosen" line did not read as
                  clickable. The file input stays the control (keyboard and screen readers reach it); the label is drawn as the button. */}
              <div>
                <input id="brand-logo-file" type="file" accept="image/png,image/svg+xml,image/jpeg" disabled={uploading}
                  onChange={(e) => onLogoFile(e.target.files?.[0])} className="peer sr-only" />
                <label htmlFor="brand-logo-file"
                  className="inline-flex min-h-touch cursor-pointer items-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-blue-500 peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
                  {formData.app_logo_url ? "Replace logo" : "Upload logo"}
                </label>
                <span className="ml-2 text-xs text-gray-500">PNG, SVG or JPEG</span>
              </div>
              {uploading && <p className="text-xs text-gray-500">Uploading…</p>}
              <label className="block text-xs text-gray-600" htmlFor="brand-logo-url">
                Or paste a link to your logo
                <input
                  id="brand-logo-url"
                  type="url"
                  name="app_logo_url"
                  value={formData.app_logo_url}
                  onChange={handleChange}
                  placeholder="https://example.com/logo.png"
                  className="mt-1 w-full max-w-xl px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </label>
            </div>
          </div>
        </div>

      </div>

        {/* The top of the website as these settings draw it — the same parts app/site/[slug] draws: the brand color behind, the logo
            when there is one, the name. Live as the fields change. */}
        <aside aria-label="Preview of your website's header" className="space-y-2" data-testid="brand-preview">
          <p className="text-sm font-medium text-gray-700">Your website&apos;s header</p>
          <div className="overflow-hidden rounded-lg border border-gray-200">
            <div className="px-5 py-8" style={{ backgroundColor: previewColor, color: readableTextOn(previewColor) }}>
              {/^https:\/\/|^\/(?!\/)/.test(formData.app_logo_url) ? (
                // eslint-disable-next-line @next/next/no-img-element -- the tenant's logo, previewed as the website shows it
                <img src={formData.app_logo_url} alt="" className="mb-4 h-10 max-w-[12rem] object-contain" />
              ) : null}
              <p className="text-2xl font-black tracking-tight break-words">{previewName}</p>
            </div>
          </div>
          <p className="text-xs text-gray-600" data-testid="brand-preview-note">
            {dirty ? 'Not saved yet — this is how the header looks once you save.' : site ? 'This is how the top of your website looks now.' : "Your website's current look could not be read; this shows these settings."}
          </p>
        </aside>
      </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {success && (
          <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
            Saved.
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium py-2 px-6 rounded-lg transition-colors"
        >
          {loading ? 'Saving…' : 'Save colors, font & logo'}
        </button>
      </form>
    </SettingsCard>
  );
}
