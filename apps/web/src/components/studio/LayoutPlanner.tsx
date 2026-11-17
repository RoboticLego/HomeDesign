import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, RotateCcw, Shuffle, Trash2 } from 'lucide-react';
import {
  CategorySummary,
  Fixture,
  FIXTURE_SPECS,
  FIXTURE_TYPES,
  FixtureType,
  isCompatible,
  MerchandisingPlan,
  RetailOptions,
  ShopDesign,
  ShopLayout,
  ZoneKind,
  zoneAt,
} from '@shopdesign/engine';
import { categoryColor, FIXTURE_SHORT, ROLE_LABEL } from './retailUi';

interface Props {
  design: ShopDesign;
  onLayoutChange: (layout: ShopLayout, merchandising: MerchandisingPlan | null) => void;
  onMerchandisingChange: (plan: MerchandisingPlan | null) => void;
  onRetailOptionsChange: (options: Partial<RetailOptions>) => void;
  onRegenerate: () => void;
}

const ZONE_FILL: Record<ZoneKind, string> = {
  entrance: '#f1f5f9',
  checkout: '#fef3c7',
  feature: '#ede9fe',
  destination: '#cffafe',
  sales: '#f8fafc',
  seating: '#ecfccb',
  service: '#e2e8f0',
};

const RETAIL_SYSTEMS: { key: keyof RetailOptions; label: string; text: string }[] = [
  { key: 'coldChain', label: 'Cold-chain monitoring', text: 'Probe + door sensor in every chiller, freezer and pastry case' },
  { key: 'stockMonitoring', label: 'Shelf stock weight', text: 'Load cells under fixtures holding hero ranges' },
  { key: 'footfallHeatmap', label: 'Footfall heatmap', text: 'Anonymous multi-target radar over the trading floor' },
  { key: 'lightingControl', label: 'Zone lighting control', text: 'Dimming for the power wall, main floor and back wall' },
  { key: 'electronicShelfLabels', label: 'E-ink price labels', text: 'One label per SKU, prices pushed from the hub' },
];

const round = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Toggle a category on a fixture and spread its SKUs over the fixtures it's on. */
function setCategoryOnFixture(plan: MerchandisingPlan, categories: CategorySummary[], category: string, fixtureId: string, on: boolean): MerchandisingPlan {
  let assignments = plan.assignments.filter((a) => !(a.category === category && a.fixtureId === fixtureId)).map((a) => ({ ...a }));
  if (on) assignments.push({ category, fixtureId, skuCount: 0, reason: 'Placed by designer' });
  const total = categories.find((c) => c.category === category)?.skuCount ?? 0;
  const mine = assignments.filter((a) => a.category === category);
  let left = total;
  const per = mine.length ? Math.ceil(total / mine.length) : 0;
  for (const a of mine) {
    a.skuCount = Math.min(per, left);
    left -= a.skuCount;
  }
  assignments = assignments.filter((a) => a.category !== category || a.skuCount > 0 || a.fixtureId === fixtureId);
  const unassigned = categories.filter((c) => !assignments.some((a) => a.category === c.category)).map((c) => c.category);
  return { assignments, unassigned };
}

function dropFixture(plan: MerchandisingPlan, categories: CategorySummary[], fixtureId: string): MerchandisingPlan {
  const affected = new Set(plan.assignments.filter((a) => a.fixtureId === fixtureId).map((a) => a.category));
  let next: MerchandisingPlan = { assignments: plan.assignments.filter((a) => a.fixtureId !== fixtureId), unassigned: plan.unassigned };
  // Re-spread the SKUs of affected categories over their remaining fixtures.
  for (const cat of affected) {
    const other = next.assignments.find((a) => a.category === cat);
    next = other ? setCategoryOnFixture(next, categories, cat, other.fixtureId, true) : next;
  }
  const unassigned = categories.filter((c) => !next.assignments.some((a) => a.category === c.category)).map((c) => c.category);
  return { ...next, unassigned };
}

