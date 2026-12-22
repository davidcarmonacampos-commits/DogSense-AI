import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSceneShift} from '../src/scene-motion.js';
import {narrate,storyTime} from '../src/narrator.js';

function image(w,h,seed=1){
  const a=new Float32Array(w*h);let n=seed;
  for(let i=0;i<a.length;i++){n=(n*1664525+1013904223)>>>0;a[i]=(n>>>24);}
  return a;
}
function shifted(a,w,h,dx,dy){
  const b=image(w,h,42);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const sx=x-dx,sy=y-dy;
    if(sx>=0&&sx<w&&sy>=0&&sy<h)b[y*w+x]=a[sy*w+sx];
  }
  return b;
}
test('scene translation uses background consensus and rejects unrelated frames',()=>{
  const w=160,h=96,a=image(w,h),b=shifted(a,w,h,3,-2);
  const s=estimateSceneShift(a,b,w,h,[[40,30,30,30]],[[43,28,30,30]]);
  assert.equal(s?.dx,3);assert.equal(s?.dy,-2);assert.ok(s.support>=5);
  assert.equal(estimateSceneShift(a,image(w,h,99),w,h),null);
  assert.equal(estimateSceneShift(new Float32Array(w*h),new Float32Array(w*h),w,h),null);
});
function dog(dx=0,id=1){
  const p=Array.from({length:17},()=>({x:0,y:0,score:.9}));
  const coords=[[12,19],[15,19],[10,23],[30,25],[70,25],[32,28],[32,43],[32,60],
    [38,28],[38,43],[38,60],[65,27],[72,43],[70,60],[60,27],[65,43],[65,60]];
  coords.forEach(([x,y],i)=>{p[i]={x:x+dx,y,score:.9};});
  return {trackId:id,bbox:[dx+8,15,68,48],points:p};
}
function row(time,dx=0,sceneMotion=null){
  return {time,dogs:[dog(dx)],people:[{bbox:[-20,0,20,45]}],quality:{},sceneMotion};
}
test('narration connects repeated posture and orientation with evidence times',()=>{
  const n=narrate([row(0),row(.8),row(1.6)],{targetId:1,name:'Mica'});
  assert.match(n.overview,/Mica/);assert.match(n.overview,/de pie/);
  assert.match(n.overview,/persona/);assert.match(n.interpretation,/atención/);
  assert.equal(n.scenes[0].evidenceTime,0);
});
test('camera shift alone does not produce an approach',()=>{
  const rows=[row(0),row(.8,-12,{dx:-12,dy:0,from:0}),row(1.6,-24,{dx:-12,dy:0,from:.8})];
  const n=narrate(rows,{targetId:1});
  assert.ok(!n.events.some(e=>e.type==='approach'));
  assert.ok(n.events.some(e=>e.type==='move'&&e.value==='stay'));
});
test('scene-compensated movement toward a stationary person can be narrated',()=>{
  const rows=[row(0),row(.8,-12,{dx:0,dy:0,from:0}),row(1.6,-24,{dx:0,dy:0,from:.8})];
  for(const r of rows)r.people=[{bbox:[-60,0,20,45]}];
  // The target must be close enough to support the approach.
  const n=narrate(rows,{targetId:1});
  assert.ok(n.events.some(e=>e.type==='approach'&&e.value==='person'));
});
test('audio is not attributed to the selected dog and missing evidence is explicit',()=>{
  const rows=[row(0),row(.8)];
  rows.forEach(r=>{r.soundTags=[{label:'ladrido',score:.8}];});
  const n=narrate(rows,{targetId:1});
  assert.ok(n.scenes.some(s=>s.text.includes('No se puede atribuir')));
  assert.match(narrate([{time:0,dogs:[]}],{targetId:1}).overview,/No se ha podido/);
  assert.match(narrate(rows,{targetId:null}).overview,/elige/);
});
test('separated single samples do not establish repeated behavior',()=>{
  const n=narrate([row(0),{time:1,dogs:[]},row(2)],{targetId:1});
  assert.ok(n.events.every(e=>e.single));assert.equal(n.interpretation,'');
  assert.match(n.overview,/muestra de/);
  assert.equal(storyTime(59.97),'1:00.0');
});
test('a photo describes a visible posture without claiming repeated attention',()=>{
  const n=narrate([row(0)],{targetId:1,kind:'photo'});
  assert.match(n.overview,/cabeza orientada/);
  assert.equal(n.interpretation,'');assert.equal(n.advice,'');
});
test('tracked boxes can describe movement only with background support',()=>{
  const rows=[0,.8,1.6,2.4].map((time,i)=>({
    time,dogs:[{trackId:1,score:.8,bbox:[i*20,20,60,45]}],
    sceneMotion:i?{dx:0,dy:0,from:(i-1)*.8}:null,quality:{}
  }));
  assert.ok(narrate(rows,{targetId:1}).events.some(e=>e.type==='move'&&e.value==='right'));
  rows.forEach(r=>r.sceneMotion=null);
  assert.ok(!narrate(rows,{targetId:1}).events.some(e=>e.type==='move'));
});
