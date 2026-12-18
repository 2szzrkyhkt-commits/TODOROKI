'use strict';

// Lightweight DOM doubles exercise the real ui.js against a synthetic office.view
// payload. This is a rendering/dispatch regression, not a browser layout test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag, text = '') {
    this.tag = tag;
    this.ownText = text;
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this.value = '';
  }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = children; this.ownText = ''; }
  set textContent(text) { this.replaceChildren(); this.ownText = String(text); }
  get textContent() { return this.ownText + this.children.map(c => c instanceof Element ? c.textContent : String(c)).join(''); }
  get childElementCount() { return this.children.length; }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  removeAttribute(key) { delete this.attrs[key]; }
  addEventListener(key, handler) { this['on' + key] = handler; }
  add(option) { if (!this.children.length) this.value = option.value; this.append(option); }
  remove() {}
  focus() {}
  close() { this.open = false; }
  showModal() { this.open = true; }
}
const pages = {home:'経営概況', org:'AI組織', jobs:'業務台帳', money:'財務', audit:'監査と安全管理'};
const fixture = JSON.parse(fs.readFileSync(0, 'utf8'));
const protectedMode = process.argv[2] === 'protected';
fixture.protected = protectedMode;
fixture.recovery_pending = protectedMode;
const elements = new Map();
const node = selector => {
  if (!elements.has(selector)) elements.set(selector, new Element(selector));
  return elements.get(selector);
};
const tabs = Object.keys(pages).map(page => Object.assign(new Element('button'), {dataset:{page}}));
const document = {
  querySelector: node,
  querySelectorAll: selector => selector === 'nav button' ? tabs : [...tabs, node('#logout'), node('#refresh')],
  createElement: tag => new Element(tag),
  createTextNode: text => new Element('#text', text),
};
const requests = [];
const context = vm.createContext({
  document, Node: Element,
  Option: class extends Element { constructor(text, value) { super('option', text); this.value = value; } },
  window:{scrollTo(){}, addEventListener(){}},
  location:{replace(){}},
  fetch: async url => {
    requests.push(url);
    return {ok:true, status:200, json:async () => fixture};
  },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, 'ui.js'), 'utf8'), context);

(async () => {
  // Wait for the real bootstrap refresh to complete.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[0], '/state');
  const content = node('#content');
  assert.match(content.textContent, /経営概況/, 'initial refresh must render the dashboard');
  for (const tab of tabs) {
    tab.onclick();
    assert.ok(content.textContent.includes(pages[tab.dataset.page]), tab.dataset.page + ' must render');
    assert.equal(tab.attrs['aria-current'], 'page');
    assert.equal(tabs.filter(t => t.attrs['aria-current'] === 'page').length, 1);
    if (protectedMode) assert.match(content.textContent, /復元後の人事候補は保留中/);
  }
  tabs[1].onclick();
  const buttonByText = (root, text) => {
    if (root.tag === 'button' && root.textContent === text) return root;
    for (const child of root.children) {
      if (!(child instanceof Element)) continue;
      const found = buttonByText(child, text);
      if (found) return found;
    }
  };
  buttonByText(content, '人事').onclick();
  assert.match(content.textContent, /人事候補と個体別評価/);
  if (protectedMode) {
    tabs[0].onclick();
    assert.match(content.textContent, /署名決裁は専用端末で実施/);
    tabs[2].onclick();
    assert.match(content.textContent, /保護台帳は参照専用/);
  }
  assert.deepEqual(requests, ['/state'], 'navigation and read-only views must not issue commands');
  console.log((protectedMode ? 'protected' : 'demo') + ': initial refresh, five tabs, HR subpage and read-only navigation passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
