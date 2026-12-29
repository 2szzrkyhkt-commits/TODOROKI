// 原稿には公開用の平文だけを返す。通信・保存・配信を行わない。
const channels = new Set([
  'blog', 'site', 'affiliate', 'ads', 'x', 'paid',
  'donation', 'tool', 'newsletter', 'video',
])
const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' })
const isAmount = value => Number.isSafeInteger(value) && value >= 0
const normalize = text => text.normalize('NFKC').replace(/\r\n?/g, '\n')
const invisible = /[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u

// 原稿中のリンク・自動リンク化候補は公開前に別途照合する。URLはエラーにも出さない。
function hasDestination(value) {
  const text = normalize(value).replace(/([a-z\d-])。(?=[a-z]{2,}\b)/giu, '$1.')
    .replace(/。(?=(?:jp|com|info|org|net|co|io|biz|xyz|dev|app)(?![a-z0-9-]))/giu, '.')
    .replace(/(^|\s)\/(?:[a-z\d_-]+\/)*[a-z\d_-]+\.html(?:#[a-z\d_-]+)?(?=\s|$)/giu, '$1')
  return /(?:https?|ftp|file|mailto|tel|javascript|data|blob)\s*:|[/\\]{2}|www\.|[\p{L}\p{N}-]\.(?:[a-z]{2,}|xn--[\w-]+|日本|中国|みんな|東京|公司|网络|한국)|(?:\d{1,3}\.){3}\d{1,3}|[\w.-]@|&#|&(?:colon|sol|period|tab|newline);|%(?:2f|3a|5c|25)/iu.test(text)
}

function clean(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(name + ' は空欄にできません')
  const text = normalize(value).trim()
  if (/[<>\n]/u.test(text) || invisible.test(text) || hasDestination(text)) {
    throw new Error(name + ' のリンク・制御文字・タグを除いてください')
  }
  return text
}

function list(value, name) {
  if (!Array.isArray(value)) throw new Error(name + ' は配列で指定してください')
  return value.map(item => clean(item, name))
}

function amount(value) {
  if (!isAmount(value)) throw new RangeError('金額・件数は0以上の安全な整数で指定してください')
  return value
}

function total(...values) {
  return amount(values.reduce((sum, value) => sum + amount(value), 0))
}

// 税込。追加商品も同じ送料無料判定の対象で、他の費用が変わらない場合に限る。
export function compareShipping({ priceYen, thresholdYen, shippingYen, extraYen }) {
  const gapYen = Math.max(0, amount(thresholdYen) - amount(priceYen))
  if (shippingYen != null) amount(shippingYen)
  const extra = extraYen === undefined ? gapYen : amount(extraYen)
  if (extra < gapYen) throw new RangeError('追加後も送料無料条件に達しません')
  const bundleYen = total(priceYen, extra)
  const fee = gapYen === 0 ? 0 : shippingYen
  if (fee == null) return { gapYen, singleYen: null, bundleYen, differenceYen: null, cheaper: null }
  const singleYen = total(priceYen, fee)
  const differenceYen = bundleYen - singleYen
  const cheaper = differenceYen === 0 ? 'equal' : differenceYen > 0 ? 'single' : 'bundle'
  return { gapYen, singleYen, bundleYen, differenceYen, cheaper }
}

function comparison(option) {
  const label = clean(option.label, '比較項目')
  const values = [option.priceYen, option.shippingYen, option.feesYen]
  for (const value of values) if (value != null) amount(value)
  const missing = ['税込価格', '送料', '手数料'].filter((_, i) => values[i] == null)
  if (missing.length) return label + ' — 総額未確認（' + missing.join('・') + '）'
  return label + ' — 税・送料・手数料込み ' + yen.format(total(...values))
}

function calendarDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return false
  const time = Date.parse(date)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
}

function instant(value) {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).getTime()
  if (typeof value !== 'string' || !calendarDate(value.slice(0, 10))
      || !/T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)) {
    return NaN
  }
  return Date.parse(value)
}

// 旧形式 date は日本時間の当日終了まで。時刻指定はタイムゾーン必須・終了時刻を含めない。
function checkDeadline(deadline, { now = Date.now(), publishAt }) {
  if (!deadline) return {}
  if (deadline.verified !== true) return { error: '期限の根拠を確認してください' }
  let expires
  let label
  if (deadline.expiresAt != null) {
    if (typeof deadline.expiresAt !== 'string' || deadline.date != null) {
      return { error: '終了日時はタイムゾーン付きの1項目にしてください' }
    }
    expires = instant(deadline.expiresAt)
    label = deadline.expiresAt
  } else if (calendarDate(deadline.date)) {
    expires = Date.parse(deadline.date + 'T00:00:00+09:00') + 86400000
    label = deadline.date + '（日本時間、当日限り）'
  }
  const when = Math.max(instant(now), instant(publishAt ?? now))
  if (!Number.isFinite(expires) || !Number.isFinite(when)) {
    return { error: '期限と公開日時の暦日・時刻・タイムゾーンを確認してください' }
  }
  if (when >= expires) return { error: '現在または公開予定時点で期限切れです。訴求を外してください' }
  return { label }
}

