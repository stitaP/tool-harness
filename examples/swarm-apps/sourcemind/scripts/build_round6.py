# Round 6 dataset, written from scratch from the registry with hand-written, grammatical templates + LLM-written symptom questions.
# Memory rows: default x8, symptom x10, restart x3, values x3, explain x3, related. Combination rows: pair, multi, nodefault, invalid, hop, count/list.
# Combination instances never reuse a parameter that appears in the intelligence eval for that type; no question equals any held-out question.
import json,random,re,collections,os,sys
random.seed(4);B='data/training/'
reg=json.load(open(B+'admin_guide/config_params/registry.json'))['params'];by={p['name']:p for p in reg}
norm=lambda s:re.sub(r'\W+',' ',s.lower()).strip()
def clean(s):
    s=re.sub(r'\s+',' ',s.strip());s=s[0].upper()+s[1:] if s else s
    return s if s.endswith(('.','!','?')) else s+'.'
def dv(p):d=p['default'];return None if d in (None,'') else str(d)
def dsent(p):return f"Its default is {dv(p)}." if dv(p) else "It has no default value."
def rsent(p):return "Changing it requires a restart." if p['needsRestart'] else "Changing it does not require a restart."
def lst(xs):xs=list(xs);return xs[0] if len(xs)==1 else ', '.join(xs[:-1])+' and '+xs[-1]
def row(kind,i,q,a,p):return {"id":f"{p}_v6_{kind}_{i}","confirmed":True,"skill":"config_param","question_type":kind,"guide_name":"Administrators User Guide","source":"v6-registry","topic":p,"messages":[{"role":"user","content":q},{"role":"assistant","content":a}]}
# held-out questions + params used by the intelligence eval
held=set();intel=json.load(open(B+'admin_guide/config_qa_v3/intel/varied_evalset.json'))
for f in ('config_qa/varied_evalset.json','config_qa_v3/varied_evalset.json','config_qa_v3/intel/varied_evalset.json','config_qa_v6/scenario_eval/varied_evalset.json'):
    for i in json.load(open(B+f)):held|={norm(i['question']),norm(i['original'])}
for l in open(B+'admin_guide/config_qa/sft_valid.jsonl'):held.add(norm(json.loads(l)['messages'][0]['content']))
iname=set(n for i in intel for n in by if n in i['question'])
rows=[]
DEF_Q=["What is the default value of {n}?","What does {n} default to?","Which value does {n} use when nothing is configured?","If I never set {n}, what value will AS use?","Can you tell me the default setting of {n}?","What is the out-of-the-box value of {n}?","I need the factory default of {n}. What is it?","Does {n} have a default value, and if so, what is it?","Which default ships with the parameter {n}?","When {n} is left unconfigured, what value applies?","What value is {n} set to after a fresh installation?","Please state the default value of {n}."]
DEF_A=["The default value of {n} is {d}.","{n} defaults to {d}.","If {n} is not configured, AS uses {d}.","Out of the box, {n} is set to {d}."]
NODEF_A=["{n} has no default value.","There is no default value for {n}; the record lists none.","{n} does not have a default value."]
REQ_Q=["Do I need to restart AS after changing {n}?","Is a restart required when {n} is changed?","Will AS need to be restarted for a new value of {n} to apply?","After I change {n}, does AS have to be restarted?","Does {n} require a restart of the server to take effect?","Must I restart AS before a new value of {n} is used?","Is it necessary to restart AS when I modify {n}?","Do changes to {n} only apply after a restart?"]
RQY=["Yes. {n} needs an AS restart before a changed value takes effect.","Yes. After changing {n}, restart AS so that the new value takes effect.","Yes. A changed value of {n} is only used after AS is restarted."]
RQN=["No. {n} does not need a restart; a changed value takes effect without one.","No. A changed value of {n} takes effect without restarting AS.","No. You can change {n} without restarting AS."]
REQ_QN=["Does a change to {n} take effect without a restart?","Can I change {n} without restarting AS?"]
VAL_Q=["What values does {n} accept?","Which settings are valid for {n}?","What kind of value does {n} take?","What can I set {n} to?"]
EXP_Q=["What does {n} do?","Describe the purpose of {n}.","Can you explain the parameter {n}?","What is {n} used for?"]
def vals(p):
    s=p['valueSpec'];t=s.get('type','');n=p['name'];d=dv(p)
    if s.get('values'):x=f"{n} accepts {' or '.join(str(v) for v in s['values'])}"
    elif t=='boolean':x=f"{n} is a boolean parameter, so it accepts True or False"
    else:
        a={'integer':'an integer value','string':'a string value','list':'a comma-separated list','path':'a file path'}.get(t,f'a {t} value')
        x=f"{n} takes {a}"+(f" in {s['unit']}" if s.get('unit') else '')
    return x+(f", and its default is {d}." if d else ", and it has no default value.")
