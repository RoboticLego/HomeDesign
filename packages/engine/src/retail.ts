// Phase 2: the three layers of a shop design.
//
//   products ──► categories ──► layout (zones, fixtures, route)
//                          └──► merchandising (category → fixture)
//                          └──► product-driven devices (cold chain, shelf weight,
//                               footfall heatmap, lighting, e-ink labels) + costs
//
// Coordinates are percent of the floor canvas (0–100 both axes, drawn at 16:10),
// the same space the device nodes use, so all layers overlay exactly.

import { buildCalculationResult, determineRfProtocol, generateInitialNodes } from './spatialEngine';
import type {
  BomLineItem,
  CategoryRole,
  CategorySummary,
  Fixture,
  FixtureType,
  LayoutZone,
  MerchAssignment,
  MerchandisingPlan,
  ProductInput,
  RetailOptions,
  SensorNode,
  ShopDesign,
  ShopLayout,
  SpaceConfigInput,
  Temperature,
  ZoneKind,
} from './types';

// ---------------------------------------------------------------- fixture catalog

export interface FixtureSpec {
  label: string;
  /** Typical number of SKUs one fixture holds. */
  capacity: number;
  /** Indicative supply price, USD. */
  priceUsd: number;
  temperature: Temperature;
  /** Drawn size on the canvas, percent. */
  w: number;
  h: number;
}

export const FIXTURE_SPECS: Record<FixtureType, FixtureSpec> = {
  'wall-shelf': { label: 'Wall shelving bay', capacity: 40, priceUsd: 450, temperature: 'ambient', w: 7, h: 12 },
  gondola: { label: 'Gondola shelving', capacity: 60, priceUsd: 650, temperature: 'ambient', w: 6, h: 16 },
  'display-table': { label: 'Display table', capacity: 15, priceUsd: 380, temperature: 'ambient', w: 9, h: 11 },
  chiller: { label: 'Multideck chiller', capacity: 30, priceUsd: 2400, temperature: 'chilled', w: 10, h: 7 },
  freezer: { label: 'Glass-top freezer', capacity: 25, priceUsd: 2800, temperature: 'frozen', w: 10, h: 7 },
  'pastry-case': { label: 'Refrigerated pastry case', capacity: 20, priceUsd: 3200, temperature: 'chilled', w: 10, h: 7 },
  'hanging-rail': { label: 'Hanging rail', capacity: 30, priceUsd: 220, temperature: 'ambient', w: 7, h: 12 },
  'counter-display': { label: 'Counter display unit', capacity: 10, priceUsd: 160, temperature: 'ambient', w: 6, h: 6 },
  checkout: { label: 'Checkout counter', capacity: 12, priceUsd: 1500, temperature: 'ambient', w: 14, h: 8 },
  'window-display': { label: 'Window display plinth', capacity: 8, priceUsd: 600, temperature: 'ambient', w: 9, h: 8 },
};

export const FIXTURE_TYPES = Object.keys(FIXTURE_SPECS) as FixtureType[];

/** Average unit price at or above which a category counts as high value. */
export const HIGH_VALUE_USD = 40;

// ---------------------------------------------------------------- catalog analysis

const FIXTURE_SYNONYMS: [RegExp, FixtureType][] = [
  [/freez|ice ?cream/i, 'freezer'],
  [/pastry|cake|patisserie/i, 'pastry-case'],
  [/fridge|chill|cool|refrig|multideck/i, 'chiller'],
  [/rail|hang|rack/i, 'hanging-rail'],
  [/checkout|till|impulse|register/i, 'checkout'],
  [/counter/i, 'counter-display'],
  [/window/i, 'window-display'],
  [/table|plinth|island/i, 'display-table'],
  [/gondola|aisle|island shelving/i, 'gondola'],
  [/shel|wall|bay/i, 'wall-shelf'],
];

export function normalizeFixtureNeed(value: string | undefined | null): FixtureType | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if ((FIXTURE_TYPES as string[]).includes(v)) return v as FixtureType;
  return FIXTURE_SYNONYMS.find(([re]) => re.test(v))?.[1] ?? null;
}

