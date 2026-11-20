import React, { useRef, useState } from 'react';
import { Eye, EyeOff, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  RadioProtocol,
  SensorNode,
  ShopLayout,
  SpaceConfigInput,
} from '@shopdesign/engine';

interface FloorplanEditorProps {
  config: SpaceConfigInput;
  nodes: SensorNode[];
  rfProtocol: RadioProtocol;
  onUpdateNodes: (nextNodes: SensorNode[]) => void;
  onResetLayout: () => void;
  /** When present, real fixtures are drawn under the device pins. */
  layout?: ShopLayout;
}

const ROLE_STYLES: Record<
  SensorNode['role'],
  { label: string; colorClass: string; stroke: string; fill: string }
> = {
  'zone-mmwave': {
    label: 'mmWave Presence',
    colorClass: 'bg-blue-600 text-white border-blue-700',
    stroke: '#2563eb',
    fill: 'rgba(37, 99, 235, 0.08)',
  },
  'entrance-counter': {
    label: 'Entrance ToF + E-Ink',
    colorClass: 'bg-amber-600 text-white border-amber-700',
    stroke: '#d97706',
    fill: 'rgba(217, 119, 6, 0.08)',
  },
  'atmosphere-env': {
    label: 'Lux / CO2 / Acoustic',
    colorClass: 'bg-emerald-600 text-white border-emerald-700',
    stroke: '#16a34a',
    fill: 'rgba(22, 163, 74, 0.08)',
  },
  'equipment-ct': {
    label: 'Equipment CT + Vib',
    colorClass: 'bg-slate-700 text-white border-slate-800',
    stroke: '#334155',
    fill: 'rgba(51, 65, 85, 0.08)',
  },
  'chiller-temp': {
    label: 'Chiller temperature',
    colorClass: 'bg-cyan-600 text-white border-cyan-700',
    stroke: '#0891b2',
    fill: 'rgba(8, 145, 178, 0.08)',
  },
  'shelf-weight': {
    label: 'Shelf stock weight',
    colorClass: 'bg-violet-600 text-white border-violet-700',
    stroke: '#7c3aed',
    fill: 'rgba(124, 58, 237, 0.08)',
  },
  'people-counter': {
    label: 'Footfall heatmap radar',
    colorClass: 'bg-rose-600 text-white border-rose-700',
    stroke: '#e11d48',
    fill: 'rgba(225, 29, 72, 0.06)',
  },
  'lighting-control': {
    label: 'Lighting control',
    colorClass: 'bg-yellow-500 text-slate-900 border-yellow-600',
    stroke: '#ca8a04',
    fill: 'rgba(202, 138, 4, 0.06)',
  },
  'esl-gateway': {
    label: 'E-ink label access point',
    colorClass: 'bg-teal-700 text-white border-teal-800',
    stroke: '#0f766e',
    fill: 'rgba(15, 118, 110, 0.05)',
  },
  'ip-camera': {
    label: 'AI camera',
    colorClass: 'bg-purple-600 text-white border-purple-700',
    stroke: '#9333ea',
    fill: 'rgba(147, 51, 234, 0.06)',
  },
  'vision-jetson': {
    label: 'Jetson vision node',
    colorClass: 'bg-lime-600 text-white border-lime-700',
    stroke: '#65a30d',
    fill: 'rgba(101, 163, 13, 0.06)',
  },
  'door-access': {
    label: 'Door access',
    colorClass: 'bg-amber-700 text-white border-amber-800',
    stroke: '#b45309',
    fill: 'rgba(180, 83, 9, 0.06)',
  },
  'mac-mini-hub': {
    label: 'AI Hub',
    colorClass: 'bg-slate-900 text-white border-slate-950',
    stroke: '#0f172a',
    fill: 'rgba(15, 23, 42, 0.06)',
  },
};

