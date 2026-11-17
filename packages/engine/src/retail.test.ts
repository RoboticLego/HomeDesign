import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignMerchandising,
  buildShopDesign,
  FIXTURE_SPECS,
  inferTemperature,
  normalizeFixtureNeed,
  parseCsvRows,
  parseProductCsv,
  summarizeCategories,
  validateLayout,
} from './retail';
import { SAMPLE_CAFE_CSV, SAMPLE_GROCERY_CSV } from './samples';
import type { SpaceConfigInput } from './types';

const config: SpaceConfigInput = {
  id: 't',
  projectName: 'Test Shop',
  spaceType: 'Speciality grocer',
  dimensions: { areaSqm: 120, ceilingHeightM: 3, layoutType: 'open-plan', seatingCapacity: 0, floorplanImageUrl: null },
  intents: { tableOccupancy: false, queueForecasting: true, adaptiveAtmosphere: true, equipmentHealth: false },
  targets: { dailyFootfall: 400, peakWindow: '12:00–2:30 PM Lunch & Afternoon Laptops', staffCount: 3 },
  surroundings: { streetGlassGlare: false, denseWifiCongestion: false, noisyStreetTraffic: false, quietResidential: false },
  design: { interiorStyle: 'Warm Japandi', materialNotes: 'oak', lightingFixture: 'Recessed studio downlights', concealmentPreference: 'Ceiling canopy' },
};

