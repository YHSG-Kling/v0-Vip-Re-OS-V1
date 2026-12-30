cd /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/ads; S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; python3 - <<'PYEOF'
M='lib/ads/ad-manager.ts'
s=open(M).read()
old='if (!upErr && asker) await tellInApp(svc, brokerageId, [asker], c.id, "ad_spend_approval_reminder", "Your ad request expired"'
assert old in s
s=s.replace(old,'if (!upErr) await tellInApp(svc, brokerageId, asker ? [asker] : (await adLoopPeople(svc, brokerageId, c as never)).userIds, c.id, "ad_spend_approval_reminder", "Your ad request expired"')
open(M,'w').write(s)
PYEOF
cat > $S/run_f5.sh <<EOF
cd $S/wave159/successor/ads
NODE_OPTIONS=--max-old-space-size=6144 flock $S/wave159/roundQZ/TSX.lock npx tsx --conditions=react-server scripts/wave160-f5-guard.ts > $S/b_f5.log 2>&1
echo ALLDONE >> $S/b_f5.log
EOF
nohup bash $S/run_f5.sh >/dev/null 2>&1 &
sleep 590; tail -3 $S/b_f5.log