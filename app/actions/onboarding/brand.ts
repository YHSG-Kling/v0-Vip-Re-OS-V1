"use server"

// ============================================================
// SYSTEM: L11-S02 — Brand Setup Wizard Server Actions
// VIP Real Estate AI OS — Layer 11
// ============================================================
//
// Brand setup is brokerage-wide config. Previously any signed-in agent
// in a brokerage could mutate colors, voice profile, templates, and
// publish brand changes for the entire brokerage. All save* + publish
// + uploadLogo paths now require admin / broker / broker_owner role.

import { decodesAsImage, logoFileReadable, LOGO_UNREADABLE } from "@/lib/branding/logo-readable"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { KernelEvent } from "@/lib/kernel/events"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { brokerageLogoRefusal } from "@/lib/branding/logo-authority"
import { resolveActingContext, READ_ONLY_ACTING_ERROR, decideClaimedTenant } from "@/lib/platform/acting-context"
import { sanitizeCssColor } from "@/lib/format/style"

// TRUE ADMIN GATE (operational: branding/onboarding) — repointed to the ONE
// tenant roster (isAdminOrBroker below). 'superadmin'/'super_admin' were dead:
// 0 live rows store either users.user_type spelling.
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { checkUpload } from "@/lib/storage/file-limits"
import { normalizeFormalityLevel } from "@/lib/branding/formality"

/**
 * Brand config is brokerage-wide + admin-gated. Now IMPERSONATION-AWARE: when a platform
 * staff member is acting-as a tenant, resolveActingContext yields the TARGET brokerage +
 * a service client (so the write isn't blocked by the target's RLS) + a read-only flag.
 * A normal tenant admin keeps their own RLS-scoped client — nothing about that path changes.
 * Writers must call assertWritable() and write THROUGH the returned `db`, keyed to `brokerageId`.
 */
async function requireBrandAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; db: any; readOnly: boolean; isImpersonating: boolean }
  | { ok: false; error: string }
> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.userId) return { ok: false, error: "Unauthorized" }
  if (!ctx.brokerageId) return { ok: false, error: "Brokerage not found" }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { ok: false, error: "Forbidden: brokerage admin only" }
  }
  return { ok: true, userId: ctx.userId, brokerageId: ctx.brokerageId, db: ctx.db, readOnly: ctx.readOnly, isImpersonating: ctx.isImpersonating }
}

/** Who may set ONE team's logo: that team's own lead, or a tenant admin whose list scope writes to that team. Tenant from the
 *  session; the team must be in it. Writes go through the service client only after this passes. */
async function requireTeamLogoSeat(teamId: string): ReturnType<typeof requireBrandAdmin> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.userId) return { ok: false, error: "Unauthorized" }
  if (!ctx.brokerageId) return { ok: false, error: "Brokerage not found" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: team, error } = await svc.from("teams").select("id, brokerage_id, team_lead_id, location_id, deleted_at").eq("id", teamId).maybeSingle()
  if (error) return { ok: false, error: `Could not verify that team: ${error.message}` }
  if (!team || team.brokerage_id !== ctx.brokerageId || team.deleted_at) return { ok: false, error: "That team does not exist in your brokerage." }
  if (team.team_lead_id !== ctx.userId) {
    const refused = { ok: false as const, error: "You can only set the logo of the team you lead." }
    // A team_lead seat is for the team it leads, never another (it is on the admin roster, so it is named here).
    if (ctx.userType === "team_lead" || !isAdminOrBroker({ user_type: ctx.userType })) return refused
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? "" })
    if (!listed.ok) return { ok: false, error: listed.error }
    if (!listed.scope.canWrite || !agentWorkInListScope(listed.scope, { teamId: team.id, locationId: team.location_id ?? null })) return refused
  }
  return { ok: true, userId: ctx.userId, brokerageId: ctx.brokerageId, db: svc, readOnly: ctx.readOnly, isImpersonating: ctx.isImpersonating }
}

