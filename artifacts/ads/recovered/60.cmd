S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; cat > $S/run_h.sh <<EOF
cd $S/wave159/successor/ads
export NODE_OPTIONS=--max-old-space-size=6144
for k in action-ledger check-vocabulary proof-ownership manager-ownership parent-child-graph wave156-canaries wave160-kw ui-wiring-census orphan-exports wave160-f5; do
  flock $S/wave159/roundQZ/TSX.lock timeout 900 npm run -s test:\$k > $S/g_\$k.log 2>&1; echo "\$k exit \$? :: \$(grep -E 'RESULT|passed' $S/g_\$k.log | tail -1 | cut -c1-120)"
done
flock $S/wave159/roundQZ/TSX.lock npx tsx --conditions=react-server scripts/wave159-retrospective-maturity.ts > $S/g_mat.log 2>&1; echo "maturity exit \$? :: \$(grep -E 'passed|✗' $S/g_mat.log | tail -5 | cut -c1-200)"
echo ALLDONE
EOF
nohup bash $S/run_h.sh > $S/h_all.log 2>&1 &
until grep -q ALLDONE $S/h_all.log; do sleep 20; done; cat $S/h_all.log