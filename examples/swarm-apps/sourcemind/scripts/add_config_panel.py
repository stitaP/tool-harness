#!/usr/bin/env python3
"""Add a 'Configuration-parameter training (SmolLM2)' panel to the built dashboard. usage: add_config_panel.py <dashboard dir>
Reads: config_qa/report.md, sweep/run_cfgqa_*.log + results.tsv, modeler_related build log. Idempotent."""
import sys, re, json, glob, os, time
OUT = sys.argv[1]; T = "/Users/prasu/Documents/AgenticAI/swarm-apps/sourcemind/data/training"
rep = json.loads(re.search(r"```json\n(.*?)```", open(f"{T}/admin_guide/config_qa/report.md").read(), re.S).group(1))
runs = []
for log in sorted(glob.glob(f"{T}/moe_experiments/sweep/run_cfgqa_*.log")):
    txt = open(log).read().replace("\r", "\n")
    st = re.findall(r"step\s+(\d+)/(\d+) epoch (\d+) loss ([0-9.]+)", txt)
    if not st: continue
    n = int(st[-1][0]); tot = int(st[-1][1]); ls = [float(x[3]) for x in st]
    sm = [sum(ls[max(0, i - 24):i + 1]) / len(ls[max(0, i - 24):i + 1]) for i in range(0, len(ls), max(1, len(ls) // 140))]
    nll = re.findall(r'"nll":\s*([0-9.]+)', txt)
    runs.append(dict(name=os.path.basename(log)[4:-4], n=n, tot=tot, sm=sm, nll=nll, mtime=os.path.getmtime(log)))
def spark(sm, w=520, h=120):
    if len(sm) < 2: return ""
    top = max(sm) * 1.1; pts = " ".join(f"{i * w / (len(sm) - 1):.1f},{h - v / top * h:.1f}" for i, v in enumerate(sm))
    return f'<svg viewBox="0 0 {w} {h}" style="width:100%;height:120px;background:#0b1220;border-radius:6px"><polyline points="{pts}" fill="none" stroke="#34d399" stroke-width="2"/></svg>'
mb = open(f"{T}/modeler/modeler_related/build.log").read(); g = re.findall(r"gen (\d+)/(\d+)", mb)
quick = [l.split("\t") for l in open(f"{T}/moe_experiments/sweep/results.tsv") if l.startswith("lrrank")]
def tr(cells): return "<tr>" + "".join(f"<td style='padding:5px 10px;border-bottom:1px solid #1f2937'>{c}</td>" for c in cells) + "</tr>"
ta = rep["trainAngles"]; te = rep["testAngles"]
rows = "".join(tr([a, ta.get(a, 0), te.get(a, 0)]) for a in ["default", "restart", "category", "values", "related", "category_list", "symptom", "explain", "scenario"])
runhtml = ""
for r in runs:
    pct = 100 * r["n"] / r["tot"]
    runhtml += f"<div style='margin:10px 0'><b>{r['name']}</b>: step {r['n']} of {r['tot']} ({pct:.0f}%)" + (f", held-out loss {r['nll'][0]} before and {r['nll'][1]} after" if len(r['nll']) > 1 else ", held-out loss is logged when the run ends") + f"<div style='height:8px;background:#1f2937;border-radius:4px;margin:6px 0'><div style='height:8px;width:{pct:.0f}%;background:#34d399;border-radius:4px'></div></div>{spark(r['sm'])}<div style='font-size:12px;color:#9ca3af'>training loss, smoothed over 25 steps (the exact-answer rows are easy, so it drops fast)</div></div>"
qrows = "".join(tr(["rank " + c[1], c[2], c[5].split("=")[1][:5]]) for c in quick)
panel = f"""<!--cfgpanel--><section style="background:#111827;border:1px solid #374151;border-radius:10px;padding:14px 16px;margin:0 0 18px;color:#e5e7eb;font-size:14px">
<h2 style="margin:0 0 4px;font-size:16px">Configuration-parameter training (SmolLM2-360M)</h2>
<div style="color:#9ca3af;font-size:12px;margin-bottom:8px">snapshot {time.strftime('%d %b %Y %H:%M')} · separate from the Modeler runs below · rule: a round counts only if held-out improves</div>
<div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0">
{''.join(f"<div style='background:#0b1220;border-radius:8px;padding:8px 12px;min-width:110px'><div style='font-size:22px;font-weight:700'>{v}</div><div style='font-size:12px;color:#9ca3af'>{k}</div></div>" for k, v in [("parameters", rep["parameters"]), ("training rows", f"{rep['trainRows']:,}"), ("held-out questions", rep["testQuestions"]), ("retriever rows", f"{rep['retrieverTrainRows']:,}"), ("scenarios verified", f"{rep['scenariosVerified']} ({rep['scenariosHeldOut']} held out)")])}</div>
{runhtml or "<div>No training run has logged a step yet.</div>"}
<details open><summary style="cursor:pointer;margin:8px 0">Questions per angle</summary><table style="width:100%;border-collapse:collapse"><tr><th align=left>angle</th><th align=left>training</th><th align=left>held-out test</th></tr>{rows}</table></details>
<details><summary style="cursor:pointer;margin:8px 0">Quick settings check (1,200 rows, 1 epoch; untrained held-out loss 2.743)</summary><table style="width:100%;border-collapse:collapse"><tr><th align=left>rank</th><th align=left>lr</th><th align=left>held-out loss</th></tr>{qrows}</table></details>
<div style="margin-top:8px;color:#9ca3af;font-size:12px">Dataset: exact facts from the registry (default, restart, category, values, related), agent-written explanations, symptom questions without the parameter name, and checked scenarios. One angle per parameter is never trained. Modeler related-question build: {g[-1][0] + ' of ' + g[-1][1] + ' question groups written' if g else 'not started'}.</div></section>"""
p = f"{OUT}/index.html"; h = open(p).read()
h = re.sub(r"<!--cfgpanel-->.*?</section>", "", h, flags=re.S)
m = re.search(r'<div class="wrap">', h); assert m, "wrap not found"
h = h[:m.end()] + panel + h[m.end():]
open(p, "w").write(h); print("panel added", len(panel), [r["name"] + f" {r['n']}/{r['tot']}" for r in runs])
