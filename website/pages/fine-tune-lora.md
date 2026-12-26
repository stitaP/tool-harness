---
short: Teach a small model from your own documents
title: Fine-tune a small LLM on your own documents, on your own computer
nav: Fine-tuning
description: Turn a manual into a checked training set, train a LoRA adapter on your own CPU, and test it on questions it has never seen. All driven by BuildBanyan.
---
# Fine-tune a small model on your own documents

BuildBanyan can teach a small model the content of a manual. It writes the training questions, trains an adapter, tests the result and repeats until the score reaches your target.

## How the loop works

1. **Write.** Several models write questions and answers from your document. A different model checks each pair against the page it came from.
2. **Train.** BuildBanyan trains a LoRA adapter: a small file next to your model. The model file itself never changes.
3. **Serve.** BuildBanyan [runs the model](run-gguf.html) with the new adapter.
4. **Test.** BuildBanyan asks questions kept out of training, with no source text, and grades the answers.
5. **Repeat.** It writes more examples for the facts the model missed, adjusts the settings and trains again.

```bash
harness -p swarm dataset qa manual.md --out data/ds
harness -p swarm finetune run --data data/ds --doc manual.md --model base.gguf --target=0.8
harness finetune dashboard --run data/ds/finetune
```

`harness` is the command `node agent/bin/harness.mjs`. Run `npm link` once in the `agent` folder to get the short name. The `-p swarm` profile holds the models that write and check the questions; you set it up once.

## Why it works well

- It trains directly on 4-bit and 8-bit GGUF files, on the CPU.
- The model behaves the same in training and in use, so what you test is what you get.
- It can pause and continue from a checkpoint.
- It can keep a new adapter only when that adapter beats the current one on held-out examples.

In one measured run, SmolLM2-360M went from 0% to 87.5% exact tool calls on 20 held-out requests, after 120 training steps (9 minutes on an Apple M4). Results depend on your data; BuildBanyan reports the score of every round.

## Access to the trainer

The trainer's source code is not public. The repository holds an encrypted copy that opens only with an access key. To ask for one, [open an issue](https://github.com/stitaP/buildbanyan/issues). With a key saved in `~/.stitap/keys/trainer.key`:

```bash
./start.sh engine setup --with-trainer
```

Writing datasets and serving adapters work without the key. BuildBanyan also loads LoRA adapters made with other tools, in GGUF format.
