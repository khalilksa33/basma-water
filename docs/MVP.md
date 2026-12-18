# Basma Water — MVP data model and screens

Goal: replace the Excel workbook (نظام المبيعات والمشتريات والمخزون) with one system for
orders, customers, drivers, payments, debts and stock.

Stack: MERN — MongoDB (Mongoose), Express, React (Vite), Node.js. Arabic RTL, mobile-first. Order items are embedded in the order document; `id` columns below are MongoDB ObjectIds.
One Node app serves the API under `/api` and the React app for everything else.

## Phases

| Phase | Scope |
|---|---|
| **1 — MVP (this repo)** | Login and roles, customers, orders, driver app, payments and cash hand-over, debt aging, products and stock, purchases, expenses, dashboard, public order form, Excel import |
| 2 | Subscriptions (auto-created orders), pre-paid gallon packs (25/50/100/500), offers |
| 3 | Loyalty points, WhatsApp Business API (order intake, "نقاطي", debt reminders), ZATCA e-invoicing via an approved provider |

## Data model (phase 1)

```
users ─┐            customers ──< orders >── users (driver)
       │                │          │
       │                │          └──< order_items >── products ──< stock_movements
       │                └──< payments >── users (received_by)
       └──< expenses                            purchases ──< purchase_items >── products
```

### users
| column | type | notes |
|---|---|---|
| id | int PK | |
| name | string | |
| phone | string unique | login name |
| password_hash | string | bcrypt |
| role | enum `admin` \| `driver` | |
| active | bool | |

### customers
| column | type | notes |
|---|---|---|
| id | int PK | |
| code | string unique | keeps the Excel codes `s1…s92`; new ones continue the sequence |
| name | string | |
| phone | string, nullable, indexed | search key when an order comes in by phone/WhatsApp |
| district | string | الموقع / الحي |
| address, map_url | string | free text + Google Maps pin link |
| empties_held | int | empty gallons at the customer (delivered − collected) |
| notes | text | |
| created_at | datetime | |

Derived, not stored: total billed, total paid, balance, last order date, days since last order.

### products
| column | type | notes |
|---|---|---|
| id | int PK | |
| sku | string unique | P-001 … |
| name | string | |
| unit_price | decimal | default selling price |
| unit_cost | decimal | full unit cost (purchase + packing + transport + labour) used for profit |
| returnable | bool | gallons: track empties |
| active | bool | |

Stock on hand = sum of `stock_movements.qty`.

### orders
| column | type | notes |
|---|---|---|
| id | int PK | |
| number | string unique | `B-000123`; legacy Excel rows get `XL-…` |
| customer_id | FK | |
| source | enum `phone` `whatsapp` `web` `walkin` `excel` | |
| status | enum `new` `assigned` `delivered` `cancelled` | |
| driver_id | FK users, nullable | |
| scheduled_for | date | |
| delivered_at | datetime | |
| total | decimal | sum of items |
| empties_collected | int | recorded by driver |
| notes | text | |
| created_by, created_at | | |

### orders.items (embedded)
`product`, `name`, `qty`, `unit_price`, `unit_cost` (snapshot for profit), `line_total`, `returnable`.

### payments
| column | type | notes |
|---|---|---|
| id | int PK | |
| customer_id | FK | |
| order_id | FK nullable | payment on delivery, or a later payment against the balance |
| amount | decimal | |
| method | enum `cash` `transfer` | |
| reference | string | transfer number / bank |
| received_by | FK users | driver or admin |
| settled_at | datetime nullable | when a driver's cash was handed to the office (null = still with the driver) |
| created_at | datetime | |

### stock_movements
`product_id`, `qty` (+in / −out), `type` (`opening` `purchase` `sale` `adjust`), `ref_id`, `created_at`.
A delivered order writes `sale` rows; cancelling it reverses them.

### purchases
`supplier`, `date`, `total`, `items[]` (embedded: `product`, `name`, `qty`, `unit_cost`).

### expenses
`date`, `category`, `amount`, `note`, `created_by`.

### settings
key/value: credit thresholds (default 7 / 14 / 30 days), low-stock level (default 5).

## Screens

### Admin (web, works on phone)
1. **Login**
2. **Dashboard** — today's and month's sales, gross profit, cash with drivers, transfers, total debt, stock alerts, top customers, oldest debts
3. **Orders** — list by status/date/driver; **New order** (search customer by phone or name, or add new; items; driver; date); **Order detail** (assign driver, mark delivered, cancel, record payment)
4. **Customers** — searchable list with balance and days since last order; **Customer profile** (details, statement of orders and payments, record payment, empties)
5. **Debts** — customers with a balance, sorted oldest first, yellow/orange/red by days, call/WhatsApp buttons
6. **Products & stock** — prices, costs, stock on hand, adjustments
7. **Purchases** — record supplier deliveries (adds stock)
8. **Expenses** — daily expense entry
9. **Cash hand-over** — cash each driver is holding; mark as received
10. **Users** — add admins and drivers

### Driver (phone)
1. **My deliveries** — today's assigned orders with call / WhatsApp / map buttons
2. **Delivery** — confirm quantities, payment (cash / transfer / credit), empties collected → delivered
3. **My cash** — cash collected and not yet handed over

### Public
1. **Order form** at `/` — name, phone, district, product, quantity → creates an order with source `web`

## Excel import

The admin import screen (or `npm run import -- path/to/import.json`) loads the JSON produced from the workbook:
customers (codes kept), products with prices and unit costs, and every sales row as a delivered order
from source `excel` with its payment (none recorded in the workbook, so all three show as debt).
The import file holds real customer data and is **never committed** (`private/` is git-ignored).

Known data issues carried over from the workbook:
- No opening stock or purchases were entered, so Al Manhal stock starts at −220. Enter an adjustment once counted.
- Invoice numbers were blank; imported orders are numbered `XL-1…`.
- Carton price is 3.5 SAR in the inventory sheet; the cost sheet showed 10. The import uses 3.5.
