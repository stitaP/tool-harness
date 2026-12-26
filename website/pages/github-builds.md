---
short: Write an issue, get a pull request, with your computer off
title: Build projects on GitHub with BuildBanyan
nav: Build on GitHub
description: Write an issue, add a label, and get a pull request. BuildBanyan does the work on GitHub's own machines, so your computer and phone can stay off.
---

# Build on GitHub

You write an issue. BuildBanyan builds it on GitHub's machines and opens a pull request. Your computer can be off. All you need is a browser, on any device.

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
```

3. Create the label that starts a build:

```
gh label create buildbanyan
```

4. Commit the new file `.github/workflows/buildbanyan.yml` and push it to your main branch.
5. On GitHub, open your project's **Settings**, then **Actions**, then **General**. Tick **Allow GitHub Actions to create and approve pull requests**.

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

GitHub gives public projects free build time. Private projects have a monthly allowance. Your AI service may charge for the model.
