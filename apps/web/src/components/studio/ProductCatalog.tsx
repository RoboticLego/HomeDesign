import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, FileUp, Trash2 } from 'lucide-react';
import {
  CategorySummary,
  parseProductCsv,
  ProductInput,
  SAMPLE_CAFE_CSV,
  SAMPLE_GROCERY_CSV,
  type CsvImportResult,
} from '@shopdesign/engine';
import { categoryColor, downloadFile, FIXTURE_SHORT, ROLE_LABEL, TEMP_LABEL, usd } from './retailUi';

interface Props {
  products: ProductInput[];
  categories: CategorySummary[];
  onChange: (products: ProductInput[]) => void;
  /** Read-only (e.g. a designer working from a retailer's brief). */
  locked?: boolean;
}

const TEMPLATE = 'sku,name,category,price,monthly units,fixture,best seller,temperature\nSKU-001,Example product,Example category,9.99,120,shelf,yes,ambient\n';

export const ProductCatalog: React.FC<Props> = ({ products, categories, onChange, locked = false }) => {
  const [paste, setPaste] = useState('');
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const importText = (text: string) => {
    const r = parseProductCsv(text);
    setResult(r);
    if (r.products.length) onChange(r.products);
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) return setResult({ products: [], errors: [{ line: 0, message: 'File is larger than 2 MB' }], mapping: {} });
    file.text().then(importText);
  };

  const totals = useMemo(
    () => ({
      revenue: categories.reduce((s, c) => s + c.monthlyRevenueUsd, 0),
      skus: products.length,
    }),
    [categories, products]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {!locked && (
      <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">Import the product catalog</h2>
          <p className="mt-1 text-sm text-slate-600">
            A CSV with at least <code className="font-mono text-xs">name</code> and <code className="font-mono text-xs">category</code>. Price, monthly units, fixture,
            best seller and temperature make the plan smarter.
          </p>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 rounded-lg px-4 py-6 text-sm text-slate-600 hover:border-blue-500 hover:bg-blue-50/40 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-blue-600">
          <FileUp className="w-5 h-5 text-blue-600" aria-hidden />
          <span><span className="font-medium text-blue-700">Choose a CSV file</span> (max 2 MB)</span>
          <input type="file" accept=".csv,text/csv,.tsv,text/plain" className="sr-only" onChange={onFile} />
        </label>

        <details className="group">
          <summary className="text-sm font-medium text-slate-700 cursor-pointer select-none">…or paste CSV text</summary>
          <textarea
            className="mt-2 w-full h-32 font-mono text-xs p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            placeholder="name,category,price"
            aria-label="CSV text"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <button
            type="button"
            disabled={!paste.trim()}
            onClick={() => importText(paste)}
            className="mt-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded-lg"
          >
            Import pasted text
          </button>
        </details>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => importText(SAMPLE_CAFE_CSV)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50">
            Try sample: coffee shop
          </button>
          <button type="button" onClick={() => importText(SAMPLE_GROCERY_CSV)} className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50">
            Try sample: grocer
          </button>
          <button
            type="button"
            onClick={() => downloadFile('product-catalog-template.csv', TEMPLATE, 'text/csv')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            <Download className="w-3.5 h-3.5" aria-hidden /> Template
          </button>
        </div>

        {result && (
          <div role="status" className={`text-sm rounded-lg border px-3.5 py-3 ${result.products.length ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
            {result.products.length > 0 && <p className="font-medium">Imported {result.products.length} products.</p>}
            {Object.entries(result.mapping).some(([, v]) => v === null) && (
              <p className="mt-1 text-xs">Ignored columns: {Object.entries(result.mapping).filter(([, v]) => v === null).map(([k]) => k).join(', ')}</p>
            )}
            {result.errors.length > 0 && (
              <ul className="mt-1 text-xs space-y-0.5 max-h-28 overflow-auto">
                {result.errors.slice(0, 20).map((e, i) => (
                  <li key={i}>{e.line > 0 ? `Row ${e.line}: ` : ''}{e.message}</li>
                ))}
                {result.errors.length > 20 && <li>…and {result.errors.length - 20} more</li>}
              </ul>
            )}
          </div>
        )}

        {products.length > 0 && (
          <button
            type="button"
            onClick={() => { onChange([]); setResult(null); }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-900"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden /> Clear catalog
          </button>
        )}
      </section>
      )}

      <section className={`${locked ? 'lg:col-span-12' : 'lg:col-span-8'} bg-white border border-slate-200 rounded-xl overflow-hidden`}>
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-900">Categories</h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {totals.skus} products · {categories.length} categories · {usd(totals.revenue)}/month sales
          </p>
        </div>
        {categories.length === 0 ? (
          <p className="px-5 py-10 text-sm text-slate-500 text-center">
            No products yet. Import a CSV or try a sample — the layout, merchandising and devices update automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                  <th className="px-5 py-2.5 font-medium">Category</th>
                  <th className="px-3 py-2.5 font-medium text-right">SKUs</th>
                  <th className="px-3 py-2.5 font-medium text-right">Sales / mo</th>
                  <th className="px-3 py-2.5 font-medium text-right">Avg price</th>
                  <th className="px-3 py-2.5 font-medium">Storage</th>
                  <th className="px-3 py-2.5 font-medium">Fixture</th>
                  <th className="px-5 py-2.5 font-medium">Role</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c, i) => {
                  const role = ROLE_LABEL[c.role];
                  const items = products.filter((p) => (p.category.trim() || 'Uncategorised') === c.category);
                  const isOpen = open === c.category;
                  return (
                    <React.Fragment key={c.category}>
                      <tr className="border-b border-slate-100 hover:bg-slate-50/60">
                        <td className="px-5 py-2.5">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setOpen(isOpen ? null : c.category)}
                            className="inline-flex items-center gap-2 font-medium text-slate-900 text-left"
                          >
                            {isOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: categoryColor(i) }} aria-hidden />
                            {c.category}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{c.skuCount}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{usd(c.monthlyRevenueUsd)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{c.avgUnitPriceUsd ? usd(c.avgUnitPriceUsd, 2) : '—'}</td>
                        <td className="px-3 py-2.5">{TEMP_LABEL[c.temperature]}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{FIXTURE_SHORT[c.fixtureType]}</td>
                        <td className="px-5 py-2.5">
                          <span title={role.hint} className={`inline-block px-2 py-0.5 text-xs font-medium border rounded-full ${role.className}`}>{role.label}</span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/60 border-b border-slate-100">
                          <td colSpan={7} className="px-5 py-3">
                            <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-700">
                              {items.map((p, j) => (
                                <li key={`${p.sku ?? p.name}-${j}`} className="flex justify-between gap-3">
                                  <span className="truncate">{p.isBestSeller && <span className="text-amber-600" title="Best seller">★ </span>}{p.name}</span>
                                  <span className="tabular-nums text-slate-500 shrink-0">
                                    {p.unitPriceUsd != null ? usd(p.unitPriceUsd, 2) : ''}{p.monthlyUnits != null ? ` · ${p.monthlyUnits}/mo` : ''}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
