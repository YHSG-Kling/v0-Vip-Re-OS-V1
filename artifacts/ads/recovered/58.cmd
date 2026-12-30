cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; python3 - <<'PYEOF'
K='lib/kernel/manager-registry.ts'
s=open(K).read()
i=s.index('  ad_connector: { manager: "ads_manager"')
s=s[:i]+'''  ad_publish_and_watch: { manager: "ads_manager", proof: "test:wave160-f5", what: "WAVE 160: publishing and ads never claim success the provider did not report (live only on a readback, spend released only by the money's owner, open requests expire), and after launch the watch-and-stop loop pauses a disapproved, overspending or dead-page ad, resumes only on the releaser's press, proposes search-term changes and sends the payer a weekly summary. Evidence SIMULATED only; no live provider run." },
  ad_keyword_plan: { manager: "ads_manager", proof: "test:wave160-kw", what: "WAVE 160: the Google keyword plan and ad copy written for one-press approval — fair housing, no other company's name, no feature the listing records do not show; launch sends only the approved words. Evidence SIMULATED." },
'''+s[i:]
open(K,'w').write(s)
PYEOF