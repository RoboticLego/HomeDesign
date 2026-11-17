// Creates the PayPal catalog product and one billing plan per entry in PLANS,
// then prints the env lines to paste into .env.
//   npm run paypal:setup -w @shopdesign/api
// Uses PAYPAL_ENV (sandbox by default), PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.
import { CURRENCY, PLANS } from './payments/plans';
import { paypalRequest } from './payments/paypal';

const product = await paypalRequest('POST', '/v1/catalogs/products', {
  name: 'ShopDesign designer subscription',
  type: 'SERVICE',
  category: 'SOFTWARE',
});
console.log(`Created product ${product.id}`);

const lines: string[] = [];
for (const plan of PLANS) {
  const cycles = [];
  if (plan.trialDays > 0) {
    cycles.push({
      frequency: { interval_unit: 'DAY', interval_count: plan.trialDays },
      tenure_type: 'TRIAL',
      sequence: 1,
      total_cycles: 1,
      pricing_scheme: { fixed_price: { value: '0', currency_code: CURRENCY } },
    });
  }
  cycles.push({
    frequency: { interval_unit: 'MONTH', interval_count: 1 },
    tenure_type: 'REGULAR',
    sequence: cycles.length + 1,
    total_cycles: 0, // until canceled
    pricing_scheme: { fixed_price: { value: plan.priceUsd.toFixed(2), currency_code: CURRENCY } },
  });
  const created = await paypalRequest('POST', '/v1/billing/plans', {
    product_id: product.id,
    name: `ShopDesign ${plan.name}`,
    status: 'ACTIVE',
    billing_cycles: cycles,
    payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 2 },
  });
  console.log(`Created plan ${plan.key}: ${created.id}`);
  lines.push(`PAYPAL_PLAN_${plan.key.toUpperCase()}=${created.id}`);
}

console.log('\nAdd these to .env:\n' + lines.join('\n'));
process.exit(0);
