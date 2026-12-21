import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadUser, httpsOnly } from './auth.js';
import { apiRouter } from './api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({
    strictTransportSecurity: httpsOnly(),
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'"],
        upgradeInsecureRequests: httpsOnly() ? [] : null,
      },
    },
  }));
  const smallJson = express.json({ limit: '200kb' });
  const imageJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/import') return next();
    if (/^\/api\/products\/[a-f0-9]{24}\/image$/.test(req.path)) return imageJson(req, res, next);
    return smallJson(req, res, next);
  });
  app.use(cookieParser());
  app.use((req, res, next) => loadUser(req, res, next).catch(next));

  app.get('/api/health', (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ ok });
  });
  app.use('/api', apiRouter());
  app.use('/api', (_req, res) => res.status(404).json({ error: 'غير موجود' }));

  const dist = path.resolve(__dirname, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    if (err.name === 'CastError') status = 400;
    if (err.code === 11000) status = 409;
    if (status >= 500) console.error(err);
    const msg = status >= 500 ? 'حدث خطأ في الخادم' : err.code === 11000 ? 'القيمة مستخدمة مسبقًا' : err.message;
    res.status(status).json({ error: msg });
  });
  return app;
}
