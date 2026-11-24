/**
 * US0185: Traccar geofences and alerts for the factory, vendor pickup points and delivery points.
 *
 * Traccar's REST API (openapi.yaml in traccar/traccar): a geofence is POST /api/geofences {name, description, area} with
 * the area as WKT; Traccar's circle is "CIRCLE (latitude longitude, radius_m)" (GeofenceCircle.java, latitude first).
 * Alerts are notifications, POST /api/notifications {type: geofenceEnter | geofenceExit, always, notificators}, and fire
 * for every geofence linked to a device; geofences and notifications are linked to the vans with POST /api/permissions
 * ({groupId | deviceId} + {geofenceId | notificationId}). Requests use the bearer token of a Traccar user.
 *
 * No location is invented: until the owner gives coordinates the config holds TODO_OWNER and nothing is created.
 */
export type GeofenceKind = "factory" | "vendor_pickup" | "delivery";
export interface GeofenceSpec { name: string; kind: GeofenceKind; description?: string; center: { lat: number | string; lng: number | string }; radius_m: number }
export interface AlertSpec { type: "geofenceEnter" | "geofenceExit"; always: boolean; notificators: string; description?: string }
export interface Request { method: "GET" | "POST"; path: string; body?: Record<string, unknown> }

const isCoord = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;

/** Traccar's circle WKT: latitude first. */
export function wktCircle(lat: number, lng: number, radiusM: number): string {
  if (!isCoord(lat, 90) || !isCoord(lng, 180) || !(radiusM > 0)) throw new Error("a circle needs a real latitude, longitude and radius");
  return `CIRCLE (${lat} ${lng}, ${radiusM})`;
}

/** Whether a point is inside a circular geofence (great-circle distance ≤ radius); false while its location is pending. */
export function insideGeofence(f: GeofenceSpec, lat: number, lng: number): boolean {
  if (!isCoord(f.center?.lat, 90) || !isCoord(f.center?.lng, 180)) return false;
  const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180;
  const la = Number(f.center.lat), lo = Number(f.center.lng);
  const h = Math.sin(rad(lat - la) / 2) ** 2 + Math.cos(rad(la)) * Math.cos(rad(lat)) * Math.sin(rad(lng - lo) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) <= f.radius_m;
}

/** Geofences still waiting for the owner's location (anything that is not a real coordinate, e.g. TODO_OWNER). */
export function pendingInputs(fences: readonly GeofenceSpec[]): string[] {
  return fences.filter((f) => !isCoord(f.center?.lat, 90) || !isCoord(f.center?.lng, 180)).map((f) => f.name);
}

/** Problems with the alert rules (empty when fine). Only Traccar's own web notifications: no unrequested channels. */
export function checkAlerts(alerts: readonly AlertSpec[]): string[] {
  const e: string[] = [];
  for (const a of alerts) {
    if (a.type !== "geofenceEnter" && a.type !== "geofenceExit") e.push(`${a.type}: only geofenceEnter and geofenceExit are part of this card`);
    if (a.notificators.split(",").map((s) => s.trim()).some((n) => n !== "web")) e.push(`${a.type}: notificator "${a.notificators}" was not requested (owner input: channels)`);
  }
  return e;
}

/** The requests that create the geofences and alert rules (ids of the created objects are linked afterwards). */
export function createRequests(fences: readonly GeofenceSpec[], alerts: readonly AlertSpec[]): Request[] {
  const pending = pendingInputs(fences);
  if (pending.length) throw new Error(`pending owner input: locations for ${pending.join(", ")} (TODO_OWNER); nothing is created`);
  const bad = checkAlerts(alerts);
  if (bad.length) throw new Error(bad.join("; "));
  return [
    ...fences.map((f): Request => ({ method: "POST", path: "/api/geofences", body: { name: f.name, description: f.description ?? f.kind, area: wktCircle(Number(f.center.lat), Number(f.center.lng), f.radius_m), attributes: { kind: f.kind } } })),
    ...alerts.map((a): Request => ({ method: "POST", path: "/api/notifications", body: { type: a.type, always: a.always, notificators: a.notificators, description: a.description ?? a.type } })),
  ];
}

type Fetch = (url: string, init?: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Create the geofences and alert rules on a Traccar server and link them to the vans: the group `groupId` if given,
 * otherwise every device the user can see. Returns what was created.
 */
export async function applyToTraccar(fences: readonly GeofenceSpec[], alerts: readonly AlertSpec[], o: { url: string; token: string; groupId?: number; fetch?: Fetch }): Promise<{ geofences: number[]; notifications: number[]; links: number }> {
  const f: Fetch = o.fetch ?? ((url, init) => fetch(url, init));
  const call = async (r: Request) => {
    const res = await f(`${o.url.replace(/\/$/, "")}${r.path}`, { method: r.method, headers: { authorization: `Bearer ${o.token}`, "content-type": "application/json", accept: "application/json" }, ...(r.body ? { body: JSON.stringify(r.body) } : {}) });
    if (!res.ok) throw new Error(`${r.method} ${r.path} → HTTP ${res.status}`);
    return res.json();
  };
  const created = [];
  for (const r of createRequests(fences, alerts)) created.push({ path: r.path, id: Number(((await call(r)) as { id: number }).id) });
  const geofences = created.filter((c) => c.path === "/api/geofences").map((c) => c.id);
  const notifications = created.filter((c) => c.path === "/api/notifications").map((c) => c.id);
  const owners: Record<string, number>[] = o.groupId !== undefined ? [{ groupId: o.groupId }] : ((await call({ method: "GET", path: "/api/devices" })) as { id: number }[]).map((d) => ({ deviceId: d.id }));
  let links = 0;
  for (const owner of owners) {
    for (const geofenceId of geofences) { await call({ method: "POST", path: "/api/permissions", body: { ...owner, geofenceId } }); links++; }
    for (const notificationId of notifications) { await call({ method: "POST", path: "/api/permissions", body: { ...owner, notificationId } }); links++; }
  }
  return { geofences, notifications, links };
}
