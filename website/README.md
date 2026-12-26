# Documentation website

The public pages are Markdown files in `pages/`. The full guides open after a free sign-up. GitHub Pages can only serve
public files, so guide text is never part of the site: it is stored in Firestore, which returns it only to a signed-in
reader (`firestore.rules`).

| File | Purpose |
|---|---|
| `pages/*.md` | Public pages |
| `guides.mjs` | The list of guides; titles and summaries are public |
| `members/` | Guide sources on the editor's machine; ignored by git |
| `build.mjs` | Builds the site into `dist/` |
| `publish-guides.mjs` | Uploads guides, or downloads them to edit on another machine |
| `publish-site.sh` | Builds, tests and pushes the site to the `gh-pages` branch |

## Try it locally

```bash
node website/test/fake-firebase.mjs
```

This uses a stand-in for Firebase, so any email and password work. Nothing is sent anywhere.

## First-time setup

1. In the [Firebase console](https://console.firebase.google.com), create a project on the free Spark plan.
2. **Authentication → Sign-in method:** turn on **Email/Password**. Under **Settings → Authorized domains**, add `stitap.github.io`.
3. **Firestore Database:** create the database in production mode. In **Rules**, paste `firestore.rules` and publish.
4. **Project settings → General → Your apps:** add a web app. Copy its `apiKey` and `projectId` into `website/firebase.json`:

   ```json
   { "apiKey": "…", "projectId": "…" }
   ```

   This web key only identifies the project and is visible to every visitor. Access is decided by the rules.
5. **Project settings → Service accounts:** generate a private key. This file is a secret. Keep it outside the repository.

## Publish

```bash
GOOGLE_APPLICATION_CREDENTIALS=~/keys/stitap-docs.json node website/publish-guides.mjs push
website/publish-site.sh
```

The first time, choose the `gh-pages` branch in the repository's **Settings → Pages**. Then add the site to
[Google Search Console](https://search.google.com/search-console) and submit `sitemap.xml`.

## Take the guides out of the public repository

After the first upload, this checks every stored guide, moves the files from `docs/` to `website/members/` and points
links at the website. Without `--apply` it only lists the changes. Older versions stay in the git history.

```bash
node website/move-guides-out.mjs
```

## Edit a guide from another machine

```bash
GOOGLE_APPLICATION_CREDENTIALS=~/keys/stitap-docs.json node website/publish-guides.mjs pull website/members
```

## Test

```bash
node --test website/test/site.test.mjs
```

## Playground

The Playground page opens the small `playground` branch on StackBlitz. After changing `playground/` or the agent, push to
`main`, then run `playground/publish.sh --dry-run` and `playground/publish.sh`.
