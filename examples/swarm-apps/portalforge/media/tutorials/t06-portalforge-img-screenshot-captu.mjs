// Tutorial 6: PortalForge Img - Screenshot Capture & Annotation
//
// Shows the real Img tool: open the image editor, capture a web page with
// the web capture panel, then annotate the capture with a box on the canvas,
// manage the layer list and use undo/redo.
//
// Reuses the demo server and sign-in from common.mjs (US0351) and the
// recorder from lib.mjs (app-tutorial-video skill).

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer } from "./common.mjs";

// The recorder navigates to the tutorial URL before it calls setup(), so the
// demo server has to be up before the recording starts.
await startDemoServer();

const HOME = `${BASE}/`;

/** Drag on the canvas with the real mouse to draw an annotation box. */
async function drawBox(h, from, to) {
  const canvas = h.page.locator("#editor-canvas");
  await canvas.waitFor({ state: "visible", timeout: 20000 });
  const box = await canvas.boundingBox();
  const sx = box.x + box.width * from[0];
  const sy = box.y + box.height * from[1];
  const ex = box.x + box.width * to[0];
  const ey = box.y + box.height * to[1];
  await h.page.mouse.move(sx, sy);
  await h.page.mouse.down();
  await h.page.mouse.move((sx + ex) / 2, (sy + ey) / 2, { steps: 12 });
  await h.page.mouse.move(ex, ey, { steps: 12 });
  await h.page.mouse.up();
  await h.page.waitForTimeout(500);
}

export default {
  id: "t06-portalforge-img-screenshot-captu",
  url: HOME,
  phone: false,
  setup: async (page) => {
    // Signs in through the app's own login API and reloads the home page.
    await demoSignIn(page, "owner");
  },
  steps: [
    {
      say: "In this video you will learn how to capture a screenshot of a web page and annotate it in PortalForge Img.",
      cap: "PortalForge Img: capture and annotate",
      do: (h) => h.title(titleCard(6, "Screenshot capture and annotation", "Capture a web page and mark it up in PortalForge Img", ["Open the editor", "Capture a page", "Draw a box", "Undo and redo"], "PortalForge", 6)),
    },
    {
      say: "PortalForge Img is the screenshot tool of the suite. It captures a page and lets you draw boxes on it.",
      cap: "The Img tool",
      do: (h) => h.title(null),
    },
    {
      say: "Click Img on the main screen to open the screenshot tool.",
      cap: "Click <b>Img</b>",
      do: (h) => h.click('.tool-card:has(h2:text-is("Img"))'),
    },
    {
      say: "This is the Img workspace. Click Open editor to start a new screenshot.",
      cap: "Click <b>Open editor</b>",
      do: (h) => h.click('[data-testid="open-editor"]'),
    },
    {
      say: "This is the image editor. On the left you have the annotation tools, in the middle the canvas, and on the right the layers, the style and the history buttons.",
      cap: "The image editor",
      do: (h) => h.wait(1500),
    },
    {
      say: "In the toolbar you can capture a page of a website. Type the address of the page you want to capture.",
      cap: "Type the page address",
      do: (h) => h.type("#web-capture-url", `${BASE}/`),
    },
    {
      say: "Choose the viewport. Desktop gives you a wide screenshot.",
      cap: "Choose <b>Desktop</b>",
      do: (h) => h.select("#web-capture-viewport", "desktop"),
    },
    {
      say: "Now click Capture web page. PortalForge opens the page in a real browser and saves the screenshot.",
      cap: "Click <b>Capture web page</b>",
      do: (h) => h.click("#web-capture-button"),
    },
    {
      say: "The capture is saved and the editor opens again with the new screenshot on the canvas.",
      cap: "The capture is on the canvas",
      do: async (h) => {
        // The panel navigates to the editor with the new capture in the address.
        await h.page.waitForURL(/mediaId=/, { timeout: 60000 });
        await h.page.locator("#editor-canvas").waitFor({ state: "visible", timeout: 20000 });
        await h.page.waitForTimeout(1500);
      },
    },
    {
      say: "Now annotate it. Click the Box tool and drag on the canvas to draw a box around the part you want to point out.",
      cap: "Click <b>Box</b> and drag",
      do: async (h) => {
        await h.click("#box-tool");
        await drawBox(h, [0.18, 0.25], [0.52, 0.62]);
      },
    },
    {
      say: "The box is now a layer. You can see it in the layers list on the right.",
      cap: "The new layer",
      do: (h) => h.point("#layers-list"),
    },
    {
      say: "If you draw it in the wrong place, Undo takes the box away again.",
      cap: "Click <b>Undo</b>",
      do: (h) => h.click("#undo-button"),
    },
    {
      say: "And Redo brings it back.",
      cap: "Click <b>Redo</b>",
      do: (h) => h.click("#redo-button"),
    },
    {
      say: "You can also change the style of the box. Make the border thicker with the width field.",
      cap: "Change the <b>Width</b>",
      do: (h) => h.type("#stroke-width", "6", { clear: true }),
    },
    {
      say: "That is the whole flow: capture a page, draw a box on it, and fix your mistakes with undo and redo.",
      cap: "Capture, annotate, undo",
      do: (h) => h.point("#editor-canvas"),
    },
  ],
};
