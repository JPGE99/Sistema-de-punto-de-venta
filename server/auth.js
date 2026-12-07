// Registra el inicio y cierre de sesión y valida los permisos por rol.

import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';

import { derive } from '../passwords.js';
import { demo, get, run } from './database.js';
import { check, fail } from './validation.js';

// ============================================================
// COOKIES Y PERMISOS
// ============================================================

const hash = (token) => createHash('sha256').update(token).digest('hex');

const cookieName = demo ? 'mesa_session' : '__Host-mesa_session';
const tokenFrom = (req) =>
  req.headers.cookie
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookieName + '='))
    ?.split('=')[1] || '';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: !demo,
  path: '/',
};

const attempts = new Map();

// El rol administrador tiene acceso a todas las rutas protegidas.
export const permit =
  (...roles) =>
  (req, res, next) => {
    if (req.user.role !== 'admin' && !roles.includes(req.user.role))
      fail(403, 'Tu rol no tiene permiso para esta acción.');
    next();
  };

// ============================================================
// RUTAS DE SESIÓN
// ============================================================

export function registerAuthRoutes(app) {
  // Limita los intentos por IP y guarda únicamente el hash del token de sesión.
  app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    check(
      typeof username === 'string' &&
        username.length <= 60 &&
        typeof password === 'string' &&
        password.length <= 200,
      'Credenciales inválidas.',
    );
    const now = Date.now();
    for (const [key, entry] of attempts)
      if (entry.until <= now) attempts.delete(key);
    const entry = attempts.get(req.ip) || { count: 0, until: now + 60000 };
    if (entry.count >= 12)
      fail(429, 'Demasiados intentos. Intenta de nuevo en un minuto.');
    entry.count++;
    attempts.set(req.ip, entry);
    const user = get(
      'SELECT * FROM users WHERE username=?',
      username.trim().toLowerCase(),
    );
    const [salt, expected] = user
      ? user.password.split(':')
      : ['invalid', '0'.repeat(128)];
    if (
      !timingSafeEqual(derive(password, salt), Buffer.from(expected, 'hex')) ||
      !user
    )
      fail(401, 'Usuario o contraseña incorrectos.');
    const token = randomBytes(32).toString('hex');
    run(
      'DELETE FROM sessions WHERE expires<=? OR token=?',
      now,
      hash(tokenFrom(req)),
    );
    run(
      'INSERT INTO sessions VALUES(?,?,?)',
      hash(token),
      user.id,
      now + 12 * 3600000,
    );
    res
      .cookie(cookieName, token, { ...cookieOptions, maxAge: 12 * 3600000 })
      .json({ name: user.name, role: user.role });
  });
  // Las rutas registradas después de este middleware requieren una sesión vigente.
  app.use('/api', (req, res, next) => {
    req.user = get(
      'SELECT u.id,u.name,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?',
      hash(tokenFrom(req)),
      Date.now(),
    );
    if (!req.user)
      return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    next();
  });
  app.get('/api/me', (req, res) => res.json(req.user));
  app.post('/api/logout', (req, res) => {
    run('DELETE FROM sessions WHERE token=?', hash(tokenFrom(req)));
    res.clearCookie(cookieName, cookieOptions).json({});
  });
}
