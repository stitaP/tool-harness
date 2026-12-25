"""Prepare curated, high-signal training/validation/test JSONL splits for Qwen3.5-4B.

Builds a clean multi-task dataset grounded in Latest_Docs/:
1. Grounded RAG Q&A (exact SourceMind `GROUNDED_SYSTEM` + `[1]..[N]` passage format)
   across all 10 Markdown guides in Latest_Docs/.
2. Accurate XQL query construction (<xql:XQL>, <Query type="XQL">, <ascs:getQueryResults>)
   in both grounded-RAG and direct modes.
3. Accurate ASCS SOAP/XML API & XMLA/MDX request construction in both grounded-RAG
   and direct modes, plus clean PlasmaStudio JSON API extraction.
4. Function Reference Guide grounded Q&A (syntax, parameters, category, scope).
5. Strict refusal discipline when provided passages do not answer the question.

Validates exact token counts with the Qwen3.5-4B tokenizer so all examples fit <= 1900 tokens.
"""

import glob
import json
import os
import random
import re
import sqlite3
from transformers import AutoTokenizer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS_DIR = os.path.join(ROOT, "Latest_Docs")
RAW_DATASET = os.path.join(DOCS_DIR, "Dataset_Editor", "merged_instruction_dataset.jsonl")
MODEL_DIR = os.path.join(ROOT, "models", "Qwen3.5-4B")
OUT_DIR = os.path.join(ROOT, "data", "training", "moe_experiments")

MAX_TOKENS = 1850

# Matches src/llm/adapter.mjs verbatim so trained behavior transfers 1:1 to SourceMind chat.
GROUNDED_SYSTEM = (
    "You are SourceMind, a highly accurate company knowledge & engineering assistant grounded strictly in the provided source passages.\n"
    "Rules:\n"
    "1. Answer ONLY using facts, parameters, schemas, XQL tags, and REST API endpoints present in the numbered passages [1]..[N].\n"
    "2. Cite every factual statement inline using [1], [2], etc. matching the passage number.\n"
    '3. When the user asks for an XQL query or API request, output a complete, runnable XQL XML (<Query type="XQL">...</Query>) or HTTP/JSON API request inside fenced code blocks using exact tag names, attributes, endpoints, and parameter names from the passages.\n'
    '4. If the passages do not contain enough information to answer, clearly state: "The included sources do not contain enough information to answer this question."'
)

DIRECT_XQL_SYSTEM = (
    "You are an AnalyticServer XQL and ASCS API engineering assistant. "
    "Generate accurate, complete, syntactically valid XQL XML queries (<xql:XQL> / <Query type=\"XQL\">) "
    "and ASCS SOAP/XML API requests (<env:Envelope> / <ascs:...>) matching Circana AnalyticServer v18.1 documentation."
)

DOC_SYSTEM = (
    "You are a helpful documentation assistant for the Analytic Server. "
    "Answer the user's questions accurately and concisely based on the Latest_Docs documentation."
)


def strip_pdf_page_headers(text: str, guide_pattern: str = r"[A-Za-z0-9_ .-]+") -> str:
    text = text.replace("\r\n", "\n")
    text = re.sub(
        rf"\n---\s*\n## Page \d+\s*\n(?:[^\n]*\n){{0,3}}?{guide_pattern}\s*\d*\s*\n",
        "\n",
        text,
    )
    text = re.sub(r"\n---\s*\n## Page \d+\s*\n", "\n", text)
    return text


def clean_xml(xml: str) -> str:
    lines = [re.sub(r"[ \t]+", " ", ln).rstrip() for ln in xml.strip().splitlines()]
    lines = [ln for ln in lines if ln.strip()]
    return "\n".join(lines)


def clean_prose(text: str, max_chars: int = 1200, trim_leading_fragment: bool = False) -> str:
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if trim_leading_fragment and text and text[0].islower():
        m = re.search(r"(?:\.\s+|\n+)([A-Z<])", text)
        if m and m.start() < 240:
            text = text[m.start(1) :].strip()
    if len(text) > max_chars:
        text = text[:max_chars].rsplit(" ", 1)[0].strip()
    return text


