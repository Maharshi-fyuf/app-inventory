# Core Inventory

Odoo × Indus Hackathon, Round 1. A browser-only inventory demo built with HTML, CSS and JavaScript. No account or backend is needed.

## Run the demo

From the repository root, run `cd inventory-app`, then `python -m http.server 8000` (or use any static HTTP server). Open <http://localhost:8000>, then select **Open demo**. A local HTTP server keeps browser storage available across the app's pages.

## Walk through stock movements

Start with a fresh browser profile or a fresh local origin to see the seed data.

1. Review the seeded products on **Stock**. CoreBoard 512 Bus starts at 80 units.
2. In **Receipts**, validate the seeded SupplierCo order. CoreBoard increases by 20 to 100.
3. In **Deliveries**, create an order for a fictional customer with 5 units of CoreBoard. Validate it. CoreBoard decreases to 95.
4. Confirm the receipt and delivery appear as IN and OUT on **Move History**.

Dashboard, stock, warehouse settings and movement history read the current browser's data. Ready orders don't change stock until validated.

## Scope and limitations

- This is a single-browser prototype, not a multi-user inventory service. No backend, account, access control, or cross-device sync.
- Stock and movement history are stored in `localStorage`; the demo session is stored in `sessionStorage`. History is a local activity log, not a tamper-proof audit trail.
- Don't enter real stock or customer details. To remove any demo data or credentials entered on an older build, clear site storage for that browser origin after saving any local inventory you want to keep.

## Regression check

From `inventory-app`, run `node --test tests/demo-flow.test.cjs` (Node 18+). The test runs the same data functions used by the pages and checks credential-free entry and a sample receipt/delivery flow.
