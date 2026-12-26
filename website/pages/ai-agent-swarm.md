---
short: Several AI models build one project
title: Multi-agent AI swarm that builds software from a design document
nav: Agent swarm
description: Run several AI models as one team. A manager assigns each card to the best model, each works in its own git worktree, and a card is done only when its tests pass.
---
# Several AI models, one project

Give BuildBanyan a design document. It plans the work as cards on a board, you approve the plan, and a team of models builds it. Each card goes to the model with the best record for that kind of work.

```bash
harness -p swarm kanban design spec.md --project ~/work/my-app
harness -p swarm kanban approve "<board name>"
harness -p swarm kanban swarm
harness -p swarm serve          # then open http://127.0.0.1:7420/swarm to watch
```

## What keeps the work honest

- **A card is done only when its own test passes** and the tests of every finished card still pass.
- **Empty tests are refused.** A test that only checks that a file exists does not count.
- **Every card works in its own git worktree**, so two models never overwrite each other.
- **Finished modules are reused.** The next card sees what already exists before it writes anything new.
- **A model that keeps failing is benched**, and its cards move to others.

## What it has built

- Two complete web applications, finished on their boards: one of 153 tickets and one of 80.
- A cookie company's system: an owner console, team apps, a customer shop, payments and delivery routes. The code is in [examples](https://github.com/stitaP/buildbanyan/tree/main/examples/oat-and-ember-bakes), with fictional names and details.

These builds still needed a person at times, for example to correct a card that could not be completed as written.

## Reuse saves real work

We gave a local 30B model the same four tasks with and without short how-to pages about existing modules. With them it made **28% fewer model calls** and read **30% fewer prompt tokens**. This was one run of each, so treat it as a signal. The numbers are in [bench/models](https://github.com/stitaP/buildbanyan/tree/main/bench/models).

You can use local models, cloud APIs or both. Each agent has its own key, stored outside the repository. Here is [how to set up NVIDIA and OpenRouter keys](api-keys.html).
