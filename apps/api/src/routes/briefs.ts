import { Router } from 'express';
import { z } from 'zod';
import type { SensorNode, SpaceConfigInput } from '@shopdesign/engine';
import { pool, query } from '../db';
import { validateLayout } from '@shopdesign/engine';
import { buildDevicePlan, buildShopDesignPlan, productFromRow } from '../devicePlan';
import { MerchandisingSchema, RetailOptionsSchema, SensorNodeSchema, ShopLayoutSchema, SpaceConfigSchema } from '../schemas';
import { HttpError, idParam, parse, uuid } from '../validate';

// TODO(auth): enforce ownership (retailer owns shop) and active designer subscription.
export const briefs = Router();

const NewBrief = z.object({
  shopId: uuid,
  title: z.string().min(1),
  goals: z.string().optional(),
  budgetUsd: z.number().nonnegative().optional(),
  spaceConfig: SpaceConfigSchema,
});

briefs.post('/', async (req, res) => {
  const b = parse(NewBrief, req.body);
  const { rows } = await query(
    `INSERT INTO briefs (shop_id, title, goals, budget_usd, space_config)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [b.shopId, b.title, b.goals, b.budgetUsd, b.spaceConfig]
  );
  res.status(201).json(rows[0]);
});

// Brief board — designers browse open briefs.
briefs.get('/', async (req, res) => {
  const status = parse(
    z.enum(['draft', 'open', 'in_progress', 'closed']).default('open'),
    req.query.status
  );
  const { rows } = await query(
    `SELECT b.*, s.name AS shop_name, s.shop_type, s.area_sqm,
            (SELECT count(*)::int FROM proposals p WHERE p.brief_id = b.id) AS proposal_count
       FROM briefs b JOIN shops s ON s.id = b.shop_id
      WHERE b.status = $1
      ORDER BY b.created_at DESC
      LIMIT 100`,
    [status]
  );
  res.json(rows);
});

briefs.get('/:id', async (req, res) => {
  const { rows } = await query(`SELECT * FROM briefs WHERE id = $1`, [idParam(req)]);
  if (!rows[0]) throw new HttpError(404, 'Brief not found');
  res.json(rows[0]);
});

briefs.patch('/:id/status', async (req, res) => {
  const { status } = parse(
    z.object({ status: z.enum(['draft', 'open', 'in_progress', 'closed']) }),
    req.body
  );
  const { rows } = await query(
    `UPDATE briefs SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
    [idParam(req), status]
  );
  if (!rows[0]) throw new HttpError(404, 'Brief not found');
  res.json(rows[0]);
});

// Baseline device/AI plan generated from the retailer's brief.
briefs.get('/:id/device-plan', async (req, res) => {
  const { rows } = await query<{ space_config: SpaceConfigInput }>(
    `SELECT space_config FROM briefs WHERE id = $1`,
    [idParam(req)]
  );
  if (!rows[0]) throw new HttpError(404, 'Brief not found');
  res.json(buildDevicePlan(rows[0].space_config));
});

async function loadBriefWithProducts(briefId: string) {
  const brief = await query<{ space_config: SpaceConfigInput; status: string; shop_id: string }>(
    `SELECT space_config, status, shop_id FROM briefs WHERE id = $1`,
    [briefId]
  );
  if (!brief.rows[0]) throw new HttpError(404, 'Brief not found');
  const products = await query(`SELECT * FROM products WHERE shop_id = $1 ORDER BY category, name`, [brief.rows[0].shop_id]);
  return { ...brief.rows[0], products: products.rows.map(productFromRow) };
}

// Starter design for designers: layout, merchandising and devices generated
// from the brief and the shop's product catalog. Nothing is saved.
briefs.get('/:id/design-draft', async (req, res) => {
  const b = await loadBriefWithProducts(idParam(req));
  res.json(buildShopDesignPlan({ config: b.space_config, products: b.products }));
});

const NewProposal = z.object({
  designerId: uuid,
  summary: z.string().min(1),
  // Designer-edited layers; omitted -> generated from the brief and catalog.
  layout: ShopLayoutSchema.optional(),
  merchandising: MerchandisingSchema.optional(),
  retailOptions: RetailOptionsSchema.optional(),
  // Designer-adjusted node placement; omitted -> engine auto-placement.
  nodes: z.array(SensorNodeSchema).optional(),
  quoteUsd: z.number().nonnegative().optional(),
});

