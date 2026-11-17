import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { appUrl } from '../mailer';
import { requireRole } from '../auth/session';
import { COMMISSION_PERCENT, CURRENCY, findPlan, PLANS, splitFee } from '../payments/plans';
import { paypal } from '../payments/paypal';
import type { PaymentProvider } from '../payments/provider';
import { HttpError, idParam, parse } from '../validate';

export const payments = Router();

const provider: PaymentProvider = paypal; // PAYMENT_PROVIDER switch goes here once Alipay exists

function requireProvider() {
  if (!provider.configured) throw new HttpError(503, 'Payments are not set up yet. Please try again later.');
}

payments.get('/config', (_req, res) => {
  res.json({
    provider: provider.name,
    enabled: provider.configured,
    currency: CURRENCY,
    commissionPercent: COMMISSION_PERCENT,
    plans: PLANS.map(({ paypalPlanId, ...p }) => ({ ...p, available: provider.configured && Boolean(paypalPlanId) })),
  });
});

// ------------------------------------------------------------------ designer subscription

async function currentSubscription(userId: string) {
  const { rows } = await query(
    `SELECT id, plan, status, current_period_end, provider, provider_subscription_id, created_at
       FROM designer_subscriptions WHERE designer_id = $1
      ORDER BY (status IN ('active','trialing','past_due')) DESC, created_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] ?? null;
}

async function applyProviderSubscription(subscriptionId: string, expectedUserId?: string) {
  const sub = await provider.getSubscription(subscriptionId);
  if (expectedUserId && sub.customId !== expectedUserId) throw new HttpError(403, 'This subscription belongs to another account');
  const plan = PLANS.find((p) => p.paypalPlanId === sub.providerPlanId);
  const { rows } = await query(
    `UPDATE designer_subscriptions
        SET status = $2, current_period_end = $3, plan = coalesce($4, plan), updated_at = now()
      WHERE provider = $5 AND provider_subscription_id = $1
      RETURNING id, plan, status, current_period_end, provider, provider_subscription_id, created_at`,
    [subscriptionId, sub.state, sub.currentPeriodEnd, plan?.key ?? null, provider.name]
  );
  return rows[0] ?? null;
}

payments.get('/subscription', async (req, res) => {
  const user = requireRole(req, 'designer');
  res.json({ subscription: await currentSubscription(user.id) });
});

payments.post('/subscription', async (req, res) => {
  const user = requireRole(req, 'designer');
  const { plan: planKey } = parse(z.object({ plan: z.enum(['starter', 'pro']) }), req.body);

  const { rows } = await query(`SELECT verification_status FROM designer_profiles WHERE user_id = $1`, [user.id]);
  if (rows[0]?.verification_status !== 'approved') {
    throw new HttpError(403, 'Your designer account must be verified before you can subscribe.');
  }
  requireProvider();
  const existing = await currentSubscription(user.id);
  if (existing && ['active', 'trialing', 'past_due'].includes(existing.status)) {
    throw new HttpError(409, 'You already have a subscription. Cancel it before choosing a different plan.');
  }
  const plan = findPlan(planKey);
  if (!plan?.paypalPlanId) throw new HttpError(503, 'This plan is not available yet.');

  const created = await provider.createSubscription({
    providerPlanId: plan.paypalPlanId,
    userId: user.id,
    email: user.email,
    returnUrl: appUrl('/billing/return?type=subscription'),
    cancelUrl: appUrl('/billing?canceled=1'),
  });
  await query(
    `INSERT INTO designer_subscriptions (designer_id, plan, status, provider, provider_subscription_id)
     VALUES ($1, $2, 'pending', $3, $4)`,
    [user.id, plan.key, provider.name, created.id]
  );
  res.json({ approveUrl: created.approveUrl });
});

// Called when PayPal redirects the designer back (?subscription_id=...).
payments.post('/subscription/confirm', async (req, res) => {
  const user = requireRole(req, 'designer');
  requireProvider();
  const { subscriptionId } = parse(z.object({ subscriptionId: z.string().min(3).max(64) }), req.body);
  const sub = await applyProviderSubscription(subscriptionId, user.id);
  if (!sub) throw new HttpError(404, 'Subscription not found');
  res.json({ subscription: sub });
});

payments.post('/subscription/cancel', async (req, res) => {
  const user = requireRole(req, 'designer');
  requireProvider();
  const sub = await currentSubscription(user.id);
  if (!sub || !['active', 'trialing', 'past_due', 'pending'].includes(sub.status)) {
    throw new HttpError(404, 'No subscription to cancel');
  }
  await provider.cancelSubscription(sub.provider_subscription_id, 'Canceled by designer on ShopDesign');
  await query(`UPDATE designer_subscriptions SET status = 'canceled', updated_at = now() WHERE id = $1`, [sub.id]);
  res.json({ subscription: await currentSubscription(user.id) });
});

// ------------------------------------------------------------------ retailer: pay accepted design fee

payments.get('/due', async (req, res) => {
  const user = requireRole(req, 'retailer');
  const { rows } = await query(
    `SELECT p.id AS proposal_id, p.summary, p.quote_usd, b.title AS brief_title, s.name AS shop_name,
            u.display_name AS designer_name,
            (SELECT json_build_object('status', pay.status, 'amount', pay.amount, 'updatedAt', pay.updated_at)
               FROM payments pay WHERE pay.proposal_id = p.id
              ORDER BY (pay.status = 'captured') DESC, pay.updated_at DESC LIMIT 1) AS payment
       FROM proposals p
       JOIN briefs b ON b.id = p.brief_id
       JOIN shops s ON s.id = b.shop_id
       JOIN users u ON u.id = p.designer_id
      WHERE s.owner_id = $1 AND p.status = 'accepted'
      ORDER BY p.created_at DESC`,
    [user.id]
  );
  res.json(rows);
});

payments.post('/proposals/:id/checkout', async (req, res) => {
  const user = requireRole(req, 'retailer');
  requireProvider();
  const proposalId = idParam(req);
  const { rows } = await query(
    `SELECT p.id, p.designer_id, p.quote_usd, b.title
       FROM proposals p JOIN briefs b ON b.id = p.brief_id JOIN shops s ON s.id = b.shop_id
      WHERE p.id = $1 AND s.owner_id = $2 AND p.status = 'accepted'`,
    [proposalId, user.id]
  );
  const prop = rows[0];
  if (!prop) throw new HttpError(404, 'Accepted proposal not found');
  const amount = Number(prop.quote_usd);
  if (!(amount > 0)) throw new HttpError(409, 'This proposal has no quote to pay');
  const paid = await query(`SELECT 1 FROM payments WHERE proposal_id = $1 AND status = 'captured'`, [proposalId]);
  if (paid.rowCount) throw new HttpError(409, 'This proposal has already been paid');

  const { platformFee, designerAmount } = splitFee(amount);
  const ins = await query(
    `INSERT INTO payments (payer_id, proposal_id, designer_id, provider, amount, currency, platform_fee, designer_amount)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [user.id, proposalId, prop.designer_id, provider.name, amount, CURRENCY, platformFee, designerAmount]
  );
  const paymentId = ins.rows[0].id;
  try {
    const order = await provider.createOrder({
      paymentId,
      amount: amount.toFixed(2),
      currency: CURRENCY,
      description: `ShopDesign design fee: ${prop.title}`,
      returnUrl: appUrl('/billing/return?type=order'),
      cancelUrl: appUrl('/billing?canceled=1'),
    });
    await query(`UPDATE payments SET provider_order_id = $2, updated_at = now() WHERE id = $1`, [paymentId, order.id]);
    res.json({ approveUrl: order.approveUrl });
  } catch (err) {
    await query(`UPDATE payments SET status = 'failed', updated_at = now() WHERE id = $1`, [paymentId]);
    throw err;
  }
});

