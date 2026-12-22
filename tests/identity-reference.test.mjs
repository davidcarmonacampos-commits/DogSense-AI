import test from 'node:test';
import assert from 'node:assert/strict';
import {trackReference,colorDistance,confirmedReferences,suggestIdentity} from '../src/identity-reference.js';
const hist=bin=>Array.from({length:24},(_,i)=>i%8===bin?1:0);
const rows=(bins)=>Array.from({length:4},()=>({dogs:bins.map(([id,bin])=>({trackId:id,appearance:hist(bin)}))}));
test('references require explicit confirmation for the same profile and selected track',()=>{
  const c={id:'a',observation:{profileId:'p'},report:{targetId:1},rows:rows([[1,2]]),identityConfirmed:{profileId:'p',trackId:1}};
  assert.equal(confirmedReferences('p',[c],'other').length,1);
  assert.equal(confirmedReferences('q',[c],'other').length,0);
  assert.equal(confirmedReferences('p',[c],'a').length,0);
  assert.equal(confirmedReferences('p',[{...c,report:{targetId:2}}],'other').length,0);
  assert.equal(trackReference(c.rows.slice(0,2),1),null);
});
test('color suggestions remain ambiguous for similar candidates and reject distant colors',()=>{
  const ref={hist:hist(2)};
  assert.equal(colorDistance(hist(2),hist(2)),0);
  assert.equal(suggestIdentity(rows([[1,2],[2,5]]),[ref]).suggestedId,1);
  assert.equal(suggestIdentity(rows([[1,2],[2,2]]),[ref]).status,'ambiguous');
  assert.equal(suggestIdentity(rows([[1,5]]),[ref]).status,'unclear');
  assert.equal(suggestIdentity(rows([[1,2]]),[]).status,'noReferences');
});
