# Datasets and fine-tuning from a manual

Everything here is driven by `harness`; the swarm agents write and check the data, your own trainer (`rust_trainer`) and server (`rie-server`) do the training and serving.

## 1. Build a dataset

```bash
harness -p swarm dataset qa "Modeler User Guide.md" --out data/ds --from=5 --passes=3 --guide="Modeler User Guide" \
        --vocab --grounded=0.5
```

| option | what it adds |
|---|---|
| `--passes=N` | N differently styled question sets per section (coverage, depth/wording, how real users type) |
| `--vocab` | a pass on the product's own terms: what each menu, option, parameter, file and feature is and does |
| `--grounded=R` | share R of the pairs also get a **passage-grounded** copy (see below) |
| `--abstain=0.12` | share of grounded rows that teach "the excerpts do not cover this" |
| `--ground-chars=900` | size of the gold excerpt, so a row fits the trainer's context |
| `--lessons <lessons.json>` | what an earlier fine-tuning run learned (paraphrases per fact, answer length ...) is added to the writing prompt |

Every pair is written by one agent and fact-checked against the page text by a different one. Output: `sft_train.jsonl`, `sft_valid.jsonl`
(held-out paraphrases), `sft_valid_grounded.jsonl`, `qa_verified.jsonl`, `report.md`, plus `manifest.json` and `units.jsonl`
(the sections and their hashes, needed for updates). Model output is cached by section **content hash**: a changed section is never served from stale cache.

### The three things the model learns

1. **Domain vocabulary**: `--vocab` rows ("What is the Preserve Joins check box?").
2. **Answer style**: every row is the fact-checked, complete, well-organised answer, and the held-out set measures it.
3. **Reading a supplied passage**: a grounded row has the system prompt `GROUNDED_SYSTEM`, a user turn `Guide excerpts: [1] ... [2] ... Question: ...`
   and the answer written from the gold excerpt. A hard distractor (the most similar other section) sits next to it and the order is shuffled. Abstain rows hold only distractors, checked not to contain the answer,
   and the reply says the excerpts do not cover it. Rows longer than the trainer context are skipped.

A model with this skill answers from whatever text the application puts in the prompt, so a changed manual needs a new index, not new training.
The application must use the same prompt shape: see `agent/src/dataset/grounded.ts` (`GROUNDED_SYSTEM`, `formatExcerpts`).

## 2. When the manual changes

```bash
harness dataset snapshot "old manual.md" --out data/ds --from=5          # once, for a dataset made before updates existed
harness -p swarm dataset update "new manual.md" --base data/ds --out data/ds-v2 --from=5 --grounded=0.5 --vocab [--dry-run]
```

Sections are matched by text, not page number (inserted pages do not look like changes):

| section | what happens |
|---|---|
| unchanged | its fact-checked pairs are copied over |
| revised | its old pairs are re-checked against the new text: still true → kept, changed fact → answer rewritten, no longer true → dropped; new pairs are written for new content |
| new | written and checked like a first run |
| removed | its pairs are dropped |

Held-out questions stay held-out, so scores before and after are comparable. `changes.md` lists every rewritten answer (showing the part that differs) and every dropped pair.
`changed_units.json` makes the fine-tuning loop score the changed sections separately.

Then retrain on the whole updated dataset (an adapter cannot forget one fact, and training on the changes alone leaves the old answers in place):

```bash
harness -p swarm finetune run --data data/ds-v2 --doc "new manual.md" --model <base.gguf> --from-lessons <previous run>/lessons.json
```

## 3. The fine-tuning loop

`finetune run` trains a round, serves the adapter on its own port, asks the held-out and training questions with **no source text**, has the swarm grade the answers,
analyses why items passed or failed, writes `LESSONS.md`, adds fact-checked pairs for the failed facts, adjusts epochs/rank/learning rate, and repeats until the target is reached.
When the data has grounded rows it also asks the held-out facts **with the excerpt** and reports that as the reading score. `--target-on closed|open|both` chooses what the target applies to (default `both` with grounded data).
`harness finetune dashboard --run <dir>` shows it live.
