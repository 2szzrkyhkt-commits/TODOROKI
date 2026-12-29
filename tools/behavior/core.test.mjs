import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { compareShipping, prepareCampaign, reviewDraft, summarizeExperiment } from './core.mjs'

const sample = {
  channel: 'blog', topic: '買い足し', question: '送料込みで比べると？',
  facts: ['総額で比較します。'], steps: ['必要な商品の数量を確認しましょう。'],
  sources: ['https://private.invalid'],
}
const clock = { now: '2026-12-29T11:50:00+09:00' }
const single = { priceYen: 2185, thresholdYen: 3300 }
const draft = { channel: 'blog', text: '例では、10枚は店頭400円。ネットは送料込み550円。' }

for (const [fee, singleYen, differenceYen, cheaper] of [
  [0, 2185, 1115, 'single'], [550, 2735, 565, 'single'], [1114, 3299, 1, 'single'],
  [1115, 3300, 0, 'equal'], [1116, 3301, -1, 'bundle'], [null, null, null, null],
]) {
  test('単品送料 ' + fee, () => {
    assert.deepEqual(compareShipping({ ...single, shippingYen: fee }),
      { gapYen: 1115, singleYen, bundleYen: 3300, differenceYen, cheaper })
  })
}

test('割増、既達と不正金額', () => {
  assert.equal(compareShipping({ ...single, shippingYen: 550, extraYen: 1300 }).differenceYen, 750)
  assert.equal(compareShipping({ priceYen: 3301, thresholdYen: 3300 }).singleYen, 3301)
  assert.throws(() => compareShipping({ ...single, extraYen: 1114 }))
  for (const value of [-1, Number.MAX_SAFE_INTEGER, 0.5, '550']) {
    assert.throws(() => compareShipping({ ...single, shippingYen: value }))
  }
})

for (const channel of ['blog', 'site', 'affiliate', 'ads', 'x', 'paid', 'donation', 'tool', 'newsletter', 'video']) {
  test(channel + ' の成形後検査', () => {
    const terms = '単発。追加料金はありません。'
    const result = prepareCampaign({ ...sample, channel, terms, priceYen: 220 })
    assert.equal(result.ok, true, result.errors.join())
    assert.ok(reviewDraft({ ...result, terms }).ok)
    assert.doesNotMatch(result.text, /private|https:/)
    if (['affiliate', 'ads'].includes(channel)) assert.match(result.text, /^広告・PR/)
    if (channel === 'donation') assert.match(result.text, /任意/)
    if (channel === 'paid') assert.match(result.text, /支払総額.*220/)
  })
}

test('根拠や比較条件の欠測・ゼロ円・断定抑制', () => {
  const item = { label: 'A', priceYen: 220, shippingYen: 0 }
  const incomplete = prepareCampaign({ ...sample, options: [item] })
  assert.match(incomplete.text, /総額未確認.*手数料/)
  assert.ok(incomplete.warnings.length)
  assert.equal(prepareCampaign({ ...sample, facts: [] }).ok, false)
  assert.equal(prepareCampaign({ ...sample, options: [item], facts: ['こちらが安い'] }).ok, false)
  const complete = prepareCampaign({ ...sample, options: [{ ...item, feesYen: 0 }] })
  assert.match(complete.text, /送料・手数料込み.*220/)
  assert.deepEqual(complete.warnings, [])
})

test('期限は日本時間の当日終了まで有効で公開直前に再判定', () => {
  const deadline = { verified: true, date: '2026-12-29' }
  const first = prepareCampaign({ ...sample, deadline }, clock)
  assert.equal(first.ok, true)
  assert.ok(reviewDraft({ ...first, deadline }, { ...clock, publishAt: '2026-12-29T14:59:59Z' }).ok)
  assert.equal(reviewDraft({ ...first, deadline }, { ...clock, publishAt: '2026-12-29T15:00:00Z' }).ok, false)
  assert.equal(prepareCampaign({ ...sample, deadline }, { now: '2026-12-30T11:30:00+09:00' }).ok, false)
  assert.equal(reviewDraft({ ...first, deadline, text: '期限の記載を消す' }, clock).ok, false)
})

test('タイムゾーン、実在日、期限根拠の検査', () => {
  for (const deadline of [
    { date: '2026-12-29' }, { verified: true, date: '2027-02-29' },
    { verified: true, expiresAt: '2026-12-29T12:00:00' },
    { verified: true, expiresAt: '2026-12-29T11:50:00+09:00' },
  ]) {
    const result = prepareCampaign({ ...sample, deadline }, clock)
    assert.equal(result.ok, false)
    assert.doesNotMatch(result.text, /確認済みの期限/)
  }
  const deadline = { verified: true, expiresAt: '2026-12-29T02:55:00Z' }
  assert.ok(prepareCampaign({ ...sample, deadline }, clock).ok)
  assert.equal(prepareCampaign({ ...sample, deadline }, { ...clock, publishAt: '2026-12-29T12:00:00+09:00' }).ok, false)
})

