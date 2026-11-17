import { Router, type Request } from 'express';
import { z } from 'zod';
import { validateLayout, type SensorNode, type SpaceConfigInput } from '@shopdesign/engine';
import { pool, query } from '../db';
import { appUrl, sendMail } from '../mailer';
import { LIVE_SUBSCRIPTION, loadBriefFor, PRIORITY_PLANS, requireProposalAllowance, requireShopOwner, requireWorkingDesigner } from '../auth/access';
import { requireRole, requireVerifiedUser } from '../auth/session';
import { buildDevicePlan, buildShopDesignPlan, productFromRow } from '../devicePlan';
import { MerchandisingSchema, RetailOptionsSchema, SensorNodeSchema, ShopLayoutSchema, SpaceConfigSchema } from '../schemas';
import { HttpError, idParam, parse, uuid } from '../validate';
import { fileIdFromUrl, shopFiles } from './files';

export const briefs = Router();

/** Email is a courtesy here; a mail outage must not undo the action. */
function notify(to: string | undefined, subject: string, text: string) {
  if (!to) return;
  sendMail(to, subject, text).catch((err) => console.error('[mail] notification failed', err?.message ?? err));
}

const BriefFields = z.object({
  title: z.string().trim().min(1).max(160),
  goals: z.string().trim().max(5000).optional(),
  budgetUsd: z.number().nonnegative().max(100_000_000).optional(),
  // A brief's floorplan must be an uploaded file, never an inline data URL or outside link.
  spaceConfig: SpaceConfigSchema.refine(
    (c) => c.dimensions.floorplanImageUrl === null || fileIdFromUrl(c.dimensions.floorplanImageUrl) !== null,
    { message: 'Upload the floorplan instead of linking it', path: ['dimensions', 'floorplanImageUrl'] }
  ),
});

/** The floorplan must be a file from this brief's shop. */
async function checkFloorplan(shopId: string, url: string | null) {
  const id = fileIdFromUrl(url);
  if (!id) return;
  const { rowCount } = await query(`SELECT 1 FROM files WHERE id = $1 AND shop_id = $2 AND kind = 'floorplan'`, [id, shopId]);
  if (!rowCount) throw new HttpError(400, 'Floorplan file not found for this shop');
}

// ------------------------------------------------------------------ retailer: create & manage

briefs.post('/', async (req, res) => {
  const b = parse(BriefFields.extend({ shopId: uuid, publish: z.boolean().default(false) }), req.body);
  await requireShopOwner(req, b.shopId);
  await checkFloorplan(b.shopId, b.spaceConfig.dimensions.floorplanImageUrl);
  const { rows } = await query(
    `INSERT INTO briefs (shop_id, title, goals, budget_usd, space_config, status)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [b.shopId, b.title, b.goals, b.budgetUsd, b.spaceConfig, b.publish ? 'open' : 'draft']
  );
  res.status(201).json(rows[0]);
});

briefs.patch('/:id', async (req, res) => {
  const { brief, as } = await loadBriefFor(req, idParam(req));
  if (as !== 'owner') throw new HttpError(403, 'Only the shop owner can edit this brief');
  if (!['draft', 'open'].includes(brief.status)) throw new HttpError(409, 'This brief can no longer be edited');
  const b = parse(BriefFields.partial(), req.body);
  if (b.spaceConfig) await checkFloorplan(brief.shop_id, b.spaceConfig.dimensions.floorplanImageUrl);
  const { rows } = await query(
    `UPDATE briefs SET title = coalesce($2, title), goals = coalesce($3, goals),
            budget_usd = coalesce($4, budget_usd), space_config = coalesce($5, space_config), updated_at = now()
      WHERE id = $1 RETURNING *`,
    [brief.id, b.title, b.goals, b.budgetUsd, b.spaceConfig]
  );
  res.json(rows[0]);
});

// draft ⇄ open → closed. "in_progress" is only reached by accepting a proposal.
const TRANSITIONS: Record<string, string[]> = { draft: ['open', 'closed'], open: ['draft', 'closed'], in_progress: ['closed'] };

briefs.patch('/:id/status', async (req, res) => {
  const { brief, as } = await loadBriefFor(req, idParam(req));
  if (as !== 'owner') throw new HttpError(403, 'Only the shop owner can change this brief');
  const { status } = parse(z.object({ status: z.enum(['draft', 'open', 'closed']) }), req.body);
  if (!TRANSITIONS[brief.status]?.includes(status)) {
    throw new HttpError(409, `A ${brief.status.replace('_', ' ')} brief can't be moved to ${status}`);
  }
  const { rows } = await query(`UPDATE briefs SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`, [brief.id, status]);
  res.json(rows[0]);
});