describe('CSV import', () => {
  it('handles quotes, embedded commas and CRLF', () => {
    assert.deepEqual(parseCsvRows('a,b\r\n"x, y","say ""hi"""\r\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  });

  it('maps header aliases and parses numbers', () => {
    const r = parseProductCsv('Product Name,Department,RRP,Units per month,Top seller\nOat milk,Dairy,"$3.50",1200,yes\n');
    assert.equal(r.errors.length, 0);
    assert.deepEqual(r.products[0], { name: 'Oat milk', category: 'Dairy', unitPriceUsd: 3.5, monthlyUnits: 1200, isBestSeller: true });
  });

  it('reports rows with missing fields and a missing header', () => {
    const r = parseProductCsv('name,category\nA,\n,B\nC,D\n');
    assert.equal(r.products.length, 1);
    assert.deepEqual(r.errors.map((e) => e.line), [2, 3]);
    assert.match(parseProductCsv('sku,price\n1,2').errors[0].message, /name.*category/);
  });

  it('parses the sample catalogs cleanly', () => {
    assert.equal(parseProductCsv(SAMPLE_CAFE_CSV).errors.length, 0);
    assert.equal(parseProductCsv(SAMPLE_GROCERY_CSV).products.length, 16);
  });
});

describe('catalog analysis', () => {
  it('normalises free-text fixture needs', () => {
    assert.equal(normalizeFixtureNeed('Fridge'), 'chiller');
    assert.equal(normalizeFixtureNeed('hanging rail'), 'hanging-rail');
    assert.equal(normalizeFixtureNeed('till'), 'checkout');
    assert.equal(normalizeFixtureNeed('mystery'), null);
  });

  it('infers temperature from fixture or wording', () => {
    assert.equal(inferTemperature({ name: 'Greek yoghurt', category: 'Dairy' }), 'chilled');
    assert.equal(inferTemperature({ name: 'Pistachio gelato', category: 'Desserts' }), 'frozen');
    assert.equal(inferTemperature({ name: 'Rice', category: 'Pantry', fixtureNeed: 'fridge' }), 'chilled');
    assert.equal(inferTemperature({ name: 'Rice', category: 'Pantry' }), 'ambient');
  });

  it('never puts a cold range on an ambient fixture even if the CSV says so', () => {
    const [c] = summarizeCategories([{ name: 'Milk', category: 'Dairy', fixtureNeed: 'shelf' }]);
    assert.equal(c.temperature, 'chilled');
    assert.equal(c.fixtureType, 'chiller');
    assert.equal(c.role, 'cold');
  });

  it('classifies hero, impulse and core ranges', () => {
    const cats = summarizeCategories(parseProductCsv(SAMPLE_GROCERY_CSV).products);
    const role = (n: string) => cats.find((c) => c.category === n)!.role;
    assert.equal(role('Wine'), 'hero');
    assert.equal(role('Treats'), 'impulse');
    assert.equal(role('Pantry'), 'hero'); // best seller with >15% revenue share
    assert.equal(role('Frozen'), 'cold');
  });
});

describe('shop design', () => {
  const products = parseProductCsv(SAMPLE_GROCERY_CSV).products;
  const design = buildShopDesign({ config, products });

  it('places every category on a temperature-compatible fixture', () => {
    assert.deepEqual(design.merchandising.unassigned, []);
    const fixtures = new Map(design.layout.fixtures.map((f) => [f.id, f]));
    const cats = new Map(design.categories.map((c) => [c.category, c]));
    for (const a of design.merchandising.assignments) {
      const f = fixtures.get(a.fixtureId)!;
      assert.equal(FIXTURE_SPECS[f.type].temperature, cats.get(a.category)!.temperature, `${a.category} on ${f.type}`);
    }
  });

  it('puts hero ranges on the power wall and impulse at the till', () => {
    const zoneOf = (cat: string) => {
      const a = design.merchandising.assignments.find((x) => x.category === cat)!;
      const f = design.layout.fixtures.find((x) => x.id === a.fixtureId)!;
      return design.layout.zones.find((z) => z.id === f.zoneId)!.kind;
    };
    assert.equal(zoneOf('Wine'), 'feature');
    assert.equal(zoneOf('Treats'), 'checkout');
    assert.equal(zoneOf('Dairy'), 'destination');
  });

  it('produces a valid layout', () => {
    assert.deepEqual(validateLayout(design.layout), []);
  });

  it('puts "checkout" products on the existing till instead of building a second one', () => {
    assert.equal(design.layout.fixtures.filter((f) => f.type === 'checkout').length, 1);
  });

  it('keeps fixtures clear of the zone name labels', () => {
    for (const f of design.layout.fixtures) {
      const z = design.layout.zones.find((zz) => zz.id === f.zoneId)!;
      assert.ok(f.y >= z.y + 3.5, `${f.label} covers the ${z.name} label`);
    }
  });

  it('adds product-driven devices and costs them', () => {
    const roles = new Set(design.devicePlan.nodes.map((n) => n.role));
    assert.ok(roles.has('chiller-temp'), 'cold chain');
    assert.ok(roles.has('shelf-weight'), 'stock monitoring');
    assert.ok(roles.has('people-counter'), 'heatmap');
    assert.ok(roles.has('lighting-control'), 'lighting');
    const coldFixtures = design.layout.fixtures.filter((f) => FIXTURE_SPECS[f.type].temperature !== 'ambient').length;
    assert.equal(design.devicePlan.nodes.filter((n) => n.role === 'chiller-temp').length, coldFixtures);
    assert.ok(design.devicePlan.bomItems.some((b) => b.sku === 'DS18B20-REED-KIT'));
    assert.ok(design.devicePlan.roi.monthlyRetailGainUsd > 0);
  });

  it('totals fixtures, devices and installation', () => {
    const { costs } = design;
    assert.ok(costs.fixturesUsd > 0 && costs.devicesUsd > 0);
    assert.equal(costs.totalUsd, Math.round((costs.fixturesUsd + costs.fixtureInstallUsd + costs.devicesUsd + costs.deviceInstallUsd) * 100) / 100);
  });

  it('costs e-ink labels per placed SKU only when switched on', () => {
    const withEsl = buildShopDesign({ config, products, retailOptions: { electronicShelfLabels: true } });
    const esl = withEsl.devicePlan.bomItems.find((b) => b.sku === 'ESL-EINK-29')!;
    assert.equal(esl.quantity, products.length);
    assert.ok(!design.devicePlan.bomItems.some((b) => b.sku === 'ESL-EINK-29'));
  });

  it('re-assigns merchandising after a designer removes a fixture', () => {
    const chillers = design.layout.fixtures.filter((f) => f.type === 'chiller');
    const edited = { ...design.layout, fixtures: design.layout.fixtures.filter((f) => f.id !== chillers[0].id) };
    const plan = assignMerchandising(edited, design.categories);
    assert.ok(!plan.assignments.some((a) => a.fixtureId === chillers[0].id));
    if (chillers.length > 1) assert.ok(!plan.unassigned.includes('Dairy'));
  });

  it('reports a cold range with nowhere to go', () => {
    const noCold = { ...design.layout, fixtures: design.layout.fixtures.filter((f) => FIXTURE_SPECS[f.type].temperature === 'ambient') };
    const plan = assignMerchandising(noCold, design.categories);
    assert.ok(plan.unassigned.includes('Frozen'));
  });

  it('still produces a starter layout with no catalog', () => {
    const empty = buildShopDesign({ config, products: [] });
    assert.ok(empty.layout.fixtures.length >= 3);
    assert.equal(empty.merchandising.assignments.length, 0);
    assert.equal(empty.devicePlan.roi.monthlyRetailGainUsd, 0);
  });
});
