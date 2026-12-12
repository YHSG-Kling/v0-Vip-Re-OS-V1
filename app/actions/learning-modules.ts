"use server"

/**
 * app/actions/learning-modules.ts
 *
 * Sprint 7 — Knowledge & Growth Router authoring + publisher actions.
 *
 *  - createLearningModuleAction(input)              — author a draft
 *  - updateLearningModuleAction(id, patch)          — edit a draft
 *  - publishLearningModuleAction(id, channels[])    — fan out to channels
 *  - listLearningModulesForBrokerageAction()        — admin list
 *  - getLearningAssignmentsForActorAction(opts)     — server-side wrapper
 *                                                     around the composer
 *
 * The publisher fans one `learning_modules` row into the channel-specific
 * tables that already exist in the schema:
 *
 *   article         → knowledge_articles
 *   blog            → knowledge_articles (with 'blog' tag)
 *   video           → training_videos      (video_url='pending' placeholder)
 *   podcast         → podcast_episodes     (status='draft', script=body)
 *   newsletter      → newsletter_brokers_templates
 *   email           → newsletter_brokers_templates (with 'email' name suffix)
 *   social          → social_posts         (status='draft')
 *   quiz            → onboarding_quizzes   (skipped if no step_id provided)
 *   portal_lesson   → no table insert; the portal-stream-projector reads
 *                     learning_module_channel_publications (channel=
 *                     portal_lesson) and injects module_id into
 *                     portal_event_stream.metadata. Customer completion
 *                     tracked via learning_assignments (status='completed').
 *
 * Every fan-out writes a `learning_module_channel_publications` row so the
 * router knows what's actually published where.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { pickLearningModulesForActor, type LearningActorKind, type LearningModulePick } from "@/lib/learning-router/composer"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { resolveAgentWorkListScope, agentWorkInListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { regulatedReasons, reviewRefusal, scanForCrossTenantShare, teamChannelRefusal } from "@/lib/knowledge/article-publication"

// WAVE 159 (lane 159A4, reach audit — 5 rows; Q33 "training configuration tenant-level for the authorized admin, team-specific
// where delegated"): the roster gate is a list of user types, not a reach. A team lead created a module with team_id = another
// team (assigned to that team's members), edited and published another team's module, and set any module published for the
// whole tenant. A module with a team is changed by a seat whose reach covers that team (its lead; the broker of the team's
// office; the tenant owner). A team-less module is the tenant's curriculum: any admin may DRAFT one and edit their own draft,
// but only a tenant-wide seat that may write changes someone else's or publishes one. The ONE list scope.
type ModuleReach = { userId: string; scope: AgentWorkListScope; office: Map<string, string | null> }
async function moduleReach(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }): Promise<{ ok: true; reach: ModuleReach } | { ok: false; error: string }> {
  const ls = await resolveAgentWorkListScope(svc, auth)
  if (!ls.ok) return { ok: false, error: ls.error }
  const { data, error } = await svc.from("teams").select("id, location_id").eq("brokerage_id", auth.brokerageId)
  if (error) return { ok: false, error: "Your brokerage's teams could not be read — this is held until they can." }
  return { ok: true, reach: { userId: auth.userId, scope: ls.scope, office: new Map(((data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null])) } }
}
function teamInReach(r: ModuleReach, teamId: string): boolean {
  return r.scope.kind === "tenant" || agentWorkInListScope(r.scope, { teamId, locationId: r.office.get(teamId) ?? null })
}
/** May this seat leave a module in the state { team_id, status, authored_by }? Asked of the row BEFORE and AFTER a change. */
function moduleStateInReach(r: ModuleReach, m: { team_id: string | null; status?: string | null; authored_by?: string | null }): boolean {
  if (!r.scope.canWrite) return false
  if (r.scope.kind === "tenant") return true
  if (m.team_id) return teamInReach(r, m.team_id)
  return m.status !== "published" && !!m.authored_by && m.authored_by === r.userId
}
function moduleVisible(r: ModuleReach, teamId: string | null): boolean {
  return !teamId || teamInReach(r, teamId)
}

type Channel =
  | "article"
  | "blog"
  | "video"
  | "podcast"
  | "newsletter"
  | "email"
  | "social"
  | "quiz"
  | "portal_lesson"

const ALLOWED_CHANNELS: ReadonlySet<Channel> = new Set([
  "article", "blog", "video", "podcast",
  "newsletter", "email", "social", "quiz", "portal_lesson",
])


// ─── Auth helper for admin actions ──────────────────────────────────────────
async function requireAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }

  const { data: row } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  if (!row?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!isAdminOrBroker({ user_type: row.user_type as string })) {
    return { ok: false, error: "Forbidden: requires broker / admin / team_lead" }
  }
  return {
    ok: true,
    userId:       user.id,
    brokerageId:  row.brokerage_id as string,
    userType:     row.user_type as string,
  }
}

// ─── Input types ────────────────────────────────────────────────────────────
export interface CreateLearningModuleInput {
  title:               string
  summary?:            string | null
  body?:               string | null
  coverImageUrl?:      string | null
  estimatedMinutes?:   number | null
  audienceRoles?:      string[]
  audiencePersonas?:   string[]
  audienceGenerations?: string[]
  audienceAgeSegs?:    string[]
  stageTags?:          string[]
  gapTags?:            string[]
  channels?:           Channel[]
  quizQuestions?:      unknown
  displayPriority?:    number
  teamId?:             string | null
}

