/**
 * TODOROKI Equity Lab — US 10-year Treasury constant-maturity yield (DGS10).
 * Source: Federal Reserve Bank of St. Louis FRED, series DGS10.
 * The latest published observation is not necessarily today's observation.
 * This module does not modify existing valuation formulas or site routing.
 */
export const TREASURY_10Y_SERIES = 'DGS10';
export const TREASURY_10Y_SOURCE = 'https://fred.stlouisfed.org/series/DGS10';
export const TREASURY_10Y_CSV = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10';

const monthLengths = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Both API fetches and saved fallback observations use the same UTC date boundary.
export function validObservationDate(date, through) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date.startsWith('0000') || date > through) return false;
  // Check calendar bounds without allocating a Date per row on reverse-sorted feeds.
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8));
  if (month === 2 && day === 29) {
    const year = Number(date.slice(0, 4));
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  return day > 0 && day <= monthLengths[month];
}

export function parseTreasury10YYield(csv, asOf = new Date()) {
  if (typeof csv !== 'string') return null;
  const rows = csv.trim().split(/\r?\n/);
  if (!/^(observation_date|DATE),DGS10$/.test(rows[0] || '')) return null;
  const through = asOf.toISOString().slice(0, 10);
  let latest = null, previous = null;
  // Inspect the whole series, keeping only two distinct dates. Avoid parsing the
  // old tail of an ordered export, without assuming it arrived in date order.
  for (let i = rows.length - 1; i >= 1; i--) {
    const line = rows[i];
    if (line[10] !== ',') continue;
    const date = line.slice(0, 10);
    if (previous && date < previous.observationDate) continue;
    if (!validObservationDate(date, through)) continue;
    const raw = line.slice(11).trim();
    if (!/^\d+(?:\.\d+)?$/.test(raw)) continue;
    const annualPercent = Number(raw);
    if (!(annualPercent > 0 && annualPercent < 100)) continue;
    const same = latest?.observationDate === date ? latest :
      previous?.observationDate === date ? previous : null;
    if (same) {
      if (same.annualPercent !== annualPercent) same.conflict = true;
      continue;
    }
    const point = { annualPercent, annualDecimal: annualPercent / 100, observationDate: date };
    if (!latest || date > latest.observationDate) {
      previous = latest;
      latest = point;
    } else {
      previous = point;
    }
  }
  // A disputed value on either selected date cannot support a change calculation.
  if (!latest || latest.conflict || previous?.conflict) return null;
  return { ...latest, previous, source: TREASURY_10Y_SOURCE, series: TREASURY_10Y_SERIES };
}

export async function fetchTreasury10YYield(fetchImpl = fetch, now = () => new Date()) {
  const response = await fetchImpl(TREASURY_10Y_CSV, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Unable to retrieve DGS10 from FRED');
  const csv = await response.text();
  const fetched = now();
  const observation = parseTreasury10YYield(csv, fetched);
  if (!observation) throw new Error('No valid DGS10 observation available');
  return { ...observation, fetchedAt: fetched.toISOString() };
}

export function ownerEarningsCapitalizedByTreasuryYield(ownerEarnings, annualDecimal) {
  if (!Number.isFinite(ownerEarnings) || !Number.isFinite(annualDecimal) ||
      annualDecimal <= 0) return null;
  return ownerEarnings / annualDecimal;
}

export function earningsYieldVsTreasury(eps, sharePrice, annualPercent) {
  if (!Number.isFinite(eps) || !Number.isFinite(sharePrice) || sharePrice <= 0 ||
      !Number.isFinite(annualPercent) || annualPercent <= 0 || annualPercent >= 100) return null;
  const earningsYieldPercent = eps / sharePrice * 100;
  return { earningsYieldPercent, spreadPercentagePoints: earningsYieldPercent - annualPercent,
    passes: earningsYieldPercent > annualPercent };
}