// ------------------------------------------------------------------ listing

// Retailer: my briefs (all statuses). Designer: the open brief board. Admin: everything.
briefs.get('/', async (req, res) => {
  const user = requireVerifiedUser(req);
  if (user.role === 'retailer') {
    const { rows } = await query(
      `SELECT b.id, b.shop_id, b.title, b.goals, b.budget_usd, b.status, b.created_at, b.updated_at,
              s.name AS shop_name, s.shop_type,
              (SELECT count(*)::int FROM proposals p WHERE p.brief_id = b.id AND p.status <> 'withdrawn') AS proposal_count
         FROM briefs b JOIN shops s ON s.id = b.shop_id
        WHERE s.owner_id = $1
        ORDER BY b.updated_at DESC LIMIT 200`,
      [user.id]
    );
    return void res.json(rows);
  }
  if (user.role === 'designer') await requireWorkingDesigner(req);
  const { rows } = await query(
    `SELECT b.id, b.title, b.goals, b.budget_usd, b.status, b.created_at,
            s.shop_type, s.area_sqm,
            (b.space_config->>'spaceType') AS space_type,
            (SELECT count(*)::int FROM products pr WHERE pr.shop_id = b.shop_id) AS product_count,
            (SELECT count(*)::int FROM proposals p WHERE p.brief_id = b.id AND p.status <> 'withdrawn') AS proposal_count,
            (SELECT p.id FROM proposals p WHERE p.brief_id = b.id AND p.designer_id = $1) AS my_proposal_id
       FROM briefs b JOIN shops s ON s.id = b.shop_id
      WHERE ($2::boolean OR b.status = 'open')
      ORDER BY b.created_at DESC LIMIT 200`,
    [user.id, user.role === 'admin']
  );
  res.json(rows);
});

async function productsFor(shopId: string) {
  const { rows } = await query(`SELECT * FROM products WHERE shop_id = $1 ORDER BY category, name`, [shopId]);
  return rows.map(productFromRow);
}

// One brief with its shop's catalog — what a designer works from.
briefs.get('/:id', async (req, res) => {
  const { brief, as, myProposalId } = await loadBriefFor(req, idParam(req));
  res.json({
    ...brief,
    viewer: as,
    myProposalId,
    products: await productsFor(brief.shop_id),
    photos: await shopFiles(brief.shop_id, 'photo'),
  });
});

briefs.get('/:id/device-plan', async (req, res) => {
  const { brief } = await loadBriefFor(req, idParam(req));
  res.json(buildDevicePlan(brief.space_config as SpaceConfigInput));
});

// Starter design generated from the brief and catalog. Nothing is saved.
briefs.get('/:id/design-draft', async (req, res) => {
  const { brief } = await loadBriefFor(req, idParam(req));
  res.json(buildShopDesignPlan({ config: brief.space_config, products: await productsFor(brief.shop_id) }));
});

// ------------------------------------------------------------------ proposals

const ProposalFields = z.object({
  summary: z.string().trim().min(1).max(5000),
  // Designer-edited layers; omitted -> generated from the brief and catalog.
  layout: ShopLayoutSchema.optional(),
  merchandising: MerchandisingSchema.optional(),
  retailOptions: RetailOptionsSchema.optional(),
  // Designer-adjusted node placement; omitted -> engine auto-placement.
  nodes: z.array(SensorNodeSchema).max(300).optional(),
  quoteUsd: z.number().nonnegative().max(100_000_000).optional(),
});

