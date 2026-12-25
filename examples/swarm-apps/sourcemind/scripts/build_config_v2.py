#!/usr/bin/env python3
"""Dataset v2 for the config-parameter memory model, built from registry.json + the v1 TRAIN rows only (never sft_valid).
Targets the failures seen in evaluation: symptom (description -> parameter name), explain, related (both directions).
Rows whose question equals a held-out question (varied_evalset original/question, sft_valid) are dropped.  usage: build_config_v2.py [round]"""
import json,random,collections,sys,os
R=sys.argv[1] if len(sys.argv)>1 else "1"
B="data/training/"; O=B+"admin_guide/config_qa_v2/"+("" if R=="1" else f"round{R}/")
P=json.load(open(B+"admin_guide/config_params/registry.json"))["params"]; byname={p["name"]:p for p in P}
old=[json.loads(l) for l in open(B+"admin_guide/config_qa/sft_train.jsonl")]
held={r["messages"][0]["content"].strip().lower() for r in map(json.loads,open(B+"admin_guide/config_qa/sft_valid.jsonl"))}
for x in json.load(open(B+"admin_guide/config_qa/varied_evalset.json")): held|={x["question"].strip().lower(),x["original"].strip().lower()}
random.seed(int(R)*17+3); os.makedirs(O,exist_ok=True)
def dot(s):s=s.strip();return s if s.endswith((".","!","?")) else s+"."
def dflt(p):d=p["default"];return "The record lists no default value." if d in (None,"") else f"Its default is {d}."
def rs(p):return "Changing it requires a restart." if p["needsRestart"] else "Changing it does not require a restart."
def row(kind,i,q,a,p):return {"id":f'{p}_v2_{kind}_{i}',"confirmed":True,"skill":"config_param","question_type":kind,"guide_name":"Administrators User Guide","source":"v2-registry","topic":p,"messages":[{"role":"user","content":q},{"role":"assistant","content":a}]}
new=[]
for p in P:
    n=p["name"];desc=dot(p["description"]);feat=p["feature"].strip().rstrip(".");cat=p["category"]
    base=f"{desc} {dflt(p)} {rs(p)}"
    # symptom / reverse: description or feature -> parameter name (the weak spot)
    ans=f"The parameter is {n}. {base} It belongs to {cat}."
    qs=[f"Which configuration parameter does this: {desc}",f"What setting is described as follows: {desc}",
        f"Name the parameter whose purpose is: {desc}",f"I need to handle this: {feat}. Which parameter should I configure?",
        f"Which parameter in the {cat} category is about {feat}?",f"We want to control the following in AS: {feat}. What setting handles this?"]
    for i,q in enumerate(qs):new.append(row("symptom",f"r{i}",q,ans,n))
    # explain: name -> purpose, with exact default / restart / category
    ex=f"{n} {desc[0].lower()+desc[1:]} {dflt(p)} {rs(p)} It is categorized under {cat}."
    for i,q in enumerate([f"Describe what {n} does.",f"What is the purpose of the parameter {n}?",f"Explain the configuration parameter {n}, including its default and restart behaviour."]):
        new.append(row("explain",f"e{i}",q,ex,n))
    # default / restart / values phrasings
    dv=dflt(p); new.append(row("default","d0",f"What value does {n} take when nothing is configured?",f"{n}: {dv[0].lower()+dv[1:] if dv.startswith('Its') else dv}".replace("Its default","its default"),n))
    new.append(row("restart","s0",f"After I change {n}, do I need to restart AS?",("Yes. " if p["needsRestart"] else "No. ")+f"{n}: {rs(p).lower()}",n))
# round 2+: LLM-written symptom questions (parameter name hidden in the question) and no-default emphasis
import os
if int(R)>=2:
    f=B+"admin_guide/config_qa_v2/symptom_llm.jsonl"
    if os.path.exists(f):
        for l in open(f):
            g=json.loads(l);p=byname[g["name"]];n=p["name"];desc=dot(p["description"]);cat=p["category"]
            ans=f"The parameter is {n}. {desc} {dflt(p)} {rs(p)} It belongs to {cat}."
            for i,q in enumerate(g["questions"]):new.append(row("symptom",f"l{i}",q,ans,n))
    for p in P:
        if p["default"] in (None,""):
            n=p["name"];desc=dot(p["description"])
            for i,q in enumerate([f"Does {n} have a default value?",f"What is the default value of {n}?",f"Which default does {n} ship with?"]):
                new.append(row("default",f"n{i}",q,f"{n} has no default value; the record lists none.",n))
            for i,q in enumerate([f"What does {n} do and what is its default?",f"Tell me about {n}: purpose, default, restart."]):
                new.append(row("explain",f"n{i}",q,f"{n} {desc[0].lower()+desc[1:]} The record lists no default value. {rs(p)} It is categorized under {p['category']}.",n))
# related, both directions
dep=collections.defaultdict(list);act=collections.defaultdict(list)
for p in P:
    for d in p["dependsOn"]:dep[d].append(p["name"])
    for a in p["activates"]:act[a].append(p["name"])
for p in P:
    n=p["name"]
    if p["dependsOn"]:
        L=", ".join(p["dependsOn"])
        for i,q in enumerate([f"Which parameters does {n} depend on?",f"What must be configured together with {n}?",f"Which parameters are related to {n}?"]):new.append(row("related",f"x{i}",q,f"{n} works together with {L}.",n))
    if p["activates"]:
        L=", ".join(p["activates"])
        for i,q in enumerate([f"What does {n} activate?",f"Which parameters take effect after {n} is set?"]):new.append(row("related",f"a{i}",q,f"{n} works together with {L}; they take effect after it is set.",n))
for t,ns in dep.items():
    for i,q in enumerate([f"Which parameters depend on {t}?",f"Which parameters are related to {t}?"]):new.append(row("related",f"y{i}",q,f"{', '.join(ns)} work together with {t}.",t))
# keep useful v1 train rows (sampled), drop anything equal to a held-out question
keep=collections.defaultdict(list)
for r in old:keep[r["question_type"]].append(r)
quota={"category":0 if int(R)>=2 else 600,"restart":1791,"default":1458,"values":840,"symptom":940,"explain":591,"related":192,"category_list":0 if int(R)>=2 else 184,"scenario":149}
rows=[r for k,v in keep.items() for r in random.sample(v,min(quota.get(k,len(v)),len(v)))]+new
rows=[r for r in rows if r["messages"][0]["content"].strip().lower() not in held]
random.shuffle(rows)
open(O+"train.jsonl","w").write("\n".join(json.dumps(r) for r in rows)+"\n")
c=collections.Counter(r["question_type"] for r in rows);print(len(rows),dict(c))
