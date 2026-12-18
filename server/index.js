import 'dotenv/config';
import { connect } from './db.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

await connect();
createApp().listen(port, host, () => console.log(`Basma Water running on ${host}:${port}`));
