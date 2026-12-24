'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth/useAuth';
import { isResolvedPlatformSuperadmin } from '@/lib/platform/platform-staff-roster';
import { isTenantAdminGrantRole } from '@/lib/auth/resolve-user-role';

// personal: every tier (solo agents too); brokerage: admin/broker/superadmin only.
const menuItems: Array<{ label: string; href: string; personal: boolean }> = [
  { label: 'Dashboard', href: '/settings', personal: true },
  { label: 'General', href: '/settings/general', personal: true },
  { label: 'Integrations', href: '/settings/integrations', personal: true },
  { label: 'Connections', href: '/settings/connections', personal: true },
  { label: 'CRM Sync', href: '/settings/crm', personal: true },
  { label: 'Website and telephone', href: '/settings/phone', personal: true },
  { label: 'Brand Voice', href: '/settings/brand-voice', personal: true },
  { label: 'AI Avatar & Voice', href: '/dashboard/settings/twin-studio', personal: true },
  { label: 'Branding', href: '/settings/branding', personal: true },
  { label: 'Email Templates', href: '/settings/email-templates', personal: true },
  { label: 'Notifications', href: '/settings/notifications', personal: true },
  { label: 'Commission', href: '/settings/commission', personal: false },
  { label: 'Providers', href: '/settings/providers', personal: false },
  // WAVE 159 round QZ (lane FQ7): Billing had no entry here, so an owner on /settings/billing saw a menu with nothing lit —
  // the page was reachable only by URL or the dashboard tile. The page gates SERVER-side (finance admins; others get the
  // in-place notice naming who keeps the plan), exactly like Developers.
  { label: 'Billing', href: '/settings/billing', personal: false },
  { label: 'Developers', href: '/settings/developers', personal: false },
  { label: 'Business administration', href: '/settings/users', personal: false },
];

export function SettingsSidebar() {
  const pathname = usePathname();
  const { userContext } = useAuth();
  // 'superadmin' via roles was a DEAD ARM: platform staff live in
  // users.platform_role (CLAUDE.md §4) — no live row carries the 'superadmin'
  // user_type, so that string can never appear in roles. The platform check
  // reads userContext.platformRole (populated by useAuth from the same
  // resolver the server gates use) through the roster's ONE resolved-role
  // spelling; tenant admin/broker still pass via roles.
  // Lane 90A (89D P1-5): the ONE roster (isTenantAdminGrantRole — the same
  // predicate app/settings/layout.tsx:25 admits with) instead of an
  // `['admin','broker']` literal that hid Commission / Providers / Users from
  // broker_owner, broker_admin, team_lead and compliance_officer seats the
  // layout already let in by URL.
  const isBrokerageRole =
    !!userContext?.roles.some((r) => isTenantAdminGrantRole(r)) ||
    isResolvedPlatformSuperadmin(userContext?.platformRole);
  // Developers is principal-gated SERVER-side (isTenancyPrincipal: a solo-tier
  // agent IS their own principal) — the client can't compute tier/lead
  // membership, so it must not pre-empt the server: always show the link and
  // let the page render the honest denial (mirrors app/settings/layout.tsx).
  const items = menuItems.filter((i) => i.personal || isBrokerageRole || i.href === '/settings/developers');
  // A section is lit on its own page AND on the pages under it (/settings/billing/…); the Settings home only on itself.
  const isActive = (href: string) => href === '/settings' ? pathname === href : pathname === href || !!pathname?.startsWith(`${href}/`);
  // Phones: the strip scrolls sideways, so bring the lit section into view — on a 360 screen it sat past the edge, and the
  // strip's last visible chip was cut mid-word ("Connection|s") with nothing saying more lay beyond it.
  // Wave 159 round QZ (lane SH — SH6: at 390 the lit "Branding" chip still sat past the strip's edge): the strip's OWN scroll is
  // set, never scrollIntoView (which may scroll the page too) — the pattern of app/dashboard/marketing/studio — and it re-runs
  // when the list changes (the admin sections arrive with the session, after the first paint), not only when the path does.
  const stripRef = useRef<HTMLUListElement>(null);
  const stripKey = items.map((i) => i.href).join('|');
  useEffect(() => {
    const strip = stripRef.current;
    const lit = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (strip && lit && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft = Math.max(0, strip.scrollLeft + lit.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - lit.offsetWidth) / 2);
    }
  }, [pathname, stripKey]);

  return (
    <>
      {/* Phones and tablets (wave 142, lane 142H; below lg since wave 159 round QZ, lane UF): the same sections as a horizontally
          scrolling strip above the content — the fixed 256px rail is desktop-only (app/settings/layout.tsx stacks below lg). */}
      <nav aria-label="Settings sections" className="lg:hidden border-b border-gray-200 bg-white">
        {/* The fade at the right edge says the strip scrolls: a chip cut at the edge now reads as "more this way". */}
        <ul
          ref={stripRef}
          className="flex gap-1 px-3 py-1 whitespace-nowrap overflow-x-auto snap-x scroll-px-3 [mask-image:linear-gradient(to_right,black_88%,transparent)] pr-10"
        >
          {items.map((item) => (
            <li key={item.href} className="snap-start">
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? 'page' : undefined}
                className={`inline-flex min-h-touch items-center px-3 rounded-full text-xs font-medium transition-colors ${
                  isActive(item.href) ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    <aside className="hidden lg:block w-64 bg-white border-r border-gray-200 h-full">
      <div className="px-6 py-6 border-b border-gray-200">
        <h1 className="text-xl font-bold text-gray-900">Settings</h1>
      </div>
      <nav className="p-4">
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? 'page' : undefined}
                className={`block px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  isActive(item.href)
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
    </>
  );
}
