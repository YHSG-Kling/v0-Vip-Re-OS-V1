'use client';

import { useEffect, useState } from 'react';
import { listEmailTemplates } from '@/app/actions/settings/list-email-templates';
import { EmailTemplateEditor } from '@/app/components/settings/EmailTemplateEditor';
import { SettingsCard } from '@/app/components/settings/SettingsCard';
import { AlertTriangle, Eye, Mail } from "lucide-react"

// TOMBSTONE: app/settings/email-templates/template-preview.tsx merged here (its one importer); this file is the survivor.
/**
 * Template preview — walkthrough [35]: "Email templates: very basic forms to create
 * template and no place to view them."
 *
 * A list of names is not viewing a template. What a broker needs to see before this
 * goes to a client is the rendered email — subject and body with the merge tokens
 * resolved — and, more importantly, whether any token WON'T resolve.
 *
 * That last part is the real failure mode. Merge tokens are `{{token}}` throughout this
 * codebase (connector-probe, ai-newsletter, creative-playbooks all use the same shape).
 * A token in the body that isn't declared in the template's `variables` gets no value at
 * send time, so the client receives the literal text "Hi {{first_name}}". This panel
 * finds those before they ship rather than after.
 */

const TOKEN_RE = /\{\{(\w+)\}\}/g

// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function extractTokens(text: string): string[] {
  const out = new Set<string>()
  for (const m of (text ?? "").matchAll(TOKEN_RE)) out.add(m[1])
  return [...out]
}

/** Resolve declared variables to sample values; anything undeclared stays flagged. */
function render(text: string, samples: Record<string, string>): string {
  return (text ?? "").replace(TOKEN_RE, (whole, key: string) =>
    key in samples ? samples[key] : whole,
  )
}

function TemplatePreview({
  subject,
  body,
  variables,
}: {
  subject: string
  body: string
  variables: unknown
}) {
  // `variables` is jsonb — it may be an array of names, or an object of name→sample.
  // Accept both rather than assuming one and rendering nothing for the other.
  const samples: Record<string, string> = {}
  const declared = new Set<string>()
  if (Array.isArray(variables)) {
    for (const v of variables) {
      const name = String(v)
      declared.add(name)
      samples[name] = `[${name}]`
    }
  } else if (variables && typeof variables === "object") {
    for (const [k, v] of Object.entries(variables as Record<string, unknown>)) {
      declared.add(k)
      samples[k] = v == null || String(v).trim() === "" ? `[${k}]` : String(v)
    }
  }

  const used = [...new Set([...extractTokens(subject), ...extractTokens(body)])]
  const undeclared = used.filter(t => !declared.has(t))
  const unused = [...declared].filter(d => !used.includes(d))

  return (
    <div className="rounded-lg border bg-white">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <Eye className="h-4 w-4 text-gray-500" />
        <span className="text-sm font-medium text-gray-900">Preview</span>
        <span className="ml-auto text-xs text-gray-500">
          {used.length} merge {used.length === 1 ? "field" : "fields"}
        </span>
      </div>

      {undeclared.length > 0 && (
        <div className="border-b bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {undeclared.length === 1 ? "This field isn't" : "These fields aren't"} defined on the
              template, so {undeclared.length === 1 ? "it" : "they"} will send as literal text:{" "}
              <span className="font-mono">{undeclared.map(t => `{{${t}}}`).join(" ")}</span>
            </span>
          </p>
        </div>
      )}

      {unused.length > 0 && (
        <div className="border-b bg-gray-50 px-4 py-2 text-xs text-gray-600">
          Defined but never used in this template:{" "}
          <span className="font-mono">{unused.join(", ")}</span>
        </div>
      )}

      <div className="space-y-3 px-4 py-3">
        <div className="flex items-start gap-2">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
          <div className="min-w-0">
            <p className="text-xs text-gray-500">Subject</p>
            <p className="break-words font-medium text-gray-900">
              {render(subject, samples) || <span className="text-gray-500">(no subject)</span>}
            </p>
          </div>
        </div>
        <div className="rounded border bg-gray-50 p-3">
          {/* Rendered as TEXT, never dangerouslySetInnerHTML — this body is
              broker-authored content and a preview must not execute it. */}
          <pre className="whitespace-pre-wrap break-words font-sans text-sm text-gray-800">
            {render(body, samples) || "(empty body)"}
          </pre>
        </div>
      </div>
    </div>
  )
}


export default function EmailTemplatesPage() {
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // The template currently open in the editor. null = "new template" mode.
  const [selected, setSelected] = useState<any | null>(null);

  const loadTemplates = async () => {
    try {
      setLoading(true);
      const data = await listEmailTemplates();
      setTemplates(data);
    } catch (err) {
      setError('Failed to load email templates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  if (error) {
    return <div className="text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Email Templates</h1>
          <p className="text-gray-600 mt-2">Create and manage email templates</p>
        </div>
        {selected && (
          <button
            onClick={() => setSelected(null)}
            className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-gray-50"
          >
            + New template
          </button>
        )}
      </div>

      {/* Editor: create mode when nothing selected, edit mode when a row is
          clicked. key forces a fresh init from the selected template's fields.
          Clears the selection on save so the list re-shows the create form. */}
      <EmailTemplateEditor
        key={selected?.id ?? 'new'}
        template={selected ?? undefined}
        onSuccess={() => { setSelected(null); loadTemplates(); }}
      />

      {/* Walkthrough [35] "no place to view them" — a name list is not viewing a
          template. This renders the selected template as the email it will send, and
          flags merge fields that would reach a client unresolved. */}
      {selected && (
        <TemplatePreview
          subject={selected.subject ?? ''}
          body={selected.body ?? ''}
          variables={selected.variables}
        />
      )}

      {loading && (
        <p className="text-sm text-gray-500">Loading your templates…</p>
      )}

      {!loading && templates.length === 0 && (
        <SettingsCard title="Existing Templates">
          <p className="text-sm text-gray-600">
            No templates yet — the form above creates your first one. Saved templates appear
            here, and clicking one opens it with a live preview.
          </p>
        </SettingsCard>
      )}

      {!loading && templates.length > 0 && (
        <SettingsCard title="Existing Templates">
          <div className="space-y-1">
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => setSelected(template)}
                className={`w-full flex justify-between items-center p-2 border-b text-left rounded hover:bg-gray-50 transition-colors ${
                  selected?.id === template.id ? 'bg-blue-50' : ''
                }`}
              >
                <div>
                  <p className="font-medium text-gray-900">{template.name}</p>
                  <p className="text-sm text-gray-600">{template.template_type}</p>
                </div>
                <span className={`text-xs px-2 py-1 rounded ${
                  template.is_active
                    ? 'bg-green-100 text-green-800'
                    : 'bg-gray-100 text-gray-800'
                }`}>
                  {template.is_active ? 'Active' : 'Inactive'}
                </span>
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-2">Click a template to view and edit it.</p>
        </SettingsCard>
      )}
    </div>
  );
}
