import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api, type Check } from '../../lib/api';
import { Alert, Button, Card, CheckList, Field, inputClass, Page, useAsync } from './ui';

type Status = 'pending_review' | 'approved' | 'rejected' | 'unverified';
interface Row { user_id: string; legal_name: string; studio_name: string | null; country: string; city: string; email: string; submitted_at: string | null; checks: Check[] | null }
interface Detail {
  profile: Record<string, any>;
  checks: (Check & { detail: Record<string, unknown> })[];
}

export const AdminReview: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [status, setStatus] = useState<Status>('pending_review');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = () => api<Row[]>(`/admin/designers?status=${status}`).then(setRows).catch(() => setRows([]));
  useEffect(() => { setRows(null); setSelected(null); load(); }, [status]);

  return (
    <Wrap embedded={embedded}>
      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        {(['pending_review', 'unverified', 'approved', 'rejected'] as Status[]).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={`px-3 py-1.5 text-sm rounded-lg ${status === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}
          >
            {s.replace('_', ' ')}
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-6 items-start">
        <Card>
          {!rows ? <p className="text-sm text-slate-500">Loading…</p> : !rows.length ? <p className="text-sm text-slate-500">No designers here.</p> : (
            <ul className="divide-y divide-slate-100 -my-2">
              {rows.map((r) => {
                const flags = (r.checks ?? []).filter((c) => c.status === 'failed' || c.status === 'warning').length;
                return (
                  <li key={r.user_id}>
                    <button
                      onClick={() => setSelected(r.user_id)}
                      className={`w-full text-left py-3 px-2 rounded-lg ${selected === r.user_id ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                    >
                      <p className="text-sm font-medium text-slate-900">{r.studio_name ?? r.legal_name}</p>
                      <p className="text-xs text-slate-500">{r.legal_name} · {r.city}, {r.country} · {r.email}</p>
                      {flags > 0 && <p className="text-xs text-amber-700 mt-0.5">{flags} check{flags > 1 ? 's' : ''} need attention</p>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {selected && <ReviewDetail id={selected} onDecided={() => { setSelected(null); load(); }} />}
      </div>
    </Wrap>
  );
};

const Wrap: React.FC<{ embedded: boolean; children: React.ReactNode }> = ({ embedded, children }) =>
  embedded ? (
    <div>
      <p className="mb-6 text-sm text-slate-600">Automated checks are evidence, not a verdict. Compare registry details with the application before deciding.</p>
      {children}
    </div>
  ) : (
    <Page title="Designer review" width="max-w-6xl" subtitle="Automated checks are evidence, not a verdict. Compare registry details with the application before deciding.">
      {children}
    </Page>
  );

const ReviewDetail: React.FC<{ id: string; onDecided: () => void }> = ({ id, onDecided }) => {
  const [d, setD] = useState<Detail | null>(null);
  const [notes, setNotes] = useState('');
  const { busy, error, run } = useAsync();
  useEffect(() => { setD(null); setNotes(''); api<Detail>(`/admin/designers/${id}`).then(setD); }, [id]);
  if (!d) return <Card><p className="text-sm text-slate-500">Loading…</p></Card>;
  const p = d.profile;
  const latest = Object.values(
    d.checks.reduce<Record<string, Detail['checks'][number]>>((acc, c) => (acc[c.check_type] ??= c, acc), {})
  );
  const registry = latest.find((c) => c.check_type === 'registry')?.detail;
  const decide = (decision: 'approved' | 'rejected') =>
    run(async () => { await api(`/admin/designers/${id}/decision`, { decision, notes: notes || undefined }); onDecided(); });

  const rows: [string, React.ReactNode][] = [
    ['Legal name', p.legal_name], ['Studio', p.studio_name ?? '—'], ['Email', p.email], ['Phone', p.phone ?? '—'],
    ['Location', `${p.city}, ${p.country}`], ['Experience', `${p.years_experience} years`],
    ['Registration no.', p.registration_number ?? '—'],
    ['Professional body', p.professional_body ? `${p.professional_body} ${p.membership_number ?? ''}` : '—'],
    ['Website', p.website ? <a className="text-blue-700 hover:underline inline-flex items-center gap-1" href={p.website} target="_blank" rel="noopener noreferrer nofollow">{p.website}<ExternalLink className="w-3 h-3" /></a> : '—'],
    ['Specialties', (p.specialties ?? []).join(', ') || '—'],
  ];

  return (
    <div className="space-y-6">
      <Card title="Application">
        <dl className="grid sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (<React.Fragment key={k}><dt className="text-slate-500">{k}</dt><dd className="text-slate-900 break-words">{v}</dd></React.Fragment>))}
          <dt className="text-slate-500">Portfolio</dt>
          <dd className="space-y-1">
            {(p.portfolio_urls ?? []).map((u: string) => (
              <a key={u} className="block text-blue-700 hover:underline break-all" href={u} target="_blank" rel="noopener noreferrer nofollow">{u}</a>
            ))}
          </dd>
        </dl>
      </Card>
      <Card title="Automated checks">
        <CheckList checks={latest} />
        {registry && (
          <div className="mt-4 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs font-mono text-slate-700 whitespace-pre-wrap break-words">
            {Object.entries(registry).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')}
          </div>
        )}
      </Card>
      {p.verification_status === 'pending_review' ? (
        <Card title="Decision">
          <div className="space-y-4">
            <Field label="Notes" hint="Required when rejecting — this is emailed to the designer.">
              <textarea className={`${inputClass} min-h-24`} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-3">
              <Button busy={busy} onClick={() => decide('approved')}>Approve</Button>
              <Button variant="danger" busy={busy} onClick={() => decide('rejected')}>Reject</Button>
            </div>
          </div>
        </Card>
      ) : (
        <Alert tone="info">Status: {p.verification_status.replace('_', ' ')}{p.review_notes ? ` — ${p.review_notes}` : ''}</Alert>
      )}
    </div>
  );
};
