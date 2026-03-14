# Core Inventory
### Odoo × Indus Hackathon — Round 1 Submission

A lightweight, fully client-side Inventory Management System built with vanilla HTML, CSS, and JavaScript. No backend required — all data persists in the browser via `localStorage`.

---

## 🚀 How to Run

1. Clone or download this repository
2. Open `index.html` in any modern browser
3. Register a new account (or use the demo)
4. Start tracking stock!

> **No installation, no server, no dependencies.**

---

## ✨ Features

| Feature | Description |
|---|---|
| **Auth** | Register/Login with input validation and session storage |
| **Dashboard** | Live overview of operations, stock value, and recent moves |
| **Receipts** | Create incoming goods orders, validate to add stock |
| **Deliveries** | Create outgoing shipments, validate to deduct stock |
| **Stock View** | Real-time on-hand quantities and stock value per product |
| **Move History** | Full audit log of every IN/OUT movement |
| **Warehouse** | Configure warehouse details and sub-locations |

---

## 🏗 Architecture

```
inventory-app/
├── index.html      — Login / Register
├── dashboard.html  — Overview & stats
├── stock.html      — Product stock view
├── receipts.html   — Incoming goods
├── delivery.html   — Outgoing shipments
├── history.html    — Move audit log
├── warehouse.html  — Settings
├── style.css       — All shared styles (CSS variables theming)
├── app.js          — All data logic + localStorage CRUD
└── sidebar.js      — Shared sidebar component
```

**Data Layer:** All data (users, products, receipts, deliveries, move history) is stored as JSON in `localStorage`. The `app.js` file acts as a mini-database with typed CRUD functions.

---

## 🎯 Design Decisions

- **No backend** → Zero setup time, runs anywhere, judges can open directly
- **Validation** → Every form has real-time field validation with error messages
- **Dynamic data** → Stock numbers update live on every receipt/delivery validation
- **Two-step workflow** → Create → Validate (mirrors real Odoo behavior)
- **Audit trail** → Every stock change is logged in Move History

---

## 👥 Team

Built during the Odoo × Indus University Hackathon (8-hour sprint).

---

## 📋 Git Workflow Used

```bash
git init
git add .
git commit -m "feat: initial project setup"
# After each feature:
git add .
git commit -m "feat: add receipt validation logic"
git commit -m "feat: add delivery page with stock check"
git commit -m "style: polish dashboard stats cards"
```
