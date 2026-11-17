import { ApiError } from './api';

export interface UploadedFile {
  id: string;
  url: string;
  kind: string;
  content_type: string;
  original_name: string | null;
}

/** Sends a file to /api/files. The custom header is required by the server (CSRF protection). */
export async function uploadFile(
  kind: 'floorplan' | 'photo' | 'attachment' | 'voice',
  scope: { shopId?: string; briefId?: string },
  file: Blob,
  name?: string
): Promise<UploadedFile> {
  const params = new URLSearchParams({ kind, ...(scope.shopId ? { shopId: scope.shopId } : {}), ...(scope.briefId ? { briefId: scope.briefId } : {}) });
  if (name) params.set('name', name);
  const res = await fetch(`/api/files?${params}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/octet-stream', 'X-ShopDesign-Upload': '1' },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Upload failed (${res.status})`);
  return data as UploadedFile;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}
