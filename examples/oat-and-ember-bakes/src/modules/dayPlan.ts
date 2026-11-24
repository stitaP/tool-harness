/**
 * US0184: one daily route per EV that combines raw-material pickups and cookie deliveries, within each van's battery
 * range and load. The day is a VROOM problem (data/routes/daily_routes.json): vehicles with `capacity` [kg] and
 * `max_distance` [m] (VROOM's battery-range limit), jobs with `delivery` / `pickup` amounts at [lon, lat].
 *
 * scripts/vroom-plan-day.sh sends it to the self-hosted VROOM (US0183) when VROOM runs. Until Docker is installed,
 * planDayOffline() plans the same day with routes.ts (road estimate, battery and payload checks) and answers in VROOM's
 * solution shape, so the review step and later code do not change. A plan is only a proposal: nothing is dispatched.
 */
import { DEPOT, type EvVehicle } from "./evFleet.ts";
import { planRoute, roadKm, type Stop } from "./routes.ts";

export interface DayVehicle { id: number; description?: string; start: [number, number]; end: [number, number]; capacity: [number]; max_distance: number }
export interface DayJob { id: number; description?: string; location: [number, number]; delivery?: [number]; pickup?: [number] }
export interface DayProblem { vehicles: DayVehicle[]; jobs: DayJob[] }
export interface DaySolution {
  code: 0; engine: string; dispatched: false;
  summary: { routes: number; unassigned: number; distance: number };
  routes: { vehicle: number; distance: number; steps: { type: "start" | "job" | "end"; id?: number }[] }[];
  unassigned: { id: number; reason: string }[];
}

/** Only VROOM's own keys: notes such as "_sample" stay in the file but are not sent. */
export function vroomInput(day: DayProblem & Record<string, unknown>): DayProblem {
  return { vehicles: day.vehicles, jobs: day.jobs };
}

/** Problems with the day file (empty when VROOM can take it). */
export function validateDay(day: DayProblem): string[] {
  const e: string[] = [];
  const pt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x));
  if (!day.vehicles?.length) e.push("at least one vehicle is needed");
  if (!day.jobs?.length) e.push("at least one job is needed");
  for (const v of day.vehicles ?? []) {
    if (!pt(v.start) || !pt(v.end)) e.push(`vehicle ${v.id}: start and end must be [lon, lat]`);
    if (!(v.capacity?.[0] > 0)) e.push(`vehicle ${v.id}: capacity [kg] must be positive`);
    if (!(v.max_distance > 0)) e.push(`vehicle ${v.id}: max_distance (battery range, metres) must be positive`);
  }
  for (const j of day.jobs ?? []) {
    if (!pt(j.location)) e.push(`job ${j.id}: location must be [lon, lat]`);
    if (!j.delivery?.[0] === !j.pickup?.[0]) e.push(`job ${j.id}: give either a delivery or a pickup amount`);
  }
  return e;
}

const at = (p: [number, number]) => ({ lng: p[0], lat: p[1] });
const stopOf = (j: DayJob): Stop => ({ id: String(j.id), kind: j.pickup?.[0] ? "pickup" : "delivery", position: at(j.location), kg: j.pickup?.[0] ?? j.delivery?.[0] ?? 0 });
/** A van whose whole battery is its max_distance: planRoute's range check then is VROOM's distance limit. */
const evOf = (v: DayVehicle): EvVehicle => ({ id: `EV-${v.id}`, registration: v.description ?? "", batteryKwh: v.max_distance / 1000, kwhPerKm: 1, payloadKg: v.capacity[0], socPct: 100, position: at(v.start), status: "idle" });

/** Plan the day without VROOM: jobs nearest the depot first, each on the first van that can still take it. */
export function planDayOffline(day: DayProblem): DaySolution {
  const errs = validateDay(day);
  if (errs.length) throw new Error(`the day cannot be planned: ${errs.join("; ")}`);
  const take = new Map<number, Stop[]>(day.vehicles.map((v) => [v.id, []]));
  const unassigned: { id: number; reason: string }[] = [];
  const fits = (v: DayVehicle, stops: Stop[]) => { try { planRoute(evOf(v), stops, [], { reservePct: 0 }); return ""; } catch (e) { return (e as Error).message; } };
  for (const j of [...day.jobs].sort((a, b) => roadKm(DEPOT, at(a.location)) - roadKm(DEPOT, at(b.location)))) {
    let why = "";
    const v = day.vehicles.find((x) => { const r = fits(x, [...take.get(x.id)!, stopOf(j)]); if (r) why = r; return !r; });
    if (v) take.get(v.id)!.push(stopOf(j));
    else unassigned.push({ id: j.id, reason: why.replace(/^EV-\d+ /, "") || "no vehicle" });
  }
  const routes = day.vehicles.filter((v) => take.get(v.id)!.length).map((v) => {
    const p = planRoute(evOf(v), take.get(v.id)!, [], { reservePct: 0 });
    return { vehicle: v.id, distance: Math.round(p.totalKm * 1000), steps: [{ type: "start" as const }, ...p.order.map((id) => ({ type: "job" as const, id: Number(id) })), { type: "end" as const }] };
  });
  return { code: 0, engine: "offline (routes.ts road estimate; VROOM not running)", dispatched: false,
    summary: { routes: routes.length, unassigned: unassigned.length, distance: routes.reduce((a, r) => a + r.distance, 0) }, routes, unassigned };
}
