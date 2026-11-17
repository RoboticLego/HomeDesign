import React from 'react';
import { BRIEF_STATUS, PROPOSAL_STATUS, type BriefStatus, type ProposalStatus } from '../../lib/market';

export const BriefBadge: React.FC<{ status: BriefStatus }> = ({ status }) => {
  const [label, cls] = BRIEF_STATUS[status];
  return <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${cls}`}>{label}</span>;
};

export const ProposalBadge: React.FC<{ status: ProposalStatus }> = ({ status }) => {
  const [label, cls] = PROPOSAL_STATUS[status];
  return <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${cls}`}>{label}</span>;
};

/** Page wrapper for the marketplace screens (wider than the account pages). */
export const MarketPage: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  subtitle,
  actions,
  back,
  children,
}) => (
  <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-10">
    {back && <div className="mb-4">{back}</div>}
    <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 break-words">{title}</h1>
        {subtitle && <div className="mt-1.5 text-sm text-slate-600">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    {children}
  </div>
);
