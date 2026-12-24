'use client';

import React, { useState } from 'react';
import { updateGlobalSettings } from '@/app/actions/settings/update-global-settings';
import { uploadLogo } from '@/app/actions/onboarding/brand';
import { SettingsCard } from './SettingsCard';
import { useFormChange } from '@/hooks/use-form-change';

interface BrandingFormProps {
  initialData: any;
}

export function BrandingForm({ initialData }: BrandingFormProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [formData, setFormData] = useState({
    primary_color: initialData?.primary_color || '#3B82F6',
    secondary_color: initialData?.secondary_color || '#10B981',
    font_family: initialData?.font_family || 'Inter',
    // Wave 159 (lane R4): the column is global_settings.app_logo_url — the one the writer's allow-list admits and the
    // logo upload writes. This form read and wrote `logo_url`, which is no column: it always showed empty and every save
    // dropped the logo silently.
    app_logo_url: initialData?.app_logo_url || '',
  });
  const [uploading, setUploading] = useState(false);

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
    setLoading(true);
    setError('');
    setSuccess(false);

    try {
      const result = await updateGlobalSettings({
        id: initialData.id,
        ...formData,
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
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Primary color</label>
          <div className="flex gap-2">
            <input
              type="color"
              name="primary_color"
              value={formData.primary_color}
              onChange={handleChange}
              className="h-10 w-20 rounded border border-gray-300"
            />
            <input
              type="text"
              value={formData.primary_color}
              onChange={handleChange}
              name="primary_color"
              placeholder="#3B82F6"
              aria-label="Primary color hex value"
              className="w-36 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Secondary color</label>
          <div className="flex gap-2">
            <input
              type="color"
              name="secondary_color"
              value={formData.secondary_color}
              onChange={handleChange}
              className="h-10 w-20 rounded border border-gray-300"
            />
            <input
              type="text"
              value={formData.secondary_color}
              onChange={handleChange}
              name="secondary_color"
              placeholder="#10B981"
              aria-label="Secondary color hex value"
              className="w-36 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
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
                <span className="px-2 text-center text-xs text-gray-500">No logo yet</span>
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