async function recordCapture(orderId: string, expectedPayerId?: string) {
  const { rows } = await query(`SELECT * FROM payments WHERE provider = $1 AND provider_order_id = $2`, [provider.name, orderId]);
  const pay = rows[0];
  if (!pay) throw new HttpError(404, 'Payment not found');
  if (expectedPayerId && pay.payer_id !== expectedPayerId) throw new HttpError(403, 'This payment belongs to another account');
  if (pay.status === 'captured') return pay;

  const cap = await provider.captureOrder(orderId);
  // Never trust the redirect alone: the captured amount must match what we charged.
  const amountOk = cap.amount != null && Number(cap.amount) === Number(pay.amount) && cap.currency === pay.currency && cap.customId === pay.id;
  const status = cap.completed && amountOk ? 'captured' : 'failed';
  if (cap.completed && !amountOk) console.error('[payments] capture mismatch', { paymentId: pay.id, cap });
  const upd = await query(
    `UPDATE payments SET status = $2, capture_id = $3, updated_at = now(),
            payout_status = CASE WHEN $2 = 'captured' THEN 'due' ELSE payout_status END
      WHERE id = $1 AND status <> 'captured' RETURNING *`,
    [pay.id, status, cap.captureId]
  );
  return upd.rows[0] ?? pay;
}

