#!/usr/bin/env python3
"""build_mixed.py: one training file with three dataset labels (skill = modeler | config | ascs); held-out rows flagged split=heldout.
   Output data/training/moe_experiments/sweep/mixed_all.jsonl"""
import json,os
T="data/training/"
SRC={"modeler":["modeler/modeler_related"],"config":["admin_guide/config_qa"],"ascs":["ascs_apis/ascs_api/knowledge","ascs_apis/ascs_api/practical","ascs_apis/ascs_api/procedures2","ascs_apis/ascs_api/hierarchies"]}
out=open(T+"moe_experiments/sweep/mixed_all.jsonl","w"); n={}
for dom,dirs in SRC.items():
    for d in dirs:
        for f,held in [("sft_train.jsonl",False),("sft_valid.jsonl",True)]:
            p=f"{T}{d}/{f}"
            if not os.path.exists(p): continue
            for l in open(p):
                x=json.loads(l); x["orig_skill"]=x.get("skill"); x["skill"]=dom; x["part"]=d
                if held: x["split"]="heldout"
                out.write(json.dumps(x)+"\n"); k=(dom,"held" if held else "train"); n[k]=n.get(k,0)+1
print(n)
