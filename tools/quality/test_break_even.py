"""Run the real break-even script offline, using Fraction as an independent oracle."""
import json
from fractions import Fraction
from math import ceil, floor
from pathlib import Path
import random
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
PAGE = ROOT / "break-even/index.html"
DICTIONARY = ROOT / "tools/locales/dictionary/break-even.json"

HARNESS = r"""
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const html = fs.readFileSync('break-even/index.html','utf8');
const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const {cases, lang, strings} = JSON.parse(fs.readFileSync(0, 'utf8'));
const ids = ['fixed','price','variable','target'];
const names = ['qty','sales','ratio','goalqty','goalsales','wholeSales','wholeProfit'];
const nodes = {}, events = [];
for (const [, tag, id] of html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"[^>]*>/g)) {
  assert(!nodes[id], id);
  nodes[id] = {
    tag, textContent:'', handlers:{},
    value: html.match(new RegExp('<input[^>]*id="'+id+'"[^>]*value="([^"]*)"'))?.[1] || '',
    addEventListener(type, fn) { this.handlers[type] = fn; }
  };
}
const navigator = {globalPrivacyControl: false};
const context = {
  navigator, document: {documentElement: {lang}, getElementById: id => nodes[id]},
  window: {gtag(...args){ events.push(args); }}
};
// Exercise translated literals only. Full document generation is a separate check.
const localized = source.replace(/'([^'\r\n]*[ぁ-ヿ㐀-鿿][^'\r\n]*)'/gu, (s, key) => {
  if (lang === 'ja') return s;
  assert(strings[key], key);
  return JSON.stringify(strings[key]);
});
vm.runInNewContext(localized, context, {timeout:2000});
const values = () => names.map(k => nodes[k].textContent);
const initial = values();
function submit(trusted){
  let prevented = false;
  nodes.calculator.handlers.submit({isTrusted:trusted, preventDefault(){prevented = true;}});
  assert(prevented);
}
assert.equal(nodes.calculator.tag, 'form');
submit(false);
assert.equal(events.length, 0);
navigator.globalPrivacyControl = true;
submit(true);
assert.equal(events.length, 0);
navigator.globalPrivacyControl = false;
const results = [];
for (const row of cases) {
  for (const [i, key] of ids.entries()) {
    nodes[key].value = row[i];
    nodes[key].handlers.input();
    assert(values().every(x => x === '—'));
  }
  const before = events.length;
  submit(true);
  const error = nodes.error.textContent;
  if (error) {
    assert(values().every(x => x === '—'));
    assert.equal(events.length, before);
  } else {
    assert.equal(events.length, before + 1);
    assert.equal(JSON.stringify(events.at(-1)),
      JSON.stringify(['event','calculator_run',{calculator_type:'break_even'}]));
  }
  results.push({values:values(),error});
}
process.stdout.write(JSON.stringify({initial,results}));
"""


def run_page(cases, lang='ja'):
    strings = {}
    if lang != 'ja':
        i = ['en', 'es', 'pt', 'zh-Hans', 'zh-Hant'].index(lang)
        for name in ['06', '0a', 'break-even']:
            rows = json.loads((DICTIONARY.parent / f'{name}.json').read_text(encoding='utf-8'))
            strings.update({key: row[i] for key, row in rows.items()
                            if key in ('個', '円') or name == 'break-even'})
    result = subprocess.run(
        ['node', '-e', HARNESS], cwd=ROOT, text=True, capture_output=True, timeout=15,
        input=json.dumps(dict(cases=cases, lang=lang, strings=strings)),
    )
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


def expected(row):
    fixed, price, variable, target = map(Fraction, row)
    margin = price - variable
    qty = ceil(fixed / margin)
    goal = ceil((fixed + target) / margin)

    def rounded(value):
        return floor(value + Fraction(1, 2))

    def yen(value):
        return f'{rounded(value):,}円'

    bps = rounded(10000 * margin / price)
    ratio = f'{bps // 100}.{bps % 100:02d}%'
    if not bps:
        ratio = '< 0.01%'
    if variable > 0 and bps == 10000:
        ratio = '> 99.99%'
    return [f'{qty:,}個', yen(fixed * price / margin), ratio, f'{goal:,}個',
            yen((fixed + target) * price / margin), yen(goal * price), yen(goal * margin - fixed)]


class BreakEven(unittest.TestCase):
    def test_example_and_rounding(self):
        cases = [
            ['1000', '500', '200', '300'],
            ['300', '1.2', '1', '0'],
            ['300', '1.199999999999', '1', '0'],
            ['0', '.50', '0', '.5'],
            ['0', '1', '0', '0'],
            ['1e12', '1e12', '999999999999.999999999999', '1e12'],
            ['1e-12', '1.5e-11', '0.000000000014', '9e-12'],
            ['100', '1e12', '0.01', '100'],
        ]
        rng = random.Random(20261216)
        for _ in range(100):
            fixed, variable, delta, target = [rng.randrange(1, 1000000) for _ in range(4)]
            cases.append([f'{n}e-2' for n in (fixed, variable + delta, variable, target)])
        state = run_page(cases)
        self.assertEqual(state['initial'], expected(['1000000', '2000', '1200', '500000']))
        for row, result in zip(cases, state['results'], strict=True):
            self.assertFalse(result['error'], row)
            self.assertEqual(result['values'], expected(row), row)

    def test_invalid_inputs_and_recovery(self):
        cases = [['1', '2', '2', '1'], ['3', '2', '4', '2'], ['1', '0', '0', '1']]
        for x in ['', ' ', '-1', '1e13', '1000000000000.000000000001',
                  '1e-13', '1e20000', '1e-9000', '.', 'NaN', 'Infinity']:
            cases.append([x, '5', '1', '2'])
        cases.append(['1', '2', '1', '0'])
        results = run_page(cases)['results']
        for result in results[:-1]:
            self.assertTrue(result['error'])
        self.assertEqual(results[-1]['values'], expected(cases[-1]))

    def test_locales(self):
        html = PAGE.read_text(encoding='utf-8')
        rows = json.loads(DICTIONARY.read_text(encoding='utf-8'))
        for key, row in rows.items():
            self.assertIn(key, html)
            self.assertEqual(len(row), 5)
            for value in row:
                self.assertTrue(value.strip())
                self.assertNotRegex(value, r'[ぁ-ヿ]|https?://')
        for lang, unit in [('en',' unit'), ('es',' unidad'), ('pt',' unidade'),
                           ('zh-Hans','件'), ('zh-Hant','件')]:
            results = run_page([['1','2','1','0'], ['1','1','1','0']], lang)['results']
            self.assertEqual(results[0]['values'][0], '1'+unit)
            self.assertIn('JPY', results[0]['values'][5])
            self.assertTrue(results[1]['error'])
            self.assertNotRegex(results[1]['error'], r'[ぁ-ヿ]')


if __name__ == '__main__':
    unittest.main()
