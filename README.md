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

### Kubernetes (production: the VPS's kubeadm cluster) — automatic

Each push to `main`: tests (GitHub-hosted) → image on GHCR → **deploy** job on the self-hosted runner
that lives on the VPS (label `basma-deploy`), which runs `deploy/apply.sh`: MongoDB
(`deploy/k8s/basma.yaml`, data in `/var/lib/basma-water/mongo`), the API tests as a Job with the new
image, and only then `deploy/k8s/app.yaml`. No inbound SSH is needed.

Public traffic reaches the app through the Caddy pod in the `lazeezgo` namespace (ports 80/443),
which proxies `basmawater.net` to `basma-app.basma.svc.cluster.local:80`.

**Runner lock-down** (this repository is public): `deploy/runner/install.sh` installs the runner as the
unprivileged user `basma-runner`; a job-started hook on the server refuses every job that is not a push
to `main` or a manual run (pull requests, including from forks, never run there); and its Kubernetes
access is a ServiceAccount limited to the `basma` namespace (no exec, no other namespaces).
Also keep *Settings → Actions → General → Approval for running fork pull request workflows* on
"Require approval for all external contributors".

Install / re-register the runner (token: *Settings → Actions → Runners → New self-hosted runner*):

```bash
curl -fsSL https://raw.githubusercontent.com/khalilksa33/basma-water/main/deploy/runner/install.sh | sudo bash -s -- <TOKEN>
```

Fallback: the manual workflow "Deploy over SSH (fallback)" deploys over SSH with the `VPS_SSH_KEY` and
`VPS_KNOWN_HOSTS` secrets.

First admin: open `/setup` (needs the setup code) or
`kubectl -n basma exec deploy/basma-app -- node server/scripts/create-admin.js "Name" 05XXXXXXXX 'password'`

### Plain Docker server

`deploy/install.sh` does the same with Docker Compose and host nginx — only for servers that are
not Kubernetes nodes (it refuses to run on one).

## Roadmap

- Phase 2: subscriptions, pre-paid gallon packs (25/50/100/500), offers
- Phase 3: loyalty points, WhatsApp Business API, ZATCA e-invoicing through an approved provider
