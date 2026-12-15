// Isolated regression for the traffic-improvement pages. This test never
// loads a third-party tag: dataLayer commands are not GA4 delivery evidence.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(root, 'quality-results');
const baseRef = 'd12d5942e5ad6df6e5d60b5edd49e52092c90d23';
const liveOrigin = 'https://todoroki-gold.com';
const targets = [
  {path: '/', file: 'index.html', name: 'home'},
  {path: '/investment-list', file: 'investment-list.html', name: 'investment'},
  {path: '/fundamental-analysis', file: 'fundamental-analysis.html', name: 'fundamental'},
  {path: '/compound-interest/', file: 'compound-interest/index.html', name: 'compound'},
  {path: '/politics-society', file: 'politics-society.html', name: 'politics'},
];
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json'};
const evidence = {
  scope: 'Local actual HTML/assets and real consent UI; every third-party request is aborted',
  limitations: ['Queued config is not a delivered page_view', 'Production opt-in, automatic GA4 page_view and server receipt remain unverified', 'Live observations are read-only and do not determine local test pass/fail'],
  baseRef, local: [], live: [], documents: [], anchors: [], network: [], screenshots: [],
};
let baseline;
try { baseline = execFileSync('git', ['show', `${baseRef}:index.html`], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}); }
catch { evidence.baseline = 'Unavailable in this checkout; no baseline screenshot inferred'; }
await mkdir(output, {recursive: true});
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
  if (pathname === '/api/privacy/region') { res.setHeader('Content-Type', 'application/json'); res.end('{"optionalAllowed":true}'); return; }
  if (pathname.startsWith('/api/')) { res.setHeader('Content-Type', 'application/json'); res.end(pathname === '/api/auth/me' ? '{"member":null}' : '{}'); return; }
  if (pathname === '/__traffic_baseline__/' && baseline) { res.setHeader('Content-Type', mime['.html']); res.end(baseline); return; }
  try {
    const clean = decodeURIComponent(pathname);
    const relative = targets.find(t => t.path === clean)?.file ?? clean.replace(/^\//, '');
    const candidates = [relative, relative + '.html', relative.replace(/\/$/, '') + '/index.html'];
    for (const candidate of candidates) {
      const file = resolve(root, candidate);
      if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) continue;
      try { const body = await readFile(file); res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream'); res.end(body); return; }
      catch (error) { if (!['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw error; }
    }
  } catch { /* Invalid paths are not proxied to any origin. */ }
  res.writeHead(404); res.end('Not found in local source');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;

async function isolatedContext(width, allowedOrigin, scope) {
  const context = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: false});
  const network = {scope, width, blockedRequests: [], externalResponses: []};
  // Protect even early CSS/font/video requests; never fetch or fulfil a tag.
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === allowedOrigin && ['GET', 'HEAD'].includes(request.method())) return route.continue();
    network.blockedRequests.push({origin: url.origin, path: url.pathname, method: request.method()});
    return route.abort();
  });
  context.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== allowedOrigin) network.externalResponses.push({origin: url.origin, path: url.pathname});
  });
  await context.addInitScript(() => {
    const audit = {id: crypto.randomUUID(), pageshows: []};
    Object.defineProperty(window, '__trafficAudit', {value: audit});
    window.addEventListener('pageshow', event => audit.pageshows.push({persisted: event.persisted}));
  });
  evidence.network.push(network);
  return {context, network};
}
async function ready(page) {
  await page.locator('#td-privacy-open').waitFor({state: 'visible'});
  await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
}
async function commands(page) {
  return page.evaluate(() => Array.from(window.dataLayer || [], item => Array.from(item)));
}
async function recordDocument(page, label, expectedConfigs) {
  const record = await page.evaluate(() => ({
    id: window.__trafficAudit.id, path: location.pathname,
    pageshows: [...window.__trafficAudit.pageshows],
    navigationType: performance.getEntriesByType('navigation')[0]?.type ?? null,
    configs: Array.from(window.dataLayer || [], item => Array.from(item)).filter(item => item[0] === 'config').length,
    manualPageViews: Array.from(window.dataLayer || [], item => Array.from(item)).filter(item => item[0] === 'event' && item[1] === 'page_view').length,
  }));
  assert.equal(record.configs, expectedConfigs, label + ': one initialization per opted-in document, none when refused');
  assert.equal(record.manualPageViews, 0, label + ': no first-party manual page_view is introduced');
  evidence.documents.push({...record, label, delivery: 'unverified; Google tag blocked'});
  return record;
}
async function snapshot(page, target, scope, width) {
  const data = await page.evaluate(() => {
    const header = document.querySelector('.site-header')?.getBoundingClientRect();
    return {title: document.title, h1: Array.from(document.querySelectorAll('h1'), el => el.textContent.trim()),
      canonical: document.querySelector('link[rel="canonical"]')?.href ?? null,
      viewportWidth: innerWidth, documentWidth: document.documentElement.scrollWidth,
      header: header ? {top: header.top, bottom: header.bottom, height: header.height} : null,
      links: Array.from(document.querySelectorAll('.hero-actions a, .investment-toc a, .analysis-steps a, main > p a, main > article > p a'), el => ({text: el.textContent.trim(), href: el.getAttribute('href')})),
    };
  });
  const filename = `traffic-${scope}-${target.name}-${width}.png`;
  await page.screenshot({path: resolve(output, filename), fullPage: false});
  evidence.screenshots.push(filename);
  return data;
}
async function noOverflow(page, label) {
  const size = await page.evaluate(() => ({viewport: innerWidth, document: document.documentElement.scrollWidth}));
  assert.ok(size.document <= size.viewport + 1, label + ': document has horizontal overflow ' + JSON.stringify(size));
}
async function anchorVisible(page, selector) {
  try {
    await page.waitForFunction(selector => {
      const target = document.querySelector(selector)?.getBoundingClientRect();
      const header = document.querySelector('.site-header')?.getBoundingClientRect();
      return target && target.top >= (header?.bottom ?? 0) - 1 && target.top < innerHeight - 20;
    }, selector);
  } finally {
    evidence.anchors.push(await page.evaluate(selector => {
      const target = document.querySelector(selector), rect = target?.getBoundingClientRect();
      return {path: location.pathname, width: innerWidth, selector, top: rect?.top,
        headerBottom: document.querySelector('.site-header')?.getBoundingClientRect().bottom,
        margin: target ? getComputedStyle(target).scrollMarginTop : null,
        padding: getComputedStyle(document.documentElement).scrollPaddingTop};
    }, selector));
  }
}
async function keyboardAnchor(page, link, fragment) {
  await link.press('Enter');
  await page.waitForURL(url => url.hash === fragment);
  await anchorVisible(page, fragment);
}
async function assertKeyboardOutline(locator) {
  const state = await locator.evaluate(el => ({active: el === document.activeElement, visible: el.matches(':focus-visible'), outline: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth)}));
  assert.ok(state.active && state.visible && state.outline !== 'none' && state.width >= 2, 'keyboard focus is visibly indicated: ' + JSON.stringify(state));
}
async function setConsent(page, allow) {
  await page.locator('#td-privacy-open').click();
  await page.locator('#td-privacy-panel').waitFor({state: 'visible'});
  if (allow) {
    await page.locator('#td-analytics').check();
    const ads = page.locator('#td-ads');
    if (await ads.isEnabled()) await ads.uncheck();
    else assert.equal(await ads.isChecked(), false);
  }
  await Promise.all([
    page.waitForNavigation({waitUntil: 'load'}),
    page.locator(allow ? '#td-save' : '#td-reject').click(),
  ]);
  await ready(page);
  if (allow) await page.waitForFunction(() => typeof window.gtag === 'function');
  await recordDocument(page, allow ? 'consent accepted through real UI' : 'consent refused through real UI', allow ? 1 : 0);
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('todoroki_privacy_v1')));
  assert.equal(prefs.analytics, allow); assert.equal(prefs.ads, false);
}
async function calculationEvents(page) {
  const events = (await commands(page)).filter(item => item[0] === 'event');
  for (const event of events) assert.deepEqual(event, ['event', 'calculator_run', {calculator_type: 'compound_interest'}], 'event payload contains only fixed calculator type, never inputs');
  return events;
}
async function fillExample(page, rate) {
  for (const [id, value] of Object.entries({initial: '0', monthly: '10000', years: '20', rate: String(rate)})) await page.locator('#' + id).fill(value);
}
async function verifyCalculations(page, allowed, width) {
  assert.equal((await calculationEvents(page)).length, 0, 'initial rendering emits no calculator event');
  await page.locator('#calculate').press('Enter');
  assert.equal((await calculationEvents(page)).length, 0, 'unchanged default calculation emits no event');
  await page.setViewportSize({width, height: 880});
  await page.setViewportSize({width, height: 900});
  assert.equal((await calculationEvents(page)).length, 0, 'resize emits no event');
  await page.locator('#years').fill('0'); await page.locator('#calculate').press('Enter');
  assert.ok(await page.locator('#error').textContent());
  assert.equal(await page.locator('#total').textContent(), '—');
  assert.equal((await calculationEvents(page)).length, 0, 'invalid calculation emits no event');
  const cases = [[0, '2,400,000円', '0円'], [3, '3,268,544円', '868,544円'], [5, '4,058,045円', '1,658,045円']];
  let completed = 0;
  for (const [rate, total, gain] of cases) {
    await fillExample(page, rate);
    await page.locator('#years').press('Tab');
    await assertKeyboardOutline(page.locator('#calculate'));
    await page.locator('#calculate').press('Enter');
    assert.equal(await page.locator('#error').textContent(), '');
    assert.equal(await page.locator('#total').textContent(), total);
    assert.equal(await page.locator('#principal').textContent(), '2,400,000円');
    assert.equal(await page.locator('#gain').textContent(), gain);
    assert.equal(await page.locator('#rows tr').count(), 21);
    assert.deepEqual(await page.locator('#rows tr').last().locator('td').allTextContents(), ['20年', '2,400,000円', total, gain]);
    completed++;
    assert.equal((await calculationEvents(page)).length, allowed ? completed : 0);
    await page.locator('#calculate').press('Enter');
    assert.equal((await calculationEvents(page)).length, allowed ? completed : 0, 'same-input repeat is deduplicated');
  }
  await page.locator('#monthly').fill(''); await page.locator('#calculate').click();
  assert.ok(await page.locator('#error').textContent());
  assert.equal((await calculationEvents(page)).length, allowed ? completed : 0);
  await page.locator('#monthly').fill('10000'); await page.locator('#calculate').click();
  assert.equal(await page.locator('#total').textContent(), '4,058,045円');
  assert.equal((await calculationEvents(page)).length, allowed ? completed : 0, 'restoring the last valid input is not a new completion');
  await noOverflow(page, 'compound results ' + width);
  const filename = `traffic-local-compound-comparison-${width}-${allowed ? 'allowed' : 'refused'}.png`;
  await page.locator('.comparison').screenshot({path: resolve(output, filename)});
  evidence.screenshots.push(filename);
  return {rates: [0, 3, 5], principal: 2400000, queuedCalculatorEvents: (await calculationEvents(page)).length, initialResizeInvalidAndRepeatEvents: 0};
}

