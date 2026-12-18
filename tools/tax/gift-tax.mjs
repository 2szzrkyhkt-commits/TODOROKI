// 端末内の教材検証用。Worker、公開画面、申告書作成には接続しない。
// 受贈者1人について、自己の直系尊属からの年間額と、それ以外からの年間額を分ける。
// 両方とも円単位の半角数字列で、該当なしは '0'。適用要件の判断は行わない。
export const GIFT_RULE = Object.freeze({
  id: 'jp-gift-calendar-2026',
  year: 2026,
  lawAsOf: '2026-04-01',
  checkedAt: '2026-12-16',
  basicDeduction: 1_100_000,
  basis: '相続税法第21条の2・第21条の5・第21条の7、租税特別措置法第70条の2の4・第70条の2の5、国税通則法第118条第1項',
  sources: '国税庁 No.4408、贈与税（暦年課税）の税額の計算明細（令和6年分以降用）',
  scope: '2026年1月から12月の暦年課税。国内の個人間の課税対象となる現金のみ。年初に18歳以上なら本人の直系尊属からの贈与に特例税率を使う。相続時精算課税、配偶者控除、非課税特例、税額控除その他の例外は対象外。',
  output: '第一表⑦相当の税額まで。最終納付額や申告の要否は判定しない。'
});

// 基礎控除後の課税価格の上限（以下）、率（％）、速算控除額。金額は円。
const general = [
  [2_000_000, 10, 0], [3_000_000, 15, 100_000], [4_000_000, 20, 250_000],
  [6_000_000, 30, 650_000], [10_000_000, 40, 1_250_000], [15_000_000, 45, 1_750_000],
  [30_000_000, 50, 2_500_000], [Infinity, 55, 4_000_000]
];
const special = [
  [2_000_000, 10, 0], [4_000_000, 15, 100_000], [6_000_000, 20, 300_000],
  [10_000_000, 30, 900_000], [15_000_000, 40, 1_900_000], [30_000_000, 45, 2_650_000],
  [45_000_000, 50, 4_150_000], [Infinity, 55, 6_400_000]
];

const fields = ['year', 'scheme', 'annualTotalsComplete', 'domesticCashBetweenIndividuals',
  'otherAdjustmentsOrExceptions', 'adultOnJan1', 'classificationConfirmed',
  'fromOwnAscendants', 'fromOthers'];
const hold = reason => ({status: 'held', reason});
const yen = s => typeof s === 'string' && /^(0|[1-9][0-9]{0,15})$/.test(s);

function share(bands, taxable, amount, total) {
  if (amount === 0 || taxable === 0) return null;
  const [, ratePercent, quickDeduction] = bands.find(([ceiling]) => taxable <= ceiling);
  const onTotal = BigInt(taxable) * BigInt(ratePercent) / 100n - BigInt(quickDeduction);
  // 明細のH・J欄はそれぞれ1円未満切捨て。途中で比率を小数にしない。
  const allocated = onTotal * BigInt(amount) / BigInt(total);
  return {ratePercent, quickDeduction, taxOnTotal: Number(onTotal), amount, total, allocated: Number(allocated)};
}

export function calculateGiftTax(input) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Reflect.ownKeys(input).length !== fields.length ||
      fields.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key) ?? {}, 'value'))) {
    return hold('入力の不足または未対応の項目があります。');
  }
  if (input.year !== GIFT_RULE.year || input.scheme !== 'calendar') return hold('対象は2026年分の暦年課税のみです。');
  if (input.annualTotalsComplete !== true || input.domesticCashBetweenIndividuals !== true ||
      input.otherAdjustmentsOrExceptions !== false || input.classificationConfirmed !== true ||
      typeof input.adultOnJan1 !== 'boolean') {
    return hold('対象範囲、年初の年齢区分、続柄と特例税率の要件、年間合計を確認してください。');
  }
  if (!yen(input.fromOwnAscendants) || !yen(input.fromOthers)) return hold('金額は円単位の整数で指定してください。');
  const sum = BigInt(input.fromOwnAscendants) + BigInt(input.fromOthers);
  if (sum > BigInt(Number.MAX_SAFE_INTEGER)) return hold('年間合計が安全な整数の範囲を超えました。');
  const total = Number(sum);
  const specialAmount = input.adultOnJan1 ? Number(input.fromOwnAscendants) : 0;
  const generalAmount = total - specialAmount;
  const afterDeduction = Math.max(0, total - GIFT_RULE.basicDeduction);
  const discarded = afterDeduction % 1000;
  const taxable = afterDeduction - discarded;
  const generalShare = share(general, taxable, generalAmount, total);
  const specialShare = share(special, taxable, specialAmount, total);
  return {
    status: 'calculated', rule: GIFT_RULE, adultOnJan1: input.adultOnJan1,
    total, generalAmount, specialAmount, afterDeduction, discarded, taxable,
    formula: '年間合計から基礎控除を1回引き、千円未満を切り捨てる。各区分で（課税価格 × 税率 − 速算控除額）× 区分額 ÷ 年間合計の円未満を切り捨てて合算。課税価格がゼロなら按分なし。',
    generalShare, specialShare,
    taxBeforeCredits: (generalShare?.allocated ?? 0) + (specialShare?.allocated ?? 0)
  };
}
