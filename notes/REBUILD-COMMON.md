# Rebuild after the container change (2026-12-30)

## What happened

The session moved to a new machine. Everything on the old one is gone:
- every lane worktree and every lane commit, because none was pushed;
- the old scratchpad: tracker, briefs, saved reviews, probes, renders, narration and screenshots.

What survived:
- the certified tree (8d8b12aed, CODE GREEN of fcb940be8);
- the m1596 migration file;
- the live database. Every applied migration is in the repo, so you have nothing to re-apply.

Your context holds a summary of your lane's work. That summary is the spec.

## Your lane now
- **Worktree:** `/tmp/claude-0/s/693151051605/scratchpad/lanes/<lane>`, on branch `w160-<lane>`, at `7bdd21065`. That commit is the certified tree plus m1596 plus the owner's award-scale rule in CLAUDE.md §9. `node_modules` is a symlink.
- **Read first** (in `/tmp/claude-0/s/693151051605/scratchpad/keep/notes/`):
  - `RULINGS.md`. It has every owner ruling, including three that may be new to you: national scope, Active Under Contract, and one STOP vocabulary.
  - `AUTONOMY-LOOP-RULES.md`.
- **Paths:**
  - Run tsx under `flock /tmp/claude-0/s/693151051605/scratchpad/TSX.lock env NODE_OPTIONS=--max-old-space-size=6144 npx tsx <file>`.
  - Run any dev server, capture or render under `flock /tmp/claude-0/s/693151051605/scratchpad/SCREEN.lock`.
  - Artifacts go to `/tmp/claude-0/s/693151051605/scratchpad/keep/artifacts/<lane>/`.

## How to rebuild
1. Rebuild every round of your lane in order, including every fix an independent review asked for and every loop you added.
   - Where you hold the exact edit, re-apply it.
   - Where you hold only a summary, re-derive it from today's code and the rule. Never trust a remembered line number.
2. Commit at the end of each round, with the standard trailer. Then run `/tmp/claude-0/s/693151051605/scratchpad/backup.sh`.
   - Never sit on more than about 30 minutes of uncommitted work. The backup also runs itself every 20 minutes and captures uncommitted files.
3. Then finish the round you were on when the machine changed (your message names it).
4. Re-run your guards one at a time under the lock. Show each new guard red at `7bdd21065` with its positive control.
5. Never push, never run `npm run guard` or type-check, never edit `/home/user/v0-Vip-Re-OS-V1`.

## Reply (under 200 words)
- The commit SHA for each round.
- What you could NOT rebuild faithfully from your context, so the reviewer checks it first.
- The open-loop ledger items for the integrator.
- Your guard result lines.

## Test runner (2026-12-30, replaces TSX.lock)
The single TSX.lock queued 7 runs, about 30 minutes per test. Use `$S/run-tsx.sh <command>` (3 slots), with `NODE_OPTIONS=--max-old-space-size=4096` by default. Run only the lane guard plus the guards covering changed files. Type-check and the full chain stay integrator-only and run ALONE, with all lanes idle. Renders still go through SCREEN.lock.
## Credit discipline (owner, 2026-12-30: "we are wasting my credits/tokens")
- No new lanes (AP, COMMS-X, NAT-2) until the current lanes are integrated, chained and pushed.
- Each lane finishes its current round, gets one independent review, and is then INTEGRATED, unless a P1 remains.
- Bank progress in PR #52 sooner: integrate in batches as lanes pass.

## Credit rule (owner, 2026-12-30 14:45Z: "running low on weekly credits... keep them low while not interfering with complexity, functionality and higher goals")
- At 13:3xZ all 12 agents hit the 5-hour usage limit together (reset 14:40Z). Cause: 12 agents running at once.
- At most 3 agents run at once. Resume parked lanes in queue order. Every resume message asks for a lean run and a report under 250 words.
- Reviews: one focused reviewer per lane round, run serially. A review is only launched once a lane says it is done.
- Queue after wave 1 (PB, F7, LP1): F6 r5 review, LP2 r9 review, then NAT r4B, ADS r7, LVL r5, LVC r6/r7, PA, then the PUB r2 re-review.
