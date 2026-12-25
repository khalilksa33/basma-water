import mongoose from 'mongoose';

const { Schema, model } = mongoose;

// Every collection can hold sample (demo) records; "Clear sample data" deletes exactly these.
mongoose.plugin((schema) => { schema.add({ sample: { type: Boolean, index: true, sparse: true } }); });
const ObjectId = Schema.Types.ObjectId;
const money = { type: Number, default: 0 };

const UserSchema = new Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true },
  password_hash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'driver'], default: 'driver' },
  active: { type: Boolean, default: true },
  // driver profile
  vehicle: String, // e.g. "Hilux — أ ب ج 1234"
  area: String, // districts usually covered
  joined_on: String,
  notes: String,
  created_at: String,
});

const CustomerSchema = new Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, index: true },
  // home (منزل) or company (شركة / منشأة); pre-filled from the name, editable
  type: { type: String, enum: ['home', 'company'], default: 'home', index: true },
  district: String,
  address: String,
  map_url: String,
  empties_held: { type: Number, default: 0 },
  // prepaid gallons left from coupon booklets (كوبونات)
  coupons: { type: Number, default: 0 },
  // usual driver: new orders for this customer go to him automatically
  driver: { type: ObjectId, ref: 'User', index: true },
  // special prices for this customer (e.g. companies, mosques)
  prices: [{ _id: false, product: { type: ObjectId, ref: 'Product' }, price: Number }],
  notes: String,
  created_at: String,
});

const ProductSchema = new Schema({
  sku: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  unit_price: money,
  unit_cost: money,
  returnable: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  size: String, // e.g. "18.9 لتر"
  description: String,
  // photo, resized in the browser; served from /api/public/products/:id/image
  image: { type: Buffer, select: false },
  image_type: String,
  image_v: String,
});

const OrderItemSchema = new Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  name: String,
  qty: { type: Number, required: true },
  unit_price: money,
  unit_cost: money,
  line_total: money,
  returnable: { type: Boolean, default: false },
  coupon_qty: { type: Number, default: 0 }, // units paid with prepaid coupons
});

const OrderSchema = new Schema({
  number: { type: String, required: true, unique: true },
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  source: { type: String, enum: ['phone', 'whatsapp', 'web', 'walkin', 'excel', 'subscription'], default: 'phone' },
  status: { type: String, enum: ['new', 'assigned', 'delivered', 'cancelled'], default: 'new', index: true },
  driver: { type: ObjectId, ref: 'User', index: true },
  scheduled_for: String,
  delivered_on: { type: String, index: true },
  delivered_at: String,
  total: money,
  empties_collected: { type: Number, default: 0 },
  coupons_used: { type: Number, default: 0 },
  subscription: { type: ObjectId, ref: 'Subscription', index: true },
  bundle_request: { type: ObjectId, ref: 'Bundle' }, // offer the customer asked for (sold on delivery)
  // delivery time the customer picked (ideas from Abar): as soon as possible or a part of the day
  slot: { type: String, enum: ['asap', 'morning', 'afternoon', 'evening'] },
  pay_with: { type: String, enum: ['cash', 'transfer'] },
  // water sent to a mosque as a donation (the customer is the donor)
  deliver_to: {
    kind: { type: String, enum: ['mosque'] },
    name: String, district: String, map_url: String,
  },
  assigned_at: String,
  departed_at: String, // driver tapped "on my way"
  rating: { stars: Number, comment: String, at: String },
  notes: String,
  items: [OrderItemSchema],
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

const PaymentSchema = new Schema({
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  order: { type: ObjectId, ref: 'Order', index: true },
  amount: money,
  method: { type: String, enum: ['cash', 'transfer'], required: true },
  reference: String,
  received_by: { type: ObjectId, ref: 'User' },
  paid_on: { type: String, index: true },
  settled_at: String,
  created_at: String,
});

const StockMovementSchema = new Schema({
  product: { type: ObjectId, ref: 'Product', required: true, index: true },
  qty: { type: Number, required: true },
  type: { type: String, enum: ['opening', 'purchase', 'sale', 'adjust'], required: true },
  ref: { type: ObjectId, index: true },
  note: String,
  created_at: String,
});

const PurchaseSchema = new Schema({
  supplier: String,
  date: { type: String, required: true },
  total: money,
  note: String,
  items: [{ product: { type: ObjectId, ref: 'Product' }, name: String, qty: Number, unit_cost: Number }],
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

const ExpenseSchema = new Schema({
  date: { type: String, required: true, index: true },
  category: { type: String, required: true },
  amount: money,
  note: String,
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

// Offers like Al Manhal's: a booklet of N coupons (+ free gallons) for a fixed price
const BundleSchema = new Schema({
  name: { type: String, required: true, trim: true },
  name_en: String,
  coupons: { type: Number, required: true },
  free_bottles: { type: Number, default: 0 },
  price: money,
  public: { type: Boolean, default: true }, // shown on the public order page
  active: { type: Boolean, default: true },
  created_at: String,
});

// Coupon ledger: + sale/adjust, − use; customer.coupons is the running total
const CouponEntrySchema = new Schema({
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  qty: { type: Number, required: true },
  type: { type: String, enum: ['sale', 'use', 'adjust'], required: true },
  amount: money, // SAR billed to the customer (sales only)
  bundle: { type: ObjectId, ref: 'Bundle' },
  order: { type: ObjectId, ref: 'Order', index: true },
  date: { type: String, index: true },
  note: String,
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

// Regular delivery: every N days the system creates an order
const SubscriptionSchema = new Schema({
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  product: { type: ObjectId, ref: 'Product', required: true },
  qty: { type: Number, required: true },
  every_days: { type: Number, required: true },
  next_date: { type: String, index: true },
  status: { type: String, enum: ['pending', 'active', 'paused', 'cancelled'], default: 'active', index: true },
  source: { type: String, enum: ['admin', 'web'], default: 'admin' },
  driver: { type: ObjectId, ref: 'User' },
  last_order_on: String,
  notes: String,
  created_at: String,
});

const SettingSchema = new Schema({ key: { type: String, unique: true }, value: String });
const CounterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });

export const User = model('User', UserSchema);
// What a driver loaded into his van on a day and what he brought back (checked against his deliveries)
const VanLoadSchema = new Schema({
  driver: { type: ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  items: [{ _id: false, product: { type: ObjectId, ref: 'Product' }, loaded: { type: Number, default: 0 }, returned: { type: Number, default: 0 } }],
  note: String,
  updated_by: { type: ObjectId, ref: 'User' },
  updated_at: String,
});
VanLoadSchema.index({ driver: 1, date: 1 }, { unique: true });

export const Customer = model('Customer', CustomerSchema);
export const VanLoad = model('VanLoad', VanLoadSchema);
export const Product = model('Product', ProductSchema);
export const Order = model('Order', OrderSchema);
export const Payment = model('Payment', PaymentSchema);
export const StockMovement = model('StockMovement', StockMovementSchema);
export const Purchase = model('Purchase', PurchaseSchema);
export const Expense = model('Expense', ExpenseSchema);
export const Bundle = model('Bundle', BundleSchema);
export const CouponEntry = model('CouponEntry', CouponEntrySchema);
export const Subscription = model('Subscription', SubscriptionSchema);
export const Setting = model('Setting', SettingSchema);
export const Counter = model('Counter', CounterSchema);

export const DEFAULT_SETTINGS = {
  credit_yellow_days: '7', credit_orange_days: '14', credit_red_days: '30', low_stock: '5',
};

export async function ensureSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true });
  }
}
