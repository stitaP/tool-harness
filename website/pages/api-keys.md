---
short: Connect a free or paid AI service to your agents
title: Set up your own AI key, free or paid
nav: API keys
description: Connect BuildBanyan to an online AI model with your own key. Seven services with a free plan, how to get a key, and how to check that it works.
try: playground
---
# Connect an AI service

Your agents need an AI model to think with. You can [run one on your own computer](run-gguf.html), or use an online service with a key. A key works like a password for that service.

BuildBanyan comes with no keys. Each person uses their own.

## 1. Choose a service

These have a free plan. We read each service's own page on 26 December 2026. Limits can change.

| Service | What is free | Good to know |
|---|---|---|
| [OpenRouter](https://openrouter.ai/settings/keys) | 50 requests a day, on models that end in `:free` | One key for many models |
| [Google Gemini](https://aistudio.google.com/apikey) | Flash and Helium models | Google may read and use what you send on the free plan |
| [NVIDIA](https://build.nvidia.com/settings/api-keys) | Trying things out, with a developer account | Large models. Not for a finished product |
| [Z.ai](https://z.ai/manage-apikey/apikey-list) | GLM-4.7-Flash and GLM-4.5-Flash | Its other models are paid |
| [Groq](https://console.groq.com/keys) | 100 requests a day for each model | Short chats only: 8,000 tokens a minute |
| [Cohere](https://dashboard.cohere.com/api-keys) | 1,000 requests a month | A trial key |
| [Cloudflare Workers AI](https://dash.cloudflare.com/?to=/:account/ai/workers-ai) | 10,000 Neurons a day, Cloudflare's own unit | Also needs your account ID |

An agent sends a request for every step it takes, so a daily limit goes quickly when several agents work.

Paid services work too: OpenAI, DeepSeek, Mistral, Together AI, Fireworks AI, Hugging Face, SambaNova, Ollama Cloud and Cerebras, which starts with a 30-day trial.

## 2. Add your key

[Install BuildBanyan](install.html) and start it. Then:

1. Choose **API Console** in the side panel.
2. Choose your service. The link there opens the page where you create a key.
3. Paste the key. Keep the suggested model or choose another one.
4. Choose what it is for: the chat, or a new agent in the swarm.
5. Choose **Check and save**.

BuildBanyan sends one short question to the service. The key is saved only if the service accepts it.

To build a team, repeat this with a different agent name each time. When the team is ready, [give it a project](ai-agent-swarm.html).

## A service that is not in the list

Any service that accepts OpenAI-style requests works. Open **Advanced** at the bottom of the API Console, paste the code sample from its website and choose **Parse Snippet**. Put your key in **Override Key** and choose **Run Code Sample**. Choose **Save Swarm Agent** to keep it.

**Advanced** also shows ready code for the service and model you chose, in cURL, Python and JavaScript, to use in your own programs.

## Where your key is kept

Your key is saved in a file named `.env` in your own profile folder, which only your user account can read. It is never put in your projects or in the settings file. BuildBanyan sends it only to the service it belongs to.

Anyone who can open your running copy of BuildBanyan uses your keys. Give each person their own copy or profile, with their own keys.

With an online model, the text and code your agents work on go to that service.

To remove a key, choose the service and then **Remove my key**. If a key was seen by someone else, delete it on the service's website too.

## If it does not work

| Message | What to do |
|---|---|
| Did not accept this key | Copy the whole key again |
| Asks for credits or a payment method | Choose a free model or another service |
| Has no model called… | Choose another model from the list |
| You have reached the limit | Wait, or use another service |

## In the playground

The [playground](playground.html) needs no key: its practice agents give prepared answers. With your own key, OpenRouter, Google Gemini, Groq and Cohere also work there. NVIDIA, Z.ai and Cloudflare do not accept requests from inside a browser, so use those on your own computer.
