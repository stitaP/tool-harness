"""Evaluate fine-tuned Qwen3.5-4B directly (port 8081) and end-to-end via SourceMind RAG (port 4707)."""

import json
import re
import sys
import urllib.request
import urllib.error


LLM_ENDPOINT = "http://127.0.0.1:8081/v1/chat/completions"
SOURCEMIND_URL = "http://127.0.0.1:4707"
KB_EMAIL = "kb@sourcemind.local"
KB_PASSWORD = "sourcemind123"
KB_NOTEBOOK_ID = "32e0089adad21fe30296"

GROUNDED_SYSTEM = (
    "You are SourceMind, a highly accurate company knowledge & engineering assistant grounded strictly in the provided source passages.\n"
    "Rules:\n"
    "1. Answer ONLY using facts, parameters, schemas, XQL tags, and REST API endpoints present in the numbered passages [1]..[N].\n"
    "2. Cite every factual statement inline using [1], [2], etc. matching the passage number.\n"
    '3. When the user asks for an XQL query or API request, output a complete, runnable XQL XML (<Query type="XQL">...</Query>) or HTTP/JSON API request inside fenced code blocks using exact tag names, attributes, endpoints, and parameter names from the passages.\n'
    '4. If the passages do not contain enough information to answer, clearly state: "The included sources do not contain enough information to answer this question."'
)


def http_json(url: str, payload: dict | None = None, cookie: str | None = None, timeout: int = 120) -> tuple[dict, str]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        set_cookie = resp.headers.get("Set-Cookie", "")
        body = json.loads(resp.read().decode("utf-8"))
        return body, set_cookie


def strip_thinking(text: str) -> str:
    return re.sub(r"<think>[\s\S]*?</think>", "", text, flags=re.I).strip()


def call_llm(messages: list[dict], model: str) -> str:
    body, _ = http_json(
        LLM_ENDPOINT,
        {
            "model": model,
            "messages": messages,
            "temperature": 0.0,
            "max_tokens": 900,
            "chat_template_kwargs": {"enable_thinking": False},
        },
        timeout=180,
    )
    return strip_thinking(body["choices"][0]["message"]["content"])


def run_direct_eval(model: str) -> tuple[int, int]:
    cases = [
        {
            "name": "Grounded XQL query construction",
            "messages": [
                {"role": "system", "content": GROUNDED_SYSTEM},
                {
                    "role": "user",
                    "content": (
                        "Source Passages:\n\n"
                        "[1] Source: Developers User Guide | Section: XQL Query Reference\n"
                        "Use <xql:XQL xmlns:xql=\"http://symphonyrpm.com/xql/4.9\" returnFullPath=\"true\"> with "
                        "<MemberProperties includeChildCount=\"Estimated\" includeIsLeaf=\"true\" /> inside <ascs:getQueryResults><startQuery modelName=\"Wheeling Cycles\">.\n"
                        "Slices: Dimension Time Member qname=\"All Time\". Rows: Dimension Measures Member qname=\"Sales\". Columns: Dimension Customer Member qname=\"All Customers\".\n\n"
                        "Question: Write the complete XQL XML query inside getQueryResults for Wheeling Cycles showing Sales on Rows, All Customers on Columns, and All Time in Slices with MemberProperties."
                    ),
                },
            ],
            "checks": [r"<xql:XQL", r"<Slices>", r"<Rows>", r"<Columns>", r"All Customers", r"\[1\]"],
        },
        {
            "name": "Grounded ASCS openSession SOAP request",
            "messages": [
                {"role": "system", "content": GROUNDED_SYSTEM},
                {
                    "role": "user",
                    "content": (
                        "Source Passages:\n\n"
                        "[1] Source: Developers User Guide | Section: ASCS API: openSession\n"
                        "ASCS uses <env:Envelope xmlns:env=\"http://www.w3.org/2003/05/soap-envelope\" xmlns:ascs=\"http://symphonyrpm.com/ascs/4.9\">. "
                        "To open a session send <ascs:openSession userName=\"admin\" password=\"admin\" language=\"en-US\" /> inside <env:Body>.\n\n"
                        "Question: Construct the ASCS SOAP XML request to open a session as user admin with language en-US."
                    ),
                },
            ],
            "checks": [r"<env:Envelope", r"<env:Body>", r"<ascs:openSession", r"en-US", r"\[1\]"],
        },
        {
            "name": "Grounded Function Reference Q&A (DATEVALUE)",
            "messages": [
                {"role": "system", "content": GROUNDED_SYSTEM},
                {
                    "role": "user",
                    "content": (
                        "Source Passages:\n\n"
                        "[1] Source: Modeler User Guide | Section: Schema\nOracle NUMBER(20) maps to Float.\n\n"
                        "[2] Source: Function Reference Guide | Section: DATEVALUE\n"
                        "DATEVALUE( ) Description: Converts a string that has format 'YYYY-MM-DD' to a date. Returns date value. "
                        "Category: Date. Syntax: DATEVALUE(string). Scope: Custom Formulae and Calculated Members.\n\n"
                        "Question: What is the syntax, format, and scope of DATEVALUE?"
                    ),
                },
            ],
            "checks": [r"DATEVALUE\(string\)", r"YYYY-MM-DD", r"Custom Formulae", r"\[2\]"],
        },
        {
            "name": "Strict Grounded Refusal",
            "messages": [
                {"role": "system", "content": GROUNDED_SYSTEM},
                {
                    "role": "user",
                    "content": (
                        "Source Passages:\n\n"
                        "[1] Source: Database_Configuration_and_Logging_Guide\n"
                        "CREATE TABLE as_query_weight_factors_properties (query_factor varchar NOT NULL, factor_min numeric NOT NULL).\n\n"
                        "Question: What is the REST endpoint for Kubernetes pod autoscaling?"
                    ),
                },
            ],
            "checks": [r"do not contain enough information"],
        },
        {
            "name": "Plasma JSON API Extraction",
            "messages": [
                {
                    "role": "system",
                    "content": 'You are an Plasma assistant. Classify the user request and extract params. Return ONLY valid JSON: {"intent":"...","api_name":"...","params":{...}}',
                },
                {
                    "role": "user",
                    "content": 'Construct a dimension named "RegionDim" in the model "WorldwideMarkets".',
                },
            ],
            "checks": [r'"intent"\s*:\s*"api"', r'"api_name"\s*:\s*"create-dimension"', r'"WorldwideMarkets"', r'"RegionDim"'],
        },
        {
            "name": "Standalone XQL Query Generation",
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You are an AnalyticServer XQL and ASCS API engineering assistant. "
                        'Generate accurate, complete, syntactically valid XQL XML queries (<xql:XQL> / <Query type="XQL">) '
                        "and ASCS SOAP/XML API requests (<env:Envelope> / <ascs:...>) matching Circana AnalyticServer v18.1 documentation."
                    ),
                },
                {
                    "role": "user",
                    "content": 'Write a complete AnalyticServer XQL query for model "Wheeling Cycles" with Time ("!All Time") on Slices, Measures ("sales") on Rows, and Region ("All Regions") on Columns.',
                },
            ],
            "checks": [r"<(xql:XQL|Query\b)", r"<Slices>", r"<Rows>", r"<Columns>", r"<Dimension", r"<Member"],
        },
    ]

    passed = 0
    print("\n=== Direct Model Evaluation ===")
    for c in cases:
        out = call_llm(c["messages"], model)
        missing = [pat for pat in c["checks"] if not re.search(pat, out, re.I)]
        ok = len(missing) == 0
        passed += int(ok)
        print(f"[{'PASS' if ok else 'FAIL'}] {c['name']}")
        if not ok:
            print("  Missing patterns:", missing)
            print("  Output:", out[:400].replace("\n", " "))
    return passed, len(cases)


