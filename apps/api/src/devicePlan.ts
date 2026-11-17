import {
  buildShopDesign,
  type ProductInput,
  type ShopDesignInput,
  buildCalculationResult,
  generateDockerComposeYaml,
  generateEsphomeYaml,
  esphomeNodes,
  type SensorNode,
  type SpaceConfigInput,
} from '@shopdesign/engine';

/** Full device/AI deployment plan for a space: nodes, BOM, hub spec, ROI and edge configs. */
export function buildDevicePlan(config: SpaceConfigInput, customNodes?: SensorNode[]) {
  const result = buildCalculationResult(config, customNodes);
  return withEdgeConfig(config, result);
}

type Plan = ReturnType<typeof buildCalculationResult>;

// The ESL access point runs OpenEPaperLink firmware, so it gets no ESPHome file.
function withEdgeConfig(config: SpaceConfigInput, result: Plan) {
  const edgeNodes = esphomeNodes(result.nodes);
  return {
    ...result,
    edgeConfig: {
      hubDockerCompose: generateDockerComposeYaml(config, result.macMini, { protocol: result.rfProtocolRule.primaryProtocol }),
      esphome: Object.fromEntries(
        edgeNodes.map((n) => [n.id, generateEsphomeYaml(n, result.rfProtocolRule.primaryProtocol)])
      ),
    },
  };
}

/** All three layers plus edge configs, for a brief's shop. */
export function buildShopDesignPlan(input: ShopDesignInput) {
  const design = buildShopDesign(input);
  return { ...design, devicePlan: withEdgeConfig(input.config, design.devicePlan) };
}

/** products table row -> engine ProductInput */
export function productFromRow(r: any): ProductInput {
  const p: ProductInput = { name: r.name, category: r.category, isBestSeller: r.is_best_seller };
  if (r.sku) p.sku = r.sku;
  if (r.unit_price_usd != null) p.unitPriceUsd = Number(r.unit_price_usd);
  if (r.monthly_units != null) p.monthlyUnits = Number(r.monthly_units);
  if (r.fixture_need) p.fixtureNeed = r.fixture_need;
  if (r.temperature) p.temperature = r.temperature;
  return p;
}
