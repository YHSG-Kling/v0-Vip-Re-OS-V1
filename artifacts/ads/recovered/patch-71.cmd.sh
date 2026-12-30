d=/root/.claude/projects/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/subagents; for f in $d/*.meta.json; do echo "$(basename $f): $(python3 -c "import json;print(json.load(open('$f')).get('description'))")"; done; ls $d/.. $d/../.. | head -20; python3 - <<'PY'
import json,collections,glob,re
for f in glob.glob('/root/.claude/projects/-home-user-v0-Vip-Re-OS-V1/**/*.jsonl',recursive=True):
    c=collections.Counter(); ads=0; first=last=None
    for l in open(f):
        o=json.loads(l); t=o.get('timestamp'); first=first or t; last=t or last
        m=o.get('message') or {}; ct=m.get('content') if isinstance(m,dict) else None
        if isinstance(ct,list):
            for b in ct:
                if isinstance(b,dict) and b.get('type')=='tool_use':
                    s=json.dumps(b['input'])
                    if 'successor/ads' in s:
                        ads+=1
                        if b['name'] in('Edit','Write') or re.search(r'python3|sed -i|git commit|<<',b['input'].get('command','')): c['mut']+=1
    print(f[-60:], first, last, 'ads-ops',ads, c)
PY