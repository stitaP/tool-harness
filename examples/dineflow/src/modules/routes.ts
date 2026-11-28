// US0434: delivery route time for wait-time ETAs (epic MF043).
//
// REUSE FIRST — adapted from the owner's earlier project
// <tool-harness>/examples/oat-and-ember-bakes/src/modules/routes.ts
// (US01524 there): until VROOM / OSRM run (they need Docker, see
// oat-and-ember-bakes/docker-compose.vroom-osrm.yml), route distances are
// straight-line (haversine) x a road factor. Kept the structure and names of
// the original; adapted depot -> restaurant and added the minutes conversion
// the wait-time estimator needs.

export interface LatLng {
  lat: number;
  lng: number;
}

/** Road factor: straight-line distance is multiplied by this (as in routes.ts). */
export const ROAD_FACTOR = 1.3;

// TODO_VERIFY: average city delivery speed until the VROOM/OSRM planner runs.
export const AVG_DELIVERY_KMH = 20;

/** Road distance estimate in km between two points (haversine x road factor). */
export function roadKm(a: LatLng, b: LatLng): number {
  const R = 6371,
    rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat),
    dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) * ROAD_FACTOR;
}

/** Route time in whole minutes between two points at the average delivery speed. */
export function routeMinutes(a: LatLng, b: LatLng, avgKmh: number = AVG_DELIVERY_KMH): number {
  return Math.ceil((roadKm(a, b) / avgKmh) * 60);
}
