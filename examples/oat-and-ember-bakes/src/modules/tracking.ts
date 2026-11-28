/**
 * US0186: Traccar positions into the fleet module. Traccar's Position (openapi.yaml): deviceId, latitude and longitude
 * in decimal degrees, speed in knots (converted to km/h here; everything after this shows km/h), fixTime in ISO 8601. The company maps each Traccar device to a van id.
 */
import type { Fleet, EvVehicle } from "./evFleet.ts";

export interface TraccarPosition { deviceId: number; latitude: number; longitude: number; speed?: number; fixTime: string }
export const KNOTS_TO_KMH = 1.852;

/** Apply one Traccar position to the van it belongs to; an unknown device is refused (never guessed). */
export function applyPosition(fleet: Fleet, p: TraccarPosition, devices: Readonly<Record<number, string>>): EvVehicle {
  const vehicle = devices[p.deviceId];
  if (!vehicle) throw new Error(`Traccar device ${p.deviceId} is not mapped to a company van`);
  if (!(Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180)) throw new Error(`device ${p.deviceId}: position out of range`);
  const kmh = Math.round((p.speed ?? 0) * KNOTS_TO_KMH * 10) / 10;
  return fleet.track(vehicle, { lat: p.latitude, lng: p.longitude }, p.fixTime, kmh);
}
