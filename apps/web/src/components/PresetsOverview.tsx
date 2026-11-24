import React, { useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Camera,
  Cpu,
  Layers,
  PencilRuler,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { AUTONOMOUS_PRESETS, SPACE_PRESETS } from '../data/presets';
import { ExitMonitoringUseCase } from './ExitMonitoringUseCase';
import { buildCalculationResult } from '@shopdesign/engine';
import { SpaceConfigInput, SpacePreset } from '@shopdesign/engine';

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

  return (
    <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-10 lg:py-14 space-y-16">
      {/* Hero Split */}
      <section className="space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-8">
            <div className="space-y-5">
              <p className="text-xs font-medium text-blue-600 tracking-wide">
                From bits to atoms · AI that designs, builds and runs real shops
              </p>
              <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] text-balance">
                Turn a shop brief into a working smart space
              </h1>
              <p className="text-base lg:text-lg text-slate-600 leading-relaxed max-w-xl">
                Describe your space and goals. The planner lays out zones, fixtures and products, sizes XIAO sensor nodes and camera AI, picks a Mac mini or DGX Spark hub, and prices the hardware with an ROI estimate. Then the design is installed and runs in the shop.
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
                  src="/images/hardware_xiao_macmini_1794567192910.jpg"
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
              Occupancy and dwell time without cameras, where cameras aren't wanted.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">On-Premise Compute</div>
            <div className="font-display text-base font-semibold text-slate-900">
              Mac mini or DGX Spark
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Home Assistant, MQTT and local AI models in the shop. The Spark adds GPU camera AI.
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

      <BitsToAtoms onStartWizard={onStartWizard} />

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
          {SPACE_PRESETS.map((preset) => (
            <PresetCard key={preset.id} preset={preset} onLoadPreset={onLoadPreset} />
          ))}
        </div>
      </section>

      {/* Autonomous shop concepts */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
              02. Autonomous Shop Concepts
            </h2>
            <p className="text-sm text-slate-600 max-w-2xl">
              Shops that run without staff on site. The planner already sizes their cameras, Jetson nodes,
              door access and DGX Spark hub; the on-site vision software is still being built.
            </p>
          </div>
          <StatusBadge status="planner" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {AUTONOMOUS_PRESETS.map((preset) => (
            <PresetCard key={preset.id} preset={preset} onLoadPreset={onLoadPreset} />
          ))}
        </div>
      </section>

      <ExitMonitoringUseCase onStartWizard={onStartWizard} />
    </div>
  );
};

// ---------------------------------------------------------------------------
// "From bits to atoms": how AI goes from a brief to a shop that runs itself.
// Status labels must match docs/plan_02.md. Update them as phases ship so the
// page never claims a feature that isn't built.
// ---------------------------------------------------------------------------

type StageStatus = 'live' | 'built' | 'planner' | 'soon';

