---
short: Pick a team of agents and run it in your browser
title: Try a swarm of AI agents in your browser
nav: Playground
description: Choose a team of AI agents, run it on a small project and watch the board, all in your browser. Nothing to install and no key needed.
launch: playground
---
# Try a swarm in your browser

Choose your agents, press Run and watch them share out the work. There is nothing to install, and you need no account and no key.

## What you do there

1. Choose what to build: a tip calculator or a habit tracker.
2. Set up the team: up to six agents, what each one is good at, and how many cards it may take at once.
3. Press **Run the swarm**. Cards move across the board, and the tree grows with each one that passes its test.
4. Use the finished page, and open the files the agents wrote.

A run with practice agents takes about half a minute.

## Practice agents or real AI models

| | Practice agents | Real AI models |
|---|---|---|
| Key | None | Your own, from a model service |
| Who writes the code | Nobody: the answers are prepared | The models |
| The board, the manager and the tests | Real | Real |
| Cost | Free | Whatever your service charges |

One practice agent makes a mistake on purpose, so you can watch a test catch it and send the agent back to fix it.

For real models you can use OpenRouter, Google Gemini, Groq, Mistral, OpenAI, Together AI, Cerebras or DeepSeek.

## Is my key safe?

The key stays in the playground's memory and is sent only to the service you choose. It is not written to a file, and the commands that agents run cannot see it. Use a key with a spending limit, and delete it when you are done.

## If it does not open

The playground opens on [StackBlitz](https://stackblitz.com), a separate service that runs the project inside your browser tab. Use a current version of Chrome or Edge on a computer. Some other browsers block the preview.

You can also run it on your own computer, once you have [installed BuildBanyan](install.html):

```bash
node playground/server.mjs
```

## After the playground

The playground is small on purpose. On your own computer, a swarm works on your real project, keeps each agent in its own copy of the code, and can use model files that never leave your machine. Read [how the swarm works](ai-agent-swarm.html) next.
