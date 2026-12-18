import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {setImmediate} from 'node:timers/promises';
import test from 'node:test';

// Execute the real first-party scripts with a controlled DOM and region reply.
// Third-party scripts are recorded, never loaded. These assertions cover queued
// commands, not Google's automatic page_view generation or production receipt.
const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const privacySource = read('assets/privacy-controls.js');
const articleEventsSource = read('assets/article-events.js');
const consentKey = 'todoroki_privacy_v1';
const analyticsScript = 'https://www.googletagmanager.com/gtag/js?id=G-ZNSX8VRZ2S';
const pages = [
  ['/', 'index.html'],
  ['/investment-list', 'investment-list.html'],
  ['/fundamental-analysis', 'fundamental-analysis.html'],
  ['/compound-interest/', 'compound-interest/index.html'],
];

const preference = (analytics, ads = false, extra = {}) =>
  JSON.stringify({version: 1, time: Date.now(), analytics, ads, ...extra});
const storageWith = value => new Map(value === undefined ? [] : [[consentKey, value]]);
const copy = value => JSON.parse(JSON.stringify(value));

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(name, callback, options = {}) {
      const list = listeners.get(name) || [];
      list.push({callback, once: options.once === true});
      listeners.set(name, list);
    },
    dispatch(name, event = {}) {
      for (const entry of [...(listeners.get(name) || [])]) {
        entry.callback(event);
        if (entry.once) listeners.set(name, listeners.get(name).filter(item => item !== entry));
      }
    },
  };
}

function createDocument({pathname = '/', storage = new Map(), gpc = false} = {}) {
  const nodes = new Map(), scriptUrls = [], requests = [], writes = [];
  let reloads = 0, resolveRegion, rejectRegion;
  const region = new Promise((resolve, reject) => { resolveRegion = resolve; rejectRegion = reject; });
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      textContent: '', hidden: true, checked: false, disabled: false,
      setAttribute() {}, focus() {},
    });
    return nodes.get(id);
  };
  const document = {
    ...eventTarget(),
    currentScript: {hasAttribute: () => false},
    documentElement: {lang: 'ja'}, readyState: 'loading',
    querySelectorAll: () => [], querySelector: s => ['main h1','main p[data-reader-intro]','main p[data-reader-body]'].includes(s) ? {textContent:'article',closest:()=>null} : null,
    getElementById: node,
    createElement: tag => ({tag, style: {}, children: [], append(child) { this.children.push(child); }}),
    head: {append: element => { if (element.tag === 'script') scriptUrls.push(element.src); }},
    body: {append() {}},
  };
  const window = {...eventTarget()};
  const location = {pathname, origin: 'https://todoroki-gold.com', reload() { reloads++; }};
  const navigator = {globalPrivacyControl: gpc};
  const context = vm.createContext({
    document, window, location, navigator, AbortSignal,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => { storage.set(key, value); writes.push([key, value]); },
    },
    fetch: (url, options) => { requests.push({url, credentials: options.credentials, cache: options.cache}); return region; },
  });
  vm.runInContext(privacySource, context, {filename: 'assets/privacy-controls.js'});
  return {
    document, window, location, navigator, storage, nodes, scriptUrls, requests, writes,
    get reloads() { return reloads; },
    commands: () => Array.from(window.dataLayer || [], args => copy(Array.from(args))),
    async finishRegion({allowed = true, ok = true, failure = false} = {}) {
      if (failure) rejectRegion(new Error('fixture region unavailable'));
      else resolveRegion({ok, json: async () => ({optionalAllowed: allowed})});
      await setImmediate();
    },
    loadArticleEvents() { vm.runInContext(articleEventsSource, context, {filename: 'assets/article-events.js'}); },
  };
}

const configs = page => page.commands().filter(command => command[0] === 'config');
const events = page => page.commands().filter(command => command[0] === 'event');

