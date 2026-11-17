import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccountPage } from './components/account/AccountPage';
import { AdminReview } from './components/account/AdminReview';
import { BillingPage } from './components/account/BillingPage';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage } from './components/account/LoginPage';
import { SignupPage } from './components/account/SignupPage';
import { api, type Me } from './lib/api';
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
  return { view: 'overview', resetToken: null };
}

const MEMBER_VIEWS: AppView[] = ['account', 'billing', 'admin'];

export default function App() {
  const [initial] = useState(initialView);
  const [activeView, setActiveView] = useState<AppView>(initial.view);
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const refreshMe = useCallback(
    () => api<{ user: Me | null }>('/auth/me').then((r) => setMe(r.user)).catch(() => setMe(null)),
    []
  );
  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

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
        onNavigate={setActiveView}
        me={me ?? null}
        onExportBundle={handleExportBundle}
      />

      <main className="flex-1">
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
        {me?.role === 'admin' && view === 'admin' && <AdminReview />}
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
