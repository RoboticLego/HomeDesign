import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, CreditCard, Pencil, X } from 'lucide-react';
import { api } from '../../lib/api';
import { designFromProposal, money, shortDate, type ProposalDetail } from '../../lib/market';
import { Alert, Button, Card, Field, inputClass, useAsync } from '../account/ui';
import { ProposalSummary } from '../studio/ProposalSummary';
import { ProjectChat } from './ProjectChat';
import { MarketPage, ProposalBadge } from './StatusBadge';

interface Props {
  proposalId: string;
  onBack: (briefId: string | null) => void;
  onRevise: (briefId: string, proposalId: string) => void;
  onPay: () => void;
}

export const ProposalReview: React.FC<Props> = ({ proposalId, onBack, onRevise, onPay }) => {
  const [p, setP] = useState<ProposalDetail | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run } = useAsync();

  const load = () => api<ProposalDetail>(`/proposals/${proposalId}`).then(setP);
  useEffect(() => {
    load();
  }, [proposalId]);
  const design = useMemo(() => (p ? designFromProposal(p) : null), [p]);

  if (!p || !design) return <MarketPage title="Proposal" back={<Button variant="link" onClick={() => onBack(null)}><ArrowLeft className="w-4 h-4" aria-hidden /> Back</Button>}><p className="text-sm text-slate-500">Loading…</p></MarketPage>;
  const decidable = p.viewer === 'owner' && p.status === 'submitted' && p.brief_status === 'open';
  const revisable = p.viewer === 'designer' && p.status === 'submitted' && p.brief_status === 'open';

  return (
    <MarketPage
      title={p.studio_name ?? p.designer_name}
      subtitle={<span className="inline-flex flex-wrap items-center gap-2">Proposal for “{p.brief_title}” · sent {shortDate(p.created_at)} · <ProposalBadge status={p.status} /></span>}
      back={<Button variant="link" onClick={() => onBack(p.brief_id)}><ArrowLeft className="w-4 h-4" aria-hidden /> Back</Button>}
      actions={
        <>
          {revisable && <Button onClick={() => onRevise(p.brief_id, p.id)}><Pencil className="w-4 h-4" aria-hidden /> Revise in studio</Button>}
          {revisable && (
            <Button
              variant="danger"
              busy={busy}
              onClick={() => confirm('Withdraw this proposal? The retailer will no longer see it.') && run(async () => { await api(`/proposals/${p.id}/withdraw`, {}); await load(); })}
            >
              Withdraw
            </Button>
          )}
          {p.viewer === 'owner' && p.status === 'accepted' && <Button onClick={onPay}><CreditCard className="w-4 h-4" aria-hidden /> Pay design fee</Button>}
        </>
      }
    >
      <div className="space-y-6">
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card title="The designer's pitch" className="lg:col-span-8">
            <p className="text-sm text-slate-800 whitespace-pre-wrap">{p.summary}</p>
          </Card>
          <Card className="lg:col-span-4">
            <dl className="space-y-3">
              <div className="flex justify-between gap-4"><dt className="text-sm text-slate-600">Design fee</dt><dd className="font-mono font-bold tabular-nums">{money(p.quote_usd)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-sm text-slate-600">Build cost (fixtures, devices, install)</dt><dd className="font-mono tabular-nums">{money(p.costs.totalUsd)}</dd></div>
            </dl>
            {decidable && !rejecting && (
              <div className="mt-5 flex flex-wrap gap-2">
                <Button
                  busy={busy}
                  onClick={() =>
                    confirm('Accept this proposal? Other proposals for this brief will be declined.') &&
                    run(async () => {
                      await api(`/proposals/${p.id}/accept`, {});
                      await load();
                      setNotice('Accepted. The designer has been told and can now see your address. Pay the design fee to get started.');
                    })
                  }
                >
                  <Check className="w-4 h-4" aria-hidden /> Accept
                </Button>
                <Button variant="secondary" onClick={() => setRejecting(true)}><X className="w-4 h-4" aria-hidden /> Decline</Button>
              </div>
            )}
            {rejecting && (
              <form
                className="mt-5 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await api(`/proposals/${p.id}/reject`, { reason: reason || undefined });
                    setRejecting(false);
                    await load();
                  });
                }}
              >
                <Field label="Note to the designer" optional>
                  <textarea className={`${inputClass} min-h-20`} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" busy={busy}>Decline proposal</Button>
                  <Button type="button" variant="secondary" onClick={() => setRejecting(false)}>Cancel</Button>
                </div>
              </form>
            )}
          </Card>
        </div>

        {p.viewer !== 'admin' && (
          <ProjectChat
            briefId={p.brief_id}
            designerId={p.viewer === 'owner' ? p.designer_id : undefined}
            title={p.viewer === 'owner' ? `Chat with ${p.studio_name ?? p.designer_name}` : `Chat with ${p.shop_name}`}
            emptyText="Ask questions or agree changes here. Voice notes are transcribed automatically."
          />
        )}

        <ProposalSummary config={p.space_config} design={design} />
      </div>
    </MarketPage>
  );
};
