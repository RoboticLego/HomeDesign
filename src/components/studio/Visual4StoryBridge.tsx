import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
import {
  generateDockerComposeYaml,
  generateEsphomeYaml,
} from '../../engine/spatialEngine';
import {
  CalculationResult,
  SpaceConfigInput,
  StoryboardScene,
} from '../../types/spaceConfig';

interface Visual4StoryBridgeProps {
  config: SpaceConfigInput;
  result: CalculationResult;
}

export const Visual4StoryBridge: React.FC<Visual4StoryBridgeProps> = ({
  config,
  result,
}) => {
  const [scenes, setScenes] = useState<StoryboardScene[]>(
    result.visual4StoryPayload.visual4story_storyboard
  );
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [launchedNotice, setLaunchedNotice] = useState(false);
  const [deployTab, setDeployTab] = useState<'esphome' | 'docker'>('esphome');

  const edgeNodes = result.nodes.filter((n) => n.role !== 'mac-mini-hub');
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    edgeNodes[0]?.id ?? ''
  );

  // Sync scenes when upstream config changes
  useEffect(() => {
    setScenes(result.visual4StoryPayload.visual4story_storyboard);
  }, [result.visual4StoryPayload]);

  useEffect(() => {
    if (edgeNodes.length > 0 && !edgeNodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(edgeNodes[0].id);
    }
  }, [edgeNodes, selectedNodeId]);

  const livePayload = {
    ...result.visual4StoryPayload,
    visual4story_storyboard: scenes,
  };
  const formattedJson = JSON.stringify(livePayload, null, 2);

  const activeNode = edgeNodes.find((n) => n.id === selectedNodeId) ?? edgeNodes[0];
  const firmwareSnippet =
    deployTab === 'esphome' && activeNode
      ? generateEsphomeYaml(activeNode, result.rfProtocolRule.primaryProtocol)
      : generateDockerComposeYaml(config, result.macMini);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([formattedJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-visual4story.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleVisualizeClick = async () => {
    await handleCopyJson();
    setLaunchedNotice(true);
    setTimeout(() => setLaunchedNotice(false), 5000);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(firmwareSnippet);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const handleDownloadCode = () => {
    const filename =
      deployTab === 'esphome' && activeNode
        ? `${activeNode.id}.yaml`
        : 'docker-compose.yml';
    const blob = new Blob([firmwareSnippet], { type: 'text/yaml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-10">
      {/* Visual4Story Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-medium text-blue-600">
            Visual4Story Narrative Bridge · visual4story.aibyml.uk
          </div>
          <h2 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            {config.projectName} Storyboard Compiler
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Translates your {config.dimensions.areaSqm} sqm {config.design.interiorStyle}{' '}
            specification, {result.xiaoNodeCount} XIAO ESP32C6 edge nodes, and{' '}
            {result.macMini.model} into a structured multi-scene visual prompt payload ready for Visual4Story.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Download JSON</span>
          </button>

          <a
            href="https://visual4story.aibyml.uk"
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleVisualizeClick}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Visualize My Smart Space in Visual4Story</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {launchedNotice && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center justify-between gap-4">
          <span>
            Storyboard JSON copied to clipboard and Visual4Story opened in a new tab. Paste the payload directly into your Visual4Story studio scene importer.
          </span>
        </div>
      )}

      {/* Scene Breakdown + Live JSON Schema Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Editable 3-Scene Storyboard */}
        <div className="lg:col-span-7 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              01. Generated Storyboard Scenes
            </h3>
            <span className="text-xs text-slate-500">
              Edit prompts below to refine scene tone
            </span>
          </div>

          <div className="space-y-4">
            {scenes.map((scene, idx) => (
              <div
                key={scene.scene}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-blue-600 tabular-nums">
                      Scene 0{scene.scene}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <h4 className="font-display text-sm font-semibold text-slate-900">
                      {scene.title}
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {scene.timeOfDay}
                  </span>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Visual4Story Scene Prompt
                  </span>
                  <textarea
                    rows={3}
                    value={scene.visual_prompt}
                    onChange={(e) => {
                      const val = e.target.value;
                      setScenes((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, visual_prompt: val } : s
                        )
                      );
                    }}
                    className="w-full px-3 py-2 text-xs leading-relaxed text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Voiceover / Caption Narration
                  </span>
                  <textarea
                    rows={2}
                    value={scene.narration}
                    onChange={(e) => {
                      const val = e.target.value;
                      setScenes((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, narration: val } : s))
                      );
                    }}
                    className="w-full px-3 py-2 text-xs leading-relaxed text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </label>

                <div className="text-[11px] font-mono text-slate-500">
                  Hardware Callout: {scene.hardware_callout}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Bridge JSON Schema */}
        <div className="lg:col-span-5 bg-slate-900 text-slate-100 rounded-xl border border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-200">
                Visual4Story JSON Bridge Payload
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                POST /api/generate-story-payload
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed text-slate-200 overflow-x-auto max-h-[620px] overflow-y-auto">
            {formattedJson}
          </pre>
        </div>
      </div>

      {/* Post-Approval Firmware & Mac mini Stack Exporter */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              02. Deployment Firmware & Mac mini Stack Exporter
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ready-to-flash ESPHome YAML per XIAO ESP32C6 node and Docker Compose orchestration for your Mac mini hub.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setDeployTab('esphome')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  deployTab === 'esphome'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ESPHome XIAO C6 YAML
              </button>
              <button
                type="button"
                onClick={() => setDeployTab('docker')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  deployTab === 'docker'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mac mini docker-compose.yml
              </button>
            </div>

            {deployTab === 'esphome' && edgeNodes.length > 0 && (
              <select
                value={selectedNodeId}
                onChange={(e) => setSelectedNodeId(e.target.value)}
                aria-label="Select XIAO ESP32C6 node"
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {edgeNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} ({n.id})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy YAML</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <pre className="p-6 bg-slate-950 text-slate-100 text-xs font-mono leading-relaxed overflow-x-auto max-h-[380px] overflow-y-auto">
          {firmwareSnippet}
        </pre>
      </section>
    </div>
  );
};
