export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors: Record<string, string[]> = {}
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fieldErrors = data?.details?.fieldErrors ?? {};
    const first = Object.values(fieldErrors as Record<string, string[]>)[0]?.[0];
    const message = data?.error === 'Invalid request' && first ? first : data?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, message, fieldErrors);
  }
  return data as T;
}

export interface Me {
  id: string;
  email: string;
  displayName: string;
  role: 'retailer' | 'designer' | 'admin';
  phone: string | null;
  emailVerified: boolean;
  totpEnabled: boolean;
  recoveryCodesLeft: number;
  designerStatus: 'unverified' | 'pending_review' | 'approved' | 'rejected' | null;
  designerStanding: {
    approved: boolean;
    subscribed: boolean;
    subscriptionRequired: boolean;
    canWork: boolean;
    reason: string | null;
  } | null;
  profileComplete: boolean;
  hasPassword: boolean;
  googleLinked: boolean;
}

export interface Check {
  check_type: string;
  status: 'passed' | 'warning' | 'failed' | 'skipped' | 'error';
  summary: string;
  checked_at?: string;
}

export const COUNTRIES: [string, string][] = [
  ['GB', 'United Kingdom'], ['US', 'United States'], ['CA', 'Canada'], ['AU', 'Australia'],
  ['NZ', 'New Zealand'], ['IE', 'Ireland'], ['DE', 'Germany'], ['FR', 'France'], ['NL', 'Netherlands'],
  ['BE', 'Belgium'], ['ES', 'Spain'], ['IT', 'Italy'], ['PT', 'Portugal'], ['AT', 'Austria'],
  ['DK', 'Denmark'], ['SE', 'Sweden'], ['FI', 'Finland'], ['PL', 'Poland'], ['CZ', 'Czechia'],
  ['GR', 'Greece'], ['LU', 'Luxembourg'], ['CH', 'Switzerland'], ['NO', 'Norway'], ['HK', 'Hong Kong'],
  ['SG', 'Singapore'], ['CN', 'China'], ['TW', 'Taiwan'], ['JP', 'Japan'], ['KR', 'South Korea'],
  ['MY', 'Malaysia'], ['TH', 'Thailand'], ['IN', 'India'], ['AE', 'United Arab Emirates'], ['ZA', 'South Africa'],
  ['BR', 'Brazil'], ['MX', 'Mexico'],
];

const EU = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];

export function registryFor(country: string): 'uk_companies_house' | 'eu_vies' | 'none' {
  if (country === 'GB') return 'uk_companies_house';
  if (EU.includes(country)) return 'eu_vies';
  return 'none';
}
