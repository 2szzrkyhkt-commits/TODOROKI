/**
 * One daily snapshot per target and JST date. Replace the original day's row
 * when a delayed approval arrives. A source is an internal evidence ID, and
 * definition identifies the source mix, denominators and accounting basis.
 * Use attributed:true only for this exact target. Use finalized:true and an
 * explicit transactions:[] only if income and expenses are both reconciled.
 * Transaction IDs must be stable and unique across sources and days.
 */
const fields = [
  'views', 'impressions', 'clicks', 'conversions', 'approvals', 'denials',
  'searchImpressions', 'searchClicks', 'uses', 'completions', 'internalClicks',
  'returnVisits', 'workMinutes', 'corrections', 'inquiries',
]

function calendarDate(value) {
  if (value instanceof Date) {
    return new Date(value.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new RangeError('日本時間の暦日 YYYY-MM-DD または Date を指定してください')
  }
  return value
}

function shift(day, offset) {
  return new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10)
}

const identifier = value => typeof value === 'string' && value.length > 0 && value.trim() === value
const count = value => Number.isSafeInteger(value) && value >= 0
const ratio = (n, d) => n !== null && d > 0 ? n / d : null

// A multi-order or delayed-conversion definition needs reconciliation before
// comparing it with a click-based funnel. Never clamp the recorded counts.
function checkCounts(row) {
  const issues = []
  for (const field of fields) {
    if (row[field] != null && !count(row[field])) issues.push(field + ' の計測値が不正')
  }
  if (count(row.clicks) && count(row.impressions) && row.clicks > row.impressions) {
    issues.push('クリック数が表示数を超過')
  }
  if (count(row.conversions) && count(row.clicks) && row.conversions > row.clicks) {
    issues.push('発生件数がクリック数を超過。複数注文・帰属日の定義を要確認')
  }
  return issues
}

function total(values) {
  if (!values.every(Number.isSafeInteger)) return null
  const sum = values.reduce((acc, value) => acc + BigInt(value), 0n)
  return Number.isSafeInteger(Number(sum)) ? Number(sum) : null
}

// Mutually exclusive forms prevent deducting refunds or fees from net cash twice.
function transactionProfit(tx) {
  const amounts = {
    affiliate: ['amountYen'], // confirmed commission
    sale: ['grossYen', 'refundYen', 'feeYen', 'costYen'],
    netSale: ['netYen', 'costYen'], // net of refunds and fees
    expense: ['amountYen'], // separate direct expense only
  }
  if (!tx || !identifier(tx.id) || !Object.hasOwn(amounts, tx.kind)) {
    throw new TypeError('取引IDまたは取引区分が不正です')
  }
  const required = amounts[tx.kind]
  if (!required.every(key => count(tx[key]) || (key === 'netYen' && Number.isSafeInteger(tx[key])))
      || Object.keys(tx).some(key => !['kind', 'id', ...required].includes(key))) {
    throw new TypeError('取引金額の欠測・余分な控除・入力形式を確認してください')
  }
  switch (tx.kind) {
    case 'affiliate': return tx.amountYen
    case 'expense': return -tx.amountYen
    case 'netSale': return total([tx.netYen, -tx.costYen])
    case 'sale': return total([tx.grossYen, -tx.refundYen, -tx.feeYen, -tx.costYen])
  }
}

