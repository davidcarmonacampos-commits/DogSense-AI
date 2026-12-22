import test from 'node:test';
import assert from 'node:assert/strict';
import {dogCandidates,isDogEvidence,needsSearch} from '../src/dog-evidence.js';
import {Tracker} from '../src/analysis.js';
import {estimateSceneTransform,mapScenePoint} from '../src/scene-motion.js';
import {narrate} from '../src/narrator.js';
import {decodeYoloX} from '../src/yolox.js';

test('weak boxes require a repeated appearance match before becoming evidence',()=>{
  const box={bbox:[10,20,45,30],class:'dog',score:.16};
  assert.equal(isDogEvidence(box),false);
  assert.equal(isDogEvidence({...box,trackHits:2,appearanceMatch:.82}),true);
  assert.equal(isDogEvidence({...box,trackHits:3,appearanceMatch:.62}),false);
  assert.equal(isDogEvidence({...box,score:.25}),true);
  assert.equal(isDogEvidence({...box,source:'selección manual',match:.65}),false);
  assert.equal(needsSearch([box],0),true);
  assert.equal(needsSearch([box],1),false);
  const result=dogCandidates([box,{...box,score:.3},{...box,bbox:[90,20,30,30]}]);
  assert.equal(result.length,2);
  assert.equal(result[0].score,.3);
  assert.equal(dogCandidates([{...box,score:.8,bbox:[0,0,100,100]},
    {...box,score:.5,bbox:[25,25,40,40]}]).length,1);
});
test('tracker records appearance agreement and does not merge unrelated boxes',()=>{
  const a=Array.from({length:24},(_,i)=>i%8===0?1:0);
  const t=new Tracker();
  const first=t.update([{bbox:[10,10,40,30],appearance:a}],0)[0];
  const second=t.update([{bbox:[15,10,40,30],appearance:a}],.8)[0];
  assert.equal(first.trackId,second.trackId);
  assert.equal(second.trackHits,2);
  assert.equal(second.appearanceMatch,1);
});
test('a competing class can leave a dog candidate for temporal confirmation',()=>{
  const size=32,n=(size/8)**2+(size/16)**2+(size/32)**2,raw=new Float32Array(n*85);
  raw[0]=raw[1]=.5;raw[4]=.9;raw[5+2]=.6;raw[5+16]=.5;
  assert.equal(decodeYoloX(raw,{size,threshold:.3})[0].class,'dog');
  raw[5+2]=.9;
  assert.equal(decodeYoloX(raw,{size,threshold:.3}).length,0);
});
function texture(w,h){
  let seed=123456;const raw=new Float32Array(w*h),out=new Float32Array(w*h);
  for(let i=0;i<raw.length;i++){seed=(seed*1664525+1013904223)>>>0;raw[i]=seed>>>24;}
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    let s=0;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)s+=raw[(y+j)*w+x+i];
    out[y*w+x]=s/9;
  }
  return out;
}
function warp(a,w,h,m){
  const out=new Float32Array(w*h),[aa,b,c,d,tx,ty]=m,det=aa*d-b*c;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x-tx,v=y-ty,xx=Math.round((d*u-c*v)/det),yy=Math.round((-b*u+aa*v)/det);
    if(xx>=0&&xx<w&&yy>=0&&yy<h)out[y*w+x]=a[yy*w+xx];
  }
  return out;
}
test('background transform handles a larger pan and rejects unrelated scenes',()=>{
  const w=160,h=120,a=texture(w,h),b=warp(a,w,h,[1,0,0,1,12,-4]);
  const m=estimateSceneTransform(a,b,w,h);
  assert.ok(m);
  const p=mapScenePoint({x:70,y:50},m);
  assert.ok(Math.abs(p.x-82)<1&&Math.abs(p.y-46)<1);
  assert.equal(estimateSceneTransform(a,new Float32Array(w*h),w,h),null);
  assert.deepEqual(mapScenePoint({x:1,y:2},{dx:3,dy:4}),{x:4,y:6});
});
test('background transform estimates modest rotation and zoom',()=>{
  const w=160,h=120,a=texture(w,h),angle=4*Math.PI/180,k=1.025;
  const aa=k*Math.cos(angle),b=k*Math.sin(angle),matrix=[aa,b,-b,aa,5,-3];
  const m=estimateSceneTransform(a,warp(a,w,h,matrix),w,h);
  assert.ok(m);
  const expected=mapScenePoint({x:85,y:65},{matrix}),actual=mapScenePoint({x:85,y:65},m);
  assert.ok(Math.hypot(expected.x-actual.x,expected.y-actual.y)<1.5);
});
test('rotation and zoom compensation prevent a false dog movement',()=>{
  const rows=[0,.8,1.6].map((time,i)=>({time,
    dogs:[{trackId:1,score:.3,bbox:[50+10*i,30,50,40]}],
    sceneMotion:i?{from:(i-1)*.8,dx:10,dy:0,matrix:[1,0,0,1,10,0]}:null,quality:{}}));
  const story=narrate(rows,{targetId:1,name:'Mica'});
  assert.ok(story.events.some(e=>e.type==='move'&&e.value==='stay'));
  assert.ok(!story.events.some(e=>e.type==='move'&&e.value!=='stay'));
});
test('projected proximity supports a useful reading without a pose or camera estimate',()=>{
  const rows=[0,.8,1.6].map((time,i)=>({time,
    dogs:[{trackId:1,score:.3,bbox:[20,20,50,40]}],
    people:[{trackId:4,bbox:[180-i*16,15,35,90]}],quality:{}}));
  const story=narrate(rows,{targetId:1,name:'Mica'});
  assert.ok(story.events.some(e=>e.type==='separation'&&e.value==='personNear'));
  assert.match(story.interpretation,/separación aparente/);
  assert.deepEqual(story.coverage,{visible:3,total:3});
});
test('a single proximity change or a long gap does not establish a sequence',()=>{
  const rows=[0,.8,6].map((time,i)=>({time,dogs:[{trackId:1,score:.3,bbox:[20,20,50,40]}],
    people:[{trackId:4,bbox:[180-i*16,15,35,90]}],quality:{}}));
  assert.ok(!narrate(rows,{targetId:1}).events.some(e=>e.type==='separation'));
});
test('body orientation changes require repeated torso points and camera evidence',()=>{
  const rows=[0,.8,1.6].map((time,i)=>{
    const points=Array.from({length:17},()=>({x:0,y:0,score:0}));
    const angle=i*Math.PI/10;
    points[3]={x:100+40*Math.cos(angle),y:80+40*Math.sin(angle),score:.8};
    points[4]={x:100,y:80,score:.8};
    return {time,dogs:[{trackId:1,score:.7,bbox:[90,60,65,65],points}],quality:{},
      sceneMotion:i?{from:(i-1)*.8,dx:0,dy:0}:null};
  });
  assert.ok(narrate(rows,{targetId:1}).events.some(e=>e.type==='turn'));
  rows[1].sceneMotion=null;
  assert.ok(!narrate(rows,{targetId:1}).events.some(e=>e.type==='turn'));
});
test('partial head evidence can describe orientation without inventing a full posture',()=>{
  const rows=[0,.8].map(time=>{
    const points=Array.from({length:17},()=>({x:0,y:0,score:0}));
    points[2]={x:35,y:45,score:.8};points[3]={x:55,y:45,score:.8};
    return {time,dogs:[{trackId:1,score:.3,bbox:[20,30,50,45],points}],
      people:[{trackId:2,bbox:[0,20,20,70]}],quality:{}};
  });
  const story=narrate(rows,{targetId:1,name:'Mica'});
  assert.ok(story.events.some(e=>e.type==='attention'&&e.value==='person'));
  assert.ok(!story.events.some(e=>e.type==='posture'));
});
