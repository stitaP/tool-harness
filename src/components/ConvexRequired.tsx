import { Link } from "react-router";

/** Shown in place of pages that need the Convex backend when VITE_CONVEX_URL is not set. */
export function ConvexRequired({ feature }: { feature: string }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="max-w-lg space-y-4">
        <h1 className="text-xl font-semibold">{feature} needs a Convex deployment</h1>
        <p className="text-sm text-muted-foreground">
          This copy of the web app is running without a backend, so sign-in and
          saved data are turned off. The tool store, docs and playground work
          without one.
        </p>
        <div className="text-sm space-y-2">
          <p>To turn on the full app, run this once in the repository and keep it running:</p>
          <pre className="rounded border border-border bg-muted p-3 text-xs overflow-x-auto">npx convex dev</pre>
          <p className="text-muted-foreground">
            It creates a Convex project (free account needed), pushes{" "}
            <code>src/convex/</code> and writes <code>VITE_CONVEX_URL</code> to{" "}
            <code>.env.local</code>. Then restart <code>npm run dev</code>.
          </p>
        </div>
        <p className="text-sm">
          <Link to="/store" className="underline">Open the tool store</Link>
          {" · "}
          <Link to="/docs/tools" className="underline">Tool docs</Link>
        </p>
      </div>
    </main>
  );
}
