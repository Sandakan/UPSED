export interface SeriesStats {
  count: number;
  min: number;
  minTimestamp: string | null;
  max: number;
  maxTimestamp: string | null;
  avg: number;
  latest: number;
  spread: number;
  median: number;
  p95: number;
}

export interface ChartStatRow {
  xKey?: string;
  isGap?: boolean;
  [key: string]: unknown;
}

function extractRawTimestamp(xKey?: string): string | null {
  if (!xKey || typeof xKey !== 'string') return null;
  const separatorIdx = xKey.indexOf('__');
  const raw = separatorIdx >= 0 ? xKey.slice(0, separatorIdx) : xKey;
  return raw.length > 0 ? raw : null;
}

function computePercentile(sortedAsc: number[], percentile: number): number {
  const n = sortedAsc.length;
  if (n === 0) return NaN;
  if (n === 1) return sortedAsc[0];

  const rank = (percentile / 100) * (n - 1);
  const lowerIdx = Math.floor(rank);
  const upperIdx = Math.ceil(rank);
  const weight = rank - lowerIdx;

  if (lowerIdx === upperIdx) return sortedAsc[lowerIdx];
  return sortedAsc[lowerIdx] + weight * (sortedAsc[upperIdx] - sortedAsc[lowerIdx]);
}

export function computeSeriesStats<T extends ChartStatRow>(
  rows: readonly T[],
  valueKey: keyof T & string
): SeriesStats | null {
  const validValues: number[] = [];
  let min = Infinity;
  let minTimestamp: string | null = null;
  let max = -Infinity;
  let maxTimestamp: string | null = null;
  let sum = 0;
  let latest = NaN;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.isGap) continue;

    const rawVal = row[valueKey];
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue;

    validValues.push(rawVal);
    sum += rawVal;
    latest = rawVal;

    if (rawVal < min) {
      min = rawVal;
      minTimestamp = extractRawTimestamp(row.xKey);
    }
    if (rawVal > max) {
      max = rawVal;
      maxTimestamp = extractRawTimestamp(row.xKey);
    }
  }

  if (validValues.length === 0) return null;

  const sorted = [...validValues].sort((a, b) => a - b);
  const count = validValues.length;
  const avg = sum / count;
  const median = computePercentile(sorted, 50);
  const p95 = computePercentile(sorted, 95);
  const spread = max - min;

  return {
    count,
    min,
    minTimestamp,
    max,
    maxTimestamp,
    avg,
    latest,
    spread,
    median,
    p95,
  };
}

export function formatStatValue(value: number, maxDecimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  // Avoid displaying "-0" or "-0.0" due to floating point noise
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  if (Number.isInteger(normalized)) {
    return String(normalized);
  }
  const fixed = normalized.toFixed(maxDecimals);
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}
