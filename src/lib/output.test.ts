import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeOutput, downloadOutputs, extFromBytes, isBase64Output, printOutputs } from './output.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(120, 7)]);

describe('base64 outputs (enable_base64_output)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells naked base64 from URLs and short text', () => {
    expect(isBase64Output(PNG.toString('base64'))).toBe(true);
    expect(isBase64Output('https://cdn.example.com/a.png')).toBe(false);
    expect(isBase64Output('true')).toBe(false);
    expect(isBase64Output('A cat sitting on a mat, watercolor style, soft light and shadows')).toBe(false);
  });

  it('sniffs the extension from the decoded bytes', () => {
    expect(extFromBytes(PNG, 'bin')).toBe('png');
    expect(extFromBytes(Buffer.from('....ftypisom'), 'bin')).toBe('mp4');
    expect(extFromBytes(Buffer.from('plain'), 'bin')).toBe('bin');
  });

  it('saves a mix of base64 and URL outputs in order, fetching only the URL', async () => {
    const fetchMock = vi.fn(async () => new Response('video-bytes'));
    vi.stubGlobal('fetch', fetchMock);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-out-'));
    const saved = await downloadOutputs(
      [PNG.toString('base64'), 'https://cdn.example.com/big.mp4'],
      { template: path.join(dir, '{index}.{ext}') },
    );
    expect(saved.map((f) => path.basename(f))).toEqual(['1.png', '2.mp4']);
    expect(fs.readFileSync(saved[0]).equals(PNG)).toBe(true);
    expect(fs.readFileSync(saved[1], 'utf8')).toBe('video-bytes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects text outputs with a clear message instead of an URL parse error', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-out-'));
    await expect(downloadOutputs(['hello world'], { outputDir: dir })).rejects.toThrow(/neither a URL nor base64/);
  });

  it('with onSkip, skips text and JSON results with a note and still downloads the files', async () => {
    const fetchMock = vi.fn(async () => new Response('bytes'));
    vi.stubGlobal('fetch', fetchMock);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-out-'));
    const notes: string[] = [];
    const onSkip = (n: string) => notes.push(n);
    expect(await downloadOutputs(['hello world'], { outputDir: dir, onSkip })).toEqual([]);
    expect(await downloadOutputs([{ text: 'hi', segments: [] }], { outputDir: dir, onSkip })).toEqual([]);
    expect(notes).toEqual([
      'Output 1 is text, not a file: nothing to download.',
      'Output 1 is JSON, not a file: nothing to download.',
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fs.readdirSync(dir)).toEqual([]);

    const saved = await downloadOutputs(['https://cdn.example.com/a.png', 'a caption'], { template: path.join(dir, '{index}.{ext}'), onSkip });
    expect(saved.map((f) => path.basename(f))).toEqual(['1.png']);
    expect(notes).toHaveLength(3);
  });

  it('still fails when a real download fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('gone', { status: 404, statusText: 'Not Found' })));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-out-'));
    await expect(
      downloadOutputs(['https://cdn.example.com/a.png'], { outputDir: dir, onSkip: () => {} }),
    ).rejects.toThrow(/Download failed .* 404/);
  });

  it('prints URLs, text as it is, JSON in full, and details when present', () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
    try {
      printOutputs([], ['https://cdn.example.com/a.mp4'], { tracks: [{ index: 0, kind: 'vocals' }] });
      const withDetails = lines.join('\n');
      expect(withDetails).toContain('URLs:');
      expect(withDetails).toContain('https://cdn.example.com/a.mp4');
      expect(withDetails).toContain('details:\n' + JSON.stringify({ tracks: [{ index: 0, kind: 'vocals' }] }, null, 2));

      lines.length = 0;
      printOutputs([], ['a plain caption']);
      expect(lines).toContain('a plain caption');
      expect(lines.join('\n')).not.toContain('URLs:');
      expect(lines.join('\n')).not.toContain('details');

      lines.length = 0;
      const obj = { text: 'hi', segments: [{ start: 0, end: 1.5, text: 'hi' }] };
      printOutputs([], [obj]);
      expect(lines).toContain(JSON.stringify(obj, null, 2));
    } finally {
      spy.mockRestore();
    }
  });

  it('summarises inline data instead of printing it', () => {
    expect(describeOutput(PNG.toString('base64'))).toMatch(/^\(base64 data, \d+ KB\)$/);
    expect(describeOutput('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
    expect(describeOutput('hello')).toBe('hello');
  });
});
