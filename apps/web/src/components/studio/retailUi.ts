import type { CategoryRole, FixtureType, Temperature } from '@shopdesign/engine';

// Categorical palette for product categories on the layout canvas. Ordered so
// neighbours stay distinguishable; cycles after 10 categories.
const PALETTE = ['#2563eb', '#d97706', '#059669', '#db2777', '#7c3aed', '#0891b2', '#65a30d', '#dc2626', '#4f46e5', '#ca8a04'];

export function categoryColor(index: number): string {
  return PALETTE[index % PALETTE.length];
}

export const ROLE_LABEL: Record<CategoryRole, { label: string; className: string; hint: string }> = {
  hero: { label: 'Hero', className: 'bg-violet-50 text-violet-700 border-violet-200', hint: 'High value or best seller — goes on the power wall' },
  cold: { label: 'Cold', className: 'bg-cyan-50 text-cyan-700 border-cyan-200', hint: 'Chilled or frozen — destination at the back' },
  impulse: { label: 'Impulse', className: 'bg-amber-50 text-amber-700 border-amber-200', hint: 'Low price — by the till' },
  core: { label: 'Core', className: 'bg-slate-50 text-slate-700 border-slate-200', hint: 'Main range on the main floor' },
};

export const TEMP_LABEL: Record<Temperature, string> = { ambient: 'Ambient', chilled: 'Chilled', frozen: 'Frozen' };

export const FIXTURE_SHORT: Record<FixtureType, string> = {
  'wall-shelf': 'Wall shelf',
  gondola: 'Gondola',
  'display-table': 'Display table',
  chiller: 'Chiller',
  freezer: 'Freezer',
  'pastry-case': 'Pastry case',
  'hanging-rail': 'Hanging rail',
  'counter-display': 'Counter display',
  checkout: 'Checkout',
  'window-display': 'Window display',
};

export const usd = (n: number, digits = 0) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits }).format(n);

export function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
