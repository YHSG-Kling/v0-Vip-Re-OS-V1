S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; rm -rf $S/basex; cat > $S/run_g.sh <<EOF
cd $S/wave159/successor/ads
for k in wave160-kw wave156-canaries orphan-exports tenant-scope swallowed-refusal-census ui-wiring-census ads-tv-connections feature-certification writerless-gate writerless-reads writerless-arrivals ad-payload exceptions-first autonomous-budgeting ledger-receipts-late ledger-receipts-visible action-ledger check-vocabulary manager-ownership manager-ownership-matrix proof-ownership parent-child-graph ads-manager autonomy-gate autonomy-report command-center command-center-scope command-center-surface cron-dispatch cron-auth-fail-closed cron-decision-door cron-cost strip-comments wave159-xg; do
  echo "=== \$k"
  NODE_OPTIONS=--max-old-space-size=6144 flock $S/wave159/roundQZ/TSX.lock timeout 500 npm run -s test:\$k > $S/g_\$k.log 2>&1; echo "exit \$?"; tail -4 $S/g_\$k.log | cut -c1-200
done
NODE_OPTIONS=--max-old-space-size=6144 flock $S/wave159/roundQZ/TSX.lock npx tsx --conditions=react-server scripts/wave159-retrospective-maturity.ts 2>&1 | tail -6 | cut -c1-200
echo ALLDONE
EOF
nohup bash $S/run_g.sh > $S/g_all.log 2>&1 &
sleep 595; grep -c "^===" $S/g_all.log; tail -3 $S/g_all.log