/** Validates the submitted layers and recomputes the plan and costs server-side. */
async function designFromBody(brief: { space_config: SpaceConfigInput; shop_id: string }, p: z.infer<typeof ProposalFields>) {
  if (p.merchandising && !p.layout) throw new HttpError(400, 'Send the layout together with its merchandising plan');
  if (p.layout) {
    const problems = validateLayout(p.layout);
    if (problems.length) throw new HttpError(400, 'Invalid layout', { problems });
  }
  const design = buildShopDesignPlan({
    config: brief.space_config,
    products: await productsFor(brief.shop_id),
    layout: p.layout,
    merchandising: p.merchandising,
    retailOptions: p.retailOptions,
    nodes: p.nodes as SensorNode[] | undefined,
  });
  const dp = design.devicePlan;
  return {
    design,
    devicePlan: { nodes: dp.nodes, bomItems: dp.bomItems, macMini: dp.macMini, rfProtocolRule: dp.rfProtocolRule, roi: dp.roi },
  };
}

briefs.post('/:id/proposals', async (req, res) => {
  const { user, brief, as } = await loadBriefFor(req, idParam(req));
  if (as !== 'designer') throw new HttpError(403, 'Only designers can send proposals');
  if (brief.status !== 'open') throw new HttpError(409, 'This brief is not open for proposals');
  await requireProposalAllowance(user.id);
  const p = parse(ProposalFields, req.body);
  const { design, devicePlan } = await designFromBody(brief, p);
  const { rows } = await query(
    `INSERT INTO proposals (brief_id, designer_id, summary, layout, merchandising, device_plan, quote_usd,
                            retail_options, costs, fixture_bom)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (brief_id, designer_id) DO NOTHING RETURNING *`,
    [brief.id, user.id, p.summary, design.layout, design.merchandising, devicePlan, p.quoteUsd,
     design.retailOptions, design.costs, JSON.stringify(design.fixtureBom)]
  );
  if (!rows[0]) throw new HttpError(409, 'You already sent a proposal for this brief — open it to revise it');

  const owner = await query(`SELECT u.email FROM shops s JOIN users u ON u.id = s.owner_id WHERE s.id = $1`, [brief.shop_id]);
  notify(owner.rows[0]?.email, `New proposal for "${brief.title}"`,
    `${user.displayName} sent a proposal for your brief "${brief.title}".\n\nReview it: ${appUrl('/shops')}`);
  res.status(201).json({ ...rows[0], categories: design.categories, warnings: design.warnings });
});

// Owner/admin: every proposal on the brief, Pro designers' first. Designer: only their own.
briefs.get('/:id/proposals', async (req, res) => {
  const { user, brief, as } = await loadBriefFor(req, idParam(req));
  const { rows } = await query(
    `SELECT p.id, p.status, p.summary, p.quote_usd, p.costs, p.created_at,
            u.display_name AS designer_name, dp.studio_name,
            EXISTS (SELECT 1 FROM designer_subscriptions s
                     WHERE s.designer_id = p.designer_id AND s.plan = ANY($3) AND ${LIVE_SUBSCRIPTION}) AS priority
       FROM proposals p JOIN users u ON u.id = p.designer_id
       LEFT JOIN designer_profiles dp ON dp.user_id = p.designer_id
      WHERE p.brief_id = $1 AND ($2::uuid IS NULL OR p.designer_id = $2)
        AND (p.status <> 'withdrawn' OR $2::uuid IS NOT NULL)
      ORDER BY priority DESC, p.created_at`,
    [brief.id, as === 'designer' ? user.id : null, PRIORITY_PLANS]
  );
  res.json(rows);
});

export const proposals = Router();

