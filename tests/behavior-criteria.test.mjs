import test from 'node:test';
import assert from 'node:assert/strict';
import {CRITERIA,SOURCES,measureBehavior,markedSequences,normalizeOwnerMeasure,ownerCriterion,profileEvidence,interpretEvidence} from '../src/behavior-criteria.js';
import {planFor} from '../src/observation-plan.js';
const points=()=>Array.from({length:17},(_,i)=>({x:20+i*3,y:30+(i%3)*3,score:.8}))
  .map((p,i)=>i===2?{...p,x:20,y:30}:i===3?{...p,x:40,y:30}:i===4?{...p,x:80,y:30}:p);
const dog=(id=1,pts=points())=>({trackId:id,points:pts,bbox:[0,0,90,60]});
const row=(time,d=dog(),extra={})=>({time,dogs:[d],people:[],quality:{},...extra});
const report={kind:'video',targetId:1,requestedTarget:null,tracks:[{id:1}],range:{start:0,end:20}};
test('criteria have traceable sources and explicit limits',()=>{
  for(const c of CRITERIA){assert.ok(c.limit);for(const s of c.sources)assert.ok(SOURCES[s]?.url.startsWith('https://doi.org/'));}
});
test('visual measures exclude ambiguous tracks, poor frames and duplicate times',()=>{
  const rows=[row(0),row(1,undefined,{quality:{lowLight:true}}),row(2),row(2)];
  const m=measureBehavior(rows,report);assert.equal(m.total,3);assert.equal(m.usable,2);
  const a=measureBehavior(rows,{...report,tracks:[{id:1},{id:2}]});
  assert.equal(a.ambiguous,true);assert.equal(a.total,3);assert.equal(a.metrics.length,0);
  assert.deepEqual(interpretEvidence(a),[]);
});
test('camera compensation prevents false movement and gaps are not scored',()=>{
  const shifted=points().map(p=>({...p,x:p.x+20}));
  const rows=[row(0),row(1,dog(1,shifted),{sceneMotion:{from:0,dx:20,dy:0}}),
    row(5,dog(),{sceneMotion:{from:1,dx:0,dy:0}})];
  const m=measureBehavior(rows,report);
  assert.equal(m.metrics.find(x=>x.id==='stationary').count,1);
  assert.equal(m.metrics.find(x=>x.id==='moving').count,0);
  const noShift=measureBehavior([row(0),row(1,dog(),{sceneMotion:{dx:0,dy:0}})],report);
  assert.equal(noShift.metrics.some(x=>x.id==='moving'),false);
});
test('marks require a stable baseline, continuous samples and repeated change and return',()=>{
  const shifted=points().map((p,i)=>[0,1,5,6,7,8,9,10,11,12,13,14,15,16].includes(i)?{...p,x:p.x+35}:p);
  const rows=[row(0),row(1),row(2,dog(1,shifted)),row(3,dog(1,shifted)),row(4),row(5)];
  const [e]=markedSequences(rows,report,[{time:2,label:'Timbre'}]);
  assert.equal(e.status,'change');assert.equal(e.change,2);assert.equal(e.returned,4);
  assert.equal(markedSequences(rows.slice(1),report,[{time:2}])[0].status,'insufficient');
  const gaps=[row(0),row(1),row(2),row(6,dog(1,shifted))];
  assert.equal(markedSequences(gaps,report,[{time:2}])[0].status,'insufficient');
});
test('owner measures require valid denominators and separate missing from zero',()=>{
  assert.equal(normalizeOwnerMeasure({}).value,null);
  assert.ok(normalizeOwnerMeasure({behavior:'bark',opportunities:'2',occurrences:'3'}).error);
  assert.ok(normalizeOwnerMeasure({behavior:'bark',opportunities:'2'}).error);
  assert.ok(normalizeOwnerMeasure({resumed:'no',seconds:'5'}).error);
  const m=normalizeOwnerMeasure({behavior:'bark',opportunities:'3',occurrences:'0',stimulus:'dog',resumed:'yes',seconds:'12'}).value;
  assert.equal(m.occurrences,0);assert.equal(m.seconds,12);assert.equal(ownerCriterion('walk','bark'),'response');
});
test('profile evidence separates owner reports and model observations by context',()=>{
  const c={id:'a',date:1,report,rows:[row(0),row(1)],observation:{profileId:'p',scenarioId:'walk',
    observedOn:'2026-01-02',ownerSigns:['sniff'],measure:{behavior:'bark',opportunities:3,occurrences:1,resumed:'yes',seconds:10}}};
  const result=profileEvidence(planFor({id:'p'},[c]));
  assert.equal(result.exploration.notes.length,1);assert.equal(result.response.counts[0].occurrences,1);
  assert.equal(result.return.returns.length,1);assert.ok(result.activity.video.length>=0);
});
test('acoustic counts preserve unknown source and missing samples',async()=>{
  const {measureAcoustics}=await import('../src/behavior-criteria.js');
  const a=measureAcoustics([{time:0,soundTags:[{label:'ladrido'},{label:'ladrido breve'}]},
    {time:1,soundTags:[]},{time:2},{time:30,soundTags:[{label:'aullido'}]}],report);
  assert.equal(a.length,1);assert.equal(a[0].count,1);assert.equal(a[0].eligible,2);
});
test('visual corrections exclude only the selected sample and preserve the original',async()=>{
  const {reviewedRows}=await import('../src/behavior-criteria.js');
  const raw=[row(0),row(1),row(2)];
  const clean=reviewedRows(raw,[{label:'Señal incorrecta',sampledTime:1,targetId:1},
    {label:'Señal incorrecta',sampledTime:2,targetId:2}],1);
  assert.equal(clean[1].quality.reviewExcluded,true);
  assert.equal(raw[1].quality.reviewExcluded,undefined);
  assert.equal(measureBehavior(clean,report).usable,2);
  assert.equal(clean[2].quality.reviewExcluded,undefined);
});
test('social interpretation requires repeated evidence and cites an example sample',()=>{
  const rows=[0,1,2].map(t=>({...row(t),dogs:[dog(1),{trackId:2,bbox:[-60,10,90,60]}]}));
  const selected={...report,tracks:[{id:1},{id:2}],requestedTarget:1};
  const m=measureBehavior(rows,selected),dogMetric=m.metrics.find(x=>x.id==='dog');
  assert.equal(dogMetric.count,3);assert.equal(dogMetric.eligible,3);
  assert.match(interpretEvidence(m)[0].text,/3 de 3/);
  const c={id:'a',date:1,report:selected,rows,observation:{profileId:'p',scenarioId:'encounter',observedOn:'2026-01-02'}};
  const profile=profileEvidence(planFor({id:'p'},[c]));
  assert.equal(profile.social.video.find(x=>x.id==='dog').count,3);
});
