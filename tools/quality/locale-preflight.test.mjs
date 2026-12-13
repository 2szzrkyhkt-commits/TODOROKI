import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/quality-audit.yml', import.meta.url), 'utf8');
const steps = workflow.split(/^      - /m).slice(1);
const find = name => {
  const matches = steps.filter(step => step.startsWith('name: '+name+'\n'));
  assert.equal(matches.length, 1, name);
  return matches[0];
};
test('existing full locale generation and verification precede browser preparation', () => {
  const generate = find('Generate production article and localized markup');
  const browser = find('Browser dependencies');
  assert(steps.indexOf(generate) < steps.indexOf(browser));
  assert(steps.findIndex(s => s.startsWith('uses: actions/setup-node@v4')) < steps.indexOf(generate));
  const commands = ['npm ci --prefix tools/locales --ignore-scripts --no-audit --no-fund', 'node tools/sync-page-discovery.mjs', 'node tools/sync-article-revival.mjs', 'node tools/locales/build.mjs', 'node tools/sync-page-discovery.mjs --xml-only', 'node tools/locales/verify.mjs'];
  assert.deepEqual(generate.split('\n').filter(line => /^          (npm|node) /.test(line)).map(line => line.trim()), commands);
  for (const step of [generate, browser]) {
    assert(step.includes("if: steps.cadence.outputs.mode != 'hourly'"));
    assert(!step.includes('continue-on-error'));
  }
  assert(!generate.includes('--inventory'));
  assert(!generate.includes('|| true'));
  assert(!browser.includes('always()'));
  assert.equal(workflow.match(/node tools\/locales\/build\.mjs/g)?.length, 1);
  assert.equal(workflow.match(/node tools\/locales\/verify\.mjs/g)?.length, 1);
  assert(workflow.includes("'tools/locales/**'"));
});
