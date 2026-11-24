import React, { useRef, useState } from 'react';
import { ArrowRight, BellRing, Eye, FileSignature, Handshake, HardHat, Home, PencilRuler, ShieldCheck, UserCheck } from 'lucide-react';

// ---------------------------------------------------------------------------
// Landing-page use case: exit monitoring with Wi-Fi micro-cameras
// (docs/plan_02.md §5.5, not built yet, so the section says "Coming soon").
// One shop floor plan is drawn for every step; each step adds its own layer:
// the designer's zones and camera cones, the owner's sign-off, the deployer's
// installed devices, then the shop running with one shopper's story.
// ---------------------------------------------------------------------------

type Step = 0 | 1 | 2 | 3;

const STEPS: {
  who: string;
  title: string;
  icon: React.ElementType;
  summary: string;
  details: string[];
}[] = [
  {
    who: 'Designer',
    title: 'Draws the blueprint',
    icon: PencilRuler,
    summary: 'Marks the exit, checkout and high-risk aisles, and places Wi-Fi micro-cameras so their views cover them.',
    details: [
      'Zones: the exit (where alerts can fire), the checkout (paying clears a shopper) and high-risk aisles such as spirits and cosmetics.',
      'Each camera’s view is drawn as a cone, overlapping so a shopper can be followed from camera to camera.',
      'The planner sizes the camera Wi-Fi, the vision node and the hub, and prices the hardware.',
    ],
  },
  {
    who: 'Shop owner',
    title: 'Agrees the blueprint',
    icon: Handshake,
    summary: 'Reviews the layout, camera positions, alert rules and price, completes the DPIA and accepts the proposal.',
    details: [
      'Checks what each camera sees, and that alerts fire only at the exit.',
      'Signs off the privacy rules: no face recognition, a person reviews every alert, video stays in the shop.',
      'Completes a DPIA (data protection impact assessment) from the template and plans the signs at the entrance.',
    ],
  },
  {
    who: 'Deployer',
    title: 'Installs and tests it',
    icon: HardHat,
    summary: 'Mounts the cameras on their own Wi-Fi, sets up the vision node and hub, and walks through staged tests.',
    details: [
      'Cameras join a separate camera Wi-Fi, never the till or guest network.',
      'The vision node and hub go in the back office; the hub enrols itself and the checklist ticks each camera online.',
      'Staged walk-throughs (pocketing an item, putting one back, normal browsing) confirm the alerts before opening.',
    ],
  },
  {
    who: 'Shop staff',
    title: 'Get alerts, not accusations',
    icon: BellRing,
    summary: 'A shopper who conceals an item and heads out without paying triggers an alert with a short clip.',
    details: [
      '① A shopper enters. ② In the spirits aisle a hand goes to a pocket, and the vision node flags them by body pose only.',
      '③ They pass the checkout without stopping. ④ At the exit zone, staff get an alert with a 5–10 second clip.',
      '⑤ Staff offer help: “Can I help you find anything?” The alert is marked confirmed, false alarm or unclear.',
    ],
  },
];

const RULES: { icon: React.ElementType; text: string }[] = [
  { icon: Eye, text: 'No face recognition, body pose only' },
  { icon: UserCheck, text: 'A person reviews every alert' },
  { icon: Home, text: 'Video stays in the shop' },
  { icon: FileSignature, text: 'DPIA and signs before installing' },
];

