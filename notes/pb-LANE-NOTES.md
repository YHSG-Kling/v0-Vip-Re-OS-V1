# Pilot B lane notes (branch w160-pb)

## CAPACITY NOTE: personal video for a contact when there is no avatar (not built)

Exists
- Consent gate: `lib/did/avatar-consent-gate.ts`, enforced in `lib/providers/dispatch.ts` (~2417; expressive avatars at create-avatar).
- Welcome facts from records only: `lib/contact-promotion/welcome-situation.ts`, `welcome-avatar-video.ts`, into `lib/video/intro-video-reactor.ts`.
- With no voice or no consented photo/video there is no video block; the welcome email and portal card ship as text.
  Buyer reel delivery sends text and the reel link; winback runs through `health-lifecycle-runner`.

Missing
- A fallback video: brokerage logo plus the agent's own voice. It needs voice-clone consent. Without that, a text card stays.

Would plug in
- `intro-video-reactor`'s "agent voice/avatar profile not configured" branch (~line 587) and
  `welcome-avatar-video`'s `agent_not_video_ready` result.

## Existing guard files changed in r11-r13 (4fa385389..35c3389c2), for the reviewer

| File (scripts/) | Before | After | Label | What still bites |
|---|---|---|---|---|
| avatar-pipeline-hardening-simulator.ts | talking head fade on a private `avatarOpacity` | the shared AvatarPIP mount over BODY plus `avatarPipWindowFade` in the component | RULE MOVED BY THE OWNER (one narrator component) | the overlong-clip and no-measurement fade cases |
| same | explainer mount `size: 360, position: "top-left"` | `size: \d+`, no position | RULE MOVED BY THE OWNER (circle at the bottom) | still requires exactly one mount; placement held by pilot-b section y with a planted overlap |
| same, and remotion-asset-math-simulator.ts | `avatarPipWindowFade(d, start, end, fps)` | `(d, start, windowFrames, fps)` | WORDING MOVED (signature); same windows, same expected values | the existing expected values |
| body-visual-model-guard.ts | `position` / `size * KEYED_SCALE` | `narratorCorner` / `narratorBoxSize` | RULE MOVED BY THE OWNER | literal `top: 32` / `bottom: 64` still refused |
| partners-meeting-reel-simulator.ts | five checks on a private AvatarPIP | four on the shared component, adds "keeps no private copy" | RULE MOVED BY THE OWNER, stricter | a private `const AvatarPIP` fails it |
| remotion-setup-guard.ts | no deprecated-API check | scan plus drift against installed `.d.ts` | stricter | two planted controls (positive; comment/string negative) |
| same | Img `cancelRender` premise for `onError` | also accepts `onImageError` | WORDING MOVED | still requires the onError branch, cancelRender and the message |
| video-assembly-simulator.ts | EHO via `EqualHousingMark` badge | via `<EndCard>` band | RULE MOVED BY THE OWNER (nothing mid-frame) | fails without EndCard or without the text in it |
| same | trim control specimen `trimAfter` | `durationInFrames` | WORDING MOVED | the specimen is itself the control |
| video-hook-window-guard.ts | footer spreads the disclosure helper | its own helper, or `<EndCard>` | RULE MOVED BY THE OWNER (one end card) | added CONTROL: neither is refused |
| video-qr-simulator.ts | composition mounts `<QrOutroBadge>` | itself, or `<EndCard qrCodeDataUrl>` | RULE MOVED BY THE OWNER | added CONTROL: EndCard without the QR prop is not counted |
| wave159-retrospective-maturity.ts | "Remotion Lambda" | "Remotion on Vercel" | WORDING MOVED (owner) | unchanged assertions |
| wave159-zv-guard.ts | Z17 long outro: PhotoWalkthroughReel, 3 s | ProductPromoReel, 4 s | FIXTURE MOVED | the negative case still must be refused |

The controls named for the first, third and twelfth rows are the guards' existing cases; they were run green, not re-mutated.

## r15 not covered
- A raw D-ID clip delivered without a Remotion composition carries no burned-in label.

## r14/r15 control repointed
- wave160-pilot-b-guard.ts, control r on shotCutFrames: specimen line moved from `s.at <= at` to `s.at <= at + 4` (WORDING MOVED; same mutation, `out.push(0)`; run by hand, 2 checks red).
