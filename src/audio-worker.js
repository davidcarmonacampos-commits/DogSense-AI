importScripts('./audio-features.js?v=0.27');
const URL_MODEL='https://huggingface.co/audiojs/yamnet/resolve/32997c946aaca3ebca95148c657838b28fe0d794/yamnet.fp16.onnx';
const HASH='0a1f3b050ebfdfa651e78fb12714c3c1fe750ceebd58529818a1ddddec515688';
const LABELS={0:'voz humana',40:'jadeo',69:'sonido de perro',70:'ladrido',71:'ladrido breve',72:'aullido',73:'ladrido',74:'gruñido',75:'gemido de perro',280:'tormenta',294:'vehículo',390:'sirena',426:'fuegos artificiales'};
let session=null,loading=null;
async function init(){
  if(session)return;
  if(!loading)loading=(async()=>{
    importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.js');
    ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    const r=await fetch(URL_MODEL);if(!r.ok)throw Error('No se pudo descargar el modelo acústico.');
    const bytes=await r.arrayBuffer(),hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const hex=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
    if(hex!==HASH)throw Error('La integridad del modelo acústico no coincide.');
    session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
  })().catch(e=>{loading=null;throw e;});
  await loading;
}
self.onmessage=async({data:{id,type,pcm}})=>{
  try{
    await init();
    if(type==='init'){postMessage({id,type:'ready'});return;}
    const input=DogSenseAudioFeatures.features(new Float32Array(pcm));
    const out=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,96,64])});
    const scores=out[session.outputNames[0]].data;
    if(scores.length!==521)throw Error('Salida acústica inesperada.');
    const top=Array.from({length:521},(_,i)=>i).sort((a,b)=>scores[b]-scores[a]).slice(0,8);
    const tags=top.filter(i=>LABELS[i]&&scores[i]>=.3).map(i=>({label:LABELS[i],score:scores[i]}));
    postMessage({id,type:'result',tags});
  }catch(e){postMessage({id,type:'error',error:String(e.message||e)});}
};
