import React, { useEffect, useState } from 'react';
import { GOOGLE_ERRORS, GoogleButton, OrDivider, useGoogleEnabled } from './GoogleButton';
import { KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { Alert, Button, Card, CodeInput, Field, inputClass, Page, useAsync } from './ui';

interface Challenge {
  challengeToken: string;
  method: 'totp' | 'email';
  emailHint: string;
}

export const LoginPage: React.FC<{
  onLoggedIn: () => void;
  onForgot: () => void;
  onSignup: () => void;
}> = ({ onLoggedIn, onForgot, onSignup }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, setError, run } = useAsync();
  const google = useGoogleEnabled();

  // Coming back from Google: either an error, or the authenticator step still to do.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('challenge');
    const err = params.get('error');
    if (token) setChallenge({ challengeToken: token, method: 'totp', emailHint: '' });
    if (err) setError(GOOGLE_ERRORS[err] ?? 'Sign-in failed. Please try again.');
    if (token || err) window.history.replaceState(null, '', '/login');
  }, []);

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const ch = await api<Challenge>('/auth/login', { email, password });
      setPassword('');
      setChallenge(ch);
      setCode('');
    });
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      try {
        await api('/auth/login/verify', { challengeToken: challenge!.challengeToken, code });
        onLoggedIn();
      } catch (err: any) {
        // Expired / too many attempts: back to the password step.
        if (/password again/.test(err.message)) setChallenge(null);
        throw err;
      }
    });
  };

  const resend = () =>
    run(async () => {
      await api('/auth/login/resend', { challengeToken: challenge!.challengeToken });
      setNotice('A new code is on its way.');
    });

  if (challenge) {
    const isTotp = challenge.method === 'totp';
    return (
      <Page title="Two-step verification" subtitle="Your password was correct. Now confirm it's really you.">
        <Card>
          <form onSubmit={submitCode} className="space-y-5">
            <div className="flex gap-3 items-start text-sm text-slate-700">
              {isTotp ? <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" /> : <Mail className="w-5 h-5 text-blue-600 shrink-0" />}
              <p>
                {isTotp
                  ? useRecovery
                    ? 'Enter one of the recovery codes you saved when you set up your authenticator app. Each code works once.'
                    : 'Open your authenticator app and enter the 6-digit code for ShopDesign.'
                  : <>We emailed a 6-digit code to <strong>{challenge.emailHint}</strong>. It expires in 10 minutes.</>}
              </p>
            </div>
            <Field label={useRecovery ? 'Recovery code' : 'Code'}>
              <CodeInput value={code} onChange={setCode} allowText={useRecovery} autoFocus />
            </Field>
            {error && <Alert>{error}</Alert>}
            {notice && !error && <Alert tone="success">{notice}</Alert>}
            <Button type="submit" busy={busy} disabled={code.length < 6} className="w-full">
              Verify and log in
            </Button>
            <div className="flex flex-wrap justify-between gap-3 text-sm">
              {isTotp ? (
                <Button type="button" variant="link" onClick={() => { setUseRecovery(!useRecovery); setCode(''); setError(null); }}>
                  {useRecovery ? 'Use authenticator code' : 'Lost your phone? Use a recovery code'}
                </Button>
              ) : (
                <Button type="button" variant="link" onClick={resend}>Send a new code</Button>
              )}
              <Button type="button" variant="link" onClick={() => { setChallenge(null); setError(null); }}>
                Start over
              </Button>
            </div>
          </form>
        </Card>
      </Page>
    );
  }

  return (
    <Page title="Log in" subtitle={<>New to ShopDesign? <Button variant="link" onClick={onSignup}>Create an account</Button></>}>
      <Card>
        <form onSubmit={submitPassword} className="space-y-5">
          <Field label="Email">
            <input className={inputClass} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={inputClass} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" busy={busy} className="w-full">
            <KeyRound className="w-4 h-4" aria-hidden /> Continue
          </Button>
          <div className="text-center">
            <Button type="button" variant="link" onClick={onForgot}>Forgot your password?</Button>
          </div>
        </form>
        {google && (
          <div className="mt-5 space-y-5">
            <OrDivider />
            <GoogleButton />
          </div>
        )}
      </Card>
    </Page>
  );
};

export const ForgotPasswordPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const { busy, error, run } = useAsync();
  return (
    <Page title="Reset your password" subtitle="Enter the email you signed up with and we'll send you a reset link.">
      <Card>
        {sent ? (
          <div className="space-y-5">
            <Alert tone="success">{sent} The link expires in 30 minutes.</Alert>
            <Button variant="secondary" onClick={onBack} className="w-full">Back to log in</Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => setSent((await api('/auth/password/forgot', { email })).message));
            }}
            className="space-y-5"
          >
            <Field label="Email">
              <input className={inputClass} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button type="submit" busy={busy} className="w-full">Send reset link</Button>
            <div className="text-center"><Button type="button" variant="link" onClick={onBack}>Back to log in</Button></div>
          </form>
        )}
      </Card>
    </Page>
  );
};

export const ResetPasswordPage: React.FC<{ token: string; onDone: () => void; onForgot: () => void }> = ({ token, onDone, onForgot }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAsync();
  return (
    <Page title="Choose a new password">
      <Card>
        {done ? (
          <div className="space-y-5">
            <Alert tone="success">Your password has been changed and you've been signed out on all devices. Log in with the new password — you'll still be asked for your second-step code.</Alert>
            <Button onClick={onDone} className="w-full">Log in</Button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (password !== confirm) return setError('The two passwords do not match.');
              run(async () => {
                await api('/auth/password/reset', { token, password });
                setDone(true);
              });
            }}
            className="space-y-5"
          >
            <Field label="New password" hint="At least 10 characters, with letters and numbers.">
              <input className={inputClass} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="Repeat new password">
              <input className={inputClass} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            {error && (
              <Alert>
                {error}
                {/expired/.test(error) && <> <Button type="button" variant="link" onClick={onForgot}>Request a new link</Button></>}
              </Alert>
            )}
            <Button type="submit" busy={busy} className="w-full">Save new password</Button>
          </form>
        )}
      </Card>
    </Page>
  );
};
