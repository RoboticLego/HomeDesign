import {
  buildCalculationResult,
  generateDockerComposeYaml,
  generateEsphomeYaml,
  type SensorNode,
  type SpaceConfigInput,
} from '@shopdesign/engine';

/** Full device/AI deployment plan for a space: nodes, BOM, hub spec, ROI and edge configs. */
export function buildDevicePlan(config: SpaceConfigInput, customNodes?: SensorNode[]) {
  const result = buildCalculationResult(config, customNodes);
  const edgeNodes = result.nodes.filter((n) => n.role !== 'mac-mini-hub');
  return {
    ...result,
    edgeConfig: {
      hubDockerCompose: generateDockerComposeYaml(config, result.macMini),
      esphome: Object.fromEntries(
        edgeNodes.map((n) => [n.id, generateEsphomeYaml(n, result.rfProtocolRule.primaryProtocol)])
      ),
    },
  };
}
