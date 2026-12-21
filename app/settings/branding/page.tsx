'use client';

import { useEffect, useState } from 'react';
import { getGlobalSettings } from '@/app/actions/settings/global-settings-actions'; // wave 159 (159P): get-global-settings.ts merged there
import { BrandingForm } from '@/app/components/settings/BrandingForm';
import { YourWebsiteCard } from '@/app/components/settings/YourWebsiteCard';
import { BusinessRegistrationCard } from '@/app/components/settings/BusinessRegistrationCard';
import { designGalleryHref } from '@/lib/design-studio/gallery-link';

export default function BrandingPage() {
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const data = await getGlobalSettings();
        setSettings(data);
      } catch (err) {
        setError('Failed to load settings');
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  if (loading) {
    return <div className="text-center py-12">Loading...</div>;
  }

  if (error) {
    return <div className="text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-6">
      {/* Wave 159 (lane R4): the page is the website, its domain, the brand and the business details — named so, and for whom
          (app_name is the tenant's client-facing name, mirrored from brokerages.name; empty when there is no session). */}
      <div>
        {settings?.app_name ? <p className="text-sm font-medium text-gray-500">{settings.app_name}</p> : null}
        <h1 className="text-3xl font-bold text-gray-900">Website &amp; branding</h1>
        <p className="text-gray-600 mt-2">Your public website, your own domain, brand colors and logo, and the business details carriers need for texting.</p>
      </div>
      {/* The zero-hosting sites this branding feeds — live URLs, finally discoverable. */}
      <YourWebsiteCard />
      <BrandingForm initialData={settings} />
      {/* Wave 159 round QZ (lane QT): the brand kit's colors, fonts and logo are what every template is drawn in — see them on the
          pieces in the Design Studio gallery — the link is built by lib/design-studio/gallery-link.ts designGalleryHref (test:wave159-qt reads it back through readDesignGalleryRequest). */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
        <div>
          <p className="font-medium">See your brand on the templates</p>
          <p className="text-sm text-muted-foreground">Every template in the Design Studio is drawn in these colors, fonts and logo.</p>
        </div>
        <a href={designGalleryHref("brand")} className="text-sm font-medium underline underline-offset-4">Open the template gallery</a>
      </div>
      {/* Wave 84D — the registration info carrier registration (A2P 10DLC /
          toll-free) and the number-port form are PULLED from. Self-gated:
          the card renders its own refusal for a non-admin seat. */}
      <BusinessRegistrationCard />
    </div>
  );
}
