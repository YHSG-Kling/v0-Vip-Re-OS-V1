import React from "react"
import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono, Newsreader } from 'next/font/google'
import { Providers } from '@/components/providers'
// WAVE 159 (159E1): Vercel Web Analytics now loads INSIDE the website acknowledgment banner, and only while the visitor's
// analytics choice is on (Global Privacy Control honored) — app/components/forms/ConsentBoxes.tsx SiteConsentBanner.
import { SiteConsentBanner } from '@/app/components/forms/ConsentBoxes'
import { AppShell } from '@/app/components/layout/app-shell'
import './globals.css'

// WAVE 159 · ROUND Z · LANE ZC — the platform's three faces, self-hosted and subset by next/font (OFL-licensed Google fonts):
// Geist for every workflow, Geist Mono for code-like figures, and Newsreader — an editorial display serif with an optical-size
// axis — for titles (`font-display`). Each publishes a CSS variable on <html> that app/globals.css @theme reads. Before this
// the two Geist instances were created and never applied, so `font-sans` named a family no stylesheet had loaded and every
// screen rendered in the browser's fallback face.
const geistSans = Geist({ subsets: ["latin"], variable: "--font-geist-sans", display: "swap" })
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" })
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader", style: ["normal", "italic"], axes: ["opsz"], display: "swap" })

// The platform's NAME is a setting (platform_settings.product_brand), never
// hardcoded — the root metadata resolves it per request and gives every child
// page a title template so no page carries the name itself.
//
// A TENANT's public page carries the TENANT's name instead (wave 159 round QZ, lane SC1 — the review: a visitor on a
// brokerage's listing, agent page, lead form or kiosk read the platform's name in the tab). proxy.ts forwards such a page's
// path in PAGE_PATH_HEADER; the path is RE-CLASSIFIED here (tenantPublicPage — the header is a hint, never authority) and the
// tenant's name is read from the database by the path's handle (loadTenantPageName), never from the request. A tenant page
// whose tenant cannot be read gets the page's own words and no brand at all — never the platform's. Every other route keeps
// the platform's template, and the platform's pitch is not the description of a tenant's page.
export async function generateMetadata(): Promise<Metadata> {
  const { loadProductBrand, loadTenantPageName, tenantTitle } = await import('@/lib/platform/product-brand')
  const { createServiceClient } = await import('@/lib/supabase/service')
  const { PAGE_PATH_HEADER, tenantPublicPage } = await import('@/app/constants/auth')
  const { headers } = await import('next/headers')
  const tenantPage = tenantPublicPage((await headers()).get(PAGE_PATH_HEADER) ?? '')
  if (tenantPage) {
    const title = tenantTitle(await loadTenantPageName(createServiceClient(), tenantPage)) // never throws — null inside
    const { description: _platformPitch, ...tenantSafe } = baseMetadata
    return { title, appleWebApp: { capable: true, statusBarStyle: 'default', title: title.default }, ...tenantSafe }
  }
  const brand = await loadProductBrand(createServiceClient()) // never throws — defaults inside
  return {
    title: { default: brand.name, template: `%s · ${brand.name}` },
    // iOS "Add to Home Screen" installs as a standalone app with the brand name.
    appleWebApp: { capable: true, statusBarStyle: 'default', title: brand.name },
    ...baseMetadata,
  }
}

// Mobile viewport (Next 15 viewport export): edge-to-edge on notched phones
// (viewport-fit=cover) so safe-area-inset-* env() values work — the mobile
// bottom nav pads itself with env(safe-area-inset-bottom). themeColor matches
// the manifest / default brand primary (see app/manifest.ts). Wave 159 round Z (lane ZC): the platform's midnight, the colour
// of the navigation rail beneath the browser bar (--vip-midnight in app/globals.css).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#10263A',
}

const baseMetadata: Metadata = {
  description: 'AI-powered real estate operating system for agents, brokers, and teams',
  generator: 'v0.app',
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased bg-background text-foreground">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
        <SiteConsentBanner />
      </body>
    </html>
  )
}