// Designer: my proposals across all briefs.
proposals.get('/mine', async (req, res) => {
  const user = requireRole(req, 'designer');
  const { rows } = await query(
    `SELECT p.id, p.brief_id, p.status, p.summary, p.quote_usd, p.costs, p.created_at,
            b.title AS brief_title, b.status AS brief_status, s.shop_type
       FROM proposals p JOIN briefs b ON b.id = p.brief_id JOIN shops s ON s.id = b.shop_id
      WHERE p.designer_id = $1 ORDER BY p.created_at DESC`,
    [user.id]
  );
  res.json(rows);
});

/** A proposal the caller may see: the designer who wrote it, the shop owner, or an admin. */
async function loadProposalFor(req: Request, id: string) {
  const user = requireVerifiedUser(req);
  const { rows } = await query(
    `SELECT p.*, u.display_name AS designer_name, u.email AS designer_email, dp.studio_name,
            b.title AS brief_title, b.status AS brief_status, b.space_config, b.shop_id,
            s.owner_id, s.name AS shop_name, o.email AS owner_email
       FROM proposals p
       JOIN users u ON u.id = p.designer_id
       LEFT JOIN designer_profiles dp ON dp.user_id = p.designer_id
       JOIN briefs b ON b.id = p.brief_id
       JOIN shops s ON s.id = b.shop_id
       JOIN users o ON o.id = s.owner_id
      WHERE p.id = $1`,
    [id]
  );
  const p = rows[0];
  const as = !p ? null : user.role === 'admin' ? 'admin' : p.owner_id === user.id ? 'owner' : p.designer_id === user.id ? 'designer' : null;
  if (!p || !as) throw new HttpError(404, 'Proposal not found');
  return { user, p, as };
}

function publicProposal(p: Record<string, unknown>) {
  const { designer_email: _d, owner_email: _o, owner_id: _w, ...rest } = p;
  return rest;
}

// Full proposal with all three layers — what the retailer reviews.
proposals.get('/:id', async (req, res) => {
  const { p, as } = await loadProposalFor(req, idParam(req));
  res.json({ ...publicProposal(p), viewer: as, products: await productsFor(p.shop_id) });
});

// Designer revises a proposal that hasn't been decided yet.
proposals.put('/:id', async (req, res) => {
  const { p, as } = await loadProposalFor(req, idParam(req));
  if (as !== 'designer') throw new HttpError(403, 'Only the designer can revise this proposal');
  await requireWorkingDesigner(req);
  if (p.status !== 'submitted' || p.brief_status !== 'open') throw new HttpError(409, 'This proposal can no longer be changed');
  const body = parse(ProposalFields, req.body);
  const { design, devicePlan } = await designFromBody(p, body);
  const { rows } = await query(
    `UPDATE proposals SET summary = $2, layout = $3, merchandising = $4, device_plan = $5, quote_usd = $6,
            retail_options = $7, costs = $8, fixture_bom = $9
      WHERE id = $1 AND status = 'submitted' RETURNING *`,
    [p.id, body.summary, design.layout, design.merchandising, devicePlan, body.quoteUsd,
     design.retailOptions, design.costs, JSON.stringify(design.fixtureBom)]
  );
  if (!rows[0]) throw new HttpError(409, 'This proposal can no longer be changed');
  res.json({ ...rows[0], categories: design.categories, warnings: design.warnings });
});

proposals.post('/:id/withdraw', async (req, res) => {
  const { p, as } = await loadProposalFor(req, idParam(req));
  if (as !== 'designer') throw new HttpError(403, 'Only the designer can withdraw this proposal');
  const { rowCount } = await query(`UPDATE proposals SET status = 'withdrawn' WHERE id = $1 AND status = 'submitted'`, [p.id]);
  if (!rowCount) throw new HttpError(409, 'Only proposals waiting for a decision can be withdrawn');
  res.json({ ok: true });
});