function summarizePeriod(start, days, today, daily) {
  const end = shift(start, days - 1)
  const missingDates = []
  const unattributedDates = []
  const pendingDates = []
  const anomalies = []
  const observations = []
  for (let i = 0; i < days; i++) {
    const day = shift(start, i)
    if (day >= today) break
    const row = daily.get(day)
    if (!row || !identifier(row.source) || !identifier(row.definition)) {
      missingDates.push(day)
    } else if (row.attributed !== true) {
      unattributedDates.push(day)
    } else {
      observations.push(row)
      const issues = checkCounts(row)
      if (issues.length) anomalies.push({date: day, issues})
      if (row.finalized !== true || !Array.isArray(row.transactions)) pendingDates.push(day)
    }
  }
  const definitions = [...new Set(observations.map(row => row.definition))]
  const complete = observations.length === days && definitions.length === 1
  const metrics = {}
  for (const key of fields) {
    const values = observations.map(row => row[key])
    metrics[key] = complete && values.every(count) ? total(values) : null
  }
  metrics.clickRate = anomalies.length ? null : ratio(metrics.clicks, metrics.impressions)
  metrics.conversionRate = anomalies.length ? null : ratio(metrics.conversions, metrics.clicks)
  metrics.profitYen = complete && !pendingDates.length
    ? total(observations.flatMap(row => row.transactions.map(transactionProfit)))
    : null
  metrics.profitPer1000ViewsYen = metrics.profitYen !== null && metrics.views > 0
    ? metrics.profitYen / metrics.views * 1000
    : null
  return {
    start, end, missingDates, unattributedDates, pendingDates, anomalies, definitions,
    sources: [...new Set(observations.map(row => row.source))], metrics,
  }
}

/**
 * Returns descriptive changes only. 'measured' does not imply causality,
 * statistical significance or authorization to roll out the change.
 * Row fields: targetId, date, source, definition, attributed, fields above,
 * finalized, transactions. Null/omitted metrics stay unknown. Supply a single
 * reconciled snapshot. Duplicate dates or transactions require source review.
 */
export function measureImpact({targetId, changedDate, asOf = new Date(), rows = [], confounders = []}) {
  if (!identifier(targetId) || !Array.isArray(rows) || !Array.isArray(confounders)
      || !confounders.every(identifier)) throw new TypeError('対象ID・日次行・同時変更を確認してください')
  const changed = calendarDate(changedDate)
  const today = calendarDate(asOf)
  const earliest = shift(changed, -30)
  const latest = shift(changed, 30)
  const daily = new Map()
  const transactions = new Set()
  for (const row of rows) {
    if (row.targetId !== targetId) continue
    const day = calendarDate(row.date)
    if (day === changed || day >= today || day < earliest || day > latest) continue
    if (daily.has(day)) throw new Error('同じ対象の同じ日付が重複しています。原票を更新してください')
    if (row.attributed === true && Array.isArray(row.transactions)) {
      for (const tx of row.transactions) {
        if (!identifier(tx?.id)) throw new Error('取引IDが必要です')
        if (transactions.has(tx.id)) throw new Error('取引IDが重複しています。承認は元の取引に反映してください')
        transactions.add(tx.id)
      }
    }
    daily.set(day, row)
  }
  const windows = [7, 14, 30].map(days => {
    const before = summarizePeriod(shift(changed, -days), days, today, daily)
    const after = summarizePeriod(shift(changed, 1), days, today, daily)
    const availableOn = shift(after.end, 1)
    const reasons = []
    if (today < availableOn) reasons.push('観測期間未了')
    if (before.missingDates.length || after.missingDates.length) reasons.push('日次原票不足')
    if (before.unattributedDates.length || after.unattributedDates.length) reasons.push('帰属不明')
    if (before.pendingDates.length || after.pendingDates.length) reasons.push('収益または費用未確定')
    const anomalous = before.anomalies.length > 0 || after.anomalies.length > 0
    if (anomalous) reasons.push('日次計測値・集計定義を要確認')
    const mixed = new Set([...before.definitions, ...after.definitions]).size > 1
    if (mixed) reasons.push('集計定義の不一致')
    const delta = {}
    for (const [metric, value] of Object.entries(before.metrics)) {
      const observed = after.metrics[metric]
      delta[metric] = null
      if (mixed || anomalous || value === null || observed === null) continue
      delta[metric] = fields.includes(metric) || metric === 'profitYen'
        ? total([observed, -value]) : observed - value
    }
    if ([before, after].some(period => period.metrics.profitPer1000ViewsYen === null)) {
      reasons.push('利益または閲覧分母を確認できない')
    }
    if (confounders.length) reasons.push('同時変更等の影響あり')
    let status = 'measured'
    if (reasons.length) status = today < availableOn && !anomalous ? 'observing' : 'hold'
    return {days, before, after, availableOn, status, reasons, delta}
  })
  return {targetId, changedDate:changed, asOf:today, confounders, windows}
}
