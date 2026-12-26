---
short: Run the real app and its swarm in your browser
title: Try a swarm of AI agents in your browser
nav: Playground
description: Open the real BuildBanyan app in your browser, start a swarm of agents and watch them build a small project. Nothing to install and no key needed.
launch: playground
---
# Try a swarm in your browser

This opens BuildBanyan itself, with two sample boards ready to build. There is nothing to install, and you need no account and no key.

## What you do there

1. Choose **Open BuildBanyan in its own window** at the top of the app, so it gets the whole screen.
2. Choose **Start Swarm**. The Manager hands out the cards, three agents build a tip calculator, and the tree grows with each finished card.
3. Pick **Habit tracker** in the Board list and start it too.
4. Choose **BuildBanyan Chat** to look around the rest of the app.

A run takes about half a minute.

## Practice agents or real AI models

| | Practice agents | Real AI models |
|---|---|---|
| Key | None | Your own, from a model service |
| Who writes the code | Nobody: the answers are prepared | The models |
| The app, the Manager and the tests | Real | Real |
| Cost | Free | Whatever your service charges |

One practice agent makes a mistake on purpose. A test catches it and the agent has to fix it before the card counts as done.

For real models, add your own key in the app under **API Console**. OpenRouter, Google Gemini, Groq and Cohere have a free plan and work here. NVIDIA keys work only in BuildBanyan on your computer: see [how to set up your keys](api-keys.html).

## Is my key safe?

The app keeps your key inside your own browser tab and sends it only to the service you choose. Use a key with a spending limit, and delete it when you are done.

## If it does not open

The playground opens on [StackBlitz](https://stackblitz.com), a separate service that runs the project inside your browser tab. Use a current version of Chrome or Edge on a computer. Some other browsers block the preview.

You can also run it on your own computer, once you have [installed BuildBanyan](install.html):

```bash
node playground/server.mjs
```

## After the playground

The sample boards are small on purpose. On your own computer, a swarm works on your real project, keeps each agent in its own copy of the code, and can use model files that never leave your machine. Read [how the swarm works](ai-agent-swarm.html) next.
