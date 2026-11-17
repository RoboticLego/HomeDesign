import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { SpaceConfigInput } from '@shopdesign/engine';
import { DEFAULT_CUSTOM_CONFIG } from '../../data/presets';
import { api } from '../../lib/api';
import { dataUrlToBlob, uploadFile } from '../../lib/upload';
import type { BriefDetail, Shop } from '../../lib/market';
import { Alert, Button, Card, Field, inputClass, useAsync } from '../account/ui';
import { SpaceWizard } from '../wizard/SpaceWizard';
import { MarketPage } from './StatusBadge';

/** Create a brief for a shop (shopId) or edit an existing draft/open brief (briefId). */
export const BriefEditor: React.FC<{ shopId?: string; briefId?: string; onSaved: (briefId: string) => void; onBack: () => void }> = ({
  shopId,
  briefId,
  onSaved,
  onBack,
}) => {
  const [config, setConfig] = useState<SpaceConfigInput | null>(null);
  const [title, setTitle] = useState('');
  const [goals, setGoals] = useState('');
  const [budget, setBudget] = useState('');
  const [status, setStatus] = useState<string>('draft');
  const [targetShopId, setTargetShopId] = useState(shopId ?? '');
  const { busy, error, run } = useAsync();

  useEffect(() => {
    if (briefId) {
      api<BriefDetail>(`/briefs/${briefId}`).then((b) => {
        setConfig(b.space_config);
        setTitle(b.title);
        setGoals(b.goals ?? '');
        setBudget(b.budget_usd ? String(Number(b.budget_usd)) : '');
        setStatus(b.status);
        setTargetShopId(b.shop_id);
      });
    } else if (shopId) {
      // Start the space inputs from what we know about the shop.
      api<Shop>(`/shops/${shopId}`).then((s) => {
        setTitle(`Refit ${s.name}`);
        setConfig({
          ...DEFAULT_CUSTOM_CONFIG,
          id: `brief-${Date.now()}`,
          projectName: s.name,
          spaceType: s.shop_type,
          dimensions: {
            ...DEFAULT_CUSTOM_CONFIG.dimensions,
            areaSqm: s.area_sqm ? Number(s.area_sqm) : DEFAULT_CUSTOM_CONFIG.dimensions.areaSqm,
            ceilingHeightM: s.ceiling_height_m ? Number(s.ceiling_height_m) : DEFAULT_CUSTOM_CONFIG.dimensions.ceilingHeightM,
            layoutType: s.layout_type ?? DEFAULT_CUSTOM_CONFIG.dimensions.layoutType,
            floorplanImageUrl: null,
          },
        });
      });
    }
  }, [shopId, briefId]);

  const save = (publish: boolean) =>
    run(async () => {
      if (!title.trim()) throw new Error('Give the brief a title.');
      // A floorplan picked in the wizard is an inline image; upload it and keep a link instead.
      let floorplanImageUrl = config!.dimensions.floorplanImageUrl;
      if (floorplanImageUrl?.startsWith('data:')) {
        const uploaded = await uploadFile('floorplan', { shopId: targetShopId }, await dataUrlToBlob(floorplanImageUrl), 'floorplan');
        floorplanImageUrl = uploaded.url;
        setConfig((c) => (c ? { ...c, dimensions: { ...c.dimensions, floorplanImageUrl } } : c));
      } else if (floorplanImageUrl && !floorplanImageUrl.startsWith('/api/files/')) {
        floorplanImageUrl = null;
      }
      const spaceConfig = { ...config!, dimensions: { ...config!.dimensions, floorplanImageUrl } };
      const body = { title, goals: goals || undefined, budgetUsd: budget ? Number(budget) : undefined, spaceConfig };
      let id = briefId;
      if (id) {
        await api(`/briefs/${id}`, body, 'PATCH');
        if (publish && status === 'draft') await api(`/briefs/${id}/status`, { status: 'open' }, 'PATCH');
      } else {
        id = (await api<{ id: string }>('/briefs', { ...body, shopId: targetShopId, publish })).id;
      }
      onSaved(id!);
    });

  if (!config) return <MarketPage title="Brief"><p className="text-sm text-slate-500">Loading…</p></MarketPage>;

  return (
    <MarketPage
      title={briefId ? 'Edit brief' : 'New brief'}
      subtitle="Designers see everything on this page plus your product catalog. Your street address stays private until you accept a proposal."
      back={<Button variant="link" onClick={onBack}><ArrowLeft className="w-4 h-4" aria-hidden /> Back</Button>}
    >
      <div className="space-y-8">
        <Card title="What do you want to achieve?">
          <div className="space-y-4">
            <Field label="Title"><input className={inputClass} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Goals" hint="What isn't working today, and what success looks like. e.g. 'The morning queue blocks the bean shelf; we want more retail sales.'">
              <textarea className={`${inputClass} min-h-28`} maxLength={5000} value={goals} onChange={(e) => setGoals(e.target.value)} />
            </Field>
            <Field label="Budget (USD)" optional hint="Fixtures, devices and installation together.">
              <input className={`${inputClass} max-w-xs`} type="number" min={0} step={500} value={budget} onChange={(e) => setBudget(e.target.value)} />
            </Field>
          </div>
        </Card>

        <SpaceWizard
          embedded
          config={config}
          onChangeConfig={setConfig}
          onComplete={() => save(true)}
          title="Your space"
          subtitle="Size, how busy it gets, the surroundings and the look you want. Designers use this to plan the layout and devices."
          completeLabel={status === 'draft' ? 'Save and publish' : 'Save changes'}
        />

        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-3 border-t border-slate-200 pt-6">
          {status === 'draft' && <Button busy={busy} onClick={() => save(true)}>Save and publish</Button>}
          <Button variant={status === 'draft' ? 'secondary' : 'primary'} busy={busy} onClick={() => save(false)}>
            {status === 'draft' ? 'Save as draft' : 'Save changes'}
          </Button>
        </div>
      </div>
    </MarketPage>
  );
};
