import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const article = await read('densan-3640-valuation-20261208.html');
const index = await read('index.html');
const list = await read('investment-list.html');
const sitemap = await read('sitemap.xml');
const dictionary = JSON.parse(await read('tools/locales/dictionary/3640.json'));

test('cash-flow increase and primary filing date are explicit', () => {
  assert.equal((((3478997 / 1272706) - 1) * 100).toFixed(1), '173.4');
  assert.match(article, /2026年11月16日提出/);
  assert.match(article, /65\.17億円/);
  assert.match(article, /営業利益46\.2％減でも営業CF173\.4％増/);
});

test('current valuation, coverage and DCF status are explicit', () => {
  assert.match(article, /2,470円/);
  assert.match(article, /306\.43円/);
  assert.match(article, /34項目に値を表示/);
  assert.match(article, /残る28項目は条件未設定/);
  assert.match(article, /DCFは保留/);
  assert.match(article, /2026年3月期参考オーナー利益は57\.93億円/);
});

test('article contains no off-site hyperlinks', () => {
  const hrefs = [...article.matchAll(/\bhref=["']([^"']+)["']/gi)].map(([, href]) => href);
  for (const href of hrefs) {
    assert.equal(new URL(href, 'https://todoroki-gold.com/').origin, 'https://todoroki-gold.com', href);
  }
});

test('article is linked from owned pages and Japanese source route is in sitemap', () => {
  const slug = 'densan-3640-valuation-20261208';
  assert.ok(index.includes('/' + slug));
  assert.ok(list.includes('/' + slug));
  assert.ok(sitemap.includes('https://todoroki-gold.com/' + slug), slug);
  // Locale pages are generated before the final sitemap sync.
  assert.equal(dictionary['電算（3640）は割安か？営業利益46.2％減でも営業CF173.4％増となった理由']?.length, 5);
});

test('key article copy is translated in all five existing locales', () => {
  const keys = [
    '電算（3640）は割安か？営業利益46.2％減でも営業CF173.4％増となった理由',
    '営業利益は前年同期比46.2％減。一方、営業キャッシュフロー（営業CF）は173.4％増えました。主因は売上債権が65.17億円減ったことです。利益の改善ではなく回収タイミングによる運転資金の変化を含むため、営業CFの増加をそのまま持続的な稼ぐ力とみなすことはできません。',
    'DCFは保留です。TODOROKIの算式は過去5年の営業CFから有形・無形設備投資を控除したFCFを8％で割り引きますが、最新ツールでは5年分の設備投資内訳を照合できません。投資CF全額を設備投資と代用すると預け金やM&A等まで含み、DCFを誤らせます。'
  ];
  for (const key of keys) {
    assert.equal(dictionary[key]?.length, 5, key);
    assert.ok(dictionary[key].every(value => value.length > 20), key);
  }
});
