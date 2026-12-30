S=/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad; cd $S/wave159/successor/ads; git status --short; git add $(git status --short | awk '{print $2}') && git commit -q -F - <<'EOF'
Ads r6: connect task reaches the payer, requests follow the money and expire, team pays only by choice

- N1-N3: solo tenant's own agent gets the task; an open request is closed and filed again when the payer
  changes, expires after 14 days; a team request is the team lead's.
- N4 (OI-W160-3): a team_id alone charges the brokerage; the team lead chooses the team's account.
- N5-N7: too-long licensed name stops the plan; place names are not features; moved pins labelled.
- Screen: listing photo, sticky decision panel and phone action bar, live status strip, named payer and
  account, computed checks, human headline, lead estimate only from past results.

Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GdDuXsLVyoQdZMvF46GBZk
EOF
git rev-parse HEAD; cat $S/wave159/successor/provider/AUTONOMY-LOOP-RULES.md; grep -n -i "ads\b\|ad_connector\|| ads\|Ads" $S/wave159/successor/provider/LOOP-AUDIT.md | head -20