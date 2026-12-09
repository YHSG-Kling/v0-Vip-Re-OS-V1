// lib/kernel/machine-task-sources.ts
//
// Wave 159 round Y review (C1): TASK SOURCES WHOSE `description` COLUMN IS MACHINE STATE, NOT PROSE.
//
// A `tasks` row normally carries a human's words in `description`, and the generic task editor (app/actions/tasks.ts
// updateTask) lets any brokerage seat rewrite it. Two sources keep a JSON document there instead, and the code that reads it
// trusts it:
//   · "coaching_moment" — lib/kernel/agent-coaching.ts MomentState (grants a mentor may read a client through, completedAt, the
//     recorded mentor, the matched course). Also sealed with an HMAC there, so a write that bypasses this list is still not read.
//   · "ai_callback"     — lib/ai-isa/callback-task.ts CallbackNote (the dispatch cron's schedule, lead id, attempt count).
// The survivor for "which sources are machine-owned" is this list; a generic task writer asks it before touching `description`.
// (Not a "use server" file, so the list and the predicate may be exported as plain values.)

export const MACHINE_STATE_TASK_SOURCES: readonly string[] = ["coaching_moment", "ai_callback"]

export function isMachineStateTaskSource(source: unknown): boolean {
  return typeof source === "string" && MACHINE_STATE_TASK_SOURCES.includes(source)
}
