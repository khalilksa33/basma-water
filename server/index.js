import 'dotenv/config';
import { db } from './db.js';
import { migrateLatest } from './schema.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT || 3000);

await migrateLatest(db);
createApp(db).listen(port, () => console.log(`Basma Water running on :${port}`));
