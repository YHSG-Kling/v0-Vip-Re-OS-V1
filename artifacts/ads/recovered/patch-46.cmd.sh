S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; cd $S/wave159/successor/kw-logs/render4; python3 - <<'PYEOF'
s=open('build.mjs').read()
s=s.replace("n === 'adPlanBriefAction' ? `export const ${n} = () => Promise.resolve(globalThis.__brief)`","n === 'adPlanBriefAction' ? `export const ${n} = () => Promise.resolve(globalThis.__brief)` : n === 'adLoopItemsAction' ? `export const ${n} = () => Promise.resolve(globalThis.__loop ?? { pausedWhy: null, open: [] })`")
open('build.mjs','w').write(s)
e=open('entry.tsx').read()
e=e.replace('createRoot(document','''if (which === "paused") { Object.assign(campaign, { status: "paused", targeting_config: { listing_id: "l-house", external_campaign_id: "900", auto_pause: { kind: "dead_page", why: "the page answered 404" }, provider_pause_confirmed_at: "2026-12-30T02:00:00Z" } })
  ;(globalThis as any).__loop = { pausedWhy: "the page answered 404", open: [{ id: "a1", kind: "resume", text: 'Resume "Google search — 12 Harbor Lane" at $25/day. It was paused because the page answered 404. Approving starts the spend again.' }] } }
createRoot(document''',1)
open('entry.tsx','w').write(e)
open('shoot-paused.mjs','w').write('''import { createRequire } from "node:module"
const require = createRequire(process.argv[2] + "/package.json")
const { chromium } = require("playwright")
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" })
for (const w of [360, 1280]) {
  const p = await b.newPage({ viewport: { width: w, height: 800 } })
  await p.goto(`file://${process.cwd()}/index.html?state=paused`)
  await p.waitForSelector("[data-ad-loop]", { timeout: 20000 })
  await p.screenshot({ path: `../shots/r6/r6-paused-${w}.png`, fullPage: true })
  console.log(w, await p.evaluate(() => [document.documentElement.scrollWidth, document.querySelector("[data-ad-loop] button").getBoundingClientRect().height]))
}
await b.close()
''')
PYEOF
W=$S/wave159/successor/ads; grep -n "WT *=\|OUT *=" build.mjs; node build.mjs $W 2>&1 | tail -3; node shoot-paused.mjs $W