/** The brokerage-logo seat: a brand admin, minus a team lead of a brokerage-tier tenant (lib/branding/logo-authority.ts). */
async function requireBrokerageLogoSeat(): ReturnType<typeof requireBrandAdmin> {
  const auth = await requireBrandAdmin()
  if (!auth.ok) return auth
  const ctx = await resolveActingContext()
  const refused = await brokerageLogoRefusal(auth.db, auth.brokerageId, ctx.ok ? ctx.userType : "team_lead")
  return refused ? { ok: false, error: refused } : auth
}

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface BrandSetupStatus {
  globalSettings: {
    id: string
    primary_color: string | null
    secondary_color: string | null
    font_family: string | null
    app_logo_url: string | null
  } | null
  brandVoice: {
    id: string
    tone: string | null
    formality_level: string | null
    prohibited_words: string[] | null
    preferred_words: string[] | null
    tagline: string | null
  } | null
  brandSettings: {
    id: string
    tagline: string | null
    website_url: string | null
    facebook_url: string | null
    instagram_url: string | null
    linkedin_url: string | null
    email_signature_html: string | null
    letterhead_html: string | null
    accent_color: string | null
    heading_size: string | null
    body_text_size: string | null
    wizard_step_reached: number
    wizard_completed_at: string | null
  } | null
  templates: Array<{
    id: string
    template_name: string
    template_type: string
    content_html: string | null
    is_active: boolean
  }>
  completedSteps: string[]
}

export interface SaveColorsData {
  primaryColor: string
  secondaryColor: string
  accentColor?: string
  tagline?: string
  logoUrl?: string
}

export interface SaveTypographyData {
  fontFamily: string
  headingSize: "small" | "medium" | "large"
  bodyTextSize: "small" | "medium"
}

export interface SaveVoiceData {
  voiceName?: string
  tone: string
  formalityLevel: string
  prohibitedWords: string[]
  /** Written to preferred_words when given. Omitted = leave the stored phrases as they are (the admin brand screen does not edit them). */
  signaturePhrases?: string[]
  /** Written to key_brand_messages when given (the admin brand screen edits these; the wizard does not). */
  keyBrandMessages?: string[]
  /** The onboarding wizard advances its step marker on save; the admin brand screen passes false so a finished wizard is not moved back. */
  advanceWizard?: boolean
}

export interface SaveTemplateData {
  templateName: string
  templateType: "email_signature" | "letterhead" | "business_card" | "custom"
  contentHtml: string
}

// ─── GET BRAND SETUP STATUS ───────────────────────────────────────────────────

export async function getBrandSetupStatus(
  brokerageId: string
): Promise<{ data: BrandSetupStatus | null; error: string | null }> {
  try {
    // Acting-aware: a normal user reads their OWN brokerage; a platform-staff member
    // acting-as reads the TARGET brokerage (resolveActingContext yields it + a service
    // client that isn't blocked by the target's RLS).
    const ctx = await resolveActingContext()
    if (!ctx.ok || !ctx.userId) return { data: null, error: "Unauthorized" }
    if (!brokerageId || !decideClaimedTenant({ actingBrokerageId: ctx.brokerageId, claimedBrokerageId: brokerageId }).ok) return { data: null, error: "Unauthorized: Brokerage mismatch" } // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
    const supabase = ctx.db

    // Get global settings
    const { data: globalSettings } = await supabase
      .from("global_settings")
      .select("id, primary_color, secondary_color, font_family, app_logo_url")
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    // Get brand voice profile (brokerage level, not agent)
    const { data: brandVoice } = await supabase
      .from("brand_voice_profile")
      .select("id, tone, formality_level, prohibited_words, preferred_words, tagline")
      .eq("brokerage_id", brokerageId)
      .is("agent_id", null)
      .is("team_id", null)
      .maybeSingle()

    // Get brand settings
    const { data: brandSettings } = await supabase
      .from("brokerage_brand_settings")
      .select("*")
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    // Get templates
    const { data: templates } = await supabase
      .from("brand_templates")
      .select("id, template_name, template_type, content_html, is_active")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)

    // Determine completed steps
    const completedSteps: string[] = []
    
    if (globalSettings?.primary_color) {
      completedSteps.push("colors")
    }
    if (globalSettings?.font_family) {
      completedSteps.push("typography")
    }
    if (brandVoice?.tone) {
      completedSteps.push("voice")
    }
    if (templates && templates.length > 0) {
      completedSteps.push("templates")
    }
    if (brandSettings?.wizard_completed_at) {
      completedSteps.push("published")
    }

    return {
      data: {
        globalSettings,
        brandVoice,
        brandSettings,
        templates: templates || [],
        completedSteps,
      },
      error: null,
    }
  } catch (error) {
    console.error("[L11-Brand] getBrandSetupStatus error:", error)
    return { data: null, error: "Failed to fetch brand setup status" }
  }
}

