import React, { useState } from 'react';
import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import {
  CalculationResult,
  MerchandisingPlan,
  ProductInput,
  RetailOptions,
  SensorNode,
  ShopDesign,
  ShopLayout,
  SpaceConfigInput,
} from '@shopdesign/engine';
import { FloorplanEditor } from './FloorplanEditor';
import { HardwareBomTable } from './HardwareBomTable';
import { LayoutPlanner } from './LayoutPlanner';
import { ProductCatalog } from './ProductCatalog';
import { ProposalSummary } from './ProposalSummary';

export type StudioTab = 'products' | 'layout' | 'floorplan' | 'bom' | 'proposal';

const TABS: { id: StudioTab; label: string }[] = [
  { id: 'products', label: 'Products' },
  { id: 'layout', label: 'Layout & merchandising' },
  { id: 'floorplan', label: 'Devices' },
  { id: 'bom', label: 'Device BOM & ROI' },
  { id: 'proposal', label: 'Proposal' },
];

interface SpaceStudioProps {
  config: SpaceConfigInput;
  result: CalculationResult;
  onUpdateNodes: (nodes: SensorNode[]) => void;
  onResetNodes: () => void;
  onEditWizard: () => void;
  onOpenVisual4Story: () => void;
  design: ShopDesign;
  products: ProductInput[];
  onProductsChange: (products: ProductInput[]) => void;
  onLayoutChange: (layout: ShopLayout, merchandising: MerchandisingPlan | null) => void;
  onMerchandisingChange: (plan: MerchandisingPlan | null) => void;
  onRetailOptionsChange: (options: Partial<RetailOptions>) => void;
  onRegenerateLayout: () => void;
  catalogLocked?: boolean;
}

export const SpaceStudio: React.FC<SpaceStudioProps> = ({
  config,
  result,
  onUpdateNodes,
  onResetNodes,
  onEditWizard,
  onOpenVisual4Story,
  design,
  products,
  onProductsChange,
  onLayoutChange,
  onMerchandisingChange,
  onRetailOptionsChange,
  onRegenerateLayout,
  catalogLocked = false,
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>(products.length ? 'layout' : 'products');

  return (
    <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-8 lg:py-10 space-y-8">
      {/* Studio Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-slate-200 pb-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{config.spaceType}</span>
            <span aria-hidden="true">·</span>
            <span>{config.dimensions.areaSqm} sqm</span>
            <span aria-hidden="true">·</span>
            <span>{result.xiaoNodeCount} XIAO ESP32C6 nodes</span>
            <span aria-hidden="true">·</span>
            <span>{result.rfProtocolRule.primaryProtocol}</span>
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">
            {config.projectName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Studio views" className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={studioTab === t.id}
                onClick={() => setStudioTab(t.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  studioTab === t.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onEditWizard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Edit Inputs</span>
          </button>

          <button
            type="button"
            onClick={onOpenVisual4Story}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Visual4Story Bridge</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Key Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4 lg:p-5 space-y-1">
          <div className="text-xs text-slate-500">Edge Controllers</div>
          <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
            {result.xiaoNodeCount} XIAO C6
          </div>
        </div>
        <div className="p-4 lg:p-5 space-y-1">
          <div className="text-xs text-slate-500">AI Hub Tier</div>
          <div className="font-display text-base lg:text-lg font-semibold text-slate-900 truncate">
            {result.macMini.platform === 'dgx-spark' ? 'DGX Spark' : 'M4'} · {result.macMini.ramGb}GB RAM
          </div>
        </div>
        <div className="p-4 lg:p-5 space-y-1">
          <div className="text-xs text-slate-500">Hardware Subtotal</div>
          <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
            ${result.roi.hardwareSubtotalUsd.toLocaleString()}
          </div>
        </div>
        <div className="p-4 lg:p-5 space-y-1">
          <div className="text-xs text-slate-500">Projected Payback</div>
          <div className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
            {result.roi.paybackMonths} months
          </div>
        </div>
      </div>

      {studioTab === 'products' && (
        <ProductCatalog products={products} categories={design.categories} onChange={onProductsChange} locked={catalogLocked} />
      )}
      {studioTab === 'layout' && (
        <LayoutPlanner
          design={design}
          onLayoutChange={onLayoutChange}
          onMerchandisingChange={onMerchandisingChange}
          onRetailOptionsChange={onRetailOptionsChange}
          onRegenerate={onRegenerateLayout}
        />
      )}
      {studioTab === 'floorplan' && (
        <FloorplanEditor
          config={config}
          nodes={result.nodes}
          rfProtocol={result.rfProtocolRule.primaryProtocol}
          onUpdateNodes={onUpdateNodes}
          onResetLayout={onResetNodes}
          layout={design.layout}
        />
      )}
      {studioTab === 'bom' && <HardwareBomTable config={config} result={result} />}
      {studioTab === 'proposal' && <ProposalSummary config={config} design={design} />}
    </div>
  );
};
