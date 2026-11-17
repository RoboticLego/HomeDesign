import React, { useEffect, useState } from 'react';
import { Check, Copy, Cpu, KeyRound, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { Alert, Button, Field, inputClass, useAsync } from '../account/ui';

// The shop's AI hub (e.g. a Mac mini running the edge stack). The retailer adds
// a hub here and gets a one-time enrollment token for its edge/.env.

type HubState = 'awaiting_enrollment' | 'enrollment_expired' | 'online' | 'offline' | 'revoked';

interface Hub {
  id: string;
  name: string;
  hardware_model: string | null;
  hostname: string | null;
  agent_version: string | null;
  enrolled_at: string | null;
  enrollment_expires_at: string | null;
  last_seen_at: string | null;
  state: HubState;
  config_state: 'no_design' | 'not_downloaded' | 'current' | 'modified' | 'outdated';
  config_drift: { modified: string[]; missing: string[] } | null;
  config_version: string | null;
  config_downloaded_at: string | null;
  health: { brokerConnected: boolean; nodesExpected: number; nodesOnline: number } | null;
}

/** What the hub has of the shop's accepted design. */
function configLine(h: Hub): React.ReactNode {
  switch (h.config_state) {
    case 'no_design':
      return 'Its setup arrives here once you accept a design.';
    case 'not_downloaded':
    case 'outdated':
      return h.state === 'online'
        ? 'A new setup from your accepted design is downloading…'
        : 'A new setup from your accepted design is waiting for the hub to come online.';
    case 'modified': {
      const files = [...(h.config_drift?.modified ?? []), ...(h.config_drift?.missing ?? [])];
      return (
        <span className="text-amber-800">
          {files.length} file{files.length === 1 ? ' was' : 's were'} changed on the hub (e.g. in ESPHome): {files.slice(0, 3).map((f) => f.replace(/^esphome\//, '')).join(', ')}
          {files.length > 3 ? '…' : ''}. That's fine for calibration; the next accepted design replaces them and keeps a backup.
        </span>
      );
    }
    case 'current':
      return (
        <>
          Setup from your accepted design downloaded {ago(h.config_downloaded_at!)} (version <code>{h.config_version!.slice(0, 7)}</code>).
          {' '}The installer applies it with <code>docker compose up -d</code> on the hub.
        </>
      );
  }
}

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const timeOf = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

const STATE: Record<HubState, { label: string; className: string }> = {
  awaiting_enrollment: { label: 'Waiting for hub', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  enrollment_expired: { label: 'Token expired', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  online: { label: 'Online', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  offline: { label: 'Offline', className: 'bg-red-50 text-red-800 border-red-200' },
  revoked: { label: 'Removed', className: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export const ShopHubs: React.FC<{ shopId: string }> = ({ shopId }) => {
  const [hubs, setHubs] = useState<Hub[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [issued, setIssued] = useState<{ hubName: string; token: string } | null>(null);
  const { busy, error, run } = useAsync();

  const load = () => api<Hub[]>(`/shops/${shopId}/hubs`).then(setHubs).catch(() => setHubs([]));
  useEffect(() => {
    setIssued(null);
    load();
    const t = setInterval(load, 30_000); // pick up the hub coming online
    return () => clearInterval(t);
  }, [shopId]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await api<{ hub: Hub; enrollmentToken: string }>(`/shops/${shopId}/hubs`, { name: name.trim() });
      setIssued({ hubName: r.hub.name, token: r.enrollmentToken });
      setAdding(false);
      setName('');
      await load();
    });
  };

  const newToken = (hub: Hub) => {
    if (hub.enrolled_at && !confirm(`"${hub.name}" will be disconnected until it enrolls with the new token. Continue?`)) return;
    run(async () => {
      const r = await api<{ hub: Hub; enrollmentToken: string }>(`/shops/${shopId}/hubs/${hub.id}/enrollment-token`, {});
      setIssued({ hubName: r.hub.name, token: r.enrollmentToken });
      await load();
    });
  };

  const remove = (hub: Hub) => {
    if (!confirm(`Remove "${hub.name}"? It will stop reporting to the platform.`)) return;
    run(async () => {
      await api(`/shops/${shopId}/hubs/${hub.id}`, undefined, 'DELETE');
      if (issued?.hubName === hub.name) setIssued(null);
      await load();
    });
  };

  const visible = (hubs ?? []).filter((h) => h.state !== 'revoked');

  return (
    <section aria-labelledby="hubs-h" className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="hubs-h" className="font-display text-sm font-semibold text-slate-900">AI hub</h3>
          <p className="text-xs text-slate-500">The on-site computer that runs your smart devices. Sensor data stays in the shop; the hub only reports its status here.</p>
        </div>
        {!adding && (
          <Button variant="secondary" onClick={() => setAdding(true)}><Plus className="w-4 h-4" aria-hidden /> Add hub</Button>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {adding && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[12rem]">
            <Field label="Hub name" hint="So you can tell hubs apart, e.g. “Back office Mac mini”.">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
            </Field>
          </div>
          <Button type="submit" busy={busy}>Create enrollment token</Button>
          <Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
        </form>
      )}

      {issued && <IssuedToken {...issued} onDone={() => setIssued(null)} />}

      {hubs === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : visible.length === 0 ? (
        !adding && <p className="text-sm text-slate-500">No hub yet. Add one when your hub hardware is ready to install.</p>
      ) : (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {visible.map((h) => (
            <li key={h.id} className="px-4 py-3 flex flex-wrap items-center gap-3">
              <Cpu className="w-4 h-4 text-slate-400" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900 truncate">{h.name}</p>
                <p className="text-xs text-slate-500">
                  {h.enrolled_at
                    ? <>{[h.hardware_model, h.hostname, h.agent_version && `agent ${h.agent_version}`].filter(Boolean).join(' · ')}{h.last_seen_at && <> · last seen {ago(h.last_seen_at)}</>}</>
                    : h.state === 'awaiting_enrollment'
                      ? <>Token valid until {timeOf(h.enrollment_expires_at!)}</>
                      : <>Create a new token to connect this hub.</>}
                </p>
                {h.enrolled_at && <p className="text-xs text-slate-600 mt-0.5">{configLine(h)}</p>}
                {h.state === 'online' && h.health && h.health.nodesExpected > 0 && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    {h.health.brokerConnected
                      ? <>{h.health.nodesOnline} of {h.health.nodesExpected} nodes connected to this hub.</>
                      : <>The hub can't reach its MQTT broker, so node status is unknown.</>}
                  </p>
                )}
              </div>
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${STATE[h.state].className}`}>{STATE[h.state].label}</span>
              <Button variant="link" onClick={() => newToken(h)} disabled={busy}><KeyRound className="w-3.5 h-3.5" aria-hidden /> New token</Button>
              <button type="button" aria-label={`Remove ${h.name}`} onClick={() => remove(h)} disabled={busy} className="p-1.5 rounded-md text-red-700 hover:bg-red-50">
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/** The token is shown once: copy it and the setup steps now. */
const IssuedToken: React.FC<{ hubName: string; token: string; onDone: () => void }> = ({ hubName, token, onDone }) => {
  const [copied, setCopied] = useState(false);
  const snippet = `PLATFORM_URL=${window.location.origin}\nENROLLMENT_TOKEN=${token}`;
  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3 text-sm text-slate-800">
      <p>
        <strong>Enrollment token for “{hubName}”.</strong> Copy it now — it won't be shown again. It works once and expires in 24 hours.
      </p>
      <pre className="bg-white border border-blue-200 rounded-md p-3 text-xs overflow-x-auto select-all"><code>{snippet}</code></pre>
      <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700">
        <li>On the hub, add these two lines to <code>edge/.env</code>.</li>
        <li>Run <code>docker compose up -d</code> in the <code>edge</code> folder.</li>
        <li>The hub shows as <em>Online</em> here within a minute.</li>
      </ol>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={copy}>{copied ? <Check className="w-4 h-4" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />} {copied ? 'Copied' : 'Copy'}</Button>
        <Button variant="secondary" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
};
