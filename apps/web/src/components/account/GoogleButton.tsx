import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';

let providers: Promise<{ google: boolean }> | null = null;

/** Whether "Continue with Google" is configured on the server (asked once per page load). */
export function useGoogleEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    (providers ??= api<{ google: boolean }>('/auth/providers').catch(() => ({ google: false }))).then((p) => setEnabled(p.google));
  }, []);
  return enabled;
}

const GoogleMark = () => (
  <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
    <path fill="#FBBC05" d="M3.97 10.72A5.41 5.41 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
  </svg>
);

/** Full-page navigation to the server, which redirects to Google. */
export const GoogleButton: React.FC<{ role?: 'retailer' | 'designer'; label?: string }> = ({ role, label = 'Continue with Google' }) => (
  <a
    href={`/api/auth/google/start${role ? `?role=${role}` : ''}`}
    className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
  >
    <GoogleMark /> {label}
  </a>
);

export const OrDivider: React.FC = () => (
  <div className="flex items-center gap-3 text-xs text-slate-400" aria-hidden="true">
    <span className="flex-1 border-t border-slate-200" /> or <span className="flex-1 border-t border-slate-200" />
  </div>
);

export const GOOGLE_ERRORS: Record<string, string> = {
  'google-unavailable': 'Google sign-in is not available right now.',
  'google-cancelled': 'Google sign-in was cancelled.',
  'google-state': 'That Google sign-in link expired. Please try again.',
  'google-failed': "We couldn't verify your Google account. Make sure its email address is verified, then try again.",
  'account-suspended': 'This account has been suspended. Contact support.',
  'google-other-account': 'This email already belongs to an account linked to a different Google login. Sign in with your password instead.',
};
