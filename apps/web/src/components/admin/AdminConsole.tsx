import React, { useEffect, useState } from 'react';
import { ArrowLeft, Ban, CheckCircle2, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { AdminReview } from '../account/AdminReview';
import { Alert, Button, Card, Field, inputClass, useAsync } from '../account/ui';

type Tab = 'users' | 'review' | 'payments' | 'payouts' | 'subscriptions';
const TABS: [Tab, string][] = [
  ['users', 'Users'],
  ['review', 'Designer review'],
  ['payments', 'Payments'],
  ['payouts', 'Payouts'],
  ['subscriptions', 'Subscriptions'],
];

const money = (v: string | number | null | undefined, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(v ?? 0));
const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const ago = (v: string | null | undefined) => {
  if (!v) return 'never';
  const days = Math.floor((Date.now() - new Date(v).getTime()) / 86400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

const Pill: React.FC<{ tone?: 'green' | 'amber' | 'red' | 'slate' | 'blue'; children: React.ReactNode }> = ({ tone = 'slate', children }) => {
  const cls = { green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-800', red: 'bg-red-50 text-red-700', slate: 'bg-slate-100 text-slate-600', blue: 'bg-blue-50 text-blue-700' }[tone];
  return <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${cls}`}>{children}</span>;
};

const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'blue'> = {
  active: 'green', trialing: 'green', captured: 'green', paid: 'green', approved: 'green',
  pending: 'amber', past_due: 'amber', created: 'amber', due: 'amber', pending_review: 'amber', unverified: 'slate',
  canceled: 'slate', not_due: 'slate', failed: 'red', refunded: 'red', rejected: 'red',
};
const label = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ') : '—');

/** Admin area: people, money and designer verification in one place. */
export const AdminConsole: React.FC = () => {
  const [tab, setTab] = useState<Tab>('users');
  const [summary, setSummary] = useState<Record<string, string | number> | null>(null);
  useEffect(() => {
    api('/admin/finance/summary').then(setSummary).catch(() => {});
  }, [tab]);

  const stats: [string, React.ReactNode, string?][] = summary
    ? [
        ['Commission earned', money(summary.commission_earned)],
        ['Design fees collected', money(summary.fees_collected)],
        ['Payouts due', money(summary.payouts_due), Number(summary.payouts_due) > 0 ? 'text-amber-700' : undefined],
        ['Active subscriptions', String(summary.active_subscriptions)],
        ['Past due', String(summary.past_due_subscriptions), Number(summary.past_due_subscriptions) > 0 ? 'text-amber-700' : undefined],
        ['Refunded after payout', String(summary.refunded_after_payout), Number(summary.refunded_after_payout) > 0 ? 'text-red-700' : undefined],
      ]
    : [];

  return (
    <div className="max-w-[1300px] mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-10">
      <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">Admin</h1>
      {stats.length > 0 && (
        <dl className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 rounded-xl bg-white divide-x divide-y lg:divide-y-0 divide-slate-200 overflow-hidden">
          {stats.map(([k, v, cls]) => (
            <div key={k} className="p-4">
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className={`mt-1 font-mono text-lg font-bold tabular-nums ${cls ?? 'text-slate-900'}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div role="tablist" aria-label="Admin sections" className="mt-6 mb-6 flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {TABS.map(([id, text]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 text-sm font-medium rounded-md ${tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'review' && <AdminReview embedded />}
      {tab === 'payments' && <PaymentsTab />}
      {tab === 'payouts' && <PayoutsTab />}
      {tab === 'subscriptions' && <SubscriptionsTab />}
    </div>
  );
};

// ---------------------------------------------------------------- users

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: 'retailer' | 'designer' | 'admin';
  created_at: string;
  email_verified: boolean;
  totp_enabled: boolean;
  google_linked: boolean;
  suspended_at: string | null;
  suspended_reason: string | null;
  last_active_at: string | null;
  designer_status: string | null;
  studio_name: string | null;
  business_name: string | null;
  shops: number;
  briefs: number;
  proposals_sent: number;
  proposals_won: number;
  messages: number;
  subscription_status: string | null;
  subscription_plan: string | null;
  paid_total: string;
  earned_total: string;
  payout_due: string;
}

const Table: React.FC<{ head: string[]; children: React.ReactNode; empty?: boolean }> = ({ head, children, empty }) => (
  <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
          {head.map((h) => <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">{children}</tbody>
    </table>
    {empty && <p className="px-4 py-8 text-sm text-slate-500 text-center">Nothing here yet.</p>}
  </div>
);

const UsersTab: React.FC = () => {
  const [role, setRole] = useState<'all' | 'retailer' | 'designer' | 'admin'>('all');
  const [status, setStatus] = useState<'all' | 'active' | 'suspended'>('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = () => api<UserRow[]>(`/admin/users?role=${role}&status=${status}${q ? `&q=${encodeURIComponent(q)}` : ''}`).then(setRows).catch(() => setRows([]));
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [role, status, q]);

  if (open) return <UserDetail id={open} onBack={() => { setOpen(null); load(); }} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
          <input aria-label="Search users" placeholder="Name, email, studio or business" className={`${inputClass} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select aria-label="Account type" className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
          <option value="all">Everyone</option>
          <option value="retailer">Retailers (clients)</option>
          <option value="designer">Designers</option>
          <option value="admin">Admins</option>
        </select>
        <select aria-label="Account status" className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="all">Any status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        {rows && <span className="text-xs text-slate-500">{rows.length} shown</span>}
      </div>
      {!rows ? <p className="text-sm text-slate-500">Loading…</p> : (
        <Table head={['Person', 'Type', 'Account', 'Usage', 'Money', 'Last active']} empty={rows.length === 0}>
          {rows.map((u) => (
            <tr key={u.id} className="hover:bg-slate-50 cursor-pointer align-top" onClick={() => setOpen(u.id)}>
              <td className="px-4 py-3">
                <button type="button" className="text-left font-medium text-slate-900 hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(u.id); }}>
                  {u.display_name}
                </button>
                <p className="text-xs text-slate-500">{u.email}</p>
                {(u.studio_name || u.business_name) && <p className="text-xs text-slate-500">{u.studio_name ?? u.business_name}</p>}
              </td>
              <td className="px-4 py-3 space-y-1">
                <p className="capitalize">{u.role === 'retailer' ? 'Retailer' : u.role}</p>
                {u.role === 'designer' && <Pill tone={STATUS_TONE[u.designer_status ?? ''] ?? 'slate'}>{label(u.designer_status)}</Pill>}
              </td>
              <td className="px-4 py-3 space-x-1 space-y-1">
                {u.suspended_at ? <Pill tone="red">Suspended</Pill> : <Pill tone="green">Active</Pill>}
                {!u.email_verified && <Pill tone="amber">Email unconfirmed</Pill>}
                {u.totp_enabled && <Pill tone="blue">Authenticator</Pill>}
                {u.google_linked && <Pill>Google</Pill>}
              </td>
              <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                {u.role === 'retailer' && <>{u.shops} shops · {u.briefs} briefs</>}
                {u.role === 'designer' && <>{u.proposals_sent} proposals · {u.proposals_won} won</>}
                <br />{u.messages} messages
              </td>
              <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                {u.role === 'retailer' && <>Paid {money(u.paid_total)}</>}
                {u.role === 'designer' && (
                  <>
                    {u.subscription_status ? <Pill tone={STATUS_TONE[u.subscription_status] ?? 'slate'}>{u.subscription_plan} · {label(u.subscription_status)}</Pill> : <span className="text-slate-400">No plan</span>}
                    <br />Earned {money(u.earned_total)}{Number(u.payout_due) > 0 && <span className="text-amber-700"> · {money(u.payout_due)} due</span>}
                  </>
                )}
              </td>
              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{ago(u.last_active_at)}<br /><span className="text-slate-400">joined {date(u.created_at)}</span></td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

const UserDetail: React.FC<{ id: string; onBack: () => void }> = ({ id, onBack }) => {
  const [d, setD] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [suspending, setSuspending] = useState(false);
  const { busy, error, run } = useAsync();
  const load = () => api(`/admin/users/${id}`).then(setD);
  useEffect(() => {
    load();
  }, [id]);
  if (!d) return <p className="text-sm text-slate-500">Loading…</p>;
  const u: UserRow = d.user;

  return (
    <div className="space-y-6">
      <Button variant="link" onClick={onBack}><ArrowLeft className="w-4 h-4" aria-hidden /> All users</Button>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">{u.display_name}</h2>
            <p className="text-sm text-slate-600">{u.email} · <span className="capitalize">{u.role}</span>{u.studio_name || u.business_name ? ` · ${u.studio_name ?? u.business_name}` : ''}</p>
            <p className="text-xs text-slate-500 mt-1">Joined {date(u.created_at)} · last active {ago(u.last_active_at)}</p>
            {u.suspended_at && <p className="mt-2 text-sm text-red-700">Suspended {date(u.suspended_at)}: {u.suspended_reason}</p>}
          </div>
          {u.role !== 'admin' && (u.suspended_at ? (
            <Button variant="secondary" busy={busy} onClick={() => run(async () => { await api(`/admin/users/${id}/reactivate`, {}); await load(); })}>
              <CheckCircle2 className="w-4 h-4" aria-hidden /> Reactivate
            </Button>
          ) : (
            !suspending && <Button variant="danger" onClick={() => setSuspending(true)}><Ban className="w-4 h-4" aria-hidden /> Suspend</Button>
          ))}
        </div>
        {suspending && (
          <form
            className="mt-4 space-y-3 max-w-md"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => { await api(`/admin/users/${id}/suspend`, { reason }); setSuspending(false); setReason(''); await load(); });
            }}
          >
            <Field label="Reason" hint="Kept on record. The person is signed out everywhere and can't log in.">
              <input className={inputClass} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" busy={busy}>Suspend account</Button>
              <Button type="button" variant="secondary" onClick={() => setSuspending(false)}>Cancel</Button>
            </div>
          </form>
        )}
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        {u.role === 'retailer' && (
          <Card title={`Briefs (${d.briefs.length})`}>
            {d.briefs.length === 0 ? <p className="text-sm text-slate-500">None</p> : (
              <ul className="space-y-1.5 text-sm">{d.briefs.map((b: any) => <li key={b.id} className="flex justify-between gap-3"><span className="truncate">{b.title}</span><Pill tone={b.status === 'open' ? 'blue' : b.status === 'in_progress' ? 'green' : 'slate'}>{label(b.status)}</Pill></li>)}</ul>
            )}
          </Card>
        )}
        {u.role === 'designer' && (
          <Card title={`Proposals (${d.proposals.length})`}>
            {d.proposals.length === 0 ? <p className="text-sm text-slate-500">None</p> : (
              <ul className="space-y-1.5 text-sm">{d.proposals.map((p: any) => <li key={p.id} className="flex justify-between gap-3"><span className="truncate">{p.brief_title}</span><span className="flex gap-2 items-center"><span className="tabular-nums text-slate-600">{p.quote_usd ? money(p.quote_usd) : ''}</span><Pill tone={STATUS_TONE[p.status === 'submitted' ? 'pending' : p.status === 'accepted' ? 'active' : 'canceled']}>{label(p.status)}</Pill></span></li>)}</ul>
            )}
          </Card>
        )}
        {u.role === 'designer' && (
          <Card title="Subscriptions">
            {d.subscriptions.length === 0 ? <p className="text-sm text-slate-500">Never subscribed</p> : (
              <ul className="space-y-1.5 text-sm">{d.subscriptions.map((s: any) => <li key={s.id} className="flex justify-between gap-3"><span className="capitalize">{s.plan} · since {date(s.created_at)}</span><Pill tone={STATUS_TONE[s.status] ?? 'slate'}>{label(s.status)}</Pill></li>)}</ul>
            )}
          </Card>
        )}
        <Card title="Payments">
          {d.payments.length === 0 ? <p className="text-sm text-slate-500">None</p> : (
            <ul className="space-y-1.5 text-sm">
              {d.payments.map((p: any) => (
                <li key={p.id} className="flex justify-between gap-3">
                  <span className="truncate">{p.direction === 'paid' ? 'Paid' : 'Earned'} · {p.brief_title}</span>
                  <span className="flex gap-2 items-center">
                    <span className="tabular-nums">{money(p.direction === 'paid' ? p.amount : p.designer_amount)}</span>
                    <Pill tone={STATUS_TONE[p.status] ?? 'slate'}>{label(p.status)}</Pill>
                    {p.direction === 'earned' && p.status === 'captured' && <Pill tone={STATUS_TONE[p.payout_status]}>payout {label(p.payout_status)}</Pill>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- payments, payouts, subscriptions

const PaymentsTab: React.FC = () => {
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    setRows(null);
    api<any[]>(`/admin/payments?status=${status}`).then(setRows).catch(() => setRows([]));
  }, [status]);
  return (
    <div className="space-y-4">
      <select aria-label="Payment status" className="px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white" value={status} onChange={(e) => setStatus(e.target.value)}>
        {['all', 'captured', 'created', 'failed', 'refunded'].map((s) => <option key={s} value={s}>{s === 'all' ? 'All payments' : label(s)}</option>)}
      </select>
      {!rows ? <p className="text-sm text-slate-500">Loading…</p> : (
        <Table head={['Date', 'Brief', 'Retailer → designer', 'Fee', 'Commission', 'Designer share', 'Status', 'PayPal']} empty={rows.length === 0}>
          {rows.map((p) => (
            <tr key={p.id} className="align-top">
              <td className="px-4 py-3 whitespace-nowrap">{date(p.updated_at)}</td>
              <td className="px-4 py-3">{p.brief_title}</td>
              <td className="px-4 py-3 text-xs">{p.retailer_name}<br /><span className="text-slate-500">→ {p.designer_name}</span></td>
              <td className="px-4 py-3 tabular-nums">{money(p.amount, p.currency)}</td>
              <td className="px-4 py-3 tabular-nums">{money(p.platform_fee, p.currency)}</td>
              <td className="px-4 py-3 tabular-nums">{money(p.designer_amount, p.currency)}</td>
              <td className="px-4 py-3 space-y-1">
                <Pill tone={STATUS_TONE[p.status] ?? 'slate'}>{label(p.status)}</Pill>
                {p.status === 'refunded' && p.payout_status === 'paid' && <p className="text-xs text-red-700">Refunded after payout — recover from designer</p>}
              </td>
              <td className="px-4 py-3 text-xs font-mono text-slate-500 break-all">{p.provider_order_id ?? '—'}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

const PayoutsTab: React.FC = () => {
  const [rows, setRows] = useState<any[] | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run } = useAsync();
  const load = () => api<any[]>('/admin/payouts').then(setRows).catch(() => setRows([]));
  useEffect(() => {
    load();
  }, []);
  if (!rows) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 max-w-3xl">
        Designers' share of design fees the platform has collected. Send the money (for example a PayPal transfer to the designer's payout email), then record it here with the transaction reference. The designer is emailed.
      </p>
      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {rows.length === 0 ? <Card><p className="text-sm text-slate-600">No payouts due.</p></Card> : (
        <Table head={['Designer', 'Pay to', 'Fees', 'Amount due', '']}>
          {rows.map((r) => (
            <tr key={r.designer_id} className="align-top">
              <td className="px-4 py-3"><p className="font-medium text-slate-900">{r.studio_name ?? r.designer_name}</p><p className="text-xs text-slate-500">{r.designer_email}</p></td>
              <td className="px-4 py-3 text-sm">{r.payout_email ?? <span className="text-amber-700">No payout email yet</span>}</td>
              <td className="px-4 py-3 text-xs text-slate-600">{r.items.map((i: any) => <div key={i.id}>{i.brief} · {money(i.amount, r.currency)}</div>)}</td>
              <td className="px-4 py-3 font-mono font-semibold tabular-nums">{money(r.amount_due, r.currency)}</td>
              <td className="px-4 py-3">
                {paying === r.designer_id ? (
                  <form
                    className="flex gap-2 items-end"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(async () => {
                        const out = await api(`/admin/payouts/${r.designer_id}/mark-paid`, { reference, paymentIds: r.items.map((i: any) => i.id) });
                        setNotice(`Recorded ${money(out.total, r.currency)} paid to ${r.studio_name ?? r.designer_name}.`);
                        setPaying(null);
                        setReference('');
                        await load();
                      });
                    }}
                  >
                    <label className="block">
                      <span className="block text-xs text-slate-600 mb-1">Transaction reference</span>
                      <input className={`${inputClass} w-44`} required minLength={3} value={reference} onChange={(e) => setReference(e.target.value)} />
                    </label>
                    <Button type="submit" busy={busy}>Save</Button>
                  </form>
                ) : (
                  <Button variant="secondary" onClick={() => setPaying(r.designer_id)}>Mark as paid</Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

const SubscriptionsTab: React.FC = () => {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api<any[]>('/admin/subscriptions').then(setRows).catch(() => setRows([]));
  }, []);
  if (!rows) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <Table head={['Designer', 'Plan', 'Status', 'Next payment', 'Since', 'PayPal id']} empty={rows.length === 0}>
      {rows.map((s) => (
        <tr key={s.id}>
          <td className="px-4 py-3"><p className="font-medium text-slate-900">{s.studio_name ?? s.designer_name}</p><p className="text-xs text-slate-500">{s.designer_email}</p></td>
          <td className="px-4 py-3 capitalize">{s.plan}</td>
          <td className="px-4 py-3"><Pill tone={STATUS_TONE[s.status] ?? 'slate'}>{label(s.status)}</Pill></td>
          <td className="px-4 py-3 whitespace-nowrap">{date(s.current_period_end)}</td>
          <td className="px-4 py-3 whitespace-nowrap">{date(s.created_at)}</td>
          <td className="px-4 py-3 text-xs font-mono text-slate-500">{s.provider_subscription_id ?? '—'}</td>
        </tr>
      ))}
    </Table>
  );
};