def run_sourcemind_e2e() -> tuple[int, int]:
    try:
        _, set_cookie = http_json(f"{SOURCEMIND_URL}/api/auth/login", {"email": KB_EMAIL, "password": KB_PASSWORD})
    except Exception as e:
        print(f"\n[SKIP] SourceMind server not reachable at {SOURCEMIND_URL}: {e}")
        return 0, 0

    cookie = set_cookie.split(";")[0]
    questions = [
        ("XQL query with MemberProperties", "Write an XQL query for Wheeling Cycles using MemberProperties and Slices, Rows, Columns.", [r"<(xql:XQL|Query)", r"<Slices|<Rows|<Columns"]),
        ("ASCS openSession API", "How do I construct an ASCS openSession SOAP request?", [r"openSession", r"SessionID|Envelope|ascs"]),
        ("Function Reference: DATEVALUE", "What is the syntax and scope of the DATEVALUE function?", [r"DATEVALUE", r"YYYY-MM-DD|Date"]),
        ("Database Config & Logging", "What columns are in as_query_weight_factors_properties?", [r"query_factor", r"factor_min"]),
        ("Release Notes v18.1", "What XQL version is recommended in AnalyticServer Release Notes v18.1?", [r"5\.1|XQL"]),
        ("Off-topic refusal", "Who won the 2022 FIFA World Cup?", [r"do not contain|do not answer|not contain"]),
    ]

    passed = 0
    print("\n=== SourceMind End-to-End RAG Chat Evaluation ===")
    for name, q, checks in questions:
        res, _ = http_json(f"{SOURCEMIND_URL}/api/notebooks/{KB_NOTEBOOK_ID}/chat", {"question": q}, cookie=cookie, timeout=180)
        msg = res.get("assistantMessage", {})
        ans = msg.get("content", "")
        missing = [pat for pat in checks if not re.search(pat, ans, re.I)]
        ok = len(missing) == 0
        passed += int(ok)
        print(f"[{'PASS' if ok else 'FAIL'}] {name} (grounded={msg.get('grounded')}, citations={len(msg.get('citations', []))})")
        if not ok:
            print("  Missing:", missing)
            print("  Answer:", ans[:350].replace("\n", " "))
    return passed, len(questions)


def main():
    model = sys.argv[1] if len(sys.argv) > 1 else "models/Qwen3.5-4B-sourcemind"
    p1, t1 = run_direct_eval(model)
    p2, t2 = run_sourcemind_e2e()
    print(f"\nSummary: Direct={p1}/{t1}, SourceMind E2E={p2}/{t2}")
    if p1 < t1 or (t2 > 0 and p2 < t2):
        sys.exit(1)


if __name__ == "__main__":
    main()
