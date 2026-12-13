import { describe, it, expect, afterEach, vi } from 'vitest';
import { fetchHistory } from './api.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  vi.unstubAllEnvs();
});

function capture() {
  vi.stubEnv('WAVESPEED_API_KEY', 'test');
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body ?? '{}')));
    return new Response(JSON.stringify({ code: 200, data: { page: 1, has_more: false, items: [] } }));
  }) as typeof fetch;
  return bodies;
}

describe('fetchHistory', () => {
  it('sends the documented filter names', async () => {
    const bodies = capture();
    await fetchHistory({ model: 'wavespeed-ai/z-image/turbo' });
    const b = bodies[0];
    expect(b.model_uuid).toBe('wavespeed-ai/z-image/turbo');
    expect(b.model).toBeUndefined();
    expect(b.created_after).toBeUndefined();
    expect(Date.parse(String(b.end_time)) - Date.parse(String(b.start_time))).toBe(24 * 60 * 60 * 1000);
  });
});