const FROZEN_WORDS = /frozen|ice ?cream|gelato|sorbet/i;
const CHILLED_WORDS = /chill|dairy|milk|cheese|yog(h)?urt|butter|cream|fresh juice|smoothie|deli|meat|fish|salad|sandwich|kombucha/i;

export function inferTemperature(p: ProductInput): Temperature {
  if (p.temperature) return p.temperature;
  const fx = normalizeFixtureNeed(p.fixtureNeed);
  if (fx === 'freezer') return 'frozen';
  if (fx === 'chiller' || fx === 'pastry-case') return 'chilled';
  const text = `${p.category} ${p.name}`;
  if (FROZEN_WORDS.test(text)) return 'frozen';
  if (CHILLED_WORDS.test(text)) return 'chilled';
  return 'ambient';
}

function defaultFixtureFor(category: string, temperature: Temperature, avgPrice: number, skuCount: number): FixtureType {
  if (temperature === 'frozen') return 'freezer';
  if (temperature === 'chilled') return /pastr|cake|bakery|dessert/i.test(category) ? 'pastry-case' : 'chiller';
  if (/cloth|apparel|fashion|dress|shirt|coat|jacket|garment/i.test(category)) return 'hanging-rail';
  if (avgPrice >= HIGH_VALUE_USD) return 'display-table';
  if (avgPrice <= 6 && skuCount <= 12) return 'counter-display';
  return skuCount > 30 ? 'gondola' : 'wall-shelf';
}

