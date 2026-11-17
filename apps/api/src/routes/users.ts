import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { HttpError, idParam, parse } from '../validate';

// TODO(auth): replace open user creation with real sign-up (email/OAuth) + sessions.
export const users = Router();

const NewUser = z.object({
  email: z.string().email(),
  displayName: z.string().min(1),
  role: z.enum(['retailer', 'designer', 'admin']),
});

users.post('/', async (req, res) => {
  const body = parse(NewUser, req.body);
  const { rows } = await query(
    `INSERT INTO users (email, display_name, role) VALUES ($1, $2, $3) RETURNING *`,
    [body.email, body.displayName, body.role]
  );
  res.status(201).json(rows[0]);
});

users.get('/:id', async (req, res) => {
  const { rows } = await query(`SELECT * FROM users WHERE id = $1`, [idParam(req)]);
  if (!rows[0]) throw new HttpError(404, 'User not found');
  res.json(rows[0]);
});
