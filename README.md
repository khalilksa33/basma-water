# Basma Water — orders, drivers & debts

A small web app that replaces the Excel workbook used to run a Riyadh water-delivery business:
orders from phone / WhatsApp / the website, a driver app for deliveries and cash, customer balances
with credit aging, stock, purchases, expenses and daily profit.

Arabic, right-to-left, built for phones. See [`docs/MVP.md`](docs/MVP.md) for the data model and screens.

## Stack

- Node.js 20+ / Express, Knex — MySQL in production, SQLite for local development
- React 18 + Vite
- Auth: phone + password, bcrypt, JWT in an httpOnly cookie; roles `admin` and `driver`

## Routes

| Path | Who | What |
|---|---|---|
| `/` | public | order form → creates an order with source `web` |
| `/login` | staff | sign in |
| `/admin/*` | admin | dashboard, orders, customers, debts, cash hand-over, stock, purchases, expenses, reports, users |
| `/driver/*` | driver | today's deliveries, deliver (qty, empties, cash/transfer/credit), cash held |

## Run locally

```bash
npm install
npm run create-admin -- "Your Name" 05XXXXXXXX "a-strong-password"
npm run dev        # API on :3000, client on :5173
npm test
```

## Import the Excel workbook

The workbook holds real customer data, so it and its export stay out of Git (`private/` is ignored).

```bash
python3 tools/extract_excel.py workbook.xlsx private/import.json   # needs openpyxl
npm run import -- private/import.json                              # safe to re-run
```

## Deploy (Hostinger Node.js hosting)

1. Create a MySQL database in hPanel.
2. Create a Node.js app from this repo: build command `npm run build`, start command `npm start`, Node 20+.
3. Set the environment variables from `.env.example` (`JWT_SECRET`, `DB_*`, `NODE_ENV=production`).
4. The app creates its tables on start. Then run `npm run create-admin` and the import once.

## Roadmap

- Phase 2: subscriptions, pre-paid gallon packs (25/50/100/500), offers
- Phase 3: loyalty points, WhatsApp Business API, ZATCA e-invoicing through an approved provider
