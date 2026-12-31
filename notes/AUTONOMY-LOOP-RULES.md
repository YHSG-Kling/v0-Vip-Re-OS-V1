# Autonomy loop rules (owner 2026-12-30)

The owner asked: "don't forget to add autonomy features and loops which should be already in the code using your expertise in autonomous loops and agentic ai os system engineering".

Every loop a lane adds follows all ten rules.

1. **Existing machinery only.** Use what is already there:
   - schedules: `lib/kernel/cron-dispatch.ts` and `vercel.json`;
   - reactions: `lib/kernel/event-reactor.ts`;
   - spend: `lib/kernel/autonomy-budgets.ts` (`consumeAutonomyEnvelope`);
   - decisions: `lib/kernel/approval-authority.ts`;
   - human queue: `lib/kernel/exception-center.ts`;
   - self-heal: `lib/kernel/self-heal-ledger.ts`;
   - evidence: `withActionLedger` (`lib/kernel/action-ledger.ts`);
   - approval push: the approval-push route;
   - domains: `MAINTENANCE_DOMAINS` (`lib/kernel/manager-registry.ts`).

   No new scheduler, queue or notifier.
2. **Protective vs risk-raising.** A protective action (pause, hold, stop offering, refuse) may run without a person. A risk-raising action (spend more, send, release, launch) is proposed for approval by the seat that owns the money or the relationship.
3. **Idempotent.** Each step has a dedupe key of (entity, stage, period). A duplicate tick or callback changes nothing and sends nothing twice.
4. **Fail closed.** An unreadable read refuses and escalates "could not check". It never reads as "all clear" and never acts as if it had checked.
5. **Bounded.** Retries, re-schedules and proposal lifetimes have caps and expiry. An expired request closes with a reason; it is never approved by silence.
6. **Time-bound escalation.** If nobody acts, escalate one level at a stated time, once per stage: owner, then supervisor, then platform where that applies.
7. **Tenant autonomy setting.** Respect the tenant's AI/autonomy switch. With AI off, the loop still observes and notifies, executes nothing AI-authored, and says so. A protective billing or compliance hold is not an AI action and still runs.
8. **Close and record.** Every step writes a ledger row: who or what initiated it, why, the evidence, the policy that permitted it, the tool, the provider, the cost and the result. The loop closes on completion, refusal-with-reason or expiry.
9. **Register.** Add a `MAINTENANCE_DOMAINS` row and an open-loop ledger item. The ledger guard accepts only waves 142–147 today, so give the integrator the items; do not edit that guard.
10. **Proof (SIMULATED).** Prove the loop with:
    - one full journey;
    - the adverse cases: wrong seat, unreadable read, duplicate tick, expired request, AI off;
    - a positive control that goes red on the base commit;
    - evidence labels.
