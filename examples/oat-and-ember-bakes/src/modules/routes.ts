/**
 * US01524: charging-aware routes for the EV fleet.
 *
 * Until VROOM / OSRM run (they need Docker), routes are planned here: stops are visited nearest-first from the depot and
 * back, distances are straight-line × a road factor (1.3), and when the next leg would take the battery below the reserve
 * the route goes to the nearest charger first. Pickups add load and deliveries remove it; the payload is never exceeded.
 */
import { DEPOT, fleetModule, rangeKm, type Charger, type EvVehicle, type LatLng } from "./evFleet.ts";

export interface Stop { id: string; kind: "pickup" | "delivery"; position: LatLng; kg: number }
export interface Leg { from: string; to: string; km: number; kind: "stop" | "charge" | "return" }
export interface RoutePlan { vehicle: string; legs: Leg[]; totalKm: number; energyKwh: number; chargeStops: string[]; order: string[] }

export const ROAD_FACTOR = 1.3;

/** Road distance estimate in km between two points (haversine × road factor). */
export function roadKm(a: LatLng, b: LatLng): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) * ROAD_FACTOR;
}

export function planRoute(v: EvVehicle, stops: readonly Stop[], chargers: readonly Charger[] = [], opts: { reservePct?: number; chargeToPct?: number } = {}): RoutePlan {
  if (!fleetModule.enabled) throw new Error("the EV fleet module is switched off");
  const reserve = opts.reservePct ?? 15, chargeTo = opts.chargeToPct ?? 90;
  let load = stops.filter((s) => s.kind === "delivery").reduce((a, s) => a + s.kg, 0);   // deliveries leave the depot loaded
  if (load > v.payloadKg) throw new Error(`deliveries weigh ${load} kg, more than the ${v.payloadKg} kg payload of ${v.id}`);
  const ev = { ...v };
  const legs: Leg[] = []; const chargeStops: string[] = []; const order: string[] = [];
  let here: LatLng = DEPOT, hereName = "depot";
  const drive = (to: LatLng, toName: string, kind: Leg["kind"]) => {
    const km = roadKm(here, to);
    // look one leg ahead: charge first if, after this leg, the van could no longer reach any charger (or the depot)
    const nearestChargerFrom = (p: LatLng) => Math.min(roadKm(p, DEPOT), ...chargers.map((c) => roadKm(p, c.position)));
    const strandedAfter = chargers.length > 0 && km + nearestChargerFrom(to) > rangeKm(ev, reserve);
    if (km > rangeKm(ev, reserve) || strandedAfter) {
      const c = [...chargers].sort((x, y) => roadKm(here, x.position) - roadKm(here, y.position))[0];
      if (!c || roadKm(here, c.position) > rangeKm(ev, reserve)) throw new Error(`${v.id} cannot reach ${toName}: no charger within range`);
      const ck = roadKm(here, c.position);
      ev.socPct -= (ck * ev.kwhPerKm) / ev.batteryKwh * 100;
      legs.push({ from: hereName, to: c.name, km: ck, kind: "charge" }); chargeStops.push(c.name);
      here = c.position; hereName = c.name; ev.socPct = Math.max(ev.socPct, chargeTo);
      const km2 = roadKm(here, to);
      if (km2 > rangeKm(ev, reserve)) throw new Error(`${v.id} cannot reach ${toName} even after charging at ${c.name}`);
    }
    const k = roadKm(here, to);
    ev.socPct -= (k * ev.kwhPerKm) / ev.batteryKwh * 100;
    legs.push({ from: hereName, to: toName, km: k, kind }); here = to; hereName = toName;
  };
  const left = [...stops];
  while (left.length) {
    left.sort((a, b) => roadKm(here, a.position) - roadKm(here, b.position));
    const i = left.findIndex((s) => s.kind === "delivery" || load + s.kg <= v.payloadKg);
    if (i < 0) throw new Error(`pickups would exceed the ${v.payloadKg} kg payload of ${v.id}`);
    const s = left.splice(i, 1)[0];
    drive(s.position, s.id, "stop"); order.push(s.id);
    load += s.kind === "pickup" ? s.kg : -s.kg;
  }
  drive(DEPOT, "depot", "return");
  const totalKm = Math.round(legs.reduce((a, l) => a + l.km, 0) * 10) / 10;
  return { vehicle: v.id, legs: legs.map((l) => ({ ...l, km: Math.round(l.km * 10) / 10 })), totalKm, energyKwh: Math.round(totalKm * v.kwhPerKm * 10) / 10, chargeStops, order };
}
