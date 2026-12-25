# New held-out set v3: 40 NEW parameters per question type (6 types x 40 = 240), params unused by the old eval for that type. Questions worded later by an LLM.
import json,random,re,sys
random.seed(31); N=40
reg=json.load(open('data/training/admin_guide/config_params/registry.json'))['params']
old=json.load(open('data/training/admin_guide/config_qa/varied_evalset.json'))
used={}
for i in old:
    m=re.search(r'_(values|default|symptom|restart|explain|related)_',i['id'])
    if m: used.setdefault(m.group(1),set()).add(i['unit'])
def dot(s):s=s.strip();return s if s.endswith(('.','!','?')) else s+'.'
def dv(p):d=p['default'];return None if d in (None,'') else str(d)
def vals(p):
    s=p['valueSpec'];t=s.get('type','');d=dv(p);n=p['name']
    if s.get('values'):x=f"{n} accepts {' or '.join(str(v) for v in s['values'])}"
    elif t=='boolean':x=f"{n} is a boolean parameter: it accepts True or False"
    else:x=f"{n} takes a {t} value"+(f" in {s['unit']}" if s.get('unit') else '')
    return x+(f", and its default is {d}." if d else ", and the record lists no default value.")
def pick(pool,kind):
    pool=[p for p in pool if p['name'] not in used.get(kind,set())];random.shuffle(pool);return pool[:N]
items=[]
def add(kind,p,ask,ref):items.append({'id':f"v3_{kind}_{p['name']}",'kind':kind,'unit':p['name'],'ask':ask,'reference':ref,'desc':p['description'],'feature':p['feature'],'category':p['category']})
for p in pick([p for p in reg if dv(p)],'default'):add('default',p,f"the default value of {p['name']}",f"The default value of {p['name']} is {dv(p)}.")
for p in pick(reg,'restart'):add('restart',p,f"whether changing {p['name']} needs a restart",("Yes. %s needs an AS restart before a changed value takes effect."%p['name']) if p['needsRestart'] else f"No. {p['name']} does not need a restart; a changed value takes effect without one.")
for p in pick(reg,'values'):add('values',p,f"which values {p['name']} accepts",vals(p))
nd=[p for p in reg if not dv(p)];hd=[p for p in reg if dv(p)]
ex=pick(nd,'explain')[:10]+pick(hd,'explain')[:30]
for p in ex:add('explain',p,f"what {p['name']} does",f"{p['name']}: {dot(p['description'])} "+(f"Its default is {dv(p)}." if dv(p) else "The record lists no default value.")+(" A restart is needed when it is changed." if p['needsRestart'] else " A restart is not needed when it is changed.")+f" It is categorized under {p['category']}.")
for p in pick(reg,'symptom'):add('symptom',p,"a symptom, goal or scenario that this parameter solves, WITHOUT naming it",f"The parameter is {p['name']}. {dot(p['description'])}")
for p in pick([p for p in reg if p['dependsOn']],'related'):add('related',p,f"which parameters {p['name']} depends on or must be configured together with",f"{p['name']} works together with {', '.join(p['dependsOn'])}.")
json.dump(items,open('data/training/admin_guide/config_qa_v3/items.json','w'),indent=0) if __import__('os').makedirs('data/training/admin_guide/config_qa_v3',exist_ok=True) is None else 0
import collections;print(collections.Counter(i['kind'] for i in items))
