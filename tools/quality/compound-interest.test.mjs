import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const html = fs.readFileSync(new URL('../../compound-interest/index.html', import.meta.url), 'utf8');
const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const inputIds = ['initial', 'monthly', 'rate', 'years'];

// Execute the actual page script with a minimal DOM, without sending analytics.
// Browser layout, native focus/navigation and real GA4 delivery are separate checks.
function execute({ analytics = true, gpc = false, throws = false } = {}) {
  const nodes = new Map(), listeners = new Map(), events = [];
  const canvas = { clears: 0 };
  const context2d = {
    clearRect() { canvas.clears++; }, scale() {}, beginPath() {},
    lineTo() {}, moveTo() {}, stroke() {}, fillText() {}
  };
  const element = tag => ({
    tag, textContent: '', children: [],
    append(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; }
  });
  const node = id => {
    if (!nodes.has(id)) {
      const value = html.match(new RegExp('<input[^>]*id="' + id + '"[^>]*value="([^"]*)"'))?.[1] ?? '';
      nodes.set(id, {
        ...element('node'), value, clientWidth: 320, width: 320, height: 280,
        addEventListener: (name, callback) => listeners.set(id + ':' + name, callback),
        getContext: () => context2d
      });
    }
    return nodes.get(id);
  };
  const window = { devicePixelRatio: 1, addEventListener: (name, callback) => listeners.set(name, callback) };
  if (analytics) window.gtag = (...args) => {
    if (throws) throw new Error('analytics unavailable');
    events.push(JSON.parse(JSON.stringify(args)));
  };
  vm.runInNewContext(source, { document: { getElementById: node, createElement: element }, window, navigator: { globalPrivacyControl: gpc } });
  const input = (values) => inputIds.forEach((id, i) => { node(id).value = String(values[i]); });
  const click = (overrides = {}) => listeners.get('calculate:click')({ isTrusted: true, defaultPrevented: false, ...overrides });
  const result = () => ['total', 'principal', 'gain'].map(id => node(id).textContent);
  return { node, input, click, result, events, window, resize: () => listeners.get('resize')(), canvas };
}

const examples = [
  [0, '2,400,000円', '0円'],
  [3, '3,268,544円', '868,544円'],
  [5, '4,058,045円', '1,658,045円']
];

for (const [rate, total, gain] of examples) test(`published ${rate}% example matches the real calculator and annual rows`, () => {
  const page = execute();
  page.input([0, 10000, rate, 20]);
  page.click();
  assert.deepEqual(page.result(), [total, '2,400,000円', gain]);
  assert.equal(page.node('rows').children.length, 21);
  assert.deepEqual(page.node('rows').children.at(-1).children.map(n => n.textContent), ['20年', '2,400,000円', total, gain]);
  assert.ok(html.includes(`<tr><th scope="row">${rate}%</th><td>${total}</td><td>${gain}</td></tr>`));
});

test('one existing event per changed valid calculation; no initial, unchanged or resize events', () => {
  const page = execute();
  assert.deepEqual(page.events, []);
  page.click(); // The original input values have not changed.
  page.resize();
  assert.deepEqual(page.events, []);
  page.input([0, 10000, 3, 20]);
  page.click();
  page.click();
  page.input(['0', '10000.0', '3.0', '20']);
  page.click(); // The same numbers with different input formatting.
  page.resize();
  assert.deepEqual(page.events, [['event', 'calculator_run', { calculator_type: 'compound_interest' }]]);
  page.input([0, 10000, 5, 20]);
  page.click();
  assert.equal(page.events.length, 2);
  // No entered amounts, rates or periods are part of either payload.
  assert.deepEqual(page.events[1], page.events[0]);
});

test('rejected/unavailable analytics and GPC leave calculation usable without events', () => {
  for (const options of [{ analytics: false }, { gpc: true }, { throws: true }]) {
    const page = execute(options);
    page.input([0, 10000, 0, 20]);
    page.click();
    assert.deepEqual(page.result(), ['2,400,000円', '2,400,000円', '0円']);
    assert.deepEqual(page.events, []);
  }
});

test('synthetic/cancelled clicks do not count or prevent the next genuine calculation', () => {
  const page = execute();
  page.input([0, 10000, 0, 20]);
  page.click({ isTrusted: false });
  page.click({ defaultPrevented: true });
  assert.deepEqual(page.events, []);
  page.click();
  assert.equal(page.events.length, 1);
});

test('invalid inputs clear the previous result and do not count as calculations', () => {
  const page = execute();
  for (const values of [['', 10000, 3, 20], [-1, 10000, 3, 20], [0, -1, 3, 20], [0, 10000, -100, 20], [0, 10000, 101, 20], [0, 10000, 3, 0], [0, 10000, 3, 20.5], [0, 10000, 3, 81]]) {
    page.input(values);
    page.click();
    assert.deepEqual(page.result(), ['—', '—', '—']);
    assert.equal(page.node('rows').children.length, 0);
    assert.equal(page.node('error').textContent, '入力範囲を確認してください。');
  }
  assert.deepEqual(page.events, []);
  page.input([0, 10000, 0, 20]);
  page.click();
  assert.equal(page.node('error').textContent, '');
  assert.equal(page.events.length, 1);
});

test('existing initial-amount and negative-rate calculations remain correct', () => {
  const page = execute();
  page.input([100000, 0, -10, 1]);
  page.click();
  assert.deepEqual(page.result(), ['90,000円', '100,000円', '-10,000円']);
  page.input([100000, 30000, 0, 20]);
  page.click();
  assert.deepEqual(page.result(), ['7,300,000円', '7,300,000円', '0円']);
});
