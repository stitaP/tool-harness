// GridSight HTTP Server (US0013, US0014, US0015)
// Main entry point that wires together the router, database, and API routes.

import { createServer } from 'node:http';
import { Router } from './http/router.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { registerWorkbookRoutes } from './api/workbooks.mjs';
import { registerAuthRoutes, sessionMiddleware, csrfMiddleware } from './api/auth.mjs';
import { getAuthStore } from './auth/auth.mjs';
import { createAuthStore } from './auth/auth.mjs';

// Database setup
const DB_PATH = process.env.GRIDSIGHT_DB_PATH || join(process.cwd(), 'data', 'gridsight.db');
mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

// Initialize auth store
const authStore = createAuthStore(db);

// Create router and register middleware
const router = new Router();
router.use(sessionMiddleware(authStore));
router.use(csrfMiddleware());

// Register API routes
registerWorkbookRoutes(router, db);
registerAuthRoutes(router, authStore);

// Health check endpoint
router.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Create HTTP server
const server = createServer((req, res) => {
  router.handle(req, res);
});

// Start server if run directly
const PORT = process.env.PORT || 3000;
if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`GridSight server running on http://127.0.0.1:${PORT}`);
  });
}

export { server, router, db, authStore };