def infer_xql_question(xml: str, context: str) -> str:
    features = []
    if "<MemberProperties" in xml:
        features.append("MemberProperties")
    if "<CellAttributes" in xml:
        features.append("CellAttributes")
    if "<Filter" in xml:
        features.append("Filter expression")
    if "<SortGrid" in xml:
        features.append("SortGrid")
    if "<ExportResults" in xml:
        features.append("ExportResults")
    if "<TupleList" in xml or "<Tuple>" in xml:
        features.append("TupleList")
    if "<PageList" in xml:
        features.append("PageList")
    if "<Hide" in xml or "hide" in xml.lower():
        features.append("hidden axes/rows/columns")
    if "returnSQL=\"true\"" in xml:
        features.append("SQL generation (returnSQL)")

    dims = re.findall(r'<Dimension\s+name="([^"]+)"', xml)
    dims = list(dict.fromkeys(dims))[:4]
    model_m = re.search(r'modelName="([^"]+)"', xml)
    model_str = f' against model "{model_m.group(1)}"' if model_m else ""
    dim_str = f" over dimensions ({', '.join(dims)})" if dims else ""
    feat_str = f" including {', '.join(features[:3])}" if features else ""

    if "<ascs:getQueryResults" in xml or "<env:Envelope" in xml:
        return f"Construct the complete ASCS getQueryResults XQL request{model_str}{dim_str}{feat_str} based on the documented pattern."
    return f"Write the complete XQL XML query{dim_str}{feat_str} matching the documented structure."


