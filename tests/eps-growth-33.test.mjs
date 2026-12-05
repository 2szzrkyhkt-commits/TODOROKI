import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Preserve the repository's no-package.json layout; load this JS module as ESM.
const code = await readFile(new URL('../equity/eps-growth-33.js', import.meta.url), 'utf8');
const {evaluateEpsGrowth: assess} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('latest loss stays in fixed final three: 0%, not 60%', () => {
  const r = assess([100,100,100,100,100,100,160,160,160,-20]);
  assert.equal(r.pastAverage,100); assert.equal(r.recentAverage,100);
  assert.equal(r.growthPercent,0); assert.equal(r.passes33Percent,false);
  assert.deepEqual(r.pastYearIndices,[0,1,2]); assert.deepEqual(r.recentYearIndices,[7,8,9]);
});
test('inclusive 33% threshold uses unrounded values', () => {
  assert.equal(assess([100,100,100,100,100,100,100,133,133,133]).passes33Percent,true);
  for (const n of [132.99,132.999]) assert.equal(assess([100,100,100,100,100,100,100,n,n,n]).passes33Percent,false);
  assert.equal(assess([.1,.1,.1,.1,.1,.1,.1,.133,.133,.133]).passes33Percent,true);
});
test('zero years retain their positions and are not losses', () => {
  const r = assess([0,100,200,100,100,100,100,0,200,400]);
  assert.equal(r.pastAverage,100); assert.equal(r.recentAverage,200); assert.equal(r.lossYears,0);
});
test('two separated losses retain fixed first three', () => {
  const r = assess([100,-10,100,100,100,100,-20,100,100,100]);
  assert.equal(r.pastAverage,190/3); assert.equal(r.lossYears,2); assert.equal(r.eligible,true);
});
test('existing consecutive-loss and three-loss exclusions remain', () => {
  assert.match(assess([100,100,100,-10,-20,100,100,133,133,133]).reason,/2年連続/);
  assert.match(assess([100,-10,100,-20,100,-30,100,200,200,200]).reason,/3回/);
});
test('nonpositive baseline is uncomputable, not an infinite growth rate', () => {
  for (const v of [[-10,0,10,100,100,100,100,100,100,100],[-30,10,-10,100,100,100,100,100,100,100]]) {
    const r = assess(v); assert.equal(r.eligible,false); assert.equal(r.growthPercent,null); assert.equal(r.passes33Percent,null);
    assert.ok(r.pastAverage <= 0); assert.match(r.reason,/最初3期/);
  }
});
test('missing, sparse and nonnumeric inputs do not become zero', () => {
  for (const input of [Array(10),[1,2,3],null,...[null,undefined,NaN,Infinity,'0'].map(v=>[100,100,100,100,v,100,100,200,200,200])]) {
    assert.equal(assess(input).eligible,false); assert.equal(assess(input).growthPercent,null);
  }
});
test('no new CV or ten-year-average eligibility gate', () => {
  assert.equal(assess([100,100,100,100000,100,100,100,133,133,133]).passes33Percent,true);
});
test('overflow stays uncomputable', () => {
  const r = assess([1e308,1e308,1e308,1,1,1,1,1,1,1]); assert.equal(r.eligible,false); assert.equal(r.passes33Percent,null);
});
