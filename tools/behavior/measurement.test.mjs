import test from 'node:test'
import assert from 'node:assert/strict'
import {measureImpact} from './measurement.mjs'

const change = {targetId:'LIFE:sample', changedDate:'2026-12-29', asOf:'2027-01-29'}
function sample() {
  return Array.from({length:61}, (_, index) => ({
    targetId:change.targetId, date:new Date(Date.UTC(2026,10,29 + index)).toISOString().slice(0,10),
    source:'test-only', definition:'same-day-v1', attributed:true, finalized:true,
    views:100, impressions:80, clicks:8, conversions:2, transactions:[],
  }))
}
const week = (rows, overrides = {}) => measureImpact({...change, rows, ...overrides}).windows[0]

test('変更日を除いたJSTの前後7・14・30日を閉じた翌日から判定', () => {
  const report = measureImpact({...change, rows:sample()})
  assert.deepEqual(report.windows.map(w => [w.before.start,w.before.end,w.after.start,w.after.end,w.availableOn]), [
    ['2026-12-22','2026-12-28','2026-12-30','2027-01-05','2027-01-06'],
    ['2026-12-15','2026-12-28','2026-12-30','2027-01-12','2027-01-13'],
    ['2026-11-29','2026-12-28','2026-12-30','2027-01-28','2027-01-29'],
  ])
  for (const window of report.windows) {
    assert.equal(window.before.metrics.views, window.days*100)
    assert.equal(window.after.metrics.views, window.days*100)
    assert.equal(window.status, 'measured')
  }
  assert.equal(week(sample(), {asOf:new Date('2027-01-05T14:59:59Z')}).status, 'observing')
  assert.equal(week(sample(), {asOf:new Date('2027-01-05T15:00:00Z')}).status, 'measured')
})

test('変更日、他対象の数値は除外し、取引の売上と費用を一度だけ含める', () => {
  const rows = sample()
  rows[30].views = 40000
  rows.push({...rows[31],targetId:'OTHER',views:999})
  rows[31].transactions = [
    {id:'A:1',kind:'affiliate',amountYen:200},
    {id:'B:2',kind:'sale',grossYen:1000,refundYen:120,feeYen:50,costYen:200},
    {id:'C:3',kind:'netSale',netYen:160,costYen:20},
    {id:'D:4',kind:'expense',amountYen:270},
  ]
  const result = week(rows)
  assert.equal(result.after.metrics.views,700)
  assert.equal(result.after.metrics.clickRate,0.1)
  assert.equal(result.after.metrics.conversionRate,0.25)
  assert.equal(result.delta.profitYen,700)
  assert.equal(result.delta.profitPer1000ViewsYen,1000)
  assert.equal(result.delta.approvals,null)
})

test('未確定報酬を当初の発生日で確定し、追加計上しない', () => {
  const rows = sample()
  rows[31].finalized = false
  rows[31].transactions = [{id:'sale:1',kind:'affiliate',amountYen:250}]
  assert.equal(week(rows).delta.profitYen,null)
  rows[31].finalized = true
  assert.equal(week(rows).delta.profitYen,250)
  rows[32].transactions = rows[31].transactions
  assert.throws(() => week(rows), /取引IDが重複/)
  assert.throws(() => week([...sample(),sample()[31]]), /日付が重複/)
})

test('返金・手数料控除済みの入金への再控除を拒否', () => {
  const rows = sample()
  for (const key of ['feeYen','refundYen']) {
    rows[31].transactions = [{id:'order:1',kind:'netSale',netYen:100,costYen:20,[key]:5}]
    assert.throws(() => week(rows), /余分な控除/)
  }
})

test('日次欠測、未帰属、費用未確認、ゼロ実績の区別', () => {
  const rows = sample()
  rows[31].attributed = false
  assert.deepEqual(week(rows).after.unattributedDates,['2026-12-30'])
  assert.equal(week(rows).delta.profitYen,null)
  rows[31].attributed = true
  delete rows[31].transactions
  assert.equal(week(rows).after.metrics.clickRate,0.1)
  assert.equal(week(rows).after.metrics.profitYen,null)
  rows.splice(31,1)
  assert.equal(week(rows).after.metrics.views,null)
  assert.deepEqual(week(rows).after.missingDates,['2026-12-30'])
  assert.equal(week(rows).before.metrics.profitYen,0)
})

test('0分母を0%とせず、未計測指標は保留', () => {
  const rows = sample().map(r=>({...r,views:0,clicks:0,impressions:0,conversions:0}))
  const result = week(rows)
  assert.equal(result.after.metrics.clickRate,null)
  assert.equal(result.after.metrics.conversionRate,null)
  assert.equal(result.delta.profitPer1000ViewsYen,null)
  assert.equal(result.status,'hold')
})

test('同時改稿は差を残して採否を保留、比較定義変更は差を出さない', () => {
  const rows = sample()
  const result = week(rows,{confounders:['同時改稿']})
  assert.equal(result.status,'hold')
  assert.equal(result.delta.views,0)
  for (const row of rows.slice(31)) row.definition = 'different'
  assert.equal(week(rows).delta.views,null)
  assert.equal(week(rows).status,'hold')
})

test('空の測定計画、存在しない暦日、うるう日、負の利益', () => {
  assert.equal(week([]).status,'hold')
  assert.throws(() => week([], {changedDate:'2026-02-29'}))
  assert.equal(week([], {changedDate:'2028-03-01'}).before.end,'2028-02-29')
  const rows = sample()
  rows[31].transactions = [{id:'X:1',kind:'expense',amountYen:100}]
  assert.equal(week(rows).delta.profitYen,-100)
})

test('表示0・クリック3・発生5は期中合計で異常が消えても判定と比率を保留', () => {
  const rows = sample()
  Object.assign(rows[31], {impressions:0, clicks:3, conversions:5})
  for (const window of measureImpact({...change, rows}).windows) {
    assert.equal(window.status, 'hold')
    assert.equal(window.after.anomalies[0].date, '2026-12-30')
    assert.equal(window.after.anomalies[0].issues.length, 2)
    assert.equal(window.after.metrics.clickRate, null)
    assert.equal(window.after.metrics.conversionRate, null)
    assert.equal(window.delta.profitYen, null)
    assert.ok(window.reasons.some(reason => reason.includes('要確認')))
  }
})

test('複数注文を含む場合と表示超過は独立に保留。有効な境界値は集計する', () => {
  for (const issue of [{conversions:9}, {impressions:7}, {clicks:-1}, {clicks:0, conversions:1}]) {
    const rows = sample()
    Object.assign(rows[29], issue)
    assert.equal(week(rows).status, 'hold')
    assert.equal(week(rows).before.metrics.conversionRate, null)
  }
  const valid = sample().map(row => ({...row, impressions:3, clicks:3, conversions:3}))
  assert.equal(week(valid).status, 'measured')
  assert.equal(week(valid).after.metrics.conversionRate, 1)
})