test('媒体整形後に広告・条件が欠落したときは差し止め', () => {
  for (const channel of ['ads', 'affiliate']) assert.equal(reviewDraft({ ...draft, channel }).ok, false)
  assert.equal(reviewDraft({ ...draft, channel: 'video', sponsored: true }).ok, false)
  assert.equal(reviewDraft({ ...draft, requiredTerms: ['返品不可'] }).ok, false)
  assert.equal(reviewDraft({ ...draft, text: '初回は無料の定期購入。' }).ok, false)
  assert.equal(reviewDraft({ ...draft, text: '今だけ、広告をクリック' }).ok, false)
  assert.equal(reviewDraft({ ...draft, text: 'これは説明です。LIFEの例。日本では。' }).ok, true)
  assert.equal(reviewDraft({ ...draft, text: '必ず儲かります' }).ok, false)
})

test('Xは短縮で条件を消さず、超過は原稿に戻す', () => {
  assert.equal(reviewDraft({ channel: 'x', text: '長'.repeat(140) }).ok, true)
  assert.equal(reviewDraft({ channel: 'x', text: '長'.repeat(141) }).ok, false)
  assert.throws(() => prepareCampaign({ ...sample, channel: 'x', facts: ['条件', '長'.repeat(150)] }))
})

test('独立検査で指摘された金額・限定性・広告誘導・損失追跡・ドメイン表記', () => {
  const paid = { channel: 'paid', text: '支払総額 未定、送料500円。単発', terms: '単発' }
  assert.equal(reviewDraft(paid).ok, false)
  assert.equal(reviewDraft({ ...paid, text: '支払総額 1,500円。単発' }).ok, true)
  for (const text of ['送料は未定ですが、最安です。', '残り3個！', '本日限り', '2025年12月31日まで限定特価',
    '今すぐ広告を押して応援！', '損を取り返そう', '参照 例え。jp']) {
    assert.equal(reviewDraft({ ...draft, text }).ok, false, text)
  }
  for (const text of ['送料は未定です。総額の比較を保留します。', 'あと3個で送料が無料になる例です。', '購入は見送れます。']) {
    assert.equal(reviewDraft({ ...draft, text }).ok, true, text)
  }
})

test('外部リンク、偽装、他媒体への誘導、入力からの許可は無効', () => {
  for (const url of ['https://outside.invalid', 'https://todoroki-gold.com/', 'https://todoroki-life.doorblog.jp/out?to=x',
    'https://todoroki-life.doorblog.jp/../out', 'https://todoroki-life.doorblog.jp.evil.invalid/a',
    'https://todoroki-life.doorblog.jp//outside.invalid', 'https://todoroki-life.doorblog.jp/%2f%2fexample.invalid', '//example.invalid']) {
    assert.throws(() => prepareCampaign({ ...sample, cta: { label: '比較', url } }, { approvedExternalUrls: [url] }))
  }
  const same = prepareCampaign({ ...sample, cta: { label: '比較', url: 'https://todoroki-life.doorblog.jp/archives/123.html' } })
  assert.ok(same.ok)
  assert.match(same.text, /比較 \/archives\/123\.html/)
  for (const text of ['外部example.orgです', 'ｅｘａｍｐｌｅ．ｃｏｍ', 'https&colon;//x.com', 'x\u200b.com', 'https://outside.invalid', 'javascript:alert(1)']) {
    assert.equal(reviewDraft({ ...draft, text }).ok, false)
  }
})

test('HTMLは同じ内容の書式断片のみ許可', () => {
  assert.ok(reviewDraft({ ...draft, html: '<p>' + draft.text + '</p>' }).ok)
  for (const html of ['<br/>', '<img src="https://example.invalid">', '<a href="/go">例</a>', '<p onclick="send()">例</p>',
    '<button formaction="//example.invalid">移動</button>', '<meta http-equiv="refresh">', '<style>body{display:none}</style>']) {
    assert.equal(reviewDraft({ ...draft, html }).ok, false)
  }
})

test('計測の欠測、利益と二重計上', () => {
  const row = { name: 'A', views: 100, clicks: 10, conversions: 1, revenueYen: 300, confirmedYen: 100, netSalesYen: 200, costYen: 50, recordId: 'A-7' }
  const [r, s, z] = summarizeExperiment([row, { views: 20, clicks: null, conversions: null }, { views: 0, clicks: 0, conversions: 0, revenueYen: 0 }])
  assert.deepEqual([r.clickRate, r.conversionRate, r.revenuePerViewYen, r.profitYen, r.profitPerThousandViewsYen], [.1, .1, 3, 250, 2500])
  assert.deepEqual([s.clickRate, s.revenuePerViewYen, s.profitYen, z.clickRate, z.revenueYen], [null, null, null, null, 0])
  assert.throws(() => summarizeExperiment([row, row]))
  assert.throws(() => summarizeExperiment([{ ...row, clicks: 101 }]))
})

test('CLIは繰り返し検査しても元原稿を変更せず、不備を終了コード2で返す', () => {
  const dir = mkdtempSync(join(tmpdir(), 'behavior-'))
  const file = join(dir, 'draft.json')
  const cli = fileURLToPath(new URL('cli.mjs', import.meta.url))
  const run = () => spawnSync(process.execPath, [cli, 'review', file], { encoding: 'utf8' })
  try {
    writeFileSync(file, JSON.stringify(draft))
    const first = run()
    assert.equal(first.status, 0)
    assert.equal(first.stdout, run().stdout)
    writeFileSync(file, JSON.stringify({ ...draft, sponsored: true }))
    assert.equal(run().status, 2)
    writeFileSync(file, JSON.stringify(draft))
    assert.equal(first.stdout, run().stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
