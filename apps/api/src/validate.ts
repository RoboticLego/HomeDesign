import type { Request } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) throw new HttpError(400, 'Invalid request', result.error.flatten());
  return result.data;
}

export const uuid = z.string().uuid();

export function idParam(req: Request, name = 'id'): string {
  return parse(uuid, req.params[name]);
}
