import React, { useMemo } from 'react';
import { Download, Printer } from 'lucide-react';
import { BomLineItem, NodeRole, ShopDesign, SpaceConfigInput } from '@shopdesign/engine';
import { categoryColor, downloadFile, FIXTURE_SHORT, usd } from './retailUi';

const ROLE_INFO: Record<NodeRole, { label: string; color: string; layer: string }> = {
  'zone-mmwave': { label: 'Seat / zone presence', color: '#2563eb', layer: 'Space' },
  'entrance-counter': { label: 'Entrance counter & queue display', color: '#d97706', layer: 'Space' },
  'atmosphere-env': { label: 'Lux, CO₂ & sound', color: '#16a34a', layer: 'Space' },
  'equipment-ct': { label: 'Equipment power & vibration', color: '#334155', layer: 'Space' },
  'chiller-temp': { label: 'Chiller temperature & door', color: '#0891b2', layer: 'Products' },
  'shelf-weight': { label: 'Shelf stock weight', color: '#7c3aed', layer: 'Products' },
  'people-counter': { label: 'Footfall heatmap radar', color: '#e11d48', layer: 'Layout' },
  'lighting-control': { label: 'Zone lighting control', color: '#ca8a04', layer: 'Layout' },
  'esl-gateway': { label: 'E-ink label access point', color: '#0f766e', layer: 'Products' },
  'ip-camera': { label: 'AI camera (analysed on a Jetson)', color: '#9333ea', layer: 'Vision' },
  'vision-jetson': { label: 'Jetson vision node', color: '#65a30d', layer: 'Vision' },
  'door-access': { label: 'Door access controller', color: '#b45309', layer: 'Staffless' },
  'mac-mini-hub': { label: 'Local AI hub', color: '#0f172a', layer: 'Hub' },
};

