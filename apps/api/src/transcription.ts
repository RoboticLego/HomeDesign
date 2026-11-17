import { query } from './db';
import { getObjectBuffer } from './storage';

// Background speech-to-text for voice notes.
//
// STT_URL points at any OpenAI-compatible transcription server, e.g. the
// `stt` service in docker-compose (Whisper running locally, so audio never
// leaves our servers). Without STT_URL, voice notes still work — they just
// have no transcript.

const STT_URL = process.env.STT_URL?.replace(/\/$/, '');
const STT_MODEL = process.env.STT_MODEL ?? 'Systran/faster-whisper-small';
const STT_API_KEY = process.env.STT_API_KEY;
const STT_LANGUAGE = process.env.STT_LANGUAGE; // e.g. "en"; empty = auto-detect
const MAX_ATTEMPTS = 3;
const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };

export const transcriptionEnabled = () => Boolean(STT_URL);

let running = false;
let timer: NodeJS.Timeout | null = null;

async function transcribe(audio: Buffer, contentType: string): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: contentType }), `note.${EXT[contentType] ?? 'webm'}`);
  form.append('model', STT_MODEL);
  form.append('response_format', 'json');
  if (STT_LANGUAGE) form.append('language', STT_LANGUAGE);
  const res = await fetch(`${STT_URL}/v1/audio/transcriptions`, {
    method: 'POST',
    headers: STT_API_KEY ? { Authorization: `Bearer ${STT_API_KEY}` } : {},
    body: form,
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { text?: string };
  return (data.text ?? '').trim();
}

/** Claims and processes jobs until the queue is empty. Safe with several API replicas. */
async function drain() {
  if (running || !STT_URL) return;
  running = true;
  try {
    for (;;) {
      const { rows } = await query(
        `UPDATE notes SET transcript_status = 'processing', transcript_attempts = transcript_attempts + 1
          WHERE id = (SELECT id FROM notes WHERE transcript_status = 'pending' ORDER BY created_at
                      FOR UPDATE SKIP LOCKED LIMIT 1)
          RETURNING id, audio_file_id, transcript_attempts`
      );
      const job = rows[0];
      if (!job) break;
      try {
        const f = await query(`SELECT storage_key, content_type FROM files WHERE id = $1`, [job.audio_file_id]);
        if (!f.rows[0]) throw new Error('audio file missing');
        const text = await transcribe(await getObjectBuffer(f.rows[0].storage_key), f.rows[0].content_type);
        await query(`UPDATE notes SET transcript = $2, transcript_status = 'done', transcript_error = NULL WHERE id = $1`, [job.id, text]);
      } catch (err) {
        const msg = (err as Error).message.slice(0, 300);
        const final = job.transcript_attempts >= MAX_ATTEMPTS;
        console.error(`[stt] note ${job.id} attempt ${job.transcript_attempts} failed: ${msg}`);
        await query(`UPDATE notes SET transcript_status = $2, transcript_error = $3 WHERE id = $1`, [job.id, final ? 'failed' : 'pending', msg]);
        if (!final) break; // back off until the next tick
      }
    }
  } finally {
    running = false;
  }
}

export function wakeTranscriber() {
  drain().catch((err) => console.error('[stt] worker error', err));
}

export async function startTranscriber() {
  if (!STT_URL) {
    console.log('[stt] STT_URL not set — voice notes will be stored without transcripts');
    return;
  }
  // Jobs interrupted by a restart go back in the queue.
  await query(`UPDATE notes SET transcript_status = 'pending' WHERE transcript_status = 'processing'`);
  timer = setInterval(wakeTranscriber, 15_000);
  timer.unref();
  wakeTranscriber();
  console.log(`[stt] transcribing voice notes with ${STT_URL} (${STT_MODEL})`);
}
