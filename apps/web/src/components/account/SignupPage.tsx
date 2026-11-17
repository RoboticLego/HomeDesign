import React, { useState } from 'react';
import { ArrowLeft, Palette, Plus, Store, X } from 'lucide-react';
import { api, ApiError, COUNTRIES, registryFor } from '../../lib/api';
import { Alert, Button, Card, CodeInput, Field, inputClass, Page, useAsync } from './ui';
import { GoogleButton, useGoogleEnabled } from './GoogleButton';

type Role = 'retailer' | 'designer';

const SPECIALTIES = ['Cafés & restaurants', 'Fashion retail', 'Grocery & convenience', 'Beauty & wellness', 'Co-working', 'Pop-ups & events', 'Lighting', 'Smart devices / IoT'];
const BUSINESS_TYPES = ['Café', 'Restaurant', 'Bakery', 'Fashion boutique', 'Grocery / convenience', 'Beauty salon', 'Bookshop', 'Co-working space', 'Other retail'];

export const SignupPage: React.FC<{ onLogin: () => void; onDone: (role: Role) => void; onAccountCreated: () => void }> = ({
  onLogin,
  onDone,
  onAccountCreated,
}) => {
  const [role, setRole] = useState<Role | null>(null);
  const [stage, setStage] = useState<'form' | 'verify'>('form');
  const google = useGoogleEnabled();
  const [noAccount] = useState(() => new URLSearchParams(window.location.search).get('google') === 'no-account');

  if (!role) {
    return (
      <Page title="Join ShopDesign" width="max-w-3xl" subtitle={<>Already have an account? <Button variant="link" onClick={onLogin}>Log in</Button></>}>
        {noAccount && (
          <div className="mb-6">
            <Alert tone="info">There's no ShopDesign account for that Google login yet. Choose what kind of account you need below.</Alert>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          {([
            ['retailer', Store, 'I run a shop', 'Post a brief about your space and products, compare proposals from verified designers, and pay securely when you accept one.'],
            ['designer', Palette, "I'm a designer", 'Get verified, subscribe, and send layout, merchandising and smart-device proposals to real retailers.'],
          ] as const).map(([key, Icon, title, text]) => (
            <div key={key} className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setRole(key)}
                className="flex-1 text-left bg-white border border-slate-200 rounded-xl p-6 hover:border-blue-600 hover:shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Icon className="w-6 h-6 text-blue-600" aria-hidden />
                <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">{title}</h2>
                <p className="mt-2 text-sm text-slate-600">{text}</p>
              </button>
              {google && <GoogleButton role={key} label={key === 'retailer' ? 'Shop account with Google' : 'Designer account with Google'} />}
            </div>
          ))}
        </div>
      </Page>
    );
  }

  if (stage === 'verify') return <VerifyEmail onVerified={() => onDone(role)} />;

  return (
    <Page
      title={role === 'designer' ? 'Designer application' : 'Create your shop account'}
      width="max-w-2xl"
      subtitle={
        role === 'designer'
          ? 'We verify every designer before they can see retailer briefs. Real details here make approval faster.'
          : 'Tell us about your business so designers can tailor their proposals.'
      }
    >
      <Button variant="link" onClick={() => setRole(null)} className="mb-6">
        <ArrowLeft className="w-4 h-4" aria-hidden /> Change account type
      </Button>
      <SignupForm role={role} onCreated={() => { onAccountCreated(); setStage('verify'); }} />
    </Page>
  );
};

