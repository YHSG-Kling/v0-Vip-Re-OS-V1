'use server';

// ★ ACT-AS WRITE SEAM ★ — this writer gates through resolveWriteContext(): a
// read_only impersonation grant is refused BEFORE the kernel is reached, and
// under an active FULL grant the kernel's admin gate is handed the EFFECTIVE
// (impersonated) identity plus the acting db, so the tenant resolves from the
// impersonated seat's own users row instead of the staff row (NULL brokerage).
import { resolveWriteContext } from '@/lib/platform/acting-context';
import { updateGlobalSettings as kernelUpdateGlobalSettings } from '@/lib/kernel/global-settings';
import { sanitizeCssColor } from '@/lib/format/style';

// Non-secret fields the settings forms are allowed to write. SMTP + API keys are
// handled by dedicated hardened actions, never here.
//
// `app_name` IS NOT ON THIS LIST, DELIBERATELY. It is a MIRROR of
// `brokerages.name`, not an independently editable value. The "Brokerage Info"
// card used to type a brokerage name into app_name while nothing ever wrote
// brokerages.name — so renaming a brokerage on the settings screen changed the
// client-facing display name and NOT the column the compliance/disclosure
// resolver (lib/brokerage/compliance-identity.ts) reads. The single name field
// now writes brokerages.name and app_name is stepped forward from it, in
// app/actions/settings/brokerage-identity.ts:updateBrokerageIdentity. Adding
// app_name back here would re-open that drift.
const ALLOWED_FIELDS = [
  'app_logo_url',
  'primary_color',
  'secondary_color',
  'font_family',
  'fiscal_year_start',
  'timezone',
  'date_format',
  'currency_symbol',
  'email_notifications_enabled',
  'sms_notifications_enabled',
  'push_notifications_enabled',
] as const;

// Delegates to the kernel (single source of truth). The kernel is brokerage-scoped
// and self-seeds the row, so this succeeds on a fresh brokerage instead of
// returning "Settings not found". The client-supplied `id` is intentionally
// ignored — the row is always resolved from the caller's brokerage.
export async function updateGlobalSettings(updates: Record<string, unknown>) {
  try {
    // ACT-AS WRITE SEAM — refuses read_only impersonation outright; ctx.userId
    // is the EFFECTIVE user (the impersonated tenant identity when acting-as).
    const ctx = await resolveWriteContext();
    if (!ctx.ok) return { error: ctx.error };

    const clean: Record<string, unknown> = {};
    for (const key of ALLOWED_FIELDS) {
      if (updates[key] !== undefined) clean[key] = updates[key];
    }
    // MOUNTED (§1 orphan doctrine, wave 58 carried item): sanitizeCssColor —
    // BrandingForm.tsx's color inputs are free text, and an unvalidated
    // string here is a CSS-injection surface on every brand-facing render.
    if (clean.primary_color !== undefined) clean.primary_color = sanitizeCssColor(clean.primary_color);
    if (clean.secondary_color !== undefined) clean.secondary_color = sanitizeCssColor(clean.secondary_color);

    // WAVE 155 (lane 155R19): ONE receipt (the acting human, the SESSION tenant); the field names only — never their values.
    const { ledgerSessionAction, resultFamily } = await import('@/lib/kernel/action-ledger');
    return resultFamily(await ledgerSessionAction({ brokerageId: ctx.brokerageId ?? '', action: 'tenant.global_settings.update', actor: { type: 'user', userId: ctx.actorUserId }, subject: { type: 'brokerage', id: ctx.brokerageId ?? null }, riskClass: 'LOW_RISK_WRITE', reasonCode: 'HUMAN_REQUESTED', detail: { fields: Object.keys(clean) } }, async () => {
    await kernelUpdateGlobalSettings({ userId: ctx.userId, db: ctx.db, updates: clean as any });
    return { data: true };
    }));
  } catch (error) {
    console.error('[settings] Error updating global settings:', error);
    const message =
      error instanceof Error && error.message.startsWith('Forbidden')
        ? 'You do not have permission to change these settings.'
        : 'Failed to update settings';
    return { error: message };
  }
}
