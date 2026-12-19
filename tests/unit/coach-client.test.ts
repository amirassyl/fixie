import { describe, expect, it, vi } from 'vitest';
import { COACH_MAX_CHARS, isAllowedEndpoint, requestCoaching } from '../../src/coach/coach-client';

const respond = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
const URL_OK = 'https://coach.example.com';

describe('requestCoaching', () => {
  it('returns the rewrite and sends only the prompt', async () => {
    const f = respond({ offloading: true, reason: ' Why ', rewrite: ' Better ' });
    expect(await requestCoaching(URL_OK, 'solve this', f)).toEqual({
      ok: true,
      offloading: true,
      reason: 'Why',
      rewrite: 'Better',
    });
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ prompt: 'solve this' });
  });

  it('passes on the recall question when the server sends one', async () => {
    const body = { offloading: true, reason: 'a', rewrite: 'b' };
    const asked = respond({ ...body, recallQuestion: ' Which? ', recallAnswer: '' });
    expect(await requestCoaching(URL_OK, 'x', asked)).toMatchObject({
      recall: { question: 'Which?', answer: '' },
    });
    const none = respond({ ...body, recallQuestion: '', recallAnswer: '' });
    expect(await requestCoaching(URL_OK, 'x', none)).not.toHaveProperty('recall');
  });

  it('passes on "this prompt is fine"', async () => {
    const f = respond({ offloading: false, reason: '', rewrite: '' });
    expect(await requestCoaching(URL_OK, 'x', f)).toEqual({ ok: true, offloading: false });
  });

  it.each([
    ['server error', respond({}, 502)],
    ['rate limit', respond({}, 429)],
    ['wrong shape', respond({ offloading: true, reason: 1 })],
    ['empty rewrite', respond({ offloading: true, reason: 'a', rewrite: ' ' })],
    ['null', respond(null)],
    ['network failure', vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('offline')))],
  ])('falls back on %s', async (_name, f) => {
    expect(await requestCoaching(URL_OK, 'x', f)).toEqual({ ok: false });
  });

  it('never calls out without a valid address or with an oversized prompt', async () => {
    const f = respond({});
    await requestCoaching('', 'x', f);
    await requestCoaching('http://evil.example.com', 'x', f);
    await requestCoaching(URL_OK, 'x'.repeat(COACH_MAX_CHARS + 1), f);
    expect(f).not.toHaveBeenCalled();
  });

  it('allows HTTPS and local servers only', () => {
    expect(isAllowedEndpoint(URL_OK)).toBe(true);
    expect(isAllowedEndpoint('http://localhost:8787')).toBe(true);
    expect(isAllowedEndpoint('http://localhost.evil.com')).toBe(false);
    expect(isAllowedEndpoint('javascript:alert(1)')).toBe(false);
  });
});
