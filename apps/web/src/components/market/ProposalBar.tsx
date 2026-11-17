import React, { useState } from 'react';
import { Send, X } from 'lucide-react';
import { Alert, Button, inputClass, useAsync } from '../account/ui';

export interface ProposalContext {
  briefId: string;
  briefTitle: string;
  proposalId: string | null;
  summary: string;
  quoteUsd: string;
  /** The brief's space inputs; the server always uses these, not studio edits. */
  briefConfigJson: string;
}

interface Props {
  ctx: ProposalContext;
  configChanged: boolean;
  warnings: string[];
  onChange: (ctx: ProposalContext) => void;
  onSubmit: () => Promise<void>;
  onLeave: () => void;
}

/** Sticky bar shown above the studio while a designer works on a proposal. */
export const ProposalBar: React.FC<Props> = ({ ctx, configChanged, warnings, onChange, onSubmit, onLeave }) => {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAsync();
  return (
    <div className="bg-blue-50 border-b border-blue-200">
      <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-blue-950">
            {ctx.proposalId ? 'Revising your proposal for' : 'Designing a proposal for'} <strong>{ctx.briefTitle}</strong>
            <span className="text-blue-800"> · the space and catalog come from the retailer's brief</span>
          </p>
          <div className="flex gap-2">
            <Button onClick={() => setOpen(!open)} aria-expanded={open}>
              <Send className="w-4 h-4" aria-hidden /> {ctx.proposalId ? 'Send update' : 'Send proposal'}
            </Button>
            <Button variant="secondary" onClick={onLeave}><X className="w-4 h-4" aria-hidden /> Leave</Button>
          </div>
        </div>
        {open && (
          <form
            className="mt-4 grid gap-4 md:grid-cols-[1fr_12rem_auto] items-start"
            onSubmit={(e) => {
              e.preventDefault();
              run(onSubmit);
            }}
          >
            <label className="block">
              <span className="block text-xs font-medium text-slate-800 mb-1">Your pitch to the retailer</span>
              <textarea
                className={`${inputClass} min-h-24`}
                required
                maxLength={5000}
                placeholder="What you changed, why it will sell more, and how long it takes."
                value={ctx.summary}
                onChange={(e) => onChange({ ...ctx, summary: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-800 mb-1">Your design fee (USD)</span>
              <input className={inputClass} type="number" min={0} step={50} value={ctx.quoteUsd} onChange={(e) => onChange({ ...ctx, quoteUsd: e.target.value })} />
              <span className="block mt-1 text-xs text-slate-500">Fixtures and devices are costed separately in the parts list.</span>
            </label>
            <div className="md:pt-5">
              <Button type="submit" busy={busy} disabled={!ctx.summary.trim()}>{ctx.proposalId ? 'Send update' : 'Send to retailer'}</Button>
            </div>
            <div className="md:col-span-3 space-y-2">
              {configChanged && <Alert tone="info">You changed the space inputs in the wizard. The retailer's original inputs are used for the proposal, so review it on the Proposal tab after sending.</Alert>}
              {warnings.length > 0 && <Alert tone="info">Before sending: {warnings.join(' · ')}</Alert>}
              {error && <Alert>{error}</Alert>}
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
