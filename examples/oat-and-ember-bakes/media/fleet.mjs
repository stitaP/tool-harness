// A sample day for the fleet episode, planned by the self-hosted VROOM + OSRM (Visakhapatnam map) through the real
// dayPlan.ts checks. Places are approximate and every stop is a sample, not a real customer or vendor.
import { readFileSync, writeFileSync } from "node:fs";
const { vroomInput, validateDay, planDayOffline } = await import(new URL("../src/modules/dayPlan.ts", import.meta.url));
const { wktCircle, insideGeofence } = await import(new URL("../src/modules/geofences.ts", import.meta.url));

const depot = [83.205, 17.684];
const places = [
  [1, "Delivery: MVP Colony store (sample)", [83.3013, 17.7231], "delivery", 60],
  [2, "Delivery: Dwaraka Nagar cafe (sample)", [83.3080, 17.7290], "delivery", 45],
  [3, "Delivery: Siripuram retailer (sample)", [83.3170, 17.7200], "delivery", 50],
  [4, "Delivery: Madhurawada supermarket (sample)", [83.3700, 17.8100], "delivery", 80],
  [5, "Delivery: Rushikonda resort (sample)", [83.3850, 17.7820], "delivery", 40],
  [6, "Delivery: Sample Nagar distributor (sample)", [83.2185, 17.6868], "delivery", 120],
  [7, "Pickup: Anakapalli jaggery vendor (sample)", [83.0040, 17.6910], "pickup", 150],
  [8, "Pickup: Pendurthi millet mill (sample)", [83.2000, 17.8100], "pickup", 200],
  [9, "Delivery: Simhachalam bakery outlet (sample)", [83.2500, 17.7660], "delivery", 35],
];
const day = {
  vehicles: [
    { id: 1, description: "EV-01 cargo van (sample)", start: depot, end: depot, capacity: [600], max_distance: 120000 },
    { id: 2, description: "EV-02 small van (sample)", start: depot, end: depot, capacity: [400], max_distance: 90000 },
  ],
  jobs: places.map(([id, description, location, kind, kg]) => ({ id, description, location, [kind]: [kg] })),
};
const problems = validateDay(day);
if (problems.length) throw new Error(problems.join("\n"));
const res = await fetch("http://localhost:3000", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...vroomInput(day), options: { g: true } }) });
const sol = await res.json();
if (sol.code !== 0) throw new Error(JSON.stringify(sol));

function decode(str, precision = 5) {   // Google polyline algorithm, as OSRM and VROOM return it
  let i = 0, lat = 0, lng = 0; const f = 10 ** precision, out = [];
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, r = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push([lat / f, lng / f]);
  }
  return out;
}
const byId = Object.fromEntries(places.map((p) => [p[0], p]));
const routes = sol.routes.map((r) => ({
  vehicle: day.vehicles.find((v) => v.id === r.vehicle).description,
  km: +(r.distance / 1000).toFixed(1), minutes: Math.round(r.duration / 60),
  stops: r.steps.filter((s) => s.type === "job").map((s) => ({ name: byId[s.job][1], kind: byId[s.job][3], kg: byId[s.job][4], at: [s.location[1], s.location[0]], arrivalMin: Math.round(s.arrival / 60), load: s.load?.[0] })),
  path: decode(r.geometry),
}));
const fences = [
  { name: "Kitchen (Example Estate)", kind: "factory", lat: depot[1], lng: depot[0], radius_m: 300 },
  { name: "Anakapalli vendor (sample)", kind: "vendor", lat: 17.6910, lng: 83.0040, radius_m: 250 },
  { name: "MVP Colony store (sample)", kind: "delivery", lat: 17.7231, lng: 83.3013, radius_m: 150 },
];
const offline = planDayOffline(day);
const out = { summary: sol.summary, unassigned: sol.unassigned, routes, depot: [depot[1], depot[0]],
  fences: fences.map((f) => ({ ...f, wkt: wktCircle(f.lat, f.lng, f.radius_m), testInside: insideGeofence({ name: f.name, kind: f.kind, center: { lat: f.lat, lng: f.lng }, radius_m: f.radius_m }, f.lat + 0.0005, f.lng) })),
  offlineKm: offline.summary?.distance ? +(offline.summary.distance / 1000).toFixed(1) : undefined };
writeFileSync(new URL("./out/fleet.json", import.meta.url), JSON.stringify(out));
console.log(JSON.stringify({ summary: out.summary, unassigned: out.unassigned, offlineKm: out.offlineKm, routes: routes.map((r) => ({ v: r.vehicle, km: r.km, min: r.minutes, stops: r.stops.map((s) => `${s.arrivalMin}m ${s.name} load=${s.load}`), pts: r.path.length })), fences: out.fences.map((f) => [f.name, f.wkt, f.testInside]) }, null, 1));
