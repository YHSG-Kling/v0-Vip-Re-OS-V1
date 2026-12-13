import type { NextConfig } from 'next'
import { withWorkflow } from 'workflow/next'

// Route tree uses [id] as the universal dynamic segment throughout app/dashboard/**
// Widget CORS headers applied to /widget/* iframe pages and /api/widget/* routes.
// X-Frame-Options is intentionally omitted so any brokerage site can embed the iframe.
// Content-Security-Policy frame-ancestors '*' achieves the same for modern browsers.
const WIDGET_HEADERS = [
  // Allow cross-origin embedding
  { key: 'Content-Security-Policy',   value: "frame-ancestors *; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src * data:; connect-src *" },
  // Allow cross-origin API calls from the embedded iframe
  { key: 'Access-Control-Allow-Origin',  value: '*' },
  { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
  { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
  // Prevent browser from caching widget loader scripts
  { key: 'Cache-Control', value: 'no-store, max-age=0' },
]

const nextConfig: NextConfig = {
  typescript: {
    // Type-checking is owned by the dedicated `npm run type-check` (tsc --noEmit)
    // step that runs FIRST in the guards CI workflow (a required, passing gate).
    // `next build` re-runs tsc a second time during the "Running TypeScript"
    // phase, which OOMed the build (JS heap exhausted at 8 GB on a large app) —
    // redundant work that also blocked the build. Skipping the in-build check
    // lets the build own what only IT can validate (compile + RSC/client
    // boundaries + bundling + static generation — the layer tsc can't see) while
    // type errors stay gated by the standalone tsc job. Both guarantees kept.
    ignoreBuildErrors: true,
  },
  async headers() {
    return [
      {
        // Wave 143 (lane 143H, security-review pre-deploy checklist "Security Headers"): the two
        // response headers that are safe on EVERY path and change no behaviour for a correct response.
        //   · X-Content-Type-Options: nosniff — a browser never reinterprets a response's MIME type.
        //   · Referrer-Policy: strict-origin-when-cross-origin — the browsers' own default, made explicit
        //     so a tenant site, a portal link and a magic link never leak a path across origins.
        // DELIBERATELY NOT HERE (each is a decision, not a default; see PRODUCTION-ARCHITECTURE.md §15):
        //   · framing — per-tenant frame-ancestors / X-Frame-Options are set by proxy.ts (embed allowlist);
        //   · HSTS — set by the Vercel edge as a platform default (the activation checklist VERIFIES it with
        //     `curl -sI`, it is not assumed); includeSubDomains from this app on a TENANT's custom domain
        //     would be this app deciding the HSTS scope of someone else's DNS zone;
        //   · a site-wide CSP — the dashboard inlines scripts/styles; a CSP that does not break it needs a
        //     nonce rollout (report-only first), which is a release decision, not a header line.
        // Headers from the more specific /widget rules below are merged by Next (different keys).
        // The source is spelled '/(.*)' (the form Next's own security-headers guide uses) and NOT '/:path*':
        // scripts/dangling-link-sweep.ts reads EVERY `source:` in this file as a redirect source, and
        // `/:path*` would make it read every path as "served by a config redirect" (its own positive
        // control "an alias no page or config redirect serves is caught" goes red). That conflation of
        // headers() with redirects() is a latent defect in the sweep (lane 143H notes, Outside-lane).
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy',         value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        // iframe widget pages — allow embedding from any origin
        source: '/widget/:path*',
        headers: WIDGET_HEADERS,
      },
      {
        // widget API routes — CORS so the embedded iframe can POST
        source: '/api/widget/:path*',
        headers: WIDGET_HEADERS,
      },
    ]
  },
  async redirects() {
    return [
      // Unified CRM: every contact lives under /crm/contacts/[id]. Old URLs
      // (saved bookmarks, voice-cockpit email links sent before the cutover,
      // /dashboard/contacts legacy links) redirect permanently to the new
      // canonical path so nothing 404s.
      {
        source:      '/contacts',
        destination: '/crm',
        permanent:   true,
      },
      {
        source:      '/contacts/:path*',
        destination: '/crm/contacts/:path*',
        permanent:   true,
      },
      {
        source:      '/dashboard/contacts',
        destination: '/crm',
        permanent:   true,
      },
      {
        source:      '/dashboard/contacts/:path*',
        destination: '/crm/contacts/:path*',
        permanent:   true,
      },
    ]
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'zustand'],
    // Server Actions default to a 1MB request body — a base64-encoded PDF (~+33%)
    // caps real uploads at ~750KB, so CDA templates + brokerage commission-agreement
    // forms (uploadCdaTemplateFile / uploadCommissionAgreementFormAction, which send
    // the PDF as base64 through a Server Action) would fail for ordinary multi-page
    // documents. Raise the ceiling to cover typical real-estate paperwork.
    serverActions: {
      bodySizeLimit: '8mb',
    },
    // Cap Turbopack's compile-time memory. `next build` uses Turbopack (Rust),
    // which holds compile state in NATIVE memory; on this large app it climbed
    // to the full 16 GB of a standard CI/build container and the VM was killed
    // ~4 min into compile ("runner received a shutdown signal" — a memory kill,
    // not a code error). This is a soft target (bytes) that makes Turbopack GC
    // more aggressively so total RSS stays well under the ceiling. Applies to
    // CI AND Vercel identically — the production build is memory-bounded
    // everywhere. Raise if a genuinely larger working set errors; lower if a
    // smaller build container (e.g. 8 GB) still gets killed.
    turbopackMemoryLimit: 8 * 1024 * 1024 * 1024, // 8 GB (dev only — build now uses webpack)
    // The PRODUCTION BUILD runs on webpack (`next build --webpack`), not
    // Turbopack. Turbopack's native compiler climbed to the full 16 GB of a
    // standard build container and the VM was killed ~5 min into compile — even
    // with turbopackMemoryLimit set (it's a soft cache target; the non-evictable
    // working set for an app this large still blew the ceiling). Webpack holds
    // the graph in the V8 heap (bounded + GC'd) and builds in worker processes —
    // memory-predictable, and the mature path this app used before Next 16 made
    // Turbopack the default. These two flags are the memory levers:
    webpackMemoryOptimizations: true, // drop retained caches → lower peak heap
    // ── webpackBuildWorker: ON, and the comment that used to sit here was wrong ──
    //
    // What stood here said: "webpackBuildWorker was tried but spawns one worker
    // PER CORE; on a 16 GB CI runner their combined footprint OOMed the
    // container." That is NOT what this flag does in the installed Next
    // (16.2.7), and the mistake is worth naming because it is what kept the
    // build in its single-heap configuration while compile demand grew into the
    // ceiling documented in .github/workflows/build.yml.
    //
    // READ THE SOURCE, not the folklore — node_modules/next/dist/build/
    // webpack-build/index.js, webpackBuildWithWorker():
    //
    //     const ORDERED_COMPILER_NAMES = ['server', 'edge-server', 'client']
    //     for (const compilerName of compilerNames) {
    //       const worker = new Worker(join(__dirname, 'impl.js'), {
    //         numWorkers: 1, ...                     // ← ONE worker
    //       })
    //       const curResult = await worker.workerMain({ ... })   // ← awaited
    //       await worker.end()   // "destroy worker so it's not sticking around
    //                            //  using memory"  (their comment)
    //     }
    //
    // One worker at a time, SEQUENTIALLY, per COMPILER — not per core. The
    // per-core worker pool that really did OOM this runner is a different
    // phase entirely: "Collecting page data", which is bounded by `cpus: 1`
    // below and is untouched by this flag.
    //
    // WHY IT WAS OFF, AND WHY IT COULD NEVER HAVE TURNED ITSELF ON HERE.
    // next/dist/build/index.js:850 —
    //     const useBuildWorker = config.experimental.webpackBuildWorker
    //       || (config.experimental.webpackBuildWorker === undefined && !config.webpack)
    // The default is `undefined`, so the worker path is taken only when there is
    // NO custom webpack function. This config has one (the sharp external + the
    // @zoom/download-manager alias below) — and even if it did not, withWorkflow()
    // installs its own: node_modules/@workflow/next/dist/index.js:321-338 assigns
    // `nextConfig.webpack = (...)` unconditionally to add its loader. So
    // `!config.webpack` is permanently false here and the flag can only ever be
    // turned on EXPLICITLY, which is what this line does.
    //
    // THE GUARD THAT DEFAULT IS PROTECTING DOES NOT APPLY. It exists because a
    // webpack function cannot be serialized across a process boundary — but the
    // worker does not receive a serialized config. It re-reads next.config.ts
    // from disk: webpack-build/impl.js, workerMain() —
    //     /// load the config because it's not serializable
    //     const config = NextBuildContext.config = await loadConfig(
    //       PHASE_PRODUCTION_BUILD, NextBuildContext.dir, { ... })
    // so the sharp external and the zoom alias are present in every worker.
    //
    // MEASURED, not argued (local repro on a 4-core/16 GB box, the ubuntu-latest
    // shape, same NODE_OPTIONS and same placeholder env as the build workflow):
    //   OFF — all three compilers share one heap:
    //         peak 8413 MB heap used / 9356 MB committed / 13291 MB RSS,
    //         killed at 8m08s by the cgroup OOM killer (exit 137).
    //   ON  — one compiler per process, torn down between:
    //         see .github/workflows/build.yml for the recorded figures.
    // The reason it works is arithmetic: peak becomes the LARGEST single
    // compiler instead of the SUM of three, and the ~4 GB of non-old-space RSS
    // overhead is released with each worker rather than accumulating.
    webpackBuildWorker: true,

    // PAGE-DATA COLLECTION IS A SEPARATE PHASE WITH ITS OWN WORKER POOL, and
    // turning webpackBuildWorker off does not touch it. That is why the build kept
    // dying AFTER a clean compile: the log reads
    //   ✓ Compiled with warnings in 8.6min
    //   Collecting page data using 3 workers ...
    //   ##[error]The runner has received a shutdown signal
    // — a memory kill of the runner, seconds into the phase, with the compile
    // already finished and successful.
    //
    // The arithmetic is the whole story. Those workers are child processes and
    // they INHERIT the job's NODE_OPTIONS, which sets --max-old-space-size=12288
    // for the benefit of the single compile process. So three page-data workers
    // are each permitted a 12 GB old space on a 16 GB runner. That survives only
    // while the module graph is small enough that they never actually claim it,
    // which is exactly why this presented for a long time as an intermittent
    // ~20-25% flake and then became 100% reproducible once the graph grew: it was
    // never random, it was a threshold.
    //
    // cpus:1 collects page data in ONE worker, which is the same single-process
    // strategy already chosen for compile above (and what the build workflow's own
    // comment says it wants: "Single-process webpack build"). Serial is slower —
    // page data for a large route tree — but the job's ceiling is 40 minutes and a
    // build that finishes in 20 beats one that is killed at 9.
    //
    // Deliberately NOT fixed by lowering NODE_OPTIONS instead: the one compile
    // process genuinely needs the large heap, and shrinking it to make three
    // workers fit would trade a reliable page-data phase for an unreliable
    // compile. Bound the parallelism, not the heap.
    cpus: 1,
  },
  // WAVE 153 (lane 153J) — A RENDER FUNCTION MUST SHIP WHAT ITS RUNTIME BUNDLE READS.
  // The render routes run @remotion/bundler INSIDE the function (lib/remotion/bundle-cache.ts getBundle) against
  // remotion/index.ts, so webpack reads every composition, the pure lib modules they import and the composition-only
  // packages FROM THE FUNCTION'S DISK, and the renderer spawns the compositor's native binaries. Next's tracer follows
  // none of that: measured with its own @vercel/nft, a render route shipped remotion/index.ts + Root.tsx and nothing
  // else first-party, no @remotion/{media,motion-blur,google-fonts}, and only index.js of the compositor. A replay of
  // those traced files failed `Can't resolve '../lib/video/duration-model'`; with the globs below it rendered a
  // playable MP4. scripts/remotion-deploy-trace-guard.ts (test:remotion-deploy-trace) DERIVES the required set (the
  // bundle graph, each composition package's ESM closure, the linux-x64-gnu compositor) and fails when a file escapes.
  // The musl variants are excluded: the Vercel runtime is glibc, and they are ~90 MB of a 250 MB function budget
  // (replay: 214 MB → 153 MB, still rendering playable) before render-composition's ffmpeg-static (77 MB).
  outputFileTracingIncludes: {
    "/api/internal/remotion/**": [
      "./remotion/**/*.{ts,tsx}",
      "./lib/{ai,charts,format,remotion,video}/**/*.{ts,tsx}",
      // Wave 159: remotion/ProductPromoReel.tsx reads the configurable product name (DEFAULT_PRODUCT_BRAND). ONE file, no
      // imports of its own — not all of lib/platform, which would spend the function budget on server modules nothing renders.
      "./lib/platform/product-brand.ts",
      "./public/fonts/inter/**/*",
      "./node_modules/@remotion/media/**/*",
      "./node_modules/@remotion/motion-blur/**/*",
      "./node_modules/mediabunny/package.json",
      "./node_modules/mediabunny/dist/modules/**/*.js",
      "./node_modules/@remotion/compositor-linux-x64-gnu/**/*",
    ],
    // WAVE 157 (lane 157D) — THE PRINT FONT RIDES WITH EVERY FUNCTION THAT RENDERS A BOOK / PRESENTATION PDF. The producers
    // (lib/documents/artifact-pdf.ts loadPrintFont, PRINT_FONT_PATH) read the repository's own Inter (SIL OFL 1.1, OFL.txt
    // beside it) from the function root by a runtime path the tracer cannot see; without this entry a deployed render says
    // "screen edition (fonts not embedded)". The doors are server actions (app/actions/artifact-pdf-actions.ts) executed by
    // the Marketing Studio page. scripts/wave157-d-guard.ts holds this entry and PRINT_FONT_PATH together.
    // Wave 159 (lane ZT2) — the studio's DISPLAY serif (Newsreader, SIL OFL 1.1, OFL.txt beside it) rides with the same
    // function: a design that sets a headline in the display face embeds it in the PDF and outlines it in the PNG
    // (DISPLAY_FONT_PATH, lib/documents/artifact-pdf.ts). scripts/wave159-zt2-guard.ts holds this entry and that path together.
    "/dashboard/marketing/studio": [
      "./public/fonts/inter/inter-latin-wght-normal.woff2",
      "./public/fonts/inter/OFL.txt",
      "./public/fonts/newsreader/newsreader-latin-wght-normal.woff2",
      "./public/fonts/newsreader/OFL.txt",
    ],
    // Lane 157M.2 — the pre-listing MEETING KIT renders through the same producers: by a person from the appointment desk
    // (app/actions/meeting-kit-actions.ts, executed by /dashboard/listing-appointments/[runId]) and autonomously by the daily
    // prep cron's checkpoint sweep. scripts/wave157-m2-guard.ts holds both entries to PRINT_FONT_PATH.
    "/dashboard/listing-appointments/**": ["./public/fonts/inter/inter-latin-wght-normal.woff2", "./public/fonts/inter/OFL.txt"],
    "/api/cron/listing-presentation-prep": ["./public/fonts/inter/inter-latin-wght-normal.woff2", "./public/fonts/inter/OFL.txt"],
  },
  outputFileTracingExcludes: {
    "/api/internal/remotion/**": [
      "./node_modules/@rspack/binding-linux-x64-musl/**/*",
      "./node_modules/@remotion/compositor-linux-x64-musl/**/*",
    ],
  },
  // Skip bundling for packages that ship platform-specific native binaries
  // or otherwise can't be analysed by Turbopack. They get plain Node
  // `require()` at server runtime instead of being walked + chunked.
  //
  // Why each is here:
  //   @remotion/* — the Remotion renderer + bundler depend on platform-
  //     specific @remotion/compositor-* native modules and esbuild
  //     binaries; walking those crashes Turbopack on the unparseable
  //     binary + the missing other-platform variants.
  //   @rspack/core — pulled by @remotion/bundler; uses node:worker_threads.
  //   esbuild + @esbuild/* — Remotion's esbuild prebuild ships native
  //     binaries + a README.md in its bin/ dir that Turbopack chokes on.
  //   @sparticuz/chromium-min, ffmpeg-static — also native + already
  //     handled via vercel.json's includeFiles override per route.
  serverExternalPackages: [
    // sharp ships a native libvips binary loaded via @img/sharp-linux-x64.
    // If webpack BUNDLES sharp into a server chunk, the bundled copy can't
    // locate its sibling native binary at runtime — `next build` then dies in
    // "Collecting page data" with: Could not load the "sharp" module using the
    // linux-x64 runtime (first tripped by /api/cron/listing-promo-hybrid-composite,
    // which imports lib/video/composite-attribution.ts → sharp). npm's FLAT
    // node_modules happens to hoist the binary where bundled-sharp still finds
    // it (CI passed), but pnpm's ISOLATED layout (what Vercel uses) hides it —
    // the exact npm-green / pnpm-red split. Externalizing sharp makes Next
    // require() it from its real node_modules location under BOTH package
    // managers, where the native binary resolves. sharp is imported by
    // composite-attribution, photo-intelligence, image-generation,
    // listing-brochure — all server-only.
    "sharp",
    "@remotion/bundler",
    "@remotion/renderer",
    "@remotion/compositor-darwin-arm64",
    "@remotion/compositor-darwin-x64",
    "@remotion/compositor-linux-x64-gnu",
    "@remotion/compositor-linux-x64-musl",
    "@remotion/compositor-linux-arm64-gnu",
    "@remotion/compositor-linux-arm64-musl",
    "@remotion/compositor-win32-x64-msvc",
    "@rspack/core",
    "esbuild",
    "@sparticuz/chromium-min",
    "ffmpeg-static",
    // Wave 70 official-SDK adapters (lib/providers/{twilio,elevenlabs,apify,
    // zenrows,exa}/client.ts). Server-only Node packages — bundling them into
    // server chunks added ~130 MB of source to the webpack graph and pushed
    // the CI compile past the heap ceiling twice in a row on the same commit
    // (10466 MB used / 11209 committed under a 12288 cap, 2026-09-17), which
    // §8 says is no longer a re-run case. Externalised, Next require()s them
    // from node_modules at runtime — same behaviour, none of the compile cost.
    "twilio",
    "@elevenlabs/elevenlabs-js",
    "apify-client",
    "zenrows",
    "exa-js",
    // Wave 71A official-SDK adapters (lib/providers/{peopledata,meta,hubspot,
    // quickbooks}/client.ts + lib/providers/dispatch.ts's existing `lob`
    // usage, now also read by lib/providers/lob/client.ts). Same reasoning as
    // the wave-70 packages above: server-only Node packages, externalised so
    // the CI compile fits the heap ceiling instead of bundling their source
    // into server chunks.
    "peopledatalabs",
    "facebook-nodejs-business-sdk",
    "@hubspot/api-client",
    "intuit-oauth",
    "lob",
    // Wave 105F (owner ruling 2026-10-06: split the CI build heap). The fourth
    // deterministic 13312-cap abort (run 37404071865) is in the SERVER build
    // worker, so the first lever is to stop webpack walking server-only
    // packages it does not need to parse. Census (lane105F-census: packages
    // reached from the 992 app entries, comment-blanked source, no 'use client'
    // importer, not yet external — built .js MB on disk, the upper bound of
    // what SWC/webpack parse per layer):
    //   pdf-lib 5.73 MB (lib/documents/client-pdf, forms/pdf-form-fill,
    //     kernel/board-packet-pdf, onboarding/certificate-pdf, video/persona-overlay)
    //   puppeteer-core 2.23 MB (lib/assets/screenshot-capture.ts; the chromium
    //     binary it drives is ALREADY external above)
    //   @modelcontextprotocol/sdk 1.48 MB (lib/external/{rentcast,batchdata}-mcp.ts)
    //   stripe 0.49 MB (lib/stripe.ts + the webhook/registration readers)
    //   cheerio 0.32 MB (lib/lead-pipeline/scraper-parsers.ts, lib/osint-client.ts)
    // ≈10.3 MB of built JS the server compiler no longer parses, against 58.3 MB
    // of first-party TS it still must. The server compile parses shared modules
    // in TWO layers (rsc + ssr), so the saving is bounded above by ~2× that.
    // All five are direct dependencies with a CJS entry (package.json `main` or
    // `exports.require`), so a runtime require() resolves under npm and pnpm.
    // NOT externalised, with the reason: zod (also in the client graph and in
    // the AI SDK's zod/v3-v4 dual handling — unmeasured instance risk for 2 MB),
    // @zoom/meetingsdk (a client-side UMD bundle behind a dynamic import in a
    // 'use client' component; the server never requires it).
    "pdf-lib",
    "puppeteer-core",
    "@modelcontextprotocol/sdk",
    "stripe",
    "cheerio",
  ],
  reactStrictMode: true,
  poweredByHeader: false,
  // Next 16 makes Turbopack the default builder; acknowledge it explicitly
  // so the `webpack` block below (used only for the legacy dev watch path)
  // doesn't promote a warning to a build error.
  turbopack: {
    // The @zoom/meetingsdk embedded UMD bundle require()s '@zoom/download-manager'
    // — an unpublished Zoom-internal module (404 on npm) reached only by the full
    // Client-View download path, never by the embedded Component View we use.
    // Point it at an empty stub so dev (Turbopack) resolves it to nothing.
    resolveAlias: {
      '@zoom/download-manager': './lib/stubs/zoom-download-manager.ts',
    },
  },
  webpack: (config, { isServer }) => {
    // Same as the Turbopack alias above, for the production build (webpack):
    // resolve the unpublished '@zoom/download-manager' to an empty module rather
    // than failing "Module not found". jszip (the SDK's other bundle require) is
    // a real package and is installed.
    config.resolve = config.resolve || {}
    config.resolve.alias = { ...(config.resolve.alias || {}), '@zoom/download-manager': false }
    // DO NOT SET `config.cache.maxMemoryGenerations = 0` HERE. It is the obvious
    // next idea after reading Next's webpack-config.js, which hardcodes
    //     maxMemoryGenerations: dev ? 0 : Infinity
    // for the filesystem cache — i.e. in a production build no cache entry is
    // ever evicted from the heap. Since webpackBuildWorker puts each compiler in
    // its OWN PROCESS, a memory cache one of them fills cannot be read by the
    // next, so dropping it looks free.
    //
    // IT WAS MEASURED AND IT IS THE WORST OF THE THREE CONFIGURATIONS TRIED.
    // Same box, same tree, same NODE_OPTIONS, caches dropped before each run:
    //   webpackBuildWorker alone      → 7968 MB used / 8921 MB committed (87.1%
    //                                   of the 10240 cap), died at 505s on the
    //                                   local box's smaller ceiling.
    //   webpackBuildWorker + this     → 9718 MB used / 10263 MB committed —
    //                                   100.2% OF CAP — FATAL ERROR: Ineffective
    //                                   mark-compacts, at 291s. Nearly TWICE the
    //                                   heap and in HALF the time.
    // The GC log says why: `average mu = 0.072`, so the process spent 93% of its
    // wall time collecting. Evicting a pack-file-cache entry does not free it —
    // it forces immediate serialization, and the serializer's buffers plus the
    // garbage that churn creates cost far more than the records retained.
    // Recorded rather than silently dropped, because the reasoning above is sound
    // and someone will have it again.
    if (isServer) {
      // Force sharp to stay EXTERNAL on the server build: emit `require("sharp")`
      // at runtime (resolved from node_modules, where its native
      // @img/sharp-linux-x64 binary sits as a sibling) instead of BUNDLING sharp
      // into a server chunk. A bundled sharp can't locate that binary and the
      // build dies in "Collecting page data" with: Could not load the "sharp"
      // module using the linux-x64 runtime.
      //
      // serverExternalPackages: ["sharp"] does exactly this and works in a plain
      // `next build --webpack` (verified locally: 0 sharp warnings, full build).
      // But on Vercel the "Applying modifyConfig from Vercel" step (composed with
      // the withWorkflow wrapper) does not carry serverExternalPackages through,
      // so sharp was still bundled there — the local-green / Vercel-red split.
      // Pinning the external HERE, inside the webpack callback Next always runs,
      // is not reachable by that config rewrite. The binary is installed under
      // pnpm (@img/sharp-linux-x64 is in pnpm-lock.yaml); the only problem was
      // bundling, which this prevents.
      const existing = config.externals || []
      config.externals = [
        ...(Array.isArray(existing) ? existing : [existing]),
        { sharp: 'commonjs sharp' },
        // Same pin for the wave-70 SDKs — the Vercel modifyConfig rewrite that
        // dropped serverExternalPackages for sharp would drop these too.
        { twilio: 'commonjs twilio' },
        { '@elevenlabs/elevenlabs-js': 'commonjs @elevenlabs/elevenlabs-js' },
        { 'apify-client': 'commonjs apify-client' },
        { zenrows: 'commonjs zenrows' },
        { 'exa-js': 'commonjs exa-js' },
        // Same pin for the wave-71A SDKs.
        { peopledatalabs: 'commonjs peopledatalabs' },
        { 'facebook-nodejs-business-sdk': 'commonjs facebook-nodejs-business-sdk' },
        { '@hubspot/api-client': 'commonjs @hubspot/api-client' },
        { 'intuit-oauth': 'commonjs intuit-oauth' },
        { lob: 'commonjs lob' },
        // Same pin for the wave-105F server-only packages (see the
        // serverExternalPackages block). puppeteer-core is deliberately NOT
        // pinned here: its `exports.require` resolves to an ESM file
        // (package.json `type: module`), so a forced `commonjs` external would
        // lean on Node's require(esm); Next's own external resolution picks the
        // right module type for it from serverExternalPackages alone.
        { 'pdf-lib': 'commonjs pdf-lib' },
        { '@modelcontextprotocol/sdk': 'commonjs @modelcontextprotocol/sdk' },
        { stripe: 'commonjs stripe' },
        { cheerio: 'commonjs cheerio' },
      ]
    }
    // Reduce aggressive file watching to prevent duplicate dev server spawns
    if (!isServer) {
      config.watchOptions = {
        ...config.watchOptions,
        aggregateTimeout: 1000, // Wait 1s after last change before rebuilding (increased from 500ms)
        poll: 2000, // Check for changes every 2s instead of continuous watching
        ignored: ['**/node_modules', '**/.git', '**/.next'],
      }
    }
    return config
  },
}

// withWorkflow enables the "use workflow" / "use step" directives (Vercel Workflow
// DevKit). Durable workflows live in workflows/*; see workflows/market-insight-workflow.ts.
export default withWorkflow(nextConfig)
