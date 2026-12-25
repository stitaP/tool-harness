#!/usr/bin/env python3
"""review_sheet.py: hand-review sheet for the procedure-derived ASCS tasks (data/training/ascs_apis/ascs_api/procedures2).
Each card: guide procedure text, the three wordings, mapped APIs, answer; buttons keep / reject / fix + notes; saved in the browser; export JSON."""
import json,re,collections
D="data/training/ascs_apis/ascs_api/procedures2/"; G={"ModelerU":"Latest_Docs/Modeler User Guide.md","AnalystU":"Latest_Docs/Analyst User Guide.md","Administ":"Latest_Docs/Administrators User Guide.md","PlasmaSt":"Latest_Docs/PlasmaStudio_V18.1.md"}
pages={}
def load(k):
    if k in pages: return pages[k]
    parts=re.split(r"^## Page (\d+)\s*$",open(G[k],encoding="utf8").read(),flags=re.M); d={}
    for i in range(1,len(parts),2): d[int(parts[i])]="\n".join(l.strip() for l in parts[i+1].split("\n") if l.strip() and l.strip()!="---")
    pages[k]=d; return d
def ctx(ref):
    m=re.match(r"(\w+)_p(\d+)(?:-(\d+))?$",ref); k,a,b=m.group(1),int(m.group(2)),int(m.group(3) or m.group(2)); d=load(k)
    return "\n".join(d.get(p,"") for p in range(a,b+1))
cards=collections.OrderedDict()
for f in ["sft_train.jsonl","sft_valid.jsonl"]:
    for l in open(D+f):
        x=json.loads(l); base=x["id"].rsplit("_",1)[0]; c=cards.setdefault(base,{"id":base,"guide":x["guide_name"],"ref":x["page_ref"],"apis":x["topic"],"qs":[],"a":x["messages"][1]["content"],"heldout":f.endswith("valid.jsonl")})
        q=x["messages"][0]["content"]
        if q not in c["qs"]: c["qs"].append(q)
for c in cards.values(): c["ctx"]=ctx(c["ref"])[:3500]
data=json.dumps(list(cards.values())).replace("</","<\\/")
open("data/training/ascs_apis/ascs_api/review/procedures_review.html","w",encoding="utf8").write("""<!doctype html><meta charset=utf-8><title>ASCS procedure tasks: review</title><style>
body{font:14px system-ui;margin:0;background:#f6f6f4;color:#222}header{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
button,select,input{padding:6px 10px;border:1px solid #bbb;border-radius:6px;background:#fff;cursor:pointer}button.on{color:#fff;border-color:transparent}.keep.on{background:#2e7d32}.rej.on{background:#c62828}.fix.on{background:#ef6c00}
.card{background:#fff;border:1px solid #e0e0dc;border-radius:8px;margin:12px 16px;padding:12px 14px;display:grid;grid-template-columns:1fr 1fr;gap:14px}.card>div{min-width:0}
h4{margin:0 0 6px;font-size:12px;text-transform:uppercase;color:#888}.ctx{white-space:pre-wrap;font-size:12px;background:#fafaf8;border:1px solid #eee;padding:8px;border-radius:6px;max-height:340px;overflow:auto}
.q{margin:2px 0}.a{white-space:pre-wrap;font-size:13px}pre{background:#f1f1ee;padding:8px;border-radius:6px;overflow:auto;font-size:12px}textarea{width:100%%;box-sizing:border-box;height:54px;margin-top:6px}.meta{grid-column:1/-1;font-size:12px;color:#777}.act{grid-column:1/-1}
</style><header><b>Procedure tasks</b><select id=f><option value="">all</option><option value=todo>not reviewed</option><option value=keep>keep</option><option value=rej>reject</option><option value=fix>fix</option></select><span id=n></span><button onclick=exp()>Export JSON</button><span style="color:#777">saved in this browser automatically (use Export JSON to keep it)</span></header><div id=list></div>
<script>const R=%s;let S={};try{S=JSON.parse(localStorage.getItem('ascsrev')||'{}')}catch(e){}const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const fmt=a=>esc(a).replace(/```xml\\n([\\s\\S]*?)```/g,(m,c)=>'</div><pre>'+c+'</pre><div class=a>');
function set(i,v){S[R[i].id]=Object.assign(S[R[i].id]||{},{v});save();draw()}function note(i,t){S[R[i].id]=Object.assign(S[R[i].id]||{},{note:t});save()}function save(){try{localStorage.setItem('ascsrev',JSON.stringify(S))}catch(e){}}
function draw(){const f=document.getElementById('f').value;let shown=0;list.innerHTML=R.map((r,i)=>{const s=S[r.id]||{};if(f&&((f=='todo'&&s.v)||(f!='todo'&&s.v!=f)))return'';shown++;
return`<div class=card><div class=meta>${i+1}/${R.length} · ${esc(r.id)} · ${esc(r.guide)} · APIs: <b>${esc(r.apis)}</b>${r.heldout?' · HELD-OUT test row':''}</div><div><h4>Guide procedure</h4><div class=ctx>${esc(r.ctx)}</div></div><div><h4>Task wordings</h4>${r.qs.map(q=>'<div class=q>• '+esc(q)+'</div>').join('')}<h4 style="margin-top:10px">Answer</h4><div class=a>${fmt(r.a)}</div></div><div class=act>
<button class="keep ${s.v=='keep'?'on':''}" onclick="set(${i},'keep')">Keep</button> <button class="rej ${s.v=='rej'?'on':''}" onclick="set(${i},'rej')">Reject</button> <button class="fix ${s.v=='fix'?'on':''}" onclick="set(${i},'fix')">Fix</button>
<textarea placeholder="what is wrong, or the corrected request" oninput="note(${i},this.value)">${esc(s.note||'')}</textarea></div></div>`}).join('');
const c={keep:0,rej:0,fix:0};Object.values(S).forEach(s=>s.v&&c[s.v]++);n.textContent=shown+' shown · keep '+c.keep+' · reject '+c.rej+' · fix '+c.fix+' · left '+(R.length-c.keep-c.rej-c.fix)}
function exp(){const b=new Blob([JSON.stringify(R.map(r=>({id:r.id,apis:r.apis,verdict:(S[r.id]||{}).v||null,note:(S[r.id]||{}).note||''})),null,1)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='ascs_procedure_review.json';a.click()}
f.onchange=draw;draw()</script>"""%data)
print(len(cards),"cards")
