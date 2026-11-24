# Payment system: licence status and decision (US01525)

## Decision (2026-11-22): direct UPI, no gateway

- The owner chose **free direct UPI into the company bank account** (US0176): each order gets a UPI payment link
  with the exact amount and the order reference; payments are matched from the bank statement CSV, or marked paid by
  hand; refunds are sent from the bank app after a person approves them. Code: `src/modules/upi.ts`,
  `src/modules/statement.ts`; settings: `config/payments/upi.json` (the UPI ID is TODO_OWNER).
- Why: cookie orders are mostly under ₹2,000, where UPI merchant payments carry no fee (from 15 Oct 2026 a 0.4% fee
  applies only above ₹2,000); a gateway such as Razorpay charges a 2% platform fee + 18% GST even on UPI.
- The company collects only its **own** sales, so it is not a payment aggregator and the ₹15/25 crore net-worth rule
  does not apply to it (to be confirmed with the bank or CA). A gateway can be added later as another provider.

## Earlier notes

- The owner wants the company's **own payment system instead of Razorpay** (owner requirements, 2026-11-18).
- Until the licence position and the bank set-up below are confirmed, the in-house gateway runs **in test mode only**
  (`src/modules/payments.ts`, `TestGateway`): no real money moves. This also follows the owner rule that nothing goes
  live — no live payments, no real customer data — until the owner approves deployment.
- Razorpay cards were dropped from the board in the re-plan of 2026-11-22 (US0164, US0173).

## What the RBI requires (to be confirmed with a professional)

- An entity that runs a **payment aggregator** (collecting payments on behalf of merchants and settling to them) needs
  RBI authorisation under the *Master Direction on Regulation of Payment Aggregators* (15 Sep 2025, updated 11 Nov 2026).
- A non-bank applicant needs a minimum net worth of **₹15 crore** when it applies and **₹25 crore** by the end of the
  third financial year after authorisation.
- Collecting payment for the company's **own** sales straight into its own bank account (a bank-issued merchant UPI ID
  or QR) is how many small sellers take UPI without an aggregator. Whether this fits Oat & Ember's set-up must be
  confirmed with the bank and a chartered accountant; it is **not** decided here.

Sources: [RBI Master Direction on Regulation of Payment Aggregators](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12896),
[RBI notification](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12896&Mode=0).

## Owner inputs still needed (TODO_OWNER)

| Input | Status |
| --- | --- |
| Bank or CA confirms own-sales direct UPI needs no aggregator authorisation | pending |
| Business current account and merchant UPI ID (goes in config/payments/upi.json) | pending |
| Approval to deploy (go live) | pending |

## Readiness checklist

The checklist lives in code (`READINESS` in `src/modules/payments.ts`); `canGoLive()` stays false until every item is
done. Items: licence, bank UPI, reconciliation with ERPNext, refund approval by a person, no card data stored, owner
deployment approval.
