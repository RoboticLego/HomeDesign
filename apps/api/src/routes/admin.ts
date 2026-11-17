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

// ------------------------------------------------------------------ money

// Headline numbers for the admin overview.
admin.get('/finance/summary', async (_req, res) => {
  const { rows } = await query(
    `SELECT
       (SELECT coalesce(sum(platform_fee), 0) FROM payments WHERE status = 'captured')      AS commission_earned,
       (SELECT coalesce(sum(amount), 0) FROM payments WHERE status = 'captured')            AS fees_collected,
       (SELECT coalesce(sum(designer_amount), 0) FROM payments WHERE status = 'captured' AND payout_status = 'due') AS payouts_due,
       (SELECT count(*)::int FROM payments WHERE status = 'refunded' AND payout_status = 'paid') AS refunded_after_payout,
       (SELECT count(*)::int FROM payments WHERE status = 'failed')                          AS failed_payments,
       (SELECT count(*)::int FROM designer_subscriptions WHERE status IN ('active', 'trialing')) AS active_subscriptions,
       (SELECT count(*)::int FROM designer_subscriptions WHERE status = 'past_due')          AS past_due_subscriptions`
  );
  res.json(rows[0]);
});

admin.get('/payments', async (req, res) => {
  const status = parse(z.enum(['all', 'created', 'captured', 'failed', 'refunded']).default('all'), req.query.status);
  const { rows } = await query(
    `SELECT pay.id, pay.status, pay.amount, pay.platform_fee, pay.designer_amount, pay.currency, pay.provider,
            pay.provider_order_id, pay.capture_id, pay.payout_status, pay.payout_reference, pay.paid_out_at,
            pay.created_at, pay.updated_at, b.title AS brief_title,
            r.display_name AS retailer_name, r.email AS retailer_email,
            d.display_name AS designer_name, d.email AS designer_email
       FROM payments pay
       JOIN proposals p ON p.id = pay.proposal_id JOIN briefs b ON b.id = p.brief_id
       JOIN users r ON r.id = pay.payer_id JOIN users d ON d.id = pay.designer_id
      WHERE ($1 = 'all' OR pay.status = $1)
      ORDER BY pay.updated_at DESC LIMIT 300`,
    [status]
  );
  res.json(rows);
});

admin.get('/subscriptions', async (_req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.plan, s.status, s.current_period_end, s.provider, s.provider_subscription_id, s.created_at, s.updated_at,
            u.display_name AS designer_name, u.email AS designer_email, dp.studio_name
       FROM designer_subscriptions s JOIN users u ON u.id = s.designer_id
       LEFT JOIN designer_profiles dp ON dp.user_id = s.designer_id
      ORDER BY (s.status IN ('active', 'trialing', 'past_due')) DESC, s.updated_at DESC
      LIMIT 300`
  );
  res.json(rows);
});

// One row per designer with money owed.
admin.get('/payouts', async (_req, res) => {
  const { rows } = await query(
    `SELECT u.id AS designer_id, u.display_name AS designer_name, u.email AS designer_email,
            dp.studio_name, dp.payout_email,
            count(*)::int AS payment_count, sum(pay.designer_amount) AS amount_due, min(pay.currency) AS currency,
            json_agg(json_build_object('id', pay.id, 'amount', pay.designer_amount, 'brief', b.title, 'capturedAt', pay.updated_at)
                     ORDER BY pay.updated_at) AS items
       FROM payments pay
       JOIN users u ON u.id = pay.designer_id
       LEFT JOIN designer_profiles dp ON dp.user_id = u.id
       JOIN proposals p ON p.id = pay.proposal_id JOIN briefs b ON b.id = p.brief_id
      WHERE pay.status = 'captured' AND pay.payout_status = 'due'
      GROUP BY u.id, dp.studio_name, dp.payout_email
      ORDER BY min(pay.updated_at)`
  );
  res.json(rows);
});

// Record that the admin sent the designer their money (e.g. a PayPal transfer).
admin.post('/payouts/:id/mark-paid', async (req, res) => {
  const reviewer = requireRole(req, 'admin');
  const designerId = idParam(req);
  const { reference, paymentIds } = parse(
    z.object({ reference: z.string().trim().min(3).max(120), paymentIds: z.array(z.string().uuid()).min(1).max(500) }),
    req.body
  );
  const { rows } = await query(
    `UPDATE payments SET payout_status = 'paid', payout_reference = $3, paid_out_at = now(), paid_out_by = $4
      WHERE designer_id = $1 AND id = ANY($2::uuid[]) AND status = 'captured' AND payout_status = 'due'
      RETURNING designer_amount, currency`,
    [designerId, paymentIds, reference, reviewer.id]
  );
  // Payments already paid (or refunded) are skipped; the response says how many were marked.
  if (!rows.length) throw new HttpError(409, 'Those payments are not waiting for a payout');
  const total = rows.reduce((s, r) => s + Number(r.designer_amount), 0);
  const d = await query(`SELECT email, display_name FROM users WHERE id = $1`, [designerId]);
  if (d.rows[0]) {
    sendMail(
      d.rows[0].email,
      'Your ShopDesign payout has been sent',
      `Hi ${d.rows[0].display_name},\n\nWe've sent you ${total.toFixed(2)} ${rows[0].currency} for ${rows.length} design fee${rows.length === 1 ? '' : 's'}.\nReference: ${reference}`
    ).catch(() => {});
  }
  res.json({ paid: rows.length, requested: paymentIds.length, total });
});

// ------------------------------------------------------------------ users: account, usage and money

