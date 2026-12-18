import assert from 'node:assert/strict';
import test from 'node:test';
import {calculateGiftTax as calc} from './gift-tax.mjs';

const example = {
  year: 2026, scheme: 'calendar', annualTotalsComplete: true,
  domesticCashBetweenIndividuals: true, otherAdjustmentsOrExceptions: false,
  adultOnJan1: true, classificationConfirmed: true,
  fromOwnAscendants: '0', fromOthers: '5000000'
};
const gift = (general, special = 0) => calc({...example, fromOthers: String(general), fromOwnAscendants: String(special)});

test('No.4408（1）一般、（2）特例、（3）双方。年初18歳未満は直系尊属分も一般', () => {
  assert.equal(gift(5_000_000).taxBeforeCredits, 530_000);
  assert.equal(gift(0, 5_000_000).taxBeforeCredits, 485_000);
  const mixed = gift(1_000_000, 4_000_000);
  assert.equal(mixed.taxable, 3_900_000);
  assert.equal(mixed.generalShare.allocated, 106_000);
  assert.equal(mixed.specialShare.allocated, 388_000);
  assert.equal(mixed.taxBeforeCredits, 494_000);
  const minor = calc({...example, adultOnJan1: false, fromOwnAscendants: '4000000', fromOthers: '1000000'});
  assert.equal(minor.specialShare, null);
  assert.equal(minor.generalAmount, 5_000_000);
  assert.equal(minor.taxBeforeCredits, 530_000);
  assert.equal(minor.rule.year, 2026);
  assert.match(minor.rule.basis, /第21条の7/);
  assert.match(minor.rule.output, /第一表⑦/);
  assert.doesNotMatch(JSON.stringify(minor), /https?:|www\./i);
});

test('国税庁の計算明細例。按分した各項の1円未満を切り捨て、K欄まで再現', () => {
  const mixed = gift(10_000_000, 5_000_000);
  assert.equal(mixed.specialShare.taxOnTotal, 3_660_000);
  assert.equal(mixed.specialShare.allocated, 1_220_000);
  assert.equal(mixed.generalShare.taxOnTotal, 4_505_000);
  assert.equal(mixed.generalShare.allocated, 3_003_333);
  assert.equal(mixed.taxBeforeCredits, 4_223_333);
  // 小数の比率へ変換せず、課税価格の端数を按分の分母から引かない。
  assert.equal(gift(1_000_001, 4_000_001).taxBeforeCredits, 493_999);
});

test('基礎控除は年1回。課税価格は千円未満切捨て。ゼロは除算しない', () => {
  for (const total of [0, 1, 1_099_999, 1_100_000, 1_100_001, 1_100_999]) {
    const r = gift(total);
    assert.equal(r.taxBeforeCredits, 0);
    assert.equal(r.generalShare, null);
    assert.equal(r.specialShare, null);
  }
  assert.equal(gift(1_101_000).taxBeforeCredits, 100);
  assert.equal(gift(1_101_999).discarded, 999);
  assert.equal(gift(1_000_000, 1_000_000).taxBeforeCredits, 90_000);
});

test('一般・特例の全境界を速算控除額に依存しない超過累進方式で検算', () => {
  const rates = [10, 15, 20, 30, 40, 45, 50, 55];
  for (const special of [false, true]) {
    const ceilings = (special ? [2, 4, 6, 10, 15, 30, 45] : [2, 3, 4, 6, 10, 15, 30]).map(m => m * 1e6);
    for (const edge of ceilings) {
      for (const d of [-1001, -1000, -1, 0, 1, 999, 1000, 1001]) {
        const amount = 1_100_000 + edge + d;
        const r = special ? gift(0, amount) : gift(amount);
        const taxable = Math.floor((edge + d) / 1000) * 1000;
        let min = 0, expected = 0;
        for (const [i, max] of [...ceilings, Infinity].entries()) {
          expected += (Math.min(max, taxable) - min) * rates[i] / 100;
          if (taxable <= max) {
            assert.equal((r.specialShare ?? r.generalShare).ratePercent, rates[i]);
            break;
          }
          min = max;
        }
        assert.equal(r.taxBeforeCredits, expected);
      }
    }
  }
});

test('入力不備、未確認条件、例外、別年分、税率上書きは金額を一切返さない', () => {
  function held(input) {
    const r = calc(input);
    assert.equal(r.status, 'held');
    assert.deepEqual(Object.keys(r), ['status', 'reason']);
  }
  for (const key of Object.keys(example)) {
    const partial = {...example};
    delete partial[key];
    held(partial);
    held({...example, [key]: null});
  }
  for (const input of [null, undefined, [], true, Object.create(example)]) held(input);
  for (const change of [{year: 2025}, {year: 2027}, {year: '2026'}, {scheme: 'settlement'},
    {annualTotalsComplete: false}, {domesticCashBetweenIndividuals: false},
    {otherAdjustmentsOrExceptions: true}, {adultOnJan1: 'false'},
    {classificationConfirmed: false}, {stage: 'bill'}, {ratePercent: 10}]) held({...example, ...change});
  for (const value of ['', '-1', '01', '1e6', '3.5', '300,000', ' 1', '１', '0x10', '1\n', '1'.repeat(1000), 1, {}, NaN, Infinity]) {
    held({...example, fromOwnAscendants: value});
    held({...example, fromOthers: value});
  }
  held({...example, fromOwnAscendants: '9007199254740991', fromOthers: '1'});
  assert.equal(gift(9_007_199_254_740_990, 1).taxBeforeCredits, 4_953_959_585_501_999);
});
