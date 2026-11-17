import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccountPage } from './components/account/AccountPage';
import { AdminConsole } from './components/admin/AdminConsole';
import { BillingPage } from './components/account/BillingPage';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage } from './components/account/LoginPage';
import { CompleteProfile, SignupPage } from './components/account/SignupPage';
import { api, type Me } from './lib/api';
import type { BriefDetail, ProposalDetail } from './lib/market';
import { BriefEditor } from './components/market/BriefEditor';
import { BriefBoard, DesignerBrief, MyProposals } from './components/market/DesignerPages';
import { ProposalBar, type ProposalContext } from './components/market/ProposalBar';
import { ProposalReview } from './components/market/ProposalReview';
import { RetailerBrief } from './components/market/RetailerBrief';
import { ShopsDashboard } from './components/market/ShopsDashboard';
import { PresetsOverview } from './components/PresetsOverview';
import { AppView, TopBar } from './components/TopBar';
import { SpaceStudio } from './components/studio/SpaceStudio';
import { Visual4StoryBridge } from './components/studio/Visual4StoryBridge';
import { SpaceWizard } from './components/wizard/SpaceWizard';
import { DEFAULT_CUSTOM_CONFIG } from './data/presets';
import {
  buildShopDesign,
  generateDockerComposeYaml,
  generateEsphomeYaml,
} from '@shopdesign/engine';
import type {
  MerchandisingPlan,
  ProductInput,
  RetailOptions,
  SensorNode,
  ShopLayout,
  SpaceConfigInput,
  SpacePreset,
} from '@shopdesign/engine';

// Views reachable by URL (email links and PayPal redirects land on these paths).
function initialView(): { view: AppView; resetToken: string | null } {
  const { pathname, searchParams } = new URL(window.location.href);
  if (pathname === '/reset-password') {
    const token = searchParams.get('token');
    window.history.replaceState(null, '', '/');
    return { view: token ? 'reset' : 'forgot', resetToken: token };
  }
  if (pathname.startsWith('/billing')) return { view: 'billing', resetToken: null };
  if (pathname === '/forgot-password') return { view: 'forgot', resetToken: null };
  if (pathname === '/login') return { view: 'login', resetToken: null };
  if (pathname === '/signup') return { view: 'signup', resetToken: null };
  if (pathname === '/shops') return { view: 'shops', resetToken: null };
  if (pathname === '/board') return { view: 'board', resetToken: null };
  return { view: 'overview', resetToken: null };
}

const MEMBER_VIEWS: AppView[] = [
  'account', 'billing', 'admin',
  'shops', 'brief-new', 'brief-edit', 'brief', 'board', 'board-brief', 'my-proposals', 'proposal',
];

