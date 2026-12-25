#!/usr/bin/env python3
"""Snapshot one or more fine-tuning runs into phone/index.html + phone/data.json (publish as an artifact).

usage: build_phone_dashboard.py [label=run_dir ...] OUT_DIR      (a bare run_dir also works)
With several runs the page gets a selector at the top to switch between them.
"""
import json, os, sys, datetime

args = sys.argv[1:-1]
OUT = sys.argv[-1]
RUNS = [(a.split("=", 1)[0], a.split("=", 1)[1]) if "=" in a else ("run", a) for a in args]
LABELS = {"moe": "Qwen3-4B converted to sparse MoE", "smollm2": "SmolLM2-360M", "dense": "Qwen3-4B dense (earlier run)"}
SRC = "/Users/prasu/Documents/GitHub/tool-harness/agent/ui/finetune.html"


def j(p, d=None):
    return json.load(open(p)) if os.path.exists(p) else d


def snap(run):
    state = j(f"{run}/state.json", {"rounds": []})
    evals = {}
    b = j(f"{run}/baseline_eval.json")
    if b:
        evals["0"] = b
    rd = f"{run}/rounds"
    for r in sorted(os.listdir(rd)) if os.path.isdir(rd) else []:
        e = j(f"{rd}/{r}/eval.json")
        if e:
            evals[r[1:]] = e
    for e in evals.values():  # keep the page light: only failed items carry full text
        for it in e.get("items", []):
            if it["score"] >= 70:
                it["answer"] = it["answer"][:300]
    ev = []
    p = f"{run}/events.jsonl"
    if os.path.exists(p):
        for l in open(p).read().splitlines()[-200:]:
            try:
                x = json.loads(l)
                if x.get("type") != "server":
                    ev.append(x)
            except Exception:
                pass
    return {"state": state, "lessons": j(f"{run}/lessons.json"), "events": ev[-40:], "evals": evals}


data = {
    "runs": {k: snap(v) for k, v in RUNS},
    "order": [k for k, _ in RUNS],
    "labels": {k: LABELS.get(k, k) for k, _ in RUNS},
    "taken": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
os.makedirs(OUT, exist_ok=True)
json.dump(data, open(f"{OUT}/data.json", "w"))

h = open(SRC).read()
h = h.replace("await (await fetch('/api/state')).json()", "(await D()).state")
h = h.replace("await (await fetch('/api/lessons')).json()", "(await D()).lessons")
h = h.replace("await (await fetch('/api/events?n=40')).json()", "(await D()).events")
h = h.replace("await (await fetch('/api/eval/'+n)).json()", "(await D()).evals[n]")
assert "/api/" not in h, "unreplaced api call"
OLD = "let sel=null, S=null, evalCache={};"
assert OLD in h
h = h.replace(OLD, """let sel=null, S=null, evalCache={}, _d=null, _t=0, RUNKEY=null;
async function D(){
  if(!_d||Date.now()-_t>3000){
    _d=await (await fetch('data.json?'+Date.now())).json();_t=Date.now();
    const s=document.getElementById('runsel');
    if(s&&!s.options.length){
      _d.order.forEach(k=>s.add(new Option(_d.labels[k]||k,k)));RUNKEY=_d.order[0];
      if(_d.order.length<2)s.style.display='none';
      s.onchange=()=>{RUNKEY=s.value;evalCache={};sel=null;tick()};
    }
  }
  return Object.assign({taken:_d.taken},_d.runs[RUNKEY]);
}""")
h = h.replace("setInterval(tick,4000);", "setInterval(tick,60000);")
h = h.replace("if(!d||S.phase==='eval')", "if(!d)")
h = h.replace("$('upd').textContent='updated '+ago(S.updated);", "$('upd').textContent='snapshot '+ago(_d.taken);")
h = h.replace('<div class="sp"></div><span id="msg"',
              '<select id="runsel" style="background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 8px;font-size:13px"></select><div class="sp"></div><span id="msg"', 1)
h = h.replace("<title>stitaP Fine-tuning</title>", '<title>Fine-tuning dashboard (snapshot)</title>\n<meta name="claude:search" content="Dashboard snapshot of language-model fine-tuning runs: pass rate per round against a 90% target, training loss curve, rounds table, which dataset factors separate passed from failed answers, lessons for the next dataset, and the failed answers. Dark theme, readable on a phone.">')
OLD_LOSS = "if(sr){const c=sr.train.curve;const ys=c.map(p=>p[1]);lineChart($('c2'),[{n:'loss',c:'#a855f7',pts:c}],{w:520,h:250,y0:0,y1:Math.max(1,Math.ceil(Math.max(...ys,1)*2)/2),x0:0,fmt:v=>v.toFixed(1)})}"
NEW_LOSS = "{const COL=['#a855f7','#f59e0b','#22d3ee','#34d399','#f472b6','#60a5fa','#facc15','#fb7185'];const rr=S.rounds.filter(r=>r.n>0&&r.train&&r.train.curve&&r.train.curve.length);if(rr.length){$('lossround').textContent='· all rounds';const ser=rr.map(r=>({n:'round '+r.n,c:COL[(r.n-1)%COL.length],pts:r.train.curve}));const ys=ser.flatMap(s=>s.pts.map(p=>p[1]));lineChart($('c2'),ser,{w:520,h:250,y0:0,y1:Math.max(1,Math.ceil(Math.max(...ys,1)*2)/2),x0:0,fmt:v=>v.toFixed(1)})}}"
assert OLD_LOSS in h, "loss chart code changed"
h = h.replace(OLD_LOSS, NEW_LOSS)
h = h.replace(".tw{overflow-x:auto}", "")
h = h.replace("table{width:100%;", ".tw{overflow-x:auto}table{width:100%;min-width:640px;")
h = h.replace("<table><thead>", '<div class="tw"><table><thead>').replace("</tbody></table></div>", "</tbody></table></div></div>")
h = h.replace(".kpi .v{font:700 34px", ".kpi .v{font:700 30px").replace(".fac{display:grid;grid-template-columns:200px 1fr 56px", ".fac{display:grid;grid-template-columns:minmax(110px,200px) 1fr 44px")
h = h.replace(".wrap{max-width:1500px;margin:0 auto;padding:18px 24px 40px", ".wrap{max-width:1500px;margin:0 auto;padding:14px 12px 40px")
open(f"{OUT}/index.html", "w").write(h)
print("ok", len(h), os.path.getsize(f"{OUT}/data.json"), [k for k, _ in RUNS])
