/** Background-side client for the coach server (server/). */
import { cleanNote } from '../recall/deck';
import type { CoachResult } from '../shared/types';

export const COACH_TIMEOUT_MS = 6000;
export const COACH_MAX_CHARS = 2000;

/** Only HTTPS, or a server running on this computer while developing. */
export function isAllowedEndpoint(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

/** Asks the server for a rewrite. Never throws: any failure means "use the built-in rewrite". */
export async function requestCoaching(
  endpoint: string,
  prompt: string,
  fetcher: typeof fetch = fetch,
): Promise<CoachResult> {
  if (!isAllowedEndpoint(endpoint) || prompt.length > COACH_MAX_CHARS) return { ok: false };
  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      credentials: 'omit',
      signal: AbortSignal.timeout(COACH_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false };
    const data = (await response.json()) as Record<string, unknown> | null;
    if (typeof data?.offloading !== 'boolean') return { ok: false };
    if (!data.offloading) return { ok: true, offloading: false };
    const { reason, rewrite } = data;
    if (typeof reason !== 'string' || typeof rewrite !== 'string') return { ok: false };
    if (!reason.trim() || !rewrite.trim()) return { ok: false };
    const recall = cleanNote({ question: data.recallQuestion, answer: data.recallAnswer });
    return {
      ok: true,
      offloading: true,
      reason: reason.trim(),
      rewrite: rewrite.trim(),
      ...(recall ? { recall } : {}),
    };
  } catch {
    return { ok: false };
  }
}
