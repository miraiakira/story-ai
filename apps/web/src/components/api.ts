import type { z } from 'zod';
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  url: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
    cache: 'no-store',
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = body as { error?: { code?: string; message?: string } };
    throw new ApiError(
      error.error?.code ?? 'INTERNAL_ERROR',
      error.error?.message ?? '请求失败，请稍后重试',
    );
  }
  return schema.parse(body);
}
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : '请求失败，请稍后重试';
