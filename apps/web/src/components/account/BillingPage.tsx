import React, { useEffect, useRef, useState } from 'react';
import { Check as CheckIcon, CreditCard, Loader2 } from 'lucide-react';
import { api, type Me } from '../../lib/api';
import { Alert, Button, Card, Field, inputClass, Page, useAsync } from './ui';

interface Plan { key: 'starter' | 'pro'; name: string; priceUsd: number; trialDays: number; features: string[]; available: boolean }
interface PayConfig { provider: string; enabled: boolean; currency: string; commissionPercent: number; plans: Plan[] }
interface Subscription { plan: string; status: string; current_period_end: string | null }
interface Due {
  proposal_id: string; summary: string; quote_usd: string | null; brief_title: string; shop_name: string; designer_name: string;
  payment: { status: string; amount: string } | null;
}

const money = (v: number | string, currency = 'USD') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(v));

/** Handles PayPal's redirect back to /billing/return. Returns a message once confirmed. */
function useReturnFromPayPal(me: Me) {
  const [state, setState] = useState<{ busy: boolean; message: string | null; error: string | null }>({ busy: false, message: null, error: null });
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    const url = new URL(window.location.href);
    const canceled = url.searchParams.get('canceled');
    if (url.pathname === '/billing/return') {
      handled.current = true;
      const type = url.searchParams.get('type');
      const subscriptionId = url.searchParams.get('subscription_id');
      const orderId = url.searchParams.get('token');
      window.history.replaceState(null, '', '/billing');
      setState({ busy: true, message: null, error: null });
      const confirm =
        type === 'subscription' && subscriptionId && me.role === 'designer'
          ? api('/payments/subscription/confirm', { subscriptionId }).then((r) =>
              r.subscription.status === 'active' ? 'Your subscription is active. Welcome aboard!' : 'PayPal is still processing your subscription — this page will update shortly.'
            )
          : type === 'order' && orderId && me.role === 'retailer'
            ? api('/payments/orders/confirm', { orderId }).then(() => 'Payment received. The designer has been notified.')
            : Promise.reject(new Error('We could not match this payment to your account.'));
      confirm
        .then((message) => setState({ busy: false, message, error: null }))
        .catch((e) => setState({ busy: false, message: null, error: e.message }));
    } else if (canceled) {
      handled.current = true;
      window.history.replaceState(null, '', '/billing');
      setState({ busy: false, message: null, error: 'Payment was canceled. You have not been charged.' });
    }
  }, [me.role]);
  return state;
}

