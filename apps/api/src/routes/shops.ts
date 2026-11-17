import { Router } from 'express';
import { z } from 'zod';
import { inferTemperature } from '@shopdesign/engine';
import { pool, query } from '../db';
import { requireShopOwner } from '../auth/access';
import { requireRole } from '../auth/session';
import { ProductSchema } from '../schemas';
import { shopFiles } from './files';
import { idParam, parse } from '../validate';

// Retailers manage their own shops and product catalogs. Designers read a
// shop's catalog through the brief it belongs to (GET /api/briefs/:id).
export const shops = Router();

const ShopFields = z.object({
  name: z.string().trim().min(1).max(120),
  shopType: z.string().trim().min(1).max(80),
  address: z.string().trim().max(300).optional(),
  areaSqm: z.number().positive().max(100_000).optional(),
  ceilingHeightM: z.number().positive().max(50).optional(),
  layoutType: z.enum(['open-plan', 'partitioned']).optional(),
});

shops.post('/', async (req, res) => {
  const user = requireRole(req, 'retailer');
  const b = parse(ShopFields, req.body);
  const { rows } = await query(
    `INSERT INTO shops (owner_id, name, shop_type, address, area_sqm, ceiling_height_m, layout_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [user.id, b.name, b.shopType, b.address, b.areaSqm, b.ceilingHeightM, b.layoutType]
  );
  res.status(201).json(rows[0]);
});

// Retailer: my shops with catalog and brief counts. Admin: all shops.
shops.get('/', async (req, res) => {
  const user = requireRole(req, 'retailer', 'admin');
  const { rows } = await query(
    `SELECT s.*,
            (SELECT count(*)::int FROM products p WHERE p.shop_id = s.id) AS product_count,
            (SELECT count(*)::int FROM briefs b WHERE b.shop_id = s.id) AS brief_count
       FROM shops s
      WHERE ($1::uuid IS NULL OR s.owner_id = $1)
      ORDER BY s.created_at DESC
      LIMIT 200`,
    [user.role === 'admin' ? null : user.id]
  );
  res.json(rows);
});

shops.get('/:id', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  res.json(shop);
});

shops.patch('/:id', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const b = parse(ShopFields.partial(), req.body);
  const { rows } = await query(
    `UPDATE shops SET
       name = coalesce($2, name), shop_type = coalesce($3, shop_type), address = coalesce($4, address),
       area_sqm = coalesce($5, area_sqm), ceiling_height_m = coalesce($6, ceiling_height_m),
       layout_type = coalesce($7, layout_type)
     WHERE id = $1 RETURNING *`,
    [shop.id, b.name, b.shopType, b.address, b.areaSqm, b.ceilingHeightM, b.layoutType]
  );
  res.json(rows[0]);
});

const ProductList = z.array(ProductSchema).max(2000);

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
  const { shop } = await requireShopOwner(req, idParam(req));
  const items = parse(ProductList.min(1), req.body);
  res.status(201).json(await withTransaction((c) => insertProducts(c, shop.id, items)));
});

// Replace the whole catalog (CSV re-import).
shops.put('/:id/products', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const items = parse(ProductList, req.body);
  const rows = await withTransaction(async (c) => {
    await c.query(`DELETE FROM products WHERE shop_id = $1`, [shop.id]);
    return insertProducts(c, shop.id, items);
  });
  res.json(rows);
});

shops.get('/:id/products', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  const { rows } = await query(`SELECT * FROM products WHERE shop_id = $1 ORDER BY category, name`, [shop.id]);
  res.json(rows);
});

shops.get('/:id/photos', async (req, res) => {
  const { shop } = await requireShopOwner(req, idParam(req));
  res.json(await shopFiles(shop.id, 'photo'));
});