export interface UpdateLearningModulePatch extends Partial<CreateLearningModuleInput> {
  status?: "draft" | "published" | "archived"
}

// ─── Create ─────────────────────────────────────────────────────────────────
export async function createLearningModuleAction(
  input: CreateLearningModuleInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  {
    const mr = await moduleReach(createServiceClient(), auth)
    if (!mr.ok) return mr
    if (!moduleStateInReach(mr.reach, { team_id: input?.teamId ?? null, status: "draft", authored_by: auth.userId })) {
      return { ok: false, error: input?.teamId ? "That team is outside your oversight" : "Your seat cannot create modules" }
    }
  }

  // WAVE 155 (155R17): the receipt — requireAdmin's SESSION user and tenant.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "academy.learning_module.create", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true; id: string } | { ok: false; error: string }> => {
  const supabase = createServiceClient()
  const insert = {
    brokerage_id:          auth.brokerageId,
    team_id:               input.teamId ?? null,
    authored_by:           auth.userId,
    title:                 input.title,
    summary:               input.summary ?? null,
    body:                  input.body ?? null,
    cover_image_url:       input.coverImageUrl ?? null,
    estimated_minutes:     input.estimatedMinutes ?? null,
    audience_roles:        input.audienceRoles        ?? [],
    audience_personas:     input.audiencePersonas     ?? [],
    audience_generations:  input.audienceGenerations  ?? [],
    audience_age_segs:     input.audienceAgeSegs      ?? [],
    stage_tags:            input.stageTags            ?? [],
    gap_tags:              input.gapTags              ?? [],
    channels:              input.channels             ?? [],
    quiz_questions:        input.quizQuestions ?? null,
    display_priority:      input.displayPriority ?? 0,
    status:                "draft",
  }
  const { data, error } = await supabase
    .from("learning_modules")
    .insert(insert)
    .select("id")
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? "Insert failed" }

  revalidatePath("/dashboard/admin/learning-modules")
  return { ok: true, id: data.id as string }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

// ─── Update ─────────────────────────────────────────────────────────────────
export async function updateLearningModuleAction(
  id: string,
  patch: UpdateLearningModulePatch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  {
    const svc = createServiceClient()
    const { data: cur, error: curErr } = await svc.from("learning_modules").select("team_id, status, authored_by").eq("id", id).eq("brokerage_id", auth.brokerageId).maybeSingle()
    if (curErr) return { ok: false, error: "The module could not be read — nothing was changed" }
    if (!cur) return { ok: false, error: "Module not found" }
    const mr = await moduleReach(svc, auth)
    if (!mr.ok) return mr
    const before = cur as { team_id: string | null; status: string | null; authored_by: string | null }
    const after = { ...before, team_id: patch?.teamId !== undefined ? patch.teamId ?? null : before.team_id, status: patch?.status ?? before.status }
    if (!moduleStateInReach(mr.reach, before)) return { ok: false, error: before.team_id ? "This module belongs to a team outside your oversight" : "Only the tenant owner can change a brokerage-wide module" }
    if (!moduleStateInReach(mr.reach, after)) return { ok: false, error: after.team_id ? "That team is outside your oversight" : "Only the tenant owner can publish a brokerage-wide module" }
    // WAVE 159 (Y4, addendum §2E): regulated text is never published by its own author, and a team lead alone never decides it.
    // Wave 159 round Y review (C8): the gate ran only when this patch SET status to published, so a text edit to a module that was
    // already published skipped it (a team lead or the author could rewrite a live lesson into regulated text). It now runs
    // whenever the module will be published after this patch and the patch publishes it or touches title / summary / body.
    const willBePublished = (patch?.status ?? before.status) === "published"
    const touchesText = patch?.title !== undefined || patch?.summary !== undefined || patch?.body !== undefined
    if (willBePublished && (patch?.status === "published" || touchesText)) {
      const { data: txt, error: txtErr } = await svc.from("learning_modules").select("title, summary, body").eq("id", id).eq("brokerage_id", auth.brokerageId).maybeSingle()
      if (txtErr) return { ok: false, error: "The module could not be read — nothing was changed" }
      const t = txt as { title?: string | null; summary?: string | null; body?: string | null } | null
      const refusal = reviewRefusal({ regulated: regulatedReasons(`${patch.title ?? t?.title ?? ""}\n${patch.summary ?? t?.summary ?? ""}\n${patch.body ?? t?.body ?? ""}`).length > 0, authoredBy: before.authored_by }, auth)
      if (refusal) return { ok: false, error: refusal }
    }
  }

  // WAVE 155 (155R17): the receipt — requireAdmin's SESSION user and tenant.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "academy.learning_module.update", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { fields: Object.keys(patch ?? {}), status: patch?.status ?? null } }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  const supabase = createServiceClient()
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.title              !== undefined) update.title              = patch.title
  if (patch.summary            !== undefined) update.summary            = patch.summary
  if (patch.body               !== undefined) update.body               = patch.body
  if (patch.coverImageUrl      !== undefined) update.cover_image_url    = patch.coverImageUrl
  if (patch.estimatedMinutes   !== undefined) update.estimated_minutes  = patch.estimatedMinutes
  if (patch.audienceRoles      !== undefined) update.audience_roles     = patch.audienceRoles
  if (patch.audiencePersonas   !== undefined) update.audience_personas  = patch.audiencePersonas
  if (patch.audienceGenerations!== undefined) update.audience_generations = patch.audienceGenerations
  if (patch.audienceAgeSegs    !== undefined) update.audience_age_segs  = patch.audienceAgeSegs
  if (patch.stageTags          !== undefined) update.stage_tags         = patch.stageTags
  if (patch.gapTags            !== undefined) update.gap_tags           = patch.gapTags
  if (patch.channels           !== undefined) update.channels           = patch.channels
  if (patch.quizQuestions      !== undefined) update.quiz_questions     = patch.quizQuestions
  if (patch.displayPriority    !== undefined) update.display_priority   = patch.displayPriority
  if (patch.teamId             !== undefined) update.team_id            = patch.teamId
  if (patch.status             !== undefined) {
    update.status = patch.status
    if (patch.status === "published") update.published_at = new Date().toISOString()
  }

  const { data: changed, error } = await supabase
    .from("learning_modules")
    .update(update)
    .eq("id", id)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")
  if (error) return { ok: false, error: error.message }
  // §3: an UPDATE that matched nothing (another tenant's id, a deleted module) resolves — it is not a success.
  if (!changed || changed.length === 0) return { ok: false, error: "Module not found" }

  revalidatePath("/dashboard/admin/learning-modules")
  return { ok: true }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

