import type { Request } from 'express';

// Gateway-neutral interface. PayPal implements it today; an Alipay provider
// (Alipay+ / Alipay Global, RSA-signed requests) can implement the same shape
// and be selected with PAYMENT_PROVIDER=alipay.

export type SubscriptionState = 'pending' | 'active' | 'past_due' | 'canceled';

export interface ProviderSubscription {
  id: string;
  state: SubscriptionState;
  providerPlanId: string;
  customId: string | null;       // our user id
  currentPeriodEnd: Date | null;
}

export interface ProviderCapture {
  completed: boolean;
  captureId: string | null;
  amount: string | null;
  currency: string | null;
  customId: string | null;       // our payment id
}

export interface WebhookEvent {
  id: string;
  type: string;
  resource: any;
  raw: unknown;
}

export interface PaymentProvider {
  readonly name: string;
  readonly configured: boolean;

  createSubscription(args: {
    providerPlanId: string;
    userId: string;
    email: string;
    returnUrl: string;
    cancelUrl: string;
  }): Promise<{ id: string; approveUrl: string }>;
  getSubscription(id: string): Promise<ProviderSubscription>;
  cancelSubscription(id: string, reason: string): Promise<void>;

  createOrder(args: {
    paymentId: string;
    amount: string;
    currency: string;
    description: string;
    returnUrl: string;
    cancelUrl: string;
  }): Promise<{ id: string; approveUrl: string }>;
  captureOrder(orderId: string): Promise<ProviderCapture>;

  /** Returns the event if the request is authentic, otherwise null. */
  verifyWebhook(req: Request): Promise<WebhookEvent | null>;
}
