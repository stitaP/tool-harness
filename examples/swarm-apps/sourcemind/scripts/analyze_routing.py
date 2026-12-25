#!/usr/bin/env python3
"""Reads hits_*.json (routing counts per 'domain|category' label, block, expert) + expert_map.json; writes routing_report.md/json.
For every category: share of its routed tokens that land on each domain's assigned experts, and its top-3 experts in a few blocks."""
import json,glob,collections,sys
O='data/training/moe_experiments/qwen_mixed_eval/'
m=json.load(open('data/training/moe_experiments/sweep/expert_map.json'))
hits={}
for f in glob.glob(O+'hits_*.json'): hits.update(json.load(open(f)))
rows=[];summary={}
for lab in sorted(hits):
    dom=lab.split('|')[0]; tot=0; share={d:0 for d in m}; per_block={}
    for b,v in hits[lab].items():
        t=sum(v); tot+=t
        for d in m:
            share[d]+=sum(v[e] for e in m[d].get(b,[]))
        top=sorted(range(len(v)),key=lambda e:-v[e])[:3]
        per_block[b]=[[e,round(100*v[e]/max(t,1),1)] for e in top]
    sh={d:round(100*share[d]/max(tot,1),1) for d in m}
    summary[lab]={'tokens_x_layers':tot,'share_on_domain_experts_%':sh,'top3_by_block':per_block}
json.dump(summary,open(O+'routing_report.json','w'))
L=['| category | tokens | modeler experts | config experts | ascs experts | own-domain / uniform (6.25%) |','|---|---|---|---|---|---|']
for lab,s in summary.items():
    dom=lab.split('|')[0]; sh=s['share_on_domain_experts_%']
    L.append(f"| {lab} | {s['tokens_x_layers']//24} | {sh['modeler']} | {sh['config']} | {sh['ascs']} | {sh[dom]} |")
open(O+'routing_report.md','w').write('\n'.join(L)); print('\n'.join(L))