for p in reg:
    n=p['name'];desc=clean(p['description']);cat=p['category']
    for i,q in enumerate(random.sample(DEF_Q,6)):
        a=random.choice(DEF_A).format(n=n,d=dv(p)) if dv(p) else random.choice(NODEF_A).format(n=n)
        rows.append(row('default',i,q.format(n=n),a,n))
    for i,q in enumerate(random.sample(REQ_Q,8 if p['needsRestart'] else 5)):rows.append(row('restart',i,q.format(n=n),random.choice(RQY if p['needsRestart'] else RQN).format(n=n),n))
    for i,q in enumerate(random.sample(VAL_Q,3)):rows.append(row('values',i,q.format(n=n),vals(p),n))
    for i,q in enumerate(random.sample(EXP_Q,3)):rows.append(row('explain',i,q.format(n=n),f"According to the guide, {n} is a parameter in the category {cat}. {desc} {dsent(p)} {rsent(p)}",n))
# symptom
sy=collections.defaultdict(list)
for f in ['config_qa_v2/symptom_llm.jsonl']+['config_qa_v2/'+x for x in sorted(os.listdir(B+'admin_guide/config_qa_v2')) if re.match(r'symptom_llm[23].*\.jsonl$',x)]:
    if os.path.exists(B+f):
        for l in open(B+f):
            g=json.loads(l)
            for q in g['questions']:
                q=re.sub(r'\s+',' ',q.strip())
                if q[:1].isupper() and q[-1:] in '?.' and len(q.split())>=8 and g['name'].lower() not in q.lower() and not re.search(r'[a-z][A-Z][a-z]+[A-Z]',q):sy[g['name']].append(q)
SA=["The parameter is {n}. {d} {df} {rs}","You are looking for {n}. {d} {df} {rs}","That is the parameter {n}, which belongs to the category {c}. {d} {df}","Use {n}. {d} {rs} {df}"]
SQ=['This is the description of an AS parameter: "{d}" Which parameter is it?','The administration guide describes one parameter as follows: "{d}" What is its name?']
for p in reg:
    n=p['name'];d=clean(p['description']);seen=set();qs=[]
    for q in sy.get(n,[]):
        if norm(q) not in seen:seen.add(norm(q));qs.append(q)
    random.shuffle(qs);qs=qs[:8]
    for i,q in enumerate(qs):rows.append(row('symptom',f"l{i}",q,random.choice(SA).format(n=n,d=d,df=dsent(p),rs=rsent(p),c=p['category']),n))
    for i,q in enumerate(SQ):rows.append(row('symptom',f"t{i}",q.format(d=d),random.choice(SA).format(n=n,d=d,df=dsent(p),rs=rsent(p),c=p['category']),n))
# related
for p in reg:
    n=p['name']
    if p['dependsOn']:
        L=lst(p['dependsOn']);rows.append(row('related','a',f"Which parameters does {n} depend on?",f"{n} works together with {L}.",n));rows.append(row('related','b',f"What else must be configured together with {n}?",f"{n} works together with {L}.",n));rows.append(row('related','c',f"Which parameters are related to {n}?",f"{n} works together with {L}.",n))
    if p['activates']:
        L=lst(p['activates']);rows.append(row('related','d',f"What does {n} activate?",f"{n} works together with {L}; they take effect after it is set.",n))
rev=collections.defaultdict(list)
for p in reg:
    for t in p['dependsOn']+p['activates']:rev[t].append(p['name'])
for t,ns in rev.items():
    if t in by:rows.append(row('related','y',f"Which parameters depend on {t}?",f"{lst(ns)} work together with {t}." if len(ns)>1 else f"{ns[0]} works together with {t}.",t))
# combination rows
R=[p for p in reg if p['needsRestart'] and p['name'] not in iname];NR=[p for p in reg if not p['needsRestart'] and p['name'] not in iname]
HD=[p for p in reg if dv(p) and p['name'] not in iname];ND=[p for p in reg if not dv(p) and p['name'] not in iname]
def rs_word(p):return f"{p['name']} needs a restart" if p['needsRestart'] else f"{p['name']} does not need a restart"
for i in range(450):
    a,b=random.choice(R),random.choice(NR);x,y=(a,b) if i%2==0 else (b,a)
    q=random.choice(["Which of these two needs a restart when changed: {x} or {y}?","Between {x} and {y}, which one requires a restart after a change?"]).format(x=x['name'],y=y['name'])
    rows.append(row('pair',i,q,f"{a['name']} needs a restart, while {b['name']} does not. So {a['name']} is the one that needs a restart.",a['name']))
for i in range(900):
    k=random.choice([2,3]);nr=[0,0,1,1,2][i%5] if k==3 else [0,0,1][i%3];nr=min(nr,k)
    ps=random.sample(NR,k-nr)+random.sample(R,nr);random.shuffle(ps);need=nr>0
    nm=lst([p['name'] for p in ps]);q=random.choice(["I plan to change {n} in one maintenance window. Do I need to restart AS?","If I change {n} together, will I have to restart AS?"]).format(n=nm)
    chk='; '.join(rs_word(p) for p in ps)
    a=f"Checking each parameter: {chk}. Because at least one of them needs a restart, yes, you need to restart AS." if need else f"Checking each parameter: {chk}. Because none of them needs a restart, no restart is needed."
    rows.append(row('multi',i,q,a,ps[0]['name']))