proposals.post('/:id/reject', async (req, res) => {
  const { p, as } = await loadProposalFor(req, idParam(req));
  if (as !== 'owner') throw new HttpError(403, 'Only the shop owner can decide on this proposal');
  const { reason } = parse(z.object({ reason: z.string().trim().max(2000).optional() }), req.body ?? {});
  const { rowCount } = await query(`UPDATE proposals SET status = 'rejected' WHERE id = $1 AND status = 'submitted'`, [p.id]);
  if (!rowCount) throw new HttpError(409, 'This proposal has already been decided');
  notify(p.designer_email, `Your proposal for "${p.brief_title}"`,
    `The retailer decided not to go ahead with your proposal for "${p.brief_title}".${reason ? `\n\nTheir note: ${reason}` : ''}`);
  res.json({ ok: true });
});

// Retailer accepts a proposal: brief moves to in_progress, other proposals are
// rejected, and the proposal's device plan becomes the shop's planned devices.
proposals.post('/:id/accept', async (req, res) => {
  const { p, as } = await loadProposalFor(req, idParam(req));
  if (as !== 'owner') throw new HttpError(403, 'Only the shop owner can accept this proposal');
  const client = await pool.connect();
  let others: { email: string }[] = [];
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ brief_id: string; shop_id: string; device_plan: { nodes?: SensorNode[] } }>(
      `SELECT p.brief_id, b.shop_id, p.device_plan
         FROM proposals p JOIN briefs b ON b.id = p.brief_id
        WHERE p.id = $1 AND p.status = 'submitted' AND b.status = 'open'
        FOR UPDATE OF p, b`,
      [p.id]
    );
    const row = rows[0];
    if (!row) throw new HttpError(409, 'Proposal not found or brief no longer open');

    await client.query(`UPDATE proposals SET status = 'accepted', accepted_at = now() WHERE id = $1`, [p.id]);
    const rejected = await client.query<{ email: string }>(
      `UPDATE proposals pr SET status = 'rejected' FROM users u
        WHERE pr.brief_id = $1 AND pr.id <> $2 AND pr.status = 'submitted' AND u.id = pr.designer_id
        RETURNING u.email`,
      [row.brief_id, p.id]
    );
    others = rejected.rows;
    await client.query(`UPDATE briefs SET status = 'in_progress', updated_at = now() WHERE id = $1`, [row.brief_id]);

    for (const n of row.device_plan.nodes ?? []) {
      await client.query(
        `INSERT INTO devices (shop_id, proposal_id, node_id, role, label, hardware_stack, protocol, x_percent, y_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (shop_id, node_id) DO UPDATE SET
           proposal_id = EXCLUDED.proposal_id, role = EXCLUDED.role, label = EXCLUDED.label,
           hardware_stack = EXCLUDED.hardware_stack, protocol = EXCLUDED.protocol,
           x_percent = EXCLUDED.x_percent, y_percent = EXCLUDED.y_percent, status = 'planned',
           provisioned_at = NULL, provisioned_by = NULL, status_changed_at = now()`,
        [row.shop_id, p.id, n.id, n.role, n.label, n.hardwareStack, n.protocol, n.xPercent, n.yPercent]
      );
    }
    // Devices from an earlier design that this one doesn't use.
    await client.query(
      `UPDATE devices SET status = 'retired', status_changed_at = now()
        WHERE shop_id = $1 AND proposal_id IS DISTINCT FROM $2 AND status <> 'retired'`,
      [row.shop_id, p.id]
    );
    await client.query('COMMIT');
    res.json({ accepted: p.id, briefId: row.brief_id, devicesPlanned: row.device_plan.nodes?.length ?? 0 });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  notify(p.designer_email, `Your proposal for "${p.brief_title}" was accepted`,
    `Good news — ${p.shop_name} accepted your proposal for "${p.brief_title}". The shop address is now visible on the brief.`);
  for (const o of others) {
    notify(o.email, `Update on "${p.brief_title}"`, `The retailer chose another proposal for "${p.brief_title}". Thank you for taking part.`);
  }
});