test('each target document has one consent loader and no direct analytics tag or manual page_view', () => {
  for (const [, file] of pages) {
    const html = read(file);
    assert.equal((html.match(/<script\b[^>]*\bsrc=["']\/assets\/privacy-controls\.js(?:\?[^"']*)?["']/g) || []).length, 1, file);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["']https:\/\/(?:www\.googletagmanager\.com|www\.google-analytics\.com)/, file);
    assert.doesNotMatch(html, /gtag\s*\(\s*["'](?:config|event)["']\s*,\s*["'](?:G-[^"']+|page_view)["']/, file);
  }
});

test('unknown and refused choices never queue analytics, including after the region reply', async () => {
  for (const value of [undefined, preference(false)]) {
    for (const [pathname] of pages) {
      const page = createDocument({pathname, storage: storageWith(value)});
      assert.equal(typeof page.window.gtag, 'undefined');
      await page.finishRegion();
      assert.deepEqual(page.commands(), []);
      assert.deepEqual(page.scriptUrls, []);
      assert.deepEqual(page.writes, []);
      assert.equal(page.reloads, 0);
    }
  }
});

test('permitted analytics opt-in queues exactly one config per target document', async () => {
  for (const [pathname] of pages) {
    const page = createDocument({pathname, storage: storageWith(preference(true))});
    assert.equal(typeof page.window.gtag, 'undefined', 'no activation while the region is unknown');
    await page.finishRegion();
    assert.deepEqual(page.requests, [{url: '/api/privacy/region', credentials: 'omit', cache: 'no-store'}]);
    assert.deepEqual(page.scriptUrls, [analyticsScript]);
    assert.deepEqual(configs(page), [['config', 'G-ZNSX8VRZ2S', {
      allow_google_signals: false, allow_ad_personalization_signals: false,
    }]]);
    assert.equal(page.commands().filter(command => command[0] === 'js').length, 1);
    assert.deepEqual(events(page), []);
  }
});

test('advertising permission does not imply analytics permission', async () => {
  const page = createDocument({pathname:'/accounting-postulates',storage: storageWith(preference(false, true))});
  await page.finishRegion();
  assert.equal(typeof page.window.gtag, 'undefined');
  assert.deepEqual(page.commands(), []);
  assert.equal(page.scriptUrls.length, 1);
  assert.match(page.scriptUrls[0], /^https:\/\/pagead2\.googlesyndication\.com\//);
});

test('allowing analytics saves the choice and activates once in the reloaded document', async () => {
  const storage = new Map();
  const page = createDocument({storage});
  await page.finishRegion();
  page.nodes.get('td-analytics').checked = true;
  page.nodes.get('td-save').onclick();
  assert.equal(page.reloads, 1);
  assert.deepEqual(page.commands(), []);
  assert.equal(JSON.parse(storage.get(consentKey)).analytics, true);
  assert.equal(JSON.parse(storage.get(consentKey)).ads, false);
  const reloaded = createDocument({storage});
  await reloaded.finishRegion();
  assert.equal(configs(reloaded).length, 1);
  assert.deepEqual(reloaded.scriptUrls, [analyticsScript]);
});

test('later refusal is persisted and a fresh document no longer activates analytics', async () => {
  const storage = storageWith(preference(true, true));
  const allowed = createDocument({storage});
  await allowed.finishRegion();
  allowed.nodes.get('td-privacy-open').onclick();
  allowed.nodes.get('td-reject').onclick();
  assert.equal(allowed.reloads, 1);
  const saved = JSON.parse(storage.get(consentKey));
  assert.equal(saved.analytics, false);
  assert.equal(saved.ads, false);
  const refused = createDocument({storage});
  await refused.finishRegion();
  assert.deepEqual(refused.commands(), []);
  assert.deepEqual(refused.scriptUrls, []);
  refused.nodes.get('td-analytics').checked = true;
  refused.nodes.get('td-save').onclick();
  const allowedAgain = createDocument({storage});
  await allowedAgain.finishRegion();
  assert.equal(configs(allowedAgain).length, 1);
});

test('region denial, failed lookup, GPC and sensitive pages block a saved opt-in', async () => {
  for (const fixture of [
    {region: {allowed: false}}, {region: {ok: false}}, {region: {failure: true}},
    {gpc: true}, {pathname: '/login'}, {pathname: '/privacy'},
    {pathname: '/contact'}, {pathname: '/data-use'},
  ]) {
    const page = createDocument({...fixture, storage: storageWith(preference(true, true))});
    await page.finishRegion(fixture.region);
    assert.deepEqual(page.commands(), []);
    assert.deepEqual(page.scriptUrls, []);
    assert.equal(page.nodes.get('td-analytics').disabled, true);
    assert.equal(page.nodes.get('td-ads').disabled, true);
  }
});

test('expired, malformed and unsupported-version preferences do not activate analytics', async () => {
  for (const value of [
    preference(true, true, {time: Date.now() - 15552000001}),
    preference(true, true, {time: Date.now() + 60000}),
    preference(true, true, {time: String(Date.now())}),
    preference(true, true, {version: 2}), '{invalid',
  ]) {
    const page = createDocument({storage: storageWith(value)});
    await page.finishRegion();
    assert.deepEqual(page.commands(), []);
    assert.deepEqual(page.scriptUrls, []);
  }
});

test('opening choices and simulated same-document lifecycle events do not queue another config', async () => {
  const page = createDocument({storage: storageWith(preference(true))});
  await page.finishRegion();
  const initial = page.commands();
  for (let i = 0; i < 3; i++) {
    page.nodes.get('td-privacy-open').onclick();
    page.nodes.get('td-close').onclick();
    page.document.dispatch('DOMContentLoaded');
    page.window.dispatch('load');
    page.window.dispatch('hashchange');
    page.window.dispatch('popstate');
    page.window.dispatch('pageshow', {persisted: true});
  }
  assert.deepEqual(page.commands(), initial);
  assert.deepEqual(page.scriptUrls, [analyticsScript]);
  assert.deepEqual(page.writes, []);
});

test('fresh navigation and reload each initialize their own document exactly once', async () => {
  const storage = storageWith(preference(true));
  const documents = [];
  for (const pathname of ['/', '/investment-list', '/']) {
    const page = createDocument({pathname, storage});
    await page.finishRegion();
    documents.push(page);
    assert.equal(configs(page).length, 1);
    assert.deepEqual(page.scriptUrls, [analyticsScript]);
  }
  assert.equal(documents.reduce((sum, page) => sum + configs(page).length, 0), 3);
});

function articleClick(page, {trusted = true, prevented = false, origin = page.location.origin} = {}) {
  const link = {
    origin, pathname: '/fundamental-analysis',
    search: '?initial=123456&email=reader%40example.test', hash: '#private-input',
    dataset: {articleEvent: 'ticker_new_click'},
  };
  page.document.dispatch('click', {
    isTrusted: trusted, defaultPrevented: prevented,
    target: {closest: selector => selector === 'a[data-article-event]' ? link : null},
  });
}

test('existing article events require consent and trusted same-origin actions, and only send the path', async () => {
  for (const analytics of [false, true]) {
    const page = createDocument({storage: storageWith(preference(analytics))});
    page.loadArticleEvents();
    await page.finishRegion();
    assert.deepEqual(events(page), []);
    articleClick(page, {trusted: false});
    articleClick(page, {prevented: true});
    articleClick(page, {origin: 'https://example.test'});
    page.navigator.globalPrivacyControl = true;
    articleClick(page);
    page.navigator.globalPrivacyControl = false;
    assert.deepEqual(events(page), []);
    articleClick(page);
    assert.deepEqual(events(page), analytics
      ? [['event', 'ticker_new_click', {article_path: '/fundamental-analysis'}]]
      : []);
    assert.doesNotMatch(JSON.stringify(events(page)), /123456|reader|email|private-input/);
  }
});
