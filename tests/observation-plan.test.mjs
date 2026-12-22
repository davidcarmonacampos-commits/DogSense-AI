import test from 'node:test';
import assert from 'node:assert/strict';
import {SCENARIOS,localDay,validDay,videoEvidence,planFor,nextStep,repeatedPatterns,ownerPatterns,contextInsight,fingerprintBlob,ownerOptions} from '../src/observation-plan.js';
const profile={id:'a',name:'Mica',alone:'unknown',skippedContexts:[]};
const points=Array.from({length:17},(_,i)=>({x:i*12,y:10,score:.8}));
function clip(id,scenarioId='walk',day='2026-01-02',extra={}){
  return {id,date:Number(id)||1,observation:{profileId:'a',scenarioId,observedOn:day},
    report:{kind:'video',targetId:1,tracks:[{id:1}],requestedTarget:null},
    rows:[0,1.5].map(time=>({time,dogs:[{trackId:1,points}]})),...extra};
}
const find=(p,id)=>p.find(x=>x.id===id);
test('date validation rejects invalid, future and missing days',()=>{
  assert.equal(validDay('2025-02-29'),false);
  assert.equal(validDay('2024-02-29'),true);
  assert.equal(validDay('9999-12-31'),false);
  assert.equal(validDay(localDay()),true);
  assert.equal(validDay(''),false);
});
test('only clear selected tracks with distinct usable samples can be reviewed',()=>{
  const c=clip(1);assert.equal(videoEvidence(c),'reviewable');
  assert.equal(videoEvidence({...c,report:null}),'pending');
  assert.equal(videoEvidence({...c,report:{...c.report,kind:'photo'}}),'review');
  assert.equal(videoEvidence({...c,rows:[c.rows[0],c.rows[0]]}),'review');
  assert.equal(videoEvidence({...c,rows:c.rows.map(r=>({...r,quality:{lowLight:true}}))}),'review');
  assert.equal(videoEvidence({...c,report:{...c.report,tracks:[{id:1},{id:2}]}}),'review');
  assert.equal(videoEvidence({...c,report:{...c.report,tracks:[{id:1},{id:2}],requestedTarget:1}}),'reviewable');
  const weak=points.map(p=>({...p,score:.1}));
  assert.equal(videoEvidence({...c,rows:c.rows.map(r=>({...r,dogs:[{trackId:1,points:weak}]}))}),'review');
});
test('profiles, sources, repeated days, and copies do not inflate coverage',()=>{
  const a=clip(1),b=clip(2),c=clip(3,'walk','2026-01-03'),other=clip(4);
  a.observation.fingerprint='same';c.observation.fingerprint='same';
  other.observation.profileId='b';
  const p=find(planFor(profile,[a,b,c,other,{...clip(5),source:{author:'example'}}]),'walk');
  assert.deepEqual(p.days,['2026-01-02']);assert.equal(p.duplicates,1);assert.equal(p.items.length,3);
});
test('a reviewed copy is preferred over an unanalyzed copy',()=>{
  const a=clip(1),b=clip(2,'walk','2026-01-03');
  a.observation.fingerprint=b.observation.fingerprint='same';a.report=null;
  const p=find(planFor(profile,[a,b]),'walk');
  assert.deepEqual(p.days,['2026-01-03']);assert.equal(p.pending,0);assert.equal(p.duplicates,1);
});
test('next step reviews existing material and respects omissions and safety',()=>{
  const c=clip(1,'rest');c.report=null;
  assert.equal(nextStep(planFor(profile,[c])).action,'review');
  const p={...profile,alone:'no',skippedContexts:['rest','walk','social','play','recovery','encounter','sound','meal','training','handling']};
  assert.equal(nextStep(planFor(p,[])),null);
  const a=clip(2,'alone');a.observation.ownerSigns=['distress'];
  const b=clip(3,'walk');b.observation.ownerSigns=['risk'];
  const plan=planFor(profile,[a,b]);
  assert.ok(find(plan,'alone').paused);assert.ok(find(plan,'encounter').paused);
  assert.ok(find(plan,'meal').paused);assert.match(contextInsight(find(plan,'alone')),/Evita/);
  assert.notEqual(nextStep(plan)?.scenario.id,'alone');
});
test('unknown dates and ambiguous reports do not count as separate days',()=>{
  const a=clip(1,'walk',''),b=clip(2,'walk','2026-01-03');
  const p=find(planFor(profile,[a,b]),'walk');
  assert.deepEqual(p.days,['2026-01-03']);assert.equal(p.pending,1);
  assert.equal(nextStep([p]).action,'review');
});
test('comparisons distinguish owner observations from model events',()=>{
  const a=clip(1),b=clip(2,'walk','2026-01-03');
  a.observation.ownerSigns=['pull'];b.observation.ownerSigns=['pull','bark'];
  const p=find(planFor(profile,[a,b]),'walk');
  assert.deepEqual(ownerPatterns(p).map(x=>x.label),['Tiró de la correa']);
  const result=repeatedPatterns(p.items,()=>({events:[{type:'posture',value:'sit'},{type:'posture',value:'sit'}]}));
  assert.equal(result.dayCount,2);assert.equal(result.patterns[0].days.length,2);
  assert.match(contextInsight(p),/distintos motivos/);
  assert.ok(ownerOptions('walk').some(([key])=>key==='pull'));
  assert.equal(SCENARIOS.length,11);
});
test('fingerprints are deterministic for small local files',async()=>{
  const a=await fingerprintBlob(new Blob(['perro'])),b=await fingerprintBlob(new Blob(['perro']));
  assert.equal(a,b);
});
test('suggested targets remain separate from observed days and adapt guidance to life stage',async()=>{
  const {tailoredScenario}=await import('../src/observation-plan.js');
  const p=find(planFor(profile,[clip(1)]),'walk');
  assert.equal(p.suggestedDays,3);assert.equal(p.days.length,1);
  assert.match(tailoredScenario(SCENARIOS[0],{stage:'Cachorro'}).care,/cachorros/);
  assert.equal(tailoredScenario(SCENARIOS[1],{stage:'Sénior'}).duration,'30–90 segundos');
});
test('contextual reading attributes owner notes and distinguishes missing visual evidence',async()=>{
  const {contextualReading}=await import('../src/observation-plan.js');
  const r=contextualReading({scenarioId:'walk',ownerSigns:['pull'],notes:'Había bicicletas'},{events:[]});
  assert.match(r.notes,/En tus notas/);assert.match(r.possibility,/distintos motivos/);
  assert.match(r.caution,/no aporta/);assert.equal(r.freeNote,'Había bicicletas');
  assert.equal(contextualReading(null,{}),null);
});
test('visual interpretations require supporting events and retain evidence times',async()=>{
  const {visualReading}=await import('../src/observation-plan.js');
  const story={events:[{type:'move',value:'stay',start:2,end:4},{type:'posture',value:'sit',start:3,end:5}]};
  assert.equal(visualReading(story,'rest').time,3);
  assert.equal(visualReading({events:[]},'walk'),null);
  assert.equal(visualReading({events:[{type:'sound',value:'ladrido',start:0,end:1}]},'alone'),null);
});