briefs.post('/:id/proposals', async (req, res) => {
  const briefId = idParam(req);
  const p = parse(NewProposal, req.body);
  const brief = await loadBriefWithProducts(briefId);
  if (brief.status !== 'open') throw new HttpError(409, 'Brief is not open for proposals');
  if (p.merchandising && !p.layout) throw new HttpError(400, 'Send the layout together with its merchandising plan');
  if (p.layout) {
    const problems = validateLayout(p.layout);
    if (problems.length) throw new HttpError(400, 'Invalid layout', { problems });
  }

  const design = buildShopDesignPlan({
    config: brief.space_config,
    products: brief.products,
    layout: p.layout,
    merchandising: p.merchandising,
    retailOptions: p.retailOptions,
    nodes: p.nodes as SensorNode[] | undefined,
  });
  const dp = design.devicePlan;
  const devicePlan = {
    nodes: dp.nodes,
    bomItems: dp.bomItems,
    macMini: dp.macMini,
    rfProtocolRule: dp.rfProtocolRule,
    roi: dp.roi,
  };
  const { rows } = await query(
    `INSERT INTO proposals (brief_id, designer_id, summary, layout, merchandising, device_plan, quote_usd,
                            retail_options, costs, fixture_bom)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [
      briefId, p.designerId, p.summary, design.layout, design.merchandising, devicePlan, p.quoteUsd,
      design.retailOptions, design.costs, JSON.stringify(design.fixtureBom),
    ]
  );
  res.status(201).json({ ...rows[0], categories: design.categories, warnings: design.warnings });
});

briefs.get('/:id/proposals', async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, u.display_name AS designer_name
       FROM proposals p JOIN users u ON u.id = p.designer_id
      WHERE p.brief_id = $1 ORDER BY p.created_at`,
    [idParam(req)]
  );
  res.json(rows);
});

export const proposals = Router();

// Full proposal with all three layers — what the retailer reviews.
proposals.get('/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, u.display_name AS designer_name, b.title AS brief_title, b.shop_id
       FROM proposals p JOIN users u ON u.id = p.designer_id JOIN briefs b ON b.id = p.brief_id
      WHERE p.id = $1`,
    [idParam(req)]
  );
  if (!rows[0]) throw new HttpError(404, 'Proposal not found');
  res.json(rows[0]);
});

// Retailer accepts a proposal: brief moves to in_progress, other proposals are
// rejected, and the proposal's device plan becomes the shop's planned devices.
proposals.post('/:id/accept', async (req, res) => {
  const proposalId = idParam(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{
      brief_id: string;
      shop_id: string;
      device_plan: { nodes?: SensorNode[] };
    }>(
      `SELECT p.brief_id, b.shop_id, p.device_plan
         FROM proposals p JOIN briefs b ON b.id = p.brief_id
        WHERE p.id = $1 AND p.status = 'submitted' AND b.status = 'open'
        FOR UPDATE OF p, b`,
      [proposalId]
    );
    const row = rows[0];
    if (!row) throw new HttpError(409, 'Proposal not found or brief no longer open');

    await client.query(`UPDATE proposals SET status = 'accepted' WHERE id = $1`, [proposalId]);
    await client.query(
      `UPDATE proposals SET status = 'rejected' WHERE brief_id = $1 AND id <> $2 AND status = 'submitted'`,
      [row.brief_id, proposalId]
    );
    await client.query(
      `UPDATE briefs SET status = 'in_progress', updated_at = now() WHERE id = $1`,
      [row.brief_id]
    );

    for (const n of row.device_plan.nodes ?? []) {
      await client.query(
        `INSERT INTO devices (shop_id, proposal_id, node_id, role, label, hardware_stack, protocol, x_percent, y_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (shop_id, node_id) DO UPDATE SET
           proposal_id = EXCLUDED.proposal_id, role = EXCLUDED.role, label = EXCLUDED.label,
           hardware_stack = EXCLUDED.hardware_stack, protocol = EXCLUDED.protocol,
           x_percent = EXCLUDED.x_percent, y_percent = EXCLUDED.y_percent, status = 'planned'`,
        [row.shop_id, proposalId, n.id, n.role, n.label, n.hardwareStack, n.protocol, n.xPercent, n.yPercent]
      );
    }
    await client.query('COMMIT');
    res.json({ accepted: proposalId, briefId: row.brief_id, devicesPlanned: row.device_plan.nodes?.length ?? 0 });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});
