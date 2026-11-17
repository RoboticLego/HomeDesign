import { Router, type Request } from 'express';
import { z } from 'zod';
import { query } from '../db';
import { appUrl, sendMail } from '../mailer';
import { loadBriefFor } from '../auth/access';
import { rateLimit } from '../auth/rateLimit';
import { HttpError, idParam, parse, uuid } from '../validate';
import { transcriptionEnabled, wakeTranscriber } from '../transcription';

// Private notes thread between a brief's retailer and one designer.
// Designers can ask questions before they send a proposal; the thread
// continues through review, acceptance and installation.

export const notes = Router();

/** The thread (brief + designer) the caller is part of. */
async function loadThread(req: Request, designerIdParam?: unknown) {
  const { user, brief, as } = await loadBriefFor(req, idParam(req));
  if (as === 'designer') return { user, brief, as, designerId: user.id };
  const designerId = parse(uuid, designerIdParam);
  const { rowCount } = await query(`SELECT 1 FROM users WHERE id = $1 AND role = 'designer'`, [designerId]);
  if (!rowCount) throw new HttpError(404, 'Designer not found');
  return { user, brief, as, designerId };
}

// Retailer: one row per designer who has talked about or proposed for this brief.
notes.get('/briefs/:id/threads', async (req, res) => {
  const { user, brief, as } = await loadBriefFor(req, idParam(req));
  if (as === 'designer') throw new HttpError(403, 'Only the shop owner sees all threads');
  const { rows } = await query(
    `WITH people AS (
       SELECT designer_id FROM notes WHERE brief_id = $1
       UNION SELECT designer_id FROM proposals WHERE brief_id = $1 AND status <> 'withdrawn'
     )
     SELECT u.id AS designer_id, u.display_name, dp.studio_name,
            p.id AS proposal_id, p.status AS proposal_status,
            last.created_at AS last_at, left(coalesce(nullif(last.body, ''), CASE WHEN last.audio_file_id IS NOT NULL THEN 'Voice note' ELSE 'Attachment' END), 120) AS last_preview,
            (SELECT count(*)::int FROM notes n
              WHERE n.brief_id = $1 AND n.designer_id = u.id AND n.author_id <> $2
                AND n.created_at > coalesce((SELECT last_read_at FROM note_reads r WHERE r.brief_id = $1 AND r.designer_id = u.id AND r.user_id = $2), 'epoch')) AS unread
       FROM people JOIN users u ON u.id = people.designer_id
       LEFT JOIN designer_profiles dp ON dp.user_id = u.id
       LEFT JOIN proposals p ON p.brief_id = $1 AND p.designer_id = u.id
       LEFT JOIN LATERAL (SELECT * FROM notes n WHERE n.brief_id = $1 AND n.designer_id = u.id ORDER BY created_at DESC LIMIT 1) last ON true
      ORDER BY last.created_at DESC NULLS LAST`,
    [brief.id, user.id]
  );
  res.json(rows);
});

notes.get('/briefs/:id/notes', async (req, res) => {
  const { user, brief, designerId } = await loadThread(req, req.query.designerId);
  const { rows } = await query(
    `SELECT n.id, n.body, n.created_at, n.author_id, u.display_name AS author_name, u.role AS author_role,
            n.file_id, f.content_type AS file_type, f.original_name AS file_name,
            n.audio_file_id, n.audio_seconds, n.transcript, n.transcript_status
       FROM notes n JOIN users u ON u.id = n.author_id LEFT JOIN files f ON f.id = n.file_id
      WHERE n.brief_id = $1 AND n.designer_id = $2
      ORDER BY n.created_at
      LIMIT 500`,
    [brief.id, designerId]
  );
  await query(
    `INSERT INTO note_reads (brief_id, designer_id, user_id) VALUES ($1, $2, $3)
     ON CONFLICT (brief_id, designer_id, user_id) DO UPDATE SET last_read_at = now()`,
    [brief.id, designerId, user.id]
  );
  res.json(
    rows.map((r) => ({
      ...r,
      mine: r.author_id === user.id,
      fileUrl: r.file_id ? `/api/files/${r.file_id}` : null,
      audioUrl: r.audio_file_id ? `/api/files/${r.audio_file_id}` : null,
    }))
  );
});

