// Aggregated, owner-supplied counts only. No network or browser storage.
export const metrics = [
  ['views','記事閲覧数','回','GA4 • 記事の表示回数'],
  ['browse','サイト内回遊率','%','2ページ以上閲覧したセッション / 全セッション'],
  ['use','ツール利用率','%','操作完了セッション / 対象セッション'],
  ['cta','CTAクリック率','%','対象CTAを押したセッション / 同CTA表示セッション'],
  ['returning','再訪率','%','再訪ユーザー / 総ユーザー'],
  ['ads','広告収益','円','広告管理画面の確定額'],
  ['partners','アフィリエイト成果','件','ASPの承認済み成果件数'],
  ['sales','自社商品販売数','点','返品を除いた販売点数'],
  ['us','米国からの訪問数','回','GA4 • 国が米国のセッション']
];

export function compareDesign(before, after) {
  const date = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0,10) !== s)
      throw Error('期間の日付を確認してください');
    return Date.parse(s)/86400000;
  };
  const start = date(before.start), end = date(before.end), next = date(after.start);
  const length = end - start + 1;
  if (length < 7 || length % 7 || next <= end || date(after.end)-next+1 !== length ||
      (next-start)%7 || !before.scope?.trim() || before.scope !== after.scope)
    throw Error('同じ集計条件と開始曜日で、重ならない同じ週数を指定してください');
  const value = (row, key, unit) => {
    const x = row[key];
    if (x == null) return null;
    if (unit !== '%') {
      if (!Number.isSafeInteger(x) || x < 0) throw Error(key+' の値が不正です');
      return x;
    }
    if (!Array.isArray(x) || x.length !== 2) throw Error(key+' の分子と分母を指定してください');
    if (x.includes(null)) return null;
    if (!x.every(n=>Number.isSafeInteger(n)&&n>=0) || x[0]>x[1]) throw Error(key+' の分子または分母が不正です');
    return x[1] ? x[0]/x[1]*100 : null;
  };
  return metrics.map(([key, name, unit])=>{
    const a = value(before,key,unit), b = value(after,key,unit);
    const change = a == null || b == null ? null : b-a;
    return {key,name,unit,before:a,after:b,change,changeUnit:unit==='%'?'pt':unit};
  });
}
