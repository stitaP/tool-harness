// US0403: Server-Sent Events emitter with connection management for live updates.
// Plain TypeScript, no dependencies. Used by apps/console/server.mjs for the
// /events SSE endpoint (spec: live updates by Server-Sent Events from the same server).

export interface SSEEvent {
  event?: string;
  data: string;
  id?: string;
}

export interface ClientConnection {
  id: string;
  res: import('node:http').ServerResponse;
}

export class SSEManager {
  private clients = new Map<string, ClientConnection>();
  private counter = 0;

  /** Register an SSE client. Returns the connection id. */
  subscribe(
    req: import('node:http').IncomingMessage,
    res: import('node:http').ServerResponse,
  ): string {
    const id = `sse-${++this.counter}`;
    // Register BEFORE writing headers so any client that received the
    // response headers is guaranteed to be subscribed already.
    this.clients.set(id, { id, res });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    // Flush headers immediately so subscribers get the 200 + headers without
    // waiting for the first event frame.
    res.flushHeaders();
    res.write(': connected\n\n');

    const cleanup = () => {
      this.clients.delete(id);
      clearInterval(heartbeat);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);

    // Heartbeat comment keeps proxies from closing the idle stream.
    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        cleanup();
      }
    }, 15000);
    heartbeat.unref?.();

    return id;
  }

  /** Send one event to every connected client as an SSE frame. */
  publish(event: SSEEvent): void {
    let frame = '';
    if (event.id) frame += `id: ${event.id}\n`;
    if (event.event) frame += `event: ${event.event}\n`;
    frame += `data: ${event.data}\n\n`;
    for (const client of this.clients.values()) {
      try {
        client.res.write(frame);
      } catch {
        this.clients.delete(client.id);
      }
    }
  }

  /** Convenience wrapper: publish a named event with a JSON payload. */
  publishJson(eventName: string, payload: unknown): void {
    this.publish({ event: eventName, data: JSON.stringify(payload) });
  }

  clientCount(): number {
    return this.clients.size;
  }

  /** Drop every client (used on shutdown / in tests). */
  closeAll(): void {
    for (const client of this.clients.values()) {
      try {
        client.res.destroy();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }
}

export function createSSEManager(): SSEManager {
  return new SSEManager();
}

export const DEFAULT_SSE_EVENT_NAME = 'update';
