'use client';

// WAVE 157 (lane 157R.1, owner ruling D03): where the brokerage's state is edited (the Brokerage Info card), say when its sources
// disagree — the canonical value (the account record), each disagreeing value and where it came from — and offer ONE action that
// makes the workspace settings agree with the account record (alignBrokerageStateSettingsAction; the account record is never
// changed by it). Renders nothing when the sources agree.

import React, { useEffect, useState, useTransition } from 'react';
import {
  getBrokerageStateAgreementAction,
  alignBrokerageStateSettingsAction,
  type BrokerageStateAgreement,
} from '@/app/actions/settings/global-settings-actions';

export function BrokerageStateAgreementNotice({ canEdit }: { canEdit: boolean }) {
  const [agreement, setAgreement] = useState<BrokerageStateAgreement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const load = () => {
    getBrokerageStateAgreementAction().then((r) => {
      if (r.ok) setAgreement(r.agreement);
      else setMessage(r.error);
    });
  };
  useEffect(load, []);

  if (!agreement || (!agreement.inconsistent && !agreement.flag)) {
    return message ? <div className="text-sm text-amber-800">{message}</div> : null;
  }

  return (
    <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-lg text-sm space-y-2" data-testid="brokerage-state-agreement">
      <p className="font-medium">
        {agreement.state
          ? `Your brokerage's state is ${agreement.state} (from ${agreement.source === 'brokerage_record' ? 'Brokerage Info' : 'workspace settings — not yet verified on the account'}).`
          : 'Your brokerage has no single state on file.'}
      </p>
      {agreement.candidates.length > 0 && (
        <ul className="list-disc pl-5">
          {agreement.candidates.map((c) => (
            <li key={c.source}>
              {c.label}: <span className="font-mono">{c.value}</span>
            </li>
          ))}
        </ul>
      )}
      {agreement.flag && <p>{agreement.flag}</p>}
      <p className="text-xs">
        Forms and settlement use each deal&rsquo;s property state; where a deal has none, the state above is used and labelled.
      </p>
      {agreement.canAlign && canEdit && (
        <button
          type="button"
          disabled={pending}
          className="px-3 py-1.5 rounded-md bg-amber-600 text-white disabled:opacity-60"
          onClick={() =>
            start(async () => {
              const r = await alignBrokerageStateSettingsAction();
              setMessage(r.ok ? `Workspace settings now use ${r.state}.` : r.error ?? 'Nothing was changed.');
              load();
            })
          }
        >
          Make the workspace settings use {agreement.state}
        </button>
      )}
      {message && <p>{message}</p>}
    </div>
  );
}
