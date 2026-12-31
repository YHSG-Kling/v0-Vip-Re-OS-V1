// ─── CORE GENERATION ──────────────────────────────────────────────────────────
export { generateAIJSON, generateAIText, generateChatResponse, generateAIObject } from "./generate"

// ─── MODELS / RESPONSE PIPELINE ───────────────────────────────────────────────
export type { ComplianceContext, AIRequest, ComplianceViolation, AIResponse } from "./models"
export { generateAIResponse, generateSimpleText, generatePublicContent, generateOutboundMessage, selectModelForTask, AI_TASK_ROUTING } from "./models"

// ─── PIPELINE (persona / brand-voice aware) ───────────────────────────────────
export type { PersonaContext, BrandVoiceContext, PipelineRequest, PipelineResponse, SimplePipelineOptions } from "./pipeline"
export { runPipeline, runPipelineSimple, invalidatePersonaCache, invalidateBrandVoiceCache } from "./pipeline"

// ─── LEAD ANALYZER ────────────────────────────────────────────────────────────
export { analyzeLead } from "./lead-analyzer"

// ─── VISION ANALYZER / SMART SUGGESTIONS ──────────────────────────────────────
// TOMBSTONE (wave 160, union budget): the value re-exports of analyzePropertyImages and generateSmartSuggestions stood
// here. No importer of this barrel names either, and the barrel dragged both modules into 29 importers' graphs. Nothing
// was deleted: they live in lib/ai/vision-analyzer.ts and lib/ai/smart-suggestions.ts (both on the orphan census, waiting
// for a caller); a caller imports from those files.
export type { SmartSuggestionData } from "./smart-suggestions"

// ─── COST TRACKING ────────────────────────────────────────────────────────────
export type { AIModel } from "./cost-tracking"
export {
  getModelPricing,
  calculateCost,
  estimateTokens,
  logAIUsage,
  getCurrentMonthUsage,
  checkPlatformAIEnabled,
} from "./cost-tracking"

// ─── MODEL RESOLUTION ─────────────────────────────────────────────────────────
// Maps "openai/gpt-4o-mini" → openai('gpt-4o-mini'), etc.
export type { ModelString } from "./resolve-model"
export { resolveModel } from "./resolve-model"
