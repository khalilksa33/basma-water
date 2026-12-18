import knexLib from 'knex';
import fs from 'node:fs';
import path from 'node:path';

export function makeConfig(env = process.env) {
  if (env.DB_CLIENT === 'mysql') {
    return {
      client: 'mysql2',
      connection: {
        host: env.DB_HOST || '127.0.0.1',
        port: Number(env.DB_PORT || 3306),
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME,
        charset: 'utf8mb4',
        decimalNumbers: true,
        dateStrings: true,
      },
      pool: { min: 0, max: 5 },
    };
  }
  const file = env.SQLITE_FILE || path.resolve('data/dev.sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  return {
    client: 'better-sqlite3',
    connection: { filename: file },
    useNullAsDefault: true,
  };
}

export const db = knexLib(makeConfig());
