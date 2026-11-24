# Owner requirements (added 2026-11-18)

The owner's own requirements, given while reviewing the first draft board. They add to the Systems Plan and win where the two differ.
Every section needs detailed requirements: the build must not go easy on any feature, including dashboards and workflows that
the chatbot starts or triggers.

## Marketing website, shop front and chatbot
- A chatbot captures all orders and refunds. It runs on a small open-source LLM that is capable of that work.
- The front end presents many of the cookies trending in the market worldwide.
- Our special searches include millet cookies: Ragi Chocolate cookie, Butterscotch Millets cookie, Mango Malt cookie, and so on.
- The website must be as creative as https://human-md.ai — inspired by its look and feel, never copying its text, logo, images or name.
  The harness measures the reference first (`site look https://human-md.ai --out <site dir>`), and the framework choice and brand
  colour follow that look.

## CRM, sales pipeline and customer records
- Every section has detailed requirements: leads, retailers, distributors, follow-ups and the sales pipeline.
- Dashboards for each area.
- Workflows that the chatbot starts or triggers (for example an order or refund captured in chat starts the matching CRM and ERP workflow).

## Vendor onboarding and bidding
- A stock-exchange-style bidding system for raw materials (live bids, not only sealed quotations).
- Vendors build their own profile.
- A test upload page where vendors upload the test reports for the raw materials they supply.
- Scheduled pickup of supplies, or the vendor's own transportation.
- Transportation arranged through the company's EV fleet.

## Payments
- The owner wants the company's own payment system instead of Razorpay ("create my own Razorpay").

## Fleet tracking and routes
- Map-based tracking of every vehicle.
- Maps must be free and must not be Google Maps (Google only if it is free).

## Where it runs (decided 2026-11-19)
- Develop and run everything locally on the owner's Mac first (16 GB RAM, shared with the local model). Deployment is decided later.
- Every service runs on localhost with seed or test data; no public hosting, live payments or real customer data until the owner approves deployment.
- Prefer light services that fit beside the local model; each epic says how to start and stop its part locally.

## Open questions
- What licence does the Reserve Bank of India require to run an in-house payment gateway (payment aggregator), and can a company accept UPI payments directly into its own bank account without one?
- Which small open-source LLM can run an order and refund chatbot reliably on modest hardware, with tool calls into the order system?
- Which free map tiles and libraries (OpenStreetMap, MapLibre, Leaflet) work with Traccar for live vehicle tracking in India, and what are their usage limits?
- Which open-source software can run a live reverse auction (stock-exchange-style bidding) for raw-material suppliers next to ERPNext?
- Which cookies are trending worldwide this year, and which millet cookies are sold in India?
- Should a refund the chatbot captures wait for a person's approval before money is returned?
