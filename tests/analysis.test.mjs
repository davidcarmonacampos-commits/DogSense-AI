import test from 'node:test';
import assert from 'node:assert/strict';
import {iou,Tracker,poseSignals,poseChange,summarize,median,timeLabel} from '../src/analysis.js';
import '../src/audio-features.js';
function points(){
  return Array.from({length:17},(_,i)=>({x:20+i*3,y:30+(i%3)*3,score:.8}))
    .map((p,i)=>i===2?{...p,x:20,y:10}:i===3?{...p,x:40,y:30}:i===4?{...p,x:80,y:30}:p);
}
const dog=(p=points(),id=1)=>({trackId:id,bbox:[10,10,90,60],points:p});
const row=(time,p=points(),id=1)=>({time,dogs:[dog(p,id)],people:[],quality:{lowLight:false,lowDetail:false}});
test('IoU handles disjoint and empty boxes',()=>{
  assert.equal(iou([0,0,10,10],[0,0,10,10]),1);
  assert.equal(iou([0,0,10,10],[20,20,2,2]),0);
  assert.equal(iou([0,0,0,0],[0,0,0,0]),0);
});
test('tracks survive a short gap and expire after a long gap',()=>{
  const t=new Tracker(),a=t.update([{bbox:[0,0,50,50]}],0)[0];
  const b=t.update([{bbox:[4,0,50,50]}],1)[0];
  assert.equal(a.trackId,b.trackId);
  t.update([],2);
  assert.notEqual(t.update([{bbox:[4,0,50,50]}],6)[0].trackId,a.trackId);
});
test('multiple tracks remain distinct',()=>{
  const t=new Tracker(),a=t.update([{bbox:[0,0,20,20]},{bbox:[100,0,20,20]}],0);
  const b=t.update([{bbox:[101,0,20,20]},{bbox:[1,0,20,20]}],1);
  assert.deepEqual(b.map(x=>x.trackId),[a[1].trackId,a[0].trackId]);
});
test('anatomical estimates require reliable anchor points',()=>{
  const p=points();p[2].score=.1;assert.deepEqual(poseSignals(p),[]);
  assert.deepEqual(poseSignals([]),[]);
  assert.ok(poseSignals(points()).some(x=>x.includes('nariz elevada')));
});
test('head direction is an image-space hypothesis',()=>{
  const p=points();
  assert.ok(poseSignals(p,[{bbox:[0,-20,20,20]}]).some(x=>x.includes('persona')));
});
test('pose comparison removes translation and uniform scale',()=>{
  const a=points(),b=a.map(p=>({...p,x:p.x*2+30,y:p.y*2+20}));
  assert.ok(poseChange(dog(a),dog(b))<1e-8);
  assert.equal(poseChange(dog(a,1),dog(b,2)),null);
});
test('photo can report one estimate; video requires repetition',()=>{
  const rows=[row(0)];
  assert.ok(summarize(rows,{kind:'photo'}).phases[0].signals.length);
  assert.equal(summarize(rows,{duration:4}).phases[0].signals.length,0);
});
test('poor quality and multiple dogs do not produce anatomical claims',()=>{
  const a=row(0),b=row(1);a.quality.lowLight=true;b.quality.lowDetail=true;
  const c=row(2);c.dogs.push(dog(points(),2));
  const s=summarize([a,b,c],{duration:3});
  assert.equal(s.phases[0].signals.length,0);assert.equal(s.multiple,1);
});
test('stimulus comparison requires a baseline and later samples',()=>{
  const s=summarize([row(0)],{duration:5,marks:[{time:1,label:'Ruido'}]});
  assert.equal(s.responses[0].change,null);assert.equal(s.responses[0].recovery,null);
});
test('stimulus comparison finds a change and approximate return',()=>{
  const shifted=points();shifted[7].x+=120;shifted[10].x+=120;shifted[13].x+=120;
  const s=summarize([row(0),row(1),row(2,shifted),row(3,shifted),row(4),row(5)],
    {duration:6,marks:[{time:2,label:'Ruido'}]});
  assert.equal(s.responses[0].change,2);assert.equal(s.responses[0].recovery,4);
});
test('sound labels require repeat evidence or a strong sample',()=>{
  const a=row(0),b=row(1);a.soundTags=[{label:'ladrido',score:.4},{label:'voz humana',score:.7}];
  b.soundTags=[{label:'ladrido',score:.4},{label:'gruñido',score:.35}];
  const s=summarize([a,b],{duration:3});
  assert.deepEqual(s.phases[0].sounds,['ladrido','voz humana']);
});
test('sorting, formatting and empty summaries',()=>{
  assert.equal(timeLabel(125.6),'2:05');assert.equal(median([]),null);
  assert.equal(summarize([]).frames,0);
});
test('YAMNet log-mel silence and tonal spectrum',()=>{
  const zero=DogSenseAudioFeatures.features(new Float32Array(15600));
  assert.equal(zero.length,96*64);assert.ok(Math.abs(zero[0]-Math.log(.001))<1e-5);
  assert.ok(zero.every(x=>Math.abs(x-zero[0])<1e-6));
  const wave=Float32Array.from({length:15600},(_,i)=>.3*Math.sin(2*Math.PI*1000*i/16000));
  const f=DogSenseAudioFeatures.features(wave);
  const first=Array.from(f.slice(0,64)),peak=first.indexOf(Math.max(...first));
  assert.ok(peak>15&&peak<40);assert.ok(f.every(Number.isFinite));
});
test('signals from different temporary tracks are never pooled as repetition',()=>{
  const s=summarize([row(0,points(),1),row(1,points(),2)],{duration:2});
  assert.equal(s.phases[0].signals.length,0);
});
test('unknown track identity cannot establish pose change',()=>{
  const a=dog();delete a.trackId;
  assert.equal(poseChange(a,a),null);
});
test('a seated-compatible configuration requires both rear and front joint evidence',()=>{
  const p=points();
  Object.assign(p[11],{x:80,y:30});Object.assign(p[12],{x:70,y:50});Object.assign(p[13],{x:85,y:50});
  Object.assign(p[14],{x:80,y:30});Object.assign(p[15],{x:70,y:50});Object.assign(p[16],{x:85,y:50});
  Object.assign(p[5],{x:40,y:20});Object.assign(p[6],{x:40,y:40});Object.assign(p[7],{x:40,y:60});
  Object.assign(p[8],{x:45,y:20});Object.assign(p[9],{x:45,y:40});Object.assign(p[10],{x:45,y:60});
  assert.ok(poseSignals(p).some(x=>x.includes('compatible con estar sentado')));
  p[16].score=.1;
  assert.ok(!poseSignals(p).some(x=>x.includes('compatible con estar sentado')));
});
