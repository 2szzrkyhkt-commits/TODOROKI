#!/usr/bin/env node
// Offline comparison only. Input and stdout may contain private analytics data.
// Usage: node tools/quality/traffic-comparison.mjs /private/input.json
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const DAY = 86_400_000;
const KEYS = {ga4: ['pageViews', 'sessionStarts', 'googleOrganicSessionStarts'], gsc: ['clicks', 'impressions', 'position']};
export const metricDefinitions = {
  ga4: {pageViews: 'screen_page_views', sessionStarts: 'event_count filtered to event_name = session_start',
    googleOrganicSessionStarts: 'event_count filtered to event_name = session_start and session_source_medium = google / organic'},
  gsc: {clicks: 'clicks', impressions: 'impressions', ctr: 'sum(clicks) / sum(impressions)',
    position: 'sum(daily position * daily impressions) / sum(impressions)'},
};
function requireValue(ok, message) { if (!ok) throw new Error(message); }
function date(value, label) {
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  `${label} must be a real YYYY-MM-DD date`);
  return value;
}
const shift = (value, days) => new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function localDate(instant, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit'})
    .formatToParts(new Date(instant));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
}
function annotations(value = []) {
  requireValue(Array.isArray(value), 'annotations must be an array');
  return value.map(entry => {
    requireValue(object(entry) && typeof entry.kind === 'string' && entry.kind.length > 0 &&
      typeof entry.note === 'string' && entry.note.length > 0, 'annotations need kind and note');
    return {date: date(entry.date, 'annotation date'), kind: entry.kind, note: entry.note};
  });
}
function validateSeries(series) {
  requireValue(object(series) && Object.hasOwn(KEYS, series.source), 'source must be ga4 or gsc');
  requireValue(typeof series.property === 'string' && series.property.trim().length > 0, 'property is required');
  requireValue(typeof series.timezone === 'string' && series.timezone.length > 0, 'timezone is required');
  localDate('2026-01-01T00:00:00Z', series.timezone); // Reject invalid zones, including on an unpublished baseline.
  requireValue(object(series.filters), 'filters must be an object, including when empty');
  requireValue(series.scope === 'site' || series.scope === 'page', 'scope must be site or page');
  requireValue(series.aggregation === 'date', 'aggregation must be date only; do not sum page or query rows');
  requireValue(series.scope === 'page' ? typeof series.page === 'string' && series.page.trim().length > 0 :
    series.page === undefined, 'page scope requires one fixed page; site scope must not contain page');
  requireValue(series.finalThrough === null || typeof series.finalThrough === 'string', 'finalThrough is required (date or null)');
  if (series.finalThrough !== null) date(series.finalThrough, 'finalThrough');
  requireValue(Array.isArray(series.rows), 'rows must be an array');
  const rows = new Map(), keys = KEYS[series.source];
  for (const row of series.rows) {
    requireValue(object(row), 'each row must be an object');
    const day = date(row.date, 'row date');
    requireValue(!rows.has(day), `duplicate date: ${day}`);
    requireValue(Object.keys(row).every(key => key === 'date' || keys.includes(key)),
      'rows accept only date and explicit source metrics; sessions, unique users and extra dimensions cannot be summed');
    for (const key of keys) {
      const value = row[key];
      requireValue(value === undefined || value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0,
        `${day}: ${key} must be a finite nonnegative number or null`);
    }
    if (series.source === 'gsc') {
      if (row.clicks != null && row.impressions != null)
        requireValue(row.clicks <= row.impressions, `${day}: clicks exceed impressions`);
      if (row.impressions > 0 && row.position != null)
        requireValue(row.position >= 1, `${day}: position must be at least one when impressions are positive`);
    }
    if (series.source === 'ga4' && row.sessionStarts != null && row.googleOrganicSessionStarts != null)
      requireValue(row.googleOrganicSessionStarts <= row.sessionStarts, `${day}: organic session starts exceed total session starts`);
    rows.set(day, row);
  }
  return {rows, notes: annotations(series.annotations)};
}
function period(series, rows, start, end) {
  const missingDates = [], missingMetrics = [], selected = [];
  for (let day = start; day <= end; day = shift(day, 1)) {
    const row = rows.get(day);
    if (!row) { missingDates.push(day); continue; }
    selected.push(row);
    for (const key of KEYS[series.source]) {
      if (key === 'position' && row.impressions === 0) continue;
      if (row[key] == null) missingMetrics.push({date: day, metric: key});
    }
  }
  const finalized = series.finalThrough !== null && end <= series.finalThrough;
  const status = !finalized ? 'awaiting_final_data' :
    missingDates.length || missingMetrics.length ? 'missing_data' : 'ready';
  let metrics = null;
  if (status === 'ready') {
    const sum = key => {
      const total = selected.reduce((value, row) => value + row[key], 0);
      requireValue(Number.isFinite(total), `${key} total exceeds finite numeric range`);
      return total;
    };
    if (series.source === 'ga4') metrics = Object.fromEntries(KEYS.ga4.map(key => [key, sum(key)]));
    else {
      const clicks = sum('clicks'), impressions = sum('impressions');
      // Normalized weights avoid overflow in position * impressions.
      const position = impressions > 0 ? selected.reduce((total, row) =>
        total + (row.impressions > 0 ? row.position * (row.impressions / impressions) : 0), 0) : null;
      requireValue(position === null || Number.isFinite(position), 'weighted position exceeds finite numeric range');
      metrics = {clicks, impressions, ctr: impressions > 0 ? clicks / impressions : null, position};
    }
  }
  return {start, end, status, finalized, missingDates, missingMetrics, metrics};
}
function changes(before, after) {
  return Object.fromEntries(Object.keys(before).map(key => {
    const old = before[key], current = after[key];
    if (old === null || current === null) return [key, {absoluteChange: null, percentChange: null, status: 'undefined_metric'}];
    const difference = current - old;
    const percent = old === 0 ? null : difference / old * 100;
    return [key, {absoluteChange: difference, percentChange: Number.isFinite(percent) ? percent : null,
      status: old === 0 ? 'zero_baseline' : Number.isFinite(percent) ? 'calculated' : 'numeric_range_exceeded'}];
  }));
}

