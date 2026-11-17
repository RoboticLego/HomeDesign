import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ImagePlus, Plus, Store, Trash2 } from 'lucide-react';
import { summarizeCategories, type ProductInput } from '@shopdesign/engine';
import { api } from '../../lib/api';
import { uploadFile, type UploadedFile } from '../../lib/upload';
import { money, shortDate, type BriefRow, type Shop } from '../../lib/market';
import { Alert, Button, Card, Field, inputClass, useAsync } from '../account/ui';
import { ProductCatalog } from '../studio/ProductCatalog';
import { ShopHubs } from './ShopHubs';
import { ShopInstallation } from './ShopInstallation';
import { BriefBadge, MarketPage } from './StatusBadge';

interface Props {
  shopId: string | null;
  onSelectShop: (id: string) => void;
  onNewBrief: (shopId: string) => void;
  onOpenBrief: (briefId: string) => void;
}

const SHOP_TYPES = ['Café', 'Coffee roaster', 'Bakery', 'Speciality grocer', 'Fashion boutique', 'Bookshop', 'Beauty salon', 'Convenience store', 'Co-working space', 'Other'];

export const ShopsDashboard: React.FC<Props> = ({ shopId, onSelectShop, onNewBrief, onOpenBrief }) => {
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [briefs, setBriefs] = useState<BriefRow[]>([]);
  const [creating, setCreating] = useState(false);

  const load = () =>
    Promise.all([api<Shop[]>('/shops'), api<BriefRow[]>('/briefs')]).then(([s, b]) => {
      setShops(s);
      setBriefs(b);
      if (!shopId && s[0]) onSelectShop(s[0].id);
      if (s.length === 0) setCreating(true);
    });
  useEffect(() => {
    load().catch(() => setShops([]));
  }, []);

  const selected = shops?.find((s) => s.id === shopId) ?? null;

  return (
    <MarketPage
      title="My shops"
      subtitle="Describe each shop and what it sells, then post a brief for verified designers."
      actions={!creating && <Button onClick={() => setCreating(true)}><Plus className="w-4 h-4" aria-hidden /> Add a shop</Button>}
    >
      {creating && (
        <NewShopForm
          onCancel={shops?.length ? () => setCreating(false) : undefined}
          onCreated={(s) => {
            setCreating(false);
            setShops((prev) => [s, ...(prev ?? [])]);
            onSelectShop(s.id);
          }}
        />
      )}
      {shops === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : shops.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start mt-6">
          <nav aria-label="Shops" className="lg:col-span-3 space-y-2">
            {shops.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectShop(s.id)}
                aria-current={s.id === shopId ? 'true' : undefined}
                className={`w-full text-left px-4 py-3 rounded-xl border transition-colors ${s.id === shopId ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
              >
                <p className="font-medium text-slate-900 truncate">{s.name}</p>
                <p className="text-xs text-slate-500">{s.shop_type} · {s.product_count ?? 0} products · {s.brief_count ?? 0} briefs</p>
              </button>
            ))}
          </nav>
          <div className="lg:col-span-9">
            {selected && (
              <ShopPanel
                key={selected.id}
                shop={selected}
                briefs={briefs.filter((b) => b.shop_id === selected.id)}
                onCatalogSaved={(count) => setShops((prev) => prev!.map((s) => (s.id === selected.id ? { ...s, product_count: count } : s)))}
                onNewBrief={() => onNewBrief(selected.id)}
                onOpenBrief={onOpenBrief}
              />
            )}
          </div>
        </div>
      )}
    </MarketPage>
  );
};

const NewShopForm: React.FC<{ onCreated: (s: Shop) => void; onCancel?: () => void }> = ({ onCreated, onCancel }) => {
  const [f, setF] = useState({ name: '', shopType: SHOP_TYPES[0], address: '', areaSqm: '', ceilingHeightM: '3', layoutType: 'open-plan' });
  const { busy, error, run } = useAsync();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="Add a shop">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () =>
            onCreated(
              await api<Shop>('/shops', {
                name: f.name,
                shopType: f.shopType,
                address: f.address || undefined,
                areaSqm: f.areaSqm ? Number(f.areaSqm) : undefined,
                ceilingHeightM: f.ceilingHeightM ? Number(f.ceilingHeightM) : undefined,
                layoutType: f.layoutType,
              })
            )
          );
        }}
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Shop name"><input className={inputClass} required value={f.name} onChange={set('name')} /></Field>
          <Field label="Type of shop">
            <select className={inputClass} value={f.shopType} onChange={set('shopType')}>{SHOP_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Street address" optional hint="Only shown to the designer whose proposal you accept.">
              <input className={inputClass} autoComplete="street-address" value={f.address} onChange={set('address')} />
            </Field>
          </div>
          <Field label="Floor area (m²)"><input className={inputClass} type="number" min={5} required value={f.areaSqm} onChange={set('areaSqm')} /></Field>
          <Field label="Ceiling height (m)"><input className={inputClass} type="number" min={2} step={0.1} value={f.ceilingHeightM} onChange={set('ceilingHeightM')} /></Field>
          <Field label="Layout">
            <select className={inputClass} value={f.layoutType} onChange={set('layoutType')}>
              <option value="open-plan">Open plan</option>
              <option value="partitioned">Partitioned rooms</option>
            </select>
          </Field>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-3">
          <Button type="submit" busy={busy}><Store className="w-4 h-4" aria-hidden /> Save shop</Button>
          {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
    </Card>
  );
};

const ShopPanel: React.FC<{
  shop: Shop;
  briefs: BriefRow[];
  onCatalogSaved: (count: number) => void;
  onNewBrief: () => void;
  onOpenBrief: (id: string) => void;
}> = ({ shop, briefs, onCatalogSaved, onNewBrief, onOpenBrief }) => {
  const [products, setProducts] = useState<ProductInput[] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const { error, run } = useAsync();
  const categories = useMemo(() => summarizeCategories(products ?? []), [products]);

  useEffect(() => {
    api<any[]>(`/shops/${shop.id}/products`)
      .then((rows) =>
        setProducts(
          rows.map((r) => ({
            sku: r.sku ?? undefined, name: r.name, category: r.category,
            unitPriceUsd: r.unit_price_usd != null ? Number(r.unit_price_usd) : undefined,
            monthlyUnits: r.monthly_units ?? undefined, fixtureNeed: r.fixture_need ?? undefined,
            isBestSeller: r.is_best_seller, temperature: r.temperature,
          }))
        )
      )
      .catch(() => setProducts([]));
  }, [shop.id]);

  const saveCatalog = (next: ProductInput[]) =>
    run(async () => {
      setSaved(null);
      const rows = await api<unknown[]>(`/shops/${shop.id}/products`, next, 'PUT');
      setProducts(next);
      onCatalogSaved(rows.length);
      setSaved(next.length ? `Saved ${rows.length} products to ${shop.name}.` : 'Catalog cleared.');
    });

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">{shop.name}</h2>
            <p className="text-sm text-slate-600">
              {shop.shop_type}
              {shop.area_sqm && <> · {Number(shop.area_sqm)} m²</>}
              {shop.address && <> · {shop.address}</>}
            </p>
          </div>
          <Button onClick={onNewBrief}><Plus className="w-4 h-4" aria-hidden /> New brief</Button>
        </div>
      </Card>

      <section aria-labelledby="briefs-h" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <h3 id="briefs-h" className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">Briefs</h3>
        {briefs.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No briefs yet. A brief tells designers about your space, goals and budget.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {briefs.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => onOpenBrief(b.id)} className="w-full text-left px-5 py-3.5 flex items-center gap-4 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 truncate">{b.title}</p>
                    <p className="text-xs text-slate-500">Budget {money(b.budget_usd)} · updated {shortDate(b.updated_at ?? b.created_at)}</p>
                  </div>
                  <BriefBadge status={b.status} />
                  <span className="text-sm text-slate-700 tabular-nums w-24 text-right">{b.proposal_count} proposal{b.proposal_count === 1 ? '' : 's'}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ShopPhotos shopId={shop.id} />

      <ShopHubs shopId={shop.id} />

      <ShopInstallation shopId={shop.id} />

      <section aria-labelledby="catalog-h" className="space-y-3">
        <h3 id="catalog-h" className="font-display text-sm font-semibold text-slate-900">Product catalog</h3>
        {saved && !error && <Alert tone="success">{saved}</Alert>}
        {error && <Alert>{error}</Alert>}
        {products === null ? <p className="text-sm text-slate-500">Loading…</p> : <ProductCatalog products={products} categories={categories} onChange={saveCatalog} />}
      </section>
    </div>
  );
};

/** Shop photo gallery — designers see these on the brief. */
const ShopPhotos: React.FC<{ shopId: string }> = ({ shopId }) => {
  const [photos, setPhotos] = useState<UploadedFile[] | null>(null);
  const { busy, error, run } = useAsync();
  useEffect(() => {
    api<UploadedFile[]>(`/shops/${shopId}/photos`).then(setPhotos).catch(() => setPhotos([]));
  }, [shopId]);

  const add = (files: FileList | null) =>
    run(async () => {
      const list = Array.from(files ?? []).slice(0, 12);
      const added: UploadedFile[] = [];
      for (const f of list) added.push(await uploadFile('photo', { shopId }, f, f.name));
      setPhotos((p) => [...(p ?? []), ...added]);
    });

  return (
    <section aria-labelledby="photos-h" className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="photos-h" className="font-display text-sm font-semibold text-slate-900">Shop photos</h3>
          <p className="text-xs text-slate-500">Designers on your briefs see these. PNG, JPEG or WebP, up to 10 MB each.</p>
        </div>
        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer focus-within:ring-2 focus-within:ring-blue-600">
          <ImagePlus className="w-4 h-4" aria-hidden /> {busy ? 'Uploading…' : 'Add photos'}
          <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </label>
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {photos && photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {photos.map((p, i) => (
            <li key={p.id} className="relative group">
              <img src={p.url} alt={p.original_name ?? `Shop photo ${i + 1}`} loading="lazy" className="w-full aspect-[4/3] object-cover rounded-lg border border-slate-200" />
              <button
                type="button"
                aria-label={`Delete ${p.original_name ?? `photo ${i + 1}`}`}
                onClick={() => run(async () => { await api(`/files/${p.id}`, undefined, 'DELETE'); setPhotos((ps) => ps!.filter((x) => x.id !== p.id)); })}
                className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-white/90 text-red-700 opacity-0 group-hover:opacity-100 focus:opacity-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
