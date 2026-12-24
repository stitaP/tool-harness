---
name: knowledge-dataset-builder
description: Build and self-improve a closed-book fine-tuning dataset from a manual or document so a small LLM (SmolLM2-360M up to a sparse Qwen3-4B MoE, LoRA, CPU) answers RELATED and REWORDED questions from memory, not just repeats training sentences. Use when fine-tuning a model on a document, when held-out questions passed is flat across rounds, or before adding epochs.
version: 1.0.0
---

# Knowledge dataset builder (self-improving)

Goal metric: **held-out questions passed** (closed book, judged by several agents). Accept a round only if it beats the best held-out score so far; otherwise change the DATA, never just the epochs. Also track a reworded-question score (same facts, different wording) because it exposes memorised sentences.

## Why runs stall (measured, Modeler User Guide, 2,778 pairs)
Held-out stayed 14-22% for 3 rounds while trained facts rose to 40%. Every specific term of the held-out answers already occurred in training answers, so the gap is not vocabulary: the model bound facts to the wording it was trained on. Rewording lost a quarter to a third of the score. Long answers (600+ chars), answers with 3+ facts and howto questions scored near 0.

## Algorithm (merged from Claude + swarm agents nemotron, kimi, glm)
1. **Atomic fact index.** Per section an open-book call extracts facts `{id, subject, relation, value, conditions, source quote}`, one predicate each, tables = one fact per row, procedures = one fact per step. Verify the quote and check numbers/units programmatically. Coverage = facts with enough training questions / all facts, per page and type.
2. **Split before generating.** Hold out whole FACT clusters (never single questions), keep every wording of a fact on one side. Keep four tests: trained facts, reworded trained facts, unseen facts, unseen sections.
3. **Angles per fact (6-10):** definition, parameter/value, why, how/step, consequence, troubleshooting, compare/contrast (hard pairs of easily confused entities), yes/no (one true, one false), cloze, short list. Multi-hop only 2 facts and only when each fact is already learned.
4. **Many wordings, one canonical answer.** Each question gets 3-4 genuinely different wordings (structure, vocabulary, formality, "I need to..." phrasing) with the byte-identical short answer. Also rewrite each section 2 ways (meaning-preserving) and write questions from each rewrite; use rewrites as question sources, not as memorised text.
5. **Answer shape.** 80-85% at most 300 chars, the rest at most 600, never longer. Long procedures become single-step pairs plus one synthesis pair. No chain-of-thought, no fact ids in targets, no INSUFFICIENT/refusal rows. A one-clause "because..." on why/procedure answers is optional for the 4B model only.
6. **Verify every pair** with a different agent than the writer, open-book: every claim supported by the source, one intended answer, no invented names/values, no contradiction with other pairs on the same entity. One repair attempt, otherwise drop. Dedupe near-identical questions.
7. **Train**, evaluate closed book, pick the checkpoint by held-out/reworded pass rate (not train loss).
8. **Classify each failure** and repair only the implicated TRAINING facts (cap 3-5 new pairs per fact per round, never add data derived from held-out questions):
   - wording-bound (passes original, fails reworded) -> 3 more wordings
   - never-learned (fails both) -> shorten the answer, split the compound fact, add cloze + yes/no scaffolds
   - angle-gap (passes definition, fails why/how) -> generate that angle only
   - extraction-gap (whole page ~0%) -> re-extract that page, one fact per row/step/condition
9. **Stop** when held-out reaches the target, or two rounds in a row gain under ~3 points, or the dataset passes ~15k rows.

## Model profiles (the designs must differ)
| | sparse Qwen3-4B MoE (LoRA on attention + shared expert) | SmolLM2-360M dense (LoRA all layers) |
|---|---|---|
| rows | 8-12k (freeze size, do not keep growing it) | 3-7k, deduplicated |
| answers | 85% <=300 chars, 15% <=600; optional one-clause reason | >=90% <=200 chars, single fact, ends cleanly |
| angles | 6-8 incl. why, consequence, troubleshooting, compare, 2-fact hop <=10% | definition, parameter, cloze, yes/no, single-step how; leave out compare/hop/synthesis |
| wordings | 3-4 per question | 4-5 per fact, identical answer strings |
| rewrites | question source only | question source only, no explanations anywhere |
| LoRA | rank 64, lr 2e-4 to 4e-4, 1-2 epochs, checkpoint often | rank 64 (try 128), lr 4e-4, 2-4 epochs, stop at 2 if flat |
| watch | step time ~10 s, reworded held-out | repetition loops: check EOS, repetition penalty at eval |
Sweep result (SmolLM2, held-out loss, lower is better): rank 64 + lr 4e-4 = 2.01 < rank 64 + 2e-4 = 2.12 < rank 16 + 4e-4 = 2.14 < rank 16 + 2e-4 = 2.23.

## Tools
`harness dataset qa|update|enrich`, `harness finetune run`, `harness finetune varied-gen|varied-score`, `scripts/score_varied.sh <label> <base.gguf> <runDir> <round> <port>`, `scripts/sweep.sh`. Run one server at a time; the swarm endpoints fail often, so every batch is cached and reruns resume.

## Do not
Raw paragraph Q&A without a fact index; question-level splits; more epochs on unchanged data; answers over 600 chars; tuning against held-out questions; the same agent writing and verifying; adding data for facts the model already passes.

## Lessons log (append one line after every round: date, model, change, held-out before -> after, reworded before -> after, verdict)
- 2026-12-13 Modeler guide, sparse Qwen3-4B: 3 rounds same 2,778 pairs, 3->5 epochs: held-out 22.5 -> 21.2%, reworded 11.9 -> 15.7%, trained facts 23 -> 40%. Verdict: more epochs memorise, do not generalise. Next: 8-12k rows with 3-4 wordings per fact.
- 2026-12-13 Modeler guide, SmolLM2-360M: 3 rounds: held-out 15.0 -> 13.8 -> 16.2%, loops 4/3/2. Verdict: capacity-bound with long answers; shorten targets, rank 64.

## Evaluating a "memory model + registry + generator" setup (configuration parameters)
Setups compared on the SAME held-out test (never trained): (A) RAG only: BM25 + embeddings over the registry -> Qwen; (B) fine-tuned Qwen alone; (C) small model names parameters -> registry rows -> Qwen; (D) union of A's and C's retrieved rows -> Qwen.
Test sets: held-out angles of trained parameters; reworded questions; SYMPTOM questions that share no word with the parameter name (the gap RAG misses); scenario questions with related + unrelated parameters and one wrong value; trap questions about parameters that do not exist (correct answer = not in the guide).
Metrics, reported per setup and per question type, with the number of questions: (1) retriever recall@5/@10 of the gold parameters and hallucinated-name rate (names not in the registry); (2) value accuracy by exact match against the registry (default, allowed values, restart flag); (3) scenario: culprit parameter named + fix correct (programmatic check on the culprit name, judge on the explanation); (4) answer pass rate by swarm judges against registry-derived references; (5) trap-question refusal rate; (6) latency per answer on the CPU target. A setup only "wins" if it beats A on the symptom and scenario sets without losing exactness on values.
