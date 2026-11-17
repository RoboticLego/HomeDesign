import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Alert, useAsync } from '../account/ui';

// Installation checklist: every XIAO node in the accepted design, from planned
// to flashed (provisioned) to online. The hub reports status and firmware.

type DeviceStatus = 'planned' | 'provisioned' | 'online' | 'offline';

interface Device {
  id: string;
  node_id: string;
  role: string;
  label: string;
  hardware_stack: string;
  protocol: string;
  status: DeviceStatus;
  firmware_version: string | null;
  last_seen_at: string | null;
  marked_by_installer: boolean;
  hub_name: string | null;
}

interface DeviceList {
  devices: Device[];
  summary: { total: number; planned: number; provisioned: number; online: number; offline: number };
}

const STATUS: Record<DeviceStatus, { label: string; className: string }> = {
  planned: { label: 'To flash', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  provisioned: { label: 'Flashed', className: 'bg-blue-50 text-blue-800 border-blue-200' },
  online: { label: 'Online', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  offline: { label: 'Offline', className: 'bg-red-50 text-red-800 border-red-200' },
};

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const ShopInstallation: React.FC<{ shopId: string }> = ({ shopId }) => {
  const [data, setData] = useState<DeviceList | null>(null);
  const { error, run } = useAsync();
  const [pending, setPending] = useState<string | null>(null);

  const load = () => api<DeviceList>(`/shops/${shopId}/devices`).then(setData).catch(() => setData(null));
  useEffect(() => {
    setData(null);
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [shopId]);

  if (!data || data.devices.length === 0) return null;
  const { devices, summary } = data;
  const flashed = summary.total - summary.planned;

  const toggle = (d: Device) =>
    run(async () => {
      const flashed = d.status === 'planned';
      // Show the tick straight away; the reload below corrects it if the API refuses.
      setData((cur) => cur && {
        ...cur,
        devices: cur.devices.map((x) => (x.id === d.id ? { ...x, status: flashed ? 'provisioned' : 'planned', marked_by_installer: flashed } : x)),
      });
      setPending(d.id);
      try {
        await api(`/shops/${shopId}/devices/${d.id}`, { flashed }, 'PATCH');
      } finally {
        await load();
        setPending(null);
      }
    });

  return (
    <section aria-labelledby="install-h" className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="install-h" className="font-display text-sm font-semibold text-slate-900">Installation</h3>
          <p className="text-sm text-slate-700 tabular-nums">
            <strong>{summary.online}</strong> of {summary.total} nodes online · {flashed} flashed
          </p>
        </div>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex" role="img" aria-label={`${summary.online} online, ${flashed - summary.online} flashed but not online, ${summary.planned} still to flash`}>
          <div className="bg-emerald-500" style={{ width: `${(summary.online / summary.total) * 100}%` }} />
          <div className="bg-blue-300" style={{ width: `${((flashed - summary.online) / summary.total) * 100}%` }} />
        </div>
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer text-slate-700">How to install the nodes</summary>
          <ol className="list-decimal pl-5 mt-2 space-y-1">
            <li>On the hub, run <code>docker compose up -d</code> in the <code>edge</code> folder to apply the setup it downloaded.</li>
            <li>Open the ESPHome dashboard on the hub (port 6052). Connect each XIAO by USB the first time and choose <em>Install</em>.</li>
            <li>Tick <em>Flashed</em> here. The node turns <em>Online</em> once it joins the network and the hub hears from it.</li>
          </ol>
        </details>
      </div>
      {error && <div className="px-5 pt-3"><Alert>{error}</Alert></div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500 bg-slate-50">
            <tr>
              <th scope="col" className="px-5 py-2 font-medium">Node</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Firmware</th>
              <th scope="col" className="px-3 py-2 font-medium">Last seen</th>
              <th scope="col" className="px-5 py-2 font-medium text-right">Flashed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {devices.map((d) => {
              const locked = d.status !== 'planned' && (d.last_seen_at !== null || !d.marked_by_installer);
              return (
                <tr key={d.id}>
                  <td className="px-5 py-2.5">
                    <p className="font-medium text-slate-900">{d.label}</p>
                    <p className="text-xs text-slate-500">{d.hardware_stack} · <code>{d.node_id}</code></p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full border whitespace-nowrap ${STATUS[d.status].className}`}>{STATUS[d.status].label}</span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-700 tabular-nums">{d.firmware_version ?? '—'}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-700 whitespace-nowrap">{d.last_seen_at ? ago(d.last_seen_at) : '—'}</td>
                  <td className="px-5 py-2.5 text-right">
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-blue-600"
                      aria-label={`${d.label} flashed`}
                      title={locked ? 'The hub has heard from this node.' : undefined}
                      checked={d.status !== 'planned'}
                      disabled={locked || pending === d.id}
                      onChange={() => toggle(d)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
