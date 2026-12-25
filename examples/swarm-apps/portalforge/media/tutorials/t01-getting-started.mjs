// Tutorial 1: Getting started with PortalForge
// Shows what PortalForge is for, signing in, and a tour of the main screen.
//
// The tour clicks the real tool cards on the home screen and returns to the
// home screen through the PortalForge brand link in the suite menu, so every
// click happens on a page that really exists.

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

// The recorder navigates to the tutorial URL before it calls setup(), so the
// demo server has to be up before the recording starts.
await startDemoServer();

const HOME = `${BASE}/`;

export default {
  id: "t01-getting-started",
  url: HOME,
  phone: false,
  setup: async (page) => {
    // Starts the demo server, signs in through the app's own login API and
    // reloads so the page shows the signed-in state.
    await demoSignIn(page, "owner");
  },
  steps: [
    {
      say: "In this video you will learn what PortalForge is for, how to sign in, and a tour of the main screen.",
      cap: "Getting started with PortalForge",
      do: (h) => h.title(titleCard(1, "Getting started", "What PortalForge is for, signing in, and a tour of the main screen", ["Sign in", "The main screen", "The four tools"], "PortalForge", 6)),
    },
    {
      say: "PortalForge is one workspace for four documentation tools: API references, video tutorials, screenshots and AI drafts.",
      cap: "One workspace, four tools",
      do: (h) => h.title(null),
    },
    {
      say: "You are signed in as the demo owner, so the Settings link appears in the top menu.",
      cap: "Signed in: <b>Settings</b> in the menu",
      do: (h) => h.point(".settings-link"),
    },
    {
      say: "This is the main screen. It shows the four tools you can work with.",
      cap: "The main screen",
      do: (h) => h.point(".tool-grid"),
    },
    {
      say: "Click Portal to open the API documentation tool.",
      cap: "Click <b>Portal</b>",
      do: (h) => h.click('.tool-card:has(h2:text-is("Portal"))'),
    },
    {
      say: "This is Portal, where you publish and document your APIs.",
      cap: "Portal: API documentation",
      do: (h) => h.wait(1200),
    },
    {
      say: "Click the PortalForge name in the menu to come back to the main screen.",
      cap: "Back to the main screen",
      do: (h) => h.click(".suite-brand"),
    },
    {
      say: "Click Vid to open the video tutorial tool.",
      cap: "Click <b>Vid</b>",
      do: (h) => h.click('.tool-card:has(h2:text-is("Vid"))'),
    },
    {
      say: "This is Vid, where you record screens and edit video tutorials.",
      cap: "Vid: video tutorials",
      do: (h) => h.wait(1200),
    },
    {
      say: "Back to the main screen, and then click Img.",
      cap: "Click <b>Img</b>",
      do: async (h) => {
        await h.click(".suite-brand");
        await h.click('.tool-card:has(h2:text-is("Img"))');
      },
    },
    {
      say: "This is Img, where you capture and annotate screenshots for your guides.",
      cap: "Img: screenshots",
      do: (h) => h.wait(1200),
    },
    {
      say: "Back to the main screen, and then click AI.",
      cap: "Click <b>AI</b>",
      do: async (h) => {
        await h.click(".suite-brand");
        await h.click('.tool-card:has(h2:text-is("AI"))');
      },
    },
    {
      say: "This is AI, where you explore an application and draft its documentation.",
      cap: "AI: documentation drafts",
      do: (h) => h.wait(1200),
    },
    {
      say: "That is the tour. From the main screen you can open any of the four tools.",
      cap: "The main screen",
      do: async (h) => {
        await h.click(".suite-brand");
        await h.point(".tool-grid");
      },
    },
  ],
};
