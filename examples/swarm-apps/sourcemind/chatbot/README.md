# Config parameter chatbot platform

`node chatbot/server.mjs` then open http://127.0.0.1:4710 (settings in `config.json`; keys are read from the profile `.env` into memory only).

Routes (the dropdown in the page, or `mode` in `POST /api/chat {"question","mode"}`):

1. `direct`: question -> fine-tuned SmolLM2-360M only.
2. `validated`: SmolLM2 drafts an answer; the validator compares it with the registry (840 parameters from the Administrators Guide): parameter names exist, default / restart / allowed values / category match, the fact the question asks for is present, no repetition loop. Pass -> the draft is returned. Fail -> SmolLM2's memo names + keyword search + names in the question give registry rows, and the bigger model (sparse Qwen3-4B) rewrites the answer from those rows. Invented names never reach the big model.
3. `review`: route 2, then a swarm reviewer finds grammar and technical mistakes, writes the fixed answer plus 3 variations of the SAME answer, a different reviewer verifies every candidate, and the registry checker runs on each. Verified ones are written to `data/training/admin_guide/config_qa_next/sft_train_next.jsonl` (and wrong-name cases to `sft_train_retriever_next.jsonl`); anything not verified stays in `review_queue.jsonl` as `needs-human`.
- `auto` (default): one parameter named + a simple fact -> route 1 and the registry check; otherwise route 2.

Next training round: `cat data/training/admin_guide/config_qa/sft_train.jsonl data/training/admin_guide/config_qa_next/sft_train_next.jsonl > <new train file>` (keep `sft_valid.jsonl` unchanged so the held-out score stays comparable).

Tests: `node --test chatbot/test/chatbot.test.mjs`
