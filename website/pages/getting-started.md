---
short: Your first chat, a good prompt, more agents, and where your files go
title: Getting started with BuildBanyan
nav: Getting started
description: Start a session, write a prompt that works, add an agent, open BuildBanyan on your phone, and find finished files and past chats. With the exact folders.
try: playground
---
# Getting started

This guide takes you from an open window to a finished piece of work. It assumes BuildBanyan is [installed](install.html) and has a model: a [model file](run-gguf.html) or an [online service with your key](api-keys.html).

A few words you will meet:

| Word | What it means |
|---|---|
| Session | One chat, with its own history and its own folder. The app calls it a chat |
| Prompt | What you type to say what you want |
| Working folder | The folder on your computer where a chat reads and saves files |
| Agent | A helper with its own instructions and, if you like, its own AI model |
| Board | A project split into cards that several agents work on |

## 1. Start a session

1. Open a terminal in the `buildbanyan` folder and run the command below. On Windows, run `.\start.ps1`.
2. Your browser opens at `http://127.0.0.1:7420`. Keep the terminal open while you work.
3. Click **＋ New chat**.
4. Click the **📁** button at the top. Choose your project's folder, then click **Use this folder**.

```bash
./start.sh
```

Choose the folder before your first message. If you skip this step, files land in the folder shown under **＋ New chat**.

Start a new chat for each new piece of work. To carry on with an old one, click it in the list on the left.

## 2. Write a prompt that works

Type in the box at the bottom and press Enter. Shift+Enter starts a new line.

A good prompt says three things: what you want, what to work from, and how you will know it is finished.

| Instead of | Write |
|---|---|
| Make a website | Create a one-page website for a cookie shop with a menu, prices and opening hours. Save it as `index.html`. It must read well on a phone |
| Fix the bug | The total on the bill page is wrong when there is a discount. Find out why, fix it, and add a test that proves it |
| Look at my data | Read `sales.csv`. Show which three products sold most each month, and save the answer as an Excel file |

These help too:

| To do this | Type or click |
|---|---|
| Point at a file | `@file:notes.md` inside your message |
| Attach a picture | **＋** beside the message box |
| Keep it working until the job is done | `/goal all the tests pass` |
| Stop it | **Stop**, or `/stop` |
| Take back your last message | `/undo` |
| See every command | `/help` |

### When it asks for permission

Before a risky step, such as deleting a folder, the agent stops and shows you the exact command. **Allow once** covers this one time. **Deny** stops it.

![The app asks before it deletes a folder, with buttons to allow it once, for the session, always, or to deny it](assets/shots/start-ask.webp)

## 3. Add an agent

One agent is enough to begin. Add more when you want a specialist, such as a reviewer, or several agents working on one project.

1. Click the gear at the top left, then open the **Agents** tab.
2. Click **＋ New agent**.
3. Give it a name, such as `reviewer`, and a short description.
4. In **Instructions**, write how it should work. For example: "Check the finished work and list every problem you find. Do not change any files."
5. Leave the model fields empty to use your usual model, or fill them in to give it another.
6. Click **Save agent**.

![The form for a new agent, with its name, description and instructions filled in](assets/shots/start-agent.webp)

To use it, choose its name in the list beside **＋ New chat**, then start the chat. In a chat that is already open, type `/agent reviewer`.

To add an agent that runs on an online service, open **API Console** instead. Choose a service, pick **A new agent in the swarm**, and paste your key. [See the steps](api-keys.html).

## 4. Give a bigger project to several agents

For a whole app, write down what it should do in a file such as `spec.md`. BuildBanyan turns it into a board of cards.

1. Click **Kanban** on the left, then **Open full board**.
2. Open the board menu and choose **New board from a design document**. Pick your file and a project folder.
3. Read the cards. Nothing starts until you approve them.
4. Click **Approve all and run**.
5. Watch the work at `http://127.0.0.1:7420/swarm`.

A card is done only when its test passes. [How the agents work together](ai-agent-swarm.html).

### Talk about one story

A story is one card on the board. To change it, talk about it:

1. Open the card and click **💬 Talk about this story**. In a chat, you can type `/story US0016` instead, with the key from your card.
2. The agent says what the story will give a user, and what is unclear.
3. Answer its questions by clicking a choice, or type your own answer.
4. The agent changes the card only after you agree. It does not start building.

Replies in any chat can end with buttons for what to do next. Click one, or type something else.

## 5. Find finished work

Finished files are ordinary files on your computer. They stay there when you close BuildBanyan.

| What you are looking for | Where it is |
|---|---|
| Files from a chat | In that chat's working folder. Click **📄** at the top to list them |
| One file the agent mentions | Click its name in the reply, or **View** beside the step that wrote it |
| An app built on a board | In the project folder you chose for that board. It is shown under the board's name on the **Boards** page |

When a file is open, **Copy path** gives you its full address and **Download** saves a copy.

## 6. Find past questions and answers

Every chat is kept, with your prompts and the replies.

- **Look for a word:** type it in **Search chats** on the left.
- **Ask the agent:** "What did we decide about delivery charges last week?" It can search your earlier chats, from every project.
- **Save a chat as a file:** type `/export`. The reply shows where the file is.
- **Tidy up:** **Archive** hides a chat. **Show archived chats** brings it back into view. Deleting a chat is permanent.

### Where BuildBanyan keeps them

| What | macOS and Linux | Windows |
|---|---|---|
| Chats and their history | `~/.stitap/state.db` | `%USERPROFILE%\.stitap\state.db` |
| Exported chats | `~/.stitap/files/exports/` | `%USERPROFILE%\.stitap\files\exports\` |
| Settings and agents | `~/.stitap/config.yaml` | `%USERPROFILE%\.stitap\config.yaml` |
| Your keys | `~/.stitap/.env` | `%USERPROFILE%\.stitap\.env` |
| Logs | `~/.stitap/logs/` | `%USERPROFILE%\.stitap\logs\` |

`~` means your home folder. The `.stitap` folder is hidden: on a Mac, press Cmd+Shift+. in Finder to see it. Never share the `.env` file.

## 7. Keep companies apart

Projects in the same profile share what they learn: past chats, notes and finished code. For a different company, start a separate profile. It has its own chats, agents and keys.

```bash
./start.sh -p second-company
```

Its files are in `~/.stitap/profiles/second-company/`.

## 8. Use it on your phone

The app fits a phone screen. BuildBanyan keeps running on your computer, and the phone is a window onto it.

Anyone who can open the app can run commands on your computer, so never put it on the open internet. Use a private network. Tailscale is one, with a free plan for personal use:

1. Install [Tailscale](https://tailscale.com/download) on the computer and the phone, and sign in to the same account on both.
2. Start BuildBanyan, then run the command below on the computer.
3. Open the address it prints on your phone.
4. In the phone's browser menu, choose **Add to Home Screen**.

```bash
tailscale serve 7420
```

Press Ctrl-C to stop sharing. Use `serve`, not `funnel`: `funnel` opens it to everyone.

## 9. Build without your computer

BuildBanyan can also work on GitHub's machines. You write an issue, add a label and get a pull request. [Set up GitHub builds](github-builds.html).

## If something goes wrong

| What you see | What to do |
|---|---|
| The page does not open | Check that the terminal is still running `./start.sh` |
| No answer from the model | Open **API Console** and check your key, or run `./start.sh check` |
| You cannot find a file | Click **📁** to see which folder this chat uses |
| It went the wrong way | Type `/undo`, then say what was missing |

More answers are in the [common questions](faq.html).
