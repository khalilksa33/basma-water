import 'dotenv/config';
import { connect } from './db.js';
import { createApp } from './app.js';
import { runSubscriptions } from './services.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

await connect();
createApp().listen(port, host, () => console.log(`Basma Water running on ${host}:${port}`));

// Create orders for due subscriptions on start and every hour (each run is idempotent).
async function tick() {
  try {
    const r = await runSubscriptions();
    if (r.created) console.log(`subscriptions: ${r.created} order(s) created`);
  } catch (e) { console.error('subscriptions run failed:', e.message); }
}
if (process.env.SUBSCRIPTIONS_AUTO !== 'off') {
  setTimeout(tick, 15_000);
  setInterval(tick, 60 * 60 * 1000).unref();
}
