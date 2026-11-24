"""US0161: sealed vendor quotations for raw materials, ending in a purchase order (ERPNext side).

A quotation request asks vendors for one sealed price each. Prices stay hidden until the request closes; then the lowest
price among qualified vendors wins and becomes a purchase order. Two qualified vendors at the same lowest price is a tie:
nothing is awarded until the owner decides. Field definitions: erpnext/vendor/doctype/*.json.
TODO_OWNER: vendor legal names, contacts and bank details; the raw materials, quantities and delivery windows; whether
pre-qualification is required (default: required).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class SupplierQuotation:
    supplier: str
    price_per_kg_inr: float
    prequalified: bool
    submitted_at: datetime


@dataclass
class QuotationRequest:
    id: str
    item: str
    quantity_kg: float
    closes_at: datetime
    require_prequalification: bool = True
    status: str = "Open"
    quotes: dict[str, SupplierQuotation] = field(default_factory=dict)
    award: dict | None = None

    def submit(self, supplier: str, price_per_kg_inr: float, *, prequalified: bool, now: datetime) -> None:
        """One sealed price per vendor, only while the request is open."""
        if self.status != "Open" or now >= self.closes_at:
            raise ValueError("quotes are closed for this request")
        if supplier in self.quotes:
            raise ValueError(f"{supplier} has already sent a sealed quote")
        if price_per_kg_inr <= 0:
            raise ValueError("price must be positive")
        self.quotes[supplier] = SupplierQuotation(supplier, price_per_kg_inr, prequalified, now)

    def visible_prices(self, now: datetime) -> dict[str, float]:
        """Sealed: no prices are shown until the request closes."""
        return {} if now < self.closes_at and self.status == "Open" else {s: q.price_per_kg_inr for s, q in self.quotes.items()}

    def close(self, now: datetime) -> str:
        """Close and pick the lowest qualified price; a tie at the lowest price waits for the owner."""
        if now < self.closes_at:
            raise ValueError("the request is still open")
        qualified = [q for q in self.quotes.values() if q.prequalified or not self.require_prequalification]
        if not qualified:
            self.status = "No qualified quote"
            return self.status
        low = min(q.price_per_kg_inr for q in qualified)
        winners = [q for q in qualified if q.price_per_kg_inr == low]
        if len(winners) > 1:
            self.status = "Tie - owner decision"
            return self.status
        w = winners[0]
        self.award = purchase_order(self, w)
        self.status = "Awarded"
        return self.status


def purchase_order(req: QuotationRequest, q: SupplierQuotation) -> dict:
    """The ERPNext Purchase Order made from the winning quote."""
    return {
        "doctype": "Purchase Order",
        "supplier": q.supplier,
        "quotation_request": req.id,
        "items": [{"item": req.item, "qty_kg": req.quantity_kg, "rate_inr": q.price_per_kg_inr,
                   "amount_inr": round(req.quantity_kg * q.price_per_kg_inr, 2)}],
        "status": "Draft",
    }


class Store:
    """In-memory records for tests and the local run (ERPNext holds them once it is installed)."""

    def __init__(self) -> None:
        self.requests: dict[str, QuotationRequest] = {}

    def create(self, req: QuotationRequest) -> QuotationRequest:
        if req.id in self.requests:
            raise ValueError(f"{req.id} exists")
        self.requests[req.id] = req
        return req

    def delete(self, request_id: str) -> None:
        """Remove a request with its quotes and any purchase order made from it."""
        self.requests.pop(request_id, None)