const NewNote = z
  .object({
    designerId: uuid.optional(),
    body: z.string().trim().max(5000).default(''),
    fileId: uuid.optional(),
    audioFileId: uuid.optional(),
    audioSeconds: z.number().positive().max(900).optional(),
  })
  .refine((n) => n.body || n.fileId || n.audioFileId, { message: 'Write something, attach a file or record a voice note' });

/** The uploaded file must be the poster's own, of the right kind, for this brief, and unused. */
async function claimFile(fileId: string, userId: string, briefId: string, kind: 'attachment' | 'voice') {
  const { rowCount } = await query(
    `SELECT 1 FROM files f WHERE f.id = $1 AND f.owner_id = $2 AND f.brief_id = $3 AND f.kind = $4
        AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.file_id = f.id OR n.audio_file_id = f.id)`,
    [fileId, userId, briefId, kind]
  );
  if (!rowCount) throw new HttpError(400, kind === 'voice' ? 'Voice recording not found' : 'Attachment not found');
}

notes.post('/briefs/:id/notes', async (req, res) => {
  const b = parse(NewNote, req.body);
  const { user, brief, as, designerId } = await loadThread(req, b.designerId);
  rateLimit(`notes:${user.id}`, 60, 10 * 60_000);
  if (b.fileId) await claimFile(b.fileId, user.id, brief.id, 'attachment');
  if (b.audioFileId) await claimFile(b.audioFileId, user.id, brief.id, 'voice');

  // Is the other side caught up? Only then email them (avoid one email per message).
  const other = as === 'designer'
    ? await query(`SELECT u.id, u.email FROM shops s JOIN users u ON u.id = s.owner_id WHERE s.id = $1`, [brief.shop_id])
    : await query(`SELECT id, email FROM users WHERE id = $1`, [designerId]);
  const recipient = other.rows[0];
  const pending = await query(
    `SELECT count(*)::int AS n FROM notes n
      WHERE n.brief_id = $1 AND n.designer_id = $2 AND n.author_id <> $3
        AND n.created_at > coalesce((SELECT last_read_at FROM note_reads r WHERE r.brief_id = $1 AND r.designer_id = $2 AND r.user_id = $3), 'epoch')`,
    [brief.id, designerId, recipient?.id]
  );

  const { rows } = await query(
    `INSERT INTO notes (brief_id, designer_id, author_id, body, file_id, audio_file_id, audio_seconds, transcript_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, created_at, transcript_status`,
    [brief.id, designerId, user.id, b.body, b.fileId ?? null, b.audioFileId ?? null, b.audioSeconds ?? null,
     b.audioFileId ? (transcriptionEnabled() ? 'pending' : null) : null]
  );
  if (b.audioFileId) wakeTranscriber();
  // Mark my own read position so my message doesn't count as unread for me.
  await query(
    `INSERT INTO note_reads (brief_id, designer_id, user_id) VALUES ($1, $2, $3)
     ON CONFLICT (brief_id, designer_id, user_id) DO UPDATE SET last_read_at = now()`,
    [brief.id, designerId, user.id]
  );

  if (recipient && pending.rows[0].n === 0) {
    const what = b.audioFileId ? 'a voice note' : b.fileId ? 'a file' : 'a message';
    sendMail(
      recipient.email,
      `${user.displayName} sent ${what} about "${brief.title}"`,
      `${user.displayName} sent you ${what} about "${brief.title}".${b.body ? `\n\n“${b.body.slice(0, 400)}”` : ''}\n\nReply on ShopDesign: ${appUrl(as === 'designer' ? '/shops' : '/board')}`
    ).catch((err) => console.error('[mail] note notification failed', err?.message ?? err));
  }
  res.status(201).json(rows[0]);
});

// Retailer or designer: total unread across all threads (for the nav badge).
notes.get('/notes/unread', async (req, res) => {
  const user = req.user;
  if (!user?.emailVerified) return void res.json({ unread: 0 });
  const { rows } = await query(
    `SELECT count(*)::int AS unread FROM notes n
       JOIN briefs b ON b.id = n.brief_id JOIN shops s ON s.id = b.shop_id
      WHERE n.author_id <> $1 AND (n.designer_id = $1 OR s.owner_id = $1)
        AND n.created_at > coalesce((SELECT last_read_at FROM note_reads r
                                      WHERE r.brief_id = n.brief_id AND r.designer_id = n.designer_id AND r.user_id = $1), 'epoch')`,
    [user.id]
  );
  res.json(rows[0]);
});