const USER_STATS = `
  SELECT u.id, u.email, u.display_name, u.role, u.created_at, u.email_verified_at IS NOT NULL AS email_verified,
         u.totp_enabled_at IS NOT NULL AS totp_enabled, u.google_sub IS NOT NULL AS google_linked,
         u.suspended_at, u.suspended_reason,
         (SELECT max(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_active_at,
         dp.verification_status AS designer_status, dp.studio_name, rp.business_name,
         (SELECT count(*)::int FROM shops WHERE owner_id = u.id) AS shops,
         (SELECT count(*)::int FROM briefs b JOIN shops s ON s.id = b.shop_id WHERE s.owner_id = u.id) AS briefs,
         (SELECT count(*)::int FROM proposals WHERE designer_id = u.id) AS proposals_sent,
         (SELECT count(*)::int FROM proposals WHERE designer_id = u.id AND status = 'accepted') AS proposals_won,
         (SELECT count(*)::int FROM notes WHERE author_id = u.id) AS messages,
         (SELECT status FROM designer_subscriptions ds WHERE ds.designer_id = u.id
           ORDER BY (status IN ('active','trialing','past_due')) DESC, created_at DESC LIMIT 1) AS subscription_status,
         (SELECT plan FROM designer_subscriptions ds WHERE ds.designer_id = u.id
           ORDER BY (status IN ('active','trialing','past_due')) DESC, created_at DESC LIMIT 1) AS subscription_plan,
         (SELECT coalesce(sum(amount), 0) FROM payments WHERE payer_id = u.id AND status = 'captured') AS paid_total,
         (SELECT coalesce(sum(designer_amount), 0) FROM payments WHERE designer_id = u.id AND status = 'captured') AS earned_total,
         (SELECT coalesce(sum(designer_amount), 0) FROM payments WHERE designer_id = u.id AND status = 'captured' AND payout_status = 'due') AS payout_due
    FROM users u
    LEFT JOIN designer_profiles dp ON dp.user_id = u.id
    LEFT JOIN retailer_profiles rp ON rp.user_id = u.id`;

admin.get('/users', async (req, res) => {
  const f = parse(
    z.object({
      role: z.enum(['all', 'retailer', 'designer', 'admin']).default('all'),
      q: z.string().trim().max(100).optional(),
      status: z.enum(['all', 'active', 'suspended']).default('all'),
    }),
    req.query
  );
  const { rows } = await query(
    `${USER_STATS}
      WHERE ($1 = 'all' OR u.role::text = $1)
        AND ($2::text IS NULL OR u.email ILIKE '%' || $2 || '%' OR u.display_name ILIKE '%' || $2 || '%'
             OR dp.studio_name ILIKE '%' || $2 || '%' OR rp.business_name ILIKE '%' || $2 || '%')
        AND ($3 = 'all' OR ($3 = 'suspended') = (u.suspended_at IS NOT NULL))
      ORDER BY u.created_at DESC
      LIMIT 500`,
    [f.role, f.q || null, f.status]
  );
  res.json(rows);
});

admin.get('/users/:id', async (req, res) => {
  const id = idParam(req);
  const { rows } = await query(`${USER_STATS} WHERE u.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'User not found');
  const [shopsRes, briefsRes, proposalsRes, paymentsRes, subsRes] = await Promise.all([
    query(`SELECT id, name, shop_type, created_at FROM shops WHERE owner_id = $1 ORDER BY created_at DESC`, [id]),
    query(`SELECT b.id, b.title, b.status, b.created_at FROM briefs b JOIN shops s ON s.id = b.shop_id WHERE s.owner_id = $1 ORDER BY b.created_at DESC LIMIT 50`, [id]),
    query(`SELECT p.id, p.status, p.quote_usd, p.created_at, b.title AS brief_title FROM proposals p JOIN briefs b ON b.id = p.brief_id WHERE p.designer_id = $1 ORDER BY p.created_at DESC LIMIT 50`, [id]),
    query(
      `SELECT pay.id, pay.status, pay.amount, pay.designer_amount, pay.payout_status, pay.updated_at, b.title AS brief_title,
              CASE WHEN pay.payer_id = $1 THEN 'paid' ELSE 'earned' END AS direction
         FROM payments pay JOIN proposals p ON p.id = pay.proposal_id JOIN briefs b ON b.id = p.brief_id
        WHERE pay.payer_id = $1 OR pay.designer_id = $1 ORDER BY pay.updated_at DESC LIMIT 50`,
      [id]
    ),
    query(`SELECT id, plan, status, current_period_end, created_at FROM designer_subscriptions WHERE designer_id = $1 ORDER BY created_at DESC`, [id]),
  ]);
  res.json({
    user: rows[0],
    shops: shopsRes.rows,
    briefs: briefsRes.rows,
    proposals: proposalsRes.rows,
    payments: paymentsRes.rows,
    subscriptions: subsRes.rows,
  });
});

admin.post('/users/:id/suspend', async (req, res) => {
  const me = requireRole(req, 'admin');
  const id = idParam(req);
  if (id === me.id) throw new HttpError(400, "You can't suspend your own account");
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
  const { rowCount } = await query(
    `UPDATE users SET suspended_at = now(), suspended_reason = $2 WHERE id = $1 AND suspended_at IS NULL`,
    [id, reason]
  );
  if (!rowCount) throw new HttpError(409, 'User not found or already suspended');
  await query(`DELETE FROM sessions WHERE user_id = $1`, [id]); // sign out everywhere now
  res.json({ ok: true });
});

admin.post('/users/:id/reactivate', async (req, res) => {
  const { rowCount } = await query(
    `UPDATE users SET suspended_at = NULL, suspended_reason = NULL WHERE id = $1 AND suspended_at IS NOT NULL`,
    [idParam(req)]
  );
  if (!rowCount) throw new HttpError(409, 'User not found or not suspended');
  res.json({ ok: true });
});
