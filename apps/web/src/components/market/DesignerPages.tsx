import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Package, Ruler, Users } from 'lucide-react';
import { summarizeCategories } from '@shopdesign/engine';
import { api, type Me } from '../../lib/api';
import { money, shortDate, type BriefDetail, type BriefRow, type ProposalRow } from '../../lib/market';
import { Alert, Button, Card } from '../account/ui';
import { FIXTURE_SHORT, ROLE_LABEL, TEMP_LABEL } from '../studio/retailUi';
import { ProjectChat } from './ProjectChat';
import { MarketPage, ProposalBadge } from './StatusBadge';

/** Explains what a designer still needs before the board opens. */
const StandingGate: React.FC<{ me: Me; onAccount: () => void; onBilling: () => void }> = ({ me, onAccount, onBilling }) => {
  const s = me.designerStanding;
  if (!s || s.canWork) return null;
  return (
    <Alert tone="info">
      {s.reason}{' '}
      {s.approved ? (
        <Button variant="link" onClick={onBilling}>Choose a plan</Button>
      ) : (
        <Button variant="link" onClick={onAccount}>Check your verification</Button>
      )}
    </Alert>
  );
};

export const BriefBoard: React.FC<{ me: Me; onOpen: (id: string) => void; onAccount: () => void; onBilling: () => void }> = ({ me, onOpen, onAccount, onBilling }) => {
  const [briefs, setBriefs] = useState<BriefRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canWork = me.designerStanding?.canWork ?? false;

  useEffect(() => {
    if (!canWork) return;
    api<BriefRow[]>('/briefs').then(setBriefs).catch((e) => setError(e.message));
  }, [canWork]);

  return (
    <MarketPage title="Brief board" subtitle="Open briefs from retailers. Each one comes with the shop's space and product catalog.">
      <StandingGate me={me} onAccount={onAccount} onBilling={onBilling} />
      {error && <Alert>{error}</Alert>}
      {canWork && !briefs && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {briefs && briefs.length === 0 && <Card><p className="text-sm text-slate-600">No open briefs right now. New ones appear here as retailers publish them.</p></Card>}
      {briefs && briefs.length > 0 && (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {briefs.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => onOpen(b.id)}
                className="w-full h-full text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-blue-600 hover:shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex flex-col"
              >
                <p className="text-xs text-slate-500">{b.space_type ?? b.shop_type} · posted {shortDate(b.created_at)}</p>
                <h2 className="mt-1 font-display text-base font-semibold text-slate-900">{b.title}</h2>
                {b.goals && <p className="mt-2 text-sm text-slate-600 line-clamp-3">{b.goals}</p>}
                <div className="mt-auto pt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1"><Ruler className="w-3.5 h-3.5" aria-hidden />{b.area_sqm ? `${Number(b.area_sqm)} m²` : '—'}</span>
                  <span className="inline-flex items-center gap-1"><Package className="w-3.5 h-3.5" aria-hidden />{b.product_count} products</span>
                  <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" aria-hidden />{b.proposal_count} proposals</span>
                  <span className="font-medium text-slate-900">Budget {money(b.budget_usd)}</span>
                </div>
                {b.my_proposal_id && <p className="mt-3 text-xs font-medium text-emerald-700">You sent a proposal</p>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </MarketPage>
  );
};

export const DesignerBrief: React.FC<{
  briefId: string;
  onBack: () => void;
  onDesign: (briefId: string, proposalId?: string) => void;
  onViewProposal: (id: string) => void;
}> = ({ briefId, onBack, onDesign, onViewProposal }) => {
  const [b, setB] = useState<BriefDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<BriefDetail>(`/briefs/${briefId}`).then(setB).catch((e) => setError(e.message));
  }, [briefId]);
  const categories = useMemo(() => summarizeCategories(b?.products ?? []), [b]);

  if (error) return <MarketPage title="Brief"><Alert>{error}</Alert></MarketPage>;
  if (!b) return <MarketPage title="Brief"><p className="text-sm text-slate-500">Loading…</p></MarketPage>;
  const c = b.space_config;
  const intents = Object.entries(c.intents).filter(([, v]) => v).map(([k]) => k.replace(/([A-Z])/g, ' $1').toLowerCase());

  return (
    <MarketPage
      title={b.title}
      subtitle={`${c.spaceType} · ${b.shop_name ?? ''}${b.address ? ` · ${b.address}` : ''}`}
      back={<Button variant="link" onClick={onBack}><ArrowLeft className="w-4 h-4" aria-hidden /> Brief board</Button>}
      actions={
        b.myProposalId ? (
          <Button variant="secondary" onClick={() => onViewProposal(b.myProposalId!)}>View my proposal</Button>
        ) : b.status === 'open' ? (
          <Button onClick={() => onDesign(b.id)}>Design a proposal <ArrowRight className="w-4 h-4" aria-hidden /></Button>
        ) : null
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <Card title="What the retailer wants">
            <p className="text-sm text-slate-800 whitespace-pre-wrap">{b.goals || 'No goals written.'}</p>
          </Card>
          {(c.dimensions.floorplanImageUrl || b.photos.length > 0) && (
            <Card title="Floorplan & photos">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {c.dimensions.floorplanImageUrl && (
                  <a href={c.dimensions.floorplanImageUrl} target="_blank" rel="noopener noreferrer" className="col-span-2 sm:col-span-3 block">
                    <img src={c.dimensions.floorplanImageUrl} alt="Shop floorplan" className="w-full max-h-80 object-contain rounded-lg border border-slate-200 bg-slate-50" />
                  </a>
                )}
                {b.photos.map((ph, i) => (
                  <a key={ph.id} href={ph.url} target="_blank" rel="noopener noreferrer" className="block">
                    <img src={ph.url} alt={ph.original_name ?? `Shop photo ${i + 1}`} loading="lazy" className="w-full aspect-[4/3] object-cover rounded-lg border border-slate-200" />
                  </a>
                ))}
              </div>
            </Card>
          )}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Product catalog ({b.products.length} products)</h2>
            {categories.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">The retailer hasn't added products yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                    <th className="px-5 py-2 font-medium">Category</th><th className="px-3 py-2 font-medium text-right">SKUs</th>
                    <th className="px-3 py-2 font-medium text-right">Sales / mo</th><th className="px-3 py-2 font-medium">Storage</th>
                    <th className="px-3 py-2 font-medium">Fixture</th><th className="px-5 py-2 font-medium">Role</th>
                  </tr></thead>
                  <tbody>
                    {categories.map((cat) => (
                      <tr key={cat.category} className="border-b border-slate-100">
                        <td className="px-5 py-2 font-medium text-slate-900">{cat.category}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{cat.skuCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(cat.monthlyRevenueUsd)}</td>
                        <td className="px-3 py-2">{TEMP_LABEL[cat.temperature]}</td>
                        <td className="px-3 py-2">{FIXTURE_SHORT[cat.fixtureType]}</td>
                        <td className="px-5 py-2"><span className={`px-2 py-0.5 text-xs border rounded-full ${ROLE_LABEL[cat.role].className}`}>{ROLE_LABEL[cat.role].label}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        <aside className="lg:col-span-4 space-y-4">
          <ProjectChat
            briefId={b.id}
            title="Ask the retailer"
            emptyText="Questions about the space or products? Only the retailer sees this conversation."
          />
          <Card title="The space">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-slate-500">Budget</dt><dd className="font-medium">{money(b.budget_usd)}</dd></div>
              <div><dt className="text-xs text-slate-500">Area</dt><dd>{c.dimensions.areaSqm} m²</dd></div>
              <div><dt className="text-xs text-slate-500">Ceiling</dt><dd>{c.dimensions.ceilingHeightM} m</dd></div>
              <div><dt className="text-xs text-slate-500">Seats</dt><dd>{c.dimensions.seatingCapacity}</dd></div>
              <div><dt className="text-xs text-slate-500">Daily visitors</dt><dd>{c.targets.dailyFootfall}</dd></div>
              <div><dt className="text-xs text-slate-500">Staff</dt><dd>{c.targets.staffCount}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-slate-500">Busiest time</dt><dd>{c.targets.peakWindow}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-slate-500">Style</dt><dd>{c.design.interiorStyle} · {c.design.lightingFixture}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-slate-500">Wants</dt><dd className="capitalize">{intents.join(', ') || '—'}</dd></div>
            </dl>
          </Card>
        </aside>
      </div>
    </MarketPage>
  );
};

export const MyProposals: React.FC<{ onOpen: (id: string) => void; onBoard: () => void }> = ({ onOpen, onBoard }) => {
  const [rows, setRows] = useState<ProposalRow[] | null>(null);
  useEffect(() => {
    api<ProposalRow[]>('/proposals/mine').then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <MarketPage title="My proposals">
      {!rows ? <p className="text-sm text-slate-500">Loading…</p> : rows.length === 0 ? (
        <Card><p className="text-sm text-slate-600">You haven't sent any proposals yet. <Button variant="link" onClick={onBoard}>Browse the brief board</Button></p></Card>
      ) : (
        <ul className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {rows.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="w-full text-left px-5 py-4 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1 hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{p.brief_title}</p>
                  <p className="text-sm text-slate-600 truncate">{p.summary}</p>
                </div>
                <span className="font-mono text-sm tabular-nums">{money(p.quote_usd)}</span>
                <ProposalBadge status={p.status} />
                <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </MarketPage>
  );
};
