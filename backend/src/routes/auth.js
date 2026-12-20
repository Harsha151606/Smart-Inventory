import { Router } from 'express';
import { pool } from '../db.js';
import { config } from '../config.js';
import {
  clearAuthCookies,
  ensureCsrfCookie,
  generateRandomToken,
  hashPassword,
  hashToken,
  issueAccessToken,
  needsPasswordRehash,
  readSession,
  requireAuth,
  requireRole,
  setAuthCookies,
  verifyDummyPassword,
  verifyPassword
} from '../security.js';
import { adminCreateUserSchema, loginSchema, parseBody, registerSchema } from '../validation.js';

export function createAuthRouter(authLimiter) {
  const router = Router();

  async function createSession(user, db = pool) {
    const rawRefresh = generateRandomToken(32);
    const refreshHash = hashToken(rawRefresh);
    const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400000);

    const { rows } = await db.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3) RETURNING id',
      [user.id, refreshHash, expiresAt.toISOString()]
    );
    return [issueAccessToken(user, rows[0].id), rawRefresh];
  }

  router.get('/csrf', (req, res) => {
    const token = ensureCsrfCookie(req, res);
    res.json({ csrfToken: token });
  });

  router.get('/status', async (req, res, next) => {
    try {
      ensureCsrfCookie(req, res);
      const user = await readSession(req);
      const needsBootstrap = !user && !(await pool.query('SELECT 1 FROM users LIMIT 1')).rowCount;
      res.json({
        user,
        canRefresh: !user && Boolean(req.cookies?.refresh_token),
        needsBootstrap,
        registrationOpen: needsBootstrap || config.allowPublicRegistration
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/register', authLimiter, async (req, res, next) => {
    try {
      const data = parseBody(registerSchema, req, res);
      if (!data) return;

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Only one transaction may decide who creates the first admin.
        await client.query('SELECT pg_advisory_xact_lock(90422)');
        const hasUsers = (await client.query('SELECT 1 FROM users LIMIT 1')).rowCount > 0;
        if (hasUsers && !config.allowPublicRegistration) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Registration is closed. Contact your administrator.' });
        }
        const pwHash = await hashPassword(data.password);
        const { rows: [user] } = await client.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
           RETURNING id, name, email, role, created_at`,
          [data.name, data.email, pwHash, hasUsers ? 'staff' : 'admin']
        );
        const tokens = await createSession(user, client);
        await client.query('COMMIT');
        setAuthCookies(res, ...tokens);
        ensureCsrfCookie(req, res);
        return res.status(201).json({ user });
      } catch (err) {
        await client.query('ROLLBACK');
        if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    try {
      const data = parseBody(loginSchema, req, res);
      if (!data) return;

      const userRes = await pool.query(
        'SELECT id, name, email, password_hash, role, failed_login_attempts, locked_until FROM users WHERE email = $1',
        [data.email]
      );
      const user = userRes.rows[0];

      if (!user) {
        await verifyDummyPassword(data.password);
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        return res.status(423).json({
          error: 'Account temporarily locked due to repeated failed attempts. Try again later.'
        });
      }

      const valid = await verifyPassword(user.password_hash, data.password);
      if (!valid) {
        await pool.query(
          `UPDATE users SET failed_login_attempts = failed_login_attempts + 1,
             locked_until = CASE WHEN failed_login_attempts + 1 >= $1
               THEN NOW() + $2 * INTERVAL '1 minute' ELSE NULL END WHERE id = $3`,
          [config.maxFailedLogins, config.lockoutMinutes, user.id]
        );
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      let updatedHash = user.password_hash;
      if (needsPasswordRehash(user.password_hash)) {
        updatedHash = await hashPassword(data.password);
      }

      await pool.query(
        'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, password_hash = $1 WHERE id = $2',
        [updatedHash, user.id]
      );

      setAuthCookies(res, ...await createSession(user));
      ensureCsrfCookie(req, res);

      return res.json({
        user: { id: user.id, name: user.name, email: user.email, role: user.role }
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/refresh', async (req, res, next) => {
    try {
      const rawRefresh = req.cookies?.refresh_token;
      if (!rawRefresh) {
        return res.status(401).json({ error: 'Refresh token missing' });
      }
      const tokenHash = hashToken(rawRefresh);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tokRes = await client.query(
          `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked, u.name, u.email, u.role
           FROM refresh_tokens rt
           JOIN users u ON u.id = rt.user_id
           WHERE rt.token_hash = $1
           FOR UPDATE`,
          [tokenHash]
        );
        const row = tokRes.rows[0];
        if (!row || row.revoked || new Date(row.expires_at).getTime() <= Date.now()) {
          await client.query('ROLLBACK');
          clearAuthCookies(res);
          return res.status(401).json({ error: 'Session expired. Please sign in again.' });
        }

        await client.query('UPDATE refresh_tokens SET revoked = TRUE WHERE id = $1', [row.id]);
        const user = { id: row.user_id, name: row.name, email: row.email, role: row.role };
        const tokens = await createSession(user, client);
        await client.query('COMMIT');
        setAuthCookies(res, ...tokens);
        ensureCsrfCookie(req, res);
        return res.json({ user });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawRefresh = req.cookies?.refresh_token;
      if (rawRefresh) {
        await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE token_hash = $1', [
          hashToken(rawRefresh)
        ]);
      }
      clearAuthCookies(res);
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout-all', requireAuth, async (req, res, next) => {
    try {
      await pool.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [req.user.id]);
      clearAuthCookies(res);
      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    ensureCsrfCookie(req, res);
    res.json({ user: req.user });
  });

  // Admin-only team management
  router.get('/users', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT id, name, email, role, created_at FROM users ORDER BY id ASC'
      );
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/users', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      const data = parseBody(adminCreateUserSchema, req, res);
      if (!data) return;

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [data.email]);
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'Email already registered' });
      }

      const pwHash = await hashPassword(data.password);
      const { rows } = await pool.query(
        'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role, created_at',
        [data.name, data.email, pwHash, data.role]
      );
      return res.status(201).json(rows[0]);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
