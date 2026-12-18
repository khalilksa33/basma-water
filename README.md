# Basma Water — orders, drivers & debts

A small web app that replaces the Excel workbook used to run a Riyadh water-delivery business:
orders from phone / WhatsApp / the website, a driver app for deliveries and cash, customer balances
with credit aging, stock, purchases, expenses and daily profit.

Arabic, right-to-left, built for phones. See [`docs/MVP.md`](docs/MVP.md) for the data model and screens.

## Stack (MERN)

- **M**ongoDB 7 + Mongoose — single-node replica set, so deliveries, payments and stock change together in one transaction
- **E**xpress 4 on **N**ode.js 22
- **R**eact 18 + Vite
- Auth: phone + password, bcrypt, JWT in an httpOnly cookie; roles `admin` and `driver`
- Docker Compose for production (`mongo` + `app`)

## Routes

| Path | Who | What |
|---|---|---|
| `/` | public | order form → creates an order with source `web` |
| `/login` | staff | sign in |
| `/admin/*` | admin | dashboard, orders, customers, debts, cash hand-over, stock, purchases, expenses, reports, users |
| `/driver/*` | driver | today's deliveries, deliver (qty, empties, cash/transfer/credit), cash held |

## Run locally

```bash
docker run -d --name basma-mongo -p 27017:27017 mongo:7 --replSet rs0
docker exec basma-mongo mongosh --quiet --eval "rs.initiate()"
npm install
echo "MONGO_URL=mongodb://127.0.0.1:27017/basma?directConnection=true" > .env
npm run create-admin -- "Your Name" 05XXXXXXXX "a-strong-password"
npm run dev        # API on :3000, client on :5173
TEST_MONGO_URL="mongodb://127.0.0.1:27017/basma_test?directConnection=true" npm test   # drops basma_test
```

## Import the Excel workbook

The workbook holds real customer data, so it and its export stay out of Git (`private/` is ignored).

```bash
python3 tools/extract_excel.py workbook.xlsx private/import.json   # needs openpyxl
```

Then upload `import.json` in the app (المستخدمون ← استيراد بيانات الإكسل), or run
`npm run import -- private/import.json`. Re-running never duplicates anything.

## Deploy to a VPS (Ubuntu + Docker)

`deploy/install.sh` installs or updates the app on a server that may already host other sites:

```bash
curl -fsSL <url>/install.sh | sudo DOMAIN=basmawater.net CERT_EMAIL=you@example.com bash
```

It installs Docker if needed, builds the image, starts MongoDB (not exposed on any host port),
runs the test suite against a throwaway database, starts the app on `127.0.0.1:3100`, adds one
nginx site for `DOMAIN` (only after `nginx -t` passes; other sites are untouched), gets a
Let's Encrypt certificate and asks for the first admin account. Rerun it to update.

## Roadmap

- Phase 2: subscriptions, pre-paid gallon packs (25/50/100/500), offers
- Phase 3: loyalty points, WhatsApp Business API, ZATCA e-invoicing through an approved provider
