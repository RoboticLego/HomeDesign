import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { designerStanding } from '../auth/access';
import { rateLimit } from '../auth/rateLimit';
import { requireVerifiedUser, type SessionUser } from '../auth/session';
import { getObject, putObject } from '../storage';
import { HttpError, idParam, parse, uuid } from '../validate';

// Uploads go through the API (not presigned URLs) so every download can be
// permission-checked and nothing user-supplied is ever served as HTML/SVG.

export const files = Router();

type Kind = 'floorplan' | 'photo' | 'attachment' | 'voice';

const MB = 1024 * 1024;
const RULES: Record<Kind, { types: string[]; maxBytes: number }> = {
  floorplan: { types: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'], maxBytes: 15 * MB },
  photo: { types: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 10 * MB },
  attachment: { types: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'], maxBytes: 15 * MB },
  voice: { types: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'], maxBytes: 15 * MB },
};

/** Content type from the file's first bytes; the browser's claim is not trusted. */
export function sniff(buf: Buffer): string | null {
  const at = (o: number, s: string) => buf.subarray(o, o + s.length).toString('latin1') === s;
  if (buf[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, '%PDF-')) return 'application/pdf';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(4, 'ftyp')) return 'audio/mp4'; // Safari voice recordings (m4a)
  if (at(0, 'ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}

const UploadQuery = z.object({
  kind: z.enum(['floorplan', 'photo', 'attachment', 'voice']),
  shopId: uuid.optional(),
  briefId: uuid.optional(),
  name: z.string().max(200).optional(),
});

/** Where an upload belongs, and whether the caller may put it there. */
async function checkUploadScope(user: SessionUser, q: z.infer<typeof UploadQuery>) {
  if (q.kind === 'floorplan' || q.kind === 'photo') {
    if (!q.shopId) throw new HttpError(400, 'shopId is required');
    const { rows } = await query(`SELECT owner_id FROM shops WHERE id = $1`, [q.shopId]);
    if (!rows[0] || (rows[0].owner_id !== user.id && user.role !== 'admin')) throw new HttpError(404, 'Shop not found');
    return { shopId: q.shopId, briefId: null };
  }
  // Attachments and voice notes are linked to a note when it's posted; the
  // thread permission is checked there.
  if (!q.briefId) throw new HttpError(400, 'briefId is required');
  return { shopId: null, briefId: q.briefId };
}

files.post(
  '/',
  express.raw({ type: () => true, limit: 16 * MB }),
  async (req, res) => {
    const user = requireVerifiedUser(req);
    rateLimit(`upload:${user.id}`, 60, 10 * 60_000);
    const q = parse(UploadQuery, req.query);
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, 'The file is empty');

    const rule = RULES[q.kind];
    const type = sniff(body);
    if (!type || !rule.types.includes(type)) {
      throw new HttpError(415, q.kind === 'voice' ? 'That audio format is not supported' : 'Upload a PNG, JPEG or WebP image' + (rule.types.includes('application/pdf') ? ', or a PDF' : ''));
    }
    if (body.length > rule.maxBytes) throw new HttpError(413, `Files of this kind can be at most ${rule.maxBytes / MB} MB`);

    const scope = await checkUploadScope(user, q);
    const id = randomUUID();
    const key = `${q.kind}/${new Date().toISOString().slice(0, 7)}/${id}`;
    await putObject(key, body, type);
    const name = q.name?.replace(/[^\w .()-]/g, '_').slice(0, 120) || null;
    const { rows } = await query(
      `INSERT INTO files (id, owner_id, shop_id, brief_id, kind, storage_key, content_type, size_bytes, original_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, kind, content_type, size_bytes, original_name, created_at`,
      [id, user.id, scope.shopId, scope.briefId, q.kind, key, type, body.length, name]
    );
    res.status(201).json({ ...rows[0], url: `/api/files/${id}` });
  }
);

/** May this user download this file? */
async function canRead(user: SessionUser, f: any): Promise<boolean> {
  if (user.role === 'admin' || f.owner_id === user.id) return true;

  if (f.shop_id) {
    const { rows } = await query(`SELECT owner_id FROM shops WHERE id = $1`, [f.shop_id]);
    if (rows[0]?.owner_id === user.id) return true;
    if (user.role !== 'designer') return false;
    // Designers see a shop's floorplans/photos while it has an open brief,
    // or for briefs they've sent a proposal to.
    if (!(await designerStanding(user.id)).canWork) return false;
    const { rowCount } = await query(
      `SELECT 1 FROM briefs b
        WHERE b.shop_id = $1
          AND (b.status = 'open' OR EXISTS (SELECT 1 FROM proposals p WHERE p.brief_id = b.id AND p.designer_id = $2))
        LIMIT 1`,
      [f.shop_id, user.id]
    );
    return rowCount === 1;
  }

  // Note attachments: the two people in that thread.
  const { rowCount } = await query(
    `SELECT 1 FROM notes n JOIN briefs b ON b.id = n.brief_id JOIN shops s ON s.id = b.shop_id
      WHERE (n.file_id = $1 OR n.audio_file_id = $1) AND (n.designer_id = $2 OR s.owner_id = $2)
      LIMIT 1`,
    [f.id, user.id]
  );
  return rowCount === 1;
}

files.get('/:id', async (req, res) => {
  const user = requireVerifiedUser(req);
  const { rows } = await query(`SELECT * FROM files WHERE id = $1`, [idParam(req)]);
  const f = rows[0];
  if (!f || !(await canRead(user, f))) throw new HttpError(404, 'File not found');

  const obj = await getObject(f.storage_key);
  res.setHeader('Content-Type', f.content_type);
  if (obj.contentLength) res.setHeader('Content-Length', String(obj.contentLength));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=300');
  const fname = (f.original_name ?? `${f.kind}-${f.id.slice(0, 8)}`).replace(/"/g, '');
  res.setHeader('Content-Disposition', `inline; filename="${fname}"`);
  obj.body.pipe(res);
});

// Shop gallery (owner) — designers get photos through the brief.
export async function shopFiles(shopId: string, kind: Kind) {
  const { rows } = await query(
    `SELECT id, kind, content_type, size_bytes, original_name, created_at FROM files
      WHERE shop_id = $1 AND kind = $2 ORDER BY created_at`,
    [shopId, kind]
  );
  return rows.map((r) => ({ ...r, url: `/api/files/${r.id}` }));
}

files.delete('/:id', async (req, res) => {
  const user = requireVerifiedUser(req);
  const { rowCount } = await query(
    `DELETE FROM files WHERE id = $1 AND owner_id = $2 AND kind IN ('photo', 'floorplan')`,
    [idParam(req), user.id]
  );
  if (!rowCount) throw new HttpError(404, 'File not found');
  // The object stays in storage; a periodic sweep can remove orphans.
  res.json({ ok: true });
});

export function fileIdFromUrl(url: string | null | undefined): string | null {
  const m = url?.match(/^\/api\/files\/([0-9a-f-]{36})$/);
  return m ? m[1] : null;
}
