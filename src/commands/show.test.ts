import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPrediction } from './show.js';

const base = { id: 'p1', model: 'wavespeed-ai/x', status: 'completed', created_at: '2026-01-01T00:00:00Z' };
const transcript = { text: 'hello there', segments: [{ start: 0, end: 1.2, text: 'hello there' }] };

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const json: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void err.push(a.join(' ')));
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: any) => (json.push(String(chunk)), true)) as any);
  return { out, err, json };
}

describe('renderPrediction (show / wait)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('prints a JSON result in full instead of "(no outputs)"', async () => {
    const { out } = capture();
    await renderPrediction({ ...base, outputs: [transcript] } as any, 'p1', {});
    expect(out).toContain(JSON.stringify(transcript, null, 2));
    expect(out.join('\n')).not.toContain('(no outputs)');
  });

  it('prints a text result as it is', async () => {
    const { out } = capture();
    await renderPrediction({ ...base, outputs: ['A cat on a mat.'] } as any, 'p1', {});
    expect(out).toContain('A cat on a mat.');
    expect(out.join('\n')).not.toContain('URLs:');
  });

  it('says "(no outputs)" only when there are none', async () => {
    const { out } = capture();
    await renderPrediction({ ...base, outputs: [] } as any, 'p1', {});
    expect(out.join('\n')).toContain('(no outputs)');
  });

  it('--download on a text result notes it and does not fail', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-show-'));
    const { out, err, json } = capture();
    await renderPrediction({ ...base, outputs: ['A cat on a mat.'] } as any, 'p1', { json: true, download: true, outputDir: dir });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(err.join('\n')).toContain('Output 1 is text, not a file');
    expect(out).toEqual([]);
    const payload = JSON.parse(json.join(''));
    expect(payload.outputs).toEqual(['A cat on a mat.']);
    expect(payload.saved).toEqual([]);
  });

  it('--json keeps object outputs and details unchanged', async () => {
    const details = { clips: [{ index: 0, start: 1.5, end: 4 }] };
    const { json } = capture();
    await renderPrediction({ ...base, outputs: [transcript], details } as any, 'p1', { json: true }, { done: true });
    const payload = JSON.parse(json.join(''));
    expect(payload.outputs).toEqual([transcript]);
    expect(payload.details).toEqual(details);
    expect(payload.done).toBe(true);
  });

  it('prints details under the outputs when present, nothing when absent', async () => {
    const details = { tracks: [{ index: 0, kind: 'vocals' }] };
    const { out } = capture();
    await renderPrediction({ ...base, outputs: ['https://cdn.example.com/a.mp3'], details } as any, 'p1', {});
    const text = out.join('\n');
    expect(text.indexOf('https://cdn.example.com/a.mp3')).toBeGreaterThan(-1);
    expect(text.indexOf('details:')).toBeGreaterThan(text.indexOf('https://cdn.example.com/a.mp3'));
    expect(text).toContain(JSON.stringify(details, null, 2));

    out.length = 0;
    await renderPrediction({ ...base, outputs: ['https://cdn.example.com/a.mp3'] } as any, 'p1', {});
    expect(out.join('\n')).not.toContain('details');
  });
});