export const ExitMonitoringUseCase: React.FC<{ onStartWizard: () => void }> = ({ onStartWizard }) => {
  const [step, setStep] = useState<Step>(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (s: number) => {
    const next = ((s + STEPS.length) % STEPS.length) as Step;
    setStep(next);
    tabs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); select(step + 1); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); select(step - 1); }
  };

  const current = STEPS[step];

  return (
    <section className="space-y-6" aria-labelledby="exit-use-case-h">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <h2 id="exit-use-case-h" className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            03. Use Case: Exit Monitoring
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            How a smart shop goes from design to a running system, step by step. Small Wi-Fi cameras watch the
            aisles and the exit, and staff get an alert when someone hides an item and leaves without paying.
          </p>
        </div>
        <span className="self-start sm:self-auto inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-full whitespace-nowrap bg-slate-100 text-slate-600 border-slate-200">
          Coming soon
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Steps */}
        <div role="tablist" aria-label="Exit monitoring, step by step" aria-orientation="vertical" className="lg:col-span-4 flex flex-col gap-3" onKeyDown={onKeyDown}>
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const active = i === step;
            return (
              <button
                key={s.who}
                ref={(el) => { tabs.current[i] = el; }}
                type="button"
                role="tab"
                id={`exit-tab-${i}`}
                aria-selected={active}
                aria-controls="exit-panel"
                tabIndex={active ? 0 : -1}
                onClick={() => setStep(i as Step)}
                className={`text-left rounded-xl border p-4 flex gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 hover:border-slate-300 text-slate-900'
                }`}
              >
                <span className={`inline-flex items-center justify-center w-9 h-9 rounded-lg shrink-0 ${active ? 'bg-white text-slate-900' : 'bg-slate-100 text-slate-700'}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="space-y-0.5 min-w-0">
                  <span className={`block text-xs font-medium ${active ? 'text-white/70' : 'text-slate-500'}`}>
                    Step {i + 1} · {s.who}
                  </span>
                  <span className="block font-display font-semibold">{s.title}</span>
                  <span className={`block text-sm leading-relaxed ${active ? 'text-white/80' : 'text-slate-600'}`}>{s.summary}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Illustration */}
        <div id="exit-panel" role="tabpanel" aria-labelledby={`exit-tab-${step}`} className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="bg-slate-50 border-b border-slate-200 p-3 sm:p-4 overflow-x-auto">
            <ShopPlan step={step} />
          </div>
          <div className="p-5 space-y-4 flex-1 flex flex-col">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              {current.who}: {current.title.toLowerCase()}
            </h3>
            <ul className="space-y-2 text-sm text-slate-600 leading-relaxed list-disc pl-5 flex-1">
              {current.details.map((d) => <li key={d}>{d}</li>)}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-xs text-slate-500 tabular-nums">Step {step + 1} of {STEPS.length}</span>
              {step < STEPS.length - 1 ? (
                <button type="button" onClick={() => setStep((step + 1) as Step)} className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700">
                  Next: {STEPS[step + 1].who.toLowerCase()} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button type="button" onClick={onStartWizard} className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg">
                  Plan a space <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Rules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {RULES.map(({ icon: Icon, text }) => (
          <div key={text} className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-lg px-4 py-3 text-sm text-slate-700">
            <Icon className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            {text}
          </div>
        ))}
      </div>
      <p className="flex gap-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
        The design, accept and install steps already work for sensor-based shops. Exit monitoring adds the cameras and on-site vision software, which are still being built.
      </p>
    </section>
  );
};

// ---------------------------------------------------------------------------
// The floor plan (SVG). Colours follow the page: slate base, red exit,
// emerald checkout, amber high-risk aisles, sky camera views.
// ---------------------------------------------------------------------------

const C = {
  wall: '#64748b', floor: '#ffffff', shelf: '#cbd5e1', text: '#334155', muted: '#64748b',
  exit: '#dc2626', checkout: '#059669', risk: '#d97706', cam: '#0284c7', story: '#dc2626', calm: '#94a3b8', boundary: '#7c3aed',
};

/** A camera's view: a wedge from (cx,cy) towards (tx,ty). */
const cone = (cx: number, cy: number, tx: number, ty: number, spreadDeg: number, r: number) => {
  const a = Math.atan2(ty - cy, tx - cx);
  const h = (spreadDeg * Math.PI) / 360;
  const p = (ang: number) => `${(cx + r * Math.cos(ang)).toFixed(1)} ${(cy + r * Math.sin(ang)).toFixed(1)}`;
  return `M${cx} ${cy} L${p(a - h)} A${r} ${r} 0 0 1 ${p(a + h)} Z`;
};

const CAMERAS = [
  { x: 28, y: 362, tx: 180, ty: 340, spread: 40, r: 165, label: 'Exit' },
  { x: 332, y: 362, tx: 190, ty: 335, spread: 40, r: 155, label: 'Exit' },
  { x: 166, y: 24, tx: 166, ty: 150, spread: 26, r: 195, label: 'Spirits' },
  { x: 236, y: 24, tx: 236, ty: 150, spread: 26, r: 195, label: 'Cosmetics' },
  { x: 452, y: 236, tx: 380, ty: 290, spread: 50, r: 110, label: 'Checkout' },
];

const Person: React.FC<{ x: number; y: number; color: string; pocket?: boolean }> = ({ x, y, color, pocket }) => (
  <g stroke={color} strokeWidth={2} strokeLinecap="round" fill="none">
    <circle cx={x} cy={y - 13} r={4.5} fill={color} stroke="none" />
    <path d={`M${x} ${y - 8} V${y + 3} M${x} ${y + 3} L${x - 4} ${y + 11} M${x} ${y + 3} L${x + 4} ${y + 11}`} />
    {pocket
      ? <path d={`M${x} ${y - 5} L${x - 6} ${y} M${x} ${y - 5} L${x + 5} ${y - 1} L${x + 3} ${y + 3}`} />
      : <path d={`M${x} ${y - 5} L${x - 6} ${y} M${x} ${y - 5} L${x + 6} ${y}`} />}
  </g>
);

const Marker: React.FC<{ x: number; y: number; n: number; color?: string }> = ({ x, y, n, color = C.story }) => (
  <g>
    <circle cx={x} cy={y} r={9} fill={color} stroke="#fff" strokeWidth={2} />
    <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff">{n}</text>
  </g>
);

const Tick: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g>
    <circle cx={x} cy={y} r={6} fill={C.checkout} />
    <path d={`M${x - 3} ${y} l2 2.2 l4 -4.4`} stroke="#fff" strokeWidth={1.6} fill="none" strokeLinecap="round" />
  </g>
);

const DESCRIPTIONS = [
  'Floor plan of a small shop drawn by the designer: a red exit zone at the entrance, a green checkout zone, two amber high-risk aisles (spirits and cosmetics), and five planned Wi-Fi micro-cameras whose views cover them.',
  'The same plan with the shop owner’s sign-off: a checklist of layout, camera positions, alert rule, privacy rules, DPIA, signs and price, all ticked and accepted. Signs are marked at the entrance.',
  'The installed shop: five cameras online on their own Wi-Fi access point, a Jetson vision node and the hub in the back office, all inside a boundary labelled video stays in the shop. A side diagram shows video flowing from cameras to the vision node to the hub, and alerts to a staff phone.',
  'The shop running: a shopper enters, pockets an item in the spirits aisle, walks past the checkout and reaches the exit zone. Staff get a phone alert with a clip and walk over offering help. A second shopper pockets their own phone, pays at the checkout and causes no alert.',
];

const ShopPlan: React.FC<{ step: Step }> = ({ step }) => {
  const installed = step >= 2;
  return (
    <svg viewBox="0 0 660 400" className="w-full min-w-[560px] h-auto" role="img" aria-labelledby="exit-plan-title exit-plan-desc" fontFamily="inherit">
      <title id="exit-plan-title">{`Step ${step + 1}: ${STEPS[step].who} – ${STEPS[step].title}`}</title>
      <desc id="exit-plan-desc">{DESCRIPTIONS[step]}</desc>
      <defs>
        <marker id="exit-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={C.story} />
        </marker>
        <marker id="exit-arrow-calm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={C.calm} />
        </marker>
        <marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0 L10 5 L0 10 z" fill={C.muted} />
        </marker>
      </defs>

      {/* Floor, walls with the door gap, back office */}
      <rect x={20} y={20} width={440} height={350} fill={C.floor} />
      <rect x={360} y={20} width={100} height={80} fill="#f1f5f9" />
      <path d="M130 370 H20 V20 H460 V370 H230" fill="none" stroke={C.wall} strokeWidth={3} />
      <path d="M360 20 V100 H460" fill="none" stroke={C.wall} strokeWidth={2} />
      <text x={410} y={36} textAnchor="middle" fontSize={10} fill={C.muted}>Back office</text>
      <text x={180} y={390} textAnchor="middle" fontSize={11} fill={C.text}>Entrance / exit</text>

      {/* Zones */}
      <rect x={144} y={70} width={44} height={160} fill={C.risk} fillOpacity={0.14} stroke={C.risk} strokeDasharray="4 3" />
      <rect x={214} y={70} width={44} height={160} fill={C.risk} fillOpacity={0.14} stroke={C.risk} strokeDasharray="4 3" />
      <text x={166} y={63} textAnchor="middle" fontSize={10} fill={C.risk} fontWeight={600}>Spirits</text>
      <text x={236} y={63} textAnchor="middle" fontSize={10} fill={C.risk} fontWeight={600}>Cosmetics</text>
      <rect x={320} y={250} width={120} height={70} fill={C.checkout} fillOpacity={0.12} stroke={C.checkout} strokeDasharray="4 3" />
      <rect x={335} y={284} width={90} height={14} rx={2} fill="#94a3b8" />
      <text x={380} y={268} textAnchor="middle" fontSize={11} fill={C.checkout} fontWeight={600}>Checkout</text>
      <rect x={120} y={306} width={120} height={64} fill={C.exit} fillOpacity={0.12} stroke={C.exit} strokeDasharray="4 3" />
      <text x={234} y={321} textAnchor="end" fontSize={11} fill={C.exit} fontWeight={600}>Exit zone</text>

      {/* Shelves */}
      {[50, 120, 190, 260].map((x) => <rect key={x} x={x} y={70} width={22} height={160} rx={2} fill={C.shelf} />)}

      {/* Camera views and cameras */}
      {CAMERAS.map((c, i) => (
        <path key={`cone-${i}`} d={cone(c.x, c.y, c.tx, c.ty, c.spread, c.r)} fill={C.cam} fillOpacity={step === 3 ? 0.06 : 0.11} />
      ))}
      {CAMERAS.map((c, i) => (
        <g key={`cam-${i}`}>
          <circle cx={c.x} cy={c.y} r={6} fill={installed ? C.cam : '#fff'} stroke={C.cam} strokeWidth={2} strokeDasharray={installed ? undefined : '2 2'} />
          {step === 2 && <Tick x={c.x + 9} y={c.y - 9} />}
        </g>
      ))}

      {/* Camera Wi-Fi access point, vision node and hub */}
      <g opacity={installed ? 1 : 0.55}>
        <g transform="translate(320 46)">
          <circle r={7} fill="#fff" stroke={C.boundary} strokeWidth={2} strokeDasharray={installed ? undefined : '2 2'} />
          <path d="M-9 -9 a13 13 0 0 1 18 0 M-5 -5 a7 7 0 0 1 10 0" fill="none" stroke={C.boundary} strokeWidth={1.5} />
          <text y={22} textAnchor="middle" fontSize={9} fill={C.muted}>Camera Wi-Fi</text>
        </g>
        <rect x={368} y={50} width={38} height={24} rx={3} fill={installed ? '#0f172a' : '#fff'} stroke="#0f172a" strokeDasharray={installed ? undefined : '3 2'} />
        <text x={387} y={66} textAnchor="middle" fontSize={8.5} fill={installed ? '#fff' : '#0f172a'}>Jetson</text>
        <rect x={414} y={50} width={38} height={24} rx={3} fill={installed ? '#0f172a' : '#fff'} stroke="#0f172a" strokeDasharray={installed ? undefined : '3 2'} />
        <text x={433} y={66} textAnchor="middle" fontSize={8.5} fill={installed ? '#fff' : '#0f172a'}>AI hub</text>
        {step === 2 && <><Tick x={404} y={50} /><Tick x={450} y={50} /></>}
      </g>

      {/* Step 2+: signs at the entrance */}
      {step >= 1 && [108, 252].map((x) => (
        <g key={x}>
          <rect x={x - 9} y={352} width={18} height={12} rx={2} fill="#fef3c7" stroke={C.risk} />
          <circle cx={x} cy={358} r={2.5} fill={C.risk} />
        </g>
      ))}

      {/* Step 3: video stays in the shop */}
      {step === 2 && (
        <>
          <rect x={10} y={10} width={460} height={368} rx={10} fill="none" stroke={C.boundary} strokeWidth={1.5} strokeDasharray="6 4" />
          <rect x={22} y={1} width={160} height={16} rx={8} fill="#f5f3ff" stroke={C.boundary} />
          <text x={102} y={12.5} textAnchor="middle" fontSize={10} fill={C.boundary} fontWeight={600}>Video stays in the shop</text>
        </>
      )}

      {/* Step 4: the story */}
      {step === 3 && (
        <>
          {/* Second shopper: pockets own phone, pays, no alert */}
          <polyline points="138,362 96,300 96,150 96,262 352,262 372,306" fill="none" stroke={C.calm} strokeWidth={1.8} strokeDasharray="3 3" markerEnd="url(#exit-arrow-calm)" />
          <Person x={96} y={152} color={C.calm} pocket />
          <rect x={60} y={238} width={74} height={16} rx={8} fill="#fff" stroke={C.calm} />
          <text x={97} y={249.5} textAnchor="middle" fontSize={9} fill={C.muted}>own phone · pays</text>
          <Tick x={392} y={306} />

          {/* Flagged shopper */}
          <polyline points="176,364 176,170 176,256 286,276 292,300 210,346" fill="none" stroke={C.story} strokeWidth={2} strokeDasharray="5 3" markerEnd="url(#exit-arrow)" />
          <Person x={176} y={165} color={C.story} pocket />
          <Person x={206} y={352} color={C.story} />
          <Marker x={158} y={352} n={1} />
          <Marker x={196} y={142} n={2} />
          <Marker x={302} y={290} n={3} />
          <Marker x={226} y={340} n={4} />

          {/* Staff offering help */}
          <Person x={290} y={352} color="#0f172a" />
          <Marker x={272} y={338} n={5} color="#0f172a" />
          <rect x={340} y={328} width={114} height={34} rx={8} fill="#fff" stroke="#0f172a" />
          <text x={397} y={342} textAnchor="middle" fontSize={9.5} fill="#0f172a">“Can I help you</text>
          <text x={397} y={355} textAnchor="middle" fontSize={9.5} fill="#0f172a">find anything?”</text>
        </>
      )}

      {/* Side panel */}
      <g transform="translate(486 20)">
        {step === 0 && <DesignerPanel />}
        {step === 1 && <OwnerPanel />}
        {step === 2 && <FlowPanel />}
        {step === 3 && <PhonePanel />}
      </g>
    </svg>
  );
};

const PanelTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <text x={0} y={12} fontSize={12} fontWeight={700} fill="#0f172a">{children}</text>
);

const DesignerPanel: React.FC = () => {
  const legend: [string, string, string][] = [
    [C.exit, 'Exit zone', 'alerts can fire here'],
    [C.checkout, 'Checkout', 'paying clears a shopper'],
    [C.risk, 'High-risk aisle', 'watched closely'],
    [C.cam, 'Camera view', 'planned micro-camera'],
  ];
  const parts = ['5 Wi-Fi micro-cameras', '1 camera Wi-Fi access point', '1 Jetson vision node', '1 AI hub', 'Price and payback estimate'];
  return (
    <g>
      <PanelTitle>Designer’s blueprint</PanelTitle>
      {legend.map(([color, name, note], i) => (
        <g key={name} transform={`translate(0 ${34 + i * 34})`}>
          <rect width={14} height={14} rx={3} fill={color} fillOpacity={0.2} stroke={color} />
          <text x={22} y={10} fontSize={11} fill={C.text} fontWeight={600}>{name}</text>
          <text x={22} y={23} fontSize={9.5} fill={C.muted}>{note}</text>
        </g>
      ))}
      <text x={0} y={192} fontSize={11} fontWeight={700} fill="#0f172a">The planner sizes</text>
      {parts.map((p, i) => (
        <text key={p} x={0} y={212 + i * 18} fontSize={10} fill={C.text}>· {p}</text>
      ))}
    </g>
  );
};

const OwnerPanel: React.FC = () => {
  const items = ['Layout and zones', 'Camera positions', 'Alerts only at the exit', 'No face recognition', 'DPIA completed', 'Signs at the entrance', 'Price and payback'];
  return (
    <g>
      <rect x={-2} y={0} width={160} height={330} rx={8} fill="#fff" stroke="#cbd5e1" />
      <text x={12} y={24} fontSize={12} fontWeight={700} fill="#0f172a">Proposal review</text>
      {items.map((t, i) => (
        <g key={t}>
          <Tick x={20} y={50 + i * 28} />
          <text x={32} y={54 + i * 28} fontSize={10.5} fill={C.text}>{t}</text>
        </g>
      ))}
      <line x1={12} y1={262} x2={146} y2={262} stroke="#cbd5e1" />
      <text x={12} y={280} fontSize={9.5} fill={C.muted}>Shop owner</text>
      <g transform="translate(80 302) rotate(-6)">
        <rect x={-58} y={-14} width={116} height={26} rx={4} fill="none" stroke={C.checkout} strokeWidth={2} />
        <text y={4} textAnchor="middle" fontSize={12} fontWeight={800} fill={C.checkout} letterSpacing={1.5}>ACCEPTED</text>
      </g>
    </g>
  );
};

const FlowPanel: React.FC = () => {
  const nodes: [string, string][] = [
    ['Micro-cameras', 'stream over camera Wi-Fi'],
    ['Jetson vision node', 'people · body pose · concealment'],
    ['AI hub', 'exit-zone rule · clips kept 30 days'],
    ['Staff phone', 'alert with a short clip'],
  ];
  return (
    <g>
      <PanelTitle>How data flows</PanelTitle>
      {nodes.map(([name, note], i) => (
        <g key={name} transform={`translate(0 ${30 + i * 72})`}>
          <rect width={160} height={44} rx={6} fill={i === 3 ? '#fff' : '#f5f3ff'} stroke={i === 3 ? C.exit : C.boundary} />
          <text x={10} y={18} fontSize={11} fontWeight={700} fill="#0f172a">{name}</text>
          <text x={10} y={33} fontSize={9} fill={C.muted}>{note}</text>
          {i < nodes.length - 1 && <line x1={80} y1={46} x2={80} y2={70} stroke={C.muted} strokeWidth={1.5} markerEnd="url(#flow-arrow)" />}
        </g>
      ))}
      <text x={0} y={340} fontSize={9.5} fill={C.boundary}>Purple: inside the shop only</text>
      <text x={0} y={354} fontSize={9.5} fill={C.muted}>Platform gets counts, never video</text>
    </g>
  );
};

const PhonePanel: React.FC = () => (
  <g transform="translate(14 0)">
    <rect width={136} height={300} rx={16} fill="#0f172a" />
    <rect x={8} y={18} width={120} height={268} rx={8} fill="#fff" />
    <rect x={52} y={7} width={32} height={4} rx={2} fill="#334155" />
    <rect x={8} y={18} width={120} height={26} rx={8} fill={C.exit} />
    <rect x={8} y={34} width={120} height={10} fill={C.exit} />
    <text x={68} y={35} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="#fff">Alert · Exit zone</text>
    <text x={16} y={62} fontSize={9} fill={C.muted}>14:32 · 1 shopper</text>
    <rect x={16} y={70} width={104} height={62} rx={4} fill="#1e293b" />
    <path d="M62 89 L78 101 L62 113 Z" fill="#fff" />
    <text x={68} y={127} textAnchor="middle" fontSize={8} fill="#cbd5e1">8 s clip</text>
    <text x={16} y={150} fontSize={9} fill={C.text}>Item concealed in the</text>
    <text x={16} y={162} fontSize={9} fill={C.text}>spirits aisle; checkout</text>
    <text x={16} y={174} fontSize={9} fill={C.text}>not visited.</text>
    <text x={16} y={194} fontSize={9} fontWeight={700} fill="#0f172a">Offer help, don’t accuse</text>
    {['Confirmed', 'False alarm', 'Unclear'].map((t, i) => (
      <g key={t} transform={`translate(16 ${206 + i * 24})`}>
        <rect width={104} height={18} rx={9} fill="#f1f5f9" stroke="#cbd5e1" />
        <text x={52} y={12.5} textAnchor="middle" fontSize={9} fill={C.text}>{t}</text>
      </g>
    ))}
  </g>
);
