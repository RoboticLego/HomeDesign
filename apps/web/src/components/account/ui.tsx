import React from 'react';
import { AlertCircle, CheckCircle2, CircleDashed, Info, Loader2, MinusCircle, XCircle } from 'lucide-react';
import type { Check } from '../../lib/api';

export const inputClass =
  'w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-100';

export const Page: React.FC<{ title: string; subtitle?: React.ReactNode; width?: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  width = 'max-w-md',
  children,
}) => (
  <div className={`${width} mx-auto px-4 sm:px-6 py-10 lg:py-14`}>
    <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
    {subtitle && <p className="mt-2 text-sm text-slate-600">{subtitle}</p>}
    <div className="mt-8">{children}</div>
  </div>
);

export const Card: React.FC<{ title?: string; children: React.ReactNode; className?: string }> = ({ title, children, className = '' }) => (
  <section className={`bg-white border border-slate-200 rounded-xl p-5 sm:p-6 ${className}`}>
    {title && <h2 className="font-display text-base font-semibold text-slate-900 mb-4">{title}</h2>}
    {children}
  </section>
);

export const Field: React.FC<{ label: string; hint?: React.ReactNode; error?: string; children: React.ReactNode; optional?: boolean }> = ({
  label,
  hint,
  error,
  children,
  optional,
}) => (
  <div>
    <label className="block">
      <span className="block text-sm font-medium text-slate-800 mb-1.5">
        {label}
        {optional && <span className="ml-1.5 text-xs font-normal text-slate-500">(optional)</span>}
      </span>
      {children}
    </label>
    {/* Outside the <label> so screen readers announce a short field name. */}
    {hint && !error && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    {error && <p role="alert" className="mt-1.5 text-xs text-red-600">{error}</p>}
  </div>
);

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: 'primary' | 'secondary' | 'danger' | 'link' }
> = ({ busy, variant = 'primary', className = '', children, disabled, ...rest }) => {
  const styles = {
    primary: 'bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300',
    secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
    danger: 'bg-white text-red-700 border border-red-200 hover:bg-red-50',
    link: 'text-blue-700 hover:text-blue-900 underline-offset-2 hover:underline !px-0 !py-0',
  }[variant];
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed ${styles} ${className}`}
    >
      {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
};

export const Alert: React.FC<{ tone?: 'error' | 'success' | 'info'; children: React.ReactNode }> = ({ tone = 'error', children }) => {
  const s = {
    error: ['bg-red-50 border-red-200 text-red-800', AlertCircle],
    success: ['bg-emerald-50 border-emerald-200 text-emerald-800', CheckCircle2],
    info: ['bg-blue-50 border-blue-200 text-blue-900', Info],
  } as const;
  const [cls, Icon] = s[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-2.5 items-start border rounded-lg px-3.5 py-3 text-sm ${cls}`}>
      <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
};

export const CodeInput: React.FC<{ value: string; onChange: (v: string) => void; allowText?: boolean; autoFocus?: boolean }> = ({
  value,
  onChange,
  allowText,
  autoFocus,
}) => (
  <input
    className={`${inputClass} font-mono text-lg tracking-[0.3em] text-center`}
    inputMode={allowText ? 'text' : 'numeric'}
    autoComplete="one-time-code"
    autoFocus={autoFocus}
    maxLength={allowText ? 20 : 6}
    placeholder={allowText ? '123456' : '••••••'}
    value={value}
    onChange={(e) => onChange(allowText ? e.target.value : e.target.value.replace(/\D/g, ''))}
  />
);

const CHECK_LABELS: Record<string, string> = {
  email: 'Email address',
  email_domain: 'Email domain',
  registry: 'Business registry',
  domain_dns: 'Website ownership',
};

const CHECK_STYLES: Record<Check['status'], [typeof CheckCircle2, string, string]> = {
  passed: [CheckCircle2, 'text-emerald-600', 'Passed'],
  warning: [AlertCircle, 'text-amber-600', 'Needs review'],
  failed: [XCircle, 'text-red-600', 'Not passed'],
  skipped: [MinusCircle, 'text-slate-400', 'Manual check'],
  error: [CircleDashed, 'text-slate-500', 'Try again'],
};

export const CheckList: React.FC<{ checks: Check[] }> = ({ checks }) => (
  <ul className="divide-y divide-slate-100">
    {checks.map((c) => {
      const [Icon, color, label] = CHECK_STYLES[c.status] ?? CHECK_STYLES.error;
      return (
        <li key={c.check_type} className="flex gap-3 py-3">
          <Icon className={`w-5 h-5 shrink-0 ${color}`} aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900">
              {CHECK_LABELS[c.check_type] ?? c.check_type}
              <span className={`ml-2 text-xs font-normal ${color}`}>{label}</span>
            </p>
            <p className="text-sm text-slate-600 break-words">{c.summary}</p>
          </div>
        </li>
      );
    })}
  </ul>
);

export function useAsync() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}
