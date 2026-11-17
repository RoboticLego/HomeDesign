// Designer subscription plans. Prices are placeholders — change them here, then
// run `npm run paypal:setup -w @shopdesign/api` to create matching PayPal plans.

export interface Plan {
  key: 'starter' | 'pro';
  name: string;
  priceUsd: number;
  trialDays: number;
  /** New proposals allowed per calendar month (UTC); null = unlimited. */
  monthlyProposals: number | null;
  /** Proposals from this plan are listed first on a retailer's brief. */
  priorityListing: boolean;
  features: string[];
  /** Gateway plan ids, from env (created by paypal:setup). */
  paypalPlanId?: string;
}

export const PLANS: Plan[] = [
  {
    key: 'starter',
    name: 'Starter',
    priceUsd: 29,
    trialDays: 14,
    monthlyProposals: 5,
    priorityListing: false,
    features: ['Browse the brief board', 'Up to 5 proposals a month', 'Device plan & parts list generator'],
    paypalPlanId: process.env.PAYPAL_PLAN_STARTER,
  },
  {
    key: 'pro',
    name: 'Pro',
    priceUsd: 79,
    trialDays: 14,
    monthlyProposals: null,
    priorityListing: true,
    features: ['Unlimited proposals', 'Priority listing on briefs', 'Results dashboard for installed shops (coming soon)'],
    paypalPlanId: process.env.PAYPAL_PLAN_PRO,
  },
];

export const CURRENCY = 'USD';

/** Platform's share of each accepted design fee, in percent. */
export const COMMISSION_PERCENT = Number(process.env.PLATFORM_COMMISSION_PERCENT ?? 10);

export function findPlan(key: string) {
  return PLANS.find((p) => p.key === key);
}

/** Splits an amount into platform fee and designer share, rounded to cents. */
export function splitFee(amount: number) {
  const platformFee = Math.round(amount * COMMISSION_PERCENT) / 100;
  return { platformFee, designerAmount: Math.round((amount - platformFee) * 100) / 100 };
}