for i in range(450):
    a=random.choice(ND);o=random.sample(HD,2);ps=[a]+o;random.shuffle(ps)
    chk='; '.join((f"{p['name']} has no default value" if not dv(p) else f"{p['name']} has the default {dv(p)}") for p in ps)
    rows.append(row('nodefault',i,f"Which of {lst([p['name'] for p in ps])} has no default value?",f"Checking each parameter: {chk}. So {a['name']} is the one without a default value.",a['name']))
BAD=["banana","hello","maybe","the text abc","blue"]
TP=[p for p in reg if p['valueSpec'].get('type') in ('boolean','integer') and not p['valueSpec'].get('values') and p['name'] not in iname]
for i in range(450):
    p=random.choice(TP);t=p['valueSpec']['type'];n=p['name'];b=random.choice(BAD)
    rows.append(row('invalid',i,random.choice(["Can I set {n} to the text value '{b}'?","Is '{b}' an acceptable value for {n}?"]).format(n=n,b=b),(f"No. {n} is a boolean parameter, so it accepts only True or False, not '{b}'." if t=='boolean' else f"No. {n} is an integer parameter, so '{b}' is not a valid value."),n))
for i in range(150):
    p=random.choice(TP);t=p['valueSpec']['type'];n=p['name']
    rows.append(row('invalid',f"ok{i}",f"Can I set {n} to {'True' if t=='boolean' else '5'}?",f"Yes. {n} is a{'  boolean' if t=='boolean' else 'n integer'} parameter, and {'True' if t=='boolean' else '5'} is a valid value for it.".replace('a  boolean','a boolean'),n))
G=[p for p in reg if len(p['dependsOn'])==1 and p['dependsOn'][0] in by and p['name'] not in iname]
for i,p in enumerate(G):
    d=by[p['dependsOn'][0]];n=p['name']
    for j,q in enumerate([f"Does the parameter that {n} depends on need a restart when changed?",f"Is a restart needed when I change the parameter that {n} depends on?"]):
        rows.append(row('hop',f"{i}_{j}",q,f"{n} depends on {d['name']}, which "+("needs a restart." if d['needsRestart'] else "does not need a restart."),n))
cats=collections.defaultdict(list)
for p in reg:cats[p['category']].append(p)
icat=set(c for c in cats if any(c in i['question'] for i in intel))
for c,ps in cats.items():
    attrs=[("have no default value",lambda p:not dv(p)),("are boolean parameters",lambda p:p['valueSpec'].get('type')=='boolean'),("are integer parameters",lambda p:p['valueSpec'].get('type')=='integer')]
    if c not in icat:attrs.append(("need a restart when changed",lambda p:p['needsRestart']))
    for w,f in attrs:
        m=[p['name'] for p in ps if f(p)]
        if not m:continue
        rows.append(row('count',f"{c}_{w}",f"How many parameters in the category '{c}' {w}?",f"{len(m)} of the {len(ps)} parameters in the category '{c}' {w}."+(f" They are {lst(m)}." if len(m)<=12 else ""),m[0]))
        if len(m)<=12:rows.append(row('list',f"{c}_{w}",f"Which parameters in the category '{c}' {w}?",f"The parameters in '{c}' that {w} are {lst(m)}.",m[0]))

# troubleshooting scenarios (held-out scenario of each eval parameter is excluded via the 'held' set)
import glob,importlib.util
sp=importlib.util.spec_from_file_location('sce','scripts/build_scenario_eval.py');sce=importlib.util.module_from_spec(sp);sp.loader.exec_module(sce)
OPEN=["The setting to look at is","The parameter involved is","You should look at the parameter"]
for n,ss in sce.sc.items():
    p=by[n]
    for i,q in enumerate(ss):
        rows.append(row('scenario',i,q,sce.answer(p,OPEN[0] if i%3==0 else random.choice(OPEN)),n))
# quality gate
bad=[];out=[];seenq=set()
for r in rows:
    q,a=r['messages'][0]['content'],r['messages'][1]['content']
    ok=q[:1].isupper() and q.endswith(('?','.')) and a[:1].isalnum() and a.endswith(('.',)) and '  ' not in q+a and not re.search(r'\bnan\b|\{|\}|\bnull\b',q+a) and 8<len(q)<400 and len(a)<900
    if r['question_type']=='symptom' and (r['topic'].lower() in q.lower()):ok=False
    k=norm(q)
    if k in held:ok=False
    if ((k,a) in seenq):ok=False
    seenq.add((k,a))
    (out if ok else bad).append(r)
random.shuffle(out);os.makedirs(B+'admin_guide/config_qa_v6',exist_ok=True)
open(B+'admin_guide/config_qa_v6/train.jsonl','w').write('\n'.join(json.dumps(r) for r in out)+'\n')
print(len(out),'rejected',len(bad),dict(collections.Counter(r['question_type'] for r in out)))
import collections as C
print(C.Counter(r['question_type'] for r in bad))
for r in bad[:5]:print('REJ',r['messages'][0]['content'][:100],'|',r['messages'][1]['content'][:100])
