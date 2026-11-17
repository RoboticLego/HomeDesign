import React, { useState } from 'react';
import { ArrowRight, Cpu, Layers, SlidersHorizontal } from 'lucide-react';
import { SPACE_PRESETS } from '../data/presets';
import { buildCalculationResult } from '../engine/spatialEngine';
import { SpaceConfigInput, SpacePreset } from '../types/spaceConfig';

interface PresetsOverviewProps {
  activeConfig: SpaceConfigInput;
  onStartWizard: () => void;
  onOpenStudio: () => void;
  onLoadPreset: (preset: SpacePreset, targetView: 'studio' | 'wizard') => void;
}

export const PresetsOverview: React.FC<PresetsOverviewProps> = ({
  activeConfig,
  onStartWizard,
  onOpenStudio,
  onLoadPreset,
}) => {
  const [heroImgError, setHeroImgError] = useState(false);
  const [presetImgErrors, setPresetImgErrors] = useState<Record<string, boolean>>({});

  return (
    <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-10 lg:py-14 space-y-16">
      {/* Hero Split */}
      <section className="space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-8">
            <div className="space-y-5">
              <p className="text-xs font-medium text-blue-600 tracking-wide">
                XIAO ESP32C6 + Apple Mac mini Spatial Configurator
              </p>
              <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] text-balance">
                Turn physical floorplans into hardware layouts and Visual4Story scenes
              </h1>
              <p className="text-base lg:text-lg text-slate-600 leading-relaxed max-w-xl">
                Size 24GHz mmWave edge nodes, isolate urban RF interference over Thread, compute a live Bill of Materials for your Mac mini hub, and export structured storyboard prompts directly to Visual4Story.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={onStartWizard}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                <span>Configure New Space</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-800 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <span>Resume {activeConfig.projectName}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              {!heroImgError ? (
                <img
                  src="/src/assets/images/hardware_xiao_macmini_1794567192910.jpg"
                  alt="Apple Mac mini local compute hub beside a matte concealed XIAO ESP32C6 smart space sensor pod"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600">
                  <Cpu className="w-10 h-10 mb-3 text-slate-500" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-800">
                    XIAO ESP32C6 + Mac mini Reference Hardware
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Local Thread / Wi-Fi 6 sensor mesh orchestrated on premise
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 4-column Architectural Spec Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Edge Controller</div>
            <div className="font-display text-base font-semibold text-slate-900">
              Seeed XIAO ESP32C6
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Dual Thread 802.15.4 and Wi-Fi 6 TWT radio sized per 15–19 sqm zone.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Presence Sensing</div>
            <div className="font-display text-base font-semibold text-slate-900">
              24GHz mmWave Radar
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Static seated occupancy and micro-motion detection without optical cameras.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">On-Premise Compute</div>
            <div className="font-display text-base font-semibold text-slate-900">
              Apple Mac mini M4
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              16GB to 24GB unified memory hosting Home Assistant, MQTT, and Ollama.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Visual Narrative</div>
            <div className="font-display text-base font-semibold text-slate-900">
              Visual4Story Bridge
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Compiles interior style, lighting, and sensor layout into 3-scene JSON payloads.
            </p>
          </div>
        </div>
      </section>

      {/* Preset Templates */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
              01. Reference Space Blueprints
            </h2>
            <p className="text-sm text-slate-600">
              Load a calibrated venue profile directly into the 2D floorplan studio or customize parameters in the wizard.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartWizard}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>Start blank configuration</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {SPACE_PRESETS.map((preset) => {
            const calc = buildCalculationResult(preset.config);
            const hasImgError = presetImgErrors[preset.id];
            return (
              <article
                key={preset.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-slate-100 border-b border-slate-200 overflow-hidden">
                  {!hasImgError ? (
                    <img
                      src={preset.thumbnailUrl}
                      alt={`${preset.title} interior architectural reference`}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setPresetImgErrors((prev) => ({ ...prev, [preset.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-500 bg-slate-100">
                      <Layers className="w-8 h-8 mb-2" aria-hidden="true" />
                      <span className="text-xs font-medium">{preset.title}</span>
                    </div>
                  )}
                </div>

                <div className="p-6 flex-1 flex flex-col justify-between space-y-6">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                      <span>{preset.config.spaceType}</span>
                      <span aria-hidden="true">·</span>
                      <span>{preset.config.dimensions.areaSqm} sqm</span>
                      <span aria-hidden="true">·</span>
                      <span>{preset.config.dimensions.seatingCapacity} seats</span>
                      <span aria-hidden="true">·</span>
                      <span>{calc.xiaoNodeCount} XIAO C6 nodes</span>
                    </div>

                    <h3 className="font-display text-xl font-semibold text-slate-900">
                      {preset.title}
                    </h3>

                    <p className="text-sm text-slate-600 leading-relaxed">
                      {preset.subtitle}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
                    <div className="text-xs text-slate-600 space-y-0.5 tabular-nums">
                      <div className="font-medium text-slate-900">
                        {calc.macMini.model}
                      </div>
                      <div className="font-mono text-slate-500">
                        Est. Hardware ${calc.roi.hardwareSubtotalUsd.toLocaleString()} · Payback{' '}
                        {calc.roi.paybackMonths} mo
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadPreset(preset, 'wizard')}
                        className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Customize
                      </button>
                      <button
                        type="button"
                        onClick={() => onLoadPreset(preset, 'studio')}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        Open in Studio
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
