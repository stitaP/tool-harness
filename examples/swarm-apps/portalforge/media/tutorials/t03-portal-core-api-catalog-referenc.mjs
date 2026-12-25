// Tutorial 3: Portal Core — API Catalog, Reference & Try-It Console
// Shows the main tasks of the Portal tool on demo data: open the API catalog,
// read a generated reference page, and send a request from the Try-It console.
//
// Reuses common.mjs (demo server + sign-in) and seed.mjs (demo APIs) from
// video 1. The demo database already contains two APIs: "Orders API" (REST)
// and "Catalog GraphQL API" (GraphQL).

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

await startDemoServer();

const HOME = `${BASE}/`;
const REFERENCE = (id, version = 1) =>
  `${BASE}/portal/reference.html?catalog=${encodeURIComponent(id)}&version=${version}`;
const TRY_IT = (id, version = 1) =>
  `${BASE}/portal/try-it.html?catalog=${encodeURIComponent(id)}&version=${version}`;

export default {
  id: "t03-portal-core-api-catalog-referenc",
  url: HOME,
  phone: false,
  setup: async (page) => {
    await demoSignIn(page, "owner");
  },
  steps: [
    {
      say: "In this video you will browse the API catalog, read a generated reference page, and send a real request from the Try-It console.",
      cap: "Portal: API catalog, reference and Try-It",
      do: (h) =>
        h.title(
          titleCard(
            3,
            "Portal Core: API Catalog, Reference & Try-It Console",
            "Browse your APIs, read the reference, try a request",
            ["Open the Portal tool", "Browse the API catalog", "Read a reference page", "Try a request"],
            "PortalForge",
            6,
          ),
        ),
    },
    {
      say: "Open the Portal tool from the main screen.",
      cap: "Click <b>Portal</b>",
      // the title card covers the page: take it away before clicking
      do: async (h) => { await h.title(null); await h.click('.tool-card:has(h2:text-is("Portal"))'); },
    },
    {
      say: "The catalog lists every API you have imported, with its kind and current version.",
      cap: "The API catalog",
      do: (h) => h.point(".portal-catalog-list"),
    },
    {
      say: "Open the Orders API to read its reference.",
      cap: "Open <b>Orders API</b>",
      do: (h) => h.click('.portal-catalog-card:has-text("Orders API") a.portal-catalog-open'),
    },
    {
      say: "The reference page is generated from the imported model: endpoints, parameters and examples.",
      cap: "Generated reference page",
      do: (h) => h.point(".reference-root .ref-endpoint, .reference-root article, .reference-root section"),
    },
    {
      say: "Every endpoint is documented with its method, path and description.",
      cap: "Endpoint documentation",
      do: (h) => h.wait(1500),
    },
    {
      say: "Now open the Try-It console for this API.",
      cap: "Open the <b>Try-It console</b>",
      do: async (h) => { await h.page.goto(TRY_IT("demo-api-orders"), { waitUntil: "load" }); await h.ensure(); },
    },
    {
      say: "Pick the endpoint you want to call. The console fills in a sample request for you.",
      cap: "Pick an endpoint",
      do: (h) => h.point(".tryit-root"),
    },
    {
      say: "Press Send. PortalForge forwards the request through its safe proxy and shows the response.",
      cap: "Send the request",
      do: (h) => h.click(".tryit-send"),
    },
    {
      say: "The response arrives with its status code and body, right next to the request.",
      cap: "The response",
      do: (h) => h.point(".tryit-response"),
    },
    {
      say: "That is the Portal tool: one catalog, generated references, and a Try-It console for real requests.",
      cap: "Done",
      do: (h) => h.wait(1000),
    },
  ],
};
