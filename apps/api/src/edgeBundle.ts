import { createHash } from 'node:crypto';
import {
  esphomeNodeName,
  esphomeNodes,
  generateDockerComposeYaml,
  generateEsphomeYaml,
  type MacMiniSpec,
  type RadioProtocol,
  type SensorNode,
  type SpaceConfigInput,
} from '@shopdesign/engine';
import { query } from './db';

// The configuration a shop's hub downloads once a design is accepted:
//
//   docker-compose.yml        the hub stack (replaces the starting stack)
//   esphome/<node>.yaml       one ESPHome config per XIAO node
//   .shopdesign/design.json   which design this is, and the node list
//
// It is generated on request from the shop's most recently accepted proposal,
// so engine fixes reach hubs too. `version` is a hash of the files: the hub
// downloads again only when it changes. No secrets are included — ESPHome
// configs use !secret, and the agent writes esphome/secrets.yaml on the hub.

export interface BundleFile {
  path: string;
  content: string;
  sha256: string;
}

export interface EdgeBundle {
  version: string;
  shopId: string;
  proposalId: string;
  acceptedAt: string;
  files: BundleFile[];
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** The shop's current bundle, or null if no design has been accepted yet. */
export async function shopEdgeBundle(shopId: string): Promise<EdgeBundle | null> {
  const { rows } = await query(
    `SELECT p.id, p.device_plan, coalesce(p.accepted_at, p.created_at) AS accepted_at,
            b.id AS brief_id, b.title AS brief_title, b.space_config, s.name AS shop_name,
            u.display_name AS designer_name
       FROM proposals p
       JOIN briefs b ON b.id = p.brief_id
       JOIN shops s ON s.id = b.shop_id
       JOIN users u ON u.id = p.designer_id
      WHERE b.shop_id = $1 AND p.status = 'accepted'
      ORDER BY coalesce(p.accepted_at, p.created_at) DESC
      LIMIT 1`,
    [shopId]
  );
  const p = rows[0];
  if (!p) return null;

  const plan = p.device_plan as { nodes?: SensorNode[]; macMini?: MacMiniSpec; rfProtocolRule?: { primaryProtocol: RadioProtocol } };
  const config = p.space_config as SpaceConfigInput;
  const nodes = plan.nodes ?? [];
  const protocol = plan.rfProtocolRule?.primaryProtocol ?? 'Wi-Fi 6 (802.11ax)';
  const acceptedAt = new Date(p.accepted_at).toISOString();
  const xiao = esphomeNodes(nodes);

  const files: Omit<BundleFile, 'sha256'>[] = [];
  if (plan.macMini) {
    files.push({
      path: 'docker-compose.yml',
      content: generateDockerComposeYaml({ ...config, projectName: p.shop_name }, plan.macMini, {
        protocol,
        designRef: `"${p.brief_title}" by ${p.designer_name}, accepted ${acceptedAt.slice(0, 10)}`,
      }),
    });
  }
  for (const n of xiao) {
    files.push({
      path: `esphome/${esphomeNodeName(n)}.yaml`,
      content: `# Managed by the ShopDesign edge-agent — changes here are overwritten.\n${generateEsphomeYaml(n, protocol)}`,
    });
  }
  files.push({
    path: '.shopdesign/design.json',
    content:
      JSON.stringify(
        {
          shopId,
          shopName: p.shop_name,
          briefId: p.brief_id,
          briefTitle: p.brief_title,
          proposalId: p.id,
          designer: p.designer_name,
          acceptedAt,
          protocol,
          hub: plan.macMini ? { model: plan.macMini.model, ramGb: plan.macMini.ramGb } : null,
          nodes: nodes.map((n) => ({
            id: n.id,
            label: n.label,
            role: n.role,
            hardware: n.hardwareStack,
            protocol: n.protocol,
            position: { xPercent: n.xPercent, yPercent: n.yPercent },
            enclosure: n.enclosure,
            esphomeConfig: xiao.includes(n) ? `esphome/${esphomeNodeName(n)}.yaml` : null,
          })),
        },
        null,
        2
      ) + '\n',
  });

  const withHashes = files.map((f) => ({ ...f, sha256: sha256(f.content) }));
  const version = sha256(withHashes.map((f) => `${f.path}\0${f.sha256}`).join('\n')).slice(0, 16);
  return { version, shopId, proposalId: p.id, acceptedAt, files: withHashes };
}
