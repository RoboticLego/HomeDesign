import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { sendMail } from '../mailer';
import { requireRole } from '../auth/session';
import { HttpError, idParam, parse } from '../validate';

export const admin = Router();

admin.use((req, _res, next) => {
  requireRole(req, 'admin');
  next();
});

admin.get('/designers', async (req, res) => {
  const status = parse(
    z.enum(['unverified', 'pending_review', 'approved', 'rejected']).default('pending_review'),
    req.query.status
  );
  const { rows } = await query(
    `SELECT dp.user_id, dp.legal_name, dp.studio_name, dp.country, dp.city, dp.verification_status,
            dp.submitted_at, u.email,
            (SELECT json_agg(c ORDER BY c.check_type) FROM (
               SELECT DISTINCT ON (check_type) check_type, status, summary
                 FROM verification_checks WHERE user_id = dp.user_id
                ORDER BY check_type, checked_at DESC) c) AS checks
       FROM designer_profiles dp JOIN users u ON u.id = dp.user_id
      WHERE dp.verification_status = $1
      ORDER BY dp.submitted_at NULLS LAST, dp.created_at
      LIMIT 200`,
    [status]
  );
  res.json(rows);
});

admin.get('/designers/:id', async (req, res) => {
  const id = idParam(req);
  const { rows } = await query(
    `SELECT dp.*, u.email, u.phone, u.display_name, u.email_verified_at, u.created_at AS account_created_at
       FROM designer_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1`,
    [id]
  );
  if (!rows[0]) throw new HttpError(404, 'Designer not found');
  const { domain_token: _t, ...profile } = rows[0];
  const checks = await query(
    `SELECT check_type, status, summary, detail, checked_at FROM verification_checks
      WHERE user_id = $1 ORDER BY checked_at DESC LIMIT 50`,
    [id]
  );
  res.json({ profile, checks: checks.rows });
});

admin.post('/designers/:id/decision', async (req, res) => {
  const reviewer = requireRole(req, 'admin');
  const id = idParam(req);
  const { decision, notes } = parse(
    z.object({ decision: z.enum(['approved', 'rejected']), notes: z.string().trim().max(2000).optional() }),
    req.body
  );
  if (decision === 'rejected' && !notes) throw new HttpError(400, 'Give the designer a reason when rejecting');
  const { rows } = await query(
    `UPDATE designer_profiles dp
        SET verification_status = $2, reviewed_by = $3, reviewed_at = now(), review_notes = $4
       FROM users u
      WHERE dp.user_id = $1 AND u.id = dp.user_id AND dp.verification_status = 'pending_review'
      RETURNING u.email, dp.legal_name`,
    [id, decision, reviewer.id, notes ?? null]
  );
  if (!rows[0]) throw new HttpError(409, 'Application not found or not waiting for review');
  await sendMail(
    rows[0].email,
    decision === 'approved' ? 'You are verified on ShopDesign' : 'Your ShopDesign application',
    decision === 'approved'
      ? `Hi ${rows[0].legal_name},\n\nYour designer account has been verified. You can now choose a plan and start sending proposals.`
      : `Hi ${rows[0].legal_name},\n\nWe couldn't verify your designer account this time.\n\nReason: ${notes}\n\nReply to this email if you have more documents to share.`
  );
  res.json({ ok: true });
});
