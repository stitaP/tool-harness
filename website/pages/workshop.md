---
short: A browser you share with the agent, and dashboards, videos and games made for you
title: Make documents, dashboards, videos and games with BuildBanyan
nav: Workshop
description: Watch and use the agent's browser, and ask for documents, interactive dashboards, videos and games. Each one is checked in a real browser before you see it.
---

# The Workshop

Ask for something in a chat, as you would ask a person. The agent makes it, opens it in a real browser, fixes what is wrong and shows it to you. What it makes is saved on your computer.

Open **Workshop** in the app to find it all again.

## Documents and pages

```
Write a two page guide for new staff from notes.md, and make it look good
```

You get one page that works anywhere. Send it to someone as a single file.

## Dashboards

```
Make a dashboard from sales.csv. I want to filter by region and see each month
```

- Choose a region or a time, and every number and chart follows.
- Press **Refresh** and it reads your file again.
- Point at a chart to see its values, or open it as a table.

It reads CSV and JSON files, up to 50,000 rows.

## Videos

```
Make a one minute video about our tea shop. Read it aloud
```

The agent writes the scenes first: titles, short lists, numbers, charts and your own pictures. It is told when a scene has too many words to read. Press **Make a video file** to save it.

An MP4 file needs [ffmpeg](https://ffmpeg.org). Without it you get a WebM file with no sound. The voice comes from your computer: macOS has one, and on Linux you install `espeak-ng`.

## Games

```
Make a game where a monkey jumps over cactus plants and collects mangoes
```

There are four starting points: jumping, shooting, catching and matching pairs. The agent can also write its own. Games have sound and a score, and work with keys or touch. Before you see one, it is played for a few seconds to catch errors and a stuck screen.

## The browser

When the agent opens a web page, you can watch it under **Browser**. It is one page, shared by both of you. Click and type in it yourself, for example to sign in to a site, then let the agent carry on.

> The agent can use any site you sign in to there. Sign out when you finish.

## Change it, or go back

Say what to change in the chat, or choose an earlier version under **Creations**. Nothing is lost when you go back.

| What you see | What to do |
|---|---|
| "No browser is set up" | Install Google Chrome, or run `./start.sh browser setup` |
| The agent does not offer to make one | Say "use the studio tool". A small model has fewer tools at hand and looks for it when asked |
| A dashboard shows old numbers | Check that your file is in the same place, then press **Refresh** |
