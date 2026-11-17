import { resolveTxt } from 'node:dns/promises';

// Automated evidence for designer review. Each check calls an authoritative
// source; none of them fetch user-supplied URLs (no SSRF surface).
//
//  registry     UK Companies House (free API key) or EU VIES VAT (no key)
//  domain_dns   DNS TXT record on the designer's website domain proves control
//  email_domain work email on the same domain as the website

export type CheckStatus = 'passed' | 'warning' | 'failed' | 'skipped' | 'error';
export interface CheckResult {
  type: 'registry' | 'domain_dns' | 'email_domain';
  status: CheckStatus;
  summary: string;
  detail?: Record<string, unknown>;
}

export const EU_VAT_COUNTRIES = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI',
] as const;

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'qq.com',
  '163.com', '126.com', 'yandex.com', 'mail.com', 'zoho.com',
]);

const TIMEOUT_MS = 8000;

/** "Studio Nord Ltd." -> "studio nord" for loose name comparison. */
export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(ltd|limited|llp|plc|llc|inc|gmbh|ug|ag|sarl|sas|sa|bv|nv|srl|spa|ab|oy|aps|as|kg|co|company|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function namesMatch(a: string | null | undefined, candidates: (string | null | undefined)[]): boolean {
  if (!a) return false;
  const na = normalizeCompanyName(a);
  if (!na) return false;
  return candidates.some((c) => {
    const nc = c ? normalizeCompanyName(c) : '';
    return !!nc && (na === nc || na.includes(nc) || nc.includes(na));
  });
}

export function websiteHost(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ registry

export async function checkCompaniesHouse(number: string, names: string[]): Promise<CheckResult> {
  const key = process.env.COMPANIES_HOUSE_API_KEY;
  if (!key) {
    return { type: 'registry', status: 'skipped', summary: 'Companies House lookup not configured (COMPANIES_HOUSE_API_KEY) — reviewer must check manually' };
  }
  const clean = number.toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z0-9]{8}$/.test(clean)) {
    return { type: 'registry', status: 'failed', summary: 'Company number must be 8 characters, e.g. 01234567 or SC123456' };
  }
  try {
    const res = await fetch(`https://api.company-information.service.gov.uk/company/${clean}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return { type: 'registry', status: 'failed', summary: `No UK company found with number ${clean}` };
    if (!res.ok) return { type: 'registry', status: 'error', summary: `Companies House returned HTTP ${res.status}` };
    const c = (await res.json()) as { company_name?: string; company_status?: string; date_of_creation?: string; registered_office_address?: unknown; type?: string };
    const detail = { source: 'Companies House', number: clean, name: c.company_name, status: c.company_status, incorporated: c.date_of_creation, type: c.type, address: c.registered_office_address };
    if (c.company_status !== 'active') {
      return { type: 'registry', status: 'failed', summary: `${c.company_name} is ${c.company_status ?? 'not active'}`, detail };
    }
    return namesMatch(c.company_name, names)
      ? { type: 'registry', status: 'passed', summary: `Active UK company: ${c.company_name}`, detail }
      : { type: 'registry', status: 'warning', summary: `Company is active but registered as "${c.company_name}", which doesn't match the name given`, detail };
  } catch (err) {
    return { type: 'registry', status: 'error', summary: `Companies House lookup failed: ${(err as Error).message}` };
  }
}

export async function checkVies(country: string, vatNumber: string, names: string[]): Promise<CheckResult> {
  // VIES uses EL for Greece. Accept numbers with or without the country prefix.
  const cc = country === 'GR' ? 'EL' : country;
  let num = vatNumber.toUpperCase().replace(/[\s.-]/g, '');
  if (num.startsWith(cc)) num = num.slice(cc.length);
  if (!/^[A-Z0-9]{2,14}$/.test(num)) return { type: 'registry', status: 'failed', summary: 'VAT number format is not valid' };
  try {
    const res = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${cc}/vat/${num}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return { type: 'registry', status: 'error', summary: `VIES returned HTTP ${res.status}` };
    const v = (await res.json()) as { isValid?: boolean; name?: string; address?: string; userError?: string };
    const detail = { source: 'EU VIES', vat: `${cc}${num}`, valid: v.isValid, name: v.name, address: v.address, userError: v.userError };
    if (v.userError && v.userError !== 'VALID' && v.userError !== 'INVALID') {
      return { type: 'registry', status: 'error', summary: `VIES is unavailable for ${cc} right now (${v.userError}) — run the checks again later`, detail };
    }
    if (!v.isValid) return { type: 'registry', status: 'failed', summary: `VAT number ${cc}${num} is not valid in VIES`, detail };
    // Some member states (e.g. DE) never return the name.
    if (!v.name || v.name === '---') {
      return { type: 'registry', status: 'warning', summary: `VAT number is valid; ${cc} does not publish the business name, so the reviewer will compare it`, detail };
    }
    return namesMatch(v.name, names)
      ? { type: 'registry', status: 'passed', summary: `Valid EU VAT number registered to ${v.name}`, detail }
      : { type: 'registry', status: 'warning', summary: `VAT number is valid but registered to "${v.name}", which doesn't match the name given`, detail };
  } catch (err) {
    return { type: 'registry', status: 'error', summary: `VIES lookup failed: ${(err as Error).message}` };
  }
}

// ------------------------------------------------------------------ domain

export function domainRecordValue(token: string) {
  return `shopdesign-verification=${token}`;
}

export async function checkDomainDns(website: string | null, token: string): Promise<CheckResult> {
  const host = websiteHost(website);
  if (!host) return { type: 'domain_dns', status: 'skipped', summary: 'No website given' };
  const expected = domainRecordValue(token);
  try {
    const records = (await resolveTxt(host)).map((chunks) => chunks.join(''));
    return records.includes(expected)
      ? { type: 'domain_dns', status: 'passed', summary: `Controls ${host} (DNS TXT record found)`, detail: { host } }
      : { type: 'domain_dns', status: 'failed', summary: `Verification TXT record not found on ${host} yet (DNS changes can take up to an hour)`, detail: { host, expected } };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENODATA' || code === 'ENOTFOUND') {
      return { type: 'domain_dns', status: 'failed', summary: `No TXT records found on ${host}`, detail: { host, expected } };
    }
    return { type: 'domain_dns', status: 'error', summary: `DNS lookup failed for ${host}: ${code ?? (err as Error).message}`, detail: { host } };
  }
}

export function checkEmailDomain(email: string, website: string | null): CheckResult {
  const emailDomain = email.split('@')[1]?.toLowerCase() ?? '';
  const host = websiteHost(website);
  if (FREE_MAIL.has(emailDomain)) {
    return { type: 'email_domain', status: 'warning', summary: `Uses a personal email provider (${emailDomain})`, detail: { emailDomain } };
  }
  if (host && (emailDomain === host || emailDomain.endsWith(`.${host}`) || host.endsWith(`.${emailDomain}`))) {
    return { type: 'email_domain', status: 'passed', summary: `Email is on the studio's own domain (${emailDomain})`, detail: { emailDomain, host } };
  }
  return { type: 'email_domain', status: 'warning', summary: `Email domain ${emailDomain} differs from website ${host ?? '(none)'}`, detail: { emailDomain, host } };
}