// Called when PayPal redirects the retailer back (?token=<orderId>).
payments.post('/orders/confirm', async (req, res) => {
  const user = requireRole(req, 'retailer');
  requireProvider();
  const { orderId } = parse(z.object({ orderId: z.string().min(3).max(64) }), req.body);
  const pay = await recordCapture(orderId, user.id);
  if (pay.status !== 'captured') throw new HttpError(402, 'The payment did not go through. No money was taken.');
  res.json({ payment: { id: pay.id, status: pay.status, amount: pay.amount, currency: pay.currency } });
});

// ------------------------------------------------------------------ designer earnings

payments.get('/earnings', async (req, res) => {
  const user = requireRole(req, 'designer');
  const { rows } = await query(
    `SELECT pay.id, pay.amount, pay.platform_fee, pay.designer_amount, pay.currency, pay.status, pay.payout_status,
            pay.paid_out_at, pay.updated_at, b.title AS brief_title
       FROM payments pay JOIN proposals p ON p.id = pay.proposal_id JOIN briefs b ON b.id = p.brief_id
      WHERE pay.designer_id = $1 AND pay.status IN ('captured', 'refunded')
      ORDER BY pay.updated_at DESC`,
    [user.id]
  );
  const profile = await query(`SELECT payout_email FROM designer_profiles WHERE user_id = $1`, [user.id]);
  res.json({ payoutEmail: profile.rows[0]?.payout_email ?? null, payments: rows });
});

payments.put('/payout-email', async (req, res) => {
  const user = requireRole(req, 'designer');
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email().max(254) }), req.body);
  await query(`UPDATE designer_profiles SET payout_email = $2 WHERE user_id = $1`, [user.id, email]);
  res.json({ payoutEmail: email });
});

// ------------------------------------------------------------------ PayPal webhook

payments.post('/paypal/webhook', async (req, res) => {
  const event = await paypal.verifyWebhook(req);
  if (!event) return void res.status(400).json({ error: 'Invalid signature' });

  const ins = await query(
    `INSERT INTO payment_events (provider, event_id, event_type, payload) VALUES ('paypal', $1, $2, $3)
     ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    [event.id, event.type, event.raw]
  );
  if (!ins.rowCount) return void res.json({ ok: true, duplicate: true });

  const r = event.resource;
  switch (event.type) {
    case 'BILLING.SUBSCRIPTION.ACTIVATED':
    case 'BILLING.SUBSCRIPTION.UPDATED':
    case 'BILLING.SUBSCRIPTION.SUSPENDED':
    case 'BILLING.SUBSCRIPTION.CANCELLED':
    case 'BILLING.SUBSCRIPTION.EXPIRED':
    case 'BILLING.SUBSCRIPTION.PAYMENT.FAILED':
      await applyProviderSubscription(r.id);
      break;
    case 'PAYMENT.SALE.COMPLETED': // recurring charge; billing_agreement_id is the subscription id
      if (r.billing_agreement_id) await applyProviderSubscription(r.billing_agreement_id);
      break;
    case 'CHECKOUT.ORDER.APPROVED': // payer approved but never came back to our site
      await recordCapture(r.id).catch((err) => console.error('[payments] webhook capture failed', err));
      break;
    case 'PAYMENT.CAPTURE.REFUNDED':
    case 'PAYMENT.CAPTURE.REVERSED': {
      const captureId = r.links?.find((l: any) => l.rel === 'up')?.href?.split('/').pop() ?? r.id;
      // A refund cancels a payout that hasn't happened yet. If the designer was
      // already paid, payout_status stays 'paid' and the admin page flags it.
      await query(
        `UPDATE payments SET status = 'refunded', updated_at = now(),
                payout_status = CASE WHEN payout_status = 'due' THEN 'not_due' ELSE payout_status END
          WHERE capture_id = $1`,
        [captureId]
      );
      break;
    }
  }
  res.json({ ok: true });
});