export const ProposalSummary: React.FC<{ config: SpaceConfigInput; design: ShopDesign }> = ({ config, design }) => {
  const { layout, merchandising, categories, devicePlan, fixtureBom, costs } = design;
  const colorOf = useMemo(() => new Map(categories.map((c, i) => [c.category, categoryColor(i)])), [categories]);
  const fixtureById = useMemo(() => new Map(layout.fixtures.map((f) => [f.id, f])), [layout]);
  const zoneById = useMemo(() => new Map(layout.zones.map((z) => [z.id, z])), [layout]);

  const merchRows = categories.map((c) => {
    const as = merchandising.assignments.filter((a) => a.category === c.category);
    return { c, as, reason: as[0]?.reason ?? 'Not placed — add a compatible fixture' };
  });

  const deviceGroups = useMemo(() => {
    const m = new Map<NodeRole, number>();
    for (const n of devicePlan.nodes) m.set(n.role, (m.get(n.role) ?? 0) + 1);
    return [...m.entries()];
  }, [devicePlan.nodes]);

  const deviceItems = devicePlan.bomItems.filter((b) => b.quantity > 0);
  const partsCsv = () => {
    const lines: (string | number)[][] = [['Section', 'SKU', 'Item', 'Qty', 'Unit USD', 'Total USD', 'Notes']];
    const add = (section: string, items: BomLineItem[]) =>
      items.forEach((i) => lines.push([section, i.sku, i.name, i.quantity, i.unitPriceUsd.toFixed(2), i.totalUsd.toFixed(2), i.notes]));
    add('Fixtures', fixtureBom);
    add('Devices', deviceItems);
    lines.push(['Installation', '', 'Fixture installation', 1, costs.fixtureInstallUsd, costs.fixtureInstallUsd, '8% of fixtures']);
    lines.push(['Installation', '', 'Device installation & commissioning', 1, costs.deviceInstallUsd, costs.deviceInstallUsd, '']);
    lines.push(['Total', '', '', '', '', costs.totalUsd.toFixed(2), '']);
    const csv = lines.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile(`${config.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-parts-list.csv`, csv, 'text/csv');
  };

  const stats: [string, string][] = [
    ['Fixtures', String(layout.fixtures.length)],
    ['Categories placed', `${categories.length - merchandising.unassigned.length} / ${categories.length}`],
    ['Smart devices', String(devicePlan.nodes.length)],
    ['Project total', usd(costs.totalUsd)],
    ['Device payback', `${devicePlan.roi.paybackMonths} months`],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 max-w-2xl">
          The complete proposal for {config.projectName}: where everything goes, what sells where, and the smart devices that run it — with a costed parts list.
        </p>
        <div className="flex gap-2 print:hidden">
          <button type="button" onClick={partsCsv} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50">
            <Download className="w-3.5 h-3.5" aria-hidden /> Parts list CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50">
            <Printer className="w-3.5 h-3.5" aria-hidden /> Print
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border border-slate-200 rounded-xl bg-white divide-x divide-y lg:divide-y-0 divide-slate-200 overflow-hidden">
        {stats.map(([k, v]) => (
          <div key={k} className="p-4">
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Layers 1 + 3 overlaid */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Layout, merchandising & devices</h2>
          <div className="aspect-[16/10] bg-slate-50">
            <svg viewBox="0 0 160 100" className="w-full h-full" role="img" aria-label="Floor plan showing fixtures coloured by product category and smart device positions">
              <rect x="0.4" y="0.4" width="159.2" height="99.2" fill="#fff" stroke="#0f172a" strokeWidth="0.8" />
              {layout.zones.map((z) => (
                <g key={z.id}>
                  <rect x={z.x * 1.6} y={z.y} width={z.w * 1.6} height={z.h} fill="#f8fafc" stroke="#e2e8f0" strokeWidth="0.25" />
                  <text x={z.x * 1.6 + 1.2} y={z.y + 3} fontSize="2.2" fill="#94a3b8" fontFamily="IBM Plex Mono, monospace">{z.name.toUpperCase()}</text>
                </g>
              ))}
              <polyline points={layout.circulation.map((p) => `${p.x * 1.6},${p.y}`).join(' ')} fill="none" stroke="#94a3b8" strokeWidth="0.4" strokeDasharray="1.4 1" />
              {layout.fixtures.map((f) => {
                const first = merchandising.assignments.find((a) => a.fixtureId === f.id);
                const fill = first ? colorOf.get(first.category) : '#cbd5e1';
                return (
                  <rect key={f.id} x={f.x * 1.6} y={f.y} width={f.w * 1.6} height={f.h} rx="0.6" fill={fill} fillOpacity="0.28" stroke={fill} strokeWidth="0.4">
                    <title>{f.label}</title>
                  </rect>
                );
              })}
              {devicePlan.nodes.map((n) => (
                <circle key={n.id} cx={n.xPercent * 1.6} cy={n.yPercent} r={n.role === 'mac-mini-hub' ? 1.8 : 1.2} fill={ROLE_INFO[n.role].color} stroke="#fff" strokeWidth="0.35">
                  <title>{n.label}</title>
                </circle>
              ))}
            </svg>
          </div>
          <div className="px-5 py-3 border-t border-slate-200 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-700">
            {categories.map((c) => (
              <span key={c.category} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colorOf.get(c.category) }} aria-hidden /> {c.category}
              </span>
            ))}
          </div>
        </section>

        {/* Layer 3 summary */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl">
          <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Smart devices & AI</h2>
          <ul className="divide-y divide-slate-100">
            {deviceGroups.map(([role, n]) => (
              <li key={role} className="px-5 py-2.5 flex items-center gap-3 text-sm">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ROLE_INFO[role].color }} aria-hidden />
                <span className="flex-1 text-slate-800">{ROLE_INFO[role].label}</span>
                <span className="text-xs text-slate-400">{ROLE_INFO[role].layer}</span>
                <span className="font-mono tabular-nums text-slate-900 w-6 text-right">{n}</span>
              </li>
            ))}
          </ul>
          <p className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
            {devicePlan.macMini.model} · {devicePlan.rfProtocolRule.primaryProtocol}. All sensor data stays in the shop.
          </p>
        </section>
      </div>

      {/* Layer 2 */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Merchandising plan</h2>
        {categories.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No product catalog yet — import one on the Products tab.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                  <th className="px-5 py-2.5 font-medium">Category</th>
                  <th className="px-3 py-2.5 font-medium">Where</th>
                  <th className="px-3 py-2.5 font-medium text-right">SKUs</th>
                  <th className="px-5 py-2.5 font-medium">Why</th>
                </tr>
              </thead>
              <tbody>
                {merchRows.map(({ c, as, reason }) => (
                  <tr key={c.category} className="border-b border-slate-100 align-top">
                    <td className="px-5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                      <span className="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle" style={{ background: colorOf.get(c.category) }} aria-hidden />
                      {c.category}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {as.length === 0 ? <span className="text-red-600">Not placed</span> : as.map((a) => {
                        const f = fixtureById.get(a.fixtureId);
                        return <div key={a.fixtureId}>{f ? `${FIXTURE_SHORT[f.type]} · ${zoneById.get(f.zoneId)?.name ?? ''}` : a.fixtureId}</div>;
                      })}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{c.skuCount}</td>
                    <td className="px-5 py-2.5 text-slate-600">{reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Costed parts list */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <h2 className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Costed parts list</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                <th className="px-5 py-2.5 font-medium">Item</th>
                <th className="px-3 py-2.5 font-medium text-right">Qty</th>
                <th className="px-3 py-2.5 font-medium text-right">Unit</th>
                <th className="px-5 py-2.5 font-medium text-right">Total</th>
              </tr>
            </thead>
            {([['Fixtures & shelving', fixtureBom, costs.fixturesUsd], ['Smart devices & hub', deviceItems, costs.devicesUsd]] as const).map(([title, items, sub]) => (
              <tbody key={title}>
                <tr className="bg-slate-50"><th colSpan={4} scope="colgroup" className="px-5 py-2 text-left text-xs font-semibold text-slate-700">{title}</th></tr>
                {items.map((i) => (
                  <tr key={i.sku} className="border-b border-slate-100">
                    <td className="px-5 py-2"><span className="text-slate-900">{i.name}</span><span className="block text-xs text-slate-500">{i.notes}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{i.quantity}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{usd(i.unitPriceUsd, 2)}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{usd(i.totalUsd, 2)}</td>
                  </tr>
                ))}
                <tr className="border-b border-slate-200"><td colSpan={3} className="px-5 py-2 text-right text-xs text-slate-500">Subtotal</td><td className="px-5 py-2 text-right font-medium tabular-nums">{usd(sub, 2)}</td></tr>
              </tbody>
            ))}
            <tbody>
              <tr className="bg-slate-50"><th colSpan={4} scope="colgroup" className="px-5 py-2 text-left text-xs font-semibold text-slate-700">Installation</th></tr>
              <tr className="border-b border-slate-100"><td className="px-5 py-2" colSpan={3}>Fixture installation (8% of fixtures)</td><td className="px-5 py-2 text-right tabular-nums">{usd(costs.fixtureInstallUsd, 2)}</td></tr>
              <tr className="border-b border-slate-200"><td className="px-5 py-2" colSpan={3}>Device installation & commissioning</td><td className="px-5 py-2 text-right tabular-nums">{usd(costs.deviceInstallUsd, 2)}</td></tr>
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="px-5 py-3 text-right font-display font-semibold text-slate-900">Project total</td>
                <td className="px-5 py-3 text-right font-mono text-base font-bold tabular-nums text-slate-900">{usd(costs.totalUsd, 2)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
          Expected monthly benefit {usd(devicePlan.roi.monthlyTotalBenefitUsd)}
          {devicePlan.roi.monthlyRetailGainUsd > 0 && <> (incl. {usd(devicePlan.roi.monthlyRetailGainUsd)} from cold-chain, stock and footfall systems)</>}.
          Fixture prices are indicative supply prices; get quotes before ordering.
        </p>
      </section>
    </div>
  );
};
