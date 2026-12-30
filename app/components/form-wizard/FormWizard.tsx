"use client"

/**
 * FormWizard — CANONICAL creation flow for both listings AND offers.
 *
 * mode="listing" — used by `app/dashboard/listings/listings-new-button.tsx`
 *   (the one-and-only listing creation entry point)
 * mode="offer"   — used by `app/crm/contacts/[contactId]/offers/new` and the
 *   CRM contact action menu. Going forward this is also the canonical
 *   buyer-detail offer creation flow, replacing OfferInitiationFlow +
 *   OfferFormWizard once those are retired.
 *
 * THE SEQUENCE (wave 142, lane 142B; owner: "formwizard steps should be correct" — Purpose → Property →
 * Parties → Terms → Recommended Forms → Complete → Review → E-sign/Deliver) is lib/forms/form-wizard-sequence.ts
 * FORM_WIZARD_SEQUENCE; this component renders from it (step numbers are never spelled here). Every step
 * component below SURVIVES under the owner's order — EXTENDED, not rewritten:
 *   purpose           — "Are we preparing listing forms or an offer?" (StepPurpose, new)
 *   property          — Step1Context (property address, MLS #, listing details)
 *   parties           — Step4Signers (the CRM contact pick, roles, emails)
 *   terms             — StepTerms (new): the coach's conversational intake per purpose; the offer's answers
 *                       become the offer record's real terms (offerTermsToCreateOfferFields)
 *   recommended_forms — Step2Forms, led by RecommendedFormsPanel (new): the state's verified package
 *                       joined to the ACTUAL library + legal-forms provider forms; nothing invented
 *   complete          — Step3Fill (verified-data prefill, AI-assisted completion with human review, manual
 *                       edit, legal-description gate)
 *   review            — StepReview (new): the packet, the parties, the terms, what is incomplete
 *   esign             — Step5ESign (where they sign, the tenant's e-sign provider, send / provider window)
 *   monitor           — the send's outcome
 * CDA is NOT a step (owner). The draft autosaves to the forms kernel (saveFormDraftAction) and resumes.
 *
 * Strategic AI features (price advisor, escalation, buyer letter,
 * contingency reco) will be added as optional steps inside mode="offer"
 * in a follow-up commit, retiring OfferInitiationFlow.
 *
 * Inbound offer upload (PDF ingestion from cooperating agents) is a
 * SEPARATE flow — not part of FormWizard. Counter-offers use
 * parent_offer_id in offer detail, not a wizard.
 */

import { useState, useCallback, useEffect } from "react"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, ChevronLeft, ChevronRight, Check, Building2, Users, User, AlertCircle, ExternalLink, Sparkles, ShieldCheck, Upload, UserCircle2 } from "lucide-react"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Contact } from "@/lib/domain/types"
import { createClient } from "@/lib/supabase/client"
// THE E-SIGN WINDOW'S PLACEMENT (lane 89A): the saved forms' signature/initial/date fields, each
// assigned to a party, become the provider-shaped tags the send carries (pure adapters).
import { anchorsForProvider, type EsignProvider } from "@/lib/forms/esign-anchor-adapters"
import type { EsignAnchor, SignerRole } from "@/lib/forms/esign-anchors"
import { getContacts } from "@/app/actions/contacts"
// SHORT-LIVED PREVIEW LINKS ONLY (wave 145, lane 145Z — lane 145A Outside-lane 3, ruling 23): the wizard's links are
// VIEWS of a brokerage-forms object (the storage path is the form ref; the server re-mints at send), so they take the
// forms bucket's preview TTL — never the 10-year persisted-document TTL (DOC_URL_TTL_SECONDS) they used to mint. One
// bucket spelling too (§6): FORM_PACKET_BUCKET. Both from lib/forms/tenant-form-packets.ts (not server-only).
import { FORM_PACKET_PREVIEW_TTL_SECONDS as FORM_URL_TTL_SECONDS, FORM_PACKET_BUCKET } from "@/lib/forms/tenant-form-packets"
import { createOffer } from "@/app/actions/buyer-offers"
import { createListingWithSellerContact, resolveListingIdByMlsAction, sendListingAgreementForSignatureAction } from "@/app/actions/listings-kernel"
import { CommissionDisclosureDialog } from "@/app/components/offer/commission-disclosure-dialog"; import { AddFormOrPacket } from "@/app/components/forms/add-form-or-packet"
import { getStateForms } from "@/lib/state-forms/registry"
import { matchStatePackage } from "@/lib/forms/state-package-match"
import { getCatalogEntry } from "@/lib/integrations/providers/catalog"
import { submitForSignature } from "@/app/actions/buyer-offer/submit-for-signature"
import { attestSpouseJoinderAction } from "@/app/actions/listings-kernel"
import { SPOUSE_JOINDER_FACTS, SPOUSAL_JOINDER_STATES } from "@/lib/compliance/signature-completeness"
import { prefillStorageFormAction } from "@/app/actions/buyer-offer/prefill-storage-form"
import { buildEsignAnchorPlanAction } from "@/app/actions/buyer-offer/esign-anchor-plan"
import { resolveOfferPropertyPrefillAction } from "@/app/actions/buyer-offer/prefill-offer"
import Link from "next/link"
import { PROPERTY_TYPE_OPTIONS } from "@/lib/constants"
// THE SPINE (wave 142, lane 142B): the owner's sequence, the coach's intake, the recommendation and the
// term → record mapping are PURE and proven without a browser (scripts/listing-offer-lifecycle-guard.ts).
import {
  FORM_WIZARD_OPENING_QUESTION, FORM_WIZARD_STEP_LABELS, FORM_WIZARD_PURPOSES, AI_COACH_RULES,
  stepNumber, stepKeyAt, intakeQuestionsFor, missingRequiredIntake, offerTermsToCreateOfferFields,
  offerFormSourceFor, recommendForms,
  type IntakeAnswers, type FormWizardPurpose, type FormWizardStepKey, type AvailableForm, type IntakeQuestion,
} from "@/lib/forms/form-wizard-sequence"
// AUTOSAVE / RESUME on the forms kernel's draft commands (lib/kernel/forms.ts saveFormDraft / loadFormDraft —
// built, and until now called by nothing in the wizard).
import { saveFormDraftAction, loadFormDraftAction } from "@/app/actions/forms-kernel"

type LegalFormsProvider = "dotloop" | "docusign" | "skyslope" | "authentisign" | "brokermint" | "formsimplicity"

/** The connected transaction provider's own window (lane 88C). `embedMode` comes from the
 *  catalog's evidence-backed frameability: "iframe" only where the vendor documents framing
 *  (SkySlope Forms); everything else opens as a POPUP beside the platform — an iframe of a
 *  vendor that forbids framing renders blank, which is what the old dotloop "?embed=1" did. */
interface ProviderWindow { provider: LegalFormsProvider; embedUrl: string | null; embedMode: "iframe" | "popup"; label: string }

/** The in-window e-sign step (lane 88C): DocuSign's embedded sender view (iframe) or the
 *  Google Drive eSignature window (popup — Google has no API and does not frame). */
interface EsignHandoff { mode: "iframe" | "popup"; urls: Array<{ label: string; url: string }>; instructions: string }

/** Open a provider window as a sized popup beside the platform (falls back to a tab). */
function openProviderPopup(url: string) {
  const w = Math.min(1200, window.screen.availWidth - 80)
  const h = Math.min(900, window.screen.availHeight - 80)
  const win = window.open(url, "provider_popup", `popup=yes,width=${w},height=${h},left=40,top=40`)
  if (win) { try { win.opener = null } catch { /* cross-origin — already detached */ } }
  else window.open(url, "_blank", "noopener")
}

/**
 * Who SHARED a "My Forms" entry with this agent — their brokerage, their own team, or themselves (wave 144, owner ruling 3: form
 * packets are the brokerage's and the team's, never the platform's). TOMBSTONE: the `platform` scope (wave 143, a packet the
 * platform handed every subscriber directly) is gone — a VIPAgents catalog packet reaches an agent only after the brokerage adds
 * it to its own library, and then it is a `brokerage` or `team` entry whose `origin` says where it came from. Survivor:
 * lib/forms/tenant-form-packets.ts listFormPacketsForActor via app/api/form-wizard/form-packets/route.ts.
 */
type LibraryScope = "brokerage" | "team" | "agent"
/** Where a shared entry came from: the brokerage's / team's own upload, the VIPAgents catalog (added by the brokerage), or a loose file. */
type LibraryOrigin = "library" | "platform_catalogue" | "file"
type LibraryEntry = { name: string; url: string; scope: LibraryScope; path: string; origin?: LibraryOrigin }

interface FormRef {
  source: "my_forms" | "legal_forms_provider"
  formRef: string
  name: string
  scope?: LibraryScope
  /** When source === "legal_forms_provider", the provider id of the source. */
  providerName?: LegalFormsProvider
  /** When source === "legal_forms_provider", optional issuer / category for display. */
  issuer?:    string
  category?:  string
  stateCode?: string
}

interface ProviderFormItem {
  formId:     string
  name:       string
  issuer?:    string
  stateCode?: string
  category?:  string
  version?:   string
  previewUrl?: string
}

interface Signer {
  name: string
  email: string
  phone?: string
  role: "buyer" | "seller" | "agent" | "co_buyer" | "listing_agent" | "spouse"
}

interface WizardState {
  // Step 1 — Context
  propertyAddress: string
  propertyCity: string
  propertyState: string
  propertyZip: string
  /**
   * A REAL listings.id (uuid). In offer mode it is resolved from the MLS number
   * the agent typed; in listing mode it is the draft this wizard just created.
   * It used to be bound directly to the "MLS #" text input, which meant an agent
   * who filled that field in sent "MLS-12345" into the uuid FK `offers.listing_id`.
   */
  listingId?: string
  /** The free-text MLS number the agent typed — NOT a uuid, never an FK. */
  mlsNumber?: string
  listPrice?: number
  sellerName?: string
  propertyType?: string
  // Terms — the coach's intake answers (lib/forms/form-wizard-sequence.ts), keyed by question.
  terms?: IntakeAnswers
  // Recommended Forms — Form Selection
  selectedForms: FormRef[]
  // Step 3 — Fill Forms (provider forms filled via iframe; "my forms" tracked manually)
  filledFormRefs: string[]
  // Step 3 — in-app filled storage PDFs (filled path + preview URL), keyed by formRef
  filledForms?: Record<string, { filledPath?: string; previewUrl?: string }>
  // Step 3 — the values the agent TYPED into each form's field panel, keyed by formRef then
  // AcroForm field name (lane 88C). Re-applied server-side into the PDF on every edit.
  fieldValues?: Record<string, Record<string, string>>
  // Step 4 — Signers
  signers: Signer[]
  // Step 5 — WHERE THEY SIGN (lane 89A): the agent's party assignment for fields the plan could not
  // place on its own (keyed by formRef, then AcroForm field name), and the provider-shaped tags the
  // send carries (rebuilt whenever the plan or an assignment changes).
  anchorRoles?: Record<string, Record<string, SignerRole>>
  esignTags?: ReturnType<typeof anchorsForProvider>
  // Step 3 — THE PROVIDER-WINDOW PATH (lane 89A): what the transaction provider's window reported
  // (SkySlope Forms posts its file / envelope ids to the host page) so the deal can record the send
  // that happened inside the provider. Null until the provider window says something.
  providerWindow?: { provider: LegalFormsProvider; fileId?: string | null; envelopeId?: string | null; status?: string | null } | null
  // Step 5/6
  offerId?: string
  esignProvider?: string | null
  legalFormsProvider?: LegalFormsProvider | null
  legalFormsProviderEmbedUrl?: string | null
}

export interface FormWizardProps {
  mode: "offer" | "listing"
  contact?: Contact
  brokerageId: string
  agentUserId: string
  teamId?: string | null
  agentName?: string
  agentEmail?: string
  open: boolean
  onClose: () => void
  /**
   * Optional — when present, FormWizard preloads a packet that the workflow
   * intake pipeline already staged (status='needs_agent_input') and surfaces
   * a "review prefilled fields" banner. Agent edits flow through the field
   * audit trail; the wizard's "Approve Packet" action flips status to
   * draft_ready so a downstream send_for_esign workflow step can dispatch.
   *
   * When omitted, the wizard works exactly as before (manual creation).
   */
  documentId?: string
}

interface StagedPacket {
  documentId: string
  packetType: "offer" | "listing"
  state: string | null
  filledFieldsCount: number
  agentMustComplete: string[]
  highConfidenceCount: number
  mediumConfidenceCount: number
  lowConfidenceCount: number
  findings: Array<{
    severity: "info" | "warning" | "blocker"
    title: string
    detail: string
    recommendation?: string
  }>
  prefilled: Record<string, unknown>      // contact + property + agent prefills the agent should verify
}

/** The owner's sequence, one list for both purposes (the labels are the spine's — never restated here). */
function stepLabels(_mode: "offer" | "listing"): readonly string[] {
  return FORM_WIZARD_STEP_LABELS
}

/** The draft the wizard autosaves (never a signed URL, never a filled path — those are re-derived). */
type WizardDraft = Pick<WizardState, "propertyAddress" | "propertyCity" | "propertyState" | "propertyZip" | "mlsNumber" | "listPrice" | "sellerName" | "propertyType" | "terms" | "selectedForms" | "signers" | "fieldValues" | "anchorRoles"> & { purpose: FormWizardPurpose; step: number; done?: boolean }

