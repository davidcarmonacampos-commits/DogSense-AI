import test from 'node:test';
import assert from 'node:assert/strict';
import {SCENARIOS,scenarioById,ownerOptions,planFor,videoEvidence} from '../src/observation-plan.js';
import {GROUPS,routineMeta} from '../src/routine-catalog.js';
import {ownerCriterion} from '../src/behavior-criteria.js';
import {contextKey,normalizeConditions,buildPersonalProfile,compareToBaseline,recommendations} from '../src/personal-profile.js';

const profile={id:'a',name:'Mica',alone:'unknown'};
const conditions={place:'quiet',company:'owner',leash:'on',period:'morning'};
function clip(id,day,extra={}){
  const rows=Array.from({length:4},(_,i)=>{
    const x=100+i*20,points=Array.from({length:17},()=>({x,y:20,score:.9}));
    points[2]={x:x+35,y:10,score:.9};points[3]={x:x+20,y:20,score:.9};points[4]={x:x-20,y:20,score:.9};
    return {time:i,dogs:[{trackId:1,score:.9,bbox:[x-40,0,80,40],points}],
      sceneMotion:i?{from:i-1,dx:0,dy:0}:null};
  });
  return {id,date:Number(id)||1,observation:{profileId:'a',scenarioId:'walk',observedOn:day,conditions,...extra},
    report:{kind:'video',targetId:1,tracks:[{id:1}],duration:4},rows};
}
test('catalog has distinct, grouped routines and usable owner criteria',()=>{
  assert.ok(SCENARIOS.length>=50);
  assert.equal(new Set(SCENARIOS.map(s=>s.id)).size,SCENARIOS.length);
  for(const s of SCENARIOS){
    assert.ok(GROUPS.some(([id])=>id===routineMeta(s).group));
    assert.ok(s.prompt&&s.question&&s.care);
    for(const [key] of ownerOptions(s.id))if(!['calm','unclear'].includes(key))assert.ok(ownerCriterion(s.id,key),s.id+' '+key);
  }
});
test('matched baselines use earlier independent days, same dog and conditions',()=>{
  const a=clip(1,'2026-01-01'),b=clip(2,'2026-01-02'),c=clip(3,'2026-01-03');
  const other=clip(4,'2026-01-04',{profileId:'b'});
  const personal=buildPersonalProfile(profile,planFor(profile,[a,b,c,other]));
  assert.equal(personal.reviewedDays.length,3);
  const comparison=compareToBaseline(personal,scenarioById('walk'),conditions,c.rows,c.report,c.id,'2026-01-03');
  assert.ok(comparison.length);assert.equal(comparison[0].days,2);
  assert.equal(compareToBaseline(personal,scenarioById('walk'),{...conditions,leash:'off'},c.rows,c.report,c.id,'2026-01-03').length,0);
  assert.equal(compareToBaseline(personal,scenarioById('walk'),conditions,c.rows,c.report,c.id,'').length,0);
  assert.equal(contextKey(scenarioById('walk'),{place:'quiet'}),'');
  assert.equal(normalizeConditions({place:'invalid'}).place,'');
});
test('duplicate files and same-day clips do not create independent baselines',()=>{
  const a=clip(1,'2026-01-01',{fingerprint:'abc'}),b=clip(2,'2026-01-02',{fingerprint:'abc'}),c=clip(3,'2026-01-01');
  const p=buildPersonalProfile(profile,planFor(profile,[a,b,c]));
  assert.equal(p.reviewedDays.length,1);
});
test('owner feedback prioritizes relevant safe routines and pauses risky ones',()=>{
  const a=clip(1,'2026-01-01',{ownerSigns:['pull'],measure:{behavior:'pull',stimulus:'scooter',occurrences:1,opportunities:2}});
  const plan=planFor(profile,[a]),personal=buildPersonalProfile(profile,plan);
  assert.ok(recommendations(plan,personal).some(x=>x.scenario.id==='wheels'));
  const risk=clip(2,'2026-01-02',{ownerSigns:['risk']});
  const alone=clip(3,'2026-01-03',{scenarioId:'aloneStart',ownerSigns:['distress']});
  const safe=planFor(profile,[a,risk,alone]);
  assert.ok(safe.find(s=>s.id==='wheels').paused);
  assert.ok(safe.find(s=>s.id==='aloneLater').paused);
  assert.ok(!recommendations(safe,buildPersonalProfile(profile,safe)).some(x=>x.scenario.paused));
  assert.ok(planFor({...profile,alone:'no'},[]).find(s=>s.id==='aloneStart').skipped);
});
test('excluded samples do not count as reviewable',()=>{
  const a=clip(1,'2026-01-01');
  a.annotations=a.rows.map(r=>({label:'Señal incorrecta',sampledTime:r.time,targetId:1}));
  assert.equal(videoEvidence(a),'review');
});