// ─── SAVE BRAND COLORS ────────────────────────────────────────────────────────

export async function saveBrandColors(
  data: SaveColorsData
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await requireBrandAdmin()
    if (!auth.ok) return { success: false, error: auth.error }
    if (auth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const brokerageId = auth.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return ledgerSessionAction({ brokerageId: brokerageId, action: "brand.colors.update", actor: { type: "user", userId: auth.userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {

    const supabase = auth.db

    // MOUNTED (§1 orphan doctrine, wave 58 carried item): sanitizeCssColor —
    // an unvalidated color string here is a CSS-injection surface on every
    // brand-facing render, not merely a cosmetic risk.
    const primaryColor = sanitizeCssColor(data.primaryColor)
    const secondaryColor = sanitizeCssColor(data.secondaryColor)

    // Upsert global_settings
    const { error: settingsError } = await supabase
      .from("global_settings")
      .upsert({
        brokerage_id: brokerageId,
        primary_color: primaryColor,
        secondary_color: secondaryColor,
        // A seat that may not set the brokerage logo leaves the column alone.
        ...((await requireBrokerageLogoSeat()).ok ? { app_logo_url: data.logoUrl || null } : {}),
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })

    if (settingsError) {
      console.error("[L11-Brand] Failed to save global settings:", settingsError)
      return { success: false, error: "Failed to save colors" }
    }

    // Upsert brokerage_brand_settings
    const { error: brandError } = await supabase
      .from("brokerage_brand_settings")
      .upsert({
        brokerage_id: brokerageId,
        tagline: data.tagline || null,
        accent_color: data.accentColor || null,
        wizard_step_reached: 1,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })

    if (brandError) {
      console.error("[L11-Brand] Failed to save brand settings:", brandError)
      return { success: false, error: "Failed to save brand settings" }
    }

    return { success: true }
    })
  } catch (error) {
    console.error("[L11-Brand] saveBrandColors error:", error)
    return { success: false, error: "Failed to save brand colors" }
  }
}

// ─── SAVE TYPOGRAPHY ─────────────────────��────────────────────────────────────

export async function saveBrandTypography(
  data: SaveTypographyData
): Promise<{ success: boolean; error?: string }> {
  try {
    const adminAuth = await requireBrandAdmin()
    if (!adminAuth.ok) return { success: false, error: adminAuth.error }
    if (adminAuth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const supabase = adminAuth.db
    const brokerageId = adminAuth.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return ledgerSessionAction({ brokerageId: brokerageId, action: "brand.typography.update", actor: { type: "user", userId: adminAuth.userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {

    // Update global_settings font
    const { error: settingsError } = await supabase
      .from("global_settings")
      .upsert({
        brokerage_id: brokerageId,
        font_family: data.fontFamily,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })

    if (settingsError) {
      console.error("[L11-Brand] Failed to save font settings:", settingsError)
      return { success: false, error: "Failed to save typography" }
    }

    // Update brand settings
    const { error: brandError } = await supabase
      .from("brokerage_brand_settings")
      .upsert({
        brokerage_id: brokerageId,
        heading_size: data.headingSize,
        body_text_size: data.bodyTextSize,
        wizard_step_reached: 2,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })

    if (brandError) {
      console.error("[L11-Brand] Failed to save brand typography:", brandError)
      return { success: false, error: "Failed to save typography settings" }
    }

    return { success: true }
    })
  } catch (error) {
    console.error("[L11-Brand] saveBrandTypography error:", error)
    return { success: false, error: "Failed to save typography" }
  }
}

// ─── SAVE BRAND VOICE ─────────────────────────────────────────────────────────

export async function saveBrandVoice(
  data: SaveVoiceData
): Promise<{ success: boolean; error?: string }> {
  try {
    const adminAuth = await requireBrandAdmin()
    if (!adminAuth.ok) return { success: false, error: adminAuth.error }
    if (adminAuth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const supabase = adminAuth.db
    const brokerageId = adminAuth.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return ledgerSessionAction({ brokerageId: brokerageId, action: "brand.voice.update", actor: { type: "user", userId: adminAuth.userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {

    // ONE formality vocabulary (lib/branding/formality.ts). The wizard used to send "semi-formal",
    // which the live CHECK refuses (23514) — every default save failed. Normalize; refuse unknown.
    const formalityLevel = normalizeFormalityLevel(data.formalityLevel)
    if (!formalityLevel) return { success: false, error: `Unknown formality level "${data.formalityLevel}" — use formal, semi-formal or casual.` }

    // Check for existing brand voice profile
    const { data: existing, error: existingErr } = await supabase
      .from("brand_voice_profile")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .is("agent_id", null)
      .is("team_id", null)
      .maybeSingle()
    if (existingErr) {
      // A refused read is NOT "no profile yet": inserting here would be refused by the brokerage-level unique index or, worse, duplicate.
      console.error("[L11-Brand] brand voice read refused:", existingErr.message)
      return { success: false, error: "Failed to save voice settings" }
    }

    // Only the fields the caller actually edits are written — a screen that does not show a field never blanks it.
    const optional: Record<string, unknown> = {
      ...(Array.isArray(data.signaturePhrases) ? { preferred_words: data.signaturePhrases } : {}),
      ...(Array.isArray(data.keyBrandMessages) ? { key_brand_messages: data.keyBrandMessages } : {}),
    }

    if (existing) {
      // Update existing
      const { error: updateError } = await supabase
        .from("brand_voice_profile")
        .update({
          tone: data.tone,
          formality_level: formalityLevel,
          prohibited_words: data.prohibitedWords,
          ...optional,
          is_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("brokerage_id", brokerageId)

      if (updateError) {
        console.error("[L11-Brand] Failed to update brand voice:", updateError)
        return { success: false, error: "Failed to save voice settings" }
      }
    } else {
      // Insert new
      const { error: insertError } = await supabase
        .from("brand_voice_profile")
        .insert({
          brokerage_id: brokerageId,
          tone: data.tone,
          formality_level: formalityLevel,
          prohibited_words: data.prohibitedWords,
          ...optional,
          is_active: true,
        })

      if (insertError) {
        console.error("[L11-Brand] Failed to insert brand voice:", insertError)
        return { success: false, error: "Failed to save voice settings" }
      }
    }

    // Update wizard step (the wizard's own saves only — see SaveVoiceData.advanceWizard)
    if (data.advanceWizard !== false) {
      const { error: wizardStepErr } = await supabase
        .from("brokerage_brand_settings")
        .upsert({
          brokerage_id: brokerageId,
          wizard_step_reached: 3,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: "brokerage_id",
        })
      if (wizardStepErr) console.error(`[onboarding/brand] wizard step NOT saved: ${wizardStepErr.message}`)
    }

    return { success: true }
    })
  } catch (error) {
    console.error("[L11-Brand] saveBrandVoice error:", error)
    return { success: false, error: "Failed to save brand voice" }
  }
}

// ─── SAVE TEMPLATE ────────────────────────────────────────────────────────────

export async function saveTemplate(
  data: SaveTemplateData
): Promise<{ success: boolean; templateId?: string; error?: string }> {
  try {
    const adminAuth = await requireBrandAdmin()
    if (!adminAuth.ok) return { success: false, error: adminAuth.error }
    if (adminAuth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const supabase = adminAuth.db
    const brokerageId = adminAuth.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return ledgerSessionAction({ brokerageId: brokerageId, action: "brand.template.save", actor: { type: "user", userId: adminAuth.userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; templateId?: string; error?: string }> => {

    // Deactivate existing templates of the same type
    const { error: templatesDeactivateErr } = await supabase
      .from("brand_templates")
      .update({ is_active: false })
      .eq("brokerage_id", brokerageId)
      .eq("template_type", data.templateType)
    if (templatesDeactivateErr) console.error(`[onboarding/brand] prior templates NOT deactivated: ${templatesDeactivateErr.message}`)

    // Insert new template
    const { data: template, error: templateError } = await supabase
      .from("brand_templates")
      .insert({
        brokerage_id: brokerageId,
        template_name: data.templateName,
        template_type: data.templateType,
        content_html: data.contentHtml,
        is_active: true,
      })
      .select("id")
      .single()

    if (templateError) {
      console.error("[L11-Brand] Failed to save template:", templateError)
      return { success: false, error: "Failed to save template" }
    }

    // Update brand settings with signature/letterhead
    if (data.templateType === "email_signature") {
      const { error: signatureErr } = await supabase
        .from("brokerage_brand_settings")
        .upsert({
          brokerage_id: brokerageId,
          email_signature_html: data.contentHtml,
          wizard_step_reached: 4,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: "brokerage_id",
        })
      if (signatureErr) return { success: false, error: `Could not save the email signature: ${signatureErr.message}` }
    } else if (data.templateType === "letterhead") {
      const { error: letterheadErr } = await supabase
        .from("brokerage_brand_settings")
        .upsert({
          brokerage_id: brokerageId,
          letterhead_html: data.contentHtml,
          wizard_step_reached: 4,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: "brokerage_id",
        })
      if (letterheadErr) return { success: false, error: `Could not save the letterhead: ${letterheadErr.message}` }
    }

    return { success: true, templateId: template.id }
    })
  } catch (error) {
    console.error("[L11-Brand] saveTemplate error:", error)
    return { success: false, error: "Failed to save template" }
  }
}

// ─── PUBLISH BRAND ────────────────────────────────────────────────────────────

export async function publishBrand(
  _brokerageId?: string  // ignored — derived from session admin
): Promise<{ success: boolean; error?: string }> {
  try {
    const adminAuth = await requireBrandAdmin()
    if (!adminAuth.ok) return { success: false, error: adminAuth.error }
    if (adminAuth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const brokerageId = adminAuth.brokerageId
    const supabase = adminAuth.db

    // Verify requirements are met
    const { data: globalSettings } = await supabase
      .from("global_settings")
      .select("primary_color, app_logo_url")
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    const { data: brandVoice } = await supabase
      .from("brand_voice_profile")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .is("agent_id", null)
      .maybeSingle()

    if (!globalSettings?.primary_color) {
      return { success: false, error: "Primary color is required" }
    }

    if (!globalSettings?.app_logo_url) {
      return { success: false, error: "Logo is required" }
    }

    if (!brandVoice) {
      return { success: false, error: "Brand voice is required" }
    }

    // Update brand settings
    const { error: updateError } = await supabase
      .from("brokerage_brand_settings")
      .upsert({
        brokerage_id: brokerageId,
        wizard_step_reached: 6,
        wizard_completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })

    if (updateError) {
      console.error("[L11-Brand] Failed to update brand settings:", updateError)
      return { success: false, error: "Failed to publish brand" }
    }

    // Get agent's onboarding record
    // A self-serve broker-owner seat has NO agents row (agentId null). `.eq("agent_id", null)` is not
    // "IS NULL": PostgREST sends agent_id=eq.null, the uuid cast refuses it, and the refusal was
    // swallowed (wave 93 live walk, lane 93D). No agent → no agent onboarding record to advance.
    const agentId = await resolveAgentId(supabase, adminAuth.userId)
    const { data: onboarding, error: onboardingErr } = agentId
      ? await supabase
          .from("agent_onboarding")
          .select("id, status")
          .eq("agent_id", agentId)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()
      : { data: null, error: null }
    if (onboardingErr) console.error("[L11-Brand] publishBrand onboarding read refused:", onboardingErr.message)

    // Fire kernel event
    await processKernelEvent({
      event: KernelEvent.BRAND_SETUP_COMPLETED,
      brokerageId,
      entityType: "brokerage_brand_settings",
      entityId: brokerageId,
    })

    // Transition lifecycle if onboarding exists
    if (onboarding) {
      await transitionLifecycle({
        brokerageId,
        entityType: "agent_onboarding_machine",
        entityId: onboarding.id,
        fromState: onboarding.status || "contract_signed",
        toState: "brand_configured",
        actorUserId: adminAuth.userId,
        eventType: "brand_configured",
        metadata: {},
      })
    }

    return { success: true }
  } catch (error) {
    console.error("[L11-Brand] publishBrand error:", error)
    return { success: false, error: "Failed to publish brand" }
  }
}

// ─── UPLOAD LOGO ──────────────────────────────────────────────────────────────

export async function uploadLogo(
  formData: FormData
): Promise<{ success: boolean; logoUrl?: string; error?: string }> {
  try {
    // ONE uploader, two scopes: the brokerage's logo, or (with `teamId`) one team's. The team id is only a REQUEST — the gate
    // below proves the session may brand that team.
    const teamId = String(formData.get("teamId") ?? "").trim()
    const adminAuth = teamId ? await requireTeamLogoSeat(teamId) : await requireBrokerageLogoSeat()
    if (!adminAuth.ok) return { success: false, error: adminAuth.error }
    if (adminAuth.readOnly) return { success: false, error: READ_ONLY_ACTING_ERROR }
    const supabase = adminAuth.db
    const brokerageId = adminAuth.brokerageId
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return ledgerSessionAction({ brokerageId: brokerageId, action: "brand.logo.upload", actor: { type: "user", userId: adminAuth.userId }, subject: teamId ? { type: "team", id: teamId } : { type: "brokerage", id: brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; logoUrl?: string; error?: string }> => {

    const file = formData.get("file") as File
    if (!file) {
      return { success: false, error: "No file provided" }
    }

    // TYPE AND SIZE, from the bucket's own live configuration rather than from
    // two literals kept here. `brokerage-assets` declares
    // allowed_mime_types = [image/png, image/svg+xml, image/jpeg] and
    // file_size_limit = 5,242,880 — the hand-kept pair below happened to agree
    // with it today, which is precisely why they were worth removing: nothing
    // would have said so if the bucket changed. The transport ceiling is folded
    // in too (this is a Server Action, so 4.5 MB is the real cap and 5 MB was
    // already unreachable).
    const gate = checkUpload({
      bucket: "brokerage-assets",
      transport: "server_action",
      bytes: file.size,
      contentType: file.type,
    })
    if (!gate.ok) {
      return { success: false, error: gate.reason }
    }

    // OI-W160-13: the file must decode as an image BEFORE it replaces the logo on file.
    if (!(await decodesAsImage(Buffer.from(await file.arrayBuffer())))) return { success: false, error: LOGO_UNREADABLE }

    const fileExt = file.name.split(".").pop()
    const fileName = teamId ? `teams/${teamId}/logo.${fileExt}` : `${brokerageId}/logo.${fileExt}`

    // Upload to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from("brokerage-assets")
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: true,
      })

    if (uploadError) {
      console.error("[L11-Brand] Failed to upload logo:", uploadError)
      return { success: false, error: "Failed to upload logo" }
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from("brokerage-assets")
      .getPublicUrl(fileName)

    // …and the address pieces will fetch must serve that image.
    if (!(await logoFileReadable(urlData.publicUrl, brokerageId))) return { success: false, error: LOGO_UNREADABLE }

    if (teamId) {
      // supabase-js resolves a refused or unmatched UPDATE: count the rows.
      const { data: saved, error: teamSaveErr } = await supabase
        .from("teams")
        .update({ logo_url: urlData.publicUrl, updated_at: new Date().toISOString() })
        .eq("id", teamId)
        .eq("brokerage_id", brokerageId)
        .select("id")
      if (teamSaveErr || !saved?.length) return { success: false, error: `Logo uploaded, but it was not saved to the team: ${teamSaveErr?.message ?? "no team matched"}` }
      return { success: true, logoUrl: urlData.publicUrl }
    }

    // Update global_settings with logo URL
    const { error: logoSaveErr } = await supabase
      .from("global_settings")
      .upsert({
        brokerage_id: brokerageId,
        app_logo_url: urlData.publicUrl,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id",
      })
    if (logoSaveErr) return { success: false, error: `Logo uploaded, but it was not saved to your brand settings: ${logoSaveErr.message}` }

    return { success: true, logoUrl: urlData.publicUrl }
    })
  } catch (error) {
    console.error("[L11-Brand] uploadLogo error:", error)
    return { success: false, error: "Failed to upload logo" }
  }
}
