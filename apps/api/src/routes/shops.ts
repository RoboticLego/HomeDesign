import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db';
import { inferTemperature } from '@shopdesign/engine';
import { ProductSchema } from '../schemas';
import { HttpError, idParam, parse, uuid } from '../validate';

export const shops = Router();

const NewShop = z.object({
  ownerId: uuid,
  name: z.string().min(1),
  shopType: z.string().min(1),
  address: z.string().optional(),
  areaSqm: z.number().positive().optional(),
  ceilingHeightM: z.number().positive().optional(),
  layoutType: z.enum(['open-plan', 'partitioned']).optional(),
});

shops.post('/', async (req, res) => {
  const b = parse(NewShop, req.body);
  const { rows } = await query(
    `INSERT INTO shops (owner_id, name, shop_type, address, area_sqm, ceiling_height_m, layout_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [b.ownerId, b.name, b.shopType, b.address, b.areaSqm, b.ceilingHeightM, b.layoutType]
  );
  res.status(201).json(rows[0]);
});

shops.get('/', async (req, res) => {
  const ownerId = req.query.ownerId ? parse(uuid, req.query.ownerId) : null;
  const { rows } = await query(
    `SELECT * FROM shops WHERE ($1::uuid IS NULL OR owner_id = $1) ORDER BY created_at DESC`,
    [ownerId]
  );
  res.json(rows);
});

shops.get('/:id', async (req, res) => {
  const { rows } = await query(`SELECT * FROM shops WHERE id = $1`, [idParam(req)]);
  if (!rows[0]) throw new HttpError(404, 'Shop not found');
  res.json(rows[0]);
});

const ProductList = z.array(ProductSchema).min(1).max(2000);

async function insertProducts(client: import('pg').PoolClient, shopId: string, items: z.infer<typeof ProductList>) {
  const inserted = [];
  for (const p of items) {
    const { rows } = await client.query(
      `INSERT INTO products (shop_id, sku, name, category, unit_price_usd, monthly_units, fixture_need, is_best_seller, temperature)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [shopId, p.sku, p.name, p.category, p.unitPriceUsd, p.monthlyUnits, p.fixtureNeed, p.isBestSeller, p.temperature ?? inferTemperature(p)]
    );
    inserted.push(rows[0]);
  }
  return inserted;
}

async function withTransaction<T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Add products to the catalog.
shops.post('/:id/products', async (req, res) => {
  const shopId = idParam(req);
  const items = parse(ProductList, req.body);
  res.status(201).json(await withTransaction((c) => insertProducts(c, shopId, items)));
});

// Replace the whole catalog (CSV re-import).
shops.put('/:id/products', async (req, res) => {
  const shopId = idParam(req);
  const items = parse(z.array(ProductSchema).max(2000), req.body);
  const rows = await withTransaction(async (c) => {
    await c.query(`DELETE FROM products WHERE shop_id = $1`, [shopId]);
    return insertProducts(c, shopId, items);
  });
  res.json(rows);
});

shops.get('/:id/products', async (req, res) => {
  const { rows } = await query(
    `SELECT * FROM products WHERE shop_id = $1 ORDER BY category, name`,
    [idParam(req)]
  );
  res.json(rows);
});
