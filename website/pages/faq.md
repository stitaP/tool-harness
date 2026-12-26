---
short: Short answers to common questions
title: BuildBanyan questions and answers
nav: FAQ
description: What is BuildBanyan? Can small local LLMs use tools? Is it free? Short answers about BuildBanyan.
faq: true
---
# Questions and answers

## What is BuildBanyan?

BuildBanyan is the software around a language model that lets it act. It gives the model tools such as a terminal, files and a browser, runs the calls it makes, checks the results and keeps it working until the task is done.

## Can small local models really use tools?

Yes, with help. BuildBanyan offers a small model only the tools it needs, repairs common mistakes in tool calls, and checks the work itself instead of trusting the model's word. It works with models from about 4B parameters up.

## Does it work offline?

Yes, with a GGUF file on your machine. Web search, cloud models and downloads need a connection.

## Which models can I use?

GGUF files from the Llama, Qwen, Gemma, Phi, Granite, Mistral and SmolLM families, which BuildBanyan [runs by itself](run-gguf.html). It also connects to any server that speaks the OpenAI API, such as Ollama, LM Studio or vLLM, and to Anthropic's API.

## Do I need llama.cpp or another model program?

No. BuildBanyan loads and runs the model file itself. If you already use llama.cpp and want to keep it, [a guide shows how](guides/#llama-cpp).

## Is it free?

It is free for personal, research, education and other noncommercial use under the PolyForm Noncommercial license. Commercial use needs a separate license.

## Is it safe to let an agent run commands?

The agent asks before dangerous commands and keeps checkpoints you can roll back. For unattended work, use the Docker or macOS sandbox and set approvals to `deny`.

## Why do the full guides need a sign-up?

It tells us who uses BuildBanyan. An email address and a password are enough. Installing it, running a model and everything in the public pages need no account.

## Where are my chats and keys kept?

On your computer, in `~/.stitap`. Keys go in the `.env` file there and are never part of a project.
