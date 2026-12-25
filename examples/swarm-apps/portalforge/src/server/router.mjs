// US0251: Router module for PortalForge suite
// Testable module that can be unit tested without starting HTTP server

import { createServer } from 'node:http';

/**
 * Creates a router instance for mounting handlers on different paths.
 * @returns {{ mount: (path: string, handler: Function) => void, listener: (req: any, res: any) => void }}
 */
export function createRouter() {
  const routes = [];

  /**
   * Mount a handler at a given path prefix.
   * @param {string} path - The path prefix (e.g., '/vid/', '/img/')
   * @param {Function} handler - The handler function (req, res) => void
   */
  function mount(path, handler) {
    routes.push({ path, handler });
  }

  /**
   * Listener function to handle incoming requests.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  function listener(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // Health endpoint
    if (req.method === 'GET' && pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Suite menu endpoint
    if (req.method === 'GET' && pathname === '/api/suite-menu') {
      const suiteMenu = {
        tools: [
          { id: 'portal', name: 'PortalForge', path: '/', icon: '📖' },
          { id: 'vid', name: 'PortalForge Vid', path: '/vid/', icon: '🎬' },
          { id: 'img', name: 'PortalForge Img', path: '/img/', icon: '📸' },
          { id: 'ai', name: 'PortalForge AI', path: '/ai/', icon: '🤖' }
        ]
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(suiteMenu));
      return;
    }

    // Find matching route
    for (const route of routes) {
      if (pathname === route.path || pathname.startsWith(route.path)) {
        route.handler(req, res);
        return;
      }
    }

    // No route matched - return 404
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }

  return { mount, listener };
}

// Default export for convenience
export default createRouter;