export const BillingPage: React.FC<{ me: Me; onAccount: () => void }> = ({ me, onAccount }) => {
  const [config, setConfig] = useState<PayConfig | null>(null);
  const ret = useReturnFromPayPal(me);

  useEffect(() => {
    api<PayConfig>('/payments/config').then(setConfig).catch(() => {});
  }, []);

  return (
    <Page
      title={me.role === 'designer' ? 'Plans & billing' : 'Payments'}
      width="max-w-4xl"
      subtitle={me.role === 'designer' ? 'Subscribe to see retailer briefs and send proposals.' : 'Pay for designs you have accepted. Payments are processed securely by PayPal.'}
    >
      <div className="space-y-6">
        {ret.busy && <Alert tone="info"><span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Confirming your payment with PayPal…</span></Alert>}
        {ret.message && <Alert tone="success">{ret.message}</Alert>}
        {ret.error && <Alert>{ret.error}</Alert>}
        {config && !config.enabled && <Alert tone="info">Online payments are not switched on yet. You can still look around.</Alert>}
        {!ret.busy && config && me.role === 'designer' && <DesignerPlans me={me} config={config} onAccount={onAccount} refreshKey={ret.message} />}
        {me.role === 'designer' && <Earnings />}
        {!ret.busy && config && me.role === 'retailer' && <RetailerPayments config={config} refreshKey={ret.message} />}
        {me.role === 'admin' && <Alert tone="info">Admins don't have billing. Use the Review page to approve designers.</Alert>}
      </div>
    </Page>
  );
};

const DesignerPlans: React.FC<{ me: Me; config: PayConfig; onAccount: () => void; refreshKey: unknown }> = ({ me, config, onAccount, refreshKey }) => {
  const [sub, setSub] = useState<Subscription | null | undefined>(undefined);
  const [pending, setPending] = useState<string | null>(null);
  const { busy, error, run } = useAsync();

  useEffect(() => {
    api<{ subscription: Subscription | null }>('/payments/subscription').then((r) => setSub(r.subscription)).catch(() => setSub(null));
  }, [refreshKey]);

  const verified = me.designerStatus === 'approved';
  const live = sub && ['active', 'trialing', 'past_due'].includes(sub.status);

  return (
    <>
      {!verified && (
        <Alert tone="info">
          You can subscribe once your designer account is verified.{' '}
          <Button variant="link" onClick={onAccount}>Check verification status</Button>
        </Alert>
      )}
      {live && (
        <Card title="Current plan">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm">
              <p className="font-medium text-slate-900 capitalize">{sub!.plan} · {sub!.status.replace('_', ' ')}</p>
              {sub!.current_period_end && <p className="text-slate-600">Next payment {new Date(sub!.current_period_end).toLocaleDateString()}</p>}
              {sub!.status === 'past_due' && <p className="text-red-700">PayPal couldn't take the last payment. Update your payment method in PayPal.</p>}
            </div>
            <Button
              variant="danger"
              busy={busy}
              onClick={() => {
                if (!confirm('Cancel your subscription? You will lose access to the brief board.')) return;
                run(async () => setSub((await api('/payments/subscription/cancel', {})).subscription));
              }}
            >
              Cancel subscription
            </Button>
          </div>
        </Card>
      )}
      <div className="grid sm:grid-cols-2 gap-4">
        {config.plans.map((p) => (
          <Card key={p.key}>
            <h2 className="font-display text-lg font-semibold text-slate-900">{p.name}</h2>
            <p className="mt-2"><span className="font-display text-3xl font-bold text-slate-900 tabular-nums">{money(p.priceUsd, config.currency)}</span><span className="text-sm text-slate-500"> / month</span></p>
            {p.trialDays > 0 && <p className="mt-1 text-sm text-emerald-700">{p.trialDays}-day free trial</p>}
            <ul className="mt-5 space-y-2">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2 text-sm text-slate-700"><CheckIcon className="w-4 h-4 mt-0.5 text-blue-600 shrink-0" />{f}</li>
              ))}
            </ul>
            <Button
              className="mt-6 w-full"
              busy={busy && pending === p.key}
              disabled={!verified || !!live || !p.available || busy}
              onClick={() => {
                setPending(p.key);
                run(async () => { window.location.href = (await api('/payments/subscription', { plan: p.key })).approveUrl; });
              }}
            >
              {sub?.plan === p.key && live ? 'Current plan' : 'Subscribe with PayPal'}
            </Button>
          </Card>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      <p className="text-xs text-slate-500">You'll be taken to PayPal to approve the subscription. Cancel any time from this page.</p>
    </>
  );
};

const RetailerPayments: React.FC<{ config: PayConfig; refreshKey: unknown }> = ({ config, refreshKey }) => {
  const [due, setDue] = useState<Due[] | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const { busy, error, run } = useAsync();

  useEffect(() => {
    api<Due[]>('/payments/due').then(setDue).catch(() => setDue([]));
  }, [refreshKey]);

  if (!due) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!due.length) {
    return (
      <Card>
        <p className="text-sm text-slate-600">Nothing to pay yet. When you accept a designer's proposal, its fee appears here.</p>
      </Card>
    );
  }
  return (
    <Card title="Accepted designs">
      <ul className="divide-y divide-slate-100">
        {due.map((d) => {
          const paid = d.payment?.status === 'captured';
          const refunded = d.payment?.status === 'refunded';
          return (
            <li key={d.proposal_id} className="py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
              <div className="min-w-0 text-sm">
                <p className="font-medium text-slate-900">{d.brief_title} <span className="font-normal text-slate-500">· {d.shop_name}</span></p>
                <p className="text-slate-600">Designer: {d.designer_name}</p>
                <p className="text-slate-500 truncate">{d.summary}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-display font-semibold tabular-nums text-slate-900">{d.quote_usd ? money(d.quote_usd, config.currency) : '—'}</span>
                {paid ? (
                  <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-emerald-50 text-emerald-700">Paid</span>
                ) : refunded ? (
                  <span className="px-2.5 py-1 text-xs font-medium rounded-full bg-slate-100 text-slate-700">Refunded</span>
                ) : (
                  <Button
                    busy={busy && pending === d.proposal_id}
                    disabled={!config.enabled || !d.quote_usd || busy}
                    onClick={() => {
                      setPending(d.proposal_id);
                      run(async () => { window.location.href = (await api(`/payments/proposals/${d.proposal_id}/checkout`, {})).approveUrl; });
                    }}
                  >
                    <CreditCard className="w-4 h-4" aria-hidden /> Pay with PayPal
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
    </Card>
  );
};

/** Designer: design fees received through the platform and their payout status. */
const Earnings: React.FC = () => {
  const [data, setData] = useState<{ payoutEmail: string | null; payments: any[] } | null>(null);
  const [email, setEmail] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsync();
  useEffect(() => {
    api('/payments/earnings').then((d) => { setData(d); setEmail(d.payoutEmail ?? ''); }).catch(() => {});
  }, []);
  if (!data) return null;
  const due = data.payments.filter((p) => p.status === 'captured' && p.payout_status === 'due').reduce((s, p) => s + Number(p.designer_amount), 0);
  return (
    <Card title="Earnings">
      <div className="space-y-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); setSaved(false); run(async () => { await api('/payments/payout-email', { email }, 'PUT'); setSaved(true); }); }}
        >
          <div className="flex-1 min-w-60">
            <Field label="Pay me at (PayPal email)" hint="Where we send your share of design fees.">
              <input className={inputClass} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" variant="secondary" busy={busy}>Save</Button>
        </form>
        {saved && <Alert tone="success">Payout email saved.</Alert>}
        {error && <Alert>{error}</Alert>}
        {data.payments.length === 0 ? (
          <p className="text-sm text-slate-600">No design fees yet. When a retailer pays for your accepted proposal, it appears here.</p>
        ) : (
          <>
            <p className="text-sm text-slate-700">Waiting to be paid out: <strong className="font-mono">{money(due)}</strong></p>
            <ul className="divide-y divide-slate-100 text-sm">
              {data.payments.map((p) => (
                <li key={p.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <span>{p.brief_title}</span>
                  <span className="text-slate-600 tabular-nums">
                    {money(p.amount, p.currency)} fee − {money(p.platform_fee, p.currency)} commission = <strong>{money(p.designer_amount, p.currency)}</strong>
                    {' · '}
                    {p.status === 'refunded' ? 'refunded' : p.payout_status === 'paid' ? `paid out ${new Date(p.paid_out_at).toLocaleDateString()}` : 'payout pending'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Card>
  );
};
