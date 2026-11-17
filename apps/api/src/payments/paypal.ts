import type { Request } from 'express';
import { HttpError } from '../validate';
import type { PaymentProvider, ProviderCapture, ProviderSubscription, SubscriptionState, WebhookEvent } from './provider';

// PayPal REST API v1 (subscriptions, webhooks) and v2 (checkout orders).
// PAYPAL_ENV=sandbox (default) or live.

const BASE =
  process.env.PAYPAL_API_BASE ?? // tests point this at a fake PayPal
  (process.env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
const CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET;
const WEBHOOK_ID = process.env.PAYPAL_WEBHOOK_ID;
const BRAND = 'ShopDesign';

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (!CLIENT_ID || !CLIENT_SECRET) throw new HttpError(503, 'PayPal is not configured');
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HttpError(502, `PayPal authentication failed (HTTP ${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

export async function paypalRequest<T = any>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    console.error(`[paypal] ${method} ${path} -> ${res.status}`, data?.name, data?.debug_id, data?.details);
    throw new HttpError(502, `PayPal request failed: ${data?.message ?? data?.name ?? res.status}`, { debugId: data?.debug_id });
  }
  return data as T;
}

function link(data: { links?: { rel: string; href: string }[] }, ...rels: string[]): string {
  const href = data.links?.find((l) => rels.includes(l.rel))?.href;
  if (!href) throw new HttpError(502, 'PayPal did not return an approval link');
  return href;
}

function mapSubscriptionStatus(status: string): SubscriptionState {
  switch (status) {
    case 'ACTIVE':
      return 'active';
    case 'SUSPENDED':
      return 'past_due';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'canceled';
    default:
      return 'pending'; // APPROVAL_PENDING, APPROVED
  }
}

export const paypal: PaymentProvider = {
  name: 'paypal',
  configured: Boolean(CLIENT_ID && CLIENT_SECRET),

  async createSubscription({ providerPlanId, userId, email, returnUrl, cancelUrl }) {
    const data = await paypalRequest('POST', '/v1/billing/subscriptions', {
      plan_id: providerPlanId,
      custom_id: userId,
      subscriber: { email_address: email },
      application_context: {
        brand_name: BRAND,
        user_action: 'SUBSCRIBE_NOW',
        shipping_preference: 'NO_SHIPPING',
        return_url: returnUrl,
        cancel_url: cancelUrl,
      },
    });
    return { id: data.id, approveUrl: link(data, 'approve') };
  },

  async getSubscription(id): Promise<ProviderSubscription> {
    const data = await paypalRequest('GET', `/v1/billing/subscriptions/${encodeURIComponent(id)}`);
    const next = data.billing_info?.next_billing_time;
    return {
      id: data.id,
      state: mapSubscriptionStatus(data.status),
      providerPlanId: data.plan_id,
      customId: data.custom_id ?? null,
      currentPeriodEnd: next ? new Date(next) : null,
    };
  },

  async cancelSubscription(id, reason) {
    await paypalRequest('POST', `/v1/billing/subscriptions/${encodeURIComponent(id)}/cancel`, { reason: reason.slice(0, 127) });
  },

  async createOrder({ paymentId, amount, currency, description, returnUrl, cancelUrl }) {
    const data = await paypalRequest(
      'POST',
      '/v2/checkout/orders',
      {
        intent: 'CAPTURE',
        purchase_units: [
          { reference_id: paymentId, custom_id: paymentId, description: description.slice(0, 127), amount: { currency_code: currency, value: amount } },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: BRAND,
              user_action: 'PAY_NOW',
              shipping_preference: 'NO_SHIPPING',
              return_url: returnUrl,
              cancel_url: cancelUrl,
            },
          },
        },
      },
      { 'PayPal-Request-Id': `order-${paymentId}` }
    );
    return { id: data.id, approveUrl: link(data, 'payer-action', 'approve') };
  },

  async captureOrder(orderId): Promise<ProviderCapture> {
    const data = await paypalRequest(
      'POST',
      `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
      {},
      { 'PayPal-Request-Id': `capture-${orderId}` } // retries return the same result
    );
    const unit = data.purchase_units?.[0];
    const capture = unit?.payments?.captures?.[0];
    return {
      completed: data.status === 'COMPLETED' && capture?.status === 'COMPLETED',
      captureId: capture?.id ?? null,
      amount: capture?.amount?.value ?? null,
      currency: capture?.amount?.currency_code ?? null,
      customId: capture?.custom_id ?? unit?.custom_id ?? null,
    };
  },

  async verifyWebhook(req: Request): Promise<WebhookEvent | null> {
    if (!WEBHOOK_ID) {
      console.warn('[paypal] PAYPAL_WEBHOOK_ID not set — ignoring webhook');
      return null;
    }
    const h = (name: string) => req.get(name) ?? '';
    const result = await paypalRequest<{ verification_status: string }>('POST', '/v1/notifications/verify-webhook-signature', {
      auth_algo: h('paypal-auth-algo'),
      cert_url: h('paypal-cert-url'),
      transmission_id: h('paypal-transmission-id'),
      transmission_sig: h('paypal-transmission-sig'),
      transmission_time: h('paypal-transmission-time'),
      webhook_id: WEBHOOK_ID,
      webhook_event: req.body,
    });
    if (result.verification_status !== 'SUCCESS') return null;
    return { id: req.body.id, type: req.body.event_type, resource: req.body.resource, raw: req.body };
  },
};
