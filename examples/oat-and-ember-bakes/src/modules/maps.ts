/**
 * US01526: map-based tracking for the company's EV fleet.
 *
 * Map-based tracking of every vehicle, using an approved free map provider
 * configuration (OpenStreetMap / MapLibre style free tiles). Maps must be free
 * and must not be Google Maps (Google only if it is free).
 *
 * The module consumes the fleet module (src/modules/evFleet.ts) and renders
 * the live vehicle positions on a map. The provider configuration lives in
 * config/mapProvider.json.
 */

import { DEPOT, type EvVehicle, type LatLng } from "./evFleet.ts";

/** Free map provider configuration (US01526). TODO_OWNER: owner to confirm the approved provider and tile server. */
export interface MapProviderConfig {
  provider: string;
  tileUrlTemplate: string;
  attribution: string;
  maxZoom: number;
  apiKey?: string; // TODO_OWNER: free provider key if required; never Google Maps
}

/** Approved free map provider (OpenStreetMap-based tiles; no Google Maps). */
export const approvedMapProvider: MapProviderConfig = {
  provider: "openstreetmap",
  tileUrlTemplate: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "&copy; OpenStreetMap contributors",
  maxZoom: 19,
};

/** The map module state (switchable like the rest of the modules). */
export const mapsModule = { enabled: true, provider: approvedMapProvider };

export function getMapProvider(): MapProviderConfig {
  if (!mapsModule.enabled) throw new Error("the map module is switched off");
  return mapsModule.provider;
}

/** Live positions of the fleet as map markers. */
export function trackingMarkers(vehicles: EvVehicle[]): Array<{ id: string; position: LatLng; label: string }> {
  if (!mapsModule.enabled) throw new Error("the map module is switched off");
  const markers = vehicles.map((v) => ({
    id: v.id,
    position: v.position,
    label: v.registration,
  }));
  markers.push({ id: "depot", position: { lat: DEPOT.lat, lng: DEPOT.lng }, label: DEPOT.name });
  return markers;
}
