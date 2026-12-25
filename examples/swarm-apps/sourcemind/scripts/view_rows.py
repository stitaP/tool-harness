#!/usr/bin/env python3
"""view_rows.py <out.html> <title> <jsonl>...   one searchable page of training rows (question, answer, type, topic) for hand review."""
import sys,json,html
out,title,*files=sys.argv[1:]
rows=[]
for f in files:
    for l in open(f,encoding="utf8"):
        x=json.loads(l); m=x["messages"]
        rows.append({"id":x["id"],"type":x.get("question_type",""),"topic":x.get("topic",""),"guide":x.get("guide_name",""),"q":m[0]["content"],"a":m[-1]["content"],"file":f.split("/")[-2]})
data=json.dumps(rows).replace("</","<\\/")
open(out,"w",encoding="utf8").write("""<!doctype html><meta charset=utf-8><title>%s</title><style>
body{font:14px system-ui;margin:0;background:#f6f6f4;color:#222}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
input,select{padding:6px 8px;border:1px solid #bbb;border-radius:6px}.row{background:#fff;border:1px solid #e0e0dc;border-radius:8px;margin:10px 16px;padding:10px 14px}
.meta{font-size:12px;color:#777;margin-bottom:6px}.q{font-weight:600;margin-bottom:6px}.a{white-space:pre-wrap;font-size:13px}pre{background:#f1f1ee;padding:8px;border-radius:6px;overflow:auto;font-size:12px}
</style><header><b>%s</b><input id=s placeholder="search question, answer or API" size=40><select id=t><option value="">all types</option></select><span id=n></span></header><div id=list></div>
<script>const R=%s;const t=document.getElementById('t');[...new Set(R.map(r=>r.type))].sort().forEach(x=>t.add(new Option(x,x)));
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
function fmt(a){return esc(a).replace(/```xml\\n([\\s\\S]*?)```/g,(m,c)=>'</div><pre>'+c+'</pre><div class=a>')}
function draw(){const q=s.value.toLowerCase(),ty=t.value;const m=R.filter(r=>(!ty||r.type==ty)&&(!q||(r.q+r.a+r.topic).toLowerCase().includes(q)));n.textContent=m.length+' of '+R.length+' rows';
list.innerHTML=m.slice(0,300).map(r=>`<div class=row><div class=meta>${esc(r.id)} · ${esc(r.type)} · ${esc(r.topic)} · ${esc(r.guide)}</div><div class=q>${esc(r.q)}</div><div class=a>${fmt(r.a)}</div></div>`).join('')+(m.length>300?'<p style="margin:16px">showing the first 300; narrow the search</p>':'')}
s.oninput=t.onchange=draw;draw()</script>"""%(title,title,data))
print(len(rows),"rows ->",out)
