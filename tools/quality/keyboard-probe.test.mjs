import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectHomeKeyboard} from './keyboard-probe.mjs';

// The ticker now has focusable article links instead of a pause control.
function fixture({skip=true,main=true,reachable=true}={}){
 const keys=[];
 const answers=[skip,main,reachable];
 return {keys,keyboard:{async press(key){keys.push(key);}},async evaluate(){return answers.shift();}};
}
test('skip link and original ticker link are reached without activating an article',async()=>{
 const p=fixture();
 const r=await inspectHomeKeyboard(p);
 assert.equal(r.steps.length,3);
 assert.match(r.scope,/Japanese homepage skip-link and ticker link focus/);
 assert.deepEqual(p.keys,['Tab','Enter','Tab']);
});
for(const [options,message] of [[{skip:false},/skip link/],[{main:false},/main content/],[{reachable:false},/visible original ticker link/]]){
 test('detects '+JSON.stringify(options),async()=>{
  await assert.rejects(inspectHomeKeyboard(fixture(options)),message);
 });
}
