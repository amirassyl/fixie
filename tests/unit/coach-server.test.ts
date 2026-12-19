import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_PROMPT_CHARS } from '../../server/src/coaching';
import server, * as entry from '../../server/src/index';
import type { Env } from '../../server/src/index';
import { COACH_MAX_CHARS } from '../../src/coach/coach-client';

const limiter = (success = true) => ({ limit: vi.fn(async () => ({ success })) });
const env = (over: Partial<Env> = {}): Env => ({
  OPENAI_API_KEY: 'test-key',
  OPENAI_MODEL: 'test-model',
  PER_IP: limiter(),
  GLOBAL: limiter(),
  ...over,
});
const request = (body: unknown, init: RequestInit = {}) =>
  new Request('https://coach.example.com/', {
    method: 'POST',
    headers: { Origin: 'chrome-extension://abc' },
    body: JSON.stringify(body),
    ...init,
  });
const openai = (coaching: unknown, status = 200) => {
  const f = vi.fn<typeof fetch>(
    async () =>
      new Response(
        JSON.stringify({
          output: [
            { type: 'reasoning' },
            {
              type: 'message',
              content: [{ type: 'output_text', text: JSON.stringify(coaching) }],
            },
          ],
        }),
        { status },
      ),
  );
  vi.stubGlobal('fetch', f);
  return f;
};
const good = {
  offloading: true,
  reason: 'Why',
  rewrite: 'Better',
  recallQuestion: 'Which method?',
  recallAnswer: 'This one.',
};

afterEach(() => vi.unstubAllGlobals());

describe('coach server', () => {
  it('returns the structured rewrite and asks OpenAI not to store it', async () => {
    const f = openai(good);
    const res = await server.fetch(request({ prompt: ' solve this ' }), env());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(good);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('chrome-extension://abc');
    const sent = JSON.parse(String(f.mock.calls[0]![1]!.body));
    expect(sent).toMatchObject({ model: 'test-model', input: 'solve this', store: false });
    expect(sent.text.format.strict).toBe(true);
  });

  it('never calls OpenAI for websites, bad input or over-limit callers', async () => {
    const f = openai(good);
    const site = { headers: { Origin: 'https://evil.example.com' } };
    expect((await server.fetch(request({ prompt: 'x' }, site), env())).status).toBe(404);
    expect((await server.fetch(request({ prompt: '' }), env())).status).toBe(400);
    expect((await server.fetch(request('nope'), env())).status).toBe(400);
    const long = 'x'.repeat(MAX_PROMPT_CHARS + 1);
    expect((await server.fetch(request({ prompt: long }), env())).status).toBe(400);
    const ip = env({ PER_IP: limiter(false) });
    expect((await server.fetch(request({ prompt: 'x' }), ip)).status).toBe(429);
    const all = env({ GLOBAL: limiter(false) });
    expect((await server.fetch(request({ prompt: 'x' }), all)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();
  });

  it('counts an IPv6 network as one caller', async () => {
    openai(good);
    const e = env();
    for (const ip of ['2001:db8:1:2:aaaa::1', '2001:db8:1:2:bbbb:1:2:3', '2001:db8::9']) {
      const headers = { Origin: 'chrome-extension://abc', 'CF-Connecting-IP': ip };
      await server.fetch(request({ prompt: 'x' }, { headers }), e);
    }
    const keys = vi.mocked(e.PER_IP.limit).mock.calls.map(([o]) => o.key);
    expect(keys).toEqual(['2001:db8:1:2', '2001:db8:1:2', '2001:db8:0:0']);
  });

  it('answers the browser preflight check', async () => {
    const res = await server.fetch(request(null, { method: 'OPTIONS', body: undefined }), env());
    expect(res.status).toBe(204);
  });

  it('hides upstream errors and never logs the prompt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openai(good, 401);
    const res = await server.fetch(request({ prompt: 'my secret' }), env());
    expect(res.status).toBe(502);
    expect(JSON.stringify(log.mock.calls)).not.toContain('my secret');
    openai({ offloading: true, reason: '', rewrite: '' });
    expect((await server.fetch(request({ prompt: 'x' }), env())).status).toBe(502);
  });

  it('still returns the rewrite when the recall question is missing', async () => {
    openai({ offloading: true, reason: 'Why', rewrite: 'Better' });
    const res = await server.fetch(request({ prompt: 'x' }), env());
    expect(await res.json()).toEqual({ ...good, recallQuestion: '', recallAnswer: '' });
  });

  it('exports only the handler, or Cloudflare refuses to start it', () => {
    expect(Object.keys(entry)).toEqual(['default']);
  });

  it('accepts the same prompt length as the extension sends', () => {
    expect(MAX_PROMPT_CHARS).toBe(COACH_MAX_CHARS);
  });
});
