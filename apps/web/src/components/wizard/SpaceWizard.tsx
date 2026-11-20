import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Upload, X } from 'lucide-react';
import { buildCalculationResult } from '@shopdesign/engine';
import {
  ConcealmentPreference,
  InteriorStyle,
  LayoutType,
  LightingFixtureType,
  PeakWindowType,
  SpaceConfigInput,
} from '@shopdesign/engine';

interface SpaceWizardProps {
  config: SpaceConfigInput;
  onChangeConfig: (next: SpaceConfigInput) => void;
  onComplete: () => void;
  /** Reuse inside another page (e.g. the brief editor). */
  embedded?: boolean;
  title?: string;
  subtitle?: string;
  completeLabel?: string;
}

const STEPS = [
  { id: 1, title: '01. Dimensions & Layout', short: 'Dimensions' },
  { id: 2, title: '02. Automation Intents', short: 'Intents' },
  { id: 3, title: '03. Targets & RF Environment', short: 'Targets & RF' },
  { id: 4, title: '04. Design & Concealment', short: 'Design' },
];

const INTERIOR_STYLES: { style: InteriorStyle; desc: string }[] = [
  { style: 'Warm Japandi', desc: 'Oak tables, limewash walls, warm linen pendants' },
  { style: 'Minimalist Nordic', desc: 'Birch desks, acoustic felt baffles, crisp daylight' },
  { style: 'Industrial Brick', desc: 'Exposed masonry, matte black conduit, warm Edison' },
  { style: 'Modern Co-working', desc: 'Modular booths, glass partitions, linear track' },
];

const LIGHTING_FIXTURES: LightingFixtureType[] = [
  'Warm pendant lights (2700K–3000K)',
  'Linear architectural track (tunable)',
  'Recessed studio downlights',
  'Mixed vintage Edison & ambient strips',
];

const CONCEALMENT_OPTIONS: ConcealmentPreference[] = [
  'Under-table mount',
  'Ceiling canopy',
  'Behind counter',
  'Wall sconce recess',
];

const PEAK_WINDOWS: PeakWindowType[] = [
  '7:30–9:30 AM Morning Commuters',
  '12:00–2:30 PM Lunch & Afternoon Laptops',
  'Dual Peak (Morning Rush + Afternoon Focus)',
  'All-Day Co-working & Evening Events',
];