def build_distractor_pool() -> list[tuple[str, str, str]]:
    """Collect short, clean passages from all guides to serve as realistic distractors."""
    pool = []
    for fp in sorted(glob.glob(os.path.join(DOCS_DIR, "*.md"))):
        title = os.path.splitext(os.path.basename(fp))[0]
        raw = strip_pdf_page_headers(open(fp, "r", errors="replace").read())
        paras = [p.strip() for p in re.split(r"\n{2,}", raw) if len(p.strip()) > 160]
        # Sample evenly from body (skipping copyright/TOC at start)
        body = paras[min(10, len(paras) // 10) :]
        step = max(1, len(body) // 25)
        for p in body[::step][:25]:
            txt = clean_prose(p, 750)
            if "Copyright ©" in txt or "Apache Software License" in txt or "...." in txt:
                continue
            pool.append((title, "Reference", txt))
    return pool


def make_grounded_msg(
    rng: random.Random,
    relevant_source: str,
    relevant_section: str,
    relevant_text: str,
    question: str,
    answer: str,
    distractors: list[tuple[str, str, str]],
    num_distractors: int = 2,
) -> dict:
    chosen = rng.sample(distractors, min(num_distractors, len(distractors)))
    items = [(relevant_source, relevant_section, relevant_text, True)] + [
        (s, sec, t, False) for (s, sec, t) in chosen
    ]
    rng.shuffle(items)
    rel_idx = next(i + 1 for i, item in enumerate(items) if item[3])

    # Replace placeholder {CITE} with actual [rel_idx]
    final_answer = answer.replace("{CITE}", f"[{rel_idx}]")
    passage_str = "\n\n---\n\n".join(
        f"[{i + 1}] Source: {src} | Section: {sec}\n{txt}"
        for i, (src, sec, txt, _) in enumerate(items)
    )
    return {
        "messages": [
            {"role": "system", "content": GROUNDED_SYSTEM},
            {"role": "user", "content": f"Source Passages:\n\n{passage_str}\n\nQuestion: {question}"},
            {"role": "assistant", "content": final_answer},
        ]
    }


def extract_xql_and_ascs(rng: random.Random, distractors: list) -> list[dict]:
    dev_path = os.path.join(DOCS_DIR, "Developers User Guide.md")
    if not os.path.exists(dev_path):
        return []
    raw = strip_pdf_page_headers(open(dev_path, "r", errors="replace").read(), r"Developers User Guide[^\n]*")
    examples = []
    seen_xml = set()

    # 1. Extract <Query type="XQL">...</Query> and <xql:XQL>...</xql:XQL>
    for pattern in [
        r"<Query\b[^>]*>[\s\S]{60,2600}?</Query>",
        r"<xql:XQL\b[\s\S]{60,2400}?</xql:XQL>",
    ]:
        for m in re.finditer(pattern, raw):
            xml = clean_xml(m.group(0))
            if "....." in xml or "Define dimensions" in xml or len(xml) < 100 or len(xml) > 2200:
                continue
            fp = re.sub(r"\s+", "", xml)[:180]
            if fp in seen_xml:
                continue
            seen_xml.add(fp)

            before = clean_prose(raw[max(0, m.start() - 650) : m.start()], 600, trim_leading_fragment=True)
            passage = f"{before}\n\n{xml}" if before else xml
            passage = clean_prose(passage, 1750)
            q = infer_xql_question(xml, before)

            examples.append(
                make_grounded_msg(
                    rng,
                    "Developers User Guide",
                    "XQL Query Reference",
                    passage,
                    q,
                    f"Here is the documented XQL query {{CITE}}:\n\n```xml\n{xml}\n```",
                    distractors,
                    num_distractors=1,
                )
            )
            # Also add a direct XQL construction sample for clean standalone queries
            if before and len(before) > 80:
                examples.append({
                    "messages": [
                        {"role": "system", "content": DIRECT_XQL_SYSTEM},
                        {"role": "user", "content": f"Context: {before[-320:]}\n\n{q}"},
                        {"role": "assistant", "content": f"```xml\n{xml}\n```"},
                    ]
                })

    # 2. Extract complete <env:Envelope>...</env:Envelope> ASCS API requests (skip responses/faults)
    seen_ops = {}
    for m in re.finditer(r"<env:Envelope\b[\s\S]{60,2600}?</env:Envelope>", raw):
        xml = clean_xml(m.group(0))
        if "Response>" in xml or "<env:Fault" in xml or "Define your ASCS request" in xml:
            continue
        op_m = re.search(r"<ascs:([a-z][A-Za-z0-9_]+)\b", xml)
        if not op_m:
            continue
        op = op_m.group(1)
        if op == "SessionID":
            # find body operation
            body_m = re.search(r"<env:Body>[\s\S]*?<ascs:([a-z][A-Za-z0-9_]+)\b", xml)
            op = body_m.group(1) if body_m else op
        seen_ops.setdefault(op, []).append((m.start(), xml))

    # 3. Also extract standalone <ascs:op>...</ascs:op> blocks so all ~90+ ASCS APIs are covered
    for m in re.finditer(r"<ascs:([a-z][A-Za-z0-9_]+)\b(?![^>]*Response)[\s\S]{15,1800}?</ascs:\1>", raw):
        op = m.group(1)
        if op.endswith("Response") or op == "SessionID":
            continue
        xml = clean_xml(m.group(0))
        if len(xml) > 1900:
            continue
        seen_ops.setdefault(op, []).append((m.start(), xml))

    for op, entries in seen_ops.items():
        # Take up to 3 diverse examples per ASCS operation
        for pos, xml in entries[:3]:
            fp = re.sub(r"\s+", "", xml)[:160]
            if fp in seen_xml:
                continue
            seen_xml.add(fp)
            before = clean_prose(raw[max(0, pos - 600) : pos], 550, trim_leading_fragment=True)
            passage = clean_prose(f"{before}\n\n{xml}" if before else xml, 1700)
            q_rag = f"Construct an ASCS API request for `{op}` based on the documentation."
            examples.append(
                make_grounded_msg(
                    rng,
                    "Developers User Guide",
                    f"ASCS API: {op}",
                    passage,
                    q_rag,
                    f"To invoke the `{op}` ASCS API, send the following XML request {{CITE}}:\n\n```xml\n{xml}\n```",
                    distractors,
                    num_distractors=1,
                )
            )
            examples.append({
                "messages": [
                    {"role": "system", "content": DIRECT_XQL_SYSTEM},
                    {"role": "user", "content": f"Write a complete AnalyticServer ASCS `{op}` XML request." + (f" Details: {before[-250:]}" if before else "")},
                    {"role": "assistant", "content": f"```xml\n{xml}\n```"},
                ]
            })

    # 4. Extract XMLA <Discover> / <Execute> blocks
    for m in re.finditer(r"<(?:Discover|Execute)\b[\s\S]{40,1800}?</(?:Discover|Execute)>", raw):
        xml = clean_xml(m.group(0))
        fp = re.sub(r"\s+", "", xml)[:160]
        if fp in seen_xml:
            continue
        seen_xml.add(fp)
        before = clean_prose(raw[max(0, m.start() - 500) : m.start()], 450, trim_leading_fragment=True)
        passage = clean_prose(f"{before}\n\n{xml}", 1650)
        tag = "Discover" if xml.startswith("<Discover") else "Execute"
        examples.append(
            make_grounded_msg(
                rng,
                "Developers User Guide",
                f"XMLA {tag} API",
                passage,
                f"Write the XMLA `{tag}` request matching the documented structure.",
                f"Here is the documented XMLA `{tag}` request {{CITE}}:\n\n```xml\n{xml}\n```",
                distractors,
                num_distractors=1,
            )
        )

    return examples


def extract_function_reference_rag(rng: random.Random, distractors: list) -> list[dict]:
    fpath = os.path.join(DOCS_DIR, "Function Reference Guide.md")
    if not os.path.exists(fpath):
        return []
    raw = strip_pdf_page_headers(open(fpath, "r", errors="replace").read(), r"Function Reference Guide[^\n]*")
    blocks = re.findall(
        r"(?:^|\n)([A-Za-z][A-Za-z0-9_]*\(\s*\)\s*\nDescription\s*\n[\s\S]{50,1500}?)(?=\n[A-Za-z][A-Za-z0-9_]*\(\s*\)\s*\nDescription|\Z)",
        raw,
    )
    examples = []
    for blk in blocks:
        blk = clean_prose(blk, 1400)
        name_m = re.match(r"([A-Za-z][A-Za-z0-9_]*)\s*\(", blk)
        if not name_m:
            continue
        fn = name_m.group(1)
        desc_m = re.search(r"Description\s*\n([\s\S]+?)(?=\n(?:Category|Syntax|Parameters|Scope|Notes)\b|\Z)", blk)
        cat_m = re.search(r"Category\s*\n([^\n]+)", blk)
        syn_m = re.search(r"Syntax\s*\n([^\n]+)", blk)
        param_m = re.search(r"Parameters\s*\n([\s\S]+?)(?=\n(?:Scope|Notes|Example)\b|\Z)", blk)
        scope_m = re.search(r"Scope\s*\n([^\n]+)", blk)
        if not desc_m or not syn_m:
            continue

        parts = [f"`{fn}` {desc_m.group(1).strip()} {{CITE}}."]
        if cat_m:
            parts.append(f"- **Category**: {cat_m.group(1).strip()} {{CITE}}")
        parts.append(f"- **Syntax**: `{syn_m.group(1).strip()}` {{CITE}}")
        if param_m:
            p_clean = re.sub(r"\s+", " ", param_m.group(1)).strip()[:320]
            parts.append(f"- **Parameters**: {p_clean} {{CITE}}")
        if scope_m:
            parts.append(f"- **Scope**: {scope_m.group(1).strip()} {{CITE}}")
        ans = "\n".join(parts)

        q = rng.choice([
            f"What is the syntax, parameters, and scope of the {fn} function?",
            f"How does the {fn} function work in AnalyticServer?",
        ])
        examples.append(
            make_grounded_msg(rng, "Function Reference Guide", fn, blk, q, ans, distractors, num_distractors=2)
        )
    return examples


def extract_guide_section_rag(rng: random.Random, distractors: list) -> list[dict]:
    """Build RAG-grounded Q&A examples from clean chunks across all 10 Latest_Docs guides in SQLite."""
    examples = []
    db_path = os.path.join(ROOT, "data", "sourcemind.sqlite")
    if not os.path.exists(db_path):
        return examples

    conn = sqlite3.connect(db_path)
    rows = conn.execute(
        """
        SELECT s.title, c.heading, c.text
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE s.notebook_id = '32e0089adad21fe30296'
          AND length(c.text) BETWEEN 220 AND 1100
        """
    ).fetchall()
    conn.close()

    by_source = {}
    for src_title, heading, text in rows:
        if "Copyright ©" in text or "Apache Software License" in text or "...." in text or text.count("|") > 10:
            continue
        if text.strip().startswith(("Contents", "---", "## Page")):
            continue
        by_source.setdefault(src_title, []).append((heading or src_title, clean_prose(text, 950, trim_leading_fragment=True)))

    for src_title, items in by_source.items():
        rng.shuffle(items)
        added = 0
        for heading, body in items:
            if len(body) < 160:
                continue
            sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", body.replace("\n", " ")) if len(s.strip()) >= 28]
            if len(sentences) < 2:
                continue
            # Extract a salient phrase/identifier from the first sentence for a natural targeted question
            topic = None
            id_m = re.search(r"`([A-Za-z0-9_.-]{3,50})`|\b([A-Z][a-zA-Z0-9]{3,35}(?:[A-Z][a-zA-Z0-9]+)+)\b", body)
            if id_m:
                topic = id_m.group(1) or id_m.group(2)
            elif heading and not heading.startswith("Page ") and len(heading) > 4:
                topic = heading.strip(" *:")

            if not topic:
                continue

            summary = " ".join(sentences[:3]).strip()
            q = rng.choice([
                f"What does {src_title} say about {topic}?",
                f"Explain {topic} based on the provided documentation.",
            ])
            ans = f"Based on the documentation for **{topic}**, {summary[0].lower() + summary[1:] if len(summary) > 1 and not summary[:2].isupper() else summary} {{CITE}}"
            if not ans.endswith((".", "{CITE}")):
                ans += "."
            examples.append(
                make_grounded_msg(rng, src_title, heading, body, q, ans, distractors, num_distractors=2)
            )
            added += 1
            if added >= 35:
                break

    return examples


def build_refusal_examples(rng: random.Random, distractors: list) -> list[dict]:
    unanswerable_questions = [
        "Who won the 2022 FIFA World Cup?",
        "What is the current stock price of NVIDIA?",
        "Give me a recipe for sourdough bread.",
        "What is the REST endpoint URL for deploying Kubernetes pods in AWS EKS?",
        "What is the default port for PostgreSQL 17 on Ubuntu 24.04?",
        "Which GraphQL mutation deletes an AnalyticServer tenant?",
        "What is the value of the `QuantumCacheCompressionRatio` parameter in AnalyticServer v18.1?",
        "Write a Terraform module to provision an S3 bucket.",
        "How do I configure OAuth2 PKCE login in Firebase Authentication?",
        "What was Circana's Q4 2025 revenue?",
        "Write an XQL query using the undocumented `<NeuralForecast>` tag.",
        "What is the Python 3.14 GIL removal benchmark score?",
        "Which REST DELETE endpoint removes an ASCS session via JSON?",
        "How many GPUs are required to run AnalyticServer v18.1?",
        "What is the SQLite WAL checkpoint interval in SourceMind?",
        "Who is the current CEO of OpenAI?",
        "How do I enable WebSockets in nginx.conf?",
        "What is the syntax of the `HyperbolicFourierTransform()` function in Function Reference Guide?",
    ]
    out = []
    for q in unanswerable_questions:
        chosen = rng.sample(distractors, min(3, len(distractors)))
        passage_str = "\n\n---\n\n".join(
            f"[{i + 1}] Source: {src} | Section: {sec}\n{txt}"
            for i, (src, sec, txt) in enumerate(chosen)
        )
        out.append({
            "messages": [
                {"role": "system", "content": GROUNDED_SYSTEM},
                {"role": "user", "content": f"Source Passages:\n\n{passage_str}\n\nQuestion: {q}"},
                {"role": "assistant", "content": "The included sources do not contain enough information to answer this question."},
            ]
        })
    return out


def load_clean_merged_dataset(rng: random.Random, distractors: list) -> tuple[list[dict], list[dict]]:
    kept_api = []
    kept_doc = []
    seen_q = set()

    with open(RAW_DATASET, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            obj = json.loads(line)
            msgs = obj.get("messages", [])
            if len(msgs) < 3:
                continue
            sys_c = msgs[0].get("content", "").strip()
            usr_c = msgs[1].get("content", "").strip()
            ast_c = msgs[2].get("content", "").strip()
            if not usr_c or not ast_c:
                continue
            if len(sys_c) + len(usr_c) + len(ast_c) > 2800:
                continue

            if "Plasma assistant" in sys_c:
                # Validate JSON output
                try:
                    json.loads(ast_c)
                except Exception:
                    continue
                key = f"plasma:{usr_c.lower()}"
                if key in seen_q:
                    continue
                seen_q.add(key)
                kept_api.append({
                    "messages": [
                        {"role": "system", "content": sys_c},
                        {"role": "user", "content": usr_c},
                        {"role": "assistant", "content": ast_c},
                    ]
                })
                continue

            # Filter noisy doc rows
            if re.search(r"\|\s*---", usr_c) or usr_c.startswith("What is |") or usr_c.count("|") >= 2:
                continue
            if re.match(r"^What is Page \d+", usr_c):
                continue
            if len(ast_c) < 40:
                continue
            if ast_c.endswith((":", "Parameters:", "see below:", "below:")) and len(ast_c) < 160:
                continue
            if ast_c[0].islower() and not ast_c.startswith(("e.g.", "i.e.", "http", "<")):
                continue
            if "Copyright ©" in ast_c or "....." in ast_c:
                continue

            key = f"doc:{usr_c.lower()[:120]}"
            if key in seen_q:
                continue
            seen_q.add(key)

            kept_doc.append({
                "messages": [
                    {"role": "system", "content": sys_c},
                    {"role": "user", "content": usr_c},
                    {"role": "assistant", "content": ast_c},
                ]
            })

    # Prioritize high-value technical Q&A
    rng.shuffle(kept_doc)
    priority = [
        r for r in kept_doc
        if any(
            k in (r["messages"][1]["content"] + " " + r["messages"][2]["content"]).lower()
            for k in ("xql", "ascs", "xmla", "mdx", "parameter", "syntax", "timeout", "cache", "database", "logging", "dimension", "member", "formula", "function", "plasma", "v18.1", "rule", "write-back", "uev")
        )
    ]
    other = [r for r in kept_doc if r not in priority]
    selected_doc = priority[:900] + other[:250]

    # Also convert a subset of clean Q&A into grounded RAG format so grounded citation style is heavily reinforced
    rag_from_doc = []
    for r in selected_doc[:250]:
        q = r["messages"][1]["content"]
        a = r["messages"][2]["content"]
        # Only convert informative non-table Q&A
        if len(a) >= 80 and len(a) <= 900 and "|" not in a[:30]:
            rag_ans = a.rstrip()
            if not rag_ans.endswith((".", "`", "```")):
                rag_ans += "."
            rag_ans = f"{rag_ans} {{CITE}}"
            rag_from_doc.append(
                make_grounded_msg(rng, "Analytic Server Documentation", "Technical Reference", a, q, rag_ans, distractors, num_distractors=2)
            )

    return kept_api, selected_doc + rag_from_doc


def filter_by_token_length(records: list[dict], tokenizer, max_tokens: int) -> list[dict]:
    valid = []
    dropped = 0
    for rec in records:
        toks = tokenizer.apply_chat_template(rec["messages"], return_dict=False)
        if len(toks) <= max_tokens:
            valid.append(rec)
        else:
            dropped += 1
    if dropped:
        print(f"Filtered {dropped} records exceeding {max_tokens} tokens")
    return valid


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    rng = random.Random(42)

    print("Loading tokenizer for token-length verification...")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR)

    distractors = build_distractor_pool()
    print(f"Built distractor pool: {len(distractors)} passages across Latest_Docs")

    kept_api, doc_records = load_clean_merged_dataset(rng, distractors)
    xql_ascs_records = extract_xql_and_ascs(rng, distractors)
    func_rag_records = extract_function_reference_rag(rng, distractors)
    guide_rag_records = extract_guide_section_rag(rng, distractors)
    refusal_records = build_refusal_examples(rng, distractors)

    combined = (
        kept_api
        + doc_records
        + xql_ascs_records
        + func_rag_records
        + guide_rag_records
        + refusal_records * 3
    )

    combined = filter_by_token_length(combined, tokenizer, MAX_TOKENS)
    rng.shuffle(combined)

    n_total = len(combined)
    n_val = max(60, int(n_total * 0.05))
    n_test = max(60, int(n_total * 0.05))

    valid_rows = combined[:n_val]
    test_rows = combined[n_val : n_val + n_test]
    train_rows = combined[n_val + n_test :]

    for name, rows in [("train.jsonl", train_rows), ("valid.jsonl", valid_rows), ("test.jsonl", test_rows)]:
        with open(os.path.join(OUT_DIR, name), "w", encoding="utf-8") as out:
            for r in rows:
                out.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(
        f"Prepared dataset in {OUT_DIR}: train={len(train_rows)}, valid={len(valid_rows)}, test={len(test_rows)} | "
        f"api={len(kept_api)}, doc_and_rag={len(doc_records)}, xql_ascs={len(xql_ascs_records)}, "
        f"func_rag={len(func_rag_records)}, guide_rag={len(guide_rag_records)}, refusal={len(refusal_records)*3}"
    )


if __name__ == "__main__":
    main()
