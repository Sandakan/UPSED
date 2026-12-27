import { describe, it, expect } from 'vitest';
import { computeSeriesStats, formatStatValue } from '../chartStats';

describe('computeSeriesStats', () => {
  it('computes min, max, avg, latest, spread, median, p95 and timestamps on happy path', () => {
    const rows = [
      { xKey: '2026-01-01T10:00:00.000Z__0', grid_voltage: 228.5 },
      { xKey: '2026-01-01T10:01:00.000Z__1', grid_voltage: 230.0 },
      { xKey: '2026-01-01T10:02:00.000Z__2', grid_voltage: 235.5 },
      { xKey: '2026-01-01T10:03:00.000Z__3', grid_voltage: 225.0 },
      { xKey: '2026-01-01T10:04:00.000Z__4', grid_voltage: 231.0 },
    ];

    const stats = computeSeriesStats(rows, 'grid_voltage');
    expect(stats).not.toBeNull();
    expect(stats!.count).toBe(5);
    expect(stats!.min).toBe(225.0);
    expect(stats!.minTimestamp).toBe('2026-01-01T10:03:00.000Z');
    expect(stats!.max).toBe(235.5);
    expect(stats!.maxTimestamp).toBe('2026-01-01T10:02:00.000Z');
    expect(stats!.avg).toBeCloseTo(230.0, 5);
    expect(stats!.latest).toBe(231.0);
    expect(stats!.spread).toBeCloseTo(10.5, 5);
    expect(stats!.median).toBe(230.0);
    // sorted: [225, 228.5, 230, 231, 235.5]; rank = 0.95 * 4 = 3.8 => 231 + 0.8 * (235.5 - 231) = 234.6
    expect(stats!.p95).toBeCloseTo(234.6, 5);
  });

  it('ignores gap anchor rows, null, undefined, and NaN values', () => {
    const rows = [
      { xKey: '2026-01-01T10:00:00.000Z__0', output_voltage: 230 },
      { xKey: '2026-01-01T10:05:00.000Z__gap', output_voltage: 999, isGap: true },
      { xKey: '2026-01-01T10:06:00.000Z__1', output_voltage: null as unknown as number },
      { xKey: '2026-01-01T10:07:00.000Z__2', output_voltage: undefined as unknown as number },
      { xKey: '2026-01-01T10:08:00.000Z__3', output_voltage: Number.NaN },
      { xKey: '2026-01-01T10:10:00.000Z__4', output_voltage: 232 },
    ];

    const stats = computeSeriesStats(rows, 'output_voltage');
    expect(stats).not.toBeNull();
    expect(stats!.count).toBe(2);
    expect(stats!.min).toBe(230);
    expect(stats!.max).toBe(232);
    expect(stats!.avg).toBe(231);
    expect(stats!.median).toBe(231);
    expect(stats!.latest).toBe(232);
  });

  it('preserves valid zero readings during power outages', () => {
    const rows = [
      { xKey: '2026-01-01T10:00:00.000Z__0', grid_voltage: 230 },
      { xKey: '2026-01-01T10:01:00.000Z__1', grid_voltage: 0 },
      { xKey: '2026-01-01T10:02:00.000Z__2', grid_voltage: 230 },
    ];

    const stats = computeSeriesStats(rows, 'grid_voltage');
    expect(stats).not.toBeNull();
    expect(stats!.count).toBe(3);
    expect(stats!.min).toBe(0);
    expect(stats!.minTimestamp).toBe('2026-01-01T10:01:00.000Z');
    expect(stats!.spread).toBe(230);
  });

  it('returns null for empty input or when all rows are gaps/invalid', () => {
    expect(computeSeriesStats([], 'grid_voltage')).toBeNull();
    expect(
      computeSeriesStats(
        [{ xKey: '2026-01-01T10:00:00.000Z__gap', grid_voltage: 230, isGap: true }],
        'grid_voltage'
      )
    ).toBeNull();
  });

  it('handles a single valid sample cleanly', () => {
    const rows = [{ xKey: '2026-01-01T10:00:00.000Z__0', temperature_c: 34.2 }];
    const stats = computeSeriesStats(rows, 'temperature_c');
    expect(stats).not.toBeNull();
    expect(stats!.count).toBe(1);
    expect(stats!.min).toBe(34.2);
    expect(stats!.max).toBe(34.2);
    expect(stats!.avg).toBe(34.2);
    expect(stats!.latest).toBe(34.2);
    expect(stats!.median).toBe(34.2);
    expect(stats!.p95).toBe(34.2);
    expect(stats!.spread).toBe(0);
  });
});

describe('formatStatValue', () => {
  it('formats integers, floats, zero, and non-finite values cleanly', () => {
    expect(formatStatValue(230)).toBe('230');
    expect(formatStatValue(230.04)).toBe('230');
    expect(formatStatValue(230.46)).toBe('230.5');
    expect(formatStatValue(-0.0000000001)).toBe('0');
    expect(formatStatValue(Number.NaN)).toBe('—');
  });
});
