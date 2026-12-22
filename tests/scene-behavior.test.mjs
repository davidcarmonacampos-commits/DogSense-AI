import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeScene,shouldScanScene} from '../src/scene-evidence.js';
import {SCENE_PROMPTS} from '../src/scene-prompts.js';
import {sequenceReading} from '../src/behavior-sequences.js';
import {mergeTracks,restoreTracks} from '../src/track-links.js';
import {narrate} from '../src/narrator.js';
import {selectSceneRows} from '../src/scene-sampling.js';

function frame(time,x,y,front=30,extra={}){
  const points=Array.from({length:17},()=>({x,y,score:.9}));
  points[3]={x:x+25,y,score:.9};points[4]={x:x-25,y,score:.9};
  for(const i of [7,10])points[i]={x:x+12,y:y+front,score:.9};
  for(const i of [13,16])points[i]={x:x-20,y:y+30,score:.9};
  return {time,dogs:[{trackId:1,score:.9,bbox:[x-45,y-25,90,65],points}],quality:{},...extra};
}
test('scene detection preserves scooter/bicycle ambiguity and ignores dog-only patches',()=>{
  const logits=new Float32Array(576*SCENE_PROMPTS.length).fill(-20);
  const boxes=new Float32Array(576*4);boxes.set([.5,.5,.2,.3]);
  const scooter=SCENE_PROMPTS.findIndex(p=>p.kind==='scooter');
  const bike=SCENE_PROMPTS.findIndex(p=>p.kind==='bicycle');
  const dog=SCENE_PROMPTS.findIndex(p=>p.kind==='dog');
  logits[scooter]=0;logits[bike]=-.08;
  assert.equal(decodeScene(logits,boxes,100,100)[0].kind,'wheeled');
  logits[dog]=3;assert.equal(decodeScene(logits,boxes,100,100).length,0);
  assert.equal(shouldScanScene(.5,0,[],1),false);
  assert.equal(shouldScanScene(.5,0,[{time:.5}],1),true);
});
test('a jump needs a continuous compensated torso and front paw excursion',()=>{
  const scene=[frame(0,100,100),frame(.5,100,78,10,{sceneMotion:{from:0,dx:0,dy:0}}),
    frame(1,100,100,30,{sceneMotion:{from:.5,dx:0,dy:0}})];
  for(const r of scene)r.sceneObjects=[{kind:'scooter',score:.55,bbox:[180,70,30,35]}];
  const result=sequenceReading(scene,1);
  assert.ok(result.events.some(e=>e.type==='jump'));
  assert.match(result.episodes[0].text,/patinete.*salto/);
  assert.match(result.episodes[0].interpretation,/podría/i);
  assert.equal(narrate(scene,{targetId:1}).episodes.length,1);
  scene[1].sceneMotion=null;
  assert.ok(!sequenceReading(scene,1).events.some(e=>e.type==='jump'));
});
test('a vertical movement without visible paws remains an uncertain observation',()=>{
  const scene=[frame(0,100,100),frame(.5,100,75),frame(1,100,100)];
  scene.forEach((r,i)=>{
    for(const n of [7,10,13,16])r.dogs[0].points[n].score=0;
    if(i)r.sceneMotion={from:(i-1)*.5,dx:0,dy:0};
  });
  const read=sequenceReading(scene,1);
  assert.ok(read.events.some(e=>e.type==='vertical'));
  assert.ok(!read.events.some(e=>e.type==='jump'));
});
test('scene sampling covers the clip and prioritizes marked moments within the budget',()=>{
  const rows=Array.from({length:200},(_,i)=>({time:i*.5,dogs:[]}));
  const selected=selectSceneRows(rows,[{time:43}],40);
  assert.ok(selected.length<=40);
  assert.ok(selected.some(r=>r.time===43));
  assert.equal(selected[0].time,0);
  assert.equal(selected.at(-1).time,99.5);
});
test('leading requires co-motion with a person and does not infer nervousness',()=>{
  const scene=[0,.5,1,1.5].map((t,i)=>frame(t,100+20*i,100,30,{
    people:[{trackId:8,bbox:[10+20*i,60,30,80]}],
    sceneMotion:i?{from:t-.5,dx:0,dy:0}:null
  }));
  const read=sequenceReading(scene,1);
  assert.ok(read.events.some(e=>e.type==='leading'));
  assert.match(read.episodes[0].interpretation,/no indica nerviosismo/);
  scene[1].sceneMotion=null;scene[2].sceneMotion=null;
  assert.ok(!sequenceReading(scene,1).events.some(e=>e.type==='leading'));
});
test('a possible lead relative to the camera needs body direction and background motion',()=>{
  const scene=[0,.5,1].map((t,i)=>{
    const r=frame(t,100,100,30,{sceneMotion:i?{from:t-.5,dx:0,dy:10}:null});
    r.dogs[0].points[3]={x:100,y:90,score:.9};
    r.dogs[0].points[4]={x:100,y:120,score:.9};
    r.dogs[0].points[2]={x:100,y:65,score:.9};return r;
  });
  assert.ok(sequenceReading(scene,1).events.some(e=>e.type==='cameraLead'));
  scene[1].sceneMotion=null;
  assert.ok(!sequenceReading(scene,1).events.some(e=>e.type==='cameraLead'));
});
test('owner marks stay identified as reported and do not invent a reaction',()=>{
  const result=sequenceReading([frame(0,100,100),frame(5,100,100)],1,[{time:5,kind:'bicycle'}]);
  assert.match(result.episodes[0].text,/Según tu marca, aparece una bicicleta/);
  assert.match(result.episodes[0].interpretation,/No hay una reacción/);
  assert.equal(sequenceReading([frame(0,100,100)],1,[{time:5,kind:'bicycle'}]).episodes.length,0);
});
test('fragment linking is reversible and refuses simultaneous dogs',()=>{
  const rows=[frame(0,100,100),frame(1,100,100)];
  rows[1].dogs[0].trackId=3;
  const merged=mergeTracks(rows,[1,3]);
  assert.equal(merged.rows[1].dogs[0].trackId,1);
  assert.deepEqual(restoreTracks(merged.rows),rows);
  rows[0].dogs.push({...rows[0].dogs[0],trackId:3});
  assert.throws(()=>mergeTracks(rows,[1,3]),/a la vez/);
});