export const LayoutPlanner: React.FC<Props> = ({ design, onLayoutChange, onMerchandisingChange, onRetailOptionsChange, onRegenerate }) => {
  const { layout, merchandising, categories } = design;
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(layout.fixtures[0]?.id ?? null);
  const [newType, setNewType] = useState<FixtureType>('gondola');

  const colorOf = useMemo(() => new Map(categories.map((c, i) => [c.category, categoryColor(i)])), [categories]);
  const selected = layout.fixtures.find((f) => f.id === selectedId) ?? null;
  const used = (fixtureId: string) => merchandising.assignments.filter((a) => a.fixtureId === fixtureId).reduce((s, a) => s + a.skuCount, 0);

  const updateFixture = (id: string, patch: Partial<Fixture>, merch: MerchandisingPlan | null = merchandising) =>
    onLayoutChange({ ...layout, fixtures: layout.fixtures.map((f) => (f.id === id ? { ...f, ...patch } : f)) }, merch);

  const toPercent = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };

  const onPointerDown = (e: React.PointerEvent, f: Fixture) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toPercent(e);
    drag.current = { id: f.id, dx: p.x - f.x, dy: p.y - f.y };
    setSelectedId(f.id);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const f = layout.fixtures.find((x) => x.id === drag.current!.id);
    if (!f) return;
    const p = toPercent(e);
    const x = round(clamp(p.x - drag.current.dx, 0, 100 - f.w));
    const y = round(clamp(p.y - drag.current.dy, 0, 100 - f.h));
    const zone = zoneAt(layout, x + f.w / 2, y + f.h / 2);
    updateFixture(f.id, { x, y, zoneId: zone?.id ?? f.zoneId });
  };

  const onKey = (e: React.KeyboardEvent, f: Fixture) => {
    const step = e.shiftKey ? 5 : 1;
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (delta[e.key]) {
      e.preventDefault();
      const x = round(clamp(f.x + delta[e.key][0], 0, 100 - f.w));
      const y = round(clamp(f.y + delta[e.key][1], 0, 100 - f.h));
      updateFixture(f.id, { x, y, zoneId: zoneAt(layout, x + f.w / 2, y + f.h / 2)?.id ?? f.zoneId });
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeFixture(f.id);
    }
  };

  const addFixture = () => {
    const spec = FIXTURE_SPECS[newType];
    const sales = layout.zones.find((z) => z.kind === 'sales') ?? layout.zones[0];
    const n = layout.fixtures.filter((f) => f.type === newType).length + 1;
    let i = layout.fixtures.length + 1;
    while (layout.fixtures.some((f) => f.id === `fx-${i}`)) i++;
    const f: Fixture = {
      id: `fx-${i}`, type: newType, label: `${spec.label} ${n}`, zoneId: sales.id,
      x: round(sales.x + sales.w / 2 - spec.w / 2), y: round(sales.y + sales.h / 2 - spec.h / 2), w: spec.w, h: spec.h,
    };
    onLayoutChange({ ...layout, fixtures: [...layout.fixtures, f] }, merchandising);
    setSelectedId(f.id);
  };

  const removeFixture = (id: string) => {
    onLayoutChange({ ...layout, fixtures: layout.fixtures.filter((f) => f.id !== id) }, dropFixture(merchandising, categories, id));
    setSelectedId(null);
  };

  const changeType = (f: Fixture, type: FixtureType) => {
    // Keep only categories that still fit (e.g. no dairy on a shelf).
    let plan = merchandising;
    for (const a of merchandising.assignments.filter((a) => a.fixtureId === f.id)) {
      const c = categories.find((cc) => cc.category === a.category);
      if (c && !isCompatible(c, type)) plan = setCategoryOnFixture(plan, categories, a.category, f.id, false);
    }
    const spec = FIXTURE_SPECS[type];
    updateFixture(f.id, { type, w: spec.w, h: spec.h, x: round(clamp(f.x, 0, 100 - spec.w)), y: round(clamp(f.y, 0, 100 - spec.h)) }, plan);
  };

  const zoneName = (id: string) => layout.zones.find((z) => z.id === id)?.name ?? '—';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <p className="text-xs text-slate-600">
            <span className="font-semibold text-slate-900">Layout & merchandising</span> · drag fixtures, or select one and use arrow keys (Shift = 5×)
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => onMerchandisingChange(null)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-md hover:bg-slate-50">
              <Shuffle className="w-3.5 h-3.5" aria-hidden /> Re-assign products
            </button>
            <button type="button" onClick={onRegenerate} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-md hover:bg-slate-50">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden /> Regenerate
            </button>
          </div>
        </div>

        <div
          ref={canvasRef}
          className="relative w-full aspect-[16/10] drafting-grid bg-slate-50 select-none touch-none"
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onPointerDown={() => setSelectedId(null)}
        >
          <svg viewBox="0 0 160 100" className="absolute inset-0 w-full h-full" role="img" aria-label="Shop floor plan with zones, fixtures and customer route">
            <defs>
              <marker id="route-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto">
                <path d="M0,0 L6,3 L0,6 z" fill="#2563eb" />
              </marker>
            </defs>
            <rect x="0.4" y="0.4" width="159.2" height="99.2" fill="none" stroke="#0f172a" strokeWidth="0.8" />
            {layout.zones.map((z) => (
              <g key={z.id}>
                <rect x={z.x * 1.6} y={z.y} width={z.w * 1.6} height={z.h} fill={ZONE_FILL[z.kind]} stroke="#cbd5e1" strokeWidth="0.25" strokeDasharray="1 0.8" />
                <text x={z.x * 1.6 + 1.2} y={z.y + 3} fontSize="2.3" fill="#64748b" fontFamily="IBM Plex Mono, monospace">{z.name.toUpperCase()}</text>
              </g>
            ))}
            <polyline
              points={layout.circulation.map((p) => `${p.x * 1.6},${p.y}`).join(' ')}
              fill="none" stroke="#2563eb" strokeWidth="0.5" strokeDasharray="1.6 1.2" strokeOpacity="0.7" markerEnd="url(#route-arrow)"
            />
            {layout.fixtures.map((f) => {
              const cats = merchandising.assignments.filter((a) => a.fixtureId === f.id);
              const isSel = f.id === selectedId;
              const x = f.x * 1.6, w = f.w * 1.6;
              return (
                <g
                  key={f.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${f.label}${cats.length ? `: ${cats.map((c) => c.category).join(', ')}` : ', empty'}`}
                  aria-pressed={isSel}
                  onPointerDown={(e) => onPointerDown(e, f)}
                  onFocus={() => setSelectedId(f.id)}
                  onKeyDown={(e) => onKey(e, f)}
                  className="cursor-grab focus:outline-none"
                >
                  <rect x={x} y={f.y} width={w} height={f.h} rx="0.6"
                    fill={FIXTURE_SPECS[f.type].temperature !== 'ambient' ? '#ecfeff' : '#ffffff'}
                    stroke={isSel ? '#2563eb' : '#64748b'} strokeWidth={isSel ? 0.7 : 0.35} />
                  {cats.map((a, i) => (
                    <rect key={a.category} x={x + 0.5} y={f.y + 0.5 + (i * (f.h - 1)) / cats.length} width="1.4" height={(f.h - 1) / cats.length} fill={colorOf.get(a.category) ?? '#94a3b8'} />
                  ))}
                  <text x={x + w / 2 + 0.6} y={f.y + f.h / 2 + 0.8} textAnchor="middle" fontSize="2" fill="#334155" fontFamily="DM Sans, sans-serif" pointerEvents="none">
                    {FIXTURE_SHORT[f.type]}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {categories.length > 0 && (
          <ul className="px-5 py-3 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700" aria-label="Category colours">
            {categories.map((c) => (
              <li key={c.category} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colorOf.get(c.category) }} aria-hidden />
                {c.category}
                {merchandising.unassigned.includes(c.category) && <span className="text-red-600">(not placed)</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <aside className="lg:col-span-4 space-y-4">
        {design.warnings.length > 0 && (
          <div role="status" className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900 space-y-1">
            {design.warnings.map((w) => (
              <p key={w} className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{w}</p>
            ))}
          </div>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {selected ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">{zoneName(selected.zoneId)} · holds ~{FIXTURE_SPECS[selected.type].capacity} SKUs ({used(selected.id)} used)</p>
                  <input
                    aria-label="Fixture name"
                    className="mt-1 w-full font-display text-base font-semibold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-blue-600 focus:outline-none"
                    value={selected.label}
                    maxLength={80}
                    onChange={(e) => updateFixture(selected.id, { label: e.target.value || selected.label })}
                  />
                </div>
                <button type="button" onClick={() => removeFixture(selected.id)} aria-label="Remove fixture" className="p-2 text-red-700 hover:bg-red-50 rounded-md">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <label className="block text-sm">
                <span className="block text-xs font-medium text-slate-700 mb-1">Fixture type</span>
                <select className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white" value={selected.type} onChange={(e) => changeType(selected, e.target.value as FixtureType)}>
                  {FIXTURE_TYPES.map((t) => <option key={t} value={t}>{FIXTURE_SPECS[t].label}</option>)}
                </select>
              </label>
              <fieldset>
                <legend className="text-xs font-medium text-slate-700 mb-1.5">Products on this fixture</legend>
                {categories.length === 0 ? (
                  <p className="text-xs text-slate-500">Import a product catalog first.</p>
                ) : (
                  <ul className="space-y-1">
                    {categories.map((c) => {
                      const ok = isCompatible(c, selected.type);
                      const on = merchandising.assignments.some((a) => a.fixtureId === selected.id && a.category === c.category);
                      return (
                        <li key={c.category}>
                          <label className={`flex items-center gap-2 text-sm ${ok || on ? 'text-slate-800' : 'text-slate-400'}`}>
                            <input
                              type="checkbox"
                              className="w-4 h-4 accent-blue-600"
                              checked={on}
                              disabled={!ok && !on}
                              onChange={(e) => onMerchandisingChange(setCategoryOnFixture(merchandising, categories, c.category, selected.id, e.target.checked))}
                            />
                            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colorOf.get(c.category) }} aria-hidden />
                            <span className="flex-1 truncate">{c.category}</span>
                            <span className={`px-1.5 text-[10px] border rounded-full ${ROLE_LABEL[c.role].className}`}>{ROLE_LABEL[c.role].label}</span>
                          </label>
                          {!ok && !on && c.temperature !== FIXTURE_SPECS[selected.type].temperature && (
                            <p className="ml-6 text-[11px] text-slate-400">Needs a {c.temperature} fixture</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </fieldset>
            </>
          ) : (
            <p className="text-sm text-slate-500">Select a fixture to change its type or the products on it.</p>
          )}
          <div className="pt-3 border-t border-slate-100 flex gap-2">
            <select aria-label="New fixture type" className="flex-1 min-w-0 px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white" value={newType} onChange={(e) => setNewType(e.target.value as FixtureType)}>
              {FIXTURE_TYPES.map((t) => <option key={t} value={t}>{FIXTURE_SPECS[t].label}</option>)}
            </select>
            <button type="button" onClick={addFixture} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
              <Plus className="w-3.5 h-3.5" aria-hidden /> Add
            </button>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">Smart retail systems</h3>
          <p className="mt-1 text-xs text-slate-500">Devices added from the products and fixtures above. They appear on the Devices tab and in the costs.</p>
          <ul className="mt-3 space-y-2.5">
            {RETAIL_SYSTEMS.map((s) => (
              <li key={s.key}>
                <label className="flex gap-2.5 items-start text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 w-4 h-4 accent-blue-600"
                    checked={design.retailOptions[s.key]}
                    onChange={(e) => onRetailOptionsChange({ [s.key]: e.target.checked })}
                  />
                  <span>
                    <span className="font-medium text-slate-900">{s.label}</span>
                    <span className="block text-xs text-slate-500">{s.text}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
};