export function compareTraffic(input) {
  requireValue(object(input) && Array.isArray(input.series), 'input must contain a series array');
  requireValue(input.deploymentAt === null || typeof input.deploymentAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(input.deploymentAt) &&
    Number.isFinite(Date.parse(input.deploymentAt)), 'deploymentAt must be null or an ISO timestamp with timezone');
  if (input.deploymentAt !== null) date(input.deploymentAt.slice(0, 10), 'deployment date');
  const commonNotes = annotations(input.annotations);
  return {schemaVersion: 1, deploymentAt: input.deploymentAt, metricDefinitions,
    causalAttribution: 'not_established',
    series: input.series.map(series => {
      const {rows, notes} = validateSeries(series);
      const metadata = {source: series.source, property: series.property, timezone: series.timezone,
        filters: series.filters, scope: series.scope, ...(series.scope === 'page' ? {page: series.page} : {}),
        aggregation: series.aggregation, finalThrough: series.finalThrough};
      const allNotes = [...commonNotes, ...notes].sort((a, b) => a.date.localeCompare(b.date));
      if (input.deploymentAt === null) return {...metadata, annotations: allNotes,
        before_after: {status: 'awaiting_deployment', deploymentDate: null, windows: []}};
      const deploymentDate = localDate(input.deploymentAt, series.timezone);
      const windows = [7, 14, 28].map(days => {
        const before = period(series, rows, shift(deploymentDate, -days), shift(deploymentDate, -1));
        const after = period(series, rows, shift(deploymentDate, 1), shift(deploymentDate, days));
        const ready = before.status === 'ready' && after.status === 'ready';
        const relevant = allNotes.filter(note => note.date >= before.start && note.date <= after.end);
        return {days, status: ready ? 'ready' : 'pending_data', before, after,
          changes: ready ? changes(before.metrics, after.metrics) : null,
          comparability: relevant.some(note => note.kind === 'metric_definition_change') ? 'metric_definition_changed' : 'same_declared_definition',
          annotations: relevant, causalAttribution: 'not_established'};
      });
      return {...metadata, annotations: allNotes, before_after: {
        status: windows.every(window => window.status === 'ready') ? 'ready' : 'pending_data', deploymentDate, windows}};
    })};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    requireValue(process.argv.length === 3, 'Usage: node traffic-comparison.mjs /private/input.json');
    const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
    process.stdout.write(JSON.stringify(compareTraffic(input), null, 2) + '\n');
  } catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
