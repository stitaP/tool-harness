// Tutorial 2: Authentication, Accounts & Roles
// Shows how to manage API keys, account roles, and rate-limit plans in PortalForge.
//
// This tutorial demonstrates the owner-only Settings page where you can:
// - Create API keys for programmatic access
// - View and manage API keys (one-time display)
// - Change account roles (owner/writer/reader)
// - Create and manage rate-limit plans

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

// The recorder navigates to the tutorial URL before it calls setup(), so the
// demo server has to be up before the recording starts.
await startDemoServer();

const HOME = `${BASE}/`;

export default {
  id: "t02-authentication-accounts-roles",
  url: HOME,
  phone: false,
  setup: async (page) => {
    // Starts the demo server, signs in through the app's own login API and
    // reloads so the page shows the signed-in state.
    await demoSignIn(page, "owner");
  },
  steps: [
    {
      say: "In this video you will learn how to manage Authentication, Accounts and Roles in PortalForge.",
      cap: "Authentication, Accounts & Roles",
      do: (h) => h.title(titleCard(2, "Authentication, Accounts & Roles", "Managing API keys, account roles, and rate-limit plans", ["API Keys", "Accounts", "Rate Plans"], "PortalForge", 6)),
    },
    {
      say: "As the demo owner, you can access the Settings page from the top menu.",
      cap: "Settings link in the menu",
      // the title card covers the whole page: take it away before pointing at or clicking anything
      do: async (h) => { await h.title(null); await h.point(".settings-link"); },
    },
    {
      say: "Click Settings to open the Administration settings page.",
      cap: "Click <b>Settings</b>",
      do: (h) => h.click(".settings-link"),
    },
    {
      say: "This page has three tabs: API Keys, Accounts, and Rate Plans.",
      cap: "Three tabs: API Keys, Accounts, Rate Plans",
      do: (h) => h.wait(800),
    },
    {
      say: "Click the API Keys tab to manage API keys for programmatic access.",
      cap: "Click <b>API Keys</b> tab",
      do: (h) => h.click("[id=\"api-keys-tab\"]"),
    },
    {
      say: "Enter a name for a new API key and click Create API key.",
      cap: "Create an API key",
      do: async (h) => {
        await h.type("#key-name", "Demo API key", { clear: true });
        await h.click("#create-key-form button[type=submit]");
      },
    },
    {
      say: "The new API key is displayed once. Copy it now.",
      cap: "Copy the API key",
      do: (h) => h.point("#plain-key"),
    },
    {
      say: "Click the Accounts tab to view and manage account roles.",
      cap: "Click <b>Accounts</b> tab",
      do: (h) => h.click("[id=\"accounts-tab\"]"),
    },
    {
      say: "The Accounts panel shows all accounts with their roles.",
      cap: "Accounts list with roles",
      do: (h) => h.wait(800),
    },
    {
      say: "Click the Rate Plans tab to manage rate-limit plans.",
      cap: "Click <b>Rate Plans</b> tab",
      do: (h) => h.click("[id=\"plans-tab\"]"),
    },
    {
      say: "Create a new rate plan by entering an ID, name, and limits.",
      cap: "Create a rate plan",
      do: async (h) => {
        await h.type("#plan-id", "demo-plan", { clear: true });
        await h.type("#plan-name", "Demo Plan", { clear: true });
        await h.type("#plan-rpm", "100", { clear: true });
        await h.type("#plan-rpd", "1000", { clear: true });
        await h.click("#create-plan-form button[type=submit]");
      },
    },
    {
      say: "That is the tour of Authentication, Accounts & Roles in PortalForge.",
      cap: "Tour complete",
      do: (h) => h.title(null),
    },
  ],
};