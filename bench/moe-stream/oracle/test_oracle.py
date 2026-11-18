"""python3 -I test_oracle.py : the compare step flags any one-bit change and passes identical runs."""
import json, os, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__))
d = tempfile.mkdtemp()
ref = {"name": "ref", "texts": [[[[5, -0.1], [7, -2.5]], [[9, -0.01], [5, -4.0]]]]}
same = json.loads(json.dumps(ref)); same["name"] = "same"
off = json.loads(json.dumps(ref)); off["name"] = "off"; off["texts"][0][1][1][1] = -4.000000000000001
swap = json.loads(json.dumps(ref)); swap["name"] = "swap"; swap["texts"][0][0] = [[7, -0.1], [5, -2.5]]
for n, x in (("ref", ref), ("same", same), ("off", off), ("swap", swap)):
    json.dump(x, open(f"{d}/{n}.json", "w"))
def cmp(b):
    p = subprocess.run([sys.executable, "-I", f"{H}/oracle.py", "--compare", f"{d}/ref.json", f"{d}/{b}.json"], capture_output=True, text=True)
    return p.returncode, json.loads(p.stdout)
rc, j = cmp("same"); assert rc == 0 and j["bit_exact"] and j["max_abs_dlogprob"] == 0
rc, j = cmp("off"); assert rc == 1 and j["bit_exact_steps"] == 1 and 0 < j["max_abs_dlogprob"] < 1e-12 and j["top1_agreement"] == 1
rc, j = cmp("swap"); assert rc == 1 and j["top1_agreement"] == 0.5
print("oracle compare: ok")
