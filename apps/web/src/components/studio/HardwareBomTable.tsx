import React from 'react';
import { Download } from 'lucide-react';
import { CalculationResult, SpaceConfigInput } from '@shopdesign/engine';

interface HardwareBomTableProps {
  config: SpaceConfigInput;
  result: CalculationResult;
}

export const HardwareBomTable: React.FC<HardwareBomTableProps> = ({
  config,
  result,
}) => {
  const handleDownloadCsv = () => {
    const header = ['SKU', 'Component', 'Category', 'Qty', 'Unit USD', 'Total USD', 'Notes'];
    const rows = result.bomItems.map((item) => [
      item.sku,
      `"${item.name.replace(/"/g, '""')}"`,
      item.category,
      String(item.quantity),
      item.unitPriceUsd.toFixed(2),
      item.totalUsd.toFixed(2),
      `"${item.notes.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-bom.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Top Architecture Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div className="text-xs font-medium text-slate-500">
                Central Compute Sizing
              </div>
              <h3 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
                {result.macMini.model}
              </h3>
            </div>
            <div className="font-mono text-xs text-slate-600 tabular-nums">
              {result.macMini.chip} · {result.macMini.ramGb}GB RAM
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            {result.macMini.rationale}
          </p>

          <div className="space-y-1.5 pt-1">
            <div className="text-xs font-medium text-slate-700">
              Assigned Local Workloads
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-600">
              {result.macMini.workloads.map((w) => (
                <li key={w} className="flex items-start gap-2">
                  <span className="text-blue-600 font-bold" aria-hidden="true">
                    ·
                  </span>
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="border-b border-slate-100 pb-4">
            <div className="text-xs font-medium text-slate-500">
              ROI & Payback Estimator
            </div>
            <div className="flex items-baseline justify-between gap-4 mt-1">
              <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                {result.roi.paybackMonths} months
              </span>
              <span className="font-mono text-xs font-medium text-emerald-700 tabular-nums">
                +${result.roi.monthlyTotalBenefitUsd.toLocaleString()}/mo projected gain
              </span>
            </div>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Hardware Subtotal</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                ${result.roi.hardwareSubtotalUsd.toLocaleString()}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Estimated Cabling & Mount Install</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                ${result.roi.installEstimateUsd.toLocaleString()}
              </dd>
            </div>
            <div className="flex justify-between gap-4 pt-2 border-t border-slate-100">
              <dt className="font-medium text-slate-900">Total Turnkey CapEx</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                ${result.roi.totalCapexUsd.toLocaleString()}
              </dd>
            </div>
            <div className="flex justify-between gap-4 pt-2 border-t border-slate-100">
              <dt className="text-slate-600">Monthly HVAC / Lighting Savings</dt>
              <dd className="font-mono text-emerald-700 tabular-nums">
                +${result.roi.monthlyEnergySavingsUsd.toLocaleString()}/mo
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">Rush-Hour Table Turnover Gain</dt>
              <dd className="font-mono text-emerald-700 tabular-nums">
                +${result.roi.monthlyTurnoverGainUsd.toLocaleString()}/mo
              </dd>
            </div>
            {result.roi.monthlyRetailGainUsd > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-slate-600">Spoilage, Stock-out & Footfall Gains</dt>
                <dd className="font-mono text-emerald-700 tabular-nums">
                  +${result.roi.monthlyRetailGainUsd.toLocaleString()}/mo
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* Itemized Hardware BOM Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Itemized Bill of Materials
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {result.xiaoNodeCount} edge nodes · {result.rfProtocolRule.channelPlan}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-3 px-6">SKU</th>
                <th className="py-3 px-4">Component</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Qty</th>
                <th className="py-3 px-4 text-right">Unit Price</th>
                <th className="py-3 px-6 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {result.bomItems.map((item) => (
                <tr key={item.sku} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3.5 px-6 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {item.sku}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-slate-900">{item.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{item.notes}</div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {item.category}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {item.quantity}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    ${item.unitPriceUsd.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-6 text-right font-mono font-medium tabular-nums text-slate-900">
                    ${item.totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/80">
                <td colSpan={5} className="py-3.5 px-6 text-right text-xs font-medium text-slate-600">
                  Hardware Subtotal (excl. installation)
                </td>
                <td className="py-3.5 px-6 text-right font-mono text-base font-bold tabular-nums text-slate-900">
                  ${result.roi.hardwareSubtotalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