const STATUS_LABEL: Record<StageStatus, { text: string; className: string }> = {
  live: { text: 'Live', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  built: { text: 'Built · field test next', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  planner: { text: 'In the planner · edge stack coming', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  soon: { text: 'Coming soon', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const StatusBadge: React.FC<{ status: StageStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-full whitespace-nowrap ${STATUS_LABEL[status].className}`}
  >
    {STATUS_LABEL[status].text}
  </span>
);

const STAGES: {
  step: string;
  title: string;
  icon: React.ElementType;
  body: string;
  status: StageStatus;
}[] = [
  {
    step: '01',
    title: 'Design',
    icon: PencilRuler,
    body: 'Post a brief. The engine drafts zones, fixtures, merchandising and a costed device plan, and designers turn it into proposals.',
    status: 'live',
  },
  {
    step: '02',
    title: 'Install',
    icon: Wrench,
    body: 'The accepted plan becomes ready-to-flash XIAO configs, a hub stack and an installation checklist. The hub enrolls itself and reports its health.',
    status: 'built',
  },
  {
    step: '03',
    title: 'Operate',
    icon: Camera,
    body: 'Jetson nodes analyse the cameras on site, and the hub runs door access, self-checkout and restock alerts. Video never leaves the shop.',
    status: 'planner',
  },
  {
    step: '04',
    title: 'Improve',
    icon: TrendingUp,
    body: 'Footfall, dwell time and conversion are measured against the ROI the design promised, so the next change is based on data.',
    status: 'soon',
  },
];

const BitsToAtoms: React.FC<{ onStartWizard: () => void }> = ({ onStartWizard }) => (
  <section className="space-y-8" aria-labelledby="bits-to-atoms-heading">
    <div className="max-w-3xl space-y-3">
      <p className="text-xs font-medium text-blue-600 tracking-wide">From bits to atoms</p>
      <h2
        id="bits-to-atoms-heading"
        className="font-display text-3xl font-semibold text-slate-900 tracking-tight text-balance"
      >
        AI shouldn't stop at the screen
      </h2>
      <p className="text-base text-slate-600 leading-relaxed">
        Most AI ends with a document. Here it carries on: from a brief, to a design, to sensors and
        cameras on the wall, to a shop that runs with fewer staff. The thinking happens on a hub inside
        the shop, so it keeps working offline and guest data stays private.
      </p>
    </div>

    {/* Four stages */}
    <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {STAGES.map(({ step, title, icon: Icon, body, status }) => (
        <li key={step} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 text-white">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-mono text-xs text-slate-400 tabular-nums">{step}</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-slate-900">{title}</h3>
          <p className="text-sm text-slate-600 leading-relaxed flex-1">{body}</p>
          <div>
            <StatusBadge status={status} />
          </div>
        </li>
      ))}
    </ol>

    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Hub tiers */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="font-display text-lg font-semibold text-slate-900">Two sizes of on-site AI hub</h3>
          <p className="text-sm text-slate-600">The planner picks the hub for you, based on what the shop needs to do.</p>
        </div>
        <div className="space-y-4">
          <div className="flex gap-3">
            <Cpu className="w-5 h-5 mt-0.5 text-slate-500 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-slate-900">Apple Mac mini</div>
              <p className="text-sm text-slate-600">
                Staffed shops and cafés: sensors, Home Assistant and a local language model.
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <Cpu className="w-5 h-5 mt-0.5 text-slate-900 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-slate-900">NVIDIA DGX Spark</div>
              <p className="text-sm text-slate-600">
                Staffless shops, loss prevention, or more than 8 cameras: combines events from every Jetson
                and runs larger models on a GPU.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Hotel use case */}
      <div className="lg:col-span-7 bg-slate-900 text-white rounded-xl p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-semibold">First market: hotels for travellers</h3>
          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium border border-white/25 rounded-full text-white/80">
            Coming soon
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex gap-3">
            <BedDouble className="w-5 h-5 mt-0.5 text-white/70 shrink-0" aria-hidden="true" />
            <p className="text-sm text-white/80 leading-relaxed">
              <span className="font-semibold text-white">In-room smart cabinets.</span> Unlock with your key
              card, take what you need, and it's added to your room bill.
            </p>
          </div>
          <div className="flex gap-3">
            <Store className="w-5 h-5 mt-0.5 text-white/70 shrink-0" aria-hidden="true" />
            <p className="text-sm text-white/80 leading-relaxed">
              <span className="font-semibold text-white">24-hour lobby mini-market.</span> Self-checkout,
              door access and restock lists for housekeeping, with no one at the till.
            </p>
          </div>
        </div>
        <div className="flex gap-3 pt-4 border-t border-white/15">
          <ShieldCheck className="w-5 h-5 mt-0.5 text-emerald-300 shrink-0" aria-hidden="true" />
          <p className="text-sm text-white/80 leading-relaxed">
            Privacy by design: no cameras in guest rooms, cabinet cameras see only the shelves, and video
            is analysed on site and never uploaded.
          </p>
        </div>
        <div>
          <button
            type="button"
            onClick={onStartWizard}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <span>Plan a space</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  </section>
);

// ---------------------------------------------------------------------------
// One reference blueprint card, shared by the 01 and 02 sections.
// ---------------------------------------------------------------------------

const PresetCard: React.FC<{
  preset: SpacePreset;
  onLoadPreset: (preset: SpacePreset, targetView: 'studio' | 'wizard') => void;
}> = ({ preset, onLoadPreset }) => {
  const [imgError, setImgError] = useState(false);
  const calc = buildCalculationResult(preset.config);
  const { cameraCount } = calc;
  const staffless = !!preset.config.intents.staffless;

  return (
    <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      <div className="aspect-video bg-slate-100 border-b border-slate-200 overflow-hidden">
        {!imgError ? (
          <img
            src={preset.thumbnailUrl}
            alt={`${preset.title} interior reference`}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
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
            {staffless ? (
              <>
                <span aria-hidden="true">·</span>
                <span>No staff on site</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span>{preset.config.dimensions.seatingCapacity} seats</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{calc.xiaoNodeCount} XIAO C6 nodes</span>
            {cameraCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{cameraCount} AI cameras</span>
              </>
            )}
          </div>

          <h3 className="font-display text-xl font-semibold text-slate-900">{preset.title}</h3>

          <p className="text-sm text-slate-600 leading-relaxed">{preset.subtitle}</p>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600 space-y-0.5 tabular-nums">
            <div className="font-medium text-slate-900">{calc.macMini.model}</div>
            <div className="font-mono text-slate-500">
              Est. Hardware ${calc.roi.hardwareSubtotalUsd.toLocaleString()} · Payback {calc.roi.paybackMonths} mo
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
};
