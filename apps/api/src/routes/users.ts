import { Router } from 'express';
import { query } from '../db';
import { requireVerifiedUser } from '../auth/session';
import { HttpError, idParam } from '../validate';

// Accounts are created through /api/signup. This only lets people read their
// own record (or an admin read anyone's).
export const users = Router();

users.get('/:id', async (req, res) => {
  const me = requireVerifiedUser(req);
  const id = idParam(req);
  if (me.role !== 'admin' && me.id !== id) throw new HttpError(404, 'User not found');
  const { rows } = await query(
    `SELECT id, email, display_name, role, phone, email_verified_at, created_at FROM users WHERE id = $1`,
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'User not found');
  res.json(rows[0]);
});
