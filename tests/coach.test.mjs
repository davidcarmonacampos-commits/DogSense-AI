import test from 'node:test';
import assert from 'node:assert/strict';
import {coachWindows,localCoach} from '../src/coach-reading.js';
import {coachEndpoint,requestCoach} from '../src/coach-client.js';
import {createCoachServer,validWindows,openAIInput,parseCoachResponse} from '../server/coach-server.mjs';

const image='data:image/jpeg;base64,/9j/2Q==';
const windows=[{id:'w1',frames:[{time:1,box:[.1,.2,.3,.4],image},{time:2,box:null,image}],notes:[]}];
const scene={window_id:'w1',observation:'El perro gira la cabeza.',interpretation:'Podría atender al entorno.',
  alternatives:['Exploración'],advice:'Observa desde una distancia cómoda.',uncertainty:'media',evidence_frame:1};
const output={status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({scenes:[scene]})}]}]};

test('sequences sample before and after marked moments and respect the selected range',()=>{
  const rows=Array.from({length:60},(_,i)=>({time:i*.5,dogs:[]}));
  const picks=coachWindows(rows,1,[{time:10,kind:'scooter'}],{start:0,end:30});
  assert.ok(picks.length<=3&&picks.length>0);
  assert.ok(picks.some(w=>w.times.some(t=>t<10)&&w.times.some(t=>t>10)));
  assert.ok(picks.flatMap(w=>w.times).every(t=>t>=0&&t<30));
  assert.ok(coachWindows(rows,null,[],{start:0,end:30}).length>0);
  assert.deepEqual(localCoach(rows,null),[]);
});
test('endpoint accepts secure origins and loopback, rejects secrets and paths',()=>{
  assert.equal(coachEndpoint(''),null);
  assert.equal(coachEndpoint('https://coach.example'), 'https://coach.example');
  assert.equal(coachEndpoint('http://127.0.0.1:8787'),'http://127.0.0.1:8787');
  for(const s of ['http://example.org','https://user:pass@example.org','https://example.org/path','https://example.org/?key=x'])
    assert.equal(coachEndpoint(s),null);
});
test('validates input and constrains model output',()=>{
  assert.equal(validWindows(windows),true);
  assert.equal(validWindows([{...windows[0],frames:[{...windows[0].frames[0],image:'data:text/plain;base64,YQ=='},windows[0].frames[1]]}]),false);
  assert.equal(validWindows([...windows,...windows]),false);
  assert.equal(openAIInput(windows,'test').store,false);
  assert.equal(openAIInput(windows,'test').input[1].content.filter(x=>x.type==='input_image').length,2);
  assert.deepEqual(parseCoachResponse(output,windows),{scenes:[scene]});
  assert.throws(()=>parseCoachResponse({...output,status:'incomplete'},windows));
  assert.throws(()=>parseCoachResponse({...output,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({scenes:[{...scene,evidence_frame:99}]})}]}]},windows));
});
test('server requires access, rejects untrusted origins, and forwards only valid requests',async()=>{
  let calls=0;
  const token='a'.repeat(32);
  const server=createCoachServer({env:{OPENAI_API_KEY:'fake-key',DOGSENSE_ACCESS_TOKEN:token,
    DOGSENSE_ALLOWED_ORIGINS:'https://example.org'},fetchImpl:async(url,opts)=>{
      calls++;assert.equal(url,'https://api.openai.com/v1/responses');
      assert.equal(opts.headers.Authorization,'Bearer fake-key');
      return {ok:true,json:async()=>output};
    }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    assert.equal((await fetch(base+'/api/status')).status,401);
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+token,Origin:'https://example.org'};
    const status=await fetch(base+'/api/status',{headers});
    assert.equal(status.status,200);assert.equal(status.headers.get('access-control-allow-origin'),'https://example.org');
    assert.equal((await fetch(base+'/api/status',{headers:{...headers,Origin:'https://bad.example'}})).status,403);
    assert.equal((await fetch(base+'/api/coach',{method:'POST',headers,body:'{}'})).status,400);
    const response=await fetch(base+'/api/coach',{method:'POST',headers,body:JSON.stringify({windows})});
    assert.equal(response.status,200);assert.deepEqual(await response.json(),{scenes:[scene]});assert.equal(calls,1);
    assert.equal((await fetch(base+'/server/coach-server.mjs')).status,404);
    assert.equal((await fetch(base+'/src/coach-client.js?v=0.33')).status,200);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('client maps evidence indices back to original timestamps',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,json:async()=>({scenes:[scene]})});
  try{
    const scenes=await requestCoach('https://example.org','',windows,new AbortController().signal);
    assert.equal(scenes[0].evidenceTime,2);assert.equal(scenes[0].start,1);
  }finally{globalThis.fetch=original;}
});
test('remote configuration requires an access token',()=>{
  assert.throws(()=>createCoachServer({env:{DOGSENSE_PUBLIC_ORIGIN:'https://coach.example'}}));
  assert.throws(()=>createCoachServer({env:{HOST:'0.0.0.0'}}));
});
test('local interpretation separates owner-reported stimuli and leash from observed motion',()=>{
  const rows=[{time:0,dogs:[]},{time:1,dogs:[]},{time:2,dogs:[]}];
  const cards=localCoach(rows,1,[{time:1,kind:'scooter',leashState:'taut'}]);
  assert.equal(cards.length,1);
  assert.match(cards[0].observation,/Según tu marca, aparece «patinete»/);
  assert.match(cards[0].observation,/Según tu anotación, la correa estaba tirante/);
  assert.match(cards[0].interpretation,/no permiten establecer/);
});
