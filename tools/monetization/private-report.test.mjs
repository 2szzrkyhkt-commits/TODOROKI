import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from './private-report.mjs';
const period={start:'2026-11-01',end:'2026-11-30',boundary:'Asia/Tokyo'};
const evidence={...period,medium:'main',currency:'JPY',source:'synthetic test fixture',
  ads:100,affiliateConfirmed:200,affiliatePending:900,sales:500,other:0,cost:50,cashReceived:20,
  views:500,adImpressions:100,adClicks:5,affiliateClicks:20,conversions:2,reviewedConversions:4,approvedConversions:3};
const run=(rows=[evidence],expectedMedia=['main'],p=period)=>report({period:p,expectedMedia,rows});
test('confirmed P&L excludes pending and disbursements',()=>{
  const {total:t,nextMonthlyGoal:g}=run();
  assert.equal(t.revenue,800); assert.equal(t.profit,750);assert.equal(t.cashReceived,20);
  assert.equal(t.adPageRpm,200);assert.equal(t.adCtrPct,5);assert.equal(t.conversionPct,10);assert.equal(t.approvalPct,75);
  assert.equal(t.monthlyGoal500kPct,0.15);assert.equal(g,1000);
});
test('missing medium or cost prevents claiming complete figures',()=>{
  assert.equal(run([evidence],['main','life']).total.revenue,null);
  assert.equal(run([{...evidence,cost:null}]).total.profit,null);
  assert.equal(run([]).total.cashReceived,null);
});
test('confirmed zero and negative profit are retained; zero denominators stay unknown',()=>{
  const t=run([{...evidence,ads:0,affiliateConfirmed:0,sales:0,cost:5,views:0,adImpressions:0}]).total;
  assert.equal(t.revenue,0);assert.equal(t.profit,-5);assert.equal(t.adPageRpm,null);assert.equal(t.adCtrPct,null);
});
test('refuses duplicates, currency errors and incomparable windows',()=>{
  for (const rows of [[evidence,evidence],[{...evidence,currency:'USD'}],[{...evidence,boundary:'UTC'}],[{...evidence,views:'0'}]])
    assert.throws(()=>run(rows),TypeError);
});
test('does not report monthly progress for a weekly window or invalid dates',()=>{
 const p={...period,start:'2026-11-24'};
 assert.equal(run([{...evidence,start:p.start}],['main'],p).total.monthlyGoal500kPct,null);
 assert.throws(()=>run([],['main'],{...period,end:'2026-11-31'}),TypeError);
});
