# Customer shop app, payments and order updates

The customers' app is at **`/shop/`** on the console server (website and installable phone app in one). Customers browse
the cookies, fill a cart, check out with name, mobile and pincode, pay by UPI QR and follow the order on its own page.
No account is needed: the browser keeps each order's ID and a private access token ("My orders").

## Payment: how an order gets marked paid

| Way | Needs | What happens |
|---|---|---|
| **Paytm Dynamic QR** (best) | Paytm business account with Dynamic QR enabled by Paytm, `PAYTM_MID`, `PAYTM_MERCHANT_KEY` | Each order gets its own Paytm QR. The order page asks Paytm's Transaction Status API on Paytm's schedule (15–55 s) and when the customer taps "I have paid — check". `TXN_SUCCESS` for the **exact amount** marks the order paid with Paytm's transaction ID and bank reference. Paytm's S2S callback (`POST /api/paytm/callback`) is checked with the checksum and then confirmed with a status call. |
| **Payment screenshot** | nothing | The customer uploads the success screen. The local OCR (PaddleOCR PP-OCRv6 small, 31 MB, runs on this Mac) reads the UTR, amount and status. The claim is checked (amount = order total, success screen, UTR not used before, paid to our UPI ID) and waits in **Payments → Payment screenshots to check** (console) or **Finance → Payments** (team app). Finance confirms or rejects with a note. A screenshot alone never marks an order paid. |
| **Bank statement** | the day's CSV | Payments → Match the bank statement, as before. A matching line also settles an open screenshot claim. |

Without Paytm keys the shop shows the plain UPI QR of the UPI ID in **Settings** — put the Paytm business UPI ID there
and customers pay straight into the Paytm account; confirmation then comes from screenshots or the statement.

Paytm settings (environment, never in a file in the repo):
`PAYTM_MID`, `PAYTM_MERCHANT_KEY` (16 or 32 characters), `PAYTM_ENV=production` (default staging), `PAYTM_POS_ID`
(default `WEB_001`), `PAYTM_DISPLAY_NAME`, `PAYTM_HOST` (only to override the host). Set the S2S callback URL in the
Paytm dashboard to `https://<your domain>/api/paytm/callback`.

## Order updates (free first)

| Channel | Cost | Setup |
|---|---|---|
| Order page / installed app | free | always on |
| Telegram bot | free | create a bot with @BotFather; `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_NAME`. The order page shows "Get updates on Telegram". |
| Email | free | the customer adds an email; messages are queued in the outbox for the company mailbox (SMTP sender still to connect) |
| WhatsApp chat with the shop | free | `SHOP_WHATSAPP=<10-digit number>`: the order page shows "Chat with us on WhatsApp" (the customer starts the chat) |
| WhatsApp messages from us | **paid** (Meta charges per delivered message, ~₹0.12–0.15 utility in India) | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_ON=1` |

SMS costs money in India and is not used.

## One order ID across every team

Every order has one timeline (console order drawer → **Timeline**): placed, QR shown, screenshots, payment (UTR / Paytm
transaction), packed, out for delivery, delivered, tickets, refund requests and decisions, messages sent. The references
of each workflow (payment id, Paytm order ids, UTRs, screenshot claims, ticket ids, refund ids) are linked to the order
ID, and the customer sees the public part of the same timeline on their order page.

## OCR service

```
python3 -m venv services/utr-ocr/.venv && services/utr-ocr/.venv/bin/pip install onnxruntime pillow numpy
# models (PaddlePaddle on Hugging Face): PP-OCRv6_small_det_onnx and PP-OCRv6_small_rec_onnx -> services/utr-ocr/models/small_det|small_rec
services/utr-ocr/.venv/bin/python services/utr-ocr/ocr.py --serve 4511      # optional: keeps the models loaded (~140 ms a screenshot)
```
Without the service the server runs the script once per screenshot (about 2 s). Test: `node --test tests/utrOcr.test.ts`.
