/**
 * TODOROKI: latest 10 comparable full-year actual EPS observations, oldest first.
 * The caller validates periods, reporting scope, accounting and share basis.
 * Compare fixed positions 0..2 and 7..9, retaining zero and loss years.
 */
export function evaluateEpsGrowth(eps) {
  const empty = { eligible: false, pastAverage: null, recentAverage: null, growthPercent: null, passes33Percent: null };
  if (!Array.isArray(eps) || eps.length !== 10 || Array.from(eps).some(v => typeof v !== 'number' || !Number.isFinite(v))) {
    return { ...empty, reason: '10年分の通期EPSが必要' };
  }
  const lossYears = eps.reduce((a, v, i) => v < 0 ? [...a, i] : a, []);
  if (lossYears.length > 2) return { ...empty, reason: '赤字が3回以上', lossYears: lossYears.length };
  if (lossYears.some((v, i) => i > 0 && v === lossYears[i - 1] + 1)) return { ...empty, reason: '2年連続赤字', lossYears: lossYears.length };
  const average = values => values.reduce((sum, value) => sum + value, 0) / 3;
  const pastAverage = average(eps.slice(0, 3));
  const recentAverage = average(eps.slice(-3));
  const result = { ...empty, lossYears: lossYears.length, pastAverage, recentAverage, pastYearIndices: [0, 1, 2], recentYearIndices: [7, 8, 9] };
  if (!Number.isFinite(pastAverage) || !Number.isFinite(recentAverage)) return { ...result, reason: 'EPS平均の計算結果が数値の範囲を超えています' };
  if (pastAverage <= 0) return { ...result, reason: '算出不可：最初3期の平均EPSが0以下' };
  const growthPercent = (recentAverage / pastAverage - 1) * 100;
  const threshold = pastAverage * 1.33;
  if (!Number.isFinite(growthPercent) || !Number.isFinite(threshold)) return { ...result, reason: 'EPS成長率の計算結果が数値の範囲を超えています' };
  // Only account for machine arithmetic noise at the inclusive 33% boundary.
  const tolerance = Number.EPSILON * Math.max(Math.abs(recentAverage), Math.abs(threshold)) * 4;
  return { ...result, eligible: true, reason: null, growthPercent,
    passes33Percent: recentAverage >= threshold || Math.abs(recentAverage - threshold) <= tolerance };
}
