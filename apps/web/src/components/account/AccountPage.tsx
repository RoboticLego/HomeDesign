import React, { useEffect, useState } from 'react';
import { Copy, Mail, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { api, type Check, type Me } from '../../lib/api';
import { VerifyEmail } from './SignupPage';
import { Alert, Button, Card, CheckList, CodeInput, Field, inputClass, Page, useAsync } from './ui';

export const AccountPage: React.FC<{ me: Me; onChanged: () => void; onLoggedOut: () => void; onBilling: () => void }> = ({
  me,
  onChanged,
  onLoggedOut,
  onBilling,
}) => {
  if (!me.emailVerified) return <VerifyEmail onVerified={onChanged} />;
  return (
    <Page title="Your account" width="max-w-3xl" subtitle={<>{me.displayName} · {me.email} · <span className="capitalize">{me.role}</span></>}>
      <div className="space-y-6">
        {me.role === 'designer' && <DesignerVerification onBilling={onBilling} onChanged={onChanged} />}
        <SecuritySettings me={me} onChanged={onChanged} />
        <Card title="Sign-in methods">
          <ul className="space-y-2 text-sm text-slate-700">
            <li>Password: {me.hasPassword ? 'set' : <>not set — use “Forgot your password?” on the login page to add one</>}</li>
            <li>Google: {me.googleLinked ? 'linked' : 'not linked — choose “Continue with Google” on the login page to link it'}</li>
          </ul>
        </Card>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-slate-600">Signed in on this device.</p>
            <Button variant="secondary" onClick={async () => { await api('/auth/logout', {}); onLoggedOut(); }}>
              Log out
            </Button>
          </div>
        </Card>
      </div>
    </Page>
  );
};

interface VerificationState {
  status: 'unverified' | 'pending_review' | 'approved' | 'rejected';
  registry: string;
  website: string | null;
  domainRecord: { type: string; value: string } | null;
  reviewNotes: string | null;
  checks: Check[];
}

const STATUS_TEXT: Record<VerificationState['status'], [string, 'info' | 'success' | 'error']> = {
  unverified: ['Run the automated checks to send your application for review.', 'info'],
  pending_review: ["Your application is with our review team. We'll email you when there's a decision — usually within 2 working days.", 'info'],
  approved: ['You are a verified designer. Choose a plan to start sending proposals.', 'success'],
  rejected: ["We couldn't verify your account.", 'error'],
};

const DesignerVerification: React.FC<{ onBilling: () => void; onChanged: () => void }> = ({ onBilling, onChanged }) => {
  const [state, setState] = useState<VerificationState | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAsync();

  useEffect(() => {
    api<VerificationState>('/signup/designer/verification').then(setState).catch(() => {});
  }, []);

  if (!state) return <Card title="Designer verification"><p className="text-sm text-slate-500">Loading…</p></Card>;
  const [text, tone] = STATUS_TEXT[state.status];
  const canRun = state.status === 'unverified' || state.status === 'pending_review';
  const dnsPassed = state.checks.some((c) => c.check_type === 'domain_dns' && c.status === 'passed');

  return (
    <Card title="Designer verification">
      <div className="space-y-5">
        <Alert tone={tone}>
          {text}
          {state.status === 'rejected' && state.reviewNotes && <p className="mt-1">Reason: {state.reviewNotes}</p>}
        </Alert>

        {state.domainRecord && !dnsPassed && canRun && (
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <p className="text-sm font-medium text-slate-900">Prove you own {state.website}</p>
            <p className="text-sm text-slate-600">
              In your domain's DNS settings, add a <strong>TXT</strong> record on the root domain (host <code className="font-mono">@</code>) with this value, then run the checks again:
            </p>
            <div className="flex gap-2">
              <code className="flex-1 min-w-0 font-mono text-xs bg-slate-50 border border-slate-200 rounded px-3 py-2.5 break-all">{state.domainRecord.value}</code>
              <Button
                variant="secondary"
                aria-label="Copy record value"
                onClick={() => { navigator.clipboard?.writeText(state.domainRecord!.value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
              >
                <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        {state.checks.length > 0 && <CheckList checks={state.checks} />}
        {error && <Alert>{error}</Alert>}

        <div className="flex flex-wrap gap-3">
          {canRun && (
            <Button
              busy={busy}
              variant={state.status === 'unverified' ? 'primary' : 'secondary'}
              onClick={() => run(async () => { setState(await api('/signup/designer/verification/run', {})); onChanged(); })}
            >
              <RefreshCw className="w-4 h-4" aria-hidden />
              {state.status === 'unverified' ? 'Run checks and submit' : 'Run checks again'}
            </Button>
          )}
          {state.status === 'approved' && <Button onClick={onBilling}>Choose a plan</Button>}
        </div>
      </div>
    </Card>
  );
};

const SecuritySettings: React.FC<{ me: Me; onChanged: () => void }> = ({ me, onChanged }) => {
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAsync();

  if (recovery) {
    return (
      <Card title="Save your recovery codes">
        <div className="space-y-4">
          <Alert tone="info">If you lose your phone, each of these codes lets you log in once. Store them somewhere safe — they won't be shown again.</Alert>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm bg-slate-50 border border-slate-200 rounded-lg p-4">
            {recovery.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(recovery.join('\n'))}><Copy className="w-4 h-4" /> Copy all</Button>
            <Button onClick={() => { setRecovery(null); onChanged(); }}>I've saved them</Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Two-step verification">
      <div className="space-y-5">
        <div className="flex gap-3 items-start">
          {me.totpEnabled ? <Smartphone className="w-5 h-5 text-emerald-600 shrink-0" /> : <Mail className="w-5 h-5 text-blue-600 shrink-0" />}
          <div className="text-sm">
            <p className="font-medium text-slate-900">{me.totpEnabled ? 'Authenticator app' : 'Email codes'}</p>
            <p className="text-slate-600">
              {me.totpEnabled
                ? `Each login asks for a code from your authenticator app. ${me.recoveryCodesLeft} recovery codes left.`
                : 'Each login asks for a code we email to you. An authenticator app is faster and safer if someone gets into your email.'}
            </p>
          </div>
        </div>

        {!me.totpEnabled && !setup && (
          <Button busy={busy} onClick={() => run(async () => { setSetup(await api('/auth/totp/setup', {})); setCode(''); })}>
            <ShieldCheck className="w-4 h-4" aria-hidden /> Set up authenticator app
          </Button>
        )}

        {setup && (
          <form
            className="rounded-lg border border-slate-200 p-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => { const r = await api('/auth/totp/enable', { code }); setSetup(null); setRecovery(r.recoveryCodes); });
            }}
          >
            <p className="text-sm text-slate-700">1. Scan this with Google Authenticator, 1Password, Authy or Microsoft Authenticator.</p>
            <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} className="border border-slate-200 rounded" />
            <p className="text-xs text-slate-500">
              Can't scan? Enter this key: <code className="font-mono break-all text-slate-800">{setup.secret}</code>
            </p>
            <Field label="2. Enter the 6-digit code it shows">
              <CodeInput value={code} onChange={setCode} />
            </Field>
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-3">
              <Button type="submit" busy={busy} disabled={code.length !== 6}>Turn on</Button>
              <Button type="button" variant="secondary" onClick={() => { setSetup(null); setError(null); }}>Cancel</Button>
            </div>
          </form>
        )}

        {me.totpEnabled && !disabling && (
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" onClick={() => { setDisabling(true); setCode(''); setPassword(''); }}>Switch back to email codes</Button>
          </div>
        )}

        {disabling && (
          <form
            className="rounded-lg border border-slate-200 p-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => { await api('/auth/totp/disable', { password, code }); setDisabling(false); onChanged(); });
            }}
          >
            {me.hasPassword && (
              <Field label="Password">
                <input className={inputClass} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            )}
            <Field label="Authenticator or recovery code">
              <CodeInput value={code} onChange={setCode} allowText />
            </Field>
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-3">
              <Button type="submit" variant="danger" busy={busy}>Turn off authenticator</Button>
              <Button type="button" variant="secondary" onClick={() => { setDisabling(false); setError(null); }}>Cancel</Button>
            </div>
          </form>
        )}
        {!setup && !disabling && error && <Alert>{error}</Alert>}
      </div>
    </Card>
  );
};
