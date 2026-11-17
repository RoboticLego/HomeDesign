import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Pencil } from 'lucide-react';
import { api } from '../../lib/api';
import { money, shortDate, type BriefDetail, type ProposalRow } from '../../lib/market';
import { Alert, Button, Card, useAsync } from '../account/ui';
import { ProjectChat } from './ProjectChat';
import { BriefBadge, MarketPage, ProposalBadge } from './StatusBadge';

interface Thread {
  designer_id: string;
  display_name: string;
  studio_name: string | null;
  proposal_status: string | null;
  last_at: string | null;
  last_preview: string | null;
  unread: number;
}

export const RetailerBrief: React.FC<{ briefId: string; onBack: () => void; onEdit: () => void; onOpenProposal: (id: string) => void }> = ({
  briefId,
  onBack,
  onEdit,
  onOpenProposal,
}) => {
  const [brief, setBrief] = useState<BriefDetail | null>(null);
  const [proposals, setProposals] = useState<ProposalRow[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [chatWith, setChatWith] = useState<string | null>(null);
  const { busy, error, run } = useAsync();

  const load = () =>
    Promise.all([
      api<BriefDetail>(`/briefs/${briefId}`),
      api<ProposalRow[]>(`/briefs/${briefId}/proposals`),
      api<Thread[]>(`/briefs/${briefId}/threads`),
    ]).then(([b, p, t]) => {
      setBrief(b);
      setProposals(p);
      setThreads(t);
    });
  useEffect(() => {
    load();
  }, [briefId]);

  if (!brief) return <MarketPage title="Brief"><p className="text-sm text-slate-500">Loading…</p></MarketPage>;
  const setStatus = (status: string) => run(async () => { await api(`/briefs/${brief.id}/status`, { status }, 'PATCH'); await load(); });
  const c = brief.space_config;

  return (
    <MarketPage
      title={brief.title}
      subtitle={<span className="inline-flex flex-wrap items-center gap-2">{brief.shop_name} · <BriefBadge status={brief.status} /></span>}
      back={<Button variant="link" onClick={onBack}><ArrowLeft className="w-4 h-4" aria-hidden /> My shops</Button>}
      actions={
        <>
          {['draft', 'open'].includes(brief.status) && <Button variant="secondary" onClick={onEdit}><Pencil className="w-4 h-4" aria-hidden /> Edit</Button>}
          {brief.status === 'draft' && <Button busy={busy} onClick={() => setStatus('open')}>Publish</Button>}
          {brief.status === 'open' && <Button variant="secondary" busy={busy} onClick={() => setStatus('draft')}>Unpublish</Button>}
          {['draft', 'open'].includes(brief.status) && (
            <Button variant="danger" busy={busy} onClick={() => confirm('Close this brief? Designers will no longer be able to send proposals.') && setStatus('closed')}>
              Close
            </Button>
          )}
        </>
      }
    >
      {error && <div className="mb-6"><Alert>{error}</Alert></div>}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Proposals</h2>
          {proposals.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">
              {brief.status === 'draft' ? 'Publish the brief so verified designers can see it.' : 'No proposals yet. You will get an email when one arrives.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {proposals.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onOpenProposal(p.id)} className="w-full text-left px-5 py-4 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900">
                        {p.studio_name ?? p.designer_name}
                        {p.priority && <span className="ml-2 align-middle rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Pro designer</span>}
                      </p>
                      <p className="text-sm text-slate-600 line-clamp-2">{p.summary}</p>
                      <p className="text-xs text-slate-500 mt-0.5">Sent {shortDate(p.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold tabular-nums text-slate-900">{money(p.quote_usd)}</p>
                      <p className="text-xs text-slate-500">design fee</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm tabular-nums text-slate-700">{money(p.costs?.totalUsd)}</p>
                      <p className="text-xs text-slate-500">build cost</p>
                    </div>
                    <ProposalBadge status={p.status} />
                    <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="lg:col-span-4 space-y-4">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden" aria-labelledby="conv-h">
            <h2 id="conv-h" className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Conversations</h2>
            {threads.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-500">Designers' questions about this brief appear here.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {threads.map((t) => (
                  <li key={t.designer_id}>
                    <button
                      type="button"
                      aria-pressed={chatWith === t.designer_id}
                      onClick={() => {
                        setChatWith(chatWith === t.designer_id ? null : t.designer_id);
                        setThreads((ts) => ts.map((x) => (x.designer_id === t.designer_id ? { ...x, unread: 0 } : x)));
                      }}
                      className={`w-full text-left px-5 py-3 flex items-center gap-3 ${chatWith === t.designer_id ? 'bg-blue-50/60' : 'hover:bg-slate-50'}`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">{t.studio_name ?? t.display_name}</p>
                        <p className="text-xs text-slate-500 truncate">{t.last_preview ?? 'Sent a proposal'}</p>
                      </div>
                      {t.unread > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-blue-600 text-white text-xs font-semibold grid place-items-center" aria-label={`${t.unread} unread`}>{t.unread}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {chatWith && (
            <ProjectChat
              key={chatWith}
              briefId={brief.id}
              designerId={chatWith}
              title={`Chat with ${threads.find((t) => t.designer_id === chatWith)?.studio_name ?? threads.find((t) => t.designer_id === chatWith)?.display_name ?? 'designer'}`}
            />
          )}
          <Card title="Brief">
            <dl className="space-y-2 text-sm">
              <div><dt className="text-xs text-slate-500">Goals</dt><dd className="text-slate-800 whitespace-pre-wrap">{brief.goals || '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Budget</dt><dd className="text-slate-800">{money(brief.budget_usd)}</dd></div>
              <div><dt className="text-xs text-slate-500">Space</dt><dd className="text-slate-800">{c.dimensions.areaSqm} m² · {c.dimensions.seatingCapacity} seats · {c.design.interiorStyle}</dd></div>
              <div><dt className="text-xs text-slate-500">Catalog</dt><dd className="text-slate-800">{brief.products.length} products</dd></div>
            </dl>
          </Card>
        </aside>
      </div>
    </MarketPage>
  );
};
