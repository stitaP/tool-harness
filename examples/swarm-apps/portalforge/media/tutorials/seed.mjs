// US0351: Demo data and demo accounts for the PortalForge tutorial videos.
//
// The demo copy of the app runs from its own data folder
// (media/tutorials/demo-data) so a recording never touches real user data.
// This module seeds that database with believable sample records and two
// demo accounts (owner + reader). No real customer data, no secrets.

import { randomBytes } from "node:crypto";
import { hashPassword } from "../../src/auth/accounts.mjs";
import { openDatabase } from "../../src/db/database.mjs";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** Demo accounts used by the tutorials. Passwords are demo-only. */
export const DEMO_ACCOUNTS = Object.freeze([
  { id: "demo-owner-1", email: "demo@example.com", password: "demo123456", role: "owner" },
  { id: "demo-reader-1", email: "reader@example.com", password: "demo123456", role: "reader" },
]);

/**
 * Seed the demo accounts into an open database.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function seedDemoAccounts(db) {
  const insertAccount = db.prepare(`
    INSERT OR IGNORE INTO accounts (id, email, password_hash, role)
    VALUES (?, ?, ?, ?)
  `);

  for (const account of DEMO_ACCOUNTS) {
    insertAccount.run(account.id, account.email, hashPassword(account.password), account.role);
  }

  console.log("Seeded demo accounts:", DEMO_ACCOUNTS.map((a) => a.email).join(", "));
}

/**
 * Seed believable sample content: two API references, three projects and a
 * couple of media library entries.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function seedDemoContent(db) {
  const insertApi = db.prepare(`
    INSERT OR IGNORE INTO api_catalog (id, name, kind, current_version_id)
    VALUES (?, ?, ?, ?)
  `);
  const insertVersion = db.prepare(`
    INSERT OR IGNORE INTO api_versions (id, api_id, version, model_json, changelog_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertProject = db.prepare(`
    INSERT OR IGNORE INTO projects (id, tool, name, data_json)
    VALUES (?, ?, ?, ?)
  `);
  const insertMedia = db.prepare(`
    INSERT OR IGNORE INTO media_library (id, type, path, title, tags, used_in)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const apis = [
    {
      id: "demo-api-orders",
      name: "Orders API",
      kind: "rest",
      versionId: "demo-api-orders-v1",
      model: {
        title: "Orders API",
        version: "1.0.0",
        description: "Create and track customer orders.",
        endpoints: [
          { method: "GET", path: "/orders", summary: "List orders" },
          { method: "POST", path: "/orders", summary: "Create an order" },
        ],
      },
    },
    {
      id: "demo-api-catalog",
      name: "Catalog GraphQL API",
      kind: "graphql",
      versionId: "demo-api-catalog-v1",
      model: {
        title: "Catalog GraphQL API",
        version: "2.1.0",
        description: "Browse products and categories.",
        endpoints: [
          { method: "QUERY", path: "products", summary: "List products" },
          { method: "QUERY", path: "product(id)", summary: "Fetch one product" },
        ],
      },
    },
  ];

  for (const api of apis) {
    insertApi.run(api.id, api.name, api.kind, api.versionId);
    insertVersion.run(
      api.versionId,
      api.id,
      1,
      JSON.stringify(api.model),
      JSON.stringify({ changes: ["First published version"] }),
    );
  }

  const projects = [
    {
      id: "demo-project-portal",
      tool: "portal",
      name: "Orders API reference",
      data: { apiId: "demo-api-orders", style: "reference" },
    },
    {
      id: "demo-project-vid",
      tool: "vid",
      name: "Getting started tutorial",
      data: { scenes: 4, aspect: "16:9" },
    },
    {
      id: "demo-project-img",
      tool: "img",
      name: "Checkout screenshots",
      data: { shots: 3 },
    },
  ];

  for (const project of projects) {
    insertProject.run(project.id, project.tool, project.name, JSON.stringify(project.data));
  }

  const media = [
    {
      id: "demo-media-1",
      type: "image",
      path: "demo-data/screenshots/checkout.png",
      title: "Checkout screen",
      tags: "checkout, guide",
      usedIn: "Orders API reference",
    },
    {
      id: "demo-media-2",
      type: "video",
      path: "demo-data/videos/getting-started.mp4",
      title: "Getting started tutorial",
      tags: "tutorial, intro",
      usedIn: "Getting started tutorial",
    },
  ];

  for (const item of media) {
    insertMedia.run(item.id, item.type, item.path, item.title, item.tags, item.usedIn);
  }

  console.log("Seeded demo content:", apis.length, "APIs,", projects.length, "projects");
}

/**
 * Create (or open) the demo database and seed it.
 * @param {string} dbPath - path to the database file
 * @returns {import('node:sqlite').DatabaseSync}
 */
export function createAndSeedDemoDb(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);
  seedDemoAccounts(db);
  seedDemoContent(db);
  return db;
}

// When run directly, seed the demo database.
if (import.meta.url === `file://${process.argv[1]}`) {
  const dbPath = process.argv[2] || join(process.cwd(), "media", "tutorials", "demo-data", "portalforge.sqlite");
  createAndSeedDemoDb(dbPath).close();
  console.log("Demo database ready at:", dbPath);
}
