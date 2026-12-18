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

## Deploy

### CI and image

Every push to `main` runs the API tests against MongoDB 7 in GitHub Actions and, if they pass,
publishes `ghcr.io/khalilksa33/basma-water:latest` (and `:sha-<commit>`).
Make the package public once (GitHub → Packages → basma-water → Package settings → Change visibility),
or pass `GHCR_TOKEN` (a `read:packages` token) to the deploy script.

### Kubernetes (production: single-node kubeadm cluster)

On the control-plane node:

```bash
curl -fsSL https://raw.githubusercontent.com/khalilksa33/basma-water/main/deploy/k8s/deploy.sh | sudo bash
```

Everything goes into the `basma` namespace: MongoDB as a StatefulSet (single-node replica set, no
external exposure), the app as a Deployment, and an Ingress for `basmawater.net` and `www.` on the
cluster's existing IngressClass, with a cert-manager certificate when a ClusterIssuer exists. The
script reads the cluster to pick the IngressClass, StorageClass and ClusterIssuer (override with
`INGRESS_CLASS=`, `STORAGE_CLASS=`, `CLUSTER_ISSUER=`); with no default StorageClass it creates a
local volume at `/var/lib/basma-water/mongo`. It refuses to take over a host another Ingress serves,
runs the test suite as a Job against a throwaway database before rolling out, and asks for the first
admin account. Rerun it after each push to update.

### Plain Docker server

`deploy/install.sh` does the same with Docker Compose and host nginx — only for servers that are
not Kubernetes nodes (it refuses to run on one).

## Roadmap

- Phase 2: subscriptions, pre-paid gallon packs (25/50/100/500), offers
- Phase 3: loyalty points, WhatsApp Business API, ZATCA e-invoicing through an approved provider
