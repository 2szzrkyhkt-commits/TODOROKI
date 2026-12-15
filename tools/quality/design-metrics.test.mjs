import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareDesign} from './design-metrics.mjs';
const a={start:'2026-10-05',end:'2026-10-11',scope:'fixture',ads:0,views:50,cta:[1,4]};
const b={start:'2026-10-19',end:'2026-10-25',scope:'fixture',ads:100,views:40,cta:[1,2]};
test('counts, zero baseline, rate points and missing evidence',()=>{
  const r=compareDesign(a,b);
  assert.equal(r.length,9);
  assert.deepEqual(r.map(d=>d.change),[-10,null,null,25,null,100,null,null,null]);
  assert.equal(r[3].changeUnit,'pt');
  for(const x of [[0,0],[null,9],null])assert.equal(compareDesign(a,{...b,cta:x})[3].change,null);
});
test('reject incompatible periods and implausible values',()=>{
  for (const invalid of [{scope:'x'},{start:a.start,end:a.end},{start:'2026-10-20',end:'2026-10-26'},
    {end:'2026-10-26'},{end:'2026-02-30'},{cta:[3,1]},{cta:[0,-1]},{views:1.1},{sales:'1'},{ads:-1}])
    assert.throws(()=>compareDesign(a,{...b,...invalid}));
});
