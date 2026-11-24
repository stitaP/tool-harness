/**
 * US01523: the vendor's own transportation, tracked as a small state machine.
 *
 * scheduled → dispatched → in_transit → delivered, and cancelled from scheduled or dispatched. Each change is kept with
 * its time so the purchase team can see where a delivery is. Only pickups booked as `vendor_transport` are tracked here;
 * company-fleet pickups follow the EV route instead (fleetPickup.ts, routes.ts).
 */
import type { ScheduledPickup } from "./fleetPickup.ts";

export type VendorTransportStatus = "scheduled" | "dispatched" | "in_transit" | "delivered" | "cancelled";
export interface VendorTransport { pickup: string; vendor: string; status: VendorTransportStatus; vehicleNote?: string; history: { status: VendorTransportStatus; at: string }[] }

const NEXT: Record<VendorTransportStatus, VendorTransportStatus[]> = {
  scheduled: ["dispatched", "cancelled"],
  dispatched: ["in_transit", "cancelled"],
  in_transit: ["delivered"],
  delivered: [],
  cancelled: [],
};

/** Start tracking a vendor-transport pickup. */
export function startVendorTransport(p: ScheduledPickup, at: string, vehicleNote?: string): VendorTransport {
  if (p.mode !== "vendor_transport") throw new Error(`${p.id} comes by the company fleet, not the vendor's transport`);
  if (p.status === "cancelled") throw new Error(`${p.id} is cancelled`);
  return { pickup: p.id, vendor: p.vendor, status: "scheduled", ...(vehicleNote ? { vehicleNote } : {}), history: [{ status: "scheduled", at }] };
}

/** The statuses this transport may move to now. */
export function nextStatuses(t: VendorTransport): VendorTransportStatus[] { return [...NEXT[t.status]]; }

/** Move the transport on; an illegal change throws and leaves it as it was. */
export function advanceVendorTransport(t: VendorTransport, status: VendorTransportStatus, at: string): VendorTransport {
  if (!NEXT[t.status].includes(status)) throw new Error(`${t.pickup}: cannot go from ${t.status} to ${status}`);
  return { ...t, status, history: [...t.history, { status, at }] };
}
