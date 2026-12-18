// Single source of truth for the database schema. Run with `npm run migrate`.
const money = (t, name) => t.decimal(name, 12, 2).notNullable().defaultTo(0);

const migrations = {
  '001_initial': {
    async up(knex) {
      await knex.schema.createTable('users', (t) => {
        t.increments('id');
        t.string('name', 100).notNullable();
        t.string('phone', 20).notNullable().unique();
        t.string('password_hash', 100).notNullable();
        t.enu('role', ['admin', 'driver']).notNullable().defaultTo('driver');
        t.boolean('active').notNullable().defaultTo(true);
        t.string('created_at', 19);
      });
      await knex.schema.createTable('customers', (t) => {
        t.increments('id');
        t.string('code', 20).notNullable().unique();
        t.string('name', 120).notNullable();
        t.string('phone', 20).index();
        t.string('district', 120);
        t.string('address', 255);
        t.string('map_url', 500);
        t.integer('empties_held').notNullable().defaultTo(0);
        t.text('notes');
        t.string('created_at', 19);
      });
      await knex.schema.createTable('products', (t) => {
        t.increments('id');
        t.string('sku', 20).notNullable().unique();
        t.string('name', 120).notNullable();
        money(t, 'unit_price');
        money(t, 'unit_cost');
        t.boolean('returnable').notNullable().defaultTo(false);
        t.boolean('active').notNullable().defaultTo(true);
      });
      await knex.schema.createTable('orders', (t) => {
        t.increments('id');
        t.string('number', 20).notNullable().unique();
        t.integer('customer_id').unsigned().notNullable().references('customers.id');
        t.enu('source', ['phone', 'whatsapp', 'web', 'walkin', 'excel']).notNullable().defaultTo('phone');
        t.enu('status', ['new', 'assigned', 'delivered', 'cancelled']).notNullable().defaultTo('new');
        t.integer('driver_id').unsigned().references('users.id');
        t.string('scheduled_for', 10);
        t.string('delivered_on', 10).index();
        t.string('delivered_at', 19);
        money(t, 'total');
        t.integer('empties_collected').notNullable().defaultTo(0);
        t.text('notes');
        t.integer('created_by').unsigned().references('users.id');
        t.string('created_at', 19);
        t.index(['status', 'scheduled_for']);
      });
      await knex.schema.createTable('order_items', (t) => {
        t.increments('id');
        t.integer('order_id').unsigned().notNullable().references('orders.id').onDelete('CASCADE');
        t.integer('product_id').unsigned().notNullable().references('products.id');
        t.integer('qty').notNullable();
        money(t, 'unit_price');
        money(t, 'unit_cost');
        money(t, 'line_total');
      });
      await knex.schema.createTable('payments', (t) => {
        t.increments('id');
        t.integer('customer_id').unsigned().notNullable().references('customers.id');
        t.integer('order_id').unsigned().references('orders.id');
        money(t, 'amount');
        t.enu('method', ['cash', 'transfer']).notNullable();
        t.string('reference', 100);
        t.integer('received_by').unsigned().references('users.id');
        t.string('paid_on', 10).index();
        t.string('settled_at', 19);
        t.string('created_at', 19);
      });
      await knex.schema.createTable('stock_movements', (t) => {
        t.increments('id');
        t.integer('product_id').unsigned().notNullable().references('products.id');
        t.integer('qty').notNullable();
        t.enu('type', ['opening', 'purchase', 'sale', 'adjust']).notNullable();
        t.integer('ref_id');
        t.string('note', 255);
        t.string('created_at', 19);
      });
      await knex.schema.createTable('purchases', (t) => {
        t.increments('id');
        t.string('supplier', 120);
        t.string('date', 10).notNullable();
        money(t, 'total');
        t.string('note', 255);
        t.integer('created_by').unsigned().references('users.id');
        t.string('created_at', 19);
      });
      await knex.schema.createTable('purchase_items', (t) => {
        t.increments('id');
        t.integer('purchase_id').unsigned().notNullable().references('purchases.id').onDelete('CASCADE');
        t.integer('product_id').unsigned().notNullable().references('products.id');
        t.integer('qty').notNullable();
        money(t, 'unit_cost');
      });
      await knex.schema.createTable('expenses', (t) => {
        t.increments('id');
        t.string('date', 10).notNullable().index();
        t.string('category', 60).notNullable();
        money(t, 'amount');
        t.string('note', 255);
        t.integer('created_by').unsigned().references('users.id');
        t.string('created_at', 19);
      });
      await knex.schema.createTable('settings', (t) => {
        t.string('key', 60).primary();
        t.string('value', 255);
      });
      await knex('settings').insert([
        { key: 'credit_yellow_days', value: '7' },
        { key: 'credit_orange_days', value: '14' },
        { key: 'credit_red_days', value: '30' },
        { key: 'low_stock', value: '5' },
      ]);
    },
    async down(knex) {
      for (const t of ['settings', 'expenses', 'purchase_items', 'purchases', 'stock_movements',
        'payments', 'order_items', 'orders', 'products', 'customers', 'users']) {
        await knex.schema.dropTableIfExists(t);
      }
    },
  },
};

export const migrationSource = {
  getMigrations: async () => Object.keys(migrations),
  getMigrationName: (m) => m,
  getMigration: async (m) => migrations[m],
};

export function migrateLatest(knex) {
  return knex.migrate.latest({ migrationSource });
}
