---
short: Open a cloud session on your repository, or write an issue and get a pull request
title: Work from a GitHub repository in the cloud with BuildBanyan
nav: Work on GitHub
description: Open a cloud session on your GitHub repository and chat with the agents in a browser, or write an issue and get a pull request. GitHub's machines do the work.
---

# Build on GitHub

BuildBanyan can work on GitHub's machines while your computer is off. There are two ways, and one setup covers both:

- **A cloud session.** The whole app opens in your browser, on your repository. You chat, watch and steer.
- **A build from an issue.** You write what you want, go away, and come back to a pull request.

## What you need

- A project on GitHub that you can change.
- A key from an online AI service. [Get a free one](api-keys.html). A model on your own computer will not work here, because GitHub cannot reach it.
- BuildBanyan and the [GitHub command line tool](https://cli.github.com) on a computer, for the setup only.

## Set it up once

1. In BuildBanyan's folder, name your project's folder, the AI service and the model:

```
./start.sh github setup --cwd ~/my-shop --base-url https://openrouter.ai/api/v1 -m your-model-name
```

2. In your project's folder, store your key with GitHub. Paste it when asked. It never goes into your code.

```
gh secret set BUILDBANYAN_KEY
gh secret set BUILDBANYAN_KEY --app codespaces
```

The first is for builds from issues, the second for cloud sessions.

3. Create the label that starts a build:

```
gh label create buildbanyan
```

4. Commit the two new files, `.github/workflows/buildbanyan.yml` and `.devcontainer/devcontainer.json`, and push them to your main branch. If GitHub refuses the workflow file, run `gh auth refresh -s workflow` and push again.
5. On GitHub, open your project's **Settings**, then **Actions**, then **General**. Tick **Allow GitHub Actions to create and approve pull requests**.

## Open a cloud session

1. Go to `https://codespaces.new/` followed by your repository, such as `https://codespaces.new/me/my-shop`. Choose **Create codespace**.
2. Wait while GitHub prepares the machine. The first time takes a few minutes.
3. BuildBanyan opens in a new tab. If it does not, open the **Ports** tab and choose **BuildBanyan**.
4. Chat as you do at home. The agents work on your repository's files.
5. When you like the result, ask the agent to commit it to a new branch and push it.

Only you can open the app, because GitHub asks for your sign-in. Keep the port private: anyone who opens it can use your agents and your key.

Stop the codespace on GitHub when you finish. It also stops by itself when you leave it.

## Start and follow work from the app

Open **Workshop** in BuildBanyan and choose **Cloud**. Write the repository's name. From there you can open a cloud session, start a build, see which ones are working or ready, and ask for changes. It uses your own GitHub sign-in on that computer.

## Ask for a build

1. Open a new issue. Say what you want, as you would in a [good prompt](getting-started.html).
2. Add the **buildbanyan** label.
3. Wait for the comment on your issue. It links to a draft pull request.
4. Read the change. Merge it if you like it.

To ask for more, comment on the issue or on the pull request:

```
/build make the heading bigger and add opening hours
```

The same pull request is updated.

## What keeps it safe

| Risk | What happens |
|---|---|
| A stranger opens an issue on your public project | Nothing. Only people who can change the project can start a build, and a stranger's words are not passed to the agent |
| The agent makes a mistake | The work arrives as a draft. Nothing is merged until you do it |
| The agent runs a risky command | It is refused, because nobody is there to approve it |
| The agent changes the build setup itself | Changes under `.github` are thrown away |

The agent can read your project but cannot write to it. A second, separate step that never runs the agent opens the pull request.

> The agent runs commands on the same machine that holds your AI key during the build. Use a key made only for this, with a spending limit.

## If something goes wrong

| What you see | What to do |
|---|---|
| Nothing starts | Check that the workflow file is on the main branch and the label is spelled `buildbanyan` |
| "No key yet" | Run `gh secret set BUILDBANYAN_KEY` in the project's folder |
| The branch is there but no pull request | Do step 5 of the setup |
| It ran out of time | Ask for a smaller piece. A build stops after 50 minutes |

GitHub gives public projects free build time. Private projects and cloud sessions have a monthly allowance. Your AI service may charge for the model.