try {
  browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? {executablePath: process.env.CHROMIUM_EXECUTABLE} : {});
  for (const width of [390, 1280]) {
    const {context, network} = await isolatedContext(width, origin, 'local');
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    try {
      if (baseline) {
        await page.goto(origin + '/__traffic_baseline__/', {waitUntil: 'load'}); await ready(page);
        const data = await snapshot(page, targets[0], 'baseline', width);
        evidence.local.push({path: '/', width, baseline: true, assets: 'working-tree assets; baseline homepage HTML', ...data});
      }
      for (const target of targets) {
        const response = await page.goto(origin + target.path, {waitUntil: 'load'});
        assert.equal(response.status(), 200, target.path); await ready(page);
        assert.equal(await page.locator('h1').count(), 1);
        await noOverflow(page, target.path + ' ' + width);
        await recordDocument(page, `${target.path} initial ${width}`, 0);
        const data = await snapshot(page, target, 'local', width);
        evidence.local.push({path: target.path, width, ...data});
        if (target.name === 'home') {
          assert.equal(await page.locator('.hero-actions a').count(), 2);
          for (const [name, fragment] of [['銘柄を調べる', '#equity-research-tool'], ['最新の決算分析を読む', '#latest-earnings']]) {
            const link = page.getByRole('link', {name, exact: true}); assert.equal(await link.count(), 1);
            assert.equal(await link.getAttribute('href'), fragment);
            await keyboardAnchor(page, link, fragment);
          }
          const picks = await page.locator('#latest-earnings .earnings-picks-list a').evaluateAll(ls => ls.map(l => l.getAttribute('href')));
          assert.equal(picks.length, 3); assert.equal(new Set(picks).size, 3);
          for (const href of picks) assert.equal((await page.request.get(origin + href)).status(), 200);
        }
        if (target.name === 'investment') {
          const navigation = page.getByRole('navigation', {name: '目的別の目次'});
          assert.deepEqual(await navigation.locator('a').allTextContents(), ['基礎を学ぶ', '企業の数字を読む', '銘柄分析を読む']);
          await navigation.locator('a').first().focus(); await navigation.locator('a').first().press('Tab');
          await assertKeyboardOutline(navigation.locator('a').nth(1));
          for (const [name, fragment] of [['基礎を学ぶ', '#investment-basics'], ['企業の数字を読む', '#fundamental-analysis'], ['銘柄分析を読む', '#related-articles']]) await keyboardAnchor(page, navigation.getByRole('link', {name, exact: true}), fragment);
          // Scope to the retained editorial links: the existing build also
          // adds these articles to its separate reading-path recommendations.
          const destinations = [
            ['main > article > p', '/financial-literacy/'],
            ['#fundamental-analysis', '/fundamental-analysis'],
            ['section[aria-labelledby="related-articles"]', '/fj-next-8935-valuation-20261201'],
          ];
          for (const [selector, href] of destinations) { assert.equal(await page.locator(`${selector} a[href="${href}"]`).count(), 1); assert.equal((await page.request.get(origin + href)).status(), 200); }
        }
        if (target.name === 'fundamental') {
          assert.deepEqual(await page.locator('.analysis-step h2').allTextContents(), ['1. 事業を知る', '2. 利益を見る', '3. 営業CFで現金の動きを見る', '4. 財務の余裕を見る', '5. 株価と比べる']);
          assert.deepEqual(await page.locator('.cashflow-example tbody tr').evaluateAll(rows => rows.map(row => Array.from(row.cells, c => c.textContent.trim()))), [['売上', '100', '120'], ['営業利益', '10', '14'], ['営業CF', '12', '7']]);
          const caption = await page.locator('.cashflow-example caption').textContent();
          assert.match(caption, /12か月の通期/); assert.match(caption, /億円/); assert.match(caption, /実在企業の数値ではありません/);
          for (const fragment of ['#step-business', '#step-profit', '#step-cashflow', '#step-finance', '#step-price']) {
            await keyboardAnchor(page, page.locator(`.analysis-steps a[href="${fragment}"]`), fragment);
          }
          const filename = `traffic-local-fundamental-example-${width}.png`;
          await page.locator('.cashflow-example').screenshot({path: resolve(output, filename)}); evidence.screenshots.push(filename);
        }
        if (target.name === 'compound') {
          await setConsent(page, false);
          evidence.local.push({path: target.path, width, consent: 'refused', ...await verifyCalculations(page, false, width)});
          await setConsent(page, true);
          evidence.local.push({path: target.path, width, consent: 'allowed', ...await verifyCalculations(page, true, width)});
          await setConsent(page, false);
          await fillExample(page, 0); await page.locator('#calculate').press('Enter');
          assert.equal((await calculationEvents(page)).length, 0, 'later refusal stops calculator events');
        }
      }
      // Every target page is the starting point of a real link/back journey
      // under both refused and allowed choices, saved with the actual UI.
      // A BFCache return may reuse its document; record persisted, never assume it.
      const journeys = [
        {from: '/', selector: 'main a[href="/investment-list"]', to: '/investment-list'},
        {from: '/investment-list', selector: '#fundamental-analysis a[href="/fundamental-analysis"]', to: '/fundamental-analysis'},
        {from: '/fundamental-analysis', selector: 'nav.navigation a[href="/investment-list#fundamental-analysis"]', to: '/investment-list#fundamental-analysis'},
        {from: '/compound-interest/', selector: 'header.site-header a[href="/"]', to: '/'},
      ];
      for (const allowed of [false, true]) {
        const consent = allowed ? 'allowed' : 'refused';
        const expectedConfigs = allowed ? 1 : 0;
        for (const journey of journeys) {
          const label = `${journey.from} ${consent} ${width}`;
          await page.goto(origin + journey.from, {waitUntil: 'load'}); await ready(page);
          await setConsent(page, allowed);
          const before = await recordDocument(page, `journey initial ${label}`, expectedConfigs);
          assert.deepEqual((await commands(page)).filter(command => command[0] === 'event'), [], 'navigation fixture starts without queued events');
          const link = page.locator(journey.selector);
          assert.equal(await link.count(), 1, `one existing navigation link for ${label}`);
          await Promise.all([page.waitForNavigation({waitUntil: 'load'}), link.press('Enter')]);
          assert.equal(page.url(), origin + journey.to);
          await ready(page);
          if (allowed) await page.waitForFunction(() => typeof window.gtag === 'function');
          await recordDocument(page, `journey navigated ${label}`, expectedConfigs);
          assert.deepEqual((await commands(page)).filter(command => command[0] === 'event'), [], 'ordinary navigation adds no custom event or input payload');
          await page.goBack({waitUntil: 'load'}); await ready(page);
          assert.equal(page.url(), origin + journey.from);
          if (allowed) await page.waitForFunction(() => typeof window.gtag === 'function');
          const returned = await recordDocument(page, `journey back ${label}`, expectedConfigs);
          assert.deepEqual((await commands(page)).filter(command => command[0] === 'event'), [], 'back does not replay custom events');
          evidence.local.push({path: journey.from, destination: journey.to, width, consent,
            back: {sameDocument: before.id === returned.id,
              persistedObserved: returned.pageshows.some(event => event.persisted),
              navigationType: returned.navigationType}});
        }
      }
      assert.deepEqual(errors, [], 'no first-party script errors');
      assert.deepEqual(network.externalResponses, [], 'no third-party request reached a response');
      assert.ok(network.blockedRequests.some(r => r.origin === 'https://www.googletagmanager.com'), 'actual analytics loader was intercepted after opt-in');
    } finally { await context.close(); }
  }
  evidence.localStatus = 'passed';
  // Optional production observation: fresh unselected consent, GET/HEAD only,
  // no production setting changes, no advertisement or login interaction.
  for (const width of [390, 1280]) {
    const {context, network} = await isolatedContext(width, liveOrigin, 'live-read-only');
    try {
      for (const target of targets) {
        const page = await context.newPage(); page.setDefaultTimeout(10000);
        try {
          const response = await page.goto(liveOrigin + target.path, {waitUntil: 'domcontentloaded', timeout: 25000});
          if (!response?.ok()) throw Error(`HTTP ${response?.status() ?? 'no response'}`);
          await ready(page);
          const data = await snapshot(page, target, 'live', width);
          evidence.live.push({path: target.path, width, status: 'observed', ...data, initialCommands: (await commands(page)).map(command => command[0]), analyticsDelivery: 'unverified; no production opt-in performed'});
        } catch (error) { evidence.live.push({path: target.path, width, status: 'unverified', reason: String(error.message)}); }
        finally { await page.close(); }
      }
      assert.deepEqual(network.externalResponses, [], 'live observation must never reach third-party services');
    } finally { await context.close(); }
  }
  console.log('Traffic-page source browser regression passed at 390px and 1280px; GA4 delivery remains unverified.');
} catch (error) {
  evidence.localStatus = evidence.localStatus ?? 'failed';
  evidence.failure = String(error.stack ?? error);
  throw error;
} finally {
  await writeFile(resolve(output, 'traffic-pages-browser.json'), JSON.stringify(evidence, null, 2) + '\n');
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
