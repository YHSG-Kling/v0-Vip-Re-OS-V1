# Lane PUB brief (2026-12-30): social publishing tells the truth

Split out from F5, whose publishing half was lost in the container change and not rebuilt.

Surviving fragments of the old F5 work are in `keep/artifacts/ads/recovered/`. They are command/output pairs; `33.cmd` mentions the publisher. Use them as hints only, and re-derive everything from today's code.

## Setup
- **Worktree:** `/tmp/claude-0/s/693151051605/scratchpad/lanes/pub`
- **Branch:** `w160-pub` at `7bdd21065`
- **Read first:** `keep/notes/REBUILD-COMMON.md` for the working rules. Ignore its "rebuild" part. Then read `RULINGS.md`, `AUTONOMY-LOOP-RULES.md` and CLAUDE.md.
- **Lane boundary:** `lib/ads/**` belongs to lane ads. This lane owns `lib/social/publisher.ts`, the social connectors and their publish routes.

## The rule
A post either goes out as the user made it, or it is refused with the reason. Never report success for a post the provider changed or dropped.

## Items
Verify each with a probe that is red at `7bdd21065` before fixing it. If a defect turns out not to be real, mark it NOT REAL with file:line.

1. **X/Twitter** (`publisher.ts:262-277`) drops media but still returns success. Upload the media through the media endpoint and attach its ids. If that fails, refuse; never post text-only as a success.
2. **Instagram video** is sent as `image_url` only (`:219`). Use the Reels/video container flow, poll the container status, then publish. A failure refuses.
3. **Facebook** sends all media to `/photos` (`:198`). Send video to the video endpoint and multiple images as one multi-photo post.
4. **LinkedIn** passes a raw URL where an asset id is needed (`:237-251`). Register the upload, upload the media, then post with the asset URN.
5. **Carousel:** no channel supports one. Add carousels where the provider supports them (IG, FB, LinkedIn multi-image). Where it doesn't, refuse with the reason; never silently post one image.
6. **TikTok, Google Business Profile and podcast:** the old F5 had fixes here. Read each publish path and apply the same rule.
7. **Provider docs:** check each API shape against current provider docs. Use Context7 or official docs, and cite the doc URL in a comment next to each call.

## Cross-cutting requirements
- **Retry and idempotency:** a duplicate publish callback or retry never double-posts. Key on (post, channel, attempt).
- **Partial failures:** a post going to several channels reports each channel's result. One failure never reads as all-success.
- **Tenancy:** the tenant comes from the session, and connection tokens are never borrowed across tenants or seats.
- **Fair housing:** the existing compliance gate still runs before publish. Do not bypass it.
- **Sandbox only:** no live posts. Prove everything with mocked provider responses (SIMULATED), including the provider's error shapes.

## Proof
- Add `scripts/wave160-pub-guard.ts`, with every case red at `7bdd21065` and a positive control for each.
- Run the existing publishing and social guards you touch.

## Reply
Under 200 words: one line per item (REAL / NOT REAL, SHA, file:line), the guard lines, and the open-loop items.
