import test from 'node:test';
import assert from 'node:assert/strict';
import {samplePlan,trackOptions,chooseTrack,summarize,poseSignals} from '../src/analysis.js';
import {decodeYoloX,boxIou} from '../src/yolox.js';
const pts=()=>Array.from({length:17},(_,i)=>({x:30+i*3,y:30+(i%3)*3,score:.8}))
  .map((p,i)=>i===2?{...p,x:20,y:30}:i===3?{...p,x:40,y:30}:i===4?{...p,x:80,y:30}:p);
const dog=(id,x=10)=>({trackId:id,bbox:[x,10,90,60],points:pts()});
const row=(time,dogs)=>({time,dogs,people:[],quality:{lowLight:false,lowDetail:false}});
test('short intervals retain dense samples and long intervals show their cadence',()=>{
  const p=samplePlan(600,120,140);
  assert.equal(p.count,25);assert.equal(p.start,120);assert.ok(p.times[0]>120);assert.ok(p.times.at(-1)<140);
  const long=samplePlan(3600);assert.equal(long.count,240);assert.equal(long.step,15);
  assert.equal(samplePlan(10,5,4),null);assert.equal(samplePlan(Infinity),null);
});
test('equal dog tracks require a human selection',()=>{
  const rows=[row(0,[dog(1),dog(2,120)]),row(1,[dog(1),dog(2,120)])];
  const tracks=trackOptions(rows);assert.equal(tracks.length,2);assert.equal(chooseTrack(tracks),null);
  const report=summarize(rows,{duration:2,targetId:2});
  assert.equal(report.targetId,2);assert.equal(report.targetCount,2);assert.equal(report.poseCount,2);
  assert.ok(report.phases[0].signals.length);
});
test('different tracks never become one repeated observation',()=>{
  const s=summarize([row(0,[dog(1)]),row(1,[dog(2)])],{duration:2});
  assert.equal(s.targetId,null);assert.equal(s.phases[0].signals.length,0);
});
test('head direction can refer to another dog in image coordinates',()=>{
  const signals=poseSignals(pts(),[],[dog(2,-60)]);
  assert.ok(signals.some(s=>s.includes('otro perro')));
});
test('two-dog observations include apparent separation without asserting physical distance',()=>{
  const rows=[row(0,[dog(1),dog(2,110)]),row(1,[dog(1),dog(2,180)])];
  const s=summarize(rows,{duration:2,targetId:1});
  assert.equal(s.phases[0].interactions[0].direction,'aumenta');
});
test('short changes within a longer interval retain their timestamps',()=>{
  const rows=[row(0,[dog(1),dog(2,110)]),row(1,[dog(1),dog(2,180)]),
    row(4.8,[dog(1),dog(2,110)])];
  const e=summarize(rows,{duration:120,targetId:1}).phases[0].interactions[0];
  assert.equal(e.direction,'aumenta');assert.equal(e.start,0);assert.equal(e.end,1);
});
test('repeated pose changes require good samples and retain timing',()=>{
  const shifted=()=>({...dog(1),points:pts().map((p,i)=>[0,1,5,6,7,8,9,10,11,12,13,14,15,16].includes(i)?{...p,x:p.x+30}:p)});
  const rows=[row(0,[dog(1)]),row(1,[shifted()]),row(2,[dog(1)])];
  assert.equal(summarize(rows,{duration:3}).phases[0].repeatedChange?.count,2);
  rows[1].quality.lowLight=true;
  assert.equal(summarize(rows,{duration:3}).phases[0].repeatedChange,null);
});
test('YOLOX decodes a known cell and rejects invalid output',()=>{
  assert.throws(()=>decodeYoloX(new Float32Array(2)));
  const size=32,n=(size/8)**2+(size/16)**2+(size/32)**2,raw=new Float32Array(n*85);
  raw[0]=.5;raw[1]=.5;raw[4]=.9;raw[5+16]=.8;
  const d=decodeYoloX(raw,{size,threshold:.3});
  assert.equal(d.length,1);assert.equal(d[0].class,'dog');assert.deepEqual(d[0].bbox,[0,0,8,8]);
  assert.ok(Math.abs(d[0].score-.72)<1e-5);assert.equal(boxIou(d[0].bbox,d[0].bbox),1);
});
test('a provisional reaction requires repeated directed evidence and nearby audio',()=>{
  const rows=[row(0,[dog(1),dog(2,-60)]),row(1,[dog(1),dog(2,-60)])];
  rows[0].soundTags=[{label:'ladrido',score:.8}];
  const s=summarize(rows,{duration:2,targetId:1});
  assert.equal(s.phases[0].interpretation?.label,'Posible reactividad ante otro perro');
  rows[0].soundTags=[];
  assert.equal(summarize(rows,{duration:2,targetId:1}).phases[0].interpretation?.label,'Posible atención hacia otro perro');
});
import {ManualTracker} from '../src/manual-tracker.js';
test('manual region tracking follows a textured translation and rejects long gaps',()=>{
  const w=100,h=80,first=new Float32Array(w*h),second=new Float32Array(w*h);
  let seed=123;
  function random(){seed=(seed*1664525+1013904223)>>>0;return seed%256;}
  const texture=Array.from({length:20*16},random);
  for(let y=0;y<16;y++)for(let x=0;x<20;x++){
    first[(20+y)*w+25+x]=texture[y*20+x];
    second[(24+y)*w+32+x]=texture[y*20+x];
  }
  const tracker=new ManualTracker();
  assert.ok(tracker.seed(first,w,h,[25,20,20,16],0));
  const result=tracker.update(second,w,h,1);
  assert.ok(result&&result.similarity>.9);
  assert.equal(tracker.update(second,w,h,5),null);
});
import {Tracker} from '../src/analysis.js';
test('appearance helps retain tracks when two different regions cross',()=>{
  const black=Array.from({length:24},(_,i)=>i%8===0?1:0);
  const white=Array.from({length:24},(_,i)=>i%8===7?1:0);
  const tracker=new Tracker();
  const a=tracker.update([{bbox:[0,0,40,30],appearance:black},{bbox:[45,0,40,30],appearance:white}],0);
  const b=tracker.update([{bbox:[45,0,40,30],appearance:black},{bbox:[0,0,40,30],appearance:white}],1);
  assert.deepEqual(b.map(d=>d.trackId),a.map(d=>d.trackId));
});
