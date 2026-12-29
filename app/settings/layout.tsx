'use client';

import React, { useEffect } from 'react';
import { SettingsSidebar } from '@/app/components/settings/SettingsSidebar';
import { useAuth } from '@/lib/auth/useAuth';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { isTenantAdminGrantRole } from "@/lib/auth/resolve-user-role"
import useSWR from 'swr';

// The session tenant's name, from the SAME feed the app shell reads (app/api/dashboard/badge-counts — brokerages.name of the
// caller's own users.brokerage_id, resolved on the server from the session, never a parameter). SWR shares the shell's cache.
const tenantFetcher = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null));

// Personal "tech stack" sections every tier may manage (a solo agent inside a brokerage/team
// sets up their OWN email/phone/calendar/social/CRM, profile, brand voice, signature).
const PERSONAL_SECTIONS = new Set([
  'crm', 'phone', 'connections', 'integrations', 'brand-voice', 'branding', 'email-templates', 'notifications', 'general',
]);

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { user, userContext, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  // /settings/<section>/... → section
  const section = (pathname ?? '').split('/').filter(Boolean)[1] ?? '';
  const isPersonalSection = PERSONAL_SECTIONS.has(section);
  const isBrokerageRole = !!userContext?.roles.some(r => isTenantAdminGrantRole(r));
  // Brokerage-wide sections (billing, users, global, commission, accounting, services, providers)
  // stay admin/broker; personal-stack sections are open to any authenticated tier.
  // Developers is gated SERVER-SIDE to the tenancy principal (isTenancyPrincipal:
  // broker/admin always; the solo agent on solo tier; the team lead on team tier
  // — a solo principal carries role 'agent'). The client can't compute tier/lead
  // membership here, so it must not pre-empt the server: let the section through
  // and the page renders its honest "Principal access required" state for
  // non-principals.
  //
  // Billing is the same shape (wave 159 round QZ, lane FJ): the page gates SERVER-SIDE (app/settings/billing/page.tsx —
  // BROKERAGE_FINANCE_ADMIN_USER_TYPES) and renders the in-place notice naming who keeps the brokerage's plan and seats. The
  // client bounce here threw an agent's /settings/billing request away and landed them on /dashboard/agent with no word of why.
  // Letting the section through shows them nothing more: the server page decides, and it shows no invoice and no card.
  const hasAccess = isBrokerageRole || isPersonalSection || section === 'developers' || section === 'billing'
  // Settings has its own chrome (the app shell steps aside for /settings), so it names whose settings these are itself — wave
  // 159 round QZ, lane SH (SH2: "the chrome never names the tenant"). Until the feed answers, or when it cannot read the name,
  // nothing is shown: never a guessed tenant.
  const { data: shellFeed } = useSWR<{ tenant_name?: string | null } | null>(user ? '/api/dashboard/badge-counts' : null, tenantFetcher);
  const tenantName = typeof shellFeed?.tenant_name === 'string' && shellFeed.tenant_name.trim() ? shellFeed.tenant_name.trim() : null;

  useEffect(() => {
    if (!loading && (!user || !hasAccess)) {
      router.replace('/dashboard');
    }
  }, [loading, user, hasAccess, router])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!user || !hasAccess) {
    return null; // redirecting via useEffect
  }

  return (
    // Wave 142 (lane 142H): a column below md — the sidebar renders as a horizontal section strip there
    // (a 256px fixed rail on a 390px phone left the settings themselves ~130px wide).
    // Wave 159 round QZ (lane UF): below lg now, not md — at 768 the 256px rail left every settings page ~480px, which broke
    // Business administration's facts into 1–2-word lines. The strip and the rail switch at the SAME breakpoint
    // (app/components/settings/SettingsSidebar.tsx), so every width has exactly one of them.
    <div className="flex flex-col lg:flex-row h-screen bg-gray-50">
      <SettingsSidebar />
      <div className="flex-1 overflow-auto">
        <div className="border-b border-gray-200 bg-white sticky top-0 z-10">
          <div className="max-w-7xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between">
            <div className="min-w-0">
              {tenantName && (
                <p data-tenant-name="" className="truncate text-sm font-semibold text-gray-900" title={tenantName}>
                  {tenantName}
                </p>
              )}
            </div>
            <Link 
              href="/dashboard"
              className="flex items-center gap-2 text-sm font-medium text-gray-700 hover:text-gray-900 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Dashboard
            </Link>
          </div>
        </div>
        <div className="max-w-7xl mx-auto p-4 md:p-8">
          {children}
        </div>
      </div>
    </div>
  );
}