export function FormWizard({ mode: initialMode, contact, brokerageId, agentUserId, teamId, agentName, agentEmail, open, onClose, documentId }: FormWizardProps) {
  // THE PURPOSE is the agent's answer to the opening question (StepPurpose), seeded by the door that opened
  // the wizard; every `mode` read below follows it, so the step components are unchanged.
  const [purpose, setPurpose] = useState<FormWizardPurpose>(initialMode)
  const mode = purpose
  const [step, setStep] = useState(1)
  const stepKey: FormWizardStepKey = stepKeyAt(step)
  // Resume: the saved draft's timestamp when one was applied on open.
  const [resumedFrom, setResumedFrom] = useState<string | null>(null)
  const [draftChecked, setDraftChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [spouseAsk, setSpouseAsk] = useState<string | null>(null)
  const [myForms, setMyForms] = useState<LibraryEntry[]>([])
  const [formsLoaded, setFormsLoaded] = useState(false)
  const [providerInfo, setProviderInfo] = useState<ProviderWindow | null | "loading">("loading")
  // How the e-sign step runs (lane 88C): "google_drive_handoff" (the default — popup),
  // "embedded_send" (DocuSign sender view in an iframe) or "api_send" (the provider emails).
  const [esignMode, setEsignMode] = useState<string | null>(null)
  // Whose e-sign carries the send (lane 89A): "user" / "team" / "brokerage" (the tenant's own
  // selection or connection), "platform" (the platform's DocuSign account behind the default).
  const [esignScope, setEsignScope] = useState<string | null>(null)
  const [esignIsDefault, setEsignIsDefault] = useState<boolean>(false)
  const [esignSetupError, setEsignSetupError] = useState<string | null>(null)
  // The in-window send step returned by the dispatch (iframe or popup), shown on step 6.
  const [handoff, setHandoff] = useState<EsignHandoff | null>(null)
  const [sendNotice, setSendNotice] = useState<string | null>(null)
  // The named refusal from the send (e.g. the NAR-2024 commission disclosure gate) — the
  // wizard offers the step that clears it instead of a dead end.
  const [blocker, setBlocker] = useState<string | null>(null)
  // Provider form library — fetched lazily when Step 2 mounts. null = not loaded
  // yet, [] = loaded but empty.
  const [providerForms, setProviderForms] = useState<ProviderFormItem[] | null>(null)
  const [providerFormsLoading, setProviderFormsLoading] = useState(false)
  const [providerFormsError, setProviderFormsError] = useState<string | null>(null); const [providerPage, setProviderPage] = useState<ProviderDirectoryPage | null>(null) // wave 156 (156C): the WHOLE authorized library, chunk by chunk
  const [esignProvider, setEsignProvider] = useState<string | null>(null)
  // ── Packet preload (optional) — only active when documentId prop is set ──
  const [stagedPacket, setStagedPacket] = useState<StagedPacket | null>(null)
  const [packetLoading, setPacketLoading] = useState(false)
  const [editedFields, setEditedFields] = useState<Map<string, { newValue: unknown; reason?: string }>>(new Map())
  const [approving, setApproving] = useState(false)
  // ── Field-level AI-fill audit (document_field_audit) ────────────────────────
  // The banner's confidence COUNTS come from the `filledPacket.audit` blob inside
  // documents.content. The LEDGER — one row per field, with the AI value, its
  // source intake field, its confidence, and whether a licensed agent overrode it
  // — is the E&O record, and until now nothing read it back (recordAIFill and
  // recordAgentOverride both wrote; getDocumentAudit had no caller anywhere).
  // Loaded through the gated reader, which proves the document is in the caller's
  // brokerage before touching the service client.
  const [fieldAudit, setFieldAudit] = useState<
    { fieldName: string; aiValue: unknown; aiSource: string | null; aiConfidence: string | null; agentOverrode: boolean; overrideReason: string | null }[] | null
  >(null)
  const [fieldAuditError, setFieldAuditError] = useState<string | null>(null)

  const [state, setState] = useState<WizardState>(() => ({
    propertyAddress: "",
    propertyCity: "",
    propertyState: "",
    propertyZip: "",
    selectedForms: [],
    filledFormRefs: [],
    signers: buildInitialSigners(mode, contact, agentName, agentEmail),
    legalFormsProvider: null,
    legalFormsProviderEmbedUrl: null,
  }))

  const update = useCallback(<K extends keyof WizardState>(key: K, value: WizardState[K]) => {
    setState(prev => ({ ...prev, [key]: value }))
  }, [])

  // Switching the purpose re-seeds the parties for that purpose and clears the terms (they are per purpose).
  const choosePurpose = useCallback((next: FormWizardPurpose) => {
    if (next === purpose) return
    setPurpose(next)
    setState(prev => ({ ...prev, signers: buildInitialSigners(next, contact, agentName, agentEmail), terms: {}, selectedForms: [], filledFormRefs: [] }))
  }, [purpose, contact, agentName, agentEmail])

  // ── AUTOSAVE / RESUME (wave 142) — the forms kernel's draft, keyed by purpose + the person it is for ──
  const draftFormName = `form-wizard:${purpose}`
  const draftContextId = contact?.id ?? agentUserId
  useEffect(() => {
    if (!open || documentId || draftChecked) return
    setDraftChecked(true)
    ;(async () => {
      try {
        const res = await loadFormDraftAction({ form_name: `form-wizard:${initialMode}`, context_id: draftContextId })
        const draft = res.success ? (res.data?.draft ?? null) : null
        const saved = (draft?.field_values ?? null) as WizardDraft | null
        if (!saved || saved.done || !draft) return
        // Only onto a PRISTINE wizard — the agent's typing always wins over a saved draft.
        setState(prev => {
          if (prev.propertyAddress || prev.offerId || prev.listingId) return prev
          return {
            ...prev,
            propertyAddress: saved.propertyAddress ?? "", propertyCity: saved.propertyCity ?? "", propertyState: saved.propertyState ?? "", propertyZip: saved.propertyZip ?? "",
            mlsNumber: saved.mlsNumber, listPrice: saved.listPrice, sellerName: saved.sellerName, propertyType: saved.propertyType,
            terms: saved.terms ?? {}, selectedForms: saved.selectedForms ?? [], signers: saved.signers?.length ? saved.signers : prev.signers,
            fieldValues: saved.fieldValues, anchorRoles: saved.anchorRoles,
          }
        })
        if (saved.purpose === "listing" || saved.purpose === "offer") setPurpose(saved.purpose)
        setResumedFrom(draft.updated_at)
      } catch { /* a draft that cannot be read is simply not resumed — the wizard starts clean */ }
    })()
  }, [open, documentId, draftChecked, draftContextId, initialMode])

  useEffect(() => {
    if (!open || documentId) return
    if (!state.propertyAddress && !state.terms && state.selectedForms.length === 0) return
    const done = stepKey === "monitor"
    const payload: WizardDraft = {
      purpose, step, done,
      propertyAddress: state.propertyAddress, propertyCity: state.propertyCity, propertyState: state.propertyState, propertyZip: state.propertyZip,
      mlsNumber: state.mlsNumber, listPrice: state.listPrice, sellerName: state.sellerName, propertyType: state.propertyType,
      terms: state.terms, selectedForms: state.selectedForms, signers: state.signers, fieldValues: state.fieldValues, anchorRoles: state.anchorRoles,
    }
    const t = setTimeout(() => {
      saveFormDraftAction({ form_name: draftFormName, context_type: purpose, context_id: draftContextId, field_values: payload as unknown as Record<string, unknown> })
        .then(r => { if (!r.success) console.warn("[FormWizard] draft not saved:", r.error) })
        .catch(e => console.warn("[FormWizard] draft not saved:", e))
    }, 1500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentId, purpose, step, state.propertyAddress, state.propertyCity, state.propertyState, state.propertyZip, state.mlsNumber, state.listPrice, state.propertyType, state.terms, state.selectedForms, state.signers, state.fieldValues, state.anchorRoles])

  // ── Packet preload — runs once when wizard opens with a documentId ──────
  // Pulls the staged packet from documents.metadata + filledPacket content,
  // prefills the wizard state with property/contact info, and surfaces the
  // proactive findings + addenda + agent-must-complete list as a banner.
  // PURELY ADDITIVE — when documentId is omitted, this effect is a no-op.
  useEffect(() => {
    if (!open || !documentId || stagedPacket || packetLoading) return
    setPacketLoading(true)
    ;(async () => {
      try {
        const supabase = createClient()
        const { data: doc } = await supabase
          .from("documents")
          .select("id, document_type, status, state_code, content, metadata")
          .eq("id", documentId)
          .maybeSingle()
        if (!doc) {
          setPacketLoading(false)
          return
        }

        // Extract filledPacket from content (JSON-stringified payload from intake)
        let filledPacket: { agentMustComplete?: string[]; audit?: { high_confidence_count?: number; medium_confidence_count?: number; low_confidence_count?: number } } = {}
        let prefilled: Record<string, unknown> = {}
        try {
          const parsed = JSON.parse(doc.content ?? "{}")
          filledPacket = parsed?.filledPacket ?? {}
          prefilled    = parsed?.intake ?? {}
        } catch { /* content may not be JSON for older docs */ }

        const meta = (doc.metadata as { findings?: StagedPacket["findings"]; agent_must_complete?: string[]; prefilled?: Record<string, unknown> }) ?? {}

        setStagedPacket({
          documentId: doc.id,
          packetType: (doc.document_type === "listing_agreement" ? "listing" : "offer"),
          state: doc.state_code ?? null,
          filledFieldsCount:    (filledPacket.audit?.high_confidence_count ?? 0)
                              + (filledPacket.audit?.medium_confidence_count ?? 0)
                              + (filledPacket.audit?.low_confidence_count ?? 0),
          agentMustComplete:    meta.agent_must_complete ?? filledPacket.agentMustComplete ?? [],
          highConfidenceCount:  filledPacket.audit?.high_confidence_count ?? 0,
          mediumConfidenceCount: filledPacket.audit?.medium_confidence_count ?? 0,
          lowConfidenceCount:   filledPacket.audit?.low_confidence_count ?? 0,
          findings:             meta.findings ?? [],
          prefilled:            meta.prefilled ?? prefilled,
        })

        // Prefill wizard state from intake — but only fields that are still empty.
        // Existing user input wins over packet prefill.
        const intakeAddress = (prefilled.propertyAddress as { value?: string })?.value
        const intakeCity    = (prefilled.propertyCity as { value?: string })?.value
        const intakeState   = (prefilled.propertyState as { value?: string })?.value ?? doc.state_code ?? undefined
        const intakeZip     = (prefilled.propertyZip as { value?: string })?.value
        setState(prev => ({
          ...prev,
          propertyAddress: prev.propertyAddress || intakeAddress || "",
          propertyCity:    prev.propertyCity    || intakeCity    || "",
          propertyState:   prev.propertyState   || intakeState   || "",
          propertyZip:     prev.propertyZip     || intakeZip     || "",
        }))
      } finally {
        setPacketLoading(false)
      }
    })()
  }, [open, documentId, stagedPacket, packetLoading])

  // ── Field-level audit load — runs once per staged packet ────────────────────
  const loadFieldAudit = useCallback(async () => {
    if (!documentId) return
    const { getDocumentFieldAuditAction } = await import("@/app/actions/document-field-audit")
    const res = await getDocumentFieldAuditAction(documentId)
    if (!res.ok) {
      // Reported, not swallowed. "The ledger refused this read" and "this packet
      // has no AI-filled fields" mean different things to an E&O reviewer.
      setFieldAuditError(res.error)
      setFieldAudit([])
      return
    }
    setFieldAuditError(null)
    setFieldAudit(res.audit.entries.map(e => ({
      fieldName:      e.fieldName,
      aiValue:        e.aiValue,
      aiSource:       e.aiSource ?? null,
      aiConfidence:   e.aiConfidence ?? null,
      agentOverrode:  !!e.agentOverrode,
      overrideReason: e.overrideReason ?? null,
    })))
  }, [documentId])

  useEffect(() => {
    if (!open || !documentId || fieldAudit !== null) return
    void loadFieldAudit()
  }, [open, documentId, fieldAudit, loadFieldAudit])

  // Track an agent override on a packet field (best-effort persistence)
  const recordOverride = useCallback((fieldName: string, newValue: unknown, reason?: string) => {
    setEditedFields(prev => {
      const next = new Map(prev)
      next.set(fieldName, { newValue, reason })
      return next
    })
  }, [])

  // Approve the packet → flip status to draft_ready (and persist edits)
  const approvePacket = useCallback(async () => {
    if (!documentId) return
    setApproving(true)
    try {
      const overrides = Array.from(editedFields.entries()).map(([fieldName, { newValue, reason }]) => ({
        fieldName, newValue, reason,
      }))
      const res = await fetch("/api/workflow/intake/approve-packet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId, overrides }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        setError((err as { error?: string }).error ?? "Could not approve packet")
        return
      }
      // Surface as a jump to the e-sign step so the agent can send for eSign next
      setStep(stepNumber("esign"))
    } finally {
      setApproving(false)
    }
  }, [documentId, editedFields])

  // Load forms + provider info when step 2 is reached
  const loadStep2 = useCallback(async () => {
    if (formsLoaded) return
    setFormsLoaded(true)

    const supabase = createClient()

    // "My Forms" (wave 144, owner ruling 3). The AGENT's own folder is listed here, on the browser session (the bucket policy
    // admits only the caller's own agents/{id}/ prefix). What the BROKERAGE and the agent's own TEAM share comes from the
    // session-gated route below, which resolves the agent's ACTUAL membership — never a prop, never another team's or tenant's.
    const paths: { prefix: string; scope: "agent" }[] = [
      { prefix: `agents/${agentUserId}/`, scope: "agent" },
      // The Upload tab writes to agents/{id}/uploads/ — list is NOT recursive, so without
      // this prefix an uploaded form vanished from "My Forms" the next time the wizard opened.
      { prefix: `agents/${agentUserId}/uploads/`, scope: "agent" },
    ]

    const collected: typeof myForms = []
    await Promise.all(
      paths.map(async ({ prefix, scope }) => {
        const { data } = await supabase.storage.from(FORM_PACKET_BUCKET).list(prefix, { limit: 50 })
        if (data) {
          for (const f of data) {
            if (f.name.endsWith(".pdf") || f.name.endsWith(".docx")) {
              // brokerage-forms is a DOCUMENT-CLASS bucket: it holds broker
              // transaction paperwork AND (under filled/) the FILLED copies that
              // carry a buyer's name, price and terms. getPublicUrl minted a
              // permanent unauthenticated link to each one. Signed, and skipped
              // when it cannot be signed — never downgraded to public.
              const objectPath = `${prefix}${f.name}`
              const { data: signed, error: signErr } = await supabase.storage
                .from(FORM_PACKET_BUCKET)
                .createSignedUrl(objectPath, FORM_URL_TTL_SECONDS)
              if (signErr || !signed?.signedUrl) continue
              collected.push({ name: f.name, url: signed.signedUrl, scope, path: objectPath })
            }
          }
        }
      })
    )
    // THE BROKERAGE'S AND THE TEAM'S PACKETS — their own library (lib/forms/tenant-form-packets.ts), for THIS deal's state and
    // purpose, each with the path the same fill action takes (lib/forms/form-path-scope.ts admits a registered packet only while
    // its library row is active, in license and shared with this agent). A catalog packet the brokerage added carries
    // origin "platform_catalogue". A refusal is shown as the absence of the shared group, never as an error that blocks the
    // agent's own forms.
    try {
      const qs = new URLSearchParams({ purpose: purpose })
      if (state.propertyState) qs.set("state", state.propertyState)
      const res = await fetch(`/api/form-wizard/form-packets?${qs.toString()}`)
      if (res.ok) {
        const body = await res.json() as { packets?: Array<{ name: string; url: string; path: string; scope: "brokerage" | "team"; origin?: LibraryOrigin }> }
        for (const p of body.packets ?? []) collected.push({ name: p.name, url: p.url, scope: p.scope === "team" ? "team" : "brokerage", path: p.path, origin: p.origin })
      }
    } catch { /* the shared group is an addition; the agent's own library already loaded */ }
    setMyForms(collected)

    // Load provider info via API. The route reads the tenant from the SESSION (lane 88C) —
    // it no longer takes ids on the query string.
    try {
      const res = await fetch(`/api/form-wizard/resolve-provider`)
      if (res.ok) {
        const data = await res.json()
        setProviderInfo(data.provider
          ? { provider: data.provider, embedUrl: data.embedUrl ?? null, embedMode: data.embedMode === "iframe" ? "iframe" : "popup", label: data.providerLabel ?? data.provider }
          : null)
        setEsignProvider(data.esignProvider ?? null)
        setEsignMode(data.esignMode ?? null)
        setEsignScope(data.esignScope ?? null)
        setEsignIsDefault(data.esignIsDefault === true)
        setEsignSetupError(data.esignError ?? null)
        setState(prev => ({ ...prev, legalFormsProvider: data.provider ?? null, legalFormsProviderEmbedUrl: data.embedUrl ?? null }))
      } else {
        const err = await res.json().catch(() => ({}))
        setProviderInfo(null)
        setEsignSetupError((err as { error?: string }).error ?? "Could not load your provider settings.")
      }
    } catch (e) {
      setProviderInfo(null)
      setEsignSetupError(e instanceof Error ? e.message : "Could not load your provider settings.")
    }
  }, [brokerageId, teamId, agentUserId, formsLoaded, purpose, state.propertyState])

  const goToStep = useCallback(async (next: number) => {
    setError(null)
    // The libraries + provider settings load on the way into Recommended Forms; leaving Complete marks the
    // packet filled for Review. Keys, never numbers (the sequence is the spine's).
    if (next === stepNumber("recommended_forms") && step < next) await loadStep2()
    if (next === stepNumber("review") && step === stepNumber("complete")) {
      setState(prev => ({ ...prev, filledFormRefs: prev.selectedForms.map(f => f.formRef) }))
    }
    setStep(next)
  }, [step, loadStep2])

  const handleSubmitOffer = useCallback(async () => {
    if (!contact) { setError("No contact selected"); return }
    setBusy(true)
    setError(null)
    setSendNotice(null)
    try {
      // A retry after a refused send re-uses the offer the first attempt created — the
      // button used to mint a second offer row on every click.
      let offerId = state.offerId ?? null
      if (!offerId) {
      // offers.listing_id is a uuid FK. Translate the MLS number the agent typed
      // into one of this brokerage's listing ids; no match is normal (the offer is
      // on someone else's listing) and must not block the offer.
      let resolvedListingId = state.listingId ?? null
      if (!resolvedListingId && state.mlsNumber?.trim()) {
        const lookup = await resolveListingIdByMlsAction(state.mlsNumber)
        resolvedListingId = lookup.listingId
      }

      // THE TERMS ARE THE AGENT'S ANSWERS (wave 142): the Terms step's intake becomes the offer record's
      // real terms — this call used to send `offer_price: 0, earnest_money: 0, financing_type: "conventional"`
      // and 21/10/21-day placeholders. `form_source` is spelled in the column's CHECK vocabulary
      // (offerFormSourceFor): the old "my_forms,transaction_provider" join was a value offers.form_source
      // refuses, so the whole insert was refused.
      const result = await createOffer(contact.id, brokerageId, agentUserId, {
        property_address: state.propertyAddress,
        property_city: state.propertyCity,
        property_state: state.propertyState,
        property_zip: state.propertyZip,
        listing_id: resolvedListingId,
        ...offerTermsToCreateOfferFields(state.terms ?? {}),
        form_source: offerFormSourceFor(state.selectedForms.map(f => ({ source: f.source, providerName: f.providerName ?? null }))),
        form_provider_ref: state.selectedForms.map(f => f.formRef).join(","),
        // esign_provider is stamped by the SEND (submitForSignature → dispatch core) with the
        // method that actually carried the packet — not guessed here before anything is sent.
      })
      if (!result.success || !result.offerId) { setError(result.error ?? "Failed to create offer"); return }
      offerId = result.offerId
      setState(prev => ({ ...prev, offerId: result.offerId, esignProvider: esignProvider }))
      }

      // THE ROLE TRAVELS. This used to collapse `listing_agent` and `seller`
      // into a flat "agent" here, at the caller, because the action's parameter
      // type admitted only buyer/co_buyer/agent. Step 4 of this very wizard
      // renders a "Listing Agent" row and collects their name and email — and
      // that address was thrown away one line before it left the browser.
      //
      // On an OUTSIDE listing that address is the only key the deal's return
      // mail will ever have: `offers.listing_id` is null, there is no `listings`
      // row, and the inbound address match cannot fire. Flattened to "agent" it
      // is also indistinguishable from OUR OWN buyer's agent, so it cannot be
      // recovered downstream by guessing.
      //
      // The action now takes the real role and narrows it itself for the e-sign
      // provider (which understands parties, not our deal roles) while keeping
      // the counterparty for the reply watch.
      //
      // THE RESULT IS READ (lane 88C). This call's return was discarded, so every refusal —
      // the NAR commission-disclosure gate, a license block, a provider rejection, no e-sign
      // method connected — still advanced to step 6 and said "Offer submitted". The filled
      // packet also never travelled: nothing here named a document, so the provider got an
      // empty envelope. Now the filled forms go with it and a refusal stays on this step.
      // THE PROVIDER-WINDOW PATH (lane 89A): only provider-library forms were selected, so they
      // were filled and sent inside the transaction provider's window (step 3) — the deal records
      // that send instead of dispatching an empty packet (DocuSign refuses an empty envelope, and
      // Dotloop used to send a loop with nothing in it).
      const providerWindow = providerWindowSend(state)
      const sent = await submitForSignature({
        offerId,
        userId: agentUserId,
        signers: state.signers
          .filter(s => s.email)
          .map(s => ({ name: s.name, email: s.email, role: s.role })),
        documents: packetDocuments(state),
        // WHERE THEY SIGN travels with the packet (lane 89A): the e-sign window's placement.
        tags: state.esignTags,
        providerWindow: providerWindow ?? undefined,
        embeddedSend: esignMode === "embedded_send",
        returnUrl: typeof window !== "undefined" ? `${window.location.origin}/crm/contacts/${contact.id}/offers/${offerId}` : undefined,
      })
      if (!sent.success) {
        setError(sent.error ?? "The offer was saved but could not be sent for signature.")
        setBlocker(("blockerType" in sent ? sent.blockerType : null) ?? null)
        return
      }
      setBlocker(null)
      setHandoff(("handoff" in sent ? sent.handoff : null) ?? null)
      setSendNotice(("message" in sent ? sent.message : null) ?? null)
      if ("handoff" in sent && sent.handoff?.mode === "popup" && sent.handoff.urls[0]) openProviderPopup(sent.handoff.urls[0].url)
      setStep(stepNumber("monitor"))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error")
    } finally {
      setBusy(false)
    }
  }, [contact, brokerageId, agentUserId, state, esignMode, esignProvider])

  /**
   * THE LISTING LANE.
   *
   * Both submit controls used to read `mode === "offer" ? handleSubmitOffer :
   * handleSubmitOffer` — the same handler on both branches — so "New Listing"
   * created an OFFER row against the seller: offer_price 0, buyer contingency
   * defaults, and no listing anywhere.
   *
   * What it creates now is a DRAFT. The owner's rule: a listing is taken on only
   * once the listing agreement is SIGNED and the compliance check has reviewed all
   * required documents, initials and signatures. So this parks the draft the
   * agreement hangs off, and the promotion to a real (coming_soon /
   * LISTING_AGREEMENT_SIGNED) listing happens in exactly one place — the
   * compliance-listing-auto-create chain, once documents.ts has verified the
   * agent's AND the seller's signatures and initials and auditListingDocuments
   * reports no blocking gaps.
   */
  const handleSubmitListing = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      // The seller is whoever this listing is FOR. Contact-scoped entry
      // (/crm/contacts/[id]/listings/new) passes the seller contact directly; the
      // dashboard entry has no contact, so fall back to the seller signer the agent
      // named in step 4. If neither names a seller we stop — a listing with an
      // invented seller is worse than one the agent has to finish naming.
      const sellerSigner = state.signers.find(s => s.role === "seller" && (s.name.trim() || s.email.trim()))
      const sellerName = contact
        ? `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim()
        : (sellerSigner?.name ?? "").trim()
      if (!sellerName) {
        setError("Add the seller in the Signers step before creating the listing.")
        return
      }
      const [firstName, ...restName] = sellerName.split(/\s+/)

      // A retry after a refused send re-uses the draft the first attempt created.
      let listingId = state.listingId ?? null
      if (!listingId) {
      const result = await createListingWithSellerContact({
        sellerFirstName: firstName,
        sellerLastName:  restName.join(" "),
        sellerEmail:     contact?.email ?? sellerSigner?.email ?? undefined,
        sellerPhone:     contact?.phone ?? sellerSigner?.phone ?? undefined,
        address:         state.propertyAddress,
        city:            state.propertyCity,
        state:           state.propertyState,
        zip:             state.propertyZip,
        listPrice:       state.listPrice,
        propertyType:    state.propertyType,
        // The formRefs the agent selected, so the draft carries its packet.
        selectedFormIds: state.selectedForms.map(f => f.formRef),
      })

      if (!result.success || !result.listingId) {
        setError(result.error ?? "Failed to create listing")
        return
      }
      listingId = result.listingId
      setState(prev => ({ ...prev, listingId: result.listingId }))
      }

      // THE LISTING AGREEMENT GOES OUT FOR SIGNATURE (lane 88C). The listing lane used to
      // stop at the draft ("upload the signed agreement to the listing") — the agent had
      // to leave the platform to get it signed. The filled packet now goes to the seller
      // through the same dispatch core as the offer; the signed copy returns to this
      // listing through the provider webhooks / esign-doc-sync sweep (or, for Google
      // eSignature, the listing's upload door), where the compliance gate promotes it.
      const docs = packetDocuments(state)
      // THE PROVIDER-WINDOW PATH (lane 89A): the agreement was filled and sent inside the
      // transaction provider's window — record that on the listing instead of stopping.
      const providerWindow = providerWindowSend(state)
      if (docs.length === 0 && !providerWindow) {
        setSendNotice("Draft listing created. No filled form from your library was selected, so nothing was sent — add the listing agreement from My Forms (or send it from your legal-forms provider) to get it signed.")
        setStep(stepNumber("monitor"))
        return
      }
      const sent = await sendListingAgreementForSignatureAction({
        listingId: listingId as string,
        signers: state.signers.filter(s => s.email).map(s => ({ name: s.name, email: s.email, role: s.role })),
        documents: docs,
        tags: state.esignTags,
        providerWindow: providerWindow ?? undefined,
        embeddedSend: esignMode === "embedded_send",
        returnUrl: typeof window !== "undefined" ? `${window.location.origin}/dashboard/listings/${listingId}` : undefined,
      })
      if (!sent.success) {
        setError(`Draft listing created, but the listing agreement was not sent: ${sent.error ?? "unknown error"}`)
        return
      }
      setHandoff(sent.handoff ?? null)
      setSpouseAsk(sent.spouseAsk ?? null)
      setSendNotice(sent.recordWarning ?? (sent.dispatchStatus === "sent"
        ? `Listing agreement sent to the seller via ${sent.esignProvider}.`
        : `Listing agreement staged in ${sent.esignProvider} — send it from the window that just opened.`))
      if (sent.handoff?.mode === "popup" && sent.handoff.urls[0]) openProviderPopup(sent.handoff.urls[0].url)
      setStep(stepNumber("monitor"))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error")
    } finally {
      setBusy(false)
    }
  }, [contact, state, esignMode])

  const labels = stepLabels(mode)

  return (
    <Sheet open={open} onOpenChange={v => { if (!v) onClose() }}>
      <SheetContent side="right" className="w-full sm:max-w-3xl flex flex-col gap-0 p-0 overflow-hidden">
        <SheetHeader className="px-6 py-4 border-b">
          <SheetTitle>{mode === "offer" ? "Create Offer" : "New Listing"}</SheetTitle>
          <StepBar step={step} labels={labels} />
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {spouseAsk && stepKey === "monitor" && <p className="mb-2 text-sm">{spouseAsk}</p>}
          {(spouseAsk || error?.includes("The spouse of") || error?.includes("marital status")) && state.listingId && <SpouseJoinderAttest listingId={state.listingId} stateCode={state.propertyState} onDone={() => { setSpouseAsk(null); setError(null); setSendNotice("Recorded as the seller's stated fact, taken down by you. It is not a signature.") }} />}
          {/* NAR 2024: submitForSignature refuses until the buyer's commission disclosure is
              recorded, and a brand-new offer never has one — so the wizard's own send could
              never succeed. The existing disclosure dialog clears it in place; then Send again. */}
          {resumedFrom && stepKey !== "monitor" && (
            <p className="mb-4 text-xs text-muted-foreground">Resumed your saved draft from {new Date(resumedFrom).toLocaleString()}. Everything you enter keeps saving.</p>
          )}
          {stepKey === "esign" && mode === "offer" && blocker === "commission_disclosure_required" && state.offerId && (
            <div className="mb-4 rounded-lg border p-3 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Record the buyer&apos;s commission disclosure, then press Send for E-Sign again.</p>
              <CommissionDisclosureDialog
                offerId={state.offerId}
                onDone={(r) => {
                  if (r.ok) { setBlocker(null); setError(null); setSendNotice(r.message) }
                  else setError(r.message)
                }}
              />
            </div>
          )}
          {stepKey === "esign" && esignSetupError && (
            <Alert className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-xs">
                {esignSetupError}{" "}
                <a href="/dashboard/settings/integrations" className="underline">Open Integrations</a>
              </AlertDescription>
            </Alert>
          )}
          {stepKey === "esign" && sendNotice && !error && (
            <p className="mb-4 text-xs text-emerald-700">{sendNotice}</p>
          )}

          {/* AI-staged packet banner — only renders when documentId prop is set */}
          {stagedPacket && (
            <PacketBanner
              packet={stagedPacket}
              fieldAudit={fieldAudit}
              fieldAuditError={fieldAuditError}
            />
          )}

          {stepKey === "purpose" && <StepPurpose purpose={purpose} onChoose={choosePurpose} />}
          {stepKey === "property" && <Step1Context mode={mode} state={state} update={update} />}
          {stepKey === "parties" && <Step4Signers state={state} update={update} mode={mode} />}
          {stepKey === "terms" && <StepTerms mode={mode} state={state} update={update} />}
          {stepKey === "recommended_forms" && (
            <Step2Forms
              mode={mode}
              state={state}
              update={update}
              myForms={myForms}
              agentUserId={agentUserId}
              onUploaded={(f) => setMyForms(prev => [...prev, f])}
              providerInfo={providerInfo}
              providerForms={providerForms}
              providerFormsLoading={providerFormsLoading}
              providerFormsError={providerFormsError}
              providerPage={providerPage}
              onLoadProviderForms={async (more?: boolean) => {
                // WAVE 156 (156C): the provider library is WALKED — the first call loads the first chunk, "Load more" continues from
                // the provider's cursor until it is exhausted; the real total and the loaded count are shown. Never one silent page.
                if (providerFormsLoading) return
                if (!more && providerForms !== null) return
                if (more && !providerPage?.nextCursor) return
                if (!providerInfo || providerInfo === "loading") return
                setProviderFormsLoading(true)
                setProviderFormsError(null)
                try {
                  const params = new URLSearchParams()
                  if (state.propertyState) params.set("state", state.propertyState)
                  if (more && providerPage?.nextCursor) params.set("cursor", providerPage.nextCursor)
                  const res = await fetch(`/api/forms/provider-library?${params.toString()}`)
                  const json = await res.json()
                  if (!res.ok) {
                    setProviderFormsError(json?.refusal?.message ?? json?.error ?? "Could not load provider forms.")
                    setProviderPage(p => ({ ...(p ?? { total: null, nextCursor: null, completeness: "complete", adopted: {}, refusal: null, paging: null }), refusalHref: json?.refusal?.recoverHref ?? null }))
                    if (!more) setProviderForms([])
                  } else {
                    const got: ProviderFormItem[] = json.forms ?? []
                    setProviderForms(prev => {
                      const base = more ? (prev ?? []) : []
                      const seen = new Set(base.map(f => f.formId))
                      return [...base, ...got.filter(f => !seen.has(f.formId))]
                    })
                    const adopted: Record<string, string> = { ...(more ? providerPage?.adopted ?? {} : {}) }
                    for (const e of (json.entries ?? []) as Array<{ providerFormId: string | null; adoptedFromProvider: boolean; source: string }>) {
                      if (e.adoptedFromProvider && e.providerFormId) adopted[e.providerFormId] = e.source
                    }
                    setProviderPage({ total: json.total ?? null, nextCursor: json.nextCursor ?? null, completeness: json.completeness ?? "complete", adopted, refusal: json.refusal?.message ?? null, refusalHref: json.refusal?.recoverHref ?? null, paging: json.pagingEvidence ?? null })
                  }
                } catch (err: any) {
                  setProviderFormsError(err?.message ?? "Network error loading provider forms.")
                  if (!more) setProviderForms([])
                } finally {
                  setProviderFormsLoading(false)
                }
              }}
            />
          )}
          {stepKey === "complete" && <Step3Fill state={state} mode={mode} agentName={agentName} providerInfo={providerInfo} update={update} />}
          {stepKey === "review" && <StepReview mode={mode} state={state} esignProvider={esignProvider} providerInfo={providerInfo} />}
          {stepKey === "esign" && <Step5ESign state={state} mode={mode} esignProvider={esignProvider} esignMode={esignMode} esignScope={esignScope} esignIsDefault={esignIsDefault} update={update} busy={busy} onSubmit={mode === "offer" ? handleSubmitOffer : handleSubmitListing} />}
          {stepKey === "monitor" && mode === "listing" && state.listingId && (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Check className="h-10 w-10 text-emerald-600" />
              <h3 className="text-lg font-semibold">Draft listing created</h3>
              {sendNotice && <p className="text-sm font-medium max-w-md">{sendNotice}</p>}
              <p className="text-sm text-muted-foreground max-w-sm">
                This listing is a <span className="font-medium">draft</span> — it is not live, not
                searchable and not on the MLS. It becomes a real listing once the listing agreement
                is signed and the compliance check clears every required document, initial and
                signature. A signed copy returned by your e-sign provider files itself on the
                listing; a copy signed in Google eSignature is uploaded to the listing from your Drive.
              </p>
              {handoff && <HandoffPanel handoff={handoff} />}
              <Button asChild className="mt-2">
                <Link href={`/dashboard/listings/${state.listingId}`}>
                  Open Listing
                  <ExternalLink className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          )}
          {stepKey === "monitor" && mode === "offer" && state.offerId && (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Check className="h-10 w-10 text-emerald-600" />
              <h3 className="text-lg font-semibold">{handoff ? "Offer ready to send" : "Offer sent for signature"}</h3>
              {sendNotice && <p className="text-sm font-medium max-w-md">{sendNotice}</p>}
              <p className="text-sm text-muted-foreground max-w-sm">
                Your offer is recorded. Open the offer workspace to view details, history, and next steps.
              </p>
              {handoff && <HandoffPanel handoff={handoff} />}
              <Button asChild className="mt-2">
                <Link href={`/crm/contacts/${contact?.id ?? ""}/offers/${state.offerId}`}>
                  Open Offer Workspace
                  <ExternalLink className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          )}
        </div>

        <div className="border-t px-6 py-4 flex items-center justify-between">
          <Button variant="outline" onClick={() => step > 1 ? setStep(s => s - 1) : onClose()} disabled={busy}>
            <ChevronLeft className="h-4 w-4 mr-1" />
            {stepKey === "purpose" ? "Cancel" : "Back"}
          </Button>
          {step < stepNumber("esign") && stagedPacket && step >= 1 && (
            <Button
              variant="default"
              onClick={approvePacket}
              disabled={approving || busy}
              className="gap-1.5 mr-2 bg-emerald-600 hover:bg-emerald-700"
              title="Mark this AI-staged packet as agent-approved and ready for eSign"
            >
              {approving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Approve Packet
            </Button>
          )}
          {step < stepNumber("esign") && (
            <Button onClick={() => goToStep(step + 1)} disabled={busy || !canAdvance(stepKey, state, mode)}>
              {stepKey === "review" ? "Approve packet & continue" : stepKey === "recommended_forms" ? "Approve forms" : "Next"}
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          )}
          {stepKey === "esign" && (
            <Button onClick={mode === "offer" ? handleSubmitOffer : handleSubmitListing} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {/* The listing lane now creates the draft AND sends the filled agreement
                  (lane 88C); with no filled form selected it creates the draft only and
                  says so on step 6. A provider-window send (89A) is RECORDED, not dispatched. */}
              {providerWindowSend(state)
                ? (mode === "offer" ? "Record Provider Send" : "Create Draft & Record Provider Send")
                : esignMode === "embedded_send"
                  ? (mode === "offer" ? "Open E-Sign Window" : "Create Draft & Open E-Sign Window")
                  : (mode === "offer" ? "Send for E-Sign" : "Create Draft & Send Agreement")}
            </Button>
          )}
          {stepKey === "monitor" && (
            <Button onClick={onClose}>Done</Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── Step helpers ────────────────────────────────────────────────────────────

/**
 * `mode` WAS ACCEPTED HERE AND READ BY NOTHING until 2026-08-24, and step 4 is the
 * step where the two modes differ most: `buildInitialSigners` below seeds an OFFER
 * with buyer + agent + an EMPTY listing_agent row, and a LISTING with seller + agent.
 *
 * The old rule — "some signer has an email" — was satisfied by the AGENT's own email,
 * which the wizard fills in for them automatically. So a user could walk straight past
 * step 4 without ever entering the counterparty, and land on a button that says
 * "Send for E-Sign" for a document with nobody on the other side to sign it.
 *
 * The gate is now the COUNTERPARTY for the mode: a buyer on an offer, a seller on a
 * listing. The listing_agent row stays optional on purpose — on an offer it is often
 * unknown at draft time, and blocking on it would stop a legitimate draft.
 */
function canAdvance(step: FormWizardStepKey, state: WizardState, mode: "offer" | "listing"): boolean {
  if (step === "purpose") return true
  if (step === "property") return state.propertyAddress.trim().length > 0
  // The coach names what is missing (StepTerms); the required answers gate the packet, not the coach.
  if (step === "terms") return missingRequiredIntake(mode, state.terms ?? {}).length === 0
  if (step === "recommended_forms") return state.selectedForms.length > 0
  if (step === "complete" || step === "review") return true
  if (step === "parties") {
    const counterpartyRole = mode === "offer" ? "buyer" : "seller"
    const hasCounterparty = state.signers.some(
      (s) => s.role === counterpartyRole && s.email.trim().length > 0,
    )
    // Fall back to the old rule ONLY when the wizard seeded no counterparty row at
    // all (no contact was supplied) — otherwise an empty seeded row would lock a
    // flow that used to work.
    const hasCounterpartyRow = state.signers.some((s) => s.role === counterpartyRole)
    return hasCounterpartyRow ? hasCounterparty : state.signers.some((s) => s.email.trim().length > 0)
  }
  return true
}

/**
 * THE PACKET THAT GOES TO E-SIGN (lane 88C): every library form the agent selected, as the
 * FILLED copy when step 3 produced one (property + parties + the agent's typed values),
 * else the source form. Provider-library forms are not files we hold — they are filled and
 * sent inside the provider's own window.
 */
function packetDocuments(state: WizardState): Array<{ name: string; storagePath: string }> {
  return state.selectedForms
    .filter(f => f.source === "my_forms")
    .map(f => ({ name: f.name.replace(/\.[^.]+$/, ""), storagePath: state.filledForms?.[f.formRef]?.filledPath ?? f.formRef }))
    .filter(d => !!d.storagePath && !/^https?:\/\//i.test(d.storagePath))
}

/**
 * PURE — THE PROVIDER-WINDOW SEND (lane 89A): when the agent picked ONLY the transaction provider's
 * forms (no library form to attach), the forms were selected, filled and sent inside the provider's
 * own window in step 3, and the deal records that provider (plus the envelope / file id SkySlope's
 * window posted, when it did). Null when a library packet exists — that packet is dispatched.
 */
function providerWindowSend(state: WizardState): { provider: string; envelopeId?: string | null } | null {
  const providerForms = state.selectedForms.filter(f => f.source === "legal_forms_provider")
  if (providerForms.length === 0 || packetDocuments(state).length > 0) return null
  const provider = state.providerWindow?.provider ?? providerForms[0].providerName ?? state.legalFormsProvider
  if (!provider) return null
  return { provider, envelopeId: state.providerWindow?.envelopeId ?? state.providerWindow?.fileId ?? null }
}

/** The SkySlope Forms window posts these to its host page (github skyslope-2/skyslope-forms-widget,
 *  "Listening for Events") — the ids let the deal record what was created and sent in that window. */
const SKYSLOPE_FORMS_ORIGIN = "https://forms.skyslope.com"
function parseSkyslopeMessage(origin: string, raw: unknown): { fileId?: string | null; envelopeId?: string | null; status?: string | null } | null {
  if (origin !== SKYSLOPE_FORMS_ORIGIN) return null
  let data: any = raw
  if (typeof raw === "string") { try { data = JSON.parse(raw) } catch { return null } }
  if (!data || typeof data !== "object") return null
  const status = typeof data.status === "string" ? data.status : null
  const meta = (data.metadata ?? {}) as Record<string, unknown>
  const fileId = meta.fileId != null ? String(meta.fileId) : null
  const envelopeId = meta.digisignEnvelopeId != null ? String(meta.digisignEnvelopeId) : meta.formsEnvelopeId != null ? String(meta.formsEnvelopeId) : null
  if (!status && !fileId && !envelopeId) return null
  return { fileId, envelopeId, status }
}

/** The in-window e-sign step: DocuSign's sender view framed here, or the popup launcher. */
function HandoffPanel({ handoff }: { handoff: EsignHandoff }) {
  return (
    <div className="w-full text-left rounded-lg border p-3 space-y-2">
      <p className="text-xs text-muted-foreground">{handoff.instructions}</p>
      {handoff.mode === "iframe" && handoff.urls[0] ? (
        <div className="border rounded-lg overflow-hidden" style={{ height: 560 }}>
          <iframe src={handoff.urls[0].url} className="w-full h-full" title={handoff.urls[0].label} />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {handoff.urls.map(u => (
          <Button key={u.url} size="sm" variant="outline" onClick={() => openProviderPopup(u.url)}>
            <ExternalLink className="h-3.5 w-3.5 mr-1" />
            {handoff.mode === "iframe" ? "Open full window" : `Open ${u.label}`}
          </Button>
        ))}
      </div>
    </div>
  )
}

function buildInitialSigners(
  mode: "offer" | "listing",
  contact?: Contact,
  agentName?: string,
  agentEmail?: string
): Signer[] {
  const signers: Signer[] = []
  if (mode === "offer") {
    if (contact) signers.push({ name: `${contact.first_name} ${contact.last_name}`.trim(), email: contact.email, phone: contact.phone, role: "buyer" })
    if (agentName) signers.push({ name: agentName, email: agentEmail ?? "", role: "agent" })
    signers.push({ name: "", email: "", role: "listing_agent" })
  } else {
    if (contact) signers.push({ name: `${contact.first_name} ${contact.last_name}`.trim(), email: contact.email, phone: contact.phone, role: "seller" })
    if (agentName) signers.push({ name: agentName, email: agentEmail ?? "", role: "agent" })
  }
  return signers
}

// ─── Purpose — the opening question (wave 142) ───────────────────────────────

function StepPurpose({ purpose, onChoose }: { purpose: FormWizardPurpose; onChoose: (p: FormWizardPurpose) => void }) {
  const labels: Record<FormWizardPurpose, { title: string; detail: string }> = {
    listing: { title: "Listing forms", detail: "A listing agreement packet for a seller — representation, period, price, disclosures." },
    offer:   { title: "An offer", detail: "A purchase offer packet for a buyer — on one of our listings or an outside property." },
  }
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">{FORM_WIZARD_OPENING_QUESTION}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {FORM_WIZARD_PURPOSES.map(p => (
          <button key={p} type="button" onClick={() => onChoose(p)}
            className={`text-left rounded-lg border p-4 hover:bg-muted/50 ${purpose === p ? "border-primary ring-1 ring-primary" : ""}`}>
            <p className="text-sm font-medium">{labels[p].title}</p>
            <p className="text-xs text-muted-foreground mt-1">{labels[p].detail}</p>
          </button>
        ))}
      </div>
      <div className="rounded-lg border p-3 bg-muted/30">
        <p className="text-xs font-medium flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> How the coach works</p>
        <ul className="mt-1 space-y-0.5">
          {AI_COACH_RULES.map(r => <li key={r} className="text-xs text-muted-foreground">· {r}</li>)}
        </ul>
      </div>
    </div>
  )
}

// ─── Terms — the coach's conversational intake (wave 142) ───────────────────

function TermInput({ q, value, onChange }: { q: IntakeQuestion; value: IntakeAnswers[string]; onChange: (v: IntakeAnswers[string]) => void }) {
  if (q.kind === "boolean") {
    return (
      <div className="flex gap-2">
        {[{ v: true, l: "Yes" }, { v: false, l: "No" }].map(o => (
          <Button key={o.l} type="button" size="sm" variant={value === o.v ? "default" : "outline"} onClick={() => onChange(o.v)}>{o.l}</Button>
        ))}
      </div>
    )
  }
  if (q.kind === "select") {
    return (
      <select className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={typeof value === "string" ? value : ""} onChange={e => onChange(e.target.value || null)}>
        <option value="">Choose…</option>
        {(q.options ?? []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )
  }
  return (
    <Input className="h-9 text-sm" type={q.kind === "number" ? "number" : q.kind === "date" ? "date" : "text"}
      value={value === null || value === undefined ? "" : String(value)}
      onChange={e => onChange(q.kind === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)} />
  )
}

function StepTerms({ mode, state, update }: { mode: "offer" | "listing"; state: WizardState; update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void }) {
  const answers = state.terms ?? {}
  const questions = intakeQuestionsFor(mode, answers)
  const missing = missingRequiredIntake(mode, answers)
  const setAnswer = (key: string, v: IntakeAnswers[string]) => update("terms", { ...answers, [key]: v })

  // THE COACH LISTENS (wave 143, lib/forms/intake-from-notes.ts): the agent describes the deal in their own words
  // and the coach SUGGESTS answers — each with the quote it rests on — for the agent to confirm. Nothing is applied
  // until the agent says so, and a suggestion survives the server's verifier only if the agent's words back it.
  const [notes, setNotes] = useState("")
  const [listening, setListening] = useState(false)
  const [suggestion, setSuggestion] = useState<{ proposals: Array<{ key: string; label: string; value: string | number | boolean; display: string; evidence: string }>; dropped: Array<{ key: string; reason: string }>; notes: string[] } | null>(null)
  const [suggestError, setSuggestError] = useState<string | null>(null)
  const [accepted, setAccepted] = useState<Record<string, boolean>>({})
  const isAnswered = (key: string) => { const v = answers[key]; return v !== undefined && v !== null && v !== "" }
  async function listen() {
    setListening(true); setSuggestError(null); setSuggestion(null)
    try {
      const res = await fetch("/api/form-wizard/intake-notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: mode, notes, answered: Object.keys(answers).filter(isAnswered) }),
      })
      const body = await res.json().catch(() => ({})) as { error?: string; proposals?: NonNullable<typeof suggestion>["proposals"]; dropped?: NonNullable<typeof suggestion>["dropped"]; notes?: string[] }
      if (!res.ok) { setSuggestError(body.error ?? "The coach could not read your notes right now."); return }
      const next = { proposals: body.proposals ?? [], dropped: body.dropped ?? [], notes: body.notes ?? [] }
      setSuggestion(next)
      setAccepted(Object.fromEntries(next.proposals.map(p => [p.key, !isAnswered(p.key)])))
    } catch (e) {
      setSuggestError(e instanceof Error ? e.message : "The coach could not read your notes right now.")
    } finally { setListening(false) }
  }
  function applySuggestions() {
    if (!suggestion) return
    const next = { ...answers }
    for (const p of suggestion.proposals) if (accepted[p.key]) next[p.key] = p.value
    update("terms", next)
    setSuggestion(null); setNotes("")
  }
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">{mode === "offer" ? "Offer terms" : "Listing terms"}</h3>
      <p className="text-sm text-muted-foreground">
        Answer what you know; the coach explains each one. Your answers are the terms the forms carry —
        the coach never writes a price, a date or a legal term for you.
      </p>
      <div className="rounded-lg border p-3 space-y-2">
        <Label className="text-sm flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> Or tell the coach about the deal in your own words</Label>
        <textarea
          className="w-full rounded border px-2 py-1.5 text-sm" rows={3} maxLength={1500} value={notes} onChange={e => setNotes(e.target.value)}
          placeholder={mode === "offer" ? "e.g. Cash offer at $400,000, $5,000 earnest money, ten day inspection, closing December 1, 2026" : "e.g. Exclusive right to sell, listing runs 2026-11-01 to 2027-05-01"}
        />
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={listening || notes.trim().length < 8} onClick={listen}>
            {listening ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : <Sparkles className="h-3 w-3 mr-2" />}Suggest answers
          </Button>
          <span className="text-xs text-muted-foreground">The coach only transcribes what you wrote, with the words it relied on. You confirm each one.</span>
        </div>
        {suggestError && <p className="text-xs text-red-600">{suggestError}</p>}
        {suggestion && (
          <div className="space-y-2">
            {suggestion.proposals.length === 0 && <p className="text-xs text-muted-foreground">Nothing in your notes answered a question on this form. {suggestion.notes.join(" ")}</p>}
            {suggestion.proposals.map(p => (
              <label key={p.key} className="flex items-start gap-2 text-xs">
                <input type="checkbox" className="mt-0.5" checked={!!accepted[p.key]} onChange={e => setAccepted({ ...accepted, [p.key]: e.target.checked })} />
                <span>
                  <span className="font-medium">{p.label}</span> → <span className="font-medium">{p.display}</span>
                  {isAnswered(p.key) && <span className="text-amber-700"> (replaces your current answer)</span>}
                  <span className="block text-muted-foreground">from your words: “{p.evidence}”</span>
                </span>
              </label>
            ))}
            {suggestion.dropped.length > 0 && <p className="text-[11px] text-muted-foreground">Not used (your notes did not back them): {suggestion.dropped.map(d => `${d.key} — ${d.reason}`).join("; ")}</p>}
            {suggestion.proposals.length > 0 && (
              <Button type="button" size="sm" onClick={applySuggestions} disabled={!Object.values(accepted).some(Boolean)}>Use the checked answers</Button>
            )}
          </div>
        )}
      </div>
      <div className="space-y-3">
        {questions.map(q => (
          <div key={q.key} className="rounded-lg border p-3 space-y-1.5">
            <Label className="text-sm">{q.prompt}{q.required ? " *" : ""}</Label>
            <TermInput q={q} value={answers[q.key]} onChange={v => setAnswer(q.key, v)} />
            <p className="text-xs text-muted-foreground flex gap-1.5"><Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" /><span>{q.coach}</span></p>
          </div>
        ))}
      </div>
      {missing.length > 0 ? (
        <p className="text-xs text-amber-700">Still needed before the forms are recommended: {missing.join("; ")}.</p>
      ) : (
        <p className="text-xs text-emerald-700">Every required term is answered. Next, the coach recommends the forms your state package and these terms call for.</p>
      )}
    </div>
  )
}

// ─── Review — the packet before it is sent (wave 142) ───────────────────────

function StepReview({ mode, state, esignProvider, providerInfo }: { mode: "offer" | "listing"; state: WizardState; esignProvider: string | null; providerInfo: ProviderWindow | null | "loading" }) {
  const answers = state.terms ?? {}
  const questions = intakeQuestionsFor(mode, answers).filter(q => answers[q.key] !== undefined && answers[q.key] !== null && answers[q.key] !== "")
  const libraryForms = state.selectedForms.filter(f => f.source === "my_forms")
  const providerForms = state.selectedForms.filter(f => f.source === "legal_forms_provider")
  const missing = missingRequiredIntake(mode, answers)
  const fmt = (q: IntakeQuestion) => {
    const v = answers[q.key]
    if (typeof v === "boolean") return v ? "Yes" : "No"
    if (q.kind === "select") return q.options?.find(o => o.value === v)?.label ?? String(v)
    return String(v)
  }
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Review the packet</h3>
      <p className="text-sm text-muted-foreground">Everything below goes to the signers next. Approving the packet is your decision — the coach only shows what it has.</p>
      <div className="rounded-lg border p-4 space-y-3 bg-muted/30">
        <div><p className="text-xs text-muted-foreground">Purpose</p><p className="text-sm font-medium">{mode === "offer" ? "Offer" : "Listing forms"}</p></div>
        <div><p className="text-xs text-muted-foreground">Property</p><p className="text-sm font-medium">{state.propertyAddress}{state.propertyCity ? `, ${state.propertyCity}` : ""}{state.propertyState ? `, ${state.propertyState}` : ""}{state.propertyZip ? ` ${state.propertyZip}` : ""}</p></div>
        <div>
          <p className="text-xs text-muted-foreground">Parties ({state.signers.filter(s => s.email).length} with email)</p>
          {state.signers.map((s, i) => <p key={i} className="text-xs">{SIGNER_ROLE_LABELS[s.role]}: {s.name || "—"}{s.email ? ` · ${s.email}` : " · no email"}</p>)}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Terms</p>
          {questions.length === 0 ? <p className="text-xs">None answered.</p> : questions.map(q => <p key={q.key} className="text-xs">{q.prompt} <span className="font-medium">{fmt(q)}</span></p>)}
          {missing.length > 0 && <p className="text-xs text-amber-700">Missing: {missing.join("; ")}</p>}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Packet ({state.selectedForms.length})</p>
          {libraryForms.map(f => <p key={f.formRef} className="text-xs">{f.name} · in-platform{state.filledForms?.[f.formRef]?.filledPath ? " · filled" : " · not filled yet"}</p>)}
          {providerForms.map(f => <p key={f.formRef} className="text-xs">{f.name} · {getCatalogEntry(f.providerName)?.label ?? f.providerName ?? "legal-forms provider"} (filled in its window)</p>)}
          {state.selectedForms.length === 0 && <p className="text-xs text-amber-700">No forms selected.</p>}
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Delivery</p>
          <p className="text-xs">Legal forms: {providerInfo && providerInfo !== "loading" ? providerInfo.label : "platform library"} · Signatures: {getCatalogEntry(esignProvider)?.label ?? esignProvider ?? "your e-sign provider"}</p>
        </div>
      </div>
    </div>
  )
}

function StepBar({ step, labels }: { step: number; labels: readonly string[] }) {
  return (
    <div className="flex items-center gap-1 mt-2">
      {labels.map((label, i) => {
        const n = i + 1
        const done = n < step
        const active = n === step
        return (
          <div key={label} className="flex items-center gap-1">
            <div className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-medium ${done ? "bg-green-700 text-white" : active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
              {done ? <Check className="h-3 w-3" /> : n}
            </div>
            <span className={`text-xs ${active ? "font-medium" : "text-muted-foreground"} hidden sm:inline`}>{label}</span>
            {i < labels.length - 1 && <div className="h-px w-4 bg-muted-foreground/30" />}
          </div>
        )
      })}
    </div>
  )
}

// ─── Step 1 — Context ────────────────────────────────────────────────────────

function Step1Context({ mode, state, update }: { mode: "offer" | "listing"; state: WizardState; update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void }) {
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">{mode === "offer" ? "Property Details" : "Listing Details"}</h3>

      {mode === "listing" && (
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label>List Price</Label>
            <Input type="number" placeholder="500000" value={state.listPrice ?? ""} onChange={e => update("listPrice", Number(e.target.value))} />
          </div>
          <div className="col-span-2 space-y-1">
            <Label>Property Type</Label>
            <select
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
              value={state.propertyType ?? ""}
              onChange={e => update("propertyType", e.target.value)}
            >
              <option value="">Select property type…</option>
              {/* Canonical value/label pairs. This list stored its DISPLAY string, so a
                  wizard answer of "Single Family" never equalled a listing's
                  "single_family"; it also offered "Manufactured", which has no canonical
                  equivalent (canonicalPropertyType folds it to "other"). */}
              {PROPERTY_TYPE_OPTIONS.map(pt => (
                <option key={pt.value} value={pt.value}>{pt.label}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      <div className="space-y-1">
        <Label>Street Address *</Label>
        <Input placeholder="123 Main St" value={state.propertyAddress} onChange={e => update("propertyAddress", e.target.value)} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-1 space-y-1">
          <Label>City</Label>
          <Input placeholder="Austin" value={state.propertyCity} onChange={e => update("propertyCity", e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>State</Label>
          <Input placeholder="TX" maxLength={2} value={state.propertyState} onChange={e => update("propertyState", e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>ZIP</Label>
          <Input placeholder="78701" value={state.propertyZip} onChange={e => update("propertyZip", e.target.value)} />
        </div>
      </div>
      {/* MLS # belongs to the OFFER side only. On the listing side a property has
          no MLS number yet — the number is issued at LAUNCH, and an admin enters it
          there — so asking for it at agreement-initiation could only ever collect a
          number for a property this brokerage has not listed yet. */}
      {mode === "offer" && (
        <div className="space-y-1">
          <Label>MLS # (optional)</Label>
          <Input placeholder="MLS-12345" value={state.mlsNumber ?? ""} onChange={e => update("mlsNumber", e.target.value)} />
          <p className="text-xs text-muted-foreground">
            If this property is one of your brokerage&apos;s listings, the offer is linked to it automatically.
          </p>
        </div>
      )}
    </div>
  )
}

// ─── Step 2 — Form Selection ─────────────────────────────────────────────────

function Step2Forms({ mode, state, update, myForms, agentUserId, onUploaded, providerInfo, providerForms, providerFormsLoading, providerFormsError, onLoadProviderForms, providerPage }: {
  mode: "offer" | "listing"
  state: WizardState
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void
  myForms: LibraryEntry[]
  agentUserId: string
  onUploaded: (f: LibraryEntry) => void
  providerInfo: ProviderWindow | null | "loading"
  providerForms: ProviderFormItem[] | null
  providerFormsLoading: boolean
  providerFormsError: string | null
  onLoadProviderForms: (more?: boolean) => void
  providerPage: ProviderDirectoryPage | null
}) {
  const selected = state.selectedForms
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [showRecommendationNote, setShowRecommendationNote] = useState(false)

  function toggleMyForm(f: typeof myForms[0]) {
    const exists = selected.find(s => s.formRef === f.path && s.source === "my_forms")
    if (exists) {
      update("selectedForms", selected.filter(s => !(s.formRef === f.path && s.source === "my_forms")))
    } else {
      update("selectedForms", [...selected, { source: "my_forms", formRef: f.path, name: f.name, scope: f.scope }])
    }
  }

  async function handleUpload(file: File) {
    setUploadError(null)
    if (!/\.(pdf|docx)$/i.test(file.name)) { setUploadError("Only PDF or DOCX files are supported."); return }
    setUploading(true)
    try {
      const supabase = createClient()
      // A run of dots becomes one (round QZ, SQ-ST review P2): m1570's brokerage-forms rule refuses any name
      // holding `..`, and this sanitizer kept dots, so "Offer...pdf" was refused at the bucket.
      const storagePath = `agents/${agentUserId}/uploads/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_").replace(/\.{2,}/g, ".")}`
      const { error: upErr } = await supabase.storage.from(FORM_PACKET_BUCKET).upload(storagePath, file, { upsert: false })
      if (upErr) { setUploadError(upErr.message); return }
      // FAIL CLOSED — a form the agent just uploaded gets a TIME-LIMITED signed
      // URL, or the upload is reported as failed. It must never fall back to a
      // permanent public link (was getPublicUrl on a world-readable bucket).
      const { data: signed, error: signErr } = await supabase.storage
        .from(FORM_PACKET_BUCKET)
        .createSignedUrl(storagePath, FORM_URL_TTL_SECONDS)
      if (signErr || !signed?.signedUrl) {
        setUploadError(signErr?.message ?? "The form uploaded but no secure link could be created for it.")
        return
      }
      const url = signed.signedUrl
      // The STORAGE PATH is the form ref, exactly like a library form (lane 88C). It used to
      // be the signed URL — which ends "?token=…", so the Fill step's ".pdf" test failed, the
      // upload was never prefilled or editable, and the send had no path to attach.
      const entry = { name: file.name, url, scope: "agent" as const, path: storagePath }
      onUploaded(entry)
      update("selectedForms", [...state.selectedForms, { source: "my_forms" as const, formRef: storagePath, name: file.name, scope: "agent" as const }])
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed")
    } finally {
      setUploading(false)
    }
  }

  function toggleProviderForm(f: ProviderFormItem) {
    if (!providerInfo || providerInfo === "loading") return
    const exists = selected.find(s => s.source === "legal_forms_provider" && s.formRef === f.formId)
    if (exists) {
      update("selectedForms", selected.filter(s => !(s.source === "legal_forms_provider" && s.formRef === f.formId)))
    } else {
      update("selectedForms", [
        ...selected,
        {
          source:       "legal_forms_provider",
          formRef:      f.formId,
          name:         f.name,
          providerName: providerInfo.provider,
          issuer:       f.issuer,
          category:     f.category,
          stateCode:    f.stateCode,
        },
      ])
    }
  }

  const scopeIcon = (scope: LibraryScope) =>
    scope === "brokerage" ? <Building2 className="h-3 w-3" /> : scope === "team" ? <Users className="h-3 w-3" /> : <User className="h-3 w-3" />

  // THE RECOMMENDATION (wave 142): the state's verified package joined to what is ACTUALLY available
  // (library + legal-forms provider), filtered by the Terms answers. Pure; nothing invented.
  const available: AvailableForm[] = [
    ...myForms.map(f => ({ ref: f.path, name: f.name, source: "my_forms" as const })),
    ...((providerInfo && providerInfo !== "loading" && providerForms) ? providerForms.map(f => ({ ref: f.formId, name: f.name, source: "legal_forms_provider" as const, providerName: providerInfo.provider, category: f.category ?? null })) : []),
  ]
  const stateCode = state.propertyState.trim().toUpperCase()
  let statePackage: ReturnType<typeof getStateForms> | null = null
  if (stateCode.length === 2) { try { statePackage = getStateForms(stateCode, mode) } catch { statePackage = null } }
  const recommendation = recommendForms({ purpose: mode, answers: state.terms ?? {}, statePackage, available, stateCode })
  const recommendedRefs = recommendation.recommended.map(r => r.ref)
  const allRecommendedSelected = recommendedRefs.length > 0 && recommendedRefs.every(ref => selected.some(s => s.formRef === ref))
  const selectRecommended = () => {
    const add = recommendation.recommended.filter(r => !selected.some(s => s.formRef === r.ref && s.source === r.source))
    if (add.length === 0) return
    update("selectedForms", [...selected, ...add.map(r => r.source === "my_forms"
      ? { source: "my_forms" as const, formRef: r.ref, name: r.name, scope: myForms.find(f => f.path === r.ref)?.scope }
      : { source: "legal_forms_provider" as const, formRef: r.ref, name: r.name, providerName: r.providerName as LegalFormsProvider | undefined })])
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Recommended Forms</h3>
      <p className="text-sm text-muted-foreground">The coach recommends the forms your state package and your terms call for — only forms you actually have, from your library or your legal-forms provider. Approve the packet, add or remove as you see fit.</p>

      <div className="rounded-lg border p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5" /> Recommended for this {mode === "offer" ? "offer" : "listing"}{stateCode.length === 2 ? ` (${stateCode})` : ""}</p>
          <Button size="sm" variant="outline" disabled={recommendedRefs.length === 0 || allRecommendedSelected} onClick={selectRecommended}>
            {allRecommendedSelected ? "Recommended forms selected" : `Select recommended (${recommendedRefs.length})`}
          </Button>
        </div>
        {stateCode.length !== 2 && <p className="text-xs text-muted-foreground">Enter the property&apos;s state on the Property step to see its verified package.</p>}
        {stateCode.length === 2 && !statePackage && <p className="text-xs text-destructive">No verified package for {stateCode}.</p>}
        {recommendation.recommended.length === 0 && statePackage && (
          <p className="text-xs text-muted-foreground">{providerInfo && providerInfo !== "loading" && providerForms === null ? "Load your legal-forms provider's library (the tab below) to recommend from it too." : "Nothing in your library or provider matches the package yet — add the forms, or pick them from your legal-forms provider."}</p>
        )}
        {recommendation.recommended.length > 0 && (
          <ul className="space-y-0.5">
            {recommendation.recommended.map(r => (
              <li key={`${r.source}-${r.ref}`} className="text-xs flex items-start gap-1.5">
                {selected.some(s => s.formRef === r.ref) ? <Check className="h-3 w-3 text-emerald-600 mt-0.5 shrink-0" /> : <Sparkles className="h-3 w-3 text-muted-foreground mt-0.5 shrink-0" />}
                <span>{r.name} <span className="text-muted-foreground">· {r.reason}{r.source === "legal_forms_provider" ? ` · from ${getCatalogEntry(r.providerName)?.label ?? r.providerName}` : " · your library"}</span></span>
              </li>
            ))}
          </ul>
        )}
        {recommendation.missing.length > 0 && (
          <ul className="space-y-0.5">
            {recommendation.missing.map(m => (
              <li key={m.packageForm} className="text-xs flex items-start gap-1.5"><AlertCircle className="h-3 w-3 text-amber-600 mt-0.5 shrink-0" /><span>{m.packageForm} <span className="text-muted-foreground">· {m.why}</span></span></li>
            ))}
          </ul>
        )}
        {statePackage && (
          <button type="button" className="text-[11px] text-muted-foreground underline" onClick={() => setShowRecommendationNote(v => !v)}>
            {showRecommendationNote ? "Hide" : "Why these?"}
          </button>
        )}
        {showRecommendationNote && <p className="text-[11px] text-muted-foreground">Required forms and the agency disclosure come from the state&apos;s verified package; an addendum is recommended only when a term you answered calls for it (financing, inspection, appraisal, escalation, a sale contingency, a pre-1978 home, an association). The coach never adds a form nobody has.</p>}
      </div>

      {stateCode.length === 2 && <DealPacketPanel kind={mode} stateCode={stateCode} />}

      <Tabs defaultValue="my-forms">
        <TabsList className="w-full">
          <TabsTrigger value="my-forms" className="flex-1">My Forms</TabsTrigger>
          <TabsTrigger value="provider" className="flex-1">Legal-forms provider</TabsTrigger>
          <TabsTrigger value="upload" className="flex-1">Upload</TabsTrigger>
        </TabsList>

        <TabsContent value="my-forms" className="mt-3 space-y-3">
          {/* WAVE 156 (156C, re-hosted by 156L): "Add a form or packet" is mounted here again and stays on the Forms page (app/dashboard/forms);
              lane 156L brought app/crm/page.tsx back under its import budget (test:proxy-graph-budget). A form added here joins My Forms the next time that list loads (it loads once per wizard session). */}
          <AddFormOrPacket defaultState={state.propertyState} />
          <StatePackagePanel mode={mode} stateCode={state.propertyState} myForms={myForms} selected={selected} onSelect={(forms) => {
            const add = forms.filter(f => !selected.find(s => s.source === "my_forms" && s.formRef === f.path))
            if (add.length) update("selectedForms", [...selected, ...add.map(f => ({ source: "my_forms" as const, formRef: f.path, name: f.name, scope: f.scope }))])
          }} />
          {myForms.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              No forms found in your brokerage, team, or agent library.
              <br />
              <span className="text-xs">Your brokerage or team shares packets from Admin → Transaction Form Library.</span>
            </div>
          ) : (
            <div className="space-y-2">
              {myForms.map(f => {
                const checked = !!selected.find(s => s.formRef === f.path && s.source === "my_forms")
                return (
                  <label key={f.path} className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                    <Checkbox checked={checked} onCheckedChange={() => toggleMyForm(f)} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{f.name.replace(/\.[^.]+$/, "")}</p>
                    </div>
                    <Badge variant="outline" className="flex items-center gap-1 text-xs shrink-0">
                      {scopeIcon(f.scope)}
                      {f.scope}
                    </Badge>
                    {f.origin === "platform_catalogue" && (
                      <Badge variant="secondary" className="flex items-center gap-1 text-xs shrink-0" title="Added to your brokerage's library from the VIPAgents form catalog">
                        <ShieldCheck className="h-3 w-3" />
                        catalog
                      </Badge>
                    )}
                    {packetRowIdOf(f.path) && <FormReadButton packetId={packetRowIdOf(f.path) as string} formName={f.name} onApply={(values) => update("fieldValues", { ...(state.fieldValues ?? {}), [f.path]: values })} current={state.fieldValues?.[f.path] ?? {}} />}
                  </label>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="provider" className="mt-3" onFocus={() => onLoadProviderForms()} onClick={() => onLoadProviderForms()}>
          {providerInfo === "loading" && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {providerInfo === null && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                No legal-forms provider configured.{" "}
                <a href="/settings/integrations" className="underline">Set one up in Integrations.</a>
              </AlertDescription>
            </Alert>
          )}
          {providerInfo && providerInfo !== "loading" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground capitalize">
                  Forms from {providerInfo.provider}
                  {state.propertyState ? ` for ${state.propertyState}` : ""}
                  {mode === "listing" ? " (listing)" : " (offer)"}.
                </p>
                {providerInfo.embedUrl && (
                  <button type="button" onClick={() => openProviderPopup(providerInfo.embedUrl as string)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <ExternalLink className="h-3 w-3" />
                    Open {providerInfo.label}
                  </button>
                )}
              </div>

              {providerFormsLoading && (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              )}
              {providerFormsError && !providerFormsLoading && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{providerFormsError}{providerPage?.refusalHref && <>{" "}<a href={providerPage.refusalHref} className="underline">Fix it here</a></>}</AlertDescription>
                </Alert>
              )}
              {!providerFormsLoading && !providerFormsError && providerForms && providerForms.length === 0 && (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  No forms in {providerInfo.provider}'s library
                  {state.propertyState ? ` for ${state.propertyState}` : ""}.
                  <br />
                  <span className="text-xs">Forms uploaded directly to {providerInfo.provider} will appear here.</span>
                </div>
              )}
              {!providerFormsLoading && !providerFormsError && providerForms && providerForms.length > 0 && (
                <div className="space-y-2">
                  {providerForms.map(f => {
                    const checked = !!selected.find(s => s.source === "legal_forms_provider" && s.formRef === f.formId)
                    return (
                      <label key={f.formId} className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50">
                        <Checkbox checked={checked} onCheckedChange={() => toggleProviderForm(f)} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{f.name}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {[f.issuer, f.stateCode, f.category, f.version ? `v ${f.version}` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        {providerPage?.adopted[f.formId] && (
                          <Badge variant="secondary" className="text-[10px] shrink-0">In your {providerPage.adopted[f.formId]} library</Badge>
                        )}
                        {f.previewUrl && (
                          <a href={f.previewUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-xs text-muted-foreground hover:text-foreground shrink-0">
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </label>
                    )
                  })}
                </div>
              )}
              {providerForms && providerForms.length > 0 && providerPage && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-xs text-muted-foreground">
                    Showing {providerForms.length}{providerPage.total != null ? ` of ${providerPage.total}` : ""} forms
                    {providerPage.completeness === "unknown_possibly_truncated" ? " — this provider does not report paging, so its library may hold more than it returned. Open the provider's window to search the rest." : providerPage.nextCursor ? "" : " — the whole authorized library."}
                    {providerPage.paging && !providerPage.paging.verified && <span className="block">Paging {providerPage.paging.note}</span>}
                  </p>
                  {providerPage.nextCursor && (
                    <Button type="button" variant="outline" size="sm" disabled={providerFormsLoading} onClick={() => onLoadProviderForms(true)}>
                      {providerFormsLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : "Load more"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="upload" className="mt-3">
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Upload a {mode === "offer" ? "contract / addendum" : "listing"} document from your computer (PDF or DOCX).
              It is added to your forms and sent for signature with the rest of the package.
            </p>
            <label className="flex flex-col items-center justify-center gap-2 p-6 border border-dashed rounded-lg cursor-pointer hover:bg-muted/50">
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              ) : (
                <Upload className="h-5 w-5 text-muted-foreground" />
              )}
              <span className="text-sm">{uploading ? "Uploading…" : "Choose a file to upload"}</span>
              <span className="text-xs text-muted-foreground">PDF or DOCX</span>
              <input
                type="file"
                accept=".pdf,.docx"
                className="hidden"
                disabled={uploading}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); e.target.value = "" }}
              />
            </label>
            {uploadError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{uploadError}</AlertDescription>
              </Alert>
            )}
            <p className="text-xs text-muted-foreground">Uploaded files appear in the “My Forms” tab as agent-scoped forms.</p>
          </div>
        </TabsContent>
      </Tabs>

      {selected.length > 0 && (
        <div className="pt-2 border-t">
          <p className="text-xs text-muted-foreground mb-1">Selected ({selected.length}):</p>
          <div className="flex flex-wrap gap-1">
            {selected.map(s => (
              <Badge key={`${s.source}-${s.formRef}`} variant="secondary" className="text-xs">
                {s.name}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Step 2 — the state's local form PACKAGE (lane 88C) ──────────────────────
// The package definition is lib/state-forms/registry.ts (the property's state decides —
// there is no default state); the files are the agent's library. matchStatePackage joins
// them so "pull the listing-agreement package" is one click, and anything the library is
// missing is NAMED instead of silently absent.

type LibraryForm = LibraryEntry

function StatePackagePanel({ mode, stateCode, myForms, selected, onSelect }: {
  mode: "offer" | "listing"
  stateCode: string
  myForms: LibraryForm[]
  selected: FormRef[]
  onSelect: (forms: LibraryForm[]) => void
}) {
  const code = stateCode.trim().toUpperCase()
  if (code.length !== 2) {
    return <p className="text-xs text-muted-foreground">Enter the property&apos;s state on the Property step to see its {mode === "offer" ? "offer" : "listing agreement"} package.</p>
  }
  let pkg: ReturnType<typeof getStateForms>
  try { pkg = getStateForms(code, mode) } catch (e) {
    return <p className="text-xs text-destructive">{e instanceof Error ? e.message : "Unknown state"}</p>
  }
  const matches = matchStatePackage(pkg, myForms, code)
  const found = matches.filter(m => m.file).map(m => m.file as LibraryForm)
  const allSelected = found.every(f => selected.some(s => s.source === "my_forms" && s.formRef === f.path))
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{code} {mode === "offer" ? "offer" : "listing agreement"} package</p>
        <Button size="sm" variant="outline" disabled={found.length === 0 || allSelected} onClick={() => onSelect(found)}>
          {allSelected && found.length > 0 ? "Package selected" : `Select package (${found.length})`}
        </Button>
      </div>
      <ul className="space-y-0.5">
        {matches.map(m => (
          <li key={`${m.kind}-${m.required}`} className="text-xs flex items-start gap-1.5">
            {m.file ? <Check className="h-3 w-3 text-emerald-600 mt-0.5 shrink-0" /> : <AlertCircle className="h-3 w-3 text-amber-600 mt-0.5 shrink-0" />}
            <span>
              {m.required}
              <span className="text-muted-foreground"> · {m.kind}{m.file ? ` → ${m.file.name}` : " — not in your library (add it, or pick it from your legal-forms provider)"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ─── Step 3 — Fill Forms ─────────────────────────────────────────────────────

interface FilledFormState { loading: boolean; filledPath?: string; previewUrl?: string; filledFields?: string[]; unresolvedFields?: string[]; fields?: Array<{ name: string; value: string }>; incomplete?: { field: string; fields: string[]; reason: string; asked: boolean; taskId: string | null } | null; legalDescriptionSource?: string | null; requiredEmpty?: string[]; error?: string }

function Step3Fill({ state, mode, agentName, providerInfo, update }: {
  state: WizardState
  mode: "offer" | "listing"
  agentName?: string
  providerInfo: ProviderWindow | null | "loading"
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void
}) {
  const myFormsList = state.selectedForms.filter(f => f.source === "my_forms")
  const hasProvider = state.selectedForms.some(f => f.source === "legal_forms_provider")
  // The deal's parties as the wizard already knows them (the contact it was opened from,
  // the agent's own profile) — prefilled ONLY into name fields that name that party.
  const parties = {
    mode,
    buyers:  state.signers.filter(s => s.role === "buyer" || s.role === "co_buyer").map(s => s.name).filter(Boolean),
    sellers: state.signers.filter(s => s.role === "seller").map(s => s.name).filter(Boolean),
    agentName: agentName ?? state.signers.find(s => s.role === "agent")?.name ?? null,
  }
  // The agent's in-progress edits per form (not yet applied into the PDF).
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [openPanel, setOpenPanel] = useState<string | null>(null)

  // Re-fill ONE form with the agent's typed values — the preview reloads with exactly what
  // they typed, and the filled path the send will attach moves with it.
  const applyEdits = useCallback((ref: string) => {
    const typed = { ...(state.fieldValues?.[ref] ?? {}), ...(drafts[ref] ?? {}) }
    update("fieldValues", { ...(state.fieldValues ?? {}), [ref]: typed })
    setFilled(prev => ({ ...prev, [ref]: { ...(prev[ref] ?? {}), loading: true, error: undefined } }))
    prefillStorageFormAction({
      formPath: ref,
      listingId: state.listingId || null,
      offerId: state.offerId || null,
      propertyAddress: state.propertyAddress || null,
      propertyCity: state.propertyCity || null,
      propertyState: state.propertyState || null,
      parties,
      fieldValues: typed,
    }).then(res => {
      setFilled(prev => ({ ...prev, [ref]: res.success
        ? { loading: false, filledPath: res.filledPath, previewUrl: res.previewUrl, filledFields: res.filledFields, unresolvedFields: res.unresolvedFields, fields: res.fields, incomplete: res.incomplete ?? null, legalDescriptionSource: res.legalDescriptionSource ?? null, requiredEmpty: res.requiredEmpty ?? [] }
        : { ...(prev[ref] ?? {}), loading: false, error: res.error } }))
      if (res.success) setDrafts(prev => { const n = { ...prev }; delete n[ref]; return n })
    }).catch((e: unknown) => setFilled(prev => ({ ...prev, [ref]: { ...(prev[ref] ?? {}), loading: false, error: e instanceof Error ? e.message : "fill failed" } })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, drafts])

  // PROPERTY-ONLY PREFILL — fill the known property identification into each storage PDF in-app, so
  // the agent works in a preview (not another tab). Offer terms stay blank for the agent.
  const [filled, setFilled] = useState<Record<string, FilledFormState>>({})
  useEffect(() => {
    let cancelled = false
    const pdfForms = myFormsList.filter(f => f.formRef.toLowerCase().endsWith(".pdf"))
    for (const f of pdfForms) {
      if (filled[f.formRef]) continue
      setFilled(prev => ({ ...prev, [f.formRef]: { loading: true } }))
      prefillStorageFormAction({
        formPath: f.formRef,
        listingId: state.listingId || null,
        offerId: state.offerId || null,
        propertyAddress: state.propertyAddress || null,
        propertyCity: state.propertyCity || null,
        propertyState: state.propertyState || null,
        parties,
        fieldValues: state.fieldValues?.[f.formRef] ?? null,
      }).then(res => {
        if (cancelled) return
        setFilled(prev => ({ ...prev, [f.formRef]: res.success
          ? { loading: false, filledPath: res.filledPath, previewUrl: res.previewUrl, filledFields: res.filledFields, unresolvedFields: res.unresolvedFields, fields: res.fields, incomplete: res.incomplete ?? null, legalDescriptionSource: res.legalDescriptionSource ?? null, requiredEmpty: res.requiredEmpty ?? [] }
          : { loading: false, error: res.error } }))
      }).catch(() => {
        if (!cancelled) setFilled(prev => ({ ...prev, [f.formRef]: { loading: false, error: "prefill failed" } }))
      })
    }
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectedForms])

  // KNOWN-PROPERTY PREVIEW for the "my forms" entries that are NOT a fillable PDF (a link/other file
  // type) — prefillStorageFormAction above only runs on `.pdf` refs, so those never got any property
  // prefill at all; the agent had to re-type the address by hand even when the wizard already knows
  // it. Grounded only (resolveOfferPropertyPrefillAction — listing → transaction → offer's own
  // address, never an AI guess); read-only, resolved once for the whole selection.
  const [knownFacts, setKnownFacts] = useState<{ loading: boolean; address?: string | null; propertyCity?: string | null; propertyState?: string | null; propertyZip?: string | null }>({ loading: false })
  const nonPdfForms = myFormsList.filter(f => !f.formRef.toLowerCase().endsWith(".pdf"))
  useEffect(() => {
    if (nonPdfForms.length === 0 || knownFacts.loading || knownFacts.address !== undefined) return
    let cancelled = false
    setKnownFacts(prev => ({ ...prev, loading: true }))
    resolveOfferPropertyPrefillAction({
      listingId: state.listingId || null,
      offerId: state.offerId || null,
      propertyAddress: state.propertyAddress || null,
    }).then(res => {
      if (cancelled) return
      setKnownFacts({
        loading: false,
        address: res.facts?.address ?? state.propertyAddress ?? null,
        propertyCity: res.facts?.propertyCity ?? state.propertyCity ?? null,
        propertyState: res.facts?.propertyState ?? state.propertyState ?? null,
        propertyZip: res.facts?.propertyZip ?? state.propertyZip ?? null,
      })
    }).catch(() => { if (!cancelled) setKnownFacts({ loading: false, address: null }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonPdfForms.length, state.listingId, state.offerId])

  // Sync the in-app filled storage forms (filled path + preview) up to wizard state so Step 5 can
  // build the e-sign anchor plan from them.
  useEffect(() => {
    const map: Record<string, { filledPath?: string; previewUrl?: string }> = {}
    for (const [ref, fs] of Object.entries(filled)) if (fs.filledPath || fs.previewUrl) map[ref] = { filledPath: fs.filledPath, previewUrl: fs.previewUrl }
    if (Object.keys(map).length > 0) update("filledForms", map)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filled])

  // THE PROVIDER WINDOW TALKS BACK (lane 89A). SkySlope Forms — the one provider that frames —
  // posts the file / envelope it created and the "prepare for signature" / "ready to send" steps
  // to the host page. Those ids are what the deal records when the forms were filled and sent
  // inside the provider (providerWindowSend). Origin-checked; anything else is ignored.
  useEffect(() => {
    if (!hasProvider || !providerInfo || providerInfo === "loading" || providerInfo.embedMode !== "iframe") return
    const onMessage = (event: MessageEvent) => {
      const parsed = parseSkyslopeMessage(event.origin, event.data)
      if (!parsed) return
      update("providerWindow", {
        provider: providerInfo.provider,
        fileId: parsed.fileId ?? state.providerWindow?.fileId ?? null,
        envelopeId: parsed.envelopeId ?? state.providerWindow?.envelopeId ?? null,
        status: parsed.status ?? state.providerWindow?.status ?? null,
      })
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProvider, providerInfo, state.providerWindow])

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Fill Forms</h3>

      {myFormsList.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Forms from your library. Known property details are pre-filled into each form; you complete the offer terms in the preview.</p>
          {myFormsList.map(f => {
            const fs = filled[f.formRef]
            const isPdf = f.formRef.toLowerCase().endsWith(".pdf")
            return (
            <div key={f.formRef} className="border rounded-lg overflow-hidden">
              <div className="px-4 py-2 bg-muted/50 border-b flex items-center gap-2">
                <Badge variant="outline" className="text-xs">{f.scope}</Badge>
                <span className="text-sm font-medium">{f.name}</span>
                {fs?.loading && <span className="text-xs text-muted-foreground ml-auto">Pre-filling…</span>}
                {fs?.filledFields && fs.filledFields.length > 0 && <span className="text-xs text-emerald-700 ml-auto">{fs.filledFields.length} property field(s) pre-filled</span>}
              </div>
              <div className="p-4 space-y-2">
                {fs?.error && <p className="text-xs text-destructive">{fs.error}</p>}
                {isPdf && fs?.previewUrl ? (
                  <>
                    <div className="border rounded-lg overflow-hidden" style={{ height: 480 }}>
                      <iframe key={fs.previewUrl} src={fs.previewUrl} className="w-full h-full" title={`${f.name} preview`} />
                    </div>
                    {fs.unresolvedFields && fs.unresolvedFields.length > 0 && (
                      <p className="text-xs text-muted-foreground">Still blank: {fs.unresolvedFields.join(", ")}{mode === "offer" ? ", plus the offer terms" : ", plus the listing terms"}.</p>
                    )}
                    {/* LEGAL DESCRIPTION (wave 141): this form needs it, no record or approved property-data
                        source has it, and it is never invented — the form is INCOMPLETE (the send refuses)
                        until the agent enters it below; a task was raised on the agent's list. */}
                    {(fs.requiredEmpty?.length ?? 0) > 0 && (
                      <p role="alert" data-required-empty="" className="text-xs text-destructive"><strong>Required before signing:</strong> {fs.requiredEmpty!.join(", ")}. This form will not be sent while any is blank.</p>
                    )}
                    {fs.incomplete && (
                      <p className="text-xs text-amber-700 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5">
                        <strong>Incomplete — legal description required</strong> ({fs.incomplete.fields.join(", ")}). {fs.incomplete.reason}{fs.incomplete.asked ? " A task was added to your list; enter it in the fields below and Apply." : ""}
                      </p>
                    )}
                    {!fs.incomplete && fs.legalDescriptionSource && (
                      <p className="text-[11px] text-muted-foreground">Legal description {fs.legalDescriptionSource === "rentcast" ? "from the property record (RentCast)" : fs.legalDescriptionSource === "agent" ? "as you entered it" : "from the record"}.</p>
                    )}
                    {/* THE FIELDS, IN OUR WINDOW (lane 88C). Typing into the browser's PDF viewer
                        above changed nothing the send could carry. These inputs are the form's own
                        AcroForm text fields; Apply re-fills the PDF server-side and the preview
                        reloads with exactly what the agent typed — that filled copy is what goes to e-sign. */}
                    {fs.fields && fs.fields.length > 0 && (
                      <div className="rounded-lg border">
                        <button type="button" className="w-full px-3 py-2 text-left text-xs font-medium flex items-center justify-between" onClick={() => setOpenPanel(openPanel === f.formRef ? null : f.formRef)}>
                          <span>Fill fields ({fs.fields.filter(x => x.value).length}/{fs.fields.length} filled)</span>
                          <ChevronRight className={`h-3.5 w-3.5 transition-transform ${openPanel === f.formRef ? "rotate-90" : ""}`} />
                        </button>
                        {openPanel === f.formRef && (
                          <div className="border-t p-3 space-y-2">
                            <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                              {fs.fields.map(field => (
                                <div key={field.name} className="space-y-0.5">
                                  <Label className="text-[11px] text-muted-foreground truncate block" title={field.name}>{field.name}</Label>
                                  <Input
                                    className="h-7 text-xs"
                                    value={drafts[f.formRef]?.[field.name] ?? state.fieldValues?.[f.formRef]?.[field.name] ?? field.value}
                                    onChange={e => setDrafts(prev => ({ ...prev, [f.formRef]: { ...(prev[f.formRef] ?? {}), [field.name]: e.target.value } }))}
                                  />
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              {drafts[f.formRef] && Object.keys(drafts[f.formRef]).length > 0 && (
                                <span className="text-[11px] text-amber-700">{Object.keys(drafts[f.formRef]).length} unapplied change(s)</span>
                              )}
                              <Button size="sm" onClick={() => applyEdits(f.formRef)} disabled={fs.loading || !drafts[f.formRef]}>
                                {fs.loading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1" />}
                                Apply to form
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-1">
                    <a href={f.formRef} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline text-primary">
                      <ExternalLink className="h-3 w-3" />
                      {fs?.error ? "Open form to review (prefill unavailable)" : "Open form to review"}
                    </a>
                    {knownFacts.address && (
                      <p className="text-xs text-muted-foreground">
                        Known property info to copy in: {[knownFacts.address, knownFacts.propertyCity, knownFacts.propertyState, knownFacts.propertyZip].filter(Boolean).join(", ")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )})}
        </div>
      )}

      {/* THE PROVIDER'S OWN WINDOW. Framed only where the vendor documents framing (catalog
          embed:true — SkySlope Forms); every other provider opens as a sized popup beside the
          platform, because an iframe of a vendor that forbids framing renders BLANK (the old
          dotloop "?embed=1" URL did exactly that). The agent's own provider session signs in. */}
      {hasProvider && providerInfo && providerInfo !== "loading" && providerInfo.embedUrl && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">{providerInfo.label} — fill the provider&apos;s forms</p>
            <Button size="sm" variant="outline" onClick={() => openProviderPopup(providerInfo.embedUrl as string)}>
              <ExternalLink className="h-3.5 w-3.5 mr-1" />
              {providerInfo.embedMode === "iframe" ? "Open full window" : `Open ${providerInfo.label}`}
            </Button>
          </div>
          {providerInfo.embedMode === "iframe" ? (
            <div className="border rounded-lg overflow-hidden" style={{ height: 480 }}>
              <iframe
                src={providerInfo.embedUrl}
                className="w-full h-full"
                title={`${providerInfo.label} form fill`}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {providerInfo.label} does not allow its window inside another site (their security policy), so it opens
              beside this one. Fill the selected forms there; they stay in your {providerInfo.label} file and
              signed copies sync back to this deal through the provider connection.
            </p>
          )}
          {state.providerWindow && (
            <p className="text-xs text-emerald-700">
              {providerInfo.label} reported {state.providerWindow.status ? `“${state.providerWindow.status.replace(/-/g, " ")}”` : "activity"}
              {state.providerWindow.fileId ? ` · file ${state.providerWindow.fileId}` : ""}
              {state.providerWindow.envelopeId ? ` · envelope ${state.providerWindow.envelopeId}` : ""} — it will be recorded on this deal when you finish.
            </p>
          )}
          {myFormsList.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Select the forms, fill them and send them for signature inside {providerInfo.label}
              {providerInfo.embedMode === "iframe" ? " above" : "'s window"}; the E-Sign step then records that send on this deal. To sign through a different
              e-sign provider instead, download the filled PDFs from {providerInfo.label} and add them under My Forms → Upload.
            </p>
          )}
        </div>
      )}

      {myFormsList.length === 0 && !hasProvider && (
        <p className="text-sm text-muted-foreground py-4">No forms selected. Go back and select forms.</p>
      )}
    </div>
  )
}

// ─── Step 4 — Verify Signers ─────────────────────────────────────────────────

const SIGNER_ROLE_LABELS: Record<Signer["role"], string> = { buyer: "Buyer", seller: "Seller", agent: "Agent", co_buyer: "Co-Buyer", listing_agent: "Listing Agent", spouse: "Spouse" }
const SIGNER_ROLES: Signer["role"][] = ["buyer", "co_buyer", "seller", "spouse", "agent", "listing_agent"]

type PickableContact = { id: string; first_name: string | null; last_name: string | null; email: string | null; phone?: string | null }

/**
 * THE CONTACT PICK (lane 89A; owner: "select the customers contact info and email"). The same
 * CRM list the Forms Library's picker reads (getContacts — agents see their own contacts, brokers
 * the brokerage's), searched by name or email, filling the signer's name, email and phone. A
 * contact with no email on file is shown but says so — the send refuses an addressless signer.
 */
function ContactPickerDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: PickableContact) => void }) {
  const [contacts, setContacts] = useState<PickableContact[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  useEffect(() => {
    if (!open || contacts !== null || loading) return
    setLoading(true)
    getContacts({ limit: 200 })
      .then(res => {
        if (!res.success) setLoadError(res.error ?? "Could not load your contacts.")
        setContacts((res.contacts ?? []) as PickableContact[])
      })
      .catch(e => { setLoadError(e instanceof Error ? e.message : "Could not load your contacts."); setContacts([]) })
      .finally(() => setLoading(false))
  }, [open, contacts, loading])
  const q = search.trim().toLowerCase()
  const shown = (contacts ?? []).filter(c => !q || `${c.first_name ?? ""} ${c.last_name ?? ""}`.toLowerCase().includes(q) || (c.email ?? "").toLowerCase().includes(q)).slice(0, 50)
  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose() }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><UserCircle2 className="h-4 w-4" /> Select a contact</DialogTitle>
          <DialogDescription>Pick the customer from your CRM — their name, email and phone fill this signer.</DialogDescription>
        </DialogHeader>
        {loadError && <p className="text-xs text-destructive">{loadError}</p>}
        <Command className="border rounded-md">
          <CommandInput placeholder="Search contacts…" value={search} onValueChange={setSearch} />
          <CommandList className="max-h-56">
            {loading ? (
              <div className="flex items-center justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                <CommandEmpty>No contacts found.</CommandEmpty>
                <CommandGroup>
                  {shown.map(c => (
                    <CommandItem key={c.id} value={`${c.first_name ?? ""} ${c.last_name ?? ""} ${c.email ?? ""}`} onSelect={() => onPick(c)} className="flex items-center gap-2 cursor-pointer">
                      <UserCircle2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{`${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "(no name)"}</p>
                        <p className={`text-xs truncate ${c.email ? "text-muted-foreground" : "text-amber-700"}`}>{c.email || "no email on file — add one before sending"}</p>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function Step4Signers({ state, update, mode }: { state: WizardState; update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void; mode: "offer" | "listing" }) {
  const signers = state.signers
  // Which signer row the contact picker is open for (lane 89A).
  const [pickerFor, setPickerFor] = useState<number | null>(null)

  function updateSigner(i: number, field: keyof Signer, value: string) {
    const next = signers.map((s, idx) => idx === i ? { ...s, [field]: value } : s)
    update("signers", next)
  }

  function addSigner() {
    // A new row defaults to the counterparty the mode still lacks, else a co-signer.
    const counterparty: Signer["role"] = mode === "offer" ? "buyer" : "seller"
    const role: Signer["role"] = signers.some(s => s.role === counterparty) ? (mode === "offer" ? "co_buyer" : "seller") : counterparty
    update("signers", [...signers, { name: "", email: "", role }])
  }

  function removeSigner(i: number) {
    update("signers", signers.filter((_, idx) => idx !== i))
  }

  function pickContact(i: number, c: PickableContact) {
    const next = signers.map((s, idx) => idx === i
      ? { ...s, name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || s.name, email: c.email ?? s.email, phone: c.phone ?? s.phone }
      : s)
    update("signers", next)
    setPickerFor(null)
  }

  const roleLabel = (role: Signer["role"]) => SIGNER_ROLE_LABELS[role] ?? role

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Verify Signers</h3>
      <p className="text-sm text-muted-foreground">Confirm who needs to sign. Pick each customer from your contacts (or type them in); every signer receives the e-sign request by email.</p>

      <ContactPickerDialog open={pickerFor !== null} onClose={() => setPickerFor(null)} onPick={c => { if (pickerFor !== null) pickContact(pickerFor, c) }} />

      <div className="space-y-3">
        {signers.map((signer, i) => (
          <div key={i} className="border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs">{roleLabel(signer.role)}</Badge>
                {signer.role !== "agent" && (
                  <select
                    className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                    value={signer.role}
                    onChange={e => updateSigner(i, "role", e.target.value)}
                    aria-label="Signer role"
                  >
                    {SIGNER_ROLES.filter(r => r !== "agent").map(r => <option key={r} value={r}>{SIGNER_ROLE_LABELS[r]}</option>)}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-1">
                {signer.role !== "agent" && (
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setPickerFor(i)}>
                    <UserCircle2 className="h-3.5 w-3.5 mr-1" />
                    Pick from contacts
                  </Button>
                )}
                {i > 0 && <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive" onClick={() => removeSigner(i)}>Remove</Button>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Name</Label>
                <Input className="h-8 text-sm" value={signer.name} onChange={e => updateSigner(i, "name", e.target.value)} placeholder="Full name" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Email</Label>
                <Input className="h-8 text-sm" type="email" value={signer.email} onChange={e => updateSigner(i, "email", e.target.value)} placeholder="email@example.com" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Phone (optional)</Label>
                <Input className="h-8 text-sm" type="tel" value={signer.phone ?? ""} onChange={e => updateSigner(i, "phone", e.target.value)} placeholder="+1 555 000 0000" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <Button variant="outline" size="sm" onClick={addSigner}>+ Add Signer</Button>
    </div>
  )
}

// ─── Step 5 — Send for E-Sign ─────────────────────────────────────────────────

interface AnchorPlanView {
  loading: boolean
  anchorCount?: number
  recipientRoles?: string[]
  anchors?: Array<{ key: string; fieldName: string; role: string; type: "signature" | "initial" | "date" }>
  ambiguous?: Array<{ fieldName: string; reason: string; type?: "signature" | "initial" | "date" }>
  safe?: boolean
  safetyViolations?: string[]
  error?: string
}

/** PURE: the e-sign adapter the placement tags are shaped for (a non-API method → generic). */
function adapterFor(esignProvider: string | null): EsignProvider {
  return (["dotloop", "docusign", "skyslope", "authentisign"] as const).find(p => p === esignProvider) ?? "generic"
}

/**
 * PURE — WHERE THEY SIGN, RESOLVED (lane 89A): the plan's auto-derived anchors with the agent's
 * re-assignments applied, plus every ambiguous field the agent assigned a party to. A field the
 * agent left unassigned is NOT tagged — it is placed by hand in the provider window, never guessed.
 */
function resolvedAnchors(plan: AnchorPlanView, roles: Record<string, SignerRole> | undefined): EsignAnchor[] {
  const counts: Record<string, number> = {}
  const out: EsignAnchor[] = []
  const push = (fieldName: string, role: SignerRole, type: "signature" | "initial" | "date") => {
    const idx = (counts[`${role}_${type}`] = (counts[`${role}_${type}`] ?? 0) + 1)
    out.push({ role, type, key: `${role}_${type}_${idx}`, fieldName })
  }
  for (const a of plan.anchors ?? []) push(a.fieldName, (roles?.[a.fieldName] ?? a.role) as SignerRole, a.type)
  for (const a of plan.ambiguous ?? []) { const r = roles?.[a.fieldName]; if (r && a.type) push(a.fieldName, r, a.type) }
  return out
}

function Step5ESign({ state, mode, esignProvider, esignMode, esignScope, esignIsDefault, update, busy, onSubmit }: {
  state: WizardState
  mode: "offer" | "listing"
  esignProvider: string | null
  esignMode: string | null
  esignScope: string | null
  esignIsDefault: boolean
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void
  busy: boolean
  onSubmit: () => void
}) {
  // E-SIGN AREA CHECK — for each in-app filled storage PDF, build the provider-agnostic anchor plan so
  // the agent can confirm each signature/initial area is set for the right party before sending.
  const [plans, setPlans] = useState<Record<string, AnchorPlanView>>({})
  const filledForms = state.filledForms ?? {}
  useEffect(() => {
    let cancelled = false
    for (const [ref, ff] of Object.entries(filledForms)) {
      if (!ff.filledPath || plans[ref]) continue
      setPlans(prev => ({ ...prev, [ref]: { loading: true } }))
      buildEsignAnchorPlanAction({ filledPath: ff.filledPath, provider: esignProvider }).then(res => {
        if (cancelled) return
        setPlans(prev => ({ ...prev, [ref]: res.success
          ? { loading: false, anchorCount: res.anchorCount, recipientRoles: res.recipientRoles, anchors: res.anchors, ambiguous: res.ambiguous, safe: res.safe, safetyViolations: res.safetyViolations }
          : { loading: false, error: res.error } }))
      }).catch(() => { if (!cancelled) setPlans(prev => ({ ...prev, [ref]: { loading: false, error: "anchor plan failed" } })) })
    }
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.filledForms, esignProvider])

  // THE PLACEMENT TRAVELS (lane 89A): whenever the plans or the agent's assignments change, the
  // provider-shaped tags are rebuilt into wizard state — the send carries them (submitForSignature /
  // sendListingAgreementForSignatureAction `tags`), so DocuSign's sender view opens with the fields
  // already on the right parties and an API send places them without the agent dragging tabs.
  useEffect(() => {
    const adapter = adapterFor(esignProvider)
    const anchors: EsignAnchor[] = []
    for (const [ref, p] of Object.entries(plans)) if (!p.loading && !p.error) anchors.push(...resolvedAnchors(p, state.anchorRoles?.[ref]))
    update("esignTags", anchorsForProvider(adapter, anchors))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans, state.anchorRoles, esignProvider])

  const setRole = (ref: string, fieldName: string, role: SignerRole | "") => {
    const forForm = { ...(state.anchorRoles?.[ref] ?? {}) }
    if (role) forForm[fieldName] = role; else delete forForm[fieldName]
    update("anchorRoles", { ...(state.anchorRoles ?? {}), [ref]: forForm })
  }

  const planEntries = Object.entries(plans)
  const providerWindow = providerWindowSend(state)
  const esignLabel = getCatalogEntry(esignProvider)?.label ?? esignProvider ?? "your e-sign provider"
  // The party choices offered for a field: the roles the wizard's signers actually hold (+ co-signers).
  const partyOptions: SignerRole[] = Array.from(new Set<SignerRole>([
    ...state.signers.map(s => s.role as SignerRole),
    ...(mode === "offer" ? (["buyer", "co_buyer", "agent", "listing_agent"] as SignerRole[]) : (["seller", "co_seller", "agent"] as SignerRole[])),
  ]))
  const partyLabel = (r: string) => ({ buyer: "Buyer", co_buyer: "Co-Buyer", seller: "Seller", co_seller: "Co-Seller", agent: "Agent", listing_agent: "Listing Agent" } as Record<string, string>)[r] ?? r

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">
        {mode === "offer" ? "Send for E-Sign" : "Send the Listing Agreement"}
      </h3>
      {mode === "listing" && (
        <p className="text-xs text-muted-foreground">
          Creates the draft this listing agreement attaches to and sends the filled agreement to the
          seller for signature. The listing goes live only after the signed agreement clears the
          compliance review of required documents, initials and signatures.
        </p>
      )}
      {/* HOW THIS SEND HAPPENS (lane 89A) — the e-sign window the owner described, per method. */}
      {providerWindow ? (
        <p className="text-xs text-muted-foreground">
          The forms you selected from {getCatalogEntry(providerWindow.provider)?.label ?? providerWindow.provider} were filled and sent for
          signature inside its window (the Complete step). Pressing the button records that send on this {mode === "offer" ? "offer" : "listing"}
          {providerWindow.envelopeId ? ` (envelope ${providerWindow.envelopeId})` : ""}; signed copies return through the provider connection.
        </p>
      ) : esignMode === "embedded_send" ? (
        <p className="text-xs text-muted-foreground">
          {esignLabel}{esignIsDefault ? " (the platform default)" : ""}{esignScope === "platform" ? " — sent through the platform's DocuSign account" : ""}: the next window opens
          {esignLabel}&apos;s sender view inside the platform with your signers as recipients and the fields below already placed. Confirm the
          customer&apos;s contact info and email, adjust where they sign on each saved form, then press Send there.
        </p>
      ) : getCatalogEntry(esignProvider)?.portalSend ? (
        <p className="text-xs text-muted-foreground">
          Google eSignature (your selection): the filled forms are placed in your Google Drive and open in a
          window beside this one — choose eSignature → Request signature there, add the signers and place
          the fields. Google has no API and does not allow its window inside another site, so that step happens in Drive.
        </p>
      ) : esignMode === "api_send" ? (
        <p className="text-xs text-muted-foreground">
          {esignLabel}: the packet is sent to your signers with the fields below placed for each party; anything left unassigned is placed in {esignLabel}.
        </p>
      ) : null}

      {planEntries.length > 0 && !providerWindow && (
        <div className="rounded-lg border p-4 space-y-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Where they sign</p>
            <p className="text-[11px] text-muted-foreground">Each saved form&apos;s signature, initial and date fields, and the party each one is set for. Change a party here; a field with no party is placed by hand in the e-sign window, never guessed.</p>
          </div>
          {planEntries.map(([ref, p]) => {
            const name = state.selectedForms.find(f => f.formRef === ref)?.name ?? "Form"
            const roles = state.anchorRoles?.[ref] ?? {}
            return (
              <div key={ref} className="text-xs space-y-1.5">
                {p.loading ? <span className="text-muted-foreground">Checking {name}…</span> : p.error ? (
                  <span className="text-muted-foreground">{name}: no fillable signature fields found — place the areas in the e-sign window.</span>
                ) : (
                  <>
                    <p>
                      <span className="font-medium">{name}</span>: {p.anchorCount ?? 0} area(s) set for {(p.recipientRoles ?? []).join(", ") || "signers"}.
                      {p.safe === false && <span className="text-destructive"> ⚠ placement issue — review.</span>}
                      {p.ambiguous && p.ambiguous.length > 0 && <span className="text-amber-700"> {p.ambiguous.filter(a => !roles[a.fieldName]).length} area(s) still need a party.</span>}
                      {p.safe === true && (!p.ambiguous || p.ambiguous.every(a => roles[a.fieldName])) && <span className="text-emerald-700"> ✓ all areas confirmed.</span>}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {(p.anchors ?? []).map(a => (
                        <label key={a.key} className="flex items-center justify-between gap-2 rounded border px-2 py-1">
                          <span className="truncate" title={a.fieldName}>{a.fieldName} <span className="text-muted-foreground">({a.type})</span></span>
                          <select className="h-6 rounded border border-input bg-background px-1 text-[11px]" value={roles[a.fieldName] ?? a.role} onChange={e => setRole(ref, a.fieldName, e.target.value as SignerRole)}>
                            {Array.from(new Set<string>([a.role, ...partyOptions])).map(r => <option key={r} value={r}>{partyLabel(r)}</option>)}
                          </select>
                        </label>
                      ))}
                      {(p.ambiguous ?? []).map(a => (
                        <label key={`amb-${a.fieldName}`} className={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${roles[a.fieldName] ? "" : "border-amber-300"}`} title={a.reason}>
                          <span className="truncate">{a.fieldName} <span className="text-muted-foreground">({a.type ?? "field"})</span></span>
                          <select className="h-6 rounded border border-input bg-background px-1 text-[11px]" value={roles[a.fieldName] ?? ""} onChange={e => setRole(ref, a.fieldName, e.target.value as SignerRole | "")}>
                            <option value="">Place by hand</option>
                            {partyOptions.map(r => <option key={r} value={r}>{partyLabel(r)}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )
          })}
          {(state.esignTags?.length ?? 0) > 0 && <p className="text-[11px] text-muted-foreground">{state.esignTags?.length} field placement(s) travel with the send.</p>}
        </div>
      )}

      <div className="rounded-lg border p-4 space-y-3 bg-muted/30">
        <div>
          <p className="text-xs text-muted-foreground">Property</p>
          <p className="text-sm font-medium">{state.propertyAddress}{state.propertyCity ? `, ${state.propertyCity}` : ""}{state.propertyState ? `, ${state.propertyState}` : ""}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Forms selected ({state.selectedForms.length})</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {state.selectedForms.map(f => (
              <Badge key={`${f.source}-${f.formRef}`} variant="secondary" className="text-xs">{f.name}</Badge>
            ))}
          </div>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Signers ({state.signers.filter(s => s.email).length})</p>
          <div className="space-y-0.5 mt-1">
            {state.signers.filter(s => s.email).map((s, i) => (
              <p key={i} className="text-xs">{s.name || "—"} · {s.email}</p>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-lg border p-4 space-y-2">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Providers</p>
        {state.legalFormsProvider && (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">Forms from:</Badge>
            <span className="text-sm capitalize">{state.legalFormsProvider}</span>
          </div>
        )}
        {providerWindow ? (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">Signatures via:</Badge>
            <span className="text-sm">{getCatalogEntry(providerWindow.provider)?.label ?? providerWindow.provider} (sent from its window)</span>
          </div>
        ) : esignProvider ? (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">Signatures via:</Badge>
            <span className="text-sm">
              {getCatalogEntry(esignProvider)?.label ?? esignProvider}
              <span className="text-xs text-muted-foreground">
                {esignScope === "platform" ? " · platform default (embedded)" : esignIsDefault ? " · default, your connection" : esignScope ? ` · your ${esignScope} setting` : ""}
              </span>
            </span>
          </div>
        ) : (
          <Alert className="py-2">
            <AlertCircle className="h-3 w-3" />
            <AlertDescription className="text-xs">
              No e-sign method available. The default is DocuSign (embedded in this window); connect your own DocuSign, Dotloop, SkySlope or
              Authentisign — or select Google eSignature — in{" "}
              <a href="/dashboard/settings/integrations" className="underline">Integrations</a>.
            </AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  )
}

// ─── PacketBanner — renders only when an AI-staged packet was preloaded ──────
// Shows: prefilled count, fields needing agent input, blocker/warning/info
// findings, addendum suggestions. PURELY ADDITIVE — does not affect any other
// step or interaction when documentId prop is omitted.

interface FieldAuditRow {
  fieldName:      string
  aiValue:        unknown
  aiSource:       string | null
  aiConfidence:   string | null
  agentOverrode:  boolean
  overrideReason: string | null
}

function auditValueText(v: unknown): string {
  if (v === null || v === undefined) return "—"
  if (typeof v === "string") return v
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  try { return JSON.stringify(v) } catch { return "—" }
}

function PacketBanner({
  packet,
  fieldAudit,
  fieldAuditError,
}: {
  packet: StagedPacket
  /** null = still loading; [] = loaded and empty. */
  fieldAudit?: FieldAuditRow[] | null
  fieldAuditError?: string | null
}) {
  const blockerCount = packet.findings.filter(f => f.severity === "blocker").length
  const warningCount = packet.findings.filter(f => f.severity === "warning").length
  const infoCount    = packet.findings.filter(f => f.severity === "info").length

  // The E&O half. The counts above come from the packet blob; these rows come
  // from the document_field_audit LEDGER, which is the record that survives the
  // deal — including which prefilled values the licensed agent overrode and why.
  const auditRows      = fieldAudit ?? []
  const overriddenRows = auditRows.filter(r => r.agentOverrode)
  const lowConfidence  = auditRows.filter(r => r.aiConfidence === "low" || r.aiConfidence === "medium")

  return (
    <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50/50 dark:bg-violet-950/20 p-4 space-y-3">
      <div className="flex items-start gap-2">
        <Sparkles className="h-4 w-4 text-violet-600 mt-0.5 shrink-0" />
        <div className="flex-1">
          <p className="text-sm font-semibold text-violet-900 dark:text-violet-100">
            AI-staged {packet.packetType} packet for {packet.state ?? "this state"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {packet.filledFieldsCount} fields prefilled
            {packet.highConfidenceCount > 0 && ` · ${packet.highConfidenceCount} high confidence`}
            {packet.mediumConfidenceCount > 0 && ` · ${packet.mediumConfidenceCount} need verification`}
            {packet.lowConfidenceCount > 0 && ` · ${packet.lowConfidenceCount} low confidence`}
          </p>
        </div>
      </div>

      {packet.agentMustComplete.length > 0 && (
        <div className="rounded border border-amber-200 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2">
          <p className="text-xs font-medium text-amber-900 dark:text-amber-100">
            You must complete:
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-200 mt-0.5">
            {packet.agentMustComplete.slice(0, 6).join(", ")}
            {packet.agentMustComplete.length > 6 && ` +${packet.agentMustComplete.length - 6} more`}
          </p>
        </div>
      )}

      {packet.findings.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium">
            Findings: {blockerCount > 0 && <span className="text-red-600">{blockerCount} blocker{blockerCount !== 1 ? "s" : ""}</span>}
            {blockerCount > 0 && (warningCount > 0 || infoCount > 0) && " · "}
            {warningCount > 0 && <span className="text-amber-700">{warningCount} warning{warningCount !== 1 ? "s" : ""}</span>}
            {warningCount > 0 && infoCount > 0 && " · "}
            {infoCount > 0 && <span className="text-blue-600">{infoCount} info</span>}
          </p>
          <ul className="space-y-1">
            {packet.findings.slice(0, 4).map((f, i) => (
              <li key={i} className="text-xs">
                <span className={
                  f.severity === "blocker" ? "text-red-600 font-medium"
                  : f.severity === "warning" ? "text-amber-700"
                  : "text-blue-700"
                }>
                  {f.severity === "blocker" ? "■" : f.severity === "warning" ? "▲" : "●"} {f.title}:
                </span>{" "}
                <span className="text-muted-foreground">{f.detail}</span>
                {f.recommendation && (
                  <span className="block ml-3 mt-0.5 text-muted-foreground italic">→ {f.recommendation}</span>
                )}
              </li>
            ))}
            {packet.findings.length > 4 && (
              <li className="text-xs text-muted-foreground italic ml-3">
                +{packet.findings.length - 4} more findings — review before approving
              </li>
            )}
          </ul>
        </div>
      )}

      {/* ── AI fill audit (document_field_audit) ───────────────────────────────
          The per-field E&O trail: what the AI put in each field, which intake
          answer it came from, how confident it was, and what the agent changed.
          Medium/low-confidence rows are listed first because those are the ones
          a licensed human is expected to verify before signing. */}
      {fieldAuditError && (
        <p className="text-xs text-red-600">
          AI fill audit unavailable — {fieldAuditError}
        </p>
      )}
      {!fieldAuditError && fieldAudit === null && (
        <p className="text-xs text-muted-foreground">Loading the AI fill audit…</p>
      )}
      {!fieldAuditError && fieldAudit !== null && auditRows.length > 0 && (
        <div className="space-y-1.5 border-t border-violet-200/70 pt-2.5">
          <p className="text-xs font-medium">
            AI fill audit: {auditRows.length} field{auditRows.length !== 1 ? "s" : ""} on record
            {overriddenRows.length > 0 && (
              <span className="text-amber-700"> · {overriddenRows.length} overridden by you</span>
            )}
            {lowConfidence.length > 0 && (
              <span className="text-muted-foreground"> · {lowConfidence.length} to verify</span>
            )}
          </p>
          <ul className="space-y-1">
            {[...lowConfidence, ...auditRows.filter(r => !lowConfidence.includes(r))]
              .slice(0, 8)
              .map((r, i) => (
                <li key={`${r.fieldName}-${i}`} className="text-xs">
                  <span className="font-medium">{r.fieldName}</span>
                  <span className="text-muted-foreground"> = {auditValueText(r.aiValue)}</span>
                  {r.aiConfidence && (
                    <span className={
                      r.aiConfidence === "low" ? " text-red-600"
                      : r.aiConfidence === "medium" ? " text-amber-700"
                      : " text-muted-foreground"
                    }>
                      {" "}({r.aiConfidence}{r.aiSource ? ` from ${r.aiSource}` : ""})
                    </span>
                  )}
                  {r.agentOverrode && (
                    <span className="block ml-3 text-amber-700">
                      → you overrode this{r.overrideReason ? `: ${r.overrideReason}` : ""}
                    </span>
                  )}
                </li>
              ))}
            {auditRows.length > 8 && (
              <li className="text-xs text-muted-foreground italic ml-3">
                +{auditRows.length - 8} more audited fields
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * WAVE 156 (156C): THE BROKERAGE'S PACKET FOR THIS DEAL — the ONE bundle (team › office › brokerage) for the state and kind, from
 * app/api/forms/directory (lib/forms/form-packet-bundles.ts resolveDealPacket). Each item shows its status; a required form the
 * brokerage holds no licensed file for says so, with where to fix it — it never pretends the form exists. Read-only here.
 */
function DealPacketPanel({ kind, stateCode }: { kind: "offer" | "listing"; stateCode: string }) {
  const [packet, setPacket] = useState<{ bundle: { name: string } | null; items: Array<{ itemId: string; name: string; required: boolean; status: string; recoverHref: string | null; source: string }>; missingRequired: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/forms/directory?kind=${kind}&state=${encodeURIComponent(stateCode)}`)
      .then(async (r) => { const j = await r.json(); if (!live) return; if (!r.ok) { setError(j?.error ?? "Your brokerage's packet could not be read."); return } setPacket(j) })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Network error") })
    return () => { live = false }
  }, [kind, stateCode])
  if (error) return <p className="text-xs text-destructive">{error}</p>
  if (!packet?.bundle) return null
  const label: Record<string, string> = { ready: "ready", replaced: "current revision", retired: "retired", license_expired: "license expired", not_configured: "not configured" }
  return (
    <div className="rounded-lg border p-3 space-y-2">
      <p className="text-sm font-medium">{packet.bundle.name}{packet.missingRequired > 0 ? ` — ${packet.missingRequired} required form(s) not available yet` : ""}</p>
      <ul className="space-y-1">
        {packet.items.map((i) => (
          <li key={i.itemId} className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate">{i.name}{i.required ? "" : " (optional)"}</span>
            <span className="flex items-center gap-2 shrink-0">
              <Badge variant={i.status === "ready" || i.status === "replaced" ? "secondary" : "destructive"} className="text-[10px]">{label[i.status] ?? i.status}</Badge>
              {i.recoverHref && <a href={i.recoverHref} className="underline text-muted-foreground">Request access / add licensed file</a>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** WAVE 156 (156C): the library row id of a REGISTERED packet path (`brokerage|teams/{owner}/packets/{rowId}/{file}.pdf`), else null. */
function packetRowIdOf(path: string): string | null {
  const m = /^(?:brokerage|teams)\/[0-9a-f-]{36}\/packets\/([0-9a-f-]{36})\/[^/]+\.pdf$/i.exec(path)
  return m ? m[1] : null
}

/**
 * WAVE 156 (156C): THE AI FORM READER, REVIEWABLE — app/api/forms/document-read (lib/forms/form-document-reader.ts). Shows what the
 * reader found in THIS form — fields, signature boxes, the legal description, governing clauses, requirements — each with the quote
 * it rests on. Nothing is applied: the agent reviews and fills (the CDA is refused by the reader — the agent fills the CDA).
 */
function FormReadButton({ packetId, formName, current, onApply }: { packetId: string; formName: string; current: Record<string, string>; onApply: (values: Record<string, string>) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ refused?: string; error?: string; structure?: { fields: string[] }; suggestions?: Array<{ kind: string; target: string; value?: string | null; evidence: { quote: string }; status?: string }>; notes?: string[] } | null>(null)
  // ROUND 2: the reviewer decides EACH suggestion; only accepted ones reach the Step 3 fill fields, and only on "Use accepted".
  const [decisions, setDecisions] = useState<Record<number, "accept" | "reject">>({})
  const [applied, setApplied] = useState<string | null>(null)
  async function read(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    setOpen(true)
    if (res || busy) return
    setBusy(true)
    try {
      const r = await fetch("/api/forms/document-read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ packet_id: packetId }) })
      setRes(await r.json())
    } catch (err) { setRes({ error: err instanceof Error ? err.message : "Network error" }) } finally { setBusy(false) }
  }
  function useAccepted(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation()
    // The accept step is lib/forms/form-read-apply.ts applyAcceptedSuggestions, run by the reader's own route (no client import —
    // this wizard is at the module budget): only the suggestions marked "accept" come back as fill values.
    void fetch("/api/forms/document-read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "apply", form_name: formName, fields: res?.structure?.fields ?? [], current, suggestions: res?.suggestions ?? [], decisions }) })
      .then(async (r) => {
        const out = await r.json()
        if (!r.ok || out.ok === false) { setApplied(out.refused ?? out.error ?? "Nothing was applied."); return }
        onApply(out.values)
        setApplied(out.applied.length ? `Put into the fill fields: ${out.applied.join(", ")} — review them in step 3.` : "Nothing accepted — nothing was filled.")
      })
      .catch((err) => setApplied(err instanceof Error ? err.message : "Network error — nothing was applied."))
  }
  const fillable = (s: { kind: string; value?: string | null }) => (s.kind === "field" || s.kind === "legal_description") && !!s.value
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="text-[11px] underline text-muted-foreground" onClick={read}>{busy ? "Reading…" : "AI read (review)"}</button>
      {open && res && (
        <span className="block max-w-sm text-[11px] text-muted-foreground mt-1">
          {res.refused ?? res.error ?? null}
          {(res.suggestions ?? []).slice(0, 20).map((s, i) => (
            <span key={i} className="block">
              {s.kind}: {s.target}{s.value ? ` = ${s.value}` : ""} — “{s.evidence.quote.slice(0, 120)}”
              {fillable(s) && (
                <span className="ml-1">
                  <button type="button" className={decisions[i] === "accept" ? "font-semibold underline" : "underline"} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setDecisions((d) => ({ ...d, [i]: "accept" })) }}>accept</button>
                  {" / "}
                  <button type="button" className={decisions[i] === "reject" ? "font-semibold underline" : "underline"} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setDecisions((d) => ({ ...d, [i]: "reject" })) }}>reject</button>
                </span>
              )}
            </span>
          ))}
          {(res.suggestions ?? []).some(fillable) && <button type="button" className="underline block mt-1" onClick={useAccepted}>Use accepted values in the fill</button>}
          {applied && <span className="block">{applied}</span>}
          {(res.notes ?? []).map((n, i) => <span key={`n${i}`} className="block italic">{n}</span>)}
        </span>
      )}
    </span>
  )
}

/** WAVE 156 (156C): where the provider-library walk stands — app/api/forms/provider-library/route.ts. */
interface ProviderDirectoryPage {
  /** The provider's own total for the query, when it reports one. */
  total: number | null
  /** The cursor the next "Load more" continues from; null once the provider is exhausted. */
  nextCursor: string | null
  completeness: string
  /** Provider form id → the tenant library source that already adopted it (shown once, labelled). */
  adopted: Record<string, string>
  refusal: string | null
  /** ROUND 2: where the seat fixes a provider refusal, and what the provider's published docs say about paging (verified or not). */
  refusalHref?: string | null
  paging?: { verified: boolean; note: string; source: string | null } | null
}

/** The married seller's other answer (wave 160, pilot A): the agent records that the spouse need not sign, with a reason. */
function SpouseJoinderAttest({ listingId, stateCode, onDone }: { listingId: string; stateCode: string; onDone: () => void }) {
  const rule = SPOUSAL_JOINDER_STATES[stateCode.trim().toUpperCase()]
  // dower states take no statement; "not married" stays, to fill in an unknown marital status
  const facts = Object.entries(SPOUSE_JOINDER_FACTS).filter(([key, f]) => !rule || (rule.trigger === "dower" ? key === "unmarried" : f.triggers.includes(rule.trigger)))
  const [reason, setReason] = useState("")
  const [statedBy, setStatedBy] = useState("")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  async function record() {
    setBusy(true)
    const r = await attestSpouseJoinderAction({ listingId, fact: reason, statedBy })
    setBusy(false)
    if (r.success) onDone()
    else setFailed(r.error ?? "That was not recorded.")
  }
  return (
    <div className="mb-4 space-y-2 rounded-lg border p-3">
      <label className="block text-sm font-medium" htmlFor="spouse-joinder-reason">About a spouse signing: the fact that removes the requirement (or add the spouse as a signer)</label>
      <select id="spouse-joinder-reason" className="w-full rounded-md border bg-background p-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">Choose the fact</option>
        {facts.map(([key, f]) => <option key={key} value={key}>{f.label}</option>)}
      </select>
      <input aria-label="Who stated this fact" placeholder="Who stated it (blank means the seller)" className="w-full rounded-md border bg-background p-2 text-sm" value={statedBy} onChange={(e) => setStatedBy(e.target.value)} />
      {rule && !rule.verified && <p className="text-xs">Rule not yet confirmed by counsel.</p>}
      <Button size="sm" variant="outline" disabled={!reason || busy} onClick={record}>I attest the seller told me this</Button>
      {failed && <p className="text-xs text-destructive">{failed}</p>}
    </div>
  )
}

