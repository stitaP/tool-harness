/**
 * US01524: the company's EV fleet ("transportation arranged through the company's EV fleet").
 *
 * An EV has a battery, a usable range, an energy use per km and a payload; tracking fields hold its last position and
 * status (fed by Traccar once it runs). The fleet module can be switched off. The depot is the registered kitchen at
 * Example Estate, Sample Nagar, Visakhapatnam (coordinates approximate). TODO_OWNER: the real vehicles, battery sizes, payloads
 * and charging points; the sample values below are placeholders for tests.
 */

export interface LatLng { lat: number; lng: number }
export interface EvVehicle {
  id: string; registration: string; batteryKwh: number; kwhPerKm: number; payloadKg: number;
  socPct: number;                                   // state of charge now, 0–100
  position: LatLng & { at?: string };               // last tracked position
  status: "idle" | "on_route" | "charging" | "offline";
  speedKmh?: number;
}
export interface Charger { id: string; name: string; position: LatLng; kw: number }

export const DEPOT: LatLng & { name: string } = { name: "Oat & Ember kitchen, Example Estate, Sample Nagar (approx.)", lat: 17.684, lng: 83.205 };

export const fleetModule = { enabled: true };

/** Range the vehicle can still drive, keeping a reserve (default 15%) of the battery. */
export function rangeKm(v: EvVehicle, reservePct = 15): number {
  const usable = Math.max(0, v.socPct - reservePct) / 100 * v.batteryKwh;
  return usable / v.kwhPerKm;
}

export class Fleet {
  private vehicles = new Map<string, EvVehicle>();
  add(v: EvVehicle): EvVehicle {
    if (!fleetModule.enabled) throw new Error("the EV fleet module is switched off");
    if (this.vehicles.has(v.id)) throw new Error(`${v.id} already exists`);
    if (!(v.batteryKwh > 0 && v.kwhPerKm > 0 && v.payloadKg > 0) || v.socPct < 0 || v.socPct > 100) throw new Error(`${v.id}: battery, energy use, payload and charge must be valid`);
    this.vehicles.set(v.id, { ...v });
    return { ...v };
  }
  get(id: string): EvVehicle { const v = this.vehicles.get(id); if (!v) throw new Error(`unknown vehicle ${id}`); return { ...v }; }
  all(): EvVehicle[] { return [...this.vehicles.values()].map((v) => ({ ...v })); }
  /** A tracking update (from Traccar): position, speed and status. */
  track(id: string, position: LatLng, at: string, speedKmh = 0, socPct?: number): EvVehicle {
    const v = this.vehicles.get(id); if (!v) throw new Error(`unknown vehicle ${id}`);
    v.position = { ...position, at }; v.speedKmh = speedKmh; v.status = speedKmh > 0 ? "on_route" : v.status === "charging" ? "charging" : "idle";
    if (socPct !== undefined) v.socPct = socPct;
    return { ...v };
  }
}
