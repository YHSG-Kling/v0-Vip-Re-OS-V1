# Retired: Remotion on AWS Lambda

Retired 2026-12-31. Owner: "we don't use aws, we use supabase storage on vercel". This file described a deployment that was never run.

The real render path:

- Vercel route handlers under `app/api/internal/remotion/` (`render-composition`, `render-just-listed`, `render-newsletter-video`) call `@remotion/renderer`.
- The browser is `@sparticuz/chromium-min`, resolved in one place, `lib/remotion/chromium-executable.ts`, with `chromiumOptions.gl: "swangle"` (no GPU).
- Output is saved to Supabase Storage.
