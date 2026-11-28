/**
 * US01523: scheduled pickup of supplies, or the vendor's own transportation (spec: "Vendor onboarding and bidding").
 *
 * A pickup is booked against a purchase order with a date and time window. It goes one of two ways:
 * - `company_fleet`: one of the company's EVs collects it. The day's fleet pickups become route stops (`stopsFor`) that
 *   routes.ts plans together with the deliveries (spec: "routes that combine raw-material pickups and cookie deliveries").
 * - `vendor_transport`: the vendor brings it in their own vehicle; vendorTransport.ts tracks its status.
 * The owner has not given pickup windows or vehicle details yet, so none are invented: the window comes with each booking
 * and OWNER_INPUTS lists what is still needed.
 */
import { fleetModule, type LatLng } from "./evFleet.ts";
import type { Stop } from "./routes.ts";

export const OWNER_INPUTS = ["TODO_OWNER: vendor pickup windows (days and hours each vendor can hand over)", "TODO_OWNER: vehicle details for the pickup vans"];

export type PickupMode = "company_fleet" | "vendor_transport";
export type PickupStatus = "scheduled" | "assigned" | "collected" | "cancelled";
export interface PickupWindow { date: string; start: string; end: string }   // YYYY-MM-DD, HH:MM, HH:MM (IST)
export interface PickupRequest { vendor: string; purchaseOrder: string; position: LatLng; kg: number; window: PickupWindow; mode: PickupMode }
export interface ScheduledPickup extends PickupRequest { id: string; status: PickupStatus; vehicle?: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Problems with a pickup request (empty when it can be booked). */
export function validatePickup(r: PickupRequest): string[] {
  const e: string[] = [];
  if (!r.vendor.trim()) e.push("vendor is required");
  if (!r.purchaseOrder.trim()) e.push("purchase order is required");
  if (!(r.kg > 0)) e.push("weight must be more than 0 kg");
  if (!DATE.test(r.window.date) || Number.isNaN(Date.parse(r.window.date))) e.push("window date must be YYYY-MM-DD");
  if (!TIME.test(r.window.start) || !TIME.test(r.window.end)) e.push("window times must be HH:MM");
  else if (r.window.start >= r.window.end) e.push("window must end after it starts");
  if (r.mode === "company_fleet" && !fleetModule.enabled) e.push("the EV fleet module is switched off: book it as vendor transport");
  return e;
}

/** The pickup book: scheduling, assigning an EV, collecting, cancelling. */
export class PickupBook {
  private pickups = new Map<string, ScheduledPickup>();
  private next = 1;

  schedule(r: PickupRequest): ScheduledPickup {
    const errors = validatePickup(r);
    if (errors.length) throw new Error(`cannot schedule pickup: ${errors.join("; ")}`);
    const p: ScheduledPickup = { ...r, position: { ...r.position }, window: { ...r.window }, id: `PU-${String(this.next++).padStart(4, "0")}`, status: "scheduled" };
    this.pickups.set(p.id, p);
    return { ...p };
  }

  /** Put a company-fleet pickup on a vehicle. */
  assign(id: string, vehicle: string): ScheduledPickup {
    const p = this.need(id);
    if (p.mode !== "company_fleet") throw new Error(`${id} comes by the vendor's own transport; it has no company vehicle`);
    if (p.status !== "scheduled" && p.status !== "assigned") throw new Error(`${id} is ${p.status}`);
    p.vehicle = vehicle; p.status = "assigned";
    return { ...p };
  }

  collect(id: string): ScheduledPickup {
    const p = this.need(id);
    if (p.mode === "company_fleet" && p.status !== "assigned") throw new Error(`${id} has no vehicle assigned yet`);
    if (p.status === "cancelled" || p.status === "collected") throw new Error(`${id} is ${p.status}`);
    p.status = "collected";
    return { ...p };
  }

  cancel(id: string): ScheduledPickup {
    const p = this.need(id);
    if (p.status === "collected") throw new Error(`${id} was already collected`);
    p.status = "cancelled";
    return { ...p };
  }

  get(id: string): ScheduledPickup { return { ...this.need(id) }; }
  onDate(date: string): ScheduledPickup[] { return [...this.pickups.values()].filter((p) => p.window.date === date).map((p) => ({ ...p })); }

  /** The day's open company-fleet pickups as route stops (optionally for one vehicle), earliest window first. */
  stopsFor(date: string, vehicle?: string): Stop[] {
    return this.onDate(date)
      .filter((p) => p.mode === "company_fleet" && (p.status === "scheduled" || p.status === "assigned") && (!vehicle || p.vehicle === vehicle))
      .sort((a, b) => a.window.start.localeCompare(b.window.start))
      .map((p) => ({ id: `pickup-${p.id}`, kind: "pickup" as const, position: { ...p.position }, kg: p.kg }));
  }

  private need(id: string): ScheduledPickup {
    const p = this.pickups.get(id);
    if (!p) throw new Error(`unknown pickup ${id}`);
    return p;
  }
}
