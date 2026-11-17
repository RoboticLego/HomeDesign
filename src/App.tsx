import { useMemo, useState } from 'react';
import { PresetsOverview } from './components/PresetsOverview';
import { AppView, TopBar } from './components/TopBar';
import { SpaceStudio } from './components/studio/SpaceStudio';
import { Visual4StoryBridge } from './components/studio/Visual4StoryBridge';
import { SpaceWizard } from './components/wizard/SpaceWizard';
import { DEFAULT_CUSTOM_CONFIG } from './data/presets';
import {
  buildCalculationResult,
  generateDockerComposeYaml,
  generateEsphomeYaml,
} from './engine/spatialEngine';
import { SensorNode, SpaceConfigInput, SpacePreset } from './types/spaceConfig';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [config, setConfig] = useState<SpaceConfigInput>(DEFAULT_CUSTOM_CONFIG);
  const [customNodes, setCustomNodes] = useState<SensorNode[] | undefined>(
    undefined
  );

  const calculationResult = useMemo(
    () => buildCalculationResult(config, customNodes),
    [config, customNodes]
  );

  const handleChangeConfig = (next: SpaceConfigInput) => {
    setConfig(next);
    // Recompute auto-placed nodes when structural parameters change
    setCustomNodes(undefined);
  };

  const handleLoadPreset = (
    preset: SpacePreset,
    targetView: 'studio' | 'wizard'
  ) => {
    setConfig(preset.config);
    setCustomNodes(undefined);
    setActiveView(targetView);
  };

  const handleExportBundle = () => {
    const edgeNodes = calculationResult.nodes.filter(
      (n) => n.role !== 'mac-mini-hub'
    );
    const bundle = {
      exported_at: new Date().toISOString(),
      config,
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
        activeView={activeView}
        onNavigate={setActiveView}
        onExportBundle={handleExportBundle}
      />

      <main className="flex-1">
        {activeView === 'overview' && (
          <PresetsOverview
            activeConfig={config}
            onStartWizard={() => setActiveView('wizard')}
            onOpenStudio={() => setActiveView('studio')}
            onLoadPreset={handleLoadPreset}
          />
        )}

        {activeView === 'wizard' && (
          <SpaceWizard
            config={config}
            onChangeConfig={handleChangeConfig}
            onComplete={() => setActiveView('studio')}
          />
        )}

        {activeView === 'studio' && (
          <SpaceStudio
            config={config}
            result={calculationResult}
            onUpdateNodes={(nodes) => setCustomNodes(nodes)}
            onResetNodes={() => setCustomNodes(undefined)}
            onEditWizard={() => setActiveView('wizard')}
            onOpenVisual4Story={() => setActiveView('bridge')}
          />
        )}

        {activeView === 'bridge' && (
          <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-8 lg:py-10">
            <Visual4StoryBridge config={config} result={calculationResult} />
          </div>
        )}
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