// ─── Agent / team knowledge articles (wave 159, round Y, lane Y4 — addendum §2E) ───────────────────────────────────────
//
// An entitled staff seat drafts an article, edits its OWN draft, and submits it; the existing approval door decides it and the
// existing publisher fans it out (Academy · portal lesson · knowledge_articles for the chat FAQ). The rules every door shares
// live in lib/knowledge/article-publication.ts. Tenant AND team come from the SESSION (resolveUserTeam), never from the body:
// an author's draft is their team's lesson, and only the owning broker widens it (updateLearningModuleAction teamId: null).
type KnowledgeAuthor = { ok: true; userId: string; brokerageId: string; agentId: string | null; teamId: string | null } | { ok: false; error: string }
async function knowledgeAuthor(): Promise<KnowledgeAuthor> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { ok: false, error: "Sign in with a brokerage staff account to write an article." }
  const { resolveUserTeam } = await import("@/lib/kernel/resolve-user-team")
  const team = await resolveUserTeam(createServiceClient() as never, ctx.userId, ctx.agentId)
  return { ok: true, userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, teamId: team.teamId ?? null }
}
const KNOWLEDGE_EDITABLE = new Set(["draft", "rejected"])

export async function createKnowledgeDraftAction(
  input: { title: string; summary?: string | null; body: string },
): Promise<{ ok: true; id: string; teamScoped: boolean } | { ok: false; error: string }> {
  const who = await knowledgeAuthor()
  if (!who.ok) return who
  const title = String(input?.title ?? "").trim()
  const body = String(input?.body ?? "").trim()
  if (title.length < 4) return { ok: false, error: "Give the article a title of at least four characters." }
  if (body.length < 40) return { ok: false, error: "Write at least a short paragraph before saving a draft." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: who.brokerageId, action: "knowledge.article.draft", actor: { type: "user", userId: who.userId }, subject: { type: "learning_module" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true; id: string; teamScoped: boolean } | { ok: false; error: string }> => {
    const { data, error } = await createServiceClient().from("learning_modules").insert({
      brokerage_id: who.brokerageId, team_id: who.teamId, authored_by: who.userId,
      title, summary: input.summary ? String(input.summary).trim() : null, body,
      audience_roles: ["agent"], status: "draft", is_ai_generated: false, required: false,
    }).select("id").single()
    if (error || !data) return { ok: false, error: error?.message ?? "The draft was not saved" }
    return { ok: true, id: data.id as string, teamScoped: !!who.teamId }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

export async function updateOwnKnowledgeDraftAction(
  id: string,
  patch: { title?: string; summary?: string | null; body?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const who = await knowledgeAuthor()
  if (!who.ok) return who
  const svc = createServiceClient()
  const { data: cur, error: curErr } = await svc.from("learning_modules").select("status, authored_by").eq("id", id).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (curErr) return { ok: false, error: "The article could not be read — nothing was changed" }
  if (!cur) return { ok: false, error: "Article not found" }
  const c = cur as { status: string | null; authored_by: string | null }
  if (c.authored_by !== who.userId) return { ok: false, error: "Only the author edits a draft. A reviewer changes it by sending it back with a reason." }
  if (!KNOWLEDGE_EDITABLE.has(String(c.status))) return { ok: false, error: "This article is with a reviewer or already published, so it can't be edited here." }
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch?.title !== undefined) update.title = String(patch.title).trim()
  if (patch?.summary !== undefined) update.summary = patch.summary
  if (patch?.body !== undefined) update.body = String(patch.body).trim()
  // WAVE 159 (lane Y11, gate N27): the author's edit of a draft leaves the same receipt its sibling doors (draft, submit, share) leave.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: who.brokerageId, action: "knowledge.article.update_draft", actor: { type: "user", userId: who.userId }, subject: { type: "learning_module", id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { data: changed, error } = await svc.from("learning_modules").update(update).eq("id", id).eq("brokerage_id", who.brokerageId).eq("authored_by", who.userId).select("id")
    if (error) return { ok: false, error: error.message }
    if (!changed || changed.length === 0) return { ok: false, error: "Article not found" }
    return { ok: true }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

export async function submitKnowledgeForReviewAction(
  id: string,
): Promise<{ ok: true; regulated: boolean; reasons: string[]; reviewer: string } | { ok: false; error: string }> {
  const who = await knowledgeAuthor()
  if (!who.ok) return who
  const svc = createServiceClient()
  const { data: cur, error: curErr } = await svc.from("learning_modules").select("status, authored_by, team_id, title, summary, body").eq("id", id).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (curErr) return { ok: false, error: "The article could not be read — nothing was submitted" }
  if (!cur) return { ok: false, error: "Article not found" }
  const c = cur as { status: string | null; authored_by: string | null; team_id: string | null; title: string | null; summary: string | null; body: string | null }
  if (c.authored_by !== who.userId) return { ok: false, error: "Only the author submits a draft for review." }
  if (!KNOWLEDGE_EDITABLE.has(String(c.status))) return { ok: false, error: "This article is already with a reviewer or published." }
  if (!c.body || c.body.trim().length < 40) return { ok: false, error: "Write the article before submitting it." }
  const reasons = regulatedReasons(`${c.title ?? ""}\n${c.summary ?? ""}\n${c.body}`)
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: who.brokerageId, action: "knowledge.article.submit", actor: { type: "user", userId: who.userId }, subject: { type: "learning_module", id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { regulated: reasons.length > 0, reasons } }, async (): Promise<{ ok: true; regulated: boolean; reasons: string[]; reviewer: string } | { ok: false; error: string }> => {
    const { data: changed, error } = await svc.from("learning_modules")
      .update({ status: "pending_review", updated_at: new Date().toISOString() })
      .eq("id", id).eq("brokerage_id", who.brokerageId).eq("authored_by", who.userId).in("status", ["draft", "rejected"]).select("id")
    if (error) return { ok: false, error: error.message }
    if (!changed || changed.length === 0) return { ok: false, error: "The article was not submitted — it changed while you were sending it." }
    return { ok: true, regulated: reasons.length > 0, reasons, reviewer: reasons.length > 0 ? "a broker, administrator or compliance officer" : c.team_id ? "your team lead or a broker" : "a broker or administrator" }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

/**
 * CROSS-TENANT SHARING — opt-in, published, sanitized. A tenant-wide seat that may write chooses to put a PUBLISHED, team-less
 * lesson into the shared library (template_marketplace, visibility 'global': the one cross-brokerage store the Academy already
 * has). A text carrying a private customer detail, a confidential price, a commission figure or a copyright notice is refused
 * whole; regulated text needs a reviewer other than its author on record. Nothing is shared by default.
 */
export async function shareKnowledgeAcrossTenantsAction(
  moduleId: string,
): Promise<{ ok: true; templateId: string } | { ok: false; error: string; blocked?: string[] }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const { data: mod, error: modErr } = await svc.from("learning_modules").select("id, status, team_id, authored_by, approved_by, title, summary, body").eq("id", moduleId).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (modErr) return { ok: false, error: "The article could not be read — nothing was shared" }
  if (!mod) return { ok: false, error: "Article not found" }
  const m = mod as { status: string | null; team_id: string | null; authored_by: string | null; approved_by: string | null; title: string | null; summary: string | null; body: string | null }
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  if (mr.reach.scope.kind !== "tenant" || !mr.reach.scope.canWrite) return { ok: false, error: "Only a tenant-wide seat can share an article outside the brokerage." }
  if (m.status !== "published") return { ok: false, error: "Only a published, reviewed article can be shared." }
  if (m.team_id) return { ok: false, error: "This article belongs to a team. Clear the team first (publish it brokerage-wide) before sharing it outside." }
  const text = `${m.title ?? ""}\n${m.summary ?? ""}\n${m.body ?? ""}`
  if (regulatedReasons(text).length > 0 && (!m.approved_by || m.approved_by === m.authored_by)) {
    return { ok: false, error: "This article touches regulated ground and has no independent reviewer on record, so it can't be shared outside the brokerage." }
  }
  const scan = scanForCrossTenantShare(text)
  if (!scan.ok) return { ok: false, error: `Not shared: the text contains ${scan.blocked.join(", ")}. Remove it and try again — nothing was sent outside the brokerage.`, blocked: scan.blocked }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "knowledge.article.share_cross_tenant", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id: moduleId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true; templateId: string } | { ok: false; error: string }> => {
    const { data: existing, error: exErr } = await svc.from("template_marketplace").select("id").eq("brokerage_id", auth.brokerageId).eq("template_type", "knowledge_article").eq("metadata->>source_module_id", moduleId).maybeSingle()
    if (exErr) return { ok: false, error: "The shared library could not be read — nothing was shared." }
    const row = { template_name: m.title, template_body: m.body, template_type: "knowledge_article", brokerage_id: auth.brokerageId, author_user_id: m.authored_by ?? auth.userId, visibility: "global", metadata: { source_module_id: moduleId, opted_in_by: auth.userId, opted_in_at: new Date().toISOString(), sanitized: true } }
    if (existing) {
      const { data: upd, error } = await svc.from("template_marketplace").update(row).eq("id", (existing as { id: string }).id).eq("brokerage_id", auth.brokerageId).select("id")
      if (error || !upd || upd.length === 0) return { ok: false, error: error?.message ?? "The shared copy was not updated" }
      return { ok: true, templateId: (existing as { id: string }).id }
    }
    const { data, error } = await svc.from("template_marketplace").insert(row).select("id").single()
    if (error || !data) return { ok: false, error: error?.message ?? "The article was not shared" }
    return { ok: true, templateId: data.id as string }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

/** Opt back out: the shared copy stops being visible outside the brokerage (history kept). */
export async function withdrawKnowledgeShareAction(moduleId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  if (mr.reach.scope.kind !== "tenant" || !mr.reach.scope.canWrite) return { ok: false, error: "Only a tenant-wide seat can withdraw a shared article." }
  // WAVE 159 (lane Y11, gate N27): opting back out is the mirror of sharing and leaves the same receipt (knowledge.article.share_cross_tenant).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "knowledge.article.withdraw_share", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id: moduleId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { data, error } = await svc.from("template_marketplace").update({ visibility: "private" }).eq("brokerage_id", auth.brokerageId).eq("template_type", "knowledge_article").eq("metadata->>source_module_id", moduleId).select("id")
    if (error) return { ok: false, error: error.message }
    if (!data || data.length === 0) return { ok: false, error: "That article was not shared." }
    return { ok: true }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

// ─── Publish (multi-channel fan-out) ────────────────────────────────────────
export interface PublishResult {
  ok:      true
  results: Array<{ channel: Channel; status: "published" | "failed"; externalId?: string; externalTable?: string; error?: string }>
}

export async function publishLearningModuleAction(
  moduleId:  string,
  channels:  Channel[],
): Promise<PublishResult | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const supabase = createServiceClient()

  const { data: mod, error: modErr } = await supabase
    .from("learning_modules")
    .select("id, brokerage_id, authored_by, team_id, title, summary, body, cover_image_url, estimated_minutes, channels, quiz_questions, audience_roles, stage_tags, required")
    .eq("id", moduleId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (modErr || !mod) return { ok: false, error: modErr?.message ?? "Module not found" }
  {
    const mr = await moduleReach(supabase, auth)
    if (!mr.ok) return mr
    // Publishing leaves the module published: a team module needs its team in reach; a tenant module a tenant-wide seat.
    if (!moduleStateInReach(mr.reach, { team_id: (mod as { team_id?: string | null }).team_id ?? null, status: "published", authored_by: (mod as { authored_by?: string | null }).authored_by ?? null })) {
      return { ok: false, error: (mod as { team_id?: string | null }).team_id ? "This module belongs to a team outside your oversight" : "Only the tenant owner can publish a brokerage-wide module" }
    }
  }
  // WAVE 159 (Y4, addendum §2E): a TEAM's lesson never reaches the whole brokerage through the article/blog channel (the
  // knowledge_articles table has no team column), and regulated text is never published by its own author.
  {
    const teamRefusal = teamChannelRefusal({ teamId: (mod as { team_id?: string | null }).team_id }, channels)
    if (teamRefusal) return { ok: false, error: teamRefusal }
    const m = mod as { title?: string | null; summary?: string | null; body?: string | null; authored_by?: string | null }
    const refusal = reviewRefusal({ regulated: regulatedReasons(`${m.title ?? ""}\n${m.summary ?? ""}\n${m.body ?? ""}`).length > 0, authoredBy: m.authored_by ?? null }, auth)
    if (refusal) return { ok: false, error: refusal }
  }
  // WAVE 155 (155C — owner R1): a course whose quiz is required but has no valid question can never be completed (never an
  // automatic pass), so it is not published — the author is told why, in the same words the learner would see.
  const { courseQuizReadiness, COURSE_NOT_COMPLETABLE_MESSAGE } = await import("@/lib/academy/quiz")
  if (courseQuizReadiness((mod as { required?: unknown }).required, mod.quiz_questions) === "not_completable") {
    return { ok: false, error: COURSE_NOT_COMPLETABLE_MESSAGE }
  }

  const results: PublishResult["results"] = []
  const successfulChannels: Channel[] = []

  for (const ch of channels) {
    if (!ALLOWED_CHANNELS.has(ch)) {
      results.push({ channel: ch, status: "failed", error: `unknown channel: ${ch}` })
      continue
    }

    try {
      const r = await fanOutToChannel(supabase, ch, mod, auth.userId)

      const { error: pubErr } = await supabase
        .from("learning_module_channel_publications")
        .upsert({
          module_id:      mod.id,
          brokerage_id:   mod.brokerage_id,
          channel:        ch,
          external_id:    r.externalId ?? null,
          external_table: r.externalTable ?? null,
          external_url:   r.externalUrl ?? null,
          status:         "published",
          published_at:   new Date().toISOString(),
          error_message:  null,
        }, { onConflict: "module_id,channel" })
      if (pubErr) throw new Error(pubErr.message)

      results.push({ channel: ch, status: "published", externalId: r.externalId, externalTable: r.externalTable })
      successfulChannels.push(ch)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await sentinelWrite(supabase, supabase
        .from("learning_module_channel_publications")
        .upsert({
          module_id:     mod.id,
          brokerage_id:  mod.brokerage_id,
          channel:       ch,
          status:        "failed",
          error_message: msg,
        }, { onConflict: "module_id,channel" }), { table: "learning_module_channel_publications", flow: "learning_module_channel_publications_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
      results.push({ channel: ch, status: "failed", error: msg })
    }
  }

  // Flip module to 'published' once at least one channel succeeded
  if (successfulChannels.length > 0) {
    const { error: modulePublishErr } = await supabase
      .from("learning_modules")
      .update({
        status:       "published",
        published_at: new Date().toISOString(),
        channels:     Array.from(new Set([...(mod.channels ?? []), ...successfulChannels])),
        updated_at:   new Date().toISOString(),
      })
      .eq("id", mod.id)
    if (modulePublishErr) console.error(`[learning-modules] module NOT marked published: ${modulePublishErr.message}`)
  }

  revalidatePath("/dashboard/admin/learning-modules")
  return { ok: true, results }
}

// ─── Per-channel fan-out ────────────────────────────────────────────────────
interface ChannelInsert {
  externalId?:    string
  externalTable?: string
  externalUrl?:   string
}

type ServiceClient = ReturnType<typeof createServiceClient>

interface ModuleRow {
  id:                 string
  brokerage_id:       string
  authored_by:        string | null
  team_id:            string | null
  title:              string
  summary:            string | null
  body:               string | null
  cover_image_url:    string | null
  estimated_minutes:  number | null
  channels:           string[] | null
  quiz_questions:     unknown
  audience_roles:     string[] | null
  stage_tags:         string[] | null
}

async function fanOutToChannel(
  supabase: ServiceClient,
  channel:  Channel,
  mod:      ModuleRow,
  authorUserId: string,
): Promise<ChannelInsert> {
  switch (channel) {
    case "article":
    case "blog": {
      const slug = `${slugify(mod.title)}-${mod.id.slice(0, 8)}`
      const { data, error } = await supabase
        .from("knowledge_articles")
        .insert({
          brokerage_id: mod.brokerage_id,
          author_id:    mod.authored_by ?? authorUserId,
          title:        mod.title,
          slug,
          content:      mod.body ?? mod.summary ?? mod.title,
          excerpt:      mod.summary ?? null,
          // knowledge_articles.category CHECK: compliance | general | integrations | leads | marketing | onboarding |
          // transactions (wave 152, 152K — row 45 census): "blog" / "learning_module" refused the whole insert, so a module
          // never published to the knowledge base. The channel stays in `tags` (unchanged), where readers filter it.
          category:     channel === "blog" ? "marketing" : "general",
          tags:         channel === "blog" ? ["blog", "learning_module"] : ["learning_module"],
          status:       "published",
          published_at: new Date().toISOString(),
        })
        .select("id")
        .single()
      if (error || !data) throw new Error(error?.message ?? "article insert failed")
      return {
        externalId:    data.id as string,
        externalTable: "knowledge_articles",
        externalUrl:   `/knowledge/${slug}`,
      }
    }

    case "video": {
      // Sprint 7 + 1051 + 1052: real fan-out. Create an ai_video_projects
      // row + linked training_videos row.
      //
      //   * Provider — resolved from agent_voice_profiles.preferred_avatar_provider
      //     (default 'did') or global_settings.additional_settings.platform_video_provider.
      //     D-ID is the platform primary, not HeyGen. Earlier code hardcoded heygen.
      //   * audience_type — derived from learning_module.audience_roles:
      //       'customer' → 'customer_facing' (compliance gate applies)
      //       agent/staff/tc/compliance/team_lead → 'in_house' (brand voice only)
      //   * Initial provider columns — set provider_status
      //     to 'pending' only for the chosen provider.
      const { resolveVideoProvider, initialProviderColumns } = await import("@/lib/marketing/video-provider-resolver")
      const provider = await resolveVideoProvider(supabase, {
        brokerageId:  mod.brokerage_id,
        agentUserId:  mod.authored_by ?? authorUserId,
      })
      const providerCols = initialProviderColumns(provider)

      // authored_by is a users id — the provider resolve above wants exactly
      // that — but ai_video_projects.agent_id is agents-class. Brokerage-scoped,
      // matching the podcast branch below; no agents row ⇒ refuse, same as it.
      const videoAgentId = await resolveAgentIdInBrokerage(
        supabase, mod.authored_by ?? authorUserId, mod.brokerage_id,
      )
      if (!videoAgentId) throw new Error("video requires an agent row for the authoring user")

      const audienceType = (mod.audience_roles ?? []).includes("customer")
        ? "customer_facing"
        : "in_house"

      // VOICE — a contact-facing explainer speaks in the AGENT's own cloned voice (it's their
      // relationship); an agent-facing one in the ASSISTANT voice. The render worker reads this.
      const { voiceForAudience } = await import("@/lib/education/delivery-format")
      const voiceKind = voiceForAudience(mod.audience_roles ?? [])

      const { data: avp, error: avpErr } = await supabase
        .from("ai_video_projects")
        .insert({
          brokerage_id:       mod.brokerage_id,
          agent_id:           videoAgentId,
          title:              mod.title,
          script_content:     mod.body ?? mod.summary ?? mod.title,
          video_type:         "education",
          video_provider:     provider,
          ...providerCols,
          status:             "draft",
          approval_status:    "pending_review",
          is_ai_generated:    true,
          audience_type:      audienceType,
          learning_module_id: mod.id,
          video_metadata:     { description: mod.summary ?? null, source: "learning_module", voice: voiceKind },
        })
        .select("id")
        .single()
      if (avpErr || !avp) throw new Error(avpErr?.message ?? "ai_video_projects insert failed")

      const { data: tv, error: tvErr } = await supabase
        .from("training_videos")
        .insert({
          brokerage_id:        mod.brokerage_id,
          title:               mod.title,
          description:         mod.summary,
          category:             deriveVideoCategory(mod),
          video_url:            "pending://did",   // updated when the D-ID render + approval finish
          thumbnail_url:        mod.cover_image_url,
          duration_seconds:     secondsFromMinutes(mod.estimated_minutes),
          created_by:           mod.authored_by ?? authorUserId,
          is_required:          false,
          is_ai_generated:      true,
          ai_video_project_id:  avp.id,
        })
        .select("id")
        .single()
      if (tvErr || !tv) throw new Error(tvErr?.message ?? "training_videos insert failed")

      return {
        externalId:    tv.id as string,
        externalTable: "training_videos",
        externalUrl:   `/training/${tv.id}`,
      }
    }

    case "podcast": {
      const { data: agentRow } = await supabase
        .from("agents")
        .select("id")
        .eq("user_id", mod.authored_by ?? authorUserId)
        .eq("brokerage_id", mod.brokerage_id)
        .maybeSingle()
      const agentId = (agentRow?.id as string | null) ?? null
      if (!agentId) throw new Error("podcast requires an agent row for authored_by user")

      const { data, error } = await supabase
        .from("podcast_episodes")
        .insert({
          brokerage_id: mod.brokerage_id,
          agent_id:     agentId,
          title:        mod.title,
          description:  mod.summary,
          script:       mod.body ?? mod.summary ?? "",
          status:       "draft",
          category:     "learning_module",
        })
        .select("id")
        .single()
      if (error || !data) throw new Error(error?.message ?? "podcast insert failed")
      return { externalId: data.id as string, externalTable: "podcast_episodes" }
    }

    case "newsletter":
    case "email": {
      const { data, error } = await supabase
        .from("newsletter_brokers_templates")
        .insert({
          brokerage_id: mod.brokerage_id,
          name:         channel === "email" ? `Email — ${mod.title}` : mod.title,
          content:      mod.body ?? mod.summary ?? mod.title,
          status:       "draft",
        })
        .select("id")
        .single()
      if (error || !data) throw new Error(error?.message ?? `${channel} insert failed`)
      return { externalId: data.id as string, externalTable: "newsletter_brokers_templates" }
    }

    case "social": {
      const { data, error } = await supabase
        .from("social_posts")
        .insert({
          brokerage_id: mod.brokerage_id,
          user_id:      mod.authored_by ?? authorUserId,
          platform:     "facebook",       // platform-agnostic draft; broker picks before approving
          post_type:    "custom",
          content:      truncateForSocial(mod.summary ?? mod.title),
          status:       "draft",
          ai_generated: false,
        })
        .select("id")
        .single()
      if (error || !data) throw new Error(error?.message ?? "social insert failed")
      return { externalId: data.id as string, externalTable: "social_posts" }
    }

    case "quiz": {
      // onboarding_quizzes.step_id is NOT NULL — we only publish if the module
      // is explicitly tied to a step. Otherwise, the quiz lives inline on the
      // learning_modules.quiz_questions jsonb and is delivered through the
      // module renderer (no separate quiz row needed).
      throw new Error("quiz channel: render inline from learning_modules.quiz_questions — no fan-out needed")
    }

    case "portal_lesson": {
      // No table insert. The portal_event_stream projector looks up
      // learning_module_channel_publications by channel='portal_lesson' to
      // know which modules to inject as lesson cards into the live feed.
      // Customer completion is recorded against learning_assignments
      // (contact_id, module_id) by markLessonRead / markResourceCompleted.
      return {
        externalTable: "portal_lesson_registry",
        externalUrl:   `/portal/lessons/${mod.id}`,
      }
    }
  }
}

function slugify(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 64)
}

/**
 * Map a learning_module's audience/stage to one of training_videos.category's
 * allowed values (CHECK: platform_tour / lead_management / listing_workflow /
 * transaction / portal / marketing / isa_engine / compliance / them_first /
 * mobile_app / custom). Everything Sprint 7 fans out as 'custom' unless it
 * obviously maps onto an existing bucket.
 */
function deriveVideoCategory(mod: ModuleRow): string {
  const roles  = mod.audience_roles  ?? []
  const stages = mod.stage_tags      ?? []
  if (roles.includes("customer"))           return "portal"
  if (roles.includes("agent"))              return "platform_tour"
  if (roles.includes("compliance_officer")) return "compliance"
  if (roles.includes("tc"))                 return "transaction"
  if (stages.some(s => /listing|showing/i.test(s))) return "listing_workflow"
  if (stages.some(s => /offer|inspection|appraisal|closing/i.test(s))) return "transaction"
  return "custom"
}

function secondsFromMinutes(mins: number | null | undefined): number {
  if (!mins || mins < 0) return 0
  return Math.round(mins * 60)
}

function truncateForSocial(s: string): string {
  return s.length <= 270 ? s : `${s.slice(0, 267)}...`
}

// ─── List + actor-wrapped composer (used by client UIs) ─────────────────────
export async function listLearningModulesForBrokerageAction(opts?: {
  limit?: number
}): Promise<
  | { ok: true; rows: Array<{ id: string; title: string; summary: string | null; status: string; channels: string[]; publishedAt: string | null; displayPriority: number }> }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const supabase = createServiceClient()
  const mr = await moduleReach(supabase, auth)
  if (!mr.ok) return mr
  const { data, error } = await supabase
    .from("learning_modules")
    .select("id, title, summary, status, channels, published_at, display_priority, team_id")
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(opts?.limit ?? 100)
  if (error) return { ok: false, error: error.message }
  const rows = (data ?? []).filter((r: Record<string, unknown>) => moduleVisible(mr.reach, (r.team_id as string | null) ?? null)).map((r: Record<string, unknown>) => ({
    id:               r.id as string,
    title:            r.title as string,
    summary:          (r.summary as string | null) ?? null,
    status:           r.status as string,
    channels:         (r.channels as string[] | null) ?? [],
    publishedAt:      (r.published_at as string | null) ?? null,
    displayPriority:  (r.display_priority as number | null) ?? 0,
  }))
  return { ok: true, rows }
}

// ─── Publication ledger (per-module, per-channel) ───────────────────────────
// The publisher above writes a learning_module_channel_publications row on
// EVERY fan-out — status 'published' with external_url/external_id/
// external_table/published_at, or status 'failed' with error_message. Until
// this reader, the only consumer was the portal-stream cron picking module_id:
// a failed publish was invisible the moment the request returned. This is the
// admin screen's ledger loader.

export interface ModulePublicationRow {
  moduleId:      string
  channel:       string
  status:        string
  externalUrl:   string | null
  externalTable: string | null
  /**
   * THE ROW THE FAN-OUT ACTUALLY CREATED.
   *
   * publishModuleToChannels stamps external_table + external_id together (:230) — the
   * table and the primary key of the record it made on that channel — and this reader
   * selected the table and not the id. A channel whose fan-out returns no URL (the
   * common case for an internal rail) therefore rendered as a bare table name with
   * nothing to open or verify, which is the same dangling-pointer defect the approval
   * queue's item_id had. Null when the channel returned no id.
   */
  externalId:    string | null
  publishedAt:   string | null
  errorMessage:  string | null
  createdAt:     string | null
}

export async function getModulePublicationsAction(): Promise<
  | { ok: true; publications: ModulePublicationRow[] }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const supabase = createServiceClient()
  const mr = await moduleReach(supabase, auth)
  if (!mr.ok) return mr
  const { data, error } = await supabase
    .from("learning_module_channel_publications")
    .select("module_id, channel, status, external_url, external_id, external_table, published_at, error_message, created_at")
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(1000)
  if (error) return { ok: false, error: error.message }
  // A publication is visible when its module is (a team module only within reach).
  const moduleIds = [...new Set((data ?? []).map((r: Record<string, unknown>) => r.module_id as string).filter(Boolean))]
  const teamOfModule = new Map<string, string | null>()
  if (moduleIds.length > 0 && mr.reach.scope.kind !== "tenant") {
    const { data: mods, error: modsErr } = await supabase.from("learning_modules").select("id, team_id").eq("brokerage_id", auth.brokerageId).in("id", moduleIds)
    if (modsErr) return { ok: false, error: "The modules could not be read — the ledger is held until they can." }
    for (const m of (mods ?? []) as Array<{ id: string; team_id: string | null }>) teamOfModule.set(m.id, m.team_id ?? null)
  }
  const visible = mr.reach.scope.kind === "tenant" ? (data ?? []) : (data ?? []).filter((r: Record<string, unknown>) => teamOfModule.has(r.module_id as string) && moduleVisible(mr.reach, teamOfModule.get(r.module_id as string) ?? null))

  return {
    ok: true,
    publications: visible.map((r: Record<string, unknown>) => ({
      moduleId:      r.module_id as string,
      channel:       r.channel as string,
      status:        (r.status as string) ?? "unknown",
      externalUrl:   (r.external_url as string | null) ?? null,
      externalTable: (r.external_table as string | null) ?? null,
      externalId:    (r.external_id as string | null) ?? null,
      publishedAt:   (r.published_at as string | null) ?? null,
      errorMessage:  (r.error_message as string | null) ?? null,
      createdAt:     (r.created_at as string | null) ?? null,
    })),
  }
}

export async function getLearningAssignmentsForActorAction(opts: {
  actorKind: LearningActorKind
  actorId:   string
  limit?:    number
}): Promise<{ ok: true; picks: LearningModulePick[] } | { ok: false; error: string }> {
  const supabase = await createClient()
  // Auth: caller must be signed in, and may only request picks for themselves
  // unless they're an admin in the same brokerage.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }

  if (opts.actorKind !== "customer" && user.id !== opts.actorId) {
    const { data: row } = await supabase
      .from("users")
      .select("user_type")
      .eq("id", user.id)
      .maybeSingle()
    if (!row || !isAdminOrBroker({ user_type: (row.user_type as string) ?? "" })) {
      return { ok: false, error: "Forbidden" }
    }
  }

  const picks = await pickLearningModulesForActor({
    supabase,
    actorKind: opts.actorKind,
    actorId:   opts.actorId,
    limit:     opts.limit,
  })
  return { ok: true, picks }
}
