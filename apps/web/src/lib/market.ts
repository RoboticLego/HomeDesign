import type {
  CalculationResult,
  MerchandisingPlan,
  ProductInput,
  RetailOptions,
  ShopDesign,
  ShopLayout,
  SpaceConfigInput,
} from '@shopdesign/engine';
import { buildShopDesign } from '@shopdesign/engine';

export interface Shop {
  id: string;
  name: string;
  shop_type: string;
  address: string | null;
  area_sqm: string | null;
  ceiling_height_m: string | null;
  layout_type: 'open-plan' | 'partitioned' | null;
  product_count?: number;
  brief_count?: number;
}

export type BriefStatus = 'draft' | 'open' | 'in_progress' | 'closed';
export type ProposalStatus = 'submitted' | 'accepted' | 'rejected' | 'withdrawn';

export interface BriefRow {
  id: string;
  shop_id?: string;
  title: string;
  goals: string | null;
  budget_usd: string | null;
  status: BriefStatus;
  created_at: string;
  updated_at?: string;
  shop_name?: string;
  shop_type?: string;
  space_type?: string;
  area_sqm?: string | null;
  product_count?: number;
  proposal_count: number;
  my_proposal_id?: string | null;
}

export interface BriefDetail extends BriefRow {
  shop_id: string;
  space_config: SpaceConfigInput;
  address?: string | null;
  viewer: 'owner' | 'designer' | 'admin';
  myProposalId: string | null;
  products: ProductInput[];
  photos: { id: string; url: string; original_name: string | null }[];
}

export interface ProposalRow {
  id: string;
  brief_id?: string;
  status: ProposalStatus;
  summary: string;
  quote_usd: string | null;
  costs: { totalUsd?: number };
  created_at: string;
  designer_name?: string;
  studio_name?: string | null;
  /** Designer is on a plan with priority listing. */
  priority?: boolean;
  brief_title?: string;
  brief_status?: BriefStatus;
}

export interface ProposalDetail extends ProposalRow {
  brief_id: string;
  designer_id: string;
  brief_title: string;
  brief_status: BriefStatus;
  shop_name: string;
  space_config: SpaceConfigInput;
  layout: ShopLayout;
  merchandising: MerchandisingPlan;
  retail_options: Partial<RetailOptions>;
  device_plan: Pick<CalculationResult, 'nodes' | 'bomItems' | 'macMini' | 'rfProtocolRule' | 'roi'>;
  fixture_bom: ShopDesign['fixtureBom'];
  costs: ShopDesign['costs'];
  viewer: 'owner' | 'designer' | 'admin';
  products: ProductInput[];
}

/**
 * Rebuilds the full design for display from what was saved. The saved prices
 * win, so the retailer sees exactly what was quoted even if the catalog changes.
 */
export function designFromProposal(p: ProposalDetail): ShopDesign {
  const design = buildShopDesign({
    config: p.space_config,
    products: p.products,
    layout: p.layout,
    merchandising: p.merchandising,
    retailOptions: p.retail_options,
    nodes: p.device_plan.nodes,
  });
  return {
    ...design,
    devicePlan: { ...design.devicePlan, ...p.device_plan },
    fixtureBom: p.fixture_bom,
    costs: p.costs,
  };
}

export const BRIEF_STATUS: Record<BriefStatus, [string, string]> = {
  draft: ['Draft', 'bg-slate-100 text-slate-700'],
  open: ['Open for proposals', 'bg-blue-50 text-blue-700'],
  in_progress: ['In progress', 'bg-emerald-50 text-emerald-700'],
  closed: ['Closed', 'bg-slate-100 text-slate-500'],
};

export const PROPOSAL_STATUS: Record<ProposalStatus, [string, string]> = {
  submitted: ['Waiting for decision', 'bg-amber-50 text-amber-800'],
  accepted: ['Accepted', 'bg-emerald-50 text-emerald-700'],
  rejected: ['Not chosen', 'bg-slate-100 text-slate-600'],
  withdrawn: ['Withdrawn', 'bg-slate-100 text-slate-500'],
};

export const money = (v: string | number | null | undefined) =>
  v == null || v === '' ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(v));

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
