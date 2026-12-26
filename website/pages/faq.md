---
title: Tool harness questions and answers
nav: FAQ
description: What is a tool harness? Can small local LLMs use tools? Is it free? Short answers about the stitaP Tool Harness.
faq: true
---
# Questions and answers

## What is a tool harness?

A tool harness is the software around a language model that lets it act. It gives the model tools such as a terminal, files and a browser, runs the calls it makes, checks the results and keeps it working until the task is done.

## Can small local models really use tools?

Yes, with help. The harness offers a small model only the tools it needs, repairs common mistakes in tool calls, and checks the work itself instead of trusting the model's word. It works with models from about 4B parameters up.

## Does it work offline?

Yes, with a GGUF file on your machine. Web search, cloud models and downloads need a connection.

## Which models can I use?

Any GGUF file that llama.cpp or the Rust engine supports, and any server that speaks the OpenAI API: Ollama, LM Studio, vLLM and others. Anthropic's API works too.

## Is it free?

It is free for personal, research, education and other noncommercial use under the PolyForm Noncommercial license. Commercial use needs a separate license.

## Is it safe to let an agent run commands?

The agent asks before dangerous commands and keeps checkpoints you can roll back. For unattended work, use the Docker or macOS sandbox and set approvals to `deny`.

## Why do the full guides need a sign-up?

It tells us who uses the harness. An email address and a password are enough. Installing it, running a model and everything in the public pages need no account.

## Where are my chats and keys kept?

On your computer, in `~/.stitap`. Keys go in the `.env` file there and are never part of a project.
