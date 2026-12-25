# Round 3 data = round 2 data, rebalanced: restart/values boosted (they regressed), symptom/explain trimmed (smaller, cheaper run).
# Never contains a question equal to any held-out question (old eval, sft_valid, new v3 eval).
import json,random,re,collections
random.seed(3);B='data/training/'
reg=json.load(open(B+'admin_guide/config_params/registry.json'))['params']
norm=lambda s:re.sub(r'\W+',' ',s.lower()).strip()
held=set()
for f in ('config_qa/varied_evalset.json','config_qa_v3/varied_evalset.json'):
    for i in json.load(open(B+f)):held|={norm(i['question']),norm(i['original'])}
for l in open(B+'admin_guide/config_qa/sft_valid.jsonl'):held.add(norm(json.loads(l)['messages'][0]['content']))
rows=[json.loads(l) for l in open(B+'admin_guide/config_qa_v2/round2/train.jsonl')]
by=collections.defaultdict(list)
for r in rows:by[r['question_type']].append(r)
cap={'symptom':5500,'explain':2800}
out=[]
for k,v in by.items():
    if k in cap:
        llm=[r for r in v if '_v2_symptom_l' in r['id']] if k=='symptom' else []
        rest=[r for r in v if r not in llm];random.shuffle(rest);out+=llm+rest[:max(0,cap[k]-len(llm))] if k=='symptom' else rest[:cap[k]]
    else:out+=v
def row(kind,i,q,a,p):return {"id":f'{p}_v3_{kind}_{i}',"confirmed":True,"skill":"config_param","question_type":kind,"guide_name":"Administrators User Guide","source":"v3-registry","topic":p,"messages":[{"role":"user","content":q},{"role":"assistant","content":a}]}
def dv(p):d=p['default'];return None if d in (None,'') else str(d)
def vals(p):
    s=p['valueSpec'];t=s.get('type','');d=dv(p);n=p['name']
    if s.get('values'):x=f"{n} accepts {' or '.join(str(v) for v in s['values'])}"
    elif t=='boolean':x=f"{n} is a boolean parameter: it accepts True or False"
    else:x=f"{n} takes a {t} value"+(f" in {s['unit']}" if s.get('unit') else '')
    return x+(f", and its default is {d}." if d else ", and the record lists no default value.")
for p in reg:
    n=p['name']
    for i,q in enumerate([f"What are the valid settings for {n}?",f"Can you list the accepted values of {n}?",f"What kind of value do I give {n}?"]):out.append(row('values',i,q,vals(p),n))
    a=("Yes. %s needs an AS restart before a changed value takes effect."%n) if p['needsRestart'] else f"No. {n} does not need a restart; a changed value takes effect without one."
    for i,q in enumerate([f"Is a restart needed for {n} changes to apply?",f"Will changing {n} take effect without restarting AnalyticServer?"]):out.append(row('restart',i,q,a,n))
n0=len(out);out=[r for r in out if norm(r['messages'][0]['content']) not in held]
random.shuffle(out);open(B+'admin_guide/config_qa_v3/round3/train.jsonl','w').write('\n'.join(json.dumps(r) for r in out)+'\n')
print(len(out),'dropped',n0-len(out),dict(collections.Counter(r['question_type'] for r in out)))
