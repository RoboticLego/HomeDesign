import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';

// Any S3-compatible store: SeaweedFS locally, AWS S3 / R2 / MinIO in production.

const bucket = process.env.S3_BUCKET ?? 'shopdesign';
const configured = Boolean(process.env.S3_ENDPOINT || process.env.S3_ACCESS_KEY);

const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:8333',
  region: process.env.S3_REGION ?? 'us-east-1',
  forcePathStyle: true, // SeaweedFS and MinIO need path-style URLs
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? 'shopdesign',
    secretAccessKey: process.env.S3_SECRET_KEY ?? 'shopdesign-secret',
  },
});

let ready: Promise<void> | null = null;

/** Creates the bucket on first use if it doesn't exist (handy for local SeaweedFS). */
function ensureBucket() {
  return (ready ??= (async () => {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    }
  })().catch((err) => {
    ready = null; // retry next time
    throw err;
  }));
}

// STORAGE_DRIVER=memory (automated tests): objects live in this process only.
const memory = process.env.STORAGE_DRIVER === 'memory' ? new Map<string, Buffer>() : null;

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (memory) return void memory.set(key, body);
  await ensureBucket();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
}

export async function getObject(key: string): Promise<{ body: Readable; contentLength?: number }> {
  if (memory) {
    const buf = memory.get(key);
    if (!buf) throw new Error('NoSuchKey');
    const { Readable } = await import('node:stream');
    return { body: Readable.from([buf]), contentLength: buf.length };
  }
  const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return { body: out.Body as Readable, contentLength: out.ContentLength };
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  const { body } = await getObject(key);
  const chunks: Buffer[] = [];
  for await (const c of body) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

export const storageInfo = { bucket, configured };
