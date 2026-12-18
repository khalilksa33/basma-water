import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { HttpError } from './util.js';
import { User } from './models.js';

const COOKIE = 'basma_session';

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s && process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET is required in production');
  return s || 'dev-only-secret-change-me';
}

/** HTTPS=false when the site is served over plain HTTP (no certificate yet). */
export const httpsOnly = () => (process.env.HTTPS ? process.env.HTTPS === 'true' : process.env.NODE_ENV === 'production');

export const hashPassword = (pw) => bcrypt.hash(pw, 10);
export const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function setSession(res, user) {
  const token = jwt.sign({ id: user.id, role: user.role }, secret(), { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: httpsOnly(),
    maxAge: 30 * 24 * 3600 * 1000,
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE);
}

export async function loadUser(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    try {
      const { id } = jwt.verify(token, secret());
      if (mongoose.isValidObjectId(id)) {
        const u = await User.findOne({ _id: id, active: true }, 'name phone role').lean();
        if (u) req.user = { id: String(u._id), name: u.name, phone: u.phone, role: u.role };
      }
    } catch { /* invalid or expired token: treat as signed out */ }
  }
  next();
}

export const requireUser = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'سجّل الدخول أولًا')));

export const requireAdmin = (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'سجّل الدخول أولًا'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'هذه الصفحة للإدارة فقط'));
  next();
};
