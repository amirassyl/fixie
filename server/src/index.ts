/**
 * Fixie coach: rewrites an answer-seeking prompt into one that helps the person learn.
 * The OpenAI key lives here as a Worker secret, never in the extension.
 */
import { INSTRUCTIONS, MAX_PROMPT_CHARS, parseCoaching, SCHEMA } from './coaching';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;
  PER_IP: RateLimiter;
  GLOBAL: RateLimiter;
}

const OPENAI_TIMEOUT_MS = 8000;

/** One network = one caller. IPv6 users can rotate addresses freely within their /64. */
function networkOf(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill('0'), ...right].slice(0, 4).join(':');
}

function reply(status: number, body: unknown, origin: string): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    },
  });
}

// Workers only accept handlers as exports here, so everything else lives in coaching.ts.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '';
    if (!origin.startsWith('chrome-extension://'))
      return new Response('Not found', { status: 404 });
    if (request.method === 'OPTIONS') return reply(204, null, origin);
    if (request.method !== 'POST') return reply(405, { error: 'method' }, origin);

    const body = (await request.json().catch(() => null)) as { prompt?: unknown } | null;
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_CHARS) return reply(400, { error: 'prompt' }, origin);

    const ip = networkOf(request.headers.get('CF-Connecting-IP') ?? 'unknown');
    if (!(await env.PER_IP.limit({ key: ip })).success)
      return reply(429, { error: 'busy' }, origin);
    if (!(await env.GLOBAL.limit({ key: 'all' })).success)
      return reply(429, { error: 'busy' }, origin);

    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL,
          instructions: INSTRUCTIONS,
          input: prompt,
          reasoning: { effort: 'none' },
          text: { format: { type: 'json_schema', name: 'coaching', strict: true, schema: SCHEMA } },
          max_output_tokens: 1200,
          store: false,
        }),
        signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
      });
      if (!response.ok) {
        // Status only: never log the prompt.
        console.error('OpenAI returned', response.status);
        return reply(502, { error: 'upstream' }, origin);
      }
      const coaching = parseCoaching(await response.json());
      return coaching ? reply(200, coaching, origin) : reply(502, { error: 'upstream' }, origin);
    } catch (error) {
      console.error('OpenAI request failed', error instanceof Error ? error.name : 'unknown');
      return reply(502, { error: 'upstream' }, origin);
    }
  },
};
