# Troubleshooting-scenario intelligence test: ~500 held-out scenarios, one per parameter, spread over all categories in proportion.
# The held-out scenario is the LAST one the swarm wrote for that parameter; training uses the others.
import json,glob,random,collections,os
random.seed(606);B='data/training/'
reg=json.load(open(B+'admin_guide/config_params/registry.json'))['params'];by={p['name']:p for p in reg}
sc={}
for f in sorted(glob.glob(B+'admin_guide/config_qa_v6/scenarios_s*.jsonl')):
    for l in open(f):
        g=json.loads(l);sc[g['name']]=g['scenarios']
def lst(xs):xs=list(xs);return xs[0] if len(xs)==1 else ', '.join(xs[:-1])+' and '+xs[-1]
def clean(s):
    s=' '.join(s.split());s=s[0].upper()+s[1:];return s if s.endswith(('.','!','?')) else s+'.'
def answer(p,opening="The setting to look at is"):
    n=p['name'];d=p['default'] not in (None,'')
    a=f"{opening} {n}. {clean(p['description'])} "+(f"Its default is {p['default']}. " if d else "It has no default value. ")+("Changing it requires a restart." if p['needsRestart'] else "Changing it does not require a restart.")
    if p['dependsOn']:
        L=lst(p['dependsOn']);a+=f" It works together with {L}, so make sure {'that parameter is' if len(p['dependsOn'])==1 else 'those parameters are'} configured as well."
    return a
if __name__=='__main__':
    TARGET=500
    cats=collections.defaultdict(list)
    for n in sc:
        if len(sc[n])>=5:cats[by[n]['category']].append(n)
    tot=sum(len(v) for v in cats.values());ev=[];held={}
    for c,v in cats.items():
        random.shuffle(v);k=max(1,round(TARGET*len(v)/tot));
        for n in v[:k]:held[n]=sc[n][-1]
    names=sorted(held)[:]
    for i,n in enumerate(names):
        p=by[n];ev.append({'id':f"scn_{p['category'].split()[0].lower()}_{i}_v1",'base':f'scn_{i}','kind':'valid','variant':1,'unit':n,'page':0,'topic':p['category'],'question':held[n],'original':held[n],'reference':answer(p)})
    os.makedirs(B+'admin_guide/config_qa_v6/scenario_eval',exist_ok=True)
    json.dump(ev,open(B+'admin_guide/config_qa_v6/scenario_eval/varied_evalset.json','w'),indent=1)
    print(len(ev),'scenarios;',len(sc),'params have scenarios;',dict(collections.Counter(e['topic'] for e in ev)))
