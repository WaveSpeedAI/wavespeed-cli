import { describe, expect, it } from 'vitest';
import { usageWindow } from './usage.js';

// The API counts usage per UTC date with both end dates included (api-doc 'check usage').
const dates = (w: { start: string; end: string }) => [
  w.start.slice(0, 10),
  w.end.slice(0, 10),
];
const now = new Date('2026-12-14T05:30:00Z');

describe('usageWindow', () => {
  it('defaults to the 7 UTC dates ending today (12-08 to 12-14, not 12-07)', () => {
    expect(dates(usageWindow(undefined, undefined, now))).toEqual([
      '2026-12-08',
      '2026-12-14',
    ]);
    expect(usageWindow(undefined, undefined, now).start).toBe(
      '2026-12-08T00:00:00.000Z',
    );
  });

  it('counts back from --until when only it is given', () => {
    expect(dates(usageWindow(undefined, '2026-12-01', now))).toEqual([
      '2026-11-25',
      '2026-12-01',
    ]);
    expect(usageWindow(undefined, '2026-12-01', now).end).toBe(
      '2026-12-01T23:59:59Z',
    );
  });

  it('keeps an explicit --since and ends now without --until', () => {
    expect(dates(usageWindow('2026-12-10', undefined, now))).toEqual([
      '2026-12-10',
      '2026-12-14',
    ]);
  });

  it('passes an explicit window through as it is', () => {
    expect(dates(usageWindow('2026-12-08', '2026-12-14', now))).toEqual([
      '2026-12-08',
      '2026-12-14',
    ]);
  });

  it('refuses a --since after --until instead of sending it', () => {
    expect(() => usageWindow('2026-12-10', '2026-12-01', now)).toThrow(
      '--since (2026-12-10) is after --until (2026-12-01).',
    );
  });

  it('does not shift with the time of day', () => {
    const late = new Date('2026-12-14T23:59:00Z');
    const early = new Date('2026-12-14T00:01:00Z');
    expect(dates(usageWindow(undefined, undefined, late))).toEqual([
      '2026-12-08',
      '2026-12-14',
    ]);
    expect(dates(usageWindow(undefined, undefined, early))).toEqual([
      '2026-12-08',
      '2026-12-14',
    ]);
  });
});