export default function App() {
  const [initial] = useState(initialView);
  const [activeView, setActiveViewRaw] = useState<AppView>(initial.view);
  // Id of the record a view is about (shop, brief or proposal).
  const [routeId, setRouteId] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [proposalCtx, setProposalCtx] = useState<ProposalContext | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const nav = (next: AppView, id: string | null = null) => {
    setActiveViewRaw(next);
    setRouteId(id);
    setNotice(null);
    window.scrollTo(0, 0);
  };
  const setActiveView = (next: AppView) => nav(next);

  const refreshMe = useCallback(
    () => api<{ user: Me | null }>('/auth/me').then((r) => setMe(r.user)).catch(() => setMe(null)),
    []
  );
  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  // Unread messages across all brief conversations (badge in the top bar).
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!me?.emailVerified) return setUnread(0);
    const poll = () => api<{ unread: number }>('/notes/unread').then((r) => setUnread(r.unread)).catch(() => {});
    poll();
    const t = setInterval(poll, 30_000);
    window.addEventListener('shopdesign:notes-read', poll);
    return () => {
      clearInterval(t);
      window.removeEventListener('shopdesign:notes-read', poll);
    };
  }, [me?.id, me?.emailVerified, activeView]);

  // Google-created accounts must add their shop or designer details first.
  const needsProfile = !!me && me.emailVerified && me.profileComplete === false && me.role !== 'admin';

  // Pages that need an account fall back to login when signed out.
  const view: AppView = me === null && MEMBER_VIEWS.includes(activeView) ? 'login' : activeView;
  const [config, setConfig] = useState<SpaceConfigInput>(DEFAULT_CUSTOM_CONFIG);
  const [customNodes, setCustomNodes] = useState<SensorNode[] | undefined>(
    undefined
  );

  // Phase 2 layers. null = generated from the catalog; set once the designer edits.
  const [products, setProducts] = useState<ProductInput[]>([]);
  const [layoutOverride, setLayoutOverride] = useState<ShopLayout | null>(null);
  const [merchOverride, setMerchOverride] = useState<MerchandisingPlan | null>(null);
  const [retailOptions, setRetailOptions] = useState<Partial<RetailOptions>>({});

  const design = useMemo(
    () =>
      buildShopDesign({
        config,
        products,
        layout: layoutOverride ?? undefined,
        merchandising: merchOverride ?? undefined,
        retailOptions,
        nodes: customNodes,
      }),
    [config, products, layoutOverride, merchOverride, retailOptions, customNodes]
  );
  const calculationResult = design.devicePlan;

  const resetLayers = () => {
    setLayoutOverride(null);
    setMerchOverride(null);
    setCustomNodes(undefined);
  };

  /** Load a brief (and optionally the designer's saved proposal) into the studio. */
  const openStudioForBrief = async (briefId: string, proposalId?: string) => {
    const brief = await api<BriefDetail>(`/briefs/${briefId}`);
    const saved = proposalId ? await api<ProposalDetail>(`/proposals/${proposalId}`) : null;
    setConfig(brief.space_config);
    setProducts(brief.products);
    setLayoutOverride(saved?.layout ?? null);
    setMerchOverride(saved?.merchandising ?? null);
    setRetailOptions(saved?.retail_options ?? {});
    setCustomNodes(saved?.device_plan.nodes);
    setProposalCtx({
      briefId,
      briefTitle: brief.title,
      proposalId: saved?.id ?? null,
      summary: saved?.summary ?? '',
      quoteUsd: saved?.quote_usd ? String(Number(saved.quote_usd)) : '',
      briefConfigJson: JSON.stringify(brief.space_config),
    });
    nav('studio');
  };

  const submitProposal = async () => {
    if (!proposalCtx) return;
    const body = {
      summary: proposalCtx.summary,
      quoteUsd: proposalCtx.quoteUsd ? Number(proposalCtx.quoteUsd) : undefined,
      layout: design.layout,
      merchandising: design.merchandising,
      retailOptions: design.retailOptions,
      nodes: customNodes,
    };
    const saved = proposalCtx.proposalId
      ? await api<{ id: string }>(`/proposals/${proposalCtx.proposalId}`, body, 'PUT')
      : await api<{ id: string }>(`/briefs/${proposalCtx.briefId}/proposals`, body);
    setProposalCtx(null);
    nav('proposal', saved.id);
    setNotice(proposalCtx.proposalId ? 'Your proposal was updated.' : 'Proposal sent. The retailer has been emailed.');
  };

  const handleChangeConfig = (next: SpaceConfigInput) => {
    // Seating on/off changes the zones, so an edited layout no longer fits.
    if ((next.dimensions.seatingCapacity > 0) !== (config.dimensions.seatingCapacity > 0)) resetLayers();
    setConfig(next);
    // Recompute auto-placed nodes when structural parameters change
    setCustomNodes(undefined);
  };

  const handleLoadPreset = (
    preset: SpacePreset,
    targetView: 'studio' | 'wizard'
  ) => {
    setConfig(preset.config);
    resetLayers();
    setActiveView(targetView);
  };

  const handleExportBundle = () => {
    const edgeNodes = calculationResult.nodes.filter(
      (n) => n.role !== 'mac-mini-hub' && n.role !== 'esl-gateway'
    );
    const bundle = {
      exported_at: new Date().toISOString(),
      config,
      products,
      layout: design.layout,
      merchandising: design.merchandising,
      retail_options: design.retailOptions,
      fixture_bom: design.fixtureBom,
      costs: design.costs,
      bom: calculationResult.bomItems,
      mac_mini_spec: calculationResult.macMini,
      roi_estimate: calculationResult.roi,
      visual4story_payload: calculationResult.visual4StoryPayload,
      docker_compose_yml: generateDockerComposeYaml(
        config,
        calculationResult.macMini
      ),
      esphome_nodes: Object.fromEntries(
        edgeNodes.map((node) => [
          node.id,
          generateEsphomeYaml(node, calculationResult.rfProtocolRule.primaryProtocol),
        ])
      ),
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-spatial-bundle.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeView={view}
        onNavigate={(v) => nav(v)}
        me={me ?? null}
        unread={unread}
        onExportBundle={handleExportBundle}
      />

      {proposalCtx && view === 'studio' && (
        <ProposalBar
          ctx={proposalCtx}
          configChanged={JSON.stringify(config) !== proposalCtx.briefConfigJson}
          warnings={design.warnings}
          onChange={setProposalCtx}
          onSubmit={submitProposal}
          onLeave={() => {
            const briefId = proposalCtx.briefId;
            setProposalCtx(null);
            nav('board-brief', briefId);
          }}
        />
      )}

      <main className="flex-1">
        {needsProfile && (
          <CompleteProfile
            role={me!.role as 'retailer' | 'designer'}
            onDone={async () => {
              await refreshMe();
              nav(me!.role === 'designer' ? 'account' : 'shops');
            }}
          />
        )}
        {!needsProfile && (<>
        {notice && (
          <div role="status" className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 pt-6">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>
          </div>
        )}
        {view === 'overview' && (
          <PresetsOverview
            activeConfig={config}
            onStartWizard={() => setActiveView('wizard')}
            onOpenStudio={() => setActiveView('studio')}
            onLoadPreset={handleLoadPreset}
          />
        )}

        {view === 'wizard' && (
          <SpaceWizard
            config={config}
            onChangeConfig={handleChangeConfig}
            onComplete={() => setActiveView('studio')}
          />
        )}

        {view === 'studio' && (
          <SpaceStudio
            config={config}
            result={calculationResult}
            onUpdateNodes={(nodes) => setCustomNodes(nodes)}
            onResetNodes={() => setCustomNodes(undefined)}
            onEditWizard={() => setActiveView('wizard')}
            onOpenVisual4Story={() => setActiveView('bridge')}
            design={design}
            products={products}
            onProductsChange={(next) => {
              setProducts(next);
              resetLayers();
            }}
            onLayoutChange={(layout, merch) => {
              setLayoutOverride(layout);
              setMerchOverride(merch);
              setCustomNodes(undefined);
            }}
            onMerchandisingChange={(plan) => {
              setMerchOverride(plan);
              setCustomNodes(undefined);
            }}
            onRetailOptionsChange={(opts) => {
              setRetailOptions((prev) => ({ ...prev, ...opts }));
              setCustomNodes(undefined);
            }}
            onRegenerateLayout={resetLayers}
            catalogLocked={proposalCtx !== null}
          />
        )}

        {view === 'bridge' && (
          <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-8 lg:py-10">
            <Visual4StoryBridge config={config} result={calculationResult} />
          </div>
        )}
        {view === 'login' && (
          <LoginPage
            onLoggedIn={async () => {
              await refreshMe();
              setActiveView(activeView === 'login' ? 'account' : activeView);
            }}
            onForgot={() => setActiveView('forgot')}
            onSignup={() => setActiveView('signup')}
          />
        )}
        {view === 'signup' && (
          <SignupPage
            onLogin={() => setActiveView('login')}
            onAccountCreated={refreshMe}
            onDone={async () => {
              await refreshMe();
              setActiveView('account');
            }}
          />
        )}
        {view === 'forgot' && <ForgotPasswordPage onBack={() => setActiveView('login')} />}
        {view === 'reset' && initial.resetToken && (
          <ResetPasswordPage
            token={initial.resetToken}
            onDone={() => setActiveView('login')}
            onForgot={() => setActiveView('forgot')}
          />
        )}
        {me && view === 'account' && (
          <AccountPage
            me={me}
            onChanged={refreshMe}
            onBilling={() => setActiveView('billing')}
            onLoggedOut={() => {
              setMe(null);
              setActiveView('overview');
            }}
          />
        )}
        {me && view === 'billing' && <BillingPage me={me} onAccount={() => setActiveView('account')} />}
        {me?.role === 'admin' && view === 'admin' && <AdminConsole />}

        {/* Marketplace: retailers */}
        {me?.role === 'retailer' && view === 'shops' && (
          <ShopsDashboard
            shopId={routeId}
            onSelectShop={(id) => setRouteId(id)}
            onNewBrief={(shopId) => nav('brief-new', shopId)}
            onOpenBrief={(id) => nav('brief', id)}
          />
        )}
        {me?.role === 'retailer' && view === 'brief-new' && routeId && (
          <BriefEditor shopId={routeId} onSaved={(id) => nav('brief', id)} onBack={() => nav('shops', routeId)} />
        )}
        {me?.role === 'retailer' && view === 'brief-edit' && routeId && (
          <BriefEditor briefId={routeId} onSaved={(id) => nav('brief', id)} onBack={() => nav('brief', routeId)} />
        )}
        {me?.role === 'retailer' && view === 'brief' && routeId && (
          <RetailerBrief
            briefId={routeId}
            onBack={() => nav('shops')}
            onEdit={() => nav('brief-edit', routeId)}
            onOpenProposal={(id) => nav('proposal', id)}
          />
        )}

        {/* Marketplace: designers */}
        {me?.role === 'designer' && view === 'board' && (
          <BriefBoard me={me} onOpen={(id) => nav('board-brief', id)} onAccount={() => nav('account')} onBilling={() => nav('billing')} />
        )}
        {me?.role === 'designer' && view === 'board-brief' && routeId && (
          <DesignerBrief
            briefId={routeId}
            onBack={() => nav('board')}
            onDesign={(briefId, proposalId) => openStudioForBrief(briefId, proposalId)}
            onViewProposal={(id) => nav('proposal', id)}
          />
        )}
        {me?.role === 'designer' && view === 'my-proposals' && (
          <MyProposals onOpen={(id) => nav('proposal', id)} onBoard={() => nav('board')} />
        )}

        {me && view === 'proposal' && routeId && (
          <ProposalReview
            key={routeId}
            proposalId={routeId}
            onBack={(briefId) => (me.role === 'designer' ? nav('my-proposals') : briefId ? nav('brief', briefId) : nav('shops'))}
            onRevise={(briefId, proposalId) => openStudioForBrief(briefId, proposalId)}
            onPay={() => nav('billing')}
          />
        )}
        </>)}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            SpatialForge · XIAO ESP32C6 + Apple Mac mini Spatial Configurator
          </span>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveView('wizard')}
              className="hover:text-slate-900 transition-colors"
            >
              Space Wizard
            </button>
            <button
              type="button"
              onClick={() => setActiveView('studio')}
              className="hover:text-slate-900 transition-colors"
            >
              Floorplan & BOM
            </button>
            <a
              href="https://visual4story.aibyml.uk"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 transition-colors"
            >
              visual4story.aibyml.uk
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