export const SpaceWizard: React.FC<SpaceWizardProps> = ({
  config,
  onChangeConfig,
  onComplete,
  embedded = false,
  title = 'Space Intake Wizard',
  subtitle = 'Define physical dimensions, serving targets, RF environment, and interior aesthetic to compute your hardware BOM and Visual4Story scenes.',
  completeLabel = 'Generate Floorplan & BOM',
}) => {
  const [step, setStep] = useState(1);
  const previewCalc = useMemo(() => buildCalculationResult(config), [config]);

  const handleFloorplanUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChangeConfig({
          ...config,
          dimensions: {
            ...config.dimensions,
            floorplanImageUrl: reader.result,
          },
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleIntent = (key: keyof SpaceConfigInput['intents']) => {
    onChangeConfig({
      ...config,
      intents: {
        ...config.intents,
        [key]: !config.intents[key],
      },
    });
  };

  const toggleSurrounding = (key: keyof SpaceConfigInput['surroundings']) => {
    onChangeConfig({
      ...config,
      surroundings: {
        ...config.surroundings,
        [key]: !config.surroundings[key],
      },
    });
  };

  return (
    <div className={embedded ? 'space-y-8' : 'max-w-[1440px] mx-auto px-6 lg:px-10 py-8 lg:py-10 space-y-8'}>
      {/* Header & Step Progress */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-slate-200 pb-6">
        <div>
          {embedded ? (
            <h2 className="font-display text-xl font-bold text-slate-900 tracking-tight">{title}</h2>
          ) : (
            <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">{title}</h1>
          )}
          <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg overflow-x-auto">
          {STEPS.map((s) => {
            const active = step === s.id;
            const completed = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : completed
                    ? 'text-blue-700 hover:bg-white/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {completed && <Check className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />}
                <span>{s.short}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Main Wizard Form */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 lg:p-8 space-y-8">
          {step === 1 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  01. Space Dimensions & Floorplan
                </h2>
                <p className="text-sm text-slate-600">
                  Area, ceiling height, and partitioning directly determine 24GHz mmWave node spacing.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Project Name</span>
                  <input
                    type="text"
                    value={config.projectName}
                    onChange={(e) =>
                      onChangeConfig({ ...config, projectName: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="e.g. Nordic Corner Roasters"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Venue Category</span>
                  <input
                    type="text"
                    value={config.spaceType}
                    onChange={(e) =>
                      onChangeConfig({ ...config, spaceType: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="e.g. Boutique Coffee Shop"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Floor Area (sqm)
                  </span>
                  <input
                    type="number"
                    min={20}
                    max={1500}
                    value={config.dimensions.areaSqm}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        dimensions: {
                          ...config.dimensions,
                          areaSqm: Math.max(20, Number(e.target.value) || 20),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Ceiling Height (m)
                  </span>
                  <input
                    type="number"
                    min={2.2}
                    max={8}
                    step={0.1}
                    value={config.dimensions.ceilingHeightM}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        dimensions: {
                          ...config.dimensions,
                          ceilingHeightM: Math.max(2.2, Number(e.target.value) || 2.8),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Seating Capacity
                  </span>
                  <input
                    type="number"
                    min={4}
                    max={400}
                    value={config.dimensions.seatingCapacity}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        dimensions: {
                          ...config.dimensions,
                          seatingCapacity: Math.max(4, Number(e.target.value) || 12),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-700">
                  Spatial Partitioning
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        value: 'open-plan',
                        label: 'Open-Plan Layout',
                        detail: '1 XIAO + mmWave node per ~19 sqm',
                      },
                      {
                        value: 'partitioned',
                        label: 'Partitioned Zones / Booths',
                        detail: '1 XIAO + mmWave node per ~15 sqm to bypass walls',
                      },
                    ] as { value: LayoutType; label: string; detail: string }[]
                  ).map((opt) => {
                    const selected = config.dimensions.layoutType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onChangeConfig({
                            ...config,
                            dimensions: { ...config.dimensions, layoutType: opt.value },
                          })
                        }
                        className={`text-left p-4 rounded-lg border transition-colors ${
                          selected
                            ? 'border-blue-600 bg-blue-50/40'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900">
                          {opt.label}
                        </div>
                        <div className="text-xs text-slate-600 mt-1">{opt.detail}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Floorplan Upload */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <span className="text-xs font-medium text-slate-700">
                  Optional Floorplan Blueprint Image
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-slate-500" aria-hidden="true" />
                    <span>Upload Floorplan PNG / JPG</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFloorplanUpload}
                      className="sr-only"
                    />
                  </label>
                  {config.dimensions.floorplanImageUrl ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                      <span>Custom floorplan loaded onto 2D canvas</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeConfig({
                            ...config,
                            dimensions: { ...config.dimensions, floorplanImageUrl: null },
                          })
                        }
                        className="p-1 text-slate-400 hover:text-slate-700"
                        aria-label="Remove uploaded floorplan"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">
                      Leave empty to use an auto-generated architectural schematic grid.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  02. Configuration Intent
                </h2>
                <p className="text-sm text-slate-600">
                  Select which smart-space capabilities your XIAO ESP32C6 nodes and Mac mini hub will orchestrate.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    key: 'tableOccupancy' as const,
                    title: 'Table Turnover & Seat Occupancy',
                    hardware: 'HLK-LD2410C 24GHz mmWave Radar',
                    desc: 'Detects static seated guests without cameras to measure dwell time and live table availability.',
                  },
                  {
                    key: 'queueForecasting' as const,
                    title: 'Queue & Rush-Hour Forecasting',
                    hardware: 'VL53L4CD ToF + E-Ink Display + Local LLM',
                    desc: 'Counts entrance crossings and runs local Mac mini rush forecasting to alert baristas early.',
                  },
                  {
                    key: 'adaptiveAtmosphere' as const,
                    title: 'Adaptive Atmosphere & Comfort',
                    hardware: 'SCD41 CO2 + VEML7700 Lux + I2S Acoustic',
                    desc: 'Dynamically warms pendant lighting, balances acoustic levels, and modulates fresh air intake.',
                  },
                  {
                    key: 'equipmentHealth' as const,
                    title: 'Equipment Health Monitoring',
                    hardware: 'SCT-013 CT Clamp + ADXL345 Vibration',
                    desc: 'Monitors espresso boiler power draw and refrigerator compressor vibration for early maintenance.',
                  },
                ].map((item) => {
                  const active = config.intents[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleIntent(item.key)}
                      className={`text-left p-5 rounded-xl border transition-colors flex flex-col justify-between space-y-3 ${
                        active
                          ? 'border-blue-600 bg-blue-50/40'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-display text-sm font-semibold text-slate-900">
                            {item.title}
                          </span>
                          <span
                            className={`w-5 h-5 rounded flex items-center justify-center shrink-0 border ${
                              active
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-300'
                            }`}
                          >
                            {active && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-100">
                        {item.hardware}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  03. Serving Targets & RF Environment
                </h2>
                <p className="text-sm text-slate-600">
                  Footfall drives ROI turnover modeling; surrounding RF congestion governs Thread vs. Wi-Fi 6 isolation.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Average Daily Footfall
                  </span>
                  <input
                    type="number"
                    min={20}
                    max={3000}
                    value={config.targets.dailyFootfall}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        targets: {
                          ...config.targets,
                          dailyFootfall: Math.max(20, Number(e.target.value) || 100),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Active Staff Headcount
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={config.targets.staffCount}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        targets: {
                          ...config.targets,
                          staffCount: Math.max(1, Number(e.target.value) || 2),
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">
                  Peak Rush Window
                </span>
                <select
                  value={config.targets.peakWindow}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      targets: {
                        ...config.targets,
                        peakWindow: e.target.value as PeakWindowType,
                      },
                    })
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {PEAK_WINDOWS.map((pw) => (
                    <option key={pw} value={pw}>
                      {pw}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <span className="text-xs font-medium text-slate-700">
                  Surroundings & RF Characteristics
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    {
                      key: 'streetGlassGlare' as const,
                      label: 'Street-Facing Glass (Solar Glare)',
                      note: 'Triggers daylight harvesting & afternoon dimming prompts',
                    },
                    {
                      key: 'denseWifiCongestion' as const,
                      label: 'Dense Urban Wi-Fi Congestion',
                      note: 'Enforces IEEE 802.15.4 Thread mesh isolation on XIAO C6',
                    },
                    {
                      key: 'noisyStreetTraffic' as const,
                      label: 'Noisy Street Traffic Frontage',
                      note: 'Enables dynamic audio gain & acoustic floor compensation',
                    },
                    {
                      key: 'quietResidential' as const,
                      label: 'Quiet Residential Corner',
                      note: 'Calibrates lower ambient noise & evening warmth curves',
                    },
                  ].map((env) => {
                    const checked = config.surroundings[env.key];
                    return (
                      <button
                        key={env.key}
                        type="button"
                        onClick={() => toggleSurrounding(env.key)}
                        className={`text-left p-3.5 rounded-lg border transition-colors flex items-start gap-3 ${
                          checked
                            ? 'border-blue-600 bg-blue-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" aria-hidden="true" />}
                        </span>
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            {env.label}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {env.note}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  04. In-House Design & Hardware Concealment
                </h2>
                <p className="text-sm text-slate-600">
                  Guides both physical enclosure finishes and the Visual4Story architectural rendering style.
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-700">
                  Interior Style Direction
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {INTERIOR_STYLES.map((item) => {
                    const active = config.design.interiorStyle === item.style;
                    return (
                      <button
                        key={item.style}
                        type="button"
                        onClick={() =>
                          onChangeConfig({
                            ...config,
                            design: {
                              ...config.design,
                              interiorStyle: item.style,
                              materialNotes: item.desc,
                            },
                          })
                        }
                        className={`text-left p-4 rounded-lg border transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900">
                          {item.style}
                        </div>
                        <div className="text-xs text-slate-600 mt-1">{item.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700">
                  Materials & Surface Palette (Sent to Visual4Story)
                </span>
                <input
                  type="text"
                  value={config.design.materialNotes}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      design: { ...config.design, materialNotes: e.target.value },
                    })
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Primary Lighting Fixtures
                  </span>
                  <select
                    value={config.design.lightingFixture}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        design: {
                          ...config.design,
                          lightingFixture: e.target.value as LightingFixtureType,
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {LIGHTING_FIXTURES.map((lf) => (
                      <option key={lf} value={lf}>
                        {lf}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Enclosure Concealment Preference
                  </span>
                  <select
                    value={config.design.concealmentPreference}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        design: {
                          ...config.design,
                          concealmentPreference: e.target.value as ConcealmentPreference,
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {CONCEALMENT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Wizard Footer Controls */}
          <div className="pt-6 border-t border-slate-100 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>

            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(4, s + 1))}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
              >
                <span>{completeLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Right Live Calculation Preview */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-1 border-b border-slate-100 pb-4">
            <div className="text-xs font-medium text-slate-500">Live Sizing Preview</div>
            <div className="font-display text-lg font-semibold text-slate-900 truncate">
              {config.projectName || 'Untitled Space'}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {config.dimensions.areaSqm} sqm · {config.dimensions.seatingCapacity} seats ·{' '}
              {config.dimensions.layoutType}
            </div>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">XIAO ESP32C6 Nodes</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {previewCalc.xiaoNodeCount} units
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">RF Transport</dt>
              <dd className="font-mono text-xs font-medium text-slate-900">
                {previewCalc.rfProtocolRule.primaryProtocol}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">Central Compute</dt>
              <dd className="font-medium text-slate-900 text-right">
                {previewCalc.macMini.platform === 'dgx-spark' ? 'NVIDIA DGX Spark' : 'Mac mini M4'} ({previewCalc.macMini.ramGb}GB)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <dt className="text-slate-600">Hardware Subtotal</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                ${previewCalc.roi.hardwareSubtotalUsd.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">Est. Monthly Benefit</dt>
              <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                +${previewCalc.roi.monthlyTotalBenefitUsd.toLocaleString()}/mo
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">Projected Payback</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {previewCalc.roi.paybackMonths} months
              </dd>
            </div>
          </dl>

          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="text-xs font-medium text-slate-700">RF Protocol Rule</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {previewCalc.rfProtocolRule.reason}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