function sponsored(input) {
  return input.channel === 'affiliate' || input.channel === 'ads' || input.sponsored === true
}

// HTMLは書式用の断片のみ。既存の広告・画像・リンクは配信先の差分検査に分離する。
function checkFragment(html, body) {
  if (typeof html !== 'string' || invisible.test(html)) return false
  const plain = html.replace(/<\/?(?:p|h[1-6]|strong|em|b|i|ul|ol|li|div|span|table|tr|th|td|thead|tbody|br)\s*\/?>/giu, '')
  if (/[<>]/u.test(plain)) return false
  const decoded = plain.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'").replaceAll('&amp;', '&').replaceAll('&nbsp;', ' ')
  const compact = text => normalize(text).replace(/\s/gu, '')
  return compact(decoded) === compact(body) && !hasDestination(decoded)
}

// 投稿前の保守的な上限検査。最終的な媒体側の検証も通すこと。
function xWeight(text) {
  let weight = 0
  for (const char of text.normalize('NFC')) weight += char.codePointAt(0) <= 127 ? 1 : 2
  return weight
}

export function reviewDraft(input, clock = {}) {
  const errors = []
  const warnings = []
  if (!input || !channels.has(input.channel)) return { ok: false, errors: ['未対応の媒体です'], warnings }
  if (typeof input.text !== 'string' || !input.text.trim()) return { ok: false, errors: ['本文を入力してください'], warnings }
  const body = normalize(input.text).trim()
  const title = typeof input.title === 'string' ? normalize(input.title) : ''
  const text = title + '\n' + body
  if (invisible.test(text) || /<\/?[a-z!]/iu.test(text) || hasDestination(text)) {
    errors.push('原稿中のリンク・タグ・制御文字を取り除き、掲載先を照合してください')
  }
  if (input.html != null && !checkFragment(input.html, body)) {
    errors.push('HTMLに対象外の要素または本文との差異があります。最終表示を照合してください')
  }
  if (sponsored(input) && !/^(?:【|\[|#)?(?:広告|PR|プロモーション)(?:[\s・、。:】\]]|$)/iu.test(body)) {
    errors.push('本文冒頭に広告・PR表示を入れてください')
  }
  if (input.channel === 'x' && xWeight(input.text) > 280) errors.push('Xの原稿を短くしてください')
  if (input.channel === 'donation' && !/任意/u.test(body)) errors.push('支援が任意であることを明示してください')
  const paidTotal = /支払(?:い)?総額\s*[:は]?\s*(?:税込[み]?\s*)?(?:¥\s*\d[\d,]*|\d[\d,]*\s*円)/u
  if (input.channel === 'paid' && (!paidTotal.test(body) || !input.terms)) {
    errors.push('支払総額と購入条件を確認してください')
  }
  if (input.subscription === true || /定期購入|自動更新|サブスク契約/u.test(text)) {
    if (!/初回/u.test(body) || !/次回|2回目|以降/u.test(body) || !/解約|解除/u.test(body) || !/総額/u.test(body)) {
      errors.push('初回・次回以降の料金、総額と解約条件を表示してください')
    }
  }
  if (/必ず(?:儲か|もうか|勝て|得する)|絶対に?(?:儲か|勝て|損しない)|利益保証|(?:損失|損|負け)を取り(?:戻|返)そう|広告を(?:クリック|押して|タップ)|世界一|業界最安|今買わないと損/u.test(text)) {
    errors.push('断定やクリック誘導を除き、確認できた比較条件を示してください')
  }
  if (/残り\s*\d+\s*(?:点|人|名|席|個)(?:限定|[!。\s]|$)|あと\s*\d+\s*(?:点|人|名|席|個)限定|(?:人気|売上)\s*(?:No\.?\s*1|1位)|最安(?:値|です|!)/iu.test(text)) {
    errors.push('順位・残数の根拠と対象期間を別途確認し、未確認の訴求を外してください')
  }
  if (/(?:総額|送料|手数料)(?:は|が)?\s*(?:不明|未確認|未定)/u.test(text)) {
    warnings.push('比較条件と総額を確認してください')
    if (/最安|こちらが安い|の方が安い|一番安い|お得です/u.test(text)) errors.push('総額不明の順位付けを外してください')
  }
  const deadline = checkDeadline(input.deadline, clock)
  if (deadline.error) errors.push(deadline.error)
  if (deadline.label && !body.includes(normalize(deadline.label))) errors.push('確定した期限を本文に表示してください')
  if (!input.deadline && /(?:本日|今日)(?:限定|限り|まで)|今だけ|期間限定|確認済みの期限|\d+月\d+日まで(?:限定|の特価|のセール)|限定特価/u.test(text)) {
    errors.push('期限の根拠と終了日時を登録してください')
  }
  const required = input.requiredTerms ?? []
  if (!Array.isArray(required)) errors.push('必須条件を配列で指定してください')
  else {
    const conditions = input.terms != null ? [...required, input.terms] : required
    if (conditions.some(term => typeof term !== 'string' || !term.trim() || !body.includes(normalize(term).trim()))) {
      errors.push('整形後の本文に必須条件がありません。原稿を再確認してください')
    }
  }
  return { ok: errors.length === 0, errors, warnings }
}

// 公開用CTAは同一ページの見出し、または固定した掲載元の内部記事パスに限定。
function actionLine(cta, channel) {
  if (!cta) return ''
  const label = clean(cta.label, '案内文')
  if (!cta.url) return label
  if (typeof cta.url !== 'string') throw new Error('案内先を確認してください')
  if (/^#[a-z][a-z\d_-]*$/iu.test(cta.url)) return label + ' ' + cta.url
  const host = { site: 'todoroki-gold.com', blog: 'todoroki-life.doorblog.jp' }[channel]
  if (host && cta.url.startsWith('https://' + host + '/')) {
    const path = cta.url.slice(('https://' + host).length)
    if (/^\/(?:[a-z\d_-]+\/)*[a-z\d_-]+(?:\.html)?\/?(?:#[a-z\d_-]+)?$/iu.test(path)) return label + ' ' + path
  }
  throw new Error('案内先は同一ページの見出しまたは内部記事に限定してください')
}

export function prepareCampaign(input, clock = {}) {
  const { channel, cta, deadline } = input
  if (!channels.has(channel)) throw new Error('未対応の媒体です')
  const title = clean(input.topic, 'テーマ') + '｜' + clean(input.question, '読者の判断ポイント')
  const facts = list(input.facts ?? [], '確認済みの事実')
  const steps = list(input.steps ?? [], '判断手順')
  const comparisons = (input.options ?? []).map(comparison)
  const warnings = []
  if (!facts.length) warnings.push('根拠となる事実を確認してください')
  const expires = checkDeadline(deadline, clock)
  if (expires.error) warnings.push(expires.error)
  const terms = channel === 'paid' || channel === 'donation' || input.terms != null
    ? clean(input.terms, '契約・支援条件') : ''
  const lines = [
    sponsored(input) ? '広告・PR' : '', title, ...facts, ...comparisons, ...steps,
    channel === 'paid' ? '支払総額 ' + yen.format(amount(input.priceYen)) : '',
    channel === 'donation' ? '任意の支援です。' : '', terms,
    expires.label ? '確認済みの期限 ' + expires.label : '', actionLine(cta, channel),
  ]
  const text = lines.filter(Boolean).join('\n')
  const review = reviewDraft({ ...input, title, text }, clock)
  if (channel === 'x' && xWeight(text) > 280) throw new Error('Xの原稿を短くしてください')
  if (!facts.length) review.errors.push('公開前に根拠を登録してください')
  return { channel, title, text, warnings: [...warnings, ...review.warnings], errors: review.errors, ok: !review.errors.length }
}

function ratio(value, denominator) {
  return denominator && value != null ? value / denominator : null
}

export function summarizeExperiment(variants) {
  const seen = new Set()
  return variants.map(row => {
    const { name, views, clicks, conversions, revenueYen } = row
    if (row.recordId != null) {
      if (seen.has(row.recordId)) throw new Error('同じ計測記録が重複しています')
      seen.add(row.recordId)
    }
    for (const n of [views, clicks, conversions, revenueYen]) if (n != null) amount(n)
    if ((views != null && clicks > views) || (clicks != null && conversions > clicks)) {
      throw new Error('計測値と計測の順序を確認してください')
    }
    const { confirmedYen, netSalesYen, costYen } = row
    for (const n of [confirmedYen, costYen]) if (n != null) amount(n)
    if (netSalesYen != null && !Number.isSafeInteger(netSalesYen)) throw new Error('純売上を整数円で確認してください')
    let profitYen = null
    if ([confirmedYen, netSalesYen, costYen].every(Number.isSafeInteger)) {
      const value = BigInt(confirmedYen) + BigInt(netSalesYen) - BigInt(costYen)
      profitYen = Number(value)
      if (!Number.isSafeInteger(profitYen)) throw new Error('利益が上限を超えています')
    }
    const perView = ratio(profitYen, views)
    return {
      name, views: views ?? null, clicks: clicks ?? null, conversions: conversions ?? null, revenueYen: revenueYen ?? null,
      clickRate: ratio(clicks, views), conversionRate: ratio(conversions, clicks),
      revenuePerViewYen: ratio(revenueYen, views), profitYen,
      profitPerThousandViewsYen: perView == null ? null : perView * 1000,
    }
  })
}