function mostCommon<T>(items: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Groups the catalog by category and works out how each category should be treated. */
export function summarizeCategories(products: ProductInput[]): CategorySummary[] {
  const groups = new Map<string, ProductInput[]>();
  for (const p of products) {
    const key = p.category.trim() || 'Uncategorised';
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const revenueOf = (p: ProductInput) => (p.unitPriceUsd ?? 0) * (p.monthlyUnits ?? 0);
  const totalRevenue = products.reduce((s, p) => s + revenueOf(p), 0);
  const totalSkus = products.length || 1;

  const summaries = [...groups.entries()].map(([category, items]): CategorySummary => {
    const priced = items.filter((p) => p.unitPriceUsd != null);
    const avgUnitPriceUsd = priced.length ? priced.reduce((s, p) => s + (p.unitPriceUsd ?? 0), 0) / priced.length : 0;
    const monthlyRevenueUsd = items.reduce((s, p) => s + revenueOf(p), 0);
    const temperature = mostCommon(items.map(inferTemperature)) ?? 'ambient';
    // "checkout" in a catalog means "sell at the till": a counter display, not a second till.
    const explicit = mostCommon(
      items
        .map((p) => normalizeFixtureNeed(p.fixtureNeed))
        .filter((f): f is FixtureType => !!f)
        .map((f) => (f === 'checkout' ? 'counter-display' : f))
    );
    // A temperature-controlled range can't go on an ambient fixture, whatever the CSV says.
    const fixtureType =
      explicit && FIXTURE_SPECS[explicit].temperature === temperature
        ? explicit
        : defaultFixtureFor(category, temperature, avgUnitPriceUsd, items.length);
    const revenueShare = totalRevenue > 0 ? monthlyRevenueUsd / totalRevenue : items.length / totalSkus;
    const bestSellers = items.filter((p) => p.isBestSeller).length;
    const highValue = avgUnitPriceUsd >= HIGH_VALUE_USD;

    let role: CategoryRole = 'core';
    if (temperature !== 'ambient') role = 'cold';
    else if (highValue || (bestSellers > 0 && revenueShare >= 0.15)) role = 'hero';
    else if (fixtureType === 'counter-display' || fixtureType === 'checkout') role = 'impulse';

    return {
      category,
      skuCount: items.length,
      monthlyUnits: items.reduce((s, p) => s + (p.monthlyUnits ?? 0), 0),
      monthlyRevenueUsd: Math.round(monthlyRevenueUsd * 100) / 100,
      revenueShare: Math.round(revenueShare * 1000) / 1000,
      avgUnitPriceUsd: Math.round(avgUnitPriceUsd * 100) / 100,
      bestSellers,
      temperature,
      fixtureType,
      highValue,
      role,
    };
  });
  return summaries.sort((a, b) => b.monthlyRevenueUsd - a.monthlyRevenueUsd || b.skuCount - a.skuCount);
}

// ---------------------------------------------------------------- CSV import

const HEADER_ALIASES: Record<keyof ProductInput, string[]> = {
  sku: ['sku', 'code', 'product code', 'barcode', 'id'],
  name: ['name', 'product', 'product name', 'item', 'description', 'title'],
  category: ['category', 'department', 'range', 'type', 'group'],
  unitPriceUsd: ['price', 'unit price', 'unit_price', 'unit_price_usd', 'retail price', 'rrp', 'price usd'],
  monthlyUnits: ['monthly units', 'monthly_units', 'units per month', 'units/month', 'monthly sales', 'units sold', 'qty per month'],
  fixtureNeed: ['fixture', 'fixture need', 'fixture_need', 'display', 'storage', 'shelf type'],
  isBestSeller: ['best seller', 'best_seller', 'bestseller', 'is_best_seller', 'top seller', 'hero'],
  temperature: ['temperature', 'temp', 'storage temperature'],
};

/** RFC 4180-style CSV split (quotes, escaped quotes, commas/newlines inside quotes). */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export interface CsvImportResult {
  products: ProductInput[];
  errors: { line: number; message: string }[];
  /** Header → field it was mapped to (unmapped headers are ignored). */
  mapping: Record<string, keyof ProductInput | null>;
}

function parseNumber(raw: string): number | undefined {
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function parseProductCsv(text: string, maxRows = 2000): CsvImportResult {
  const rows = parseCsvRows(text);
  const errors: CsvImportResult['errors'] = [];
  if (rows.length === 0) return { products: [], errors: [{ line: 1, message: 'The file is empty' }], mapping: {} };

  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '));
  const mapping: CsvImportResult['mapping'] = {};
  const index: Partial<Record<keyof ProductInput, number>> = {};
  header.forEach((h, i) => {
    const field = (Object.keys(HEADER_ALIASES) as (keyof ProductInput)[]).find(
      (f) => HEADER_ALIASES[f].includes(h) && index[f] === undefined
    );
    mapping[rows[0][i].trim()] = field ?? null;
    if (field) index[field] = i;
  });
  if (index.name === undefined || index.category === undefined) {
    return { products: [], errors: [{ line: 1, message: 'The first row must include "name" and "category" columns' }], mapping };
  }

  const products: ProductInput[] = [];
  const get = (r: string[], f: keyof ProductInput) => (index[f] === undefined ? '' : (r[index[f]!] ?? '').trim());
  for (let i = 1; i < rows.length; i++) {
    if (products.length >= maxRows) {
      errors.push({ line: i + 1, message: `Only the first ${maxRows} products were imported` });
      break;
    }
    const r = rows[i];
    const name = get(r, 'name');
    const category = get(r, 'category');
    if (!name || !category) {
      errors.push({ line: i + 1, message: !name ? 'Missing product name' : 'Missing category' });
      continue;
    }
    const tempRaw = get(r, 'temperature').toLowerCase();
    const temperature: Temperature | undefined = /froz/.test(tempRaw) ? 'frozen' : /chill|cold|fridge/.test(tempRaw) ? 'chilled' : /ambient|room/.test(tempRaw) ? 'ambient' : undefined;
    const best = get(r, 'isBestSeller').toLowerCase();
    const p: ProductInput = { name: name.slice(0, 200), category: category.slice(0, 80) };
    const sku = get(r, 'sku');
    if (sku) p.sku = sku.slice(0, 60);
    const price = parseNumber(get(r, 'unitPriceUsd'));
    if (price !== undefined) p.unitPriceUsd = price;
    const units = parseNumber(get(r, 'monthlyUnits'));
    if (units !== undefined) p.monthlyUnits = Math.round(units);
    const fixture = get(r, 'fixtureNeed');
    if (fixture) p.fixtureNeed = fixture.slice(0, 60);
    if (['yes', 'y', 'true', '1', 'x'].includes(best)) p.isBestSeller = true;
    if (temperature) p.temperature = temperature;
    products.push(p);
  }
  return { products, errors, mapping };
}

// ---------------------------------------------------------------- layout

interface Slot { zoneId: string; cx: number; cy: number; maxW: number; maxH: number }

function buildZones(config: SpaceConfigInput): LayoutZone[] {
  const seating = config.dimensions.seatingCapacity > 0;
  const zones: LayoutZone[] = [
    { id: 'zone-entrance', name: 'Entrance', kind: 'entrance', x: 2, y: 82, w: 20, h: 16 },
    { id: 'zone-checkout', name: 'Checkout', kind: 'checkout', x: 2, y: 46, w: 20, h: 34 },
    { id: 'zone-feature', name: 'Power wall', kind: 'feature', x: 80, y: 4, w: 18, h: 72 },
    { id: 'zone-destination', name: 'Back wall', kind: 'destination', x: 26, y: 4, w: 50, h: 14 },
    { id: 'zone-sales', name: 'Main floor', kind: 'sales', x: 26, y: 22, w: 50, h: seating ? 34 : 54 },
  ];
  if (seating) zones.push({ id: 'zone-seating', name: 'Seating', kind: 'seating', x: 26, y: 62, w: 50, h: 34 });
  zones.push({ id: 'zone-service', name: 'Back of house', kind: 'service', x: 80, y: 80, w: 18, h: 18 });
  return zones;
}

function buildSlots(config: SpaceConfigInput, zones: LayoutZone[]): Record<ZoneKind, Slot[]> {
  const z = (kind: ZoneKind) => zones.find((zz) => zz.kind === kind)!;
  const slots: Record<ZoneKind, Slot[]> = { entrance: [], checkout: [], feature: [], destination: [], sales: [], seating: [], service: [] };

  const back = z('destination');
  // Leave the top 4% of each zone free for its name label.
  const LABEL = 4;
  for (let i = 0; i < 4; i++) slots.destination.push({ zoneId: back.id, cx: back.x + (i + 0.5) * (back.w / 4), cy: back.y + LABEL + (back.h - LABEL) / 2, maxW: back.w / 4 - 1.5, maxH: back.h - LABEL - 1.5 });

  const feat = z('feature');
  const featH = (feat.h - LABEL) / 5;
  for (let i = 0; i < 5; i++) slots.feature.push({ zoneId: feat.id, cx: feat.x + feat.w / 2, cy: feat.y + LABEL + (i + 0.5) * featH, maxW: feat.w - 4, maxH: featH - 1.5 });

  const co = z('checkout');
  slots.checkout.push({ zoneId: co.id, cx: co.x + co.w / 2, cy: co.y + 9, maxW: co.w - 4, maxH: 9 });
  for (let i = 0; i < 2; i++) slots.checkout.push({ zoneId: co.id, cx: co.x + (i + 0.5) * (co.w / 2), cy: co.y + 24, maxW: co.w / 2 - 2, maxH: 8 });

  const sales = z('sales');
  const cols = Math.min(5, Math.max(2, Math.round(config.dimensions.areaSqm / 30)));
  const rows = sales.h > 40 ? 2 : 1;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      slots.sales.push({ zoneId: sales.id, cx: sales.x + (c + 0.5) * (sales.w / cols), cy: sales.y + (r + 0.5) * (sales.h / rows), maxW: sales.w / cols - 4, maxH: sales.h / rows - 6 });
  return slots;
}

const ROLE_ZONES: Record<CategoryRole, ZoneKind[]> = {
  cold: ['destination', 'feature', 'sales'],
  hero: ['feature', 'sales', 'destination'],
  impulse: ['checkout', 'sales'],
  core: ['sales', 'destination', 'feature'],
};

const ROLE_REASON: Record<CategoryRole, string> = {
  cold: 'Chilled or frozen destination at the back pulls shoppers past the rest of the range',
  hero: 'High-value or best-selling range on the power wall — the first wall shoppers face',
  impulse: 'Low-price impulse items within reach of the till',
  core: 'Core range on the main floor along the customer route',
};

function fixturesNeeded(c: CategorySummary): number {
  return Math.min(3, Math.max(1, Math.ceil(c.skuCount / FIXTURE_SPECS[c.fixtureType].capacity)));
}

function placeFixture(type: FixtureType, slot: Slot, id: string, label: string): Fixture {
  const spec = FIXTURE_SPECS[type];
  const w = Math.min(spec.w, slot.maxW);
  const h = Math.min(spec.h, slot.maxH);
  const r = (n: number) => Math.round(n * 10) / 10;
  return { id, type, label, zoneId: slot.zoneId, x: r(slot.cx - w / 2), y: r(slot.cy - h / 2), w: r(w), h: r(h) };
}

/**
 * Starter layout and merchandising generated together from the catalog.
 * Designers then move fixtures and re-assign categories by hand.
 */
export function autoLayout(config: SpaceConfigInput, categories: CategorySummary[]): { layout: ShopLayout; merchandising: MerchandisingPlan; warnings: string[] } {
  const zones = buildZones(config);
  const slots = buildSlots(config, zones);
  const fixtures: Fixture[] = [];
  const assignments: MerchAssignment[] = [];
  const unassigned: string[] = [];
  const warnings: string[] = [];
  const typeCounts = new Map<FixtureType, number>();
  const newFixture = (type: FixtureType, slot: Slot) => {
    const n = (typeCounts.get(type) ?? 0) + 1;
    typeCounts.set(type, n);
    const f = placeFixture(type, slot, `fx-${fixtures.length + 1}`, `${FIXTURE_SPECS[type].label} ${n}`);
    fixtures.push(f);
    return f;
  };

  // Every shop gets a checkout counter in the first checkout slot.
  const till = newFixture('checkout', slots.checkout.shift()!);

  // Highest-revenue categories claim the best slots first.
  for (const c of categories) {
    let remaining = c.skuCount;
    const count = fixturesNeeded(c);
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const zoneKind = ROLE_ZONES[c.role].find((k) => slots[k].length > 0);
      if (!zoneKind) break;
      const f = newFixture(c.fixtureType, slots[zoneKind].shift()!);
      const take = Math.min(remaining, FIXTURE_SPECS[c.fixtureType].capacity);
      assignments.push({ category: c.category, fixtureId: f.id, skuCount: take, reason: ROLE_REASON[c.role] });
      remaining -= take;
      placed++;
    }
    if (placed === 0) {
      if (c.role === 'impulse') {
        assignments.push({ category: c.category, fixtureId: till.id, skuCount: c.skuCount, reason: ROLE_REASON.impulse });
      } else {
        unassigned.push(c.category);
        warnings.push(`No floor space left for "${c.category}" — add a fixture or enlarge the shop`);
      }
    } else if (remaining > 0) {
      warnings.push(`"${c.category}" has ${remaining} more SKUs than its fixtures hold`);
    }
  }

  // Shops with no catalog yet still get a usable starter floor.
  if (categories.length === 0) {
    for (const s of slots.feature.splice(0, 2)) newFixture('wall-shelf', s);
    for (const s of slots.sales.splice(0, 2)) newFixture('gondola', s);
  }

  const seating = zones.some((z) => z.kind === 'seating');
  const aisleY = seating ? 59 : 79;
  const circulation = [
    { x: 12, y: 94 }, { x: 24, y: aisleY }, { x: 78, y: aisleY }, { x: 78, y: 20 }, { x: 24, y: 20 }, { x: 24, y: 40 }, { x: 12, y: 46 },
  ];
  return { layout: { zones, fixtures, circulation }, merchandising: { assignments, unassigned }, warnings };
}

// ---------------------------------------------------------------- merchandising (re-assign on an edited layout)

/** Can this category physically go on this fixture? */
export function isCompatible(c: CategorySummary, type: FixtureType): boolean {
  if (FIXTURE_SPECS[type].temperature !== c.temperature) return false;
  if (c.temperature !== 'ambient') return true; // any chiller/freezer of the right temperature
  if (type === 'checkout' || type === 'counter-display') return c.role === 'impulse';
  if (c.fixtureType === 'hanging-rail') return type === 'hanging-rail';
  return true;
}

/**
 * Assigns every category to fixtures in an (edited) layout, respecting temperature,
 * capacity and zone intent. Used after a designer moves or adds fixtures.
 */
export function assignMerchandising(layout: ShopLayout, categories: CategorySummary[]): MerchandisingPlan {
  const zoneKind = new Map(layout.zones.map((z) => [z.id, z.kind]));
  const used = new Map<string, number>();
  const assignments: MerchAssignment[] = [];
  const unassigned: string[] = [];

  for (const c of categories) {
    let remaining = c.skuCount;
    const preferred = ROLE_ZONES[c.role];
    const candidates = layout.fixtures
      .filter((f) => isCompatible(c, f.type))
      .map((f) => {
        const kind = zoneKind.get(f.zoneId);
        const zoneRank = kind ? preferred.indexOf(kind) : -1;
        const score = (zoneRank >= 0 ? 10 - zoneRank * 3 : 0) + (f.type === c.fixtureType ? 4 : 0);
        return { f, score };
      })
      .sort((a, b) => b.score - a.score);
    for (const { f } of candidates) {
      if (remaining <= 0) break;
      const free = FIXTURE_SPECS[f.type].capacity - (used.get(f.id) ?? 0);
      if (free <= 0) continue;
      const take = Math.min(free, remaining);
      used.set(f.id, (used.get(f.id) ?? 0) + take);
      assignments.push({ category: c.category, fixtureId: f.id, skuCount: take, reason: ROLE_REASON[c.role] });
      remaining -= take;
    }
    if (remaining === c.skuCount) unassigned.push(c.category);
  }
  return { assignments, unassigned };
}

// ---------------------------------------------------------------- product-driven devices

export function defaultRetailOptions(config: SpaceConfigInput, categories: CategorySummary[]): RetailOptions {
  return {
    coldChain: categories.some((c) => c.temperature !== 'ambient'),
    stockMonitoring: categories.some((c) => c.role === 'hero'),
    footfallHeatmap: categories.length > 0,
    lightingControl: config.intents.adaptiveAtmosphere,
    electronicShelfLabels: false, // opt-in: most expensive line per SKU
  };
}

function fixtureCenter(f: Fixture) {
  return { x: Math.round((f.x + f.w / 2) * 10) / 10, y: Math.round((f.y + f.h / 2) * 10) / 10 };
}

export function deriveRetailNodes(
  config: SpaceConfigInput,
  layout: ShopLayout,
  merchandising: MerchandisingPlan,
  categories: CategorySummary[],
  options: RetailOptions
): SensorNode[] {
  const rf = determineRfProtocol(config).primaryProtocol;
  const enclosure = config.design.concealmentPreference;
  const nodes: SensorNode[] = [];
  const byName = new Map(categories.map((c) => [c.category, c]));
  const catsOn = (fixtureId: string) =>
    merchandising.assignments.filter((a) => a.fixtureId === fixtureId).map((a) => byName.get(a.category)).filter((c): c is CategorySummary => !!c);

  if (options.coldChain) {
    for (const f of layout.fixtures.filter((f) => FIXTURE_SPECS[f.type].temperature !== 'ambient')) {
      const { x, y } = fixtureCenter(f);
      nodes.push({
        id: `xiao-cold-${f.id}`, label: `${f.label} temperature`, role: 'chiller-temp', xPercent: x, yPercent: y - 4,
        coverageRadiusM: 0.8, protocol: rf, enclosure: 'Inside cabinet, probe on evaporator',
        hardwareStack: 'XIAO ESP32C6 + DS18B20 waterproof probe + door reed switch', powerDrawW: 0.4,
      });
    }
  }

  if (options.stockMonitoring) {
    for (const f of layout.fixtures) {
      if (FIXTURE_SPECS[f.type].temperature !== 'ambient') continue;
      if (!catsOn(f.id).some((c) => c.role === 'hero')) continue;
      const { x, y } = fixtureCenter(f);
      nodes.push({
        id: `xiao-shelf-${f.id}`, label: `${f.label} stock weight`, role: 'shelf-weight', xPercent: x, yPercent: y + 3,
        coverageRadiusM: 0.6, protocol: rf, enclosure: 'Under shelf deck',
        hardwareStack: 'XIAO ESP32C6 + 4× load cells + HX711', powerDrawW: 0.5,
      });
    }
  }

  if (options.footfallHeatmap) {
    // One multi-target tracking radar per ~30 sqm of trading floor.
    const trading = layout.zones.filter((z) => z.kind === 'sales' || z.kind === 'feature' || z.kind === 'destination');
    const floorShare = trading.reduce((s, z) => s + z.w * z.h, 0) / 10000;
    const count = Math.min(6, Math.max(1, Math.round((config.dimensions.areaSqm * floorShare) / 30)));
    const sales = layout.zones.find((z) => z.kind === 'sales') ?? trading[0];
    for (let i = 0; i < count; i++) {
      nodes.push({
        id: `xiao-heat-${i + 1}`, label: `Footfall heatmap ${i + 1}`, role: 'people-counter',
        xPercent: Math.round(sales.x + ((i + 0.5) / count) * sales.w), yPercent: Math.round(sales.y + sales.h * 0.25),
        coverageRadiusM: 6, protocol: rf, enclosure: 'Ceiling canopy',
        hardwareStack: 'XIAO ESP32C6 + HLK-LD2450 24GHz multi-target tracking radar', powerDrawW: 1.0,
      });
    }
  }

  if (options.lightingControl) {
    for (const z of layout.zones.filter((z) => ['feature', 'sales', 'destination'].includes(z.kind))) {
      nodes.push({
        id: `xiao-light-${z.id.replace('zone-', '')}`, label: `${z.name} lighting`, role: 'lighting-control',
        xPercent: Math.round(z.x + z.w - 4), yPercent: Math.round(z.y + 3), coverageRadiusM: 5, protocol: rf, enclosure,
        hardwareStack: 'XIAO ESP32C6 + 4-channel 0–10 V dimming interface', powerDrawW: 0.7,
      });
    }
  }

  if (options.electronicShelfLabels && merchandising.assignments.length > 0) {
    nodes.push({
      id: 'xiao-esl-ap', label: 'E-ink price tag access point', role: 'esl-gateway', xPercent: 50, yPercent: 50,
      coverageRadiusM: 15, protocol: rf, enclosure: 'Ceiling canopy',
      hardwareStack: 'XIAO ESP32C6 running OpenEPaperLink AP firmware', powerDrawW: 0.8,
    });
  }
  return nodes;
}

// ---------------------------------------------------------------- full design

function fixtureBom(layout: ShopLayout): BomLineItem[] {
  const counts = new Map<FixtureType, number>();
  for (const f of layout.fixtures) counts.set(f.type, (counts.get(f.type) ?? 0) + 1);
  return [...counts.entries()].map(([type, qty]) => {
    const spec = FIXTURE_SPECS[type];
    return {
      sku: `FIX-${type.toUpperCase()}`,
      name: spec.label,
      category: 'Fixtures & Shelving' as const,
      quantity: qty,
      unitPriceUsd: spec.priceUsd,
      totalUsd: qty * spec.priceUsd,
      notes: `Holds ~${spec.capacity} SKUs${spec.temperature !== 'ambient' ? ` · ${spec.temperature}` : ''} · indicative price`,
    };
  });
}

export interface ShopDesignInput {
  config: SpaceConfigInput;
  products: ProductInput[];
  /** Designer-edited layers; omitted → generated. */
  layout?: ShopLayout;
  merchandising?: MerchandisingPlan;
  retailOptions?: Partial<RetailOptions>;
  /** Designer-placed device nodes; omitted → generated (config + product-driven). */
  nodes?: SensorNode[];
}

/** Builds all three layers (layout, merchandising, devices) with a costed parts list. */
export function buildShopDesign(input: ShopDesignInput): ShopDesign {
  const { config, products } = input;
  const categories = summarizeCategories(products);
  const auto = input.layout ? null : autoLayout(config, categories);
  const layout = input.layout ?? auto!.layout;
  const merchandising = input.merchandising ?? auto?.merchandising ?? assignMerchandising(layout, categories);
  const retailOptions = { ...defaultRetailOptions(config, categories), ...input.retailOptions };

  const warnings = [...(auto?.warnings ?? [])];
  for (const c of merchandising.unassigned) {
    if (!warnings.some((w) => w.includes(`"${c}"`))) warnings.push(`"${c}" is not placed on any fixture`);
  }

  let nodes = input.nodes;
  if (!nodes) {
    const base = generateInitialNodes(config);
    const hub = base.filter((n) => n.role === 'mac-mini-hub');
    nodes = [...base.filter((n) => n.role !== 'mac-mini-hub'), ...deriveRetailNodes(config, layout, merchandising, categories, retailOptions), ...hub];
  }

  // E-ink labels: one per SKU placed on a fixture.
  const eslTagCount = retailOptions.electronicShelfLabels ? merchandising.assignments.reduce((s, a) => s + a.skuCount, 0) : 0;

  // Monthly gains from the product-driven systems (conservative, documented in the UI).
  const revenue = (pred: (c: CategorySummary) => boolean) => categories.filter(pred).reduce((s, c) => s + c.monthlyRevenueUsd, 0);
  const has = (role: SensorNode['role']) => nodes!.some((n) => n.role === role);
  const monthlyRetailGainUsd = Math.round(
    (has('chiller-temp') ? revenue((c) => c.temperature !== 'ambient') * 0.02 : 0) + // spoilage avoided
      (has('shelf-weight') ? revenue((c) => c.role === 'hero') * 0.03 : 0) + // stock-outs recovered
      (has('people-counter') ? revenue(() => true) * 0.01 : 0) + // layout tuning from heatmaps
      eslTagCount * 0.35 // repricing labour
    // Lighting-control energy is already in the base ROI's adaptive-atmosphere saving.
  );

  const devicePlan = buildCalculationResult(config, nodes, { eslTagCount, monthlyRetailGainUsd });
  const fixtures = fixtureBom(layout);
  const fixturesUsd = fixtures.reduce((s, i) => s + i.totalUsd, 0);
  const fixtureInstallUsd = Math.round(fixturesUsd * 0.08);
  const devicesUsd = devicePlan.roi.hardwareSubtotalUsd;
  const deviceInstallUsd = devicePlan.roi.installEstimateUsd;

  return {
    categories,
    layout,
    merchandising,
    retailOptions,
    devicePlan,
    fixtureBom: fixtures,
    costs: {
      fixturesUsd,
      fixtureInstallUsd,
      devicesUsd,
      deviceInstallUsd,
      totalUsd: Math.round((fixturesUsd + fixtureInstallUsd + devicesUsd + deviceInstallUsd) * 100) / 100,
    },
    warnings,
  };
}

/** Sanity checks a layout before saving (used by the API). */
export function validateLayout(layout: ShopLayout): string[] {
  const problems: string[] = [];
  const zoneIds = new Set(layout.zones.map((z) => z.id));
  const ids = new Set<string>();
  for (const f of layout.fixtures) {
    if (ids.has(f.id)) problems.push(`Duplicate fixture id ${f.id}`);
    ids.add(f.id);
    if (!zoneIds.has(f.zoneId)) problems.push(`${f.label} is in an unknown zone`);
    if (f.x < 0 || f.y < 0 || f.x + f.w > 100 || f.y + f.h > 100) problems.push(`${f.label} is outside the floor`);
  }
  return problems;
}

/** Zone that contains a point — used when a fixture is dragged to a new spot. */
export function zoneAt(layout: ShopLayout, x: number, y: number): LayoutZone | undefined {
  return layout.zones.find((z) => z.kind !== 'entrance' && x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
}
