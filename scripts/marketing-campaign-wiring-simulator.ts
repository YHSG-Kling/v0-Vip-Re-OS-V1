#!/usr/bin/env tsx
/**
 * scripts/marketing-campaign-wiring-simulator.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Proves the MARKETING & CAMPAIGN rail's "missing middle" is closed:
 *
 *   app/actions/campaign-readiness.ts     → Marketing Studio Ad-OS + assets tab
 *   app/actions/email-campaigns.ts        → Marketing Studio newsletters tab
 *   app/actions/ai-marketing-automation.ts→ Marketing Studio (newsletter + copy)
 *
 * It also holds the line on the defects that were fixed: dead status literals,
 * phantom columns, identity-class substitution, unscoped tenant reads, and the
 * `const { data } = await supabase…` pattern that turns a REFUSED query into a
 * silently empty one.
 *
 * HOW IT PROVES ITSELF
 *   1. STATIC layer — every source file is COMMENT-STRIPPED before scanning, so
 *      no assertion can be satisfied by prose that merely describes the fix.
 *      Assertions target the CONSTRUCT (a call site, a destructured `error`, a
 *      brokerage filter), never a particular spelling of a comment.
 *   2. NEGATIVE layer — every single static assertion is deliberately broken in
 *      the real file. The mutation is verified to have ACTUALLY APPLIED (sha256
 *      of the file must change), the specific check must flip to a failure, the
 *      file is restored, and the restore is verified by sha256 against the
 *      original. An assertion that cannot be made to fail is itself a failure.
 *   3. LIVE layer — creds-gated. With NEXT_PUBLIC_SUPABASE_URL +
 *      SUPABASE_SERVICE_ROLE_KEY it verifies the columns and CHECK vocabularies
 *      the wiring depends on against the real database, round-trips a test row
 *      and re-counts to prove zero residue. Without creds — or if the database
 *      is unreachable — it SKIPS LOUDLY rather than scoring a network error as
 *      a pass.
 *
 * Run: npx tsx scripts/marketing-campaign-wiring-simulator.ts
 */

import { readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { resolve, join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { stripComments } from "./strip-comments"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")

// ─── FILES UNDER TEST ─────────────────────────────────────────────────────────
const F = {
  readiness: "app/actions/campaign-readiness.ts",
  email: "app/actions/email-campaigns.ts",
  aiMarketing: "app/actions/ai-marketing-automation.ts",
  // Survivors for two of the four orphaned ai-marketing-automation.ts actions
  // deleted 2026-09-07 (§1.1 — see the tombstones there): createAIOffer's
  // defects now live in buyerOffers' createOffer, compareOffers' in
  // sellerOffers' triggerOfferComparison. (createAIListing has no single-file
  // survivor — split across listings-kernel.ts + ai-listing-intake.ts — and
  // generateCounterOfferStrategy's survivor, ai-offer-creation.ts, is not
  // targeted by any check in this registry, so neither gets an F entry.)
  buyerOffers: "app/actions/buyer-offers.ts",
  sellerOffers: "app/actions/seller-offers.ts",
  adOsActions: "app/dashboard/marketing/studio/components/ad-os/ad-os-actions.ts",
  prelaunchPanel: "app/dashboard/marketing/studio/components/ad-os/prelaunch-prediction-panel.tsx",
  listingCopyPanel: "app/dashboard/marketing/studio/components/ad-os/listing-copy-panel.tsx",
  // Lane 87B: enhanceListingDescription (aiMarketing) was a third listing-description
  // writer and is retired onto this ONE tool (tombstone in ai-marketing-automation.ts).
  // The two enhancer checks below follow the rule to the survivor.
  descriptionTool: "lib/listings/listing-description-tool.ts",
  studio: "app/dashboard/marketing/studio/marketing-studio-client.tsx",
  // Wave 157 (lane 157O.3, owner D26): the manual email-campaign send is a product door — its ONE control.
  studioSend: "app/dashboard/marketing/studio/marketing-studio-client.tsx", // EmailCampaignSendButton merged into the Studio client (wave 157, lane 157P)
  // THE CAMPAIGN AUDIENCE WIRE. `marketing_campaigns` carries the audience
  // criteria twice: `target_audience` (jsonb, written, resolved by nothing) and
  // six typed columns the resolver actually reads. The typed six had READERS
  // and no WRITER in either creation path, and resolveCampaignAudience treats
  // an empty criterion as "no filter" — so every campaign resolved to the whole
  // brokerage book. These three files are the two writers and the reader.
  studioActions: "app/actions/marketing-studio.ts",
  kernelMarketing: "lib/kernel/marketing.ts",
  publisher: "lib/marketing/campaign-publisher.ts",
  crm: "app/crm/page.tsx",
} as const

// ─── SCORING ──────────────────────────────────────────────────────────────────
let passed = 0
let failed = 0
const failures: string[] = []
let skipped = 0

function record(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    failures.push(name + (detail ? ` — ${detail}` : ""))
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

function skip(name: string, why: string) {
  skipped++
  console.log(`  ⊘ SKIPPED ${name} — ${why}`)
}

// ─── COMMENT STRIPPER ─────────────────────────────────────────────────────────
// Removes // line comments and /* block */ comments while preserving string,
// template and regex literals. Regex-literal detection uses the standard
// "previous significant token" heuristic so that patterns containing backticks
// or slashes are not mistaken for template literals or comments.
const REGEX_PRECEDERS = new Set("(,=:[!&|?{};+-*%~^<>".split(""))

// stripComments() now comes from scripts/strip-comments.ts — see the import above.
// hand-rolled scanner replaced (finding #250): it could not see nested `${…}` templates, regex literals, or an apostrophe in JSX text, and went blind on the code it judges.
export { stripComments }

// ─── SOURCE HELPERS ───────────────────────────────────────────────────────────
function readRaw(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8")
}
function sha(s: string): string {
  return createHash("sha256").update(s).digest("hex")
}
function code(rel: string): string {
  return stripComments(readRaw(rel))
}

/** Body of a top-level `export async function NAME(` … up to the next top-level `\nexport ` or EOF. */
function fnBody(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`)
  if (start === -1) return ""
  const after = src.slice(start)
  const next = after.slice(1).search(/\nexport\s/)
  return next === -1 ? after : after.slice(0, next + 1)
}

/**
 * Body of a client-component function declared at one indent level
 * (`  async function NAME(` / `  function NAME(`), up to the next sibling
 * declaration. Prevents an assertion from being satisfied by a NEIGHBOURING
 * function that happens to contain the same construct.
 */
function clientFnBody(src: string, name: string): string {
  const m = new RegExp(`\\n  (?:async )?function ${name}\\(`).exec(src)
  if (!m) return ""
  const after = src.slice(m.index + 1)
  const next = after.slice(1).search(/\n  (?:async )?function |\n  useEffect\(/)
  return next === -1 ? after : after.slice(0, next + 1)
}

/** True when `ident(` appears as a CALL (not merely as an imported name). */
function callsFunction(src: string, ident: string): boolean {
  const re = new RegExp(`(?<![\\w$.])${ident}\\s*\\(`)
  return re.test(src)
}

/** True when a `.eq(<any quote>col<any quote>` filter exists in the slice. */
function hasEqFilter(src: string, column: string): boolean {
  const re = new RegExp(`\\.eq\\(\\s*["'\`]${column}["'\`]`)
  return re.test(src)
}

/**
 * Counts supabase awaits whose destructuring pattern omits `error`.
 * Construct-level: matches `const { … } = await supabase` regardless of naming.
 */
function undestructuredSupabaseReads(src: string): number {
  let count = 0
  const re = /const\s*\{([^}]*)\}\s*=\s*await\s+supabase/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    if (!/\berror\b/.test(m[1]) && !/\bcount\b/.test(m[1])) count++
  }
  return count
}

// ─── CHECK REGISTRY ───────────────────────────────────────────────────────────
// Each check owns: the assertion (on comment-stripped source) AND the mutation
// that must break it. `mutate` returns the new RAW file content, or null when
// the anchor is missing (which is itself reported as a harness failure).
interface Check {
  id: string
  file: keyof typeof F
  name: string
  assert: (stripped: string, all: Record<string, string>) => boolean
  mutate: (raw: string) => string | null
}

function replaceOnce(raw: string, needle: string, repl: string): string | null {
  const idx = raw.indexOf(needle)
  if (idx === -1) return null
  return raw.slice(0, idx) + repl + raw.slice(idx + needle.length)
}

const CHECKS: Check[] = [
  // ══ A. campaign-readiness.ts — readiness verdicts are recorded, and scoped ══
  {
    id: "readiness/identity-helper",
    file: "readiness",
    name: "readiness logging identity comes from the session (getAgentContext), not the caller",
    assert: (s) => {
      const body = fnBody(s, "resolveLoggingIdentity")
      // wave 159 (159F6): getStaffAgentContext is getAgentContext behind the staff-seat floor — still the session
      return body.length > 0 && (callsFunction(body, "getAgentContext") || callsFunction(body, "getStaffAgentContext")) && /ctx\.agentId/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "const ctx = await getStaffAgentContext()\n  if (!ctx.isAuthenticated) return { ok: false, error: \"Unauthorized\" }", "const ctx = { isAuthenticated: true, brokerageId: null, agentId: null, userId: \"\" } as any"),
  },
  {
    id: "readiness/no-identity-substitution",
    file: "readiness",
    name: "agents id is never substituted with a users id (`agent_id: … user…`)",
    assert: (s) => !/agent_id\s*:\s*[A-Za-z0-9_.]*[uU]ser/.test(s),
    mutate: (raw) => replaceOnce(raw, "agent_id: identity.agentId,", "agent_id: identity.userId,"),
  },
  {
    id: "readiness/evaluate-logs-context",
    file: "readiness",
    name: "evaluateContentReadiness supplies the NOT NULL activities columns when logging",
    assert: (s) => {
      const body = fnBody(s, "evaluateContentReadiness")
      const call = body.slice(body.indexOf("logReadinessEvaluation("))
      return /brokerage_id\s*:/.test(call.slice(0, 500)) && /agent_id\s*:/.test(call.slice(0, 500))
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        // RE-POINTED (wave 155, lane 155T2): lane 155R19 wrapped the log in ledgerSessionAction, so the call now closes `})))`.
        `            brokerage_id: identity.brokerageId,
            agent_id: identity.agentId,
          })))
          if (logResult.success) {`,
        `          })))
          if (logResult.success) {`
      ),
  },
  {
    id: "readiness/evaluate-surfaces-log-failure",
    file: "readiness",
    name: "evaluateContentReadiness returns log_error instead of swallowing a failed record",
    assert: (s) => {
      const body = fnBody(s, "evaluateContentReadiness")
      return /log_error\s*=\s*/.test(body) && /return\s*\{[^{}]*log_error[^{}]*\}/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `      readiness_output: readinessOutput,
      activity_id,
      log_error,
    }`,
        `      readiness_output: readinessOutput,
      activity_id,
    }`
      ),
  },
  {
    id: "readiness/batch-logs-context",
    file: "readiness",
    name: "batchEvaluateContentReadiness attaches additional_context so rows can be written",
    assert: (s) => {
      const body = fnBody(s, "batchEvaluateContentReadiness")
      return /additional_context\s*:\s*\{/.test(body) && /brokerage_id\s*:/.test(body) && /agent_id\s*:/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `            additional_context: {
              brokerage_id: identity.brokerageId,
              agent_id: identity.agentId,
            },`,
        ``
      ),
  },
  {
    id: "readiness/channel-resolves-identity",
    file: "readiness",
    name: "checkSpecificChannelReadiness resolves identity itself (no caller-supplied tenant, no silent skip)",
    assert: (s) => {
      const body = fnBody(s, "checkSpecificChannelReadiness")
      return callsFunction(body, "resolveLoggingIdentity") && !/brokerage_id\?\s*:\s*string/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        // RE-POINTED (wave 155, lane 155T2): lane 155R19 put the receipt between the identity and the log call.
        `        const identity = await resolveLoggingIdentity()
        if (!identity.ok) {
          log_error = identity.error
        } else {
          const contentId = input.content_id
          const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")`,
        `        const identity = { ok: true as const, brokerageId: "", agentId: "", userId: "" }
        if (!identity.ok) {
          log_error = "unreachable"
        } else {
          const contentId = input.content_id
          const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")`
      ),
  },
  {
    id: "readiness/history-brokerage-gate",
    file: "readiness",
    name: "fetchReadinessHistory gates the service-role read with an explicit brokerage filter",
    assert: (s) => {
      const body = fnBody(s, "fetchReadinessHistory")
      return hasEqFilter(body, "brokerage_id") && callsFunction(body, "getAgentContext")
    },
    mutate: (raw) => replaceOnce(raw, `      .eq("brokerage_id", ctx.brokerageId)\n      .eq("entity_type", "content")`, `      .eq("entity_type", "content")`),
  },
  {
    id: "readiness/history-surfaces-scope-error",
    file: "readiness",
    name: "fetchReadinessHistory destructures the scope probe's error",
    assert: (s) => {
      const body = fnBody(s, "fetchReadinessHistory")
      return /const\s*\{[^}]*error\s*:\s*scopeError[^}]*\}\s*=\s*await\s+supabase/.test(body) && /if\s*\(scopeError\)/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "const { count, error: scopeError } = await supabase", "const { count } = await supabase\n    const scopeError = null"),
  },

  // ══ B. email-campaigns.ts ══════════════════════════════════════════════════
  {
    id: "email/preview-text-column",
    file: "email",
    name: "updateEmailCampaign maps previewText onto the live preview_text column",
    assert: (s) => /payload\.preview_text\s*=\s*updates\.previewText/.test(s) && /previewText\?\s*:\s*string/.test(s),
    mutate: (raw) => replaceOnce(raw, "if (updates.previewText !== undefined) payload.preview_text = updates.previewText", ""),
  },
  {
    id: "email/no-silent-supabase-reads",
    file: "email",
    name: "no `const { data } = await supabase…` in email-campaigns (every query destructures error)",
    assert: (s) => undestructuredSupabaseReads(s) === 0,
    // 159F5: the campaign reads now select the authority columns too (work reach, approval reset) — the anchor is the read's
    // destructuring, not its column list.
    mutate: (raw) => replaceOnce(raw, "const { data: existing, error: existingError } = await supabase\n      .from(\"email_campaigns\")", "const existingError = null\n    const { data: existing } = await supabase\n      .from(\"email_campaigns\")"),
  },
  {
    id: "email/stats-checks-errors",
    file: "email",
    name: "getEmailCampaignStats fails loudly instead of reporting zero on a refused read",
    assert: (s) => {
      const body = fnBody(s, "getEmailCampaignStats")
      return /if\s*\(campaignsResult\.error\)/.test(body) && /if\s*\(subscribersResult\.error\)/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "if (campaignsResult.error) throw campaignsResult.error", ""),
  },
  {
    id: "email/update-refuses-in-flight",
    file: "email",
    name: "updateEmailCampaign refuses to race the sender (status 'sending' rejected)",
    assert: (s) => {
      const body = fnBody(s, "updateEmailCampaign")
      return /existing\.status\s*===\s*["'`]sending["'`]/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, `    if (existing.status === "sending") {`, `    if (false) {`),
  },
  {
    id: "email/update-reports-refusal",
    file: "email",
    name: "updateEmailCampaign reports a no-op update rather than claiming success",
    assert: (s) => {
      const body = fnBody(s, "updateEmailCampaign")
      return /if\s*\(!data\)\s*return\s*\{\s*success:\s*false/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, `    if (!data) return { success: false, error: "Update was refused — campaign not found in your brokerage" }`, ""),
  },

  // ══ C. ai-marketing-automation.ts ═════════════════════════════════════════
  {
    id: "ai/newsletter-single-writer",
    file: "aiMarketing",
    name: "generateAINewsletter does NOT insert newsletter_campaigns directly (one writer)",
    assert: (s) => {
      const body = fnBody(s, "generateAINewsletter")
      const directInsert = /\.from\(\s*["'`]newsletter_campaigns["'`]\s*\)[\s\S]{0,120}\.insert\(/.test(body)
      return !directInsert && callsFunction(body, "createNewsletterCampaign")
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `    const { createNewsletterCampaign } = await import("@/app/actions/ai-newsletter")
    const saveResult = await createNewsletterCampaign({`,
        `    const saveResult = await supabase.from("newsletter_campaigns").insert({`
      ),
  },
  {
    id: "ai/no-phantom-tone-attributes",
    file: "aiMarketing",
    name: "brand_voice_profile.tone_attributes (phantom column) is gone",
    assert: (s) => !/tone_attributes/.test(s),
    mutate: (raw) => replaceOnce(raw, "BRAND VOICE: ${brandVoice?.tone ||", "BRAND VOICE: ${brandVoice?.tone_attributes?.join(\", \") ||"),
  },
  {
    // Follows the listing read to its survivor (lane 87B: enhanceListingDescription →
    // lib/listings/listing-description-tool.ts). The rule is the same — the listing
    // copy never reads the phantom listings.mls_description / marketing_description.
    id: "ai/no-phantom-listing-description-cols",
    file: "descriptionTool",
    name: "listings.mls_description / marketing_description (phantom columns) are never read",
    assert: (s) => !/\bmls_description\b/.test(s) && !/\bmarketing_description\b/.test(s),
    mutate: (raw) => replaceOnce(raw, "status, public_remarks\")", "status, public_remarks, mls_description, marketing_description\")"),
  },
  {
    id: "ai/enhance-reads-public-remarks-scoped",
    file: "descriptionTool",
    name: "the listing-copy tool (survivor of enhanceListingDescription) reads public_remarks and is brokerage-scoped",
    assert: (s) => {
      const body = fnBody(s, "draftListingDescriptionForListing")
      return /public_remarks/.test(body) && hasEqFilter(body, "brokerage_id")
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `    .eq("id", params.listingId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()`,
        `    .eq("id", params.listingId)
    .maybeSingle()`
      ),
  },
  {
    id: "ai/enhance-is-read-only",
    file: "descriptionTool",
    name: "the listing-copy tool never writes back to listings (no second public_remarks writer)",
    assert: (s) => {
      const body = fnBody(s, "draftListingDescriptionForListing")
      return !/\.update\(/.test(body) && !/from\("listings"\)\.insert\(/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `  const d = res.descriptions
  return {`,
        `  const d = res.descriptions
  await svc.from("listings").update({ public_remarks: d.mlsDescription }).eq("id", l.id)
  return {`
      ),
  },
  {
    id: "ai/agents-not-users-identity",
    file: "aiMarketing",
    name: "agent ids resolve through the agents table, never a users lookup keyed by agentId",
    assert: (s) => {
      const bad = /\.from\(\s*["'`]users["'`]\s*\)[\s\S]{0,160}\.eq\(\s*["'`]id["'`]\s*,\s*[A-Za-z0-9_.]*agentId/i
      return !bad.test(s) && /\.from\(\s*["'`]agents["'`]\s*\)/.test(s)
    },
    // REPOINTED 2026-09-07 (§1.1): the previous anchor was the
    // `requireAgentInCallerBrokerage(params.agentId)` call inside createAIListing,
    // deleted as an unwired duplicate (see the tombstone below). This still
    // exercises the same defect class (a `users` lookup keyed by an agents id)
    // on generateAIDirectMail's own agent-resolution read, which survives.
    mutate: (raw) =>
      replaceOnce(
        raw,
        `supabase.from("agents").select("brokerage_id, users(first_name, last_name, phone, email)").eq("id", params.agentId).maybeSingle(),`,
        `supabase.from("users").select("brokerage_id, users(first_name, last_name, phone, email)").eq("id", params.agentId).maybeSingle(),`
      ),
  },
  {
    // Lane 83E (§1.1): generateAIDirectMail was a third direct_mail_campaigns creator that
    // bypassed the canonical one (feature gate, usage counter, kernel event), and handed back
    // a qrCodeUrl of `/api/qr/<id>` — a path no route serves, read by no caller.
    id: "ai/direct-mail-one-creator",
    file: "aiMarketing",
    name: "generateAIDirectMail files through createMailCampaign (one creator, created_by = session user) and returns no dangling /api/qr/<id> link",
    assert: (s) => {
      const body = fnBody(s, "generateAIDirectMail")
      return callsFunction(body, "createMailCampaign") && /createdBy: auth\.userId/.test(body)
        && !/\.insert\(/.test(body) && !/\/api\/qr\/\$\{/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `const created = await createMailCampaign({`,
        `const created = await supabase.from("direct_mail_campaigns").insert({`
      ),
  },
  {
    id: "ai/tenant-guard-on-every-action",
    file: "aiMarketing",
    name: "every AI marketing action verifies the agent is inside the caller's brokerage",
    // createAIListing / createAIOffer / generateCounterOfferStrategy /
    // compareOffers deleted 2026-09-07 (§1.1 — see the tombstones in
    // aiMarketing) — they had no product caller and their tenant-guard
    // behaviour is proven on their survivors by ai/offer-escalation-clause-type
    // (buyerOffers) and ai/listing-price-column-is-real (sellerOffers) below,
    // scoped to each survivor's own auth gate rather than this name.
    assert: (s) =>
      [
        "generateAINewsletter",
        "generateNewsletterSubjectVariants",
        // enhanceListingDescription retired (lane 87B) onto
        // lib/listings/listing-description-tool.ts, whose tenant pin is proven by
        // ai/enhance-reads-public-remarks-scoped against that survivor.
        "generateAIDirectMail", // lane 83E — was the one ungated action
      ].every((fn) => callsFunction(fnBody(s, fn), "requireAgentInCallerBrokerage")),
    mutate: (raw) =>
      replaceOnce(
        raw,
        // RE-POINTED (wave 155, lane 155T2): lanes 155R9/J3 wrapped the generation in its receipt (`ledgered(auth, …)`).
        `    const auth = await requireAgentInCallerBrokerage(agentId)
    if (!auth.ok) return { success: false, error: auth.error }
    return await ledgered(auth, { action: "marketing.newsletter_subject.generate"`,
        `    const auth = { ok: true as const, brokerageId: "", userId: "" }
    if (!auth.ok) return { success: false, error: "x" }
    return await ledgered(auth, { action: "marketing.newsletter_subject.generate"`
      ),
  },
  {
    // REPOINTED 2026-09-07 (§1.1): createAIOffer (the original subject) was
    // deleted as an unwired duplicate of buyer-offers.ts:createOffer — see the
    // tombstone in aiMarketing. The defect this guards (an escalation object
    // pushed into a BOOLEAN column) is real and now lives entirely on the
    // survivor, so the check follows it there rather than disappearing.
    id: "ai/offer-escalation-clause-type",
    file: "buyerOffers",
    name: "createOffer writes a boolean into the boolean column offers.escalation_clause (not an escalation-terms object)",
    assert: (s) => {
      const body = fnBody(s, "createOffer")
      return /escalation_clause:\s*boolean/.test(s) && /escalation_clause:\s*form\.escalation_clause,/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        "escalation_clause:           form.escalation_clause,",
        "escalation_clause:           { maxPrice: form.escalation_cap ?? 0, increment: 0 },"
      ),
  },
  {
    // REPOINTED 2026-09-07 (§1.1) — see the note on ai/offer-escalation-clause-type.
    id: "ai/offer-columns-are-real",
    file: "buyerOffers",
    name: "createOffer writes offer_price / closing_date, not the phantom offer_amount / close_date",
    assert: (s) => {
      const body = fnBody(s, "createOffer")
      return !/\boffer_amount\b/.test(body) && !/\bclose_date\b/.test(body) && /offer_price:/.test(body) && /closing_date:/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "offer_price:                 form.offer_price,", "offer_amount:                 form.offer_price,"),
  },
  {
    // REPOINTED 2026-09-07 (§1.1): compareOffers (the original subject) was
    // deleted as an unwired duplicate of seller-offers.ts:triggerOfferComparison
    // — see the tombstone in aiMarketing. The phantom-column defect this guards
    // now lives entirely on the survivor.
    id: "ai/listing-price-column-is-real",
    file: "sellerOffers",
    name: "triggerOfferComparison uses listings.list_price, not the phantom listings.price",
    assert: (s) => {
      const body = fnBody(s, "triggerOfferComparison")
      return !/listing\??\.price\b/.test(body) && /list_price/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "listPrice: listing?.list_price ?? 0,", "listPrice: listing?.price ?? 0,"),
  },
  {
    id: "ai/json-parse-is-guarded",
    file: "aiMarketing",
    name: "AI JSON responses are fence-stripped and parse failures are reported, not thrown",
    // THE RULE, not a headcount pinned to today's function roster (§2 —
    // "assert the rule, derive the number"): the helper is DEFINED (its own
    // declaration matches "stripCodeFences(" too) and CALLED at least once
    // beyond that declaration, and every JSON.parse this detector CAN see sits
    // inside a guarded try. Was `uses >= 4, guardedParses >= 3` — counts that
    // only held while createAIOffer, generateCounterOfferStrategy and
    // compareOffers still lived here; deleting them as unwired duplicates
    // (§1.1, 2026-09-07 — see the tombstones below) dropped `uses` to 2 (1
    // declaration + generateNewsletterSubjectVariants' own call) and
    // `guardedParses` to 2 (that same function's primary parse AND its
    // regex-fallback parse in the nested catch) without making anything less
    // guarded. A hardcoded 4/3 would have gone red for a correct deletion —
    // exactly the waypoint trap in §2. (`guardedParses` never counted
    // generateAINewsletter's or generateAIDirectMail's try blocks either,
    // before or after this deletion: their `text.match(/\{[\s\S]*\}/)` sits
    // between "try {" and "JSON.parse(", and its own literal "}" breaks the
    // `[^}]` run this detector requires — a pre-existing detector blind spot,
    // not something this deletion introduced, and out of scope to fix here.)
    assert: (s) => {
      const usesBeyondDeclaration = (s.match(/stripCodeFences\s*\(/g) ?? []).length - 1
      const guardedParses = (s.match(/try\s*\{\s*[^}]{0,200}JSON\.parse\(/g) ?? []).length
      return usesBeyondDeclaration >= 1 && guardedParses >= 2
    },
    mutate: (raw) => replaceOnce(raw, "parsed = JSON.parse(stripCodeFences(text))", "parsed = JSON.parse(text || \"\")"),
  },

  // ══ D. SURFACES — the capability is reachable and reports the server ═══════
  {
    id: "surface/email-actions-called",
    file: "studio",
    name: "Studio calls getEmailCampaigns / getEmailCampaign / updateEmailCampaign / aiComposeEmail / getEmailCampaignStats",
    assert: (s) =>
      ["getEmailCampaigns", "getEmailCampaign", "updateEmailCampaign", "aiComposeEmail", "getEmailCampaignStats"].every(
        (fn) => callsFunction(s, fn)
      ),
    mutate: (raw) =>
      replaceOnce(
        raw,
        `const { getEmailCampaigns, getEmailCampaignStats } = await import("@/app/actions/email-campaigns")
    const [listRes, statsRes] = await Promise.all([getEmailCampaigns(), getEmailCampaignStats()])`,
        `const { getEmailCampaigns } = await import("@/app/actions/email-campaigns")
    const [listRes, statsRes] = await Promise.all([getEmailCampaigns(), Promise.resolve({ success: true, stats: null } as any)])`
      ),
  },
  {
    id: "surface/email-list-rendered",
    file: "studio",
    name: "the email_campaigns the create dialog writes are rendered back on the same tab",
    assert: (s) => /emailCampaigns\.map\(/.test(s) && /setEmailCampaigns\(/.test(s),
    // Anchor follows the row body: it became a block (`=> {`) rather than an
    // expression (`=> (`) when each row gained its Schedule + Delete controls.
    mutate: (raw) => replaceOnce(raw, "{emailCampaigns.map((c) => {", "{[].map((c: any) => {"),
  },
  {
    id: "surface/email-save-reports-server-verdict",
    file: "studio",
    name: "saving an email campaign surfaces the SERVER's refusal (no optimistic success)",
    assert: (s) => {
      const body = clientFnBody(s, "saveEmailCampaign")
      return body.length > 0 && /if\s*\(!res\.success\)/.test(body) && /setEmailEditorError\(/.test(body)
    },
    mutate: (raw) =>
      replaceOnce(
        raw,
        `      if (!res.success) {
        // Report the SERVER's refusal — never an optimistic "Saved!".
        setEmailEditorError((res as any).error ?? "Save was refused")
        return
      }`,
        ``
      ),
  },
  {
    id: "surface/email-editor-opens-via-action",
    file: "studio",
    name: "the campaign editor loads its row through getEmailCampaign (not a raw client read)",
    assert: (s) => {
      const body = clientFnBody(s, "openEmailCampaignEditor")
      return body.length > 0 && callsFunction(body, "getEmailCampaign") && !/\.from\(\s*["'`]email_campaigns["'`]/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "const res = await getEmailCampaign(campaignId)", "const res = await supabaseUnused.from(\"email_campaigns\").select(\"*\").eq(\"id\", campaignId).maybeSingle() as any"),
  },
  {
    id: "surface/ai-newsletter-wired",
    file: "studio",
    name: "Studio calls generateAINewsletter and generateNewsletterSubjectVariants",
    assert: (s) => callsFunction(s, "generateAINewsletter") && callsFunction(s, "generateNewsletterSubjectVariants"),
    mutate: (raw) => replaceOnce(raw, "const res = await generateAINewsletter({", "const res = await Promise.resolve({ success: false, error: \"x\" } as any) as any; void ({"),
  },
  {
    id: "surface/batch-readiness-wired",
    file: "studio",
    name: "Studio runs a bulk readiness sweep over marketing assets",
    assert: (s) => callsFunction(s, "runBatchReadinessCheck") && /readinessSweep/.test(s),
    mutate: (raw) => replaceOnce(raw, "const res = await runBatchReadinessCheck(", "const res = await Promise.resolve({ success: true } as any); void ("),
  },
  {
    id: "surface/no-newsletter-silent-reads",
    file: "studio",
    name: "the newsletter tab's client reads destructure error (a refusal is not an empty tab)",
    assert: (s) => {
      const body = clientFnBody(s, "loadNewsletterData")
      return body.length > 0 && undestructuredSupabaseReads(body) === 0 && /setNewsletterError\(/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "const { data: templates, error: templatesError } = await supabase", "const { data: templates } = await supabase\n      const templatesError = null"),
  },
  {
    id: "surface/studio-does-not-send",
    file: "studio",
    // Wave 157 (lane 157O.3, owner D26 — "finish manual email send as a real product door"): the Studio may now reach the GATED
    // door (sendEmailCampaign → the one sender → the consent-gated dispatchEmail) through its send control; it still never calls
    // the egress itself. The rule keeps exactly what it was for: no dispatchEmail / sendCampaignNow on the screen.
    name: "the Studio never sends directly — egress stays on the consent-gated path",
    assert: (s) => !callsFunction(s, "dispatchEmail") && !callsFunction(s, "sendCampaignNow"),
    mutate: (raw) => replaceOnce(raw, "const { updateEmailCampaign } = await import(\"@/app/actions/email-campaigns\")", "const { updateEmailCampaign } = await import(\"@/app/actions/email-campaigns\")\n      await dispatchEmail({ to: \"x\" } as any)"),
  },
  {
    id: "surface/manual-send-through-gated-door",
    file: "studioSend",
    name: "the Studio's manual send calls ONLY the gated sendEmailCampaign, after the person confirms, and reads success before saying sent",
    assert: (s) => callsFunction(s, "sendEmailCampaign") && !callsFunction(s, "dispatchEmail") && !callsFunction(s, "sendCampaignNow")
      // Wave 159 resume (159A3, OC-4): the call now also hands the row's version (a compliance officer's send is version-checked);
      // the assertion follows the call's opening `sendEmailCampaign(campaignId` — the order rule is unchanged.
      && /window\.confirm\(/.test(s) && s.indexOf("sendEmailCampaign(campaignId") > -1 && s.indexOf("window.confirm(") < s.indexOf("sendEmailCampaign(campaignId")
      && /if\s*\(\s*!result\?\.success\s*\)/.test(s) && s.search(/if\s*\(\s*!result\?\.success\s*\)/) < s.indexOf("onDone("),
    mutate: (raw) => replaceOnce(raw, "const result = await sendEmailCampaign(campaignId, undefined, undefined, { expectedVersion: version ?? null })", "const result = await sendCampaignNow({} as any, campaignId) as any"),
  },

  // ══ E. Ad-OS actions — the 4.2 → 4.3 → 4.5 chain is real ══════════════════
  {
    id: "adOs/no-dead-approval-literal",
    file: "adOsActions",
    name: "the dead approval literal 'auto_approved' is gone (ApprovalStatus is approved|pending|rejected)",
    assert: (s) => !/auto_approved["'`]/.test(s),
    mutate: (raw) => replaceOnce(raw, "  const approval = determineApprovalDecision(", "  const approval = { approval_status: \"auto_approved\" } as any || determineApprovalDecision("),
  },
  {
    id: "adOs/real-compliance-verdict",
    file: "adOsActions",
    name: "readiness is fed a REAL compliance verdict + approval decision, not a hardcoded pass",
    assert: (s) => {
      const body = s.slice(s.indexOf("async function buildReadinessInput"))
      return (
        callsFunction(body, "evaluateContentCompliance") &&
        callsFunction(body, "determineApprovalDecision") &&
        !/compliance_status\s*:\s*["'`]pass["'`]/.test(body)
      )
    },
    mutate: (raw) => replaceOnce(raw, "  const compliance = await evaluateContentCompliance({", "  const compliance = { compliance_status: \"pass\" } as any; void ({"),
  },
  {
    id: "adOs/compliance-is-brokerage-scoped",
    file: "adOsActions",
    name: "the compliance evaluation carries the caller's brokerage (state rules load per tenant)",
    assert: (s) => {
      const body = s.slice(s.indexOf("async function buildReadinessInput"))
      return /brokerage_id\s*:\s*params\.brokerageId/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "    brokerage_id: params.brokerageId,\n    intended_audience:", "    intended_audience:"),
  },
  {
    id: "adOs/readiness-capabilities-called",
    file: "adOsActions",
    name: "validate / quick / channel / format / batch / history readiness actions are all reachable",
    assert: (s) =>
      [
        "validateReadinessInput",
        "quickCheckReadiness",
        "checkSpecificChannelReadiness",
        "formatReadinessResult",
        "batchEvaluateContentReadiness",
        "fetchReadinessHistory",
        "evaluateContentReadiness",
      ].every((fn) => callsFunction(s, fn)),
    mutate: (raw) =>
      replaceOnce(
        raw,
        "  const validation = await validateReadinessInput(readinessInput)",
        "  const validation = { success: true, is_valid: true, missing_fields: [] } as any"
      ),
  },
  {
    id: "adOs/readiness-is-recorded",
    file: "adOsActions",
    name: "prelaunch + batch checks request log_to_activities so the ops pass-rate has data",
    assert: (s) => (s.match(/log_to_activities\s*:/g) ?? []).length >= 2,
    mutate: (raw) => replaceOnce(raw, "evaluateContentReadiness(readinessInput, { log_to_activities: Boolean(contentId) })", "evaluateContentReadiness(readinessInput)"),
  },
  {
    id: "adOs/channel-vocabulary-validated",
    file: "adOsActions",
    name: "platform strings are mapped to the ExecutionChannel vocabulary, not cast blindly",
    assert: (s) => {
      const body = s.slice(s.indexOf("async function buildReadinessInput"))
      return (
        /EXECUTION_CHANNELS/.test(s) &&
        callsFunction(body, "toExecutionChannel") &&
        callsFunction(body, "toReadinessContentType") &&
        !/as any\]/.test(body)
      )
    },
    mutate: (raw) => replaceOnce(raw, "  const channel = toExecutionChannel(params.platform)", "  const channel = params.platform as any"),
  },

  // ══ F. Panels render the server's answer ══════════════════════════════════
  {
    id: "panel/prelaunch-renders-server-verdicts",
    file: "prelaunchPanel",
    name: "pre-launch panel renders the server's compliance, channel and formatted readiness verdicts",
    assert: (s) =>
      /result\.compliance\.violations\.map\(/.test(s) &&
      /result\.channelVerdict\.isReady/.test(s) &&
      /\{\s*result\.readinessReport\s*\}/.test(s) &&
      /\{result\.readinessLogError\}/.test(s),
    mutate: (raw) => replaceOnce(raw, "                  {result.readinessReport}", "                  {\"\"}"),
  },
  {
    id: "panel/prelaunch-history-wired",
    file: "prelaunchPanel",
    name: "pre-launch panel can read back the recorded readiness trail",
    assert: (s) => callsFunction(s, "loadReadinessHistory") && /setHistory\(/.test(s),
    mutate: (raw) => replaceOnce(raw, "const res = await loadReadinessHistory(id)", "const res = { success: true, entries: [] } as any"),
  },
  {
    id: "panel/listing-copy-wired",
    file: "listingCopyPanel",
    name: "listing copy panel calls the ONE listing-description tool and surfaces its refusal",
    assert: (s) =>
      callsFunction(s, "generateListingDescriptionAction") && /if\s*\(!res\.success\)\s*setError\(/.test(s) && !/\.update\(/.test(s),
    mutate: (raw) => replaceOnce(raw, "      if (!res.success) setError(res.error ?? \"Could not draft the description\")", ""),
  },

  // ══ F. THE CAMPAIGN AUDIENCE WIRE ══════════════════════════════════════════
  //
  // publishMarketingCampaignSafe reads six audience columns off
  // marketing_campaigns and hands them to resolveCampaignAudience, which reads
  // an EMPTY criterion as "no filter" (lib/marketing/audience-resolver.ts:64).
  // Nothing wrote any of the six. So every campaign resolved to every contact
  // in the brokerage up to the resolver's 5000-row cap, the launch gate scored
  // deliverability against that whole book, and distributeVideoAsset recorded a
  // touchpoint against each of them. The reader half was built; the writer half
  // was not. These checks hold the writer half in place.
  //
  // The reader is asserted too, in the same registry: a later "simplification"
  // that drops the columns from the publisher's select would silently restore
  // the blast radius while every writer assertion still passed.
  {
    id: "audience/publisher-reads-criteria",
    file: "publisher",
    name: "the launch gate still SELECTS all six typed criteria columns before resolving",
    // Scoped to the SELECT ARGUMENT, not the file. The first spelling of this
    // check asserted the names appeared anywhere in the file and the negative
    // layer refused it: the names occur a second time in the `criteria` mapping
    // twenty lines below, so deleting them from the select left the assertion
    // green while the read they gate was gone. That is precisely the "assertion
    // that cannot be made to fail" this harness exists to reject.
    assert: (s) => {
      const from = s.indexOf('.from("marketing_campaigns")')
      if (from < 0) return false
      const selOpen = s.indexOf(".select(", from)
      if (selOpen < 0) return false
      const selClose = s.indexOf(")", s.indexOf("`", selOpen + 8) + 1)
      const selectArg = s.slice(selOpen, selClose > selOpen ? selClose : selOpen + 400)
      return ["audience_personas", "audience_generations", "audience_age_segs",
              "audience_lead_source_tags", "audience_buyer_stages", "audience_contact_ids"]
        .every((c) => selectArg.includes(c)) && callsFunction(s, "resolveCampaignAudience")
    },
    mutate: (raw) => replaceOnce(raw, "      audience_personas, audience_generations, audience_age_segs,", "      "),
  },
  {
    id: "audience/create-writes-criteria",
    file: "studioActions",
    name: "createCampaign PERSISTS the audience criteria, not only the free-form target_audience blob",
    assert: (s) => {
      const body = fnBody(s, "createCampaign")
      return body.length > 0 && /audienceColumns\(params,\s*"insert"\)/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, '        ...audienceColumns(params, "insert"),\n', ""),
  },
  {
    id: "audience/update-patches-criteria",
    file: "studioActions",
    name: "updateCampaign patches the audience criteria (and only what the caller named)",
    assert: (s) => {
      const body = fnBody(s, "updateCampaign")
      return body.length > 0 && /audienceColumns\(params,\s*"patch"\)/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, '  Object.assign(updateData, audienceColumns(params, "patch"))\n', ""),
  },
  {
    id: "audience/patch-mode-does-not-clear",
    file: "studioActions",
    name: "a patch that names no audience writes NO audience column — a budget edit cannot silently clear the targeting",
    assert: (s) => {
      // The floor is applied on "insert" only; on "patch" an unnamed criterion
      // must be left out of the object entirely.
      const helper = s.slice(s.indexOf("function audienceColumns("))
      return helper.length > 0 && /else if \(mode === "insert"\) out\[column\] = floor/.test(helper)
    },
    mutate: (raw) => replaceOnce(raw, 'else if (mode === "insert") out[column] = floor', "else out[column] = floor"),
  },
  {
    id: "audience/kernel-create-writes-criteria",
    file: "kernelMarketing",
    name: "the kernel's createMarketingCampaign writes all six audience columns too (the other creation path)",
    assert: (s) => {
      const body = fnBody(s, "createMarketingCampaign")
      return ["audience_personas:", "audience_generations:", "audience_age_segs:",
              "audience_lead_source_tags:", "audience_buyer_stages:", "audience_contact_ids:"]
        .every((c) => body.includes(c))
    },
    mutate: (raw) => replaceOnce(raw, "      audience_personas:         input.audiencePersonas       ?? [],\n", ""),
  },
  {
    id: "audience/pinned-list-floor-is-null",
    file: "kernelMarketing",
    name: "audience_contact_ids floors to NULL, never to [] — an empty pin would read as 'targeted at nobody'",
    assert: (s) => {
      const body = fnBody(s, "createMarketingCampaign")
      return /audience_contact_ids:\s*input\.audienceContactIds\s*\?\?\s*null/.test(body)
    },
    mutate: (raw) => replaceOnce(raw, "audience_contact_ids:      input.audienceContactIds     ?? null,", "audience_contact_ids:      input.audienceContactIds     ?? [],"),
  },
  {
    id: "audience/crm-followup-pins-its-one-contact",
    file: "crm",
    name: "the CRM 7-day follow-up campaign pins audience_contact_ids to the selected contact",
    assert: (s) => /audience_contact_ids:\s*\[selectedContactId\]/.test(s),
    mutate: (raw) => replaceOnce(raw, "audience_contact_ids: [selectedContactId],", ""),
  },
]

// ─── STATIC LAYER ─────────────────────────────────────────────────────────────
function runStatic(): Map<string, boolean> {
  console.log("\n[static — comment-stripped source, construct assertions]")
  const stripped: Record<string, string> = {}
  for (const [k, rel] of Object.entries(F)) stripped[k] = code(rel)

  const results = new Map<string, boolean>()
  for (const c of CHECKS) {
    const ok = c.assert(stripped[c.file], stripped)
    results.set(c.id, ok)
    record(c.name, ok, ok ? undefined : `[${c.id}] in ${F[c.file]}`)
  }
  return results
}

// ─── NEGATIVE LAYER ───────────────────────────────────────────────────────────
// Break each assertion in the real file; prove the mutation applied (sha256
// changed), prove the check flips to failure, restore, prove the restore by
// sha256. Any assertion that cannot be made to fail is reported as a failure.
function runNegative() {
  console.log("\n[negative — every assertion is broken in-source and must flip]")

  for (const c of CHECKS) {
    const rel = F[c.file]
    const abs = join(ROOT, rel)
    const original = readFileSync(abs, "utf8")
    const originalSha = sha(original)

    const mutated = c.mutate(original)
    if (mutated === null) {
      record(`negative: ${c.name}`, false, `[${c.id}] mutation anchor not found in ${rel}`)
      continue
    }
    if (sha(mutated) === originalSha) {
      record(`negative: ${c.name}`, false, `[${c.id}] mutation was a NO-OP — the test would be theatre`)
      continue
    }

    let flipped = false
    let detail = ""
    try {
      writeFileSync(abs, mutated, "utf8")
      const onDisk = readFileSync(abs, "utf8")
      if (sha(onDisk) !== sha(mutated)) {
        detail = "mutation did not reach disk"
      } else {
        const stripped: Record<string, string> = {}
        for (const [k, r] of Object.entries(F)) stripped[k] = code(r)
        flipped = c.assert(stripped[c.file], stripped) === false
        if (!flipped) detail = "assertion still passed with the fix removed — TIGHTEN IT"
      }
    } finally {
      writeFileSync(abs, original, "utf8")
    }

    const restoredSha = sha(readFileSync(abs, "utf8"))
    if (restoredSha !== originalSha) {
      record(`negative: ${c.name}`, false, `[${c.id}] RESTORE FAILED — file left mutated`)
      continue
    }

    record(`negative: ${c.name}`, flipped, flipped ? undefined : `[${c.id}] ${detail}`)
  }
}

// ─── LIVE LAYER ───────────────────────────────────────────────────────────────
async function runLive() {
  console.log("\n[live — schema + constraint verification against the real database]")

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    skip(
      "live schema layer",
      "no NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in env — NOT counted as a pass"
    )
    return
  }

  let db: any
  try {
    const { createClient } = await import("@supabase/supabase-js")
    db = createClient(url, key, { auth: { persistSession: false } })
    const probe = await db.from("email_campaigns").select("id").limit(1)
    if (probe.error) {
      skip("live schema layer", `database unreachable / refused: ${probe.error.message} — NOT counted as a pass`)
      return
    }
  } catch (err) {
    skip("live schema layer", `could not connect: ${err instanceof Error ? err.message : String(err)} — NOT counted as a pass`)
    return
  }

  // 1. Columns the wiring writes/reads must EXIST.
  const mustExist: Array<[string, string]> = [
    ["email_campaigns", "preview_text"],
    ["email_campaigns", "approval_status"],
    ["activities", "brokerage_id"],
    ["activities", "entity_type"],
    ["listings", "public_remarks"],
    ["offers", "escalation_cap"],
    ["brand_voice_profile", "tone"],
    ["market_data", "brokerage_id"],
  ]
  for (const [table, column] of mustExist) {
    const { error } = await db.from(table).select(column).limit(1)
    record(`live: ${table}.${column} exists`, !error, error?.message)
  }

  // 2. Columns the wiring must NOT reference (the phantoms that were removed).
  const mustNotExist: Array<[string, string]> = [
    ["listings", "mls_description"],
    ["listings", "marketing_description"],
    ["brand_voice_profile", "tone_attributes"],
    ["offers", "offer_amount"],
    ["offers", "close_date"],
  ]
  for (const [table, column] of mustNotExist) {
    const { error } = await db.from(table).select(column).limit(1)
    record(`live: ${table}.${column} is a PHANTOM (correctly unreferenced)`, !!error, error ? undefined : "column exists — re-check the audit")
  }

  // 3. Status literals the code writes must satisfy the live CHECK vocabularies.
  const brokerage = await db.from("brokerages").select("id").limit(1).maybeSingle()
  if (brokerage.error || !brokerage.data?.id) {
    skip("live round-trip", "no brokerage row available to scope a test insert — NOT counted as a pass")
    return
  }
  const brokerageId = brokerage.data.id as string
  const marker = `__wiring-sim-${Date.now()}__`

  // 3a. A bogus status must be REFUSED — proves the vocabulary is enforced live.
  const bogus = await db
    .from("email_campaigns")
    .insert({ brokerage_id: brokerageId, campaign_name: marker, subject_line: marker, status: "not_a_real_status" })
    .select("id")
  record("live: email_campaigns rejects a status outside its CHECK vocabulary", !!bogus.error, bogus.error ? undefined : "insert was ACCEPTED")
  if (!bogus.error && bogus.data?.[0]?.id) {
    await db.from("email_campaigns").delete().eq("id", bogus.data[0].id)
  }

  // 3b. Round-trip the columns the editor actually writes, then clean up.
  const created = await db
    .from("email_campaigns")
    .insert({
      brokerage_id: brokerageId,
      campaign_name: marker,
      subject_line: marker,
      content: "body",
      preview_text: "preheader",
      status: "draft",
      approval_status: "pending",
    })
    .select("id, preview_text")
    .maybeSingle()

  record("live: email_campaigns accepts the editor's payload (incl. preview_text)", !created.error && !!created.data?.id, created.error?.message)

  if (created.data?.id) {
    const id = created.data.id as string
    const updated = await db
      .from("email_campaigns")
      .update({ preview_text: "updated preheader", subject_line: `${marker}-v2` })
      .eq("id", id)
      .eq("brokerage_id", brokerageId)
      .select("preview_text")
      .maybeSingle()
    record(
      "live: updateEmailCampaign's column set round-trips",
      !updated.error && updated.data?.preview_text === "updated preheader",
      updated.error?.message
    )

    const del = await db.from("email_campaigns").delete().eq("id", id).eq("brokerage_id", brokerageId)
    record("live: test row deleted", !del.error, del.error?.message)
  }

  // 4. Residue must be ZERO — re-count everything this run could have created.
  const residue = await db.from("email_campaigns").select("id", { count: "exact", head: true }).ilike("campaign_name", `${marker}%`)
  record(
    "live: zero test-data residue after cleanup",
    !residue.error && (residue.count ?? 0) === 0,
    residue.error?.message ?? `residue count = ${residue.count}`
  )
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log("══════════════════════════════════════════════════════════════")
  console.log(" Marketing & Campaign wiring simulator")
  console.log(" campaign-readiness · email-campaigns · ai-marketing-automation")
  console.log("══════════════════════════════════════════════════════════════")

  // Sanity: the stripper must actually remove comments, or every assertion
  // below could be satisfied by prose.
  const stripperProbe = stripComments(
    'const a = 1 // brokerage_id\n/* .eq("brokerage_id", x) */\nconst s = "// not a comment"\nconst r = /a\\/b/g'
  )
  record(
    "harness: comment stripper removes comments and keeps string/regex literals",
    !/brokerage_id/.test(stripperProbe) && /\/\/ not a comment/.test(stripperProbe) && /a\\\/b/.test(stripperProbe)
  )

  runStatic()
  runNegative()
  await runLive()

  console.log("\n──────────────────────────────────────────────────────────────")
  console.log(` RESULT: ${passed} passed, ${failed} failed, ${skipped} skipped`)
  if (failed > 0) {
    console.log(" ✗ Failures:")
    for (const f of failures) console.log(`   - ${f}`)
    process.exit(1)
  }
  console.log(" ✅ Marketing & campaign capabilities are reachable, tenant-scoped,")
  console.log("    report the server's verdict, and record where the next reader looks.")
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