const SignupForm: React.FC<{ role: Role; onCreated: () => void; complete?: boolean }> = ({ role, onCreated, complete = false }) => {
  const [f, setF] = useState({
    displayName: '', email: '', password: '', phone: '',
    businessName: '', businessType: BUSINESS_TYPES[0], website: '', city: '', country: 'GB',
    legalName: '', studioName: '', yearsExperience: '', registrationNumber: '', professionalBody: '', membershipNumber: '',
  });
  const [portfolio, setPortfolio] = useState<string[]>(['']);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const { busy, error, run } = useAsync();

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const err = (k: string) => fieldErrors[k]?.[0];
  const registry = registryFor(f.country);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    const common = { email: f.email, password: f.password, displayName: f.displayName, phone: f.phone, acceptTerms };
    const body =
      role === 'retailer'
        ? { ...common, businessName: f.businessName, businessType: f.businessType, website: f.website, city: f.city, country: f.country }
        : {
            ...common,
            displayName: f.legalName,
            legalName: f.legalName,
            studioName: f.studioName,
            city: f.city,
            country: f.country,
            website: f.website,
            portfolioUrls: portfolio.map((p) => p.trim()).filter(Boolean),
            yearsExperience: Number(f.yearsExperience || 0),
            specialties,
            registrationNumber: f.registrationNumber,
            professionalBody: f.professionalBody,
            membershipNumber: f.membershipNumber,
          };
    run(async () => {
      try {
        // Accounts made with Google already have a login; only the profile is sent.
        await api(complete ? `/signup/${role}/profile` : `/signup/${role}`, body);
        onCreated();
      } catch (e) {
        if (e instanceof ApiError) setFieldErrors(e.fieldErrors);
        throw e;
      }
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      {!(complete && role === 'retailer') && (
      <Card title={complete ? 'About you' : 'Your account'}>
        <div className="grid sm:grid-cols-2 gap-4">
          {role === 'retailer' ? (
            <Field label="Your name" error={err('displayName')}>
              <input className={inputClass} autoComplete="name" required value={f.displayName} onChange={set('displayName')} />
            </Field>
          ) : (
            <Field label="Full legal name" hint="As shown on your ID or company records." error={err('legalName')}>
              <input className={inputClass} autoComplete="name" required value={f.legalName} onChange={set('legalName')} />
            </Field>
          )}
          {!complete && (<>
          <Field label="Phone" optional error={err('phone')}>
            <input className={inputClass} type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+44 20 7946 0000" />
          </Field>
          <Field label="Email" hint={role === 'designer' ? 'A studio email on your own domain counts in your favour.' : undefined} error={err('email')}>
            <input className={inputClass} type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
          </Field>
          <Field label="Password" hint="At least 10 characters, with letters and numbers." error={err('password')}>
            <input className={inputClass} type="password" autoComplete="new-password" required value={f.password} onChange={set('password')} />
          </Field>
          </>)}
        </div>
      </Card>
      )}

      <Card title={role === 'retailer' ? 'Your business' : 'Your studio'}>
        <div className="grid sm:grid-cols-2 gap-4">
          {role === 'retailer' ? (
            <>
              <Field label="Business name" error={err('businessName')}>
                <input className={inputClass} autoComplete="organization" required value={f.businessName} onChange={set('businessName')} />
              </Field>
              <Field label="Type of business" error={err('businessType')}>
                <select className={inputClass} value={f.businessType} onChange={set('businessType')}>
                  {BUSINESS_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </Field>
            </>
          ) : (
            <>
              <Field label="Studio or company name" optional hint="Leave blank if you work under your own name." error={err('studioName')}>
                <input className={inputClass} autoComplete="organization" value={f.studioName} onChange={set('studioName')} />
              </Field>
              <Field label="Years of experience" error={err('yearsExperience')}>
                <input className={inputClass} type="number" min={0} max={60} required value={f.yearsExperience} onChange={set('yearsExperience')} />
              </Field>
            </>
          )}
          <Field label="Country" error={err('country')}>
            <select className={inputClass} value={f.country} onChange={set('country')} autoComplete="country">
              {COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </Field>
          <Field label="City" error={err('city')}>
            <input className={inputClass} autoComplete="address-level2" required value={f.city} onChange={set('city')} />
          </Field>
          <div className="sm:col-span-2">
            <Field
              label="Website"
              optional
              hint={role === 'designer' ? "If you add it, you'll be able to prove you own it with a DNS record." : undefined}
              error={err('website')}
            >
              <input className={inputClass} type="url" inputMode="url" placeholder="studio-example.com" value={f.website} onChange={set('website')} />
            </Field>
          </div>
        </div>
      </Card>

      {role === 'designer' && (
        <>
          <Card title="Verification details">
            <div className="space-y-4">
              {registry !== 'none' ? (
                <Field
                  label={registry === 'uk_companies_house' ? 'Companies House number' : 'EU VAT number'}
                  hint={
                    registry === 'uk_companies_house'
                      ? 'We look this up on the UK Companies House register and check the company is active and matches your name.'
                      : 'We check this against the EU VIES VAT register.'
                  }
                  error={err('registrationNumber')}
                >
                  <input className={inputClass} required value={f.registrationNumber} onChange={set('registrationNumber')} placeholder={registry === 'uk_companies_house' ? '01234567' : `${f.country}123456789`} />
                </Field>
              ) : (
                <>
                  <Alert tone="info">There's no public registry we can check automatically for this country. A reviewer will contact you for a business registration document.</Alert>
                  <Field label="Business registration number" optional error={err('registrationNumber')}>
                    <input className={inputClass} value={f.registrationNumber} onChange={set('registrationNumber')} />
                  </Field>
                </>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Professional body" optional hint="e.g. BIID, RIBA, IIDA, CSD" error={err('professionalBody')}>
                  <input className={inputClass} value={f.professionalBody} onChange={set('professionalBody')} />
                </Field>
                <Field label="Membership number" optional error={err('membershipNumber')}>
                  <input className={inputClass} value={f.membershipNumber} onChange={set('membershipNumber')} />
                </Field>
              </div>
            </div>
          </Card>

          <Card title="Portfolio">
            <p className="text-sm text-slate-600 mb-4">Links to completed shop or hospitality projects (Behance, your site, press). A reviewer looks at these.</p>
            <div className="space-y-3">
              {portfolio.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    className={inputClass}
                    type="url"
                    inputMode="url"
                    aria-label={`Portfolio link ${i + 1}`}
                    placeholder="behance.net/yourname"
                    value={p}
                    onChange={(e) => setPortfolio(portfolio.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                  {portfolio.length > 1 && (
                    <Button type="button" variant="secondary" aria-label="Remove link" onClick={() => setPortfolio(portfolio.filter((_, j) => j !== i))}>
                      <X className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              ))}
              {err('portfolioUrls') && <p className="text-xs text-red-600">{err('portfolioUrls')}</p>}
              {portfolio.length < 5 && (
                <Button type="button" variant="link" onClick={() => setPortfolio([...portfolio, ''])}>
                  <Plus className="w-4 h-4" aria-hidden /> Add another link
                </Button>
              )}
            </div>
            <fieldset className="mt-6">
              <legend className="text-sm font-medium text-slate-800 mb-2">Specialties</legend>
              <div className="flex flex-wrap gap-2">
                {SPECIALTIES.map((s) => {
                  const on = specialties.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSpecialties(on ? specialties.filter((x) => x !== s) : [...specialties, s])}
                      className={`px-3 py-1.5 text-xs rounded-full border transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'}`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </Card>
        </>
      )}

      <label className="flex gap-3 items-start text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5 w-4 h-4 accent-blue-600" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
        <span>
          I agree to the terms of service and privacy policy
          {role === 'designer' && ', and I confirm the details above are true and can be checked against public registers'}.
        </span>
      </label>
      {err('acceptTerms') && <p className="text-xs text-red-600 -mt-4">{err('acceptTerms')}</p>}
      {error && <Alert>{error}</Alert>}
      <Button type="submit" busy={busy} disabled={!acceptTerms} className="w-full sm:w-auto">
        {role === 'designer' ? 'Create account and continue' : 'Create account'}
      </Button>
    </form>
  );
};

export const VerifyEmail: React.FC<{ onVerified: () => void }> = ({ onVerified }) => {
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run } = useAsync();
  return (
    <Page title="Check your email" subtitle="We sent a 6-digit code to confirm your email address. It expires in 15 minutes.">
      <Card>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api('/auth/email/verify', { code });
              onVerified();
            });
          }}
        >
          <Field label="Confirmation code">
            <CodeInput value={code} onChange={setCode} autoFocus />
          </Field>
          {error && <Alert>{error}</Alert>}
          {notice && !error && <Alert tone="success">{notice}</Alert>}
          <Button type="submit" busy={busy} disabled={code.length !== 6} className="w-full">Confirm email</Button>
          <div className="text-center">
            <Button
              type="button"
              variant="link"
              onClick={() => run(async () => { await api('/auth/email/resend', {}); setNotice('A new code is on its way.'); })}
            >
              Send a new code
            </Button>
          </div>
        </form>
      </Card>
    </Page>
  );
};

/** For accounts created with Google: they have a login but no shop/designer details yet. */
export const CompleteProfile: React.FC<{ role: Role; onDone: () => void }> = ({ role, onDone }) => (
  <Page
    title="Finish setting up your account"
    width="max-w-2xl"
    subtitle={role === 'designer' ? 'We verify every designer before they can see retailer briefs.' : 'Tell us about your business so designers can tailor their proposals.'}
  >
    <SignupForm role={role} complete onCreated={onDone} />
  </Page>
);
