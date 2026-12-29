import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewPage } from './site.mjs'

function node(tagName, attrs, ...children) {
  return {
    tagName, attrs: Object.entries(attrs).map(([name, value]) => ({name, value})),
    childNodes: children.map(x => typeof x === 'string' ? {nodeName:'#text',value:x} : x),
  }
}
const managed = {'data-reader-check':'site'}
const page = body => node('main',{},node('h1',{},'総額の比較'),body)

test('existing article lead is reviewed in the normal page tree', () => {
  const lead = node('p',{class:'lead'},'同じ条件で比べてから選んでください。')
  assert.equal(reviewPage('/toyo-tire-5105-2026-q3',page(lead)).checked,1)
  assert.throws(()=>reviewPage('/toyo-tire-5105-2026-q3',page(node('p',{},'本文'))))
})
test('promotional wording split over emphasis is stopped', () => {
  assert.throws(()=>reviewPage('/test',page(node('p',managed,'広告を',node('b',{},'クリック')))))
})
test('unrelated or hidden text cannot stand in for a visible lead', () => {
  const route = '/toyo-tire-5105-2026-q3'
  const lead = node('p',{class:'lead',...managed},'判断材料')
  assert.equal(reviewPage(route,page(lead)).checked,1)
  assert.throws(()=>reviewPage(route,page(node('p',managed,'別の段落'))))
  for (const hidden of [{hidden:''},{'aria-hidden':'true'}]) {
    assert.throws(()=>reviewPage(route,page(node('section',hidden,lead))))
  }
})
test('the final reviewed fragment cannot introduce links or handlers', () => {
  assert.throws(()=>reviewPage('/test',page(node('p',managed,node('a',{href:'/next'},'次')))))
  assert.throws(()=>reviewPage('/test',page(node('p',{...managed,onclick:'x'},'本文'))))
})
test('ad disclosure in a script is not visible', () => {
  assert.throws(()=>reviewPage('/test',page(node('p',{'data-reader-check':'ads'},node('script',{},'PR'),'本文'))))
  assert.equal(reviewPage('/test',page(node('p',{'data-reader-check':'ads'},'広告・PR　購入条件を比較します。'))).checked,1)
})