export const FloorplanEditor: React.FC<FloorplanEditorProps> = ({
  config,
  nodes,
  rfProtocol,
  onUpdateNodes,
  onResetLayout,
  layout,
}) => {
  const hasFixtures = (layout?.fixtures.length ?? 0) > 0;
  const wallY = hasFixtures ? 497 : 468; // street-side wall, where the door and glass are
  const canvasRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string>(nodes[0]?.id ?? '');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [showCoverage, setShowCoverage] = useState(true);
  const [showMeshLinks, setShowMeshLinks] = useState(true);

  const selectedNode = nodes.find((n) => n.id === selectedId) ?? nodes[0];
  const macHub = nodes.find((n) => n.role === 'mac-mini-hub');

  const handlePointerDown = (e: React.PointerEvent, nodeId: string) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelectedId(nodeId);
    setDraggingId(nodeId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / rect.width) * 100;
    const rawY = ((e.clientY - rect.top) / rect.height) * 100;
    const xPercent = Math.round(Math.min(95, Math.max(5, rawX)) * 10) / 10;
    const yPercent = Math.round(Math.min(94, Math.max(6, rawY)) * 10) / 10;

    onUpdateNodes(
      nodes.map((n) => (n.id === draggingId ? { ...n, xPercent, yPercent } : n))
    );
  };

  const handlePointerUp = () => {
    setDraggingId(null);
  };

  const handleAddNode = () => {
    const zoneCount = nodes.filter((n) => n.role === 'zone-mmwave').length;
    const newId = `xiao-custom-${Date.now().toString().slice(-4)}`;
    const newNode: SensorNode = {
      id: newId,
      label: `Extra Zone ${String.fromCharCode(65 + zoneCount)}`,
      role: 'zone-mmwave',
      xPercent: 50,
      yPercent: 50,
      coverageRadiusM: 4.0,
      protocol: rfProtocol,
      enclosure: config.design.concealmentPreference,
      hardwareStack: 'XIAO ESP32C6 + HLK-LD2410C 24GHz mmWave',
      powerDrawW: 0.9,
    };
    onUpdateNodes([...nodes, newNode]);
    setSelectedId(newId);
  };

  const handleRemoveSelected = () => {
    if (!selectedNode || selectedNode.role === 'mac-mini-hub') return;
    const remaining = nodes.filter((n) => n.id !== selectedNode.id);
    onUpdateNodes(remaining);
    setSelectedId(remaining[0]?.id ?? '');
  };

  // Approximate visual floor dimensions in meters (aspect ~16:10)
  const floorWidthM = Math.sqrt(config.dimensions.areaSqm * 1.6);
  const tableClusters = Math.min(
    12,
    Math.max(3, Math.round(config.dimensions.seatingCapacity / 4))
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* 2D Interactive Canvas */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
            <span className="font-semibold text-slate-900">2D Spatial Pin Drop</span>
            <span aria-hidden="true">·</span>
            <span>{config.dimensions.areaSqm} sqm</span>
            <span aria-hidden="true">·</span>
            <span>Drag nodes to fine-tune radar cones</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCoverage((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showCoverage
                  ? 'bg-white border-slate-300 text-slate-900'
                  : 'bg-slate-100 border-transparent text-slate-600'
              }`}
            >
              {showCoverage ? (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Radar Cones</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMeshLinks((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showMeshLinks
                  ? 'bg-white border-slate-300 text-slate-900'
                  : 'bg-slate-100 border-transparent text-slate-600'
              }`}
            >
              Mesh Links
            </button>

            <button
              type="button"
              onClick={handleAddNode}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Node</span>
            </button>

            <button
              type="button"
              onClick={onResetLayout}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              title="Reset auto-calculated node positions"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Canvas Viewport */}
        <div
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-full aspect-[16/10] drafting-grid bg-slate-50 overflow-hidden select-none touch-none"
        >
          {config.dimensions.floorplanImageUrl ? (
            <img
              src={config.dimensions.floorplanImageUrl}
              alt="Uploaded architectural floorplan"
              className="absolute inset-0 w-full h-full object-contain opacity-85 pointer-events-none"
            />
          ) : (
            /* Auto-generated architectural floorplan schematic */
            <svg
              viewBox="0 0 800 500"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              {/* Outer architectural walls */}
              {/* With a layout, walls sit at the canvas edge so fixtures and pins share one coordinate space */}
              <rect
                x={hasFixtures ? 3 : 32}
                y={hasFixtures ? 3 : 32}
                width={hasFixtures ? 794 : 736}
                height={hasFixtures ? 494 : 436}
                fill="#ffffff"
                fillOpacity="0.82"
                stroke="#0f172a"
                strokeWidth="3"
              />
              {/* Street-facing glass highlight */}
              {config.surroundings.streetGlassGlare && (
                <line
                  x1="32"
                  y1={wallY}
                  x2="520"
                  y2={wallY}
                  stroke="#3b82f6"
                  strokeWidth="6"
                />
              )}
              {/* Entrance doorway gap */}
              <line
                x1="80"
                y1={wallY}
                x2="155"
                y2={wallY}
                stroke="#f8fafc"
                strokeWidth="6"
              />
              <path
                d={`M 80 ${wallY} A 75 75 0 0 1 155 ${wallY - 75}`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              {!hasFixtures && (
                <>
              {/* Service bar / counter zone */}
              <rect
                x="530"
                y="56"
                width="210"
                height="90"
                rx="4"
                fill="#f1f5f9"
                stroke="#94a3b8"
                strokeWidth="1.5"
              />
              <text
                x="635"
                y="105"
                textAnchor="middle"
                fill="#475569"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
              >
                COUNTER / BAR
              </text>

                </>
              )}
              {/* Partition walls if partitioned */}
              {config.dimensions.layoutType === 'partitioned' && (
                <>
                  <line
                    x1="310"
                    y1="32"
                    x2="310"
                    y2="245"
                    stroke="#64748b"
                    strokeWidth="2.5"
                  />
                  <line
                    x1="500"
                    y1="245"
                    x2="500"
                    y2="468"
                    stroke="#64748b"
                    strokeWidth="2.5"
                  />
                </>
              )}

              {/* Shop fixtures from the layout layer (800×500 = 8× / 5× percent) */}
              {hasFixtures &&
                layout!.fixtures.map((f) => (
                  <g key={f.id}>
                    <rect
                      x={f.x * 8}
                      y={f.y * 5}
                      width={f.w * 8}
                      height={f.h * 5}
                      rx="3"
                      fill={/chiller|freezer|pastry/.test(f.type) ? '#ecfeff' : '#f8fafc'}
                      stroke="#94a3b8"
                      strokeWidth="1.5"
                    />
                    <text
                      x={f.x * 8 + (f.w * 8) / 2}
                      y={f.y * 5 + (f.h * 5) / 2 + 4}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {f.label.length > 18 ? `${f.label.slice(0, 16)}…` : f.label}
                    </text>
                  </g>
                ))}

              {!hasFixtures && (
                <>
              {/* Schematic table clusters */}
              {Array.from({ length: tableClusters }).map((_, idx) => {
                const col = idx % 3;
                const row = Math.floor(idx / 3);
                const cx = 135 + col * 155;
                const cy = 125 + row * 95;
                if (cy > 410) return null;
                return (
                  <g key={idx}>
                    <rect
                      x={cx - 34}
                      y={cy - 18}
                      width="68"
                      height="36"
                      rx="4"
                      fill="#f8fafc"
                      stroke="#cbd5e1"
                      strokeWidth="1.5"
                    />
                    <circle cx={cx - 42} cy={cy} r="6" fill="#e2e8f0" />
                    <circle cx={cx + 42} cy={cy} r="6" fill="#e2e8f0" />
                  </g>
                );
              })}

                </>
              )}
              {/* Scale legend */}
              <text
                x="50"
                y="54"
                fill="#64748b"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {config.dimensions.areaSqm} SQM · {config.dimensions.layoutType.toUpperCase()}
              </text>
            </svg>
          )}

          {/* SVG Topology Links & Radar Cones */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            {showMeshLinks &&
              macHub &&
              nodes
                .filter((n) => n.id !== macHub.id)
                .map((node) => (
                  <line
                    key={`link-${node.id}`}
                    x1={node.xPercent}
                    y1={node.yPercent}
                    x2={macHub.xPercent}
                    y2={macHub.yPercent}
                    stroke="#2563eb"
                    strokeWidth="0.35"
                    strokeOpacity="0.45"
                    strokeDasharray="1.2 1.2"
                  />
                ))}

            {showCoverage &&
              nodes
                .filter((n) => n.coverageRadiusM > 0)
                .map((node) => {
                  const rx = Math.min(
                    32,
                    Math.max(8, (node.coverageRadiusM / floorWidthM) * 100)
                  );
                  const ry = rx * 1.6; // Compensate for 16:10 aspect ratio
                  const style = ROLE_STYLES[node.role];
                  const isSelected = selectedNode?.id === node.id;
                  return (
                    <ellipse
                      key={`cov-${node.id}`}
                      cx={node.xPercent}
                      cy={node.yPercent}
                      rx={rx}
                      ry={ry}
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth={isSelected ? '0.45' : '0.25'}
                      strokeDasharray={isSelected ? undefined : '1 1'}
                    />
                  );
                })}
          </svg>

          {/* Draggable Node Markers */}
          {nodes.map((node) => {
            const isSelected = selectedNode?.id === node.id;
            const style = ROLE_STYLES[node.role];
            return (
              <button
                key={node.id}
                type="button"
                onPointerDown={(e) => handlePointerDown(e, node.id)}
                style={{
                  left: `${node.xPercent}%`,
                  top: `${node.yPercent}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium shadow-sm cursor-grab active:cursor-grabbing transition-shadow whitespace-nowrap ${
                  style.colorClass
                } ${isSelected ? 'ring-2 ring-offset-2 ring-blue-600 z-20' : 'z-10'}`}
              >
                <span className="font-mono">
                  {node.role === 'mac-mini-hub' ? (node.label.startsWith('DGX') ? 'GB10' : 'M4') : node.role === 'ip-camera' ? 'CAM' : node.role === 'vision-jetson' ? 'JTN' : 'C6'}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {node.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Legend Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
          {Object.entries(ROLE_STYLES).map(([role, meta]) => (
            <div key={role} className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: meta.stroke }}
              />
              <span>{meta.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right Node Inspector */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="border-b border-slate-100 pb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">Node Inspector</div>
            <h3 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
              {selectedNode ? selectedNode.label : 'Select a node'}
            </h3>
          </div>
          {selectedNode && selectedNode.role !== 'mac-mini-hub' && (
            <button
              type="button"
              onClick={handleRemoveSelected}
              className="p-2 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
              title="Remove node from layout"
              aria-label="Remove selected node"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {selectedNode ? (
          <div className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Node Label</span>
              <input
                type="text"
                value={selectedNode.label}
                onChange={(e) =>
                  onUpdateNodes(
                    nodes.map((n) =>
                      n.id === selectedNode.id ? { ...n, label: e.target.value } : n
                    )
                  )
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">
                Mounting / Concealment
              </span>
              <input
                type="text"
                value={selectedNode.enclosure}
                onChange={(e) =>
                  onUpdateNodes(
                    nodes.map((n) =>
                      n.id === selectedNode.id
                        ? { ...n, enclosure: e.target.value }
                        : n
                    )
                  )
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            {selectedNode.role !== 'mac-mini-hub' && (
              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Detection Radius
                  </span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {selectedNode.coverageRadiusM.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={8.0}
                  step={0.5}
                  value={selectedNode.coverageRadiusM}
                  onChange={(e) =>
                    onUpdateNodes(
                      nodes.map((n) =>
                        n.id === selectedNode.id
                          ? { ...n, coverageRadiusM: Number(e.target.value) }
                          : n
                      )
                    )
                  }
                  className="w-full accent-blue-600"
                />
              </label>
            )}

            <dl className="pt-4 border-t border-slate-100 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Hardware Stack</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {selectedNode.hardwareStack}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Transport</dt>
                <dd className="font-mono text-slate-900">{selectedNode.protocol}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Coordinates</dt>
                <dd className="font-mono text-slate-900 tabular-nums">
                  X {selectedNode.xPercent}% · Y {selectedNode.yPercent}%
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Est. Power Draw</dt>
                <dd className="font-mono text-slate-900 tabular-nums">
                  {selectedNode.powerDrawW.toFixed(1)} W
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            Click any node pin on the 2D floorplan to inspect or adjust its parameters.
          </p>
        )}
      </aside>
    </div>
  );
};
